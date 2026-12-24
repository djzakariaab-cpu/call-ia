"""Reception / appointment booking (inbound).

Source of truth for an org's bookable services, business hours and appointments.
Computes free slots from business hours minus existing bookings (in the org's
timezone), creates appointments, and sends per-service confirmations. The AI
receptionist tools (`check_availability` / `book_appointment`) and the Reception
dashboard both go through here.

Google Calendar mirroring is intentionally layered on later via the
`google_event_id` column + a sync hook — this module is the local source of truth.
"""

import json
import logging
import re
import time
import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from config import DEFAULT_TIMEZONE
from app.db import Service, Appointment, ReceptionSettings, db_session
from app.services import scoping

logger = logging.getLogger(__name__)

# Mon–Fri 09:00–17:00 by default (weekday key "0"=Mon … "6"=Sun).
_DEFAULT_HOURS = {str(d): [{"start": "09:00", "end": "17:00"}] for d in range(5)}

_ACTIVE_APPT_STATUSES = ("booked", "confirmed")


# -- Settings -----------------------------------------------------------------

def get_settings(org_id: str) -> dict:
    """Reception settings for an org, with sane defaults if none saved yet."""
    with db_session() as db:
        row = db.get(ReceptionSettings, org_id)
        if row:
            data = row.to_dict()
        else:
            data = {
                "org_id": org_id,
                "timezone": None,
                "hours_json": json.dumps(_DEFAULT_HOURS),
                "slot_minutes": 30,
                "inbound_agent_id": None,
                "reminders_enabled": False,
                "google_connected": False,
                "google_calendar_id": None,
            }
    data["hours"] = _parse_hours(data.get("hours_json"))
    return data


def update_settings(org_id: str, **fields) -> dict:
    now = time.time()
    with db_session() as db:
        row = db.get(ReceptionSettings, org_id)
        if not row:
            row = ReceptionSettings(org_id=org_id, created_at=now)
            db.add(row)
        if "hours" in fields and fields["hours"] is not None:
            row.hours_json = json.dumps(fields["hours"])
        for key in ("timezone", "slot_minutes", "inbound_agent_id"):
            if fields.get(key) is not None:
                setattr(row, key, fields[key])
        if "reminders_enabled" in fields and fields["reminders_enabled"] is not None:
            row.reminders_enabled = 1 if fields["reminders_enabled"] else 0
        row.updated_at = now
        db.flush()
        data = row.to_dict()
    data["hours"] = _parse_hours(data.get("hours_json"))
    return data


def org_for_inbound_agent(agent_id: str) -> str | None:
    """The org that designated this agent as its receptionist (fallback org
    resolution for inbound when the agent isn't org-owned)."""
    if not agent_id:
        return None
    with db_session() as db:
        row = (
            db.query(ReceptionSettings)
            .filter(ReceptionSettings.inbound_agent_id == agent_id)
            .first()
        )
        return row.org_id if row else None


def _parse_hours(hours_json: str | None) -> dict:
    try:
        return json.loads(hours_json) if hours_json else dict(_DEFAULT_HOURS)
    except Exception:
        return dict(_DEFAULT_HOURS)


def _tz(org_id: str) -> ZoneInfo:
    try:
        return ZoneInfo(get_settings(org_id)["timezone"] or DEFAULT_TIMEZONE)
    except Exception:
        return ZoneInfo(DEFAULT_TIMEZONE)


# -- Services -----------------------------------------------------------------

def list_services(org_id: str, active_only: bool = False) -> list[dict]:
    with db_session() as db:
        q = db.query(Service).filter(Service.org_id == org_id)
        if active_only:
            q = q.filter(Service.active == 1)
        return [s.to_dict() for s in q.order_by(Service.created_at.asc()).all()]


def get_service(service_id: str) -> dict | None:
    with db_session() as db:
        s = db.get(Service, service_id)
        return s.to_dict() if s else None


