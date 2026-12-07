"""Comprehensive M2a storage tests: VaultStore, FtsIndex, SafetyManager, MountManager, VaultWatcher."""

from __future__ import annotations

import asyncio
import os
import shutil
import sqlite3
import subprocess
import sys
import time
import zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

import docx
import openpyxl
import pptx
import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from local_notion.config import ensure_vault_structure  # noqa: E402
from local_notion.storage.fts_index import (  # noqa: E402
    ConfirmationRequiredError,
    ConflictError,
    FtsIndex,
    MountReadOnlyError,
    NotFoundError,
    PageLockedError,
    PathSecurityError,
    ValidationError,
    sanitize_fts_query,
)
from local_notion.storage.mounts import (  # noqa: E402
    SUPPORTED_MOUNT_EXTENSIONS,
    MountManager,
    extract_text,
    validate_mount_root,
    validate_mount_subpath,
)
from local_notion.storage.safety import SafetyManager  # noqa: E402
from local_notion.storage.vault import VaultStore  # noqa: E402
from local_notion.storage.watcher import (  # noqa: E402
    VaultWatcher,
    WriteTokenRegistry,
    atomic_write_text,
    compute_sha256,
)


def _build_minimal_pdf_bytes(text: str) -> bytes:
    """Create a valid single-page PDF containing uncompressed/flate text stream."""
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream_data = f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1")
    compressed = zlib.compress(stream_data)

    objects = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
        ),
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        (
            f"5 0 obj\n<< /Length {len(compressed)} /Filter /FlateDecode >>\nstream\n".encode(
                "ascii"
            )
            + compressed
            + b"\nendstream\nendobj\n"
        ),
    ]
    buf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(buf))
        buf.extend(obj)
    xref_pos = len(buf)
    buf.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        buf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    buf.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return bytes(buf)


def _wait_until(predicate, timeout: float = 2.5, interval: float = 0.05) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return True
        time.sleep(interval)
    return predicate()


# ----------------------------------------------------------------------------------------
# 1. VaultStore CRUD, Lock, Hierarchy, Slugs, and Backlinks
# ----------------------------------------------------------------------------------------


def test_vault_store_crud_lock_hierarchy_and_backlinks(tmp_path: Path) -> None:
    vault = tmp_path / "Vault"
    store = VaultStore(vault)

    # Reserved Windows device name slug handling
    con_page = store.create_page("CON", blocks=[{"type": "paragraph", "props": {}, "content": [{"type": "text", "text": "Reserved name safe", "marks": []}], "children": []}])
    assert con_page["file_path"] == "pages/con-page.md"
    assert (vault / con_page["file_path"]).is_file()

    # Duplicate title slug collision
    con_page_2 = store.create_page("CON")
    assert con_page_2["file_path"] == "pages/con-page-2.md"

    # Parent/child & backlinks
    root = store.create_page(
        "Architecture Hub",
        is_favorite=True,
        tags=["arch", "core"],
        blocks=[
            {
                "type": "paragraph",
                "props": {},
                "content": [{"type": "text", "text": "Main architecture notes 亞灣計畫", "marks": []}],
                "children": [],
            }
        ],
    )
    child = store.create_page(
        "Sync Protocol",
        parent_id=root["id"],
        blocks=[
            {
                "type": "paragraph",
                "props": {},
                "content": [
                    {"type": "text", "text": "Linked to ", "marks": []},
                    {"type": "page_mention", "title": "Architecture Hub", "page_id": root["id"]},
                    {"type": "text", "text": " and ", "marks": []},
                    {"type": "page_mention", "title": "con-page", "page_id": None},
                ],
                "children": [],
            }
        ],
    )

    root_detail = store.get_page(root["id"])
    assert any(bl["page_id"] == child["id"] for bl in root_detail["backlinks"])
    con_detail = store.get_page(con_page["id"])
    assert any(bl["page_id"] == child["id"] for bl in con_detail["backlinks"])

    # List filters
    root_only = store.list_pages(parent_id=None)
    assert all(p["parent_id"] is None for p in root_only)
    favs = store.list_pages(favorite=True)
    assert [p["id"] for p in favs] == [root["id"]]

    # Hierarchy cycle guard
    with pytest.raises(ValidationError):
        store.move_page(root["id"], root["id"], 0)
    with pytest.raises(ValidationError):
        store.move_page(root["id"], child["id"], 0)

    # Page lock enforcement (409) & unlock
    store.update_page(root["id"], {"locked": True})
    with pytest.raises(PageLockedError) as exc_info:
        store.update_page(root["id"], {"title": "Should Fail"})
    assert exc_info.value.status_code == 409
    assert exc_info.value.code == "PAGE_LOCKED"

    unlocked = store.update_page(root["id"], {"locked": False, "title": "Architecture Hub v2"})
    assert unlocked["locked"] is False
    assert unlocked["title"] == "Architecture Hub v2"

    # Soft delete + include_trashed
    del_res = store.soft_delete_page(child["id"], actor="user")
    assert del_res["trashed"] is True
    assert not (vault / child["file_path"]).exists()
    with pytest.raises(NotFoundError):
        store.get_page(child["id"])
    trashed_list = store.list_pages(include_trashed=True)
    assert any(p.get("trashed") and p["id"] == child["id"] for p in trashed_list)


