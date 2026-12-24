"""Live agent server-tools.

Public endpoints that an ElevenLabs agent calls **during** a call (via the
`capture_lead` webhook tool) to act on what it just learned — right now, to save
the caller's contact details + callback request the instant the agent has them,
instead of waiting for the post-call analysis.

Security: these are public (ElevenLabs calls them straight from its servers, with
no user token), so they're gated by the shared `AGENT_TOOL_SECRET` sent in the
`X-Agent-Tool-Secret` header. When the secret is unset (local dev) the check is
skipped. The write is otherwise self-limiting: it only ever links to an existing
call row, so it can't inject arbitrary tenant data.
"""

import hmac
import logging

from flask import Blueprint, request, jsonify

from config import AGENT_TOOL_SECRET
from app.services import (
    lead_service, phone_service, booking_service, agent_org_service, restaurant_service,
)

logger = logging.getLogger(__name__)

agent_tools_blueprint = Blueprint("agent_tools", __name__, url_prefix="/api/agent-tools")


def _org_for_agent(agent_id: str | None) -> str | None:
    """Resolve which org an inbound call belongs to, from the receptionist agent
    that's running it (single-shared-number v1: the agent's owner org)."""
    if not agent_id:
        return None
    # Prefer the agent's owning org; fall back to whichever org designated it as
    # its receptionist (covers shared/unowned agents used for reception).
    return agent_org_service.owner_of(agent_id) or booking_service.org_for_inbound_agent(agent_id)


def _contact_name_for_number(phone: str, agent_id: str | None) -> str | None:
    """Best-effort caller identification: find a contact by phone (last-10-digit
    match, robust to country-code formatting) and return their display name."""
    if not phone:
        return None
    from app.db import db_session, Contact, User

    org_id = _org_for_agent(agent_id)

    digits = "".join(c for c in phone_service.format_phone_number(phone) if c.isdigit())
    tail = digits[-10:]
    if not tail:
        return None
    with db_session() as db:
        # Only the agent's own org: never reveal another tenant's contact names.
        # Shared platform agents have no org, so they use the platform staff's.
        org_ids = [org_id] if org_id else [
            r[0] for r in db.query(User.org_id)
            .filter(User.role.in_(("admin", "superadmin")), User.org_id.isnot(None))
        ]
        rows = (
            db.query(Contact)
            .filter(Contact.phone_number.isnot(None), Contact.org_id.in_(org_ids))
            .order_by(Contact.created_at.desc())
            .limit(2000)
            .all()
        )
        for c in rows:
            cd = "".join(ch for ch in (c.phone_number or "") if ch.isdigit())
            if cd.endswith(tail) or tail.endswith(cd[-10:] if len(cd) >= 10 else cd):
                name = " ".join(p for p in [c.first_name, c.last_name] if p).strip()
                return name or None
    return None


def _authorized() -> bool:
    """True if the request carries the right shared secret (or none is set)."""
    if not AGENT_TOOL_SECRET:
        return True  # dev convenience — no secret configured
    sent = request.headers.get("X-Agent-Tool-Secret", "")
    return hmac.compare_digest(sent, AGENT_TOOL_SECRET)


@agent_tools_blueprint.route("/capture-lead", methods=["POST"])
def capture_lead():
    """Save the caller's need / callback request mid-call.

    Body (all optional, populated by the agent): contact_name, client_email,
    callback_time, service_interest, intent, budget, region, notes, plus
    conversation_id (injected by ElevenLabs as system__conversation_id) and/or
    caller_phone to link the lead to the originating call.
    """
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401

    data = request.get_json(silent=True) or {}
    conversation_id = (data.get("conversation_id") or "").strip() or None
    phone = (data.get("caller_phone") or data.get("phone_number") or "").strip() or None

    fields = {
        k: data.get(k)
        for k in (
            "contact_name", "client_email", "callback_time",
            "service_interest", "intent", "budget", "region", "notes",
        )
    }

    try:
        lead = lead_service.upsert_live(conversation_id, fields, phone=phone)
    except Exception:
        logger.exception("Live capture-lead failed")
        # Return 200 so the agent doesn't surface an error to the caller mid-call;
        # the post-call pipeline is the safety net.
        return jsonify({"success": False, "message": "could not save right now"}), 200

    if not lead:
        # Couldn't link to a call; acknowledge so the agent moves on gracefully.
        return jsonify({"success": False, "message": "no matching call"}), 200

    # A short, human-ish confirmation the agent can read back if it wants to.
    return jsonify({
        "success": True,
        "message": "Saved. A colleague will follow up.",
        "lead_id": lead.get("id"),
    })


