"""Windows WASAPI loopback + mic capture and ffmpeg audio normalization contracts."""

from __future__ import annotations

from pathlib import Path
from typing import Protocol


class AudioCaptureBackend(Protocol):
    """Protocol allowing real WASAPI/mic capture or deterministic test injection."""

    def start_recording(self, output_path: Path, mode: str = "both") -> str: ...

    def stop_recording(self, session_id: str) -> Path: ...
