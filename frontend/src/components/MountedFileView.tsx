import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Lock,
  Plus,
  Presentation as PresentationIcon,
  Save,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { apiJson } from "../api";
import NativeOfficeCanvas from "./NativeOfficeCanvas";
import OnlyOfficeEditor from "./OnlyOfficeEditor";

const OFFICE_ENGINE_EXTS = new Set([".docx", ".doc", ".pptx", ".ppt", ".xlsx", ".xls", ".odt", ".ods", ".odp"]);
const NATIVE_MS_OFFICE_EXTS = new Set([".docx", ".doc", ".pptx", ".ppt", ".xlsx", ".xls"]);

interface OfficeStatus {
  enabled: boolean;
  available: boolean;
  mode: "onlyoffice" | "fallback";
  server_url: string;
}

interface Props {
  mountId: string;
  relPath: string;
  onNavigate: (route: string, label?: string) => void;
}

interface StructuredPayload {
  mount_id: string;
  mount_label: string;
  name: string;
  rel_path: string;
  ext: string;
  read_only: boolean;
  size_bytes: number;
  kind: "markdown" | "text" | "csv" | "xlsx" | "docx" | "pptx" | "pdf" | "office_preview" | "image" | "unsupported";
  data: any;
}

export default function MountedFileView({ mountId, relPath, onNavigate }: Props) {
  const [doc, setDoc] = useState<StructuredPayload | null>(null);
  const [draft, setDraft] = useState<any>(null);
  const [viewMode, setViewMode] = useState<"visual" | "edit">("visual");
  const [previewNonce, setPreviewNonce] = useState(0);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [officeStatus, setOfficeStatus] = useState<OfficeStatus | null>(null);
  const [forceFallback, setForceFallback] = useState(false);

  const fileExt = (() => {
    const dot = relPath.lastIndexOf(".");
    return dot >= 0 ? relPath.slice(dot).toLowerCase() : "";
  })();
  const isOfficeEngineCandidate = OFFICE_ENGINE_EXTS.has(fileExt);
  const isNativeMsOffice = NATIVE_MS_OFFICE_EXTS.has(fileExt);

  const checkOfficeEngine = async (): Promise<OfficeStatus | null> => {
    if (!isOfficeEngineCandidate) {
      setOfficeStatus(null);
      return null;
    }
    try {
      const st = await apiJson<OfficeStatus>("/api/office/status");
      setOfficeStatus(st);
      return st;
    } catch {
      setOfficeStatus({ enabled: false, available: false, mode: "fallback", server_url: "" });
      return null;
    }
  };

  const loadFile = async () => {
    setLoading(true);
    setError(null);
    setSavedMsg(null);
    setAiSummary(null);
    setDirty(false);
    setActiveSheetIdx(0);
    setForceFallback(false);
    const st = await checkOfficeEngine();
    if (st?.available || isNativeMsOffice) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiJson<StructuredPayload>(
        `/api/mounts/${encodeURIComponent(mountId)}/structured?rel_path=${encodeURIComponent(relPath)}`
      );
      setDoc(res);
      setDraft(structuredClone(res.data));
      setViewMode(res.kind === "pptx" || res.kind === "docx" || res.kind === "office_preview" ? "visual" : "edit");
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法載入掛載檔案");
    } finally {
      setLoading(false);
    }
  };

  const switchToFallback = async () => {
    setForceFallback(true);
    if (!doc) {
      setLoading(true);
      try {
        const res = await apiJson<StructuredPayload>(
          `/api/mounts/${encodeURIComponent(mountId)}/structured?rel_path=${encodeURIComponent(relPath)}`
        );
        setDoc(res);
        setDraft(structuredClone(res.data));
        setViewMode(res.kind === "pptx" || res.kind === "docx" || res.kind === "office_preview" ? "visual" : "edit");
      } catch (err) {
        setError(err instanceof Error ? err.message : "無法載入掛載檔案");
      } finally {
        setLoading(false);
      }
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
      setPreviewNonce((n) => n + 1);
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

  const openExternal = async () => {
    try {
      await apiJson(`/api/mounts/${encodeURIComponent(mountId)}/open-external`, {
        method: "POST",
        body: JSON.stringify({ rel_path: relPath }),
      });
    } catch {
      // ignore
    }
  };

  if (isOfficeEngineCandidate && officeStatus?.available && !forceFallback) {
    return (
      <OnlyOfficeEditor
        key={`${mountId}:${relPath}`}
        mountId={mountId}
        relPath={relPath}
        onFallback={switchToFallback}
        onOpenExternal={openExternal}
      />
    );
  }

  if (isNativeMsOffice && !forceFallback) {
    return (
      <NativeOfficeCanvas
        key={`native:${mountId}:${relPath}`}
        mountId={mountId}
        relPath={relPath}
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

  const isEditableKind = ["markdown", "text", "csv", "xlsx", "docx", "pptx"].includes(doc.kind);
  const canEdit = isEditableKind && !doc.read_only;

  const KindIcon =
    doc.kind === "xlsx" || doc.kind === "csv"
      ? FileSpreadsheet
      : doc.kind === "pptx"
      ? PresentationIcon
      : doc.kind === "image"
      ? ImageIcon
      : FileText;

  return (
    <div style={{ maxWidth: doc.kind === "xlsx" || doc.kind === "csv" ? "1160px" : "860px", margin: "0 auto", padding: "20px 28px 48px", display: "flex", flexDirection: "column", gap: "18px" }}>
      {isOfficeEngineCandidate && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "10px",
            padding: "9px 14px",
            borderRadius: "6px",
            background: "var(--bg-surface)",
            border: "1px solid var(--border-subtle)",
            fontSize: "12.5px",
            color: "var(--ink-secondary)",
          }}
        >
          <span>
            {officeStatus?.available
              ? "目前使用本機輕量模式（完整 Office 引擎已就緒，可隨時切換回單一完整畫布編輯）。"
              : "尚未偵測到完整 Office 編輯引擎（ONLYOFFICE），已自動切換為零依賴輕量模式。"}
          </span>
          <div style={{ display: "flex", gap: "8px" }}>
            {officeStatus?.available ? (
              <button
                type="button"
                className="ln-btn ln-btn-primary ln-btn-sm"
                onClick={() => setForceFallback(false)}
              >
                切換回完整 Office 畫布
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="ln-btn ln-btn-sm"
                  onClick={async () => {
                    const st = await checkOfficeEngine();
                    if (st?.available) setForceFallback(false);
                  }}
                >
                  重新偵測引擎
                </button>
                <button
                  type="button"
                  className="ln-btn ln-btn-ghost ln-btn-sm"
                  onClick={() => onNavigate("/settings", "設定")}
                >
                  引擎設定
                </button>
              </>
            )}
          </div>
        </div>
      )}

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
            ) : null}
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
          <button type="button" className="ln-btn ln-btn-sm" disabled={aiBusy} onClick={summarizeWithAi}>
            <Sparkles size={13} /> {aiBusy ? "摘要中..." : "AI 摘要"}
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-ghost ln-btn-sm"
            onClick={openExternal}
            title="使用 Windows 預設程式開啟原檔"
          >
            <ExternalLink size={13} /> 本機開啟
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
          <div style={{ fontSize: "12.5px", fontWeight: 600, marginBottom: "6px" }}>AI 重點摘要</div>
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

      {/* 2. Excel (.xlsx) / CSV Inline Spreadsheet Editor */}
      {(doc.kind === "xlsx" || doc.kind === "csv") && Array.isArray(draft.sheets) && (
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

      {/* Visual vs Quick Text Edit Switcher for Word / PowerPoint */}
      {(doc.kind === "docx" || doc.kind === "pptx") && (
        <div className="mtg-tabs" style={{ marginTop: "-6px" }}>
          <button
            type="button"
            className={`mtg-tab-btn ${viewMode === "visual" ? "active" : ""}`}
            onClick={() => setViewMode("visual")}
          >
            原貌視覺預覽（完整排版）
          </button>
          <button
            type="button"
            className={`mtg-tab-btn ${viewMode === "edit" ? "active" : ""}`}
            onClick={() => setViewMode("edit")}
          >
            原地文字編輯（保留原檔格式）
          </button>
        </div>
      )}

      {/* Pixel-Perfect Office Visual Preview (Word / PowerPoint / Legacy .doc / .ppt) */}
      {((doc.kind === "docx" || doc.kind === "pptx") && viewMode === "visual") || doc.kind === "office_preview" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {doc.kind === "office_preview" && doc.ext === ".doc" && !doc.read_only && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", padding: "8px 12px", borderRadius: "6px", background: "var(--bg-surface)" }}>
              <span className="ln-meta">此檔為舊版 Word（.doc），目前顯示完整原貌預覽。</span>
              <button
                type="button"
                className="ln-btn ln-btn-primary ln-btn-sm"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  setError(null);
                  try {
                    const res = await apiJson<{ rel_path: string; name: string }>(
                      `/api/mounts/${encodeURIComponent(mountId)}/convert-to-docx`,
                      { method: "POST", body: JSON.stringify({ rel_path: relPath }) }
                    );
                    onNavigate(`/mount/${mountId}?path=${encodeURIComponent(res.rel_path)}`, res.name);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "轉換失敗");
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <Sparkles size={13} /> {saving ? "轉換中..." : "轉為 .docx 啟用原地編輯"}
              </button>
            </div>
          )}
          <iframe
            key={previewNonce}
            title={`${doc.name} 原貌預覽`}
            src={`/api/mounts/${encodeURIComponent(mountId)}/preview-pdf?rel_path=${encodeURIComponent(relPath)}&v=${previewNonce}`}
            style={{
              width: "100%",
              height: "75vh",
              border: "1px solid var(--border-subtle)",
              borderRadius: "8px",
              background: "var(--bg-elevated)",
            }}
          />
        </div>
      ) : null}

      {/* 3. Word (.docx) Inline Structured Editor (Preserves Merged Cells & Original Layout) */}
      {doc.kind === "docx" && viewMode === "edit" && Array.isArray(draft.blocks) && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div className="ln-meta" style={{ fontSize: "12px" }}>
            Word 文件原地編輯模式：支援合併儲存格並原地保留原檔字體、框線與版面，存檔前自動建立快照。
          </div>
          {draft.blocks.map((blk: any, bIdx: number) => (
            <div key={bIdx} style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              {blk.type === "table" && Array.isArray(blk.rows) ? (
                <div style={{ overflowX: "auto", border: "1px solid var(--border-strong)", borderRadius: "6px", background: "var(--bg-elevated)" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px", tableLayout: "auto" }}>
                    <tbody>
                      {blk.rows.map((r: any[], rIdx: number) => (
                        <tr key={rIdx}>
                          {r.map((cellObj: any, cIdx: number) => {
                            const isObj = cellObj && typeof cellObj === "object";
                            const val = isObj ? String(cellObj.text ?? "") : String(cellObj ?? "");
                            const colSpan = isObj ? Number(cellObj.colspan || 1) : 1;
                            const rowSpan = isObj ? Number(cellObj.rowspan || 1) : 1;
                            const lineCount = Math.max(1, val.split("\n").length, Math.ceil(val.length / 26));
                            return (
                              <td
                                key={cIdx}
                                colSpan={colSpan}
                                rowSpan={rowSpan}
                                style={{
                                  border: "1px solid var(--border-subtle)",
                                  padding: "4px 6px",
                                  verticalAlign: "top",
                                  minWidth: "90px",
                                  background: rIdx === 0 && colSpan === 1 ? "var(--bg-surface)" : "transparent",
                                }}
                              >
                                <textarea
                                  readOnly={!canEdit}
                                  spellCheck={false}
                                  rows={Math.min(8, lineCount)}
                                  value={val}
                                  onChange={(e) => {
                                    const next = structuredClone(draft);
                                    if (isObj) {
                                      next.blocks[bIdx].rows[rIdx][cIdx].text = e.target.value;
                                    } else {
                                      next.blocks[bIdx].rows[rIdx][cIdx] = e.target.value;
                                    }
                                    setDraft(next);
                                    setDirty(true);
                                  }}
                                  style={{
                                    width: "100%",
                                    border: "none",
                                    outline: "none",
                                    background: "transparent",
                                    color: "var(--ink-primary)",
                                    fontSize: "13px",
                                    lineHeight: 1.55,
                                    resize: "vertical",
                                    fontFamily: "var(--font-sans)",
                                  }}
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <textarea
                  readOnly={!canEdit}
                  spellCheck={false}
                  rows={blk.type.startsWith("heading") ? 1 : Math.max(1, Math.ceil((blk.text || "").length / 65))}
                  value={blk.text || ""}
                  onChange={(e) => {
                    const next = structuredClone(draft);
                    next.blocks[bIdx].text = e.target.value;
                    setDraft(next);
                    setDirty(true);
                  }}
                  style={{
                    width: "100%",
                    border: "1px solid transparent",
                    borderBottom: "1px solid var(--border-subtle)",
                    background: "transparent",
                    color: "var(--ink-primary)",
                    fontSize: blk.type === "heading_1" ? "20px" : blk.type === "heading_2" ? "17px" : "14.5px",
                    fontWeight: blk.type.startsWith("heading") ? 700 : 400,
                    lineHeight: 1.7,
                    padding: "6px 4px",
                    resize: "vertical",
                    fontFamily: "var(--font-sans)",
                  }}
                />
              )}
            </div>
          ))}
          {canEdit && (
            <div>
              <button
                type="button"
                className="ln-btn ln-btn-ghost ln-btn-sm"
                onClick={() => {
                  const next = structuredClone(draft);
                  next.blocks.push({ type: "paragraph", text: "" });
                  setDraft(next);
                  setDirty(true);
                }}
              >
                <Plus size={13} /> 新增段落
              </button>
            </div>
          )}
        </div>
      )}

      {/* 4. PowerPoint (.pptx) In-Place Slide Text Editor */}
      {doc.kind === "pptx" && viewMode === "edit" && Array.isArray(draft.slides) && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          <div className="ln-meta" style={{ fontSize: "12px" }}>
            簡報原地文字編輯模式：修改各頁標題、內文與表格並回存，完整保留原簡報母片與版面座標。
          </div>
          {draft.slides.map((sl: any, sIdx: number) => (
            <div
              key={sl.slide_number}
              style={{
                padding: "16px 18px",
                borderRadius: "8px",
                border: "1px solid var(--border-subtle)",
                background: "var(--bg-elevated)",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              <div className="ln-meta" style={{ fontFamily: "var(--font-mono)", fontSize: "11.5px", fontWeight: 600 }}>
                SLIDE {String(sl.slide_number).padStart(2, "0")}
              </div>
              {sl.shapes.length === 0 ? (
                <div className="ln-meta">此頁無可編輯文字框。</div>
              ) : (
                sl.shapes.map((sh: any, shIdx: number) =>
                  sh.kind === "table" && Array.isArray(sh.rows) ? (
                    <div key={sh.shape_index} style={{ overflowX: "auto", border: "1px solid var(--border-subtle)", borderRadius: "6px" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
                        <tbody>
                          {sh.rows.map((r: string[], rIdx: number) => (
                            <tr key={rIdx}>
                              {r.map((val: string, cIdx: number) => (
                                <td key={cIdx} style={{ border: "1px solid var(--border-subtle)", padding: 0 }}>
                                  <input
                                    readOnly={!canEdit}
                                    value={val}
                                    onChange={(e) => {
                                      const next = structuredClone(draft);
                                      next.slides[sIdx].shapes[shIdx].rows[rIdx][cIdx] = e.target.value;
                                      setDraft(next);
                                      setDirty(true);
                                    }}
                                    style={{ width: "100%", border: "none", background: "transparent", color: "var(--ink-primary)", padding: "5px 8px" }}
                                  />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <textarea
                      key={sh.shape_index}
                      readOnly={!canEdit}
                      rows={sh.is_title ? 1 : Math.max(2, (sh.text || "").split("\n").length)}
                      value={sh.text || ""}
                      onChange={(e) => {
                        const next = structuredClone(draft);
                        next.slides[sIdx].shapes[shIdx].text = e.target.value;
                        setDraft(next);
                        setDirty(true);
                      }}
                      style={{
                        width: "100%",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: "6px",
                        background: "var(--bg-surface)",
                        color: "var(--ink-primary)",
                        padding: "8px 10px",
                        fontSize: sh.is_title ? "16px" : "13.5px",
                        fontWeight: sh.is_title ? 700 : 400,
                        lineHeight: 1.6,
                        fontFamily: "var(--font-sans)",
                      }}
                    />
                  )
                )
              )}
            </div>
          ))}
        </div>
      )}

      {/* 5. Inline PDF Viewer */}
      {doc.kind === "pdf" && (
        <iframe
          title={doc.name}
          src={draft.raw_url}
          style={{
            width: "100%",
            height: "72vh",
            border: "1px solid var(--border-subtle)",
            borderRadius: "8px",
            background: "var(--bg-elevated)",
          }}
        />
      )}

      {/* 6. Inline Image Preview */}
      {doc.kind === "image" && (
        <div style={{ textAlign: "center", padding: "16px", background: "var(--bg-surface)", borderRadius: "8px" }}>
          <img
            src={draft.raw_url}
            alt={doc.name}
            style={{ maxWidth: "100%", maxHeight: "72vh", borderRadius: "6px" }}
          />
        </div>
      )}

      {/* 7. Unsupported Binary Fallback (with 1-click legacy .doc -> .docx converter) */}
      {doc.kind === "unsupported" && (
        <div style={{ padding: "28px", textAlign: "center", background: "var(--bg-surface)", borderRadius: "8px", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
          <div style={{ fontWeight: 600 }}>
            {doc.ext === ".doc"
              ? "此檔為舊版 Word 97–2003 二進位格式（.doc），無法直接原地編輯"
              : `此格式暫不支援畫布原地編輯（${doc.ext || "未知格式"}）`}
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", justifyContent: "center" }}>
            {doc.ext === ".doc" && !doc.read_only && (
              <button
                type="button"
                className="ln-btn ln-btn-primary ln-btn-sm"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  setError(null);
                  try {
                    const res = await apiJson<{ rel_path: string; name: string }>(
                      `/api/mounts/${encodeURIComponent(mountId)}/convert-to-docx`,
                      { method: "POST", body: JSON.stringify({ rel_path: relPath }) }
                    );
                    onNavigate(`/mount/${mountId}?path=${encodeURIComponent(res.rel_path)}`, res.name);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "轉換失敗");
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <Sparkles size={13} /> {saving ? "轉換中..." : "一鍵轉為 .docx 並開啟編輯"}
              </button>
            )}
            <button type="button" className={`ln-btn ${doc.ext === ".doc" && !doc.read_only ? "" : "ln-btn-primary"} ln-btn-sm`} onClick={openExternal}>
              <ExternalLink size={13} /> 使用 Windows 預設程式開啟
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
