# Graph Report - local-notion  (2026-12-04)

## Corpus Check
- 92 files · ~108,996 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: .csv 3, (none) 2, .ini 2)

## Summary
- 1535 nodes · 4476 edges · 73 communities (57 shown, 16 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 239 edges (avg confidence: 0.9)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `47778896`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Personal Notion+ 完整功能分析拆解報告
- ValidationError
- conftest.py
- fts_index.py
- dependencies
- 10. Locked REST & WebSocket API Contracts
- OpenJarvisAssistant
- UI/UX Design System & Screen Specifications (`Local Notion+`)
- mounts.py
- compilerOptions
- ensure_vault_structure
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
- service.py
- time
- Local Notion+ 專案進度紀錄與交接文件
- test_tier1_f7_safety_trash_snapshots.py
- Local Notion+ (Personal Workspace)
- Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)
- routes_health.py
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
- MountManager
- app.py
- Changelog
- 3. Screen-by-Screen & Component Specifications (`S01`–`S11`)
- AgentsStudio
- routes_phase3.py
- devDependencies
- package.json
- WebSocketHub
- 模組 B｜資料庫系統 × Google Sheets 試算表引擎（Hybrid DB + Sheets）
- MeetingStudio
- 9.1 OpenJarvis 1.0.4 Integration
- scripts
- vitest
- 7. `MountedFolder` Security, Path-Traversal Jail & 7 Document Extractors
- @testing-library/jest-dom
- lowlight
- @tiptap/extension-placeholder
- @tiptap/extension-task-item
- @tiptap/pm@^3.35.1
- @tiptap/starter-kit

## God Nodes (most connected - your core abstractions)
1. `ValidationError` - 69 edges
2. `SafetyManager` - 57 edges
3. `apiJson()` - 57 edges
4. `DatabaseStore` - 53 edges
5. `NotFoundError` - 50 edges
6. `FtsIndex` - 49 edges
7. `VaultStore` - 44 edges
8. `E2EServer` - 43 edges
9. `MountManager` - 41 edges
10. `_svc()` - 40 edges

## Surprising Connections (you probably didn't know these)
- `8. Safety Net: `.trash/`, `PageSnapshot`, `ActionAuditLog`, and 1-Click Undo` --references--> `PageSnapshot`  [INFERRED]
  docs/storage-sync-contract.md → backend/local_notion/storage/safety.py
- `v0.1.2 (2026-12-01)` --references--> `MountedFolder`  [INFERRED]
  CHANGELOG.md → backend/local_notion/storage/mounts.py
- `10.5 Mounted Folders (`/api/mounts`)` --references--> `MountedFolder`  [INFERRED]
  docs/storage-sync-contract.md → backend/local_notion/storage/mounts.py
- `Phase 1 MVP（32 項核心功能，`33686d3`）` --references--> `WriteTokenRegistry`  [INFERRED]
  docs/PROGRESS.md → backend/local_notion/storage/watcher.py
- `二、OpenJarvis 權限矩陣（最大權限設計）` --references--> `PageSnapshot`  [INFERRED]
  docs/openjarvis-and-local-vault.md → backend/local_notion/storage/safety.py

## Import Cycles
- 3-file cycle: `frontend/src/components/BlockEditor.tsx -> frontend/src/components/phase2Blocks.tsx -> frontend/src/components/DatabaseView.tsx -> frontend/src/components/BlockEditor.tsx`

## Communities (73 total, 16 thin omitted)

### Community 0 - "Personal Notion+ 完整功能分析拆解報告"
Cohesion: 0.20
Nodes (10): A1. 基礎文字與清單區塊, A2. 技術、圖表與進階區塊, A3. 媒體、檔案與外部嵌入（Media & Embeds）, A4. 頁面外觀與多欄排版, Personal Notion+ 完整功能分析拆解報告, 建議分階段建置路線圖（Phased Build Plan）, 模組 A｜區塊編輯器與排版系統（Block Editor & Layout）, 模組 C｜會議錄音與分講者逐字稿工作坊（超越 Notion AI Meeting Notes） (+2 more)

### Community 1 - "ValidationError"
Cohesion: 0.06
Nodes (51): DatabasesSheetsTool, GraphifyKgTool, LocalFsTool, MeetingsAudioTool, SchedulerCronTool, ShellPythonTool, WorkspaceNotesTool, WorkspaceToolBase (+43 more)

### Community 2 - "conftest.py"
Cohesion: 0.10
Nodes (17): _allocate_free_port(), api_client(), E2EServer, fresh_server(), _http_to_ws_url(), live_server(), m1_client(), m1_server() (+9 more)

