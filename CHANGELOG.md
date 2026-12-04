# Changelog

## v1.2.0 (2026-12-04) — 全站無印極簡最終統一與 Windows 一鍵啟動封裝
- **全站 11 畫面無框簡約統一**：將 `/templates`（範本與匯入匯出）、`/ai`（AI 助手）、`/settings`（設定，補齊原生瀏覽資料夾按鈕）、`/trash`（垃圾桶與版本歷史）全數重塑為 `max-width: 780px` 無框留白結構、底線分頁與 100% 繁體中文介面。
- **掛載檔案頁首窄版精修**：修正 `MountedFileView` 在雙側欄開啟時的麵包屑與徽章不正常折行。
- **Windows 一鍵啟動器**：新增 `Launch-Local-Notion.bat`（正式本機 AI 模式）與 `Launch-Demo-MockAI.bat`（離線體驗模式），雙擊即背景啟動本機引擎並自動開啟瀏覽器。

## v1.1.0 (2026-12-04) — UX 全面重設計（方案 A）：掛載資料夾原地編輯、Graphify 專案關聯探索器與全站無印統一
- **掛載資料夾一等公民工作流（`/mount/:mountId`）**：
  - 新增 Windows 原生資料夾選擇器（`POST /api/mounts/pick-folder`）與左側欄真實可展開目錄樹（`MountSidebarTree.tsx`）。
  - 新增 `GET/PUT /api/mounts/{id}/structured` 與 `MountedFileView.tsx`，免切外部軟體即可於畫布內**原地編輯** `.md / .txt / .csv / .xlsx`（多工作表保留樣式）、`.pptx`（原地改文字保留母片座標）、`.docx`（段落標題與表格），寫回前強制建立 `SafetyManager` 安全快照並嚴格防護 `read_only` 與路徑穿越；PDF 與圖片支援原生內嵌預覽與一鍵 AI 摘要。
- **Graphify「專案關聯探索器」大改版（`GraphExplorerV2.tsx`）**：
  - 取代原本混亂的全局蜘蛛網，改為「搜尋聚焦＋1 層／2 層／全覽」同心圓分類佈局，依類型（筆記／資料表／會議／掛載檔）以無印大地色與向量圖示區分。
  - 新增右側「分組關聯探索抽屜」與「點擊兩節點追蹤最短路徑」（零手打節點 ID）。
- **全站 MUJI 無印極簡視覺統一**：
  - 移除殘留 Emoji 與資料庫重複英文括號（`Table (table)` → `表格`），將次要按鈕（凍結首欄、條件格式、Excel/CSV 匯出）收納至 `⋯` 選單。
  - 資料庫 `Relation` 欄位升級為點擊式核取方塊下拉清單；左右側欄支援拖曳調整寬度並記憶於 `localStorage`。

## v1.0.0 (2026-12-04) — Phase 4 全數完工（5/5）與全產品 64/64 功能里程碑達成
- **自訂 AI Agents 建構器 `/ai/agents`（`L55`）**：支援自訂系統提示詞、自主等級（`L1`/`L2`/`L3`）、7 大 OpenJarvis 工具權限群組、掛載本機資料夾授權範圍，與一鍵「立即執行」即時檢視輸出與延遲。
- **排程 Cron 與背景資料夾監控觸發器（`L56`）**：內建 60 秒背景排程器（支援 5 欄 Cron 表達式與常用預設）及資料夾監控觸發模式，並提供 `POST /api/agents/triggers/tick` 立即批次測試。
- **本機 AI 延遲與成本監控儀表板（`L57`）**：`GET /api/ai/telemetry` 彙整 `TraceStore` 與自訂代理人執行紀錄，呈現總執行次數、成功率、平均／P95 延遲、本機免費運算比例、預估雲端費用（`NT$`）與引擎延遲長條圖。
- **本機 Whisper 100% 離線轉錄備援（`L48`）**：支援自動偵測 `faster-whisper` / `openai-whisper` / `whisper-cli` 與無網路離線備援模式，會議工作坊可一鍵切換「預設引擎 / 本機離線 Whisper」。
- **全域桌面快速擷取（`L65`）**：應用程式內隨時按 `Alt+Q` 或點擊左側 `⚡` 閃電鈕快速寫入「Quick Capture Inbox」筆記或任意資料庫，並提供一鍵下載 Windows AutoHotkey v2 全域桌面快捷鍵腳本（`Ctrl+Alt+Space`）。

