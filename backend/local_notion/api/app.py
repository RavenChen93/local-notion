"""FastAPI application factory with full Phase 1 services, WebSockets, and SPA fallback."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from ..ai.agent import OpenJarvisAssistant
from ..config import AppSettings, ensure_vault_structure
from ..graph.graphify_service import GraphifyService
from ..meetings.service import MeetingService
from ..storage.database import DatabaseStore
from ..storage.fts_index import FtsIndex, StorageError
from ..storage.markdown import blocks_plain_text, parse_page, word_count
from ..storage.mounts import MountManager, extract_text
from ..storage.safety import SafetyManager
from ..storage.vault import VaultStore
from ..storage.watcher import VaultWatcher, WriteTokenRegistry, compute_file_sha256
from .routes_ai_meetings import router as ai_meetings_router
from .routes_health import router as health_router
from .routes_phase2 import router as phase2_router
from .routes_phase3 import router as phase3_router
from .routes_phase4 import router as phase4_router, run_trigger_tick
from .routes_onlyoffice import router as onlyoffice_router
from .routes_ux_v11 import router as ux_v11_router
from .routes_workspace import router as workspace_router
from .ws_hub import WebSocketHub


@dataclass
class AppServices:
    vault_path: Path
    tokens: WriteTokenRegistry
    fts_index: FtsIndex
    safety: SafetyManager
    vault_store: VaultStore
    db_store: DatabaseStore
    mount_manager: MountManager
    graph_service: GraphifyService
    meeting_service: MeetingService
    ai_assistant: OpenJarvisAssistant
    watcher: VaultWatcher
    events_hub: WebSocketHub
    audio_hub: WebSocketHub


def _build_services(cfg: AppSettings) -> AppServices:
    vault_path = Path(cfg.vault_path).resolve()
    ensure_vault_structure(vault_path)
    events_hub = WebSocketHub()
    audio_hub = WebSocketHub()
    tokens = WriteTokenRegistry()
    fts_index = FtsIndex(vault_path / ".local-notion" / "index.sqlite")

    holder: dict[str, AppServices] = {}

    def _unified_reindex(item_type: str, file_path: Path, entity_id: str | None) -> None:
        resolved = file_path.resolve(strict=False)
        if item_type == "page" and resolved.is_file() and resolved.is_relative_to(vault_path):
            rel_path = resolved.relative_to(vault_path).as_posix()
            raw = resolved.read_text(encoding="utf-8")
            stat_res = resolved.stat()
            fallback_time = datetime.fromtimestamp(stat_res.st_mtime, tz=timezone.utc).strftime(
                "%Y-%m-%dT%H:%M:%SZ"
            )
            parsed = parse_page(raw, rel_path, fallback_time=fallback_time)
            fm = dict(parsed["frontmatter"])
            blocks = parsed["blocks"]
            fm["file_path"] = rel_path
            fm["word_count"] = word_count(blocks)
            fts_index.upsert_page(
                fm,
                blocks_plain_text(blocks),
                sha256_hex=compute_file_sha256(resolved),
                mtime_ns=stat_res.st_mtime_ns,
                sync_file_path=resolved,
            )
        elif item_type in ("database", "db_row", "meeting"):
            fts_index.rebuild_index(vault_path)
        elif item_type == "mounted_file" and "svc" in holder:
            for mnt in holder["svc"].mount_manager.list_mounts():
                mroot = Path(mnt.absolute_path).resolve(strict=False)
                if resolved.is_relative_to(mroot) and resolved.is_file():
                    holder["svc"].mount_manager.index_mount(mnt.id)
                    break

    safety = SafetyManager(
        vault_path,
        db_path=fts_index.db_path,
        tokens=tokens,
        fts_index=fts_index,
        reindex_callback=_unified_reindex,
        on_event=events_hub.emit,
    )
    vault_store = VaultStore(vault_path, fts_index=fts_index, safety=safety, tokens=tokens)
    db_store = DatabaseStore(vault_path, fts_index=fts_index, safety=safety, tokens=tokens)
    mount_manager = MountManager(vault_path, fts_index=fts_index, safety=safety, tokens=tokens)
    graph_service = GraphifyService(
        vault_path,
        vault_store=vault_store,
        db_store=db_store,
        mount_manager=mount_manager,
        fts_index=fts_index,
    )
    meeting_service = MeetingService(
        vault_path,
        fts_index=fts_index,
        safety=safety,
        db_store=db_store,
        tokens=tokens,
        mock_ai=cfg.mock_ai,
        on_event=events_hub.emit,
        on_audio_level=audio_hub.emit,
    )
    ai_assistant = OpenJarvisAssistant(
        vault_path,
        vault_store=vault_store,
        db_store=db_store,
        meeting_service=meeting_service,
        mount_manager=mount_manager,
        graph_service=graph_service,
        fts_index=fts_index,
        safety=safety,
        mock_ai=cfg.mock_ai,
        on_event=events_hub.emit,
    )
    meeting_service.ai_manager = ai_assistant

    # Initial deterministic index build from disk vault
    fts_index.rebuild_index(vault_path)

    mount_roots = {
        m.id: Path(m.absolute_path)
        for m in mount_manager.list_mounts()
        if m.watch_enabled
    }
    watcher = VaultWatcher(
        vault_path,
        fts_index=fts_index,
        safety=safety,
        tokens=tokens,
        on_event=events_hub.emit,
        mount_roots=mount_roots,
    )

    services = AppServices(
        vault_path=vault_path,
        tokens=tokens,
        fts_index=fts_index,
        safety=safety,
        vault_store=vault_store,
        db_store=db_store,
        mount_manager=mount_manager,
        graph_service=graph_service,
        meeting_service=meeting_service,
        ai_assistant=ai_assistant,
        watcher=watcher,
        events_hub=events_hub,
        audio_hub=audio_hub,
    )
    holder["svc"] = services
    return services


def create_app(settings: AppSettings | None = None) -> FastAPI:
    cfg = settings or AppSettings()
    services = _build_services(cfg)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        loop = asyncio.get_running_loop()
        services.events_hub.bind_loop(loop)
        services.audio_hub.bind_loop(loop)
        services.watcher.loop = loop
        services.safety.loop = loop
        services.watcher.start()

        async def _agent_scheduler_loop() -> None:
            while True:
                await asyncio.sleep(60)
                try:
                    await asyncio.to_thread(run_trigger_tick, services, force=False)
                except Exception:
                    pass

        sched_task = asyncio.create_task(_agent_scheduler_loop())
        try:
            yield
        finally:
            sched_task.cancel()
            services.watcher.stop()
            try:
                services.ai_assistant.trace_store.close()
            except Exception:
                pass
            try:
                services.ai_assistant.approval_store.close()
            except Exception:
                pass

    app = FastAPI(title="Local Notion+", version="0.1.0", lifespan=lifespan)
    app.state.settings = cfg
    app.state.services = services

    # Standard JSON error envelopes
    @app.exception_handler(StorageError)
    async def handle_storage_error(_req: Request, exc: StorageError) -> JSONResponse:
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_req: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Invalid request payload or parameters",
                    "details": {"errors": exc.errors()},
                }
            },
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(_req: Request, exc: StarletteHTTPException) -> JSONResponse:
        code_map = {400: "BAD_REQUEST", 403: "FORBIDDEN", 404: "NOT_FOUND", 409: "CONFLICT"}
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": {
                    "code": code_map.get(exc.status_code, f"HTTP_{exc.status_code}"),
                    "message": str(exc.detail),
                    "details": {},
                }
            },
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_req: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_ERROR",
                    "message": str(exc),
                    "details": {},
                }
            },
        )

    # Register API & WebSocket endpoints FIRST
    app.include_router(health_router)
    app.include_router(workspace_router)
    app.include_router(ai_meetings_router)
    app.include_router(phase2_router)
    app.include_router(phase3_router)
    app.include_router(phase4_router)
    app.include_router(ux_v11_router)
    app.include_router(onlyoffice_router)

    @app.websocket("/ws/events")
    async def ws_events_endpoint(ws: WebSocket) -> None:
        await services.events_hub.connect(ws)
        try:
            while True:
                await ws.receive_text()
        except WebSocketDisconnect:
            pass
        except Exception:
            pass
        finally:
            services.events_hub.disconnect(ws)

    @app.websocket("/ws/audio")
    async def ws_audio_endpoint(ws: WebSocket) -> None:
        await services.audio_hub.connect(ws)
        try:
            while True:
                await ws.receive_text()
        except WebSocketDisconnect:
            pass
        except Exception:
            pass
        finally:
            services.audio_hub.disconnect(ws)

    @app.api_route(
        "/api/{unknown_path:path}",
        methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        include_in_schema=False,
    )
    def api_not_found(unknown_path: str) -> JSONResponse:
        return JSONResponse(
            status_code=404,
            content={
                "error": {
                    "code": "NOT_FOUND",
                    "message": f"API endpoint /api/{unknown_path} not found",
                    "details": {},
                }
            },
        )

    @app.api_route(
        "/ws/{unknown_ws:path}",
        methods=["GET", "POST"],
        include_in_schema=False,
    )
    def ws_not_found(unknown_ws: str) -> JSONResponse:
        return JSONResponse(
            status_code=404,
            content={
                "error": {
                    "code": "NOT_FOUND",
                    "message": f"WebSocket channel /ws/{unknown_ws} not found",
                    "details": {},
                }
            },
        )

    dist_dir = Path(cfg.frontend_dist).resolve()
    index_html = dist_dir / "index.html"

    if dist_dir.exists() and index_html.is_file():
        assets_dir = dist_dir / "assets"
        if assets_dir.is_dir():
            app.mount(
                "/assets",
                StaticFiles(directory=str(assets_dir)),
                name="frontend-assets",
            )

        @app.get("/{full_path:path}", include_in_schema=False)
        def spa_fallback(full_path: str):
            if (
                full_path == "api"
                or full_path.startswith("api/")
                or full_path == "ws"
                or full_path.startswith("ws/")
            ):
                return JSONResponse(
                    status_code=404,
                    content={
                        "error": {
                            "code": "NOT_FOUND",
                            "message": f"Endpoint /{full_path} not found",
                            "details": {},
                        }
                    },
                )
            if full_path:
                candidate = (dist_dir / full_path).resolve(strict=False)
                if candidate.is_relative_to(dist_dir) and candidate.is_file():
                    return FileResponse(str(candidate))
            return FileResponse(str(index_html))

    return app
