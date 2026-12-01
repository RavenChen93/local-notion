"""SQLite 3.50 WAL + FTS5 index DDL and health verification."""

from __future__ import annotations

import sqlite3
from pathlib import Path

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
