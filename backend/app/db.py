"""Database layer (SQLAlchemy).

Local SQLite by default; switch engines by changing DATABASE_URL in config.
Holds the ORM models and a short-lived session helper that is safe to use from
both Flask request threads and the background recording poller.
"""

import json
import logging
from contextlib import contextmanager

from sqlalchemy import Column, Float, Integer, String, Text, create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

from config import DATABASE_URL, OWNER_EMAIL

logger = logging.getLogger(__name__)

# check_same_thread=False lets the SQLite connection be shared across the poller
# thread and request threads (sessions are still short-lived / per-operation).
_connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, future=True, connect_args=_connect_args)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, future=True)

Base = declarative_base()


class Call(Base):
    """A single outbound (or inbound) call and its outcome."""

    __tablename__ = "calls"

    session_id = Column(String, primary_key=True)
    user_id = Column(String, index=True)
    org_id = Column(String, index=True)  # tenant (see Organization)
    conversation_id = Column(String, index=True)
    call_sid = Column(String)
    phone_number = Column(String)
    contact_name = Column(String)
    agent_id = Column(String)
    campaign_id = Column(String, index=True)
    status = Column(String, default="initiated")
    direction = Column(String, default="outbound")

    created_at = Column(Float)
    updated_at = Column(Float)
    duration_secs = Column(Float)

    recording_path = Column(Text)
    transcript_path = Column(Text)
    summary = Column(Text)
    call_successful = Column(String)
    outcome_json = Column(Text)

    def to_dict(self) -> dict:
        return {
            "session_id": self.session_id,
            "user_id": self.user_id,
            "org_id": self.org_id,
            "conversation_id": self.conversation_id,
            "call_sid": self.call_sid,
            "phone_number": self.phone_number,
            "contact_name": self.contact_name,
            "agent_id": self.agent_id,
            "campaign_id": self.campaign_id,
            "status": self.status,
            "direction": self.direction,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "duration_secs": self.duration_secs,
            "recording_path": self.recording_path,
            "transcript_path": self.transcript_path,
            "summary": self.summary,
            "call_successful": self.call_successful,
            "outcome": json.loads(self.outcome_json) if self.outcome_json else None,
        }


class Contact(Base):
    """A callable contact (replaces the old Supabase `clients` table)."""

    __tablename__ = "contacts"

    id = Column(String, primary_key=True)
    user_id = Column(String, index=True)
    org_id = Column(String, index=True)  # tenant (see Organization)
    first_name = Column(String)
    last_name = Column(String)
    phone_number = Column(String, index=True)
    age = Column(Integer)
    profession = Column(String)
    status = Column(String, default="Active")
    created_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "org_id": self.org_id,
            "first_name": self.first_name,
            "last_name": self.last_name,
            "phone_number": self.phone_number,
            "age": self.age,
            "profession": self.profession,
            "status": self.status,
            "created_at": self.created_at,
        }


class User(Base):
    """An application user (replaces Supabase auth)."""

    __tablename__ = "users"

    id = Column(String, primary_key=True)
    email = Column(String, unique=True, index=True)
    password_hash = Column(String)
    name = Column(String)
    role = Column(String, default="client")  # platform tier: client | admin | superadmin
    # Tenant membership. org_role is reserved for Phase 3 (org_owner|org_admin|
    # org_member); unused for now so behavior is unchanged.
    org_id = Column(String, index=True)
    org_role = Column(String)
    plan = Column(String)
    avatar = Column(Text)
    created_at = Column(Float)
    last_sign_in_at = Column(Float)
    trial_start_date = Column(Float)
    trial_end_date = Column(Float)

    # Email + phone verification (anti free-trial-farming). *_verified are 0/1.
    email_verified = Column(Integer, default=0)
    verification_code_hash = Column(String)
    verification_code_expires = Column(Float)
    verification_sent_at = Column(Float)
    phone_number = Column(String)  # the user's own number, for SMS verification
    phone_verified = Column(Integer, default=0)

    # Bumped to revoke all of a user's existing auth tokens (password change /
    # reset / sign-out-everywhere). Tokens embed the version they were minted at.
    token_version = Column(Integer, default=0)

    def to_dict(self) -> dict:
        """Public representation (never includes the password hash or codes)."""
        return {
            "id": self.id,
            "email": self.email,
            "name": self.name,
            "role": self.role,
            "org_id": self.org_id,
            "org_role": self.org_role,
            "plan": self.plan,
            "avatar": self.avatar,
            "created_at": self.created_at,
            "last_sign_in_at": self.last_sign_in_at,
            "trial_start_date": self.trial_start_date,
            "trial_end_date": self.trial_end_date,
            "email_verified": bool(self.email_verified),
            "phone_number": self.phone_number,
            "phone_verified": bool(self.phone_verified),
        }


