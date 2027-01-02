"""ST-12122: the server-key calls the Node server client already had.

``create_client_session``, ``assign_seat_type``, ``set_builtin_dimensions`` and
``get_builtin_dimensions`` on ``RevTurbineServer``. A fake transport stands in
for the control plane: no test opens a socket. Method, path and body bytes are
the ones the Node and Rust server SDKs send
(``tests/parity/fixtures/server_key_calls_request.json``).
"""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any

import pytest
from pydantic import ValidationError

from revturbine.server import (
    CLIENT_SESSION_DEFAULT_CAPABILITIES,
    BuiltinDimensionsError,
    ClientSessionError,
    ClientSessionResult,
    DimensionWriteError,
    RevTurbineServer,
    SeatAssignmentError,
    ServerRequest,
    ServerResponse,
)
from revturbine.types import (
    ServerBuiltinDimensionsWrite,
    ServerClientSession,
    ServerClientSessionCreate,
    ServerUserBuiltinDimensions,
    ServerUserContextAssignment,
)

SECRET = "rtk_server_key_super_sensitive_value_do_not_leak"
TOKEN = "rt_client_opaque_browser_token_do_not_log"

STATE: dict[str, Any] = {
    "tenant_id": "tenant_abc",
    "user_id": "user_123",
    "updated_at": "2026-12-31T00:00:00.000Z",
    "seat_type_handle": "admin",
    "builtin_dimensions": {"subscription_state": "paid"},
    "overrides": ["subscription_state"],
}
RESOLVED: dict[str, Any] = {
    "tenant_id": "tenant_abc",
    "user_id": "user_123",
    "builtin_dimensions": {"subscription_state": "paid", "email_type": "personal"},
    "resolved_at": "2026-12-31T00:00:00.000Z",
}
SESSION = {"client_token": TOKEN, "expires_at": "2026-12-31T00:05:00.000Z"}
TYPED_STATE = ServerUserContextAssignment.model_validate(STATE)
TYPED_RESOLVED = ServerUserBuiltinDimensions.model_validate(RESOLVED)


def sent_dimensions(model: Any) -> dict[str, Any]:
    """The built-in dimensions of a returned model, as the JSON that was read."""
    dumped: dict[str, Any] = model.builtin_dimensions.model_dump(mode="json", exclude_unset=True)
    return dumped


class FakeTransport:
    def __init__(self, status: int = 200, body: Any = None, raises: Exception | None = None):
        self.status = status
        self.body = body
        self.raises = raises
        self.requests: list[ServerRequest] = []

    def __call__(self, request: ServerRequest) -> ServerResponse:
        self.requests.append(request)
        if self.raises is not None:
            raise self.raises
        raw = self.body if isinstance(self.body, bytes) else json.dumps(self.body).encode()
        return ServerResponse(self.status, raw)


def make_server(
    transport: FakeTransport, endpoint: str = "https://revturbine.com/app", key: str = SECRET
) -> RevTurbineServer:
    return RevTurbineServer(endpoint=endpoint, api_key=key, transport=transport)


Call = Callable[[RevTurbineServer], Any]

CALLS: dict[str, tuple[Call, type[Exception], Any]] = {
    "create_client_session": (
        lambda server: server.create_client_session("user_123"),
        ClientSessionError,
        SESSION,
    ),
    "assign_seat_type": (
        lambda server: server.assign_seat_type("user_123", "admin"),
        SeatAssignmentError,
        STATE,
    ),
    "set_builtin_dimensions": (
        lambda server: server.set_builtin_dimensions("user_123", {"subscription_state": "paid"}),
        DimensionWriteError,
        STATE,
    ),
    "get_builtin_dimensions": (
        lambda server: server.get_builtin_dimensions("user_123"),
        BuiltinDimensionsError,
        RESOLVED,
    ),
}
EVERY_CALL = pytest.mark.parametrize("name", list(CALLS))


# --- create_client_session -------------------------------------------------


