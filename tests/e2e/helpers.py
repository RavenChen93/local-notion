"""Shared synchronous helpers for Local Notion+ opaque-box E2E tests."""

from __future__ import annotations

import shutil
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, TypeVar

import httpx
from docx import Document as DocxDocument
from openpyxl import Workbook
from pptx import Presentation
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from websockets.sync.client import ClientConnection, connect as ws_connect

REPO_ROOT = Path(__file__).resolve().parents[2]
FIXTURES_DIR = REPO_ROOT / "tests" / "fixtures"
VAULT_FIXTURE_DIR = FIXTURES_DIR / "vault"
MOUNT_FIXTURE_DIR = FIXTURES_DIR / "mounted_sample"
AUDIO_FIXTURE_WAV = FIXTURES_DIR / "audio" / "meeting_sample.wav"

T = TypeVar("T")


def seed_vault_from_fixtures(vault_dir: Path) -> Path:
    """Copy tests/fixtures/vault into an isolated temp vault directory."""
    if vault_dir.exists():
        shutil.rmtree(vault_dir)
    shutil.copytree(VAULT_FIXTURE_DIR, vault_dir)
    return vault_dir


def seed_mount_from_fixtures(mount_dir: Path) -> Path:
    """Copy tests/fixtures/mounted_sample into an isolated temp mount directory."""
    if mount_dir.exists():
        shutil.rmtree(mount_dir)
    shutil.copytree(MOUNT_FIXTURE_DIR, mount_dir)
    return mount_dir


def _pdf_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def create_sample_pdf(path: Path, text: str) -> Path:
    """Create a minimal readable PDF with embedded Helvetica text using pypdf."""
    path.parent.mkdir(parents=True, exist_ok=True)
    writer = PdfWriter()
    page = writer.add_blank_page(width=612, height=792)

    font_dict = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    font_ref = writer._add_object(font_dict)
    resources = DictionaryObject(
        {
            NameObject("/Font"): DictionaryObject({NameObject("/F1"): font_ref}),
        }
    )
    page[NameObject("/Resources")] = resources

    stream = DecodedStreamObject()
    stream.set_data(f"BT /F1 12 Tf 72 720 Td ({_pdf_escape(text)}) Tj ET".encode("latin-1"))
    content_ref = writer._add_object(stream)
    page[NameObject("/Contents")] = content_ref

    with path.open("wb") as fh:
        writer.write(fh)
    return path


def create_sample_docx(
    path: Path,
    paragraphs: list[str],
    table_rows: list[list[str]] | None = None,
) -> Path:
    """Create a valid .docx file with paragraphs and optional table cells."""
    path.parent.mkdir(parents=True, exist_ok=True)
    doc = DocxDocument()
    for para in paragraphs:
        doc.add_paragraph(para)
    if table_rows:
        cols = max(len(r) for r in table_rows)
        table = doc.add_table(rows=len(table_rows), cols=cols)
        for r_idx, row in enumerate(table_rows):
            for c_idx, val in enumerate(row):
                table.cell(r_idx, c_idx).text = val
    doc.save(str(path))
    return path


def create_sample_xlsx(
    path: Path,
    sheet_name: str,
    rows: list[list[Any]],
) -> Path:
    """Create a valid .xlsx workbook with one sheet and cell rows."""
    path.parent.mkdir(parents=True, exist_ok=True)
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name
    for row in rows:
        ws.append(row)
    wb.save(str(path))
    wb.close()
    return path


def create_sample_pptx(
    path: Path,
    title: str,
    body: str,
    notes: str = "",
) -> Path:
    """Create a valid .pptx presentation with slide text and optional speaker notes."""
    path.parent.mkdir(parents=True, exist_ok=True)
    prs = Presentation()
    layout = prs.slide_layouts[1]
    slide = prs.slides.add_slide(layout)
    slide.shapes.title.text = title
    slide.placeholders[1].text = body
    if notes:
        slide.notes_slide.notes_text_frame.text = notes
    prs.save(str(path))
    return path


def assert_error_envelope(
    response: httpx.Response,
    expected_status: int | tuple[int, ...],
    expected_code: str | None = None,
) -> dict[str, Any]:
    """Assert HTTP status and standard {"error": {"code", "message", "details"}} JSON."""
    if isinstance(expected_status, tuple):
        assert response.status_code in expected_status, (
            f"Expected status in {expected_status}, got {response.status_code}: {response.text}"
        )
    else:
        assert response.status_code == expected_status, (
            f"Expected status {expected_status}, got {response.status_code}: {response.text}"
        )

    payload = response.json()
    assert isinstance(payload, dict), f"Expected JSON dict, got {type(payload)}"
    assert "error" in payload, f"Missing 'error' key in response: {payload}"
    err = payload["error"]
    assert isinstance(err, dict), f"Expected 'error' to be dict: {payload}"
    assert isinstance(err.get("code"), str) and err["code"], f"Invalid error.code: {err}"
    assert isinstance(err.get("message"), str) and err["message"], f"Invalid error.message: {err}"
    assert isinstance(err.get("details"), dict), f"Invalid error.details: {err}"
    if expected_code is not None:
        assert err["code"] == expected_code, (
            f"Expected error.code={expected_code!r}, got {err['code']!r}: {err}"
        )
    return err


