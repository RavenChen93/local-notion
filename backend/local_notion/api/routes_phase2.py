"""Phase 2 API routes: Synced Blocks, Web Bookmarks, Starter Templates, Import/Export & ZIP Backup."""

from __future__ import annotations

import csv
import html
import io
import json
import re
import zipfile
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlparse

import httpx
from docx import Document as DocxDocument
from fastapi import APIRouter, File, Query, Request, UploadFile
from fastapi.responses import Response
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill
from pptx import Presentation
from pptx.util import Inches, Pt
from pydantic import BaseModel

from ..storage.fts_index import NotFoundError, ValidationError
from ..storage.markdown import blocks_plain_text, now_iso, parse_page, serialize_page

router = APIRouter(tags=["phase2"])


def _svc(request: Request):
    return request.app.state.services


# ----------------------------------------------------------------------------------------
# 1. Synced Blocks (L16)
# ----------------------------------------------------------------------------------------


def _synced_path(vault_path: Path) -> Path:
    return vault_path / ".local-notion" / "synced_blocks.json"


def _load_synced_store(vault_path: Path) -> dict[str, Any]:
    p = _synced_path(vault_path)
    if not p.is_file():
        return {}
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except ValueError:
        return {}


def _save_synced_store(vault_path: Path, store: dict[str, Any]) -> None:
    p = _synced_path(vault_path)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(store, ensure_ascii=False, indent=2), encoding="utf-8")


class SyncedBlockUpdate(BaseModel):
    text: str = ""


@router.get("/api/synced-blocks/{sync_id}")
def get_synced_block(sync_id: str, request: Request) -> dict[str, Any]:
    store = _load_synced_store(_svc(request).vault_path)
    entry = store.get(sync_id) or {"sync_id": sync_id, "text": "", "updated_at": now_iso()}
    return entry


@router.put("/api/synced-blocks/{sync_id}")
def update_synced_block(sync_id: str, payload: SyncedBlockUpdate, request: Request) -> dict[str, Any]:
    vp = _svc(request).vault_path
    store = _load_synced_store(vp)
    entry = {"sync_id": sync_id, "text": payload.text, "updated_at": now_iso()}
    store[sync_id] = entry
    _save_synced_store(vp, store)
    return entry


# ----------------------------------------------------------------------------------------
# 2. Web Bookmark Metadata Fetcher (L18)
# ----------------------------------------------------------------------------------------


class BookmarkRequest(BaseModel):
    url: str


@router.post("/api/utils/bookmark")
def fetch_bookmark_metadata(payload: BookmarkRequest) -> dict[str, Any]:
    url = (payload.url or "").strip()
    if not url:
        raise ValidationError("URL is required")
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    parsed = urlparse(url)
    host = parsed.netloc or url
    favicon = f"{parsed.scheme}://{parsed.netloc}/favicon.ico" if parsed.netloc else ""
    title = host
    description = ""
    try:
        with httpx.Client(timeout=3.0, follow_redirects=True, headers={"User-Agent": "LocalNotion+/1.0"}) as client:
            resp = client.get(url)
            if resp.status_code < 400 and "text/html" in resp.headers.get("content-type", "").lower():
                body = resp.text[:40_000]
                tm = re.search(r"<title[^>]*>(.*?)</title>", body, re.I | re.S)
                if tm:
                    title = html.unescape(re.sub(r"\s+", " ", tm.group(1)).strip()) or host
                dm = re.search(
                    r'<meta[^>]+name=["\']description["\'][^>]+content=["\'](.*?)["\']',
                    body,
                    re.I | re.S,
                ) or re.search(
                    r'<meta[^>]+property=["\']og:description["\'][^>]+content=["\'](.*?)["\']',
                    body,
                    re.I | re.S,
                )
                if dm:
                    description = html.unescape(re.sub(r"\s+", " ", dm.group(1)).strip())[:240]
    except Exception:
        pass
    return {"url": url, "title": title, "description": description, "favicon": favicon}


# ----------------------------------------------------------------------------------------
# 3. Starter Templates Gallery (L58)
# ----------------------------------------------------------------------------------------

