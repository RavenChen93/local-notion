"""Meeting Studio package (WASAPI capture, ffmpeg chunking, diarization, glossaries)."""

from .audio import AudioCaptureBackend
from .service import MeetingService
from .transcription import TranscriptionService

__all__ = ["AudioCaptureBackend", "MeetingService", "TranscriptionService"]
