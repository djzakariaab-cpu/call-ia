"""Appointment & reservation reminders (~24h before).

Swept periodically by the dispatcher daemon. Finds bookings entering the reminder
window that haven't been reminded yet, sends a reminder (email/SMS) to the
customer, and stamps `reminder_sent_at` so it never double-sends. Opt-in per org
(Reception/Restaurant settings `reminders_enabled`).
"""

import logging
import time
from datetime import datetime
from zoneinfo import ZoneInfo

from config import DEFAULT_TIMEZONE, REMINDER_LEAD_HOURS, REMINDER_MIN_LEAD_HOURS

logger = logging.getLogger(__name__)

_ACTIVE_APPT = ("booked", "confirmed")
_ACTIVE_RES = ("booked", "confirmed", "seated")


def sweep() -> None:
    """Send any due reminders. Best-effort; never raises out."""
    try:
        now = time.time()
        lo = now + REMINDER_MIN_LEAD_HOURS * 3600  # not too close (avoid instant)
        hi = now + REMINDER_LEAD_HOURS * 3600      # within the lead window
        _remind_appointments(lo, hi, now)
        _remind_reservations(lo, hi, now)
    except Exception:
        logger.exception("Reminder sweep failed")


# -- Appointments -------------------------------------------------------------

def _remind_appointments(lo: float, hi: float, now: float) -> None:
    from app.db import Appointment, db_session
    from app.services import booking_service

    with db_session() as db:
        rows = (
            db.query(Appointment)
            .filter(
                Appointment.status.in_(_ACTIVE_APPT),
                Appointment.reminder_sent_at.is_(None),
                Appointment.start_ts > lo,
                Appointment.start_ts <= hi,
            )
            .limit(200)
            .all()
        )
        appts = [r.to_dict() for r in rows]

    enabled: dict[str, bool] = {}
    tz_cache: dict[str, str] = {}
    for appt in appts:
        org_id = appt.get("org_id")
        if org_id not in enabled:
            s = booking_service.get_settings(org_id)
            enabled[org_id] = bool(s.get("reminders_enabled"))
            tz_cache[org_id] = s.get("timezone") or DEFAULT_TIMEZONE
        if not enabled[org_id]:
            continue
        try:
            service = booking_service.get_service(appt.get("service_id")) or {}
            name = service.get("name") or "rendez-vous"
            channel = service.get("confirm_channel") or "email"
            when = _fmt(appt["start_ts"], tz_cache[org_id])
            msg = f"Rappel : votre rendez-vous « {name} » est prévu le {when}."
            if service.get("location"):
                msg += f" {service['location']}"
            _deliver(org_id, channel, appt.get("contact_email"), appt.get("contact_phone"),
                     f"Rappel — {name}", msg)
        except Exception:
            logger.exception("Appointment reminder build/send failed for %s", appt.get("id"))
        _mark(Appointment, appt["id"], now)


# -- Reservations -------------------------------------------------------------

def _remind_reservations(lo: float, hi: float, now: float) -> None:
    from app.db import Reservation, db_session
    from app.services import restaurant_service

    with db_session() as db:
        rows = (
            db.query(Reservation)
            .filter(
                Reservation.status.in_(_ACTIVE_RES),
                Reservation.reminder_sent_at.is_(None),
                Reservation.start_ts > lo,
                Reservation.start_ts <= hi,
            )
            .limit(200)
            .all()
        )
        reservations = [r.to_dict() for r in rows]

    enabled: dict[str, bool] = {}
    meta: dict[str, tuple] = {}
    for res in reservations:
        org_id = res.get("org_id")
        if org_id not in enabled:
            s = restaurant_service.get_settings(org_id)
            enabled[org_id] = bool(s.get("reminders_enabled"))
            meta[org_id] = (s.get("timezone") or DEFAULT_TIMEZONE, s.get("name") or "le restaurant")
        if not enabled[org_id]:
            continue
        try:
            tz_name, resto = meta[org_id]
            when = _fmt(res["start_ts"], tz_name)
            party = res.get("party_size") or 2
            msg = f"Rappel : votre réservation pour {party} personnes chez {resto} est prévue le {when}."
            # Reservations have no per-item channel: reach whatever contact we have.
            _deliver(org_id, "both", res.get("contact_email"), res.get("contact_phone"),
                     f"Rappel — {resto}", msg)
        except Exception:
            logger.exception("Reservation reminder build/send failed for %s", res.get("id"))
        _mark(Reservation, res["id"], now)


# -- Helpers ------------------------------------------------------------------

def _fmt(ts: float, tz_name: str) -> str:
    try:
        return datetime.fromtimestamp(ts, ZoneInfo(tz_name)).strftime("%Y-%m-%d à %H:%M")
    except Exception:
        return datetime.fromtimestamp(ts).strftime("%Y-%m-%d à %H:%M")


def _mark(model, row_id: str, now: float) -> None:
    from app.db import db_session
    with db_session() as db:
        row = db.get(model, row_id)
        if row:
            row.reminder_sent_at = now


def _deliver(org_id: str | None, channel: str, email: str | None, phone: str | None,
             subject: str, message: str) -> None:
    from app.services import notify_service

    channel = (channel or "email").lower()
    if channel in ("email", "both") and email:
        notify_service.send_email(org_id, email, subject, message)
    if channel in ("sms", "both") and phone:
        notify_service.send_sms(org_id, phone, message)
