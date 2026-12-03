"""Tier 1 E2E tests for F4: SQLite FTS5 Search & Command Modal."""

from __future__ import annotations

import httpx
import pytest


@pytest.mark.tier1
def test_search_seeded_pages_by_title_and_body(api_client: httpx.Client) -> None:
    resp = api_client.get("/api/search", params={"q": "bidirectional"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["query"] == "bidirectional"
    results = data["results"]
    assert len(results) >= 1
    overview_hit = next((r for r in results if r["doc_id"] == "page_overview"), None)
    assert overview_hit is not None
    assert overview_hit["doc_type"] == "page"
    assert isinstance(overview_hit["snippet"], str) and overview_hit["snippet"]
    assert overview_hit["source_path"]
    assert isinstance(overview_hit["score"], (int, float))


@pytest.mark.tier1
def test_search_filter_by_doc_type_db_row(api_client: httpx.Client) -> None:
    resp = api_client.get("/api/search", params={"q": "FTS5", "type": "db_row"})
    assert resp.status_code == 200
    results = resp.json()["results"]
    assert len(results) >= 1
    assert all(r["doc_type"] == "db_row" for r in results)
    assert any(r["doc_id"] == "TASK-002" for r in results)


@pytest.mark.tier1
def test_search_newly_created_page_immediately_indexed(api_client: httpx.Client) -> None:
    created = api_client.post(
        "/api/pages",
        json={
            "title": "Immediate Search Verification",
            "blocks": [
                {
                    "id": "blk_search_1",
                    "type": "paragraph",
                    "props": {},
                    "content": [{"type": "text", "text": "Contains ZephyrToken99 payload", "marks": []}],
                    "children": [],
                }
            ],
        },
    )
    assert created.status_code == 201
    page_id = created.json()["id"]

    search_resp = api_client.get("/api/search", params={"q": "ZephyrToken99"})
    assert search_resp.status_code == 200
    doc_ids = {r["doc_id"] for r in search_resp.json()["results"]}
    assert page_id in doc_ids


@pytest.mark.tier1
def test_search_unicode_cjk_and_limit(api_client: httpx.Client) -> None:
    for idx in range(3):
        resp = api_client.post(
            "/api/pages",
            json={
                "title": f"亞灣計畫進度筆記 {idx}",
                "blocks": [
                    {
                        "id": f"blk_cjk_{idx}",
                        "type": "paragraph",
                        "props": {},
                        "content": [{"type": "text", "text": "亞灣計畫進度追蹤與里程碑", "marks": []}],
                        "children": [],
                    }
                ],
            },
        )
        assert resp.status_code == 201

    search_resp = api_client.get("/api/search", params={"q": "亞灣", "limit": 2})
    assert search_resp.status_code == 200
    results = search_resp.json()["results"]
    assert 1 <= len(results) <= 2


@pytest.mark.tier1
def test_search_with_graph_flag_augments_results(api_client: httpx.Client) -> None:
    rebuild = api_client.post("/api/graph/rebuild")
    assert rebuild.status_code == 200

    resp = api_client.get("/api/search", params={"q": "Overview", "use_graph": "true"})
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["results"]) >= 1
    assert any("graph_hops" in r for r in data["results"])
