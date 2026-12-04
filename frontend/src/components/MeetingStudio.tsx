import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileAudio,
  FileText,
  Lock,
  Mic,
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Upload,
  Users,
} from "lucide-react";
import { apiJson } from "../api";

interface Props {
  meetingId: string;
  databases: Array<{ id: string; name: string }>;
  onNavigate: (route: string) => void;
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function renderSummaryMarkdown(md: string) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const nodes: React.ReactNode[] = [];
  let bullets: string[] = [];

  const flushBullets = (keyPrefix: number) => {
    if (bullets.length === 0) return;
    nodes.push(
      <ul key={`ul-${keyPrefix}`} style={{ margin: "6px 0 10px", paddingLeft: "20px", lineHeight: 1.75 }}>
        {bullets.map((b, i) => (
          <li key={i} style={{ margin: "3px 0" }}>
            {b}
          </li>
        ))}
      </ul>
    );
    bullets = [];
  };

  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) {
      flushBullets(idx);
      return;
    }
    if (/^[-*+]\s+/.test(line)) {
      bullets.push(line.replace(/^[-*+]\s+/, ""));
      return;
    }
    flushBullets(idx);
    if (line.startsWith("### ")) {
      nodes.push(
        <h4 key={`h3-${idx}`} style={{ margin: "12px 0 4px", fontSize: "14.5px", fontWeight: 600 }}>
          {line.slice(4)}
        </h4>
      );
    } else if (line.startsWith("## ")) {
      nodes.push(
        <h3 key={`h2-${idx}`} style={{ margin: "12px 0 6px", fontSize: "16px", fontWeight: 600 }}>
          {line.slice(3)}
        </h3>
      );
    } else if (line.startsWith("# ")) {
      nodes.push(
        <h2 key={`h1-${idx}`} style={{ margin: "12px 0 6px", fontSize: "18px", fontWeight: 700 }}>
          {line.slice(2)}
        </h2>
      );
    } else {
      nodes.push(
        <p key={`p-${idx}`} style={{ margin: "4px 0", lineHeight: 1.75 }}>
          {line}
        </p>
      );
    }
  });
  flushBullets(lines.length);
  return nodes;
}

