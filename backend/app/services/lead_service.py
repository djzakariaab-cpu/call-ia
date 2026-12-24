"""Leads: capture the client's need from a call and store it for follow-up.

Stage 1 of the post-call workflow. After a call connects, ElevenLabs runs its
data-collection analysis and returns structured fields in
`analysis.data_collection_results`. We read those, build/refresh a `Lead` row
(idempotent per call), and leave routing (email / notify / transfer fallback)
to Stage 2.

`DATA_COLLECTION_SCHEMA` is also pushed onto each ElevenLabs agent so the model
knows exactly which fields to extract — keep the two in sync.
"""

import json
import logging
import time
import uuid

from app.db import Lead, db_session
from app.services import scoping

logger = logging.getLogger(__name__)

# The fields ElevenLabs extracts post-call. field_id -> {type, description}.
# Descriptions are in French (the agents speak French); ids stay machine-friendly.
DATA_COLLECTION_SCHEMA: dict[str, dict] = {
    "service_interest": {
        "type": "string",
        "description": (
            "Le ou les services Bell qui intéressent le client, parmi: internet, "
            "mobile, tv, home_phone, protection. Sépare-les par des virgules. "
            "Laisse vide si aucun service précis."
        ),
    },
    "intent": {
        "type": "string",
        "description": (
            "L'intention finale du client. Réponds par un seul mot parmi: "
            "'interested' (veut souscrire ou en savoir plus), 'callback' (veut être "
            "rappelé plus tard), 'not_interested' (refuse l'offre), ou 'do_not_call' "
            "(demande explicitement de ne plus être appelé)."
        ),
    },
    "qualified": {
        "type": "boolean",
        "description": (
            "Vrai si le client est un prospect qualifié (intérêt réel à souscrire "
            "ou à être rappelé), faux sinon."
        ),
    },
    "budget": {
        "type": "string",
        "description": "Le budget mensuel approximatif évoqué par le client (ex: '60$/mois'). Vide si non mentionné.",
    },
    "callback_time": {
        "type": "string",
        "description": "Le moment où le client souhaite être rappelé (ex: 'demain après-midi'). Vide si non mentionné.",
    },
    "client_email": {
        "type": "string",
        "description": "L'adresse e-mail du client si elle est donnée pendant l'appel. Vide sinon.",
    },
    "region": {
        "type": "string",
        "description": "La ville, la région ou le code postal du client s'il est mentionné. Vide sinon.",
    },
    "notes": {
        "type": "string",
        "description": "Court résumé (1-2 phrases) des besoins, objections ou détails importants du client.",
    },
}

_VALID_INTENTS = {"interested", "callback", "not_interested", "do_not_call"}
CONNECTED_STATUSES = ("done", "completed")

# Post-call success criteria ElevenLabs grades every call against (surfaced in
# the conversation analysis). Pushed onto each agent alongside the data schema.
EVALUATION_CRITERIA: list[dict] = [
    {
        "id": "lead_captured",
        "name": "lead_captured",
        "conversation_goal_prompt": (
            "Succès si l'agent a clairement identifié le besoin du client et a "
            "obtenu un prochain pas concret (intérêt pour un service, demande de "
            "rappel avec un moment, e-mail, ou transfert à un humain). Échec si "
            "l'appel se termine sans aucune information exploitable."
        ),
    },
    {
        "id": "professional_conduct",
        "name": "professional_conduct",
        "conversation_goal_prompt": (
            "Succès si l'agent est resté poli, naturel et sur sa mission, a "
            "respecté un refus ou une demande de ne plus appeler, et n'a jamais "
            "inventé de prix ou de promesses. Échec sinon."
        ),
    },
]


def _call_connected(session: dict) -> bool:
    return session.get("status") in CONNECTED_STATUSES and bool(session.get("duration_secs"))


def _data_collection(session: dict) -> dict:
    """Pull ElevenLabs' data_collection_results from the stored outcome."""
    outcome = session.get("outcome") or {}
    analysis = outcome.get("analysis") or {}
    return analysis.get("data_collection_results") or {}


def detect_transfer(transcript) -> bool:
    """True if the transfer_to_number tool actually fired in the transcript.

    The reliable signal is a transcript turn carrying a `tool_calls` entry with
    `tool_name == "transfer_to_number"` that was executed (`tool_has_been_called`).
    Call this where the transcript is available (webhook + poller) and stash the
    boolean in the outcome so `_was_transferred` can read it cheaply later.
    """
    if not transcript:
        return False
    for turn in transcript:
        if not isinstance(turn, dict):
            continue
        for tc in turn.get("tool_calls") or []:
            if (
                isinstance(tc, dict)
                and tc.get("tool_name") == "transfer_to_number"
                and tc.get("tool_has_been_called", True)
            ):
                return True
    return False


