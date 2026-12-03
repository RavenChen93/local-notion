import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EditorContent,
  Node,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  mergeAttributes,
  useEditor,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Highlight from "@tiptap/extension-highlight";
import {
  ArrowDown,
  ArrowUp,
  Bold,
  CheckSquare,
  Code,
  Code2,
  Copy,
  FileText,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  Minus,
  Network,
  Pilcrow,
  Plus,
  Quote,
  Sparkles,
  Strikethrough,
  Trash2,
  Underline as UnderlineIcon,
  Upload,
} from "lucide-react";
import { apiJson, BlockItem, PageSummary } from "../api";
import { blocksToTiptapDoc, runsToText, tiptapDocToBlocks } from "./tiptapCodec";

export { runsToText };

/* ============================================================================
   Mermaid Live SVG Preview
   ============================================================================ */
function MermaidPreview({ source }: { source: string }) {
  const edges: Array<{ from: string; to: string }> = [];
  const labels: Record<string, string> = {};
  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("flowchart") || line.startsWith("graph")) continue;
    const m = line.match(
      /([A-Za-z0-9_]+)(?:\["?([^"\]]+)"?\])?\s*--?>+\s*([A-Za-z0-9_]+)(?:\["?([^"\]]+)"?\])?/
    );
    if (m) {
      const [, a, la, b, lb] = m;
      if (la) labels[a] = la;
      if (lb) labels[b] = lb;
      edges.push({ from: a, to: b });
    }
  }
  const nodeIds = Array.from(new Set(edges.flatMap((e) => [e.from, e.to])));
  if (nodeIds.length === 0) {
    return (
      <div className="ln-meta" style={{ padding: "12px", background: "var(--code-bg)", borderRadius: "6px" }}>
        Mermaid 流程圖（{source.split("\n").length} 行）
      </div>
    );
  }
  const width = Math.max(320, nodeIds.length * 150);
  return (
    <svg
      width="100%"
      viewBox={`0 0 ${width} 92`}
      style={{
        background: "var(--code-bg)",
        borderRadius: "6px",
        border: "1px solid var(--border-subtle)",
      }}
    >
      {edges.map((e, i) => {
        const x1 = nodeIds.indexOf(e.from) * 145 + 115;
        const x2 = nodeIds.indexOf(e.to) * 145 + 20;
        return (
          <line key={i} x1={x1} y1={46} x2={x2} y2={46} stroke="var(--ink-muted)" strokeWidth="1.8" />
        );
      })}
      {nodeIds.map((nid, idx) => (
        <g key={nid} transform={`translate(${idx * 145 + 15}, 23)`}>
          <rect
            width="105"
            height="46"
            rx="7"
            fill="var(--bg-elevated)"
            stroke="var(--accent)"
            strokeWidth="1.4"
          />
          <text
            x="52"
            y="27"
            textAnchor="middle"
            fontSize="11.5"
            fill="var(--ink-primary)"
            fontFamily="var(--font-sans)"
          >
            {(labels[nid] || nid).slice(0, 14)}
          </text>
        </g>
      ))}
    </svg>
  );
}

/* ============================================================================
   Custom TipTap Nodes: Callout, MermaidBlock, MediaBlock
   ============================================================================ */
const CalloutNode = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      icon: { default: "💡" },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "callout", class: "ob-callout tt-callout" }),
      0,
    ];
  },
});

