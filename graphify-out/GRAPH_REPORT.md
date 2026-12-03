# Graph Report - local-notion  (2026-12-03)

## Corpus Check
- 85 files · ~92,698 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: .csv 3, (none) 2, .ini 2)

## Summary
- 1389 nodes · 4028 edges · 63 communities (55 shown, 8 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 253 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `def135e6`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Personal Notion+ 完整功能分析拆解報告
- 3. Screen-by-Screen & Component Specifications (`S01`–`S11`)
- conftest.py
- SafetyManager
- package.json
- 10. Locked REST & WebSocket API Contracts
- OpenJarvisAssistant
- UI/UX Design System & Screen Specifications (`Local Notion+`)
- app.py
- compilerOptions
- create_app
- compilerOptions
- markdown.py
- PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)
- routes_workspace.py
- project-overview.md
- tsconfig.json
- notes.md
- TASK-001.md
- test_tier1_f2_pages.py
- FtsIndex
- test_tier1_f9_openjarvis_ai.py
- test_tier1_f6_mounts.py
- DatabaseStore
- routes_ai_meetings.py
- MeetingService
- routes_phase2.py
- BlockEditor.tsx
- test_tier1_f4_search.py
- time
- Local Notion+ 專案進度紀錄與交接文件
- E2EServer
- VaultStore
- ByokCloudEngine
- VaultSecretsManager
- App.tsx
- test_tier1_f1_workspace.py
- DatabaseView.tsx
- PageSnapshot
- 模組 B｜資料庫系統 × Google Sheets 試算表引擎（Hybrid DB + Sheets）
- test_tier1_f3_databases.py
- test_tier1_f10_graph_settings.py
- phase2Blocks.tsx
- apiJson
- FormulaParser
- test_tier1_f8_meetings_glossaries.py
- test_storage_m2a.py
- MountManager
- ensure_vault_structure
- Changelog
- Local Notion+ (Personal Workspace)
- Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)
- openjarvis-and-local-vault.md
- 三、100% Local ＋ 地端資料夾雙向串接架構
- routes_health.py
- 2. Bidirectional `.md` + YAML Frontmatter <-> Block JSON Contract
- create_app
- service.py
- 7. `MountedFolder` Security, Path-Traversal Jail & 7 Document Extractors
- 9.1 OpenJarvis 1.0.4 Integration

## God Nodes (most connected - your core abstractions)
1. `ValidationError` - 65 edges
2. `SafetyManager` - 58 edges
3. `FtsIndex` - 50 edges
4. `NotFoundError` - 46 edges
5. `VaultStore` - 44 edges
6. `DatabaseStore` - 44 edges
7. `E2EServer` - 43 edges
8. `MeetingService` - 43 edges
9. `apiJson()` - 43 edges
10. `MountManager` - 41 edges

## Surprising Connections (you probably didn't know these)
- `v0.1.2 (2026-12-01)` --references--> `MountedFolder`  [INFERRED]
  CHANGELOG.md → backend/local_notion/storage/mounts.py
- `Phase 1 MVP（32 項核心功能，`33686d3`）` --references--> `WriteTokenRegistry`  [INFERRED]
  docs/PROGRESS.md → backend/local_notion/storage/watcher.py
- `8. Safety Net: `.trash/`, `PageSnapshot`, `ActionAuditLog`, and 1-Click Undo` --references--> `PageSnapshot`  [INFERRED]
  docs/storage-sync-contract.md → backend/local_notion/storage/safety.py
- `10.5 Mounted Folders (`/api/mounts`)` --references--> `MountedFolder`  [INFERRED]
  docs/storage-sync-contract.md → backend/local_notion/storage/mounts.py
- `v0.2.0 (2026-12-01) — Phase 1 MVP 正式完成` --references--> `WriteTokenRegistry`  [INFERRED]
  CHANGELOG.md → backend/local_notion/storage/watcher.py

## Import Cycles
- 3-file cycle: `frontend/src/components/BlockEditor.tsx -> frontend/src/components/phase2Blocks.tsx -> frontend/src/components/DatabaseView.tsx -> frontend/src/components/BlockEditor.tsx`

## Communities (63 total, 8 thin omitted)

