"""OpenJarvis 1.0.4 Assistant Coordinator, TraceStore, ApprovalStore, and Inline AI."""

from __future__ import annotations

import json
import re
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any, Callable
from uuid import uuid4

from openjarvis.core.types import Message, StepType, Trace, TraceStep
from openjarvis.tools.approval_store import ApprovalStore
from openjarvis.traces.store import TraceStore

from ..config import VaultConfig, ensure_vault_structure
from ..graph.graphify_service import GraphifyService
from ..meetings.transcription import run_mock_diarization, run_mock_summary
from ..storage.database import DatabaseStore
from ..storage.fts_index import FtsIndex, NotFoundError, StorageError, ValidationError
from ..storage.mounts import MountManager, extract_text, validate_mount_subpath
from ..storage.safety import ActionAuditEntry, SafetyManager
from ..storage.vault import VaultStore
from .engine import EngineRouter, VaultSecretsManager
from .tools import AutonomyToolRegistry


def _audit_to_dict(entry: ActionAuditEntry) -> dict[str, Any]:
    return {
        "id": entry.id,
        "trace_id": entry.trace_id,
        "agent_id": entry.agent_id,
        "tool_name": entry.tool_name,
        "action_type": entry.action_type,
        "target_path": entry.target_path,
        "target_id": entry.target_id,
        "autonomy_level": entry.autonomy_level,
        "before_snapshot_id": entry.before_snapshot_id,
        "trash_id": entry.trash_id,
        "after_hash": entry.after_hash,
        "status": entry.status,
        "detail": entry.detail,
        "created_at": entry.created_at,
        "undone_at": entry.undone_at,
    }