class Organization(Base):
    """A tenant: the unit of isolation for self-serve multi-tenancy.

    Phase 1 adds the table and an `org_id` on every tenant row (backfilled one
    org per existing user), but nothing reads it yet — scoping still goes through
    `user_id`. Phase 2 flips reads to `org_id`; later phases move plan/billing
    and members here. `plan` / trial dates are mirrored from the owner user so
    metering can shift to the org without a second migration.
    """

    __tablename__ = "organizations"

    id = Column(String, primary_key=True)
    name = Column(String)
    owner_user_id = Column(String, index=True)
    plan = Column(String)
    trial_start_date = Column(Float)
    trial_end_date = Column(Float)
    status = Column(String, default="active")  # active | suspended
    # Inbound add-on gate: unlocks the Inbound section (Reception/Restaurant/
    # inbound calls). Defaults ON so existing orgs keep access; billing flips it.
    inbound_enabled = Column(Integer, default=1)
    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "owner_user_id": self.owner_user_id,
            "plan": self.plan,
            "trial_start_date": self.trial_start_date,
            "trial_end_date": self.trial_end_date,
            "status": self.status,
            "inbound_enabled": bool(self.inbound_enabled),
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class OrgInvite(Base):
    """A pending invitation for someone to join an organization (Phase 3).

    Membership is single-org: accepting an invite creates a new, auto-verified
    user joined to the inviting org (no personal org, no trial).
    """

    __tablename__ = "org_invites"

    id = Column(String, primary_key=True)
    org_id = Column(String, index=True)
    email = Column(String, index=True)
    org_role = Column(String, default="org_member")
    token = Column(String, unique=True, index=True)
    invited_by = Column(String)  # user id of the inviter
    status = Column(String, default="pending", index=True)  # pending|accepted|revoked
    created_at = Column(Float)
    expires_at = Column(Float)
    accepted_at = Column(Float)
    accepted_user_id = Column(String)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "org_id": self.org_id,
            "email": self.email,
            "org_role": self.org_role,
            "status": self.status,
            "invited_by": self.invited_by,
            "created_at": self.created_at,
            "expires_at": self.expires_at,
            "accepted_at": self.accepted_at,
        }


class AgentOrg(Base):
    """Maps an ElevenLabs agent to the org that owns it (Phase 4).

    ElevenLabs agents live in one shared account; this records which org created
    each one so the Agent Studio can be scoped per tenant. An ElevenLabs agent
    with no row here is a 'shared/platform' agent (the pre-existing ones) —
    usable by every org for calls, but managed only by platform staff.
    """

    __tablename__ = "agent_orgs"

    eleven_labs_id = Column(String, primary_key=True)
    org_id = Column(String, index=True)
    created_by = Column(String)
    # How the agent is used: "outbound" (default), "inbound", or "both". Drives
    # the Agent Studio filter so inbound and outbound agents don't get mixed up.
    mode = Column(String)
    created_at = Column(Float)


class VoiceOrg(Base):
    """Maps a cloned ElevenLabs voice to the org that created it.

    Voices live in the one shared ElevenLabs account, so a row here marks a voice
    as PRIVATE to an org (only that org sees/uses it in the Studio). Library
    voices (premade/professional) have no row and stay shared with everyone.
    """

    __tablename__ = "voice_orgs"

    voice_id = Column(String, primary_key=True)
    org_id = Column(String, index=True)
    created_by = Column(String)
    name = Column(String)
    created_at = Column(Float)


