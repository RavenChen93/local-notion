"""v1.1.0 UX Redesign APIs: Mounted folder structured Office/MD inline editing, raw streaming & native folder picker."""

from __future__ import annotations

import csv
import hashlib
import io
import mimetypes
import os
import shutil
import subprocess
import sys
import threading
import urllib.parse
import zipfile
from pathlib import Path
from typing import Any

from docx import Document as DocxDocument
from fastapi import APIRouter, Query, Request
from fastapi.responses import FileResponse
from openpyxl import Workbook, load_workbook
from pptx import Presentation

from ..storage.fts_index import NotFoundError, StorageError, ValidationError
from ..storage.mounts import validate_mount_subpath
from ..storage.watcher import atomic_write_text

router = APIRouter(tags=["ux_v11"])

_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp"}
_OFFICE_PREVIEW_EXTS = {".pptx", ".ppt", ".docx", ".doc", ".xlsx", ".xls"}
_OFFICE_COM_LOCK = threading.Lock()


def _svc(request: Request) -> Any:
    return request.app.state.services


def _resolve_mount_file(svc: Any, mount_id: str, rel_path: str) -> tuple[Any, Path]:
    mnt = svc.mount_manager.get_mount(mount_id)
    root = Path(mnt.absolute_path).resolve()
    target = validate_mount_subpath(root, rel_path)
    if not target.is_file():
        raise NotFoundError(f"Mounted file not found: {rel_path}")
    return mnt, target


def _snapshot_mount_file(svc: Any, mount_id: str, rel_path: str, target: Path) -> str | None:
    try:
        snap = svc.safety.create_snapshot(
            "mounted_file",
            f"{mount_id}:{rel_path}",
            target,
            actor="user",
            reason="pre_inline_edit",
        )
        return getattr(snap, "id", None) if snap else None
    except Exception:
        return None


# ---------------------------------------------------------------------------
# 1. Native Windows Folder Picker Dialog
# ---------------------------------------------------------------------------


@router.post("/api/mounts/pick-folder")
def pick_local_folder() -> dict[str, Any]:
    """Open native Windows folder picker dialog (tkinter -> PowerShell fallback)."""
    picked: str | None = None
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        root.attributes("-topmost", True)
        folder = filedialog.askdirectory(title="選擇要掛載到 Local Notion+ 的本機資料夾")
        root.destroy()
        if folder:
            picked = str(Path(folder).resolve())
    except Exception:
        if sys.platform == "win32":
            try:
                ps_cmd = (
                    "Add-Type -AssemblyName System.Windows.Forms; "
                    "$f = New-Object System.Windows.Forms.FolderBrowserDialog; "
                    "$f.Description = '選擇要掛載到 Local Notion+ 的資料夾'; "
                    "if ($f.ShowDialog() -eq 'OK') { Write-Output $f.SelectedPath }"
                )
                out = subprocess.check_output(
                    ["powershell", "-NoProfile", "-Command", ps_cmd],
                    text=True,
                    timeout=60,
                ).strip()
                if out:
                    picked = str(Path(out).resolve())
            except Exception:
                picked = None

    return {"path": picked, "cancelled": not bool(picked)}


# ---------------------------------------------------------------------------
# 2. Structured Read (Markdown / Text / CSV / XLSX / DOCX / PPTX / PDF / Image)
# ---------------------------------------------------------------------------


