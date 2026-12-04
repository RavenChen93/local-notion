import { useState } from "react";
import { CheckCircle2, Download, FileText, Table2, X, Zap } from "lucide-react";
import { apiJson } from "../api";

interface Props {
  open: boolean;
  databases: Array<{ id: string; name: string }>;
  onClose: () => void;
  onNavigate: (route: string) => void;
  onRefreshWorkspace: () => Promise<void>;
}

export default function QuickCaptureModal({
  open,
  databases,
  onClose,
  onNavigate,
  onRefreshWorkspace,
}: Props) {
  const [mode, setMode] = useState<"page" | "database">("page");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [tags, setTags] = useState("");
  const [dbId, setDbId] = useState(databases[0]?.id || "");
  const [submitting, setSubmitting] = useState(false);
  const [savedRoute, setSavedRoute] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !title.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiJson<{ route: string }>("/api/quick-capture", {
        method: "POST",
        body: JSON.stringify({
          mode,
          title: title.trim(),
          text: text.trim(),
          database_id: mode === "database" ? dbId || databases[0]?.id : undefined,
          tags: tags
            .split(/[,，\s]+/)
            .map((t) => t.trim())
            .filter(Boolean),
        }),
      });
      setSavedRoute(res.route);
      setTitle("");
      setText("");
      setTags("");
      await onRefreshWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : "快速擷取失敗");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(24, 21, 18, 0.42)",
        zIndex: 1300,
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
          width: "520px",
          maxWidth: "94vw",
          padding: "20px 22px",
          background: "var(--bg-elevated)",
          border: "1px solid var(--border-strong)",
          borderRadius: "10px",
          boxShadow: "0 18px 44px rgba(0, 0, 0, 0.28)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <strong style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "15.5px" }}>
            <Zap size={16} color="var(--accent)" /> 全域快速擷取（Quick Capture）
            <span className="ln-meta" style={{ fontSize: "11px", fontWeight: 400 }}>
              快捷鍵 Alt+Q
            </span>
          </strong>
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {/* Mode Toggle */}
        <div style={{ display: "flex", gap: "6px", marginBottom: "12px" }}>
          <button
            type="button"
            className={`ln-btn ln-btn-sm ${mode === "page" ? "ln-btn-primary" : ""}`}
            onClick={() => setMode("page")}
          >
            <FileText size={13} /> 寫入收件匣筆記（Inbox）
          </button>
          <button
            type="button"
            className={`ln-btn ln-btn-sm ${mode === "database" ? "ln-btn-primary" : ""}`}
            onClick={() => setMode("database")}
          >
            <Table2 size={13} /> 新增至資料庫表格
          </button>
        </div>

        {savedRoute && (
          <div
            className="ln-badge ln-badge-ok"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "8px 12px",
              marginBottom: "12px",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <CheckCircle2 size={14} /> 已成功擷取並寫入工作區！
            </span>
            <button
              type="button"
              className="ln-btn ln-btn-sm"
              onClick={() => {
                onClose();
                onNavigate(savedRoute);
              }}
            >
              立即查看
            </button>
          </div>
        )}

        {error && (
          <div className="ln-badge ln-badge-error" style={{ padding: "8px 12px", marginBottom: "10px" }}>
            {error}
          </div>
        )}

        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {mode === "database" && (
            <select
              className="ln-select"
              value={dbId || databases[0]?.id || ""}
              onChange={(e) => setDbId(e.target.value)}
            >
              {databases.map((d) => (
                <option key={d.id} value={d.id}>
                  目標資料庫：{d.name}
                </option>
              ))}
            </select>
          )}

          <input
            autoFocus
            className="ln-input"
            placeholder={mode === "database" ? "任務 / 紀錄標題..." : "主旨（選填）..."}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />

          <textarea
            className="ln-input"
            rows={3}
            placeholder="輸入靈感、待辦或摘錄內容（按 Ctrl+Enter 立即送出）..."
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                submit(e);
              }
            }}
          />

          {mode === "page" && (
            <input
              className="ln-input"
              placeholder="標籤（以空白或逗號分隔，如：idea 會議）"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: "6px",
              flexWrap: "wrap",
              gap: "8px",
            }}
          >
            <a
              className="ln-btn ln-btn-ghost ln-btn-sm"
              href="/api/quick-capture/hotkey-script"
              download
              style={{ textDecoration: "none", fontSize: "11.5px" }}
              title="下載 Windows 全域桌面快捷鍵腳本（在任何視窗按 Ctrl+Alt+Space 即可擷取）"
            >
              <Download size={12} /> 下載 Windows 系統全域快捷鍵 (.ahk)
            </a>
            <div style={{ display: "flex", gap: "6px" }}>
              <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={onClose}>
                關閉
              </button>
              <button type="submit" className="ln-btn ln-btn-primary ln-btn-sm" disabled={submitting}>
                <Zap size={13} /> {submitting ? "寫入中..." : "立即擷取"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