STARTER_TEMPLATES: list[dict[str, Any]] = [
    {
        "id": "tpl_monthly_meeting",
        "name": "月會紀錄與追蹤範本",
        "category": "會議與協作",
        "kind": "page",
        "description": "含目錄、議程折疊清單、前次決議追蹤表與會議待辦核取方塊。",
        "blocks": [
            {"id": "b_toc", "type": "toc", "props": {}, "content": [], "children": []},
            {"id": "b_h1", "type": "heading_1", "props": {}, "content": [{"type": "text", "text": "月會紀錄（2026-12）", "marks": []}], "children": []},
            {"id": "b_co", "type": "callout", "props": {"icon": "📌", "kind": "NOTE"}, "content": [{"type": "text", "text": "會議目標：盤點本月進度、確認風險與下月重點交付項目。", "marks": []}], "children": []},
            {"id": "b_h2a", "type": "heading_2", "props": {}, "content": [{"type": "text", "text": "一、前次例會追蹤事項", "marks": []}], "children": []},
            {
                "id": "b_tbl",
                "type": "table",
                "props": {
                    "has_header_row": True,
                    "alignments": ["left", "left", "center", "left"],
                    "rows": [
                        ["追蹤項目", "負責人", "狀態", "備註"],
                        ["完成核心模組驗收", "Alice", "進行中", "預計週五交付"],
                        ["整理客戶回饋清單", "Bob", "已完成", "已匯入專案表"],
                    ],
                },
                "content": [],
                "children": [],
            },
            {"id": "b_h2b", "type": "heading_2", "props": {}, "content": [{"type": "text", "text": "二、本次決議與待辦", "marks": []}], "children": []},
            {"id": "b_td1", "type": "to_do", "props": {"checked": False}, "content": [{"type": "text", "text": "更新下月里程碑甘特圖", "marks": []}], "children": []},
            {"id": "b_td2", "type": "to_do", "props": {"checked": False}, "content": [{"type": "text", "text": "安排跨組技術對焦會議", "marks": []}], "children": []},
        ],
    },
    {
        "id": "tpl_project_tracker",
        "name": "專案任務與預算追蹤表",
        "category": "專案管理",
        "kind": "database",
        "description": "內含表格、看板、清單、行事曆與卡片畫廊 5 種視圖，並預設 Google Sheets 公式欄位。",
        "columns": [
            {"id": "col_title", "name": "任務名稱", "type": "text", "width": 220, "config": {}},
            {
                "id": "col_status",
                "name": "Status",
                "type": "status",
                "width": 130,
                "config": {
                    "groups": {
                        "todo": [{"id": "opt_todo", "name": "Todo", "color": "gray"}],
                        "in_progress": [{"id": "opt_prog", "name": "In Progress", "color": "blue"}],
                        "complete": [{"id": "opt_done", "name": "Done", "color": "green"}],
                    }
                },
            },
            {"id": "col_due", "name": "Due Date", "type": "date", "width": 130, "config": {}},
            {"id": "col_budget", "name": "預算", "type": "number", "width": 110, "config": {}},
            {"id": "col_score", "name": "完成進度分", "type": "formula", "width": 120, "config": {"expression": '=IF([Status]="Done", 100, 0)'}},
        ],
        "seed_rows": [
            {"任務名稱": "需求對焦與規格定稿", "Status": "Done", "Due Date": "2026-12-02", "預算": "15000"},
            {"任務名稱": "核心功能開發與測試", "Status": "In Progress", "Due Date": "2026-12-10", "預算": "45000"},
            {"任務名稱": "正式上線與教學文件", "Status": "Todo", "Due Date": "2026-12-18", "預算": "12000"},
        ],
    },
    {
        "id": "tpl_weekly_review",
        "name": "每週回顧（Weekly Review）",
        "category": "個人效率",
        "kind": "page",
        "description": "透過雙欄排版對照本週亮點與改進點，快速規劃下週 Top 3 任務。",
        "blocks": [
            {"id": "w_h1", "type": "heading_1", "props": {}, "content": [{"type": "text", "text": "每週回顧 Weekly Review", "marks": []}], "children": []},
            {
                "id": "w_cols",
                "type": "columns",
                "props": {
                    "columns": [
                        "本週三大亮點：\n1. 完成重要交付\n2. 解決關鍵瓶頸",
                        "下週改進與聚焦：\n1. 減少會議碎片時間\n2. 優先推進高價值任務",
                    ],
                    "widths": [50, 50],
                },
                "content": [],
                "children": [],
            },
            {"id": "w_h2", "type": "heading_2", "props": {}, "content": [{"type": "text", "text": "下週 Top 3 優先事項", "marks": []}], "children": []},
            {"id": "w_t1", "type": "to_do", "props": {"checked": False}, "content": [{"type": "text", "text": "優先事項一：", "marks": []}], "children": []},
            {"id": "w_t2", "type": "to_do", "props": {"checked": False}, "content": [{"type": "text", "text": "優先事項二：", "marks": []}], "children": []},
            {"id": "w_t3", "type": "to_do", "props": {"checked": False}, "content": [{"type": "text", "text": "優先事項三：", "marks": []}], "children": []},
        ],
    },
    {
        "id": "tpl_tech_adr",
        "name": "技術架構設計書（ADR）",
        "category": "工程研發",
        "kind": "page",
        "description": "內含 Mermaid 系統架構圖、LaTeX 效能公式與程式碼範例區塊。",
        "blocks": [
            {"id": "a_toc", "type": "toc", "props": {}, "content": [], "children": []},
            {"id": "a_h1", "type": "heading_1", "props": {}, "content": [{"type": "text", "text": "ADR-001 系統架構設計", "marks": []}], "children": []},
            {"id": "a_h2", "type": "heading_2", "props": {}, "content": [{"type": "text", "text": "資料流架構圖", "marks": []}], "children": []},
            {"id": "a_m", "type": "mermaid", "props": {"view_mode": "split"}, "content": [{"type": "text", "text": "flowchart LR\n  A[Client] --> B[FastAPI] --> C[Local Vault]", "marks": []}], "children": []},
            {"id": "a_h2b", "type": "heading_2", "props": {}, "content": [{"type": "text", "text": "延遲估算模型", "marks": []}], "children": []},
            {"id": "a_math", "type": "math", "props": {"latex": "T_{total} = T_{parse} + T_{index} \\le 50\\text{ms}"}, "content": [{"type": "text", "text": "T_{total} = T_{parse} + T_{index} \\le 50\\text{ms}", "marks": []}], "children": []},
        ],
    },
]


