"""ST-1818: ``RevTurbineServer.set_server_held_context``.

The customer's backend sends the plan, usage and approved custom traits it
holds for one user to ``POST /api/sdk/user-contexts`` with the server key. A
fake transport stands in for the control plane: no test opens a socket. The
bytes sent are the ones the Node and Rust server SDKs send
(``tests/parity/fixtures/server_held_context_request.json``).
"""

from __future__ import annotations

import json
import logging
import traceback
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest
from pydantic import ValidationError

from revturbine.server import (
    RevTurbineServer,
    ServerHeldContextError,
    ServerRequest,
    ServerResponse,
)
from revturbine.types import (
    ServerHeldContextUpsert,
    ServerHeldContextWrite,
    ServerHeldPlan,
    ServerHeldUsageEntry,
    ServerUserContextAssignment,
)

SECRET = "rtk_server_key_super_sensitive_value_do_not_leak"

STATE: dict[str, Any] = {
    "tenant_id": "tenant_abc",
    "user_id": "user_123",
    "updated_at": "2026-12-31T00:00:00.000Z",
    "seat_type_handle": None,
    "builtin_dimensions": {},
    "overrides": [],
}

FULL: dict[str, Any] = {
    "usage": {
        "ai_credits": {
            "unit": "credits",
            "entitlement_handle": "ai_credits",
            "limit": 1000,
            "amount": 420.5,
        },
        "9_seats": None,
        "10_seats": {"entitlement_handle": "10_seats", "unit": "seats", "amount": 3.0},
    },
    "plan": {"name": "Pro", "handle": "pro", "billing_period": "monthly"},
    "custom": {"onboarding_stage": "activated", "nps": 9, "churn_risk": False, "legacy_flag": None},
    "observed_at": datetime(2026, 12, 30, 8, 15, 30, 123999, tzinfo=timezone.utc),
}


class FakeTransport:
    def __init__(self, status: int = 200, body: Any = None, raises: Exception | None = None):
        self.status = status
        self.body = STATE if body is None else body
        self.raises = raises
        self.requests: list[ServerRequest] = []

    def __call__(self, request: ServerRequest) -> ServerResponse:
        self.requests.append(request)
        if self.raises is not None:
            raise self.raises
        raw = self.body if isinstance(self.body, bytes) else json.dumps(self.body).encode()
        return ServerResponse(self.status, raw)


def make_server(
    transport: FakeTransport, endpoint: str = "https://edge.example.com/"
) -> RevTurbineServer:
    return RevTurbineServer(endpoint=endpoint, api_key=SECRET, transport=transport)


def refusal(
    transport: FakeTransport, user_id: Any, context: Any, **kwargs: Any
) -> ServerHeldContextError:
    with pytest.raises(ServerHeldContextError) as caught:
        make_server(transport, **kwargs).set_server_held_context(user_id, context)
    return caught.value


def test_posts_the_canonical_body_with_the_server_key_and_returns_the_state() -> None:
    transport = FakeTransport()
    result = make_server(transport).set_server_held_context("user_123", FULL)

    assert isinstance(result, ServerUserContextAssignment)
    assert result == ServerUserContextAssignment.model_validate(STATE)
    assert (result.tenant_id, result.user_id, result.seat_type_handle) == (
        "tenant_abc",
        "user_123",
        None,
    )
    (request,) = transport.requests
    assert request.url == "https://edge.example.com/api/sdk/user-contexts"
    assert request.headers == {
        "Authorization": f"Bearer {SECRET}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        "X-Request-Id": request.request_id,
    }
    assert request.request_id
    # Byte for byte the body the Node test expects for the same values: keys in
    # UTF-16 code-unit order, JavaScript number text (3.0 is 3), milliseconds.
    assert request.body == (
        '{"custom":{"churn_risk":false,"legacy_flag":null,"nps":9,"onboarding_stage":"activated"},'
        '"observed_at":"2026-12-30T08:15:30.123Z",'
        '"plan":{"billing_period":"monthly","handle":"pro","name":"Pro"},'
        '"usage":{"10_seats":{"amount":3,"entitlement_handle":"10_seats","unit":"seats"},'
        '"9_seats":null,'
        '"ai_credits":{"amount":420.5,"entitlement_handle":"ai_credits","limit":1000,"unit":"credits"}},'
        '"user_id":"user_123"}'
    )


