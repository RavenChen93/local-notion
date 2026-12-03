import type { JSONContent } from "@tiptap/react";
import type { BlockItem, InlineRun } from "../api";

export function runsToText(runs: InlineRun[]): string {
  return (runs || [])
    .map((r) => {
      if (r.type === "page_mention") return `[[${r.title || ""}]]`;
      if (r.type === "date_mention") return `@${r.date || r.label || ""}`;
      return r.text || "";
    })
    .join("");
}

function makeBlockId(): string {
  return `blk_${Math.random().toString(36).slice(2, 10)}`;
}

function runsToTiptapContent(runs: InlineRun[]): JSONContent[] | undefined {
  const out: JSONContent[] = [];
  for (const r of runs || []) {
    let text = "";
    if (r.type === "page_mention") {
      text = `[[${r.title || ""}]]`;
    } else if (r.type === "date_mention") {
      text = `@${r.date || r.label || ""}`;
    } else {
      text = r.text || "";
    }
    if (!text) continue;

    const marks: Array<{ type: string; attrs?: Record<string, any> }> = [];
    for (const m of r.marks || []) {
      if (m.type === "bold") marks.push({ type: "bold" });
      else if (m.type === "italic") marks.push({ type: "italic" });
      else if (m.type === "underline") marks.push({ type: "underline" });
      else if (m.type === "strike") marks.push({ type: "strike" });
      else if (m.type === "code") marks.push({ type: "code" });
      else if (m.type === "bg_color" || m.type === "highlight") marks.push({ type: "highlight" });
      else if (m.type === "link" && m.href) marks.push({ type: "link", attrs: { href: m.href } });
    }

    const node: JSONContent = { type: "text", text };
    if (marks.length > 0) node.marks = marks;
    out.push(node);
  }
  return out.length > 0 ? out : undefined;
}

function tiptapInlineToRuns(nodes?: JSONContent[]): InlineRun[] {
  const runs: InlineRun[] = [];
  for (const n of nodes || []) {
    if (n.type === "hardBreak") {
      runs.push({ type: "text", text: "\n", marks: [] });
      continue;
    }
    if (n.type !== "text" || !n.text) continue;
    const marks: Array<{ type: string; value?: string; href?: string }> = [];
    for (const m of n.marks || []) {
      if (m.type === "bold") marks.push({ type: "bold" });
      else if (m.type === "italic") marks.push({ type: "italic" });
      else if (m.type === "underline") marks.push({ type: "underline" });
      else if (m.type === "strike") marks.push({ type: "strike" });
      else if (m.type === "code") marks.push({ type: "code" });
      else if (m.type === "highlight") marks.push({ type: "bg_color", value: "yellow" });
      else if (m.type === "link" && m.attrs?.href) {
        marks.push({ type: "link", href: String(m.attrs.href) });
      }
    }
    runs.push({ type: "text", text: n.text, marks });
  }
  return runs;
}

