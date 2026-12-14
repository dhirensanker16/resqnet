"""FastAPI application entry point, REST routes, and WebSocket server for RESQNET."""

from __future__ import annotations

import logging
import os
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from .auth import (
    create_access_token,
    enforce_rate_limit,
    get_current_user,
    hash_password,
    rate_limiter,
    validate_username,
    verify_device_ownership,
    verify_password,
    ws_ticket_store,
)
from .database import SessionLocal, check_db_health, get_database_backend, get_db, init_db
from .device_manager import (
    get_lan_ipv4_addresses,
    get_server_mode,
    list_all_devices,
    register_or_attach_device,
    reset_stale_connections,
    serialize_device,
    set_device_offline,
    set_device_online,
    touch_device_last_seen,
)
from .messaging import (
    acknowledge_alert,
    create_and_dispatch_message,
    deliver_pending_messages,
    get_conversation_messages,
    get_emergency_alerts,
    handle_delivery_ack,
    search_message_history,
)
from .models import AlertAcknowledgement, Device, Message, NetworkEvent, User, iso_utc
from .websocket_manager import ws_manager

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("resqnet.main")


def utcnow() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize database schema and clear stale online flags from prior runs."""
    init_db()
    with SessionLocal() as db:
        reset_stale_connections(db)
    mode = get_server_mode()
    logger.info(
        "RESQNET started | mode=%s | db=%s | lan_ips=%s",
        mode,
        get_database_backend(),
        get_lan_ipv4_addresses() if mode == "lan" else [],
    )
    yield


app = FastAPI(
    title="RESQNET Emergency Communication System",
    version="1.0.0",
    description="Real-time WebSocket emergency communication backend supporting Internet (Render/WSS) and Local Wi-Fi (LAN) modes.",
    lifespan=lifespan,
)


def _is_https_request(request: Optional[Request] = None) -> bool:
    """Detect TLS termination from env config, Render runtime, or proxy headers."""
    if os.getenv("RESQNET_HTTPS_ENABLED", "false").strip().lower() == "true":
        return True
    if os.getenv("RENDER", "").strip().lower() == "true":
        return True
    if request is not None:
        forwarded_proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
        if forwarded_proto == "https" or request.url.scheme == "https":
            return True
    return False


# Configure CORS cleanly based on mode and environment.
_mode = get_server_mode()
_raw_origins = os.getenv("RESQNET_CORS_ORIGINS", "").strip()
_render_external_url = os.getenv("RENDER_EXTERNAL_URL", "").strip()
if _mode == "internet":
    _allowed_origins = [o.strip() for o in _raw_origins.split(",") if o.strip()]
    if _render_external_url and _render_external_url not in _allowed_origins:
        _allowed_origins.append(_render_external_url)
else:
    _allowed_origins = ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure TrustedHost protection (skip health probes so platform healthchecks always succeed).
_raw_trusted = os.getenv("RESQNET_TRUSTED_HOSTS", "").strip()
_render_hostname = os.getenv("RENDER_EXTERNAL_HOSTNAME", "").strip()
if _raw_trusted == "*":
    _trusted_hosts: list[str] = []
elif _raw_trusted:
    _trusted_hosts = [h.strip() for h in _raw_trusted.split(",") if h.strip()]
elif _mode == "internet":
    _trusted_hosts = ["*.onrender.com", "localhost", "127.0.0.1"]
else:
    _trusted_hosts = []

if _trusted_hosts and _render_hostname and _render_hostname not in _trusted_hosts:
    _trusted_hosts.append(_render_hostname)

if _trusted_hosts:
    class _HealthExemptTrustedHostMiddleware:
        def __init__(self, inner_app, allowed_hosts: list[str]) -> None:
            self._inner = inner_app
            self._trusted = TrustedHostMiddleware(inner_app, allowed_hosts=allowed_hosts)

        async def __call__(self, scope, receive, send):
            if scope.get("type") == "http" and scope.get("path") in {"/health", "/api/health"}:
                await self._inner(scope, receive, send)
                return
            await self._trusted(scope, receive, send)

    app.add_middleware(_HealthExemptTrustedHostMiddleware, allowed_hosts=_trusted_hosts)


# ---------------------------------------------------------------------------
# Request Schemas
# ---------------------------------------------------------------------------


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=32)
    display_name: Optional[str] = Field(default=None, max_length=100)
    password: str = Field(..., min_length=6, max_length=128)
    device_name: str = Field(..., min_length=2, max_length=80)
    device_id: Optional[str] = Field(default=None, max_length=64)
    communication_mode: Optional[str] = Field(default=None)


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=32)
    password: str = Field(..., min_length=6, max_length=128)
    device_name: str = Field(..., min_length=2, max_length=80)
    device_id: Optional[str] = Field(default=None, max_length=64)
    communication_mode: Optional[str] = Field(default=None)


class WsTicketRequest(BaseModel):
    device_id: str = Field(..., min_length=3, max_length=64)


class DeviceRegisterRequest(BaseModel):
    device_name: str = Field(..., min_length=2, max_length=80)
    device_id: Optional[str] = Field(default=None, max_length=64)
    communication_mode: Optional[str] = Field(default=None)


class SendMessageRequest(BaseModel):
    sender_device_id: str = Field(..., min_length=3, max_length=64)
    recipient_device_id: Optional[str] = Field(default=None, max_length=64)
    content: str = Field(..., min_length=1, max_length=4000)
    priority: str = Field(default="normal")
    is_broadcast: bool = Field(default=False)
    is_sos: bool = Field(default=False)
    message_id: Optional[str] = Field(default=None, max_length=64)
    communication_mode: Optional[str] = Field(default=None)


class DeviceActionRequest(BaseModel):
    device_id: str = Field(..., min_length=3, max_length=64)


# ---------------------------------------------------------------------------
# Health & Network Info
# ---------------------------------------------------------------------------


@app.get("/health")
@app.get("/api/health")
def health_check() -> dict:
    """Render and monitoring health probe verifying live database connectivity."""
    if not check_db_health():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Database connection unavailable.")
    return {
        "status": "ok",
        "service": "resqnet",
        "mode": get_server_mode(),
        "database": get_database_backend(),
        "server_time": utcnow().isoformat(),
    }


@app.get("/api/network/info")
def network_info(request: Request) -> dict:
    """Expose host communication mode, TLS status, and (in LAN mode) local IPv4 addresses."""
    mode = get_server_mode()
    port = int(os.getenv("PORT", os.getenv("RESQNET_PORT", "8000")))
    https_enabled = _is_https_request(request)
    lan_ips = get_lan_ipv4_addresses() if mode == "lan" else []
    return {
        "mode": mode,
        "port": port,
        "lan_ips": lan_ips,
        "https_enabled": https_enabled,
        "wss_recommended": mode == "internet" and not https_enabled,
        "database": get_database_backend(),
        "server_time": utcnow().isoformat(),
    }


# ---------------------------------------------------------------------------
# Authentication & Device Registration
# ---------------------------------------------------------------------------


@app.post("/api/auth/register", status_code=status.HTTP_201_CREATED)
def register_user(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)) -> dict:
    """Register a new operator account and attach/create their device."""
    enforce_rate_limit(request, "auth_register", max_requests=15, window_seconds=60)
    username = validate_username(payload.username)

    if db.query(User).filter(User.username == username).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Username is already registered.")

    display_name = (payload.display_name or username).strip()
    if len(display_name) < 2 or len(display_name) > 100:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Display name must be between 2 and 100 characters.",
        )

    try:
        pw_hash = hash_password(payload.password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    user = User(username=username, display_name=display_name, password_hash=pw_hash)
    db.add(user)
    db.commit()
    db.refresh(user)

    client_ip = request.client.host if request.client else None
    device = register_or_attach_device(
        db=db,
        user=user,
        device_name=payload.device_name,
        device_id=payload.device_id,
        client_ip=client_ip,
        mode=payload.communication_mode,
    )
    token = create_access_token(user.id, user.username)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "username": user.username, "display_name": user.display_name},
        "device": serialize_device(device, include_session=True),
    }


@app.post("/api/auth/login")
def login_user(payload: LoginRequest, request: Request, db: Session = Depends(get_db)) -> dict:
    """Authenticate an operator and bind/create the active device."""
    enforce_rate_limit(request, "auth_login", max_requests=20, window_seconds=60)
    username = validate_username(payload.username)

    user = db.query(User).filter(User.username == username).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password.")

    client_ip = request.client.host if request.client else None
    device = register_or_attach_device(
        db=db,
        user=user,
        device_name=payload.device_name,
        device_id=payload.device_id,
        client_ip=client_ip,
        mode=payload.communication_mode,
    )
    token = create_access_token(user.id, user.username)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": user.id, "username": user.username, "display_name": user.display_name},
        "device": serialize_device(device, include_session=True),
    }


@app.get("/api/auth/me")
def get_me(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Return current authenticated operator and owned devices."""
    devices = db.query(Device).filter(Device.user_id == user.id).order_by(Device.created_at.desc()).all()
    return {
        "user": {"id": user.id, "username": user.username, "display_name": user.display_name},
        "devices": [serialize_device(d, include_session=True) for d in devices],
    }


