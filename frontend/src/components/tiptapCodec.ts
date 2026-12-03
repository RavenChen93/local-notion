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

    if (b.type === "heading_1" || b.type === "toggle_heading_1") {
      content.push({ type: "heading", attrs: { level: 1 }, content: runsToTiptapContent(b.content) });
    } else if (b.type === "heading_2" || b.type === "toggle_heading_2") {
      content.push({ type: "heading", attrs: { level: 2 }, content: runsToTiptapContent(b.content) });
    } else if (b.type === "heading_3" || b.type === "toggle_heading_3") {
      content.push({ type: "heading", attrs: { level: 3 }, content: runsToTiptapContent(b.content) });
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
