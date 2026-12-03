import { useEffect, useState } from "react";
import { apiJson, BlockItem, DatabaseRow, DatabaseSchema } from "../api";
import BlockEditor from "./BlockEditor";

interface Props {
  dbId: string;
}

export default function DatabaseView({ dbId }: Props) {
  const [schema, setSchema] = useState<DatabaseSchema | null>(null);
  const [rows, setRows] = useState<DatabaseRow[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [activeViewId, setActiveViewId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Sheets selection & editing state
  const [activeCell, setActiveCell] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [rangeEnd, setRangeEnd] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [editingCell, setEditingCell] = useState<{ r: number; c: number; val: string } | null>(null);

  // Filter quick bar
  const [filterColId, setFilterColId] = useState("");
  const [filterVal, setFilterVal] = useState("");

  // Row detail drawer
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [rowPageTitle, setRowPageTitle] = useState("");
  const [rowPageBlocks, setRowPageBlocks] = useState<BlockItem[]>([]);

  const loadDb = async (viewOverride?: string) => {
    setLoading(true);
    setError(null);
    try {
      const q = viewOverride ? `?view_id=${encodeURIComponent(viewOverride)}` : "";
      const data = await apiJson<{
        schema: DatabaseSchema;
        rows: DatabaseRow[];
        total_rows: number;
      }>(`/api/databases/${dbId}${q}`);
      setSchema(data.schema);
      setRows(data.rows);
      setTotalRows(data.total_rows);
      if (!viewOverride) {
        setActiveViewId(data.schema.default_view_id || data.schema.views[0]?.id || "vw_table");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load database");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setOpenRowId(null);
    loadDb();
  }, [dbId]);

  const activeView = schema?.views.find((v) => v.id === activeViewId) || schema?.views[0];
  const columns = schema?.columns.filter((c) => !(activeView?.hidden_columns || []).includes(c.id)) || [];

  const commitCellEdit = async () => {
    if (!editingCell || !schema) return;
    const row = rows[editingCell.r];
    const col = columns[editingCell.c];
    setEditingCell(null);
    if (!row || !col) return;
    await apiJson(`/api/databases/${dbId}/rows/${row.id}`, {
      method: "PATCH",
      body: JSON.stringify({ cells: { [col.name]: editingCell.val } }),
    });
    await loadDb(activeViewId);
  };

  const addBlankRow = async () => {
    if (!schema) return;
    const titleCol = schema.columns[0]?.name || "Title";
    await apiJson(`/api/databases/${dbId}/rows`, {
      method: "POST",
      body: JSON.stringify({ cells: { [titleCol]: "New Task" } }),
    });
    await loadDb(activeViewId);
  };

  const applyFilter = async (clear = false) => {
    if (!schema || !activeView) return;
    const updatedViews = schema.views.map((v) =>
      v.id === activeView.id
        ? {
            ...v,
            filter_group: {
              op: "and" as const,
              conditions:
                !clear && filterColId && filterVal.trim()
                  ? [{ column_id: filterColId, operator: "contains", value: filterVal.trim() }]
                  : [],
            },
          }
        : v
    );
    await apiJson(`/api/databases/${dbId}/schema`, {
      method: "PUT",
      body: JSON.stringify({ views: updatedViews }),
    });
    if (clear) setFilterVal("");
    await loadDb(activeView.id);
  };

  const handleGridKeyDown = async (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (editingCell || columns.length === 0 || rows.length === 0) return;
    const maxR = rows.length - 1;
    const maxC = columns.length - 1;

    const move = (nr: number, nc: number, extendRange: boolean) => {
      const clampedR = Math.max(0, Math.min(nr, maxR));
      const clampedC = Math.max(0, Math.min(nc, maxC));
      if (extendRange) {
        setRangeEnd({ r: clampedR, c: clampedC });
      } else {
        setActiveCell({ r: clampedR, c: clampedC });
        setRangeEnd({ r: clampedR, c: clampedC });
      }
    };

    if (e.key === "ArrowDown") {
      e.preventDefault();
      move((e.shiftKey ? rangeEnd.r : activeCell.r) + 1, e.shiftKey ? rangeEnd.c : activeCell.c, e.shiftKey);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move((e.shiftKey ? rangeEnd.r : activeCell.r) - 1, e.shiftKey ? rangeEnd.c : activeCell.c, e.shiftKey);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      move(e.shiftKey ? rangeEnd.r : activeCell.r, (e.shiftKey ? rangeEnd.c : activeCell.c) + 1, e.shiftKey);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      move(e.shiftKey ? rangeEnd.r : activeCell.r, (e.shiftKey ? rangeEnd.c : activeCell.c) - 1, e.shiftKey);
    } else if (e.key === "Tab") {
      e.preventDefault();
      const flat = activeCell.r * columns.length + activeCell.c + (e.shiftKey ? -1 : 1);
      const total = rows.length * columns.length;
      const wrapped = ((flat % total) + total) % total;
      move(Math.floor(wrapped / columns.length), wrapped % columns.length, false);
    } else if (e.key === "Enter" || e.key === "F2") {
      e.preventDefault();
      const val = rows[activeCell.r]?.cells[columns[activeCell.c].name] || "";
      setEditingCell({ r: activeCell.r, c: activeCell.c, val });
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      const rMin = Math.min(activeCell.r, rangeEnd.r);
      const rMax = Math.max(activeCell.r, rangeEnd.r);
      const cMin = Math.min(activeCell.c, rangeEnd.c);
      const cMax = Math.max(activeCell.c, rangeEnd.c);
      for (let r = rMin; r <= rMax; r++) {
        const patch: Record<string, string> = {};
        for (let c = cMin; c <= cMax; c++) {
          patch[columns[c].name] = "";
        }
        await apiJson(`/api/databases/${dbId}/rows/${rows[r].id}`, {
          method: "PATCH",
          body: JSON.stringify({ cells: patch }),
        });
      }
      await loadDb(activeViewId);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
      const rMin = Math.min(activeCell.r, rangeEnd.r);
      const rMax = Math.max(activeCell.r, rangeEnd.r);
      const cMin = Math.min(activeCell.c, rangeEnd.c);
      const cMax = Math.max(activeCell.c, rangeEnd.c);
      const lines: string[] = [];
      for (let r = rMin; r <= rMax; r++) {
        const vals: string[] = [];
        for (let c = cMin; c <= cMax; c++) {
          vals.push(rows[r]?.cells[columns[c].name] || "");
        }
        lines.push(vals.join("\t"));
      }
      navigator.clipboard?.writeText(lines.join("\n"));
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      setEditingCell({ r: activeCell.r, c: activeCell.c, val: e.key });
    }
  };

  const handleGridPaste = async (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (editingCell) return;
    const tsv = e.clipboardData.getData("text/plain");
    if (!tsv) return;
    e.preventDefault();
    await apiJson(`/api/databases/${dbId}/paste`, {
      method: "POST",
      body: JSON.stringify({
        start_row_index: activeCell.r,
        start_col_index: activeCell.c,
        tsv,
      }),
    });
    await loadDb(activeViewId);
  };

  const openRowDetail = async (rowId: string) => {
    setOpenRowId(rowId);
    const page = await apiJson<{ title: string; blocks: BlockItem[] }>(
      `/api/databases/${dbId}/rows/${rowId}/page`
    );
    setRowPageTitle(page.title);
    setRowPageBlocks(page.blocks || []);
  };

  const saveRowDetail = async () => {
    if (!openRowId) return;
    await apiJson(`/api/databases/${dbId}/rows/${openRowId}/page`, {
      method: "PUT",
      body: JSON.stringify({ title: rowPageTitle, blocks: rowPageBlocks }),
    });
    await loadDb(activeViewId);
  };

  if (loading && !schema) {
    return <div className="ln-badge ln-badge-loading">Loading Smart Table...</div>;
  }
  if (error || !schema) {
    return <div className="ln-badge ln-badge-error" role="alert">{error || "Database not found"}</div>;
  }

  const rMin = Math.min(activeCell.r, rangeEnd.r);
  const rMax = Math.max(activeCell.r, rangeEnd.r);
  const cMin = Math.min(activeCell.c, rangeEnd.c);
  const cMax = Math.max(activeCell.c, rangeEnd.c);

  // Kanban grouping
  const statusCol =
    schema.columns.find((c) => c.id === activeView?.group_by?.column_id) ||
    schema.columns.find((c) => c.type === "status" || c.type === "select");
  const kanbanBuckets = ["Todo", "In Progress", "Done"];
  if (statusCol?.type === "select" && statusCol.config?.options) {
    kanbanBuckets.splice(0, kanbanBuckets.length, ...statusCol.config.options.map((o: any) => o.name));
  }

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "14px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "24px" }}>📊 {schema.name}</h1>
          <span className="ln-meta">{rows.length} of {totalRows} rows · Hybrid CSV + JSON</span>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className="ln-btn ln-btn-primary" onClick={addBlankRow}>
            + New Row
          </button>
          <a className="ln-btn" href={`/api/databases/${dbId}/export/csv`} download>
            Export CSV
          </a>
        </div>
      </div>

      {/* ViewTabs + FilterBar */}
      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginBottom: "14px" }}>
        {schema.views.map((v) => (
          <button
            key={v.id}
            type="button"
            className={`ln-btn ${v.id === activeView?.id ? "ln-btn-primary" : ""}`}
            onClick={() => {
              setActiveViewId(v.id);
              loadDb(v.id);
            }}
          >
            {v.name} ({v.type})
          </button>
        ))}

        <div style={{ marginLeft: "auto", display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
          <select
            className="ln-select"
            style={{ fontSize: "12px", padding: "4px 8px" }}
            value={filterColId}
            onChange={(e) => setFilterColId(e.target.value)}
          >
            <option value="">Filter column...</option>
            {schema.columns.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <input
            className="ln-input"
            style={{ fontSize: "12px", padding: "4px 8px", width: "140px" }}
            placeholder="Contains..."
            value={filterVal}
            onChange={(e) => setFilterVal(e.target.value)}
          />
          <button type="button" className="ln-btn ln-btn-sm" onClick={() => applyFilter(false)}>
            Filter
          </button>
          {(activeView?.filter_group?.conditions?.length || 0) > 0 && (
            <button type="button" className="ln-btn ln-btn-sm" onClick={() => applyFilter(true)}>
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="ln-card" style={{ textAlign: "center", color: "var(--ink-secondary)" }}>
          {totalRows > 0 ? (
            <div>
              <p>No rows match the active view filters.</p>
              <button type="button" className="ln-btn" onClick={() => applyFilter(true)}>
                Clear Filters
              </button>
            </div>
          ) : (
            <p>Database is empty. Click "+ New Row" or paste cells from Excel / Google Sheets (`Ctrl+V`).</p>
          )}
        </div>
      ) : activeView?.type === "board" ? (
        <div className="ln-kanban">
          {kanbanBuckets.map((bucket) => (
            <div key={bucket} className="ln-kanban-col">
              <div style={{ fontWeight: 700, fontSize: "13px", display: "flex", justifyContent: "space-between" }}>
                <span>{bucket}</span>
                <span className="ln-badge ln-badge-info">
                  {rows.filter((r) => (statusCol ? (r.cells[statusCol.name] || "Todo") === bucket : true)).length}
                </span>
              </div>
              {rows
                .filter((r) => (statusCol ? (r.cells[statusCol.name] || "Todo") === bucket : true))
                .map((r) => (
                  <div key={r.id} className="ln-card" style={{ padding: "12px" }}>
                    <div style={{ fontWeight: 600, cursor: "pointer" }} onClick={() => openRowDetail(r.id)}>
                      {r.title}
                    </div>
                    <div className="ln-meta" style={{ marginTop: "6px" }}>{r.id}</div>
                    {statusCol && (
                      <select
                        className="ln-select"
                        style={{ marginTop: "8px", fontSize: "12px", padding: "2px 6px", width: "100%" }}
                        value={r.cells[statusCol.name] || bucket}
                        onChange={async (e) => {
                          await apiJson(`/api/databases/${dbId}/rows/${r.id}`, {
                            method: "PATCH",
                            body: JSON.stringify({ cells: { [statusCol.name]: e.target.value } }),
                          });
                          await loadDb(activeViewId);
                        }}
                      >
                        {kanbanBuckets.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
            </div>
          ))}
        </div>
      ) : activeView?.type === "list" ? (
        <div className="ln-card" style={{ padding: "8px 16px" }}>
          {rows.map((r) => (
            <div
              key={r.id}
              style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid var(--border-hairline)", cursor: "pointer" }}
              onClick={() => openRowDetail(r.id)}
            >
              <div>
                <strong>{r.title}</strong> <span className="ln-meta">({r.id})</span>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                {columns.slice(1, 4).map((c) =>
                  r.cells[c.name] ? (
                    <span key={c.id} className="ln-badge ln-badge-info">
                      {c.name}: {r.cells[c.name]}
                    </span>
                  ) : null
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div
          className="ln-grid-wrap"
          tabIndex={0}
          role="grid"
          aria-label="Spreadsheet Grid"
          onKeyDown={handleGridKeyDown}
          onPaste={handleGridPaste}
        >
          <table className="ln-grid-table">
            <thead>
              <tr>
                <th style={{ width: "90px" }}>ID</th>
                {columns.map((col) => (
                  <th key={col.id} style={{ minWidth: `${col.width || 130}px` }}>
                    {col.name} <span className="ln-meta">({col.type})</span>
                  </th>
                ))}
                <th style={{ width: "80px" }}>Page</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={row.id}>
                  <td className="ln-grid-cell ln-meta">{row.id}</td>
                  {columns.map((col, cIdx) => {
                    const isActive = activeCell.r === rIdx && activeCell.c === cIdx;
                    const inRange = rIdx >= rMin && rIdx <= rMax && cIdx >= cMin && cIdx <= cMax;
                    const isEditing = editingCell?.r === rIdx && editingCell?.c === cIdx;
                    const val = row.cells[col.name] ?? "";

                    return (
                      <td
                        key={col.id}
                        role="gridcell"
                        className={`ln-grid-cell ${inRange ? "in-range" : ""} ${isActive ? "active-cell" : ""}`}
                        onClick={(e) => {
                          if (e.shiftKey) {
                            setRangeEnd({ r: rIdx, c: cIdx });
                          } else {
                            setActiveCell({ r: rIdx, c: cIdx });
                            setRangeEnd({ r: rIdx, c: cIdx });
                          }
                        }}
                        onDoubleClick={() => setEditingCell({ r: rIdx, c: cIdx, val })}
                      >
                        {isEditing ? (
                          <input
                            autoFocus
                            className="ln-input"
                            style={{ width: "100%", padding: "2px 4px", fontSize: "13px" }}
                            value={editingCell.val}
                            onChange={(e) => setEditingCell({ ...editingCell, val: e.target.value })}
                            onBlur={commitCellEdit}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                commitCellEdit();
                              } else if (e.key === "Escape") {
                                e.preventDefault();
                                setEditingCell(null);
                              }
                            }}
                          />
                        ) : col.type === "checkbox" ? (
                          <input
                            type="checkbox"
                            checked={val.toLowerCase() === "true"}
                            onChange={async (e) => {
                              await apiJson(`/api/databases/${dbId}/rows/${row.id}`, {
                                method: "PATCH",
                                body: JSON.stringify({ cells: { [col.name]: String(e.target.checked) } }),
                              });
                              await loadDb(activeViewId);
                            }}
                          />
                        ) : col.type === "status" || col.type === "select" ? (
                          val ? <span className="ln-badge ln-badge-info">{val}</span> : null
                        ) : (
                          <span>{val}</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="ln-grid-cell">
                    <button type="button" className="ln-btn ln-btn-sm" onClick={() => openRowDetail(row.id)}>
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {openRowId && (
        <aside className="ln-drawer" aria-label="Row Detail Drawer">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <span className="ln-meta">{openRowId}</span>
            <div style={{ display: "flex", gap: "6px" }}>
              <button type="button" className="ln-btn ln-btn-sm ln-btn-primary" onClick={saveRowDetail}>
                Save Row Note
              </button>
              <button type="button" className="ln-btn ln-btn-sm" onClick={() => setOpenRowId(null)}>
                Close
              </button>
            </div>
          </div>
          <input
            className="ln-input"
            style={{ width: "100%", fontSize: "18px", fontWeight: 700, marginBottom: "12px" }}
            value={rowPageTitle}
            onChange={(e) => setRowPageTitle(e.target.value)}
          />
          <BlockEditor blocks={rowPageBlocks} onChange={setRowPageBlocks} />
        </aside>
      )}
    </div>
  );
}
