"""Scheduled single calls, persisted to the database.

Rows are created here and fired by the background dispatcher when their time
arrives (status pending -> dispatched). Replaces the old display-only
"Scheduled" status in the UI.
"""

import logging
import time
import uuid

from app.db import ScheduledCall, db_session
from app.services import scoping

logger = logging.getLogger(__name__)


class ScheduleService:
    def create(
        self,
        phone_number: str,
        scheduled_at: float,
        contact_name: str = "",
        agent_id: str | None = None,
        contact_id: str | None = None,
        user_id: str | None = None,
    ) -> dict:
        now = time.time()
        with db_session() as db:
            row = ScheduledCall(
                id=str(uuid.uuid4()),
                user_id=user_id,
                org_id=scoping.resolve_org_id(user_id),
                contact_id=contact_id,
                phone_number=phone_number.strip(),
                contact_name=(contact_name or "").strip(),
                agent_id=agent_id,
                scheduled_at=float(scheduled_at),
                status="pending",
                created_at=now,
                updated_at=now,
            )
            db.add(row)
            db.flush()
            return row.to_dict()

    def list(
        self, user_id: str | None = None, is_admin: bool = False, limit: int = 200
    ) -> list[dict]:
        with db_session() as db:
            query = scoping.scoped(db.query(ScheduledCall), ScheduledCall, user_id, is_admin)
            rows = query.order_by(ScheduledCall.scheduled_at.asc()).limit(limit).all()
            return [r.to_dict() for r in rows]

    def cancel(
        self, scheduled_id: str, user_id: str | None = None, is_admin: bool = False
    ) -> dict | None:
        """Cancel a pending scheduled call (dispatched/failed ones are immutable)."""
        with db_session() as db:
            row = db.get(ScheduledCall, scheduled_id)
            if not row or not scoping.owns(row, user_id, is_admin):
                return None
            if row.status != "pending":
                return {"error": f"Cannot cancel a call in status '{row.status}'"}
            row.status = "canceled"
            row.updated_at = time.time()
            db.flush()
            return row.to_dict()
