import os
import secrets
import logging
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

# Get the absolute path to the current directory
BASE_DIR = os.path.abspath(os.path.dirname(__file__))

# --- ElevenLabs Conversational AI ---------------------------------------------
# The agent runs the entire call (STT + LLM + knowledge base + TTS + telephony).
ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY")
ELEVENLABS_AGENT_ID = os.getenv("ELEVENLABS_AGENT_ID", "")

# The Twilio number imported into ElevenLabs (Agents -> Phone Numbers tab).
# If left unset, it is resolved at runtime by matching TWILIO_PHONE_NUMBER
# against GET /v1/convai/phone-numbers and then cached.
ELEVENLABS_AGENT_PHONE_NUMBER_ID = os.getenv("ELEVENLABS_AGENT_PHONE_NUMBER_ID")

# Twilio account credentials (used to hang up live calls via the Twilio REST API).
TWILIO_ACCOUNT_SID = os.getenv("TWILIO_ACCOUNT_SID")
TWILIO_AUTH_TOKEN = os.getenv("TWILIO_AUTH_TOKEN")

# Shared secret for verifying ElevenLabs post-call webhooks (optional but
# strongly recommended in production). Generated when you create the webhook.
ELEVENLABS_WEBHOOK_SECRET = os.getenv("ELEVENLABS_WEBHOOK_SECRET")

# Shared secret the live agent server-tools (e.g. capture_lead) must send in the
# X-Agent-Tool-Secret header so randoms can't POST fake leads to our public
# /api/agent-tools/* endpoints. When set, the endpoints enforce it; when unset
# they allow all (dev convenience). Set a long random value in production.
AGENT_TOOL_SECRET = os.getenv("AGENT_TOOL_SECRET", "")

# --- Twilio -------------------------------------------------------------------
# The number is now driven by ElevenLabs' native integration, so the only value
# we still need at runtime is the phone number itself (to resolve its
# ElevenLabs phone_number_id). The SID/auth token are entered once in the
# ElevenLabs dashboard when importing the number.
TWILIO_PHONE_NUMBER = os.getenv("TWILIO_PHONE_NUMBER")

# Human warm-transfer destination: when an agent hits high intent or the caller
# asks for a person, it transfers the live call here (E.164). Blank = no transfer.
HUMAN_TRANSFER_NUMBER = os.getenv("HUMAN_TRANSFER_NUMBER", "")

# Where qualified-lead notification emails are sent (the sales inbox).
LEAD_NOTIFY_EMAIL = os.getenv("LEAD_NOTIFY_EMAIL", "")

# Appointment/reservation reminders: send a reminder when the booking is within
# REMINDER_LEAD_HOURS but still more than REMINDER_MIN_LEAD_HOURS away (so a
# same-day booking doesn't get an instant reminder right after its confirmation).
REMINDER_LEAD_HOURS = float(os.getenv("REMINDER_LEAD_HOURS", "24"))
REMINDER_MIN_LEAD_HOURS = float(os.getenv("REMINDER_MIN_LEAD_HOURS", "2"))

# Twilio Verify service SID (starts with "VA...") for SMS sign-up verification.
# Create it in the Twilio console: Verify -> Services. Auth reuses the account
# SID + auth token above. When unset, phone verification is unavailable.
TWILIO_VERIFY_SERVICE_SID = os.getenv("TWILIO_VERIFY_SERVICE_SID", "")

# Public base URL for this server (used to build the post-call webhook URL when
# registering it, and for any other callbacks).
SERVER_URL = os.getenv("SERVER_URL", "")

# Business timezone (IANA name) for a workspace that has not saved its own yet.
DEFAULT_TIMEZONE = os.getenv("DEFAULT_TIMEZONE", "UTC")

