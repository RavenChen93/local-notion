import { useMemo, useState } from "react";
import {
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  GitBranch,
  LineChart,
  PieChart,
  Plus,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import {
  apiJson,
  DatabaseRow,
  DatabaseSchema,
  DbAutomationLog,
  DbAutomationRule,
  DbColumn,
  DbRowTemplate,
} from "../api";

const MUJI_CHART_COLORS = [
  "#7F0019", // MUJI crimson
  "#4B6B8A", // slate blue
  "#3E7052", // moss green
  "#A87B3A", // warm ochre
  "#7B5C8A", // muted plum
  "#8C7A6B", // warm taupe
  "#B5533C", // terracotta
  "#5D7A7A", // celadon
];

function parseDateSafe(raw: string | undefined): Date | null {
  if (!raw) return null;
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmtIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(d: Date, delta: number): Date {
  const next = new Date(d.getTime());
  next.setDate(next.getDate() + delta);
  return next;
}

function diffDays(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

// ---------------------------------------------------------------------------
// 1. Timeline / Gantt View with Task Dependencies (L36)
// ---------------------------------------------------------------------------

interface TimelineProps {
  dbId: string;
  schema: DatabaseSchema;
  rows: DatabaseRow[];
  onOpenRow: (rowId: string) => void;
  onRefresh: () => Promise<void>;
}

export function TimelineGanttView({
  dbId,
  schema,
  rows,
  onOpenRow,
  onRefresh,
}: TimelineProps) {
  const dateCols = schema.columns.filter((c) => c.type === "date");
  const startCol =
    dateCols.find((c) => /start|開始/i.test(c.name)) || dateCols[0] || null;
  const endCol =
    dateCols.find((c) => c.id !== startCol?.id && /end|due|結束|期限|截止/i.test(c.name)) ||
    dateCols[1] ||
    startCol;
  const statusCol = schema.columns.find((c) => c.type === "status" || c.type === "select");

  const [windowOffsetDays, setWindowOffsetDays] = useState(0);
  const [depEditorRowId, setDepEditorRowId] = useState<string | null>(null);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const timelineRange = useMemo(() => {
    const parsedDates: Date[] = [];
    for (const r of rows) {
      if (startCol) {
        const d1 = parseDateSafe(r.cells[startCol.name]);
        if (d1) parsedDates.push(d1);
      }
      if (endCol) {
        const d2 = parseDateSafe(r.cells[endCol.name]);
        if (d2) parsedDates.push(d2);
      }
    }
    const anchor =
      parsedDates.length > 0
        ? new Date(Math.min(...parsedDates.map((d) => d.getTime())))
        : addDays(today, -3);
    const start = addDays(anchor, windowOffsetDays - 2);
    const totalDays = 28;
    const days: Date[] = [];
    for (let i = 0; i < totalDays; i++) {
      days.push(addDays(start, i));
    }
    return { start, totalDays, days };
  }, [rows, startCol, endCol, today, windowOffsetDays]);

  const DAY_W = 34;
  const ROW_H = 42;
  const LABEL_W = 210;

  const shiftRowDate = async (row: DatabaseRow, deltaDays: number) => {
    if (!startCol) return;
    setBusyRowId(row.id);
    try {
      const sDate = parseDateSafe(row.cells[startCol.name]) || today;
      const updates: Record<string, string> = {
        [startCol.name]: fmtIsoDate(addDays(sDate, deltaDays)),
      };
      if (endCol && endCol.id !== startCol.id) {
        const eDate = parseDateSafe(row.cells[endCol.name]) || addDays(sDate, 3);
        updates[endCol.name] = fmtIsoDate(addDays(eDate, deltaDays));
      }
      await apiJson(`/api/databases/${dbId}/rows/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ cells: updates }),
      });
      await onRefresh();
    } finally {
      setBusyRowId(null);
    }
  };

  const toggleDependency = async (row: DatabaseRow, depId: string) => {
    const current = new Set(row.depends_on || []);
    if (current.has(depId)) current.delete(depId);
    else current.add(depId);
    await apiJson(`/api/databases/${dbId}/rows/${row.id}`, {
      method: "PATCH",
      body: JSON.stringify({ depends_on: Array.from(current) }),
    });
    await onRefresh();
  };

  if (!startCol) {
    return (
      <div className="ln-panel" style={{ padding: "24px", textAlign: "center" }}>
        <div style={{ fontWeight: 600, marginBottom: "6px" }}>需要至少一個「日期」欄位才能顯示甘特圖</div>
        <div className="ln-meta">請點擊上方「新增欄位」加入日期欄位（如：開始日 / 截止日）。</div>
      </div>
    );
  }

  // Compute bar coordinates for each row to draw dependency arrows
  const barCoords = new Map<string, { x1: number; x2: number; y: number }>();
  const bars = rows.map((row, idx) => {
    const sRaw = parseDateSafe(row.cells[startCol.name]);
    const eRaw = endCol ? parseDateSafe(row.cells[endCol.name]) : null;
    const effStart = sRaw || eRaw || today;
    const effEnd =
      eRaw && eRaw >= effStart ? eRaw : addDays(effStart, sRaw && endCol && endCol.id === startCol.id ? 2 : 3);
    const startOffset = diffDays(timelineRange.start, effStart);
    const spanDays = Math.max(1, diffDays(effStart, effEnd) + 1);
    const x1 = startOffset * DAY_W;
    const width = Math.max(DAY_W, spanDays * DAY_W - 4);
    const y = idx * ROW_H + ROW_H / 2;
    barCoords.set(row.id, { x1, x2: x1 + width, y });
    const statusVal = statusCol ? (row.cells[statusCol.name] || "").toLowerCase() : "";
    let barColor = "#4B6B8A";
    if (["done", "已完成", "完成"].includes(statusVal)) barColor = "#3E7052";
    else if (["blocked", "逾期", "延遲"].includes(statusVal)) barColor = "#7F0019";
    else if (["in progress", "進行中"].includes(statusVal)) barColor = "#A87B3A";
    return { row, idx, effStart, effEnd, x1, width, y, barColor, hasDate: Boolean(sRaw || eRaw) };
  });

  const todayOffset = diffDays(timelineRange.start, today);
  const gridWidth = timelineRange.totalDays * DAY_W;

  return (
    <div className="ln-panel" style={{ padding: "12px", overflow: "hidden" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "10px",
          flexWrap: "wrap",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <strong style={{ fontSize: "13.5px" }}>甘特圖時間軸（Timeline）</strong>
          <span className="ln-meta">
            依據：{startCol.name}
            {endCol && endCol.id !== startCol.id ? ` → ${endCol.name}` : ""}
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            onClick={() => setWindowOffsetDays((d) => d - 7)}
          >
            <ChevronLeft size={13} /> 前一週
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            onClick={() => setWindowOffsetDays(0)}
          >
            回到起點
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            onClick={() => setWindowOffsetDays((d) => d + 7)}
          >
            後一週 <ChevronRight size={13} />
          </button>
        </div>
      </div>

      <div style={{ overflowX: "auto", border: "1px solid var(--border-subtle)", borderRadius: "6px" }}>
        <div style={{ minWidth: `${LABEL_W + gridWidth}px`, position: "relative" }}>
          {/* Header Row */}
          <div
            style={{
              display: "flex",
              borderBottom: "1px solid var(--border-subtle)",
              background: "var(--bg-surface)",
              height: "34px",
              alignItems: "center",
            }}
          >
            <div
              style={{
                width: `${LABEL_W}px`,
                flexShrink: 0,
                padding: "0 10px",
                fontSize: "11.5px",
                fontWeight: 600,
                color: "var(--ink-muted)",
                borderRight: "1px solid var(--border-subtle)",
              }}
            >
              任務 / 依賴關係
            </div>
            <div style={{ display: "flex", width: `${gridWidth}px` }}>
              {timelineRange.days.map((d, i) => {
                const isToday = diffDays(d, today) === 0;
                const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                return (
                  <div
                    key={i}
                    style={{
                      width: `${DAY_W}px`,
                      flexShrink: 0,
                      textAlign: "center",
                      fontSize: "10.5px",
                      fontWeight: isToday ? 700 : 400,
                      color: isToday ? "var(--accent)" : "var(--ink-muted)",
                      background: isWeekend ? "rgba(0,0,0,0.025)" : "transparent",
                      borderRight: "1px solid var(--border-subtle)",
                      lineHeight: "34px",
                    }}
                  >
                    {d.getDate() === 1 || i === 0 ? `${d.getMonth() + 1}/${d.getDate()}` : d.getDate()}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Body Rows + SVG Dependency Overlay */}
          <div style={{ display: "flex", position: "relative" }}>
            {/* Left Task Labels */}
            <div style={{ width: `${LABEL_W}px`, flexShrink: 0, borderRight: "1px solid var(--border-subtle)" }}>
              {bars.map(({ row }) => (
                <div
                  key={row.id}
                  style={{
                    height: `${ROW_H}px`,
                    padding: "0 8px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "4px",
                    borderBottom: "1px solid var(--border-subtle)",
                    fontSize: "12.5px",
                  }}
                >
                  <button
                    type="button"
                    className="ln-btn ln-btn-ghost ln-btn-sm"
                    style={{
                      padding: "2px 4px",
                      textAlign: "left",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      flex: 1,
                      minWidth: 0,
                    }}
                    onClick={() => onOpenRow(row.id)}
                  >
                    {row.parent_row_id ? "↳ " : ""}
                    {row.title}
                  </button>
                  <button
                    type="button"
                    className="ln-btn ln-btn-ghost ln-btn-sm"
                    title="設定前置依賴任務"
                    style={{
                      padding: "2px 5px",
                      color: (row.depends_on || []).length > 0 ? "var(--accent)" : "var(--ink-muted)",
                    }}
                    onClick={() =>
                      setDepEditorRowId((prev) => (prev === row.id ? null : row.id))
                    }
                  >
                    <GitBranch size={12} />
                    {(row.depends_on || []).length > 0 && (
                      <span style={{ fontSize: "10px", marginLeft: "2px" }}>
                        {(row.depends_on || []).length}
                      </span>
                    )}
                  </button>
                </div>
              ))}
            </div>

            {/* Right Gantt Canvas */}
            <div
              style={{
                position: "relative",
                width: `${gridWidth}px`,
                height: `${Math.max(rows.length, 1) * ROW_H}px`,
              }}
            >
              {/* Today vertical indicator */}
              {todayOffset >= 0 && todayOffset < timelineRange.totalDays && (
                <div
                  style={{
                    position: "absolute",
                    left: `${todayOffset * DAY_W + DAY_W / 2}px`,
                    top: 0,
                    bottom: 0,
                    width: "1.5px",
                    background: "var(--accent)",
                    opacity: 0.45,
                    pointerEvents: "none",
                    zIndex: 1,
                  }}
                />
              )}

              {/* Dependency Connectors SVG */}
              <svg
                width={gridWidth}
                height={Math.max(rows.length, 1) * ROW_H}
                style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 2 }}
              >
                <defs>
                  <marker
                    id="gantt-arrow"
                    markerWidth="6"
                    markerHeight="6"
                    refX="5"
                    refY="3"
                    orient="auto"
                  >
                    <path d="M0,0 L6,3 L0,6 Z" fill="#7F0019" />
                  </marker>
                </defs>
                {rows.map((row) =>
                  (row.depends_on || []).map((depId) => {
                    const from = barCoords.get(depId);
                    const to = barCoords.get(row.id);
                    if (!from || !to) return null;
                    const midX = Math.max(from.x2 + 8, to.x1 - 10);
                    const dPath = `M ${from.x2} ${from.y} L ${midX} ${from.y} L ${midX} ${to.y} L ${to.x1 - 2} ${to.y}`;
                    return (
                      <path
                        key={`${depId}-${row.id}`}
                        d={dPath}
                        fill="none"
                        stroke="#7F0019"
                        strokeWidth="1.4"
                        strokeDasharray="3 2"
                        markerEnd="url(#gantt-arrow)"
                        opacity={0.75}
                      />
                    );
                  })
                )}
              </svg>

              {/* Task Bars */}
              {bars.map(({ row, idx, x1, width, barColor, effStart, effEnd, hasDate }) => (
                <div
                  key={row.id}
                  style={{
                    position: "absolute",
                    top: `${idx * ROW_H}px`,
                    left: 0,
                    right: 0,
                    height: `${ROW_H}px`,
                    borderBottom: "1px solid var(--border-subtle)",
                  }}
                >
                  <div
                    style={{
                      position: "absolute",
                      left: `${Math.max(2, x1)}px`,
                      top: "7px",
                      width: `${Math.max(88, width)}px`,
                      height: "27px",
                      borderRadius: "5px",
                      background: hasDate ? barColor : "var(--bg-surface)",
                      color: hasDate ? "#fff" : "var(--ink-muted)",
                      border: hasDate ? "none" : "1px dashed var(--border-strong)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "0 6px",
                      fontSize: "11.5px",
                      zIndex: 3,
                      boxShadow: "0 1px 2px rgba(0,0,0,0.08)",
                    }}
                    title={`${row.title} (${fmtIsoDate(effStart)} ~ ${fmtIsoDate(effEnd)})`}
                  >
                    <button
                      type="button"
                      disabled={busyRowId === row.id}
                      onClick={() => shiftRowDate(row, -1)}
                      title="提前 1 天"
                      style={{
                        background: "transparent",
                        border: "none",
                        color: "inherit",
                        cursor: "pointer",
                        padding: "0 2px",
                        fontSize: "11px",
                      }}
                    >
                      ‹
                    </button>
                    <span
                      onClick={() => onOpenRow(row.id)}
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        cursor: "pointer",
                        flex: 1,
                        textAlign: "center",
                      }}
                    >
                      {row.title}
                    </span>
                    <button
                      type="button"
                      disabled={busyRowId === row.id}
                      onClick={() => shiftRowDate(row, 1)}
                      title="順延 1 天"
                      style={{
                        background: "transparent",
                        border: "none",
                        color: "inherit",
                        cursor: "pointer",
                        padding: "0 2px",
                        fontSize: "11px",
                      }}
                    >
                      ›
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Inline Dependency Picker */}
      {depEditorRowId && (
        <div
          style={{
            marginTop: "10px",
            padding: "10px 12px",
            borderRadius: "6px",
            background: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
            <strong style={{ fontSize: "12.5px" }}>
              設定前置依賴任務：{rows.find((r) => r.id === depEditorRowId)?.title}
            </strong>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setDepEditorRowId(null)}>
              <X size={13} />
            </button>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {rows
              .filter((r) => r.id !== depEditorRowId)
              .map((candidate) => {
                const targetRow = rows.find((r) => r.id === depEditorRowId)!;
                const active = (targetRow.depends_on || []).includes(candidate.id);
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    className={`ln-btn ln-btn-sm ${active ? "ln-btn-primary" : ""}`}
                    onClick={() => toggleDependency(targetRow, candidate.id)}
                  >
                    {active ? "✓ " : "+ "}
                    {candidate.title}
                  </button>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Chart View — Bar / Line / Pie (Tufte-clean SVG in MUJI Palette) (L37)
// ---------------------------------------------------------------------------

interface ChartProps {
  schema: DatabaseSchema;
  rows: DatabaseRow[];
}

export function DatabaseChartView({ schema, rows }: ChartProps) {
  const defaultGroupCol =
    schema.columns.find((c) => c.type === "status" || c.type === "select")?.name ||
    schema.columns[0]?.name ||
    "";
  const numericCols = schema.columns.filter((c) => c.type === "number" || c.type === "formula");

  const [chartType, setChartType] = useState<"bar" | "line" | "pie">("bar");
  const [groupColName, setGroupColName] = useState(defaultGroupCol);
  const [metric, setMetric] = useState<"count" | "sum" | "avg">("count");
  const [valueColName, setValueColName] = useState(numericCols[0]?.name || "");

  const series = useMemo(() => {
    const buckets = new Map<string, number[]>();
    for (const r of rows) {
      const key = (r.cells[groupColName] || "").trim() || "(未分類)";
      if (!buckets.has(key)) buckets.set(key, []);
      if (metric === "count") {
        buckets.get(key)!.push(1);
      } else {
        const raw = Number((r.cells[valueColName] || "").replace(/,/g, "").replace(/%$/, ""));
        buckets.get(key)!.push(Number.isFinite(raw) ? raw : 0);
      }
    }
    const items = Array.from(buckets.entries()).map(([label, vals], idx) => {
      let value = vals.length;
      if (metric === "sum") value = vals.reduce((a, b) => a + b, 0);
      else if (metric === "avg") value = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      return {
        label,
        value: Math.round(value * 100) / 100,
        color: MUJI_CHART_COLORS[idx % MUJI_CHART_COLORS.length],
      };
    });
    return items;
  }, [rows, groupColName, metric, valueColName]);

  const totalValue = series.reduce((acc, s) => acc + s.value, 0);
  const maxVal = Math.max(1, ...series.map((s) => s.value));

  return (
    <div className="ln-panel" style={{ padding: "16px" }}>
      {/* Controls */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "10px",
          marginBottom: "16px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <button
            type="button"
            className={`ln-btn ln-btn-sm ${chartType === "bar" ? "ln-btn-primary" : ""}`}
            onClick={() => setChartType("bar")}
          >
            <BarChart3 size={13} /> 長條圖
          </button>
          <button
            type="button"
            className={`ln-btn ln-btn-sm ${chartType === "line" ? "ln-btn-primary" : ""}`}
            onClick={() => setChartType("line")}
          >
            <LineChart size={13} /> 折線圖
          </button>
          <button
            type="button"
            className={`ln-btn ln-btn-sm ${chartType === "pie" ? "ln-btn-primary" : ""}`}
            onClick={() => setChartType("pie")}
          >
            <PieChart size={13} /> 圓餅圖
          </button>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <label className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
            分組欄位
            <select
              className="ln-select"
              style={{ fontSize: "12px", padding: "3px 6px" }}
              value={groupColName}
              onChange={(e) => setGroupColName(e.target.value)}
            >
              {schema.columns.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
            統計方式
            <select
              className="ln-select"
              style={{ fontSize: "12px", padding: "3px 6px" }}
              value={metric}
              onChange={(e) => setMetric(e.target.value as "count" | "sum" | "avg")}
            >
              <option value="count">筆數（Count）</option>
              {numericCols.length > 0 && <option value="sum">加總（Sum）</option>}
              {numericCols.length > 0 && <option value="avg">平均（Average）</option>}
            </select>
          </label>
          {metric !== "count" && numericCols.length > 0 && (
            <select
              className="ln-select"
              style={{ fontSize: "12px", padding: "3px 6px" }}
              value={valueColName}
              onChange={(e) => setValueColName(e.target.value)}
            >
              {numericCols.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {series.length === 0 ? (
        <div className="ln-meta" style={{ textAlign: "center", padding: "32px" }}>
          目前沒有資料可繪製圖表。
        </div>
      ) : chartType === "bar" ? (
        <svg viewBox="0 0 640 280" style={{ width: "100%", maxWidth: "760px", height: "auto", display: "block", margin: "0 auto" }}>
          <line x1="40" y1="230" x2="610" y2="230" stroke="var(--border-strong)" strokeWidth="1" />
          {series.map((s, i) => {
            const slotW = 550 / Math.max(series.length, 1);
            const barW = Math.min(56, slotW * 0.58);
            const x = 48 + i * slotW + (slotW - barW) / 2;
            const h = Math.max(4, (s.value / maxVal) * 185);
            const y = 230 - h;
            return (
              <g key={s.label}>
                <rect x={x} y={y} width={barW} height={h} rx="4" fill={s.color} opacity={0.9} />
                <text
                  x={x + barW / 2}
                  y={y - 7}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="600"
                  fill="var(--ink-primary)"
                >
                  {s.value}
                </text>
                <text
                  x={x + barW / 2}
                  y={250}
                  textAnchor="middle"
                  fontSize="11.5"
                  fill="var(--ink-muted)"
                >
                  {s.label.length > 16 ? `${s.label.slice(0, 15)}…` : s.label}
                </text>
              </g>
            );
          })}
        </svg>
      ) : chartType === "line" ? (
        <svg viewBox="0 0 640 280" style={{ width: "100%", maxWidth: "760px", height: "auto", display: "block", margin: "0 auto" }}>
          <line x1="40" y1="230" x2="610" y2="230" stroke="var(--border-strong)" strokeWidth="1" />
          {(() => {
            const pts = series.map((s, i) => {
              const step = series.length > 1 ? 520 / (series.length - 1) : 0;
              const x = series.length > 1 ? 60 + i * step : 320;
              const y = 224 - (s.value / maxVal) * 175;
              return { ...s, x, y };
            });
            const poly = pts.map((p) => `${p.x},${p.y}`).join(" ");
            return (
              <>
                <polyline
                  fill="none"
                  stroke="#7F0019"
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                  points={poly}
                />
                {pts.map((p) => (
                  <g key={p.label}>
                    <circle cx={p.x} cy={p.y} r="4.5" fill="#7F0019" stroke="var(--bg-elevated)" strokeWidth="2" />
                    <text
                      x={p.x}
                      y={p.y - 10}
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="600"
                      fill="var(--ink-primary)"
                    >
                      {p.value}
                    </text>
                    <text x={p.x} y={250} textAnchor="middle" fontSize="11.5" fill="var(--ink-muted)">
                      {p.label.length > 16 ? `${p.label.slice(0, 15)}…` : p.label}
                    </text>
                  </g>
                ))}
              </>
            );
          })()}
        </svg>
      ) : (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "32px",
            flexWrap: "wrap",
            padding: "8px 0",
          }}
        >
          <svg viewBox="0 0 220 220" width="210" height="210">
            {(() => {
              let startAngle = -Math.PI / 2;
              const r = 82;
              const cx = 110;
              const cy = 110;
              return series.map((s) => {
                const frac = totalValue > 0 ? s.value / totalValue : 0;
                const angle = frac * Math.PI * 2;
                const endAngle = startAngle + angle;
                if (frac >= 0.999) {
                  return (
                    <circle
                      key={s.label}
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill="none"
                      stroke={s.color}
                      strokeWidth="30"
                    />
                  );
                }
                const x1 = cx + r * Math.cos(startAngle);
                const y1 = cy + r * Math.sin(startAngle);
                const x2 = cx + r * Math.cos(endAngle);
                const y2 = cy + r * Math.sin(endAngle);
                const largeArc = angle > Math.PI ? 1 : 0;
                const d = `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2}`;
                startAngle = endAngle;
                return (
                  <path
                    key={s.label}
                    d={d}
                    fill="none"
                    stroke={s.color}
                    strokeWidth="30"
                  />
                );
              });
            })()}
            <text x="110" y="106" textAnchor="middle" fontSize="22" fontWeight="700" fill="var(--ink-primary)">
              {Math.round(totalValue * 100) / 100}
            </text>
            <text x="110" y="126" textAnchor="middle" fontSize="11" fill="var(--ink-muted)">
              總計
            </text>
          </svg>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: "180px" }}>
            {series.map((s) => {
              const pct = totalValue > 0 ? Math.round((s.value / totalValue) * 100) : 0;
              return (
                <div key={s.label} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", fontSize: "13px" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                    <span
                      style={{
                        width: "10px",
                        height: "10px",
                        borderRadius: "2px",
                        background: s.color,
                        display: "inline-block",
                      }}
                    />
                    {s.label}
                  </span>
                  <span style={{ fontWeight: 600 }}>
                    {s.value} <span className="ln-meta">({pct}%)</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Form View for Quick Data Entry (L38)
// ---------------------------------------------------------------------------

interface FormViewProps {
  dbId: string;
  schema: DatabaseSchema;
  onSubmitted: () => Promise<void>;
  onSwitchToTable: () => void;
}

const READONLY_COL_TYPES = new Set(["formula", "rollup", "created_time", "last_edited_time", "auto_id"]);

export function DatabaseFormView({
  dbId,
  schema,
  onSubmitted,
  onSwitchToTable,
}: FormViewProps) {
  const editableCols = schema.columns.filter((c) => !READONLY_COL_TYPES.has(c.type));
  const templates = schema.row_templates || [];

  const [values, setValues] = useState<Record<string, string>>({});
  const [noteBody, setNoteBody] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const applyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (tpl) {
      setValues((prev) => ({ ...prev, ...(tpl.default_cells || {}) }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const blocks = noteBody.trim()
        ? [
            {
              id: `blk_${Date.now()}`,
              type: "paragraph",
              props: {},
              content: [{ type: "text", text: noteBody.trim() }],
              children: [],
            },
          ]
        : undefined;
      const created = await apiJson<{ id: string }>(`/api/databases/${dbId}/rows`, {
        method: "POST",
        body: JSON.stringify({
          cells: values,
          blocks,
          template_id: selectedTemplateId || undefined,
        }),
      });
      setSubmittedId(created.id);
      setValues({});
      setNoteBody("");
      await onSubmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失敗");
    } finally {
      setSubmitting(false);
    }
  };

  const getOpts = (col: DbColumn): string[] => {
    if (col.type === "status") {
      const groups = col.config?.groups || {};
      const out: string[] = [];
      for (const arr of Object.values(groups)) {
        if (Array.isArray(arr)) {
          for (const o of arr as any[]) if (o?.name) out.push(String(o.name));
        }
      }
      return out.length ? out : ["Todo", "In Progress", "Done"];
    }
    if (col.type === "select" || col.type === "multi_select") {
      return (col.config?.options || []).map((o: any) => String(o.name));
    }
    return [];
  };

  return (
    <div style={{ maxWidth: "600px", margin: "12px auto" }} className="ln-panel">
      <div style={{ padding: "20px 24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
          <div>
            <h3 style={{ margin: 0, fontSize: "18px" }}>{schema.name} — 快速填報表單</h3>
            <div className="ln-meta">填寫後直接新增一筆資料列至本機資料庫</div>
          </div>
          {templates.length > 0 && (
            <select
              className="ln-select"
              style={{ fontSize: "12px" }}
              value={selectedTemplateId}
              onChange={(e) => applyTemplate(e.target.value)}
            >
              <option value="">套用列範本（選填）</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.icon} {t.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {submittedId && (
          <div
            className="ln-badge ln-badge-ok"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "10px 12px",
              marginBottom: "14px",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <CheckCircle2 size={15} /> 已成功新增資料列 <strong>{submittedId}</strong>
            </span>
            <button type="button" className="ln-btn ln-btn-sm" onClick={onSwitchToTable}>
              前往表格檢視
            </button>
          </div>
        )}

        {error && (
          <div className="ln-badge ln-badge-error" style={{ padding: "8px 12px", marginBottom: "12px" }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {editableCols.map((col, idx) => {
            const val = values[col.name] || "";
            const opts = getOpts(col);
            return (
              <label key={col.id} style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px" }}>
                <span style={{ fontWeight: 600 }}>
                  {col.name}
                  {idx === 0 && <span style={{ color: "var(--accent)", marginLeft: "4px" }}>*</span>}
                </span>
                {col.type === "checkbox" ? (
                  <input
                    type="checkbox"
                    checked={val === "true"}
                    onChange={(e) =>
                      setValues((prev) => ({ ...prev, [col.name]: e.target.checked ? "true" : "false" }))
                    }
                    style={{ width: "16px", height: "16px" }}
                  />
                ) : col.type === "date" ? (
                  <input
                    type="date"
                    className="ln-input"
                    value={val}
                    onChange={(e) => setValues((prev) => ({ ...prev, [col.name]: e.target.value }))}
                  />
                ) : col.type === "number" ? (
                  <input
                    type="number"
                    step="any"
                    className="ln-input"
                    value={val}
                    onChange={(e) => setValues((prev) => ({ ...prev, [col.name]: e.target.value }))}
                  />
                ) : (col.type === "status" || col.type === "select") && opts.length > 0 ? (
                  <select
                    className="ln-select"
                    value={val}
                    onChange={(e) => setValues((prev) => ({ ...prev, [col.name]: e.target.value }))}
                  >
                    <option value="">請選擇...</option>
                    {opts.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    required={idx === 0}
                    className="ln-input"
                    placeholder={`輸入 ${col.name}...`}
                    value={val}
                    onChange={(e) => setValues((prev) => ({ ...prev, [col.name]: e.target.value }))}
                  />
                )}
              </label>
            );
          })}

          <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "13px" }}>
            <span style={{ fontWeight: 600 }}>詳細說明（寫入列筆記頁面）</span>
            <textarea
              className="ln-input"
              rows={3}
              placeholder="選填：補充背景脈絡或備忘..."
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
            />
          </label>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "4px" }}>
            <button
              type="button"
              className="ln-btn ln-btn-ghost"
              onClick={() => {
                setValues({});
                setNoteBody("");
                setSubmittedId(null);
              }}
            >
              清空重填
            </button>
            <button type="submit" className="ln-btn ln-btn-primary" disabled={submitting}>
              <FilePlus2 size={14} /> {submitting ? "送出中..." : "送出並新增資料列"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Database Automations Drawer (L39)
// ---------------------------------------------------------------------------

interface AutomationsDrawerProps {
  dbId: string;
  schema: DatabaseSchema;
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

export function AutomationsDrawer({
  dbId,
  schema,
  onClose,
  onRefresh,
}: AutomationsDrawerProps) {
  const rules: DbAutomationRule[] = schema.automations || [];
  const logs: DbAutomationLog[] = schema.automation_logs || [];

  const [name, setName] = useState("");
  const [triggerType, setTriggerType] = useState<"property_changed" | "row_created">("property_changed");
  const [triggerCol, setTriggerCol] = useState(
    schema.columns.find((c) => c.type === "status")?.name || schema.columns[0]?.name || ""
  );
  const [triggerVal, setTriggerVal] = useState("Done");
  const [actionType, setActionType] = useState<"set_property" | "append_note" | "run_ai_autofill">("append_note");
  const [actionCol, setActionCol] = useState(schema.columns[0]?.name || "");
  const [actionVal, setActionVal] = useState("已完成並記錄追蹤");
  const [saving, setSaving] = useState(false);

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const action_config =
        actionType === "append_note"
          ? { text: actionVal }
          : { column: actionCol, value: actionVal };
      await apiJson(`/api/databases/${dbId}/automations`, {
        method: "POST",
        body: JSON.stringify({
          name: name.trim() || `當 ${triggerCol} 變更時執行`,
          enabled: true,
          trigger_type: triggerType,
          trigger_column: triggerCol,
          trigger_value: triggerVal,
          action_type: actionType,
          action_config,
        }),
      });
      setName("");
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const toggleRule = async (rule: DbAutomationRule) => {
    await apiJson(`/api/databases/${dbId}/automations`, {
      method: "POST",
      body: JSON.stringify({ ...rule, enabled: !rule.enabled }),
    });
    await onRefresh();
  };

  const removeRule = async (ruleId: string) => {
    await apiJson(`/api/databases/${dbId}/automations/${ruleId}`, { method: "DELETE" });
    await onRefresh();
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(24, 21, 18, 0.32)",
        zIndex: 1200,
      }}
      onClick={onClose}
    >
      <div
        className="ln-drawer"
        style={{ width: "440px", maxWidth: "92vw", padding: "18px 20px", overflowY: "auto", zIndex: 1201 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
          <strong style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "15px" }}>
            <Zap size={15} color="var(--accent)" /> 資料庫自動化規則
          </strong>
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {/* New Rule Form */}
        <form
          onSubmit={createRule}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "8px",
            padding: "12px",
            borderRadius: "8px",
            background: "var(--bg-surface)",
            marginBottom: "16px",
          }}
        >
          <div style={{ fontWeight: 600, fontSize: "12.5px" }}>新增規則</div>
          <input
            className="ln-input"
            placeholder="規則名稱（例如：完成時自動寫入日誌）"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
            <select
              className="ln-select"
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as any)}
            >
              <option value="property_changed">當欄位變更時</option>
              <option value="row_created">當新增資料列時</option>
            </select>
            <select
              className="ln-select"
              value={triggerCol}
              onChange={(e) => setTriggerCol(e.target.value)}
            >
              {schema.columns.map((c) => (
                <option key={c.id} value={c.name}>
                  欄位：{c.name}
                </option>
              ))}
            </select>
          </div>
          <input
            className="ln-input"
            placeholder="觸發條件值（留空表示任何變更皆觸發，例如：Done）"
            value={triggerVal}
            onChange={(e) => setTriggerVal(e.target.value)}
          />
          <select
            className="ln-select"
            value={actionType}
            onChange={(e) => setActionType(e.target.value as any)}
          >
            <option value="append_note">動作：自動追加紀錄到列筆記</option>
            <option value="set_property">動作：自動設定欄位值（可用 {"{{today}}"}）</option>
            <option value="run_ai_autofill">動作：執行 AI Autofill 生成</option>
          </select>
          {actionType !== "append_note" && (
            <select
              className="ln-select"
              value={actionCol}
              onChange={(e) => setActionCol(e.target.value)}
            >
              {schema.columns.map((c) => (
                <option key={c.id} value={c.name}>
                  目標欄位：{c.name}
                </option>
              ))}
            </select>
          )}
          {actionType !== "run_ai_autofill" && (
            <input
              className="ln-input"
              placeholder={actionType === "append_note" ? "要追加的備忘文字..." : "設定值（例如：{{today}} 或 高優先）"}
              value={actionVal}
              onChange={(e) => setActionVal(e.target.value)}
            />
          )}
          <button type="submit" className="ln-btn ln-btn-primary ln-btn-sm" disabled={saving}>
            <Plus size={13} /> 建立自動化規則
          </button>
        </form>

        {/* Active Rules */}
        <div style={{ marginBottom: "16px" }}>
          <div className="ln-meta" style={{ fontWeight: 600, marginBottom: "6px" }}>
            現有規則（{rules.length}）
          </div>
          {rules.length === 0 ? (
            <div className="ln-meta">尚未設定任何自動化規則。</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {rules.map((r) => (
                <div
                  key={r.id}
                  style={{
                    padding: "10px",
                    borderRadius: "6px",
                    border: "1px solid var(--border-subtle)",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: "13px" }}>{r.name}</div>
                    <div className="ln-meta" style={{ fontSize: "11.5px" }}>
                      {r.trigger_type === "row_created" ? "新增列" : `${r.trigger_column} = ${r.trigger_value || "*"}`} →{" "}
                      {r.action_type}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={() => toggleRule(r)}
                      title="啟用/停用"
                    />
                    <button
                      type="button"
                      className="ln-btn ln-btn-ghost ln-btn-sm"
                      onClick={() => removeRule(r.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Execution Logs */}
        {logs.length > 0 && (
          <div>
            <div className="ln-meta" style={{ fontWeight: 600, marginBottom: "6px" }}>
              最近執行紀錄（{logs.length}）
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {logs.slice(0, 8).map((l) => (
                <div
                  key={l.id}
                  style={{
                    fontSize: "11.5px",
                    padding: "6px 8px",
                    borderRadius: "5px",
                    background: "var(--bg-surface)",
                  }}
                >
                  <strong>{l.rule_name}</strong> · {l.row_id} — {l.detail}
                  <div className="ln-meta" style={{ fontSize: "10.5px" }}>
                    {l.timestamp.slice(0, 19).replace("T", " ")}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Row Templates Modal (L35)
// ---------------------------------------------------------------------------

interface RowTemplatesModalProps {
  dbId: string;
  schema: DatabaseSchema;
  onClose: () => void;
  onCreateFromTemplate: (templateId: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}

export function RowTemplatesModal({
  dbId,
  schema,
  onClose,
  onCreateFromTemplate,
  onRefresh,
}: RowTemplatesModalProps) {
  const templates: DbRowTemplate[] = schema.row_templates || [];
  const [tplName, setTplName] = useState("");
  const [tplIcon, setTplIcon] = useState("📋");
  const [defaultTitle, setDefaultTitle] = useState("");
  const [defaultStatus, setDefaultStatus] = useState("Todo");
  const [bodyNote, setBodyNote] = useState("## 目標與驗收條件\n- [ ] 確認需求規格");
  const [saving, setSaving] = useState(false);

  const titleCol = schema.columns[0]?.name || "Title";
  const statusCol = schema.columns.find((c) => c.type === "status")?.name;

  const saveNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim()) return;
    setSaving(true);
    try {
      const default_cells: Record<string, string> = {};
      if (defaultTitle.trim()) default_cells[titleCol] = defaultTitle.trim();
      if (statusCol && defaultStatus) default_cells[statusCol] = defaultStatus;
      const blocks = bodyNote
        .split("\n")
        .filter((ln) => ln.trim())
        .map((ln, idx) => ({
          id: `tplblk_${Date.now()}_${idx}`,
          type: ln.startsWith("## ") ? "heading_2" : ln.startsWith("- [ ] ") ? "to_do" : "paragraph",
          props: ln.startsWith("- [ ] ") ? { checked: false } : {},
          content: [{ type: "text", text: ln.replace(/^##\s+|^- \[ \]\s+/, "") }],
          children: [],
        }));
      await apiJson(`/api/databases/${dbId}/templates`, {
        method: "POST",
        body: JSON.stringify({
          name: tplName.trim(),
          icon: tplIcon || "📋",
          default_cells,
          blocks,
        }),
      });
      setTplName("");
      setDefaultTitle("");
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(24, 21, 18, 0.36)",
        zIndex: 1200,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
      }}
      onClick={onClose}
    >
      <div
        className="ln-panel"
        style={{
          width: "480px",
          maxWidth: "92vw",
          padding: "18px 20px",
          maxHeight: "82vh",
          overflowY: "auto",
          background: "var(--bg-elevated)",
          border: "1px solid var(--border-strong)",
          borderRadius: "10px",
          boxShadow: "0 18px 44px rgba(0, 0, 0, 0.24)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <strong style={{ fontSize: "15px" }}>資料庫列範本（Row Templates）</strong>
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {templates.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "16px" }}>
            {templates.map((t) => (
              <div
                key={t.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "8px 10px",
                  borderRadius: "6px",
                  border: "1px solid var(--border-subtle)",
                }}
              >
                <div>
                  <strong>
                    {t.icon} {t.name}
                  </strong>
                  <div className="ln-meta" style={{ fontSize: "11.5px" }}>
                    預設欄位：{Object.entries(t.default_cells || {}).map(([k, v]) => `${k}=${v}`).join(" · ") || "無"}
                  </div>
                </div>
                <div style={{ display: "flex", gap: "6px" }}>
                  <button
                    type="button"
                    className="ln-btn ln-btn-primary ln-btn-sm"
                    onClick={async () => {
                      await onCreateFromTemplate(t.id);
                      onClose();
                    }}
                  >
                    套用新增
                  </button>
                  <button
                    type="button"
                    className="ln-btn ln-btn-ghost ln-btn-sm"
                    onClick={async () => {
                      await apiJson(`/api/databases/${dbId}/templates/${t.id}`, { method: "DELETE" });
                      await onRefresh();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <form
          onSubmit={saveNew}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "8px",
            padding: "12px",
            borderRadius: "8px",
            background: "var(--bg-surface)",
          }}
        >
          <div style={{ fontWeight: 600, fontSize: "12.5px" }}>建立新列範本</div>
          <div style={{ display: "flex", gap: "6px" }}>
            <input
              className="ln-input"
              style={{ width: "56px", textAlign: "center" }}
              value={tplIcon}
              onChange={(e) => setTplIcon(e.target.value)}
            />
            <input
              className="ln-input"
              style={{ flex: 1 }}
              required
              placeholder="範本名稱（例如：Bug 回報單、週會任務）"
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
            />
          </div>
          <input
            className="ln-input"
            placeholder={`預設 ${titleCol}（選填）`}
            value={defaultTitle}
            onChange={(e) => setDefaultTitle(e.target.value)}
          />
          {statusCol && (
            <input
              className="ln-input"
              placeholder={`預設 ${statusCol}（例如：Todo）`}
              value={defaultStatus}
              onChange={(e) => setDefaultStatus(e.target.value)}
            />
          )}
          <textarea
            className="ln-input"
            rows={3}
            placeholder="預設列筆記內容（支援 ## 標題與 - [ ] 待辦）"
            value={bodyNote}
            onChange={(e) => setBodyNote(e.target.value)}
          />
          <button type="submit" className="ln-btn ln-btn-primary ln-btn-sm" disabled={saving}>
            <Plus size={13} /> 儲存列範本
          </button>
        </form>
      </div>
    </div>
  );
}
