"""Unit tests for pluggable ONLYOFFICE Document Server integration (v1.3.0)."""

from __future__ import annotations

import io
from pathlib import Path
from unittest.mock import patch

from docx import Document as DocxDocument
from fastapi.testclient import TestClient

from local_notion.api.app import create_app
from local_notion.config import AppSettings


def _make_client(tmp_path: Path) -> tuple[TestClient, Path]:
    vault = tmp_path / "vault"
    mounted = tmp_path / "mounted_docs"
    mounted.mkdir(parents=True)
    doc = DocxDocument()
    doc.add_heading("Original Title", level=1)
    doc.add_paragraph("Original content")
    doc.save(str(mounted / "Report.docx"))
    # Also create a double-extension .docx.doc file
    doc.save(str(mounted / "LegacyName.docx.doc"))

    cfg = AppSettings(vault_path=vault, mock_ai=True)
    app = create_app(cfg)
    client = TestClient(app)
    resp = client.post(
        "/api/mounts",
        json={"label": "TestMount", "absolute_path": str(mounted), "access_mode": "read_write"},
    )
    assert resp.status_code in (200, 201)
    return client, mounted


def test_office_status_and_config_persistence(tmp_path: Path) -> None:
    client, _ = _make_client(tmp_path)
    with patch("local_notion.api.routes_onlyoffice._check_onlyoffice_health", return_value=False):
        r = client.get("/api/office/status")
        assert r.status_code == 200
        body = r.json()
        assert body["enabled"] is False
        assert body["available"] is False
        assert body["mode"] == "fallback"

    with patch("local_notion.api.routes_onlyoffice._check_onlyoffice_health", return_value=True):
        r2 = client.put(
            "/api/office/config",
            json={
                "enabled": True,
                "server_url": "http://127.0.0.1:8082/",
                "callback_base_url": "http://host.docker.internal:8765/",
                "jwt_secret": "custom-secret-123",
            },
        )
        assert r2.status_code == 200
        assert r2.json()["available"] is True
        assert r2.json()["mode"] == "onlyoffice"
        assert r2.json()["server_url"] == "http://127.0.0.1:8082"


def test_editor_config_download_and_save_callback_roundtrip(tmp_path: Path) -> None:
    client, mounted = _make_client(tmp_path)
    # Opt-in enable ONLYOFFICE for this test
    with patch("local_notion.api.routes_onlyoffice._check_onlyoffice_health", return_value=True):
        client.put("/api/office/config", json={"enabled": True})
    mounts = client.get("/api/mounts").json()["items"]
    mount_id = mounts[0]["id"]

    # 1. Editor config for .docx and double-extension .docx.doc
    r_cfg = client.get(f"/api/office/editor-config?mount_id={mount_id}&rel_path=Report.docx&theme=dark")
    assert r_cfg.status_code == 200
    payload = r_cfg.json()
    assert payload["config"]["documentType"] == "word"
    assert payload["config"]["document"]["fileType"] == "docx"
    assert payload["config"]["editorConfig"]["mode"] == "edit"
    assert payload["config"]["editorConfig"]["customization"]["uiTheme"] == "theme-dark"
    assert payload["config"]["token"].count(".") == 2  # valid HS256 JWT format

    r_doc2 = client.get(f"/api/office/editor-config?mount_id={mount_id}&rel_path=LegacyName.docx.doc")
    assert r_doc2.status_code == 200
    assert r_doc2.json()["config"]["document"]["fileType"] == "docx"

    # 2. Download endpoint with signed token works; tampered token fails
    dl_url = payload["config"]["document"]["url"]
    dl_path = dl_url.split("http://host.docker.internal:8765", 1)[1]
    r_dl = client.get(dl_path)
    assert r_dl.status_code == 200
    assert len(r_dl.content) > 100

    r_bad = client.get(dl_path + "tampered")
    assert r_bad.status_code == 422 or r_bad.status_code == 400

    # 3. Callback status=2 downloads new bytes, creates backup, and saves atomically
    updated_doc = DocxDocument()
    updated_doc.add_paragraph("Edited via ONLYOFFICE")
    buf = io.BytesIO()
    updated_doc.save(buf)
    new_bytes = buf.getvalue()

    class _FakeResp:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self) -> bytes:
            return new_bytes

    cb_url = payload["config"]["editorConfig"]["callbackUrl"]
    cb_path = cb_url.split("http://host.docker.internal:8765", 1)[1]
    with patch("urllib.request.urlopen", return_value=_FakeResp()):
        r_cb = client.post(cb_path, json={"status": 2, "url": "http://127.0.0.1:8082/cache/files/edited.docx"})
        assert r_cb.status_code == 200
        assert r_cb.json()["error"] == 0

    # Verify original file was updated on disk
    reloaded = DocxDocument(str(mounted / "Report.docx"))
    assert reloaded.paragraphs[0].text == "Edited via ONLYOFFICE"
    # Verify pre-write backup exists
    backups = list((tmp_path / "vault" / ".local-notion" / "office_backups").glob("*_Report.docx"))
    assert len(backups) == 1
