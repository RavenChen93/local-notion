"""Markdown + YAML frontmatter <-> Block JSON codec (docs/storage-sync-contract.md §2).

Design rules
- Any valid GFM file parses; unknown/malformed ``<!-- ln:block {...} -->`` comments are ignored.
- ``serialize(parse(x))`` is stable: ``parse(serialize(blocks)) == blocks`` for blocks produced
  by this module or by the app (ids included).
- A ``ln:block`` comment is only emitted when plain Markdown cannot carry the information
  (non-default props, media blocks, empty paragraphs, or a block id that differs from the
  deterministic id a plain re-parse would assign).

Known limitation: literal ``*``/``_``/``~~``/``<u>`` characters inside text are not escaped.
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from typing import Any

import yaml

MARK_ORDER: tuple[str, ...] = (
    "link",
    "bold",
    "italic",
    "strikethrough",
    "underline",
    "color",
    "bg_color",
    "code",
)
_MARK_RANK = {name: i for i, name in enumerate(MARK_ORDER)}

FRONTMATTER_DEFAULTS: dict[str, Any] = {
    "id": None,
    "title": None,
    "icon": None,
    "cover": None,
    "tags": [],
    "font": "sans",
    "small_text": False,
    "full_width": False,
    "locked": False,
    "is_favorite": False,
    "parent_id": None,
    "order": 0,
    "created_at": None,
    "updated_at": None,
}

LIST_TYPES = ("bulleted_list", "numbered_list", "to_do")
TOGGLE_TYPES = ("toggle", "toggle_heading_1", "toggle_heading_2", "toggle_heading_3")


# ----------------------------------------------------------------------------------------
# Inline
# ----------------------------------------------------------------------------------------

_INLINE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("code", re.compile(r"(?<!`)(`+)(?!`)([^\n]+?)(?<!`)\1(?!`)")),
    ("page_mention", re.compile(r"\[@([^\]\n]+)\]\(ln://page/([^)\s]+)\)")),
    (
        "date_mention",
        re.compile(r"\[@([^\]\n]+)\]\(ln://date/([^)?\s]+)(?:\?remind=([^)\s]+))?\)"),
    ),
    ("wikilink", re.compile(r"\[\[([^\]\n]+)\]\]")),
    ("link", re.compile(r"\[([^\]\n]+)\]\(([^)\s]+)\)")),
    ("bold", re.compile(r"\*\*(?=\S)(.+?)(?<=\S)\*\*", re.S)),
    ("strikethrough", re.compile(r"~~(.+?)~~", re.S)),
    ("underline", re.compile(r"<u>(.+?)</u>", re.S)),
    ("italic", re.compile(r"(?<![A-Za-z0-9*])\*(?![\s*])(.+?)(?<![\s*])\*(?![A-Za-z0-9*])", re.S)),
    ("italic", re.compile(r"(?<![A-Za-z0-9_])_(?![\s_])(.+?)(?<![\s_])_(?![A-Za-z0-9_])", re.S)),
]
_SPAN_RANK = 8  # After underline (7), before italic (8/9 -> 9/10 when compared)
_RE_SPAN_OPEN = re.compile(
    r'<span\s+data-(color|bg)="([\w-]+)"(?:\s+data-(color|bg)="([\w-]+)")?\s*>'
)
_RE_SPAN_TOKEN = re.compile(
    r"(?<!`)(`+)(?!`)[^\n]+?(?<!`)\1(?!`)|<span\b[^>]*>|</span>"
)


def _find_next_span(
    text: str, pos: int
) -> tuple[int, int, int, int, list[dict[str, Any]]] | None:
    """Find the earliest balanced <span data-color/data-bg=...>...</span > from pos."""
    search_pos = pos
    while search_pos < len(text):
        open_m = _RE_SPAN_OPEN.search(text, search_pos)
        if open_m is None:
            return None
        depth = 1
        end_inner = -1
        end_outer = -1
        for tok_m in _RE_SPAN_TOKEN.finditer(text, open_m.end()):
            tok = tok_m.group(0)
            if tok.startswith("`"):
                continue
            if tok == "</span>":
                depth -= 1
                if depth == 0:
                    end_inner = tok_m.start()
                    end_outer = tok_m.end()
                    break
            else:
                depth += 1
        if end_outer != -1 and end_inner > open_m.end():
            span_marks: list[dict[str, Any]] = []
            for k_idx, v_idx in ((1, 2), (3, 4)):
                attr = open_m.group(k_idx)
                val = open_m.group(v_idx)
                if attr and val:
                    span_marks.append(
                        {"type": "color" if attr == "color" else "bg_color", "value": val}
                    )
            return (open_m.start(), end_outer, open_m.end(), end_inner, span_marks)
        search_pos = open_m.end()
    return None


def _mark_sort_key(mark: dict[str, Any]) -> int:
    return _MARK_RANK.get(mark["type"], 99)


def _with_mark(marks: list[dict[str, Any]], new: dict[str, Any]) -> list[dict[str, Any]]:
    merged = [m for m in marks if m != new]
    merged.append(new)
    return sorted(merged, key=_mark_sort_key)


def _text_seg(text: str, marks: list[dict[str, Any]]) -> dict[str, Any]:
    return {"type": "text", "text": text, "marks": [dict(m) for m in marks]}


def _parse_inline_raw(text: str, marks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    pos = 0
    while pos < len(text):
        best_pat: tuple[str, re.Match[str], int] | None = None
        for idx, (kind, pat) in enumerate(_INLINE_PATTERNS):
            rank = idx if idx < _SPAN_RANK else idx + 1
            m = pat.search(text, pos)
            if m is not None and (
                best_pat is None or (m.start(), rank) < (best_pat[1].start(), best_pat[2])
            ):
                best_pat = (kind, m, rank)

        span_hit = _find_next_span(text, pos)
        use_span = span_hit is not None and (
            best_pat is None or (span_hit[0], _SPAN_RANK) < (best_pat[1].start(), best_pat[2])
        )

        if not use_span and best_pat is None:
            break

        if use_span:
            assert span_hit is not None
            s_start, s_end, inner_start, inner_end, span_marks = span_hit
            if s_start > pos:
                out.append(_text_seg(text[pos:s_start], marks))
            new_marks = list(marks)
            for sm in span_marks:
                new_marks = _with_mark(new_marks, sm)
            out.extend(_parse_inline_raw(text[inner_start:inner_end], new_marks))
            pos = s_end
            continue

        assert best_pat is not None
        kind, m, _ = best_pat
        if m.start() > pos:
            out.append(_text_seg(text[pos : m.start()], marks))
        if kind == "code":
            code_text = m.group(2)
            if (
                len(m.group(1)) > 1
                and len(code_text) >= 2
                and code_text.startswith(" ")
                and code_text.endswith(" ")
                and code_text.strip(" ") != ""
            ):
                code_text = code_text[1:-1]
            out.append(_text_seg(code_text, _with_mark(marks, {"type": "code"})))
        elif kind == "page_mention":
            out.append(
                {"type": "page_mention", "title": m.group(1), "page_id": m.group(2)}
            )
        elif kind == "date_mention":
            out.append(
                {
                    "type": "date_mention",
                    "label": m.group(1),
                    "date": m.group(2),
                    "remind": m.group(3),
                }
            )
        elif kind == "wikilink":
            out.append({"type": "page_mention", "title": m.group(1), "page_id": None})
        elif kind == "link":
            out.extend(
                _parse_inline_raw(
                    m.group(1), _with_mark(marks, {"type": "link", "href": m.group(2)})
                )
            )
        else:  # bold / italic / strikethrough / underline
            out.extend(_parse_inline_raw(m.group(1), _with_mark(marks, {"type": kind})))
        pos = m.end()
    if pos < len(text):
        out.append(_text_seg(text[pos:], marks))
    return out


def _merge_segments(segs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: list[dict[str, Any]] = []
    for seg in segs:
        if seg["type"] == "text":
            if seg["text"] == "":
                continue
            if merged and merged[-1]["type"] == "text" and merged[-1]["marks"] == seg["marks"]:
                merged[-1]["text"] += seg["text"]
                continue
        merged.append(seg)
    return merged


def parse_inline(text: str) -> list[dict[str, Any]]:
    """Parse GFM inline syntax into canonical inline segments."""
    return _merge_segments(_parse_inline_raw(text, []))


def _wrap_marks(text: str, marks: list[dict[str, Any]]) -> str:
    ordered = sorted(marks, key=_mark_sort_key)
    types = {m["type"] for m in ordered}
    result = text
    for mark in reversed(ordered):
        t = mark["type"]
        if t == "code":
            if "`" in result:
                longest = max((len(x) for x in re.findall(r"`+", result)), default=0)
                fence = "`" * (longest + 1)
                if result.startswith(("`", " ")) or result.endswith(("`", " ")):
                    result = f"{fence} {result} {fence}"
                else:
                    result = f"{fence}{result}{fence}"
            else:
                result = f"`{result}`"
        elif t == "bg_color":
            result = f'<span data-bg="{mark["value"]}">{result}</span>'
        elif t == "color":
            result = f'<span data-color="{mark["value"]}">{result}</span>'
        elif t == "underline":
            result = f"<u>{result}</u>"
        elif t == "strikethrough":
            result = f"~~{result}~~"
        elif t == "italic":
            result = f"_{result}_" if "bold" in types else f"*{result}*"
        elif t == "bold":
            result = f"**{result}**"
        elif t == "link":
            result = f"[{result}]({mark['href']})"
    return result


def serialize_inline(content: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for seg in content:
        t = seg.get("type")
        if t == "text":
            parts.append(_wrap_marks(seg.get("text", ""), seg.get("marks", [])))
        elif t == "page_mention":
            if seg.get("page_id"):
                parts.append(f"[@{seg['title']}](ln://page/{seg['page_id']})")
            else:
                parts.append(f"[[{seg['title']}]]")
        elif t == "date_mention":
            remind = f"?remind={seg['remind']}" if seg.get("remind") else ""
            parts.append(f"[@{seg['label']}](ln://date/{seg['date']}{remind})")
    return "".join(parts)


def plain_text(content: list[dict[str, Any]]) -> str:
    out: list[str] = []
    for seg in content:
        t = seg.get("type")
        if t == "text":
            out.append(seg.get("text", ""))
        elif t == "page_mention":
            out.append(seg.get("title", ""))
        elif t == "date_mention":
            out.append(seg.get("label", ""))
    return "".join(out)


# ----------------------------------------------------------------------------------------
# Block parsing
# ----------------------------------------------------------------------------------------

_RE_COMMENT = re.compile(r"^\s*<!--\s*ln:block\s+(\{.*\})\s*-->\s*$")
_RE_FENCE = re.compile(r"^\s*(`{3,})\s*([\w+#.-]*)\s*$")
_RE_HEADING = re.compile(r"^(#{1,3})[ \t]+(.*?)\s*$")
_RE_DIVIDER = re.compile(r"^\s*(?:-{3,}|\*{3,}|_{3,})\s*$")
_RE_TODO = re.compile(r"^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$")
_RE_BULLET = re.compile(r"^(\s*)[-*+]\s+(.*)$")
_RE_NUMBERED = re.compile(r"^(\s*)\d+[.)]\s+(.*)$")
_RE_IMAGE = re.compile(r"^\s*!\[([^\]]*)\]\(([^)\n]*)\)\s*$")
_RE_LINKLINE = re.compile(r"^\s*\[([^\]]*)\]\(([^)\n]*)\)\s*$")
_RE_DETAILS = re.compile(r"^\s*<details(\s+open)?\s*>\s*(?:<summary>(.*)</summary>)?\s*$")
_RE_SUMMARY = re.compile(r"^\s*<summary>(.*)</summary>\s*$")
_RE_QUOTE = re.compile(r"^\s*>")
_RE_CALLOUT = re.compile(r"^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+(\S+))?\s*$")
_MEDIA_EMOJI = re.compile(r"^[\U0001F4CE\U0001F50A\U0001F3AC]\s*")
_RE_MATH_FENCE = re.compile(r"^\s*\$\$\s*$")
_RE_TABLE_SEP = re.compile(
    r"^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$|^\s*\|\s*:?-{2,}:?\s*\|\s*$"
)


def _split_table_row(line: str) -> list[str]:
    s = line.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|") and not s.endswith("\\|"):
        s = s[:-1]
    cells: list[str] = []
    cur: list[str] = []
    esc = False
    for ch in s:
        if esc:
            if ch == "|":
                cur.append("|")
            else:
                cur.append("\\" + ch)
            esc = False
        elif ch == "\\":
            esc = True
        elif ch == "|":
            cells.append("".join(cur).strip().replace("<br>", "\n"))
            cur = []
        else:
            cur.append(ch)
    if esc:
        cur.append("\\")
    cells.append("".join(cur).strip().replace("<br>", "\n"))
    return cells


def _escape_table_cell(val: Any) -> str:
    text = "" if val is None else str(val)
    return text.replace("|", "\\|").replace("\r\n", "\n").replace("\n", "<br>")


def _parse_table_alignments(sep_line: str) -> list[str]:
    parts = _split_table_row(sep_line)
    aligns: list[str] = []
    for p in parts:
        t = p.strip()
        if t.startswith(":") and t.endswith(":"):
            aligns.append("center")
        elif t.endswith(":"):
            aligns.append("right")
        else:
            aligns.append("left")
    return aligns


def _is_table_start(lines: list[str], idx: int) -> bool:
    if idx + 1 >= len(lines):
        return False
    return "|" in lines[idx] and bool(_RE_TABLE_SEP.match(lines[idx + 1]))


def _indent(line: str) -> int:
    return len(line) - len(line.lstrip(" "))


def _meta_for(meta: dict[str, Any] | None, btype: str) -> dict[str, Any]:
    if not meta:
        return {}
    if meta.get("type") in (None, btype):
        return meta
    return {"id": meta.get("id")} if meta.get("id") else {}


def _mk(
    btype: str,
    props: dict[str, Any],
    content: list[dict[str, Any]],
    children: list[dict[str, Any]],
    meta: dict[str, Any] | None,
) -> dict[str, Any]:
    m = _meta_for(meta, btype)
    merged = dict(props)
    for k, v in m.items():
        if k not in ("id", "type"):
            merged[k] = v
    return {
        "id": m.get("id"),
        "type": btype,
        "props": merged,
        "content": content,
        "children": children,
    }


def _is_block_start(line: str) -> bool:
    return bool(
        _RE_COMMENT.match(line)
        or _RE_FENCE.match(line)
        or _RE_DETAILS.match(line)
        or _RE_HEADING.match(line)
        or _RE_DIVIDER.match(line)
        or _RE_QUOTE.match(line)
        or _RE_TODO.match(line)
        or _RE_BULLET.match(line)
        or _RE_NUMBERED.match(line)
        or _RE_IMAGE.match(line)
    )


def _collect_children(lines: list[str], start: int, indent: int) -> tuple[list[str], int]:
    j = start
    child: list[str] = []
    while j < len(lines):
        if lines[j].strip():
            if _indent(lines[j]) > indent:
                child.append(lines[j])
                j += 1
            else:
                break
        else:
            k = j
            while k < len(lines) and not lines[k].strip():
                k += 1
            if k < len(lines) and _indent(lines[k]) > indent:
                child.extend(lines[j:k])
                j = k
            else:
                break
    if child:
        non_blank = [_indent(c) for c in child if c.strip()]
        cut = min(non_blank) if non_blank else 0
        if cut:
            child = [c[cut:] if c.strip() else "" for c in child]
    return child, j


def _text_content(text: str) -> list[dict[str, Any]]:
    return parse_inline(text) if text else []


def _parse_blocks(lines: list[str]) -> list[dict[str, Any]]:
    blocks: list[dict[str, Any]] = []
    pending: dict[str, Any] | None = None
    i = 0
    n = len(lines)

    def flush_empty_paragraph() -> None:
        nonlocal pending
        if not pending:
            return
        ptype = pending.get("type")
        if ptype == "paragraph":
            blocks.append(_mk("paragraph", {}, [], [], pending))
        elif ptype in (
            "toc",
            "synced_block",
            "action_button",
            "bookmark",
            "embed",
            "columns",
            "linked_database",
        ):
            blocks.append(_mk(str(ptype), {}, [], [], pending))
        pending = None

    while i < n:
        line = lines[i]
        if not line.strip():
            flush_empty_paragraph()
            i += 1
            continue

        cm = _RE_COMMENT.match(line)
        if cm:
            flush_empty_paragraph()
            try:
                loaded = json.loads(cm.group(1))
            except (ValueError, TypeError):
                loaded = None
            pending = loaded if isinstance(loaded, dict) else None
            i += 1
            continue

        meta = pending
        pending = None

        if meta and meta.get("type") in (
            "toc",
            "synced_block",
            "action_button",
            "bookmark",
            "embed",
            "columns",
            "linked_database",
        ):
            blocks.append(_mk(str(meta["type"]), {}, [], [], meta))
            # Skip optional human-readable single-line fallback right under comment
            if line.strip() == "[TOC]" or line.strip().startswith(("🔗 ", "🌐 ", "🔘 ", "🔁 ", "📊 ")):
                i += 1
            continue

        if _RE_MATH_FENCE.match(line):
            mbody: list[str] = []
            i += 1
            while i < n and not _RE_MATH_FENCE.match(lines[i]):
                mbody.append(lines[i])
                i += 1
            if i < n:
                i += 1
            latex = "\n".join(mbody)
            content = [_text_seg(latex, [])] if latex else []
            blocks.append(_mk("math", {"latex": latex}, content, [], meta))
            continue

        fm = _RE_FENCE.match(line)
        if fm:
            fence_len = len(fm.group(1))
            lang = fm.group(2)
            body: list[str] = []
            i += 1
            while i < n:
                close = re.match(r"^\s*(`{3,})\s*$", lines[i])
                if close and len(close.group(1)) >= fence_len:
                    break
                body.append(lines[i])
                i += 1
            i += 1  # skip closing fence
            text = "\n".join(body)
            content = [_text_seg(text, [])] if text else []
            if lang.lower() == "mermaid":
                blocks.append(
                    _mk("mermaid", {"view_mode": "split", "caption": ""}, content, [], meta)
                )
            else:
                blocks.append(
                    _mk(
                        "code",
                        {
                            "language": lang,
                            "wrap": True,
                            "show_line_numbers": True,
                            "caption": "",
                        },
                        content,
                        [],
                        meta,
                    )
                )
            continue

        dm = _RE_DETAILS.match(line)
        if dm:
            is_open = bool(dm.group(1))
            summary = dm.group(2)
            i += 1
            if summary is None:
                while i < n and not lines[i].strip():
                    i += 1
                sm = _RE_SUMMARY.match(lines[i]) if i < n else None
                if sm:
                    summary = sm.group(1)
                    i += 1
                else:
                    summary = ""
            depth = 1
            inner: list[str] = []
            while i < n:
                if _RE_DETAILS.match(lines[i]):
                    depth += 1
                elif lines[i].strip() == "</details>":
                    depth -= 1
                    if depth == 0:
                        break
                inner.append(lines[i])
                i += 1
            i += 1  # skip </details>
            hm = re.match(r"^(#{1,3})\s+(.*)$", summary)
            if hm:
                btype = f"toggle_heading_{len(hm.group(1))}"
                title = hm.group(2)
            else:
                btype = "toggle"
                title = summary
            blocks.append(
                _mk(
                    btype,
                    {"collapsed": not is_open},
                    _text_content(title),
                    _parse_blocks(inner),
                    meta,
                )
            )
            continue

        hm = _RE_HEADING.match(line)
        if hm:
            level = len(hm.group(1))
            blocks.append(_mk(f"heading_{level}", {}, _text_content(hm.group(2)), [], meta))
            i += 1
            continue

        if _RE_DIVIDER.match(line):
            blocks.append(_mk("divider", {}, [], [], meta))
            i += 1
            continue

        if _RE_QUOTE.match(line):
            qlines: list[str] = []
            while i < n and _RE_QUOTE.match(lines[i]):
                qlines.append(re.sub(r"^\s*>\s?", "", lines[i]))
                i += 1
            cmatch = _RE_CALLOUT.match(qlines[0].strip()) if qlines else None
            if cmatch:
                body_text = "\n".join(qlines[1:]).strip("\n")
                blocks.append(
                    _mk(
                        "callout",
                        {
                            "kind": cmatch.group(1),
                            "icon": cmatch.group(2),
                            "bg_color": None,
                        },
                        _text_content(body_text),
                        [],
                        meta,
                    )
                )
            else:
                blocks.append(_mk("quote", {}, _text_content("\n".join(qlines)), [], meta))
            continue

        tm = _RE_TODO.match(line)
        if tm:
            ind = len(tm.group(1))
            child_lines, i = _collect_children(lines, i + 1, ind)
            blocks.append(
                _mk(
                    "to_do",
                    {"checked": tm.group(2).lower() == "x"},
                    _text_content(tm.group(3)),
                    _parse_blocks(child_lines),
                    meta,
                )
            )
            continue

        bm = _RE_BULLET.match(line)
        if bm:
            ind = len(bm.group(1))
            child_lines, i = _collect_children(lines, i + 1, ind)
            blocks.append(
                _mk(
                    "bulleted_list",
                    {},
                    _text_content(bm.group(2)),
                    _parse_blocks(child_lines),
                    meta,
                )
            )
            continue

        nm = _RE_NUMBERED.match(line)
        if nm:
            ind = len(nm.group(1))
            child_lines, i = _collect_children(lines, i + 1, ind)
            blocks.append(
                _mk(
                    "numbered_list",
                    {},
                    _text_content(nm.group(2)),
                    _parse_blocks(child_lines),
                    meta,
                )
            )
            continue

        im = _RE_IMAGE.match(line)
        if im:
            blocks.append(
                _mk(
                    "image",
                    {"src": im.group(2), "caption": im.group(1), "width": None, "align": "center"},
                    [],
                    [],
                    meta,
                )
            )
            i += 1
            continue

        lm = _RE_LINKLINE.match(line)
        if lm and meta and meta.get("type") in ("file", "audio", "video"):
            label = _MEDIA_EMOJI.sub("", lm.group(1)).strip()
            btype = meta["type"]
            if btype == "file":
                props = {
                    "name": label,
                    "src": lm.group(2),
                    "mime": None,
                    "size": None,
                    "caption": "",
                }
            elif btype == "audio":
                props = {"title": label, "src": lm.group(2), "duration_sec": None}
            else:
                props = {"title": label, "src": lm.group(2), "width": None}
            blocks.append(_mk(btype, props, [], [], meta))
            i += 1
            continue

        if _is_table_start(lines, i):
            header_cells = _split_table_row(lines[i])
            alignments = _parse_table_alignments(lines[i + 1])
            i += 2
            body_rows: list[list[str]] = []
            while i < n and lines[i].strip() and "|" in lines[i] and not _is_block_start(lines[i]):
                body_rows.append(_split_table_row(lines[i]))
                i += 1
            col_count = max(
                len(header_cells),
                len(alignments),
                *(len(r) for r in body_rows),
            )
            norm_rows: list[list[str]] = []
            for row in [header_cells, *body_rows]:
                norm_rows.append(row + [""] * (col_count - len(row)))
            norm_aligns = (alignments + ["left"] * col_count)[:col_count]
            blocks.append(
                _mk(
                    "table",
                    {
                        "has_header_row": True,
                        "has_header_col": False,
                        "alignments": norm_aligns,
                        "rows": norm_rows,
                        "cell_styles": {},
                        "col_widths": [],
                    },
                    [],
                    [],
                    meta,
                )
            )
            continue

        # paragraph
        plines = [line]
        i += 1
        while (
            i < n
            and lines[i].strip()
            and not _is_block_start(lines[i])
            and not _is_table_start(lines, i)
        ):
            plines.append(lines[i])
            i += 1
        blocks.append(_mk("paragraph", {}, _text_content("\n".join(plines)), [], meta))

    flush_empty_paragraph()
    return blocks


def _block_plain(block: dict[str, Any]) -> str:
    btype = block.get("type")
    props = block.get("props") or {}
    if btype == "table":
        rows = props.get("rows") or []
        return "\n".join(" ".join(str(c) for c in row) for row in rows)
    if btype == "math":
        return str(props.get("latex") or plain_text(block.get("content", [])))
    if btype == "columns":
        cols = props.get("columns") or []
        return "\n".join(str(c) for c in cols)
    if btype == "synced_block":
        return str(props.get("text") or "")
    if btype == "bookmark":
        return " ".join(str(props.get(k) or "") for k in ("title", "description", "url")).strip()
    if btype == "action_button":
        return str(props.get("label") or "")
    return plain_text(block.get("content", []))


def _walk(blocks: list[dict[str, Any]]):
    for b in blocks:
        yield b
        yield from _walk(b.get("children", []))


def _expected_ids(blocks: list[dict[str, Any]]) -> dict[int, str]:
    out: dict[int, str] = {}
    for counter, b in enumerate(_walk(blocks)):
        digest = hashlib.sha1(
            f"{counter}|{b['type']}|{_block_plain(b)}".encode("utf-8")
        ).hexdigest()[:10]
        out[id(b)] = f"blk_{digest}"
    return out


def parse_blocks(body: str) -> list[dict[str, Any]]:
    """Parse a Markdown body into Block JSON (deterministic ids for unmarked blocks)."""
    text = body.replace("\r\n", "\n").replace("\r", "\n").expandtabs(4)
    blocks = _parse_blocks(text.split("\n"))
    expected = _expected_ids(blocks)
    for b in _walk(blocks):
        if not b["id"]:
            b["id"] = expected[id(b)]
    return blocks


# ----------------------------------------------------------------------------------------
# Block serialization
# ----------------------------------------------------------------------------------------


def _comment(
    block: dict[str, Any], extra: dict[str, Any], block_id: str | None = None
) -> str:
    resolved_id = block_id if block_id is not None else block.get("id")
    payload: dict[str, Any] = {"id": resolved_id, "type": block["type"]}
    payload.update(extra)
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return "<!-- ln:block " + raw.replace("-->", "--\\u003e") + " -->"


def _indent_lines(lines: list[str], prefix: str) -> list[str]:
    return [(prefix + ln) if ln.strip() else ln for ln in lines]


def _ser_children(children: list[dict[str, Any]], expected: dict[int, str]) -> list[str]:
    return _ser_blocks(children, expected)


def _ser_block(block: dict[str, Any], expected: dict[int, str]) -> list[str]:
    t = block["type"]
    props = block.get("props", {})
    content = block.get("content", [])
    children = block.get("children", [])
    text = serialize_inline(content)
    extra: dict[str, Any] = {}
    force = False
    lines: list[str]

    if t == "paragraph":
        if text == "":
            force = True
            lines = []
        else:
            lines = text.split("\n")
    elif t in ("heading_1", "heading_2", "heading_3"):
        lines = ["#" * int(t[-1]) + " " + text]
    elif t in TOGGLE_TYPES:
        prefix = "#" * int(t[-1]) + " " if t != "toggle" else ""
        open_attr = "" if props.get("collapsed") else " open"
        lines = [f"<details{open_attr}><summary>{prefix}{text}</summary>"]
        if children:
            lines.append("")
            lines.extend(_ser_children(children, expected))
            lines.append("")
        lines.append("</details>")
    elif t == "bulleted_list":
        lines = ["- " + text] + _indent_lines(_ser_children(children, expected), "  ")
    elif t == "numbered_list":
        lines = ["1. " + text] + _indent_lines(_ser_children(children, expected), "   ")
    elif t == "to_do":
        mark = "x" if props.get("checked") else " "
        lines = [f"- [{mark}] " + text] + _indent_lines(
            _ser_children(children, expected), "  "
        )
    elif t == "quote":
        lines = [("> " + ln) if ln else ">" for ln in text.split("\n")]
    elif t == "callout":
        kind = props.get("kind") or "NOTE"
        icon = props.get("icon")
        header = f"> [!{kind}]" + (f" {icon}" if icon else "")
        lines = [header]
        if text:
            lines.extend(("> " + ln) if ln else ">" for ln in text.split("\n"))
        if props.get("bg_color"):
            extra["bg_color"] = props["bg_color"]
    elif t == "divider":
        lines = ["---"]
    elif t in ("code", "mermaid"):
        code = plain_text(content)
        lang = "mermaid" if t == "mermaid" else props.get("language", "")
        longest = max([len(m) for m in re.findall(r"`+", code)] + [2])
        fence = "`" * max(3, longest + 1)
        lines = [fence + lang, *code.split("\n"), fence] if code else [fence + lang, fence]
        if t == "code":
            if props.get("wrap") is False:
                extra["wrap"] = False
            if props.get("show_line_numbers") is False:
                extra["show_line_numbers"] = False
            if props.get("caption"):
                extra["caption"] = props["caption"]
        else:
            if props.get("view_mode", "split") != "split":
                extra["view_mode"] = props["view_mode"]
            if props.get("caption"):
                extra["caption"] = props["caption"]
    elif t == "image":
        caption = props.get("caption") or ""
        src = props.get("src") or ""
        lines = [f"![{caption}]({src})"]
        if props.get("width") is not None:
            extra["width"] = props["width"]
        if props.get("align", "center") != "center":
            extra["align"] = props["align"]
    elif t == "file":
        name = props.get("name") or ""
        src = props.get("src") or ""
        lines = [f"[\U0001F4CE {name}]({src})"]
        force = True
        extra = {
            k: props.get(k) for k in ("name", "mime", "size", "caption") if props.get(k) not in (None, "")
        }
    elif t == "audio":
        title = props.get("title") or ""
        src = props.get("src") or ""
        lines = [f"[\U0001F50A {title}]({src})"]
        force = True
        extra = {k: props.get(k) for k in ("title", "duration_sec") if props.get(k) is not None}
    elif t == "video":
        title = props.get("title") or ""
        src = props.get("src") or ""
        lines = [f"[\U0001F3AC {title}]({src})"]
        force = True
        extra = {k: props.get(k) for k in ("title", "width") if props.get(k) is not None}
    elif t == "math":
        latex = str(props.get("latex") or plain_text(content))
        lines = ["$$", *latex.split("\n"), "$$"] if latex else ["$$", "$$"]
    elif t == "toc":
        force = True
        lines = ["[TOC]"]
    elif t == "synced_block":
        force = True
        extra = {
            "sync_id": props.get("sync_id") or "",
            "text": props.get("text") or "",
        }
        lines = [f"🔁 Synced: {extra['sync_id']}"]
    elif t == "action_button":
        force = True
        extra = {
            "label": props.get("label") or "執行動作",
            "action": props.get("action") or "insert_template",
            "target_id": props.get("target_id") or "",
            "payload": props.get("payload") or "",
        }
        lines = [f"🔘 {extra['label']}"]
    elif t == "bookmark":
        force = True
        extra = {
            "url": props.get("url") or "",
            "title": props.get("title") or "",
            "description": props.get("description") or "",
            "favicon": props.get("favicon") or "",
        }
        lines = [f"🔗 {extra['title'] or extra['url']}"]
    elif t == "embed":
        force = True
        extra = {
            "url": props.get("url") or "",
            "height": props.get("height") or 360,
        }
        lines = [f"🌐 {extra['url']}"]
    elif t == "columns":
        force = True
        extra = {
            "columns": props.get("columns") or ["", ""],
            "widths": props.get("widths") or [],
        }
        lines = []
    elif t == "linked_database":
        force = True
        extra = {
            "database_id": props.get("database_id") or "",
            "view_id": props.get("view_id") or "",
        }
        lines = [f"📊 Linked DB: {extra['database_id']}"]
    elif t == "table":
        raw_rows = props.get("rows") or [["", ""], ["", ""]]
        col_count = max((len(r) for r in raw_rows), default=1)
        aligns = list(props.get("alignments") or ["left"] * col_count)
        while len(aligns) < col_count:
            aligns.append("left")
        sep_cells: list[str] = []
        for a in aligns[:col_count]:
            if a == "center":
                sep_cells.append(":---:")
            elif a == "right":
                sep_cells.append("---:")
            else:
                sep_cells.append("---")

        def _fmt_row(r: list[Any]) -> str:
            padded = list(r) + [""] * (col_count - len(r))
            return "| " + " | ".join(_escape_table_cell(c) for c in padded[:col_count]) + " |"

        lines = [_fmt_row(raw_rows[0]), "| " + " | ".join(sep_cells) + " |"]
        for r in raw_rows[1:]:
            lines.append(_fmt_row(r))
        if props.get("has_header_row") is False:
            extra["has_header_row"] = False
        if props.get("has_header_col"):
            extra["has_header_col"] = True
        if props.get("cell_styles"):
            extra["cell_styles"] = props["cell_styles"]
        if props.get("col_widths"):
            extra["col_widths"] = props["col_widths"]
    else:
        lines = text.split("\n") if text else []
        force = True

    block_id = block.get("id") or expected[id(block)]
    if force or extra or block_id != expected[id(block)]:
        return [_comment(block, extra, block_id), *lines]
    return lines


def _ser_blocks(blocks: list[dict[str, Any]], expected: dict[int, str]) -> list[str]:
    out: list[str] = []
    prev_type: str | None = None
    for b in blocks:
        chunk = _ser_block(b, expected)
        if out:
            if prev_type in LIST_TYPES and b["type"] in LIST_TYPES:
                pass
            else:
                out.append("")
        out.extend(chunk)
        prev_type = b["type"]
    return out


def serialize_blocks(blocks: list[dict[str, Any]]) -> str:
    expected = _expected_ids(blocks)
    return "\n".join(_ser_blocks(blocks, expected))


# ----------------------------------------------------------------------------------------
# Frontmatter + page
# ----------------------------------------------------------------------------------------


class _FrontmatterLoader(yaml.SafeLoader):
    """SafeLoader that keeps ISO timestamps as plain strings."""


_FrontmatterLoader.yaml_implicit_resolvers = {
    k: [(tag, rx) for tag, rx in v if tag != "tag:yaml.org,2002:timestamp"]
    for k, v in yaml.SafeLoader.yaml_implicit_resolvers.items()
}

_RE_FRONTMATTER = re.compile(r"^---[ \t]*\n(?:(.*?)\n)?---[ \t]*(?:\n|$)(.*)$", re.S)


def split_frontmatter(raw: str) -> tuple[dict[str, Any] | None, str]:
    text = raw.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n")
    m = _RE_FRONTMATTER.match(text)
    if not m:
        return None, text
    try:
        data = yaml.load(m.group(1) or "", Loader=_FrontmatterLoader)  # noqa: S506
    except yaml.YAMLError:
        return None, text
    if not isinstance(data, dict) or not data or not all(isinstance(k, str) for k in data):
        return None, text
    return data, m.group(2)


def deterministic_page_id(rel_path: str) -> str:
    norm = rel_path.replace("\\", "/").lower()
    return "pg_" + hashlib.sha1(norm.encode("utf-8")).hexdigest()[:12]


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _first_h1(blocks: list[dict[str, Any]]) -> str | None:
    for b in blocks:
        if b["type"] == "heading_1":
            text = _block_plain(b).strip()
            if text:
                return text
    return None


def normalize_frontmatter(
    data: dict[str, Any] | None,
    blocks: list[dict[str, Any]],
    rel_path: str,
    fallback_time: str | None = None,
) -> dict[str, Any]:
    src = dict(data or {})
    fm = {k: (list(v) if isinstance(v, list) else v) for k, v in FRONTMATTER_DEFAULTS.items()}
    for key in fm:
        if key in src and src[key] is not None:
            fm[key] = src[key]
    stem = rel_path.replace("\\", "/").rsplit("/", 1)[-1].rsplit(".", 1)[0]
    fm["id"] = str(fm["id"]) if fm["id"] else deterministic_page_id(rel_path)
    fm["title"] = str(fm["title"]) if fm["title"] else (_first_h1(blocks) or stem)
    fm["tags"] = [str(t) for t in fm["tags"]] if isinstance(fm["tags"], list) else []
    if fm["font"] not in ("sans", "serif", "mono"):
        fm["font"] = "sans"
    for flag in ("small_text", "full_width", "locked", "is_favorite"):
        fm[flag] = bool(fm[flag])
    try:
        fm["order"] = int(fm["order"])
    except (TypeError, ValueError):
        fm["order"] = 0
    stamp = fallback_time or now_iso()
    fm["created_at"] = str(fm["created_at"]) if fm["created_at"] else stamp
    fm["updated_at"] = str(fm["updated_at"]) if fm["updated_at"] else stamp
    db_id = src.get("database_id")
    if db_id is not None and str(db_id).strip():
        fm["database_id"] = str(db_id)
    return fm


def parse_page(raw: str, rel_path: str, fallback_time: str | None = None) -> dict[str, Any]:
    """Parse a page file. Returns ``{frontmatter, blocks, has_frontmatter}``."""
    data, body = split_frontmatter(raw)
    blocks = parse_blocks(body)
    return {
        "frontmatter": normalize_frontmatter(data, blocks, rel_path, fallback_time),
        "blocks": blocks,
        "has_frontmatter": data is not None,
    }


def serialize_page(frontmatter: dict[str, Any], blocks: list[dict[str, Any]]) -> str:
    ordered: dict[str, Any] = {}
    db_id = frontmatter.get("database_id")
    for k, default in FRONTMATTER_DEFAULTS.items():
        if k == "tags":
            raw_tags = frontmatter.get("tags")
            ordered["tags"] = [str(t) for t in raw_tags] if isinstance(raw_tags, list) else []
        else:
            ordered[k] = frontmatter.get(k, default)
        if k == "id" and db_id is not None and str(db_id).strip():
            ordered["database_id"] = str(db_id)
    dumped = yaml.safe_dump(
        ordered, sort_keys=False, allow_unicode=True, default_flow_style=None, width=10_000
    )
    body = serialize_blocks(blocks)
    return f"---\n{dumped}---\n\n{body}\n" if body else f"---\n{dumped}---\n"


_RE_WORDS = re.compile(r"[\u4e00-\u9fff\u3040-\u30ff]|[A-Za-z0-9_']+")


def word_count(blocks: list[dict[str, Any]]) -> int:
    return sum(len(_RE_WORDS.findall(_block_plain(b))) for b in _walk(blocks))


def blocks_plain_text(blocks: list[dict[str, Any]]) -> str:
    return "\n".join(t for t in (_block_plain(b) for b in _walk(blocks)) if t)


def extract_mentions(blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Return all page_mention segments across all blocks and nested children."""
    mentions: list[dict[str, Any]] = []
    for b in _walk(blocks):
        for seg in b.get("content", []):
            if seg.get("type") == "page_mention":
                mentions.append(dict(seg))
    return mentions