def create_service(org_id: str, **fields) -> dict:
    now = time.time()
    with db_session() as db:
        s = Service(
            id=str(uuid.uuid4()),
            org_id=org_id,
            name=(fields.get("name") or "").strip() or "Service",
            description=fields.get("description"),
            duration_mins=int(fields.get("duration_mins") or 30),
            price=fields.get("price"),
            mode=fields.get("mode") or "phone",
            location=fields.get("location"),
            confirm_channel=fields.get("confirm_channel") or "email",
            confirm_template=fields.get("confirm_template"),
            active=1,
            created_at=now,
            updated_at=now,
        )
        db.add(s)
        db.flush()
        return s.to_dict()


def update_service(service_id: str, org_id: str, is_admin: bool, **fields):
    with db_session() as db:
        s = db.get(Service, service_id)
        if not s:
            return None
        if not is_admin and s.org_id != org_id:
            return False
        for key in (
            "name", "description", "price", "mode", "location",
            "confirm_channel", "confirm_template",
        ):
            if fields.get(key) is not None:
                setattr(s, key, fields[key])
        if fields.get("duration_mins") is not None:
            s.duration_mins = int(fields["duration_mins"])
        if fields.get("active") is not None:
            s.active = 1 if fields["active"] else 0
        s.updated_at = time.time()
        db.flush()
        return s.to_dict()


def delete_service(service_id: str, org_id: str, is_admin: bool):
    with db_session() as db:
        s = db.get(Service, service_id)
        if not s:
            return None
        if not is_admin and s.org_id != org_id:
            return False
        db.delete(s)
        return True


# -- Availability -------------------------------------------------------------

def available_slots(org_id: str, service_id: str, date_str: str) -> list[dict]:
    """Free slots for a service on a given local date ("YYYY-MM-DD").

    Returns [{start_ts, end_ts, label}] in chronological order, where `label` is
    the local start time (e.g. "14:30"). Slots respect business hours, the
    service duration, the slot granularity, and existing (non-cancelled) bookings.
    """
    service = get_service(service_id)
    if not service or not service.get("active") or service.get("org_id") != org_id:
        return []
    settings = get_settings(org_id)
    tz = _tz(org_id)
    try:
        day = datetime.strptime(date_str, "%Y-%m-%d").date()
    except ValueError:
        return []

    # Clamped: a zero/negative step would make the slot loop below never end.
    duration = max(5, int(service["duration_mins"] or 30))
    step = max(5, int(settings.get("slot_minutes") or duration))
    windows = settings["hours"].get(str(day.weekday()), [])
    if not windows:
        return []

    # Existing bookings that day, as (start_ts, end_ts).
    day_start = datetime(day.year, day.month, day.day, tzinfo=tz)
    day_end = day_start + timedelta(days=1)
    booked = _booked_ranges(org_id, day_start.timestamp(), day_end.timestamp())

    now_ts = time.time()
    slots: list[dict] = []
    for w in windows:
        try:
            ws = _at(day, w["start"], tz)
            we = _at(day, w["end"], tz)
        except Exception:
            continue
        cursor = ws
        while cursor + timedelta(minutes=duration) <= we:
            s_ts = cursor.timestamp()
            e_ts = (cursor + timedelta(minutes=duration)).timestamp()
            if s_ts > now_ts and not _overlaps(s_ts, e_ts, booked):
                slots.append({
                    "start_ts": s_ts,
                    "end_ts": e_ts,
                    "label": cursor.strftime("%H:%M"),
                })
            cursor += timedelta(minutes=step)
    return slots


def _at(day, hhmm: str, tz) -> datetime:
    h, m = hhmm.split(":")
    return datetime(day.year, day.month, day.day, int(h), int(m), tzinfo=tz)


def find_service_by_name(org_id: str, name: str) -> dict | None:
    """Fuzzy-match an active service by name (the AI passes a spoken name)."""
    if not name:
        return None
    needle = name.strip().lower()
    services = list_services(org_id, active_only=True)
    # Exact, then contains, either direction.
    for s in services:
        if (s["name"] or "").strip().lower() == needle:
            return s
    for s in services:
        sn = (s["name"] or "").strip().lower()
        if needle in sn or sn in needle:
            return s
    # Single active service → assume that's the one.
    return services[0] if len(services) == 1 else None


