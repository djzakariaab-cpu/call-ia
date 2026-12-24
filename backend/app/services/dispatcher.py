"""Background dispatcher for scheduled calls and campaigns.

One daemon thread per worker process, started from create_app(). Every tick it:

1. fires scheduled calls whose time has arrived,
2. auto-starts scheduled campaigns and dials the next contacts of running
   campaigns (respecting each campaign's max_concurrent),
3. sweeps "calling" queue items whose call ended but was never settled (e.g.
   the recording poller died in a restart), so campaigns can't get stuck.

State transitions all happen in campaign_service / the scheduled_calls table,
so a single tick crashing never strands a call in a half-claimed state for
longer than the stuck-item sweep window.

NOTE: like the in-memory recording poller, this assumes one worker process.
With multiple gunicorn workers each would run its own dispatcher; move to a
proper queue (or leader election) before scaling out.
"""

import logging
import threading
import time

from app.db import ScheduledCall, db_session

logger = logging.getLogger(__name__)

TICK_SECONDS = 5
# A call still marked "calling" after this long is settled from its session
# status (matches the recording poller's 20-minute give-up window).
STUCK_AFTER_SECONDS = 25 * 60
# An outbound call still non-terminal after this long lost its poller (server
# restart) and is finalized from ElevenLabs' record of the conversation.
STALE_CALL_AFTER_SECONDS = 30 * 60
TERMINAL_CALL_STATUSES = {"done", "failed", "completed", "canceled"}

_started = threading.Event()


def start() -> None:
    """Start the dispatcher thread (idempotent per process)."""
    if _started.is_set():
        return
    _started.set()
    thread = threading.Thread(target=_loop, daemon=True, name="dispatcher")
    thread.start()
    logger.info("Dispatcher started (tick every %ss)", TICK_SECONDS)


def _loop() -> None:
    tick = 0
    while True:
        try:
            _fire_due_scheduled_calls()
            _work_campaigns()
            # Stale-call sweep once a minute: repairs calls whose in-memory
            # poller died in a restart (otherwise stuck "initiated" forever).
            if tick % 12 == 0:
                _sweep_stale_calls()
            # Appointment/reservation reminders every ~5 min (not time-critical).
            if tick % 60 == 0:
                from app.services import reminder_service
                reminder_service.sweep()
            # Recordings retention sweep once a day (bounds local disk growth).
            if tick % 17280 == 0:  # 17280 * 5s = 24h
                _sweep_old_recordings()
        except Exception:
            logger.exception("Dispatcher tick failed")
        tick += 1
        time.sleep(TICK_SECONDS)


# --- Scheduled single calls ----------------------------------------------------


def _fire_due_scheduled_calls() -> None:
    from app.services import call_runner

    now = time.time()
    # Claim due rows first (separate transaction) so a slow/failing call can't
    # block or double-fire the others.
    with db_session() as db:
        due = (
            db.query(ScheduledCall)
            .filter(ScheduledCall.status == "pending", ScheduledCall.scheduled_at <= now)
            .all()
        )
        claimed = []
        for row in due:
            row.status = "dispatched"
            row.updated_at = now
            claimed.append(row.to_dict())

    for sched in claimed:
        result = call_runner.place_call(
            phone_number=sched["phone_number"],
            contact_name=sched["contact_name"],
            agent_id=sched["agent_id"],
            user_id=sched["user_id"],
        )
        with db_session() as db:
            row = db.get(ScheduledCall, sched["id"])
            if not row:
                continue
            if result.get("success"):
                row.session_id = result["session_id"]
            else:
                row.status = "failed"
                row.last_error = result.get("error")
            row.updated_at = time.time()
        logger.info(
            "Scheduled call %s fired (success=%s)", sched["id"], result.get("success")
        )


# --- Recordings retention ---------------------------------------------------------


def _sweep_old_recordings() -> None:
    """Delete local recording/transcript files older than the retention window.

    No-op when RECORDING_RETENTION_DAYS is 0. Local files are a cache (the
    audio/transcript endpoints re-fetch from ElevenLabs on demand), so this only
    bounds disk usage; it doesn't lose data the source still has.
    """
    import os
    from config import RECORDING_RETENTION_DAYS, RECORDINGS_DIR

    days = RECORDING_RETENTION_DAYS
    if not days or days <= 0 or not os.path.isdir(RECORDINGS_DIR):
        return
    cutoff = time.time() - days * 86400
    removed = 0
    for name in os.listdir(RECORDINGS_DIR):
        path = os.path.join(RECORDINGS_DIR, name)
        try:
            if os.path.isfile(path) and os.path.getmtime(path) < cutoff:
                os.remove(path)
                removed += 1
        except OSError:
            continue
    if removed:
        logger.info("Recordings retention: removed %d files older than %d days", removed, days)


# --- Stale calls ------------------------------------------------------------------


def _sweep_stale_calls() -> None:
    """Finalize outbound calls stuck in a non-terminal status for too long."""
    from app.db import Call
    from app.services import conversation_service, recording_poller

    cutoff = time.time() - STALE_CALL_AFTER_SECONDS
    with db_session() as db:
        rows = (
            db.query(Call)
            .filter(
                Call.direction == "outbound",
                ~Call.status.in_(tuple(TERMINAL_CALL_STATUSES)),
                Call.created_at < cutoff,
            )
            .limit(10)
            .all()
        )
        stale = [(c.session_id, c.conversation_id) for c in rows]

    for session_id, conversation_id in stale:
        logger.info("Sweeping stale call %s (conv %s)", session_id, conversation_id)
        if conversation_id:
            recording_poller.finalize(session_id, conversation_id, fallback_status="failed")
        else:
            conversation_service.update_session(session_id, status="failed")


# --- Campaigns ------------------------------------------------------------------


def _work_campaigns() -> None:
    from app.services import call_runner, campaign_service

    for campaign in campaign_service.campaigns_to_run():
        _sweep_stuck_items(campaign["id"])

        for item in campaign_service.claim_next_items(campaign):
            result = call_runner.place_call(
                phone_number=item["phone_number"],
                contact_name=item["contact_name"],
                agent_id=campaign["agent_id"],
                user_id=campaign["user_id"],
                campaign_id=campaign["id"],
            )
            if result.get("success"):
                campaign_service.mark_item_dispatched(item["id"], result["session_id"])
            else:
                # Could not even place the call -- settle the attempt now.
                campaign_service.settle_item(
                    item["id"], success=False, error=result.get("error")
                )

        campaign_service.finish_if_done(campaign["id"])


def _sweep_stuck_items(campaign_id: str) -> None:
    """Settle 'calling' items whose call ended without the poller settling them."""
    from app.db import CampaignContact
    from app.services import campaign_service, conversation_service

    now = time.time()
    with db_session() as db:
        calling = (
            db.query(CampaignContact)
            .filter(
                CampaignContact.campaign_id == campaign_id,
                CampaignContact.status == "calling",
            )
            .all()
        )
        calling = [i.to_dict() for i in calling]

    for item in calling:
        session = (
            conversation_service.get_session(item["session_id"])
            if item["session_id"]
            else None
        )
        if session and session.get("status") in TERMINAL_CALL_STATUSES:
            success = session.get("status") in ("done", "completed") and bool(
                session.get("duration_secs")
            )
            campaign_service.settle_item(
                item["id"], success=success, error=None if success else "Call ended without connecting"
            )
        elif now - (item.get("updated_at") or now) > STUCK_AFTER_SECONDS:
            campaign_service.settle_item(
                item["id"], success=False, error="Timed out waiting for call result"
            )
