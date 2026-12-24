"""Plans and minute metering.

Source of truth for what each plan includes (mirrors the public pricing page)
and for how many AI-call minutes a user has consumed this calendar month.
Usage is the sum of `calls.duration_secs` for the user's outbound calls in the
current month — in-flight calls count once the poller/webhook records their
duration.

Enforcement model:
- Free Trial: hard-blocked when the 5 included minutes are used or the
  14-day trial has expired.
- Starter / Professional: never blocked; minutes beyond the bundle are
  tracked as overage (billed at the plan's overage rate).
- Enterprise: custom volume, treated as unmetered here.
- Admins are exempt (the account owner runs the platform).
"""

import logging
import time
from datetime import datetime

from sqlalchemy import func

from app.db import Call, Organization, db_session
from config import MAX_CALLS_PER_ORG_PER_DAY

logger = logging.getLogger(__name__)

# Per-plan feature gating (on top of the minute caps above).
#   calls:        "own_number" = may only dial the user's own verified number
#                 (Free trial test calls); "any" = dial anyone.
#   campaigns:    bulk/scheduled campaign creation.
#   agent_studio: create/edit/duplicate/delete agents + knowledge base.
#   ai_builder:   the natural-language "describe an agent" builder (Pro+).
#   team_seats:   max members + pending invites in the org (None = unlimited).
# Keep in sync with the public pricing page.
# Plan catalog — keep in sync with the public pricing page.
PLAN_CATALOG: dict[str, dict] = {
    "Free Trial": {
        "included_minutes": 5,
        "overage_per_min": None,  # no overage: hard block at the cap
        "hard_cap": True,
        "features": {
            "calls": "own_number",
            "campaigns": False,
            "agent_studio": False,
            "ai_builder": False,
            "team_seats": 1,
        },
    },
    "Starter": {
        "included_minutes": 1500,
        "overage_per_min": 0.40,
        "hard_cap": False,
        "features": {
            "calls": "any",
            "campaigns": True,
            "agent_studio": True,
            "ai_builder": False,
            "team_seats": 3,
        },
    },
    "Professional": {
        "included_minutes": 3500,
        "overage_per_min": 0.35,
        "hard_cap": False,
        "features": {
            "calls": "any",
            "campaigns": True,
            "agent_studio": True,
            "ai_builder": True,
            "team_seats": 10,
        },
    },
    "Enterprise": {
        "included_minutes": None,  # custom volume / unmetered
        "overage_per_min": None,
        "hard_cap": False,
        "features": {
            "calls": "any",
            "campaigns": True,
            "agent_studio": True,
            "ai_builder": True,
            "team_seats": None,
        },
    },
}

# Platform staff (admin/superadmin) bypass every gate.
_FULL_FEATURES = {
    "calls": "any",
    "campaigns": True,
    "agent_studio": True,
    "ai_builder": True,
    "team_seats": None,
}

# The register form historically saved localized plan names.
_PLAN_ALIASES = {
    "essai gratuit": "Free Trial",
    "free trial": "Free Trial",
    "débutant": "Starter",
    "debutant": "Starter",
    "starter": "Starter",
    "professionnel": "Professional",
    "professional": "Professional",
    "entreprise": "Enterprise",
    "enterprise": "Enterprise",
}


def normalize_plan(plan: str | None) -> str:
    """Map any stored/submitted plan label onto a catalog key."""
    if plan:
        canonical = _PLAN_ALIASES.get(plan.strip().lower())
        if canonical:
            return canonical
    return "Free Trial"


def _org_billing(user: dict) -> tuple[str | None, str, float | None]:
    """(org_id, plan_name, trial_end_date) for billing.

    The **organization** is the billable tenant (Phase 5), so plan and trial come
    from the org, not the individual user. Falls back to the user's own plan/trial
    only if they somehow have no org (legacy rows).
    """
    org_id = user.get("org_id")
    if org_id:
        with db_session() as db:
            org = db.get(Organization, org_id)
            if org:
                return org_id, normalize_plan(org.plan), org.trial_end_date
    return org_id, normalize_plan(user.get("plan")), user.get("trial_end_date")