def test_the_generated_write_sends_the_same_bytes_as_the_mapping() -> None:
    typed = ServerHeldContextWrite(
        usage={
            "ai_credits": ServerHeldUsageEntry(
                unit="credits", entitlement_handle="ai_credits", limit=1000, amount=420.5
            ),
            "9_seats": None,
            "10_seats": ServerHeldUsageEntry(entitlement_handle="10_seats", unit="seats", amount=3),
        },
        plan=ServerHeldPlan.model_validate(
            {"name": "Pro", "handle": "pro", "billing_period": "monthly"}
        ),
        custom={
            "onboarding_stage": "activated",
            "nps": 9,
            "churn_risk": False,
            "legacy_flag": None,
        },
        observed_at=FULL["observed_at"],
    )
    from_model, from_mapping = FakeTransport(), FakeTransport()
    make_server(from_model).set_server_held_context("user_123", typed)
    make_server(from_mapping).set_server_held_context("user_123", FULL)
    assert from_model.requests[0].body == from_mapping.requests[0].body


def test_a_generated_write_sets_only_what_was_set_and_none_clears_the_plan() -> None:
    transport = FakeTransport()
    server = make_server(transport)
    server.set_server_held_context("user_123", ServerHeldContextWrite(plan=None))
    server.set_server_held_context(
        "user_123", ServerHeldContextWrite(custom={"nps": None}, usage={})
    )
    assert [request.body for request in transport.requests] == [
        '{"plan":null,"user_id":"user_123"}',
        '{"custom":{"nps":null},"user_id":"user_123"}',
    ]
    # A write that sets nothing names no value, as an empty mapping does.
    assert refusal(transport, "user_123", ServerHeldContextWrite()).code == "empty_write"
    assert (
        refusal(
            transport,
            "user_123",
            ServerHeldContextWrite(observed_at=datetime(2026, 12, 30, tzinfo=timezone.utc)),
        ).code
        == "empty_write"
    )
    assert len(transport.requests) == 2


def test_a_generated_write_built_without_validation_is_still_checked() -> None:
    transport = FakeTransport()
    naive = ServerHeldContextWrite.model_construct(plan=None, observed_at=datetime(2026, 12, 30))
    assert refusal(transport, "user_123", naive).code == "observed_at_invalid"
    not_a_number = ServerHeldContextWrite(custom={"nps": float("nan")})
    assert refusal(transport, "user_123", not_a_number).code == "invalid_number"
    assert transport.requests == []


@pytest.mark.parametrize(
    "context",
    [
        {"usage": {"AI Credits": None}},
        {"custom": {"Onboarding-Stage": "x"}},
        {"custom": {"note": "x" * 501}},
        {"plan": {"handle": "pro"}},
        {"plan": {"handle": "", "name": "Pro"}},
        {"plan": {"handle": "pro", "name": "Pro", "billing_period": "weekly"}},
        {"plan": {"handle": "pro", "name": "Pro", "seats": 3}},
        {"usage": {"ai_credits": {"entitlement_handle": "ai_credits", "unit": "c", "amount": -1}}},
    ],
)
def test_a_mapping_the_generated_model_refuses_is_refused_before_sending(context: Any) -> None:
    transport = FakeTransport()
    error = refusal(transport, "user_123", context)
    assert transport.requests == []
    assert (error.status, error.reason, error.code) == (None, "invalid_request", "invalid_body")
    # The validation error, which quotes the values, is not chained.
    assert error.__cause__ is None and error.__suppress_context__


@pytest.mark.parametrize(
    "state",
    [
        {**STATE, "builtin_dimensions": {"region": "atlantis"}},
        {**STATE, "overrides": ["seat_type"]},
        {**STATE, "updated_at": "yesterday"},
        {key: value for key, value in STATE.items() if key != "overrides"},
    ],
)
def test_a_success_that_is_not_the_generated_state_is_invalid_response(state: Any) -> None:
    error = refusal(FakeTransport(200, state), "user_123", {"plan": None})
    assert (error.status, error.code, error.reason) == (200, "invalid_response", "request_failed")
    assert error.__cause__ is None and error.__suppress_context__


def test_a_field_a_newer_control_plane_adds_is_ignored_at_the_root_and_nested() -> None:
    # The response model is open (Scaffold #832): an added field is not a refusal.
    state = {
        **STATE,
        "added_later": {"any": ["shape"]},
        "builtin_dimensions": {"region": "europe", "added_dimension": "value"},
    }
    result = make_server(FakeTransport(200, state)).set_server_held_context(
        "user_123", {"plan": None}
    )
    assert result == ServerUserContextAssignment.model_validate(
        {**STATE, "builtin_dimensions": {"region": "europe"}}
    )
    assert not hasattr(result, "added_later")
    assert not hasattr(result.builtin_dimensions, "added_dimension")