class OpenJarvisAssistant:
    """Official OpenJarvis 1.0.4 TraceStore + ApprovalStore + 7-group Tool coordinator."""

    def __init__(
        self,
        vault_path: Path,
        *,
        vault_store: VaultStore,
        db_store: DatabaseStore,
        meeting_service: Any,
        mount_manager: MountManager,
        graph_service: GraphifyService,
        fts_index: FtsIndex,
        safety: SafetyManager,
        mock_ai: bool = False,
        on_event: Callable[[dict[str, Any]], Any] | None = None,
    ) -> None:
        self.vault_path = Path(vault_path).resolve()
        ensure_vault_structure(self.vault_path)
        meta_dir = self.vault_path / ".local-notion"
        self.secrets = VaultSecretsManager(self.vault_path)
        self.router = EngineRouter(self.vault_path, secrets=self.secrets, mock_ai=mock_ai)
        self.trace_store = TraceStore(meta_dir / "traces.sqlite")
        self.approval_store = ApprovalStore(str(meta_dir / "approvals.sqlite"))

        self.vault_store = vault_store
        self.db_store = db_store
        self.meeting_service = meeting_service
        self.mount_manager = mount_manager
        self.graph_service = graph_service
        self.fts_index = fts_index
        self.safety = safety
        self.mock_ai = mock_ai
        self.on_event = on_event

        self.registry = AutonomyToolRegistry(
            self.vault_path,
            vault_store=vault_store,
            db_store=db_store,
            meeting_service=meeting_service,
            mount_manager=mount_manager,
            graph_service=graph_service,
            safety=safety,
            approval_store=self.approval_store,
        )

    def _load_config(self) -> VaultConfig:
        cfg_file = self.vault_path / ".local-notion" / "config.json"
        if not cfg_file.is_file():
            return ensure_vault_structure(self.vault_path)
        raw = json.loads(cfg_file.read_text(encoding="utf-8"))
        raw["vault_path"] = str(self.vault_path)
        return VaultConfig.model_validate(raw)

    def has_ready_engine(self) -> bool:
        return self.router.resolve_engine(self._load_config()) is not None

    def get_status(self) -> dict[str, Any]:
        cfg = self._load_config()
        active = self.router.resolve_engine(cfg)
        return {
            "autonomy_level": cfg.autonomy_level,
            "primary_engine": active.engine_id if active else "no-engine-ready",
            "available_engines": self.router.available_engines(cfg),
            "mock_mode": bool(self.mock_ai or cfg.ai_routing.mock_mode),
        }

    def diarize_meeting(
        self,
        meta: dict[str, Any],
        *,
        glossary: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        return run_mock_diarization(glossary=glossary)

    def summarize_segments(
        self,
        segments: list[dict[str, Any]],
        *,
        glossary: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        return run_mock_summary(segments, glossary=glossary)

    def _plan_tool_intent(
        self,
        message: str,
        mentions: list[dict[str, Any]],
    ) -> tuple[str, dict[str, Any]] | None:
        msg_low = message.lower()

        # Create page intent
        m_create = re.search(
            r"(?:create|new|建立|新增)\s+(?:a\s+)?(?:new\s+)?page\s+(?:titled|called|named|標題為)?\s*([A-Za-z0-9 _-]+?)(?:\s+with\s+(.+))?$",
            message.strip(),
            re.IGNORECASE,
        )
        if m_create:
            title = m_create.group(1).strip(" \"'`")
            body = (m_create.group(2) or "Generated by OpenJarvis.").strip()
            return (
                "workspace_notes",
                {"operation": "create_page", "title": title, "append_text": body},
            )

        # Update / append page intent
        if any(w in msg_low for w in ("update ", "append ", "修改", "更新", "附加")):
            target_page_id: str | None = None
            for m in mentions:
                if m.get("type") == "page" and m.get("id"):
                    target_page_id = str(m["id"])
                    break
            if not target_page_id:
                m_pid = re.search(r"\b(page_[a-z0-9_]+|pg_[a-z0-9_]+)\b", message, re.IGNORECASE)
                if m_pid:
                    target_page_id = m_pid.group(1)
            if target_page_id:
                return (
                    "workspace_notes",
                    {
                        "operation": "update_page",
                        "page_id": target_page_id,
                        "append_text": f"AI status note: {message.strip()}",
                    },
                )
        return None

    def chat(
        self,
        message: str,
        *,
        conversation_id: str | None = None,
        mentions: list[dict[str, Any]] | None = None,
        use_graphrag: bool = True,
        autonomy_level: str | None = None,
    ) -> dict[str, Any]:
        clean_msg = (message or "").strip()
        if not clean_msg:
            raise ValidationError("Chat message cannot be empty")

        cfg = self._load_config()
        eff_autonomy = autonomy_level or cfg.autonomy_level
        if eff_autonomy not in ("L1", "L2", "L3"):
            raise ValidationError(f"Invalid autonomy_level: {eff_autonomy}")

        engine = self.router.resolve_engine(cfg)
        if engine is None:
            raise StorageError(
                "No AI inference engine available; start Ollama or configure a BYOK key",
                code="NO_ENGINE_READY",
                status_code=503,
            )

        conv_id = conversation_id or f"conv_{uuid4().hex[:10]}"
        trace_id = f"trc_{uuid4().hex[:12]}"
        t_start = time.time()
        steps: list[TraceStep] = []

        # 1. Context & GraphRAG Citations
        citations: list[dict[str, Any]] = []
        context_snippets: list[str] = []
        seen_cites: set[str] = set()

        total_ctx_chars = 0
        max_ctx_chars = 36000
        mention_list = list(mentions or [])
        per_mention_budget = max(4000, min(16000, 32000 // max(1, len(mention_list))))

        for m in mention_list:
            mtype = str(m.get("type") or "page")
            mid = str(m.get("id") or "")
            if mtype == "page" and mid:
                try:
                    p = self.vault_store.get_page(mid)
                    citations.append(
                        {
                            "doc_id": p["id"],
                            "doc_type": "page",
                            "title": p["title"],
                            "path": p["file_path"],
                        }
                    )
                    seen_cites.add(p["id"])
                    body = self.fts_index.get_document_body(p["id"], "page") or ""
                    snippet = body[:per_mention_budget]
                    context_snippets.append(f"[Page {p['title']} ({p['file_path']})]:\n{snippet}")
                    total_ctx_chars += len(snippet)
                except NotFoundError:
                    pass
            elif mtype == "meeting" and mid:
                try:
                    mtg = self.meeting_service.get_meeting(mid)
                    doc_key = f"meeting:{mid}"
                    if doc_key not in seen_cites:
                        seen_cites.add(doc_key)
                        citations.append(
                            {
                                "doc_id": mid,
                                "doc_type": "meeting",
                                "title": mtg.get("title") or mid,
                                "path": f"meetings/{mid}",
                            }
                        )
                    parts: list[str] = []
                    if mtg.get("summary_md"):
                        parts.append(f"摘要：\n{mtg['summary_md']}")
                    if mtg.get("action_items"):
                        ai_lines = [
                            f"- {it.get('title', '')} (負責人: {it.get('owner', '')}, 到期: {it.get('due_date', '')})"
                            for it in mtg["action_items"]
                        ]
                        parts.append("待辦事項：\n" + "\n".join(ai_lines))
                    if mtg.get("transcript"):
                        tr_lines = [
                            f"[{seg.get('speaker', 'Speaker')}] {seg.get('text', '')}"
                            for seg in mtg["transcript"][:60]
                        ]
                        parts.append("逐字稿節錄：\n" + "\n".join(tr_lines))
                    snippet = ("\n\n".join(parts) or "(此會議尚無摘要或逐字稿)")[:per_mention_budget]
                    context_snippets.append(f"[Meeting {mtg.get('title') or mid}]:\n{snippet}")
                    total_ctx_chars += len(snippet)
                except Exception:
                    pass
            elif mtype == "mounted_file":
                mount_id = str(m.get("mount_id") or "")
                rel_path = str(m.get("rel_path") or "")
                if mount_id and rel_path:
                    try:
                        mnt = self.mount_manager.get_mount(mount_id)
                        target = validate_mount_subpath(Path(mnt.absolute_path).resolve(), rel_path)
                        preview_cache_dir = self.vault_path / ".local-notion" / "preview_cache"
                        extracted = extract_text(target, preview_cache_dir=preview_cache_dir)
                        doc_key = f"mount:{mount_id}:{rel_path}"
                        if doc_key not in seen_cites:
                            seen_cites.add(doc_key)
                            citations.append(
                                {
                                    "doc_id": doc_key,
                                    "doc_type": "mounted_file",
                                    "title": target.name,
                                    "path": f"{mnt.label}/{rel_path}",
                                    "mount_id": mount_id,
                                    "rel_path": rel_path,
                                }
                            )
                        snippet = (extracted or "(無法擷取純文字內容)")[:per_mention_budget]
                        context_snippets.append(f"[Mounted File {mnt.label}/{rel_path}]:\n{snippet}")
                        total_ctx_chars += len(snippet)
                    except Exception:
                        pass

        fts_hits = self.fts_index.search(clean_msg, limit=5)
        if use_graphrag:
            fts_hits = self.graph_service.augment_search_results(fts_hits, clean_msg, limit=6)

        for hit in fts_hits:
            if hit["doc_id"] not in seen_cites:
                seen_cites.add(hit["doc_id"])
                citations.append(
                    {
                        "doc_id": hit["doc_id"],
                        "doc_type": hit["doc_type"],
                        "title": hit["title"],
                        "path": hit["source_path"],
                    }
                )
            if total_ctx_chars < max_ctx_chars:
                body = self.fts_index.get_document_body(hit["doc_id"], hit.get("doc_type")) or hit.get("snippet") or ""
                if body:
                    budget = min(2500, max_ctx_chars - total_ctx_chars)
                    snippet = body[:budget]
                    context_snippets.append(f"[{hit.get('doc_type', 'doc')} {hit['title']} ({hit['source_path']})]:\n{snippet}")
                    total_ctx_chars += len(snippet)

        # 2. Tool Execution via L1/L2/L3 Autonomy Gate
        tool_actions: list[dict[str, Any]] = []
        pending_approvals: list[dict[str, Any]] = []
        intent = self._plan_tool_intent(clean_msg, list(mentions or []))
        if intent is not None:
            tool_name, tool_args = intent
            step_t0 = time.time()
            outcome = self.registry.invoke(
                tool_name,
                tool_args,
                autonomy_level=eff_autonomy,
                trace_id=trace_id,
            )
            steps.append(
                TraceStep(
                    step_type=StepType.TOOL_CALL,
                    timestamp=step_t0,
                    duration_seconds=round(time.time() - step_t0, 4),
                    input={"tool": tool_name, "arguments": tool_args},
                    output={"status": outcome["status"]},
                )
            )
            if outcome["audit"] is not None:
                tool_actions.append(_audit_to_dict(outcome["audit"]))
            if outcome["pending"] is not None:
                pending_approvals.append(outcome["pending"])
                if self.on_event is not None:
                    try:
                        self.on_event(
                            {
                                "event": "ai_action_pending",
                                "payload": outcome["pending"],
                            }
                        )
                    except Exception:
                        pass

        # 3. Generate Assistant Response
        prompt_parts = []
        if context_snippets:
            prompt_parts.append("Context:\n" + "\n".join(context_snippets))
        prompt_parts.append(clean_msg)
        gen = engine.generate([Message(role="user", content="\n\n".join(prompt_parts))])
        reply = str(gen.get("content") or "")
        if pending_approvals:
            reply = f"[L2 Approval Queued] {pending_approvals[0]['description']}. {reply}"

        t_end = time.time()
        usage = gen.get("usage") or {}
        total_tokens = int(usage.get("prompt_tokens", 0)) + int(usage.get("completion_tokens", 0))

        trace = Trace(
            trace_id=trace_id,
            query=clean_msg,
            agent="openjarvis_chief_of_staff",
            model=str(gen.get("model") or "default"),
            engine=engine.engine_id,
            steps=steps,
            result=reply,
            outcome="pending_approval" if pending_approvals else "success",
            started_at=t_start,
            ended_at=t_end,
            total_tokens=total_tokens,
            total_latency_seconds=round(t_end - t_start, 4),
            metadata={"conversation_id": conv_id, "autonomy_level": eff_autonomy},
        )
        self.trace_store.save(trace)

        return {
            "conversation_id": conv_id,
            "reply": reply,
            "citations": citations,
            "engine_used": engine.engine_id,
            "trace_id": trace_id,
            "tool_actions": tool_actions,
            "pending_approvals": pending_approvals,
        }

    def decide_approval(self, approval_id: str, decision: str) -> dict[str, Any]:
        if decision not in ("approve", "deny"):
            raise ValidationError("decision must be 'approve' or 'deny'")
        pending = self.approval_store.get_action(approval_id)
        if pending is None:
            raise NotFoundError(f"Approval request not found: {approval_id}")

        if decision == "deny":
            self.approval_store.update_status(approval_id, "denied")
            return {"approval_id": approval_id, "status": "denied", "execution_result": None}

        self.approval_store.update_status(approval_id, "approved")
        payload = pending.payload or {}
        tool_name = str(payload.get("tool_name") or "workspace_notes")
        arguments = dict(payload.get("arguments") or {})
        trace_id = str(payload.get("trace_id") or f"trc_{uuid4().hex[:10]}")

        outcome = self.registry.invoke(
            tool_name,
            arguments,
            autonomy_level="L2",
            trace_id=trace_id,
            bypass_l2_queue=True,
        )
        return {
            "approval_id": approval_id,
            "status": "executed",
            "execution_result": outcome["data"],
            "action_audit": _audit_to_dict(outcome["audit"]) if outcome["audit"] else None,
        }

    def inline_assist(
        self,
        page_id: str,
        *,
        action: str,
        selection_text: str,
        block_id: str | None = None,
        target_lang: str | None = None,
        instruction: str | None = None,
    ) -> dict[str, Any]:
        valid_actions = {
            "rewrite",
            "summarize",
            "translate",
            "polish",
            "expand",
            "mermaid",
            "code",
            "table",
        }
        if action not in valid_actions:
            raise ValidationError(f"Unsupported inline AI action: {action}")

        # Verify page exists
        self.vault_store.get_page(page_id)

        cfg = self._load_config()
        engine = self.router.resolve_engine(cfg)
        if engine is None:
            raise StorageError(
                "No AI engine ready for inline writing assistant",
                code="NO_ENGINE_READY",
                status_code=503,
            )

        trace_id = f"trc_{uuid4().hex[:12]}"
        t0 = time.time()
        prompt = f"Action: {action}\nTarget language: {target_lang or 'auto'}\nInstruction: {instruction or ''}\nText:\n{selection_text}"
        gen = engine.generate([Message(role="user", content=prompt)])
        result_text = str(gen.get("content") or "")

        block_type = "mermaid" if action == "mermaid" else ("code" if action == "code" else "paragraph")
        suggested_blocks = [
            {
                "id": f"blk_{uuid4().hex[:8]}",
                "type": block_type,
                "props": {"view_mode": "split"} if block_type == "mermaid" else {},
                "content": [{"type": "text", "text": result_text, "marks": []}],
                "children": [],
            }
        ]
        t1 = time.time()
        self.trace_store.save(
            Trace(
                trace_id=trace_id,
                query=prompt[:300],
                agent="inline_editor_ai",
                model=str(gen.get("model") or "default"),
                engine=engine.engine_id,
                result=result_text,
                outcome="success",
                started_at=t0,
                ended_at=t1,
                total_latency_seconds=round(t1 - t0, 4),
                metadata={"page_id": page_id, "action": action, "block_id": block_id},
            )
        )
        return {
            "result_text": result_text,
            "suggested_blocks": suggested_blocks,
            "engine_used": engine.engine_id,
            "snapshot_id": None,
            "trace_id": trace_id,
        }

    def list_traces(self, limit: int = 50) -> dict[str, Any]:
        safe_limit = max(1, min(int(limit), 200))
        raw_traces = self.trace_store.list_traces(limit=safe_limit)
        traces_out = []
        for t in raw_traces:
            traces_out.append(
                t if isinstance(t, dict) else asdict(t)
            )
        audits = [_audit_to_dict(a) for a in self.safety.list_audit_logs(limit=safe_limit)]
        return {"traces": traces_out, "audit_logs": audits}

    def get_trace(self, trace_id: str) -> dict[str, Any]:
        t = self.trace_store.get(trace_id)
        if t is None:
            audits = self.safety.list_audit_logs(trace_id=trace_id, limit=100)
            if not audits:
                raise NotFoundError(f"Trace not found: {trace_id}")
            trace_dict: dict[str, Any] = {"trace_id": trace_id}
        else:
            trace_dict = t if isinstance(t, dict) else asdict(t)
        audits = [_audit_to_dict(a) for a in self.safety.list_audit_logs(trace_id=trace_id, limit=100)]
        return {"trace": trace_dict, "audit_logs": audits}
