"""Speaker-diarized transcription, glossary alias normalization, and transcript Markdown builder."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from ..storage.markdown import now_iso

DEFAULT_DIARIZED_FIXTURE = (
    Path(__file__).resolve().parents[3]
    / "tests"
    / "fixtures"
    / "ai"
    / "mock_diarized_transcript.json"
)
DEFAULT_MOCK_RESPONSES = (
    Path(__file__).resolve().parents[3]
    / "tests"
    / "fixtures"
    / "ai"
    / "mock_openjarvis_responses.json"
)


def _fmt_hhmmss(sec: float) -> str:
    total = max(0, int(round(sec)))
    h = total // 3600
    m = (total % 3600) // 60
    s = total % 60
    return f"{h:02d}:{m:02d}:{s:02d}"


def apply_glossary_to_text(text: str, glossary: dict[str, Any] | None) -> str:
    if not text or not glossary:
        return text
    out = text
    for member in glossary.get("members", []):
        canonical = str(member.get("name") or "").strip()
        if not canonical:
            continue
        for alias in member.get("aliases", []):
            alias_s = str(alias).strip()
            if alias_s and alias_s != canonical:
                out = re.sub(re.escape(alias_s), canonical, out, flags=re.IGNORECASE)
    for term_obj in glossary.get("terms", []):
        canonical = str(term_obj.get("term") or "").strip()
        if not canonical:
            continue
        for alias in term_obj.get("aliases", []):
            alias_s = str(alias).strip()
            if alias_s and alias_s != canonical:
                out = re.sub(re.escape(alias_s), canonical, out, flags=re.IGNORECASE)
    return out


def format_transcript_markdown(meta: dict[str, Any]) -> str:
    """Render canonical meetings/<slug>/transcript.md per §4."""
    fm_lines = [
        "---",
        f"id: {meta['id']}",
        f'title: "{str(meta.get("title") or "").replace(chr(34), chr(39))}"',
        f'date: "{meta.get("date") or ""}"',
        f"glossary_id: {meta.get('glossary_id') or 'null'}",
        f"duration_sec: {float(meta.get('duration_sec') or 0.0)}",
        f"status: {meta.get('status') or 'idle'}",
        "---",
        "",
    ]

    sections: list[str] = ["\n".join(fm_lines)]
    summary_md = str(meta.get("summary_md") or "").strip()
    sections.append("## 會議摘要\n\n" + (summary_md if summary_md else "_尚無摘要_"))

    action_items = meta.get("action_items") or []
    if action_items:
        ai_lines = []
        for item in action_items:
            mark = "x" if str(item.get("status", "")).lower() in ("done", "已完成") else " "
            assignee = f" (@{item['assignee']})" if item.get("assignee") else ""
            due = f" [Due: {item['due_date']}]" if item.get("due_date") else ""
            ai_lines.append(f"- [{mark}] {item.get('title', '')}{assignee}{due}")
        sections.append("## 待辦事項\n\n" + "\n".join(ai_lines))
    else:
        sections.append("## 待辦事項\n\n_尚無待辦事項_")

    segments = meta.get("segments") or []
    if segments:
        seg_lines = []
        for seg in segments:
            start_s = _fmt_hhmmss(float(seg.get("start_sec") or 0.0))
            end_s = _fmt_hhmmss(float(seg.get("end_sec") or 0.0))
            spk = seg.get("speaker") or "Speaker"
            txt = seg.get("text") or ""
            seg_lines.append(f"**[{start_s} - {end_s}] {spk}:** {txt}")
        sections.append("## 逐字稿\n\n" + "\n\n".join(seg_lines))
    else:
        sections.append("## 逐字稿\n\n_尚未轉錄_")

    return "\n\n".join(sections) + "\n"


def run_mock_diarization(
    glossary: dict[str, Any] | None = None,
    fixture_path: Path | None = None,
) -> dict[str, Any]:
    path = fixture_path or DEFAULT_DIARIZED_FIXTURE
    data = json.loads(path.read_text(encoding="utf-8"))
    speakers = [dict(s) for s in data.get("speakers", [])]
    segments = []
    for seg in data.get("segments", []):
        s_copy = dict(seg)
        s_copy["text"] = apply_glossary_to_text(str(s_copy.get("text") or ""), glossary)
        s_copy["speaker"] = apply_glossary_to_text(str(s_copy.get("speaker") or ""), glossary)
        segments.append(s_copy)
    action_items = []
    for act in data.get("action_items", []):
        a_copy = dict(act)
        a_copy["title"] = apply_glossary_to_text(str(a_copy.get("title") or ""), glossary)
        action_items.append(a_copy)
    return {
        "speakers": speakers,
        "segments": segments,
        "summary_md": apply_glossary_to_text(str(data.get("summary_md") or ""), glossary),
        "action_items": action_items,
        "updated_at": now_iso(),
    }


def run_mock_summary(
    segments: list[dict[str, Any]],
    glossary: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if DEFAULT_MOCK_RESPONSES.is_file():
        data = json.loads(DEFAULT_MOCK_RESPONSES.read_text(encoding="utf-8"))
        if "summary_action_items" in data:
            block = data["summary_action_items"]
            items = []
            for a in block.get("action_items", []):
                ac = dict(a)
                ac.setdefault("exported_row_id", None)
                items.append(ac)
            return {
                "summary_md": apply_glossary_to_text(str(block.get("summary_md") or ""), glossary),
                "action_items": items,
            }
    joined = " ".join(str(s.get("text") or "") for s in segments[:3])
    return {
        "summary_md": f"## Meeting Summary\n- {joined[:160] or 'Recorded meeting discussion.'}",
        "action_items": [
            {
                "id": "act_auto_1",
                "title": "Follow up on meeting action items",
                "assignee": "",
                "due_date": "",
                "status": "Todo",
                "exported_row_id": None,
            }
        ],
    }
