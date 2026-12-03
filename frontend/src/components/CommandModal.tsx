import { useEffect, useState } from "react";
import { apiJson } from "../api";

interface SearchHit {
  doc_id: string;
  doc_type: string;
  title: string;
  snippet: string;
  source_path: string;
  score: number;
  graph_hops?: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onNavigate: (route: string) => void;
  onQuickCreatePage: () => void;
  onQuickCreateDb: () => void;
  onQuickCreateMeeting: () => void;
}

const DOC_TYPES = [
  { id: "all", label: "All" },
  { id: "page", label: "Pages" },
  { id: "db_row", label: "Tables" },
  { id: "meeting", label: "Meetings" },
  { id: "mounted_file", label: "Mounted Docs" },
];

export default function CommandModal({
  open,
  onClose,
  onNavigate,
  onQuickCreatePage,
  onQuickCreateDb,
  onQuickCreateMeeting,
}: Props) {
  const [query, setQuery] = useState("");
  const [docType, setDocType] = useState("all");
  const [useGraph, setUseGraph] = useState(true);
  const [results, setResults] = useState<SearchHit[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSelectedIdx(0);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({
      q: trimmed,
      type: docType,
      use_graph: String(useGraph),
      limit: "20",
    });
    apiJson<{ results: SearchHit[] }>(`/api/search?${params.toString()}`)
      .then((data) => {
        if (!cancelled) {
          setResults(data.results || []);
          setSelectedIdx(0);
        }
      })
      .catch(() => {
        if (!cancelled) setResults([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, query, docType, useGraph]);

  if (!open) return null;

  const openHit = (hit: SearchHit) => {
    onClose();
    if (hit.doc_type === "page") {
      onNavigate(`/page/${hit.doc_id}`);
    } else if (hit.doc_type === "meeting") {
      onNavigate(`/meetings/${hit.doc_id}`);
    } else if (hit.doc_type === "db_row") {
      const m = hit.source_path.match(/^databases\/([^/]+)\//);
      onNavigate(m ? `/db/${m[1]}` : "/");
    } else {
      onNavigate("/settings");
    }
  };

  return (
    <div className="ln-modal-backdrop" onClick={onClose} role="dialog" aria-label="Quick Switcher">
      <div className="ln-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--border-hairline)" }}>
          <input
            autoFocus
            className="ln-input"
            style={{ width: "100%", fontSize: "15px" }}
            placeholder="Search pages, tables, meeting transcripts, mounted files..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelectedIdx((i) => Math.min(i + 1, Math.max(0, results.length - 1)));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && results[selectedIdx]) {
                e.preventDefault();
                openHit(results[selectedIdx]);
              }
            }}
          />
          <div style={{ display: "flex", gap: "6px", marginTop: "10px", flexWrap: "wrap", alignItems: "center" }}>
            {DOC_TYPES.map((dt) => (
              <button
                key={dt.id}
                type="button"
                className={`ln-btn ln-btn-sm ${docType === dt.id ? "ln-btn-primary" : ""}`}
                onClick={() => setDocType(dt.id)}
              >
                {dt.label}
              </button>
            ))}
            <label style={{ marginLeft: "auto", fontSize: "12px", display: "flex", alignItems: "center", gap: "4px" }}>
              <input
                type="checkbox"
                checked={useGraph}
                onChange={(e) => setUseGraph(e.target.checked)}
              />
              GraphRAG Neighbors
            </label>
          </div>
        </div>

        <div style={{ maxHeight: "320px", overflowY: "auto", padding: "8px" }}>
          {loading && <div style={{ padding: "12px", fontSize: "13px", color: "var(--ink-muted)" }}>Searching FTS5 index...</div>}
          {!loading && query.trim() && results.length === 0 && (
            <div style={{ padding: "16px", fontSize: "13px", color: "var(--ink-muted)" }}>
              No matching documents found for "{query}".
            </div>
          )}
          {!query.trim() && (
            <div style={{ padding: "6px 8px", display: "flex", flexDirection: "column", gap: "6px" }}>
              <div className="ln-section-label">Quick Actions</div>
              <button type="button" className="ln-nav-item" onClick={() => { onClose(); onQuickCreatePage(); }}>
                <span>+ New Markdown Page</span>
              </button>
              <button type="button" className="ln-nav-item" onClick={() => { onClose(); onQuickCreateDb(); }}>
                <span>+ New Smart Spreadsheet Table</span>
              </button>
              <button type="button" className="ln-nav-item" onClick={() => { onClose(); onQuickCreateMeeting(); }}>
                <span>+ New Meeting Recording / Upload</span>
              </button>
              <button type="button" className="ln-nav-item" onClick={() => { onClose(); onNavigate("/ai"); }}>
                <span>Ask OpenJarvis Assistant...</span>
              </button>
            </div>
          )}
          {results.map((hit, idx) => (
            <div
              key={`${hit.doc_type}:${hit.doc_id}`}
              className={`ln-nav-item ${idx === selectedIdx ? "active" : ""}`}
              style={{ flexDirection: "column", alignItems: "flex-start", gap: "2px" }}
              onClick={() => openHit(hit)}
            >
              <div style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center" }}>
                <strong>{hit.title}</strong>
                <span className="ln-badge ln-badge-info">
                  {hit.doc_type}
                  {hit.graph_hops ? ` · ${hit.graph_hops}-hop` : ""}
                </span>
              </div>
              <div style={{ fontSize: "12px", color: "var(--ink-muted)" }}>{hit.source_path}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
