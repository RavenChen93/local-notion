"""Tier 1 E2E tests for F10: Graphify Knowledge Graph, GraphRAG & Settings/Keys/UI Stubs."""

from __future__ import annotations

import json
import subprocess

import httpx
import pytest

from .conftest import E2EServer
from .helpers import REPO_ROOT


@pytest.mark.tier1
def test_graph_rebuild_and_get_graph(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    rebuild_resp = api_client.post("/api/graph/rebuild")
    assert rebuild_resp.status_code == 200
    rebuilt = rebuild_resp.json()
    assert rebuilt["nodes_count"] > 0
    assert rebuilt["edges_count"] >= 0
    assert rebuilt["communities_count"] >= 1
    assert rebuilt["duration_ms"] >= 0

    graph_json = live_server.vault_dir / ".local-notion" / "graphify-out" / "graph.json"
    assert graph_json.is_file()

    graph_resp = api_client.get("/api/graph")
    assert graph_resp.status_code == 200
    graph = graph_resp.json()
    assert len(graph["nodes"]) > 0
    assert isinstance(graph["edges"], list)
    assert isinstance(graph["communities"], list)
    assert isinstance(graph["god_nodes"], list)
    assert graph["last_built_at"] is not None


@pytest.mark.tier1
def test_graph_query_and_shortest_path(api_client: httpx.Client) -> None:
    api_client.post("/api/graph/rebuild")
    graph = api_client.get("/api/graph").json()
    assert len(graph["nodes"]) >= 2

    query_resp = api_client.get("/api/graph/query", params={"q": "Overview", "top_k": 5})
    assert query_resp.status_code == 200
    qdata = query_resp.json()
    assert len(qdata["nodes"]) >= 1
    assert isinstance(qdata["summary"], str)

    edges = graph.get("edges") or []
    if edges:
        edge = edges[0]
        source_id = edge.get("source") or edge.get("from") or graph["nodes"][0]["id"]
        target_id = edge.get("target") or edge.get("to") or graph["nodes"][1]["id"]
    else:
        source_id = graph["nodes"][0]["id"]
        target_id = graph["nodes"][1]["id"]
    path_resp = api_client.get(
        "/api/graph/path",
        params={"source": source_id, "target": target_id},
    )
    assert path_resp.status_code == 200
    pdata = path_resp.json()
    assert isinstance(pdata["path_nodes"], list)
    assert isinstance(pdata["path_edges"], list)
    if edges:
        assert len(pdata["path_nodes"]) >= 1


@pytest.mark.tier1
def test_settings_get_and_update_autonomy_ui(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    get_resp = api_client.get("/api/settings")
    assert get_resp.status_code == 200
    data = get_resp.json()
    assert "config" in data and "keys_status" in data
    assert set(data["keys_status"].keys()) == {"gemini", "openai", "anthropic"}

    put_resp = api_client.put(
        "/api/settings",
        json={
            "autonomy_level": "L2",
            "ui": {"theme": "dark", "sidebar_collapsed": True},
        },
    )
    assert put_resp.status_code == 200
    updated = put_resp.json()["config"]
    assert updated["autonomy_level"] == "L2"
    assert updated["ui"]["theme"] == "dark"

    disk_cfg = json.loads(
        (live_server.vault_dir / ".local-notion" / "config.json").read_text(encoding="utf-8")
    )
    assert disk_cfg["autonomy_level"] == "L2"
    assert disk_cfg["ui"]["theme"] == "dark"


@pytest.mark.tier1
def test_byok_keys_encrypted_lifecycle_never_exposed(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    secret_value = "sk-e2e-tier1-secret-987654"

    put_key = api_client.put(
        "/api/settings/keys",
        json={"provider": "gemini", "api_key": secret_value},
    )
    assert put_key.status_code == 200
    assert put_key.json() == {"provider": "gemini", "configured": True}

    settings_resp = api_client.get("/api/settings")
    assert settings_resp.status_code == 200
    assert settings_resp.json()["keys_status"]["gemini"] is True
    assert secret_value not in settings_resp.text

    config_raw = (live_server.vault_dir / ".local-notion" / "config.json").read_text(
        encoding="utf-8"
    )
    assert secret_value not in config_raw
    assert (live_server.vault_dir / ".local-notion" / "secrets.enc").is_file()

    test_key = api_client.post("/api/settings/keys/gemini/test")
    assert test_key.status_code == 200
    assert test_key.json()["provider"] == "gemini"
    assert isinstance(test_key.json()["valid"], bool)

    del_key = api_client.delete("/api/settings/keys/gemini")
    assert del_key.status_code == 200
    assert del_key.json() == {"provider": "gemini", "configured": False}


@pytest.mark.tier1
def test_audio_devices_and_ui_stub_routes(api_client: httpx.Client) -> None:
    dev_resp = api_client.get("/api/settings/audio-devices")
    assert dev_resp.status_code == 200
    dev_data = dev_resp.json()
    assert isinstance(dev_data["inputs"], list)
    assert isinstance(dev_data["loopbacks"], list)

    # S06 (/ai/agents) & S08 (/templates) Phase 2/4 roadmap stubs must never 404
    for stub_route in ("/ai/agents", "/templates"):
        resp = api_client.get(stub_route)
        assert resp.status_code == 200
        assert "text/html" in resp.headers.get("content-type", "")
        assert '<div id="root"></div>' in resp.text


@pytest.mark.tier1
@pytest.mark.ui_build
def test_frontend_vitest_and_dist_build_integrity(m1_client: httpx.Client) -> None:
    dist_dir = REPO_ROOT / "frontend" / "dist"
    assert (dist_dir / "index.html").is_file()
    assets_dir = dist_dir / "assets"
    assert assets_dir.is_dir() and any(assets_dir.iterdir())

    # Verify live SPA delivery serves index.html from dist
    resp = m1_client.get("/")
    assert resp.status_code == 200
    assert '<div id="root"></div>' in resp.text

    # Run genuine Vitest + happy-dom frontend test suite (no Playwright installed)
    result = subprocess.run(
        ["npm.cmd", "test"],
        cwd=str(REPO_ROOT / "frontend"),
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert result.returncode == 0, (
        f"npm.cmd test failed (rc={result.returncode}):\n{result.stdout}\n{result.stderr}"
    )