function MermaidNodeView({ node, updateAttributes, editor }: any) {
  const source: string = node.attrs.source || "";
  const viewMode: string = node.attrs.viewMode || "split";
  const editable = editor?.isEditable !== false;

  return (
    <NodeViewWrapper className="tt-mermaid-card" contentEditable={false}>
      <div className="tt-mermaid-header">
        <span className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <Network size={13} color="var(--accent)" />
          <span>Mermaid Diagram</span>
        </span>
        <div style={{ display: "flex", gap: "4px" }}>
          {(
            [
              ["split", "分割預覽"],
              ["diagram", "僅圖表"],
              ["code", "僅程式碼"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`ln-btn ln-btn-sm ${viewMode === mode ? "ln-btn-primary" : "ln-btn-ghost"}`}
              onClick={() => updateAttributes({ viewMode: mode })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="tt-mermaid-body" style={{ gridTemplateColumns: viewMode === "split" ? "1fr 1fr" : "1fr" }}>
        {viewMode !== "diagram" && (
          <textarea
            className="tt-mermaid-textarea"
            readOnly={!editable}
            rows={Math.max(4, source.split("\n").length)}
            value={source}
            placeholder={"flowchart LR\n  A[輸入] --> B[處理] --> C[輸出]"}
            onChange={(e) => updateAttributes({ source: e.target.value })}
          />
        )}
        {viewMode !== "code" && <MermaidPreview source={source} />}
      </div>
    </NodeViewWrapper>
  );
}

const MermaidBlockNode = Node.create({
  name: "mermaidBlock",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      source: { default: "flowchart LR\n  A[想法] --> B[筆記] --> C[行動]" },
      viewMode: { default: "split" },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="mermaid-block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "mermaid-block" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MermaidNodeView);
  },
});

function MediaNodeView({ node }: any) {
  const { mediaType, url, filename, caption } = node.attrs;
  return (
    <NodeViewWrapper className="tt-media-card" contentEditable={false}>
      {mediaType === "image" && url ? (
        <img src={url} alt={caption || filename || "image"} style={{ maxWidth: "100%", borderRadius: "6px" }} />
      ) : mediaType === "audio" && url ? (
        <audio controls src={url} style={{ width: "100%" }} />
      ) : mediaType === "video" && url ? (
        <video controls src={url} style={{ maxWidth: "100%", borderRadius: "6px" }} />
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "6px 0" }}>
          <FileText size={16} color="var(--accent)" />
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" style={{ color: "var(--accent)", textDecoration: "none" }}>
              {filename || url}
            </a>
          ) : (
            <span className="ln-meta">{filename || "未連結附件"}</span>
          )}
        </div>
      )}
      {caption && <div className="ln-meta" style={{ marginTop: "4px" }}>{caption}</div>}
    </NodeViewWrapper>
  );
}

const MediaBlockNode = Node.create({
  name: "mediaBlock",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      mediaType: { default: "file" },
      url: { default: "" },
      filename: { default: "" },
      caption: { default: "" },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="media-block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "media-block" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MediaNodeView);
  },
});

/* ============================================================================
   Slash Command Definitions
   ============================================================================ */
interface SlashCommand {
  id: string;
  label: string;
  desc: string;
  keywords: string;
  icon: any;
  run: (editor: any, triggerUpload: () => void) => void;
}