def test_create_client_session_posts_the_subject_and_returns_the_token() -> None:
    transport = FakeTransport(201, SESSION)
    session = make_server(transport, endpoint="https://revturbine.com/app/").create_client_session(
        "user_123"
    )

    # The generated ServerClientSession: the token and a timezone-aware time.
    assert isinstance(session, ClientSessionResult)
    assert isinstance(session, ServerClientSession)
    assert session.client_token == TOKEN
    assert session.expires_at == datetime(2026, 12, 31, 0, 5, tzinfo=timezone.utc)
    assert session.model_dump(mode="json") == {
        "client_token": TOKEN,
        "expires_at": "2026-12-31T00:05:00Z",
    }
    (request,) = transport.requests
    assert request.method == "POST"
    assert request.url == "https://revturbine.com/app/api/sdk/client-sessions"
    assert request.body == '{"subject":"user_123","capabilities":["context:read"]}'
    assert request.headers == {
        "Authorization": f"Bearer {SECRET}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        "X-Request-Id": request.request_id,
    }
    assert request.request_id


def test_create_client_session_sends_the_optional_fields_in_the_node_order() -> None:
    transport = FakeTransport(200, SESSION)
    make_server(transport).create_client_session(
        'u "1"\n',
        capabilities=["context:read", "café"],
        surface="billing",
        environment_id="staging",
    )
    assert transport.requests[0].body == (
        '{"subject":"u \\"1\\"\\n","environment_id":"staging","surface":"billing",'
        '"capabilities":["context:read","café"]}'
    )


def test_create_client_session_ignores_a_field_a_newer_control_plane_adds() -> None:
    transport = FakeTransport(200, {**SESSION, "tenant_id": "tenant_abc", "scope": {"a": 1}})
    session = make_server(transport).create_client_session("user_123", capabilities=[])
    assert session.client_token == TOKEN
    assert session.expires_at == datetime(2026, 12, 31, 0, 5, tzinfo=timezone.utc)
    assert set(session.model_dump()) == {"client_token", "expires_at"}
    # An empty list is sent as given, not replaced by the default.
    assert transport.requests[0].body == '{"subject":"user_123","capabilities":[]}'


def test_formatting_a_minted_session_never_prints_the_token() -> None:
    session = make_server(FakeTransport(201, SESSION)).create_client_session("user_123")
    for text in (repr(session), str(session), f"{session}", f"{session!r}", f"{[session]}"):
        assert TOKEN not in text
        assert "client_token" not in text
    assert repr(session).startswith("ClientSessionResult(expires_at=")
    # The token is still there to hand to the frontend.
    assert session.client_token == TOKEN
    assert session.model_dump()["client_token"] == TOKEN
    assert TOKEN in session.model_dump_json()
    assert TOKEN not in repr(session.model_copy())


def test_create_client_session_takes_the_generated_request_model() -> None:
    transport = FakeTransport(201, SESSION)
    server = make_server(transport)
    server.create_client_session(ServerClientSessionCreate(subject="user_123"))
    server.create_client_session(
        ServerClientSessionCreate.model_validate(
            {
                "capabilities": ["placements:read"],
                "surface": "billing",
                "environment_id": "staging",
                "subject": "user_123",
            }
        )
    )
    assert [request.body for request in transport.requests] == [
        '{"subject":"user_123","capabilities":["context:read"]}',
        '{"subject":"user_123","environment_id":"staging","surface":"billing",'
        '"capabilities":["placements:read"]}',
    ]
    assert CLIENT_SESSION_DEFAULT_CAPABILITIES == ("context:read",)


