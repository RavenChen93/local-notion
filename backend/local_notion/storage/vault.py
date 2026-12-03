"""Vault Markdown + YAML frontmatter <-> Block JSON store and CRUD manager."""

from __future__ import annotations

import re
import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from ..config import ensure_vault_structure
from .fts_index import (
    ConflictError,
    FtsIndex,
    NotFoundError,
    PageLockedError,
    PathSecurityError,
    StorageError,
    ValidationError,
)
from .markdown import (
    blocks_plain_text,
    extract_mentions,
    normalize_frontmatter,
    now_iso,
    parse_blocks,
    parse_page,
    serialize_page as _serialize_page_md,
    word_count,
)
from .safety import SafetyManager
from .watcher import WriteTokenRegistry, atomic_write_text, compute_file_sha256, should_ignore_path

__all__ = [
    "BLOCK_TYPES_PHASE1",
    "ConflictError",
    "INLINE_MARKS_PHASE1",
    "NotFoundError",
    "PageFrontmatter",
    "PageLockedError",
    "PathSecurityError",
    "StorageError",
    "ValidationError",
    "VaultStore",
]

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

_UNSET = object()

_WINDOWS_RESERVED_NAMES = frozenset(
    {
        "con",
        "prn",
        "aux",
        "nul",
        *(f"com{i}" for i in range(1, 10)),
        *(f"lpt{i}" for i in range(1, 10)),
    }
)
_RE_SLUG_INVALID = re.compile(r'[<>:"/\\|?*\x00-\x1f\s]+')

_VAULT_LOCKS_GUARD = threading.Lock()
_VAULT_LOCKS: dict[Path, threading.RLock] = {}


def _get_vault_lock(vault_path: Path) -> threading.RLock:
    resolved = Path(vault_path).resolve()
    with _VAULT_LOCKS_GUARD:
        lock = _VAULT_LOCKS.get(resolved)
        if lock is None:
            lock = threading.RLock()
            _VAULT_LOCKS[resolved] = lock
        return lock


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
    database_id: str | None = None