const SLASH_COMMANDS: SlashCommand[] = [
  {
    id: "paragraph",
    label: "一般段落",
    desc: "純文字內文",
    keywords: "text paragraph p 段落 文字",
    icon: Pilcrow,
    run: (ed) => ed.chain().focus().setParagraph().run(),
  },
  {
    id: "h1",
    label: "大標題 H1",
    desc: "章節主標題（快捷：# 空白）",
    keywords: "h1 heading 1 標題",
    icon: Heading1,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    id: "h2",
    label: "中標題 H2",
    desc: "次級標題（快捷：## 空白）",
    keywords: "h2 heading 2 標題",
    icon: Heading2,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    id: "h3",
    label: "小標題 H3",
    desc: "段落小標（快捷：### 空白）",
    keywords: "h3 heading 3 標題",
    icon: Heading3,
    run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run(),
  },
  {
    id: "todo",
    label: "待辦核取方塊",
    desc: "可勾選任務（快捷：[] 空白）",
    keywords: "todo task check 待辦 任務",
    icon: CheckSquare,
    run: (ed) => ed.chain().focus().toggleTaskList().run(),
  },
  {
    id: "bullet",
    label: "項目符號清單",
    desc: "無序清單（快捷：- 空白）",
    keywords: "bullet list ul 清單 項目",
    icon: List,
    run: (ed) => ed.chain().focus().toggleBulletList().run(),
  },
  {
    id: "ordered",
    label: "編號清單",
    desc: "有序步驟（快捷：1. 空白）",
    keywords: "number ordered list ol 編號",
    icon: ListOrdered,
    run: (ed) => ed.chain().focus().toggleOrderedList().run(),
  },
  {
    id: "quote",
    label: "引言區塊",
    desc: "摘錄或重點引用（快捷：> 空白）",
    keywords: "quote blockquote 引言 引用",
    icon: Quote,
    run: (ed) => ed.chain().focus().toggleBlockquote().run(),
  },
  {
    id: "callout",
    label: "重點提示框 Callout",
    desc: "溫潤紙感重點強調區塊",
    keywords: "callout tip note 提示 重點",
    icon: Lightbulb,
    run: (ed) =>
      ed
        .chain()
        .focus()
        .insertContent({ type: "callout", content: [{ type: "paragraph" }] })
        .run(),
  },
  {
    id: "code",
    label: "程式碼區塊",
    desc: "等寬程式碼（快捷：```）",
    keywords: "code snippet 程式碼",
    icon: Code2,
    run: (ed) => ed.chain().focus().toggleCodeBlock().run(),
  },
  {
    id: "mermaid",
    label: "Mermaid 流程圖",
    desc: "即時分割預覽架構/流程圖",
    keywords: "mermaid diagram chart 流程圖 圖表",
    icon: Network,
    run: (ed) =>
      ed
        .chain()
        .focus()
        .insertContent({
          type: "mermaidBlock",
          attrs: { source: "flowchart LR\n  A[想法] --> B[筆記] --> C[行動]", viewMode: "split" },
        })
        .run(),
  },
  {
    id: "divider",
    label: "分隔線",
    desc: "水平隔線（快捷：---）",
    keywords: "divider hr line 分隔線",
    icon: Minus,
    run: (ed) => ed.chain().focus().setHorizontalRule().run(),
  },
  {
    id: "upload",
    label: "上傳圖片 / 附件",
    desc: "儲存至本機 attachments/ 資料夾",
    keywords: "image file pdf audio video upload 上傳 圖片 附件",
    icon: Upload,
    run: (_ed, triggerUpload) => triggerUpload(),
  },
];

/* ============================================================================
   Main Notion-Grade TipTap BlockEditor
   ============================================================================ */
interface BlockEditorProps {
  blocks: BlockItem[];
  readOnly?: boolean;
  pageId?: string;
  allPages?: PageSummary[];
  onChange: (nextBlocks: BlockItem[]) => void;
  onNavigate?: (route: string) => void;
}

