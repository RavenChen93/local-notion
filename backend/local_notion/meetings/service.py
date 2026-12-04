"""Meeting Studio & Switchable Team Glossary service layer."""

from __future__ import annotations

import json
import re
import threading
from datetime import date as dt_date
from pathlib import Path
from typing import Any, Callable
from uuid import uuid4

from ..config import VaultConfig, ensure_vault_structure
from ..storage.database import DatabaseStore
from ..storage.fts_index import FtsIndex, NotFoundError, StorageError, ValidationError
from ..storage.markdown import now_iso
from ..storage.safety import SafetyManager
from ..storage.watcher import WriteTokenRegistry, atomic_write_text, compute_file_sha256
from .audio import AudioRecorderManager, normalize_audio_to_wav, plan_audio_chunks
from .transcription import (
    apply_glossary_to_text,
    detect_local_whisper_status,
    format_transcript_markdown,
    run_local_whisper_transcription,
    run_mock_diarization,
    run_mock_summary,
)

DEFAULT_GLOSSARY_FIXTURE = (
    Path(__file__).resolve().parents[3]
    / "tests"
    / "fixtures"
    / "ai"
    / "mock_glossary.json"
)
_RE_SLUG = re.compile(r'[<>:"/\\|?*\x00-\x1f\s]+')


