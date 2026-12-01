# Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)

Scope: Full personal Notion workspace (hierarchical pages, rich block editor, multi-view databases, templates, global search, trash) upgraded in three key areas: (1) Google Sheets-grade structured tables & formulas, (2) local system+mic audio recording & speaker-diarized transcription with custom team glossaries, and (3) BYOK (Bring Your Own Key) AI Assistant & Custom Agents replacing Notion's $240/yr Business AI paywall.
For: Personal use (portable across jobs, local-first data ownership, zero monthly SaaS fee).
Date: 2026-12-01

## Sources

| # | source | URL | notes |
| --- | --- | --- | --- |
| 1 | Notion Pricing | https://www.notion.com/pricing | Confirms AI Meeting Notes, Notion Agent, and Enterprise Search are gated behind Business Plan ($20/user/mo billed annually = $240/yr) |
| 2 | Notion API Docs | https://developers.notion.com | Official architecture for Pages, Blocks, and Databases |
| 3 | Notion API Reference Intro | https://developers.notion.com/reference/intro | Confirms `/v1/pages`, `/v1/databases`, `/v1/blocks` entity model and parent-child hierarchy |
| 4 | Google Sheets Tables Help | https://support.google.com/docs/answer/14239833 | Reference for spreadsheet-grade Table creation, typed columns, preset formatting, and rapid range-to-table UX |
| 5 | Google Sheets Table References | https://support.google.com/docs/answer/14352726 | Reference for structured column-name formulas that auto-expand with rows |
| 6 | OpenJarvis GitHub | https://github.com/open-jarvis/OpenJarvis | Reference for local-first AI agent architecture: unified InferenceEngine (Ollama/llama.cpp local + Gemini/OpenAI cloud fallback), pluggable ToolUsingAgent, scheduled/background modes, local memory & execution traces |
| 7 | User's own workflow | Local session (2026-12-01) | 25-min `.wav` monthly meeting recording -> speaker-diarized transcript -> action items -> "前次例會提醒及追蹤事項" slide table |
| 8 | Graphify GitHub | https://github.com/Graphify-Labs/graphify | Reference & engine for local-first structured Knowledge Graph (GraphRAG): builds queryable node/edge/community graphs across notes, schemas, and docs to cut AI token usage and power interactive Knowledge Graph exploration |

## Core loop

Capture any thought, document, spreadsheet table, or live/recorded meeting in one local-first workspace -> let a BYOK AI Agent transcribe with speaker identification, summarize, extract tasks, and query across all notes -> track projects in fluid Google Sheets-grade tables & views with zero monthly subscription.

## Screens

