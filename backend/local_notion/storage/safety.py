"""Safety net: .trash/ soft-delete, PageSnapshot, and ActionAuditLog contracts (M1 scaffold)."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path


@dataclass(slots=True)
class TrashManifest:
    trash_id: str
    original_path: str
    relative_path: str
    item_type: str
    entity_id: str
    title: str
    deleted_at: str
    actor: str = "user"
    mount_id: str | None = None
    action_id: str | None = None


class SafetyManager:
    """Manages snapshots, .trash/ soft-deletes, and 1-click Undo (expanded in M2)."""

    def __init__(self, vault_path: Path) -> None:
        self.vault_path = Path(vault_path).resolve()
