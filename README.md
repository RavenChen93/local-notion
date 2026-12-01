# Local Notion+ (Personal Workspace)

本機優先（Local-First）、零月費的個人升級版 Notion 工作區：
- **完整 Notion 個人筆記體驗**：無限層級頁面、區塊編輯器（含多語言程式碼、Mermaid 圖表、KaTeX 公式、同步塊、多欄排版、外部嵌入）。
- **Google Sheets 級表格與多視圖專案管理**：鍵盤格選、Excel 複製貼上、直覺公式，並支援 Table / Board / List / Calendar / Gallery / Timeline / Chart / Form 多視圖。
- **專業級會議錄音與分講者逐字稿**：Windows 系統音訊＋麥克風同步錄音（免機器人進場）、可切換團隊人名詞庫、摘要與待辦一鍵入表、例會追蹤表匯出。
- **OpenJarvis 風格 AI 代理 × Graphify 知識圖譜（GraphRAG）**：本機模型（Ollama / llama.cpp）優先＋雲端 BYOK（Gemini / OpenAI）自動備援；底層導入 **Graphify** 將筆記、表格與會議逐字稿建構為可查詢的互動知識圖譜（社群分群與 God Nodes），大幅節省 Token 並支援視覺化探索。

## 開發輔助工具（Graphify）
本專案於開發流程同步導入 **`graphify`（`graphifyy`）**，將程式碼、文件與 Schema 轉為 `graphify-out/` 結構化知識圖譜，協助 AI 代理精準掌握模組相依關係、降低 Token 消耗。
- 更新圖譜：於專案根目錄執行 `.\.venv\Scripts\graphify`（或透過安裝好的虛擬環境指令）。

## 專案文件
- 拆解藍圖：[replica/recon.md](replica/recon.md)
- 功能矩陣（65 項）：[replica/features.csv](replica/features.csv)
- 完整功能分析拆解報告：[docs/feature-decomposition.md](docs/feature-decomposition.md)

## 開發進度（Replica 流程）
- [x] `/replica-recon` — 完成拆解藍圖、功能矩陣與細部功能分析
- [ ] `/replica-architect` — 技術棧、資料庫 Schema 與分階段架構設計
- [ ] `/replica-brand` & `/replica-design` — 命名、設計系統與元件規範
- [ ] `/replica-build` — 前端畫面分階段實作
- [ ] `/replica-backend` — 本機資料庫、錄音與 OpenJarvis AI 引擎整合
