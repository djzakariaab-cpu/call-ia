"""Background auto-save of call recordings and transcripts.

When a call is placed we spawn a daemon thread that polls ElevenLabs for the
conversation status. Once the conversation reaches a terminal state ("done" /
"failed"), it saves the audio + transcript to RECORDINGS_DIR and updates the
session outcome. This avoids needing the post-call webhook (and a stable public
URL) for local development.

State lives in memory, so a call in progress during a server restart will not be
auto-saved -- it can still be fetched on demand via the /audio endpoint.
"""

import logging
import os
import threading
import time

from config import RECORDINGS_DIR, SAVE_RECORDINGS

logger = logging.getLogger(__name__)

POLL_INTERVAL_SECONDS = 5
MAX_WAIT_SECONDS = 20 * 60
TERMINAL_STATUSES = {"done", "failed"}


def start_auto_save(session_id: str, conversation_id: str | None) -> None:
    """Kick off a background thread that saves the recording once the call ends."""
    if not SAVE_RECORDINGS or not conversation_id:
        return
    thread = threading.Thread(
        target=_run,
        args=(session_id, conversation_id),
        daemon=True,
        name=f"autosave-{conversation_id[:8]}",
    )
    thread.start()
    logger.info("Started auto-save poller for conversation %s", conversation_id)


def _run(session_id: str, conversation_id: str) -> None:
    # Imported lazily to avoid a circular import with the services package.
    from app.services import elevenlabs_service

    deadline = time.time() + MAX_WAIT_SECONDS
    status = None
    while time.time() < deadline:
        details = elevenlabs_service.get_conversation_details(conversation_id)
        if details:
            status = details.get("status")
            if status in TERMINAL_STATUSES:
                break
        time.sleep(POLL_INTERVAL_SECONDS)
    else:
        logger.warning("Auto-save poller timed out for %s", conversation_id)

    finalize(session_id, conversation_id, fallback_status=status or "completed")


def finalize(
    session_id: str, conversation_id: str, fallback_status: str = "completed"
) -> dict | None:
    """Fetch the final conversation state and settle the call row.

    Idempotent; also used by the dispatcher's stale-call sweep to repair calls
    whose in-memory poller died in a server restart.
    """
    from app.services import (
        elevenlabs_service, conversation_service, post_call_service, lead_service,
    )

    outcome = {}
    if SAVE_RECORDINGS:
        # If the files already exist (e.g. the webhook beat us to it), skip the work.
        json_path = os.path.join(RECORDINGS_DIR, f"{conversation_id}.json")
        mp3_path = os.path.join(RECORDINGS_DIR, f"{conversation_id}.mp3")

        if os.path.exists(mp3_path):
            outcome["recording_path"] = mp3_path
        else:
            rec = elevenlabs_service.download_conversation_audio(conversation_id, RECORDINGS_DIR)
            if rec:
                outcome["recording_path"] = rec

        if os.path.exists(json_path):
            outcome["transcript_path"] = json_path
        else:
            tr = elevenlabs_service.save_transcript(conversation_id, RECORDINGS_DIR)
            if tr:
                outcome["transcript_path"] = tr

    # Pull status / summary / duration / success from the final conversation details.
    details = elevenlabs_service.get_conversation_details(conversation_id) or {}
    analysis = details.get("analysis") or {}
    metadata = details.get("metadata") or {}
    status = details.get("status") if details.get("status") in TERMINAL_STATUSES else None
    if analysis.get("transcript_summary"):
        outcome["summary"] = analysis["transcript_summary"]
    if analysis.get("call_successful"):
        outcome["call_successful"] = analysis["call_successful"]
    # Keep the full analysis so the post-call pipeline can read
    # data_collection_results (lead capture) — the webhook path already does.
    if analysis:
        outcome["analysis"] = analysis
    # Did the agent warm-transfer to a human? Compute it here (transcript is on
    # hand) and store just the boolean, so lead capture doesn't keep the transcript.
    outcome["transferred"] = lead_service.detect_transfer(details.get("transcript"))
    duration = metadata.get("call_duration_secs")
    if duration is not None:
        outcome["duration_secs"] = duration

    session = conversation_service.update_session(
        session_id, status=status or fallback_status, outcome=outcome
    )
    if session:
        # Feed the outcome back into contacts and any campaign this call was
        # part of (retry scheduling, completion detection).
        post_call_service.process(session)
    logger.info(
        "Finalized conversation %s (status=%s, files=%s)",
        conversation_id,
        status or fallback_status,
        list(outcome.keys()),
    )
    return session