def _was_transferred(session: dict) -> bool:
    """Did the agent transfer the live call to a human?

    Prefers the precomputed `outcome.transferred` flag (set at capture time from
    the transcript); falls back to scanning an inline transcript, then a raw
    blob match. Tool *definitions* aren't part of the outcome, so a configured-
    but-unused transfer tool never false-fires.
    """
    outcome = session.get("outcome") or {}
    if "transferred" in outcome:
        return bool(outcome["transferred"])
    if detect_transfer(outcome.get("transcript")):
        return True
    try:
        return "transfer_to_number" in json.dumps(outcome, ensure_ascii=False).lower()
    except Exception:
        return False


def _value(dcr: dict, field: str):
    """Read one extracted value (ElevenLabs wraps each as {value, rationale, ...})."""
    item = dcr.get(field)
    if isinstance(item, dict):
        return item.get("value")
    return item  # tolerate a flat {field: value} shape too


def _norm_intent(raw) -> str | None:
    if not raw:
        return None
    s = str(raw).strip().lower().replace(" ", "_").replace("-", "_")
    return s if s in _VALID_INTENTS else None


def extract_fields(session: dict) -> dict:
    """Map a finished call's analysis onto Lead fields (no DB write)."""
    dcr = _data_collection(session)
    intent = _norm_intent(_value(dcr, "intent"))

    qualified_raw = _value(dcr, "qualified")
    if isinstance(qualified_raw, str):
        qualified = qualified_raw.strip().lower() in ("true", "yes", "oui", "1")
    elif qualified_raw is None:
        # Fall back to intent / call success when the model didn't fill it.
        qualified = intent in ("interested", "callback") or (
            session.get("call_successful") == "success"
        )
    else:
        qualified = bool(qualified_raw)

    def s(field):
        v = _value(dcr, field)
        return str(v).strip() if v not in (None, "") else None

    return {
        "service_interest": s("service_interest"),
        "intent": intent,
        "qualified": 1 if qualified else 0,
        "budget": s("budget"),
        "callback_time": s("callback_time"),
        "client_email": s("client_email"),
        "region": s("region"),
        "notes": s("notes"),
        "summary": session.get("summary"),
    }


def upsert_from_session(session: dict) -> dict | None:
    """Create or refresh the Lead for a finished call. Idempotent per session.

    Returns the lead dict (or None if the call didn't connect — no lead).
    """
    if not _call_connected(session):
        return None

    fields = extract_fields(session)
    transferred = 1 if _was_transferred(session) else 0
    now = time.time()
    session_id = session.get("session_id")

    with db_session() as db:
        lead = db.query(Lead).filter(Lead.session_id == session_id).first()
        created = lead is None
        if created:
            lead = Lead(
                id=str(uuid.uuid4()),
                session_id=session_id,
                conversation_id=session.get("conversation_id"),
                user_id=session.get("user_id"),
                org_id=session.get("org_id") or scoping.resolve_org_id(session.get("user_id")),
                agent_id=session.get("agent_id"),
                contact_name=session.get("contact_name"),
                phone_number=session.get("phone_number"),
                # Qualified leads land in the "new" work queue; the rest are
                # filed as "lost" (kept for the record, not surfaced as tickets).
                status="new" if fields["qualified"] else "lost",
                created_at=now,
            )
            db.add(lead)

        # Refresh the extracted fields (webhook may re-deliver / enrich). Status
        # is set once at creation so a human's later change is never clobbered.
        for key, val in fields.items():
            setattr(lead, key, val)
        lead.transferred = transferred
        lead.updated_at = now
        db.flush()
        data = lead.to_dict()

    logger.info(
        "Lead %s for session %s (intent=%s, qualified=%s, services=%s, transferred=%s)",
        "created" if created else "updated",
        session_id, data.get("intent"), data.get("qualified"),
        data.get("service_interest"), data.get("transferred"),
    )

    # Stage 2 routing runs only on first capture of a qualified lead, so a
    # webhook+poller double-delivery never double-emails.
    if created and data.get("qualified"):
        route_lead(data)
    return data


# -- Live capture (agent server-tool, mid-call) -------------------------------

_LIVE_FIELDS = (
    "service_interest", "budget", "callback_time", "client_email", "region", "notes",
)


