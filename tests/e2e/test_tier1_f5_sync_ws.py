"""Tier 1 E2E tests for F5: Bidirectional Sync, Atomic Writes & /ws/events."""

from __future__ import annotations

import time

import httpx
import pytest

from .conftest import E2EServer
from .helpers import collect_ws_events, wait_until, ws_events_session


@pytest.mark.tier1
def test_ws_events_external_file_created_indexes_and_broadcasts(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    ext_file = live_server.vault_dir / "pages" / "ext-created.md"

    with ws_events_session(live_server.ws("/ws/events")) as ws:
        ext_file.write_text(
            "# External Created Note\n\nBody with ExtCreatedToken88.\n",
            encoding="utf-8",
        )
        events = collect_ws_events(
            ws,
            timeout=3.0,
            stop_on=lambda ev: ev.get("event") == "file_created"
            and "ext-created.md" in str(ev.get("payload", {}).get("path", "")),
        )

    matched = [
        ev
        for ev in events
        if ev.get("event") == "file_created"
        and "ext-created.md" in str(ev.get("payload", {}).get("path", ""))
    ]
    assert matched, f"Expected file_created WS event, got {events}"
    assert matched[0]["payload"]["source"] == "external"
    assert matched[0]["payload"]["entity_type"] == "page"
    assert matched[0].get("timestamp")

    hits = wait_until(
        lambda: [
            r
            for r in api_client.get("/api/search", params={"q": "ExtCreatedToken88"}).json()["results"]
        ],
        timeout=3.0,
        description="FTS5 index of externally created page",
    )
    assert len(hits) >= 1


@pytest.mark.tier1
def test_ws_events_external_file_modified_creates_snapshot_and_updates(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    weekly_path = live_server.vault_dir / "pages" / "weekly-sync.md"
    original = weekly_path.read_text(encoding="utf-8")

    with ws_events_session(live_server.ws("/ws/events")) as ws:
        weekly_path.write_text(
            original + "\n\nExternalVSCodeEditToken77 added externally.\n",
            encoding="utf-8",
        )
        events = collect_ws_events(
            ws,
            timeout=3.0,
            stop_on=lambda ev: ev.get("event") == "file_changed"
            and ev.get("payload", {}).get("entity_id") == "page_weekly_sync",
        )

    assert any(
        ev.get("event") == "file_changed"
        and ev.get("payload", {}).get("source") == "external"
        for ev in events
    ), f"Expected file_changed WS event, got {events}"

    snaps = api_client.get("/api/snapshots", params={"target_id": "page_weekly_sync"}).json()["items"]
    assert len(snaps) >= 1

    page_after = api_client.get("/api/pages/page_weekly_sync").json()
    assert "ExternalVSCodeEditToken77" in str(page_after["blocks"])


@pytest.mark.tier1
def test_ws_events_external_file_deleted_unindexes_page(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    weekly_path = live_server.vault_dir / "pages" / "weekly-sync.md"

    with ws_events_session(live_server.ws("/ws/events")) as ws:
        weekly_path.unlink()
        events = collect_ws_events(
            ws,
            timeout=3.0,
            stop_on=lambda ev: ev.get("event") == "file_deleted"
            and "weekly-sync.md" in str(ev.get("payload", {}).get("path", "")),
        )

    assert any(ev.get("event") == "file_deleted" for ev in events), f"Got {events}"

    wait_until(
        lambda: api_client.get("/api/pages/page_weekly_sync").status_code == 404,
        timeout=3.0,
        description="page_weekly_sync removal after external delete",
    )


@pytest.mark.tier1
def test_app_write_suppresses_echo_no_external_ws_event(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    with ws_events_session(live_server.ws("/ws/events")) as ws:
        resp = api_client.put(
            "/api/pages/page_overview",
            json={"title": "Project Overview Echo Check"},
        )
        assert resp.status_code == 200
        # Wait past the 250ms debounce + 1.5s token window to confirm zero echo broadcasts
        events = collect_ws_events(ws, timeout=1.6)

    external_echoes = [
        ev
        for ev in events
        if ev.get("event") in ("file_changed", "file_created")
        and ev.get("payload", {}).get("source") == "external"
        and "project-overview.md" in str(ev.get("payload", {}).get("path", ""))
    ]
    assert external_echoes == [], f"Echo suppression failed: {external_echoes}"

    disk_md = (live_server.vault_dir / "pages" / "project-overview.md").read_text(encoding="utf-8")
    assert "Project Overview Echo Check" in disk_md


@pytest.mark.tier1
def test_watcher_ignores_tmp_and_office_lock_files(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    pages_dir = live_server.vault_dir / "pages"

    with ws_events_session(live_server.ws("/ws/events")) as ws:
        (pages_dir / "~$office-lock.md").write_text("# Ignored Lock\n", encoding="utf-8")
        (pages_dir / "draft.md.tmp.12345").write_text("# Ignored Tmp\n", encoding="utf-8")
        time.sleep(0.5)
        events = collect_ws_events(ws, timeout=1.0)

    assert not any(
        ev.get("event") in ("file_created", "file_changed")
        and ("~$office-lock.md" in str(ev) or "draft.md.tmp.12345" in str(ev))
        for ev in events
    )
    titles = {p["title"] for p in api_client.get("/api/pages").json()["items"]}
    assert "Ignored Lock" not in titles
    assert "Ignored Tmp" not in titles
