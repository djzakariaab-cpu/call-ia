"""Signup texts go out only after the email is confirmed. Throwaway DB; Twilio
and SMTP are mocked, nothing is sent.

    python test_sms_after_email.py
"""

import os
import re
import tempfile
import uuid
from unittest import mock

os.environ.update(
    DATABASE_URL=f"sqlite:///{os.path.join(tempfile.gettempdir(), f'sms_{uuid.uuid4().hex}.db')}",
    OWNER_EMAIL="owner@sms.test", REQUIRE_EMAIL_VERIFICATION="true", REQUIRE_PHONE_VERIFICATION="true",
    REQUIRE_EMAIL_MX="false", BLOCK_DISPOSABLE_EMAILS="false", FLASK_ENV="development",
    TURNSTILE_SECRET_KEY="", TURNSTILE_SITE_KEY="",
)

import werkzeug  # noqa: E402

if not hasattr(werkzeug, "__version__"):
    werkzeug.__version__ = "3"

from app import create_app  # noqa: E402
from app.services import mailer, phone_verify_service  # noqa: E402

fails = []


def check(name, ok):
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        fails.append(name)


def main():
    c = create_app().test_client()
    mails = []
    with mock.patch.object(mailer, "send_email", side_effect=lambda to, s, b, h=None: mails.append(b) or True), \
         mock.patch.object(phone_verify_service, "start_verification", return_value={"success": True}) as sms:

        def signup(email, phone, ip):
            r = c.post("/api/auth/register", json={"email": email, "password": "Password123", "name": "Test", "phone": phone},
                       headers={"CF-Connecting-IP": ip})
            return {"Authorization": f"Bearer {r.get_json()['token']}"}, re.search(r"\b(\d{6})\b", mails[-1]).group(1)

        def post(path, h, **body):
            return c.post(f"/api/auth/{path}", json=body, headers=h)

        h, code = signup("a@sms.test", "+15145550101", "203.0.113.1")
        check("signup sends the email code but no text", len(mails) == 1 and not sms.called)
        check("asking for a text before confirming email -> 403", post("send-phone-code", h).status_code == 403 and not sms.called)
        wrong = "000000" if code != "000000" else "111111"
        check("wrong email code sends no text", post("verify-email", h, code=wrong).status_code == 400 and not sms.called)
        r = post("verify-email", h, code=code)
        check("right email code sends one text", r.status_code == 200 and r.get_json()["sms_sent"] is True and sms.call_count == 1)
        check("the text goes to the signup number", sms.call_args.args[0] == "+15145550101")
        check("internal flag not in the user object", "sms_sent" not in r.get_json()["user"])
        post("verify-email", h, code=code)
        check("confirming again sends no second text", sms.call_count == 1)
        check("resending the text now works", post("send-phone-code", h).status_code == 200 and sms.call_count == 2)

        h, code = signup("b@sms.test", "+15145550102", "203.0.113.2")
        wrong = "000000" if code != "000000" else "111111"
        codes = [post("verify-email", h, code=wrong).status_code for _ in range(6)]
        check("5 wrong guesses, then blocked", codes == [400] * 5 + [429])
        check("even the right code is refused once blocked", post("verify-email", h, code=code).status_code == 429 and sms.call_count == 2)
        from app.db import User, db_session
        with db_session() as db:
            db.query(User).filter(User.email == "b@sms.test").first().verification_sent_at = 0
        check("a fresh code can be requested", post("resend-verification", h).status_code == 200)
        new = re.search(r"\b(\d{6})\b", mails[-1]).group(1)
        check("the fresh code works", post("verify-email", h, code=new).status_code == 200 and sms.call_count == 3)

        sms.return_value = {"success": False, "error": "down"}
        h, code = signup("c@sms.test", "+15145550103", "203.0.113.3")
        r = post("verify-email", h, code=code)
        check("email still confirmed if the text fails, and we say so", r.status_code == 200 and r.get_json()["sms_sent"] is False)

    print("\n" + ("ALL PASSED" if not fails else f"{len(fails)} FAILED: {fails}"))
    return 1 if fails else 0


if __name__ == "__main__":
    raise SystemExit(main())
