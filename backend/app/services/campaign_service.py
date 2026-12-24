"""Campaign (bulk-calling) management, persisted to the database.

A campaign is a named queue of contacts dialed by one ElevenLabs agent. The
queue items snapshot the contact's phone/name at creation time so later edits
to the contact don't change a running campaign. The background dispatcher
(app.services.dispatcher) works the queue; this service owns all state
transitions.
"""

import logging
import time
import uuid

from app.db import Campaign, CampaignContact, db_session
from app.services import scoping

logger = logging.getLogger(__name__)

ACTIVE_ITEM_STATUSES = ("pending", "calling")


class CampaignService:
    # --- CRUD -------------------------------------------------------------

    def create_campaign(
        self,
        name: str,
        agent_id: str | None,
        contacts: list[dict],
        user_id: str | None = None,
        max_concurrent: int = 1,
        max_attempts: int = 2,
        retry_delay_secs: int = 600,
        scheduled_at: float | None = None,
    ) -> dict:
        """Create a campaign plus one queue item per contact.

        `contacts` rows need at least phone_number; contact_id / name optional.
        """
        now = time.time()
        campaign_id = str(uuid.uuid4())
        org_id = scoping.resolve_org_id(user_id)
        with db_session() as db:
            campaign = Campaign(
                id=campaign_id,
                user_id=user_id,
                org_id=org_id,
                name=(name or "").strip() or "Untitled campaign",
                agent_id=agent_id,
                status="scheduled" if scheduled_at else "draft",
                max_concurrent=max(1, min(int(max_concurrent or 1), 10)),
                max_attempts=max(1, min(int(max_attempts or 2), 5)),
                retry_delay_secs=max(30, int(retry_delay_secs or 600)),
                scheduled_at=scheduled_at,
                created_at=now,
                updated_at=now,
            )
            db.add(campaign)
            for row in contacts:
                phone = (row.get("phone_number") or "").strip()
                if not phone:
                    continue
                db.add(
                    CampaignContact(
                        id=str(uuid.uuid4()),
                        campaign_id=campaign_id,
                        org_id=org_id,
                        contact_id=row.get("contact_id"),
                        phone_number=phone,
                        contact_name=(row.get("contact_name") or "").strip(),
                        status="pending",
                        attempts=0,
                        next_attempt_at=now,
                        created_at=now,
                        updated_at=now,
                    )
                )
            db.flush()
            return campaign.to_dict()

    def get_campaign(
        self, campaign_id: str, user_id: str | None = None, is_admin: bool = False
    ) -> dict | None:
        with db_session() as db:
            campaign = db.get(Campaign, campaign_id)
            if not campaign or not scoping.owns(campaign, user_id, is_admin):
                return None
            result = campaign.to_dict()
            result["progress"] = self._progress(db, campaign_id)
            return result

    def get_items(
        self, campaign_id: str, user_id: str | None = None, is_admin: bool = False
    ) -> list[dict] | None:
        with db_session() as db:
            campaign = db.get(Campaign, campaign_id)
            if not campaign or not scoping.owns(campaign, user_id, is_admin):
                return None
            items = (
                db.query(CampaignContact)
                .filter(CampaignContact.campaign_id == campaign_id)
                .order_by(CampaignContact.created_at.asc())
                .all()
            )
            return [i.to_dict() for i in items]

    def list_campaigns(
        self, user_id: str | None = None, is_admin: bool = False, limit: int = 100
    ) -> list[dict]:
        with db_session() as db:
            query = scoping.scoped(db.query(Campaign), Campaign, user_id, is_admin)
            campaigns = query.order_by(Campaign.created_at.desc()).limit(limit).all()
            results = []
            for c in campaigns:
                row = c.to_dict()
                row["progress"] = self._progress(db, c.id)
                results.append(row)
            return results

    def delete_campaign(
        self, campaign_id: str, user_id: str | None = None, is_admin: bool = False
    ) -> bool:
        """Delete a campaign and its queue (only when not running)."""
        with db_session() as db:
            campaign = db.get(Campaign, campaign_id)
            if not campaign or not scoping.owns(campaign, user_id, is_admin):
                return False
            if campaign.status == "running":
                return False
            db.query(CampaignContact).filter(
                CampaignContact.campaign_id == campaign_id
            ).delete()
            db.delete(campaign)
            return True

    # --- State transitions (start / pause / cancel) ------------------------

    def set_status(
        self,
        campaign_id: str,
        status: str,
        user_id: str | None = None,
        is_admin: bool = False,
    ) -> dict | None:
        allowed = {
            "running": ("draft", "scheduled", "paused"),
            "paused": ("running",),
            "canceled": ("draft", "scheduled", "running", "paused"),
        }
        with db_session() as db:
            campaign = db.get(Campaign, campaign_id)
            if not campaign or not scoping.owns(campaign, user_id, is_admin):
                return None
            if campaign.status not in allowed.get(status, ()):
                return {"error": f"Cannot go from '{campaign.status}' to '{status}'"}

            now = time.time()
            campaign.status = status
            campaign.updated_at = now
            if status == "running" and not campaign.started_at:
                campaign.started_at = now
            if status == "canceled":
                campaign.completed_at = now
                # Calls already in flight finish on their own; drop the rest.
                db.query(CampaignContact).filter(
                    CampaignContact.campaign_id == campaign_id,
                    CampaignContact.status == "pending",
                ).update({"status": "canceled", "updated_at": now})
            db.flush()
            result = campaign.to_dict()
            result["progress"] = self._progress(db, campaign_id)
            return result

    # --- Dispatcher API -----------------------------------------------------

    def campaigns_to_run(self) -> list[dict]:
        """Running campaigns, plus scheduled ones whose start time has passed."""
        now = time.time()
        with db_session() as db:
            due = (
                db.query(Campaign)
                .filter(Campaign.status == "scheduled", Campaign.scheduled_at <= now)
                .all()
            )
            for campaign in due:
                campaign.status = "running"
                campaign.started_at = campaign.started_at or now
                campaign.updated_at = now
                logger.info("Campaign %s auto-started on schedule", campaign.id)
            db.flush()
            running = db.query(Campaign).filter(Campaign.status == "running").all()
            return [c.to_dict() for c in running]

    def claim_next_items(self, campaign: dict) -> list[dict]:
        """Atomically claim up to (max_concurrent - in flight) due pending items."""
        now = time.time()
        with db_session() as db:
            calling = (
                db.query(CampaignContact)
                .filter(
                    CampaignContact.campaign_id == campaign["id"],
                    CampaignContact.status == "calling",
                )
                .count()
            )
            slots = max(0, (campaign.get("max_concurrent") or 1) - calling)
            if not slots:
                return []
            items = (
                db.query(CampaignContact)
                .filter(
                    CampaignContact.campaign_id == campaign["id"],
                    CampaignContact.status == "pending",
                    CampaignContact.next_attempt_at <= now,
                )
                .order_by(CampaignContact.next_attempt_at.asc())
                .limit(slots)
                .all()
            )
            for item in items:
                item.status = "calling"
                item.attempts = (item.attempts or 0) + 1
                item.updated_at = now
            db.flush()
            return [i.to_dict() for i in items]

    def mark_item_dispatched(self, item_id: str, session_id: str) -> None:
        with db_session() as db:
            item = db.get(CampaignContact, item_id)
            if item:
                item.session_id = session_id
                item.updated_at = time.time()

    def settle_item(
        self, item_id: str, success: bool, error: str | None = None
    ) -> None:
        """Record a finished attempt; requeue for retry or mark failed/completed."""
        with db_session() as db:
            item = db.get(CampaignContact, item_id)
            if not item or item.status != "calling":
                return
            campaign = db.get(Campaign, item.campaign_id)
            now = time.time()
            if success:
                item.status = "completed"
            elif campaign and (item.attempts or 0) < (campaign.max_attempts or 1):
                item.status = "pending"
                item.next_attempt_at = now + (campaign.retry_delay_secs or 600)
                logger.info(
                    "Campaign item %s requeued (attempt %d/%d): %s",
                    item_id, item.attempts, campaign.max_attempts, error,
                )
            else:
                item.status = "failed"
            item.last_error = error
            item.updated_at = now

    def settle_by_session(self, session_id: str, success: bool, error: str | None = None) -> None:
        """Settle the queue item that produced this call session (if any)."""
        with db_session() as db:
            item = (
                db.query(CampaignContact)
                .filter(CampaignContact.session_id == session_id)
                .first()
            )
            item_id = item.id if item else None
        if item_id:
            self.settle_item(item_id, success, error)

    def finish_if_done(self, campaign_id: str) -> None:
        """Mark a running campaign completed once nothing is pending or calling."""
        with db_session() as db:
            campaign = db.get(Campaign, campaign_id)
            if not campaign or campaign.status != "running":
                return
            remaining = (
                db.query(CampaignContact)
                .filter(
                    CampaignContact.campaign_id == campaign_id,
                    CampaignContact.status.in_(ACTIVE_ITEM_STATUSES),
                )
                .count()
            )
            if remaining == 0:
                now = time.time()
                campaign.status = "completed"
                campaign.completed_at = now
                campaign.updated_at = now
                logger.info("Campaign %s completed", campaign_id)

    # --- Helpers -------------------------------------------------------------

    @staticmethod
    def _progress(db, campaign_id: str) -> dict:
        counts = {"pending": 0, "calling": 0, "completed": 0, "failed": 0, "canceled": 0}
        rows = (
            db.query(CampaignContact.status)
            .filter(CampaignContact.campaign_id == campaign_id)
            .all()
        )
        for (status,) in rows:
            counts[status] = counts.get(status, 0) + 1
        counts["total"] = len(rows)
        return counts
