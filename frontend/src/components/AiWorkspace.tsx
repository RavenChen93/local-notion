import { useEffect, useState, type ReactNode } from "react";
import {
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  History,
  KeyRound,
  Layers,
  Mic,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { apiJson, PageSummary } from "../api";

function renderInlineMd(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={idx}>{part.slice(1, -1)}</code>;
    }
    return part;
  });
}

function MarkdownBody({ content }: { content: string }) {
  const lines = (content || "").split("\n");
  const elements: ReactNode[] = [];
  let listBuf: { ordered: boolean; items: string[] } | null = null;

  const flushList = (keyBase: number) => {
    if (!listBuf) return;
    const Tag = listBuf.ordered ? "ol" : "ul";
    elements.push(
      <Tag key={`list_${keyBase}`}>
        {listBuf.items.map((it, i) => (
          <li key={i}>{renderInlineMd(it)}</li>
        ))}
      </Tag>
    );
    listBuf = null;
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      flushList(idx);
      return;
    }
    const ulMatch = trimmed.match(/^[-*•]\s+(?:\[[ xX]\]\s*)?(.+)$/);
    const olMatch = trimmed.match(/^\d+[.)、]\s+(.+)$/);
    if (ulMatch) {
      if (!listBuf || listBuf.ordered) {
        flushList(idx);
        listBuf = { ordered: false, items: [] };
      }
      listBuf.items.push(ulMatch[1]);
      return;
    }
    if (olMatch) {
      if (!listBuf || !listBuf.ordered) {
        flushList(idx);
        listBuf = { ordered: true, items: [] };
      }
      listBuf.items.push(olMatch[1]);
      return;
    }
    flushList(idx);
    if (trimmed.startsWith("### ")) {
      elements.push(<h3 key={idx}>{renderInlineMd(trimmed.slice(4))}</h3>);
    } else if (trimmed.startsWith("## ")) {
      elements.push(<h2 key={idx}>{renderInlineMd(trimmed.slice(3))}</h2>);
    } else if (trimmed.startsWith("# ")) {
      elements.push(<h1 key={idx}>{renderInlineMd(trimmed.slice(2))}</h1>);
    } else if (trimmed.startsWith("> ")) {
      elements.push(<blockquote key={idx}>{renderInlineMd(trimmed.slice(2))}</blockquote>);
    } else {
      elements.push(<p key={idx}>{renderInlineMd(trimmed)}</p>);
    }
  });
  flushList(lines.length);
  return <div className="jv-md">{elements}</div>;
}

interface ContextSource {
  key: string;
  type: "mounted_file" | "meeting" | "page";
  label: string;
  sublabel?: string;
  id?: string;
  mount_id?: string;
  rel_path?: string;
}

interface ContextCatalog {
  mounted_files: { mount_id: string; mount_label: string; rel_path: string; name: string; ext: string }[];
  meetings: { id: string; title: string; created_at?: string }[];
  databases: { id: string; title: string }[];
}

/* ============================================================================
   S05 — AI 助手工作區（同時支援右側面板精簡模式＋多檔交叉比對＋一鍵落地）
   ============================================================================ */
