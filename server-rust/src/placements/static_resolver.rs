//! The static placement resolver.
//!
//! Builds a candidate index from a Playbook once, then answers placement
//! decisions against it. This is the orchestrator: it drives the trigger
//! readers ([`super::local_resolver`]) and the four gates
//! ([`super::entitlement_gate_gating`] and friends) over the candidates, picks
//! a winner, and shapes the decision.
//!
//! # Content-linked overlay (plan 77)
//!
//! When the Playbook ships content-linked payloads plus the message blocks
//! they point at, the winner's display copy is re-resolved against the user's
//! segments and overlaid. **Selection is unchanged** — only display fields are
//! swapped, and the `__`-prefixed meta keys survive because the existing
//! content is spread first.
//!
//! The TS routes this through a `PlacementContentLookupProvider`. That provider
//! is a static lookup over three arrays, and its resolution path is
//! `resolve_payload_for_user` restricted to flat-OR segment matching — so this
//! calls that function directly with `segment_dimensions: None` rather than
//! introducing a trait whose only implementation would be the static one.
//!
//! Source: revturbine-scaffold/src/placements/controllers/local-resolver.ts

use std::cmp::Ordering;
use std::collections::HashMap;

use serde_json::{json, Map, Value};

use super::cta_resolution::{
    authored_surface_ctas, overlay_ctas, project_compatibility, resolve_ctas,
};
use super::entitlement_gate_gating::{matches_entitlement_gate_trigger, EntitlementGateTrigger};
use super::local_resolver::{
    decision_content, has_unknown_trigger_type, header_str, is_finite_number, normalize_cta_path,
    read_entitlement_handle_from_trigger, read_json_entitlement_gate_trigger,
    read_json_qualifier_trigger, read_json_threshold_trigger, read_slot_id_from_trigger,
};
use super::payload_resolution::{js_string, next_token, resolve_payload_for_user};
use super::qualifier_gating::{matches_qualifier_trigger, QualifierTrigger};
use super::selection::category_bucket;
use super::threshold_gating::{
    compute_consumed_percent, matches_threshold_trigger, ThresholdTrigger,
};
use super::trial_gating::{
    apply_milestone_supersession, compute_user_elapsed_percent, matches_trial_trigger,
    normalize_json_trigger, TrialCandidate, TrialTrigger,
};
use crate::js_num::js_math_round;
use crate::rules::plan_eligibility::{
    evaluate_plan_eligibility, PlanEligibilityContext, PlanEligibilityRule,
};
use crate::rules::segment_eligibility::{
    evaluate_segment_eligibility, SegmentEligibilityContext, SegmentEligibilityRule,
};
use crate::state::{ImpressionHistory, InMemoryImpressionStore};

/// Vendored from @revt-eng/schema 0.1.260 DEFAULT_TEMPLATE_COMPONENT_TYPES.
const DEFAULT_TEMPLATE_COMPONENT_TYPES: &[(&str, &str)] = &[
    ("button", "button"),
    ("plans_page_ctas", "in_page"),
    ("plans_page_full", "full_page"),
    ("inline_gate_message", "inline"),
    ("tooltip", "tooltip"),
    ("in_page_card", "in_page"),
    ("usage_counter", "in_page"),
    ("credit_counter", "in_page"),
    ("trial_counter", "in_page"),
    ("banner", "banner"),
    ("modal_optional", "modal"),
    ("modal_blocking", "modal"),
    ("toast", "toast"),
    ("email", "email"),
    ("sms", "sms"),
    ("push", "push"),
    ("cli", "cli"),
    ("agent_connector", "agent"),
    ("custom_in_app", "custom"),
];

/// Legacy template id -> canonical default template id. Customer Playbooks that
/// predate the canonical ids still load. Mirrors scaffold LEGACY_TEMPLATE_ALIASES.
const LEGACY_TEMPLATE_ALIASES: &[(&str, &str)] = &[
    ("toast_message", "toast"),
    ("push_notification", "push"),
    ("plans_pricing_ctas", "plans_page_ctas"),
    ("plans_pricing_full", "plans_page_full"),
    ("credit_balance_counter", "credit_counter"),
    ("modal_overlay", "modal_optional"),
    ("banner_placement", "banner"),
];

/// The id's equivalence class: itself, its canonical id (if it is a legacy
/// alias), then every legacy id aliasing that canonical id. Custom ids return
/// just `[id]`. Mirrors scaffold `templateIdEquivalents`.
#[must_use]
pub fn template_id_equivalents(id: &str) -> Vec<String> {
    let canonical = LEGACY_TEMPLATE_ALIASES
        .iter()
        .find_map(|(legacy, target)| (*legacy == id).then_some(*target))
        .unwrap_or(id);
    let mut out = vec![id.to_string()];
    let rest = std::iter::once(canonical).chain(
        LEGACY_TEMPLATE_ALIASES
            .iter()
            .filter(|(_, target)| *target == canonical)
            .map(|(legacy, _)| *legacy),
    );
    for c in rest {
        if !out.iter().any(|o| o == c) {
            out.push(c.to_string());
        }
    }
    out
}

/// DEFAULT_TEMPLATE_COMPONENT_TYPES + each legacy alias mapped to its canonical
/// id's component type + `full_page`.
fn built_in_template_component_types() -> HashMap<String, String> {
    let mut map: HashMap<String, String> = DEFAULT_TEMPLATE_COMPONENT_TYPES
        .iter()
        .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
        .collect();
    for (legacy, canonical) in LEGACY_TEMPLATE_ALIASES {
        if let Some((_, component)) = DEFAULT_TEMPLATE_COMPONENT_TYPES
            .iter()
            .find(|(id, _)| id == canonical)
        {
            map.insert((*legacy).to_string(), (*component).to_string());
        }
    }
    map.insert("full_page".to_string(), "full_page".to_string());
    map
}

fn resolve_component_type(value: &str) -> Option<&str> {
    const COMPONENT_TYPES: &[&str] = &[
        "banner",
        "modal",
        "tooltip",
        "sidebar",
        "inline",
        "toast",
        "fullscreen",
        "email",
        "sms",
        "push",
        "in_page",
        "button",
        "full_page",
        "agent",
        "cli",
        "custom",
    ];
    if COMPONENT_TYPES.contains(&value) {
        return Some(value);
    }
    DEFAULT_TEMPLATE_COMPONENT_TYPES
        .iter()
        .find_map(|(template, component)| (*template == value).then_some(*component))
}

/// Slot category → the entry categories it prefers.
fn preferred_categories(slot_category: &str) -> Option<&'static [&'static str]> {
    match slot_category {
        "gated" => Some(&["gated"]),
        "fixed" => Some(&["fixed"]),
        "triggered" => Some(&[
            "usage_credit_seat",
            "trials",
            "other_conversion",
            "retention",
        ]),
        _ => None,
    }
}

/// Substitute `{{token}}` markers, sourcing values from `tokens`.
///
/// An absent or null value leaves a **whitespace-collapsed** literal —
/// `{{ name }}` becomes `{{name}}`. That differs from
/// [`super::payload_resolution::resolve_tokens`], which preserves the original
/// match verbatim, and the difference is load-bearing for byte parity.
///
/// Source: local-resolver.ts:62-67
#[must_use]
pub fn interpolate_string_tokens(template: &str, tokens: &Map<String, Value>) -> String {
    let mut out = String::with_capacity(template.len());
    let mut cursor = 0usize;

    while let Some((start, end, name)) = next_token(template, cursor) {
        out.push_str(&template[cursor..start]);
        match tokens.get(name).filter(|v| !v.is_null()) {
            Some(v) => out.push_str(&js_string(v)),
            // Collapsed, NOT the original slice.
            None => {
                out.push_str("{{");
                out.push_str(name);
                out.push_str("}}");
            }
        }
        cursor = end;
    }
    out.push_str(&template[cursor..]);
    out
}

