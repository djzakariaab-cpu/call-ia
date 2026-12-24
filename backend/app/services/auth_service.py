"""Authentication: local users, password hashing, signed tokens.

Replaces Supabase auth. Passwords are hashed with Werkzeug; tokens are signed
with itsdangerous (both ship with Flask, so no extra dependencies). The token
is a stateless, time-limited signed blob containing the user id.
"""

import logging
from html import escape as html_escape
import secrets
import time
import uuid

from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

from config import EMAIL_CODE_MAX_TRIES, EMAIL_CODE_MAX_TRIES_PER_DAY, PASSWORD_MIN_LENGTH
from app.db import Organization, User, db_session
from app.services import mailer, phone_verify_service
from app.services.email_validation import EmailValidationError, validate_email_for_signup
from app.services.plan_service import normalize_plan
from config import (
    APP_NAME,
    BLOCK_DISPOSABLE_EMAILS,
    OWNER_EMAIL,
    REQUIRE_EMAIL_MX,
    REQUIRE_EMAIL_VERIFICATION,
    REQUIRE_PHONE_VERIFICATION,
    RESET_TOKEN_TTL_SECONDS,
    SECRET_KEY,
    SERVER_URL,
    TOKEN_TTL_SECONDS,
    VERIFICATION_CODE_TTL_SECONDS,
    VERIFICATION_RESEND_COOLDOWN_SECONDS,
)

logger = logging.getLogger(__name__)

_TRIAL_DAYS = 14


