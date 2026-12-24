//! `LocalRuntime` — the composition layer.
//!
//! Mirrors `server-python/tests/runtime/test_local_runtime.py` and
//! `tests/decisions/test_engine.py`. The pipeline is **providers →
//! resolver → category-aware suppression → caps**, and most of what matters here is *which*
//! stage answers first.

use serde_json::{json, Value};

use revturbine::adapters::{create_static_providers, EntitlementPolicy, StaticProviderOptions};
use revturbine::runtime::{LocalRuntime, PlacementDecisionInput};
use revturbine::state::TreatmentInteractionInput;

fn config() -> Value {
    json!({
        "version": "1",
        "entitlements": [{ "unique_handle": "exports", "type": "usage_limit" }],
        "placement_slots": [{
            "id": "slot_banner",
            "surface_type": "banner",
            "template": "banner_placement",
            "placement_handle": "pl_banner"
        }],
        "placements": [{
            "id": "pl_banner",
            "category": "upsell",
            "order": 0,
            "payloads": [{
                "id": "pay_1",
                "status": "active",
                "surfaces": [{
                    "template_id": "banner_placement",
                    "fields": { "header": "Hello", "body": "Body" },
                    "ctas": [{ "label": "Go", "path": "view_plans" }],
                }],
            }],
        }],
    })
}

fn runtime(opts: StaticProviderOptions) -> LocalRuntime {
    let cfg = config();
    let providers = create_static_providers(&cfg, &opts);
    LocalRuntime::new(cfg, providers, "tenant_1", "user_1")
}

fn plan_opts() -> StaticProviderOptions {
    StaticProviderOptions {
        plan_handle: Some("starter".into()),
        ..Default::default()
    }
}

fn input() -> PlacementDecisionInput {
    PlacementDecisionInput {
        placement_id: "pl_banner".into(),
        user_id: "user_1".into(),
    }
}

fn dismissal() -> TreatmentInteractionInput<'static> {
    TreatmentInteractionInput {
        placement_id: "pl_banner",
        user_id: "user_1",
        treatment_id: None,
        interaction_type: "dismiss",
        interaction_at: None,
        metadata: None,
    }
}

// ── Placement pipeline ──────────────────────────────────────────────────────

#[test]
fn direct_slot_fallback_reason_matches_shared_fixture() {
    let fixture: Value = serde_json::from_str(include_str!(
        "../../tests/parity/slot-list-reasons/direct-fallback.json"
    ))
    .unwrap();
    let playbook = fixture["playbook"].clone();
    let providers = create_static_providers(&playbook, &StaticProviderOptions::default());
    let mut runtime = LocalRuntime::new(playbook, providers, "tenant_1", "user_1");
    for scenario in fixture["cases"].as_array().unwrap() {
        let decision = runtime
            .get_placement(&json!({ "slot_id": scenario["slot_id"] }))
            .unwrap();
        assert_eq!(decision["visible"], scenario["visible"]);
        assert_eq!(decision["output"]["output_id"], scenario["output_id"]);
        assert_eq!(decision["reason_codes"], scenario["reason_codes"]);
    }
}

// Plan 254: conversion is analytics; current targeting determines eligibility.

#[test]
fn a_confirmed_conversion_keeps_current_inputs_eligible() {
    let mut rt = runtime(plan_opts());
    assert_eq!(rt.get_placement_decision(&input())["visible"], json!(true));

    rt.impression_history_mut()
        .record_conversion("pl_banner", None);

    let d = rt.get_placement_decision(&input());
    assert_eq!(d["visible"], json!(true));
    assert_eq!(
        rt.impression_history_mut().query_history(None)[0].outcome,
        "cta_completed"
    );
}

#[test]
fn conversion_of_another_placement_does_not_change_eligibility() {
    let mut rt = runtime(plan_opts());
    rt.impression_history_mut()
        .record_conversion("some_other_placement", None);

    assert_eq!(rt.get_placement_decision(&input())["visible"], json!(true));
}

#[test]
fn resolves_a_placement_through_the_full_pipeline() {
    let mut rt = runtime(plan_opts());
    let d = rt.get_placement_decision(&input());

    assert_eq!(d["visible"], json!(true));
    assert_eq!(d["content"]["header"], json!("Hello"));
    assert_eq!(d["decision_source"], json!("fallback"));
}

