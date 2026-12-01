# UI/UX Design System & Screen Specifications (`Local Notion+`)

**Role**: 3. UI/UX Designer  
**Target Platform**: Windows Local Web App (`http://127.0.0.1:8765`, responsive to mobile viewports)  
**Status**: Locked Phase 1 Design Specification (`S01`–`S11`)

---

## 1. Design Direction & Design Tokens

Local Notion+ adopts a **Warm Local-First Paper & Ink** aesthetic: tactile parchment surfaces, crisp editorial typography (with Traditional Chinese + Latin clarity), calm hairline dividers, high-density Sheets-grade tabular clarity, and unmistakable status indicators for local autonomy (`L1`/`L2`/`L3`) and live audio capture.

### 1.1 Color Tokens (`index.css` CSS Variables)
```css
:root {
  /* Surfaces */
  --bg-canvas: #FBF9F5;       /* Warm paper main viewport */
  --bg-surface: #FFFFFF;      /* Cards, grid cells, modals, drawers */
  --bg-sidebar: #F3EFE6;      /* Soft parchment left rail */
  --bg-hover: #EAE4D7;        /* Subtle warm hover */
  --bg-selected: #E6EEF9;     /* Active nav, selected cell range */

  /* Ink */
  --ink-primary: #1F1D1A;     /* Deep charcoal ink */
  --ink-secondary: #5C564E;   /* Muted umber metadata */
  --ink-muted: #8C857B;       /* Placeholders & captions */

  /* Borders */
  --border-hairline: #E5DFD3; /* Structural gridlines & dividers */
  --border-strong: #CBC3B4;   /* Focused inputs & active borders */

  /* Brand & Interactive Accents */
  --accent-primary: #2F6FED;  /* Interactive focus, links, active tabs */
  --accent-warm: #C85A32;     /* Recording indicator, brand mark */

  /* Semantic States */
  --success: #1F7A4D;
  --success-bg: #E7F4ED;
  --warning: #B4690E;
  --warning-bg: #FDF3E1;
  --danger: #C93B3B;
  --danger-bg: #FBEAEA;
  --info: #2563EB;
  --info-bg: #EFF6FF;
}
```

### 1.2 Typography & Type Scale
- **Font Families**:
  - `--font-sans`: `"Inter", "Noto Sans TC", "Microsoft JhengHei UI", system-ui, sans-serif`
  - `--font-serif`: `"Newsreader", "Noto Serif TC", Georgia, serif`
  - `--font-mono`: `"JetBrains Mono", "Cascadia Mono", Consolas, monospace`
- **Scale**:
  - `xs`: `12px` / `1.4` line-height (badges, cell metadata, timestamps)
  - `sm`: `13px` / `1.45` (sidebar items, table cells, toolbar buttons)
  - `base`: `15px` / `1.6` (body paragraphs, chat messages)
  - `lg`: `18px` / `1.45` (section headings, drawer titles)
  - `xl`: `24px` / `1.3` (H2/H1 subheaders, dashboard headings)
  - `2xl`: `32px` / `1.2` (Page H1 title)

