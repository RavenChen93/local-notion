import { useEffect, useState } from "react";
import { apiJson, PageSummary } from "../api";

/* ============================================================================
   S05 — OpenJarvis AI Workspace & Trace 1-Click Undo
   ============================================================================ */
export function AiChatScreen({
  pages,
  onNavigate,
  initialPrompt = "",
}: {
  pages: PageSummary[];
  onNavigate: (route: string) => void;
  initialPrompt?: string;
}) {
  const [status, setStatus] = useState<any>(null);
  const [autonomy, setAutonomy] = useState<"L1" | "L2" | "L3">("L3");
  const [useGraphRag, setUseGraphRag] = useState(true);
  const [mentionPageId, setMentionPageId] = useState("");
  const [prompt, setPrompt] = useState(initialPrompt);
  const [messages, setMessages] = useState<any[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<any[]>([]);
  const [tracesOpen, setTracesOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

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
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "24px" }}>🤖 OpenJarvis Chief of Staff</h1>
          <div style={{ display: "flex", gap: "8px", marginTop: "6px", flexWrap: "wrap" }}>
            <span className={`ln-badge ${status?.primary_engine === "no-engine-ready" ? "ln-badge-error" : "ln-badge-ok"}`}>
              Engine: {status?.primary_engine || "probing..."}
            </span>
            <span className="ln-badge ln-badge-info">Autonomy: {autonomy}</span>
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <select
            className="ln-select"
            value={autonomy}
            onChange={(e) => setAutonomy(e.target.value as any)}
            aria-label="Autonomy Level"
          >
            <option value="L1">L1 Read-Only</option>
            <option value="L2">L2 Approve-Before-Write</option>
            <option value="L3">L3 Full Auto (1-Click Undo)</option>
          </select>
          <button type="button" className="ln-btn" onClick={() => setTracesOpen(!tracesOpen)}>
            Traces &amp; Undo ({auditLogs.filter((a) => a.status === "executed").length})
          </button>
        </div>
      </div>

      {status?.primary_engine === "no-engine-ready" && (
        <div className="ln-card" style={{ background: "var(--warning-bg)" }}>
          No active AI engine detected. Configure Ollama or an encrypted BYOK key in{" "}
          <button type="button" className="ln-btn ln-btn-sm" onClick={() => onNavigate("/settings")}>
            Settings
          </button>.
        </div>
      )}

      {pendingApprovals.map((pa) => (
        <div key={pa.id} className="ln-card" style={{ borderLeft: "4px solid var(--accent-primary)" }}>
          <strong>L2 Pending Tool Approval:</strong> {pa.description}
          <div className="ln-meta" style={{ margin: "6px 0" }}>{JSON.stringify(pa.payload)}</div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" onClick={() => handleDecision(pa.id, "approve")}>
              Approve &amp; Execute
            </button>
            <button type="button" className="ln-btn ln-btn-danger ln-btn-sm" onClick={() => handleDecision(pa.id, "deny")}>
              Deny
            </button>
          </div>
        </div>
      ))}

      <div className="ln-card" style={{ minHeight: "280px", display: "flex", flexDirection: "column", gap: "12px" }}>
        {messages.length === 0 ? (
          <div style={{ color: "var(--ink-muted)", fontSize: "14px" }}>
            Ask across your local vault with Graphify GraphRAG, or instruct OpenJarvis to create/update notes and tables (e.g. <code>Update page_overview to append a status note</code>).
          </div>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              style={{
                padding: "10px 14px",
                borderRadius: "8px",
                background: m.role === "user" ? "var(--bg-selected)" : m.role === "error" ? "var(--danger-bg)" : "var(--bg-canvas)",
              }}
            >
              <div className="ln-meta" style={{ marginBottom: "4px" }}>
                {m.role.toUpperCase()} {m.engine ? `· ${m.engine}` : ""}
              </div>
              <div style={{ whiteSpace: "pre-wrap" }}>{m.content}</div>
              {m.citations?.length > 0 && (
                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px" }}>
                  {m.citations.map((c: any, ci: number) => (
                    <button
                      key={ci}
                      type="button"
                      className="ln-badge ln-badge-info"
                      style={{ border: "none", cursor: "pointer" }}
                      onClick={() => c.doc_type === "page" && onNavigate(`/page/${c.doc_id}`)}
                    >
                      📄 {c.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <div className="ln-card" style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
        <select
          className="ln-select"
          style={{ fontSize: "13px" }}
          value={mentionPageId}
          onChange={(e) => setMentionPageId(e.target.value)}
        >
          <option value="">@Mention context (optional)...</option>
          {pages.map((p) => (
            <option key={p.id} value={p.id}>@{p.title}</option>
          ))}
        </select>
        <label style={{ fontSize: "12px", display: "flex", alignItems: "center", gap: "4px" }}>
          <input type="checkbox" checked={useGraphRag} onChange={(e) => setUseGraphRag(e.target.checked)} />
          GraphRAG
        </label>
        <input
          className="ln-input"
          style={{ flex: 1, minWidth: "220px" }}
          placeholder="Message OpenJarvis..."
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && sendPrompt()}
        />
        <button type="button" className="ln-btn ln-btn-primary" disabled={busy} onClick={sendPrompt}>
          Send
        </button>
      </div>

      {tracesOpen && (
        <aside className="ln-drawer" aria-label="Execution Traces Drawer">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <strong>OpenJarvis Action Audit &amp; Undo</strong>
            <button type="button" className="ln-btn ln-btn-sm" onClick={() => setTracesOpen(false)}>Close</button>
          </div>
          {auditLogs.length === 0 ? (
            <p className="ln-meta">No tool mutations recorded yet.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {auditLogs.map((a) => (
                <div key={a.id} className="ln-card" style={{ padding: "10px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: "13px" }}>{a.tool_name}</strong>
                    <span className={`ln-badge ${a.status === "undone" ? "ln-badge-warn" : "ln-badge-ok"}`}>
                      {a.status}
                    </span>
                  </div>
                  <div className="ln-meta" style={{ marginTop: "4px" }}>{a.target_path}</div>
                  {a.status === "executed" && (
                    <button
                      type="button"
                      className="ln-btn ln-btn-sm ln-btn-warm"
                      style={{ marginTop: "8px" }}
                      onClick={() => handleUndo(a.id)}
                    >
                      ↶ 1-Click Undo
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
   S11 — Graphify Knowledge Graph Explorer
   ============================================================================ */
export function GraphExplorerScreen({ onNavigate }: { onNavigate: (route: string) => void }) {
  const [graph, setGraph] = useState<any>(null);
  const [selectedComm, setSelectedComm] = useState<string>("");
  const [pathSrc, setPathSrc] = useState("");
  const [pathDst, setPathDst] = useState("");
  const [highlightIds, setHighlightIds] = useState<Set<string>>(new Set());
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const loadGraph = async (comm?: string) => {
    const q = comm !== undefined && comm !== "" ? `?community_id=${comm}` : "";
    const data = await apiJson(`/api/graph${q}`);
    setGraph(data);
  };

  useEffect(() => {
    loadGraph();
  }, []);

  const handleRebuild = async () => {
    setBusy(true);
    try {
      await apiJson("/api/graph/rebuild", { method: "POST" });
      await loadGraph(selectedComm);
    } finally {
      setBusy(false);
    }
  };

  const handleFindPath = async () => {
    if (!pathSrc || !pathDst) return;
    const res = await apiJson<{ path_nodes: any[] }>(
      `/api/graph/path?source=${encodeURIComponent(pathSrc)}&target=${encodeURIComponent(pathDst)}`
    );
    setHighlightIds(new Set((res.path_nodes || []).map((n) => n.id)));
  };

  const nodes = graph?.nodes || [];
  const edges = graph?.edges || [];
  const palette = ["#2F6FED", "#C85A32", "#1F7A4D", "#8B5CF6", "#B4690E", "#0E7490"];
  const coords: Record<string, { x: number; y: number }> = {};
  nodes.forEach((n: any, i: number) => {
    const angle = (2 * Math.PI * i) / Math.max(1, nodes.length);
    const radius = Math.min(200, 60 + nodes.length * 8);
    coords[n.id] = {
      x: 340 + Math.cos(angle) * radius,
      y: 230 + Math.sin(angle) * radius,
    };
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "24px" }}>🕸️ Graphify Knowledge Graph</h1>
          <span className="ln-meta">
            {nodes.length} nodes · {edges.length} edges · {graph?.communities?.length || 0} communities
          </span>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <select
            className="ln-select"
            value={selectedComm}
            onChange={(e) => {
              setSelectedComm(e.target.value);
              loadGraph(e.target.value);
            }}
          >
            <option value="">All Communities</option>
            {(graph?.communities || []).map((c: any) => (
              <option key={c.id} value={String(c.id)}>{c.label} ({c.size})</option>
            ))}
          </select>
          <button type="button" className="ln-btn ln-btn-primary" disabled={busy} onClick={handleRebuild}>
            Rebuild Graph
          </button>
        </div>
      </div>

      {/* Shortest Path Finder */}
      <div className="ln-card" style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", padding: "12px" }}>
        <span className="ln-meta">Path Finder:</span>
        <input className="ln-input" placeholder="Source node ID or label" value={pathSrc} onChange={(e) => setPathSrc(e.target.value)} />
        <span>→</span>
        <input className="ln-input" placeholder="Target node ID or label" value={pathDst} onChange={(e) => setPathDst(e.target.value)} />
        <button type="button" className="ln-btn ln-btn-sm" onClick={handleFindPath}>Find Shortest Path</button>
        {highlightIds.size > 0 && (
          <button type="button" className="ln-btn ln-btn-sm" onClick={() => setHighlightIds(new Set())}>Clear</button>
        )}
      </div>

      <div className="ln-card" style={{ padding: "8px" }}>
        <svg width="100%" viewBox="0 0 680 460" style={{ background: "var(--bg-canvas)", borderRadius: "8px" }}>
          {edges.map((e: any, idx: number) => {
            const p1 = coords[e.source];
            const p2 = coords[e.target];
            if (!p1 || !p2) return null;
            const highlighted = highlightIds.has(e.source) && highlightIds.has(e.target);
            return (
              <line
                key={idx}
                x1={p1.x}
                y1={p1.y}
                x2={p2.x}
                y2={p2.y}
                stroke={highlighted ? "#C85A32" : "#CBC3B4"}
                strokeWidth={highlighted ? 3 : 1.3}
              />
            );
          })}
          {nodes.map((n: any) => {
            const pt = coords[n.id];
            if (!pt) return null;
            const fill = palette[(n.community_id || 0) % palette.length];
            const isHi = highlightIds.has(n.id);
            return (
              <g key={n.id} transform={`translate(${pt.x}, ${pt.y})`} style={{ cursor: "pointer" }} onClick={() => setSelectedNode(n)}>
                <circle r={isHi ? 14 : 10} fill={fill} stroke="#FFFFFF" strokeWidth="2" />
                <text y="22" textAnchor="middle" fontSize="11" fill="#1F1D1A">
                  {String(n.label || n.id).slice(0, 18)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {selectedNode && (
        <aside className="ln-drawer" aria-label="Node Detail Sidebar">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong>{selectedNode.label}</strong>
            <button type="button" className="ln-btn ln-btn-sm" onClick={() => setSelectedNode(null)}>Close</button>
          </div>
          <div className="ln-meta" style={{ marginTop: "8px" }}>
            <div>ID: {selectedNode.id}</div>
            <div>Type: {selectedNode.entity_type}</div>
            <div>Community: #{selectedNode.community_id} · Degree: {selectedNode.degree}</div>
            <div>Source: {selectedNode.source_path}</div>
          </div>
          {selectedNode.entity_type === "page" && (
            <button
              type="button"
              className="ln-btn ln-btn-primary"
              style={{ marginTop: "12px" }}
              onClick={() => onNavigate(`/page/${selectedNode.id}`)}
            >
              Open Source Page →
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

  const restoreTrash = async (trashId: string) => {
    await apiJson(`/api/trash/${trashId}/restore`, { method: "POST" });
    await reload();
    onRefreshWorkspace();
  };

  const purgeTrash = async (trashId: string) => {
    await apiJson(`/api/trash/${trashId}?confirm=true`, { method: "DELETE" });
    await reload();
    onRefreshWorkspace();
  };

  const viewDiff = async (snapId: string) => {
    const d = await apiJson(`/api/snapshots/${snapId}/diff`);
    setActiveDiff(d);
  };

  const restoreSnapshot = async (snapId: string) => {
    await apiJson(`/api/snapshots/${snapId}/restore`, { method: "POST" });
    setActiveDiff(null);
    await reload();
    onRefreshWorkspace();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <h1 style={{ margin: 0, fontSize: "24px" }}>🗑️ Trash &amp; Snapshot History</h1>

      <div className="ln-card">
        <h3 style={{ marginTop: 0 }}>Soft-Deleted Items (.trash/)</h3>
        {trash.length === 0 ? (
          <p className="ln-meta">Trash is empty.</p>
        ) : (
          trash.map((item) => (
            <div key={item.trash_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--border-hairline)" }}>
              <div>
                <strong>{item.title || item.entity_id}</strong>{" "}
                <span className="ln-badge ln-badge-info">{item.item_type}</span>
                <div className="ln-meta">{item.relative_path} · {item.deleted_at}</div>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button type="button" className="ln-btn ln-btn-sm ln-btn-primary" onClick={() => restoreTrash(item.trash_id)}>
                  Restore
                </button>
                <button type="button" className="ln-btn ln-btn-sm ln-btn-danger" onClick={() => purgeTrash(item.trash_id)}>
                  Purge Permanently
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="ln-card">
        <h3 style={{ marginTop: 0 }}>Pre-Write Version Snapshots</h3>
        {snapshots.length === 0 ? (
          <p className="ln-meta">No snapshots recorded yet.</p>
        ) : (
          snapshots.map((sn) => (
            <div key={sn.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--border-hairline)" }}>
              <div>
                <strong>{sn.target_id}</strong> <span className="ln-meta">({sn.actor} · {sn.reason})</span>
                <div className="ln-meta">{sn.created_at}</div>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <button type="button" className="ln-btn ln-btn-sm" onClick={() => viewDiff(sn.id)}>View Diff</button>
                <button type="button" className="ln-btn ln-btn-sm ln-btn-primary" onClick={() => restoreSnapshot(sn.id)}>
                  Restore Version
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {activeDiff && (
        <aside className="ln-drawer" aria-label="Snapshot Diff Viewer">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <strong>Snapshot Diff ({activeDiff.snapshot_id})</strong>
            <button type="button" className="ln-btn ln-btn-sm" onClick={() => setActiveDiff(null)}>Close</button>
          </div>
          <button
            type="button"
            className="ln-btn ln-btn-primary ln-btn-sm"
            style={{ marginBottom: "10px" }}
            onClick={() => restoreSnapshot(activeDiff.snapshot_id)}
          >
            Restore This Version
          </button>
          <pre className="ln-code-block" style={{ whiteSpace: "pre-wrap", fontSize: "12px" }}>
            {activeDiff.unified_diff || "(Identical to current file)"}
          </pre>
        </aside>
      )}
    </div>
  );
}

/* ============================================================================
   S09 — Settings, Mounted Folders, Encrypted BYOK Keys & Glossaries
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

  const attachMount = async () => {
    if (!mountLabel.trim() || !mountPath.trim()) return;
    await apiJson("/api/mounts", {
      method: "POST",
      body: JSON.stringify({
        label: mountLabel.trim(),
        absolute_path: mountPath.trim(),
        access_mode: mountMode,
      }),
    });
    setMountLabel("");
    setMountPath("");
    setNotice("Mounted local folder successfully.");
    await reload();
    onRefreshWorkspace();
  };

  const saveByokKey = async () => {
    if (!apiKeyInput.trim()) return;
    await apiJson("/api/settings/keys", {
      method: "PUT",
      body: JSON.stringify({ provider: keyProvider, api_key: apiKeyInput.trim() }),
    });
    setApiKeyInput("");
    setNotice(`Saved encrypted ${keyProvider.toUpperCase()} key to secrets.enc.`);
    await reload();
  };

  const updateAutonomy = async (level: string) => {
    await apiJson("/api/settings", {
      method: "PUT",
      body: JSON.stringify({ autonomy_level: level }),
    });
    setNotice(`Updated global autonomy policy to ${level}.`);
    await reload();
    onRefreshWorkspace();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <h1 style={{ margin: 0, fontSize: "24px" }}>⚙️ Workspace Settings</h1>

      <div style={{ display: "flex", gap: "8px" }}>
        <button type="button" className={`ln-btn ${tab === "mounts" ? "ln-btn-primary" : ""}`} onClick={() => setTab("mounts")}>
          Vault &amp; Mounted Folders
        </button>
        <button type="button" className={`ln-btn ${tab === "ai" ? "ln-btn-primary" : ""}`} onClick={() => setTab("ai")}>
          AI &amp; Encrypted BYOK Keys
        </button>
        <button type="button" className={`ln-btn ${tab === "audio" ? "ln-btn-primary" : ""}`} onClick={() => setTab("audio")}>
          Audio &amp; Team Glossaries
        </button>
      </div>

      {notice && <div className="ln-badge ln-badge-ok">{notice}</div>}

      {tab === "mounts" && (
        <div className="ln-card" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div>
            <strong>Primary Vault Path:</strong>{" "}
            <span className="ln-meta">{settings?.config?.vault_path}</span>
            <button
              type="button"
              className="ln-btn ln-btn-sm"
              style={{ marginLeft: "10px" }}
              onClick={async () => {
                const r = await apiJson("/api/workspace/reindex", { method: "POST" });
                setNotice(`Rebuilt SQLite FTS5 index (${r.duration_ms}ms).`);
                onRefreshWorkspace();
              }}
            >
              Rebuild FTS5 Index
            </button>
          </div>

          <hr style={{ border: 0, borderTop: "1px solid var(--border-hairline)", width: "100%" }} />
          <h3 style={{ margin: 0 }}>Zero-Copy Mounted Local Folders</h3>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input className="ln-input" placeholder="Label (e.g. FY115 Projects)" value={mountLabel} onChange={(e) => setMountLabel(e.target.value)} />
            <input className="ln-input" style={{ flex: 1, minWidth: "220px" }} placeholder="Absolute Windows folder path (e.g. D:\Projects)" value={mountPath} onChange={(e) => setMountPath(e.target.value)} />
            <select className="ln-select" value={mountMode} onChange={(e) => setMountMode(e.target.value as any)}>
              <option value="read_only">Read-Only (R/O)</option>
              <option value="read_write">Read/Write (R/W)</option>
            </select>
            <button type="button" className="ln-btn ln-btn-primary" onClick={attachMount}>Attach Folder</button>
          </div>

          {mounts.map((m) => (
            <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--border-hairline)" }}>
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
                Detach (Keep Files)
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === "ai" && (
        <div className="ln-card" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <div>
            <strong>Global OpenJarvis Autonomy Policy: </strong>
            <select
              className="ln-select"
              value={settings?.config?.autonomy_level || "L3"}
              onChange={(e) => updateAutonomy(e.target.value)}
            >
              <option value="L1">L1 — Read-Only Advisor</option>
              <option value="L2">L2 — Approve Before Write</option>
              <option value="L3">L3 — Full Auto Chief of Staff (+ 1-Click Undo)</option>
            </select>
          </div>

          <h3 style={{ margin: 0 }}>Per-Vault Fernet Encrypted BYOK Keys (secrets.enc)</h3>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {(["gemini", "openai", "anthropic"] as const).map((prov) => (
              <span key={prov} className={`ln-badge ${settings?.keys_status?.[prov] ? "ln-badge-ok" : "ln-badge-warn"}`}>
                {prov.toUpperCase()}: {settings?.keys_status?.[prov] ? "Configured" : "Not set"}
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
              placeholder="Paste API Key (never stored in plaintext)..."
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
            <button type="button" className="ln-btn ln-btn-primary" onClick={saveByokKey}>Save Encrypted Key</button>
            <button
              type="button"
              className="ln-btn"
              onClick={async () => {
                const res = await apiJson(`/api/settings/keys/${keyProvider}/test`, { method: "POST" });
                setNotice(`${keyProvider.toUpperCase()}: ${res.detail}`);
              }}
            >
              Test Key
            </button>
          </div>
        </div>
      )}

      {tab === "audio" && (
        <div className="ln-card" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          <h3 style={{ margin: 0 }}>Switchable Team &amp; Company Glossaries</h3>
          <div style={{ display: "flex", gap: "8px" }}>
            <input
              className="ln-input"
              style={{ flex: 1 }}
              placeholder="New glossary name (e.g. New Company Team)"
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
              + Create Glossary
            </button>
          </div>

          {glossaries.map((g) => (
            <div key={g.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--border-hairline)" }}>
              <div>
                <strong>{g.name}</strong>{" "}
                <span className="ln-meta">({(g.members || []).length} members, {(g.terms || []).length} terms)</span>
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
   S06 & S08 — Roadmap Stubs (/ai/agents & /templates)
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
    <div className="ln-card" style={{ maxWidth: "640px", margin: "24px auto" }}>
      <span className="ln-badge ln-badge-warn">{isAgents ? "Coming in Phase 4" : "Coming in Phase 2"}</span>
      <h1 style={{ fontSize: "24px", marginTop: "12px" }}>
        {isAgents ? "Custom Agent & Cron Builder" : "Templates & Import/Export Hub"}
      </h1>
      <p style={{ color: "var(--ink-secondary)" }}>
        {isAgents
          ? "Phase 1 MVP already includes the full-permission OpenJarvis Chief of Staff (7 tool groups + L1/L2/L3 autonomy + 1-click Undo). Dedicated multi-agent builders and background cron/folder-watch daemons arrive in Phase 4."
          : "Phase 1 MVP stores every note as open Markdown (.md) and every table as RFC-4180 CSV (.csv) directly in your local vault. One-click Notion ZIP/XLSX/DOCX/PPTX wizards arrive in Phase 2."}
      </p>
      <div style={{ display: "flex", gap: "8px", marginTop: "16px", flexWrap: "wrap" }}>
        <button type="button" className="ln-btn ln-btn-primary" onClick={() => onNavigate("/ai")}>
          Open AI Assistant
        </button>
        <button type="button" className="ln-btn" onClick={() => onNavigate("/settings")}>
          Manage Vault &amp; Mounts
        </button>
        <button type="button" className="ln-btn" onClick={() => onNavigate("/")}>
          Back to Home
        </button>
      </div>
    </div>
  );
}
