import { useEffect, useRef, useState } from "react";
import {
  Bot,
  FolderOpen,
  History,
  KeyRound,
  Mic,
  Network,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Sliders,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { apiJson, PageSummary } from "../api";

/* ============================================================================
   S05 — OpenJarvis AI Workspace (also supports compact Right-Panel docked mode)
   ============================================================================ */
export function AiChatScreen({
  pages,
  onNavigate,
  initialPrompt = "",
  compact = false,
  activePageId = "",
}: {
  pages: PageSummary[];
  onNavigate: (route: string) => void;
  initialPrompt?: string;
  compact?: boolean;
  activePageId?: string;
}) {
  const [status, setStatus] = useState<any>(null);
  const [autonomy, setAutonomy] = useState<"L1" | "L2" | "L3">("L3");
  const [useGraphRag, setUseGraphRag] = useState(true);
  const [mentionPageId, setMentionPageId] = useState(activePageId);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [messages, setMessages] = useState<any[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<any[]>([]);
  const [tracesOpen, setTracesOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (activePageId) setMentionPageId(activePageId);
  }, [activePageId]);

  const loadStatusAndTraces = async () => {
    try {
      const [st, tr] = await Promise.all([
        apiJson("/api/ai/status"),
        apiJson<{ audit_logs: any[] }>("/api/traces?limit=30"),
      ]);
      setStatus(st);
      setAutonomy(st.autonomy_level || "L3");
      setAuditLogs(tr.audit_logs || []);
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    loadStatusAndTraces();
  }, []);

  const sendPrompt = async () => {
    if (!prompt.trim()) return;
    const text = prompt.trim();
    setPrompt("");
    setBusy(true);
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    try {
      const mentions = mentionPageId ? [{ type: "page", id: mentionPageId }] : [];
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
        { role: "error", content: err instanceof Error ? err.message : "AI request failed" },
      ]);
    } finally {
      setBusy(false);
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
    <div style={{ display: "flex", flexDirection: "column", gap: "12px", height: compact ? "100%" : undefined }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Bot size={compact ? 16 : 20} color="var(--accent)" />
          <strong style={{ fontSize: compact ? "13.5px" : "20px" }}>OpenJarvis</strong>
          <span className={`ln-badge ${status?.primary_engine === "no-engine-ready" ? "ln-badge-error" : "ln-badge-ok"}`}>
            {status?.primary_engine || "..."}
          </span>
        </div>
        <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
          <select
            className="ln-select"
            style={{ fontSize: "12px", padding: "3px 6px" }}
            value={autonomy}
            onChange={(e) => setAutonomy(e.target.value as any)}
            aria-label="Autonomy Level"
          >
            <option value="L1">L1 Read-Only</option>
            <option value="L2">L2 Preview</option>
            <option value="L3">L3 Full Auto</option>
          </select>
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setTracesOpen(!tracesOpen)}>
            <History size={13} /> {auditLogs.filter((a) => a.status === "executed").length}
          </button>
        </div>
      </div>

      {pendingApprovals.map((pa) => (
        <div key={pa.id} className="ob-callout" style={{ fontSize: "13px" }}>
          <strong>Approval needed:</strong> {pa.description}
          <div style={{ display: "flex", gap: "6px", marginTop: "8px" }}>
            <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" onClick={() => handleDecision(pa.id, "approve")}>
              Approve
            </button>
            <button type="button" className="ln-btn ln-btn-danger ln-btn-sm" onClick={() => handleDecision(pa.id, "deny")}>
              Deny
            </button>
          </div>
        </div>
      ))}

      <div
        style={{
          flex: 1,
          minHeight: compact ? "200px" : "340px",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "10px",
          padding: "4px 0",
        }}
      >
        {messages.length === 0 ? (
          <div className="ln-meta" style={{ padding: "8px 0" }}>
            Ask across your local vault with GraphRAG, or instruct OpenJarvis to edit notes and tables with 1-click Undo.
          </div>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              style={{
                padding: "10px 12px",
                borderRadius: "8px",
                fontSize: "13.5px",
                background:
                  m.role === "user"
                    ? "var(--bg-active)"
                    : m.role === "error"
                    ? "var(--danger-bg)"
                    : "var(--bg-surface)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div className="ln-meta" style={{ marginBottom: "4px" }}>
                {m.role === "user" ? "You" : `OpenJarvis (${m.engine || "local"})`}
              </div>
              <div style={{ whiteSpace: "pre-wrap" }}>{m.content}</div>
              {m.citations?.length > 0 && (
                <div style={{ display: "flex", gap: "5px", flexWrap: "wrap", marginTop: "8px" }}>
                  {m.citations.map((c: any, ci: number) => (
                    <button
                      key={ci}
                      type="button"
                      className="ln-badge ln-badge-info"
                      style={{ border: "none", cursor: "pointer" }}
                      onClick={() => c.doc_type === "page" && onNavigate(`/page/${c.doc_id}`)}
                    >
                      {c.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "6px", borderTop: "1px solid var(--border-subtle)", paddingTop: "10px" }}>
        <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
          <select
            className="ln-select"
            style={{ fontSize: "12px", padding: "3px 6px", flex: 1 }}
            value={mentionPageId}
            onChange={(e) => setMentionPageId(e.target.value)}
          >
            <option value="">Context: Entire Vault</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>@{p.title}</option>
            ))}
          </select>
          <label className="ln-meta" style={{ display: "flex", alignItems: "center", gap: "4px" }}>
            <input
              type="checkbox"
              checked={useGraphRag}
              style={{ accentColor: "var(--accent)" }}
              onChange={(e) => setUseGraphRag(e.target.checked)}
            />
            GraphRAG
          </label>
        </div>
        <div style={{ display: "flex", gap: "6px" }}>
          <input
            className="ln-input"
            style={{ flex: 1 }}
            placeholder="Message OpenJarvis..."
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendPrompt()}
          />
          <button type="button" className="ln-btn ln-btn-primary" disabled={busy} onClick={sendPrompt}>
            <Send size={14} />
          </button>
        </div>
      </div>

      {tracesOpen && (
        <aside className="ln-drawer" aria-label="Execution Traces Drawer">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <strong>Action Audit &amp; 1-Click Undo</strong>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setTracesOpen(false)}>Close</button>
          </div>
          {auditLogs.length === 0 ? (
            <p className="ln-meta">No tool actions recorded yet.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {auditLogs.map((a) => (
                <div key={a.id} className="ln-surface" style={{ padding: "10px" }}>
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
                      <RotateCcw size={12} /> Undo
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
   S11 — Interactive Obsidian-Grade Force Graph Explorer
   ============================================================================ */
export function GraphExplorerScreen({ onNavigate }: { onNavigate: (route: string) => void }) {
  const [graph, setGraph] = useState<any>(null);
  const [selectedComm, setSelectedComm] = useState("");
  const [pathSrc, setPathSrc] = useState("");
  const [pathDst, setPathDst] = useState("");
  const [highlightIds, setHighlightIds] = useState<Set<string>>(new Set());
  const [hoverNodeId, setHoverNodeId] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  // Interactive pan, zoom, and draggable node positions
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ kind: "pan" | "node"; nodeId?: string; startX: number; startY: number } | null>(null);

  const computeForceLayout = (nodes: any[], edges: any[]) => {
    const pos: Record<string, { x: number; y: number }> = {};
    const vel: Record<string, { x: number; y: number }> = {};
    nodes.forEach((n, i) => {
      const a = (2 * Math.PI * i) / Math.max(1, nodes.length);
      const r = 130 + (i % 3) * 45;
      pos[n.id] = { x: 420 + Math.cos(a) * r, y: 260 + Math.sin(a) * r };
      vel[n.id] = { x: 0, y: 0 };
    });

    for (let iter = 0; iter < 65; iter++) {
      // Repulsion
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const u = nodes[i].id;
          const v = nodes[j].id;
          const dx = pos[v].x - pos[u].x;
          const dy = pos[v].y - pos[u].y;
          const dist = Math.hypot(dx, dy) || 1;
          const force = 2600 / (dist * dist);
          const fx = (dx / dist) * force;
          const fy = (dy / dist) * force;
          vel[u].x -= fx;
          vel[u].y -= fy;
          vel[v].x += fx;
          vel[v].y += fy;
        }
      }
      // Spring attraction along edges
      for (const e of edges) {
        if (!pos[e.source] || !pos[e.target]) continue;
        const dx = pos[e.target].x - pos[e.source].x;
        const dy = pos[e.target].y - pos[e.source].y;
        const dist = Math.hypot(dx, dy) || 1;
        const force = (dist - 110) * 0.04;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        vel[e.source].x += fx;
        vel[e.source].y += fy;
        vel[e.target].x -= fx;
        vel[e.target].y -= fy;
      }
      // Gravity toward center + damping
      for (const n of nodes) {
        const id = n.id;
        vel[id].x = (vel[id].x + (420 - pos[id].x) * 0.015) * 0.8;
        vel[id].y = (vel[id].y + (260 - pos[id].y) * 0.015) * 0.8;
        pos[id].x += vel[id].x;
        pos[id].y += vel[id].y;
      }
    }
    return pos;
  };

  const loadGraph = async (comm?: string) => {
    const q = comm !== undefined && comm !== "" ? `?community_id=${comm}` : "";
    const data = await apiJson(`/api/graph${q}`);
    setGraph(data);
    setPositions(computeForceLayout(data.nodes || [], data.edges || []));
  };

  useEffect(() => {
    loadGraph();
  }, []);

  const nodes = graph?.nodes || [];
  const edges = graph?.edges || [];
  const palette = ["#7f0019", "#4b6b4f", "#9a6b2f", "#4a6572", "#9e5a3c", "#6e5d7a"];

  const neighborSet = new Set<string>();
  if (hoverNodeId) {
    neighborSet.add(hoverNodeId);
    for (const e of edges) {
      if (e.source === hoverNodeId) neighborSet.add(e.target);
      if (e.target === hoverNodeId) neighborSet.add(e.source);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px", height: "100%" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Network size={20} color="var(--accent)" />
          <strong style={{ fontSize: "18px" }}>Knowledge Graph</strong>
          <span className="ln-meta">{nodes.length} nodes · {edges.length} edges</span>
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
          <select
            className="ln-select"
            style={{ fontSize: "12px" }}
            value={selectedComm}
            onChange={(e) => {
              setSelectedComm(e.target.value);
              loadGraph(e.target.value);
            }}
          >
            <option value="">All communities</option>
            {(graph?.communities || []).map((c: any) => (
              <option key={c.id} value={String(c.id)}>{c.label} ({c.size})</option>
            ))}
          </select>
          <input className="ln-input" style={{ width: "130px", fontSize: "12px" }} placeholder="Path from..." value={pathSrc} onChange={(e) => setPathSrc(e.target.value)} />
          <input className="ln-input" style={{ width: "130px", fontSize: "12px" }} placeholder="Path to..." value={pathDst} onChange={(e) => setPathDst(e.target.value)} />
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            onClick={async () => {
              if (!pathSrc || !pathDst) return;
              const res = await apiJson<{ path_nodes: any[] }>(
                `/api/graph/path?source=${encodeURIComponent(pathSrc)}&target=${encodeURIComponent(pathDst)}`
              );
              setHighlightIds(new Set((res.path_nodes || []).map((n) => n.id)));
            }}
          >
            Trace Path
          </button>
          <button type="button" className="ln-btn ln-btn-sm" onClick={() => setZoom((z) => Math.min(2.4, z + 0.2))}><ZoomIn size={13} /></button>
          <button type="button" className="ln-btn ln-btn-sm" onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))}><ZoomOut size={13} /></button>
          <button
            type="button"
            className="ln-btn ln-btn-primary ln-btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await apiJson("/api/graph/rebuild", { method: "POST" });
                await loadGraph(selectedComm);
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw size={13} /> Rebuild
          </button>
        </div>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: "520px",
          border: "1px solid var(--border-subtle)",
          borderRadius: "10px",
          background: "var(--code-bg)",
          overflow: "hidden",
          cursor: "grab",
        }}
        onWheel={(e) => {
          e.preventDefault();
          setZoom((z) => Math.max(0.4, Math.min(2.5, z - e.deltaY * 0.001)));
        }}
        onMouseDown={(e) => {
          dragRef.current = { kind: "pan", startX: e.clientX - pan.x, startY: e.clientY - pan.y };
        }}
        onMouseMove={(e) => {
          if (!dragRef.current) return;
          if (dragRef.current.kind === "pan") {
            setPan({ x: e.clientX - dragRef.current.startX, y: e.clientY - dragRef.current.startY });
          } else if (dragRef.current.kind === "node" && dragRef.current.nodeId) {
            const nid = dragRef.current.nodeId;
            const dx = (e.clientX - dragRef.current.startX) / zoom;
            const dy = (e.clientY - dragRef.current.startY) / zoom;
            dragRef.current.startX = e.clientX;
            dragRef.current.startY = e.clientY;
            setPositions((prev) => ({
              ...prev,
              [nid]: { x: (prev[nid]?.x || 420) + dx, y: (prev[nid]?.y || 260) + dy },
            }));
          }
        }}
        onMouseUp={() => {
          dragRef.current = null;
        }}
      >
        <svg width="100%" height="100%" viewBox="0 0 840 520">
          <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
            {edges.map((e: any, idx: number) => {
              const p1 = positions[e.source];
              const p2 = positions[e.target];
              if (!p1 || !p2) return null;
              const isPath = highlightIds.has(e.source) && highlightIds.has(e.target);
              const isHoverEdge = hoverNodeId && (e.source === hoverNodeId || e.target === hoverNodeId);
              const dimmed = hoverNodeId && !isHoverEdge;
              return (
                <line
                  key={idx}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={isPath || isHoverEdge ? "var(--accent)" : "var(--border-strong)"}
                  strokeWidth={isPath || isHoverEdge ? 2.2 : 1.1}
                  opacity={dimmed ? 0.14 : 0.75}
                />
              );
            })}
            {nodes.map((n: any) => {
              const pt = positions[n.id];
              if (!pt) return null;
              const fill = palette[(n.community_id || 0) % palette.length];
              const isDim = hoverNodeId && !neighborSet.has(n.id);
              const r = Math.min(16, 7 + Math.sqrt(n.degree || 1) * 2.5);
              return (
                <g
                  key={n.id}
                  transform={`translate(${pt.x}, ${pt.y})`}
                  opacity={isDim ? 0.18 : 1}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => setHoverNodeId(n.id)}
                  onMouseLeave={() => setHoverNodeId(null)}
                  onMouseDown={(ev) => {
                    ev.stopPropagation();
                    dragRef.current = { kind: "node", nodeId: n.id, startX: ev.clientX, startY: ev.clientY };
                  }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setSelectedNode(n);
                  }}
                >
                  <circle
                    r={r}
                    fill={fill}
                    stroke={highlightIds.has(n.id) || hoverNodeId === n.id ? "#ffffff" : "var(--code-bg)"}
                    strokeWidth={highlightIds.has(n.id) || hoverNodeId === n.id ? 2.4 : 1.5}
                  />
                  <text
                    y={r + 14}
                    textAnchor="middle"
                    fontSize="11"
                    fill="var(--ink-secondary)"
                    style={{ pointerEvents: "none" }}
                  >
                    {String(n.label || n.id).slice(0, 20)}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>

      {selectedNode && (
        <aside className="ln-drawer" aria-label="Node Detail Sidebar">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>{selectedNode.label}</strong>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setSelectedNode(null)}>Close</button>
          </div>
          <div className="ln-meta" style={{ marginTop: "10px", display: "flex", flexDirection: "column", gap: "4px" }}>
            <div>Type: {selectedNode.entity_type}</div>
            <div>Connections: {selectedNode.degree}</div>
            <div>Community: #{selectedNode.community_id}</div>
            <div>Path: {selectedNode.source_path}</div>
          </div>
          {selectedNode.entity_type === "page" && (
            <button type="button" className="ln-btn ln-btn-primary" style={{ marginTop: "14px" }} onClick={() => onNavigate(`/page/${selectedNode.id}`)}>
              Open Note
            </button>
          )}
        </aside>
      )}
    </div>
  );
}

/* ============================================================================
   S10 — Trash & Snapshot Diff History
   ============================================================================ */
export function TrashAndHistoryScreen({ onRefreshWorkspace }: { onRefreshWorkspace: () => void }) {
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
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <Trash2 size={20} color="var(--accent)" />
        <h1 style={{ margin: 0, fontSize: "22px" }}>Trash &amp; Version History</h1>
      </div>

      <section className="ln-surface">
        <h3 style={{ marginTop: 0, fontSize: "15px" }}>Soft-Deleted Items (.trash/)</h3>
        {trash.length === 0 ? (
          <p className="ln-meta">Trash is empty.</p>
        ) : (
          trash.map((item) => (
            <div key={item.trash_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--border-subtle)" }}>
              <div>
                <strong>{item.title || item.entity_id}</strong>{" "}
                <span className="ln-badge ln-badge-info">{item.item_type}</span>
                <div className="ln-meta">{item.relative_path}</div>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  className="ln-btn ln-btn-primary ln-btn-sm"
                  onClick={async () => {
                    await apiJson(`/api/trash/${item.trash_id}/restore`, { method: "POST" });
                    await reload();
                    onRefreshWorkspace();
                  }}
                >
                  Restore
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
                  Purge
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      <section className="ln-surface">
        <h3 style={{ marginTop: 0, fontSize: "15px" }}>Pre-Write Snapshots</h3>
        {snapshots.length === 0 ? (
          <p className="ln-meta">No snapshots yet.</p>
        ) : (
          snapshots.map((sn) => (
            <div key={sn.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--border-subtle)" }}>
              <div>
                <strong>{sn.target_id}</strong> <span className="ln-meta">({sn.actor})</span>
                <div className="ln-meta">{sn.created_at}</div>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  className="ln-btn ln-btn-sm"
                  onClick={async () => setActiveDiff(await apiJson(`/api/snapshots/${sn.id}/diff`))}
                >
                  Diff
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
                  Restore
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      {activeDiff && (
        <aside className="ln-drawer" aria-label="Snapshot Diff Viewer">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <strong>Unified Diff</strong>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setActiveDiff(null)}>Close</button>
          </div>
          <pre className="ob-code-wrap" style={{ whiteSpace: "pre-wrap", fontSize: "12px" }}>
            {activeDiff.unified_diff || "(Identical to current file)"}
          </pre>
        </aside>
      )}
    </div>
  );
}

/* ============================================================================
   S09 — Settings (Vault & Mounts, Encrypted BYOK Keys, Audio & Glossaries)
   ============================================================================ */
export function SettingsScreen({ onRefreshWorkspace }: { onRefreshWorkspace: () => void }) {
  const [tab, setTab] = useState<"mounts" | "ai" | "audio">("mounts");
  const [settings, setSettings] = useState<any>(null);
  const [mounts, setMounts] = useState<any[]>([]);
  const [mountLabel, setMountLabel] = useState("");
  const [mountPath, setMountPath] = useState("");
  const [mountMode, setMountMode] = useState<"read_only" | "read_write">("read_only");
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
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <Sliders size={20} color="var(--accent)" />
        <h1 style={{ margin: 0, fontSize: "22px" }}>Settings</h1>
      </div>

      <div style={{ display: "flex", gap: "6px" }}>
        <button type="button" className={`ln-btn ${tab === "mounts" ? "ln-btn-primary" : "ln-btn-ghost"}`} onClick={() => setTab("mounts")}>
          <FolderOpen size={14} /> Vault &amp; Mounts
        </button>
        <button type="button" className={`ln-btn ${tab === "ai" ? "ln-btn-primary" : "ln-btn-ghost"}`} onClick={() => setTab("ai")}>
          <KeyRound size={14} /> AI &amp; BYOK Keys
        </button>
        <button type="button" className={`ln-btn ${tab === "audio" ? "ln-btn-primary" : "ln-btn-ghost"}`} onClick={() => setTab("audio")}>
          <Mic size={14} /> Audio &amp; Glossaries
        </button>
      </div>

      {notice && <div className="ln-badge ln-badge-ok">{notice}</div>}

      {tab === "mounts" && (
        <div className="ln-surface" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
            <div>
              <strong>Vault folder:</strong> <span className="ln-meta">{settings?.config?.vault_path}</span>
            </div>
            <button
              type="button"
              className="ln-btn ln-btn-sm"
              onClick={async () => {
                const r = await apiJson("/api/workspace/reindex", { method: "POST" });
                setNotice(`Reindexed FTS5 in ${r.duration_ms}ms.`);
                onRefreshWorkspace();
              }}
            >
              <RefreshCw size={13} /> Rebuild Index
            </button>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input className="ln-input" placeholder="Folder label" value={mountLabel} onChange={(e) => setMountLabel(e.target.value)} />
            <input className="ln-input" style={{ flex: 1, minWidth: "220px" }} placeholder="Absolute Windows path (e.g. D:\Work)" value={mountPath} onChange={(e) => setMountPath(e.target.value)} />
            <select className="ln-select" value={mountMode} onChange={(e) => setMountMode(e.target.value as any)}>
              <option value="read_only">Read-Only</option>
              <option value="read_write">Read/Write</option>
            </select>
            <button
              type="button"
              className="ln-btn ln-btn-primary"
              onClick={async () => {
                if (!mountLabel.trim() || !mountPath.trim()) return;
                await apiJson("/api/mounts", {
                  method: "POST",
                  body: JSON.stringify({ label: mountLabel.trim(), absolute_path: mountPath.trim(), access_mode: mountMode }),
                });
                setMountLabel("");
                setMountPath("");
                setNotice("Attached local folder.");
                await reload();
                onRefreshWorkspace();
              }}
            >
              Attach Folder
            </button>
          </div>

          {mounts.map((m) => (
            <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderTop: "1px solid var(--border-subtle)" }}>
              <div>
                <strong>{m.label}</strong>{" "}
                <span className={`ln-badge ${m.access_mode === "read_write" ? "ln-badge-ok" : "ln-badge-info"}`}>
                  {m.access_mode === "read_write" ? "R/W" : "R/O"}
                </span>
                <div className="ln-meta">{m.absolute_path}</div>
              </div>
              <button
                type="button"
                className="ln-btn ln-btn-sm"
                onClick={async () => {
                  await apiJson(`/api/mounts/${m.id}`, { method: "DELETE" });
                  await reload();
                  onRefreshWorkspace();
                }}
              >
                Detach
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === "ai" && (
        <div className="ln-surface" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Shield size={16} color="var(--accent)" />
            <strong>Autonomy level:</strong>
            <select
              className="ln-select"
              value={settings?.config?.autonomy_level || "L3"}
              onChange={async (e) => {
                await apiJson("/api/settings", { method: "PUT", body: JSON.stringify({ autonomy_level: e.target.value }) });
                setNotice(`Autonomy policy saved: ${e.target.value}`);
                await reload();
                onRefreshWorkspace();
              }}
            >
              <option value="L1">L1 Read-Only</option>
              <option value="L2">L2 Approve Before Write</option>
              <option value="L3">L3 Full Auto (1-Click Undo)</option>
            </select>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {(["gemini", "openai", "anthropic"] as const).map((prov) => (
              <span key={prov} className={`ln-badge ${settings?.keys_status?.[prov] ? "ln-badge-ok" : "ln-badge-warn"}`}>
                {prov.toUpperCase()}: {settings?.keys_status?.[prov] ? "Encrypted" : "Not set"}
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
              style={{ flex: 1 }}
              placeholder="Paste BYOK API key (stored in secrets.enc)..."
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
            <button
              type="button"
              className="ln-btn ln-btn-primary"
              onClick={async () => {
                if (!apiKeyInput.trim()) return;
                await apiJson("/api/settings/keys", {
                  method: "PUT",
                  body: JSON.stringify({ provider: keyProvider, api_key: apiKeyInput.trim() }),
                });
                setApiKeyInput("");
                setNotice(`Encrypted ${keyProvider.toUpperCase()} key saved.`);
                await reload();
              }}
            >
              Save Key
            </button>
          </div>
        </div>
      )}

      {tab === "audio" && (
        <div className="ln-surface" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "flex", gap: "8px" }}>
            <input
              className="ln-input"
              style={{ flex: 1 }}
              placeholder="New team glossary name..."
              value={newGlossaryName}
              onChange={(e) => setNewGlossaryName(e.target.value)}
            />
            <button
              type="button"
              className="ln-btn ln-btn-primary"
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
              Create Glossary
            </button>
          </div>

          {glossaries.map((g) => (
            <div key={g.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderTop: "1px solid var(--border-subtle)" }}>
              <div>
                <strong>{g.name}</strong>
                <span className="ln-meta" style={{ marginLeft: "8px" }}>
                  {(g.members || []).length} members · {(g.terms || []).length} terms
                </span>
              </div>
              <button
                type="button"
                className="ln-btn ln-btn-sm"
                onClick={async () => {
                  await apiJson(`/api/glossaries/${g.id}/activate`, { method: "POST" });
                  setNotice(`Activated glossary: ${g.name}`);
                  await reload();
                }}
              >
                Set Active
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   S06 & S08 — Roadmap Stubs
   ============================================================================ */
export function RoadmapStubScreen({
  kind,
  onNavigate,
}: {
  kind: "agents" | "templates";
  onNavigate: (route: string) => void;
}) {
  const isAgents = kind === "agents";
  return (
    <div className="ln-surface" style={{ maxWidth: "560px", margin: "32px auto" }}>
      <span className="ln-badge ln-badge-warn">{isAgents ? "Phase 4 Roadmap" : "Phase 2 Roadmap"}</span>
      <h1 style={{ fontSize: "22px", marginTop: "12px" }}>
        {isAgents ? "Custom Agents & Background Automations" : "Templates & Import/Export Hub"}
      </h1>
      <p style={{ color: "var(--ink-secondary)", fontSize: "14px" }}>
        {isAgents
          ? "OpenJarvis Chief of Staff is already active in the right panel and AI tab with L1/L2/L3 policies and 1-click Undo. Multi-agent cron builders arrive in Phase 4."
          : "Every note and table is already stored as plain Markdown and CSV in your local vault. One-click Notion/Office migration wizards arrive in Phase 2."}
      </p>
      <div style={{ display: "flex", gap: "8px", marginTop: "14px" }}>
        <button type="button" className="ln-btn ln-btn-primary" onClick={() => onNavigate("/ai")}>Open AI Assistant</button>
        <button type="button" className="ln-btn" onClick={() => onNavigate("/")}>Back to Home</button>
      </div>
    </div>
  );
}