#[test]
fn component_type_is_canonical_and_surface_type_remains_an_alias() {
    let mut rt = runtime(plan_opts());
    let canonical = rt.get_placement(&json!({ "component_type": "banner" }));
    let alias = rt.get_placement(&json!({ "surface_type": "banner" }));
    let precedence = rt.get_placement(&json!({
        "component_type": "banner",
        "surface_type": "modal"
    }));

    assert_eq!(
        canonical.as_ref().map(|d| &d["visible"]),
        Some(&json!(true))
    );
    assert_eq!(alias.as_ref().map(|d| &d["visible"]), Some(&json!(true)));
    assert_eq!(
        precedence.as_ref().map(|d| &d["visible"]),
        Some(&json!(true))
    );
}

#[test]
fn interaction_suppression_applies_after_category_resolution() {
    // Resolve the actual category before applying the interaction window.
    let mut rt = runtime(plan_opts());
    assert_eq!(rt.get_placement_decision(&input())["visible"], json!(true));

    rt.track_interaction(&dismissal());
    let d = rt.get_placement_decision(&input());

    assert_eq!(d["visible"], json!(false));
    assert_eq!(
        d["decision_source"],
        json!("fallback"),
        "retain the resolved decision source"
    );
    assert_eq!(d["reason_codes"], json!(["suppressed_by_dismiss_cooldown"]));
    assert_eq!(
        d["suppression_reason"],
        json!("suppressed_by_dismiss_cooldown")
    );
    assert!(
        d.get("output").is_some(),
        "the actual placement was resolved before suppression"
    );
}

#[test]
fn clearing_suppression_restores_the_decision() {
    let mut rt = runtime(plan_opts());
    rt.track_interaction(&dismissal());
    assert_eq!(rt.get_placement_decision(&input())["visible"], json!(false));

    rt.clear_suppression("pl_banner", "user_1");
    assert_eq!(rt.get_placement_decision(&input())["visible"], json!(true));
}

#[test]
fn a_batch_preserves_input_order() {
    // Order is decision-semantic — the batch fixture asserts it end to end.
    let mut rt = runtime(plan_opts());
    let inputs = vec![
        PlacementDecisionInput {
            placement_id: "missing_a".into(),
            user_id: "user_1".into(),
        },
        input(),
        PlacementDecisionInput {
            placement_id: "missing_b".into(),
            user_id: "user_1".into(),
        },
    ];
    let out = rt.get_placement_decisions(&inputs);

    assert_eq!(out.len(), 3);
    assert_eq!(out[0]["placement_id"], json!("missing_a"));
    assert_eq!(out[1]["placement_id"], json!("pl_banner"));
    assert_eq!(out[1]["visible"], json!(true));
    assert_eq!(out[2]["placement_id"], json!("missing_b"));
}

// ── Cap enforcement ─────────────────────────────────────────────────────────

fn config_with_caps() -> Value {
    let mut c = config();
    c["placements"][0]["payloads"][0]["surfaces"][0]["fields"]["caps"] =
        json!({ "max_per_period": { "count": 1, "period": "day" } });
    c
}

#[test]
fn caps_suppress_a_repeat_presentation_but_keep_the_output() {
    let cfg = config_with_caps();
    let providers = create_static_providers(&cfg, &plan_opts());
    let mut rt = LocalRuntime::new(cfg, providers, "tenant_1", "user_1");

    let first = rt.get_placement_decision(&input());
    assert_eq!(first["visible"], json!(true), "first presentation allowed");

    let second = rt.get_placement_decision(&input());
    assert_eq!(second["visible"], json!(false));
    assert_eq!(
        second["suppression_reason"],
        json!("suppressed_by_payload_cap_day")
    );
    assert!(
        second.get("output").is_some(),
        "the output stays attached — the decision was made, then capped",
    );
}

#[test]
fn cap_enforcement_can_be_turned_off() {
    let cfg = config_with_caps();
    let providers = create_static_providers(&cfg, &plan_opts());
    let mut rt =
        LocalRuntime::new(cfg, providers, "tenant_1", "user_1").with_caps_enforcement(false);

    for _ in 0..5 {
        assert_eq!(rt.get_placement_decision(&input())["visible"], json!(true));
    }
}

