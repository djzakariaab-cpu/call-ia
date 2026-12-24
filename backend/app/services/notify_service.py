"""The single guarded path for texts/emails sent to an org's own customers
(appointment confirmations and reminders).

Recipients and wording come from tenants and callers, so without limits this is
an SMS-pumping / spam channel on the platform's Twilio number and mail domain.
Every message is region-checked and capped per recipient, per org and globally.
"""

import logging

from app.services import rate_limit
from app.services.phone_verify_service import region_of
from config import (
    SMS_ALLOWED_REGIONS, NOTIFY_MAX_PER_RECIPIENT_PER_DAY,
    NOTIFY_MAX_PER_ORG_PER_DAY, NOTIFY_MAX_GLOBAL_PER_DAY,
)

logger = logging.getLogger(__name__)

_DAY = 86400
_MAX_SMS_CHARS = 480
_MAX_EMAIL_CHARS = 4000


def _within_caps(kind: str, org_id: str | None, recipient: str) -> bool:
    caps = (
        (f"notify:{kind}:to:{recipient}", NOTIFY_MAX_PER_RECIPIENT_PER_DAY),
        (f"notify:{kind}:org:{org_id}", NOTIFY_MAX_PER_ORG_PER_DAY),
        (f"notify:{kind}:global", NOTIFY_MAX_GLOBAL_PER_DAY),
    )
    for key, limit in caps:
        if rate_limit.remaining(key, limit, _DAY) <= 0:
            logger.warning("%s to customer refused: cap %s reached", kind, key)
            return False
    for key, _ in caps:
        rate_limit.record(key)
    return True


def send_sms(org_id: str | None, to_number: str, body: str) -> bool:
    """Best-effort customer SMS via the Twilio Messages API."""
    from app.services import phone_service
    from config import TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER

    number = phone_service.format_phone_number(to_number)
    region = region_of(number)
    if region not in SMS_ALLOWED_REGIONS:
        logger.warning("Customer SMS refused: region %s not allowed (org %s)", region, org_id)
        return False
    if not (TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN and TWILIO_PHONE_NUMBER):
        logger.info("[customer sms -> %s] Twilio not configured", number)
        return False
    if not _within_caps("sms", org_id, number):
        return False
    try:
        import requests

        resp = requests.post(
            f"https://api.twilio.com/2010-04-01/Accounts/{TWILIO_ACCOUNT_SID}/Messages.json",
            auth=(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN),
            data={"To": number, "From": TWILIO_PHONE_NUMBER, "Body": body[:_MAX_SMS_CHARS]},
            timeout=15,
        )
        if resp.status_code >= 300:
            logger.error("SMS send failed %s: %s", resp.status_code, resp.text[:200])
            return False
        return True
    except Exception:
        logger.exception("Exception sending customer SMS")
        return False


def send_email(org_id: str | None, to: str, subject: str, body: str) -> bool:
    from app.services import mailer

    if not mailer.is_configured():
        logger.info("[customer email -> %s] SMTP not configured", to)
        return False
    if not _within_caps("email", org_id, (to or "").strip().lower()):
        return False
    try:
        # A newline in a header raises; caller-supplied text must not break booking.
        subject = " ".join((subject or "").split())[:200]
        return mailer.send_email(to, subject, body[:_MAX_EMAIL_CHARS])
    except Exception:
        logger.exception("Exception sending customer email")
        return False