/// Interpolate string-valued content fields, using the content map itself as
/// the token source.
///
/// Source: local-resolver.ts:69-79
#[must_use]
pub fn interpolate_content_tokens(content: &Map<String, Value>) -> Map<String, Value> {
    content
        .iter()
        .map(|(k, v)| {
            let out = match v {
                Value::String(s) => Value::String(interpolate_string_tokens(s, content)),
                other => other.clone(),
            };
            (k.clone(), out)
        })
        .collect()
}

/// The overlay slot's fixed id (sdk.md §3): the one slot where a slot default
/// is an ordinary candidate.
pub const OVERLAY_SLOT_ID: &str = "overlay";

fn strings(value: &Value) -> Vec<String> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect()
}

/// One indexed candidate: its output plus every normalized trigger.
#[derive(Debug, Clone)]
struct CandidateOutput {
    output: Value,
    entry_order: i64,
    /// Authored position of this payload within its placement entry (BL-0122).
    /// Every payload of an entry is a candidate in its own right, so ranking
    /// needs a within-entry key: drag precedence is the authored array order,
    /// not the lexicographic `output_id`. Mirrors the TS `payloadOrder`.
    payload_order: usize,
    entry_category: Option<String>,
    trigger_entitlement_handle: Option<String>,
    trigger_slot_id: Option<String>,
    moment_names: Option<Vec<String>>,
    target_slot_ids: Vec<String>,
    /// ST-9991: the entry is its slot's default (`slot_default: true`, a Fixed
    /// placement). Read from the raw Playbook entry, so it works before the
    /// vendored types carry the field.
    slot_default: bool,
    trial_trigger: Option<TrialTrigger>,
    threshold_trigger: Option<ThresholdTrigger>,
    qualifier_trigger: Option<QualifierTrigger>,
    entitlement_gate_trigger: Option<EntitlementGateTrigger>,
    /// BL-0514: the entry's trigger names a `type` this resolver does not
    /// know. No gate can be evaluated for it, so the candidate never shows.
    unknown_trigger_type: bool,
}

// ── Prioritization (D-59, 2026-10-06; placement-prioritization.md §2–§3, §6) ──

impl CandidateOutput {
    /// The entry category, else the output's (TS `entryCategory ?? output.category`).
    fn ranking_category(&self) -> String {
        self.entry_category
            .clone()
            .or_else(|| s(&self.output, "category"))
            .unwrap_or_default()
    }
}

/// §6 usage milestones: among fired threshold candidates on the same
/// entitlement and threshold kind, only the highest threshold survives. Equal
/// thresholds both survive and fall to drag order. Non-threshold candidates
/// pass through untouched.
///
/// Source: local-resolver.ts applyThresholdMilestoneSupersession
fn apply_threshold_milestone_supersession(
    candidates: &[CandidateOutput],
    idxs: Vec<usize>,
) -> Vec<usize> {
    let mut highest: HashMap<(&str, &str), f64> = HashMap::new();
    for i in &idxs {
        if let Some(t) = candidates[*i].threshold_trigger.as_ref() {
            let key = (t.kind.as_str(), t.entitlement_handle.as_str());
            match highest.get(&key) {
                Some(h) if t.threshold_percent <= *h => {}
                _ => {
                    highest.insert(key, t.threshold_percent);
                }
            }
        }
    }
    idxs.into_iter()
        .filter(|i| {
            candidates[*i].threshold_trigger.as_ref().is_none_or(|t| {
                highest
                    .get(&(t.kind.as_str(), t.entitlement_handle.as_str()))
                    .is_some_and(|h| t.threshold_percent == *h)
            })
        })
        .collect()
}

/// §3.2 two-stage urgency for tier 3 (usage/credit/seat + trials): class
/// first (1 trial transition, 2 limit reached or exceeded, 3 approaching /
/// trial milestone in progress), then proximity (higher = closer), capped at
/// 100 so over-limit candidates tie and fall to drag order.
///
/// Source: local-resolver.ts tier3Urgency
fn tier3_urgency(
    c: &CandidateOutput,
    entitlements_state: Option<&Value>,
    user_elapsed_percent: Option<f64>,
) -> (i64, f64) {
    if let Some(trial) = c.trial_trigger.as_ref() {
        return match trial {
            TrialTrigger::Started | TrialTrigger::Ended | TrialTrigger::Converted => (1, 0.0),
            _ => (3, user_elapsed_percent.unwrap_or(0.0).min(100.0)),
        };
    }
    if let Some(threshold) = c.threshold_trigger.as_ref() {
        let consumed = compute_consumed_percent(threshold, entitlements_state);
        if consumed.is_some_and(|p| p >= 100.0) {
            return (2, 100.0);
        }
        return (3, consumed.unwrap_or(0.0));
    }
    (3, 0.0)
}

/// Tiebreak between the two categories that share a tier. Studio drag order
/// restarts at 0 per category, so equal `order` across Usage/Credit/Seat and
/// Trials (tier 3), or Conversion/Expansion and Retention (tier 4), resolves
/// in the All Placements view's group order — never by database row order.
///
/// Source: local-resolver.ts sharedTierCategoryRank
fn shared_tier_category_rank(category: &str) -> i64 {
    let normalized = category.to_lowercase();
    if normalized.contains("trial") {
        return 1;
    }
    if ["retention", "winback", "churn"]
        .iter()
        .any(|t| normalized.contains(t))
    {
        return 1;
    }
    0
}

/// Category first (§2): Access Gates, Fixed, tier 3, tier 4. Within a tier
/// (§3): tier 3 by two-stage urgency, then drag order; Access Gates, Fixed
/// and tier 4 by drag order (tier 4's stopgap until LTV × propensity scoring
/// ships). Drag order is the placement's `order`, then the shared-tier
/// category rank, then payload order within the placement. The sort is
/// stable, so the incoming position is the final key.
///
/// Source: local-resolver.ts rankCandidates
fn rank_candidates(
    candidates: &[CandidateOutput],
    idxs: Vec<usize>,
    entitlements_state: Option<&Value>,
    user_elapsed_percent: Option<f64>,
) -> Vec<usize> {
    let mut keyed: Vec<(i64, i64, f64, i64, usize, usize)> = idxs
        .into_iter()
        .map(|i| {
            let c = &candidates[i];
            let category = c.ranking_category();
            let bucket = category_bucket(&category);
            let (cls, proximity) = if bucket == 2 {
                tier3_urgency(c, entitlements_state, user_elapsed_percent)
            } else {
                (0, 0.0)
            };
            (
                bucket,
                cls,
                proximity,
                shared_tier_category_rank(&category),
                c.payload_order,
                i,
            )
        })
        .collect();
    keyed.sort_by(|a, b| {
        a.0.cmp(&b.0)
            .then_with(|| {
                if a.0 == 4 {
                    b.3.cmp(&a.3)
                } else {
                    Ordering::Equal
                }
            })
            .then(a.1.cmp(&b.1))
            .then(b.2.partial_cmp(&a.2).unwrap_or(Ordering::Equal))
            .then(
                candidates[b.5]
                    .moment_names
                    .is_some()
                    .cmp(&candidates[a.5].moment_names.is_some()),
            )
            .then(
                candidates[a.5]
                    .entry_order
                    .cmp(&candidates[b.5].entry_order),
            )
            .then(a.3.cmp(&b.3))
            .then(a.4.cmp(&b.4))
    });
    keyed.into_iter().map(|k| k.5).collect()
}

