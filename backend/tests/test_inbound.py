"""Regression tests for the inbound suite (Reception + Restaurant).

Covers slot/capacity math, the agent-facing book/cancel/reschedule/order helpers,
reminders, the inbound gate, and separate inbound metering — all on a throwaway
temp DB so it never touches prod.

    python test_inbound.py
"""

import os
import sys
import tempfile
import time
import uuid
import datetime

# The Windows console is cp1252; force UTF-8 so PASS/FAIL lines with arrows print.
try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

_TMP_DB = os.path.join(tempfile.gettempdir(), f"inbound_{uuid.uuid4().hex}.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"

from app.db import (  # noqa: E402
    Organization, Call, Appointment, Reservation, db_session,
)
from app.services import (  # noqa: E402
    booking_service as B, restaurant_service as R, reminder_service, plan_service,
    org_service,
)
from app.services.plan_service import inbound_enabled_for_org  # noqa: E402  (module fn, not a method)

_failures: list[str] = []


def check(name, ok):
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        _failures.append(name)


def _future_date(days=2):
    return (datetime.date.today() + datetime.timedelta(days=days)).strftime("%Y-%m-%d")


ALL_HOURS_9_17 = {str(d): [{"start": "09:00", "end": "17:00"}] for d in range(7)}
ALL_HOURS_11_22 = {str(d): [{"start": "11:00", "end": "22:00"}] for d in range(7)}


def main():
    now = time.time()
    org_id = str(uuid.uuid4())
    with db_session() as db:
        db.add(Organization(id=org_id, name="Inbound Co", owner_user_id="u1",
                            plan="Starter", status="active", created_at=now, updated_at=now))

    date = _future_date(2)

    # ---------------- Reception: services + availability + booking -------------
    B.update_settings(org_id, timezone="Europe/Paris", slot_minutes=30, hours=ALL_HOURS_9_17)
    svc = B.create_service(org_id, name="Consult", duration_mins=30, confirm_channel="none")
    slots = B.available_slots(org_id, svc["id"], date)
    check("16 appointment slots for a 9-17 / 30min day", len(slots) == 16)

    appt = B.create_appointment(org_id, svc["id"], slots[0]["start_ts"],
                                contact_name="Marc", contact_phone="202-555-1000",
                                source="manual", send_confirmation=False)
    check("appointment created", appt is not None)
    check("booking removes the slot", len(B.available_slots(org_id, svc["id"], date)) == 15)
    dup = B.create_appointment(org_id, svc["id"], slots[0]["start_ts"], send_confirmation=False)
    check("double-book guard rejects same slot", dup is None)

    # Agent helpers: availability + book + slot validation
    av = B.availability_for_agent(org_id, "Consult", date)
    check("availability_for_agent finds the service (fuzzy)", av["available"] is True)
    booked = B.book_for_agent(org_id, "Consult", date, slots[5]["label"],
                              name="Lea", email="lea@x.test", phone="202-555-2000")
    check("book_for_agent books a free slot", booked["success"] is True)
    bad = B.book_for_agent(org_id, "Consult", date, "03:00", name="X", email=None, phone=None)
    check("book_for_agent rejects an out-of-hours slot", bad["success"] is False)

    # Cancel by phone (formatting-tolerant) + wrong number blocked
    cancelled = B.cancel_for_agent(org_id, phone="+1 202 555 1000")
    check("cancel_for_agent cancels by phone", cancelled["success"] is True)
    check("slot freed after cancel", len(B.available_slots(org_id, svc["id"], date)) == 15)
    nomatch = B.cancel_for_agent(org_id, phone="438-000-0000")
    check("cancel rejects an unknown number", nomatch["success"] is False)

    # Reschedule to a free slot, and reject a closed time
    resched = B.reschedule_for_agent(org_id, phone="202-555-2000",
                                     new_date=date, new_time=slots[8]["label"])
    check("reschedule_for_agent moves the appointment", resched["success"] is True)
    bad_res = B.reschedule_for_agent(org_id, phone="202-555-2000", new_date=date, new_time="02:00")
    check("reschedule rejects an unavailable slot", bad_res["success"] is False)

    # ---------------- Restaurant: capacity + reservations + orders -------------
    R.update_settings(org_id, name="Bistro", capacity=6, turn_minutes=90,
                      slot_minutes=30, hours=ALL_HOURS_11_22)
    rslots = R.reservation_slots(org_id, date, 4)
    check("22 table slots for an 11-22 / 30min day", len(rslots) == 22)
    check("party larger than capacity → no slots", len(R.reservation_slots(org_id, date, 8)) == 0)

    r1 = R.reserve_for_agent(org_id, date, rslots[0]["label"], 4, "Ann", "202-555-3000", None)
    check("reserve_for_agent books a table", r1["success"] is True)
    # capacity 6, 4 taken at this slot → a second party of 4 overlapping is blocked
    r2 = R.reserve_for_agent(org_id, date, rslots[0]["label"], 4, "Bob", "202-555-3001", None)
    check("over-capacity reservation blocked", r2["success"] is False)
    # party of 2 still fits (2 seats left)
    r3 = R.reserve_for_agent(org_id, date, rslots[0]["label"], 2, "Cy", "202-555-3002", None)
    check("party of 2 still fits the remaining capacity", r3["success"] is True)

    # Orders
    od = R.order_for_agent(org_id, "1x Pizza", "pickup", "18:00", "Dee", "202-555-4000", total="15$")
    check("order_for_agent creates an order", od["success"] is True)

    # Reservation cancel + reschedule
    rc = R.cancel_reservation_for_agent(org_id, phone="202-555-3000")
    check("reservation cancel by phone", rc["success"] is True)
    rr = R.reschedule_reservation_for_agent(org_id, phone="202-555-3002",
                                            new_date=date, new_time=rslots[10]["label"], party_size=5)
    check("reservation reschedule (and party change)", rr["success"] is True)
    with db_session() as db:
        moved = db.query(Reservation).filter(Reservation.contact_phone == "202-555-3002").first()
        check("reschedule updated party_size", moved.party_size == 5)

    # ---------------- Reminders ------------------------------------------------
    B.update_settings(org_id, reminders_enabled=True)
    soon_off = B.create_service(org_id, name="Rem", duration_mins=30, confirm_channel="email")
    far = B.create_appointment(org_id, soon_off["id"], time.time() + 23 * 3600,
                               contact_name="Z", contact_email="z@x.test",
                               source="manual", send_confirmation=False)
    near = B.create_appointment(org_id, soon_off["id"], time.time() + 30 * 60,
                                contact_name="N", contact_email="n@x.test",
                                source="manual", send_confirmation=False)
    reminder_service.sweep()
    with db_session() as db:
        check("reminder sent for ~23h appointment",
              db.get(Appointment, far["id"]).reminder_sent_at is not None)
        check("no reminder for a 30-min-out appointment (below min lead)",
              db.get(Appointment, near["id"]).reminder_sent_at is None)
        stamp = db.get(Appointment, far["id"]).reminder_sent_at
    reminder_service.sweep()
    with db_session() as db:
        check("reminder is idempotent (no re-send)",
              db.get(Appointment, far["id"]).reminder_sent_at == stamp)

    # ---------------- Inbound gate + metering ----------------------------------
    check("inbound enabled by default", inbound_enabled_for_org(org_id) is True)
    org_service.set_inbound_enabled(org_id, False)
    check("inbound gate can be revoked", inbound_enabled_for_org(org_id) is False)
    org_service.set_inbound_enabled(org_id, True)

    # Inbound minutes metered separately from the outbound cap.
    with db_session() as db:
        db.add(Call(session_id=str(uuid.uuid4()), org_id=org_id, direction="inbound",
                    status="done", duration_secs=300, created_at=now, updated_at=now))
        db.add(Call(session_id=str(uuid.uuid4()), org_id=org_id, direction="outbound",
                    status="done", duration_secs=600, created_at=now, updated_at=now))
    inb = plan_service.get_inbound_usage(org_id)
    check("inbound usage counts only inbound (5 min)", inb["inbound_minutes"] == 5.0)
    out = plan_service.get_org_usage(org_id)
    check("outbound cap counts only outbound (10 min)", out["used_minutes"] == 10.0)

    print(f"\n{'ALL PASSED' if not _failures else f'{len(_failures)} FAILURE(S): ' + ', '.join(_failures)}")
    return 1 if _failures else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    finally:
        try:
            os.remove(_TMP_DB)
        except OSError:
            pass
