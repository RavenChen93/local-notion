# Graph Report - local-notion  (2026-12-04)

## Corpus Check
- 99 files · ~118,722 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: .csv 3, (none) 2, .ini 2)

## Summary
- 1606 nodes · 4656 edges · 79 communities (64 shown, 15 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 251 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f173670b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Personal Notion+ 完整功能分析拆解報告
- routes_phase2.py
- conftest.py
- SafetyManager
- devDependencies
- 10. Locked REST & WebSocket API Contracts
- engine.py
- 3. Screen-by-Screen & Component Specifications (`S01`–`S11`)
- app.py
- compilerOptions
- DatabaseView.tsx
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
- test_tier1_f4_search.py
- test_tier1_f6_mounts.py
- DatabaseStore
- routes_ai_meetings.py
- MeetingService
- AppSettings
- BlockEditor.tsx
- GraphExplorerV2.tsx
- agent.py
- time
- Local Notion+ 專案進度紀錄與交接文件
- test_tier1_f7_safety_trash_snapshots.py
- Local Notion+ (Personal Workspace)
- Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)
- WriteTokenRegistry
- App.tsx
- test_tier1_f1_workspace.py
- OpenJarvis 個人助理角色、權限矩陣與 100% 地端資料夾串接架構
- Local Storage, Bidirectional Sync, OpenJarvis/Graphify & API Contract (`Local Notion+`)
- DatabasePhase3Views.tsx
- test_tier1_f3_databases.py
- test_tier1_f10_graph_settings.py
- phase2Blocks.tsx
- apiJson
- FormulaParser
- test_tier1_f8_meetings_glossaries.py
- 2. Bidirectional `.md` + YAML Frontmatter <-> Block JSON Contract
- test_storage_m2a.py
- test_phase3.py
- Changelog
- ValidationError
- Local Notion+ v1.1.0 UX 重設計規格書（方案 A）
- AgentsStudio
- StorageError
- routes_phase3.py
- MountSidebarTree.tsx
- test_ux_v11.py
- WebSocketHub
- vitest
- MeetingStudio
- _client
- dependencies
- routes_health.py
- BaseModel
- create_app
- package.json
- @testing-library/jest-dom
- @tiptap/starter-kit
- Review Focus
- scripts
- 3. Hybrid Database Schema (`databases/<db_id>/`)
- 7. `MountedFolder` Security, Path-Traversal Jail & 7 Document Extractors
- lowlight
- @tiptap/extension-placeholder
- @tiptap/extension-task-item
- @tiptap/pm@^3.35.1

## God Nodes (most connected - your core abstractions)
1. `ValidationError` - 71 edges
2. `apiJson()` - 61 edges
3. `SafetyManager` - 59 edges
4. `DatabaseStore` - 53 edges
5. `NotFoundError` - 52 edges
6. `FtsIndex` - 49 edges
7. `VaultStore` - 44 edges
8. `E2EServer` - 43 edges
9. `MountManager` - 41 edges
10. `_svc()` - 40 edges

## Surprising Connections (you probably didn't know these)
- `v1.1.0 (2026-12-04) — UX 全面重設計（方案 A）：掛載資料夾原地編輯、Graphify 專案關聯探索器與全站無印統一` --references--> `SafetyManager`  [INFERRED]
  CHANGELOG.md → backend/local_notion/storage/safety.py
- `v0.1.2 (2026-12-01)` --references--> `MountedFolder`  [INFERRED]
  CHANGELOG.md → backend/local_notion/storage/mounts.py
- `Phase 1 MVP（32 項核心功能，`33686d3`）` --references--> `WriteTokenRegistry`  [INFERRED]
  docs/PROGRESS.md → backend/local_notion/storage/watcher.py
- `2. Phase 1 MVP Vertical-Slice Inclusion Rules (Requirements R1–R5)` --references--> `PageSnapshot`  [INFERRED]
  docs/pdm-phase1-scope.md → backend/local_notion/storage/safety.py
