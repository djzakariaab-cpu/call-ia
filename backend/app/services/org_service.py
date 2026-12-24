"""Organization (tenant) management: members and invitations — Phase 3.

Membership is single-org: a user belongs to exactly one organization. Invites
bring NEW users into an existing org; accepting one creates an auto-verified
account joined to the org (no personal org, no free trial — invited members are
vouched-for by the org and inherit its plan).
"""

import logging
import secrets
import time
from html import escape as html_escape
import uuid

from werkzeug.security import generate_password_hash

from config import PASSWORD_MIN_LENGTH
from app.db import Organization, OrgInvite, User, db_session
from app.services import mailer, scoping
from app.services.email_validation import EmailValidationError, validate_email_for_signup
from config import APP_NAME, BLOCK_DISPOSABLE_EMAILS, REQUIRE_EMAIL_MX, SERVER_URL

logger = logging.getLogger(__name__)

ORG_ROLES = ("org_member", "org_admin", "org_owner")
_PLATFORM_STAFF = ("admin", "superadmin")
_INVITE_TTL_SECONDS = 7 * 24 * 3600


class OrgError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def _is_staff(actor: dict) -> bool:
    return actor.get("role") in _PLATFORM_STAFF


def _actor_is_owner(actor: dict) -> bool:
    return _is_staff(actor) or actor.get("org_role") == "org_owner"


def _owner_count(db, org_id: str, exclude_user_id: str | None = None) -> int:
    q = db.query(User).filter(User.org_id == org_id, User.org_role == "org_owner")
    if exclude_user_id:
        q = q.filter(User.id != exclude_user_id)
    return q.count()


def _member_dict(u: User) -> dict:
    return {
        "id": u.id,
        "name": u.name,
        "email": u.email,
        "org_role": u.org_role,
        "platform_role": u.role,
        "last_sign_in_at": u.last_sign_in_at,
        "created_at": u.created_at,
    }


# -- Organization ------------------------------------------------------------

def get_org(org_id: str | None) -> dict | None:
    if not org_id:
        return None
    with db_session() as db:
        org = db.get(Organization, org_id)
        return org.to_dict() if org else None


def set_status(org_id: str, status: str) -> dict | None:
    """Suspend or reactivate a tenant (platform-admin action, anti-abuse).

    A suspended org is blocked from placing any outbound call (manual, scheduled
    or campaign) via ``plan_service.check_can_call``. Returns the org dict, or
    None if the org doesn't exist.
    """
    if status not in ("active", "suspended"):
        raise OrgError("Invalid status")
    with db_session() as db:
        org = db.get(Organization, org_id)
        if not org:
            return None
        org.status = status
        org.updated_at = time.time()
        db.flush()
        return org.to_dict()


def set_inbound_enabled(org_id: str, enabled: bool) -> dict | None:
    """Grant/revoke the inbound add-on (Reception/Restaurant/inbound calls).
    Returns the org dict, or None if the org doesn't exist."""
    with db_session() as db:
        org = db.get(Organization, org_id)
        if not org:
            return None
        org.inbound_enabled = 1 if enabled else 0
        org.updated_at = time.time()
        db.flush()
        return org.to_dict()


def update_org(org_id: str, name: str | None) -> dict | None:
    with db_session() as db:
        org = db.get(Organization, org_id)
        if not org:
            return None
        if name is not None and name.strip():
            org.name = name.strip()
            org.updated_at = time.time()
        db.flush()
        return org.to_dict()


# -- Members -----------------------------------------------------------------

def list_members(org_id: str) -> list[dict]:
    with db_session() as db:
        rows = (
            db.query(User)
            .filter(User.org_id == org_id)
            .order_by(User.created_at.asc())
            .all()
        )
        return [_member_dict(u) for u in rows]


