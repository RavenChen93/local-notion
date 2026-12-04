"""Phase 3 API routes: DB AI Autofill, Row Templates, Automations, Relations & Meeting Follow-up Export."""

from __future__ import annotations

import io
from typing import Any
from urllib.parse import quote

from docx import Document as DocxDocument
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls
from fastapi import APIRouter, Query, Request
from fastapi.responses import Response
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.util import Inches, Pt

from ..storage.fts_index import ValidationError

router = APIRouter(tags=["phase3"])


def _svc(request: Request) -> Any:
    return request.app.state.services


def _content_disposition(filename: str) -> str:
    safe_ascii = "".join(c if 32 <= ord(c) < 127 and c not in '"\\/' else "_" for c in filename)
    encoded = quote(filename, safe="")
    return f"attachment; filename=\"{safe_ascii or 'export'}\"; filename*=UTF-8''{encoded}"


# ---------------------------------------------------------------------------
# 1. Relation Picker Options (L31)
# ---------------------------------------------------------------------------


@router.get("/api/databases/{db_id}/relation-options")
def get_relation_options(db_id: str, request: Request) -> dict[str, Any]:
    return {"database_id": db_id, "items": _svc(request).db_store.get_relation_options(db_id)}


# ---------------------------------------------------------------------------
# 2. Database Row Templates (L35)
# ---------------------------------------------------------------------------


@router.get("/api/databases/{db_id}/templates")
def list_row_templates(db_id: str, request: Request) -> dict[str, Any]:
    return {"items": _svc(request).db_store.list_row_templates(db_id)}


@router.post("/api/databases/{db_id}/templates", status_code=201)
def save_row_template(db_id: str, request: Request, body: dict[str, Any]) -> dict[str, Any]:
    return _svc(request).db_store.save_row_template(db_id, body)


@router.delete("/api/databases/{db_id}/templates/{template_id}")
def delete_row_template(db_id: str, template_id: str, request: Request) -> dict[str, Any]:
    return _svc(request).db_store.delete_row_template(db_id, template_id)


# ---------------------------------------------------------------------------
# 3. Database Automations (L39)
# ---------------------------------------------------------------------------


@router.get("/api/databases/{db_id}/automations")
def list_automations(db_id: str, request: Request) -> dict[str, Any]:
    return _svc(request).db_store.list_automations(db_id)


@router.post("/api/databases/{db_id}/automations", status_code=201)
def save_automation(db_id: str, request: Request, body: dict[str, Any]) -> dict[str, Any]:
    return _svc(request).db_store.save_automation(db_id, body)


@router.delete("/api/databases/{db_id}/automations/{rule_id}")
def delete_automation(db_id: str, rule_id: str, request: Request) -> dict[str, Any]:
    return _svc(request).db_store.delete_automation(db_id, rule_id)


# ---------------------------------------------------------------------------
# 4. AI Autofill Property (L32)
# ---------------------------------------------------------------------------


def _generate_autofill_text(
    svc: Any,
    *,
    mode: str,
    prompt: str,
    row_title: str,
    source_text: str,
    row_cells: dict[str, str],
) -> str:
    context_str = source_text.strip() or row_title.strip() or "Untitled"
    mode_norm = (mode or "summarize").lower()

    # Use live OpenJarvis engine when not in mock mode
    ai = getattr(svc, "ai_assistant", None)
    if ai is not None and not getattr(ai, "mock_ai", True):
        try:
            instruction_map = {
                "summarize": "用 1 句精簡繁體中文摘要此筆資料重點（不超過 35 字）：",
                "classify": "根據內容輸出 1 個最適合的分類標籤（例如：產品開發、客戶支援、營運行政、風險追蹤，不加多餘說明）：",
                "translate": "將以下內容翻譯為自然流暢的英文（僅輸出譯文）：",
                "extract_keywords": "萃取出 2~3 個關鍵詞，以頓號分隔：",
            }
            sys_prompt = prompt.strip() or instruction_map.get(mode_norm, instruction_map["summarize"])
            res = ai.engine.generate(
                prompt=f"{sys_prompt}\n\n標題：{row_title}\n內容：{context_str}",
                system="你是 Local Notion+ 資料庫 AI Autofill 助手，請直接輸出精簡欄位值，不要加引號或多餘前言。",
            )
            txt = str(getattr(res, "text", "") or "").strip()
            if txt:
                return txt[:180]
        except Exception:
            pass

    # Deterministic smart fallback / mock-ai mode
    low = f"{row_title} {context_str}".lower()
    if mode_norm == "classify":
        if any(k in low for k in ("bug", "fix", "error", "修復", "錯誤", "異常")):
            return "缺陷修復"
        if any(k in low for k in ("meeting", "會議", "例會", "討論", "同步")):
            return "會議追蹤"
        if any(k in low for k in ("design", "ui", "ux", "設計", "畫面", "介面")):
            return "介面設計"
        if any(k in low for k in ("deploy", "release", "上線", "發布", "測試", "qa")):
            return "品質與發布"
        return "專案執行"
    if mode_norm == "translate":
        return f"[EN] {context_str[:72]}"
    if mode_norm == "extract_keywords":
        parts = [p for p in context_str.replace("，", " ").replace(",", " ").split() if len(p) >= 2]
        kws = parts[:3] if parts else [row_title or "待追蹤"]
        return "、".join(kws)
    # Default: summarize
    status = row_cells.get("Status") or row_cells.get("狀態") or ""
    suffix = f"（{status}）" if status else ""
    snippet = context_str[:42] + ("…" if len(context_str) > 42 else "")
    return f"摘要：{snippet}{suffix}"