class MeetingService:
    """Coordinates meetings/<YYYY-MM-DD_slug>/ artifacts, glossaries, audio, and DB push."""

    def __init__(
        self,
        vault_path: Path,
        *,
        fts_index: FtsIndex,
        safety: SafetyManager,
        db_store: DatabaseStore,
        tokens: WriteTokenRegistry,
        ai_manager: Any | None = None,
        mock_ai: bool = False,
        on_event: Callable[[dict[str, Any]], Any] | None = None,
        on_audio_level: Callable[[dict[str, Any]], Any] | None = None,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        ensure_vault_structure(self.vault_path)
        self._lock = threading.RLock()
        self.fts_index = fts_index
        self.safety = safety
        self.db_store = db_store
        self.tokens = tokens
        self.ai_manager = ai_manager
        self.mock_ai = mock_ai
        self.on_event = on_event
        self.recorder = AudioRecorderManager(mock_ai=mock_ai, on_level=on_audio_level)
        self._ensure_default_glossary()

    def _config_path(self) -> Path:
        return self.vault_path / ".local-notion" / "config.json"

    def _load_config(self) -> VaultConfig:
        p = self._config_path()
        if not p.is_file():
            return ensure_vault_structure(self.vault_path)
        raw = json.loads(p.read_text(encoding="utf-8"))
        raw["vault_path"] = str(self.vault_path)
        return VaultConfig.model_validate(raw)

    def _save_config(self, cfg: VaultConfig) -> None:
        atomic_write_text(
            self._config_path(),
            json.dumps(cfg.model_dump(mode="json"), indent=2, ensure_ascii=False),
            tokens=self.tokens,
        )

    def _ensure_default_glossary(self) -> None:
        cfg = self._load_config()
        if not cfg.glossaries and DEFAULT_GLOSSARY_FIXTURE.is_file():
            try:
                default_g = json.loads(DEFAULT_GLOSSARY_FIXTURE.read_text(encoding="utf-8"))
                cfg.glossaries = [default_g]
                cfg.active_glossary_id = str(default_g.get("id") or "gls_default")
                self._save_config(cfg)
            except Exception:
                pass

    # ------------------------------------------------------------------
    # Glossaries (/api/glossaries)
    # ------------------------------------------------------------------

    def list_glossaries(self) -> dict[str, Any]:
        with self._lock:
            cfg = self._load_config()
            return {
                "active_glossary_id": cfg.active_glossary_id,
                "items": list(cfg.glossaries),
            }

    def get_glossary(self, glossary_id: str | None) -> dict[str, Any] | None:
        if not glossary_id:
            return None
        cfg = self._load_config()
        for g in cfg.glossaries:
            if g.get("id") == glossary_id:
                return dict(g)
        return None

    def create_glossary(
        self,
        name: str,
        members: list[dict[str, Any]] | None = None,
        terms: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        clean = (name or "").strip()
        if not clean:
            raise ValidationError("Glossary name cannot be empty")
        with self._lock:
            cfg = self._load_config()
            g_id = f"gls_{uuid4().hex[:10]}"
            entry = {
                "id": g_id,
                "name": clean,
                "members": list(members or []),
                "terms": list(terms or []),
                "created_at": now_iso(),
            }
            cfg.glossaries.append(entry)
            self._save_config(cfg)
            return entry

    def update_glossary(self, glossary_id: str, updates: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            cfg = self._load_config()
            for g in cfg.glossaries:
                if g.get("id") == glossary_id:
                    if "name" in updates and updates["name"] is not None:
                        clean = str(updates["name"]).strip()
                        if not clean:
                            raise ValidationError("Glossary name cannot be empty")
                        g["name"] = clean
                    if "members" in updates and updates["members"] is not None:
                        g["members"] = list(updates["members"])
                    if "terms" in updates and updates["terms"] is not None:
                        g["terms"] = list(updates["terms"])
                    self._save_config(cfg)
                    return dict(g)
            raise NotFoundError(f"Glossary not found: {glossary_id}")

    def delete_glossary(self, glossary_id: str) -> dict[str, Any]:
        with self._lock:
            cfg = self._load_config()
            before = len(cfg.glossaries)
            cfg.glossaries = [g for g in cfg.glossaries if g.get("id") != glossary_id]
            if len(cfg.glossaries) == before:
                raise NotFoundError(f"Glossary not found: {glossary_id}")
            if cfg.active_glossary_id == glossary_id:
                cfg.active_glossary_id = (
                    str(cfg.glossaries[0]["id"]) if cfg.glossaries else ""
                )
            self._save_config(cfg)
            return {"deleted": True}

    def activate_glossary(self, glossary_id: str) -> dict[str, Any]:
        with self._lock:
            cfg = self._load_config()
            if not any(g.get("id") == glossary_id for g in cfg.glossaries):
                raise NotFoundError(f"Glossary not found: {glossary_id}")
            cfg.active_glossary_id = glossary_id
            self._save_config(cfg)
            return {"active_glossary_id": glossary_id}

    # ------------------------------------------------------------------
    # Meetings (/api/meetings)
    # ------------------------------------------------------------------

    def _meetings_root(self) -> Path:
        root = self.vault_path / "meetings"
        root.mkdir(parents=True, exist_ok=True)
        return root

    def _find_meeting_dir(self, meeting_id: str) -> tuple[Path, dict[str, Any]]:
        for d in sorted(self._meetings_root().iterdir()):
            if not d.is_dir():
                continue
            mf = d / "meta.json"
            if mf.is_file():
                try:
                    meta = json.loads(mf.read_text(encoding="utf-8"))
                except ValueError:
                    continue
                if meta.get("id") == meeting_id or d.name == meeting_id:
                    return d, meta
        raise NotFoundError(f"Meeting not found: {meeting_id}", details={"meeting_id": meeting_id})

    def _save_meeting_artifacts(
        self,
        mtg_dir: Path,
        meta: dict[str, Any],
        *,
        write_transcript: bool = True,
    ) -> dict[str, Any]:
        meta["updated_at"] = now_iso()
        meta_path = mtg_dir / "meta.json"
        atomic_write_text(
            meta_path,
            json.dumps(meta, indent=2, ensure_ascii=False),
            tokens=self.tokens,
        )
        transcript_path = mtg_dir / "transcript.md"
        transcript_md = ""
        if write_transcript or not transcript_path.is_file():
            transcript_md = format_transcript_markdown(meta)
            atomic_write_text(transcript_path, transcript_md, tokens=self.tokens)
        else:
            transcript_md = transcript_path.read_text(encoding="utf-8")

        rel_dir = mtg_dir.relative_to(self.vault_path).as_posix()
        seg_texts = " ".join(
            str(s.get("text") or "") for s in meta.get("segments", []) if isinstance(s, dict)
        )
        body_text = "\n".join(
            part for part in (meta.get("summary_md") or "", seg_texts, transcript_md) if part
        )
        stat_res = transcript_path.stat()
        self.fts_index.upsert_meeting(
            {
                "id": meta["id"],
                "page_id": meta.get("page_id"),
                "title": meta.get("title") or meta["id"],
                "meeting_date": meta.get("date") or "",
                "dir_path": rel_dir,
                "audio_path": f"{rel_dir}/audio.wav",
                "duration_sec": float(meta.get("duration_sec") or 0.0),
                "status": meta.get("status") or "idle",
                "glossary_id": meta.get("glossary_id"),
                "target_db_id": meta.get("target_db_id"),
                "source_path": transcript_path.relative_to(self.vault_path).as_posix(),
                "created_at": meta.get("created_at"),
                "updated_at": meta.get("updated_at"),
            },
            body_text=body_text,
            sha256_hex=compute_file_sha256(transcript_path),
            mtime_ns=stat_res.st_mtime_ns,
            sync_file_path=transcript_path,
        )
        return self._format_detail(mtg_dir, meta)

    def _format_detail(self, mtg_dir: Path, meta: dict[str, Any]) -> dict[str, Any]:
        rel_dir = mtg_dir.relative_to(self.vault_path).as_posix()
        audio_file = mtg_dir / "audio.wav"
        return {
            **meta,
            "dir_path": rel_dir,
            "has_audio": audio_file.is_file(),
            "audio_readonly": (
                not bool(audio_file.stat().st_mode & 0o200) if audio_file.is_file() else False
            ),
        }

    def list_meetings(self) -> list[dict[str, Any]]:
        with self._lock:
            items: list[dict[str, Any]] = []
            for d in sorted(self._meetings_root().iterdir(), reverse=True):
                if not d.is_dir():
                    continue
                mf = d / "meta.json"
                if not mf.is_file():
                    continue
                try:
                    meta = json.loads(mf.read_text(encoding="utf-8"))
                except ValueError:
                    continue
                items.append(
                    {
                        "id": meta.get("id") or d.name,
                        "title": meta.get("title") or d.name,
                        "date": meta.get("date") or "",
                        "duration_sec": float(meta.get("duration_sec") or 0.0),
                        "status": meta.get("status") or "idle",
                        "glossary_id": meta.get("glossary_id"),
                        "target_db_id": meta.get("target_db_id"),
                        "dir_path": d.relative_to(self.vault_path).as_posix(),
                        "has_audio": (d / "audio.wav").is_file(),
                        "created_at": meta.get("created_at") or "",
                        "updated_at": meta.get("updated_at") or "",
                    }
                )
            return items

    def create_meeting(
        self,
        title: str,
        *,
        date: str | None = None,
        glossary_id: str | None = None,
        target_db_id: str | None = None,
        source_mode: str = "wasapi_loopback",
    ) -> dict[str, Any]:
        clean_title = (title or "").strip() or "Untitled Meeting"
        mtg_date = (date or "").strip() or dt_date.today().isoformat()
        slug = _RE_SLUG.sub("-", clean_title.lower()).strip(".-")[:40] or "meeting"

        with self._lock:
            cfg = self._load_config()
            eff_glossary = glossary_id or cfg.active_glossary_id
            folder_name = f"{mtg_date}_{slug}"
            mtg_dir = self._meetings_root() / folder_name
            counter = 2
            while mtg_dir.exists():
                mtg_dir = self._meetings_root() / f"{folder_name}_{counter}"
                counter += 1
            mtg_dir.mkdir(parents=True, exist_ok=True)

            mtg_id = f"mtg_{uuid4().hex[:10]}"
            stamp = now_iso()
            meta: dict[str, Any] = {
                "id": mtg_id,
                "page_id": f"pg_{mtg_id}",
                "title": clean_title,
                "date": mtg_date,
                "duration_sec": 0.0,
                "status": "idle",
                "source_mode": source_mode,
                "glossary_id": eff_glossary,
                "target_db_id": target_db_id,
                "speakers": [],
                "segments": [],
                "summary_md": "",
                "action_items": [],
                "created_at": stamp,
                "updated_at": stamp,
            }
            return self._save_meeting_artifacts(mtg_dir, meta)

    def get_meeting(self, meeting_id: str) -> dict[str, Any]:
        with self._lock:
            mtg_dir, meta = self._find_meeting_dir(meeting_id)
            return self._format_detail(mtg_dir, meta)

    def start_recording(
        self,
        meeting_id: str,
        *,
        mode: str = "wasapi_loopback",
        input_device: str | None = None,
        loopback_device: str | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            mtg_dir, meta = self._find_meeting_dir(meeting_id)
            if (mtg_dir / "audio.wav").exists():
                raise StorageError(
                    "audio.wav already exists and is read-only immutable",
                    code="AUDIO_IMMUTABLE",
                    status_code=409,
                )
            res = self.recorder.start_session(
                meeting_id,
                mode=mode,
                input_device=input_device,
                loopback_device=loopback_device,
            )
            meta["status"] = "recording"
            meta["source_mode"] = mode
            self._save_meeting_artifacts(mtg_dir, meta, write_transcript=False)
            return res

    def stop_recording(self, meeting_id: str) -> dict[str, Any]:
        with self._lock:
            mtg_dir, meta = self._find_meeting_dir(meeting_id)
            dest_wav = mtg_dir / "audio.wav"
            duration = self.recorder.stop_session(meeting_id, dest_wav)
            meta["duration_sec"] = duration
            meta["status"] = "recorded"
            return self._save_meeting_artifacts(mtg_dir, meta)

    def upload_audio(
        self,
        meeting_id: str,
        filename: str,
        raw_bytes: bytes,
    ) -> dict[str, Any]:
        if not raw_bytes:
            raise ValidationError("Uploaded audio file is empty")
        ext = Path(filename or "audio.wav").suffix.lower() or ".wav"
        if ext not in (".wav", ".mp3", ".m4a", ".ogg"):
            raise ValidationError(f"Unsupported audio extension: {ext}")

        with self._lock:
            mtg_dir, meta = self._find_meeting_dir(meeting_id)
            dest_wav = mtg_dir / "audio.wav"
            tmp_in = mtg_dir / f".upload_{uuid4().hex[:8]}{ext}"
            try:
                tmp_in.write_bytes(raw_bytes)
                duration = normalize_audio_to_wav(tmp_in, dest_wav)
            finally:
                tmp_in.unlink(missing_ok=True)

            cfg = self._load_config()
            chunks = plan_audio_chunks(duration, cfg.audio.chunk_seconds)
            meta["duration_sec"] = duration
            meta["chunks_count"] = len(chunks)
            meta["status"] = "recorded"
            meta["source_mode"] = "upload"
            return self._save_meeting_artifacts(mtg_dir, meta)

    def transcribe_meeting(
        self,
        meeting_id: str,
        *,
        glossary_id: str | None = None,
        engine: str = "auto",
        model_size: str = "base",
    ) -> dict[str, Any]:
        with self._lock:
            mtg_dir, meta = self._find_meeting_dir(meeting_id)
            eff_glossary_id = glossary_id or meta.get("glossary_id") or self._load_config().active_glossary_id
            glossary = self.get_glossary(eff_glossary_id)
            meta["glossary_id"] = eff_glossary_id

            use_local_whisper = (engine or "auto").lower() in ("local_whisper", "whisper", "offline")
            engine_ready = (
                use_local_whisper
                or self.mock_ai
                or (self.ai_manager is not None and self.ai_manager.has_ready_engine())
            )
            if not engine_ready:
                raise StorageError(
                    "No AI transcription engine ready; configure Ollama/BYOK in Settings or switch to Local Whisper offline mode",
                    code="NO_ENGINE_READY",
                    status_code=503,
                )

            if self.on_event is not None:
                try:
                    self.on_event(
                        {
                            "event": "transcription_progress",
                            "payload": {"meeting_id": meeting_id, "progress": 0.5},
                            "timestamp": now_iso(),
                        }
                    )
                except Exception:
                    pass

            if use_local_whisper:
                audio_wav = mtg_dir / "audio.wav"
                diarized = run_local_whisper_transcription(
                    audio_wav if audio_wav.is_file() else None,
                    glossary=glossary,
                    model_size=model_size,
                    mock_ai=self.mock_ai,
                )
            elif self.mock_ai or self.ai_manager is None:
                diarized = run_mock_diarization(glossary=glossary)
            else:
                diarized = self.ai_manager.diarize_meeting(meta, glossary=glossary)

            meta["speakers"] = diarized["speakers"]
            meta["segments"] = diarized["segments"]
            if diarized.get("transcription_engine"):
                meta["transcription_engine"] = diarized["transcription_engine"]
            if diarized.get("summary_md"):
                meta["summary_md"] = diarized["summary_md"]
            if diarized.get("action_items"):
                meta["action_items"] = diarized["action_items"]
            meta["status"] = "done"

            detail = self._save_meeting_artifacts(mtg_dir, meta, write_transcript=True)
            if self.on_event is not None:
                try:
                    self.on_event(
                        {
                            "event": "transcription_progress",
                            "payload": {"meeting_id": meeting_id, "progress": 1.0},
                            "timestamp": now_iso(),
                        }
                    )
                except Exception:
                    pass
            return detail

    def rename_speaker(
        self,
        meeting_id: str,
        from_name: str,
        to_name: str,
        *,
        actor: str = "user",
    ) -> dict[str, Any]:
        src_name = (from_name or "").strip()
        dst_name = (to_name or "").strip()
        if not src_name or not dst_name:
            raise ValidationError("Both from_name and to_name are required")

        with self._lock:
            mtg_dir, meta = self._find_meeting_dir(meeting_id)
            transcript_path = mtg_dir / "transcript.md"
            if transcript_path.is_file():
                self.safety.create_snapshot(
                    "meeting",
                    meeting_id,
                    transcript_path,
                    actor=actor,
                    reason=f"speaker_rename:{src_name}->{dst_name}",
                )

            for spk in meta.get("speakers", []):
                if spk.get("resolved_name") == src_name or spk.get("label") == src_name:
                    spk["resolved_name"] = dst_name
            for seg in meta.get("segments", []):
                if seg.get("speaker") == src_name:
                    seg["speaker"] = dst_name
            for item in meta.get("action_items", []):
                if item.get("assignee") == src_name:
                    item["assignee"] = dst_name

            return self._save_meeting_artifacts(mtg_dir, meta, write_transcript=True)

    def summarize_meeting(self, meeting_id: str) -> dict[str, Any]:
        with self._lock:
            mtg_dir, meta = self._find_meeting_dir(meeting_id)
            glossary = self.get_glossary(meta.get("glossary_id"))
            engine_ready = self.mock_ai or (
                self.ai_manager is not None and self.ai_manager.has_ready_engine()
            )
            if not engine_ready:
                raise StorageError(
                    "No AI engine ready for meeting summarization",
                    code="NO_ENGINE_READY",
                    status_code=503,
                )

            if self.mock_ai or self.ai_manager is None:
                res = run_mock_summary(meta.get("segments", []), glossary=glossary)
            else:
                res = self.ai_manager.summarize_segments(meta.get("segments", []), glossary=glossary)

            meta["summary_md"] = apply_glossary_to_text(res["summary_md"], glossary)
            meta["action_items"] = res["action_items"]
            self._save_meeting_artifacts(mtg_dir, meta, write_transcript=True)
            return {
                "summary_md": meta["summary_md"],
                "action_items": meta["action_items"],
            }

    def push_action_items(
        self,
        meeting_id: str,
        database_id: str,
        item_ids: list[str] | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            mtg_dir, meta = self._find_meeting_dir(meeting_id)
            db_data = self.db_store.get_database(database_id)
            cols = db_data["schema"].get("columns", [])
            title_col = cols[0]["name"] if cols else "Title"

            status_col = next((c["name"] for c in cols if c["type"] == "status"), None)
            date_col = next((c["name"] for c in cols if c["type"] == "date"), None)

            allowed = set(item_ids) if item_ids else None
            created_ids: list[str] = []
            for item in meta.get("action_items", []):
                if allowed is not None and item.get("id") not in allowed:
                    continue
                cells: dict[str, Any] = {title_col: item.get("title") or "Action Item"}
                if status_col and item.get("status"):
                    cells[status_col] = item["status"]
                if date_col and item.get("due_date"):
                    cells[date_col] = item["due_date"]
                created = self.db_store.create_row(database_id, cells=cells, actor="meeting_studio")
                item["exported_row_id"] = created["id"]
                created_ids.append(created["id"])

            meta["target_db_id"] = database_id
            self._save_meeting_artifacts(mtg_dir, meta, write_transcript=True)
            return {"created_row_ids": created_ids, "database_id": database_id}

    def get_audio_path(self, meeting_id: str) -> Path:
        mtg_dir, _ = self._find_meeting_dir(meeting_id)
        wav = mtg_dir / "audio.wav"
        if not wav.is_file():
            raise NotFoundError(f"Audio file not found for meeting '{meeting_id}'")
        return wav