@router.get("/api/mounts/{mount_id}/structured")
def read_mounted_structured(
    mount_id: str,
    request: Request,
    rel_path: str = Query(...),
) -> dict[str, Any]:
    svc = _svc(request)
    mnt, target = _resolve_mount_file(svc, mount_id, rel_path)
    ext = target.suffix.lower()
    read_only = mnt.access_mode != "read_write"

    base = {
        "mount_id": mount_id,
        "mount_label": mnt.label,
        "name": target.name,
        "rel_path": rel_path.replace("\\", "/"),
        "ext": ext,
        "read_only": read_only,
        "size_bytes": target.stat().st_size,
    }

    if ext in (".md", ".markdown"):
        return {**base, "kind": "markdown", "data": {"content": target.read_text(encoding="utf-8", errors="replace")}}

    if ext in (".txt", ".json", ".yaml", ".yml", ".py", ".ts", ".tsx", ".js", ".css", ".html", ".sql", ".log"):
        return {**base, "kind": "text", "data": {"content": target.read_text(encoding="utf-8", errors="replace")}}

    if ext == ".csv":
        raw = target.read_text(encoding="utf-8-sig", errors="replace")
        rows = [list(r) for r in csv.reader(io.StringIO(raw))]
        if not rows:
            rows = [["Column 1", "Column 2"], ["", ""]]
        return {**base, "kind": "csv", "data": {"sheets": [{"name": target.stem, "rows": rows}]}}

    if ext == ".xlsx":
        wb = load_workbook(target, data_only=False)
        sheets: list[dict[str, Any]] = []
        for sname in wb.sheetnames:
            ws = wb[sname]
            grid: list[list[str]] = []
            for row in ws.iter_rows(values_only=True):
                grid.append(["" if v is None else str(v) for v in row])
            if not grid:
                grid = [["A", "B"], ["", ""]]
            sheets.append({"name": sname, "rows": grid})
        wb.close()
        return {**base, "kind": "xlsx", "data": {"sheets": sheets}}

    if ext == ".docx" or (ext == ".doc" and zipfile.is_zipfile(target)):
        doc = DocxDocument(str(target))
        blocks: list[dict[str, Any]] = []
        from docx.oxml.table import CT_Tbl
        from docx.oxml.text.paragraph import CT_P
        from docx.table import Table
        from docx.text.paragraph import Paragraph

        para_idx = 0
        tbl_idx = 0
        for child in doc.element.body.iterchildren():
            if isinstance(child, CT_P):
                p = Paragraph(child, doc)
                style_name = (p.style.name or "").lower() if p.style else ""
                btype = "paragraph"
                if "heading 1" in style_name or style_name == "title":
                    btype = "heading_1"
                elif "heading 2" in style_name:
                    btype = "heading_2"
                elif "heading 3" in style_name:
                    btype = "heading_3"
                elif "list bullet" in style_name:
                    btype = "bullet"
                if p.text.strip() or btype != "paragraph":
                    blocks.append({"type": btype, "para_index": para_idx, "text": p.text})
                para_idx += 1
            elif isinstance(child, CT_Tbl):
                tbl = Table(child, doc)
                raw_grid = [[cell._tc for cell in r.cells] for r in tbl.rows]
                n_rows = len(raw_grid)
                seen_tcs: set[int] = set()
                parsed_rows: list[list[dict[str, Any]]] = []
                for r_i, row_obj in enumerate(tbl.rows):
                    row_cells: list[dict[str, Any]] = []
                    n_cols = len(raw_grid[r_i])
                    for c_i, cell in enumerate(row_obj.cells):
                        tc_id = id(cell._tc)
                        if tc_id in seen_tcs:
                            continue
                        seen_tcs.add(tc_id)
                        # Compute colspan horizontally
                        colspan = 1
                        while c_i + colspan < n_cols and id(raw_grid[r_i][c_i + colspan]) == tc_id:
                            colspan += 1
                        # Compute rowspan vertically
                        rowspan = 1
                        while (
                            r_i + rowspan < n_rows
                            and c_i < len(raw_grid[r_i + rowspan])
                            and id(raw_grid[r_i + rowspan][c_i]) == tc_id
                        ):
                            rowspan += 1
                        row_cells.append(
                            {
                                "text": cell.text,
                                "colspan": colspan,
                                "rowspan": rowspan,
                                "r": r_i,
                                "c": c_i,
                            }
                        )
                    if row_cells:
                        parsed_rows.append(row_cells)
                if parsed_rows:
                    blocks.append({"type": "table", "table_index": tbl_idx, "rows": parsed_rows})
                tbl_idx += 1
        if not blocks:
            blocks = [{"type": "paragraph", "text": ""}]
        return {**base, "kind": "docx", "data": {"blocks": blocks}}

    if ext == ".pptx":
        prs = Presentation(str(target))
        slides_out: list[dict[str, Any]] = []
        for s_idx, slide in enumerate(prs.slides, start=1):
            shapes_out: list[dict[str, Any]] = []
            for sh_idx, shape in enumerate(slide.shapes):
                if shape.has_text_frame:
                    shapes_out.append(
                        {
                            "shape_index": sh_idx,
                            "kind": "text",
                            "is_title": shape == slide.shapes.title,
                            "text": shape.text_frame.text,
                        }
                    )
                elif shape.has_table:
                    trows = [[cell.text for cell in r.cells] for r in shape.table.rows]
                    shapes_out.append(
                        {
                            "shape_index": sh_idx,
                            "kind": "table",
                            "is_title": False,
                            "rows": trows,
                        }
                    )
            slides_out.append({"slide_number": s_idx, "shapes": shapes_out})
        return {**base, "kind": "pptx", "data": {"slides": slides_out}}

    if ext == ".pdf":
        return {
            **base,
            "kind": "pdf",
            "data": {"raw_url": f"/api/mounts/{mount_id}/raw?rel_path={urllib.parse.quote(rel_path, safe='')}"},
        }

    if ext in (".doc", ".ppt"):
        return {
            **base,
            "kind": "office_preview",
            "data": {"preview_pdf_url": f"/api/mounts/{mount_id}/preview-pdf?rel_path={urllib.parse.quote(rel_path, safe='')}"},
        }

    if ext in _IMAGE_EXTS:
        return {
            **base,
            "kind": "image",
            "data": {"raw_url": f"/api/mounts/{mount_id}/raw?rel_path={urllib.parse.quote(rel_path, safe='')}"},
        }

    return {**base, "kind": "unsupported", "data": {}}