@pytest.mark.parametrize(
    "arguments",
    [
        # A blank subject: empty, white space, and what only JavaScript calls white space.
        {"subject": ""},
        {"subject": "   "},
        {"subject": "\t\n"},
        {"subject": "\ufeff"},
        {"subject": "\u2028\u3000"},
        # An environment name outside the generated pattern.
        {"subject": "u", "environment_id": "Production"},
        {"subject": "u", "environment_id": "p"},
        {"subject": "u", "environment_id": "prod env"},
        {"subject": "u", "environment_id": ""},
        {"subject": "u", "environment_id": "x" * 33},
        # A generated model given together with a keyword argument.
        {"subject": ServerClientSessionCreate(subject="u"), "surface": "billing"},
        # A generated model that was built without being checked.
        {"subject": ServerClientSessionCreate.model_construct(subject=" ")},
        {"subject": ServerClientSessionCreate.model_construct(subject="u", environment_id="NO")},
    ],
)
def test_a_mint_the_generated_request_refuses_is_refused_before_sending(
    arguments: dict[str, Any],
) -> None:
    transport = FakeTransport(200, SESSION)
    with pytest.raises(ClientSessionError) as caught:
        make_server(transport).create_client_session(**arguments)
    error = caught.value
    assert (error.status, error.code) == (None, "invalid_body")
    assert str(error) == "RevTurbine client-session mint failed (invalid_body)"
    assert error.__cause__ is None
    assert transport.requests == []


@pytest.mark.parametrize("status", [400, 401, 403, 422, 500])
def test_a_refused_mint_carries_the_status_and_no_code(status: int) -> None:
    transport = FakeTransport(status, {"code": "SOME_CODE", "message": "free text"})
    with pytest.raises(ClientSessionError) as caught:
        make_server(transport).create_client_session("user_123")
    error = caught.value
    assert (error.status, error.code) == (status, None)
    assert error.request_id == transport.requests[0].request_id
    assert str(error) == f"RevTurbine client-session mint failed (status {status})"
    assert not hasattr(error, "reason")


@pytest.mark.parametrize(
    "body",
    [
        None,
        [],
        "token",
        {"client_token": TOKEN},
        {"expires_at": SESSION["expires_at"]},
        {**SESSION, "expires_at": 5},
        {**SESSION, "expires_at": "soon"},
        {**SESSION, "expires_at": "2026-12-31T00:05:00"},
        {**SESSION, "client_token": 5},
        {**SESSION, "client_token": None},
        b"<html>",
    ],
)
def test_a_success_that_is_not_a_session_is_a_typed_error(body: Any) -> None:
    with pytest.raises(ClientSessionError) as caught:
        make_server(FakeTransport(200, body)).create_client_session("user_123")
    assert (caught.value.status, caught.value.code) == (200, "invalid_response")
    assert TOKEN not in str(caught.value)


@pytest.mark.parametrize(
    "arguments",
    [
        {"subject": 5},
        {"subject": "u", "environment_id": 5},
        {"subject": "u", "surface": 5},
        {"subject": "u", "capabilities": "context:read"},
        {"subject": "u", "capabilities": ["context:read", 5]},
        {"subject": "\ud800"},
    ],
)
def test_a_mint_input_that_is_not_text_is_refused_before_sending(
    arguments: dict[str, Any],
) -> None:
    transport = FakeTransport(200, SESSION)
    with pytest.raises(ClientSessionError) as caught:
        make_server(transport).create_client_session(**arguments)
    assert (caught.value.status, caught.value.code) == (None, "invalid_body")
    assert transport.requests == []


# --- assign_seat_type ------------------------------------------------------


def test_assign_seat_type_posts_the_user_and_handle_and_returns_the_state() -> None:
    transport = FakeTransport(200, STATE)
    state = make_server(transport).assign_seat_type("user_123", "admin")

    assert isinstance(state, ServerUserContextAssignment)
    assert state == TYPED_STATE
    (request,) = transport.requests
    assert (request.method, request.url) == (
        "POST",
        "https://revturbine.com/app/api/sdk/user-contexts",
    )
    assert request.body == '{"user_id":"user_123","seat_type_handle":"admin"}'
    assert request.bearer == SECRET


def test_assign_seat_type_none_clears_the_assignment() -> None:
    transport = FakeTransport(200, STATE)
    make_server(transport).assign_seat_type("user_123", None)
    assert transport.requests[0].body == '{"user_id":"user_123","seat_type_handle":null}'