/// A placement resolver built once from a Playbook.
pub struct StaticPlacementResolver {
    candidates: Vec<CandidateOutput>,
    catch_all_playbook: Option<Value>,
    authored_cta_sources: HashMap<String, (Vec<Value>, String)>,
    ui_paths: Vec<Value>,
    by_template: HashMap<String, Vec<usize>>,
    by_name: HashMap<String, Vec<usize>>,
    tier_ladders_by_handle: HashMap<String, Vec<String>>,
    plan_handle_to_id: HashMap<String, String>,
    /// Content-linked payloads + blocks + tokens, when the Playbook ships them.
    content_linked: Option<ContentLinked>,
}

/// The three arrays the content-linked overlay resolves against.
struct ContentLinked {
    payloads: Vec<Value>,
    message_blocks: Vec<Value>,
    tokens: Vec<Value>,
}

fn s(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(str::to_string)
}

/// Adapt the Playbook's studio-shaped content-linked payloads into the
/// `ContentPlacementPayload` shape the overlay resolves against.
///
/// Each content-linked payload carries a `content_link.message_block_id`; its
/// `surface_template_id` is keyed off the LINKED PLACEMENT's surface template,
/// so a lookup for the winning candidate's template matches. Payloads with no
/// `content_link` are inline and skipped.
///
/// `None` when the Playbook ships no content-linked payloads or no message
/// blocks — callers then keep the inline surface content.
///
/// Source: local-resolver.ts buildJsonContentProvider
fn build_content_linked(playbook: &Value, placements: &[Value]) -> Option<ContentLinked> {
    let message_blocks: Vec<Value> = playbook
        .get("message_blocks")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())?
        .clone();
    let studio_payloads = playbook
        .get("placement_payloads")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())?;

    // placement id → surface template id, from the same FIRST-payload surface
    // the inline candidate was built from.
    //
    // BL-0151: no status filter. `RevTurbineConfigStudioPayload` carries no
    // `status` field at all (scaffold config schema; the published JSON Schema
    // is `additionalProperties: false`), so `status == "active"` was false for
    // every payload of a schema-valid Playbook and this map came out empty.
    // Runtime status is derived control-plane side (plan 76 REQ-1/Q-1);
    // presence in an exported config means released. Mirrors the TS resolver.
    let mut placement_template: HashMap<String, String> = HashMap::new();
    for entry in placements {
        let Some(id) = s(entry, "id") else { continue };
        let template = entry
            .get("payloads")
            .and_then(Value::as_array)
            .and_then(|ps| ps.first())
            .and_then(|p| p.get("surfaces"))
            .and_then(Value::as_array)
            .and_then(|v| v.first())
            .and_then(|surface| s(surface, "template_id"));
        if let Some(t) = template {
            placement_template.insert(id, t);
        }
    }

    let mut payloads: Vec<Value> = Vec::new();
    for p in studio_payloads {
        let Some(link) = p.get("content_link").filter(|l| l.is_object()) else {
            continue; // inline payload
        };
        let Some(block_id) = s(link, "message_block_id") else {
            continue;
        };
        let Some(template_id) =
            s(p, "placement_id").and_then(|pid| placement_template.get(&pid).cloned())
        else {
            continue;
        };

        // BL-0151: presence in an exported config means released (plan 76).
        // `RevTurbineConfigPlacementPayloadItem` has no `status` field, so
        // reading one off the wire always fell to "inactive" and the
        // content-lookup provider — which DOES gate on its own `status` —
        // dropped every content-linked payload. The adapter shape's status is
        // hardcoded, as in the TS port.
        let status = "active";

        payloads.push(json!({
            "payload_id": p.get("payload_id").cloned().unwrap_or(Value::Null),
            "tenant_id": "",
            "name": p.get("payload_id").cloned().unwrap_or(Value::Null),
            "surface_template_id": template_id,
            "default_message_block_id": block_id,
            "ui_path_id": link.get("ui_path_id").cloned().unwrap_or(Value::Null),
            "promotion_id": link.get("promotion_id").cloned().unwrap_or(Value::Null),
            "status": status,
        }));
    }

    if payloads.is_empty() {
        return None;
    }

    Some(ContentLinked {
        payloads,
        message_blocks,
        tokens: playbook
            .get("personalization_tokens")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default(),
    })
}