@router.post("/api/databases/{db_id}/ai-autofill")
def run_ai_autofill(db_id: str, request: Request, body: dict[str, Any]) -> dict[str, Any]:
    svc = _svc(request)
    col_ref = str(body.get("column_id") or body.get("column") or "").strip()
    target_row_id = body.get("row_id")
    only_empty = bool(body.get("only_empty", False))

    db = svc.db_store.get_database(db_id)
    schema = db["schema"]
    cols = schema.get("columns") or []
    col = next((c for c in cols if c["id"] == col_ref or c["name"] == col_ref), None)
    if col is None:
        raise ValidationError(f"Column not found: {col_ref}")

    cfg = col.get("config") or {}
    mode = str(body.get("mode") or cfg.get("mode") or "summarize")
    prompt = str(body.get("prompt") or cfg.get("prompt") or "")
    src_col_ref = str(body.get("source_column") or cfg.get("source_column") or "")
    src_col = next((c for c in cols if c["id"] == src_col_ref or c["name"] == src_col_ref), None)

    updated: list[dict[str, Any]] = []
    for row in db["rows"]:
        if target_row_id and row["id"] != target_row_id:
            continue
        cur_val = str(row["cells"].get(col["name"], "") or "").strip()
        if only_empty and cur_val:
            continue
        src_text = (
            str(row["cells"].get(src_col["name"], "") or "")
            if src_col is not None
            else " | ".join(
                f"{k}: {v}"
                for k, v in row["cells"].items()
                if k != col["name"] and str(v).strip()
            )
        )
        generated = _generate_autofill_text(
            svc,
            mode=mode,
            prompt=prompt,
            row_title=row["title"],
            source_text=src_text,
            row_cells=row["cells"],
        )
        saved = svc.db_store.update_row(
            db_id,
            row["id"],
            cells={col["name"]: generated},
            actor="openjarvis",
            _skip_automations=True,
        )
        updated.append({"row_id": row["id"], "value": generated, "row": saved})

    return {"database_id": db_id, "column": col["name"], "updated_count": len(updated), "items": updated}


# ---------------------------------------------------------------------------
# 5. Meeting One-Click Follow-Up Table Export (L46)
#    "前次例會提醒及追蹤事項" -> Markdown / DOCX / PPTX
# ---------------------------------------------------------------------------


def _build_followup_rows(meeting: dict[str, Any]) -> list[dict[str, str]]:
    items = meeting.get("action_items") or []
    rows: list[dict[str, str]] = []
    for idx, item in enumerate(items, start=1):
        status = "已入表追蹤" if item.get("exported_row_id") else (item.get("status") or "待追蹤")
        note = f"對應任務 {item['exported_row_id']}" if item.get("exported_row_id") else (item.get("note") or "請於下次例會回報進度")
        rows.append(
            {
                "no": str(idx),
                "title": str(item.get("title") or "").strip() or "未命名追蹤事項",
                "assignee": str(item.get("assignee") or "待指派").strip(),
                "due_date": str(item.get("due_date") or "下次例會前").strip(),
                "status": str(status),
                "note": str(note),
            }
        )
    if not rows:
        rows.append(
            {
                "no": "1",
                "title": "本次會議尚無新增待辦追蹤事項",
                "assignee": "-",
                "due_date": "-",
                "status": "無",
                "note": "可先執行 AI 轉錄與摘要萃取待辦",
            }
        )
    return rows