def test_assign_seat_type_writes_dimensions_in_the_same_call() -> None:
    transport = FakeTransport(200, STATE)
    make_server(transport).assign_seat_type(
        "user_123",
        "admin",
        builtin_dimensions={"trial_type": "free", "buyer_role": None},
        override=True,
    )
    assert transport.requests[0].body == (
        '{"user_id":"user_123","seat_type_handle":"admin",'
        '"builtin_dimensions":{"trial_type":"free","buyer_role":null},"override":true}'
    )


def test_override_without_dimensions_is_not_sent() -> None:
    transport = FakeTransport(200, STATE)
    make_server(transport).assign_seat_type("user_123", "admin", override=True)
    assert transport.requests[0].body == '{"user_id":"user_123","seat_type_handle":"admin"}'


@pytest.mark.parametrize(
    ("status", "body", "reason", "code"),
    [
        (400, {"code": "INVALID_REQUEST"}, "invalid_request", "INVALID_REQUEST"),
        (401, {}, "unauthorized", None),
        (403, {"code": "SERVER_KEY_REQUIRED"}, "forbidden", "SERVER_KEY_REQUIRED"),
        (422, {"code": "UNKNOWN_SEAT_TYPE"}, "unknown_seat_type", "UNKNOWN_SEAT_TYPE"),
        (422, {}, "unknown_seat_type", None),
        (
            422,
            {"code": "UNKNOWN_DIMENSION_VALUE"},
            "unknown_dimension_value",
            "UNKNOWN_DIMENSION_VALUE",
        ),
        (404, b"<html>", "request_failed", None),
        (500, {"code": 7}, "request_failed", None),
    ],
)
def test_each_seat_refusal_has_a_typed_reason(
    status: int, body: Any, reason: str, code: str | None
) -> None:
    transport = FakeTransport(status, body)
    with pytest.raises(SeatAssignmentError) as caught:
        make_server(transport).assign_seat_type("user_123", "admin")
    error = caught.value
    assert (error.reason, error.status, error.code) == (reason, status, code)
    assert error.request_id == transport.requests[0].request_id
    assert str(error) == f"RevTurbine seat-type assignment failed (status {status})"


@pytest.mark.parametrize(
    ("arguments", "code"),
    [
        ((5, "admin"), "user_id_required"),
        (("user_123", 5), "invalid_body"),
    ],
)
def test_a_seat_input_that_is_not_text_is_refused_before_sending(
    arguments: tuple[Any, Any], code: str
) -> None:
    transport = FakeTransport(200, STATE)
    with pytest.raises(SeatAssignmentError) as caught:
        make_server(transport).assign_seat_type(*arguments)
    assert (caught.value.reason, caught.value.status, caught.value.code) == (
        "invalid_request",
        None,
        code,
    )
    assert transport.requests == []


# --- set_builtin_dimensions ------------------------------------------------


def test_set_builtin_dimensions_posts_the_values_unpinned_by_default() -> None:
    transport = FakeTransport(200, STATE)
    state = make_server(transport).set_builtin_dimensions(
        "user_123", {"subscription_state": "paid", "activity_level": None}
    )
    assert isinstance(state, ServerUserContextAssignment)
    assert state == TYPED_STATE
    (request,) = transport.requests
    assert (request.method, request.url) == (
        "POST",
        "https://revturbine.com/app/api/sdk/user-contexts",
    )
    assert request.body == (
        '{"user_id":"user_123",'
        '"builtin_dimensions":{"subscription_state":"paid","activity_level":null},'
        '"override":false}'
    )


def test_set_builtin_dimensions_pins_with_override_and_keeps_the_callers_order() -> None:
    transport = FakeTransport(200, STATE)
    make_server(transport).set_builtin_dimensions(
        "user_123", {"trial_type": "free", "billing_health": "past_due"}, override=True
    )
    assert transport.requests[0].body == (
        '{"user_id":"user_123",'
        '"builtin_dimensions":{"trial_type":"free","billing_health":"past_due"},'
        '"override":true}'
    )