# ---------------------------------------------------------------------------
# 3. Structured Inline Write (Snapshot-Guarded, Enforces read_write)
# ---------------------------------------------------------------------------


@router.put("/api/mounts/{mount_id}/structured")
def write_mounted_structured(
    mount_id: str,
    request: Request,
    body: dict[str, Any],
) -> dict[str, Any]:
    svc = _svc(request)
    rel_path = str(body.get("rel_path") or body.get("relative_path") or "").strip()
    if not rel_path:
        raise ValidationError("rel_path is required")
    mnt, target = _resolve_mount_file(svc, mount_id, rel_path)
    if mnt.access_mode != "read_write":
        raise StorageError(
            "Mounted folder is read-only; switch to Read/Write to edit files inline.",
            code="READ_ONLY_MOUNT",
            status_code=403,
        )

    ext = target.suffix.lower()
    data = dict(body.get("data") or {})
    snap_id = _snapshot_mount_file(svc, mount_id, rel_path, target)

    if ext in (".md", ".markdown", ".txt", ".json", ".yaml", ".yml", ".py", ".ts", ".tsx", ".js", ".css", ".html", ".sql", ".log"):
        content = str(data.get("content") or "")
        atomic_write_text(target, content, tokens=svc.tokens)

    elif ext == ".csv":
        sheets = data.get("sheets") or []
        rows = sheets[0].get("rows", []) if sheets else (data.get("rows") or [])
        buf = io.StringIO()
        writer = csv.writer(buf, lineterminator="\n")
        for r in rows:
            writer.writerow(["" if v is None else str(v) for v in r])
        atomic_write_text(target, buf.getvalue(), tokens=svc.tokens)

    elif ext == ".xlsx":
        sheets = data.get("sheets") or []
        if not sheets:
            raise ValidationError("sheets payload cannot be empty")
        wb = load_workbook(target)
        for s_obj in sheets:
            sname = str(s_obj.get("name") or "Sheet1")
            grid = s_obj.get("rows") or []
            ws = wb[sname] if sname in wb.sheetnames else wb.create_sheet(sname)
            # Clear cells beyond new grid bounds and write updated values in-place
            max_r = max(ws.max_row, len(grid))
            max_c = max(ws.max_column, max((len(r) for r in grid), default=0))
            for r_i in range(1, max_r + 1):
                row_vals = grid[r_i - 1] if r_i - 1 < len(grid) else []
                for c_i in range(1, max_c + 1):
                    raw_v = row_vals[c_i - 1] if c_i - 1 < len(row_vals) else None
                    if raw_v == "":
                        ws.cell(row=r_i, column=c_i).value = None
                    elif isinstance(raw_v, str):
                        # Preserve numeric values when user enters clean numbers
                        try:
                            num = int(raw_v) if raw_v.isdigit() else float(raw_v)
                            ws.cell(row=r_i, column=c_i).value = num
                        except ValueError:
                            ws.cell(row=r_i, column=c_i).value = raw_v
                    else:
                        ws.cell(row=r_i, column=c_i).value = raw_v
        tmp_path = target.with_suffix(".xlsx.tmp")
        wb.save(tmp_path)
        wb.close()
        os.replace(tmp_path, target)

    elif ext == ".docx" or (ext == ".doc" and zipfile.is_zipfile(target)):
        blocks = data.get("blocks") or []
        doc = DocxDocument(str(target))
        from docx.oxml.table import CT_Tbl
        from docx.oxml.text.paragraph import CT_P
        from docx.table import Table
        from docx.text.paragraph import Paragraph

        body_paras: list[Paragraph] = []
        body_tables: list[Table] = []
        for child in doc.element.body.iterchildren():
            if isinstance(child, CT_P):
                body_paras.append(Paragraph(child, doc))
            elif isinstance(child, CT_Tbl):
                body_tables.append(Table(child, doc))

        for b in blocks:
            btype = str(b.get("type") or "paragraph")
            if btype == "table":
                t_idx = b.get("table_index")
                if t_idx is not None and 0 <= int(t_idx) < len(body_tables):
                    tbl = body_tables[int(t_idx)]
                    for r_list in b.get("rows") or []:
                        for cell_item in r_list:
                            if isinstance(cell_item, dict):
                                ri, ci = int(cell_item.get("r", -1)), int(cell_item.get("c", -1))
                                if 0 <= ri < len(tbl.rows) and 0 <= ci < len(tbl.rows[ri].cells):
                                    new_txt = str(cell_item.get("text") or "")
                                    if tbl.rows[ri].cells[ci].text != new_txt:
                                        tbl.rows[ri].cells[ci].text = new_txt
            else:
                p_idx = b.get("para_index")
                new_txt = str(b.get("text") or "")
                if p_idx is not None and 0 <= int(p_idx) < len(body_paras):
                    if body_paras[int(p_idx)].text != new_txt:
                        body_paras[int(p_idx)].text = new_txt
                elif new_txt.strip():
                    doc.add_paragraph(new_txt)

        tmp_path = target.with_suffix(target.suffix + ".tmp")
        doc.save(tmp_path)
        os.replace(tmp_path, target)

    elif ext == ".pptx":
        slides_in = data.get("slides") or []
        prs = Presentation(str(target))
        for s_obj in slides_in:
            s_num = int(s_obj.get("slide_number") or 0)
            if s_num < 1 or s_num > len(prs.slides):
                continue
            slide = prs.slides[s_num - 1]
            for sh_obj in s_obj.get("shapes") or []:
                sh_idx = int(sh_obj.get("shape_index", -1))
                if sh_idx < 0 or sh_idx >= len(slide.shapes):
                    continue
                shape = slide.shapes[sh_idx]
                if sh_obj.get("kind") == "text" and shape.has_text_frame:
                    new_text = str(sh_obj.get("text") or "")
                    lines = new_text.split("\n")
                    tf = shape.text_frame
                    if tf.paragraphs:
                        tf.paragraphs[0].text = lines[0]
                        # Update subsequent existing paragraphs or add new ones
                        for idx, ln in enumerate(lines[1:], start=1):
                            if idx < len(tf.paragraphs):
                                tf.paragraphs[idx].text = ln
                            else:
                                p = tf.add_paragraph()
                                p.text = ln
                        # Clear any leftover trailing paragraphs
                        for idx in range(len(lines), len(tf.paragraphs)):
                            tf.paragraphs[idx].text = ""
                elif sh_obj.get("kind") == "table" and shape.has_table:
                    trows = sh_obj.get("rows") or []
                    for r_i, r in enumerate(trows):
                        if r_i >= len(shape.table.rows):
                            break
                        for c_i, val in enumerate(r):
                            if c_i >= len(shape.table.columns):
                                break
                            shape.table.cell(r_i, c_i).text = str(val)
        tmp_path = target.with_suffix(".pptx.tmp")
        prs.save(tmp_path)
        os.replace(tmp_path, target)
    else:
        raise ValidationError(f"Inline editing is not supported for {ext}")

    # Re-index mount so FTS5 & Graphify stay current
    try:
        svc.mount_manager.index_mount(mount_id)
    except Exception:
        pass

    return {"saved": True, "snapshot_id": snap_id, "rel_path": rel_path}


