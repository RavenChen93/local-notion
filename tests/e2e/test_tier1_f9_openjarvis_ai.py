"""Tier 1 E2E tests for F9: OpenJarvis L1/L2/L3, 7 Tool Groups, Approvals & Trace Undo."""

from __future__ import annotations

import httpx
import pytest


@pytest.mark.tier1
def test_ai_status_mock_mode(api_client: httpx.Client) -> None:
    resp = api_client.get("/api/ai/status")
    assert resp.status_code == 200
    data = resp.json()
    assert data["autonomy_level"] in ("L1", "L2", "L3")
    assert data["primary_engine"]
    assert isinstance(data["available_engines"], list) and len(data["available_engines"]) >= 1
    assert data["mock_mode"] is True


@pytest.mark.tier1
def test_ai_chat_with_mentions_and_graphrag_citations(api_client: httpx.Client) -> None:
    resp = api_client.post(
        "/api/ai/chat",
        json={
            "message": "Summarize Project Overview and Weekly Sync Notes",
            "mentions": [{"type": "page", "id": "page_overview"}],
            "use_graphrag": True,
            "autonomy_level": "L1",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["conversation_id"]
    assert isinstance(data["reply"], str) and data["reply"]
    assert isinstance(data["citations"], list)
    assert data["engine_used"]
    assert data["trace_id"]
    assert isinstance(data["tool_actions"], list)
    assert isinstance(data["pending_approvals"], list)


@pytest.mark.tier1
def test_inline_ai_rewrite_and_mermaid_on_page(api_client: httpx.Client) -> None:
    rewrite_resp = api_client.post(
        "/api/pages/page_overview/ai-inline",
        json={
            "action": "rewrite",
            "selection_text": "All pages live on disk in open formats.",
        },
    )
    assert rewrite_resp.status_code == 200
    rewrite_data = rewrite_resp.json()
    assert rewrite_data["result_text"]
    assert rewrite_data["engine_used"]
    assert rewrite_data["trace_id"]

    mermaid_resp = api_client.post(
        "/api/pages/page_overview/ai-inline",
        json={
            "action": "mermaid",
            "selection_text": "Audio Capture -> FFmpeg -> Transcript -> DB",
        },
    )
    assert mermaid_resp.status_code == 200
    mermaid_data = mermaid_resp.json()
    assert "flowchart" in mermaid_data["result_text"] or "graph" in mermaid_data["result_text"]


@pytest.mark.tier1
def test_autonomy_l2_queues_approval_and_approve_executes(api_client: httpx.Client) -> None:
    chat_resp = api_client.post(
        "/api/ai/chat",
        json={
            "message": "Create a new page titled L2 Approved Page with a summary paragraph",
            "autonomy_level": "L2",
        },
    )
    assert chat_resp.status_code == 200
    data = chat_resp.json()
    assert len(data["pending_approvals"]) >= 1, (
        f"Expected queued PendingAction in L2 mode, got: {data}"
    )

    approval_id = data["pending_approvals"][0]["id"]
    decision_resp = api_client.post(
        f"/api/ai/approvals/{approval_id}/decision",
        json={"decision": "approve"},
    )
    assert decision_resp.status_code == 200
    dec_data = decision_resp.json()
    assert dec_data["approval_id"] == approval_id
    assert dec_data["status"] in ("approved", "executed")


@pytest.mark.tier1
def test_autonomy_l3_executes_with_trace_and_one_click_undo(api_client: httpx.Client) -> None:
    chat_resp = api_client.post(
        "/api/ai/chat",
        json={
            "message": "Update page_overview to append an AI-generated status note",
            "mentions": [{"type": "page", "id": "page_overview"}],
            "autonomy_level": "L3",
        },
    )
    assert chat_resp.status_code == 200
    chat_data = chat_resp.json()
    trace_id = chat_data["trace_id"]
    assert trace_id

    traces_resp = api_client.get("/api/traces", params={"limit": 20})
    assert traces_resp.status_code == 200
    assert len(traces_resp.json()["audit_logs"]) >= 1

    trace_detail = api_client.get(f"/api/traces/{trace_id}")
    assert trace_detail.status_code == 200
    executed_actions = [
        a for a in trace_detail.json()["audit_logs"] if a["status"] == "executed"
    ]
    assert len(executed_actions) >= 1, f"Expected executed audit log: {trace_detail.json()}"

    action_id = executed_actions[0]["id"]
    undo_resp = api_client.post(f"/api/traces/{action_id}/undo")
    assert undo_resp.status_code == 200
    undo_data = undo_resp.json()
    assert undo_data["undone"] is True
    assert undo_data["action_id"] == action_id
    assert undo_data["restored_path"]

    after_trace = api_client.get(f"/api/traces/{trace_id}").json()
    undone_entry = next(a for a in after_trace["audit_logs"] if a["id"] == action_id)
    assert undone_entry["status"] == "undone"