### 1.3 Spacing, Layout Grid & Z-Index
- **Spacing Base Unit**: `4px` scale (`4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`).
- **Desktop Shell (`>= 1024px`)**:
  - Left `SidebarNav`: `260px` collapsible (`Ctrl+\`).
  - Main viewport: fluid width containing sticky `TopBar`/`Breadcrumbs` + `720px` centered reading canvas (or `100%` when `full_width = true` or in `S03` Spreadsheet Grid / `S11` Graph Explorer).
  - Optional right contextual drawer (`380px`): `TraceDrawer`, `SnapshotDiffViewer`, `RowDetailDrawer`, `NodeDetailSidebar`.
- **Narrow / Mobile (`< 768px`)**:
  - `SidebarNav` collapses into a slide-over drawer.
  - `RowDetailDrawer` and contextual drawers expand to `100vw` full-screen panels.
  - Toolbar actions collapse into overflow menus with `>= 40px` touch targets.
- **Z-Index Layers**:
  - Base canvas: `0`
  - Sticky headers / frozen table header: `10`
  - Floating inline/slash toolbars: `20`
  - Right drawers & slide-over mobile sidebar: `30`
  - Modals (`Ctrl+K CommandModal`, confirmations): `40`
  - Toasts & Undo banners: `50`

---

## 2. Application Shell & Global Controls

### 2.1 `SidebarNav`
- **Top Bar**: Workspace badge (`Local Notion+`), `Ctrl+K` quick-search trigger button, and `+ New Page` quick action button.
- **Primary Navigation**:
  - `Home` (`S01`, `/`)
  - `AI Assistant` (`S05`, `/ai`)
  - `Knowledge Graph` (`S11`, `/graph`)
  - `Trash & History` (`S10`, `/trash`)
  - `Settings` (`S09`, `/settings`)
  - Roadmap Stubs: `Custom Agents` (`S06`, `/ai/agents` — `Phase 4` badge), `Templates` (`S08`, `/templates` — `Phase 2` badge)
- **Workspace Sections**:
  - `Favorites` (starred pages)
  - `Recent` (last 5 visited items)
  - `Pages` (infinite nested drag-and-drop tree with expand/collapse chevrons and inline `+` subpage button)
  - `Databases` (Smart Tables list)
  - `Meetings` (Meeting Studio records)
  - `Mounted Folders` (zero-copy external local folders showing `R/W` or `R/O` lock pill + expandable directory tree)

### 2.2 `CommandModal` (`S07`, `Ctrl+K`)
- Centered modal (`max-width: 640px`) with instant search input, type filter chips (`All`, `Pages`, `Tables`, `Meetings`, `Mounted Docs`), GraphRAG toggle, keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), and quick-command footer (`New Page`, `New Smart Table`, `Start Recording`, `Ask AI...`).

### 2.3 Right Contextual Drawers (`380px` desktop / `100vw` mobile)
- `RowDetailDrawer` (`side_drawer` | `center_modal` | `full_page`) embedding `BlockEditor` for `databases/<id>/rows/<row_id>.md`.
- `TraceDrawer` showing OpenJarvis execution steps, engine badge, tool calls, and **1-click Undo** buttons.
- `SnapshotDiffViewer` showing unified/side-by-side diffs and 1-click restore.
- `NodeDetailSidebar` on `S11` Graph Explorer.

---

## 3. Screen-by-Screen & Component Specifications (`S01`–`S11`)

### `S01` — Home / Command Dashboard (`/`)
- **Purpose**: Daily local landing hub and immediate capture launcher.
- **Key Components**: `QuickCaptureBar` (`+ New Page`, `+ New Smart Table`, `Start Recording`, `Ask AI`), `AIQuickPrompt` (submits directly into `S05`), `RecentPagesGrid`, `TodayTasksList` (aggregated unchecked `to_do` blocks & active DB tasks), `VaultHealthBadge`.
- **UI States**:
  - `empty`: First-run onboarding cards guiding user to create a page, attach a folder, or run a sample meeting.
  - `loading`: Skeleton cards for recent pages & tasks.
  - `filled`: Recent pages, active tasks, and vault stats populated.
  - `error`: Recoverable banner with `Retry` & `Rebuild FTS5 Index` trigger.
  - `mobile`: Single-column stacked quick actions and cards.

### `S02` — Page & Block Editor (`/page/:id`)
- **Purpose**: Rich Notion-style `.md`+YAML document editor.
- **Key Components**:
  - `Breadcrumbs` + top-right actions (Favorite star, Snapshot history drawer button, Lock toggle, Export/Delete menu).
  - `PageHeader`: Cover banner (local image or warm gradient), Emoji/icon picker, Title input (wraps cleanly across multiple lines for 60+ char titles), Font switcher (`Sans`/`Serif`/`Mono`), `small_text` toggle, `full_width` toggle, `locked` banner, live word count.
  - `BlockEditor`: Supports all **16 Phase 1 block types** (`paragraph`, `heading_1`–`3`, `toggle_heading_1`–`3`, `bulleted_list`, `numbered_list`, `to_do`, `toggle`, `quote`, `callout`, `divider`, `code`, `mermaid` with diagram/code/split live preview, `image`, `file` incl. PDF preview, `audio`, `video`) and **11 inline marks/mentions** (`bold`, `italic`, `underline`, `strikethrough`, `code`, `color`, `bg_color`, `link`, `@page`, `@date`, `emoji`).
  - `SlashCommandMenu` (`/`): Grouped searchable command palette for all 16 block types + AI inline actions.
  - `InlineAIToolbar`: Selection-triggered floating bar (`Rewrite`, `Summarize`, `Translate`, `Polish`, `Expand`, `Generate Mermaid/Code/Table`).
- **UI States**: `empty`, `loading`, `filled`, `error`, `long-title (60+ chars wrapping without overflow)`, `mobile`.

### `S03` — Smart Table / Database View (`/db/:id`)
- **Purpose**: Google Sheets-grade spreadsheet grid + Notion multi-view database.
- **Key Components**:
  - `ViewTabs`: Switch between `Table`, `Board`, `List` views + `+ Add View`.
  - `FilterSortBar`: Compound `AND`/`OR` filter group builder, multi-column sort, group-by selector, hidden columns toggle, `RowDetailMode` switcher (`side_drawer` | `center_modal` | `full_page`).
  - `SpreadsheetGrid`: Keyboard-navigable cells, `Shift+Arrow` range selection, typed editors for all **11 Phase 1 property types** (`text`, `number`, `select`, `multi_select`, `status`, `date`, `checkbox`, `url`, `email`, `phone`, `files`), bidirectional Excel/Google Sheets TSV/CSV copy-paste (`Ctrl+C`/`Ctrl+V`) auto-expanding rows.
  - `KanbanBoard`: Drag-and-drop cards across `status` / `select` columns.
  - `ListView`: Compact document/task list rows with quick property pills.
  - `RowDetailDrawer`: Opens `rows/<row_id>.md` in full `BlockEditor` + property inspector.
  - `ExportMenu`: Download `data.csv`.
- **UI States**: `empty`, `loading`, `filled`, `filtered-empty` (with "Clear filters" CTA), `error`, `mobile`.

### `S04` — Meeting Recorder & Transcript Studio (`/meetings/:id`)
- **Purpose**: Record system audio + mic or upload audio, diarize with glossaries, rename speakers, and push action items to DB.
- **Key Components**:
  - `AudioRecorderBar`: Mode selector (`WASAPI Loopback + Mic`, `Mic Only`, `Loopback Only`), live RMS meter fed by `WS /ws/audio`, elapsed timer, Start/Stop controls.
  - `FileDropzone`: Drag/drop `.wav`, `.mp3`, `.m4a`, `.ogg` with `ffmpeg` normalization progress.
  - `WaveformPlayer`: HTML5 audio player streaming `GET /api/meetings/{id}/audio` with Range seeking (`audio.wav` marked read-only badge).
  - `SpeakerRosterPicker` & `GlossarySwitcher`: Select active Team Glossary before/during transcription.
  - `DiarizedTranscriptList`: Timestamped speaker-colored utterances; `BatchRenameModal` (1-click replace `Speaker A` -> real name across `meta.json` + `transcript.md`).
  - `SummaryPanel` & `ActionItemsExtractor`: Editable action item checkboxes + target Database selector + `"Send Action Items to Table"` button.
- **UI States**: `idle/empty`, `recording`, `transcribing` (live progress bar), `filled`, `audio-error` (device missing / `ffmpeg` error), `no-api-key` (links to `S09`), `mobile`.

### `S05` — AI Agent Workspace & Chat (`/ai`)
- **Purpose**: OpenJarvis local-first AI Chief of Staff with Graphify GraphRAG and Trace 1-click Undo.
- **Key Components**:
  - Header bar: `EngineRouteBadge` (`Local Ollama` | `BYOK Cloud` | `Mock Fixture`), `AutonomyBadge` (`L1 Read-Only` | `L2 Preview` | `L3 Full Auto`), `GraphRAG` toggle.
  - `ContextPicker`: `@page`, `@db`, `@meeting`, `@mount` chips attached to prompt.
  - `ChatThread`: Markdown + code/Mermaid messages with clickable `CitationChips`.
  - `ToolActionPreview`: L2 pending approval card showing proposed diff + `Approve` / `Deny` buttons.
  - `TraceDrawer`: Lists OpenJarvis `Trace` steps, engine used, latency, and **1-click Undo** button per `ActionAuditLog`.
- **UI States**: `empty`, `streaming/loading`, `filled`, `fallback-notice` (local -> cloud fallback indicator), `no-engine-ready` (banner linking to `S09`), `error`, `mobile`.

### `S06` — Custom Agents (`/ai/agents`) & `S08` — Templates Hub (`/templates`) [Phase 2/4 Stubs]
- **Purpose**: Transparent roadmap placeholders so sidebar links never 404.
- **Behavior**: Render a warm card summarizing the upcoming Phase 2 (`S08` Templates & Import/Export Hub) or Phase 4 (`S06` Custom Agents & Cron Triggers) capabilities, with direct navigation buttons back to `S05`, `S09`, and `S01`, and zero broken or non-functional form controls.

### `S07` — Global Search & Quick Switcher (`Ctrl+K`)
- **Purpose**: Instant FTS5 + Graphify lookup across pages, DB rows, meetings, and mounted docs.
- **UI States**: `empty` (recent items + quick commands), `searching`, `results` (highlighted FTS5 snippets + type badges), `no-results`, `mobile`.

### `S09` — Settings, Vault, API Keys & Glossaries (`/settings`)
- **Tabs**:
  1. `Vault & Mounts`: Active `vault_path`, `Rebuild FTS5 Index` button, `MountedFoldersManager` (attach local path, toggle `read_write` / `read_only`, toggle watch & Graphify inclusion, detach without deleting disk files).
  2. `AI & Autonomy`: `AutonomyLevelSelector` (`L1` / `L2` / `L3`), Ollama host & model config, `ApiKeyForm` (masked inputs for Gemini/OpenAI/Anthropic stored in encrypted `secrets.enc` + `Test Key` button).
  3. `Audio & Glossaries`: `AudioDeviceSelector` (input & WASAPI loopback device pickers), `GlossaryManager` (CRUD glossaries, members, domain terms + `Set Active`).
- **UI States**: `default`, `testing-key`, `syncing-folder`, `saved`, `invalid-key`, `mobile`.

### `S10` — Trash & Version History (`/trash` + Page Snapshot Drawer)
- **Key Components**: `TrashList` (filter by item type, `Restore` button, `Permanent Delete` with explicit confirmation modal), `SnapshotDiffViewer` (inspect pre-write `PageSnapshot` unified diff + 1-click `Restore Version`).
- **UI States**: `empty`, `filled`, `restoring`, `mobile`.

### `S11` — Knowledge Graph Explorer (Graphify) (`/graph`)
- **Key Components**: Interactive `GraphCanvas` (Pan/Zoom SVG/Canvas force-directed layout colored by community), `CommunityFilterBar`, `GodNodesPanel`, `PathFinderSearch` (source -> target shortest path highlight), `NodeDetailSidebar` (node metadata, neighbor links, `"Open Source"` deep-link), `RebuildGraphButton`.
- **UI States**: `empty`, `building`, `filled`, `filtered-empty`, `mobile`.

---

## 4. Complete Keyboard Interaction Maps

### 4.1 Global Shortcuts
| Shortcut | Action |
|---|---|
| `Ctrl+K` (or `Cmd+K`) | Toggle `CommandModal` (`S07`) |
| `Ctrl+\` | Collapse / expand `SidebarNav` |
| `Escape` | Close topmost modal, slash menu, popover, or right drawer |

### 4.2 Block Editor (`S02`)
| Input / Shortcut | Action |
|---|---|
| `/` | Open `SlashCommandMenu` at cursor |
| `Enter` | Split block / create next block (exits empty list item to paragraph) |
| `Backspace` at block start | Merge with previous block or convert heading/list back to paragraph |
| `Tab` / `Shift+Tab` | Indent / outdent nested list or to-do block |
| `Ctrl+B` / `Ctrl+I` / `Ctrl+U` / `Ctrl+E` | Toggle Bold / Italic / Underline / Inline Code |
| `# ` / `## ` / `### ` | Convert block to `heading_1` / `heading_2` / `heading_3` |
| `- ` / `1. ` / `[] ` / `> ` / `---` / ```` ``` ```` | Live convert to `bulleted_list` / `numbered_list` / `to_do` / `quote` / `divider` / `code` |

### 4.3 Spreadsheet Grid (`S03`)
| Input / Shortcut | Action |
|---|---|
| `ArrowUp` / `ArrowDown` / `ArrowLeft` / `ArrowRight` | Move active cell focus |
| `Shift+Arrow` | Extend multi-cell rectangular selection range |
| `Tab` / `Shift+Tab` | Move to next / previous cell (wraps at row edges) |
| `Enter` | Enter cell edit mode, or commit active edit and move down 1 row |
| `F2` | Enter edit mode preserving existing cell value |
| Any printable character | Enter edit mode overwriting cell value |
| `Escape` | Cancel active cell edit and restore prior cell value |
| `Delete` / `Backspace` | Clear all cells in current selection (with pre-write snapshot) |
| `Ctrl+C` | Copy selected range to clipboard as TSV |
| `Ctrl+V` | Paste Excel / Google Sheets TSV or CSV starting at active cell, auto-expanding rows |