@router.get("/api/templates")
def list_templates() -> dict[str, Any]:
    return {
        "items": [
            {
                "id": t["id"],
                "name": t["name"],
                "category": t["category"],
                "kind": t["kind"],
                "description": t["description"],
            }
            for t in STARTER_TEMPLATES
        ]
    }


@router.post("/api/templates/{template_id}/apply")
def apply_template(template_id: str, request: Request) -> dict[str, Any]:
    svc = _svc(request)
    tpl = next((t for t in STARTER_TEMPLATES if t["id"] == template_id), None)
    if tpl is None:
        raise NotFoundError(f"Template not found: {template_id}")

    if tpl["kind"] == "database":
        created = svc.db_store.create_database(tpl["name"], columns=tpl["columns"])
        db_id = created["id"]
        # Ensure Calendar & Gallery views are also available on this template database
        views = list(created["schema"].get("views") or [])
        views.extend(
            [
                {
                    "id": "vw_calendar",
                    "name": "行事曆",
                    "type": "calendar",
                    "filter_group": {"op": "and", "conditions": []},
                    "sorts": [],
                    "group_by": None,
                    "hidden_columns": [],
                },
                {
                    "id": "vw_gallery",
                    "name": "畫廊",
                    "type": "gallery",
                    "filter_group": {"op": "and", "conditions": []},
                    "sorts": [],
                    "group_by": None,
                    "hidden_columns": [],
                },
            ]
        )
        svc.db_store.update_schema(db_id, {"views": views})
        for row_cells in tpl.get("seed_rows", []):
            svc.db_store.create_row(db_id, cells=row_cells)
        return {"kind": "database", "id": db_id, "route": f"/db/{db_id}"}

    page = svc.vault_store.create_page(title=tpl["name"], blocks=tpl["blocks"])
    return {"kind": "page", "id": page["id"], "route": f"/page/{page['id']}"}


# ----------------------------------------------------------------------------------------
# 4. Import Notion Export (.zip / .md / .csv) & Excel (.xlsx) (L59)
# ----------------------------------------------------------------------------------------