### Community 3 - "fts_index.py"
Cohesion: 0.12
Nodes (8): AudioRecorderManager, lock_audio_readonly(), measure_wav_duration(), normalize_audio_to_wav(), plan_audio_chunks(), write_synthetic_wav(), ConflictError, StorageError

### Community 4 - "dependencies"
Cohesion: 0.12
Nodes (17): dependencies, katex@^0.19.1, lucide-react@^1.86.0, mermaid@^12.4.1, react@^19.3.1, react-dom@^19.3.1, @tiptap/extension-code-block-lowlight@^3.35.1, @tiptap/extension-highlight@^3.35.1 (+9 more)

### Community 5 - "10. Locked REST & WebSocket API Contracts"
Cohesion: 0.15
Nodes (13): 10.10 AI Assistant (`/api/ai`), 10.11 Traces & Undo (`/api/traces`), 10.12 Knowledge Graph (`/api/graph`), 10.13 Settings (`/api/settings`), 10.14 WebSockets (`/ws/events`, `/ws/audio`), 10.1 Health & Workspace (`/api/health`, `/api/workspace`), 10.4 Search (`/api/search`), 10.5 Mounted Folders (`/api/mounts`) (+5 more)

### Community 6 - "OpenJarvisAssistant"
Cohesion: 0.07
Nodes (10): _audit_to_dict(), OpenJarvisAssistant, ByokCloudEngine, EngineRouter, MockInferenceEngine, OllamaHttpEngine, VaultSecretsManager, AutonomyToolRegistry (+2 more)

### Community 7 - "UI/UX Design System & Screen Specifications (`Local Notion+`)"
Cohesion: 0.14
Nodes (13): 1.1 Color Tokens (`index.css` CSS Variables), 1.2 Typography & Type Scale, 1.3 Spacing, Layout Grid & Z-Index, 1. Design Direction & Design Tokens, 2.1 `SidebarNav`, 2.2 `CommandModal` (`S07`, `Ctrl+K`), 2.3 Right Contextual Drawers (`380px` desktop / `100vw` mobile), 2. Application Shell & Global Controls (+5 more)

### Community 9 - "compilerOptions"
Cohesion: 0.10
Nodes (19): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleDetection, moduleResolution (+11 more)

### Community 10 - "ensure_vault_structure"
Cohesion: 0.12
Nodes (8): ensure_vault_structure(), test_ensure_vault_structure_creates_canonical_dirs(), test_fixtures_structural_validity(), test_health_endpoint_and_spa_fallback(), test_sqlite_fts5_support(), test_start_py_cli_parsing_and_help(), main(), parse_args()

### Community 11 - "compilerOptions"
Cohesion: 0.14
Nodes (13): compilerOptions, allowImportingTsExtensions, isolatedModules, lib, module, moduleDetection, moduleResolution, noEmit (+5 more)

### Community 12 - "markdown.py"
Cohesion: 0.06
Nodes (66): AppServices, _build_services(), _unified_reindex(), _import_md(), PageLockedError, _block_plain(), blocks_plain_text(), _collect_children() (+58 more)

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
Cohesion: 0.08
Nodes (12): check_fts5_support(), _file_sha256(), FtsIndex, normalize_sync_path(), _utc_now_iso(), should_ignore_path(), _utc_now_iso(), _VaultEventHandler (+4 more)

### Community 22 - "test_tier1_f9_openjarvis_ai.py"
Cohesion: 0.44
Nodes (5): test_ai_chat_with_mentions_and_graphrag_citations(), test_ai_status_mock_mode(), test_autonomy_l2_queues_approval_and_approve_executes(), test_autonomy_l3_executes_with_trace_and_one_click_undo(), test_inline_ai_rewrite_and_mermaid_on_page()

### Community 23 - "test_tier1_f6_mounts.py"
Cohesion: 0.16
Nodes (10): create_sample_docx(), create_sample_pdf(), create_sample_pptx(), create_sample_xlsx(), _pdf_escape(), test_detach_mount_preserves_files_on_disk(), test_mount_read_write_folder_lists_and_reads_files(), test_mounted_files_indexed_in_fts5_search() (+2 more)

### Community 24 - "DatabaseStore"
Cohesion: 0.11
Nodes (6): GraphifyService, DatabaseStore, _default_columns(), _default_views(), NotFoundError, now_iso()

### Community 26 - "routes_ai_meetings.py"
Cohesion: 0.16
Nodes (37): activate_glossary(), ai_chat(), create_glossary(), create_meeting(), decide_ai_approval(), delete_byok_key(), delete_glossary(), get_ai_status() (+29 more)

