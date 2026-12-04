# Local Notion+ v1.1.0 UX Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Local Notion+ `v1.1.0` UX Redesign: first-class Mounted Local Folders (native folder picker, expandable sidebar tree, inline editing for `.md/.txt/.csv/.xlsx/.pptx/.docx` + PDF preview), Graphify Project Relationship Explorer (search-to-focus 1–2 hop graph, type filters, grouped relationship drawer, click-to-trace path), and whole-app MUJI minimalist UI/UX consistency (zero emojis, pure zh-TW labels, decluttered DB toolbar + Relation picker, resizable sidebars).

**Architecture:** Extend backend with `routes_ux_v11.py` (native folder picker, structured Office/CSV/MD read & snapshot-guarded write, raw file streaming, and external open fallback) mounted on `create_app`. Build dedicated modular React components (`MountedFileView.tsx`, `GraphExplorerV2.tsx`) and polish existing views (`App.tsx`, `DatabaseView.tsx`, `DatabasePhase3Views.tsx`, `AiWorkspace.tsx`, `TemplatesHub.tsx`, `BlockEditor.tsx`) using existing MUJI CSS tokens (`--bg-editor`, `--bg-surface`, `--bg-elevated`, `--ink-primary`, `--accent`).

**Tech Stack:** FastAPI, Python 3.13 (`openpyxl`, `python-docx`, `python-pptx`, `tkinter` / PowerShell fallback), React 19, TypeScript, Vite 8, TipTap v3, `lucide-react`.

**Spec:** `docs/superpowers/specs/2026-12-04-ux-redesign-v1.1-design.md`

## Global Constraints
- All mounted folder read/write/raw endpoints MUST validate paths with `validate_mount_subpath` (block `..` traversal & sensitive OS dirs).
- `read_only` mounts MUST reject all write calls with HTTP `403` (`READ_ONLY_MOUNT`) and show a clear read-only lock badge in UI.
- Every inline write to a mounted file MUST create a `SafetyManager` pre-write snapshot before overwriting disk.
- Zero emojis in UI chrome; all icons use `lucide-react` fine strokes; all primary UI labels in Traditional Chinese (`zh-TW`).
- All new/updated UI surfaces MUST use defined theme tokens (`--bg-editor`, `--bg-surface`, `--bg-elevated`, `--border-subtle`, `--ink-primary`, `--accent`) for MUJI Light and Dark mode parity.

## Review Focus
1. **Path traversal on `/structured` and `/raw`**: `rel_path="../../Windows/win.ini"` must return `403` (pinned in Task 1 test).
2. **Read-only mount write attempt**: `PUT /api/mounts/{id}/structured` on a `read_only` mount must return `403` and leave disk untouched (pinned in Task 1 test).
3. **Corrupt / empty `.xlsx` or `.pptx` or `.docx` write-back**: Editing a `.pptx` slide text must preserve slide count & shape positions; editing `.xlsx` must preserve multiple sheets (pinned in Task 1 test).
4. **Graphify empty/isolated node focus**: Clicking a node with 0 edges must still display the side relationship drawer cleanly with an empty-state hint instead of crashing (pinned in Task 3).
5. **Sidebar resize persistence & clamping**: Dragging left/right sidebar borders must clamp within safe bounds (`180px–420px`) so the center canvas never collapses (pinned in Task 4).

---

### Task 1: Backend Mounted Folder Structured Read/Write, Raw Stream & Native Picker

**Files:**
- Create: `backend/local_notion/api/routes_ux_v11.py`
- Modify: `backend/local_notion/api/app.py` (register `ux_v11_router`)
- Test: `backend/tests/test_ux_v11.py`

**Interfaces:**
- Consumes: `MountManager.get_mount`, `MountManager.index_mount`, `validate_mount_subpath`, `SafetyManager.create_snapshot`, `WriteTokenRegistry`.
- Produces:
  - `POST /api/mounts/pick-folder` -> `{"path": str | null, "cancelled": bool}`
  - `GET /api/mounts/{mount_id}/structured?rel_path=...` -> `{"kind": "markdown"|"text"|"csv"|"xlsx"|"docx"|"pptx"|"pdf"|"image"|"unsupported", "read_only": bool, "name": str, "rel_path": str, "data": ...}`
  - `PUT /api/mounts/{mount_id}/structured` -> `{"saved": true, "snapshot_id": str | null, "rel_path": str}`
  - `GET /api/mounts/{mount_id}/raw?rel_path=...` -> `FileResponse`
  - `POST /api/mounts/{mount_id}/open-external` -> `{"opened": bool}`

