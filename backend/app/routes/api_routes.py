import json
import logging
import os
import re

from flask import Blueprint, request, jsonify, send_file, g

from app.services import elevenlabs_service, conversation_service
from app.services import contact_service, agent_service, auth_service
from app.services import analytics_service, telephony_service, call_runner
from app.services import plan_service, feed_service, lead_service, agent_ai_service
from app.services import agent_org_service, org_service, rate_limit, voice_org_service
from app.services.elevenlabs_service import (
    DEFAULT_LLM,
    DEFAULT_TTS_MODEL,
    SUPPORTED_TTS_MODELS,
)
from app.routes.auth_routes import (
    require_auth,
    require_admin,
    require_superadmin,
    require_org_role,
    ADMIN_ROLES,
)
from config import DATABASE_URL, RECORDINGS_DIR, AI_BUILD_MAX_PER_HOUR

logger = logging.getLogger(__name__)

api_blueprint = Blueprint("api", __name__, url_prefix="/api")


def _is_admin() -> bool:
    return bool(g.get("user") and g.user.get("role") in ADMIN_ROLES)


def _agent_manage_or_404(agent_id: str):
    """None if the caller may manage this ElevenLabs agent, else a 404 response.

    Returns 404 (not 403) for another org's agent so its existence isn't leaked.
    """
    if agent_org_service.can_manage(agent_id, g.user):
        return None
    return jsonify({"success": False, "error": "Agent not found"}), 404


def _require_feature(feature: str, label: str):
    """None if the caller's plan includes `feature`, else a 403 response.

    Platform staff always pass. Used to plan-gate routes that already pass
    require_org_role (so `g.user` is set).
    """
    if g.user.get("role") in ADMIN_ROLES:
        return None
    if plan_service.has_feature(g.user, feature):
        return None
    return jsonify(
        {
            "success": False,
            "error": f"{label} is available on a higher plan — upgrade to unlock it.",
            "code": "plan_restricted",
        }
    ), 403


@api_blueprint.route("/make-call", methods=["POST"])
@require_auth
def api_make_call():
    """Initiate an outbound call run entirely by the ElevenLabs agent."""
    try:
        data = request.get_json(silent=True) or {}

        if not data.get("phoneNumber"):
            return jsonify({"success": False, "error": "Phone number is required"}), 400

        result = call_runner.place_call(
            phone_number=data.get("phoneNumber"),
            contact_name=data.get("contactName") or "",
            agent_id=data.get("agentId"),
            user_id=g.user_id,
        )
        if not result.get("success"):
            if result.get("code") == "minute_limit":
                status = 402
            elif result.get("code") in ("country_blocked", "agent_forbidden", "plan_restricted"):
                status = 403
            elif "phone number" in (result.get("error") or "").lower():
                status = 400
            else:
                status = 502
            return jsonify(result), status
        return jsonify(result)
    except Exception as exc:
        logger.exception("Exception in make-call endpoint")
        return jsonify({"success": False, "error": "Server error"}), 500


@api_blueprint.route("/calls/<session_id>/hangup", methods=["POST"])
@require_auth
def hangup_call(session_id):
    """Hang up a live call associated with a session."""
    session = conversation_service.get_session(session_id)
    if not session or (not _is_admin() and session.get("user_id") != g.user_id):
        return jsonify({"success": False, "error": "Session not found"}), 404
    call_sid = session.get("call_sid")
    if not call_sid:
        return jsonify({"success": False, "error": "No call to hang up"}), 400

    result = telephony_service.end_call(call_sid)
    if not result["success"]:
        return jsonify(result), 502
    conversation_service.update_session(session_id, status="canceled")
    return jsonify({"success": True, "status": "canceled"})


@api_blueprint.route("/sessions", methods=["GET"])
@require_auth
def list_sessions():
    """List call sessions (admins see all; clients see their own)."""
    sessions = conversation_service.list_sessions(
        user_id=g.user_id, is_admin=_is_admin()
    )
    return jsonify({"success": True, "count": len(sessions), "sessions": sessions})


@api_blueprint.route("/sessions/<session_id>", methods=["GET"])
@require_auth
def get_session(session_id):
    """Fetch a call session and its outcome (populated by the post-call webhook)."""
    session = conversation_service.get_session(session_id)
    if not session or (not _is_admin() and session.get("user_id") != g.user_id):
        return jsonify({"success": False, "error": "Session not found"}), 404
    return jsonify({"success": True, "session": session})


@api_blueprint.route("/leads", methods=["GET"])
@require_auth
def list_leads():
    """List captured leads (admins see all; clients see their own)."""
    leads = lead_service.list_leads(user_id=g.user_id, is_admin=_is_admin())
    return jsonify({"success": True, "count": len(leads), "leads": leads})


@api_blueprint.route("/leads/clear", methods=["POST"])
@require_auth
def clear_leads():
    """Bulk-delete treated leads. Body: { statuses?: [...] }.

    Defaults to clearing contacted/won/lost (the "treated" leads), keeping the
    pending "new" work queue. Scoped to the caller's tenant.
    """
    data = request.get_json(silent=True) or {}
    statuses = data.get("statuses")
    if statuses is not None and not isinstance(statuses, list):
        return jsonify({"success": False, "error": "statuses must be a list"}), 400
    deleted = lead_service.clear_leads(
        user_id=g.user_id, is_admin=_is_admin(), statuses=statuses
    )
    return jsonify({"success": True, "deleted": deleted})


@api_blueprint.route("/leads/<lead_id>", methods=["GET"])
@require_auth
def get_lead(lead_id):
    """Return a single lead enriched with its call history."""
    result = lead_service.get_lead_detail(
        lead_id, user_id=g.user_id, is_admin=_is_admin()
    )
    if result is None:
        return jsonify({"success": False, "error": "Lead not found"}), 404
    if result is False:
        return jsonify({"success": False, "error": "Forbidden"}), 403
    return jsonify({"success": True, "lead": result})


