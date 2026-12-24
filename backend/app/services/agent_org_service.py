"""Per-org ownership of ElevenLabs agents (Phase 4).

All orgs share one ElevenLabs account, so the only way to scope the Agent Studio
per tenant is to record which org created each agent. Agents with no ownership
row are 'shared/platform' agents (the pre-existing ones): every org can use them
for calls, but only platform staff can manage them.
"""

import time

from app.db import AgentOrg, db_session

_PLATFORM_STAFF = ("admin", "superadmin")


def is_staff(user: dict) -> bool:
    return user.get("role") in _PLATFORM_STAFF


def set_owner(eleven_labs_id: str | None, org_id: str | None, created_by: str | None = None) -> None:
    if not eleven_labs_id or not org_id:
        return
    with db_session() as db:
        row = db.get(AgentOrg, eleven_labs_id)
        if row:
            row.org_id = org_id
        else:
            db.add(
                AgentOrg(
                    eleven_labs_id=eleven_labs_id,
                    org_id=org_id,
                    created_by=created_by,
                    created_at=time.time(),
                )
            )


def delete_owner(eleven_labs_id: str) -> None:
    with db_session() as db:
        row = db.get(AgentOrg, eleven_labs_id)
        if row:
            db.delete(row)


def owner_of(eleven_labs_id: str) -> str | None:
    with db_session() as db:
        row = db.get(AgentOrg, eleven_labs_id)
        return row.org_id if row else None


_VALID_MODES = ("outbound", "inbound", "both")


def set_mode(eleven_labs_id: str, mode: str | None) -> None:
    """Tag an owned agent as inbound / outbound / both (Studio filter)."""
    if not eleven_labs_id or mode not in _VALID_MODES:
        return
    with db_session() as db:
        row = db.get(AgentOrg, eleven_labs_id)
        if row:
            row.mode = mode


def mode_of(eleven_labs_id: str) -> str:
    """An agent's mode; defaults to 'outbound' when untagged/shared."""
    with db_session() as db:
        row = db.get(AgentOrg, eleven_labs_id)
        return (row.mode or "outbound") if row else "outbound"


def mode_map() -> dict[str, str]:
    with db_session() as db:
        return {r.eleven_labs_id: (r.mode or "outbound") for r in db.query(AgentOrg)}


def _owned_ids(org_id: str | None) -> set[str]:
    if not org_id:
        return set()
    with db_session() as db:
        return {r.eleven_labs_id for r in db.query(AgentOrg).filter(AgentOrg.org_id == org_id)}


def _owner_map() -> dict[str, str]:
    with db_session() as db:
        return {r.eleven_labs_id: r.org_id for r in db.query(AgentOrg)}


def visible_for_studio(agents: list[dict], user: dict) -> list[dict]:
    """Studio management: platform staff see all; org admins see only their org's
    agents (never the shared/platform ones — those are staff-managed)."""
    if is_staff(user):
        return agents
    owned = _owned_ids(user.get("org_id"))
    return [a for a in agents if a.get("agent_id") in owned]


def usable_for_calls(agents: list[dict], user: dict) -> list[dict]:
    """Call picker: platform staff see all; everyone else sees their org's agents
    plus the shared/platform agents (unowned)."""
    if is_staff(user):
        return agents
    owners = _owner_map()
    org_id = user.get("org_id")
    return [a for a in agents if owners.get(a.get("agent_id")) in (None, org_id)]


def can_call_with(eleven_labs_id: str, user: dict) -> bool:
    """Whether the caller may place calls with this agent: staff any; others
    their org's agents or shared (unowned) ones — never another org's."""
    if is_staff(user):
        return True
    return owner_of(eleven_labs_id) in (None, user.get("org_id"))


def can_manage(eleven_labs_id: str, user: dict) -> bool:
    """Whether the caller may view/edit/delete this agent in the studio."""
    if is_staff(user):
        return True
    return owner_of(eleven_labs_id) == user.get("org_id")