def set_member_role(org_id: str, target_user_id: str, new_role: str, actor: dict) -> dict:
    if new_role not in ORG_ROLES:
        raise OrgError("Invalid role")
    with db_session() as db:
        target = db.get(User, target_user_id)
        if not target or target.org_id != org_id:
            raise OrgError("Member not found", 404)
        # Only an owner may grant the owner role or modify an existing owner.
        if (new_role == "org_owner" or target.org_role == "org_owner") and not _actor_is_owner(actor):
            raise OrgError("Only an owner can manage owner roles", 403)
        # Never strip the organization of its last owner.
        if (
            target.org_role == "org_owner"
            and new_role != "org_owner"
            and _owner_count(db, org_id, exclude_user_id=target.id) == 0
        ):
            raise OrgError("The organization must keep at least one owner", 400)
        target.org_role = new_role
        db.flush()
        return _member_dict(target)


def remove_member(org_id: str, target_user_id: str, actor: dict) -> bool:
    """Remove a member from the org. Deletes the account; their org-stamped data
    (contacts, calls, …) stays with the organization."""
    with db_session() as db:
        target = db.get(User, target_user_id)
        if not target or target.org_id != org_id:
            raise OrgError("Member not found", 404)
        if target.org_role == "org_owner":
            if not _actor_is_owner(actor):
                raise OrgError("Only an owner can remove an owner", 403)
            if _owner_count(db, org_id, exclude_user_id=target.id) == 0:
                raise OrgError("The organization must keep at least one owner", 400)
        db.delete(target)
    scoping.invalidate(target_user_id)
    return True


# -- Invites -----------------------------------------------------------------

def create_invite(
    org_id: str, email: str, org_role: str, invited_by: str, base_url: str | None = None
) -> dict:
    if org_role not in ORG_ROLES:
        raise OrgError("Invalid role")
    if org_role == "org_owner":
        # Don't invite straight to owner; invite as admin, then promote.
        org_role = "org_admin"
    try:
        email = validate_email_for_signup(
            email, block_disposable=BLOCK_DISPOSABLE_EMAILS, require_mx=REQUIRE_EMAIL_MX
        )
    except EmailValidationError as exc:
        raise OrgError(exc.message, exc.status)

    # Seat cap by plan: members + pending invites can't exceed the org's limit.
    from app.services import plan_service

    seat_limit = plan_service.team_seat_limit_for_org(org_id)
    if seat_limit is not None:
        with db_session() as db:
            members = (
                db.query(User).filter(User.org_id == org_id).count()
            )
            pending = (
                db.query(OrgInvite)
                .filter(
                    OrgInvite.org_id == org_id,
                    OrgInvite.status == "pending",
                    OrgInvite.expires_at > time.time(),
                )
                .count()
            )
        if members + pending >= seat_limit:
            raise OrgError(
                f"Your plan includes {seat_limit} seat"
                f"{'s' if seat_limit != 1 else ''}. Upgrade to invite more teammates.",
                403,
            )

    # Invites are revocable, so the seat cap alone doesn't stop mass mailing.
    from app.services import rate_limit

    if not rate_limit.allow(f"invite:org:{org_id}", 20, 86400):
        raise OrgError("Too many invitations today. Please try again tomorrow.", 429)

    now = time.time()
    token = secrets.token_urlsafe(32)
    with db_session() as db:
        if db.query(User).filter(User.email == email).first():
            raise OrgError("That email already has an account.", 409)
        # Supersede any prior pending invite for the same email in this org.
        db.query(OrgInvite).filter(
            OrgInvite.org_id == org_id,
            OrgInvite.email == email,
            OrgInvite.status == "pending",
        ).update({"status": "revoked"})
        invite = OrgInvite(
            id=str(uuid.uuid4()),
            org_id=org_id,
            email=email,
            org_role=org_role,
            token=token,
            invited_by=invited_by,
            status="pending",
            created_at=now,
            expires_at=now + _INVITE_TTL_SECONDS,
        )
        db.add(invite)
        org = db.get(Organization, org_id)
        org_name = org.name if org else "your team"
        db.flush()
        data = invite.to_dict()

    link = _invite_link(base_url, token)
    _send_invite_email(email, org_name, org_role, link)
    # Returned so the inviter can copy/share the link directly (essential when
    # SMTP isn't configured — the email won't have gone out).
    data["accept_link"] = link
    data["email_sent"] = mailer.is_configured()
    return data


