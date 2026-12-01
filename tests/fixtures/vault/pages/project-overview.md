---
id: page_overview
title: "Project Overview"
icon: "📘"
cover: "gradient:warm-1"
tags: ["roadmap", "m1"]
font: sans
small_text: false
full_width: false
locked: false
is_favorite: true
parent_id: null
order: 0
created_at: "2026-12-01T05:00:00Z"
updated_at: "2026-12-01T05:00:00Z"
---

# Project Overview

Welcome to **Local Notion+**, a 100% local folder-first workspace.

<!-- ln:block {"id":"blk_callout_1","type":"callout","icon":"💡","bg_color":"amber"} -->
> [!NOTE] 💡
> All pages, databases, and meeting transcripts live directly on disk in open formats.

## Sprint Checklist

- [x] Reconcile PdM Phase 1 vertical slice
- [ ] Verify bidirectional Markdown & FTS5 sync
- Summarize notes from [[weekly-sync]]

```python
def vault_health() -> dict[str, str]:
    return {"status": "ok", "storage": "local-folder-first"}
```

```mermaid
flowchart LR
    Vault["LocalNotionVault (.md/.csv)"] --> Watcher["Bidirectional Watcher"]
    Watcher --> FTS["SQLite FTS5 Index"]
    FTS --> UI["Local Notion+ Web App"]
```
