"""Plan feature-gating checks (Free/Starter/Pro/Enterprise).

Covers the capability catalog, the Free-trial "own verified number only" call
rule, and the team seat cap enforced in org_service.create_invite. Throwaway DB.

    python test_plan_gating.py
"""

import os
import tempfile
import time
import uuid

_TMP_DB = os.path.join(tempfile.gettempdir(), f"gating_{uuid.uuid4().hex}.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"
# Don't let email MX/disposable checks short-circuit the invite seat-cap test.
os.environ["REQUIRE_EMAIL_MX"] = "false"
os.environ["BLOCK_DISPOSABLE_EMAILS"] = "false"

from app.db import Organization, User, db_session  # noqa: E402
from app.services import plan_service, org_service  # noqa: E402
from app.services.org_service import OrgError  # noqa: E402

_failures: list[str] = []


def check(name, ok):
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        _failures.append(name)


def user(plan, role="client", phone="+15145550182", org_id=None):
    return {
        "id": str(uuid.uuid4()),
        "role": role,
        "org_id": org_id,
        "plan": plan,
        "phone_number": phone,
    }


def main():
    ps = plan_service

    # --- Capability catalog per plan ---
    free = ps.plan_features(user("Free Trial"))
    starter = ps.plan_features(user("Starter"))
    pro = ps.plan_features(user("Professional"))
    ent = ps.plan_features(user("Enterprise"))

    check("free: calls own_number", free["calls"] == "own_number")
    check("free: no campaigns/studio/ai", not (free["campaigns"] or free["agent_studio"] or free["ai_builder"]))
    check("free: 1 seat", free["team_seats"] == 1)
    check("starter: any calls + campaigns + studio", starter["calls"] == "any" and starter["campaigns"] and starter["agent_studio"])
    check("starter: NO ai builder", starter["ai_builder"] is False)
    check("starter: 3 seats", starter["team_seats"] == 3)
    check("pro: ai builder on", pro["ai_builder"] is True)
    check("pro: 10 seats", pro["team_seats"] == 10)
    check("enterprise: unlimited seats", ent["team_seats"] is None)
    check("admin: full features", ps.plan_features({"role": "admin"})["ai_builder"] is True)

    # --- Free trial: own verified number only ---
    free_u = user("Free Trial", phone="+15145550182")
    ok_own, _ = ps.check_call_target(free_u, "+1 514-555-0182")  # same number, formatted differently
    bad_other, reason = ps.check_call_target(free_u, "+15140000000")
    check("free: can call own number", ok_own is True)
    check("free: cannot call other number", bad_other is False and bool(reason))
    starter_ok, _ = ps.check_call_target(user("Starter"), "+15140000000")
    check("starter: can call any number", starter_ok is True)
    admin_ok, _ = ps.check_call_target({"role": "superadmin"}, "+15140000000")
    check("admin: can call any number", admin_ok is True)

    # --- Team seat cap in create_invite ---
    now = time.time()
    # Free org with one member (the owner) → already at the 1-seat cap.
    free_org = str(uuid.uuid4())
    owner_id = str(uuid.uuid4())
    with db_session() as db:
        db.add(Organization(id=free_org, name="Solo", owner_user_id=owner_id,
                            plan="Free Trial", status="active", created_at=now, updated_at=now))
        db.add(User(id=owner_id, email="solo@x.test", name="Solo", role="client",
                    org_id=free_org, org_role="org_owner", plan="Free Trial",
                    email_verified=1, phone_verified=1, created_at=now))

    blocked = False
    try:
        org_service.create_invite(free_org, "new@x.test", "org_member", owner_id)
    except OrgError as e:
        blocked = e.status == 403
    check("free org: invite blocked at 1-seat cap", blocked)

    # Starter org with one member → 2 seats free, invite should succeed.
    starter_org = str(uuid.uuid4())
    sowner_id = str(uuid.uuid4())
    with db_session() as db:
        db.add(Organization(id=starter_org, name="Team", owner_user_id=sowner_id,
                            plan="Starter", status="active", created_at=now, updated_at=now))
        db.add(User(id=sowner_id, email="lead@x.test", name="Lead", role="client",
                    org_id=starter_org, org_role="org_owner", plan="Starter",
                    email_verified=1, phone_verified=1, created_at=now))

    invited_ok = False
    try:
        org_service.create_invite(starter_org, "teammate@x.test", "org_member", sowner_id)
        invited_ok = True
    except OrgError:
        invited_ok = False
    check("starter org: invite allowed under cap", invited_ok)

    print()
    if _failures:
        print(f"{len(_failures)} FAILED: {_failures}")
        raise SystemExit(1)
    print("ALL PASSED")


if __name__ == "__main__":
    main()