def test_a_retired_email_type_is_sent_as_business_and_placed_last() -> None:
    transport = FakeTransport(200, STATE)
    make_server(transport).set_builtin_dimensions(
        "user_123", {"email_type": "unknown", "region": "emea"}
    )
    assert transport.requests[0].body == (
        '{"user_id":"user_123",'
        '"builtin_dimensions":{"region":"emea","email_type":"business"},"override":false}'
    )


def test_an_empty_dimensions_map_is_sent_for_the_control_plane_to_refuse() -> None:
    transport = FakeTransport(400, {"code": "INVALID_REQUEST"})
    with pytest.raises(DimensionWriteError) as caught:
        make_server(transport).set_builtin_dimensions("", {})
    assert transport.requests[0].body == '{"user_id":"","builtin_dimensions":{},"override":false}'
    assert caught.value.reason == "invalid_request"


@pytest.mark.parametrize(
    ("status", "body", "reason"),
    [
        (400, {}, "invalid_request"),
        (401, {}, "unauthorized"),
        (403, {}, "forbidden"),
        (422, {"code": "UNKNOWN_DIMENSION_VALUE"}, "unknown_dimension_value"),
        (422, {}, "unknown_dimension_value"),
        (409, {}, "request_failed"),
        (503, b"", "request_failed"),
    ],
)
def test_each_dimension_write_refusal_has_a_typed_reason(
    status: int, body: Any, reason: str
) -> None:
    with pytest.raises(DimensionWriteError) as caught:
        make_server(FakeTransport(status, body)).set_builtin_dimensions(
            "user_123", {"region": "emea"}
        )
    assert (caught.value.reason, caught.value.status) == (reason, status)
    assert str(caught.value) == f"RevTurbine built-in dimension write failed (status {status})"


@pytest.mark.parametrize(
    "dimensions", [None, ["region"], {"region": 5}, {5: "emea"}, {"region": "\ud800"}]
)
def test_dimensions_that_are_not_text_are_refused_before_sending(dimensions: Any) -> None:
    transport = FakeTransport(200, STATE)
    with pytest.raises(DimensionWriteError) as caught:
        make_server(transport).set_builtin_dimensions("user_123", dimensions)
    assert (caught.value.reason, caught.value.code) == ("invalid_request", "invalid_body")
    assert transport.requests == []


# --- get_builtin_dimensions ------------------------------------------------


def test_get_builtin_dimensions_gets_the_users_path_with_no_body() -> None:
    transport = FakeTransport(200, RESOLVED)
    resolved = make_server(
        transport, endpoint="https://revturbine.com/app/"
    ).get_builtin_dimensions("user_123")
    assert isinstance(resolved, ServerUserBuiltinDimensions)
    assert resolved == TYPED_RESOLVED
    (request,) = transport.requests
    assert request.method == "GET"
    assert request.url == (
        "https://revturbine.com/app/api/sdk/user-contexts/user_123/builtin-dimensions"
    )
    assert request.body == ""
    assert request.headers == {
        "Authorization": f"Bearer {SECRET}",
        "Accept": "application/json",
        "X-Request-Id": request.request_id,
    }


@pytest.mark.parametrize(
    ("user_id", "segment"),
    [
        ("org/7 user?x=1#y", "org%2F7%20user%3Fx%3D1%23y"),
        ("a+b@example.com", "a%2Bb%40example.com"),
        ("café😀", "caf%C3%A9%F0%9F%98%80"),
        ("-_.!~*'()", "-_.!~*'()"),
        ("100%", "100%25"),
        ("", ""),
    ],
)
def test_the_user_id_is_encoded_as_encode_uri_component_does(user_id: str, segment: str) -> None:
    transport = FakeTransport(200, RESOLVED)
    make_server(transport).get_builtin_dimensions(user_id)
    assert transport.requests[0].url == (
        f"https://revturbine.com/app/api/sdk/user-contexts/{segment}/builtin-dimensions"
    )


