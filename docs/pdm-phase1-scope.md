# PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)

**Role**: 1. PdM (Product Manager)  
**Status**: Locked Baseline for Milestones M1–M5  
**Primary Sources**: `replica/features.csv` (lines 1–70), `replica/recon.md`, `docs/feature-decomposition.md`, `docs/openjarvis-and-local-vault.md`, `README.md`, `CHANGELOG.md`

---

## 1. Specification Reconciliation

### 1.1 Feature Matrix Count Reconciliation (`69` Authoritative Rows)
- **Authoritative Source**: `replica/features.csv` lines `2–70` contain **69 feature rows**:
  - `must`: **29**
  - `should`: **27**
  - `could`: **8**
  - `skip`: **5**
- **Historical Discrepancies Explained**:
  - `replica/recon.md:175` reports `Must: 26, should: 24, could: 10, skip: 5` (total **65**). That figure is a stale `v0.1.0` snapshot prior to `v0.1.1` (Graphify GraphRAG & Knowledge Graph view) and `v0.1.2` (Local Folder-First Vault, Mounted Local Folders, OpenJarvis 7-group toolset, 3-level Autonomy + Undo).
  - `README.md:12` and `CHANGELOG.md:11` mention `68 項` from `v0.1.2` prior to the final alignment that brought `replica/features.csv` to **69** data rows (`L2`–`L70`).
- **Resolution**: This document reconciles and assigns **100% of the 69 rows** in `replica/features.csv` with zero unassigned or orphaned items.

### 1.2 Screen & Data Entity Reconciliation (`11` Screens, `14` Entities)
- **Authoritative Screens (`S01`–`S11`, 11 total)** per `replica/recon.md:26–38`:
  - `S01` Home / Command Dashboard (`/`)
  - `S02` Page & Block Editor (`/page/:id`)
  - `S03` Smart Table / Database View (`/db/:id`)
  - `S04` Meeting Recorder & Transcript Studio (`/meetings/:id`)
  - `S05` AI Agent Workspace & Chat (`/ai`)
  - `S06` Custom Agent & Automation Builder (`/ai/agents`) — **Phase 2 nav stub in Phase 1**
  - `S07` Global Search & Quick Switcher (`Ctrl+K` `CommandModal`)
  - `S08` Templates & Import/Export Hub (`/templates`) — **Phase 2 nav stub in Phase 1**
  - `S09` Settings, Local Vault, API Keys & Glossaries (`/settings`)
  - `S10` Trash & Version History (`/trash` & Page Snapshot Drawer)
  - `S11` Knowledge Graph Explorer (Graphify) (`/graph`) — added in `v0.1.1`
- **Authoritative Entities (14 total)** per `replica/recon.md:89–160`:
  `Workspace`, `Page`, `Block`, `Database`, `DatabaseView`, `DatabaseRow`, `MeetingRecord`, `Glossary`, `AIAgent`, `AIConversation`, `PageSnapshot`, `KnowledgeGraph`, `MountedFolder`, `ActionAuditLog`.
- **Historical Discrepancy Explained**: `replica/recon.md:187` states `Screens: 10, flows: 5, entities: 11` (a stale `v0.1.0` summary before `S11`, `KnowledgeGraph`, `MountedFolder`, and `ActionAuditLog` were added). The authoritative architecture baseline is **11 screens (`S01`–`S11`)** and **14 entities**.

---

## 2. Phase 1 MVP Vertical-Slice Inclusion Rules (Requirements R1–R5)

To deliver a cohesive, immediately usable Windows Local Web App vertical slice rather than half-built fragments:

1. **All `29` `must` rows** from `replica/features.csv` are included in **Phase 1 MVP**.
2. **Three (`3`) `should` rows are explicitly promoted into Phase 1 MVP** to satisfy R3–R5 end-to-end:
   - **`L52`** (*OpenJarvis unified `InferenceEngine` with automatic local-to-cloud fallback*): Required by R5 local-first Ollama + BYOK Gemini/OpenAI/Anthropic routing (plus deterministic `--mock-ai` engine for offline verification).
   - **`L61`** (*Local page version history snapshots with diff viewer*): Required by R5 safety net — every AI write and destructive edit creates a pre-write `PageSnapshot` restorable with 1-click Undo and inspectable via `S10` / page history drawer.
   - **`L63`** (*Graphify interactive Knowledge Graph view*): Required by R5 GraphRAG / Knowledge Graph (`S11`), allowing users to visually explore `@links`, communities, God nodes, and shortest paths alongside GraphRAG retrieval in `S05`.