- `10.5 Mounted Folders (`/api/mounts`)` --references--> `MountedFolder`  [INFERRED]
  docs/storage-sync-contract.md → backend/local_notion/storage/mounts.py

## Import Cycles
- 3-file cycle: `frontend/src/components/BlockEditor.tsx -> frontend/src/components/phase2Blocks.tsx -> frontend/src/components/DatabaseView.tsx -> frontend/src/components/BlockEditor.tsx`

## Communities (79 total, 15 thin omitted)

### Community 0 - "Personal Notion+ 完整功能分析拆解報告"
Cohesion: 0.13
Nodes (15): A1. 基礎文字與清單區塊, A2. 技術、圖表與進階區塊, A3. 媒體、檔案與外部嵌入（Media & Embeds）, A4. 頁面外觀與多欄排版, B1. Google Sheets 級試算表操作體驗（超越 Notion）, B2. 完整 Notion 欄位型態（Properties）, B3. 完整多視圖系統（Views）, B4. 資料庫進階互動 (+7 more)

### Community 1 - "routes_phase2.py"
Cohesion: 0.07
Nodes (53): apply_template(), backup_workspace_zip(), BookmarkRequest, _build_minimal_pdf(), _content_disposition(), export_database(), export_page(), fetch_bookmark_metadata() (+45 more)

### Community 2 - "conftest.py"
Cohesion: 0.10
Nodes (17): _allocate_free_port(), api_client(), E2EServer, fresh_server(), _http_to_ws_url(), live_server(), m1_client(), m1_server() (+9 more)

### Community 3 - "SafetyManager"
Cohesion: 0.12
Nodes (13): ConfirmationRequiredError, ConflictError, NotFoundError, ActionAuditEntry, _clear_readonly(), _move_tree_safe(), _rmtree_safe(), SafetyManager (+5 more)

### Community 4 - "devDependencies"
Cohesion: 0.15
Nodes (13): devDependencies, happy-dom@^21.0.4, @testing-library/user-event@^14.6.13, @types/react@^19.1.0, @types/react-dom@^19.1.0, typescript@^5.8.0, vite@^8.4.0, happy-dom (+5 more)

### Community 5 - "10. Locked REST & WebSocket API Contracts"
Cohesion: 0.15
Nodes (13): 10.10 AI Assistant (`/api/ai`), 10.11 Traces & Undo (`/api/traces`), 10.12 Knowledge Graph (`/api/graph`), 10.13 Settings (`/api/settings`), 10.14 WebSockets (`/ws/events`, `/ws/audio`), 10.1 Health & Workspace (`/api/health`, `/api/workspace`), 10.4 Search (`/api/search`), 10.5 Mounted Folders (`/api/mounts`) (+5 more)

### Community 6 - "engine.py"
Cohesion: 0.05
Nodes (15): _audit_to_dict(), OpenJarvisAssistant, ByokCloudEngine, EngineRouter, MockInferenceEngine, OllamaHttpEngine, VaultSecretsManager, test_ensure_vault_structure_creates_canonical_dirs() (+7 more)

### Community 7 - "3. Screen-by-Screen & Component Specifications (`S01`–`S11`)"
Cohesion: 0.08
Nodes (23): 1.1 Color Tokens (`index.css` CSS Variables), 1.2 Typography & Type Scale, 1.3 Spacing, Layout Grid & Z-Index, 1. Design Direction & Design Tokens, 2.1 `SidebarNav`, 2.2 `CommandModal` (`S07`, `Ctrl+K`), 2.3 Right Contextual Drawers (`380px` desktop / `100vw` mobile), 2. Application Shell & Global Controls (+15 more)

### Community 8 - "app.py"
Cohesion: 0.09
Nodes (7): DatabaseSummary, PageLockedError, PageFrontmatter, atomic_write_bytes(), compute_file_sha256(), compute_sha256(), should_ignore_path()