class Agent(Base):
    """A configured calling agent (replaces the old Supabase `agents` table)."""

    __tablename__ = "agents"

    id = Column(String, primary_key=True)
    org_id = Column(String, index=True)  # NULL = global/shared (current behavior)
    name = Column(String)
    purpose = Column(Text)
    llm_model = Column(String)
    voice_id_en = Column(String)
    voice_id_fr = Column(String)
    eleven_labs_id = Column(String)
    phone_number = Column(String)
    status = Column(String, default="inactive")
    created_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "org_id": self.org_id,
            "name": self.name,
            "purpose": self.purpose,
            "llm_model": self.llm_model,
            "voice_id_en": self.voice_id_en,
            "voice_id_fr": self.voice_id_fr,
            "eleven_labs_id": self.eleven_labs_id,
            "phone_number": self.phone_number,
            "status": self.status,
            "created_at": self.created_at,
        }


class Campaign(Base):
    """A bulk-calling campaign: a queue of contacts dialed by one agent."""

    __tablename__ = "campaigns"

    id = Column(String, primary_key=True)
    user_id = Column(String, index=True)
    org_id = Column(String, index=True)  # tenant (see Organization)
    name = Column(String)
    agent_id = Column(String)
    # draft -> running <-> paused -> completed | canceled
    status = Column(String, default="draft")

    max_concurrent = Column(Integer, default=1)
    max_attempts = Column(Integer, default=2)
    retry_delay_secs = Column(Integer, default=600)
    scheduled_at = Column(Float)  # optional auto-start time (epoch secs)

    created_at = Column(Float)
    updated_at = Column(Float)
    started_at = Column(Float)
    completed_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "org_id": self.org_id,
            "name": self.name,
            "agent_id": self.agent_id,
            "status": self.status,
            "max_concurrent": self.max_concurrent,
            "max_attempts": self.max_attempts,
            "retry_delay_secs": self.retry_delay_secs,
            "scheduled_at": self.scheduled_at,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            "started_at": self.started_at,
            "completed_at": self.completed_at,
        }