| ID | screen | route / how to reach | purpose | key components | states seen |
| --- | --- | --- | --- | --- | --- |
| S01 | Home / Command Dashboard | `/` | Daily landing page: recent pages, quick capture (new page / start recording / new sheet-table), AI prompt bar, upcoming tasks | SidebarNav, QuickCaptureBar, RecentPagesGrid, TodayTasksList, AIQuickPrompt | empty (first run), loading, filled, error, mobile |
| S02 | Page & Block Editor | `/page/:id` | Core Notion-style document editor with slash commands (`/`), nested blocks, toggles, callouts, embedded tables, inline AI writing | SidebarNav, Breadcrumbs, PageHeader (cover/icon/title), BlockEditor, SlashCommandMenu, InlineAIToolbar, OutlineDrawer | empty, loading, filled, error, long title (60+ chars), mobile |
| S03 | Smart Table / Database View | `/db/:id` | Upgraded Notion Database + Google Sheets hybrid: keyboard-navigable spreadsheet grid, typed columns, formulas, copy/paste cells, plus Board / List / Calendar / Timeline view switcher | ViewTabs, FilterSortBar, SpreadsheetGrid, FormulaBar, ColumnTypeMenu, KanbanBoard, CalendarGrid, RowDetailDrawer, ExportMenu (CSV/XLSX/PPTX) | empty, loading, filled, formula error, filtered-empty, mobile |
| S04 | Meeting Recorder & Transcript Studio | `/meetings/:id` | Record live system audio (Teams/Meet/LINE) + mic OR drop audio files (`.wav/.mp3/.m4a`); auto-chunk & transcribe with speaker diarization, batch speaker rename, summary, action items, and one-click follow-up table export | AudioRecorderBar, FileDropzone, WaveformPlayer, SpeakerRosterPicker, DiarizedTranscriptList, SummaryPanel, ActionItemsExtractor, BatchRenameModal | idle/empty, recording, transcribing (progress), filled, audio-error, no-api-key, mobile |
| S05 | AI Agent Workspace & Chat | `/ai` | OpenJarvis-inspired local-first AI Assistant & Custom Agents (Meeting Secretary, PM Tracker, Slide Table Generator); unified engine routing (local Ollama/llama.cpp + cloud Gemini BYOK fallback), **Graphify GraphRAG** neighborhood retrieval over local pages/tables/meetings, @mention context, and execution trace viewer | AgentSelector, ContextPicker (@page/@db), ChatThread, CitationChips, ToolActionPreview (approve DB/page edits), EngineRouteBadge (Local/Cloud), TraceDrawer | empty, streaming/loading, filled, fallback-notice, error, no-engine-ready, mobile |
| S06 | Custom Agent & Automation Builder | `/ai/agents` | Create & manage pluggable personal AI Agents with system instructions, autonomy level (L1 Read-Only / L2 Preview / L3 Full Auto), mounted local folder scope, 7-group tool permissions (Workspace, Tables, Meetings, Local FS, Graphify, Shell/Python, Cron), and execution mode (chat / cron / folder-watch) | AgentCardGrid, AgentFormModal, AutonomyLevelSelector, PromptEditor, ScopePicker, TriggerSchedulePicker, ToolPermissionMatrix, TestRunPanel | empty, filled, editing, error, mobile |
| S07 | Global Search & Quick Switcher | Modal (`Ctrl+K`) | Instant full-text + semantic search across pages, transcripts, and table rows; jump to any page or command | CommandModal, SearchInput, FilterChips (Pages/Meetings/Tables/Tasks), ResultList, KeyboardHintBar | empty, searching, results, no-results, mobile |
| S08 | Templates & Import/Export Hub | `/templates` | Starter templates (Monthly Meeting, Project Tracker, Follow-up Slide Table, Weekly Review) + Import from Notion Markdown/CSV/Excel + Export to Word/Markdown/CSV/PPTX | TemplateGallery, PreviewModal, ImportDropzone, ExportWizard | empty, loading, filled, import-error, mobile |
| S09 | Settings, Local Vault, API Keys & Glossaries | `/settings` | Configure primary Local Vault folder path, Mounted Local Folders (read/write or read-only), OpenJarvis global autonomy level & undo retention, BYOK API keys (Gemini / OpenAI / local Ollama), audio loopback devices, and switchable "Company / Team Glossaries" | SettingsTabs, VaultPathPicker, MountedFoldersManager, AutonomyPolicyPanel, ApiKeyForm, AudioDeviceSelector, GlossaryManager, BackupRestorePanel, ThemeToggle | default, testing-key, syncing-folder, saved, invalid-key, mobile |
| S10 | Trash & Version History | `/trash` & Page Drawer | Recover deleted pages/rows and inspect local snapshots of page edits | TrashList, RestoreButton, PermanentDeleteConfirm, SnapshotDiffViewer | empty, filled, restoring, mobile |
| S11 | Knowledge Graph Explorer (Graphify) | `/graph` | Interactive Graphify-powered knowledge graph visualizing `@links`, entities, communities, and God nodes across pages, meetings, and databases; click any node to inspect or jump to source | GraphCanvas, CommunityFilterBar, NodeDetailSidebar, PathFinderSearch, RebuildGraphButton | empty, building, filled, filtered-empty, mobile |

## Flows

