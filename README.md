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

```powershell
# 一般模式啟動（自動建立或載入 ./LocalNotionVault 並開啟 http://127.0.0.1:8765）
.\.venv\Scripts\python start.py

# 指定本機工作區資料夾啟動
.\.venv\Scripts\python start.py --vault D:\LocalNotionVault

# 無需雲端 API Key 之離線決定性展示／驗證模式
.\.venv\Scripts\python start.py --mock-ai
```

## 自動化測試指令
```powershell
# 後端單元與儲存同步測試
.\.venv\Scripts\python -m pytest backend -q

# 前端元件與試算表互動測試 + 正式編譯
cd frontend; npm.cmd test; npm.cmd run build

# 全套黑箱端到端驗收測試（自動啟停真實 start.py 伺服器）
.\.venv\Scripts\python -m pytest tests/e2e -q
```

## 開發進度（Phase 1 MVP ✅ 已完成）
- [x] **M1｜規格對齊與架構骨架** — PdM 垂直切片、雙向儲存同步契約、UI/UX 設計系統、`start.py`
- [x] **M2｜100% Local Vault 儲存與雙向同步** — 20 種區塊＋11 種行內樣式 `.md` 雙向編解碼、SQLite FTS5、`watchdog` 回聲抑制同步、7 格式外部掛載資料夾（`R/W` & `R/O`）、`.trash/`＋快照＋Undo
- [x] **M3｜區塊編輯器與 Google Sheets 手感表格** — `/` 斜線選單、Mermaid 即時預覽、鍵盤格選、Excel TSV 貼上、Table / Board / List 三視圖與列詳細頁抽屜
- [x] **M4｜會議錄音與分講者逐字稿工作坊** — WASAPI Loopback / 音檔上傳、`ffmpeg` 正規化＋唯讀鎖定、可切換團隊詞庫、批次改講者、摘要與待辦一鍵入表
- [x] **M5｜官方 OpenJarvis 1.0.4 與 Graphify 0.9.124 整合** — 7 大工具群組、`L1/L2/L3` 自主授權、Fernet 加密 BYOK 金鑰、GraphRAG 引用與互動知識圖譜視圖