export function AiChatScreen({
  pages,
  onNavigate,
  onRefreshWorkspace,
  initialPrompt = "",
  compact = false,
  activePageId = "",
  activeMountedFile = null,
  pinnedMountedFile = null,
}: {
  pages: PageSummary[];
  onNavigate: (route: string, label?: string) => void;
  onRefreshWorkspace?: () => void | Promise<void>;
  initialPrompt?: string;
  compact?: boolean;
  activePageId?: string;
  activeMountedFile?: { mountId: string; relPath: string; name: string } | null;
  pinnedMountedFile?: { mountId: string; relPath: string; name: string; seq: number } | null;
}) {
  const [status, setStatus] = useState<any>(null);
  const [autonomy, setAutonomy] = useState<"L1" | "L2" | "L3">("L3");
  const [useGraphRag, setUseGraphRag] = useState(true);
  const [selectedSources, setSelectedSources] = useState<ContextSource[]>([]);
  const [catalog, setCatalog] = useState<ContextCatalog>({ mounted_files: [], meetings: [], databases: [] });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<"files" | "meetings" | "pages">("files");
  const [pickerQuery, setPickerQuery] = useState("");
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [atIndex, setAtIndex] = useState(0);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [messages, setMessages] = useState<any[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<any[]>([]);
  const [tracesOpen, setTracesOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [pushingMsgIdx, setPushingMsgIdx] = useState<number | null>(null);
  const [targetDbId, setTargetDbId] = useState<string>("");
  const [actionBusyKey, setActionBusyKey] = useState<string | null>(null);
  const [msgFeedback, setMsgFeedback] = useState<Record<number, { text: string; route?: string; label?: string }>>({});

  useEffect(() => {
    if (!pinnedMountedFile) return;
    const key = `mount:${pinnedMountedFile.mountId}:${pinnedMountedFile.relPath}`;
    setSelectedSources((prev) => {
      if (prev.some((s) => s.key === key)) return prev;
      return [
        ...prev,
        {
          key,
          type: "mounted_file",
          mount_id: pinnedMountedFile.mountId,
          rel_path: pinnedMountedFile.relPath,
          label: pinnedMountedFile.name,
          sublabel: pinnedMountedFile.relPath,
        },
      ];
    });
  }, [pinnedMountedFile?.seq]);

  useEffect(() => {
    if (!activeMountedFile) return;
    const key = `mount:${activeMountedFile.mountId}:${activeMountedFile.relPath}`;
    setSelectedSources((prev) => {
      if (prev.some((s) => s.key === key)) return prev;
      return [
        {
          key,
          type: "mounted_file",
          mount_id: activeMountedFile.mountId,
          rel_path: activeMountedFile.relPath,
          label: activeMountedFile.name,
          sublabel: activeMountedFile.relPath,
        },
        ...prev,
      ];
    });
  }, [activeMountedFile?.mountId, activeMountedFile?.relPath]);

  useEffect(() => {
    if (!activePageId || activeMountedFile) return;
    const p = pages.find((x) => x.id === activePageId);
    if (!p) return;
    const key = `page:${p.id}`;
    setSelectedSources((prev) => {
      if (prev.length > 0) return prev;
      return [{ key, type: "page", id: p.id, label: p.title }];
    });
  }, [activePageId, pages]);

  const loadStatusAndTraces = async () => {
    try {
      const [st, tr, cat] = await Promise.all([
        apiJson("/api/ai/status"),
        apiJson<{ audit_logs: any[] }>("/api/traces?limit=30"),
        apiJson<ContextCatalog>("/api/ai/context-sources").catch(() => ({
          mounted_files: [],
          meetings: [],
          databases: [],
        })),
      ]);
      setStatus(st);
      setAutonomy(st.autonomy_level || "L3");
      setAuditLogs(tr.audit_logs || []);
      setCatalog(cat);
      if (cat.databases?.length && !targetDbId) {
        setTargetDbId(cat.databases[0].id);
      }
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    loadStatusAndTraces();
  }, []);

  const toggleSource = (src: ContextSource) => {
    setSelectedSources((prev) =>
      prev.some((s) => s.key === src.key) ? prev.filter((s) => s.key !== src.key) : [...prev, src]
    );
  };

  const toggleFolderFiles = (files: ContextSource[]) => {
    setSelectedSources((prev) => {
      const allSelected = files.every((f) => prev.some((s) => s.key === f.key));
      if (allSelected) {
        const drop = new Set(files.map((f) => f.key));
        return prev.filter((s) => !drop.has(s.key));
      }
      const existing = new Set(prev.map((s) => s.key));
      return [...prev, ...files.filter((f) => !existing.has(f.key))];
    });
  };

  // Inline @-mention autocomplete detection (e.g. typing "@v5" or "@預算" in the composer)
  const atMatch = prompt.match(/(?:^|\s)@([^\s@]*)$/);
  const atQuery = atMatch ? atMatch[1].toLowerCase() : null;
  const atCandidates: ContextSource[] =
    atQuery === null
      ? []
      : [
          ...catalog.mounted_files.map(
            (f): ContextSource => ({
              key: `mount:${f.mount_id}:${f.rel_path}`,
              type: "mounted_file",
              mount_id: f.mount_id,
              rel_path: f.rel_path,
              label: f.name,
              sublabel: `${f.mount_label}/${f.rel_path}`,
            })
          ),
          ...catalog.meetings.map(
            (mt): ContextSource => ({
              key: `meeting:${mt.id}`,
              type: "meeting",
              id: mt.id,
              label: mt.title,
              sublabel: "會議紀錄",
            })
          ),
          ...pages.map(
            (p): ContextSource => ({
              key: `page:${p.id}`,
              type: "page",
              id: p.id,
              label: p.title,
              sublabel: "筆記頁面",
            })
          ),
        ]
          .filter(
            (item) =>
              !atQuery ||
              item.label.toLowerCase().includes(atQuery) ||
              (item.sublabel || "").toLowerCase().includes(atQuery)
          )
          .slice(0, 8);

  const pickAtCandidate = (src: ContextSource) => {
    setSelectedSources((prev) => (prev.some((s) => s.key === src.key) ? prev : [...prev, src]));
    setPrompt((prev) => prev.replace(/(?:^|\s)@[^\s@]*$/, (m) => (m.startsWith(" ") ? " " : "")));
    setAtIndex(0);
  };

  // Build hierarchical folder tree for mounted files (Mount -> Subfolders -> Files)
  interface PickerFolderNode {
    pathKey: string;
    name: string;
    children: Record<string, PickerFolderNode>;
    files: ContextSource[];
  }
  const mountedTree: PickerFolderNode[] = (() => {
    const roots: Record<string, PickerFolderNode> = {};
    for (const f of catalog.mounted_files) {
      const rootKey = `root:${f.mount_id}`;
      if (!roots[rootKey]) {
        roots[rootKey] = { pathKey: rootKey, name: f.mount_label, children: {}, files: [] };
      }
      const segments = f.rel_path.split("/").filter(Boolean);
      const dirs = segments.slice(0, -1);
      let cur = roots[rootKey];
      let acc = rootKey;
      for (const d of dirs) {
        acc = `${acc}/${d}`;
        if (!cur.children[d]) {
          cur.children[d] = { pathKey: acc, name: d, children: {}, files: [] };
        }
        cur = cur.children[d];
      }
      cur.files.push({
        key: `mount:${f.mount_id}:${f.rel_path}`,
        type: "mounted_file",
        mount_id: f.mount_id,
        rel_path: f.rel_path,
        label: f.name,
        sublabel: `${f.mount_label}/${f.rel_path}`,
      });
    }
    return Object.values(roots);
  })();

  const collectAllFiles = (node: PickerFolderNode): ContextSource[] => [
    ...node.files,
    ...Object.values(node.children).flatMap((ch) => collectAllFiles(ch)),
  ];

  const renderFolderNode = (node: PickerFolderNode, depth: number): ReactNode => {
    const allFiles = collectAllFiles(node);
    const selectedCount = allFiles.filter((f) => selectedSources.some((s) => s.key === f.key)).length;
    const isOpen = Boolean(expandedFolders[node.pathKey]);
    const subNodes = Object.values(node.children).sort((a, b) => a.name.localeCompare(b.name));
    return (
      <div key={node.pathKey}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "6px",
            padding: "4px 6px",
            paddingLeft: `${depth * 14 + 6}px`,
            borderRadius: "6px",
            cursor: "pointer",
            fontSize: "12.5px",
          }}
          onClick={() => setExpandedFolders((prev) => ({ ...prev, [node.pathKey]: !prev[node.pathKey] }))}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", minWidth: 0, flex: 1 }}>
            {isOpen ? <ChevronDown size={13} color="var(--ink-muted)" /> : <ChevronRight size={13} color="var(--ink-muted)" />}
            {isOpen ? <FolderOpen size={13} color="var(--accent-warm)" /> : <Folder size={13} color="var(--accent-warm)" />}
            <span style={{ fontWeight: depth === 0 ? 600 : 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {node.name}
            </span>
            <span className="ln-meta" style={{ fontSize: "11px" }}>
              {selectedCount > 0 ? `${selectedCount}/${allFiles.length}` : allFiles.length}
            </span>
          </span>
          <button
            type="button"
            className="jv-pill-btn"
            style={{ fontSize: "10.5px", padding: "1px 7px" }}
            onClick={(e) => {
              e.stopPropagation();
              toggleFolderFiles(allFiles);
            }}
          >
            {selectedCount === allFiles.length && allFiles.length > 0 ? "取消全選" : "全選"}
          </button>
        </div>
        {isOpen && (
          <div>
            {subNodes.map((ch) => renderFolderNode(ch, depth + 1))}
            {node.files.map((src) => {
              const checked = selectedSources.some((s) => s.key === src.key);
              return (
                <label
                  key={src.key}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "7px",
                    fontSize: "12.5px",
                    padding: "4px 8px",
                    paddingLeft: `${(depth + 1) * 14 + 14}px`,
                    borderRadius: "6px",
                    cursor: "pointer",
                    background: checked ? "var(--bg-active)" : "transparent",
                  }}
                >
                  <input type="checkbox" checked={checked} style={{ accentColor: "var(--accent)", flexShrink: 0 }} onChange={() => toggleSource(src)} />
                  <FileText size={12} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }} title={src.sublabel}>
                    {src.label}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const sendPrompt = async (overrideText?: string) => {
    const text = (overrideText ?? prompt).trim();
    if (!text) return;
    if (!overrideText) setPrompt("");
    setBusy(true);
    setPickerOpen(false);
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    try {
      const mentions = selectedSources.map((s) =>
        s.type === "mounted_file"
          ? { type: "mounted_file", mount_id: s.mount_id, rel_path: s.rel_path }
          : { type: s.type, id: s.id }
      );
      const res = await apiJson("/api/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          message: text,
          mentions,
          use_graphrag: useGraphRag,
          autonomy_level: autonomy,
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          question: text,
          content: res.reply,
          citations: res.citations || [],
          engine: res.engine_used,
          trace_id: res.trace_id,
        },
      ]);
      if (res.pending_approvals?.length) {
        setPendingApprovals((prev) => [...res.pending_approvals, ...prev]);
      }
      await loadStatusAndTraces();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "error", content: err instanceof Error ? err.message : "AI 請求失敗" },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveReplyToPage = async (msgIdx: number, msg: any) => {
    const key = `save:${msgIdx}`;
    setActionBusyKey(key);
    try {
      const titleHint = selectedSources.length
        ? `Jarvis 整理：${selectedSources.map((s) => s.label).slice(0, 2).join(" × ")}`
        : undefined;
      const res = await apiJson<{ id: string; title: string }>("/api/ai/save-to-page", {
        method: "POST",
        body: JSON.stringify({
          title: titleHint,
          question: msg.question || "",
          content: msg.content,
          citations: msg.citations || [],
        }),
      });
      await onRefreshWorkspace?.();
      setMsgFeedback((prev) => ({
        ...prev,
        [msgIdx]: {
          text: `已存成筆記「${res.title}」`,
          route: `/page/${res.id}`,
          label: res.title,
        },
      }));
    } catch (err) {
      setMsgFeedback((prev) => ({
        ...prev,
        [msgIdx]: { text: err instanceof Error ? err.message : "存成筆記失敗" },
      }));
    } finally {
      setActionBusyKey(null);
    }
  };

  const handlePushActionsToDb = async (msgIdx: number, msg: any) => {
    const dbId = targetDbId || catalog.databases[0]?.id;
    if (!dbId) return;
    const key = `push:${msgIdx}`;
    setActionBusyKey(key);
    try {
      const res = await apiJson<{ database_id: string; database_title: string; created_count: number }>(
        "/api/ai/extract-actions-to-db",
        {
          method: "POST",
          body: JSON.stringify({
            database_id: dbId,
            content: msg.content,
            source_title: selectedSources.map((s) => s.label).join(" / ") || "OpenJarvis 分析",
            citations: msg.citations || [],
          }),
        }
      );
      await onRefreshWorkspace?.();
      setPushingMsgIdx(null);
      setMsgFeedback((prev) => ({
        ...prev,
        [msgIdx]: {
          text: `已推入 ${res.created_count} 筆待辦至「${res.database_title}」`,
          route: `/db/${res.database_id}`,
          label: res.database_title,
        },
      }));
    } catch (err) {
      setMsgFeedback((prev) => ({
        ...prev,
        [msgIdx]: { text: err instanceof Error ? err.message : "推入資料庫失敗" },
      }));
    } finally {
      setActionBusyKey(null);
    }
  };

  const handleDecision = async (approvalId: string, decision: "approve" | "deny") => {
    await apiJson(`/api/ai/approvals/${approvalId}/decision`, {
      method: "POST",
      body: JSON.stringify({ decision }),
    });
    setPendingApprovals((prev) => prev.filter((p) => p.id !== approvalId));
    await loadStatusAndTraces();
  };

  const handleUndo = async (actionId: string) => {
    await apiJson(`/api/traces/${actionId}/undo`, { method: "POST" });
    await loadStatusAndTraces();
  };

  return (
    <div className={`jv-studio ${compact ? "compact" : ""}`}>
      {!compact && (
        <div className="jv-topbar">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Bot size={20} color="var(--accent)" />
            <strong style={{ fontSize: "18px", letterSpacing: "-0.02em" }}>Jarvis 工作台</strong>
            <span className={`ln-badge ${status?.primary_engine === "no-engine-ready" ? "ln-badge-error" : "ln-badge-ok"}`}>
              {status?.primary_engine || "..."}
            </span>
          </div>
          <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
            <select
              className="ln-select"
              style={{ fontSize: "12px", padding: "4px 8px", borderRadius: "8px" }}
              value={autonomy}
              onChange={(e) => setAutonomy(e.target.value as any)}
              aria-label="自主等級"
            >
              <option value="L1">L1 唯讀</option>
              <option value="L2">L2 寫前審批</option>
              <option value="L3">L3 全自動</option>
            </select>
            <button type="button" className="jv-pill-btn" title="執行紀錄與一鍵還原" onClick={() => setTracesOpen(!tracesOpen)}>
              <History size={13} /> {auditLogs.filter((a) => a.status === "executed").length}
            </button>
          </div>
        </div>
      )}

      {pendingApprovals.map((pa) => (
        <div key={pa.id} className="ob-callout" style={{ fontSize: "13px", marginBottom: "8px" }}>
          <strong>待審批寫入操作：</strong> {pa.description}
          <div style={{ display: "flex", gap: "6px", marginTop: "8px" }}>
            <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" onClick={() => handleDecision(pa.id, "approve")}>
              核准執行
            </button>
            <button type="button" className="ln-btn ln-btn-danger ln-btn-sm" onClick={() => handleDecision(pa.id, "deny")}>
              拒絕
            </button>
          </div>
        </div>
      ))}

      <div className="jv-feed">
        {messages.length === 0 ? (
          <div className="jv-welcome">
            <div className="jv-welcome-hero">
              <h2 className="jv-welcome-title">
                {selectedSources.length > 0
                  ? `已就緒：準備分析 ${selectedSources.length} 份資料`
                  : compact
                  ? "Jarvis 伴讀就緒"
                  : "今天想一起處理哪幾份文件？"}
              </h2>
              <p className="jv-welcome-sub">
                {selectedSources.length > 0
                  ? `你可以直接提問、再加選其他簡報／Excel 進行交叉比對，分析結果可一鍵存成筆記或推入資料庫。`
                  : "挑選本機資料夾裡的簡報、Word、Excel 或會議紀錄，交給 Jarvis 閱讀、交叉比對並一鍵落地成筆記與待辦。"}
              </p>
            </div>
            <div className="jv-starter-grid">
              <button
                type="button"
                className="jv-starter-card"
                onClick={() => {
                  loadStatusAndTraces();
                  setPickerTab("files");
                  setPickerOpen(true);
                }}
              >
                <div className="jv-starter-card-head">
                  <Layers size={15} color="var(--accent)" />
                  <span>多檔交叉比對</span>
                </div>
                <div className="jv-starter-card-desc">
                  同時勾選多份簡報、經費表或會議紀錄，快速找出差異與數據矛盾。
                </div>
              </button>
              <button
                type="button"
                className="jv-starter-card"
                onClick={() => {
                  if (selectedSources.length > 0) {
                    sendPrompt(`請用繁體中文精簡摘要「${selectedSources[0].label}」的核心重點、關鍵數據與待辦事項。`);
                  } else {
                    loadStatusAndTraces();
                    setPickerTab("files");
                    setPickerOpen(true);
                  }
                }}
              >
                <div className="jv-starter-card-head">
                  <Sparkles size={15} color="var(--accent)" />
                  <span>深度摘要與萃重點</span>
                </div>
                <div className="jv-starter-card-desc">
                  {selectedSources.length > 0
                    ? `立即摘要「${selectedSources[0].label}」並整理成結構化重點。`
                    : "從本機掛載資料夾挑一份報告，快速掌握架構與關鍵數字。"}
                </div>
              </button>
              {!compact && (
                <button
                  type="button"
                  className="jv-starter-card"
                  onClick={() => sendPrompt("請幫我彙整目前工作區所有筆記、資料表與近期會議中最需要優先處理的 5 件事。")}
                >
                  <div className="jv-starter-card-head">
                    <Bot size={15} color="var(--accent)" />
                    <span>跨工作區每日盤點</span>
                  </div>
                  <div className="jv-starter-card-desc">
                    透過 GraphRAG 掃描所有筆記、資料庫與會議，盤點今日優先事項。
                  </div>
                </button>
              )}
            </div>
          </div>
        ) : (
          messages.map((m, idx) => (
            <div key={idx} className="jv-msg">
              {m.role === "user" ? (
                <div className="jv-msg-user">{m.content}</div>
              ) : m.role === "error" ? (
                <div className="jv-msg-error">{m.content}</div>
              ) : (
                <div className="jv-msg-ai">
                  <div className="jv-msg-ai-meta">
                    <Bot size={13} color="var(--accent)" />
                    <span>OpenJarvis</span>
                    <span style={{ fontWeight: 400, opacity: 0.75 }}>· {m.engine || "local"}</span>
                  </div>
                  <MarkdownBody content={m.content} />
                  {m.citations?.length > 0 && (
                    <div style={{ display: "flex", gap: "5px", flexWrap: "wrap", marginTop: "10px" }}>
                      {m.citations.map((c: any, ci: number) => (
                        <button
                          key={ci}
                          type="button"
                          className="jv-chip"
                          style={{ cursor: "pointer" }}
                          onClick={() => {
                            if (c.doc_type === "page") onNavigate(`/page/${c.doc_id}`, c.title);
                            else if (c.doc_type === "meeting") onNavigate(`/meetings/${c.doc_id}`, c.title);
                            else if (c.doc_type === "mounted_file" && c.mount_id && c.rel_path) {
                              onNavigate(`/mount/${c.mount_id}?path=${encodeURIComponent(c.rel_path)}`, c.title);
                            }
                          }}
                        >
                          <FileText size={11} color="var(--accent)" />
                          <span>{c.title}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="jv-action-row">
                    <button
                      type="button"
                      className="jv-pill-btn"
                      disabled={actionBusyKey === `save:${idx}`}
                      onClick={() => handleSaveReplyToPage(idx, m)}
                    >
                      <FilePlus2 size={12} /> {actionBusyKey === `save:${idx}` ? "儲存中..." : "存成筆記"}
                    </button>
                    {catalog.databases.length > 0 && (
                      <button
                        type="button"
                        className="jv-pill-btn"
                        onClick={() => setPushingMsgIdx(pushingMsgIdx === idx ? null : idx)}
                      >
                        <Database size={12} /> 推入資料庫
                      </button>
                    )}
                    <button
                      type="button"
                      className="jv-pill-btn"
                      onClick={() => {
                        navigator.clipboard?.writeText(m.content || "");
                        setMsgFeedback((prev) => ({ ...prev, [idx]: { text: "已複製到剪貼簿" } }));
                      }}
                    >
                      <Copy size={12} /> 複製
                    </button>
                  </div>
                  {pushingMsgIdx === idx && catalog.databases.length > 0 && (
                    <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap", marginTop: "8px" }}>
                      <select
                        className="ln-select"
                        style={{ fontSize: "12px", padding: "4px 8px", flex: 1, minWidth: "140px", borderRadius: "8px" }}
                        value={targetDbId || catalog.databases[0]?.id || ""}
                        onChange={(e) => setTargetDbId(e.target.value)}
                      >
                        {catalog.databases.map((db) => (
                          <option key={db.id} value={db.id}>{db.title}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="ln-btn ln-btn-primary ln-btn-sm"
                        style={{ borderRadius: "999px", padding: "4px 12px" }}
                        disabled={actionBusyKey === `push:${idx}`}
                        onClick={() => handlePushActionsToDb(idx, m)}
                      >
                        {actionBusyKey === `push:${idx}` ? "推入中..." : "確認推入"}
                      </button>
                    </div>
                  )}
                  {msgFeedback[idx] && (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", fontSize: "12px", color: "var(--success)", marginTop: "6px" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <CheckCircle2 size={12} /> {msgFeedback[idx].text}
                      </span>
                      {msgFeedback[idx].route && (
                        <button
                          type="button"
                          className="jv-pill-btn"
                          style={{ padding: "2px 8px", fontSize: "11.5px" }}
                          onClick={() => onNavigate(msgFeedback[idx].route!, msgFeedback[idx].label)}
                        >
                          開啟 →
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
        {busy && (
          <div className="jv-msg-ai" style={{ color: "var(--ink-muted)", fontSize: "13px" }}>
            OpenJarvis 正在閱讀檔案並整理回覆...
          </div>
        )}
      </div>

      {/* Floating Studio Composer Dock */}
      <div className="jv-composer-wrap">
        {selectedSources.length > 0 && (
          <div style={{ display: "flex", gap: "5px", flexWrap: "wrap" }}>
            {(selectedSources.length >= 2
              ? [
                  {
                    label: "交叉比對差異",
                    q: `請用繁體中文交叉比對已選取的 ${selectedSources.length} 份資料（${selectedSources.map((s) => s.label).join("、")}），列出主要差異、新增／刪減重點與可能不一致之處。`,
                  },
                  {
                    label: "核對數據一致性",
                    q: `請核對已選取資料（${selectedSources.map((s) => s.label).join("、")}）中的所有數字、金額、日期與 KPI 指標，標出吻合與矛盾處。`,
                  },
                  {
                    label: "彙整待辦與風險",
                    q: `請跨文件整合已選取資料（${selectedSources.map((s) => s.label).join("、")}），用條列清單整理出所有待辦事項、負責人、期限與潛在風險。`,
                  },
                ]
              : [
                  { label: "摘要重點", q: `請用繁體中文精簡摘要「${selectedSources[0].label}」的核心重點。` },
                  { label: "關鍵數據", q: `請整理「${selectedSources[0].label}」中的所有關鍵數據、金額、日期與指標。` },
                  { label: "待辦事項", q: `請從「${selectedSources[0].label}」中用條列清單萃取出所有待辦事項與後續行動。` },
                ]
            ).map((chip) => (
              <button
                key={chip.label}
                type="button"
                className="jv-quick-chip"
                disabled={busy}
                onClick={() => sendPrompt(chip.q)}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {pickerOpen && (
          <div className="jv-picker-pop">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
              <div className="ob-right-seg">
                {(
                  [
                    ["files", `掛載檔案 (${catalog.mounted_files.length})`],
                    ["meetings", `會議 (${catalog.meetings.length})`],
                    ["pages", `筆記 (${pages.length})`],
                  ] as const
                ).map(([tKey, tLabel]) => (
                  <button
                    key={tKey}
                    type="button"
                    className={`ob-right-tab ${pickerTab === tKey ? "active" : ""}`}
                    onClick={() => setPickerTab(tKey)}
                  >
                    {tLabel}
                  </button>
                ))}
              </div>
              <button type="button" className="ob-icon-btn" onClick={() => setPickerOpen(false)}>
                <X size={14} />
              </button>
            </div>
            <input
              className="ln-input"
              style={{ fontSize: "12.5px", padding: "6px 10px", borderRadius: "8px" }}
              placeholder="搜尋檔名、會議或筆記..."
              value={pickerQuery}
              onChange={(e) => setPickerQuery(e.target.value)}
            />
            <div style={{ maxHeight: "260px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "2px" }}>
              {pickerTab === "files" &&
                (pickerQuery.trim() ? (
                  catalog.mounted_files
                    .filter((f) => `${f.mount_label}/${f.rel_path}`.toLowerCase().includes(pickerQuery.toLowerCase()))
                    .slice(0, 60)
                    .map((f) => {
                      const src: ContextSource = {
                        key: `mount:${f.mount_id}:${f.rel_path}`,
                        type: "mounted_file",
                        mount_id: f.mount_id,
                        rel_path: f.rel_path,
                        label: f.name,
                        sublabel: `${f.mount_label}/${f.rel_path}`,
                      };
                      const checked = selectedSources.some((s) => s.key === src.key);
                      return (
                        <label
                          key={src.key}
                          style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", padding: "5px 8px", borderRadius: "7px", cursor: "pointer", background: checked ? "var(--bg-active)" : "transparent" }}
                        >
                          <input type="checkbox" checked={checked} style={{ accentColor: "var(--accent)", flexShrink: 0 }} onChange={() => toggleSource(src)} />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</div>
                            <div className="ln-meta" style={{ fontSize: "10.5px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {src.sublabel}
                            </div>
                          </div>
                        </label>
                      );
                    })
                ) : mountedTree.length === 0 ? (
                  <div className="ln-meta" style={{ padding: "8px" }}>尚未掛載本機資料夾。</div>
                ) : (
                  mountedTree.map((rootNode) => renderFolderNode(rootNode, 0))
                ))}
              {pickerTab === "meetings" &&
                catalog.meetings
                  .filter((mt) => !pickerQuery.trim() || mt.title.toLowerCase().includes(pickerQuery.toLowerCase()))
                  .map((mt) => {
                    const src: ContextSource = { key: `meeting:${mt.id}`, type: "meeting", id: mt.id, label: mt.title };
                    const checked = selectedSources.some((s) => s.key === src.key);
                    return (
                      <label
                        key={src.key}
                        style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", padding: "5px 8px", borderRadius: "7px", cursor: "pointer", background: checked ? "var(--bg-active)" : "transparent" }}
                      >
                        <input type="checkbox" checked={checked} style={{ accentColor: "var(--accent)", flexShrink: 0 }} onChange={() => toggleSource(src)} />
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{mt.title}</span>
                      </label>
                    );
                  })}
              {pickerTab === "pages" &&
                pages
                  .filter((p) => !pickerQuery.trim() || p.title.toLowerCase().includes(pickerQuery.toLowerCase()))
                  .map((p) => {
                    const src: ContextSource = { key: `page:${p.id}`, type: "page", id: p.id, label: p.title };
                    const checked = selectedSources.some((s) => s.key === src.key);
                    return (
                      <label
                        key={src.key}
                        style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px", padding: "5px 8px", borderRadius: "7px", cursor: "pointer", background: checked ? "var(--bg-active)" : "transparent" }}
                      >
                        <input type="checkbox" checked={checked} style={{ accentColor: "var(--accent)", flexShrink: 0 }} onChange={() => toggleSource(src)} />
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.title}</span>
                      </label>
                    );
                  })}
            </div>
          </div>
        )}

        {/* Inline @-mention Autocomplete Menu */}
        {atQuery !== null && atCandidates.length > 0 && (
          <div className="jv-picker-pop" style={{ padding: "6px", gap: "2px" }}>
            <div className="ln-meta" style={{ fontSize: "11px", padding: "2px 8px 4px" }}>
              選擇要加入的檔案／會議／筆記（↑↓ 切換、Enter 加入）
            </div>
            {atCandidates.map((cand, idx) => (
              <button
                key={cand.key}
                type="button"
                onClick={() => pickAtCandidate(cand)}
                style={{
                  border: "none",
                  background: idx === atIndex ? "var(--bg-active)" : "transparent",
                  borderRadius: "7px",
                  padding: "6px 8px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "8px",
                  cursor: "pointer",
                  textAlign: "left",
                  fontSize: "12.5px",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
                  {cand.type === "meeting" ? (
                    <Mic size={12} color="var(--accent)" />
                  ) : cand.type === "page" ? (
                    <BookOpen size={12} color="var(--accent)" />
                  ) : (
                    <FileText size={12} color="var(--accent)" />
                  )}
                  <span style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {cand.label}
                  </span>
                </span>
                <span className="ln-meta" style={{ fontSize: "11px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "45%" }}>
                  {cand.sublabel}
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="jv-composer">
          {selectedSources.length > 0 && (
            <div style={{ display: "flex", gap: "5px", flexWrap: "wrap", alignItems: "center" }}>
              {selectedSources.map((s) => (
                <span key={s.key} className="jv-chip" title={s.sublabel || s.label}>
                  {s.type === "meeting" ? (
                    <Mic size={11} color="var(--accent)" style={{ flexShrink: 0 }} />
                  ) : s.type === "page" ? (
                    <BookOpen size={11} color="var(--accent)" style={{ flexShrink: 0 }} />
                  ) : (
                    <FileText size={11} color="var(--accent)" style={{ flexShrink: 0 }} />
                  )}
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: compact ? "150px" : "240px" }}>
                    {s.label}
                  </span>
                  <button
                    type="button"
                    aria-label={`移除 ${s.label}`}
                    onClick={() => toggleSource(s)}
                    style={{ border: "none", background: "transparent", padding: 0, cursor: "pointer", display: "inline-flex", color: "var(--ink-muted)" }}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <textarea
            className="jv-composer-input"
            rows={compact ? 2 : 2}
            placeholder={
              selectedSources.length >= 2
                ? `交叉比對這 ${selectedSources.length} 份資料，或輸入 @ 繼續加入檔案...`
                : selectedSources.length === 1
                ? `針對「${selectedSources[0].label}」提問，或輸入 @ 加入其他檔案比對...`
                : "輸入問題，或直接打 @ 搜尋檔案／會議／筆記加入比對..."
            }
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              setAtIndex(0);
            }}
            onKeyDown={(e) => {
              if (atQuery !== null && atCandidates.length > 0) {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setAtIndex((i) => (i + 1) % atCandidates.length);
                  return;
                }
                if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setAtIndex((i) => (i - 1 + atCandidates.length) % atCandidates.length);
                  return;
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  pickAtCandidate(atCandidates[atIndex] || atCandidates[0]);
                  return;
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setPrompt((prev) => prev.replace(/(?:^|\s)@[^\s@]*$/, ""));
                  return;
                }
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendPrompt();
              }
            }}
          />

          <div className="jv-composer-toolbar">
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="jv-pill-btn"
                onClick={() => {
                  if (!pickerOpen) loadStatusAndTraces();
                  setPickerOpen(!pickerOpen);
                }}
              >
                <Plus size={12} /> 加入檔案 ({selectedSources.length})
              </button>
              <button
                type="button"
                className="jv-pill-btn"
                style={useGraphRag ? { borderColor: "var(--accent)", color: "var(--accent)", background: "var(--bg-active)" } : undefined}
                onClick={() => setUseGraphRag(!useGraphRag)}
                title="切換 GraphRAG 跨工作區關聯檢索"
              >
                GraphRAG {useGraphRag ? "開" : "關"}
              </button>
            </div>
            <button
              type="button"
              className="jv-send-btn"
              disabled={busy || !prompt.trim()}
              onClick={() => sendPrompt()}
              title="送出 (Enter)"
            >
              <Send size={14} />
            </button>
          </div>
        </div>
      </div>

      {tracesOpen && (
        <aside className="ln-drawer" aria-label="Execution Traces Drawer" style={{ background: "var(--bg-elevated)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
            <strong>執行紀錄與一鍵還原</strong>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setTracesOpen(false)}>關閉</button>
          </div>
          {auditLogs.length === 0 ? (
            <p className="ln-meta">尚未有工具執行紀錄。</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {auditLogs.map((a) => (
                <div key={a.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: "13px" }}>{a.tool_name}</strong>
                    <span className={`ln-badge ${a.status === "undone" ? "ln-badge-warn" : "ln-badge-ok"}`}>{a.status}</span>
                  </div>
                  <div className="ln-meta" style={{ marginTop: "4px" }}>{a.target_path}</div>
                  {a.status === "executed" && (
                    <button
                      type="button"
                      className="ln-btn ln-btn-warm ln-btn-sm"
                      style={{ marginTop: "8px" }}
                      onClick={() => handleUndo(a.id)}
                    >
                      <RotateCcw size={12} /> 一鍵還原
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </aside>
      )}
    </div>
  );
}

/* ============================================================================
   S10 — 垃圾桶與版本快照歷史
   ============================================================================ */
export function TrashAndHistoryScreen({ onRefreshWorkspace }: { onRefreshWorkspace: () => void }) {
  const [tab, setTab] = useState<"trash" | "snapshots">("trash");
  const [trash, setTrash] = useState<any[]>([]);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [activeDiff, setActiveDiff] = useState<any>(null);

  const reload = async () => {
    const [tr, sn] = await Promise.all([
      apiJson<{ items: any[] }>("/api/trash"),
      apiJson<{ items: any[] }>("/api/snapshots"),
    ]);
    setTrash(tr.items || []);
    setSnapshots(sn.items || []);
  };

  useEffect(() => {
    reload();
  }, []);

  return (
    <div style={{ maxWidth: "780px", margin: "0 auto", padding: "8px 0 40px", display: "flex", flexDirection: "column", gap: "20px" }}>
      <header>
        <h1 style={{ margin: 0, fontSize: "26px", fontWeight: 700, letterSpacing: "-0.02em" }}>
          垃圾桶與版本歷史
        </h1>
        <div className="ln-meta" style={{ marginTop: "4px" }}>
          所有刪除皆採安全軟刪除（.trash/），且每次 AI 或原地編輯前皆自動保留歷史快照。
        </div>
      </header>

      <div className="mtg-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "trash"} className={`mtg-tab-btn ${tab === "trash" ? "active" : ""}`} onClick={() => setTab("trash")}>
          <Trash2 size={14} /> 已刪除項目 <span className="ln-meta">({trash.length})</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === "snapshots"} className={`mtg-tab-btn ${tab === "snapshots" ? "active" : ""}`} onClick={() => setTab("snapshots")}>
          <History size={14} /> 寫前歷史快照 <span className="ln-meta">({snapshots.length})</span>
        </button>
      </div>

      {tab === "trash" ? (
        <section>
          {trash.length === 0 ? (
            <div className="ln-meta" style={{ padding: "16px 0" }}>垃圾桶目前是空的。</div>
          ) : (
            trash.map((item) => (
              <div key={item.trash_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "12px 4px", borderBottom: "1px solid var(--border-subtle)" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: "14px" }}>
                    {item.title || item.entity_id}{" "}
                    <span className="ln-meta" style={{ fontSize: "11.5px", fontWeight: 400 }}>· {item.item_type}</span>
                  </div>
                  <div className="ln-meta" style={{ fontSize: "12px", marginTop: "2px" }}>{item.relative_path}</div>
                </div>
                <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                  <button
                    type="button"
                    className="ln-btn ln-btn-primary ln-btn-sm"
                    onClick={async () => {
                      await apiJson(`/api/trash/${item.trash_id}/restore`, { method: "POST" });
                      await reload();
                      onRefreshWorkspace();
                    }}
                  >
                    還原
                  </button>
                  <button
                    type="button"
                    className="ln-btn ln-btn-danger ln-btn-sm"
                    onClick={async () => {
                      await apiJson(`/api/trash/${item.trash_id}?confirm=true`, { method: "DELETE" });
                      await reload();
                      onRefreshWorkspace();
                    }}
                  >
                    永久刪除
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      ) : (
        <section>
          {snapshots.length === 0 ? (
            <div className="ln-meta" style={{ padding: "16px 0" }}>尚未建立歷史快照。</div>
          ) : (
            snapshots.map((sn) => (
              <div key={sn.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "12px 4px", borderBottom: "1px solid var(--border-subtle)" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: "14px" }}>
                    {sn.target_id} <span className="ln-meta" style={{ fontWeight: 400, fontSize: "12px" }}>（{sn.actor}）</span>
                  </div>
                  <div className="ln-meta" style={{ fontFamily: "var(--font-mono)", fontSize: "11.5px", marginTop: "2px" }}>
                    {String(sn.created_at || "").slice(0, 19).replace("T", " ")}
                  </div>
                </div>
                <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                  <button
                    type="button"
                    className="ln-btn ln-btn-sm"
                    onClick={async () => setActiveDiff(await apiJson(`/api/snapshots/${sn.id}/diff`))}
                  >
                    檢視差異
                  </button>
                  <button
                    type="button"
                    className="ln-btn ln-btn-primary ln-btn-sm"
                    onClick={async () => {
                      await apiJson(`/api/snapshots/${sn.id}/restore`, { method: "POST" });
                      setActiveDiff(null);
                      await reload();
                      onRefreshWorkspace();
                    }}
                  >
                    還原此版
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {activeDiff && (
        <aside className="ln-drawer" aria-label="Snapshot Diff Viewer" style={{ background: "var(--bg-elevated)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <strong>版本差異比較（Diff）</strong>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setActiveDiff(null)}>關閉</button>
          </div>
          <pre className="ob-code-wrap" style={{ whiteSpace: "pre-wrap", fontSize: "12px" }}>
            {activeDiff.unified_diff || "（與目前檔案內容相同）"}
          </pre>
        </aside>
      )}
    </div>
  );
}

/* ============================================================================
   S09 — 設定（工作區與掛載、AI 金鑰、錄音與詞庫）
   ============================================================================ */
export function SettingsScreen({ onRefreshWorkspace }: { onRefreshWorkspace: () => void }) {
  const [tab, setTab] = useState<"mounts" | "ai" | "audio">("mounts");
  const [settings, setSettings] = useState<any>(null);
  const [mounts, setMounts] = useState<any[]>([]);
  const [mountLabel, setMountLabel] = useState("");
  const [mountPath, setMountPath] = useState("");
  const [mountMode, setMountMode] = useState<"read_only" | "read_write">("read_write");
  const [keyProvider, setKeyProvider] = useState<"gemini" | "openai" | "anthropic">("gemini");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [glossaries, setGlossaries] = useState<any[]>([]);
  const [newGlossaryName, setNewGlossaryName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const reload = async () => {
    const [st, mn, gl] = await Promise.all([
      apiJson("/api/settings"),
      apiJson<{ items: any[] }>("/api/mounts"),
      apiJson<{ items: any[] }>("/api/glossaries"),
    ]);
    setSettings(st);
    setMounts(mn.items || []);
    setGlossaries(gl.items || []);
  };

  useEffect(() => {
    reload();
  }, []);

  return (
    <div style={{ maxWidth: "780px", margin: "0 auto", padding: "8px 0 40px", display: "flex", flexDirection: "column", gap: "20px" }}>
      <header>
        <h1 style={{ margin: 0, fontSize: "26px", fontWeight: 700, letterSpacing: "-0.02em" }}>
          設定
        </h1>
        <div className="ln-meta" style={{ marginTop: "4px" }}>
          管理本機工作區、掛載資料夾、加密 BYOK 金鑰與團隊專有名詞詞庫。
        </div>
      </header>

      <div className="mtg-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "mounts"} className={`mtg-tab-btn ${tab === "mounts" ? "active" : ""}`} onClick={() => setTab("mounts")}>
          <FolderOpen size={14} /> 工作區與掛載資料夾
        </button>
        <button type="button" role="tab" aria-selected={tab === "ai"} className={`mtg-tab-btn ${tab === "ai" ? "active" : ""}`} onClick={() => setTab("ai")}>
          <KeyRound size={14} /> AI 與加密金鑰
        </button>
        <button type="button" role="tab" aria-selected={tab === "audio"} className={`mtg-tab-btn ${tab === "audio" ? "active" : ""}`} onClick={() => setTab("audio")}>
          <Mic size={14} /> 錄音與詞庫
        </button>
      </div>

      {notice && <div className="ln-badge ln-badge-ok" style={{ padding: "8px 12px" }}>{notice}</div>}

      {tab === "mounts" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", paddingBottom: "14px", borderBottom: "1px solid var(--border-subtle)" }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: "14px" }}>主工作區路徑（Vault）</div>
              <div className="ln-meta" style={{ fontFamily: "var(--font-mono)", fontSize: "12px", marginTop: "2px" }}>
                {settings?.config?.vault_path}
              </div>
            </div>
            <button
              type="button"
              className="ln-btn ln-btn-sm"
              onClick={async () => {
                const r = await apiJson("/api/workspace/reindex", { method: "POST" });
                setNotice(`已完成 FTS5 全文索引重建（耗時 ${r.duration_ms} ms）。`);
                onRefreshWorkspace();
              }}
            >
              <RefreshCw size={13} /> 重建索引
            </button>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input className="ln-input" style={{ width: "150px" }} placeholder="顯示名稱" value={mountLabel} onChange={(e) => setMountLabel(e.target.value)} />
            <input className="ln-input" style={{ flex: 1, minWidth: "200px" }} placeholder="本機路徑（如 D:\Work）" value={mountPath} onChange={(e) => setMountPath(e.target.value)} />
            <button
              type="button"
              className="ln-btn ln-btn-sm"
              onClick={async () => {
                const res = await apiJson<{ path: string | null }>("/api/mounts/pick-folder", { method: "POST" });
                if (res.path) {
                  setMountPath(res.path);
                  if (!mountLabel.trim()) {
                    setMountLabel(res.path.split(/[\\/]/).filter(Boolean).pop() || "本機資料夾");
                  }
                }
              }}
            >
              瀏覽資料夾
            </button>
            <select className="ln-select" value={mountMode} onChange={(e) => setMountMode(e.target.value as any)}>
              <option value="read_write">可原地編輯</option>
              <option value="read_only">唯讀鎖定</option>
            </select>
            <button
              type="button"
              className="ln-btn ln-btn-primary ln-btn-sm"
              onClick={async () => {
                if (!mountLabel.trim() || !mountPath.trim()) return;
                await apiJson("/api/mounts", {
                  method: "POST",
                  body: JSON.stringify({ label: mountLabel.trim(), absolute_path: mountPath.trim(), access_mode: mountMode }),
                });
                setMountLabel("");
                setMountPath("");
                setNotice("已成功掛載本機資料夾。");
                await reload();
                onRefreshWorkspace();
              }}
            >
              掛載資料夾
            </button>
          </div>

          <div>
            {mounts.map((m) => (
              <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "12px 2px", borderBottom: "1px solid var(--border-subtle)" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <strong>{m.label}</strong>
                    <span className="ln-meta" style={{ fontSize: "11px", padding: "1px 6px", borderRadius: "4px", background: "var(--bg-surface)", border: "1px solid var(--border-subtle)" }}>
                      {m.access_mode === "read_write" ? "可原地編輯" : "唯讀"}
                    </span>
                  </div>
                  <div className="ln-meta" style={{ fontFamily: "var(--font-mono)", fontSize: "12px", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {m.absolute_path}
                  </div>
                </div>
                <button
                  type="button"
                  className="ln-btn ln-btn-ghost ln-btn-sm"
                  style={{ flexShrink: 0 }}
                  onClick={async () => {
                    await apiJson(`/api/mounts/${m.id}`, { method: "DELETE" });
                    await reload();
                    onRefreshWorkspace();
                  }}
                >
                  解除掛載
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === "ai" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <Shield size={16} color="var(--accent)" />
            <strong>預設自主權限：</strong>
            <select
              className="ln-select"
              value={settings?.config?.autonomy_level || "L3"}
              onChange={async (e) => {
                await apiJson("/api/settings", { method: "PUT", body: JSON.stringify({ autonomy_level: e.target.value }) });
                setNotice(`已更新自主等級為 ${e.target.value}`);
                await reload();
                onRefreshWorkspace();
              }}
            >
              <option value="L1">L1 唯讀分析</option>
              <option value="L2">L2 寫入前審批</option>
              <option value="L3">L3 全自動（搭配一鍵 Undo）</option>
            </select>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {(["gemini", "openai", "anthropic"] as const).map((prov) => (
              <span key={prov} className={`ln-badge ${settings?.keys_status?.[prov] ? "ln-badge-ok" : "ln-badge-warn"}`}>
                {prov.toUpperCase()}：{settings?.keys_status?.[prov] ? "已加密儲存" : "未設定"}
              </span>
            ))}
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <select className="ln-select" value={keyProvider} onChange={(e) => setKeyProvider(e.target.value as any)}>
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
            </select>
            <input
              type="password"
              className="ln-input"
              style={{ flex: 1, minWidth: "200px" }}
              placeholder="貼上 BYOK API Key（Fernet 加密存於本機 secrets.enc）..."
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
            <button
              type="button"
              className="ln-btn ln-btn-primary ln-btn-sm"
              onClick={async () => {
                if (!apiKeyInput.trim()) return;
                await apiJson("/api/settings/keys", {
                  method: "PUT",
                  body: JSON.stringify({ provider: keyProvider, api_key: apiKeyInput.trim() }),
                });
                setApiKeyInput("");
                setNotice(`已加密儲存 ${keyProvider.toUpperCase()} 金鑰。`);
                await reload();
              }}
            >
              儲存金鑰
            </button>
          </div>
        </section>
      )}

      {tab === "audio" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ display: "flex", gap: "8px" }}>
            <input
              className="ln-input"
              style={{ flex: 1 }}
              placeholder="新團隊詞彙表名稱（例如：研發部、客戶專案）..."
              value={newGlossaryName}
              onChange={(e) => setNewGlossaryName(e.target.value)}
            />
            <button
              type="button"
              className="ln-btn ln-btn-primary ln-btn-sm"
              onClick={async () => {
                if (!newGlossaryName.trim()) return;
                await apiJson("/api/glossaries", {
                  method: "POST",
                  body: JSON.stringify({ name: newGlossaryName.trim(), members: [], terms: [] }),
                });
                setNewGlossaryName("");
                await reload();
              }}
            >
              建立詞庫
            </button>
          </div>

          <div>
            {glossaries.map((g) => (
              <div key={g.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 2px", borderBottom: "1px solid var(--border-subtle)" }}>
                <div>
                  <strong>{g.name}</strong>
                  <span className="ln-meta" style={{ marginLeft: "8px", fontSize: "12px" }}>
                    {(g.members || []).length} 位成員 · {(g.terms || []).length} 筆專有名詞
                  </span>
                </div>
                <button
                  type="button"
                  className="ln-btn ln-btn-sm"
                  style={{ whiteSpace: "nowrap", flexShrink: 0 }}
                  onClick={async () => {
                    await apiJson(`/api/glossaries/${g.id}/activate`, { method: "POST" });
                    setNotice(`已啟用詞庫：${g.name}`);
                    await reload();
                  }}
                >
                  設為預設
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
