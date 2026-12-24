"""Campaign (bulk calling) and scheduled-call endpoints.

Campaigns dial a whole contact list with one agent; scheduled calls fire a
single call at a set time. Both are executed by the background dispatcher --
these routes only manage state. Scoped by user like contacts/calls.
"""

import logging
import time
from datetime import datetime

from flask import Blueprint, request, jsonify, g

from app.services import campaign_service, contact_service, schedule_service, phone_service
from app.services import plan_service
from app.routes.auth_routes import require_auth, ADMIN_ROLES

logger = logging.getLogger(__name__)

campaign_blueprint = Blueprint("campaigns", __name__, url_prefix="/api")


def _is_admin() -> bool:
    return bool(g.get("user") and g.user.get("role") in ADMIN_ROLES)


def _parse_when(value) -> float | None:
    """Accept epoch seconds or an ISO datetime string; None when absent/invalid."""
    if value in (None, ""):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        pass
    try:
        return datetime.fromisoformat(str(value)).timestamp()
    except ValueError:
        return None


# --- Campaigns -----------------------------------------------------------------


@campaign_blueprint.route("/campaigns", methods=["POST"])
@require_auth
def create_campaign():
    """Create a campaign from the caller's contacts.

    Body: { name, agentId?, contactIds?: [...], allContacts?: true,
            maxConcurrent?, maxAttempts?, retryDelaySecs?, scheduledAt? }
    Without contactIds, allContacts=true takes every contact the user owns.
    """
    # Bulk campaigns are a paid feature (Starter+).
    if not _is_admin() and not plan_service.has_feature(g.user, "campaigns"):
        return jsonify(
            {
                "success": False,
                "error": "Bulk campaigns are available on a paid plan — upgrade to launch one.",
                "code": "plan_restricted",
            }
        ), 403

    data = request.get_json(silent=True) or {}

    contact_ids = data.get("contactIds")
    if not contact_ids and not data.get("allContacts"):
        return jsonify(
            {"success": False, "error": "Provide contactIds or allContacts=true"}
        ), 400

    contacts = contact_service.list_contacts(user_id=g.user_id, is_admin=_is_admin())
    if contact_ids:
        wanted = set(contact_ids)
        contacts = [c for c in contacts if c["id"] in wanted]
    if not contacts:
        return jsonify({"success": False, "error": "No matching contacts"}), 400

    rows = [
        {
            "contact_id": c["id"],
            "phone_number": c["phone_number"],
            "contact_name": f"{c['first_name']} {c['last_name']}".strip(),
        }
        for c in contacts
        if c.get("phone_number")
    ]
    invalid = [r for r in rows if not phone_service.is_valid_phone_number(r["phone_number"])]
    rows = [r for r in rows if phone_service.is_valid_phone_number(r["phone_number"])]
    if not rows:
        return jsonify({"success": False, "error": "No contacts with a valid phone number"}), 400

    scheduled_at = _parse_when(data.get("scheduledAt"))
    campaign = campaign_service.create_campaign(
        name=data.get("name") or "",
        agent_id=(data.get("agentId") or "").strip() or None,
        contacts=rows,
        user_id=g.user_id,
        max_concurrent=data.get("maxConcurrent") or 1,
        max_attempts=data.get("maxAttempts") or 2,
        retry_delay_secs=data.get("retryDelaySecs") or 600,
        scheduled_at=scheduled_at,
    )
    return jsonify(
        {
            "success": True,
            "campaign": campaign,
            "queued": len(rows),
            "skipped_invalid": len(invalid),
        }
    ), 201


@campaign_blueprint.route("/campaigns", methods=["GET"])
@require_auth
def list_campaigns():
    campaigns = campaign_service.list_campaigns(user_id=g.user_id, is_admin=_is_admin())
    return jsonify({"success": True, "count": len(campaigns), "campaigns": campaigns})


