"""FastAPI application factory with API-first routing and SPA static fallback."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from ..config import AppSettings, ensure_vault_structure
from .routes_health import router as health_router


def create_app(settings: AppSettings | None = None) -> FastAPI:
    cfg = settings or AppSettings()
    ensure_vault_structure(cfg.vault_path)

    app = FastAPI(title="Local Notion+", version="0.1.0")
    app.state.settings = cfg

    # Register all /api/* and /ws/* routers FIRST
    app.include_router(health_router)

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