def test_the_request_models_refuse_an_unknown_field() -> None:
    # Requests stay closed: the generated models refuse a field they do not name.
    with pytest.raises(ValidationError):
        ServerHeldContextWrite.model_validate({"plan": None, "added_later": 1})
    with pytest.raises(ValidationError):
        ServerHeldContextUpsert.model_validate(
            {"user_id": "user_123", "plan": None, "added_later": 1}
        )
    # Nested, through the call: nothing is sent.
    transport = FakeTransport()
    nested = {"plan": {"handle": "pro", "name": "Pro", "added_later": 1}}
    error = refusal(transport, "user_123", nested)
    assert (error.status, error.code, error.reason) == (None, "invalid_body", "invalid_request")
    assert transport.requests == []


def test_the_body_sent_is_a_generated_upsert() -> None:
    transport = FakeTransport()
    make_server(transport).set_server_held_context("user_123", FULL)
    sent = json.loads(transport.requests[0].body)
    upsert = ServerHeldContextUpsert.model_validate(sent)
    assert upsert.user_id == "user_123"
    assert upsert.model_fields_set == {"user_id", "plan", "usage", "custom", "observed_at"}
    assert sent["observed_at"] == "2026-12-30T08:15:30.123Z"


def test_observed_at_is_the_one_hand_written_value_of_the_body() -> None:
    # The wire text is JavaScript's `toISOString`, always milliseconds. The
    # generated model's own serializer writes a whole second without them.
    at = datetime(2026, 12, 29, 11, 0, 0, tzinfo=timezone.utc)
    transport = FakeTransport()
    make_server(transport).set_server_held_context("user_123", {"plan": None, "observed_at": at})
    assert transport.requests[0].body == (
        '{"observed_at":"2026-12-29T11:00:00.000Z","plan":null,"user_id":"user_123"}'
    )
    generated = ServerHeldContextUpsert(user_id="user_123", plan=None, observed_at=at)
    assert generated.model_dump(mode="json")["observed_at"] == "2026-12-29T11:00:00Z"


def test_sends_only_what_the_call_names() -> None:
    transport = FakeTransport()
    make_server(transport).set_server_held_context(
        "user_123", {"custom": {"onboarding_stage": "activated"}}
    )
    assert (
        transport.requests[0].body
        == '{"custom":{"onboarding_stage":"activated"},"user_id":"user_123"}'
    )


def test_none_clears_the_plan_one_usage_entry_or_one_trait() -> None:
    transport = FakeTransport()
    make_server(transport).set_server_held_context(
        "user_123", {"plan": None, "usage": {"ai_credits": None}, "custom": {"nps": None}}
    )
    assert transport.requests[0].body == (
        '{"custom":{"nps":null},"plan":null,"usage":{"ai_credits":null},"user_id":"user_123"}'
    )


def test_an_empty_usage_or_custom_map_names_nothing() -> None:
    transport = FakeTransport()
    make_server(transport).set_server_held_context(
        "user_123", {"plan": None, "usage": {}, "custom": {}}
    )
    assert transport.requests[0].body == '{"plan":null,"user_id":"user_123"}'


def test_observed_at_is_sent_in_utc_with_milliseconds() -> None:
    transport = FakeTransport()
    plus_two = timezone(timedelta(hours=2))
    make_server(transport).set_server_held_context(
        "user_123",
        {"plan": None, "observed_at": datetime(2026, 12, 30, 10, 15, 30, tzinfo=plus_two)},
    )
    assert transport.requests[0].body == (
        '{"observed_at":"2026-12-30T08:15:30.000Z","plan":null,"user_id":"user_123"}'
    )


def test_one_trailing_slash_and_a_path_prefix_are_kept_in_the_url() -> None:
    transport = FakeTransport()
    make_server(transport, endpoint="https://revturbine.com/app").set_server_held_context(
        "user_123", {"plan": None}
    )
    assert transport.requests[0].url == "https://revturbine.com/app/api/sdk/user-contexts"


