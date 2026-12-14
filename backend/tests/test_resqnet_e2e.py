"""Real end-to-end tests for RESQNET against live Uvicorn + WebSocket + SQLite persistence."""

from __future__ import annotations

import asyncio
import json
import os
import socket
import subprocess
import sys
import time
import uuid
from pathlib import Path

import httpx
import pytest
import websockets

RESQNET_ROOT = Path(__file__).resolve().parent.parent.parent
BACKEND_PYTHON = sys.executable


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_for_server(base_url: str, timeout_s: float = 15.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            resp = httpx.get(f"{base_url}/api/health", timeout=1.5)
            if resp.status_code == 200:
                return
        except Exception:
            pass
        time.sleep(0.2)
    raise RuntimeError(f"Server at {base_url} did not become ready within {timeout_s}s.")


def start_uvicorn(port: int, db_path: Path, secret_key: str) -> subprocess.Popen:
    env = os.environ.copy()
    env["RESQNET_DB_PATH"] = str(db_path)
    env["RESQNET_SECRET_KEY"] = secret_key
    env["RESQNET_MODE"] = "lan"
    env["RESQNET_PORT"] = str(port)
    proc = subprocess.Popen(
        [
            BACKEND_PYTHON,
            "-m",
            "uvicorn",
            "backend.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--log-level",
            "warning",
        ],
        cwd=str(RESQNET_ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    wait_for_server(f"http://127.0.0.1:{port}")
    return proc


def stop_uvicorn(proc: subprocess.Popen) -> None:
    proc.terminate()
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=5)


def register_device(base_url: str, username: str, password: str, device_name: str) -> dict:
    resp = httpx.post(
        f"{base_url}/api/auth/register",
        json={
            "username": username,
            "display_name": username.title(),
            "password": password,
            "device_name": device_name,
        },
        timeout=5.0,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def get_ws_ticket(base_url: str, token: str, device_id: str) -> str:
    resp = httpx.post(
        f"{base_url}/api/auth/ws-ticket",
        headers={"Authorization": f"Bearer {token}"},
        json={"device_id": device_id},
        timeout=5.0,
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["ticket"]


async def recv_until(ws, predicate, timeout_s: float = 5.0) -> dict:
    deadline = time.monotonic() + timeout_s
    while True:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("Timed out waiting for expected WebSocket frame.")
        raw = await asyncio.wait_for(ws.recv(), timeout=remaining)
        data = json.loads(raw)
        if predicate(data):
            return data


def test_all_six_scenarios_real_websockets(tmp_path: Path) -> None:
    asyncio.run(_run_e2e_scenarios(tmp_path))


async def _run_e2e_scenarios(tmp_path: Path) -> None:
    port = find_free_port()
    db_path = tmp_path / "test_resqnet.db"
    secret = "test-secret-key-at-least-thirty-two-bytes-long-123456"
    base_url = f"http://127.0.0.1:{port}"
    ws_base = f"ws://127.0.0.1:{port}"

    proc = start_uvicorn(port, db_path, secret)
    try:
        # Register Device A, Device B, Device C
        auth_a = register_device(base_url, "alpha_op", "StrongPass1!", "Unit-Alpha")
        auth_b = register_device(base_url, "bravo_op", "StrongPass2!", "Unit-Bravo")
        auth_c = register_device(base_url, "charlie_op", "StrongPass3!", "Unit-Charlie")

        dev_a = auth_a["device"]["device_id"]
        dev_b = auth_b["device"]["device_id"]
        dev_c = auth_c["device"]["device_id"]
        tok_a = auth_a["access_token"]
        tok_b = auth_b["access_token"]
        tok_c = auth_c["access_token"]

        # Security check: Device A cannot get WS ticket for Device B
        bad_ticket = httpx.post(
            f"{base_url}/api/auth/ws-ticket",
            headers={"Authorization": f"Bearer {tok_a}"},
            json={"device_id": dev_b},
            timeout=5.0,
        )
        assert bad_ticket.status_code == 403

        ticket_a = get_ws_ticket(base_url, tok_a, dev_a)
        ticket_b = get_ws_ticket(base_url, tok_b, dev_b)

        async with websockets.connect(f"{ws_base}/ws/{dev_a}?ticket={ticket_a}") as ws_a, websockets.connect(
            f"{ws_base}/ws/{dev_b}?ticket={ticket_b}"
        ) as ws_b:
            await recv_until(ws_a, lambda f: f.get("type") == "ws_ready")
            await recv_until(ws_b, lambda f: f.get("type") == "ws_ready")

            # TEST 1: Device A sends real message to Device B, B receives and sends delivery_ack
            msg1_id = f"MSG-{uuid.uuid4()}"
            await ws_a.send(
                json.dumps(
                    {
                        "type": "send_message",
                        "message_id": msg1_id,
                        "recipient_device_id": dev_b,
                        "content": "Alpha to Bravo: Sector 4 clear.",
                        "priority": "normal",
                    }
                )
            )
            ack_a = await recv_until(ws_a, lambda f: f.get("type") == "message_ack" and f["message"]["message_id"] == msg1_id)
            assert ack_a["message"]["status"] == "sent_to_server"

            # Duplicate-message protection check
            await ws_a.send(
                json.dumps(
                    {
                        "type": "send_message",
                        "message_id": msg1_id,
                        "recipient_device_id": dev_b,
                        "content": "Alpha to Bravo: Sector 4 clear.",
                        "priority": "normal",
                    }
                )
            )
            dup_ack = await recv_until(ws_a, lambda f: f.get("type") == "message_ack" and f["message"]["message_id"] == msg1_id)
            assert dup_ack["duplicate"] is True

            inc_b = await recv_until(
                ws_b, lambda f: f.get("type") == "incoming_message" and f["message"]["message_id"] == msg1_id
            )
            assert inc_b["message"]["content"] == "Alpha to Bravo: Sector 4 clear."

            # Before B acks, status must NOT be delivered
            hist_before = httpx.get(
                f"{base_url}/api/messages/conversation/{dev_b}",
                params={"device_id": dev_a},
                headers={"Authorization": f"Bearer {tok_a}"},
                timeout=5.0,
            ).json()["messages"]
            assert hist_before[0]["status"] == "sent_to_server"

            # B sends real delivery_ack
            await ws_b.send(json.dumps({"type": "delivery_ack", "message_id": msg1_id}))
            deliv_a = await recv_until(
                ws_a,
                lambda f: f.get("type") == "delivery_status_update" and f.get("message_id") == msg1_id,
            )
            assert deliv_a["status"] == "delivered"

            # TEST 2: Two-way communication (B replies to A)
            msg2_id = f"MSG-{uuid.uuid4()}"
            await ws_b.send(
                json.dumps(
                    {
                        "type": "send_message",
                        "message_id": msg2_id,
                        "recipient_device_id": dev_a,
                        "content": "Bravo to Alpha: Copy, proceeding to ridge.",
                        "priority": "important",
                    }
                )
            )
            inc_a = await recv_until(
                ws_a, lambda f: f.get("type") == "incoming_message" and f["message"]["message_id"] == msg2_id
            )
            assert inc_a["message"]["priority"] == "important"
            await ws_a.send(json.dumps({"type": "delivery_ack", "message_id": msg2_id}))
            deliv_b = await recv_until(
                ws_b, lambda f: f.get("type") == "delivery_status_update" and f.get("message_id") == msg2_id
            )
            assert deliv_b["status"] == "delivered"

        # TEST 3: Disconnect B, send message from A to B (must queue as pending), reconnect B, verify delivery
        ticket_a2 = get_ws_ticket(base_url, tok_a, dev_a)
        async with websockets.connect(f"{ws_base}/ws/{dev_a}?ticket={ticket_a2}") as ws_a:
            await recv_until(ws_a, lambda f: f.get("type") == "ws_ready")
            msg3_id = f"MSG-{uuid.uuid4()}"
            await ws_a.send(
                json.dumps(
                    {
                        "type": "send_message",
                        "message_id": msg3_id,
                        "recipient_device_id": dev_b,
                        "content": "Offline queue check: supply drop at waypoint 2.",
                        "priority": "normal",
                    }
                )
            )
            ack3 = await recv_until(ws_a, lambda f: f.get("type") == "message_ack" and f["message"]["message_id"] == msg3_id)
            assert ack3["message"]["status"] == "pending"

            # Now reconnect Device B
            ticket_b2 = get_ws_ticket(base_url, tok_b, dev_b)
            async with websockets.connect(f"{ws_base}/ws/{dev_b}?ticket={ticket_b2}") as ws_b:
                await recv_until(ws_b, lambda f: f.get("type") == "ws_ready")
                queued_b = await recv_until(
                    ws_b, lambda f: f.get("type") == "incoming_message" and f["message"]["message_id"] == msg3_id
                )
                assert queued_b["is_queued_delivery"] is True
                assert queued_b["message"]["content"] == "Offline queue check: supply drop at waypoint 2."

                await ws_b.send(json.dumps({"type": "delivery_ack", "message_id": msg3_id}))
                deliv3 = await recv_until(
                    ws_a, lambda f: f.get("type") == "delivery_status_update" and f.get("message_id") == msg3_id
                )
                assert deliv3["status"] == "delivered"

                # TEST 4 & TEST 5: Connect 3rd device (C) and send SOS emergency broadcast across all 3 devices
                ticket_c = get_ws_ticket(base_url, tok_c, dev_c)
                async with websockets.connect(f"{ws_base}/ws/{dev_c}?ticket={ticket_c}") as ws_c:
                    await recv_until(ws_c, lambda f: f.get("type") == "ws_ready")

                    sos_id = f"MSG-{uuid.uuid4()}"
                    await ws_a.send(
                        json.dumps(
                            {
                                "type": "send_message",
                                "message_id": sos_id,
                                "content": "SOS: Medical emergency at North Bridge!",
                                "priority": "emergency",
                                "is_broadcast": True,
                                "is_sos": True,
                            }
                        )
                    )
                    sos_b = await recv_until(
                        ws_b, lambda f: f.get("type") == "incoming_message" and f["message"]["message_id"] == sos_id
                    )
                    sos_c = await recv_until(
                        ws_c, lambda f: f.get("type") == "incoming_message" and f["message"]["message_id"] == sos_id
                    )
                    assert sos_b["message"]["priority"] == "emergency"
                    assert sos_b["message"]["is_sos"] is True
                    assert sos_c["message"]["priority"] == "emergency"

                    await ws_b.send(json.dumps({"type": "delivery_ack", "message_id": sos_id}))
                    await ws_c.send(json.dumps({"type": "delivery_ack", "message_id": sos_id}))
                    await ws_b.send(json.dumps({"type": "emergency_ack", "message_id": sos_id}))

                    acked_a = await recv_until(
                        ws_a,
                        lambda f: f.get("type") == "alert_acknowledged" and f["message"]["message_id"] == sos_id,
                    )
                    assert len(acked_a["message"]["alert_acknowledgements"]) == 1

    finally:
        stop_uvicorn(proc)

    # TEST 6: Stop and restart backend, verify stored message history remains available
    proc2 = start_uvicorn(port, db_path, secret)
    try:
        login_resp = httpx.post(
            f"{base_url}/api/auth/login",
            json={
                "username": "alpha_op",
                "password": "StrongPass1!",
                "device_name": "Unit-Alpha",
                "device_id": dev_a,
            },
            timeout=5.0,
        )
        assert login_resp.status_code == 200, login_resp.text
        fresh_tok = login_resp.json()["access_token"]

        history_resp = httpx.get(
            f"{base_url}/api/messages/history",
            headers={"Authorization": f"Bearer {fresh_tok}"},
            timeout=5.0,
        )
        assert history_resp.status_code == 200
        msgs = history_resp.json()["messages"]
        contents = {m["content"] for m in msgs}
        assert "Alpha to Bravo: Sector 4 clear." in contents
        assert "Bravo to Alpha: Copy, proceeding to ridge." in contents
        assert "Offline queue check: supply drop at waypoint 2." in contents
        assert "SOS: Medical emergency at North Bridge!" in contents

        # Verify all devices reset to offline cleanly after restart until WS reconnects
        devices_resp = httpx.get(
            f"{base_url}/api/devices",
            headers={"Authorization": f"Bearer {fresh_tok}"},
            timeout=5.0,
        )
        assert devices_resp.status_code == 200
        for d in devices_resp.json()["devices"]:
            assert d["connection_status"] == "offline"
    finally:
        stop_uvicorn(proc2)
