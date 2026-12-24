"""Aggregate ElevenLabs conversations into dashboard analytics."""

import time
from datetime import datetime


def build_summary(conversations: list[dict], days: int = 7) -> dict:
    """Compute analytics over the last `days` from raw conversation items."""
    now = time.time()
    cutoff = now - days * 86400
    recent = [c for c in conversations if (c.get("start_time_unix_secs") or 0) >= cutoff]

    total = len(recent)
    inbound = sum(1 for c in recent if c.get("direction") == "inbound")
    outbound = sum(1 for c in recent if c.get("direction") == "outbound")

    durations = [c.get("call_duration_secs") or 0 for c in recent]
    avg_duration = round(sum(durations) / total, 1) if total else 0

    success = sum(1 for c in recent if c.get("call_successful") == "success")
    failure = sum(1 for c in recent if c.get("call_successful") == "failure")
    unknown = total - success - failure
    success_rate = round(success / total * 100) if total else 0

    agents: dict[str, int] = {}
    for c in recent:
        name = (c.get("agent_name") or "Unknown").strip() or "Unknown"
        agents[name] = agents.get(name, 0) + 1
    by_agent = sorted(
        ({"name": n, "count": c} for n, c in agents.items()),
        key=lambda x: x["count"],
        reverse=True,
    )[:8]

    # Daily buckets (local time) for the last `days`, oldest -> newest.
    day_labels: list[str] = []
    by_day: dict[str, dict] = {}
    for i in range(days - 1, -1, -1):
        d = datetime.fromtimestamp(now - i * 86400).strftime("%Y-%m-%d")
        day_labels.append(d)
        by_day[d] = {"inbound": 0, "outbound": 0}
    for c in recent:
        d = datetime.fromtimestamp(c.get("start_time_unix_secs") or 0).strftime("%Y-%m-%d")
        if d in by_day and c.get("direction") in ("inbound", "outbound"):
            by_day[d][c["direction"]] += 1

    by_hour = [0] * 24
    for c in recent:
        hour = datetime.fromtimestamp(c.get("start_time_unix_secs") or 0).hour
        by_hour[hour] += 1

    return {
        "total_calls": total,
        "inbound_count": inbound,
        "outbound_count": outbound,
        "avg_duration_secs": avg_duration,
        "success_rate": success_rate,
        "active_agents": len(agents),
        "outcomes": {"success": success, "failure": failure, "unknown": unknown},
        "by_day": {
            "labels": day_labels,
            "inbound": [by_day[d]["inbound"] for d in day_labels],
            "outbound": [by_day[d]["outbound"] for d in day_labels],
        },
        "by_hour": by_hour,
        "by_agent": by_agent,
    }