@campaign_blueprint.route("/campaigns/<campaign_id>", methods=["GET"])
@require_auth
def get_campaign(campaign_id):
    campaign = campaign_service.get_campaign(
        campaign_id, user_id=g.user_id, is_admin=_is_admin()
    )
    if not campaign:
        return jsonify({"success": False, "error": "Campaign not found"}), 404
    campaign["items"] = campaign_service.get_items(
        campaign_id, user_id=g.user_id, is_admin=_is_admin()
    )
    return jsonify({"success": True, "campaign": campaign})


@campaign_blueprint.route("/campaigns/<campaign_id>/start", methods=["POST"])
@require_auth
def start_campaign(campaign_id):
    # Don't start dialing a whole list when the plan can't place a single call.
    allowed, reason = plan_service.check_can_call(g.user)
    if not allowed:
        return jsonify({"success": False, "error": reason, "code": "minute_limit"}), 402
    return _transition(campaign_id, "running")


@campaign_blueprint.route("/campaigns/<campaign_id>/pause", methods=["POST"])
@require_auth
def pause_campaign(campaign_id):
    return _transition(campaign_id, "paused")


@campaign_blueprint.route("/campaigns/<campaign_id>/cancel", methods=["POST"])
@require_auth
def cancel_campaign(campaign_id):
    return _transition(campaign_id, "canceled")


def _transition(campaign_id: str, status: str):
    result = campaign_service.set_status(
        campaign_id, status, user_id=g.user_id, is_admin=_is_admin()
    )
    if result is None:
        return jsonify({"success": False, "error": "Campaign not found"}), 404
    if "error" in result:
        return jsonify({"success": False, "error": result["error"]}), 409
    return jsonify({"success": True, "campaign": result})


@campaign_blueprint.route("/campaigns/<campaign_id>", methods=["DELETE"])
@require_auth
def delete_campaign(campaign_id):
    if not campaign_service.delete_campaign(
        campaign_id, user_id=g.user_id, is_admin=_is_admin()
    ):
        return jsonify(
            {"success": False, "error": "Campaign not found (or still running)"}
        ), 404
    return jsonify({"success": True})


# --- Scheduled single calls ------------------------------------------------------


@campaign_blueprint.route("/scheduled-calls", methods=["POST"])
@require_auth
def create_scheduled_call():
    """Schedule one call. Body: { phoneNumber, scheduledAt, contactName?, agentId?, contactId? }"""
    data = request.get_json(silent=True) or {}

    phone_number = (data.get("phoneNumber") or "").strip()
    if not phone_number:
        return jsonify({"success": False, "error": "phoneNumber is required"}), 400
    if not phone_service.is_valid_phone_number(phone_number):
        return jsonify({"success": False, "error": "Invalid phone number"}), 400

    scheduled_at = _parse_when(data.get("scheduledAt"))
    if scheduled_at is None:
        return jsonify(
            {"success": False, "error": "scheduledAt is required (epoch seconds or ISO datetime)"}
        ), 400
    if scheduled_at <= time.time():
        return jsonify({"success": False, "error": "scheduledAt must be in the future"}), 400

    row = schedule_service.create(
        phone_number=phone_number,
        scheduled_at=scheduled_at,
        contact_name=data.get("contactName") or "",
        agent_id=(data.get("agentId") or "").strip() or None,
        contact_id=data.get("contactId"),
        user_id=g.user_id,
    )
    return jsonify({"success": True, "scheduled_call": row}), 201


@campaign_blueprint.route("/scheduled-calls", methods=["GET"])
@require_auth
def list_scheduled_calls():
    rows = schedule_service.list(user_id=g.user_id, is_admin=_is_admin())
    return jsonify({"success": True, "count": len(rows), "scheduled_calls": rows})


@campaign_blueprint.route("/scheduled-calls/<scheduled_id>", methods=["DELETE"])
@require_auth
def cancel_scheduled_call(scheduled_id):
    result = schedule_service.cancel(scheduled_id, user_id=g.user_id, is_admin=_is_admin())
    if result is None:
        return jsonify({"success": False, "error": "Scheduled call not found"}), 404
    if "error" in result:
        return jsonify({"success": False, "error": result["error"]}), 409
    return jsonify({"success": True, "scheduled_call": result})
