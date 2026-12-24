"""Contact-sales requests.

Public visitors submit from the pricing/contact page; admins triage them in
the Admin Panel (new -> contacted -> closed) and can attach a custom plan to
the matching user account. New requests surface in the admin notification
feed until handled.
"""

import logging
import time
import uuid

from app.db import SalesRequest, User, db_session

logger = logging.getLogger(__name__)

VALID_STATUSES = ("new", "contacted", "closed")

_MAX_LEN = {"name": 120, "email": 200, "company": 200, "phone": 40, "message": 4000, "plan": 60}


class SalesService:
    def create(self, data: dict) -> dict:
        """Create a request from the public form. Raises ValueError on bad input."""
        fields = {}
        for key, max_len in _MAX_LEN.items():
            value = (data.get(key) or "").strip()
            if len(value) > max_len:
                value = value[:max_len]
            fields[key] = value

        if not fields["name"] or not fields["email"] or not fields["message"]:
            raise ValueError("name, email and message are required")
        if "@" not in fields["email"] or "." not in fields["email"].split("@")[-1]:
            raise ValueError("Invalid email address")

        now = time.time()
        with db_session() as db:
            row = SalesRequest(
                id=str(uuid.uuid4()),
                status="new",
                created_at=now,
                updated_at=now,
                **fields,
            )
            db.add(row)
            db.flush()
            logger.info("New sales request from %s (%s)", fields["email"], fields["company"])
            return row.to_dict()

    def list_requests(self, limit: int = 100) -> list[dict]:
        """All requests, newest first, annotated with a matching user account."""
        with db_session() as db:
            rows = (
                db.query(SalesRequest)
                .order_by(SalesRequest.created_at.desc())
                .limit(limit)
                .all()
            )
            results = []
            emails = {r.email.lower() for r in rows if r.email}
            users = (
                {
                    u.email: {"id": u.id, "plan": u.plan}
                    for u in db.query(User).filter(User.email.in_(emails)).all()
                }
                if emails
                else {}
            )
            for r in rows:
                data = r.to_dict()
                match = users.get((r.email or "").lower())
                data["user_id"] = match["id"] if match else None
                data["user_plan"] = match["plan"] if match else None
                results.append(data)
            return results

    def set_status(self, request_id: str, status: str) -> dict | None:
        if status not in VALID_STATUSES:
            raise ValueError(f"Invalid status '{status}'. Valid: {', '.join(VALID_STATUSES)}")
        with db_session() as db:
            row = db.get(SalesRequest, request_id)
            if not row:
                return None
            row.status = status
            row.updated_at = time.time()
            db.flush()
            return row.to_dict()

    def delete(self, request_id: str) -> bool:
        with db_session() as db:
            row = db.get(SalesRequest, request_id)
            if not row:
                return False
            db.delete(row)
            return True

    def pending(self) -> list[dict]:
        """Unhandled requests (for the admin notification feed)."""
        with db_session() as db:
            rows = (
                db.query(SalesRequest)
                .filter(SalesRequest.status == "new")
                .order_by(SalesRequest.created_at.desc())
                .limit(10)
                .all()
            )
            return [r.to_dict() for r in rows]
