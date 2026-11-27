"""WebSocket broadcast hub for real-time voice streaming and supervisor command center updates."""

from __future__ import annotations

import asyncio
from typing import Any
from fastapi import WebSocket


class WebSocketHub:
    def __init__(self) -> None:
        self.supervisor_sockets: set[WebSocket] = set()
        self.voice_sockets: dict[str, set[WebSocket]] = {}

    async def connect_supervisor(self, ws: WebSocket) -> None:
        await ws.accept()
        self.supervisor_sockets.add(ws)

    def disconnect_supervisor(self, ws: WebSocket) -> None:
        self.supervisor_sockets.discard(ws)

    async def connect_voice(self, journey_id: str, ws: WebSocket) -> None:
        await ws.accept()
        self.voice_sockets.setdefault(journey_id, set()).add(ws)

    def disconnect_voice(self, journey_id: str, ws: WebSocket) -> None:
        if journey_id in self.voice_sockets:
            self.voice_sockets[journey_id].discard(ws)

    async def broadcast_supervisor(self, event_type: str, payload: dict[str, Any]) -> None:
        if not self.supervisor_sockets:
            return
        msg = {"type": event_type, "payload": payload}
        dead: list[WebSocket] = []
        for ws in list(self.supervisor_sockets):
            try:
                await ws.send_json(msg)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.supervisor_sockets.discard(ws)

    async def send_voice(self, journey_id: str, event_type: str, payload: dict[str, Any]) -> None:
        sockets = self.voice_sockets.get(journey_id, set())
        if not sockets:
            return
        msg = {"type": event_type, "payload": payload}
        dead: list[WebSocket] = []
        for ws in list(sockets):
            try:
                await ws.send_json(msg)
            except Exception:
                dead.append(ws)
        for ws in dead:
            sockets.discard(ws)


ws_hub = WebSocketHub()
