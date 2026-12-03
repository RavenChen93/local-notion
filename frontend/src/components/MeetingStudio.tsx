import { useEffect, useState } from "react";
import { Lock, Mic, Send, Sparkles, Square, Upload, Users } from "lucide-react";
import { apiJson } from "../api";

interface Props {
  meetingId: string;
  databases: Array<{ id: string; name: string }>;
  onNavigate: (route: string) => void;
}

export default function MeetingStudio({ meetingId, databases, onNavigate }: Props) {
  const [meeting, setMeeting] = useState<any>(null);
  const [glossaries, setGlossaries] = useState<any[]>([]);
  const [activeGlossaryId, setActiveGlossaryId] = useState("");
  const [recordingMode, setRecordingMode] = useState("wasapi_loopback");
  const [isRecording, setIsRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [renameFrom, setRenameFrom] = useState("");
  const [renameTo, setRenameTo] = useState("");
  const [targetDbId, setTargetDbId] = useState("");
  const [pushMessage, setPushMessage] = useState<string | null>(null);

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
      setError(err instanceof Error ? err.message : "Failed to load meeting");
    }
  };

  useEffect(() => {
    loadMeeting();
  }, [meetingId]);

  if (!meeting && !error) return <div className="ln-meta">Loading meeting studio...</div>;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Mic size={20} color="var(--accent-warm)" />
            <h1 style={{ margin: 0, fontSize: "22px" }}>{meeting?.title || meetingId}</h1>
          </div>
          <div className="ln-meta" style={{ marginTop: "2px" }}>
            {meeting?.date} · {meeting?.status} · {meeting?.duration_sec || 0}s
          </div>
        </div>
        <select className="ln-select" value={activeGlossaryId} onChange={(e) => setActiveGlossaryId(e.target.value)} aria-label="Team Glossary">
          <option value="">No Glossary</option>
          {glossaries.map((g) => <option key={g.id} value={g.id}>Glossary: {g.name}</option>)}
        </select>
      </div>

      {error && (
        <div className="ln-badge ln-badge-error" role="alert">
          {error}{" "}
          <button type="button" className="ln-btn ln-btn-ghost ln-btn-sm" onClick={() => onNavigate("/settings")}>
            Open Settings
          </button>
        </div>
      )}

      <div className="ln-surface" style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
        <select className="ln-select" value={recordingMode} disabled={isRecording || meeting?.has_audio} onChange={(e) => setRecordingMode(e.target.value)}>
          <option value="wasapi_loopback">WASAPI System Audio + Mic</option>
          <option value="mic">Microphone Only</option>
          <option value="both">Dual Channel</option>
        </select>

        {!isRecording ? (
          <button
            type="button"
            className="ln-btn ln-btn-warm"
            disabled={busy || meeting?.has_audio}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await apiJson(`/api/meetings/${meetingId}/record/start`, {
                  method: "POST",
                  body: JSON.stringify({ mode: recordingMode }),
                });
                setIsRecording(true);
                await loadMeeting();
              } catch (err) {
                setError(err instanceof Error ? err.message : "Audio capture failed");
              } finally {
                setBusy(false);
              }
            }}
          >
            <Mic size={14} /> Record
          </button>
        ) : (
          <button
            type="button"
            className="ln-btn ln-btn-danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await apiJson(`/api/meetings/${meetingId}/record/stop`, { method: "POST" });
                setIsRecording(false);
                await loadMeeting();
              } finally {
                setBusy(false);
              }
            }}
          >
            <Square size={14} /> Stop &amp; Lock WAV
          </button>
        )}

        <label className="ln-btn">
          <Upload size={14} /> Upload Audio
          <input
            type="file"
            accept=".wav,.mp3,.m4a,.ogg"
            hidden
            disabled={busy || meeting?.has_audio}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setBusy(true);
              try {
                const fd = new FormData();
                fd.append("file", f);
                await apiJson(`/api/meetings/${meetingId}/upload`, { method: "POST", body: fd });
                await loadMeeting();
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>

        <button
          type="button"
          className="ln-btn ln-btn-primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await apiJson(`/api/meetings/${meetingId}/transcribe`, {
                method: "POST",
                body: JSON.stringify({ glossary_id: activeGlossaryId || undefined }),
              });
              await loadMeeting();
            } finally {
              setBusy(false);
            }
          }}
        >
          <Sparkles size={14} /> Diarize Transcript
        </button>

        <button
          type="button"
          className="ln-btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await apiJson(`/api/meetings/${meetingId}/summarize`, { method: "POST" });
              await loadMeeting();
            } finally {
              setBusy(false);
            }
          }}
        >
          Summarize
        </button>
      </div>

      {meeting?.has_audio && (
        <div className="ln-surface" style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <audio controls src={`/api/meetings/${meetingId}/audio`} style={{ flex: 1, minWidth: "240px" }} />
          <span className="ln-badge ln-badge-ok"><Lock size={11} /> audio.wav read-only</span>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px" }}>
        <div className="ln-surface">
          <h3 style={{ marginTop: 0, fontSize: "14.5px" }}>Summary</h3>
          <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0, fontSize: "13.5px", color: "var(--ink-secondary)" }}>
            {meeting?.summary_md || "Run transcription or summarize to generate highlights."}
          </pre>
        </div>

        <div className="ln-surface">
          <h3 style={{ marginTop: 0, fontSize: "14.5px" }}>Action Items</h3>
          {(meeting?.action_items || []).map((item: any) => (
            <div key={item.id} style={{ fontSize: "13.5px", padding: "4px 0" }}>
              <strong>{item.title}</strong>
              {item.assignee ? ` (@${item.assignee})` : ""}
              {item.exported_row_id && <span className="ln-badge ln-badge-ok" style={{ marginLeft: "6px" }}>{item.exported_row_id}</span>}
            </div>
          ))}
          <div style={{ display: "flex", gap: "6px", marginTop: "12px" }}>
            <select className="ln-select" style={{ flex: 1 }} value={targetDbId} onChange={(e) => setTargetDbId(e.target.value)}>
              <option value="">Target table...</option>
              {databases.map((db) => <option key={db.id} value={db.id}>{db.name}</option>)}
            </select>
            <button
              type="button"
              className="ln-btn ln-btn-primary ln-btn-sm"
              disabled={!targetDbId || !(meeting?.action_items || []).length || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await apiJson<{ created_row_ids: string[]; database_id: string }>(
                    `/api/meetings/${meetingId}/action-items/push`,
                    { method: "POST", body: JSON.stringify({ database_id: targetDbId }) }
                  );
                  setPushMessage(`Pushed ${res.created_row_ids.length} tasks`);
                  await loadMeeting();
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Send size={13} /> Push to Table
            </button>
          </div>
          {pushMessage && <div className="ln-badge ln-badge-ok" style={{ marginTop: "8px" }}>{pushMessage}</div>}
        </div>
      </div>

      <div className="ln-surface">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <Users size={15} color="var(--accent)" />
            <strong>Diarized Transcript</strong>
          </div>
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            <input className="ln-input" style={{ fontSize: "12px", width: "120px" }} placeholder="From speaker" value={renameFrom} onChange={(e) => setRenameFrom(e.target.value)} />
            <input className="ln-input" style={{ fontSize: "12px", width: "120px" }} placeholder="Real name" value={renameTo} onChange={(e) => setRenameTo(e.target.value)} />
            <button
              type="button"
              className="ln-btn ln-btn-sm"
              onClick={async () => {
                if (!renameFrom.trim() || !renameTo.trim()) return;
                await apiJson(`/api/meetings/${meetingId}/speakers/rename`, {
                  method: "POST",
                  body: JSON.stringify({ from_name: renameFrom.trim(), to_name: renameTo.trim() }),
                });
                setRenameFrom("");
                setRenameTo("");
                await loadMeeting();
              }}
            >
              Batch Rename
            </button>
          </div>
        </div>

        {(meeting?.segments || []).map((seg: any) => (
          <div key={seg.id} style={{ padding: "8px 0", borderTop: "1px solid var(--border-subtle)" }}>
            <div style={{ display: "flex", gap: "8px", alignItems: "center", marginBottom: "2px" }}>
              <span className="ln-badge ln-badge-info" style={{ cursor: "pointer" }} onClick={() => setRenameFrom(seg.speaker)}>
                {seg.speaker}
              </span>
              <span className="ln-meta">{seg.start_sec}s – {seg.end_sec}s</span>
            </div>
            <div style={{ fontSize: "14px" }}>{seg.text}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
