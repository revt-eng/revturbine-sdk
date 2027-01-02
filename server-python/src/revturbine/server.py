"""Server-key calls to the RevTurbine control plane.

:class:`RevTurbineServer` holds the customer's **server key**. It mints
browser-safe client sessions, assigns a user's seat type, sets and reads a
user's built-in dimensions, and sends the plan, usage and approved custom
traits a backend holds for one user, which a scheduled (out-of-app) slot reads
while the user is away (ST-1818). It evaluates nothing: evaluation is
:class:`revturbine.RevTurbineCustomerSdk`.

Each method is the counterpart of the camelCase method on the Node server
client (``createClientSession``, ``assignSeatType``, ``setBuiltinDimensions``,
``getBuiltinDimensions``, ``setServerHeldContext``) and of the same snake_case
method in the Rust crate. All three send the same method, path and body bytes
and classify the control plane's answers the same way
(``tests/parity/fixtures/server_key_calls_request.json`` and
``server_held_context_request.json``).

What a call takes and returns is a generated model from
:mod:`revturbine.types` wherever one exists: the write of
:meth:`RevTurbineServer.set_server_held_context` is a
:class:`~revturbine.types.ServerHeldContextWrite` and its request body is
built as a :class:`~revturbine.types.ServerHeldContextUpsert`, a built-in
dimension write can be a :class:`~revturbine.types.ServerBuiltinDimensionsWrite`,
the three user-context writes return a
:class:`~revturbine.types.ServerUserContextAssignment`, the read returns a
:class:`~revturbine.types.ServerUserBuiltinDimensions`, and the client-session
mint sends a :class:`~revturbine.types.ServerClientSessionCreate` and returns a
:class:`~revturbine.types.ServerClientSession` (as :class:`ClientSessionResult`,
which only keeps the token out of ``repr``). The request models are
closed: an unknown field is refused before anything is sent. The response
models are open: a field a newer control plane adds is ignored, at the root
and nested. An answer that lacks a required field or holds a value the model
does not accept is a typed error with code ``invalid_response``, never a
half-typed object.
"""

from __future__ import annotations

import json
import re
import uuid
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, timezone
from http.client import HTTPException, HTTPSConnection
from math import isfinite
from typing import Any, Final, Literal, TypeVar
from urllib.parse import quote, urlsplit

from pydantic import BaseModel, ValidationError

from .core.canonical_json import canonicalize_json
from .core.email_type import (
    DEFAULT_EMAIL_TYPE,
    EMAIL_TYPES,
    LEGACY_EMAIL_TYPE_UNKNOWN,
    normalize_legacy_email_type,
)
from .types import (
    ServerBuiltinDimensionsWrite,
    ServerClientSession,
    ServerClientSessionCreate,
    ServerHeldContextUpsert,
    ServerHeldContextWrite,
    ServerUserBuiltinDimensions,
    ServerUserContextAssignment,
)

__all__ = [
    "CLIENT_SESSION_DEFAULT_CAPABILITIES",
    "BuiltinDimensionsError",
    "BuiltinDimensionsErrorReason",
    "ClientSessionError",
    "ClientSessionResult",
    "DimensionWriteError",
    "DimensionWriteErrorReason",
    "RevTurbineServer",
    "SeatAssignmentError",
    "SeatAssignmentErrorReason",
    "ServerHeldContextError",
    "ServerHeldContextErrorReason",
    "ServerRequest",
    "ServerResponse",
    "ServerTransport",
]

ServerHeldContextErrorReason = Literal[
    "invalid_request",
    "unauthorized",
    "forbidden",
    "observed_at_in_future",
    "unknown_entitlement",
    "unapproved_trait",
    "conflict",
    "request_failed",
]

SeatAssignmentErrorReason = Literal[
    "invalid_request",
    "unauthorized",
    "forbidden",
    "unknown_seat_type",
    "unknown_dimension_value",
    "request_failed",
]

DimensionWriteErrorReason = Literal[
    "invalid_request",
    "unauthorized",
    "forbidden",
    "unknown_dimension_value",
    "request_failed",
]

BuiltinDimensionsErrorReason = Literal[
    "invalid_request",
    "unauthorized",
    "forbidden",
    "request_failed",
]

_USER_CONTEXTS_PATH = "/api/sdk/user-contexts"
_CLIENT_SESSIONS_PATH = "/api/sdk/client-sessions"
#: What a client session may do when the caller names no capabilities. The
#: same list as the Node server client's default and the contract's
#: ``CLIENT_SESSION_DEFAULT_CAPABILITIES``; it is always sent.
CLIENT_SESSION_DEFAULT_CAPABILITIES: Final[tuple[str, ...]] = ("context:read",)
_UNKNOWN_DIMENSION_VALUE = "UNKNOWN_DIMENSION_VALUE"
# What JavaScript's `encodeURIComponent` leaves as is, besides letters and digits.
_URI_COMPONENT_SAFE = "-_.!~*'()"
_ERROR_CODE = re.compile(r"[A-Za-z0-9_]{1,64}")
_RESPONSE_LIMIT = 1024 * 1024
# What JavaScript's `String.prototype.trim` removes (ECMA-262 white space and
# line terminators), so a blank user id is the same in every server SDK.
_JS_WHITE_SPACE = frozenset(
    "\t\n\x0b\x0c\r \xa0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff"
    + "".join(chr(code) for code in range(0x2000, 0x200B))
)


