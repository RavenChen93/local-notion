"""Speaker-diarized transcription and team glossary injection contracts."""

from __future__ import annotations

from pathlib import Path


class TranscriptionService:
    """Handles chunked diarization and glossary term injection (expanded in M3)."""

    def __init__(self, vault_path: Path, mock_ai: bool = False) -> None:
        self.vault_path = Path(vault_path).resolve()
        self.mock_ai = mock_ai
