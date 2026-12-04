"""Phase 4 backend tests: L48 Local Whisper, L55 Custom Agents, L56 Cron/Watch Triggers, L57 Telemetry, L65 Quick Capture."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from fastapi.testclient import TestClient

from local_notion.api.app import create_app
from local_notion.api.routes_phase4 import _cron_matches_now
from local_notion.config import AppSettings


def _client(tmp_path: Path) -> TestClient:
    cfg = AppSettings(vault_path=tmp_path / "vault", mock_ai=True)
    app = create_app(cfg)
    return TestClient(app)


def test_phase4_custom_agents_triggers_and_telemetry(tmp_path: Path) -> None:
    """L55 Custom Agents CRUD + Run, L56 Cron/Folder-Watch Triggers, L57 Telemetry Monitor."""
    c = _client(tmp_path)

    # Starter agents auto-seeded
    listed = c.get("/api/agents").json()
    assert len(listed["items"]) >= 2
    assert len(listed["tool_groups"]) == 7

    # Create a custom agent with cron trigger
    created = c.post(
        "/api/agents",
        json={
            "name": "QA 每日巡檢員",
            "icon": "🛡️",
            "description": "每天早上巡檢逾期任務",
            "system_prompt": "整理逾期任務清單",
            "autonomy_level": "L1",
            "tool_groups": ["workspace_read", "graph_tools"],
            "trigger": {"type": "cron", "cron_expr": "0 9 * * *", "enabled": True},
        },
    )
    assert created.status_code == 201
    agent_id = created.json()["id"]

    # Run agent manually (L55)
    run_res = c.post(f"/api/agents/{agent_id}/run", json={"input_prompt": "回報今日進度"})
    assert run_res.status_code == 200
    run_data = run_res.json()
    assert run_data["agent_id"] == agent_id
    assert run_data["status"] == "ok"
    assert run_data["latency_ms"] >= 0

    # Cron matcher unit check + force trigger tick (L56)
    assert _cron_matches_now("0 9 * * 1", datetime(2026, 12, 7, 9, 0, tzinfo=timezone.utc)) is True
    assert _cron_matches_now("0 9 * * 1", datetime(2026, 12, 7, 10, 0, tzinfo=timezone.utc)) is False

    tick = c.post("/api/agents/triggers/tick", json={"force": True}).json()
    assert tick["triggered_count"] >= 1

    # Telemetry monitor aggregates runs (L57)
    tel = c.get("/api/ai/telemetry").json()
    assert tel["summary"]["total_calls"] >= 2
    assert tel["summary"]["local_ratio_pct"] == 100.0
    assert tel["summary"]["total_cost_twd"] == 0.0
    assert len(tel["by_engine"]) >= 1
    assert len(tel["recent_runs"]) >= 2

    # Delete custom agent
    del_res = c.delete(f"/api/agents/{agent_id}")
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True


def test_phase4_local_whisper_offline_fallback(tmp_path: Path) -> None:
    """L48: Local Whisper status check and 100% offline transcription fallback."""
    # Even with mock_ai=False and NO API keys configured, local_whisper fallback must work offline!
    cfg = AppSettings(vault_path=tmp_path / "vault", mock_ai=False)
    c = TestClient(create_app(cfg))

    st = c.get("/api/meetings/whisper/status")
    assert st.status_code == 200
    assert "backend" in st.json()

    mtg = c.post("/api/meetings", json={"title": "離線會議測試", "date": "2026-12-04"}).json()
    res = c.post(
        f"/api/meetings/{mtg['id']}/transcribe",
        json={"engine": "local_whisper"},
    )
    assert res.status_code == 200
    detail = res.json()
    assert detail["status"] == "done"
    assert len(detail["segments"]) >= 1
    assert "local_whisper" in str(detail.get("transcription_engine") or "")


def test_phase4_global_quick_capture_and_hotkey_script(tmp_path: Path) -> None:
    """L65: Quick Capture to Inbox Page, Database Row, and downloadable Windows AHK hotkey script."""
    c = _client(tmp_path)

    # 1. Capture to Inbox page (auto-creates Quick Capture Inbox)
    cap_page = c.post(
        "/api/quick-capture",
        json={"mode": "page", "title": "靈感", "text": "加入 Phase 4 全域快捷鍵", "tags": ["idea", "p4"]},
    )
    assert cap_page.status_code == 201
    p_data = cap_page.json()
    assert p_data["mode"] == "page"
    assert p_data["route"].startswith("/page/")

    page_detail = c.get(f"/api/pages/{p_data['page_id']}").json()
    assert page_detail["title"] == "Quick Capture Inbox"
    assert len(page_detail["blocks"]) >= 1

    # 2. Capture to Database row
    db_id = c.post("/api/databases", json={"name": "Capture DB"}).json()["id"]
    cap_db = c.post(
        "/api/quick-capture",
        json={"mode": "database", "database_id": db_id, "title": "快速待辦", "text": "記得回信給客戶"},
    )
    assert cap_db.status_code == 201
    assert cap_db.json()["database_id"] == db_id

    # 3. Downloadable Windows AHK v2 script
    ahk = c.get("/api/quick-capture/hotkey-script")
    assert ahk.status_code == 200
    assert "#Requires AutoHotkey v2.0" in ahk.text
    assert "/api/quick-capture" in ahk.text
