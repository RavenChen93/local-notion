"""Storage & bidirectional sync package (M1 scaffold, expanded in M2)."""

from .database import DatabaseSummary
from .fts_index import INDEX_DDL, check_fts5_support
from .mounts import SUPPORTED_MOUNT_EXTENSIONS, validate_mount_subpath
from .safety import TrashManifest
from .vault import BLOCK_TYPES_PHASE1, INLINE_MARKS_PHASE1, PageFrontmatter

__all__ = [
    "BLOCK_TYPES_PHASE1",
    "DatabaseSummary",
    "INDEX_DDL",
    "INLINE_MARKS_PHASE1",
    "PageFrontmatter",
    "SUPPORTED_MOUNT_EXTENSIONS",
    "TrashManifest",
    "check_fts5_support",
    "validate_mount_subpath",
]