impl StaticPlacementResolver {
    /// Build the candidate index from a Playbook and its placement dataset.
    #[must_use]
    pub fn new(placements: &[Value], playbook: &Value) -> Self {
        let mut template_to_surface: HashMap<String, String> = built_in_template_component_types();
        for t in playbook
            .get("surface_templates")
            .and_then(Value::as_array)
            .unwrap_or(&vec![])
        {
            if let (Some(id), Some(st)) = (s(t, "id"), s(t, "surface_type")) {
                // Failure is local: skip only this authored template.
                let Some(component_type) = resolve_component_type(&st) else {
                    eprintln!(
                        "[revturbine] surface template \"{id}\" has no canonical ComponentType for \"{st}\"; skipping it."
                    );
                    continue;
                };
                template_to_surface.insert(id, component_type.to_string());
            }
        }

        // Resolve by handle: the canonical Playbook is handle-only (post
        // plan-120). `id` is the legacy fallback.
        let mut plan_handle_to_id = HashMap::new();
        for p in playbook
            .get("plans")
            .and_then(Value::as_array)
            .unwrap_or(&vec![])
        {
            if let Some(handle) = s(p, "unique_handle") {
                let id = s(p, "id").unwrap_or_else(|| handle.clone());
                plan_handle_to_id.insert(handle, id);
            }
        }

        // Ordered tier ladder per entitlement handle — ARRAY ORDER IS RANK.
        let mut tier_ladders_by_handle: HashMap<String, Vec<String>> = HashMap::new();
        for ent in playbook
            .get("entitlements")
            .and_then(Value::as_array)
            .unwrap_or(&vec![])
        {
            let Some(handle) = s(ent, "unique_handle") else {
                continue;
            };
            let handles: Vec<String> = ent
                .get("tier_definitions")
                .and_then(Value::as_array)
                .map(|defs| defs.iter().filter_map(|t| s(t, "handle")).collect())
                .unwrap_or_default();
            if !handles.is_empty() {
                tier_ladders_by_handle.insert(handle, handles);
            }
        }

        let config_version = playbook
            .get("format_version")
            .or_else(|| playbook.get("version"))
            .cloned()
            .unwrap_or(Value::Null);

        let mut authored_cta_sources = HashMap::new();
        let ui_paths = playbook
            .get("content_ui_paths")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let mut candidates: Vec<CandidateOutput> = Vec::new();
        let mut by_template: HashMap<String, Vec<usize>> = HashMap::new();
        let mut by_name: HashMap<String, Vec<usize>> = HashMap::new();

        for entry in placements {
            // BL-0122: EVERY payload of an entry is a candidate, not
            // just the first. Targeting is a per-payload property — "the
            // user's plan and segment match a payload"
            // (placement-prioritization.md §1 stage 3) — so a placement whose
            // payloads are chipped to different segments must offer all of
            // them to the eligibility filter. Indexing only the first made
            // payloads 2+ unreachable and their `segment_chips`
            // unevaluatable. Drag precedence still ranks among payloads the
            // user DOES match; it is not a pre-filter. Mirrors the TS.
            //
            // BL-0151: and no `status` filter either. Runtime status is
            // derived control-plane side (plan 76 REQ-1; Q-1 RESOLVED → DROP,
            // which called for removing the local resolver's status filter),
            // the stored column is gone, and `RevTurbineConfigStudioPayload`
            // has no `status` field — so `status == "active"` was false for
            // EVERY payload of a real Playbook and this port served nothing at
            // all. Only a hand-written fixture that set `status` (a key the
            // schema strips) kept the gate green. Presence means released.
            let entry_payloads: Vec<&Value> = entry
                .get("payloads")
                .and_then(Value::as_array)
                .map(|ps| ps.iter().collect())
                .unwrap_or_default();

            for (payload_order, payload) in entry_payloads.into_iter().enumerate() {
                let Some(surface) = payload
                    .get("surfaces")
                    .and_then(Value::as_array)
                    .and_then(|v| v.first())
                    .filter(|s| s.is_object())
                else {
                    continue;
                };

                let Some(template_id) = s(surface, "template_id") else {
                    continue;
                };
                let Some(surface_type) = template_to_surface.get(&template_id).cloned() else {
                    let payload_id = s(payload, "id").unwrap_or_default();
                    eprintln!(
                        "[revturbine] payload \"{payload_id}\" uses surface template \"{template_id}\", which has no canonical ComponentType; skipping the payload."
                    );
                    continue;
                };

                let mut content = surface
                    .get("fields")
                    .and_then(Value::as_object)
                    .cloned()
                    .unwrap_or_default();

                let authored = authored_surface_ctas(surface);
                let resolved_ctas = resolve_ctas(&authored, &surface_type, &ui_paths);
                let compat = project_compatibility(&resolved_ctas);
                for key in ["cta_label", "secondary_cta_label"] {
                    if let Some(v) = compat
                        .get(key)
                        .filter(|v| v.as_str().is_some_and(|s| !s.is_empty()))
                    {
                        content.insert(key.into(), v.clone());
                    }
                }
                let cta0 = surface
                    .get("ctas")
                    .and_then(Value::as_array)
                    .and_then(|c| c.first());
                let cta_path = compat
                    .get("cta_path")
                    .cloned()
                    .unwrap_or_else(|| Value::Object(normalize_cta_path(cta0)));
                if !resolved_ctas.is_empty() {
                    authored_cta_sources.insert(
                        s(payload, "id").unwrap_or_default(),
                        (authored, surface_type.clone()),
                    );
                }

                let entry_id = entry.get("id").cloned().unwrap_or(Value::Null);
                let trigger = entry.get("trigger");
                let trigger_entitlement_handle =
                    read_entitlement_handle_from_trigger(trigger).map(str::to_string);

                // `__`-prefixed meta keys ride on content, matching the TS.
                for (key, field) in [
                    ("__target_plan_ids", "plan_ids"),
                    ("__target_segment_chips", "segment_chips"),
                ] {
                    let values = payload
                        .get("target")
                        .and_then(|t| t.get(field))
                        .filter(|v| v.is_array())
                        .cloned()
                        .unwrap_or(json!([]));
                    content.insert(key.into(), values);
                }
                if let Some(h) = trigger_entitlement_handle.as_ref() {
                    content.insert("__trigger_entitlement_handle".into(), json!(h));
                }

                let trial_trigger = normalize_json_trigger(trigger);
                if let Some(kind) = trial_trigger.as_ref().map(trial_kind) {
                    content.insert("__trigger_kind".into(), json!(kind));
                }
                // D-59: the payload's authored caps ride on the output (as in
                // the TS canonical) so a client cap gate can enforce them.
                if let Some(caps) = payload
                    .get("caps")
                    .filter(|c| c.as_object().is_some_and(|m| !m.is_empty()))
                {
                    content.insert("__caps".into(), caps.clone());
                }

                let mut output = json!({
                    "output_id": payload.get("id").cloned().unwrap_or(Value::Null),
                    "category": entry.get("category").cloned().unwrap_or(Value::Null),
                    "surface": {
                        "template": template_id,
                        "type": surface_type,
                        "slot_id": entry_id,
                    },
                    "content": Value::Object(content),
                    "cta_path": cta_path,
                    "ui_path": cta_path,
                    "rule_id": entry_id,
                    "decision_id": payload.get("id").cloned().unwrap_or(Value::Null),
                    "config_version": config_version,
                    "present_upsell": true,
                });

                if !resolved_ctas.is_empty() {
                    output["ctas"] = json!(resolved_ctas);
                }
                let idx = candidates.len();
                candidates.push(CandidateOutput {
                    output,
                    entry_order: entry.get("order").and_then(Value::as_i64).unwrap_or(0),
                    payload_order,
                    entry_category: s(entry, "category"),
                    trigger_entitlement_handle: trigger_entitlement_handle.clone(),
                    trigger_slot_id: read_slot_id_from_trigger(trigger).map(str::to_string),
                    moment_names: entry
                        .get("moment")
                        .filter(|m| m["type"] == "named")
                        .map(|m| strings(&m["names"])),
                    target_slot_ids: strings(&payload["surface_slot_ids"]),
                    slot_default: entry.get("slot_default").and_then(Value::as_bool) == Some(true),
                    trial_trigger,
                    threshold_trigger: read_json_threshold_trigger(
                        trigger,
                        trigger_entitlement_handle.as_deref(),
                    ),
                    qualifier_trigger: read_json_qualifier_trigger(trigger),
                    entitlement_gate_trigger: read_json_entitlement_gate_trigger(
                        trigger,
                        trigger_entitlement_handle.as_deref(),
                    ),
                    unknown_trigger_type: has_unknown_trigger_type(trigger),
                });
                by_template.entry(template_id).or_default().push(idx);

                // The direct-lookup path resolves by name too, so it needs the
                // same full candidate list — one entry name now maps to every one
                // of its payloads, in authored order, and the lookup picks the
                // first ELIGIBLE one.
                if let Some(id) = entry_id.as_str() {
                    // Registered under both the bare and `pl_`-prefixed spellings.
                    by_name
                        .entry(id.trim_start_matches("pl_").to_string())
                        .or_default()
                        .push(idx);
                    by_name.entry(id.to_string()).or_default().push(idx);
                }
            }
        }

        // Authored order decides ties throughout.
        for bucket in by_template.values_mut() {
            bucket.sort_by_key(|i| (candidates[*i].entry_order, candidates[*i].payload_order));
        }

        Self {
            catch_all_playbook: candidates
                .iter()
                .any(|c| c.trigger_entitlement_handle.as_deref() == Some("all"))
                .then(|| playbook.clone()),
            candidates,
            authored_cta_sources,
            ui_paths,
            by_template,
            by_name,
            tier_ladders_by_handle,
            plan_handle_to_id,
            content_linked: build_content_linked(playbook, placements),
        }
    }