@app.post("/api/auth/ws-ticket")
def issue_ws_ticket(
    payload: WsTicketRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Issue a short-lived single-use ticket for WebSocket authentication."""
    enforce_rate_limit(request, "ws_ticket", max_requests=30, window_seconds=60)
    device = verify_device_ownership(db, user, payload.device_id)
    ticket = ws_ticket_store.issue(user.id, user.username, device.device_id)
    return {"ticket": ticket, "device_id": device.device_id, "expires_in_seconds": 60}


# ---------------------------------------------------------------------------
# Devices
# ---------------------------------------------------------------------------


@app.get("/api/devices")
def get_devices(_user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """Return all registered devices and their live connection statuses."""
    return {"devices": list_all_devices(db)}


@app.post("/api/devices/register")
def register_extra_device(
    payload: DeviceRegisterRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Register or rename a device owned by the current operator."""
    client_ip = request.client.host if request.client else None
    device = register_or_attach_device(
        db=db,
        user=user,
        device_name=payload.device_name,
        device_id=payload.device_id,
        client_ip=client_ip,
        mode=payload.communication_mode,
    )
    return {"device": serialize_device(device, include_session=True)}


# ---------------------------------------------------------------------------
# Messaging, History & Emergency Alerts
# ---------------------------------------------------------------------------


@app.get("/api/messages/conversation/{peer_device_id}")
def read_conversation(
    peer_device_id: str,
    device_id: str = Query(..., description="Active device ID owned by caller"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Fetch conversation messages between caller's device and a peer device or broadcast channel."""
    device = verify_device_ownership(db, user, device_id)
    messages = get_conversation_messages(db, device.device_id, peer_device_id)
    return {"messages": messages}


@app.post("/api/messages/send")
async def send_message_http(
    payload: SendMessageRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Send a direct, broadcast, or SOS message via REST (dispatched over WebSocket in real time)."""
    enforce_rate_limit(request, "send_message", max_requests=60, window_seconds=60)
    sender_device = verify_device_ownership(db, user, payload.sender_device_id)
    dto, duplicate = await create_and_dispatch_message(
        db=db,
        ws_manager=ws_manager,
        sender_device=sender_device,
        content=payload.content,
        recipient_device_id=payload.recipient_device_id,
        priority=payload.priority,
        is_broadcast=payload.is_broadcast,
        is_sos=payload.is_sos,
        client_message_id=payload.message_id,
        communication_mode=payload.communication_mode,
    )
    return {"message": dto, "duplicate": duplicate}


@app.post("/api/messages/{message_id}/ack")
async def ack_message_http(
    message_id: str,
    payload: DeviceActionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Confirm receipt of a message from the recipient device."""
    device = verify_device_ownership(db, user, payload.device_id)
    dto = await handle_delivery_ack(db, ws_manager, device.device_id, message_id)
    if not dto:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found or device is not the recipient.",
        )
    return {"message": dto}


@app.get("/api/messages/history")
def read_history(
    q: Optional[str] = Query(default=None),
    priority: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    device_filter: Optional[str] = Query(default=None, alias="device_id"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Search message history belonging to the authenticated operator's devices and broadcasts."""
    owned_ids = [d.device_id for d in db.query(Device).filter(Device.user_id == user.id).all()]
    messages = search_message_history(
        db=db,
        user_device_ids=owned_ids,
        query_text=q,
        priority=priority,
        status_filter=status_filter,
        device_filter=device_filter,
    )
    return {"messages": messages}


@app.get("/api/alerts")
def list_alerts(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    """List emergency and SOS alerts relevant to the current operator's devices."""
    owned_ids = [d.device_id for d in db.query(Device).filter(Device.user_id == user.id).all()]
    return {"alerts": get_emergency_alerts(db, owned_ids)}


@app.post("/api/alerts/{message_id}/acknowledge")
async def acknowledge_alert_http(
    message_id: str,
    payload: DeviceActionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Acknowledge an active emergency alert from an operator device."""
    device = verify_device_ownership(db, user, payload.device_id)
    dto = await acknowledge_alert(db, ws_manager, device, user.username, message_id)
    return {"alert": dto}


# ---------------------------------------------------------------------------
# Network Monitor Statistics
# ---------------------------------------------------------------------------


@app.get("/api/monitor/stats")
async def monitor_stats(
    device_id: Optional[str] = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """Return real device counts, message delivery statistics, and recent network events."""
    devices = list_all_devices(db)
    total_devices = len(devices)
    online_devices = sum(1 for d in devices if d["connection_status"] == "online")
    offline_devices = total_devices - online_devices
    active_ws_ids = await ws_manager.connected_device_ids()

    total_messages = db.query(func.count(Message.id)).scalar() or 0
    delivered_messages = db.query(func.count(Message.id)).filter(Message.status == "delivered").scalar() or 0
    pending_messages = db.query(func.count(Message.id)).filter(Message.status == "pending").scalar() or 0
    sent_to_server_messages = db.query(func.count(Message.id)).filter(Message.status == "sent_to_server").scalar() or 0
    failed_messages = db.query(func.count(Message.id)).filter(Message.status == "failed").scalar() or 0
    emergency_messages = (
        db.query(func.count(Message.id))
        .filter((Message.is_sos.is_(True)) | (Message.priority == "emergency"))
        .scalar()
        or 0
    )

    owned_ids = [d.device_id for d in db.query(Device).filter(Device.user_id == user.id).all()]
    alerts = get_emergency_alerts(db, owned_ids, limit=100)
    target_ack_id = device_id if device_id in owned_ids else (owned_ids[0] if owned_ids else None)
    unacknowledged_alerts = 0
    for alert in alerts:
        acks = alert.get("alert_acknowledgements", [])
        if target_ack_id:
            if not any(a["device_id"] == target_ack_id for a in acks):
                unacknowledged_alerts += 1
        elif len(acks) == 0:
            unacknowledged_alerts += 1

    last_msg = db.query(Message.created_at).order_by(Message.created_at.desc()).first()
    last_communication_at = iso_utc(last_msg[0]) if last_msg and last_msg[0] else None

    events_rows = db.query(NetworkEvent).order_by(NetworkEvent.created_at.desc()).limit(40).all()
    recent_events = [
        {
            "id": ev.id,
            "event_type": ev.event_type,
            "device_id": ev.device_id,
            "target_device_id": ev.target_device_id,
            "message_id": ev.message_id,
            "detail": ev.detail,
            "created_at": iso_utc(ev.created_at),
        }
        for ev in events_rows
    ]

    return {
        "mode": get_server_mode(),
        "lan_ips": get_lan_ipv4_addresses() if get_server_mode() == "lan" else [],
        "port": int(os.getenv("PORT", os.getenv("RESQNET_PORT", "8000"))),
        "https_enabled": _is_https_request(),
        "total_devices": total_devices,
        "online_devices": online_devices,
        "offline_devices": offline_devices,
        "active_ws_connections": len(active_ws_ids),
        "total_messages": total_messages,
        "delivered_messages": delivered_messages,
        "pending_messages": pending_messages,
        "sent_to_server_messages": sent_to_server_messages,
        "failed_messages": failed_messages,
        "emergency_messages": emergency_messages,
        "unacknowledged_alerts": unacknowledged_alerts,
        "last_communication_at": last_communication_at,
        "recent_events": recent_events,
        "devices": devices,
    }


# ---------------------------------------------------------------------------
# WebSocket Endpoint
# ---------------------------------------------------------------------------


@app.websocket("/ws/{device_id}")
async def websocket_endpoint(websocket: WebSocket, device_id: str, ticket: str = Query(...)) -> None:
    """Authenticated real-time WebSocket endpoint for a registered device."""
    ticket_info = ws_ticket_store.consume(ticket, device_id)
    if not ticket_info:
        await websocket.close(code=4001, reason="Invalid or expired WebSocket ticket")
        return

    session_id = f"SES-{secrets.token_hex(8)}"
    client_ip = websocket.client.host if websocket.client else None

    await ws_manager.connect(device_id, session_id, websocket)

    with SessionLocal() as db:
        device = set_device_online(
            db=db,
            device_id=device_id,
            session_id=session_id,
            client_ip=client_ip,
            mode=get_server_mode(),
        )
        if not device:
            await ws_manager.disconnect(device_id, session_id)
            await websocket.close(code=4004, reason="Device not found")
            return
        presence_dto = serialize_device(device)

    await ws_manager.send_to_device(
        device_id,
        {
            "type": "ws_ready",
            "device_id": device_id,
            "session_id": session_id,
            "mode": get_server_mode(),
            "server_time": utcnow().isoformat(),
        },
    )

    await ws_manager.broadcast_event({"type": "device_presence", "device": presence_dto})

    # Deliver any pending messages queued while this device was offline.
    with SessionLocal() as db:
        await deliver_pending_messages(db, ws_manager, device_id)

    try:
        while True:
            frame = await websocket.receive_json()
            if not isinstance(frame, dict):
                continue

            msg_type = frame.get("type")

            if msg_type == "ping":
                with SessionLocal() as db:
                    touch_device_last_seen(db, device_id)
                await ws_manager.send_to_device(
                    device_id,
                    {"type": "pong", "server_time": utcnow().isoformat()},
                )

            elif msg_type == "send_message":
                if not rate_limiter.check(f"ws_send:{device_id}", max_requests=60, window_seconds=60):
                    await ws_manager.send_to_device(
                        device_id,
                        {
                            "type": "error",
                            "detail": "Rate limit exceeded for sending messages.",
                            "client_message_id": frame.get("message_id"),
                        },
                    )
                    continue

                with SessionLocal() as db:
                    sender = db.query(Device).filter(Device.device_id == device_id).first()
                    if not sender:
                        await ws_manager.send_to_device(
                            device_id,
                            {"type": "error", "detail": "Sender device not registered."},
                        )
                        continue
                    try:
                        dto, duplicate = await create_and_dispatch_message(
                            db=db,
                            ws_manager=ws_manager,
                            sender_device=sender,
                            content=str(frame.get("content", "")),
                            recipient_device_id=frame.get("recipient_device_id"),
                            priority=str(frame.get("priority", "normal")),
                            is_broadcast=bool(frame.get("is_broadcast", False)),
                            is_sos=bool(frame.get("is_sos", False)),
                            client_message_id=frame.get("message_id"),
                            communication_mode=frame.get("communication_mode"),
                        )
                        await ws_manager.send_to_device(
                            device_id,
                            {"type": "message_ack", "message": dto, "duplicate": duplicate},
                        )
                    except HTTPException as exc:
                        await ws_manager.send_to_device(
                            device_id,
                            {
                                "type": "error",
                                "detail": exc.detail,
                                "client_message_id": frame.get("message_id"),
                            },
                        )

            elif msg_type == "delivery_ack":
                message_id = frame.get("message_id")
                if isinstance(message_id, str) and message_id:
                    with SessionLocal() as db:
                        await handle_delivery_ack(db, ws_manager, device_id, message_id)

            elif msg_type == "emergency_ack":
                message_id = frame.get("message_id")
                if isinstance(message_id, str) and message_id:
                    with SessionLocal() as db:
                        device = db.query(Device).filter(Device.device_id == device_id).first()
                        if device:
                            await acknowledge_alert(
                                db=db,
                                ws_manager=ws_manager,
                                device=device,
                                username=ticket_info["username"],
                                message_id=message_id,
                            )

    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.warning("WebSocket loop error for %s: %s", device_id, exc)
    finally:
        removed = await ws_manager.disconnect(device_id, session_id)
        if removed:
            with SessionLocal() as db:
                updated = set_device_offline(db, device_id, session_id=session_id)
                if updated:
                    offline_dto = serialize_device(updated)
                else:
                    offline_dto = None
            if offline_dto:
                await ws_manager.broadcast_event({"type": "device_presence", "device": offline_dto})


# ---------------------------------------------------------------------------
# Optional Static Frontend Serving (for single-port LAN / production build)
# ---------------------------------------------------------------------------

FRONTEND_DIST = (Path(__file__).resolve().parent.parent / "frontend" / "dist").resolve()
if FRONTEND_DIST.exists() and (FRONTEND_DIST / "index.html").exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        """Serve built React SPA for non-API routes when frontend/dist exists."""
        if full_path == "health" or full_path.startswith("api/") or full_path.startswith("ws/"):
            raise HTTPException(status_code=404, detail="Not found")
        if full_path:
            candidate = (FRONTEND_DIST / full_path).resolve()
            if candidate.is_relative_to(FRONTEND_DIST) and candidate.exists() and candidate.is_file():
                return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
