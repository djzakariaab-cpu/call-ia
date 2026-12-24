"""Minimal SMTP mailer for transactional email (verification codes).

Reads SMTP settings from config at send time. When SMTP isn't configured the
send is a no-op that returns False, so callers can fall back (e.g. log the code
in development) instead of crashing.
"""

import logging
import smtplib
import ssl
from email.message import EmailMessage

import config

logger = logging.getLogger(__name__)


def is_configured() -> bool:
    return bool(config.SMTP_HOST and config.SMTP_USER and config.SMTP_PASS)


def send_email(to: str, subject: str, body: str, html: str | None = None) -> bool:
    """Send a single email. Returns True on success, False otherwise."""
    if not is_configured():
        logger.warning("SMTP not configured — email to %s not sent (subject: %s)", to, subject)
        return False

    msg = EmailMessage()
    msg["From"] = config.SMTP_FROM or config.SMTP_USER
    msg["To"] = to
    msg["Subject"] = subject
    msg.set_content(body)
    if html:
        msg.add_alternative(html, subtype="html")

    try:
        if int(config.SMTP_PORT) == 465:
            ctx = ssl.create_default_context()
            with smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, context=ctx, timeout=20) as srv:
                srv.login(config.SMTP_USER, config.SMTP_PASS)
                srv.send_message(msg)
        else:
            with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=20) as srv:
                if config.SMTP_USE_TLS:
                    srv.starttls(context=ssl.create_default_context())
                srv.login(config.SMTP_USER, config.SMTP_PASS)
                srv.send_message(msg)
        logger.info("Sent email to %s (%s)", to, subject)
        return True
    except Exception as exc:
        logger.error("Failed to send email to %s: %s", to, exc)
        return False