@pytest.mark.parametrize(
    ("user_id", "code"),
    [(".", "user_id_invalid"), ("..", "user_id_invalid"), (5, "user_id_required")],
)
def test_a_user_id_that_is_a_path_step_is_refused_before_sending(user_id: Any, code: str) -> None:
    transport = FakeTransport(200, RESOLVED)
    with pytest.raises(BuiltinDimensionsError) as caught:
        make_server(transport).get_builtin_dimensions(user_id)
    assert (caught.value.reason, caught.value.status, caught.value.code) == (
        "invalid_request",
        None,
        code,
    )
    assert transport.requests == []


def test_a_user_id_that_is_not_unicode_text_is_refused_before_sending() -> None:
    transport = FakeTransport(200, RESOLVED)
    with pytest.raises(BuiltinDimensionsError) as caught:
        make_server(transport).get_builtin_dimensions("\ud800")
    assert caught.value.code == "invalid_body"
    assert transport.requests == []


@pytest.mark.parametrize(
    ("status", "reason"),
    [
        (400, "invalid_request"),
        (401, "unauthorized"),
        (403, "forbidden"),
        (404, "request_failed"),
        (422, "request_failed"),
        (500, "request_failed"),
    ],
)
def test_each_dimension_read_refusal_has_a_typed_reason(status: int, reason: str) -> None:
    with pytest.raises(BuiltinDimensionsError) as caught:
        make_server(FakeTransport(status, {"code": "A_CODE"})).get_builtin_dimensions("user_123")
    assert (caught.value.reason, caught.value.status, caught.value.code) == (
        reason,
        status,
        "A_CODE",
    )
    assert str(caught.value) == f"RevTurbine built-in dimension read failed (status {status})"


@pytest.mark.parametrize(
    ("received", "read"),
    [
        (
            {"email_type": "unknown", "region": "europe"},
            {"region": "europe", "email_type": "business"},
        ),
        ({"email_type": "personal"}, {"email_type": "personal"}),
        ({"email_type": None, "region": "europe"}, {"region": "europe"}),
        ({"email_type": "work"}, {}),
        ({"region": "europe"}, {"region": "europe"}),
    ],
)
def test_a_received_email_type_is_read_as_the_node_sdk_reads_it(
    received: dict[str, Any], read: dict[str, Any]
) -> None:
    server = make_server(FakeTransport(200, {**RESOLVED, "builtin_dimensions": received}))
    assert sent_dimensions(server.get_builtin_dimensions("user_123")) == read
    server = make_server(FakeTransport(200, {**STATE, "builtin_dimensions": received}))
    assert sent_dimensions(server.assign_seat_type("user_123", "admin")) == read
    assert sent_dimensions(server.set_builtin_dimensions("user_123", {})) == read


@pytest.mark.parametrize(
    "answer",
    [
        {"user_id": "user_123", "builtin_dimensions": None},
        {**RESOLVED, "builtin_dimensions": {"region": "atlantis"}},
        {**RESOLVED, "resolved_at": "yesterday"},
    ],
)
def test_an_answer_that_is_not_the_generated_model_is_invalid_response(answer: Any) -> None:
    server = make_server(FakeTransport(200, answer))
    with pytest.raises(BuiltinDimensionsError) as caught:
        server.get_builtin_dimensions("user_123")
    assert (caught.value.reason, caught.value.status, caught.value.code) == (
        "request_failed",
        200,
        "invalid_response",
    )
    # The validation error, which quotes the answer, is not chained.
    assert caught.value.__cause__ is None and caught.value.__suppress_context__
    calls: tuple[
        tuple[Callable[[], object], type[SeatAssignmentError] | type[DimensionWriteError]], ...
    ] = (
        (lambda: server.assign_seat_type("user_123", "admin"), SeatAssignmentError),
        (
            lambda: server.set_builtin_dimensions("user_123", {"region": "europe"}),
            DimensionWriteError,
        ),
    )
    for call, error in calls:
        with pytest.raises(error) as refused:
            call()
        assert (refused.value.status, refused.value.code) == (200, "invalid_response")