    /// Segment handles the user belongs to, for chip matching.
    ///
    /// `segment_slugs` is the handle-bearing field and is the SAME field in
    /// every runtime (plan 233 TASK-7). `segment_ids` is deliberately not
    /// consulted: it carries minted ids, and matching a handle against an id
    /// set would silently match nothing. Parity depends on all three languages
    /// reading the same field, not analogous ones.
    fn segment_handles(providers: Option<&Value>) -> Vec<String> {
        providers
            .and_then(|p| p.get("segments"))
            .and_then(|s| s.get("segment_slugs"))
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default()
    }

    fn is_eligible_for_segments(&self, output: &Value, providers: Option<&Value>) -> bool {
        let chips: Vec<String> = output
            .get("content")
            .and_then(|c| c.get("__target_segment_chips"))
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default();

        evaluate_segment_eligibility(
            &SegmentEligibilityRule {
                target_segment_chips: chips,
            },
            &SegmentEligibilityContext {
                segment_ids: Self::segment_handles(providers),
            },
        )
        .eligible
    }

    fn is_eligible_for_plan(
        &self,
        output: &Value,
        current_plan_id: Option<&str>,
        plan_handle: Option<&str>,
        billing_period: Option<&str>,
    ) -> bool {
        let content = output.get("content");
        let list = |key: &str| -> Vec<String> {
            content
                .and_then(|c| c.get(key))
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default()
        };

        evaluate_plan_eligibility(
            &PlanEligibilityRule {
                target_plan_ids: list("__target_plan_ids"),
                target_billing_periods: list("__target_billing_periods"),
                category: s(output, "category"),
            },
            &PlanEligibilityContext {
                current_plan_id: current_plan_id.map(str::to_string),
                plan_handle: plan_handle.map(str::to_string),
                billing_period: billing_period.map(str::to_string),
            },
        )
        .eligible
    }

