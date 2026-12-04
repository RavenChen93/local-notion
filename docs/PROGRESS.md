# Local Notion+ 專案進度紀錄與交接文件

**最後更新時間**：2026-12-04 10:33 (UTC+8)  
**當前版本**：`v1.0.0`（Phase 1 MVP 32/32 ＋ Phase 2 17/17 ＋ Phase 3 10/10 ＋ Phase 4 5/5 ＝ 全產品 64/64 功能 100% 完工）  
**GitHub Repository**：https://github.com/RavenChen93/local-notion（Private，`master`）  
**工作目錄**：`c:\Users\User\.gemini\antigravity\playground\local-notion`

---

## 1. 目前已完成項目（Done & Verified）

### Phase 1 MVP（32 項核心功能，`33686d3`）
- **Module A — 筆記與區塊系統（`S02`）**：`.md` + YAML frontmatter 雙向編解碼、20 種區塊、11 種行內樣式、Mermaid 分割即時預覽、本機附件上傳（`attachments/`）。
- **Module B — Google Sheets 級智慧表格（`S03`）**：`.csv` + `_schema.json` + `rows/*.md` 混合儲存、鍵盤方向鍵/Tab/Enter 游走、Excel/Google Sheets TSV 複製貼上、Table / Board / List 多視圖、複合 AND/OR 篩選、右側列詳情抽屜。
- **Module C — 會議錄音工作坊（`S04`）**：Windows WASAPI Loopback + 麥克風錄音／音檔上傳、`ffmpeg` 16kHz 單聲道正規化＋`audio.wav` 唯讀保護（`0o444`）、可切換團隊詞彙表（Glossary）、講者批次改名、AI 摘要與 Action Items 一鍵推入表格。
- **Module D — 官方 OpenJarvis `1.0.4` AI 助手（`S05`, `S09`）**：7 大工具權限群組、`L1` 唯讀 / `L2` 寫入前審批 / `L3` 全自動（搭配寫前快照＋`.trash/` 軟刪除＋TraceStore 一鍵 Undo）、每工作區獨立 Fernet 加密 BYOK 金鑰（`.local-notion/secrets.enc`）、Ollama → BYOK → Mock 路由。
- **Module E — 本機資料夾優先架構、搜尋與 Graphify 知識圖譜（`S01`, `S07`, `S10`, `S11`）**：SQLite 3.50 WAL + FTS5 全文索引、`watchdog` 雙向同步＋`WriteTokenRegistry` 回聲抑制、外部本機資料夾零複製掛載（支援 `.md/.txt/.csv/.pdf/.docx/.xlsx/.pptx` 與 `read_only` 鎖定）、`Ctrl+K` 全域搜尋、Graphify `0.9.124` 互動知識圖譜與 GraphRAG 檢索。

