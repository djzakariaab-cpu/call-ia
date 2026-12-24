"""Phase 5 checks: minutes/plan metering is per-ORG, not per-user.

Two members each call 3 min (under the 5-min Free Trial cap individually), but
together they exceed the org's shared cap, so BOTH are blocked. Throwaway DB.

    python test_org_metering.py
"""

import os
import tempfile
import time
import uuid

_TMP_DB = os.path.join(tempfile.gettempdir(), f"meter_{uuid.uuid4().hex}.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"

from app.db import Call, Organization, User, db_session  # noqa: E402
from app.services import auth_service, plan_service  # noqa: E402

_failures: list[str] = []


def check(name, ok):
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        _failures.append(name)


def mk_user(org_id, role="client"):
    uid = str(uuid.uuid4())
    return {
        "id": uid,
        "role": role,
        "org_id": org_id,
        "email_verified": True,
        "phone_verified": True,
        "plan": "Free Trial",
    }


def add_call(org_id, user_id, secs):
    with db_session() as db:
        db.add(Call(
            session_id=str(uuid.uuid4()), org_id=org_id, user_id=user_id,
            direction="outbound", status="done", duration_secs=secs,
            created_at=time.time(), updated_at=time.time(),
        ))


def main():
    now = time.time()
    org_id = str(uuid.uuid4())
    u1, u2 = mk_user(org_id), mk_user(org_id)
    with db_session() as db:
        db.add(Organization(id=org_id, name="Acme", owner_user_id=u1["id"],
                            plan="Free Trial", trial_end_date=now + 7 * 86400,
                            status="active", created_at=now, updated_at=now))
        db.add(User(id=u1["id"], email="o@x.test", name="Owner", role="client",
                    org_id=org_id, org_role="org_owner", plan="Free Trial",
                    email_verified=1, phone_verified=1, created_at=now))
        db.add(User(id=u2["id"], email="m@x.test", name="Member", role="client",
                    org_id=org_id, org_role="org_member", plan="Free Trial",
                    email_verified=1, phone_verified=1, created_at=now))

    # Each member calls 3 min (180s) — individually under the 5-min cap.
    add_call(org_id, u1["id"], 180)
    add_call(org_id, u2["id"], 180)

    # Org-wide usage is 6 min (the whole point).
    summary = plan_service.usage_summary(u1)
    check("org usage aggregates both members (6 min)", summary["used_minutes"] == 6.0)
    check("usage shows Free Trial plan", summary["plan"] == "Free Trial")

    # BOTH are blocked by the shared cap, even though each is only at 3 min.
    a1, _ = plan_service.check_can_call(u1)
    a2, _ = plan_service.check_can_call(u2)
    check("owner blocked by shared org cap", a1 is False)
    check("member blocked by shared org cap", a2 is False)

    # Upgrade the ORG to Starter (no hard cap) -> both can call again.
    updated = auth_service.set_plan(u1["id"], "Starter")
    check("set_plan updates the returned user", updated["plan"] == "Starter")
    with db_session() as db:
        check("org.plan is now Starter", db.get(Organization, org_id).plan == "Starter")
        check("member plan synced to Starter", db.get(User, u2["id"]).plan == "Starter")
    check("owner can call after upgrade", plan_service.check_can_call(u1)[0] is True)
    check("member can call after upgrade", plan_service.check_can_call(u2)[0] is True)
    check("summary reflects Starter", plan_service.usage_summary(u1)["plan"] == "Starter")

    # Expired org trial blocks (separate org).
    org2 = str(uuid.uuid4())
    ux = mk_user(org2)
    with db_session() as db:
        db.add(Organization(id=org2, name="Expired", owner_user_id=ux["id"],
                            plan="Free Trial", trial_end_date=now - 86400,
                            status="active", created_at=now, updated_at=now))
        db.add(User(id=ux["id"], email="e@x.test", name="Exp", role="client",
                    org_id=org2, org_role="org_owner", plan="Free Trial",
                    email_verified=1, phone_verified=1, created_at=now))
    allowed, reason = plan_service.check_can_call(ux)
    check("expired org trial blocks", allowed is False and "trial" in (reason or "").lower())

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