# ---------------------------------------------------------------------------
# 4. Raw File Stream (PDF & Images) + Optional OS External Open
# ---------------------------------------------------------------------------


@router.get("/api/mounts/{mount_id}/raw")
def stream_mounted_raw(
    mount_id: str,
    request: Request,
    rel_path: str = Query(...),
) -> FileResponse:
    svc = _svc(request)
    _mnt, target = _resolve_mount_file(svc, mount_id, rel_path)
    media_type, _ = mimetypes.guess_type(str(target))
    return FileResponse(str(target), media_type=media_type or "application/octet-stream")


@router.get("/api/mounts/{mount_id}/stat")
def stat_mounted_file(
    mount_id: str,
    request: Request,
    rel_path: str = Query(...),
) -> dict[str, Any]:
    """Fast mtime+size check for live auto-refresh when user saves in desktop Office."""
    svc = _svc(request)
    _mnt, target = _resolve_mount_file(svc, mount_id, rel_path)
    st = target.stat()
    return {
        "exists": True,
        "mtime_ns": st.st_mtime_ns,
        "size_bytes": st.st_size,
        "version_key": f"{st.st_mtime_ns}:{st.st_size}",
    }


@router.get("/api/mounts/{mount_id}/preview-pdf")
def preview_mounted_office_pdf(
    mount_id: str,
    request: Request,
    rel_path: str = Query(...),
) -> FileResponse:
    """Render 0-layout-shift PDF preview of .pptx/.ppt/.docx/.doc/.xlsx/.xls via local Windows Office COM (cached by mtime+size)."""
    svc = _svc(request)
    _mnt, target = _resolve_mount_file(svc, mount_id, rel_path)
    ext = target.suffix.lower()
    if ext not in _OFFICE_PREVIEW_EXTS:
        raise ValidationError(f"Office visual preview not supported for {ext}")

    st = target.stat()
    cache_key = hashlib.sha1(f"{target}:{st.st_mtime_ns}:{st.st_size}".encode("utf-8")).hexdigest()[:16]
    cache_dir = svc.vault_path / ".local-notion" / "preview_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    cached_pdf = cache_dir / f"{cache_key}.pdf"

    if not cached_pdf.is_file():
        with _OFFICE_COM_LOCK:
            if not cached_pdf.is_file():
                if sys.platform != "win32":
                    raise StorageError("Office visual preview requires Windows Office", code="OFFICE_UNAVAILABLE", status_code=501)
                # Copy to an ASCII-safe temp file inside cache_dir to avoid OneDrive/desktop-Office lock errors & Unicode path issues
                tmp_src = cache_dir / f"{cache_key}_src{ext}"
                shutil.copy2(str(target), str(tmp_src))
                src_esc = str(tmp_src).replace("'", "''")
                dst_esc = str(cached_pdf).replace("'", "''")
                if ext in (".pptx", ".ppt"):
                    ps = (
                        "$p = $null; $pres = $null; "
                        "try { "
                        "$p = New-Object -ComObject PowerPoint.Application; "
                        f"$pres = $p.Presentations.Open('{src_esc}', $true, $false, $false); "
                        f"$pres.SaveAs('{dst_esc}', 32); "
                        "} finally { "
                        "if ($pres) { try { $pres.Close() } catch {} }; "
                        "if ($p) { try { $p.Quit() } catch {} } "
                        "}"
                    )
                elif ext in (".xlsx", ".xls"):
                    ps = (
                        "$e = $null; $wb = $null; "
                        "try { "
                        "$e = New-Object -ComObject Excel.Application; $e.Visible = $false; $e.DisplayAlerts = $false; "
                        f"$wb = $e.Workbooks.Open('{src_esc}', 0, $true); "
                        f"$wb.ExportAsFixedFormat(0, '{dst_esc}'); "
                        "} finally { "
                        "if ($wb) { try { $wb.Close($false) } catch {} }; "
                        "if ($e) { try { $e.Quit() } catch {} } "
                        "}"
                    )
                else:
                    ps = (
                        "$w = $null; $d = $null; "
                        "try { "
                        "$w = New-Object -ComObject Word.Application; $w.Visible = $false; "
                        f"$d = $w.Documents.Open('{src_esc}', $false, $true); "
                        f"$d.SaveAs([ref]'{dst_esc}', [ref]17); "
                        "} finally { "
                        "if ($d) { try { $d.Close($false) } catch {} }; "
                        "if ($w) { try { $w.Quit() } catch {} } "
                        "}"
                    )
                try:
                    subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True, timeout=60)
                except Exception as exc:
                    raise StorageError(f"Office 視覺預覽轉換失敗：{exc}", code="PREVIEW_FAILED", status_code=500) from exc
                finally:
                    try:
                        tmp_src.unlink(missing_ok=True)
                    except OSError:
                        pass
                if not cached_pdf.is_file():
                    raise StorageError("Office 視覺預覽轉換未產生 PDF", code="PREVIEW_FAILED", status_code=500)
                try:
                    svc.mount_manager.refresh_file_index(mount_id, rel_path)
                except Exception:
                    pass

    return FileResponse(str(cached_pdf), media_type="application/pdf")


