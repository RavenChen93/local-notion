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
    <div style={{ maxWidth: "860px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "26px" }}>
      <header>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <LayoutTemplate size={22} color="var(--accent)" />
          <h1 style={{ margin: 0, fontSize: "24px", letterSpacing: "-0.02em" }}>範本庫與匯入匯出中心</h1>
        </div>
        <div className="ln-meta" style={{ marginTop: "4px" }}>
          一鍵套用常用筆記與表格範本、無痛匯入 Notion / Excel、匯出多格式文件與整包 Vault 備份還原。
        </div>
      </header>

      {notice && <div className="ln-badge ln-badge-ok" style={{ padding: "8px 12px" }}>{notice}</div>}
      {error && <div className="ln-badge ln-badge-error" role="alert" style={{ padding: "8px 12px" }}>{error}</div>}

      {/* 1. Starter Templates Gallery (L58) */}
      <section>
        <div className="mtg-section-label">精選範本庫（Starter Templates）</div>
        <div className="ln-gallery-grid">
          {templates.map((tpl) => (
            <div key={tpl.id} className="ln-gallery-card" style={{ cursor: "default" }}>
              <div className="ln-gallery-cover">
                <span className="ln-meta">{tpl.category}</span>
                <span className="ln-tag-pill ln-tag-amber">{tpl.kind === "database" ? "資料庫" : "筆記頁"}</span>
              </div>
              <div className="ln-gallery-body" style={{ display: "flex", flexDirection: "column", gap: "10px", flex: 1 }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "15px", marginBottom: "4px" }}>{tpl.name}</div>
                  <div className="ln-meta" style={{ lineHeight: 1.5 }}>{tpl.description}</div>
                </div>
                <button
                  type="button"
                  className="ln-btn ln-btn-primary ln-btn-sm"
                  disabled={busy}
                  style={{ alignSelf: "flex-start", marginTop: "auto" }}
                  onClick={() => applyTemplate(tpl)}
                >
                  <Sparkles size={12} /> 套用此範本
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Import Notion & Excel (L59) */}
      <section>
        <div className="mtg-section-label">匯入外部資料（Notion / Excel）</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "12px" }}>
          <div className="ln-surface" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600 }}>
              <FileText size={16} color="var(--accent)" /> 匯入 Notion 匯出包（ZIP / MD / CSV）
            </div>
            <div className="ln-meta">
              自動將壓縮包內的 `.md` 轉為本機筆記、`.csv` 轉為智慧資料庫表格。
            </div>
            <label className="ln-btn ln-btn-sm" style={{ alignSelf: "flex-start", cursor: "pointer" }}>
              <Upload size={13} /> 選擇 .zip / .md / .csv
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

          <div className="ln-surface" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 600 }}>
              <FileSpreadsheet size={16} color="var(--accent)" /> 匯入 Excel 試算表（.xlsx）
            </div>
            <div className="ln-meta">
              自動解析每個工作表、偵測數字／日期／核取方塊欄位並建立本機資料庫。
            </div>
            <label className="ln-btn ln-btn-sm" style={{ alignSelf: "flex-start", cursor: "pointer" }}>
              <Upload size={13} /> 選擇 .xlsx 檔案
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
        </div>
      </section>

      {/* 3. Multi-Format Export (L60) */}
      <section>
        <div className="mtg-section-label">多格式匯出（Markdown / Word / Excel / PDF / PPTX）</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "12px" }}>
          <div className="ln-surface" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ fontWeight: 600, fontSize: "14px" }}>匯出筆記頁面</div>
            <select className="ln-select" value={exportPageId} onChange={(e) => setExportPageId(e.target.value)}>
              <option value="">選擇筆記頁面…</option>
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {(
                [
                  ["md", "Markdown"],
                  ["docx", "Word (.docx)"],
                  ["pdf", "PDF"],
                  ["pptx", "簡報 (.pptx)"],
                ] as const
              ).map(([fmt, label]) => (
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

          <div className="ln-surface" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ fontWeight: 600, fontSize: "14px" }}>匯出資料庫表格</div>
            <select className="ln-select" value={exportDbId} onChange={(e) => setExportDbId(e.target.value)}>
              <option value="">選擇資料庫表格…</option>
              {databases.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.row_count})
                </option>
              ))}
            </select>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {(
                [
                  ["xlsx", "Excel (.xlsx)"],
                  ["csv", "CSV"],
                  ["md", "Markdown"],
                  ["pptx", "簡報表格 (.pptx)"],
                ] as const
              ).map(([fmt, label]) => (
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
        </div>
      </section>

      {/* 4. Full Workspace ZIP Backup & Restore (L62) */}
      <section>
        <div className="mtg-section-label">整包工作區備份與還原（Local Vault ZIP）</div>
        <div className="ln-surface" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <FolderArchive size={20} color="var(--accent)" />
            <div>
              <div style={{ fontWeight: 600, fontSize: "14px" }}>一鍵整包 ZIP 備份與換機還原</div>
              <div className="ln-meta">完整打包所有筆記、資料庫、會議錄音、附件與詞庫，離職換電腦秒還原。</div>
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <a className="ln-btn ln-btn-primary ln-btn-sm" href="/api/workspace/backup.zip" download style={{ textDecoration: "none" }}>
              <Archive size={13} /> 下載整包備份 ZIP
            </a>
            <label className="ln-btn ln-btn-sm" style={{ cursor: "pointer" }}>
              <Upload size={13} /> 從 ZIP 還原工作區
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
        </div>
      </section>
    </div>
  );
}
