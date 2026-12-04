import { useEffect, useState } from "react";
import {
  Activity,
  Bot,
  Clock,
  FolderSearch,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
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
  { label: "每週一 09:00（例會前）", value: "0 9 * * 1" },
  { label: "每日 08:30（晨間簡報）", value: "30 8 * * *" },
  { label: "每小時整點檢查", value: "0 * * * *" },
];

export default function AgentsStudio({ mounts }: Props) {
  const [tab, setTab] = useState<"agents" | "telemetry">("agents");
  const [agents, setAgents] = useState<CustomAgent[]>([]);
  const [toolGroups, setToolGroups] = useState<Array<{ id: string; label: string }>>([]);
  const [recentAgentRuns, setRecentAgentRuns] = useState<any[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [lastOutput, setLastOutput] = useState<{ agentName: string; output: string; latency: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Builder form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("🤖");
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

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setIcon("🤖");
    setDescription("");
    setSystemPrompt("");
    setAutonomy("L1");
    setSelectedTools(["workspace_read", "graph_tools"]);
    setSelectedMounts([]);
    setTrigType("manual");
    setCronExpr("0 9 * * 1");
    setWatchPath("pages");
    setTrigEnabled(false);
  };

  const loadIntoEditor = (a: CustomAgent) => {
    setEditingId(a.id);
    setName(a.name);
    setIcon(a.icon || "🤖");
    setDescription(a.description || "");
    setSystemPrompt(a.system_prompt || "");
    setAutonomy(a.autonomy_level || "L1");
    setSelectedTools(a.tool_groups || ["workspace_read"]);
    setSelectedMounts(a.mounted_folder_ids || []);
    setTrigType(a.trigger?.type || "manual");
    setCronExpr(a.trigger?.cron_expr || "0 9 * * 1");
    setWatchPath(a.trigger?.watch_path || "pages");
    setTrigEnabled(Boolean(a.trigger?.enabled));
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
          icon: icon.trim() || "🤖",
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
      resetForm();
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
          agentName: `排程 / 監控批次測試（觸發 ${res.triggered_count} 位）`,
          output: res.runs.map((r) => `• ${r.agent_name} (${r.trigger_source}): ${String(r.output || "").slice(0, 100)}`).join("\n"),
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
    <div style={{ maxWidth: "1040px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "22px", display: "inline-flex", alignItems: "center", gap: "8px" }}>
            <Bot size={22} color="var(--accent)" /> 自訂 AI 代理與監控中心
          </h1>
          <div className="ln-meta" style={{ marginTop: "4px" }}>
            設定專屬系統指令、工具權限、排程 Cron／資料夾監控觸發器，並即時檢視本機 AI 延遲與預估費用。
          </div>
        </div>
        <div style={{ display: "flex", gap: "6px" }}>
          <button
            type="button"
            className={`ln-btn ln-btn-sm ${tab === "agents" ? "ln-btn-primary" : ""}`}
            onClick={() => setTab("agents")}
          >
            <Bot size={13} /> 自訂 Agents（{agents.length}）
          </button>
          <button
            type="button"
            className={`ln-btn ln-btn-sm ${tab === "telemetry" ? "ln-btn-primary" : ""}`}
            onClick={() => {
              setTab("telemetry");
              loadAll();
            }}
          >
            <Activity size={13} /> 延遲與成本監控
          </button>
        </div>
      </div>

      {error && (
        <div className="ln-badge ln-badge-error" role="alert" style={{ padding: "8px 12px" }}>
          {error}
        </div>
      )}

      {tab === "agents" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "18px", alignItems: "start" }}>
          {/* Left Column: Agent Cards & Execution Output */}
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: "14px" }}>已建立的代理人</strong>
              <button
                type="button"
                className="ln-btn ln-btn-sm"
                disabled={busyId === "tick"}
                onClick={triggerTickTest}
                title="立即模擬觸發所有排程與資料夾監控代理人"
              >
                <Zap size={12} /> {busyId === "tick" ? "觸發中..." : "立即測試所有觸發器"}
              </button>
            </div>

            {agents.map((a) => (
              <div
                key={a.id}
                className="ln-surface"
                style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: "8px" }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px" }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "15px" }}>
                      {a.icon} {a.name}
                    </div>
                    {a.description && (
                      <div className="ln-meta" style={{ marginTop: "2px" }}>
                        {a.description}
                      </div>
                    )}
                  </div>
                  <span className="ln-tag-pill ln-tag-amber" style={{ whiteSpace: "nowrap" }}>
                    <ShieldCheck size={11} style={{ marginRight: "3px" }} />
                    {a.autonomy_level}
                  </span>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", fontSize: "11.5px" }}>
                  <span className="ln-tag-pill ln-tag-gray">工具：{a.tool_groups.length} 組</span>
                  {a.trigger?.type === "cron" && (
                    <span className={`ln-tag-pill ${a.trigger.enabled ? "ln-tag-green" : "ln-tag-gray"}`}>
                      <Clock size={10} style={{ marginRight: "3px" }} />
                      Cron `{a.trigger.cron_expr}` {a.trigger.enabled ? "（已啟用）" : "（暫停）"}
                    </span>
                  )}
                  {a.trigger?.type === "folder_watch" && (
                    <span className={`ln-tag-pill ${a.trigger.enabled ? "ln-tag-blue" : "ln-tag-gray"}`}>
                      <FolderSearch size={10} style={{ marginRight: "3px" }} />
                      監控 `{a.trigger.watch_path || "vault"}` {a.trigger.enabled ? "（已啟用）" : "（暫停）"}
                    </span>
                  )}
                  {a.last_run_at && (
                    <span className="ln-meta">上次執行：{a.last_run_at.slice(0, 16).replace("T", " ")}</span>
                  )}
                </div>

                <div style={{ display: "flex", gap: "6px", marginTop: "4px" }}>
                  <button
                    type="button"
                    className="ln-btn ln-btn-primary ln-btn-sm"
                    disabled={busyId === a.id}
                    onClick={() => runAgentNow(a)}
                  >
                    <Play size={12} /> {busyId === a.id ? "執行中..." : "立即執行"}
                  </button>
                  <button type="button" className="ln-btn ln-btn-sm" onClick={() => loadIntoEditor(a)}>
                    編輯設定
                  </button>
                  <button
                    type="button"
                    className="ln-btn ln-btn-ghost ln-btn-sm"
                    onClick={async () => {
                      await apiJson(`/api/agents/${a.id}`, { method: "DELETE" });
                      await loadAll();
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            ))}

            {lastOutput && (
              <div
                className="ln-surface"
                style={{
                  padding: "14px 16px",
                  borderLeft: "3px solid var(--accent)",
                  background: "var(--bg-elevated)",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px" }}>
                  <strong style={{ fontSize: "13px", display: "inline-flex", alignItems: "center", gap: "5px" }}>
                    <Sparkles size={13} color="var(--accent)" /> 最新執行結果：{lastOutput.agentName}
                  </strong>
                  <span className="ln-meta" style={{ whiteSpace: "nowrap", flexShrink: 0 }}>
                    {lastOutput.latency} ms
                  </span>
                </div>
                <pre
                  style={{
                    margin: 0,
                    whiteSpace: "pre-wrap",
                    fontFamily: "var(--font-sans)",
                    fontSize: "13px",
                    lineHeight: 1.65,
                  }}
                >
                  {lastOutput.output}
                </pre>
              </div>
            )}

            {recentAgentRuns.length > 0 && (
              <div className="ln-surface" style={{ padding: "12px 14px" }}>
                <strong style={{ fontSize: "12.5px", display: "block", marginBottom: "8px" }}>
                  最近代理人執行紀錄（{recentAgentRuns.length}）
                </strong>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {recentAgentRuns.slice(0, 5).map((r) => (
                    <div key={r.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "12px" }}>
                      <span>
                        <strong>{r.agent_name}</strong> · <span className="ln-meta">{r.trigger_source}</span>
                      </span>
                      <span className="ln-meta">
                        {r.engine} · {r.latency_ms} ms
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Agent Builder Form */}
          <form
            onSubmit={saveAgent}
            className="ln-surface"
            style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: "10px" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: "14px" }}>{editingId ? "編輯自訂代理人" : "建立新自訂代理人"}</strong>
              {editingId && (
                <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={resetForm}>
                  改為新增
                </button>
              )}
            </div>

            <div style={{ display: "flex", gap: "6px", width: "100%" }}>
              <input
                className="ln-input"
                style={{ width: "52px", flexShrink: 0, textAlign: "center" }}
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
              />
              <input
                className="ln-input"
                style={{ flex: 1, minWidth: 0 }}
                required
                placeholder="代理人名稱（如：每週技術債巡檢員）"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <input
              className="ln-input"
              placeholder="一句話說明用途（選填）"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px" }}>
              <strong>系統提示詞（System Prompt）</strong>
              <textarea
                className="ln-input"
                rows={3}
                placeholder="例如：你是我的會議與專案 PM，請定期整理逾期任務並提出風險提醒..."
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px" }}>
              <strong>自主權限等級</strong>
              <select
                className="ln-select"
                value={autonomy}
                onChange={(e) => setAutonomy(e.target.value as any)}
              >
                <option value="L1">L1 唯讀分析（僅查詢與建議，最安全）</option>
                <option value="L2">L2 寫入前審批（變更需人工確認）</option>
                <option value="L3">L3 全自動執行（自動快照＋可一鍵 Undo）</option>
              </select>
            </label>

            <div style={{ fontSize: "12.5px" }}>
              <strong style={{ display: "block", marginBottom: "4px" }}>授權工具群組（7 大權限）</strong>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px" }}>
                {toolGroups.map((tg) => (
                  <label key={tg.id} style={{ display: "inline-flex", alignItems: "center", gap: "5px", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={selectedTools.includes(tg.id)}
                      onChange={() => toggleTool(tg.id)}
                    />
                    <span>{tg.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {mounts.length > 0 && (
              <div style={{ fontSize: "12.5px" }}>
                <strong style={{ display: "block", marginBottom: "4px" }}>授權掛載本機資料夾範圍</strong>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {mounts.map((m) => (
                    <label key={m.id} style={{ display: "inline-flex", alignItems: "center", gap: "5px", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={selectedMounts.includes(m.id)}
                        onChange={() => toggleMount(m.id)}
                      />
                      <span>{m.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Trigger Configuration (L56) */}
            <div
              style={{
                padding: "10px 12px",
                borderRadius: "6px",
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-subtle)",
                display: "flex",
                flexDirection: "column",
                gap: "8px",
              }}
            >
              <strong style={{ fontSize: "12.5px" }}>自動觸發條件（Cron / 資料夾監控）</strong>
              <select
                className="ln-select"
                value={trigType}
                onChange={(e) => setTrigType(e.target.value as any)}
              >
                <option value="manual">僅手動執行</option>
                <option value="cron">排程觸發（Cron Schedule）</option>
                <option value="folder_watch">背景資料夾監控（Folder Watch）</option>
              </select>

              {trigType === "cron" && (
                <>
                  <input
                    className="ln-input"
                    style={{ fontFamily: "var(--font-mono)", fontSize: "12px" }}
                    placeholder="5 欄 Cron，例如：0 9 * * 1"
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
                  placeholder="監控相對路徑（例如：pages 或 meetings）"
                  value={watchPath}
                  onChange={(e) => setWatchPath(e.target.value)}
                />
              )}

              {trigType !== "manual" && (
                <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12.5px", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={trigEnabled}
                    onChange={(e) => setTrigEnabled(e.target.checked)}
                  />
                  啟用背景自動觸發
                </label>
              )}
            </div>

            <button type="submit" className="ln-btn ln-btn-primary" disabled={busyId === "save"}>
              <Plus size={14} /> {editingId ? "更新代理人設定" : "建立自訂代理人"}
            </button>
          </form>
        </div>
      ) : (
        /* Tab 2: Local AI Execution Trace Latency & Cost Monitor (L57) */
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong style={{ fontSize: "14px" }}>本機 AI 執行延遲與預估費用總覽</strong>
            <button type="button" className="ln-btn ln-btn-sm" onClick={loadAll}>
              <RefreshCw size={12} /> 重新整理
            </button>
          </div>

          {telemetry && (
            <>
              {/* 4 KPI Cards */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
                <div className="ln-surface" style={{ padding: "14px 16px" }}>
                  <div className="ln-meta">總執行次數</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "4px" }}>
                    {telemetry.summary.total_calls}
                  </div>
                  <div className="ln-meta">成功率 {telemetry.summary.success_rate}%</div>
                </div>
                <div className="ln-surface" style={{ padding: "14px 16px" }}>
                  <div className="ln-meta">平均延遲 / P95</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "4px" }}>
                    {telemetry.summary.avg_latency_ms} <span style={{ fontSize: "13px", fontWeight: 400 }}>ms</span>
                  </div>
                  <div className="ln-meta">P95：{telemetry.summary.p95_latency_ms} ms</div>
                </div>
                <div className="ln-surface" style={{ padding: "14px 16px" }}>
                  <div className="ln-meta">本機免費用量比例</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "4px", color: "var(--success)" }}>
                    {telemetry.summary.local_ratio_pct}%
                  </div>
                  <div className="ln-meta">累計 {telemetry.summary.total_tokens.toLocaleString()} tokens</div>
                </div>
                <div className="ln-surface" style={{ padding: "14px 16px" }}>
                  <div className="ln-meta">預估累積雲端費用</div>
                  <div style={{ fontSize: "24px", fontWeight: 700, marginTop: "4px", color: "var(--accent)" }}>
                    NT$ {telemetry.summary.total_cost_twd.toFixed(2)}
                  </div>
                  <div className="ln-meta">Ollama / Mock 本機 $0</div>
                </div>
              </div>

              {/* Engine Latency Comparison Chart */}
              {telemetry.by_engine.length > 0 && (
                <div className="ln-surface" style={{ padding: "16px" }}>
                  <strong style={{ fontSize: "13.5px", display: "block", marginBottom: "10px" }}>
                    各引擎平均延遲與呼叫量
                  </strong>
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                    {(() => {
                      const maxMs = Math.max(10, ...telemetry.by_engine.map((e) => e.avg_latency_ms));
                      return telemetry.by_engine.map((eng) => (
                        <div key={eng.engine} style={{ display: "grid", gridTemplateColumns: "110px 1fr auto", alignItems: "center", gap: "10px", fontSize: "12.5px" }}>
                          <span style={{ fontFamily: "var(--font-mono)", fontWeight: 600 }}>{eng.engine}</span>
                          <div style={{ height: "12px", borderRadius: "6px", background: "var(--bg-elevated)", overflow: "hidden" }}>
                            <div
                              style={{
                                width: `${Math.max(6, (eng.avg_latency_ms / maxMs) * 100)}%`,
                                height: "100%",
                                background: "var(--accent)",
                                borderRadius: "6px",
                              }}
                            />
                          </div>
                          <span className="ln-meta" style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            {eng.avg_latency_ms} ms · {eng.calls} 次 · NT${eng.cost_twd.toFixed(2)}
                          </span>
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              )}

              {/* Recent Runs Table */}
              <div className="ln-surface" style={{ padding: "14px 16px", overflowX: "auto" }}>
                <strong style={{ fontSize: "13.5px", display: "block", marginBottom: "10px" }}>
                  最近執行軌跡（最新 30 筆）
                </strong>
                {telemetry.recent_runs.length === 0 ? (
                  <div className="ln-meta">尚未有 AI 執行紀錄。請先在 AI 助手或自訂代理人執行一次任務。</div>
                ) : (
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
                    <thead>
                      <tr style={{ textAlign: "left", borderBottom: "1px solid var(--border-subtle)" }}>
                        <th style={{ padding: "6px 8px" }}>時間</th>
                        <th style={{ padding: "6px 8px" }}>來源 / 名稱</th>
                        <th style={{ padding: "6px 8px" }}>引擎</th>
                        <th style={{ padding: "6px 8px" }}>延遲</th>
                        <th style={{ padding: "6px 8px" }}>Tokens</th>
                        <th style={{ padding: "6px 8px" }}>費用</th>
                      </tr>
                    </thead>
                    <tbody>
                      {telemetry.recent_runs.map((r) => (
                        <tr key={r.id} style={{ borderBottom: "1px solid var(--border-subtle)" }}>
                          <td className="ln-meta" style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>
                            {r.timestamp.slice(0, 19).replace("T", " ")}
                          </td>
                          <td style={{ padding: "6px 8px" }}>
                            <strong>{r.label}</strong> <span className="ln-meta">({r.source})</span>
                          </td>
                          <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", whiteSpace: "nowrap" }}>{r.engine}</td>
                          <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>{r.latency_ms} ms</td>
                          <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>{r.tokens}</td>
                          <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>NT$ {r.cost_twd.toFixed(3)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
