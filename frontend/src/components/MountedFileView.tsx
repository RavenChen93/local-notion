import { useEffect, useState } from "react";
import {
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Lock,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { apiJson } from "../api";
import NativeOfficeCanvas from "./NativeOfficeCanvas";

const MS_OFFICE_PDF_EXTS = new Set([".docx", ".doc", ".pptx", ".ppt", ".xlsx", ".xls"]);

interface Props {
  mountId: string;
  relPath: string;
  onNavigate: (route: string, label?: string) => void;
  onOpenJarvis?: () => void;
}

interface StructuredPayload {
  mount_id: string;
  mount_label: string;
  name: string;
  rel_path: string;
  ext: string;
  read_only: boolean;
  size_bytes: number;
  kind: "markdown" | "text" | "csv" | "pdf" | "image" | "unsupported";
  data: any;
}

export default function MountedFileView({ mountId, relPath, onOpenJarvis }: Props) {
  const [doc, setDoc] = useState<StructuredPayload | null>(null);
  const [draft, setDraft] = useState<any>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  const fileExt = (() => {
    const dot = relPath.lastIndexOf(".");
    return dot >= 0 ? relPath.slice(dot).toLowerCase() : "";
  })();
  const isMsOfficePdf = MS_OFFICE_PDF_EXTS.has(fileExt);

  const loadFile = async () => {
    setLoading(true);
    setError(null);
    setSavedMsg(null);
    setAiSummary(null);
    setDirty(false);
    setActiveSheetIdx(0);
    if (isMsOfficePdf) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiJson<StructuredPayload>(
        `/api/mounts/${encodeURIComponent(mountId)}/structured?rel_path=${encodeURIComponent(relPath)}`
      );
      setDoc(res);
      setDraft(structuredClone(res.data));
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法載入掛載檔案");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFile();
  }, [mountId, relPath]);

  const handleSave = async () => {
    if (!doc || doc.read_only || !draft) return;
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await apiJson<{ saved: boolean; snapshot_id?: string | null }>(
        `/api/mounts/${encodeURIComponent(mountId)}/structured`,
        {
          method: "PUT",
          body: JSON.stringify({ rel_path: relPath, data: draft }),
        }
      );
      setDirty(false);
      setSavedMsg(res.snapshot_id ? "已原地存檔（並自動建立寫前快照）" : "已原地存檔");
      setTimeout(() => setSavedMsg(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "儲存失敗");
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        if (dirty && doc && !doc.read_only) {
          e.preventDefault();
          handleSave();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, doc, draft]);

  const summarizeWithAi = async () => {
    if (!doc) return;
    setAiBusy(true);
    setError(null);
    try {
      const res = await apiJson<{ reply?: string; answer?: string }>("/api/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          message: `請用繁體中文精簡摘要掛載檔案「${doc.mount_label}/${doc.rel_path}」的核心重點與 3 項關鍵資訊。`,
          mentions: [{ type: "mounted_file", mount_id: mountId, rel_path: relPath }],
          use_graphrag: true,
        }),
      });
      setAiSummary(res.reply || res.answer || "已完成摘要。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI 摘要失敗");
    } finally {
      setAiBusy(false);
    }
  };

  // All MS Office files (.docx/.doc/.pptx/.ppt/.xlsx/.xls) render as pure 0-layout-shift PDF + OpenJarvis Q&A
  if (isMsOfficePdf) {
    return (
      <NativeOfficeCanvas
        key={`office-pdf:${mountId}:${relPath}`}
        mountId={mountId}
        relPath={relPath}
        onOpenJarvis={onOpenJarvis}
      />
    );
  }

  if (loading) return <div className="ln-meta" style={{ padding: "24px 0" }}>載入本機檔案中...</div>;
  if (error && !doc) {
    return (
      <div className="ln-badge ln-badge-error" role="alert" style={{ padding: "10px 14px" }}>
        {error}
      </div>
    );
  }
  if (!doc || !draft) return null;

  const isEditableKind = ["markdown", "text", "csv"].includes(doc.kind);
  const canEdit = isEditableKind && !doc.read_only;

  const KindIcon =
    doc.kind === "csv"
      ? FileSpreadsheet
      : doc.kind === "image"
      ? ImageIcon
      : FileText;

  return (
    <div style={{ maxWidth: doc.kind === "csv" ? "1160px" : "860px", margin: "0 auto", padding: "20px 28px 48px", display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Frameless MUJI Header */}
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "12px", paddingBottom: "14px", borderBottom: "1px solid var(--border-subtle)" }}>
        <div style={{ minWidth: "240px", flex: "1 1 280px", overflow: "hidden" }}>
          <div className="ln-meta" style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", marginBottom: "6px", minWidth: 0 }}>
            <FolderOpen size={12} style={{ flexShrink: 0 }} />
            <span style={{ whiteSpace: "nowrap", flexShrink: 0 }}>{doc.mount_label}</span>
            <span style={{ flexShrink: 0 }}>/</span>
            <span style={{ fontFamily: "var(--font-mono)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{doc.rel_path}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <KindIcon size={20} color="var(--accent)" style={{ flexShrink: 0 }} />
            <h1 style={{ margin: 0, fontSize: "22px", fontWeight: 700, letterSpacing: "-0.02em" }}>
              {doc.name}
            </h1>
            {doc.read_only ? (
              <span className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11.5px", padding: "2px 8px", borderRadius: "4px", background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", whiteSpace: "nowrap" }}>
                <Lock size={11} /> 唯讀模式
              </span>
            ) : isEditableKind ? (
              <span className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11.5px", padding: "2px 8px", borderRadius: "4px", background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", whiteSpace: "nowrap" }}>
                <ShieldCheck size={11} color="var(--success)" /> 原地編輯 · 自動快照
              </span>
            ) : (
              <span className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "11.5px", padding: "2px 8px", borderRadius: "4px", background: "var(--bg-surface)", border: "1px solid var(--border-subtle)", whiteSpace: "nowrap" }}>
                <ShieldCheck size={11} color="var(--success)" /> 純閱讀 · OpenJarvis 可讀取
              </span>
            )}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
          {canEdit && (
            <button
              type="button"
              className="ln-btn ln-btn-primary ln-btn-sm"
              disabled={saving || !dirty}
              onClick={handleSave}
            >
              <Save size={13} /> {saving ? "儲存中..." : dirty ? "儲存變更 (Ctrl+S)" : "已同步"}
            </button>
          )}
          <button type="button" className="ln-btn ln-btn-primary ln-btn-sm" disabled={aiBusy} onClick={summarizeWithAi}>
            <Sparkles size={13} /> {aiBusy ? "OpenJarvis 摘要中..." : "AI 摘要"}
          </button>
        </div>
      </header>

      {error && (
        <div className="ln-badge ln-badge-error" role="alert" style={{ padding: "8px 12px" }}>
          {error}
        </div>
      )}
      {savedMsg && (
        <div className="ln-badge ln-badge-ok" style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "8px 12px" }}>
          <CheckCircle2 size={14} /> {savedMsg}
        </div>
      )}

      {aiSummary && (
        <section
          style={{
            padding: "14px 16px",
            borderLeft: "2.5px solid var(--accent)",
            background: "var(--bg-surface)",
            borderRadius: "0 6px 6px 0",
          }}
        >
          <div style={{ fontSize: "12.5px", fontWeight: 600, marginBottom: "6px" }}>OpenJarvis 重點摘要</div>
          <div style={{ fontSize: "13.5px", lineHeight: 1.7, whiteSpace: "pre-wrap", color: "var(--ink-secondary)" }}>
            {aiSummary}
          </div>
        </section>
      )}

      {/* 1. Markdown / Plain Text Editor */}
      {(doc.kind === "markdown" || doc.kind === "text") && (
        <textarea
          className="ln-input"
          readOnly={!canEdit}
          value={draft.content || ""}
          onChange={(e) => {
            setDraft({ ...draft, content: e.target.value });
            setDirty(true);
          }}
          style={{
            width: "100%",
            minHeight: "62vh",
            fontFamily: doc.kind === "text" ? "var(--font-mono)" : "var(--font-sans)",
            fontSize: doc.kind === "text" ? "13.5px" : "15px",
            lineHeight: 1.75,
            padding: "18px 20px",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-subtle)",
            borderRadius: "8px",
            resize: "vertical",
          }}
        />
      )}

      {/* 2. CSV Inline Spreadsheet Editor */}
      {doc.kind === "csv" && Array.isArray(draft.sheets) && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
            <div className="mtg-tabs" style={{ borderBottom: "none", margin: 0 }}>
              {draft.sheets.map((sh: any, idx: number) => (
                <button
                  key={sh.name}
                  type="button"
                  className={`mtg-tab-btn ${idx === activeSheetIdx ? "active" : ""}`}
                  onClick={() => setActiveSheetIdx(idx)}
                >
                  {sh.name}
                </button>
              ))}
            </div>
            {canEdit && (
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  className="ln-btn ln-btn-sm"
                  onClick={() => {
                    const next = structuredClone(draft);
                    const rows: string[][] = next.sheets[activeSheetIdx].rows;
                    const colCount = Math.max(1, rows[0]?.length || 2);
                    rows.push(Array(colCount).fill(""));
                    setDraft(next);
                    setDirty(true);
                  }}
                >
                  <Plus size={12} /> 新增列
                </button>
                <button
                  type="button"
                  className="ln-btn ln-btn-sm"
                  onClick={() => {
                    const next = structuredClone(draft);
                    const rows: string[][] = next.sheets[activeSheetIdx].rows;
                    rows.forEach((r: string[], i: number) => r.push(i === 0 ? `欄位 ${r.length + 1}` : ""));
                    setDraft(next);
                    setDirty(true);
                  }}
                >
                  <Plus size={12} /> 新增欄
                </button>
              </div>
            )}
          </div>

          <div style={{ overflowX: "auto", border: "1px solid var(--border-subtle)", borderRadius: "8px", background: "var(--bg-elevated)" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <tbody>
                {(draft.sheets[activeSheetIdx]?.rows || []).map((row: string[], rIdx: number) => (
                  <tr key={rIdx} style={{ background: rIdx === 0 ? "var(--bg-surface)" : "transparent" }}>
                    <td className="ln-meta" style={{ padding: "6px 8px", borderRight: "1px solid var(--border-subtle)", borderBottom: "1px solid var(--border-subtle)", width: "42px", textAlign: "center", fontFamily: "var(--font-mono)", fontSize: "11px" }}>
                      {rIdx + 1}
                    </td>
                    {row.map((cellVal: string, cIdx: number) => (
                      <td key={cIdx} style={{ borderRight: "1px solid var(--border-subtle)", borderBottom: "1px solid var(--border-subtle)", padding: 0, minWidth: "120px" }}>
                        <input
                          readOnly={!canEdit}
                          value={cellVal}
                          onChange={(e) => {
                            const next = structuredClone(draft);
                            next.sheets[activeSheetIdx].rows[rIdx][cIdx] = e.target.value;
                            setDraft(next);
                            setDirty(true);
                          }}
                          style={{
                            width: "100%",
                            border: "none",
                            outline: "none",
                            background: "transparent",
                            color: "var(--ink-primary)",
                            fontWeight: rIdx === 0 ? 600 : 400,
                            padding: "7px 10px",
                            fontSize: "13px",
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Inline PDF Viewer */}
      {doc.kind === "pdf" && (
        <iframe
          title={doc.name}
          src={draft.raw_url}
          style={{
            width: "100%",
            height: "76vh",
            border: "1px solid var(--border-subtle)",
            borderRadius: "8px",
            background: "var(--bg-elevated)",
          }}
        />
      )}

      {/* 4. Inline Image Preview */}
      {doc.kind === "image" && (
        <div style={{ textAlign: "center", padding: "16px", background: "var(--bg-surface)", borderRadius: "8px" }}>
          <img
            src={draft.raw_url}
            alt={doc.name}
            style={{ maxWidth: "100%", maxHeight: "72vh", borderRadius: "6px" }}
          />
        </div>
      )}

      {/* 5. Unsupported Binary Fallback */}
      {doc.kind === "unsupported" && (
        <div style={{ padding: "28px", textAlign: "center", background: "var(--bg-surface)", borderRadius: "8px", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
          <div style={{ fontWeight: 600 }}>
            此檔案格式暫不支援頁面內閱讀（{doc.ext || "未知格式"}）
          </div>
        </div>
      )}
    </div>
  );
}
