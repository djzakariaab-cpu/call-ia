"""Reception / inbound appointment routes.

Org-scoped management of bookable services, business hours, availability and
appointments for the Reception dashboard. The AI receptionist books through the
public agent-tools endpoints; this blueprint is the human-facing CRUD.
"""

import logging
import secrets

from flask import Blueprint, request, jsonify, g, redirect

from app.services import (
    booking_service, elevenlabs_service, google_calendar_service, auth_service,
    agent_org_service,
)
from app.services.plan_service import inbound_enabled_for_org
from app.routes.auth_routes import require_auth, require_org_role, ADMIN_ROLES
from config import GOOGLE_REDIRECT_URI

logger = logging.getLogger(__name__)

reception_blueprint = Blueprint("reception", __name__, url_prefix="/api/reception")


@reception_blueprint.before_request
def _gate_inbound():
    """Block the whole Reception API for orgs without the inbound add-on.

    Runs before each view's own auth decorator; it only blocks an authenticated
    member whose org has inbound disabled (platform admins always pass, and the
    public Google OAuth callback is exempt). Unauthenticated requests fall
    through so the view's require_auth returns the proper 401.
    """
    if request.method == "OPTIONS" or request.path.endswith("/google/callback"):
        return None
    header = request.headers.get("Authorization", "")
    token = header[7:] if header.startswith("Bearer ") else None
    user_id = auth_service.verify_token(token) if token else None
    user = auth_service.get_user(user_id) if user_id else None
    if not user or user.get("role") in ADMIN_ROLES:
        return None
    if not inbound_enabled_for_org(user.get("org_id")):
        return jsonify({
            "success": False, "code": "inbound_disabled",
            "error": "Inbound features are not enabled for your plan.",
        }), 403
    return None


def _org_id() -> str | None:
    return g.user.get("org_id") if g.get("user") else None


def _is_admin() -> bool:
    return bool(g.get("user") and g.user.get("role") in ADMIN_ROLES)


# -- Settings -----------------------------------------------------------------

@reception_blueprint.route("/settings", methods=["GET"])
@require_auth
def get_settings():
    settings = booking_service.get_settings(_org_id())
    # Whether the Google Calendar feature is available at all (creds configured).
    settings["google_configured"] = google_calendar_service.is_configured()
    return jsonify({"success": True, "settings": settings})


@reception_blueprint.route("/settings", methods=["PUT"])
@require_org_role("org_admin")
def update_settings():
    data = request.get_json(silent=True) or {}
    # Only an agent this org manages may become its receptionist: this edits the
    # agent's tools and routes its callers' bookings to this org.
    agent_id = data.get("inbound_agent_id")
    can_manage = bool(agent_id) and agent_org_service.can_manage(agent_id, g.user)
    if (agent_id and not can_manage
            and agent_id != booking_service.get_settings(_org_id()).get("inbound_agent_id")):
        return jsonify({"success": False, "error": "Agent not found"}), 404
    settings = booking_service.update_settings(
        _org_id(),
        timezone=data.get("timezone"),
        hours=data.get("hours"),
        slot_minutes=data.get("slot_minutes"),
        inbound_agent_id=data.get("inbound_agent_id"),
        reminders_enabled=data.get("reminders_enabled"),
    )
    # Designating a receptionist agent attaches the booking tools to it so it can
    # check availability + book during inbound calls. Best-effort.
    if can_manage:
        res = elevenlabs_service.attach_booking_tools(agent_id)
        settings["booking_tools_attached"] = res.get("success", False)
        agent_org_service.set_mode(agent_id, "inbound")  # tag for the Studio filter
    return jsonify({"success": True, "settings": settings})


# -- Services -----------------------------------------------------------------

@reception_blueprint.route("/services", methods=["GET"])
@require_auth
def list_services():
    active_only = request.args.get("active") in ("1", "true", "yes")
    return jsonify({
        "success": True,
        "services": booking_service.list_services(_org_id(), active_only=active_only),
    })


@reception_blueprint.route("/services", methods=["POST"])
@require_org_role("org_admin")
def create_service():
    data = request.get_json(silent=True) or {}
    if not (data.get("name") or "").strip():
        return jsonify({"success": False, "error": "name is required"}), 400
    svc = booking_service.create_service(
        _org_id(),
        name=data.get("name"),
        description=data.get("description"),
        duration_mins=data.get("duration_mins"),
        price=data.get("price"),
        mode=data.get("mode"),
        location=data.get("location"),
        confirm_channel=data.get("confirm_channel"),
        confirm_template=data.get("confirm_template"),
    )
    return jsonify({"success": True, "service": svc}), 201


