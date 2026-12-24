"""Telephony control via the Twilio REST API.

The conversation itself is run by ElevenLabs, but the underlying phone call is a
Twilio call. To hang up a live call we ask Twilio to complete it by call SID.
"""

import logging

import requests

from config import TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN

logger = logging.getLogger(__name__)


def end_call(call_sid: str) -> dict:
    """Hang up a live call by its Twilio Call SID."""
    if not (TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN):
        return {"success": False, "error": "Twilio credentials are not configured"}
    if not call_sid:
        return {"success": False, "error": "Missing call SID"}

    url = (
        f"https://api.twilio.com/2010-04-01/Accounts/{TWILIO_ACCOUNT_SID}"
        f"/Calls/{call_sid}.json"
    )
    try:
        response = requests.post(
            url,
            data={"Status": "completed"},
            auth=(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN),
            timeout=10,
        )
        if response.status_code == 200:
            return {"success": True, "status": response.json().get("status")}
        logger.error("Twilio end_call failed %s: %s", response.status_code, response.text)
        return {"success": False, "error": f"Twilio error: {response.text}"}
    except Exception as exc:
        logger.exception("Exception ending call")
        return {"success": False, "error": str(exc)}
