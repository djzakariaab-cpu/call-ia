"""Anti-abuse controls: org suspend switch, per-org daily call cap, and the
in-process rate limiter.

A low daily cap is forced via env so the test stays cheap. Throwaway DB.

    python test_abuse_controls.py
"""

import os
import tempfile
import time
import uuid

_TMP_DB = os.path.join(tempfile.gettempdir(), f"abuse_{uuid.uuid4().hex}.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"
os.environ["MAX_CALLS_PER_ORG_PER_DAY"] = "3"  # tiny cap so we don't insert 500

import sys

from app.db import Call, Organization, User, db_session  # noqa: E402
from app.services import org_service, plan_service, rate_limit  # noqa: E402

# `app.services.plan_service` the attribute is the singleton INSTANCE (the package
# rebinds it); module-level helpers live on the real module object.
plan_mod = sys.modules["app.services.plan_service"]

_failures: list[str] = []


def check(name, ok):
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        _failures.append(name)


def add_call(org_id, secs=1):
    with db_session() as db:
        db.add(Call(
            session_id=str(uuid.uuid4()), org_id=org_id, user_id=None,
            direction="outbound", status="done", duration_secs=secs,
            created_at=time.time(), updated_at=time.time(),
        ))


def mk_org(plan="Starter"):
    now = time.time()
    org_id = str(uuid.uuid4())
    uid = str(uuid.uuid4())
    with db_session() as db:
        db.add(Organization(id=org_id, name="Acme", owner_user_id=uid, plan=plan,
                            trial_end_date=now + 7 * 86400, status="active",
                            created_at=now, updated_at=now))
        db.add(User(id=uid, email=f"{uid[:8]}@x.test", name="Owner", role="client",
                    org_id=org_id, org_role="org_owner", plan=plan,
                    email_verified=1, phone_verified=1, created_at=now))
    return org_id, {
        "id": uid, "role": "client", "org_id": org_id,
        "email_verified": True, "phone_verified": True, "plan": plan,
    }


def main():
    # --- Suspend switch -------------------------------------------------------
    org_id, user = mk_org()
    check("active Starter org can call", plan_service.check_can_call(user)[0] is True)

    org_service.set_status(org_id, "suspended")
    allowed, reason = plan_service.check_can_call(user)
    check("suspended org is blocked", allowed is False)
    check("suspend reason mentions suspension", "suspend" in (reason or "").lower())
    check("org_status helper reads suspended", plan_mod.org_status(org_id) == "suspended")

    org_service.set_status(org_id, "active")
    check("reactivated org can call again", plan_service.check_can_call(user)[0] is True)

    bad = False
    try:
        org_service.set_status(org_id, "bogus")
    except org_service.OrgError:
        bad = True
    check("invalid status rejected", bad)

    # --- Per-org daily call cap (env cap = 3) ---------------------------------
    cap_org, cap_user = mk_org()
    add_call(cap_org); add_call(cap_org)
    check("under daily cap still allowed (2/3)", plan_service.check_can_call(cap_user)[0] is True)
    check("daily count is 2", plan_service.get_org_calls_today(cap_org) == 2)
    add_call(cap_org)  # now 3 == cap
    allowed, reason = plan_service.check_can_call(cap_user)
    check("at daily cap is blocked", allowed is False)
    check("cap reason mentions daily limit", "daily" in (reason or "").lower())
    # A different org is unaffected by this org's volume.
    _, other = mk_org()
    check("other org unaffected by cap", plan_service.check_can_call(other)[0] is True)

    # --- Rate limiter ---------------------------------------------------------
    key = f"t:{uuid.uuid4().hex}"
    allows = [rate_limit.allow(key, limit=2, per_seconds=60) for _ in range(3)]
    check("rate limiter allows up to limit then blocks", allows == [True, True, False])
    check("remaining is 0 after limit hit", rate_limit.remaining(key, 2, 60) == 0)
    rate_limit.reset(key)
    check("reset reopens the window", rate_limit.allow(key, limit=2, per_seconds=60) is True)

    print(f"\n{'ALL PASSED' if not _failures else f'{len(_failures)} FAILURE(S): ' + ', '.join(_failures)}")
    return 1 if _failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
