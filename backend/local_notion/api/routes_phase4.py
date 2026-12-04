"""Phase 4 API routes: Custom AI Agents (L55), Cron/Folder-Watch Triggers (L56), Telemetry (L57), Quick Capture (L65)."""

from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Request
from fastapi.responses import PlainTextResponse

from ..meetings.transcription import detect_local_whisper_status
from ..storage.fts_index import NotFoundError, ValidationError
from ..storage.markdown import now_iso
from ..storage.watcher import atomic_write_text

router = APIRouter(tags=["phase4"])

ALL_TOOL_GROUPS: list[dict[str, str]] = [
    {"id": "workspace_read", "label": "工作區讀取與搜尋"},
    {"id": "pages_write", "label": "筆記建立與編輯"},
    {"id": "databases_write", "label": "資料庫讀寫操作"},
    {"id": "meetings_tools", "label": "會議轉錄與待辦萃取"},
    {"id": "graph_tools", "label": "Graphify 知識圖譜檢索"},
    {"id": "mounted_folders", "label": "掛載本機資料夾存取"},
    {"id": "safety_tools", "label": "快照備份與一鍵還原"},
]

# Approximate TWD cost per 1K tokens (local Ollama / Mock = 0 TWD)
_TWD_PER_1K_TOKENS: dict[str, float] = {
    "ollama": 0.0,
    "mock": 0.0,
    "local_whisper": 0.0,
    "gemini": 0.012,
    "openai": 0.055,
    "anthropic": 0.095,
    "byok": 0.035,
}


def _svc(request: Request) -> Any:
    return request.app.state.services


def _agents_file(vault_path: Path) -> Path:
    return vault_path / ".local-notion" / "agents.json"


def _runs_file(vault_path: Path) -> Path:
    return vault_path / ".local-notion" / "agent_runs.json"


def _default_agents() -> list[dict[str, Any]]:
    stamp = now_iso()
    return [
        {
            "id": "agt_weekly_digest",
            "name": "每週專案進度彙整助手",
            "icon": "chart",
            "description": "每週一早上自動檢視待辦資料庫與近期會議，產出風險與重點摘要。",
            "system_prompt": "你是專案追蹤助理，請整理目前未完成的高優先任務與近期會議決議，用繁體中文條列 3 項本週最關鍵行動。",
            "autonomy_level": "L1",
            "tool_groups": ["workspace_read", "graph_tools", "meetings_tools"],
            "mounted_folder_ids": [],
            "trigger": {
                "type": "cron",
                "cron_expr": "0 9 * * 1",
                "watch_path": "",
                "enabled": False,
            },
            "last_run_at": None,
            "created_at": stamp,
            "updated_at": stamp,
        },
        {
            "id": "agt_folder_watcher",
            "name": "資料夾新檔自動摘要器",
            "icon": "folder",
            "description": "監控指定資料夾的新增或修改文件，自動萃取重點並寫入工作區筆記。",
            "system_prompt": "你是知識整理助理，請針對監控資料夾中最新變動的文件內容，產出精簡摘要與後續待辦建議。",
            "autonomy_level": "L2",
            "tool_groups": ["workspace_read", "mounted_folders", "pages_write"],
            "mounted_folder_ids": [],
            "trigger": {
                "type": "folder_watch",
                "cron_expr": "",
                "watch_path": "pages",
                "enabled": False,
            },
            "last_run_at": None,
            "created_at": stamp,
            "updated_at": stamp,
        },
    ]


