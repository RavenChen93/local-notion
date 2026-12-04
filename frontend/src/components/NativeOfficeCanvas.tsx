import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Presentation as PresentationIcon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { apiJson } from "../api";

interface Props {
  mountId: string;
  relPath: string;
  mountLabel?: string;
}

function getOfficeAppMeta(ext: string) {
  if (ext === ".pptx" || ext === ".ppt") {
    return { appName: "PowerPoint", Icon: PresentationIcon };
  }
  if (ext === ".xlsx" || ext === ".xls") {
    return { appName: "Excel", Icon: FileSpreadsheet };
  }
  return { appName: "Word", Icon: FileText };
}

export default function NativeOfficeCanvas({ mountId, relPath, mountLabel }: Props) {
  const fileName = relPath.split("/").pop() || relPath;
  const dot = fileName.lastIndexOf(".");
  const ext = dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
  const { appName, Icon } = getOfficeAppMeta(ext);

  const [versionKey, setVersionKey] = useState<string>("init");
  const versionRef = useRef<string>("init");
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  const checkFileVersion = async (isInitial = false) => {
    try {
      const st = await apiJson<{ version_key: string }>(
        `/api/mounts/${encodeURIComponent(mountId)}/stat?rel_path=${encodeURIComponent(relPath)}`
      );
      if (isInitial || versionRef.current === "init") {
        versionRef.current = st.version_key;
        setVersionKey(st.version_key);
      } else if (st.version_key && st.version_key !== versionRef.current) {
        versionRef.current = st.version_key;
        setVersionKey(st.version_key);
        setSyncNotice(`已偵測到 ${appName} 存檔，畫面已自動同步最新原貌`);
        setTimeout(() => setSyncNotice(null), 4000);
      }
    } catch {
      // ignore transient stat errors
    }
  };

  useEffect(() => {
    versionRef.current = "init";
    setVersionKey("init");
    setAiSummary(null);
    setSyncNotice(null);
    checkFileVersion(true);

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        checkFileVersion(false);
      }
    }, 2500);
    const onFocus = () => checkFileVersion(false);
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [mountId, relPath]);

  const openInDesktopOffice = async () => {
    setOpening(true);
    try {
      await apiJson(`/api/mounts/${encodeURIComponent(mountId)}/open-external`, {
        method: "POST",
        body: JSON.stringify({ rel_path: relPath }),
      });
      setSyncNotice(`已於本機 Microsoft ${appName} 開啟原檔；存檔（Ctrl+S）後此畫布會自動更新`);
      setTimeout(() => setSyncNotice(null), 5500);
    } catch {
      // ignore
    } finally {
      setOpening(false);
    }
  };

  const summarizeWithAi = async () => {
    setAiBusy(true);
    try {
      const res = await apiJson<{ reply?: string; answer?: string }>("/api/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          message: `請用繁體中文精簡摘要掛載檔案「${mountLabel || mountId}/${relPath}」的核心重點與 3 項關鍵資訊。`,
          use_graphrag: true,
        }),
      });
      setAiSummary(res.reply || res.answer || "已完成摘要。");
    } catch (err) {
      setAiSummary(err instanceof Error ? err.message : "AI 摘要失敗");
    } finally {
      setAiBusy(false);
    }
  };

  const pdfSrc = `/api/mounts/${encodeURIComponent(mountId)}/preview-pdf?rel_path=${encodeURIComponent(relPath)}&v=${encodeURIComponent(versionKey)}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: "calc(100vh - 68px)", width: "100%", background: "var(--bg-editor)" }}>
      {/* Clean MUJI single-row top bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "8px 14px",
          padding: "10px 20px",
          borderBottom: "1px solid var(--border-subtle)",
          background: "var(--bg-surface)",
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: "1 1 260px" }}>
          <Icon size={17} color="var(--accent)" style={{ flexShrink: 0 }} />
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span
                style={{
                  fontSize: 14,
                  fontWeight: 600,
                  color: "var(--ink-primary)",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: "48vw",
                }}
                title={relPath}
              >
                {fileName}
              </span>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 11,
                  color: "#3f6212",
                  background: "var(--bg-editor)",
                  border: "1px solid var(--border-subtle)",
                  borderRadius: 4,
                  padding: "2px 7px",
                  flexShrink: 0,
                }}
              >
                <ShieldCheck size={12} />
                微軟 {appName} 原貌 · 0 跑版
              </span>
            </div>
            {mountLabel && (
              <div className="ln-meta" style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11.5, marginTop: 2 }}>
                <FolderOpen size={11} />
                <span>{mountLabel}</span>
                <span>/</span>
                <span style={{ fontFamily: "var(--font-mono)" }}>{relPath}</span>
              </div>
            )}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            className="ln-btn ln-btn-primary ln-btn-sm"
            disabled={opening}
            onClick={openInDesktopOffice}
            title={`以本機 Microsoft ${appName} 開啟原檔編輯，存檔後自動刷新`}
          >
            <ExternalLink size={13} />
            {opening ? "開啟中..." : `在 ${appName} 中編輯`}
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            disabled={aiBusy}
            onClick={summarizeWithAi}
          >
            <Sparkles size={13} />
            {aiBusy ? "摘要中..." : "AI 摘要"}
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-ghost ln-btn-sm"
            onClick={() => {
              const forced = `${Date.now()}`;
              versionRef.current = forced;
              setVersionKey(forced);
            }}
            title="立即重新整理微軟 Office 原貌"
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </div>

      {syncNotice && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "8px 20px",
            background: "rgba(63, 98, 18, 0.08)",
            borderBottom: "1px solid var(--border-subtle)",
            fontSize: 12.5,
            color: "var(--ink-primary)",
            flexShrink: 0,
          }}
        >
          <CheckCircle2 size={14} color="#3f6212" />
          <span>{syncNotice}</span>
        </div>
      )}

      {aiSummary && (
        <div
          style={{
            padding: "12px 20px",
            background: "var(--bg-surface)",
            borderBottom: "1px solid var(--border-subtle)",
            fontSize: 13,
            lineHeight: 1.65,
            color: "var(--ink-primary)",
            whiteSpace: "pre-wrap",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <span className="ln-meta" style={{ fontSize: 11.5, fontWeight: 600 }}>AI 檔案重點摘要</span>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setAiSummary(null)}>
              <X size={13} />
            </button>
          </div>
          {aiSummary}
        </div>
      )}

      {/* 100% Edge-to-Edge Zero-Layout-Shift Microsoft Office Rendered Canvas */}
      <div style={{ flex: 1, minHeight: 0, width: "100%", position: "relative" }}>
        <iframe
          key={pdfSrc}
          title={fileName}
          src={pdfSrc}
          style={{
            width: "100%",
            height: "100%",
            border: "none",
            display: "block",
            background: "var(--bg-editor)",
          }}
        />
      </div>
    </div>
  );
}
