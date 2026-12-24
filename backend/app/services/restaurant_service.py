"""Restaurant module: menu, table reservations (capacity-based) and orders.

Source of truth for an org's restaurant operations. Reservations check capacity
(total covers) rather than a single resource. Every reservation/order created
(by the AI receptionist or manually) is dispatched to the org's integration
adapter (webhook by default) so it lands in OpenTable/Toast/etc. immediately.
"""

import json
import logging
import time
import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from config import DEFAULT_TIMEZONE
from app.db import (
    RestaurantSettings, MenuItem, Reservation, Order, db_session,
)
from app.services import restaurant_adapters

logger = logging.getLogger(__name__)

_DEFAULT_HOURS = {str(d): [{"start": "11:00", "end": "22:00"}] for d in range(7)}
_ACTIVE_RES_STATUSES = ("booked", "confirmed", "seated")


# -- Settings -----------------------------------------------------------------

def get_settings(org_id: str) -> dict:
    with db_session() as db:
        row = db.get(RestaurantSettings, org_id)
        data = row.to_dict() if row else {
            "org_id": org_id, "name": None, "timezone": None,
            "hours_json": json.dumps(_DEFAULT_HOURS), "slot_minutes": 30,
            "turn_minutes": 90, "capacity": 40, "ordering_enabled": True,
            "reservations_enabled": True, "inbound_agent_id": None,
            "adapter": "webhook", "webhook_url": None, "webhook_secret_set": False,
        }
    data["hours"] = _parse_hours(data.get("hours_json"))
    return data


def update_settings(org_id: str, **fields) -> dict:
    now = time.time()
    with db_session() as db:
        row = db.get(RestaurantSettings, org_id)
        if not row:
            row = RestaurantSettings(org_id=org_id, created_at=now)
            db.add(row)
        if "hours" in fields and fields["hours"] is not None:
            row.hours_json = json.dumps(fields["hours"])
        for key in ("name", "timezone", "adapter", "webhook_url", "inbound_agent_id"):
            if fields.get(key) is not None:
                setattr(row, key, fields[key])
        for key in ("slot_minutes", "turn_minutes", "capacity"):
            if fields.get(key) is not None:
                setattr(row, key, int(fields[key]))
        for key in ("ordering_enabled", "reservations_enabled", "reminders_enabled"):
            if fields.get(key) is not None:
                setattr(row, key, 1 if fields[key] else 0)
        # Only overwrite the secret when a non-empty value is provided.
        if fields.get("webhook_secret"):
            row.webhook_secret = fields["webhook_secret"]
        row.updated_at = now
        db.flush()
        data = row.to_dict()
    data["hours"] = _parse_hours(data.get("hours_json"))
    return data


def _parse_hours(hours_json):
    try:
        return json.loads(hours_json) if hours_json else dict(_DEFAULT_HOURS)
    except Exception:
        return dict(_DEFAULT_HOURS)


def _tz(org_id: str) -> ZoneInfo:
    try:
        return ZoneInfo(get_settings(org_id)["timezone"] or DEFAULT_TIMEZONE)
    except Exception:
        return ZoneInfo(DEFAULT_TIMEZONE)


def _at(day, hhmm: str, tz) -> datetime:
    h, m = hhmm.split(":")
    return datetime(day.year, day.month, day.day, int(h), int(m), tzinfo=tz)


def _raw_secret(org_id: str) -> str | None:
    with db_session() as db:
        row = db.get(RestaurantSettings, org_id)
        return row.webhook_secret if row else None


def _dispatch(org_id: str, event: str, payload: dict) -> None:
    """Push a normalized event to the org's integration adapter (best-effort)."""
    try:
        settings = get_settings(org_id)
        settings["_webhook_secret"] = _raw_secret(org_id)
        restaurant_adapters.dispatch(settings, event, payload)
    except Exception:
        logger.exception("Restaurant dispatch failed (%s)", event)


# -- Menu ---------------------------------------------------------------------

def list_menu(org_id: str, active_only: bool = False) -> list[dict]:
    with db_session() as db:
        q = db.query(MenuItem).filter(MenuItem.org_id == org_id)
        if active_only:
            q = q.filter(MenuItem.active == 1)
        return [m.to_dict() for m in q.order_by(MenuItem.category, MenuItem.name).all()]


def create_menu_item(org_id: str, **f) -> dict:
    now = time.time()
    with db_session() as db:
        m = MenuItem(
            id=str(uuid.uuid4()), org_id=org_id,
            category=(f.get("category") or "").strip() or "Général",
            name=(f.get("name") or "").strip() or "Item",
            description=f.get("description"),
            price=float(f.get("price") or 0),
            modifiers_json=json.dumps(f.get("modifiers") or []),
            active=1, created_at=now, updated_at=now,
        )
        db.add(m)
        db.flush()
        return m.to_dict()


