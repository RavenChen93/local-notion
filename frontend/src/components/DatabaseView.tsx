import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Columns3,
  CornerDownRight,
  Download,
  Filter,
  GanttChart,
  Layers,
  LayoutGrid,
  Link2,
  List,
  MoreHorizontal,
  Pin,
  Plus,
  Sparkles,
  Table2,
  X,
  Zap,
} from "lucide-react";
import { apiJson, BlockItem, DatabaseRow, DatabaseSchema, DbColumn } from "../api";
import BlockEditor from "./BlockEditor";
import {
  AutomationsDrawer,
  DatabaseChartView,
  DatabaseFormView,
  RowTemplatesModal,
  TimelineGanttView,
} from "./DatabasePhase3Views";
import {
  computeColumnSummary,
  evaluateFormula,
  SummaryMetric,
} from "./formulaEngine";

interface Props {
  dbId: string;
}

const OPTION_COLOR_CLASS: Record<string, string> = {
  gray: "ln-tag-gray",
  blue: "ln-tag-blue",
  green: "ln-tag-green",
  amber: "ln-tag-amber",
  red: "ln-tag-red",
  purple: "ln-tag-purple",
};

function getColumnOptions(col: DbColumn): Array<{ name: string; color: string }> {
  if (col.type === "status") {
    const groups = col.config?.groups;
    if (groups && typeof groups === "object") {
      const out: Array<{ name: string; color: string }> = [];
      for (const arr of Object.values(groups)) {
        if (Array.isArray(arr)) {
          for (const opt of arr) {
            if (opt?.name) out.push({ name: String(opt.name), color: String(opt.color || "gray") });
          }
        }
      }
      if (out.length > 0) return out;
    }
    return [
      { name: "Todo", color: "gray" },
      { name: "In Progress", color: "blue" },
      { name: "Done", color: "green" },
    ];
  }
  if (col.type === "select" || col.type === "multi_select") {
    const opts = col.config?.options;
    if (Array.isArray(opts) && opts.length > 0) {
      return opts.map((o: any) => ({ name: String(o.name), color: String(o.color || "blue") }));
    }
  }
  return [];
}

function tagClassForValue(col: DbColumn, val: string): string {
  const opts = getColumnOptions(col);
  const hit = opts.find((o) => o.name.toLowerCase() === val.toLowerCase());
  if (hit && OPTION_COLOR_CLASS[hit.color]) return OPTION_COLOR_CLASS[hit.color];
  const low = val.toLowerCase();
  if (["done", "已完成", "完成"].includes(low)) return "ln-tag-green";
  if (["in progress", "進行中", "處理中"].includes(low)) return "ln-tag-blue";
  if (["blocked", "逾期", "高", "high"].includes(low)) return "ln-tag-red";
  return "ln-tag-gray";
}

function isRowDone(row: DatabaseRow, columns: DbColumn[]): boolean {
  const statusCol = columns.find((c) => c.type === "status");
  if (!statusCol) return false;
  const v = (row.cells[statusCol.name] || "").trim().toLowerCase();
  return ["done", "已完成", "完成"].includes(v);
}

function getConditionalClass(
  col: DbColumn,
  val: string,
  row: DatabaseRow,
  columns: DbColumn[],
  enabled: boolean
): string {
  if (!enabled) return "";
  const low = val.trim().toLowerCase();
  if (col.type === "status" || col.type === "select") {
    if (["done", "已完成", "完成"].includes(low)) return "ln-cell-cond-done";
    if (["in progress", "進行中"].includes(low)) return "ln-cell-cond-progress";
    if (["blocked", "逾期", "延遲"].includes(low)) return "ln-cell-cond-overdue";
  }
  if (col.type === "date" && /^\d{4}-\d{2}-\d{2}/.test(val.trim())) {
    const today = new Date().toISOString().slice(0, 10);
    if (val.trim().slice(0, 10) < today && !isRowDone(row, columns)) {
      return "ln-cell-cond-overdue";
    }
  }
  return "";
}

function incrementFillValue(base: string, step: number): string {
  if (step === 0) return base;
  const m = base.match(/^(.*?)(\d+)$/);
  if (m) {
    const num = Number(m[2]) + step;
    return `${m[1]}${String(num).padStart(m[2].length, "0")}`;
  }
  return base;
}

