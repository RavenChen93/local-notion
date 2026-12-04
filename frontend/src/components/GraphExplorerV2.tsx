import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Compass,
  ExternalLink,
  FileText,
  FolderOpen,
  GitBranch,
  Mic,
  RefreshCw,
  Search,
  Table2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { apiJson } from "../api";

interface Props {
  onNavigate: (route: string, label?: string) => void;
}

interface GraphNode {
  id: string;
  label: string;
  type?: string;
  entity_type?: string;
  route?: string;
  file_path?: string;
  community?: number;
  degree?: number;
}

interface GraphEdge {
  source: string;
  target: string;
  relation?: string;
}

type NodeKind = "page" | "database" | "meeting" | "mount";

const KIND_META: Record<NodeKind, { label: string; color: string; bg: string }> = {
  page: { label: "筆記", color: "#3d3832", bg: "rgba(61, 56, 50, 0.12)" },
  database: { label: "資料表", color: "#4a6572", bg: "rgba(74, 101, 114, 0.14)" },
  meeting: { label: "會議", color: "#7f0019", bg: "rgba(127, 0, 25, 0.12)" },
  mount: { label: "掛載檔", color: "#4b6b4f", bg: "rgba(75, 107, 79, 0.14)" },
};

function inferKind(n: GraphNode): NodeKind {
  const raw = `${n.entity_type || ""} ${n.type || ""} ${n.id || ""} ${n.route || ""}`.toLowerCase();
  if (raw.includes("meeting") || raw.startsWith("mtg_")) return "meeting";
  if (raw.includes("database") || raw.includes("db_row") || raw.includes("/db/")) return "database";
  if (raw.includes("mount") || raw.includes("mounted")) return "mount";
  return "page";
}

function inferRoute(n: GraphNode): string | null {
  if (n.route) return n.route;
  const kind = inferKind(n);
  if (kind === "page") return `/page/${n.id}`;
  if (kind === "database") return `/db/${n.id}`;
  if (kind === "meeting") return `/meetings/${n.id}`;
  if (kind === "mount" && n.id.includes(":")) {
    const [mid, ...rest] = n.id.split(":");
    return `/mount/${mid}?path=${encodeURIComponent(rest.join(":"))}`;
  }
  return null;
}

function KindIcon({ kind, size = 13 }: { kind: NodeKind; size?: number }) {
  if (kind === "database") return <Table2 size={size} />;
  if (kind === "meeting") return <Mic size={size} />;
  if (kind === "mount") return <FolderOpen size={size} />;
  return <FileText size={size} />;
}

