"""Call lifecycle, persisted to the database.

ElevenLabs runs the conversation; this service records our side of each call
(who we called, the conversation id, status, and the outcome saved by the
recording poller / post-call webhook) in the `calls` table so a dashboard can
read durable history.
"""

import json
import logging
import time

from app.db import Call, db_session, init_db
from app.services import scoping

logger = logging.getLogger(__name__)

# Outcome keys that map onto dedicated columns (the rest is kept in outcome_json).
_PROMOTED_KEYS = {
    "recording_path": "recording_path",
    "transcript_path": "transcript_path",
    "summary": "summary",
    "call_successful": "call_successful",
    "duration_secs": "duration_secs",
}


class ConversationService:
    """Tracks calls in the database."""

    def __init__(self):
        init_db()

    def create_session(
        self,
        session_id: str,
        phone_number: str,
        contact_name: str = "",
        conversation_id: str | None = None,
        call_sid: str | None = None,
        agent_id: str | None = None,
        user_id: str | None = None,
        campaign_id: str | None = None,
        status: str = "initiated",
        direction: str = "outbound",
    ) -> dict:
        now = time.time()
        with db_session() as db:
            call = Call(
                session_id=session_id,
                user_id=user_id,
                org_id=scoping.resolve_org_id(user_id),
                phone_number=phone_number,
                contact_name=contact_name,
                conversation_id=conversation_id,
                call_sid=call_sid,
                agent_id=agent_id,
                campaign_id=campaign_id,
                status=status,
                direction=direction,
                created_at=now,
                updated_at=now,
            )
            db.add(call)
            db.flush()
            return call.to_dict()

    def get_session(self, session_id: str) -> dict | None:
        with db_session() as db:
            call = db.get(Call, session_id)
            return call.to_dict() if call else None

    def user_owns_conversation(self, conversation_id: str, user_id: str) -> bool:
        """True if one of this user's call sessions produced the conversation."""
        with db_session() as db:
            return (
                db.query(Call.id)
                .filter(Call.conversation_id == conversation_id, Call.user_id == user_id)
                .first()
                is not None
            )

    def get_by_conversation(self, conversation_id: str) -> dict | None:
        with db_session() as db:
            call = (
                db.query(Call)
                .filter(Call.conversation_id == conversation_id)
                .order_by(Call.created_at.desc())
                .first()
            )
            return call.to_dict() if call else None

    def update_session(self, session_id: str, **fields) -> dict | None:
        with db_session() as db:
            call = db.get(Call, session_id)
            if call is None:
                return None

            outcome = fields.pop("outcome", None)
            if outcome:
                for key, column in _PROMOTED_KEYS.items():
                    if outcome.get(key) is not None:
                        setattr(call, column, outcome[key])
                call.outcome_json = json.dumps(outcome, ensure_ascii=False)

            for key, value in fields.items():
                if hasattr(call, key):
                    setattr(call, key, value)

            call.updated_at = time.time()
            db.flush()
            return call.to_dict()

    def link_conversation(self, conversation_id: str, session_id: str) -> None:
        self.update_session(session_id, conversation_id=conversation_id)

    def record_outcome(
        self, conversation_id: str, status: str, outcome: dict | None = None
    ) -> dict | None:
        session = self.get_by_conversation(conversation_id)
        if not session:
            logger.warning("No call found for conversation %s", conversation_id)
            return None
        return self.update_session(session["session_id"], status=status, outcome=outcome)

    def list_sessions(
        self, user_id: str | None = None, is_admin: bool = False, limit: int = 200
    ) -> list[dict]:
        """List calls. Admins see all; otherwise scoped to user_id."""
        with db_session() as db:
            query = scoping.scoped(db.query(Call), Call, user_id, is_admin)
            calls = query.order_by(Call.created_at.desc()).limit(limit).all()
            return [c.to_dict() for c in calls]

    def list_session_ids(self) -> list[str]:
        with db_session() as db:
            return [row[0] for row in db.query(Call.session_id).all()]
