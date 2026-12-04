import { useEffect, useState } from "react";
import {
  Activity,
  BarChart2,
  Bot,
  Clock,
  FolderSearch,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { apiJson } from "../api";

interface Props {
  mounts: Array<{ id: string; label: string; absolute_path: string }>;
  onNavigate: (route: string) => void;
}

interface CustomAgent {
  id: string;
  name: string;
  icon: string;
  description: string;
  system_prompt: string;
  autonomy_level: "L1" | "L2" | "L3";
  tool_groups: string[];
  mounted_folder_ids: string[];
  trigger: {
    type: "manual" | "cron" | "folder_watch";
    cron_expr: string;
    watch_path: string;
    enabled: boolean;
  };
  last_run_at: string | null;
}

interface TelemetryData {
  summary: {
    total_calls: number;
    success_rate: number;
    avg_latency_ms: number;
    p95_latency_ms: number;
    total_tokens: number;
    total_cost_twd: number;
    local_ratio_pct: number;
  };
  by_engine: Array<{
    engine: string;
    calls: number;
    avg_latency_ms: number;
    tokens: number;
    cost_twd: number;
  }>;
  recent_runs: Array<{
    id: string;
    source: string;
    label: string;
    engine: string;
    status: string;
    latency_ms: number;
    tokens: number;
    cost_twd: number;
    timestamp: string;
  }>;
}

const CRON_PRESETS = [
  { label: "每週一 09:00", value: "0 9 * * 1" },
  { label: "每日 08:30", value: "30 8 * * *" },
  { label: "每小時", value: "0 * * * *" },
];

const ICON_PRESETS = [
  { id: "bot", label: "助手" },
  { id: "chart", label: "分析" },
  { id: "folder", label: "資料夾" },
  { id: "clock", label: "排程" },
  { id: "sparkles", label: "靈感" },
] as const;

function AgentVectorIcon({ iconKey, triggerType }: { iconKey?: string; triggerType?: string }) {
  const k = (iconKey || "").toLowerCase();
  if (k === "chart" || k === "📊") return <BarChart2 size={15} strokeWidth={1.75} />;
  if (k === "folder" || k === "📂" || triggerType === "folder_watch")
    return <FolderSearch size={15} strokeWidth={1.75} />;
  if (k === "clock" || triggerType === "cron") return <Clock size={15} strokeWidth={1.75} />;
  if (k === "sparkles") return <Sparkles size={15} strokeWidth={1.75} />;
  return <Bot size={15} strokeWidth={1.75} />;
}

function formatTriggerSource(src: string): string {
  if (src === "cron") return "排程";
  if (src === "folder_watch") return "監控";
  if (src === "manual") return "手動";
  return src;
}

export default function AgentsStudio({ mounts }: Props) {
  const [tab, setTab] = useState<"agents" | "telemetry">("agents");
  const [agents, setAgents] = useState<CustomAgent[]>([]);
  const [toolGroups, setToolGroups] = useState<Array<{ id: string; label: string }>>([]);
  const [recentAgentRuns, setRecentAgentRuns] = useState<any[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lastOutput, setLastOutput] = useState<{ agentName: string; output: string; latency: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Slide-over Drawer for Create / Edit Agent
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("bot");
  const [description, setDescription] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [autonomy, setAutonomy] = useState<"L1" | "L2" | "L3">("L1");
  const [selectedTools, setSelectedTools] = useState<string[]>(["workspace_read", "graph_tools"]);
  const [selectedMounts, setSelectedMounts] = useState<string[]>([]);
  const [trigType, setTrigType] = useState<"manual" | "cron" | "folder_watch">("manual");
  const [cronExpr, setCronExpr] = useState("0 9 * * 1");
  const [watchPath, setWatchPath] = useState("pages");
  const [trigEnabled, setTrigEnabled] = useState(false);

  const loadAll = async () => {
    setError(null);
    try {
      const [agRes, telRes] = await Promise.all([
        apiJson<{ items: CustomAgent[]; runs: any[]; tool_groups: Array<{ id: string; label: string }> }>("/api/agents"),
        apiJson<TelemetryData>("/api/ai/telemetry"),
      ]);
      setAgents(agRes.items || []);
      setRecentAgentRuns(agRes.runs || []);
      setToolGroups(agRes.tool_groups || []);
      setTelemetry(telRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法載入 AI Agents 資料");
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const openCreateDrawer = () => {
    setEditingId(null);
    setName("");
    setIcon("bot");
    setDescription("");
    setSystemPrompt("");
    setAutonomy("L1");
    setSelectedTools(["workspace_read", "graph_tools"]);
    setSelectedMounts([]);
    setTrigType("manual");
    setCronExpr("0 9 * * 1");
    setWatchPath("pages");
    setTrigEnabled(false);
    setEditorOpen(true);
  };

  const openEditDrawer = (a: CustomAgent) => {
    setEditingId(a.id);
    setName(a.name);
    const known = ICON_PRESETS.some((p) => p.id === a.icon) ? a.icon : "bot";
    setIcon(known);
    setDescription(a.description || "");
    setSystemPrompt(a.system_prompt || "");
    setAutonomy(a.autonomy_level || "L1");
    setSelectedTools(a.tool_groups || ["workspace_read"]);
    setSelectedMounts(a.mounted_folder_ids || []);
    setTrigType(a.trigger?.type || "manual");
    setCronExpr(a.trigger?.cron_expr || "0 9 * * 1");
    setWatchPath(a.trigger?.watch_path || "pages");
    setTrigEnabled(Boolean(a.trigger?.enabled));
    setEditorOpen(true);
  };

  const saveAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusyId("save");
    setError(null);
    try {
      await apiJson("/api/agents", {
        method: "POST",
        body: JSON.stringify({
          id: editingId || undefined,
          name: name.trim(),
          icon,
          description: description.trim(),
          system_prompt: systemPrompt.trim(),
          autonomy_level: autonomy,
          tool_groups: selectedTools,
          mounted_folder_ids: selectedMounts,
          trigger: {
            type: trigType,
            cron_expr: trigType === "cron" ? cronExpr : "",
            watch_path: trigType === "folder_watch" ? watchPath : "",
            enabled: trigType !== "manual" ? trigEnabled : false,
          },
        }),
      });
      setEditorOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "儲存代理人失敗");
    } finally {
      setBusyId(null);
    }
  };

  const runAgentNow = async (a: CustomAgent) => {
    setBusyId(a.id);
    setError(null);
    try {
      const res = await apiJson<any>(`/api/agents/${a.id}/run`, {
        method: "POST",
        body: JSON.stringify({ trigger_source: "manual" }),
      });
      setLastOutput({
        agentName: a.name,
        output: res.output || "已完成執行",
        latency: res.latency_ms || 0,
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "執行失敗");
    } finally {
      setBusyId(null);
    }
  };

  const triggerTickTest = async () => {
    setBusyId("tick");
    setError(null);
    try {
      const res = await apiJson<{ triggered_count: number; runs: any[] }>("/api/agents/triggers/tick", {
        method: "POST",
        body: JSON.stringify({ force: true }),
      });
      if (res.runs?.length) {
        setLastOutput({
          agentName: `排程與監控測試（觸發 ${res.triggered_count} 位）`,
          output: res.runs
            .map((r) => `• ${r.agent_name}（${formatTriggerSource(r.trigger_source)}）：${String(r.output || "").slice(0, 120)}`)
            .join("\n"),
          latency: Math.round(res.runs.reduce((s, r) => s + Number(r.latency_ms || 0), 0)),
        });
      }
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "觸發測試失敗");
    } finally {
      setBusyId(null);
    }
  };

  const toggleTool = (id: string) => {
    setSelectedTools((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleMount = (id: string) => {
    setSelectedMounts((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div style={{ maxWidth: "780px", margin: "0 auto", padding: "8px 0 40px", display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Minimalist Frameless Header */}
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "26px", fontWeight: 700, letterSpacing: "-0.02em" }}>
            AI 代理人
          </h1>
          <div className="ln-meta" style={{ marginTop: "4px" }}>
            管理專屬指令、工具權限與排程觸發，並檢視本機推論延遲與費用。
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <button
            type="button"
            className="ln-btn ln-btn-ghost ln-btn-sm"
            disabled={busyId === "tick"}
            onClick={triggerTickTest}
            title="立即測試所有排程與資料夾監控代理人"
          >
            <Zap size={13} /> {busyId === "tick" ? "測試中..." : "測試觸發器"}
          </button>
          <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" onClick={openCreateDrawer}>
            <Plus size={14} /> 新增代理人
          </button>
        </div>
      </header>

      {/* Clean Underlined Tabs */}
      <div className="mtg-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "agents"}
          className={`mtg-tab-btn ${tab === "agents" ? "active" : ""}`}
          onClick={() => setTab("agents")}
        >
          <Bot size={14} /> 代理人列表
          <span className="ln-meta">({agents.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "telemetry"}
          className={`mtg-tab-btn ${tab === "telemetry" ? "active" : ""}`}
          onClick={() => {
            setTab("telemetry");
            loadAll();
          }}
        >
          <Activity size={14} /> 延遲與成本監控
        </button>
      </div>

      {error && (
        <div className="ln-badge ln-badge-error" role="alert" style={{ padding: "8px 12px" }}>
          {error}
        </div>
      )}

      {tab === "agents" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "28px" }}>
          {/* Hairline Agent List */}
          <section>
            {agents.length === 0 ? (
              <div className="ln-meta" style={{ padding: "24px 0", textAlign: "center" }}>
                尚未建立代理人，點擊右上角「新增代理人」開始設定。
              </div>
            ) : (
              <div>
                {agents.map((a) => (
                  <div
                    key={a.id}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: "16px",
                      padding: "16px 4px",
                      borderBottom: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "flex-start", gap: "12px", minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          width: "32px",
                          height: "32px",
                          borderRadius: "7px",
                          background: "var(--bg-surface)",
                          border: "1px solid var(--border-subtle)",
                          color: "var(--ink-secondary)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                          marginTop: "2px",
                        }}
                      >
                        <AgentVectorIcon iconKey={a.icon} triggerType={a.trigger?.type} />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <span style={{ fontWeight: 600, fontSize: "15px", color: "var(--ink-primary)" }}>
                            {a.name}
                          </span>
                          <span
                            className="ln-meta"
                            style={{
                              fontSize: "11px",
                              padding: "1px 6px",
                              borderRadius: "4px",
                              background: "var(--bg-surface)",
                              border: "1px solid var(--border-subtle)",
                              fontFamily: "var(--font-mono)",
                            }}
                          >
                            {a.autonomy_level}
                          </span>
                        </div>
                        {a.description && (
                          <div style={{ fontSize: "13px", color: "var(--ink-secondary)", marginTop: "3px", lineHeight: 1.55 }}>
                            {a.description}
                          </div>
                        )}
                        <div className="ln-meta" style={{ marginTop: "6px", display: "flex", flexWrap: "wrap", gap: "10px", fontSize: "12px" }}>
                          <span>{a.tool_groups.length} 組工具權限</span>
                          {a.trigger?.type === "cron" && (
                            <span>
                              · 排程 <code style={{ fontSize: "11px" }}>{a.trigger.cron_expr}</code>
                              {a.trigger.enabled ? "（已啟用）" : "（暫停）"}
                            </span>
                          )}
                          {a.trigger?.type === "folder_watch" && (
                            <span>
                              · 監控 <code style={{ fontSize: "11px" }}>{a.trigger.watch_path || "vault"}</code>
                              {a.trigger.enabled ? "（已啟用）" : "（暫停）"}
                            </span>
                          )}
                          {a.last_run_at && <span>· 上次 {a.last_run_at.slice(5, 16).replace("T", " ")}</span>}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "4px", flexShrink: 0 }}>
                      <button
                        type="button"
                        className="ln-btn ln-btn-sm"
                        disabled={busyId === a.id}
                        onClick={() => runAgentNow(a)}
                      >
                        <Play size={12} /> {busyId === a.id ? "執行中" : "執行"}
                      </button>
                      <button
                        type="button"
                        className="ln-btn ln-btn-ghost ln-btn-sm"
                        title="編輯設定"
                        onClick={() => openEditDrawer(a)}
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="ln-btn ln-btn-ghost ln-btn-sm"
                        title="刪除"
                        onClick={async () => {
                          await apiJson(`/api/agents/${a.id}`, { method: "DELETE" });
                          await loadAll();
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Latest Output Preview (Only shown after a run) */}
          {lastOutput && (
            <section
              style={{
                padding: "14px 16px",
                borderLeft: "2.5px solid var(--accent)",
                background: "var(--bg-surface)",
                borderRadius: "0 6px 6px 0",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", marginBottom: "6px" }}>
                <span style={{ fontSize: "13px", fontWeight: 600, color: "var(--ink-primary)" }}>
                  最新執行結果 · {lastOutput.agentName}
                </span>
                <span className="ln-meta" style={{ fontFamily: "var(--font-mono)", fontSize: "11.5px", whiteSpace: "nowrap", flexShrink: 0 }}>
                  {lastOutput.latency} ms
                </span>
              </div>
              <pre
                style={{
                  margin: 0,
                  whiteSpace: "pre-wrap",
                  fontFamily: "var(--font-sans)",
                  fontSize: "13.5px",
                  lineHeight: 1.65,
                  color: "var(--ink-secondary)",
                }}
              >
                {lastOutput.output}
              </pre>
            </section>
          )}

          {/* Clean Single-Line Execution History */}
          {recentAgentRuns.length > 0 && (
            <section>
              <div className="mtg-section-label">最近執行紀錄（{recentAgentRuns.length}）</div>
              <div>
                {recentAgentRuns.slice(0, 6).map((r) => (
                  <div
                    key={r.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "16px",
                      padding: "9px 2px",
                      borderBottom: "1px solid var(--border-subtle)",
                      fontSize: "13px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flex: 1 }}>
                      <span
                        style={{
                          fontWeight: 500,
                          color: "var(--ink-primary)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {r.agent_name}
                      </span>
                      <span
                        className="ln-meta"
                        style={{
                          fontSize: "11px",
                          padding: "1px 6px",
                          borderRadius: "4px",
                          background: "var(--bg-surface)",
                          whiteSpace: "nowrap",
                          flexShrink: 0,
                        }}
                      >
                        {formatTriggerSource(r.trigger_source)}
                      </span>
                    </div>
                    <div
                      className="ln-meta"
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontSize: "12px",
                        whiteSpace: "nowrap",
                        flexShrink: 0,
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                      }}
                    >
                      <span>{r.engine}</span>
                      <span>{r.latency_ms} ms</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* Tab 2: Minimalist Telemetry & Cost Monitor */
        <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
          {telemetry && (
            <>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                  gap: "16px",
                  paddingBottom: "20px",
                  borderBottom: "1px solid var(--border-subtle)",
                }}
              >
                <div>
                  <div className="ln-meta">總執行次數</div>
                  <div style={{ fontSize: "26px", fontWeight: 700, marginTop: "4px" }}>
                    {telemetry.summary.total_calls}
                  </div>
                  <div className="ln-meta" style={{ fontSize: "11.5px" }}>
                    成功率 {telemetry.summary.success_rate}%
                  </div>
                </div>
                <div>
                  <div className="ln-meta">平均延遲</div>
                  <div style={{ fontSize: "26px", fontWeight: 700, marginTop: "4px" }}>
                    {telemetry.summary.avg_latency_ms}
                    <span style={{ fontSize: "13px", fontWeight: 400, marginLeft: "3px" }}>ms</span>
                  </div>
                  <div className="ln-meta" style={{ fontSize: "11.5px" }}>
                    P95 {telemetry.summary.p95_latency_ms} ms
                  </div>
                </div>
                <div>
                  <div className="ln-meta">本機免費用量</div>
                  <div style={{ fontSize: "26px", fontWeight: 700, marginTop: "4px", color: "var(--success)" }}>
                    {telemetry.summary.local_ratio_pct}%
                  </div>
                  <div className="ln-meta" style={{ fontSize: "11.5px" }}>
                    {telemetry.summary.total_tokens.toLocaleString()} tokens
                  </div>
                </div>
                <div>
                  <div className="ln-meta">預估雲端費用</div>
                  <div style={{ fontSize: "26px", fontWeight: 700, marginTop: "4px", color: "var(--accent)" }}>
                    NT$ {telemetry.summary.total_cost_twd.toFixed(2)}
                  </div>
                  <div className="ln-meta" style={{ fontSize: "11.5px" }}>
                    本機引擎 NT$ 0
                  </div>
                </div>
              </div>

              {telemetry.by_engine.length > 0 && (
                <section>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                    <div className="mtg-section-label" style={{ margin: 0 }}>引擎延遲分佈</div>
                    <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={loadAll}>
                      <RefreshCw size={12} /> 重新整理
                    </button>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    {(() => {
                      const maxMs = Math.max(10, ...telemetry.by_engine.map((e) => e.avg_latency_ms));
                      return telemetry.by_engine.map((eng) => (
                        <div
                          key={eng.engine}
                          style={{
                            display: "grid",
                            gridTemplateColumns: "96px 1fr auto",
                            alignItems: "center",
                            gap: "12px",
                            fontSize: "13px",
                          }}
                        >
                          <span style={{ fontFamily: "var(--font-mono)", fontWeight: 500 }}>{eng.engine}</span>
                          <div style={{ height: "8px", borderRadius: "4px", background: "var(--bg-surface)", overflow: "hidden" }}>
                            <div
                              style={{
                                width: `${Math.max(6, (eng.avg_latency_ms / maxMs) * 100)}%`,
                                height: "100%",
                                background: "var(--accent)",
                                borderRadius: "4px",
                              }}
                            />
                          </div>
                          <span className="ln-meta" style={{ fontFamily: "var(--font-mono)", fontSize: "12px", whiteSpace: "nowrap" }}>
                            {eng.avg_latency_ms} ms · {eng.calls} 次 · NT${eng.cost_twd.toFixed(2)}
                          </span>
                        </div>
                      ));
                    })()}
                  </div>
                </section>
              )}

              <section style={{ overflowX: "auto" }}>
                <div className="mtg-section-label">執行軌跡（最新 30 筆）</div>
                {telemetry.recent_runs.length === 0 ? (
                  <div className="ln-meta">尚未有 AI 執行紀錄。</div>
                ) : (
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
                    <thead>
                      <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border-subtle)", color: "var(--ink-muted)" }}>
                        <th style={{ padding: "8px 6px", fontWeight: 500 }}>時間</th>
                        <th style={{ padding: "8px 6px", fontWeight: 500 }}>名稱</th>
                        <th style={{ padding: "8px 6px", fontWeight: 500 }}>引擎</th>
                        <th style={{ padding: "8px 6px", fontWeight: 500, textAlign: "right" }}>延遲</th>
                        <th style={{ padding: "8px 6px", fontWeight: 500, textAlign: "right" }}>費用</th>
                      </tr>
                    </thead>
                    <tbody>
                      {telemetry.recent_runs.map((r) => (
                        <tr key={r.id} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                          <td className="ln-meta" style={{ padding: "8px 6px", fontFamily: "var(--font-mono)", fontSize: "11.5px", whiteSpace: "nowrap" }}>
                            {r.timestamp.slice(5, 19).replace("T", " ")}
                          </td>
                          <td style={{ padding: "8px 6px" }}>
                            <span style={{ fontWeight: 500 }}>{r.label}</span>
                          </td>
                          <td className="ln-meta" style={{ padding: "8px 6px", fontFamily: "var(--font-mono)", whiteSpace: "nowrap" }}>
                            {r.engine}
                          </td>
                          <td style={{ padding: "8px 6px", fontFamily: "var(--font-mono)", textAlign: "right", whiteSpace: "nowrap" }}>
                            {r.latency_ms} ms
                          </td>
                          <td className="ln-meta" style={{ padding: "8px 6px", fontFamily: "var(--font-mono)", textAlign: "right", whiteSpace: "nowrap" }}>
                            NT$ {r.cost_twd.toFixed(3)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* Clean Slide-Over Drawer for Create / Edit Agent */}
      {editorOpen && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(24, 21, 18, 0.34)",
            zIndex: 1200,
          }}
          onClick={() => setEditorOpen(false)}
        >
          <aside
            className="ln-drawer"
            style={{
              width: "440px",
              maxWidth: "92vw",
              padding: "20px 22px",
              overflowY: "auto",
              zIndex: 1201,
              background: "var(--bg-elevated)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <strong style={{ fontSize: "15.5px" }}>{editingId ? "編輯代理人" : "新增代理人"}</strong>
              <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setEditorOpen(false)}>
                <X size={15} />
              </button>
            </div>

            <form onSubmit={saveAgent} style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <div className="ln-meta" style={{ marginBottom: "6px" }}>圖示風格</div>
                <div style={{ display: "flex", gap: "6px" }}>
                  {ICON_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`ln-btn ln-btn-sm ${icon === p.id ? "ln-btn-primary" : ""}`}
                      onClick={() => setIcon(p.id)}
                    >
                      <AgentVectorIcon iconKey={p.id} />
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px" }}>
                <strong>名稱</strong>
                <input
                  className="ln-input"
                  required
                  placeholder="例如：每週專案進度彙整助手"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px" }}>
                <strong>簡短說明</strong>
                <input
                  className="ln-input"
                  placeholder="一句話說明用途（選填）"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px" }}>
                <strong>系統提示詞（System Prompt）</strong>
                <textarea
                  className="ln-input"
                  rows={3}
                  placeholder="定義代理人的角色與輸出格式..."
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                />
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px" }}>
                <strong>自主權限等級</strong>
                <select className="ln-select" value={autonomy} onChange={(e) => setAutonomy(e.target.value as any)}>
                  <option value="L1">L1 唯讀分析（僅查詢與建議）</option>
                  <option value="L2">L2 寫入前審批（變更需確認）</option>
                  <option value="L3">L3 全自動執行（快照＋一鍵 Undo）</option>
                </select>
              </label>

              <div style={{ fontSize: "12.5px" }}>
                <strong style={{ display: "block", marginBottom: "6px" }}>授權工具群組</strong>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                  {toolGroups.map((tg) => (
                    <label key={tg.id} style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer" }}>
                      <input type="checkbox" checked={selectedTools.includes(tg.id)} onChange={() => toggleTool(tg.id)} />
                      <span>{tg.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {mounts.length > 0 && (
                <div style={{ fontSize: "12.5px" }}>
                  <strong style={{ display: "block", marginBottom: "6px" }}>授權掛載資料夾</strong>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                    {mounts.map((m) => (
                      <label key={m.id} style={{ display: "inline-flex", alignItems: "center", gap: "6px", cursor: "pointer" }}>
                        <input type="checkbox" checked={selectedMounts.includes(m.id)} onChange={() => toggleMount(m.id)} />
                        <span>{m.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div
                style={{
                  padding: "12px",
                  borderRadius: "6px",
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-subtle)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                <strong style={{ fontSize: "12.5px" }}>觸發方式</strong>
                <select className="ln-select" value={trigType} onChange={(e) => setTrigType(e.target.value as any)}>
                  <option value="manual">手動執行</option>
                  <option value="cron">排程觸發（Cron）</option>
                  <option value="folder_watch">資料夾監控（Folder Watch）</option>
                </select>

                {trigType === "cron" && (
                  <>
                    <input
                      className="ln-input"
                      style={{ fontFamily: "var(--font-mono)", fontSize: "12px" }}
                      placeholder="0 9 * * 1"
                      value={cronExpr}
                      onChange={(e) => setCronExpr(e.target.value)}
                    />
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                      {CRON_PRESETS.map((p) => (
                        <button
                          key={p.value}
                          type="button"
                          className="ln-btn ln-btn-ghost ln-btn-sm"
                          style={{ fontSize: "11px" }}
                          onClick={() => setCronExpr(p.value)}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {trigType === "folder_watch" && (
                  <input
                    className="ln-input"
                    placeholder="相對路徑（如 pages 或 meetings）"
                    value={watchPath}
                    onChange={(e) => setWatchPath(e.target.value)}
                  />
                )}

                {trigType !== "manual" && (
                  <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12.5px", cursor: "pointer" }}>
                    <input type="checkbox" checked={trigEnabled} onChange={(e) => setTrigEnabled(e.target.checked)} />
                    啟用自動觸發
                  </label>
                )}
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "6px" }}>
                <button type="button" className="ln-btn ln-btn-ghost" onClick={() => setEditorOpen(false)}>
                  取消
                </button>
                <button type="submit" className="ln-btn ln-btn-primary" disabled={busyId === "save"}>
                  {editingId ? "儲存變更" : "建立代理人"}
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </div>
  );
}
