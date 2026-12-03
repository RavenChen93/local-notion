"""Safety net: .trash/ soft-delete, PageSnapshot, and ActionAuditLog contracts."""

from __future__ import annotations

import asyncio
import difflib
import inspect
import json
import os
import shutil
import stat
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Literal
from uuid import uuid4

from .fts_index import (
    ConfirmationRequiredError,
    ConflictError,
    FtsIndex,
    NotFoundError,
    PathSecurityError,
    StorageError,
    ValidationError,
)
from .markdown import blocks_plain_text, parse_page, word_count
from .watcher import WriteTokenRegistry, atomic_write_text, compute_file_sha256, compute_sha256

__all__ = [
    "ActionAuditEntry",
    "ConfirmationRequiredError",
    "ConflictError",
    "NotFoundError",
    "PageSnapshot",
    "PathSecurityError",
    "SafetyManager",
    "StorageError",
    "TrashManifest",
    "ValidationError",
]


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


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
    payload_name: str = ""


@dataclass(slots=True)
class PageSnapshot:
    id: str
    target_type: str
    target_id: str
    file_path: str
    content_hash: str
    snapshot_file: str
    actor: str = "user"
    reason: str = ""
    created_at: str = ""


@dataclass(slots=True)
class ActionAuditEntry:
    id: str
    trace_id: str | None
    agent_id: str | None
    tool_name: str
    action_type: str
    target_path: str
    target_id: str | None
    autonomy_level: str
    before_snapshot_id: str | None
    trash_id: str | None
    after_hash: str | None
    status: str
    detail_json: str = "{}"
    created_at: str = ""
    undone_at: str | None = None

    @property
    def action_id(self) -> str:
        return self.id

    @property
    def detail(self) -> dict[str, Any]:
        try:
            parsed = json.loads(self.detail_json or "{}")
            return parsed if isinstance(parsed, dict) else {}
        except ValueError:
            return {}


def _clear_readonly(path: Path) -> list[tuple[Path, int]]:
    """Temporarily make read-only files/dirs writable; return original modes."""
    saved: list[tuple[Path, int]] = []
    targets = [path]
    if path.is_dir():
        for root, dirs, files in os.walk(path):
            for d in dirs:
                targets.append(Path(root) / d)
            for f in files:
                targets.append(Path(root) / f)
    for item in targets:
        try:
            mode = item.stat().st_mode
            if not (mode & stat.S_IWRITE):
                saved.append((item, mode))
                os.chmod(item, mode | stat.S_IWRITE)
        except OSError:
            pass
    return saved