export default function DatabaseView({ dbId }: Props) {
  const [schema, setSchema] = useState<DatabaseSchema | null>(null);
  const [rows, setRows] = useState<DatabaseRow[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [activeViewId, setActiveViewId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeCell, setActiveCell] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [rangeEnd, setRangeEnd] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [editingCell, setEditingCell] = useState<{ r: number; c: number; val: string } | null>(null);
  const [openDropdownCell, setOpenDropdownCell] = useState<{
    r: number;
    c: number;
    top: number;
    left: number;
  } | null>(null);
  const [customTagInput, setCustomTagInput] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  // Google Sheets power-user states
  const [freezeFirstCol, setFreezeFirstCol] = useState(true);
  const [condFormatting, setCondFormatting] = useState(true);
  const [colWidths, setColWidths] = useState<Record<string, number>>({});
  const [summaryMetrics, setSummaryMetrics] = useState<Record<string, SummaryMetric>>({});
  const [formulaBarVal, setFormulaBarVal] = useState("");

  // Fill handle drag state
  const [fillDrag, setFillDrag] = useState<{
    startR: number;
    endR: number;
    colIdx: number;
  } | null>(null);

  // Add column modal state
  const [showAddCol, setShowAddCol] = useState(false);
  const [newColName, setNewColName] = useState("");
  const [newColType, setNewColType] = useState("text");
  const [newColFormula, setNewColFormula] = useState("");
  const [newColPrefix, setNewColPrefix] = useState("ITEM");
  const [newColTargetDbId, setNewColTargetDbId] = useState("");
  const [newColRelColId, setNewColRelColId] = useState("");
  const [newColRollupAgg, setNewColRollupAgg] = useState("count");
  const [newColRollupTargetCol, setNewColRollupTargetCol] = useState("");
  const [newColAiMode, setNewColAiMode] = useState("summarize");
  const [newColAiPrompt, setNewColAiPrompt] = useState("");

  // Phase 3 UI states
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [showAutomationsDrawer, setShowAutomationsDrawer] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [allDatabases, setAllDatabases] = useState<Array<{ id: string; name: string }>>([]);
  const [autofillBusy, setAutofillBusy] = useState<string | null>(null);
  const [collapsedParents, setCollapsedParents] = useState<Record<string, boolean>>({});
  const [relationPicker, setRelationPicker] = useState<{
    rowId: string;
    colName: string;
    targetDbId: string;
    options: Array<{ id: string; title: string }>;
    selected: string[];
    top: number;
    left: number;
  } | null>(null);

  // Filter state
  const [filterColId, setFilterColId] = useState("");
  const [filterVal, setFilterVal] = useState("");

  // Kanban & Calendar drag state
  const [dragRowId, setDragRowId] = useState<string | null>(null);
  const [calCursor, setCalCursor] = useState<{ year: number; month: number }>(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  // Row detail drawer
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [rowPageTitle, setRowPageTitle] = useState("");
  const [rowPageBlocks, setRowPageBlocks] = useState<BlockItem[]>([]);

  const resizingRef = useRef<{ colId: string; startX: number; startW: number } | null>(null);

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
      const widths: Record<string, number> = {};
      const defaults: Record<string, SummaryMetric> = {};
      for (const c of data.schema.columns) {
        widths[c.id] = c.width || 140;
        if (c.type === "number" || c.type === "formula") defaults[c.id] = "sum";
        else if (c.type === "status" || c.type === "checkbox") defaults[c.id] = "done_pct";
        else defaults[c.id] = "count";
      }
      setColWidths(widths);
      setSummaryMetrics((prev) => ({ ...defaults, ...prev }));
      if (!viewOverride) {
        setActiveViewId(data.schema.default_view_id || data.schema.views[0]?.id || "vw_table");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "載入資料庫失敗");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setOpenRowId(null);
    setOpenDropdownCell(null);
    loadDb();
  }, [dbId]);

  const activeView = schema?.views.find((v) => v.id === activeViewId) || schema?.views[0];
  const columns = useMemo(
    () => schema?.columns.filter((c) => !(activeView?.hidden_columns || []).includes(c.id)) || [],
    [schema, activeView]
  );

  // Sync formula bar with active cell
  useEffect(() => {
    const row = rows[activeCell.r];
    const col = columns[activeCell.c];
    if (!row || !col) {
      setFormulaBarVal("");
      return;
    }
    if (col.type === "formula") {
      setFormulaBarVal(String(col.config?.expression || ""));
    } else {
      setFormulaBarVal(row.cells[col.name] ?? "");
    }
  }, [activeCell, rows, columns]);

  // Column drag-resize global mouse listeners
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!resizingRef.current) return;
      const { colId, startX, startW } = resizingRef.current;
      const nextW = Math.max(84, Math.min(540, startW + (e.clientX - startX)));
      setColWidths((prev) => ({ ...prev, [colId]: nextW }));
    };
    const onUp = async () => {
      if (!resizingRef.current || !schema) return;
      const { colId } = resizingRef.current;
      resizingRef.current = null;
      const finalWidth = colWidths[colId];
      if (!finalWidth) return;
      const updatedCols = schema.columns.map((c) =>
        c.id === colId ? { ...c, width: Math.round(finalWidth) } : c
      );
      await apiJson(`/api/databases/${dbId}/schema`, {
        method: "PUT",
        body: JSON.stringify({ columns: updatedCols }),
      });
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [schema, colWidths, dbId]);

  // Finish fill-handle drag on mouseup
  useEffect(() => {
    if (!fillDrag) return;
    const onUp = async () => {
      const { startR, endR, colIdx } = fillDrag;
      setFillDrag(null);
      const col = columns[colIdx];
      const baseRow = rows[startR];
      if (!col || !baseRow || col.type === "formula" || endR === startR) return;
      const baseVal = baseRow.cells[col.name] ?? "";
      const stepDir = endR > startR ? 1 : -1;
      for (let r = startR + stepDir; stepDir > 0 ? r <= endR : r >= endR; r += stepDir) {
        const targetRow = rows[r];
        if (!targetRow) continue;
        const filled = incrementFillValue(baseVal, r - startR);
        await apiJson(`/api/databases/${dbId}/rows/${targetRow.id}`, {
          method: "PATCH",
          body: JSON.stringify({ cells: { [col.name]: filled } }),
        });
      }
      await loadDb(activeViewId);
    };
    window.addEventListener("mouseup", onUp);
    return () => window.removeEventListener("mouseup", onUp);
  }, [fillDrag, columns, rows, dbId, activeViewId]);

  const patchCell = async (rowId: string, colName: string, value: string) => {
    await apiJson(`/api/databases/${dbId}/rows/${rowId}`, {
      method: "PATCH",
      body: JSON.stringify({ cells: { [colName]: value } }),
    });
    await loadDb(activeViewId);
  };

  const commitCellEdit = async () => {
    if (!editingCell || !schema) return;
    const row = rows[editingCell.r];
    const col = columns[editingCell.c];
    const nextVal = editingCell.val;
    setEditingCell(null);
    if (!row || !col) return;
    if (col.type === "formula") {
      const updatedCols = schema.columns.map((c) =>
        c.id === col.id ? { ...c, config: { ...c.config, expression: nextVal } } : c
      );
      await apiJson(`/api/databases/${dbId}/schema`, {
        method: "PUT",
        body: JSON.stringify({ columns: updatedCols }),
      });
      await loadDb(activeViewId);
      return;
    }
    await patchCell(row.id, col.name, nextVal);
  };

  const commitFormulaBar = async () => {
    const row = rows[activeCell.r];
    const col = columns[activeCell.c];
    if (!row || !col || !schema) return;
    if (col.type === "formula") {
      const updatedCols = schema.columns.map((c) =>
        c.id === col.id ? { ...c, config: { ...c.config, expression: formulaBarVal } } : c
      );
      await apiJson(`/api/databases/${dbId}/schema`, {
        method: "PUT",
        body: JSON.stringify({ columns: updatedCols }),
      });
      await loadDb(activeViewId);
    } else {
      await patchCell(row.id, col.name, formulaBarVal);
    }
  };

  const addBlankRow = async (parentRowId?: string, templateId?: string) => {
    if (!schema) return;
    const titleCol = schema.columns[0]?.name || "Title";
    await apiJson(`/api/databases/${dbId}/rows`, {
      method: "POST",
      body: JSON.stringify({
        cells: templateId ? {} : { [titleCol]: parentRowId ? "New Sub-item" : "New Task" },
        parent_row_id: parentRowId || undefined,
        template_id: templateId || undefined,
      }),
    });
    await loadDb(activeViewId);
  };

  const runAiAutofill = async (colId: string, rowId?: string) => {
    const key = rowId ? `${colId}:${rowId}` : colId;
    setAutofillBusy(key);
    setActionError(null);
    try {
      await apiJson(`/api/databases/${dbId}/ai-autofill`, {
        method: "POST",
        body: JSON.stringify({ column_id: colId, row_id: rowId }),
      });
      await loadDb(activeViewId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "AI Autofill 失敗");
    } finally {
      setAutofillBusy(null);
    }
  };

  const addColumn = async () => {
    if (!schema || !newColName.trim()) return;
    setActionError(null);
    try {
      const clean = newColName.trim();
      const id = `col_${clean.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${Date.now().toString(36).slice(-4)}`;
      const config: Record<string, any> = {};
      if (newColType === "formula") {
        config.expression = newColFormula.trim().startsWith("=")
          ? newColFormula.trim()
          : `=${newColFormula.trim() || "0"}`;
      } else if (newColType === "select") {
        config.options = [
          { id: "opt_1", name: "高", color: "red" },
          { id: "opt_2", name: "中", color: "amber" },
          { id: "opt_3", name: "低", color: "gray" },
        ];
      } else if (newColType === "auto_id") {
        config.prefix = newColPrefix.trim() || "ITEM";
      } else if (newColType === "relation") {
        config.target_db_id = newColTargetDbId || allDatabases[0]?.id || dbId;
      } else if (newColType === "rollup") {
        config.relation_column_id =
          newColRelColId || schema.columns.find((c) => c.type === "relation")?.id || "";
        config.aggregation = newColRollupAgg || "count";
        config.target_column = newColRollupTargetCol.trim();
      } else if (newColType === "ai_autofill") {
        config.mode = newColAiMode || "summarize";
        config.prompt = newColAiPrompt.trim();
      }
      const nextCols = [
        ...schema.columns,
        { id, name: clean, type: newColType, width: newColType === "formula" || newColType === "ai_autofill" ? 180 : 140, config },
      ];
      await apiJson(`/api/databases/${dbId}/schema`, {
        method: "PUT",
        body: JSON.stringify({ columns: nextCols }),
      });
      setNewColName("");
      setNewColFormula("");
      setNewColAiPrompt("");
      setShowAddCol(false);
      await loadDb(activeViewId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "新增欄位失敗");
    }
  };

  const ensureAndSwitchView = async (
    vtype: "calendar" | "gallery" | "timeline" | "chart" | "form",
    label: string
  ) => {
    if (!schema) return;
    const existing = schema.views.find((v) => v.type === vtype);
    if (existing) {
      setActiveViewId(existing.id);
      await loadDb(existing.id);
      return;
    }
    const newView = {
      id: `vw_${vtype}`,
      name: label,
      type: vtype,
      filter_group: { op: "and" as const, conditions: [] },
      sorts: [],
      group_by: null,
      hidden_columns: [],
    };
    await apiJson(`/api/databases/${dbId}/schema`, {
      method: "PUT",
      body: JSON.stringify({ views: [...schema.views, newView] }),
    });
    setActiveViewId(newView.id);
    await loadDb(newView.id);
  };

  const toggleColumnSort = async (colId: string) => {
    if (!schema || !activeView) return;
    const current = (activeView.sorts || []).find((s) => s.column_id === colId);
    const nextSorts = !current
      ? [{ column_id: colId, direction: "asc" as const }]
      : current.direction === "asc"
      ? [{ column_id: colId, direction: "desc" as const }]
      : [];
    const updatedViews = schema.views.map((v) =>
      v.id === activeView.id ? { ...v, sorts: nextSorts } : v
    );
    await apiJson(`/api/databases/${dbId}/schema`, {
      method: "PUT",
      body: JSON.stringify({ views: updatedViews }),
    });
    await loadDb(activeView.id);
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
    if (editingCell || openDropdownCell || columns.length === 0 || rows.length === 0) return;
    const maxR = rows.length - 1;
    const maxC = columns.length - 1;

    const move = (nr: number, nc: number, extendRange: boolean) => {
      const clampedR = Math.max(0, Math.min(nr, maxR));
      const clampedC = Math.max(0, Math.min(nc, maxC));
      if (extendRange) setRangeEnd({ r: clampedR, c: clampedC });
      else {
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
      const col = columns[activeCell.c];
      const val =
        col.type === "formula"
          ? String(col.config?.expression || "")
          : rows[activeCell.r]?.cells[col.name] || "";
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
          if (columns[c].type !== "formula") patch[columns[c].name] = "";
        }
        if (Object.keys(patch).length > 0) {
          await apiJson(`/api/databases/${dbId}/rows/${rows[r].id}`, {
            method: "PATCH",
            body: JSON.stringify({ cells: patch }),
          });
        }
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
          const col = columns[c];
          const raw = rows[r]?.cells[col.name] || "";
          const shown =
            col.type === "formula"
              ? evaluateFormula(String(col.config?.expression || ""), rows[r], rows)
              : raw.startsWith("=")
              ? evaluateFormula(raw, rows[r], rows)
              : raw;
          vals.push(shown);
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
      body: JSON.stringify({ start_row_index: activeCell.r, start_col_index: activeCell.c, tsv }),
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

  if (loading && !schema) return <div className="ln-meta">載入資料庫中...</div>;
  if (error || !schema) {
    return (
      <div className="ln-badge ln-badge-error" role="alert">
        {error || "找不到資料庫"}
      </div>
    );
  }

  const rMin = Math.min(activeCell.r, rangeEnd.r);
  const rMax = Math.max(activeCell.r, rangeEnd.r);
  const cMin = Math.min(activeCell.c, rangeEnd.c);
  const cMax = Math.max(activeCell.c, rangeEnd.c);

  const statusCol =
    schema.columns.find((c) => c.id === activeView?.group_by?.column_id) ||
    schema.columns.find((c) => c.type === "status" || c.type === "select");
  const kanbanBuckets = statusCol
    ? getColumnOptions(statusCol).map((o) => o.name)
    : ["Todo", "In Progress", "Done"];

  const activeColObj = columns[activeCell.c];

  return (
    <div onClick={() => { setOpenDropdownCell(null); setShowMoreMenu(false); setRelationPicker(null); }}>
      {/* Header Row */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
          marginBottom: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <Table2 size={20} color="var(--accent)" />
          <h1 style={{ margin: 0, fontSize: "20px" }}>{schema.name}</h1>
          <span className="ln-meta">
            顯示 {rows.length} / 共 {totalRows} 筆
          </span>
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" onClick={() => addBlankRow()}>
            <Plus size={14} /> 新增列
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            onClick={() => setShowTemplatesModal(true)}
            title="管理或套用資料庫列範本"
          >
            <Layers size={13} /> 列範本
            {(schema.row_templates?.length || 0) > 0 && ` (${schema.row_templates?.length})`}
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            onClick={() => setShowAutomationsDrawer(true)}
            title="設定欄位變更或新增列自動化規則"
          >
            <Zap size={13} /> 自動化
            {(schema.automations?.length || 0) > 0 && ` (${schema.automations?.length})`}
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            onClick={() => {
              const next = !showAddCol;
              setShowAddCol(next);
              if (next && allDatabases.length === 0) {
                apiJson<{ items: Array<{ id: string; name: string }> }>("/api/databases")
                  .then((r) => setAllDatabases(r.items || []))
                  .catch(() => {});
              }
            }}
          >
            <Plus size={13} /> 新增欄位
          </button>
          <div style={{ position: "relative" }}>
            <button
              type="button"
              className="ln-btn ln-btn-ghost ln-btn-sm"
              title="檢視選項與匯出"
              onClick={(e) => {
                e.stopPropagation();
                setShowMoreMenu((v) => !v);
              }}
            >
              <MoreHorizontal size={15} />
            </button>
            {showMoreMenu && (
              <div
                style={{
                  position: "absolute",
                  right: 0,
                  top: "calc(100% + 4px)",
                  minWidth: "180px",
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-strong)",
                  borderRadius: "8px",
                  boxShadow: "var(--shadow-pop)",
                  padding: "6px",
                  zIndex: 50,
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="tt-menu-item"
                  onClick={() => {
                    setFreezeFirstCol((v) => !v);
                    setShowMoreMenu(false);
                  }}
                >
                  <Pin size={13} /> {freezeFirstCol ? "取消凍結首欄" : "凍結表頭與首欄"}
                </button>
                <button
                  type="button"
                  className="tt-menu-item"
                  onClick={() => {
                    setCondFormatting((v) => !v);
                    setShowMoreMenu(false);
                  }}
                >
                  <Sparkles size={13} /> {condFormatting ? "關閉條件格式" : "開啟條件格式"}
                </button>
                <a
                  className="tt-menu-item"
                  href={`/api/export/database/${dbId}?format=xlsx`}
                  download
                  style={{ textDecoration: "none", color: "inherit" }}
                  onClick={() => setShowMoreMenu(false)}
                >
                  <Download size={13} /> 匯出 Excel (.xlsx)
                </a>
                <a
                  className="tt-menu-item"
                  href={`/api/databases/${dbId}/export/csv`}
                  download
                  style={{ textDecoration: "none", color: "inherit" }}
                  onClick={() => setShowMoreMenu(false)}
                >
                  <Download size={13} /> 匯出 CSV
                </a>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Action Error Banner */}
      {actionError && (
        <div
          className="ln-badge ln-badge-error"
          role="alert"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px", padding: "6px 10px" }}
        >
          <span>{actionError}</span>
          <button type="button" className="ob-icon-btn" onClick={() => setActionError(null)}>
            <X size={13} />
          </button>
        </div>
      )}

      {/* Add Column Popover Bar */}
      {showAddCol && (
        <div
          className="ln-surface"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "8px",
            alignItems: "center",
            padding: "10px 12px",
            marginBottom: "10px",
          }}
        >
          <input
            className="ln-input"
            style={{ fontSize: "12.5px", padding: "4px 8px", width: "140px" }}
            placeholder="欄位名稱（如：金額、狀態）"
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
          />
          <select
            className="ln-select"
            style={{ fontSize: "12.5px", padding: "4px 8px" }}
            value={newColType}
            onChange={(e) => setNewColType(e.target.value)}
          >
            <option value="text">文字 Text</option>
            <option value="number">數字 Number</option>
            <option value="select">單選標籤 Select</option>
            <option value="status">狀態 Status</option>
            <option value="date">日期 Date</option>
            <option value="checkbox">核取方塊 Checkbox</option>
            <option value="formula">公式 Formula（Sheets 語法）</option>
            <option value="auto_id">自動編號 Auto-ID</option>
            <option value="created_time">建立時間 Created Time</option>
            <option value="last_edited_time">最後編輯 Last Edited</option>
            <option value="relation">跨庫關聯 Relation</option>
            <option value="rollup">關聯彙總 Rollup</option>
            <option value="ai_autofill">AI 自動填寫 Autofill</option>
          </select>
          {newColType === "formula" && (
            <input
              className="ln-input"
              style={{ fontSize: "12.5px", padding: "4px 8px", flex: 1, minWidth: "200px", fontFamily: "var(--font-mono)" }}
              placeholder='例如：=IF([Status]="Done", 100, 0) 或 =[單價]*[數量]'
              value={newColFormula}
              onChange={(e) => setNewColFormula(e.target.value)}
            />
          )}
          {newColType === "auto_id" && (
            <input
              className="ln-input"
              style={{ fontSize: "12.5px", padding: "4px 8px", width: "120px" }}
              placeholder="前綴（如 PROJ）"
              value={newColPrefix}
              onChange={(e) => setNewColPrefix(e.target.value)}
            />
          )}
          {newColType === "relation" && (
            <select
              className="ln-select"
              style={{ fontSize: "12.5px", padding: "4px 8px" }}
              value={newColTargetDbId}
              onChange={(e) => setNewColTargetDbId(e.target.value)}
            >
              <option value="">選擇目標資料庫...</option>
              {allDatabases.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
          {newColType === "rollup" && (
            <>
              <select
                className="ln-select"
                style={{ fontSize: "12.5px", padding: "4px 8px" }}
                value={newColRelColId}
                onChange={(e) => setNewColRelColId(e.target.value)}
              >
                <option value="">選擇關聯欄位...</option>
                {schema.columns
                  .filter((c) => c.type === "relation")
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
              <select
                className="ln-select"
                style={{ fontSize: "12.5px", padding: "4px 8px" }}
                value={newColRollupAgg}
                onChange={(e) => setNewColRollupAgg(e.target.value)}
              >
                <option value="count">計數 Count</option>
                <option value="sum">加總 Sum</option>
                <option value="avg">平均 Avg</option>
                <option value="done_pct">完成率 %</option>
                <option value="values">列出名稱</option>
              </select>
              <input
                className="ln-input"
                style={{ fontSize: "12.5px", padding: "4px 8px", width: "130px" }}
                placeholder="目標欄位名（選填）"
                value={newColRollupTargetCol}
                onChange={(e) => setNewColRollupTargetCol(e.target.value)}
              />
            </>
          )}
          {newColType === "ai_autofill" && (
            <>
              <select
                className="ln-select"
                style={{ fontSize: "12.5px", padding: "4px 8px" }}
                value={newColAiMode}
                onChange={(e) => setNewColAiMode(e.target.value)}
              >
                <option value="summarize">自動摘要</option>
                <option value="classify">自動分類</option>
                <option value="translate">英譯</option>
                <option value="extract_keywords">關鍵詞萃取</option>
              </select>
              <input
                className="ln-input"
                style={{ fontSize: "12.5px", padding: "4px 8px", flex: 1, minWidth: "160px" }}
                placeholder="自訂 AI 提示詞（選填）"
                value={newColAiPrompt}
                onChange={(e) => setNewColAiPrompt(e.target.value)}
              />
            </>
          )}
          <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" onClick={addColumn}>
            建立欄位
          </button>
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setShowAddCol(false)}>
            取消
          </button>
        </div>
      )}

      {/* View Switcher + Filter Bar */}
      <div
        style={{
          display: "flex",
          gap: "6px",
          alignItems: "center",
          flexWrap: "wrap",
          marginBottom: "10px",
        }}
      >
        {schema.views.map((v) => (
          <button
            key={v.id}
            type="button"
            className={`ln-btn ln-btn-sm ${v.id === activeView?.id ? "ln-btn-primary" : "ln-btn-ghost"}`}
            onClick={() => {
              setActiveViewId(v.id);
              loadDb(v.id);
            }}
          >
            {v.type === "board" ? (
              <Columns3 size={13} />
            ) : v.type === "list" ? (
              <List size={13} />
            ) : v.type === "calendar" ? (
              <CalendarDays size={13} />
            ) : v.type === "gallery" ? (
              <LayoutGrid size={13} />
            ) : v.type === "timeline" ? (
              <GanttChart size={13} />
            ) : v.type === "chart" ? (
              <BarChart3 size={13} />
            ) : v.type === "form" ? (
              <ClipboardList size={13} />
            ) : (
              <Table2 size={13} />
            )}
            {v.type === "table" && v.name === "Table"
              ? "表格"
              : v.type === "board" && v.name === "Board"
              ? "看板"
              : v.type === "list" && v.name === "List"
              ? "清單"
              : v.name}
          </button>
        ))}
        {!schema.views.some((v) => v.type === "calendar") && (
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => ensureAndSwitchView("calendar", "行事曆")}>
            <CalendarDays size={13} /> + 行事曆
          </button>
        )}
        {!schema.views.some((v) => v.type === "gallery") && (
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => ensureAndSwitchView("gallery", "畫廊")}>
            <LayoutGrid size={13} /> + 畫廊
          </button>
        )}
        {!schema.views.some((v) => v.type === "timeline") && (
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => ensureAndSwitchView("timeline", "甘特圖")}>
            <GanttChart size={13} /> + 甘特圖
          </button>
        )}
        {!schema.views.some((v) => v.type === "chart") && (
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => ensureAndSwitchView("chart", "圖表")}>
            <BarChart3 size={13} /> + 圖表
          </button>
        )}
        {!schema.views.some((v) => v.type === "form") && (
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => ensureAndSwitchView("form", "表單")}>
            <ClipboardList size={13} /> + 表單
          </button>
        )}

        <div style={{ marginLeft: "auto", display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
          <select
            className="ln-select"
            style={{ fontSize: "12px", padding: "3px 6px" }}
            value={filterColId}
            onChange={(e) => setFilterColId(e.target.value)}
          >
            <option value="">篩選欄位...</option>
            {schema.columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            className="ln-input"
            style={{ fontSize: "12px", padding: "3px 8px", width: "130px" }}
            placeholder="包含關鍵字..."
            value={filterVal}
            onChange={(e) => setFilterVal(e.target.value)}
          />
          <button type="button" className="ln-btn ln-btn-sm" onClick={() => applyFilter(false)}>
            <Filter size={12} /> 篩選
          </button>
          {(activeView?.filter_group?.conditions?.length || 0) > 0 && (
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => applyFilter(true)}>
              清除
            </button>
          )}
        </div>
      </div>

      {/* Google Sheets Formula Bar (Table View Only) */}
      {activeView?.type === "table" && rows.length > 0 && (
        <div className="ln-formula-bar">
          <span className="ln-formula-fx">fx</span>
          <span className="ln-meta" style={{ minWidth: "96px", whiteSpace: "nowrap" }}>
            {activeColObj ? `${activeColObj.name} · 列 ${activeCell.r + 1}` : "—"}
          </span>
          <input
            className="ob-block-input"
            style={{
              flex: 1,
              fontFamily: formulaBarVal.startsWith("=") ? "var(--font-mono)" : "var(--font-sans)",
              fontSize: "12.5px",
            }}
            placeholder='輸入數值或 Sheets 公式，如 =SUM([金額])、=IF([Status]="Done",100,0)'
            value={formulaBarVal}
            onChange={(e) => setFormulaBarVal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitFormulaBar();
              }
            }}
            onBlur={commitFormulaBar}
          />
        </div>
      )}

      {activeView?.type === "form" ? (
        <DatabaseFormView
          dbId={dbId}
          schema={schema}
          onSubmitted={() => loadDb(activeViewId)}
          onSwitchToTable={() => {
            const tbl = schema.views.find((v) => v.type === "table") || schema.views[0];
            if (tbl) {
              setActiveViewId(tbl.id);
              loadDb(tbl.id);
            }
          }}
        />
      ) : rows.length === 0 ? (
        <div className="ln-surface" style={{ textAlign: "center", color: "var(--ink-muted)" }}>
          {totalRows > 0
            ? "沒有符合篩選條件的資料列。"
            : "空白資料表。點擊「新增列」或直接從 Excel / Google Sheets 複製貼上 (Ctrl+V)。"}
        </div>
      ) : activeView?.type === "timeline" ? (
        <TimelineGanttView
          dbId={dbId}
          schema={schema}
          rows={rows}
          onOpenRow={openRowDetail}
          onRefresh={() => loadDb(activeViewId)}
        />
      ) : activeView?.type === "chart" ? (
        <DatabaseChartView schema={schema} rows={rows} />
      ) : activeView?.type === "board" ? (
        <div className="ln-kanban">
          {kanbanBuckets.map((bucket) => (
            <div
              key={bucket}
              className="ln-kanban-col"
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => {
                e.preventDefault();
                if (!dragRowId || !statusCol) return;
                const rid = dragRowId;
                setDragRowId(null);
                await patchCell(rid, statusCol.name, bucket);
              }}
            >
              <div
                style={{
                  fontWeight: 600,
                  fontSize: "13px",
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "2px 4px",
                }}
              >
                <span>{bucket}</span>
                <span className="ln-meta">
                  {rows.filter((r) => (statusCol ? (r.cells[statusCol.name] || "Todo") === bucket : true)).length}
                </span>
              </div>
              {rows
                .filter((r) => (statusCol ? (r.cells[statusCol.name] || "Todo") === bucket : true))
                .map((r) => (
                  <div
                    key={r.id}
                    className="ln-surface"
                    style={{ padding: "10px 12px", cursor: "grab" }}
                    draggable
                    onDragStart={() => setDragRowId(r.id)}
                    onDragEnd={() => setDragRowId(null)}
                  >
                    <div style={{ fontWeight: 500, cursor: "pointer" }} onClick={() => openRowDetail(r.id)}>
                      {r.title}
                    </div>
                    <div className="ln-meta" style={{ marginTop: "4px" }}>
                      {r.id}
                    </div>
                    {statusCol && (
                      <select
                        className="ln-select"
                        style={{ marginTop: "8px", fontSize: "12px", padding: "2px 6px", width: "100%" }}
                        value={r.cells[statusCol.name] || bucket}
                        onChange={(e) => patchCell(r.id, statusCol.name, e.target.value)}
                      >
                        {kanbanBuckets.map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                ))}
            </div>
          ))}
        </div>
      ) : activeView?.type === "calendar" ? (
        (() => {
          const dateCol = schema.columns.find((c) => c.type === "date");
          const firstDay = new Date(calCursor.year, calCursor.month, 1);
          const startWeekday = firstDay.getDay();
          const daysInMonth = new Date(calCursor.year, calCursor.month + 1, 0).getDate();
          const cells: Array<{ dateStr: string | null; dayNum: number | null }> = [];
          for (let i = 0; i < startWeekday; i++) cells.push({ dateStr: null, dayNum: null });
          for (let d = 1; d <= daysInMonth; d++) {
            const ds = `${calCursor.year}-${String(calCursor.month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            cells.push({ dateStr: ds, dayNum: d });
          }
          const todayStr = new Date().toISOString().slice(0, 10);
          return (
            <div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "10px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: "15px", whiteSpace: "nowrap" }}>
                    {calCursor.year} 年 {calCursor.month + 1} 月
                  </strong>
                  <span className="ln-meta">
                    {dateCol ? `依據「${dateCol.name}」· 拖曳卡片可改期` : "（請新增日期欄位以啟用拖曳改期）"}
                  </span>
                </div>
                <div style={{ display: "flex", gap: "4px", flexShrink: 0 }}>
                  <button
                    type="button"
                    className="ln-btn ln-btn-sm"
                    style={{ whiteSpace: "nowrap" }}
                    onClick={() =>
                      setCalCursor((c) => (c.month === 0 ? { year: c.year - 1, month: 11 } : { year: c.year, month: c.month - 1 }))
                    }
                  >
                    <ChevronLeft size={13} /> 上個月
                  </button>
                  <button
                    type="button"
                    className="ln-btn ln-btn-sm"
                    style={{ whiteSpace: "nowrap" }}
                    onClick={() => {
                      const n = new Date();
                      setCalCursor({ year: n.getFullYear(), month: n.getMonth() });
                    }}
                  >
                    本月
                  </button>
                  <button
                    type="button"
                    className="ln-btn ln-btn-sm"
                    style={{ whiteSpace: "nowrap" }}
                    onClick={() =>
                      setCalCursor((c) => (c.month === 11 ? { year: c.year + 1, month: 0 } : { year: c.year, month: c.month + 1 }))
                    }
                  >
                    下個月 <ChevronRight size={13} />
                  </button>
                </div>
              </div>
              <div className="ln-cal-scroll">
                <div className="ln-cal-grid">
                {["日", "一", "二", "三", "四", "五", "六"].map((w) => (
                  <div key={w} className="ln-cal-weekday">
                    週{w}
                  </div>
                ))}
                {cells.map((cell, idx) => {
                  const dayRows = cell.dateStr && dateCol
                    ? rows.filter((r) => (r.cells[dateCol.name] || "").slice(0, 10) === cell.dateStr)
                    : [];
                  return (
                    <div
                      key={idx}
                      className={`ln-cal-day ${cell.dateStr === todayStr ? "today" : ""} ${!cell.dateStr ? "empty" : ""}`}
                      onDragOver={(e) => cell.dateStr && e.preventDefault()}
                      onDrop={async (e) => {
                        e.preventDefault();
                        if (!dragRowId || !cell.dateStr || !dateCol) return;
                        const rid = dragRowId;
                        setDragRowId(null);
                        await patchCell(rid, dateCol.name, cell.dateStr);
                      }}
                    >
                      {cell.dayNum && <div className="ln-cal-daynum">{cell.dayNum}</div>}
                      {dayRows.map((r) => (
                        <div
                          key={r.id}
                          className="ln-cal-event"
                          draggable
                          onDragStart={() => setDragRowId(r.id)}
                          onDragEnd={() => setDragRowId(null)}
                          onClick={() => openRowDetail(r.id)}
                          title="點擊展開詳情，或拖曳至其他日期改期"
                        >
                          {r.title}
                        </div>
                      ))}
                    </div>
                  );
                })}
                </div>
              </div>
            </div>
          );
        })()
      ) : activeView?.type === "gallery" ? (
        <div className="ln-gallery-grid">
          {rows.map((r) => (
            <div key={r.id} className="ln-gallery-card" onClick={() => openRowDetail(r.id)}>
              <div className="ln-gallery-cover">
                <span className="ln-meta">{r.id}</span>
                {statusCol && r.cells[statusCol.name] && (
                  <span className={`ln-tag-pill ${tagClassForValue(statusCol, r.cells[statusCol.name])}`}>
                    {r.cells[statusCol.name]}
                  </span>
                )}
              </div>
              <div className="ln-gallery-body">
                <div style={{ fontWeight: 600, fontSize: "14.5px", marginBottom: "8px" }}>{r.title}</div>
                <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                  {columns.slice(1, 5).map((col) => {
                    const rawVal = r.cells[col.name] || "";
                    const val =
                      col.type === "formula"
                        ? evaluateFormula(String(col.config?.expression || ""), r, rows)
                        : rawVal.startsWith("=")
                        ? evaluateFormula(rawVal, r, rows)
                        : rawVal;
                    if (!val) return null;
                    return (
                      <div key={col.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", gap: "6px" }}>
                        <span className="ln-meta">{col.name}</span>
                        <span style={{ fontWeight: 500 }}>{val}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : activeView?.type === "list" ? (
        <div style={{ borderTop: "1px solid var(--border-subtle)" }}>
          {rows.map((r) => (
            <div
              key={r.id}
              className="ob-tree-item"
              style={{ padding: "10px 8px", borderBottom: "1px solid var(--border-subtle)", borderRadius: 0 }}
              onClick={() => openRowDetail(r.id)}
            >
              <span>
                <strong>{r.title}</strong> <span className="ln-meta">{r.id}</span>
              </span>
              <div style={{ display: "flex", gap: "6px" }}>
                {columns.slice(1, 4).map((c) =>
                  r.cells[c.name] ? (
                    <span key={c.id} className={`ln-tag-pill ${tagClassForValue(c, r.cells[c.name])}`}>
                      {r.cells[c.name]}
                    </span>
                  ) : null
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div
          className="ln-grid-wrap ln-db-grid-scroll"
          tabIndex={0}
          role="grid"
          aria-label="Spreadsheet Grid"
          onKeyDown={handleGridKeyDown}
          onPaste={handleGridPaste}
        >
          <table className="ln-grid-table">
            <thead>
              <tr>
                <th className={freezeFirstCol ? "ln-db-sticky-id" : ""} style={{ width: "96px", minWidth: "96px", maxWidth: "96px" }}>ID</th>
                {columns.map((col, cIdx) => {
                  const sortSpec = (activeView?.sorts || []).find((s) => s.column_id === col.id);
                  const isSticky = freezeFirstCol && cIdx === 0;
                  const widthPx = colWidths[col.id] || col.width || 140;
                  return (
                    <th
                      key={col.id}
                      className={isSticky ? "ln-db-sticky-col" : ""}
                      style={{
                        width: `${widthPx}px`,
                        minWidth: `${widthPx}px`,
                        position: isSticky ? "sticky" : "sticky",
                        cursor: "pointer",
                      }}
                      onClick={() => toggleColumnSort(col.id)}
                      title="點擊排序；拖曳右緣調整欄寬"
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
                        {col.type === "formula" && <span className="ln-formula-fx" style={{ fontSize: "10px", padding: "0 4px" }}>fx</span>}
                        {col.type === "relation" && <Link2 size={11} color="var(--accent)" />}
                        {col.type === "rollup" && <span className="ln-formula-fx" style={{ fontSize: "10px", padding: "0 4px" }}>Σ</span>}
                        {col.type === "ai_autofill" && (
                          <button
                            type="button"
                            className="ln-btn ln-btn-ghost ln-btn-sm"
                            style={{ padding: "0 4px", fontSize: "10.5px", color: "var(--accent)" }}
                            title="AI 一鍵填寫此欄所有列"
                            disabled={autofillBusy === col.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              runAiAutofill(col.id);
                            }}
                          >
                            <Sparkles size={11} />
                          </button>
                        )}
                        <span>{col.name}</span>
                        {sortSpec?.direction === "asc" && <ArrowUp size={12} color="var(--accent)" />}
                        {sortSpec?.direction === "desc" && <ArrowDown size={12} color="var(--accent)" />}
                      </span>
                      <span
                        className="ln-col-resizer"
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          resizingRef.current = { colId: col.id, startX: e.clientX, startW: widthPx };
                        }}
                      />
                    </th>
                  );
                })}
                <th style={{ width: "118px", minWidth: "118px", whiteSpace: "nowrap" }}>筆記</th>
              </tr>
            </thead>
            <tbody>
              {(() => {
                // Place sub-items directly beneath their parent row (L35)
                const childrenByParent = new Map<string, DatabaseRow[]>();
                const rowIds = new Set(rows.map((r) => r.id));
                const topLevel: DatabaseRow[] = [];
                for (const r of rows) {
                  if (r.parent_row_id && rowIds.has(r.parent_row_id)) {
                    const list = childrenByParent.get(r.parent_row_id) || [];
                    list.push(r);
                    childrenByParent.set(r.parent_row_id, list);
                  } else {
                    topLevel.push(r);
                  }
                }
                const ordered: DatabaseRow[] = [];
                for (const parent of topLevel) {
                  ordered.push(parent);
                  if (!collapsedParents[parent.id]) {
                    const kids = childrenByParent.get(parent.id) || [];
                    ordered.push(...kids);
                  }
                }
                return ordered;
              })().map((row, rIdx) => (
                <tr key={row.id}>
                  <td className={`ln-grid-cell ln-meta ${freezeFirstCol ? "ln-db-sticky-id" : ""}`}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", whiteSpace: "nowrap" }}>
                      {(row.child_count || 0) > 0 && (
                        <button
                          type="button"
                          className="ob-icon-btn"
                          style={{ padding: "0 2px", fontSize: "12px", color: "var(--ink-primary)", lineHeight: 1 }}
                          title="折疊/展開子項目"
                          onClick={() =>
                            setCollapsedParents((prev) => ({ ...prev, [row.id]: !prev[row.id] }))
                          }
                        >
                          {collapsedParents[row.id] ? "▸" : "▾"}
                        </button>
                      )}
                      {row.parent_row_id && <CornerDownRight size={11} color="var(--ink-secondary)" />}
                      {row.id}
                    </span>
                  </td>
                  {columns.map((col, cIdx) => {
                    const isActive = activeCell.r === rIdx && activeCell.c === cIdx;
                    const inRange = rIdx >= rMin && rIdx <= rMax && cIdx >= cMin && cIdx <= cMax;
                    const inFill =
                      fillDrag &&
                      fillDrag.colIdx === cIdx &&
                      rIdx >= Math.min(fillDrag.startR, fillDrag.endR) &&
                      rIdx <= Math.max(fillDrag.startR, fillDrag.endR);
                    const isEditing = editingCell?.r === rIdx && editingCell?.c === cIdx;
                    const isDropdown = openDropdownCell?.r === rIdx && openDropdownCell?.c === cIdx;
                    const isSticky = freezeFirstCol && cIdx === 0;

                    const rawVal = row.cells[col.name] ?? "";
                    const displayVal =
                      col.type === "formula"
                        ? evaluateFormula(String(col.config?.expression || ""), row, rows)
                        : rawVal.startsWith("=")
                        ? evaluateFormula(rawVal, row, rows)
                        : rawVal;

                    const condClass = getConditionalClass(col, displayVal, row, columns, condFormatting);
                    const opts = getColumnOptions(col);

                    return (
                      <td
                        key={col.id}
                        role="gridcell"
                        className={`ln-grid-cell ${inRange || inFill ? "in-range" : ""} ${
                          isActive ? "active-cell" : ""
                        } ${isSticky ? "ln-db-sticky-col" : ""} ${condClass}`}
                        style={{ position: isSticky ? "sticky" : "relative" }}
                        onMouseEnter={() => {
                          if (fillDrag && fillDrag.colIdx === cIdx) {
                            setFillDrag({ ...fillDrag, endR: rIdx });
                          }
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (e.shiftKey) setRangeEnd({ r: rIdx, c: cIdx });
                          else {
                            setActiveCell({ r: rIdx, c: cIdx });
                            setRangeEnd({ r: rIdx, c: cIdx });
                          }
                          if ((col.type === "status" || col.type === "select") && !e.shiftKey) {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const spaceBelow = window.innerHeight - rect.bottom;
                            const top = spaceBelow < 180 ? Math.max(8, rect.top - 170) : rect.bottom + 4;
                            setOpenDropdownCell({ r: rIdx, c: cIdx, top, left: Math.max(8, rect.left) });
                            setCustomTagInput("");
                          } else {
                            setOpenDropdownCell(null);
                          }
                        }}
                        onDoubleClick={() => {
                          setOpenDropdownCell(null);
                          setEditingCell({
                            r: rIdx,
                            c: cIdx,
                            val: col.type === "formula" ? String(col.config?.expression || "") : rawVal,
                          });
                        }}
                      >
                        {isEditing ? (
                          <input
                            autoFocus
                            className="ob-block-input"
                            style={{ fontSize: "13px" }}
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
                            style={{ accentColor: "var(--accent)" }}
                            checked={rawVal.toLowerCase() === "true"}
                            onChange={(e) => patchCell(row.id, col.name, String(e.target.checked))}
                          />
                        ) : col.type === "status" || col.type === "select" ? (
                          <>
                            {displayVal ? (
                              <span className={`ln-tag-pill ${tagClassForValue(col, displayVal)}`}>
                                {displayVal}
                              </span>
                            ) : (
                              <span className="ln-meta" style={{ opacity: 0.45 }}>
                                選擇...
                              </span>
                            )}
                            {isDropdown && openDropdownCell && (
                              <div
                                className="ln-tag-dropdown"
                                style={{ top: `${openDropdownCell.top}px`, left: `${openDropdownCell.left}px` }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {opts.map((opt) => (
                                  <button
                                    key={opt.name}
                                    type="button"
                                    className="tt-menu-item"
                                    onClick={async () => {
                                      setOpenDropdownCell(null);
                                      await patchCell(row.id, col.name, opt.name);
                                    }}
                                  >
                                    <span className={`ln-tag-pill ${OPTION_COLOR_CLASS[opt.color] || "ln-tag-gray"}`}>
                                      {opt.name}
                                    </span>
                                  </button>
                                ))}
                                <input
                                  className="ln-input"
                                  style={{ fontSize: "11.5px", padding: "3px 6px", marginTop: "2px" }}
                                  placeholder="自訂標籤按 Enter..."
                                  value={customTagInput}
                                  onChange={(e) => setCustomTagInput(e.target.value)}
                                  onKeyDown={async (e) => {
                                    if (e.key === "Enter" && customTagInput.trim()) {
                                      e.preventDefault();
                                      const val = customTagInput.trim();
                                      setOpenDropdownCell(null);
                                      await patchCell(row.id, col.name, val);
                                    }
                                  }}
                                />
                              </div>
                            )}
                          </>
                        ) : col.type === "relation" ? (
                          <div
                            style={{ display: "flex", flexWrap: "wrap", gap: "4px", cursor: "pointer" }}
                            onClick={async (e) => {
                              e.stopPropagation();
                              const targetId = String(col.config?.target_db_id || "");
                              if (!targetId) return;
                              const rect = e.currentTarget.getBoundingClientRect();
                              try {
                                const res = await apiJson<{ items: Array<{ id: string; title: string }> }>(
                                  `/api/databases/${targetId}/relation-options`
                                );
                                const currentIds = rawVal
                                  .split(/[;,]/)
                                  .map((s) => s.trim())
                                  .filter(Boolean);
                                setRelationPicker({
                                  rowId: row.id,
                                  colName: col.name,
                                  targetDbId: targetId,
                                  options: res.items || [],
                                  selected: currentIds,
                                  top: Math.min(window.innerHeight - 220, rect.bottom + 4),
                                  left: Math.max(8, rect.left),
                                });
                              } catch {
                                // ignore
                              }
                            }}
                          >
                            {(row.relation_labels?.[col.name] || []).length > 0 ? (
                              (row.relation_labels?.[col.name] || []).map((rel) => (
                                <span key={rel.id} className="ln-tag-pill ln-tag-blue" style={{ fontSize: "11.5px" }}>
                                  ↗ {rel.title}
                                </span>
                              ))
                            ) : (
                              <span className="ln-meta" style={{ opacity: 0.5 }}>
                                點擊選擇關聯...
                              </span>
                            )}
                          </div>
                        ) : col.type === "rollup" ? (
                          <span style={{ fontFamily: "var(--font-mono)", fontWeight: 600, color: "var(--accent)" }}>
                            {displayVal || "0"}
                          </span>
                        ) : col.type === "ai_autofill" ? (
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
                              {displayVal || <span className="ln-meta" style={{ opacity: 0.5 }}>待生成</span>}
                            </span>
                            <button
                              type="button"
                              className="ln-btn ln-btn-ghost ln-btn-sm"
                              style={{ padding: "1px 5px", fontSize: "11px", flexShrink: 0 }}
                              title="使用 AI 自動生成此儲存格"
                              disabled={autofillBusy === `${col.id}:${row.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                runAiAutofill(col.id, row.id);
                              }}
                            >
                              <Sparkles size={11} color="var(--accent)" />
                            </button>
                          </div>
                        ) : col.type === "created_time" || col.type === "last_edited_time" ? (
                          <span className="ln-meta" style={{ fontFamily: "var(--font-mono)", fontSize: "11.5px" }}>
                            {displayVal ? displayVal.slice(0, 16).replace("T", " ") : "—"}
                          </span>
                        ) : col.type === "auto_id" ? (
                          <span style={{ fontFamily: "var(--font-mono)", fontWeight: 600, fontSize: "12px" }}>
                            {displayVal}
                          </span>
                        ) : col.type === "formula" || rawVal.startsWith("=") ? (
                          <span style={{ fontFamily: "var(--font-mono)", fontWeight: 500 }}>
                            {displayVal}
                          </span>
                        ) : (
                          <span style={{ paddingLeft: cIdx === 0 && row.parent_row_id ? "14px" : undefined }}>
                            {displayVal}
                          </span>
                        )}

                        {/* Sheets Fill-Handle Drag Square */}
                        {isActive && !isEditing && col.type !== "formula" && col.type !== "checkbox" && (
                          <span
                            className="ln-fill-handle"
                            title="向下拖曳自動填滿（尾數自動遞增）"
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              setFillDrag({ startR: rIdx, endR: rIdx, colIdx: cIdx });
                            }}
                          />
                        )}
                      </td>
                    );
                  })}
                  <td className="ln-grid-cell" style={{ whiteSpace: "nowrap", minWidth: "118px" }}>
                    <div style={{ display: "inline-flex", gap: "4px", flexWrap: "nowrap" }}>
                      <button
                        type="button"
                        className="ln-btn ln-btn-ghost ln-btn-sm"
                        onClick={() => openRowDetail(row.id)}
                      >
                        展開
                      </button>
                      {!row.parent_row_id && (
                        <button
                          type="button"
                          className="ln-btn ln-btn-ghost ln-btn-sm"
                          title="新增子項目 (Sub-item)"
                          onClick={() => addBlankRow(row.id)}
                        >
                          +子項
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className={`ln-meta ${freezeFirstCol ? "ln-db-sticky-id" : ""}`}>統計</td>
                {columns.map((col, cIdx) => {
                  const metric = summaryMetrics[col.id] || "none";
                  const isSticky = freezeFirstCol && cIdx === 0;
                  const summaryText =
                    col.type === "formula"
                      ? (() => {
                          const syntheticRows = rows.map((r) => ({
                            ...r,
                            cells: {
                              ...r.cells,
                              [col.name]: evaluateFormula(String(col.config?.expression || ""), r, rows),
                            },
                          }));
                          return computeColumnSummary(col.name, metric, syntheticRows);
                        })()
                      : computeColumnSummary(col.name, metric, rows);
                  return (
                    <td key={col.id} className={isSticky ? "ln-db-sticky-col" : ""}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
                        <span style={{ fontWeight: 600 }}>{summaryText}</span>
                        <select
                          aria-label={`${col.name} 統計方式`}
                          className="ln-select"
                          style={{ fontSize: "10.5px", padding: "1px 3px", border: "none", background: "transparent" }}
                          value={metric}
                          onChange={(e) =>
                            setSummaryMetrics((prev) => ({
                              ...prev,
                              [col.id]: e.target.value as SummaryMetric,
                            }))
                          }
                        >
                          <option value="none">無</option>
                          <option value="count">計數</option>
                          <option value="sum">加總</option>
                          <option value="avg">平均</option>
                          <option value="min">最小</option>
                          <option value="max">最大</option>
                          <option value="done_pct">完成%</option>
                        </select>
                      </div>
                    </td>
                  );
                })}
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {openRowId && (
        <aside className="ln-drawer" aria-label="Row Detail Drawer">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
            <span className="ln-meta">{openRowId}</span>
            <div style={{ display: "flex", gap: "6px" }}>
              <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" onClick={saveRowDetail}>
                儲存
              </button>
              <button type="button" className="ob-icon-btn" onClick={() => setOpenRowId(null)}>
                <X size={15} />
              </button>
            </div>
          </div>
          <input
            className="ob-title-input"
            style={{ fontSize: "22px" }}
            value={rowPageTitle}
            onChange={(e) => setRowPageTitle(e.target.value)}
          />
          <BlockEditor blocks={rowPageBlocks} onChange={setRowPageBlocks} />
        </aside>
      )}

      {relationPicker && (
        <div
          style={{
            position: "fixed",
            top: `${relationPicker.top}px`,
            left: `${relationPicker.left}px`,
            width: "240px",
            maxHeight: "220px",
            overflowY: "auto",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-strong)",
            borderRadius: "8px",
            boxShadow: "var(--shadow-pop)",
            padding: "8px",
            zIndex: 1100,
            display: "flex",
            flexDirection: "column",
            gap: "4px",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
            <span className="ln-meta" style={{ fontSize: "11px", fontWeight: 600 }}>選擇關聯項目</span>
            <button type="button" className="ob-icon-btn" onClick={() => setRelationPicker(null)}>
              <X size={12} />
            </button>
          </div>
          {relationPicker.options.length === 0 ? (
            <div className="ln-meta" style={{ fontSize: "11.5px" }}>目標資料庫尚無資料列</div>
          ) : (
            relationPicker.options.map((opt) => {
              const checked = relationPicker.selected.includes(opt.id);
              return (
                <label
                  key={opt.id}
                  style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12.5px", padding: "3px 4px", cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={async () => {
                      const nextSel = checked
                        ? relationPicker.selected.filter((x) => x !== opt.id)
                        : [...relationPicker.selected, opt.id];
                      setRelationPicker({ ...relationPicker, selected: nextSel });
                      await patchCell(relationPicker.rowId, relationPicker.colName, nextSel.join(";"));
                    }}
                  />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{opt.title}</span>
                </label>
              );
            })
          )}
        </div>
      )}

      {showAutomationsDrawer && (
        <AutomationsDrawer
          dbId={dbId}
          schema={schema}
          onClose={() => setShowAutomationsDrawer(false)}
          onRefresh={() => loadDb(activeViewId)}
        />
      )}

      {showTemplatesModal && (
        <RowTemplatesModal
          dbId={dbId}
          schema={schema}
          onClose={() => setShowTemplatesModal(false)}
          onCreateFromTemplate={(tplId) => addBlankRow(undefined, tplId)}
          onRefresh={() => loadDb(activeViewId)}
        />
      )}
    </div>
  );
}
