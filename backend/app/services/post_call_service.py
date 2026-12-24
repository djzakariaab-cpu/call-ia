"""Post-call pipeline.

Runs once per call when it reaches a terminal state (invoked by the recording
poller and the ElevenLabs post-call webhook). Feeds the call's outcome back
into the rest of the system:

- the contact's status is advanced from the ElevenLabs success evaluation
  (success -> "Interested", explicit failure -> "Not Interested", otherwise
  "Contacted" when the call connected),
- the campaign queue item that produced the call is settled (completed, or
  requeued for retry / failed when the call never connected).

Idempotent: settling an already-settled queue item is a no-op, and contact
status only ever moves "forward" (a later no-answer never downgrades an
"Interested" contact back to "Contacted").
"""

import logging

from app.db import Contact, db_session

logger = logging.getLogger(__name__)

CONNECTED_STATUSES = ("done", "completed")

# Contact pipeline order; a call result never moves a contact backwards.
_STATUS_RANK = {"Active": 0, "Contacted": 1, "Not Interested": 2, "Interested": 3}


def process(session: dict) -> None:
    """Run the pipeline for a finished call. `session` is the updated call dict."""
    try:
        _settle_campaign_item(session)
        _advance_contact(session)
        _capture_lead(session)
    except Exception:
        logger.exception(
            "Post-call pipeline failed for session %s", session.get("session_id")
        )


def _capture_lead(session: dict) -> None:
    """Stage 1: store the client's need as a Lead (Stage 2 will route it)."""
    from app.services import lead_service

    lead_service.upsert_from_session(session)


def _call_connected(session: dict) -> bool:
    return session.get("status") in CONNECTED_STATUSES and bool(
        session.get("duration_secs")
    )


def _settle_campaign_item(session: dict) -> None:
    from app.services import campaign_service

    if not session.get("campaign_id"):
        return
    connected = _call_connected(session)
    campaign_service.settle_by_session(
        session["session_id"],
        success=connected,
        error=None if connected else "Call ended without connecting",
    )
    campaign_service.finish_if_done(session["campaign_id"])


def _advance_contact(session: dict) -> None:
    """Move the called contact forward in the pipeline based on the outcome."""
    phone = session.get("phone_number")
    if not phone or not _call_connected(session):
        return

    if session.get("call_successful") == "success":
        new_status = "Interested"
    elif session.get("call_successful") == "failure":
        new_status = "Not Interested"
    else:
        new_status = "Contacted"

    with db_session() as db:
        query = db.query(Contact).filter(Contact.phone_number == phone)
        # Match the contact within the call's tenant (org), so any org member's
        # contact gets its status advanced; fall back to the legacy per-user match.
        if session.get("org_id"):
            query = query.filter(Contact.org_id == session["org_id"])
        elif session.get("user_id"):
            query = query.filter(Contact.user_id == session["user_id"])
        contact = query.first()
        if not contact:
            return
        if _STATUS_RANK.get(new_status, 0) > _STATUS_RANK.get(contact.status, 0):
            logger.info(
                "Contact %s: %s -> %s (call %s)",
                contact.id, contact.status, new_status, session.get("session_id"),
            )
            contact.status = new_status