### Community 9 - "compilerOptions"
Cohesion: 0.10
Nodes (19): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+11 more)

### Community 10 - "DatabaseView.tsx"
Cohesion: 0.12
Nodes (18): @testing-library/react@^16.3.3, DbColumn, DatabaseChartView(), DatabaseFormView(), getColumnOptions(), getConditionalClass(), incrementFillValue(), isRowDone() (+10 more)

### Community 11 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, allowImportingTsExtensions, isolatedModules, lib, module, moduleDetection, moduleResolution, noEmit (+5 more)

### Community 12 - "markdown.py"
Cohesion: 0.06
Nodes (65): AppServices, _build_services(), _unified_reindex(), _import_md(), _block_plain(), blocks_plain_text(), _collect_children(), _comment() (+57 more)

### Community 13 - "PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)"
Cohesion: 0.22
Nodes (8): 1.1 Feature Matrix Count Reconciliation (`69` Authoritative Rows), 1.2 Screen & Data Entity Reconciliation (`11` Screens, `14` Entities), 1. Specification Reconciliation, 2. Phase 1 MVP Vertical-Slice Inclusion Rules (Requirements R1–R5), 3. Phase 1 Vertical Slices Summary (5 Modules, 32 Features), 4. Complete 69-Row Feature Allocation Table (`replica/features.csv` L2–L70), 5. Allocation Summary Check, PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)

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
Cohesion: 0.08
Nodes (12): _file_sha256(), FtsIndex, normalize_sync_path(), sanitize_fts_query(), _utc_now_iso(), _utc_now_iso(), _VaultEventHandler, VaultWatcher (+4 more)

### Community 22 - "test_tier1_f4_search.py"
Cohesion: 0.21
Nodes (10): test_search_filter_by_doc_type_db_row(), test_search_newly_created_page_immediately_indexed(), test_search_seeded_pages_by_title_and_body(), test_search_unicode_cjk_and_limit(), test_search_with_graph_flag_augments_results(), test_ai_chat_with_mentions_and_graphrag_citations(), test_ai_status_mock_mode(), test_autonomy_l2_queues_approval_and_approve_executes() (+2 more)

### Community 23 - "test_tier1_f6_mounts.py"
Cohesion: 0.15
Nodes (10): create_sample_docx(), create_sample_pdf(), create_sample_pptx(), create_sample_xlsx(), _pdf_escape(), test_detach_mount_preserves_files_on_disk(), test_mount_read_write_folder_lists_and_reads_files(), test_mounted_files_indexed_in_fts5_search() (+2 more)

### Community 24 - "DatabaseStore"
Cohesion: 0.11
Nodes (5): GraphifyService, DatabaseStore, _default_columns(), _default_views(), now_iso()

### Community 26 - "routes_ai_meetings.py"
Cohesion: 0.19
Nodes (34): activate_glossary(), ai_chat(), create_glossary(), create_meeting(), decide_ai_approval(), delete_byok_key(), delete_glossary(), get_ai_status() (+26 more)

### Community 28 - "AppSettings"
Cohesion: 0.23
Nodes (6): _cron_matches_now(), AppSettings, _client(), test_phase4_custom_agents_triggers_and_telemetry(), test_phase4_global_quick_capture_and_hotkey_script(), test_phase4_local_whisper_offline_fallback()

### Community 29 - "BlockEditor.tsx"
Cohesion: 0.06
Nodes (30): BlockItem, InlineRun, BlockEditor(), BlockEditorProps, CalloutNode, CODE_LANGUAGES, EnhancedCodeBlock, extraTableCellAttrs (+22 more)

### Community 30 - "GraphExplorerV2.tsx"
Cohesion: 0.23
Nodes (9): GraphEdge, GraphExplorerV2(), GraphNode, inferKind(), inferRoute(), KIND_META, KindIcon(), NodeKind (+1 more)

