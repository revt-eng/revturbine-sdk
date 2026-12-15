"""Tests for ``revturbine.core.runtime.local_runtime``.

Covers the ``LocalRuntime`` composition (TASK-6): a placement decision
served entirely in-process against a hand-built Playbook with
zero network calls, storage/provider/identity wiring, and the
*deferred-leaf contract* — the segments/targeting/token methods whose
helpers are not ported MUST raise ``NotImplementedError`` naming the
scope boundary (out of headless-server scope — plan 33 REQ-14 non-goal)
rather than silently mis-deciding.
The entitlement-config fallback is no longer deferred — plan 33
TASK-13 wired the ported evaluator; it is asserted here instead.

Expected behavior traced from
revturbine-scaffold/src/core/runtime/local-runtime.ts and the engine
semantics asserted in tests/decisions/test_engine.py.
"""

from __future__ import annotations

from typing import Any

import pytest

from revturbine.core.decisions.types import (
    PlacementDecision,
    PlacementDecisionInput,
    PlacementRecord,
)
from revturbine.core.runtime import LocalRuntime
from revturbine.core.state import InMemoryStorage, InteractionTracker

EXPORTED_CONFIG: dict[str, Any] = {"placements": []}


def _stub_resolver_visible(
    input_data: PlacementDecisionInput,
    placement: PlacementRecord | None,
    context: dict[str, Any],
) -> PlacementDecision:
    """A resolver that always returns a visible decision — isolates the
    LocalRuntime wiring from the static-resolver candidate logic
    (TASK-5's tested surface). Mirrors test_engine.py's stub.
    """
    return PlacementDecision(
        placement_id=input_data["placement_id"],
        request_id="resolver-rid",
        visible=True,
        decision_source="computed",
        reason_codes=[],
        output={
            "output_id": "out_1",
            "surface": {"type": "banner"},
            "content": {"header": "Upgrade!"},
        },
        content={
            "header": "Upgrade!",
            "body": "",
            "cta_label": "Go",
            "title": "Upgrade!",
            "cta": "Go",
        },
    )


def _make_runtime(**overrides: Any) -> LocalRuntime:
    kwargs: dict[str, Any] = {
        "tenant_id": "tenant_abc",
        "user_id": "u1",
        "playbook": EXPORTED_CONFIG,
        "providers": [],
    }
    kwargs.update(overrides)
    return LocalRuntime(**kwargs)


class TestLocalPlacementDecision:
    def test_serves_visible_decision_locally(self) -> None:
        runtime = _make_runtime(custom_resolver=_stub_resolver_visible)
        decision = runtime.get_placement_decision({"placement_id": "p1", "user_id": "u1"})
        assert decision["visible"] is True
        assert decision["placement_id"] == "p1"
        assert decision["content"]["header"] == "Upgrade!"

    def test_default_static_resolver_built_from_playbook(self) -> None:
        # No custom resolver → _build_placement_resolver derives the
        # static resolver from playbook["placements"]. An unknown
        # placement yields a structured invisible decision — proof the
        # default path constructs and decides with no error / no network.
        runtime = _make_runtime()
        decision = runtime.get_placement_decision(
            {"placement_id": "not_in_config", "user_id": "u1"}
        )
        assert decision["visible"] is False
        assert decision["placement_id"] == "not_in_config"

    def test_custom_resolver_takes_precedence_over_config(self) -> None:
        runtime = _make_runtime(
            playbook={"placements": [{"placement_id": "p1"}]},
            custom_resolver=_stub_resolver_visible,
        )
        decision = runtime.get_placement_decision({"placement_id": "p1", "user_id": "u1"})
        assert decision["visible"] is True

    def test_batch_decisions_preserve_order(self) -> None:
        runtime = _make_runtime(custom_resolver=_stub_resolver_visible)
        decisions = runtime.get_placement_decisions(
            [
                {"placement_id": "a", "user_id": "u1"},
                {"placement_id": "b", "user_id": "u1"},
            ]
        )
        assert [d["placement_id"] for d in decisions] == ["a", "b"]


