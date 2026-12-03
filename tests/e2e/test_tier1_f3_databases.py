"""Tier 1 E2E tests for F3: Hybrid Databases (Table/Board/List, Filter/Sort, TSV Paste, CSV)."""

from __future__ import annotations

import csv
import io
import json

import httpx
import pytest

from .conftest import E2EServer
from .helpers import all_11_db_property_columns


@pytest.mark.tier1
def test_list_and_get_seeded_database_views(api_client: httpx.Client) -> None:
    list_resp = api_client.get("/api/databases")
    assert list_resp.status_code == 200
    items = list_resp.json()["items"]
    assert any(db["id"] == "project_tasks" for db in items)

    db_resp = api_client.get("/api/databases/project_tasks", params={"view_id": "vw_table"})
    assert db_resp.status_code == 200
    data = db_resp.json()
    assert data["total_rows"] == 3
    assert len(data["schema"]["columns"]) == 6
    assert {v["type"] for v in data["schema"]["views"]} == {"table", "board", "list"}
    assert [r["id"] for r in data["rows"]] == ["TASK-001", "TASK-002", "TASK-003"]


@pytest.mark.tier1
def test_create_database_with_all_11_property_types(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    cols = all_11_db_property_columns()
    create_resp = api_client.post(
        "/api/databases",
        json={
            "name": "Phase 1 All-Types Tracker",
            "columns": cols,
            "default_view_type": "table",
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    db_id = created["schema"]["id"] if "schema" in created else created["id"]

    row_resp = api_client.post(
        f"/api/databases/{db_id}/rows",
        json={
            "cells": {
                "Title": "Verify 11 Property Types",
                "Budget": "12500.5",
                "Category": "Engineering",
                "Tags": ["Frontend", "Backend"],
                "Status": "In Progress",
                "Due Date": "2026-12-10",
                "Approved": "true",
                "Spec URL": "https://example.local/spec",
                "Owner Email": "owner@example.local",
                "Owner Phone": "+886-912-345-678",
                "Attachments": ["../attachments/spec.pdf"],
            }
        },
    )
    assert row_resp.status_code == 201

    db_dir = live_server.vault_dir / "databases" / db_id
    assert (db_dir / "_schema.json").is_file()
    assert (db_dir / "data.csv").is_file()
    schema_disk = json.loads((db_dir / "_schema.json").read_text(encoding="utf-8"))
    assert len(schema_disk["columns"]) == 11


@pytest.mark.tier1
def test_row_crud_and_bidirectional_page_title_sync(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    add_resp = api_client.post(
        "/api/databases/project_tasks/rows",
        json={
            "cells": {
                "Title": "Initial Row Title",
                "Status": "Todo",
                "Priority": "Medium",
                "Due Date": "2026-12-12",
                "Progress": "10",
                "Done": "false",
            }
        },
    )
    assert add_resp.status_code == 201
    row_id = add_resp.json()["id"]

    patch_resp = api_client.patch(
        f"/api/databases/project_tasks/rows/{row_id}",
        json={"cells": {"Progress": "45"}},
    )
    assert patch_resp.status_code == 200

    page_get = api_client.get(f"/api/databases/project_tasks/rows/{row_id}/page")
    assert page_get.status_code == 200

    page_put = api_client.put(
        f"/api/databases/project_tasks/rows/{row_id}/page",
        json={
            "title": "Synced Row Title From Page",
            "blocks": [
                {
                    "id": "blk_row_1",
                    "type": "paragraph",
                    "props": {},
                    "content": [{"type": "text", "text": "Row details", "marks": []}],
                    "children": [],
                }
            ],
        },
    )
    assert page_put.status_code == 200
    assert page_put.json()["title"] == "Synced Row Title From Page"

    db_after = api_client.get("/api/databases/project_tasks").json()
    row_after = next(r for r in db_after["rows"] if r["id"] == row_id)
    assert row_after["cells"]["Title"] == "Synced Row Title From Page"

    csv_text = (live_server.vault_dir / "databases" / "project_tasks" / "data.csv").read_text(
        encoding="utf-8"
    )
    assert "Synced Row Title From Page" in csv_text

    del_resp = api_client.delete(f"/api/databases/project_tasks/rows/{row_id}")
    assert del_resp.status_code == 200
    del_data = del_resp.json()
    assert del_data["trashed"] is True
    assert del_data["trash_id"]


@pytest.mark.tier1
def test_tsv_paste_expands_rows_and_adds_select_options(
    api_client: httpx.Client, live_server: E2EServer
) -> None:
    assert live_server.vault_dir is not None
    tsv_payload = (
        "Configure team glossary updated\tIn Progress\tUrgent\n"
        "New Pasted Task Alpha\tTodo\tUrgent\n"
    )
    resp = api_client.post(
        "/api/databases/project_tasks/paste",
        json={
            "start_row_index": 2,
            "start_col_index": 0,
            "tsv": tsv_payload,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["updated_rows"] >= 1
    assert data["created_rows"] >= 1
    assert isinstance(data["warnings"], list)
    assert len(data["rows"]) >= 4

    schema_disk = json.loads(
        (live_server.vault_dir / "databases" / "project_tasks" / "_schema.json").read_text(
            encoding="utf-8"
        )
    )
    priority_col = next(c for c in schema_disk["columns"] if c["id"] == "col_priority")
    option_names = {opt["name"] for opt in priority_col["config"]["options"]}
    assert "Urgent" in option_names


@pytest.mark.tier1
def test_schema_compound_filter_sort_and_csv_export(api_client: httpx.Client) -> None:
    current = api_client.get("/api/databases/project_tasks").json()["schema"]
    views = current["views"]
    for view in views:
        if view["id"] == "vw_table":
            view["filter_group"] = {
                "op": "and",
                "conditions": [
                    {"column_id": "col_priority", "operator": "eq", "value": "High"},
                ],
            }

    schema_resp = api_client.put(
        "/api/databases/project_tasks/schema",
        json={
            "row_detail_mode": "center_modal",
            "views": views,
        },
    )
    assert schema_resp.status_code == 200

    filtered = api_client.get(
        "/api/databases/project_tasks", params={"view_id": "vw_table"}
    ).json()
    filtered_ids = [r["id"] for r in filtered["rows"]]
    assert filtered_ids == ["TASK-001", "TASK-002"]

    csv_resp = api_client.get("/api/databases/project_tasks/export/csv")
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers.get("content-type", "")
    parsed_rows = list(csv.reader(io.StringIO(csv_resp.text)))
    assert parsed_rows[0] == ["id", "Title", "Status", "Priority", "Due Date", "Progress", "Done"]
    assert len(parsed_rows) == 4