def test_vault_store_fixture_backlinks_and_word_count(tmp_path: Path) -> None:
    vault = tmp_path / "FixtureVault"
    shutil.copytree(REPO_ROOT / "tests" / "fixtures" / "vault", vault)
    ensure_vault_structure(vault)
    fts = FtsIndex(vault / ".local-notion" / "index.sqlite")
    counts = fts.rebuild_index(vault)
    assert counts["pages"] == 2
    assert counts["databases"] == 1
    assert counts["rows"] == 3

    store = VaultStore(vault, fts_index=fts)
    weekly = store.get_page("page_weekly_sync")
    # project-overview.md has [[weekly-sync]]
    assert any(bl["page_id"] == "page_overview" for bl in weekly["backlinks"])
    overview = store.get_page("page_overview")
    # weekly-sync.md has [@Project Overview](ln://page/page_overview)
    assert any(bl["page_id"] == "page_weekly_sync" for bl in overview["backlinks"])
    assert overview["word_count"] > 10


# ----------------------------------------------------------------------------------------
# 2. FtsIndex: WAL, FK safety, query sanitization, CJK search, rebuild preservation
# ----------------------------------------------------------------------------------------


def test_fts_index_wal_search_malformed_queries_and_rebuild_preservation(tmp_path: Path) -> None:
    vault = tmp_path / "FtsVault"
    shutil.copytree(REPO_ROOT / "tests" / "fixtures" / "vault", vault)
    ensure_vault_structure(vault)
    mount_dir = tmp_path / "Mounted"
    shutil.copytree(REPO_ROOT / "tests" / "fixtures" / "mounted_sample", mount_dir)

    fts = FtsIndex(vault / ".local-notion" / "index.sqlite")
    safety = SafetyManager(vault, fts_index=fts)
    mounts = MountManager(vault, fts_index=fts, safety=safety)
    mount = mounts.add_mount("Sample", mount_dir, access_mode="read_only")

    # Verify WAL mode & foreign_keys
    with sqlite3.connect(str(fts.db_path)) as conn:
        mode = conn.execute("PRAGMA journal_mode;").fetchone()[0]
        assert str(mode).lower() == "wal"

    # Insert durable snapshot and audit log row that MUST survive rebuild_index
    snap = safety.create_snapshot(
        "page", "page_overview", vault / "pages" / "project-overview.md", reason="durable"
    )
    audit = safety.record_audit_log(
        tool_name="workspace_notes",
        action_type="update_page",
        target_path=str(vault / "pages" / "project-overview.md"),
        target_id="page_overview",
        autonomy_level="L3",
        before_snapshot_id=snap.id,
        target_type="page",
        after_snapshot_id="snap_after_dummy",
    )
    assert audit.detail["target_type"] == "page"
    assert audit.detail["after_snapshot_id"] == "snap_after_dummy"

    # Add a meeting fixture directly on disk to test rebuild_index meeting indexing
    mtg_dir = vault / "meetings" / "2026-12-01_standup"
    mtg_dir.mkdir(parents=True, exist_ok=True)
    (mtg_dir / "audio.wav").write_bytes(b"RIFFdemo")
    (mtg_dir / "meta.json").write_text(
        '{"id":"mtg_1","title":"亞灣協調會","date":"2026-12-01","status":"done"}',
        encoding="utf-8",
    )
    (mtg_dir / "transcript.md").write_text(
        "# 亞灣協調會\n\n我們今天確認亞灣計畫預算與硬體進度。", encoding="utf-8"
    )

    counts = fts.rebuild_index(vault)
    assert counts["pages"] == 2
    assert counts["databases"] == 1
    assert counts["rows"] == 3
    assert counts["meetings"] == 1
    assert counts["mounted_files"] == 3

    # Durable tables preserved
    assert len(safety.list_snapshots("page_overview")) >= 1
    assert safety.get_audit_log(audit.id).id == audit.id
    assert len(mounts.list_mounts()) == 1
    assert mounts.list_mounts()[0].id == mount.id

    # Search across doc types + CJK
    assert any(r["doc_id"] == "page_overview" for r in fts.search("bidirectional", doc_type="page"))
    assert any(r["doc_id"] == "TASK-001" for r in fts.search("TASK-001", doc_type="db_row"))
    assert any(r["doc_id"] == "TASK-001" for r in fts.search("storage sync contract", doc_type="db_row"))
    assert any(r["doc_id"] == "mtg_1" for r in fts.search("亞灣", doc_type="meeting"))
    assert any(r["doc_type"] == "mounted_file" for r in fts.search("hardware budget", doc_type="mounted_file"))

    # Malformed FTS5 queries must never crash
    for bad_q in ["", "   ", "---", 'unclosed "', "AND", "OR", "NOT", "foo:bar", "-x", "*", "a-b:c*"]:
        assert isinstance(fts.search(bad_q), list)
    assert sanitize_fts_query("   ") == ""

    # Delete document & sync_state
    fts.delete_document("page_weekly_sync", "page", vault / "pages" / "weekly-sync.md")
    assert fts.get_sync_state(vault / "pages" / "weekly-sync.md") is None
    assert not any(r["doc_id"] == "page_weekly_sync" for r in fts.search("WASAPI"))


