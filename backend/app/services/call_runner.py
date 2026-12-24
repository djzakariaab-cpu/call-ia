"""Shared call launcher.

Single place that turns "call this person with this agent" into an ElevenLabs
outbound call + a persisted session + the auto-save poller. Used by the
/make-call endpoint, the scheduled-call dispatcher, and campaign workers.
"""

import logging
import uuid

logger = logging.getLogger(__name__)


def place_call(
    phone_number: str,
    contact_name: str = "",
    agent_id: str | None = None,
    user_id: str | None = None,
    campaign_id: str | None = None,
) -> dict:
    """Place an outbound call and create its session row.

    Returns the same shape as the /make-call response:
    {"success", "session_id", "conversation_id", "call_sid", "status", ...}
    or {"success": False, "error": ...} when the call could not be placed.
    """
    # Imported lazily to avoid a circular import with the services package.
    from app.services import (
        auth_service,
        conversation_service,
        elevenlabs_service,
        phone_service,
        plan_service,
        recording_poller,
    )

    if not phone_number:
        return {"success": False, "error": "Phone number is required"}
    if not phone_service.is_valid_phone_number(phone_number):
        return {"success": False, "error": f"Invalid phone number: {phone_number}"}

    formatted_phone = phone_service.format_phone_number(phone_number)

    # Plan enforcement: every outbound call origin (manual, scheduled,
    # campaign) funnels through here, so the caps + restrictions are real.
    if user_id:
        user = auth_service.get_user(user_id)
        allowed, reason = plan_service.check_can_call(user)
        if not allowed:
            logger.info("Call blocked for user %s: %s", user_id, reason)
            return {"success": False, "error": reason, "code": "minute_limit"}
        # Toll-fraud guard: only allowed destination countries (staff exempt).
        if (user or {}).get("role") not in ("admin", "superadmin"):
            from app.services.phone_verify_service import region_of
            from config import CALL_ALLOWED_REGIONS

            region = region_of(formatted_phone)
            if region not in CALL_ALLOWED_REGIONS:
                logger.warning("Call to %s (region %s) blocked for user %s", formatted_phone, region, user_id)
                return {
                    "success": False,
                    "error": "Calls to this country aren't available. Contact us to enable it.",
                    "code": "country_blocked",
                }
        # Free trial may only call its own verified number (test calls).
        allowed, reason = plan_service.check_call_target(user, formatted_phone)
        if not allowed:
            logger.info("Call target blocked for user %s: %s", user_id, reason)
            return {"success": False, "error": reason, "code": "plan_restricted"}
    contact_name = (contact_name or "").strip()
    agent_id = (agent_id or "").strip() or elevenlabs_service.agent_id
    # Never let one org dial out with another org's agent (its voice, prompt
    # and knowledge base).
    if user_id and agent_id:
        from app.services import agent_org_service

        if not agent_org_service.can_call_with(agent_id, user or {}):
            logger.warning("User %s tried to call with foreign agent %s", user_id, agent_id)
            return {"success": False, "error": "Agent not found", "code": "agent_forbidden"}

    # Personalize the conversation. The agent must reference this in its
    # dashboard config (e.g. first message: "Bonjour {{contact_name}}").
    # Always send a value so the variable is never undefined on ElevenLabs'
    # side; fall back to a neutral French form of address when no name given.
    dynamic_variables = {"contact_name": contact_name or "cher client"}

    call_result = elevenlabs_service.initiate_outbound_call(
        to_number=formatted_phone,
        dynamic_variables=dynamic_variables,
        agent_id=agent_id,
    )
    if not call_result.get("success"):
        return call_result

    session_id = str(uuid.uuid4())
    conversation_id = call_result.get("conversation_id")
    conversation_service.create_session(
        session_id=session_id,
        phone_number=formatted_phone,
        contact_name=contact_name,
        conversation_id=conversation_id,
        call_sid=call_result.get("call_sid"),
        agent_id=agent_id,
        user_id=user_id,
        campaign_id=campaign_id,
        status="initiated",
    )

    # Auto-save the recording + transcript once the call ends.
    recording_poller.start_auto_save(session_id, conversation_id)

    return {
        "success": True,
        "session_id": session_id,
        "conversation_id": conversation_id,
        "call_sid": call_result.get("call_sid"),
        "status": "initiated",
        "message": call_result.get("message"),
    }
