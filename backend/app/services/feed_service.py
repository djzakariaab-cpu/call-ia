"""Global search and the notification feed.

Both are read-only views over existing tables (no schema changes):

- search(): contacts / calls / campaigns matching a query, scoped like every
  other endpoint (clients see their own, admins see all).
- notifications(): recent activity derived on the fly — finished calls,
  completed campaigns, failed scheduled calls — plus live usage warnings from
  plan_service. "Unread" state is the client's concern (last-seen timestamp).
"""

import logging
import time

from sqlalchemy import or_

from app.db import (
    Call,
    Campaign,
    CampaignContact,
    Contact,
    Lead,
    NotificationDismissal,
    ScheduledCall,
    db_session,
)
from app.services import scoping

logger = logging.getLogger(__name__)

NOTIFICATION_WINDOW_SECONDS = 48 * 3600
TERMINAL_CALL_STATUSES = ("done", "completed", "failed", "canceled")


class FeedService:
    # --- Search -----------------------------------------------------------

    def search(
        self, q: str, user_id: str | None, is_admin: bool, limit: int = 5
    ) -> dict:
        like = f"%{q.strip()}%"
        with db_session() as db:
            contacts = db.query(Contact).filter(
                or_(
                    Contact.first_name.ilike(like),
                    Contact.last_name.ilike(like),
                    Contact.phone_number.ilike(like),
                    Contact.profession.ilike(like),
                )
            )
            calls = db.query(Call).filter(
                or_(
                    Call.contact_name.ilike(like),
                    Call.phone_number.ilike(like),
                    Call.summary.ilike(like),
                )
            )
            campaigns = db.query(Campaign).filter(Campaign.name.ilike(like))
            # Tenant scoping (platform staff bypass).
            contacts = scoping.scoped(contacts, Contact, user_id, is_admin)
            calls = scoping.scoped(calls, Call, user_id, is_admin)
            campaigns = scoping.scoped(campaigns, Campaign, user_id, is_admin)

            return {
                "contacts": [
                    {
                        "id": c.id,
                        "name": f"{c.first_name or ''} {c.last_name or ''}".strip(),
                        "phone_number": c.phone_number,
                        "status": c.status,
                    }
                    for c in contacts.order_by(Contact.created_at.desc()).limit(limit)
                ],
                "calls": [
                    {
                        "session_id": c.session_id,
                        "contact_name": c.contact_name,
                        "phone_number": c.phone_number,
                        "status": c.status,
                        "created_at": c.created_at,
                        "summary": (c.summary or "")[:140],
                    }
                    for c in calls.order_by(Call.created_at.desc()).limit(limit)
                ],
                "campaigns": [
                    {"id": c.id, "name": c.name, "status": c.status}
                    for c in campaigns.order_by(Campaign.created_at.desc()).limit(limit)
                ],
            }

    # --- Notifications ----------------------------------------------------------

    def notifications(self, user: dict, limit: int = 20) -> list[dict]:
        from app.services import plan_service

        user_id = user.get("id")
        is_admin = user.get("role") in ("admin", "superadmin")
        since = time.time() - NOTIFICATION_WINDOW_SECONDS
        items: list[dict] = []

        with db_session() as db:
            calls = db.query(Call).filter(
                Call.updated_at >= since,
                Call.status.in_(TERMINAL_CALL_STATUSES),
                Call.direction == "outbound",
            )
            campaigns = db.query(Campaign).filter(
                Campaign.completed_at >= since,
                Campaign.status.in_(("completed", "canceled")),
            )
            failed_scheduled = db.query(ScheduledCall).filter(
                ScheduledCall.updated_at >= since, ScheduledCall.status == "failed"
            )
            # New qualified leads awaiting a human (the "ticket" surface).
            leads = db.query(Lead).filter(
                Lead.created_at >= since,
                Lead.qualified == 1,
                Lead.status == "new",
            )
            # Tenant scoping (platform staff bypass).
            calls = scoping.scoped(calls, Call, user_id, is_admin)
            campaigns = scoping.scoped(campaigns, Campaign, user_id, is_admin)
            failed_scheduled = scoping.scoped(
                failed_scheduled, ScheduledCall, user_id, is_admin
            )
            leads = scoping.scoped(leads, Lead, user_id, is_admin)

            for ld in leads.order_by(Lead.created_at.desc()).limit(15):
                items.append(
                    {
                        "id": f"lead-{ld.id}",
                        "type": "new_lead",
                        "ts": ld.created_at,
                        "contact_name": ld.contact_name or ld.phone_number,
                        "phone_number": ld.phone_number,
                        "service_interest": ld.service_interest,
                        "intent": ld.intent,
                        "transferred": bool(ld.transferred),
                    }
                )

            for c in calls.order_by(Call.updated_at.desc()).limit(15):
                items.append(
                    {
                        "id": f"call-{c.session_id}",
                        "type": "call_failed" if c.status == "failed" else "call_completed",
                        "ts": c.updated_at,
                        "contact_name": c.contact_name or c.phone_number,
                        "phone_number": c.phone_number,
                        "call_successful": c.call_successful,
                        "duration_secs": c.duration_secs,
                    }
                )

            for camp in campaigns.order_by(Campaign.completed_at.desc()).limit(10):
                counts: dict[str, int] = {}
                rows = (
                    db.query(CampaignContact.status)
                    .filter(CampaignContact.campaign_id == camp.id)
                    .all()
                )
                for (status,) in rows:
                    counts[status] = counts.get(status, 0) + 1
                items.append(
                    {
                        "id": f"campaign-{camp.id}",
                        "type": "campaign_done",
                        "ts": camp.completed_at,
                        "name": camp.name,
                        "status": camp.status,
                        "completed": counts.get("completed", 0),
                        "failed": counts.get("failed", 0),
                        "total": sum(counts.values()),
                    }
                )

            for s in failed_scheduled.order_by(ScheduledCall.updated_at.desc()).limit(10):
                items.append(
                    {
                        "id": f"scheduled-{s.id}",
                        "type": "scheduled_failed",
                        "ts": s.updated_at,
                        "contact_name": s.contact_name or s.phone_number,
                        "error": s.last_error,
                    }
                )

        # Unhandled contact-sales requests (admins only; shown until triaged).
        if is_admin:
            from app.services import sales_service

            for req in sales_service.pending():
                items.append(
                    {
                        "id": f"sales-{req['id']}",
                        "type": "sales_request",
                        "ts": req["created_at"],
                        "name": req["name"],
                        "company": req["company"],
                        "email": req["email"],
                        "plan": req["plan"],
                    }
                )

        # Live plan/usage warnings (always "now"; the client decides read state).
        usage = plan_service.usage_summary(user)
        now = time.time()
        # NB: these are *live status* items, re-derived (ts=now) on every fetch,
        # so they must NOT drive the unread badge — the client keys "unread" off
        # `live`. They're shown in the list but never counted as new.
        if usage["blocked"]:
            items.append(
                {
                    "id": "usage-blocked",
                    "type": "limit_reached",
                    "ts": now,
                    "live": True,
                    "reason": usage["blocked_reason"],
                }
            )
        elif usage.get("percent_used") is not None and usage["percent_used"] >= 80:
            items.append(
                {
                    "id": f"usage-{usage['percent_used']}",
                    "type": "usage_warning",
                    "ts": now,
                    "live": True,
                    "percent_used": usage["percent_used"],
                    "remaining_minutes": usage["remaining_minutes"],
                }
            )
        trial = usage.get("trial")
        if trial and not trial["expired"] and trial["days_left"] is not None and trial["days_left"] <= 3:
            items.append(
                {
                    "id": f"trial-{trial['days_left']}",
                    "type": "trial_ending",
                    "ts": now,
                    "live": True,
                    "days_left": trial["days_left"],
                }
            )

        dismissed = self._dismissed_ids(user_id)
        if dismissed:
            items = [i for i in items if i["id"] not in dismissed]

        items.sort(key=lambda i: i["ts"] or 0, reverse=True)
        return items[:limit]

    # --- Dismissals -----------------------------------------------------------

    @staticmethod
    def _dismissed_ids(user_id: str | None) -> set[str]:
        if not user_id:
            return set()
        with db_session() as db:
            return {
                row.notif_id
                for row in db.query(NotificationDismissal).filter(
                    NotificationDismissal.user_id == user_id
                )
            }

    def dismiss(self, user_id: str, notif_id: str) -> None:
        """Hide a single notification for this user."""
        if not user_id or not notif_id:
            return
        with db_session() as db:
            if not db.get(NotificationDismissal, (user_id, notif_id)):
                db.add(
                    NotificationDismissal(
                        user_id=user_id, notif_id=notif_id, dismissed_at=time.time()
                    )
                )

    def clear_all(self, user: dict) -> int:
        """Dismiss every notification currently visible to this user."""
        user_id = user.get("id")
        current = self.notifications(user, limit=200)
        now = time.time()
        with db_session() as db:
            for item in current:
                if not db.get(NotificationDismissal, (user_id, item["id"])):
                    db.add(
                        NotificationDismissal(
                            user_id=user_id, notif_id=item["id"], dismissed_at=now
                        )
                    )
        return len(current)