SLOT_CONFIG: dict[str, Any] = {
    "placements": [],
    "placement_slots": [
        {
            "id": "slot_banner",
            "surface_type": "banner",
            "placement_handle": "banner_h",
            "template": "banner_placement",
        },
        {
            "id": "slot_modal",
            "surface_type": "modal",
            "placement_handle": "modal_h",
        },
    ],
}


class TestGetPlacementBySlot:
    """Surface-keyed ``get_placement`` (plan 147 TASK-16): the slot record is
    resolved from the config's ``placement_slots`` registry and fed to the
    same resolver pipeline. Mirrors local-runtime.ts getPlacement /
    slotRecordForConfig — snake_case config keys per the parity harness bridge.
    """

    def test_slot_record_derived_by_slot_id(self) -> None:
        runtime = _make_runtime(playbook=SLOT_CONFIG)
        record = runtime._slot_record_for_config({"slot_id": "slot_banner"})
        assert record is not None
        assert record["placement_id"] == "slot_banner"
        assert record["name"] == "banner_h"
        assert record["route"] == ""
        assert record["metadata"] == {
            "surface_slot_id": "slot_banner",
            "surface_type": "banner",
            "surface_template_ids": ["banner_placement"],
        }

    def test_slot_record_by_canonical_component_type(self) -> None:
        runtime = _make_runtime(playbook=SLOT_CONFIG)
        record = runtime._slot_record_for_config({"component_type": "modal"})
        assert record is not None
        assert record["placement_id"] == "slot_modal"

    def test_slot_record_keeps_surface_type_alias(self) -> None:
        runtime = _make_runtime(playbook=SLOT_CONFIG)
        record = runtime._slot_record_for_config({"surface_type": "modal"})
        assert record is not None
        assert record["placement_id"] == "slot_modal"
        # Slot carries no ``template`` → empty surface_template_ids.
        assert record["metadata"]["surface_template_ids"] == []

    def test_component_type_precedes_surface_type_alias(self) -> None:
        runtime = _make_runtime(playbook=SLOT_CONFIG)
        record = runtime._slot_record_for_config(
            {"component_type": "banner", "surface_type": "modal"}
        )
        assert record is not None
        assert record["placement_id"] == "slot_banner"

    def test_slot_record_none_when_no_match(self) -> None:
        runtime = _make_runtime(playbook=SLOT_CONFIG)
        assert runtime._slot_record_for_config({"slot_id": "nope"}) is None
        assert runtime._slot_record_for_config({"surface_type": "toast"}) is None
        assert runtime._slot_record_for_config({}) is None

    def test_slot_record_fixed_only_and_entitlement_metadata(self) -> None:
        runtime = _make_runtime(playbook=SLOT_CONFIG)
        record = runtime._slot_record_for_config(
            {
                "slot_id": "slot_banner",
                "fixed_only": True,
                "entitlement_handle": "core_credits",
            }
        )
        assert record is not None
        # Snake_case metadata keys so the resolver's ``meta.get`` reads match
        # (the TS record's lone camelCase key ``fixedOnly`` is ``fixed_only``).
        assert record["metadata"]["fixed_only"] is True
        assert record["metadata"]["entitlement_handle"] == "core_credits"

    def test_slot_record_placement_handle_override(self) -> None:
        runtime = _make_runtime(playbook=SLOT_CONFIG)
        record = runtime._slot_record_for_config(
            {"slot_id": "slot_banner", "placement_handle": "override_h"}
        )
        assert record is not None
        assert record["name"] == "override_h"

    def test_slot_record_without_placement_handle_named_by_slot_id(self) -> None:
        # ST-9990: a slot reference may name no placement; the record is then
        # named by the slot id, as the web SDK does.
        playbook = {
            "placements": [],
            "placement_slots": [
                {"id": "slot_bare", "surface_type": "banner", "template": "banner_placement"},
                {"id": "slot_empty", "surface_type": "modal", "placement_handle": ""},
            ],
        }
        runtime = _make_runtime(playbook=playbook)
        bare = runtime._slot_record_for_config({"slot_id": "slot_bare"})
        assert bare is not None
        assert bare["name"] == "slot_bare"
        empty = runtime._slot_record_for_config({"slot_id": "slot_empty"})
        assert empty is not None
        assert empty["name"] == "slot_empty"
        # The caller's handle still overrides.
        override = runtime._slot_record_for_config(
            {"slot_id": "slot_bare", "placement_handle": "override_h"}
        )
        assert override is not None
        assert override["name"] == "override_h"

    def test_get_placement_by_slot_without_placement_handle(self) -> None:
        runtime = _make_runtime(
            playbook={
                "placements": [],
                "placement_slots": [{"id": "slot_bare", "surface_type": "banner"}],
            },
            custom_resolver=_stub_resolver_visible,
        )
        decision = runtime.get_placement({"slot_id": "slot_bare"})
        assert decision is not None
        assert decision["placement_id"] == "slot_bare"

    def test_slot_record_prefers_registered(self) -> None:
        runtime = _make_runtime(playbook=SLOT_CONFIG)
        pre = PlacementRecord(placement_id="slot_banner", name="pre-registered")
        runtime.register_placement(pre)
        # A prior registration short-circuits derivation (TS parity:
        # registeredPlacements.get(slotId) wins).
        assert runtime._slot_record_for_config({"slot_id": "slot_banner"}) is pre

    def test_get_placement_evaluates_without_registering_slot(self) -> None:
        runtime = _make_runtime(playbook=SLOT_CONFIG, custom_resolver=_stub_resolver_visible)
        decision = runtime.get_placement({"slot_id": "slot_banner"})
        assert decision is not None
        assert decision["visible"] is True
        assert decision["placement_id"] == "slot_banner"
        assert "slot_banner" not in runtime._registered_placements

    def test_get_placement_none_when_no_slot(self) -> None:
        runtime = _make_runtime(playbook=SLOT_CONFIG, custom_resolver=_stub_resolver_visible)
        assert runtime.get_placement({"slot_id": "nope"}) is None