# --- Google Calendar sync (Reception) -----------------------------------------
# Optional: mirror booked appointments into each org's Google Calendar. Create an
# OAuth 2.0 client (Web application) in Google Cloud Console, enable the Calendar
# API, and add `${SERVER_URL}/api/reception/google/callback` as an authorized
# redirect URI. When CLIENT_ID/SECRET are unset the feature is disabled and the
# "Connect Google Calendar" button stays hidden.
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")
# Where Google redirects after consent. Defaults to SERVER_URL + the callback path.
GOOGLE_REDIRECT_URI = os.getenv(
    "GOOGLE_REDIRECT_URI",
    (SERVER_URL.rstrip("/") + "/api/reception/google/callback") if SERVER_URL else "",
)

# Default language used for metadata / dynamic variables.
DEFAULT_LANGUAGE = os.getenv("DEFAULT_LANGUAGE", "fr")

# --- AI agent builder (Claude) ------------------------------------------------
# Powers the Agent Studio "AI builder": turns a natural-language description (or a
# fine-tuning instruction) into a full agent configuration, which is then applied
# to a real ElevenLabs agent. Uses the Anthropic API. When ANTHROPIC_API_KEY is
# unset the builder is disabled and the UI hides the box. The model can be
# overridden via ANTHROPIC_MODEL.
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL", "claude-opus-4-8")

# --- Database -----------------------------------------------------------------
# Local SQLite by default; swap to Postgres/MySQL by changing DATABASE_URL
# (e.g. postgresql+psycopg2://user:pass@localhost/dbname). Built on SQLAlchemy.
DATABASE_URL = os.getenv(
    "DATABASE_URL", f"sqlite:///{os.path.join(BASE_DIR, 'calls.db')}"
)

# --- Call recordings ----------------------------------------------------------
# After each call, fetch the full conversation audio from ElevenLabs and save it
# locally. Requires audio retention to be enabled on the agent in ElevenLabs.
SAVE_RECORDINGS = os.getenv("SAVE_RECORDINGS", "true").lower() in ("1", "true", "yes")
RECORDINGS_DIR = os.getenv("RECORDINGS_DIR", os.path.join(BASE_DIR, "recordings"))
# Local recordings are a CACHE — the audio/transcript endpoints re-fetch from
# ElevenLabs on demand if a file is missing. Auto-delete local files older than
# this many days to bound disk growth. 0 = keep forever (default; opt in by
# setting e.g. 90). Caveat: if ElevenLabs has also purged the audio (per the
# agent's retention setting), a deleted local copy can't be re-fetched.
RECORDING_RETENTION_DAYS = int(os.getenv("RECORDING_RETENTION_DAYS", "0"))

# --- Auth ---------------------------------------------------------------------
# Signs auth tokens. Set a long random string in production. Without it a random
# key is made at each start, so sessions end when the server restarts.
SECRET_KEY = os.getenv("SECRET_KEY") or secrets.token_hex(32)
# Auth token lifetime in seconds (default 7 days).
TOKEN_TTL_SECONDS = int(os.getenv("TOKEN_TTL_SECONDS", str(7 * 24 * 3600)))
# The designated platform owner. This email (and only this email) becomes the
# superadmin on sign-up — replacing the old "first account is admin" rule, which
# silently handed admin to whoever registered first on a fresh DB. Everyone else
# signs up as a client.
OWNER_EMAIL = os.getenv("OWNER_EMAIL", "owner@example.com")
# Password-reset link lifetime (default 1 hour).
RESET_TOKEN_TTL_SECONDS = int(os.getenv("RESET_TOKEN_TTL_SECONDS", str(3600)))

# Brute-force protection on login: cap FAILED attempts per email and per IP in a
# sliding window (successful logins reset the email counter). Reset-email
# requests are also capped to stop inbox spam. In-process (single worker).
LOGIN_WINDOW_SECONDS = int(os.getenv("LOGIN_WINDOW_SECONDS", str(15 * 60)))
LOGIN_MAX_ATTEMPTS = int(os.getenv("LOGIN_MAX_ATTEMPTS", "8"))        # per email
LOGIN_IP_MAX_ATTEMPTS = int(os.getenv("LOGIN_IP_MAX_ATTEMPTS", "40"))  # per IP (NAT-friendly)
FORGOT_WINDOW_SECONDS = int(os.getenv("FORGOT_WINDOW_SECONDS", str(3600)))
FORGOT_MAX = int(os.getenv("FORGOT_MAX", "5"))

