import { useEffect, useMemo, useRef, useState } from "react";
import { Node, NodeViewWrapper, ReactNodeViewRenderer, mergeAttributes } from "@tiptap/react";
import katex from "katex";
import "katex/dist/katex.min.css";
import {
  Bookmark,
  Columns2,
  Copy,
  Database,
  ExternalLink,
  Globe,
  ListTree,
  Play,
  RefreshCw,
  Sigma,
} from "lucide-react";
import { apiJson } from "../api";
import DatabaseView from "./DatabaseView";

/* ============================================================================
   1. LaTeX / KaTeX Math Equation Block (L14)
   ============================================================================ */
function MathNodeView({ node, updateAttributes, editor }: any) {
  const externalLatex: string = node.attrs.latex || "";
  const editable = editor?.isEditable !== false;
  const [localLatex, setLocalLatex] = useState(externalLatex);
  const [showCode, setShowCode] = useState(!externalLatex);
  const isComposingRef = useRef(false);

  useEffect(() => {
    if (!isComposingRef.current && externalLatex !== localLatex) {
      setLocalLatex(externalLatex);
    }
  }, [externalLatex]);

  const rendered = useMemo(() => {
    if (!localLatex.trim()) return { html: "", err: null as string | null };
    try {
      return {
        html: katex.renderToString(localLatex, { displayMode: true, throwOnError: false }),
        err: null,
      };
    } catch (e) {
      return { html: "", err: e instanceof Error ? e.message : "LaTeX 語法錯誤" };
    }
  }, [localLatex]);

  return (
    <NodeViewWrapper className="tt-p2-card" contentEditable={false}>
      <div className="tt-p2-head">
        <span className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
          <Sigma size={13} color="var(--accent)" /> LaTeX 數學公式
        </span>
        {editable && (
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setShowCode((v) => !v)}>
            {showCode ? "隱藏語法" : "編輯公式"}
          </button>
        )}
      </div>
      {showCode && editable && (
        <textarea
          className="tt-mermaid-textarea"
          rows={2}
          value={localLatex}
          placeholder="例如：E = mc^2 或 \sum_{i=1}^{n} x_i"
          onCompositionStart={() => (isComposingRef.current = true)}
          onCompositionEnd={(e) => {
            isComposingRef.current = false;
            const v = e.currentTarget.value;
            setLocalLatex(v);
            updateAttributes({ latex: v });
          }}
          onChange={(e) => {
            const v = e.target.value;
            setLocalLatex(v);
            if (!isComposingRef.current) updateAttributes({ latex: v });
          }}
        />
      )}
      <div
        className="tt-math-preview"
        onClick={() => editable && setShowCode(true)}
        style={{ cursor: editable ? "pointer" : "default" }}
      >
        {rendered.html ? (
          <div dangerouslySetInnerHTML={{ __html: rendered.html }} />
        ) : (
          <span className="ln-meta">{rendered.err || "點擊輸入 LaTeX 公式…"}</span>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const MathBlockNode = Node.create({
  name: "mathBlock",
  group: "block",
  atom: true,
  addAttributes() {
    return { latex: { default: "E = mc^2" } };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="math-block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "math-block" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathNodeView);
  },
});

/* ============================================================================
   2. Table of Contents Block (L15)
   ============================================================================ */
function TocNodeView({ editor }: any) {
  const [headings, setHeadings] = useState<Array<{ level: number; text: string; pos: number }>>([]);

  useEffect(() => {
    if (!editor) return;
    const scan = () => {
      const items: Array<{ level: number; text: string; pos: number }> = [];
      editor.state.doc.descendants((n: any, pos: number) => {
        if (n.type.name === "heading") {
          const text = n.textContent.trim();
          if (text) items.push({ level: Number(n.attrs.level || 1), text, pos });
        } else if (n.type.name === "toggleBlock" && Number(n.attrs.headingLevel || 0) > 0) {
          const text = String(n.attrs.title || "").trim();
          if (text) items.push({ level: Number(n.attrs.headingLevel), text, pos });
        }
      });
      setHeadings(items);
    };
    scan();
    editor.on("update", scan);
    return () => {
      editor.off("update", scan);
    };
  }, [editor]);

  return (
    <NodeViewWrapper className="tt-p2-card" contentEditable={false}>
      <div className="tt-p2-head">
        <span className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
          <ListTree size={13} color="var(--accent)" /> 頁面目錄（自動追蹤 H1–H3）
        </span>
      </div>
      {headings.length === 0 ? (
        <div className="ln-meta">尚未偵測到標題，新增 H1–H3 標題後會自動顯示跳轉連結。</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
          {headings.map((h, i) => (
            <button
              key={`${h.pos}-${i}`}
              type="button"
              className="tt-toc-link"
              style={{ paddingLeft: `${(h.level - 1) * 14 + 4}px` }}
              onClick={() => {
                editor.chain().focus().setTextSelection(h.pos + 1).scrollIntoView().run();
              }}
            >
              {h.text}
            </button>
          ))}
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const TocBlockNode = Node.create({
  name: "tocBlock",
  group: "block",
  atom: true,
  parseHTML() {
    return [{ tag: 'div[data-type="toc-block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "toc-block" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(TocNodeView);
  },
});

/* ============================================================================
   3. Synced Block across Pages (L16)
   ============================================================================ */
function SyncedNodeView({ node, updateAttributes, editor }: any) {
  const syncId: string = node.attrs.syncId || `sync_${Math.random().toString(36).slice(2, 8)}`;
  const externalText: string = node.attrs.text || "";
  const editable = editor?.isEditable !== false;
  const [localText, setLocalText] = useState(externalText);
  const [copied, setCopied] = useState(false);
  const [status, setStatus] = useState("已同步");
  const isComposingRef = useRef(false);

  useEffect(() => {
    if (!node.attrs.syncId) updateAttributes({ syncId });
    apiJson<{ text: string }>(`/api/synced-blocks/${encodeURIComponent(syncId)}`)
      .then((res) => {
        if (res.text && res.text !== localText) {
          setLocalText(res.text);
          updateAttributes({ text: res.text });
        }
      })
      .catch(() => {});
  }, [syncId]);

  const pushSync = async (text: string) => {
    setStatus("同步中...");
    try {
      await apiJson(`/api/synced-blocks/${encodeURIComponent(syncId)}`, {
        method: "PUT",
        body: JSON.stringify({ text }),
      });
      setStatus("跨頁已同步");
    } catch {
      setStatus("本機暫存");
    }
  };

  return (
    <NodeViewWrapper className="tt-p2-card tt-synced-card" contentEditable={false}>
      <div className="tt-p2-head">
        <span className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
          <RefreshCw size={12} color="var(--accent)" /> 同步區塊 <code>{syncId}</code> · {status}
        </span>
        <div style={{ display: "flex", gap: "4px" }}>
          <button
            type="button"
            className="ln-btn ln-btn-ghost ln-btn-sm"
            onClick={() => {
              navigator.clipboard?.writeText(syncId);
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            }}
          >
            <Copy size={11} /> {copied ? "已複製 ID" : "複製 ID"}
          </button>
          {editable && (
            <button
              type="button"
              className="ln-btn ln-btn-ghost ln-btn-sm"
              onClick={() => {
                const nextId = window.prompt("輸入要連動的同步區塊 ID（例如 sync_xxxx）：", syncId);
                if (nextId && nextId.trim()) updateAttributes({ syncId: nextId.trim() });
              }}
            >
              連結其他 ID
            </button>
          )}
        </div>
      </div>
      <textarea
        className="tt-synced-textarea"
        readOnly={!editable}
        rows={Math.max(2, localText.split("\n").length)}
        placeholder="在此輸入內容，所有引用同一個 Sync ID 的頁面將即時同步…"
        value={localText}
        onCompositionStart={() => (isComposingRef.current = true)}
        onCompositionEnd={(e) => {
          isComposingRef.current = false;
          const v = e.currentTarget.value;
          setLocalText(v);
          updateAttributes({ text: v });
          pushSync(v);
        }}
        onChange={(e) => {
          const v = e.target.value;
          setLocalText(v);
          if (!isComposingRef.current) {
            updateAttributes({ text: v });
            pushSync(v);
          }
        }}
      />
    </NodeViewWrapper>
  );
}

export const SyncedBlockNode = Node.create({
  name: "syncedBlock",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      syncId: { default: "" },
      text: { default: "" },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="synced-block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "synced-block" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(SyncedNodeView);
  },
});

/* ============================================================================
   4. Action Button Block (L17)
   ============================================================================ */
function ActionButtonNodeView({ node, updateAttributes, editor, getPos }: any) {
  const label: string = node.attrs.label || "插入今日待辦範本";
  const action: string = node.attrs.action || "insert_template";
  const targetId: string = node.attrs.targetId || "";
  const payload: string = node.attrs.payload || "今日重點事項";
  const editable = editor?.isEditable !== false;
  const [configuring, setConfiguring] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const runAction = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (action === "insert_template") {
        const pos = typeof getPos === "function" ? getPos() + node.nodeSize : editor.state.doc.content.size;
        editor
          .chain()
          .focus()
          .insertContentAt(pos, [
            { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: payload || "新增區段" }] },
            {
              type: "taskList",
              content: [
                { type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph", content: [{ type: "text", text: "待辦項目 1" }] }] },
              ],
            },
          ])
          .run();
        setFeedback("已插入區塊");
      } else if (action === "add_db_row") {
        const dbId = targetId || "project_tasks";
        await apiJson(`/api/databases/${encodeURIComponent(dbId)}/rows`, {
          method: "POST",
          body: JSON.stringify({ cells: { Title: payload || "快捷新增任務" } }),
        });
        setFeedback(`已新增至 ${dbId}`);
      } else if (action === "run_ai") {
        const res = await apiJson<{ result?: string }>("/api/ai/inline", {
          method: "POST",
          body: JSON.stringify({ action: "summarize", text: payload || "請整理本頁重點" }),
        });
        const pos = typeof getPos === "function" ? getPos() + node.nodeSize : editor.state.doc.content.size;
        if (res.result) {
          editor.chain().focus().insertContentAt(pos, { type: "paragraph", content: [{ type: "text", text: res.result }] }).run();
        }
        setFeedback("AI 已執行");
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "執行失敗");
    } finally {
      setBusy(false);
    }
  };

  return (
    <NodeViewWrapper className="tt-p2-inline-card" contentEditable={false}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" disabled={busy} onClick={runAction}>
          <Play size={12} /> {busy ? "執行中..." : label}
        </button>
        {editable && (
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setConfiguring((v) => !v)}>
            {configuring ? "完成設定" : "設定動作"}
          </button>
        )}
        {feedback && <span className="ln-badge ln-badge-ok">{feedback}</span>}
      </div>
      {configuring && editable && (
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px" }}>
          <input
            className="ln-input"
            style={{ fontSize: "12px", padding: "3px 7px", width: "140px" }}
            placeholder="按鈕名稱"
            value={label}
            onChange={(e) => updateAttributes({ label: e.target.value })}
          />
          <select
            className="ln-select"
            style={{ fontSize: "12px", padding: "3px 6px" }}
            value={action}
            onChange={(e) => updateAttributes({ action: e.target.value })}
          >
            <option value="insert_template">插入範本區塊</option>
            <option value="add_db_row">新增一列至資料庫</option>
            <option value="run_ai">觸發 OpenJarvis AI</option>
          </select>
          {action === "add_db_row" && (
            <input
              className="ln-input"
              style={{ fontSize: "12px", padding: "3px 7px", width: "120px" }}
              placeholder="資料庫 ID"
              value={targetId}
              onChange={(e) => updateAttributes({ targetId: e.target.value })}
            />
          )}
          <input
            className="ln-input"
            style={{ fontSize: "12px", padding: "3px 7px", flex: 1, minWidth: "140px" }}
            placeholder="標題 / 任務內容 / AI 提示詞"
            value={payload}
            onChange={(e) => updateAttributes({ payload: e.target.value })}
          />
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const ActionButtonNode = Node.create({
  name: "actionButton",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      label: { default: "插入今日待辦範本" },
      action: { default: "insert_template" },
      targetId: { default: "project_tasks" },
      payload: { default: "今日重點事項" },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="action-button"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "action-button" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ActionButtonNodeView);
  },
});

/* ============================================================================
   5. Web Bookmark Block (L18)
   ============================================================================ */
function BookmarkNodeView({ node, updateAttributes, editor }: any) {
  const url: string = node.attrs.url || "";
  const title: string = node.attrs.title || "";
  const description: string = node.attrs.description || "";
  const favicon: string = node.attrs.favicon || "";
  const editable = editor?.isEditable !== false;
  const [draftUrl, setDraftUrl] = useState(url);
  const [fetching, setFetching] = useState(false);

  const fetchMeta = async () => {
    if (!draftUrl.trim()) return;
    setFetching(true);
    try {
      const res = await apiJson<{ url: string; title: string; description: string; favicon: string }>(
        "/api/utils/bookmark",
        { method: "POST", body: JSON.stringify({ url: draftUrl.trim() }) }
      );
      updateAttributes(res);
      setDraftUrl(res.url);
    } finally {
      setFetching(false);
    }
  };

  return (
    <NodeViewWrapper className="tt-p2-card" contentEditable={false}>
      {!url ? (
        <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
          <Bookmark size={14} color="var(--accent)" />
          <input
            className="ln-input"
            style={{ flex: 1, fontSize: "13px", padding: "4px 8px" }}
            placeholder="貼上網址（如 https://github.com）自動抓取標題與摘要…"
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && fetchMeta()}
          />
          <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" disabled={fetching} onClick={fetchMeta}>
            {fetching ? "抓取中..." : "建立書籤"}
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: "none", color: "inherit", flex: 1, minWidth: 0 }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "7px", fontWeight: 600, fontSize: "14px" }}>
              {favicon ? (
                <img src={favicon} alt="" width={16} height={16} onError={(e) => (e.currentTarget.style.display = "none")} />
              ) : (
                <Bookmark size={14} color="var(--accent)" />
              )}
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title || url}</span>
              <ExternalLink size={12} color="var(--ink-muted)" />
            </div>
            {description && (
              <div className="ln-meta" style={{ marginTop: "3px", lineHeight: 1.45 }}>
                {description}
              </div>
            )}
            <div className="ln-meta" style={{ marginTop: "3px", fontSize: "11px" }}>
              {url}
            </div>
          </a>
          {editable && (
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => updateAttributes({ url: "" })}>
              更換
            </button>
          )}
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const BookmarkBlockNode = Node.create({
  name: "bookmarkBlock",
  group: "block",
  atom: true,
  addAttributes() {
    return { url: { default: "" }, title: { default: "" }, description: { default: "" }, favicon: { default: "" } };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="bookmark-block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "bookmark-block" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(BookmarkNodeView);
  },
});

/* ============================================================================
   6. Generic Web Embed / iframe Block (L19)
   ============================================================================ */
function normalizeEmbedUrl(raw: string): string {
  const u = raw.trim();
  if (!u) return "";
  const yt = u.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  if (yt) return `https://www.youtube.com/embed/${yt[1]}`;
  if (u.includes("figma.com/")) {
    return `https://www.figma.com/embed?embed_host=local-notion&url=${encodeURIComponent(u)}`;
  }
  return u.startsWith("http://") || u.startsWith("https://") ? u : `https://${u}`;
}

function EmbedNodeView({ node, updateAttributes, editor }: any) {
  const url: string = node.attrs.url || "";
  const height: number = Number(node.attrs.height || 340);
  const editable = editor?.isEditable !== false;
  const [draft, setDraft] = useState(url);
  const embedSrc = normalizeEmbedUrl(url);

  return (
    <NodeViewWrapper className="tt-p2-card" contentEditable={false}>
      <div className="tt-p2-head">
        <span className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
          <Globe size={13} color="var(--accent)" /> 網頁嵌入（YouTube / Figma / Google Docs / iframe）
        </span>
        {url && editable && (
          <div style={{ display: "flex", gap: "4px" }}>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => updateAttributes({ height: Math.max(200, height - 80) })}>
              縮小
            </button>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => updateAttributes({ height: Math.min(720, height + 80) })}>
              加高
            </button>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => updateAttributes({ url: "" })}>
              更換網址
            </button>
          </div>
        )}
      </div>
      {!url ? (
        <div style={{ display: "flex", gap: "6px" }}>
          <input
            className="ln-input"
            style={{ flex: 1, fontSize: "13px", padding: "4px 8px" }}
            placeholder="貼上 YouTube、Figma、Google Docs、Maps、CodePen 網址…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && updateAttributes({ url: draft.trim() })}
          />
          <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" onClick={() => updateAttributes({ url: draft.trim() })}>
            嵌入
          </button>
        </div>
      ) : (
        <iframe
          src={embedSrc}
          title={embedSrc}
          style={{ width: "100%", height: `${height}px`, border: "1px solid var(--border-subtle)", borderRadius: "6px", background: "var(--bg-elevated)" }}
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          allowFullScreen
        />
      )}
    </NodeViewWrapper>
  );
}

export const EmbedBlockNode = Node.create({
  name: "embedBlock",
  group: "block",
  atom: true,
  addAttributes() {
    return { url: { default: "" }, height: { default: 340 } };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="embed-block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "embed-block" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(EmbedNodeView);
  },
});

/* ============================================================================
   7. Multi-Column Layout Block (2–5 Resizable Columns, L20)
   ============================================================================ */
function ColumnsNodeView({ node, updateAttributes, editor }: any) {
  const externalCols: string[] = Array.isArray(node.attrs.columns) && node.attrs.columns.length >= 2
    ? node.attrs.columns
    : ["左欄內容…", "右欄內容…"];
  const widths: number[] =
    Array.isArray(node.attrs.widths) && node.attrs.widths.length === externalCols.length
      ? node.attrs.widths
      : externalCols.map(() => Number((100 / externalCols.length).toFixed(1)));
  const editable = editor?.isEditable !== false;
  const [localCols, setLocalCols] = useState<string[]>(externalCols);
  const composingIdxRef = useRef<number | null>(null);

  useEffect(() => {
    if (composingIdxRef.current === null && JSON.stringify(externalCols) !== JSON.stringify(localCols)) {
      setLocalCols(externalCols);
    }
  }, [externalCols]);

  const setCount = (cnt: number) => {
    const next = [...localCols];
    while (next.length < cnt) next.push("");
    const sliced = next.slice(0, cnt);
    const eq = sliced.map(() => Number((100 / cnt).toFixed(1)));
    setLocalCols(sliced);
    updateAttributes({ columns: sliced, widths: eq });
  };

  return (
    <NodeViewWrapper className="tt-p2-card" contentEditable={false}>
      <div className="tt-p2-head">
        <span className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
          <Columns2 size={13} color="var(--accent)" /> 多欄排版（{localCols.length} 欄）
        </span>
        {editable && (
          <div style={{ display: "flex", gap: "3px" }}>
            {[2, 3, 4, 5].map((cnt) => (
              <button
                key={cnt}
                type="button"
                className={`ln-btn ln-btn-sm ${localCols.length === cnt ? "ln-btn-primary" : "ln-btn-ghost"}`}
                onClick={() => setCount(cnt)}
              >
                {cnt} 欄
              </button>
            ))}
          </div>
        )}
      </div>
      <div
        className="tt-columns-grid"
        style={{ gridTemplateColumns: widths.map((w) => `${w}fr`).join(" ") }}
      >
        {localCols.map((colText, idx) => (
          <textarea
            key={idx}
            className="tt-column-box"
            readOnly={!editable}
            rows={Math.max(3, colText.split("\n").length)}
            placeholder={`第 ${idx + 1} 欄內容…`}
            value={colText}
            onCompositionStart={() => (composingIdxRef.current = idx)}
            onCompositionEnd={(e) => {
              composingIdxRef.current = null;
              const next = [...localCols];
              next[idx] = e.currentTarget.value;
              setLocalCols(next);
              updateAttributes({ columns: next });
            }}
            onChange={(e) => {
              const next = [...localCols];
              next[idx] = e.target.value;
              setLocalCols(next);
              if (composingIdxRef.current !== idx) {
                updateAttributes({ columns: next });
              }
            }}
          />
        ))}
      </div>
    </NodeViewWrapper>
  );
}

export const ColumnsBlockNode = Node.create({
  name: "columnsBlock",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      columns: { default: ["左欄內容", "右欄內容"] },
      widths: { default: [50, 50] },
    };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="columns-block"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "columns-block" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ColumnsNodeView);
  },
});

