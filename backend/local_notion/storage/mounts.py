"""Mounted Local Folders path-traversal jail, 7 document extractors, and MountManager."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import os
import zipfile
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath, PureWindowsPath
from typing import Any
from uuid import uuid4

import docx
import openpyxl
import pptx
import pypdf

from ..config import VaultConfig, ensure_vault_structure
from .fts_index import (
    ConflictError,
    FtsIndex,
    MountReadOnlyError,
    NotFoundError,
    PathSecurityError,
    ValidationError,
)
from .safety import SafetyManager
from .watcher import WriteTokenRegistry, atomic_write_text, compute_file_sha256

__all__ = [
    "ConflictError",
    "MountManager",
    "MountReadOnlyError",
    "MountedFolder",
    "NotFoundError",
    "PathSecurityError",
    "SUPPORTED_MOUNT_EXTENSIONS",
    "ValidationError",
    "extract_text",
    "validate_mount_root",
    "validate_mount_subpath",
]

SUPPORTED_MOUNT_EXTENSIONS: tuple[str, ...] = (
    ".md",
    ".txt",
    ".csv",
    ".pdf",
    ".docx",
    ".doc",
    ".xlsx",
    ".xls",
    ".pptx",
    ".ppt",
)

_SENSITIVE_DIR_PREFIXES: tuple[str, ...] = (
    r"c:\windows",
    r"c:\program files",
    r"c:\program files (x86)",
)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _dynamic_os_prefixes() -> tuple[str, ...]:
    prefixes = list(_SENSITIVE_DIR_PREFIXES)
    for env_key in ("WINDIR", "SYSTEMROOT", "PROGRAMFILES", "PROGRAMFILES(X86)"):
        val = os.environ.get(env_key)
        if val:
            norm = str(Path(val).resolve(strict=False)).replace("/", "\\").rstrip("\\").lower()
            if norm and norm not in prefixes:
                prefixes.append(norm)
    return tuple(prefixes)


def _assert_not_sensitive(path: Path, *, rel_parts: tuple[str, ...] = ()) -> None:
    """Reject OS system directories, .git, .env*, and .local-notion secrets/internals."""
    resolved = path.resolve(strict=False)
    norm_win = str(resolved).replace("/", "\\").rstrip("\\ .").lower()
    for prefix in _dynamic_os_prefixes():
        if norm_win == prefix or norm_win.startswith(prefix + "\\"):
            raise PathSecurityError(f"Sensitive OS directory rejected: {path}")

    all_parts = [p.rstrip(" .").lower() for p in (*resolved.parts, *rel_parts)]
    for part in all_parts:
        if part == ".git" or part == ".env" or part.startswith(".env."):
            raise PathSecurityError(f"Sensitive path segment rejected: {part}")

    for idx, part in enumerate(all_parts):
        if part == ".local-notion":
            nxt = all_parts[idx + 1] if idx + 1 < len(all_parts) else ""
            if nxt in ("", "secrets.enc", ".vault_key") or nxt:
                raise PathSecurityError(f"Protected vault metadata path rejected: {path}")


def validate_mount_root(mount_root: Path) -> Path:
    """Validate an external directory is safe and exists for mounting."""
    raw = Path(mount_root)
    if "\x00" in str(raw):
        raise PathSecurityError("Null byte in mount path")
    resolved = raw.resolve(strict=False)
    # Reject bare drive root like C:\ or /
    if resolved == Path(resolved.anchor):
        raise PathSecurityError(f"Cannot mount filesystem root directly: {resolved}")
    _assert_not_sensitive(resolved)
    if not resolved.exists() or not resolved.is_dir():
        raise ValidationError(
            f"Mount path does not exist or is not a directory: {resolved}",
            details={"absolute_path": str(resolved)},
        )
    return resolved


def validate_mount_subpath(mount_root: Path, rel_path: str) -> Path:
    """Resolve rel_path inside mount_root and raise PathSecurityError (PermissionError) on escape."""
    if not isinstance(rel_path, str) or "\x00" in rel_path:
        raise PathSecurityError(f"Invalid relative path: {rel_path!r}")
    if rel_path.startswith("/") or rel_path.startswith("\\"):
        raise PathSecurityError(f"Absolute path rejected: {rel_path}")
    if PureWindowsPath(rel_path).drive or Path(rel_path).is_absolute():
        raise PathSecurityError(f"Absolute or drive-qualified path rejected: {rel_path}")

    root_resolved = Path(mount_root).resolve(strict=False)
    posix_rel = rel_path.replace("\\", "/")
    for seg in posix_rel.split("/"):
        if seg in ("", ".", ".."):
            continue
        if seg.endswith((".", " ")):
            raise PathSecurityError(
                f"Trailing dot or space in path segment rejected: {seg!r}"
            )
    parts = tuple(p for p in PurePosixPath(posix_rel).parts if p not in ("", "."))

    curr = root_resolved
    for part in parts:
        if part == "..":
            curr = curr.parent
            if not curr.resolve(strict=False).is_relative_to(root_resolved):
                raise PathSecurityError(f"Path escape rejected: {rel_path}")
            continue
        if part.endswith((".", " ")):
            raise PathSecurityError(
                f"Trailing dot or space in path segment rejected: {part!r}"
            )
        curr = curr / part
        is_junction = bool(getattr(curr, "is_junction", lambda: False)())
        if curr.is_symlink() or is_junction or curr.exists():
            curr_resolved = curr.resolve(strict=False)
            if not curr_resolved.is_relative_to(root_resolved):
                raise PathSecurityError(f"Symlink/junction escape rejected: {rel_path}")

    candidate = (root_resolved / rel_path).resolve(strict=False)
    if not candidate.is_relative_to(root_resolved):
        raise PathSecurityError(f"Path escape rejected: {rel_path}")
    _assert_not_sensitive(candidate, rel_parts=parts)
    return candidate


def _decode_text_bytes(raw: bytes) -> str:
    if not raw:
        return ""
    for enc in ("utf-8-sig", "utf-8", "cp950", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def _extract_pdf_bytes(raw: bytes) -> str:
    reader = pypdf.PdfReader(io.BytesIO(raw))
    pages = [(page.extract_text() or "").strip() for page in reader.pages]
    return "\n\n".join(p for p in pages if p)


def _extract_cached_preview_pdf(file_path: Path, preview_cache_dir: Path | None) -> str:
    if preview_cache_dir is None:
        return ""
    try:
        st = file_path.stat()
        cache_key = hashlib.sha1(f"{file_path}:{st.st_mtime_ns}:{st.st_size}".encode("utf-8")).hexdigest()[:16]
        cached_pdf = preview_cache_dir / f"{cache_key}.pdf"
        if cached_pdf.is_file():
            return _extract_pdf_bytes(cached_pdf.read_bytes())
    except Exception:
        return ""
    return ""


def extract_text(path: Path, *, strict: bool = False, preview_cache_dir: Path | None = None) -> str:
    """Extract searchable plain text from supported mounted file types (with cached-PDF fallback for Office)."""
    file_path = Path(path)
    ext = file_path.suffix.lower()
    if not file_path.is_file():
        if strict:
            raise NotFoundError(f"Mounted file not found: {file_path}")
        return ""

    try:
        raw = file_path.read_bytes()
    except OSError as exc:
        if strict:
            raise ValidationError(f"Failed to read file {file_path}: {exc}") from exc
        return ""

    if not raw:
        return ""

    try:
        if ext in (".md", ".txt"):
            return _decode_text_bytes(raw)

        if ext == ".csv":
            decoded = _decode_text_bytes(raw)
            reader = csv.reader(io.StringIO(decoded))
            lines = [" | ".join(cell.strip() for cell in row if cell.strip()) for row in reader]
            return "\n".join(line for line in lines if line)

        if ext == ".pdf":
            return _extract_pdf_bytes(raw)

        if ext == ".docx" or (ext == ".doc" and zipfile.is_zipfile(io.BytesIO(raw))):
            doc = docx.Document(io.BytesIO(raw))
            chunks: list[str] = []
            for p in doc.paragraphs:
                txt = p.text.strip()
                if txt:
                    chunks.append(txt)
            for table in doc.tables:
                for row in table.rows:
                    row_txt = " | ".join(c.text.strip() for c in row.cells if c.text.strip())
                    if row_txt:
                        chunks.append(row_txt)
            out = "\n".join(chunks)
            return out or _extract_cached_preview_pdf(file_path, preview_cache_dir)

        if ext == ".xlsx":
            wb = openpyxl.load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
            try:
                chunks = []
                for sheet_name in wb.sheetnames:
                    ws = wb[sheet_name]
                    chunks.append(f"[{sheet_name}]")
                    for row in ws.iter_rows(values_only=True):
                        vals = [str(v).strip() for v in row if v is not None and str(v).strip()]
                        if vals:
                            chunks.append(" | ".join(vals))
                out = "\n".join(chunks)
                return out or _extract_cached_preview_pdf(file_path, preview_cache_dir)
            finally:
                wb.close()

        if ext == ".pptx":
            prs = pptx.Presentation(io.BytesIO(raw))
            chunks = []
            for idx, slide in enumerate(prs.slides, start=1):
                slide_parts: list[str] = []
                for shape in slide.shapes:
                    if getattr(shape, "has_text_frame", False):
                        txt = shape.text_frame.text.strip()
                        if txt:
                            slide_parts.append(txt)
                    if getattr(shape, "has_table", False):
                        for row in shape.table.rows:
                            row_txt = " | ".join(
                                c.text.strip() for c in row.cells if c.text.strip()
                            )
                            if row_txt:
                                slide_parts.append(row_txt)
                if slide.has_notes_slide:
                    notes_tf = slide.notes_slide.notes_text_frame
                    if notes_tf is not None and notes_tf.text.strip():
                        slide_parts.append(f"Notes: {notes_tf.text.strip()}")
                if slide_parts:
                    chunks.append(f"[Slide {idx}]\n" + "\n".join(slide_parts))
            out = "\n\n".join(chunks)
            return out or _extract_cached_preview_pdf(file_path, preview_cache_dir)

        if ext in (".doc", ".ppt", ".xls"):
            # Legacy binary Office formats: use cached PDF preview text instead of garbled binary bytes
            return _extract_cached_preview_pdf(file_path, preview_cache_dir)

        return _decode_text_bytes(raw)
    except Exception as exc:
        if ext in (".docx", ".doc", ".xlsx", ".xls", ".pptx", ".ppt"):
            fallback = _extract_cached_preview_pdf(file_path, preview_cache_dir)
            if fallback:
                return fallback
        if strict:
            raise ValidationError(f"Failed to extract text from {file_path.name}: {exc}") from exc
        return ""


@dataclass(slots=True)
class MountedFolder:
    id: str
    label: str
    absolute_path: str
    access_mode: str = "read_only"
    watch_enabled: bool = True
    include_in_graphify: bool = True
    last_indexed_at: str | None = None


def _mount_file_id(mount_id: str, rel_path: str) -> str:
    norm_rel = rel_path.replace("\\", "/").lower()
    return "mf_" + hashlib.sha1(f"{mount_id}:{norm_rel}".encode("utf-8")).hexdigest()[:12]


class MountManager:
    """Manages zero-copy MountedFolders, path security, R/O enforcement, and FTS indexing."""

    def __init__(
        self,
        vault_path: Path,
        *,
        fts_index: FtsIndex | None = None,
        safety: SafetyManager | None = None,
        tokens: WriteTokenRegistry | None = None,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        ensure_vault_structure(self.vault_path)
        self.tokens = tokens if tokens is not None else WriteTokenRegistry()
        self.fts_index = (
            fts_index
            if fts_index is not None
            else FtsIndex(self.vault_path / ".local-notion" / "index.sqlite")
        )
        self.safety = (
            safety
            if safety is not None
            else SafetyManager(
                self.vault_path,
                db_path=self.fts_index.db_path,
                tokens=self.tokens,
                fts_index=self.fts_index,
            )
        )
        self._reconcile_config_to_db()

    def _config_path(self) -> Path:
        return self.vault_path / ".local-notion" / "config.json"

    def _load_config(self) -> VaultConfig:
        cfg_path = self._config_path()
        if not cfg_path.is_file():
            return ensure_vault_structure(self.vault_path)
        raw = json.loads(cfg_path.read_text(encoding="utf-8"))
        raw["vault_path"] = str(self.vault_path)
        return VaultConfig.model_validate(raw)

    def _save_mounts_to_config(self, mounts: list[MountedFolder]) -> None:
        cfg = self._load_config()
        cfg.mounts = [asdict(m) for m in mounts]
        atomic_write_text(
            self._config_path(),
            json.dumps(cfg.model_dump(mode="json"), indent=2, ensure_ascii=False),
            tokens=self.tokens,
        )

    def _reconcile_config_to_db(self) -> None:
        cfg = self._load_config()
        for item in cfg.mounts:
            if isinstance(item, dict) and item.get("id") and item.get("absolute_path"):
                self.fts_index.upsert_mounted_folder(item)

    def _row_to_mount(self, row: Any) -> MountedFolder:
        return MountedFolder(
            id=row["id"],
            label=row["label"],
            absolute_path=row["absolute_path"],
            access_mode=row["access_mode"],
            watch_enabled=bool(row["watch_enabled"]),
            include_in_graphify=bool(row["include_in_graphify"]),
            last_indexed_at=row["last_indexed_at"],
        )

    def list_mounts(self) -> list[MountedFolder]:
        with self.fts_index._lock, self.fts_index._connect() as conn:
            rows = conn.execute("SELECT * FROM mounted_folders ORDER BY label, id").fetchall()
        return [self._row_to_mount(r) for r in rows]

    def get_mount(self, mount_id: str) -> MountedFolder:
        with self.fts_index._lock, self.fts_index._connect() as conn:
            row = conn.execute(
                "SELECT * FROM mounted_folders WHERE id = ?",
                (mount_id,),
            ).fetchone()
        if row is None:
            raise NotFoundError(f"Mounted folder not found: {mount_id}")
        return self._row_to_mount(row)

    def add_mount(
        self,
        label: str,
        absolute_path: str | Path,
        access_mode: str = "read_only",
        watch_enabled: bool = True,
        include_in_graphify: bool = True,
    ) -> MountedFolder:
        if access_mode not in ("read_write", "read_only"):
            raise ValidationError(f"Invalid access_mode: {access_mode}")
        clean_label = (label or "").strip()
        if not clean_label:
            raise ValidationError("Mount label cannot be empty")
        root = validate_mount_root(Path(absolute_path))
        norm_root = str(root).lower()
        for existing in self.list_mounts():
            if str(Path(existing.absolute_path).resolve(strict=False)).lower() == norm_root:
                raise ConflictError(
                    f"Folder already mounted: {root}",
                    details={"mount_id": existing.id, "absolute_path": str(root)},
                )

        mount = MountedFolder(
            id=f"mnt_{uuid4().hex[:10]}",
            label=clean_label,
            absolute_path=str(root),
            access_mode=access_mode,
            watch_enabled=bool(watch_enabled),
            include_in_graphify=bool(include_in_graphify),
            last_indexed_at=None,
        )
        self.fts_index.upsert_mounted_folder(asdict(mount))
        self.index_mount(mount.id)
        updated = self.get_mount(mount.id)
        self._save_mounts_to_config(self.list_mounts())
        return updated

    def update_mount(
        self,
        mount_id: str,
        *,
        label: str | None = None,
        access_mode: str | None = None,
        watch_enabled: bool | None = None,
        include_in_graphify: bool | None = None,
    ) -> MountedFolder:
        mount = self.get_mount(mount_id)
        if access_mode is not None:
            if access_mode not in ("read_write", "read_only"):
                raise ValidationError(f"Invalid access_mode: {access_mode}")
            mount.access_mode = access_mode
        if label is not None:
            clean = label.strip()
            if not clean:
                raise ValidationError("Mount label cannot be empty")
            mount.label = clean
        if watch_enabled is not None:
            mount.watch_enabled = bool(watch_enabled)
        if include_in_graphify is not None:
            mount.include_in_graphify = bool(include_in_graphify)

        self.fts_index.upsert_mounted_folder(asdict(mount))
        self._save_mounts_to_config(self.list_mounts())
        return self.get_mount(mount_id)

    def detach_mount(self, mount_id: str) -> bool:
        """Detach mount metadata & FTS entries without ever deleting files on disk."""
        self.get_mount(mount_id)
        with self.fts_index._lock, self.fts_index._connect(commit=True) as conn:
            file_rows = conn.execute(
                "SELECT id, absolute_path FROM mounted_files_meta WHERE mount_id = ?",
                (mount_id,),
            ).fetchall()
            for r in file_rows:
                conn.execute(
                    "DELETE FROM fts_documents WHERE doc_id = ? AND doc_type = 'mounted_file'",
                    (r["id"],),
                )
                conn.execute("DELETE FROM sync_state WHERE entity_id = ?", (r["id"],))
            conn.execute("DELETE FROM mounted_folders WHERE id = ?", (mount_id,))
        self._save_mounts_to_config(self.list_mounts())
        return True

    def index_mount(self, mount_id: str) -> int:
        mount = self.get_mount(mount_id)
        mount_root = Path(mount.absolute_path).resolve(strict=False)
        if not mount_root.is_dir():
            return 0

        indexed = 0
        seen_ids: set[str] = set()
        for root_dir, dirnames, filenames in os.walk(mount_root):
            dirnames[:] = [
                d
                for d in sorted(dirnames)
                if d.rstrip(" .").lower() not in {".git", ".local-notion", ".trash"}
                and not d.rstrip(" .").lower().startswith(".env")
            ]
            for fname in sorted(filenames):
                if fname.startswith("~$"):
                    continue
                fpath = Path(root_dir) / fname
                if fpath.suffix.lower() not in SUPPORTED_MOUNT_EXTENSIONS:
                    continue
                rel_str = fpath.relative_to(mount_root).as_posix()
                try:
                    safe_path = validate_mount_subpath(mount_root, rel_str)
                except PermissionError:
                    continue
                if not safe_path.is_file():
                    continue
                try:
                    stat_res = safe_path.stat()
                except OSError:
                    continue
                try:
                    sha = compute_file_sha256(safe_path)
                except OSError:
                    sha = hashlib.sha256(
                        f"{safe_path}:{stat_res.st_mtime_ns}:{stat_res.st_size}".encode("utf-8")
                    ).hexdigest()
                preview_cache_dir = self.vault_path / ".local-notion" / "preview_cache"
                extracted = extract_text(safe_path, strict=False, preview_cache_dir=preview_cache_dir)
                file_id = _mount_file_id(mount_id, rel_str)
                seen_ids.add(file_id)
                updated_at = datetime.fromtimestamp(stat_res.st_mtime, tz=timezone.utc).strftime(
                    "%Y-%m-%dT%H:%M:%SZ"
                )
                self.fts_index.upsert_mounted_file(
                    {
                        "id": file_id,
                        "mount_id": mount_id,
                        "relative_path": rel_str,
                        "absolute_path": str(safe_path),
                        "file_ext": safe_path.suffix.lower(),
                        "size_bytes": stat_res.st_size,
                        "sha256": sha,
                        "extracted_preview": extracted[:400],
                        "updated_at": updated_at,
                    },
                    extracted_text=extracted,
                    sha256_hex=sha,
                    mtime_ns=stat_res.st_mtime_ns,
                    sync_file_path=safe_path,
                )
                indexed += 1

        with self.fts_index._lock, self.fts_index._connect(commit=True) as conn:
            existing_rows = conn.execute(
                "SELECT id FROM mounted_files_meta WHERE mount_id = ?",
                (mount_id,),
            ).fetchall()
            for row in existing_rows:
                if row["id"] not in seen_ids:
                    conn.execute(
                        "DELETE FROM fts_documents WHERE doc_id = ? AND doc_type = 'mounted_file'",
                        (row["id"],),
                    )
                    conn.execute("DELETE FROM sync_state WHERE entity_id = ?", (row["id"],))
                    conn.execute("DELETE FROM mounted_files_meta WHERE id = ?", (row["id"],))
            conn.execute(
                "UPDATE mounted_folders SET last_indexed_at = ? WHERE id = ?",
                (_utc_now_iso(), mount_id),
            )
        return indexed

    def refresh_file_index(self, mount_id: str, rel_path: str) -> str:
        """Re-extract and upsert a single mounted file into FTS5 (e.g. after PDF preview generation)."""
        mount = self.get_mount(mount_id)
        mount_root = Path(mount.absolute_path).resolve(strict=False)
        safe_path = validate_mount_subpath(mount_root, rel_path)
        if not safe_path.is_file():
            return ""
        norm_rel = safe_path.relative_to(mount_root).as_posix()
        stat_res = safe_path.stat()
        sha = compute_file_sha256(safe_path)
        preview_cache_dir = self.vault_path / ".local-notion" / "preview_cache"
        extracted = extract_text(safe_path, strict=False, preview_cache_dir=preview_cache_dir)
        file_id = _mount_file_id(mount_id, norm_rel)
        updated_at = datetime.fromtimestamp(stat_res.st_mtime, tz=timezone.utc).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
        self.fts_index.upsert_mounted_file(
            {
                "id": file_id,
                "mount_id": mount_id,
                "relative_path": norm_rel,
                "absolute_path": str(safe_path),
                "file_ext": safe_path.suffix.lower(),
                "size_bytes": stat_res.st_size,
                "sha256": sha,
                "extracted_preview": extracted[:400],
                "updated_at": updated_at,
            },
            extracted_text=extracted,
            sha256_hex=sha,
            mtime_ns=stat_res.st_mtime_ns,
            sync_file_path=safe_path,
        )
        return extracted

    def list_files(self, mount_id: str, rel_path: str = "") -> list[dict[str, Any]]:
        mount = self.get_mount(mount_id)
        mount_root = Path(mount.absolute_path).resolve(strict=False)
        target_dir = (
            validate_mount_subpath(mount_root, rel_path) if rel_path.strip() else mount_root
        )
        if not target_dir.exists() or not target_dir.is_dir():
            raise NotFoundError(f"Directory not found in mount {mount_id}: {rel_path}")

        entries: list[dict[str, Any]] = []
        for item in sorted(target_dir.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower())):
            low = item.name.rstrip(" .").lower()
            if low in {".git", ".local-notion", ".trash"} or low == ".env" or low.startswith(".env."):
                continue
            item_rel = item.relative_to(mount_root).as_posix()
            try:
                validate_mount_subpath(mount_root, item_rel)
            except PermissionError:
                continue
            stat_res = item.stat()
            entries.append(
                {
                    "name": item.name,
                    "relative_path": item_rel,
                    "is_dir": item.is_dir(),
                    "size_bytes": 0 if item.is_dir() else stat_res.st_size,
                    "ext": "" if item.is_dir() else item.suffix.lower(),
                    "updated_at": datetime.fromtimestamp(
                        stat_res.st_mtime, tz=timezone.utc
                    ).strftime("%Y-%m-%dT%H:%M:%SZ"),
                }
            )
        return entries

    def read_file(self, mount_id: str, rel_path: str) -> dict[str, Any]:
        mount = self.get_mount(mount_id)
        mount_root = Path(mount.absolute_path).resolve(strict=False)
        target = validate_mount_subpath(mount_root, rel_path)
        if not target.is_file():
            raise NotFoundError(f"Mounted file not found: {rel_path}")
        norm_rel = target.relative_to(mount_root).as_posix()
        ext = target.suffix.lower()
        preview_cache_dir = self.vault_path / ".local-notion" / "preview_cache"
        content_text = extract_text(target, strict=False, preview_cache_dir=preview_cache_dir)
        editable = mount.access_mode == "read_write" and ext in (".md", ".txt", ".csv")
        return {
            "relative_path": norm_rel,
            "ext": ext,
            "content_text": content_text,
            "editable": editable,
        }

    def write_file(
        self,
        mount_id: str,
        rel_path: str,
        content_text: str,
        *,
        actor: str = "user",
    ) -> dict[str, Any]:
        mount = self.get_mount(mount_id)
        mount_root = Path(mount.absolute_path).resolve(strict=False)
        target = validate_mount_subpath(mount_root, rel_path)
        if mount.access_mode == "read_only":
            raise MountReadOnlyError(
                f"Mount '{mount.label}' is read_only; write rejected",
                details={"mount_id": mount_id, "relative_path": rel_path},
            )
        norm_rel = target.relative_to(mount_root).as_posix()
        file_id = _mount_file_id(mount_id, norm_rel)
        if target.is_file():
            self.safety.create_snapshot(
                "mounted_file",
                file_id,
                target,
                actor=actor,
                reason="pre_write",
            )
        sha = atomic_write_text(target, content_text, tokens=self.tokens)
        stat_res = target.stat()
        updated_at = datetime.fromtimestamp(stat_res.st_mtime, tz=timezone.utc).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
        extracted = extract_text(target, strict=False)
        self.fts_index.upsert_mounted_file(
            {
                "id": file_id,
                "mount_id": mount_id,
                "relative_path": norm_rel,
                "absolute_path": str(target),
                "file_ext": target.suffix.lower(),
                "size_bytes": stat_res.st_size,
                "sha256": sha,
                "extracted_preview": extracted[:400],
                "updated_at": updated_at,
            },
            extracted_text=extracted,
            sha256_hex=sha,
            mtime_ns=stat_res.st_mtime_ns,
            sync_file_path=target,
        )
        return {"saved": True, "sha256": sha}

    def delete_file(
        self,
        mount_id: str,
        rel_path: str,
        *,
        actor: str = "user",
    ) -> dict[str, Any]:
        mount = self.get_mount(mount_id)
        mount_root = Path(mount.absolute_path).resolve(strict=False)
        target = validate_mount_subpath(mount_root, rel_path)
        if mount.access_mode == "read_only":
            raise MountReadOnlyError(
                f"Mount '{mount.label}' is read_only; delete rejected",
                details={"mount_id": mount_id, "relative_path": rel_path},
            )
        if not target.exists():
            raise NotFoundError(f"Mounted file not found: {rel_path}")
        norm_rel = target.relative_to(mount_root).as_posix()
        file_id = _mount_file_id(mount_id, norm_rel)
        manifest = self.safety.soft_delete(
            target,
            item_type="mounted_file",
            entity_id=file_id,
            title=target.name,
            actor=actor,
            mount_id=mount_id,
            relative_path=norm_rel,
        )
        self.fts_index.delete_document(file_id, "mounted_file", file_path=target)
        return {"trashed": True, "trash_id": manifest.trash_id}