@router.post("/api/mounts/{mount_id}/open-external")
def open_mounted_external(
    mount_id: str,
    request: Request,
    body: dict[str, Any],
) -> dict[str, Any]:
    svc = _svc(request)
    rel_path = str(body.get("rel_path") or "").strip()
    _mnt, target = _resolve_mount_file(svc, mount_id, rel_path)
    if sys.platform == "win32":
        os.startfile(str(target))  # type: ignore[attr-defined]
        return {"opened": True}
    return {"opened": False}


@router.post("/api/mounts/{mount_id}/convert-to-docx")
def convert_legacy_doc_to_docx(
    mount_id: str,
    request: Request,
    body: dict[str, Any],
) -> dict[str, Any]:
    """Convert a genuine legacy Word 97-2003 .doc file into a sibling .docx copy using Word COM or LibreOffice."""
    svc = _svc(request)
    rel_path = str(body.get("rel_path") or "").strip()
    mnt, target = _resolve_mount_file(svc, mount_id, rel_path)
    if mnt.access_mode != "read_write":
        raise StorageError("Mounted folder is read-only.", code="READ_ONLY_MOUNT", status_code=403)
    if target.suffix.lower() != ".doc":
        raise ValidationError("Only .doc files need conversion to .docx")

    out_path = target.with_suffix(".docx")
    if out_path.name.endswith(".docx.docx"):
        out_path = target.with_name(target.name[:-4])  # strip trailing .doc from .docx.doc

    converted = False
    if sys.platform == "win32":
        try:
            src_esc = str(target).replace("'", "''")
            dst_esc = str(out_path).replace("'", "''")
            ps = (
                "$w = New-Object -ComObject Word.Application; $w.Visible = $false; "
                f"$d = $w.Documents.Open('{src_esc}', $false, $true); "
                f"$d.SaveAs([ref]'{dst_esc}', [ref]16); "
                "$d.Close($false); $w.Quit()"
            )
            subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True, timeout=45)
            converted = out_path.is_file()
        except Exception:
            converted = False

    if not converted:
        try:
            subprocess.run(
                ["soffice", "--headless", "--convert-to", "docx", "--outdir", str(target.parent), str(target)],
                check=True,
                timeout=45,
            )
            converted = out_path.is_file()
        except Exception:
            converted = False

    if not converted:
        raise StorageError(
            "無法自動轉換舊版 .doc（本機未偵測到 Word 或 LibreOffice）；請點「使用 Windows 預設程式開啟」另存為 .docx。",
            code="DOC_CONVERT_FAILED",
            status_code=501,
        )

    mount_root = Path(mnt.absolute_path).resolve()
    new_rel = out_path.relative_to(mount_root).as_posix()
    try:
        svc.mount_manager.index_mount(mount_id)
    except Exception:
        pass
    return {"converted": True, "rel_path": new_rel, "name": out_path.name}