@api_blueprint.route("/leads/<lead_id>", methods=["PATCH"])
@require_auth
def update_lead(lead_id):
    """Update a lead's status / assignee. Body: { status?, assigned_to? }."""
    data = request.get_json(silent=True) or {}
    try:
        result = lead_service.update_lead(
            lead_id,
            user_id=g.user_id,
            is_admin=_is_admin(),
            status=data.get("status"),
            assigned_to=data.get("assigned_to"),
        )
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    if result is None:
        return jsonify({"success": False, "error": "Lead not found"}), 404
    if result is False:
        return jsonify({"success": False, "error": "Forbidden"}), 403
    return jsonify({"success": True, "lead": result})


@api_blueprint.route("/leads/<lead_id>", methods=["DELETE"])
@require_auth
def delete_lead(lead_id):
    """Delete a single lead."""
    result = lead_service.delete_lead(
        lead_id, user_id=g.user_id, is_admin=_is_admin()
    )
    if result is None:
        return jsonify({"success": False, "error": "Lead not found"}), 404
    if result is False:
        return jsonify({"success": False, "error": "Forbidden"}), 403
    return jsonify({"success": True})


# IDs used to build on-disk paths (recordings/<id>.mp3|json). Strict charset so
# a crafted id (e.g. "..\\..\\x" on Windows) can never escape RECORDINGS_DIR.
_SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,128}$")


def _session_for_media(session_id: str):
    """(session, None) if the caller may access this call's media, else (None, response)."""
    if not _SAFE_ID.match(session_id or ""):
        return None, (jsonify({"success": False, "error": "Session not found"}), 404)
    session = conversation_service.get_session(session_id)
    if not session or (not _is_admin() and session.get("user_id") != g.user_id):
        return None, (jsonify({"success": False, "error": "Session not found"}), 404)
    cid = session.get("conversation_id")
    if not cid or not _SAFE_ID.match(cid):
        return None, (jsonify({"success": False, "error": "No conversation for session"}), 404)
    return session, None


def _conversation_access_or_404(conversation_id: str):
    """None if the caller may access this ElevenLabs conversation, else a 404.

    Platform staff: any. Others: only conversations run by an agent their org
    owns, or that belong to one of their own call sessions."""
    if not _SAFE_ID.match(conversation_id or ""):
        return jsonify({"success": False, "error": "Not found"}), 404
    if _is_admin():
        return None
    if conversation_service.user_owns_conversation(conversation_id, g.user_id):
        return None
    agent_id = None
    json_path = os.path.join(RECORDINGS_DIR, f"{conversation_id}.json")
    try:
        if os.path.exists(json_path):
            with open(json_path, "r", encoding="utf-8") as f:
                agent_id = (json.load(f) or {}).get("agent_id")
        else:
            agent_id = (elevenlabs_service.get_conversation_details(conversation_id) or {}).get("agent_id")
    except Exception:
        agent_id = None
    if agent_id and agent_org_service.can_manage(agent_id, g.user):
        return None
    return jsonify({"success": False, "error": "Not found"}), 404


@api_blueprint.route("/sessions/<session_id>/audio", methods=["GET"])
@require_auth
def get_session_audio(session_id):
    """Download the call recording for a session.

    Serves the locally saved file if present; otherwise fetches it from
    ElevenLabs on demand and caches it to disk.
    """
    session, denied = _session_for_media(session_id)
    if denied:
        return denied
    conversation_id = session["conversation_id"]

    path = os.path.join(RECORDINGS_DIR, f"{conversation_id}.mp3")
    if not os.path.exists(path):
        path = elevenlabs_service.download_conversation_audio(
            conversation_id, RECORDINGS_DIR
        )
        if not path:
            return jsonify(
                {"success": False, "error": "Recording not available yet"}
            ), 404

    return send_file(path, mimetype="audio/mpeg", as_attachment=False)


