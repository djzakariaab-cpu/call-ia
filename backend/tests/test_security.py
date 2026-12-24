"""Phase 6 checks: owner-only admin seeding, token revocation, password reset.

Throwaway DB; no SMTP/SMS (sends are no-ops).

    python test_security.py
"""

import os
import tempfile
import uuid

_TMP_DB = os.path.join(tempfile.gettempdir(), f"sec_{uuid.uuid4().hex}.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"
os.environ["OWNER_EMAIL"] = "owner@phase6.test"
os.environ["REQUIRE_EMAIL_VERIFICATION"] = "true"
os.environ["REQUIRE_PHONE_VERIFICATION"] = "false"
os.environ["REQUIRE_EMAIL_MX"] = "false"
os.environ["BLOCK_DISPOSABLE_EMAILS"] = "false"

from app.services import auth_service  # noqa: E402
from app.services.auth_service import AuthError  # noqa: E402

_failures: list[str] = []


def check(name, ok):
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        _failures.append(name)


def main():
    svc = auth_service

    # 1. Only the configured owner email becomes superadmin (auto-verified);
    #    everyone else is an unverified client — no more "first signup = admin".
    owner = svc.register(email="owner@phase6.test", password="ownerpass123", name="Owner")["user"]
    rando = svc.register(email="rando@phase6.test", password="randopass123", name="Rando")["user"]
    check("owner email -> superadmin", owner["role"] == "superadmin")
    check("owner auto-verified", owner["email_verified"] is True)
    check("other signup -> client", rando["role"] == "client")
    check("other signup NOT auto-verified", rando["email_verified"] is False)

    # 2. Token revocation.
    t = svc.create_token(owner["id"])
    check("fresh token verifies", svc.verify_token(t) == owner["id"])
    svc.revoke_tokens(owner["id"])
    check("revoked token no longer verifies", svc.verify_token(t) is None)
    t2 = svc.create_token(owner["id"])
    check("post-revoke token verifies", svc.verify_token(t2) == owner["id"])

    # 3. Changing the password revokes other sessions but keeps the caller signed
    #    in via a returned fresh token.
    old = svc.create_token(owner["id"])
    fresh = svc.change_password(owner["id"], "ownerpass123", "newpass123")
    check("change_password returns a working token", svc.verify_token(fresh) == owner["id"])
    check("old token revoked after password change", svc.verify_token(old) is None)

    # 4. Password reset: token from the reset serializer; sets password + revokes.
    before_reset = svc.create_token(owner["id"])
    from app.db import User, db_session
    with db_session() as _db:
        _tv = _db.get(User, owner["id"]).token_version or 0
    reset_token = svc._reset_serializer.dumps({"uid": owner["id"], "tv": _tv})
    svc.reset_password(reset_token, "resetpass123")
    try:
        svc.reset_password(reset_token, "again12345")
        check("reset link is single-use", False)
    except AuthError:
        check("reset link is single-use", True)
    try:
        svc.reset_password(svc._reset_serializer.dumps({"uid": owner["id"]}), "legacy12345")
        check("reset token without version rejected", False)
    except AuthError:
        check("reset token without version rejected", True)
    check("reset revokes existing sessions", svc.verify_token(before_reset) is None)
    check("can sign in with the reset password", bool(svc.authenticate("owner@phase6.test", "resetpass123")["token"]))
    try:
        svc.authenticate("owner@phase6.test", "newpass123")
        check("old password rejected after reset", False)
    except Exception:
        check("old password rejected after reset", True)

    # Bad / expired reset tokens are rejected; unknown email is silent.
    try:
        svc.reset_password("garbage", "whatever123")
        check("garbage reset token rejected", False)
    except Exception:
        check("garbage reset token rejected", True)
    svc.request_password_reset("nobody@phase6.test")  # must not raise
    check("reset request for unknown email is silent", True)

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
