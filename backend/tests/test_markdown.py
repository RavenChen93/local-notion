"""Comprehensive unit & regression tests for markdown.py (docs/storage-sync-contract.md §2)."""

from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from local_notion.storage.markdown import (  # noqa: E402
    blocks_plain_text,
    deterministic_page_id,
    extract_mentions,
    parse_blocks,
    parse_page,
    plain_text,
    serialize_blocks,
    serialize_page,
    split_frontmatter,
    word_count,
)
from local_notion.storage.vault import BLOCK_TYPES_PHASE1, INLINE_MARKS_PHASE1  # noqa: E402


def test_all_20_block_types_round_trip() -> None:
    blocks = [
        {"id": "blk_p1", "type": "paragraph", "props": {}, "content": [{"type": "text", "text": "Hello world", "marks": []}], "children": []},
        {"id": "blk_p_empty", "type": "paragraph", "props": {}, "content": [], "children": []},
        {"id": "blk_h1", "type": "heading_1", "props": {}, "content": [{"type": "text", "text": "Title 1", "marks": []}], "children": []},
        {"id": "blk_h2", "type": "heading_2", "props": {}, "content": [{"type": "text", "text": "Title 2", "marks": []}], "children": []},
        {"id": "blk_h3", "type": "heading_3", "props": {}, "content": [{"type": "text", "text": "Title 3", "marks": []}], "children": []},
        {
            "id": "blk_th1",
            "type": "toggle_heading_1",
            "props": {"collapsed": False},
            "content": [{"type": "text", "text": "Toggle H1", "marks": []}],
            "children": [{"id": "blk_th1_c", "type": "paragraph", "props": {}, "content": [{"type": "text", "text": "Inside TH1", "marks": []}], "children": []}],
        },
        {
            "id": "blk_th2",
            "type": "toggle_heading_2",
            "props": {"collapsed": True},
            "content": [{"type": "text", "text": "Toggle H2", "marks": []}],
            "children": [],
        },
        {
            "id": "blk_th3",
            "type": "toggle_heading_3",
            "props": {"collapsed": False},
            "content": [{"type": "text", "text": "Toggle H3", "marks": []}],
            "children": [],
        },
        {
            "id": "blk_bl",
            "type": "bulleted_list",
            "props": {},
            "content": [{"type": "text", "text": "Bullet", "marks": []}],
            "children": [],
        },
        {
            "id": "blk_nl",
            "type": "numbered_list",
            "props": {},
            "content": [{"type": "text", "text": "Numbered", "marks": []}],
            "children": [],
        },
        {
            "id": "blk_td",
            "type": "to_do",
            "props": {"checked": True},
            "content": [{"type": "text", "text": "Done task", "marks": []}],
            "children": [],
        },
        {
            "id": "blk_tg",
            "type": "toggle",
            "props": {"collapsed": False},
            "content": [{"type": "text", "text": "Toggle body", "marks": []}],
            "children": [{"id": "blk_tg_c", "type": "paragraph", "props": {}, "content": [{"type": "text", "text": "Nested", "marks": []}], "children": []}],
        },
        {"id": "blk_qt", "type": "quote", "props": {}, "content": [{"type": "text", "text": "Line A\nLine B", "marks": []}], "children": []},
        {
            "id": "blk_co",
            "type": "callout",
            "props": {"kind": "TIP", "icon": "💡", "bg_color": "amber"},
            "content": [{"type": "text", "text": "Heads up", "marks": []}],
            "children": [],
        },
        {"id": "blk_dv", "type": "divider", "props": {}, "content": [], "children": []},
        {
            "id": "blk_cd",
            "type": "code",
            "props": {"language": "python", "wrap": False, "show_line_numbers": False, "caption": "Example"},
            "content": [{"type": "text", "text": "print('hi')\n```nested```", "marks": []}],
            "children": [],
        },
        {
            "id": "blk_mm",
            "type": "mermaid",
            "props": {"view_mode": "code", "caption": "Flow"},
            "content": [{"type": "text", "text": "flowchart LR\n  A-->B", "marks": []}],
            "children": [],
        },
        {
            "id": "blk_im",
            "type": "image",
            "props": {"src": "../attachments/img.png", "caption": "Diagram", "width": 640, "align": "left"},
            "content": [],
            "children": [],
        },
        {
            "id": "blk_fl",
            "type": "file",
            "props": {"name": "spec.pdf", "src": "../attachments/spec.pdf", "mime": "application/pdf", "size": 2048, "caption": "Spec"},
            "content": [],
            "children": [],
        },
        {
            "id": "blk_au",
            "type": "audio",
            "props": {"title": "Sync", "src": "../meetings/sync/audio.wav", "duration_sec": 120},
            "content": [],
            "children": [],
        },
        {
            "id": "blk_vd",
            "type": "video",
            "props": {"title": "Demo", "src": "../attachments/demo.mp4", "width": 720},
            "content": [],
            "children": [],
        },
    ]

    assert {b["type"] for b in blocks} == set(BLOCK_TYPES_PHASE1)
    md = serialize_blocks(blocks)
    reparsed = parse_blocks(md)
    assert reparsed == blocks
    assert serialize_blocks(reparsed) == md


