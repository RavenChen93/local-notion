"""Thread-safe WebSocket broadcast hubs for /ws/events and /ws/audio."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any

from fastapi import WebSocket


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class WebSocketHub:
    """Manages connected WebSocket clients and thread-safe JSON broadcasts."""

    def __init__(self) -> None:
        self._clients: set[WebSocket] = set()
        self.loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self.loop = loop

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self._clients.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self._clients.discard(ws)

    async def broadcast_async(self, frame: dict[str, Any]) -> None:
        payload = dict(frame)
        payload.setdefault("timestamp", _now_iso())
        stale: list[WebSocket] = []
        for ws in list(self._clients):
            try:
                await ws.send_json(payload)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self._clients.discard(ws)

    def emit(self, frame: dict[str, Any]) -> None:
        """Callable from any sync or async thread (watchdog, recorder, safety)."""
        target_loop = self.loop
        if target_loop is None:
            try:
                target_loop = asyncio.get_running_loop()
                self.loop = target_loop
            except RuntimeError:
                return
        if not target_loop.is_running():
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            running = None
        if running is target_loop:
            target_loop.create_task(self.broadcast_async(frame))
        else:
            asyncio.run_coroutine_threadsafe(self.broadcast_async(frame), target_loop)