### Community 31 - "agent.py"
Cohesion: 0.11
Nodes (9): AutonomyToolRegistry, AudioRecorderManager, apply_glossary_to_text(), detect_local_whisper_status(), _fmt_hhmmss(), format_transcript_markdown(), run_local_whisper_transcription(), run_mock_diarization() (+1 more)

### Community 32 - "time"
Cohesion: 0.27
Nodes (8): collect_ws_events(), wait_until(), ws_events_session(), test_app_write_suppresses_echo_no_external_ws_event(), test_watcher_ignores_tmp_and_office_lock_files(), test_ws_events_external_file_created_indexes_and_broadcasts(), test_ws_events_external_file_deleted_unindexes_page(), test_ws_events_external_file_modified_creates_snapshot_and_updates()

### Community 33 - "Local Notion+ 專案進度紀錄與交接文件"
Cohesion: 0.25
Nodes (7): 1. 目前已完成項目（Done & Verified）, 2. 驗證紀錄與執行環境, 3. 產品對焦決策：雙軌表格架構（2026-12-03）, 4. 下一步建議選項（新對話可直接挑選）, Local Notion+ 專案進度紀錄與交接文件, Phase 1 MVP（32 項核心功能，`33686d3`）, UI/UX 第一輪大升級（`943b500` → `6c3ea7f` → `ebaacfe`）

### Community 34 - "test_tier1_f7_safety_trash_snapshots.py"
Cohesion: 0.44
Nodes (5): test_delete_page_moves_to_trash_with_manifest(), test_page_edit_creates_snapshot_and_unified_diff(), test_purge_trash_with_confirm_true_removes_permanently(), test_restore_from_trash_recreates_file_and_index(), test_snapshot_restore_reverts_content_and_creates_safety_snapshot()

### Community 35 - "Local Notion+ (Personal Workspace)"
Cohesion: 0.20
Nodes (6): Local Notion+ (Personal Workspace), 專案文件, 快速啟動（Windows 本機 Web App）, 自動化測試指令, 開發輔助工具與已驗證核心引擎, 開發進度（Phase 1 MVP ✅ 已完成）

### Community 36 - "Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)"
Cohesion: 0.20
Nodes (10): Components, Core loop, Feature matrix, Flows, Inferred data model, Out of scope (cannot or should not be cloned), Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App), Screens (+2 more)

### Community 38 - "App.tsx"
Cohesion: 0.07
Nodes (26): 10.2 Pages (`/api/pages`), 10.3 Databases (`/api/databases`), PageDetail, PageSummary, App(), startSidebarResize(), flattenPages(), LoadState (+18 more)

### Community 39 - "test_tier1_f1_workspace.py"
Cohesion: 0.33
Nodes (6): test_api_and_ws_unknown_routes_return_json_404_envelope(), test_fresh_vault_bootstrap_structure_and_zero_plaintext_keys(), test_health_reports_ok_and_versions(), test_seeded_workspace_summary_and_sidebar_tree(), test_spa_root_and_screen_routes_serve_html_and_assets(), test_workspace_reindex_rebuilds_from_disk()

### Community 40 - "OpenJarvis 個人助理角色、權限矩陣與 100% 地端資料夾串接架構"
Cohesion: 0.25
Nodes (8): 1. 雙層儲存原則：Folder as Source of Truth ＋ SQLite 索引, 2. 主工作區資料夾結構（Vault Layout）, 3. 外部本機資料夾直接掛載（Mounted Local Folders）, OpenJarvis 個人助理角色、權限矩陣與 100% 地端資料夾串接架構, 一、OpenJarvis 的角色定位, 三、100% Local ＋ 地端資料夾雙向串接架構, 三段式自主授權模式（Autonomy Levels）, 二、OpenJarvis 權限矩陣（最大權限設計）

