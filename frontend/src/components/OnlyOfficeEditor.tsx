import { useEffect, useRef, useState } from "react";
import { AlertCircle, ExternalLink, RefreshCw, ShieldCheck } from "lucide-react";
import { apiJson } from "../api";

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (placeholderId: string, config: Record<string, any>) => {
        destroyEditor?: () => void;
      };
    };
  }
}

interface Props {
  mountId: string;
  relPath: string;
  onFallback?: () => void;
  onOpenExternal?: () => void;
}

interface EditorConfigResponse {
  server_url: string;
  api_js_url: string;
  config: Record<string, any>;
  mount_label: string;
  name: string;
  read_only: boolean;
}

function loadOnlyOfficeScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.DocsAPI?.DocEditor) {
      resolve();
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(`script[data-onlyoffice-sdk="${src}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("無法載入 ONLYOFFICE SDK")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.dataset.onlyofficeSdk = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`無法連線至 Office 引擎：${src}`));
    document.head.appendChild(script);
  });
}

export default function OnlyOfficeEditor({ mountId, relPath, onFallback, onOpenExternal }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<{ destroyEditor?: () => void } | null>(null);
  const [meta, setMeta] = useState<EditorConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const destroyCurrent = () => {
    if (editorRef.current?.destroyEditor) {
      try {
        editorRef.current.destroyEditor();
      } catch {
        // ignore cleanup errors
      }
      editorRef.current = null;
    }
    if (hostRef.current) {
      hostRef.current.innerHTML = "";
    }
  };

  const boot = async (cancelledRef?: { current: boolean }) => {
    setLoading(true);
    setError(null);
    destroyCurrent();

    try {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      const res = await apiJson<EditorConfigResponse>(
        `/api/office/editor-config?mount_id=${encodeURIComponent(mountId)}&rel_path=${encodeURIComponent(relPath)}&theme=${isDark ? "dark" : "light"}`
      );
      if (cancelledRef?.current) return;
      setMeta(res);
      await loadOnlyOfficeScript(res.api_js_url);
      if (cancelledRef?.current) return;
      if (!window.DocsAPI?.DocEditor) {
        throw new Error("ONLYOFFICE DocsAPI 初始化失敗");
      }

      const host = hostRef.current;
      if (!host) return;
      // Imperatively create an inner placeholder that ONLYOFFICE replaces with its iframe
      // so React never loses track of its own DOM node during unmount/file switch.
      host.innerHTML = "";
      const placeholderId = `onlyoffice-slot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const slot = document.createElement("div");
      slot.id = placeholderId;
      slot.style.width = "100%";
      slot.style.height = "100%";
      host.appendChild(slot);

      editorRef.current = new window.DocsAPI.DocEditor(placeholderId, {
        ...res.config,
        width: "100%",
        height: "100%",
        events: {
          onAppReady: () => {
            if (!cancelledRef?.current) setLoading(false);
          },
          onError: (evt: any) => {
            if (cancelledRef?.current) return;
            setLoading(false);
            setError(`Office 引擎回報錯誤（${evt?.data?.errorCode ?? "unknown"}）：${evt?.data?.errorDescription ?? "請確認容器可連線至本機 Local Notion+"}`);
          },
        },
      });
      setTimeout(() => {
        if (!cancelledRef?.current) setLoading(false);
      }, 1800);
    } catch (err) {
      if (cancelledRef?.current) return;
      setLoading(false);
      setError(err instanceof Error ? err.message : "無法啟動完整 Office 編輯器");
    }
  };

  useEffect(() => {
    const cancelled = { current: false };
    boot(cancelled);
    return () => {
      cancelled.current = true;
      destroyCurrent();
    };
  }, [mountId, relPath]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: "calc(100vh - 68px)", width: "100%", background: "var(--bg-editor)" }}>
      {/* Minimal MUJI top strip: filename + direct-save badge + fallback/external controls */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "8px 12px",
          padding: "8px 18px",
          borderBottom: "1px solid var(--border-subtle)",
          background: "var(--bg-surface)",
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
          <span
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: "var(--ink-primary)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={`${meta?.mount_label ?? ""} / ${relPath}`}
          >
            {meta?.name ?? relPath.split("/").pop()}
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
            {meta?.read_only ? "唯讀檢視" : "完整編輯 · 自動回存原檔"}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          {onFallback && (
            <button
              type="button"
              onClick={onFallback}
              style={{
                border: "1px solid var(--border-subtle)",
                background: "transparent",
                color: "var(--ink-secondary)",
                borderRadius: 6,
                padding: "4px 10px",
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              切換輕量模式
            </button>
          )}
          {onOpenExternal && (
            <button
              type="button"
              onClick={onOpenExternal}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                border: "1px solid var(--border-subtle)",
                background: "transparent",
                color: "var(--ink-secondary)",
                borderRadius: 6,
                padding: "4px 10px",
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              <ExternalLink size={12} />
              本機開啟
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: "10px 18px",
            background: "rgba(185, 28, 28, 0.08)",
            borderBottom: "1px solid rgba(185, 28, 28, 0.25)",
            color: "var(--ink-primary)",
            fontSize: 13,
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <AlertCircle size={15} style={{ color: "#b91c1c", flexShrink: 0 }} />
            {error}
          </span>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => boot()}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                border: "1px solid var(--border-strong)",
                background: "var(--bg-elevated)",
                color: "var(--ink-primary)",
                borderRadius: 6,
                padding: "4px 10px",
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              <RefreshCw size={12} />
              重試
            </button>
            {onFallback && (
              <button
                type="button"
                onClick={onFallback}
                style={{
                  border: "none",
                  background: "var(--accent)",
                  color: "#fff",
                  borderRadius: 6,
                  padding: "4px 10px",
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                改用本機輕量模式
              </button>
            )}
          </div>
        </div>
      )}

      <div style={{ position: "relative", flex: 1, minHeight: 0, width: "100%" }}>
        {loading && !error && (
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
            }}
          >
            正在載入完整 Office 編輯畫布…
          </div>
        )}
        <div ref={hostRef} style={{ width: "100%", height: "100%" }} />
      </div>
    </div>
  );
}
