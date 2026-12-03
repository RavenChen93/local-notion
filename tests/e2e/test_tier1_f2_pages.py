"""Tier 1 E2E tests for F2: Pages, Markdown 20 Blocks / 11 Marks & Locks."""

from __future__ import annotations

import httpx
import pytest

from .conftest import E2EServer
from .helpers import (
    all_11_inline_marks_payload,
    all_20_block_types_payload,
    assert_error_envelope,
)


def _collect_block_types(blocks: list[dict]) -> set[str]:
    types: set[str] = set()
    for blk in blocks:
        types.add(blk["type"])
        if blk.get("children"):
            types.update(_collect_block_types(blk["children"]))
    return types


@pytest.mark.tier1
def test_list_and_get_seeded_pages_with_backlinks(api_client: httpx.Client) -> None:
    list_resp = api_client.get("/api/pages")
    assert list_resp.status_code == 200
    items = list_resp.json()["items"]
    page_ids = {item["id"] for item in items}
    assert {"page_overview", "page_weekly_sync"}.issubset(page_ids)

    detail_resp = api_client.get("/api/pages/page_overview")
    assert detail_resp.status_code == 200
    detail = detail_resp.json()
    assert detail["id"] == "page_overview"
    assert detail["title"] == "Project Overview"
    assert detail["word_count"] > 0
    assert detail["file_path"]
    assert len(detail["blocks"]) >= 1
    backlink_sources = {
        b.get("source_id") or b.get("id") or b.get("page_id") for b in detail["backlinks"]
    }
    assert "page_weekly_sync" in backlink_sources


@pytest.mark.tier1
def test_create_and_roundtrip_all_20_block_types(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    blocks = all_20_block_types_payload()
    expected_types = {b["type"] for b in blocks}
    assert len(expected_types) == 20

    create_resp = api_client.post(
        "/api/pages",
        json={
            "title": "All 20 Block Types Spec",
            "icon": "🧱",
            "blocks": blocks,
            "font": "sans",
            "full_width": True,
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    page_id = created["id"]

    fetched_resp = api_client.get(f"/api/pages/{page_id}")
    assert fetched_resp.status_code == 200
    fetched = fetched_resp.json()
    found_types = _collect_block_types(fetched["blocks"])
    assert expected_types.issubset(found_types)

    disk_md = (live_server.vault_dir / fetched["file_path"]).read_text(encoding="utf-8")
    assert disk_md.startswith("---\n")
    assert "All 20 Block Types Spec" in disk_md
    assert "```python" in disk_md
    assert "```mermaid" in disk_md


@pytest.mark.tier1
def test_roundtrip_all_11_inline_marks_and_mentions(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    create_resp = api_client.post(
        "/api/pages",
        json={
            "title": "Inline Marks Showcase",
            "blocks": all_11_inline_marks_payload(),
        },
    )
    assert create_resp.status_code == 201
    page_id = create_resp.json()["id"]

    fetched = api_client.get(f"/api/pages/{page_id}").json()
    runs = fetched["blocks"][0]["content"]
    mark_types = {
        mark["type"]
        for run in runs
        for mark in run.get("marks", [])
    }
    run_types = {run.get("type") for run in runs}
    combined_text = "".join(
        run.get("text") or run.get("title") or run.get("label") or "" for run in runs
    )

    assert {"bold", "italic", "underline", "strikethrough", "code", "color", "bg_color", "link"}.issubset(
        mark_types
    )
    assert {"page_mention", "date_mention"}.issubset(run_types)
    assert any(
        run.get("type") == "page_mention" and run.get("page_id") == "page_overview"
        for run in runs
    )
    assert any(
        run.get("type") == "date_mention" and run.get("date") == "2026-12-01"
        for run in runs
    )
    assert "🚀" in combined_text

    disk_md = (live_server.vault_dir / fetched["file_path"]).read_text(encoding="utf-8")
    assert "**bold**" in disk_md
    assert "<u>underline</u>" in disk_md
    assert "~~strike~~" in disk_md
    assert 'data-color="red"' in disk_md
    assert 'data-bg="yellow"' in disk_md
    assert "ln://page/page_overview" in disk_md
    assert "ln://date/2026-12-01" in disk_md
    assert "🚀" in disk_md


@pytest.mark.tier1
def test_update_page_metadata_and_move_hierarchy(api_client: httpx.Client) -> None:
    created = api_client.post(
        "/api/pages",
        json={"title": "Child Draft", "blocks": []},
    ).json()
    page_id = created["id"]

    update_resp = api_client.put(
        f"/api/pages/{page_id}",
        json={
            "title": "Moved Child Page",
            "icon": "📌",
            "cover": "gradient:warm-1",
            "tags": ["e2e", "tier1"],
            "font": "mono",
            "small_text": True,
            "full_width": True,
            "is_favorite": True,
            "create_snapshot": True,
        },
    )
    assert update_resp.status_code == 200
    updated = update_resp.json()
    assert updated["title"] == "Moved Child Page"
    assert updated["font"] == "mono"
    assert updated["small_text"] is True
    assert updated["full_width"] is True
    assert updated["is_favorite"] is True

    move_resp = api_client.patch(
        f"/api/pages/{page_id}/move",
        json={"parent_id": "page_overview", "order": 5},
    )
    assert move_resp.status_code == 200
    moved = move_resp.json()
    assert moved["parent_id"] == "page_overview"
    assert moved["order"] == 5

    favs = api_client.get("/api/pages", params={"favorite": "true"}).json()["items"]
    assert any(p["id"] == page_id for p in favs)

    children = api_client.get("/api/pages", params={"parent_id": "page_overview"}).json()["items"]
    assert any(p["id"] == page_id for p in children)


@pytest.mark.tier1
def test_lock_prevents_edit_until_explicit_unlock(api_client: httpx.Client) -> None:
    lock_resp = api_client.put("/api/pages/page_overview", json={"locked": True})
    assert lock_resp.status_code == 200
    assert lock_resp.json()["locked"] is True

    blocked_resp = api_client.put(
        "/api/pages/page_overview",
        json={"title": "Should Fail While Locked"},
    )
    assert_error_envelope(blocked_resp, 409)

    unlock_resp = api_client.put(
        "/api/pages/page_overview",
        json={"locked": False, "title": "Unlocked Overview"},
    )
    assert unlock_resp.status_code == 200
    assert unlock_resp.json()["locked"] is False
    assert unlock_resp.json()["title"] == "Unlocked Overview"


@pytest.mark.tier1
def test_external_pure_gfm_without_frontmatter_resilience(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    plain_path = live_server.vault_dir / "pages" / "pure-gfm-note.md"
    plain_path.write_text(
        "# External Plain Note\n\n- Plain GFM item without YAML frontmatter\n",
        encoding="utf-8",
    )

    reindex_resp = api_client.post("/api/workspace/reindex")
    assert reindex_resp.status_code == 200

    pages = api_client.get("/api/pages").json()["items"]
    matched = [p for p in pages if p["title"] == "External Plain Note"]
    assert len(matched) == 1
    detail = api_client.get(f"/api/pages/{matched[0]['id']}").json()
    assert detail["title"] == "External Plain Note"
    assert len(detail["blocks"]) >= 2