export function blocksToTiptapDoc(blocks: BlockItem[]): JSONContent {
  const content: JSONContent[] = [];
  let i = 0;

  while (i < (blocks || []).length) {
    const b = blocks[i];

    // Group consecutive bulleted_list items
    if (b.type === "bulleted_list") {
      const items: JSONContent[] = [];
      while (i < blocks.length && blocks[i].type === "bulleted_list") {
        items.push({
          type: "listItem",
          content: [{ type: "paragraph", content: runsToTiptapContent(blocks[i].content) }],
        });
        i++;
      }
      content.push({ type: "bulletList", content: items });
      continue;
    }

    // Group consecutive numbered_list items
    if (b.type === "numbered_list") {
      const items: JSONContent[] = [];
      while (i < blocks.length && blocks[i].type === "numbered_list") {
        items.push({
          type: "listItem",
          content: [{ type: "paragraph", content: runsToTiptapContent(blocks[i].content) }],
        });
        i++;
      }
      content.push({ type: "orderedList", content: items });
      continue;
    }

    // Group consecutive to_do items
    if (b.type === "to_do") {
      const items: JSONContent[] = [];
      while (i < blocks.length && blocks[i].type === "to_do") {
        items.push({
          type: "taskItem",
          attrs: { checked: Boolean(blocks[i].props?.checked) },
          content: [{ type: "paragraph", content: runsToTiptapContent(blocks[i].content) }],
        });
        i++;
      }
      content.push({ type: "taskList", content: items });
      continue;
    }

    if (b.type === "heading_1") {
      content.push({ type: "heading", attrs: { level: 1 }, content: runsToTiptapContent(b.content) });
    } else if (b.type === "heading_2") {
      content.push({ type: "heading", attrs: { level: 2 }, content: runsToTiptapContent(b.content) });
    } else if (b.type === "heading_3") {
      content.push({ type: "heading", attrs: { level: 3 }, content: runsToTiptapContent(b.content) });
    } else if (
      b.type === "toggle" ||
      b.type === "toggle_heading_1" ||
      b.type === "toggle_heading_2" ||
      b.type === "toggle_heading_3"
    ) {
      const headingLevel = b.type.startsWith("toggle_heading_") ? Number(b.type.slice(-1)) : 0;
      const childDoc =
        b.children && b.children.length > 0
          ? blocksToTiptapDoc(b.children)
          : { type: "doc", content: [{ type: "paragraph" }] };
      content.push({
        type: "toggleBlock",
        attrs: {
          title: runsToText(b.content),
          collapsed: Boolean(b.props?.collapsed),
          headingLevel,
        },
        content: childDoc.content && childDoc.content.length > 0 ? childDoc.content : [{ type: "paragraph" }],
      });
    } else if (b.type === "quote") {
      content.push({
        type: "blockquote",
        content: [{ type: "paragraph", content: runsToTiptapContent(b.content) }],
      });
    } else if (b.type === "callout") {
      content.push({
        type: "callout",
        attrs: { icon: b.props?.icon || "💡" },
        content: [{ type: "paragraph", content: runsToTiptapContent(b.content) }],
      });
    } else if (b.type === "divider") {
      content.push({ type: "horizontalRule" });
    } else if (b.type === "code") {
      const raw = runsToText(b.content);
      content.push({
        type: "codeBlock",
        attrs: { language: b.props?.language || "python" },
        content: raw ? [{ type: "text", text: raw }] : undefined,
      });
    } else if (b.type === "mermaid") {
      content.push({
        type: "mermaidBlock",
        attrs: {
          source: runsToText(b.content),
          viewMode: b.props?.view_mode || "split",
        },
      });
    } else if (b.type === "table") {
      const rows: string[][] = Array.isArray(b.props?.rows) && b.props.rows.length > 0
        ? b.props.rows
        : [["欄位 1", "欄位 2", "欄位 3"], ["", "", ""], ["", "", ""]];
      const hasHeaderRow = b.props?.has_header_row !== false;
      const hasHeaderCol = Boolean(b.props?.has_header_col);
      const alignments: string[] = Array.isArray(b.props?.alignments) ? b.props.alignments : [];
      const cellStyles: Record<string, { bgColor?: string; textAlign?: string }> =
        b.props?.cell_styles && typeof b.props.cell_styles === "object" ? b.props.cell_styles : {};
      const colWidths: Array<number | null> = Array.isArray(b.props?.col_widths) ? b.props.col_widths : [];

      const tableRows: JSONContent[] = rows.map((row, rIdx) => ({
        type: "tableRow",
        content: row.map((cellText, cIdx) => {
          const isHeader = (hasHeaderRow && rIdx === 0) || (hasHeaderCol && cIdx === 0);
          const styleKey = `${rIdx}:${cIdx}`;
          const st = cellStyles[styleKey] || {};
          const align = st.textAlign || alignments[cIdx] || null;
          const attrs: Record<string, any> = {};
          if (st.bgColor) attrs.bgColor = st.bgColor;
          if (align && align !== "left") attrs.textAlign = align;
          if (colWidths[cIdx]) attrs.colwidth = [colWidths[cIdx]];
          const lines = String(cellText ?? "").split("\n");
          const paraContent: JSONContent[] = [];
          lines.forEach((ln, lIdx) => {
            if (lIdx > 0) paraContent.push({ type: "hardBreak" });
            if (ln) paraContent.push({ type: "text", text: ln });
          });
          return {
            type: isHeader ? "tableHeader" : "tableCell",
            attrs: Object.keys(attrs).length > 0 ? attrs : undefined,
            content: [{ type: "paragraph", content: paraContent.length > 0 ? paraContent : undefined }],
          };
        }),
      }));
      content.push({ type: "table", content: tableRows });
    } else if (b.type === "image" || b.type === "file" || b.type === "audio" || b.type === "video") {
      content.push({
        type: "mediaBlock",
        attrs: {
          mediaType: b.type,
          url: b.props?.url || "",
          filename: b.props?.filename || "",
          caption: runsToText(b.content),
        },
      });
    } else {
      content.push({
        type: "paragraph",
        content: runsToTiptapContent(b.content),
      });
    }

    i++;
  }

  if (content.length === 0) {
    content.push({ type: "paragraph" });
  }

  return { type: "doc", content };
}