```
F01 Record or upload meeting -> Speaker-diarized transcript -> Action items into Project Table
    S01 Home -> S04 Meeting Studio (record or drop .wav) -> auto-chunk & transcribe -> batch rename speakers -> click "Send Action Items to Table" -> S03 Smart Table
    happy path clicks: 4
    edge: long audio (>60 min), missing ffmpeg, invalid/missing API key, speakers never say each other's names (fallback Speaker A/B/C), network drop mid-chunk

F02 Create and edit a Google Sheets-grade Table inside workspace
    S01 Home -> S03 Smart Table (new or from template) -> type/paste cells with arrow/Tab/Enter -> set column types (Select/Date/Number/Formula) -> switch to Kanban Board view
    happy path clicks: 3
    edge: circular formula reference, pasting 500 rows from Excel/Sheets, invalid date/number paste into typed column, 60+ char column headers

F03 Write a Notion-style page with slash commands & inline AI
    S01 Home -> S02 Page Editor -> type "/" to insert Heading/Toggle/Callout/Embedded Table -> highlight text -> Inline AI rewrite/summarize -> auto-save locally
    happy path clicks: 2
    edge: deeply nested sub-pages (5+ levels), offline mode (editing works, AI shows clear offline notice), undo/redo across block types

F04 Ask BYOK AI Agent across all notes & meetings
    S05 AI Agent (or Ctrl+K -> Ask AI) -> @mention November Meeting + Task Table -> "Generate December follow-up table" -> preview output -> one-click insert into S02 Page or S03 Smart Table
    happy path clicks: 3
    edge: no API key configured, context exceeds token limit (auto-chunk/retrieve top chunks), agent proposes table edit (requires user confirmation)

F05 Switch jobs / teams without losing data
    S09 Settings -> Glossary Manager -> create new "New Company" glossary (colleague names + domain acronyms) -> set active -> S04 Meeting Studio uses new glossary automatically
    happy path clicks: 3
    edge: duplicate names across glossaries, importing/exporting full local workspace backup ZIP
```

## Components

| component | variants | states | used on |
| --- | --- | --- | --- |
| Button | primary, secondary, ghost, danger, icon | default, hover, focus, disabled, loading | all |
| SidebarNav | expanded, collapsed, mobile-drawer | active, hover, drag-over (nesting), empty | S01, S02, S03, S04, S05, S06, S08, S09, S10 |
| BlockEditor | document, embedded | empty, editing, slash-menu-open, dragging, read-only | S02, S04 (summary) |
| SpreadsheetGrid | full-page, inline-embed | idle, cell-selected, cell-editing, range-selected, formula-error | S02, S03 |
| ViewTabs | table, board, list, calendar | active, hover, adding-view | S03 |
| AudioRecorderBar | mic-only, system+mic, file-upload | idle, recording, paused, processing, error | S01, S04 |
| TranscriptSegment | speaker-tagged, untagged | default, active-playback, editing-speaker, editing-text | S04 |
| ChatThread | assistant, custom-agent | empty, streaming, citation-expanded, error | S05, S06 |
| CommandModal | search, quick-action, ai-ask | closed, open, filtering, no-results | S07 (global) |
| Modal / Drawer | dialog, side-drawer, confirm | closed, open, submitting | S03, S04, S06, S08, S09, S10 |
| Toast | info, success, warning, error | visible, dismissed | all |
| Badge / Tag | status, priority, speaker-color, model | default, removable, editable | S01, S03, S04, S05 |

## Inferred data model