### UI/UX 第一輪大升級（`943b500` → `6c3ea7f` → `ebaacfe`）
- **Obsidian 四區桌面介面**：44px Icon Ribbon（`lucide-react`）、可收折左側檔案總管、多頁籤 Tab Bar、右側檢視器（`大綱` / `雙向連結` / `Jarvis`）、互動式可縮放拖拉 Graph View。
- **MUJI 無印風格配色**：預設「無印生成（MUJI Light，`#FAF8F4` 紙色＋`#7F0019` 臙脂紅強調）」＋「深墨木（MUJI Dark）」一鍵切換與 `localStorage` 記憶。
- **Notion 級 TipTap v3 富文本編輯器**：`BlockEditor.tsx` + `tiptapCodec.ts` 雙向轉換，支援跨行選字、即時 Markdown 快捷語法（`# ` / `- ` / `1. ` / `[] ` / `> ` / `` ``` `` / `---`）、選字浮動格式＋AI 工具列、`/` 中文指令選單、左側邊距懸停拖曳排序、550ms 平滑自動存檔、主側邊欄繁體中文化。

---

## 2. 驗證紀錄與執行環境

- **後端＋E2E 自動化測試**：`.\.venv\Scripts\python -m pytest backend tests/e2e -q -p no:cacheprovider` → **82 passed（0 failed）**（於 `33686d3`，後端未再更動）。
- **前端單元測試**：`cd frontend; npm.cmd test` → **5 passed（5）**（於 `ebaacfe`）。
- **前端編譯**：`cd frontend; npm.cmd run build` → `tsc -b && vite build` 通過（0 errors）。
- **Graphify 知識圖譜**：`graphify-out/` 已更新同步。
- **重要環境注意事項（Windows）**：
  - Python 虛擬環境：`.\.venv\Scripts\python.exe`（Python 3.13.14、`openjarvis 1.0.4`、`graphifyy 0.9.124`）。
  - Windows PowerShell 封鎖 `npm.ps1`/`npx.ps1`，請一律使用 `npm.cmd` / `npx.cmd`。
  - 啟動本機伺服器指令：
    - 測試模式（Mock AI）：`.\.venv\Scripts\python.exe start.py --mock-ai --host 127.0.0.1 --port 8765`
    - 正式模式（真實 Ollama / BYOK API Key）：`.\.venv\Scripts\python.exe start.py --host 127.0.0.1 --port 8765`
  - 預設網址：`http://127.0.0.1:8765/`（工作區資料夾：`./LocalNotionVault`，已在 `.gitignore` 中）。

---

## 3. 產品對焦決策：雙軌表格架構（2026-12-03）

- **軌一｜筆記內嵌一般表格（Simple Table Block）**：在任何筆記內透過 `/table` 或直接從 Excel / Google Sheets `Ctrl+V` 貼上即可建立輕量表格，以標準 GFM Markdown 落盤，並提供超越 Notion 陽春一般表格的體驗（鍵盤格選游走、欄寬拖曳、邊緣快速增刪欄列、表頭列/表頭欄切換、儲存格底色與合併、輕量公式）。
- **軌二｜獨立資料庫表格（Hybrid Database）**：保留專案追蹤與多視圖能力，並升級至全面超越 Notion 資料庫（欄寬拖曳、凍結表頭與首欄、直覺下拉標籤選擇器、拖曳填滿控點、條件格式、底部統計列、Google Sheets 語法公式 `=SUM` / `=AVERAGE` / `=COUNTIF` / `=IF`）。

---

## 4. 下一步建議選項（新對話可直接挑選）

1. **繼續精修 UX（若有其他不順手處）**
   - 試算表 UX 升級（如更直覺的下拉標籤選擇器、欄寬拖曳、看板拖放動畫、中文標籤補齊）。
   - 知識圖譜 UX 升級（點擊兩點追蹤路徑、側邊節點資訊卡與快速跳轉）。
   - 側邊欄/右側欄拖曳調整寬度、或編輯器雙欄並排對照。
2. **切換至正式 AI 模式實測**
   - 關閉 `--mock-ai`，在 Settings 填入 Gemini/OpenAI API Key 或連上本機 Ollama，實測 GraphRAG 問答、會議摘要、L2 審批寫入與 1-Click Undo。
3. **進入 Phase 2（17 項進階生產力功能，詳見 `docs/pdm-phase1-scope.md`）**
   - **智慧表格進階**：公式引擎（`=SUM` / `=AVERAGE` / `=COUNTIF` / `=IF`）、凍結表頭/欄位、拖曳填滿柄、條件格式、Calendar 月曆與 Gallery 卡片視圖、筆記內嵌資料庫（Linked Views）。
   - **編輯器進階區塊**：LaTeX / KaTeX 數學公式、Synced Block 同步區塊、多欄拖曳排版（2–5 欄）、自動目錄（TOC）、Action Button、Web Bookmark / iframe 嵌入。
   - **範本與匯入匯出中心（`/templates`）**：內建範本庫、匯入 Notion Export / Excel `.xlsx`、匯出 Markdown / `.docx` / `.xlsx` / PDF / PPTX、Vault 整包 ZIP 備份還原。