### Community 41 - "Local Storage, Bidirectional Sync, OpenJarvis/Graphify & API Contract (`Local Notion+`)"
Cohesion: 0.15
Nodes (14): PageSnapshot, 1.1 `.local-notion/config.json` Schema, 1.2 Per-Vault Encrypted Secrets (`secrets.enc` + `.vault_key`), 1. Canonical Disk Vault Layout (`LocalNotionVault/`), 4. Meetings Schema (`meetings/<YYYY-MM-DD_slug>/`), 5.1 Full Rebuild Semantics, 5. `.local-notion/index.sqlite` DDL & Rebuild Semantics (SQLite 3.50.4 WAL + FTS5), 6. Bidirectional `watchdog` Sync & Echo-Suppression Protocol (+6 more)

### Community 42 - "DatabasePhase3Views.tsx"
Cohesion: 0.15
Nodes (22): DatabaseRow, DatabaseSchema, DbAutomationLog, DbAutomationRule, DbRowTemplate, DbView, HealthStatus, WorkspaceSummary (+14 more)

### Community 43 - "test_tier1_f3_databases.py"
Cohesion: 0.35
Nodes (6): all_11_db_property_columns(), test_create_database_with_all_11_property_types(), test_list_and_get_seeded_database_views(), test_row_crud_and_bidirectional_page_title_sync(), test_schema_compound_filter_sort_and_csv_export(), test_tsv_paste_expands_rows_and_adds_select_options()

### Community 44 - "test_tier1_f10_graph_settings.py"
Cohesion: 0.36
Nodes (6): test_audio_devices_and_ui_stub_routes(), test_byok_keys_encrypted_lifecycle_never_exposed(), test_frontend_vitest_and_dist_build_integrity(), test_graph_query_and_shortest_path(), test_graph_rebuild_and_get_graph(), test_settings_get_and_update_autonomy_ui()

### Community 45 - "phase2Blocks.tsx"
Cohesion: 0.10
Nodes (17): @tiptap/react@^3.35.1, ActionButtonNode, ActionButtonNodeView(), runAction(), BookmarkBlockNode, BookmarkNodeView(), ColumnsBlockNode, ColumnsNodeView() (+9 more)

### Community 46 - "apiJson"
Cohesion: 0.13
Nodes (33): Task 3: Graphify "Project Relationship Explorer" Redesign (`GraphExplorerV2.tsx`), apiJson(), AiChatScreen(), handleDecision(), handleUndo(), loadStatusAndTraces(), sendPrompt(), GraphExplorerScreen() (+25 more)

### Community 47 - "FormulaParser"
Cohesion: 0.41
Nodes (4): FormulaParser, isNumericString(), matchCriteria(), toNum()

### Community 48 - "test_tier1_f8_meetings_glossaries.py"
Cohesion: 0.49
Nodes (6): _create_and_upload_sample_meeting(), test_batch_speaker_rename_updates_meta_transcript_and_snapshot(), test_create_meeting_upload_wav_locks_readonly_and_range_stream(), test_glossary_crud_and_activate(), test_summarize_and_push_action_items_to_database(), test_transcribe_meeting_mock_ai_writes_transcript_and_fts()

### Community 49 - "2. Bidirectional `.md` + YAML Frontmatter <-> Block JSON Contract"
Cohesion: 0.33
Nodes (6): 2.1 YAML Frontmatter Schema, 2.2 Canonical Block JSON Object, 2.3 All 16 Phase 1 Block Types — Bidirectional Mapping, 2.4 All 11 Inline Marks & Mentions — Bidirectional Mapping, 2.5 External Markdown Resilience Rule, 2. Bidirectional `.md` + YAML Frontmatter <-> Block JSON Contract

### Community 50 - "test_storage_m2a.py"
Cohesion: 0.10
Nodes (18): ensure_vault_structure(), VaultConfig, MountReadOnlyError, PathSecurityError, _assert_not_sensitive(), _dynamic_os_prefixes(), _mount_file_id(), MountedFolder (+10 more)

