import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EditorContent,
  Node,
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  mergeAttributes,
  useEditor,
  wrappingInputRule,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Highlight from "@tiptap/extension-highlight";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { common, createLowlight } from "lowlight";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Bookmark,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Code,
  Code2,
  Columns2,
  Combine,
  Copy,
  Database,
  FileText,
  Globe,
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
  ListTree,
  Minus,
  Network,
  Pilcrow,
  Play,
  Plus,
  Quote,
  RefreshCw,
  Sigma,
  Sparkles,
  Split,
  Strikethrough,
  Table2,
  Trash2,
  Underline as UnderlineIcon,
  Upload,
} from "lucide-react";

const lowlight = createLowlight(common);

const CODE_LANGUAGES: Array<{ id: string; label: string }> = [
  { id: "auto", label: "自動偵測 (Auto)" },
  { id: "python", label: "Python" },
  { id: "javascript", label: "JavaScript" },
  { id: "typescript", label: "TypeScript" },
  { id: "sql", label: "SQL" },
  { id: "bash", label: "Bash / Shell" },
  { id: "json", label: "JSON" },
  { id: "html", label: "HTML / XML" },
  { id: "css", label: "CSS" },
  { id: "markdown", label: "Markdown" },
  { id: "yaml", label: "YAML" },
  { id: "cpp", label: "C / C++" },
  { id: "java", label: "Java" },
  { id: "go", label: "Go" },
  { id: "rust", label: "Rust" },
  { id: "plaintext", label: "純文字" },
];
import mermaid from "mermaid";
import { apiJson, BlockItem, PageSummary } from "../api";
import { PHASE2_EXTENSIONS } from "./phase2Blocks";
import { blocksToTiptapDoc, runsToText, tiptapDocToBlocks } from "./tiptapCodec";

export { runsToText };

/* ============================================================================
   Mermaid Live SVG Preview (Official Mermaid Engine + Headless Fallback)
   ============================================================================ */
let mermaidSeq = 0;