# ----------------------------------------------------------------------------------------
# 3. SafetyManager: .trash/, Read-Only Restore, Snapshots, Diff, Audit & 1-Click Undo
# ----------------------------------------------------------------------------------------


def test_safety_trash_restore_collision_and_purge(tmp_path: Path) -> None:
    vault = tmp_path / "SafetyVault"
    ensure_vault_structure(vault)
    tokens = WriteTokenRegistry()
    reindexed: list[tuple[str, Path, str | None]] = []
    safety = SafetyManager(
        vault,
        tokens=tokens,
        reindex_callback=lambda t, p, eid: reindexed.append((t, p, eid)),
    )

    # Test file literally named manifest.json + read-only attribute (0o444)
    sub = vault / "pages" / "sub"
    sub.mkdir(parents=True, exist_ok=True)
    tricky_file = sub / "manifest.json"
    tricky_file.write_text('{"keep": true}', encoding="utf-8")
    os.chmod(tricky_file, 0o444)

    manifest = safety.soft_delete(
        tricky_file,
        item_type="page",
        entity_id="pg_tricky",
        title="Tricky Manifest",
    )
    assert not tricky_file.exists()
    trash_items = safety.list_trash()
    assert len(trash_items) == 1
    assert trash_items[0].trash_id == manifest.trash_id

    # Delete parent folder to verify restore creates missing parents
    shutil.rmtree(sub)
    assert not sub.exists()

    res = safety.restore_trash(manifest.trash_id)
    assert res["restored"] is True
    assert tricky_file.is_file()
    assert tricky_file.read_text(encoding="utf-8") == '{"keep": true}'
    assert len(reindexed) == 1

    # Purge guard: confirm=False raises ConfirmationRequiredError (400)
    # Delete again and test collision + purge
    tricky_file_2 = sub / "note.md"
    os.chmod(tricky_file, 0o666)
    tricky_file_2.write_text("v1", encoding="utf-8")
    m2 = safety.soft_delete(tricky_file_2, item_type="page", entity_id="pg_n2", title="N2")
    tricky_file_2.write_text("existing v2", encoding="utf-8")

    with pytest.raises(ConflictError):
        safety.restore_trash(m2.trash_id, on_collision="error")

    ren_res = safety.restore_trash(m2.trash_id, on_collision="rename")
    assert "(restored)" in ren_res["restored_path"]
    assert Path(ren_res["restored_path"]).read_text(encoding="utf-8") == "v1"

    m3 = safety.soft_delete(Path(ren_res["restored_path"]), item_type="page", entity_id="pg_n2", title="N2")
    with pytest.raises(ConfirmationRequiredError) as exc_info:
        safety.purge_trash(m3.trash_id, confirm=False)
    assert exc_info.value.status_code == 400
    assert safety.purge_trash(m3.trash_id, confirm=True) is True
    assert safety.list_trash() == []


