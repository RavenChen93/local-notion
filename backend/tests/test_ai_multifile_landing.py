"""Tests for Jarvis multi-file cross-comparison context and 1-click save-to-page / push-to-db."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from local_notion.api.app import create_app
from local_notion.config import AppSettings


def test_ai_multifile_context_save_and_push_actions(tmp_path: Path) -> None:
    vault = tmp_path / "Vault"
    ext_dir = tmp_path / "MountedDocs"
    ext_dir.mkdir(parents=True)
    (ext_dir / "report_a.md").write_text("Q4 budget is 120000 NTD. Target KPI: 50 demos.", encoding="utf-8")
    (ext_dir / "report_b.md").write_text("Q4 budget revised to 150000 NTD. Target KPI: 60 demos.", encoding="utf-8")

    app = create_app(AppSettings(vault_path=vault, mock_ai=True))
    with TestClient(app) as client:
        # 1. Mount folder, create a meeting and a database
        mnt = client.post(
            "/api/mounts",
            json={"label": "ProjectDocs", "absolute_path": str(ext_dir), "access_mode": "read_only"},
        )
        assert mnt.status_code == 201, mnt.text
        mount_id = mnt.json()["id"]

        mtg = client.post("/api/meetings", json={"title": "Weekly Review"})
        assert mtg.status_code == 201
        meeting_id = mtg.json()["id"]

        db = client.post(
            "/api/databases",
            json={
                "title": "Action Tracker",
                "columns": [
                    {"id": "title", "name": "Task", "type": "text"},
                    {"id": "status", "name": "Status", "type": "select", "options": [{"value": "Todo"}, {"value": "Done"}]},
                    {"id": "owner", "name": "負責人", "type": "text"},
                    {"id": "due", "name": "到期日", "type": "date"},
                ],
            },
        )
        assert db.status_code == 201, db.text
        db_id = db.json()["id"]

        # 2. List context sources
        ctx = client.get("/api/ai/context-sources")
        assert ctx.status_code == 200
        ctx_data = ctx.json()
        assert len(ctx_data["mounted_files"]) == 2
        assert any(m["id"] == meeting_id for m in ctx_data["meetings"])
        assert any(d["id"] == db_id for d in ctx_data["databases"])

        # 3. Chat with multiple mounted_file + meeting mentions
        chat = client.post(
            "/api/ai/chat",
            json={
                "message": "比對兩份報告的預算差異",
                "mentions": [
                    {"type": "mounted_file", "mount_id": mount_id, "rel_path": "report_a.md"},
                    {"type": "mounted_file", "mount_id": mount_id, "rel_path": "report_b.md"},
                    {"type": "meeting", "id": meeting_id},
                ],
                "use_graphrag": True,
            },
        )
        assert chat.status_code == 200, chat.text
        cites = chat.json()["citations"]
        cite_titles = {c["title"] for c in cites}
        assert "report_a.md" in cite_titles
        assert "report_b.md" in cite_titles
        assert "Weekly Review" in cite_titles
        # Mounted file citations carry mount_id & rel_path for direct navigation
        mf_cites = [c for c in cites if c["doc_type"] == "mounted_file"]
        assert all(c.get("mount_id") == mount_id and c.get("rel_path") for c in mf_cites)

        # 4. Save Jarvis reply to a new Vault page
        saved = client.post(
            "/api/ai/save-to-page",
            json={
                "title": "Q4 預算差異比對",
                "question": "比對兩份報告的預算差異",
                "content": "- 預算由 120,000 調整為 150,000\n- KPI 由 50 場提升至 60 場",
                "citations": cites,
            },
        )
        assert saved.status_code == 201, saved.text
        page_id = saved.json()["id"]
        page_res = client.get(f"/api/pages/{page_id}")
        assert page_res.status_code == 200
        assert page_res.json()["title"] == "Q4 預算差異比對"

        # 5. Extract action items from Jarvis reply and push to database
        pushed = client.post(
            "/api/ai/extract-actions-to-db",
            json={
                "database_id": db_id,
                "source_title": "report_a.md × report_b.md",
                "content": (
                    "### 後續行動\n"
                    "- [ ] 確認 150,000 預算核銷流程（負責人：曉佩，2026-12-15）\n"
                    "- 更新簡報第 5 頁 KPI 數據（負責人：羿均，2026-12-18）\n"
                ),
            },
        )
        assert pushed.status_code == 201, pushed.text
        p_data = pushed.json()
        assert p_data["created_count"] == 2
        db_after = client.get(f"/api/databases/{db_id}").json()
        assert len(db_after["rows"]) == 2
        cells0 = db_after["rows"][0]["cells"]
        assert "150,000" in cells0["Task"]
        assert cells0["Status"] == "Todo"
        assert cells0["負責人"] == "曉佩"
        assert cells0["到期日"] == "2026-12-15"
