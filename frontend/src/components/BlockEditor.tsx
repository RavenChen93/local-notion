import { useState } from "react";
import { apiJson, BlockItem, InlineRun, PageSummary } from "../api";

export const BLOCK_TYPE_OPTIONS = [
  { type: "paragraph", label: "Paragraph" },
  { type: "heading_1", label: "Heading 1" },
  { type: "heading_2", label: "Heading 2" },
  { type: "heading_3", label: "Heading 3" },
  { type: "toggle_heading_1", label: "Toggle H1" },
  { type: "toggle_heading_2", label: "Toggle H2" },
  { type: "toggle_heading_3", label: "Toggle H3" },
  { type: "bulleted_list", label: "Bulleted List" },
  { type: "numbered_list", label: "Numbered List" },
  { type: "to_do", label: "To-do Checkbox" },
  { type: "toggle", label: "Toggle Block" },
  { type: "quote", label: "Quote" },
  { type: "callout", label: "Callout" },
  { type: "divider", label: "Divider" },
  { type: "code", label: "Code Block" },
  { type: "mermaid", label: "Mermaid Diagram" },
  { type: "image", label: "Image" },
  { type: "file", label: "File / PDF Attachment" },
  { type: "audio", label: "Audio Player" },
  { type: "video", label: "Video Player" },
];

export function runsToText(runs: InlineRun[]): string {
  return (runs || [])
    .map((r) => {
      if (r.type === "page_mention") return `[[${r.title || ""}]]`;
      if (r.type === "date_mention") return `@${r.date || r.label || ""}`;
      return r.text || "";
    })
    .join("");
}

export function textToRuns(text: string, existingMarks?: InlineRun["marks"]): InlineRun[] {
  if (!text) return [];
  return [{ type: "text", text, marks: existingMarks || [] }];
}

function makeBlock(type = "paragraph", text = ""): BlockItem {
  const id = `blk_${Math.random().toString(36).slice(2, 10)}`;
  const props: Record<string, any> = {};
  if (type === "to_do") props.checked = false;
  if (type.startsWith("toggle")) props.collapsed = false;
  if (type === "callout") {
    props.icon = "💡";
    props.bg_color = "amber";
  }
  if (type === "code") {
    props.language = "python";
    props.wrap = true;
    props.show_line_numbers = true;
  }
  if (type === "mermaid") {
    props.view_mode = "split";
  }
  return {
    id,
    type,
    props,
    content: text ? textToRuns(text) : [],
    children: [],
  };
}

function MermaidPreview({ source }: { source: string }) {
  const edges: Array<{ from: string; to: string }> = [];
  const labels: Record<string, string> = {};
  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("flowchart") || line.startsWith("graph")) continue;
    const m = line.match(/([A-Za-z0-9_]+)(?:\["?([^"\]]+)"?\])?\s*--?>+\s*([A-Za-z0-9_]+)(?:\["?([^"\]]+)"?\])?/);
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
      <div className="ln-meta" style={{ padding: "12px", background: "var(--bg-canvas)", borderRadius: "6px" }}>
        Mermaid diagram ({source.split("\n").length} lines)
      </div>
    );
  }
  const width = Math.max(320, nodeIds.length * 150);
  return (
    <svg width="100%" viewBox={`0 0 ${width} 90`} style={{ background: "var(--bg-canvas)", borderRadius: "6px", border: "1px solid var(--border-hairline)" }}>
      {edges.map((e, i) => {
        const x1 = nodeIds.indexOf(e.from) * 145 + 115;
        const x2 = nodeIds.indexOf(e.to) * 145 + 20;
        return <line key={i} x1={x1} y1={45} x2={x2} y2={45} stroke="#5C564E" strokeWidth="2" />;
      })}
      {nodeIds.map((nid, idx) => (
        <g key={nid} transform={`translate(${idx * 145 + 15}, 22)`}>
          <rect width="105" height="46" rx="8" fill="#FFFFFF" stroke="#2F6FED" strokeWidth="1.5" />
          <text x="52" y="27" textAnchor="middle" fontSize="11" fill="#1F1D1A">
            {(labels[nid] || nid).slice(0, 14)}
          </text>
        </g>
      ))}
    </svg>
  );
}

