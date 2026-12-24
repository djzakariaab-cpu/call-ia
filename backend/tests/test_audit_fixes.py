"""Security-audit regression checks (2026-12-22). Throwaway DB; no real calls,
SMS or emails (every blocked path is refused before any provider is hit).

    python test_audit_fixes.py
"""

import os
import tempfile
import uuid

_TMP_DB = os.path.join(tempfile.gettempdir(), f"audit_{uuid.uuid4().hex}.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"
os.environ.setdefault("SERVER_URL", "https://app.example.com")
os.environ["REQUIRE_EMAIL_VERIFICATION"] = "false"
os.environ["REQUIRE_PHONE_VERIFICATION"] = "false"
os.environ["REQUIRE_EMAIL_MX"] = "false"
os.environ["BLOCK_DISPOSABLE_EMAILS"] = "false"
os.environ["ELEVENLABS_WEBHOOK_SECRET"] = ""
os.environ["SMTP_HOST"] = ""
os.environ["FLASK_ENV"] = "development"  # don't start the dispatcher

import werkzeug  # noqa: E402

if not hasattr(werkzeug, "__version__"):
    werkzeug.__version__ = "3"

from app import create_app  # noqa: E402
from app.services import auth_service, call_runner, agent_org_service  # noqa: E402
from app.db import Call, User, db_session  # noqa: E402

_failures = []


def check(name, ok):
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        _failures.append(name)


def second_round(c, ua, ub, ta, tb):
    from types import SimpleNamespace
    from unittest import mock

    from app.db import Appointment, Contact
    from app.services import (
        booking_service, elevenlabs_service, google_calendar_service, notify_service,
        rate_limit, restaurant_adapters, restaurant_service, voice_org_service,
    )
    from app.services.url_guard import is_public_http_url

    H = {"Authorization": f"Bearer {ta}"}
    check("7-char password refused", c.post(
        "/api/auth/register", json={"email": "short@audit.test", "password": "abc1234", "name": "Short"},
        headers={"CF-Connecting-IP": "203.0.113.50"}).status_code == 400)

    # Inbound settings: another org's agent is refused, own agent accepted.
    agent_org_service.set_owner("agent_alice", ua["org_id"])
    with mock.patch.object(elevenlabs_service, "attach_booking_tools", return_value={"success": True}) as m1, \
         mock.patch.object(elevenlabs_service, "attach_restaurant_tools", return_value={"success": True}) as m2:
        for kind in ("reception", "restaurant"):
            r = c.put(f"/api/{kind}/settings", json={"inbound_agent_id": "agent_bob_private"}, headers=H)
            check(f"{kind}: another org's agent -> 404", r.status_code == 404)
        check("foreign agent's tools untouched", not m1.called and not m2.called)
        for kind in ("reception", "restaurant"):
            r = c.put(f"/api/{kind}/settings", json={"inbound_agent_id": "agent_alice"}, headers=H)
            check(f"{kind}: own agent still works", r.status_code == 200)
        check("own agent gets its tools", m1.called and m2.called)

    # Webhook SSRF.
    for u in ("http://127.0.0.1:5000/x", "http://localhost/", "http://192.168.1.1/", "http://[::1]/",
              "http://169.254.169.254/", "http://[::ffff:10.0.0.1]/", "http://2130706433/"):
        check(f"private webhook refused: {u}", not is_public_http_url(u))
    check("public webhook allowed", is_public_http_url("https://8.8.8.8/hook"))
    r = c.put("/api/restaurant/settings", json={"webhook_url": "http://127.0.0.1/x"}, headers=H)
    check("settings refuse a private webhook", r.status_code == 400)
    with mock.patch("app.services.restaurant_adapters.requests.post") as post:
        restaurant_adapters.dispatch({"webhook_url": "http://10.0.0.5/"}, "t", {})
        check("private webhook never contacted", not post.called)

    # Negative slot length used to loop forever.
    svc = booking_service.create_service(ua["org_id"], name="Coupe", confirm_channel="none")
    booking_service.update_settings(ua["org_id"], slot_minutes=-30)
    restaurant_service.update_settings(ua["org_id"], slot_minutes=-30)
    import datetime as dt
    day = dt.date.today() + dt.timedelta(days=7)
    while day.weekday() > 4:
        day += dt.timedelta(days=1)
    check("booking slots end with a negative step", len(booking_service.available_slots(ua["org_id"], svc["id"], str(day))) > 0)
    check("restaurant slots end with a negative step", len(restaurant_service.reservation_slots(ua["org_id"], str(day), 2)) > 0)

    # Another org's service.
    start = dt.datetime.combine(day, dt.time(12)).timestamp()
    check("cannot book another org's service", booking_service.create_appointment(ub["org_id"], svc["id"], start) is None)
    check("own booking still works", booking_service.create_appointment(ua["org_id"], svc["id"], start) is not None)

    # Template rendering: placeholders work, format specs are inert.
    ap = {"start_ts": start, "contact_name": "Zoe"}
    out = booking_service._render_template("Hi {name} {name:>99999999} {x}", ap, svc, ua["org_id"])
    check("template is plain substitution", out == "Hi Zoe {name:>99999999} {x}")

    # Customer SMS: region + caps. The HTTP call is mocked: nothing is sent.
    import config
    with mock.patch.multiple(config, TWILIO_ACCOUNT_SID="x", TWILIO_AUTH_TOKEN="x", TWILIO_PHONE_NUMBER="+15140000000"), \
         mock.patch("requests.post", return_value=SimpleNamespace(status_code=201, text="")) as post:
        check("customer SMS to Ghana refused", not notify_service.send_sms("o1", "+233241234567", "x") and not post.called)
        sent = [notify_service.send_sms("o1", "+15145551234", "x") for _ in range(6)]
        check("customer SMS: 5 per number per day", sent == [True] * 5 + [False])
        with mock.patch.object(notify_service, "NOTIFY_MAX_PER_ORG_PER_DAY", 6):
            check("customer SMS: org cap", [notify_service.send_sms("o1", n, "x") for n in ("+15145551235", "+15145551236")] == [True, False])

    # Voices: another org's clone cannot be saved onto an agent.
    voice_org_service.set_owner("voice_bob", ub["org_id"])
    check("foreign cloned voice refused", not voice_org_service.can_use("voice_bob", ua))
    check("own and library voices allowed", voice_org_service.can_use("voice_bob", ub) and voice_org_service.can_use("lib", ua))

    # Knowledge base: a document that isn't on this agent is never deleted.
    with mock.patch.object(elevenlabs_service, "_get_agent_raw", return_value={}), \
         mock.patch.object(elevenlabs_service, "_agent_kb_list", return_value=[{"id": "mine"}]), \
         mock.patch("requests.delete") as delete:
        res = elevenlabs_service.remove_knowledge_from_agent("agent_alice", "someone_elses_doc")
        check("foreign knowledge document not deleted", not res["success"] and not delete.called)

    # Caller lookup stays inside the agent's org.
    from app.routes.agent_tools_routes import _contact_name_for_number as lookup
    with db_session() as db:
        db.add(Contact(id="c1", user_id=ub["id"], org_id=ub["org_id"], first_name="Secret",
                       last_name="Client", phone_number="+15145559999", created_at=0))
    check("caller name not leaked across orgs", lookup("+15145559999", "agent_alice") is None)
    check("caller name works in its own org", lookup("+15145559999", "agent_bob_private") == "Secret Client")

    # Google OAuth state is tied to the browser that started it.
    st = google_calendar_service._serializer.dumps({"org": "o1", "n": "abc"})
    f = google_calendar_service.org_from_state
    check("oauth state bound to browser", f(st, "abc") == "o1" and f(st, "zzz") is None and f(st, None) is None)

    csp = c.get("/api/health").headers.get("Content-Security-Policy", "")
    script = next(d for d in csp.split("; ") if d.startswith("script-src"))
    check("CSP set, no inline scripts", "unsafe" not in script and "frame-ancestors 'none'" in csp)


def main():
    app = create_app()
    c = app.test_client()

    # Two tenants (first user becomes staff; make two clients after it).
    auth_service.register("staff@audit.test", "Password123", "Staff")
    a = auth_service.register("alice@audit.test", "Password123", "Alice")
    b = auth_service.register("bob@audit.test", "Password123", "Bob")
    ta, tb = a["token"], b["token"]
    ua, ub = a["user"], b["user"]

    # A call session owned by Alice.
    sid = str(uuid.uuid4())
    with db_session() as db:
        db.add(Call(session_id=sid, user_id=ua["id"], phone_number="+15145550000",
                    conversation_id="conv_audit123", status="done",
                    created_at=0, updated_at=0))

    # --- Media endpoints need auth + ownership ---
    r = c.get(f"/api/sessions/{sid}/transcript")
    check("session transcript: anonymous -> 401", r.status_code == 401)
    r = c.get(f"/api/sessions/{sid}/audio")
    check("session audio: anonymous -> 401", r.status_code == 401)
    r = c.get(f"/api/sessions/{sid}/transcript", headers={"Authorization": f"Bearer {tb}"})
    check("session transcript: other tenant -> 404", r.status_code == 404)
    r = c.get(f"/api/sessions/{sid}/audio", headers={"Authorization": f"Bearer {tb}"})
    check("session audio: other tenant -> 404", r.status_code == 404)
    r = c.get(f"/api/sessions/{sid}/audio?token={ta}")
    check("login token in the URL is not accepted", r.status_code == 401)
    r = c.get("/api/conversations/conv_audit123/audio")
    check("conversation audio: anonymous -> 401", r.status_code == 401)
    r = c.get(f"/api/conversations/..%5C..%5Cagent_voice_backup/transcript",
              headers={"Authorization": f"Bearer {ta}"})
    check("conversation transcript: path traversal id -> 404", r.status_code == 404)
    r = c.get(f"/api/conversations/conv_audit123/transcript",
              headers={"Authorization": "Bearer garbage"})
    check("conversation transcript: bad token -> 401", r.status_code == 401)

    # --- Info leaks ---
    r = c.get("/api/agent-info")
    check("agent-info: anonymous -> 401", r.status_code == 401)
    r = c.get("/api/agent-info", headers={"Authorization": f"Bearer {ta}"})
    check("agent-info: client -> 403", r.status_code == 403)
    r = c.get("/api/health")
    check("health exposes only status", r.get_json() == {"status": "ok"})

    # --- Unsigned webhook rejected ---
    r = c.post("/elevenlabs/post-call", json={"data": {"conversation_id": "conv_audit123"}})
    check("post-call webhook without secret -> 401", r.status_code == 401)

    # --- Security headers + body cap ---
    h = c.get("/api/health").headers
    check("nosniff header", h.get("X-Content-Type-Options") == "nosniff")
    check("frame-deny header", h.get("X-Frame-Options") == "DENY")
    check("HSTS header", "max-age" in (h.get("Strict-Transport-Security") or ""))
    check("request body cap set", app.config.get("MAX_CONTENT_LENGTH") == 64 * 1024 * 1024)

    # --- Public sales form throttled ---
    codes = [
        c.post("/api/sales-requests", json={"name": "x", "email": "x@y.co", "message": "hi"},
               headers={"CF-Connecting-IP": "203.0.113.9"}).status_code
        for _ in range(7)
    ]
    check("sales form: 5 per IP/hour then 429", codes[:5] == [201] * 5 and codes[5] == 429)

    # --- Reset link never built from attacker Origin ---
    import sys
    asvc = sys.modules["app.services.auth_service"]
    sent = {}
    orig = asvc.mailer.send_email
    asvc.mailer.send_email = lambda to, subj, body, html=None: sent.setdefault("body", body) or True
    try:
        c.post("/api/auth/forgot", json={"email": "alice@audit.test"},
               headers={"Origin": "https://evil.example"})
    finally:
        asvc.mailer.send_email = orig
    body = sent.get("body", "")
    check("reset email does not use attacker Origin", bool(body) and "evil.example" not in body)

    # --- Outbound: foreign agent + blocked countries (refused before dialing) ---
    agent_org_service.set_owner("agent_bob_private", ub["org_id"]) if hasattr(agent_org_service, "set_owner") else None
    with db_session() as db:
        db.get(User, ua["id"]).phone_number = "+15145550000"  # own number: trial rule passes
    if agent_org_service.owner_of("agent_bob_private") == ub["org_id"]:
        res = call_runner.place_call("+15145550000", agent_id="agent_bob_private", user_id=ua["id"])
        check("cannot call with another org's agent", res.get("code") == "agent_forbidden")
    else:
        print("SKIP  foreign-agent check (no set_owner helper)")
    # Give Alice a paid plan so the trial own-number rule doesn't mask the check.
    with db_session() as db:
        db.get(User, ua["id"]).role = "client"
    for num, label in [("+233241234567", "Ghana"), ("+8821234567", "satellite"), ("+18762345678", "Jamaica")]:
        res = call_runner.place_call(num, user_id=ua["id"])
        check(f"outbound call to {label} blocked",
              res.get("code") in ("country_blocked", "plan_restricted") and not res.get("success"))

    second_round(c, ua, ub, ta, tb)

    print()
    print("ALL PASSED" if not _failures else f"{len(_failures)} FAILED: {_failures}")
    return 1 if _failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
