"""Email legitimacy checks run at sign-up.

Two defenses against free-trial farming with throwaway inboxes:
  1. a disposable / temp-mail domain blocklist (``data/disposable_email_domains.txt``)
  2. an MX-record check — the domain must actually be able to receive mail

The emailed verification code proves the user can *read* the inbox; this module
makes sure that inbox isn't a disposable one in the first place (a code sent to
a temp-mail address would otherwise be readable by the abuser).
"""

import logging
import os
import re
import socket

logger = logging.getLogger(__name__)

# Deliberately permissive: real validity is enforced by the MX check, not regex.
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

_DATA_FILE = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "data", "disposable_email_domains.txt")
)


class EmailValidationError(Exception):
    """Raised when an email is rejected at sign-up; carries an HTTP status."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def _load_disposable() -> set[str]:
    domains: set[str] = set()
    try:
        with open(_DATA_FILE, encoding="utf-8") as fh:
            for line in fh:
                d = line.strip().lower()
                if d and not d.startswith("#"):
                    domains.add(d)
    except OSError as exc:
        logger.warning("Could not load disposable-domain list (%s): %s", _DATA_FILE, exc)
    logger.info("Loaded %d disposable email domains", len(domains))
    return domains


_DISPOSABLE = _load_disposable()


def domain_of(email: str) -> str:
    email = (email or "").strip().lower()
    return email.rsplit("@", 1)[-1] if "@" in email else ""


def is_disposable_domain(domain: str) -> bool:
    """True if the domain (or any of its parent domains) is a known temp-mail host."""
    domain = (domain or "").lower().strip(".")
    if not domain:
        return False
    labels = domain.split(".")
    # Check the full domain and each parent: mail.x.com -> x.com -> com.
    for i in range(len(labels) - 1):
        if ".".join(labels[i:]) in _DISPOSABLE:
            return True
    return False


def has_mx(domain: str) -> bool | None:
    """Can this domain receive mail?

    Returns True/False when we get a definitive answer, or None when the lookup
    itself failed (e.g. DNS timeout) so callers can fail open rather than block
    a legitimate user over a transient network issue.
    """
    domain = (domain or "").strip(".")
    if not domain:
        return False

    # Preferred path: a real MX lookup via dnspython (if installed).
    try:
        import dns.resolver  # type: ignore

        try:
            answers = dns.resolver.resolve(domain, "MX")
            return len(answers) > 0
        except (dns.resolver.NoAnswer, dns.resolver.NXDOMAIN, dns.resolver.NoNameservers):
            # No MX record — some domains still accept mail on their A record.
            try:
                dns.resolver.resolve(domain, "A")
                return True
            except Exception:
                return False
        except dns.resolver.Timeout:
            return None
        except Exception as exc:  # pragma: no cover - unexpected resolver error
            logger.debug("MX lookup error for %s: %s", domain, exc)
            return None
    except ImportError:
        pass

    # Fallback when dnspython isn't installed: at least confirm the domain
    # resolves at all (catches typo'd / non-existent domains).
    try:
        socket.getaddrinfo(domain, None)
        return True
    except socket.gaierror:
        return False
    except Exception:
        return None


def validate_email_for_signup(
    email: str, *, block_disposable: bool = True, require_mx: bool = True
) -> str:
    """Validate + normalize an email for registration.

    Returns the cleaned (lowercased, trimmed) email or raises
    EmailValidationError with a user-facing message.
    """
    email = (email or "").strip().lower()
    if not _EMAIL_RE.match(email):
        raise EmailValidationError("Please enter a valid email address.")

    domain = domain_of(email)

    if block_disposable and is_disposable_domain(domain):
        raise EmailValidationError(
            "Disposable or temporary email addresses aren't allowed. "
            "Please sign up with a permanent email."
        )

    if require_mx:
        mx = has_mx(domain)
        if mx is False:
            raise EmailValidationError(
                "That email domain can't receive mail. Please check the address."
            )
        # mx is None -> the DNS lookup failed; fail open so a network hiccup
        # doesn't block a legitimate sign-up.

    return email