def test_a_field_a_newer_control_plane_adds_is_ignored_at_the_root_and_nested() -> None:
    # The response models are open (Scaffold #832): an added field is not a refusal.
    resolved = {
        **RESOLVED,
        "added_later": True,
        "builtin_dimensions": {**RESOLVED["builtin_dimensions"], "added_dimension": "value"},
    }
    read = make_server(FakeTransport(200, resolved)).get_builtin_dimensions("user_123")
    assert read == TYPED_RESOLVED
    assert not hasattr(read, "added_later")
    assert not hasattr(read.builtin_dimensions, "added_dimension")

    state = {
        **STATE,
        "added_later": {"any": ["shape"]},
        "builtin_dimensions": {**STATE["builtin_dimensions"], "added_dimension": "value"},
    }
    server = make_server(FakeTransport(200, state))
    assert server.assign_seat_type("user_123", "admin") == TYPED_STATE
    assert server.set_builtin_dimensions("user_123", {"region": "europe"}) == TYPED_STATE


def test_the_generated_dimension_write_refuses_an_unknown_field() -> None:
    # Requests stay closed: the generated write refuses a field it does not name.
    with pytest.raises(ValidationError):
        ServerBuiltinDimensionsWrite.model_validate({"region": "europe", "added_later": "x"})


def test_a_generated_dimension_write_sends_what_was_set_in_the_models_order() -> None:
    transport = FakeTransport(200, STATE)
    server = make_server(transport)
    # Set out of order, with one cleared: sent in the generated model's field
    # order. The Rust crate sends the same bytes for the same generated write
    # (server-rust/tests/server_key_calls.rs).
    # Validated from plain values: the generated enum classes carry generator
    # names (`Region1`, `TrialType3`), so a typed caller writes the strings.
    write = ServerBuiltinDimensionsWrite.model_validate(
        {
            "region": "europe",
            "trial_type": "free_trial",
            "buyer_role": None,
            "activity_level": "high",
        }
    )
    server.set_builtin_dimensions("user_123", write, override=True)
    server.assign_seat_type("user_123", "admin", builtin_dimensions=write)
    server.set_builtin_dimensions("user_123", ServerBuiltinDimensionsWrite())
    dimensions = (
        '{"activity_level":"high","trial_type":"free_trial","buyer_role":null,"region":"europe"}'
    )
    assert [request.body for request in transport.requests] == [
        '{"user_id":"user_123","builtin_dimensions":' + dimensions + ',"override":true}',
        '{"user_id":"user_123","seat_type_handle":"admin","builtin_dimensions":'
        + dimensions
        + ',"override":false}',
        '{"user_id":"user_123","builtin_dimensions":{},"override":false}',
    ]


# --- every call ------------------------------------------------------------


@EVERY_CALL
def test_the_call_succeeds_against_its_own_answer(name: str) -> None:
    call, _, answer = CALLS[name]
    transport = FakeTransport(200, answer)
    call(make_server(transport))
    assert len(transport.requests) == 1


@EVERY_CALL
@pytest.mark.parametrize(
    "endpoint",
    ["http://revturbine.com/app", "https://", "https://user@revturbine.com", "revturbine.com"],
)
def test_a_server_key_is_only_sent_to_a_plain_https_endpoint(name: str, endpoint: str) -> None:
    call, error, answer = CALLS[name]
    transport = FakeTransport(200, answer)
    with pytest.raises(error) as caught:
        call(make_server(transport, endpoint=endpoint))
    assert (caught.value.status, caught.value.code) == (None, "endpoint_invalid")  # type: ignore[attr-defined]
    assert transport.requests == []


