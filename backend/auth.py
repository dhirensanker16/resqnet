"""Authentication, password hashing, JWT tokens, WS tickets, and rate limiting for RESQNET."""

from __future__ import annotations

import logging
import os
import re
import secrets
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

import bcrypt
import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .database import get_db
from .models import Device, User

logger = logging.getLogger("resqnet.auth")

ROOT_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
DEV_SECRET_PATH = Path(__file__).resolve().parent / ".dev_secret"
load_dotenv(ROOT_ENV_PATH)

PLACEHOLDER_SECRET = "change-this-to-a-strong-random-64-char-hex-secret-before-production"

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")
DEVICE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{3,64}$")
MESSAGE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")

security_scheme = HTTPBearer(auto_error=False)


def _load_secret_key() -> str:
    """Load JWT signing secret from environment or persistent local dev fallback."""
    env_secret = os.getenv("RESQNET_SECRET_KEY", "").strip()
    if env_secret and env_secret != PLACEHOLDER_SECRET:
        return env_secret

    mode = os.getenv("RESQNET_MODE", "lan").strip().lower()
    if mode == "internet":
        logger.warning(
            "RESQNET_SECRET_KEY is not set to a custom value in internet mode; generating ephemeral fallback key."
        )
        return secrets.token_hex(32)
    if DEV_SECRET_PATH.exists():
        stored = DEV_SECRET_PATH.read_text(encoding="utf-8").strip()
        if len(stored) >= 32:
            return stored

    generated = secrets.token_hex(32)
    DEV_SECRET_PATH.write_text(generated, encoding="utf-8")
    return generated


SECRET_KEY = _load_secret_key()
JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 720  # 12 hours


def hash_password(password: str) -> str:
    """Hash a plaintext password using bcrypt with a fresh per-user salt."""
    if len(password) < 6 or len(password) > 128:
        raise ValueError("Password must be between 6 and 128 characters.")
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    """Verify plaintext password against stored bcrypt hash."""
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def validate_username(username: str) -> str:
    """Validate and normalize operator username."""
    cleaned = username.strip()
    if not USERNAME_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Username must be 3-32 characters using letters, numbers, '.', '_', or '-'.",
        )
    return cleaned.lower()


def validate_device_id(device_id: str) -> str:
    """Validate device identifier format."""
    cleaned = device_id.strip()
    if not DEVICE_ID_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Device ID must be 3-64 characters using letters, numbers, '_', or '-'.",
        )
    return cleaned


def validate_message_id(message_id: str) -> str:
    """Validate unique client message identifier for duplicate protection."""
    cleaned = message_id.strip()
    if not MESSAGE_ID_RE.match(cleaned):
        raise ValueError("Invalid message_id format.")
    return cleaned


def create_access_token(user_id: int, username: str) -> str:
    """Issue a signed JWT access token for an authenticated operator."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "username": username,
        "iat": now,
        "exp": now + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    """Decode and validate a JWT access token."""
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session token expired.") from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token.") from exc


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
    db: Session = Depends(get_db),
) -> User:
    """FastAPI dependency returning the authenticated User or raising 401."""
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")

    payload = decode_access_token(credentials.credentials)
    user_id_raw = payload.get("sub")
    if not user_id_raw:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token subject.")

    user = db.get(User, int(user_id_raw))
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account no longer exists.")
    return user


def verify_device_ownership(db: Session, user: User, device_id: str) -> Device:
    """Verify the specified device exists and belongs to the authenticated user."""
    device = db.query(Device).filter(Device.device_id == device_id).first()
    if not device:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not registered.")
    if device.user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to act on behalf of this device.",
        )
    return device


class WsTicketStore:
    """Short-lived single-use ticket store for authenticating WebSocket connections."""

    def __init__(self, ttl_seconds: int = 60) -> None:
        self._ttl = ttl_seconds
        self._tickets: dict[str, dict] = {}
        self._lock = threading.Lock()

    def issue(self, user_id: int, username: str, device_id: str) -> str:
        """Create a single-use ticket bound to a specific user and device."""
        ticket = secrets.token_urlsafe(32)
        now = time.monotonic()
        with self._lock:
            self._prune_expired(now)
            self._tickets[ticket] = {
                "user_id": user_id,
                "username": username,
                "device_id": device_id,
                "expires_at": now + self._ttl,
            }
        return ticket

    def consume(self, ticket: str, device_id: str) -> Optional[dict]:
        """Consume and validate a WebSocket ticket once for the matching device_id."""
        now = time.monotonic()
        with self._lock:
            self._prune_expired(now)
            entry = self._tickets.pop(ticket, None)
        if not entry:
            return None
        if entry["expires_at"] < now or entry["device_id"] != device_id:
            return None
        return entry

    def _prune_expired(self, now: float) -> None:
        expired = [k for k, v in self._tickets.items() if v["expires_at"] < now]
        for key in expired:
            self._tickets.pop(key, None)


ws_ticket_store = WsTicketStore(ttl_seconds=60)


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter."""

    def __init__(self) -> None:
        self._buckets: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, max_requests: int, window_seconds: int) -> bool:
        """Record an event and return True if allowed, False if rate limit exceeded."""
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            dq = self._buckets[key]
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= max_requests:
                return False
            dq.append(now)
            return True


rate_limiter = SlidingWindowRateLimiter()


def enforce_rate_limit(request: Request, scope: str, max_requests: int, window_seconds: int) -> None:
    """Enforce per-IP rate limit on sensitive HTTP endpoints."""
    client_ip = request.client.host if request.client else "unknown"
    key = f"{scope}:{client_ip}"
    if not rate_limiter.check(key, max_requests=max_requests, window_seconds=window_seconds):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please wait briefly before retrying.",
        )