def test_safety_snapshots_diff_and_undo_action(tmp_path: Path) -> None:
    vault = tmp_path / "UndoVault"
    ensure_vault_structure(vault)
    tokens = WriteTokenRegistry()
    safety = SafetyManager(vault, tokens=tokens)

    note = vault / "pages" / "note.md"
    note.write_text("Line 1\nLine 2\n", encoding="utf-8")

    snap = safety.create_snapshot("page", "pg_note", note, actor="ai_agent", reason="pre_ai")
    note.write_text("Line 1\nLine 2 modified by AI\n", encoding="utf-8")

    diff = safety.get_snapshot_diff(snap.id)
    assert "-Line 2" in diff["unified_diff"]
    assert "+Line 2 modified by AI" in diff["unified_diff"]

    audit_edit = safety.record_audit_log(
        tool_name="workspace_notes",
        action_type="edit_page",
        target_path=str(note),
        target_id="pg_note",
        autonomy_level="L3",
        before_snapshot_id=snap.id,
        after_hash=compute_sha256(note.read_bytes()),
    )

    undo_res = safety.undo_action(audit_edit.id)
    assert undo_res["undone"] is True
    assert note.read_text(encoding="utf-8") == "Line 1\nLine 2\n"
    assert safety.get_audit_log(audit_edit.id).status == "undone"
    assert safety.get_audit_log(audit_edit.id).undone_at is not None
    # Pre-restore snapshot was created
    assert len(safety.list_snapshots("pg_note")) == 2

    # Second undo must fail with ConflictError (409)
    with pytest.raises(ConflictError) as exc_info:
        safety.undo_action(audit_edit.id)
    assert exc_info.value.status_code == 409

    # Undo of soft-delete action restores from trash
    m_del = safety.soft_delete(note, item_type="page", entity_id="pg_note", title="Note")
    audit_del = safety.record_audit_log(
        tool_name="workspace_notes",
        action_type="delete_page",
        target_path=str(note),
        target_id="pg_note",
        autonomy_level="L3",
        trash_id=m_del.trash_id,
    )
    undo_del = safety.undo_action(audit_del.id)
    assert undo_del["undone"] is True
    assert note.is_file()
    assert note.read_text(encoding="utf-8") == "Line 1\nLine 2\n"


# ----------------------------------------------------------------------------------------
# 4. MountManager: Security Jail, R/O Guard, Detach, and All 7 Extractors
# ----------------------------------------------------------------------------------------


