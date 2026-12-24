"""In-process rate limiting (single-instance app — see CLAUDE.md).

Sliding-window counters kept in memory, keyed by an arbitrary string. This is
fine for abuse throttling on the one worker this app runs as; counters reset on
restart, which is acceptable for "slow down" limits. Do NOT rely on this as a
hard billing limit across a multi-instance deploy — it would under-count.
"""

import threading
import time
from collections import defaultdict, deque

_lock = threading.Lock()
_events: dict[str, deque] = defaultdict(deque)


def _trim(q: deque, cutoff: float) -> None:
    while q and q[0] < cutoff:
        q.popleft()


def allow(key: str, limit: int, per_seconds: float) -> bool:
    """Record a hit for ``key`` and report whether it's within the window.

    Returns True (and counts the hit) when fewer than ``limit`` hits occurred in
    the trailing ``per_seconds``. A blocked hit is NOT counted, so a caller that
    keeps hammering doesn't push its own window further out.
    """
    now = time.time()
    cutoff = now - per_seconds
    with _lock:
        q = _events[key]
        _trim(q, cutoff)
        if len(q) >= limit:
            return False
        q.append(now)
        return True


def record(key: str) -> None:
    """Count a hit for ``key`` without checking a limit (e.g. a failed login).

    Pairs with ``remaining`` for "gate, then attempt, then record only on
    failure" flows where you don't want successful calls to count toward a cap.
    """
    with _lock:
        _events[key].append(time.time())


def remaining(key: str, limit: int, per_seconds: float) -> int:
    """How many more hits ``key`` may make in the current window (no side effect)."""
    now = time.time()
    cutoff = now - per_seconds
    with _lock:
        q = _events[key]
        _trim(q, cutoff)
        return max(0, limit - len(q))


def reset(key: str) -> None:
    """Clear a key's window (e.g. for tests or after a manual override)."""
    with _lock:
        _events.pop(key, None)
