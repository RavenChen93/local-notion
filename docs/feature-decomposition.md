# Personal Notion+ 完整功能分析拆解報告

> [!NOTE]
> - **目標定位**：完整涵蓋 **Notion 個人工作區全功能**，並針對四大痛點進行結構性升級：
>   1. **表格升級**：Google Sheets 級試算表操作與直覺公式（取代 Notion 難用的表格）。
>   2. **錄音升級**：Windows 系統音訊＋麥克風同步錄音、多講者辨識、團隊詞庫與簡報追蹤表一鍵生成。
>   3. **AI 代理升級**：導入 **OpenJarvis 本地優先＋雲端自動備援（BYOK）** 架構，免除 Notion 年繳 \$240 美元的 AI 付費牆。
>   4. **知識圖譜升級**：導入 **Graphify 結構化知識圖譜（GraphRAG）**，自動將筆記、表格與會議逐字稿轉為可查詢的節點與關聯圖譜，大幅節省 AI Token 並支援互動式圖譜探索。
> - **資料所有權與地端串接**：**100% Local Folder-First**（主工作區以真實 `.md` / `.csv` / 原檔落盤於本機資料夾，SQLite 僅作高速索引，並支援**直接掛載既有地端資料夾雙向串接**），完全不綁死黑箱資料庫，離職換工作整包帶走，月費 \$0。
> - **完整授權規格**：詳見 [openjarvis-and-local-vault.md](openjarvis-and-local-vault.md)。

---

## 模組 A｜區塊編輯器與排版系統（Block Editor & Layout）

完整對齊 Notion 的自由區塊編輯體驗，支援鍵盤 `/` 斜線指令、Markdown 快捷輸入與拖曳重排。

### A1. 基礎文字與清單區塊
| 功能項目 | 說明與細節 | 優先級 |
| :--- | :--- | :---: |
| 一般段落與多層標題 | Paragraph、H1 / H2 / H3、**可折疊標題（Toggle H1/H2/H3）** | Must |
| 清單系統 | 項目符號清單、編號清單、待辦核取方塊（To-do）、可折疊清單（Toggle List） | Must |
| 強調與結構區塊 | 引言（Quote）、重點提示框（Callout，可換圖示與底色）、分隔線（Divider） | Must |
| **一般表格區塊（Simple Table）** | 筆記內直接 `/table` 插入或從 Excel/Google Sheets 貼上，存為標準 Markdown 表格；支援 Sheets 級鍵盤游走、拖曳調欄寬、增刪欄列、表頭列/欄切換、合併儲存格與儲存格底色/公式 | Must |
| 行內樣式工具列 | 粗體、斜體、底線、刪除線、行內程式碼、文字色／底色、超連結、`@頁面`、`@日期提醒` | Must |

### A2. 技術、圖表與進階區塊
| 功能項目 | 說明與細節 | 優先級 |
| :--- | :--- | :---: |
| **程式碼區塊（Code Block）** | 多程式語言高亮（Python / JS / TS / SQL / JSON / Bash / C++ / HTML / CSS 等）、行號、自動換行、一鍵複製、區塊標題 | Must |
| **Mermaid 圖表區塊** | 支援 Flowchart、Sequence、Gantt、ER、Class、State、Mindmap；支援「僅圖表／僅程式碼／左右分割即時預覽」三種模式 | Must |
| **數學公式（LaTeX / KaTeX）** | 區塊數學公式（Block Equation）與行內公式（Inline Equation）即時渲染 | Should |
| **目錄（Table of Contents）** | 自動偵測頁面 H1–H3 標題生成可點擊跳轉目錄 | Should |
| **同步區塊（Synced Block）** | 在多個頁面同步同一段內容，改一處全部更新 | Should |
| **動作按鈕區塊（Button）** | 自訂按鈕一鍵執行動作（插入範本區塊、在指定資料庫新增一列、觸發 AI 代理） | Should |

### A3. 媒體、檔案與外部嵌入（Media & Embeds）
| 功能項目 | 說明與細節 | 優先級 |
| :--- | :--- | :---: |
| 本機圖片與附件 | 拖曳／貼上圖片存至本機、拖拉調整寬度、對齊、圖說（Caption）；支援 PDF 內嵌預覽與任意檔案附件 | Must |
| 音訊與影片播放器 | 內嵌本機音檔／影片播放（與會議錄音模組相通） | Must |
| 網頁書籤（Web Bookmark） | 貼上網址自動抓取標題、網站圖示與摘要卡片 | Should |
| 通用網頁嵌入（Embed / iframe） | 支援嵌入 YouTube、Figma、Google Docs/Sheets、Google Maps、Miro、CodePen、Loom 等常見服務 | Should |