def test_all_11_inline_marks_and_mentions_round_trip() -> None:
    assert len(INLINE_MARKS_PHASE1) == 11
    raw = (
        "**bold** *italic* <u>under</u> ~~strike~~ `code` "
        '<span data-color="red">colored</span> <span data-bg="yellow">highlight</span> '
        "[docs](https://example.com) [@Overview](ln://page/pg_123) [[Wiki Target]] "
        "[@2026-12-01 09:00](ln://date/2026-12-01T09:00?remind=15m) 🚀 "
        '**_<span data-color="blue">combo</span>_**'
    )
    blocks = parse_blocks(raw)
    assert len(blocks) == 1
    content = blocks[0]["content"]

    seen_marks = {
        m["type"]
        for seg in content
        if seg["type"] == "text"
        for m in seg.get("marks", [])
    }
    assert {"bold", "italic", "underline", "strikethrough", "code", "color", "bg_color", "link"} <= seen_marks
    assert any(seg["type"] == "page_mention" and seg["page_id"] == "pg_123" for seg in content)
    assert any(seg["type"] == "page_mention" and seg["page_id"] is None and seg["title"] == "Wiki Target" for seg in content)
    assert any(
        seg["type"] == "date_mention"
        and seg["date"] == "2026-12-01T09:00"
        and seg["remind"] == "15m"
        for seg in content
    )
    assert "🚀" in plain_text(content)

    # Round-trip stability
    md = serialize_blocks(blocks)
    assert parse_blocks(md) == blocks


def test_collect_children_multi_block_and_nested_toggle_regression() -> None:
    blocks = [
        {
            "id": "blk_list_1",
            "type": "bulleted_list",
            "props": {},
            "content": [{"type": "text", "text": "Parent item", "marks": []}],
            "children": [
                {
                    "id": "blk_child_p1",
                    "type": "paragraph",
                    "props": {},
                    "content": [{"type": "text", "text": "First child paragraph", "marks": []}],
                    "children": [],
                },
                {
                    "id": "blk_child_p2",
                    "type": "paragraph",
                    "props": {},
                    "content": [{"type": "text", "text": "Second child paragraph", "marks": []}],
                    "children": [],
                },
                {
                    "id": "blk_child_code",
                    "type": "code",
                    "props": {"language": "python", "wrap": True, "show_line_numbers": True, "caption": ""},
                    "content": [{"type": "text", "text": "x = 1", "marks": []}],
                    "children": [],
                },
                {
                    "id": "blk_child_toggle",
                    "type": "toggle",
                    "props": {"collapsed": False},
                    "content": [{"type": "text", "text": "Nested Toggle", "marks": []}],
                    "children": [
                        {
                            "id": "blk_deep_p",
                            "type": "paragraph",
                            "props": {},
                            "content": [{"type": "text", "text": "Deep child", "marks": []}],
                            "children": [],
                        }
                    ],
                },
            ],
        },
        {
            "id": "blk_top_after",
            "type": "paragraph",
            "props": {},
            "content": [{"type": "text", "text": "Top level sibling", "marks": []}],
            "children": [],
        },
    ]

    md = serialize_blocks(blocks)
    reparsed = parse_blocks(md)
    assert reparsed == blocks
    assert len(reparsed) == 2
    assert [c["type"] for c in reparsed[0]["children"]] == ["paragraph", "paragraph", "code", "toggle"]
    assert reparsed[1]["id"] == "blk_top_after"


