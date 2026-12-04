"""REST API routers for Workspace, Pages, Databases, Search, Mounts, Trash, Snapshots & Attachments."""

from __future__ import annotations

import json
import re
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, File, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse

from ..config import VaultConfig, ensure_vault_structure
from ..storage.fts_index import NotFoundError, PathSecurityError, ValidationError
from ..storage.vault import _UNSET
from ..storage.watcher import atomic_write_bytes

router = APIRouter(prefix="/api", tags=["workspace"])
_RE_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]+")


def _svc(request: Request) -> Any:
    return request.app.state.services


def _build_pages_tree(pages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_parent: dict[str | None, list[dict[str, Any]]] = {}
    all_ids = {p["id"] for p in pages}
    for p in pages:
        pid = p.get("parent_id")
        if pid not in all_ids:
            pid = None
        by_parent.setdefault(pid, []).append(p)

    def _attach(parent_id: str | None) -> list[dict[str, Any]]:
        children = by_parent.get(parent_id, [])
        return [
            {**child, "children": _attach(child["id"])}
            for child in children
        ]

    return _attach(None)


# ------------------------------------------------------------------
# 10.1 Workspace & Reindex
# ------------------------------------------------------------------


@router.get("/workspace")
def get_workspace(request: Request) -> dict[str, Any]:
    s = _svc(request)
    cfg_file = s.vault_path / ".local-notion" / "config.json"
    if cfg_file.is_file():
        cfg = VaultConfig.model_validate(json.loads(cfg_file.read_text(encoding="utf-8")))
    else:
        cfg = ensure_vault_structure(s.vault_path)

    pages = s.vault_store.list_pages()
    favorites = [p for p in pages if p.get("is_favorite")]
    recent = sorted(pages, key=lambda p: p.get("updated_at") or "", reverse=True)[:5]
    databases = s.db_store.list_databases()
    meetings = s.meeting_service.list_meetings()
    mounts = [asdict(m) for m in s.mount_manager.list_mounts()]
    trash_items = s.safety.list_trash()

    return {
        "workspace_id": cfg.workspace_id,
        "workspace_name": cfg.workspace_name,
        "vault_path": str(s.vault_path),
        "autonomy_level": cfg.autonomy_level,
        "sidebar": {
            "favorites": favorites,
            "recent": recent,
            "pages_tree": _build_pages_tree(pages),
            "databases": databases,
            "meetings": meetings,
            "mounts": mounts,
        },
        "stats": {
            "pages": len(pages),
            "databases": len(databases),
            "meetings": len(meetings),
            "mounts": len(mounts),
            "trash_count": len(trash_items),
        },
    }


@router.post("/workspace/reindex")
def reindex_workspace(request: Request) -> dict[str, Any]:
    s = _svc(request)
    t0 = time.perf_counter()
    counts = s.fts_index.rebuild_index(s.vault_path)
    duration_ms = int(round((time.perf_counter() - t0) * 1000))
    s.events_hub.emit({"event": "reindex_complete", "payload": {"counts": counts}})
    return {"rebuilt": True, "counts": counts, "duration_ms": duration_ms}


# ------------------------------------------------------------------
# 10.2 Pages & Inline AI & Attachments
# ------------------------------------------------------------------


@router.get("/pages")
def list_pages(
    request: Request,
    parent_id: str | None = Query(default=None),
    favorite: bool | None = Query(default=None),
    include_trashed: bool = Query(default=False),
) -> dict[str, Any]:
    s = _svc(request)
    has_parent_param = "parent_id" in request.query_params
    eff_parent: Any = (
        (None if parent_id in ("", "null", None) else parent_id)
        if has_parent_param
        else _UNSET
    )
    items = s.vault_store.list_pages(
        parent_id=eff_parent,
        favorite=favorite,
        include_trashed=include_trashed,
    )
    return {"items": items}


@router.post("/pages", status_code=201)
def create_page(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    s = _svc(request)
    return s.vault_store.create_page(
        str(body.get("title") or "Untitled"),
        parent_id=body.get("parent_id"),
        icon=body.get("icon"),
        cover=body.get("cover"),
        tags=body.get("tags"),
        blocks=body.get("blocks"),
        font=str(body.get("font") or "sans"),
        small_text=bool(body.get("small_text", False)),
        full_width=bool(body.get("full_width", False)),
        is_favorite=bool(body.get("is_favorite", False)),
        order=body.get("order"),
    )


@router.get("/pages/{page_id}")
def get_page(request: Request, page_id: str) -> dict[str, Any]:
    return _svc(request).vault_store.get_page(page_id)


@router.put("/pages/{page_id}")
def update_page(request: Request, page_id: str, body: dict[str, Any]) -> dict[str, Any]:
    return _svc(request).vault_store.update_page(page_id, body)


@router.patch("/pages/{page_id}/move")
def move_page(request: Request, page_id: str, body: dict[str, Any]) -> dict[str, Any]:
    order = int(body.get("order", 0))
    return _svc(request).vault_store.move_page(page_id, body.get("parent_id"), order)


@router.delete("/pages/{page_id}")
def delete_page(request: Request, page_id: str) -> dict[str, Any]:
    return _svc(request).vault_store.soft_delete_page(page_id)


@router.post("/pages/{page_id}/ai-inline")
def page_inline_ai(request: Request, page_id: str, body: dict[str, Any]) -> dict[str, Any]:
    s = _svc(request)
    return s.ai_assistant.inline_assist(
        page_id,
        action=str(body.get("action") or "rewrite"),
        selection_text=str(body.get("selection_text") or ""),
        block_id=body.get("block_id"),
        target_lang=body.get("target_lang"),
        instruction=body.get("instruction"),
    )


@router.post("/attachments", status_code=201)
async def upload_attachment(request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    s = _svc(request)
    raw = await file.read()
    if not raw:
        raise ValidationError("Attachment cannot be empty")
    safe_name = _RE_SAFE_NAME.sub("_", Path(file.filename or "file.bin").name)
    stored_name = f"{uuid4().hex[:8]}_{safe_name}"
    dest = s.vault_path / "attachments" / stored_name
    atomic_write_bytes(dest, raw, tokens=s.tokens)
    return {
        "filename": stored_name,
        "name": file.filename or safe_name,
        "mime": file.content_type or "application/octet-stream",
        "size": len(raw),
        "url": f"/api/attachments/{stored_name}",
        "relative_src": f"../attachments/{stored_name}",
    }


@router.get("/attachments/{filename}")
def get_attachment(request: Request, filename: str) -> FileResponse:
    s = _svc(request)
    if "/" in filename or "\\" in filename or ".." in filename:
        raise PathSecurityError("Invalid attachment filename")
    att_dir = (s.vault_path / "attachments").resolve()
    target = (att_dir / filename).resolve(strict=False)
    if not target.is_relative_to(att_dir) or not target.is_file():
        raise NotFoundError(f"Attachment not found: {filename}")
    return FileResponse(str(target))


# ------------------------------------------------------------------
# 10.3 Databases
# ------------------------------------------------------------------


@router.get("/databases")
def list_databases(request: Request) -> dict[str, Any]:
    return {"items": _svc(request).db_store.list_databases()}


@router.post("/databases", status_code=201)
def create_database(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    return _svc(request).db_store.create_database(
        str(body.get("name") or "Untitled Database"),
        columns=body.get("columns"),
        default_view_type=str(body.get("default_view_type") or "table"),
    )


@router.get("/databases/{db_id}")
def get_database(
    request: Request,
    db_id: str,
    view_id: str | None = Query(default=None),
) -> dict[str, Any]:
    return _svc(request).db_store.get_database(db_id, view_id=view_id)


@router.put("/databases/{db_id}/schema")
def update_database_schema(request: Request, db_id: str, body: dict[str, Any]) -> dict[str, Any]:
    return _svc(request).db_store.update_schema(db_id, body)


@router.post("/databases/{db_id}/rows", status_code=201)
def create_database_row(request: Request, db_id: str, body: dict[str, Any]) -> dict[str, Any]:
    return _svc(request).db_store.create_row(
        db_id,
        cells=body.get("cells"),
        blocks=body.get("blocks"),
        parent_row_id=body.get("parent_row_id"),
        depends_on=body.get("depends_on"),
        template_id=body.get("template_id"),
    )


@router.patch("/databases/{db_id}/rows/{row_id}")
def update_database_row(
    request: Request, db_id: str, row_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    kwargs: dict[str, Any] = {}
    if "parent_row_id" in body:
        kwargs["parent_row_id"] = body.get("parent_row_id")
    if "depends_on" in body:
        kwargs["depends_on"] = body.get("depends_on")
    return _svc(request).db_store.update_row(
        db_id,
        row_id,
        cells=body.get("cells"),
        sort_order=body.get("sort_order"),
        **kwargs,
    )


@router.delete("/databases/{db_id}/rows/{row_id}")
def delete_database_row(request: Request, db_id: str, row_id: str) -> dict[str, Any]:
    return _svc(request).db_store.delete_row(db_id, row_id)


@router.post("/databases/{db_id}/paste")
def paste_database_tsv(request: Request, db_id: str, body: dict[str, Any]) -> dict[str, Any]:
    return _svc(request).db_store.paste_tsv(
        db_id,
        start_row_index=int(body.get("start_row_index", 0)),
        start_col_index=int(body.get("start_col_index", 0)),
        tsv=str(body.get("tsv") or ""),
    )


@router.get("/databases/{db_id}/rows/{row_id}/page")
def get_database_row_page(request: Request, db_id: str, row_id: str) -> dict[str, Any]:
    return _svc(request).db_store.get_row_page(db_id, row_id)


@router.put("/databases/{db_id}/rows/{row_id}/page")
def update_database_row_page(
    request: Request, db_id: str, row_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    return _svc(request).db_store.update_row_page(
        db_id,
        row_id,
        blocks=list(body.get("blocks") or []),
        title=body.get("title"),
    )


@router.get("/databases/{db_id}/export/csv")
def export_database_csv(request: Request, db_id: str) -> Response:
    csv_text = _svc(request).db_store.export_csv(db_id)
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{db_id}.csv"'},
    )


# ------------------------------------------------------------------
# 10.4 Search
# ------------------------------------------------------------------


@router.get("/search")
def search_workspace(
    request: Request,
    q: str = Query(default=""),
    type: str = Query(default="all"),
    limit: int = Query(default=30),
    use_graph: bool = Query(default=False),
) -> dict[str, Any]:
    s = _svc(request)
    results = s.fts_index.search(q, doc_type=type, limit=limit)
    if use_graph:
        results = s.graph_service.augment_search_results(results, q, limit=limit)
    return {"query": q, "results": results}


# ------------------------------------------------------------------
# 10.5 Mounted Folders
# ------------------------------------------------------------------


@router.get("/mounts")
def list_mounts(request: Request) -> dict[str, Any]:
    items = [asdict(m) for m in _svc(request).mount_manager.list_mounts()]
    return {"items": items}


@router.post("/mounts", status_code=201)
def add_mount(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    s = _svc(request)
    mount = s.mount_manager.add_mount(
        str(body.get("label") or ""),
        str(body.get("absolute_path") or ""),
        access_mode=str(body.get("access_mode") or "read_only"),
        watch_enabled=bool(body.get("watch_enabled", True)),
        include_in_graphify=bool(body.get("include_in_graphify", True)),
    )
    if mount.watch_enabled:
        s.watcher.add_watch_path(mount.id, Path(mount.absolute_path))
    return asdict(mount)


@router.patch("/mounts/{mount_id}")
def update_mount(request: Request, mount_id: str, body: dict[str, Any]) -> dict[str, Any]:
    s = _svc(request)
    mount = s.mount_manager.update_mount(
        mount_id,
        label=body.get("label"),
        access_mode=body.get("access_mode"),
        watch_enabled=body.get("watch_enabled"),
        include_in_graphify=body.get("include_in_graphify"),
    )
    if mount.watch_enabled:
        s.watcher.add_watch_path(mount.id, Path(mount.absolute_path))
    else:
        s.watcher.remove_watch_path(mount.id)
    return asdict(mount)


@router.delete("/mounts/{mount_id}")
def detach_mount(request: Request, mount_id: str) -> dict[str, Any]:
    s = _svc(request)
    s.watcher.remove_watch_path(mount_id)
    s.mount_manager.detach_mount(mount_id)
    return {"detached": True}


@router.get("/mounts/{mount_id}/files")
def list_mount_files(
    request: Request,
    mount_id: str,
    rel_path: str = Query(default=""),
) -> dict[str, Any]:
    s = _svc(request)
    mount = s.mount_manager.get_mount(mount_id)
    entries = s.mount_manager.list_files(mount_id, rel_path=rel_path)
    return {"mount": asdict(mount), "entries": entries}


@router.get("/mounts/{mount_id}/file")
def read_mount_file(
    request: Request,
    mount_id: str,
    rel_path: str = Query(...),
) -> dict[str, Any]:
    return _svc(request).mount_manager.read_file(mount_id, rel_path)


@router.put("/mounts/{mount_id}/file")
def write_mount_file(
    request: Request, mount_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    rel = str(body.get("relative_path") or body.get("rel_path") or "")
    return _svc(request).mount_manager.write_file(
        mount_id,
        rel,
        str(body.get("content_text") or ""),
    )


@router.delete("/mounts/{mount_id}/file")
def delete_mount_file(
    request: Request,
    mount_id: str,
    rel_path: str = Query(...),
) -> dict[str, Any]:
    return _svc(request).mount_manager.delete_file(mount_id, rel_path)


# ------------------------------------------------------------------
# 10.6 Trash & 10.7 Snapshots
# ------------------------------------------------------------------


@router.get("/trash")
def list_trash(request: Request) -> dict[str, Any]:
    items = [asdict(m) for m in _svc(request).safety.list_trash()]
    return {"items": items}


@router.post("/trash/{trash_id}/restore")
def restore_trash(request: Request, trash_id: str) -> dict[str, Any]:
    return _svc(request).safety.restore_trash(trash_id)


@router.delete("/trash/{trash_id}")
def purge_trash(
    request: Request,
    trash_id: str,
    confirm: bool = Query(default=False),
) -> dict[str, Any]:
    _svc(request).safety.purge_trash(trash_id, confirm=confirm)
    return {"purged": True}


@router.get("/snapshots")
def list_snapshots(
    request: Request,
    target_id: str | None = Query(default=None),
) -> dict[str, Any]:
    items = [asdict(sn) for sn in _svc(request).safety.list_snapshots(target_id=target_id)]
    return {"items": items}


@router.get("/snapshots/{snapshot_id}/diff")
def get_snapshot_diff(request: Request, snapshot_id: str) -> dict[str, Any]:
    return _svc(request).safety.get_snapshot_diff(snapshot_id)


@router.post("/snapshots/{snapshot_id}/restore")
def restore_snapshot(request: Request, snapshot_id: str) -> dict[str, Any]:
    return _svc(request).safety.restore_snapshot(snapshot_id)
