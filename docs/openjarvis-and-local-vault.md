# OpenJarvis 個人助理角色、權限矩陣與 100% 地端資料夾串接架構

> [!IMPORTANT]
> 本文件定義 **Local Notion+** 的兩大核心設計原則：
> 1. **OpenJarvis（官方 `openjarvis 1.0.4` 實裝）= 最大權限個人幕僚長（Full-Autonomy Chief of Staff）**：直接採用 GitHub 官方 `open-jarvis/OpenJarvis` 作為 AI 底層引擎（已驗證可於本機 Windows + Python 3.13 `.venv` 零編譯安裝），透過 `jarvis serve` API、`jarvis vault` 加密憑證、`jarvis operators` 排程與 **MCP Server 橋接**，直接操控筆記、試算表、會議錄音、本機掛載資料夾與 Graphify 圖譜。
> 2. **100% Local Folder-First（地端資料夾即真實來源）**：所有筆記、表格、錄音與附件直接以開放格式（`.md` / `.csv` / `.json` / 原檔）存於本機資料夾，並支援**直接掛載任意現有本機資料夾雙向串接**，絕不綁死黑箱資料庫。

---

## 一、OpenJarvis 的角色定位

在 Local Notion+ 中，**OpenJarvis** 不是被動的「問答框」，而是常駐本機的**全能個人數位助理**，具備四大職能：

1. **知識管家（Knowledge Curator）**：閱讀所有筆記、會議紀錄與掛載資料夾裡的 PDF / Word / Excel，自動分類、加標籤、建立 `@連結`，並驅動 **Graphify** 更新知識圖譜。
2. **專案與表格執行官（PM & Sheets Operator）**：主動從會議逐字稿、信件草稿或檔案中萃取待辦，直接寫入 Google Sheets 級資料庫、更新狀態與截止日、計算動支率或產出「前次例會追蹤表（PPTX / DOCX）」。
3. **本機檔案秘書（Local Filesystem Assistant）**：直接存取你掛載的本機工作資料夾（例如 `D:\工作計畫\`、`Downloads\`），幫你整理雜亂檔案、批次重新命名、摘要 PDF 報告、把資料夾內文件彙整成筆記頁面。
4. **背景自動化守衛（Autonomous Daemon）**：透過排程（Cron）與資料夾監控（Folder Watcher），在你沒開視窗時默默完成「新錄音檔 → 轉錄 → 摘要 → 入表」或「每週五下午產出週報草稿」。

---

## 二、OpenJarvis 權限矩陣（最大權限設計）

為了讓 OpenJarvis 真正能當助理而不處處受限，開放 **7 大工具權限群組**：

| 權限群組 | 具體工具能力（Tools） | 預設權限（全自動模式） | 安全兜底機制 |
| :--- | :--- | :---: | :--- |
| **1. Workspace 筆記全權讀寫** | 建立／修改／搬移／重組頁面與區塊、插入 Mermaid／程式碼／Callout、管理標籤與 `@連結` | ✅ 自動執行 | 寫入前自動建立 `PageSnapshot` 快照，支援一鍵還原 |
| **2. 資料庫與試算表操作** | 新增／編輯／批次更新資料列、建立欄位與公式、切換視圖、匯出 CSV / XLSX / PPTX | ✅ 自動執行 | 寫入操作紀錄 `ActionAuditLog`，可單步 Undo |
| **3. 會議與音訊管線** | 啟動錄音／讀取音檔、呼叫 `ffmpeg` 切段、執行分講者轉錄、套用團隊詞庫、批次替換講者、萃取待辦入表 | ✅ 自動執行 | 原音檔唯讀不覆寫，逐字稿留存版本 |
| **4. 地端資料夾讀寫（Local FS）** | 讀取、解析（PDF/DOCX/XLSX/PPTX/MD/TXT/圖片）、建立、重新命名、分類搬移「主 Vault」與「已掛載本機資料夾」內檔案 | ✅ 自動執行 | 刪除一律改為移至 `.trash/`（軟刪除），不執行不可逆永久刪除 |
| **5. Graphify 圖譜引擎** | 觸發全量／增量圖譜重建、執行 `query` / `path` / `explain`、偵測孤立筆記與跨專案隱藏關聯 | ✅ 自動執行 | 100% 本機執行，無外部資料外洩 |
| **6. 本機指令與腳本（Shell / Python）** | 在授權工作目錄內執行本機指令與 Python 腳本（如批次轉檔、產生簡報/報表、Git 備份） | ⚙️ 依信任等級（見下方） | 預設攔截高破壞系統指令（如格式化、刪除系統檔），所有指令與輸出皆記入 Trace |
| **7. 背景排程與事件觸發** | 建立／修改／啟停 Cron 排程（每日／每週任務）與 Folder Watcher（檔案異動自動觸發） | ✅ 自動執行 | 每次背景執行均記錄於 Trace 面板並發送完成通知 |

### 三段式自主授權模式（Autonomy Levels）

使用者可在設定頁（`S09`）或每個自訂 Agent（`S06`）單獨切換權限等級，**預設推薦使用 `Level 3（Full Auto 個人助理模式）`**：

| 等級 | 名稱 | 行為規則 | 適用情境 |
| :---: | :--- | :--- | :--- |
| **Level 1** | **唯讀顧問（Read-Only）** | 僅可讀取筆記、圖譜與掛載檔案並提供建議，不做任何寫入 | 審查機密檔案、只想純問答時 |
| **Level 2** | **預覽核准（Approve-Before-Write）** | 讀取自動執行；凡涉及修改筆記、改表格、搬移檔案或跑指令，先顯示 Diff 預覽待核准 | 初次測試新建立的 Custom Agent 時 |
| **Level 3** | **全自動助理（Full Auto，最大權限）** | **所有筆記讀寫、表格更新、掛載資料夾整理、轉錄入表與安全本機腳本全部直接執行**，不中斷打擾；僅「永久清空回收桶 / 覆蓋未備份外部檔 / 高風險系統指令」需確認，且**每筆動作皆可從 Trace 一鍵 Undo** | 日常主力模式，讓 OpenJarvis 真正當你的全能助理 |

---

## 三、100% Local ＋ 地端資料夾雙向串接架構

### 1. 雙層儲存原則：Folder as Source of Truth ＋ SQLite 索引

```mermaid
flowchart LR
    subgraph LocalFS["地端檔案系統（100% 你擁有的真實檔案）"]
        Vault["主工作區資料夾 (Vault)<br/>pages/*.md + databases/*.csv<br/>recordings/*.wav + attachments/*"]
        Mounted["掛載的外部本機資料夾<br/>例：D:/工作計畫/、C:/Users/.../Documents/"]
    end

    Watcher["雙向 File Watcher<br/>(watchdog / chokidar)"]
    DB["本機 SQLite 索引引擎<br/>全文檢索 FTS5 + 欄位快取 + 執行軌跡"]
    Graph["Graphify 知識圖譜<br/>graphify-out/graph.json"]
    UI["Local Notion+ Web UI<br/>編輯器 / Sheets表格 / 會議 / 圖譜"]
    Jarvis["OpenJarvis AI 代理<br/>(Ollama 本機優先 + BYOK 雲端)"]

    Vault <--> Watcher
    Mounted <--> Watcher
    Watcher <--> DB
    Watcher --> Graph
    DB <--> UI
    Graph <--> Jarvis
    Vault <--> Jarvis
    Mounted <--> Jarvis
    UI <--> Jarvis