### A4. 頁面外觀與多欄排版
| 功能項目 | 說明與細節 | 優先級 |
| :--- | :--- | :---: |
| 頁面標頭與樣式 | 封面圖（本機圖片／漸層）、Emoji 或圖示、字體切換（Sans / Serif / Mono）、小字體、全寬版面（Full Width）、頁面鎖定防誤改、字數統計 | Must |
| **多欄並排排版（Multi-Column）** | 拖曳區塊至左右側自動分欄（支援 2～5 欄）並可拖拉調整欄寬比例 | Should |
| 浮動大綱與雙向連結（Backlinks） | 右側浮動標題大綱；頁頂顯示所有提及本頁的反向連結（Backlinks） | Should |

---

## 模組 B｜資料庫系統 × Google Sheets 試算表引擎（Hybrid DB + Sheets）

把 Notion 最強的「一資料多視圖」跟 Google Sheets 最順手的「試算表格選與公式」合而為一。

### B1. Google Sheets 級試算表操作體驗（超越 Notion）
| 功能項目 | 說明與細節 | 優先級 |
| :--- | :--- | :---: |
| 鍵盤格選與流暢編輯 | 方向鍵移動、`Tab` / `Enter` 切換、雙擊或直接打字覆寫、`Shift+方向鍵` 多格框選 | Must |
| Excel / Google Sheets 剪貼簿相容 | 整塊區域複製貼上（TSV/CSV）雙向相容 Excel 與 Google Sheets，貼上自動擴展列數 | Must |
| 凍結窗格與條件格式 | 凍結表頭列與左側主欄；條件式格式（例如「逾期」自動紅底、「完成」自動綠底） | Should |
| 填滿控點與底部統計列 | 拖曳儲存格右下角自動遞增／複製；底部統計列（Count / Sum / Average / Min / Max / 完成率%） | Should |
| **直覺試算表公式引擎** | 支援 Google Sheets 語法（`=SUM([金額])`、`=AVERAGE(...)`、`=IF(...)`、`=COUNTIF(...)`）與跨列計算，告別 Notion 晦澀公式 | Should |

### B2. 完整 Notion 欄位型態（Properties）
| 類別 | 支援型態 | 優先級 |
| :--- | :--- | :---: |
| 基礎型態 | Text、Number（千分位／百分比／貨幣／進度條／進度環）、Select、Multi-select、Status（待辦／進行中／已完成三群組）、Date（含區間與提醒）、Checkbox | Must |
| 聯絡與檔案 | URL、Email、Phone、Files & Media | Must |
| 系統與自動欄位 | Created Time、Last Edited Time、Auto ID（流水號如 `TASK-001`） | Should |
| **關聯與計算欄位** | **Relation（跨資料庫關聯）**、**Rollup（跨表彙總統計）**、**Formula（公式）**、**AI Autofill（AI 自動摘要／分類／翻譯）** | Should |

### B3. 完整多視圖系統（Views）
| 視圖 | 用途與特性 | 優先級 |
| :--- | :--- | :---: |
| **Table（試算表表格）** | Google Sheets 手感主視圖，支援群組摺疊與複合篩選（AND/OR） | Must |
| **Board（看板 Kanban）** | 依狀態／負責人／優先級分欄拖曳卡片，零門檻管理專案進度 | Must |
| **List（精簡清單）** | 乾淨條列文件與任務，適合會議紀錄列表與知識庫 | Must |
| **Calendar（行事曆）** | 月／週視圖檢視截止日與會議排程，可拖曳卡片改日期 | Should |
| **Gallery（卡片畫廊）** | 封面圖／內容預覽卡片牆，適合作品集、靈感與書單 | Should |
| **Timeline（甘特圖／時間軸）** | 專案排程條狀圖，支援拉長縮短日期與任務相依線（Dependencies） | Could |
| **Chart（內建圖表視圖）** | 直接對資料庫畫長條圖、折線圖、圓餅圖（例如動支率、案件數統計） | Could |
| **Form（表單視圖）** | 快速填表新增資料列（適合會議前收集議題或快速記帳） | Could |