function MermaidFallbackSvg({ source }: { source: string }) {
  const edges: Array<{ from: string; to: string }> = [];
  const labels: Record<string, string> = {};
  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line || /^(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|mindmap)/i.test(line)) continue;
    const parts = line.split(/\s*--?>+\s*/);
    if (parts.length >= 2) {
      const parsed = parts.map((p) => {
        const m = p.trim().match(/^([A-Za-z0-9_]+)(?:\["?([^"\]]+)"?\])?/);
        return m ? { id: m[1], label: m[2] } : null;
      });
      for (let i = 0; i < parsed.length - 1; i++) {
        const a = parsed[i];
        const b = parsed[i + 1];
        if (a && b) {
          if (a.label) labels[a.id] = a.label;
          if (b.label) labels[b.id] = b.label;
          edges.push({ from: a.id, to: b.id });
        }
      }
    }
  }
  const nodeIds = Array.from(new Set(edges.flatMap((e) => [e.from, e.to])));
  if (nodeIds.length === 0) {
    return (
      <div className="ln-meta" style={{ padding: "12px", background: "var(--code-bg)", borderRadius: "6px" }}>
        Mermaid 圖表（{source.split("\n").length} 行）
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

function MermaidPreview({ source }: { source: string }) {
  const [svgHtml, setSvgHtml] = useState<string>("");
  const [renderErr, setRenderErr] = useState<string | null>(null);
  const [themeKey, setThemeKey] = useState<string>(() =>
    typeof document !== "undefined" ? document.documentElement.getAttribute("data-theme") || "light" : "light"
  );

  // Use official Mermaid engine in real browsers; use sync fallback SVG in Vitest unit tests
  const canUseRealMermaid =
    typeof window !== "undefined" &&
    (import.meta as any).env?.MODE !== "test";

  useEffect(() => {
    if (!canUseRealMermaid) return;
    const observer = new MutationObserver(() => {
      const next = document.documentElement.getAttribute("data-theme") || "light";
      setThemeKey(next);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, [canUseRealMermaid]);

  useEffect(() => {
    if (!canUseRealMermaid) return;
    const trimmed = (source || "").trim();
    if (!trimmed) {
      setSvgHtml("");
      setRenderErr(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const isDark = themeKey === "dark";
        mermaid.initialize({
          startOnLoad: false,
          theme: "base",
          securityLevel: "loose",
          flowchart: {
            curve: "basis",
            nodeSpacing: 34,
            rankSpacing: 42,
            padding: 12,
          },
          themeVariables: isDark
            ? {
                background: "transparent",
                primaryColor: "#252320",
                primaryTextColor: "#EAE6DF",
                primaryBorderColor: "#C44D5E",
                lineColor: "#9A948A",
                secondaryColor: "#2E2B27",
                tertiaryColor: "#1F1D1B",
                fontFamily: "var(--font-sans)",
                fontSize: "13px",
              }
            : {
                background: "transparent",
                primaryColor: "#FFFDF9",
                primaryTextColor: "#2C2A27",
                primaryBorderColor: "#7F0019",
                lineColor: "#78736A",
                secondaryColor: "#F6F3EC",
                tertiaryColor: "#FAF8F4",
                fontFamily: "var(--font-sans)",
                fontSize: "13px",
              },
        });
        const id = `ln_mermaid_${++mermaidSeq}`;
        const { svg } = await mermaid.render(id, trimmed);
        if (!cancelled) {
          setSvgHtml(svg);
          setRenderErr(null);
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : "Mermaid 語法錯誤";
          setRenderErr(msg.split("\n")[0]);
        }
      }
    }, 160);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [source, themeKey, canUseRealMermaid]);

  if (!canUseRealMermaid) {
    return <MermaidFallbackSvg source={source} />;
  }

  return (
    <div
      style={{
        background: "var(--code-bg)",
        borderRadius: "6px",
        border: "1px solid var(--border-subtle)",
        padding: "12px",
        overflowX: "auto",
        minHeight: "64px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "8px",
      }}
    >
      {svgHtml ? (
        <div
          className="tt-mermaid-svg"
          style={{ width: "100%", display: "flex", justifyContent: "center" }}
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />
      ) : !renderErr ? (
        <span className="ln-meta">渲染 Mermaid 圖表中...</span>
      ) : null}
      {renderErr && (
        <div
          className="ln-badge ln-badge-error"
          style={{ width: "100%", fontSize: "11.5px", padding: "5px 8px", textAlign: "left" }}
        >
          語法提示：{renderErr}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   Custom TipTap Nodes: Callout, MermaidBlock, MediaBlock, Styled Table Cells
   ============================================================================ */
const TABLE_CELL_BG_SWATCHES: Array<{ id: string; label: string; css: string }> = [
  { id: "", label: "無底色", css: "transparent" },
  { id: "sand", label: "暖米", css: "rgba(180, 140, 80, 0.14)" },
  { id: "rose", label: "淡紅", css: "rgba(127, 0, 25, 0.10)" },
  { id: "sage", label: "淡綠", css: "rgba(45, 118, 72, 0.12)" },
  { id: "slate", label: "淡藍", css: "rgba(56, 102, 160, 0.12)" },
  { id: "mist", label: "淺灰", css: "rgba(120, 120, 120, 0.12)" },
];

function cellBgToCss(bg?: string | null): string | null {
  if (!bg) return null;
  const hit = TABLE_CELL_BG_SWATCHES.find((s) => s.id === bg);
  return hit ? hit.css : bg;
}

const extraTableCellAttrs = {
  bgColor: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute("data-bg") || null,
    renderHTML: (attrs: Record<string, any>) => {
      const css = cellBgToCss(attrs.bgColor);
      if (!css) return {};
      return { "data-bg": attrs.bgColor, style: `background-color: ${css};` };
    },
  },
  textAlign: {
    default: null,
    parseHTML: (el: HTMLElement) => el.getAttribute("data-align") || el.style.textAlign || null,
    renderHTML: (attrs: Record<string, any>) => {
      if (!attrs.textAlign || attrs.textAlign === "left") return {};
      return { "data-align": attrs.textAlign, style: `text-align: ${attrs.textAlign};` };
    },
  },
};

const StyledTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...extraTableCellAttrs,
    };
  },
});

const StyledTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...extraTableCellAttrs,
    };
  },
});

