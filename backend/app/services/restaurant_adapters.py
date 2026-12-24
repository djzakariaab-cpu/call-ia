"""Integration adapters: push reservations/orders to external systems.

Provider-agnostic by design. Every reservation/order created by the AI (or
manually) is dispatched here as a normalized event. The org picks an `adapter`:

  - "webhook" (default): HMAC-signed POST of the normalized payload to the org's
    configured `webhook_url`. This is the universal path — point it at the
    restaurant's own endpoint, a POS, or a no-code bridge (Zapier/Make) that
    forwards into OpenTable / Resy / Toast.
  - named providers (e.g. "opentable"): a place to slot a direct API adapter
    once partner credentials exist. Stubbed today (logs + advises webhook).

To add a provider: implement `send(settings, event, payload)` and register it in
`_ADAPTERS`. The dispatch + normalized schema stay the same, so the AI tools and
the dashboard never change.
"""

import hashlib
import hmac
import json
import logging
import time

import requests

from app.services.url_guard import is_public_http_url

logger = logging.getLogger(__name__)


def _webhook_adapter(settings: dict, event: str, payload: dict) -> bool:
    url = (settings.get("webhook_url") or "").strip()
    if not url:
        logger.info("[restaurant event %s] no webhook_url set for org %s — skipped",
                    event, settings.get("org_id"))
        return False
    if not url.lower().startswith(("http://", "https://")):
        logger.warning("[restaurant event %s] webhook_url %r is not a valid http(s) URL — skipped",
                        event, url)
        return False
    # Re-checked at send time: DNS may have changed since the URL was saved.
    if not is_public_http_url(url):
        logger.warning("[restaurant event %s] webhook_url is not a public address — skipped", event)
        return False
    body = json.dumps(
        {"event": event, "org_id": settings.get("org_id"), "sent_at": time.time(), "data": payload},
        ensure_ascii=False,
    ).encode("utf-8")
    headers = {"Content-Type": "application/json", "X-Calia-Event": event}
    secret = settings.get("_webhook_secret")  # raw secret injected by caller
    if secret:
        sig = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        headers["X-Calia-Signature"] = f"sha256={sig}"
    try:
        resp = requests.post(url, data=body, headers=headers, timeout=15,
                             allow_redirects=False)
        if resp.status_code >= 300:
            logger.error("Restaurant webhook %s -> %s: %s", event, resp.status_code, resp.text[:200])
            return False
        return True
    except Exception:
        logger.exception("Restaurant webhook dispatch failed (%s)", event)
        return False


def _opentable_stub(settings: dict, event: str, payload: dict) -> bool:
    # Placeholder for a direct OpenTable adapter. Their reservation API is
    # partner-gated; until credentials exist, fall back to the webhook transport.
    logger.info("[opentable adapter] %s not sent — provider API not configured; "
                "use the webhook adapter + a bridge for now.", event)
    return _webhook_adapter(settings, event, payload)


_ADAPTERS = {
    "webhook": _webhook_adapter,
    "opentable": _opentable_stub,
}


def dispatch(settings: dict, event: str, payload: dict) -> bool:
    """Send a normalized event via the org's configured adapter. Best-effort."""
    adapter = (settings or {}).get("adapter") or "webhook"
    fn = _ADAPTERS.get(adapter, _webhook_adapter)
    try:
        return fn(settings, event, payload)
    except Exception:
        logger.exception("Adapter %s raised on %s", adapter, event)
        return False


def available_adapters() -> list[str]:
    return list(_ADAPTERS.keys())