```

### 2. 主工作區資料夾結構（Vault Layout）

使用者可自由選擇本機任意路徑作為主工作區（例如 `D:\LocalNotionVault\`），檔案結構完全透明、不用開軟體也能直接用檔案總管或 VS Code 讀寫：

```text
LocalNotionVault/
├── .local-notion/                 # 系統隱藏資料夾（可隨時從檔案重建）
│   ├── index.sqlite               # 高速索引、全文檢索(FTS5)、視圖設定、Trace
│   ├── graphify-out/              # Graphify 知識圖譜快取 (graph.json / graph.html)
│   ├── snapshots/                 # 單頁歷史快照與 AI 寫入前備份（支援一鍵 Undo）
│   └── config.json                # 掛載資料夾清單、詞庫、Agent 設定（不含明文金鑰）
├── pages/                         # 階層式筆記資料夾（對應側邊欄樹狀結構）
│   ├── 工作總覽.md                 # Markdown + YAML Frontmatter（icon/cover/tags/id）
│   └── 115年度計畫/
│       ├── 亞灣計畫.md
│       └── 電光所計畫.md
├── databases/                     # 資料庫與 Google Sheets 試算表
│   ├── 專案任務表/
│   │   ├── _schema.json           # 欄位型態、公式、看板/行事曆視圖定義
│   │   ├── data.csv               # 標準 CSV（Excel / Sheets 可直接開）
│   │   └── rows/                  # 每一列的詳細筆記頁（TASK-001.md ...）
│   └── 例會追蹤表/
├── meetings/                      # 會議錄音與分講者逐字稿
│   └── 2026-11-03_11月例會/
│       ├── audio.wav              # 原始錄音檔
│       ├── transcript.md          # 時間軸＋分講者逐字稿＋摘要
│       └── meta.json              # 使用詞庫、講者對應表、萃取待辦
├── attachments/                   # 圖片、PDF、簡報等本機附件
└── .trash/                        # 軟刪除回收桶（含 OpenJarvis 刪除動作兜底）
```

### 3. 外部本機資料夾直接掛載（Mounted Local Folders）

除了主 Vault 外，支援在側邊欄「**本機資料夾（Mounted Folders）**」區塊直接掛載任意地端路徑（例如 `D:\公司資料\`、`C:\Users\User\Desktop\待整理\`）：
- **零複製直接串接**：直接讀取原始路徑，不重複複製佔硬碟空間。
- **可個別設定權限**：每個掛載資料夾可設為 `讀寫（Read/Write）` 或 `唯讀（Read-Only）`。
- **原生解析與索引**：自動解析資料夾內的 `.md`、`.txt`、`.pdf`、`.docx`、`.xlsx`、`.pptx`、`.csv` 與音訊檔，納入 `Ctrl+K` 全域搜尋與 **Graphify 知識圖譜**。
- **雙向同步**：
  - 在 Windows 檔案總管丟進新檔案 → 側邊欄與搜尋即刻出現，若設定了 Folder Watcher 規則，OpenJarvis 自動幫你摘要或歸檔。
  - 在 Local Notion+ 編輯 `.md` 或讓 OpenJarvis 產出 `.docx` / `.pptx` / `.xlsx` → 直接寫進該本機資料夾，開檔案總管就能寄出或簡報。
- **100% 離線可用**：搭配本機 Ollama / llama.cpp（與選配本機 Whisper），完全斷網也能照常編輯、查圖譜、跑 AI 助理。