def _reason(status: int | None, code: str | None) -> ServerHeldContextErrorReason:
    if status is None:
        return "request_failed" if code == "transport_failed" else "invalid_request"
    if status == 400:
        return "invalid_request"
    if status == 401:
        return "unauthorized"
    if status == 403:
        return "forbidden"
    if status == 409:
        return "conflict" if code == "SERVER_HELD_WRITE_CONFLICT" else "request_failed"
    if status == 422:
        if code == "OBSERVED_AT_IN_FUTURE":
            return "observed_at_in_future"
        if code == "UNKNOWN_ENTITLEMENT":
            return "unknown_entitlement"
        if code == "UNAPPROVED_TRAIT":
            return "unapproved_trait"
        return "invalid_request"
    return "request_failed"


class ServerHeldContextError(Exception):
    """A server-held context write was refused, by the SDK or the control plane.

    Carries only a typed ``reason``, the HTTP ``status`` when a response
    arrived, a machine-readable ``code`` and the ``request_id`` sent as
    ``x-request-id``: never the server key, the values sent or the free-text
    response message.

    ``reason`` is one of:

    - ``invalid_request``: the SDK refused the input before sending (``status``
      is ``None`` and ``code`` is one of ``user_id_required``,
      ``unknown_field``, ``empty_write``, ``observed_at_invalid``,
      ``invalid_number``, ``invalid_body``, ``endpoint_invalid``,
      ``credential_invalid``), or the control plane answered 400, or 422 with a
      code not listed below.
    - ``unauthorized`` (401) and ``forbidden`` (403, not a server key).
    - ``observed_at_in_future``, ``unknown_entitlement``, ``unapproved_trait``
      (422 with the matching upper-case code).
    - ``conflict`` (409 ``SERVER_HELD_WRITE_CONFLICT``): the stored values
      changed while this write was merged. Send it again; a repeat is harmless.
    - ``request_failed``: any other status, a transport failure (``status`` is
      ``None``, code ``transport_failed``) or an unreadable success body (code
      ``invalid_response``).
    """

    def __init__(self, status: int | None, request_id: str, code: str | None = None) -> None:
        self.status = status
        self.request_id = request_id
        self.code = code
        self.reason: ServerHeldContextErrorReason = _reason(status, code)
        detail = f"status {status}" if status is not None else (code or "not sent")
        super().__init__(f"RevTurbine server-held context write failed ({detail})")


def _basic_reason(
    status: int | None, code: str | None
) -> Literal["invalid_request", "unauthorized", "forbidden", "request_failed"] | None:
    """The part of the status mapping every server-key call shares."""
    if status is None:
        return "request_failed" if code == "transport_failed" else "invalid_request"
    if status == 400:
        return "invalid_request"
    if status == 401:
        return "unauthorized"
    if status == 403:
        return "forbidden"
    return None if status == 422 else "request_failed"


class _ServerCallError(Exception):
    """What every refusal of a server-key call carries: never the key or a value."""

    _what = ""

    def __init__(self, status: int | None, request_id: str, code: str | None = None) -> None:
        self.status = status
        self.request_id = request_id
        self.code = code
        detail = f"status {status}" if status is not None else (code or "not sent")
        super().__init__(f"RevTurbine {self._what} failed ({detail})")


class ClientSessionError(_ServerCallError):
    """A client-session mint (:meth:`RevTurbineServer.create_client_session`) failed.

    Carries the HTTP ``status`` when a response arrived and the ``request_id``
    sent as ``x-request-id``: never the server key, the request or the response
    body. ``status`` is ``None`` when nothing was answered; ``code`` then says
    why (``invalid_body``: the request is not a
    :class:`~revturbine.types.ServerClientSessionCreate`, for example a blank
    subject or an environment name outside its pattern; ``endpoint_invalid``,
    ``credential_invalid`` or ``transport_failed``). A success answer that is
    not a :class:`~revturbine.types.ServerClientSession` has the
    status and the code ``invalid_response``. The control plane's own error
    code is not read, as in the Node SDK.
    """

    _what = "client-session mint"