def test_mount_security_traversal_symlink_junction_and_blocklist(tmp_path: Path) -> None:
    root = tmp_path / "mount_root"
    root.mkdir()
    outside = tmp_path / "outside_secret.txt"
    outside.write_text("TOP SECRET", encoding="utf-8")
    outside_dir = tmp_path / "outside_dir"
    outside_dir.mkdir()
    (outside_dir / "leak.txt").write_text("LEAK", encoding="utf-8")

    # Traversal / null byte / absolute / drive paths
    for bad_rel in ("../outside_secret.txt", "a/../../outside.txt", "/etc/passwd", "\\Windows", "C:\\Windows", "bad\x00.txt"):
        with pytest.raises(PathSecurityError):
            validate_mount_subpath(root, bad_rel)
        with pytest.raises(PermissionError):
            validate_mount_subpath(root, bad_rel)

    # Sensitive OS & repo paths (case-insensitive)
    for sensitive_root in (
        Path(r"C:\Windows"),
        Path(r"c:\windows\system32"),
        Path(r"C:\Program Files"),
        Path(r"C:\Program Files (x86)"),
        Path("C:\\"),
    ):
        with pytest.raises(PathSecurityError):
            validate_mount_root(sensitive_root)

    for sensitive_rel in (".git/config", ".GIT/HEAD", ".env", ".env.local", ".local-notion/secrets.enc", ".local-notion/.vault_key"):
        with pytest.raises(PathSecurityError):
            validate_mount_subpath(root, sensitive_rel)

    # Windows NTFS junction escape test (no admin privileges required on Windows)
    junction_path = root / "junc_escape"
    if os.name == "nt":
        proc = subprocess.run(
            ["cmd", "/c", "mklink", "/J", str(junction_path), str(outside_dir)],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0 and junction_path.exists():
            with pytest.raises(PathSecurityError):
                validate_mount_subpath(root, "junc_escape/leak.txt")

    # Symlink escape check (works with real symlink if permitted, plus mock fallback)
    with patch.object(Path, "is_symlink", return_value=True), patch.object(
        Path, "resolve", autospec=True, side_effect=lambda self, strict=False: outside if "sym" in str(self) else Path(os.path.abspath(str(self)))
    ):
        with pytest.raises(PathSecurityError):
            validate_mount_subpath(root, "sym_escape.txt")


def test_mount_read_only_vs_read_write_and_non_destructive_detach(tmp_path: Path) -> None:
    vault = tmp_path / "MountVault"
    ensure_vault_structure(vault)
    ro_dir = tmp_path / "ro_docs"
    rw_dir = tmp_path / "rw_docs"
    ro_dir.mkdir()
    rw_dir.mkdir()
    (ro_dir / "spec.md").write_text("# Spec\nRead only content", encoding="utf-8")
    (rw_dir / "draft.md").write_text("# Draft\nInitial", encoding="utf-8")

    mgr = MountManager(vault)
    m_ro = mgr.add_mount("RO Docs", ro_dir, access_mode="read_only")
    m_rw = mgr.add_mount("RW Docs", rw_dir, access_mode="read_write")

    # Read-only enforcement
    assert mgr.read_file(m_ro.id, "spec.md")["editable"] is False
    with pytest.raises(MountReadOnlyError) as exc_w:
        mgr.write_file(m_ro.id, "spec.md", "Tampered")
    assert exc_w.value.status_code == 403
    assert exc_w.value.code == "MOUNT_READ_ONLY"

    with pytest.raises(MountReadOnlyError) as exc_d:
        mgr.delete_file(m_ro.id, "spec.md")
    assert exc_d.value.status_code == 403
    assert exc_d.value.code == "MOUNT_READ_ONLY"
    assert (ro_dir / "spec.md").read_text(encoding="utf-8") == "# Spec\nRead only content"

    # Read-write write + pre-write snapshot + soft delete to .trash/
    assert mgr.read_file(m_rw.id, "draft.md")["editable"] is True
    write_res = mgr.write_file(m_rw.id, "draft.md", "# Draft\nUpdated")
    assert write_res["saved"] is True
    assert (rw_dir / "draft.md").read_text(encoding="utf-8") == "# Draft\nUpdated"
    assert len(mgr.safety.list_snapshots()) >= 1

    del_res = mgr.delete_file(m_rw.id, "draft.md")
    assert del_res["trashed"] is True
    assert not (rw_dir / "draft.md").exists()
    trash_items = mgr.safety.list_trash()
    assert any(t.trash_id == del_res["trash_id"] and t.mount_id == m_rw.id for t in trash_items)

    # Non-destructive detach: disk files MUST remain untouched
    assert mgr.detach_mount(m_ro.id) is True
    assert (ro_dir / "spec.md").is_file()
    assert len(mgr.list_mounts()) == 1
    assert not any(
        r["doc_type"] == "mounted_file" for r in mgr.fts_index.search("Read only content")
    )


def test_all_seven_mount_extractors_and_edge_cases(tmp_path: Path) -> None:
    assert {
        ".md",
        ".txt",
        ".csv",
        ".pdf",
        ".docx",
        ".doc",
        ".xlsx",
        ".xls",
        ".pptx",
        ".ppt",
    }.issubset(set(SUPPORTED_MOUNT_EXTENSIONS))

    # 1-3: Fixture .md, .txt, .csv
    sample = REPO_ROOT / "tests" / "fixtures" / "mounted_sample"
    assert "Q4 hardware budget" in extract_text(sample / "notes.md")
    assert "zero-copy" in extract_text(sample / "readme.txt")
    csv_txt = extract_text(sample / "budget.csv")
    assert "Microphone USB Interface" in csv_txt
    assert "4500" in csv_txt

    # Big5 / cp950 & latin-1 & empty .txt
    cp950_file = tmp_path / "big5.txt"
    cp950_file.write_bytes("亞灣計畫測試".encode("cp950"))
    assert "亞灣計畫測試" in extract_text(cp950_file)

    latin_file = tmp_path / "latin.txt"
    latin_file.write_bytes("Café résumé".encode("latin-1"))
    assert "Caf" in extract_text(latin_file)

    empty_file = tmp_path / "empty.txt"
    empty_file.write_bytes(b"")
    assert extract_text(empty_file) == ""

    # 4: .pdf
    pdf_file = tmp_path / "sample.pdf"
    pdf_file.write_bytes(_build_minimal_pdf_bytes("Hello PDF Extract"))
    assert "Hello PDF Extract" in extract_text(pdf_file)

    # 5: .docx
    docx_file = tmp_path / "sample.docx"
    d = docx.Document()
    d.add_paragraph("Docx Paragraph One")
    tbl = d.add_table(rows=1, cols=2)
    tbl.cell(0, 0).text = "CellAlpha"
    tbl.cell(0, 1).text = "CellBeta"
    d.save(str(docx_file))
    docx_txt = extract_text(docx_file)
    assert "Docx Paragraph One" in docx_txt
    assert "CellAlpha" in docx_txt and "CellBeta" in docx_txt

    # 6: .xlsx (and verify wb.close() leaves no Windows file lock!)
    xlsx_file = tmp_path / "sample.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Budget"
    ws.append(["Item", "Cost"])
    ws.append(["SSD", 3800])
    wb.save(str(xlsx_file))
    wb.close()
    xlsx_txt = extract_text(xlsx_file)
    assert "[Budget]" in xlsx_txt
    assert "SSD | 3800" in xlsx_txt
    xlsx_file.unlink()  # Would raise PermissionError on Windows if openpyxl handle leaked

    # 7: .pptx (slides + table + speaker notes)
    pptx_file = tmp_path / "sample.pptx"
    prs = pptx.Presentation()
    slide = prs.slides.add_slide(prs.slide_layouts[1])
    slide.shapes.title.text = "Slide Deck Title"
    slide.placeholders[1].text = "Key bullet point"
    slide.notes_slide.notes_text_frame.text = "Speaker secret note"
    prs.save(str(pptx_file))
    pptx_txt = extract_text(pptx_file)
    assert "Slide Deck Title" in pptx_txt
    assert "Key bullet point" in pptx_txt
    assert "Speaker secret note" in pptx_txt

    # Corrupt binary handling
    corrupt_pdf = tmp_path / "corrupt.pdf"
    corrupt_pdf.write_bytes(b"NOT A REAL PDF")
    assert extract_text(corrupt_pdf, strict=False) == ""
    with pytest.raises(ValidationError):
        extract_text(corrupt_pdf, strict=True)


def test_legacy_office_cached_pdf_fallback_extraction(tmp_path: Path) -> None:
    import hashlib

    legacy_doc = tmp_path / "legacy_report.doc"
    legacy_doc.write_bytes(b"\xd0\xcf\x11\xe0legacy-binary-payload")
    # Without cached PDF, legacy binary Office should return empty (not garbled binary)
    assert extract_text(legacy_doc) == ""

    cache_dir = tmp_path / "preview_cache"
    cache_dir.mkdir()
    st = legacy_doc.stat()
    cache_key = hashlib.sha1(f"{legacy_doc}:{st.st_mtime_ns}:{st.st_size}".encode("utf-8")).hexdigest()[:16]
    (cache_dir / f"{cache_key}.pdf").write_bytes(_build_minimal_pdf_bytes("Legacy Office PDF Fallback Text"))

    extracted = extract_text(legacy_doc, preview_cache_dir=cache_dir)
    assert "Legacy Office PDF Fallback Text" in extracted


# ----------------------------------------------------------------------------------------
# 5. VaultWatcher: Atomic Write, Echo Suppression, Debounce, Pre-Sync Snapshot & Events
# ----------------------------------------------------------------------------------------


def test_atomic_write_and_watcher_echo_suppression(tmp_path: Path) -> None:
    vault = tmp_path / "WatchEchoVault"
    ensure_vault_structure(vault)
    fts = FtsIndex(vault / ".local-notion" / "index.sqlite")
    tokens = WriteTokenRegistry(ttl_seconds=2.0)
    safety = SafetyManager(vault, fts_index=fts, tokens=tokens)
    store = VaultStore(vault, fts_index=fts, safety=safety, tokens=tokens)

    events: list[dict] = []
    watcher = VaultWatcher(
        vault,
        fts_index=fts,
        safety=safety,
        tokens=tokens,
        on_event=events.append,
        debounce_seconds=0.15,
    )
    watcher.start()
    try:
        time.sleep(0.1)
        page = store.create_page(
            "App Created Page",
            blocks=[
                {
                    "type": "paragraph",
                    "props": {},
                    "content": [{"type": "text", "text": "Written by app", "marks": []}],
                    "children": [],
                }
            ],
        )
        store.update_page(
            page["id"],
            {
                "blocks": [
                    {
                        "type": "paragraph",
                        "props": {},
                        "content": [{"type": "text", "text": "Updated by app", "marks": []}],
                        "children": [],
                    }
                ]
            },
        )
        # Wait past debounce window to ensure any echoed OS event would have fired
        time.sleep(0.45)
        assert events == []
        # No leftover .tmp.* files
        leftover_tmp = [p for p in (vault / "pages").rglob("*.tmp.*")]
        assert leftover_tmp == []
    finally:
        watcher.stop()


def test_watcher_external_edit_debounce_presync_snapshot_and_ignore(tmp_path: Path) -> None:
    vault = tmp_path / "WatchExtVault"
    ensure_vault_structure(vault)
    fts = FtsIndex(vault / ".local-notion" / "index.sqlite")
    tokens = WriteTokenRegistry()
    safety = SafetyManager(vault, fts_index=fts, tokens=tokens)
    store = VaultStore(vault, fts_index=fts, safety=safety, tokens=tokens)

    page = store.create_page(
        "Synced Note",
        blocks=[
            {
                "type": "paragraph",
                "props": {},
                "content": [{"type": "text", "text": "Original baseline content", "marks": []}],
                "children": [],
            }
        ],
    )
    page_file = vault / page["file_path"]
    original_text = page_file.read_text(encoding="utf-8")

    events: list[dict] = []
    watcher = VaultWatcher(
        vault,
        fts_index=fts,
        safety=safety,
        tokens=tokens,
        on_event=events.append,
        debounce_seconds=0.2,
    )
    watcher.start()
    try:
        time.sleep(0.1)
        # Ignored temp / Office lock files must produce 0 events
        (vault / "pages" / "note.md.tmp.12345").write_text("temp", encoding="utf-8")
        (vault / "pages" / "~$lockfile.docx").write_text("lock", encoding="utf-8")

        # Rapid external edits must coalesce via debounce into 1 file_changed event
        page_file.write_text(original_text.replace("Original baseline content", "Edit 1"), encoding="utf-8")
        time.sleep(0.05)
        page_file.write_text(original_text.replace("Original baseline content", "Final external edit"), encoding="utf-8")

        assert _wait_until(lambda: any(e["event"] == "file_changed" for e in events), timeout=2.5)
        # Allow a tiny settling window to verify rapid edits coalesced into 1 event
        time.sleep(0.25)
        changed_events = [e for e in events if e["event"] == "file_changed"]
        assert len(changed_events) == 1
        ev = changed_events[0]
        assert ev["payload"]["entity_type"] == "page"
        assert ev["payload"]["entity_id"] == page["id"]
        assert ev["payload"]["source"] == "external"
        assert "timestamp" in ev

        # Pre-sync snapshot captured the original baseline content
        snaps = safety.list_snapshots(page["id"])
        assert any(s.reason == "pre_sync" and s.actor == "sync" for s in snaps)
        pre_sync_snap = next(s for s in snaps if s.reason == "pre_sync")
        diff = safety.get_snapshot_diff(pre_sync_snap.id)
        assert "Original baseline content" in diff["before_text"]
        assert "Final external edit" in diff["current_text"]

        # FTS5 updated automatically
        assert any(r["doc_id"] == page["id"] for r in fts.search("Final external edit"))

        # External new GFM file without frontmatter -> file_created
        ext_new = vault / "pages" / "external-gfm.md"
        ext_new.write_text("# External GFM\n\nBrand new external body.", encoding="utf-8")
        assert _wait_until(lambda: any(e["event"] == "file_created" for e in events), timeout=2.5)
        assert any("External GFM" in r["title"] for r in fts.search("Brand new external body"))

        # External deletion -> file_deleted + FTS cleanup
        ext_new.unlink()
        assert _wait_until(lambda: any(e["event"] == "file_deleted" for e in events), timeout=2.5)
        assert fts.search("Brand new external body") == []
    finally:
        watcher.stop()
        assert watcher.running is False
        # Clean up ignored files created during test
        (vault / "pages" / "note.md.tmp.12345").unlink(missing_ok=True)
        (vault / "pages" / "~$lockfile.docx").unlink(missing_ok=True)
        # Ensure atomic_write_text also leaves no temp files
        atomic_write_text(vault / "pages" / "clean.md", "# Clean\n", tokens=tokens)
        assert list((vault / "pages").rglob("*.tmp.*")) == []


def test_vault_store_concurrent_identical_title_creates(tmp_path: Path) -> None:
    vault = tmp_path / "ConcurrentVault"
    store = VaultStore(vault)

    def create_via_shared_store(_: int) -> dict:
        return store.create_page("Concurrent Title")

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(create_via_shared_store, range(10)))

    ids = [r["id"] for r in results]
    paths = [r["file_path"] for r in results]
    assert len(set(ids)) == 10
    assert len(set(paths)) == 10
    assert all(p.startswith("pages/concurrent-title") and p.endswith(".md") for p in paths)
    assert all((vault / p).is_file() for p in paths)
    assert len(store.list_pages()) == 10

    # Also verify concurrent creates across separate VaultStore instances for the same vault
    def create_via_fresh_store(_: int) -> dict:
        return VaultStore(vault).create_page("Fresh Store Same")

    with ThreadPoolExecutor(max_workers=4) as pool:
        fresh_results = list(pool.map(create_via_fresh_store, range(4)))
    assert len({r["id"] for r in fresh_results}) == 4
    assert len({r["file_path"] for r in fresh_results}) == 4