export default function BlockEditor({
  blocks,
  readOnly = false,
  pageId,
  allPages = [],
  onChange,
  onNavigate,
}: BlockEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const lastLoadedPageRef = useRef<string | undefined>(pageId);
  const isInternalUpdateRef = useRef(false);

  // Floating selection bubble state
  const [bubblePos, setBubblePos] = useState<{ top: number; left: number } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  // Slash command menu state
  const [slashState, setSlashState] = useState<{
    query: string;
    from: number;
    to: number;
    top: number;
    left: number;
  } | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);

  // Hover left-gutter block handle state
  const [hoveredBlock, setHoveredBlock] = useState<{
    index: number;
    top: number;
  } | null>(null);
  const [blockMenuOpen, setBlockMenuOpen] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const initialDoc = useMemo(() => blocksToTiptapDoc(blocks), []);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false },
      }),
      Placeholder.configure({
        placeholder: ({ node }) => {
          if (node.type.name === "heading") return "輸入標題...";
          return "開始輸入，或按 / 開啟指令選單（支援 # 標題、- 清單、[] 待辦）";
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight,
      CalloutNode,
      MermaidBlockNode,
      MediaBlockNode,
    ],
    content: initialDoc,
    editable: !readOnly,
    onUpdate: ({ editor: ed }) => {
      isInternalUpdateRef.current = true;
      const nextBlocks = tiptapDocToBlocks(ed.getJSON());
      onChangeRef.current(nextBlocks);
      updateSlashMenu(ed);
      updateBubbleMenu(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      updateSlashMenu(ed);
      updateBubbleMenu(ed);
    },
  });

  // Sync readOnly prop
  useEffect(() => {
    if (editor) {
      editor.setEditable(!readOnly);
    }
  }, [editor, readOnly]);

  // Sync content when switching to a different page (not on every self-save!)
  useEffect(() => {
    if (!editor) return;
    if (pageId !== lastLoadedPageRef.current) {
      lastLoadedPageRef.current = pageId;
      isInternalUpdateRef.current = false;
      editor.commands.setContent(blocksToTiptapDoc(blocks), { emitUpdate: false });
      setSlashState(null);
      setBubblePos(null);
      setHoveredBlock(null);
    }
  }, [editor, pageId, blocks]);

  const updateBubbleMenu = useCallback((ed: any) => {
    if (!containerRef.current || !ed || ed.state.selection.empty || !ed.isEditable) {
      setBubblePos(null);
      return;
    }
    try {
      const { from, to } = ed.state.selection;
      const start = ed.view.coordsAtPos(from);
      const end = ed.view.coordsAtPos(to);
      const rect = containerRef.current.getBoundingClientRect();
      const midX = (start.left + end.right) / 2 - rect.left;
      const top = Math.max(4, start.top - rect.top - 44);
      setBubblePos({ top, left: Math.max(12, Math.min(midX, rect.width - 180)) });
    } catch {
      setBubblePos(null);
    }
  }, []);

  const updateSlashMenu = useCallback((ed: any) => {
    if (!containerRef.current || !ed || !ed.isEditable || !ed.state.selection.empty) {
      setSlashState(null);
      return;
    }
    const { $from } = ed.state.selection;
    if ($from.parent.type.name !== "paragraph") {
      setSlashState(null);
      return;
    }
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc");
    const match = textBefore.match(/(?:^|\s)\/([^\s]*)$/);
    if (!match) {
      setSlashState(null);
      return;
    }
    try {
      const query = match[1] || "";
      const from = $from.pos - query.length - 1;
      const to = $from.pos;
      const coords = ed.view.coordsAtPos(to);
      const rect = containerRef.current.getBoundingClientRect();
      setSlashState({
        query,
        from,
        to,
        top: coords.bottom - rect.top + 6,
        left: Math.max(0, Math.min(coords.left - rect.left, rect.width - 280)),
      });
      setSlashIndex(0);
    } catch {
      setSlashState(null);
    }
  }, []);

  const filteredSlashCommands = useMemo(() => {
    if (!slashState) return [];
    const q = slashState.query.trim().toLowerCase();
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.desc.toLowerCase().includes(q) ||
        c.keywords.toLowerCase().includes(q)
    );
  }, [slashState]);

  const executeSlashCommand = useCallback(
    (cmd: SlashCommand) => {
      if (!editor || !slashState) return;
      editor.chain().focus().deleteRange({ from: slashState.from, to: slashState.to }).run();
      cmd.run(editor, () => fileInputRef.current?.click());
      setSlashState(null);
    },
    [editor, slashState]
  );

  // Keyboard navigation for Slash Menu
  const handleContainerKeyDown = (e: React.KeyboardEvent) => {
    if (!slashState || filteredSlashCommands.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSlashIndex((i) => (i + 1) % filteredSlashCommands.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSlashIndex((i) => (i - 1 + filteredSlashCommands.length) % filteredSlashCommands.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      executeSlashCommand(filteredSlashCommands[slashIndex] || filteredSlashCommands[0]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setSlashState(null);
    }
  };

  // Inline AI action on selected text
  const runInlineAi = async (action: "rewrite" | "summarize" | "translate") => {
    if (!editor || aiBusy) return;
    const { from, to } = editor.state.selection;
    const selected = editor.state.doc.textBetween(from, to, " ");
    if (!selected.trim()) return;
    setAiBusy(true);
    try {
      const res = await apiJson<{ result: string }>("/api/ai/inline", {
        method: "POST",
        body: JSON.stringify({ action, text: selected }),
      });
      if (res.result) {
        editor.chain().focus().insertContentAt({ from, to }, res.result).run();
      }
    } finally {
      setAiBusy(false);
    }
  };

  // Attachment file upload handler
  const handleFileUpload = async (file: File) => {
    if (!editor) return;
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/attachments", { method: "POST", body: form });
    if (!res.ok) return;
    const data = await res.json();
    const mediaType = file.type.startsWith("image/")
      ? "image"
      : file.type.startsWith("audio/")
      ? "audio"
      : file.type.startsWith("video/")
      ? "video"
      : "file";
    editor
      .chain()
      .focus()
      .insertContent({
        type: "mediaBlock",
        attrs: { mediaType, url: data.url, filename: data.filename, caption: "" },
      })
      .run();
  };

  // Hover detection for left-gutter block handle
  const handleEditorMouseMove = (e: React.MouseEvent) => {
    if (readOnly || !containerRef.current || blockMenuOpen) return;
    const pm = containerRef.current.querySelector(".ProseMirror");
    if (!pm) return;
    const children = Array.from(pm.children) as HTMLElement[];
    const containerRect = containerRef.current.getBoundingClientRect();
    for (let idx = 0; idx < children.length; idx++) {
      const r = children[idx].getBoundingClientRect();
      if (e.clientY >= r.top - 4 && e.clientY <= r.bottom + 4) {
        setHoveredBlock({ index: idx, top: r.top - containerRect.top + 2 });
        return;
      }
    }
  };

  // Reorder / Duplicate / Delete top-level ProseMirror nodes cleanly
  const moveTopLevelNode = (fromIdx: number, toIdx: number) => {
    if (!editor || fromIdx === toIdx) return;
    const json = editor.getJSON();
    const arr = [...(json.content || [])];
    if (fromIdx < 0 || fromIdx >= arr.length || toIdx < 0 || toIdx >= arr.length) return;
    const [item] = arr.splice(fromIdx, 1);
    arr.splice(toIdx, 0, item);
    editor.commands.setContent({ type: "doc", content: arr }, { emitUpdate: true });
    setBlockMenuOpen(false);
  };

  const duplicateTopLevelNode = (idx: number) => {
    if (!editor) return;
    const json = editor.getJSON();
    const arr = [...(json.content || [])];
    if (idx < 0 || idx >= arr.length) return;
    arr.splice(idx + 1, 0, JSON.parse(JSON.stringify(arr[idx])));
    editor.commands.setContent({ type: "doc", content: arr }, { emitUpdate: true });
    setBlockMenuOpen(false);
  };

  const deleteTopLevelNode = (idx: number) => {
    if (!editor) return;
    const json = editor.getJSON();
    const arr: any[] = [...(json.content || [])];
    if (idx < 0 || idx >= arr.length) return;
    arr.splice(idx, 1);
    if (arr.length === 0) arr.push({ type: "paragraph" });
    editor.commands.setContent({ type: "doc", content: arr }, { emitUpdate: true });
    setBlockMenuOpen(false);
    setHoveredBlock(null);
  };

  const insertParagraphBelow = (idx: number) => {
    if (!editor) return;
    const json = editor.getJSON();
    const arr: any[] = [...(json.content || [])];
    arr.splice(idx + 1, 0, { type: "paragraph" });
    editor.commands.setContent({ type: "doc", content: arr }, { emitUpdate: true });
    editor.commands.focus();
  };

  return (
    <div
      ref={containerRef}
      className="tt-editor-shell"
      onMouseMove={handleEditorMouseMove}
      onMouseLeave={() => {
        if (!blockMenuOpen) setHoveredBlock(null);
      }}
      onKeyDown={handleContainerKeyDown}
      onDragOver={(e) => {
        if (dragIndex !== null) e.preventDefault();
      }}
      onDrop={(e) => {
        if (dragIndex === null || !containerRef.current) return;
        e.preventDefault();
        const pm = containerRef.current.querySelector(".ProseMirror");
        if (!pm) return;
        const children = Array.from(pm.children) as HTMLElement[];
        let targetIdx = children.length - 1;
        for (let i = 0; i < children.length; i++) {
          const r = children[i].getBoundingClientRect();
          if (e.clientY < r.top + r.height / 2) {
            targetIdx = i;
            break;
          }
        }
        moveTopLevelNode(dragIndex, targetIdx);
        setDragIndex(null);
      }}
    >
      {/* Hidden attachment uploader */}
      <input
        ref={fileInputRef}
        type="file"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFileUpload(f);
          e.target.value = "";
        }}
      />

      {/* Left-Gutter Notion Hover Block Handle (+ and ⋮⋮ Drag/Menu) */}
      {!readOnly && hoveredBlock && (
        <div className="tt-gutter-handle" style={{ top: `${hoveredBlock.top}px` }}>
          <button
            type="button"
            className="tt-gutter-btn"
            title="在下方新增區塊"
            onClick={() => insertParagraphBelow(hoveredBlock.index)}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className="tt-gutter-btn"
            title="拖曳排序，或點擊開啟區塊選單"
            draggable
            onDragStart={() => setDragIndex(hoveredBlock.index)}
            onDragEnd={() => setDragIndex(null)}
            onClick={() => setBlockMenuOpen((v) => !v)}
          >
            <GripVertical size={14} />
          </button>

          {blockMenuOpen && (
            <div className="tt-block-popover">
              <button type="button" className="tt-menu-item" onClick={() => moveTopLevelNode(hoveredBlock.index, hoveredBlock.index - 1)}>
                <ArrowUp size={13} /> 上移區塊
              </button>
              <button type="button" className="tt-menu-item" onClick={() => moveTopLevelNode(hoveredBlock.index, hoveredBlock.index + 1)}>
                <ArrowDown size={13} /> 下移區塊
              </button>
              <button type="button" className="tt-menu-item" onClick={() => duplicateTopLevelNode(hoveredBlock.index)}>
                <Copy size={13} /> 複製區塊
              </button>
              <div className="tt-menu-divider" />
              <button
                type="button"
                className="tt-menu-item"
                style={{ color: "var(--danger)" }}
                onClick={() => deleteTopLevelNode(hoveredBlock.index)}
              >
                <Trash2 size={13} /> 刪除區塊
              </button>
            </div>
          )}
        </div>
      )}

      {/* Floating Selection Formatting & AI Toolbar (Notion Bubble Menu) */}
      {!readOnly && editor && bubblePos && (
        <div
          className="tt-bubble-bar"
          style={{ top: `${bubblePos.top}px`, left: `${bubblePos.left}px` }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className={`tt-bubble-btn ${editor.isActive("bold") ? "active" : ""}`}
            title="粗體 (Ctrl+B)"
            onClick={() => editor.chain().focus().toggleBold().run()}
          >
            <Bold size={13} />
          </button>
          <button
            type="button"
            className={`tt-bubble-btn ${editor.isActive("italic") ? "active" : ""}`}
            title="斜體 (Ctrl+I)"
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <Italic size={13} />
          </button>
          <button
            type="button"
            className={`tt-bubble-btn ${editor.isActive("underline") ? "active" : ""}`}
            title="底線 (Ctrl+U)"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            <UnderlineIcon size={13} />
          </button>
          <button
            type="button"
            className={`tt-bubble-btn ${editor.isActive("strike") ? "active" : ""}`}
            title="刪除線"
            onClick={() => editor.chain().focus().toggleStrike().run()}
          >
            <Strikethrough size={13} />
          </button>
          <button
            type="button"
            className={`tt-bubble-btn ${editor.isActive("code") ? "active" : ""}`}
            title="行內程式碼"
            onClick={() => editor.chain().focus().toggleCode().run()}
          >
            <Code size={13} />
          </button>
          <button
            type="button"
            className={`tt-bubble-btn ${editor.isActive("highlight") ? "active" : ""}`}
            title="螢光標記"
            onClick={() => editor.chain().focus().toggleHighlight().run()}
          >
            <Highlighter size={13} />
          </button>
          <button
            type="button"
            className={`tt-bubble-btn ${editor.isActive("link") ? "active" : ""}`}
            title="插入超連結"
            onClick={() => {
              const prev = editor.getAttributes("link").href || "";
              const url = window.prompt("輸入連結網址 (https://...)", prev);
              if (url === null) return;
              if (!url) editor.chain().focus().unsetLink().run();
              else editor.chain().focus().setLink({ href: url }).run();
            }}
          >
            <Link2 size={13} />
          </button>
          <span className="tt-bubble-sep" />
          <button
            type="button"
            className="tt-bubble-ai-btn"
            disabled={aiBusy}
            title="用 OpenJarvis AI 潤飾改寫"
            onClick={() => runInlineAi("rewrite")}
          >
            <Sparkles size={12} /> {aiBusy ? "處理中..." : "AI 改寫"}
          </button>
          <button
            type="button"
            className="tt-bubble-ai-btn"
            disabled={aiBusy}
            onClick={() => runInlineAi("summarize")}
          >
            摘要
          </button>
          <button
            type="button"
            className="tt-bubble-ai-btn"
            disabled={aiBusy}
            onClick={() => runInlineAi("translate")}
          >
            翻譯
          </button>
        </div>
      )}

      {/* Notion-style Slash Command Palette */}
      {!readOnly && slashState && (
        <div
          className="tt-slash-menu"
          style={{ top: `${slashState.top}px`, left: `${slashState.left}px` }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="tt-slash-head">基礎區塊與媒體</div>
          {filteredSlashCommands.length === 0 ? (
            <div className="ln-meta" style={{ padding: "8px 10px" }}>
              找不到符合「/{slashState.query}」的指令
            </div>
          ) : (
            filteredSlashCommands.map((cmd, idx) => {
              const Icon = cmd.icon;
              return (
                <button
                  key={cmd.id}
                  type="button"
                  className={`tt-slash-item ${idx === slashIndex ? "active" : ""}`}
                  onMouseEnter={() => setSlashIndex(idx)}
                  onClick={() => executeSlashCommand(cmd)}
                >
                  <span className="tt-slash-icon">
                    <Icon size={15} />
                  </span>
                  <span className="tt-slash-text">
                    <strong>{cmd.label}</strong>
                    <span>{cmd.desc}</span>
                  </span>
                </button>
              );
            })
          )}
          {allPages.length > 0 && !slashState.query && (
            <>
              <div className="tt-slash-head" style={{ marginTop: "6px" }}>
                插入雙向頁面連結
              </div>
              {allPages.slice(0, 4).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="tt-slash-item"
                  onClick={() => {
                    if (!editor) return;
                    editor
                      .chain()
                      .focus()
                      .deleteRange({ from: slashState.from, to: slashState.to })
                      .insertContent(`[[${p.title}]] `)
                      .run();
                    setSlashState(null);
                  }}
                >
                  <span className="tt-slash-icon">
                    <FileText size={14} />
                  </span>
                  <span className="tt-slash-text">
                    <strong>[[{p.title}]]</strong>
                    <span>連結至既有筆記</span>
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {/* Core TipTap Seamless ProseMirror Document */}
      <EditorContent editor={editor} className="tt-prosemirror-host" />

      {/* Quick linked pages hint if any [[Page]] mentions exist */}
      {onNavigate && allPages.length > 0 && (
        <div className="tt-editor-footer-hint">
          提示：輸入 <code>/</code> 開啟區塊選單、選取文字呼叫格式與 AI 工具列，或直接輸入 <code># </code>、<code>- </code>、<code>[] </code>、<code>&gt; </code> 快速排版。
        </div>
      )}
    </div>
  );
}