### Community 28 - "routes_phase2.py"
Cohesion: 0.07
Nodes (17): create_app(), handle_storage_error(), lifespan(), _agent_scheduler_loop(), _cron_matches_now(), AppSettings, _client(), test_synced_blocks_templates_import_export_and_backup_restore() (+9 more)

### Community 29 - "BlockEditor.tsx"
Cohesion: 0.06
Nodes (31): @testing-library/react@^16.3.3, BlockItem, BlockEditor(), BlockEditorProps, CalloutNode, CODE_LANGUAGES, EnhancedCodeBlock, extraTableCellAttrs (+23 more)

### Community 30 - "test_tier1_f4_search.py"
Cohesion: 0.44
Nodes (5): test_search_filter_by_doc_type_db_row(), test_search_newly_created_page_immediately_indexed(), test_search_seeded_pages_by_title_and_body(), test_search_unicode_cjk_and_limit(), test_search_with_graph_flag_augments_results()

### Community 31 - "service.py"
Cohesion: 0.21
Nodes (7): apply_glossary_to_text(), detect_local_whisper_status(), _fmt_hhmmss(), format_transcript_markdown(), run_local_whisper_transcription(), run_mock_diarization(), run_mock_summary()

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
Cohesion: 0.33
Nodes (6): Local Notion+ (Personal Workspace), 專案文件, 快速啟動（Windows 本機 Web App）, 自動化測試指令, 開發輔助工具與已驗證核心引擎, 開發進度（Phase 1 MVP ✅ 已完成）

### Community 36 - "Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App)"
Cohesion: 0.20
Nodes (10): Components, Core loop, Feature matrix, Flows, Inferred data model, Out of scope (cannot or should not be cloned), Recon map: Personal Notion+ (Notion Personal Workspace + Google Sheets Tables + Pro Audio Transcription + BYOK AI Agent) (Windows Local Web App), Screens (+2 more)

### Community 37 - "routes_health.py"
Cohesion: 0.20
Nodes (5): get_health(), _safe_version(), ErrorDetail, ErrorResponse, HealthResponse

### Community 38 - "App.tsx"
Cohesion: 0.07
Nodes (28): 10.2 Pages (`/api/pages`), 10.3 Databases (`/api/databases`), PageDetail, PageSummary, App(), flattenPages(), LoadState, OpenTab (+20 more)

### Community 39 - "test_tier1_f1_workspace.py"
Cohesion: 0.33
Nodes (6): test_api_and_ws_unknown_routes_return_json_404_envelope(), test_fresh_vault_bootstrap_structure_and_zero_plaintext_keys(), test_health_reports_ok_and_versions(), test_seeded_workspace_summary_and_sidebar_tree(), test_spa_root_and_screen_routes_serve_html_and_assets(), test_workspace_reindex_rebuilds_from_disk()

### Community 40 - "OpenJarvis 個人助理角色、權限矩陣與 100% 地端資料夾串接架構"
Cohesion: 0.25
Nodes (8): 1. 雙層儲存原則：Folder as Source of Truth ＋ SQLite 索引, 2. 主工作區資料夾結構（Vault Layout）, 3. 外部本機資料夾直接掛載（Mounted Local Folders）, OpenJarvis 個人助理角色、權限矩陣與 100% 地端資料夾串接架構, 一、OpenJarvis 的角色定位, 三、100% Local ＋ 地端資料夾雙向串接架構, 三段式自主授權模式（Autonomy Levels）, 二、OpenJarvis 權限矩陣（最大權限設計）

### Community 41 - "Local Storage, Bidirectional Sync, OpenJarvis/Graphify & API Contract (`Local Notion+`)"
Cohesion: 0.15
Nodes (12): 1.1 `.local-notion/config.json` Schema, 1.2 Per-Vault Encrypted Secrets (`secrets.enc` + `.vault_key`), 1. Canonical Disk Vault Layout (`LocalNotionVault/`), 3.1 `_schema.json`, 3.2 All 11 Phase 1 Property Types & `data.csv` Serialization, 3.3 Compound AND/OR Filter AST, `rows/<row_id>.md`, and `RowDetailDrawer`, 3. Hybrid Database Schema (`databases/<db_id>/`), 4. Meetings Schema (`meetings/<YYYY-MM-DD_slug>/`) (+4 more)

### Community 42 - "DatabasePhase3Views.tsx"
Cohesion: 0.08
Nodes (34): DatabaseRow, DatabaseSchema, DbAutomationLog, DbAutomationRule, DbColumn, DbRowTemplate, DbView, HealthStatus (+26 more)