### Community 0 - "Personal Notion+ 完整功能分析拆解報告"
Cohesion: 0.20
Nodes (10): A1. 基礎文字與清單區塊, A2. 技術、圖表與進階區塊, A3. 媒體、檔案與外部嵌入（Media & Embeds）, A4. 頁面外觀與多欄排版, Personal Notion+ 完整功能分析拆解報告, 建議分階段建置路線圖（Phased Build Plan）, 模組 A｜區塊編輯器與排版系統（Block Editor & Layout）, 模組 C｜會議錄音與分講者逐字稿工作坊（超越 Notion AI Meeting Notes） (+2 more)

### Community 1 - "3. Screen-by-Screen & Component Specifications (`S01`–`S11`)"
Cohesion: 0.20
Nodes (10): 3. Screen-by-Screen & Component Specifications (`S01`–`S11`), `S01` — Home / Command Dashboard (`/`), `S02` — Page & Block Editor (`/page/:id`), `S03` — Smart Table / Database View (`/db/:id`), `S04` — Meeting Recorder & Transcript Studio (`/meetings/:id`), `S05` — AI Agent Workspace & Chat (`/ai`), `S06` — Custom Agents (`/ai/agents`) & `S08` — Templates Hub (`/templates`) [Phase 2/4 Stubs], `S07` — Global Search & Quick Switcher (`Ctrl+K`) (+2 more)

### Community 2 - "conftest.py"
Cohesion: 0.13
Nodes (12): _allocate_free_port(), _http_to_ws_url(), m1_server(), _managed_server(), _read_log_tail(), seeded_mount_dir(), server_factory(), _spawn() (+4 more)

### Community 3 - "SafetyManager"
Cohesion: 0.12
Nodes (12): ConfirmationRequiredError, NotFoundError, ActionAuditEntry, _clear_readonly(), _move_tree_safe(), _rmtree_safe(), SafetyManager, TrashManifest (+4 more)

### Community 4 - "package.json"
Cohesion: 0.04
Nodes (66): dependencies, katex@^0.19.1, lowlight@^3.3.0, lucide-react@^1.86.0, mermaid@^12.4.1, react@^19.3.1, react-dom@^19.3.1, @tiptap/extension-code-block-lowlight@^3.35.1 (+58 more)

### Community 5 - "10. Locked REST & WebSocket API Contracts"
Cohesion: 0.15
Nodes (13): 10.10 AI Assistant (`/api/ai`), 10.11 Traces & Undo (`/api/traces`), 10.12 Knowledge Graph (`/api/graph`), 10.13 Settings (`/api/settings`), 10.14 WebSockets (`/ws/events`, `/ws/audio`), 10.1 Health & Workspace (`/api/health`, `/api/workspace`), 10.4 Search (`/api/search`), 10.5 Mounted Folders (`/api/mounts`) (+5 more)

### Community 6 - "OpenJarvisAssistant"
Cohesion: 0.17
Nodes (5): _audit_to_dict(), OpenJarvisAssistant, EngineRouter, AutonomyToolRegistry, VaultConfig

### Community 7 - "UI/UX Design System & Screen Specifications (`Local Notion+`)"
Cohesion: 0.14
Nodes (13): 1.1 Color Tokens (`index.css` CSS Variables), 1.2 Typography & Type Scale, 1.3 Spacing, Layout Grid & Z-Index, 1. Design Direction & Design Tokens, 2.1 `SidebarNav`, 2.2 `CommandModal` (`S07`, `Ctrl+K`), 2.3 Right Contextual Drawers (`380px` desktop / `100vw` mobile), 2. Application Shell & Global Controls (+5 more)

### Community 8 - "app.py"
Cohesion: 0.11
Nodes (6): DatabaseSummary, ConflictError, PageLockedError, PageFrontmatter, compute_file_sha256(), compute_sha256()

### Community 9 - "compilerOptions"
Cohesion: 0.10
Nodes (19): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+11 more)

### Community 10 - "create_app"
Cohesion: 0.12
Nodes (9): AppSettings, ensure_vault_structure(), test_ensure_vault_structure_creates_canonical_dirs(), test_fixtures_structural_validity(), test_health_endpoint_and_spa_fallback(), test_sqlite_fts5_support(), test_start_py_cli_parsing_and_help(), main() (+1 more)