- [ ] **Step 1: Write failing tests in `backend/tests/test_ux_v11.py`**
  - `test_mounted_structured_xlsx_pptx_docx_md_roundtrip`: create temp mounted folder with `.md`, `.csv`, `.xlsx` (2 sheets), `.docx`, `.pptx`, verify `GET /structured` and `PUT /structured` mutate content cleanly, preserve `.xlsx` sheets & `.pptx` slide count, and create pre-write snapshots.
  - `test_mounted_readonly_and_path_traversal_blocked`: verify `PUT /structured` returns `403` on `read_only` mount and `GET /structured?rel_path=../secret.txt` returns `403`.
  - `test_mounted_raw_stream_pdf`: verify `GET /raw` streams a `.pdf` with `application/pdf` media type.
- [ ] **Step 2: Run pytest to confirm failure**
  - Run: `$env:PYTHONPATH="backend"; .\.venv\Scripts\python.exe -m pytest backend/tests/test_ux_v11.py -q -p no:cacheprovider`
  - Expected: FAIL (routes not yet implemented).
- [ ] **Step 3: Implement `backend/local_notion/api/routes_ux_v11.py` and register in `app.py`**
  - Implement structured parsers & writers for `.md/.txt`, `.csv`, `.xlsx` (`openpyxl`), `.pptx` (`python-pptx` in-place text frame mutation preserving coordinates), `.docx` (`python-docx`), plus `FileResponse` raw streaming and Windows native folder picker.
- [ ] **Step 4: Run pytest to verify pass**
  - Run: `$env:PYTHONPATH="backend"; .\.venv\Scripts\python.exe -m pytest backend/tests/test_ux_v11.py -q -p no:cacheprovider`
  - Expected: 3 passed.
- [ ] **Step 5: Commit**
  - `git add backend/local_notion/api/routes_ux_v11.py backend/local_notion/api/app.py backend/tests/test_ux_v11.py`
  - `git commit -m "feat(v1.1): add mounted folder structured Office/MD inline read-write, raw stream, and native picker APIs"`

---

### Task 2: Frontend Mounted Folder Sidebar Tree, Native Picker Modal & Inline Editor (`MountedFileView.tsx`)

**Files:**
- Create: `frontend/src/components/MountedFileView.tsx`
- Modify: `frontend/src/App.tsx` (expandable mount tree in sidebar, Quick Mount modal with native picker, `/mount/:mountId` route)

**Interfaces:**
- Consumes: Task 1 `/api/mounts/pick-folder`, `/api/mounts/{id}/files`, `/api/mounts/{id}/structured`, `/api/mounts/{id}/raw`, `/api/mounts/{id}/open-external`.
- Produces: `<MountedFileView mountId={string} relPath={string} onNavigate={(route, label?) => void} />`.

- [ ] **Step 1: Build `frontend/src/components/MountedFileView.tsx`**
  - Render calm frameless MUJI header (breadcrumbs, `唯讀鎖定` / `原地可編輯` badge, `儲存變更` button with snapshot notice, `AI 摘要此檔` button, `本機開啟` fallback).
  - Support inline editing per `kind`:
    - `markdown` / `docx`: `BlockEditor` (or clean Markdown editor) with save back to disk.
    - `text`: clean monospace/prose editor.
    - `csv` / `xlsx`: sheet tabs + interactive spreadsheet cell grid with add row/col & save.
    - `pptx`: slide-by-slide clean cards with editable title/body text areas & tables.
    - `pdf` / `image`: inline `<iframe>` / `<img>` preview + one-click "轉存為可編輯筆記副本".
- [ ] **Step 2: Upgrade sidebar Mounted Folders in `frontend/src/App.tsx`**
  - Expandable directory tree under `掛載資料夾` (lazy-fetching `/api/mounts/{id}/files?rel_path=...` on folder click, Lucide file icons per extension, clicking a file opens `/mount/{id}?path={encoded}` in a tab).
  - Clicking `+` next to `掛載資料夾` opens a compact opaque modal with "瀏覽 Windows 資料夾" button calling `POST /api/mounts/pick-folder`, label input, and `read_only` / `read_write` toggle.
- [ ] **Step 3: Verify frontend TypeScript & Vite build**
  - Run: `cd frontend; npm.cmd run build`
  - Expected: `tsc -b && vite build` 0 errors.
- [ ] **Step 4: Commit**
  - `git add frontend/src/components/MountedFileView.tsx frontend/src/App.tsx`
  - `git commit -m "feat(v1.1): add expandable mounted folder tree, native picker modal, and inline Office/MD/PDF viewer-editor"`

---

### Task 3: Graphify "Project Relationship Explorer" Redesign (`GraphExplorerV2.tsx`)

**Files:**
- Create: `frontend/src/components/GraphExplorerV2.tsx`
- Modify: `frontend/src/App.tsx` (swap `GraphExplorerScreen` to `GraphExplorerV2`)