@router.get("/api/meetings/{meeting_id}/export/followup")
def export_meeting_followup(
    meeting_id: str,
    request: Request,
    format: str = Query("md", pattern="^(md|docx|pptx)$"),
) -> Response:
    svc = _svc(request)
    meeting = svc.meeting_service.get_meeting(meeting_id)
    title = str(meeting.get("title") or meeting_id)
    date_str = str(meeting.get("date") or "")
    doc_heading = f"前次例會提醒及追蹤事項 — {title}"
    headers = ["項次", "追蹤事項", "負責人", "期限", "狀態", "備註 / 進度"]
    f_rows = _build_followup_rows(meeting)
    base_filename = f"前次例會提醒及追蹤事項_{date_str}_{title}".strip("_")

    if format == "md":
        lines = [
            f"# {doc_heading}",
            "",
            f"- **會議日期**：{date_str or '未指定'}",
            f"- **追蹤項數**：{len(meeting.get('action_items') or [])} 項",
            "",
            "| " + " | ".join(headers) + " |",
            "| " + " | ".join(["---"] * len(headers)) + " |",
        ]
        for r in f_rows:
            vals = [
                r["no"],
                r["title"].replace("|", "\\|"),
                r["assignee"].replace("|", "\\|"),
                r["due_date"].replace("|", "\\|"),
                r["status"].replace("|", "\\|"),
                r["note"].replace("|", "\\|"),
            ]
            lines.append("| " + " | ".join(vals) + " |")
        summary_md = str(meeting.get("summary_md") or "").strip()
        if summary_md:
            lines.extend(["", "## 會議重點備忘", "", summary_md])
        return Response(
            content=("\n".join(lines) + "\n").encode("utf-8"),
            media_type="text/markdown; charset=utf-8",
            headers={"Content-Disposition": _content_disposition(f"{base_filename}.md")},
        )

    if format == "docx":
        doc = DocxDocument()
        doc.add_heading(doc_heading, level=1)
        doc.add_paragraph(f"會議日期：{date_str or '未指定'}　|　追蹤項數：{len(meeting.get('action_items') or [])} 項")

        tbl = doc.add_table(rows=len(f_rows) + 1, cols=len(headers))
        tbl.style = "Table Grid"
        for c_i, h in enumerate(headers):
            cell = tbl.cell(0, c_i)
            cell.text = h
            shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="F3EFE8"/>')
            cell._tc.get_or_add_tcPr().append(shading)
        for r_i, r in enumerate(f_rows, start=1):
            vals = [r["no"], r["title"], r["assignee"], r["due_date"], r["status"], r["note"]]
            for c_i, v in enumerate(vals):
                tbl.cell(r_i, c_i).text = v

        summary_md = str(meeting.get("summary_md") or "").strip()
        if summary_md:
            doc.add_heading("會議重點備忘", level=2)
            for ln in summary_md.splitlines():
                if ln.strip():
                    doc.add_paragraph(ln.strip())

        buf = io.BytesIO()
        doc.save(buf)
        return Response(
            content=buf.getvalue(),
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": _content_disposition(f"{base_filename}.docx")},
        )

    # PPTX slide export (16:9 MUJI styled table)
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    slide = prs.slides.add_slide(prs.slide_layouts[5])
    if slide.shapes.title:
        slide.shapes.title.text = f"前次例會提醒及追蹤事項｜{title} ({date_str})"
        for p in slide.shapes.title.text_frame.paragraphs:
            p.font.size = Pt(24)
            p.font.bold = True
            p.font.color.rgb = RGBColor(0x2B, 0x26, 0x23)

    visible_rows = f_rows[:12]
    table_shape = slide.shapes.add_table(
        len(visible_rows) + 1,
        len(headers),
        Inches(0.55),
        Inches(1.35),
        Inches(12.23),
        Inches(5.5),
    )
    tbl = table_shape.table
    col_widths = [Inches(0.75), Inches(4.5), Inches(1.45), Inches(1.45), Inches(1.35), Inches(2.73)]
    for i, w in enumerate(col_widths):
        tbl.columns[i].width = w

    for c_i, h in enumerate(headers):
        cell = tbl.cell(0, c_i)
        cell.text = h
        cell.fill.solid()
        cell.fill.fore_color.rgb = RGBColor(0x7F, 0x00, 0x19)
        for p in cell.text_frame.paragraphs:
            p.font.size = Pt(12)
            p.font.bold = True
            p.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF)

    for r_i, r in enumerate(visible_rows, start=1):
        vals = [r["no"], r["title"], r["assignee"], r["due_date"], r["status"], r["note"]]
        bg = RGBColor(0xFA, 0xF8, 0xF4) if r_i % 2 == 1 else RGBColor(0xF3, 0xEF, 0xE8)
        for c_i, v in enumerate(vals):
            cell = tbl.cell(r_i, c_i)
            cell.text = v
            cell.fill.solid()
            cell.fill.fore_color.rgb = bg
            for p in cell.text_frame.paragraphs:
                p.font.size = Pt(11)
                p.font.color.rgb = RGBColor(0x2B, 0x26, 0x23)

    buf = io.BytesIO()
    prs.save(buf)
    return Response(
        content=buf.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
        headers={"Content-Disposition": _content_disposition(f"{base_filename}.pptx")},
    )
