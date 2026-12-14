"""Device registration, session state, presence tracking, and LAN IP discovery."""

from __future__ import annotations

import os
import secrets
import socket
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from .auth import validate_device_id
from .models import Device, NetworkEvent, User, iso_utc


def utcnow() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


def generate_device_id() -> str:
    """Generate a readable unique device identifier."""
    return f"DEV-{secrets.token_hex(4).upper()}"


def get_lan_ipv4_addresses() -> list[str]:
    """Discover real local network IPv4 addresses on this host machine."""
    ips: set[str] = set()

    # Primary probe: outbound UDP socket reveals default route interface IP without sending packets.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("10.255.255.255", 1))
            primary_ip = sock.getsockname()[0]
            if primary_ip and not primary_ip.startswith("127.") and not primary_ip.startswith("169.254."):
                ips.add(primary_ip)
    except OSError:
        pass

    # Secondary enumeration from hostname resolution.
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            ip = info[4][0]
            if ip and not ip.startswith("127.") and not ip.startswith("169.254."):
                ips.add(ip)
    except OSError:
        pass

    return sorted(ips)


def get_server_mode() -> str:
    """Return configured communication mode ('lan' or 'internet')."""
    raw = os.getenv("RESQNET_MODE", "lan").strip().lower()
    return "internet" if raw == "internet" else "lan"


def serialize_device(device: Device, include_session: bool = False) -> dict:
    """Serialize Device ORM object without leaking internal credentials."""
    return {
        "device_id": device.device_id,
        "device_name": device.device_name,
        "owner_username": device.owner.username if device.owner else "unknown",
        "owner_display_name": device.owner.display_name if device.owner else "Unknown",
        "connection_status": device.connection_status,
        "has_active_session": bool(device.session_id and device.connection_status == "online"),
        "session_id": device.session_id if include_session else (device.session_id[:8] + "..." if device.session_id else None),
        "last_seen": iso_utc(device.last_seen),
        "connected_at": iso_utc(device.connected_at),
        "communication_mode": device.communication_mode,
        "created_at": iso_utc(device.created_at),
    }


def register_or_attach_device(
    db: Session,
    user: User,
    device_name: str,
    device_id: Optional[str] = None,
    client_ip: Optional[str] = None,
    mode: Optional[str] = None,
) -> Device:
    """Register a new device for the user or re-attach an existing device owned by the user."""
    clean_name = device_name.strip()
    if len(clean_name) < 2 or len(clean_name) > 80:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Device name must be between 2 and 80 characters.",
        )

    effective_mode = mode if mode in {"lan", "internet"} else get_server_mode()

    if device_id:
        valid_id = validate_device_id(device_id)
        existing = db.query(Device).filter(Device.device_id == valid_id).first()
        if existing:
            if existing.user_id != user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="That Device ID is already registered to a different operator.",
                )
            existing.device_name = clean_name
            existing.communication_mode = effective_mode
            if client_ip:
                existing.client_ip = client_ip
            db.commit()
            db.refresh(existing)
            return existing
        chosen_id = valid_id
    else:
        # Reuse existing device with same name for this user if present, else create a new device ID.
        existing_same = (
            db.query(Device)
            .filter(Device.user_id == user.id, Device.device_name == clean_name)
            .first()
        )
        if existing_same:
            existing_same.communication_mode = effective_mode
            if client_ip:
                existing_same.client_ip = client_ip
            db.commit()
            db.refresh(existing_same)
            return existing_same
        chosen_id = generate_device_id()

    device = Device(
        device_id=chosen_id,
        device_name=clean_name,
        user_id=user.id,
        connection_status="offline",
        session_id=None,
        last_seen=utcnow(),
        client_ip=client_ip,
        communication_mode=effective_mode,
    )
    db.add(device)
    db.commit()
    db.refresh(device)
    return device


def reset_stale_connections(db: Session) -> None:
    """Mark all devices offline on server startup so DB state matches live WebSockets."""
    db.query(Device).filter(Device.connection_status == "online").update(
        {"connection_status": "offline", "session_id": None}
    )
    db.commit()


def set_device_online(
    db: Session,
    device_id: str,
    session_id: str,
    client_ip: Optional[str] = None,
    mode: Optional[str] = None,
) -> Optional[Device]:
    """Transition a device to online status with a fresh session ID."""
    device = db.query(Device).filter(Device.device_id == device_id).first()
    if not device:
        return None
    now = utcnow()
    device.connection_status = "online"
    device.session_id = session_id
    device.connected_at = now
    device.last_seen = now
    if client_ip:
        device.client_ip = client_ip
    if mode in {"lan", "internet"}:
        device.communication_mode = mode

    db.add(
        NetworkEvent(
            event_type="device_connected",
            device_id=device.device_id,
            detail=f"{device.device_name} ({device.device_id}) connected.",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(device)
    return device


def set_device_offline(db: Session, device_id: str, session_id: Optional[str] = None) -> Optional[Device]:
    """Mark a device offline only if its active session matches (prevents stale disconnect races)."""
    device = db.query(Device).filter(Device.device_id == device_id).first()
    if not device:
        return None
    if session_id and device.session_id and device.session_id != session_id:
        return device

    now = utcnow()
    device.connection_status = "offline"
    device.session_id = None
    device.last_seen = now
    db.add(
        NetworkEvent(
            event_type="device_disconnected",
            device_id=device.device_id,
            detail=f"{device.device_name} ({device.device_id}) disconnected.",
            created_at=now,
        )
    )
    db.commit()
    db.refresh(device)
    return device


def touch_device_last_seen(db: Session, device_id: str) -> None:
    """Update a device's last_seen timestamp."""
    db.query(Device).filter(Device.device_id == device_id).update({"last_seen": utcnow()})
    db.commit()


def list_all_devices(db: Session) -> list[dict]:
    """Return all registered devices sorted with online devices first."""
    devices = db.query(Device).order_by(Device.connection_status.desc(), Device.last_seen.desc()).all()
    return [serialize_device(d) for d in devices]
