import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  FilePlus,
  FileText,
  History,
  Home,
  LayoutTemplate,
  Link2,
  ListTree,
  Lock,
  Mic,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Plus,
  Search,
  Settings,
  Star,
  Sun,
  Table2,
  Trash2,
  Unlock,
  X,
  Zap,
} from "lucide-react";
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
  SettingsScreen,
  TrashAndHistoryScreen,
} from "./components/AiWorkspace";
import AgentsStudio from "./components/AgentsStudio";
import BlockEditor, { runsToText } from "./components/BlockEditor";
import CommandModal from "./components/CommandModal";
import DatabaseView from "./components/DatabaseView";
import GraphExplorerV2 from "./components/GraphExplorerV2";
import MeetingStudio from "./components/MeetingStudio";
import MountedFileView from "./components/MountedFileView";
import MountSidebarTree from "./components/MountSidebarTree";
import QuickCaptureModal from "./components/QuickCaptureModal";
import TemplatesHub from "./components/TemplatesHub";

export type { HealthStatus };

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; data: HealthStatus }
  | { kind: "error"; message: string };

interface OpenTab {
  route: string;
  label: string;
}

function flattenPages(tree: PageSummary[]): PageSummary[] {
  const out: PageSummary[] = [];
  for (const node of tree || []) {
    out.push(node);
    if (node.children?.length) out.push(...flattenPages(node.children));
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
  onNavigate: (route: string, label?: string) => void;
  onCreateChild: (parentId: string) => void;
}) {
  const [expanded, setExpanded] = useState(true);
  const route = `/page/${node.id}`;
  const hasChildren = Boolean(node.children && node.children.length > 0);

  return (
    <div>
      <div
        className={`ob-tree-item ${activeRoute === route ? "active" : ""}`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        onClick={() => onNavigate(route, node.title)}
      >
        <span className="ob-tree-item-label">
          {hasChildren ? (
            <span
              onClick={(e) => {
                e.stopPropagation();
                setExpanded(!expanded);
              }}
              style={{ display: "inline-flex" }}
            >
              {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </span>
          ) : (
            <FileText size={13} color="var(--ink-muted)" />
          )}
          <span>{node.title}</span>
        </span>
        <button
          type="button"
          className="ob-icon-btn"
          title="New nested note"
          onClick={(e) => {
            e.stopPropagation();
            onCreateChild(node.id);
          }}
        >
          <Plus size={12} />
        </button>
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
  onActivePageLoaded,
}: {
  pageId: string;
  allPages: PageSummary[];
  onNavigate: (route: string, label?: string) => void;
  onWorkspaceChanged: () => void;
  onActivePageLoaded: (page: PageDetail | null) => void;
}) {
  const [page, setPage] = useState<PageDetail | null>(null);
  const [saving, setSaving] = useState(false);
  const [showProps, setShowProps] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const saveTimerRef = useRef<number | null>(null);

  const loadPage = useCallback(async () => {
    setError(null);
    try {
      const p = await apiJson<PageDetail>(`/api/pages/${pageId}`);
      setPage(p);
      onActivePageLoaded(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法載入筆記");
      onActivePageLoaded(null);
    }
  }, [pageId, onActivePageLoaded]);

  useEffect(() => {
    setHistoryOpen(false);
    loadPage();
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      onActivePageLoaded(null);
    };
  }, [loadPage, onActivePageLoaded]);

  const persistUpdate = useCallback(
    async (targetId: string, patch: Record<string, any>, silent = false) => {
      setSaving(true);
      try {
        const updated = await apiJson<PageDetail>(`/api/pages/${targetId}`, {
          method: "PUT",
          body: JSON.stringify(patch),
        });
        if (!silent) {
          setPage(updated);
        }
        onActivePageLoaded(updated);
        onWorkspaceChanged();
      } catch (err) {
        setError(err instanceof Error ? err.message : "儲存失敗");
      } finally {
        setSaving(false);
      }
    },
    [onActivePageLoaded, onWorkspaceChanged]
  );

  const scheduleBlockSave = (targetId: string, nextBlocks: BlockItem[]) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setSaving(true);
    saveTimerRef.current = window.setTimeout(() => {
      persistUpdate(targetId, { blocks: nextBlocks, create_snapshot: false }, true);
    }, 550);
  };

  if (error && !page) return <div className="ln-badge ln-badge-error" role="alert">{error}</div>;
  if (!page) return <div className="ln-meta">Loading note...</div>;

  const fontFamily =
    page.font === "serif"
      ? "var(--font-serif)"
      : page.font === "mono"
      ? "var(--font-mono)"
      : "var(--font-sans)";

  return (
    <div style={{ fontFamily, fontSize: page.small_text ? "13.5px" : "15px" }}>
      {/* Subtle top action row (MUJI minimal header) */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
        <span className="ln-meta">
          {page.file_path} {saving ? "· 自動儲存中..." : "· 已同步"}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
          <button
            type="button"
            className="ob-icon-btn"
            title="頁面屬性（字體 / 寬版）"
            onClick={() => setShowProps((v) => !v)}
          >
            <ChevronDown size={15} />
          </button>
          <button
            type="button"
            className="ob-icon-btn"
            title="加入 / 取消星號收藏"
            onClick={() => persistUpdate(page.id, { is_favorite: !page.is_favorite, create_snapshot: false })}
          >
            <Star size={14} fill={page.is_favorite ? "var(--warning)" : "none"} color={page.is_favorite ? "var(--warning)" : "currentColor"} />
          </button>
          <button
            type="button"
            className="ob-icon-btn"
            title={page.locked ? "解除鎖定" : "鎖定頁面防止誤改"}
            onClick={() => persistUpdate(page.id, { locked: !page.locked, create_snapshot: false })}
          >
            {page.locked ? <Lock size={14} color="var(--warning)" /> : <Unlock size={14} />}
          </button>
          <button
            type="button"
            className="ob-icon-btn"
            title="歷史版本快照"
            onClick={async () => {
              setHistoryOpen(true);
              const sn = await apiJson<{ items: any[] }>(`/api/snapshots?target_id=${encodeURIComponent(pageId)}`);
              setSnapshots(sn.items || []);
            }}
          >
            <History size={14} />
          </button>
          <button
            type="button"
            className="ob-icon-btn"
            title="移至垃圾桶"
            onClick={async () => {
              await apiJson(`/api/pages/${page.id}`, { method: "DELETE" });
              onWorkspaceChanged();
              onNavigate("/", "首頁");
            }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* Frameless Notion/Obsidian title */}
      <input
        className="ob-title-input"
        value={page.title}
        disabled={page.locked}
        placeholder="無標題筆記"
        onChange={(e) => setPage({ ...page, title: e.target.value })}
        onBlur={() => persistUpdate(page.id, { title: page.title })}
      />

      {/* Collapsible Properties Bar */}
      {showProps && (
        <div className="ob-properties">
          <span>字體：</span>
          <select
            className="ln-select"
            style={{ fontSize: "12px", padding: "2px 6px" }}
            value={page.font}
            disabled={page.locked}
            onChange={(e) => persistUpdate(page.id, { font: e.target.value, create_snapshot: false })}
          >
            <option value="sans">無襯線黑體 (Sans)</option>
            <option value="serif">明體襯線 (Serif)</option>
            <option value="mono">等寬字體 (Mono)</option>
          </select>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
            <input
              type="checkbox"
              checked={page.full_width}
              disabled={page.locked}
              onChange={(e) => persistUpdate(page.id, { full_width: e.target.checked, create_snapshot: false })}
            />
            滿版寬度
          </label>
          {page.tags?.length > 0 && (
            <div style={{ display: "flex", gap: "4px" }}>
              {page.tags.map((t) => (
                <span key={t} className="ln-badge ln-badge-info">#{t}</span>
              ))}
            </div>
          )}
        </div>
      )}

      {page.locked && (
        <div className="ln-badge ln-badge-warn" style={{ marginBottom: "14px" }}>
          此筆記已鎖定。點擊右上角鎖頭圖示即可解除鎖定。
        </div>
      )}

      <BlockEditor
        pageId={page.id}
        blocks={page.blocks}
        readOnly={page.locked}
        allPages={allPages}
        onNavigate={onNavigate}
        onChange={(nextBlocks: BlockItem[]) => {
          setPage((prev) => (prev ? { ...prev, blocks: nextBlocks } : prev));
          scheduleBlockSave(page.id, nextBlocks);
        }}
      />

      {historyOpen && (
        <aside className="ln-drawer" aria-label="Page Snapshot History">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <strong>Snapshots</strong>
            <button type="button" className="ob-icon-btn" onClick={() => setHistoryOpen(false)}><X size={15} /></button>
          </div>
          {snapshots.length === 0 ? (
            <p className="ln-meta">No snapshots saved yet.</p>
          ) : (
            snapshots.map((sn) => (
              <div key={sn.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                <div className="ln-meta">{sn.created_at} · {sn.actor}</div>
                <button
                  type="button"
                  className="ln-btn ln-btn-primary ln-btn-sm"
                  style={{ marginTop: "6px" }}
                  onClick={async () => {
                    await apiJson(`/api/snapshots/${sn.id}/restore`, { method: "POST" });
                    setHistoryOpen(false);
                    await loadPage();
                    onWorkspaceChanged();
                  }}
                >
                  Restore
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
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    try {
      const saved = window.localStorage.getItem("local-notion-theme");
      return saved === "dark" ? "dark" : "light";
    } catch {
      return "light";
    }
  });
  const [route, setRoute] = useState<string>(() => (window.location.pathname || "/") + (window.location.search || ""));
  const [tabs, setTabs] = useState<OpenTab[]>([{ route: window.location.pathname || "/", label: "Home" }]);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(false);
  const [rightTab, setRightTab] = useState<"outline" | "backlinks" | "ai">("ai");
  const [activePage, setActivePage] = useState<PageDetail | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [leftWidth, setLeftWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem("ln-left-w") || 256);
    return Number.isFinite(saved) && saved >= 190 && saved <= 420 ? saved : 256;
  });
  const [rightWidth, setRightWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem("ln-right-w") || 380);
    return Number.isFinite(saved) && saved >= 280 && saved <= 540 ? saved : 380;
  });

  const startSidebarResize = (side: "left" | "right", startX: number) => {
    const initW = side === "left" ? leftWidth : rightWidth;
    const onMove = (ev: MouseEvent) => {
      const delta = side === "left" ? ev.clientX - startX : startX - ev.clientX;
      const clamped = Math.max(side === "left" ? 190 : 280, Math.min(side === "left" ? 420 : 540, initW + delta));
      if (side === "left") {
        setLeftWidth(clamped);
        localStorage.setItem("ln-left-w", String(clamped));
      } else {
        setRightWidth(clamped);
        localStorage.setItem("ln-right-w", String(clamped));
      }
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };
  const [quickAiPrompt, setQuickAiPrompt] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [pinnedJarvisFile, setPinnedJarvisFile] = useState<{ mountId: string; relPath: string; name: string; seq: number } | null>(null);

  const handleAddFileToJarvis = (mountId: string, relPath: string, name: string) => {
    setPinnedJarvisFile((prev) => ({ mountId, relPath, name, seq: (prev?.seq || 0) + 1 }));
    if (route !== "/ai") {
      setRightTab("ai");
      setRightOpen(true);
    }
    setToast(`已加入 Jarvis 比對：${name}`);
    setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      window.localStorage.setItem("local-notion-theme", theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const navigate = useCallback((nextRoute: string, label?: string) => {
    setRoute(nextRoute);
    if (window.location.pathname !== nextRoute) {
      window.history.pushState({}, "", nextRoute);
    }
    setTabs((prev) => {
      if (prev.some((t) => t.route === nextRoute)) {
        return label ? prev.map((t) => (t.route === nextRoute ? { ...t, label } : t)) : prev;
      }
      const inferred =
        label ||
        (nextRoute === "/"
          ? "首頁"
          : nextRoute === "/ai"
          ? "AI 助手"
          : nextRoute === "/ai/agents"
          ? "AI 代理人"
          : nextRoute === "/graph"
          ? "關聯圖譜"
          : nextRoute === "/templates"
          ? "範本與匯出"
          : nextRoute === "/trash"
          ? "垃圾桶"
          : nextRoute === "/settings"
          ? "設定"
          : nextRoute.split("/").pop() || "頁籤");
      return [...prev, { route: nextRoute, label: inferred }];
    });
  }, []);

  const closeTab = (targetRoute: string) => {
    setTabs((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((t) => t.route !== targetRoute);
      if (route === targetRoute) {
        const fallback = next[next.length - 1];
        setRoute(fallback.route);
        window.history.pushState({}, "", fallback.route);
      }
      return next;
    });
  };

  const refreshWorkspace = useCallback(async () => {
    try {
      const ws = await apiJson<WorkspaceSummary>("/api/workspace");
      setWorkspace(ws);
    } catch {
      // safe in unit tests
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/health")
      .then(async (res) => {
        if (!res || !res.ok) throw new Error(`HTTP ${res?.status ?? 500}`);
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
          setHealthState({
            kind: "error",
            message: err instanceof Error ? err.message : "Failed to connect",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [refreshWorkspace]);

  useEffect(() => {
    const main = document.querySelector(".ob-canvas-scroll");
    if (main) main.scrollTop = 0;
  }, [route]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      } else if (e.altKey && e.key.toLowerCase() === "q") {
        e.preventDefault();
        setQuickCaptureOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        setLeftOpen((v) => !v);
      } else if (e.key === "Escape" && (cmdOpen || quickCaptureOpen)) {
        setCmdOpen(false);
        setQuickCaptureOpen(false);
      }
    };
    const onPopState = () => setRoute((window.location.pathname || "/") + (window.location.search || ""));
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
    };
  }, [cmdOpen, quickCaptureOpen]);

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
      // ignore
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
      body: JSON.stringify({ title: "Untitled", parent_id: parentId }),
    });
    await refreshWorkspace();
    navigate(`/page/${created.id}`, created.title);
  };

  const createNewDatabase = async () => {
    const created = await apiJson<{ id: string; name?: string }>("/api/databases", {
      method: "POST",
      body: JSON.stringify({ name: "Smart Table" }),
    });
    await refreshWorkspace();
    navigate(`/db/${created.id}`, created.name || "Smart Table");
  };

  const createNewMeeting = async () => {
    const created = await apiJson<{ id: string; title?: string }>("/api/meetings", {
      method: "POST",
      body: JSON.stringify({ title: "Meeting Sync" }),
    });
    await refreshWorkspace();
    navigate(`/meetings/${created.id}`, created.title || "Meeting Sync");
  };

  const allPages = flattenPages(workspace?.sidebar.pages_tree || []);
  const outlineHeadings = (activePage?.blocks || []).filter((b) =>
    b.type.includes("heading")
  );
  const isEdgeToEdge = route.startsWith("/mount/") || route === "/ai";
  const isFullBleed = route.startsWith("/db/") || route === "/graph" || isEdgeToEdge;
  const activeMountedFile = (() => {
    if (!route.startsWith("/mount/")) return null;
    const qIdx = route.indexOf("?");
    const mountId = qIdx >= 0 ? route.slice("/mount/".length, qIdx) : route.slice("/mount/".length);
    const params = new URLSearchParams(qIdx >= 0 ? route.slice(qIdx + 1) : "");
    const relPath = params.get("path") || "";
    if (!mountId || !relPath) return null;
    const name = relPath.split("/").pop() || relPath;
    return { mountId, relPath, name };
  })();

  useEffect(() => {
    if (route.startsWith("/mount/")) {
      setRightTab("ai");
    }
  }, [route]);

  const openJarvisCompanion = () => {
    setRightTab("ai");
    setRightOpen(true);
  };

  return (
    <div className="ob-app">
      <div className="ob-workspace">
        {/* 1. Unified Left Sidebar (Jarvis + Local Files First) */}
        {leftOpen && (
          <>
          <aside className="ob-sidebar" style={{ width: `${leftWidth}px`, minWidth: `${leftWidth}px` }} aria-label="Workspace Navigation">
            <div className="ob-sidebar-header">
              <button type="button" className="ob-brand" onClick={() => navigate("/", "首頁")}>
                <span className="ob-brand-mark">LN</span>
                <span>{workspace?.workspace_name || "Local Notion+"}</span>
              </button>
              <div style={{ display: "flex", alignItems: "center", gap: "2px" }}>
                <button
                  type="button"
                  className="ob-icon-btn"
                  title="全域快速擷取 (Alt+Q)"
                  onClick={() => setQuickCaptureOpen(true)}
                >
                  <Zap size={15} />
                </button>
                <button
                  type="button"
                  className="ob-icon-btn"
                  title={`切換${theme === "dark" ? "淺色" : "深色"}主題`}
                  onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
                >
                  {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
                </button>
              </div>
            </div>

            <button type="button" className="ob-search-trigger" onClick={() => setCmdOpen(true)}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: "7px" }}>
                <Search size={13} /> 搜尋檔案與筆記...
              </span>
              <span className="ob-kbd">Ctrl K</span>
            </button>

            <nav className="ob-primary-nav" aria-label="Primary Navigation">
              <button
                type="button"
                className={`ob-nav-pill ${route === "/ai" ? "active" : ""}`}
                onClick={() => navigate("/ai", "Jarvis 工作台")}
              >
                <span className="ob-nav-pill-left">
                  <Bot size={15} />
                  <span>Jarvis 工作台</span>
                </span>
              </button>
              <button
                type="button"
                className={`ob-nav-pill ${route === "/" ? "active" : ""}`}
                onClick={() => navigate("/", "首頁")}
              >
                <span className="ob-nav-pill-left">
                  <Home size={15} />
                  <span>總覽首頁</span>
                </span>
              </button>
              <button
                type="button"
                className={`ob-nav-pill ${route === "/graph" ? "active" : ""}`}
                onClick={() => navigate("/graph", "知識圖譜")}
              >
                <span className="ob-nav-pill-left">
                  <Network size={15} />
                  <span>知識圖譜</span>
                </span>
              </button>
            </nav>

            <div className="ob-sidebar-body">
              {/* First-Class Local Mounted Folders (PDF / Office) */}
              <MountSidebarTree
                mounts={workspace?.sidebar.mounts || []}
                activeRoute={route}
                onOpenFile={(mid, rel, name) =>
                  navigate(`/mount/${mid}?path=${encodeURIComponent(rel)}`, name)
                }
                onAddToJarvis={handleAddFileToJarvis}
                onRefreshWorkspace={refreshWorkspace}
              />

              {workspace && workspace.sidebar.favorites.length > 0 && (
                <div>
                  <div className="ob-tree-section-head"><span>星號收藏</span></div>
                  {workspace.sidebar.favorites.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`ob-tree-item ${route === `/page/${p.id}` ? "active" : ""}`}
                      onClick={() => navigate(`/page/${p.id}`, p.title)}
                    >
                      <span className="ob-tree-item-label">
                        <Star size={13} color="var(--warning)" />
                        <span>{p.title}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div>
                <div className="ob-tree-section-head">
                  <span>筆記頁面</span>
                  <button type="button" className="ob-icon-btn" title="新增筆記" onClick={() => createNewPage(null)}><Plus size={13} /></button>
                </div>
                {(workspace?.sidebar.pages_tree || []).map((node) => (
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
                <div className="ob-tree-section-head">
                  <span>智慧表格</span>
                  <button type="button" className="ob-icon-btn" title="新增智慧表格" onClick={createNewDatabase}><Plus size={13} /></button>
                </div>
                {(workspace?.sidebar.databases || []).map((db) => (
                  <button
                    key={db.id}
                    type="button"
                    className={`ob-tree-item ${route === `/db/${db.id}` ? "active" : ""}`}
                    onClick={() => navigate(`/db/${db.id}`, db.name)}
                  >
                    <span className="ob-tree-item-label">
                      <Table2 size={13} color="var(--accent)" />
                      <span>{db.name}</span>
                    </span>
                    <span className="ln-meta">{db.row_count}</span>
                  </button>
                ))}
              </div>

              <div>
                <div className="ob-tree-section-head">
                  <span>會議紀錄</span>
                  <button type="button" className="ob-icon-btn" title="新增會議錄音" onClick={createNewMeeting}><Plus size={13} /></button>
                </div>
                {(workspace?.sidebar.meetings || []).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`ob-tree-item ${route === `/meetings/${m.id}` ? "active" : ""}`}
                    onClick={() => navigate(`/meetings/${m.id}`, m.title)}
                  >
                    <span className="ob-tree-item-label">
                      <Mic size={13} color="var(--accent-warm)" />
                      <span>{m.title}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="ob-sidebar-footer">
              <div style={{ display: "flex", alignItems: "center", gap: "2px" }}>
                <button
                  type="button"
                  className={`ob-icon-btn ${route === "/templates" ? "active" : ""}`}
                  title="範本庫與匯入匯出"
                  onClick={() => navigate("/templates", "範本與匯出")}
                >
                  <LayoutTemplate size={15} />
                </button>
                <button
                  type="button"
                  className={`ob-icon-btn ${route === "/trash" ? "active" : ""}`}
                  title="垃圾桶與版本歷史"
                  onClick={() => navigate("/trash", "垃圾桶")}
                >
                  <Trash2 size={15} />
                </button>
                <button
                  type="button"
                  className={`ob-icon-btn ${route === "/settings" ? "active" : ""}`}
                  title="設定"
                  onClick={() => navigate("/settings", "設定")}
                >
                  <Settings size={15} />
                </button>
              </div>
              {workspace && (
                <span className="ln-meta" style={{ fontSize: "11px", paddingRight: "4px" }}>
                  Jarvis {workspace.autonomy_level}
                </span>
              )}
            </div>
          </aside>
          <div
            role="separator"
            aria-orientation="vertical"
            title="拖曳調整左側欄寬度"
            onMouseDown={(e) => {
              e.preventDefault();
              startSidebarResize("left", e.clientX);
            }}
            style={{ width: "4px", cursor: "col-resize", background: "transparent", flexShrink: 0 }}
          />
          </>
        )}

        {/* 2. Center Stage: Clean Top Bar + Airy Canvas */}
        <div className="ob-center">
          <div className="ob-tabbar">
            <button type="button" className="ob-icon-btn" title="收合/展開左側欄 (Ctrl+\)" onClick={() => setLeftOpen((v) => !v)}>
              <PanelLeft size={15} />
            </button>
            <div style={{ display: "flex", alignItems: "center", gap: "4px", overflowX: "auto", flex: 1, minWidth: 0, scrollbarWidth: "none" }}>
              {tabs.map((t) => (
                <div
                  key={t.route}
                  className={`ob-tab ${route === t.route ? "active" : ""}`}
                  onClick={() => navigate(t.route)}
                >
                  <span className="ob-tab-title">{t.label}</span>
                  {tabs.length > 1 && (
                    <span
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(t.route);
                      }}
                      style={{ display: "inline-flex", opacity: 0.6 }}
                    >
                      <X size={12} />
                    </span>
                  )}
                </div>
              ))}
              <button type="button" className="ob-icon-btn" title="新增筆記頁籤" onClick={() => createNewPage(null)}>
                <Plus size={14} />
              </button>
            </div>
            {route !== "/ai" && (
              <button
                type="button"
                className={`ob-jarvis-toggle ${rightOpen && rightTab === "ai" ? "active" : ""}`}
                onClick={() => {
                  if (rightOpen && rightTab === "ai") {
                    setRightOpen(false);
                  } else {
                    setRightTab("ai");
                    setRightOpen(true);
                  }
                }}
                title="開啟或收合右側 Jarvis 伴讀"
              >
                <Bot size={13} />
                <span>Jarvis 伴讀</span>
              </button>
            )}
            <button type="button" className="ob-icon-btn" title="收合/展開右側面板" onClick={() => setRightOpen((v) => !v)}>
              <PanelRight size={15} />
            </button>
          </div>

          <main className={`ob-canvas-scroll ${isFullBleed ? "full-bleed" : ""} ${isEdgeToEdge ? "edge-to-edge" : ""}`}>
            <div className={`ob-reading-col ${isFullBleed || activePage?.full_width ? "full-width" : ""} ${isEdgeToEdge ? "edge-to-edge" : ""}`}>
              {route.startsWith("/page/") ? (
                <PageEditorScreen
                  pageId={route.slice("/page/".length)}
                  allPages={allPages}
                  onNavigate={navigate}
                  onWorkspaceChanged={refreshWorkspace}
                  onActivePageLoaded={setActivePage}
                />
              ) : route.startsWith("/db/") ? (
                <DatabaseView dbId={route.slice("/db/".length)} />
              ) : route.startsWith("/meetings/") ? (
                <MeetingStudio
                  meetingId={route.slice("/meetings/".length)}
                  databases={workspace?.sidebar.databases || []}
                  onNavigate={navigate}
                />
              ) : route.startsWith("/mount/") ? (
                (() => {
                  const qIdx = route.indexOf("?");
                  const mountId = qIdx >= 0 ? route.slice("/mount/".length, qIdx) : route.slice("/mount/".length);
                  const params = new URLSearchParams(qIdx >= 0 ? route.slice(qIdx + 1) : "");
                  const relPath = params.get("path") || "";
                  return (
                    <MountedFileView
                      mountId={mountId}
                      relPath={relPath}
                      onNavigate={navigate}
                      onOpenJarvis={openJarvisCompanion}
                    />
                  );
                })()
              ) : route === "/ai" ? (
                <div style={{ flex: 1, minHeight: 0, display: "flex", padding: "20px 32px 24px", overflow: "hidden" }}>
                  <AiChatScreen
                    pages={allPages}
                    onNavigate={navigate}
                    onRefreshWorkspace={refreshWorkspace}
                    initialPrompt={quickAiPrompt}
                    pinnedMountedFile={pinnedJarvisFile}
                  />
                </div>
              ) : route === "/graph" ? (
                <GraphExplorerV2 onNavigate={navigate} />
              ) : route === "/trash" ? (
                <TrashAndHistoryScreen onRefreshWorkspace={refreshWorkspace} />
              ) : route === "/settings" ? (
                <SettingsScreen onRefreshWorkspace={refreshWorkspace} />
              ) : route === "/ai/agents" ? (
                <AgentsStudio
                  mounts={workspace?.sidebar.mounts || []}
                  onNavigate={navigate}
                />
              ) : route === "/templates" ? (
                <TemplatesHub
                  pages={allPages}
                  databases={workspace?.sidebar.databases || []}
                  onNavigate={navigate}
                  onRefreshWorkspace={refreshWorkspace}
                />
              ) : (
                /* S01 Calm Jarvis + Local Files Home */
                <div style={{ display: "flex", flexDirection: "column", gap: "26px" }}>
                  <div className="ln-home-hero">
                    <h1 style={{ margin: 0, fontSize: "30px", fontWeight: 700, letterSpacing: "-0.03em", lineHeight: 1.2 }}>
                      Local Notion+ Workspace
                    </h1>
                    <p style={{ margin: 0, color: "var(--ink-secondary)", fontSize: "15px" }}>
                      以本機文件閱讀與 OpenJarvis 協作為核心的工作台——零跑版檢視簡報與報表，對話整理後一鍵落地成筆記與資料庫。
                    </p>
                  </div>

                  {/* Floating Jarvis Quick-Ask Bar */}
                  <div className="jv-composer" style={{ padding: "12px 14px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <Bot size={18} color="var(--accent)" style={{ flexShrink: 0 }} />
                      <input
                        className="jv-composer-input"
                        placeholder="直接問 Jarvis（跨本機 Office 檔案、筆記、資料庫與會議紀錄）..."
                        value={quickAiPrompt}
                        onChange={(e) => setQuickAiPrompt(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && navigate("/ai", "Jarvis 工作台")}
                      />
                      <button
                        type="button"
                        className="ln-btn ln-btn-primary ln-btn-sm"
                        style={{ borderRadius: "999px", padding: "6px 14px" }}
                        onClick={() => navigate("/ai", "Jarvis 工作台")}
                      >
                        進入工作台
                      </button>
                    </div>
                  </div>

                  {/* Quick Workflow Cards */}
                  <div className="ln-home-grid">
                    <button type="button" className="ln-home-card" onClick={() => navigate("/ai", "Jarvis 工作台")}>
                      <div className="jv-starter-card-head">
                        <Bot size={16} color="var(--accent)" />
                        <span>Jarvis 多檔比對</span>
                      </div>
                      <div className="jv-starter-card-desc">
                        同時勾選多份簡報、Excel 與會議紀錄交叉比對，回答一鍵存成筆記或推入資料庫。
                      </div>
                    </button>
                    <button type="button" className="ln-home-card" onClick={() => createNewPage(null)}>
                      <div className="jv-starter-card-head">
                        <FilePlus size={16} color="var(--accent)" />
                        <span>新增筆記頁面</span>
                      </div>
                      <div className="jv-starter-card-desc">
                        撰寫結構化 Markdown 筆記，支援雙向連結、表格與即時大綱。
                      </div>
                    </button>
                    <button type="button" className="ln-home-card" onClick={createNewDatabase}>
                      <div className="jv-starter-card-head">
                        <Table2 size={16} color="var(--accent)" />
                        <span>新增智慧表格</span>
                      </div>
                      <div className="jv-starter-card-desc">
                        建立表格、看板、甘特圖與公式統計，承接 Jarvis 萃取出的追蹤待辦。
                      </div>
                    </button>
                  </div>

                  {workspace && (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "24px", borderTop: "1px solid var(--border-subtle)", paddingTop: "20px" }}>
                      <div>
                        <div className="ob-tree-section-head" style={{ paddingLeft: 0, marginBottom: "6px" }}>近期筆記</div>
                        {workspace.sidebar.recent.length === 0 ? (
                          <div className="ln-meta">尚無筆記，點擊上方「新增筆記頁面」開始。</div>
                        ) : (
                          workspace.sidebar.recent.map((p) => (
                            <button key={p.id} type="button" className="ob-tree-item" onClick={() => navigate(`/page/${p.id}`, p.title)}>
                              <span className="ob-tree-item-label"><FileText size={13} /> {p.title}</span>
                              <span className="ln-meta">{p.word_count} 字</span>
                            </button>
                          ))
                        )}
                      </div>
                      <div>
                        <div className="ob-tree-section-head" style={{ paddingLeft: 0, marginBottom: "6px" }}>智慧表格與會議紀錄</div>
                        {workspace.sidebar.databases.map((db) => (
                          <button key={db.id} type="button" className="ob-tree-item" onClick={() => navigate(`/db/${db.id}`, db.name)}>
                            <span className="ob-tree-item-label"><Table2 size={13} color="var(--accent)" /> {db.name}</span>
                            <span className="ln-meta">{db.row_count} 筆</span>
                          </button>
                        ))}
                        {workspace.sidebar.meetings.map((m) => (
                          <button key={m.id} type="button" className="ob-tree-item" onClick={() => navigate(`/meetings/${m.id}`, m.title)}>
                            <span className="ob-tree-item-label"><Mic size={13} color="var(--accent-warm)" /> {m.title}</span>
                            <span className="ln-meta">{m.status === "done" ? "已轉錄" : "待處理"}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Subtle Engine Health Strip */}
                  <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "14px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
                    {healthState.kind === "loading" && (
                      <span className="ln-badge ln-badge-loading" role="status">Connecting to local engine...</span>
                    )}
                    {healthState.kind === "error" && (
                      <div className="ln-badge ln-badge-error" role="alert">Engine offline: {healthState.message}</div>
                    )}
                    {healthState.kind === "ready" && (
                      <>
                        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                          <span className="ln-badge ln-badge-ok" role="status">Vault Ready ({healthState.data.status})</span>
                          <span className="ln-meta" style={{ fontSize: "12px" }}>
                            OpenJarvis {healthState.data.openjarvis_version} | Graphify {healthState.data.graphify_version}
                          </span>
                        </div>
                        <span className="ln-meta" style={{ fontSize: "11.5px", fontFamily: "var(--font-mono)" }}>
                          {healthState.data.vault_path}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </main>
        </div>

        {/* 3. Right Jarvis Companion Panel */}
        {rightOpen && route !== "/ai" && (
          <>
          <div
            role="separator"
            aria-orientation="vertical"
            title="拖曳調整右側欄寬度"
            onMouseDown={(e) => {
              e.preventDefault();
              startSidebarResize("right", e.clientX);
            }}
            style={{ width: "4px", cursor: "col-resize", background: "transparent", flexShrink: 0 }}
          />
          <aside className="ob-right-panel" style={{ width: `${rightWidth}px`, minWidth: `${rightWidth}px` }} aria-label="Inspector Panel">
            <div className="ob-right-tabs">
              {route.startsWith("/page/") ? (
                <div className="ob-right-seg">
                  <button
                    type="button"
                    className={`ob-right-tab ${rightTab === "ai" ? "active" : ""}`}
                    onClick={() => setRightTab("ai")}
                  >
                    <Bot size={13} /> Jarvis
                  </button>
                  <button
                    type="button"
                    className={`ob-right-tab ${rightTab === "outline" ? "active" : ""}`}
                    onClick={() => setRightTab("outline")}
                  >
                    <ListTree size={13} /> 大綱
                  </button>
                  <button
                    type="button"
                    className={`ob-right-tab ${rightTab === "backlinks" ? "active" : ""}`}
                    onClick={() => setRightTab("backlinks")}
                  >
                    <Link2 size={13} /> 連結
                  </button>
                </div>
              ) : (
                <div style={{ display: "inline-flex", alignItems: "center", gap: "7px", fontSize: "13px", fontWeight: 600, color: "var(--ink-primary)" }}>
                  <Bot size={15} color="var(--accent)" />
                  <span>Jarvis 伴讀助手</span>
                </div>
              )}
              <button type="button" className="ob-icon-btn" title="關閉右側欄" onClick={() => setRightOpen(false)}>
                <X size={14} />
              </button>
            </div>

            <div className="ob-right-body">
              {route.startsWith("/page/") && rightTab === "outline" ? (
                <div style={{ overflowY: "auto", flex: 1 }}>
                  {outlineHeadings.length === 0 ? (
                    <div className="ln-meta">在筆記中使用 # / ## / ### 建立標題後，這裡會即時顯示目錄大綱。</div>
                  ) : (
                    outlineHeadings.map((h) => (
                      <button
                        key={h.id}
                        type="button"
                        className="ob-tree-item"
                        style={{
                          paddingLeft: h.type.endsWith("3") ? "24px" : h.type.endsWith("2") ? "14px" : "6px",
                        }}
                        onClick={() => {
                          const text = runsToText(h.content);
                          const headings = Array.from(document.querySelectorAll(".ProseMirror h1, .ProseMirror h2, .ProseMirror h3"));
                          const target = headings.find((el) => el.textContent?.trim() === text.trim());
                          target?.scrollIntoView({ behavior: "smooth", block: "center" });
                        }}
                      >
                        <span className="ob-tree-item-label">{runsToText(h.content) || "未命名標題"}</span>
                      </button>
                    ))
                  )}
                </div>
              ) : route.startsWith("/page/") && rightTab === "backlinks" ? (
                <div style={{ overflowY: "auto", flex: 1 }}>
                  {!activePage || activePage.backlinks.length === 0 ? (
                    <div className="ln-meta">目前還沒有其他筆記連到這裡。在筆記輸入 [[筆記名稱]] 即可建立雙向連結。</div>
                  ) : (
                    activePage.backlinks.map((b) => (
                      <button
                        key={b.page_id}
                        type="button"
                        className="ob-tree-item"
                        onClick={() => navigate(`/page/${b.page_id}`, b.title)}
                      >
                        <span className="ob-tree-item-label"><Link2 size={13} color="var(--accent)" /> {b.title}</span>
                      </button>
                    ))
                  )}
                </div>
              ) : (
                <AiChatScreen
                  pages={allPages}
                  onNavigate={navigate}
                  onRefreshWorkspace={refreshWorkspace}
                  compact
                  activePageId={activePage?.id || ""}
                  activeMountedFile={activeMountedFile}
                  pinnedMountedFile={pinnedJarvisFile}
                />
              )}
            </div>
          </aside>
          </>
        )}
      </div>

      <CommandModal
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        onNavigate={navigate}
        onQuickCreatePage={() => createNewPage(null)}
        onQuickCreateDb={createNewDatabase}
        onQuickCreateMeeting={createNewMeeting}
      />

      <QuickCaptureModal
        open={quickCaptureOpen}
        databases={workspace?.sidebar.databases || []}
        onClose={() => setQuickCaptureOpen(false)}
        onNavigate={navigate}
        onRefreshWorkspace={refreshWorkspace}
      />

      {toast && <div className="ln-toast">{toast}</div>}
    </div>
  );
}
