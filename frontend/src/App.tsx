import { useEffect, useState } from "react";

export interface HealthStatus {
  status: string;
  vault_path: string;
  fts5: boolean;
  sqlite_version: string;
  openjarvis_version: string;
  graphify_version: string;
  mock_ai: boolean;
}

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; data: HealthStatus }
  | { kind: "error"; message: string };

export default function App() {
  const [state, setState] = useState<LoadState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    fetch("/api/health")
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (await res.json()) as HealthStatus;
      })
      .then((data) => {
        if (!cancelled) {
          setState({ kind: "ready", data });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : "Failed to load health status";
          setState({ kind: "error", message });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="ln-shell">
      <aside className="ln-sidebar" aria-label="Workspace Navigation">
        <div className="ln-brand">
          <span className="ln-brand-mark">LN+</span>
          <span>Local Notion+</span>
        </div>
        <ul className="ln-nav-list">
          <li className="ln-nav-item active">Home</li>
          <li className="ln-nav-item">AI Assistant</li>
          <li className="ln-nav-item">Knowledge Graph</li>
          <li className="ln-nav-item">Trash &amp; History</li>
          <li className="ln-nav-item">Settings</li>
        </ul>
      </aside>

      <main className="ln-main">
        <div className="ln-card">
          <h1 style={{ marginTop: 0, fontSize: "24px" }}>Local Notion+ Workspace</h1>
          <p style={{ color: "var(--ink-secondary)" }}>
            100% local folder-first workspace with SQLite FTS5, OpenJarvis, and Graphify.
          </p>

          {state.kind === "loading" && (
            <span className="ln-badge ln-badge-loading" role="status">
              Connecting to local engine...
            </span>
          )}

          {state.kind === "error" && (
            <div className="ln-badge ln-badge-error" role="alert">
              Engine offline: {state.message}
            </div>
          )}

          {state.kind === "ready" && (
            <div>
              <span className="ln-badge ln-badge-ok" role="status">
                Vault Ready ({state.data.status})
              </span>
              <dl className="ln-meta" style={{ marginTop: "16px" }}>
                <div>Vault: {state.data.vault_path}</div>
                <div>
                  SQLite {state.data.sqlite_version} (FTS5: {state.data.fts5 ? "enabled" : "disabled"})
                </div>
                <div>
                  OpenJarvis {state.data.openjarvis_version} | Graphify {state.data.graphify_version}
                </div>
                <div>Mode: {state.data.mock_ai ? "Mock AI" : "Local-First / BYOK"}</div>
              </dl>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
