"""Phase 3 backend tests: L30-L32, L35-L39 Database Power Features & L46 Meeting Follow-up Export."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from local_notion.api.app import create_app
from local_notion.config import AppSettings


def _client(tmp_path: Path) -> TestClient:
    cfg = AppSettings(vault_path=tmp_path / "vault", mock_ai=True)
    app = create_app(cfg)
    return TestClient(app)


def test_phase3_system_properties_and_auto_id(tmp_path: Path) -> None:
    """L30: created_time, last_edited_time, auto_id with custom prefix."""
    c = _client(tmp_path)
    res = c.post(
        "/api/databases",
        json={
            "name": "Engineering Tickets",
            "columns": [
                {"id": "c_title", "name": "Title", "type": "text"},
                {"id": "c_code", "name": "Ticket Code", "type": "auto_id", "config": {"prefix": "ENG"}},
                {"id": "c_created", "name": "Created", "type": "created_time"},
                {"id": "c_edited", "name": "Edited", "type": "last_edited_time"},
            ],
        },
    )
    assert res.status_code == 201
    db_id = res.json()["id"]

    r1 = c.post(f"/api/databases/{db_id}/rows", json={"cells": {"Title": "Fix login"}}).json()
    r2 = c.post(f"/api/databases/{db_id}/rows", json={"cells": {"Title": "Add Gantt"}}).json()
    assert r1["cells"]["Ticket Code"] == "ENG-001"
    assert r2["cells"]["Ticket Code"] == "ENG-002"
    assert r1["cells"]["Created"]
    assert r1["cells"]["Edited"]

    # Updating row updates last_edited_time but preserves created_time & auto_id
    r1_upd = c.patch(
        f"/api/databases/{db_id}/rows/{r1['id']}",
        json={"cells": {"Title": "Fix login bug", "Ticket Code": "HACK-999"}},
    ).json()
    assert r1_upd["cells"]["Title"] == "Fix login bug"
    assert r1_upd["cells"]["Ticket Code"] == "ENG-001"
    assert r1_upd["cells"]["Created"] == r1["cells"]["Created"]


def test_phase3_cross_db_relation_and_rollup(tmp_path: Path) -> None:
    """L31: Cross-database Relation & Rollup (count, sum, done_pct)."""
    c = _client(tmp_path)
    tasks_db = c.post(
        "/api/databases",
        json={
            "name": "Sprint Tasks",
            "columns": [
                {"id": "t_title", "name": "Task", "type": "text"},
                {"id": "t_status", "name": "Status", "type": "status"},
                {"id": "t_pts", "name": "Points", "type": "number"},
            ],
        },
    ).json()["id"]

    t1 = c.post(f"/api/databases/{tasks_db}/rows", json={"cells": {"Task": "API", "Status": "Done", "Points": "5"}}).json()
    t2 = c.post(f"/api/databases/{tasks_db}/rows", json={"cells": {"Task": "UI", "Status": "Todo", "Points": "3"}}).json()

    opts = c.get(f"/api/databases/{tasks_db}/relation-options").json()
    assert len(opts["items"]) == 2

    proj_db = c.post(
        "/api/databases",
        json={
            "name": "Projects",
            "columns": [
                {"id": "p_name", "name": "Project", "type": "text"},
                {"id": "p_rel", "name": "Tasks", "type": "relation", "config": {"target_db_id": tasks_db}},
                {
                    "id": "p_cnt",
                    "name": "Task Count",
                    "type": "rollup",
                    "config": {"relation_column_id": "p_rel", "aggregation": "count"},
                },
                {
                    "id": "p_pts",
                    "name": "Total Points",
                    "type": "rollup",
                    "config": {"relation_column_id": "p_rel", "target_column": "Points", "aggregation": "sum"},
                },
                {
                    "id": "p_pct",
                    "name": "Progress",
                    "type": "rollup",
                    "config": {"relation_column_id": "p_rel", "target_column": "Status", "aggregation": "done_pct"},
                },
            ],
        },
    ).json()["id"]

    p1 = c.post(
        f"/api/databases/{proj_db}/rows",
        json={"cells": {"Project": "Local Notion Phase 3", "Tasks": f"{t1['id']};{t2['id']}"}},
    ).json()
    assert p1["cells"]["Task Count"] == "2"
    assert p1["cells"]["Total Points"] == "8"
    assert p1["cells"]["Progress"] == "50%"
    assert [x["title"] for x in p1["relation_labels"]["Tasks"]] == ["API", "UI"]


def test_phase3_ai_autofill_subitems_templates_deps_and_automations(tmp_path: Path) -> None:
    """L32 AI Autofill, L35 Sub-items & Row Templates, L36 Deps, L39 Automations."""
    c = _client(tmp_path)
    db = c.post(
        "/api/databases",
        json={
            "name": "Roadmap",
            "default_view_type": "timeline",
            "columns": [
                {"id": "c_title", "name": "Title", "type": "text"},
                {"id": "c_status", "name": "Status", "type": "status"},
                {"id": "c_done_date", "name": "Done Date", "type": "date"},
                {"id": "c_ai", "name": "AI Category", "type": "ai_autofill", "config": {"mode": "classify"}},
            ],
        },
    ).json()
    db_id = db["id"]

    # L35: Save Row Template and create row from template
    tpl = c.post(
        f"/api/databases/{db_id}/templates",
        json={
            "name": "Bug Template",
            "icon": "🐞",
            "default_cells": {"Status": "Todo"},
            "blocks": [
                {"id": "b1", "type": "heading_2", "props": {}, "content": [{"type": "text", "text": "重現步驟"}], "children": []}
            ],
        },
    ).json()
    assert tpl["name"] == "Bug Template"

    parent = c.post(
        f"/api/databases/{db_id}/rows",
        json={"cells": {"Title": "Fix chart bug"}, "template_id": tpl["id"]},
    ).json()
    assert parent["cells"]["Status"] == "Todo"
    row_page = c.get(f"/api/databases/{db_id}/rows/{parent['id']}/page").json()
    assert any(b["type"] == "heading_2" for b in row_page["blocks"])

    # L35 Sub-items + L36 Dependencies
    child = c.post(
        f"/api/databases/{db_id}/rows",
        json={
            "cells": {"Title": "Write regression test"},
            "parent_row_id": parent["id"],
            "depends_on": [parent["id"]],
        },
    ).json()
    assert child["parent_row_id"] == parent["id"]
    assert child["depends_on"] == [parent["id"]]

    fetched = c.get(f"/api/databases/{db_id}").json()
    parent_fetched = next(r for r in fetched["rows"] if r["id"] == parent["id"])
    assert parent_fetched["child_count"] == 1

    # L32 AI Autofill
    af = c.post(f"/api/databases/{db_id}/ai-autofill", json={"column_id": "c_ai"}).json()
    assert af["updated_count"] == 2
    assert af["items"][0]["value"] == "缺陷修復"

    # L39 Automations: when Status -> Done, set Done Date = {{today}} and append note
    rule1 = c.post(
        f"/api/databases/{db_id}/automations",
        json={
            "name": "Stamp Done Date",
            "trigger_type": "property_changed",
            "trigger_column": "Status",
            "trigger_value": "Done",
            "action_type": "set_property",
            "action_config": {"column": "Done Date", "value": "{{today}}"},
        },
    ).json()
    assert rule1["enabled"] is True

    updated_parent = c.patch(
        f"/api/databases/{db_id}/rows/{parent['id']}",
        json={"cells": {"Status": "Done"}},
    ).json()
    assert len(updated_parent["cells"]["Done Date"]) == 10  # YYYY-MM-DD

    autos = c.get(f"/api/databases/{db_id}/automations").json()
    assert len(autos["logs"]) >= 1
    assert autos["logs"][0]["row_id"] == parent["id"]


def test_phase3_meeting_followup_export_md_docx_pptx(tmp_path: Path) -> None:
    """L46: One-click export '前次例會提醒及追蹤事項' in MD, DOCX, and PPTX."""
    c = _client(tmp_path)
    mtg = c.post("/api/meetings", json={"title": "週例會同步", "date": "2026-12-04"}).json()
    mtg_id = mtg["id"]

    # Populate transcript + summary + action items using mock-ai
    assert c.post(f"/api/meetings/{mtg_id}/transcribe", json={}).status_code == 200
    assert c.post(f"/api/meetings/{mtg_id}/summarize", json={}).status_code == 200

    # Markdown export
    md_res = c.get(f"/api/meetings/{mtg_id}/export/followup?format=md")
    assert md_res.status_code == 200
    assert "前次例會提醒及追蹤事項" in md_res.text
    assert "| 項次 | 追蹤事項 | 負責人 | 期限 | 狀態 | 備註 / 進度 |" in md_res.text

    # DOCX export (valid zip with word/document.xml)
    docx_res = c.get(f"/api/meetings/{mtg_id}/export/followup?format=docx")
    assert docx_res.status_code == 200
    with zipfile.ZipFile(io.BytesIO(docx_res.content)) as zf:
        assert "word/document.xml" in zf.namelist()

    # PPTX export (valid zip with ppt/slides/slide1.xml)
    pptx_res = c.get(f"/api/meetings/{mtg_id}/export/followup?format=pptx")
    assert pptx_res.status_code == 200
    with zipfile.ZipFile(io.BytesIO(pptx_res.content)) as zf:
        assert "ppt/slides/slide1.xml" in zf.namelist()
