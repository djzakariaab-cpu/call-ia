"""Phase 4 checks: per-org ElevenLabs agent ownership + studio/picker scoping.

Tests the scoping logic directly (no ElevenLabs API calls). Throwaway DB.

    python test_agent_orgs.py
"""

import os
import tempfile
import uuid

_TMP_DB = os.path.join(tempfile.gettempdir(), f"agentorg_{uuid.uuid4().hex}.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DB}"

from app.services import agent_org_service as aos  # noqa: E402  (triggers init_db)

_failures: list[str] = []


def check(name, ok):
    print(f"{'PASS' if ok else 'FAIL'}  {name}")
    if not ok:
        _failures.append(name)


def ids(agents):
    return {a["agent_id"] for a in agents}


def main():
    orgA, orgB = "org-A", "org-B"
    userA = {"role": "client", "org_id": orgA}
    userB = {"role": "client", "org_id": orgB}
    staff = {"role": "admin", "org_id": "org-staff"}

    aos.set_owner("a1", orgA, "uA")
    aos.set_owner("a2", orgA, "uA")
    aos.set_owner("b1", orgB, "uB")
    # "shared" left unowned = platform/shared agent.

    agents = [{"agent_id": x} for x in ("a1", "a2", "b1", "shared")]

    # Studio: only your own org's agents (staff: all).
    check("studio A -> {a1,a2}", ids(aos.visible_for_studio(agents, userA)) == {"a1", "a2"})
    check("studio B -> {b1}", ids(aos.visible_for_studio(agents, userB)) == {"b1"})
    check("studio staff -> all", ids(aos.visible_for_studio(agents, staff)) == {"a1", "a2", "b1", "shared"})
    check("studio A excludes shared", "shared" not in ids(aos.visible_for_studio(agents, userA)))

    # Call picker: your org's agents + shared (staff: all).
    check("picker A -> own + shared", ids(aos.usable_for_calls(agents, userA)) == {"a1", "a2", "shared"})
    check("picker B -> own + shared", ids(aos.usable_for_calls(agents, userB)) == {"b1", "shared"})
    check("picker A excludes B's agent", "b1" not in ids(aos.usable_for_calls(agents, userA)))
    check("picker staff -> all", ids(aos.usable_for_calls(agents, staff)) == {"a1", "a2", "b1", "shared"})

    # Management authorization.
    check("A can_manage a1", aos.can_manage("a1", userA) is True)
    check("A cannot manage b1", aos.can_manage("b1", userA) is False)
    check("A cannot manage shared", aos.can_manage("shared", userA) is False)
    check("staff can manage shared", aos.can_manage("shared", staff) is True)
    check("staff can manage b1", aos.can_manage("b1", staff) is True)

    # Ownership lookups + cleanup.
    check("owner_of a1 == orgA", aos.owner_of("a1") == orgA)
    aos.delete_owner("a1")
    check("after delete, a1 is shared", aos.owner_of("a1") is None)
    check("a1 now usable by B (shared)", "a1" in ids(aos.usable_for_calls(agents, userB)))

    print(f"\n{'ALL PASSED' if not _failures else f'{len(_failures)} FAILURE(S): ' + ', '.join(_failures)}")
    return 1 if _failures else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    finally:
        try:
            os.remove(_TMP_DB)
        except OSError:
            pass
