"""A retained session observes invalidation and the latest refresh generation."""

from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest

from revturbine.config import Playbook
from revturbine.delivery import (
    DeliveryError,
    DeliveryInfo,
    DeliveryRequest,
    DeliveryScope,
    DeliverySession,
    ScopedUserContext,
)


def test_stale_refresh_cannot_restore_an_invalidated_evaluator() -> None:
    scope = DeliveryScope("one", "staging")
    context = ScopedUserContext(scope, {"tenant_id": "one", "user_id": "user"})
    info = DeliveryInfo(scope, "draft", "draft", "draft-one", "a" * 64)
    artifact: Playbook = {
        "artifact_type": "playbook",
        "format_version": "1.0.0",
        "tenant_id": "one",
        "environment_id": "staging",
        "plans": [],
        "entitlements": [],
        "entitlement_rules": [],
        "segments": [],
        "content_ui_paths": [],
    }
    entered, resume = Event(), Event()
    calls = 0

    def load() -> tuple[Playbook, DeliveryInfo]:
        nonlocal calls
        calls += 1
        if calls == 2:
            entered.set()
            assert resume.wait(timeout=5)
        if calls == 3:
            raise DeliveryError("draft_invalid")
        return artifact, info

    session = DeliverySession(load)
    session.refresh(scoped_context=context)
    can = session.can
    assert can("feature")["allowed"] is False
    with ThreadPoolExecutor(max_workers=1) as pool:
        slower = pool.submit(session.refresh, scoped_context=context)
        try:
            assert entered.wait(timeout=5)
            with pytest.raises(DeliveryError, match="playbook_unavailable"):
                can("feature")
            with pytest.raises(DeliveryError, match="draft_invalid"):
                session.refresh(scoped_context=context)
        finally:
            resume.set()
        with pytest.raises(DeliveryError, match="refresh_superseded"):
            slower.result()
    with pytest.raises(DeliveryError, match="playbook_unavailable"):
        can("feature")
    assert session.refresh(scoped_context=context) == info
    assert can("feature")["allowed"] is False


def test_portable_file_shared_cases_preserve_authored_graph() -> None:
    import json
    from pathlib import Path

    from revturbine._delivery_file import prepare_local

    fixture_text = (
        Path(__file__).resolve().parents[2] / "tests/parity/portable-file/price-links.json"
    ).read_text()
    fixture = json.loads(fixture_text)
    for case in fixture["expected"]:
        projected = prepare_local(fixture["file"], case["environment"])
        assert "environments" not in projected
        assert projected["environment_id"] == case["environment"]
        assert projected["plan_variations"][0]["stripe_price_id"] == case["plan_price"]
        assert projected["addon_variations"][0]["stripe_price_id"] == case["addon_price"]
        assert len(projected["extension_rules"]) == case["extension_count"]
    assert fixture == json.loads(fixture_text)


@pytest.mark.parametrize("source", ["draft", "released"])
def test_connected_adapter_accepts_canonical_producer_bytes_and_protects_scope(source: str) -> None:
    from hashlib import sha256
    from pathlib import Path

    from revturbine.delivery import ConnectedDelivery, DeliveryResponse, init_revturbine

    context = ScopedUserContext(
        DeliveryScope("tenant_one", "sandbox"), {"tenant_id": "tenant_one", "user_id": "user"}
    )
    body = (
        Path(__file__).resolve().parents[2] / f"tests/parity/delivery-source/{source}.json"
    ).read_bytes()
    source_metadata = (
        ("x-rt-draft-id", "draft_one")
        if source == "draft"
        else ("x-rt-playbook-reason", "no_active_draft")
    )
    headers = (
        ("x-bundle-sha256", sha256(body).hexdigest()),
        ("x-rt-playbook-source", source),
        ("x-rt-environment-id", "sandbox"),
        source_metadata,
    )

    def load(request: DeliveryRequest) -> DeliveryResponse:
        assert request.path == "/api/sdk/config?environment_id=sandbox&playbook=draft"
        return DeliveryResponse(200, headers, body)

    session = init_revturbine(
        delivery=ConnectedDelivery("https://example.invalid", "test-fake", "sandbox", "draft"),
        scoped_context=context,
        transport=load,
    )
    assert session.delivery_info().actual_source == source
    assert session.delivery_info().content_sha256 == sha256(body).hexdigest()
    with pytest.raises(DeliveryError, match="user_context_identity_mismatch"):
        session.refresh(
            scoped_context=ScopedUserContext(
                DeliveryScope("tenant_one", "production"), context.context
            )
        )
    with pytest.raises(DeliveryError, match="playbook_unavailable"):
        session.get_eligible_plans()


def test_draft_invalid_preserves_bounded_native_findings() -> None:
    import json
    from pathlib import Path

    from revturbine._delivery_payload import admit_response
    from revturbine.delivery import ConnectedDelivery, DeliveryResponse

    payload = json.loads(
        (
            Path(__file__).resolve().parents[2] / "tests/parity/delivery-source/invalid.json"
        ).read_text()
    )
    request = ConnectedDelivery("https://example.invalid", "test-only", "sandbox", "draft")

    def refusal(body: object) -> DeliveryError:
        response = DeliveryResponse(422, (), json.dumps(body).encode())
        with pytest.raises(DeliveryError) as caught:
            admit_response(response, request)
        return caught.value

    error = refusal(payload)
    assert (error.code, error.status, error.requested_environment, error.request_id) == (
        "draft_invalid",
        422,
        "sandbox",
        "req_fixture",
    )
    assert error.findings[0].targetRef.path == ["plans", 0, "prices"]
    invalid_rows: tuple[object, ...] = (None, [{}], payload["findings"] * 257)
    for rows in invalid_rows:
        malformed = refusal({**payload, "findings": rows})
        assert malformed.code == "draft_delivery_invalid_response"
        assert malformed.findings == ()