3. **Phase 1 MVP Total**: `29 must + 3 promoted should = 32 rows`.
4. **Clarification on `L54` vs `L57`**:
   - **`L54` (Phase 1 `must`)**: Execution **Trace Drawer** (`TraceDrawer` on `S05`) showing step-by-step tool calls, active engine (`ollama` / `byok` / `mock`), pre-write snapshot linkage, and **1-click Undo** backed by OpenJarvis `TraceStore` + `ActionAuditLog`.
   - **`L57` (Phase 4 `could`)**: Dedicated AI telemetry & TWD cost analytics dashboard (`S05`/`S09` latency histograms & token-cost charts).
5. **Navigation Stubs for `S06` (`/ai/agents`) and `S08` (`/templates`)**:
   - Both routes are linked in the primary navigation rail for roadmap clarity and render dedicated **"Coming in Phase 2 / Phase 4"** status cards with direct links back to `S05` (AI Workspace), `S09` (Settings & Mounts), and `S01` (Home). Zero broken links or 404 routes are permitted.

---

## 3. Phase 1 Vertical Slices Summary (5 Modules, 32 Features)

| Module | Phase 1 CSV Lines | Row Count | Vertical Slice Goal | Primary Screens |
|---|---|---:|---|---|
| **Module A — Block Editor & Layout** | `L7, L8, L9, L10, L11, L12, L13` | 7 | Full Notion-style `.md`+frontmatter page editing (16 block types incl. Code & Mermaid live split-view, 11 inline marks/mentions, local media attachments) | `S02` |
| **Module B — Hybrid DB + Sheets** | `L22, L23, L24, L25, L26, L27` | 6 | `.csv + _schema.json + rows/*.md` hybrid engine with Sheets keyboard nav, Excel/Sheets TSV copy-paste, 11 property types, compound AND/OR filters, Table/Board/List views, `RowDetailDrawer` | `S03` |
| **Module C — Meeting Studio** | `L40, L41, L42, L43, L44, L45` | 6 | Windows WASAPI loopback + mic capture, audio upload + `ffmpeg` chunking, speaker-diarized transcription, switchable Team Glossaries, batch speaker rename, AI summary + Action Items -> DB | `S04` |
| **Module D — OpenJarvis AI Agent** | `L49, L50, L51, L52*, L53, L54` | 6 | Official `openjarvis 1.0.4` `SystemBuilder` + `NativeReActAgent` + 7 `BaseTool` groups, Ollama -> BYOK -> Mock routing, GraphRAG chat (`S05`), inline AI tools (`S02`), L1/L2/L3 autonomy + Trace 1-click Undo | `S02`, `S05`, `S09` |
| **Module E — Vault, Search, Safety & Graph** | `L2, L3, L4, L5, L6, L61*, L63*` | 7 | Canonical `LocalNotionVault/`, SQLite 3.50 WAL + FTS5, bidirectional `watchdog` sync, zero-copy `MountedFolder` (R/W & R/O, 7 extractors), `Ctrl+K`, `.trash/`, `PageSnapshot` diff/restore (`S10`), `graphifyy` Knowledge Graph (`S11`) | `S01`, `S07`, `S09`, `S10`, `S11` |
| **Total Phase 1 MVP** | | **32** | Cohesive end-to-end local-first personal workspace | `S01–S05, S07, S09–S11` (+ `S06, S08` stubs) |

*\* Promoted `should` rows (`L52`, `L61`, `L63`).*

---

## 4. Complete 69-Row Feature Allocation Table (`replica/features.csv` L2–L70)

