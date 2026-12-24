"""Tests for ``revturbine.core.placements.local_resolver``.

Covers the private coercion/CTA/interpolation helpers plus the public
``create_static_placement_resolver`` factory across candidate,
direct-lookup, enrichment, suppression, and fallback paths. A 10-fixture
pilot block extends the TASK-5 batch-1/2a/2b pilots into the local-mode
resolver surface. Expected values traced from
revturbine-scaffold/src/placements/controllers/local-resolver.ts.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, cast

import pytest

from revturbine.core.decisions.types import PlacementDecision, PlacementRecord
from revturbine.core.placements import (
    BUILT_IN_TEMPLATE_COMPONENT_TYPES,
    DEFAULT_TEMPLATE_COMPONENT_TYPES,
    create_static_placement_resolver,
)
from revturbine.core.placements.local_resolver import (
    _header_str,
    _interpolate_content_tokens,
    _interpolate_string_tokens,
    _is_finite_number,
    _js_math_round,
    _js_string,
    _normalize_cta_path,
    _read_entitlement_handle_from_trigger,
    _read_slot_id_from_trigger,
    template_id_equivalents,
)
from revturbine.core.state.impression_history import ImpressionHistory
from revturbine.core.state.impression_history_stores import (
    InMemoryImpressionStore,
)

# ── Fixtures / builders ─────────────────────────────────────────────────────

_SLOT_LIST_FALLBACK = (
    Path(__file__).resolve().parents[3] / "tests/parity/slot-list-reasons/direct-fallback.json"
)


def test_direct_slot_fallback_reason_matches_shared_fixture() -> None:
    fixture = json.loads(_SLOT_LIST_FALLBACK.read_text(encoding="utf-8"))
    playbook = fixture["playbook"]
    resolver = create_static_placement_resolver({"placements": playbook["placements"]}, playbook)
    for scenario in fixture["cases"]:
        decision = resolver(
            {"placement_id": scenario["placement_id"], "user_id": "user_1"},
            _rec(name=scenario["placement_id"], metadata={"surface_slot_id": scenario["slot_id"]}),
            _ctx(),
        )
        assert decision["visible"] is scenario["visible"]
        assert (decision.get("output") or {}).get("output_id") == scenario["output_id"]
        assert decision["reason_codes"] == scenario["reason_codes"]


def _rec(**fields: Any) -> PlacementRecord:
    """Typed ``PlacementRecord`` stand-in for resolver tests.

    The fixtures deliberately pass partial record shapes (a bare
    ``name``/``metadata``/``surface_template_ids``) to exercise the
    resolver's name-lookup and slot-narrowing paths. ``cast`` keeps the
    runtime value byte-identical (it is a no-op) while satisfying the
    ``PlacementResolver`` signature's ``PlacementRecord | None`` second
    parameter — no production type is widened.
    """
    return cast("PlacementRecord", fields)


def _entry(
    *,
    entry_id: str = "pl_foo",
    category: str = "fixed",
    order: int = 0,
    trigger: dict[str, Any] | None = None,
    payloads: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "id": entry_id,
        "category": category,
        "order": order,
        "trigger": trigger,
        "payloads": payloads if payloads is not None else [_payload()],
    }


def _payload(
    *,
    payload_id: str = "pay1",
    status: str = "active",
    target: dict[str, Any] | None = None,
    surfaces: list[dict[str, Any] | None] | None = None,
) -> dict[str, Any]:
    return {
        "id": payload_id,
        "status": status,
        "target": target,
        "surfaces": surfaces if surfaces is not None else [_surface()],
    }


def _surface(
    *,
    template_id: str = "modal_overlay",
    fields: dict[str, Any] | None = None,
    ctas: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "template_id": template_id,
        "fields": fields if fields is not None else {"header": "Hello"},
        "ctas": ctas,
    }


def _config(
    *,
    version: str = "v1",
    surface_templates: list[dict[str, Any]] | None = None,
    plans: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    return {
        "version": version,
        "surface_templates": surface_templates,
        "plans": plans,
    }


def _ctx(
    *,
    plan_handle: str | None = None,
    billing_period: str | None = None,
    usage: dict[str, Any] | None = None,
    plan_fields: dict[str, Any] | None = None,
) -> dict[str, Any]:
    providers: dict[str, Any] = {}
    if plan_handle is not None or billing_period is not None or plan_fields is not None:
        plan: dict[str, Any] = {}
        if plan_handle is not None:
            plan["current_plan_handle"] = plan_handle
        if billing_period is not None:
            plan["billing_period"] = billing_period
        # Raw PlanProviderState fields (``trial_*``, …) exactly as the facade's
        # trial overlay writes them — BL-0169 reads them off this dict.
        if plan_fields is not None:
            plan.update(plan_fields)
        providers["plan"] = plan
    if usage is not None:
        providers["entitlements"] = {"usage": usage}
    return {"__providers": providers}


# D-60: an Access Gate fires only in a gate slot while its entitlement is
# denied, so gate tests carry a real gate trigger and a denial.
_GATE_TRIGGER: dict[str, Any] = {"type": "entitlement_gate", "entitlement_handle": "exports_pro"}


def _entitlement_ctx(handle: str, status: str) -> dict[str, Any]:
    entry = {"status": status, "allowed": status == "allowed"}
    return {"__providers": {"entitlements": {"entries": {handle: entry}}}}


def _denied_ctx() -> dict[str, Any]:
    return _entitlement_ctx("exports_pro", "denied")


def _impression_history() -> ImpressionHistory:
    return ImpressionHistory(user_id="u1", store=InMemoryImpressionStore())


# ── Private helpers ─────────────────────────────────────────────────────────


class TestCoercionHelpers:
    def test_js_string(self) -> None:
        assert _js_string(None) == "null"
        assert _js_string(True) == "true"
        assert _js_string(False) == "false"
        assert _js_string(1.0) == "1"
        assert _js_string(1.5) == "1.5"
        assert _js_string(7) == "7"
        assert _js_string("x") == "x"

    @pytest.mark.parametrize(
        ("value", "expected"),
        [
            (0.5, 1),  # half rounds toward +Inf
            (-0.5, 0),
            (2.5, 3),
            (2.4, 2),
            (49.5, 50),
            (0.0, 0),
        ],
    )
    def test_js_math_round(self, value: float, expected: int) -> None:
        assert _js_math_round(value) == expected

    def test_is_finite_number(self) -> None:
        assert _is_finite_number(1) is True
        assert _is_finite_number(1.5) is True
        assert _is_finite_number(True) is False  # bool excluded
        assert _is_finite_number("3") is False  # no coercion
        assert _is_finite_number(float("inf")) is False
        assert _is_finite_number(float("nan")) is False
        assert _is_finite_number(None) is False

    def test_header_str(self) -> None:
        assert _header_str("ok") == "ok"
        assert _header_str(None) == ""
        assert _header_str(42) == ""


class TestTriggerReaders:
    def test_entitlement_handle(self) -> None:
        assert _read_entitlement_handle_from_trigger({"entitlement_handle": "s"}) == "s"
        assert _read_entitlement_handle_from_trigger({"entitlement_handle": 1}) is None
        assert _read_entitlement_handle_from_trigger({"other": "x"}) is None
        assert _read_entitlement_handle_from_trigger(None) is None
        assert _read_entitlement_handle_from_trigger("nope") is None

    def test_slot_id(self) -> None:
        assert _read_slot_id_from_trigger({"slot_id": "sl"}) == "sl"
        assert _read_slot_id_from_trigger({"slot_id": 9}) is None
        assert _read_slot_id_from_trigger({}) is None
        assert _read_slot_id_from_trigger(None) is None


class TestInterpolation:
    def test_string_token_resolved(self) -> None:
        assert _interpolate_string_tokens("Hi {{ name }}!", {"name": "Sam"}) == "Hi Sam!"

    def test_missing_token_left_as_collapsed_literal(self) -> None:
        assert _interpolate_string_tokens("a {{ x }} b", {}) == "a {{x}} b"

    def test_none_token_left_as_literal(self) -> None:
        assert _interpolate_string_tokens("{{x}}", {"x": None}) == "{{x}}"

    def test_falsy_non_none_token_stringified(self) -> None:
        assert _interpolate_string_tokens("{{n}}", {"n": 0}) == "0"
        assert _interpolate_string_tokens("{{b}}", {"b": False}) == "false"
        assert _interpolate_string_tokens("{{s}}", {"s": ""}) == ""

    def test_content_tokens_only_strings_interpolated(self) -> None:
        out = _interpolate_content_tokens({"a": "x={{v}}", "v": "VAL", "n": 5, "lst": [1]})
        assert out == {"a": "x=VAL", "v": "VAL", "n": 5, "lst": [1]}


class TestNormalizeCtaPath:
    def test_no_cta_or_no_path_is_dismiss(self) -> None:
        assert _normalize_cta_path(None) == {"type": "dismiss"}
        assert _normalize_cta_path({}) == {"type": "dismiss"}
        assert _normalize_cta_path({"path": ""}) == {"type": "dismiss"}

    def test_open_checkout_with_and_without_purchase(self) -> None:
        assert _normalize_cta_path({"path": "open_checkout", "config": {"purchase": "pro"}}) == {
            "type": "open_checkout",
            "plan_handle": "pro",
        }
        # Non-string purchase → key omitted (JS undefined drops in JSON).
        assert _normalize_cta_path({"path": "open_checkout"}) == {"type": "open_checkout"}
        assert _normalize_cta_path({"path": "open_checkout", "config": {"purchase": 1}}) == {
            "type": "open_checkout"
        }

    def test_view_plans(self) -> None:
        # BUG-1192: delivered as authored, not renamed to navigate_to_plans.
        assert _normalize_cta_path({"path": "view_plans"}) == {"type": "view_plans"}

    def test_custom_passes_action_name_and_config_through(self) -> None:
        # The authored action name flows through as ``type`` and every config
        # key survives, so a custom CTA's url + params reach the SDK resolver.
        assert _normalize_cta_path(
            {"path": "custom", "config": {"url": "/integrations/crm", "org": "42"}}
        ) == {"type": "custom", "url": "/integrations/crm", "org": "42"}
        assert _normalize_cta_path({"path": "custom"}) == {"type": "custom"}

    def test_authored_snooze_passes_through_first_class(self) -> None:
        # Plan 174 TASK-6 (F-65a): the dead `snooze_remind_later` branch (a
        # value in no authored enum) is gone; authored `snooze` passes through
        # as a first-class output type, mirroring the TS resolver.
        assert _normalize_cta_path({"path": "snooze"}) == {"type": "snooze"}

    def test_open_rt_placement(self) -> None:
        assert _normalize_cta_path(
            {"path": "open_rt_placement", "config": {"placement_handle": "ph"}}
        ) == {"type": "open_rt_placement", "placement_handle": "ph"}
        assert _normalize_cta_path({"path": "open_rt_placement"}) == {"type": "open_rt_placement"}

    def test_default_spreads_config(self) -> None:
        assert _normalize_cta_path({"path": "navigate", "config": {"url": "/x", "extra": 1}}) == {
            "type": "navigate",
            "url": "/x",
            "extra": 1,
        }

    def test_non_record_config_treated_as_empty(self) -> None:
        assert _normalize_cta_path({"path": "navigate", "config": "nope"}) == {"type": "navigate"}


# ── Resolver: index construction ────────────────────────────────────────────


class TestResolverIndex:
    def test_authored_payload_status_is_ignored(self) -> None:
        """BL-0151: runtime status is derived control-plane side (plan 76).

        ``RevTurbineConfigStudioPayload`` carries no ``status`` field, so the
        old ``status == "active"`` filter was false for every payload of a
        schema-valid Playbook and this port served nothing while TS served the
        payload. A stray authored value must now change no decision.
        """
        resolver = create_static_placement_resolver(
            {"placements": [_entry(payloads=[_payload(status="draft")])]},
            _config(),
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(),
        )
        assert decision["visible"] is True
        assert decision["content"]["header"] == "Hello"

    def test_payload_with_no_status_key_is_a_candidate(self) -> None:
        """The real wire shape: no ``status`` anywhere. The old filter dropped it."""
        payload = _payload()
        del payload["status"]
        resolver = create_static_placement_resolver(
            {"placements": [_entry(payloads=[payload])]},
            _config(),
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(),
        )
        assert decision["visible"] is True
        assert decision["content"]["header"] == "Hello"

    def test_no_surface_skipped(self) -> None:
        resolver = create_static_placement_resolver(
            {"placements": [_entry(payloads=[_payload(surfaces=[])])]},
            _config(),
        )
        decision = resolver({"placement_id": "p1", "user_id": "u"}, _rec(name="pl_foo"), _ctx())
        assert decision["reason_codes"] == ["placement_not_found"]

    def test_falsy_first_surface_skipped(self) -> None:
        # surfaces=[None] mirrors TS `payload.surfaces[0]` being null →
        # `if (!surface) continue`.
        resolver = create_static_placement_resolver(
            {"placements": [_entry(payloads=[_payload(surfaces=[None])])]},
            _config(),
        )
        decision = resolver({"placement_id": "p1", "user_id": "u"}, _rec(name="pl_foo"), _ctx())
        assert decision["reason_codes"] == ["placement_not_found"]

    def test_short_name_strips_pl_prefix(self) -> None:
        resolver = create_static_placement_resolver(
            {"placements": [_entry(entry_id="pl_foo")]}, _config()
        )
        # Looked up by the pl_-stripped short name.
        decision = resolver({"placement_id": "p1", "user_id": "u"}, _rec(name="foo"), _ctx())
        assert decision["visible"] is True
        assert decision["output"]["output_id"] == "pay1"

    def test_component_type_from_schema_map_then_config(self) -> None:
        resolver = create_static_placement_resolver(
            {
                "placements": [
                    _entry(
                        entry_id="pl_a",
                        payloads=[_payload(surfaces=[_surface(template_id="email")])],
                    ),
                    _entry(
                        entry_id="pl_b",
                        payloads=[
                            _payload(
                                payload_id="pb",
                                surfaces=[_surface(template_id="cfg_tpl")],
                            )
                        ],
                    ),
                ]
            },
            _config(surface_templates=[{"id": "cfg_tpl", "surface_type": "modal_optional"}]),
        )
        a = resolver({"placement_id": "p", "user_id": "u"}, _rec(name="pl_a"), _ctx())
        b = resolver({"placement_id": "p", "user_id": "u"}, _rec(name="pl_b"), _ctx())
        assert a["output"]["surface"]["type"] == "email"
        assert b["output"]["surface"]["type"] == "modal"
        assert BUILT_IN_TEMPLATE_COMPONENT_TYPES["modal_overlay"] == "modal"
        assert set(DEFAULT_TEMPLATE_COMPONENT_TYPES) == {
            "button",
            "plans_page_ctas",
            "plans_page_full",
            "inline_gate_message",
            "tooltip",
            "in_page_card",
            "usage_counter",
            "credit_counter",
            "trial_counter",
            "banner",
            "modal_optional",
            "modal_blocking",
            "toast",
            "email",
            "sms",
            "push",
            "cli",
            "agent_connector",
            "custom_in_app",
        }

    def test_unknown_payload_template_is_skipped_locally(
        self, caplog: pytest.LogCaptureFixture
    ) -> None:
        with caplog.at_level("WARNING"):
            resolver = create_static_placement_resolver(
                {
                    "placements": [
                        _entry(
                            entry_id="pl_bad",
                            payloads=[
                                _payload(
                                    payload_id="bad", surfaces=[_surface(template_id="unknown_tpl")]
                                )
                            ],
                        ),
                        _entry(
                            entry_id="pl_good",
                            payloads=[_payload(surfaces=[_surface(template_id="modal_overlay")])],
                        ),
                    ]
                },
                _config(),
            )
        assert (
            '[revturbine] payload "bad" uses surface template "unknown_tpl", which has no '
            "canonical ComponentType; skipping the payload." in caplog.text
        )
        good = resolver({"placement_id": "p", "user_id": "u"}, _rec(name="pl_good"), _ctx())
        assert good["output"]["surface"]["type"] == "modal"
        bad = resolver({"placement_id": "p", "user_id": "u"}, _rec(name="pl_bad"), _ctx())
        assert not bad.get("output")

    def test_unknown_authored_surface_type_is_skipped_with_warning(
        self, caplog: pytest.LogCaptureFixture
    ) -> None:
        with caplog.at_level("WARNING"):
            resolver = create_static_placement_resolver(
                {
                    "placements": [
                        _entry(
                            payloads=[_payload(surfaces=[_surface(template_id="modal_overlay")])]
                        )
                    ]
                },
                _config(surface_templates=[{"id": "cfg_bad", "surface_type": "nonsense"}]),
            )
        assert (
            '[revturbine] surface template "cfg_bad" has no canonical ComponentType '
            'for "nonsense"; skipping it.' in caplog.text
        )
        decision = resolver({"placement_id": "p", "user_id": "u"}, _rec(name="pl_foo"), _ctx())
        assert decision["output"]["surface"]["type"] == "modal"

    def test_legacy_template_alias_resolves_without_surface_templates(self) -> None:
        resolver = create_static_placement_resolver(
            {
                "placements": [
                    _entry(payloads=[_payload(surfaces=[_surface(template_id="toast_message")])])
                ]
            },
            _config(),
        )
        decision = resolver({"placement_id": "p", "user_id": "u"}, _rec(name="pl_foo"), _ctx())
        assert decision["output"]["surface"]["type"] == "toast"
        assert BUILT_IN_TEMPLATE_COMPONENT_TYPES["push_notification"] == "push"
        assert BUILT_IN_TEMPLATE_COMPONENT_TYPES["plans_pricing_ctas"] == "in_page"
        assert BUILT_IN_TEMPLATE_COMPONENT_TYPES["plans_pricing_full"] == "full_page"
        assert BUILT_IN_TEMPLATE_COMPONENT_TYPES["credit_balance_counter"] == "in_page"


# ── Resolver: candidate path ────────────────────────────────────────────────


class TestResolverCandidatePath:
    def _resolver(self, entries: list[dict[str, Any]], **cfg: Any) -> Any:
        return create_static_placement_resolver({"placements": entries}, _config(**cfg))

    def test_no_candidates_for_template(self) -> None:
        resolver = self._resolver([_entry()])
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            {"metadata": {"surface_template_ids": ["nonexistent"]}},
            _ctx(),
        )
        assert decision["visible"] is False
        assert decision["reason_codes"] == ["no_candidates_for_template"]
        assert decision["content"]["header"] == "No placements configured for this surface template"

    def test_candidate_selected_and_sorted_by_order(self) -> None:
        resolver = self._resolver(
            [
                _entry(entry_id="pl_low", order=5, category="fixed"),
                _entry(
                    entry_id="pl_high",
                    order=1,
                    category="fixed",
                    payloads=[_payload(payload_id="phigh")],
                ),
            ]
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(metadata={"surface_template_ids": ["modal_overlay"]}),
            _ctx(),
        )
        # Lower order wins (sorted ascending, first eligible picked).
        assert decision["output"]["output_id"] == "phigh"

    def test_entitlement_handle_narrowing(self) -> None:
        resolver = self._resolver(
            [
                _entry(
                    entry_id="pl_seats",
                    trigger={"entitlement_handle": "seats"},
                    payloads=[_payload(payload_id="p_seats")],
                ),
                _entry(
                    entry_id="pl_other",
                    trigger={"entitlement_handle": "storage"},
                    payloads=[_payload(payload_id="p_other")],
                ),
            ]
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            {
                "metadata": {
                    "surface_template_ids": ["modal_overlay"],
                    "entitlement_handle": "storage",
                }
            },
            _ctx(),
        )
        assert decision["output"]["output_id"] == "p_other"

    def test_slot_id_narrowing(self) -> None:
        resolver = self._resolver(
            [
                _entry(
                    entry_id="pl_s1",
                    trigger={"slot_id": "slotA"},
                    payloads=[_payload(payload_id="pa")],
                ),
                _entry(
                    entry_id="pl_s2",
                    trigger={"slot_id": "slotB"},
                    payloads=[_payload(payload_id="pb")],
                ),
            ]
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            {
                "metadata": {
                    "surface_template_ids": ["modal_overlay"],
                    "surface_slot_id": "slotB",
                }
            },
            _ctx(),
        )
        assert decision["output"]["output_id"] == "pb"

    def test_category_narrowing_triggered(self) -> None:
        resolver = self._resolver(
            [
                _entry(entry_id="pl_g", category="gated"),
                _entry(
                    entry_id="pl_t",
                    category="retention",
                    payloads=[_payload(payload_id="pt")],
                ),
            ]
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            {
                "metadata": {
                    "surface_template_ids": ["modal_overlay"],
                    "surface_slot_category": "triggered",
                }
            },
            _ctx(),
        )
        assert decision["output"]["output_id"] == "pt"

    def test_fixed_category_skips_category_narrowing(self) -> None:
        # slot_category 'fixed' must NOT apply category narrowing; both
        # candidates remain and the first eligible wins. The Fixed candidate
        # is targeted at a plan this user is not on, so narrowing to it would
        # leave nothing; skipping narrowing serves the non-Fixed pl_x. (D-60:
        # pl_x is not an Access Gate, which a fixed slot would refuse.)
        resolver = self._resolver(
            [
                _entry(entry_id="pl_x", order=0, category="upsell"),
                _entry(
                    entry_id="pl_y",
                    order=1,
                    category="fixed",
                    payloads=[
                        _payload(payload_id="py", target={"plan_ids": ["plan_pro"]}),
                    ],
                ),
            ],
            plans=[
                {"unique_handle": "pro", "id": "plan_pro"},
                {"unique_handle": "free", "id": "plan_free"},
            ],
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            {
                "metadata": {
                    "surface_template_ids": ["modal_overlay"],
                    "surface_slot_category": "fixed",
                }
            },
            _ctx(plan_handle="free"),
        )
        assert decision["output"]["output_id"] == "pay1"  # pl_x, order 0

    def test_fixed_only_filters_to_fixed_category(self) -> None:
        # §4 fixedOnly (plan 147 TASK-16): only Fixed-category candidates
        # survive. A non-Fixed candidate that outranks Fixed (an Access Gate,
        # D-59 category-first) is suppressed even though it would otherwise
        # win. Source: local-resolver.ts:767-774.
        resolver = self._resolver(
            [
                _entry(
                    entry_id="pl_gate",
                    order=0,
                    category="gated",
                    trigger=_GATE_TRIGGER,
                    payloads=[_payload(payload_id="pg")],
                ),
                _entry(
                    entry_id="pl_fixed",
                    order=1,
                    category="fixed",
                    payloads=[_payload(payload_id="pf")],
                ),
            ]
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            {
                "metadata": {
                    "surface_template_ids": ["modal_overlay"],
                    "surface_slot_category": "fixed",
                    "fixed_only": True,
                }
            },
            _denied_ctx(),
        )
        assert decision["output"]["output_id"] == "pf"

    def test_fixed_only_can_leave_nothing(self) -> None:
        # Hard filter: if no Fixed candidate survives, the slot renders
        # nothing (fallback) rather than an RT-initiated nudge.
        resolver = self._resolver(
            [_entry(entry_id="pl_usage", order=0, category="usage_credit_seat")]
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            {"metadata": {"surface_template_ids": ["modal_overlay"], "fixed_only": True}},
            _ctx(),
        )
        assert decision["visible"] is False
        assert decision["reason_codes"] == ["no_eligible_candidate"]

    def test_fixed_only_absent_keeps_all_categories(self) -> None:
        # Without the flag a non-Fixed candidate that outranks Fixed (an
        # Access Gate, D-59 category-first) wins — proving the filter is gated
        # on ``fixed_only is True``, not always applied.
        resolver = self._resolver(
            [
                _entry(
                    entry_id="pl_gate",
                    order=0,
                    category="gated",
                    trigger=_GATE_TRIGGER,
                    payloads=[_payload(payload_id="pg")],
                ),
                _entry(
                    entry_id="pl_fixed",
                    order=1,
                    category="fixed",
                    payloads=[_payload(payload_id="pf")],
                ),
            ]
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            {
                "metadata": {
                    "surface_template_ids": ["modal_overlay"],
                    "surface_slot_category": "gated",
                }
            },
            _denied_ctx(),
        )
        assert decision["output"]["output_id"] == "pg"

    def test_impression_history_filters_hidden(self) -> None:
        history = _impression_history()
        history.record_suppression("pl_hidden")
        resolver = create_static_placement_resolver(
            {
                "placements": [
                    _entry(entry_id="pl_hidden", order=0),
                    _entry(
                        entry_id="pl_visible",
                        order=1,
                        payloads=[_payload(payload_id="pv")],
                    ),
                ]
            },
            _config(),
            impression_history=history,
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(metadata={"surface_template_ids": ["modal_overlay"]}),
            _ctx(),
        )
        assert decision["output"]["output_id"] == "pv"

    def test_no_eligible_candidate(self) -> None:
        resolver = self._resolver(
            [
                _entry(
                    payloads=[_payload(target={"plan_ids": ["plan_only"]})],
                )
            ],
            plans=[{"unique_handle": "free", "id": "plan_free"}],
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(metadata={"surface_template_ids": ["modal_overlay"]}),
            _ctx(plan_handle="free"),
        )
        assert decision["visible"] is False
        assert decision["reason_codes"] == ["no_eligible_candidate"]


# ── Resolver: direct-lookup path ────────────────────────────────────────────


class TestResolverDirectLookup:
    def test_conversion_does_not_change_current_eligibility(self) -> None:
        history = _impression_history()
        history.record_conversion("pl_foo")
        resolver = create_static_placement_resolver(
            {"placements": [_entry()]}, _config(), impression_history=history
        )
        decision = resolver({"placement_id": "p1", "user_id": "u"}, _rec(name="pl_foo"), _ctx())
        assert decision["visible"] is True
        assert history.query_history()[0]["outcome"] == "cta_completed"

    def test_plan_target_mismatch(self) -> None:
        resolver = create_static_placement_resolver(
            {"placements": [_entry(payloads=[_payload(target={"plan_ids": ["x"]})])]},
            _config(plans=[{"unique_handle": "free", "id": "plan_free"}]),
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(plan_handle="free"),
        )
        assert decision["reason_codes"] == ["plan_target_mismatch"]

    def test_placement_not_found(self) -> None:
        resolver = create_static_placement_resolver({"placements": [_entry()]}, _config())
        decision = resolver({"placement_id": "p1", "user_id": "u"}, _rec(name="missing"), _ctx())
        assert decision["reason_codes"] == ["placement_not_found"]

    def test_no_placement_record_is_not_found(self) -> None:
        resolver = create_static_placement_resolver({"placements": [_entry()]}, _config())
        decision = resolver({"placement_id": "p1", "user_id": "u"}, None, _ctx())
        assert decision["reason_codes"] == ["placement_not_found"]

    def test_flattened_record_shape_reads_top_level(self) -> None:
        # No nested ``metadata`` — surface_template_ids read off the record.
        resolver = create_static_placement_resolver({"placements": [_entry()]}, _config())
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(surface_template_ids=["modal_overlay"]),
            _ctx(),
        )
        assert decision["visible"] is True
        assert decision["output"]["output_id"] == "pay1"


# ── Resolver: enrichment + suppression ──────────────────────────────────────


class TestResolverEnrichment:
    def test_usage_injection_and_percent_rounding(self) -> None:
        resolver = create_static_placement_resolver(
            {
                "placements": [
                    _entry(
                        trigger={"entitlement_handle": "seats"},
                        payloads=[
                            _payload(
                                surfaces=[_surface(fields={"header": "Used {{usage_percent}}%"})]
                            )
                        ],
                    )
                ]
            },
            _config(),
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(
                usage={
                    "seats": {
                        "used": 1,
                        "limit": 3,
                        "remaining": 2,
                        "reset_date": "2026-06-01",
                    }
                }
            ),
        )
        out = decision["output"]["content"]
        assert out["usage_remaining"] == 2
        assert out["usage_limit"] == 3
        assert out["usage_current"] == 1
        # round(1/3*100) = round(33.33) = 33
        assert out["usage_percent"] == 33
        assert out["reset_date"] == "2026-06-01"
        # Token interpolated into the header content + decision content.
        assert out["header"] == "Used 33%"
        assert decision["content"]["header"] == "Used 33%"
        assert decision["content"]["title"] == "Used 33%"

    def test_trial_tokens_injected_from_plan_provider(self) -> None:
        """BL-0169 — ``{{trial_days_remaining}}`` must reach CONTENT.

        ``_interpolate_content_tokens`` sources its token map from the output
        content itself, so a provider-derived token only interpolates if the
        resolver writes it there first. Mirrors
        ``ts:local-resolver.test.ts`` "trial tokens injected from plan provider
        state (BL-0169)" case for case.
        """
        resolver = create_static_placement_resolver(
            {
                "placements": [
                    _entry(
                        trigger={"type": "trial_ending", "days_before_end": 3},
                        payloads=[
                            _payload(
                                surfaces=[
                                    _surface(
                                        fields={
                                            "header": "{{trial_days_remaining}} days left",
                                            "body": "Day {{trial_days_remaining}} of {{trial_days_total}}",
                                        }
                                    )
                                ]
                            )
                        ],
                    )
                ]
            },
            _config(),
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(
                plan_fields={
                    "trial_active": True,
                    "trial_state": "active",
                    "trial_limit_type": "time",
                    "trial_days_remaining": 3,
                    "trial_days_total": 10,
                }
            ),
        )
        assert decision["visible"] is True
        out = decision["output"]["content"]
        assert out["trial_days_remaining"] == 3
        assert out["trial_days_total"] == 10
        # Integer representation is preserved, not widened (BL-0155).
        assert isinstance(out["trial_days_remaining"], int)
        assert decision["content"]["header"] == "3 days left"
        assert decision["content"]["body"] == "Day 3 of 10"

    def test_trial_tokens_absent_leave_the_raw_token(self) -> None:
        resolver = create_static_placement_resolver(
            {
                "placements": [
                    _entry(
                        payloads=[
                            _payload(
                                surfaces=[
                                    _surface(
                                        fields={"header": "{{trial_days_remaining}} days left"}
                                    )
                                ]
                            )
                        ],
                    )
                ]
            },
            _config(),
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(plan_handle="professional"),
        )
        assert "trial_days_remaining" not in decision["output"]["content"]
        assert decision["content"]["header"] == "{{trial_days_remaining}} days left"

    def test_live_trial_state_overrides_authored_trial_value(self) -> None:
        resolver = create_static_placement_resolver(
            {
                "placements": [
                    _entry(
                        payloads=[
                            _payload(
                                surfaces=[
                                    _surface(
                                        fields={
                                            "header": "{{trial_days_remaining}} days left",
                                            "trial_days_remaining": 99,
                                        }
                                    )
                                ]
                            )
                        ],
                    )
                ]
            },
            _config(),
        )
        decision = resolver(
            {"placement_id": "p1", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(plan_fields={"trial_active": True, "trial_days_remaining": 3}),
        )
        assert decision["content"]["header"] == "3 days left"

    def test_usage_percent_clamped_to_100_and_limit_zero(self) -> None:
        resolver = create_static_placement_resolver(
            {"placements": [_entry(trigger={"entitlement_handle": "seats"})]},
            _config(),
        )
        over = resolver(
            {"placement_id": "p", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(usage={"seats": {"used": 999, "limit": 10, "remaining": 0}}),
        )
        assert over["output"]["content"]["usage_percent"] == 100
        zero = resolver(
            {"placement_id": "p", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(usage={"seats": {"used": 5, "limit": 0, "remaining": 0}}),
        )
        assert zero["output"]["content"]["usage_percent"] == 0

    def test_entitlement_handle_from_content_entitlement_field(self) -> None:
        resolver = create_static_placement_resolver(
            {
                "placements": [
                    _entry(
                        payloads=[
                            _payload(
                                surfaces=[_surface(fields={"header": "h", "entitlement": "api"})]
                            )
                        ]
                    )
                ]
            },
            _config(),
        )
        decision = resolver(
            {"placement_id": "p", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(usage={"api": {"used": 2, "limit": 4, "remaining": 2}}),
        )
        assert decision["output"]["content"]["usage_current"] == 2

    def test_non_finite_usage_coerced_to_zero(self) -> None:
        resolver = create_static_placement_resolver(
            {"placements": [_entry(trigger={"entitlement_handle": "seats"})]},
            _config(),
        )
        decision = resolver(
            {"placement_id": "p", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(
                usage={
                    "seats": {
                        "used": float("nan"),
                        "limit": float("inf"),
                        "remaining": float("nan"),
                    }
                }
            ),
        )
        out = decision["output"]["content"]
        assert out["usage_remaining"] == 0
        assert out["usage_limit"] == 0
        assert out["usage_current"] == 0
        assert out["usage_percent"] == 0

    def test_untargeted_enterprise_upsell_is_eligible(self) -> None:
        resolver = create_static_placement_resolver(
            {"placements": [_entry(category="upsell")]},
            _config(plans=[{"unique_handle": "enterprise", "id": "plan_ent"}]),
        )
        direct = resolver(
            {"placement_id": "p", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(plan_handle="enterprise"),
        )
        assert direct["visible"] is True
        assert direct["reason_codes"] == []
        assert "output" in direct

        candidate = resolver(
            {"placement_id": "p", "user_id": "u"},
            _rec(metadata={"surface_template_ids": ["modal_overlay"]}),
            _ctx(plan_handle="enterprise"),
        )
        assert candidate["visible"] is True
        assert candidate["reason_codes"] == []

    def test_request_id_prefixed_local(self) -> None:
        resolver = create_static_placement_resolver({"placements": [_entry()]}, _config())
        decision = resolver({"placement_id": "p", "user_id": "u"}, _rec(name="pl_foo"), _ctx())
        assert decision["request_id"].startswith("local_")
        assert decision["decision_source"] == "fallback"

    def test_cta_label_and_secondary_from_surface_ctas(self) -> None:
        resolver = create_static_placement_resolver(
            {
                "placements": [
                    _entry(
                        payloads=[
                            _payload(
                                surfaces=[
                                    _surface(
                                        ctas=[
                                            {"label": "Primary", "path": "view_plans"},
                                            {"label": "Secondary"},
                                        ]
                                    )
                                ]
                            )
                        ]
                    )
                ]
            },
            _config(),
        )
        decision = resolver({"placement_id": "p", "user_id": "u"}, _rec(name="pl_foo"), _ctx())
        out = decision["output"]["content"]
        assert out["cta_label"] == "Primary"
        assert out["secondary_cta_label"] == "Secondary"
        assert decision["output"]["cta_path"] == {"type": "view_plans"}
        assert decision["content"]["cta_label"] == "Primary"

    def test_target_plan_ids_gate_eligibility(self) -> None:
        resolver = create_static_placement_resolver(
            {"placements": [_entry(payloads=[_payload(target={"plan_ids": ["plan_pro"]})])]},
            _config(plans=[{"unique_handle": "pro", "id": "plan_pro"}]),
        )
        ok = resolver(
            {"placement_id": "p", "user_id": "u"},
            _rec(name="pl_foo"),
            _ctx(plan_handle="pro"),
        )
        assert ok["visible"] is True
        assert ok["output"]["content"]["__target_plan_ids"] == ["plan_pro"]


# ── Pilot corpus (local-resolver surface) ───────────────────────────────────


def _decide(
    entries: list[dict[str, Any]],
    record: PlacementRecord | None,
    ctx: dict[str, Any],
    *,
    cfg: dict[str, Any] | None = None,
) -> PlacementDecision:
    resolver = create_static_placement_resolver(
        {"placements": entries}, cfg if cfg is not None else _config()
    )
    return resolver({"placement_id": "p", "user_id": "u"}, record, ctx)


class TestLocalResolverPilotCorpus:
    """10 hand-derived fixtures for the local-mode resolver surface,
    extending the TASK-5 batch-1 (entitlement), 2a (payload), and 2b
    (decision-lifecycle) pilots. Each expected value traced from
    local-resolver.ts.
    """

    _FIXTURES: list[tuple[str, bool]] = [
        (
            "default_cta_dismiss",
            _normalize_cta_path(None) == {"type": "dismiss"},
        ),
        (
            "open_checkout_plan_handle",
            _normalize_cta_path({"path": "open_checkout", "config": {"purchase": "pro"}})
            == {"type": "open_checkout", "plan_handle": "pro"},
        ),
        (
            "custom_passthrough_config",
            _normalize_cta_path({"path": "custom", "config": {"url": "/x", "org": "42"}})
            == {"type": "custom", "url": "/x", "org": "42"},
        ),
        (
            "math_round_half_up",
            _js_math_round(2.5) == 3 and _js_math_round(-0.5) == 0,
        ),
        (
            "missing_token_collapsed_literal",
            _interpolate_string_tokens("{{ x }}", {}) == "{{x}}",
        ),
        (
            "js_string_integral_float",
            _js_string(2.0) == "2" and _js_string(None) == "null",
        ),
        (
            "inline_template_uses_precise_component_subtype",
            _decide(
                [
                    _entry(
                        payloads=[_payload(surfaces=[_surface(template_id="inline_gate_message")])]
                    )
                ],
                _rec(name="pl_foo"),
                _ctx(),
            )["output"]["surface"]["type"]
            == "inline",
        ),
        (
            "no_candidates_fallback",
            _decide(
                [_entry()],
                _rec(metadata={"surface_template_ids": ["none"]}),
                _ctx(),
            )["reason_codes"]
            == ["no_candidates_for_template"],
        ),
        (
            "enterprise_upsell_eligible",
            _decide(
                [_entry(category="upsell")],
                _rec(name="pl_foo"),
                _ctx(plan_handle="enterprise"),
                cfg=_config(plans=[{"unique_handle": "enterprise", "id": "pe"}]),
            )["visible"]
            is True,
        ),
        (
            "usage_percent_clamped",
            _decide(
                [_entry(trigger={"entitlement_handle": "seats"})],
                _rec(name="pl_foo"),
                _ctx(usage={"seats": {"used": 50, "limit": 10, "remaining": 0}}),
            )["output"]["content"]["usage_percent"]
            == 100,
        ),
    ]

    @pytest.mark.parametrize(
        "assertion",
        [t[1] for t in _FIXTURES],
        ids=[t[0] for t in _FIXTURES],
    )
    def test_pilot(self, assertion: bool) -> None:
        assert assertion is True

    def test_corpus_has_ten_fixtures(self) -> None:
        assert len(self._FIXTURES) == 10


# ── D-59 category-first decision contract (supersedes D-34) ────────────────


class TestCategoryFirstIsTheDecisionContract:
    """Kent's ruling D-59 (2026-10-06, supersedes D-34): eligible candidates
    rank by category first (Access Gates, Fixed, usage/trial alerts, nudges),
    then within tier — two-stage urgency for alerts, drag order otherwise;
    the highest fired usage milestone per entitlement wins; a slot that asks
    for an entitlement is answered only by that entitlement's placements.
    Mirrors ``ts:local-resolver.test.ts`` "D-59 category-first decision
    contract" case for case (the two ``candidateGate`` cases have no server
    equivalent — server ports carry no presentation state).
    """

    @staticmethod
    def _nudge(
        entry_id: str, order: int, header: str, category: str = "other_conversion"
    ) -> dict[str, Any]:
        return _entry(
            entry_id=entry_id,
            order=order,
            category=category,
            trigger={},
            payloads=[
                _payload(payload_id=f"p_{entry_id}", surfaces=[_surface(fields={"header": header})])
            ],
        )

    @staticmethod
    def _usage(
        entry_id: str, order: int, header: str, handle: str, threshold: int
    ) -> dict[str, Any]:
        return _entry(
            entry_id=entry_id,
            order=order,
            category="usage_credit_seat",
            trigger={
                "type": "usage_threshold",
                "entitlement_handle": handle,
                "threshold_percent": threshold,
            },
            payloads=[
                _payload(payload_id=f"p_{entry_id}", surfaces=[_surface(fields={"header": header})])
            ],
        )

    @staticmethod
    def _usage_ctx(usage_by_handle: dict[str, tuple[int, int]]) -> dict[str, Any]:
        return _ctx(
            usage={
                h: {"used": used, "limit": limit, "remaining": limit - used}
                for h, (used, limit) in usage_by_handle.items()
            }
        )

    def _decide(
        self,
        entries: list[dict[str, Any]],
        context: dict[str, Any] | None = None,
        slot: PlacementRecord | None = None,
    ) -> PlacementDecision:
        resolver = create_static_placement_resolver({"placements": entries}, _config())
        return resolver(
            {"placement_id": "p1", "user_id": "u"},
            slot
            if slot is not None
            else _rec(metadata={"surface_template_ids": ["modal_overlay"]}),
            context if context is not None else self._usage_ctx({}),
        )

    def test_usage_alert_beats_a_conversion_nudge_listed_above_it(self) -> None:
        decision = self._decide(
            [
                self._nudge("pl_nudge", 0, "Nudge"),
                self._usage("pl_alert", 0, "Alert", "api_calls", 100),
            ],
            self._usage_ctx({"api_calls": (100, 100)}),
        )
        assert decision["content"]["header"] == "Alert"

    def test_limit_reached_beats_an_approaching_warning_listed_above_it(self) -> None:
        decision = self._decide(
            [
                self._usage(
                    "pl_exports_approaching", 0, "Half your exports are used", "exports", 50
                ),
                self._usage("pl_api_at_limit", 1, "You have hit your API limit", "api_calls", 100),
            ],
            self._usage_ctx({"exports": (50, 100), "api_calls": (100, 100)}),
        )
        assert decision["content"]["header"] == "You have hit your API limit"

    def test_within_a_class_the_candidate_closer_to_its_limit_wins(self) -> None:
        decision = self._decide(
            [
                self._usage("pl_low", 0, "Low", "exports", 50),
                self._usage("pl_high", 1, "High", "api_calls", 50),
            ],
            self._usage_ctx({"exports": (55, 100), "api_calls": (90, 100)}),
        )
        assert decision["content"]["header"] == "High"

    def test_higher_usage_milestone_supersedes_a_lower_one_listed_first(self) -> None:
        decision = self._decide(
            [
                self._usage("pl_70", 0, "Seventy", "api_calls", 70),
                self._usage("pl_100", 1, "Hundred", "api_calls", 100),
            ],
            self._usage_ctx({"api_calls": (100, 100)}),
        )
        assert decision["content"]["header"] == "Hundred"

    def test_retention_precedes_conversion_within_tier_four(self) -> None:
        decision = self._decide(
            [
                self._nudge("pl_retention", 0, "Retention", "retention"),
                self._nudge("pl_conversion", 0, "Conversion"),
            ]
        )
        assert decision["content"]["header"] == "Retention"
        ordered = self._decide([self._nudge("pl_b", 1, "Second"), self._nudge("pl_a", 0, "First")])
        assert ordered["content"]["header"] == "First"

    def test_gate_slot_without_a_placement_for_its_entitlement_is_an_explicit_miss(
        self,
    ) -> None:
        other_gate = _entry(
            entry_id="pl_seats_gate",
            order=0,
            category="gated",
            trigger={"type": "entitlement_gate", "entitlement_handle": "seats_pro"},
            payloads=[
                _payload(payload_id="p_seats", surfaces=[_surface(fields={"header": "Seats"})])
            ],
        )
        gate_slot = _rec(
            name="gate",
            metadata={
                "surface_template_ids": ["modal_overlay"],
                "surface_slot_category": "gated",
                "entitlement_handle": "exports_pro",
            },
        )
        decision = self._decide([other_gate], self._usage_ctx({}), gate_slot)
        assert decision["visible"] is False
        assert decision["reason_codes"] == ["no_gate_for_entitlement"]


# ── D-60 Access Gate placements ─────────────────────────────────────────────


class TestAccessGatePlacements:
    """D-60 (Kent, 2026-10-06): an Access Gate placement appears only in an
    Access Gate slot, and only while its entitlement is denied or limited.
    Mirrors local-resolver.test.ts "D-60 Access Gate placements".
    """

    _GATE = _entry(
        entry_id="pl_gate",
        order=0,
        category="gated",
        trigger=_GATE_TRIGGER,
        payloads=[_payload(payload_id="p_gate", surfaces=[_surface(fields={"header": "Gate"})])],
    )
    _FIXED = _entry(
        entry_id="pl_fixed",
        order=5,
        category="fixed",
        trigger={},
        payloads=[_payload(payload_id="p_fixed", surfaces=[_surface(fields={"header": "Fixed"})])],
    )
    _GATE_SLOT: dict[str, Any] = {
        "surface_template_ids": ["modal_overlay"],
        "surface_slot_category": "gated",
        "entitlement_handle": "exports_pro",
    }

    @staticmethod
    def _status(value: str) -> dict[str, Any]:
        return _entitlement_ctx("exports_pro", value)

    @staticmethod
    def _resolve(
        entries: list[dict[str, Any]],
        metadata: dict[str, Any],
        context: dict[str, Any] | None = None,
    ) -> PlacementDecision:
        resolver = create_static_placement_resolver({"placements": entries}, _config())
        return resolver(
            {"placement_id": "pl_test", "user_id": "user_1"},
            _rec(placement_id="test", name="test", route="/app", metadata=metadata),
            context if context is not None else {},
        )

    def test_never_appears_outside_an_access_gate_slot_even_while_denied(self) -> None:
        decision = self._resolve(
            [self._GATE, self._FIXED],
            {"surface_template_ids": ["modal_overlay"]},
            self._status("denied"),
        )
        assert decision["content"]["header"] == "Fixed"

    def test_fires_in_its_gate_slot_when_denied_or_limited(self) -> None:
        denied = self._resolve([self._GATE], self._GATE_SLOT, self._status("denied"))
        assert denied["content"]["header"] == "Gate"
        limited = self._resolve([self._GATE], self._GATE_SLOT, self._status("limited"))
        assert limited["content"]["header"] == "Gate"

    def test_does_not_fire_while_allowed_or_when_no_status_is_known(self) -> None:
        allowed = self._resolve([self._GATE], self._GATE_SLOT, self._status("allowed"))
        assert allowed["visible"] is False
        assert self._resolve([self._GATE], self._GATE_SLOT)["visible"] is False

    def test_gate_slot_check_result_wins_over_the_provider_entry(self) -> None:
        decision = self._resolve(
            [self._GATE],
            {**self._GATE_SLOT, "entitlement_status": "denied"},
            self._status("allowed"),
        )
        assert decision["content"]["header"] == "Gate"

    def test_direct_lookup_refuses_allowed_entitlement_and_registered_non_gate_slot(
        self,
    ) -> None:
        def direct(
            metadata: dict[str, Any], context: dict[str, Any] | None = None
        ) -> PlacementDecision:
            resolver = create_static_placement_resolver({"placements": [self._GATE]}, _config())
            return resolver(
                {"placement_id": "pl_gate", "user_id": "user_1"},
                _rec(placement_id="pl_gate", name="pl_gate", route="/app", metadata=metadata),
                context if context is not None else {},
            )

        assert direct({}, self._status("allowed"))["reason_codes"] == ["entitlement_not_denied"]
        assert direct({"surface_slot_category": "fixed"}, self._status("denied"))[
            "reason_codes"
        ] == ["gate_outside_access_gate"]
        assert direct({}, self._status("denied"))["visible"] is True


class TestMessageSlotsAdmitFixed:
    """ST-9991 (placement-decision-rules.md §4.2, superseding D-62): a message
    slot (surface_slot_category triggered) admits Fixed content; only Access
    Gate content stays out (§4.1). Cross-tier ranking then applies as in any
    slot, so a Fixed candidate outranks an RT-initiated one.
    """

    _SLOT: dict[str, Any] = {
        "surface_template_ids": ["modal_overlay"],
        "surface_slot_category": "triggered",
    }

    @staticmethod
    def _entry_for(entry_id: str, category: str, header: str) -> dict[str, Any]:
        return _entry(
            entry_id=entry_id,
            order=0,
            category=category,
            trigger={},
            payloads=[
                _payload(payload_id=f"p_{entry_id}", surfaces=[_surface(fields={"header": header})])
            ],
        )

    def _resolve(self, entries: list[dict[str, Any]]) -> PlacementDecision:
        resolver = create_static_placement_resolver({"placements": entries}, _config())
        return resolver(
            {"placement_id": "msg", "user_id": "user_1"},
            _rec(placement_id="msg", name="msg", route="/app", metadata=self._SLOT),
            {},
        )

    def test_shows_fixed_alone(self) -> None:
        decision = self._resolve([self._entry_for("pl_fixed", "fixed", "Fixed")])
        assert decision["visible"] is True
        assert decision["content"]["header"] == "Fixed"

    def test_fixed_outranks_rt_initiated(self) -> None:
        decision = self._resolve(
            [
                self._entry_for("pl_nudge", "other_conversion", "Nudge"),
                self._entry_for("pl_fixed", "fixed", "Fixed"),
            ]
        )
        assert decision["content"]["header"] == "Fixed"

    def test_never_shows_a_gate(self) -> None:
        decision = self._resolve(
            [
                _entry(
                    entry_id="pl_gate",
                    category="gated",
                    trigger={"type": "entitlement_gate", "entitlement_handle": "exports"},
                    payloads=[_payload(payload_id="p_gate")],
                )
            ]
        )
        assert decision["visible"] is False

    def test_accepts_every_rt_initiated_category_spelling(self) -> None:
        for category in (
            "usage_credit_seat",
            "usage_limit",
            "trials",
            "trial",
            "other_conversion",
            "retention",
        ):
            decision = self._resolve([self._entry_for("pl_rt", category, "RT")])
            assert decision["content"]["header"] == "RT", category


class TestSlotDefaultRanksLast:
    """ST-9991 (placement-decision-rules.md §4.2): a slot-default placement
    (``slot_default: true``) ranks after every other eligible candidate in an
    inline slot, whatever its tier; on the ``overlay`` slot it is an ordinary
    candidate.
    """

    @staticmethod
    def _entry_for(
        entry_id: str, category: str, header: str, order: int, slot_default: bool = False
    ) -> dict[str, Any]:
        entry = _entry(
            entry_id=entry_id,
            order=order,
            category=category,
            trigger={},
            payloads=[
                _payload(payload_id=f"p_{entry_id}", surfaces=[_surface(fields={"header": header})])
            ],
        )
        if slot_default:
            entry["slot_default"] = True
        return entry

    def _resolve(self, entries: list[dict[str, Any]], slot_id: str) -> PlacementDecision:
        resolver = create_static_placement_resolver({"placements": entries}, _config())
        return resolver(
            {"placement_id": slot_id, "user_id": "user_1"},
            _rec(
                placement_id=slot_id,
                name=slot_id,
                route="/app",
                metadata={"surface_template_ids": ["modal_overlay"], "surface_slot_id": slot_id},
            ),
            {},
        )

    def _entries(self) -> list[dict[str, Any]]:
        # The default is Fixed (tier 1) and dragged first, so without the rule
        # it would beat the lower-tier nudge on both counts.
        return [
            self._entry_for("pl_default", "fixed", "Default", order=0, slot_default=True),
            self._entry_for("pl_nudge", "other_conversion", "Nudge", order=1),
        ]

    def test_inline_slot_default_ranks_last(self) -> None:
        assert self._resolve(self._entries(), "slot_inline")["content"]["header"] == "Nudge"

    def test_inline_slot_default_shows_when_nothing_else_qualifies(self) -> None:
        decision = self._resolve(self._entries()[:1], "slot_inline")
        assert decision["visible"] is True
        assert decision["content"]["header"] == "Default"

    def test_overlay_slot_default_is_ordinary(self) -> None:
        assert self._resolve(self._entries(), "overlay")["content"]["header"] == "Default"

    def test_absent_flag_unchanged(self) -> None:
        entries = self._entries()
        del entries[0]["slot_default"]
        assert self._resolve(entries, "slot_inline")["content"]["header"] == "Default"

    def test_default_that_names_its_slot_still_ranks_last(self) -> None:
        # The authored shape: a Fixed default's trigger names its inline slot.
        # Narrowing to the placements triggered on the slot would leave only
        # the default, so the slot is not narrowed to defaults alone.
        entries = self._entries()
        entries[0]["trigger"] = {"type": "surface_render", "slot_id": "slot_inline"}
        assert self._resolve(entries, "slot_inline")["content"]["header"] == "Nudge"
        # A non-default placement triggered on the slot still narrows to it.
        entries[1]["trigger"] = {"type": "surface_render", "slot_id": "slot_inline"}
        entries.append(self._entry_for("pl_elsewhere", "other_conversion", "Elsewhere", order=2))
        assert self._resolve(entries, "slot_inline")["content"]["header"] == "Nudge"


# ── Slot matching by legacy or canonical template name (ST-1347) ────────────


class TestSlotTemplateEquivalence:
    def _slot(self, payload_template: str, slot_ids: list[str]) -> Any:
        resolver = create_static_placement_resolver(
            {
                "placements": [
                    _entry(payloads=[_payload(surfaces=[_surface(template_id=payload_template)])])
                ]
            },
            _config(),
        )
        return resolver(
            {"placement_id": "p", "user_id": "u"},
            _rec(metadata={"surface_template_ids": slot_ids}),
            _ctx(),
        )

    def test_helper_examples(self) -> None:
        assert template_id_equivalents("toast_message") == ["toast_message", "toast"]
        assert template_id_equivalents("toast") == ["toast", "toast_message"]
        assert template_id_equivalents("modal_optional") == ["modal_optional", "modal_overlay"]
        assert template_id_equivalents("modal_overlay") == ["modal_overlay", "modal_optional"]
        assert template_id_equivalents("modal_blocking") == ["modal_blocking"]
        assert template_id_equivalents("custom_x") == ["custom_x"]

    def test_canonical_payload_matches_legacy_slot(self) -> None:
        d = self._slot("toast", ["toast_message"])
        assert d["visible"] is True
        assert d["output"]["surface"]["type"] == "toast"

    def test_legacy_payload_matches_canonical_slot(self) -> None:
        d = self._slot("toast_message", ["toast"])
        assert d["visible"] is True
        assert d["output"]["surface"]["type"] == "toast"

    def test_slot_listing_both_names_still_resolves_once(self) -> None:
        d = self._slot("toast", ["toast", "toast_message"])
        assert d["visible"] is True
        assert d["output"]["surface"]["type"] == "toast"

    def test_modal_blocking_does_not_match_modal_overlay_slot(self) -> None:
        d = self._slot("modal_blocking", ["modal_overlay"])
        assert d["visible"] is False
        assert d["reason_codes"] == ["no_candidates_for_template"]