def slot_ts_from(org_id: str, date_str: str, time_str: str) -> float | None:
    """Convert a local date ("YYYY-MM-DD") + time ("HH:MM") to a UTC unix ts."""
    try:
        day = datetime.strptime(date_str, "%Y-%m-%d").date()
        return _at(day, time_str.strip(), _tz(org_id)).timestamp()
    except Exception:
        return None


# -- Agent-facing helpers (used by the AI receptionist server-tools) ----------

def availability_for_agent(org_id: str, service_name: str, date_str: str) -> dict:
    """Answer the agent's check_availability call with readable slots."""
    service = find_service_by_name(org_id, service_name)
    if not service:
        return {"available": False, "message": "Service inconnu.", "slots": []}
    slots = available_slots(org_id, service["id"], date_str)
    labels = [s["label"] for s in slots]
    return {
        "available": bool(labels),
        "service": service["name"],
        "date": date_str,
        "slots": labels,
        "message": (
            f"Créneaux libres pour « {service['name']} » le {date_str} : "
            + ", ".join(labels)
            if labels
            else f"Aucune disponibilité pour « {service['name']} » le {date_str}."
        ),
    }


def _phone_tail(phone: str | None) -> str:
    return "".join(c for c in (phone or "") if c.isdigit())[-10:]


def _find_active_appointment(org_id: str, phone: str | None, date_str: str | None = None) -> dict | None:
    """The caller's next upcoming active appointment, matched by phone (+ date)."""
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
            db.query(Appointment)
            .filter(
                Appointment.org_id == org_id,
                Appointment.status.in_(("booked", "confirmed")),
                Appointment.start_ts > time.time() - 3600,
            )
            .order_by(Appointment.start_ts.asc())
            .all()
        )
        for r in rows:
            if _phone_tail(r.contact_phone) != tail:
                continue
            if target_day and datetime.fromtimestamp(r.start_ts, _tz(org_id)).date() != target_day:
                continue
            return {"id": r.id, "service_id": r.service_id}
    return None


def cancel_for_agent(org_id: str, phone: str | None, date_str: str | None = None) -> dict:
    """Cancel the caller's upcoming appointment (matched by phone, optional date).
    Cancelling also mirrors to Google Calendar via update_appointment."""
    found = _find_active_appointment(org_id, phone, date_str)
    if not found:
        return {"success": False, "message": "Aucun rendez-vous à venir trouvé à ce numéro."}
    update_appointment(found["id"], org_id, is_admin=False, status="cancelled")
    return {"success": True, "message": "Votre rendez-vous a été annulé."}


def reschedule_for_agent(org_id: str, phone: str | None, new_date: str, new_time: str,
                         date_str: str | None = None) -> dict:
    """Move the caller's appointment to a new free slot (matched by phone)."""
    found = _find_active_appointment(org_id, phone, date_str)
    if not found:
        return {"success": False, "message": "Aucun rendez-vous à venir trouvé à ce numéro."}
    new_ts = slot_ts_from(org_id, new_date, new_time)
    if new_ts is None:
        return {"success": False, "message": "Date ou heure invalide."}
    offered = {round(s["start_ts"]) for s in available_slots(org_id, found["service_id"], new_date)}
    if round(new_ts) not in offered:
        return {"success": False, "message": "Ce nouveau créneau n'est pas disponible."}
    update_appointment(found["id"], org_id, is_admin=False, start_ts=new_ts)
    return {"success": True, "message": f"Votre rendez-vous a été déplacé au {new_date} à {new_time}."}


