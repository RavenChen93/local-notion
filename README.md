# Local Notion+ (Personal Workspace)

本機優先（Local-First）、零月費的個人升級版 Notion 工作區：
- **完整 Notion 個人筆記體驗**：無限層級頁面、區塊編輯器（含多語言程式碼、Mermaid 圖表、KaTeX 公式、同步塊、多欄排版、外部嵌入）。
- **Google Sheets 級表格與多視圖專案管理**：鍵盤格選、Excel 複製貼上、直覺公式，並支援 Table / Board / List / Calendar / Gallery / Timeline / Chart / Form 多視圖。
- **專業級會議錄音與分講者逐字稿**：Windows 系統音訊＋麥克風同步錄音（免機器人進場）、可切換團隊人名詞庫、摘要與待辦一鍵入表、例會追蹤表匯出。
- **100% Local Folder-First 與外部資料夾串接**：筆記以 `.md`、表格以 `.csv + _schema.json` 直接落盤於本機資料夾（SQLite 僅作高速索引），並支援直接掛載任意 Windows 工作資料夾雙向同步、零複製不鎖死。
- **OpenJarvis 最大權限個人助理 × Graphify 知識圖譜（GraphRAG）**：本機模型（Ollama / llama.cpp）優先＋雲端 BYOK（Gemini / OpenAI）自動備援；具備 7 大工具權限（筆記、表格、會議、掛載資料夾讀寫整理、Graphify 圖譜、安全腳本、背景排程）與三段式自主模式（支援全自動＋一鍵 Undo 兜底）。

## 專案文件
- 拆解藍圖：[replica/recon.md](replica/recon.md)
- 功能矩陣（68 項）：[replica/features.csv](replica/features.csv)
- 完整功能分析拆解報告：[docs/feature-decomposition.md](docs/feature-decomposition.md)
- OpenJarvis 權限與地端資料夾串接規格：[docs/openjarvis-and-local-vault.md](docs/openjarvis-and-local-vault.md)

## 開發輔助工具與已驗證核心引擎
- **Graphify (`graphifyy 0.9.124`)**：已安裝於 `.venv` 並整合 Antigravity 規則與 Git Hooks，每次 commit 自動同步 `graphify-out/` 知識圖譜。
- **OpenJarvis (`openjarvis 1.0.4`)**：已於 `.venv` 驗證安裝成功（`.\.venv\Scripts\jarvis`），確定採**路線 A（官方 OpenJarvis 引擎直連）**作為 Local Notion+ 的 AI 大腦、排程（`operators` / `scheduler`）、加密金鑰庫（`vault`）與 MCP 工具宿主。

## 快速啟動（Windows 本機 Web App）

- **一鍵雙擊啟動（推薦）**：
  - [Launch-Local-Notion.bat](Launch-Local-Notion.bat) — 正式模式（本機 Ollama / BYOK 金鑰，0 Docker 依賴）
  - [Launch-Demo-MockAI.bat](Launch-Demo-MockAI.bat) — 離線展示模式（`--mock-ai`，無需金鑰）

```powershell
# 命令列啟動（自動建立或載入 ./LocalNotionVault 並開啟 http://127.0.0.1:8765）
.\.venv\Scripts\python start.py

# 指定本機工作區資料夾啟動
.\.venv\Scripts\python start.py --vault D:\LocalNotionVault

# 無需雲端 API Key 之離線展示／驗證模式
.\.venv\Scripts\python start.py --mock-ai
```

## 自動化測試指令
```powershell
# 後端單元與儲存同步測試（44 項）
$env:PYTHONPATH="backend"; .\.venv\Scripts\python -m pytest backend/tests/ -q

# 前端元件與試算表互動測試（9 項）+ 正式編譯
cd frontend; npm.cmd test -- --run; npm.cmd run build

# 全套黑箱端到端驗收測試（53 項，自動啟停真實 start.py 伺服器）
.\.venv\Scripts\python -m pytest tests/e2e -q
```

## 版本里程碑（目前版本：`v1.4.1`）
- [x] **Phase 1 — MVP 基礎架構**：100% Local Vault（`.md` / `.csv` + SQLite FTS5）、20 種區塊編輯器、Google Sheets 手感多視圖表格、會議錄音工作坊、Stanford `OpenJarvis 1.0.4` 與 `Graphify` 整合。
- [x] **Phase 2 — 進階筆記與工作區**：雙向連結、同步塊、範本中心、進階篩選與排序、全文搜尋與歷史快照還原。
- [x] **Phase 3 — 專案管理與自動化（`v0.4.x`）**：Timeline / Gantt 甘特圖、Tufte 風格 SVG 圖表、Form 表單視圖、子項目與列範本、關聯／彙總（Relation & Rollup）、自動化規則引擎、會議紀錄匯出（MD / DOCX / PPTX）與音訊逐字稿同步播放。
- [x] **Phase 4 — 自主代理與離線強化（`v1.0.0`）**：自訂 AI Agents 工作坊、Cron 排程與資料夾監控觸發器、AI 遙測儀表板、全域快速擷取（`Alt+Q` / AHK）、本機離線 Whisper 轉錄備援。
- [x] **UX 全面無印極簡重構（`v1.2.x`）**：全站 MUJI 極簡光影（Light / Dark 雙主題、純繁體中文、零 Emoji 介面、可拖曳雙側欄與多頁籤）、Graphify 專案關聯探索器、Windows 原生資料夾選擇器。
- [x] **掛載 Office 0 跑版檢視 × OpenJarvis 全文讀取（`v1.4.1`）**：
  - 掛載本機 `.pptx` / `.docx` / `.docx.doc` / `.xlsx` / `.pdf` 自動擷取全文建立 FTS5 索引，並將完整內文直接注入 OpenJarvis 問答與摘要 Context。
  - 預設採零 Docker 依賴之**真微軟 Office 0 跑版滿版檢視器**（呼叫本機 PowerPoint / Word / Excel COM 算圖快取），並提供一鍵「本機 Office 開啟」與 `Ctrl+S` 存檔自動熱刷新（另保留可選之 ONLYOFFICE Docker 引擎於設定頁）。