class SeatAssignmentError(_ServerCallError):
    """A seat-type assignment (:meth:`RevTurbineServer.assign_seat_type`) was refused.

    Carries a typed ``reason``, the HTTP ``status`` when a response arrived,
    the control plane's machine-readable ``code`` when it sent one and the
    ``request_id`` sent as ``x-request-id``: never the server key or the
    free-text response message.

    ``reason`` is one of:

    - ``invalid_request``: 400, or the SDK refused before sending (``status``
      is ``None``; ``code`` is ``user_id_required``, ``invalid_body``,
      ``endpoint_invalid`` or ``credential_invalid``).
    - ``unauthorized`` (401) and ``forbidden`` (403, not a server key).
    - ``unknown_seat_type``: 422, the handle is not a current seat type.
    - ``unknown_dimension_value``: 422 with code ``UNKNOWN_DIMENSION_VALUE``.
    - ``request_failed``: any other status, a transport failure (``status`` is
      ``None``, code ``transport_failed``) or an unreadable success body (code
      ``invalid_response``).
    """

    _what = "seat-type assignment"

    def __init__(self, status: int | None, request_id: str, code: str | None = None) -> None:
        super().__init__(status, request_id, code)
        self.reason: SeatAssignmentErrorReason = _basic_reason(status, code) or (
            "unknown_dimension_value" if code == _UNKNOWN_DIMENSION_VALUE else "unknown_seat_type"
        )


class DimensionWriteError(_ServerCallError):
    """A built-in dimension write (:meth:`RevTurbineServer.set_builtin_dimensions`) was refused.

    Same fields as :class:`SeatAssignmentError`. ``reason`` is
    ``invalid_request`` (400, or refused before sending), ``unauthorized``
    (401), ``forbidden`` (403), ``unknown_dimension_value`` (422) or
    ``request_failed`` (anything else, a transport failure, an unreadable
    success body).
    """

    _what = "built-in dimension write"

    def __init__(self, status: int | None, request_id: str, code: str | None = None) -> None:
        super().__init__(status, request_id, code)
        self.reason: DimensionWriteErrorReason = (
            _basic_reason(status, code) or "unknown_dimension_value"
        )


class BuiltinDimensionsError(_ServerCallError):
    """A built-in dimension read (:meth:`RevTurbineServer.get_builtin_dimensions`) was refused.

    Same fields as :class:`SeatAssignmentError`. ``reason`` is
    ``invalid_request`` (400, or refused before sending: the extra code
    ``user_id_invalid`` is a user id of ``.`` or ``..``), ``unauthorized``
    (401), ``forbidden`` (403) or ``request_failed`` (anything else, a
    transport failure, an unreadable success body).
    """

    _what = "built-in dimension read"

    def __init__(self, status: int | None, request_id: str, code: str | None = None) -> None:
        super().__init__(status, request_id, code)
        self.reason: BuiltinDimensionsErrorReason = _basic_reason(status, code) or "request_failed"


class ClientSessionResult(ServerClientSession):
    """A minted client session: a short-lived, opaque browser token.

    The generated :class:`~revturbine.types.ServerClientSession`, with one
    difference: ``repr()`` and ``str()`` leave the token out, so a logged
    result is not a logged credential. Hand ``client_token`` (``rt_client_…``)
    to the frontend. ``expires_at`` is the time the token expires, a
    timezone-aware ``datetime``. ``model_dump()`` and ``model_dump_json()``
    still hold the token: they are how you build the answer to your frontend.
    """

    def __repr_args__(self) -> Any:
        for name, value in super().__repr_args__():
            if name != "client_token":
                yield name, value


@dataclass(frozen=True)
class ServerRequest:
    """One checked request to the control plane. The key is kept out of ``repr``.

    ``method`` is ``POST`` or ``GET``. A ``GET`` has an empty ``body`` and
    sends neither a body nor a ``Content-Type``.
    """

    url: str
    bearer: str = field(repr=False)
    request_id: str
    body: str = field(repr=False)
    method: str = "POST"

    @property
    def headers(self) -> dict[str, str]:
        """The headers every transport sends. Holds the credential: never log it."""
        headers = {"Authorization": "Bearer " + self.bearer}
        if self.method != "GET":
            headers["Content-Type"] = "application/json"
        headers["Accept"] = "application/json"
        headers["X-Request-Id"] = self.request_id
        return headers


@dataclass(frozen=True)
class ServerResponse:
    """The status and raw body of the control plane's answer."""

    status: int
    body: bytes = field(repr=False)


ServerTransport = Callable[[ServerRequest], ServerResponse]
"""Sends one request and returns one response. Raise ``OSError`` on failure."""


def _send(request: ServerRequest) -> ServerResponse:
    """Issue a single HTTPS request. The connection API does not follow redirects."""
    target = urlsplit(request.url)
    if not target.hostname:
        raise OSError("no host")
    connection = HTTPSConnection(target.hostname, target.port, timeout=10)
    try:
        connection.request(
            request.method,
            target.path,
            body=None if request.method == "GET" else request.body.encode("utf-8"),
            headers=request.headers,
        )
        response = connection.getresponse()
        body = response.read(_RESPONSE_LIMIT + 1)
        if len(body) > _RESPONSE_LIMIT:
            raise OSError("response too large")
        return ServerResponse(response.status, body)
    finally:
        connection.close()


def _valid_endpoint(endpoint: str) -> bool:
    rest = endpoint[len("https://") :]
    return (
        endpoint.startswith("https://")
        and rest != ""
        and not rest.startswith("/")
        and not any(ord(c) < 33 or ord(c) == 127 or c in "?#@\\" for c in endpoint)
    )


def _non_finite(value: Any) -> bool:
    return isinstance(value, float) and not isfinite(value)


