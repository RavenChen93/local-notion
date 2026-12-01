# Local Storage, Bidirectional Sync, OpenJarvis/Graphify & API Contract (`Local Notion+`)

**Roles**: 2. RD (Backend & Storage Architecture) + 3. UI/UX (Data & Interaction Contract)  
**Status**: Locked Interface Contract for Milestones M1–M5  
**Runtime Baseline**: Python `3.13.14` | SQLite `3.50.4` (WAL + FTS5) | `OpenJarvis 1.0.4` | `graphifyy 0.9.124` | `ffmpeg 9.1`

---

## 1. Canonical Disk Vault Layout (`LocalNotionVault/`)

The filesystem is the single source of truth. Every note, table, meeting recording, and attachment lives in open formats directly readable and editable in Windows File Explorer or VS Code. `.local-notion/index.sqlite` is purely a rebuildable cache.

```text
LocalNotionVault/
├── .local-notion/
│   ├── index.sqlite               # SQLite 3.50+ WAL rebuildable cache + FTS5 index
│   ├── config.json                # Non-secret workspace config (ZERO plaintext API keys)
│   ├── secrets.enc                # Fernet-encrypted BYOK keys JSON
│   ├── .vault_key                 # Per-vault Fernet key (isolated from ~/.openjarvis)
│   ├── snapshots/                 # <snapshot_id>.json pre-write & manual snapshots
│   ├── graphify-out/              # graph.json, manifest.json, GRAPH_REPORT.md
│   ├── traces.sqlite              # OpenJarvis TraceStore WAL database
│   └── approvals.sqlite           # OpenJarvis ApprovalStore WAL database
├── pages/                         # Hierarchical .md pages (+ YAML frontmatter)
│   └── <slug-or-folder>/<page>.md
├── databases/
│   └── <db_id>/
│       ├── _schema.json           # Columns, 3 Phase-1 views, active filters/sorts/groups
│       ├── data.csv               # UTF-8 RFC-4180 CSV (id + column names)
│       └── rows/<row_id>.md       # Per-row rich block page
├── meetings/
│   └── <YYYY-MM-DD_slug>/
│       ├── audio.wav              # 16kHz mono PCM WAV (READ-ONLY 0o444 once persisted)
│       ├── transcript.md          # Timestamped diarized transcript + summary + action items
│       └── meta.json              # Speakers, segments, glossary_id, target_db_id, action_items
├── attachments/                   # <asset_id>_<sanitized_filename>
└── .trash/
    └── <trash_id>/
        ├── manifest.json          # Original path, mount_id, item_type, actor, deleted_at
        └── <moved payload>
```

### 1.1 `.local-notion/config.json` Schema
```json
{
  "version": 1,
  "workspace_id": "ws_default",
  "workspace_name": "Local Notion+",
  "vault_path": "D:\\LocalNotionVault",
  "autonomy_level": "L3",
  "active_glossary_id": "gls_default",
  "glossaries": [],
  "mounts": [],
  "ai_routing": {
    "primary": "ollama",
    "ollama_base_url": "http://127.0.0.1:11434",
    "ollama_model": "llama3.2",
    "byok_provider": "gemini",
    "byok_model": "gemini-2.5-flash",
    "fallback_order": ["ollama", "gemini", "openai", "anthropic"],
    "mock_mode": false
  },
  "audio": {
    "input_device": "default",
    "loopback_device": "default",
    "chunk_seconds": 600
  },
  "ui": {
    "theme": "light",
    "sidebar_collapsed": false
  }
}
```