# --- Anti-abuse: signup + SMS (added 2026-12-22 after an SMS-pumping attack) ---
# Verification texts only go to these countries (ISO region codes, checked with
# `phonenumbers`, so Caribbean "+1" numbers like Jamaica do NOT pass as CA/US).
SMS_ALLOWED_REGIONS = {
    r.strip().upper() for r in os.getenv("SMS_ALLOWED_REGIONS", "CA,US,FR").split(",") if r.strip()
}
# Texts/emails to an org's own customers (confirmations, reminders): daily caps.
NOTIFY_MAX_PER_RECIPIENT_PER_DAY = int(os.getenv("NOTIFY_MAX_PER_RECIPIENT_PER_DAY", "5"))
NOTIFY_MAX_PER_ORG_PER_DAY = int(os.getenv("NOTIFY_MAX_PER_ORG_PER_DAY", "100"))
NOTIFY_MAX_GLOBAL_PER_DAY = int(os.getenv("NOTIFY_MAX_GLOBAL_PER_DAY", "300"))
PASSWORD_MIN_LENGTH = 8
# Wrong guesses allowed on the emailed 6-digit code: per code, and per day.
EMAIL_CODE_MAX_TRIES = 5
EMAIL_CODE_MAX_TRIES_PER_DAY = 20
# Countries outbound calls may reach (toll-fraud guard; premium international
# destinations cost dollars per minute). Applies to every non-staff account.
CALL_ALLOWED_REGIONS = {
    r.strip().upper() for r in os.getenv("CALL_ALLOWED_REGIONS", "CA,US,FR").split(",") if r.strip()
}
SMS_MAX_PER_NUMBER_PER_HOUR = int(os.getenv("SMS_MAX_PER_NUMBER_PER_HOUR", "3"))
SMS_MAX_GLOBAL_PER_HOUR = int(os.getenv("SMS_MAX_GLOBAL_PER_HOUR", "20"))
SMS_MAX_GLOBAL_PER_DAY = int(os.getenv("SMS_MAX_GLOBAL_PER_DAY", "60"))
REGISTER_IP_MAX_PER_HOUR = int(os.getenv("REGISTER_IP_MAX_PER_HOUR", "3"))
REGISTER_GLOBAL_MAX_PER_HOUR = int(os.getenv("REGISTER_GLOBAL_MAX_PER_HOUR", "30"))
# Cloudflare Turnstile CAPTCHA on signup — enforced only when the secret is set.
TURNSTILE_SITE_KEY = os.getenv("TURNSTILE_SITE_KEY", "")
TURNSTILE_SECRET_KEY = os.getenv("TURNSTILE_SECRET_KEY", "")

# --- Email verification & anti-abuse ------------------------------------------
# New sign-ups must confirm a 6-digit code emailed to them before they can place
# calls. This stops free-trial farming with disposable inboxes (combined with
# the temp-mail blocklist below). The first registered account (owner/admin) is
# always auto-verified so you can never lock yourself out.
REQUIRE_EMAIL_VERIFICATION = os.getenv(
    "REQUIRE_EMAIL_VERIFICATION", "true"
).lower() in ("1", "true", "yes")
# Also require SMS (phone) verification before trial credits unlock. Uses
# Twilio Verify (TWILIO_VERIFY_SERVICE_SID below).
REQUIRE_PHONE_VERIFICATION = os.getenv(
    "REQUIRE_PHONE_VERIFICATION", "true"
).lower() in ("1", "true", "yes")
VERIFICATION_CODE_TTL_SECONDS = int(os.getenv("VERIFICATION_CODE_TTL_SECONDS", str(15 * 60)))
VERIFICATION_RESEND_COOLDOWN_SECONDS = int(
    os.getenv("VERIFICATION_RESEND_COOLDOWN_SECONDS", "60")
)

