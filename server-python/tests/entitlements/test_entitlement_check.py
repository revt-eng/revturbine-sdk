"""Tests for
``revturbine.core.entitlements.entitlement_check`` — faithful port of
the plan-32/34-reconciled ``deriveLocalEntitlementFromConfiguredRules``.
Expected values traced from
revturbine-scaffold/src/entitlements/controllers/entitlement-check.ts.
(Cross-language byte parity additionally locked by
revturbine-sdk-internal/tests/parity entitlement_rule_* fixtures.)
"""

from __future__ import annotations

import warnings
from collections.abc import Iterator
from typing import Any

import pytest

from revturbine.core.entitlements.effective_entitlement import (
    derive_effective_entitlement,
    derive_effective_entitlements,
)
from revturbine.core.entitlements.entitlement_check import (
    _warned_non_access_handles,
    derive_local_entitlement_from_configured_rules,
)


def _cfg(rules: list[dict[str, Any]], plans: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    return {
        "version": "1.0.0",
        "plans": plans if plans is not None else [{"id": "starter", "unique_handle": "starter"}],
        "entitlement_rules": rules,
    }


def _derive(cfg: dict[str, Any], handle: str, **kw: Any) -> Any:
    return derive_local_entitlement_from_configured_rules(
        handle=handle,
        context=kw.get("context"),
        current_plan_handle=kw.get("plan", "starter"),
        segment_ids=kw.get("segment_ids", set()),
        usage_balances=kw.get("usage_balances", {}),
        user_usage=kw.get("user_usage"),
        playbook=cfg,
    )


def _rule(eid: str, type_fields: dict[str, Any], **kw: Any) -> dict[str, Any]:
    r: dict[str, Any] = {
        "id": f"r_{eid}",
        "entitlement_id": eid,
        "targets": kw.get("targets", [{"kind": "plan", "id": "starter"}]),
        "segment_id": kw.get("segment_id"),
        "type_fields": type_fields,
    }
    return r


class TestFeature:
    def test_enabled(self) -> None:
        cfg = _cfg([_rule("f", {"kind": "feature", "enabled": True})])
        assert _derive(cfg, "f") == {"status": "allowed", "allowed": True, "rule_handle": "r_f"}

    def test_disabled(self) -> None:
        cfg = _cfg([_rule("f", {"kind": "feature", "enabled": False})])
        assert _derive(cfg, "f") == {
            "status": "denied",
            "allowed": False,
            "reason": "feature_not_enabled_for_plan",
            "rule_handle": "r_f",
        }

    def test_enabled_defaults_true_when_unset(self) -> None:
        # `enabled !== false` → only an explicit False disables.
        cfg = _cfg([_rule("f", {"kind": "feature"})])
        assert _derive(cfg, "f")["allowed"] is True


class TestCreditsContextBalance:
    """ST-1696 C2 (REQ-9): ``context.balance`` is the REMAINING credits."""

    @staticmethod
    def _credits() -> dict[str, Any]:
        return _cfg(
            [_rule("c", {"kind": "credits", "allowance_value": 100, "enforcement": "hard_block"})]
        )

    def test_zero_balance_is_exhausted(self) -> None:
        r = _derive(self._credits(), "c", context={"balance": 0})
        assert r["allowed"] is False
        assert r["reason"] == "credit_balance_exhausted"
        assert (r["limit"], r["used"], r["remaining"]) == (100, 100, 0)

    def test_positive_balance_is_allowed_with_derived_used(self) -> None:
        r = _derive(self._credits(), "c", context={"balance": 40})
        assert r["allowed"] is True
        assert (r["limit"], r["used"], r["remaining"]) == (100, 60, 40)

    def test_balance_wins_over_used(self) -> None:
        r = _derive(self._credits(), "c", context={"balance": 40, "used": 100})
        assert r["allowed"] is True
        assert r["remaining"] == 40

    def test_negative_balance_clamps_remaining_to_zero(self) -> None:
        r = _derive(self._credits(), "c", context={"balance": -5})
        assert r["allowed"] is False
        assert (r["used"], r["remaining"]) == (105, 0)

    def test_non_finite_or_non_numeric_balance_is_ignored(self) -> None:
        for bad in (float("nan"), float("inf"), "40", True):
            r = _derive(self._credits(), "c", context={"balance": bad, "used": 30})
            assert (r["used"], r["remaining"]) == (30, 70)

    def test_usage_limit_ignores_balance(self) -> None:
        cfg = _cfg([_rule("u", {"kind": "usage_limit", "limit_value": 100})])
        r = _derive(cfg, "u", context={"balance": 0, "used": 10})
        assert r["allowed"] is True
        assert (r["used"], r["remaining"]) == (10, 90)


class TestCostRule:
    """ST-1696 per-call ``cost`` (Kent's final rule, 2026-11-11)."""

    @staticmethod
    def _limit(
        enforcement: str = "hard_block", kind: str = "usage_limit", value: float = 10
    ) -> dict[str, Any]:
        field = "limit_value" if kind == "usage_limit" else "allowance_value"
        return _cfg([_rule("u", {"kind": kind, field: value, "enforcement": enforcement})])

    @staticmethod
    def _derive_diag(cfg: dict[str, Any], **ctx: Any) -> Any:
        return derive_local_entitlement_from_configured_rules(
            handle="u",
            context=ctx,
            current_plan_handle="starter",
            segment_ids=set(),
            usage_balances={},
            playbook=cfg,
            diagnostics=True,
        )

    def test_positive_cost_allowed_when_it_fits(self) -> None:
        r = self._derive_diag(self._limit(), used=7, cost=3)
        assert r["allowed"] is True and "diagnostic" not in r

    def test_positive_cost_over_the_limit_is_blocked(self) -> None:
        r = self._derive_diag(self._limit(), used=7, cost=3.5)
        assert r["allowed"] is False and r["reason"] == "usage_limit_reached"

    def test_enforcement_modes_decide(self) -> None:
        assert self._derive_diag(self._limit("degrade"), used=7, cost=4)["status"] == "limited"
        r = self._derive_diag(self._limit("allow_overage"), used=7, cost=4)
        assert r["allowed"] is True and r["reason"] == "usage_limit_reached_overage"

    def test_zero_cost_is_free_with_a_warning_diagnostic(self) -> None:
        r = self._derive_diag(self._limit(), used=25, cost=0)
        assert r["allowed"] is True
        assert r["diagnostic"] == {
            "level": "warning",
            "code": "entitlement_cost_zero",
            "handle": "u",
        }

    def test_missing_cost_keeps_todays_check_and_reports_an_error(self) -> None:
        under = self._derive_diag(self._limit(), used=9)
        over = self._derive_diag(self._limit(), used=10)
        assert under["allowed"] is True and over["allowed"] is False
        assert over["diagnostic"]["code"] == "entitlement_cost_missing"

    def test_huge_ints_never_raise(self) -> None:
        # An int beyond double range is Infinity to TS: an invalid cost naming
        # `infinite`, a non-finite (ignored) balance; and never an OverflowError.
        huge = 10**400
        r = self._derive_diag(self._limit(), used=9, cost=huge)
        assert r["allowed"] is True
        assert r["diagnostic"]["received"] == "infinite"
        assert (
            self._derive_diag(
                self._limit(kind="credits", value=100), used=30, balance=huge, cost=1
            )["remaining"]
            == 70
        )

    def test_invalid_cost_names_only_the_kind(self) -> None:
        for bad, kind in [
            (-1, "negative"),
            (float("nan"), "nan"),
            (float("inf"), "infinite"),
            ("3", "non_number"),
            (True, "non_number"),
        ]:
            r = self._derive_diag(self._limit(), used=9, cost=bad)
            assert r["allowed"] is True
            assert r["diagnostic"] == {
                "level": "error",
                "code": "entitlement_cost_invalid",
                "handle": "u",
                "received": kind,
            }

    def test_float_tolerance_copies_scaffolds_formula(self) -> None:
        assert self._derive_diag(self._limit(value=0.3), used=0.1, cost=0.2)["allowed"] is True
        assert (
            self._derive_diag(self._limit(value=0.3), used=0.1, cost=0.2000001)["allowed"] is False
        )

    def test_credits_balance_is_the_limit_for_cost(self) -> None:
        cfg = self._limit(kind="credits", value=100)
        assert self._derive_diag(cfg, balance=40, cost=40)["allowed"] is True
        over = self._derive_diag(cfg, balance=40, cost=41)
        assert over["allowed"] is False and over["reason"] == "credit_balance_exhausted"
        assert (over["limit"], over["used"], over["remaining"]) == (100, 60, 40)

    def test_credits_balance_without_a_finite_allowance_reports_remaining_only(self) -> None:
        cfg = _cfg(
            [_rule("u", {"kind": "credits", "allowance_value": None, "enforcement": "hard_block"})]
        )
        r = self._derive_diag(cfg, balance=5, cost=6)
        assert r["allowed"] is False and r["remaining"] == 5
        assert "limit" not in r and "used" not in r

    def test_other_kinds_unlimited_and_bulk_checks_ignore_cost_silently(self) -> None:
        feature = _cfg([_rule("u", {"kind": "feature", "enabled": True})])
        assert "diagnostic" not in self._derive_diag(feature, cost=2)
        unlimited = _cfg([_rule("u", {"kind": "usage_limit", "limit_value": None})])
        assert "diagnostic" not in self._derive_diag(unlimited, used=50)
        bulk = derive_local_entitlement_from_configured_rules(
            handle="u",
            context={"used": 9},
            current_plan_handle="starter",
            segment_ids=set(),
            usage_balances={},
            playbook=self._limit(),
        )
        assert bulk is not None
        assert "diagnostic" not in bulk and bulk["allowed"] is True

    def test_reporting_is_once_per_handle_and_code_and_never_raises(self) -> None:
        from revturbine.core.entitlements import entitlement_check as ec

        ec._reported_diagnostics.clear()
        r = self._derive_diag(self._limit(), used=1)
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            ec.report_entitlement_diagnostic(r)
            ec.report_entitlement_diagnostic(r)
        assert len(caught) == 1 and issubclass(caught[0].category, RuntimeWarning)


class TestHugeIntegerUsedAndLimit:
    """BUG-1737: an int beyond the IEEE-754 range must not raise OverflowError
    on ``used`` or a Playbook limit. Cost and balance were fixed in 0.16.0;
    these two conversions were not.
    """

    HUGE = 10**400

    def test_out_of_range_used_does_not_raise(self) -> None:
        cfg = _cfg(
            [_rule("u", {"kind": "usage_limit", "limit_value": 10, "enforcement": "hard_block"})]
        )
        r = _derive(cfg, "u", context={"used": self.HUGE})
        assert r is not None
        assert r["allowed"] is False
        assert r["reason"] == "usage_limit_reached"
        assert r["remaining"] == 0

    def test_out_of_range_negative_used_does_not_raise(self) -> None:
        cfg = _cfg(
            [_rule("u", {"kind": "usage_limit", "limit_value": 10, "enforcement": "hard_block"})]
        )
        r = _derive(cfg, "u", context={"used": -self.HUGE})
        assert r is not None
        assert r["allowed"] is True

    def test_out_of_range_playbook_limit_does_not_raise(self) -> None:
        cfg = _cfg(
            [
                _rule(
                    "u",
                    {
                        "kind": "usage_limit",
                        "limit_value": self.HUGE,
                        "enforcement": "hard_block",
                    },
                )
            ]
        )
        r = _derive(cfg, "u", context={"used": 1})
        assert r is not None
        assert r["allowed"] is True
        assert "limit" not in r

    def test_resolve_limit_value_treats_overflow_as_unusable(self) -> None:
        from revturbine.core.entitlements.unlimited import resolve_limit_value

        assert resolve_limit_value(self.HUGE) is None
        assert resolve_limit_value(-self.HUGE) is None
        assert resolve_limit_value(10) == 10.0
        assert resolve_limit_value(999_999) == float("inf")

    def test_out_of_range_credits_allowance_does_not_raise(self) -> None:
        cfg = _cfg(
            [
                _rule(
                    "c",
                    {
                        "kind": "credits",
                        "allowance_value": self.HUGE,
                        "enforcement": "hard_block",
                    },
                )
            ]
        )
        r = _derive(cfg, "c", context={"used": 1})
        assert r is not None
        assert r["allowed"] is True


class TestWinningRuleHandle:
    """BL-0062 (analytics worksheet gap G3) — the §2.6.5 selection must NAME
    its winner, not merely return its outcome.

    This port dropped the winner at the line structurally identical to the TS
    one: ``selected_rule`` was read for its type fields and never for its
    identity. Parity here is not cosmetic — the analytics rule slice is keyed
    on this token, so a port that cannot name the rule is a capability gap.
    """

    def test_names_the_rule_that_produced_the_verdict(self) -> None:
        cfg = _cfg([_rule("f", {"kind": "feature", "enabled": True})])
        assert _derive(cfg, "f")["rule_handle"] == "r_f"

    def test_names_the_denying_rule_too(self) -> None:
        cfg = _cfg([_rule("f", {"kind": "feature", "enabled": False})])
        r = _derive(cfg, "f")
        assert r["allowed"] is False
        assert r["rule_handle"] == "r_f"

    def test_absent_when_no_rule_matched(self) -> None:
        # `no_matching_entitlement_rule`: nothing won, so nothing is named.
        # ABSENT, never None — absence and null are different bytes in a
        # canonical-JSON parity snapshot, and ts/py/rs are byte-compared.
        cfg = _cfg([_rule("other", {"kind": "feature", "enabled": True})])
        r = _derive(cfg, "missing")
        assert r["reason"] == "no_matching_entitlement_rule"
        assert "rule_handle" not in r

    def test_absent_on_no_plan_identity(self) -> None:
        cfg = _cfg([_rule("f", {"kind": "feature", "enabled": True})])
        r = _derive(cfg, "f", plan="   ")  # trims to no identity
        assert r["reason"] == "no_plan_identity"
        assert "rule_handle" not in r


class TestNoMatch:
    def test_no_rule_for_handle(self) -> None:
        cfg = _cfg([_rule("other", {"kind": "feature", "enabled": True})])
        # No rule grants this entitlement to the user's plan → denied (fail closed).
        assert _derive(cfg, "missing") == {
            "status": "denied",
            "allowed": False,
            "reason": "no_matching_entitlement_rule",
        }

    def test_explicit_only_plan_targeting(self) -> None:
        # Rule targets plan "pro"; user on "starter" → no match (plan 34
        # REQ-9: targeting is always explicit).
        cfg = _cfg(
            [
                _rule(
                    "f",
                    {"kind": "feature", "enabled": True},
                    targets=[{"kind": "plan", "id": "pro"}],
                )
            ],
            plans=[
                {"id": "starter", "unique_handle": "starter"},
                {"id": "pro", "unique_handle": "pro"},
            ],
        )
        assert _derive(cfg, "f", plan="starter")["reason"] == "no_matching_entitlement_rule"


class TestUsageEnforcement:
    def _ul(self, enf: str | None) -> dict[str, Any]:
        tf: dict[str, Any] = {"kind": "usage_limit", "limit_value": 10}
        if enf is not None:
            tf["enforcement"] = enf
        return _cfg([_rule("u", tf)])

    def test_under_limit_allowed(self) -> None:
        assert _derive(self._ul("hard_block"), "u", context={"used": 3}) == {
            "status": "allowed",
            "allowed": True,
            "limit": 10,
            "used": 3,
            "remaining": 7,
            "rule_handle": "r_u",
        }

    def test_hard_block(self) -> None:
        assert _derive(self._ul("hard_block"), "u", context={"used": 12}) == {
            "status": "denied",
            "allowed": False,
            "reason": "usage_limit_reached",
            "limit": 10,
            "used": 12,
            "remaining": 0,
            "rule_handle": "r_u",
        }

    def test_block_with_upsell(self) -> None:
        assert _derive(self._ul("block_with_upsell"), "u", context={"used": 12})["reason"] == (
            "usage_limit_reached_block_with_upsell"
        )

    def test_soft_block_pre_v15_alias(self) -> None:
        """The pre-v15 spelling must deny identically, not fall to the default."""
        legacy = _derive(self._ul("soft_block"), "u", context={"used": 12})
        current = _derive(self._ul("block_with_upsell"), "u", context={"used": 12})
        assert legacy == current
        assert legacy["reason"] == "usage_limit_reached_block_with_upsell"

    def test_degrade_is_limited_but_allowed(self) -> None:
        r = _derive(self._ul("degrade"), "u", context={"used": 12})
        assert r == {
            "status": "limited",
            "allowed": True,
            "reason": "usage_limit_reached_degraded",
            "limit": 10,
            "used": 12,
            "remaining": 0,
            "rule_handle": "r_u",
        }

    def test_allow_overage(self) -> None:
        r = _derive(self._ul("allow_overage"), "u", context={"used": 12})
        assert r == {
            "status": "allowed",
            "allowed": True,
            "reason": "usage_limit_reached_overage",
            "limit": 10,
            "used": 12,
            "remaining": 0,
            "rule_handle": "r_u",
        }

    def test_unset_default_limited_not_allowed(self) -> None:
        r = _derive(self._ul(None), "u", context={"used": 12})
        assert r == {
            "status": "limited",
            "allowed": False,
            "reason": "usage_limit_reached",
            "limit": 10,
            "used": 12,
            "remaining": 0,
            "rule_handle": "r_u",
        }


class TestCredits:
    def test_allowance_exhausted(self) -> None:
        cfg = _cfg([_rule("c", {"kind": "credits", "allowance": 5, "enforcement": "hard_block"})])
        assert _derive(cfg, "c", context={"used": 9})["reason"] == ("credit_balance_exhausted")

    def test_initial_grant_fallback_when_no_allowance(self) -> None:
        cfg = _cfg([_rule("c", {"kind": "credits", "initial_grant": 3})])
        assert _derive(cfg, "c", context={"used": 5})["status"] == "limited"
        assert _derive(cfg, "c", context={"used": 1}) == {
            "status": "allowed",
            "allowed": True,
            "limit": 3,
            "used": 1,
            "remaining": 2,
            "rule_handle": "r_c",
        }

    def test_one_time_grant_is_read_under_its_current_name(self) -> None:
        # ST-3163: a canonical Playbook carries only one_time_grant; it must
        # limit, not read as unlimited.
        cfg = _cfg([_rule("c", {"kind": "credits", "one_time_grant": 3})])
        assert _derive(cfg, "c", context={"used": 5})["status"] == "limited"
        assert _derive(cfg, "c", context={"used": 1})["limit"] == 3

    def test_one_time_grant_wins_over_the_old_name_and_null_falls_back(self) -> None:
        # core: `one_time_grant ?? initial_grant`.
        both = _cfg([_rule("c", {"kind": "credits", "one_time_grant": 3, "initial_grant": 9})])
        assert _derive(both, "c", context={"used": 1})["limit"] == 3
        null_new = _cfg(
            [_rule("c", {"kind": "credits", "one_time_grant": None, "initial_grant": 9})]
        )
        assert _derive(null_new, "c", context={"used": 1})["limit"] == 9


class TestCapabilityTierAndUsageResolution:
    def test_capability_tier_emits_current_tier(self) -> None:
        cfg = _cfg([_rule("t", {"kind": "capability_tier", "tier_name": "gold"})])
        assert _derive(cfg, "t") == {
            "status": "allowed",
            "allowed": True,
            "current_tier": "gold",
            "rule_handle": "r_t",
        }

    def test_used_precedence_context_over_balances(self) -> None:
        cfg = _cfg(
            [_rule("u", {"kind": "usage_limit", "limit_value": 10, "enforcement": "hard_block"})]
        )
        # context.used (12) wins over usage_balances (1) → over limit.
        assert _derive(cfg, "u", context={"used": 12}, usage_balances={"u": 1})["allowed"] is False
        # No context → usage_balances consulted.
        assert _derive(cfg, "u", usage_balances={"u": 1})["allowed"] is True


class TestHandleIsTheOnlyIdentity:
    """Plan 191 REQ-1 — `id` is DB-internal and matches NOTHING.

    Both halves of identity resolution — the entitlement reference and the
    plan reference — key on `unique_handle` alone, mirroring
    entitlement-check.ts since plan 120 TASK-4. This port carried the
    pre-plan-120 `id`-or-handle fallback until plan 191 TASK-5, which made
    it DENY where TS granted on any config whose ids differ from its
    handles (every real export: `ent_core_credits` vs `core_credits`).
    Cross-language byte parity is additionally locked by the
    `entitlement_plan_identity_is_handle` fixture.
    """

    @staticmethod
    def _cfg_with_distinct_ids(rule_entitlement_ref: str, plan_target: str) -> dict[str, Any]:
        return {
            "version": "1.0.0",
            "plans": [{"id": "p_9f3", "unique_handle": "pro"}],
            "entitlements": [{"id": "ent_7c1", "unique_handle": "batch_export"}],
            "entitlement_rules": [
                {
                    "id": "er_4d8",
                    "entitlement_id": rule_entitlement_ref,
                    "targets": [{"kind": "plan", "id": plan_target}],
                    "segment_id": None,
                    "type_fields": {"kind": "feature", "enabled": False},
                }
            ],
        }

    def test_rule_entitlement_ref_is_the_handle(self) -> None:
        cfg = self._cfg_with_distinct_ids("batch_export", "pro")
        assert _derive(cfg, "batch_export", plan="pro")["reason"] == "feature_not_enabled_for_plan"

    def test_rule_entitlement_ref_by_db_id_matches_nothing(self) -> None:
        cfg = self._cfg_with_distinct_ids("ent_7c1", "pro")
        assert _derive(cfg, "batch_export", plan="pro") == {
            "status": "denied",
            "allowed": False,
            "reason": "no_matching_entitlement_rule",
        }

    def test_checking_by_entitlement_db_id_resolves_nothing(self) -> None:
        cfg = self._cfg_with_distinct_ids("batch_export", "pro")
        assert _derive(cfg, "ent_7c1", plan="pro")["reason"] == "no_matching_entitlement_rule"

    def test_plan_target_matches_the_handle(self) -> None:
        cfg = self._cfg_with_distinct_ids("batch_export", "pro")
        assert _derive(cfg, "batch_export", plan="pro")["reason"] == "feature_not_enabled_for_plan"

    def test_plan_identity_given_as_db_id_matches_nothing(self) -> None:
        """AC-1 — a context whose only plan signal is `plan.id` fails closed."""
        cfg = self._cfg_with_distinct_ids("batch_export", "pro")
        assert _derive(cfg, "batch_export", plan="p_9f3") == {
            "status": "denied",
            "allowed": False,
            "reason": "no_matching_entitlement_rule",
        }

    def test_plan_target_written_as_db_id_matches_nothing(self) -> None:
        cfg = self._cfg_with_distinct_ids("batch_export", "p_9f3")
        assert _derive(cfg, "batch_export", plan="pro")["reason"] == "no_matching_entitlement_rule"


class TestNoPlanIdentityFailsClosed:
    """Plan 194 REQ-1 — an unresolvable plan identity DENIES.

    The rule filter used to skip the plan check when no identity resolved, so
    every plan-targeted rule matched and a plan-gated entitlement came back
    allowed for a user with no plan. Byte parity with TS and Rust is locked by
    the ``entitlement_no_plan_identity_denies`` fixture.
    """

    @staticmethod
    def _cfg() -> dict[str, Any]:
        return {
            "version": "1.0.0",
            "plans": [{"id": "p_9f3", "unique_handle": "pro"}],
            "entitlements": [{"id": "ent_7c1", "unique_handle": "advanced", "type": "feature"}],
            "entitlement_rules": [
                {
                    "id": "er_4d8",
                    "entitlement_id": "advanced",
                    "targets": [{"kind": "plan", "id": "pro"}],
                    "segment_id": None,
                    "type_fields": {"kind": "feature", "enabled": True},
                }
            ],
        }

    def test_the_targeted_handle_still_grants(self) -> None:
        assert _derive(self._cfg(), "advanced", plan="pro")["allowed"] is True

    @pytest.mark.parametrize("plan", ["", "   ", None])
    def test_unresolvable_identity_denies(self, plan: str | None) -> None:
        assert _derive(self._cfg(), "advanced", plan=plan) == {
            "status": "denied",
            "allowed": False,
            "reason": "no_plan_identity",
        }

    def test_reason_is_distinct_from_an_untargeted_plan(self) -> None:
        # Both deny, but a dashboard has to tell a broken integration apart
        # from a correctly-gated user, so the reasons must not collapse.
        no_identity = _derive(self._cfg(), "advanced", plan="")
        untargeted = _derive(self._cfg(), "advanced", plan="starter")
        assert no_identity["allowed"] is False
        assert untargeted["allowed"] is False
        assert no_identity["reason"] != untargeted["reason"]


class TestSegmentDimensionLookup:
    """Plan 234 TASK-2: the segment->dimension lookup is keyed by HANDLE.

    Rule ``segment_ids`` are handle-valued (plan 120 TASK-4). Keying the
    lookup by ``id`` made every lookup miss whenever ids differ from handles
    (i.e. every real export), collapsing all rule segments into ``__no_dim__``
    and degrading cross-dimension AND to flat OR - a grant where TS denies.
    Cross-language byte parity additionally locked by the
    ``entitlement_segment_dimensions`` / ``entitlement_segment_no_dim_bucket``
    parity fixtures.
    """

    def _cfg_with_segments(self) -> dict[str, Any]:
        rule = _rule("f", {"kind": "feature", "enabled": True})
        rule["segment_ids"] = ["emea", "admins"]
        cfg = _cfg([rule])
        cfg["segments"] = [
            {"id": "seg_01", "handle": "emea", "dimension_id": "region"},
            {"id": "seg_03", "handle": "admins", "dimension_id": "role"},
        ]
        return cfg

    def test_cross_dimension_and_denies_when_one_dimension_unheld(self) -> None:
        cfg = self._cfg_with_segments()
        assert _derive(cfg, "f", segment_ids={"emea"}) == {
            "status": "denied",
            "allowed": False,
            "reason": "no_matching_entitlement_rule",
        }

    def test_cross_dimension_and_grants_when_both_dimensions_held(self) -> None:
        cfg = self._cfg_with_segments()
        assert _derive(cfg, "f", segment_ids={"emea", "admins"}) == {
            "status": "allowed",
            "allowed": True,
            "rule_handle": "r_f",
        }


class TestSeatAndTierVocabulary:
    """Plan 234 TASK-3 - focused seat-kind rule tests (coverage-map gap A.6:
    no engine ever constructed one) and the two tier vocabularies. Mirrors
    the scaffold TS tests case for case; byte parity additionally locked by
    entitlement_rule_seat_included_count / entitlement_rule_tiered_vocabulary.
    """

    def _pair(self, included_count: int) -> dict[str, Any]:
        seat = _rule("f", {"kind": "seat", "included_count": included_count})
        limit = _rule("f", {"kind": "usage_limit", "limit_value": 2})
        limit["id"] = "r_f_limit"
        return _cfg([seat, limit])

    def test_seat_rule_reports_included_allowance_without_enforcement(self) -> None:
        cfg = _cfg([_rule("f", {"kind": "seat", "included_count": 5})])
        assert _derive(cfg, "f", context={"used": 3}) == {
            "status": "allowed",
            "allowed": True,
            "rule_handle": "r_f",
            "limit": 5,
            "used": 3,
            "remaining": 2,
        }

    def test_included_count_scores_most_permissive_selection(self) -> None:
        # included_count 5 outscores limit_value 2 -> seat rule shapes -> allowed.
        # BL-0062: rule_handle names WHICH rule shaped it, so the selection is
        # asserted directly instead of being inferred from the numbers.
        assert _derive(self._pair(5), "f", context={"used": 3}) == {
            "status": "allowed",
            "allowed": True,
            "rule_handle": "r_f",
            "limit": 5,
            "used": 3,
            "remaining": 2,
        }
        # included_count 1 is outscored -> usage_limit shapes -> limited.
        assert _derive(self._pair(1), "f", context={"used": 3}) == {
            "status": "limited",
            "allowed": False,
            "reason": "usage_limit_reached",
            "limit": 2,
            "used": 3,
            "remaining": 0,
            "rule_handle": "r_f_limit",
        }

    def test_tiered_lowering_vocabulary_is_not_evaluated(self) -> None:
        # The bundle lowering emits {kind:'tiered', tier_value}; the evaluator
        # reads {kind:'capability_tier', tier_name}. Tiered-vocabulary rules
        # fall to the unknown-kind default: allowed, NO current_tier.
        cfg = _cfg([_rule("f", {"kind": "tiered", "tier_value": "gold"})])
        assert _derive(cfg, "f") == {"status": "allowed", "allowed": True, "rule_handle": "r_f"}


class TestUnrecognisedKindsFailClosed:
    """BL-0514 — a kind the evaluator does not recognise, and a non-access
    kind, deny instead of falling to the old allow default. Mirrors
    entitlement-check.test.ts "unrecognised and non-access kinds fail closed".
    """

    @pytest.fixture(autouse=True)
    def _fresh_warning_state(self) -> Iterator[None]:
        _warned_non_access_handles.clear()
        yield
        _warned_non_access_handles.clear()

    def test_unknown_kind_denies(self) -> None:
        cfg = _cfg([_rule("f", {"kind": "teleportation"})])
        assert _derive(cfg, "f") == {
            "status": "denied",
            "allowed": False,
            "reason": "unknown_entitlement_kind",
            "rule_handle": "r_f",
        }

    def test_unknown_kind_from_entitlement_type_denies(self) -> None:
        cfg = _cfg([{**_rule("f", {}), "type_fields": None}])
        cfg["entitlements"] = [{"unique_handle": "f", "type": "teleportation"}]
        assert _derive(cfg, "f")["reason"] == "unknown_entitlement_kind"

    def test_absent_kind_denies(self) -> None:
        cfg = _cfg([_rule("f", {})])
        assert _derive(cfg, "f")["reason"] == "unknown_entitlement_kind"

    @pytest.mark.parametrize("kind", ["rate_limit", "price_per_unit"])
    def test_non_access_kind_denies(self, kind: str) -> None:
        cfg = _cfg([_rule("f", {"kind": kind})])
        assert _derive(cfg, "f") == {
            "status": "denied",
            "allowed": False,
            "reason": "not_access_entitlement_kind",
            "rule_handle": "r_f",
        }

    def test_single_handle_check_warns_once_and_the_map_never_warns(self) -> None:
        cfg = _cfg([_rule("f", {"kind": "rate_limit"})])
        cfg["entitlements"] = [{"unique_handle": "f", "type": "rate_limit"}]
        base: dict[str, Any] = {
            "current_plan_handle": "starter",
            "segment_ids": set(),
            "usage_balances": {},
            "playbook": cfg,
        }
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            # The all-handles map (what the placement resolver reads) is not a can() call.
            mapped = derive_effective_entitlements(base, {})  # type: ignore[arg-type]
            assert mapped["f"]["reason"] == "not_access_entitlement_kind"
            assert caught == []

            first = derive_effective_entitlement(handle="f", **base)
            derive_effective_entitlement(handle="f", **base)
        assert first["result"]["reason"] == "not_access_entitlement_kind"
        assert len(caught) == 1
        assert '"f"' in str(caught[0].message)
        assert "not_access_entitlement_kind" in str(caught[0].message)

    def test_seat_keeps_its_allow(self) -> None:
        # `seat` is shaped since BUG-554: allowed, with its seat allowance.
        cfg = _cfg([_rule("f", {"kind": "seat", "included_count": 5})])
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            result = _derive(cfg, "f")
            assert result is not None
            assert result["status"] == "allowed"
            assert result["allowed"] is True
            assert result.get("limit") == 5
            assert result.get("rule_handle") == "r_f"

    def test_ir_spellings_keep_the_plain_allow(self) -> None:
        for kind in ("seats", "tiered"):
            cfg = _cfg([_rule("f", {"kind": kind})])
            assert _derive(cfg, "f") == {"status": "allowed", "allowed": True, "rule_handle": "r_f"}