def test_database_id_preserved_and_regular_pages_clean() -> None:
    task1_path = REPO_ROOT / "tests" / "fixtures" / "vault" / "databases" / "project_tasks" / "rows" / "TASK-001.md"
    raw = task1_path.read_text(encoding="utf-8")
    parsed = parse_page(raw, "databases/project_tasks/rows/TASK-001.md")
    assert parsed["frontmatter"]["database_id"] == "project_tasks"
    reserialized = serialize_page(parsed["frontmatter"], parsed["blocks"])
    assert "database_id: project_tasks" in reserialized
    reparsed = parse_page(reserialized, "databases/project_tasks/rows/TASK-001.md")
    assert reparsed["frontmatter"]["database_id"] == "project_tasks"

    # Regular page must NOT get polluted with database_id: null
    overview_path = REPO_ROOT / "tests" / "fixtures" / "vault" / "pages" / "project-overview.md"
    ov_parsed = parse_page(overview_path.read_text(encoding="utf-8"), "pages/project-overview.md")
    assert "database_id" not in ov_parsed["frontmatter"]
    ov_ser = serialize_page(ov_parsed["frontmatter"], ov_parsed["blocks"])
    assert "database_id" not in ov_ser


def test_empty_src_and_none_props_media_round_trip() -> None:
    blocks = [
        {"id": "blk_img0", "type": "image", "props": {"src": "", "caption": "Empty img", "width": None, "align": "center"}, "content": [], "children": []},
        {"id": "blk_file0", "type": "file", "props": {"name": "blank.txt", "src": None, "mime": None, "size": None, "caption": ""}, "content": [], "children": []},
        {"id": "blk_aud0", "type": "audio", "props": {"title": "Mic", "src": "", "duration_sec": None}, "content": [], "children": []},
        {"id": "blk_vid0", "type": "video", "props": {"title": "Clip", "src": None, "width": None}, "content": [], "children": []},
    ]
    md = serialize_blocks(blocks)
    assert "(None)" not in md
    reparsed = parse_blocks(md)
    assert [b["type"] for b in reparsed] == ["image", "file", "audio", "video"]
    for b in reparsed:
        assert b["props"]["src"] == ""


def test_frontmatter_horizontal_rule_and_crlf_resilience() -> None:
    # Two horizontal rules must NOT be swallowed as empty frontmatter
    hr_only = "---\n---\n\nKeep me"
    fm1, body1 = split_frontmatter(hr_only)
    assert fm1 is None
    assert body1 == hr_only
    blocks1 = parse_blocks(body1)
    assert [b["type"] for b in blocks1] == ["divider", "divider", "paragraph"]

    # Heading between two horizontal rules must NOT be swallowed as YAML comment
    hr_heading = "---\n# Important Heading\n---\nBody"
    fm2, body2 = split_frontmatter(hr_heading)
    assert fm2 is None
    blocks2 = parse_blocks(body2)
    assert [b["type"] for b in blocks2] == ["divider", "heading_1", "divider", "paragraph"]

    # Plain prose between --- lines is non-dict YAML -> rejected cleanly
    hr_prose = "---\nhello world\n---"
    fm3, body3 = split_frontmatter(hr_prose)
    assert fm3 is None
    assert body3 == hr_prose

    # BOM + CRLF + lone CR + ISO timestamp string preservation
    crlf_raw = "\ufeff---\r\nid: pg_test\r\ntitle: \"Time\"\r\ncreated_at: 2026-12-01T05:00:00Z\rupdated_at: 2026-12-01\r\n---\r\n# \r\n"
    parsed = parse_page(crlf_raw, "pages/time.md")
    assert parsed["has_frontmatter"] is True
    assert parsed["frontmatter"]["created_at"] == "2026-12-01T05:00:00Z"
    assert parsed["frontmatter"]["updated_at"] == "2026-12-01"
    assert parsed["blocks"][0]["type"] == "heading_1"

    # tags: None must serialize as tags: []
    out = serialize_page({"id": "pg_1", "title": "T", "tags": None}, [])
    assert "tags: []" in out