function parseTsvOrMarkdownTable(raw: string): string[][] | null {
  const text = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!text) return null;
  const lines = text.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;

  // Case 1: Markdown table (| a | b |\n| --- | --- |)
  if (lines[0].includes("|") && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[1])) {
    const splitMd = (line: string) => {
      let s = line.trim();
      if (s.startsWith("|")) s = s.slice(1);
      if (s.endsWith("|")) s = s.slice(0, -1);
      return s.split("|").map((c) => c.trim());
    };
    const rows = [splitMd(lines[0]), ...lines.slice(2).map(splitMd)];
    const cols = Math.max(...rows.map((r) => r.length));
    if (cols < 2) return null;
    return rows.map((r) => [...r, ...Array(cols - r.length).fill("")]);
  }

  // Case 2: Tab-separated values (Excel / Google Sheets copy)
  if (lines.every((l) => l.includes("\t"))) {
    const rows = lines.map((l) => l.split("\t").map((c) => c.trim()));
    const cols = Math.max(...rows.map((r) => r.length));
    if (cols < 2) return null;
    return rows.map((r) => [...r, ...Array(cols - r.length).fill("")]);
  }

  return null;
}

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

/* Notion-style Toggle List & Toggle Heading Block (> / > # / > ## / > ###) */
const TOGGLE_HEADING_STYLES: Record<number, React.CSSProperties> = {
  0: { fontSize: "15.5px", fontWeight: 500, lineHeight: 1.7 },
  1: { fontSize: "1.65em", fontWeight: 700, lineHeight: 1.35, letterSpacing: "-0.02em" },
  2: { fontSize: "1.32em", fontWeight: 600, lineHeight: 1.4, letterSpacing: "-0.015em" },
  3: { fontSize: "1.1em", fontWeight: 600, lineHeight: 1.45 },
};