#[test]
fn an_invisible_decision_does_not_consume_the_cap_budget() {
    // Otherwise a suppressed placement would burn the user's allowance and
    // never recover.
    let cfg = config_with_caps();
    let providers = create_static_providers(&cfg, &plan_opts());
    let mut rt = LocalRuntime::new(cfg, providers, "tenant_1", "user_1");

    rt.track_interaction(&dismissal());
    for _ in 0..3 {
        rt.get_placement_decision(&input()); // suppressed, never presented
    }
    rt.clear_suppression("pl_banner", "user_1");

    assert_eq!(
        rt.get_placement_decision(&input())["visible"],
        json!(true),
        "the cap budget was untouched while suppressed",
    );
}

// ── Entitlements ────────────────────────────────────────────────────────────
//
// D-61 (Kent, 2026-10-06): `check_entitlement` is the effective answer (see
// tests/effective_entitlement.rs). The four tests below pin the ENGINE's
// provider-snapshot semantics — TS `runtime.engine.checkEntitlement`, Python's
// `DecisionEngine.check_entitlement` — so they call `engine_check_entitlement`.

#[test]
fn a_provider_backed_entitlement_reports_its_default_policy() {
    let rt = runtime(plan_opts());
    let r = rt.engine_check_entitlement("exports", None);
    assert!(r.allowed);
    assert_eq!(r.status, "allowed");
    assert_eq!(r.reason.as_deref(), Some("static_config_default_allow"));
}

#[test]
fn an_unknown_handle_falls_to_the_default_policy_which_fails_closed() {
    // D-61: the engine's default policy is `deny`; `allow` is an explicit
    // opt-in. Mirrors e2e.test.ts "an UNKNOWN handle follows the default
    // policy, which fails closed (D-61)".
    let deny = runtime(plan_opts());
    let r = deny.engine_check_entitlement("not_configured", None);
    assert!(!r.allowed);
    assert_eq!(
        r.reason.as_deref(),
        Some("entitlement_not_found_default_deny")
    );

    let cfg = config();
    let providers = create_static_providers(&cfg, &plan_opts());
    let allow = LocalRuntime::new(cfg, providers, "tenant_1", "user_1")
        .with_entitlement_policy(EntitlementPolicy::Allow);
    let r2 = allow.engine_check_entitlement("not_configured", None);
    assert!(r2.allowed);
    assert_eq!(
        r2.reason.as_deref(),
        Some("entitlement_not_found_default_allow")
    );
}

#[test]
fn usage_counters_ride_along_on_the_result() {
    let rt = runtime(StaticProviderOptions {
        usage: Some(json!({ "exports": { "used": 3, "limit": 10 } })),
        ..plan_opts()
    });
    let r = rt.engine_check_entitlement("exports", None);
    assert!(r.allowed);
    assert_eq!(
        r.limit.as_ref().and_then(serde_json::Number::as_f64),
        Some(10.0)
    );
    assert_eq!(
        r.used.as_ref().and_then(serde_json::Number::as_f64),
        Some(3.0)
    );
    assert_eq!(
        r.remaining.as_ref().and_then(serde_json::Number::as_f64),
        Some(7.0)
    );
}

#[test]
fn caller_supplied_usage_enforces_the_limit() {
    let rt = runtime(StaticProviderOptions {
        usage: Some(json!({ "exports": { "used": 0, "limit": 10 } })),
        ..plan_opts()
    });

    let under = rt.engine_check_entitlement("exports", Some(&json!({ "used": 9 })));
    assert!(under.allowed, "under the limit");

    let at = rt.engine_check_entitlement("exports", Some(&json!({ "used": 10 })));
    assert!(!at.allowed, "AT the limit is exceeded — the check is >=");
    assert_eq!(at.reason.as_deref(), Some("usage_limit_exceeded"));
    assert_eq!(
        at.remaining.as_ref().and_then(serde_json::Number::as_f64),
        Some(0.0)
    );
}

#[test]
fn a_configured_rule_is_authoritative_over_the_provider_default() {
    // Plan 133. A rule assigning the entitlement to the user's plan shapes
    // the result; the provider's default-policy status does not survive it.
    let mut cfg = config();
    cfg["entitlement_rules"] = json!([{
        "id": "r1",
        "entitlement_id": "exports",
        "targets": [{ "kind": "plan", "id": "starter" }],
        "kind": "feature",
        "enabled": true,
    }]);
    let providers = create_static_providers(&cfg, &plan_opts());
    let rt = LocalRuntime::new(cfg, providers, "tenant_1", "user_1");

    let r = rt.check_entitlement("exports", None);
    assert!(r.allowed);
    assert_ne!(
        r.reason.as_deref(),
        Some("static_config_default_allow"),
        "the rule shaped the result, not the provider default",
    );
}

