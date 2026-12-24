"""Google Calendar sync for Reception appointments (optional).

Mirrors booked appointments into each org's Google Calendar. The built-in
calendar stays the source of truth; this is a best-effort mirror keyed by
`Appointment.google_event_id`.

Per-org OAuth: each org connects their Google account once (consent flow in
reception_routes), and we store a refresh token on `ReceptionSettings`. All calls
use the Calendar v3 REST API directly via `requests` (no Google SDK dependency).
The whole feature is gated on GOOGLE_CLIENT_ID/SECRET being configured.
"""

import hmac
import logging
import time
from datetime import datetime, timezone

import requests
from itsdangerous import URLSafeTimedSerializer, BadSignature

from config import (
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI,
    SECRET_KEY,
)
from app.db import ReceptionSettings, db_session

logger = logging.getLogger(__name__)

_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
_TOKEN_URL = "https://oauth2.googleapis.com/token"
_CAL_BASE = "https://www.googleapis.com/calendar/v3"
_SCOPE = "https://www.googleapis.com/auth/calendar.events"

# In-process access-token cache: org_id -> (access_token, expires_at).
_token_cache: dict[str, tuple[str, float]] = {}
_serializer = URLSafeTimedSerializer(SECRET_KEY, salt="google-oauth-state")


def is_configured() -> bool:
    return bool(GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI)


# -- OAuth flow ---------------------------------------------------------------

def auth_url(org_id: str, nonce: str) -> str:
    """The Google consent URL for an org. `state` carries the signed org_id."""
    from urllib.parse import urlencode

    params = {
        "client_id": GOOGLE_CLIENT_ID,
        "redirect_uri": GOOGLE_REDIRECT_URI,
        "response_type": "code",
        "scope": _SCOPE,
        "access_type": "offline",      # so we get a refresh_token
        "prompt": "consent",           # force refresh_token even on re-consent
        "state": _serializer.dumps({"org": org_id, "n": nonce}),
        "include_granted_scopes": "true",
    }
    return f"{_AUTH_URL}?{urlencode(params)}"


def org_from_state(state: str, nonce: str | None) -> str | None:
    """The org a consent flow was started for: state must be signed, under 10
    minutes old, and match the nonce cookie of the browser that started it."""
    try:
        data = _serializer.loads(state, max_age=600)
    except BadSignature:  # also covers SignatureExpired
        return None
    if not isinstance(data, dict) or not nonce:
        return None
    return data.get("org") if hmac.compare_digest(str(data.get("n")), nonce) else None


def exchange_code(org_id: str, code: str) -> bool:
    """Exchange the auth code for tokens and store the refresh token on the org."""
    try:
        resp = requests.post(
            _TOKEN_URL,
            data={
                "code": code,
                "client_id": GOOGLE_CLIENT_ID,
                "client_secret": GOOGLE_CLIENT_SECRET,
                "redirect_uri": GOOGLE_REDIRECT_URI,
                "grant_type": "authorization_code",
            },
            timeout=20,
        )
        if resp.status_code != 200:
            logger.error("Google token exchange failed %s: %s", resp.status_code, resp.text[:300])
            return False
        body = resp.json()
        refresh = body.get("refresh_token")
        access = body.get("access_token")
        if not refresh:
            logger.error("Google returned no refresh_token (user may need prompt=consent)")
            return False
        with db_session() as db:
            row = db.get(ReceptionSettings, org_id)
            if not row:
                row = ReceptionSettings(org_id=org_id, created_at=time.time())
                db.add(row)
            row.google_refresh_token = refresh
            if not row.google_calendar_id:
                row.google_calendar_id = "primary"
            row.updated_at = time.time()
        if access:
            _token_cache[org_id] = (access, time.time() + int(body.get("expires_in", 3500)) - 60)
        logger.info("Google Calendar connected for org %s", org_id)
        return True
    except Exception:
        logger.exception("Exception during Google code exchange")
        return False


def disconnect(org_id: str) -> None:
    with db_session() as db:
        row = db.get(ReceptionSettings, org_id)
        if row:
            row.google_refresh_token = None
            row.updated_at = time.time()
    _token_cache.pop(org_id, None)