export default function MeetingStudio({ meetingId, databases, onNavigate }: Props) {
  const [meeting, setMeeting] = useState<any>(null);
  const [glossaries, setGlossaries] = useState<any[]>([]);
  const [activeGlossaryId, setActiveGlossaryId] = useState("");
  const [recordingMode, setRecordingMode] = useState("wasapi_loopback");
  const [isRecording, setIsRecording] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"notes" | "transcript">("notes");
  const [asrEngine, setAsrEngine] = useState<"auto" | "local_whisper">("auto");
  const [editingSpeaker, setEditingSpeaker] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [targetDbId, setTargetDbId] = useState("");
  const [pushMessage, setPushMessage] = useState<string | null>(null);

  // Phase 3 (L47): Synced Audio-Transcript Playback
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [selectedSegId, setSelectedSegId] = useState<string | null>(null);
  const [autoFollowAudio, setAutoFollowAudio] = useState(true);
  const segRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const seekToTime = (sec: number, segId?: string) => {
    const el = audioRef.current;
    setAudioCurrentTime(sec);
    if (segId) setSelectedSegId(segId);
    if (el) {
      el.currentTime = Math.max(0, sec);
      el.play().catch(() => {});
    }
  };

  const busy = busyLabel !== null;

  const loadMeeting = async () => {
    setError(null);
    try {
      const [m, g] = await Promise.all([
        apiJson(`/api/meetings/${meetingId}`),
        apiJson<{ active_glossary_id: string; items: any[] }>("/api/glossaries"),
      ]);
      setMeeting(m);
      setGlossaries(g.items || []);
      setActiveGlossaryId(m.glossary_id || g.active_glossary_id || "");
      setTargetDbId(m.target_db_id || databases[0]?.id || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法載入會議紀錄");
    }
  };

  useEffect(() => {
    setEditingSpeaker(null);
    setPushMessage(null);
    loadMeeting();
  }, [meetingId]);

  const runTranscribeAndSummarize = async () => {
    setBusyLabel("AI 正在辨識講者並整理摘要...");
    setError(null);
    try {
      await apiJson(`/api/meetings/${meetingId}/transcribe`, {
        method: "POST",
        body: JSON.stringify({
          glossary_id: activeGlossaryId || undefined,
          engine: asrEngine,
        }),
      });
      await apiJson(`/api/meetings/${meetingId}/summarize`, { method: "POST" });
      await loadMeeting();
    } catch (err) {
      setError(err instanceof Error ? err.message : "轉錄或摘要失敗");
    } finally {
      setBusyLabel(null);
    }
  };

  const runSummarizeOnly = async () => {
    setBusyLabel("正在重新整理重點摘要...");
    setError(null);
    try {
      await apiJson(`/api/meetings/${meetingId}/summarize`, { method: "POST" });
      await loadMeeting();
    } catch (err) {
      setError(err instanceof Error ? err.message : "摘要整理失敗");
    } finally {
      setBusyLabel(null);
    }
  };

  const commitSpeakerRename = async (fromName: string) => {
    const toName = renameDraft.trim();
    setEditingSpeaker(null);
    if (!toName || toName === fromName) return;
    setBusyLabel("正在批次更新講者名稱...");
    try {
      await apiJson(`/api/meetings/${meetingId}/speakers/rename`, {
        method: "POST",
        body: JSON.stringify({ from_name: fromName, to_name: toName }),
      });
      await loadMeeting();
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新講者名稱失敗");
    } finally {
      setBusyLabel(null);
    }
  };

  if (!meeting && !error) return <div className="ln-meta">載入會議筆記中...</div>;

  const segments: any[] = meeting?.segments || [];
  const actionItems: any[] = meeting?.action_items || [];
  const hasAudio = Boolean(meeting?.has_audio);
  const hasTranscript = segments.length > 0;

  return (
    <div className="mtg-shell">
      {/* Frameless Meeting Note Header */}
      <header className="mtg-header">
        <h1 style={{ margin: 0, fontSize: "28px", fontWeight: 700, letterSpacing: "-0.02em" }}>
          {meeting?.title || meetingId}
        </h1>
        <div className="mtg-meta-row">
          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <Calendar size={13} /> {meeting?.date || "今天"}
          </span>
          <span>·</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <Clock size={13} /> {meeting?.duration_sec ? fmtTime(meeting.duration_sec) : "尚未錄音"}
          </span>
          <span>·</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
            <BookOpen size={13} />
            <select
              className="mtg-inline-select"
              value={activeGlossaryId}
              onChange={(e) => setActiveGlossaryId(e.target.value)}
              aria-label="團隊詞彙表"
              title="套用團隊人名與專有名詞詞庫"
            >
              <option value="">未套用詞庫</option>
              {glossaries.map((g) => (
                <option key={g.id} value={g.id}>
                  詞庫：{g.name}
                </option>
              ))}
            </select>
          </span>
          <span>·</span>
          <select
            className="mtg-inline-select"
            value={asrEngine}
            onChange={(e) => setAsrEngine(e.target.value as "auto" | "local_whisper")}
            aria-label="語音轉錄引擎"
            title="切換預設 AI 或 100% 離線本機 Whisper 引擎"
          >
            <option value="auto">轉錄：預設引擎</option>
            <option value="local_whisper">轉錄：本機離線 Whisper</option>
          </select>
          {meeting?.transcription_engine && (
            <span className="ln-tag-pill ln-tag-gray" style={{ fontSize: "11px" }}>
              {meeting.transcription_engine}
            </span>
          )}
        </div>
      </header>

      {error && (
        <div className="ln-badge ln-badge-error" role="alert" style={{ padding: "8px 12px" }}>
          {error}{" "}
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => onNavigate("/settings")}>
            檢查設定
          </button>
        </div>
      )}

      {/* Contextual Single-Focus Capture / Playback Strip */}
      {isRecording ? (
        <div className="mtg-capture-bar recording">
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span className="mtg-rec-dot" />
            <div>
              <div style={{ fontWeight: 600, fontSize: "14px" }}>正在錄製會議音訊…</div>
              <div className="ln-meta">
                {recordingMode === "mic" ? "僅麥克風" : "Windows 系統音訊（Teams / Meet）＋麥克風"}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="ln-btn ln-btn-danger"
            disabled={busy}
            onClick={async () => {
              setBusyLabel("正在停止並鎖定原始音檔...");
              try {
                await apiJson(`/api/meetings/${meetingId}/record/stop`, { method: "POST" });
                setIsRecording(false);
                await loadMeeting();
              } finally {
                setBusyLabel(null);
              }
            }}
          >
            <Square size={14} /> 結束錄音
          </button>
        </div>
      ) : !hasAudio ? (
        <div className="mtg-capture-bar">
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="ln-btn ln-btn-primary"
              disabled={busy}
              onClick={async () => {
                setBusyLabel("正在啟動錄音...");
                setError(null);
                try {
                  await apiJson(`/api/meetings/${meetingId}/record/start`, {
                    method: "POST",
                    body: JSON.stringify({ mode: recordingMode }),
                  });
                  setIsRecording(true);
                  await loadMeeting();
                } catch (err) {
                  setError(err instanceof Error ? err.message : "啟動錄音失敗");
                } finally {
                  setBusyLabel(null);
                }
              }}
            >
              <Mic size={15} /> 開始錄音
            </button>

            <label className="ln-btn ln-btn-ghost" style={{ cursor: "pointer" }}>
              <Upload size={14} /> 匯入音檔
              <input
                type="file"
                accept=".wav,.mp3,.m4a,.ogg"
                hidden
                disabled={busy}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setBusyLabel("正在上傳並正規化音檔...");
                  setError(null);
                  try {
                    const fd = new FormData();
                    fd.append("file", f);
                    await apiJson(`/api/meetings/${meetingId}/upload`, { method: "POST", body: fd });
                    await loadMeeting();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "音檔上傳失敗");
                  } finally {
                    setBusyLabel(null);
                  }
                }}
              />
            </label>
          </div>

          <select
            className="mtg-inline-select"
            value={recordingMode}
            onChange={(e) => setRecordingMode(e.target.value)}
            aria-label="錄音來源"
          >
            <option value="wasapi_loopback">來源：系統音＋麥克風</option>
            <option value="mic">來源：僅麥克風</option>
            <option value="both">來源：雙聲道分離</option>
          </select>
        </div>
      ) : (
        <div className="mtg-capture-bar">
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flex: 1, minWidth: "240px" }}>
            <FileAudio size={16} color="var(--accent)" />
            <audio
              ref={audioRef}
              controls
              src={`/api/meetings/${meetingId}/audio`}
              style={{ flex: 1, height: "34px" }}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                setAudioCurrentTime(t);
                if (autoFollowAudio && activeTab === "transcript") {
                  const hit = segments.find(
                    (s: any) => t >= Number(s.start_sec || 0) && t < Number(s.end_sec || s.start_sec + 5)
                  );
                  if (hit && segRefs.current[hit.id]) {
                    segRefs.current[hit.id]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                  }
                }
              }}
            />
            <span className="ln-meta" title="原始音檔已設為唯讀保護，避免誤刪覆蓋" style={{ display: "inline-flex", alignItems: "center", gap: "3px", whiteSpace: "nowrap" }}>
              <Lock size={11} /> 原檔唯讀
            </span>
          </div>

          <div style={{ display: "flex", gap: "6px" }}>
            {!hasTranscript ? (
              <button type="button" className="ln-btn ln-btn-primary" disabled={busy} onClick={runTranscribeAndSummarize}>
                <Sparkles size={14} /> {busyLabel || "AI 轉錄並整理摘要"}
              </button>
            ) : (
              <button type="button" className="ln-btn ln-btn-sm" disabled={busy} onClick={runSummarizeOnly}>
                <RefreshCw size={13} /> {busyLabel || "重新整理摘要"}
              </button>
            )}
          </div>
        </div>
      )}

      {busyLabel && !hasAudio && (
        <div className="ln-meta" style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <Sparkles size={13} color="var(--accent)" /> {busyLabel}
        </div>
      )}

      {/* Clean Underlined Document Tabs */}
      <div className="mtg-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "notes"}
          className={`mtg-tab-btn ${activeTab === "notes" ? "active" : ""}`}
          onClick={() => setActiveTab("notes")}
        >
          <FileText size={14} /> 重點摘要與待辦
          {actionItems.length > 0 && <span className="ln-meta">({actionItems.length})</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "transcript"}
          className={`mtg-tab-btn ${activeTab === "transcript" ? "active" : ""}`}
          onClick={() => setActiveTab("transcript")}
        >
          <Users size={14} /> 完整逐字稿
          {segments.length > 0 && <span className="ln-meta">({segments.length} 段)</span>}
        </button>
      </div>

      {/* Tab 1: Frameless Meeting Notes (Summary + Action Items) */}
      {activeTab === "notes" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
          <section>
            <div className="mtg-section-label">會議重點</div>
            {meeting?.summary_md ? (
              <div style={{ fontSize: "15px", color: "var(--ink-primary)" }}>
                {renderSummaryMarkdown(meeting.summary_md)}
              </div>
            ) : (
              <div style={{ fontSize: "14px", color: "var(--ink-muted)", padding: "8px 0" }}>
                {hasAudio
                  ? "音檔已就緒，點擊上方「AI 轉錄並整理摘要」即可自動產出會議重點與待辦事項。"
                  : "點擊上方「開始錄音」或「匯入音檔」，會議結束後會自動整理重點與待辦追蹤。"}
                {!hasAudio && !hasTranscript && (
                  <div style={{ marginTop: "10px" }}>
                    <button type="button" className="ln-btn ln-btn-sm" disabled={busy} onClick={runTranscribeAndSummarize}>
                      <Sparkles size={13} /> 使用模擬會議內容體驗流程
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          <section>
            <div className="mtg-section-label">待辦追蹤（Action Items）</div>
            {actionItems.length === 0 ? (
              <div className="ln-meta">尚未萃取出待辦事項。</div>
            ) : (
              <div>
                {actionItems.map((item: any) => (
                  <div key={item.id} className="mtg-action-item">
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flexWrap: "wrap" }}>
                      <CheckCircle2 size={15} style={{ flexShrink: 0 }} color={item.exported_row_id ? "#2b6a45" : "var(--ink-muted)"} />
                      <span>{item.title}</span>
                      {item.assignee && (
                        <span className="ln-tag-pill ln-tag-gray" style={{ whiteSpace: "nowrap", flexShrink: 0 }}>
                          @{item.assignee}
                        </span>
                      )}
                    </div>
                    {item.exported_row_id && (
                      <span className="ln-badge ln-badge-ok" style={{ whiteSpace: "nowrap", flexShrink: 0 }}>
                        已入表 {item.exported_row_id}
                      </span>
                    )}
                  </div>
                ))}

                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "14px", flexWrap: "wrap" }}>
                  <span className="ln-meta">推入目標表格：</span>
                  <select
                    className="ln-select"
                    style={{ fontSize: "12.5px", padding: "4px 8px" }}
                    value={targetDbId}
                    onChange={(e) => setTargetDbId(e.target.value)}
                  >
                    <option value="">選擇資料庫表格...</option>
                    {databases.map((db) => (
                      <option key={db.id} value={db.id}>
                        {db.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="ln-btn ln-btn-primary ln-btn-sm"
                    disabled={!targetDbId || busy}
                    onClick={async () => {
                      setBusyLabel("正在寫入專案表格...");
                      try {
                        const res = await apiJson<{ created_row_ids: string[]; database_id: string }>(
                          `/api/meetings/${meetingId}/action-items/push`,
                          { method: "POST", body: JSON.stringify({ database_id: targetDbId }) }
                        );
                        setPushMessage(`已將 ${res.created_row_ids.length} 項待辦寫入表格`);
                        await loadMeeting();
                      } finally {
                        setBusyLabel(null);
                      }
                    }}
                  >
                    <Send size={12} /> 一鍵推入表格
                  </button>
                  {pushMessage && <span className="ln-badge ln-badge-ok">{pushMessage}</span>}
                </div>

                {/* Phase 3 (L46): One-click export "前次例會提醒及追蹤事項" */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    marginTop: "14px",
                    paddingTop: "12px",
                    borderTop: "1px dashed var(--border-subtle)",
                    flexWrap: "wrap",
                  }}
                >
                  <span className="ln-meta" style={{ fontWeight: 600 }}>
                    匯出「前次例會提醒及追蹤事項」：
                  </span>
                  <a
                    className="ln-btn ln-btn-sm"
                    href={`/api/meetings/${meetingId}/export/followup?format=md`}
                    download
                    style={{ textDecoration: "none" }}
                  >
                    <Download size={12} /> Markdown (.md)
                  </a>
                  <a
                    className="ln-btn ln-btn-sm"
                    href={`/api/meetings/${meetingId}/export/followup?format=docx`}
                    download
                    style={{ textDecoration: "none" }}
                  >
                    <Download size={12} /> Word (.docx)
                  </a>
                  <a
                    className="ln-btn ln-btn-sm"
                    href={`/api/meetings/${meetingId}/export/followup?format=pptx`}
                    download
                    style={{ textDecoration: "none" }}
                  >
                    <Download size={12} /> 簡報 (.pptx)
                  </a>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        /* Tab 2: Clean Conversational Transcript with Inline Speaker Rename & Synced Playback (L47) */
        <div>
          {segments.length === 0 ? (
            <div className="ln-meta" style={{ padding: "12px 0" }}>
              尚無逐字稿內容。錄音或匯入音檔後點擊「AI 轉錄並整理摘要」即可生成分講者逐字稿。
            </div>
          ) : (
            <>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "8px",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <div className="ln-meta">
                  小提示：點擊時間軸可同步跳轉音檔播放；點擊講者名稱可批次改為真實姓名。
                </div>
                {hasAudio && (
                  <label className="ln-meta" style={{ display: "inline-flex", alignItems: "center", gap: "5px", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={autoFollowAudio}
                      onChange={(e) => setAutoFollowAudio(e.target.checked)}
                    />
                    自動跟隨播放進度
                  </label>
                )}
              </div>
              {segments.map((seg: any) => {
                const startSec = Number(seg.start_sec || 0);
                const endSec = Number(seg.end_sec || startSec + 5);
                const isActiveSeg =
                  (hasAudio && audioCurrentTime >= startSec && audioCurrentTime < endSec) ||
                  selectedSegId === seg.id;
                return (
                <div
                  key={seg.id}
                  ref={(el) => {
                    segRefs.current[seg.id] = el;
                  }}
                  className="mtg-transcript-row"
                  style={
                    isActiveSeg
                      ? {
                          background: "var(--bg-active)",
                          borderLeft: "3px solid var(--accent)",
                          paddingLeft: "10px",
                          borderRadius: "4px",
                        }
                      : undefined
                  }
                >
                  <button
                    type="button"
                    className="mtg-time"
                    title={hasAudio ? `點擊從 ${fmtTime(startSec)} 開始播放` : `標記此段落 (${fmtTime(startSec)})`}
                    onClick={() => seekToTime(startSec, seg.id)}
                    style={{
                      background: "transparent",
                      border: "none",
                      cursor: hasAudio ? "pointer" : "default",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "3px",
                      color: isActiveSeg ? "var(--accent)" : undefined,
                      fontWeight: isActiveSeg ? 700 : undefined,
                      padding: 0,
                    }}
                  >
                    {hasAudio && <Play size={10} />}
                    {fmtTime(startSec)}
                  </button>
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "2px" }}>
                      {editingSpeaker === seg.speaker ? (
                        <form
                          style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitSpeakerRename(seg.speaker);
                          }}
                        >
                          <input
                            autoFocus
                            className="ln-input"
                            style={{ fontSize: "12.5px", padding: "2px 6px", width: "130px" }}
                            placeholder="輸入真實姓名..."
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") setEditingSpeaker(null);
                            }}
                          />
                          <button type="submit" className="ln-btn ln-btn-primary ln-btn-sm">
                            批次套用
                          </button>
                          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => setEditingSpeaker(null)}>
                            取消
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          className="mtg-speaker-btn"
                          title="點擊批次重新命名此講者"
                          onClick={() => {
                            setEditingSpeaker(seg.speaker);
                            setRenameDraft(seg.speaker);
                          }}
                        >
                          {seg.speaker}
                        </button>
                      )}
                    </div>
                    <div style={{ fontSize: "14.5px", lineHeight: 1.65, color: "var(--ink-primary)" }}>
                      {seg.text}
                    </div>
                  </div>
                </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}