class TestComposition:
    def test_default_storage_is_in_memory(self) -> None:
        runtime = _make_runtime()
        assert isinstance(runtime.interaction_tracker, InteractionTracker)

    def test_injected_storage_flows_through_suppression(self) -> None:
        storage = InMemoryStorage()
        runtime = _make_runtime(storage=storage, custom_resolver=_stub_resolver_visible)
        # Without the dismiss the stub makes p1 visible …
        assert (
            runtime.get_placement_decision({"placement_id": "p1", "user_id": "u1"})["visible"]
            is True
        )
        # … a dismiss recorded through the injected storage suppresses it.
        runtime.track_interaction(
            {"user_id": "u1", "placement_id": "p1", "interaction_type": "dismiss"}
        )
        assert (
            runtime.get_placement_decision({"placement_id": "p1", "user_id": "u1"})["visible"]
            is False
        )

    def test_register_placement_keyed_by_placement_id(self) -> None:
        runtime = _make_runtime()
        record: PlacementRecord = PlacementRecord(placement_id="p1", name="Upgrade Banner")
        runtime.register_placement(record)
        # Locks the TS .id → Python .placement_id key rename: the engine
        # shares this exact dict object for its lookups.
        assert runtime._registered_placements["p1"]["name"] == "Upgrade Banner"

    def test_interaction_options_reach_tracker(self) -> None:
        runtime = _make_runtime(interaction_options={"default_dismiss_cooldown_ms": 99999})
        assert runtime.interaction_tracker._default_dismiss_cooldown_ms == 99999

    def test_hydrate_is_safe(self) -> None:
        runtime = _make_runtime()
        runtime.hydrate()  # No raise with the default InMemoryImpressionStore.

    def test_resolve_providers_empty_is_dict(self) -> None:
        runtime = _make_runtime()
        assert runtime.resolve_providers() == {}
        runtime.update_providers([])
        assert runtime.resolve_providers() == {}


