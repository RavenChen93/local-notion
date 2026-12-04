import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Presentation as PresentationIcon,
  RefreshCw,
  Send,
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
  const [pdfLoading, setPdfLoading] = useState(true);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);

  // OpenJarvis direct file Q&A & summary drawer
  const [aiOpen, setAiOpen] = useState(false);
  const [aiQuestion, setAiQuestion] = useState("");
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);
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
        setPdfLoading(true);
        setVersionKey(st.version_key);
        setSyncNotice(`已偵測到本機檔案更新，畫面已自動同步最新原貌`);
        setTimeout(() => setSyncNotice(null), 4000);
      }
    } catch {
      // ignore transient stat errors
    }
  };

  useEffect(() => {
    versionRef.current = "init";
    setVersionKey("init");
    setPdfLoading(true);
    setAiOpen(false);
    setAiAnswer(null);
    setAiQuestion("");
    setSyncNotice(null);
    checkFileVersion(true);

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        checkFileVersion(false);
      }
    }, 3000);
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
    } catch {
      // ignore
    } finally {
      setOpening(false);
    }
  };

  const askOpenJarvis = async (promptText?: string) => {
    const q = (promptText ?? aiQuestion).trim() || `請用繁體中文精簡摘要「${fileName}」的核心重點、關鍵數據與待辦事項。`;
    setAiOpen(true);
    setAiBusy(true);
    try {
      const res = await apiJson<{ reply?: string; answer?: string; citations?: any[] }>("/api/ai/chat", {
        method: "POST",
        body: JSON.stringify({
          message: q,
          mentions: [{ type: "mounted_file", mount_id: mountId, rel_path: relPath }],
          use_graphrag: true,
        }),
      });
      setAiAnswer(res.reply || res.answer || "已完成分析。");
    } catch (err) {
      setAiAnswer(err instanceof Error ? err.message : "OpenJarvis 讀取失敗");
    } finally {
      setAiBusy(false);
    }
  };

  const pdfSrc = `/api/mounts/${encodeURIComponent(mountId)}/preview-pdf?rel_path=${encodeURIComponent(relPath)}&v=${encodeURIComponent(versionKey)}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: "calc(100vh - 68px)", width: "100%", background: "var(--bg-editor)" }}>
      {/* Clean MUJI single-row header */}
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
                  maxWidth: "46vw",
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
                0 跑版檢視 · OpenJarvis 可讀取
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
            disabled={aiBusy}
            onClick={() => askOpenJarvis()}
          >
            <Sparkles size={13} />
            {aiBusy ? "OpenJarvis 讀取中..." : "問 OpenJarvis / 摘要"}
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-sm"
            disabled={opening}
            onClick={openInDesktopOffice}
            title={`以本機 Microsoft ${appName} 開啟原檔`}
          >
            <ExternalLink size={13} />
            {opening ? "開啟中..." : `本機 ${appName}`}
          </button>
          <button
            type="button"
            className="ln-btn ln-btn-ghost ln-btn-sm"
            onClick={() => {
              const forced = `${Date.now()}`;
              versionRef.current = forced;
              setPdfLoading(true);
              setVersionKey(forced);
            }}
            title="重新整理檢視畫面"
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

      {aiOpen && (
        <div
          style={{
            padding: "12px 20px",
            background: "var(--bg-surface)",
            borderBottom: "1px solid var(--border-subtle)",
            display: "flex",
            flexDirection: "column",
            gap: 10,
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <span className="ln-meta" style={{ fontSize: 12, fontWeight: 600 }}>
              OpenJarvis 檔案問答（已載入「{fileName}」完整文字內容）
            </span>
            <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setAiOpen(false)}>
              <X size={13} />
            </button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!aiBusy && aiQuestion.trim()) askOpenJarvis(aiQuestion);
            }}
            style={{ display: "flex", gap: 8 }}
          >
            <input
              className="ln-input"
              style={{ flex: 1, fontSize: 13 }}
              placeholder="針對這份檔案內容向 OpenJarvis 提問（例如：列出所有關鍵數據與查核點）..."
              value={aiQuestion}
              onChange={(e) => setAiQuestion(e.target.value)}
            />
            <button type="submit" className="ln-btn ln-btn-primary ln-btn-sm" disabled={aiBusy || !aiQuestion.trim()}>
              <Send size={13} /> 提問
            </button>
          </form>
          {aiAnswer && (
            <div style={{ fontSize: 13, lineHeight: 1.65, color: "var(--ink-primary)", whiteSpace: "pre-wrap", maxHeight: "240px", overflowY: "auto" }}>
              {aiAnswer}
            </div>
          )}
        </div>
      )}

      {/* Full-Bleed 0-Layout-Shift Viewer */}
      <div style={{ flex: 1, minHeight: 0, width: "100%", position: "relative" }}>
        {pdfLoading && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "var(--bg-editor)",
              color: "var(--ink-muted)",
              fontSize: 13,
              zIndex: 2,
              pointerEvents: "none",
            }}
          >
            正在透過本機 Microsoft {appName} 載入零跑版原貌...
          </div>
        )}
        <iframe
          key={pdfSrc}
          title={fileName}
          src={pdfSrc}
          onLoad={() => setPdfLoading(false)}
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