def list_invites(org_id: str) -> list[dict]:
    with db_session() as db:
        rows = (
            db.query(OrgInvite)
            .filter(OrgInvite.org_id == org_id, OrgInvite.status == "pending")
            .order_by(OrgInvite.created_at.desc())
            .all()
        )
        return [i.to_dict() for i in rows]


def revoke_invite(org_id: str, invite_id: str) -> bool:
    with db_session() as db:
        inv = db.get(OrgInvite, invite_id)
        if not inv or inv.org_id != org_id:
            return False
        inv.status = "revoked"
        return True


def get_invite_preview(token: str) -> dict | None:
    """Public preview shown on the accept page (no auth)."""
    with db_session() as db:
        inv = db.query(OrgInvite).filter(OrgInvite.token == token).first()
        if not inv:
            return None
        org = db.get(Organization, inv.org_id)
        expired = (inv.expires_at or 0) <= time.time()
        return {
            "email": inv.email,
            "org_role": inv.org_role,
            "org_name": org.name if org else None,
            "status": inv.status,
            "expired": expired,
            "valid": inv.status == "pending" and not expired,
        }


def accept_invite(token: str, name: str | None, password: str | None, phone: str | None = None) -> dict:
    """Create the invited member's account, joined to the org. Returns the user
    dict (the route then mints a login token)."""
    if not password or len(password) < PASSWORD_MIN_LENGTH:
        raise OrgError("Password must be at least 8 characters", 400)
    now = time.time()
    with db_session() as db:
        inv = db.query(OrgInvite).filter(OrgInvite.token == token).first()
        if not inv:
            raise OrgError("Invalid invitation.", 404)
        if inv.status != "pending":
            raise OrgError("This invitation is no longer valid.", 410)
        if (inv.expires_at or 0) <= now:
            raise OrgError("This invitation has expired.", 410)
        if db.query(User).filter(User.email == inv.email).first():
            raise OrgError("That email already has an account. Please sign in.", 409)
        org = db.get(Organization, inv.org_id)
        if not org:
            raise OrgError("That organization no longer exists.", 410)

        user = User(
            id=str(uuid.uuid4()),
            email=inv.email,
            password_hash=generate_password_hash(password),
            name=(name or inv.email).strip() or inv.email,
            role="client",
            org_id=inv.org_id,
            org_role=inv.org_role,
            # Inherit the org's plan; Phase 5 unifies metering to the org.
            plan=org.plan,
            created_at=now,
            last_sign_in_at=now,
            # The invite link was emailed to this address → control is proven,
            # so invited members are auto-verified (and pay nothing themselves).
            email_verified=1,
            phone_verified=1,
            phone_number=phone or None,
        )
        db.add(user)
        inv.status = "accepted"
        inv.accepted_at = now
        inv.accepted_user_id = user.id
        db.flush()
        return user.to_dict()


def _invite_link(base_url: str | None, token: str) -> str:
    base = (SERVER_URL or base_url or "").rstrip("/")
    return f"{base}/accept-invite/{token}" if base else f"/accept-invite/{token}"


def _send_invite_email(email: str, org_name: str, org_role: str, link: str) -> None:
    role_label = org_role.replace("org_", "")
    subject = f"You're invited to join {org_name} on {APP_NAME}"
    body = (
        f"You've been invited to join {org_name} on {APP_NAME} as {role_label}.\n\n"
        f"Accept your invitation:\n{link}\n\n"
        f"This link expires in 7 days."
    )
    html = (
        f"<p>You've been invited to join <b>{html_escape(org_name)}</b> on {APP_NAME} "
        f"as {role_label}.</p>"
        f'<p><a href="{link}">Accept your invitation</a></p>'
        f'<p style="color:#94a3b8;font-size:12px">This link expires in 7 days.</p>'
    )
    if not mailer.send_email(email, subject, body, html):
        logger.warning("Invite email not sent (SMTP off). Link for %s: %s", email, link)
