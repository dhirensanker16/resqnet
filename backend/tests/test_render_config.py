"""Tests for Render deployment configuration, PostgreSQL URL handling, /health, and internet mode."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_resqnet_e2e import find_free_port, stop_uvicorn, wait_for_server  # noqa: E402

RESQNET_ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(RESQNET_ROOT))

from backend.database import build_engine, get_database_backend, normalize_database_url  # noqa: E402


def test_postgresql_url_normalization_and_engine() -> None:
    """Verify Render postgres:// and postgresql:// URLs map cleanly to psycopg3 without SQLite args."""
    u1 = normalize_database_url("postgres://resqnet:secret@dpg-123.oregon-postgres.render.com/resqnet")
    assert u1 == "postgresql+psycopg://resqnet:secret@dpg-123.oregon-postgres.render.com/resqnet"
    assert get_database_backend(u1) == "postgresql"

    u2 = normalize_database_url("postgresql://user:pass@localhost:5432/resqnet")
    assert u2 == "postgresql+psycopg://user:pass@localhost:5432/resqnet"
    assert get_database_backend(u2) == "postgresql"

    eng = build_engine(u1)
    assert eng.dialect.name == "postgresql"
    assert eng.dialect.driver == "psycopg"
    eng.dispose()


def test_render_yaml_and_gitignore_present() -> None:
    """Verify Render Blueprint and .gitignore contain required production safeguards."""
    render_yaml = (RESQNET_ROOT / "render.yaml").read_text(encoding="utf-8")
    assert "healthCheckPath: /health" in render_yaml
    assert "uvicorn backend.main:app" in render_yaml
    assert "--host 0.0.0.0" in render_yaml
    assert "--port $PORT" in render_yaml
    assert "--workers 1" in render_yaml
    assert "DATABASE_URL" in render_yaml
    assert "RESQNET_SECRET_KEY" in render_yaml
    assert "npm ci --prefix frontend --include=dev" in render_yaml
    assert "npm run build --prefix frontend" in render_yaml

    gitignore = (RESQNET_ROOT / ".gitignore").read_text(encoding="utf-8")
    assert ".env" in gitignore
    assert "*.db" in gitignore
    assert "backend/.dev_secret" in gitignore


def test_internet_mode_health_trusted_hosts_and_spa(tmp_path: Path) -> None:
    """Boot Uvicorn with Render internet-mode env vars and verify /health, TrustedHost, and HTTPS flags."""
    port = find_free_port()
    db_path = tmp_path / "render_mode.db"
    env = os.environ.copy()
    env.pop("DATABASE_URL", None)
    env["RESQNET_DB_PATH"] = str(db_path)
    env["RESQNET_MODE"] = "internet"
    env["RESQNET_HTTPS_ENABLED"] = "true"
    env["RENDER"] = "true"
    env["RENDER_EXTERNAL_HOSTNAME"] = "resqnet-demo.onrender.com"
    env["RESQNET_TRUSTED_HOSTS"] = "*.onrender.com,localhost,127.0.0.1"
    env["RESQNET_SECRET_KEY"] = "render-test-secret-key-at-least-thirty-two-bytes-long"

    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "backend.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--workers",
            "1",
            "--proxy-headers",
            "--forwarded-allow-ips=*",
            "--log-level",
            "warning",
        ],
        cwd=str(RESQNET_ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        base_url = f"http://127.0.0.1:{port}"
        wait_for_server(base_url)

        # 1. /health works even with internal probe Host header
        health_probe = httpx.get(f"{base_url}/health", headers={"Host": "10.0.0.42:10000"}, timeout=5.0)
        assert health_probe.status_code == 200
        hjson = health_probe.json()
        assert hjson["status"] == "ok"
        assert hjson["mode"] == "internet"
        assert hjson["database"] == "sqlite"

        # 2. Untrusted Host is blocked on application routes
        bad_host = httpx.get(f"{base_url}/api/network/info", headers={"Host": "evil.example.com"}, timeout=5.0)
        assert bad_host.status_code == 400

        # 3. Trusted Render Host succeeds, reports HTTPS, and hides internal container LAN IPs
        good_host = httpx.get(
            f"{base_url}/api/network/info",
            headers={"Host": "resqnet-demo.onrender.com", "X-Forwarded-Proto": "https"},
            timeout=5.0,
        )
        assert good_host.status_code == 200
        info = good_host.json()
        assert info["mode"] == "internet"
        assert info["https_enabled"] is True
        assert info["lan_ips"] == []
    finally:
        stop_uvicorn(proc)
