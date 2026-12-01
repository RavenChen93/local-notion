"""Mounted Local Folders path-traversal jail and extractor contracts (M1 scaffold)."""

from __future__ import annotations

from pathlib import Path

SUPPORTED_MOUNT_EXTENSIONS: tuple[str, ...] = (
    ".md",
    ".txt",
    ".csv",
    ".pdf",
    ".docx",
    ".xlsx",
    ".pptx",
)


def validate_mount_subpath(mount_root: Path, rel_path: str) -> Path:
    """Resolve rel_path inside mount_root and raise PermissionError on escape."""
    root_resolved = Path(mount_root).resolve()
    candidate = (root_resolved / rel_path).resolve(strict=False)
    if not candidate.is_relative_to(root_resolved):
        raise PermissionError(f"Path escape rejected: {rel_path}")
    return candidate
