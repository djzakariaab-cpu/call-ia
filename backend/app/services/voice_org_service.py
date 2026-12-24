"""Per-org ownership of cloned ElevenLabs voices.

All orgs share one ElevenLabs account, so a cloned voice would otherwise be
visible to every tenant. A `VoiceOrg` row marks a voice as private to the org
that created it; voices with no row are the shared library (premade/professional)
and stay visible to all. Mirrors agent_org_service.
"""

import time

from app.db import VoiceOrg, db_session

_PLATFORM_STAFF = ("admin", "superadmin")


def is_staff(user: dict) -> bool:
    return user.get("role") in _PLATFORM_STAFF


def set_owner(voice_id: str, org_id: str | None, created_by: str | None = None, name: str | None = None) -> None:
    if not voice_id or not org_id:
        return
    with db_session() as db:
        row = db.get(VoiceOrg, voice_id)
        if row:
            row.org_id = org_id
            if name:
                row.name = name
        else:
            db.add(VoiceOrg(voice_id=voice_id, org_id=org_id, created_by=created_by,
                            name=name, created_at=time.time()))


def delete_owner(voice_id: str) -> None:
    with db_session() as db:
        row = db.get(VoiceOrg, voice_id)
        if row:
            db.delete(row)


def owner_of(voice_id: str) -> str | None:
    with db_session() as db:
        row = db.get(VoiceOrg, voice_id)
        return row.org_id if row else None


def _owner_map() -> dict[str, str]:
    with db_session() as db:
        return {r.voice_id: r.org_id for r in db.query(VoiceOrg)}


def can_manage(voice_id: str, user: dict) -> bool:
    """May the caller delete this voice? Staff yes; otherwise only the owner org."""
    if is_staff(user):
        return True
    return owner_of(voice_id) == user.get("org_id")


def can_use(voice_id: str | None, user: dict) -> bool:
    """May this caller put the voice on an agent? Never another org's clone."""
    if not voice_id or is_staff(user):
        return True
    return owner_of(voice_id) in (None, user.get("org_id"))


def scope_voices(voices: list[dict], user: dict) -> list[dict]:
    """Filter the account voice list for a caller: shared library voices for
    everyone, plus the org's OWN cloned voices. Each voice gets an ``owned`` flag
    so the UI can offer delete on the org's clones. Staff see all (all owned-flag
    reflects real ownership)."""
    owners = _owner_map()
    org_id = user.get("org_id")
    staff = is_staff(user)
    out = []
    for v in voices:
        vid = v.get("voice_id")
        owner = owners.get(vid)
        if owner is None:
            v = {**v, "owned": False}      # shared library voice
        elif staff or owner == org_id:
            v = {**v, "owned": owner == org_id}
        else:
            continue                        # another org's private clone — hide
        out.append(v)
    return out
