"""ElevenLabs post-call webhook.

ElevenLabs POSTs here after a conversation ends with the transcript and
analysis. We verify the HMAC signature and persist the outcome on the matching
session.

Configure the webhook URL ({SERVER_URL}/elevenlabs/post-call) and copy the
generated secret into ELEVENLABS_WEBHOOK_SECRET. Signature header format:

    ElevenLabs-Signature: t=<unix_ts>,v0=<hex_hmac_sha256("{t}.{raw_body}")>
"""

import hashlib
import hmac
import json
import logging
import time

from flask import Blueprint, request

from app.services import conversation_service, elevenlabs_service, lead_service, post_call_service
from config import ELEVENLABS_WEBHOOK_SECRET, SAVE_RECORDINGS, RECORDINGS_DIR

logger = logging.getLogger(__name__)

elevenlabs_blueprint = Blueprint("elevenlabs", __name__, url_prefix="/elevenlabs")

# Reject signatures whose timestamp is older than this (replay protection).
_SIGNATURE_TOLERANCE_SECONDS = 30 * 60


def _verify_signature(raw_body: bytes, header: str | None, secret: str) -> bool:
    """Verify the ElevenLabs-Signature header against the raw request body."""
    if not header:
        return False
    try:
        parts = dict(piece.split("=", 1) for piece in header.split(","))
        timestamp = parts.get("t")
        provided = parts.get("v0")
        if not timestamp or not provided:
            return False

        if abs(time.time() - int(timestamp)) > _SIGNATURE_TOLERANCE_SECONDS:
            logger.warning("Webhook signature timestamp outside tolerance")
            return False

        signed_payload = f"{timestamp}.{raw_body.decode('utf-8')}"
        expected = hmac.new(
            secret.encode("utf-8"), signed_payload.encode("utf-8"), hashlib.sha256
        ).hexdigest()
        return hmac.compare_digest(expected, provided)
    except Exception:
        logger.exception("Failed to parse/verify webhook signature")
        return False


@elevenlabs_blueprint.route("/post-call", methods=["POST"])
def post_call():
    raw_body = request.get_data()

    if ELEVENLABS_WEBHOOK_SECRET:
        signature = request.headers.get("ElevenLabs-Signature")
        if not _verify_signature(raw_body, signature, ELEVENLABS_WEBHOOK_SECRET):
            logger.warning("Rejected post-call webhook with invalid signature")
            return {"error": "Invalid signature"}, 401
    else:
        # Fail closed: an unsigned webhook would let anyone forge call outcomes.
        logger.warning("Rejected post-call webhook: ELEVENLABS_WEBHOOK_SECRET is not set")
        return {"error": "Webhook not configured"}, 401

    try:
        payload = json.loads(raw_body)
    except ValueError:
        return {"error": "Invalid JSON"}, 400

    # Payload shape: {"type": ..., "data": {conversation_id, status, transcript, analysis, ...}}
    data = payload.get("data", payload)
    conversation_id = data.get("conversation_id")
    if not conversation_id:
        logger.warning("Post-call webhook missing conversation_id")
        return {"error": "Missing conversation_id"}, 400

    status = data.get("status", "completed")
    analysis = data.get("analysis") or {}
    metadata = data.get("metadata") or {}
    outcome = {
        "transcript": data.get("transcript"),
        "analysis": analysis,
        "metadata": metadata,
        # Did the agent warm-transfer the call to a human?
        "transferred": lead_service.detect_transfer(data.get("transcript")),
        # Promote the fields that map onto dedicated call columns.
        "summary": analysis.get("transcript_summary"),
        "call_successful": analysis.get("call_successful"),
        "duration_secs": metadata.get("call_duration_secs"),
    }

    # Save the recording and transcript locally (best effort).
    if SAVE_RECORDINGS:
        recording_path = elevenlabs_service.download_conversation_audio(
            conversation_id, RECORDINGS_DIR
        )
        if recording_path:
            outcome["recording_path"] = recording_path

        transcript_path = elevenlabs_service.save_transcript(
            conversation_id, RECORDINGS_DIR, data=data
        )
        if transcript_path:
            outcome["transcript_path"] = transcript_path

    updated = conversation_service.record_outcome(conversation_id, status, outcome)
    if updated:
        post_call_service.process(updated)
    else:
        # Acknowledge anyway so ElevenLabs does not retry indefinitely.
        logger.info("No local session for conversation %s", conversation_id)

    return {"received": True}, 200