@EVERY_CALL
@pytest.mark.parametrize("key", ["", "rtk with space", "rtk_\n", "rtk_é"])
def test_a_malformed_server_key_is_refused_before_sending(name: str, key: str) -> None:
    call, error, answer = CALLS[name]
    transport = FakeTransport(200, answer)
    with pytest.raises(error) as caught:
        call(make_server(transport, key=key))
    assert (caught.value.status, caught.value.code) == (None, "credential_invalid")  # type: ignore[attr-defined]
    assert transport.requests == []


@EVERY_CALL
def test_a_transport_failure_is_typed_and_has_no_cause(name: str) -> None:
    call, error, _ = CALLS[name]
    transport = FakeTransport(raises=OSError(f"connect failed for Bearer {SECRET}"))
    with pytest.raises(error) as caught:
        call(make_server(transport))
    refused = caught.value
    assert (refused.status, refused.code) == (None, "transport_failed")  # type: ignore[attr-defined]
    assert getattr(refused, "reason", "request_failed") == "request_failed"
    assert refused.__cause__ is None and refused.__suppress_context__
    assert SECRET not in str(refused)


@EVERY_CALL
@pytest.mark.parametrize("body", [None, [], "text", 7, b"", b"<html>", b"\xff"])
def test_a_success_that_is_not_a_json_object_is_typed_not_a_crash(name: str, body: Any) -> None:
    call, error, _ = CALLS[name]
    with pytest.raises(error) as caught:
        call(make_server(FakeTransport(200, body)))
    refused = caught.value
    assert (refused.status, refused.code) == (200, "invalid_response")  # type: ignore[attr-defined]
    assert getattr(refused, "reason", "request_failed") == "request_failed"


@EVERY_CALL
def test_the_error_never_carries_the_key_or_the_free_text(name: str) -> None:
    call, error, _ = CALLS[name]
    transport = FakeTransport(403, {"code": "SERVER_KEY_REQUIRED", "message": "key rtk_… refused"})
    with pytest.raises(error) as caught:
        call(make_server(transport))
    shown = f"{caught.value!s} {caught.value!r} {vars(caught.value)}"
    assert SECRET not in shown
    assert "refused" not in shown
    assert SECRET not in repr(transport.requests[0])


# --- the built-in transport ------------------------------------------------


class _FakeHttpResponse:
    def __init__(self, status: int, body: bytes) -> None:
        self.status = status
        self._body = body

    def read(self, amount: int) -> bytes:
        return self._body[:amount]


class _FakeConnection:
    opened: list[_FakeConnection] = []
    answer = _FakeHttpResponse(200, json.dumps(RESOLVED).encode())

    def __init__(self, host: str, port: int | None = None, timeout: float | None = None) -> None:
        self.host, self.port, self.timeout = host, port, timeout
        self.sent: tuple[str, str, bytes | None, dict[str, str]] | None = None
        self.closed = False
        _FakeConnection.opened.append(self)

    def request(self, method: str, path: str, body: bytes | None, headers: dict[str, str]) -> None:
        self.sent = (method, path, body, headers)

    def getresponse(self) -> _FakeHttpResponse:
        return _FakeConnection.answer

    def close(self) -> None:
        self.closed = True


def test_the_built_in_transport_gets_without_a_body_or_content_type(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("revturbine.server.HTTPSConnection", _FakeConnection)
    monkeypatch.setattr(_FakeConnection, "opened", [])
    server = RevTurbineServer(endpoint="https://revturbine.com/app", api_key=SECRET)

    assert server.get_builtin_dimensions("org/7") == TYPED_RESOLVED

    (connection,) = _FakeConnection.opened
    assert connection.sent is not None
    method, path, body, headers = connection.sent
    assert (method, path) == ("GET", "/app/api/sdk/user-contexts/org%2F7/builtin-dimensions")
    assert body is None
    assert "Content-Type" not in headers
    assert headers["Authorization"] == f"Bearer {SECRET}"
    assert connection.closed