@pytest.mark.parametrize(
    ("user_id", "context", "code"),
    [
        ("  ", {"plan": None}, "user_id_required"),
        (None, {"plan": None}, "user_id_required"),
        ("user_123", {}, "empty_write"),
        ("user_123", {"observed_at": datetime(2026, 12, 30, tzinfo=timezone.utc)}, "empty_write"),
        ("user_123", {"usage": {}, "custom": {}}, "empty_write"),
        ("user_123", {"plan": None, "observedAt": "x"}, "unknown_field"),
        ("user_123", {"plan": None, "seat_type_handle": "admin"}, "unknown_field"),
        ("user_123", {"plan": None, "observed_at": datetime(2026, 12, 30)}, "observed_at_invalid"),
        ("user_123", {"plan": None, "observed_at": "2026-12-30T08:15:30Z"}, "observed_at_invalid"),
        ("user_123", {"custom": {"nps": float("nan")}}, "invalid_number"),
        (
            "user_123",
            {
                "usage": {
                    "ai_credits": {
                        "entitlement_handle": "ai_credits",
                        "unit": "credits",
                        "amount": float("inf"),
                    }
                }
            },
            "invalid_number",
        ),
        ("user_123", {"custom": {"nps": 2**53 + 1}}, "invalid_body"),
        ("user_123", {"custom": {"nps": {1, 2}}}, "invalid_body"),
        ("user_123", {"usage": ["ai_credits"]}, "invalid_body"),
    ],
)
def test_invalid_input_is_refused_before_anything_is_sent(
    user_id: Any, context: Any, code: str
) -> None:
    transport = FakeTransport()
    error = refusal(transport, user_id, context)
    assert transport.requests == []
    assert (error.status, error.reason, error.code) == (None, "invalid_request", code)
    assert error.request_id


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://edge.example.com",
        "https://",
        "https:///app",
        "https://user@edge.example.com",
        "https://edge.example.com/?a=1",
        "edge.example.com",
        "https://edge.example.com/a b",
    ],
)
def test_a_server_key_is_only_sent_to_a_plain_https_endpoint(endpoint: str) -> None:
    transport = FakeTransport()
    error = refusal(transport, "user_123", {"plan": None}, endpoint=endpoint)
    assert transport.requests == []
    assert (error.reason, error.code) == ("invalid_request", "endpoint_invalid")


@pytest.mark.parametrize("key", ["", "rtk with space", "rtk_\n"])
def test_a_malformed_server_key_is_refused_before_sending(key: str) -> None:
    transport = FakeTransport()
    server = RevTurbineServer(endpoint="https://edge.example.com", api_key=key, transport=transport)
    with pytest.raises(ServerHeldContextError) as caught:
        server.set_server_held_context("user_123", {"plan": None})
    assert transport.requests == []
    assert caught.value.code == "credential_invalid"


@pytest.mark.parametrize(
    ("status", "code", "reason"),
    [
        (400, "INVALID_BODY", "invalid_request"),
        (401, "UNAUTHORIZED", "unauthorized"),
        (403, "SERVER_TOKEN_REQUIRED", "forbidden"),
        (409, "SERVER_HELD_WRITE_CONFLICT", "conflict"),
        (409, "SOMETHING_ELSE", "request_failed"),
        (422, "OBSERVED_AT_IN_FUTURE", "observed_at_in_future"),
        (422, "UNKNOWN_ENTITLEMENT", "unknown_entitlement"),
        (422, "UNAPPROVED_TRAIT", "unapproved_trait"),
        (422, "INVALID_BODY", "invalid_request"),
        (500, "INTERNAL", "request_failed"),
    ],
)
def test_each_refusal_of_the_control_plane_has_a_typed_reason(
    status: int, code: str, reason: str
) -> None:
    transport = FakeTransport(status, {"error": "x", "code": code, "request_id": "r"})
    error = refusal(transport, "user_123", FULL)
    assert (error.status, error.code, error.reason) == (status, code, reason)


def test_the_error_never_carries_the_key_the_values_or_the_free_text() -> None:
    transport = FakeTransport(
        422, {"error": f"echo {SECRET} activated", "code": "UNAPPROVED_TRAIT"}
    )
    error = refusal(transport, "user_123", FULL)
    dump = " ".join(
        [str(error), repr(error), repr(error.__dict__), "".join(traceback.format_exception(error))]
    )
    assert SECRET not in dump
    assert "activated" not in dump
    assert error.request_id == transport.requests[0].request_id