    /// Resolve a placement decision.
    ///
    /// `placement` is the registered slot record (may carry
    /// `surface_template_ids` and slot metadata); `context` carries the
    /// resolved provider state under `__providers`.
    #[must_use]
    pub fn resolve(
        &self,
        placement_id: &str,
        placement: Option<&Value>,
        context: Option<&Value>,
        mut impression_history: Option<&mut ImpressionHistory<InMemoryImpressionStore>>,
    ) -> Value {
        let moment = context
            .and_then(|c| c.get("moment"))
            .and_then(Value::as_str);
        let matches_moment = |c: &CandidateOutput| {
            c.moment_names
                .as_ref()
                .is_none_or(|names| moment.is_some_and(|name| names.iter().any(|n| n == name)))
        };
        let providers = context.and_then(|c| c.get("__providers"));
        let plan = providers.and_then(|p| p.get("plan"));
        let entitlements_state = providers.and_then(|p| p.get("entitlements"));
        let plan_handle = plan
            .and_then(|p| p.get("current_plan_handle"))
            .and_then(Value::as_str);
        let billing_period = plan
            .and_then(|p| p.get("billing_period"))
            .and_then(Value::as_str);
        let current_plan_id = plan_handle
            .and_then(|h| self.plan_handle_to_id.get(h))
            .map(String::as_str);

        // The TS record nests slot metadata; the port flattens it. Read the
        // nested map when present, else the record itself — works with both.
        let meta = placement
            .and_then(|p| p.get("metadata"))
            .filter(|m| m.is_object())
            .or(placement);

        let allowed_template_ids: Option<Vec<&str>> = meta
            .and_then(|m| m.get("surface_template_ids"))
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_str).collect())
            .filter(|v: &Vec<&str>| !v.is_empty());

        let slot_id = meta
            .and_then(|m| m.get("surface_slot_id"))
            .and_then(Value::as_str)
            .filter(|id| !id.is_empty());
        let slot_refusal = |candidate: &CandidateOutput| -> Option<&'static str> {
            let slot_id = slot_id?;
            if !candidate.target_slot_ids.is_empty() {
                let listed = candidate
                    .target_slot_ids
                    .iter()
                    .any(|target| target == slot_id);
                return (!listed).then_some("slot_not_listed");
            }
            candidate
                .trigger_slot_id
                .as_deref()
                .filter(|target| !target.is_empty() && *target != slot_id)
                .map(|_| "no_eligible_candidate")
        };

        // D-60 (Kent, 2026-10-06): an Access Gate placement appears only in
        // an Access Gate slot, and only while its entitlement is denied or
        // limited. The slot's own check result (`entitlement_status`, set by
        // the gate slot) wins; otherwise the entitlement provider's entry
        // decides. No known status means the gate does not fire.
        // Source: local-resolver.ts gateRefusal
        let slot_category_of = meta
            .and_then(|m| m.get("surface_slot_category"))
            .filter(|v| !v.is_null());
        let gate_refusal = |c: &CandidateOutput, require_gate_slot: bool| -> Option<&'static str> {
            if category_bucket(&c.ranking_category()) != 0 {
                return None;
            }
            let in_gate_slot = slot_category_of.and_then(Value::as_str) == Some("gated");
            let outside = if require_gate_slot {
                !in_gate_slot
            } else {
                slot_category_of.is_some() && !in_gate_slot
            };
            if outside {
                return Some("gate_outside_access_gate");
            }
            // A tier-scoped gate below its tier is the limited circumstance;
            // the tier check (matches_entitlement_gate_trigger) decides it.
            if c.entitlement_gate_trigger
                .as_ref()
                .is_some_and(|t| t.tier_threshold.as_deref().is_some_and(|s| !s.is_empty()))
            {
                return None;
            }
            let handle = c
                .trigger_entitlement_handle
                .as_deref()
                .filter(|h| !h.is_empty());
            if handle == Some("all") {
                use crate::entitlements::entitlement_check::{
                    derive_local_entitlement_from_configured_rules, LocalEntitlementInput,
                };
                let Some(denied) = meta
                    .and_then(|m| m["entitlement_handle"].as_str())
                    .filter(|handle| *handle != "all")
                else {
                    return Some("no_gate_for_entitlement");
                };
                let state = meta
                    .and_then(|m| m["entitlement_status"].as_str())
                    .or_else(|| {
                        entitlements_state.and_then(|e| e["entries"][denied]["status"].as_str())
                    });
                if state != Some("denied") {
                    return Some("entitlement_not_denied");
                }
                let Some(pb) = &self.catch_all_playbook else {
                    return Some("no_gate_for_entitlement");
                };
                let unlocks = self.plan_handle_to_id.keys().any(|plan| {
                    let input = LocalEntitlementInput {
                        handle: denied,
                        current_plan_handle: plan,
                        billing_period,
                        segment_ids: providers
                            .map(|p| strings(&p["segments"]["segment_ids"]).into_iter().collect())
                            .unwrap_or_default(),
                        ..Default::default()
                    };
                    derive_local_entitlement_from_configured_rules(&input, pb)
                        .is_some_and(|result| result.allowed)
                });
                return if unlocks {
                    None
                } else {
                    Some("no_gate_for_entitlement")
                };
            }
            let slot_status = meta
                .filter(|m| {
                    handle.is_some()
                        && m.get("entitlement_handle").and_then(Value::as_str) == handle
                })
                .and_then(|m| m.get("entitlement_status"))
                .and_then(Value::as_str);
            let status = match (slot_status, handle) {
                (Some(st), _) => Some(st),
                (None, Some(h)) => entitlements_state
                    .and_then(|e| e.get("entries"))
                    .and_then(|e| e.get(h))
                    .and_then(|e| e.get("status"))
                    .and_then(Value::as_str),
                (None, None) => None,
            };
            match status {
                Some("denied" | "limited") => None,
                _ => Some("entitlement_not_denied"),
            }
        };

        let mut selected: Option<Value> = None;
        let mut reason_codes: Vec<String> = Vec::new();

        if let Some(template_ids) = allowed_template_ids {
            // Slot matching is by equivalence class (legacy or canonical name);
            // dedupe across the whole list so no candidate appears twice.
            let mut expanded_ids: Vec<String> = Vec::new();
            for tid in &template_ids {
                for eq in template_id_equivalents(tid) {
                    if !expanded_ids.contains(&eq) {
                        expanded_ids.push(eq);
                    }
                }
            }
            let mut idxs: Vec<usize> = expanded_ids
                .iter()
                .filter_map(|tid| self.by_template.get(tid))
                .flatten()
                .copied()
                .collect();

            if idxs.is_empty() {
                return self.not_visible(
                    placement_id,
                    "no_candidates_for_template",
                    "No placements configured for this surface template",
                );
            }
            idxs.sort_by_key(|i| {
                (
                    self.candidates[*i].entry_order,
                    self.candidates[*i].payload_order,
                )
            });

            let slot_entitlement_handle = meta
                .and_then(|m| m.get("entitlement_handle"))
                .and_then(Value::as_str);
            let slot_category = meta
                .and_then(|m| m.get("surface_slot_category"))
                .and_then(Value::as_str);
            // D-59 (2026-10-06): a slot that asks for an entitlement is
            // answered only by placements for THAT entitlement. With none
            // authored the decision is an explicit miss the SDK renders as an
            // access-denied placeholder — never another entitlement's gate.
            idxs.retain(|i| matches_moment(&self.candidates[*i]));
            if let Some(h) = slot_entitlement_handle {
                idxs.retain(|i| {
                    self.candidates[*i].trigger_entitlement_handle.as_deref() == Some(h)
                        || (slot_category == Some("gated")
                            && self.candidates[*i].trigger_entitlement_handle.as_deref()
                                == Some("all"))
                });
                if idxs.is_empty() {
                    return self.not_visible(
                        placement_id,
                        "no_gate_for_entitlement",
                        "No placement configured for this entitlement",
                    );
                }
            }
            idxs.retain(|i| {
                let refusal = slot_refusal(&self.candidates[*i]);
                if refusal == Some("slot_not_listed")
                    && !reason_codes.iter().any(|code| code == "slot_not_listed")
                {
                    reason_codes.push("slot_not_listed".into());
                }
                refusal.is_none()
            });

            idxs.retain(|i| {
                (slot_category != Some("gated")
                    || category_bucket(&self.candidates[*i].ranking_category()) == 0)
                    && gate_refusal(&self.candidates[*i], true).is_none()
            });

            // `fixed_only` is a HARD filter — a slot reserved for PM-wired
            // content must never render an RT-initiated nudge, even if that
            // leaves nothing to show.
            if meta
                .and_then(|m| m.get("fixed_only"))
                .and_then(Value::as_bool)
                == Some(true)
            {
                idxs.retain(|i| self.candidates[*i].entry_category.as_deref() == Some("fixed"));
            }

            if slot_category == Some("triggered") {
                // ST-9991 (placement-decision-rules.md §4.2, superseding
                // D-62): Fixed content is eligible in a message slot; only
                // Access Gate content stays out (§4.1) — a hard filter, never
                // a preference.
                idxs.retain(|i| category_bucket(&self.candidates[*i].ranking_category()) != 0);
            } else if let Some(prefs) = slot_category.and_then(preferred_categories) {
                if slot_category != Some("fixed") && idxs.len() > 1 {
                    let narrowed: Vec<usize> = idxs
                        .iter()
                        .copied()
                        .filter(|i| {
                            self.candidates[*i]
                                .entry_category
                                .as_deref()
                                .is_some_and(|c| prefs.contains(&c))
                        })
                        .collect();
                    if !narrowed.is_empty() {
                        idxs = narrowed;
                    }
                }
            }

            // Retirement gate (plan 234 TASK-13): a converted placement is
            // permanently hidden. Mirrors local-resolver.ts:610-612 — keyed by
            // the output's rule_id, applied after the category preference and
            // before the trigger gates. Rust carried the ImpressionHistory
            // machinery since the port landed but never consulted it here, so
            // a converted placement stayed visible in this port alone.
            if let Some(history) = impression_history.as_deref_mut() {
                idxs.retain(|i| {
                    let output = &self.candidates[*i].output;
                    let category = s(output, "category").unwrap_or_default();
                    category_bucket(&category) == 1
                        || !history.is_hidden_for_category_sync(
                            &s(output, "rule_id").unwrap_or_default(),
                            &category,
                        )
                });
            }

            // BL-0514: a trigger type this resolver does not know has no gate
            // to evaluate, so the candidate never shows.
            idxs.retain(|i| !self.candidates[*i].unknown_trigger_type);

            // The four gates.
            idxs.retain(|i| {
                matches_trial_trigger(self.candidates[*i].trial_trigger.as_ref(), plan)
            });
            idxs.retain(|i| {
                matches_threshold_trigger(
                    self.candidates[*i].threshold_trigger.as_ref(),
                    entitlements_state,
                )
            });
            idxs.retain(|i| {
                let c = &self.candidates[*i];
                matches_qualifier_trigger(
                    c.qualifier_trigger.as_ref(),
                    c.entry_category.as_deref().unwrap_or(""),
                    plan,
                )
            });
            idxs.retain(|i| {
                matches_entitlement_gate_trigger(
                    self.candidates[*i].entitlement_gate_trigger.as_ref(),
                    &self.tier_ladders_by_handle,
                    entitlements_state,
                )
            });

            // Milestone supersession: among crossed trial_progress candidates,
            // keep only the winner; non-progress candidates are untouched.
            let mut superseded_ids: Vec<String> = Vec::new();
            let mut winner_rule_id: Option<String> = None;
            let user_elapsed_percent = compute_user_elapsed_percent(plan);
            if let Some(pct) = user_elapsed_percent {
                if idxs.len() > 1 {
                    let tcs: Vec<TrialCandidate> = idxs
                        .iter()
                        .map(|i| {
                            let c = &self.candidates[*i];
                            TrialCandidate {
                                rule_id: s(&c.output, "rule_id"),
                                entry_order: c.entry_order,
                                trial_trigger: c.trial_trigger.clone(),
                            }
                        })
                        .collect();
                    if let Some(outcome) = apply_milestone_supersession(&tcs, pct) {
                        winner_rule_id = tcs[outcome.winner_index].rule_id.clone();
                        superseded_ids = outcome.superseded_ids;
                        idxs.retain(|i| {
                            let c = &self.candidates[*i];
                            !matches!(c.trial_trigger, Some(TrialTrigger::Progress { .. }))
                                || s(&c.output, "rule_id") == winner_rule_id
                        });
                    }
                }
            }

            // The decision contract (D-59, 2026-10-06, supersedes D-34):
            // category first, then within-category ranking, per
            // placement-prioritization.md §2–§3. Targeting (plan AND segment)
            // narrows first, so supersession and ranking only ever see
            // candidates this user could be shown.
            let mut saw_segment_mismatch = false;
            let mut eligible: Vec<usize> = Vec::new();
            for i in idxs {
                let c = &self.candidates[i];
                if !self.is_eligible_for_plan(
                    &c.output,
                    current_plan_id,
                    plan_handle,
                    billing_period,
                ) {
                    continue;
                }
                // Plan 233 TASK-7: segment targeting is ANDed with plan
                // targeting, matching the TS resolver.
                if !self.is_eligible_for_segments(&c.output, providers) {
                    saw_segment_mismatch = true;
                    continue;
                }
                eligible.push(i);
            }

            let mut ranked = rank_candidates(
                &self.candidates,
                apply_threshold_milestone_supersession(&self.candidates, eligible),
                entitlements_state,
                user_elapsed_percent,
            );
            // ST-9991 (§4.2): in an inline slot the slot default ranks LAST,
            // after every other eligible candidate whatever its tier, so it
            // shows only when nothing else qualifies. On the overlay slot
            // (slot id `overlay`) it is an ordinary candidate. Stable sort.
            if slot_id != Some(OVERLAY_SLOT_ID) {
                ranked.sort_by_key(|i| self.candidates[*i].slot_default);
            }
            if slot_category == Some("gated") {
                ranked.sort_by_key(|i| {
                    self.candidates[*i].trigger_entitlement_handle.as_deref() == Some("all")
                });
            }
            // Server ports carry no presentation (cap) state, so the TS
            // `candidateGate` hook (§1 stage 4) has no equivalent here: the
            // first ranked candidate outside a dismissal window wins.
            let mut fixed_dismissed = false;
            let winner = ranked.iter().find(|&&i| {
                let output = &self.candidates[i].output;
                let category = s(output, "category").unwrap_or_default();
                let dismissed = category_bucket(&category) == 1
                    && impression_history.as_deref_mut().is_some_and(|history| {
                        history.is_hidden_for_category_sync(
                            &s(output, "rule_id").unwrap_or_default(),
                            &category,
                        )
                    });
                fixed_dismissed |= dismissed;
                !dismissed
            });
            if let Some(&i) = winner {
                let mut out = self.candidates[i].output.clone();
                // Attach the supersession diagnostic only when the winner
                // is the one actually selected.
                if !superseded_ids.is_empty() && s(&out, "rule_id") == winner_rule_id {
                    if let Some(content) = out.get_mut("content").and_then(Value::as_object_mut) {
                        content.insert("__superseded_placement_ids".into(), json!(superseded_ids));
                    }
                }
                selected = Some(out);
            }
            if selected.is_none() {
                // Keep the specific reason when there is one: "no eligible
                // candidate" and "every candidate was chipped to a segment you
                // are not in" are the same outcome with very different fixes.
                if slot_category == Some("gated") && slot_entitlement_handle.is_some() {
                    return self.not_visible(
                        placement_id,
                        "no_gate_for_entitlement",
                        "No eligible placement for this entitlement",
                    );
                }
                reason_codes = vec![if fixed_dismissed {
                    "suppressed_by_dismiss_cooldown".into()
                } else if saw_segment_mismatch {
                    "segment_target_mismatch".into()
                } else {
                    reason_codes
                        .first()
                        .cloned()
                        .unwrap_or_else(|| "no_eligible_candidate".into())
                }];
            }
        } else {
            // Direct lookup: the registered slot name first, then the raw
            // placement id — so a caller can resolve without registering.
            let name = placement
                .and_then(|p| p.get("name"))
                .and_then(Value::as_str);
            // BL-0122: a name maps to EVERY payload of the entry, in authored
            // order. Each is gated independently and the first one this user
            // is eligible for wins — the same per-payload targeting the slot
            // path applies, so neither path is the unguarded back door the
            // other closes. Mirrors the TS.
            let direct: &[usize] = name
                .and_then(|n| self.by_name.get(n))
                .or_else(|| self.by_name.get(placement_id))
                .map_or(&[][..], Vec::as_slice);

            if direct.is_empty() {
                reason_codes.push("placement_not_found".into());
            } else {
                let mut first_refusal: Option<String> = None;
                for i in direct {
                    let c = &self.candidates[*i];
                    let rid = s(&c.output, "rule_id").unwrap_or_default();
                    // `None` when this candidate may be served; else its reason.
                    let refusal: Option<&str> = if !matches_moment(c) {
                        Some("moment_mismatch")
                    } else if let Some(refusal) = slot_refusal(c) {
                        Some(refusal)
                    } else if impression_history.as_mut().is_some_and(|h| {
                        h.is_hidden_for_category_sync(
                            &rid,
                            s(&c.output, "category").as_deref().unwrap_or(""),
                        )
                    }) {
                        // Plan 234 TASK-13 — mirrors local-resolver.ts.
                        Some("placement_retired")
                    } else if c.unknown_trigger_type {
                        // BL-0514: an unrecognised trigger type never shows —
                        // on the direct-lookup path as on the slot path.
                        Some("unknown_trigger_type")
                    } else if !matches_trial_trigger(c.trial_trigger.as_ref(), plan) {
                        Some("trial_trigger_unmet")
                    } else if !matches_threshold_trigger(
                        c.threshold_trigger.as_ref(),
                        entitlements_state,
                    ) {
                        Some("threshold_trigger_unmet")
                    } else if !matches_qualifier_trigger(
                        c.qualifier_trigger.as_ref(),
                        c.entry_category
                            .as_deref()
                            .or_else(|| c.output.get("category").and_then(Value::as_str))
                            .unwrap_or(""),
                        plan,
                    ) {
                        Some("qualifier_trigger_unmet")
                    } else if !matches_entitlement_gate_trigger(
                        c.entitlement_gate_trigger.as_ref(),
                        &self.tier_ladders_by_handle,
                        entitlements_state,
                    ) {
                        Some("entitlement_gate_unmet")
                    } else if !self.is_eligible_for_plan(
                        &c.output,
                        current_plan_id,
                        plan_handle,
                        billing_period,
                    ) {
                        Some("plan_target_mismatch")
                    } else if !self.is_eligible_for_segments(&c.output, providers) {
                        // Gating only the slot path would leave direct lookup
                        // an unguarded back door, as plan 138 found for gates.
                        Some("segment_target_mismatch")
                    } else {
                        // D-60: a gate fetched by id still needs a denied/
                        // limited entitlement, and never renders in a
                        // registered non-gate slot.
                        gate_refusal(c, false)
                    };

                    match refusal {
                        None => {
                            selected = Some(c.output.clone());
                            break;
                        }
                        Some(reason) => {
                            if reason == "slot_not_listed"
                                && !reason_codes.iter().any(|code| code == reason)
                            {
                                reason_codes.push(reason.into());
                            }
                            if first_refusal.is_none() {
                                first_refusal = Some(reason.to_string());
                            }
                        }
                    }
                }
                // No candidate served: report the FIRST payload's refusal, the
                // reason the single-payload path has always reported.
                if selected.is_none() {
                    reason_codes =
                        vec![first_refusal.unwrap_or_else(|| "no_eligible_candidate".into())];
                }
            }
        }

        let Some(selected_output) = selected else {
            let code = reason_codes
                .first()
                .cloned()
                .unwrap_or_else(|| "placement_not_found".into());
            return self.not_visible(placement_id, &code, "Placement not configured");
        };

        let mut decision = self.shape_decision(placement_id, selected_output, providers);
        decision["reason_codes"] = json!(reason_codes);
        decision
    }

    /// Overlay content-linked copy onto the winner, resolved against the
    /// user's segments.
    ///
    /// Segment identity is the **handle** (plan 120): content overrides
    /// reference `segment_value_id` handles, so the user's set is keyed off
    /// `segment_slugs`, NOT `segment_ids`. Using ids here would match nothing
    /// and silently fall back to inline copy.
    ///
    /// No content-linked match leaves the inline content standing.
    fn apply_content_overlay(&self, selected_output: Value, providers: Option<&Value>) -> Value {
        let Some(linked) = self.content_linked.as_ref() else {
            return selected_output;
        };
        let Some(template_id) = selected_output
            .get("surface")
            .and_then(|s| s.get("template"))
            .and_then(Value::as_str)
        else {
            return selected_output;
        };

        let segment_slugs: Vec<String> = providers
            .and_then(|p| p.get("segments"))
            .and_then(|s| s.get("segment_slugs"))
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default();

        // Flat-OR matching only, matching the TS `...WithProvider` path which
        // takes no options.
        let Some(resolved) = resolve_payload_for_user(
            template_id,
            &segment_slugs,
            &linked.payloads,
            &linked.message_blocks,
            &linked.tokens,
            &Map::new(),
            None,
        ) else {
            return selected_output;
        };

        let message_block_handle = resolved
            .message_block
            .get("block_id")
            .and_then(Value::as_str)
            .map(str::to_string);
        let source = selected_output
            .get("output_id")
            .and_then(Value::as_str)
            .and_then(|id| self.authored_cta_sources.get(id));
        let block_content = Value::Object(resolved.resolved_content.clone());
        let has_rows = block_content
            .get("ctas")
            .and_then(Value::as_array)
            .is_some_and(|r| !r.is_empty());
        let overlaid = source
            .filter(|_| {
                has_rows
                    || ["cta_label", "secondary_cta_label"]
                        .iter()
                        .any(|k| block_content.get(k).is_some_and(Value::is_string))
            })
            .map(|(authored, component)| {
                resolve_ctas(
                    &overlay_ctas(authored, &block_content),
                    component,
                    &self.ui_paths,
                )
            });
        let mut out = selected_output;
        if let Some(content) = out.get_mut("content").and_then(Value::as_object_mut) {
            // Spread the existing content first so the `__`-prefixed meta keys
            // (read by usage enrichment below) survive the overlay.
            for (k, v) in resolved.resolved_content {
                content.insert(k, v);
            }
        }
        if let Some(ctas) = overlaid {
            if has_rows {
                let compat = project_compatibility(&ctas);
                let content = out
                    .get_mut("content")
                    .and_then(Value::as_object_mut)
                    .unwrap();
                for key in ["ctas", "cta_label", "secondary_cta_label"] {
                    content.remove(key);
                }
                for key in ["cta_label", "secondary_cta_label"] {
                    if let Some(v) = compat
                        .get(key)
                        .filter(|v| v.as_str().is_some_and(|s| !s.is_empty()))
                    {
                        content.insert(key.into(), v.clone());
                    }
                }
                if let Some(path) = compat.get("cta_path") {
                    out["cta_path"] = path.clone();
                    out["ui_path"] = path.clone();
                }
            }
            out["ctas"] = json!(ctas);
        }
        if let (Some(handle), Some(output)) = (message_block_handle, out.as_object_mut()) {
            output.insert("message_block_handle".into(), json!(handle));
        }
        out
    }

    fn not_visible(&self, placement_id: &str, code: &str, header: &str) -> Value {
        json!({
            "placement_id": placement_id,
            "visible": false,
            "decision_source": "fallback",
            "reason_codes": [code],
            "content": Value::Object(decision_content(header, "", "")),
        })
    }

    /// Enrich the winner with usage + trial tokens, interpolate, and shape the
    /// decision.
    fn shape_decision(
        &self,
        placement_id: &str,
        selected_output: Value,
        providers: Option<&Value>,
    ) -> Value {
        // ── Content-linked overlay (plan 77) ────────────────────────────
        // Runs BEFORE usage enrichment, so injected usage tokens are computed
        // against the copy the user will actually see.
        let selected_output = self.apply_content_overlay(selected_output, providers);

        let mut content = selected_output
            .get("content")
            .and_then(Value::as_object)
            .cloned()
            .unwrap_or_default();

        // An explicit `entitlement` wins over the trigger's handle.
        let entitlement_handle = content
            .get("entitlement")
            .and_then(Value::as_str)
            .or_else(|| {
                content
                    .get("__trigger_entitlement_handle")
                    .and_then(Value::as_str)
            })
            .map(str::to_string);

        let usage_entry = entitlement_handle.as_ref().and_then(|h| {
            providers
                .and_then(|p| p.get("entitlements"))
                .and_then(|e| e.get("usage"))
                .and_then(|u| u.get(h))
                .filter(|e| e.is_object())
        });

        if let Some(entry) = usage_entry {
            let n = |k: &str| entry.get(k);
            let or_zero = |k: &str| {
                if is_finite_number(n(k)) {
                    n(k).cloned().unwrap_or(json!(0))
                } else {
                    json!(0)
                }
            };
            content.insert("usage_remaining".into(), or_zero("remaining"));
            content.insert("usage_limit".into(), or_zero("limit"));
            content.insert("usage_current".into(), or_zero("used"));

            let limit = n("limit").and_then(Value::as_f64).filter(|l| l.is_finite());
            let percent = match limit {
                Some(l) if l > 0.0 => {
                    // Non-finite `used` is treated as 0 to stay
                    // JSON-serializable; the TS would produce NaN here.
                    let used = n("used")
                        .and_then(Value::as_f64)
                        .filter(|u| u.is_finite())
                        .unwrap_or(0.0);
                    // js_math_round, NOT f64::round — ties break toward +inf.
                    js_math_round((used / l) * 100.0).min(100.0)
                }
                _ => 0.0,
            };
            content.insert("usage_percent".into(), json!(percent as i64));

            if let Some(rd) = n("reset_date")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
            {
                content.insert("reset_date".into(), json!(rd));
            }
        }

        // Trial tokens (BL-0169). `interpolate_content_tokens` sources its token
        // map from the output content itself, so a provider-derived token only
        // reaches the copy if it is written here. Mirrors
        // `ts:local-resolver.ts` verbatim: the same two token names, the same
        // `Number.isFinite` guard, the same provider-wins precedence, and the
        // value cloned through without widening (BL-0155).
        if let Some(plan) = providers
            .and_then(|p| p.get("plan"))
            .filter(|p| p.is_object())
        {
            for key in ["trial_days_remaining", "trial_days_total"] {
                let value = plan.get(key);
                if is_finite_number(value) {
                    if let Some(v) = value {
                        content.insert(key.into(), v.clone());
                    }
                }
            }
        }

        let interpolated = interpolate_content_tokens(&content);
        let mut resolved_output = selected_output;
        resolved_output["content"] = Value::Object(interpolated.clone());

        json!({
            "placement_id": placement_id,
            "visible": true,
            "decision_source": "fallback",
            "reason_codes": [],
            "content": Value::Object(decision_content(
                &header_str(interpolated.get("header")),
                &header_str(interpolated.get("body")),
                &header_str(interpolated.get("cta_label")),
            )),
            "output": resolved_output,
        })
    }
}

fn trial_kind(t: &TrialTrigger) -> &'static str {
    match t {
        TrialTrigger::Started => "trial_started",
        TrialTrigger::Progress { .. } => "trial_progress",
        TrialTrigger::Ending { .. } => "trial_ending",
        TrialTrigger::Ended => "trial_ended",
        TrialTrigger::Converted => "trial_converted",
    }
}
