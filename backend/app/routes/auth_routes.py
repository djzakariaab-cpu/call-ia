"""Authentication routes and the require_auth decorator.

Replaces Supabase auth. The frontend stores the returned token and sends it as
`Authorization: Bearer <token>` on subsequent requests.
"""

import functools
import logging

from flask import Blueprint, g, jsonify, request

from app.services import auth_service, rate_limit
from app.services.auth_service import AuthError
from config import (
    LOGIN_WINDOW_SECONDS, LOGIN_MAX_ATTEMPTS, LOGIN_IP_MAX_ATTEMPTS,
    FORGOT_WINDOW_SECONDS, FORGOT_MAX,
    REGISTER_IP_MAX_PER_HOUR, REGISTER_GLOBAL_MAX_PER_HOUR,
    SMS_ALLOWED_REGIONS, TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY,
)

logger = logging.getLogger(__name__)

auth_blueprint = Blueprint("auth", __name__, url_prefix="/api/auth")


def _client_ip() -> str:
    """Best-effort real client IP (behind the Cloudflare tunnel, remote_addr is
    127.0.0.1 — CF-Connecting-IP carries the real caller)."""
    return (
        request.headers.get("CF-Connecting-IP")
        or request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        or request.remote_addr
        or "?"
    )


def require_auth(fn):
    """Reject requests without a valid Bearer token; sets g.user_id / g.user."""

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        header = request.headers.get("Authorization", "")
        token = header[7:] if header.startswith("Bearer ") else None
        user_id = auth_service.verify_token(token) if token else None
        if not user_id:
            return jsonify({"success": False, "error": "Authentication required"}), 401
        g.user_id = user_id
        g.user = auth_service.get_user(user_id)
        if not g.user:
            return jsonify({"success": False, "error": "User not found"}), 401
        return fn(*args, **kwargs)

    return wrapper


# superadmin is the owner tier: everything an admin can do, plus role management.
ADMIN_ROLES = ("admin", "superadmin")


def require_admin(fn):
    """Like require_auth, but also requires an admin-tier role."""

    @functools.wraps(fn)
    @require_auth
    def wrapper(*args, **kwargs):
        if g.user.get("role") not in ADMIN_ROLES:
            return jsonify({"success": False, "error": "Admin access required"}), 403
        return fn(*args, **kwargs)

    return wrapper


def require_superadmin(fn):
    """Owner-only actions (granting/removing admin)."""

    @functools.wraps(fn)
    @require_auth
    def wrapper(*args, **kwargs):
        if g.user.get("role") != "superadmin":
            return jsonify(
                {"success": False, "error": "Only the superadmin can manage roles"}
            ), 403
        return fn(*args, **kwargs)

    return wrapper


# Organization (tenant) role hierarchy. Higher rank = more capability within an org.
ORG_ROLE_RANK = {"org_member": 1, "org_admin": 2, "org_owner": 3}


def require_org_role(minimum: str):
    """Require at least `minimum` org role on the caller's own org.

    Platform staff (admin/superadmin) always pass. Used to gate org-management
    actions (invites, member roles) on top of `require_auth`.
    """
    need = ORG_ROLE_RANK.get(minimum, 99)

    def decorator(fn):
        @functools.wraps(fn)
        @require_auth
        def wrapper(*args, **kwargs):
            if g.user.get("role") in ADMIN_ROLES:
                return fn(*args, **kwargs)
            if ORG_ROLE_RANK.get(g.user.get("org_role"), 0) < need:
                return jsonify(
                    {"success": False, "error": "Insufficient organization role"}
                ), 403
            return fn(*args, **kwargs)

        return wrapper

    return decorator


def _turnstile_ok(token: str | None, ip: str) -> bool:
    """Verify a Cloudflare Turnstile token. Always True when not configured."""
    if not TURNSTILE_SECRET_KEY:
        return True
    if not token:
        return False
    try:
        import requests

        r = requests.post(
            "https://challenges.cloudflare.com/turnstile/v0/siteverify",
            data={"secret": TURNSTILE_SECRET_KEY, "response": token, "remoteip": ip},
            timeout=10,
        )
        return bool(r.json().get("success"))
    except Exception:
        logger.exception("Turnstile verification failed")
        return False  # fail closed: a broken check must not reopen the hole


@auth_blueprint.route("/signup-config", methods=["GET"])
def signup_config():
    """Public: what the signup form needs (CAPTCHA site key, SMS countries)."""
    return jsonify({
        "success": True,
        "turnstile_site_key": TURNSTILE_SITE_KEY if TURNSTILE_SECRET_KEY else "",
        "sms_regions": sorted(SMS_ALLOWED_REGIONS),
    })


@auth_blueprint.route("/register", methods=["POST"])
def register():
    data = request.get_json(silent=True) or {}
    ip = _client_ip()
    # Throttle signups (2026-12-22 SMS-pumping attack: 23 bot signups in 35 min).
    # Per-IP stops a single box; the global cap is a circuit breaker for botnets.
    if not rate_limit.allow(f"register:ip:{ip}", REGISTER_IP_MAX_PER_HOUR, 3600):
        logger.warning("Signup throttled for IP %s (country %s)", ip, request.headers.get("CF-IPCountry", "?"))
        return jsonify({"success": False, "error": "Too many sign-ups from your network — please try again later."}), 429
    if not rate_limit.allow("register:global", REGISTER_GLOBAL_MAX_PER_HOUR, 3600):
        logger.error("GLOBAL signup cap hit — possible bot attack (last IP %s)", ip)
        return jsonify({"success": False, "error": "Sign-ups are temporarily paused — please try again later."}), 429
    if not _turnstile_ok(data.get("captchaToken"), ip):
        return jsonify({"success": False, "error": "Please complete the security check.", "code": "captcha_failed"}), 400
    logger.info("Signup attempt from IP %s (country %s) email=%s phone=%s", ip,
                request.headers.get("CF-IPCountry", "?"), data.get("email"), data.get("phone"))
    try:
        result = auth_service.register(
            email=data.get("email"),
            password=data.get("password"),
            name=data.get("name", ""),
            plan=data.get("plan"),
            phone=data.get("phone"),
        )
        return jsonify({"success": True, **result}), 201
    except AuthError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status