def test_a_code_that_is_not_machine_shaped_and_a_non_json_body_surface_no_code() -> None:
    free_text = FakeTransport(422, {"error": "x", "code": f"leak {SECRET}"})
    assert refusal(free_text, "user_123", FULL).code is None
    html = FakeTransport(502, b"<html>bad gateway</html>")
    error = refusal(html, "user_123", FULL)
    assert (error.code, error.reason) == (None, "request_failed")


def test_a_transport_failure_is_request_failed_with_no_cause() -> None:
    transport = FakeTransport(raises=OSError(f"connect failed for Bearer {SECRET}"))
    error = refusal(transport, "user_123", FULL)
    assert (error.status, error.code, error.reason) == (None, "transport_failed", "request_failed")
    assert error.__cause__ is None and error.__suppress_context__
    assert SECRET not in "".join(traceback.format_exception(error))


def test_a_success_that_is_not_a_json_object_is_request_failed() -> None:
    error = refusal(FakeTransport(200, b"[]"), "user_123", FULL)
    assert (error.status, error.code, error.reason) == (200, "invalid_response", "request_failed")


def test_a_stored_retired_email_type_reads_as_business() -> None:
    transport = FakeTransport(
        200, {**STATE, "builtin_dimensions": {"email_type": "unknown", "region": "europe"}}
    )
    result = make_server(transport).set_server_held_context("user_123", {"plan": None})
    assert result.builtin_dimensions.model_dump(mode="json", exclude_unset=True) == {
        "email_type": "business",
        "region": "europe",
    }


def test_the_key_is_in_no_repr_and_nothing_is_logged(caplog: pytest.LogCaptureFixture) -> None:
    transport = FakeTransport()
    server = make_server(transport)
    with caplog.at_level(logging.DEBUG):
        server.set_server_held_context("user_123", FULL)
    assert caplog.records == []
    assert SECRET not in repr(server)
    assert SECRET not in repr(transport.requests[0])
    assert "activated" not in repr(transport.requests[0])


class _FakeHttpResponse:
    def __init__(self, status: int, body: bytes) -> None:
        self.status = status
        self._body = body

    def read(self, amount: int) -> bytes:
        return self._body[:amount]


class _FakeConnection:
    opened: list[_FakeConnection] = []
    answer = _FakeHttpResponse(200, json.dumps(STATE).encode())

    def __init__(self, host: str, port: int | None = None, timeout: float | None = None) -> None:
        self.host, self.port, self.timeout = host, port, timeout
        self.sent: tuple[str, str, bytes, dict[str, str]] | None = None
        self.closed = False
        _FakeConnection.opened.append(self)

    def request(self, method: str, path: str, body: bytes, headers: dict[str, str]) -> None:
        self.sent = (method, path, body, headers)

    def getresponse(self) -> _FakeHttpResponse:
        return _FakeConnection.answer

    def close(self) -> None:
        self.closed = True


def test_the_built_in_transport_posts_once_over_https_and_closes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("revturbine.server.HTTPSConnection", _FakeConnection)
    monkeypatch.setattr(_FakeConnection, "opened", [])
    server = RevTurbineServer(endpoint="https://revturbine.com:8443/app/", api_key=SECRET)

    assert server.set_server_held_context(
        "user_123", {"plan": None}
    ) == ServerUserContextAssignment.model_validate(STATE)

    (connection,) = _FakeConnection.opened
    assert (connection.host, connection.port, connection.timeout) == ("revturbine.com", 8443, 10)
    assert connection.sent is not None
    method, path, body, headers = connection.sent
    assert (method, path) == ("POST", "/app/api/sdk/user-contexts")
    assert body == b'{"plan":null,"user_id":"user_123"}'
    assert headers["Authorization"] == f"Bearer {SECRET}"
    assert headers["Content-Type"] == "application/json"
    assert connection.closed


def test_the_built_in_transport_refuses_an_oversized_answer(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("revturbine.server.HTTPSConnection", _FakeConnection)
    monkeypatch.setattr(_FakeConnection, "opened", [])
    monkeypatch.setattr(_FakeConnection, "answer", _FakeHttpResponse(200, b"x" * (1024 * 1024 + 1)))
    server = RevTurbineServer(endpoint="https://revturbine.com/app", api_key=SECRET)
    with pytest.raises(ServerHeldContextError) as caught:
        server.set_server_held_context("user_123", {"plan": None})
    assert (caught.value.status, caught.value.code) == (None, "transport_failed")
    assert _FakeConnection.opened[0].closed
