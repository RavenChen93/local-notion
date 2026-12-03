"""Phase 2 backend tests: 8 advanced Markdown blocks, synced blocks, templates, import/export & ZIP backup."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient
from openpyxl import Workbook

from local_notion.api.app import create_app
from local_notion.config import AppSettings
from local_notion.storage.markdown import parse_blocks, serialize_blocks


def _client(tmp_path: Path) -> TestClient:
    cfg = AppSettings(vault_path=tmp_path / "vault", mock_ai=True)
    app = create_app(cfg)
    return TestClient(app)


def test_phase2_markdown_blocks_round_trip() -> None:
    blocks = [
        {"id": "b_math", "type": "math", "props": {"latex": "E = mc^2"}, "content": [{"type": "text", "text": "E = mc^2", "marks": []}], "children": []},
        {"id": "b_toc", "type": "toc", "props": {}, "content": [], "children": []},
        {"id": "b_sync", "type": "synced_block", "props": {"sync_id": "sync_abc", "text": "Shared text"}, "content": [], "children": []},
        {"id": "b_btn", "type": "action_button", "props": {"label": "Add Task", "action": "add_db_row", "target_id": "tasks", "payload": "New"}, "content": [], "children": []},
        {"id": "b_bm", "type": "bookmark", "props": {"url": "https://example.com", "title": "Example", "description": "Demo", "favicon": ""}, "content": [], "children": []},
        {"id": "b_emb", "type": "embed", "props": {"url": "https://youtu.be/dQw4w9WgXcQ", "height": 360}, "content": [], "children": []},
        {"id": "b_col", "type": "columns", "props": {"columns": ["Col 1", "Col 2", "Col 3"], "widths": [33.3, 33.3, 33.4]}, "content": [], "children": []},
        {"id": "b_ldb", "type": "linked_database", "props": {"database_id": "tasks", "view_id": "vw_table"}, "content": [], "children": []},
    ]
    md = serialize_blocks(blocks)
    assert "$$\nE = mc^2\n$$" in md
    reparsed = parse_blocks(md)
    assert [b["type"] for b in reparsed] == [b["type"] for b in blocks]
    assert reparsed[0]["props"]["latex"] == "E = mc^2"
    assert reparsed[2]["props"]["sync_id"] == "sync_abc"
    assert reparsed[6]["props"]["columns"] == ["Col 1", "Col 2", "Col 3"]
    assert reparsed[7]["props"]["database_id"] == "tasks"


def test_synced_blocks_templates_import_export_and_backup_restore(tmp_path: Path) -> None:
    with _client(tmp_path) as client:
        # 1. Synced Block PUT & GET
        r_put = client.put("/api/synced-blocks/sync_123", json={"text": "跨頁同步內容"})
        assert r_put.status_code == 200
        r_get = client.get("/api/synced-blocks/sync_123")
        assert r_get.status_code == 200 and r_get.json()["text"] == "跨頁同步內容"

        # 2. Templates list & apply (both page and database)
        tpls = client.get("/api/templates").json()["items"]
        assert len(tpls) >= 4
        applied_page = client.post("/api/templates/tpl_monthly_meeting/apply").json()
        assert applied_page["kind"] == "page"
        page_id = applied_page["id"]

        applied_db = client.post("/api/templates/tpl_project_tracker/apply").json()
        assert applied_db["kind"] == "database"
        db_id = applied_db["id"]

        # Verify Calendar & Gallery views exist on template database
        db_detail = client.get(f"/api/databases/{db_id}").json()
        view_types = {v["type"] for v in db_detail["schema"]["views"]}
        assert {"table", "board", "list", "calendar", "gallery"}.issubset(view_types)

        # 3. Export page to MD / DOCX / PDF / PPTX
        assert client.get(f"/api/export/page/{page_id}?format=md").status_code == 200
        r_docx = client.get(f"/api/export/page/{page_id}?format=docx")
        assert r_docx.status_code == 200 and r_docx.content[:2] == b"PK"
        r_pdf = client.get(f"/api/export/page/{page_id}?format=pdf")
        assert r_pdf.status_code == 200 and r_pdf.content.startswith(b"%PDF-1.4")
        r_pptx = client.get(f"/api/export/page/{page_id}?format=pptx")
        assert r_pptx.status_code == 200 and r_pptx.content[:2] == b"PK"

        # 4. Export database to XLSX / CSV / MD / PPTX
        r_xlsx = client.get(f"/api/export/database/{db_id}?format=xlsx")
        assert r_xlsx.status_code == 200 and r_xlsx.content[:2] == b"PK"
        assert client.get(f"/api/export/database/{db_id}?format=csv").status_code == 200
        assert client.get(f"/api/export/database/{db_id}?format=md").status_code == 200
        assert client.get(f"/api/export/database/{db_id}?format=pptx").status_code == 200

        # 5. Import Excel (.xlsx)
        wb = Workbook()
        ws = wb.active
        ws.title = "Q4預算"
        ws.append(["項目", "金額", "截止日"])
        ws.append(["伺服器", 24000, "2026-12-20"])
        buf = io.BytesIO()
        wb.save(buf)
        r_imp_xl = client.post(
            "/api/import/excel",
            files={"file": ("budget.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
        assert r_imp_xl.status_code == 200 and r_imp_xl.json()["total"] == 1

        # 6. Import Notion ZIP (Markdown + CSV)
        zbuf = io.BytesIO()
        with zipfile.ZipFile(zbuf, "w") as zf:
            zf.writestr("notes/Imported Note.md", "# Imported Note\n\nHello from Notion")
            zf.writestr("tables/Tasks.csv", "Name,Budget\nAlpha,1000\n")
        r_imp_n = client.post(
            "/api/import/notion",
            files={"file": ("notion_export.zip", zbuf.getvalue(), "application/zip")},
        )
        assert r_imp_n.status_code == 200
        assert len(r_imp_n.json()["imported_pages"]) == 1
        assert len(r_imp_n.json()["imported_databases"]) == 1

        # 7. Full Workspace ZIP Backup & Restore
        r_bak = client.get("/api/workspace/backup.zip")
        assert r_bak.status_code == 200 and r_bak.content[:2] == b"PK"
        r_rest = client.post(
            "/api/workspace/restore",
            files={"file": ("backup.zip", r_bak.content, "application/zip")},
        )
        assert r_rest.status_code == 200 and r_rest.json()["restored_files"] >= 3
