"""Bidirectional watchdog file sync, atomic writes, and echo-suppression contracts."""

from __future__ import annotations

import asyncio
import hashlib
import inspect
import os
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from uuid import uuid4

from watchdog.events import FileSystemEvent, FileSystemEventHandler
from watchdog.observers import Observer

from .fts_index import FtsIndex, normalize_sync_path
from .markdown import blocks_plain_text, parse_page, word_count


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def compute_file_sha256(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def should_ignore_path(path: Path) -> bool:
    """Return True if path belongs to internal metadata, trash, temp files, or lock files."""
    parts_lower = {p.lower() for p in path.parts}
    if parts_lower & {".local-notion", ".trash", ".git"}:
        return True
    name = path.name.lower()
    if not name:
        return True
    if ".tmp." in name or name.endswith(".tmp"):
        return True
    if name.startswith("~$") or name.startswith(".~lock."):
        return True
    return False


class WriteTokenRegistry:
    """Tracks recent atomic app writes (path, sha256) to suppress watchdog echo events."""

    def __init__(self, ttl_seconds: float = 1.5) -> None:
        self._ttl_seconds = ttl_seconds
        self._lock = threading.Lock()
        self._tokens: dict[str, tuple[str, float]] = {}

    def register(self, path: Path, sha256_hex: str) -> None:
        norm = str(Path(path).resolve(strict=False)).lower()
        with self._lock:
            self._tokens[norm] = (sha256_hex, time.monotonic() + self._ttl_seconds)

    def consume_if_match(self, path: Path, sha256_hex: str) -> bool:
        norm = str(Path(path).resolve(strict=False)).lower()
        now = time.monotonic()
        with self._lock:
            entry = self._tokens.get(norm)
            if entry is None:
                return False
            expected_hash, expires_at = entry
            if now > expires_at:
                del self._tokens[norm]
                return False
            if expected_hash == sha256_hex:
                del self._tokens[norm]
                return True
            return False


def atomic_write_bytes(
    target: Path,
    data: bytes,
    tokens: WriteTokenRegistry | None = None,
) -> str:
    """Write bytes atomically via <target>.tmp.<uuid> + fsync + os.replace and register write token."""
    target_path = Path(target).resolve(strict=False)
    target_path.parent.mkdir(parents=True, exist_ok=True)
    digest = compute_sha256(data)
    tmp_path = target_path.parent / f"{target_path.name}.tmp.{uuid4().hex}"
    try:
        with tmp_path.open("wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        if tokens is not None:
            tokens.register(target_path, digest)
        os.replace(tmp_path, target_path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise
    return digest


def atomic_write_text(
    target: Path,
    text: str,
    encoding: str = "utf-8",
    tokens: WriteTokenRegistry | None = None,
) -> str:
    """Write UTF-8 text atomically and return SHA-256 hex digest."""
    return atomic_write_bytes(target, text.encode(encoding), tokens=tokens)


class _VaultEventHandler(FileSystemEventHandler):
    def __init__(self, watcher: VaultWatcher) -> None:
        super().__init__()
        self._watcher = watcher

    def on_created(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self._watcher._schedule_path(Path(str(event.src_path)), is_delete=False)

    def on_modified(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self._watcher._schedule_path(Path(str(event.src_path)), is_delete=False)

    def on_deleted(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self._watcher._schedule_path(Path(str(event.src_path)), is_delete=True)

    def on_moved(self, event: FileSystemEvent) -> None:
        if event.is_directory:
            return
        src = Path(str(event.src_path))
        dest = Path(str(getattr(event, "dest_path", "")))
        if str(src):
            self._watcher._schedule_path(src, is_delete=True)
        if str(dest):
            self._watcher._schedule_path(dest, is_delete=False)


class VaultWatcher:
    """Bidirectional watchdog observer with 250ms debounce and WriteToken echo suppression."""

    DEBOUNCE_SECONDS: float = 0.25

    def __init__(
        self,
        vault_path: Path,
        *,
        fts_index: FtsIndex | None = None,
        safety: Any | None = None,
        tokens: WriteTokenRegistry | None = None,
        on_event: Callable[[dict[str, Any]], Any] | None = None,
        loop: asyncio.AbstractEventLoop | None = None,
        debounce_seconds: float | None = None,
        mount_roots: dict[str, Path] | None = None,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        self.fts_index = fts_index
        self.safety = safety
        self.tokens = tokens if tokens is not None else WriteTokenRegistry()
        self.on_event = on_event
        self.loop = loop
        self._debounce_seconds = (
            float(debounce_seconds) if debounce_seconds is not None else self.DEBOUNCE_SECONDS
        )
        self._mount_roots: dict[str, Path] = {
            mid: Path(mpath).resolve() for mid, mpath in (mount_roots or {}).items()
        }
        self._timer_lock = threading.Lock()
        self._timers: dict[str, threading.Timer] = {}
        self._baseline_lock = threading.Lock()
        self._last_known_content: dict[str, str] = {}
        self._observer: Any | None = None
        self._handler = _VaultEventHandler(self)
        self._watches: dict[str, Any] = {}
        self._stopping = False
        self.running = False

    def seed_baseline(self, path: Path, content: str) -> None:
        norm = normalize_sync_path(path)
        with self._baseline_lock:
            self._last_known_content[norm] = content

    def remove_baseline(self, path: Path) -> None:
        norm = normalize_sync_path(path)
        with self._baseline_lock:
            self._last_known_content.pop(norm, None)

    def _seed_initial_baselines(self) -> None:
        pages_dir = self.vault_path / "pages"
        if pages_dir.is_dir():
            for md_file in pages_dir.rglob("*.md"):
                if md_file.is_file() and not should_ignore_path(md_file):
                    try:
                        self.seed_baseline(md_file, md_file.read_text(encoding="utf-8"))
                    except OSError:
                        pass
        db_dir = self.vault_path / "databases"
        if db_dir.is_dir():
            for md_file in db_dir.glob("*/rows/*.md"):
                if md_file.is_file() and not should_ignore_path(md_file):
                    try:
                        self.seed_baseline(md_file, md_file.read_text(encoding="utf-8"))
                    except OSError:
                        pass

    def start(self) -> None:
        if self.running:
            return
        self._stopping = False
        self._seed_initial_baselines()
        observer = Observer()
        self._observer = observer
        self._watches = {}
        if self.vault_path.exists():
            self._watches["__vault__"] = observer.schedule(
                self._handler, str(self.vault_path), recursive=True
            )
        for mount_id, mpath in self._mount_roots.items():
            if mpath.is_dir():
                self._watches[mount_id] = observer.schedule(
                    self._handler, str(mpath), recursive=True
                )
        observer.start()
        self.running = True

    def add_watch_path(self, mount_id: str, path: Path) -> None:
        resolved = Path(path).resolve()
        self._mount_roots[mount_id] = resolved
        if self.running and self._observer is not None and resolved.is_dir():
            if mount_id not in self._watches:
                self._watches[mount_id] = self._observer.schedule(
                    self._handler, str(resolved), recursive=True
                )

    def remove_watch_path(self, mount_id: str) -> None:
        self._mount_roots.pop(mount_id, None)
        watch = self._watches.pop(mount_id, None)
        if self.running and self._observer is not None and watch is not None:
            try:
                self._observer.unschedule(watch)
            except Exception:
                pass

    def stop(self, timeout: float = 2.0) -> None:
        self._stopping = True
        with self._timer_lock:
            timers = list(self._timers.values())
            self._timers.clear()
        for t in timers:
            t.cancel()
        observer = self._observer
        self._observer = None
        self._watches.clear()
        if observer is not None:
            try:
                observer.stop()
                observer.join(timeout=timeout)
            except Exception:
                pass
        self.running = False

    def _schedule_path(self, path: Path, *, is_delete: bool = False) -> None:
        if self._stopping or should_ignore_path(path):
            return
        norm = normalize_sync_path(path)
        with self._timer_lock:
            if self._stopping:
                return
            existing = self._timers.pop(norm, None)
            if existing is not None:
                existing.cancel()
            timer = threading.Timer(
                self._debounce_seconds,
                self._handle_path_event,
                args=(path, is_delete),
            )
            timer.daemon = True
            self._timers[norm] = timer
            timer.start()

    def _emit_event(self, event_name: str, payload: dict[str, Any]) -> None:
        if self.on_event is None:
            return
        frame = {
            "event": event_name,
            "payload": payload,
            "timestamp": _utc_now_iso(),
        }
        try:
            if inspect.iscoroutinefunction(self.on_event):
                target_loop = self.loop
                if target_loop is not None and target_loop.is_running():
                    asyncio.run_coroutine_threadsafe(self.on_event(frame), target_loop)
                return
            res = self.on_event(frame)
            if inspect.isawaitable(res):
                target_loop = self.loop
                if target_loop is not None and target_loop.is_running():
                    asyncio.run_coroutine_threadsafe(res, target_loop)
        except Exception:
            pass

    def _read_bytes_safe(self, path: Path) -> bytes | None:
        for attempt in range(4):
            try:
                return path.read_bytes()
            except FileNotFoundError:
                return None
            except PermissionError:
                if attempt < 3:
                    time.sleep(0.03)
                else:
                    return None
            except OSError:
                return None
        return None

    def _classify_path(self, path: Path) -> tuple[str, str | None] | None:
        """Return (entity_type, mount_id_or_None) if path is a tracked artifact."""
        resolved = path.resolve(strict=False)
        if resolved.is_relative_to(self.vault_path):
            rel = resolved.relative_to(self.vault_path).as_posix()
            if rel.startswith("pages/") and resolved.suffix.lower() == ".md":
                return ("page", None)
            if (
                rel.startswith("databases/")
                and "/rows/" in rel
                and resolved.suffix.lower() == ".md"
            ):
                return ("db_row", None)
            if rel.startswith("meetings/") and resolved.name.lower() == "transcript.md":
                return ("meeting", None)
            return None

        for mount_id, mount_root in list(self._mount_roots.items()):
            if resolved.is_relative_to(mount_root):
                from .mounts import SUPPORTED_MOUNT_EXTENSIONS

                if resolved.suffix.lower() in SUPPORTED_MOUNT_EXTENSIONS:
                    return ("mounted_file", mount_id)
                return None
        return None

    def _handle_path_event(self, path: Path, is_delete_hint: bool = False) -> None:
        norm = normalize_sync_path(path)
        with self._timer_lock:
            self._timers.pop(norm, None)
        if self._stopping or should_ignore_path(path):
            return

        resolved = path.resolve(strict=False)
        sync_row = self.fts_index.get_sync_state(resolved) if self.fts_index else None

        if not resolved.exists() or is_delete_hint and not resolved.exists():
            self.remove_baseline(resolved)
            if sync_row is not None and self.fts_index is not None:
                entity_type = sync_row["entity_type"]
                entity_id = sync_row["entity_id"]
                self.fts_index.delete_document(entity_id, entity_type, file_path=resolved)
                self._emit_event(
                    "file_deleted",
                    {
                        "entity_type": entity_type,
                        "entity_id": entity_id,
                        "path": str(resolved),
                        "source": "external",
                    },
                )
            return

        if resolved.is_dir():
            return

        raw_bytes = self._read_bytes_safe(resolved)
        if raw_bytes is None:
            return
        sha256_hex = compute_sha256(raw_bytes)

        # Dual echo suppression: 1) WriteTokenRegistry, 2) sync_state.sha256
        if self.tokens.consume_if_match(resolved, sha256_hex):
            if resolved.suffix.lower() in (".md", ".txt", ".csv"):
                self.seed_baseline(resolved, raw_bytes.decode("utf-8", errors="replace"))
            return

        if sync_row is not None and sync_row.get("sha256") == sha256_hex:
            if resolved.suffix.lower() in (".md", ".txt", ".csv"):
                with self._baseline_lock:
                    self._last_known_content.setdefault(
                        norm, raw_bytes.decode("utf-8", errors="replace")
                    )
            return

        classified = self._classify_path(resolved)
        if classified is None:
            return
        entity_type, mount_id = classified

        # Pre-sync snapshot when overwriting an existing tracked entity
        if sync_row is not None and self.safety is not None:
            with self._baseline_lock:
                prior_content = self._last_known_content.get(norm)
            if prior_content is None and self.fts_index is not None:
                prior_content = self.fts_index.get_document_body(
                    sync_row["entity_id"], sync_row["entity_type"]
                )
            if prior_content is not None:
                try:
                    self.safety.create_snapshot(
                        sync_row["entity_type"],
                        sync_row["entity_id"],
                        resolved,
                        before_content=prior_content,
                        actor="sync",
                        reason="pre_sync",
                    )
                except Exception:
                    pass

        stat = resolved.stat()
        mtime_ns = stat.st_mtime_ns
        fallback_time = datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
        entity_id = sync_row["entity_id"] if sync_row else ""

        if entity_type == "page":
            text = raw_bytes.decode("utf-8", errors="replace")
            rel_path = resolved.relative_to(self.vault_path).as_posix()
            parsed = parse_page(text, rel_path, fallback_time=fallback_time)
            fm = dict(parsed["frontmatter"])
            blocks = parsed["blocks"]
            entity_id = str(fm["id"])
            fm["file_path"] = rel_path
            fm["word_count"] = word_count(blocks)
            if self.fts_index is not None:
                self.fts_index.upsert_page(
                    fm,
                    blocks_plain_text(blocks),
                    sha256_hex=sha256_hex,
                    mtime_ns=mtime_ns,
                    sync_file_path=resolved,
                )
            self.seed_baseline(resolved, text)

        elif entity_type == "db_row":
            text = raw_bytes.decode("utf-8", errors="replace")
            rel_path = resolved.relative_to(self.vault_path).as_posix()
            parsed = parse_page(text, rel_path, fallback_time=fallback_time)
            fm = dict(parsed["frontmatter"])
            blocks = parsed["blocks"]
            entity_id = str(fm.get("id") or resolved.stem)
            db_id = str(fm.get("database_id") or resolved.parent.parent.name)
            if self.fts_index is not None:
                try:
                    self.fts_index.upsert_db_row(
                        {
                            "id": entity_id,
                            "database_id": db_id,
                            "title": fm.get("title") or entity_id,
                            "cells": {},
                            "detail_file_path": rel_path,
                            "source_path": rel_path,
                            "created_at": fm.get("created_at"),
                            "updated_at": fm.get("updated_at"),
                        },
                        body_text=blocks_plain_text(blocks),
                        sha256_hex=sha256_hex,
                        mtime_ns=mtime_ns,
                        sync_file_path=resolved,
                    )
                except Exception:
                    pass
            self.seed_baseline(resolved, text)

        elif entity_type == "mounted_file" and mount_id is not None:
            from .mounts import extract_text, validate_mount_subpath

            mount_root = self._mount_roots[mount_id]
            rel_str = resolved.relative_to(mount_root).as_posix()
            try:
                validate_mount_subpath(mount_root, rel_str)
            except PermissionError:
                return
            extracted = extract_text(resolved, strict=False)
            entity_id = "mf_" + hashlib.sha1(
                f"{mount_id}:{rel_str.lower()}".encode("utf-8")
            ).hexdigest()[:12]
            if self.fts_index is not None:
                self.fts_index.upsert_mounted_file(
                    {
                        "id": entity_id,
                        "mount_id": mount_id,
                        "relative_path": rel_str,
                        "absolute_path": str(resolved),
                        "file_ext": resolved.suffix.lower(),
                        "size_bytes": stat.st_size,
                        "sha256": sha256_hex,
                        "extracted_preview": extracted[:400],
                        "updated_at": fallback_time,
                    },
                    extracted_text=extracted,
                    sha256_hex=sha256_hex,
                    mtime_ns=mtime_ns,
                    sync_file_path=resolved,
                )
            if resolved.suffix.lower() in (".md", ".txt", ".csv"):
                self.seed_baseline(resolved, raw_bytes.decode("utf-8", errors="replace"))
            else:
                self.seed_baseline(resolved, extracted)

        elif entity_type == "meeting":
            text = raw_bytes.decode("utf-8", errors="replace")
            entity_id = sync_row["entity_id"] if sync_row else resolved.parent.name
            if self.fts_index is not None:
                self.fts_index.upsert_sync_state(
                    resolved, "meeting", entity_id, sha256_hex, mtime_ns, fallback_time
                )
            self.seed_baseline(resolved, text)

        event_name = "file_changed" if sync_row is not None else "file_created"
        self._emit_event(
            event_name,
            {
                "entity_type": entity_type,
                "entity_id": entity_id,
                "path": str(resolved),
                "source": "external",
            },
        )
