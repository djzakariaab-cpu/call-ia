"""Restaurant routes: menu, reservations, orders, settings (org-scoped).

Human-facing CRUD for the Restaurant dashboard. The AI receptionist creates
reservations/orders through the public agent-tools endpoints.
"""

import logging

from flask import Blueprint, request, jsonify, g

from app.services import (
    restaurant_service, restaurant_adapters, elevenlabs_service, auth_service,
    agent_org_service,
)
from app.services.url_guard import is_public_http_url
from app.services.plan_service import inbound_enabled_for_org
from app.routes.auth_routes import require_auth, require_org_role, ADMIN_ROLES

logger = logging.getLogger(__name__)

restaurant_blueprint = Blueprint("restaurant", __name__, url_prefix="/api/restaurant")


@restaurant_blueprint.before_request
def _gate_inbound():
    """Block the Restaurant API for orgs without the inbound add-on (members
    only; platform admins pass; unauthenticated falls through to the 401)."""
    if request.method == "OPTIONS":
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


def _org_id():
    return g.user.get("org_id") if g.get("user") else None


def _is_admin():
    return bool(g.get("user") and g.user.get("role") in ADMIN_ROLES)


def _num(name):
    v = request.args.get(name)
    try:
        return float(v) if v is not None else None
    except ValueError:
        return None


# -- Settings -----------------------------------------------------------------

@restaurant_blueprint.route("/settings", methods=["GET"])
@require_auth
def get_settings():
    s = restaurant_service.get_settings(_org_id())
    s["adapters"] = restaurant_adapters.available_adapters()
    return jsonify({"success": True, "settings": s})


@restaurant_blueprint.route("/settings", methods=["PUT"])
@require_org_role("org_admin")
def update_settings():
    data = request.get_json(silent=True) or {}
    # Reject an invalid integration webhook URL (empty clears it). This stops a
    # typo like "name@example.com" from silently breaking every reservation event.
    wh = data.get("webhook_url")
    if wh and not str(wh).strip().lower().startswith(("http://", "https://")):
        return jsonify({
            "success": False,
            "error": "Webhook URL must start with https:// (or leave it blank).",
        }), 400
    current = restaurant_service.get_settings(_org_id())
    if wh and wh != current.get("webhook_url") and not is_public_http_url(str(wh)):
        return jsonify({
            "success": False,
            "error": "Webhook URL must be a public internet address.",
        }), 400
    agent_id = data.get("inbound_agent_id")
    can_manage = bool(agent_id) and agent_org_service.can_manage(agent_id, g.user)
    if agent_id and not can_manage and agent_id != current.get("inbound_agent_id"):
        return jsonify({"success": False, "error": "Agent not found"}), 404
    s = restaurant_service.update_settings(_org_id(), **data)
    if can_manage:
        res = elevenlabs_service.attach_restaurant_tools(agent_id)
        s["restaurant_tools_attached"] = res.get("success", False)
        agent_org_service.set_mode(agent_id, "inbound")  # tag for the Studio filter
    return jsonify({"success": True, "settings": s})


# -- Menu ---------------------------------------------------------------------

@restaurant_blueprint.route("/menu", methods=["GET"])
@require_auth
def list_menu():
    active = request.args.get("active") in ("1", "true", "yes")
    return jsonify({"success": True, "menu": restaurant_service.list_menu(_org_id(), active)})


@restaurant_blueprint.route("/menu", methods=["POST"])
@require_org_role("org_admin")
def create_menu_item():
    data = request.get_json(silent=True) or {}
    if not (data.get("name") or "").strip():
        return jsonify({"success": False, "error": "name is required"}), 400
    return jsonify({"success": True, "item": restaurant_service.create_menu_item(_org_id(), **data)}), 201


@restaurant_blueprint.route("/menu/<item_id>", methods=["PATCH"])
@require_org_role("org_admin")
def update_menu_item(item_id):
    data = request.get_json(silent=True) or {}
    r = restaurant_service.update_menu_item(item_id, _org_id(), _is_admin(), **data)
    if r is None:
        return jsonify({"success": False, "error": "Not found"}), 404
    if r is False:
        return jsonify({"success": False, "error": "Forbidden"}), 403
    return jsonify({"success": True, "item": r})


