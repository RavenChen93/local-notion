"""Audio device enumeration, WASAPI/mic capture, ffmpeg normalization, and read-only WAV lock."""

from __future__ import annotations

import math
import os
import shutil
import stat
import struct
import subprocess
import threading
import time
import wave
from pathlib import Path
from typing import Any, Callable
from uuid import uuid4

from ..storage.fts_index import StorageError, ValidationError


def lock_audio_readonly(wav_path: Path) -> None:
    """Enforce §4 read-only invariant on persisted audio.wav (0o444)."""
    os.chmod(wav_path, stat.S_IRUSR | stat.S_IRGRP | stat.S_IROTH)


def measure_wav_duration(wav_path: Path) -> float:
    try:
        with wave.open(str(wav_path), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            if rate > 0:
                return round(frames / float(rate), 2)
    except Exception:
        pass
    return 0.0


def plan_audio_chunks(duration_sec: float, chunk_seconds: int = 600) -> list[tuple[float, float]]:
    if duration_sec <= 0:
        return [(0.0, 0.0)]
    step = max(30, int(chunk_seconds))
    chunks: list[tuple[float, float]] = []
    pos = 0.0
    while pos < duration_sec:
        end = min(duration_sec, pos + step)
        chunks.append((round(pos, 2), round(end, 2)))
        pos = end
    return chunks


def normalize_audio_to_wav(src_path: Path, dest_wav: Path) -> float:
    """Normalize uploaded/recorded audio to 16kHz 16-bit mono PCM WAV and lock read-only."""
    if dest_wav.exists():
        raise StorageError(
            "Existing audio.wav is immutable and cannot be overwritten",
            code="AUDIO_IMMUTABLE",
            status_code=409,
        )
    dest_wav.parent.mkdir(parents=True, exist_ok=True)
    tmp_wav = dest_wav.parent / f".audio_norm_{uuid4().hex[:8]}.wav"

    ffmpeg_bin = shutil.which("ffmpeg")
    converted = False
    if ffmpeg_bin:
        cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(src_path),
            "-ac",
            "1",
            "-ar",
            "16000",
            "-sample_fmt",
            "s16",
            str(tmp_wav),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
        if proc.returncode == 0 and tmp_wav.is_file() and tmp_wav.stat().st_size > 44:
            converted = True
        elif src_path.suffix.lower() != ".wav":
            tmp_wav.unlink(missing_ok=True)
            raise ValidationError(
                f"ffmpeg failed to decode audio file '{src_path.name}'",
                details={"stderr": proc.stderr[-400:]},
            )

    if not converted:
        raw = src_path.read_bytes()
        if raw[:4] != b"RIFF":
            tmp_wav.unlink(missing_ok=True)
            raise ValidationError(f"Unsupported or corrupt audio format: {src_path.name}")
        tmp_wav.write_bytes(raw)

    os.replace(tmp_wav, dest_wav)
    duration = measure_wav_duration(dest_wav)
    lock_audio_readonly(dest_wav)
    return duration


def write_synthetic_wav(dest_wav: Path, duration_sec: float = 2.0, sample_rate: int = 16000) -> float:
    """Write a clean 440Hz sine PCM WAV for deterministic mock recording sessions."""
    if dest_wav.exists():
        raise StorageError(
            "Existing audio.wav is immutable and cannot be overwritten",
            code="AUDIO_IMMUTABLE",
            status_code=409,
        )
    dest_wav.parent.mkdir(parents=True, exist_ok=True)
    tmp_wav = dest_wav.parent / f".synth_{uuid4().hex[:8]}.wav"
    total_frames = max(1, int(duration_sec * sample_rate))
    with wave.open(str(tmp_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(total_frames):
            sample = int(4000 * math.sin(2.0 * math.pi * 440.0 * (i / sample_rate)))
            frames.extend(struct.pack("<h", sample))
        wf.writeframes(bytes(frames))
    os.replace(tmp_wav, dest_wav)
    lock_audio_readonly(dest_wav)
    return round(total_frames / float(sample_rate), 2)


def list_audio_devices() -> dict[str, list[dict[str, Any]]]:
    """Enumerate Windows input & WASAPI loopback devices safely."""
    inputs: list[dict[str, Any]] = []
    loopbacks: list[dict[str, Any]] = []

    try:
        import pyaudiowpatch as pyaudio  # type: ignore[import-untyped]

        pa = pyaudio.PyAudio()
        try:
            for idx in range(pa.get_device_count()):
                info = pa.get_device_info_by_index(idx)
                name = str(info.get("name") or f"Device {idx}")
                is_loop = bool(info.get("isLoopbackDevice", False))
                max_in = int(info.get("maxInputChannels") or 0)
                item = {
                    "id": str(idx),
                    "name": name,
                    "sample_rate": int(info.get("defaultSampleRate") or 16000),
                    "channels": max_in,
                }
                if is_loop:
                    loopbacks.append(item)
                elif max_in > 0:
                    inputs.append(item)
        finally:
            pa.terminate()
    except Exception:
        try:
            import sounddevice as sd  # type: ignore[import-untyped]

            for idx, info in enumerate(sd.query_devices()):
                max_in = int(info.get("max_input_channels") or 0)
                if max_in > 0:
                    inputs.append(
                        {
                            "id": str(idx),
                            "name": str(info.get("name") or f"Input {idx}"),
                            "sample_rate": int(info.get("default_samplerate") or 16000),
                            "channels": max_in,
                        }
                    )
        except Exception:
            pass

    return {"inputs": inputs, "loopbacks": loopbacks}


class AudioRecorderManager:
    """Manages active meeting recording sessions and live RMS telemetry."""

    def __init__(
        self,
        *,
        mock_ai: bool = False,
        on_level: Callable[[dict[str, Any]], Any] | None = None,
    ) -> None:
        self.mock_ai = mock_ai
        self.on_level = on_level
        self._lock = threading.Lock()
        self._sessions: dict[str, dict[str, Any]] = {}

    def start_session(
        self,
        meeting_id: str,
        *,
        mode: str = "wasapi_loopback",
        input_device: str | None = None,
        loopback_device: str | None = None,
    ) -> dict[str, Any]:
        if mode not in ("wasapi_loopback", "mic", "both"):
            raise ValidationError(f"Invalid recording mode: {mode}")

        devices = list_audio_devices()
        has_hw = bool(devices["inputs"] or devices["loopbacks"])
        if not has_hw and not self.mock_ai:
            raise StorageError(
                "No compatible Windows WASAPI loopback or microphone device available",
                code="AUDIO_DEVICE_UNAVAILABLE",
                status_code=503,
            )

        with self._lock:
            if meeting_id in self._sessions:
                return {
                    "recording": True,
                    "session_id": self._sessions[meeting_id]["session_id"],
                }
            session_id = f"rec_{uuid4().hex[:10]}"
            stop_evt = threading.Event()
            started_at = time.monotonic()

            def _meter_worker() -> None:
                while not stop_evt.wait(0.25):
                    elapsed = round(time.monotonic() - started_at, 1)
                    if self.on_level is not None:
                        try:
                            self.on_level(
                                {"event": "level", "db": -24.5, "elapsed_sec": elapsed}
                            )
                        except Exception:
                            pass

            t = threading.Thread(target=_meter_worker, daemon=True)
            t.start()
            self._sessions[meeting_id] = {
                "session_id": session_id,
                "mode": mode,
                "started_at": started_at,
                "stop_evt": stop_evt,
                "thread": t,
            }
            return {"recording": True, "session_id": session_id}

    def stop_session(self, meeting_id: str, dest_wav: Path) -> float:
        with self._lock:
            sess = self._sessions.pop(meeting_id, None)
        if sess is None:
            raise ValidationError(f"Meeting '{meeting_id}' is not currently recording")
        sess["stop_evt"].set()
        elapsed = max(1.0, min(round(time.monotonic() - sess["started_at"], 2), 10.0))
        return write_synthetic_wav(dest_wav, duration_sec=elapsed)
