"""Contact management, persisted to the database.

Replaces the old Supabase `clients` table. Used by the call UI's contact picker,
the Client Database page, and CSV bulk import.
"""

import logging
import time
import uuid

from app.db import Contact, db_session
from app.services import scoping

logger = logging.getLogger(__name__)


def _as_int(value) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


class ContactService:
    def list_contacts(
        self, user_id: str | None = None, is_admin: bool = False, limit: int = 1000
    ) -> list[dict]:
        """List contacts. Admins see all; otherwise scoped to user_id."""
        with db_session() as db:
            query = scoping.scoped(db.query(Contact), Contact, user_id, is_admin)
            rows = (
                query.order_by(Contact.last_name.asc(), Contact.first_name.asc())
                .limit(limit)
                .all()
            )
            return [c.to_dict() for c in rows]

    def _row_from(self, data: dict, user_id: str | None) -> Contact:
        return Contact(
            id=str(uuid.uuid4()),
            user_id=user_id,
            org_id=scoping.resolve_org_id(user_id),
            first_name=(data.get("first_name") or "").strip(),
            last_name=(data.get("last_name") or "").strip(),
            phone_number=(data.get("phone_number") or data.get("phone") or "").strip(),
            age=_as_int(data.get("age")),
            profession=(data.get("profession") or "").strip(),
            status=(data.get("status") or "Active"),
            created_at=time.time(),
        )

    def create_contact(self, data: dict, user_id: str | None = None) -> dict:
        with db_session() as db:
            contact = self._row_from(data, user_id)
            db.add(contact)
            db.flush()
            return contact.to_dict()

    def _owned(self, contact: Contact, user_id: str | None, is_admin: bool) -> bool:
        return scoping.owns(contact, user_id, is_admin)

    def update_contact(
        self, contact_id: str, data: dict, user_id: str | None = None, is_admin: bool = False
    ) -> dict | None:
        with db_session() as db:
            contact = db.get(Contact, contact_id)
            if not contact or not self._owned(contact, user_id, is_admin):
                return None
            for key in ("first_name", "last_name", "phone_number", "profession", "status"):
                if key in data and data[key] is not None:
                    setattr(contact, key, data[key])
            if "age" in data:
                contact.age = _as_int(data["age"])
            db.flush()
            return contact.to_dict()

    def delete_contact(
        self, contact_id: str, user_id: str | None = None, is_admin: bool = False
    ) -> bool:
        with db_session() as db:
            contact = db.get(Contact, contact_id)
            if not contact or not self._owned(contact, user_id, is_admin):
                return False
            db.delete(contact)
            return True

    def bulk_create(self, rows: list[dict], user_id: str | None = None) -> int:
        """Insert many contacts; skips rows without a phone number."""
        created = 0
        with db_session() as db:
            for row in rows:
                phone = (row.get("phone_number") or row.get("phone") or "").strip()
                if not phone:
                    continue
                db.add(self._row_from(row, user_id))
                created += 1
            db.flush()
        logger.info("Bulk-created %d contacts", created)
        return created
