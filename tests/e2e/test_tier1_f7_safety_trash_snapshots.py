"""Tier 1 E2E tests for F7: .trash/ Soft Delete, Snapshots, Diff & Restore."""

from __future__ import annotations

import json

import httpx
import pytest

from .conftest import E2EServer


@pytest.mark.tier1
def test_delete_page_moves_to_trash_with_manifest(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    weekly_disk = live_server.vault_dir / "pages" / "weekly-sync.md"
    assert weekly_disk.is_file()

    del_resp = api_client.delete("/api/pages/page_weekly_sync")
    assert del_resp.status_code == 200
    del_data = del_resp.json()
    assert del_data["trashed"] is True
    trash_id = del_data["trash_id"]
    assert del_data["action_id"]
    assert not weekly_disk.exists()

    manifest_path = live_server.vault_dir / ".trash" / trash_id / "manifest.json"
    assert manifest_path.is_file()
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest["trash_id"] == trash_id
    assert manifest["entity_id"] == "page_weekly_sync"
    assert manifest["item_type"] == "page"

    trash_list = api_client.get("/api/trash").json()["items"]
    assert any(item["trash_id"] == trash_id for item in trash_list)


@pytest.mark.tier1
def test_restore_from_trash_recreates_file_and_index(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    trash_id = api_client.delete("/api/pages/page_weekly_sync").json()["trash_id"]

    restore_resp = api_client.post(f"/api/trash/{trash_id}/restore")
    assert restore_resp.status_code == 200
    restored = restore_resp.json()
    assert restored["restored"] is True
    assert restored["entity_id"] == "page_weekly_sync"
    assert (live_server.vault_dir / "pages" / "weekly-sync.md").is_file()

    get_resp = api_client.get("/api/pages/page_weekly_sync")
    assert get_resp.status_code == 200
    assert get_resp.json()["title"] == "Weekly Sync Notes"


@pytest.mark.tier1
def test_purge_trash_with_confirm_true_removes_permanently(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    trash_id = api_client.delete("/api/pages/page_weekly_sync").json()["trash_id"]

    purge_resp = api_client.delete(
        f"/api/trash/{trash_id}",
        params={"confirm": "true"},
    )
    assert purge_resp.status_code == 200
    assert purge_resp.json()["purged"] is True
    assert not (live_server.vault_dir / ".trash" / trash_id).exists()

    trash_items = api_client.get("/api/trash").json()["items"]
    assert all(item["trash_id"] != trash_id for item in trash_items)


@pytest.mark.tier1
def test_page_edit_creates_snapshot_and_unified_diff(api_client: httpx.Client) -> None:
    update_resp = api_client.put(
        "/api/pages/page_overview",
        json={
            "title": "Project Overview Revised",
            "create_snapshot": True,
        },
    )
    assert update_resp.status_code == 200

    snaps_resp = api_client.get("/api/snapshots", params={"target_id": "page_overview"})
    assert snaps_resp.status_code == 200
    snaps = snaps_resp.json()["items"]
    assert len(snaps) >= 1
    snapshot_id = snaps[0]["id"]

    diff_resp = api_client.get(f"/api/snapshots/{snapshot_id}/diff")
    assert diff_resp.status_code == 200
    diff_data = diff_resp.json()
    assert diff_data["snapshot_id"] == snapshot_id
    assert "Project Overview" in diff_data["before_text"]
    assert "Project Overview Revised" in diff_data["current_text"]
    assert diff_data["unified_diff"]


@pytest.mark.tier1
def test_snapshot_restore_reverts_content_and_creates_safety_snapshot(
    api_client: httpx.Client,
) -> None:
    api_client.put(
        "/api/pages/page_overview",
        json={"title": "Temporary Modified Title", "create_snapshot": True},
    )
    snaps = api_client.get("/api/snapshots", params={"target_id": "page_overview"}).json()["items"]
    assert len(snaps) >= 1
    snapshot_id = snaps[0]["id"]

    restore_resp = api_client.post(f"/api/snapshots/{snapshot_id}/restore")
    assert restore_resp.status_code == 200
    restored = restore_resp.json()
    assert restored["restored"] is True
    assert restored["target_id"] == "page_overview"
    assert restored["new_snapshot_id"]

    page_after = api_client.get("/api/pages/page_overview").json()
    assert page_after["title"] == "Project Overview"
