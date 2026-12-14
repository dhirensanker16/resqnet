"""Real-time WebSocket connection registry and message dispatcher for RESQNET."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from typing import Any, Optional

from fastapi import WebSocket

logger = logging.getLogger("resqnet.ws")


@dataclass
class ActiveConnection:
    """Represents one authenticated WebSocket session bound to a device."""

    device_id: str
    session_id: str
    websocket: WebSocket


class WebSocketManager:
    """Thread/async-safe registry mapping device_id to live WebSocket sessions."""

    def __init__(self) -> None:
        self._connections: dict[str, ActiveConnection] = {}
        self._lock = asyncio.Lock()

    async def connect(self, device_id: str, session_id: str, websocket: WebSocket) -> Optional[WebSocket]:
        """Register a newly accepted WebSocket for device_id, returning any superseded socket."""
        await websocket.accept()
        previous_ws: Optional[WebSocket] = None
        async with self._lock:
            existing = self._connections.get(device_id)
            if existing and existing.session_id != session_id:
                previous_ws = existing.websocket
            self._connections[device_id] = ActiveConnection(
                device_id=device_id,
                session_id=session_id,
                websocket=websocket,
            )
        if previous_ws is not None:
            try:
                await previous_ws.close(code=4000, reason="Superseded by newer session")
            except Exception:
                pass
        return previous_ws

    async def disconnect(self, device_id: str, session_id: str) -> bool:
        """Remove a WebSocket registration only if session_id matches the active entry."""
        async with self._lock:
            existing = self._connections.get(device_id)
            if existing and existing.session_id == session_id:
                del self._connections[device_id]
                return True
            return False

    async def is_connected(self, device_id: str) -> bool:
        """Return True if device_id currently holds an active WebSocket connection."""
        async with self._lock:
            return device_id in self._connections

    async def connected_device_ids(self) -> list[str]:
        """Return a snapshot list of currently connected device IDs."""
        async with self._lock:
            return list(self._connections.keys())

    async def send_to_device(self, device_id: str, payload: dict[str, Any]) -> bool:
        """Send a JSON payload to a specific device's active WebSocket."""
        async with self._lock:
            conn = self._connections.get(device_id)
        if not conn:
            return False
        try:
            await conn.websocket.send_json(payload)
            return True
        except Exception as exc:
            logger.warning("Failed sending WS frame to %s: %s", device_id, exc)
            return False

    async def broadcast_event(self, payload: dict[str, Any], exclude_device_id: Optional[str] = None) -> int:
        """Broadcast a JSON event to all connected devices, optionally excluding one."""
        async with self._lock:
            targets = [
                conn
                for dev_id, conn in self._connections.items()
                if exclude_device_id is None or dev_id != exclude_device_id
            ]
        sent_count = 0
        for conn in targets:
            try:
                await conn.websocket.send_json(payload)
                sent_count += 1
            except Exception as exc:
                logger.warning("Broadcast send failed for %s: %s", conn.device_id, exc)
        return sent_count


ws_manager = WebSocketManager()
