"""Meeting CRUD, batch speaker rename, summary, and Action Items -> DB push."""

from __future__ import annotations

from pathlib import Path


class MeetingService:
    """Manages meetings/<YYYY-MM-DD_slug>/ artifacts and audio.wav read-only invariant."""

    def __init__(self, vault_path: Path) -> None:
        self.vault_path = Path(vault_path).resolve()