def _infer_col_type(values: list[str]) -> str:
    non_empty = [v.strip() for v in values if v and v.strip()]
    if not non_empty:
        return "text"
    if all(v.lower() in ("true", "false", "yes", "no") for v in non_empty):
        return "checkbox"
    if all(re.match(r"^\d{4}-\d{2}-\d{2}", v) for v in non_empty):
        return "date"
    if all(re.match(r"^-?\d+(?:[.,]\d+)?$", v.replace(",", "")) for v in non_empty):
        return "number"
    return "text"


@router.post("/api/import/notion")
async def import_notion(request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    svc = _svc(request)
    raw = await file.read()
    fname = (file.filename or "import").lower()
    created_pages: list[str] = []
    created_dbs: list[str] = []

    def _import_md(name: str, text: str) -> None:
        parsed = parse_page(text, f"pages/{name}")
        title = parsed["frontmatter"].get("title") or Path(name).stem
        page = svc.vault_store.create_page(title=str(title), blocks=parsed["blocks"])
        created_pages.append(page["id"])

    def _import_csv(name: str, text: str) -> None:
        reader = list(csv.reader(io.StringIO(text)))
        if not reader:
            return
        headers = [h.strip() or f"Col {i+1}" for i, h in enumerate(reader[0])]
        body = reader[1:]
        cols = []
        for idx, h in enumerate(headers):
            col_vals = [r[idx] if idx < len(r) else "" for r in body]
            cols.append({"id": f"col_{idx+1}", "name": h, "type": _infer_col_type(col_vals), "width": 150, "config": {}})
        db = svc.db_store.create_database(Path(name).stem, columns=cols)
        for r in body:
            cells = {headers[i]: (r[i] if i < len(r) else "") for i in range(len(headers))}
            if any(v.strip() for v in cells.values()):
                svc.db_store.create_row(db["id"], cells=cells)
        created_dbs.append(db["id"])

    if fname.endswith(".zip"):
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as zf:
                for info in zf.infolist():
                    if info.is_dir() or "__MACOSX" in info.filename:
                        continue
                    low = info.filename.lower()
                    if low.endswith(".md"):
                        _import_md(Path(info.filename).name, zf.read(info).decode("utf-8", errors="replace"))
                    elif low.endswith(".csv"):
                        _import_csv(Path(info.filename).name, zf.read(info).decode("utf-8-sig", errors="replace"))
        except zipfile.BadZipFile as exc:
            raise ValidationError(f"無效的 ZIP 檔案：{exc}") from exc
    elif fname.endswith(".md"):
        _import_md(file.filename or "imported.md", raw.decode("utf-8", errors="replace"))
    elif fname.endswith(".csv"):
        _import_csv(file.filename or "imported.csv", raw.decode("utf-8-sig", errors="replace"))
    else:
        raise ValidationError("僅支援匯入 Notion ZIP 壓縮包、Markdown (.md) 或 CSV (.csv)")

    return {
        "imported_pages": created_pages,
        "imported_databases": created_dbs,
        "total": len(created_pages) + len(created_dbs),
    }


@router.post("/api/import/excel")
async def import_excel(request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    svc = _svc(request)
    raw = await file.read()
    try:
        wb = load_workbook(io.BytesIO(raw), data_only=True)
    except Exception as exc:
        raise ValidationError(f"無法解析 Excel (.xlsx) 檔案：{exc}") from exc

    created_dbs: list[str] = []
    for sheet in wb.worksheets:
        rows_raw = list(sheet.iter_rows(values_only=True))
        if not rows_raw:
            continue
        headers = [str(c).strip() if c is not None and str(c).strip() else f"欄位{i+1}" for i, c in enumerate(rows_raw[0])]
        body = rows_raw[1:]
        cols = []
        for idx, h in enumerate(headers):
            col_vals = [str(r[idx]) if idx < len(r) and r[idx] is not None else "" for r in body]
            cols.append({"id": f"col_{idx+1}", "name": h, "type": _infer_col_type(col_vals), "width": 150, "config": {}})
        db_name = sheet.title if len(wb.worksheets) > 1 else Path(file.filename or sheet.title).stem
        db = svc.db_store.create_database(db_name, columns=cols)
        for r in body:
            cells = {
                headers[i]: (str(r[i]) if i < len(r) and r[i] is not None else "")
                for i in range(len(headers))
            }
            if any(v.strip() for v in cells.values()):
                svc.db_store.create_row(db["id"], cells=cells)
        created_dbs.append(db["id"])

    return {"imported_databases": created_dbs, "total": len(created_dbs)}


# ----------------------------------------------------------------------------------------
# 5. Multi-Format Export: Markdown, DOCX, XLSX, PDF, PPTX (L60)
# ----------------------------------------------------------------------------------------


def _build_minimal_pdf(title: str, lines: list[str]) -> bytes:
    """Generate a valid single/multi-line PDF 1.4 document with zero external dependencies."""
    def _pdf_escape(s: str) -> str:
        ascii_safe = "".join(ch if 32 <= ord(ch) <= 126 else "?" for ch in s)
        return ascii_safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    content_lines = [f"BT /F1 16 Tf 50 760 Td ({_pdf_escape(title)}) Tj ET"]
    y = 730
    for ln in lines[:42]:
        content_lines.append(f"BT /F1 11 Tf 50 {y} Td ({_pdf_escape(ln[:95])}) Tj ET")
        y -= 16
        if y < 60:
            break
    stream = "\n".join(content_lines).encode("latin-1", errors="replace")

    objs: list[bytes] = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
        b"4 0 obj\n<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream\nendobj\n",
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for obj in objs:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode())
    out.extend(
        f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode()
    )
    return bytes(out)


def _content_disposition(filename: str) -> str:
    return f"attachment; filename*=UTF-8''{quote(filename)}"


@router.get("/api/export/page/{page_id}")
def export_page(
    page_id: str,
    request: Request,
    format: str = Query("md", pattern="^(md|docx|pdf|pptx)$"),
) -> Response:
    svc = _svc(request)
    page = svc.vault_store.get_page(page_id)
    title = str(page.get("title") or page_id)
    blocks = page.get("blocks") or []
    plain_lines = [ln for ln in blocks_plain_text(blocks).split("\n") if ln.strip()]

    if format == "md":
        md = serialize_page(page, blocks)
        return Response(
            content=md.encode("utf-8"),
            media_type="text/markdown; charset=utf-8",
            headers={"Content-Disposition": _content_disposition(f"{title}.md")},
        )

    if format == "docx":
        doc = DocxDocument()
        doc.add_heading(title, level=0)
        for b in blocks:
            bt = b.get("type")
            txt = blocks_plain_text([b]).strip()
            if bt == "heading_1":
                doc.add_heading(txt, level=1)
            elif bt == "heading_2":
                doc.add_heading(txt, level=2)
            elif bt == "heading_3":
                doc.add_heading(txt, level=3)
            elif bt == "table":
                rows = b.get("props", {}).get("rows") or []
                if rows:
                    tbl = doc.add_table(rows=len(rows), cols=len(rows[0]))
                    for r_i, row in enumerate(rows):
                        for c_i, val in enumerate(row):
                            tbl.cell(r_i, c_i).text = str(val)
            elif txt:
                doc.add_paragraph(txt)
        buf = io.BytesIO()
        doc.save(buf)
        return Response(
            content=buf.getvalue(),
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": _content_disposition(f"{title}.docx")},
        )

    if format == "pptx":
        prs = Presentation()
        slide = prs.slides.add_slide(prs.slide_layouts[1])
        slide.shapes.title.text = title
        body = slide.placeholders[1].text_frame
        body.text = plain_lines[0] if plain_lines else title
        for ln in plain_lines[1:12]:
            p = body.add_paragraph()
            p.text = ln
            p.font.size = Pt(14)
        buf = io.BytesIO()
        prs.save(buf)
        return Response(
            content=buf.getvalue(),
            media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
            headers={"Content-Disposition": _content_disposition(f"{title}.pptx")},
        )

    pdf_bytes = _build_minimal_pdf(title, plain_lines)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": _content_disposition(f"{title}.pdf")},
    )