def update_menu_item(item_id: str, org_id: str, is_admin: bool, **f):
    with db_session() as db:
        m = db.get(MenuItem, item_id)
        if not m:
            return None
        if not is_admin and m.org_id != org_id:
            return False
        for key in ("category", "name", "description"):
            if f.get(key) is not None:
                setattr(m, key, f[key])
        if f.get("price") is not None:
            m.price = float(f["price"])
        if f.get("modifiers") is not None:
            m.modifiers_json = json.dumps(f["modifiers"])
        if f.get("active") is not None:
            m.active = 1 if f["active"] else 0
        m.updated_at = time.time()
        db.flush()
        return m.to_dict()


def delete_menu_item(item_id: str, org_id: str, is_admin: bool):
    with db_session() as db:
        m = db.get(MenuItem, item_id)
        if not m:
            return None
        if not is_admin and m.org_id != org_id:
            return False
        db.delete(m)
        return True


# -- Reservations (capacity-based) --------------------------------------------

def reservation_slots(org_id: str, date_str: str, party_size: int) -> list[dict]:
    """Open reservation slots for a party on a date. A slot is open if the
    remaining capacity over its turn window covers the party size."""
    settings = get_settings(org_id)
    if not settings.get("reservations_enabled"):
        return []
    tz = _tz(org_id)
    try:
        day = datetime.strptime(date_str, "%Y-%m-%d").date()
    except ValueError:
        return []
    party = max(1, int(party_size or 1))
    capacity = int(settings.get("capacity") or 0)
    if party > capacity:
        return []
    turn = int(settings.get("turn_minutes") or 90)
    step = max(5, int(settings.get("slot_minutes") or 30))  # <=0 would loop forever
    windows = settings["hours"].get(str(day.weekday()), [])
    if not windows:
        return []

    day_start = datetime(day.year, day.month, day.day, tzinfo=tz)
    existing = _active_reservations(org_id, day_start.timestamp(), (day_start + timedelta(days=1)).timestamp())
    now_ts = time.time()
    slots = []
    for w in windows:
        try:
            ws, we = _at(day, w["start"], tz), _at(day, w["end"], tz)
        except Exception:
            continue
        cursor = ws
        while cursor <= we - timedelta(minutes=1):
            s_ts = cursor.timestamp()
            e_ts = (cursor + timedelta(minutes=turn)).timestamp()
            booked = sum(
                r_party for r_start, r_end, r_party in existing
                if s_ts < r_end and e_ts > r_start
            )
            if s_ts > now_ts and capacity - booked >= party:
                slots.append({"start_ts": s_ts, "label": cursor.strftime("%H:%M")})
            cursor += timedelta(minutes=step)
    return slots


def _active_reservations(org_id, from_ts, to_ts):
    with db_session() as db:
        rows = (
            db.query(Reservation)
            .filter(
                Reservation.org_id == org_id,
                Reservation.status.in_(_ACTIVE_RES_STATUSES),
                Reservation.start_ts < to_ts,
                Reservation.end_ts > from_ts,
            ).all()
        )
        return [(r.start_ts, r.end_ts, r.party_size) for r in rows]


def list_reservations(org_id, from_ts=None, to_ts=None) -> list[dict]:
    with db_session() as db:
        q = db.query(Reservation).filter(Reservation.org_id == org_id)
        if from_ts is not None:
            q = q.filter(Reservation.start_ts >= from_ts)
        if to_ts is not None:
            q = q.filter(Reservation.start_ts <= to_ts)
        return [r.to_dict() for r in q.order_by(Reservation.start_ts.asc()).all()]


def create_reservation(org_id, party_size, start_ts, **f) -> dict | None:
    settings = get_settings(org_id)
    turn = int(settings.get("turn_minutes") or 90)
    capacity = int(settings.get("capacity") or 0)
    party = max(1, int(party_size or 1))
    end_ts = start_ts + turn * 60
    now = time.time()
    with db_session() as db:
        booked = sum(
            r.party_size for r in db.query(Reservation).filter(
                Reservation.org_id == org_id,
                Reservation.status.in_(_ACTIVE_RES_STATUSES),
                Reservation.start_ts < end_ts,
                Reservation.end_ts > start_ts,
            ).all()
        )
        if capacity and capacity - booked < party:
            return None  # no room
        r = Reservation(
            id=str(uuid.uuid4()), org_id=org_id, party_size=party,
            start_ts=start_ts, end_ts=end_ts, status="booked",
            seating_pref=f.get("seating_pref"), special_requests=f.get("special_requests"),
            contact_name=f.get("contact_name"), contact_phone=f.get("contact_phone"),
            contact_email=f.get("contact_email"), source=f.get("source", "manual"),
            conversation_id=f.get("conversation_id"), created_at=now, updated_at=now,
        )
        db.add(r)
        db.flush()
        data = r.to_dict()
    logger.info("Reservation %s party=%s @ %s", data["id"], party, _fmt(start_ts, org_id))
    _dispatch(org_id, "reservation.created", data)
    return data