def load_agents(vault_path: Path, tokens: Any) -> list[dict[str, Any]]:
    fp = _agents_file(vault_path)
    if not fp.is_file():
        defaults = _default_agents()
        atomic_write_text(fp, json.dumps(defaults, indent=2, ensure_ascii=False), tokens=tokens)
        return defaults
    try:
        data = json.loads(fp.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except ValueError:
        return []


def save_agents(vault_path: Path, agents: list[dict[str, Any]], tokens: Any) -> None:
    atomic_write_text(
        _agents_file(vault_path),
        json.dumps(agents, indent=2, ensure_ascii=False),
        tokens=tokens,
    )


def load_agent_runs(vault_path: Path) -> list[dict[str, Any]]:
    fp = _runs_file(vault_path)
    if not fp.is_file():
        return []
    try:
        data = json.loads(fp.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except ValueError:
        return []


def append_agent_run(vault_path: Path, run_entry: dict[str, Any], tokens: Any) -> None:
    runs = load_agent_runs(vault_path)
    runs = [run_entry, *runs][:100]
    atomic_write_text(
        _runs_file(vault_path),
        json.dumps(runs, indent=2, ensure_ascii=False),
        tokens=tokens,
    )


def _cron_matches_now(cron_expr: str, dt: datetime) -> bool:
    """Minimal 5-field cron matcher (min hour dom month dow)."""
    parts = (cron_expr or "").strip().split()
    if len(parts) != 5:
        return False

    def _match(field: str, val: int) -> bool:
        if field == "*":
            return True
        if field.startswith("*/"):
            try:
                step = int(field[2:])
                return step > 0 and (val % step == 0)
            except ValueError:
                return False
        for seg in field.split(","):
            seg = seg.strip()
            if "-" in seg:
                a, b = seg.split("-", 1)
                if a.isdigit() and b.isdigit() and int(a) <= val <= int(b):
                    return True
            elif seg.isdigit() and int(seg) == val:
                return True
        return False

    # Python weekday: Mon=0..Sun=6 -> cron dow: Sun=0, Mon=1..Sat=6
    cron_dow = (dt.weekday() + 1) % 7
    return (
        _match(parts[0], dt.minute)
        and _match(parts[1], dt.hour)
        and _match(parts[2], dt.day)
        and _match(parts[3], dt.month)
        and (_match(parts[4], cron_dow) or (cron_dow == 0 and _match(parts[4], 7)))
    )


def _estimate_tokens(text: str) -> int:
    return max(24, int(len(text or "") * 0.75))


def _estimate_cost_twd(engine: str, tokens: int) -> float:
    low = (engine or "mock").lower()
    rate = 0.0
    for key, val in _TWD_PER_1K_TOKENS.items():
        if key in low:
            rate = val
            break
    return round((tokens / 1000.0) * rate, 4)


def execute_custom_agent(
    svc: Any,
    agent: dict[str, Any],
    *,
    input_prompt: str = "",
    trigger_source: str = "manual",
) -> dict[str, Any]:
    t0 = time.perf_counter()
    prompt_parts = [
        f"[自訂代理人：{agent.get('name', 'Agent')}]",
        f"系統指令：{agent.get('system_prompt', '')}",
        f"授權工具群組：{', '.join(agent.get('tool_groups') or [])}",
    ]
    if agent.get("mounted_folder_ids"):
        prompt_parts.append(f"授權掛載資料夾：{', '.join(agent['mounted_folder_ids'])}")
    if input_prompt.strip():
        prompt_parts.append(f"本次任務：{input_prompt.strip()}")
    else:
        prompt_parts.append("請依照你的系統指令檢視工作區現況並回報結果。")
    full_prompt = "\n".join(prompt_parts)

    status = "ok"
    engine_name = "mock" if getattr(svc.ai_assistant, "mock_ai", True) else "ollama"
    output_text = ""
    trace_id = None
    try:
        res = svc.ai_assistant.chat(
            message=full_prompt,
            autonomy_level=agent.get("autonomy_level") or "L1",
            use_graphrag=True,
        )
        output_text = str(res.get("reply") or res.get("answer") or "").strip()
        engine_name = str(res.get("engine") or engine_name)
        trace_id = res.get("trace_id")
    except Exception as exc:
        status = "error"
        output_text = f"執行失敗：{exc}"

    latency_ms = round((time.perf_counter() - t0) * 1000, 1)
    est_tokens = _estimate_tokens(full_prompt + output_text)
    est_cost = _estimate_cost_twd(engine_name, est_tokens)

    run_record: dict[str, Any] = {
        "id": f"run_{uuid4().hex[:10]}",
        "agent_id": agent["id"],
        "agent_name": agent.get("name") or agent["id"],
        "trigger_source": trigger_source,
        "autonomy_level": agent.get("autonomy_level") or "L1",
        "engine": engine_name,
        "status": status,
        "latency_ms": latency_ms,
        "tokens": est_tokens,
        "cost_twd": est_cost,
        "trace_id": trace_id,
        "output": output_text,
        "timestamp": now_iso(),
    }
    append_agent_run(svc.vault_path, run_record, svc.tokens)

    # Update agent last_run_at
    agents = load_agents(svc.vault_path, svc.tokens)
    for a in agents:
        if a.get("id") == agent["id"]:
            a["last_run_at"] = run_record["timestamp"]
            break
    save_agents(svc.vault_path, agents, svc.tokens)
    return run_record


# ---------------------------------------------------------------------------
# 1. Custom AI Agents CRUD & Runner (L55)
# ---------------------------------------------------------------------------


@router.get("/api/agents")
def list_custom_agents(request: Request) -> dict[str, Any]:
    svc = _svc(request)
    return {
        "items": load_agents(svc.vault_path, svc.tokens),
        "runs": load_agent_runs(svc.vault_path)[:30],
        "tool_groups": ALL_TOOL_GROUPS,
    }


@router.post("/api/agents", status_code=201)
def save_custom_agent(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    svc = _svc(request)
    name = str(body.get("name") or "").strip()
    if not name:
        raise ValidationError("Agent name cannot be empty")
    autonomy = str(body.get("autonomy_level") or "L1").upper()
    if autonomy not in ("L1", "L2", "L3"):
        raise ValidationError(f"Invalid autonomy_level: {autonomy}")

    agents = load_agents(svc.vault_path, svc.tokens)
    agent_id = str(body.get("id") or f"agt_{uuid4().hex[:8]}")
    stamp = now_iso()
    trig = dict(body.get("trigger") or {})
    entry: dict[str, Any] = {
        "id": agent_id,
        "name": name,
        "icon": str(body.get("icon") or "bot"),
        "description": str(body.get("description") or "").strip(),
        "system_prompt": str(body.get("system_prompt") or "").strip(),
        "autonomy_level": autonomy,
        "tool_groups": list(body.get("tool_groups") or ["workspace_read"]),
        "mounted_folder_ids": list(body.get("mounted_folder_ids") or []),
        "trigger": {
            "type": str(trig.get("type") or "manual"),
            "cron_expr": str(trig.get("cron_expr") or "").strip(),
            "watch_path": str(trig.get("watch_path") or "").strip(),
            "enabled": bool(trig.get("enabled", False)),
        },
        "last_run_at": body.get("last_run_at"),
        "created_at": body.get("created_at") or stamp,
        "updated_at": stamp,
    }
    replaced = False
    for idx, existing in enumerate(agents):
        if existing.get("id") == agent_id:
            entry["created_at"] = existing.get("created_at") or stamp
            entry["last_run_at"] = existing.get("last_run_at")
            agents[idx] = entry
            replaced = True
            break
    if not replaced:
        agents.append(entry)
    save_agents(svc.vault_path, agents, svc.tokens)
    return entry


@router.delete("/api/agents/{agent_id}")
def delete_custom_agent(agent_id: str, request: Request) -> dict[str, Any]:
    svc = _svc(request)
    agents = load_agents(svc.vault_path, svc.tokens)
    remaining = [a for a in agents if a.get("id") != agent_id]
    if len(remaining) == len(agents):
        raise NotFoundError(f"Agent not found: {agent_id}")
    save_agents(svc.vault_path, remaining, svc.tokens)
    return {"deleted": True, "id": agent_id}


@router.post("/api/agents/{agent_id}/run")
def run_custom_agent(agent_id: str, request: Request, body: dict[str, Any] | None = None) -> dict[str, Any]:
    svc = _svc(request)
    agents = load_agents(svc.vault_path, svc.tokens)
    agent = next((a for a in agents if a.get("id") == agent_id), None)
    if agent is None:
        raise NotFoundError(f"Agent not found: {agent_id}")
    payload = body or {}
    return execute_custom_agent(
        svc,
        agent,
        input_prompt=str(payload.get("input_prompt") or ""),
        trigger_source=str(payload.get("trigger_source") or "manual"),
    )


# ---------------------------------------------------------------------------
# 2. Scheduled Cron & Folder-Watch Trigger Tick (L56)
# ---------------------------------------------------------------------------


def run_trigger_tick(svc: Any, *, force: bool = False) -> list[dict[str, Any]]:
    now_dt = datetime.now(timezone.utc)
    agents = load_agents(svc.vault_path, svc.tokens)
    triggered: list[dict[str, Any]] = []
    for agent in agents:
        trig = agent.get("trigger") or {}
        if not trig.get("enabled") and not force:
            continue
        t_type = trig.get("type")
        if t_type == "cron":
            expr = str(trig.get("cron_expr") or "")
            if force or _cron_matches_now(expr, now_dt):
                triggered.append(
                    execute_custom_agent(
                        svc,
                        agent,
                        input_prompt=f"排程觸發 ({expr})",
                        trigger_source="cron",
                    )
                )
        elif t_type == "folder_watch":
            watch_rel = str(trig.get("watch_path") or "").strip()
            watch_dir = (svc.vault_path / watch_rel) if watch_rel else svc.vault_path
            if force or watch_dir.exists():
                triggered.append(
                    execute_custom_agent(
                        svc,
                        agent,
                        input_prompt=f"資料夾監控觸發 ({watch_rel or 'vault'})",
                        trigger_source="folder_watch",
                    )
                )
    return triggered


@router.post("/api/agents/triggers/tick")
def trigger_agents_tick(request: Request, body: dict[str, Any] | None = None) -> dict[str, Any]:
    svc = _svc(request)
    force = bool((body or {}).get("force", False))
    ran = run_trigger_tick(svc, force=force)
    return {"triggered_count": len(ran), "runs": ran}


# ---------------------------------------------------------------------------
# 3. Local AI Execution Trace Latency & Cost Monitor (L57)
# ---------------------------------------------------------------------------


@router.get("/api/ai/telemetry")
def get_ai_telemetry(request: Request) -> dict[str, Any]:
    svc = _svc(request)
    raw_traces = svc.ai_assistant.list_traces(limit=200).get("items") or []
    agent_runs = load_agent_runs(svc.vault_path)

    unified: list[dict[str, Any]] = []
    for t in raw_traces:
        engine = str(t.get("engine") or t.get("model") or "mock")
        dur = float(t.get("latency_ms") or t.get("duration_ms") or 42.0)
        tok = int(t.get("tokens") or _estimate_tokens(str(t.get("prompt") or "") + str(t.get("output") or "")))
        unified.append(
            {
                "id": str(t.get("id") or t.get("trace_id") or uuid4().hex[:8]),
                "source": "chat",
                "label": str(t.get("tool_name") or t.get("intent") or "AI Chat"),
                "engine": engine,
                "status": "error" if t.get("error") else "ok",
                "latency_ms": round(dur, 1),
                "tokens": tok,
                "cost_twd": _estimate_cost_twd(engine, tok),
                "timestamp": str(t.get("created_at") or t.get("timestamp") or now_iso()),
            }
        )

    for r in agent_runs:
        unified.append(
            {
                "id": str(r.get("id") or uuid4().hex[:8]),
                "source": f"agent:{r.get('trigger_source', 'manual')}",
                "label": str(r.get("agent_name") or "Custom Agent"),
                "engine": str(r.get("engine") or "mock"),
                "status": str(r.get("status") or "ok"),
                "latency_ms": float(r.get("latency_ms") or 0.0),
                "tokens": int(r.get("tokens") or 0),
                "cost_twd": float(r.get("cost_twd") or 0.0),
                "timestamp": str(r.get("timestamp") or now_iso()),
            }
        )

    unified.sort(key=lambda x: x["timestamp"], reverse=True)
    total = len(unified)
    latencies = sorted(u["latency_ms"] for u in unified)
    avg_lat = round(sum(latencies) / total, 1) if total else 0.0
    p95_lat = round(latencies[min(total - 1, int(total * 0.95))], 1) if total else 0.0
    ok_cnt = sum(1 for u in unified if u["status"] == "ok")
    local_cnt = sum(
        1 for u in unified if any(k in u["engine"].lower() for k in ("ollama", "mock", "local"))
    )
    total_tokens = sum(u["tokens"] for u in unified)
    total_cost = round(sum(u["cost_twd"] for u in unified), 4)

    by_engine_map: dict[str, dict[str, Any]] = {}
    for u in unified:
        eng = u["engine"]
        slot = by_engine_map.setdefault(
            eng, {"engine": eng, "calls": 0, "total_ms": 0.0, "tokens": 0, "cost_twd": 0.0}
        )
        slot["calls"] += 1
        slot["total_ms"] += u["latency_ms"]
        slot["tokens"] += u["tokens"]
        slot["cost_twd"] = round(slot["cost_twd"] + u["cost_twd"], 4)

    by_engine = [
        {
            "engine": v["engine"],
            "calls": v["calls"],
            "avg_latency_ms": round(v["total_ms"] / v["calls"], 1),
            "tokens": v["tokens"],
            "cost_twd": v["cost_twd"],
        }
        for v in by_engine_map.values()
    ]

    return {
        "summary": {
            "total_calls": total,
            "success_rate": round((ok_cnt / total) * 100, 1) if total else 100.0,
            "avg_latency_ms": avg_lat,
            "p95_latency_ms": p95_lat,
            "total_tokens": total_tokens,
            "total_cost_twd": total_cost,
            "local_ratio_pct": round((local_cnt / total) * 100, 1) if total else 100.0,
        },
        "by_engine": by_engine,
        "recent_runs": unified[:30],
    }


# ---------------------------------------------------------------------------
# 4. Global Desktop Quick-Capture API & Hotkey Helper Script (L65)
# ---------------------------------------------------------------------------


@router.post("/api/quick-capture", status_code=201)
def quick_capture(request: Request, body: dict[str, Any]) -> dict[str, Any]:
    svc = _svc(request)
    text = str(body.get("text") or "").strip()
    title = str(body.get("title") or "").strip()
    mode = str(body.get("mode") or "page").lower()
    tags = [str(t).strip() for t in (body.get("tags") or []) if str(t).strip()]

    if not text and not title:
        raise ValidationError("Capture text or title cannot be empty")

    if mode == "database":
        db_id = str(body.get("database_id") or "").strip()
        if not db_id:
            dbs = svc.db_store.list_databases()
            if not dbs:
                raise ValidationError("No database available for quick capture")
            db_id = dbs[0]["id"]
        db = svc.db_store.get_database(db_id)
        cols = db["schema"].get("columns") or []
        title_col = cols[0]["name"] if cols else "Title"
        row_title = title or text[:60]
        blocks = (
            [
                {
                    "id": f"cap_{uuid4().hex[:8]}",
                    "type": "paragraph",
                    "props": {},
                    "content": [{"type": "text", "text": text}],
                    "children": [],
                }
            ]
            if text and text != row_title
            else None
        )
        created = svc.db_store.create_row(db_id, cells={title_col: row_title}, blocks=blocks)
        return {"mode": "database", "database_id": db_id, "row_id": created["id"], "route": f"/db/{db_id}"}

    # Default mode: append to Quick Capture Inbox page
    pages = svc.vault_store.list_pages()
    inbox = next((p for p in pages if p.get("title") == "Quick Capture Inbox"), None)
    if inbox is None:
        inbox = svc.vault_store.create_page(
            title="Quick Capture Inbox",
            icon="⚡",
            tags=["inbox", "quick-capture"],
        )
    page_detail = svc.vault_store.get_page(inbox["id"])
    existing_blocks = list(page_detail.get("blocks") or [])
    stamp = now_iso()[:16].replace("T", " ")
    tag_suffix = f" [{' '.join('#' + t for t in tags)}]" if tags else ""
    line_text = f"[{stamp}] {title + ' — ' if title else ''}{text}{tag_suffix}"
    existing_blocks.append(
        {
            "id": f"cap_{uuid4().hex[:8]}",
            "type": "bulleted_list_item",
            "props": {},
            "content": [{"type": "text", "text": line_text}],
            "children": [],
        }
    )
    svc.vault_store.update_page(inbox["id"], {"blocks": existing_blocks})
    return {"mode": "page", "page_id": inbox["id"], "route": f"/page/{inbox['id']}", "captured": line_text}


@router.get("/api/quick-capture/hotkey-script")
def download_windows_hotkey_script() -> PlainTextResponse:
    """Downloadable Windows AutoHotkey v2 script for OS-wide Ctrl+Alt+Space Quick Capture."""
    script = """\
; Local Notion+ Global Desktop Quick Capture (AutoHotkey v2)
; Press Ctrl+Alt+Space from ANY Windows app to send a quick note to Local Notion+
#Requires AutoHotkey v2.0

^!Space:: {
    ib := InputBox("輸入要快速擷取到 Local Notion+ 的想法或待辦：", "Local Notion+ 快速擷取", "w420 h120")
    if (ib.Result != "OK" || Trim(ib.Value) = "")
        return
    txt := StrReplace(ib.Value, '"', '\\"')
    payload := '{"mode":"page","text":"' . txt . '"}'
    req := ComObject("WinHttp.WinHttpRequest.5.1")
    req.Open("POST", "http://127.0.0.1:8765/api/quick-capture", false)
    req.SetRequestHeader("Content-Type", "application/json")
    req.Send(payload)
    TrayTip("Local Notion+", "已寫入 Quick Capture Inbox！", 1)
}
"""
    return PlainTextResponse(
        content=script,
        headers={"Content-Disposition": 'attachment; filename="local-notion-quick-capture.ahk"'},
    )


# ---------------------------------------------------------------------------
# 5. Local Whisper Offline Status (L48)
# ---------------------------------------------------------------------------


@router.get("/api/meetings/whisper/status")
def get_whisper_status() -> dict[str, Any]:
    return detect_local_whisper_status()