@router.get("/api/export/database/{db_id}")
def export_database(
    db_id: str,
    request: Request,
    format: str = Query("xlsx", pattern="^(csv|xlsx|md|pptx)$"),
) -> Response:
    svc = _svc(request)
    db = svc.db_store.get_database(db_id)
    schema = db["schema"]
    rows = db["rows"]
    name = str(schema.get("name") or db_id)
    cols = schema.get("columns") or []
    headers = ["ID", *[c["name"] for c in cols]]

    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(headers)
        for r in rows:
            w.writerow([r["id"], *[r["cells"].get(c["name"], "") for c in cols]])
        return Response(
            content=buf.getvalue().encode("utf-8-sig"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": _content_disposition(f"{name}.csv")},
        )

    if format == "md":
        lines = [
            f"# {name}",
            "",
            "| " + " | ".join(headers) + " |",
            "| " + " | ".join(["---"] * len(headers)) + " |",
        ]
        for r in rows:
            vals = [r["id"], *[str(r["cells"].get(c["name"], "")).replace("|", "\\|") for c in cols]]
            lines.append("| " + " | ".join(vals) + " |")
        return Response(
            content=("\n".join(lines) + "\n").encode("utf-8"),
            media_type="text/markdown; charset=utf-8",
            headers={"Content-Disposition": _content_disposition(f"{name}.md")},
        )

    if format == "pptx":
        prs = Presentation()
        slide = prs.slides.add_slide(prs.slide_layouts[5])
        slide.shapes.title.text = name
        r_cnt = min(len(rows) + 1, 15)
        c_cnt = min(len(headers), 8)
        table_shape = slide.shapes.add_table(r_cnt, c_cnt, Inches(0.5), Inches(1.4), Inches(9.0), Inches(5.0))
        tbl = table_shape.table
        for c_i in range(c_cnt):
            tbl.cell(0, c_i).text = headers[c_i]
        for r_i, r in enumerate(rows[: r_cnt - 1], start=1):
            vals = [r["id"], *[str(r["cells"].get(c["name"], "")) for c in cols]]
            for c_i in range(c_cnt):
                tbl.cell(r_i, c_i).text = vals[c_i]
        buf = io.BytesIO()
        prs.save(buf)
        return Response(
            content=buf.getvalue(),
            media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
            headers={"Content-Disposition": _content_disposition(f"{name}.pptx")},
        )

    # Default: Styled Excel .xlsx
    wb = Workbook()
    ws = wb.active
    ws.title = name[:31] or "Sheet1"
    ws.append(headers)
    header_fill = PatternFill(start_color="F3EFE8", end_color="F3EFE8", fill_type="solid")
    header_font = Font(bold=True, color="7F0019")
    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
    for r in rows:
        ws.append([r["id"], *[r["cells"].get(c["name"], "") for c in cols]])
    buf = io.BytesIO()
    wb.save(buf)
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": _content_disposition(f"{name}.xlsx")},
    )