@api_blueprint.route("/sessions/<session_id>/transcript", methods=["GET"])
@require_auth
def get_session_transcript(session_id):
    """Return the conversation transcript (JSON).

    Serves the locally saved transcript if present; otherwise fetches it from
    ElevenLabs on demand and caches it to disk.
    """
    session, denied = _session_for_media(session_id)
    if denied:
        return denied
    conversation_id = session["conversation_id"]

    json_path = os.path.join(RECORDINGS_DIR, f"{conversation_id}.json")
    if not os.path.exists(json_path):
        json_path = elevenlabs_service.save_transcript(conversation_id, RECORDINGS_DIR)
        if not json_path:
            return jsonify(
                {"success": False, "error": "Transcript not available yet"}
            ), 404

    with open(json_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    return jsonify({"success": True, "transcript": data.get("transcript"), "conversation": data})


@api_blueprint.route("/agent-info", methods=["GET"])
@require_admin
def agent_info():
    """Return the ElevenLabs agent configuration."""
    config = elevenlabs_service.get_agent_config()
    if not config:
        return jsonify({"success": False, "error": "Failed to retrieve agent info"}), 502
    return jsonify({"success": True, "agent_info": config})


@api_blueprint.route("/elevenlabs-agents", methods=["GET"])
@require_auth
def list_elevenlabs_agents():
    """List the ElevenLabs agents this user can call with (their org's + shared)."""
    agents = elevenlabs_service.list_agents()
    default_id = elevenlabs_service.agent_id
    for a in agents:
        a["is_default"] = a["agent_id"] == default_id
    agents = agent_org_service.usable_for_calls(agents, g.user)
    return jsonify({"success": True, "agents": agents})


# --- Agent Studio (create / fine-tune real ElevenLabs agents) -----------------
# Open to org admins; each org sees and manages only its own agents (platform
# staff see all). Shared/platform agents are managed by platform staff only.


@api_blueprint.route("/elevenlabs/agents", methods=["GET"])
@require_org_role("org_admin")
def list_elevenlabs_agents_detailed():
    """Agents enriched with config (language/LLM/voice) + local call stats."""
    from sqlalchemy import case, func
    from app.db import Call, db_session

    agents = agent_org_service.visible_for_studio(
        elevenlabs_service.list_agents_detailed(), g.user
    )

    # This month's local performance per agent, in one grouped query.
    from app.services.plan_service import _month_period

    period_start, _ = _month_period()
    with db_session() as db:
        rows = (
            db.query(
                Call.agent_id,
                func.count(Call.session_id),
                func.coalesce(func.sum(Call.duration_secs), 0.0),
                func.sum(case((Call.call_successful == "success", 1), else_=0)),
            )
            .filter(Call.direction == "outbound", Call.created_at >= period_start)
            .group_by(Call.agent_id)
            .all()
        )
    stats = {
        agent_id: {
            "calls": count,
            "minutes": round((secs or 0) / 60, 1),
            "successful": int(success or 0),
        }
        for agent_id, count, secs, success in rows
    }
    modes = agent_org_service.mode_map()
    for a in agents:
        a["stats"] = stats.get(a["agent_id"], {"calls": 0, "minutes": 0, "successful": 0})
        a["mode"] = modes.get(a["agent_id"], "outbound")
    return jsonify({"success": True, "agents": agents})


@api_blueprint.route("/elevenlabs/agents/<agent_id>/mode", methods=["POST"])
@require_org_role("org_admin")
def set_agent_mode(agent_id):
    """Tag an agent as inbound / outbound / both (Studio filter). Body: { mode }."""
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    mode = (request.get_json(silent=True) or {}).get("mode")
    if mode not in ("outbound", "inbound", "both"):
        return jsonify({"success": False, "error": "mode must be outbound|inbound|both"}), 400
    agent_org_service.set_mode(agent_id, mode)
    return jsonify({"success": True, "mode": mode})


@api_blueprint.route("/elevenlabs/ai-status", methods=["GET"])
@require_org_role("org_admin")
def elevenlabs_ai_status():
    """Whether the natural-language AI builder is available to this caller.

    Requires both the Anthropic key (configured) AND the plan's `ai_builder`
    feature (Pro+); the UI hides the builder when this is false.
    """
    available = agent_ai_service.is_available() and (
        g.user.get("role") in ADMIN_ROLES or plan_service.has_feature(g.user, "ai_builder")
    )
    return jsonify({"success": True, "available": available})


@api_blueprint.route("/elevenlabs/agents/ai-build", methods=["POST"])
@require_org_role("org_admin")
def ai_build_agent():
    """Generate (or fine-tune) an agent from a natural-language prompt and apply
    it directly to a real ElevenLabs agent.

    Body: { description, agent_id? }. With agent_id the prompt fine-tunes that
    existing agent; without it a brand-new agent is created. Either way the
    result goes live immediately.
    """
    denied = _require_feature("ai_builder", "The AI agent builder")
    if denied:
        return denied

    data = request.get_json(silent=True) or {}
    description = (data.get("description") or "").strip()
    agent_id = data.get("agent_id")  # present => fine-tune an existing agent
    if not description:
        return jsonify({"success": False, "error": "Describe what you want the agent to do."}), 400

    # Throttle the builder per org: each build is an Opus request, so cap the
    # rate even though the route is already org-admin-gated (cost protection).
    org_key = f"aibuild:{g.user.get('org_id') or g.user_id}"
    if not rate_limit.allow(org_key, limit=AI_BUILD_MAX_PER_HOUR, per_seconds=3600):
        return jsonify({
            "success": False,
            "error": "Too many AI builds in the last hour — please try again later.",
        }), 429

    if agent_id:
        denied = _agent_manage_or_404(agent_id)
        if denied:
            return denied

    # Only voices this org may use (no other org's private clones) and that
    # still work (no retiring Default voices, no owner-disabled voices).
    voices = voice_org_service.scope_voices(
        elevenlabs_service.list_voices(include_unusable=False), g.user
    )
    current = None
    if agent_id:
        current = elevenlabs_service.get_agent_full(agent_id)
        if not current:
            return jsonify({"success": False, "error": "Agent not found"}), 404

    gen = agent_ai_service.generate_agent_config(
        description=description,
        mode="edit" if agent_id else "create",
        current=current,
        voices=voices,
    )
    if not gen.get("success"):
        return jsonify(gen), 502
    fields = gen["fields"]

    if agent_id:
        result = elevenlabs_service.update_agent_remote(agent_id, fields)
        new_id = agent_id
    else:
        result = elevenlabs_service.create_agent_remote(fields)
        new_id = result.get("agent_id")
    if not result.get("success"):
        return jsonify(result), 502
    if not agent_id:
        agent_org_service.set_owner(new_id, g.user.get("org_id"), g.user_id)

    # Auto-hangup + human transfer + post-call lead capture, so the tuned agent
    # behaves like the built-in agents (heals on re-save of an existing one).
    elevenlabs_service.provision_agent_defaults(new_id)

    full = elevenlabs_service.get_agent_full(new_id) or fields
    return jsonify({"success": True, "agent_id": new_id, "agent": full, "created": not agent_id})


@api_blueprint.route("/elevenlabs/agents/<agent_id>/duplicate", methods=["POST"])
@require_org_role("org_admin")
def duplicate_elevenlabs_agent(agent_id):
    """Clone an agent as a starting point for a new variant."""
    denied = _require_feature("agent_studio", "Agent Studio")
    if denied:
        return denied
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    source = elevenlabs_service.get_agent_full(agent_id)
    if not source:
        return jsonify({"success": False, "error": "Agent not found"}), 404
    fields = {
        key: source.get(key)
        for key in (
            "language",
            "first_message",
            "system_prompt",
            "llm",
            "temperature",
            "voice_id",
            "stability",
            "similarity_boost",
            "speed",
            "max_duration_secs",
        )
        if source.get(key) is not None
    }
    fields["name"] = f"{source.get('name') or 'Agent'} (copy)"
    result = elevenlabs_service.create_agent_remote(fields)
    if not result.get("success"):
        return jsonify(result), 502
    agent_org_service.set_owner(result.get("agent_id"), g.user.get("org_id"), g.user_id)
    elevenlabs_service.provision_agent_defaults(result.get("agent_id"))
    return jsonify(result), 201


@api_blueprint.route("/elevenlabs/voices", methods=["GET"])
@require_org_role("org_admin")
def list_voices():
    # Shared library voices for everyone + this org's own cloned voices (each
    # flagged `owned` so the UI can offer delete on the org's clones).
    voices = voice_org_service.scope_voices(elevenlabs_service.list_voices(), g.user)
    return jsonify({"success": True, "voices": voices})


# Audio up to ~10 MB for a voice clone (1-3 min of clean audio).
_VOICE_MAX_BYTES = 10 * 1024 * 1024
_VOICE_ALLOWED_EXT = {".mp3", ".wav", ".m4a", ".ogg", ".flac", ".webm"}


@api_blueprint.route("/elevenlabs/voices/clone", methods=["POST"])
@require_org_role("org_admin")
def clone_voice():
    """Clone a voice from uploaded audio (Instant Voice Cloning), private to the
    org. multipart/form-data: name, consent=true, description?, files[]=<audio>."""
    denied = _require_feature("agent_studio", "Voice cloning")
    if denied:
        return denied
    name = (request.form.get("name") or "").strip()
    if not name:
        return jsonify({"success": False, "error": "A voice name is required."}), 400
    # Legal: only clone voices you have the right to. Hard-require explicit consent.
    if (request.form.get("consent") or "").lower() not in ("1", "true", "yes", "on"):
        return jsonify({
            "success": False,
            "error": "You must confirm you have permission to clone this voice.",
        }), 400

    uploads = request.files.getlist("files")
    if not uploads:
        return jsonify({"success": False, "error": "Upload at least one audio sample."}), 400

    files = []
    for up in uploads:
        if not up or not up.filename:
            continue
        ext = os.path.splitext(up.filename)[1].lower()
        if ext not in _VOICE_ALLOWED_EXT:
            return jsonify({"success": False, "error": f"Unsupported audio type {ext or '?'}."}), 400
        content = up.read()
        if len(content) > _VOICE_MAX_BYTES:
            return jsonify({"success": False, "error": "Each audio file must be under 10 MB."}), 413
        if content:
            files.append((up.filename, content, up.mimetype or "audio/mpeg"))
    if not files:
        return jsonify({"success": False, "error": "No valid audio provided."}), 400

    result = elevenlabs_service.clone_voice(name, files, request.form.get("description"))
    if not result.get("success"):
        return jsonify(result), 502
    voice_org_service.set_owner(result["voice_id"], g.user.get("org_id"), g.user_id, name)
    return jsonify({"success": True, "voice_id": result["voice_id"], "name": name}), 201


@api_blueprint.route("/elevenlabs/voices/<voice_id>", methods=["DELETE"])
@require_org_role("org_admin")
def delete_voice(voice_id):
    """Delete one of the org's cloned voices."""
    denied = _require_feature("agent_studio", "Voice cloning")
    if denied:
        return denied
    if not voice_org_service.can_manage(voice_id, g.user):
        # 404 (not 403) so we don't reveal another org's private voice exists.
        return jsonify({"success": False, "error": "Voice not found"}), 404
    result = elevenlabs_service.delete_voice(voice_id)
    if not result.get("success"):
        return jsonify(result), 502
    voice_org_service.delete_owner(voice_id)
    return jsonify({"success": True})


@api_blueprint.route("/elevenlabs/llms", methods=["GET"])
@require_org_role("org_admin")
def list_llms():
    """LLM and TTS-model menus for the agent studio.

    Both come from elevenlabs_service so the backend stays the single source of
    truth and the frontend never hardcodes a model id.
    """
    return jsonify(
        {
            "success": True,
            "llms": elevenlabs_service.SUPPORTED_LLMS,
            "tts_models": SUPPORTED_TTS_MODELS,
            "defaults": {"llm": DEFAULT_LLM, "model_id": DEFAULT_TTS_MODEL},
        }
    )


@api_blueprint.route("/elevenlabs/agents/<agent_id>", methods=["GET"])
@require_org_role("org_admin")
def get_elevenlabs_agent(agent_id):
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    config = elevenlabs_service.get_agent_full(agent_id)
    if not config:
        return jsonify({"success": False, "error": "Agent not found"}), 404
    return jsonify({"success": True, "agent": config})


def _agent_fields_from_request() -> tuple[dict, str | None]:
    """Extract + validate studio fields from the request body."""
    data = request.get_json(silent=True) or {}
    fields = {
        key: data.get(key)
        for key in (
            "name",
            "language",
            "first_message",
            "system_prompt",
            "llm",
            "temperature",
            "voice_id",
            "model_id",
            "stability",
            "similarity_boost",
            "speed",
            "max_duration_secs",
        )
        if key in data
    }
    if "name" in fields and not (fields["name"] or "").strip():
        return fields, "name cannot be empty"
    if "temperature" in fields and fields["temperature"] is not None:
        try:
            if not 0 <= float(fields["temperature"]) <= 1:
                return fields, "temperature must be between 0 and 1"
        except (TypeError, ValueError):
            return fields, "temperature must be a number"
    if not voice_org_service.can_use(fields.get("voice_id"), g.user):
        return fields, "Voice not found"
    return fields, None


@api_blueprint.route("/elevenlabs/agents", methods=["POST"])
@require_org_role("org_admin")
def create_elevenlabs_agent():
    """Create a brand-new agent. Requires name, voice, prompt, first message."""
    denied = _require_feature("agent_studio", "Agent Studio")
    if denied:
        return denied
    fields, err = _agent_fields_from_request()
    if not err:
        for required in ("name", "voice_id", "system_prompt", "first_message", "language", "llm"):
            if not fields.get(required):
                err = f"{required} is required"
                break
    if err:
        return jsonify({"success": False, "error": err}), 400

    result = elevenlabs_service.create_agent_remote(fields)
    if not result.get("success"):
        return jsonify(result), 502
    agent_org_service.set_owner(result.get("agent_id"), g.user.get("org_id"), g.user_id)
    elevenlabs_service.provision_agent_defaults(result.get("agent_id"))
    return jsonify(result), 201


@api_blueprint.route("/elevenlabs/agents/<agent_id>", methods=["PATCH"])
@require_org_role("org_admin")
def update_elevenlabs_agent(agent_id):
    denied = _require_feature("agent_studio", "Agent Studio")
    if denied:
        return denied
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    fields, err = _agent_fields_from_request()
    if err:
        return jsonify({"success": False, "error": err}), 400
    if not fields:
        return jsonify({"success": False, "error": "Nothing to update"}), 400
    result = elevenlabs_service.update_agent_remote(agent_id, fields)
    if not result.get("success"):
        return jsonify(result), 502
    # Re-assert the standard workflow so saving an older agent heals it
    # (auto-hangup + transfer + lead capture). Idempotent.
    elevenlabs_service.provision_agent_defaults(agent_id)
    return jsonify(result)


@api_blueprint.route("/elevenlabs/agents/<agent_id>/simulate", methods=["POST"])
@require_org_role("org_admin")
def simulate_agent(agent_id):
    """Rehearse a call against this agent without dialing anyone.

    Body: { persona, first_message?, language?, contact_name? }. Runs the agent's
    real config against an LLM playing `persona` and returns the simulated
    transcript + analysis (success, evaluation criteria, captured data).
    """
    denied = _require_feature("agent_studio", "Agent Studio")
    if denied:
        return denied
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied

    data = request.get_json(silent=True) or {}
    persona = (data.get("persona") or "").strip()
    if not persona:
        return jsonify({"success": False, "error": "Describe the person to simulate."}), 400

    # Each simulation is a full LLM conversation — cap per org to control cost.
    org_key = f"sim:{g.user.get('org_id') or g.user_id}"
    if not rate_limit.allow(org_key, limit=AI_BUILD_MAX_PER_HOUR, per_seconds=3600):
        return jsonify({
            "success": False,
            "error": "Too many simulations in the last hour — try again later.",
        }), 429

    result = elevenlabs_service.simulate_conversation(
        agent_id,
        persona=persona,
        first_message=(data.get("first_message") or "").strip() or None,
        language=(data.get("language") or "fr"),
        contact_name=(data.get("contact_name") or "Alex").strip() or "Alex",
    )
    if not result.get("success"):
        return jsonify(result), 502
    return jsonify(result)


@api_blueprint.route("/elevenlabs/agents/<agent_id>/knowledge", methods=["GET"])
@require_org_role("org_admin")
def list_agent_knowledge(agent_id):
    """Documents attached to an agent's knowledge base."""
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    return jsonify(
        {"success": True, "documents": elevenlabs_service.get_agent_knowledge_base(agent_id)}
    )


@api_blueprint.route("/elevenlabs/agents/<agent_id>/knowledge", methods=["POST"])
@require_org_role("org_admin")
def add_agent_knowledge(agent_id):
    """Add knowledge to an agent. Body: { name, text } OR { name, url }."""
    denied = _require_feature("agent_studio", "Agent Studio")
    if denied:
        return denied
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    text = (data.get("text") or "").strip()
    url = (data.get("url") or "").strip()

    if not name:
        return jsonify({"success": False, "error": "name is required"}), 400
    if text and url:
        return jsonify({"success": False, "error": "Provide text or url, not both"}), 400
    if not text and not url:
        return jsonify({"success": False, "error": "Provide text or a url"}), 400
    if url and not url.lower().startswith(("http://", "https://")):
        return jsonify({"success": False, "error": "url must start with http(s)://"}), 400

    kind = "text" if text else "url"
    result = elevenlabs_service.add_knowledge_to_agent(agent_id, kind, name, text or url)
    if not result.get("success"):
        return jsonify(result), 502
    return jsonify(result), 201


# File uploads can be large (PDFs); cap to protect the server + ElevenLabs.
_KB_MAX_FILE_BYTES = 20 * 1024 * 1024  # 20 MB
_KB_ALLOWED_EXT = {".pdf", ".txt", ".docx", ".html", ".htm", ".epub", ".md", ".csv"}


@api_blueprint.route("/elevenlabs/agents/<agent_id>/knowledge/file", methods=["POST"])
@require_org_role("org_admin")
def add_agent_knowledge_file(agent_id):
    """Upload a file (PDF, docx, txt, …) into the agent's knowledge base.

    multipart/form-data: file=<the file>, name?=<label>, use_rag?=true|false.
    With RAG (default) the doc is indexed and used in retrieval mode — right for
    large documents.
    """
    denied = _require_feature("agent_studio", "Agent Studio")
    if denied:
        return denied
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied

    upload = request.files.get("file")
    if not upload or not upload.filename:
        return jsonify({"success": False, "error": "No file provided"}), 400

    ext = os.path.splitext(upload.filename)[1].lower()
    if ext not in _KB_ALLOWED_EXT:
        return jsonify({
            "success": False,
            "error": f"Unsupported file type {ext or '?'}. Allowed: {', '.join(sorted(_KB_ALLOWED_EXT))}",
        }), 400

    content = upload.read()
    if not content:
        return jsonify({"success": False, "error": "File is empty"}), 400
    if len(content) > _KB_MAX_FILE_BYTES:
        return jsonify({"success": False, "error": "File too large (max 20 MB)"}), 413

    name = (request.form.get("name") or "").strip() or upload.filename
    use_rag = (request.form.get("use_rag", "true") or "true").lower() in ("1", "true", "yes")

    result = elevenlabs_service.add_file_to_agent(
        agent_id, name, upload.filename, content,
        upload.mimetype or "application/octet-stream", use_rag=use_rag,
    )
    if not result.get("success"):
        return jsonify(result), 502
    return jsonify(result), 201


@api_blueprint.route("/elevenlabs/agents/<agent_id>/knowledge/<document_id>", methods=["DELETE"])
@require_org_role("org_admin")
def remove_agent_knowledge(agent_id, document_id):
    denied = _require_feature("agent_studio", "Agent Studio")
    if denied:
        return denied
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    result = elevenlabs_service.remove_knowledge_from_agent(agent_id, document_id)
    if not result.get("success"):
        return jsonify(result), 502
    return jsonify(result)


@api_blueprint.route("/elevenlabs/agents/<agent_id>/pronunciations", methods=["GET"])
@require_org_role("org_admin")
def list_agent_pronunciations(agent_id):
    """The agent's pronunciation rules ([{word, alias}])."""
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    return jsonify({
        "success": True,
        "pronunciations": elevenlabs_service.get_agent_pronunciations(agent_id),
    })


@api_blueprint.route("/elevenlabs/agents/<agent_id>/pronunciations", methods=["POST"])
@require_org_role("org_admin")
def add_agent_pronunciation(agent_id):
    """Teach the agent to say a word a certain way. Body: { word, alias }."""
    denied = _require_feature("agent_studio", "Agent Studio")
    if denied:
        return denied
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    data = request.get_json(silent=True) or {}
    word = (data.get("word") or "").strip()
    alias = (data.get("alias") or "").strip()
    if not word or not alias:
        return jsonify({"success": False, "error": "word and alias are required"}), 400
    result = elevenlabs_service.add_agent_pronunciation(agent_id, word, alias)
    if not result.get("success"):
        return jsonify(result), 502
    return jsonify(result), 201


@api_blueprint.route("/elevenlabs/agents/<agent_id>/pronunciations", methods=["DELETE"])
@require_org_role("org_admin")
def remove_agent_pronunciation(agent_id):
    """Remove a pronunciation rule. Query: ?word=<word>."""
    denied = _require_feature("agent_studio", "Agent Studio")
    if denied:
        return denied
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    word = (request.args.get("word") or "").strip()
    if not word:
        return jsonify({"success": False, "error": "word is required"}), 400
    result = elevenlabs_service.remove_agent_pronunciation(agent_id, word)
    if not result.get("success"):
        return jsonify(result), 502
    return jsonify(result)


@api_blueprint.route("/elevenlabs/agents/<agent_id>", methods=["DELETE"])
@require_org_role("org_admin")
def delete_elevenlabs_agent(agent_id):
    denied = _require_feature("agent_studio", "Agent Studio")
    if denied:
        return denied
    denied = _agent_manage_or_404(agent_id)
    if denied:
        return denied
    if agent_id == elevenlabs_service.agent_id:
        return jsonify(
            {
                "success": False,
                "error": "This is the default agent (ELEVENLABS_AGENT_ID) — calls depend on it. "
                "Point the default elsewhere before deleting.",
            }
        ), 409
    result = elevenlabs_service.delete_agent_remote(agent_id)
    if not result.get("success"):
        return jsonify(result), 502
    agent_org_service.delete_owner(agent_id)
    return jsonify(result)


# --- Conversations (inbound + outbound, sourced from ElevenLabs) --------------


@api_blueprint.route("/conversations", methods=["GET"])
@require_admin
def list_conversations():
    """List ElevenLabs conversations (admin-only — this is account-wide data).

    ?direction=inbound|outbound  ?enrich=true (adds caller/agent phone numbers).
    """
    direction = request.args.get("direction")
    enrich = request.args.get("enrich") == "true"
    conversations = elevenlabs_service.list_conversations(
        direction=direction, enrich_numbers=enrich
    )
    return jsonify({"success": True, "conversations": conversations})


@api_blueprint.route("/conversations/<conversation_id>/audio", methods=["GET"])
@require_auth
def conversation_audio(conversation_id):
    """Stream a conversation recording by ElevenLabs conversation id.

    Works for inbound calls too, which have no local session row.
    """
    denied = _conversation_access_or_404(conversation_id)
    if denied:
        return denied
    path = os.path.join(RECORDINGS_DIR, f"{conversation_id}.mp3")
    if not os.path.exists(path):
        path = elevenlabs_service.download_conversation_audio(conversation_id, RECORDINGS_DIR)
        if not path:
            return jsonify({"success": False, "error": "Recording not available"}), 404
    return send_file(path, mimetype="audio/mpeg", as_attachment=False)


@api_blueprint.route("/conversations/<conversation_id>/transcript", methods=["GET"])
@require_auth
def conversation_transcript(conversation_id):
    """Return a conversation transcript by ElevenLabs conversation id."""
    denied = _conversation_access_or_404(conversation_id)
    if denied:
        return denied
    json_path = os.path.join(RECORDINGS_DIR, f"{conversation_id}.json")
    if not os.path.exists(json_path):
        json_path = elevenlabs_service.save_transcript(conversation_id, RECORDINGS_DIR)
        if not json_path:
            return jsonify({"success": False, "error": "Transcript not available"}), 404
    with open(json_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    return jsonify({"success": True, "transcript": data.get("transcript"), "conversation": data})


@api_blueprint.route("/search", methods=["GET"])
@require_auth
def global_search():
    """Search contacts, calls and campaigns. ?q= (min 2 chars), scoped by role."""
    q = (request.args.get("q") or "").strip()
    if len(q) < 2:
        return jsonify(
            {"success": True, "results": {"contacts": [], "calls": [], "campaigns": []}}
        )
    results = feed_service.search(q, user_id=g.user_id, is_admin=_is_admin())
    return jsonify({"success": True, "results": results})


@api_blueprint.route("/notifications", methods=["GET"])
@require_auth
def notifications():
    """Recent activity feed (finished calls/campaigns, failures, usage warnings)."""
    return jsonify(
        {"success": True, "notifications": feed_service.notifications(g.user)}
    )


@api_blueprint.route("/notifications/clear", methods=["POST"])
@require_auth
def clear_notifications():
    """Dismiss every notification currently in this user's feed."""
    count = feed_service.clear_all(g.user)
    return jsonify({"success": True, "cleared": count})


@api_blueprint.route("/notifications/<path:notif_id>/dismiss", methods=["POST"])
@require_auth
def dismiss_notification(notif_id):
    """Dismiss a single notification for this user."""
    feed_service.dismiss(g.user_id, notif_id)
    return jsonify({"success": True})


@api_blueprint.route("/usage", methods=["GET"])
@require_auth
def usage():
    """Minutes consumed this month vs the user's plan allowance.

    Admins get account-wide usage (they are exempt from caps).
    """
    return jsonify({"success": True, "usage": plan_service.usage_summary(g.user)})


@api_blueprint.route("/analytics/summary", methods=["GET"])
@require_auth
def analytics_summary():
    """Aggregate analytics over the last N days of ElevenLabs conversations."""
    try:
        days = int(request.args.get("days", 7))
    except (TypeError, ValueError):
        days = 7
    days = max(1, min(days, 90))

    if _is_admin():
        # Admins: analytics over the whole ElevenLabs account.
        conversations = elevenlabs_service.fetch_raw_conversations(max_items=500)
    else:
        # Clients: analytics over only their own calls, normalized to the same shape.
        own = conversation_service.list_sessions(user_id=g.user_id, is_admin=False, limit=1000)
        conversations = [
            {
                "start_time_unix_secs": c.get("created_at"),
                "call_duration_secs": c.get("duration_secs") or 0,
                "direction": c.get("direction") or "outbound",
                "call_successful": c.get("call_successful"),
                "agent_name": c.get("agent_id"),
            }
            for c in own
        ]

    summary = analytics_service.build_summary(conversations, days)
    return jsonify({"success": True, **summary})


@api_blueprint.route("/health", methods=["GET"])
def health_check():
    """Service health and basic diagnostics."""
    # Public: liveness only. No agent ids, DB kind or call counts.
    return jsonify({"status": "ok"})


# --- Contacts (replaces the old Supabase `clients` table) ---------------------


@api_blueprint.route("/contacts", methods=["GET"])
@require_auth
def list_contacts():
    """List contacts (admins see all; clients see their own)."""
    contacts = contact_service.list_contacts(user_id=g.user_id, is_admin=_is_admin())
    return jsonify({"success": True, "count": len(contacts), "contacts": contacts})


@api_blueprint.route("/contacts", methods=["POST"])
@require_auth
def create_contact():
    """Create a single contact owned by the current user."""
    data = request.get_json(silent=True) or {}
    if not data.get("phone_number"):
        return jsonify({"success": False, "error": "phone_number is required"}), 400
    contact = contact_service.create_contact(data, user_id=g.user_id)
    return jsonify({"success": True, "contact": contact}), 201


@api_blueprint.route("/contacts/<contact_id>", methods=["PUT", "PATCH"])
@require_auth
def update_contact(contact_id):
    data = request.get_json(silent=True) or {}
    contact = contact_service.update_contact(
        contact_id, data, user_id=g.user_id, is_admin=_is_admin()
    )
    if not contact:
        return jsonify({"success": False, "error": "Contact not found"}), 404
    return jsonify({"success": True, "contact": contact})


@api_blueprint.route("/contacts/<contact_id>", methods=["DELETE"])
@require_auth
def delete_contact(contact_id):
    if not contact_service.delete_contact(contact_id, user_id=g.user_id, is_admin=_is_admin()):
        return jsonify({"success": False, "error": "Contact not found"}), 404
    return jsonify({"success": True})


@api_blueprint.route("/contacts/bulk", methods=["POST"])
@require_auth
def bulk_create_contacts():
    """Bulk-create contacts (owned by the current user) from a JSON array."""
    data = request.get_json(silent=True) or {}
    rows = data.get("contacts") if isinstance(data, dict) else data
    if not isinstance(rows, list) or not rows:
        return jsonify({"success": False, "error": "Expected a list of contacts"}), 400
    created = contact_service.bulk_create(rows, user_id=g.user_id)
    return jsonify({"success": True, "created": created})


# --- Agents (replaces the old Supabase `agents` table) ------------------------


@api_blueprint.route("/agents", methods=["GET"])
@require_auth
def list_agents():
    active_only = request.args.get("active") == "true"
    agents = agent_service.list_agents(active_only=active_only)
    return jsonify({"success": True, "count": len(agents), "agents": agents})


@api_blueprint.route("/agents", methods=["POST"])
@require_admin
def create_agent():
    data = request.get_json(silent=True) or {}
    if not data.get("name"):
        return jsonify({"success": False, "error": "name is required"}), 400
    return jsonify({"success": True, "agent": agent_service.create_agent(data)}), 201


@api_blueprint.route("/agents/<agent_id>", methods=["PUT", "PATCH"])
@require_admin
def update_agent(agent_id):
    data = request.get_json(silent=True) or {}
    agent = agent_service.update_agent(agent_id, data)
    if not agent:
        return jsonify({"success": False, "error": "Agent not found"}), 404
    return jsonify({"success": True, "agent": agent})


@api_blueprint.route("/agents/<agent_id>/toggle", methods=["POST"])
@require_admin
def toggle_agent(agent_id):
    agent = agent_service.toggle_status(agent_id)
    if not agent:
        return jsonify({"success": False, "error": "Agent not found"}), 404
    return jsonify({"success": True, "agent": agent})


@api_blueprint.route("/agents/<agent_id>", methods=["DELETE"])
@require_admin
def delete_agent(agent_id):
    if not agent_service.delete_agent(agent_id):
        return jsonify({"success": False, "error": "Agent not found"}), 404
    return jsonify({"success": True})


# --- Admin: user management ---------------------------------------------------


@api_blueprint.route("/admin/users", methods=["GET"])
@require_admin
def admin_list_users():
    """All users, annotated with this month's minute usage vs plan allowance."""
    from app.services.plan_service import PLAN_CATALOG, normalize_plan

    from app.db import Organization, db_session

    users = auth_service.list_users()
    usage = plan_service.usage_by_user()
    with db_session() as db:
        orgs = db.query(Organization).all()
        org_status = {o.id: (o.status or "active") for o in orgs}
        org_inbound = {o.id: bool(o.inbound_enabled if o.inbound_enabled is not None else 1) for o in orgs}
    for user in users:
        plan = normalize_plan(user.get("plan"))
        user["plan"] = plan
        user["used_minutes"] = usage.get(user["id"], 0.0)
        user["included_minutes"] = PLAN_CATALOG[plan]["included_minutes"]
        user["org_status"] = org_status.get(user.get("org_id"), "active")
        user["inbound_enabled"] = org_inbound.get(user.get("org_id"), True)
    return jsonify({"success": True, "users": users})


@api_blueprint.route("/sales-requests", methods=["POST"])
def create_sales_request():
    """Public contact-sales form submission (no auth — visitors aren't logged in)."""
    from app.services import sales_service
    from app.routes.auth_routes import _client_ip

    ip = _client_ip()
    if not rate_limit.allow(f"sales:ip:{ip}", 5, 3600) or not rate_limit.allow("sales:global", 60, 3600):
        return jsonify({"success": False, "error": "Too many requests. Please try again later."}), 429

    data = request.get_json(silent=True) or {}
    try:
        row = sales_service.create(data)
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    return jsonify({"success": True}), 201


@api_blueprint.route("/admin/sales-requests", methods=["GET"])
@require_admin
def admin_list_sales_requests():
    from app.services import sales_service

    return jsonify({"success": True, "requests": sales_service.list_requests()})


@api_blueprint.route("/admin/sales-requests/<request_id>/status", methods=["POST"])
@require_admin
def admin_set_sales_request_status(request_id):
    """Triage a request. Body: { "status": "contacted" | "closed" | "new" }."""
    from app.services import sales_service

    data = request.get_json(silent=True) or {}
    try:
        row = sales_service.set_status(request_id, (data.get("status") or "").strip())
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    if not row:
        return jsonify({"success": False, "error": "Request not found"}), 404
    return jsonify({"success": True, "request": row})


@api_blueprint.route("/admin/sales-requests/<request_id>", methods=["DELETE"])
@require_admin
def admin_delete_sales_request(request_id):
    from app.services import sales_service

    if not sales_service.delete(request_id):
        return jsonify({"success": False, "error": "Request not found"}), 404
    return jsonify({"success": True})


@api_blueprint.route("/admin/users/<user_id>", methods=["DELETE"])
@require_admin
def admin_delete_user(user_id):
    """Delete a user account (owner-protected; only the owner can delete admins)."""
    from app.services.auth_service import AuthError

    try:
        deleted = auth_service.delete_user(user_id, g.user)
    except AuthError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status
    if not deleted:
        return jsonify({"success": False, "error": "User not found"}), 404
    return jsonify({"success": True})


@api_blueprint.route("/admin/users/<user_id>/suspend", methods=["POST"])
@require_admin
def admin_set_org_status(user_id):
    """Suspend or reactivate a user's whole organization (anti-abuse).

    Body: { "suspended": true | false }. A suspended org is blocked from placing
    any outbound call. Keyed by user for the panel's per-row toggle, but acts on
    the tenant, so it stops the user's whole team (and their campaigns).
    """
    target = auth_service.get_user(user_id)
    if not target:
        return jsonify({"success": False, "error": "User not found"}), 404
    org_id = target.get("org_id")
    if not org_id:
        return jsonify({"success": False, "error": "User has no organization"}), 400
    # Don't let an admin suspend a platform admin/owner's org (incl. their own).
    if target.get("role") in ADMIN_ROLES:
        return jsonify({"success": False, "error": "Cannot suspend an admin account"}), 403

    data = request.get_json(silent=True) or {}
    status = "suspended" if data.get("suspended") else "active"
    try:
        org = org_service.set_status(org_id, status)
    except org_service.OrgError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status
    if not org:
        return jsonify({"success": False, "error": "Organization not found"}), 404
    return jsonify({"success": True, "org_status": status})


@api_blueprint.route("/admin/users/<user_id>/inbound", methods=["POST"])
@require_admin
def admin_set_inbound(user_id):
    """Grant/revoke a user's org inbound add-on. Body: { enabled: true|false }."""
    target = auth_service.get_user(user_id)
    if not target:
        return jsonify({"success": False, "error": "User not found"}), 404
    org_id = target.get("org_id")
    if not org_id:
        return jsonify({"success": False, "error": "User has no organization"}), 400
    data = request.get_json(silent=True) or {}
    org = org_service.set_inbound_enabled(org_id, bool(data.get("enabled")))
    if not org:
        return jsonify({"success": False, "error": "Organization not found"}), 404
    return jsonify({"success": True, "inbound_enabled": org.get("inbound_enabled")})


@api_blueprint.route("/admin/users/<user_id>/role", methods=["POST"])
@require_superadmin
def admin_set_role(user_id):
    """Promote or demote a user (owner only). Body: { "role": "admin" | "client" }."""
    from app.services.auth_service import AuthError

    data = request.get_json(silent=True) or {}
    try:
        user = auth_service.set_role_by_id(user_id, (data.get("role") or "").strip())
    except AuthError as exc:
        return jsonify({"success": False, "error": exc.message}), exc.status
    if not user:
        return jsonify({"success": False, "error": "User not found"}), 404
    return jsonify({"success": True, "user": user})


@api_blueprint.route("/admin/users/<user_id>/plan", methods=["POST"])
@require_admin
def admin_set_plan(user_id):
    """Change a user's plan. Body: { "plan": "Starter" } (any catalog name/alias)."""
    from app.services.plan_service import PLAN_CATALOG, normalize_plan

    data = request.get_json(silent=True) or {}
    requested = (data.get("plan") or "").strip()
    if not requested:
        return jsonify({"success": False, "error": "plan is required"}), 400
    if requested not in PLAN_CATALOG:
        return jsonify(
            {
                "success": False,
                "error": f"Unknown plan '{requested}'. Valid: {', '.join(PLAN_CATALOG)}",
            }
        ), 400

    user = auth_service.set_plan(user_id, normalize_plan(requested))
    if not user:
        return jsonify({"success": False, "error": "User not found"}), 404
    return jsonify({"success": True, "user": user})


@api_blueprint.route("/admin/promote", methods=["POST"])
@require_superadmin
def admin_promote():
    data = request.get_json(silent=True) or {}
    email = data.get("email")
    if not email:
        return jsonify({"success": False, "error": "email is required"}), 400
    user = auth_service.set_role(email, "admin")
    if not user:
        return jsonify({"success": False, "error": "User not found"}), 404
    return jsonify({"success": True, "user": user})