## v0.4.1 (2026-12-04) — Phase 3 品質管理檢測（Light / Dark 雙模式）與全部 P1/P2 修復
- **實機互動 QA 檢測（0 P0 錯誤、0 Console/Network 錯誤）**，並完成全部 3 項 P1 與 5 項 P2 修復：
  - **P1 修復 — 列範本彈窗不透明卡片底色**：修正 `--bg-canvas` / `--bg-subtle` 變數名稱為 `--bg-elevated` / `--bg-surface`，搭配固定遮罩與邊框陰影，雙模式皆無底層穿透。
  - **P1 修復 — 凍結首欄選取格與統計列穿透**：為 `.ln-db-sticky-col.active-cell` / `.in-range` 提供不透明實色底並提高 `z-index`，橫向捲動不再穿透重疊。
  - **P1 修復 — 子項目緊貼母列下方排序**：表格渲染時自動將子項目（`parent_row_id`）排在對應母列正下方，折疊/展開更直覺。
  - **P2 細節精修**：長條/折線圖 X 軸標籤放寬至 16 字避免 `In Progress` 截斷；甘特圖左側任務標題加上 `minWidth: 0` 正確顯示省略號；`筆記` 欄 `展開`＋`+子項` 單行不折行；深色模式折疊箭頭提升對比；會議逐字稿點擊時間戳即時亮起選取高亮。

## v0.4.0 (2026-12-04) — Phase 3 全數完工（10/10）：進階資料庫引擎與會議追蹤同步
- **資料庫系統與關聯能力（`L30`, `L31`, `L32`, `L35`）**：
  - 新增系統欄位（`created_time`、`last_edited_time`）與可自訂前綴之自動流水號（`auto_id`，如 `ENG-001`）。
  - 新增跨資料庫 `relation`（關聯列標題即時解析）與 `rollup`（`count` / `sum` / `avg` / `min` / `max` / `done_pct` / `values` 動態彙總）。
  - 新增 `ai_autofill` 欄位與 `POST /api/databases/{db_id}/ai-autofill`（支援自動摘要、自動分類、英譯、關鍵詞萃取，單格或整欄一鍵生成）。
  - 新增子項目階層（`parent_row_id` 折疊／展開與 `+子項` 快速建立）與資料庫列範本（`Row Templates`，預填欄位與列筆記區塊）。
- **資料庫三大進階視圖與自動化（`L36`, `L37`, `L38`, `L39`）**：
  - **Timeline / Gantt 甘特圖視圖**：支援時間軸視窗切換、今日基準線、一鍵提前/順延改期，以及 `depends_on` 前置任務依賴箭頭與設定器。
  - **Chart 圖表視圖**：零外掛 Tufte 風格 MUJI SVG 長條圖、折線圖、圓餅圖，支援自選分組欄位與計數／加總／平均統計。
  - **Form 快速填報表單視圖**：自動由可編輯欄位生成表單，支援套用列範本與附帶列筆記送出。
  - **資料庫自動化規則引擎**：支援欄位變更（`property_changed`）與新增列（`row_created`）觸發設定欄位（含 `{{today}}`）、追加列筆記、執行 AI Autofill，並保留最近 50 筆執行紀錄。
- **會議工作坊進階功能（`L46`, `L47`）**：
  - **一鍵匯出「前次例會提醒及追蹤事項」**：`GET /api/meetings/{id}/export/followup` 支援 Markdown（`.md`）、Word（`.docx`）與 16:9 MUJI 樣式簡報（`.pptx`）。
  - **音檔與逐字稿時間軸雙向同步**：點擊逐字稿時間戳即時跳轉播放，播放期間自動高亮目前段落並支援自動跟隨捲動。

## v0.3.1 (2026-12-03) — 全站 11 畫面 QA 品質檢測與 P1/P2 細節修復
- **自動化全量驗證通過**：後端＋E2E Pytest `85/85 passed`（0 failed）、前端 Vitest `9/9 passed`、`tsc -b && vite build` 0 errors。
- **全站 11 畫面＋MUJI Dark 深色模式實測（0 P0 錯誤）**，並完成全部 5 項 P1 與 P2 修復：
  - 浮動選字工具列改為純 TextSelection 觸發、左側不裁切、層級低於抽屜避免穿透。
  - 資料庫凍結首欄改為精準 `96px` 對齊避免與 `ID` 欄重疊；看板左緣不裁切；行事曆按鈕不折行＋橫向捲動保護事件閱讀寬度。
  - 會議筆記摘要區正式解析渲染 Markdown 標題與項目符號清單，講者與狀態膠囊不折行。
  - 切換頁面時自動捲回畫布頂端。

