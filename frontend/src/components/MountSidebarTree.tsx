import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Plus,
  Presentation,
  X,
} from "lucide-react";
import { apiJson } from "../api";

interface MountItem {
  id: string;
  label: string;
  absolute_path: string;
  access_mode: "read_write" | "read_only";
}

interface FileEntry {
  name: string;
  relative_path: string;
  is_dir: boolean;
  size_bytes?: number;
}

interface Props {
  mounts: MountItem[];
  activeRoute: string;
  onOpenFile: (mountId: string, relPath: string, name: string) => void;
  onAddToJarvis?: (mountId: string, relPath: string, name: string) => void;
  onRefreshWorkspace: () => Promise<void>;
}

function FileIcon({ name }: { name: string }) {
  const low = name.toLowerCase();
  if (low.endsWith(".xlsx") || low.endsWith(".csv"))
    return <FileSpreadsheet size={12} color="var(--ink-muted)" />;
  if (low.endsWith(".pptx")) return <Presentation size={12} color="var(--ink-muted)" />;
  if (/\.(png|jpg|jpeg|gif|webp|svg)$/.test(low))
    return <ImageIcon size={12} color="var(--ink-muted)" />;
  return <FileText size={12} color="var(--ink-muted)" />;
}

export default function MountSidebarTree({
  mounts,
  activeRoute,
  onOpenFile,
  onAddToJarvis,
  onRefreshWorkspace,
}: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [entriesByKey, setEntriesByKey] = useState<Record<string, FileEntry[]>>({});
  const [loadingKey, setLoadingKey] = useState<string | null>(null);

  // Quick Mount Modal
  const [showAdd, setShowAdd] = useState(false);
  const [label, setLabel] = useState("");
  const [absPath, setAbsPath] = useState("");
  const [accessMode, setAccessMode] = useState<"read_write" | "read_only">("read_write");
  const [picking, setPicking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleDir = async (mountId: string, relPath: string) => {
    const key = `${mountId}::${relPath}`;
    const nextOpen = !expanded[key];
    setExpanded((prev) => ({ ...prev, [key]: nextOpen }));
    if (nextOpen && !entriesByKey[key]) {
      setLoadingKey(key);
      try {
        const res = await apiJson<{ entries?: FileEntry[]; items?: FileEntry[] }>(
          `/api/mounts/${encodeURIComponent(mountId)}/files?rel_path=${encodeURIComponent(relPath)}`
        );
        const sorted = [...(res.entries || res.items || [])].sort((a, b) => {
          if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
        setEntriesByKey((prev) => ({ ...prev, [key]: sorted }));
      } catch {
        setEntriesByKey((prev) => ({ ...prev, [key]: [] }));
      } finally {
        setLoadingKey(null);
      }
    }
  };

  const renderDirChildren = (mountId: string, relPath: string, depth: number) => {
    const key = `${mountId}::${relPath}`;
    const items = entriesByKey[key];
    if (loadingKey === key && !items) {
      return (
        <div className="ln-meta" style={{ paddingLeft: `${depth * 14 + 22}px`, fontSize: "11px", padding: "3px 0" }}>
          讀取中...
        </div>
      );
    }
    if (!items || items.length === 0) {
      return (
        <div className="ln-meta" style={{ paddingLeft: `${depth * 14 + 22}px`, fontSize: "11px", padding: "3px 0" }}>
          （空資料夾）
        </div>
      );
    }
    return items.map((entry) => {
      const subKey = `${mountId}::${entry.relative_path}`;
      const isOpen = Boolean(expanded[subKey]);
      const fileRoute = `/mount/${mountId}?path=${encodeURIComponent(entry.relative_path)}`;
      if (entry.is_dir) {
        return (
          <div key={entry.relative_path}>
            <button
              type="button"
              className="ob-tree-item"
              style={{ paddingLeft: `${depth * 14 + 10}px` }}
              onClick={() => toggleDir(mountId, entry.relative_path)}
            >
              <span className="ob-tree-item-label">
                {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                {isOpen ? <FolderOpen size={12} color="var(--ink-muted)" /> : <Folder size={12} color="var(--ink-muted)" />}
                <span>{entry.name}</span>
              </span>
            </button>
            {isOpen && renderDirChildren(mountId, entry.relative_path, depth + 1)}
          </div>
        );
      }
      return (
        <div
          key={entry.relative_path}
          className={`ob-tree-item ${activeRoute === fileRoute ? "active" : ""}`}
          style={{ paddingLeft: `${depth * 14 + 24}px`, paddingRight: "4px" }}
          onClick={() => onOpenFile(mountId, entry.relative_path, entry.name)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === "Enter" && onOpenFile(mountId, entry.relative_path, entry.name)}
        >
          <span className="ob-tree-item-label">
            <FileIcon name={entry.name} />
            <span>{entry.name}</span>
          </span>
          {onAddToJarvis && (
            <button
              type="button"
              className="ob-icon-btn"
              style={{ width: "22px", height: "22px", opacity: 0.7 }}
              title={`加入 Jarvis 比對：${entry.name}`}
              onClick={(e) => {
                e.stopPropagation();
                onAddToJarvis(mountId, entry.relative_path, entry.name);
              }}
            >
              <Plus size={12} />
            </button>
          )}
        </div>
      );
    });
  };

  const pickNativeFolder = async () => {
    setPicking(true);
    setError(null);
    try {
      const res = await apiJson<{ path: string | null; cancelled: boolean }>("/api/mounts/pick-folder", {
        method: "POST",
      });
      if (res.path) {
        setAbsPath(res.path);
        if (!label.trim()) {
          const base = res.path.split(/[\\/]/).filter(Boolean).pop() || "本機資料夾";
          setLabel(base);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法開啟系統資料夾視窗，請手動貼上路徑");
    } finally {
      setPicking(false);
    }
  };

  const submitMount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !absPath.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiJson("/api/mounts", {
        method: "POST",
        body: JSON.stringify({
          label: label.trim(),
          absolute_path: absPath.trim(),
          access_mode: accessMode,
        }),
      });
      setLabel("");
      setAbsPath("");
      setShowAdd(false);
      await onRefreshWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : "掛載資料夾失敗");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="ob-tree-section-head">
        <span>掛載資料夾</span>
        <button
          type="button"
          className="ob-icon-btn"
          title="掛載新的本機資料夾"
          onClick={() => {
            setError(null);
            setShowAdd(true);
          }}
        >
          <Plus size={13} />
        </button>
      </div>

      {mounts.length === 0 ? (
        <button
          type="button"
          className="ob-tree-item"
          style={{ color: "var(--ink-muted)" }}
          onClick={() => setShowAdd(true)}
        >
          <span className="ob-tree-item-label">
            <FolderPlus size={13} />
            <span>點此掛載本機資料夾...</span>
          </span>
        </button>
      ) : (
        mounts.map((mnt) => {
          const rootKey = `${mnt.id}::`;
          const isOpen = Boolean(expanded[rootKey]);
          return (
            <div key={mnt.id}>
              <button
                type="button"
                className="ob-tree-item"
                onClick={() => toggleDir(mnt.id, "")}
              >
                <span className="ob-tree-item-label">
                  {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  {isOpen ? <FolderOpen size={13} color="var(--accent)" /> : <Folder size={13} color="var(--ink-muted)" />}
                  <span>{mnt.label}</span>
                </span>
                <span className="ln-meta" style={{ fontSize: "10.5px" }}>
                  {mnt.access_mode === "read_write" ? "可編" : "唯讀"}
                </span>
              </button>
              {isOpen && renderDirChildren(mnt.id, "", 1)}
            </div>
          );
        })
      )}

      {/* Opaque MUJI Quick Mount Modal */}
      {showAdd && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(24, 21, 18, 0.38)",
            zIndex: 1300,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
          onClick={() => setShowAdd(false)}
        >
          <div
            className="ln-panel"
            style={{
              width: "460px",
              maxWidth: "94vw",
              padding: "20px 22px",
              background: "var(--bg-elevated)",
              border: "1px solid var(--border-strong)",
              borderRadius: "10px",
              boxShadow: "0 18px 44px rgba(0, 0, 0, 0.24)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <strong style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "15px" }}>
                <FolderPlus size={16} color="var(--accent)" /> 掛載本機資料夾
              </strong>
              <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setShowAdd(false)}>
                <X size={15} />
              </button>
            </div>

            {error && (
              <div className="ln-badge ln-badge-error" style={{ padding: "8px 10px", marginBottom: "10px" }}>
                {error}
              </div>
            )}

            <form onSubmit={submitMount} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ display: "flex", gap: "6px" }}>
                <input
                  className="ln-input"
                  style={{ flex: 1, minWidth: 0 }}
                  required
                  placeholder="本機路徑（例如 D:\Work\ProjectA）"
                  value={absPath}
                  onChange={(e) => setAbsPath(e.target.value)}
                />
                <button
                  type="button"
                  className="ln-btn ln-btn-sm"
                  disabled={picking}
                  onClick={pickNativeFolder}
                  style={{ whiteSpace: "nowrap", flexShrink: 0 }}
                >
                  <FolderOpen size={13} /> {picking ? "開啟中..." : "瀏覽資料夾"}
                </button>
              </div>

              <input
                className="ln-input"
                required
                placeholder="顯示名稱（例如：客戶提案、專案規格）"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />

              <select
                className="ln-select"
                value={accessMode}
                onChange={(e) => setAccessMode(e.target.value as "read_write" | "read_only")}
              >
                <option value="read_write">可原地編輯（Read / Write，寫入前自動建立快照）</option>
                <option value="read_only">僅供閱讀與 AI 索引（Read-Only 唯讀鎖定）</option>
              </select>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "6px" }}>
                <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setShowAdd(false)}>
                  取消
                </button>
                <button type="submit" className="ln-btn ln-btn-primary ln-btn-sm" disabled={submitting}>
                  {submitting ? "掛載中..." : "確認掛載"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