class TestIdentityAndConfig:
    def test_user_identity_switch(self) -> None:
        runtime = _make_runtime()
        assert runtime.get_user_id() == "u1"
        runtime.set_user_id("u2")
        assert runtime.get_user_id() == "u2"

    def test_get_playbook_returns_snapshot(self) -> None:
        cfg: dict[str, Any] = {"placements": []}
        runtime = _make_runtime(playbook=cfg)
        assert runtime.get_playbook() is cfg

    def test_clear_suppression_defaults_to_current_user(self) -> None:
        runtime = _make_runtime(custom_resolver=_stub_resolver_visible)
        runtime.track_interaction(
            {"user_id": "u1", "placement_id": "p1", "interaction_type": "dismiss"}
        )
        runtime.clear_suppression("p1")  # user_id defaults to self._user_id
        assert (
            runtime.get_placement_decision({"placement_id": "p1", "user_id": "u1"})["visible"]
            is True
        )


class TestDeferredLeafContract:
    """The still-deferred leaves (segments / targeting / tokens) must
    fail loudly naming the scope boundary (out of headless-server scope
    — plan 33 REQ-14 non-goal) — a silent default would mis-decide. The
    entitlement-config fallback is NO LONGER deferred: plan 33 TASK-13
    wired the ported evaluator.
    """

    def test_check_entitlement_no_provider_runs_config_fallback(self) -> None:
        # No providers → no plan context, so the shared evaluator cannot
        # evaluate a plan-targeted rule at all and says so (plan 194 REQ-1).
        # D-61: the handle must be one the Playbook declares — an undeclared
        # one is denied as unknown instead (below). Mirrors
        # local-runtime.test.ts, whose config declares the entitlement.
        runtime = _make_runtime(
            playbook={"placements": [], "entitlements": [{"unique_handle": "feature_x"}]},
        )
        assert runtime.check_entitlement("feature_x") == {
            "status": "denied",
            "allowed": False,
            "reason": "no_plan_identity",
        }

    def test_check_entitlement_undeclared_handle_is_denied_as_unknown(self) -> None:
        # D-61: neither the Playbook nor the app knows it → fail closed.
        runtime = _make_runtime()
        with pytest.warns(RuntimeWarning, match="feature_x"):
            result = runtime.check_entitlement("feature_x")
        assert result == {
            "status": "denied",
            "allowed": False,
            "reason": "entitlement_not_in_playbook",
        }

    def test_build_targeting_state_is_ported(self) -> None:
        # Plan 234 TASK-8b closed the REQ-14 deferral: the runtime now
        # delegates to core.user_context.build_targeting_state instead of
        # raising. The remaining deferred leaf is personalization tokens.
        runtime = _make_runtime()
        state = runtime.build_targeting_state({"plan_handle": "pro"})
        assert state["effective_plan"] == "pro"
        assert state["traits"]["plan_handle"] == "pro"

    @pytest.mark.parametrize(
        "call",
        [
            lambda r: r.derive_personalization_tokens(),
        ],
    )
    def test_targeting_token_leaves_are_headless_non_goals(self, call: Any) -> None:
        runtime = _make_runtime()
        with pytest.raises(NotImplementedError, match="headless server SDK scope"):
            call(runtime)

    def test_evaluate_segments_is_no_longer_deferred(self) -> None:
        """Plan 233 lifted this specific non-goal.

        Segment targeting became a decision input in every runtime, so a
        headless SDK that could not derive membership could not make the same
        selection the browser SDK does. `build_targeting_state` and
        `derive_personalization_tokens` remain deferred — this case is removed
        from the list above deliberately, not by attrition.
        """
        runtime = _make_runtime()
        assert runtime.evaluate_segments({"plan": "pro"}) == []