### B4. 資料庫進階互動
| 功能項目 | 說明與細節 | 優先級 |
| :--- | :--- | :---: |
| Row Detail 側開頁 | 點開任一列即為完整 Notion 區塊筆記頁（支援側邊抽屜／置中彈窗／全頁三種模式） | Must |
| 內嵌資料庫＆跨頁連動視圖（Linked View） | 在任意筆記頁嵌入既有資料庫並套用獨立篩選／視圖 | Should |
| 子項目（Sub-items）與範本（DB Templates） | 任務可拆子任務；新增資料列自動套用預設模板（如「月會紀錄範本」） | Should |
| 資料庫自動化規則（Automations） | 條件觸發動作（例如「狀態改為已完成 → 自動填完成日」或「新增會議列 → 觸發 AI 整理」） | Could |

---

## 模組 C｜會議錄音與分講者逐字稿工作坊（超越 Notion AI Meeting Notes）

| 功能項目 | 說明與細節 | 優先級 |
| :--- | :--- | :---: |
| **Windows 系統音訊＋麥克風錄音** | 透過 WASAPI Loopback 直接錄下 Teams / Google Meet / Zoom / LINE 雙方音訊，免開擴音、不拉 AI 機器人進場 | Must |
| 長音檔匯入與自動切段 | 拖曳 `.wav` / `.mp3` / `.m4a` / `.ogg`，背景透過 `ffmpeg` 壓縮並自動切段處理 | Must |
| **AI 分講者逐字稿（Diarization）** | 結合聲紋與對話上下文區分講者、標記時間軸、去除贅字順修 | Must |
| **可切換「團隊人名詞庫（Glossary）」** | 自建多組公司／團隊名單（人名、職稱、專有名詞縮寫），離職換公司一鍵切換，消除同音錯字 | Must |
| 批次替換講者姓名 | 若錄音中未喊名字（先標講者 A/B），一鍵將全篇「講者 A」改為真實姓名 | Must |
| 摘要＋待辦萃取一鍵入表 | 自動產出議程摘要與 Action Items，一鍵批次寫入指定專案資料庫 | Must |
| **一鍵生成「前次例會追蹤事項」表** | 直接依上次會議紀錄產出簡報規格的追蹤表格，支援匯出 Markdown / Word（`.docx`）/ PowerPoint（`.pptx`） | Should |
| 逐字稿與原音同步回放 | 點擊任一句時間軸直接跳轉播放該秒錄音核對原文 | Should |
| 100% 離線本機轉錄備援 | 整合本機 Whisper（無網路或機密會議完全不上雲） | Could |

---

## 模組 D｜OpenJarvis 風格 AI 代理系統（取代 Notion \$240/年 AI）

借鏡 `open-jarvis/OpenJarvis` 本地優先架構，徹底免除月費並保留高度可控性。

| 功能項目 | 說明與細節 | 優先級 |
| :--- | :--- | :---: |
| **BYOK 多模型與引擎路由** | 支援自帶 Gemini / OpenAI / Anthropic API Key，同時整合本機 **Ollama / llama.cpp**；可設「本機優先 → 雲端自動 Fallback」 | Must |
| **全工作區 AI 對話（Graphify GraphRAG）** | 在側邊欄或獨立頁對話，支援 `@頁面`、`@資料庫`、`@會議` 帶入上下文；底層結合 **Graphify 知識圖譜檢索（GraphRAG）**，精準抓取關聯節點與脈絡路徑取代盲目全文切塊，大幅降低 Token 消耗並附來源引用連結 | Must |
| **編輯器內嵌 AI 助手** | 選取區塊即可潤稿、摘要、翻譯、擴寫、生成 Mermaid 圖表、生成程式碼或直接建表 | Must |
| **最大權限助理工具集（7 大權限群組）** | 賦予 OpenJarvis 完整助理權限：筆記全權讀寫、試算表批次操作、會議錄音轉錄入表、**已掛載地端資料夾讀寫整理（PDF/DOCX/XLSX/PPTX/MD）**、Graphify 圖譜驅動、安全本機 Shell/Python 腳本與背景排程 | Must |
| **三段式自主授權與一鍵 Undo** | 支援 `Level 1 唯讀` / `Level 2 寫入預覽` / **`Level 3 全自動助理（Full Auto）`**；全自動模式下直接執行不打擾，並以「寫入前自動快照＋軟刪除回收桶＋Trace 一鍵還原」兜底安全 | Must |
| **自訂個人 AI 代理（Custom Agents）** | 建立專屬代理（如「月會秘書」、「PM 助理」、「本機檔案整理師」），自訂 Prompt、掛載資料夾範圍、自主等級與可用工具 | Should |
| **多模式自動化觸發（Cron / Watch）** | 支援排程執行（如每週五自動彙整待辦週報）與背景資料夾監控（新錄音檔丟進去自動完成轉錄與入表） | Should |
| **本機執行軌跡與成本監控（Traces）** | 記錄每次 AI 呼叫使用的引擎（本機／雲端）、耗時、Token 數與預估費用（台幣） | Could |