class VaultStore:
    """Canonical Markdown page storage manager with atomic writes and FTS5 sync."""

    def __init__(
        self,
        vault_path: Path,
        *,
        fts_index: FtsIndex | None = None,
        safety: SafetyManager | None = None,
        tokens: WriteTokenRegistry | None = None,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        self._lock = _get_vault_lock(self.vault_path)
        ensure_vault_structure(self.vault_path)
        self.tokens = tokens if tokens is not None else WriteTokenRegistry()
        self.fts_index = (
            fts_index
            if fts_index is not None
            else FtsIndex(self.vault_path / ".local-notion" / "index.sqlite")
        )
        self.safety = (
            safety
            if safety is not None
            else SafetyManager(
                self.vault_path,
                db_path=self.fts_index.db_path,
                tokens=self.tokens,
                fts_index=self.fts_index,
                reindex_callback=self._reindex_from_safety,
            )
        )

    def _reindex_from_safety(
        self, item_type: str, file_path: Path, entity_id: str | None
    ) -> None:
        resolved = file_path.resolve(strict=False)
        if item_type == "page" and resolved.is_file() and resolved.is_relative_to(self.vault_path):
            rel_path = resolved.relative_to(self.vault_path).as_posix()
            raw = resolved.read_text(encoding="utf-8")
            stat_res = resolved.stat()
            fallback_time = datetime.fromtimestamp(stat_res.st_mtime, tz=timezone.utc).strftime(
                "%Y-%m-%dT%H:%M:%SZ"
            )
            parsed = parse_page(raw, rel_path, fallback_time=fallback_time)
            fm = dict(parsed["frontmatter"])
            blocks = parsed["blocks"]
            fm["file_path"] = rel_path
            fm["word_count"] = word_count(blocks)
            self.fts_index.upsert_page(
                fm,
                blocks_plain_text(blocks),
                sha256_hex=compute_file_sha256(resolved),
                mtime_ns=stat_res.st_mtime_ns,
                sync_file_path=resolved,
            )

    def list_page_files(self) -> list[Path]:
        pages_dir = self.vault_path / "pages"
        if not pages_dir.exists():
            return []
        return sorted(p for p in pages_dir.rglob("*.md") if not should_ignore_path(p))

    def parse_markdown(
        self,
        raw_text: str,
        rel_path: str = "pages/untitled.md",
        fallback_time: str | None = None,
    ) -> dict[str, Any]:
        """Parse YAML frontmatter + Markdown body into normalized metadata and blocks."""
        return parse_page(raw_text, rel_path, fallback_time=fallback_time)

    def serialize_page(
        self,
        frontmatter: dict[str, Any],
        blocks: list[dict[str, Any]],
    ) -> str:
        """Serialize frontmatter and Block JSON back to canonical Markdown."""
        return _serialize_page_md(frontmatter, blocks)

    def _read_page_file(self, md_path: Path) -> tuple[str, dict[str, Any], list[dict[str, Any]]]:
        rel_path = md_path.relative_to(self.vault_path).as_posix()
        stat_res = md_path.stat()
        fallback_time = datetime.fromtimestamp(stat_res.st_mtime, tz=timezone.utc).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
        raw = md_path.read_text(encoding="utf-8")
        parsed = parse_page(raw, rel_path, fallback_time=fallback_time)
        fm = dict(parsed["frontmatter"])
        blocks = parsed["blocks"]
        return rel_path, fm, blocks

    def _find_page(self, page_id: str) -> tuple[Path, str, dict[str, Any], list[dict[str, Any]]]:
        with self.fts_index._lock, self.fts_index._connect() as conn:
            row = conn.execute(
                "SELECT file_path FROM pages_meta WHERE id = ?",
                (page_id,),
            ).fetchone()
        if row is not None:
            candidate = (self.vault_path / row["file_path"]).resolve(strict=False)
            if candidate.is_file() and candidate.is_relative_to(self.vault_path):
                rel_path, fm, blocks = self._read_page_file(candidate)
                if fm.get("id") == page_id:
                    return candidate, rel_path, fm, blocks

        for md_path in self.list_page_files():
            rel_path, fm, blocks = self._read_page_file(md_path)
            if fm.get("id") == page_id:
                return md_path, rel_path, fm, blocks
        raise NotFoundError(f"Page not found: {page_id}", details={"page_id": page_id})

    def _page_summary(
        self, fm: dict[str, Any], rel_path: str, blocks: list[dict[str, Any]]
    ) -> dict[str, Any]:
        return {
            "id": fm["id"],
            "title": fm["title"],
            "icon": fm.get("icon"),
            "cover": fm.get("cover"),
            "tags": list(fm.get("tags") or []),
            "font": fm.get("font", "sans"),
            "small_text": bool(fm.get("small_text", False)),
            "full_width": bool(fm.get("full_width", False)),
            "locked": bool(fm.get("locked", False)),
            "is_favorite": bool(fm.get("is_favorite", False)),
            "parent_id": fm.get("parent_id"),
            "order": int(fm.get("order", 0) or 0),
            "created_at": fm.get("created_at", ""),
            "updated_at": fm.get("updated_at", ""),
            "file_path": rel_path,
            "word_count": word_count(blocks),
        }

    def list_pages(
        self,
        parent_id: Any = _UNSET,
        favorite: bool | None = None,
        include_trashed: bool = False,
    ) -> list[dict[str, Any]]:
        with self._lock:
            summaries: list[dict[str, Any]] = []
            for md_path in self.list_page_files():
                rel_path, fm, blocks = self._read_page_file(md_path)
                if parent_id is not _UNSET and fm.get("parent_id") != parent_id:
                    continue
                if favorite is not None and bool(fm.get("is_favorite", False)) != bool(favorite):
                    continue
                summaries.append(self._page_summary(fm, rel_path, blocks))

            summaries.sort(
                key=lambda p: (
                    int(p.get("order", 0) or 0),
                    str(p.get("title") or "").lower(),
                    str(p.get("created_at") or ""),
                )
            )

            if include_trashed:
                for item in self.safety.list_trash():
                    if item.item_type == "page":
                        summaries.append(
                            {
                                "id": item.entity_id,
                                "title": item.title,
                                "icon": None,
                                "cover": None,
                                "tags": [],
                                "font": "sans",
                                "small_text": False,
                                "full_width": False,
                                "locked": False,
                                "is_favorite": False,
                                "parent_id": None,
                                "order": 0,
                                "created_at": item.deleted_at,
                                "updated_at": item.deleted_at,
                                "file_path": item.relative_path,
                                "word_count": 0,
                                "trashed": True,
                                "trash_id": item.trash_id,
                            }
                        )
            return summaries

    def get_page(self, page_id: str) -> dict[str, Any]:
        with self._lock:
            _, rel_path, fm, blocks = self._find_page(page_id)
            wc = word_count(blocks)
            backlinks = self.compute_backlinks(page_id, str(fm["title"]), rel_path)
            return {
                **fm,
                "file_path": rel_path,
                "blocks": blocks,
                "word_count": wc,
                "backlinks": backlinks,
            }

    def _safe_slug(self, title: str) -> str:
        cleaned = _RE_SLUG_INVALID.sub("-", (title or "").strip().lower()).strip(".-")
        cleaned = re.sub(r"-{2,}", "-", cleaned)
        if not cleaned:
            cleaned = "untitled"
        if cleaned in _WINDOWS_RESERVED_NAMES:
            cleaned = f"{cleaned}-page"
        return cleaned[:80]

    def _allocate_page_path(self, title: str) -> Path:
        pages_dir = self.vault_path / "pages"
        pages_dir.mkdir(parents=True, exist_ok=True)
        slug = self._safe_slug(title)
        candidate = pages_dir / f"{slug}.md"
        counter = 2
        while candidate.exists():
            candidate = pages_dir / f"{slug}-{counter}.md"
            counter += 1
        return candidate

    def create_page(
        self,
        title: str,
        *,
        parent_id: str | None = None,
        icon: str | None = None,
        cover: str | None = None,
        tags: list[str] | None = None,
        blocks: list[dict[str, Any]] | None = None,
        font: str = "sans",
        small_text: bool = False,
        full_width: bool = False,
        is_favorite: bool = False,
        order: int | None = None,
    ) -> dict[str, Any]:
        if font not in ("sans", "serif", "mono"):
            raise ValidationError(f"Invalid font '{font}'; expected sans|serif|mono")
        with self._lock:
            if parent_id is not None:
                self._find_page(parent_id)

            if order is None:
                siblings = self.list_pages(parent_id=parent_id)
                order = (max((int(s["order"]) for s in siblings), default=-1) + 1)

            page_id = f"pg_{uuid4().hex[:12]}"
            stamp = now_iso()
            target_path = self._allocate_page_path(title)
            rel_path = target_path.relative_to(self.vault_path).as_posix()
            clean_title = title.strip() if title and title.strip() else "Untitled"

            raw_fm: dict[str, Any] = {
                "id": page_id,
                "title": clean_title,
                "icon": icon,
                "cover": cover,
                "tags": list(tags or []),
                "font": font,
                "small_text": bool(small_text),
                "full_width": bool(full_width),
                "locked": False,
                "is_favorite": bool(is_favorite),
                "parent_id": parent_id,
                "order": int(order),
                "created_at": stamp,
                "updated_at": stamp,
            }
            norm_blocks = list(blocks or [])
            md_text = self.serialize_page(raw_fm, norm_blocks)
            sha = atomic_write_text(target_path, md_text, tokens=self.tokens)

            parsed = parse_page(md_text, rel_path, fallback_time=stamp)
            fm = dict(parsed["frontmatter"])
            parsed_blocks = parsed["blocks"]
            stat_res = target_path.stat()
            fm_meta = dict(fm)
            fm_meta["file_path"] = rel_path
            fm_meta["word_count"] = word_count(parsed_blocks)
            self.fts_index.upsert_page(
                fm_meta,
                blocks_plain_text(parsed_blocks),
                sha256_hex=sha,
                mtime_ns=stat_res.st_mtime_ns,
                sync_file_path=target_path,
            )
            return self.get_page(page_id)

    def update_page(
        self,
        page_id: str,
        updates: dict[str, Any],
        *,
        actor: str = "user",
    ) -> dict[str, Any]:
        with self._lock:
            file_path, rel_path, current_fm, current_blocks = self._find_page(page_id)

            if current_fm.get("locked") and updates.get("locked") is not False:
                raise PageLockedError(
                    f"Page '{page_id}' is locked and cannot be edited without unlocking",
                    details={"page_id": page_id},
                )

            if "font" in updates and updates["font"] is not None:
                if updates["font"] not in ("sans", "serif", "mono"):
                    raise ValidationError(f"Invalid font '{updates['font']}'")

            if "parent_id" in updates and updates["parent_id"] is not None:
                self._validate_parent_assignment(page_id, updates["parent_id"])

            if updates.get("create_snapshot", True):
                self.safety.create_snapshot(
                    "page",
                    page_id,
                    file_path,
                    actor=actor,
                    reason="pre_write",
                )

            new_fm = dict(current_fm)
            for field_name in (
                "title",
                "icon",
                "cover",
                "tags",
                "font",
                "small_text",
                "full_width",
                "locked",
                "is_favorite",
                "parent_id",
                "order",
            ):
                if field_name in updates:
                    new_fm[field_name] = updates[field_name]

            new_blocks = list(updates["blocks"]) if "blocks" in updates and updates["blocks"] is not None else current_blocks
            new_fm["updated_at"] = now_iso()
            new_fm = normalize_frontmatter(new_fm, new_blocks, rel_path)
            new_fm["id"] = page_id
            new_fm["updated_at"] = updates.get("updated_at") or now_iso()

            md_text = self.serialize_page(new_fm, new_blocks)
            sha = atomic_write_text(file_path, md_text, tokens=self.tokens)

            parsed = parse_page(md_text, rel_path, fallback_time=new_fm["updated_at"])
            final_fm = dict(parsed["frontmatter"])
            final_blocks = parsed["blocks"]
            stat_res = file_path.stat()
            fm_meta = dict(final_fm)
            fm_meta["file_path"] = rel_path
            fm_meta["word_count"] = word_count(final_blocks)
            self.fts_index.upsert_page(
                fm_meta,
                blocks_plain_text(final_blocks),
                sha256_hex=sha,
                mtime_ns=stat_res.st_mtime_ns,
                sync_file_path=file_path,
            )
            return self.get_page(page_id)

    def _validate_parent_assignment(self, page_id: str, new_parent_id: str) -> None:
        if new_parent_id == page_id:
            raise ValidationError(
                "A page cannot be its own parent",
                details={"page_id": page_id, "parent_id": new_parent_id},
            )
        all_pages = {p["id"]: p for p in self.list_pages()}
        if new_parent_id not in all_pages:
            raise NotFoundError(
                f"Parent page not found: {new_parent_id}",
                details={"parent_id": new_parent_id},
            )
        visited: set[str] = {page_id}
        curr: str | None = new_parent_id
        while curr is not None:
            if curr in visited:
                raise ValidationError(
                    "Moving page would create a parent cycle",
                    details={"page_id": page_id, "parent_id": new_parent_id},
                )
            visited.add(curr)
            parent_page = all_pages.get(curr)
            curr = parent_page.get("parent_id") if parent_page else None

    def move_page(
        self,
        page_id: str,
        parent_id: str | None,
        order: int,
    ) -> dict[str, Any]:
        with self._lock:
            file_path, rel_path, current_fm, current_blocks = self._find_page(page_id)
            if parent_id is not None:
                self._validate_parent_assignment(page_id, parent_id)

            new_fm = dict(current_fm)
            new_fm["parent_id"] = parent_id
            new_fm["order"] = int(order)
            new_fm["updated_at"] = now_iso()

            md_text = self.serialize_page(new_fm, current_blocks)
            sha = atomic_write_text(file_path, md_text, tokens=self.tokens)
            stat_res = file_path.stat()
            fm_meta = dict(new_fm)
            fm_meta["file_path"] = rel_path
            fm_meta["word_count"] = word_count(current_blocks)
            self.fts_index.upsert_page(
                fm_meta,
                blocks_plain_text(current_blocks),
                sha256_hex=sha,
                mtime_ns=stat_res.st_mtime_ns,
                sync_file_path=file_path,
            )
            return self._page_summary(new_fm, rel_path, current_blocks)

    def soft_delete_page(
        self,
        page_id: str,
        *,
        actor: str = "user",
        action_id: str | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            file_path, rel_path, fm, _ = self._find_page(page_id)
            effective_action_id = action_id or f"act_{uuid4().hex[:12]}"
            manifest = self.safety.soft_delete(
                file_path,
                item_type="page",
                entity_id=page_id,
                title=str(fm["title"]),
                actor=actor,
                action_id=effective_action_id,
                relative_path=rel_path,
            )
            self.fts_index.delete_document(page_id, "page", file_path=file_path)
            if action_id is None:
                self.safety.record_audit_log(
                    id=effective_action_id,
                    tool_name="workspace.delete_page",
                    action_type="soft_delete",
                    target_path=file_path,
                    target_id=page_id,
                    trash_id=manifest.trash_id,
                    autonomy_level="L3",
                    status="executed",
                )
            return {
                "trashed": True,
                "trash_id": manifest.trash_id,
                "action_id": effective_action_id,
            }

    def compute_backlinks(
        self,
        target_id: str,
        target_title: str,
        target_rel_path: str,
    ) -> list[dict[str, Any]]:
        norm_rel = target_rel_path.replace("\\", "/")
        rel_no_ext = norm_rel.removesuffix(".md").lower()
        pages_rel_no_ext = rel_no_ext.removeprefix("pages/")
        stem = Path(norm_rel).stem.lower()
        match_keys = {
            target_id.lower(),
            target_title.strip().lower(),
            stem,
            rel_no_ext,
            pages_rel_no_ext,
        }
        match_keys.discard("")

        backlinks: list[dict[str, Any]] = []
        for md_path in self.list_page_files():
            rel_path, fm, blocks = self._read_page_file(md_path)
            if fm.get("id") == target_id:
                continue
            mentions = extract_mentions(blocks)
            matched = any(
                (m.get("page_id") == target_id)
                or (
                    m.get("page_id") is None
                    and (m.get("title") or "").strip().lower() in match_keys
                )
                for m in mentions
            )
            if matched:
                backlinks.append(
                    {
                        "page_id": fm["id"],
                        "title": fm["title"],
                        "file_path": rel_path,
                    }
                )
        return backlinks