### Community 51 - "test_phase3.py"
Cohesion: 0.29
Nodes (5): _client(), test_phase3_ai_autofill_subitems_templates_deps_and_automations(), test_phase3_cross_db_relation_and_rollup(), test_phase3_meeting_followup_export_md_docx_pptx(), test_phase3_system_properties_and_auto_id()

### Community 52 - "Changelog"
Cohesion: 0.15
Nodes (13): Changelog, v0.1.0 (2026-12-01), v0.1.1 (2026-12-01), v0.1.2 (2026-12-01), v0.1.3 (2026-12-01), v0.2.0 (2026-12-01) — Phase 1 MVP 正式完成, v0.2.1 (2026-12-03) — Obsidian 四區工作區、MUJI 無印配色與 Notion 級 TipTap 編輯器升級, v0.3.0 (2026-12-03) — Phase 2 全數完工（17/17）＋ 雙軌表格與全文字區塊精修 (+5 more)

### Community 53 - "ValidationError"
Cohesion: 0.11
Nodes (7): DatabasesSheetsTool, GraphifyKgTool, LocalFsTool, MeetingsAudioTool, SchedulerCronTool, ShellPythonTool, WorkspaceToolBase

### Community 54 - "Local Notion+ v1.1.0 UX 重設計規格書（方案 A）"
Cohesion: 0.14
Nodes (13): 1. 意圖與背景（Intent & Why）, 2. 目標、非目標與反目標, 3. 技術限制（Constraints）, 4. 考量過的方案（Approaches）, 5. 三大支柱詳細設計, 6. 交給實作階段的細節與驗收標準, Local Notion+ v1.1.0 UX 重設計規格書（方案 A）, 反目標（Anti-Goals） (+5 more)

### Community 55 - "AgentsStudio"
Cohesion: 0.16
Nodes (12): AgentsStudio(), loadAll(), runAgentNow(), saveAgent(), triggerTickTest(), AgentVectorIcon(), CRON_PRESETS, CustomAgent (+4 more)

### Community 56 - "StorageError"
Cohesion: 0.13
Nodes (8): WorkspaceNotesTool, lock_audio_readonly(), measure_wav_duration(), normalize_audio_to_wav(), plan_audio_chunks(), write_synthetic_wav(), StorageError, ValidationError

### Community 57 - "routes_phase3.py"
Cohesion: 0.20
Nodes (13): _build_followup_rows(), _content_disposition(), delete_automation(), delete_row_template(), export_meeting_followup(), _generate_autofill_text(), get_relation_options(), list_automations() (+5 more)

### Community 58 - "MountSidebarTree.tsx"
Cohesion: 0.24
Nodes (8): FileEntry, FileIcon(), MountItem, MountSidebarTree(), renderDirChildren(), submitMount(), toggleDir(), Props

### Community 59 - "test_ux_v11.py"
Cohesion: 0.50
Nodes (5): _client(), _seed_work_folder(), test_mounted_raw_stream_pdf(), test_mounted_readonly_and_path_traversal_blocked(), test_mounted_structured_xlsx_pptx_docx_md_roundtrip()

### Community 61 - "vitest"
Cohesion: 0.40
Nodes (4): @vitejs/plugin-react@^6.3.0, vitest@^5.1.2, @vitejs/plugin-react, vitest

### Community 62 - "MeetingStudio"
Cohesion: 0.27
Nodes (8): fmtTime(), MeetingStudio(), commitSpeakerRename(), loadMeeting(), runSummarizeOnly(), runTranscribeAndSummarize(), Props, renderSummaryMarkdown()

### Community 64 - "dependencies"
Cohesion: 0.12
Nodes (17): dependencies, katex@^0.19.1, lucide-react@^1.86.0, mermaid@^12.4.1, react@^19.3.1, react-dom@^19.3.1, @tiptap/extension-code-block-lowlight@^3.35.1, @tiptap/extension-highlight@^3.35.1 (+9 more)

### Community 65 - "routes_health.py"
Cohesion: 0.17
Nodes (6): get_health(), _safe_version(), ErrorDetail, ErrorResponse, HealthResponse, check_fts5_support()