def _month_period(now: float | None = None) -> tuple[float, float]:
    """Start/end (epoch secs) of the current calendar month, local time."""
    dt = datetime.fromtimestamp(now or time.time())
    start = dt.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    if start.month == 12:
        end = start.replace(year=start.year + 1, month=1)
    else:
        end = start.replace(month=start.month + 1)
    return start.timestamp(), end.timestamp()


def _day_start(now: float | None = None) -> float:
    """Epoch secs of local midnight today (start of the current calendar day)."""
    dt = datetime.fromtimestamp(now or time.time())
    return dt.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()


def org_status(org_id: str | None) -> str:
    """The org's lifecycle status ('active' | 'suspended'); 'active' if unknown."""
    if not org_id:
        return "active"
    with db_session() as db:
        org = db.get(Organization, org_id)
        return (org.status or "active") if org else "active"


def inbound_enabled_for_org(org_id: str | None) -> bool:
    """Whether the org has the inbound add-on (Reception/Restaurant/inbound calls).
    Defaults True when unknown so nothing breaks; billing flips it off later."""
    if not org_id:
        return True
    with db_session() as db:
        org = db.get(Organization, org_id)
        if not org:
            return True
        return bool(org.inbound_enabled if org.inbound_enabled is not None else 1)


def _org_plan(org_id: str | None) -> str | None:
    """The org's stored plan label (None if unknown)."""
    if not org_id:
        return None
    with db_session() as db:
        org = db.get(Organization, org_id)
        return org.plan if org else None


def _digits(number: str | None) -> str:
    """Digits-only form of a phone number, for tolerant equality checks."""
    return "".join(c for c in (number or "") if c.isdigit())


def _same_number(a: str | None, b: str | None) -> bool:
    """True if two phone numbers are the same, tolerant of formatting and a
    missing/added country code (e.g. '514-555-0100' == '+15145550100')."""
    if not a or not b:
        return False
    # Normalize both to E.164 when possible so '+1...' and a bare local number
    # compare equal. Falls back to the raw strings if formatting fails.
    try:
        from app.services import phone_service

        a = phone_service.format_phone_number(a) or a
        b = phone_service.format_phone_number(b) or b
    except Exception:
        pass
    da, db = _digits(a), _digits(b)
    if not da or not db:
        return False
    if da == db:
        return True
    # Tolerate a country-code gap by comparing the national (last 10) digits.
    return len(da) >= 10 and len(db) >= 10 and da[-10:] == db[-10:]