def upsert_live(conversation_id: str | None, fields: dict, phone: str | None = None) -> dict | None:
    """Create/refresh a Lead from the live `capture_lead` agent tool, mid-call.

    The agent calls this during the conversation (not post-call) as soon as it
    has the caller's need / callback request, so the lead lands instantly. We
    link it to the originating call by `conversation_id` (preferred) or `phone`,
    reusing the SAME lead row keyed by that call's session_id — so the post-call
    analysis later enriches this very row instead of duplicating it.

    Returns the lead dict, or None if we couldn't tie it to a known call.
    """
    from app.db import Call

    now = time.time()
    intent = _norm_intent(fields.get("intent"))
    qualified = 1 if (intent in ("interested", "callback") or fields.get("client_email")) else 0

    with db_session() as db:
        call = None
        if conversation_id:
            call = db.query(Call).filter(Call.conversation_id == conversation_id).first()
        if call is None and phone:
            call = (
                db.query(Call)
                .filter(Call.phone_number == phone)
                .order_by(Call.created_at.desc())
                .first()
            )
        if call is None:
            logger.warning(
                "Live capture could not link to a call (conv=%s, phone=%s)",
                conversation_id, phone,
            )
            return None

        session_id = call.session_id
        lead = db.query(Lead).filter(Lead.session_id == session_id).first()
        created = lead is None
        if created:
            lead = Lead(
                id=str(uuid.uuid4()),
                session_id=session_id,
                conversation_id=call.conversation_id,
                user_id=call.user_id,
                org_id=call.org_id or scoping.resolve_org_id(call.user_id),
                agent_id=call.agent_id,
                contact_name=fields.get("contact_name") or call.contact_name,
                phone_number=call.phone_number,
                status="new",
                created_at=now,
            )
            db.add(lead)

        # Only overwrite with non-empty live values (don't wipe earlier data).
        for key in _LIVE_FIELDS:
            val = fields.get(key)
            if val not in (None, ""):
                setattr(lead, key, str(val).strip())
        if intent:
            lead.intent = intent
        if qualified:
            lead.qualified = 1
        # Live leads are always actionable — keep them in the "new" work queue.
        lead.updated_at = now
        db.flush()
        data = lead.to_dict()

    logger.info(
        "Live lead %s for session %s (intent=%s, email=%s)",
        "created" if created else "updated",
        data.get("session_id"), data.get("intent"), bool(data.get("client_email")),
    )
    if created and data.get("qualified"):
        route_lead(data)
    return data


# -- Stage 2: routing (email + notify; notifications are derived in feed) ------

def route_lead(lead: dict) -> None:
    """Email a qualified lead to the sales inbox. Best-effort; never raises.

    The in-app notification is derived from the leads table by feed_service, so
    no push is needed here. A callback request is flagged in the subject; a lead
    that was already transferred live is annotated (no human action needed).
    """
    try:
        from html import escape as html_escape

        from app.services import mailer
        from config import APP_NAME, LEAD_NOTIFY_EMAIL

        if not LEAD_NOTIFY_EMAIL or not mailer.is_configured():
            return

        name = lead.get("contact_name") or lead.get("phone_number") or "Prospect"
        intent = lead.get("intent")
        services = lead.get("service_interest") or "—"

        if intent == "callback":
            subject = f"[{APP_NAME}] Demande de rappel — {name}"
        elif lead.get("transferred"):
            subject = f"[{APP_NAME}] Lead (déjà transféré en direct) — {name}"
        else:
            subject = f"[{APP_NAME}] Nouveau lead — {name} ({services})"

        rows = [
            ("Contact", name),
            ("Téléphone", lead.get("phone_number")),
            ("Services d'intérêt", services),
            ("Intention", intent or "—"),
            ("Budget", lead.get("budget") or "—"),
            ("Rappel souhaité", lead.get("callback_time") or "—"),
            ("E-mail client", lead.get("client_email") or "—"),
            ("Région", lead.get("region") or "—"),
            ("Transféré en direct", "Oui" if lead.get("transferred") else "Non"),
            ("Notes", lead.get("notes") or "—"),
            ("Résumé", lead.get("summary") or "—"),
        ]
        body = "Nouveau lead qualifié :\n\n" + "\n".join(f"{k}: {v}" for k, v in rows)
        html = (
            f"<div style=\"font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:560px\">"
            f"<h2 style=\"color:#4f46e5\">Nouveau lead qualifié</h2><table cellpadding=6>"
            + "".join(
                f"<tr><td style='color:#64748b'>{k}</td>"
                f"<td style='font-weight:600'>{html_escape(str(v or '—'))}</td></tr>"
                for k, v in rows
            )
            + "</table></div>"
        )
        mailer.send_email(LEAD_NOTIFY_EMAIL, subject, body, html)
    except Exception:
        logger.exception("Lead email routing failed for %s", lead.get("id"))