_VALID_RES_STATUS = {"booked", "confirmed", "seated", "completed", "cancelled", "no_show"}


def update_reservation(res_id, org_id, is_admin, **f):
    with db_session() as db:
        r = db.get(Reservation, res_id)
        if not r:
            return None
        if not is_admin and r.org_id != org_id:
            return False
        if f.get("status") is not None:
            if f["status"] not in _VALID_RES_STATUS:
                raise ValueError("invalid status")
            r.status = f["status"]
        for key in ("seating_pref", "special_requests"):
            if f.get(key) is not None:
                setattr(r, key, f[key])
        r.updated_at = time.time()
        db.flush()
        data = r.to_dict()
    _dispatch(org_id, "reservation.updated", data)
    return data


# -- Orders -------------------------------------------------------------------

def list_orders(org_id, limit=200) -> list[dict]:
    with db_session() as db:
        rows = db.query(Order).filter(Order.org_id == org_id).order_by(
            Order.created_at.desc()).limit(limit).all()
        return [o.to_dict() for o in rows]


def create_order(org_id, items, **f) -> dict:
    now = time.time()
    with db_session() as db:
        o = Order(
            id=str(uuid.uuid4()), org_id=org_id,
            items_json=json.dumps(items or []),
            fulfillment=f.get("fulfillment") or "pickup",
            requested_time_ts=f.get("requested_time_ts"),
            address=f.get("address"),
            total=float(f.get("total") or 0),
            status="new",
            contact_name=f.get("contact_name"), contact_phone=f.get("contact_phone"),
            contact_email=f.get("contact_email"), notes=f.get("notes"),
            source=f.get("source", "manual"), conversation_id=f.get("conversation_id"),
            created_at=now, updated_at=now,
        )
        db.add(o)
        db.flush()
        data = o.to_dict()
    logger.info("Order %s (%s, %s items, total=%s)", data["id"], data["fulfillment"],
                len(data["items"]), data["total"])
    _dispatch(org_id, "order.created", data)
    return data


_VALID_ORDER_STATUS = {"new", "preparing", "ready", "completed", "cancelled"}


def update_order(order_id, org_id, is_admin, **f):
    with db_session() as db:
        o = db.get(Order, order_id)
        if not o:
            return None
        if not is_admin and o.org_id != org_id:
            return False
        if f.get("status") is not None:
            if f["status"] not in _VALID_ORDER_STATUS:
                raise ValueError("invalid status")
            o.status = f["status"]
        if f.get("notes") is not None:
            o.notes = f["notes"]
        o.updated_at = time.time()
        db.flush()
        data = o.to_dict()
    _dispatch(org_id, "order.updated", data)
    return data


def _fmt(ts, org_id):
    try:
        return datetime.fromtimestamp(ts, _tz(org_id)).strftime("%Y-%m-%d %H:%M")
    except Exception:
        return ""


def _slot_ts_from(org_id, date_str, time_str):
    try:
        day = datetime.strptime(date_str, "%Y-%m-%d").date()
        return _at(day, time_str.strip(), _tz(org_id)).timestamp()
    except Exception:
        return None


# -- Agent-facing helpers (AI receptionist server-tools) ----------------------

def availability_for_agent(org_id, date_str, party_size) -> dict:
    slots = reservation_slots(org_id, date_str, party_size or 2)
    labels = [s["label"] for s in slots]
    return {
        "available": bool(labels), "date": date_str, "party_size": party_size,
        "slots": labels,
        "message": (
            f"Tables disponibles le {date_str} pour {party_size} personnes : " + ", ".join(labels)
            if labels else f"Aucune table disponible le {date_str} pour {party_size} personnes."
        ),
    }


