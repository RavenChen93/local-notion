# Changelog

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