def test_serialize_blocks_omitted_or_none_id_and_comment_rules() -> None:
    # Omitted id and None id should assign deterministic ids without emitting "id":null
    blocks = [
        {"type": "paragraph", "props": {}, "content": [{"type": "text", "text": "Plain", "marks": []}], "children": []},
        {"id": None, "type": "heading_2", "props": {}, "content": [{"type": "text", "text": "Sub", "marks": []}], "children": []},
    ]
    md = serialize_blocks(blocks)
    assert "<!-- ln:block" not in md
    assert '"id":null' not in md

    # Custom ID forces ln:block comment, and --> inside comment value is escaped
    custom = [
        {
            "id": "blk_custom",
            "type": "code",
            "props": {"language": "text", "wrap": True, "show_line_numbers": True, "caption": "a-->b"},
            "content": [{"type": "text", "text": "hi", "marks": []}],
            "children": [],
        }
    ]
    md_custom = serialize_blocks(custom)
    assert "<!-- ln:block" in md_custom
    assert "--\\u003e" in md_custom
    assert parse_blocks(md_custom) == custom


def test_external_gfm_missing_frontmatter_malformed_comment_and_fixtures() -> None:
    raw_gfm = (
        "<!-- ln:block {not-valid-json} -->\n"
        "# External Guide\n\n"
        "> [!WARNING] ⚠️\n"
        "> Check `config.json` before editing.\n\n"
        "- [ ] First todo\n"
        "***\n"
        "繁體中文與 English 123\n"
    )
    parsed = parse_page(raw_gfm, "Pages/Sub/Guide.md", fallback_time="2026-12-01T00:00:00Z")
    assert parsed["has_frontmatter"] is False
    assert parsed["frontmatter"]["title"] == "External Guide"
    assert parsed["frontmatter"]["id"] == deterministic_page_id("pages/sub/guide.md")
    assert [b["type"] for b in parsed["blocks"]] == [
        "heading_1",
        "callout",
        "to_do",
        "divider",
        "paragraph",
    ]
    assert word_count(parsed["blocks"]) > 5
    assert "繁體中文與 English 123" in blocks_plain_text(parsed["blocks"])

    # Fixture round-trips
    for fname in ("project-overview.md", "weekly-sync.md"):
        fpath = REPO_ROOT / "tests" / "fixtures" / "vault" / "pages" / fname
        p = parse_page(fpath.read_text(encoding="utf-8"), f"pages/{fname}")
        re_md = serialize_page(p["frontmatter"], p["blocks"])
        p2 = parse_page(re_md, f"pages/{fname}")
        assert p2["blocks"] == p["blocks"]

    ov_parsed = parse_page(
        (REPO_ROOT / "tests" / "fixtures" / "vault" / "pages" / "project-overview.md").read_text(
            encoding="utf-8"
        ),
        "pages/project-overview.md",
    )
    mentions = extract_mentions(ov_parsed["blocks"])
    assert any(m["title"] == "weekly-sync" for m in mentions)


