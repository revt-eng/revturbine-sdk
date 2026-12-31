"""The Python copy of the shared Email Type rule (ST-1810).

The rule itself is compared with the TypeScript original and the Rust copy by
the ``resolve_email_type`` parity fixture. What is asserted here is the part
a fixture reads less directly: the vocabulary, the default, and the
JavaScript white-space set this port reproduces by hand.
"""

from __future__ import annotations

import pytest

from revturbine.core.email_type import (
    DEFAULT_EMAIL_TYPE,
    EMAIL_TYPES,
    PERSONAL_EMAIL_DOMAINS,
    classify_email_type,
    normalize_legacy_email_type,
    resolve_email_type,
)


def test_the_vocabulary_is_business_and_personal_and_defaults_to_business() -> None:
    assert tuple(EMAIL_TYPES) == ("business", "personal")
    assert DEFAULT_EMAIL_TYPE == "business"


def test_every_listed_provider_domain_is_personal() -> None:
    assert len(PERSONAL_EMAIL_DOMAINS) == len(set(PERSONAL_EMAIL_DOMAINS))
    for domain in PERSONAL_EMAIL_DOMAINS:
        assert classify_email_type(f"someone@{domain}") == "personal"


@pytest.mark.parametrize(
    ("email", "expected"),
    [
        ("ada@acme.io", "business"),
        ("ada@yahoo.co.jp", "personal"),
        (" Ada@GMail.COM \t", "personal"),
        ("\u00a0ada@hotmail.fr\ufeff", "personal"),
        ("ada@gmail.com\u0085", "business"),
        ("ada@gm ail.com", "business"),
        ("@gmail.com", "business"),
        ("", "business"),
        (None, "business"),
    ],
)
def test_classifies_by_domain(email: str | None, expected: str) -> None:
    assert classify_email_type(email) == expected


def test_only_the_retired_unknown_is_rewritten() -> None:
    assert normalize_legacy_email_type("unknown") == "business"
    assert normalize_legacy_email_type("personal") == "personal"
    assert normalize_legacy_email_type("work") == "work"
    assert normalize_legacy_email_type(7) == 7


def test_the_customers_own_value_wins_over_the_classifier() -> None:
    assert resolve_email_type("ada@gmail.com", "business") == "business"
    assert resolve_email_type("ada@acme.io", "personal") == "personal"
    assert resolve_email_type("ada@gmail.com", "unknown") == "business"
    assert resolve_email_type("ada@gmail.com", "work") == "personal"
    assert resolve_email_type() == "business"
