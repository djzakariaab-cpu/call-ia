"""Organization (tenant) routes — members and invitations (Phase 3).

Org-management actions are gated by org role (require_org_role); platform staff
always pass. The invite preview/accept endpoints are public (no auth) so an
invited person can join before they have an account.
"""

import logging

from flask import Blueprint, g, jsonify, request

from app.routes.auth_routes import require_auth, require_org_role
from app.services import auth_service, org_service
from app.services.org_service import OrgError

logger = logging.getLogger(__name__)

org_blueprint = Blueprint("org", __name__, url_prefix="/api/org")


def _err(exc: OrgError):
    return jsonify({"success": False, "error": exc.message}), exc.status


@org_blueprint.route("", methods=["GET"])
@require_auth
def get_org():
    org = org_service.get_org(g.user.get("org_id"))
    if not org:
        return jsonify({"success": False, "error": "No organization"}), 404
    return jsonify({"success": True, "org": org})


@org_blueprint.route("", methods=["PATCH"])
@require_org_role("org_admin")
def update_org():
    data = request.get_json(silent=True) or {}
    org = org_service.update_org(g.user.get("org_id"), data.get("name"))
    if not org:
        return jsonify({"success": False, "error": "No organization"}), 404
    return jsonify({"success": True, "org": org})


@org_blueprint.route("/members", methods=["GET"])
@require_auth
def list_members():
    return jsonify(
        {"success": True, "members": org_service.list_members(g.user.get("org_id"))}
    )


@org_blueprint.route("/members/<user_id>", methods=["PATCH"])
@require_org_role("org_admin")
def set_member_role(user_id):
    data = request.get_json(silent=True) or {}
    try:
        member = org_service.set_member_role(
            g.user.get("org_id"), user_id, data.get("org_role"), g.user
        )
        return jsonify({"success": True, "member": member})
    except OrgError as exc:
        return _err(exc)


@org_blueprint.route("/members/<user_id>", methods=["DELETE"])
@require_org_role("org_admin")
def remove_member(user_id):
    if user_id == g.user_id:
        return jsonify({"success": False, "error": "You can't remove yourself."}), 400
    try:
        org_service.remove_member(g.user.get("org_id"), user_id, g.user)
        return jsonify({"success": True})
    except OrgError as exc:
        return _err(exc)


@org_blueprint.route("/invites", methods=["GET"])
@require_org_role("org_admin")
def list_invites():
    return jsonify(
        {"success": True, "invites": org_service.list_invites(g.user.get("org_id"))}
    )


@org_blueprint.route("/invites", methods=["POST"])
@require_org_role("org_admin")
def create_invite():
    data = request.get_json(silent=True) or {}
    if not (data.get("email") or "").strip():
        return jsonify({"success": False, "error": "An email is required."}), 400
    # Build the accept link against the caller's origin (single-origin demo).
    base_url = request.headers.get("Origin") or request.host_url
    try:
        invite = org_service.create_invite(
            g.user.get("org_id"),
            data["email"].strip(),
            data.get("org_role") or "org_member",
            g.user_id,
            base_url=base_url,
        )
        return jsonify({"success": True, "invite": invite}), 201
    except OrgError as exc:
        return _err(exc)


@org_blueprint.route("/invites/<invite_id>", methods=["DELETE"])
@require_org_role("org_admin")
def revoke_invite(invite_id):
    ok = org_service.revoke_invite(g.user.get("org_id"), invite_id)
    return jsonify({"success": ok}), (200 if ok else 404)


# --- Public (no auth): preview + accept an invitation ------------------------


@org_blueprint.route("/invites/<token>/preview", methods=["GET"])
def preview_invite(token):
    preview = org_service.get_invite_preview(token)
    if not preview:
        return jsonify({"success": False, "error": "Invalid invitation"}), 404
    return jsonify({"success": True, "invite": preview})


@org_blueprint.route("/invites/<token>/accept", methods=["POST"])
def accept_invite(token):
    from app.services import rate_limit
    from app.routes.auth_routes import _client_ip

    if not rate_limit.allow(f"invite:ip:{_client_ip()}", 10, 3600):
        return jsonify({"success": False, "error": "Too many attempts. Please try again later."}), 429
    data = request.get_json(silent=True) or {}
    try:
        user = org_service.accept_invite(
            token, data.get("name"), data.get("password"), data.get("phone")
        )
        token_str = auth_service.create_token(user["id"])
        return jsonify({"success": True, "token": token_str, "user": user}), 201
    except OrgError as exc:
        return _err(exc)