### Community 11 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, allowImportingTsExtensions, isolatedModules, lib, module, moduleDetection, moduleResolution, noEmit (+5 more)

### Community 12 - "markdown.py"
Cohesion: 0.06
Nodes (61): AppServices, _build_services(), _unified_reindex(), _import_md(), _now_iso(), WebSocketHub, _block_plain(), blocks_plain_text() (+53 more)

### Community 13 - "PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)"
Cohesion: 0.18
Nodes (12): PageSnapshot, v0.2.0 (2026-12-01) — Phase 1 MVP 正式完成, 1.1 Feature Matrix Count Reconciliation (`69` Authoritative Rows), 1.2 Screen & Data Entity Reconciliation (`11` Screens, `14` Entities), 1. Specification Reconciliation, 2. Phase 1 MVP Vertical-Slice Inclusion Rules (Requirements R1–R5), 3. Phase 1 Vertical Slices Summary (5 Modules, 32 Features), 4. Complete 69-Row Feature Allocation Table (`replica/features.csv` L2–L70) (+4 more)

### Community 14 - "routes_workspace.py"
Cohesion: 0.15
Nodes (40): add_mount(), _build_pages_tree(), _attach(), create_database(), create_database_row(), create_page(), delete_database_row(), delete_mount_file() (+32 more)

### Community 15 - "project-overview.md"
Cohesion: 0.40
Nodes (3): Project Overview, Sprint Checklist, Weekly Sync Notes

### Community 20 - "test_tier1_f2_pages.py"
Cohesion: 0.19
Nodes (11): all_11_inline_marks_payload(), all_20_block_types_payload(), assert_error_envelope(), _text_run(), _collect_block_types(), test_create_and_roundtrip_all_20_block_types(), test_external_pure_gfm_without_frontmatter_resilience(), test_list_and_get_seeded_pages_with_backlinks() (+3 more)

### Community 21 - "FtsIndex"
Cohesion: 0.09
Nodes (10): _file_sha256(), FtsIndex, normalize_sync_path(), sanitize_fts_query(), _utc_now_iso(), should_ignore_path(), _utc_now_iso(), _VaultEventHandler (+2 more)

### Community 22 - "test_tier1_f9_openjarvis_ai.py"
Cohesion: 0.44
Nodes (5): test_ai_chat_with_mentions_and_graphrag_citations(), test_ai_status_mock_mode(), test_autonomy_l2_queues_approval_and_approve_executes(), test_autonomy_l3_executes_with_trace_and_one_click_undo(), test_inline_ai_rewrite_and_mermaid_on_page()

### Community 23 - "test_tier1_f6_mounts.py"
Cohesion: 0.15
Nodes (10): create_sample_docx(), create_sample_pdf(), create_sample_pptx(), create_sample_xlsx(), _pdf_escape(), test_detach_mount_preserves_files_on_disk(), test_mount_read_write_folder_lists_and_reads_files(), test_mounted_files_indexed_in_fts5_search() (+2 more)

### Community 24 - "DatabaseStore"
Cohesion: 0.13
Nodes (5): GraphifyService, DatabaseStore, _default_columns(), _default_views(), now_iso()

### Community 26 - "routes_ai_meetings.py"
Cohesion: 0.16
Nodes (36): activate_glossary(), ai_chat(), create_glossary(), create_meeting(), decide_ai_approval(), delete_byok_key(), delete_glossary(), get_ai_status() (+28 more)

### Community 27 - "MeetingService"
Cohesion: 0.06
Nodes (18): DatabasesSheetsTool, GraphifyKgTool, LocalFsTool, MeetingsAudioTool, SchedulerCronTool, ShellPythonTool, WorkspaceNotesTool, WorkspaceToolBase (+10 more)

### Community 28 - "routes_phase2.py"
Cohesion: 0.11
Nodes (23): apply_template(), backup_workspace_zip(), BookmarkRequest, _build_minimal_pdf(), _content_disposition(), export_database(), export_page(), fetch_bookmark_metadata() (+15 more)

### Community 29 - "BlockEditor.tsx"
Cohesion: 0.06
Nodes (28): InlineRun, BlockEditor(), CalloutNode, CODE_LANGUAGES, EnhancedCodeBlock, extraTableCellAttrs, lowlight, MediaBlockNode (+20 more)

