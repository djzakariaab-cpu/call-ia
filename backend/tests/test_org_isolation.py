"""Phase 2 multi-tenant isolation check.

Runs against a throwaway SQLite DB (no touch to real data). Seeds two orgs, each
with a contact + campaign, then asserts org-scoped reads/writes never cross the
tenant boundary while platform staff sees everything.

    python test_org_isolation.py
"""

import os
import tempfile
import time
import uuid

# Point at a throwaway DB BEFORE importing app/config (config reads DATABASE_URL
# at import; load_dotenv won't override an already-set env var).
_TMP_DB = os.path.join(tempfile.gettempdir(), f"iso_{uuid.uuid4().hex}.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"

# Importing the services package runs init_db() on the temp DB (via the
# ConversationService singleton) and builds the schema with org_id columns.
from app.db import Contact, Organization, User, db_session  # noqa: E402
from app.services import (  # noqa: E402
    campaign_service,
    contact_service,
    scoping,
)

_failures: list[str] = []


def check(name: str, ok: bool) -> None:
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        _failures.append(name)


def make_org_user(label: str) -> str:
    now = time.time()
    uid, oid = str(uuid.uuid4()), str(uuid.uuid4())
    with db_session() as db:
        db.add(Organization(
            id=oid, name=label, owner_user_id=uid, plan="Free Trial",
            status="active", created_at=now, updated_at=now,
        ))
        db.add(User(
            id=uid, email=f"{label}-{uid[:8]}@iso.test", name=label,
            role="client", org_id=oid, org_role="org_owner", plan="Free Trial",
            created_at=now,
        ))
    return uid


def main() -> int:
    a, b = make_org_user("orgA"), make_org_user("orgB")
    scoping.invalidate()

    ca = contact_service.create_contact({"first_name": "A", "phone_number": "+15550000001"}, user_id=a)
    cb = contact_service.create_contact({"first_name": "B", "phone_number": "+15550000002"}, user_id=b)
    pa = campaign_service.create_campaign("camp A", None, [{"phone_number": "+15550000001"}], user_id=a)
    pb = campaign_service.create_campaign("camp B", None, [{"phone_number": "+15550000002"}], user_id=b)

    # Writes were stamped with the creator's org.
    check("contact A stamped with an org", bool(ca.get("org_id")))
    check("contact A org != contact B org", ca.get("org_id") != cb.get("org_id"))

    # Reads: A sees only A.
    a_contacts = {c["id"] for c in contact_service.list_contacts(user_id=a, is_admin=False)}
    b_contacts = {c["id"] for c in contact_service.list_contacts(user_id=b, is_admin=False)}
    check("A sees own contact", ca["id"] in a_contacts)
    check("A does NOT see B's contact", cb["id"] not in a_contacts)
    check("B does NOT see A's contact", ca["id"] not in b_contacts)

    a_camps = {c["id"] for c in campaign_service.list_campaigns(user_id=a, is_admin=False)}
    check("A sees own campaign", pa["id"] in a_camps)
    check("A does NOT see B's campaign", pb["id"] not in a_camps)

    # Single-resource cross-org access is denied.
    check("A cannot GET B's campaign", campaign_service.get_campaign(pb["id"], user_id=a, is_admin=False) is None)
    check("A cannot update B's contact", contact_service.update_contact(cb["id"], {"status": "x"}, user_id=a, is_admin=False) is None)
    check("A cannot delete B's contact", contact_service.delete_contact(cb["id"], user_id=a, is_admin=False) is False)

    # Platform staff (is_admin=True) sees both orgs.
    everyone = {c["id"] for c in contact_service.list_contacts(user_id=None, is_admin=True)}
    check("platform staff sees A's contact", ca["id"] in everyone)
    check("platform staff sees B's contact", cb["id"] in everyone)

    # owns() helper.
    with db_session() as db:
        cb_row = db.get(Contact, cb["id"])
        check("owns(B-contact, A) is False", scoping.owns(cb_row, a, False) is False)
        check("owns(B-contact, B) is True", scoping.owns(cb_row, b, False) is True)
        check("owns(B-contact, staff) is True", scoping.owns(cb_row, None, True) is True)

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