def _move_tree_safe(src: Path, dest: Path) -> None:
    """Move file or directory cleanly, handling Windows read-only attributes."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    ro_records: list[tuple[Path, bool]] = []
    if src.is_file():
        try:
            if not (src.stat().st_mode & stat.S_IWRITE):
                ro_records.append((dest, True))
        except OSError:
            pass
    elif src.is_dir():
        for root, _, files in os.walk(src):
            for f in files:
                fp = Path(root) / f
                try:
                    if not (fp.stat().st_mode & stat.S_IWRITE):
                        rel = fp.relative_to(src)
                        ro_records.append((dest / rel, True))
                except OSError:
                    pass
    try:
        shutil.move(str(src), str(dest))
    except PermissionError:
        _clear_readonly(src)
        shutil.move(str(src), str(dest))
    for dest_file, was_ro in ro_records:
        if was_ro and dest_file.exists():
            try:
                os.chmod(dest_file, 0o444)
            except OSError:
                pass


def _rmtree_safe(path: Path) -> None:
    def _onerror(func: Callable[..., Any], p: str, _exc: Any) -> None:
        try:
            os.chmod(p, stat.S_IWRITE)
        except OSError:
            pass
        func(p)

    shutil.rmtree(path, onerror=_onerror)


class SafetyManager:
    """Manages snapshots, .trash/ soft-deletes, action audit log, and 1-click Undo."""

    def __init__(
        self,
        vault_path: Path,
        *,
        db_path: Path | None = None,
        tokens: WriteTokenRegistry | None = None,
        fts_index: FtsIndex | None = None,
        reindex_callback: Callable[[str, Path, str | None], None] | None = None,
        on_event: Callable[[dict[str, Any]], Any] | None = None,
        loop: asyncio.AbstractEventLoop | None = None,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        self.trash_dir = self.vault_path / ".trash"
        self.snapshots_dir = self.vault_path / ".local-notion" / "snapshots"
        self.trash_dir.mkdir(parents=True, exist_ok=True)
        self.snapshots_dir.mkdir(parents=True, exist_ok=True)
        resolved_db = Path(db_path).resolve() if db_path else (self.vault_path / ".local-notion" / "index.sqlite")
        self.fts_index = fts_index if fts_index is not None else FtsIndex(resolved_db)
        self.tokens = tokens
        self.reindex_callback = reindex_callback
        self.on_event = on_event
        self.loop = loop

    def _validate_safe_id(self, identifier: str, label: str = "id") -> str:
        if not identifier or "/" in identifier or "\\" in identifier or ".." in identifier or "\x00" in identifier:
            raise PathSecurityError(f"Invalid {label}: {identifier!r}")
        return identifier

    def _default_reindex(self, item_type: str, file_path: Path, entity_id: str | None) -> None:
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

    def _trigger_reindex(self, item_type: str, file_path: Path, entity_id: str | None) -> None:
        if self.reindex_callback is not None:
            self.reindex_callback(item_type, file_path, entity_id)
        else:
            self._default_reindex(item_type, file_path, entity_id)

    # ------------------------------------------------------------------
    # Soft Delete / Trash
    # ------------------------------------------------------------------

    def soft_delete(
        self,
        target_path: Path,
        *,
        item_type: str,
        entity_id: str,
        title: str,
        actor: str = "user",
        mount_id: str | None = None,
        action_id: str | None = None,
        relative_path: str | None = None,
    ) -> TrashManifest:
        src = Path(target_path).resolve(strict=False)
        if not src.exists():
            raise NotFoundError(f"Cannot soft-delete missing path: {src}")

        trash_id = f"tr_{uuid4().hex[:12]}"
        entry_dir = self.trash_dir / trash_id
        payload_dir = entry_dir / "payload"
        payload_dir.mkdir(parents=True, exist_ok=True)
        dest_payload = payload_dir / src.name

        if relative_path is None:
            if src.is_relative_to(self.vault_path):
                relative_path = src.relative_to(self.vault_path).as_posix()
            else:
                relative_path = src.name

        _move_tree_safe(src, dest_payload)

        manifest = TrashManifest(
            trash_id=trash_id,
            original_path=str(src),
            relative_path=relative_path,
            item_type=item_type,
            entity_id=entity_id,
            title=title,
            deleted_at=_utc_now_iso(),
            actor=actor,
            mount_id=mount_id,
            action_id=action_id,
            payload_name=f"payload/{src.name}",
        )
        atomic_write_text(
            entry_dir / "manifest.json",
            json.dumps(asdict(manifest), indent=2, ensure_ascii=False),
        )
        return manifest

    def list_trash(self) -> list[TrashManifest]:
        items: list[TrashManifest] = []
        if not self.trash_dir.is_dir():
            return items
        for entry in self.trash_dir.iterdir():
            if not entry.is_dir():
                continue
            mf = entry / "manifest.json"
            if not mf.is_file():
                continue
            try:
                data = json.loads(mf.read_text(encoding="utf-8"))
                items.append(
                    TrashManifest(
                        trash_id=data["trash_id"],
                        original_path=data["original_path"],
                        relative_path=data.get("relative_path", ""),
                        item_type=data["item_type"],
                        entity_id=data["entity_id"],
                        title=data.get("title", ""),
                        deleted_at=data.get("deleted_at", ""),
                        actor=data.get("actor", "user"),
                        mount_id=data.get("mount_id"),
                        action_id=data.get("action_id"),
                        payload_name=data.get("payload_name", ""),
                    )
                )
            except (ValueError, KeyError, OSError):
                continue
        items.sort(key=lambda m: m.deleted_at, reverse=True)
        return items

    def get_trash_item(self, trash_id: str) -> TrashManifest:
        self._validate_safe_id(trash_id, "trash_id")
        mf = self.trash_dir / trash_id / "manifest.json"
        if not mf.is_file():
            raise NotFoundError(f"Trash item not found: {trash_id}")
        data = json.loads(mf.read_text(encoding="utf-8"))
        return TrashManifest(
            trash_id=data["trash_id"],
            original_path=data["original_path"],
            relative_path=data.get("relative_path", ""),
            item_type=data["item_type"],
            entity_id=data["entity_id"],
            title=data.get("title", ""),
            deleted_at=data.get("deleted_at", ""),
            actor=data.get("actor", "user"),
            mount_id=data.get("mount_id"),
            action_id=data.get("action_id"),
            payload_name=data.get("payload_name", ""),
        )

    def _resolve_trash_payload(self, entry_dir: Path, manifest: TrashManifest) -> Path:
        if manifest.payload_name:
            candidate = (entry_dir / manifest.payload_name).resolve(strict=False)
            if candidate.is_relative_to(entry_dir.resolve()) and candidate.exists():
                return candidate
        for child in entry_dir.iterdir():
            if child.name == "manifest.json":
                continue
            if child.name == "payload" and child.is_dir():
                inner = list(child.iterdir())
                if inner:
                    return inner[0]
            return child
        raise NotFoundError(f"Trash payload missing for {manifest.trash_id}")

    def _register_restore_tokens(self, payload: Path, dest: Path) -> None:
        if self.tokens is None:
            return
        if payload.is_file():
            self.tokens.register(dest, compute_file_sha256(payload))
        elif payload.is_dir():
            for root, _, files in os.walk(payload):
                for fname in files:
                    fp = Path(root) / fname
                    rel = fp.relative_to(payload)
                    self.tokens.register(dest / rel, compute_file_sha256(fp))

    def restore_trash(
        self,
        trash_id: str,
        *,
        on_collision: Literal["rename", "overwrite", "error"] = "rename",
    ) -> dict[str, Any]:
        manifest = self.get_trash_item(trash_id)
        entry_dir = (self.trash_dir / trash_id).resolve()
        payload = self._resolve_trash_payload(entry_dir, manifest)
        dest = Path(manifest.original_path).resolve(strict=False)
        dest.parent.mkdir(parents=True, exist_ok=True)

        if dest.exists():
            if on_collision == "error":
                raise ConflictError(
                    f"Restore destination already exists: {dest}",
                    details={"trash_id": trash_id, "destination": str(dest)},
                )
            elif on_collision == "overwrite":
                if dest.is_file():
                    self.create_snapshot(
                        manifest.item_type,
                        manifest.entity_id,
                        dest,
                        actor="user",
                        reason="pre_restore_overwrite",
                    )
                    try:
                        dest.unlink()
                    except PermissionError:
                        _clear_readonly(dest)
                        dest.unlink()
                elif dest.is_dir():
                    _rmtree_safe(dest)
            else:  # rename
                stem = dest.stem
                suffix = dest.suffix
                candidate = dest.with_name(f"{stem} (restored){suffix}")
                counter = 2
                while candidate.exists():
                    candidate = dest.with_name(f"{stem} (restored {counter}){suffix}")
                    counter += 1
                dest = candidate

        self._register_restore_tokens(payload, dest)
        _move_tree_safe(payload, dest)
        _rmtree_safe(entry_dir)
        self._trigger_reindex(manifest.item_type, dest, manifest.entity_id)

        return {
            "restored": True,
            "restored_path": str(dest),
            "entity_type": manifest.item_type,
            "entity_id": manifest.entity_id,
        }

    def purge_trash(self, trash_id: str, *, confirm: bool = False) -> bool:
        if confirm is not True:
            raise ConfirmationRequiredError(
                "Permanent trash purge requires confirm=True",
                details={"trash_id": trash_id},
            )
        self._validate_safe_id(trash_id, "trash_id")
        entry_dir = (self.trash_dir / trash_id).resolve(strict=False)
        if not entry_dir.is_relative_to(self.trash_dir.resolve()) or not entry_dir.exists():
            raise NotFoundError(f"Trash item not found: {trash_id}")
        _rmtree_safe(entry_dir)
        return True

    # ------------------------------------------------------------------
    # Snapshots & Diff
    # ------------------------------------------------------------------

    def create_snapshot(
        self,
        target_type: str,
        target_id: str,
        file_path: Path,
        before_content: str | None = None,
        *,
        actor: str = "user",
        reason: str = "",
    ) -> PageSnapshot:
        resolved = Path(file_path).resolve(strict=False)
        if before_content is None:
            if not resolved.is_file():
                raise NotFoundError(f"Snapshot target file does not exist: {resolved}")
            before_content = resolved.read_text(encoding="utf-8")

        snap_id = f"snap_{uuid4().hex[:12]}"
        created_at = _utc_now_iso()
        content_hash = compute_sha256(before_content.encode("utf-8"))
        snap_path = self.snapshots_dir / f"{snap_id}.json"
        snap_rel = snap_path.relative_to(self.vault_path).as_posix()

        payload = {
            "id": snap_id,
            "target_type": target_type,
            "target_id": target_id,
            "file_path": str(resolved),
            "content_hash": content_hash,
            "actor": actor,
            "reason": reason,
            "created_at": created_at,
            "content": before_content,
        }
        atomic_write_text(snap_path, json.dumps(payload, indent=2, ensure_ascii=False))

        with self.fts_index._lock, self.fts_index._connect(commit=True) as conn:
            conn.execute(
                """
                INSERT INTO snapshots (
                    id, target_type, target_id, file_path, content_hash,
                    snapshot_file, actor, reason, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    snap_id,
                    target_type,
                    target_id,
                    str(resolved),
                    content_hash,
                    snap_rel,
                    actor,
                    reason,
                    created_at,
                ),
            )

        return PageSnapshot(
            id=snap_id,
            target_type=target_type,
            target_id=target_id,
            file_path=str(resolved),
            content_hash=content_hash,
            snapshot_file=snap_rel,
            actor=actor,
            reason=reason,
            created_at=created_at,
        )

    def list_snapshots(
        self,
        target_id: str | None = None,
        limit: int = 100,
    ) -> list[PageSnapshot]:
        safe_limit = max(1, min(int(limit), 500))
        with self.fts_index._lock, self.fts_index._connect() as conn:
            if target_id:
                rows = conn.execute(
                    """
                    SELECT * FROM snapshots
                    WHERE target_id = ?
                    ORDER BY created_at DESC, rowid DESC
                    LIMIT ?
                    """,
                    (target_id, safe_limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT * FROM snapshots
                    ORDER BY created_at DESC, rowid DESC
                    LIMIT ?
                    """,
                    (safe_limit,),
                ).fetchall()
        return [
            PageSnapshot(
                id=r["id"],
                target_type=r["target_type"],
                target_id=r["target_id"],
                file_path=r["file_path"],
                content_hash=r["content_hash"],
                snapshot_file=r["snapshot_file"],
                actor=r["actor"],
                reason=r["reason"],
                created_at=r["created_at"],
            )
            for r in rows
        ]

    def get_snapshot(self, snapshot_id: str) -> dict[str, Any]:
        self._validate_safe_id(snapshot_id, "snapshot_id")
        with self.fts_index._lock, self.fts_index._connect() as conn:
            row = conn.execute(
                "SELECT * FROM snapshots WHERE id = ?",
                (snapshot_id,),
            ).fetchone()
        if row is None:
            raise NotFoundError(f"Snapshot not found: {snapshot_id}")

        snap_file = self.vault_path / row["snapshot_file"]
        if not snap_file.is_file():
            snap_file = self.snapshots_dir / f"{snapshot_id}.json"
        if not snap_file.is_file():
            raise NotFoundError(f"Snapshot payload file missing: {snapshot_id}")
        data = json.loads(snap_file.read_text(encoding="utf-8"))
        return {
            "id": row["id"],
            "target_type": row["target_type"],
            "target_id": row["target_id"],
            "file_path": row["file_path"],
            "content_hash": row["content_hash"],
            "snapshot_file": row["snapshot_file"],
            "actor": row["actor"],
            "reason": row["reason"],
            "created_at": row["created_at"],
            "content": data.get("content", ""),
        }

    def get_snapshot_diff(self, snapshot_id: str) -> dict[str, Any]:
        snap = self.get_snapshot(snapshot_id)
        before_text = str(snap["content"])
        target_path = Path(snap["file_path"])
        current_text = target_path.read_text(encoding="utf-8") if target_path.is_file() else ""
        diff_lines = difflib.unified_diff(
            before_text.splitlines(keepends=True),
            current_text.splitlines(keepends=True),
            fromfile=f"snapshot:{snapshot_id}",
            tofile=target_path.name,
        )
        return {
            "snapshot_id": snapshot_id,
            "unified_diff": "".join(diff_lines),
            "before_text": before_text,
            "current_text": current_text,
        }

    def restore_snapshot(self, snapshot_id: str, *, actor: str = "user") -> dict[str, Any]:
        snap = self.get_snapshot(snapshot_id)
        target_path = Path(snap["file_path"]).resolve(strict=False)
        pre_snap: PageSnapshot | None = None
        if target_path.is_file():
            pre_snap = self.create_snapshot(
                snap["target_type"],
                snap["target_id"],
                target_path,
                actor=actor,
                reason="pre_restore",
            )
        before_text = str(snap["content"])
        atomic_write_text(target_path, before_text, tokens=self.tokens)
        self._trigger_reindex(snap["target_type"], target_path, snap["target_id"])
        return {
            "restored": True,
            "target_id": snap["target_id"],
            "new_snapshot_id": pre_snap.id if pre_snap else None,
        }

    # ------------------------------------------------------------------
    # Action Audit Log & 1-Click Undo
    # ------------------------------------------------------------------

    def record_audit_log(
        self,
        *,
        tool_name: str,
        action_type: str,
        target_path: str | Path,
        autonomy_level: str = "L3",
        status: str = "executed",
        id: str | None = None,
        action_id: str | None = None,
        trace_id: str | None = None,
        agent_id: str | None = None,
        target_id: str | None = None,
        before_snapshot_id: str | None = None,
        trash_id: str | None = None,
        after_hash: str | None = None,
        detail: dict[str, Any] | None = None,
        detail_json: str | None = None,
        target_type: str | None = None,
        after_snapshot_id: str | None = None,
        created_at: str | None = None,
        undone_at: str | None = None,
    ) -> ActionAuditEntry:
        if autonomy_level not in ("L1", "L2", "L3"):
            raise ValidationError(f"Invalid autonomy_level: {autonomy_level}")
        if status not in ("pending", "executed", "undone", "denied", "failed"):
            raise ValidationError(f"Invalid audit status: {status}")

        entry_id = id or action_id or f"act_{uuid4().hex[:12]}"
        stamp = created_at or _utc_now_iso()

        merged_detail: dict[str, Any] = {}
        if detail_json:
            try:
                loaded = json.loads(detail_json)
                if isinstance(loaded, dict):
                    merged_detail.update(loaded)
            except ValueError:
                pass
        if detail:
            merged_detail.update(detail)
        if target_type is not None:
            merged_detail["target_type"] = target_type
        if after_snapshot_id is not None:
            merged_detail["after_snapshot_id"] = after_snapshot_id
        encoded_detail = json.dumps(merged_detail, ensure_ascii=False)

        with self.fts_index._lock, self.fts_index._connect(commit=True) as conn:
            conn.execute(
                """
                INSERT INTO action_audit_log (
                    id, trace_id, agent_id, tool_name, action_type, target_path,
                    target_id, autonomy_level, before_snapshot_id, trash_id,
                    after_hash, status, detail_json, created_at, undone_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    entry_id,
                    trace_id,
                    agent_id,
                    tool_name,
                    action_type,
                    str(target_path),
                    target_id,
                    autonomy_level,
                    before_snapshot_id,
                    trash_id,
                    after_hash,
                    status,
                    encoded_detail,
                    stamp,
                    undone_at,
                ),
            )

        return ActionAuditEntry(
            id=entry_id,
            trace_id=trace_id,
            agent_id=agent_id,
            tool_name=tool_name,
            action_type=action_type,
            target_path=str(target_path),
            target_id=target_id,
            autonomy_level=autonomy_level,
            before_snapshot_id=before_snapshot_id,
            trash_id=trash_id,
            after_hash=after_hash,
            status=status,
            detail_json=encoded_detail,
            created_at=stamp,
            undone_at=undone_at,
        )

    def _row_to_audit(self, row: Any) -> ActionAuditEntry:
        return ActionAuditEntry(
            id=row["id"],
            trace_id=row["trace_id"],
            agent_id=row["agent_id"],
            tool_name=row["tool_name"],
            action_type=row["action_type"],
            target_path=row["target_path"],
            target_id=row["target_id"],
            autonomy_level=row["autonomy_level"],
            before_snapshot_id=row["before_snapshot_id"],
            trash_id=row["trash_id"],
            after_hash=row["after_hash"],
            status=row["status"],
            detail_json=row["detail_json"],
            created_at=row["created_at"],
            undone_at=row["undone_at"],
        )

    def get_audit_log(self, action_id: str) -> ActionAuditEntry:
        with self.fts_index._lock, self.fts_index._connect() as conn:
            row = conn.execute(
                "SELECT * FROM action_audit_log WHERE id = ?",
                (action_id,),
            ).fetchone()
        if row is None:
            raise NotFoundError(f"Action audit log entry not found: {action_id}")
        return self._row_to_audit(row)

    def list_audit_logs(
        self,
        trace_id: str | None = None,
        status: str | None = None,
        limit: int = 50,
    ) -> list[ActionAuditEntry]:
        clauses: list[str] = []
        params: list[Any] = []
        if trace_id:
            clauses.append("trace_id = ?")
            params.append(trace_id)
        if status:
            clauses.append("status = ?")
            params.append(status)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        safe_limit = max(1, min(int(limit), 500))
        params.append(safe_limit)
        with self.fts_index._lock, self.fts_index._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT * FROM action_audit_log
                {where}
                ORDER BY created_at DESC, rowid DESC
                LIMIT ?
                """,
                params,
            ).fetchall()
        return [self._row_to_audit(r) for r in rows]

    def mark_audit_undone(self, action_id: str) -> ActionAuditEntry:
        undone_at = _utc_now_iso()
        with self.fts_index._lock, self.fts_index._connect(commit=True) as conn:
            row = conn.execute(
                "SELECT * FROM action_audit_log WHERE id = ?",
                (action_id,),
            ).fetchone()
            if row is None:
                raise NotFoundError(f"Action audit log entry not found: {action_id}")
            if row["status"] != "executed":
                raise ConflictError(
                    f"Action {action_id} cannot be undone in status '{row['status']}'",
                    details={"action_id": action_id, "status": row["status"]},
                )
            conn.execute(
                "UPDATE action_audit_log SET status = 'undone', undone_at = ? WHERE id = ?",
                (undone_at, action_id),
            )
            updated = conn.execute(
                "SELECT * FROM action_audit_log WHERE id = ?",
                (action_id,),
            ).fetchone()
        return self._row_to_audit(updated)

    def _emit_event(self, frame: dict[str, Any]) -> None:
        if self.on_event is None:
            return
        try:
            target_loop = self.loop
            if target_loop is None:
                try:
                    target_loop = asyncio.get_running_loop()
                except RuntimeError:
                    target_loop = None

            if inspect.iscoroutinefunction(self.on_event):
                if target_loop is not None and target_loop.is_running():
                    try:
                        running_loop = asyncio.get_running_loop()
                    except RuntimeError:
                        running_loop = None
                    if running_loop is target_loop:
                        target_loop.create_task(self.on_event(frame))
                    else:
                        asyncio.run_coroutine_threadsafe(self.on_event(frame), target_loop)
                return

            res = self.on_event(frame)
            if inspect.isawaitable(res):
                if target_loop is not None and target_loop.is_running():
                    try:
                        running_loop = asyncio.get_running_loop()
                    except RuntimeError:
                        running_loop = None
                    if running_loop is target_loop:
                        target_loop.create_task(res)
                    else:
                        asyncio.run_coroutine_threadsafe(res, target_loop)
                elif inspect.iscoroutine(res):
                    res.close()
        except Exception:
            pass

    def undo_action(self, action_id: str) -> dict[str, Any]:
        entry = self.get_audit_log(action_id)
        if entry.status != "executed":
            raise ConflictError(
                f"Action {action_id} cannot be undone in status '{entry.status}'",
                details={"action_id": action_id, "status": entry.status},
            )

        restored_path = entry.target_path
        if entry.trash_id:
            res = self.restore_trash(entry.trash_id, on_collision="overwrite")
            restored_path = res["restored_path"]
        elif entry.before_snapshot_id:
            self.restore_snapshot(entry.before_snapshot_id, actor="undo")
        else:
            raise ConflictError(
                f"Action {action_id} has neither trash_id nor before_snapshot_id to undo",
                details={"action_id": action_id},
            )

        self.mark_audit_undone(action_id)
        self._emit_event(
            {
                "event": "undo_completed",
                "payload": {
                    "action_id": action_id,
                    "restored_path": restored_path,
                    "target_id": entry.target_id,
                },
                "timestamp": _utc_now_iso(),
            }
        )
        return {
            "undone": True,
            "action_id": action_id,
            "restored_path": restored_path,
        }
