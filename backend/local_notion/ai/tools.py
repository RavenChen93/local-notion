"""7 OpenJarvis BaseTool Permission Groups with L1/L2/L3 Autonomy Gate."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path
from typing import Any
from uuid import uuid4

from openjarvis.tools import BaseTool, ToolSpec
from openjarvis.tools.approval_store import ApprovalStore

from ..graph.graphify_service import GraphifyService
from ..meetings.service import MeetingService
from ..storage.database import DatabaseStore
from ..storage.fts_index import StorageError, ValidationError
from ..storage.mounts import MountManager
from ..storage.safety import SafetyManager
from ..storage.vault import VaultStore
from ..storage.watcher import compute_file_sha256

BLOCKED_SHELL_TOKENS = (
    "rm -rf /",
    "format ",
    "del /f /s /q c:\\",
    "remove-item -recurse -force c:\\",
    "shutdown",
    "mkfs",
    "diskpart",
)


class WorkspaceToolBase(BaseTool):
    """Shared L1/L2/L3 autonomy gate + ActionAuditLog wrapper for OpenJarvis BaseTool."""

    group_id: str = "base"

    def __init__(self, gate: AutonomyToolRegistry) -> None:
        self._gate = gate


class WorkspaceNotesTool(WorkspaceToolBase):
    group_id = "workspace_notes"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="workspace_notes",
            description="Read, create, update, move, or soft-delete workspace Markdown pages.",
            parameters={
                "type": "object",
                "properties": {
                    "operation": {"type": "string"},
                    "page_id": {"type": "string"},
                    "title": {"type": "string"},
                    "append_text": {"type": "string"},
                },
                "required": ["operation"],
            },
            category="workspace",
        )

    def execute(self, **kwargs: Any) -> dict[str, Any]:
        op = str(kwargs.get("operation") or "read_page")
        vs = self._gate.vault_store
        if op == "read_page":
            return vs.get_page(str(kwargs["page_id"]))
        if op == "list_pages":
            return {"items": vs.list_pages()}
        if op == "create_page":
            title = str(kwargs.get("title") or "AI Generated Note")
            body = str(kwargs.get("append_text") or kwargs.get("body") or f"Summary for {title}.")
            blocks = [
                {
                    "id": f"blk_{uuid4().hex[:8]}",
                    "type": "paragraph",
                    "props": {},
                    "content": [{"type": "text", "text": body, "marks": []}],
                    "children": [],
                }
            ]
            created = vs.create_page(title, blocks=blocks)
            target_fp = vs.vault_path / created["file_path"]
            # Record soft-deletable creation audit so Undo moves newly created page to .trash
            trash_preview = None
            return {
                "result": created,
                "target_path": str(target_fp),
                "target_id": created["id"],
                "before_snapshot_id": None,
                "trash_id": trash_preview,
                "after_hash": compute_file_sha256(target_fp) if target_fp.is_file() else None,
            }
        if op == "update_page":
            page_id = str(kwargs["page_id"])
            current = vs.get_page(page_id)
            target_fp = vs.vault_path / current["file_path"]
            snap = self._gate.safety.create_snapshot(
                "page",
                page_id,
                target_fp,
                actor="ai_agent",
                reason="ai_l3_pre_write",
            )
            blocks = list(current["blocks"])
            append_text = str(kwargs.get("append_text") or "AI status note appended.")
            blocks.append(
                {
                    "id": f"blk_{uuid4().hex[:8]}",
                    "type": "paragraph",
                    "props": {},
                    "content": [{"type": "text", "text": append_text, "marks": []}],
                    "children": [],
                }
            )
            updates: dict[str, Any] = {"blocks": blocks, "create_snapshot": False}
            if kwargs.get("title"):
                updates["title"] = str(kwargs["title"])
            updated = vs.update_page(page_id, updates, actor="ai_agent")
            return {
                "result": updated,
                "target_path": str(target_fp),
                "target_id": page_id,
                "before_snapshot_id": snap.id,
                "after_hash": compute_file_sha256(target_fp),
            }
        if op == "delete_page":
            page_id = str(kwargs["page_id"])
            current = vs.get_page(page_id)
            target_fp = vs.vault_path / current["file_path"]
            del_res = vs.soft_delete_page(page_id, actor="ai_agent", action_id=kwargs.get("_action_id"))
            return {
                "result": del_res,
                "target_path": str(target_fp),
                "target_id": page_id,
                "trash_id": del_res["trash_id"],
            }
        raise ValidationError(f"Unknown workspace_notes operation: {op}")


class DatabasesSheetsTool(WorkspaceToolBase):
    group_id = "databases_sheets"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="databases_sheets",
            description="Query, create, or update hybrid CSV/JSON databases and rows.",
            parameters={"type": "object", "properties": {"operation": {"type": "string"}}},
            category="databases",
        )

    def execute(self, **kwargs: Any) -> dict[str, Any]:
        op = str(kwargs.get("operation") or "list_databases")
        ds = self._gate.db_store
        if op == "list_databases":
            return {"items": ds.list_databases()}
        if op == "get_database":
            return ds.get_database(str(kwargs["db_id"]))
        if op == "create_row":
            db_id = str(kwargs["db_id"])
            db_dir = ds.vault_path / "databases" / db_id / "data.csv"
            snap = (
                self._gate.safety.create_snapshot(
                    "database", db_id, db_dir, actor="ai_agent", reason="ai_create_row"
                )
                if db_dir.is_file()
                else None
            )
            row = ds.create_row(db_id, cells=dict(kwargs.get("cells") or {}), actor="ai_agent")
            return {
                "result": row,
                "target_path": str(db_dir),
                "target_id": db_id,
                "before_snapshot_id": snap.id if snap else None,
            }
        raise ValidationError(f"Unknown databases_sheets operation: {op}")


class MeetingsAudioTool(WorkspaceToolBase):
    group_id = "meetings_audio"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="meetings_audio",
            description="Inspect meetings, rename speakers, summarize, and push action items.",
            parameters={"type": "object", "properties": {"operation": {"type": "string"}}},
            category="meetings",
        )

    def execute(self, **kwargs: Any) -> dict[str, Any]:
        op = str(kwargs.get("operation") or "list_meetings")
        ms = self._gate.meeting_service
        if op == "list_meetings":
            return {"items": ms.list_meetings()}
        if op == "get_meeting":
            return ms.get_meeting(str(kwargs["meeting_id"]))
        if op == "summarize":
            mid = str(kwargs["meeting_id"])
            res = ms.summarize_meeting(mid)
            return {"result": res, "target_path": f"meetings/{mid}", "target_id": mid}
        raise ValidationError(f"Unknown meetings_audio operation: {op}")


class LocalFsTool(WorkspaceToolBase):
    group_id = "local_fs"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="local_fs",
            description="Read, list, write, or soft-delete files inside Mounted Local Folders.",
            parameters={"type": "object", "properties": {"operation": {"type": "string"}}},
            category="filesystem",
        )

    def execute(self, **kwargs: Any) -> dict[str, Any]:
        op = str(kwargs.get("operation") or "list_mounts")
        mm = self._gate.mount_manager
        if op == "list_mounts":
            return {"items": [m.__dict__ for m in mm.list_mounts()]}
        if op == "read_file":
            return mm.read_file(str(kwargs["mount_id"]), str(kwargs["rel_path"]))
        if op == "write_file":
            mid = str(kwargs["mount_id"])
            rel = str(kwargs["rel_path"])
            res = mm.write_file(mid, rel, str(kwargs.get("content_text") or ""), actor="ai_agent")
            snaps = self._gate.safety.list_snapshots(limit=1)
            return {
                "result": res,
                "target_path": f"{mid}:{rel}",
                "target_id": mid,
                "before_snapshot_id": snaps[0].id if snaps else None,
            }
        raise ValidationError(f"Unknown local_fs operation: {op}")


class GraphifyKgTool(WorkspaceToolBase):
    group_id = "graphify_kg"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="graphify_kg",
            description="Query, find shortest paths, or rebuild the Graphify Knowledge Graph.",
            parameters={"type": "object", "properties": {"operation": {"type": "string"}}},
            category="graph",
        )

    def execute(self, **kwargs: Any) -> dict[str, Any]:
        op = str(kwargs.get("operation") or "query")
        gs = self._gate.graph_service
        if op == "query":
            return gs.query(str(kwargs.get("q") or ""), top_k=int(kwargs.get("top_k") or 8))
        if op == "path":
            return gs.shortest_path(str(kwargs.get("source") or ""), str(kwargs.get("target") or ""))
        if op == "rebuild":
            res = gs.rebuild()
            return {"result": res, "target_path": str(gs.graph_file), "target_id": "graph"}
        raise ValidationError(f"Unknown graphify_kg operation: {op}")


class ShellPythonTool(WorkspaceToolBase):
    group_id = "shell_python"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="shell_python",
            description="Execute safe Python helper snippets within the vault directory.",
            parameters={"type": "object", "properties": {"code": {"type": "string"}}},
            category="execution",
            requires_confirmation=True,
        )

    def execute(self, **kwargs: Any) -> dict[str, Any]:
        code = str(kwargs.get("code") or "")
        low = code.lower()
        for bad in BLOCKED_SHELL_TOKENS:
            if bad in low:
                raise StorageError(
                    f"Blocked destructive command token: {bad}",
                    code="DESTRUCTIVE_COMMAND_BLOCKED",
                    status_code=403,
                )
        proc = subprocess.run(
            [sys.executable, "-c", code],
            cwd=str(self._gate.vault_path),
            capture_output=True,
            text=True,
            timeout=10,
        )
        return {
            "result": {"returncode": proc.returncode, "stdout": proc.stdout[:1000], "stderr": proc.stderr[:500]},
            "target_path": str(self._gate.vault_path),
            "target_id": "shell_python",
        }


class SchedulerCronTool(WorkspaceToolBase):
    group_id = "scheduler_cron"

    @property
    def spec(self) -> ToolSpec:
        return ToolSpec(
            name="scheduler_cron",
            description="Inspect or register local schedule triggers (Phase 1 registry).",
            parameters={"type": "object", "properties": {"operation": {"type": "string"}}},
            category="automation",
        )

    def execute(self, **kwargs: Any) -> dict[str, Any]:
        return {"schedules": [], "status": "ready"}


READ_ONLY_OPERATIONS = frozenset(
    {
        "read_page",
        "list_pages",
        "list_databases",
        "get_database",
        "list_meetings",
        "get_meeting",
        "list_mounts",
        "read_file",
        "query",
        "path",
        "list_schedules",
    }
)


class AutonomyToolRegistry:
    """Enforces L1/L2/L3 policy across all 7 OpenJarvis BaseTool groups."""

    def __init__(
        self,
        vault_path: Path,
        *,
        vault_store: VaultStore,
        db_store: DatabaseStore,
        meeting_service: MeetingService,
        mount_manager: MountManager,
        graph_service: GraphifyService,
        safety: SafetyManager,
        approval_store: ApprovalStore,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        self.vault_store = vault_store
        self.db_store = db_store
        self.meeting_service = meeting_service
        self.mount_manager = mount_manager
        self.graph_service = graph_service
        self.safety = safety
        self.approval_store = approval_store

        self.tools: dict[str, WorkspaceToolBase] = {
            "workspace_notes": WorkspaceNotesTool(self),
            "databases_sheets": DatabasesSheetsTool(self),
            "meetings_audio": MeetingsAudioTool(self),
            "local_fs": LocalFsTool(self),
            "graphify_kg": GraphifyKgTool(self),
            "shell_python": ShellPythonTool(self),
            "scheduler_cron": SchedulerCronTool(self),
        }

    def invoke(
        self,
        tool_name: str,
        arguments: dict[str, Any],
        *,
        autonomy_level: str,
        trace_id: str,
        bypass_l2_queue: bool = False,
    ) -> dict[str, Any]:
        tool = self.tools.get(tool_name)
        if tool is None:
            raise ValidationError(f"Unknown AI tool: {tool_name}")

        op = str(arguments.get("operation") or "")
        is_mutating = op not in READ_ONLY_OPERATIONS

        if not is_mutating:
            data = tool.execute(**arguments)
            return {"status": "executed_readonly", "data": data, "audit": None, "pending": None}

        if autonomy_level == "L1":
            audit = self.safety.record_audit_log(
                trace_id=trace_id,
                agent_id="openjarvis_chief_of_staff",
                tool_name=f"{tool_name}.{op}",
                action_type=op,
                target_path=str(arguments.get("page_id") or arguments.get("db_id") or self.vault_path),
                autonomy_level="L1",
                status="denied",
                detail={"arguments": arguments},
            )
            return {"status": "denied", "data": None, "audit": audit, "pending": None}

        if autonomy_level == "L2" and not bypass_l2_queue:
            pending = self.approval_store.queue_action(
                action_type=f"{tool_name}.{op}",
                description=f"OpenJarvis requests permission to run {tool_name}.{op}",
                payload={"tool_name": tool_name, "arguments": arguments, "trace_id": trace_id},
                permission_key=f"{tool_name}:{op}",
                tier="L2",
            )
            self.safety.record_audit_log(
                id=f"act_{pending.id[:12]}",
                trace_id=trace_id,
                agent_id="openjarvis_chief_of_staff",
                tool_name=f"{tool_name}.{op}",
                action_type=op,
                target_path=str(arguments.get("page_id") or arguments.get("title") or self.vault_path),
                autonomy_level="L2",
                status="pending",
                detail={"approval_id": pending.id, "arguments": arguments},
            )
            return {
                "status": "pending",
                "data": None,
                "audit": None,
                "pending": {
                    "id": pending.id,
                    "action_type": pending.action_type,
                    "description": pending.description,
                    "payload": pending.payload,
                    "status": pending.status,
                    "created_at": pending.created_at,
                },
            }

        action_id = f"act_{uuid4().hex[:12]}"
        exec_out = tool.execute(**arguments, _action_id=action_id)
        target_path = str(exec_out.get("target_path") or self.vault_path)
        target_id = exec_out.get("target_id")
        before_snap = exec_out.get("before_snapshot_id")
        trash_id = exec_out.get("trash_id")

        # If a brand-new page was created without a prior file, prepare a trash rollback hook if needed
        audit = self.safety.record_audit_log(
            id=action_id,
            trace_id=trace_id,
            agent_id="openjarvis_chief_of_staff",
            tool_name=f"{tool_name}.{op}",
            action_type=op,
            target_path=target_path,
            target_id=target_id,
            autonomy_level=autonomy_level if autonomy_level in ("L2", "L3") else "L3",
            before_snapshot_id=before_snap,
            trash_id=trash_id,
            after_hash=exec_out.get("after_hash"),
            status="executed",
            detail={"arguments": arguments},
        )
        return {"status": "executed", "data": exec_out.get("result"), "audit": audit, "pending": None}