def wait_until(
    predicate: Callable[[], T | None],
    *,
    timeout: float = 5.0,
    interval: float = 0.1,
    description: str = "condition",
) -> T:
    """Poll predicate() until truthy/non-None or raise TimeoutError."""
    deadline = time.monotonic() + timeout
    last_exc: Exception | None = None
    while time.monotonic() < deadline:
        try:
            result = predicate()
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            result = None
        if result:
            return result
        time.sleep(interval)
    if last_exc is not None:
        raise TimeoutError(f"Timed out waiting for {description}: {last_exc}") from last_exc
    raise TimeoutError(f"Timed out waiting for {description}")


@contextmanager
def ws_events_session(
    ws_url: str,
    *,
    open_timeout: float = 5.0,
) -> Iterator[ClientConnection]:
    """Synchronously connect to a WebSocket endpoint and close cleanly on exit."""
    with ws_connect(ws_url, open_timeout=open_timeout, close_timeout=2.0) as conn:
        yield conn


def collect_ws_events(
    ws: ClientConnection,
    *,
    timeout: float = 2.5,
    max_events: int = 20,
    stop_on: Callable[[dict[str, Any]], bool] | None = None,
) -> list[dict[str, Any]]:
    """Collect JSON WebSocket frames until timeout, max_events, or stop_on matches."""
    import json

    events: list[dict[str, Any]] = []
    deadline = time.monotonic() + timeout
    while len(events) < max_events:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        try:
            raw = ws.recv(timeout=min(remaining, 0.5))
        except TimeoutError:
            continue
        if isinstance(raw, bytes):
            raw = raw.decode("utf-8")
        frame = json.loads(raw)
        events.append(frame)
        if stop_on is not None and stop_on(frame):
            break
    return events


