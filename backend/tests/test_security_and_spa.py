"""Security, authorization, validation, and built SPA serving tests for RESQNET."""

from __future__ import annotations

import sys
import uuid
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_resqnet_e2e import (  # noqa: E402
    find_free_port,
    register_device,
    start_uvicorn,
    stop_uvicorn,
)


def test_security_ownership_validation_and_spa(tmp_path: Path) -> None:
    port = find_free_port()
    db_path = tmp_path / "sec_resqnet.db"
    secret = "security-test-secret-key-at-least-thirty-two-bytes"
    base_url = f"http://127.0.0.1:{port}"

    proc = start_uvicorn(port, db_path, secret)
    try:
        # 1. Built frontend/dist SPA is served at root
        spa_resp = httpx.get(f"{base_url}/", timeout=5.0)
        assert spa_resp.status_code == 200
        assert "RESQNET" in spa_resp.text

        # 2. Register two operators
        a = register_device(base_url, "sec_alpha", "AlphaPass99!", "Sec-Alpha")
        b = register_device(base_url, "sec_bravo", "BravoPass99!", "Sec-Bravo")
        tok_a = a["access_token"]
        tok_b = b["access_token"]
        dev_a = a["device"]["device_id"]
        dev_b = b["device"]["device_id"]

        # 3. Verify no password or secret leakage in auth/device payloads
        raw_text = (
            httpx.get(
                f"{base_url}/api/auth/me",
                headers={"Authorization": f"Bearer {tok_a}"},
                timeout=5.0,
            ).text
            + httpx.get(
                f"{base_url}/api/devices",
                headers={"Authorization": f"Bearer {tok_a}"},
                timeout=5.0,
            ).text
        )
        assert "AlphaPass99!" not in raw_text
        assert "password_hash" not in raw_text
        assert secret not in raw_text

        # 4. Device ownership enforcement: A cannot send from B's device_id or read B's conversation
        spoof_send = httpx.post(
            f"{base_url}/api/messages/send",
            headers={"Authorization": f"Bearer {tok_a}"},
            json={
                "sender_device_id": dev_b,
                "recipient_device_id": dev_a,
                "content": "Spoof attempt",
                "priority": "normal",
                "message_id": f"MSG-{uuid.uuid4()}",
            },
            timeout=5.0,
        )
        assert spoof_send.status_code == 403

        spoof_conv = httpx.get(
            f"{base_url}/api/messages/conversation/{dev_a}",
            params={"device_id": dev_b},
            headers={"Authorization": f"Bearer {tok_a}"},
            timeout=5.0,
        )
        assert spoof_conv.status_code == 403

        # 5. Input validation: reject empty content and self-messaging
        empty_msg = httpx.post(
            f"{base_url}/api/messages/send",
            headers={"Authorization": f"Bearer {tok_a}"},
            json={
                "sender_device_id": dev_a,
                "recipient_device_id": dev_b,
                "content": "   ",
                "priority": "normal",
                "message_id": f"MSG-{uuid.uuid4()}",
            },
            timeout=5.0,
        )
        assert empty_msg.status_code == 422

        self_msg = httpx.post(
            f"{base_url}/api/messages/send",
            headers={"Authorization": f"Bearer {tok_a}"},
            json={
                "sender_device_id": dev_a,
                "recipient_device_id": dev_a,
                "content": "Self message",
                "priority": "normal",
                "message_id": f"MSG-{uuid.uuid4()}",
            },
            timeout=5.0,
        )
        assert self_msg.status_code == 422

        # 6. Network info exposes real LAN/mode metadata without secrets, and timestamps are explicit UTC
        assert a["device"]["created_at"].endswith("+00:00") or a["device"]["created_at"].endswith("Z")
        net_info = httpx.get(f"{base_url}/api/network/info", timeout=5.0)
        assert net_info.status_code == 200
        info_json = net_info.json()
        assert info_json["mode"] == "lan"
        assert isinstance(info_json["lan_ips"], list)

        # 7. Rate limiting check on /api/auth/login (limit is 20 per 60s per IP)
        got_429 = False
        for _ in range(25):
            r = httpx.post(
                f"{base_url}/api/auth/login",
                json={
                    "username": "sec_bravo",
                    "password": "WrongPassword!",
                    "device_name": "Sec-Bravo",
                    "device_id": dev_b,
                },
                timeout=5.0,
            )
            if r.status_code == 429:
                got_429 = True
                break
        assert got_429, "Expected HTTP 429 rate-limit response on repeated failed logins"

        # Verify tok_b is still usable on authenticated non-login routes
        me_b = httpx.get(
            f"{base_url}/api/auth/me",
            headers={"Authorization": f"Bearer {tok_b}"},
            timeout=5.0,
        )
        assert me_b.status_code == 200
    finally:
        stop_uvicorn(proc)
