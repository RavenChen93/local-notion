"""Tier 1 E2E tests for F6: Mounted Local Folders, Path Jail & 7 Extractors."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from .conftest import E2EServer
from .helpers import (
    create_sample_docx,
    create_sample_pdf,
    create_sample_pptx,
    create_sample_xlsx,
)


@pytest.mark.tier1
def test_mount_read_write_folder_lists_and_reads_files(
    api_client: httpx.Client, seeded_mount_dir: Path
) -> None:
    mount_resp = api_client.post(
        "/api/mounts",
        json={
            "label": "Sample Project Docs",
            "absolute_path": str(seeded_mount_dir),
            "access_mode": "read_write",
            "watch_enabled": True,
            "include_in_graphify": True,
        },
    )
    assert mount_resp.status_code == 201
    mount = mount_resp.json()
    mount_id = mount["id"]
    assert mount["label"] == "Sample Project Docs"
    assert mount["access_mode"] == "read_write"

    list_resp = api_client.get("/api/mounts")
    assert list_resp.status_code == 200
    assert any(m["id"] == mount_id for m in list_resp.json()["items"])

    files_resp = api_client.get(f"/api/mounts/{mount_id}/files")
    assert files_resp.status_code == 200
    names = {entry["name"] for entry in files_resp.json()["entries"]}
    assert {"budget.csv", "notes.md", "readme.txt"}.issubset(names)

    file_resp = api_client.get(
        f"/api/mounts/{mount_id}/file",
        params={"rel_path": "notes.md"},
    )
    assert file_resp.status_code == 200
    file_data = file_resp.json()
    assert file_data["editable"] is True
    assert "Mounted Project Notes" in file_data["content_text"]


@pytest.mark.tier1
def test_mounted_files_indexed_in_fts5_search(
    api_client: httpx.Client, seeded_mount_dir: Path
) -> None:
    mount_resp = api_client.post(
        "/api/mounts",
        json={
            "label": "Searchable Mount",
            "absolute_path": str(seeded_mount_dir),
            "access_mode": "read_only",
        },
    )
    assert mount_resp.status_code == 201

    search_resp = api_client.get(
        "/api/search",
        params={"q": "Microphone", "type": "mounted_file"},
    )
    assert search_resp.status_code == 200
    results = search_resp.json()["results"]
    assert len(results) >= 1
    assert all(r["doc_type"] == "mounted_file" for r in results)
    assert any("budget.csv" in r["source_path"] or "budget.csv" in r["title"] for r in results)


@pytest.mark.tier1
def test_seven_document_extractors_in_mounted_folder(
    api_client: httpx.Client, seeded_mount_dir: Path
) -> None:
    create_sample_pdf(seeded_mount_dir / "spec.pdf", "PdfExtractorToken91")
    create_sample_docx(
        seeded_mount_dir / "proposal.docx",
        ["DocxParagraphToken92"],
        table_rows=[["Key", "DocxTableToken93"]],
    )
    create_sample_xlsx(
        seeded_mount_dir / "metrics.xlsx",
        "Metrics",
        [["Metric", "Value"], ["XlsxToken94", 42]],
    )
    create_sample_pptx(
        seeded_mount_dir / "deck.pptx",
        "PptxTitleToken95",
        "PptxBodyToken96",
        notes="PptxNotesToken97",
    )

    mount_resp = api_client.post(
        "/api/mounts",
        json={
            "label": "All 7 Extractors Mount",
            "absolute_path": str(seeded_mount_dir),
            "access_mode": "read_only",
        },
    )
    assert mount_resp.status_code == 201
    mount_id = mount_resp.json()["id"]

    expected_extracts = {
        "notes.md": "Mounted Project Notes",
        "readme.txt": "Local Notion+ Mounted Folder Sample",
        "budget.csv": "Microphone USB Interface",
        "spec.pdf": "PdfExtractorToken91",
        "proposal.docx": "DocxParagraphToken92",
        "metrics.xlsx": "XlsxToken94",
        "deck.pptx": "PptxTitleToken95",
    }
    for rel_path, expected_token in expected_extracts.items():
        resp = api_client.get(
            f"/api/mounts/{mount_id}/file",
            params={"rel_path": rel_path},
        )
        assert resp.status_code == 200, f"Extractor failed for {rel_path}: {resp.text}"
        content = resp.json()["content_text"]
        assert expected_token in content, f"{expected_token!r} missing from {rel_path}: {content}"


@pytest.mark.tier1
def test_read_write_mount_put_and_soft_delete_to_trash(
    api_client: httpx.Client, live_server: E2EServer, seeded_mount_dir: Path
) -> None:
    assert live_server.vault_dir is not None
    mount_id = api_client.post(
        "/api/mounts",
        json={
            "label": "Writable Mount",
            "absolute_path": str(seeded_mount_dir),
            "access_mode": "read_write",
        },
    ).json()["id"]

    put_resp = api_client.put(
        f"/api/mounts/{mount_id}/file",
        json={
            "relative_path": "notes.md",
            "content_text": "# Updated Mounted Notes\n\nSaved via API.\n",
        },
    )
    assert put_resp.status_code == 200
    put_data = put_resp.json()
    assert put_data["saved"] is True
    assert put_data["sha256"]
    assert "Updated Mounted Notes" in (seeded_mount_dir / "notes.md").read_text(encoding="utf-8")

    del_resp = api_client.delete(
        f"/api/mounts/{mount_id}/file",
        params={"rel_path": "readme.txt"},
    )
    assert del_resp.status_code == 200
    del_data = del_resp.json()
    assert del_data["trashed"] is True
    trash_id = del_data["trash_id"]
    assert not (seeded_mount_dir / "readme.txt").exists()
    assert (live_server.vault_dir / ".trash" / trash_id / "manifest.json").is_file()


@pytest.mark.tier1
def test_detach_mount_preserves_files_on_disk(
    api_client: httpx.Client, seeded_mount_dir: Path
) -> None:
    mount_id = api_client.post(
        "/api/mounts",
        json={
            "label": "Temporary Mount",
            "absolute_path": str(seeded_mount_dir),
            "access_mode": "read_write",
        },
    ).json()["id"]

    patch_resp = api_client.patch(
        f"/api/mounts/{mount_id}",
        json={"label": "Renamed Mount", "watch_enabled": False},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["label"] == "Renamed Mount"

    detach_resp = api_client.delete(f"/api/mounts/{mount_id}")
    assert detach_resp.status_code == 200
    assert detach_resp.json()["detached"] is True

    # Detaching must never delete user files on disk
    assert (seeded_mount_dir / "budget.csv").is_file()
    assert (seeded_mount_dir / "notes.md").is_file()
    assert (seeded_mount_dir / "readme.txt").is_file()