| CSV Line | Area | CSV Priority | Feature | Phase Allocation | Module / Notes |
|---:|---|---|---|---|---|
| `L2` | `workspace` | `must` | Hierarchical sidebar with unlimited nested pages, favorites, and recent | **Phase 1 MVP** | Module E (`SidebarNav`, `S01`–`S11`) |
| `L3` | `search` | `must` | Global quick switcher and full-text search (`Ctrl+K`) | **Phase 1 MVP** | Module E (`S07 CommandModal`, FTS5 + Graph) |
| `L4` | `storage` | `must` | Local Folder-First Vault (`.md` + `.csv` source of truth, SQLite FTS5 & bidirectional File Watcher) | **Phase 1 MVP** | Module E (`storage/vault.py`, `fts_index.py`, `watcher.py`) |
| `L5` | `storage` | `must` | Mounted Local Folders (Windows folders `read_write` or `read_only` for sidebar, Graphify, OpenJarvis) | **Phase 1 MVP** | Module E (`storage/mounts.py`, 7 doc extractors) |
| `L6` | `workspace` | `must` | Trash and restore deleted pages | **Phase 1 MVP** | Module E (`.trash/` + `manifest.json`, `S10`) |
| `L7` | `editor` | `must` | Page header (cover, icon, title, breadcrumbs, fonts, full-width, lock, word-count) | **Phase 1 MVP** | Module A (`PageHeader`, `S02`) |
| `L8` | `editor` | `must` | Basic blocks (paragraph, H1–H3, toggle-headings, bullet, numbered, todo, toggle, quote, callout, divider) | **Phase 1 MVP** | Module A (`BlockEditor`, `S02`) |
| `L9` | `editor` | `must` | Inline formatting toolbar (bold, italic, underline, strike, code, color, link, `@page`, `@date`, emoji) | **Phase 1 MVP** | Module A (`InlineToolbar`, `S02`) |
| `L10` | `editor` | `must` | Code block with multi-language syntax highlighting, line numbers, wrap, copy, and caption | **Phase 1 MVP** | Module A (`CodeBlock`, `S02`) |
| `L11` | `editor` | `must` | Mermaid diagram block with live preview (diagram-only, code-only, split-view) | **Phase 1 MVP** | Module A (`MermaidBlock`, `S02`) |
| `L12` | `editor` | `must` | Local image and file attachments with resize, alignment, caption, and PDF preview | **Phase 1 MVP** | Module A (`attachments/`, `S02`) |
| `L13` | `editor` | `must` | Audio and video player blocks | **Phase 1 MVP** | Module A (`AudioBlock`/`VideoBlock`, `S02`) |
| `L14` | `editor` | `should` | Math equations (LaTeX / KaTeX block and inline equations) | **Phase 2** | Module A enhancement |
| `L15` | `editor` | `should` | Table of Contents block (auto H1–H3 jump links) | **Phase 2** | Module A enhancement |
| `L16` | `editor` | `should` | Synced Block (edit once, update across all linked pages) | **Phase 2** | Module A enhancement |
| `L17` | `editor` | `should` | Action Button block (insert template, add DB row, trigger AI agent) | **Phase 2** | Module A enhancement |
| `L18` | `editor` | `should` | Web Bookmark block (auto-fetch title, favicon, description) | **Phase 2** | Module A enhancement |
| `L19` | `editor` | `should` | Generic Web Embeds / iframe (YouTube, Figma, Google Docs/Sheets, Maps, Miro, CodePen) | **Phase 2** | Module A enhancement |
| `L20` | `editor` | `should` | Multi-column drag-and-drop layout (2 to 5 resizable columns) | **Phase 2** | Module A enhancement |
| `L21` | `editor` | `should` | Floating page outline and page Backlinks panel | **Phase 2** | Module A (`backlinks` metadata exposed in Phase 1 API; floating UI panel in Phase 2) |
| `L22` | `tables` | `must` | Google Sheets-grade Table grid with keyboard navigation (arrows, Tab, Enter, Shift-select) | **Phase 1 MVP** | Module B (`SpreadsheetGrid`, `S03`) |
| `L23` | `tables` | `must` | Copy and paste cell ranges to and from Excel and Google Sheets | **Phase 1 MVP** | Module B (TSV/CSV clipboard + `/paste`, `S03`) |
| `L24` | `tables` | `must` | Core database property types (text, number, select, multi-select, status, date, checkbox, URL, email, phone, files) | **Phase 1 MVP** | Module B (`_schema.json` + `data.csv`, `S03`) |
| `L25` | `tables` | `must` | Filter, sort, and search within tables (with compound AND/OR filter groups) | **Phase 1 MVP** | Module B (`FilterSortBar`, `S03`) |
| `L26` | `tables` | `must` | Multiple views over same table (Table, Kanban Board, List) | **Phase 1 MVP** | Module B (`ViewTabs`, `S03`) |
| `L27` | `tables` | `must` | Row detail drawer/modal/full-page (open any row as rich block page) | **Phase 1 MVP** | Module B (`RowDetailDrawer` + `rows/<row_id>.md`, `S03`) |
| `L28` | `tables` | `should` | Frozen headers/columns, fill-handle drag, conditional formatting, and column summary footer | **Phase 2** | Module B Sheets power-user ergonomics |
| `L29` | `tables` | `should` | Google Sheets-style formulas (`SUM`, `AVERAGE`, `COUNTIF`, `IF`, column-name references) | **Phase 2** | Module B formula engine |
| `L30` | `tables` | `should` | System and auto-ID properties (`created_time`, `last_edited_time`, auto-increment ID) | **Phase 3** | Module B advanced properties |
| `L31` | `tables` | `should` | Cross-database Relation and Rollup properties | **Phase 3** | Module B relational properties |
| `L32` | `tables` | `should` | AI Autofill database property (auto-summarize, classify, translate per row) | **Phase 3** | Module B + OpenJarvis |
| `L33` | `tables` | `should` | Calendar view (month/week with drag-to-reschedule) and Gallery view (cover cards) | **Phase 2** | Module B view expansion |
| `L34` | `tables` | `should` | Inline embedded databases and Linked Views across pages | **Phase 2** | Module A + B bridge |
| `L35` | `tables` | `should` | Database Sub-items and Database Row Templates | **Phase 3** | Module B PM depth |
| `L36` | `tables` | `could` | Timeline / Gantt view with task dependencies | **Phase 3** | Module B scheduling |
| `L37` | `tables` | `could` | Chart view (bar, line, pie charts directly from database) | **Phase 3** | Module B analytics |
| `L38` | `tables` | `could` | Form view for quick data entry into a database | **Phase 3** | Module B data entry |
| `L39` | `tables` | `could` | Database Automations (trigger actions or AI agent on property change) | **Phase 3** | Module B + OpenJarvis triggers |
| `L40` | `meetings` | `must` | Live Windows system audio (Teams/Meet/LINE) + mic recording via WASAPI loopback | **Phase 1 MVP** | Module C (`meetings/audio.py`, `S04`) |
| `L41` | `meetings` | `must` | Upload audio files (`.wav .mp3 .m4a .ogg`) with `ffmpeg` auto-compression and chunking | **Phase 1 MVP** | Module C (`meetings/audio.py`, `S04`) |
| `L42` | `meetings` | `must` | AI speaker-diarized transcription with timestamps and cleanup | **Phase 1 MVP** | Module C (`meetings/transcription.py`, `S04`) |
| `L43` | `meetings` | `must` | Switchable Team/Company Glossary (colleague names, roles, domain acronyms) | **Phase 1 MVP** | Module C (`Glossary`, `S04`, `S09`) |
| `L44` | `meetings` | `must` | Batch find-and-replace speaker names in transcript | **Phase 1 MVP** | Module C (`BatchRenameModal`, `S04`) |
| `L45` | `meetings` | `must` | AI meeting summary and Action Items extraction with one-click push to Project Table | **Phase 1 MVP** | Module C (`meetings/service.py`, `S04` -> `S03`) |
| `L46` | `meetings` | `should` | One-click export "前次例會提醒及追蹤事項" follow-up table (Markdown, DOCX, PPTX) | **Phase 3** | Module C slide/doc export |
| `L47` | `meetings` | `should` | Audio playback synced with clickable transcript timestamps | **Phase 3** | Module C playback UX |
| `L48` | `meetings` | `could` | Local Whisper fallback for 100% offline transcription | **Phase 4** | Module C offline ASR |
| `L49` | `ai` | `must` | BYOK AI API key management (Gemini, OpenAI, Anthropic) + local Ollama/llama.cpp engine | **Phase 1 MVP** | Module D (`secrets.enc`, `S09`, `engine.py`) |
| `L50` | `ai` | `must` | Workspace AI Chat with Graphify GraphRAG (`@page @database @meeting` context and citations) | **Phase 1 MVP** | Module D (`S05`, `graphify_service.py`) |
| `L51` | `ai` | `must` | Inline AI writing tools (rewrite, summarize, translate, polish, generate Mermaid/code/table) | **Phase 1 MVP** | Module D (`S02 InlineAIToolbar`) |
| `L52` | `ai` | `should` *(Promoted)* | OpenJarvis unified `InferenceEngine` with automatic local-to-cloud fallback | **Phase 1 MVP** | Module D (`ai/engine.py`, R5) |
| `L53` | `ai` | `must` | OpenJarvis Full-Permission Assistant Toolset (7 tool groups) | **Phase 1 MVP** | Module D (`ai/tools.py`, `NativeReActAgent`) |
| `L54` | `ai` | `must` | OpenJarvis 3-level Autonomy Policy (`L1`/`L2`/`L3`) with auto-snapshot, soft-delete, and 1-click Undo | **Phase 1 MVP** | Module D (`ai/agent.py`, `TraceDrawer`, `safety.py`) |
| `L55` | `ai` | `should` | Custom AI Agents (custom prompt, autonomy level, mounted folder scope, tool permissions) | **Phase 4** | Module D (`S06` nav stub in Phase 1) |
| `L56` | `ai` | `should` | Scheduled cron and background folder-watch AI agent triggers | **Phase 4** | Module D (`openjarvis` scheduler/operators) |
| `L57` | `ai` | `could` | Local AI execution trace latency and cost monitor | **Phase 4** | Module D telemetry analytics dashboard |
| `L58` | `templates` | `should` | Starter templates gallery (Monthly Meeting, Project Tracker, Weekly Review) | **Phase 2** | Module E (`S08` nav stub in Phase 1) |
| `L59` | `import_export` | `should` | Import Notion export (Markdown + CSV) and Excel (`.xlsx`) files | **Phase 2** | Module E (`S08` hub) |
| `L60` | `import_export` | `should` | Export pages and tables to Markdown, Word (`.docx`), Excel (`.xlsx`), PDF, and PPTX | **Phase 2** | Module E (`S08` hub) |
| `L61` | `workspace` | `should` *(Promoted)* | Local page version history snapshots with diff viewer | **Phase 1 MVP** | Module E (`S10`, `SnapshotDiffViewer`, R5) |
| `L62` | `storage` | `should` | Full workspace ZIP backup and restore | **Phase 2** | Module E portability |
| `L63` | `workspace` | `should` *(Promoted)* | Graphify interactive Knowledge Graph view (communities, God nodes, page/meeting/project links) | **Phase 1 MVP** | Module E (`S11`, `graphify_service.py`, R5) |
| `L64` | `ui` | `could` | Dark mode and custom accent themes | **Phase 2** | UI/UX theme layer |
| `L65` | `workspace` | `could` | Global desktop quick-capture hotkey | **Phase 4** | Windows tray/hotkey integration |
| `L66` | `collaboration` | `skip` | Real-time multi-user CRDT collaboration and team permissions | **Out of Scope (`skip`)** | Personal single-user app |
| `L67` | `enterprise` | `skip` | Enterprise SSO SAML and compliance audit logs | **Out of Scope (`skip`)** | Corporate IT feature excluded |
| `L68` | `billing` | `skip` | Notion hosted cloud billing and AI credit metering | **Out of Scope (`skip`)** | Replaced by local-first + BYOK |
| `L69` | `integrations` | `skip` | Notion third-party partner marketplace | **Out of Scope (`skip`)** | Replaced by local import/export + MCP |
| `L70` | `mobile` | `skip` | Native iOS and Android apps in v1 | **Out of Scope (`skip`)** | Windows Local Web App first |

---

## 5. Allocation Summary Check

| Bucket | Row Count | Share |
|---|---:|---:|
| **Phase 1 MVP** (`29 must` + `L52, L61, L63`) | **32** | 46.4% |
| **Phase 2 Backlog** | **17** | 24.6% |
| **Phase 3 Backlog** | **10** | 14.5% |
| **Phase 4 Backlog** | **5** | 7.2% |
| **Out of Scope (`skip`)** | **5** | 7.2% |
| **Total (`replica/features.csv` L2–L70)** | **69** | **100.0%** |
