import { useEffect, useState } from "react";
import { Bot, FilePlus, FileText, Mic, Search, Table2 } from "lucide-react";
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
  { id: "page", label: "Notes" },
  { id: "db_row", label: "Tables" },
  { id: "meeting", label: "Meetings" },
  { id: "mounted_file", label: "Mounted" },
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
    if (hit.doc_type === "page") onNavigate(`/page/${hit.doc_id}`);
    else if (hit.doc_type === "meeting") onNavigate(`/meetings/${hit.doc_id}`);
    else if (hit.doc_type === "db_row") {
      const m = hit.source_path.match(/^databases\/([^/]+)\//);
      onNavigate(m ? `/db/${m[1]}` : "/");
    } else onNavigate("/settings");
  };

  return (
    <div className="ln-modal-backdrop" onClick={onClose} role="dialog" aria-label="Quick Switcher">
      <div className="ln-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--border-subtle)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <Search size={16} color="var(--ink-muted)" />
            <input
              autoFocus
              className="ob-block-input"
              style={{ fontSize: "15px" }}
              placeholder="Find a note, table, transcript, or run a command..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") onClose();
                else if (e.key === "ArrowDown") {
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
          </div>
          <div style={{ display: "flex", gap: "5px", marginTop: "10px", alignItems: "center", flexWrap: "wrap" }}>
            {DOC_TYPES.map((dt) => (
              <button
                key={dt.id}
                type="button"
                className={`ln-btn ln-btn-sm ${docType === dt.id ? "ln-btn-primary" : "ln-btn-ghost"}`}
                onClick={() => setDocType(dt.id)}
              >
                {dt.label}
              </button>
            ))}
            <label style={{ marginLeft: "auto", fontSize: "12px", color: "var(--ink-muted)", display: "flex", alignItems: "center", gap: "5px" }}>
              <input
                type="checkbox"
                checked={useGraph}
                style={{ accentColor: "var(--accent)" }}
                onChange={(e) => setUseGraph(e.target.checked)}
              />
              GraphRAG
            </label>
          </div>
        </div>

        <div style={{ maxHeight: "340px", overflowY: "auto", padding: "6px" }}>
          {loading && <div className="ln-meta" style={{ padding: "12px" }}>Searching vault...</div>}
          {!loading && query.trim() && results.length === 0 && (
            <div className="ln-meta" style={{ padding: "14px" }}>No matches for "{query}".</div>
          )}
          {!query.trim() && (
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <button type="button" className="ob-tree-item" onClick={() => { onClose(); onQuickCreatePage(); }}>
                <span className="ob-tree-item-label"><FilePlus size={14} /> Create new note</span>
              </button>
              <button type="button" className="ob-tree-item" onClick={() => { onClose(); onQuickCreateDb(); }}>
                <span className="ob-tree-item-label"><Table2 size={14} /> Create smart table</span>
              </button>
              <button type="button" className="ob-tree-item" onClick={() => { onClose(); onQuickCreateMeeting(); }}>
                <span className="ob-tree-item-label"><Mic size={14} /> Start meeting studio</span>
              </button>
              <button type="button" className="ob-tree-item" onClick={() => { onClose(); onNavigate("/ai"); }}>
                <span className="ob-tree-item-label"><Bot size={14} /> Ask OpenJarvis</span>
              </button>
            </div>
          )}
          {results.map((hit, idx) => (
            <button
              key={`${hit.doc_type}:${hit.doc_id}`}
              type="button"
              className={`ob-tree-item ${idx === selectedIdx ? "active" : ""}`}
              style={{ flexDirection: "column", alignItems: "flex-start", padding: "8px 10px" }}
              onClick={() => openHit(hit)}
            >
              <div style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center" }}>
                <span className="ob-tree-item-label">
                  <FileText size={14} />
                  <strong>{hit.title}</strong>
                </span>
                <span className="ln-badge ln-badge-info">
                  {hit.doc_type}
                  {hit.graph_hops ? ` · +${hit.graph_hops}` : ""}
                </span>
              </div>
              <span className="ln-meta" style={{ paddingLeft: "21px" }}>{hit.source_path}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