# ----------------------------------------------------------------------------------------
# 6. Full Workspace ZIP Backup & Restore (L62)
# ----------------------------------------------------------------------------------------


@router.get("/api/workspace/backup.zip")
def backup_workspace_zip(request: Request) -> Response:
    vp = _svc(request).vault_path
    buf = io.BytesIO()
    skip_suffixes = ("-wal", "-shm", "-journal")
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for p in sorted(vp.rglob("*")):
            if not p.is_file():
                continue
            rel = p.relative_to(vp).as_posix()
            if rel.startswith(".local-notion/index.sqlite") or rel.endswith(skip_suffixes):
                continue
            zf.write(p, arcname=rel)
    stamp = now_iso()[:10]
    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": _content_disposition(f"LocalNotionVault-backup-{stamp}.zip")},
    )


@router.post("/api/workspace/restore")
async def restore_workspace_zip(request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    svc = _svc(request)
    vp = svc.vault_path.resolve()
    raw = await file.read()
    restored = 0
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            for info in zf.infolist():
                if info.is_dir() or "__MACOSX" in info.filename:
                    continue
                target = (vp / info.filename).resolve()
                if not target.is_relative_to(vp):
                    raise ValidationError(f"Unsafe path in backup archive: {info.filename}")
                if info.filename.startswith(".local-notion/index.sqlite"):
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(zf.read(info))
                restored += 1
    except zipfile.BadZipFile as exc:
        raise ValidationError(f"無效的備份 ZIP 檔：{exc}") from exc

    svc.fts_index.rebuild_index(vp)
    return {"restored_files": restored, "status": "ok"}