function ToggleNodeView({ node, updateAttributes, editor }: any) {
  const collapsed = Boolean(node.attrs.collapsed);
  const headingLevel = Math.min(3, Math.max(0, Number(node.attrs.headingLevel || 0)));
  const externalTitle: string = node.attrs.title || "";
  const editable = editor?.isEditable !== false;

  const [localTitle, setLocalTitle] = useState(externalTitle);
  const isComposingRef = useRef(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isComposingRef.current && externalTitle !== localTitle) {
      setLocalTitle(externalTitle);
    }
  }, [externalTitle]);

  useEffect(() => {
    if (editable && !externalTitle && !(node.textContent || "").trim()) {
      titleRef.current?.focus();
    }
  }, []);

  const commitTitleValue = (rawVal: string) => {
    // Support Notion-style `# `, `## `, `### ` at start of toggle title to change heading level
    const hm = rawVal.match(/^(#{1,3})\s(.*)$/);
    if (hm) {
      const nextLvl = hm[1].length;
      const rest = hm[2];
      setLocalTitle(rest);
      updateAttributes({ title: rest, headingLevel: nextLvl });
      return;
    }
    setLocalTitle(rawVal);
    updateAttributes({ title: rawVal });
  };

  return (
    <NodeViewWrapper className="tt-toggle-wrap" data-type="toggle-block">
      <div className="tt-toggle-head" contentEditable={false} style={{ alignItems: headingLevel > 0 ? "center" : "flex-start" }}>
        <button
          type="button"
          className="tt-toggle-btn"
          aria-label={collapsed ? "展開折疊內容" : "收合折疊內容"}
          aria-expanded={!collapsed}
          onClick={() => updateAttributes({ collapsed: !collapsed })}
        >
          {collapsed ? <ChevronRight size={headingLevel === 1 ? 19 : 15} /> : <ChevronDown size={headingLevel === 1 ? 19 : 15} />}
        </button>
        <input
          ref={titleRef}
          className="tt-toggle-title-input"
          style={TOGGLE_HEADING_STYLES[headingLevel]}
          placeholder={headingLevel > 0 ? `折疊標題 H${headingLevel}...` : "折疊清單標題（輸入 # / ## / ### 可變大標題）..."}
          value={localTitle}
          readOnly={!editable}
          onCompositionStart={() => {
            isComposingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            isComposingRef.current = false;
            commitTitleValue(e.currentTarget.value);
          }}
          onChange={(e) => {
            const val = e.target.value;
            setLocalTitle(val);
            if (!isComposingRef.current) {
              commitTitleValue(val);
            }
          }}
          onKeyDown={(e) => {
            if (isComposingRef.current) return;
            if (e.key === "Backspace" && headingLevel > 0 && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0) {
              e.preventDefault();
              updateAttributes({ headingLevel: 0 });
              return;
            }
            if (e.key === "Enter") {
              e.preventDefault();
              if (collapsed) updateAttributes({ collapsed: false });
              const firstEditable = bodyRef.current?.querySelector("p");
              if (firstEditable) {
                const pos = editor?.view?.posAtDOM(firstEditable, 0);
                if (typeof pos === "number") editor.chain().focus(pos).run();
              }
            }
          }}
        />
      </div>
      <div ref={bodyRef} className="tt-toggle-body" style={{ display: collapsed ? "none" : "block" }}>
        <NodeViewContent />
      </div>
    </NodeViewWrapper>
  );
}

const ToggleBlockNode = Node.create({
  name: "toggleBlock",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      title: { default: "" },
      collapsed: { default: false },
      headingLevel: { default: 0 },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="toggle-block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "toggle-block" }), 0];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ToggleNodeView);
  },
  addInputRules() {
    return [
      wrappingInputRule({
        find: /^\s*>\s(#{1,3})\s$/,
        type: this.type,
        getAttributes: (match) => ({ headingLevel: match[1].length }),
      }),
      wrappingInputRule({
        find: /^\s*>\s$/,
        type: this.type,
      }),
    ];
  },
});

/* Notion-style Quote Block (| or " shortcut instead of >) */
const NotionBlockquote = Node.create({
  name: "blockquote",
  group: "block",
  content: "block+",
  defining: true,
  parseHTML() {
    return [{ tag: "blockquote" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["blockquote", mergeAttributes(HTMLAttributes), 0];
  },
  addCommands() {
    return {
      toggleBlockquote:
        () =>
        ({ commands }: any) =>
          commands.toggleWrap(this.name),
    } as any;
  },
  addInputRules() {
    return [
      wrappingInputRule({
        find: /^\s*(?:\||")\s$/,
        type: this.type,
      }),
    ];
  },
});

/* Syntax-Highlighted Code Block with Auto-Detect & Language Selector */
function CodeBlockNodeView({ node, updateAttributes, editor }: any) {
  const [copied, setCopied] = useState(false);
  const editable = editor?.isEditable !== false;
  const rawLang: string = node.attrs.language || "";
  const selectedVal = rawLang || "auto";
  const textContent: string = node.textContent || "";

  const detectedLang = useMemo(() => {
    if (selectedVal !== "auto" || !textContent.trim()) return null;
    try {
      const res: any = lowlight.highlightAuto(textContent);
      return res?.data?.language || null;
    } catch {
      return null;
    }
  }, [selectedVal, textContent]);

  return (
    <NodeViewWrapper className="tt-code-wrapper">
      <div className="tt-code-header" contentEditable={false}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <select
            aria-label="程式語言"
            className="tt-code-lang-select"
            disabled={!editable}
            value={selectedVal}
            onChange={(e) => {
              const v = e.target.value;
              updateAttributes({ language: v === "auto" ? null : v });
            }}
          >
            {CODE_LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
          {selectedVal === "auto" && detectedLang && (
            <span className="ln-meta" style={{ fontSize: "11px" }}>
              偵測：{detectedLang}
            </span>
          )}
        </div>
        <button
          type="button"
          className="tt-tb-btn"
          title="複製程式碼"
          onClick={() => {
            navigator.clipboard?.writeText(textContent);
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? "已複製" : "複製"}</span>
        </button>
      </div>
      <pre>
        <NodeViewContent as={"code" as any} className={rawLang ? `language-${rawLang}` : undefined} />
      </pre>
    </NodeViewWrapper>
  );
}

const EnhancedCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView);
  },
}).configure({
  lowlight,
  defaultLanguage: null,
});

function MermaidNodeView({ node, updateAttributes, editor }: any) {
  const externalSource: string = node.attrs.source || "";
  const viewMode: string = node.attrs.viewMode || "split";
  const editable = editor?.isEditable !== false;
  const [localSource, setLocalSource] = useState(externalSource);
  const isComposingRef = useRef(false);

  useEffect(() => {
    if (!isComposingRef.current && externalSource !== localSource) {
      setLocalSource(externalSource);
    }
  }, [externalSource]);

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
            rows={Math.max(4, localSource.split("\n").length)}
            value={localSource}
            placeholder={"flowchart LR\n  A[輸入] --> B[處理] --> C[輸出]"}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={(e) => {
              isComposingRef.current = false;
              const v = e.currentTarget.value;
              setLocalSource(v);
              updateAttributes({ source: v });
            }}
            onChange={(e) => {
              const v = e.target.value;
              setLocalSource(v);
              if (!isComposingRef.current) {
                updateAttributes({ source: v });
              }
            }}
          />
        )}
        {viewMode !== "code" && <MermaidPreview source={localSource} />}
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
    id: "toggle",
    label: "可折疊清單 Toggle",
    desc: "可展開／收合內容（快捷：> 空白）",
    keywords: "toggle collapse details 折疊 摺疊 清單",
    icon: ChevronRight,
    run: (ed) =>
      ed
        .chain()
        .focus()
        .insertContent({
          type: "toggleBlock",
          attrs: { title: "", collapsed: false },
          content: [{ type: "paragraph" }],
        })
        .run(),
  },
  {
    id: "quote",
    label: "引言區塊",
    desc: "摘錄或重點引用（快捷：| 空白 或 \" 空白）",
    keywords: "quote blockquote 引言 引用",
    icon: Quote,
    run: (ed) => ed.chain().focus().toggleBlockquote().run(),
  },
  {
    id: "table",
    label: "一般表格 Table",
    desc: "Sheets 手感內嵌表格（支援欄寬拖曳、合併、Excel 貼上）",
    keywords: "table grid sheet 表格 一般表格 試算表",
    icon: Table2,
    run: (ed) => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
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
    id: "math",
    label: "LaTeX 數學公式",
    desc: "KaTeX 即時渲染數學方程式",
    keywords: "math latex katex equation 數學 公式",
    icon: Sigma,
    run: (ed) => ed.chain().focus().insertContent({ type: "mathBlock", attrs: { latex: "E = mc^2" } }).run(),
  },
  {
    id: "toc",
    label: "自動目錄 TOC",
    desc: "自動偵測 H1–H3 標題生成跳轉目錄",
    keywords: "toc contents outline 目錄 大綱",
    icon: ListTree,
    run: (ed) => ed.chain().focus().insertContent({ type: "tocBlock" }).run(),
  },
  {
    id: "columns",
    label: "多欄排版 Columns",
    desc: "支援 2 至 5 欄自由切換並排編輯",
    keywords: "columns layout multi 多欄 並排 分欄",
    icon: Columns2,
    run: (ed) =>
      ed
        .chain()
        .focus()
        .insertContent({ type: "columnsBlock", attrs: { columns: ["左欄內容", "右欄內容"], widths: [50, 50] } })
        .run(),
  },
  {
    id: "synced",
    label: "跨頁同步區塊 Synced",
    desc: "修改一處，所有引用同 ID 的頁面即時同步",
    keywords: "synced sync mirror 同步 區塊",
    icon: RefreshCw,
    run: (ed) =>
      ed
        .chain()
        .focus()
        .insertContent({ type: "syncedBlock", attrs: { syncId: `sync_${Math.random().toString(36).slice(2, 8)}`, text: "" } })
        .run(),
  },
  {
    id: "button",
    label: "動作按鈕 Button",
    desc: "一鍵插入範本、寫入資料庫或觸發 AI",
    keywords: "button action trigger 按鈕 動作",
    icon: Play,
    run: (ed) => ed.chain().focus().insertContent({ type: "actionButton" }).run(),
  },
  {
    id: "bookmark",
    label: "網頁書籤 Bookmark",
    desc: "貼上網址自動抓取標題、圖示與摘要",
    keywords: "bookmark web link url 書籤 網址",
    icon: Bookmark,
    run: (ed) => ed.chain().focus().insertContent({ type: "bookmarkBlock" }).run(),
  },
  {
    id: "embed",
    label: "網頁嵌入 Embed",
    desc: "內嵌 YouTube、Figma、Google Docs、Maps 等",
    keywords: "embed iframe youtube figma 嵌入 網頁",
    icon: Globe,
    run: (ed) => ed.chain().focus().insertContent({ type: "embedBlock" }).run(),
  },
  {
    id: "linked_db",
    label: "內嵌資料庫 Linked View",
    desc: "在筆記頁面中直接嵌入互動資料庫視圖",
    keywords: "database db linked view 資料庫 內嵌 連結視圖",
    icon: Database,
    run: (ed) => ed.chain().focus().insertContent({ type: "linkedDatabase" }).run(),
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

  // Active table toolbar state
  const [inTable, setInTable] = useState(false);
  const [tableCopied, setTableCopied] = useState(false);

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
        blockquote: false,
        codeBlock: false,
      }),
      NotionBlockquote,
      ToggleBlockNode,
      EnhancedCodeBlock,
      Placeholder.configure({
        placeholder: ({ node }) => {
          if (node.type.name === "heading") return "輸入標題...";
          return "開始輸入，或按 / 開啟指令選單（支援 # 標題、- 清單、[] 待辦、> 折疊、| 引言）";
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight,
      Table.configure({
        resizable: true,
        allowTableNodeSelection: true,
      }),
      TableRow,
      StyledTableHeader,
      StyledTableCell,
      CalloutNode,
      MermaidBlockNode,
      MediaBlockNode,
      ...PHASE2_EXTENSIONS,
    ],
    content: initialDoc,
    editable: !readOnly,
    editorProps: {
      handlePaste: (_view, event) => {
        const html = event.clipboardData?.getData("text/html") || "";
        // Let TipTap handle native HTML <table> pastes directly
        if (/<table[\s>]/i.test(html)) return false;
        const plain = event.clipboardData?.getData("text/plain") || "";
        const parsed = parseTsvOrMarkdownTable(plain);
        if (!parsed || !editor || editor.isActive("codeBlock")) return false;
        event.preventDefault();
        const tableRows = parsed.map((row, rIdx) => ({
          type: "tableRow",
          content: row.map((cell) => ({
            type: rIdx === 0 ? "tableHeader" : "tableCell",
            content: [{ type: "paragraph", content: cell ? [{ type: "text", text: cell }] : undefined }],
          })),
        }));
        editor.chain().focus().insertContent({ type: "table", content: tableRows }).run();
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      isInternalUpdateRef.current = true;
      const nextBlocks = tiptapDocToBlocks(ed.getJSON());
      onChangeRef.current(nextBlocks);
      updateSlashMenu(ed);
      updateBubbleMenu(ed);
      setInTable(ed.isActive("table"));
    },
    onSelectionUpdate: ({ editor: ed }) => {
      updateSlashMenu(ed);
      updateBubbleMenu(ed);
      setInTable(ed.isActive("table"));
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
    if (!containerRef.current || !ed || !ed.isEditable) {
      setBubblePos(null);
      return;
    }
    const sel = ed.state.selection;
    // Ignore empty selections and atom NodeSelections (e.g. TOC / Mermaid / Math focus on load)
    if (sel.empty || sel.node) {
      setBubblePos(null);
      return;
    }
    const selectedText = ed.state.doc.textBetween(sel.from, sel.to, " ").trim();
    if (!selectedText) {
      setBubblePos(null);
      return;
    }
    try {
      const { from, to } = sel;
      const start = ed.view.coordsAtPos(from);
      const end = ed.view.coordsAtPos(to);
      const rect = containerRef.current.getBoundingClientRect();
      const midX = (start.left + end.right) / 2 - rect.left;
      const top = Math.max(4, start.top - rect.top - 44);
      const barWidth = 390;
      const clampedLeft = Math.max(4, Math.min(midX - barWidth / 2, Math.max(4, rect.width - barWidth - 4)));
      setBubblePos({ top, left: clampedLeft });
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

  const copyActiveTableAsTsv = () => {
    if (!editor) return;
    const { $from } = editor.state.selection;
    let tableNode: any = null;
    for (let d = $from.depth; d > 0; d--) {
      if ($from.node(d).type.name === "table") {
        tableNode = $from.node(d);
        break;
      }
    }
    if (!tableNode) return;
    const lines: string[] = [];
    tableNode.forEach((row: any) => {
      const cells: string[] = [];
      row.forEach((cell: any) => {
        cells.push(cell.textContent.replace(/\t/g, " ").replace(/\n/g, " "));
      });
      lines.push(cells.join("\t"));
    });
    navigator.clipboard?.writeText(lines.join("\n"));
    setTableCopied(true);
    setTimeout(() => setTableCopied(false), 1600);
  };

  const setCellAttr = (attr: string, value: any) => {
    if (!editor) return;
    editor.chain().focus().setCellAttribute(attr, value).run();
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

      {/* Sticky Table Controls Toolbar when cursor is inside a Simple Table */}
      {!readOnly && editor && inTable && (
        <div
          className="tt-table-toolbar"
          role="toolbar"
          aria-label="表格工具列"
          onMouseDown={(e) => e.preventDefault()}
        >
          <span className="tt-table-tb-group">
            <button type="button" className="tt-tb-btn" title="上方插入列" onClick={() => editor.chain().focus().addRowBefore().run()}>
              +上列
            </button>
            <button type="button" className="tt-tb-btn" title="下方插入列" onClick={() => editor.chain().focus().addRowAfter().run()}>
              +下列
            </button>
            <button type="button" className="tt-tb-btn tt-tb-danger" title="刪除目前列" onClick={() => editor.chain().focus().deleteRow().run()}>
              刪列
            </button>
          </span>
          <span className="tt-bubble-sep" />
          <span className="tt-table-tb-group">
            <button type="button" className="tt-tb-btn" title="左側插入欄" onClick={() => editor.chain().focus().addColumnBefore().run()}>
              +左欄
            </button>
            <button type="button" className="tt-tb-btn" title="右側插入欄" onClick={() => editor.chain().focus().addColumnAfter().run()}>
              +右欄
            </button>
            <button type="button" className="tt-tb-btn tt-tb-danger" title="刪除目前欄" onClick={() => editor.chain().focus().deleteColumn().run()}>
              刪欄
            </button>
          </span>
          <span className="tt-bubble-sep" />
          <span className="tt-table-tb-group">
            <button type="button" className="tt-tb-btn" title="切換表頭列" onClick={() => editor.chain().focus().toggleHeaderRow().run()}>
              表頭列
            </button>
            <button type="button" className="tt-tb-btn" title="切換表頭欄" onClick={() => editor.chain().focus().toggleHeaderColumn().run()}>
              表頭欄
            </button>
            <button type="button" className="tt-tb-btn" title="合併選取的儲存格" onClick={() => editor.chain().focus().mergeCells().run()}>
              <Combine size={12} /> 合併
            </button>
            <button type="button" className="tt-tb-btn" title="拆分儲存格" onClick={() => editor.chain().focus().splitCell().run()}>
              <Split size={12} /> 拆分
            </button>
          </span>
          <span className="tt-bubble-sep" />
          <span className="tt-table-tb-group">
            <button type="button" className="tt-tb-btn" title="靠左對齊" onClick={() => setCellAttr("textAlign", "left")}>
              <AlignLeft size={12} />
            </button>
            <button type="button" className="tt-tb-btn" title="置中對齊" onClick={() => setCellAttr("textAlign", "center")}>
              <AlignCenter size={12} />
            </button>
            <button type="button" className="tt-tb-btn" title="靠右對齊" onClick={() => setCellAttr("textAlign", "right")}>
              <AlignRight size={12} />
            </button>
          </span>
          <span className="tt-bubble-sep" />
          <span className="tt-table-tb-group" title="儲存格底色">
            {TABLE_CELL_BG_SWATCHES.map((sw) => (
              <button
                key={sw.id || "clear"}
                type="button"
                className="tt-tb-swatch"
                title={`儲存格底色：${sw.label}`}
                style={{ background: sw.id ? sw.css : "var(--bg-elevated)" }}
                onClick={() => setCellAttr("bgColor", sw.id || null)}
              >
                {!sw.id ? "×" : ""}
              </button>
            ))}
          </span>
          <span className="tt-bubble-sep" />
          <span className="tt-table-tb-group">
            <button type="button" className="tt-tb-btn" title="複製整張表格為 TSV，可直接貼到 Excel / Google Sheets" onClick={copyActiveTableAsTsv}>
              <Copy size={12} /> {tableCopied ? "已複製 TSV" : "複製給 Excel"}
            </button>
            <button type="button" className="tt-tb-btn tt-tb-danger" title="刪除整張表格" onClick={() => editor.chain().focus().deleteTable().run()}>
              <Trash2 size={12} /> 刪表
            </button>
          </span>
        </div>
      )}

      {/* Core TipTap Seamless ProseMirror Document */}
      <EditorContent editor={editor} className="tt-prosemirror-host" />

      {/* Quick linked pages hint if any [[Page]] mentions exist */}
      {onNavigate && allPages.length > 0 && (
        <div className="tt-editor-footer-hint">
          提示：輸入 <code>/</code> 開啟區塊選單、選取文字呼叫格式與 AI 工具列，或輸入 <code># </code> 標題、<code>- </code> 清單、<code>[] </code> 待辦、<code>&gt; </code> 折疊、<code>| </code> 引言、<code>```</code> 程式碼。
        </div>
      )}
    </div>
  );
}