def book_for_agent(
    org_id: str,
    service_name: str,
    date_str: str,
    time_str: str,
    name: str | None,
    email: str | None,
    phone: str | None,
    conversation_id: str | None = None,
) -> dict:
    """Book from the agent's book_appointment call. Validates the slot is real
    and free, then creates + confirms. Returns a message the agent reads back."""
    service = find_service_by_name(org_id, service_name)
    if not service:
        return {"success": False, "message": "Service inconnu."}
    start_ts = slot_ts_from(org_id, date_str, time_str)
    if start_ts is None:
        return {"success": False, "message": "Date ou heure invalide."}

    # Must be one of the offered slots (within hours, not in the past).
    offered = {round(s["start_ts"]) for s in available_slots(org_id, service["id"], date_str)}
    if round(start_ts) not in offered:
        return {"success": False, "message": "Ce créneau n'est pas disponible."}

    appt = create_appointment(
        org_id, service["id"], start_ts,
        contact_name=name, contact_email=email, contact_phone=phone,
        source="inbound", conversation_id=conversation_id, send_confirmation=True,
    )
    if appt is None:
        return {"success": False, "message": "Ce créneau vient d'être pris."}
    return {
        "success": True,
        "message": (
            f"Rendez-vous confirmé pour « {service['name']} » le {date_str} à {time_str}."
        ),
        "appointment_id": appt["id"],
    }


def _booked_ranges(org_id: str, from_ts: float, to_ts: float) -> list[tuple]:
    with db_session() as db:
        rows = (
            db.query(Appointment)
            .filter(
                Appointment.org_id == org_id,
                Appointment.status.in_(_ACTIVE_APPT_STATUSES),
                Appointment.start_ts < to_ts,
                Appointment.end_ts > from_ts,
            )
            .all()
        )
        return [(r.start_ts, r.end_ts) for r in rows]


def _overlaps(s_ts: float, e_ts: float, ranges: list[tuple]) -> bool:
    return any(s_ts < r_end and e_ts > r_start for r_start, r_end in ranges)


# -- Appointments -------------------------------------------------------------

def list_appointments(org_id: str, from_ts: float | None = None, to_ts: float | None = None) -> list[dict]:
    with db_session() as db:
        q = db.query(Appointment).filter(Appointment.org_id == org_id)
        if from_ts is not None:
            q = q.filter(Appointment.start_ts >= from_ts)
        if to_ts is not None:
            q = q.filter(Appointment.start_ts <= to_ts)
        rows = q.order_by(Appointment.start_ts.asc()).all()
        return [_with_service(db, r) for r in rows]


def _with_service(db, appt: Appointment) -> dict:
    data = appt.to_dict()
    svc = db.get(Service, appt.service_id) if appt.service_id else None
    data["service_name"] = svc.name if svc else None
    return data


def create_appointment(
    org_id: str,
    service_id: str,
    start_ts: float,
    contact_name: str | None = None,
    contact_phone: str | None = None,
    contact_email: str | None = None,
    source: str = "manual",
    conversation_id: str | None = None,
    notes: str | None = None,
    send_confirmation: bool = True,
) -> dict | None:
    """Book an appointment. Returns the appointment dict, or None if the slot is
    no longer free (double-book guard)."""
    service = get_service(service_id)
    if not service or service.get("org_id") != org_id:
        return None
    duration = max(5, int(service["duration_mins"] or 30))
    end_ts = start_ts + duration * 60

    now = time.time()
    with db_session() as db:
        # Double-book guard: reject if it overlaps an active appointment.
        clash = (
            db.query(Appointment)
            .filter(
                Appointment.org_id == org_id,
                Appointment.status.in_(_ACTIVE_APPT_STATUSES),
                Appointment.start_ts < end_ts,
                Appointment.end_ts > start_ts,
            )
            .first()
        )
        if clash:
            return None
        appt = Appointment(
            id=str(uuid.uuid4()),
            org_id=org_id,
            service_id=service_id,
            contact_name=contact_name,
            contact_phone=contact_phone,
            contact_email=contact_email,
            start_ts=start_ts,
            end_ts=end_ts,
            status="booked",
            source=source,
            conversation_id=conversation_id,
            notes=notes,
            created_at=now,
            updated_at=now,
        )
        db.add(appt)
        db.flush()
        data = _with_service(db, appt)

    logger.info("Appointment booked %s (%s @ %s, source=%s)",
                data["id"], service["name"], _fmt(start_ts, org_id), source)
    if send_confirmation:
        try:
            _send_confirmation(data, service, org_id)
        except Exception:
            logger.exception("Confirmation failed for appointment %s", data["id"])

    # Mirror to Google Calendar (best-effort; built-in calendar is source of truth).
    try:
        from app.services import google_calendar_service as gcal
        event_id = gcal.sync_create(org_id, data, service)
        if event_id:
            with db_session() as db:
                a = db.get(Appointment, data["id"])
                if a:
                    a.google_event_id = event_id
            data["google_event_id"] = event_id
    except Exception:
        logger.exception("Google sync (create) failed for %s", data["id"])
    return data