### Community 66 - "BaseModel"
Cohesion: 0.50
Nodes (3): AIRoutingConfig, AudioConfig, UIConfig

### Community 67 - "create_app"
Cohesion: 0.13
Nodes (4): create_app(), handle_storage_error(), lifespan(), _agent_scheduler_loop()

### Community 68 - "package.json"
Cohesion: 0.18
Nodes (10): @tiptap/extension-link@^3.35.1, @tiptap/extension-task-list@^3.35.1, @types/katex@^0.16.8, name, private, type, version, @tiptap/extension-link (+2 more)

### Community 71 - "Review Focus"
Cohesion: 0.29
Nodes (6): Global Constraints, Local Notion+ v1.1.0 UX Redesign Implementation Plan, Review Focus, Task 2: Frontend Mounted Folder Sidebar Tree, Native Picker Modal & Inline Editor (`MountedFileView.tsx`), Task 4: Whole-App MUJI Minimalist UX Pass & Resizable Sidebars, Task 5: Full Verification, Live Dual-Mode QA, Docs & Graphify Update

### Community 72 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, preview, test, test:watch

### Community 73 - "3. Hybrid Database Schema (`databases/<db_id>/`)"
Cohesion: 0.50
Nodes (4): 3.1 `_schema.json`, 3.2 All 11 Phase 1 Property Types & `data.csv` Serialization, 3.3 Compound AND/OR Filter AST, `rows/<row_id>.md`, and `RowDetailDrawer`, 3. Hybrid Database Schema (`databases/<db_id>/`)

### Community 74 - "7. `MountedFolder` Security, Path-Traversal Jail & 7 Document Extractors"
Cohesion: 0.50
Nodes (4): 7.1 Path-Traversal Jail, 7.2 Access Modes (`read_write` vs `read_only`), 7.3 Seven Document Extractors, 7. `MountedFolder` Security, Path-Traversal Jail & 7 Document Extractors

## Knowledge Gaps
- **15 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `1.2 Screen & Data Entity Reconciliation (`11` Screens, `14` Entities)` connect `PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)` to `Local Storage, Bidirectional Sync, OpenJarvis/Graphify & API Contract (`Local Notion+`)`, `test_storage_m2a.py`, `DatabasePhase3Views.tsx`?**
  _High betweenness centrality (0.248) - this node is a cross-community bridge._
- **Are the 13 inferred relationships involving `ValidationError` (e.g. with `OpenJarvisAssistant` and `AutonomyToolRegistry`) actually correct?**
  _`ValidationError` has 13 INFERRED edges - model-reasoned connections that need verification._
- **Should `Personal Notion+ 完整功能分析拆解報告` be split into smaller, more focused modules?**
  _Cohesion score 0.13333333333333333 - nodes in this community are weakly interconnected._
- **Why does `DatabaseRow` connect `DatabasePhase3Views.tsx` to `DatabaseView.tsx`, `PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)`, `App.tsx`, `FormulaParser`?**
  _High betweenness centrality (0.245) - this node is a cross-community bridge._
- **Are the 13 inferred relationships involving `SafetyManager` (e.g. with `OpenJarvisAssistant` and `AutonomyToolRegistry`) actually correct?**
  _`SafetyManager` has 13 INFERRED edges - model-reasoned connections that need verification._
- **Should `routes_phase2.py` be split into smaller, more focused modules?**
  _Cohesion score 0.06741573033707865 - nodes in this community are weakly interconnected._
- **Why does `PageSnapshot` connect `Local Storage, Bidirectional Sync, OpenJarvis/Graphify & API Contract (`Local Notion+`)` to `SafetyManager`, `app.py`, `OpenJarvis 個人助理角色、權限矩陣與 100% 地端資料夾串接架構`, `PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)`, `Changelog`?**
  _High betweenness centrality (0.201) - this node is a cross-community bridge._