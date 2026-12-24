"""Phone verification via the Twilio Verify API.

Twilio Verify manages the OTP lifecycle for us — it generates, sends, expires,
and rate-limits the SMS code and provides SMS-fraud (toll-pumping) protection,
so we never store a phone code ourselves. We only call:
  - start_verification(phone)  -> Twilio texts a code
  - check_verification(phone, code) -> "approved" / "pending"

Requires a Verify Service created in the Twilio console; its SID goes in
TWILIO_VERIFY_SERVICE_SID. Auth uses the existing account SID + auth token.
"""

import logging

import requests

from config import (
    SMS_ALLOWED_REGIONS,
    SMS_MAX_GLOBAL_PER_DAY,
    SMS_MAX_GLOBAL_PER_HOUR,
    SMS_MAX_PER_NUMBER_PER_HOUR,
    TWILIO_ACCOUNT_SID,
    TWILIO_AUTH_TOKEN,
    TWILIO_VERIFY_SERVICE_SID,
)

logger = logging.getLogger(__name__)

_BASE = "https://verify.twilio.com/v2/Services"


def is_configured() -> bool:
    return bool(TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN and TWILIO_VERIFY_SERVICE_SID)


def region_of(number: str) -> str | None:
    """ISO region (e.g. "CA", "JM") of an E.164 number, or None if unparseable."""
    try:
        import phonenumbers

        return phonenumbers.region_code_for_number(phonenumbers.parse(number, None))
    except Exception:
        return None


def is_allowed_region(number: str) -> bool:
    return region_of(number) in SMS_ALLOWED_REGIONS


COUNTRY_NOT_SUPPORTED = (
    "SMS verification isn't available for this country yet. "
    f"Supported countries: {', '.join(sorted(SMS_ALLOWED_REGIONS))}. "
    "Use a mobile number from one of them, or contact us."
)


def sms_guard(to_number: str) -> str | None:
    """Anti-SMS-pumping gate run before EVERY text. Returns an error message to
    refuse, or None to allow. Counts the send when allowed.

    - country allowlist (SMS_ALLOWED_REGIONS) — pumping targets high-cost
      countries, so this alone defeats it;
    - per-number cap, plus global hourly/daily caps as a circuit breaker so a
      new attack can never run up more than a bounded bill.
    """
    from app.services import rate_limit

    region = region_of(to_number)
    if region not in SMS_ALLOWED_REGIONS:
        logger.warning("SMS refused: region %s not allowed (%s)", region, to_number)
        return COUNTRY_NOT_SUPPORTED
    if rate_limit.remaining(f"sms:num:{to_number}", SMS_MAX_PER_NUMBER_PER_HOUR, 3600) <= 0:
        logger.warning("SMS refused: per-number cap hit (%s)", to_number)
        return "Too many codes sent to this number — please wait an hour and try again."
    if (rate_limit.remaining("sms:global:h", SMS_MAX_GLOBAL_PER_HOUR, 3600) <= 0
            or rate_limit.remaining("sms:global:d", SMS_MAX_GLOBAL_PER_DAY, 86400) <= 0):
        logger.error("SMS refused: GLOBAL SMS cap hit — possible SMS-pumping attack")
        return "SMS verification is temporarily unavailable — please try again later."
    for key in (f"sms:num:{to_number}", "sms:global:h", "sms:global:d"):
        rate_limit.record(key)
    return None


def start_verification(to_number: str, channel: str = "sms") -> dict:
    """Ask Twilio to send a verification code to `to_number` (E.164)."""
    if not is_configured():
        return {"success": False, "error": "Phone verification is not configured."}
    refused = sms_guard(to_number)
    if refused:
        return {"success": False, "error": refused, "refused": True}
    url = f"{_BASE}/{TWILIO_VERIFY_SERVICE_SID}/Verifications"
    try:
        resp = requests.post(
            url,
            data={"To": to_number, "Channel": channel},
            auth=(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN),
            timeout=15,
        )
        if resp.status_code in (200, 201):
            # Log successes too, so an incident can be counted exactly.
            logger.info("Verify SMS sent to %s (region %s)", to_number, region_of(to_number))
            return {"success": True, "status": resp.json().get("status")}
        # Surface Twilio's human-readable message (e.g. invalid number, blocked).
        msg = _twilio_error(resp)
        logger.error("Verify start failed %s: %s", resp.status_code, resp.text)
        return {"success": False, "error": msg}
    except Exception as exc:
        logger.exception("Exception starting phone verification")
        return {"success": False, "error": str(exc)}


def check_verification(to_number: str, code: str) -> dict:
    """Check a code the user entered. Returns status 'approved' when correct."""
    if not is_configured():
        return {"success": False, "error": "Phone verification is not configured."}
    url = f"{_BASE}/{TWILIO_VERIFY_SERVICE_SID}/VerificationCheck"
    try:
        resp = requests.post(
            url,
            data={"To": to_number, "Code": code},
            auth=(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN),
            timeout=15,
        )
        if resp.status_code in (200, 201):
            return {"success": True, "status": resp.json().get("status")}
        # 404 here means the verification expired or was already consumed.
        if resp.status_code == 404:
            return {"success": True, "status": "expired"}
        msg = _twilio_error(resp)
        logger.error("Verify check failed %s: %s", resp.status_code, resp.text)
        return {"success": False, "error": msg}
    except Exception as exc:
        logger.exception("Exception checking phone verification")
        return {"success": False, "error": str(exc)}


def _twilio_error(resp) -> str:
    try:
        return resp.json().get("message") or f"Twilio error ({resp.status_code})"
    except Exception:
        return f"Twilio error ({resp.status_code})"