class PlanService:
    # -- Feature gating --------------------------------------------------------

    def plan_features(self, user: dict | None) -> dict:
        """The capability flags for this user's billable (org) plan.

        Platform staff get everything. Mirrors PLAN_CATALOG[...]["features"].
        """
        if user and user.get("role") in ("admin", "superadmin"):
            return dict(_FULL_FEATURES)
        _, plan_name, _ = _org_billing(user or {})
        return dict(PLAN_CATALOG[plan_name]["features"])

    def has_feature(self, user: dict | None, name: str) -> bool:
        return bool(self.plan_features(user).get(name))

    def team_seat_limit(self, user: dict | None) -> int | None:
        return self.plan_features(user).get("team_seats")

    def team_seat_limit_for_org(self, org_id: str | None) -> int | None:
        return PLAN_CATALOG[normalize_plan(_org_plan(org_id))]["features"]["team_seats"]

    def check_call_target(
        self, user: dict | None, target_number: str
    ) -> tuple[bool, str | None]:
        """May this user call THIS number? Free trial = own verified number only."""
        if not user or user.get("role") in ("admin", "superadmin"):
            return True, None
        if self.plan_features(user).get("calls") != "own_number":
            return True, None
        if _same_number(user.get("phone_number"), target_number):
            return True, None
        return False, (
            "On the Free Trial you can only call your own verified number — "
            "upgrade to a paid plan to call anyone."
        )

    def get_usage(self, user_id: str | None, account_wide: bool = False) -> dict:
        """Minutes consumed this month, against the user's plan allowance."""
        period_start, period_end = _month_period()
        with db_session() as db:
            query = db.query(
                func.coalesce(func.sum(Call.duration_secs), 0.0),
                func.count(Call.session_id),
            ).filter(
                Call.created_at >= period_start,
                Call.created_at < period_end,
                Call.direction == "outbound",
            )
            if not account_wide:
                query = query.filter(Call.user_id == user_id)
            used_secs, call_count = query.one()

        used_minutes = round((used_secs or 0) / 60, 1)
        return {
            "used_seconds": round(used_secs or 0),
            "used_minutes": used_minutes,
            "calls": call_count,
            "period_start": period_start,
            "period_end": period_end,
            "account_wide": account_wide,
        }

    def get_org_usage(self, org_id: str | None) -> dict:
        """Minutes consumed this month across the whole organization."""
        period_start, period_end = _month_period()
        with db_session() as db:
            used_secs, call_count = (
                db.query(
                    func.coalesce(func.sum(Call.duration_secs), 0.0),
                    func.count(Call.session_id),
                )
                .filter(
                    Call.created_at >= period_start,
                    Call.created_at < period_end,
                    Call.direction == "outbound",
                    Call.org_id == org_id,
                )
                .one()
            )
        return {
            "used_seconds": round(used_secs or 0),
            "used_minutes": round((used_secs or 0) / 60, 1),
            "calls": call_count,
            "period_start": period_start,
            "period_end": period_end,
            "account_wide": False,
        }

    def get_inbound_usage(self, org_id: str | None, account_wide: bool = False) -> dict:
        """This month's INBOUND minutes (metered separately from the outbound plan
        cap; the inbound add-on is billed on these later)."""
        period_start, period_end = _month_period()
        with db_session() as db:
            query = db.query(
                func.coalesce(func.sum(Call.duration_secs), 0.0),
                func.count(Call.session_id),
            ).filter(
                Call.created_at >= period_start,
                Call.created_at < period_end,
                Call.direction == "inbound",
            )
            if not account_wide:
                query = query.filter(Call.org_id == org_id)
            secs, count = query.one()
        return {
            "inbound_minutes": round((secs or 0) / 60, 1),
            "inbound_calls": count,
        }

    def get_org_calls_today(self, org_id: str | None) -> int:
        """Count of outbound calls this org has started since local midnight."""
        if not org_id:
            return 0
        day_start = _day_start()
        with db_session() as db:
            return (
                db.query(func.count(Call.session_id))
                .filter(
                    Call.created_at >= day_start,
                    Call.direction == "outbound",
                    Call.org_id == org_id,
                )
                .scalar()
                or 0
            )

    def usage_by_user(self) -> dict[str, float]:
        """This month's outbound minutes per user id (one grouped query)."""
        period_start, period_end = _month_period()
        with db_session() as db:
            rows = (
                db.query(
                    Call.user_id,
                    func.coalesce(func.sum(Call.duration_secs), 0.0),
                )
                .filter(
                    Call.created_at >= period_start,
                    Call.created_at < period_end,
                    Call.direction == "outbound",
                    Call.user_id.isnot(None),
                )
                .group_by(Call.user_id)
                .all()
            )
        return {uid: round((secs or 0) / 60, 1) for uid, secs in rows}

    def usage_summary(self, user: dict) -> dict:
        """Full usage report for a user dict (as returned by auth_service).

        Plan, trial and minutes are the **organization's** (the billable tenant);
        every member sees the shared org allowance.
        """
        is_admin = user.get("role") in ("admin", "superadmin")
        org_id, plan_name, trial_end = _org_billing(user)
        plan = PLAN_CATALOG[plan_name]

        # Admins are exempt and see account-wide usage; members see their org's.
        usage = (
            self.get_usage(user.get("id"), account_wide=True)
            if is_admin
            else self.get_org_usage(org_id)
        )
        included = None if is_admin else plan["included_minutes"]

        summary = {
            **usage,
            # Admins are exempt and see account-wide usage; their own plan
            # label would be misleading there.
            "plan": "Admin" if is_admin else plan_name,
            "included_minutes": included,
            "unlimited": included is None,
            "overage_rate": plan["overage_per_min"],
            "remaining_minutes": None,
            "overage_minutes": 0,
            "overage_cost": 0,
            "percent_used": None,
            "blocked": False,
            # Capability flags so the UI can gate features client-side (the
            # backend remains the real enforcement point).
            "features": self.plan_features(user),
            # Inbound add-on gate (admins always have it; members read the org flag).
            "inbound_enabled": True if is_admin else inbound_enabled_for_org(org_id),
            # Inbound minutes are metered separately from the outbound plan cap
            # above (used_minutes = outbound only). Billed on the inbound add-on.
            **self.get_inbound_usage(org_id, account_wide=is_admin),
            # The caller's own verified number (Free trial may only call this).
            "phone_number": user.get("phone_number"),
        }

        if included is not None:
            remaining = max(0.0, included - usage["used_minutes"])
            overage = max(0.0, usage["used_minutes"] - included)
            summary["remaining_minutes"] = round(remaining, 1)
            summary["overage_minutes"] = round(overage, 1)
            if plan["overage_per_min"] and overage > 0:
                summary["overage_cost"] = round(overage * plan["overage_per_min"], 2)
            summary["percent_used"] = min(100, round(usage["used_minutes"] / included * 100))

        if plan_name == "Free Trial" and not is_admin:
            ends_at = trial_end
            now = time.time()
            summary["trial"] = {
                "ends_at": ends_at,
                "days_left": max(0, int((ends_at - now) // 86400)) if ends_at else None,
                "expired": bool(ends_at and now > ends_at),
            }

        allowed, reason = self.check_can_call(user, usage_minutes=usage["used_minutes"])
        summary["blocked"] = not allowed
        summary["blocked_reason"] = reason
        return summary

    def check_can_call(
        self, user: dict | None, usage_minutes: float | None = None
    ) -> tuple[bool, str | None]:
        """May this user place an outbound call right now?"""
        if not user or user.get("role") in ("admin", "superadmin"):
            return True, None

        # Unverified accounts can't spend trial credits (anti free-trial-farming).
        # Flags default to True so a missing field never blocks a user.
        if not user.get("email_verified", True):
            return False, (
                "Please verify your email address to start calling — "
                "check your inbox for the code."
            )
        if not user.get("phone_verified", True):
            return False, (
                "Please verify your phone number to start calling — "
                "check your texts for the code."
            )

        org_id, plan_name, trial_end = _org_billing(user)
        plan = PLAN_CATALOG[plan_name]

        # Tenant suspended by a platform admin: hard stop, regardless of plan.
        if org_status(org_id) == "suspended":
            return False, (
                "This account has been suspended. Please contact support."
            )

        # Hard daily call ceiling per org (anti-abuse, protects the carrier
        # identity). On top of — and independent of — the plan minute limits.
        if MAX_CALLS_PER_ORG_PER_DAY > 0:
            if self.get_org_calls_today(org_id) >= MAX_CALLS_PER_ORG_PER_DAY:
                return False, (
                    f"Daily call limit reached ({MAX_CALLS_PER_ORG_PER_DAY} calls/day). "
                    "It resets at midnight — contact support if you need a higher limit."
                )

        if plan_name == "Free Trial":
            if trial_end and time.time() > trial_end:
                return False, (
                    "Your free trial has ended — upgrade to a paid plan to keep calling."
                )

        included = plan["included_minutes"]
        if included is None or not plan["hard_cap"]:
            return True, None

        if usage_minutes is None:
            usage_minutes = self.get_org_usage(org_id)["used_minutes"]
        if usage_minutes >= included:
            return False, (
                f"Monthly minute limit reached ({included} min on the {plan_name} plan) "
                "— upgrade to keep calling."
            )
        return True, None
