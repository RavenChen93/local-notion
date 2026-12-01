# Changelog

## v0.1.1 (2026-12-01)
- 導入 **Graphify（`graphifyy`）** 至開發流程與產品架構：
  - 開發端：於 `.venv` 安裝 `graphifyy` 並建立專案知識圖譜，輔助 AI 追蹤架構與模組相依。
  - 產品端：更新 `docs/feature-decomposition.md`、`replica/recon.md`（新增畫面 `S11` 與 `KnowledgeGraph` 實體）與 `replica/features.csv`，將全工作區 AI 檢索升級為 **Graphify GraphRAG**，並將互動知識圖譜視圖提升為 `Should`（Phase 2）。

## v0.1.0 (2026-12-01)
- 初始化獨立專案資料夾 `local-notion` 與 Git 版本控制。
- 完成 `/replica-recon` 拆解藍圖（`replica/recon.md`）、65 項細部功能矩陣（`replica/features.csv`）與完整功能分析拆解報告（`docs/feature-decomposition.md`）。
- 納入三大升級模組：Google Sheets 表格引擎、Windows 系統音訊＋分講者會議錄音工作坊、OpenJarvis 本地優先 AI 代理架構。