interface Props {
  pageId?: string;
  blocks: BlockItem[];
  locked?: boolean;
  allPages?: PageSummary[];
  onChange: (nextBlocks: BlockItem[]) => void;
  onNavigate?: (route: string) => void;
}

export default function BlockEditor({
  pageId,
  blocks,
  locked = false,
  allPages = [],
  onChange,
  onNavigate,
}: Props) {
  const [slashIndex, setSlashIndex] = useState<number | null>(null);
  const [slashFilter, setSlashFilter] = useState("");
  const [inlineAiIdx, setInlineAiIdx] = useState<number | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  const safeBlocks = blocks.length > 0 ? blocks : [makeBlock("paragraph", "")];

  const updateAt = (idx: number, updater: (b: BlockItem) => BlockItem) => {
    if (locked) return;
    const next = safeBlocks.map((b, i) => (i === idx ? updater(b) : b));
    onChange(next);
  };

  const insertAfter = (idx: number, newBlock: BlockItem) => {
    if (locked) return;
    const next = [...safeBlocks.slice(0, idx + 1), newBlock, ...safeBlocks.slice(idx + 1)];
    onChange(next);
  };

  const removeAt = (idx: number) => {
    if (locked) return;
    if (safeBlocks.length <= 1) {
      onChange([makeBlock("paragraph", "")]);
      return;
    }
    onChange(safeBlocks.filter((_, i) => i !== idx));
  };

  const handleMarkdownShortcut = (idx: number, rawVal: string): boolean => {
    const shortcuts: Array<[string, string]> = [
      ["# ", "heading_1"],
      ["## ", "heading_2"],
      ["### ", "heading_3"],
      ["- ", "bulleted_list"],
      ["1. ", "numbered_list"],
      ["[] ", "to_do"],
      ["> ", "quote"],
      ["---", "divider"],
      ["```", "code"],
    ];
    for (const [prefix, targetType] of shortcuts) {
      if (rawVal === prefix || (prefix !== "---" && prefix !== "```" && rawVal.startsWith(prefix) && safeBlocks[idx].type === "paragraph" && rawVal.length === prefix.length)) {
        updateAt(idx, (b) => ({
          ...makeBlock(targetType, ""),
          id: b.id,
        }));
        return true;
      }
    }
    return false;
  };

  const toggleInlineMark = (idx: number, markType: string, extra?: Record<string, string>) => {
    updateAt(idx, (b) => {
      const currentMarks = b.content[0]?.marks || [];
      const exists = currentMarks.some((m) => m.type === markType);
      const nextMarks = exists
        ? currentMarks.filter((m) => m.type !== markType)
        : [...currentMarks, { type: markType, ...(extra || {}) }];
      const txt = runsToText(b.content);
      return { ...b, content: txt ? [{ type: "text", text: txt, marks: nextMarks }] : b.content };
    });
  };

  const appendMention = (idx: number, mention: InlineRun) => {
    updateAt(idx, (b) => ({
      ...b,
      content: [...b.content, { type: "text", text: " ", marks: [] }, mention],
    }));
  };

  const runInlineAi = async (idx: number, action: string) => {
    if (!pageId || locked) return;
    const target = safeBlocks[idx];
    const text = runsToText(target.content) || "Workspace note";
    setAiBusy(true);
    try {
      const res = await apiJson<{ result_text: string }>(`/api/pages/${pageId}/ai-inline`, {
        method: "POST",
        body: JSON.stringify({ action, selection_text: text, block_id: target.id }),
      });
      if (action === "mermaid") {
        insertAfter(idx, {
          ...makeBlock("mermaid", res.result_text),
          props: { view_mode: "split", caption: "AI Diagram" },
        });
      } else {
        updateAt(idx, (b) => ({ ...b, content: textToRuns(res.result_text) }));
      }
      setInlineAiIdx(null);
    } finally {
      setAiBusy(false);
    }
  };

  const handleUploadMedia = async (idx: number, file: File, targetType: "image" | "file" | "audio" | "video") => {
    const fd = new FormData();
    fd.append("file", file);
    const uploaded = await apiJson<{ url: string; name: string; mime: string; size: number }>(
      "/api/attachments",
      { method: "POST", body: fd }
    );
    updateAt(idx, (b) => ({
      ...b,
      type: targetType,
      props: {
        ...b.props,
        src: uploaded.url,
        name: uploaded.name,
        title: uploaded.name,
        mime: uploaded.mime,
        size: uploaded.size,
        caption: b.props.caption || "",
      },
    }));
  };

  const filteredSlash = BLOCK_TYPE_OPTIONS.filter((opt) =>
    opt.label.toLowerCase().includes(slashFilter.toLowerCase())
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      {safeBlocks.map((block, idx) => {
        const textVal = runsToText(block.content);
        const fontSize =
          block.type === "heading_1" || block.type === "toggle_heading_1"
            ? "24px"
            : block.type === "heading_2" || block.type === "toggle_heading_2"
            ? "20px"
            : block.type === "heading_3" || block.type === "toggle_heading_3"
            ? "17px"
            : "inherit";

        return (
          <div key={block.id} className="ln-block-row">
            {!locked && (
              <div className="ln-block-gutter">
                <button
                  type="button"
                  className="ln-btn ln-btn-sm"
                  title="Change Block Type (/)"
                  onClick={() => {
                    setSlashIndex(slashIndex === idx ? null : idx);
                    setSlashFilter("");
                  }}
                >
                  +
                </button>
                <button
                  type="button"
                  className="ln-btn ln-btn-sm"
                  title="Inline Formatting & AI"
                  onClick={() => setInlineAiIdx(inlineAiIdx === idx ? null : idx)}
                >
                  ✨
                </button>
              </div>
            )}

            <div style={{ flex: 1, minWidth: 0 }}>
              {block.type === "divider" ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "8px 0" }}>
                  <hr style={{ flex: 1, border: 0, borderTop: "1px solid var(--border-strong)" }} />
                  {!locked && (
                    <button type="button" className="ln-btn ln-btn-sm" onClick={() => removeAt(idx)}>
                      ×
                    </button>
                  )}
                </div>
              ) : block.type === "code" ? (
                <div className="ln-code-block">
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px", gap: "8px" }}>
                    <input
                      className="ln-input"
                      style={{ padding: "2px 6px", fontSize: "12px", width: "110px" }}
                      value={block.props.language || "python"}
                      disabled={locked}
                      onChange={(e) =>
                        updateAt(idx, (b) => ({ ...b, props: { ...b.props, language: e.target.value } }))
                      }
                    />
                    <button
                      type="button"
                      className="ln-btn ln-btn-sm"
                      onClick={() => navigator.clipboard?.writeText(textVal)}
                    >
                      Copy
                    </button>
                  </div>
                  <textarea
                    className="ln-block-input"
                    style={{ color: "#FBF9F5", fontFamily: "var(--font-mono)", fontSize: "13px", whiteSpace: block.props.wrap === false ? "pre" : "pre-wrap" }}
                    rows={Math.max(3, textVal.split("\n").length)}
                    disabled={locked}
                    value={textVal}
                    onChange={(e) => updateAt(idx, (b) => ({ ...b, content: textToRuns(e.target.value) }))}
                  />
                </div>
              ) : block.type === "mermaid" ? (
                <div className="ln-card" style={{ padding: "12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                    <span className="ln-meta">Mermaid Diagram</span>
                    <div style={{ display: "flex", gap: "4px" }}>
                      {(["split", "diagram", "code"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`ln-btn ln-btn-sm ${(block.props.view_mode || "split") === m ? "ln-btn-primary" : ""}`}
                          onClick={() => updateAt(idx, (b) => ({ ...b, props: { ...b.props, view_mode: m } }))}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: (block.props.view_mode || "split") === "split" ? "1fr 1fr" : "1fr", gap: "10px" }}>
                    {(block.props.view_mode || "split") !== "diagram" && (
                      <textarea
                        className="ln-textarea"
                        style={{ fontFamily: "var(--font-mono)", fontSize: "12px", width: "100%" }}
                        rows={4}
                        disabled={locked}
                        value={textVal}
                        placeholder={"flowchart LR\n  A[Capture] --> B[Vault]"}
                        onChange={(e) => updateAt(idx, (b) => ({ ...b, content: textToRuns(e.target.value) }))}
                      />
                    )}
                    {(block.props.view_mode || "split") !== "code" && <MermaidPreview source={textVal} />}
                  </div>
                </div>
              ) : block.type === "image" || block.type === "file" || block.type === "audio" || block.type === "video" ? (
                <div className="ln-card" style={{ padding: "12px" }}>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                    <span className="ln-badge ln-badge-info">{block.type}</span>
                    <input
                      className="ln-input"
                      style={{ flex: 1 }}
                      placeholder="Local attachment URL or path..."
                      disabled={locked}
                      value={block.props.src || ""}
                      onChange={(e) => updateAt(idx, (b) => ({ ...b, props: { ...b.props, src: e.target.value } }))}
                    />
                    {!locked && (
                      <label className="ln-btn ln-btn-sm">
                        Upload
                        <input
                          type="file"
                          hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleUploadMedia(idx, f, block.type as any);
                          }}
                        />
                      </label>
                    )}
                  </div>
                  {block.type === "image" && block.props.src && (
                    <img
                      src={block.props.src}
                      alt={block.props.caption || "attachment"}
                      style={{ maxWidth: block.props.width ? `${block.props.width}px` : "100%", marginTop: "8px", borderRadius: "6px" }}
                    />
                  )}
                  {block.type === "audio" && block.props.src && (
                    <audio controls src={block.props.src} style={{ width: "100%", marginTop: "8px" }} />
                  )}
                  {block.type === "video" && block.props.src && (
                    <video controls src={block.props.src} style={{ maxWidth: "100%", marginTop: "8px" }} />
                  )}
                  {block.type === "file" && block.props.src && (
                    <div style={{ marginTop: "8px" }}>
                      <a href={block.props.src} target="_blank" rel="noreferrer">
                        📎 {block.props.name || block.props.src}
                      </a>
                    </div>
                  )}
                </div>
              ) : (
                <div
                  className={block.type === "callout" ? "ln-callout" : undefined}
                  style={{
                    borderLeft: block.type === "quote" ? "3px solid var(--border-strong)" : undefined,
                    paddingLeft: block.type === "quote" ? "12px" : undefined,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    {block.type === "to_do" && (
                      <input
                        type="checkbox"
                        checked={Boolean(block.props.checked)}
                        disabled={locked}
                        onChange={(e) =>
                          updateAt(idx, (b) => ({ ...b, props: { ...b.props, checked: e.target.checked } }))
                        }
                      />
                    )}
                    {block.type === "bulleted_list" && <span>•</span>}
                    {block.type === "numbered_list" && <span className="ln-meta">{idx + 1}.</span>}
                    {block.type.startsWith("toggle") && (
                      <button
                        type="button"
                        className="ln-btn ln-btn-sm"
                        onClick={() =>
                          updateAt(idx, (b) => ({
                            ...b,
                            props: { ...b.props, collapsed: !b.props.collapsed },
                          }))
                        }
                      >
                        {block.props.collapsed ? "▸" : "▾"}
                      </button>
                    )}
                    {block.type === "callout" && <span>{block.props.icon || "💡"}</span>}

                    <input
                      className="ln-block-input"
                      style={{
                        fontSize,
                        fontWeight: block.type.includes("heading") ? 700 : 400,
                        textDecoration:
                          block.type === "to_do" && block.props.checked ? "line-through" : undefined,
                      }}
                      disabled={locked}
                      placeholder={idx === 0 ? "Type '/' for commands, or write Markdown..." : ""}
                      value={textVal}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v.startsWith("/")) {
                          setSlashIndex(idx);
                          setSlashFilter(v.slice(1));
                        } else if (slashIndex === idx) {
                          setSlashIndex(null);
                        }
                        if (!handleMarkdownShortcut(idx, v)) {
                          updateAt(idx, (b) => ({ ...b, content: textToRuns(v, b.content[0]?.marks) }));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          insertAfter(idx, makeBlock("paragraph", ""));
                        } else if (e.key === "Backspace" && textVal === "") {
                          e.preventDefault();
                          if (block.type !== "paragraph") {
                            updateAt(idx, (b) => ({ ...b, type: "paragraph", props: {} }));
                          } else {
                            removeAt(idx);
                          }
                        } else if (e.ctrlKey && e.key.toLowerCase() === "b") {
                          e.preventDefault();
                          toggleInlineMark(idx, "bold");
                        } else if (e.ctrlKey && e.key.toLowerCase() === "i") {
                          e.preventDefault();
                          toggleInlineMark(idx, "italic");
                        }
                      }}
                    />
                  </div>

                  {/* Render inline page mentions as clickable chips */}
                  {block.content.some((r) => r.type === "page_mention" || r.type === "date_mention") && (
                    <div style={{ display: "flex", gap: "6px", marginTop: "4px", flexWrap: "wrap" }}>
                      {block.content.map((r, ri) =>
                        r.type === "page_mention" ? (
                          <button
                            key={ri}
                            type="button"
                            className="ln-badge ln-badge-info"
                            style={{ border: "none", cursor: "pointer" }}
                            onClick={() => r.page_id && onNavigate?.(`/page/${r.page_id}`)}
                          >
                            @{r.title}
                          </button>
                        ) : r.type === "date_mention" ? (
                          <span key={ri} className="ln-badge ln-badge-warn">
                            📅 {r.date}
                          </span>
                        ) : null
                      )}
                    </div>
                  )}

                  {block.type.startsWith("toggle") && !block.props.collapsed && block.children?.length > 0 && (
                    <div style={{ paddingLeft: "20px", marginTop: "6px", borderLeft: "2px solid var(--border-hairline)" }}>
                      {block.children.map((ch) => (
                        <div key={ch.id} style={{ fontSize: "14px", padding: "2px 0" }}>
                          {runsToText(ch.content)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {slashIndex === idx && (
                <div className="ln-slash-menu" role="listbox" aria-label="Slash Commands">
                  {filteredSlash.map((opt) => (
                    <button
                      key={opt.type}
                      type="button"
                      className="ln-nav-item"
                      onClick={() => {
                        updateAt(idx, (b) => ({
                          ...makeBlock(opt.type, textVal.startsWith("/") ? "" : textVal),
                          id: b.id,
                        }));
                        setSlashIndex(null);
                      }}
                    >
                      <span>{opt.label}</span>
                      <span className="ln-meta">{opt.type}</span>
                    </button>
                  ))}
                </div>
              )}

              {inlineAiIdx === idx && (
                <div className="ln-slash-menu" style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  <button type="button" className="ln-btn ln-btn-sm" onClick={() => toggleInlineMark(idx, "bold")}>Bold</button>
                  <button type="button" className="ln-btn ln-btn-sm" onClick={() => toggleInlineMark(idx, "italic")}>Italic</button>
                  <button type="button" className="ln-btn ln-btn-sm" onClick={() => toggleInlineMark(idx, "underline")}>Underline</button>
                  <button type="button" className="ln-btn ln-btn-sm" onClick={() => toggleInlineMark(idx, "strikethrough")}>Strike</button>
                  <button type="button" className="ln-btn ln-btn-sm" onClick={() => toggleInlineMark(idx, "code")}>Code</button>
                  <button type="button" className="ln-btn ln-btn-sm" onClick={() => toggleInlineMark(idx, "bg_color", { value: "yellow" })}>Highlight</button>
                  <button
                    type="button"
                    className="ln-btn ln-btn-sm"
                    onClick={() =>
                      appendMention(idx, {
                        type: "date_mention",
                        label: new Date().toISOString().slice(0, 10),
                        date: new Date().toISOString().slice(0, 10),
                      })
                    }
                  >
                    +@Date
                  </button>
                  {allPages[0] && (
                    <button
                      type="button"
                      className="ln-btn ln-btn-sm"
                      onClick={() =>
                        appendMention(idx, {
                          type: "page_mention",
                          title: allPages[0].title,
                          page_id: allPages[0].id,
                        })
                      }
                    >
                      +@{allPages[0].title.slice(0, 12)}
                    </button>
                  )}
                  {pageId && (
                    <>
                      <button type="button" className="ln-btn ln-btn-sm ln-btn-primary" disabled={aiBusy} onClick={() => runInlineAi(idx, "rewrite")}>
                        AI Rewrite
                      </button>
                      <button type="button" className="ln-btn ln-btn-sm ln-btn-primary" disabled={aiBusy} onClick={() => runInlineAi(idx, "summarize")}>
                        AI Summarize
                      </button>
                      <button type="button" className="ln-btn ln-btn-sm ln-btn-primary" disabled={aiBusy} onClick={() => runInlineAi(idx, "mermaid")}>
                        AI Mermaid
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