### Community 43 - "test_tier1_f3_databases.py"
Cohesion: 0.35
Nodes (6): all_11_db_property_columns(), test_create_database_with_all_11_property_types(), test_list_and_get_seeded_database_views(), test_row_crud_and_bidirectional_page_title_sync(), test_schema_compound_filter_sort_and_csv_export(), test_tsv_paste_expands_rows_and_adds_select_options()

### Community 44 - "test_tier1_f10_graph_settings.py"
Cohesion: 0.33
Nodes (6): test_audio_devices_and_ui_stub_routes(), test_byok_keys_encrypted_lifecycle_never_exposed(), test_frontend_vitest_and_dist_build_integrity(), test_graph_query_and_shortest_path(), test_graph_rebuild_and_get_graph(), test_settings_get_and_update_autonomy_ui()

### Community 45 - "phase2Blocks.tsx"
Cohesion: 0.10
Nodes (17): @tiptap/react@^3.35.1, ActionButtonNode, ActionButtonNodeView(), runAction(), BookmarkBlockNode, BookmarkNodeView(), ColumnsBlockNode, ColumnsNodeView() (+9 more)

### Community 46 - "apiJson"
Cohesion: 0.15
Nodes (29): apiJson(), AiChatScreen(), handleDecision(), handleUndo(), loadStatusAndTraces(), sendPrompt(), AutomationsDrawer(), createRule() (+21 more)

### Community 47 - "FormulaParser"
Cohesion: 0.30
Nodes (9): computeColumnSummary(), evaluateFormula(), FormulaParser, isNumericString(), matchCriteria(), Token, tokenize(), toNum() (+1 more)

### Community 48 - "test_tier1_f8_meetings_glossaries.py"
Cohesion: 0.49
Nodes (6): _create_and_upload_sample_meeting(), test_batch_speaker_rename_updates_meta_transcript_and_snapshot(), test_create_meeting_upload_wav_locks_readonly_and_range_stream(), test_glossary_crud_and_activate(), test_summarize_and_push_action_items_to_database(), test_transcribe_meeting_mock_ai_writes_transcript_and_fts()

### Community 49 - "2. Bidirectional `.md` + YAML Frontmatter <-> Block JSON Contract"
Cohesion: 0.33
Nodes (6): 2.1 YAML Frontmatter Schema, 2.2 Canonical Block JSON Object, 2.3 All 16 Phase 1 Block Types — Bidirectional Mapping, 2.4 All 11 Inline Marks & Mentions — Bidirectional Mapping, 2.5 External Markdown Resilience Rule, 2. Bidirectional `.md` + YAML Frontmatter <-> Block JSON Contract

### Community 50 - "MountManager"
Cohesion: 0.05
Nodes (30): ConfirmationRequiredError, MountReadOnlyError, PathSecurityError, sanitize_fts_query(), _assert_not_sensitive(), _decode_text_bytes(), _dynamic_os_prefixes(), extract_text() (+22 more)

### Community 51 - "app.py"
Cohesion: 0.11
Nodes (6): atomic_write_bytes(), atomic_write_text(), compute_file_sha256(), compute_sha256(), WriteTokenRegistry, Implement SQLite FTS5 & watchdog sync

### Community 52 - "Changelog"
Cohesion: 0.18
Nodes (11): Changelog, v0.1.0 (2026-12-01), v0.1.1 (2026-12-01), v0.1.2 (2026-12-01), v0.1.3 (2026-12-01), v0.2.1 (2026-12-03) — Obsidian 四區工作區、MUJI 無印配色與 Notion 級 TipTap 編輯器升級, v0.3.0 (2026-12-03) — Phase 2 全數完工（17/17）＋ 雙軌表格與全文字區塊精修, v0.3.1 (2026-12-03) — 全站 11 畫面 QA 品質檢測與 P1/P2 細節修復 (+3 more)

### Community 53 - "3. Screen-by-Screen & Component Specifications (`S01`–`S11`)"
Cohesion: 0.20
Nodes (10): 3. Screen-by-Screen & Component Specifications (`S01`–`S11`), `S01` — Home / Command Dashboard (`/`), `S02` — Page & Block Editor (`/page/:id`), `S03` — Smart Table / Database View (`/db/:id`), `S04` — Meeting Recorder & Transcript Studio (`/meetings/:id`), `S05` — AI Agent Workspace & Chat (`/ai`), `S06` — Custom Agents (`/ai/agents`) & `S08` — Templates Hub (`/templates`) [Phase 2/4 Stubs], `S07` — Global Search & Quick Switcher (`Ctrl+K`) (+2 more)