# --- Abuse / cost ceilings ----------------------------------------------------
# AI agent-builder is org-admin-gated, but each build is an Opus request: cap how
# often one org can call it so a compromised/abusive admin can't amplify cost.
AI_BUILD_MAX_PER_HOUR = int(os.getenv("AI_BUILD_MAX_PER_HOUR", "20"))
# Hard ceiling on outbound calls per organization per day, on top of plan minute
# limits. Protects your Twilio/carrier identity from a runaway or abusive tenant.
# 0 disables the cap. Platform admins are always exempt.
MAX_CALLS_PER_ORG_PER_DAY = int(os.getenv("MAX_CALLS_PER_ORG_PER_DAY", "500"))

# Reject disposable/temp-mail domains and require the domain to actually accept
# mail (MX record) at sign-up. The MX check fails open on network errors.
BLOCK_DISPOSABLE_EMAILS = os.getenv("BLOCK_DISPOSABLE_EMAILS", "true").lower() in (
    "1", "true", "yes",
)
REQUIRE_EMAIL_MX = os.getenv("REQUIRE_EMAIL_MX", "true").lower() in ("1", "true", "yes")

# Product name used in email subjects/bodies.
APP_NAME = os.getenv("APP_NAME", "Call-IA")

# --- SMTP (sends verification codes) ------------------------------------------
# Gmail example: SMTP_HOST=smtp.gmail.com, SMTP_PORT=587, SMTP_USER=<address>,
# SMTP_PASS=<16-char App Password> (NOT your normal password; create one at
# https://myaccount.google.com/apppasswords with 2FA enabled). Port 465 uses
# implicit SSL; 587 uses STARTTLS. When unset, codes are logged instead of sent.
SMTP_HOST = os.getenv("SMTP_HOST", "")
SMTP_PORT = int(os.getenv("SMTP_PORT", "587"))
SMTP_USER = os.getenv("SMTP_USER", "")
SMTP_PASS = os.getenv("SMTP_PASS", "")
SMTP_USE_TLS = os.getenv("SMTP_USE_TLS", "true").lower() in ("1", "true", "yes")
SMTP_FROM = os.getenv("SMTP_FROM", "") or SMTP_USER

# --- Frontend (single-origin hosting) ------------------------------------------
# When set (or when the default path exists), Flask serves the built React app
# so one server/tunnel covers both the UI and the API. Default: the sibling
# `frontend/dist` (backend and frontend live side-by-side under call-ai/), so
# this keeps working even if the whole project folder is moved.
FRONTEND_DIST = os.getenv(
    "FRONTEND_DIST",
    os.path.join(os.path.dirname(BASE_DIR), "frontend", "dist"),
)

# --- Logging ------------------------------------------------------------------
LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO").upper()


def setup_logging():
    """Configure logging for the application."""
    logging.basicConfig(
        level=getattr(logging, LOG_LEVEL, logging.INFO),
        format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    )

    logger = logging.getLogger(__name__)
    logger.info("Base directory: %s", BASE_DIR)
    logger.info("ElevenLabs API key present: %s", "Yes" if ELEVENLABS_API_KEY else "No")
    logger.info("ElevenLabs agent ID: %s", ELEVENLABS_AGENT_ID)
    logger.info(
        "ElevenLabs phone number ID: %s",
        ELEVENLABS_AGENT_PHONE_NUMBER_ID or "(resolve at runtime)",
    )
    logger.info("Twilio phone number: %s", TWILIO_PHONE_NUMBER or "(not set)")
    logger.info("Database: %s", DATABASE_URL)

    # Validate required configuration.
    if not ELEVENLABS_API_KEY:
        raise ValueError("ELEVENLABS_API_KEY environment variable is not set")
    if not ELEVENLABS_AGENT_ID:
        raise ValueError("ELEVENLABS_AGENT_ID environment variable is not set")