def _text_run(text: str, marks: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    return {"type": "text", "text": text, "marks": marks or []}


def all_20_block_types_payload() -> list[dict[str, Any]]:
    """Return canonical Block JSON objects covering all 20 Phase 1 block types (§2.3)."""
    child_para = {
        "id": "blk_child_1",
        "type": "paragraph",
        "props": {},
        "content": [_text_run("Nested child content")],
        "children": [],
    }
    return [
        {
            "id": "blk_p",
            "type": "paragraph",
            "props": {},
            "content": [_text_run("Paragraph block body")],
            "children": [],
        },
        {
            "id": "blk_h1",
            "type": "heading_1",
            "props": {},
            "content": [_text_run("Heading One")],
            "children": [],
        },
        {
            "id": "blk_h2",
            "type": "heading_2",
            "props": {},
            "content": [_text_run("Heading Two")],
            "children": [],
        },
        {
            "id": "blk_h3",
            "type": "heading_3",
            "props": {},
            "content": [_text_run("Heading Three")],
            "children": [],
        },
        {
            "id": "blk_th1",
            "type": "toggle_heading_1",
            "props": {"collapsed": False},
            "content": [_text_run("Toggle Heading One")],
            "children": [child_para],
        },
        {
            "id": "blk_th2",
            "type": "toggle_heading_2",
            "props": {"collapsed": False},
            "content": [_text_run("Toggle Heading Two")],
            "children": [],
        },
        {
            "id": "blk_th3",
            "type": "toggle_heading_3",
            "props": {"collapsed": True},
            "content": [_text_run("Toggle Heading Three")],
            "children": [],
        },
        {
            "id": "blk_bl",
            "type": "bulleted_list",
            "props": {},
            "content": [_text_run("Bulleted item")],
            "children": [],
        },
        {
            "id": "blk_nl",
            "type": "numbered_list",
            "props": {},
            "content": [_text_run("Numbered item")],
            "children": [],
        },
        {
            "id": "blk_todo",
            "type": "to_do",
            "props": {"checked": True},
            "content": [_text_run("Completed task")],
            "children": [],
        },
        {
            "id": "blk_toggle",
            "type": "toggle",
            "props": {"collapsed": False},
            "content": [_text_run("Toggle summary")],
            "children": [
                {
                    "id": "blk_toggle_child",
                    "type": "paragraph",
                    "props": {},
                    "content": [_text_run("Inside toggle")],
                    "children": [],
                }
            ],
        },
        {
            "id": "blk_quote",
            "type": "quote",
            "props": {},
            "content": [_text_run("Quoted wisdom")],
            "children": [],
        },
        {
            "id": "blk_callout",
            "type": "callout",
            "props": {"icon": "💡", "bg_color": "amber"},
            "content": [_text_run("Callout note")],
            "children": [],
        },
        {
            "id": "blk_divider",
            "type": "divider",
            "props": {},
            "content": [],
            "children": [],
        },
        {
            "id": "blk_code",
            "type": "code",
            "props": {"language": "python", "caption": "health.py", "wrap": True, "show_line_numbers": True},
            "content": [_text_run("print('hello')")],
            "children": [],
        },
        {
            "id": "blk_mermaid",
            "type": "mermaid",
            "props": {"view_mode": "split", "caption": "flow"},
            "content": [_text_run("flowchart LR\n  A --> B")],
            "children": [],
        },
        {
            "id": "blk_image",
            "type": "image",
            "props": {"src": "../attachments/sample.png", "caption": "Diagram", "width": 640, "align": "center"},
            "content": [],
            "children": [],
        },
        {
            "id": "blk_file",
            "type": "file",
            "props": {"src": "../attachments/spec.pdf", "name": "spec.pdf", "mime": "application/pdf", "size": 1024, "caption": ""},
            "content": [],
            "children": [],
        },
        {
            "id": "blk_audio",
            "type": "audio",
            "props": {"src": "../meetings/2026-12-01_sync/audio.wav", "title": "Sync Audio", "duration_sec": 18},
            "content": [],
            "children": [],
        },
        {
            "id": "blk_video",
            "type": "video",
            "props": {"src": "../attachments/demo.mp4", "title": "Demo Video", "width": 720},
            "content": [],
            "children": [],
        },
    ]


def all_11_inline_marks_payload() -> list[dict[str, Any]]:
    """Return Block JSON covering all 11 inline marks and mentions (§2.4)."""
    return [
        {
            "id": "blk_marks",
            "type": "paragraph",
            "props": {},
            "content": [
                _text_run("bold", [{"type": "bold"}]),
                _text_run(" "),
                _text_run("italic", [{"type": "italic"}]),
                _text_run(" "),
                _text_run("underline", [{"type": "underline"}]),
                _text_run(" "),
                _text_run("strike", [{"type": "strikethrough"}]),
                _text_run(" "),
                _text_run("inline_code", [{"type": "code"}]),
                _text_run(" "),
                _text_run("colored", [{"type": "color", "value": "red"}]),
                _text_run(" "),
                _text_run("highlighted", [{"type": "bg_color", "value": "yellow"}]),
                _text_run(" "),
                _text_run("docs", [{"type": "link", "href": "https://example.local/docs"}]),
                _text_run(" "),
                {
                    "type": "page_mention",
                    "title": "Project Overview",
                    "page_id": "page_overview",
                },
                _text_run(" "),
                {
                    "type": "date_mention",
                    "label": "2026-12-01",
                    "date": "2026-12-01",
                    "remind": None,
                },
                _text_run(" 🚀"),
            ],
            "children": [],
        }
    ]


def all_11_db_property_columns() -> list[dict[str, Any]]:
    """Return column definitions covering all 11 Phase 1 database property types (§3.2)."""
    return [
        {"id": "col_title", "name": "Title", "type": "text", "width": 240, "config": {}},
        {
            "id": "col_budget",
            "name": "Budget",
            "type": "number",
            "width": 120,
            "config": {"format": "currency", "currency": "TWD", "precision": 0},
        },
        {
            "id": "col_category",
            "name": "Category",
            "type": "select",
            "width": 130,
            "config": {"options": [{"id": "opt_eng", "name": "Engineering", "color": "blue"}]},
        },
        {
            "id": "col_tags",
            "name": "Tags",
            "type": "multi_select",
            "width": 160,
            "config": {
                "options": [
                    {"id": "opt_fe", "name": "Frontend", "color": "purple"},
                    {"id": "opt_be", "name": "Backend", "color": "green"},
                ]
            },
        },
        {
            "id": "col_status",
            "name": "Status",
            "type": "status",
            "width": 140,
            "config": {
                "groups": {
                    "todo": [{"id": "st_todo", "name": "Todo", "color": "gray"}],
                    "in_progress": [{"id": "st_prog", "name": "In Progress", "color": "blue"}],
                    "complete": [{"id": "st_done", "name": "Done", "color": "green"}],
                }
            },
        },
        {"id": "col_due", "name": "Due Date", "type": "date", "width": 140, "config": {}},
        {"id": "col_approved", "name": "Approved", "type": "checkbox", "width": 90, "config": {}},
        {"id": "col_link", "name": "Spec URL", "type": "url", "width": 180, "config": {}},
        {"id": "col_owner_email", "name": "Owner Email", "type": "email", "width": 180, "config": {}},
        {"id": "col_owner_phone", "name": "Owner Phone", "width": 140, "type": "phone", "config": {}},
        {"id": "col_files", "name": "Attachments", "type": "files", "width": 180, "config": {}},
    ]