_VALID_APPT_STATUSES = {"booked", "confirmed", "completed", "cancelled", "no_show"}


def update_appointment(appt_id: str, org_id: str, is_admin: bool, **fields):
    with db_session() as db:
        appt = db.get(Appointment, appt_id)
        if not appt:
            return None
        if not is_admin and appt.org_id != org_id:
            return False
        if fields.get("status") is not None:
            if fields["status"] not in _VALID_APPT_STATUSES:
                raise ValueError("invalid status")
            appt.status = fields["status"]
        if fields.get("notes") is not None:
            appt.notes = fields["notes"]
        if fields.get("start_ts") is not None:
            appt.start_ts = float(fields["start_ts"])
            svc = db.get(Service, appt.service_id)
            dur = int((svc.duration_mins if svc else 30) or 30)
            appt.end_ts = appt.start_ts + dur * 60
        appt.updated_at = time.time()
        db.flush()
        data = _with_service(db, appt)
        service = db.get(Service, appt.service_id)
        service_dict = service.to_dict() if service else None

    # Mirror the change to Google Calendar (best-effort).
    try:
        from app.services import google_calendar_service as gcal
        gcal.sync_update(data.get("org_id") or org_id, data, service_dict)
    except Exception:
        logger.exception("Google sync (update) failed for %s", appt_id)
    return data


# -- Confirmations ------------------------------------------------------------

def _fmt(ts: float, org_id: str) -> str:
    try:
        return datetime.fromtimestamp(ts, _tz(org_id)).strftime("%Y-%m-%d %H:%M")
    except Exception:
        return ""


def _render_template(template: str | None, appt: dict, service: dict, org_id: str) -> str:
    when = datetime.fromtimestamp(appt["start_ts"], _tz(org_id))
    values = {
        "name": appt.get("contact_name") or "",
        "service": service.get("name") or "",
        "date": when.strftime("%Y-%m-%d"),
        "time": when.strftime("%H:%M"),
        "location": service.get("location") or "",
    }
    if not template:
        template = (
            "Bonjour {name}, votre rendez-vous « {service} » est confirmé pour le "
            "{date} à {time}. {location}"
        )
    # Plain substitution, not str.format: templates are tenant-written, and
    # format specs like {name:>999999999} would let one exhaust memory.
    return re.sub(r"\{(\w+)\}", lambda m: values.get(m.group(1), m.group(0)), template)


def _send_confirmation(appt: dict, service: dict, org_id: str) -> None:
    from app.services import notify_service

    channel = (service.get("confirm_channel") or "email").lower()
    if channel == "none":
        return
    message = _render_template(service.get("confirm_template"), appt, service, org_id)
    subject = f"Confirmation — {service.get('name')}"

    if channel in ("email", "both") and appt.get("contact_email"):
        notify_service.send_email(org_id, appt["contact_email"], subject, message)

    if channel in ("sms", "both") and appt.get("contact_phone"):
        notify_service.send_sms(org_id, appt["contact_phone"], message)