# -- Reads (used by the admin Leads page in Stage 4) --------------------------

def list_leads(user_id: str | None = None, is_admin: bool = False, limit: int = 200) -> list[dict]:
    with db_session() as db:
        query = scoping.scoped(db.query(Lead), Lead, user_id, is_admin)
        rows = query.order_by(Lead.created_at.desc()).limit(limit).all()
        return [r.to_dict() for r in rows]


def get_lead(lead_id: str) -> dict | None:
    with db_session() as db:
        lead = db.get(Lead, lead_id)
        return lead.to_dict() if lead else None


def _lead_calls(db, lead) -> list[dict]:
    """Every call to this lead's number within its tenant, newest first.

    A lead is captured from one call, but the same person may have been called
    several times — this surfaces the whole history so a human has context
    before following up.
    """
    from app.db import Call

    if not lead.phone_number:
        return []
    query = db.query(Call).filter(Call.phone_number == lead.phone_number)
    if lead.org_id:
        query = query.filter(Call.org_id == lead.org_id)
    elif lead.user_id:
        query = query.filter(Call.user_id == lead.user_id)
    rows = query.order_by(Call.created_at.desc()).limit(50).all()
    return [
        {
            "session_id": c.session_id,
            "created_at": c.created_at,
            "duration_secs": c.duration_secs,
            "status": c.status,
            "direction": c.direction,
            "call_successful": c.call_successful,
            "summary": c.summary,
            "agent_id": c.agent_id,
            "has_recording": bool(c.recording_path),
            "is_source": c.session_id == lead.session_id,
        }
        for c in rows
    ]


def get_lead_detail(
    lead_id: str, user_id: str | None, is_admin: bool
) -> dict | None | bool:
    """Lead enriched with its call history. None (not found), False (forbidden)."""
    with db_session() as db:
        lead = db.get(Lead, lead_id)
        if not lead:
            return None
        if not scoping.owns(lead, user_id, is_admin):
            return False
        data = lead.to_dict()
        data["calls"] = _lead_calls(db, lead)
        return data


def delete_lead(
    lead_id: str, user_id: str | None, is_admin: bool
) -> bool | None:
    """Delete one lead. None (not found), False (forbidden), True (deleted)."""
    with db_session() as db:
        lead = db.get(Lead, lead_id)
        if not lead:
            return None
        if not scoping.owns(lead, user_id, is_admin):
            return False
        db.delete(lead)
        logger.info("Lead %s deleted", lead_id)
        return True


# "Treated" = a human has actioned it; "new" is the live work queue and is never
# bulk-cleared (only deletable one at a time).
_CLEARABLE_STATUSES = {"contacted", "won", "lost"}


def clear_leads(
    user_id: str | None, is_admin: bool, statuses: list[str] | None = None
) -> int:
    """Bulk-delete the caller's leads in the given statuses.

    Defaults to the treated statuses (contacted/won/lost) so the pending "new"
    queue is preserved. "new" is always excluded even if asked for. Scoped to
    the caller's tenant. Returns how many were removed.
    """
    wanted = set(statuses) if statuses else set(_CLEARABLE_STATUSES)
    wanted &= _VALID_STATUSES
    wanted.discard("new")
    if not wanted:
        return 0
    with db_session() as db:
        query = scoping.scoped(db.query(Lead), Lead, user_id, is_admin)
        rows = query.filter(Lead.status.in_(wanted)).all()
        for lead in rows:
            db.delete(lead)
        logger.info("Cleared %d leads (statuses=%s)", len(rows), sorted(wanted))
        return len(rows)


_VALID_STATUSES = {"new", "contacted", "won", "lost"}


def update_lead(
    lead_id: str,
    user_id: str | None,
    is_admin: bool,
    status: str | None = None,
    assigned_to: str | None = None,
):
    """Update a lead's workflow fields. Returns the lead dict, None (not found),
    or False (forbidden — a client touching someone else's lead)."""
    with db_session() as db:
        lead = db.get(Lead, lead_id)
        if not lead:
            return None
        if not scoping.owns(lead, user_id, is_admin):
            return False
        if status is not None:
            if status not in _VALID_STATUSES:
                raise ValueError(f"status must be one of {sorted(_VALID_STATUSES)}")
            lead.status = status
        if assigned_to is not None:
            lead.assigned_to = assigned_to or None
        lead.updated_at = time.time()
        db.flush()
        return lead.to_dict()
