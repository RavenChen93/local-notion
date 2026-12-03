import { useCallback, useEffect, useState } from "react";
import {
  apiJson,
  BlockItem,
  HealthStatus,
  PageDetail,
  PageSummary,
  WorkspaceSummary,
} from "./api";
import {
  AiChatScreen,
  GraphExplorerScreen,
  RoadmapStubScreen,
  SettingsScreen,
  TrashAndHistoryScreen,
} from "./components/AiWorkspace";
import BlockEditor from "./components/BlockEditor";
import CommandModal from "./components/CommandModal";
import DatabaseView from "./components/DatabaseView";
import MeetingStudio from "./components/MeetingStudio";

export type { HealthStatus };

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; data: HealthStatus }
  | { kind: "error"; message: string };

function flattenPages(tree: PageSummary[]): PageSummary[] {
  const out: PageSummary[] = [];
  for (const node of tree || []) {
    out.push(node);
    if (node.children?.length) {
      out.push(...flattenPages(node.children));
    }
  }
  return out;
}

function PageTreeItem({
  node,
  activeRoute,
  depth = 0,
  onNavigate,
  onCreateChild,
}: {
  node: PageSummary;
  activeRoute: string;
  depth?: number;
  onNavigate: (route: string) => void;
  onCreateChild: (parentId: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const route = `/page/${node.id}`;
  const hasChildren = Boolean(node.children && node.children.length > 0);

  return (
    <div>
      <div
        className={`ln-nav-item ${activeRoute === route ? "active" : ""}`}
        style={{ paddingLeft: `${10 + depth * 14}px` }}
        onClick={() => onNavigate(route)}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {hasChildren && (
            <span
              onClick={(e) => {
                e.stopPropagation();
                setExpanded(!expanded);
              }}
              style={{ marginRight: "4px" }}
            >
              {expanded ? "▾" : "▸"}
            </span>
          )}
          {node.icon || "📄"} {node.title}
        </span>
        <span
          title="Add subpage"
          style={{ fontSize: "12px", opacity: 0.7 }}
          onClick={(e) => {
            e.stopPropagation();
            onCreateChild(node.id);
          }}
        >
          +
        </span>
      </div>
      {hasChildren &&
        expanded &&
        node.children!.map((child) => (
          <PageTreeItem
            key={child.id}
            node={child}
            activeRoute={activeRoute}
            depth={depth + 1}
            onNavigate={onNavigate}
            onCreateChild={onCreateChild}
          />
        ))}
    </div>
  );
}

function PageEditorScreen({
  pageId,
  allPages,
  onNavigate,
  onWorkspaceChanged,
}: {
  pageId: string;
  allPages: PageSummary[];
  onNavigate: (route: string) => void;
  onWorkspaceChanged: () => void;
}) {
  const [page, setPage] = useState<PageDetail | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<any[]>([]);

  const loadPage = useCallback(async () => {
    setError(null);
    try {
      const p = await apiJson<PageDetail>(`/api/pages/${pageId}`);
      setPage(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load page");
    }
  }, [pageId]);

  useEffect(() => {
    setHistoryOpen(false);
    loadPage();
  }, [loadPage]);

  const persistUpdate = async (patch: Record<string, any>) => {
    if (!page) return;
    setSaving(true);
    try {
      const updated = await apiJson<PageDetail>(`/api/pages/${page.id}`, {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      setPage(updated);
      onWorkspaceChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save page");
    } finally {
      setSaving(false);
    }
  };

  const openSnapshots = async () => {
    setHistoryOpen(true);
    const sn = await apiJson<{ items: any[] }>(
      `/api/snapshots?target_id=${encodeURIComponent(pageId)}`
    );
    setSnapshots(sn.items || []);
  };

  if (error && !page) {
    return (
      <div className="ln-badge ln-badge-error" role="alert">
        {error}
      </div>
    );
  }
  if (!page) {
    return <div className="ln-badge ln-badge-loading">Loading page...</div>;
  }

  const fontFamily =
    page.font === "serif"
      ? "var(--font-serif)"
      : page.font === "mono"
      ? "var(--font-mono)"
      : "var(--font-sans)";

  return (
    <div style={{ fontFamily, fontSize: page.small_text ? "13.5px" : "15px" }}>
      {page.cover && <div className="ln-page-cover" />}

      {/* Header Controls */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
        <div className="ln-meta">
          {page.file_path} · {page.word_count} words {saving ? "· Saving..." : ""}
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          <button
            type="button"
            className={`ln-btn ln-btn-sm ${page.is_favorite ? "ln-btn-warm" : ""}`}
            onClick={() => persistUpdate({ is_favorite: !page.is_favorite, create_snapshot: false })}
          >
            {page.is_favorite ? "★ Favorited" : "☆ Favorite"}
          </button>
          <select
            className="ln-select"
            style={{ fontSize: "12px", padding: "2px 6px" }}
            value={page.font}
            disabled={page.locked}
            onChange={(e) => persistUpdate({ font: e.target.value, create_snapshot: false })}
          >
            <option value="sans">Sans</option>
            <option value="serif">Serif</option>
            <option value="mono">Mono</option>
          </select>
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            disabled={page.locked}
            onClick={() => persistUpdate({ full_width: !page.full_width, create_snapshot: false })}
          >
            {page.full_width ? "Standard Width" : "Full Width"}
          </button>
          <button
            type="button"
            className={`ln-btn ln-btn-sm ${page.locked ? "ln-btn-warm" : ""}`}
            onClick={() => persistUpdate({ locked: !page.locked, create_snapshot: false })}
          >
            {page.locked ? "🔒 Unlock" : "🔓 Lock"}
          </button>
          <button type="button" className="ln-btn ln-btn-sm" onClick={openSnapshots}>
            History
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-sm ln-btn-danger"
            onClick={async () => {
              await apiJson(`/api/pages/${page.id}`, { method: "DELETE" });
              onWorkspaceChanged();
              onNavigate("/");
            }}
          >
            Trash
          </button>
        </div>
      </div>

      {page.locked && (
        <div className="ln-badge ln-badge-warn" style={{ marginBottom: "10px" }}>
          Page is locked against accidental edits. Click "Unlock" to edit.
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "12px" }}>
        <input
          className="ln-input"
          style={{ width: "48px", textAlign: "center", fontSize: "22px", padding: "4px" }}
          value={page.icon || "📝"}
          disabled={page.locked}
          onChange={(e) => setPage({ ...page, icon: e.target.value })}
          onBlur={() => persistUpdate({ icon: page.icon, create_snapshot: false })}
        />
        <input
          className="ln-page-title-input"
          value={page.title}
          disabled={page.locked}
          onChange={(e) => setPage({ ...page, title: e.target.value })}
          onBlur={() => persistUpdate({ title: page.title })}
        />
      </div>

      <BlockEditor
        pageId={page.id}
        blocks={page.blocks}
        locked={page.locked}
        allPages={allPages}
        onNavigate={onNavigate}
        onChange={(nextBlocks: BlockItem[]) => {
          setPage({ ...page, blocks: nextBlocks });
          persistUpdate({ blocks: nextBlocks });
        }}
      />

      {page.backlinks?.length > 0 && (
        <div className="ln-card" style={{ marginTop: "28px", padding: "12px 16px" }}>
          <div className="ln-section-label" style={{ paddingLeft: 0 }}>
            Backlinks ({page.backlinks.length})
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "6px" }}>
            {page.backlinks.map((b) => (
              <button
                key={b.page_id}
                type="button"
                className="ln-btn ln-btn-sm"
                onClick={() => onNavigate(`/page/${b.page_id}`)}
              >
                ↖ {b.title}
              </button>
            ))}
          </div>
        </div>
      )}

      {historyOpen && (
        <aside className="ln-drawer" aria-label="Page Snapshot History">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <strong>Page Snapshots</strong>
            <button type="button" className="ln-btn ln-btn-sm" onClick={() => setHistoryOpen(false)}>
              Close
            </button>
          </div>
          {snapshots.length === 0 ? (
            <p className="ln-meta">No snapshots saved for this page yet.</p>
          ) : (
            snapshots.map((sn) => (
              <div key={sn.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--border-hairline)" }}>
                <div className="ln-meta">{sn.created_at} · {sn.actor}</div>
                <button
                  type="button"
                  className="ln-btn ln-btn-sm ln-btn-primary"
                  style={{ marginTop: "6px" }}
                  onClick={async () => {
                    await apiJson(`/api/snapshots/${sn.id}/restore`, { method: "POST" });
                    setHistoryOpen(false);
                    await loadPage();
                    onWorkspaceChanged();
                  }}
                >
                  Restore Snapshot
                </button>
              </div>
            ))
          )}
        </aside>
      )}
    </div>
  );
}

export default function App() {
  const [healthState, setHealthState] = useState<LoadState>({ kind: "loading" });
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null);
  const [route, setRoute] = useState<string>(() => window.location.pathname || "/");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [quickAiPrompt, setQuickAiPrompt] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const navigate = useCallback((nextRoute: string) => {
    setRoute(nextRoute);
    if (window.location.pathname !== nextRoute) {
      window.history.pushState({}, "", nextRoute);
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      const ws = await apiJson<WorkspaceSummary>("/api/workspace");
      setWorkspace(ws);
    } catch {
      // Safe fallback when unit tests only mock /api/health
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/health")
      .then(async (res) => {
        if (!res || !res.ok) {
          throw new Error(`HTTP ${res?.status ?? 500}`);
        }
        return (await res.json()) as HealthStatus;
      })
      .then((data) => {
        if (!cancelled) {
          setHealthState({ kind: "ready", data });
          refreshWorkspace();
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : "Failed to load health status";
          setHealthState({ kind: "error", message });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [refreshWorkspace]);

  // Global keyboard shortcuts (Ctrl+K, Ctrl+\, Escape) + popstate
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
      } else if (e.key === "Escape" && cmdOpen) {
        setCmdOpen(false);
      }
    };
    const onPopState = () => setRoute(window.location.pathname || "/");
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
    };
  }, [cmdOpen]);

  // Live /ws/events subscription for external disk sync & undo notifications
  useEffect(() => {
    if (
      healthState.kind !== "ready" ||
      typeof WebSocket === "undefined" ||
      (import.meta as any).env?.MODE === "test"
    ) {
      return;
    }
    let ws: WebSocket | null = null;
    try {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${window.location.host}/ws/events`);
      ws.onmessage = (ev) => {
        try {
          const frame = JSON.parse(ev.data);
          if (frame?.event) {
            refreshWorkspace();
            if (frame.event === "undo_completed") {
              setToast("1-Click Undo restored previous version.");
              setTimeout(() => setToast(null), 3000);
            }
          }
        } catch {
          // ignore
        }
      };
    } catch {
      // ignore in headless test environments
    }
    return () => {
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [healthState.kind, refreshWorkspace]);

  const createNewPage = async (parentId: string | null = null) => {
    const created = await apiJson<PageDetail>("/api/pages", {
      method: "POST",
      body: JSON.stringify({ title: "Untitled Note", icon: "📝", parent_id: parentId }),
    });
    await refreshWorkspace();
    navigate(`/page/${created.id}`);
  };

  const createNewDatabase = async () => {
    const created = await apiJson<{ id: string }>("/api/databases", {
      method: "POST",
      body: JSON.stringify({ name: "New Smart Table" }),
    });
    await refreshWorkspace();
    navigate(`/db/${created.id}`);
  };

  const createNewMeeting = async () => {
    const created = await apiJson<{ id: string }>("/api/meetings", {
      method: "POST",
      body: JSON.stringify({ title: "Team Sync Recording" }),
    });
    await refreshWorkspace();
    navigate(`/meetings/${created.id}`);
  };

  const allPages = flattenPages(workspace?.sidebar.pages_tree || []);
  const isFullWidth =
    route.startsWith("/db/") || route === "/graph";

  return (
    <div className={`ln-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      <aside className="ln-sidebar" aria-label="Workspace Navigation">
        <div className="ln-brand">
          <div className="ln-brand-left">
            <span className="ln-brand-mark">LN+</span>
            <span>{workspace?.workspace_name || "Local Notion+"}</span>
          </div>
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            title="Quick Search (Ctrl+K)"
            onClick={() => setCmdOpen(true)}
          >
            ⌘K
          </button>
        </div>

        <button type="button" className="ln-btn ln-btn-primary" onClick={() => createNewPage(null)}>
          + New Page
        </button>

        <ul className="ln-nav-list">
          <li>
            <button type="button" className={`ln-nav-item ${route === "/" ? "active" : ""}`} onClick={() => navigate("/")}>
              <span>🏠 Home</span>
            </button>
          </li>
          <li>
            <button type="button" className={`ln-nav-item ${route === "/ai" ? "active" : ""}`} onClick={() => navigate("/ai")}>
              <span>🤖 AI Assistant</span>
              {workspace?.autonomy_level && <span className="ln-meta">{workspace.autonomy_level}</span>}
            </button>
          </li>
          <li>
            <button type="button" className={`ln-nav-item ${route === "/graph" ? "active" : ""}`} onClick={() => navigate("/graph")}>
              <span>🕸️ Knowledge Graph</span>
            </button>
          </li>
          <li>
            <button type="button" className={`ln-nav-item ${route === "/trash" ? "active" : ""}`} onClick={() => navigate("/trash")}>
              <span>🗑️ Trash &amp; History</span>
            </button>
          </li>
          <li>
            <button type="button" className={`ln-nav-item ${route === "/settings" ? "active" : ""}`} onClick={() => navigate("/settings")}>
              <span>⚙️ Settings</span>
            </button>
          </li>
          <li>
            <button type="button" className={`ln-nav-item ${route === "/ai/agents" ? "active" : ""}`} onClick={() => navigate("/ai/agents")}>
              <span>🧩 Custom Agents</span>
              <span className="ln-meta">P4</span>
            </button>
          </li>
          <li>
            <button type="button" className={`ln-nav-item ${route === "/templates" ? "active" : ""}`} onClick={() => navigate("/templates")}>
              <span>📑 Templates</span>
              <span className="ln-meta">P2</span>
            </button>
          </li>
        </ul>

        {workspace && (
          <>
            {workspace.sidebar.favorites.length > 0 && (
              <div>
                <div className="ln-section-label">Favorites</div>
                {workspace.sidebar.favorites.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`ln-nav-item ${route === `/page/${p.id}` ? "active" : ""}`}
                    onClick={() => navigate(`/page/${p.id}`)}
                  >
                    <span>★ {p.title}</span>
                  </button>
                ))}
              </div>
            )}

            <div>
              <div className="ln-section-label">
                <span>Pages</span>
                <button type="button" className="ln-btn ln-btn-sm" onClick={() => createNewPage(null)}>+</button>
              </div>
              {workspace.sidebar.pages_tree.map((node) => (
                <PageTreeItem
                  key={node.id}
                  node={node}
                  activeRoute={route}
                  onNavigate={navigate}
                  onCreateChild={(pid) => createNewPage(pid)}
                />
              ))}
            </div>

            <div>
              <div className="ln-section-label">
                <span>Smart Tables</span>
                <button type="button" className="ln-btn ln-btn-sm" onClick={createNewDatabase}>+</button>
              </div>
              {workspace.sidebar.databases.map((db) => (
                <button
                  key={db.id}
                  type="button"
                  className={`ln-nav-item ${route === `/db/${db.id}` ? "active" : ""}`}
                  onClick={() => navigate(`/db/${db.id}`)}
                >
                  <span>📊 {db.name}</span>
                  <span className="ln-meta">{db.row_count}</span>
                </button>
              ))}
            </div>

            <div>
              <div className="ln-section-label">
                <span>Meetings</span>
                <button type="button" className="ln-btn ln-btn-sm" onClick={createNewMeeting}>+</button>
              </div>
              {workspace.sidebar.meetings.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`ln-nav-item ${route === `/meetings/${m.id}` ? "active" : ""}`}
                  onClick={() => navigate(`/meetings/${m.id}`)}
                >
                  <span>🎙️ {m.title}</span>
                </button>
              ))}
            </div>

            <div>
              <div className="ln-section-label">
                <span>Mounted Folders</span>
                <button type="button" className="ln-btn ln-btn-sm" onClick={() => navigate("/settings")}>+</button>
              </div>
              {workspace.sidebar.mounts.map((mnt) => (
                <button
                  key={mnt.id}
                  type="button"
                  className="ln-nav-item"
                  onClick={() => navigate("/settings")}
                >
                  <span>📁 {mnt.label}</span>
                  <span className="ln-meta">{mnt.access_mode === "read_write" ? "R/W" : "R/O"}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </aside>

      <div className="ln-viewport">
        <header className="ln-topbar">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              className="ln-btn ln-btn-sm"
              onClick={() => setSidebarCollapsed((v) => !v)}
              title="Toggle Sidebar (Ctrl+\)"
            >
              ☰
            </button>
            <span className="ln-meta">{route}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button type="button" className="ln-btn ln-btn-sm" onClick={() => setCmdOpen(true)}>
              🔍 Quick Search (Ctrl+K)
            </button>
          </div>
        </header>

        <main className={`ln-main ${isFullWidth ? "full-width" : ""}`}>
          {route.startsWith("/page/") ? (
            <PageEditorScreen
              pageId={route.slice("/page/".length)}
              allPages={allPages}
              onNavigate={navigate}
              onWorkspaceChanged={refreshWorkspace}
            />
          ) : route.startsWith("/db/") ? (
            <DatabaseView dbId={route.slice("/db/".length)} />
          ) : route.startsWith("/meetings/") ? (
            <MeetingStudio
              meetingId={route.slice("/meetings/".length)}
              databases={workspace?.sidebar.databases || []}
              onNavigate={navigate}
            />
          ) : route === "/ai" ? (
            <AiChatScreen pages={allPages} onNavigate={navigate} initialPrompt={quickAiPrompt} />
          ) : route === "/graph" ? (
            <GraphExplorerScreen onNavigate={navigate} />
          ) : route === "/trash" ? (
            <TrashAndHistoryScreen onRefreshWorkspace={refreshWorkspace} />
          ) : route === "/settings" ? (
            <SettingsScreen onRefreshWorkspace={refreshWorkspace} />
          ) : route === "/ai/agents" ? (
            <RoadmapStubScreen kind="agents" onNavigate={navigate} />
          ) : route === "/templates" ? (
            <RoadmapStubScreen kind="templates" onNavigate={navigate} />
          ) : (
            /* S01 Home / Command Dashboard */
            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
              <div className="ln-card">
                <h1 style={{ marginTop: 0, fontSize: "24px" }}>Local Notion+ Workspace</h1>
                <p style={{ color: "var(--ink-secondary)" }}>
                  100% local folder-first workspace with SQLite FTS5, OpenJarvis, and Graphify.
                </p>

                {healthState.kind === "loading" && (
                  <span className="ln-badge ln-badge-loading" role="status">
                    Connecting to local engine...
                  </span>
                )}

                {healthState.kind === "error" && (
                  <div className="ln-badge ln-badge-error" role="alert">
                    Engine offline: {healthState.message}
                  </div>
                )}

                {healthState.kind === "ready" && (
                  <div>
                    <span className="ln-badge ln-badge-ok" role="status">
                      Vault Ready ({healthState.data.status})
                    </span>
                    <dl className="ln-meta" style={{ marginTop: "14px", marginBottom: 0 }}>
                      <div>Vault: {healthState.data.vault_path}</div>
                      <div>
                        SQLite {healthState.data.sqlite_version} (FTS5: {healthState.data.fts5 ? "enabled" : "disabled"})
                      </div>
                      <div>
                        OpenJarvis {healthState.data.openjarvis_version} | Graphify {healthState.data.graphify_version}
                      </div>
                      <div>Mode: {healthState.data.mock_ai ? "Mock AI" : "Local-First / BYOK"}</div>
                    </dl>
                  </div>
                )}
              </div>

              {/* Quick Capture Bar */}
              <div className="ln-card" style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                <button type="button" className="ln-btn ln-btn-primary" onClick={() => createNewPage(null)}>
                  + New Page
                </button>
                <button type="button" className="ln-btn" onClick={createNewDatabase}>
                  + New Smart Table
                </button>
                <button type="button" className="ln-btn ln-btn-warm" onClick={createNewMeeting}>
                  ● Start Meeting Studio
                </button>
                <input
                  className="ln-input"
                  style={{ flex: 1, minWidth: "200px" }}
                  placeholder="Quick ask OpenJarvis across your vault..."
                  value={quickAiPrompt}
                  onChange={(e) => setQuickAiPrompt(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && navigate("/ai")}
                />
                <button type="button" className="ln-btn" onClick={() => navigate("/ai")}>
                  Ask AI →
                </button>
              </div>

              {/* Recent Pages & Stats */}
              {workspace && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                  <div className="ln-card">
                    <h3 style={{ marginTop: 0 }}>Recent Pages ({workspace.stats.pages})</h3>
                    {workspace.sidebar.recent.length === 0 ? (
                      <p className="ln-meta">No pages yet. Create your first local Markdown note above.</p>
                    ) : (
                      workspace.sidebar.recent.map((p) => (
                        <div
                          key={p.id}
                          className="ln-nav-item"
                          onClick={() => navigate(`/page/${p.id}`)}
                        >
                          <span>{p.icon || "📄"} {p.title}</span>
                          <span className="ln-meta">{p.word_count}w</span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="ln-card">
                    <h3 style={{ marginTop: 0 }}>Smart Tables &amp; Meetings</h3>
                    {workspace.sidebar.databases.map((db) => (
                      <div key={db.id} className="ln-nav-item" onClick={() => navigate(`/db/${db.id}`)}>
                        <span>📊 {db.name}</span>
                        <span className="ln-meta">{db.row_count} rows</span>
                      </div>
                    ))}
                    {workspace.sidebar.meetings.map((m) => (
                      <div key={m.id} className="ln-nav-item" onClick={() => navigate(`/meetings/${m.id}`)}>
                        <span>🎙️ {m.title}</span>
                        <span className="ln-meta">{m.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      <CommandModal
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onNavigate={navigate}
        onQuickCreatePage={() => createNewPage(null)}
        onQuickCreateDb={createNewDatabase}
        onQuickCreateMeeting={createNewMeeting}
      />

      {toast && <div className="ln-toast">{toast}</div>}
    </div>
  );
}
