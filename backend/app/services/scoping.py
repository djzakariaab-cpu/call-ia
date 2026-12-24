"""Centralized tenant (organization) scoping — the ONE place that decides what
an actor can see or touch.

Every tenant-table query and ownership check goes through here. In multi-tenant
a single forgotten org filter is a cross-customer data leak, so the rule lives
in one module instead of being re-implemented per endpoint.

Rule:
  - platform staff (role admin/superadmin) -> unrestricted (all orgs)
  - everyone else                          -> only rows whose org_id == their org

`is_admin` throughout the services means "platform staff" (the role tier), NOT
org-admin. Org-level roles arrive in Phase 3.
"""

import logging

from sqlalchemy import false

from app.db import User, db_session

logger = logging.getLogger(__name__)

# user_id -> org_id. A user's org is immutable in Phase 2 (no reassignment yet),
# so a process-level cache is safe and saves a lookup on every scoped query.
_org_cache: dict[str, str] = {}


def resolve_org_id(user_id: str | None) -> str | None:
    """The org a user belongs to (cached)."""
    if not user_id:
        return None
    cached = _org_cache.get(user_id)
    if cached:
        return cached
    with db_session() as db:
        user = db.get(User, user_id)
        org_id = user.org_id if user else None
    if org_id:
        _org_cache[user_id] = org_id
    return org_id


def invalidate(user_id: str | None = None) -> None:
    """Drop cached org membership (call if a user is ever moved between orgs)."""
    if user_id:
        _org_cache.pop(user_id, None)
    else:
        _org_cache.clear()


def scope_condition(model, user_id: str | None, is_admin: bool):
    """A SQLAlchemy condition restricting ``model`` to the actor's org, or None
    for platform staff (no restriction). Default-deny when the actor has no org.
    """
    if is_admin:
        return None
    org_id = resolve_org_id(user_id)
    if not org_id:
        return false()  # an actor with no org sees nothing
    return model.org_id == org_id


def scoped(query, model, user_id: str | None, is_admin: bool):
    """Apply org scoping to a query (a no-op for platform staff)."""
    condition = scope_condition(model, user_id, is_admin)
    return query if condition is None else query.filter(condition)


def owns(row, user_id: str | None, is_admin: bool) -> bool:
    """Whether the actor may act on a single row (platform staff, or same org)."""
    if is_admin:
        return True
    if row is None:
        return False
    org_id = resolve_org_id(user_id)
    return bool(org_id) and getattr(row, "org_id", None) == org_id
