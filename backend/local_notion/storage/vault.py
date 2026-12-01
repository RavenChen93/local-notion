"""Vault Markdown + YAML frontmatter <-> Block JSON contracts (M1 scaffold)."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

BLOCK_TYPES_PHASE1: tuple[str, ...] = (
    "paragraph",
    "heading_1",
    "heading_2",
    "heading_3",
    "toggle_heading_1",
    "toggle_heading_2",
    "toggle_heading_3",
    "bulleted_list",
    "numbered_list",
    "to_do",
    "toggle",
    "quote",
    "callout",
    "divider",
    "code",
    "mermaid",
    "image",
    "file",
    "audio",
    "video",
)

INLINE_MARKS_PHASE1: tuple[str, ...] = (
    "bold",
    "italic",
    "underline",
    "strikethrough",
    "code",
    "color",
    "bg_color",
    "link",
    "page_mention",
    "date_mention",
    "emoji",
)


@dataclass(slots=True)
class PageFrontmatter:
    id: str
    title: str
    icon: str | None = None
    cover: str | None = None
    tags: list[str] = field(default_factory=list)
    font: Literal["sans", "serif", "mono"] = "sans"
    small_text: bool = False
    full_width: bool = False
    locked: bool = False
    is_favorite: bool = False
    parent_id: str | None = None
    order: int = 0
    created_at: str = ""
    updated_at: str = ""


class VaultStore:
    """Canonical Markdown page storage manager (full CRUD implemented in M2)."""

    def __init__(self, vault_path: Path) -> None:
        self.vault_path = Path(vault_path).resolve()

    def list_page_files(self) -> list[Path]:
        pages_dir = self.vault_path / "pages"
        if not pages_dir.exists():
            return []
        return sorted(pages_dir.rglob("*.md"))

    def parse_markdown(self, raw_text: str) -> dict[str, Any]:
        """Parse frontmatter + body scaffold (expanded to full 16-block parser in M2)."""
        raise NotImplementedError("Full block parser is scheduled for M2")