**Interfaces:**
- Consumes: `GET /api/graph`, `GET /api/graph/path?source=...&target=...`, `POST /api/graph/rebuild`.
- Produces: `<GraphExplorerV2 onNavigate={(route, label?) => void} />`.

- [ ] **Step 1: Build `frontend/src/components/GraphExplorerV2.tsx`**
  - Top bar: instant fuzzy search box (autocomplete dropdown across all nodes to pick Focus Center), depth toggle (`1 層直接關聯` / `2 層延伸關聯` / `全覽`), type filter pills (`筆記` / `資料表` / `會議` / `掛載檔`), `重建圖譜` button.
  - Visual hierarchy: distinct MUJI earthy colors & node badges per type (Page = warm ink, DB = slate blue, Meeting = crimson, Mounted File = moss green); radial/focused layout around the active Focus node so related project items are immediately readable with zero spiderweb clutter.
  - Right Relationship Drawer: clicking any node shows its type badge, `開啟檔案/頁面` button, `設為焦點中心` button, `追蹤到此節點的路徑` button (2-click path tracing with zero manual ID typing!), and grouped lists (`相關筆記` / `相關資料表` / `相關會議` / `相關掛載檔`).
- [ ] **Step 2: Wire `GraphExplorerV2` into `frontend/src/App.tsx`**
- [ ] **Step 3: Verify frontend build**
  - Run: `cd frontend; npm.cmd run build`
  - Expected: 0 errors.
- [ ] **Step 4: Commit**
  - `git add frontend/src/components/GraphExplorerV2.tsx frontend/src/App.tsx`
  - `git commit -m "feat(v1.1): redesign Graphify into Project Relationship Explorer with focus mode, grouped drawer, and 2-click path tracing"`

---

### Task 4: Whole-App MUJI Minimalist UX Pass & Resizable Sidebars

**Files:**
- Modify: `frontend/src/components/DatabaseView.tsx` (pure zh-TW view labels without `(table)` suffix, decluttered `⋯ 檢視與匯出` dropdown, clickable `Relation` row picker dropdown)
- Modify: `frontend/src/components/DatabasePhase3Views.tsx` (remove remaining `📋` emoji, replace with Lucide icons)
- Modify: `frontend/src/components/TemplatesHub.tsx` (frameless MUJI layout & underlined tabs)
- Modify: `frontend/src/components/AiWorkspace.tsx` (zh-TW labels, frameless MUJI layout for AI Chat, Settings, Trash)
- Modify: `frontend/src/App.tsx` (clean zh-TW Home screen, draggable left/right sidebar width resizers with `localStorage` persistence clamped to `180px–420px`)

- [ ] **Step 1: Declutter `DatabaseView.tsx` & add clickable Relation row picker**
  - Remove `(table)` / `(board)` suffixes from view tabs; group `凍結首欄`, `條件格式`, `Excel`, `CSV` into a clean `⋯ 更多` popover menu.
  - Clicking a `relation` cell fetches `/api/databases/{target_db_id}/relation-options` and opens a clean checkbox picker popover.
- [ ] **Step 2: Unify MUJI minimalist aesthetic & zh-TW copy across `DatabasePhase3Views.tsx`, `TemplatesHub.tsx`, `AiWorkspace.tsx`, and `App.tsx`**
  - Remove remaining emojis; replace mixed English headings (`Quick Switcher`, `Vault & Mounts`, `Trace Drawer`) with consistent Traditional Chinese; add draggable left & right sidebar resize handles in `App.tsx`.
- [ ] **Step 3: Run full Vitest + `tsc -b && vite build`**
  - Run: `cd frontend; npm.cmd test; if ($LASTEXITCODE -eq 0) { npm.cmd run build }`
  - Expected: all Vitest tests pass, 0 build errors.
- [ ] **Step 4: Commit**
  - `git add frontend/src/App.tsx frontend/src/components/`
  - `git commit -m "style(v1.1): unify whole-app MUJI minimalist UX, zh-TW labels, DB Relation picker, and resizable sidebars"`

---

### Task 5: Full Verification, Live Dual-Mode QA, Docs & Graphify Update

**Files:**
- Modify: `CHANGELOG.md`, `docs/PROGRESS.md`

- [ ] **Step 1: Run full backend pytest suite (`backend/tests/`)**
  - Run: `$env:PYTHONPATH="backend"; .\.venv\Scripts\python.exe -m pytest backend -q -p no:cacheprovider`
  - Expected: all tests pass.
- [ ] **Step 2: Restart preview server & run live browser QA (Light + MUJI Dark)**
  - Verify Mounted Folder tree + inline editing, Graphify Relationship Explorer focus & drawer, and whole-app MUJI visual consistency.
- [ ] **Step 3: Update `CHANGELOG.md`, `docs/PROGRESS.md`, run `graphify update .`, commit & push `v1.1.0`**