@agent_tools_blueprint.route("/conversation-init", methods=["POST"])
def conversation_init():
    """ElevenLabs calls this at the START of a call (when the agent has the
    'fetch initiation data from webhook' override on) so we can personalize it.

    We identify the caller by their number and return dynamic variables —
    `contact_name` (their name if we know them) and `caller_known` ("true"/
    "false") — which the agent's first message / prompt can reference. We
    deliberately return ONLY dynamic variables (no config overrides) so this can
    never disrupt the agent's working configuration.
    """
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401

    data = request.get_json(silent=True) or {}
    caller = (data.get("caller_id") or data.get("from_number") or "").strip()
    name = _contact_name_for_number(caller, data.get("agent_id"))
    logger.info("conversation-init for caller=%s -> known=%s", caller, bool(name))

    dynamic_variables = {"caller_known": "true" if name else "false"}
    # Only set contact_name when we actually identified the caller. Omitting it
    # otherwise preserves whatever the call already passed (outbound campaigns
    # send contact_name at call time) instead of overriding it with a blank.
    if name:
        dynamic_variables["contact_name"] = name

    return jsonify({
        "type": "conversation_initiation_client_data",
        "dynamic_variables": dynamic_variables,
    })


@agent_tools_blueprint.route("/check-availability", methods=["POST"])
def check_availability():
    """AI receptionist asks for open slots. Body: { service, date (YYYY-MM-DD),
    agent_id }. Returns readable slots the agent reads to the caller."""
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401
    data = request.get_json(silent=True) or {}
    org_id = _org_for_agent(data.get("agent_id"))
    if not org_id:
        return jsonify({"available": False, "message": "Service de réservation indisponible."}), 200
    result = booking_service.availability_for_agent(
        org_id, (data.get("service") or "").strip(), (data.get("date") or "").strip()
    )
    return jsonify(result)


@agent_tools_blueprint.route("/book-appointment", methods=["POST"])
def book_appointment():
    """AI receptionist books a slot. Body: { service, date (YYYY-MM-DD),
    time (HH:MM), name, email, phone, agent_id, conversation_id }."""
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401
    data = request.get_json(silent=True) or {}
    org_id = _org_for_agent(data.get("agent_id"))
    if not org_id:
        return jsonify({"success": False, "message": "Service de réservation indisponible."}), 200
    result = booking_service.book_for_agent(
        org_id,
        service_name=(data.get("service") or "").strip(),
        date_str=(data.get("date") or "").strip(),
        time_str=(data.get("time") or "").strip(),
        name=(data.get("name") or "").strip() or None,
        email=(data.get("email") or "").strip() or None,
        phone=(data.get("phone") or data.get("caller_phone") or "").strip() or None,
        conversation_id=(data.get("conversation_id") or "").strip() or None,
    )
    return jsonify(result)


@agent_tools_blueprint.route("/cancel-appointment", methods=["POST"])
def cancel_appointment():
    """Cancel the caller's appointment. Body: { caller_phone, date?, agent_id }."""
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401
    data = request.get_json(silent=True) or {}
    org_id = _org_for_agent(data.get("agent_id"))
    if not org_id:
        return jsonify({"success": False, "message": "Service indisponible."}), 200
    return jsonify(booking_service.cancel_for_agent(
        org_id,
        phone=(data.get("caller_phone") or data.get("phone") or "").strip() or None,
        date_str=(data.get("date") or "").strip() or None,
    ))


@agent_tools_blueprint.route("/reschedule-appointment", methods=["POST"])
def reschedule_appointment():
    """Move the caller's appointment. Body: { new_date, new_time, caller_phone, date?, agent_id }."""
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401
    data = request.get_json(silent=True) or {}
    org_id = _org_for_agent(data.get("agent_id"))
    if not org_id:
        return jsonify({"success": False, "message": "Service indisponible."}), 200
    return jsonify(booking_service.reschedule_for_agent(
        org_id,
        phone=(data.get("caller_phone") or data.get("phone") or "").strip() or None,
        new_date=(data.get("new_date") or "").strip(),
        new_time=(data.get("new_time") or "").strip(),
        date_str=(data.get("date") or "").strip() or None,
    ))


