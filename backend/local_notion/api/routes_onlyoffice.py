from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import shutil
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Query, Request
from fastapi.responses import FileResponse

from ..storage.fts_index import NotFoundError, StorageError, ValidationError
from ..storage.mounts import validate_mount_subpath

router = APIRouter(tags=["onlyoffice"])

_DEFAULT_OFFICE_URL = os.environ.get("LOCAL_NOTION_OFFICE_URL", "http://127.0.0.1:8082")
_DEFAULT_OFFICE_SECRET = os.environ.get("LOCAL_NOTION_OFFICE_SECRET", "local-notion-onlyoffice-secret")
_DEFAULT_CALLBACK_BASE = os.environ.get("LOCAL_NOTION_OFFICE_CALLBACK_BASE", "http://host.docker.internal:8765")

_EXT_TO_DOC_TYPE: dict[str, str] = {
    ".docx": "word",
    ".doc": "word",
    ".odt": "word",
    ".rtf": "word",
    ".xlsx": "cell",
    ".xls": "cell",
    ".ods": "cell",
    ".csv": "cell",
    ".pptx": "slide",
    ".ppt": "slide",
    ".odp": "slide",
}


def _svc(request: Request) -> Any:
    return request.app.state.services


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _jwt_hs256(payload: dict[str, Any], secret: str) -> str:
    header = {"alg": "HS256", "typ": "JWT"}
    h_seg = _b64url(json.dumps(header, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    p_seg = _b64url(json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    signing_input = f"{h_seg}.{p_seg}".encode("ascii")
    sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_seg}.{p_seg}.{_b64url(sig)}"


def _config_file(svc: Any) -> Path:
    p = svc.vault_path / ".local-notion" / "office_engine.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    return p


def load_office_config(svc: Any) -> dict[str, Any]:
    cfg = {
        "enabled": False,
        "server_url": _DEFAULT_OFFICE_URL,
        "jwt_secret": _DEFAULT_OFFICE_SECRET,
        "callback_base_url": _DEFAULT_CALLBACK_BASE,
    }
    p = _config_file(svc)
    if p.is_file():
        try:
            stored = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(stored, dict):
                cfg.update({k: v for k, v in stored.items() if k in cfg and v is not None})
        except Exception:
            pass
    cfg["server_url"] = str(cfg["server_url"]).rstrip("/")
    cfg["callback_base_url"] = str(cfg["callback_base_url"]).rstrip("/")
    return cfg


def save_office_config(svc: Any, updates: dict[str, Any]) -> dict[str, Any]:
    cfg = load_office_config(svc)
    for k in ("enabled", "server_url", "jwt_secret", "callback_base_url"):
        if k in updates and updates[k] is not None:
            cfg[k] = updates[k]
    cfg["enabled"] = bool(cfg["enabled"])
    cfg["server_url"] = str(cfg["server_url"]).strip().rstrip("/") or _DEFAULT_OFFICE_URL
    cfg["callback_base_url"] = str(cfg["callback_base_url"]).strip().rstrip("/") or _DEFAULT_CALLBACK_BASE
    cfg["jwt_secret"] = str(cfg["jwt_secret"]).strip() or _DEFAULT_OFFICE_SECRET
    _config_file(svc).write_text(json.dumps(cfg, indent=2, ensure_ascii=False), encoding="utf-8")
    return cfg


def _sign_file_token(mount_id: str, rel_path: str, secret: str, exp: int) -> str:
    msg = f"{mount_id}|{rel_path}|{exp}".encode("utf-8")
    return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def _verify_file_token(mount_id: str, rel_path: str, secret: str, exp: int, sig: str) -> None:
    if exp < int(time.time()):
        raise ValidationError("Office file token expired")
    expected = _sign_file_token(mount_id, rel_path, secret, exp)
    if not hmac.compare_digest(expected, sig):
        raise ValidationError("Invalid Office file token")


def _resolve_mount_file(svc: Any, mount_id: str, rel_path: str) -> tuple[Any, Path]:
    mnt = svc.mount_manager.get_mount(mount_id)
    if not mnt:
        raise NotFoundError(f"Mount not found: {mount_id}")
    mount_root = Path(mnt.absolute_path).resolve()
    target = validate_mount_subpath(mount_root, rel_path)
    if not target.is_file():
        raise NotFoundError(f"Mounted file not found: {rel_path}")
    return mnt, target


def _check_onlyoffice_health(server_url: str) -> bool:
    if not server_url:
        return False
    url = f"{server_url.rstrip('/')}/healthcheck"
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=1.5) as resp:
            body = resp.read().decode("utf-8", errors="ignore").strip().lower()
            return resp.status == 200 and body in ("true", "ok", "1")
    except Exception:
        return False


def _rewrite_download_url(download_url: str, server_url: str) -> str:
    """Ensure callback download URL uses the reachable server_url host/port."""
    try:
        parsed_dl = urllib.parse.urlparse(download_url)
        parsed_srv = urllib.parse.urlparse(server_url)
        if parsed_dl.hostname in ("localhost", "127.0.0.1", "0.0.0.0") or parsed_dl.port != parsed_srv.port:
            if parsed_srv.netloc and parsed_dl.path.startswith("/cache/"):
                return urllib.parse.urlunparse(
                    (
                        parsed_srv.scheme or parsed_dl.scheme,
                        parsed_srv.netloc,
                        parsed_dl.path,
                        parsed_dl.params,
                        parsed_dl.query,
                        parsed_dl.fragment,
                    )
                )
    except Exception:
        pass
    return download_url


@router.get("/api/office/status")
def get_office_status(request: Request) -> dict[str, Any]:
    svc = _svc(request)
    cfg = load_office_config(svc)
    available = bool(cfg["enabled"]) and _check_onlyoffice_health(cfg["server_url"])
    return {
        "enabled": cfg["enabled"],
        "available": available,
        "mode": "onlyoffice" if available else "fallback",
        "server_url": cfg["server_url"],
        "callback_base_url": cfg["callback_base_url"],
        "supported_exts": sorted(_EXT_TO_DOC_TYPE.keys()),
    }


@router.put("/api/office/config")
def update_office_config(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    svc = _svc(request)
    cfg = save_office_config(svc, body)
    available = bool(cfg["enabled"]) and _check_onlyoffice_health(cfg["server_url"])
    return {
        "enabled": cfg["enabled"],
        "available": available,
        "mode": "onlyoffice" if available else "fallback",
        "server_url": cfg["server_url"],
        "callback_base_url": cfg["callback_base_url"],
    }


@router.get("/api/office/editor-config")
def get_office_editor_config(
    request: Request,
    mount_id: str = Query(...),
    rel_path: str = Query(...),
    theme: str = Query("light"),
) -> dict[str, Any]:
    svc = _svc(request)
    cfg = load_office_config(svc)
    if not cfg["enabled"]:
        raise StorageError("Office engine is disabled in settings.", code="OFFICE_DISABLED", status_code=503)

    mnt, target = _resolve_mount_file(svc, mount_id, rel_path)
    ext = target.suffix.lower()
    doc_type = _EXT_TO_DOC_TYPE.get(ext)
    if not doc_type:
        raise ValidationError(f"Unsupported Office extension: {ext}")

    # Handle double-extension like .docx.doc that is actually OOXML zip
    file_type = ext.lstrip(".")
    if ext == ".doc":
        import zipfile
        if zipfile.is_zipfile(target):
            file_type = "docx"

    st = target.stat()
    doc_key = hashlib.sha1(f"{mount_id}:{rel_path}:{st.st_mtime_ns}:{st.st_size}".encode("utf-8")).hexdigest()[:20]

    exp = int(time.time()) + 8 * 3600
    sig = _sign_file_token(mount_id, rel_path, cfg["jwt_secret"], exp)
    q = urllib.parse.urlencode({"mount_id": mount_id, "rel_path": rel_path, "exp": exp, "sig": sig})

    cb_base = cfg["callback_base_url"]
    download_url = f"{cb_base}/api/office/download?{q}"
    callback_url = f"{cb_base}/api/office/callback?{q}"

    is_editable = mnt.access_mode == "read_write" and file_type in ("docx", "xlsx", "pptx", "csv", "odt", "ods", "odp")
    ui_theme = "theme-dark" if theme == "dark" else "theme-classic-light"

    editor_payload: dict[str, Any] = {
        "documentType": doc_type,
        "document": {
            "fileType": file_type,
            "key": doc_key,
            "title": target.name,
            "url": download_url,
            "permissions": {
                "edit": is_editable,
                "download": True,
                "print": True,
                "review": is_editable,
                "comment": is_editable,
            },
        },
        "editorConfig": {
            "mode": "edit" if is_editable else "view",
            "lang": "zh-TW",
            "callbackUrl": callback_url,
            "user": {
                "id": "local-notion-user",
                "name": "Local Notion User",
            },
            "customization": {
                "autosave": True,
                "forcesave": True,
                "compactHeader": True,
                "compactToolbar": False,
                "uiTheme": ui_theme,
                "feedback": False,
                "help": False,
                "features": {
                    "spellcheck": {
                        "mode": False,
                    }
                },
            },
        },
    }

    editor_payload["token"] = _jwt_hs256(editor_payload, cfg["jwt_secret"])

    return {
        "server_url": cfg["server_url"],
        "api_js_url": f"{cfg['server_url']}/web-apps/apps/api/documents/api.js",
        "config": editor_payload,
        "mount_label": mnt.label,
        "name": target.name,
        "read_only": not is_editable,
    }


@router.get("/api/office/download")
def download_for_onlyoffice(
    request: Request,
    mount_id: str = Query(...),
    rel_path: str = Query(...),
    exp: int = Query(...),
    sig: str = Query(...),
) -> FileResponse:
    svc = _svc(request)
    cfg = load_office_config(svc)
    _verify_file_token(mount_id, rel_path, cfg["jwt_secret"], exp, sig)
    _mnt, target = _resolve_mount_file(svc, mount_id, rel_path)
    return FileResponse(str(target), filename=target.name)


@router.post("/api/office/callback")
def onlyoffice_save_callback(
    request: Request,
    body: dict[str, Any],
    mount_id: str = Query(...),
    rel_path: str = Query(...),
    exp: int = Query(...),
    sig: str = Query(...),
) -> dict[str, Any]:
    """Handle ONLYOFFICE Document Server save callback (status 2 = closed & ready, 6 = forcesave)."""
    svc = _svc(request)
    cfg = load_office_config(svc)
    _verify_file_token(mount_id, rel_path, cfg["jwt_secret"], exp, sig)

    status = int(body.get("status") or 0)
    # Status 2: Ready for saving; Status 6: Force save (Ctrl+S / autosave trigger)
    if status in (2, 6):
        dl_url = str(body.get("url") or "").strip()
        if not dl_url:
            return {"error": 1, "message": "Missing download url in callback"}
        mnt, target = _resolve_mount_file(svc, mount_id, rel_path)
        if mnt.access_mode != "read_write":
            return {"error": 1, "message": "Mounted folder is read-only"}

        # Pre-write binary snapshot inside .local-notion/office_backups/
        backup_dir = svc.vault_path / ".local-notion" / "office_backups"
        backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = time.strftime("%Y%m%d_%H%M%S")
        backup_path = backup_dir / f"{stamp}_{target.name}"
        try:
            shutil.copy2(str(target), str(backup_path))
        except Exception:
            pass

        resolved_url = _rewrite_download_url(dl_url, cfg["server_url"])
        tmp_path = target.with_name(f".{target.name}.oo_tmp")
        try:
            req = urllib.request.Request(resolved_url, method="GET")
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            if not data:
                return {"error": 1, "message": "Empty file received from ONLYOFFICE"}
            tmp_path.write_bytes(data)
            os.replace(str(tmp_path), str(target))
        except Exception as exc:
            try:
                tmp_path.unlink(missing_ok=True)
            except OSError:
                pass
            return {"error": 1, "message": f"Failed saving file: {exc}"}

        try:
            svc.mount_manager.index_mount(mount_id)
        except Exception:
            pass

    return {"error": 0}