export function tiptapDocToBlocks(doc: JSONContent): BlockItem[] {
  const out: BlockItem[] = [];

  for (const node of doc.content || []) {
    if (node.type === "paragraph") {
      out.push({
        id: makeBlockId(),
        type: "paragraph",
        props: {},
        content: tiptapInlineToRuns(node.content),
        children: [],
      });
    } else if (node.type === "heading") {
      const lvl = Math.min(3, Math.max(1, Number(node.attrs?.level || 1)));
      out.push({
        id: makeBlockId(),
        type: `heading_${lvl}`,
        props: {},
        content: tiptapInlineToRuns(node.content),
        children: [],
      });
    } else if (node.type === "bulletList") {
      for (const li of node.content || []) {
        const firstPara = (li.content || []).find((c) => c.type === "paragraph");
        out.push({
          id: makeBlockId(),
          type: "bulleted_list",
          props: {},
          content: tiptapInlineToRuns(firstPara?.content),
          children: [],
        });
      }
    } else if (node.type === "orderedList") {
      for (const li of node.content || []) {
        const firstPara = (li.content || []).find((c) => c.type === "paragraph");
        out.push({
          id: makeBlockId(),
          type: "numbered_list",
          props: {},
          content: tiptapInlineToRuns(firstPara?.content),
          children: [],
        });
      }
    } else if (node.type === "taskList") {
      for (const ti of node.content || []) {
        const firstPara = (ti.content || []).find((c) => c.type === "paragraph");
        out.push({
          id: makeBlockId(),
          type: "to_do",
          props: { checked: Boolean(ti.attrs?.checked) },
          content: tiptapInlineToRuns(firstPara?.content),
          children: [],
        });
      }
    } else if (node.type === "toggleBlock") {
      const title = String(node.attrs?.title || "");
      const lvl = Number(node.attrs?.headingLevel || 0);
      const btype = lvl >= 1 && lvl <= 3 ? `toggle_heading_${lvl}` : "toggle";
      const childBlocks = tiptapDocToBlocks({ type: "doc", content: node.content || [] });
      out.push({
        id: makeBlockId(),
        type: btype,
        props: { collapsed: Boolean(node.attrs?.collapsed) },
        content: title ? [{ type: "text", text: title, marks: [] }] : [],
        children: childBlocks,
      });
    } else if (node.type === "blockquote") {
      const firstPara = (node.content || []).find((c) => c.type === "paragraph");
      out.push({
        id: makeBlockId(),
        type: "quote",
        props: {},
        content: tiptapInlineToRuns(firstPara?.content),
        children: [],
      });
    } else if (node.type === "callout") {
      const firstPara = (node.content || []).find((c) => c.type === "paragraph");
      out.push({
        id: makeBlockId(),
        type: "callout",
        props: { icon: node.attrs?.icon || "💡", bg_color: "amber" },
        content: tiptapInlineToRuns(firstPara?.content),
        children: [],
      });
    } else if (node.type === "horizontalRule") {
      out.push({
        id: makeBlockId(),
        type: "divider",
        props: {},
        content: [],
        children: [],
      });
    } else if (node.type === "codeBlock") {
      const text = (node.content || []).map((c) => c.text || "").join("");
      out.push({
        id: makeBlockId(),
        type: "code",
        props: {
          language: node.attrs?.language || "python",
          wrap: true,
          show_line_numbers: true,
        },
        content: text ? [{ type: "text", text, marks: [] }] : [],
        children: [],
      });
    } else if (node.type === "mermaidBlock") {
      const src = String(node.attrs?.source || "");
      out.push({
        id: makeBlockId(),
        type: "mermaid",
        props: { view_mode: node.attrs?.viewMode || "split" },
        content: src ? [{ type: "text", text: src, marks: [] }] : [],
        children: [],
      });
    } else if (node.type === "table") {
      const tableRows = node.content || [];
      const rows: string[][] = [];
      const cellStyles: Record<string, { bgColor?: string; textAlign?: string }> = {};
      const alignments: string[] = [];
      const colWidths: Array<number | null> = [];
      let hasHeaderRow = false;
      let hasHeaderCol = false;

      tableRows.forEach((tr, rIdx) => {
        if (tr.type !== "tableRow") return;
        const cells = tr.content || [];
        const rowVals: string[] = [];
        let allHeaderInRow = cells.length > 0;
        cells.forEach((cell, cIdx) => {
          const isTh = cell.type === "tableHeader";
          if (!isTh) allHeaderInRow = false;
          if (cIdx === 0 && rIdx > 0 && isTh) hasHeaderCol = true;

          const textParts: string[] = [];
          for (const block of cell.content || []) {
            const runs = tiptapInlineToRuns(block.content);
            textParts.push(runs.map((r) => r.text || "").join(""));
          }
          rowVals.push(textParts.join("\n"));

          const bgColor = cell.attrs?.bgColor || undefined;
          const textAlign = cell.attrs?.textAlign || undefined;
          if (bgColor || textAlign) {
            cellStyles[`${rIdx}:${cIdx}`] = {
              ...(bgColor ? { bgColor } : {}),
              ...(textAlign ? { textAlign } : {}),
            };
          }
          if (rIdx === 0) {
            alignments[cIdx] = textAlign || "left";
            const cw = Array.isArray(cell.attrs?.colwidth) ? cell.attrs.colwidth[0] : null;
            colWidths[cIdx] = typeof cw === "number" ? cw : null;
          }
        });
        if (rIdx === 0 && allHeaderInRow) hasHeaderRow = true;
        rows.push(rowVals);
      });

      const hasWidths = colWidths.some((w) => w !== null);
      out.push({
        id: makeBlockId(),
        type: "table",
        props: {
          has_header_row: hasHeaderRow,
          has_header_col: hasHeaderCol,
          alignments,
          rows,
          cell_styles: cellStyles,
          col_widths: hasWidths ? colWidths : [],
        },
        content: [],
        children: [],
      });
    } else if (node.type === "mediaBlock") {
      const caption = String(node.attrs?.caption || "");
      out.push({
        id: makeBlockId(),
        type: String(node.attrs?.mediaType || "file"),
        props: {
          url: String(node.attrs?.url || ""),
          filename: String(node.attrs?.filename || ""),
        },
        content: caption ? [{ type: "text", text: caption, marks: [] }] : [],
        children: [],
      });
    }
  }

  return out;
}