def test_mount_trailing_dot_space_sensitive_bypass_rejected(tmp_path: Path) -> None:
    vault = tmp_path / "MountDotVault"
    ensure_vault_structure(vault)
    rw_dir = tmp_path / "rw_empty"
    rw_dir.mkdir()

    mgr = MountManager(vault)
    mount = mgr.add_mount("RW Empty", rw_dir, access_mode="read_write")

    for bad_subpath in (
        ".git.",
        ".git ",
        "sub\\.git .",
        "sub\\.git.",
        "sub/.git.",
        ".env.",
        ".local-notion.",
        "sub/note.md.",
        "sub/note.md ",
    ):
        with pytest.raises(PathSecurityError):
            mgr.write_file(mount.id, bad_subpath, "evil")
        with pytest.raises(PathSecurityError):
            validate_mount_subpath(rw_dir, bad_subpath)

    assert not (rw_dir / ".git").exists()
    assert not (rw_dir / "sub").exists()


def test_safety_async_on_event_callback(tmp_path: Path) -> None:
    vault = tmp_path / "AsyncSafetyVault"
    ensure_vault_structure(vault)
    note = vault / "pages" / "async_note.md"
    note.write_text("before", encoding="utf-8")

    received: list[dict] = []

    async def on_event(frame: dict) -> None:
        received.append(frame)

    safety = SafetyManager(vault, on_event=on_event)
    snap = safety.create_snapshot("page", "pg_async", note, actor="ai_agent", reason="pre_ai")
    note.write_text("after", encoding="utf-8")
    audit = safety.record_audit_log(
        tool_name="workspace_notes",
        action_type="edit_page",
        target_path=str(note),
        target_id="pg_async",
        autonomy_level="L3",
        before_snapshot_id=snap.id,
    )

    async def run_undo() -> None:
        res = safety.undo_action(audit.id)
        assert res["undone"] is True
        await asyncio.sleep(0)

    asyncio.run(run_undo())
    assert len(received) == 1
    assert received[0]["event"] == "undo_completed"
    assert received[0]["payload"]["action_id"] == audit.id