def is_connected(org_id: str) -> bool:
    with db_session() as db:
        row = db.get(ReceptionSettings, org_id)
        return bool(row and row.google_refresh_token)


# -- Access tokens ------------------------------------------------------------

def _access_token(org_id: str) -> str | None:
    cached = _token_cache.get(org_id)
    if cached and cached[1] > time.time():
        return cached[0]
    with db_session() as db:
        row = db.get(ReceptionSettings, org_id)
        refresh = row.google_refresh_token if row else None
    if not refresh:
        return None
    try:
        resp = requests.post(
            _TOKEN_URL,
            data={
                "client_id": GOOGLE_CLIENT_ID,
                "client_secret": GOOGLE_CLIENT_SECRET,
                "refresh_token": refresh,
                "grant_type": "refresh_token",
            },
            timeout=20,
        )
        if resp.status_code != 200:
            logger.error("Google token refresh failed %s: %s", resp.status_code, resp.text[:300])
            return None
        body = resp.json()
        access = body.get("access_token")
        _token_cache[org_id] = (access, time.time() + int(body.get("expires_in", 3500)) - 60)
        return access
    except Exception:
        logger.exception("Exception refreshing Google token")
        return None


def _calendar_id(org_id: str) -> str:
    with db_session() as db:
        row = db.get(ReceptionSettings, org_id)
        return (row.google_calendar_id if row and row.google_calendar_id else "primary")


# -- Event sync (best-effort) -------------------------------------------------

def _rfc3339(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).isoformat().replace("+00:00", "Z")


def _event_body(appt: dict, service: dict | None) -> dict:
    title = (service or {}).get("name") or "Rendez-vous"
    who = appt.get("contact_name") or appt.get("contact_phone") or ""
    desc_lines = [
        f"Service: {title}",
        f"Client: {who}" if who else None,
        f"Téléphone: {appt['contact_phone']}" if appt.get("contact_phone") else None,
        f"E-mail: {appt['contact_email']}" if appt.get("contact_email") else None,
        f"Source: {appt.get('source')}" if appt.get("source") else None,
    ]
    body = {
        "summary": f"{title}" + (f" — {who}" if who else ""),
        "description": "\n".join(d for d in desc_lines if d),
        "start": {"dateTime": _rfc3339(appt["start_ts"])},
        "end": {"dateTime": _rfc3339(appt["end_ts"])},
    }
    if appt.get("contact_email"):
        body["attendees"] = [{"email": appt["contact_email"]}]
    if (service or {}).get("location"):
        body["location"] = service["location"]
    return body


def sync_create(org_id: str, appt: dict, service: dict | None) -> str | None:
    """Create a Google event for a new appointment; returns the event id."""
    if not is_configured():
        return None
    token = _access_token(org_id)
    if not token:
        return None
    try:
        resp = requests.post(
            f"{_CAL_BASE}/calendars/{_calendar_id(org_id)}/events",
            headers={"Authorization": f"Bearer {token}"},
            json=_event_body(appt, service),
            timeout=20,
        )
        if resp.status_code not in (200, 201):
            logger.error("Google event create failed %s: %s", resp.status_code, resp.text[:300])
            return None
        return resp.json().get("id")
    except Exception:
        logger.exception("Exception creating Google event")
        return None


def sync_update(org_id: str, appt: dict, service: dict | None) -> None:
    """Update or cancel the Google event mirroring an appointment."""
    if not is_configured() or not appt.get("google_event_id"):
        return
    token = _access_token(org_id)
    if not token:
        return
    event_id = appt["google_event_id"]
    cal = _calendar_id(org_id)
    try:
        if appt.get("status") == "cancelled":
            requests.delete(
                f"{_CAL_BASE}/calendars/{cal}/events/{event_id}",
                headers={"Authorization": f"Bearer {token}"},
                timeout=20,
            )
            return
        requests.patch(
            f"{_CAL_BASE}/calendars/{cal}/events/{event_id}",
            headers={"Authorization": f"Bearer {token}"},
            json=_event_body(appt, service),
            timeout=20,
        )
    except Exception:
        logger.exception("Exception updating Google event")