/// A runtime whose one rule assigns `exports` to `starter` with `kind`; the
/// static provider entry for `exports` is the default ALLOW.
fn single_kind_runtime(kind: &str) -> LocalRuntime {
    let mut cfg = config();
    cfg["entitlement_rules"] = json!([{
        "id": "r_kind",
        "entitlement_id": "exports",
        "targets": [{ "kind": "plan", "id": "starter" }],
        "kind": kind,
    }]);
    let providers = create_static_providers(&cfg, &plan_opts());
    LocalRuntime::new(cfg, providers, "tenant_1", "user_1")
}

#[test]
fn an_unrecognised_rule_kind_denies_instead_of_the_static_default_allow() {
    // BL-0514. Mirrors e2e.test.ts "a matched rule of an unrecognised kind
    // denies with unknown_entitlement_kind". It used to fall through to the
    // provider entry, which reported static_config_default_allow.
    let r = single_kind_runtime("metered").engine_check_entitlement("exports", None);
    assert_eq!(
        serde_json::to_value(&r).unwrap(),
        json!({
            "status": "denied",
            "allowed": false,
            "reason": "unknown_entitlement_kind",
            "rule_handle": "r_kind",
        })
    );
}

#[test]
fn a_non_access_rule_kind_denies_instead_of_the_static_default_allow() {
    // BL-0514: rate limits and per-unit prices are not access decisions.
    for kind in ["rate_limit", "price_per_unit"] {
        let r = single_kind_runtime(kind).engine_check_entitlement("exports", None);
        assert_eq!(
            serde_json::to_value(&r).unwrap(),
            json!({
                "status": "denied",
                "allowed": false,
                "reason": "not_access_entitlement_kind",
                "rule_handle": "r_kind",
            }),
            "{kind}"
        );
    }
}

#[test]
fn a_seat_rule_still_defers_to_the_provider_entry() {
    // The IR seat spelling `seats` stays provider-deferred, as in scaffold
    // #599 and the Python port ("a recognised unshaped kind (seats) falls
    // through"). `seat` itself is shaped since BUG-554 (it carries its own
    // allowance), so it no longer reaches the provider entry.
    let r = single_kind_runtime("seats").engine_check_entitlement("exports", None);
    assert!(r.allowed);
    assert_eq!(r.reason.as_deref(), Some("static_config_default_allow"));
}

#[test]
fn a_configured_entitlement_with_no_matching_rule_is_denied() {
    // Kent's 2026-07-13 ruling: fail closed. A rules provider that assigns
    // the entitlement to some OTHER plan denies it here.
    let mut cfg = config();
    cfg["entitlement_rules"] = json!([{
        "id": "r1",
        "entitlement_id": "exports",
        "targets": [{ "kind": "plan", "id": "enterprise" }],
        "kind": "feature",
    }]);
    let providers = create_static_providers(&cfg, &plan_opts());
    let rt = LocalRuntime::new(cfg, providers, "tenant_1", "user_1");

    let r = rt.check_entitlement("exports", None);
    assert!(!r.allowed);
    assert_eq!(r.reason.as_deref(), Some("no_matching_entitlement_rule"));
}

#[test]
fn with_no_entitlements_provider_the_config_evaluator_takes_over() {
    // An ABSENT provider — not an empty one — is what routes to the
    // Playbook-rule fallback.
    let cfg = json!({
        "version": "1",
        "entitlements": [{ "unique_handle": "exports", "type": "feature" }],
        "entitlement_rules": [{
            "id": "r1", "entitlement_id": "exports", "kind": "feature",
            "targets": [{ "kind": "plan", "id": "starter" }], "enabled": true,
        }],
    });
    // Providers built from a config with NO entitlements array → no provider.
    let providers = create_static_providers(&json!({}), &plan_opts());
    assert!(providers.get("entitlements").is_none());

    let rt = LocalRuntime::new(cfg, providers, "tenant_1", "user_1");
    let r = rt.check_entitlement("exports", None);
    assert_ne!(
        r.reason.as_deref(),
        Some("no_entitlement_provider"),
        "the fallback answered rather than the provider-absent default",
    );
}
