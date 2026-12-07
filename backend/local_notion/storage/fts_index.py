"""SQLite 3.50 WAL + FTS5 index DDL, health verification, and FtsIndex manager."""

from __future__ import annotations

import csv
import hashlib
import json
import os
import re
import sqlite3
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from .markdown import blocks_plain_text, parse_page, word_count

INDEX_DDL = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sync_state (
    file_path TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    sha256 TEXT NOT NULL,
    mtime_ns INTEGER NOT NULL,
    last_synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pages_meta (
    id TEXT PRIMARY KEY,
    parent_id TEXT,
    title TEXT NOT NULL,
    icon TEXT,
    cover TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    font TEXT NOT NULL DEFAULT 'sans',
    small_text INTEGER NOT NULL DEFAULT 0,
    full_width INTEGER NOT NULL DEFAULT 0,
    locked INTEGER NOT NULL DEFAULT 0,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    file_path TEXT NOT NULL UNIQUE,
    word_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS databases_meta (
    id TEXT PRIMARY KEY,
    page_id TEXT,
    name TEXT NOT NULL,
    dir_path TEXT NOT NULL UNIQUE,
    default_view_id TEXT NOT NULL,
    row_detail_mode TEXT NOT NULL DEFAULT 'side_drawer',
    schema_json TEXT NOT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS database_rows_meta (
    id TEXT PRIMARY KEY,
    database_id TEXT NOT NULL REFERENCES databases_meta(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    cells_json TEXT NOT NULL,
    detail_file_path TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meetings_meta (
    id TEXT PRIMARY KEY,
    page_id TEXT,
    title TEXT NOT NULL,
    meeting_date TEXT NOT NULL,
    dir_path TEXT NOT NULL UNIQUE,
    audio_path TEXT NOT NULL,
    duration_sec REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'idle',
    glossary_id TEXT,
    target_db_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mounted_folders (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    absolute_path TEXT NOT NULL UNIQUE,
    access_mode TEXT NOT NULL CHECK (access_mode IN ('read_write', 'read_only')),
    watch_enabled INTEGER NOT NULL DEFAULT 1,
    include_in_graphify INTEGER NOT NULL DEFAULT 1,
    last_indexed_at TEXT
);

CREATE TABLE IF NOT EXISTS mounted_files_meta (
    id TEXT PRIMARY KEY,
    mount_id TEXT NOT NULL REFERENCES mounted_folders(id) ON DELETE CASCADE,
    relative_path TEXT NOT NULL,
    absolute_path TEXT NOT NULL UNIQUE,
    file_ext TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL,
    extracted_preview TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS snapshots (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    file_path TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    snapshot_file TEXT NOT NULL,
    actor TEXT NOT NULL DEFAULT 'user',
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS action_audit_log (
    id TEXT PRIMARY KEY,
    trace_id TEXT,
    agent_id TEXT,
    tool_name TEXT NOT NULL,
    action_type TEXT NOT NULL,
    target_path TEXT NOT NULL,
    target_id TEXT,
    autonomy_level TEXT NOT NULL CHECK (autonomy_level IN ('L1', 'L2', 'L3')),
    before_snapshot_id TEXT,
    trash_id TEXT,
    after_hash TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending', 'executed', 'undone', 'denied', 'failed')),
    detail_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    undone_at TEXT
);

CREATE VIRTUAL TABLE IF NOT EXISTS fts_documents USING fts5(
    doc_id UNINDEXED,
    doc_type UNINDEXED,
    source_path UNINDEXED,
    title,
    body,
    tags,
    tokenize = 'unicode61'
);
"""


def check_fts5_support(db_path: Path | None = None) -> tuple[bool, str]:
    """Verify live SQLite FTS5 compilation and initialize WAL schema if db_path is given."""
    target = ":memory:" if db_path is None else str(db_path)
    conn = sqlite3.connect(target)
    try:
        if db_path is not None:
            conn.executescript(INDEX_DDL)
        else:
            conn.execute(
                "CREATE VIRTUAL TABLE _fts_probe USING fts5(body, tokenize = 'unicode61')"
            )
            conn.execute("INSERT INTO _fts_probe(body) VALUES ('probe')")
            row = conn.execute(
                "SELECT body FROM _fts_probe WHERE _fts_probe MATCH 'probe'"
            ).fetchone()
            if row is None:
                return False, sqlite3.sqlite_version
        return True, sqlite3.sqlite_version
    except sqlite3.OperationalError:
        return False, sqlite3.sqlite_version
    finally:
        conn.close()


# ----------------------------------------------------------------------------------------
# Shared Storage Domain Exceptions (mapped to HTTP status codes by M2b API routers)
# ----------------------------------------------------------------------------------------


class StorageError(Exception):
    """Base domain exception for Local Notion+ storage & sync layers."""

    default_code: str = "STORAGE_ERROR"
    default_status_code: int = 500

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        status_code: int | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.code = code or self.default_code
        self.status_code = status_code or self.default_status_code
        self.details = dict(details or {})

    def to_dict(self) -> dict[str, Any]:
        return {
            "error": {
                "code": self.code,
                "message": self.message,
                "details": self.details,
            }
        }


class NotFoundError(StorageError):
    default_code = "NOT_FOUND"
    default_status_code = 404


class ValidationError(StorageError):
    default_code = "VALIDATION_ERROR"
    default_status_code = 400


class ConfirmationRequiredError(ValidationError):
    default_code = "CONFIRMATION_REQUIRED"
    default_status_code = 400


class ConflictError(StorageError):
    default_code = "CONFLICT"
    default_status_code = 409


class PageLockedError(ConflictError):
    default_code = "PAGE_LOCKED"
    default_status_code = 409


class PathSecurityError(StorageError, PermissionError):
    default_code = "PATH_SECURITY_ERROR"
    default_status_code = 403


class MountReadOnlyError(StorageError, PermissionError):
    default_code = "MOUNT_READ_ONLY"
    default_status_code = 403


# ----------------------------------------------------------------------------------------
# Helpers & FtsIndex Manager
# ----------------------------------------------------------------------------------------

_RE_FTS_TOKEN = re.compile(r"[\w\u4e00-\u9fff\u3040-\u30ff]+\*?")
_RE_CJK = re.compile(r"[\u4e00-\u9fff\u3040-\u30ff]")


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def normalize_sync_path(path: str | Path) -> str:
    """Return a canonical normalized path key for sync_state across Windows/POSIX."""
    return str(Path(path).resolve(strict=False)).lower()


def sanitize_fts_query(query: str) -> str:
    """Convert arbitrary user input into a safe FTS5 MATCH expression."""
    cleaned = query.strip()
    if not cleaned:
        return ""
    raw_tokens = _RE_FTS_TOKEN.findall(cleaned)
    terms: list[str] = []
    for tok in raw_tokens:
        if tok.endswith("*"):
            stem = tok[:-1]
            if stem:
                terms.append(f'"{stem}"*')
        elif tok:
            terms.append(f'"{tok}"')
    return " ".join(terms)


def _file_sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class FtsIndex:
    """SQLite WAL + FTS5 index manager with short-lived per-op connections."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = Path(db_path).resolve()
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self.ensure_schema()

    def ensure_schema(self) -> None:
        with self._lock:
            ok, ver = check_fts5_support(self.db_path)
            if not ok:
                raise StorageError(
                    f"SQLite FTS5 is not supported in runtime {ver}",
                    code="FTS5_UNSUPPORTED",
                    status_code=500,
                )

    @contextmanager
    def _connect(self, *, commit: bool = False) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(
            str(self.db_path),
            timeout=10.0,
            check_same_thread=False,
        )
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA foreign_keys = ON;")
            conn.execute("PRAGMA busy_timeout = 5000;")
            yield conn
            if commit:
                conn.commit()
        except Exception:
            if commit:
                conn.rollback()
            raise
        finally:
            conn.close()

    def _upsert_sync_state_conn(
        self,
        conn: sqlite3.Connection,
        file_path: str | Path,
        entity_type: str,
        entity_id: str,
        sha256_hex: str,
        mtime_ns: int,
        last_synced_at: str | None = None,
    ) -> None:
        key = normalize_sync_path(file_path)
        stamp = last_synced_at or _utc_now_iso()
        conn.execute(
            """
            INSERT INTO sync_state (file_path, entity_type, entity_id, sha256, mtime_ns, last_synced_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(file_path) DO UPDATE SET
                entity_type = excluded.entity_type,
                entity_id = excluded.entity_id,
                sha256 = excluded.sha256,
                mtime_ns = excluded.mtime_ns,
                last_synced_at = excluded.last_synced_at
            """,
            (key, entity_type, entity_id, sha256_hex, int(mtime_ns), stamp),
        )

    def get_sync_state(self, file_path: str | Path) -> dict[str, Any] | None:
        key = normalize_sync_path(file_path)
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM sync_state WHERE file_path = ?",
                (key,),
            ).fetchone()
            if row is None and isinstance(file_path, str):
                row = conn.execute(
                    "SELECT * FROM sync_state WHERE file_path = ?",
                    (file_path,),
                ).fetchone()
            return dict(row) if row is not None else None

    def upsert_sync_state(
        self,
        file_path: str | Path,
        entity_type: str,
        entity_id: str,
        sha256_hex: str,
        mtime_ns: int,
        last_synced_at: str | None = None,
    ) -> None:
        with self._lock, self._connect(commit=True) as conn:
            self._upsert_sync_state_conn(
                conn,
                file_path,
                entity_type,
                entity_id,
                sha256_hex,
                mtime_ns,
                last_synced_at,
            )

    def delete_sync_state(self, file_path: str | Path) -> None:
        key = normalize_sync_path(file_path)
        with self._lock, self._connect(commit=True) as conn:
            conn.execute("DELETE FROM sync_state WHERE file_path = ?", (key,))
            if isinstance(file_path, str) and file_path != key:
                conn.execute("DELETE FROM sync_state WHERE file_path = ?", (file_path,))

    def list_sync_states(self, entity_type: str | None = None) -> list[dict[str, Any]]:
        with self._lock, self._connect() as conn:
            if entity_type:
                rows = conn.execute(
                    "SELECT * FROM sync_state WHERE entity_type = ? ORDER BY file_path",
                    (entity_type,),
                ).fetchall()
            else:
                rows = conn.execute("SELECT * FROM sync_state ORDER BY file_path").fetchall()
            return [dict(r) for r in rows]

    def upsert_page(
        self,
        meta: dict[str, Any],
        body_text: str,
        sha256_hex: str | None = None,
        mtime_ns: int | None = None,
        *,
        sync_file_path: str | Path | None = None,
    ) -> None:
        page_id = str(meta["id"])
        title = str(meta.get("title") or "")
        tags_raw = meta.get("tags", [])
        if isinstance(tags_raw, str):
            try:
                tags_list = json.loads(tags_raw)
            except ValueError:
                tags_list = [tags_raw] if tags_raw else []
        else:
            tags_list = [str(t) for t in (tags_raw or [])]
        tags_json = meta.get("tags_json") or json.dumps(tags_list, ensure_ascii=False)
        tags_text = " ".join(tags_list)
        file_path = str(meta["file_path"]).replace("\\", "/")
        sort_order = int(meta.get("sort_order", meta.get("order", 0)) or 0)
        now = _utc_now_iso()
        created_at = str(meta.get("created_at") or now)
        updated_at = str(meta.get("updated_at") or now)

        with self._lock, self._connect(commit=True) as conn:
            conn.execute(
                "DELETE FROM pages_meta WHERE file_path = ? AND id != ?",
                (file_path, page_id),
            )
            conn.execute(
                """
                INSERT INTO pages_meta (
                    id, parent_id, title, icon, cover, tags_json, font,
                    small_text, full_width, locked, is_favorite, sort_order,
                    file_path, word_count, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    parent_id = excluded.parent_id,
                    title = excluded.title,
                    icon = excluded.icon,
                    cover = excluded.cover,
                    tags_json = excluded.tags_json,
                    font = excluded.font,
                    small_text = excluded.small_text,
                    full_width = excluded.full_width,
                    locked = excluded.locked,
                    is_favorite = excluded.is_favorite,
                    sort_order = excluded.sort_order,
                    file_path = excluded.file_path,
                    word_count = excluded.word_count,
                    created_at = excluded.created_at,
                    updated_at = excluded.updated_at
                """,
                (
                    page_id,
                    meta.get("parent_id"),
                    title,
                    meta.get("icon"),
                    meta.get("cover"),
                    tags_json,
                    str(meta.get("font") or "sans"),
                    1 if meta.get("small_text") else 0,
                    1 if meta.get("full_width") else 0,
                    1 if meta.get("locked") else 0,
                    1 if meta.get("is_favorite") else 0,
                    sort_order,
                    file_path,
                    int(meta.get("word_count") or 0),
                    created_at,
                    updated_at,
                ),
            )
            conn.execute(
                "DELETE FROM fts_documents WHERE doc_id = ? AND doc_type = 'page'",
                (page_id,),
            )
            conn.execute(
                """
                INSERT INTO fts_documents (doc_id, doc_type, source_path, title, body, tags)
                VALUES (?, 'page', ?, ?, ?, ?)
                """,
                (page_id, file_path, title, body_text, tags_text),
            )
            if sha256_hex is not None:
                target_sync = sync_file_path if sync_file_path is not None else file_path
                self._upsert_sync_state_conn(
                    conn,
                    target_sync,
                    "page",
                    page_id,
                    sha256_hex,
                    mtime_ns if mtime_ns is not None else 0,
                    updated_at,
                )

    def upsert_database(
        self,
        db_meta: dict[str, Any],
        sha256_hex: str | None = None,
        mtime_ns: int | None = None,
        *,
        sync_file_path: str | Path | None = None,
    ) -> None:
        db_id = str(db_meta["id"])
        dir_path = str(db_meta["dir_path"]).replace("\\", "/")
        schema_json = db_meta.get("schema_json")
        if not isinstance(schema_json, str):
            schema_json = json.dumps(db_meta.get("schema", {}), ensure_ascii=False)
        now = _utc_now_iso()
        created_at = str(db_meta.get("created_at") or now)
        updated_at = str(db_meta.get("updated_at") or now)

        with self._lock, self._connect(commit=True) as conn:
            conn.execute(
                "DELETE FROM databases_meta WHERE dir_path = ? AND id != ?",
                (dir_path, db_id),
            )
            conn.execute(
                """
                INSERT INTO databases_meta (
                    id, page_id, name, dir_path, default_view_id, row_detail_mode,
                    schema_json, row_count, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    page_id = excluded.page_id,
                    name = excluded.name,
                    dir_path = excluded.dir_path,
                    default_view_id = excluded.default_view_id,
                    row_detail_mode = excluded.row_detail_mode,
                    schema_json = excluded.schema_json,
                    row_count = excluded.row_count,
                    created_at = excluded.created_at,
                    updated_at = excluded.updated_at
                """,
                (
                    db_id,
                    db_meta.get("page_id"),
                    str(db_meta.get("name") or db_id),
                    dir_path,
                    str(db_meta.get("default_view_id") or "vw_table"),
                    str(db_meta.get("row_detail_mode") or "side_drawer"),
                    schema_json,
                    int(db_meta.get("row_count") or 0),
                    created_at,
                    updated_at,
                ),
            )
            if sha256_hex is not None:
                target_sync = sync_file_path if sync_file_path is not None else dir_path
                self._upsert_sync_state_conn(
                    conn,
                    target_sync,
                    "database",
                    db_id,
                    sha256_hex,
                    mtime_ns if mtime_ns is not None else 0,
                    updated_at,
                )

    def upsert_db_row(
        self,
        row_meta: dict[str, Any],
        body_text: str = "",
        sha256_hex: str | None = None,
        mtime_ns: int | None = None,
        *,
        sync_file_path: str | Path | None = None,
    ) -> None:
        row_id = str(row_meta["id"])
        db_id = str(row_meta["database_id"])
        title = str(row_meta.get("title") or row_id)
        cells = row_meta.get("cells")
        cells_json = row_meta.get("cells_json")
        if cells_json is None:
            cells_json = json.dumps(cells or {}, ensure_ascii=False)
        detail_path = row_meta.get("detail_file_path")
        if detail_path is not None:
            detail_path = str(detail_path).replace("\\", "/")
        source_path = str(row_meta.get("source_path") or detail_path or f"databases/{db_id}/data.csv").replace("\\", "/")
        sort_order = int(row_meta.get("sort_order") or 0)
        now = _utc_now_iso()
        created_at = str(row_meta.get("created_at") or now)
        updated_at = str(row_meta.get("updated_at") or now)

        if cells is None:
            try:
                cells = json.loads(cells_json)
            except ValueError:
                cells = {}
        cell_values = " ".join(str(v) for v in cells.values() if v not in (None, ""))
        combined_body = "\n".join(part for part in (cell_values, body_text) if part)
        base_tags = str(row_meta.get("tags") or db_id)
        tags_text = f"{base_tags} {row_id}".strip() if row_id not in base_tags else base_tags

        with self._lock, self._connect(commit=True) as conn:
            conn.execute(
                """
                INSERT INTO database_rows_meta (
                    id, database_id, title, cells_json, detail_file_path,
                    sort_order, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    database_id = excluded.database_id,
                    title = excluded.title,
                    cells_json = excluded.cells_json,
                    detail_file_path = excluded.detail_file_path,
                    sort_order = excluded.sort_order,
                    created_at = excluded.created_at,
                    updated_at = excluded.updated_at
                """,
                (
                    row_id,
                    db_id,
                    title,
                    cells_json,
                    detail_path,
                    sort_order,
                    created_at,
                    updated_at,
                ),
            )
            conn.execute(
                "DELETE FROM fts_documents WHERE doc_id = ? AND doc_type = 'db_row'",
                (row_id,),
            )
            conn.execute(
                """
                INSERT INTO fts_documents (doc_id, doc_type, source_path, title, body, tags)
                VALUES (?, 'db_row', ?, ?, ?, ?)
                """,
                (row_id, source_path, title, combined_body, tags_text),
            )
            if sha256_hex is not None:
                target_sync = sync_file_path if sync_file_path is not None else source_path
                self._upsert_sync_state_conn(
                    conn,
                    target_sync,
                    "db_row",
                    row_id,
                    sha256_hex,
                    mtime_ns if mtime_ns is not None else 0,
                    updated_at,
                )

    def upsert_meeting(
        self,
        meta: dict[str, Any],
        body_text: str,
        sha256_hex: str | None = None,
        mtime_ns: int | None = None,
        *,
        sync_file_path: str | Path | None = None,
    ) -> None:
        mtg_id = str(meta["id"])
        title = str(meta.get("title") or mtg_id)
        dir_path = str(meta["dir_path"]).replace("\\", "/")
        audio_path = str(meta.get("audio_path") or f"{dir_path}/audio.wav").replace("\\", "/")
        source_path = str(meta.get("source_path") or f"{dir_path}/transcript.md").replace("\\", "/")
        now = _utc_now_iso()
        created_at = str(meta.get("created_at") or now)
        updated_at = str(meta.get("updated_at") or now)
        tags_text = str(meta.get("tags") or meta.get("meeting_date") or meta.get("date") or "")

        with self._lock, self._connect(commit=True) as conn:
            conn.execute(
                "DELETE FROM meetings_meta WHERE dir_path = ? AND id != ?",
                (dir_path, mtg_id),
            )
            conn.execute(
                """
                INSERT INTO meetings_meta (
                    id, page_id, title, meeting_date, dir_path, audio_path,
                    duration_sec, status, glossary_id, target_db_id, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    page_id = excluded.page_id,
                    title = excluded.title,
                    meeting_date = excluded.meeting_date,
                    dir_path = excluded.dir_path,
                    audio_path = excluded.audio_path,
                    duration_sec = excluded.duration_sec,
                    status = excluded.status,
                    glossary_id = excluded.glossary_id,
                    target_db_id = excluded.target_db_id,
                    created_at = excluded.created_at,
                    updated_at = excluded.updated_at
                """,
                (
                    mtg_id,
                    meta.get("page_id"),
                    title,
                    str(meta.get("meeting_date") or meta.get("date") or ""),
                    dir_path,
                    audio_path,
                    float(meta.get("duration_sec") or 0.0),
                    str(meta.get("status") or "idle"),
                    meta.get("glossary_id"),
                    meta.get("target_db_id"),
                    created_at,
                    updated_at,
                ),
            )
            conn.execute(
                "DELETE FROM fts_documents WHERE doc_id = ? AND doc_type = 'meeting'",
                (mtg_id,),
            )
            conn.execute(
                """
                INSERT INTO fts_documents (doc_id, doc_type, source_path, title, body, tags)
                VALUES (?, 'meeting', ?, ?, ?, ?)
                """,
                (mtg_id, source_path, title, body_text, tags_text),
            )
            if sha256_hex is not None:
                target_sync = sync_file_path if sync_file_path is not None else source_path
                self._upsert_sync_state_conn(
                    conn,
                    target_sync,
                    "meeting",
                    mtg_id,
                    sha256_hex,
                    mtime_ns if mtime_ns is not None else 0,
                    updated_at,
                )

    def upsert_mounted_folder(self, mount_meta: dict[str, Any]) -> None:
        mount_id = str(mount_meta["id"])
        abs_path = str(Path(mount_meta["absolute_path"]).resolve(strict=False))
        with self._lock, self._connect(commit=True) as conn:
            conn.execute(
                "DELETE FROM mounted_folders WHERE absolute_path = ? AND id != ?",
                (abs_path, mount_id),
            )
            conn.execute(
                """
                INSERT INTO mounted_folders (
                    id, label, absolute_path, access_mode, watch_enabled,
                    include_in_graphify, last_indexed_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    label = excluded.label,
                    absolute_path = excluded.absolute_path,
                    access_mode = excluded.access_mode,
                    watch_enabled = excluded.watch_enabled,
                    include_in_graphify = excluded.include_in_graphify,
                    last_indexed_at = excluded.last_indexed_at
                """,
                (
                    mount_id,
                    str(mount_meta.get("label") or mount_id),
                    abs_path,
                    str(mount_meta.get("access_mode") or "read_only"),
                    1 if mount_meta.get("watch_enabled", True) else 0,
                    1 if mount_meta.get("include_in_graphify", True) else 0,
                    mount_meta.get("last_indexed_at"),
                ),
            )

    def upsert_mounted_file(
        self,
        file_meta: dict[str, Any],
        extracted_text: str,
        sha256_hex: str | None = None,
        mtime_ns: int | None = None,
        *,
        sync_file_path: str | Path | None = None,
    ) -> None:
        file_id = str(file_meta["id"])
        mount_id = str(file_meta["mount_id"])
        rel_path = str(file_meta["relative_path"]).replace("\\", "/")
        abs_path = str(Path(file_meta["absolute_path"]).resolve(strict=False))
        file_ext = str(file_meta.get("file_ext") or Path(rel_path).suffix.lower())
        size_bytes = int(file_meta.get("size_bytes") or 0)
        digest = sha256_hex or str(file_meta.get("sha256") or "")
        preview = str(file_meta.get("extracted_preview") or extracted_text[:400])
        updated_at = str(file_meta.get("updated_at") or _utc_now_iso())
        title = str(file_meta.get("title") or Path(rel_path).name)
        tags_text = str(file_meta.get("tags") or file_ext.lstrip("."))

        with self._lock, self._connect(commit=True) as conn:
            conn.execute(
                "DELETE FROM mounted_files_meta WHERE absolute_path = ? AND id != ?",
                (abs_path, file_id),
            )
            conn.execute(
                """
                INSERT INTO mounted_files_meta (
                    id, mount_id, relative_path, absolute_path, file_ext,
                    size_bytes, sha256, extracted_preview, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    mount_id = excluded.mount_id,
                    relative_path = excluded.relative_path,
                    absolute_path = excluded.absolute_path,
                    file_ext = excluded.file_ext,
                    size_bytes = excluded.size_bytes,
                    sha256 = excluded.sha256,
                    extracted_preview = excluded.extracted_preview,
                    updated_at = excluded.updated_at
                """,
                (
                    file_id,
                    mount_id,
                    rel_path,
                    abs_path,
                    file_ext,
                    size_bytes,
                    digest,
                    preview,
                    updated_at,
                ),
            )
            conn.execute(
                "DELETE FROM fts_documents WHERE doc_id = ? AND doc_type = 'mounted_file'",
                (file_id,),
            )
            conn.execute(
                """
                INSERT INTO fts_documents (doc_id, doc_type, source_path, title, body, tags)
                VALUES (?, 'mounted_file', ?, ?, ?, ?)
                """,
                (file_id, abs_path, title, extracted_text, tags_text),
            )
            if digest:
                target_sync = sync_file_path if sync_file_path is not None else abs_path
                self._upsert_sync_state_conn(
                    conn,
                    target_sync,
                    "mounted_file",
                    file_id,
                    digest,
                    mtime_ns if mtime_ns is not None else 0,
                    updated_at,
                )

    def delete_document(
        self,
        doc_id: str,
        doc_type: str | None = None,
        file_path: str | Path | None = None,
    ) -> None:
        with self._lock, self._connect(commit=True) as conn:
            if doc_type:
                conn.execute(
                    "DELETE FROM fts_documents WHERE doc_id = ? AND doc_type = ?",
                    (doc_id, doc_type),
                )
            else:
                conn.execute("DELETE FROM fts_documents WHERE doc_id = ?", (doc_id,))

            if doc_type in (None, "page"):
                conn.execute("DELETE FROM pages_meta WHERE id = ?", (doc_id,))
            if doc_type in (None, "db_row"):
                conn.execute("DELETE FROM database_rows_meta WHERE id = ?", (doc_id,))
            if doc_type in (None, "database"):
                conn.execute("DELETE FROM databases_meta WHERE id = ?", (doc_id,))
            if doc_type in (None, "meeting"):
                conn.execute("DELETE FROM meetings_meta WHERE id = ?", (doc_id,))
            if doc_type in (None, "mounted_file"):
                conn.execute("DELETE FROM mounted_files_meta WHERE id = ?", (doc_id,))

            conn.execute("DELETE FROM sync_state WHERE entity_id = ?", (doc_id,))
            if file_path is not None:
                norm = normalize_sync_path(file_path)
                conn.execute("DELETE FROM sync_state WHERE file_path = ?", (norm,))

    def get_document_body(self, doc_id: str, doc_type: str | None = None) -> str | None:
        """Fetch indexed body text from fts_documents (useful as pre-sync fallback)."""
        with self._lock, self._connect() as conn:
            if doc_type:
                row = conn.execute(
                    "SELECT body FROM fts_documents WHERE doc_id = ? AND doc_type = ?",
                    (doc_id, doc_type),
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT body FROM fts_documents WHERE doc_id = ?",
                    (doc_id,),
                ).fetchone()
            return str(row["body"]) if row is not None else None

    def search(
        self,
        query: str,
        doc_type: str = "all",
        limit: int = 30,
    ) -> list[dict[str, Any]]:
        match_expr = sanitize_fts_query(query)
        if not match_expr:
            return []
        safe_limit = max(1, min(int(limit), 200))
        params: list[Any] = [match_expr]
        type_clause = ""
        if doc_type and doc_type != "all":
            type_clause = "AND doc_type = ?"
            params.append(doc_type)
        params.append(safe_limit)

        sql = f"""
            SELECT
                doc_id,
                doc_type,
                source_path,
                title,
                snippet(fts_documents, 4, '<mark>', '</mark>', '...', 24) AS snippet,
                -bm25(fts_documents, 2.0, 1.0, 0.5) AS score
            FROM fts_documents
            WHERE fts_documents MATCH ?
            {type_clause}
            ORDER BY score DESC
            LIMIT ?
        """
        with self._lock, self._connect() as conn:
            try:
                rows = conn.execute(sql, params).fetchall()
            except sqlite3.OperationalError:
                rows = []

            if rows:
                return [
                    {
                        "doc_id": r["doc_id"],
                        "doc_type": r["doc_type"],
                        "title": r["title"],
                        "snippet": r["snippet"] or "",
                        "source_path": r["source_path"],
                        "score": float(r["score"] or 0.0),
                    }
                    for r in rows
                ]

            # Fallback for CJK substring searches under unicode61 tokenization
            stripped = query.strip()
            if _RE_CJK.search(stripped):
                like_pat = f"%{stripped}%"
                fb_params: list[Any] = [like_pat, like_pat]
                fb_type = ""
                if doc_type and doc_type != "all":
                    fb_type = "AND doc_type = ?"
                    fb_params.append(doc_type)
                fb_params.append(safe_limit)
                fb_rows = conn.execute(
                    f"""
                    SELECT doc_id, doc_type, source_path, title, body
                    FROM fts_documents
                    WHERE (title LIKE ? OR body LIKE ?)
                    {fb_type}
                    LIMIT ?
                    """,
                    fb_params,
                ).fetchall()
                results: list[dict[str, Any]] = []
                for r in fb_rows:
                    body_txt = r["body"] or ""
                    idx = body_txt.find(stripped)
                    if idx >= 0:
                        start = max(0, idx - 30)
                        end = min(len(body_txt), idx + len(stripped) + 30)
                        snip = body_txt[start:end].replace(
                            stripped, f"<mark>{stripped}</mark>", 1
                        )
                    else:
                        snip = (r["title"] or "")[:100]
                    results.append(
                        {
                            "doc_id": r["doc_id"],
                            "doc_type": r["doc_type"],
                            "title": r["title"],
                            "snippet": snip,
                            "source_path": r["source_path"],
                            "score": 1.0,
                        }
                    )
                return results
            return []

    def rebuild_index(self, vault_path: Path) -> dict[str, int]:
        """Clear derived index tables and rebuild deterministically from disk vault."""
        from .mounts import SUPPORTED_MOUNT_EXTENSIONS, extract_text, validate_mount_subpath

        vault = Path(vault_path).resolve()
        counts = {
            "pages": 0,
            "databases": 0,
            "rows": 0,
            "meetings": 0,
            "mounted_files": 0,
        }

        with self._lock:
            with self._connect(commit=True) as conn:
                conn.execute("DELETE FROM fts_documents")
                conn.execute("DELETE FROM sync_state")
                conn.execute("DELETE FROM pages_meta")
                conn.execute("DELETE FROM database_rows_meta")
                conn.execute("DELETE FROM databases_meta")
                conn.execute("DELETE FROM meetings_meta")
                conn.execute("DELETE FROM mounted_files_meta")

                # Reconcile mounts from .local-notion/config.json if present
                cfg_file = vault / ".local-notion" / "config.json"
                if cfg_file.is_file():
                    try:
                        cfg_data = json.loads(cfg_file.read_text(encoding="utf-8"))
                        for m in cfg_data.get("mounts", []):
                            if not isinstance(m, dict) or not m.get("id") or not m.get("absolute_path"):
                                continue
                            abs_m = str(Path(m["absolute_path"]).resolve(strict=False))
                            conn.execute(
                                """
                                INSERT INTO mounted_folders (
                                    id, label, absolute_path, access_mode,
                                    watch_enabled, include_in_graphify, last_indexed_at
                                )
                                VALUES (?, ?, ?, ?, ?, ?, ?)
                                ON CONFLICT(id) DO UPDATE SET
                                    label = excluded.label,
                                    absolute_path = excluded.absolute_path,
                                    access_mode = excluded.access_mode,
                                    watch_enabled = excluded.watch_enabled,
                                    include_in_graphify = excluded.include_in_graphify
                                """,
                                (
                                    str(m["id"]),
                                    str(m.get("label") or m["id"]),
                                    abs_m,
                                    str(m.get("access_mode") or "read_only"),
                                    1 if m.get("watch_enabled", True) else 0,
                                    1 if m.get("include_in_graphify", True) else 0,
                                    m.get("last_indexed_at"),
                                ),
                            )
                    except (ValueError, OSError):
                        pass

                mount_rows = [dict(r) for r in conn.execute("SELECT * FROM mounted_folders").fetchall()]

            # 1. Pages
            from .watcher import should_ignore_path

            pages_dir = vault / "pages"
            if pages_dir.is_dir():
                for md_path in sorted(pages_dir.rglob("*.md")):
                    if not md_path.is_file() or should_ignore_path(md_path):
                        continue
                    rel_path = md_path.relative_to(vault).as_posix()
                    raw = md_path.read_text(encoding="utf-8")
                    stat = md_path.stat()
                    fallback_time = datetime.fromtimestamp(
                        stat.st_mtime, tz=timezone.utc
                    ).strftime("%Y-%m-%dT%H:%M:%SZ")
                    parsed = parse_page(raw, rel_path, fallback_time=fallback_time)
                    fm = dict(parsed["frontmatter"])
                    blocks = parsed["blocks"]
                    fm["file_path"] = rel_path
                    fm["word_count"] = word_count(blocks)
                    body = blocks_plain_text(blocks)
                    self.upsert_page(
                        fm,
                        body,
                        sha256_hex=_file_sha256(md_path),
                        mtime_ns=stat.st_mtime_ns,
                        sync_file_path=md_path,
                    )
                    counts["pages"] += 1

            # 2. Databases + rows
            db_root = vault / "databases"
            if db_root.is_dir():
                for db_dir in sorted(p for p in db_root.iterdir() if p.is_dir()):
                    schema_path = db_dir / "_schema.json"
                    if not schema_path.is_file():
                        continue
                    try:
                        schema = json.loads(schema_path.read_text(encoding="utf-8"))
                    except ValueError:
                        continue
                    db_id = str(schema.get("id") or db_dir.name)
                    rel_dir = db_dir.relative_to(vault).as_posix()

                    csv_rows: list[dict[str, str]] = []
                    csv_path = db_dir / "data.csv"
                    if csv_path.is_file():
                        with csv_path.open("r", encoding="utf-8-sig", newline="") as f:
                            csv_rows = list(csv.DictReader(f))

                    self.upsert_database(
                        {
                            "id": db_id,
                            "page_id": schema.get("page_id"),
                            "name": schema.get("name") or db_id,
                            "dir_path": rel_dir,
                            "default_view_id": schema.get("default_view_id") or "vw_table",
                            "row_detail_mode": schema.get("row_detail_mode") or "side_drawer",
                            "schema_json": json.dumps(schema, ensure_ascii=False),
                            "row_count": len(csv_rows),
                            "created_at": schema.get("created_at") or _utc_now_iso(),
                            "updated_at": schema.get("updated_at") or _utc_now_iso(),
                        }
                    )
                    counts["databases"] += 1

                    cols = schema.get("columns", [])
                    title_col_name = cols[0]["name"] if cols else "Title"
                    seen_row_ids: set[str] = set()
                    for idx, csv_row in enumerate(csv_rows):
                        row_id = str(csv_row.get("id") or "").strip()
                        if not row_id:
                            continue
                        seen_row_ids.add(row_id)
                        cells = {k: v for k, v in csv_row.items() if k != "id"}
                        row_md_path = db_dir / "rows" / f"{row_id}.md"
                        body_txt = ""
                        detail_rel: str | None = None
                        row_sha: str | None = None
                        row_mtime: int | None = None
                        row_sync_path: Path | None = None
                        created_at = schema.get("created_at") or _utc_now_iso()
                        updated_at = schema.get("updated_at") or _utc_now_iso()
                        row_title = str(csv_row.get(title_col_name) or row_id)
                        if row_md_path.is_file():
                            detail_rel = row_md_path.relative_to(vault).as_posix()
                            stat = row_md_path.stat()
                            parsed_row = parse_page(
                                row_md_path.read_text(encoding="utf-8"), detail_rel
                            )
                            rfm = parsed_row["frontmatter"]
                            row_title = str(rfm.get("title") or row_title)
                            body_txt = blocks_plain_text(parsed_row["blocks"])
                            created_at = str(rfm.get("created_at") or created_at)
                            updated_at = str(rfm.get("updated_at") or updated_at)
                            row_sha = _file_sha256(row_md_path)
                            row_mtime = stat.st_mtime_ns
                            row_sync_path = row_md_path

                        self.upsert_db_row(
                            {
                                "id": row_id,
                                "database_id": db_id,
                                "title": row_title,
                                "cells": cells,
                                "detail_file_path": detail_rel,
                                "source_path": detail_rel or csv_path.relative_to(vault).as_posix(),
                                "sort_order": idx,
                                "created_at": created_at,
                                "updated_at": updated_at,
                            },
                            body_text=body_txt,
                            sha256_hex=row_sha,
                            mtime_ns=row_mtime,
                            sync_file_path=row_sync_path,
                        )
                        counts["rows"] += 1

                    rows_dir = db_dir / "rows"
                    if rows_dir.is_dir():
                        for row_md_path in sorted(rows_dir.glob("*.md")):
                            row_id = row_md_path.stem
                            if row_id in seen_row_ids:
                                continue
                            detail_rel = row_md_path.relative_to(vault).as_posix()
                            stat = row_md_path.stat()
                            parsed_row = parse_page(
                                row_md_path.read_text(encoding="utf-8"), detail_rel
                            )
                            rfm = parsed_row["frontmatter"]
                            self.upsert_db_row(
                                {
                                    "id": str(rfm.get("id") or row_id),
                                    "database_id": db_id,
                                    "title": str(rfm.get("title") or row_id),
                                    "cells": {},
                                    "detail_file_path": detail_rel,
                                    "source_path": detail_rel,
                                    "sort_order": len(seen_row_ids),
                                    "created_at": rfm.get("created_at"),
                                    "updated_at": rfm.get("updated_at"),
                                },
                                body_text=blocks_plain_text(parsed_row["blocks"]),
                                sha256_hex=_file_sha256(row_md_path),
                                mtime_ns=stat.st_mtime_ns,
                                sync_file_path=row_md_path,
                            )
                            counts["rows"] += 1

            # 3. Meetings
            meetings_dir = vault / "meetings"
            if meetings_dir.is_dir():
                for mtg_dir in sorted(p for p in meetings_dir.iterdir() if p.is_dir()):
                    meta_path = mtg_dir / "meta.json"
                    transcript_path = mtg_dir / "transcript.md"
                    if not meta_path.is_file() and not transcript_path.is_file():
                        continue
                    meta_data: dict[str, Any] = {}
                    if meta_path.is_file():
                        try:
                            meta_data = json.loads(meta_path.read_text(encoding="utf-8"))
                        except ValueError:
                            meta_data = {}
                    transcript_text = (
                        transcript_path.read_text(encoding="utf-8")
                        if transcript_path.is_file()
                        else ""
                    )
                    rel_dir = mtg_dir.relative_to(vault).as_posix()
                    mtg_id = str(meta_data.get("id") or mtg_dir.name)
                    seg_texts = " ".join(
                        str(s.get("text") or "")
                        for s in meta_data.get("segments", [])
                        if isinstance(s, dict)
                    )
                    body_text = "\n".join(
                        part for part in (meta_data.get("summary_md") or "", seg_texts, transcript_text) if part
                    )
                    sync_target = transcript_path if transcript_path.is_file() else meta_path
                    stat = sync_target.stat()
                    self.upsert_meeting(
                        {
                            "id": mtg_id,
                            "page_id": meta_data.get("page_id"),
                            "title": meta_data.get("title") or mtg_dir.name,
                            "meeting_date": meta_data.get("date") or "",
                            "dir_path": rel_dir,
                            "audio_path": f"{rel_dir}/audio.wav",
                            "duration_sec": meta_data.get("duration_sec") or 0.0,
                            "status": meta_data.get("status") or "idle",
                            "glossary_id": meta_data.get("glossary_id"),
                            "target_db_id": meta_data.get("target_db_id"),
                            "source_path": (
                                transcript_path.relative_to(vault).as_posix()
                                if transcript_path.is_file()
                                else meta_path.relative_to(vault).as_posix()
                            ),
                            "created_at": meta_data.get("created_at"),
                            "updated_at": meta_data.get("updated_at"),
                        },
                        body_text=body_text,
                        sha256_hex=_file_sha256(sync_target),
                        mtime_ns=stat.st_mtime_ns,
                        sync_file_path=sync_target,
                    )
                    counts["meetings"] += 1

            # 4. Mounted folders
            for m_row in mount_rows:
                mount_root = Path(m_row["absolute_path"])
                if not mount_root.is_dir():
                    continue
                mount_id = m_row["id"]
                for root_dir, dirnames, filenames in os.walk(mount_root):
                    dirnames[:] = [
                        d for d in sorted(dirnames)
                        if d.lower() not in {".git", ".local-notion", ".trash"}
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
                            stat = safe_path.stat()
                        except OSError:
                            continue
                        try:
                            sha = _file_sha256(safe_path)
                        except OSError:
                            sha = hashlib.sha256(
                                f"{safe_path}:{stat.st_mtime_ns}:{stat.st_size}".encode("utf-8")
                            ).hexdigest()
                        preview_cache_dir = vault_path / ".local-notion" / "preview_cache"
                        extracted = extract_text(
                            safe_path, strict=False, preview_cache_dir=preview_cache_dir
                        )
                        file_id = "mf_" + hashlib.sha1(
                            f"{mount_id}:{rel_str.lower()}".encode("utf-8")
                        ).hexdigest()[:12]
                        updated_at = datetime.fromtimestamp(
                            stat.st_mtime, tz=timezone.utc
                        ).strftime("%Y-%m-%dT%H:%M:%SZ")
                        self.upsert_mounted_file(
                            {
                                "id": file_id,
                                "mount_id": mount_id,
                                "relative_path": rel_str,
                                "absolute_path": str(safe_path),
                                "file_ext": safe_path.suffix.lower(),
                                "size_bytes": stat.st_size,
                                "sha256": sha,
                                "extracted_preview": extracted[:400],
                                "updated_at": updated_at,
                            },
                            extracted_text=extracted,
                            sha256_hex=sha,
                            mtime_ns=stat.st_mtime_ns,
                            sync_file_path=safe_path,
                        )
                        counts["mounted_files"] += 1
                with self._connect(commit=True) as conn:
                    conn.execute(
                        "UPDATE mounted_folders SET last_indexed_at = ? WHERE id = ?",
                        (_utc_now_iso(), mount_id),
                    )

        return counts