### 1.2 Per-Vault Encrypted Secrets (`secrets.enc` + `.vault_key`)
- **Why isolated per vault**: In `openjarvis 1.0.4`, `openjarvis.core.config.DEFAULT_CONFIG_DIR` and `openjarvis.cli.vault_cmd._VAULT_FILE` bind to `~/.openjarvis` at module import time, and `TOOL_CREDENTIALS` does not cover `GEMINI_API_KEY` / `ANTHROPIC_API_KEY`.
- **Contract**: Local Notion+ stores encrypted BYOK keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`) inside `<vault>/.local-notion/secrets.enc` using `cryptography.fernet.Fernet` with `<vault>/.local-notion/.vault_key` (matching OpenJarvis `vault_cmd` JSON-over-Fernet format). Keys are decrypted only in memory when configuring `CloudEngine` / `InferenceEngine` and are **never** written to `config.json`, `index.sqlite`, or API responses.

---

## 2. Bidirectional `.md` + YAML Frontmatter <-> Block JSON Contract

### 2.1 YAML Frontmatter Schema
Delimited by `---\n...\n---` at the top of `pages/**/*.md` and `databases/*/rows/*.md`:

```yaml
id: pg_01j...
title: "Page Title"
icon: "📝"                  # emoji or relative attachments/ icon path, nullable
cover: null                 # relative attachments/ path or "gradient:warm-1", nullable
tags: ["planning", "q4"]
font: sans                  # sans | serif | mono
small_text: false
full_width: false
locked: false
is_favorite: false
parent_id: null             # nullable parent Page.id
order: 0                    # integer sibling sort order
created_at: "2026-12-01T05:00:00Z"
updated_at: "2026-12-01T05:00:00Z"
```

### 2.2 Canonical Block JSON Object
```json
{
  "id": "blk_01...",
  "type": "paragraph",
  "props": {},
  "content": [{"type": "text", "text": "Hello", "marks": [{"type": "bold"}]}],
  "children": []
}
```

### 2.3 All 16 Phase 1 Block Types — Bidirectional Mapping

| # | Block `type` | Canonical Disk Markdown Representation | External GFM Parse Resilience |
|---:|---|---|---|
| 1 | `paragraph` | Plain GFM paragraph lines. Empty paragraph emits `<!-- ln:block {"id":"...","type":"paragraph"} -->` only if intentionally blank. | Plain text lines map to `paragraph`. |
| 2 | `heading_1`, `heading_2`, `heading_3` | `# Text`, `## Text`, `### Text` | Standard ATX headings map directly. |
| 3 | `toggle_heading_1`, `toggle_heading_2`, `toggle_heading_3` | `<!-- ln:block {"id":"...","type":"toggle_heading_1","collapsed":false} -->\n<details open><summary># Heading</summary>\n\n...children...\n\n</details>` | Standard `<details><summary>## Foo</summary>...</details>` without comment parses as `toggle_heading_2`. |
| 4 | `bulleted_list` | `- item` (nested children indented 2 spaces) | Standard `- ` / `* ` lists map cleanly. |
| 5 | `numbered_list` | `1. item` (nested children indented 3 spaces) | Standard `1. ` lists map cleanly. |
| 6 | `to_do` | `- [ ] task` (`checked: false`) / `- [x] task` (`checked: true`) | Standard GFM task lists map cleanly. |
| 7 | `toggle` | `<details open><summary>Toggle title</summary>\n\n...children...\n\n</details>` (optional `<!-- ln:block {"id":"...","type":"toggle","collapsed":false} -->`) | `<details><summary>...</summary>...</details>` maps to `toggle`. |
| 8 | `quote` | `> line` (multi-line `> ` prefix) | Standard blockquotes map to `quote`. |
| 9 | `callout` | `<!-- ln:block {"id":"...","type":"callout","icon":"💡","bg_color":"amber"} -->\n> [!NOTE] 💡\n> Body...` | GitHub/GFM `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]` parse as `callout`. |
| 10 | `divider` | `---` | `---` / `***` parses to `divider`. |
| 11 | `code` | Optional `<!-- ln:block {"id":"...","type":"code","caption":"...","wrap":true,"show_line_numbers":true} -->` + fenced ```` ```python\n...\n``` ```` | Standard fenced code block parses with `language`, `wrap=true`, `show_line_numbers=true`. |
| 12 | `mermaid` | Optional `<!-- ln:block {"id":"...","type":"mermaid","view_mode":"split","caption":"..."} -->` + fenced ```` ```mermaid\n...\n``` ```` | Standard ```` ```mermaid ```` block parses with `view_mode="split"`. |
| 13 | `image` | `<!-- ln:block {"id":"...","type":"image","width":640,"align":"center"} -->\n![caption](../attachments/img.png)` | Plain `![alt](path)` parses with `width=null, align="center"`. |
| 14 | `file` | `<!-- ln:block {"id":"...","type":"file","name":"spec.pdf","mime":"application/pdf","size":102400,"caption":""} -->\n[📎 spec.pdf](../attachments/spec.pdf)` | Attachment links map to `file` when typed or inline link otherwise. |
| 15 | `audio` | `<!-- ln:block {"id":"...","type":"audio","title":"Sync","duration_sec":120} -->\n[🔊 Sync](../meetings/2026-11-03_sync/audio.wav)` | Comment + media link preserves audio player props. |
| 16 | `video` | `<!-- ln:block {"id":"...","type":"video","title":"Demo","width":720} -->\n[🎬 Demo](../attachments/demo.mp4)` | Comment + media link preserves video player props. |

### 2.4 All 11 Inline Marks & Mentions — Bidirectional Mapping
- `bold`: `**text**`
- `italic`: `*text*`
- `underline`: `<u>text</u>`
- `strikethrough`: `~~text~~`
- `code`: `` `text` ``
- `color` (text color): `<span data-color="red">text</span>` (`default|gray|brown|orange|yellow|green|blue|purple|pink|red`)
- `bg_color` (highlight): `<span data-bg="yellow">text</span>`
- `link`: `[label](https://...)`
- `@page` mention: `[@Page Title](ln://page/<page_id>)` (also supports `[[Page Title]]` wikilink resolution for FTS5 backlinks & Graphify)
- `@date` mention: `[@2026-12-01](ln://date/2026-12-01)` or `[@2026-12-01 09:00](ln://date/2026-12-01T09:00?remind=15m)`
- `emoji`: Raw UTF-8 emoji character (`🚀`) preserved verbatim.

### 2.5 External Markdown Resilience Rule
Any valid GFM `.md` file created or edited outside Local Notion+ (e.g., VS Code or Explorer) lacking YAML frontmatter or `<!-- ln:block -->` metadata is valid and never rejected:
- `title` defaults to the first `# H1` heading or filename stem.
- `id` is generated deterministically from its vault-relative path (until explicitly written back by an app edit).
- Malformed `<!-- ln:block ... -->` JSON comments fall back cleanly to standard GFM block parsing without data loss.

---

## 3. Hybrid Database Schema (`databases/<db_id>/`)

### 3.1 `_schema.json`
```json
{
  "id": "db_01...",
  "page_id": "pg_01...",
  "name": "專案任務表",
  "default_view_id": "vw_table",
  "row_detail_mode": "side_drawer",
  "columns": [
    {"id": "col_title", "name": "任務名稱", "type": "text", "width": 260, "config": {}},
    {
      "id": "col_status",
      "name": "狀態",
      "type": "status",
      "width": 140,
      "config": {
        "groups": {
          "todo": [{"id": "opt_todo", "name": "待辦", "color": "gray"}],
          "in_progress": [{"id": "opt_prog", "name": "進行中", "color": "blue"}],
          "complete": [{"id": "opt_done", "name": "已完成", "color": "green"}]
        }
      }
    },
    {
      "id": "col_est",
      "name": "預算",
      "type": "number",
      "width": 120,
      "config": {"format": "currency", "currency": "TWD", "precision": 0}
    }
  ],
  "views": [
    {
      "id": "vw_table",
      "name": "表格",
      "type": "table",
      "filter_group": {"op": "and", "conditions": []},
      "sorts": [{"column_id": "col_status", "direction": "asc"}],
      "group_by": null,
      "hidden_columns": []
    },
    {
      "id": "vw_board",
      "name": "看板",
      "type": "board",
      "filter_group": {"op": "and", "conditions": []},
      "sorts": [],
      "group_by": {"column_id": "col_status", "hide_empty": false, "collapsed": []},
      "hidden_columns": []
    },
    {
      "id": "vw_list",
      "name": "清單",
      "type": "list",
      "filter_group": {"op": "and", "conditions": []},
      "sorts": [],
      "group_by": null,
      "hidden_columns": []
    }
  ],
  "created_at": "2026-12-01T05:00:00Z",
  "updated_at": "2026-12-01T05:00:00Z"
}
```

### 3.2 All 11 Phase 1 Property Types & `data.csv` Serialization
`data.csv` uses UTF-8 RFC-4180 CSV with header `id,<col_1.name>,<col_2.name>,...`:
1. `text`: UTF-8 string.
2. `number`: Raw numeric string (`12500.5` or `""`); formatted in UI via `config.format` (`plain|thousands|percent|currency|progress_bar|progress_ring`).
3. `select`: Option `name` string (auto-adds new option to `_schema.json` when pasted/imported from Excel/Sheets).
4. `multi_select`: Semicolon-separated (`"Design;Backend"`) or JSON array when ambiguous.
5. `status`: Option `name` string belonging to `todo | in_progress | complete`.
6. `date`: ISO-8601 (`"2026-12-01"` or `"2026-12-01/2026-12-05"` for range; optional reminder in `rows/<row_id>.md` frontmatter).
7. `checkbox`: `"true"` | `"false"`.
8. `url`: String validated as `http://` | `https://` | `ln://` | relative path.
9. `email`: Email string.
10. `phone`: Phone string.
11. `files`: JSON array string of relative paths (`["../attachments/spec.pdf"]`) or semicolon-separated paths parsed robustly.

### 3.3 Compound AND/OR Filter AST, `rows/<row_id>.md`, and `RowDetailDrawer`
- **Filter AST**: Recursive node `{"op": "and"|"or", "conditions": [Condition | FilterGroup]}` where `Condition = {"column_id": str, "operator": "eq|neq|contains|not_contains|gt|gte|lt|lte|is_empty|not_empty|in", "value": Any}`.
- **`rows/<row_id>.md`**: Standard Page `.md` file with frontmatter `id: <row_id>`, `database_id: <db_id>`, `title: <primary text cell>`, plus rich blocks. Updating `title` in `rows/<row_id>.md` updates the primary cell in `data.csv` and vice versa.
- **`RowDetailDrawer` Modes**: `side_drawer` | `center_modal` | `full_page` (persisted in `_schema.json.row_detail_mode`).

---

## 4. Meetings Schema (`meetings/<YYYY-MM-DD_slug>/`)

- **`audio.wav` Read-Only Invariant**: Normalized 16kHz 16-bit mono PCM WAV. Immediately after capture/normalization saves `audio.wav`, set read-only (`os.chmod(path, 0o444)` + Windows `attrib +R` semantics). **Invariant**: No edit, append, overwrite, or AI tool endpoint may mutate `audio.wav`. Only a whole-meeting soft-delete may move the meeting directory to `.trash/`.
- **`meta.json`**:
```json
{
  "id": "mtg_01...",
  "page_id": "pg_01...",
  "title": "11月例會",
  "date": "2026-11-03",
  "duration_sec": 1500.0,
  "status": "done",
  "source_mode": "wasapi_loopback",
  "glossary_id": "gls_default",
  "target_db_id": "db_tasks",
  "speakers": [{"id": "spk_0", "label": "Speaker A", "resolved_name": "王小明"}],
  "segments": [
    {"id": "seg_1", "start_sec": 0.0, "end_sec": 12.4, "speaker_id": "spk_0", "speaker": "王小明", "text": "我們今天討論亞灣計畫進度。"}
  ],
  "summary_md": "## 重點摘要\n- 確認亞灣計畫時程",
  "action_items": [
    {"id": "act_1", "title": "提交亞灣進度表", "assignee": "王小明", "due_date": "2026-11-10", "status": "待辦", "exported_row_id": null}
  ],
  "created_at": "2026-11-03T02:00:00Z",
  "updated_at": "2026-11-03T02:30:00Z"
}
```
- **`transcript.md`**: YAML frontmatter (`id`, `title`, `date`, `glossary_id`, `duration_sec`, `status`) + `## 會議摘要` + `## 待辦事項` + `## 逐字稿` (`**[00:00:00 - 00:00:12] 王小明:** ...`). Batch speaker rename creates a pre-write snapshot and atomically updates `meta.json`, `transcript.md`, and FTS5.

---

## 5. `.local-notion/index.sqlite` DDL & Rebuild Semantics (SQLite 3.50.4 WAL + FTS5)

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sync_state (
    file_path TEXT PRIMARY KEY,
    entity_type TEXT NOT NULL,      -- page | database | db_row | meeting | mounted_file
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
    target_type TEXT NOT NULL,      -- page | database | meeting | mounted_file
    target_id TEXT NOT NULL,
    file_path TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    snapshot_file TEXT NOT NULL,
    actor TEXT NOT NULL DEFAULT 'user', -- user | ai_agent | sync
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
    doc_type UNINDEXED,             -- page | db_row | meeting | mounted_file
    source_path UNINDEXED,
    title,
    body,
    tags,
    tokenize = 'unicode61'
);
```

### 5.1 Full Rebuild Semantics
`rebuild_index(vault_path)`:
1. Clears cache tables (`pages_meta`, `databases_meta`, `database_rows_meta`, `meetings_meta`, `mounted_files_meta`, `sync_state`, `fts_documents`).
2. Preserves `snapshots`, `action_audit_log`, and `mounted_folders` (reconciling mounts from `config.json`).
3. Walks `pages/`, `databases/`, `meetings/`, and enabled `mounted_folders/` on disk, parses every artifact deterministically, and repopulates SQLite + `fts_documents`.

---

## 6. Bidirectional `watchdog` Sync & Echo-Suppression Protocol

1. **Atomic App Write**:
   - Write payload to `<target>.tmp.<uuid>`, flush + `os.fsync`, then `os.replace(tmp, target)`.
   - Compute `sha256` of written bytes.
   - Register write token `(normalized_path, sha256, monotonic_now + 1.5s)` in `WriteTokenRegistry`.
   - Update `sync_state` and `fts_documents`.
2. **Watchdog Event Processing**:
   - Ignore `.tmp.*`, `.local-notion/`, `.trash/`, and `~$*` Office lock files.
   - Debounce per normalized path: **250ms** (`threading.Timer` coalescing rapid OS events from editors like VS Code).
   - When debounce fires, compute `sha256` of disk file (or handle deletion if missing):
     - If `(normalized_path, sha256)` matches an active `WriteTokenRegistry` entry OR matches `sync_state.sha256`: **suppress echo** (consume token, zero re-parse, zero WebSocket emit).
     - Otherwise (external edit/create/delete): create a pre-sync `PageSnapshot` (when overwriting an existing tracked entity), re-parse disk file into SQLite + FTS5, update `sync_state`, and broadcast `/ws/events` `{event: "file_changed" | "file_created" | "file_deleted", payload: {entity_type, entity_id, path, source: "external"}, timestamp}`.

---

## 7. `MountedFolder` Security, Path-Traversal Jail & 7 Document Extractors

### 7.1 Path-Traversal Jail
- Resolve `resolved = Path(mount_root, rel_path).resolve(strict=False)`.
- Verify `resolved.is_relative_to(mount_root_resolved)` AND reject symlink segments pointing outside `mount_root_resolved`.
- Reject sensitive OS/repo paths (`C:\Windows`, `C:\Program Files`, `.git\`, `.env`, `.local-notion\secrets.enc`).

### 7.2 Access Modes (`read_write` vs `read_only`)
- `read_only`: All API write/rename/delete routes AND OpenJarvis `local_fs` write tools MUST return `403 Forbidden` (`MOUNT_READ_ONLY`).
- `read_write`: Allows reading, writing `.md`/`.txt`/`.csv` and generating `.docx`/`.pptx`/`.xlsx`; deletions move files into `<vault>/.trash/<trash_id>/` with `manifest.json` (`mount_id` + `original_path`). Detaching a mount (`DELETE /api/mounts/{mount_id}`) never deletes user files on disk.

### 7.3 Seven Document Extractors
1. `.md`: UTF-8 with `cp950` / `latin-1` fallback.
2. `.txt`: UTF-8 with `cp950` / `latin-1` fallback.
3. `.csv`: Python `csv.reader` rows flattened into searchable text.
4. `.pdf`: `pypdf.PdfReader` page text extraction.
5. `.docx`: `python-docx` paragraphs + table cells.
6. `.xlsx`: `openpyxl` (`read_only=True, data_only=True`) sheet cell text.
7. `.pptx`: `python-pptx` slide text shapes + speaker notes.

---

## 8. Safety Net: `.trash/`, `PageSnapshot`, `ActionAuditLog`, and 1-Click Undo

- **Soft-Delete (`.trash/<trash_id>/manifest.json`)**:
  ```json
  {
    "trash_id": "tr_01...",
    "original_path": "D:\\LocalNotionVault\\pages\\note.md",
    "relative_path": "pages/note.md",
    "mount_id": null,
    "item_type": "page",
    "entity_id": "pg_01...",
    "title": "Note",
    "deleted_at": "2026-12-01T06:00:00Z",
    "actor": "ai_agent",
    "action_id": "act_01..."
  }
  ```
- **Pre-Write Snapshot**: Before any AI write or destructive mutation, write `before_content` to `.local-notion/snapshots/<snapshot_id>.json` and insert a row in `snapshots`.
- **1-Click Undo (`POST /api/traces/{action_id}/undo`)**:
  1. Look up `action_audit_log` row; require `status == "executed"` (else `409 Conflict`).
  2. If `trash_id` is set, restore payload from `.trash/<trash_id>/` back to `original_path` using write-token suppression.
  3. Else if `before_snapshot_id` is set, atomically restore file bytes from snapshot.
  4. Mark `action_audit_log.status = 'undone'`, `undone_at = now()`, re-index affected entity in FTS5, and emit `/ws/events` `undo_completed`.

---

## 9. Official `openjarvis 1.0.4` & `graphifyy 0.9.124` Integration Contracts

### 9.1 OpenJarvis 1.0.4 Integration
- **Engine Routing (`InferenceEngine`)**:
  - Primary local `OllamaEngine(host=...)` -> BYOK `CloudEngine()` (`google-genai`, `openai`, `anthropic` backed by decrypted `secrets.enc`) -> `MockInferenceEngine(InferenceEngine)` (`health() -> True` when `--mock-ai` is active).
  - Note: `SystemBuilder.engine_instance(engine)` calls `engine.health()` during `.build()` and raises `RuntimeError` if `False`; when no live engine is configured and not in mock mode, status reports `"no-engine-ready"` (`503` on chat/transcribe) without crashing server startup.
- **7 Tool Permission Groups (`BaseTool` subclasses wired into `NativeReActAgent`)**:
  1. `workspace_notes` (read/create/update/move/tag pages & blocks)
  2. `databases_sheets` (query/create/update/batch-paste rows & views)
  3. `meetings_audio` (read transcripts, rename speakers, summarize, push action items)
  4. `local_fs` (read/list/write/move vault + `MountedFolder` files respecting `read_only` & path jail)
  5. `graphify_kg` (query/path/explain/rebuild Knowledge Graph)
  6. `shell_python` (sandboxed script execution with destructive-command blocklist)
  7. `scheduler_cron` (manage local cron/watch triggers; full daemon execution in Phase 4)
- **Autonomy Policy (`L1` / `L2` / `L3`)**:
  - `L1` (Read-Only): Mutating tools blocked (`403` / tool denial).
  - `L2` (Approve-Before-Write): Mutating tools queue a `PendingAction` in `openjarvis.tools.approval_store.ApprovalStore` (`approvals.sqlite`) and return diff preview for `/api/ai/approvals/{id}/decision`.
  - `L3` (Full Auto): Mutating tools execute immediately after creating pre-write `PageSnapshot`, recording `TraceStore` (`traces.sqlite`) + `ActionAuditLog`, and supporting 1-click Undo.

### 9.2 Graphify 0.9.124 Integration
- **Exact Python API Calls**:
  - File collection & extraction: `from graphify.extract import collect_files, extract` (NOTE: `collect_files` lives in `graphify.extract`, not `graphify.detect`).
  - Graph construction & clustering:
    - `from graphify.build import build_from_json`
    - `from graphify.cluster import cluster`
    - `from graphify.analyze import god_nodes`
    - `from graphify.export import to_json`
    - `from graphify.serve import _read_graph, _query_graph_text, _shortest_path_text, _resolve_single_node`
- **Non-Markdown Augmentation**: Because `graphify.extract.collect_files` filters by `_DISPATCH` extensions (`.md`, `.json`, code) and skips `.csv`/`.txt`/`.pdf`/`.docx`/`.xlsx`/`.pptx`, `graphify_service.py` combines `collect_files` + `extract` for `.md` pages/meetings with explicit extracted nodes & edges for databases (`_schema.json`/`data.csv`), `@page`/`@db`/`@meeting` mentions, and mounted docs before invoking `build_from_json` -> `cluster` -> `god_nodes` -> `to_json` into `<vault>/.local-notion/graphify-out/graph.json`.

---

## 10. Locked REST & WebSocket API Contracts

All REST payloads use `application/json`. Standard error envelope:
```json
{"error": {"code": "ERR_CODE", "message": "Human readable detail", "details": {}}}
```
HTTP status codes: `400`, `403`, `404`, `409`, `422`, `500`, `503`.

### 10.1 Health & Workspace (`/api/health`, `/api/workspace`)
- `GET /api/health` -> `200` `{status: "ok", vault_path, fts5: true, sqlite_version, openjarvis_version: "1.0.4", graphify_version: "0.9.124", mock_ai: bool}`
- `GET /api/workspace` -> `200` `{workspace_id, workspace_name, vault_path, sidebar: {favorites, recent, pages_tree, databases, meetings, mounts}, stats: {pages, databases, meetings, mounts, trash_count}}`
- `POST /api/workspace/reindex` -> `200` `{rebuilt: true, counts: {pages, databases, rows, meetings, mounted_files}, duration_ms}`

### 10.2 Pages (`/api/pages`)
- `GET /api/pages` (`?parent_id=&favorite=&include_trashed=false`) -> `200` `{items: [PageSummary]}`
- `POST /api/pages` (`{title, parent_id?, icon?, cover?, blocks?, font?, full_width?}`) -> `201` `PageDetail`
- `GET /api/pages/{page_id}` -> `200` `PageDetail` (`{...meta, file_path, blocks: [Block], word_count, backlinks: [...]}`)
- `PUT /api/pages/{page_id}` (`{title?, icon?, cover?, tags?, font?, small_text?, full_width?, locked?, is_favorite?, blocks?, create_snapshot?: true}`) -> `200` `PageDetail` (`409` if `locked=true` and `locked` not explicitly unlocked in payload)
- `PATCH /api/pages/{page_id}/move` (`{parent_id, order}`) -> `200` `PageSummary`
- `DELETE /api/pages/{page_id}` -> `200` `{trashed: true, trash_id, action_id}`
- `POST /api/pages/{page_id}/ai-inline` (`{action: "rewrite|summarize|translate|polish|expand|mermaid|code|table", selection_text, block_id?, target_lang?, instruction?}`) -> `200` `{result_text, suggested_blocks, engine_used, snapshot_id?, trace_id}`

### 10.3 Databases (`/api/databases`)
- `GET /api/databases` -> `200` `{items: [DatabaseSummary]}`
- `POST /api/databases` (`{name, columns?, default_view_type?: "table"}`) -> `201` `DatabaseDetail`
- `GET /api/databases/{db_id}` (`?view_id=`) -> `200` `{schema, rows: [DatabaseRow], total_rows}`
- `PUT /api/databases/{db_id}/schema` (`{name?, columns?, views?, default_view_id?, row_detail_mode?}`) -> `200` `DatabaseDetail`
- `POST /api/databases/{db_id}/rows` (`{cells: dict, blocks?: [Block]}`) -> `201` `DatabaseRow`
- `PATCH /api/databases/{db_id}/rows/{row_id}` (`{cells: dict, sort_order?}`) -> `200` `DatabaseRow`
- `DELETE /api/databases/{db_id}/rows/{row_id}` -> `200` `{trashed: true, trash_id}`
- `POST /api/databases/{db_id}/paste` (`{start_row_index: int, start_col_index: int, tsv: str}`) -> `200` `{updated_rows, created_rows, warnings: [...], rows: [DatabaseRow]}`
- `GET /api/databases/{db_id}/rows/{row_id}/page` -> `200` `PageDetail`
- `PUT /api/databases/{db_id}/rows/{row_id}/page` (`{blocks, title?}`) -> `200` `PageDetail`
- `GET /api/databases/{db_id}/export/csv` -> `200` `text/csv` attachment

### 10.4 Search (`/api/search`)
- `GET /api/search` (`?q=&type=all|page|db_row|meeting|mounted_file&limit=30&use_graph=false`) -> `200` `{query, results: [{doc_id, doc_type, title, snippet, source_path, score, graph_hops?}]}`

### 10.5 Mounted Folders (`/api/mounts`)
- `GET /api/mounts` -> `200` `{items: [MountedFolder]}`
- `POST /api/mounts` (`{label, absolute_path, access_mode: "read_write"|"read_only", watch_enabled?: true, include_in_graphify?: true}`) -> `201` `MountedFolder` (`400` if path missing or unsafe)
- `PATCH /api/mounts/{mount_id}` (`{label?, access_mode?, watch_enabled?, include_in_graphify?}`) -> `200` `MountedFolder`
- `DELETE /api/mounts/{mount_id}` -> `200` `{detached: true}`
- `GET /api/mounts/{mount_id}/files` (`?rel_path=`) -> `200` `{mount, entries: [{name, relative_path, is_dir, size_bytes, ext, updated_at}]}`
- `GET /api/mounts/{mount_id}/file` (`?rel_path=...`) -> `200` `{relative_path, ext, content_text, editable: bool}`
- `PUT /api/mounts/{mount_id}/file` (`{relative_path, content_text}`) -> `200` `{saved: true, sha256}` (`403` if `read_only` or path traversal)
- `DELETE /api/mounts/{mount_id}/file` (`?rel_path=...`) -> `200` `{trashed: true, trash_id}` (`403` if `read_only`)

### 10.6 Trash (`/api/trash`)
- `GET /api/trash` -> `200` `{items: [TrashManifest]}`
- `POST /api/trash/{trash_id}/restore` -> `200` `{restored: true, restored_path, entity_type, entity_id}`
- `DELETE /api/trash/{trash_id}` (`?confirm=true`) -> `200` `{purged: true}` (`400` if `confirm != true`)

### 10.7 Snapshots (`/api/snapshots`)
- `GET /api/snapshots` (`?target_id=...`) -> `200` `{items: [SnapshotSummary]}`
- `GET /api/snapshots/{snapshot_id}/diff` -> `200` `{snapshot_id, unified_diff, before_text, current_text}`
- `POST /api/snapshots/{snapshot_id}/restore` -> `200` `{restored: true, target_id, new_snapshot_id}`

### 10.8 Meetings (`/api/meetings`)
- `GET /api/meetings` -> `200` `{items: [MeetingSummary]}`
- `POST /api/meetings` (`{title, date?, glossary_id?, target_db_id?, source_mode?}`) -> `201` `MeetingDetail`
- `GET /api/meetings/{meeting_id}` -> `200` `MeetingDetail`
- `POST /api/meetings/{meeting_id}/record/start` (`{mode: "wasapi_loopback"|"mic"|"both", input_device?, loopback_device?}`) -> `200` `{recording: true, session_id}` (`503` if device unavailable)
- `POST /api/meetings/{meeting_id}/record/stop` -> `200` `MeetingDetail` (saves `audio.wav` read-only)
- `POST /api/meetings/{meeting_id}/upload` (`multipart/form-data` `file`) -> `200` `MeetingDetail` (runs `ffmpeg` normalize + chunk plan, locks `audio.wav` read-only)
- `POST /api/meetings/{meeting_id}/transcribe` (`{glossary_id?}`) -> `200` `MeetingDetail` (`503` if no engine ready and not mock)
- `POST /api/meetings/{meeting_id}/speakers/rename` (`{from_name, to_name}`) -> `200` `MeetingDetail`
- `POST /api/meetings/{meeting_id}/summarize` -> `200` `{summary_md, action_items}`
- `POST /api/meetings/{meeting_id}/action-items/push` (`{database_id, item_ids?}`) -> `200` `{created_row_ids, database_id}`
- `GET /api/meetings/{meeting_id}/audio` -> `200` `audio/wav` (supports HTTP `Range` requests)

### 10.9 Glossaries (`/api/glossaries`)
- `GET /api/glossaries` -> `200` `{active_glossary_id, items: [Glossary]}`
- `POST /api/glossaries` (`{name, members, terms}`) -> `201` `Glossary`
- `PUT /api/glossaries/{glossary_id}` (`{name?, members?, terms?}`) -> `200` `Glossary`
- `DELETE /api/glossaries/{glossary_id}` -> `200` `{deleted: true}`
- `POST /api/glossaries/{glossary_id}/activate` -> `200` `{active_glossary_id}`

### 10.10 AI Assistant (`/api/ai`)
- `GET /api/ai/status` -> `200` `{autonomy_level, primary_engine, available_engines: [...], mock_mode}`
- `POST /api/ai/chat` (`{message, conversation_id?, mentions?: [{type, id}], use_graphrag?: true, autonomy_level?}`) -> `200` `{conversation_id, reply, citations: [...], engine_used, trace_id, tool_actions: [ActionAuditLog], pending_approvals: [PendingAction]}`
- `POST /api/ai/approvals/{approval_id}/decision` (`{decision: "approve"|"deny"}`) -> `200` `{approval_id, status, execution_result?, action_audit?}`

### 10.11 Traces & Undo (`/api/traces`)
- `GET /api/traces` (`?limit=50`) -> `200` `{traces: [...], audit_logs: [ActionAuditLog]}`
- `GET /api/traces/{trace_id}` -> `200` `{trace, audit_logs: [ActionAuditLog]}`
- `POST /api/traces/{action_id}/undo` -> `200` `{undone: true, action_id, restored_path}`

### 10.12 Knowledge Graph (`/api/graph`)
- `GET /api/graph` (`?community_id=`) -> `200` `{nodes: [...], edges: [...], communities: [...], god_nodes: [...], last_built_at}`
- `POST /api/graph/rebuild` -> `200` `{nodes_count, edges_count, communities_count, duration_ms}`
- `GET /api/graph/query` (`?q=&top_k=10`) -> `200` `{nodes, edges, summary}`
- `GET /api/graph/path` (`?source=&target=`) -> `200` `{path_nodes, path_edges}`

### 10.13 Settings (`/api/settings`)
- `GET /api/settings` -> `200` `{config, keys_status: {gemini: bool, openai: bool, anthropic: bool}}` (never returns raw keys!)
- `PUT /api/settings` (`{vault_path?, autonomy_level?, ai_routing?, audio?, ui?}`) -> `200` `{config}`
- `PUT /api/settings/keys` (`{provider: "gemini"|"openai"|"anthropic", api_key}`) -> `200` `{provider, configured: true}`
- `DELETE /api/settings/keys/{provider}` -> `200` `{provider, configured: false}`
- `POST /api/settings/keys/{provider}/test` -> `200` `{provider, valid: bool, detail}`
- `GET /api/settings/audio-devices` -> `200` `{inputs: [...], loopbacks: [...]}`

### 10.14 WebSockets (`/ws/events`, `/ws/audio`)
- `WS /ws/events`: JSON push frames:
  `{event: "file_changed|file_created|file_deleted|reindex_complete|transcription_progress|ai_action_pending|undo_completed|graph_rebuilt", payload: {...}, timestamp}`
- `WS /ws/audio`: Live audio RMS meter + elapsed recording seconds:
  `{event: "level", db, elapsed_sec}`