class CampaignContact(Base):
    """One queued call inside a campaign (snapshot of the contact at creation)."""

    __tablename__ = "campaign_contacts"

    id = Column(String, primary_key=True)
    campaign_id = Column(String, index=True)
    org_id = Column(String, index=True)  # tenant (see Organization)
    contact_id = Column(String)
    phone_number = Column(String)
    contact_name = Column(String)

    # pending -> calling -> completed | failed | canceled (pending again on retry)
    status = Column(String, default="pending", index=True)
    attempts = Column(Integer, default=0)
    next_attempt_at = Column(Float)
    session_id = Column(String, index=True)
    last_error = Column(Text)

    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "campaign_id": self.campaign_id,
            "org_id": self.org_id,
            "contact_id": self.contact_id,
            "phone_number": self.phone_number,
            "contact_name": self.contact_name,
            "status": self.status,
            "attempts": self.attempts,
            "next_attempt_at": self.next_attempt_at,
            "session_id": self.session_id,
            "last_error": self.last_error,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class ScheduledCall(Base):
    """A single call to be placed at a future time by the dispatcher."""

    __tablename__ = "scheduled_calls"

    id = Column(String, primary_key=True)
    user_id = Column(String, index=True)
    org_id = Column(String, index=True)  # tenant (see Organization)
    contact_id = Column(String)
    phone_number = Column(String)
    contact_name = Column(String)
    agent_id = Column(String)
    scheduled_at = Column(Float, index=True)

    # pending -> dispatched | canceled | failed
    status = Column(String, default="pending", index=True)
    session_id = Column(String)
    last_error = Column(Text)

    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "user_id": self.user_id,
            "org_id": self.org_id,
            "contact_id": self.contact_id,
            "phone_number": self.phone_number,
            "contact_name": self.contact_name,
            "agent_id": self.agent_id,
            "scheduled_at": self.scheduled_at,
            "status": self.status,
            "session_id": self.session_id,
            "last_error": self.last_error,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class SalesRequest(Base):
    """A contact-sales submission from the public pricing/contact page."""

    __tablename__ = "sales_requests"

    id = Column(String, primary_key=True)
    name = Column(String)
    email = Column(String, index=True)
    company = Column(String)
    phone = Column(String)
    message = Column(Text)
    plan = Column(String)  # the plan the visitor was looking at (e.g. Enterprise)

    # new -> contacted -> closed
    status = Column(String, default="new", index=True)
    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "email": self.email,
            "company": self.company,
            "phone": self.phone,
            "message": self.message,
            "plan": self.plan,
            "status": self.status,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class Lead(Base):
    """An actionable lead captured from a call's post-call analysis.

    One row per call that connected. Holds the structured "need" extracted by
    ElevenLabs data-collection plus a workflow status for a human to act on.
    """

    __tablename__ = "leads"

    id = Column(String, primary_key=True)
    session_id = Column(String, index=True)  # the call this lead came from
    conversation_id = Column(String)
    user_id = Column(String, index=True)  # owner of the calling account
    org_id = Column(String, index=True)  # tenant (see Organization)
    agent_id = Column(String)

    contact_name = Column(String)
    phone_number = Column(String, index=True)

    # Structured need (from ElevenLabs data-collection).
    service_interest = Column(String)  # e.g. "internet, mobile, protection"
    intent = Column(String)  # interested | callback | not_interested | do_not_call
    qualified = Column(Integer, default=0)  # 0/1
    budget = Column(String)
    callback_time = Column(String)
    client_email = Column(String)
    region = Column(String)
    notes = Column(Text)
    summary = Column(Text)  # call summary, copied for convenience

    # Workflow.
    status = Column(String, default="new", index=True)  # new|contacted|won|lost
    assigned_to = Column(String)  # user id of the human handling it
    transferred = Column(Integer, default=0)  # 1 if the live call was transferred

    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "session_id": self.session_id,
            "conversation_id": self.conversation_id,
            "user_id": self.user_id,
            "org_id": self.org_id,
            "agent_id": self.agent_id,
            "contact_name": self.contact_name,
            "phone_number": self.phone_number,
            "service_interest": self.service_interest,
            "intent": self.intent,
            "qualified": bool(self.qualified),
            "budget": self.budget,
            "callback_time": self.callback_time,
            "client_email": self.client_email,
            "region": self.region,
            "notes": self.notes,
            "summary": self.summary,
            "status": self.status,
            "assigned_to": self.assigned_to,
            "transferred": bool(self.transferred),
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class Service(Base):
    """A bookable service offered by an organization (Reception / inbound).

    e.g. "Consultation 30 min", "Coupe de cheveux". Drives the slots the AI
    receptionist offers and the per-service confirmation message.
    """

    __tablename__ = "services"

    id = Column(String, primary_key=True)
    org_id = Column(String, index=True)  # tenant
    name = Column(String)
    description = Column(Text)
    duration_mins = Column(Integer, default=30)
    price = Column(String)  # free-form ("60$", "Gratuit"); display only
    mode = Column(String, default="phone")  # phone | in_person | video
    location = Column(String)  # address / link, for in_person / video
    # Confirmation sent on booking: channel + message template. The template may
    # use {name} {service} {date} {time} {location} placeholders.
    confirm_channel = Column(String, default="email")  # email | sms | both | none
    confirm_template = Column(Text)
    active = Column(Integer, default=1)
    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "org_id": self.org_id,
            "name": self.name,
            "description": self.description,
            "duration_mins": self.duration_mins,
            "price": self.price,
            "mode": self.mode,
            "location": self.location,
            "confirm_channel": self.confirm_channel,
            "confirm_template": self.confirm_template,
            "active": bool(self.active),
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class Appointment(Base):
    """A booked appointment (from an inbound call or created manually)."""

    __tablename__ = "appointments"

    id = Column(String, primary_key=True)
    org_id = Column(String, index=True)  # tenant
    service_id = Column(String, index=True)
    contact_name = Column(String)
    contact_phone = Column(String)
    contact_email = Column(String)
    start_ts = Column(Float, index=True)  # unix seconds (UTC)
    end_ts = Column(Float)
    status = Column(String, default="booked")  # booked|confirmed|completed|cancelled|no_show
    source = Column(String, default="inbound")  # inbound | manual | web
    conversation_id = Column(String)  # the call that booked it, if any
    notes = Column(Text)
    google_event_id = Column(String)  # set when mirrored to Google Calendar
    reminder_sent_at = Column(Float)  # when the ~24h reminder went out (null = not yet)
    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "org_id": self.org_id,
            "service_id": self.service_id,
            "contact_name": self.contact_name,
            "contact_phone": self.contact_phone,
            "contact_email": self.contact_email,
            "start_ts": self.start_ts,
            "end_ts": self.end_ts,
            "status": self.status,
            "source": self.source,
            "conversation_id": self.conversation_id,
            "notes": self.notes,
            "google_event_id": self.google_event_id,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class ReceptionSettings(Base):
    """Per-org inbound/reception config: business hours, timezone, slot size.

    Business hours are a JSON map of weekday (0=Mon … 6=Sun) -> list of
    {"start": "09:00", "end": "17:00"} windows, in the org's timezone.
    """

    __tablename__ = "reception_settings"

    org_id = Column(String, primary_key=True)
    timezone = Column(String)  # IANA name; empty = config.DEFAULT_TIMEZONE
    hours_json = Column(Text)  # {"0": [{"start":"09:00","end":"17:00"}], ...}
    slot_minutes = Column(Integer, default=30)  # granularity of offered slots
    inbound_agent_id = Column(String)  # the receptionist agent
    reminders_enabled = Column(Integer, default=0)
    # Google Calendar sync (optional): OAuth refresh token + target calendar.
    google_refresh_token = Column(Text)
    google_calendar_id = Column(String)  # default "primary" when connected
    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "org_id": self.org_id,
            "timezone": self.timezone,
            "hours_json": self.hours_json,
            "slot_minutes": self.slot_minutes,
            "inbound_agent_id": self.inbound_agent_id,
            "reminders_enabled": bool(self.reminders_enabled),
            # Expose only whether Google is connected, never the token itself.
            "google_connected": bool(self.google_refresh_token),
            "google_calendar_id": self.google_calendar_id,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class RestaurantSettings(Base):
    """Per-org restaurant config: capacity, hours, ordering + integration webhook.

    Reservations are capacity-based (total `capacity` covers per turn), distinct
    from Reception's single-resource appointments. `webhook_url`/`adapter` push
    new reservations & orders to an external system (OpenTable/Toast/POS/Zapier).
    """

    __tablename__ = "restaurant_settings"

    org_id = Column(String, primary_key=True)
    name = Column(String)  # restaurant display name
    timezone = Column(String)  # IANA name; empty = config.DEFAULT_TIMEZONE
    hours_json = Column(Text)  # weekday -> [{"start","end"}] windows
    slot_minutes = Column(Integer, default=30)  # reservation slot granularity
    turn_minutes = Column(Integer, default=90)  # how long a table is held
    capacity = Column(Integer, default=40)  # total covers (seats) at once
    ordering_enabled = Column(Integer, default=1)
    reservations_enabled = Column(Integer, default=1)
    reminders_enabled = Column(Integer, default=0)  # ~24h reservation reminders (opt-in)
    inbound_agent_id = Column(String)
    # Integration: push events to an external system. adapter = "webhook" (generic)
    # or a named provider adapter; webhook_url/secret are the generic transport.
    adapter = Column(String, default="webhook")
    webhook_url = Column(String)
    webhook_secret = Column(String)
    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "org_id": self.org_id,
            "name": self.name,
            "timezone": self.timezone,
            "hours_json": self.hours_json,
            "slot_minutes": self.slot_minutes,
            "turn_minutes": self.turn_minutes,
            "capacity": self.capacity,
            "ordering_enabled": bool(self.ordering_enabled),
            "reservations_enabled": bool(self.reservations_enabled),
            "reminders_enabled": bool(self.reminders_enabled),
            "inbound_agent_id": self.inbound_agent_id,
            "adapter": self.adapter,
            "webhook_url": self.webhook_url,
            # Never expose the secret; just whether one is set.
            "webhook_secret_set": bool(self.webhook_secret),
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class MenuItem(Base):
    """A menu item the AI can take orders for."""

    __tablename__ = "menu_items"

    id = Column(String, primary_key=True)
    org_id = Column(String, index=True)
    category = Column(String)
    name = Column(String)
    description = Column(Text)
    price = Column(Float, default=0.0)
    modifiers_json = Column(Text)  # [{"name": "Extra cheese", "price": 1.5}]
    active = Column(Integer, default=1)
    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        import json as _json
        return {
            "id": self.id,
            "org_id": self.org_id,
            "category": self.category,
            "name": self.name,
            "description": self.description,
            "price": self.price,
            "modifiers": _json.loads(self.modifiers_json) if self.modifiers_json else [],
            "active": bool(self.active),
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class Reservation(Base):
    """A table reservation (capacity-based booking)."""

    __tablename__ = "reservations"

    id = Column(String, primary_key=True)
    org_id = Column(String, index=True)
    party_size = Column(Integer, default=2)
    start_ts = Column(Float, index=True)
    end_ts = Column(Float)
    status = Column(String, default="booked")  # booked|confirmed|seated|completed|cancelled|no_show
    seating_pref = Column(String)  # e.g. "terrasse", "intérieur"
    special_requests = Column(Text)
    contact_name = Column(String)
    contact_phone = Column(String)
    contact_email = Column(String)
    source = Column(String, default="inbound")
    conversation_id = Column(String)
    external_id = Column(String)  # id in the external system (adapter sync)
    reminder_sent_at = Column(Float)  # when the ~24h reminder went out (null = not yet)
    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "org_id": self.org_id,
            "party_size": self.party_size,
            "start_ts": self.start_ts,
            "end_ts": self.end_ts,
            "status": self.status,
            "seating_pref": self.seating_pref,
            "special_requests": self.special_requests,
            "contact_name": self.contact_name,
            "contact_phone": self.contact_phone,
            "contact_email": self.contact_email,
            "source": self.source,
            "conversation_id": self.conversation_id,
            "external_id": self.external_id,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class Order(Base):
    """A takeout / delivery food order taken by the AI."""

    __tablename__ = "orders"

    id = Column(String, primary_key=True)
    org_id = Column(String, index=True)
    items_json = Column(Text)  # [{"name","qty","price","modifiers":[],"notes"}]
    fulfillment = Column(String, default="pickup")  # pickup | delivery
    requested_time_ts = Column(Float)  # when the customer wants it
    address = Column(Text)  # for delivery
    total = Column(Float, default=0.0)
    status = Column(String, default="new")  # new|preparing|ready|completed|cancelled
    contact_name = Column(String)
    contact_phone = Column(String)
    contact_email = Column(String)
    notes = Column(Text)
    source = Column(String, default="inbound")
    conversation_id = Column(String)
    external_id = Column(String)
    created_at = Column(Float)
    updated_at = Column(Float)

    def to_dict(self) -> dict:
        import json as _json
        return {
            "id": self.id,
            "org_id": self.org_id,
            "items": _json.loads(self.items_json) if self.items_json else [],
            "fulfillment": self.fulfillment,
            "requested_time_ts": self.requested_time_ts,
            "address": self.address,
            "total": self.total,
            "status": self.status,
            "contact_name": self.contact_name,
            "contact_phone": self.contact_phone,
            "contact_email": self.contact_email,
            "notes": self.notes,
            "source": self.source,
            "conversation_id": self.conversation_id,
            "external_id": self.external_id,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }


class NotificationDismissal(Base):
    """A notification a user has dismissed from their bell.

    Notifications are derived live from data, so 'dismissed' state can't live on
    the source rows — it's recorded per (user, notification id) here and filtered
    out of the feed. Event ids (call-…, sales-…, lead-…) are stable; live status
    warnings (usage-…, trial-…) re-derive with changing ids, so dismissing them
    is naturally transient (correct — you can't permanently hide an active alert).
    """

    __tablename__ = "notification_dismissals"

    user_id = Column(String, primary_key=True)
    notif_id = Column(String, primary_key=True)
    dismissed_at = Column(Float)


def _ensure_column(conn, table: str, column: str, ddl: str) -> None:
    """Add a column to an existing SQLite table if it's missing (dev migration)."""
    existing = [row[1] for row in conn.exec_driver_sql(f"PRAGMA table_info({table})")]
    if column not in existing:
        conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {ddl}")
        logger.info("Migrated %s: added column %s", table, column)


def _ensure_index(conn, table: str, column: str) -> None:
    """Create an index on table(column) if missing (SQLite)."""
    conn.exec_driver_sql(
        f"CREATE INDEX IF NOT EXISTS ix_{table}_{column} ON {table} ({column})"
    )


# Tables that carry an org_id (the tenant key). SalesRequest is public, not
# tenant data, so it's intentionally excluded.
_TENANT_TABLES = (
    "calls",
    "contacts",
    "agents",
    "campaigns",
    "campaign_contacts",
    "scheduled_calls",
    "leads",
    "services",
    "appointments",
    "menu_items",
    "reservations",
    "orders",
)


def init_db() -> None:
    """Create tables if they do not exist, then run lightweight migrations."""
    Base.metadata.create_all(engine)
    if DATABASE_URL.startswith("sqlite"):
        with engine.begin() as conn:
            _ensure_column(conn, "calls", "user_id", "user_id VARCHAR")
            _ensure_column(conn, "calls", "campaign_id", "campaign_id VARCHAR")
            _ensure_column(conn, "contacts", "user_id", "user_id VARCHAR")
            _ensure_column(conn, "users", "email_verified", "email_verified INTEGER")
            _ensure_column(
                conn, "users", "verification_code_hash", "verification_code_hash VARCHAR"
            )
            _ensure_column(
                conn, "users", "verification_code_expires", "verification_code_expires FLOAT"
            )
            _ensure_column(
                conn, "users", "verification_sent_at", "verification_sent_at FLOAT"
            )
            _ensure_column(conn, "users", "phone_number", "phone_number VARCHAR")
            _ensure_column(conn, "users", "phone_verified", "phone_verified INTEGER")
            _ensure_column(conn, "users", "token_version", "token_version INTEGER")
            conn.exec_driver_sql(
                "UPDATE users SET token_version = 0 WHERE token_version IS NULL"
            )
            # Multi-tenancy (Phase 1): nullable org_id on every tenant table +
            # org_id/org_role on users. Backfilled below; nothing reads it yet.
            _ensure_column(conn, "users", "org_id", "org_id VARCHAR")
            _ensure_column(conn, "users", "org_role", "org_role VARCHAR")
            _ensure_index(conn, "users", "org_id")
            for _t in _TENANT_TABLES:
                _ensure_column(conn, _t, "org_id", "org_id VARCHAR")
                _ensure_index(conn, _t, "org_id")
            # Org lifecycle status for the admin suspend switch (anti-abuse).
            _ensure_column(conn, "organizations", "status", "status VARCHAR")
            conn.exec_driver_sql(
                "UPDATE organizations SET status = 'active' WHERE status IS NULL"
            )
            # Inbound add-on gate (default ON so existing orgs keep access).
            _ensure_column(conn, "organizations", "inbound_enabled", "inbound_enabled INTEGER")
            conn.exec_driver_sql(
                "UPDATE organizations SET inbound_enabled = 1 WHERE inbound_enabled IS NULL"
            )
            # Agent mode tag (inbound/outbound) for the Studio filter.
            _ensure_column(conn, "agent_orgs", "mode", "mode VARCHAR")
            # Reminders (~24h before): per-row sent timestamp + restaurant opt-in.
            _ensure_column(conn, "appointments", "reminder_sent_at", "reminder_sent_at FLOAT")
            _ensure_column(conn, "reservations", "reminder_sent_at", "reminder_sent_at FLOAT")
            _ensure_column(conn, "restaurant_settings", "reminders_enabled", "reminders_enabled INTEGER")
            # Reception: Google Calendar sync tokens (Phase C).
            _ensure_column(
                conn, "reception_settings", "google_refresh_token",
                "google_refresh_token TEXT",
            )
            _ensure_column(
                conn, "reception_settings", "google_calendar_id",
                "google_calendar_id VARCHAR",
            )
            # Grandfather every account that predates these columns (NULL) as
            # verified so existing users are never locked out. New sign-ups get
            # an explicit 0/1 from the auth service, so this only ever touches
            # the one-time pre-feature rows.
            conn.exec_driver_sql(
                "UPDATE users SET email_verified = 1 WHERE email_verified IS NULL"
            )
            conn.exec_driver_sql(
                "UPDATE users SET phone_verified = 1 WHERE phone_verified IS NULL"
            )
    _normalize_plans()
    _backfill_orgs()
    logger.info("Database initialized (%s)", DATABASE_URL)


def _backfill_orgs() -> None:
    """Give every user a personal organization and stamp tenant rows with it.

    Phase 1 backfill: one org per existing user, so org-scoping initially mirrors
    today's per-user scoping (each org has exactly one member). Idempotent — only
    touches rows whose org_id is still NULL, so it's a cheap no-op after the
    first run. Agents stay global (org_id NULL = shared) until Phase 4.
    """
    import time
    import uuid

    with db_session() as db:
        orphan_users = (
            db.query(User).filter((User.org_id.is_(None)) | (User.org_id == "")).all()
        )
        if orphan_users:
            now = time.time()
            for u in orphan_users:
                org = Organization(
                    id=str(uuid.uuid4()),
                    name=(u.name or u.email or "Workspace"),
                    owner_user_id=u.id,
                    plan=u.plan or "Free Trial",
                    trial_start_date=u.trial_start_date,
                    trial_end_date=u.trial_end_date,
                    status="active",
                    created_at=now,
                    updated_at=now,
                )
                db.add(org)
                u.org_id = org.id
                u.org_role = "org_owner"
            logger.info("Backfilled %d organization(s)", len(orphan_users))

    # Propagate org_id onto tenant rows from their owning user (or campaign).
    with engine.begin() as conn:
        for table in ("calls", "contacts", "campaigns", "scheduled_calls", "leads"):
            conn.exec_driver_sql(
                f"UPDATE {table} SET org_id = ("
                f"  SELECT users.org_id FROM users WHERE users.id = {table}.user_id"
                f") WHERE (org_id IS NULL OR org_id = '') AND user_id IS NOT NULL"
            )
        # campaign_contacts has no user_id — inherit from its parent campaign.
        conn.exec_driver_sql(
            "UPDATE campaign_contacts SET org_id = ("
            "  SELECT campaigns.org_id FROM campaigns"
            "  WHERE campaigns.id = campaign_contacts.campaign_id"
            ") WHERE org_id IS NULL OR org_id = ''"
        )


def _normalize_plans() -> None:
    """Canonicalize users.plan so metering matches the plan catalog.

    Older registrations saved the localized plan label (e.g. "Essai Gratuit")
    or nothing at all.
    """
    fixes = {
        "Essai Gratuit": "Free Trial",
        "Débutant": "Starter",
        "Professionnel": "Professional",
        "Entreprise": "Enterprise",
    }
    with engine.begin() as conn:
        for old, new in fixes.items():
            conn.exec_driver_sql(
                "UPDATE users SET plan = ? WHERE plan = ?", (new, old)
            )
        conn.exec_driver_sql(
            "UPDATE users SET plan = 'Free Trial' WHERE plan IS NULL OR plan = ''"
        )
        # Ensure exactly one owner-tier account exists: the designated owner
        # (config OWNER_EMAIL) becomes superadmin (only superadmins manage admins).
        has_super = conn.exec_driver_sql(
            "SELECT COUNT(*) FROM users WHERE role = 'superadmin'"
        ).scalar()
        if not has_super and OWNER_EMAIL:
            conn.exec_driver_sql(
                "UPDATE users SET role = 'superadmin' WHERE email = ?", (OWNER_EMAIL,)
            )


@contextmanager
def db_session():
    """Provide a transactional scope around a series of operations."""
    session = SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