def _has_non_finite_number(usage: Mapping[str, Any], custom: Mapping[str, Any]) -> bool:
    for entry in usage.values():
        amount, limit = (
            (entry.get("amount"), entry.get("limit"))
            if isinstance(entry, Mapping)
            else (getattr(entry, "amount", None), getattr(entry, "limit", None))
        )
        if _non_finite(amount) or _non_finite(limit):
            return True
    return any(_non_finite(value) for value in custom.values())


def _has_unsafe_integer(value: Any) -> bool:
    """An integer a double cannot carry exactly, anywhere in ``value``.

    The generated model reads every number as a float, which would round one
    silently; JavaScript has no such integer to send.
    """
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        try:
            return int(float(value)) != value
        except OverflowError:
            return True
    if isinstance(value, Mapping):
        return any(_has_unsafe_integer(item) for item in value.values())
    if isinstance(value, (list, tuple)):
        return any(_has_unsafe_integer(item) for item in value)
    return False


def _observed_at(value: Any) -> str | None:
    """``datetime`` → the ISO-8601 UTC string JavaScript's ``toISOString`` gives."""
    if not isinstance(value, datetime) or value.tzinfo is None or value.utcoffset() is None:
        return None
    utc = value.astimezone(timezone.utc)
    return f"{utc:%Y-%m-%dT%H:%M:%S}.{utc.microsecond // 1000:03d}Z"


