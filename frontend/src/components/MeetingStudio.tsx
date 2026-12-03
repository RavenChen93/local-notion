import { useEffect, useState } from "react";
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

  const handleStartRec = async () => {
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
  };

  const handleStopRec = async () => {
    setBusy(true);
    try {
      await apiJson(`/api/meetings/${meetingId}/record/stop`, { method: "POST" });
      setIsRecording(false);
      await loadMeeting();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to stop recording");
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      await apiJson(`/api/meetings/${meetingId}/upload`, { method: "POST", body: fd });
      await loadMeeting();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Audio upload failed");
    } finally {
      setBusy(false);
    }
  };

  const handleTranscribe = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiJson(`/api/meetings/${meetingId}/transcribe`, {
        method: "POST",
        body: JSON.stringify({ glossary_id: activeGlossaryId || undefined }),
      });
      await loadMeeting();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transcription failed");
    } finally {
      setBusy(false);
    }
  };

  const handleSummarize = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiJson(`/api/meetings/${meetingId}/summarize`, { method: "POST" });
      await loadMeeting();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Summary failed");
    } finally {
      setBusy(false);
    }
  };

  const handleBatchRename = async () => {
    if (!renameFrom.trim() || !renameTo.trim()) return;
    setBusy(true);
    try {
      await apiJson(`/api/meetings/${meetingId}/speakers/rename`, {
        method: "POST",
        body: JSON.stringify({ from_name: renameFrom.trim(), to_name: renameTo.trim() }),
      });
      setRenameFrom("");
      setRenameTo("");
      await loadMeeting();
    } finally {
      setBusy(false);
    }
  };

  const handlePushTasks = async () => {
    if (!targetDbId) return;
    setBusy(true);
    try {
      const res = await apiJson<{ created_row_ids: string[]; database_id: string }>(
        `/api/meetings/${meetingId}/action-items/push`,
        {
          method: "POST",
          body: JSON.stringify({ database_id: targetDbId }),
        }
      );
      setPushMessage(`Pushed ${res.created_row_ids.length} action items to ${res.database_id}`);
      await loadMeeting();
    } finally {
      setBusy(false);
    }
  };

  if (!meeting && !error) {
    return <div className="ln-badge ln-badge-loading">Loading Meeting Studio...</div>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "24px" }}>🎙️ {meeting?.title || meetingId}</h1>
          <div className="ln-meta">
            Date: {meeting?.date} · Status: {meeting?.status} · Duration: {meeting?.duration_sec || 0}s
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <select
            className="ln-select"
            value={activeGlossaryId}
            onChange={(e) => setActiveGlossaryId(e.target.value)}
            aria-label="Team Glossary"
          >
            <option value="">No Glossary</option>
            {glossaries.map((g) => (
              <option key={g.id} value={g.id}>Glossary: {g.name}</option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="ln-badge ln-badge-error" role="alert">
          {error} — <button type="button" className="ln-btn ln-btn-sm" onClick={() => onNavigate("/settings")}>Configure in Settings</button>
        </div>
      )}

      {/* Recorder & File Upload Bar */}
      <div className="ln-card" style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
        <select
          className="ln-select"
          value={recordingMode}
          disabled={isRecording || meeting?.has_audio}
          onChange={(e) => setRecordingMode(e.target.value)}
        >
          <option value="wasapi_loopback">WASAPI System Audio + Mic</option>
          <option value="mic">Microphone Only</option>
          <option value="both">Dual Channel Mix</option>
        </select>

        {!isRecording ? (
          <button
            type="button"
            className="ln-btn ln-btn-warm"
            disabled={busy || meeting?.has_audio}
            onClick={handleStartRec}
          >
            ● Start Recording
          </button>
        ) : (
          <button type="button" className="ln-btn ln-btn-danger" disabled={busy} onClick={handleStopRec}>
            ■ Stop &amp; Lock WAV
          </button>
        )}

        <label className="ln-btn">
          Upload Audio (.wav/.mp3/.m4a/.ogg)
          <input
            type="file"
            accept=".wav,.mp3,.m4a,.ogg"
            hidden
            disabled={busy || meeting?.has_audio}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleUpload(f);
            }}
          />
        </label>

        <button type="button" className="ln-btn ln-btn-primary" disabled={busy} onClick={handleTranscribe}>
          Run Speaker Diarization
        </button>
        <button type="button" className="ln-btn" disabled={busy} onClick={handleSummarize}>
          Generate Summary &amp; Tasks
        </button>
      </div>

      {meeting?.has_audio && (
        <div className="ln-card" style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <audio controls src={`/api/meetings/${meetingId}/audio`} style={{ flex: 1, minWidth: "240px" }} />
          <span className="ln-badge ln-badge-ok">🔒 audio.wav Read-Only</span>
        </div>
      )}

      {/* Summary & Action Items Push */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
        <div className="ln-card">
          <h3 style={{ marginTop: 0 }}>Meeting Summary</h3>
          <pre style={{ whiteSpace: "pre-wrap", fontFamily: "inherit", margin: 0 }}>
            {meeting?.summary_md || "Run transcription or summary to populate key points."}
          </pre>
        </div>

        <div className="ln-card">
          <h3 style={{ marginTop: 0 }}>Action Items → Smart Table</h3>
          {(meeting?.action_items || []).length === 0 ? (
            <p style={{ color: "var(--ink-muted)", fontSize: "13px" }}>No action items extracted yet.</p>
          ) : (
            <ul style={{ paddingLeft: "18px", margin: "0 0 12px" }}>
              {meeting.action_items.map((item: any) => (
                <li key={item.id} style={{ fontSize: "14px", marginBottom: "4px" }}>
                  <strong>{item.title}</strong>
                  {item.assignee ? ` (@${item.assignee})` : ""}
                  {item.due_date ? ` · ${item.due_date}` : ""}
                  {item.exported_row_id && (
                    <span className="ln-badge ln-badge-ok" style={{ marginLeft: "6px" }}>
                      {item.exported_row_id}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <select
              className="ln-select"
              value={targetDbId}
              onChange={(e) => setTargetDbId(e.target.value)}
            >
              <option value="">Select target table...</option>
              {databases.map((db) => (
                <option key={db.id} value={db.id}>{db.name}</option>
              ))}
            </select>
            <button
              type="button"
              className="ln-btn ln-btn-primary"
              disabled={!targetDbId || !(meeting?.action_items || []).length || busy}
              onClick={handlePushTasks}
            >
              Send Action Items to Table
            </button>
          </div>
          {pushMessage && (
            <div style={{ marginTop: "8px" }}>
              <span className="ln-badge ln-badge-ok">{pushMessage}</span>{" "}
              <button type="button" className="ln-btn ln-btn-sm" onClick={() => onNavigate(`/db/${targetDbId}`)}>
                Open Table →
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Batch Speaker Rename + Diarized Transcript */}
      <div className="ln-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
          <h3 style={{ margin: 0 }}>Speaker-Diarized Transcript</h3>
          <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
            <input
              className="ln-input"
              style={{ fontSize: "12px", width: "130px" }}
              placeholder="From (e.g. Speaker A)"
              value={renameFrom}
              onChange={(e) => setRenameFrom(e.target.value)}
            />
            <input
              className="ln-input"
              style={{ fontSize: "12px", width: "130px" }}
              placeholder="To (Real Name)"
              value={renameTo}
              onChange={(e) => setRenameTo(e.target.value)}
            />
            <button type="button" className="ln-btn ln-btn-sm" onClick={handleBatchRename}>
              Batch Rename Speaker
            </button>
          </div>
        </div>

        {(meeting?.segments || []).length === 0 ? (
          <p style={{ color: "var(--ink-muted)" }}>No transcript segments yet.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {meeting.segments.map((seg: any) => (
              <div key={seg.id} style={{ padding: "8px 10px", background: "var(--bg-canvas)", borderRadius: "8px" }}>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", marginBottom: "2px" }}>
                  <span className="ln-badge ln-badge-info" onClick={() => setRenameFrom(seg.speaker)} style={{ cursor: "pointer" }}>
                    {seg.speaker}
                  </span>
                  <span className="ln-meta">{seg.start_sec}s – {seg.end_sec}s</span>
                </div>
                <div>{seg.text}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