### Community 55 - "AgentsStudio"
Cohesion: 0.16
Nodes (12): AgentsStudio(), loadAll(), runAgentNow(), saveAgent(), triggerTickTest(), AgentVectorIcon(), CRON_PRESETS, CustomAgent (+4 more)

### Community 57 - "routes_phase3.py"
Cohesion: 0.19
Nodes (13): _build_followup_rows(), _content_disposition(), delete_automation(), delete_row_template(), export_meeting_followup(), _generate_autofill_text(), get_relation_options(), list_automations() (+5 more)

### Community 58 - "devDependencies"
Cohesion: 0.15
Nodes (13): devDependencies, happy-dom@^21.0.4, @testing-library/user-event@^14.6.13, @types/react@^19.1.0, @types/react-dom@^19.1.0, typescript@^5.8.0, vite@^8.4.0, happy-dom (+5 more)

### Community 59 - "package.json"
Cohesion: 0.18
Nodes (10): @tiptap/extension-link@^3.35.1, @tiptap/extension-task-list@^3.35.1, @types/katex@^0.16.8, name, private, type, version, @tiptap/extension-link (+2 more)

### Community 61 - "模組 B｜資料庫系統 × Google Sheets 試算表引擎（Hybrid DB + Sheets）"
Cohesion: 0.40
Nodes (5): B1. Google Sheets 級試算表操作體驗（超越 Notion）, B2. 完整 Notion 欄位型態（Properties）, B3. 完整多視圖系統（Views）, B4. 資料庫進階互動, 模組 B｜資料庫系統 × Google Sheets 試算表引擎（Hybrid DB + Sheets）

### Community 62 - "MeetingStudio"
Cohesion: 0.27
Nodes (8): fmtTime(), MeetingStudio(), commitSpeakerRename(), loadMeeting(), runSummarizeOnly(), runTranscribeAndSummarize(), Props, renderSummaryMarkdown()

### Community 63 - "9.1 OpenJarvis 1.0.4 Integration"
Cohesion: 0.67
Nodes (3): 9.1 OpenJarvis 1.0.4 Integration, 9.2 Graphify 0.9.124 Integration, 9. Official `openjarvis 1.0.4` & `graphifyy 0.9.124` Integration Contracts

### Community 64 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, preview, test, test:watch

### Community 65 - "vitest"
Cohesion: 0.40
Nodes (4): @vitejs/plugin-react@^6.3.0, vitest@^5.1.2, @vitejs/plugin-react, vitest

### Community 67 - "7. `MountedFolder` Security, Path-Traversal Jail & 7 Document Extractors"
Cohesion: 0.50
Nodes (4): 7.1 Path-Traversal Jail, 7.2 Access Modes (`read_write` vs `read_only`), 7.3 Seven Document Extractors, 7. `MountedFolder` Security, Path-Traversal Jail & 7 Document Extractors

## Knowledge Gaps
- **16 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `DatabaseRow` connect `DatabasePhase3Views.tsx` to `BlockEditor.tsx`, `PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)`, `App.tsx`, `FormulaParser`?**
  _High betweenness centrality (0.293) - this node is a cross-community bridge._
- **Are the 13 inferred relationships involving `ValidationError` (e.g. with `OpenJarvisAssistant` and `AutonomyToolRegistry`) actually correct?**
  _`ValidationError` has 13 INFERRED edges - model-reasoned connections that need verification._
- **Should `ValidationError` be split into smaller, more focused modules?**
  _Cohesion score 0.055333473595623815 - nodes in this community are weakly interconnected._
- **Why does `1.2 Screen & Data Entity Reconciliation (`11` Screens, `14` Entities)` connect `PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)` to `MountManager`, `DatabasePhase3Views.tsx`?**
  _High betweenness centrality (0.291) - this node is a cross-community bridge._
- **Are the 11 inferred relationships involving `SafetyManager` (e.g. with `OpenJarvisAssistant` and `AutonomyToolRegistry`) actually correct?**
  _`SafetyManager` has 11 INFERRED edges - model-reasoned connections that need verification._
- **Should `conftest.py` be split into smaller, more focused modules?**
  _Cohesion score 0.0960960960960961 - nodes in this community are weakly interconnected._
- **Why does `PageSnapshot` connect `PdM Phase 1 Vertical-Slice Scope & Feature Reconciliation (`Local Notion+`)` to `OpenJarvis 個人助理角色、權限矩陣與 100% 地端資料夾串接架構`, `Local Storage, Bidirectional Sync, OpenJarvis/Graphify & API Contract (`Local Notion+`)`, `MountManager`, `app.py`, `9.1 OpenJarvis 1.0.4 Integration`?**
  _High betweenness centrality (0.242) - this node is a cross-community bridge._