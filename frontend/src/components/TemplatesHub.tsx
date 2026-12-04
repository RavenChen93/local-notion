import { useEffect, useState } from "react";
import {
  Archive,
  Download,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  LayoutTemplate,
  Sparkles,
  Upload,
} from "lucide-react";
import { apiJson, PageSummary } from "../api";

interface Props {
  pages: PageSummary[];
  databases: Array<{ id: string; name: string; row_count: number }>;
  onNavigate: (route: string, label?: string) => void;
  onRefreshWorkspace: () => Promise<void>;
}

interface StarterTemplate {
  id: string;
  name: string;
  category: string;
  kind: "page" | "database";
  description: string;
}

export default function TemplatesHub({ pages, databases, onNavigate, onRefreshWorkspace }: Props) {
  const [tab, setTab] = useState<"templates" | "import" | "export" | "backup">("templates");
  const [templates, setTemplates] = useState<StarterTemplate[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [exportPageId, setExportPageId] = useState(pages[0]?.id || "");
  const [exportDbId, setExportDbId] = useState(databases[0]?.id || "");

  useEffect(() => {
    apiJson<{ items: StarterTemplate[] }>("/api/templates")
      .then((res) => setTemplates(res.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!exportPageId && pages[0]?.id) setExportPageId(pages[0].id);
    if (!exportDbId && databases[0]?.id) setExportDbId(databases[0].id);
  }, [pages, databases]);

  const applyTemplate = async (tpl: StarterTemplate) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiJson<{ kind: string; id: string; route: string }>(
        `/api/templates/${encodeURIComponent(tpl.id)}/apply`,
        { method: "POST" }
      );
      await onRefreshWorkspace();
      onNavigate(res.route, tpl.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "套用範本失敗");
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (endpoint: string, file: File, label: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiJson<any>(endpoint, { method: "POST", body: fd });
      await onRefreshWorkspace();
      if (res.restored_files !== undefined) {
        setNotice(`${label}完成：已還原 ${res.restored_files} 個檔案並重建全文索引。`);
      } else {
        setNotice(`${label}完成：共匯入 ${res.total || 0} 個項目。`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `${label}失敗`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ maxWidth: "780px", margin: "0 auto", padding: "8px 0 40px", display: "flex", flexDirection: "column", gap: "22px" }}>
      <header>
        <h1 style={{ margin: 0, fontSize: "26px", fontWeight: 700, letterSpacing: "-0.02em" }}>
          範本與匯入匯出
        </h1>
        <div className="ln-meta" style={{ marginTop: "4px" }}>
          套用精選範本、匯入 Notion 或 Excel、多格式匯出文件與整包工作區備份。
        </div>
      </header>

      <div className="mtg-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "templates"} className={`mtg-tab-btn ${tab === "templates" ? "active" : ""}`} onClick={() => setTab("templates")}>
          <LayoutTemplate size={14} /> 精選範本
        </button>
        <button type="button" role="tab" aria-selected={tab === "import"} className={`mtg-tab-btn ${tab === "import" ? "active" : ""}`} onClick={() => setTab("import")}>
          <Upload size={14} /> 匯入資料
        </button>
        <button type="button" role="tab" aria-selected={tab === "export"} className={`mtg-tab-btn ${tab === "export" ? "active" : ""}`} onClick={() => setTab("export")}>
          <Download size={14} /> 多格式匯出
        </button>
        <button type="button" role="tab" aria-selected={tab === "backup"} className={`mtg-tab-btn ${tab === "backup" ? "active" : ""}`} onClick={() => setTab("backup")}>
          <FolderArchive size={14} /> 整包備份
        </button>
      </div>

      {notice && <div className="ln-badge ln-badge-ok" style={{ padding: "8px 12px" }}>{notice}</div>}
      {error && <div className="ln-badge ln-badge-error" role="alert" style={{ padding: "8px 12px" }}>{error}</div>}

      {tab === "templates" && (
        <section>
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "16px",
                padding: "16px 4px",
                borderBottom: "1px solid var(--border-subtle)",
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <span style={{ fontWeight: 600, fontSize: "15px" }}>{tpl.name}</span>
                  <span className="ln-meta" style={{ fontSize: "11px", padding: "1px 6px", borderRadius: "4px", background: "var(--bg-surface)", border: "1px solid var(--border-subtle)" }}>
                    {tpl.kind === "database" ? "資料表" : "筆記"}
                  </span>
                  <span className="ln-meta" style={{ fontSize: "11.5px" }}>{tpl.category}</span>
                </div>
                <div style={{ fontSize: "13px", color: "var(--ink-secondary)", marginTop: "4px", lineHeight: 1.55 }}>
                  {tpl.description}
                </div>
              </div>
              <button
                type="button"
                className="ln-btn ln-btn-primary ln-btn-sm"
                disabled={busy}
                style={{ flexShrink: 0 }}
                onClick={() => applyTemplate(tpl)}
              >
                <Sparkles size={12} /> 套用範本
              </button>
            </div>
          ))}
        </section>
      )}

      {tab === "import" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px", padding: "16px 4px", borderBottom: "1px solid var(--border-subtle)", flexWrap: "wrap" }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600, fontSize: "15px" }}>
                <FileText size={16} color="var(--accent)" /> 匯入 Notion 匯出包（ZIP / MD / CSV）
              </div>
              <div className="ln-meta" style={{ marginTop: "4px" }}>
                自動將壓縮包內的 Markdown 轉為本機筆記、CSV 轉為智慧資料表。
              </div>
            </div>
            <label className="ln-btn ln-btn-sm" style={{ cursor: "pointer", flexShrink: 0 }}>
              <Upload size={13} /> 選擇檔案
              <input
                type="file"
                accept=".zip,.md,.csv"
                hidden
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUpload("/api/import/notion", f, "Notion 匯入");
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px", padding: "16px 4px", borderBottom: "1px solid var(--border-subtle)", flexWrap: "wrap" }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600, fontSize: "15px" }}>
                <FileSpreadsheet size={16} color="var(--accent)" /> 匯入 Excel 試算表（.xlsx）
              </div>
              <div className="ln-meta" style={{ marginTop: "4px" }}>
                自動解析工作表並偵測數字、日期與核取方塊欄位，轉成本機資料表。
              </div>
            </div>
            <label className="ln-btn ln-btn-sm" style={{ cursor: "pointer", flexShrink: 0 }}>
              <Upload size={13} /> 選擇 .xlsx
              <input
                type="file"
                accept=".xlsx"
                hidden
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUpload("/api/import/excel", f, "Excel 匯入");
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </section>
      )}

      {tab === "export" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          <div style={{ paddingBottom: "18px", borderBottom: "1px solid var(--border-subtle)", display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ fontWeight: 600, fontSize: "15px" }}>匯出筆記頁面</div>
            <select className="ln-select" style={{ maxWidth: "360px" }} value={exportPageId} onChange={(e) => setExportPageId(e.target.value)}>
              <option value="">選擇筆記頁面…</option>
              {pages.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {([["md", "Markdown"], ["docx", "Word (.docx)"], ["pdf", "PDF"], ["pptx", "簡報 (.pptx)"]] as const).map(([fmt, label]) => (
                <a
                  key={fmt}
                  className="ln-btn ln-btn-sm"
                  href={exportPageId ? `/api/export/page/${exportPageId}?format=${fmt}` : undefined}
                  download
                  style={{ textDecoration: "none", pointerEvents: exportPageId ? "auto" : "none", opacity: exportPageId ? 1 : 0.5 }}
                >
                  <Download size={12} /> {label}
                </a>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ fontWeight: 600, fontSize: "15px" }}>匯出資料表</div>
            <select className="ln-select" style={{ maxWidth: "360px" }} value={exportDbId} onChange={(e) => setExportDbId(e.target.value)}>
              <option value="">選擇資料表…</option>
              {databases.map((d) => (
                <option key={d.id} value={d.id}>{d.name} ({d.row_count} 筆)</option>
              ))}
            </select>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {([["xlsx", "Excel (.xlsx)"], ["csv", "CSV"], ["md", "Markdown"], ["pptx", "簡報表格 (.pptx)"]] as const).map(([fmt, label]) => (
                <a
                  key={fmt}
                  className="ln-btn ln-btn-sm"
                  href={exportDbId ? `/api/export/database/${exportDbId}?format=${fmt}` : undefined}
                  download
                  style={{ textDecoration: "none", pointerEvents: exportDbId ? "auto" : "none", opacity: exportDbId ? 1 : 0.5 }}
                >
                  <Download size={12} /> {label}
                </a>
              ))}
            </div>
          </div>
        </section>
      )}

      {tab === "backup" && (
        <section style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "16px", padding: "12px 0" }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 600, fontSize: "15px" }}>一鍵整包 ZIP 備份與換機還原</div>
            <div className="ln-meta" style={{ marginTop: "4px" }}>
              完整打包本機所有筆記、資料表、會議錄音、附件與詞庫，換電腦也能原封不動還原。
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <a className="ln-btn ln-btn-primary ln-btn-sm" href="/api/workspace/backup.zip" download style={{ textDecoration: "none" }}>
              <Archive size={13} /> 下載整包備份
            </a>
            <label className="ln-btn ln-btn-sm" style={{ cursor: "pointer" }}>
              <Upload size={13} /> 從 ZIP 還原
              <input
                type="file"
                accept=".zip"
                hidden
                disabled={busy}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleUpload("/api/workspace/restore", f, "工作區還原");
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        </section>
      )}
    </div>
  );
}