@restaurant_blueprint.route("/menu/<item_id>", methods=["DELETE"])
@require_org_role("org_admin")
def delete_menu_item(item_id):
    r = restaurant_service.delete_menu_item(item_id, _org_id(), _is_admin())
    if r is None:
        return jsonify({"success": False, "error": "Not found"}), 404
    if r is False:
        return jsonify({"success": False, "error": "Forbidden"}), 403
    return jsonify({"success": True})


# -- Reservations -------------------------------------------------------------

@restaurant_blueprint.route("/availability", methods=["GET"])
@require_auth
def availability():
    date_str = request.args.get("date")
    party = request.args.get("party_size", "2")
    if not date_str:
        return jsonify({"success": False, "error": "date required"}), 400
    slots = restaurant_service.reservation_slots(_org_id(), date_str, int(party or 2))
    return jsonify({"success": True, "slots": slots})


@restaurant_blueprint.route("/reservations", methods=["GET"])
@require_auth
def list_reservations():
    return jsonify({
        "success": True,
        "reservations": restaurant_service.list_reservations(_org_id(), _num("from"), _num("to")),
    })


@restaurant_blueprint.route("/reservations", methods=["POST"])
@require_org_role("org_admin")
def create_reservation():
    data = request.get_json(silent=True) or {}
    if data.get("start_ts") is None:
        return jsonify({"success": False, "error": "start_ts required"}), 400
    r = restaurant_service.create_reservation(
        _org_id(), data.get("party_size", 2), float(data["start_ts"]),
        contact_name=data.get("contact_name"), contact_phone=data.get("contact_phone"),
        contact_email=data.get("contact_email"), seating_pref=data.get("seating_pref"),
        special_requests=data.get("special_requests"), source="manual",
    )
    if r is None:
        return jsonify({"success": False, "error": "No capacity at that time"}), 409
    return jsonify({"success": True, "reservation": r}), 201


@restaurant_blueprint.route("/reservations/<res_id>", methods=["PATCH"])
@require_org_role("org_admin")
def update_reservation(res_id):
    data = request.get_json(silent=True) or {}
    try:
        r = restaurant_service.update_reservation(res_id, _org_id(), _is_admin(), **data)
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    if r is None:
        return jsonify({"success": False, "error": "Not found"}), 404
    if r is False:
        return jsonify({"success": False, "error": "Forbidden"}), 403
    return jsonify({"success": True, "reservation": r})


# -- Orders -------------------------------------------------------------------

@restaurant_blueprint.route("/orders", methods=["GET"])
@require_auth
def list_orders():
    return jsonify({"success": True, "orders": restaurant_service.list_orders(_org_id())})


@restaurant_blueprint.route("/orders", methods=["POST"])
@require_org_role("org_admin")
def create_order():
    data = request.get_json(silent=True) or {}
    r = restaurant_service.create_order(
        _org_id(), data.get("items") or [],
        fulfillment=data.get("fulfillment"), requested_time_ts=data.get("requested_time_ts"),
        address=data.get("address"), total=data.get("total"),
        contact_name=data.get("contact_name"), contact_phone=data.get("contact_phone"),
        contact_email=data.get("contact_email"), notes=data.get("notes"), source="manual",
    )
    return jsonify({"success": True, "order": r}), 201


@restaurant_blueprint.route("/orders/<order_id>", methods=["PATCH"])
@require_org_role("org_admin")
def update_order(order_id):
    data = request.get_json(silent=True) or {}
    try:
        r = restaurant_service.update_order(order_id, _org_id(), _is_admin(), **data)
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    if r is None:
        return jsonify({"success": False, "error": "Not found"}), 404
    if r is False:
        return jsonify({"success": False, "error": "Forbidden"}), 403
    return jsonify({"success": True, "order": r})