export default function GraphExplorerV2({ onNavigate }: Props) {
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [busy, setBusy] = useState(false);

  const [searchQ, setSearchQ] = useState("");
  const [showSearchDrop, setShowSearchDrop] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [depth, setDepth] = useState<1 | 2 | 0>(1); // 0 = all
  const [enabledKinds, setEnabledKinds] = useState<Record<NodeKind, boolean>>({
    page: true,
    database: true,
    meeting: true,
    mount: true,
  });

  // 2-click path tracing state
  const [pathStartId, setPathStartId] = useState<string | null>(null);
  const [pathChain, setPathChain] = useState<GraphNode[]>([]);
  const [zoom, setZoom] = useState(1);

  const loadGraph = async () => {
    const data = await apiJson<{ nodes: GraphNode[]; edges: GraphEdge[] }>("/api/graph");
    const ns = data.nodes || [];
    const es = data.edges || [];
    setNodes(ns);
    setEdges(es);
    // Auto-focus highest-degree hub node so user lands on a clean, readable focus view
    if (ns.length > 0 && !focusId) {
      const deg = new Map<string, number>();
      es.forEach((e) => {
        deg.set(e.source, (deg.get(e.source) || 0) + 1);
        deg.set(e.target, (deg.get(e.target) || 0) + 1);
      });
      const best = [...ns].sort((a, b) => (deg.get(b.id) || 0) - (deg.get(a.id) || 0))[0];
      if (best) {
        setFocusId(best.id);
        setSelectedId(best.id);
      }
    }
  };

  useEffect(() => {
    loadGraph();
  }, []);

  const nodeMap = useMemo(() => {
    const m = new Map<string, GraphNode>();
    nodes.forEach((n) => m.set(n.id, n));
    return m;
  }, [nodes]);

  const adjMap = useMemo(() => {
    const m = new Map<string, Set<string>>();
    edges.forEach((e) => {
      if (!m.has(e.source)) m.set(e.source, new Set());
      if (!m.has(e.target)) m.set(e.target, new Set());
      m.get(e.source)!.add(e.target);
      m.get(e.target)!.add(e.source);
    });
    return m;
  }, [edges]);

  // Visible subgraph based on focusId, depth, and enabledKinds
  const { visibleNodes, visibleEdges, hopMap } = useMemo(() => {
    const hops = new Map<string, number>();
    if (depth === 0 || !focusId || !nodeMap.has(focusId)) {
      nodes.forEach((n) => hops.set(n.id, n.id === focusId ? 0 : 1));
    } else {
      hops.set(focusId, 0);
      const q: Array<[string, number]> = [[focusId, 0]];
      while (q.length > 0) {
        const [cur, d] = q.shift()!;
        if (d >= depth) continue;
        for (const nb of adjMap.get(cur) || []) {
          if (!hops.has(nb)) {
            hops.set(nb, d + 1);
            q.push([nb, d + 1]);
          }
        }
      }
    }

    const vNodes = nodes.filter((n) => {
      if (!hops.has(n.id)) return false;
      if (n.id === focusId) return true;
      return enabledKinds[inferKind(n)];
    });
    const vSet = new Set(vNodes.map((n) => n.id));
    const vEdges = edges.filter((e) => vSet.has(e.source) && vSet.has(e.target));
    return { visibleNodes: vNodes, visibleEdges: vEdges, hopMap: hops };
  }, [nodes, edges, focusId, depth, enabledKinds, nodeMap, adjMap]);

  // Clean deterministic concentric layout grouped by kind (zero messy spiderweb!)
  const positions = useMemo(() => {
    const pos: Record<string, { x: number; y: number }> = {};
    const cx = 420;
    const cy = 260;

    const ring1 = visibleNodes.filter((n) => n.id !== focusId && (hopMap.get(n.id) ?? 1) === 1);
    const ring2 = visibleNodes.filter((n) => n.id !== focusId && (hopMap.get(n.id) ?? 1) >= 2);

    if (focusId && visibleNodes.some((n) => n.id === focusId)) {
      pos[focusId] = { x: cx, y: cy };
    }

    // Sort ring1 by kind so same-type project materials cluster together neatly
    const kindOrder: Record<NodeKind, number> = { page: 0, database: 1, meeting: 2, mount: 3 };
    ring1.sort((a, b) => kindOrder[inferKind(a)] - kindOrder[inferKind(b)]);

    const r1 = ring1.length > 10 ? 185 : 155;
    ring1.forEach((n, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, ring1.length);
      pos[n.id] = { x: cx + Math.cos(angle) * r1, y: cy + Math.sin(angle) * r1 };
    });

    const r2 = 245;
    ring2.forEach((n, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, ring2.length) + 0.25;
      pos[n.id] = { x: cx + Math.cos(angle) * r2, y: cy + Math.sin(angle) * r2 };
    });

    return pos;
  }, [visibleNodes, focusId, hopMap]);

  const searchHits = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    if (!q) return nodes.slice(0, 8);
    return nodes.filter((n) => (n.label || n.id).toLowerCase().includes(q)).slice(0, 10);
  }, [nodes, searchQ]);

  const selectedNode = selectedId ? nodeMap.get(selectedId) || null : null;
  const selectedNeighbors = useMemo(() => {
    if (!selectedNode) return { page: [], database: [], meeting: [], mount: [] } as Record<NodeKind, GraphNode[]>;
    const grouped: Record<NodeKind, GraphNode[]> = { page: [], database: [], meeting: [], mount: [] };
    for (const nbId of adjMap.get(selectedNode.id) || []) {
      const nb = nodeMap.get(nbId);
      if (nb) grouped[inferKind(nb)].push(nb);
    }
    return grouped;
  }, [selectedNode, adjMap, nodeMap]);

  const pathSet = useMemo(() => new Set(pathChain.map((n) => n.id)), [pathChain]);

  const handleNodeClick = async (node: GraphNode) => {
    if (pathStartId && pathStartId !== node.id) {
      try {
        const res = await apiJson<{ path_nodes: GraphNode[] }>(
          `/api/graph/path?source=${encodeURIComponent(pathStartId)}&target=${encodeURIComponent(node.id)}`
        );
        setPathChain(res.path_nodes || []);
      } catch {
        setPathChain([]);
      }
      setPathStartId(null);
      setSelectedId(node.id);
      return;
    }
    setSelectedId(node.id);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px", height: "100%", padding: "4px 0" }}>
      {/* Clean Top Controls */}
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flex: 1, minWidth: "240px", maxWidth: "420px", position: "relative" }}>
          <div style={{ position: "relative", flex: 1 }}>
            <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "var(--ink-muted)" }} />
            <input
              className="ln-input"
              style={{ width: "100%", paddingLeft: "30px", fontSize: "13px" }}
              placeholder="搜尋筆記、資料表、會議或掛載檔以聚焦..."
              value={searchQ}
              onFocus={() => setShowSearchDrop(true)}
              onBlur={() => setTimeout(() => setShowSearchDrop(false), 160)}
              onChange={(e) => {
                setSearchQ(e.target.value);
                setShowSearchDrop(true);
              }}
            />
            {showSearchDrop && searchHits.length > 0 && (
              <div
                style={{
                  position: "absolute",
                  top: "calc(100% + 4px)",
                  left: 0,
                  right: 0,
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-strong)",
                  borderRadius: "8px",
                  boxShadow: "var(--shadow-pop)",
                  zIndex: 40,
                  maxHeight: "260px",
                  overflowY: "auto",
                  padding: "4px",
                }}
              >
                {searchHits.map((n) => {
                  const k = inferKind(n);
                  return (
                    <button
                      key={n.id}
                      type="button"
                      className="tt-menu-item"
                      style={{ width: "100%", justifyContent: "space-between" }}
                      onMouseDown={() => {
                        setFocusId(n.id);
                        setSelectedId(n.id);
                        setDepth(1);
                        setPathChain([]);
                        setSearchQ(n.label || n.id);
                        setShowSearchDrop(false);
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "7px", minWidth: 0 }}>
                        <span style={{ color: KIND_META[k].color }}><KindIcon kind={k} size={13} /></span>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {n.label || n.id}
                        </span>
                      </span>
                      <span className="ln-meta" style={{ fontSize: "11px" }}>{KIND_META[k].label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Depth & Type Filters */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          <div style={{ display: "inline-flex", border: "1px solid var(--border-subtle)", borderRadius: "6px", overflow: "hidden" }}>
            {([
              [1, "1 層關聯"],
              [2, "2 層延伸"],
              [0, "全覽"],
            ] as const).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                className="ln-btn ln-btn-sm"
                style={{
                  border: "none",
                  borderRadius: 0,
                  background: depth === val ? "var(--accent)" : "transparent",
                  color: depth === val ? "var(--accent-ink)" : "var(--ink-secondary)",
                }}
                onClick={() => setDepth(val)}
              >
                {lbl}
              </button>
            ))}
          </div>

          {(["page", "database", "meeting", "mount"] as NodeKind[]).map((k) => (
            <button
              key={k}
              type="button"
              className="ln-btn ln-btn-sm"
              style={{
                opacity: enabledKinds[k] ? 1 : 0.42,
                borderColor: enabledKinds[k] ? KIND_META[k].color : "var(--border-subtle)",
              }}
              onClick={() => setEnabledKinds((prev) => ({ ...prev, [k]: !prev[k] }))}
            >
              <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: KIND_META[k].color, display: "inline-block" }} />
              {KIND_META[k].label}
            </button>
          ))}

          <button
            type="button"
            className="ln-btn ln-btn-ghost ln-btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await apiJson("/api/graph/rebuild", { method: "POST" });
                await loadGraph();
              } finally {
                setBusy(false);
              }
            }}
            title="重新掃描工作區建立關聯圖譜"
          >
            <RefreshCw size={13} /> {busy ? "更新中" : "重建"}
          </button>
        </div>
      </header>

      {pathStartId && (
        <div
          className="ln-badge ln-badge-info"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px" }}
        >
          <span>
            正在追蹤關聯路徑：請在圖上點擊第二個目標節點（起點：<strong>{nodeMap.get(pathStartId)?.label || pathStartId}</strong>）
          </span>
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setPathStartId(null)}>
            取消
          </button>
        </div>
      )}

      {/* Main Split: Clean Focus Canvas + Right Grouped Relationship Drawer */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.45fr) minmax(280px, 340px)", gap: "16px", flex: 1, minHeight: "520px" }}>
        {/* Left: Calm Radial Graph Canvas */}
        <div
          style={{
            position: "relative",
            border: "1px solid var(--border-subtle)",
            borderRadius: "10px",
            background: "var(--bg-surface)",
            overflow: "hidden",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <div style={{ position: "absolute", top: "10px", left: "12px", zIndex: 5, display: "flex", gap: "8px", alignItems: "center" }}>
            <span className="ln-meta" style={{ fontSize: "11.5px" }}>
              顯示 {visibleNodes.length} 個項目 · {visibleEdges.length} 條關聯
            </span>
          </div>
          <div style={{ position: "absolute", top: "10px", right: "10px", zIndex: 5, display: "flex", gap: "4px" }}>
            <button type="button" className="ln-btn ln-btn-sm" onClick={() => setZoom((z) => Math.min(1.8, z + 0.15))}><ZoomIn size={13} /></button>
            <button type="button" className="ln-btn ln-btn-sm" onClick={() => setZoom((z) => Math.max(0.6, z - 0.15))}><ZoomOut size={13} /></button>
          </div>

          {visibleNodes.length === 0 ? (
            <div className="ln-meta" style={{ margin: "auto", textAlign: "center", padding: "24px" }}>
              目前沒有符合條件的關聯節點，可點右上角「重建」或切換篩選類型。
            </div>
          ) : (
            <svg viewBox="0 0 840 520" style={{ width: "100%", height: "100%", minHeight: "500px" }}>
              <g transform={`translate(${420 * (1 - zoom)}, ${260 * (1 - zoom)}) scale(${zoom})`}>
                {/* Edges */}
                {visibleEdges.map((e, i) => {
                  const p1 = positions[e.source];
                  const p2 = positions[e.target];
                  if (!p1 || !p2) return null;
                  const onPath = pathSet.has(e.source) && pathSet.has(e.target);
                  const touchesSelected = selectedId && (e.source === selectedId || e.target === selectedId);
                  return (
                    <line
                      key={i}
                      x1={p1.x}
                      y1={p1.y}
                      x2={p2.x}
                      y2={p2.y}
                      stroke={onPath ? "#7f0019" : touchesSelected ? "var(--ink-secondary)" : "var(--border-strong)"}
                      strokeWidth={onPath ? 2.6 : touchesSelected ? 1.6 : 1}
                      opacity={pathSet.size > 0 && !onPath ? 0.2 : 0.72}
                    />
                  );
                })}

                {/* Nodes */}
                {visibleNodes.map((n) => {
                  const p = positions[n.id];
                  if (!p) return null;
                  const k = inferKind(n);
                  const isFocus = n.id === focusId;
                  const isSel = n.id === selectedId;
                  const onPath = pathSet.has(n.id);
                  const r = isFocus ? 18 : isSel ? 14 : 11;
                  const dim = pathSet.size > 0 && !onPath;
                  const labelText = (n.label || n.id).length > 18 ? `${(n.label || n.id).slice(0, 17)}…` : n.label || n.id;

                  return (
                    <g
                      key={n.id}
                      transform={`translate(${p.x}, ${p.y})`}
                      style={{ cursor: "pointer", opacity: dim ? 0.25 : 1 }}
                      onClick={() => handleNodeClick(n)}
                      onDoubleClick={() => {
                        setFocusId(n.id);
                        setSelectedId(n.id);
                      }}
                    >
                      {(isFocus || isSel || onPath) && (
                        <circle
                          r={r + 5}
                          fill="none"
                          stroke={onPath || isFocus ? "#7f0019" : KIND_META[k].color}
                          strokeWidth="1.8"
                          opacity={0.55}
                        />
                      )}
                      <circle
                        r={r}
                        fill={KIND_META[k].color}
                        stroke="var(--bg-elevated)"
                        strokeWidth="2"
                      />
                      <text
                        y={r + 15}
                        textAnchor="middle"
                        fontSize={isFocus ? "12.5" : "11"}
                        fontWeight={isFocus || isSel ? "700" : "500"}
                        fill="var(--ink-primary)"
                      >
                        {labelText}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          )}
        </div>

        {/* Right: Grouped Relationship Inspector Drawer */}
        <aside
          style={{
            border: "1px solid var(--border-subtle)",
            borderRadius: "10px",
            background: "var(--bg-elevated)",
            padding: "16px 18px",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
          }}
        >
          {selectedNode ? (
            <>
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                      fontSize: "11.5px",
                      fontWeight: 600,
                      padding: "2px 8px",
                      borderRadius: "4px",
                      color: KIND_META[inferKind(selectedNode)].color,
                      background: KIND_META[inferKind(selectedNode)].bg,
                    }}
                  >
                    <KindIcon kind={inferKind(selectedNode)} size={12} />
                    {KIND_META[inferKind(selectedNode)].label}
                  </span>
                  {pathChain.length > 0 && (
                    <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setPathChain([])}>
                      <X size={12} /> 清除路徑
                    </button>
                  )}
                </div>

                <h2 style={{ margin: "0 0 10px", fontSize: "17px", lineHeight: 1.4 }}>
                  {selectedNode.label || selectedNode.id}
                </h2>

                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                  {inferRoute(selectedNode) && (
                    <button
                      type="button"
                      className="ln-btn ln-btn-primary ln-btn-sm"
                      onClick={() => onNavigate(inferRoute(selectedNode)!, selectedNode.label)}
                    >
                      <ExternalLink size={12} /> 開啟項目
                    </button>
                  )}
                  {focusId !== selectedNode.id && (
                    <button
                      type="button"
                      className="ln-btn ln-btn-sm"
                      onClick={() => {
                        setFocusId(selectedNode.id);
                        setDepth(1);
                      }}
                    >
                      <Compass size={12} /> 設為焦點
                    </button>
                  )}
                  <button
                    type="button"
                    className="ln-btn ln-btn-sm"
                    onClick={() => {
                      setPathStartId(selectedNode.id);
                      setPathChain([]);
                    }}
                  >
                    <GitBranch size={12} /> 追蹤路徑
                  </button>
                </div>
              </div>

              {pathChain.length > 0 && (
                <div style={{ padding: "10px 12px", borderRadius: "6px", background: "var(--bg-surface)", borderLeft: "2.5px solid var(--accent)" }}>
                  <div className="ln-meta" style={{ fontSize: "11.5px", fontWeight: 600, marginBottom: "6px" }}>
                    最短關聯路徑（{pathChain.length} 步）
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px", fontSize: "12.5px" }}>
                    {pathChain.map((pn, i) => (
                      <span key={pn.id} style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <strong>{pn.label || pn.id}</strong>
                        {i < pathChain.length - 1 && <ArrowRight size={11} color="var(--accent)" />}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Grouped Related Materials */}
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                {(["page", "database", "meeting", "mount"] as NodeKind[]).map((k) => {
                  const list = selectedNeighbors[k];
                  if (list.length === 0) return null;
                  return (
                    <div key={k}>
                      <div className="ln-meta" style={{ fontSize: "11.5px", fontWeight: 600, marginBottom: "6px", display: "flex", alignItems: "center", gap: "5px" }}>
                        <span style={{ color: KIND_META[k].color }}><KindIcon kind={k} size={12} /></span>
                        相關{KIND_META[k].label}（{list.length}）
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        {list.map((nb) => (
                          <div
                            key={nb.id}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: "6px",
                              padding: "6px 8px",
                              borderRadius: "6px",
                              background: "var(--bg-surface)",
                              fontSize: "12.5px",
                            }}
                          >
                            <button
                              type="button"
                              className="ln-btn ln-btn-ghost ln-btn-sm"
                              style={{ padding: 0, flex: 1, justifyContent: "flex-start", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                              onClick={() => {
                                setFocusId(nb.id);
                                setSelectedId(nb.id);
                              }}
                              title="點擊聚焦此關聯項目"
                            >
                              {nb.label || nb.id}
                            </button>
                            {inferRoute(nb) && (
                              <button
                                type="button"
                                className="ln-btn ln-btn-ghost ln-btn-sm"
                                style={{ padding: "2px 4px" }}
                                title="直接開啟"
                                onClick={() => onNavigate(inferRoute(nb)!, nb.label)}
                              >
                                <ExternalLink size={12} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {Object.values(selectedNeighbors).every((arr) => arr.length === 0) && (
                  <div className="ln-meta" style={{ fontSize: "12.5px", padding: "12px 0" }}>
                    此項目目前尚無直接關聯的其他資料，可在筆記中使用 `@提及` 或重建圖譜自動建立連結。
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="ln-meta" style={{ padding: "20px 0", textAlign: "center" }}>
              點擊圖上任一節點，或使用上方搜尋框聚焦專案，即可在此檢視分類關聯清單。
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
