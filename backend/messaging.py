"""Core messaging, offline queueing, SOS alerts, acknowledgements, and history queries."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from .auth import validate_message_id
from .device_manager import get_server_mode, set_device_offline
from .models import (
    AlertAcknowledgement,
    BroadcastReceipt,
    Device,
    Message,
    NetworkEvent,
    iso_utc,
)
from .websocket_manager import WebSocketManager

VALID_PRIORITIES = {"normal", "important", "emergency"}


def utcnow() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


def _device_label_map(db: Session, device_ids: set[str]) -> dict[str, dict]:
    if not device_ids:
        return {}
    rows = db.query(Device).filter(Device.device_id.in_(list(device_ids))).all()
    return {
        d.device_id: {
            "device_id": d.device_id,
            "device_name": d.device_name,
            "owner_username": d.owner.username if d.owner else "unknown",
        }
        for d in rows
    }


def serialize_message(db: Session, msg: Message, device_map: Optional[dict[str, dict]] = None) -> dict:
    """Serialize a Message ORM row with sender/recipient metadata and receipts."""
    ids = {msg.sender_device_id}
    if msg.recipient_device_id:
        ids.add(msg.recipient_device_id)
    if device_map is None:
        device_map = _device_label_map(db, ids)

    sender_meta = device_map.get(
        msg.sender_device_id,
        {"device_id": msg.sender_device_id, "device_name": msg.sender_device_id, "owner_username": "unknown"},
    )
    recipient_meta = (
        device_map.get(
            msg.recipient_device_id,
            {"device_id": msg.recipient_device_id, "device_name": msg.recipient_device_id, "owner_username": "unknown"},
        )
        if msg.recipient_device_id
        else None
    )

    receipt_summary = None
    if msg.is_broadcast:
        receipts = msg.broadcast_receipts
        total_targets = len(receipts)
        delivered_count = sum(1 for r in receipts if r.status == "delivered")
        receipt_summary = {
            "total_targets": total_targets,
            "delivered_count": delivered_count,
            "targets": [
                {
                    "device_id": r.recipient_device_id,
                    "status": r.status,
                    "delivered_at": iso_utc(r.delivered_at),
                }
                for r in receipts
            ],
        }

    acks = [
        {
            "device_id": a.device_id,
            "username": a.acknowledged_by_username,
            "acknowledged_at": iso_utc(a.acknowledged_at),
        }
        for a in msg.alert_acknowledgements
    ]

    return {
        "message_id": msg.message_id,
        "sender_device_id": msg.sender_device_id,
        "sender_device_name": sender_meta["device_name"],
        "sender_username": sender_meta["owner_username"],
        "recipient_device_id": msg.recipient_device_id,
        "recipient_device_name": recipient_meta["device_name"] if recipient_meta else "All Connected Devices",
        "is_broadcast": msg.is_broadcast,
        "is_sos": msg.is_sos,
        "priority": msg.priority,
        "content": msg.content,
        "status": msg.status,
        "communication_mode": msg.communication_mode,
        "created_at": iso_utc(msg.created_at),
        "delivered_at": iso_utc(msg.delivered_at),
        "receipt_summary": receipt_summary,
        "alert_acknowledgements": acks,
    }


async def create_and_dispatch_message(
    db: Session,
    ws_manager: WebSocketManager,
    sender_device: Device,
    content: str,
    recipient_device_id: Optional[str] = None,
    priority: str = "normal",
    is_broadcast: bool = False,
    is_sos: bool = False,
    client_message_id: Optional[str] = None,
    communication_mode: Optional[str] = None,
) -> tuple[dict, bool]:
    """Validate, persist, and dispatch a real direct or broadcast message over WebSocket."""
    clean_content = content.strip()
    if not clean_content:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Message content cannot be empty.")
    if len(clean_content) > 4000:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Message content exceeds 4000 characters.",
        )

    clean_priority = priority.strip().lower()
    if clean_priority not in VALID_PRIORITIES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Priority must be one of: normal, important, emergency.",
        )
    if is_sos:
        clean_priority = "emergency"

    if client_message_id:
        try:
            msg_id = validate_message_id(client_message_id)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    else:
        msg_id = f"MSG-{uuid.uuid4()}"

    # Duplicate-message protection by unique message_id.
    existing = db.query(Message).filter(Message.message_id == msg_id).first()
    if existing:
        if existing.sender_device_id != sender_device.device_id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Duplicate message_id owned by another sender.",
            )
        return serialize_message(db, existing), True

    effective_mode = communication_mode if communication_mode in {"lan", "internet"} else get_server_mode()
    now = utcnow()

    if is_broadcast:
        connected_ids = [d for d in await ws_manager.connected_device_ids() if d != sender_device.device_id]
        msg = Message(
            message_id=msg_id,
            sender_device_id=sender_device.device_id,
            recipient_device_id=None,
            is_broadcast=True,
            is_sos=is_sos,
            priority=clean_priority,
            content=clean_content,
            status="sent_to_server",
            communication_mode=effective_mode,
            created_at=now,
        )
        db.add(msg)
        db.flush()

        for target_id in connected_ids:
            db.add(
                BroadcastReceipt(
                    message_id=msg.message_id,
                    recipient_device_id=target_id,
                    status="sent_to_server",
                )
            )

        event_type = "sos_triggered" if is_sos else "broadcast_sent"
        db.add(
            NetworkEvent(
                event_type=event_type,
                device_id=sender_device.device_id,
                message_id=msg.message_id,
                detail=(
                    f"{'SOS Broadcast' if is_sos else 'Broadcast'} from {sender_device.device_name} "
                    f"to {len(connected_ids)} connected device(s)."
                ),
                created_at=now,
            )
        )
        db.commit()
        db.refresh(msg)
        dto = serialize_message(db, msg)

        for target_id in connected_ids:
            pushed = await ws_manager.send_to_device(
                target_id,
                {"type": "incoming_message", "message": dto, "is_queued_delivery": False},
            )
            if not pushed:
                receipt = (
                    db.query(BroadcastReceipt)
                    .filter(
                        BroadcastReceipt.message_id == msg.message_id,
                        BroadcastReceipt.recipient_device_id == target_id,
                    )
                    .first()
                )
                if receipt:
                    receipt.status = "failed"
                    db.commit()

        await ws_manager.broadcast_event(
            {
                "type": "transmission_activity",
                "message_id": msg.message_id,
                "sender_device_id": sender_device.device_id,
                "recipient_device_id": None,
                "is_broadcast": True,
                "priority": clean_priority,
                "is_sos": is_sos,
                "target_device_ids": connected_ids,
                "timestamp": now.isoformat(),
            }
        )
        return serialize_message(db, msg), False

    # Direct device-to-device message
    if not recipient_device_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="recipient_device_id is required for direct messages.",
        )
    if recipient_device_id == sender_device.device_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Cannot send a direct message to the same device.",
        )

    recipient = db.query(Device).filter(Device.device_id == recipient_device_id).first()
    if not recipient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recipient device not found.")

    recipient_online = await ws_manager.is_connected(recipient.device_id)
    initial_status = "sent_to_server" if recipient_online else "pending"

    msg = Message(
        message_id=msg_id,
        sender_device_id=sender_device.device_id,
        recipient_device_id=recipient.device_id,
        is_broadcast=False,
        is_sos=is_sos,
        priority=clean_priority,
        content=clean_content,
        status=initial_status,
        communication_mode=effective_mode,
        created_at=now,
    )
    db.add(msg)
    db.add(
        NetworkEvent(
            event_type="sos_triggered" if is_sos else "message_sent",
            device_id=sender_device.device_id,
            target_device_id=recipient.device_id,
            message_id=msg.message_id,
            detail=(
                f"{'SOS Alert' if is_sos else 'Message'} ({clean_priority}) from {sender_device.device_name} "
                f"to {recipient.device_name} [{initial_status}]."
            ),
            created_at=now,
        )
    )
    db.commit()
    db.refresh(msg)
    dto = serialize_message(db, msg)

    if recipient_online:
        pushed = await ws_manager.send_to_device(
            recipient.device_id,
            {"type": "incoming_message", "message": dto, "is_queued_delivery": False},
        )
        if not pushed:
            # Connection dropped mid-send; queue as pending and mark recipient offline cleanly.
            msg.status = "pending"
            db.commit()
            db.refresh(msg)
            set_device_offline(db, recipient.device_id)
            dto = serialize_message(db, msg)
        else:
            await ws_manager.broadcast_event(
                {
                    "type": "transmission_activity",
                    "message_id": msg.message_id,
                    "sender_device_id": sender_device.device_id,
                    "recipient_device_id": recipient.device_id,
                    "is_broadcast": False,
                    "priority": clean_priority,
                    "is_sos": is_sos,
                    "target_device_ids": [recipient.device_id],
                    "timestamp": now.isoformat(),
                }
            )

    return dto, False


async def handle_delivery_ack(
    db: Session,
    ws_manager: WebSocketManager,
    acking_device_id: str,
    message_id: str,
) -> Optional[dict]:
    """Confirm actual message receipt from recipient device and notify original sender."""
    msg = db.query(Message).filter(Message.message_id == message_id).first()
    if not msg:
        return None

    now = utcnow()
    if msg.is_broadcast:
        receipt = (
            db.query(BroadcastReceipt)
            .filter(
                BroadcastReceipt.message_id == message_id,
                BroadcastReceipt.recipient_device_id == acking_device_id,
            )
            .first()
        )
        if not receipt:
            return None
        if receipt.status != "delivered":
            receipt.status = "delivered"
            receipt.delivered_at = now
            db.flush()

        # Mark parent broadcast delivered once at least one recipient confirmed delivery.
        if msg.status != "delivered":
            msg.status = "delivered"
            msg.delivered_at = now
        db.commit()
        db.refresh(msg)
        dto = serialize_message(db, msg)
        await ws_manager.send_to_device(
            msg.sender_device_id,
            {
                "type": "delivery_status_update",
                "message_id": msg.message_id,
                "status": msg.status,
                "delivered_at": iso_utc(msg.delivered_at),
                "receipt_summary": dto["receipt_summary"],
            },
        )
        return dto

    # Direct message ownership verification: only the intended recipient can confirm delivery.
    if msg.recipient_device_id != acking_device_id:
        return None

    if msg.status != "delivered":
        msg.status = "delivered"
        msg.delivered_at = now
        db.add(
            NetworkEvent(
                event_type="message_delivered",
                device_id=msg.sender_device_id,
                target_device_id=acking_device_id,
                message_id=msg.message_id,
                detail=f"Message {msg.message_id[:12]} delivered to {acking_device_id}.",
                created_at=now,
            )
        )
        db.commit()
        db.refresh(msg)

    dto = serialize_message(db, msg)
    await ws_manager.send_to_device(
        msg.sender_device_id,
        {
            "type": "delivery_status_update",
            "message_id": msg.message_id,
            "status": "delivered",
            "delivered_at": iso_utc(msg.delivered_at),
            "receipt_summary": None,
        },
    )
    await ws_manager.broadcast_event(
        {
            "type": "network_event",
            "event_type": "message_delivered",
            "message_id": msg.message_id,
            "sender_device_id": msg.sender_device_id,
            "recipient_device_id": acking_device_id,
            "timestamp": now.isoformat(),
        }
    )
    return dto


async def deliver_pending_messages(db: Session, ws_manager: WebSocketManager, device_id: str) -> int:
    """Deliver queued offline messages to a newly reconnected device (awaiting client ack)."""
    pending = (
        db.query(Message)
        .filter(Message.recipient_device_id == device_id, Message.status == "pending")
        .order_by(Message.created_at.asc())
        .all()
    )
    if not pending:
        return 0

    delivered_attempts = 0
    for msg in pending:
        dto = serialize_message(db, msg)
        pushed = await ws_manager.send_to_device(
            device_id,
            {"type": "incoming_message", "message": dto, "is_queued_delivery": True},
        )
        if pushed:
            delivered_attempts += 1
            await ws_manager.broadcast_event(
                {
                    "type": "transmission_activity",
                    "message_id": msg.message_id,
                    "sender_device_id": msg.sender_device_id,
                    "recipient_device_id": device_id,
                    "is_broadcast": False,
                    "priority": msg.priority,
                    "is_sos": msg.is_sos,
                    "target_device_ids": [device_id],
                    "timestamp": utcnow().isoformat(),
                }
            )
    return delivered_attempts


async def acknowledge_alert(
    db: Session,
    ws_manager: WebSocketManager,
    device: Device,
    username: str,
    message_id: str,
) -> dict:
    """Record operator acknowledgement of an emergency/important alert."""
    msg = db.query(Message).filter(Message.message_id == message_id).first()
    if not msg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert message not found.")

    if not msg.is_broadcast and msg.recipient_device_id != device.device_id and msg.sender_device_id != device.device_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a party to this alert.",
        )

    existing = (
        db.query(AlertAcknowledgement)
        .filter(
            AlertAcknowledgement.message_id == message_id,
            AlertAcknowledgement.device_id == device.device_id,
        )
        .first()
    )
    now = utcnow()
    if not existing:
        db.add(
            AlertAcknowledgement(
                message_id=message_id,
                device_id=device.device_id,
                acknowledged_by_username=username,
                acknowledged_at=now,
            )
        )
        db.add(
            NetworkEvent(
                event_type="alert_acknowledged",
                device_id=device.device_id,
                message_id=message_id,
                detail=f"Alert {message_id[:12]} acknowledged by {device.device_name} ({username}).",
                created_at=now,
            )
        )
        db.commit()
        db.refresh(msg)

    dto = serialize_message(db, msg)
    await ws_manager.broadcast_event(
        {
            "type": "alert_acknowledged",
            "message": dto,
            "acknowledged_by_device_id": device.device_id,
            "acknowledged_by_username": username,
        }
    )
    return dto


def get_conversation_messages(
    db: Session,
    my_device_id: str,
    peer_device_id: str,
    limit: int = 200,
) -> list[dict]:
    """Return ordered messages for a 1:1 conversation or the broadcast channel."""
    if peer_device_id == "broadcast":
        rows = (
            db.query(Message)
            .filter(Message.is_broadcast.is_(True))
            .order_by(Message.created_at.asc())
            .limit(limit)
            .all()
        )
    else:
        rows = (
            db.query(Message)
            .filter(
                Message.is_broadcast.is_(False),
                or_(
                    and_(
                        Message.sender_device_id == my_device_id,
                        Message.recipient_device_id == peer_device_id,
                    ),
                    and_(
                        Message.sender_device_id == peer_device_id,
                        Message.recipient_device_id == my_device_id,
                    ),
                ),
            )
            .order_by(Message.created_at.asc())
            .limit(limit)
            .all()
        )

    device_ids: set[str] = set()
    for m in rows:
        device_ids.add(m.sender_device_id)
        if m.recipient_device_id:
            device_ids.add(m.recipient_device_id)
    dmap = _device_label_map(db, device_ids)
    return [serialize_message(db, m, dmap) for m in rows]


def search_message_history(
    db: Session,
    user_device_ids: list[str],
    query_text: Optional[str] = None,
    priority: Optional[str] = None,
    status_filter: Optional[str] = None,
    device_filter: Optional[str] = None,
    limit: int = 200,
) -> list[dict]:
    """Search message history restricted to devices owned by the authenticated user (plus broadcasts)."""
    q = db.query(Message).filter(
        or_(
            Message.is_broadcast.is_(True),
            Message.sender_device_id.in_(user_device_ids),
            Message.recipient_device_id.in_(user_device_ids),
        )
    )
    if query_text and query_text.strip():
        pattern = f"%{query_text.strip()}%"
        q = q.filter(Message.content.ilike(pattern))
    if priority and priority in VALID_PRIORITIES:
        q = q.filter(Message.priority == priority)
    if status_filter and status_filter in {"sent_to_server", "pending", "delivered", "failed"}:
        q = q.filter(Message.status == status_filter)
    if device_filter and device_filter.strip():
        df = device_filter.strip()
        q = q.filter(or_(Message.sender_device_id == df, Message.recipient_device_id == df))

    rows = q.order_by(Message.created_at.desc()).limit(limit).all()
    device_ids: set[str] = set()
    for m in rows:
        device_ids.add(m.sender_device_id)
        if m.recipient_device_id:
            device_ids.add(m.recipient_device_id)
    dmap = _device_label_map(db, device_ids)
    return [serialize_message(db, m, dmap) for m in rows]


def get_emergency_alerts(db: Session, user_device_ids: list[str], limit: int = 100) -> list[dict]:
    """Return emergency and SOS messages visible to the user's devices."""
    rows = (
        db.query(Message)
        .filter(
            or_(Message.is_sos.is_(True), Message.priority == "emergency"),
            or_(
                Message.is_broadcast.is_(True),
                Message.sender_device_id.in_(user_device_ids),
                Message.recipient_device_id.in_(user_device_ids),
            ),
        )
        .order_by(Message.created_at.desc())
        .limit(limit)
        .all()
    )
    device_ids: set[str] = set()
    for m in rows:
        device_ids.add(m.sender_device_id)
        if m.recipient_device_id:
            device_ids.add(m.recipient_device_id)
    dmap = _device_label_map(db, device_ids)
    return [serialize_message(db, m, dmap) for m in rows]