### Community 30 - "test_tier1_f4_search.py"
Cohesion: 0.44
Nodes (5): test_search_filter_by_doc_type_db_row(), test_search_newly_created_page_immediately_indexed(), test_search_seeded_pages_by_title_and_body(), test_search_unicode_cjk_and_limit(), test_search_with_graph_flag_augments_results()

### Community 32 - "time"
Cohesion: 0.25
Nodes (9): _wait_until(), collect_ws_events(), wait_until(), ws_events_session(), test_app_write_suppresses_echo_no_external_ws_event(), test_watcher_ignores_tmp_and_office_lock_files(), test_ws_events_external_file_created_indexes_and_broadcasts(), test_ws_events_external_file_deleted_unindexes_page() (+1 more)

### Community 33 - "Local Notion+ 專案進度紀錄與交接文件"
Cohesion: 0.25
Nodes (7): 1. 目前已完成項目（Done & Verified）, 2. 驗證紀錄與執行環境, 3. 產品對焦決策：雙軌表格架構（2026-12-03）, 4. 下一步建議選項（新對話可直接挑選）, Local Notion+ 專案進度紀錄與交接文件, Phase 1 MVP（32 項核心功能，`33686d3`）, UI/UX 第一輪大升級（`943b500` → `6c3ea7f` → `ebaacfe`）

### Community 34 - "E2EServer"
Cohesion: 0.16
Nodes (10): api_client(), E2EServer, fresh_server(), live_server(), m1_client(), test_delete_page_moves_to_trash_with_manifest(), test_page_edit_creates_snapshot_and_unified_diff(), test_purge_trash_with_confirm_true_removes_permanently() (+2 more)

### Community 35 - "VaultStore"
Cohesion: 0.16
Nodes (8): _get_vault_lock(), VaultStore, test_atomic_write_and_watcher_echo_suppression(), test_vault_store_concurrent_identical_title_creates(), create_via_fresh_store(), test_vault_store_crud_lock_hierarchy_and_backlinks(), test_vault_store_fixture_backlinks_and_word_count(), test_watcher_external_edit_debounce_presync_snapshot_and_ignore()

### Community 37 - "VaultSecretsManager"
Cohesion: 0.19
Nodes (3): MockInferenceEngine, VaultSecretsManager, test_mock_inference_engine_and_per_vault_secrets()

### Community 38 - "App.tsx"
Cohesion: 0.08
Nodes (29): 10.2 Pages (`/api/pages`), BlockItem, DbView, HealthStatus, PageDetail, PageSummary, WorkspaceSummary, App() (+21 more)

### Community 39 - "test_tier1_f1_workspace.py"
Cohesion: 0.33
Nodes (6): test_api_and_ws_unknown_routes_return_json_404_envelope(), test_fresh_vault_bootstrap_structure_and_zero_plaintext_keys(), test_health_reports_ok_and_versions(), test_seeded_workspace_summary_and_sidebar_tree(), test_spa_root_and_screen_routes_serve_html_and_assets(), test_workspace_reindex_rebuilds_from_disk()

### Community 40 - "DatabaseView.tsx"
Cohesion: 0.22
Nodes (10): DatabaseSchema, DbColumn, getColumnOptions(), getConditionalClass(), incrementFillValue(), isRowDone(), OPTION_COLOR_CLASS, Props (+2 more)

### Community 41 - "PageSnapshot"
Cohesion: 0.15
Nodes (12): 1.1 `.local-notion/config.json` Schema, 1.2 Per-Vault Encrypted Secrets (`secrets.enc` + `.vault_key`), 1. Canonical Disk Vault Layout (`LocalNotionVault/`), 3.1 `_schema.json`, 3.2 All 11 Phase 1 Property Types & `data.csv` Serialization, 3.3 Compound AND/OR Filter AST, `rows/<row_id>.md`, and `RowDetailDrawer`, 3. Hybrid Database Schema (`databases/<db_id>/`), 4. Meetings Schema (`meetings/<YYYY-MM-DD_slug>/`) (+4 more)