## v0.3.0 (2026-12-03) — Phase 2 全數完工（17/17）＋ 雙軌表格與全文字區塊精修
- **軌一｜筆記內嵌一般表格（Simple Table Block）**：後端 `markdown.py` 支援標準 GFM Markdown 表格雙向落盤與 FTS5 全文搜尋；前端 TipTap v3 支援 `/table`、Excel/Google Sheets 貼上自動轉表、專屬工具列（增刪欄列、表頭切換、合併/拆分、對齊、MUJI 儲存格底色、一鍵複製為 TSV）。
- **軌二｜資料庫表格超越 Notion 升級（`L28`, `L29`, `L33`, `L34`）**：新增 Google Sheets 語法公式引擎（`=SUM` / `=AVERAGE` / `=COUNTIF` / `=IF` / 四則運算）、`fx` 公式列、凍結表頭與首欄、拖曳欄寬、拖曳填滿柄、條件格式、底部統計列、不裁切彩色下拉標籤、**行事曆視圖（支援拖曳改期）**、**卡片畫廊視圖**，以及**筆記內嵌資料庫（Linked View）**。
- **編輯器進階區塊全數到位（`L14–L20`）**：新增 LaTeX / KaTeX 數學公式、自動目錄（TOC）、跨頁同步區塊（Synced Block）、動作按鈕（Action Button）、網頁書籤（自動抓標題/摘要）、通用網頁嵌入（YouTube/Figma/Docs iframe）、2–5 欄多欄並排排版；並完成 Notion 快捷鍵對齊（`> ` / `> ## ` 折疊標題、`| ` 引言）、`lowlight` 程式碼自動語言偵測與語法高亮、官方 Mermaid MUJI 圓角簡約風格與注音 IME 修正。
- **無邊框 MUJI 會議筆記工作坊**：重構 `MeetingStudio.tsx` 為筆記流式介面（情境式單一焦點錄音列、一鍵 AI 轉錄與摘要、`重點摘要與待辦 / 完整逐字稿` 分頁、點擊講者原地批次改名）。
- **範本庫與匯入匯出中心 `/templates`（`L58–L60`, `L62`）**：4 套精選範本一鍵套用、匯入 Notion ZIP/MD/CSV 與 Excel `.xlsx`、匯出 Markdown / Word `.docx` / Excel `.xlsx` / PDF / PPTX，以及整包工作區 ZIP 備份與安全還原。