@auth_blueprint.route("/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    ekey = f"login:e:{email}"
    ikey = f"login:ip:{_client_ip()}"

    # Gate before attempting: too many recent FAILURES (per email or per IP) →
    # back off. Successful logins don't count, and a success clears the email key.
    if (
        rate_limit.remaining(ekey, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS) <= 0
        or rate_limit.remaining(ikey, LOGIN_IP_MAX_ATTEMPTS, LOGIN_WINDOW_SECONDS) <= 0
    ):
        return jsonify({
            "success": False,
            "error": "Too many login attempts. Please wait a few minutes and try again.",
        }), 429

    try:
        result = auth_service.authenticate(data.get("email"), data.get("password"))
        rate_limit.reset(ekey)  # legit login → forgive earlier typos
        return jsonify({"success": True, **result})
    except AuthError as exc:
        rate_limit.record(ekey)
        rate_limit.record(ikey)
        return jsonify({"success": False, "error": exc.message}), exc.status


@auth_blueprint.route("/me", methods=["GET"])
@require_auth
def me():
    return jsonify({"success": True, "user": g.user})


@auth_blueprint.route("/me", methods=["PUT", "PATCH"])
@require_auth
def update_me():
    """Update own profile. Body: { name?, avatar? } (avatar: image data URL or '')."""
    data = request.get_json(silent=True) or {}
    try:
        user = auth_service.update_profile(
            g.user_id,
            name=data.get("name") if "name" in data else None,
            avatar=data.get("avatar") if "avatar" in data else None,
        )
        if not user:
            return jsonify({"success": False, "error": "User not found"}), 404
        return jsonify({"success": True, "user": user})
    except AuthError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status


@auth_blueprint.route("/password", methods=["POST"])
@require_auth
def change_password():
    """Change own password. Body: { currentPassword, newPassword }."""
    data = request.get_json(silent=True) or {}
    try:
        token = auth_service.change_password(
            g.user_id, data.get("currentPassword"), data.get("newPassword")
        )
        # Other sessions are revoked; hand back a fresh token for this one.
        return jsonify({"success": True, "token": token})
    except AuthError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status


@auth_blueprint.route("/logout-all", methods=["POST"])
@require_auth
def logout_all():
    """Sign out everywhere: revoke all of this user's tokens."""
    auth_service.revoke_tokens(g.user_id)
    return jsonify({"success": True})


@auth_blueprint.route("/verify-email", methods=["POST"])
@require_auth
def verify_email():
    """Confirm the emailed 6-digit code. Body: { code }."""
    data = request.get_json(silent=True) or {}
    try:
        user = auth_service.verify_code(g.user_id, data.get("code"))
        sms_sent = user.pop("sms_sent", None)
        return jsonify({"success": True, "user": user, "sms_sent": sms_sent})
    except AuthError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status


@auth_blueprint.route("/resend-verification", methods=["POST"])
@require_auth
def resend_verification():
    """Email a fresh verification code (rate-limited)."""
    try:
        auth_service.resend_verification(g.user_id)
        return jsonify({"success": True, "message": "A new code is on its way."})
    except AuthError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status


@auth_blueprint.route("/send-phone-code", methods=["POST"])
@require_auth
def send_phone_code():
    """Send (or resend) the SMS verification code. Body: { phoneNumber? }.

    An optional phoneNumber updates the number on file first (fix a typo).
    """
    data = request.get_json(silent=True) or {}
    try:
        result = auth_service.start_phone_verification(g.user_id, data.get("phoneNumber"))
        return jsonify({"success": True, **result})
    except AuthError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status


@auth_blueprint.route("/verify-phone", methods=["POST"])
@require_auth
def verify_phone():
    """Confirm the SMS code. Body: { code }."""
    data = request.get_json(silent=True) or {}
    try:
        user = auth_service.verify_phone_code(g.user_id, data.get("code"))
        return jsonify({"success": True, "user": user})
    except AuthError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status


@auth_blueprint.route("/forgot", methods=["POST"])
def forgot():
    """Email a password-reset link. Always returns the same message so it never
    reveals whether an email is registered."""
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    base_url = request.headers.get("Origin") or request.host_url

    # Cap reset-email sends per email + per IP to stop inbox spam. Still return
    # the same neutral message either way (never reveal the limit or existence).
    ok_email = rate_limit.allow(f"forgot:e:{email}", FORGOT_MAX, FORGOT_WINDOW_SECONDS)
    ok_ip = rate_limit.allow(f"forgot:ip:{_client_ip()}", FORGOT_MAX * 4, FORGOT_WINDOW_SECONDS)
    if ok_email and ok_ip:
        auth_service.request_password_reset(data.get("email"), base_url=base_url)
    return jsonify(
        {
            "success": True,
            "message": "If an account exists, a reset link is on its way.",
        }
    )


@auth_blueprint.route("/reset", methods=["POST"])
def reset_password():
    """Set a new password from a reset token. Body: { token, password }."""
    if not rate_limit.allow(f"reset:ip:{_client_ip()}", 10, 3600):
        return jsonify({"success": False, "error": "Too many attempts. Please try again later."}), 429
    data = request.get_json(silent=True) or {}
    try:
        auth_service.reset_password(data.get("token"), data.get("password"))
        return jsonify({"success": True})
    except AuthError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status