### Community 42 - "模組 B｜資料庫系統 × Google Sheets 試算表引擎（Hybrid DB + Sheets）"
Cohesion: 0.40
Nodes (5): B1. Google Sheets 級試算表操作體驗（超越 Notion）, B2. 完整 Notion 欄位型態（Properties）, B3. 完整多視圖系統（Views）, B4. 資料庫進階互動, 模組 B｜資料庫系統 × Google Sheets 試算表引擎（Hybrid DB + Sheets）

### Community 43 - "test_tier1_f3_databases.py"
Cohesion: 0.30
Nodes (6): all_11_db_property_columns(), test_create_database_with_all_11_property_types(), test_list_and_get_seeded_database_views(), test_row_crud_and_bidirectional_page_title_sync(), test_schema_compound_filter_sort_and_csv_export(), test_tsv_paste_expands_rows_and_adds_select_options()

### Community 44 - "test_tier1_f10_graph_settings.py"
Cohesion: 0.33
Nodes (6): test_audio_devices_and_ui_stub_routes(), test_byok_keys_encrypted_lifecycle_never_exposed(), test_frontend_vitest_and_dist_build_integrity(), test_graph_query_and_shortest_path(), test_graph_rebuild_and_get_graph(), test_settings_get_and_update_autonomy_ui()

### Community 45 - "phase2Blocks.tsx"
Cohesion: 0.11
Nodes (15): ActionButtonNode, ActionButtonNodeView(), runAction(), BookmarkBlockNode, BookmarkNodeView(), ColumnsBlockNode, ColumnsNodeView(), EmbedBlockNode (+7 more)

### Community 46 - "apiJson"
Cohesion: 0.12
Nodes (32): apiJson(), AiChatScreen(), handleDecision(), handleUndo(), loadStatusAndTraces(), sendPrompt(), reload(), TrashAndHistoryScreen() (+24 more)

### Community 47 - "FormulaParser"
Cohesion: 0.23
Nodes (11): 10.3 Databases (`/api/databases`), DatabaseRow, computeColumnSummary(), evaluateFormula(), FormulaParser, isNumericString(), matchCriteria(), Token (+3 more)

### Community 48 - "test_tier1_f8_meetings_glossaries.py"
Cohesion: 0.42
Nodes (6): _create_and_upload_sample_meeting(), test_batch_speaker_rename_updates_meta_transcript_and_snapshot(), test_create_meeting_upload_wav_locks_readonly_and_range_stream(), test_glossary_crud_and_activate(), test_summarize_and_push_action_items_to_database(), test_transcribe_meeting_mock_ai_writes_transcript_and_fts()

### Community 49 - "test_storage_m2a.py"
Cohesion: 0.14
Nodes (10): PathSecurityError, _assert_not_sensitive(), _decode_text_bytes(), _dynamic_os_prefixes(), extract_text(), _utc_now_iso(), validate_mount_root(), _build_minimal_pdf_bytes() (+2 more)

### Community 50 - "MountManager"
Cohesion: 0.21
Nodes (7): MountReadOnlyError, _mount_file_id(), MountedFolder, MountManager, validate_mount_subpath(), test_mount_read_only_vs_read_write_and_non_destructive_detach(), test_mount_trailing_dot_space_sensitive_bypass_rejected()

### Community 51 - "ensure_vault_structure"
Cohesion: 0.24
Nodes (4): atomic_write_bytes(), atomic_write_text(), WriteTokenRegistry, Implement SQLite FTS5 & watchdog sync

### Community 52 - "Changelog"
Cohesion: 0.25
Nodes (8): Changelog, v0.1.0 (2026-12-01), v0.1.1 (2026-12-01), v0.1.2 (2026-12-01), v0.1.3 (2026-12-01), v0.2.1 (2026-12-03) — Obsidian 四區工作區、MUJI 無印配色與 Notion 級 TipTap 編輯器升級, v0.3.0 (2026-12-03) — Phase 2 全數完工（17/17）＋ 雙軌表格與全文字區塊精修, v0.3.1 (2026-12-03) — 全站 11 畫面 QA 品質檢測與 P1/P2 細節修復

### Community 53 - "Local Notion+ (Personal Workspace)"
Cohesion: 0.33
Nodes (6): Local Notion+ (Personal Workspace), 專案文件, 快速啟動（Windows 本機 Web App）, 自動化測試指令, 開發輔助工具與已驗證核心引擎, 開發進度（Phase 1 MVP ✅ 已完成）