## v0.2.1 (2026-12-03) — Obsidian 四區工作區、MUJI 無印配色與 Notion 級 TipTap 編輯器升級
- **Obsidian 四區桌面介面（`943b500`）**：導入 `lucide-react` 精細圖示、44px 左側 Icon Ribbon、可收折檔案總管、多頁籤 Tab Bar、右側常駐檢視器（大綱 / 雙向連結 / OpenJarvis）、互動式力導向縮放拖曳知識圖譜，與 26px 底部狀態列。
- **MUJI 無印風格配色（`6c3ea7f`）**：預設為溫潤「無印生成（MUJI Light，`#FAF8F4` 紙色＋`#7F0019` 臙脂紅強調＋大地色系）」並支援「深墨木（MUJI Dark）」一鍵切換與 `localStorage` 記憶。
- **Notion 級 TipTap 富文本編輯器（`ebaacfe`）**：導入 TipTap v3（`@tiptap/react`、`StarterKit`、`TaskList/TaskItem`、`Highlight`、`Placeholder`）與無損雙向轉換器（`tiptapCodec.ts`），支援單畫布跨行選字、即時 Markdown 快捷語法（`# ` / `- ` / `1. ` / `[] ` / `> ` / `` ``` `` / `---`）、選字浮動格式＋AI 工具列、Notion `/` 指令選單、左側邊距懸停拖曳排序、550ms 平滑自動存檔與主介面繁體中文化。
- **Git 衛生清理**：將本機測試工作區 `LocalNotionVault/` 加入 `.gitignore` 並移出版本追蹤。

## v0.2.0 (2026-12-01) — Phase 1 MVP 正式完成
- **M2 地端儲存與雙向同步**：完成 20 種區塊與 11 種行內樣式 `.md` 雙向編解碼、原子寫入＋`WriteTokenRegistry` 回聲抑制、SQLite WAL + FTS5 全文檢索、外部本機資料夾零複製掛載（路徑越界防護、唯讀強制與 7 種文件文字抽取）、`.trash/` 軟刪除與 `PageSnapshot` 差異檢視還原。
- **M3 區塊編輯器與混合試算表（`S01–S03`, `S07`）**：完成 Warm Paper & Ink React 前端、`/` 斜線指令、Mermaid 分割即時預覽、Google Sheets 鍵盤格選與 TSV/CSV 雙向貼上、Table / Board / List 多視圖、複合篩選與 `Ctrl+K` 全域搜尋。
- **M4 會議工作坊與團隊詞庫（`S04`）**：完成 WASAPI Loopback／麥克風錄音與音檔上傳、`ffmpeg` 16kHz 單聲道正規化＋`audio.wav` 唯讀鎖定、HTTP `Range` 串流、團隊詞庫套用、批次替換講者與待辦一鍵推入表格。
- **M5 官方 OpenJarvis 1.0.4 與 Graphify 0.9.124 整合（`S05`, `S09–S11`）**：整合 `TraceStore`、`ApprovalStore`、7 大工具權限群組、`L1/L2/L3` 自主模式＋一鍵 Undo、每工作區獨立 Fernet 加密 BYOK 金鑰（`secrets.enc`），以及 Graphify 知識圖譜重建、最短路徑與 GraphRAG 搜尋增強。

## v0.1.3 (2026-12-01)
- 驗證並確定 **路線 A**：於 `.venv` 成功安裝 GitHub 官方 **`openjarvis 1.0.4`**（Windows + Python 3.13 零編譯通過，`jarvis` CLI 與 `serve` / `agents` / `operators` / `vault` / `memory` / `telemetry` / MCP 橋接全數可用）。
- 更新 `docs/openjarvis-and-local-vault.md` 與 `README.md` 鎖定官方 OpenJarvis 整合路線。

## v0.1.2 (2026-12-01)
- 新增 [docs/openjarvis-and-local-vault.md](docs/openjarvis-and-local-vault.md)，明確定義：
  - **OpenJarvis 全能個人助理權限矩陣**（7 大工具權限群組＋三段式自主模式 `L1/L2/L3 Full Auto`，搭配自動快照、軟刪除與 Trace 一鍵 Undo 安全兜底）。
  - **100% Local Folder-First 雙向串接架構**（主 Vault 以 `.md` / `.csv` 落盤、SQLite 僅作高速索引，並支援直接掛載既有 Windows 本機資料夾雙向同步與 Graphify 索引）。
- 同步更新 `docs/feature-decomposition.md`、`replica/recon.md`（新增 `MountedFolder` 與 `ActionAuditLog` 實體）、`replica/features.csv`（擴充至 68 項）與 `README.md`。

## v0.1.1 (2026-12-01)
- 導入 **Graphify（`graphifyy`）** 至開發流程與產品架構：
  - 開發端：於 `.venv` 安裝 `graphifyy` 並建立專案知識圖譜，輔助 AI 追蹤架構與模組相依。
  - 產品端：更新 `docs/feature-decomposition.md`、`replica/recon.md`（新增畫面 `S11` 與 `KnowledgeGraph` 實體）與 `replica/features.csv`，將全工作區 AI 檢索升級為 **Graphify GraphRAG**，並將互動知識圖譜視圖提升為 `Should`（Phase 2）。

## v0.1.0 (2026-12-01)
- 初始化獨立專案資料夾 `local-notion` 與 Git 版本控制。
- 完成 `/replica-recon` 拆解藍圖（`replica/recon.md`）、65 項細部功能矩陣（`replica/features.csv`）與完整功能分析拆解報告（`docs/feature-decomposition.md`）。
- 納入三大升級模組：Google Sheets 表格引擎、Windows 系統音訊＋分講者會議錄音工作坊、OpenJarvis 本地優先 AI 代理架構。
