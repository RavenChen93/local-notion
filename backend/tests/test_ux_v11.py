"""v1.1.0 UX Redesign backend tests: Mounted folder structured Office/MD inline read-write, snapshots, raw stream & security."""

from __future__ import annotations

from pathlib import Path

from docx import Document as DocxDocument
from fastapi.testclient import TestClient
from openpyxl import Workbook
from pptx import Presentation
from pptx.util import Inches

from local_notion.api.app import create_app
from local_notion.config import AppSettings


def _client(tmp_path: Path) -> TestClient:
    cfg = AppSettings(vault_path=tmp_path / "vault", mock_ai=True)
    return TestClient(create_app(cfg))


def _seed_work_folder(folder: Path) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "notes.md").write_text("# Project Notes\n\nInitial paragraph.\n", encoding="utf-8")
    (folder / "budget.csv").write_text("Item,Cost\nServer,1200\nDomain,400\n", encoding="utf-8")

    # 2-sheet Excel workbook
    wb = Workbook()
    ws1 = wb.active
    ws1.title = "Summary"
    ws1.append(["Task", "Hours"])
    ws1.append(["Design", 8])
    ws2 = wb.create_sheet("Rates")
    ws2.append(["Role", "Rate"])
    ws2.append(["Dev", 1500])
    wb.save(folder / "tracker.xlsx")

    # Word doc with heading + paragraph + table
    doc = DocxDocument()
    doc.add_heading("Spec Draft", level=1)
    doc.add_paragraph("Original body line.")
    tbl = doc.add_table(rows=2, cols=2)
    tbl.cell(0, 0).text = "Key"
    tbl.cell(0, 1).text = "Val"
    tbl.cell(1, 0).text = "Owner"
    tbl.cell(1, 1).text = "Alice"
    doc.save(folder / "spec.docx")

    # PowerPoint deck with 2 slides
    prs = Presentation()
    s1 = prs.slides.add_slide(prs.slide_layouts[1])
    s1.shapes.title.text = "Slide One Title"
    s1.placeholders[1].text = "Slide one bullet"
    s2 = prs.slides.add_slide(prs.slide_layouts[1])
    s2.shapes.title.text = "Slide Two Title"
    s2.placeholders[1].text = "Slide two content"
    prs.save(folder / "deck.pptx")

    # Minimal valid PDF bytes
    (folder / "brief.pdf").write_bytes(b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n")


def test_mounted_structured_xlsx_pptx_docx_md_roundtrip(tmp_path: Path) -> None:
    c = _client(tmp_path)
    work_dir = tmp_path / "work_docs"
    _seed_work_folder(work_dir)

    mnt = c.post(
        "/api/mounts",
        json={"label": "Work Docs", "absolute_path": str(work_dir), "access_mode": "read_write"},
    ).json()
    mid = mnt["id"]

    # 1. Markdown roundtrip
    md_get = c.get(f"/api/mounts/{mid}/structured", params={"rel_path": "notes.md"}).json()
    assert md_get["kind"] == "markdown"
    assert "Initial paragraph." in md_get["data"]["content"]
    md_put = c.put(
        f"/api/mounts/{mid}/structured",
        json={"rel_path": "notes.md", "data": {"content": "# Project Notes\n\nEdited inline!\n"}},
    )
    assert md_put.status_code == 200
    assert md_put.json()["saved"] is True
    assert "Edited inline!" in (work_dir / "notes.md").read_text(encoding="utf-8")

    # 2. Excel (.xlsx) preserves 2 sheets on edit
    xl_get = c.get(f"/api/mounts/{mid}/structured", params={"rel_path": "tracker.xlsx"}).json()
    assert xl_get["kind"] == "xlsx"
    sheets = xl_get["data"]["sheets"]
    assert [s["name"] for s in sheets] == ["Summary", "Rates"]
    sheets[0]["rows"][1][1] = "12"
    xl_put = c.put(
        f"/api/mounts/{mid}/structured",
        json={"rel_path": "tracker.xlsx", "data": {"sheets": sheets}},
    )
    assert xl_put.status_code == 200
    xl_re = c.get(f"/api/mounts/{mid}/structured", params={"rel_path": "tracker.xlsx"}).json()
    assert [s["name"] for s in xl_re["data"]["sheets"]] == ["Summary", "Rates"]
    assert str(xl_re["data"]["sheets"][0]["rows"][1][1]) == "12"

    # 3. PowerPoint (.pptx) preserves slide count & edits text in-place
    ppt_get = c.get(f"/api/mounts/{mid}/structured", params={"rel_path": "deck.pptx"}).json()
    assert ppt_get["kind"] == "pptx"
    slides = ppt_get["data"]["slides"]
    assert len(slides) == 2
    slides[0]["shapes"][0]["text"] = "Updated Slide One"
    ppt_put = c.put(
        f"/api/mounts/{mid}/structured",
        json={"rel_path": "deck.pptx", "data": {"slides": slides}},
    )
    assert ppt_put.status_code == 200
    ppt_re = c.get(f"/api/mounts/{mid}/structured", params={"rel_path": "deck.pptx"}).json()
    assert len(ppt_re["data"]["slides"]) == 2
    assert ppt_re["data"]["slides"][0]["shapes"][0]["text"] == "Updated Slide One"

    # 4. Word (.docx) edits paragraphs & tables cleanly
    doc_get = c.get(f"/api/mounts/{mid}/structured", params={"rel_path": "spec.docx"}).json()
    assert doc_get["kind"] == "docx"
    blocks = doc_get["data"]["blocks"]
    assert any(b.get("text") == "Original body line." for b in blocks)
    for b in blocks:
        if b.get("text") == "Original body line.":
            b["text"] = "Updated Word paragraph."
    doc_put = c.put(
        f"/api/mounts/{mid}/structured",
        json={"rel_path": "spec.docx", "data": {"blocks": blocks}},
    )
    assert doc_put.status_code == 200
    doc_re = c.get(f"/api/mounts/{mid}/structured", params={"rel_path": "spec.docx"}).json()
    assert any(b.get("text") == "Updated Word paragraph." for b in doc_re["data"]["blocks"])


def test_mounted_readonly_and_path_traversal_blocked(tmp_path: Path) -> None:
    c = _client(tmp_path)
    work_dir = tmp_path / "ro_docs"
    _seed_work_folder(work_dir)
    (tmp_path / "secret.txt").write_text("TOP SECRET", encoding="utf-8")

    mnt = c.post(
        "/api/mounts",
        json={"label": "RO Docs", "absolute_path": str(work_dir), "access_mode": "read_only"},
    ).json()
    mid = mnt["id"]

    # Path traversal blocked on both /structured and /raw
    assert c.get(f"/api/mounts/{mid}/structured", params={"rel_path": "../secret.txt"}).status_code == 403
    assert c.get(f"/api/mounts/{mid}/raw", params={"rel_path": "../secret.txt"}).status_code == 403

    # Write blocked on read_only mount
    put_res = c.put(
        f"/api/mounts/{mid}/structured",
        json={"rel_path": "notes.md", "data": {"content": "Should fail"}},
    )
    assert put_res.status_code == 403
    assert "Initial paragraph." in (work_dir / "notes.md").read_text(encoding="utf-8")


def test_mounted_raw_stream_pdf(tmp_path: Path) -> None:
    c = _client(tmp_path)
    work_dir = tmp_path / "pdf_docs"
    _seed_work_folder(work_dir)

    mnt = c.post(
        "/api/mounts",
        json={"label": "PDF Docs", "absolute_path": str(work_dir), "access_mode": "read_only"},
    ).json()
    mid = mnt["id"]

    res = c.get(f"/api/mounts/{mid}/raw", params={"rel_path": "brief.pdf"})
    assert res.status_code == 200
    assert "application/pdf" in res.headers.get("content-type", "")
    assert res.content.startswith(b"%PDF-")