def test_combined_color_bg_color_and_nested_spans_round_trip() -> None:
    blocks = [
        {
            "id": "blk_combo_1",
            "type": "paragraph",
            "props": {},
            "content": [
                {
                    "type": "text",
                    "text": "hi",
                    "marks": [
                        {"type": "color", "value": "red"},
                        {"type": "bg_color", "value": "yellow"},
                    ],
                }
            ],
            "children": [],
        }
    ]
    md = serialize_blocks(blocks)
    assert '<span data-color="red"><span data-bg="yellow">hi</span></span>' in md
    assert parse_blocks(md) == blocks

    # Reversed nesting + nested bold + inline code containing <span> inside outer <span>
    raw = (
        '<span data-bg="yellow"><span data-color="red">rev</span></span> '
        '<span data-color="blue">pre **<span data-bg="amber">mid</span>** `<span>` post</span>'
    )
    parsed = parse_blocks(raw)
    segs = parsed[0]["content"]
    assert segs[0] == {
        "type": "text",
        "text": "rev",
        "marks": [{"type": "color", "value": "red"}, {"type": "bg_color", "value": "yellow"}],
    }
    assert any(
        s["type"] == "text"
        and s["text"] == "mid"
        and s["marks"]
        == [
            {"type": "bold"},
            {"type": "color", "value": "blue"},
            {"type": "bg_color", "value": "amber"},
        ]
        for s in segs
    )
    assert any(
        s["type"] == "text"
        and s["text"] == "<span>"
        and s["marks"] == [{"type": "color", "value": "blue"}, {"type": "code"}]
        for s in segs
    )
    assert parse_blocks(serialize_blocks(parsed)) == parsed


def test_cjk_adjacent_italic_and_code_with_literal_backticks_round_trip() -> None:
    blocks = [
        {
            "id": "blk_cjk_it",
            "type": "paragraph",
            "props": {},
            "content": [
                {"type": "text", "text": "🚀 繁體中文", "marks": []},
                {"type": "text", "text": "斜體測試", "marks": [{"type": "italic"}]},
                {"type": "text", "text": "結束 snake_case_name ", "marks": []},
                {"type": "text", "text": "**literal** `code`", "marks": [{"type": "code"}]},
                {"type": "text", "text": " ", "marks": []},
                {"type": "text", "text": "`tick`", "marks": [{"type": "code"}]},
            ],
            "children": [],
        }
    ]
    md = serialize_blocks(blocks)
    reparsed = parse_blocks(md)
    assert reparsed == blocks

    # CJK-adjacent _italic_ also parses while snake_case_name stays literal
    cjk_under = parse_blocks("中文_斜體_結束 and snake_case_name")
    assert any(
        s["text"] == "斜體" and s["marks"] == [{"type": "italic"}]
        for s in cjk_under[0]["content"]
    )
    assert any("snake_case_name" in s["text"] and s["marks"] == [] for s in cjk_under[0]["content"])


def test_gfm_simple_table_round_trip_and_plain_text() -> None:
    md = (
        "## 預算表\n\n"
        "| 項目 | 負責人 | 金額 |\n"
        "| --- | :---: | ---: |\n"
        "| 設計 | Alice | 12000 |\n"
        "| 開發 \\| 測試 | Bob | 35000 |\n"
    )
    blocks = parse_blocks(md)
    assert [b["type"] for b in blocks] == ["heading_2", "table"]
    tbl = blocks[1]
    assert tbl["props"]["has_header_row"] is True
    assert tbl["props"]["alignments"] == ["left", "center", "right"]
    assert tbl["props"]["rows"] == [
        ["項目", "負責人", "金額"],
        ["設計", "Alice", "12000"],
        ["開發 | 測試", "Bob", "35000"],
    ]
    plain = blocks_plain_text(blocks)
    assert "Alice" in plain and "35000" in plain
    assert word_count(blocks) >= 6

    serialized = serialize_blocks(blocks)
    assert "<!-- ln:block" not in serialized
    assert "\\|" in serialized
    reparsed = parse_blocks(serialized)
    assert reparsed == blocks
