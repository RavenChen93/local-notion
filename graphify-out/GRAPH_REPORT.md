# Graph Report - local-notion  (2026-12-01)

## Corpus Check
- 52 files · ~18,070 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: .csv 3, (none) 2)

## Summary
- 401 nodes · 527 edges · 20 communities (14 shown, 6 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 9 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `315315c1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)
- pathlib
- Personal Notion+ 完整功能分析拆解報告
- test_scaffold.py
- package.json
- 10. Locked REST & WebSocket API Contracts
- MockInferenceEngine
- 3. Screen-by-Screen & Component Specifications (`S01`–`S11`)
- app.py
- compilerOptions
- WriteTokenRegistry
- compilerOptions
- graphify_service.py
- PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)
- VaultStore
- project-overview.md
- tsconfig.json
- notes.md
- TASK-001.md

## God Nodes (most connected - your core abstractions)
1. `compilerOptions` - 18 edges
2. `10. Locked REST & WebSocket API Contracts` - 15 edges
3. `MockInferenceEngine` - 12 edges
4. `compilerOptions` - 12 edges
5. `ensure_vault_structure()` - 11 edges
6. `Local Storage, Bidirectional Sync, OpenJarvis/Graphify & API Contract (`Local Notion+`)` - 11 edges
7. `3. Screen-by-Screen & Component Specifications (`S01`–`S11`)` - 11 edges
8. `create_app()` - 10 edges
9. `Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)` - 10 edges
10. `VaultSecretsManager` - 9 edges

## Surprising Connections (you probably didn't know these)
- `6. Bidirectional `watchdog` Sync & Echo-Suppression Protocol` --references--> `WriteTokenRegistry`  [INFERRED]
  docs/storage-sync-contract.md → backend/local_notion/storage/watcher.py
- `Implement SQLite FTS5 & watchdog sync` --references--> `WriteTokenRegistry`  [INFERRED]
  tests/fixtures/vault/databases/project_tasks/rows/TASK-002.md → backend/local_notion/storage/watcher.py
- `main()` --calls--> `create_app()`  [EXTRACTED]
  start.py → backend/local_notion/api/app.py
- `main()` --uses--> `AppSettings`  [INFERRED]
  start.py → backend/local_notion/config.py
- `main()` --calls--> `ensure_vault_structure()`  [EXTRACTED]
  start.py → backend/local_notion/config.py

## Import Cycles
- None detected.

## Communities (20 total, 6 thin omitted)

### Community 0 - "Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)"
Cohesion: 0.06
Nodes (27): Changelog, v0.1.0 (2026-12-01), v0.1.1 (2026-12-01), v0.1.2 (2026-12-01), v0.1.3 (2026-12-01), 1. 雙層儲存原則：Folder as Source of Truth ＋ SQLite 索引, 2. 主工作區資料夾結構（Vault Layout）, 3. 外部本機資料夾直接掛載（Mounted Local Folders） (+19 more)

### Community 1 - "pathlib"
Cohesion: 0.05
Nodes (9): AudioCaptureBackend, MeetingService, TranscriptionService, DatabaseStore, DatabaseSummary, validate_mount_subpath(), SafetyManager, TrashManifest (+1 more)

### Community 2 - "Personal Notion+ 完整功能分析拆解報告"
Cohesion: 0.13
Nodes (15): A1. 基礎文字與清單區塊, A2. 技術、圖表與進階區塊, A3. 媒體、檔案與外部嵌入（Media & Embeds）, A4. 頁面外觀與多欄排版, B1. Google Sheets 級試算表操作體驗（超越 Notion）, B2. 完整 Notion 欄位型態（Properties）, B3. 完整多視圖系統（Views）, B4. 資料庫進階互動 (+7 more)

### Community 3 - "test_scaffold.py"
Cohesion: 0.08
Nodes (14): AIRoutingConfig, AppSettings, AudioConfig, ensure_vault_structure(), UIConfig, VaultConfig, check_fts5_support(), test_ensure_vault_structure_creates_canonical_dirs() (+6 more)

### Community 4 - "package.json"
Cohesion: 0.06
Nodes (39): dependencies, react@^19.3.1, react-dom@^19.3.1, devDependencies, happy-dom@^21.0.4, @testing-library/jest-dom@^6.6.3, @testing-library/react@^16.3.3, @testing-library/user-event@^14.6.13 (+31 more)

### Community 5 - "10. Locked REST & WebSocket API Contracts"
Cohesion: 0.05
Nodes (39): 10.10 AI Assistant (`/api/ai`), 10.11 Traces & Undo (`/api/traces`), 10.12 Knowledge Graph (`/api/graph`), 10.13 Settings (`/api/settings`), 10.14 WebSockets (`/ws/events`, `/ws/audio`), 10.1 Health & Workspace (`/api/health`, `/api/workspace`), 10.2 Pages (`/api/pages`), 10.3 Databases (`/api/databases`) (+31 more)

### Community 6 - "MockInferenceEngine"
Cohesion: 0.10
Nodes (5): LocalNotionAgentRunner, MockInferenceEngine, VaultSecretsManager, test_mock_inference_engine_and_per_vault_secrets(), 9.1 OpenJarvis 1.0.4 Integration

### Community 7 - "3. Screen-by-Screen & Component Specifications (`S01`–`S11`)"
Cohesion: 0.08
Nodes (24): 1.1 Color Tokens (`index.css` CSS Variables), 1.2 Typography & Type Scale, 1.3 Spacing, Layout Grid & Z-Index, 1. Design Direction & Design Tokens, 2.1 `SidebarNav`, 2.2 `CommandModal` (`S07`, `Ctrl+K`), 2.3 Right Contextual Drawers (`380px` desktop / `100vw` mobile), 2. Application Shell & Global Controls (+16 more)

### Community 8 - "app.py"
Cohesion: 0.12
Nodes (6): create_app(), get_health(), _safe_version(), ErrorDetail, ErrorResponse, HealthResponse

### Community 9 - "compilerOptions"
Cohesion: 0.10
Nodes (19): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+11 more)

### Community 10 - "WriteTokenRegistry"
Cohesion: 0.16
Nodes (4): VaultWatcher, WriteTokenRegistry, 6. Bidirectional `watchdog` Sync & Echo-Suppression Protocol, Implement SQLite FTS5 & watchdog sync

### Community 11 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, allowImportingTsExtensions, isolatedModules, lib, module, moduleDetection, moduleResolution, noEmit (+5 more)

### Community 13 - "PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)"
Cohesion: 0.22
Nodes (8): 1.1 Feature Matrix Count Reconciliation (`69` Authoritative Rows), 1.2 Screen & Data Entity Reconciliation (`11` Screens, `14` Entities), 1. Specification Reconciliation, 2. Phase 1 MVP Vertical-Slice Inclusion Rules (Requirements R1–R5), 3. Phase 1 Vertical Slices Summary (5 Modules, 32 Features), 4. Complete 69-Row Feature Allocation Table (`replica/features.csv` L2–L70), 5. Allocation Summary Check, PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)

### Community 15 - "project-overview.md"
Cohesion: 0.40
Nodes (3): Project Overview, Sprint Checklist, Weekly Sync Notes

## Knowledge Gaps
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Local Storage, Bidirectional Sync, OpenJarvis/Graphify & API Contract (`Local Notion+`)` connect `10. Locked REST & WebSocket API Contracts` to `WriteTokenRegistry`?**
  _High betweenness centrality (0.095) - this node is a cross-community bridge._
- **Should `Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)` be split into smaller, more focused modules?**
  _Cohesion score 0.06451612903225806 - nodes in this community are weakly interconnected._
- **Why does `6. Bidirectional `watchdog` Sync & Echo-Suppression Protocol` connect `WriteTokenRegistry` to `10. Locked REST & WebSocket API Contracts`?**
  _High betweenness centrality (0.067) - this node is a cross-community bridge._
- **Should `pathlib` be split into smaller, more focused modules?**
  _Cohesion score 0.05203619909502263 - nodes in this community are weakly interconnected._
- **Should `Personal Notion+ 完整功能分析拆解報告` be split into smaller, more focused modules?**
  _Cohesion score 0.13333333333333333 - nodes in this community are weakly interconnected._
- **Should `test_scaffold.py` be split into smaller, more focused modules?**
  _Cohesion score 0.07624113475177305 - nodes in this community are weakly interconnected._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.06183574879227053 - nodes in this community are weakly interconnected._