---

## 模組 E｜知識庫導覽、遷移與本機資料安全

| 功能項目 | 說明與細節 | 優先級 |
| :--- | :--- | :---: |
| **100% 地端資料夾同步（Local Vault）** | 所有筆記以真實 `.md`（含 YAML Frontmatter）、表格以 `.csv + _schema.json` 直接存於本機資料夾；File Watcher 雙向即時同步，檔案總管／VS Code 直接可開可編 | Must |
| **外部地端資料夾直接掛載（Mounted Folders）** | 在側邊欄直接掛載任意本機工作資料夾（零複製、可設讀寫或唯讀），自動解析 PDF/DOCX/XLSX/PPTX 納入搜尋、Graphify 圖譜，並讓 OpenJarvis 直接整理讀寫 | Must |
| 無限層級側邊欄與最愛 | 樹狀頁面拖曳巢狀整理、摺疊、最愛置頂、最近瀏覽 | Must |
| 全域快捷指令列（`Ctrl+K`） | 秒搜所有頁面標題、內文、逐字稿與表格列；支援快速下指令 | Must |
| 回收桶與本機歷史快照 | 誤刪還原、單頁版本快照比對與回溯 | Must / Should |
| **無痛遷移與多格式匯出** | 匯入 Notion 匯出包（Markdown + CSV）與 Excel；匯出 Markdown / Word（`.docx`）/ Excel（`.xlsx`）/ PDF / PPTX | Should |
| 一鍵整包 ZIP 備份還原 | 整個工作區＋錄音檔＋詞庫打包成單一 ZIP，換電腦秒還原 | Should |
| **Graphify 互動知識圖譜（Knowledge Graph）** | 整合 **Graphify** 引擎，自動解析筆記、會議與專案之間的 `@連結`、實體關聯與社群分群（Communities / God Nodes），支援視覺化探索與一鍵跳轉 | Should |
| 深色模式與個人主題 | Light / Dark 切換與自訂強調色 | Could |

---

## 建議分階段建置路線圖（Phased Build Plan）

為了確保每一項功能都**穩定可用、不會一次寫爆**，建議切分為四個可獨立驗收的階段推進：

```mermaid
flowchart LR
    P1["Phase 1: 核心可用版 (MVP)<br/>側邊欄＋區塊編輯器(含Code/Mermaid)<br/>＋Sheets手感表格(表/看板/清單)<br/>＋錄音/分講者轉錄＋BYOK AI對話"] --> P2["Phase 2: 完整Notion能力＋Graphify圖譜<br/>多欄排版/KaTeX/嵌入/同步塊<br/>＋Sheets公式/凍結/條件格式<br/>＋行事曆/畫廊/Linked View<br/>＋Graphify互動知識圖譜與GraphRAG檢索"]
    P2 --> P3["Phase 3: 進階資料庫與自動化<br/>Relation/Rollup/AI欄位<br/>＋甘特圖/圖表/表單/自動化規則<br/>＋一鍵生例會PPTX追蹤表"]
    P3 --> P4["Phase 4: OpenJarvis 完整代理化<br/>Ollama本機優先＋雲端Fallback<br/>＋排程Cron/資料夾監控代理<br/>＋執行軌跡監控與圖譜增量同步"]
```

---

> [!IMPORTANT]
> **審閱確認**：你可以先看看這份拆解報告有沒有漏掉任何你平常在 Notion 會用到的功能，或想調整各階段順序；確認無誤後，就能切換模型並輸入 **`/replica-architect`** 進入技術架構設計！
