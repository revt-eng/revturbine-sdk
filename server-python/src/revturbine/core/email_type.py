"""Email Type: the shared classifier and the customer-override rule (ST-1810).

A port of Scaffold's ``src/user/controllers/email-type.ts``. Email Type is
``business`` or ``personal`` (Kent, 2026-12-29: unknown is not allowed, the
default is business). Only the domain of an address is read, and only the type
ever leaves this module: never the address.

``tests/parity/email-type-ports.test.ts`` fails when the two lists below differ from
Scaffold's, and the ``resolve_email_type`` parity fixture runs the same cases
through every port.
"""

from __future__ import annotations

from typing import Any

#: What an address nobody classified as personal reads as.
DEFAULT_EMAIL_TYPE = "business"

#: The Email Type vocabulary.
EMAIL_TYPES: tuple[str, ...] = ("business", "personal")

#: The value the vocabulary carried before ST-1810. Read as business, never written.
LEGACY_EMAIL_TYPE_UNKNOWN = "unknown"

#: Consumer mailbox domains. Sorted. Source: Scaffold PERSONAL_EMAIL_DOMAINS.
PERSONAL_EMAIL_DOMAINS: tuple[str, ...] = (
    "126.com",
    "139.com",
    "163.com",
    "alice.it",
    "att.net",
    "bellsouth.net",
    "bigpond.com",
    "bk.ru",
    "bol.com.br",
    "btinternet.com",
    "charter.net",
    "comcast.net",
    "cox.net",
    "daum.net",
    "docomo.ne.jp",
    "duck.com",
    "ezweb.ne.jp",
    "fastmail.com",
    "foxmail.com",
    "free.fr",
    "gmail.com",
    "googlemail.com",
    "hanmail.net",
    "hey.com",
    "icloud.com",
    "inbox.ru",
    "interia.pl",
    "laposte.net",
    "libero.it",
    "list.ru",
    "mac.com",
    "mail.com",
    "mail.ru",
    "me.com",
    "msn.com",
    "naver.com",
    "ntlworld.com",
    "o2.pl",
    "optusnet.com.au",
    "orange.fr",
    "pm.me",
    "proton.me",
    "protonmail.com",
    "qq.com",
    "rediffmail.com",
    "rogers.com",
    "sbcglobal.net",
    "seznam.cz",
    "sfr.fr",
    "shaw.ca",
    "sina.com",
    "sky.com",
    "softbank.ne.jp",
    "t-online.de",
    "terra.com.br",
    "tiscali.it",
    "tuta.io",
    "tutanota.com",
    "uol.com.br",
    "verizon.net",
    "virgilio.it",
    "virginmedia.com",
    "wanadoo.fr",
    "web.de",
    "wp.pl",
    "yandex.com",
    "yandex.ru",
    "yeah.net",
    "ymail.com",
    "zoho.com",
)

#: Providers that run one consumer brand under many regional domains
#: (``yahoo.co.jp``, ``hotmail.fr``). A domain that starts with one of these
#: is personal. Sorted. Source: Scaffold PERSONAL_EMAIL_DOMAIN_PREFIXES.
PERSONAL_EMAIL_DOMAIN_PREFIXES: tuple[str, ...] = (
    "aol.",
    "gmx.",
    "hotmail.",
    "live.",
    "outlook.",
    "yahoo.",
)

_PERSONAL_DOMAIN_SET = frozenset(PERSONAL_EMAIL_DOMAINS)

# What JavaScript's String.prototype.trim() and the `\s` class treat as white
# space. Python's own str.strip() set differs (it has U+001C..U+001F and lacks
# U+FEFF), so the set is spelled out to keep the ports identical.
_JS_WHITESPACE = (
    "\t\n\x0b\x0c\r \xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006"
    "\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
)


def classify_email_type(email: Any) -> str:
    """Classify an address by its domain and return only the coarse type.

    A domain on the personal-provider list is ``personal``; anything else is
    ``business``, including an absent or malformed address and one with no
    usable domain.

    Source: email-type.ts classifyEmailType
    """
    if not isinstance(email, str):
        return DEFAULT_EMAIL_TYPE
    address = email.strip(_JS_WHITESPACE)
    at = address.rfind("@")
    if at <= 0:
        return DEFAULT_EMAIL_TYPE
    domain = address[at + 1 :].strip(_JS_WHITESPACE).lower()
    if (
        domain == ""
        or any(char in _JS_WHITESPACE for char in domain)
        or domain.startswith(".")
        or domain.endswith(".")
    ):
        return DEFAULT_EMAIL_TYPE
    is_personal = domain in _PERSONAL_DOMAIN_SET or any(
        domain.startswith(prefix) for prefix in PERSONAL_EMAIL_DOMAIN_PREFIXES
    )
    return "personal" if is_personal else "business"


def normalize_legacy_email_type(value: Any) -> Any:
    """Read the retired ``unknown`` as ``business``; return anything else untouched.

    Source: builtin-email-type.ts normalizeLegacyEmailType
    """
    if isinstance(value, str) and value == LEGACY_EMAIL_TYPE_UNKNOWN:
        return DEFAULT_EMAIL_TYPE
    return value


def resolve_email_type(email: Any = None, override: Any = None) -> str:
    """Decide an Email Type: the customer's own value, else the classifier.

    ``override`` is the customer's own classification when they supplied one.
    A vocabulary value wins over the classifier; the retired ``unknown`` reads
    as ``business``; absent, ``None`` or any other value falls through to the
    classifier for ``email``.

    Source: email-type.ts resolveEmailType
    """
    normalized = normalize_legacy_email_type(override)
    if isinstance(normalized, str) and normalized in EMAIL_TYPES:
        return normalized
    return classify_email_type(email)


__all__ = [
    "DEFAULT_EMAIL_TYPE",
    "EMAIL_TYPES",
    "LEGACY_EMAIL_TYPE_UNKNOWN",
    "PERSONAL_EMAIL_DOMAINS",
    "PERSONAL_EMAIL_DOMAIN_PREFIXES",
    "classify_email_type",
    "normalize_legacy_email_type",
    "resolve_email_type",
]
