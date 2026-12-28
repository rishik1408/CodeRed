"""WebSocket broadcast hub for real-time voice streaming, WebRTC signaling, and supervisor updates."""

from __future__ import annotations

from typing import Any
from fastapi import WebSocket


class WebSocketHub:
    def __init__(self) -> None:
        self.supervisor_sockets: set[WebSocket] = set()
        self.voice_sockets: dict[str, set[WebSocket]] = {}
        self.live_sockets: dict[str, set[WebSocket]] = {}
        self.rtc_peers: dict[str, dict[str, set[WebSocket]]] = {}
        self.rtc_sessions: dict[str, dict[str, Any]] = {}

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

    def register_live(self, journey_id: str, ws: WebSocket) -> None:
        self.live_sockets.setdefault(journey_id, set()).add(ws)

    def unregister_live(self, journey_id: str, ws: WebSocket) -> None:
        if journey_id in self.live_sockets:
            self.live_sockets[journey_id].discard(ws)
            if not self.live_sockets[journey_id]:
                self.live_sockets.pop(journey_id, None)

    async def connect_rtc(self, journey_id: str, role: str, ws: WebSocket) -> None:
        await ws.accept()
        norm_role = "staff" if role == "staff" else "patient"
        peers = self.rtc_peers.setdefault(journey_id, {"patient": set(), "staff": set()})
        peers[norm_role].add(ws)
        other_role = "patient" if norm_role == "staff" else "staff"
        await self.send_rtc_to_role(journey_id, other_role, {"type": "peer_joined", "role": norm_role, "journey_id": journey_id})
        # Symmetrically inform the joining peer if the other role is already waiting in the room
        if peers.get(other_role):
            try:
                await ws.send_json({"type": "peer_joined", "role": other_role, "journey_id": journey_id})
            except Exception:
                pass

    async def disconnect_rtc(self, journey_id: str, role: str, ws: WebSocket) -> None:
        norm_role = "staff" if role == "staff" else "patient"
        peers = self.rtc_peers.get(journey_id)
        if peers and norm_role in peers:
            peers[norm_role].discard(ws)
            other_role = "patient" if norm_role == "staff" else "staff"
            await self.send_rtc_to_role(journey_id, other_role, {"type": "peer_left", "role": norm_role, "journey_id": journey_id})
            if not peers["patient"] and not peers["staff"]:
                self.rtc_peers.pop(journey_id, None)
                self.rtc_sessions.pop(journey_id, None)

    async def send_rtc_to_role(self, journey_id: str, target_role: str, msg: dict[str, Any]) -> None:
        peers = self.rtc_peers.get(journey_id)
        if not peers:
            return
        sockets = peers.get(target_role, set())
        dead: list[WebSocket] = []
        for ws in list(sockets):
            try:
                await ws.send_json(msg)
            except Exception:
                dead.append(ws)
        for ws in dead:
            sockets.discard(ws)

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
        msg = {"type": event_type, "payload": payload}
        for pool in (self.voice_sockets, self.live_sockets):
            sockets = pool.get(journey_id, set())
            if not sockets:
                continue
            dead: list[WebSocket] = []
            for ws in list(sockets):
                try:
                    await ws.send_json(msg)
                except Exception:
                    dead.append(ws)
            for ws in dead:
                sockets.discard(ws)


ws_hub = WebSocketHub()