class AuthError(Exception):
    """Raised for auth failures; carries an HTTP status code."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


class AuthService:
    def __init__(self):
        self._serializer = URLSafeTimedSerializer(SECRET_KEY, salt="auth-token")
        self._reset_serializer = URLSafeTimedSerializer(SECRET_KEY, salt="password-reset")

    # -- Tokens ----------------------------------------------------------------

    def create_token(self, user_id: str) -> str:
        """Mint a token stamped with the user's current token_version, so it can
        be revoked en masse by bumping that version."""
        with db_session() as db:
            user = db.get(User, user_id)
            version = (user.token_version or 0) if user else 0
        return self._serializer.dumps({"uid": user_id, "v": version})

    def verify_token(self, token: str) -> str | None:
        """Return the user id for a valid, non-revoked token, else None."""
        try:
            data = self._serializer.loads(token, max_age=TOKEN_TTL_SECONDS)
        except (BadSignature, SignatureExpired):
            return None
        uid = data.get("uid")
        if not uid:
            return None
        # Revocation check: the token's version must match the user's current one.
        with db_session() as db:
            user = db.get(User, uid)
            if not user or data.get("v", 0) != (user.token_version or 0):
                return None
        return uid

    def revoke_tokens(self, user_id: str) -> None:
        """Invalidate every existing token for a user (sign out everywhere)."""
        with db_session() as db:
            user = db.get(User, user_id)
            if user:
                user.token_version = (user.token_version or 0) + 1

    # -- Users -----------------------------------------------------------------

    def register(
        self,
        email: str,
        password: str,
        name: str = "",
        plan: str | None = None,
        phone: str | None = None,
    ) -> dict:
        if not password:
            raise AuthError("Email and password are required", 400)
        if len(password) < PASSWORD_MIN_LENGTH:
            raise AuthError("Password must be at least 8 characters", 400)

        # Reject disposable/temp-mail domains and dead domains before we create
        # anything (the main defense against free-trial farming).
        try:
            email = validate_email_for_signup(
                email,
                block_disposable=BLOCK_DISPOSABLE_EMAILS,
                require_mx=REQUIRE_EMAIL_MX,
            )
        except EmailValidationError as exc:
            raise AuthError(exc.message, exc.status)

        from app.services import phone_service  # lazy: singleton not ready at import

        now = time.time()
        pending_email: str | None = None
        pending_name = ""
        pending_phone: str | None = None
        code: str | None = None
        with db_session() as db:
            existing = db.query(User).filter(User.email == email).first()
            if existing:
                raise AuthError("An account with this email already exists", 409)

            # Only the configured owner email becomes the superadmin; everyone
            # else is a client. (The old "first account is admin" rule silently
            # handed admin to whoever registered first on a fresh DB.) The owner
            # is auto-verified so the platform can never be locked out.
            is_owner = bool(OWNER_EMAIL) and email == OWNER_EMAIL.strip().lower()
            require_email_verify = REQUIRE_EMAIL_VERIFICATION and not is_owner
            require_phone_verify = REQUIRE_PHONE_VERIFICATION and not is_owner

            # Phone is required when SMS verification is on (except the owner).
            formatted_phone: str | None = None
            if phone and str(phone).strip():
                if not phone_service.is_valid_phone_number(phone):
                    raise AuthError("Please enter a valid phone number.", 400)
                formatted_phone = phone_service.format_phone_number(phone)
                # Refuse BEFORE creating the account: SMS-pumping bots sign up
                # with numbers in high-cost countries.
                if require_phone_verify and not phone_verify_service.is_allowed_region(formatted_phone):
                    raise AuthError(phone_verify_service.COUNTRY_NOT_SUPPORTED, 400)
            elif require_phone_verify:
                raise AuthError("A valid phone number is required.", 400)

            user = User(
                id=str(uuid.uuid4()),
                email=email,
                password_hash=generate_password_hash(password),
                name=name or email,
                role="superadmin" if is_owner else "client",
                # Self-signup ALWAYS starts on the Free Trial. Never trust a
                # client-submitted plan — paid tiers are granted only via the
                # Admin Panel (or a real checkout once payments are wired),
                # otherwise anyone could self-assign Enterprise for free.
                plan="Free Trial",
                created_at=now,
                last_sign_in_at=now,
                trial_start_date=now,
                trial_end_date=now + _TRIAL_DAYS * 24 * 3600,
                email_verified=0 if require_email_verify else 1,
                phone_number=formatted_phone,
                phone_verified=0 if require_phone_verify else 1,
            )
            if require_email_verify:
                code = self._issue_code(user)
                pending_email, pending_name = user.email, user.name
            if require_phone_verify:
                pending_phone = formatted_phone
            db.add(user)
            db.flush()

            # Every new account owns a personal organization (the tenant). Nothing
            # reads org scoping yet (Phase 1), but creating it now keeps new users
            # from being orphaned before the org-scoping phase lands.
            org = Organization(
                id=str(uuid.uuid4()),
                name=user.name or user.email,
                owner_user_id=user.id,
                plan=user.plan,
                trial_start_date=user.trial_start_date,
                trial_end_date=user.trial_end_date,
                status="active",
                created_at=now,
                updated_at=now,
            )
            db.add(org)
            user.org_id = org.id
            user.org_role = "org_owner"
            db.flush()
            data = user.to_dict()

        # Send the codes outside the DB transaction (SMTP / Twilio can be slow).
        if code and pending_email:
            self._send_code_email(pending_email, pending_name, code)
        # Texts cost money, so the SMS waits until the email is confirmed (see
        # verify_code): signups with fake emails must never trigger one.
        if pending_phone and not code:
            self._send_signup_sms(pending_phone)

        token = self.create_token(data["id"])
        verification_required = bool(code) or bool(pending_phone)
        return {"user": data, "token": token, "verification_required": verification_required}

    @staticmethod
    def _send_signup_sms(phone: str) -> bool:
        """Best-effort first SMS code; the verify page has a resend button."""
        res = phone_verify_service.start_verification(phone)
        if not res.get("success"):
            logger.warning("Could not send signup SMS to %s: %s", phone, res.get("error"))
        return bool(res.get("success"))

    # -- Email verification ----------------------------------------------------

    @staticmethod
    def _new_code() -> str:
        return f"{secrets.randbelow(1_000_000):06d}"

    def _issue_code(self, user: User) -> str:
        """Generate a fresh code on the user row (caller commits). Returns it."""
        code = self._new_code()
        user.verification_code_hash = generate_password_hash(code)
        user.verification_code_expires = time.time() + VERIFICATION_CODE_TTL_SECONDS
        user.verification_sent_at = time.time()
        return code

    def _send_code_email(self, to: str, name: str, code: str) -> None:
        minutes = VERIFICATION_CODE_TTL_SECONDS // 60
        subject = f"Your {APP_NAME} verification code: {code}"
        body = (
            f"Hi {name},\n\n"
            f"Your {APP_NAME} verification code is: {code}\n\n"
            f"Enter it in the app to activate your account. "
            f"It expires in {minutes} minutes.\n\n"
            f"If you didn't create an account, you can ignore this email."
        )
        html = (
            f"<div style=\"font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:480px;"
            f"margin:auto;color:#0f172a\">"
            f"<h2 style=\"color:#4f46e5\">{APP_NAME}</h2>"
            f"<p>Hi {html_escape(name)},</p>"
            f"<p>Your verification code is:</p>"
            f"<p style=\"font-size:32px;font-weight:700;letter-spacing:8px;"
            f"background:#eef2ff;padding:16px 0;text-align:center;border-radius:12px\">{code}</p>"
            f"<p style=\"color:#64748b\">Enter it in the app to activate your account. "
            f"It expires in {minutes} minutes.</p>"
            f"<p style=\"color:#94a3b8;font-size:12px\">If you didn't create an account, "
            f"you can ignore this email.</p></div>"
        )
        sent = mailer.send_email(to, subject, body, html)
        if not sent:
            # Dev fallback: no SMTP configured (or send failed) — log the code so
            # the flow is still testable locally. Never do this in production.
            logger.warning("Verification code for %s (email not sent): %s", to, code)

    def verify_code(self, user_id: str, code: str) -> dict:
        """Confirm the email code, then text the phone code. The returned user
        also carries `sms_sent` (True/False) when a text was attempted."""
        from app.services import rate_limit

        code = (code or "").strip()
        # Six digits can be guessed: a few tries per code, and a daily ceiling so
        # requesting fresh codes doesn't buy unlimited guesses.
        tries, daily = f"emailcode:{user_id}", f"emailcode:day:{user_id}"
        phone = None
        with db_session() as db:
            user = db.get(User, user_id)
            if not user:
                raise AuthError("User not found", 404)
            if user.email_verified:
                return user.to_dict()
            if not user.verification_code_hash or not user.verification_code_expires:
                raise AuthError("No verification in progress — request a new code.", 400)
            if (rate_limit.remaining(tries, EMAIL_CODE_MAX_TRIES, VERIFICATION_CODE_TTL_SECONDS) <= 0
                    or rate_limit.remaining(daily, EMAIL_CODE_MAX_TRIES_PER_DAY, 86400) <= 0):
                raise AuthError("Too many incorrect codes — request a new one, or try again tomorrow.", 429)
            if time.time() > user.verification_code_expires:
                raise AuthError("This code has expired — request a new one.", 400)
            if not check_password_hash(user.verification_code_hash, code):
                rate_limit.record(tries)
                rate_limit.record(daily)
                raise AuthError("Incorrect code. Please check and try again.", 400)
            user.email_verified = 1
            user.verification_code_hash = None
            user.verification_code_expires = None
            if not user.phone_verified:
                phone = user.phone_number
            db.flush()
            data = user.to_dict()
        if phone:
            data["sms_sent"] = self._send_signup_sms(phone)
        return data

    def resend_verification(self, user_id: str) -> dict:
        from app.services import rate_limit

        pending_email = pending_name = code = None
        with db_session() as db:
            user = db.get(User, user_id)
            if not user:
                raise AuthError("User not found", 404)
            if user.email_verified:
                raise AuthError("Your email is already verified.", 400)
            last = user.verification_sent_at or 0
            elapsed = time.time() - last
            if elapsed < VERIFICATION_RESEND_COOLDOWN_SECONDS:
                wait = int(VERIFICATION_RESEND_COOLDOWN_SECONDS - elapsed)
                raise AuthError(f"Please wait {wait}s before requesting another code.", 429)
            code = self._issue_code(user)
            pending_email, pending_name = user.email, user.name
        rate_limit.reset(f"emailcode:{user_id}")
        self._send_code_email(pending_email, pending_name, code)
        return {"success": True}

    # -- Phone (SMS) verification via Twilio Verify ----------------------------

    @staticmethod
    def _mask_phone(phone: str) -> str:
        phone = phone or ""
        return f"••• ••• {phone[-4:]}" if len(phone) >= 4 else phone

    def start_phone_verification(self, user_id: str, phone: str | None = None) -> dict:
        """Send (or resend) an SMS code. An optional `phone` updates the number
        on file first (lets the user fix a typo)."""
        from app.services import phone_service  # lazy: singleton not ready at import

        with db_session() as db:
            user = db.get(User, user_id)
            if not user:
                raise AuthError("User not found", 404)
            if user.phone_verified:
                raise AuthError("Your phone number is already verified.", 400)
            if REQUIRE_EMAIL_VERIFICATION and not user.email_verified:
                raise AuthError("Please confirm your email first — then we'll text your code.", 403)
            if phone and str(phone).strip():
                if not phone_service.is_valid_phone_number(phone):
                    raise AuthError("Please enter a valid phone number.", 400)
                new_phone = phone_service.format_phone_number(phone)
                if not phone_verify_service.is_allowed_region(new_phone):
                    raise AuthError(phone_verify_service.COUNTRY_NOT_SUPPORTED, 400)
                user.phone_number = new_phone
            to = user.phone_number
            db.flush()
        if not to:
            raise AuthError("No phone number on file — add one to get a code.", 400)

        res = phone_verify_service.start_verification(to)
        if not res.get("success"):
            raise AuthError(res.get("error", "Could not send the SMS code."), 429 if res.get("refused") else 502)
        return {"success": True, "to": self._mask_phone(to)}

    def verify_phone_code(self, user_id: str, code: str) -> dict:
        code = (code or "").strip()
        with db_session() as db:
            user = db.get(User, user_id)
            if not user:
                raise AuthError("User not found", 404)
            if user.phone_verified:
                return user.to_dict()
            to = user.phone_number
        if not to:
            raise AuthError("No phone number on file.", 400)

        res = phone_verify_service.check_verification(to, code)
        if not res.get("success"):
            raise AuthError(res.get("error", "Verification failed — try again."), 502)
        if res.get("status") != "approved":
            raise AuthError("Incorrect or expired code. Please try again.", 400)

        with db_session() as db:
            user = db.get(User, user_id)
            user.phone_verified = 1
            db.flush()
            return user.to_dict()

    def authenticate(self, email: str, password: str) -> dict:
        email = (email or "").strip().lower()
        with db_session() as db:
            user = db.query(User).filter(User.email == email).first()
            if not user or not check_password_hash(user.password_hash, password):
                raise AuthError("Invalid email or password", 401)
            user.last_sign_in_at = time.time()
            db.flush()
            data = user.to_dict()
        token = self.create_token(data["id"])
        return {"user": data, "token": token}

    def get_user(self, user_id: str) -> dict | None:
        with db_session() as db:
            user = db.get(User, user_id)
            return user.to_dict() if user else None

    def update_profile(
        self, user_id: str, name: str | None = None, avatar: str | None = None
    ) -> dict | None:
        """Update the user's own profile (display name / avatar data URL)."""
        with db_session() as db:
            user = db.get(User, user_id)
            if not user:
                return None
            if name is not None:
                name = name.strip()
                if len(name) < 2:
                    raise AuthError("Name must be at least 2 characters", 400)
                user.name = name
            if avatar is not None:
                # Either a data URL from the uploader or "" to remove it.
                if avatar and not avatar.startswith("data:image/"):
                    raise AuthError("Avatar must be an image", 400)
                if len(avatar) > 500_000:
                    raise AuthError("Avatar image is too large (max ~350KB)", 400)
                user.avatar = avatar or None
            db.flush()
            return user.to_dict()

    def change_password(self, user_id: str, current: str, new: str) -> str:
        """Change the password, revoke other sessions, and return a fresh token
        for the current session (so the caller isn't logged out)."""
        if not new or len(new) < PASSWORD_MIN_LENGTH:
            raise AuthError("New password must be at least 8 characters", 400)
        with db_session() as db:
            user = db.get(User, user_id)
            if not user:
                raise AuthError("User not found", 404)
            if not check_password_hash(user.password_hash, current or ""):
                raise AuthError("Current password is incorrect", 401)
            user.password_hash = generate_password_hash(new)
            user.token_version = (user.token_version or 0) + 1
        return self.create_token(user_id)

    # -- Password reset --------------------------------------------------------

    def request_password_reset(self, email: str, base_url: str | None = None) -> None:
        """Email a reset link if the account exists. Always silent — never reveals
        whether an email is registered."""
        email = (email or "").strip().lower()
        if not email:
            return
        with db_session() as db:
            user = db.query(User).filter(User.email == email).first()
            if not user:
                logger.info("Password reset requested for unknown email %s", email)
                return
            name, uid, tv = user.name or email, user.id, (user.token_version or 0)

        # tv = token_version: a reset bumps it, so each link works only once.
        token = self._reset_serializer.dumps({"uid": uid, "tv": tv})
        # Never build the link from request headers (Origin/Host are attacker-
        # controlled → reset-link poisoning). Use the configured public URL.
        base = (SERVER_URL or base_url or "").rstrip("/")
        link = (
            f"{base}/reset-password?token={token}"
            if base
            else f"/reset-password?token={token}"
        )
        subject = f"Reset your {APP_NAME} password"
        body = (
            f"Hi {name},\n\nWe received a request to reset your {APP_NAME} password.\n"
            f"Reset it here (valid 1 hour):\n{link}\n\n"
            f"If you didn't request this, you can ignore this email."
        )
        html = (
            f"<p>Hi {html_escape(name)},</p><p>We received a request to reset your {APP_NAME} "
            f"password.</p><p><a href=\"{link}\">Reset your password</a> "
            f"(valid 1 hour).</p>"
            f'<p style="color:#94a3b8;font-size:12px">If you didn\'t request this, '
            f"ignore this email.</p>"
        )
        if not mailer.send_email(email, subject, body, html):
            logger.warning("Reset email not sent (SMTP off). Link for %s: %s", email, link)

    def reset_password(self, token: str, new_password: str) -> None:
        if not new_password or len(new_password) < PASSWORD_MIN_LENGTH:
            raise AuthError("New password must be at least 8 characters", 400)
        try:
            data = self._reset_serializer.loads(token, max_age=RESET_TOKEN_TTL_SECONDS)
        except SignatureExpired:
            raise AuthError("This reset link has expired. Request a new one.", 410)
        except BadSignature:
            raise AuthError("Invalid reset link.", 400)
        with db_session() as db:
            user = db.get(User, data.get("uid"))
            if not user:
                raise AuthError("Invalid reset link.", 400)
            if data.get("tv") != (user.token_version or 0):
                raise AuthError("This reset link has already been used. Request a new one.", 410)
            user.password_hash = generate_password_hash(new_password)
            # A reset implies possible compromise — revoke every existing session.
            user.token_version = (user.token_version or 0) + 1

    # -- Admin -----------------------------------------------------------------

    def list_users(self) -> list[dict]:
        with db_session() as db:
            users = db.query(User).order_by(User.created_at.desc()).all()
            return [u.to_dict() for u in users]

    def set_role(self, email: str, role: str) -> dict | None:
        email = (email or "").strip().lower()
        with db_session() as db:
            user = db.query(User).filter(User.email == email).first()
            if not user:
                return None
            user.role = role
            db.flush()
            return user.to_dict()

    def set_role_by_id(self, user_id: str, role: str) -> dict | None:
        """Change a user's role (admin <-> client).

        The superadmin (owner) is immutable via the API, and the last
        admin-tier account can never be demoted.
        """
        if role not in ("admin", "client"):
            raise AuthError("Role must be 'admin' or 'client'", 400)
        with db_session() as db:
            user = db.get(User, user_id)
            if not user:
                return None
            if user.role == "superadmin":
                raise AuthError("The superadmin (owner) account's role cannot be changed.", 403)
            if user.role == "admin" and role == "client":
                admins = (
                    db.query(User).filter(User.role.in_(("admin", "superadmin"))).count()
                )
                if admins <= 1:
                    raise AuthError(
                        "Cannot demote the last admin — promote someone else first.",
                        409,
                    )
            user.role = role
            db.flush()
            return user.to_dict()

    def delete_user(self, user_id: str, actor: dict) -> bool:
        """Delete a user account. The owner can't be deleted, you can't delete
        yourself here, and only the owner may delete an admin. The user's
        org-stamped data (contacts, calls, …) stays with the organization."""
        if user_id == actor.get("id"):
            raise AuthError("You can't delete your own account from here.", 400)
        with db_session() as db:
            user = db.get(User, user_id)
            if not user:
                return False
            if user.role == "superadmin":
                raise AuthError("The owner account can't be deleted.", 403)
            if user.role == "admin" and actor.get("role") != "superadmin":
                raise AuthError("Only the owner can delete an admin.", 403)
            db.delete(user)
        return True

    def set_plan(self, user_id: str, plan: str) -> dict | None:
        """Change the plan for a user's organization (the billable tenant).

        Plan now lives on the org; this updates `org.plan` and keeps every
        member's displayed `user.plan` in sync so the UI stays consistent.
        """
        canonical = normalize_plan(plan)
        with db_session() as db:
            user = db.get(User, user_id)
            if not user:
                return None
            user.plan = canonical
            org_id = user.org_id
            if org_id:
                org = db.get(Organization, org_id)
                if org:
                    org.plan = canonical
                    org.updated_at = time.time()
                # Sync the other members' displayed plan to the org's.
                db.query(User).filter(
                    User.org_id == org_id, User.id != user_id
                ).update({"plan": canonical}, synchronize_session=False)
            db.flush()
            return user.to_dict()
