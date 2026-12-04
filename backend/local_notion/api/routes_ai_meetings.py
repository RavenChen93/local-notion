"""REST API routers for Meetings, Glossaries, OpenJarvis AI, Traces/Undo, Graphify & Settings."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, Query, Request, Response, UploadFile

from ..config import AIRoutingConfig, AudioConfig, UIConfig, VaultConfig, ensure_vault_structure
from ..meetings.audio import list_audio_devices
from ..storage.fts_index import ValidationError
from ..storage.watcher import atomic_write_text

router = APIRouter(prefix="/api", tags=["ai-meetings-graph"])
_RE_RANGE = re.compile(r"bytes=(\d*)-(\d*)")


def _svc(request: Request) -> Any:
    return request.app.state.services


# ------------------------------------------------------------------
# 10.8 Meetings & HTTP Range Audio Streaming
# ------------------------------------------------------------------


@router.get("/meetings")
def list_meetings(request: Request) -> dict[str, Any]:
    return {"items": _svc(request).meeting_service.list_meetings()}


@router.post("/meetings", status_code=201)
def create_meeting(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    return _svc(request).meeting_service.create_meeting(
        str(body.get("title") or "Untitled Meeting"),
        date=body.get("date"),
        glossary_id=body.get("glossary_id"),
        target_db_id=body.get("target_db_id"),
        source_mode=str(body.get("source_mode") or "wasapi_loopback"),
    )


@router.get("/meetings/{meeting_id}")
def get_meeting(request: Request, meeting_id: str) -> dict[str, Any]:
    return _svc(request).meeting_service.get_meeting(meeting_id)


@router.post("/meetings/{meeting_id}/record/start")
def start_meeting_recording(
    request: Request,
    meeting_id: str,
    body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload = body or {}
    return _svc(request).meeting_service.start_recording(
        meeting_id,
        mode=str(payload.get("mode") or "wasapi_loopback"),
        input_device=payload.get("input_device"),
        loopback_device=payload.get("loopback_device"),
    )


@router.post("/meetings/{meeting_id}/record/stop")
def stop_meeting_recording(request: Request, meeting_id: str) -> dict[str, Any]:
    return _svc(request).meeting_service.stop_recording(meeting_id)


@router.post("/meetings/{meeting_id}/upload")
async def upload_meeting_audio(
    request: Request,
    meeting_id: str,
    file: UploadFile = File(...),
) -> dict[str, Any]:
    raw = await file.read()
    return _svc(request).meeting_service.upload_audio(
        meeting_id,
        file.filename or "audio.wav",
        raw,
    )


@router.post("/meetings/{meeting_id}/transcribe")
def transcribe_meeting(
    request: Request,
    meeting_id: str,
    body: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload = body or {}
    return _svc(request).meeting_service.transcribe_meeting(
        meeting_id,
        glossary_id=payload.get("glossary_id"),
        engine=str(payload.get("engine") or "auto"),
        model_size=str(payload.get("model_size") or "base"),
    )


@router.post("/meetings/{meeting_id}/speakers/rename")
def rename_meeting_speaker(
    request: Request, meeting_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    return _svc(request).meeting_service.rename_speaker(
        meeting_id,
        from_name=str(body.get("from_name") or ""),
        to_name=str(body.get("to_name") or ""),
    )


@router.post("/meetings/{meeting_id}/summarize")
def summarize_meeting(request: Request, meeting_id: str) -> dict[str, Any]:
    return _svc(request).meeting_service.summarize_meeting(meeting_id)


@router.post("/meetings/{meeting_id}/action-items/push")
def push_meeting_action_items(
    request: Request, meeting_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    return _svc(request).meeting_service.push_action_items(
        meeting_id,
        database_id=str(body.get("database_id") or ""),
        item_ids=body.get("item_ids"),
    )


@router.get("/meetings/{meeting_id}/audio")
def stream_meeting_audio(request: Request, meeting_id: str) -> Response:
    audio_path: Path = _svc(request).meeting_service.get_audio_path(meeting_id)
    total_size = audio_path.stat().st_size
    range_header = request.headers.get("range") or request.headers.get("Range")

    if range_header:
        m = _RE_RANGE.match(range_header.strip())
        if m:
            start_s, end_s = m.group(1), m.group(2)
            start = int(start_s) if start_s else 0
            end = int(end_s) if end_s else total_size - 1
            start = max(0, min(start, total_size - 1))
            end = max(start, min(end, total_size - 1))
            length = end - start + 1
            with audio_path.open("rb") as fh:
                fh.seek(start)
                chunk = fh.read(length)
            return Response(
                content=chunk,
                status_code=206,
                media_type="audio/wav",
                headers={
                    "Content-Range": f"bytes {start}-{end}/{total_size}",
                    "Accept-Ranges": "bytes",
                    "Content-Length": str(len(chunk)),
                },
            )

    return Response(
        content=audio_path.read_bytes(),
        status_code=200,
        media_type="audio/wav",
        headers={
            "Accept-Ranges": "bytes",
            "Content-Length": str(total_size),
        },
    )


# ------------------------------------------------------------------
# 10.9 Glossaries
# ------------------------------------------------------------------


@router.get("/glossaries")
def list_glossaries(request: Request) -> dict[str, Any]:
    return _svc(request).meeting_service.list_glossaries()


@router.post("/glossaries", status_code=201)
def create_glossary(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    return _svc(request).meeting_service.create_glossary(
        str(body.get("name") or ""),
        members=body.get("members"),
        terms=body.get("terms"),
    )


@router.put("/glossaries/{glossary_id}")
def update_glossary(
    request: Request, glossary_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    return _svc(request).meeting_service.update_glossary(glossary_id, body)


@router.delete("/glossaries/{glossary_id}")
def delete_glossary(request: Request, glossary_id: str) -> dict[str, Any]:
    return _svc(request).meeting_service.delete_glossary(glossary_id)


@router.post("/glossaries/{glossary_id}/activate")
def activate_glossary(request: Request, glossary_id: str) -> dict[str, Any]:
    return _svc(request).meeting_service.activate_glossary(glossary_id)


# ------------------------------------------------------------------
# 10.10 AI Assistant & 10.11 Traces / Undo
# ------------------------------------------------------------------


@router.get("/ai/status")
def get_ai_status(request: Request) -> dict[str, Any]:
    return _svc(request).ai_assistant.get_status()


@router.post("/ai/chat")
def ai_chat(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    return _svc(request).ai_assistant.chat(
        str(body.get("message") or ""),
        conversation_id=body.get("conversation_id"),
        mentions=body.get("mentions"),
        use_graphrag=bool(body.get("use_graphrag", True)),
        autonomy_level=body.get("autonomy_level"),
    )


@router.post("/ai/approvals/{approval_id}/decision")
def decide_ai_approval(
    request: Request, approval_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    return _svc(request).ai_assistant.decide_approval(
        approval_id,
        str(body.get("decision") or ""),
    )


@router.get("/traces")
def list_traces(request: Request, limit: int = Query(default=50)) -> dict[str, Any]:
    return _svc(request).ai_assistant.list_traces(limit=limit)


@router.get("/traces/{trace_id}")
def get_trace(request: Request, trace_id: str) -> dict[str, Any]:
    return _svc(request).ai_assistant.get_trace(trace_id)


@router.post("/traces/{action_id}/undo")
def undo_trace_action(request: Request, action_id: str) -> dict[str, Any]:
    return _svc(request).safety.undo_action(action_id)


# ------------------------------------------------------------------
# 10.12 Knowledge Graph (Graphify)
# ------------------------------------------------------------------


@router.get("/graph")
def get_graph(
    request: Request,
    community_id: int | None = Query(default=None),
) -> dict[str, Any]:
    return _svc(request).graph_service.get_graph(community_id=community_id)


@router.post("/graph/rebuild")
def rebuild_graph(request: Request) -> dict[str, Any]:
    s = _svc(request)
    res = s.graph_service.rebuild()
    s.events_hub.emit({"event": "graph_rebuilt", "payload": res})
    return res


@router.get("/graph/query")
def query_graph(
    request: Request,
    q: str = Query(default=""),
    top_k: int = Query(default=10),
) -> dict[str, Any]:
    return _svc(request).graph_service.query(q, top_k=top_k)


@router.get("/graph/path")
def shortest_graph_path(
    request: Request,
    source: str = Query(...),
    target: str = Query(...),
) -> dict[str, Any]:
    return _svc(request).graph_service.shortest_path(source, target)


# ------------------------------------------------------------------
# 10.13 Settings & Encrypted BYOK Keys
# ------------------------------------------------------------------


@router.get("/settings")
def get_settings(request: Request) -> dict[str, Any]:
    s = _svc(request)
    cfg_path = s.vault_path / ".local-notion" / "config.json"
    if cfg_path.is_file():
        cfg = VaultConfig.model_validate(json.loads(cfg_path.read_text(encoding="utf-8")))
    else:
        cfg = ensure_vault_structure(s.vault_path)
    return {
        "config": cfg.model_dump(mode="json"),
        "keys_status": s.ai_assistant.secrets.keys_status(),
    }


@router.put("/settings")
def update_settings(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    s = _svc(request)
    cfg_path = s.vault_path / ".local-notion" / "config.json"
    cfg = (
        VaultConfig.model_validate(json.loads(cfg_path.read_text(encoding="utf-8")))
        if cfg_path.is_file()
        else ensure_vault_structure(s.vault_path)
    )

    if "workspace_name" in body and body["workspace_name"]:
        cfg.workspace_name = str(body["workspace_name"]).strip()
    if "autonomy_level" in body and body["autonomy_level"] is not None:
        lvl = str(body["autonomy_level"])
        if lvl not in ("L1", "L2", "L3"):
            raise ValidationError(f"Invalid autonomy_level: {lvl}")
        cfg.autonomy_level = lvl  # type: ignore[assignment]
    if "ai_routing" in body and isinstance(body["ai_routing"], dict):
        merged = {**cfg.ai_routing.model_dump(), **body["ai_routing"]}
        cfg.ai_routing = AIRoutingConfig.model_validate(merged)
    if "audio" in body and isinstance(body["audio"], dict):
        merged = {**cfg.audio.model_dump(), **body["audio"]}
        cfg.audio = AudioConfig.model_validate(merged)
    if "ui" in body and isinstance(body["ui"], dict):
        merged = {**cfg.ui.model_dump(), **body["ui"]}
        cfg.ui = UIConfig.model_validate(merged)

    atomic_write_text(
        cfg_path,
        json.dumps(cfg.model_dump(mode="json"), indent=2, ensure_ascii=False),
        tokens=s.tokens,
    )
    return {"config": cfg.model_dump(mode="json")}


@router.put("/settings/keys")
def set_byok_key(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    s = _svc(request)
    provider = str(body.get("provider") or "").lower()
    api_key = str(body.get("api_key") or "").strip()
    if provider not in ("gemini", "openai", "anthropic"):
        raise ValidationError(f"Unsupported provider: {provider}")
    if not api_key:
        raise ValidationError("api_key cannot be empty")
    s.ai_assistant.secrets.set_provider_key(provider, api_key)
    return {"provider": provider, "configured": True}


@router.delete("/settings/keys/{provider}")
def delete_byok_key(request: Request, provider: str) -> dict[str, Any]:
    s = _svc(request)
    prov = provider.lower()
    if prov not in ("gemini", "openai", "anthropic"):
        raise ValidationError(f"Unsupported provider: {provider}")
    s.ai_assistant.secrets.delete_provider_key(prov)
    return {"provider": prov, "configured": False}


@router.post("/settings/keys/{provider}/test")
def test_byok_key(request: Request, provider: str) -> dict[str, Any]:
    s = _svc(request)
    prov = provider.lower()
    if prov not in ("gemini", "openai", "anthropic"):
        raise ValidationError(f"Unsupported provider: {provider}")
    return s.ai_assistant.router.test_provider_key(prov)


@router.get("/settings/audio-devices")
def get_audio_devices() -> dict[str, Any]:
    return list_audio_devices()
