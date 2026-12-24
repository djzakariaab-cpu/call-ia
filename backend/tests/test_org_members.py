"""Phase 3 checks: invites, accept-into-org, multi-member visibility, role guards.

Runs on a throwaway SQLite DB (no touch to real data).

    python test_org_members.py
"""

import os
import tempfile
import time
import uuid

_TMP_DB = os.path.join(tempfile.gettempdir(), f"members_{uuid.uuid4().hex}.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"
# Test fixtures use fake domains; skip the live MX / disposable-domain checks.
os.environ["REQUIRE_EMAIL_MX"] = "false"
os.environ["BLOCK_DISPOSABLE_EMAILS"] = "false"

from app.db import Organization, OrgInvite, User, db_session  # noqa: E402
from app.services import contact_service, org_service, scoping  # noqa: E402
from app.services.org_service import OrgError  # noqa: E402

_failures: list[str] = []


def check(name, ok):
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        _failures.append(name)


def raises(name, fn):
    try:
        fn()
        check(name, False)
    except OrgError:
        check(name, True)


def make_owner(label):
    now = time.time()
    uid, oid = str(uuid.uuid4()), str(uuid.uuid4())
    with db_session() as db:
        db.add(Organization(id=oid, name=label, owner_user_id=uid, plan="Professional",
                            status="active", created_at=now, updated_at=now))
        db.add(User(id=uid, email=f"owner-{uid[:8]}@m.test", name="Owner", role="client",
                    org_id=oid, org_role="org_owner", plan="Professional", created_at=now))
    return {"id": uid, "org_id": oid, "role": "client", "org_role": "org_owner"}


def main():
    owner = make_owner("Acme")
    scoping.invalidate()

    # Owner seeds a contact in the org.
    contact = contact_service.create_contact({"first_name": "Lead", "phone_number": "+15551110000"}, user_id=owner["id"])

    # Invite + accept a new member.
    inv = org_service.create_invite(owner["org_id"], "teammate@m.test", "org_member", owner["id"])
    check("invite created pending", inv["status"] == "pending")
    with db_session() as db:
        token = db.query(OrgInvite).filter(OrgInvite.id == inv["id"]).first().token

    preview = org_service.get_invite_preview(token)
    check("preview valid", preview["valid"] and preview["org_name"] == "Acme")

    member = org_service.accept_invite(token, "Team Mate", "secret123")
    check("member joined the org", member["org_id"] == owner["org_id"])
    check("member role is org_member", member["org_role"] == "org_member")
    check("member auto-verified", member["email_verified"] and member["phone_verified"])
    check("member inherits org plan", member["plan"] == "Professional")
    scoping.invalidate()

    # THE PAYOFF: the new member sees the org's existing data.
    member_contacts = {c["id"] for c in contact_service.list_contacts(user_id=member["id"], is_admin=False)}
    check("member sees org's contact", contact["id"] in member_contacts)

    # Members list now has 2.
    members = org_service.list_members(owner["org_id"])
    check("org has 2 members", len(members) == 2)

    # Invite guards.
    raises("invite existing email -> error", lambda: org_service.create_invite(owner["org_id"], "teammate@m.test", "org_member", owner["id"]))
    raises("accept already-used token -> error", lambda: org_service.accept_invite(token, "x", "secret123"))
    raises("accept bad token -> error", lambda: org_service.accept_invite("nope", "x", "secret123"))

    # Role guards.
    promoted = org_service.set_member_role(owner["org_id"], member["id"], "org_admin", owner)
    check("owner promotes member -> admin", promoted["org_role"] == "org_admin")

    member_actor = {"id": member["id"], "org_id": owner["org_id"], "role": "client", "org_role": "org_admin"}
    raises("non-owner cannot grant owner", lambda: org_service.set_member_role(owner["org_id"], member["id"], "org_owner", member_actor))
    raises("cannot demote the last owner", lambda: org_service.set_member_role(owner["org_id"], owner["id"], "org_member", owner))
    raises("cannot remove the last owner", lambda: org_service.remove_member(owner["org_id"], owner["id"], owner))

    # Remove the member; their contact stays with the org.
    org_service.remove_member(owner["org_id"], member["id"], owner)
    with db_session() as db:
        check("removed member account deleted", db.get(User, member["id"]) is None)
    still_there = {c["id"] for c in contact_service.list_contacts(user_id=owner["id"], is_admin=False)}
    check("org keeps the contact after removal", contact["id"] in still_there)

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
