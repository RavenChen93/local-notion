"""Hybrid Database (_schema.json + data.csv + rows/*.md) contracts (M1 scaffold)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

PROPERTY_TYPES_PHASE1: tuple[str, ...] = (
    "text",
    "number",
    "select",
    "multi_select",
    "status",
    "date",
    "checkbox",
    "url",
    "email",
    "phone",
    "files",
)


@dataclass(slots=True)
class DatabaseSummary:
    id: str
    name: str
    dir_path: Path
    row_count: int = 0


class DatabaseStore:
    """Hybrid CSV + JSON schema database store (full operations implemented in M2)."""

    def __init__(self, vault_path: Path) -> None:
        self.vault_path = Path(vault_path).resolve()

    def list_database_dirs(self) -> list[Path]:
        db_root = self.vault_path / "databases"
        if not db_root.exists():
            return []
        return sorted(p for p in db_root.iterdir() if p.is_dir())