### Community 54 - "Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)"
Cohesion: 0.20
Nodes (10): Components, Core loop, Feature matrix, Flows, Inferred data model, Out of scope (cannot or should not be cloned), Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App), Screens (+2 more)

### Community 55 - "openjarvis-and-local-vault.md"
Cohesion: 0.25
Nodes (4): OpenJarvis 個人助理角色、權限矩陣與 100% 地端資料夾串接架構, 一、OpenJarvis 的角色定位, 三段式自主授權模式（Autonomy Levels）, 二、OpenJarvis 權限矩陣（最大權限設計）

### Community 56 - "三、100% Local ＋ 地端資料夾雙向串接架構"
Cohesion: 0.50
Nodes (4): 1. 雙層儲存原則：Folder as Source of Truth ＋ SQLite 索引, 2. 主工作區資料夾結構（Vault Layout）, 3. 外部本機資料夾直接掛載（Mounted Local Folders）, 三、100% Local ＋ 地端資料夾雙向串接架構

### Community 57 - "routes_health.py"
Cohesion: 0.16
Nodes (6): get_health(), _safe_version(), ErrorDetail, ErrorResponse, HealthResponse, check_fts5_support()

### Community 58 - "2. Bidirectional `.md` + YAML Frontmatter <-> Block JSON Contract"
Cohesion: 0.33
Nodes (6): 2.1 YAML Frontmatter Schema, 2.2 Canonical Block JSON Object, 2.3 All 16 Phase 1 Block Types — Bidirectional Mapping, 2.4 All 11 Inline Marks & Mentions — Bidirectional Mapping, 2.5 External Markdown Resilience Rule, 2. Bidirectional `.md` + YAML Frontmatter <-> Block JSON Contract

### Community 60 - "service.py"
Cohesion: 0.31
Nodes (5): apply_glossary_to_text(), _fmt_hhmmss(), format_transcript_markdown(), run_mock_diarization(), run_mock_summary()

### Community 61 - "7. `MountedFolder` Security, Path-Traversal Jail & 7 Document Extractors"
Cohesion: 0.50
Nodes (4): 7.1 Path-Traversal Jail, 7.2 Access Modes (`read_write` vs `read_only`), 7.3 Seven Document Extractors, 7. `MountedFolder` Security, Path-Traversal Jail & 7 Document Extractors

### Community 62 - "9.1 OpenJarvis 1.0.4 Integration"
Cohesion: 0.67
Nodes (3): 9.1 OpenJarvis 1.0.4 Integration, 9.2 Graphify 0.9.124 Integration, 9. Official `openjarvis 1.0.4` & `graphifyy 0.9.124` Integration Contracts

## Knowledge Gaps
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `DatabaseRow` connect `FormulaParser` to `DatabaseView.tsx`, `PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)`, `App.tsx`?**
  _High betweenness centrality (0.244) - this node is a cross-community bridge._
- **Are the 14 inferred relationships involving `ValidationError` (e.g. with `OpenJarvisAssistant` and `AutonomyToolRegistry`) actually correct?**
  _`ValidationError` has 14 INFERRED edges - model-reasoned connections that need verification._
- **Should `conftest.py` be split into smaller, more focused modules?**
  _Cohesion score 0.13 - nodes in this community are weakly interconnected._
- **Why does `1.2 Screen & Data Entity Reconciliation (`11` Screens, `14` Entities)` connect `PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)` to `MountManager`, `FormulaParser`?**
  _High betweenness centrality (0.242) - this node is a cross-community bridge._
- **Are the 12 inferred relationships involving `SafetyManager` (e.g. with `OpenJarvisAssistant` and `AutonomyToolRegistry`) actually correct?**
  _`SafetyManager` has 12 INFERRED edges - model-reasoned connections that need verification._
- **Should `SafetyManager` be split into smaller, more focused modules?**
  _Cohesion score 0.1226215644820296 - nodes in this community are weakly interconnected._
- **Why does `PageSnapshot` connect `PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)` to `SafetyManager`, `app.py`, `PageSnapshot`, `openjarvis-and-local-vault.md`, `9.1 OpenJarvis 1.0.4 Integration`?**
  _High betweenness centrality (0.185) - this node is a cross-community bridge._