def reserve_for_agent(org_id, date_str, time_str, party_size, name, phone, email,
                      seating=None, requests=None, conversation_id=None) -> dict:
    start_ts = _slot_ts_from(org_id, date_str, time_str)
    if start_ts is None:
        return {"success": False, "message": "Date ou heure invalide."}
    offered = {round(s["start_ts"]) for s in reservation_slots(org_id, date_str, party_size or 2)}
    if round(start_ts) not in offered:
        return {"success": False, "message": "Ce créneau n'est pas disponible."}
    res = create_reservation(
        org_id, party_size, start_ts, contact_name=name, contact_phone=phone,
        contact_email=email, seating_pref=seating, special_requests=requests,
        source="inbound", conversation_id=conversation_id,
    )
    if res is None:
        return {"success": False, "message": "Plus de place à ce créneau."}
    return {
        "success": True,
        "message": f"Réservation confirmée pour {party_size} personnes le {date_str} à {time_str}.",
        "reservation_id": res["id"],
    }


def _phone_tail(phone):
    return "".join(c for c in (phone or "") if c.isdigit())[-10:]


def _find_active_reservation(org_id, phone, date_str=None) -> dict | None:
    """The caller's next upcoming active reservation, matched by phone (+ date)."""
    tail = _phone_tail(phone)
    if not tail:
        return None
    target_day = None
    if date_str:
        try:
            target_day = datetime.strptime(date_str, "%Y-%m-%d").date()
        except ValueError:
            target_day = None
    with db_session() as db:
        rows = (
            db.query(Reservation)
            .filter(
                Reservation.org_id == org_id,
                Reservation.status.in_(_ACTIVE_RES_STATUSES),
                Reservation.start_ts > time.time() - 3600,
            )
            .order_by(Reservation.start_ts.asc())
            .all()
        )
        for r in rows:
            if _phone_tail(r.contact_phone) != tail:
                continue
            if target_day and datetime.fromtimestamp(r.start_ts, _tz(org_id)).date() != target_day:
                continue
            return {"id": r.id, "party_size": r.party_size}
    return None


def cancel_reservation_for_agent(org_id, phone, date_str=None) -> dict:
    """Cancel the caller's upcoming reservation (matched by phone, optional date)."""
    found = _find_active_reservation(org_id, phone, date_str)
    if not found:
        return {"success": False, "message": "Aucune réservation à venir trouvée à ce numéro."}
    update_reservation(found["id"], org_id, False, status="cancelled")
    return {"success": True, "message": "Votre réservation a été annulée."}


def reschedule_reservation_for_agent(org_id, phone, new_date, new_time, party_size=None, date_str=None) -> dict:
    """Move the caller's reservation to a new available slot (matched by phone)."""
    found = _find_active_reservation(org_id, phone, date_str)
    if not found:
        return {"success": False, "message": "Aucune réservation à venir trouvée à ce numéro."}
    try:
        party = int(party_size) if party_size else found["party_size"]
    except (ValueError, TypeError):
        party = found["party_size"]
    new_ts = _slot_ts_from(org_id, new_date, new_time)
    if new_ts is None:
        return {"success": False, "message": "Date ou heure invalide."}
    offered = {round(s["start_ts"]) for s in reservation_slots(org_id, new_date, party)}
    if round(new_ts) not in offered:
        return {"success": False, "message": "Ce nouveau créneau n'est pas disponible."}
    turn = int(get_settings(org_id).get("turn_minutes") or 90)
    with db_session() as db:
        row = db.get(Reservation, found["id"])
        if not row:
            return {"success": False, "message": "Réservation introuvable."}
        row.start_ts = new_ts
        row.end_ts = new_ts + turn * 60
        row.party_size = party
        row.updated_at = time.time()
        data = row.to_dict()
    _dispatch(org_id, "reservation.updated", data)
    return {"success": True, "message": f"Votre réservation a été déplacée au {new_date} à {new_time}."}


def order_for_agent(org_id, items_text, fulfillment, time_str, name, phone,
                    address=None, total=None, date_str=None, conversation_id=None) -> dict:
    if not (get_settings(org_id).get("ordering_enabled")):
        return {"success": False, "message": "Les commandes ne sont pas activées."}
    # The agent passes a free-text item list (it knows the menu from its KB); we
    # keep it structured-ish + the raw text so the kitchen/POS gets a clean order.
    items = [{"name": (items_text or "").strip(), "qty": 1}] if items_text else []
    req_ts = None
    if date_str and time_str:
        req_ts = _slot_ts_from(org_id, date_str, time_str)
    try:
        total_val = float(str(total).replace("$", "").replace(",", ".").strip()) if total else 0.0
    except (ValueError, TypeError):
        total_val = 0.0
    order = create_order(
        org_id, items, fulfillment=fulfillment or "pickup", requested_time_ts=req_ts,
        address=address, total=total_val, contact_name=name, contact_phone=phone,
        notes=items_text, source="inbound", conversation_id=conversation_id,
    )
    return {
        "success": True,
        "message": f"Commande enregistrée ({order['fulfillment']}). Total: {total_val:.2f}$.",
        "order_id": order["id"],
    }