def _compact_json(body: Mapping[str, Any]) -> str | None:
    """``JSON.stringify`` of a body of strings, booleans, ``None``, lists and dicts.

    Keys stay in the order given: the order the Node server client sends. Not
    canonical JSON; only :meth:`RevTurbineServer.set_server_held_context` sends
    that. ``None`` when the text cannot be sent as UTF-8.
    """
    try:
        text = json.dumps(body, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        text.encode("utf-8")
    except (ValueError, TypeError):
        return None
    return text


def _write_builtin_dimensions(dimensions: Any) -> dict[str, str | None] | None:
    """The ``builtin_dimensions`` object to send, or ``None`` when it is not one.

    A generated :class:`~revturbine.types.ServerBuiltinDimensionsWrite` sends
    the dimensions that were set on it, ``None`` included, in the model's
    field order. A mapping keeps the caller's order. A retired Email Type
    ``unknown`` goes out as ``business``, placed last, as the Node SDK sends it.
    """
    if isinstance(dimensions, ServerBuiltinDimensionsWrite):
        dimensions = dimensions.model_dump(mode="json", exclude_unset=True)
    if not isinstance(dimensions, Mapping):
        return None
    sent: dict[str, str | None] = {}
    for key, value in dimensions.items():
        if not isinstance(key, str) or not (value is None or isinstance(value, str)):
            return None
        sent[key] = value
    if sent.get("email_type") == LEGACY_EMAIL_TYPE_UNKNOWN:
        del sent["email_type"]
        sent["email_type"] = DEFAULT_EMAIL_TYPE
    return sent


def _read_builtin_dimensions(dimensions: dict[str, Any]) -> dict[str, Any]:
    """Received dimensions: the retired ``unknown`` reads as ``business`` (ST-1810).

    An Email Type that is neither a current value nor ``unknown`` is left out,
    as the Node SDK reads it.
    """
    if "email_type" not in dimensions:
        return dimensions
    read = {key: value for key, value in dimensions.items() if key != "email_type"}
    received = dimensions["email_type"]
    if isinstance(received, str) and received in EMAIL_TYPES:
        read["email_type"] = received
    elif received == LEGACY_EMAIL_TYPE_UNKNOWN:
        read["email_type"] = DEFAULT_EMAIL_TYPE
    return read


_Refusal = Callable[[int | None, str, str | None], Exception]
_Answer = TypeVar("_Answer", bound=BaseModel)


def _held_write(context: Any, refuse: Callable[[str], Exception]) -> ServerHeldContextWrite:
    """The generated write for ``context``, refusing what it cannot be.

    A mapping is checked in the order the Node and Rust server SDKs check, and
    then read by the generated model: whatever the model does not accept is
    ``invalid_body``.
    """
    if isinstance(context, ServerHeldContextWrite):
        return context
    if not isinstance(context, Mapping) or any(
        key not in ServerHeldContextWrite.model_fields for key in context
    ):
        raise refuse("unknown_field")
    usage = context.get("usage") or None
    custom = context.get("custom") or None
    if "plan" not in context and usage is None and custom is None:
        raise refuse("empty_write")
    observed_at = context.get("observed_at")
    if observed_at is not None and _observed_at(observed_at) is None:
        raise refuse("observed_at_invalid")
    if (usage is not None and not isinstance(usage, Mapping)) or (
        custom is not None and not isinstance(custom, Mapping)
    ):
        raise refuse("invalid_body")
    if _has_non_finite_number(usage or {}, custom or {}):
        raise refuse("invalid_number")
    if _has_unsafe_integer(usage) or _has_unsafe_integer(custom):
        raise refuse("invalid_body")
    named = {key: value for key, value in context.items() if key != "observed_at"}
    if observed_at is not None:
        named["observed_at"] = observed_at
    try:
        return ServerHeldContextWrite.model_validate(named)
    except ValidationError:
        # The cause is dropped on purpose: a validation error quotes the values.
        raise refuse("invalid_body") from None


class RevTurbineServer:
    """The RevTurbine server-side client. Holds the server key.

    :param endpoint: Base URL of the RevTurbine API, ``https`` only, for example
        ``https://revturbine.com/app``. One trailing slash is ignored.
    :param api_key: Your **server key** (``rtk_…``, type ``server``). Keep it in
        server-side configuration only.
    :param transport: Replaces the built-in HTTPS transport, for tests or a
        non-standard runtime.

    The tenant is taken from the key; it is never a parameter.
    """

    def __init__(
        self, *, endpoint: str, api_key: str, transport: ServerTransport | None = None
    ) -> None:
        self._endpoint = endpoint[:-1] if endpoint.endswith("/") else endpoint
        self._api_key = api_key
        self._transport: ServerTransport = transport or _send

    def __repr__(self) -> str:
        return f"RevTurbineServer(endpoint={self._endpoint!r})"

    def _call(
        self, request_id: str, method: str, path: str, body: str, refusal: _Refusal
    ) -> tuple[int, Any]:
        """Check the endpoint and key, send once and return the status and parsed JSON."""
        if not _valid_endpoint(self._endpoint):
            raise refusal(None, request_id, "endpoint_invalid")
        if self._api_key == "" or any(ord(c) < 33 or ord(c) > 126 for c in self._api_key):
            raise refusal(None, request_id, "credential_invalid")
        request = ServerRequest(self._endpoint + path, self._api_key, request_id, body, method)
        try:
            response = self._transport(request)
        except (OSError, HTTPException, ValueError):
            # The cause is dropped on purpose: a transport error can quote the request.
            raise refusal(None, request_id, "transport_failed") from None
        try:
            return response.status, json.loads(response.body)
        except ValueError:
            return response.status, None

    def _user_state(
        self,
        request_id: str,
        method: str,
        path: str,
        body: str,
        refusal: _Refusal,
        answer: type[_Answer],
    ) -> _Answer:
        """Send a user-context call and read the generated model a success answers with."""
        status, parsed = self._call(request_id, method, path, body, refusal)
        if not 200 <= status < 300:
            code = parsed.get("code") if isinstance(parsed, dict) else None
            raise refusal(status, request_id, code if isinstance(code, str) else None)
        if not isinstance(parsed, dict):
            raise refusal(status, request_id, "invalid_response")
        dimensions = parsed.get("builtin_dimensions")
        if isinstance(dimensions, dict):
            parsed["builtin_dimensions"] = _read_builtin_dimensions(dimensions)
        try:
            return answer.model_validate(parsed)
        except ValidationError:
            # The cause is dropped on purpose: a validation error quotes the answer.
            raise refusal(status, request_id, "invalid_response") from None

    def create_client_session(
        self,
        subject: str | ServerClientSessionCreate,
        *,
        environment_id: str | None = None,
        surface: str | None = None,
        capabilities: list[str] | None = None,
    ) -> ClientSessionResult:
        """Mint a short-lived, browser-safe client-session token for one end user.

        Calls ``POST /api/sdk/client-sessions``, authenticated by the server
        key. The request body is the generated
        :class:`~revturbine.types.ServerClientSessionCreate`
        (``{subject, environment_id?, surface?, capabilities}``) and the answer
        is read as the generated :class:`~revturbine.types.ServerClientSession`.
        Your backend attests the user, mints the token and returns it to its
        frontend, which authenticates ``GET /api/sdk/client-context`` with it.
        The browser never mints a token.

        :param subject: The end user the token is for (opaque to RevTurbine):
            text with at least one character that is not white space. Or a
            whole :class:`~revturbine.types.ServerClientSessionCreate`, given
            without the keyword arguments.
        :param environment_id: Target environment of the session, for example
            ``"production"``. Left out, the server key's default is used.
        :param surface: Optional scope hint, for example a page or feature area.
        :param capabilities: What the token may do. Left out, ``["context:read"]``
            (:data:`CLIENT_SESSION_DEFAULT_CAPABILITIES`) is sent.
        :returns: The ``client_token`` to hand to the browser and its
            ``expires_at``. ``repr()`` of the result leaves the token out.
        :raises ClientSessionError: when the mint fails. It carries the status
            and the request id, never the key. A request the generated model
            does not accept (a blank subject, an environment name outside its
            pattern) is refused before anything is sent, with no status and
            the code ``invalid_body``.

        Example::

            session = server.create_client_session(current_user.id)
            return {"client_token": session.client_token}
        """
        request_id = str(uuid.uuid4())
        invalid_body = ClientSessionError(None, request_id, "invalid_body")
        request: Any = subject
        if not isinstance(subject, ServerClientSessionCreate):
            # A subject that JavaScript's `trim` empties is blank in every
            # server SDK, whatever this language calls white space.
            if isinstance(subject, str) and all(c in _JS_WHITE_SPACE for c in subject):
                raise invalid_body
            request = {
                "subject": subject,
                "environment_id": environment_id,
                "surface": surface,
                "capabilities": capabilities,
            }
        elif not (environment_id is None and surface is None and capabilities is None):
            raise invalid_body
        try:
            # Read again even when a model was given: one built with
            # `model_construct`, or changed after it was built, is checked too.
            create = ServerClientSessionCreate.model_validate(
                request.model_dump(warnings=False) if isinstance(request, BaseModel) else request
            )
        except (ValidationError, TypeError, ValueError):
            # The cause is dropped on purpose: a validation error quotes the values.
            raise invalid_body from None
        if create.capabilities is None:
            # Always sent, as the Node server client sends it.
            create.capabilities = list(CLIENT_SESSION_DEFAULT_CAPABILITIES)
        # The model's field order is the Node server client's key order
        # (subject, environment_id, surface, capabilities): the bytes are the same.
        serialized = _compact_json(create.model_dump(mode="json", exclude_none=True))
        if serialized is None:
            raise invalid_body
        status, parsed = self._call(
            request_id, "POST", _CLIENT_SESSIONS_PATH, serialized, ClientSessionError
        )
        if not 200 <= status < 300:
            raise ClientSessionError(status, request_id)
        # The model would read a number as a Unix time: the contract is text.
        if not (isinstance(parsed, dict) and isinstance(parsed.get("expires_at"), str)):
            raise ClientSessionError(status, request_id, "invalid_response")
        try:
            return ClientSessionResult.model_validate(parsed)
        except ValidationError:
            # The cause is dropped on purpose: a validation error quotes the answer.
            raise ClientSessionError(status, request_id, "invalid_response") from None

    def _user_context_write(
        self,
        refusal: _Refusal,
        user_id: str,
        seat: tuple[str | None] | None,
        dimensions: Any,
        override: bool,
    ) -> ServerUserContextAssignment:
        request_id = str(uuid.uuid4())
        if not isinstance(user_id, str):
            raise refusal(None, request_id, "user_id_required")
        # Key order is the Node server client's: the bytes are the same.
        body: dict[str, Any] = {"user_id": user_id}
        if seat is not None:
            if not (seat[0] is None or isinstance(seat[0], str)):
                raise refusal(None, request_id, "invalid_body")
            body["seat_type_handle"] = seat[0]
        if dimensions is not None:
            sent = _write_builtin_dimensions(dimensions)
            if sent is None:
                raise refusal(None, request_id, "invalid_body")
            body["builtin_dimensions"] = sent
            body["override"] = override is True
        serialized = _compact_json(body)
        if serialized is None:
            raise refusal(None, request_id, "invalid_body")
        return self._user_state(
            request_id,
            "POST",
            _USER_CONTEXTS_PATH,
            serialized,
            refusal,
            ServerUserContextAssignment,
        )

    def assign_seat_type(
        self,
        user_id: str,
        seat_type_handle: str | None,
        *,
        builtin_dimensions: ServerBuiltinDimensionsWrite | Mapping[str, str | None] | None = None,
        override: bool = False,
    ) -> ServerUserContextAssignment:
        """Assign a user's seat type, or clear it with ``None``.

        Calls ``POST /api/sdk/user-contexts`` with ``{user_id,
        seat_type_handle}``, authenticated by the server key. A seat assignment
        is written only by your backend: the browser SDK cannot set it, and the
        endpoint refuses every credential except a server key.

        :param user_id: The tenant's own identifier for the user (non-empty).
        :param seat_type_handle: One of the tenant's current seat-type handles,
            or ``None`` to clear the assignment.
        :param builtin_dimensions: Built-in dimension values to write in the
            same call; see :meth:`set_builtin_dimensions`.
        :param override: Pin the ``builtin_dimensions`` written in this call.
            Ignored when ``builtin_dimensions`` is not given.
        :returns: The user's server-written state, the generated
            :class:`~revturbine.types.ServerUserContextAssignment`
            (``tenant_id``, ``user_id``, ``updated_at``, ``seat_type_handle``,
            ``builtin_dimensions``, ``overrides``).
        :raises SeatAssignmentError: when the write is refused. ``reason`` is
            ``unknown_seat_type`` for a handle that is not a current seat type.
            An answer that is not that model is ``request_failed`` with code
            ``invalid_response``.

        Example::

            server.assign_seat_type("user_123", "admin")
            server.assign_seat_type("user_123", None)  # clear the assignment
        """
        return self._user_context_write(
            SeatAssignmentError, user_id, (seat_type_handle,), builtin_dimensions, override
        )

    def set_builtin_dimensions(
        self,
        user_id: str,
        dimensions: ServerBuiltinDimensionsWrite | Mapping[str, str | None],
        *,
        override: bool = False,
    ) -> ServerUserContextAssignment:
        """Set a user's built-in segment dimension values from your backend.

        Calls ``POST /api/sdk/user-contexts`` with ``{user_id,
        builtin_dimensions, override}``, authenticated by the server key. The
        write is an upsert per dimension: a dimension you do not name is left
        alone, and ``None`` clears one (its value and its pin). The seat
        assignment is untouched.

        Settable dimensions: ``subscription_state``, ``trial_type``,
        ``billing_health``, ``activity_level``, ``buyer_role``, ``email_type``,
        ``region``, ``device_type``, each with a value from its closed
        vocabulary. The control plane refuses any other key or value.

        :param user_id: The tenant's own identifier for the user (non-empty).
        :param dimensions: The generated
            :class:`~revturbine.types.ServerBuiltinDimensionsWrite`, or a
            mapping of dimension to value. ``None`` clears a dimension; one
            left unset on the model is not sent. Name at least one. A mapping
            is sent as given, in its own order, and the control plane refuses
            a value outside the vocabulary (``unknown_dimension_value``); the
            model refuses it when it is built.
        :param override: ``False`` (default): the value is delivered until a
            newer RevTurbine enrichment change supersedes it, and writing a
            pinned dimension unpins it. ``True``: the values are pinned, and
            enrichment never replaces them until you write the dimension again
            without the flag or clear it.
        :returns: The user's server-written state, as for
            :meth:`assign_seat_type`.
        :raises DimensionWriteError: when the write is refused. ``reason`` is
            ``unknown_dimension_value`` for a value outside its vocabulary.

        Example::

            from revturbine.types import ServerBuiltinDimensionsWrite

            server.set_builtin_dimensions(
                "user_123", ServerBuiltinDimensionsWrite(subscription_state="paid"), override=True
            )
            server.set_builtin_dimensions("user_123", {"subscription_state": None})
        """
        if dimensions is None:
            raise DimensionWriteError(None, str(uuid.uuid4()), "invalid_body")
        return self._user_context_write(DimensionWriteError, user_id, None, dimensions, override)

    def get_builtin_dimensions(self, user_id: str) -> ServerUserBuiltinDimensions:
        """Read the control plane's built-in segment dimensions for one user.

        Calls ``GET /api/sdk/user-contexts/{user_id}/builtin-dimensions``,
        authenticated by the server key. ``builtin_dimensions`` in the result
        holds the values the browser SDK would receive through the client
        context; ``region`` and ``device_type`` come from a request and are
        never present. An unknown user resolves to each dimension's default.

        Pass ``result.builtin_dimensions.model_dump(mode="json",
        exclude_unset=True)`` to local evaluation as
        ``server_builtin_dimensions``: it is overlaid per key on the app's own
        values, and the server value wins.

        :param user_id: The tenant's own identifier for the user (non-empty).
        :returns: The generated
            :class:`~revturbine.types.ServerUserBuiltinDimensions`
            (``tenant_id``, ``user_id``, ``builtin_dimensions``,
            ``resolved_at``).
        :raises BuiltinDimensionsError: when the read is refused, or the
            answer is not that model (``invalid_response``).

        Example::

            dimensions = server.get_builtin_dimensions("user_123").builtin_dimensions
        """
        request_id = str(uuid.uuid4())
        if not isinstance(user_id, str):
            raise BuiltinDimensionsError(None, request_id, "user_id_required")
        if user_id in (".", ".."):
            # A URL parser reads these as path steps, not as a user id.
            raise BuiltinDimensionsError(None, request_id, "user_id_invalid")
        try:
            # What JavaScript's `encodeURIComponent` gives.
            segment = quote(user_id, safe=_URI_COMPONENT_SAFE, errors="strict")
        except ValueError:
            raise BuiltinDimensionsError(None, request_id, "invalid_body") from None
        path = f"{_USER_CONTEXTS_PATH}/{segment}/builtin-dimensions"
        return self._user_state(
            request_id, "GET", path, "", BuiltinDimensionsError, ServerUserBuiltinDimensions
        )

    def set_server_held_context(
        self, user_id: str, context: ServerHeldContextWrite | Mapping[str, Any]
    ) -> ServerUserContextAssignment:
        """Send the plan, usage and approved custom traits held for one user.

        Calls ``POST /api/sdk/user-contexts`` with ``{user_id, plan?, usage?,
        custom?, observed_at?}``, authenticated by the server key. The seat
        assignment and built-in dimensions are untouched.

        :param user_id: The tenant's own identifier for the user (non-empty).
        :param context: The generated
            :class:`~revturbine.types.ServerHeldContextWrite`, or a mapping
            with the same keys, which is read into that model. It names at
            least one of the first three:

            - ``plan``: a :class:`~revturbine.types.ServerHeldPlan`
              (``handle``, ``name``, ``price``?, ``billing_period``?), or
              ``None`` to clear the stored plan.
            - ``usage``: by entitlement handle, each a
              :class:`~revturbine.types.ServerHeldUsageEntry`
              (``entitlement_handle``, ``unit``, ``amount``, ``limit``?,
              ``reset_date``?) or ``None`` to clear that entry. A credit
              balance is the entry of a credits entitlement. Every key must be
              a current entitlement.
            - ``custom``: approved traits by handle, each a string, number or
              boolean, or ``None`` to clear that trait.
            - ``observed_at``: a timezone-aware ``datetime``: when your system
              observed the values. It may be earlier than now, never later.
              Omitted, RevTurbine uses the time it received the write.

            A field you do not set is left as stored (``plan=None`` is set: it
            clears). An empty ``usage`` or ``custom`` names nothing. Any other
            key is refused, and so is a value the model does not accept.
        :returns: The user's server-written state, the generated
            :class:`~revturbine.types.ServerUserContextAssignment`
            (``tenant_id``, ``user_id``, ``updated_at``, ``seat_type_handle``,
            ``builtin_dimensions``, ``overrides``). The server-held values are
            not echoed back.
        :raises ServerHeldContextError: when the SDK or the control plane
            refuses the write. ``reason == "conflict"`` is safe to send again.

        Example::

            from revturbine.types import ServerHeldContextWrite, ServerHeldPlan

            server = RevTurbineServer(endpoint="https://revturbine.com/app", api_key=key)
            server.set_server_held_context(
                "user_123",
                ServerHeldContextWrite(
                    plan=ServerHeldPlan(handle="pro", name="Pro"),
                    custom={"onboarding_stage": "activated"},
                    observed_at=datetime.now(timezone.utc),
                ),
            )
            server.set_server_held_context("user_123", {"plan": None})  # clear the plan
        """
        request_id = str(uuid.uuid4())

        def refuse(code: str) -> ServerHeldContextError:
            return ServerHeldContextError(None, request_id, code)

        # Same checks, same order, as the Node and Rust server SDKs.
        if not isinstance(user_id, str) or all(c in _JS_WHITE_SPACE for c in user_id):
            raise refuse("user_id_required")
        write = _held_write(context, refuse)
        usage = write.usage or None
        custom = write.custom or None
        if "plan" not in write.model_fields_set and usage is None and custom is None:
            raise refuse("empty_write")
        observed_at: str | None = None
        if write.observed_at is not None:
            # The generated model's own text keeps microseconds; the wire text
            # is JavaScript's `toISOString`.
            observed_at = _observed_at(write.observed_at)
            if observed_at is None:
                raise refuse("observed_at_invalid")
        if _has_non_finite_number(usage or {}, custom or {}):
            raise refuse("invalid_number")
        # The body is the generated request model: the write's set fields plus
        # `user_id`. A value the model refuses is not sent.
        try:
            upsert = ServerHeldContextUpsert.model_validate(
                {
                    **{name: getattr(write, name) for name in write.model_fields_set},
                    "user_id": user_id,
                }
            )
        except ValidationError:
            # The cause is dropped on purpose: a validation error quotes the values.
            raise refuse("invalid_body") from None
        # `observed_at` is left out of the dump and written by hand: the
        # model's own text is `…:00Z` (or microseconds), and the wire text is
        # JavaScript's `toISOString`, always milliseconds (`…:00.000Z`).
        body: dict[str, Any] = upsert.model_dump(
            mode="json", exclude_unset=True, exclude={"observed_at"}, warnings=False
        )
        for key in ("usage", "custom"):
            if not body.get(key):
                body.pop(key, None)
        if observed_at is not None:
            body["observed_at"] = observed_at
        try:
            # Canonical JSON (RFC 8785): the bytes the other server SDKs send.
            serialized = canonicalize_json(body)
        except (ValueError, TypeError, OverflowError):
            raise refuse("invalid_body") from None

        if not _valid_endpoint(self._endpoint):
            raise refuse("endpoint_invalid")
        if self._api_key == "" or any(ord(c) < 33 or ord(c) > 126 for c in self._api_key):
            raise refuse("credential_invalid")
        request = ServerRequest(
            self._endpoint + _USER_CONTEXTS_PATH, self._api_key, request_id, serialized
        )
        try:
            response = self._transport(request)
        except (OSError, HTTPException, ValueError):
            # The cause is dropped on purpose: a transport error can quote the request.
            raise ServerHeldContextError(None, request_id, "transport_failed") from None

        parsed: Any = None
        try:
            parsed = json.loads(response.body)
        except ValueError:
            parsed = None
        if not 200 <= response.status < 300:
            code = parsed.get("code") if isinstance(parsed, dict) else None
            known = code if isinstance(code, str) and _ERROR_CODE.fullmatch(code) else None
            raise ServerHeldContextError(response.status, request_id, known)
        if not isinstance(parsed, dict):
            raise ServerHeldContextError(response.status, request_id, "invalid_response")
        dimensions = parsed.get("builtin_dimensions")
        if isinstance(dimensions, dict) and "email_type" in dimensions:
            # The retired Email Type `unknown` reads as `business` (ST-1810).
            parsed["builtin_dimensions"] = {
                **dimensions,
                "email_type": normalize_legacy_email_type(dimensions["email_type"]),
            }
        try:
            return ServerUserContextAssignment.model_validate(parsed)
        except ValidationError:
            # The cause is dropped on purpose: a validation error quotes the answer.
            raise ServerHeldContextError(response.status, request_id, "invalid_response") from None