/* ============================================================================
   8. Inline Linked Database Block (L34)
   ============================================================================ */
function LinkedDbNodeView({ node, updateAttributes, editor }: any) {
  const databaseId: string = node.attrs.databaseId || "";
  const editable = editor?.isEditable !== false;
  const [dbList, setDbList] = useState<Array<{ id: string; name: string }>>([]);

  useEffect(() => {
    apiJson<{ items?: Array<{ id: string; name: string }> }>("/api/databases")
      .then((res) => setDbList(res.items || []))
      .catch(() => {});
  }, []);

  return (
    <NodeViewWrapper className="tt-p2-card" contentEditable={false}>
      <div className="tt-p2-head">
        <span className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
          <Database size={13} color="var(--accent)" /> 內嵌資料庫視圖（Linked View）
        </span>
        {editable && (
          <select
            className="ln-select"
            style={{ fontSize: "12px", padding: "2px 6px" }}
            value={databaseId}
            onChange={(e) => updateAttributes({ databaseId: e.target.value })}
          >
            <option value="">選擇要嵌入的資料庫…</option>
            {dbList.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {databaseId ? (
        <div style={{ marginTop: "6px" }}>
          <DatabaseView dbId={databaseId} />
        </div>
      ) : (
        <div className="ln-meta">請從右上角選擇要內嵌於此筆記的資料庫。</div>
      )}
    </NodeViewWrapper>
  );
}

export const LinkedDatabaseNode = Node.create({
  name: "linkedDatabase",
  group: "block",
  atom: true,
  addAttributes() {
    return { databaseId: { default: "" }, viewId: { default: "" } };
  },
  parseHTML() {
    return [{ tag: 'div[data-type="linked-database"]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-type": "linked-database" })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(LinkedDbNodeView);
  },
});

export const PHASE2_EXTENSIONS = [
  MathBlockNode,
  TocBlockNode,
  SyncedBlockNode,
  ActionButtonNode,
  BookmarkBlockNode,
  EmbedBlockNode,
  ColumnsBlockNode,
  LinkedDatabaseNode,
];