# -- Restaurant: table reservations + orders ----------------------------------

@agent_tools_blueprint.route("/check-table-availability", methods=["POST"])
def check_table_availability():
    """Body: { date (YYYY-MM-DD), party_size, agent_id }."""
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401
    data = request.get_json(silent=True) or {}
    org_id = _org_for_agent(data.get("agent_id"))
    if not org_id:
        return jsonify({"available": False, "message": "Réservations indisponibles."}), 200
    try:
        party = int(data.get("party_size") or 2)
    except (ValueError, TypeError):
        party = 2
    return jsonify(restaurant_service.availability_for_agent(
        org_id, (data.get("date") or "").strip(), party))


@agent_tools_blueprint.route("/make-reservation", methods=["POST"])
def make_reservation():
    """Body: { date, time, party_size, name, phone, email, seating, requests,
    agent_id, conversation_id }."""
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401
    data = request.get_json(silent=True) or {}
    org_id = _org_for_agent(data.get("agent_id"))
    if not org_id:
        return jsonify({"success": False, "message": "Réservations indisponibles."}), 200
    try:
        party = int(data.get("party_size") or 2)
    except (ValueError, TypeError):
        party = 2
    return jsonify(restaurant_service.reserve_for_agent(
        org_id,
        date_str=(data.get("date") or "").strip(),
        time_str=(data.get("time") or "").strip(),
        party_size=party,
        name=(data.get("name") or "").strip() or None,
        phone=(data.get("phone") or data.get("caller_phone") or "").strip() or None,
        email=(data.get("email") or "").strip() or None,
        seating=(data.get("seating") or "").strip() or None,
        requests=(data.get("requests") or "").strip() or None,
        conversation_id=(data.get("conversation_id") or "").strip() or None,
    ))


@agent_tools_blueprint.route("/take-order", methods=["POST"])
def take_order():
    """Body: { items, fulfillment (pickup|delivery), date, time, name, phone,
    address, total, agent_id, conversation_id }."""
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401
    data = request.get_json(silent=True) or {}
    org_id = _org_for_agent(data.get("agent_id"))
    if not org_id:
        return jsonify({"success": False, "message": "Commandes indisponibles."}), 200
    return jsonify(restaurant_service.order_for_agent(
        org_id,
        items_text=(data.get("items") or "").strip(),
        fulfillment=(data.get("fulfillment") or "pickup").strip(),
        time_str=(data.get("time") or "").strip(),
        name=(data.get("name") or "").strip() or None,
        phone=(data.get("phone") or data.get("caller_phone") or "").strip() or None,
        address=(data.get("address") or "").strip() or None,
        total=data.get("total"),
        date_str=(data.get("date") or "").strip() or None,
        conversation_id=(data.get("conversation_id") or "").strip() or None,
    ))


@agent_tools_blueprint.route("/cancel-reservation", methods=["POST"])
def cancel_reservation():
    """Cancel the caller's reservation. Body: { caller_phone, date?, agent_id }."""
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401
    data = request.get_json(silent=True) or {}
    org_id = _org_for_agent(data.get("agent_id"))
    if not org_id:
        return jsonify({"success": False, "message": "Service indisponible."}), 200
    return jsonify(restaurant_service.cancel_reservation_for_agent(
        org_id,
        phone=(data.get("caller_phone") or data.get("phone") or "").strip() or None,
        date_str=(data.get("date") or "").strip() or None,
    ))


@agent_tools_blueprint.route("/reschedule-reservation", methods=["POST"])
def reschedule_reservation():
    """Move the caller's reservation. Body: { new_date, new_time, party_size?, caller_phone, date?, agent_id }."""
    if not _authorized():
        return jsonify({"success": False, "error": "unauthorized"}), 401
    data = request.get_json(silent=True) or {}
    org_id = _org_for_agent(data.get("agent_id"))
    if not org_id:
        return jsonify({"success": False, "message": "Service indisponible."}), 200
    return jsonify(restaurant_service.reschedule_reservation_for_agent(
        org_id,
        phone=(data.get("caller_phone") or data.get("phone") or "").strip() or None,
        new_date=(data.get("new_date") or "").strip(),
        new_time=(data.get("new_time") or "").strip(),
        party_size=data.get("party_size"),
        date_str=(data.get("date") or "").strip() or None,
    ))
