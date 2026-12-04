import { useEffect, useState } from "react";
import {
  Bot,
  FileText,
  FolderOpen,
  History,
  KeyRound,
  Mic,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Trash2,
} from "lucide-react";
import { apiJson, PageSummary } from "../api";

/* ============================================================================
   S05 — AI 助手工作區（同時支援右側面板精簡模式）
   ============================================================================ */
export function AiChatScreen({
  pages,
  onNavigate,
  initialPrompt = "",
  compact = false,
  activePageId = "",
}: {
  pages: PageSummary[];
  onNavigate: (route: string) => void;
  initialPrompt?: string;
  compact?: boolean;
  activePageId?: string;
}) {
  const [status, setStatus] = useState<any>(null);
  const [autonomy, setAutonomy] = useState<"L1" | "L2" | "L3">("L3");
  const [useGraphRag, setUseGraphRag] = useState(true);
  const [mentionPageId, setMentionPageId] = useState(activePageId);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [messages, setMessages] = useState<any[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<any[]>([]);
  const [tracesOpen, setTracesOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (activePageId) setMentionPageId(activePageId);
  }, [activePageId]);

  const loadStatusAndTraces = async () => {
    try {
      const [st, tr] = await Promise.all([
        apiJson("/api/ai/status"),
        apiJson<{ audit_logs: any[] }>("/api/traces?limit=30"),
      ]);
      setStatus(st);
      setAutonomy(st.autonomy_level || "L3");
      setAuditLogs(tr.audit_logs || []);
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    loadStatusAndTraces();
  }, []);

  const sendPrompt = async () => {
    if (!prompt.trim()) return;
    const text = prompt.trim();
    setPrompt("");
    setBusy(true);
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    try {
      const mentions = mentionPageId ? [{ type: "page", id: mentionPageId }] : [];
      const res = await apiJson("/api/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          message: text,
          mentions,
          use_graphrag: useGraphRag,
          autonomy_level: autonomy,
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: res.reply,
          citations: res.citations || [],
          engine: res.engine_used,
          trace_id: res.trace_id,
        },
      ]);
      if (res.pending_approvals?.length) {
        setPendingApprovals((prev) => [...res.pending_approvals, ...prev]);
      }
      await loadStatusAndTraces();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { role: "error", content: err instanceof Error ? err.message : "AI 請求失敗" },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleDecision = async (approvalId: string, decision: "approve" | "deny") => {
    await apiJson(`/api/ai/approvals/${approvalId}/decision`, {
      method: "POST",
      body: JSON.stringify({ decision }),
    });
    setPendingApprovals((prev) => prev.filter((p) => p.id !== approvalId));
    await loadStatusAndTraces();
  };

  const handleUndo = async (actionId: string) => {
    await apiJson(`/api/traces/${actionId}/undo`, { method: "POST" });
    await loadStatusAndTraces();
  };

  return (
    <div style={{ maxWidth: compact ? undefined : "780px", margin: compact ? undefined : "0 auto", display: "flex", flexDirection: "column", gap: "14px", height: compact ? "100%" : undefined }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", paddingBottom: compact ? "6px" : "12px", borderBottom: "1px solid var(--border-subtle)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Bot size={compact ? 16 : 20} color="var(--accent)" />
          <strong style={{ fontSize: compact ? "14px" : "22px" }}>AI 助手</strong>
          <span className={`ln-badge ${status?.primary_engine === "no-engine-ready" ? "ln-badge-error" : "ln-badge-ok"}`}>
            {status?.primary_engine || "..."}
          </span>
        </div>
        <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
          <select
            className="ln-select"
            style={{ fontSize: "12px", padding: "3px 6px" }}
            value={autonomy}
            onChange={(e) => setAutonomy(e.target.value as any)}
            aria-label="自主等級"
          >
            <option value="L1">L1 唯讀</option>
            <option value="L2">L2 寫前審批</option>
            <option value="L3">L3 全自動</option>
          </select>
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" title="執行紀錄與一鍵還原" onClick={() => setTracesOpen(!tracesOpen)}>
            <History size={13} /> {auditLogs.filter((a) => a.status === "executed").length}
          </button>
        </div>
      </div>

      {pendingApprovals.map((pa) => (
        <div key={pa.id} className="ob-callout" style={{ fontSize: "13px" }}>
          <strong>待審批寫入操作：</strong> {pa.description}
          <div style={{ display: "flex", gap: "6px", marginTop: "8px" }}>
            <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" onClick={() => handleDecision(pa.id, "approve")}>
              核准執行
            </button>
            <button type="button" className="ln-btn ln-btn-danger ln-btn-sm" onClick={() => handleDecision(pa.id, "deny")}>
              拒絕
            </button>
          </div>
        </div>
      ))}

      <div
        style={{
          flex: 1,
          minHeight: compact ? "200px" : "360px",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          padding: "4px 0",
        }}
      >
        {messages.length === 0 ? (
          <div className="ln-meta" style={{ padding: "12px 0", lineHeight: 1.7 }}>
            可直接透過 GraphRAG 跨筆記、資料表、會議與掛載資料夾提問，或請 AI 協助整理並支援一鍵 Undo 還原。
          </div>
        ) : (
          messages.map((m, idx) => (
            <div
              key={idx}
              style={{
                padding: "12px 14px",
                borderRadius: "8px",
                fontSize: "13.5px",
                lineHeight: 1.65,
                background:
                  m.role === "user"
                    ? "var(--bg-active)"
                    : m.role === "error"
                    ? "var(--danger-bg)"
                    : "var(--bg-surface)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              <div className="ln-meta" style={{ marginBottom: "4px", fontSize: "11.5px" }}>
                {m.role === "user" ? "你" : `AI 助手（${m.engine || "local"}）`}
              </div>
              <div style={{ whiteSpace: "pre-wrap" }}>{m.content}</div>
              {m.citations?.length > 0 && (
                <div style={{ display: "flex", gap: "5px", flexWrap: "wrap", marginTop: "8px" }}>
                  {m.citations.map((c: any, ci: number) => (
                    <button
                      key={ci}
                      type="button"
                      className="ln-badge ln-badge-info"
                      style={{ border: "none", cursor: "pointer" }}
                      onClick={() => c.doc_type === "page" && onNavigate(`/page/${c.doc_id}`)}
                    >
                      {c.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "8px", borderTop: "1px solid var(--border-subtle)", paddingTop: "12px" }}>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <select
            className="ln-select"
            style={{ fontSize: "12px", padding: "3px 6px", flex: 1 }}
            value={mentionPageId}
            onChange={(e) => setMentionPageId(e.target.value)}
          >
            <option value="">範圍：全工作區</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>@{p.title}</option>
            ))}
          </select>
          <label className="ln-meta" style={{ display: "flex", alignItems: "center", gap: "4px", whiteSpace: "nowrap" }}>
            <input
              type="checkbox"
              checked={useGraphRag}
              style={{ accentColor: "var(--accent)" }}
              onChange={(e) => setUseGraphRag(e.target.checked)}
            />
            GraphRAG
          </label>
        </div>
        <div style={{ display: "flex", gap: "6px" }}>
          <input
            className="ln-input"
            style={{ flex: 1 }}
            placeholder="輸入訊息給 AI 助手..."
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && sendPrompt()}
          />
          <button type="button" className="ln-btn ln-btn-primary" disabled={busy} onClick={sendPrompt}>
            <Send size={14} />
          </button>
        </div>
      </div>

      {tracesOpen && (
        <aside className="ln-drawer" aria-label="Execution Traces Drawer" style={{ background: "var(--bg-elevated)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
            <strong>執行紀錄與一鍵還原</strong>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setTracesOpen(false)}>關閉</button>
          </div>
          {auditLogs.length === 0 ? (
            <p className="ln-meta">尚未有工具執行紀錄。</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {auditLogs.map((a) => (
                <div key={a.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--border-subtle)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: "13px" }}>{a.tool_name}</strong>
                    <span className={`ln-badge ${a.status === "undone" ? "ln-badge-warn" : "ln-badge-ok"}`}>{a.status}</span>
                  </div>
                  <div className="ln-meta" style={{ marginTop: "4px" }}>{a.target_path}</div>
                  {a.status === "executed" && (
                    <button
                      type="button"
                      className="ln-btn ln-btn-warm ln-btn-sm"
                      style={{ marginTop: "8px" }}
                      onClick={() => handleUndo(a.id)}
                    >
                      <RotateCcw size={12} /> 一鍵還原
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </aside>
      )}
    </div>
  );
}

/* ============================================================================
   S10 — 垃圾桶與版本快照歷史
   ============================================================================ */
export function TrashAndHistoryScreen({ onRefreshWorkspace }: { onRefreshWorkspace: () => void }) {
  const [tab, setTab] = useState<"trash" | "snapshots">("trash");
  const [trash, setTrash] = useState<any[]>([]);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [activeDiff, setActiveDiff] = useState<any>(null);

  const reload = async () => {
    const [tr, sn] = await Promise.all([
      apiJson<{ items: any[] }>("/api/trash"),
      apiJson<{ items: any[] }>("/api/snapshots"),
    ]);
    setTrash(tr.items || []);
    setSnapshots(sn.items || []);
  };

  useEffect(() => {
    reload();
  }, []);

  return (
    <div style={{ maxWidth: "780px", margin: "0 auto", padding: "8px 0 40px", display: "flex", flexDirection: "column", gap: "20px" }}>
      <header>
        <h1 style={{ margin: 0, fontSize: "26px", fontWeight: 700, letterSpacing: "-0.02em" }}>
          垃圾桶與版本歷史
        </h1>
        <div className="ln-meta" style={{ marginTop: "4px" }}>
          所有刪除皆採安全軟刪除（.trash/），且每次 AI 或原地編輯前皆自動保留歷史快照。
        </div>
      </header>

      <div className="mtg-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "trash"} className={`mtg-tab-btn ${tab === "trash" ? "active" : ""}`} onClick={() => setTab("trash")}>
          <Trash2 size={14} /> 已刪除項目 <span className="ln-meta">({trash.length})</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === "snapshots"} className={`mtg-tab-btn ${tab === "snapshots" ? "active" : ""}`} onClick={() => setTab("snapshots")}>
          <History size={14} /> 寫前歷史快照 <span className="ln-meta">({snapshots.length})</span>
        </button>
      </div>

      {tab === "trash" ? (
        <section>
          {trash.length === 0 ? (
            <div className="ln-meta" style={{ padding: "16px 0" }}>垃圾桶目前是空的。</div>
          ) : (
            trash.map((item) => (
              <div key={item.trash_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "12px 4px", borderBottom: "1px solid var(--border-subtle)" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: "14px" }}>
                    {item.title || item.entity_id}{" "}
                    <span className="ln-meta" style={{ fontSize: "11.5px", fontWeight: 400 }}>· {item.item_type}</span>
                  </div>
                  <div className="ln-meta" style={{ fontSize: "12px", marginTop: "2px" }}>{item.relative_path}</div>
                </div>
                <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                  <button
                    type="button"
                    className="ln-btn ln-btn-primary ln-btn-sm"
                    onClick={async () => {
                      await apiJson(`/api/trash/${item.trash_id}/restore`, { method: "POST" });
                      await reload();
                      onRefreshWorkspace();
                    }}
                  >
                    還原
                  </button>
                  <button
                    type="button"
                    className="ln-btn ln-btn-danger ln-btn-sm"
                    onClick={async () => {
                      await apiJson(`/api/trash/${item.trash_id}?confirm=true`, { method: "DELETE" });
                      await reload();
                      onRefreshWorkspace();
                    }}
                  >
                    永久刪除
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      ) : (
        <section>
          {snapshots.length === 0 ? (
            <div className="ln-meta" style={{ padding: "16px 0" }}>尚未建立歷史快照。</div>
          ) : (
            snapshots.map((sn) => (
              <div key={sn.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "12px 4px", borderBottom: "1px solid var(--border-subtle)" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: "14px" }}>
                    {sn.target_id} <span className="ln-meta" style={{ fontWeight: 400, fontSize: "12px" }}>（{sn.actor}）</span>
                  </div>
                  <div className="ln-meta" style={{ fontFamily: "var(--font-mono)", fontSize: "11.5px", marginTop: "2px" }}>
                    {String(sn.created_at || "").slice(0, 19).replace("T", " ")}
                  </div>
                </div>
                <div style={{ display: "flex", gap: "6px", flexShrink: 0 }}>
                  <button
                    type="button"
                    className="ln-btn ln-btn-sm"
                    onClick={async () => setActiveDiff(await apiJson(`/api/snapshots/${sn.id}/diff`))}
                  >
                    檢視差異
                  </button>
                  <button
                    type="button"
                    className="ln-btn ln-btn-primary ln-btn-sm"
                    onClick={async () => {
                      await apiJson(`/api/snapshots/${sn.id}/restore`, { method: "POST" });
                      setActiveDiff(null);
                      await reload();
                      onRefreshWorkspace();
                    }}
                  >
                    還原此版
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {activeDiff && (
        <aside className="ln-drawer" aria-label="Snapshot Diff Viewer" style={{ background: "var(--bg-elevated)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <strong>版本差異比較（Diff）</strong>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setActiveDiff(null)}>關閉</button>
          </div>
          <pre className="ob-code-wrap" style={{ whiteSpace: "pre-wrap", fontSize: "12px" }}>
            {activeDiff.unified_diff || "（與目前檔案內容相同）"}
          </pre>
        </aside>
      )}
    </div>
  );
}

/* ============================================================================
   S09 — 設定（工作區與掛載、AI 金鑰、錄音與詞庫）
   ============================================================================ */
export function SettingsScreen({ onRefreshWorkspace }: { onRefreshWorkspace: () => void }) {
  const [tab, setTab] = useState<"mounts" | "office" | "ai" | "audio">("mounts");
  const [settings, setSettings] = useState<any>(null);
  const [mounts, setMounts] = useState<any[]>([]);
  const [mountLabel, setMountLabel] = useState("");
  const [mountPath, setMountPath] = useState("");
  const [mountMode, setMountMode] = useState<"read_only" | "read_write">("read_write");
  const [keyProvider, setKeyProvider] = useState<"gemini" | "openai" | "anthropic">("gemini");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [glossaries, setGlossaries] = useState<any[]>([]);
  const [newGlossaryName, setNewGlossaryName] = useState("");
  const [officeStatus, setOfficeStatus] = useState<any>(null);
  const [officeEnabled, setOfficeEnabled] = useState(true);
  const [officeUrl, setOfficeUrl] = useState("http://127.0.0.1:8082");
  const [officeCallbackBase, setOfficeCallbackBase] = useState("http://host.docker.internal:8765");
  const [officeSecret, setOfficeSecret] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const reload = async () => {
    const [st, mn, gl, oo] = await Promise.all([
      apiJson("/api/settings"),
      apiJson<{ items: any[] }>("/api/mounts"),
      apiJson<{ items: any[] }>("/api/glossaries"),
      apiJson<any>("/api/office/status").catch(() => null),
    ]);
    setSettings(st);
    setMounts(mn.items || []);
    setGlossaries(gl.items || []);
    if (oo) {
      setOfficeStatus(oo);
      setOfficeEnabled(Boolean(oo.enabled));
      if (oo.server_url) setOfficeUrl(oo.server_url);
      if (oo.callback_base_url) setOfficeCallbackBase(oo.callback_base_url);
    }
  };

  useEffect(() => {
    reload();
  }, []);

  return (
    <div style={{ maxWidth: "780px", margin: "0 auto", padding: "8px 0 40px", display: "flex", flexDirection: "column", gap: "20px" }}>
      <header>
        <h1 style={{ margin: 0, fontSize: "26px", fontWeight: 700, letterSpacing: "-0.02em" }}>
          設定
        </h1>
        <div className="ln-meta" style={{ marginTop: "4px" }}>
          管理本機工作區、掛載資料夾、加密 BYOK 金鑰與團隊專有名詞詞庫。
        </div>
      </header>

      <div className="mtg-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "mounts"} className={`mtg-tab-btn ${tab === "mounts" ? "active" : ""}`} onClick={() => setTab("mounts")}>
          <FolderOpen size={14} /> 工作區與掛載資料夾
        </button>
        <button type="button" role="tab" aria-selected={tab === "office"} className={`mtg-tab-btn ${tab === "office" ? "active" : ""}`} onClick={() => setTab("office")}>
          <FileText size={14} /> Office 編輯引擎
        </button>
        <button type="button" role="tab" aria-selected={tab === "ai"} className={`mtg-tab-btn ${tab === "ai" ? "active" : ""}`} onClick={() => setTab("ai")}>
          <KeyRound size={14} /> AI 與加密金鑰
        </button>
        <button type="button" role="tab" aria-selected={tab === "audio"} className={`mtg-tab-btn ${tab === "audio" ? "active" : ""}`} onClick={() => setTab("audio")}>
          <Mic size={14} /> 錄音與詞庫
        </button>
      </div>

      {notice && <div className="ln-badge ln-badge-ok" style={{ padding: "8px 12px" }}>{notice}</div>}

      {tab === "mounts" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", paddingBottom: "14px", borderBottom: "1px solid var(--border-subtle)" }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: "14px" }}>主工作區路徑（Vault）</div>
              <div className="ln-meta" style={{ fontFamily: "var(--font-mono)", fontSize: "12px", marginTop: "2px" }}>
                {settings?.config?.vault_path}
              </div>
            </div>
            <button
              type="button"
              className="ln-btn ln-btn-sm"
              onClick={async () => {
                const r = await apiJson("/api/workspace/reindex", { method: "POST" });
                setNotice(`已完成 FTS5 全文索引重建（耗時 ${r.duration_ms} ms）。`);
                onRefreshWorkspace();
              }}
            >
              <RefreshCw size={13} /> 重建索引
            </button>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <input className="ln-input" style={{ width: "150px" }} placeholder="顯示名稱" value={mountLabel} onChange={(e) => setMountLabel(e.target.value)} />
            <input className="ln-input" style={{ flex: 1, minWidth: "200px" }} placeholder="本機路徑（如 D:\Work）" value={mountPath} onChange={(e) => setMountPath(e.target.value)} />
            <button
              type="button"
              className="ln-btn ln-btn-sm"
              onClick={async () => {
                const res = await apiJson<{ path: string | null }>("/api/mounts/pick-folder", { method: "POST" });
                if (res.path) {
                  setMountPath(res.path);
                  if (!mountLabel.trim()) {
                    setMountLabel(res.path.split(/[\\/]/).filter(Boolean).pop() || "本機資料夾");
                  }
                }
              }}
            >
              瀏覽資料夾
            </button>
            <select className="ln-select" value={mountMode} onChange={(e) => setMountMode(e.target.value as any)}>
              <option value="read_write">可原地編輯</option>
              <option value="read_only">唯讀鎖定</option>
            </select>
            <button
              type="button"
              className="ln-btn ln-btn-primary ln-btn-sm"
              onClick={async () => {
                if (!mountLabel.trim() || !mountPath.trim()) return;
                await apiJson("/api/mounts", {
                  method: "POST",
                  body: JSON.stringify({ label: mountLabel.trim(), absolute_path: mountPath.trim(), access_mode: mountMode }),
                });
                setMountLabel("");
                setMountPath("");
                setNotice("已成功掛載本機資料夾。");
                await reload();
                onRefreshWorkspace();
              }}
            >
              掛載資料夾
            </button>
          </div>

          <div>
            {mounts.map((m) => (
              <div key={m.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "12px 2px", borderBottom: "1px solid var(--border-subtle)" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <strong>{m.label}</strong>
                    <span className="ln-meta" style={{ fontSize: "11px", padding: "1px 6px", borderRadius: "4px", background: "var(--bg-surface)", border: "1px solid var(--border-subtle)" }}>
                      {m.access_mode === "read_write" ? "可原地編輯" : "唯讀"}
                    </span>
                  </div>
                  <div className="ln-meta" style={{ fontFamily: "var(--font-mono)", fontSize: "12px", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {m.absolute_path}
                  </div>
                </div>
                <button
                  type="button"
                  className="ln-btn ln-btn-ghost ln-btn-sm"
                  style={{ flexShrink: 0 }}
                  onClick={async () => {
                    await apiJson(`/api/mounts/${m.id}`, { method: "DELETE" });
                    await reload();
                    onRefreshWorkspace();
                  }}
                >
                  解除掛載
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === "office" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", paddingBottom: "14px", borderBottom: "1px solid var(--border-subtle)" }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: "14px" }}>可插拔 Office 完整編輯引擎（ONLYOFFICE）</div>
              <div className="ln-meta" style={{ fontSize: "12.5px", marginTop: "3px" }}>
                連線後點開 Word / PowerPoint / Excel 直接進入單一完整畫布編輯；未連線時自動降級為零依賴輕量模式。
              </div>
            </div>
            <span className={`ln-badge ${officeStatus?.available ? "ln-badge-ok" : "ln-badge-warn"}`}>
              {officeStatus?.available ? "已連線 · 完整單一畫布" : "未連線 · 輕量降級模式"}
            </span>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13.5px", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={officeEnabled}
              onChange={(e) => setOfficeEnabled(e.target.checked)}
            />
            <span>啟用完整 Office 單一畫布編輯器</span>
          </label>

          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px" }}>
              <span className="ln-meta">Office 引擎網址（本機 Docker 預設 http://127.0.0.1:8082；對外發佈可改為雲端／內網伺服器）</span>
              <input
                className="ln-input"
                value={officeUrl}
                onChange={(e) => setOfficeUrl(e.target.value)}
                placeholder="http://127.0.0.1:8082"
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px" }}>
              <span className="ln-meta">回呼位址（供 ONLYOFFICE 容器下載與存檔回寫；本機 Docker 預設 http://host.docker.internal:8765）</span>
              <input
                className="ln-input"
                value={officeCallbackBase}
                onChange={(e) => setOfficeCallbackBase(e.target.value)}
                placeholder="http://host.docker.internal:8765"
              />
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px", fontSize: "12.5px" }}>
              <span className="ln-meta">JWT Secret（留空則維持原設定）</span>
              <input
                type="password"
                className="ln-input"
                value={officeSecret}
                onChange={(e) => setOfficeSecret(e.target.value)}
                placeholder="local-notion-onlyoffice-secret"
              />
            </label>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="ln-btn ln-btn-primary ln-btn-sm"
              onClick={async () => {
                const payload: Record<string, any> = {
                  enabled: officeEnabled,
                  server_url: officeUrl,
                  callback_base_url: officeCallbackBase,
                };
                if (officeSecret.trim()) payload.jwt_secret = officeSecret.trim();
                const res = await apiJson<any>("/api/office/config", {
                  method: "PUT",
                  body: JSON.stringify(payload),
                });
                setOfficeStatus(res);
                setOfficeSecret("");
                setNotice(
                  res.available
                    ? "已儲存設定並成功連線至 ONLYOFFICE 完整編輯引擎。"
                    : "已儲存設定，但目前尚未偵測到 ONLYOFFICE 伺服器（請先啟動 Docker 並執行 Start-Office-Engine.bat）。"
                );
              }}
            >
              儲存並測試連線
            </button>
            <span className="ln-meta" style={{ fontSize: "12px" }}>
              本機啟動方式：開啟 Docker Desktop 後雙擊專案目錄的 <code>Start-Office-Engine.bat</code>
            </span>
          </div>
        </section>
      )}

      {tab === "ai" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <Shield size={16} color="var(--accent)" />
            <strong>預設自主權限：</strong>
            <select
              className="ln-select"
              value={settings?.config?.autonomy_level || "L3"}
              onChange={async (e) => {
                await apiJson("/api/settings", { method: "PUT", body: JSON.stringify({ autonomy_level: e.target.value }) });
                setNotice(`已更新自主等級為 ${e.target.value}`);
                await reload();
                onRefreshWorkspace();
              }}
            >
              <option value="L1">L1 唯讀分析</option>
              <option value="L2">L2 寫入前審批</option>
              <option value="L3">L3 全自動（搭配一鍵 Undo）</option>
            </select>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {(["gemini", "openai", "anthropic"] as const).map((prov) => (
              <span key={prov} className={`ln-badge ${settings?.keys_status?.[prov] ? "ln-badge-ok" : "ln-badge-warn"}`}>
                {prov.toUpperCase()}：{settings?.keys_status?.[prov] ? "已加密儲存" : "未設定"}
              </span>
            ))}
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <select className="ln-select" value={keyProvider} onChange={(e) => setKeyProvider(e.target.value as any)}>
              <option value="gemini">Google Gemini</option>
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
            </select>
            <input
              type="password"
              className="ln-input"
              style={{ flex: 1, minWidth: "200px" }}
              placeholder="貼上 BYOK API Key（Fernet 加密存於本機 secrets.enc）..."
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
            <button
              type="button"
              className="ln-btn ln-btn-primary ln-btn-sm"
              onClick={async () => {
                if (!apiKeyInput.trim()) return;
                await apiJson("/api/settings/keys", {
                  method: "PUT",
                  body: JSON.stringify({ provider: keyProvider, api_key: apiKeyInput.trim() }),
                });
                setApiKeyInput("");
                setNotice(`已加密儲存 ${keyProvider.toUpperCase()} 金鑰。`);
                await reload();
              }}
            >
              儲存金鑰
            </button>
          </div>
        </section>
      )}

      {tab === "audio" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ display: "flex", gap: "8px" }}>
            <input
              className="ln-input"
              style={{ flex: 1 }}
              placeholder="新團隊詞彙表名稱（例如：研發部、客戶專案）..."
              value={newGlossaryName}
              onChange={(e) => setNewGlossaryName(e.target.value)}
            />
            <button
              type="button"
              className="ln-btn ln-btn-primary ln-btn-sm"
              onClick={async () => {
                if (!newGlossaryName.trim()) return;
                await apiJson("/api/glossaries", {
                  method: "POST",
                  body: JSON.stringify({ name: newGlossaryName.trim(), members: [], terms: [] }),
                });
                setNewGlossaryName("");
                await reload();
              }}
            >
              建立詞庫
            </button>
          </div>

          <div>
            {glossaries.map((g) => (
              <div key={g.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 2px", borderBottom: "1px solid var(--border-subtle)" }}>
                <div>
                  <strong>{g.name}</strong>
                  <span className="ln-meta" style={{ marginLeft: "8px", fontSize: "12px" }}>
                    {(g.members || []).length} 位成員 · {(g.terms || []).length} 筆專有名詞
                  </span>
                </div>
                <button
                  type="button"
                  className="ln-btn ln-btn-sm"
                  style={{ whiteSpace: "nowrap", flexShrink: 0 }}
                  onClick={async () => {
                    await apiJson(`/api/glossaries/${g.id}/activate`, { method: "POST" });
                    setNotice(`已啟用詞庫：${g.name}`);
                    await reload();
                  }}
                >
                  設為預設
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
