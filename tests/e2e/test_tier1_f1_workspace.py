"""Tier 1 E2E tests for F1: Vault Bootstrap, Health, Workspace & Reindex."""

from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path

import httpx
import pytest

from .conftest import E2EServer
from .helpers import assert_error_envelope

CANONICAL_VAULT_DIRS = (
    "pages",
    "databases",
    "meetings",
    "attachments",
    ".trash",
    ".local-notion",
    ".local-notion/snapshots",
    ".local-notion/graphify-out",
)

SPA_SCREEN_ROUTES = (
    "/",
    "/page/page_overview",
    "/db/project_tasks",
    "/meetings/mtg_sample_sync",
    "/ai",
    "/ai/agents",
    "/templates",
    "/settings",
    "/trash",
    "/graph",
)


@pytest.mark.tier1
@pytest.mark.m1_smoke
def test_health_reports_ok_and_versions(m1_client: httpx.Client, m1_server: E2EServer) -> None:
    resp = m1_client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()

    assert data["status"] == "ok"
    assert data["fts5"] is True
    assert data["sqlite_version"].startswith("3.")
    assert data["openjarvis_version"] == "1.0.4"
    assert data["graphify_version"] == "0.9.124"
    assert data["mock_ai"] is True
    if m1_server.vault_dir is not None:
        assert Path(data["vault_path"]).resolve() == m1_server.vault_dir.resolve()


@pytest.mark.tier1
@pytest.mark.m1_smoke
def test_fresh_vault_bootstrap_structure_and_zero_plaintext_keys(fresh_server: E2EServer) -> None:
    assert fresh_server.vault_dir is not None
    vault = fresh_server.vault_dir

    with httpx.Client(base_url=fresh_server.base_url, timeout=15.0) as client:
        health = client.get("/api/health")
        assert health.status_code == 200

    for rel in CANONICAL_VAULT_DIRS:
        assert (vault / rel).is_dir(), f"Missing canonical directory: {rel}"

    config_path = vault / ".local-notion" / "config.json"
    assert config_path.is_file()
    raw_config = config_path.read_text(encoding="utf-8")
    cfg = json.loads(raw_config)

    assert cfg["version"] == 1
    assert cfg["workspace_id"] == "ws_default"
    assert cfg["autonomy_level"] in ("L1", "L2", "L3")
    assert isinstance(cfg["ai_routing"], dict)
    assert isinstance(cfg["audio"], dict)
    assert isinstance(cfg["ui"], dict)
    for forbidden_secret_key in ("GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "api_key"):
        assert forbidden_secret_key not in raw_config

    index_db = vault / ".local-notion" / "index.sqlite"
    assert index_db.is_file()
    conn = sqlite3.connect(f"file:{index_db}?mode=ro", uri=True)
    try:
        tables = {
            row[0]
            for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        assert {
            "sync_state",
            "pages_meta",
            "databases_meta",
            "database_rows_meta",
            "meetings_meta",
            "mounted_folders",
            "mounted_files_meta",
            "snapshots",
            "action_audit_log",
            "fts_documents",
        }.issubset(tables)
    finally:
        conn.close()


@pytest.mark.tier1
@pytest.mark.m1_smoke
def test_api_and_ws_unknown_routes_return_json_404_envelope(m1_client: httpx.Client) -> None:
    for method in ("GET", "POST", "PUT", "PATCH", "DELETE"):
        resp = m1_client.request(method, "/api/nonexistent-endpoint")
        assert_error_envelope(resp, 404, "NOT_FOUND")

    ws_resp = m1_client.get("/ws/nonexistent-channel")
    assert_error_envelope(ws_resp, 404, "NOT_FOUND")


@pytest.mark.tier1
@pytest.mark.m1_smoke
def test_spa_root_and_screen_routes_serve_html_and_assets(m1_client: httpx.Client) -> None:
    root_resp = m1_client.get("/")
    assert root_resp.status_code == 200
    assert "text/html" in root_resp.headers.get("content-type", "")
    assert '<div id="root"></div>' in root_resp.text

    asset_paths = re.findall(r'(?:src|href)="(/assets/[^"]+)"', root_resp.text)
    assert asset_paths, "Expected built /assets/*.js or /assets/*.css references in index.html"
    for asset_path in asset_paths:
        asset_resp = m1_client.get(asset_path)
        assert asset_resp.status_code == 200, f"Asset {asset_path} failed to load"
        assert len(asset_resp.content) > 0

    for route in SPA_SCREEN_ROUTES:
        route_resp = m1_client.get(route)
        assert route_resp.status_code == 200, f"SPA route {route} returned {route_resp.status_code}"
        assert "text/html" in route_resp.headers.get("content-type", "")
        assert '<div id="root"></div>' in route_resp.text

    # Static path traversal must never serve repository source files
    traversal_resp = m1_client.get("/../../start.py")
    assert "uvicorn.run" not in traversal_resp.text


@pytest.mark.tier1
def test_seeded_workspace_summary_and_sidebar_tree(api_client: httpx.Client) -> None:
    resp = api_client.get("/api/workspace")
    assert resp.status_code == 200
    data = resp.json()

    assert data["workspace_id"] == "ws_default"
    assert isinstance(data["workspace_name"], str) and data["workspace_name"]
    assert isinstance(data["vault_path"], str) and data["vault_path"]

    sidebar = data["sidebar"]
    for key in ("favorites", "recent", "pages_tree", "databases", "meetings", "mounts"):
        assert key in sidebar and isinstance(sidebar[key], list)

    stats = data["stats"]
    assert stats["pages"] >= 2
    assert stats["databases"] >= 1
    assert stats["trash_count"] >= 0

    favorite_ids = {p["id"] for p in sidebar["favorites"]}
    assert "page_overview" in favorite_ids


@pytest.mark.tier1
def test_workspace_reindex_rebuilds_from_disk(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    direct_page = live_server.vault_dir / "pages" / "direct-disk-note.md"
    direct_page.write_text(
        "# Direct Disk Note\n\nWritten directly to disk before reindex.\n",
        encoding="utf-8",
    )

    resp = api_client.post("/api/workspace/reindex")
    assert resp.status_code == 200
    data = resp.json()

    assert data["rebuilt"] is True
    assert data["counts"]["pages"] >= 3
    assert data["counts"]["databases"] >= 1
    assert data["counts"]["rows"] >= 3
    assert data["duration_ms"] >= 0

    ws_after = api_client.get("/api/workspace").json()
    assert ws_after["stats"]["pages"] >= 3