```
Workspace       id, name, theme (light | dark), active_glossary_id, created_at
                evidence: S01, S09
                confidence: high

Page            id, parent_id (nullable, self-ref), title, icon, cover_url,
                page_type (doc | database | meeting), is_favorite, is_trashed,
                trashed_at, sort_order, created_at, updated_at
                evidence: Notion API /v1/pages, S02, S10
                confidence: high

Block           id, page_id, parent_block_id (nullable), type (paragraph | h1 | h2 | h3 |
                bullet | numbered | todo | toggle | callout | code | divider | table_embed),
                content_json, sort_order, updated_at
                evidence: Notion API /v1/blocks, S02
                confidence: high

Database        id, page_id, title, default_view_id, schema_json (typed columns + formulas),
                created_at, updated_at
                evidence: Notion API /v1/databases, Google Sheets Tables, S03
                confidence: high

DatabaseView    id, database_id, name, view_type (table | board | list | calendar),
                filters_json, sorts_json, group_by_column, hidden_columns_json
                evidence: S03
                confidence: high

DatabaseRow     id, database_id, detail_page_id (nullable), cells_json (keyed by column_id),
                sort_order, created_at, updated_at
                evidence: Notion API rows-as-pages, S03
                confidence: high

MeetingRecord   id, page_id, audio_path, duration_sec, status (recorded | transcribing | done | error),
                glossary_id, transcript_json (segments: start, end, speaker, text),
                summary_md, action_items_json, created_at
                evidence: S04, user's 2026-11-03 meeting workflow
                confidence: high

Glossary        id, name (e.g. "Current Team" / "New Company"), members_json (name, role, aliases),
                terms_json (acronyms, project names), created_at
                evidence: S04, S09, user's speaker-name correction workflow
                confidence: high

AIAgent         id, name, description, system_prompt, preferred_engine (local_ollama | gemini | openai),
                fallback_engine, trigger_mode (chat | cron | on_new_audio), cron_expr (nullable),
                scope_page_ids_json, allowed_tools_json, created_at
                evidence: OpenJarvis ToolUsingAgent & cron modes, Notion Custom Agents docs, S05, S06
                confidence: high

AIConversation  id, agent_id (nullable), title, messages_json (role, content, citations, tool_calls),
                trace_json (engine_used, latency_ms, token_cost), created_at, updated_at
                evidence: OpenJarvis Traces, S05
                confidence: high

PageSnapshot    id, page_id, content_snapshot_json, created_at
                evidence: S10
                confidence: medium

KnowledgeGraph  id, workspace_id, nodes_json (id, label, entity_type, community_id, degree),
                edges_json (source, target, relation_type, weight), god_nodes_json,
                last_built_at
                evidence: Graphify architecture, S05 (GraphRAG), S11
                confidence: high

MountedFolder   id, workspace_id, label, absolute_path, access_mode (read_write | read_only),
                watch_enabled, include_in_graphify, last_indexed_at
                evidence: Local Folder-First requirement, S09, docs/openjarvis-and-local-vault.md
                confidence: high

ActionAuditLog  id, agent_id, tool_name, target_path_or_id, autonomy_level (L1 | L2 | L3),
                before_snapshot_path, status (executed | undone | failed), created_at
                evidence: OpenJarvis Full-Auto safety net & 1-click Undo, S05, S06
                confidence: high
```

Relationships:
- `Workspace 1-n Page` (tree via `Page.parent_id`)
- `Page 1-n Block` (tree via `Block.parent_block_id`)
- `Page 1-1 Database` (when `page_type = database`)
- `Database 1-n DatabaseView`, `Database 1-n DatabaseRow`
- `Page 1-1 MeetingRecord` (when `page_type = meeting`)
- `Glossary 1-n MeetingRecord`
- `AIAgent 1-n AIConversation`
- `Page 1-n PageSnapshot`

## Feature matrix

See `replica/features.csv`. Must: 26, should: 24, could: 10, skip: 5. (Full granular breakdown in `feature_decomposition_report.md`.)

## Out of scope (cannot or should not be cloned)

- **Multi-user real-time CRDT collaboration & team permissions**: Single-user personal workspace; removes massive backend sync complexity and hosting cost.
- **Enterprise SSO / SAML / Audit Logs**: Only relevant for corporate team plans.
- **Notion's hosted cloud sync & SaaS billing/credits system**: Replaced intentionally with local-first storage (SQLite + local files) and BYOK API keys.
- **Notion Third-Party Integrations Marketplace & Partner Network**: Cannot clone partner ecosystem; instead support standard local Import/Export (Markdown, CSV, XLSX, DOCX, PPTX).
- **Native iOS/Android apps in v1**: Start as Windows Local Web App (responsive layout works on local network mobile browser if needed; native mobile is out of v1 scope).

## Size

Screens: 10, flows: 5, entities: 11.
Hard parts:
1. **Google Sheets-grade Spreadsheet Grid inside Notion Databases** (keyboard cell navigation, range copy/paste, typed columns, formula parser/evaluator, syncing seamlessly with Board/List/Calendar views).
2. **Windows System Audio + Mic Loopback Recording & Chunked Diarization Pipeline** (capturing Teams/Meet/LINE audio cleanly via WASAPI loopback + `ffmpeg` chunking + Gemini speaker diarization).
3. **Rich Block Editor + Workspace-wide BYOK AI Agent with Tool Calling** (slash commands, nested blocks, local full-text/semantic retrieval, safe preview-before-apply edits to pages and tables).

Size: **L** (ambitious full suite; strongly recommended to architect in `/replica-architect` as a phased vertical-slice build: **Phase 1 MVP** = Shell + Block Editor + Smart Spreadsheet Table + Meeting Recorder/Diarizer + BYOK AI Chat; **Phase 2** = Kanban/Calendar Views + Formulas + Custom Agents + Templates/Import-Export).
