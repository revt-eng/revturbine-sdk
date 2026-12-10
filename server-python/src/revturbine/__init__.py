"""RevTurbine Python SDK for evaluating a Playbook in the application process.

Use :class:`RevTurbineCustomerSdk` for a caller-supplied Playbook and user
context. For connected or portable Playbook loading, use
:func:`revturbine.delivery.init_revturbine` with an application-supplied
scoped user context. Both entry points evaluate locally.
"""

from importlib.metadata import PackageNotFoundError
from importlib.metadata import version as _package_version

from revturbine.config import (
    BUNDLE_MIN_READABLE_SCHEMA_VERSION,
    BUNDLE_SCHEMA_VERSION,
    PLAYBOOK_FORMAT_VERSION,
    ConfigArtifact,
    LegacyRevTurbineConfig,
    Playbook,
    PlaybookHeader,
    PlaybookPayloadRefusalReason,
    PlaybookPayloadVersion,
    PlaybookPayloadVersionError,
    RevTurbineConfig,
    assert_playbook_payload_readable,
    parse_playbook_or_throw,
    parse_playbook_payload,
    read_playbook_payload_version,
)
from revturbine.sdk import RevTurbineCustomerSdk, UserContext

# Single-sourced from the installed package metadata (pyproject.toml is the
# only place the version is written — plan 174 TASK-5 / REQ-8; the literal
# here previously drifted to 0.2.2 while pyproject moved on).
try:
    __version__ = _package_version("revturbine")
except PackageNotFoundError:  # pragma: no cover — source tree without install
    __version__ = "0.0.0+unknown"

__all__ = [
    "BUNDLE_MIN_READABLE_SCHEMA_VERSION",
    "BUNDLE_SCHEMA_VERSION",
    "PLAYBOOK_FORMAT_VERSION",
    "ConfigArtifact",
    "LegacyRevTurbineConfig",
    "Playbook",
    "PlaybookHeader",
    "PlaybookPayloadRefusalReason",
    "PlaybookPayloadVersion",
    "PlaybookPayloadVersionError",
    "RevTurbineConfig",
    "RevTurbineCustomerSdk",
    "UserContext",
    "__version__",
    "assert_playbook_payload_readable",
    "parse_playbook_or_throw",
    "parse_playbook_payload",
    "read_playbook_payload_version",
]