@reception_blueprint.route("/services/<service_id>", methods=["PATCH"])
@require_org_role("org_admin")
def update_service(service_id):
    data = request.get_json(silent=True) or {}
    result = booking_service.update_service(
        service_id, _org_id(), _is_admin(), **data
    )
    if result is None:
        return jsonify({"success": False, "error": "Service not found"}), 404
    if result is False:
        return jsonify({"success": False, "error": "Forbidden"}), 403
    return jsonify({"success": True, "service": result})


@reception_blueprint.route("/services/<service_id>", methods=["DELETE"])
@require_org_role("org_admin")
def delete_service(service_id):
    result = booking_service.delete_service(service_id, _org_id(), _is_admin())
    if result is None:
        return jsonify({"success": False, "error": "Service not found"}), 404
    if result is False:
        return jsonify({"success": False, "error": "Forbidden"}), 403
    return jsonify({"success": True})


# -- Availability -------------------------------------------------------------

@reception_blueprint.route("/availability", methods=["GET"])
@require_auth
def availability():
    service_id = request.args.get("service_id")
    date_str = request.args.get("date")
    if not service_id or not date_str:
        return jsonify({"success": False, "error": "service_id and date required"}), 400
    slots = booking_service.available_slots(_org_id(), service_id, date_str)
    return jsonify({"success": True, "slots": slots})


# -- Appointments -------------------------------------------------------------

@reception_blueprint.route("/appointments", methods=["GET"])
@require_auth
def list_appointments():
    def _num(name):
        v = request.args.get(name)
        try:
            return float(v) if v is not None else None
        except ValueError:
            return None

    appts = booking_service.list_appointments(_org_id(), _num("from"), _num("to"))
    return jsonify({"success": True, "appointments": appts})


@reception_blueprint.route("/appointments", methods=["POST"])
@require_org_role("org_admin")
def create_appointment():
    data = request.get_json(silent=True) or {}
    service_id = data.get("service_id")
    start_ts = data.get("start_ts")
    if not service_id or start_ts is None:
        return jsonify({"success": False, "error": "service_id and start_ts required"}), 400
    appt = booking_service.create_appointment(
        _org_id(),
        service_id=service_id,
        start_ts=float(start_ts),
        contact_name=data.get("contact_name"),
        contact_phone=data.get("contact_phone"),
        contact_email=data.get("contact_email"),
        source="manual",
        notes=data.get("notes"),
        send_confirmation=bool(data.get("send_confirmation", True)),
    )
    if appt is None:
        return jsonify({"success": False, "error": "That time is no longer available"}), 409
    return jsonify({"success": True, "appointment": appt}), 201


@reception_blueprint.route("/appointments/<appt_id>", methods=["PATCH"])
@require_org_role("org_admin")
def update_appointment(appt_id):
    data = request.get_json(silent=True) or {}
    try:
        result = booking_service.update_appointment(
            appt_id, _org_id(), _is_admin(),
            status=data.get("status"), notes=data.get("notes"),
            start_ts=data.get("start_ts"),
        )
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    if result is None:
        return jsonify({"success": False, "error": "Appointment not found"}), 404
    if result is False:
        return jsonify({"success": False, "error": "Forbidden"}), 403
    return jsonify({"success": True, "appointment": result})


# -- Google Calendar connect / disconnect -------------------------------------

@reception_blueprint.route("/google/connect", methods=["GET"])
@require_org_role("org_admin")
def google_connect():
    """Return the Google consent URL for this org to start the OAuth flow."""
    if not google_calendar_service.is_configured():
        return jsonify({"success": False, "error": "Google Calendar is not configured"}), 400
    # Bind the flow to this browser, so nobody can be tricked into connecting
    # their calendar to someone else's organization.
    nonce = secrets.token_urlsafe(24)
    resp = jsonify({"success": True, "url": google_calendar_service.auth_url(_org_id(), nonce)})
    resp.set_cookie("g_oauth", nonce, max_age=600, httponly=True, samesite="Lax",
                    secure=GOOGLE_REDIRECT_URI.startswith("https"),
                    path="/api/reception/google")
    return resp


@reception_blueprint.route("/google/callback", methods=["GET"])
def google_callback():
    """Google redirects the browser here after consent. Public — the signed
    `state` identifies the org. Stores the refresh token, then bounces back to
    the Reception dashboard."""
    code = request.args.get("code")
    state = request.args.get("state")
    org_id = google_calendar_service.org_from_state(
        state, request.cookies.get("g_oauth")) if state else None
    ok = bool(code and org_id) and google_calendar_service.exchange_code(org_id, code)
    return redirect(f"/dashboard/reception?google={'connected' if ok else 'error'}")


@reception_blueprint.route("/google/disconnect", methods=["POST"])
@require_org_role("org_admin")
def google_disconnect():
    google_calendar_service.disconnect(_org_id())
    return jsonify({"success": True})
