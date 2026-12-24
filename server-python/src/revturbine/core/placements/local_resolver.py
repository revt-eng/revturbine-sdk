"""Static placement resolver — Python port of
@revt-eng/placements/controllers/local-resolver.ts.

Builds a sync :data:`PlacementResolver` from a static dataset
(a ``Playbook`` + a placement list). Decides locally without a
server: plan-target filtering, slot-metadata narrowing, impression-
history suppression, usage-token injection, and content token
interpolation.

Per Q-5 the resolver is sync (the TS source is ``async`` only because
its signature allows ``Promise``; the body has no awaits). HTTP-mode
async resolution would add an ``aresolve`` variant in TASK-7.

``Playbook`` / placement entries stay loosely typed
(``dict[str, Any]``) — the strongly-typed Pydantic models would couple
this module to the generated ``revturbine_types`` package, which
server-python doesn't vendor until TASK-7. The parity suite
(TASK-8/9/10) is the backstop against schema drift.

Source: revturbine-scaffold/src/placements/controllers/local-resolver.ts
"""

from __future__ import annotations

import logging
import math
import re
import time
from typing import Any, TypedDict

from revturbine.core.cta_resolution import (
    _normalize_cta_path as _normalize_cta_path,
)
from revturbine.core.cta_resolution import (
    authored_surface_ctas,
    overlay_ctas,
    project_compatibility,
    resolve_ctas,
)
from revturbine.core.decisions.types import (
    DecisionContent,
    PlacementDecision,
    PlacementDecisionInput,
    PlacementRecord,
    PlacementResolver,
)
from revturbine.core.helpers import PlacementOutput, category_bucket, is_record
from revturbine.core.placements.entitlement_gate_gating import (
    EntitlementGateTriggerShape,
    matches_entitlement_gate_trigger,
)
from revturbine.core.placements.payload_resolution import (
    PlacementContentLookupProvider,
    create_static_placement_content_lookup_provider,
    resolve_payload_for_user_with_provider,
)
from revturbine.core.placements.qualifier_gating import (
    QualifierTriggerShape,
    matches_qualifier_trigger,
)
from revturbine.core.placements.threshold_gating import (
    ThresholdTriggerShape,
    compute_consumed_percent,
    matches_threshold_trigger,
)
from revturbine.core.placements.trial_gating import (
    TrialCandidate,
    apply_milestone_supersession,
    compute_user_elapsed_percent,
    matches_trial_trigger,
    normalize_json_trigger,
)
from revturbine.core.rules.plan_eligibility import evaluate_plan_eligibility
from revturbine.core.rules.segment_eligibility import evaluate_segment_eligibility
from revturbine.core.state.impression_history import ImpressionHistory

_logger = logging.getLogger(__name__)

__all__ = [
    "Playbook",
    "LocalPlacementDataset",
    "LocalPlacementEntry",
    "create_static_placement_resolver",
]

# Loose aliases — tightened to generated Pydantic models in TASK-7.
Playbook = dict[str, Any]
LocalPlacementEntry = dict[str, Any]


class LocalPlacementDataset(TypedDict):
    """The static placement list. Mirrors the TS
    ``LocalPlacementDataset { placements: LocalPlacementEntry[] }``.
    """

    placements: list[LocalPlacementEntry]


OVERLAY_SLOT_ID = "overlay"
"""The overlay slot's fixed id (sdk.md §3): the one slot where a slot default
is an ordinary candidate."""


class _CandidateOutput(TypedDict):
    """Index entry — a built output plus the entry hints used to narrow
    candidates. Mirrors the TS ``CandidateOutput`` interface.

    ``trial_trigger`` is the normalized TrialTriggerShape produced by
    ``normalize_json_trigger``; ``None`` for non-trial triggers — those
    pass through trial-gating untouched.

    Source: local-resolver.ts:148-155 + trial-gating.ts:36 (plan 43)
    """

    output: PlacementOutput
    entry_order: Any
    # Authored position of this payload within its placement entry (BL-0122).
    # Every payload of an entry is a candidate in its own right, so ranking
    # needs a within-entry key: drag precedence is the authored array order,
    # not the lexicographic ``output_id``. Mirrors the TS ``payloadOrder``.
    payload_order: int
    entry_category: Any
    trigger_entitlement_handle: str | None
    trigger_slot_id: str | None
    # ST-9991: the entry is its slot's default (``slot_default: true``, a Fixed
    # placement). Read from the raw Playbook entry, so it works before the
    # vendored types carry the field.
    moment_names: list[str] | None
    target_slot_ids: list[str]
    slot_default: bool
    trial_trigger: Any  # TrialTriggerShape | None — see trial_gating.py
    threshold_trigger: Any  # ThresholdTriggerShape | None — see threshold_gating.py
    qualifier_trigger: Any  # QualifierTriggerShape | None — see qualifier_gating.py
    entitlement_gate_trigger: Any  # EntitlementGateTriggerShape | None
    # BL-0514: the entry's trigger names a ``type`` this resolver does not
    # know. No gate can be evaluated for it, so the candidate never shows.
    unknown_trigger_type: bool


#: Every placement trigger ``type`` the resolver evaluates — the members of
#: ``RevTurbineConfigPlacementTriggerSchema``. Any other ``type`` string on a
#: trigger is unknown and never shows (BL-0514).
#: Source: local-resolver.ts (KNOWN_TRIGGER_TYPES)
_KNOWN_TRIGGER_TYPES = frozenset(
    {
        "surface_render",
        "entitlement_gate",
        "usage_threshold",
        "credit_threshold",
        "seat_threshold",
        "trial_started",
        "trial_progress",
        "trial_ending",
        "trial_ended",
        "trial_converted",
        "qualifier",
    }
)


def _has_unknown_trigger_type(trigger: Any) -> bool:
    """True when the trigger names a ``type`` string the resolver does not
    know. An absent trigger, or one with no string ``type``, applies no gate,
    as before. Source: local-resolver.ts (hasUnknownTriggerType)
    """
    if not is_record(trigger):
        return False
    trigger_type = trigger.get("type")
    return isinstance(trigger_type, str) and trigger_type not in _KNOWN_TRIGGER_TYPES


# Vendored from @revt-eng/schema 0.1.260 DEFAULT_TEMPLATE_COMPONENT_TYPES.
# Keep this table byte-for-byte aligned with the Rust port; parity fixtures
# exercise every built-in id so drift fails before release.
DEFAULT_TEMPLATE_COMPONENT_TYPES: dict[str, str] = {
    "button": "button",
    "plans_page_ctas": "in_page",
    "plans_page_full": "full_page",
    "inline_gate_message": "inline",
    "tooltip": "tooltip",
    "in_page_card": "in_page",
    "usage_counter": "in_page",
    "credit_counter": "in_page",
    "trial_counter": "in_page",
    "banner": "banner",
    "modal_optional": "modal",
    "modal_blocking": "modal",
    "toast": "toast",
    "email": "email",
    "sms": "sms",
    "push": "push",
    "cli": "cli",
    "agent_connector": "agent",
    "custom_in_app": "custom",
}

# Legacy template id -> canonical default template id. Customer Playbooks that
# predate the canonical ids still load. Mirrors scaffold LEGACY_TEMPLATE_ALIASES.
LEGACY_TEMPLATE_ALIASES: dict[str, str] = {
    "toast_message": "toast",
    "push_notification": "push",
    "plans_pricing_ctas": "plans_page_ctas",
    "plans_pricing_full": "plans_page_full",
    "credit_balance_counter": "credit_counter",
    "modal_overlay": "modal_optional",
    "banner_placement": "banner",
}


def template_id_equivalents(template_id: str) -> list[str]:
    """The id's equivalence class: itself, its canonical id (if it is a legacy
    alias), then every legacy id aliasing that canonical id. Custom ids return
    just ``[template_id]``. Mirrors scaffold ``templateIdEquivalents``."""
    canonical = LEGACY_TEMPLATE_ALIASES.get(template_id, template_id)
    out = [template_id]
    for candidate in (
        canonical,
        *(legacy for legacy, target in LEGACY_TEMPLATE_ALIASES.items() if target == canonical),
    ):
        if candidate not in out:
            out.append(candidate)
    return out


BUILT_IN_TEMPLATE_COMPONENT_TYPES: dict[str, str] = {
    **DEFAULT_TEMPLATE_COMPONENT_TYPES,
    **{
        legacy: DEFAULT_TEMPLATE_COMPONENT_TYPES[canonical]
        for legacy, canonical in LEGACY_TEMPLATE_ALIASES.items()
    },
    "full_page": "full_page",
}

COMPONENT_TYPES = frozenset(DEFAULT_TEMPLATE_COMPONENT_TYPES.values()) | {
    "sidebar",
    "fullscreen",
}


def _resolve_component_type(value: str) -> str | None:
    if value in COMPONENT_TYPES:
        return value
    return DEFAULT_TEMPLATE_COMPONENT_TYPES.get(value)


def _read_entitlement_handle_from_trigger(trigger: Any) -> str | None:
    """Source: local-resolver.ts:28-34"""
    if not is_record(trigger) or "entitlement_handle" not in trigger:
        return None
    value = trigger["entitlement_handle"]
    return value if isinstance(value, str) else None


def _read_slot_id_from_trigger(trigger: Any) -> str | None:
    """Source: local-resolver.ts:36-42"""
    if not is_record(trigger) or "slot_id" not in trigger:
        return None
    value = trigger["slot_id"]
    return value if isinstance(value, str) else None


def _read_json_threshold_trigger(
    trigger: Any, entitlement_handle: str | None
) -> ThresholdTriggerShape | None:
    """Normalize a usage/credit/seat threshold trigger from a JSON entry.
    Source: local-resolver.ts readJsonThresholdTrigger.
    """
    if not is_record(trigger):
        return None
    kind = trigger.get("type")
    if kind not in ("usage_threshold", "credit_threshold", "seat_threshold"):
        return None
    if not isinstance(entitlement_handle, str) or not entitlement_handle:
        return None
    percent = trigger.get("threshold_percent")
    if isinstance(percent, bool) or not isinstance(percent, (int, float)):
        return None
    return {"kind": kind, "entitlement_handle": entitlement_handle, "threshold_percent": percent}


def _read_json_qualifier_trigger(trigger: Any) -> QualifierTriggerShape | None:
    """Normalize a qualifier trigger from a JSON entry.
    Source: local-resolver.ts readJsonQualifierTrigger.
    """
    if not is_record(trigger) or trigger.get("type") != "qualifier":
        return None
    qualifier = trigger.get("qualifier")
    if not isinstance(qualifier, str) or not qualifier:
        return None
    return {"kind": "qualifier", "qualifier": qualifier}


def _read_json_entitlement_gate_trigger(
    trigger: Any, entitlement_handle: str | None
) -> EntitlementGateTriggerShape | None:
    """Normalize an entitlement_gate trigger from a JSON entry. A blank /
    absent ``tier_threshold`` yields a non-tier gate (``tier_threshold=None``),
    which passes through the gate. Source: local-resolver.ts
    readJsonEntitlementGateTrigger.
    """
    if not is_record(trigger) or trigger.get("type") != "entitlement_gate":
        return None
    if not isinstance(entitlement_handle, str) or not entitlement_handle:
        return None
    tier_threshold = trigger.get("tier_threshold")
    threshold = tier_threshold if isinstance(tier_threshold, str) and tier_threshold else None
    return {
        "kind": "entitlement_gate",
        "entitlement_handle": entitlement_handle,
        "tier_threshold": threshold,
    }


def _js_string(value: Any) -> str:
    """JavaScript ``String(value)`` coercion for token substitution.

    ``None`` is never reached here (the caller leaves the literal token
    in place for ``null``/``undefined``), but it is handled for parity
    with the shared ``_js_string`` in ``payload_resolution``.
    """
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _js_math_round(value: float) -> int:
    """JS ``Math.round`` — round half toward +Infinity.

    ``Math.round(0.5) === 1``, ``Math.round(-0.5) === 0``,
    ``Math.round(2.5) === 3``. ``math.floor(x + 0.5)`` reproduces this
    for every finite input (Python's built-in ``round`` is banker's
    rounding and would diverge on ``.5`` ties).
    """
    return math.floor(value + 0.5)


_TOKEN_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}")


def _interpolate_string_tokens(template: str, tokens: dict[str, Any]) -> str:
    """Replace ``{{ token }}`` markers from ``tokens``. An absent or
    ``None`` value leaves the (whitespace-collapsed) literal in place,
    matching the TS ``value === undefined || value === null`` guard.

    Source: local-resolver.ts:62-67
    """

    def _sub(match: re.Match[str]) -> str:
        key = match.group(1)
        value = tokens.get(key)
        return f"{{{{{key}}}}}" if value is None else _js_string(value)

    return _TOKEN_RE.sub(_sub, template)


def _interpolate_content_tokens(content: dict[str, Any]) -> dict[str, Any]:
    """Interpolate only string-valued content fields, using the content
    dict itself as the token source. Non-string values pass through
    untouched.

    Source: local-resolver.ts:69-79
    """
    resolved: dict[str, Any] = {}
    for key, value in content.items():
        if isinstance(value, str):
            resolved[key] = _interpolate_string_tokens(value, content)
            continue
        resolved[key] = value
    return resolved


def _decision_content(header: str, body: str, cta_label: str) -> DecisionContent:
    """Header/body/cta mirrored across legacy + canonical naming, same
    shape the TS resolver emits (``title``=header, ``cta``=cta_label).
    """
    return DecisionContent(
        header=header,
        body=body,
        cta_label=cta_label,
        title=header,
        cta=cta_label,
    )


def _header_str(value: Any) -> str:
    """TS ``headerStr`` — coerce non-strings to ``''``."""
    return value if isinstance(value, str) else ""


def _is_finite_number(value: Any) -> bool:
    """JS ``Number.isFinite`` — true only for finite real numbers (no
    string coercion, ``bool`` excluded)."""
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _build_json_content_provider(
    playbook: Playbook,
    dataset: LocalPlacementDataset,
) -> PlacementContentLookupProvider | None:
    """Python port of local-resolver.ts ``buildJsonContentProvider`` (plan 77).

    The export carries content-linked payloads in the studio shape
    (``placement_payloads[]`` with a ``content_link.message_block_id``) plus
    the ``message_blocks[]`` they point at. Adapt each content-linked studio
    payload into the ``ContentPlacementPayload`` shape the lookup provider
    consumes, keying its ``surface_template_id`` off the linked placement's
    surface template (so a ``list_payloads(surface_template_id)`` lookup
    matches the selected candidate). Returns ``None`` when the config carries
    no content-linked payloads or message blocks — callers then keep the
    inline surface content.

    Source: local-resolver.ts buildJsonContentProvider
    """
    message_blocks = playbook.get("message_blocks")
    studio_payloads = playbook.get("placement_payloads")
    if not isinstance(message_blocks, list) or not message_blocks:
        return None
    if not isinstance(studio_payloads, list) or not studio_payloads:
        return None

    # placement id → surface template id, from the placement's FIRST payload
    # surface (the same surface the inline candidate is built from).
    #
    # BL-0151: no status filter. `RevTurbineConfigStudioPayload` carries no
    # `status` field at all (scaffold config schema; the published JSON Schema
    # is `additionalProperties: false`), so `status == "active"` was false for
    # every payload of a schema-valid Playbook and this map came out empty.
    # Runtime status is derived control-plane side (plan 76 REQ-1/Q-1);
    # presence in an exported config means released. Mirrors the TS resolver.
    placement_template: dict[str, str] = {}
    for entry in dataset["placements"]:
        entry_payloads = entry.get("payloads") or []
        first_payload = next((p for p in entry_payloads if is_record(p)), None)
        if not is_record(first_payload):
            continue
        surfaces = first_payload.get("surfaces")
        surface = surfaces[0] if isinstance(surfaces, list) and surfaces else None
        template_id = surface.get("template_id") if is_record(surface) else None
        entry_id = entry.get("id")
        if isinstance(template_id, str) and isinstance(entry_id, str):
            placement_template[entry_id] = template_id

    payloads: list[dict[str, Any]] = []
    for p in studio_payloads:
        if not is_record(p):
            continue
        content_link = p.get("content_link")
        if not is_record(content_link):
            continue  # inline payload — no content-linked block
        block_id = content_link.get("message_block_id")
        if not block_id:
            continue
        placement_id = p.get("placement_id")
        surface_template_id = (
            placement_template.get(placement_id) if isinstance(placement_id, str) else None
        )
        if not surface_template_id:
            continue
        payloads.append(
            {
                "payload_id": p.get("payload_id"),
                "tenant_id": "",
                "name": p.get("payload_id"),
                "surface_template_id": surface_template_id,
                "default_message_block_id": block_id,
                "ui_path_id": content_link.get("ui_path_id"),
                "promotion_id": content_link.get("promotion_id"),
                # BL-0151: presence in an exported config means released
                # (plan 76). `RevTurbineConfigPlacementPayloadItem` has no
                # `status` field, so reading one off the wire always yielded
                # "inactive" and the content-lookup provider — which DOES gate
                # on its own `status` — dropped every content-linked payload.
                # The adapter shape's status is hardcoded, as in the TS port.
                "status": "active",
            }
        )
    if not payloads:
        return None

    return create_static_placement_content_lookup_provider(
        payloads=payloads,
        message_blocks=message_blocks,
        ui_paths=playbook.get("content_ui_paths"),
        promotions=playbook.get("content_promotions"),
        tokens=playbook.get("personalization_tokens"),
    )


# ── Prioritization (D-59, 2026-10-06; placement-prioritization.md §2–§3, §6) ──

_TRIAL_TRANSITION_KINDS = frozenset({"trial_started", "trial_ended", "trial_converted"})


def _candidate_category(candidate: _CandidateOutput) -> str:
    """The entry category, else the output's (TS ``entryCategory ?? output.category``)."""
    entry_category = candidate.get("entry_category")
    if entry_category is not None:
        return str(entry_category)
    return str(candidate["output"].get("category") or "")


def _apply_threshold_milestone_supersession(
    candidates: list[_CandidateOutput],
) -> list[_CandidateOutput]:
    """§6 usage milestones: among fired threshold candidates on the same
    entitlement and threshold kind, only the highest threshold survives. Equal
    thresholds both survive and fall to drag order. Non-threshold candidates
    pass through untouched.

    Source: local-resolver.ts applyThresholdMilestoneSupersession
    """

    def _key(c: _CandidateOutput) -> tuple[str, str] | None:
        trig = c.get("threshold_trigger")
        if not trig:
            return None
        return (trig["kind"], trig["entitlement_handle"])

    highest: dict[tuple[str, str], float] = {}
    for c in candidates:
        key = _key(c)
        if key is None:
            continue
        pct = c["threshold_trigger"]["threshold_percent"]
        if key not in highest or pct > highest[key]:
            highest[key] = pct
    return [
        c
        for c in candidates
        if (key := _key(c)) is None or c["threshold_trigger"]["threshold_percent"] == highest[key]
    ]


def _tier3_urgency(
    candidate: _CandidateOutput,
    entitlements_state: Any,
    user_elapsed_percent: float | None,
) -> tuple[int, float]:
    """§3.2 two-stage urgency for tier 3 (usage/credit/seat + trials): class
    first (1 trial transition, 2 limit reached or exceeded, 3 approaching /
    trial milestone in progress), then proximity (higher = closer), capped at
    100 so over-limit candidates tie and fall to drag order.

    Source: local-resolver.ts tier3Urgency
    """
    trial = candidate.get("trial_trigger")
    if trial:
        if trial.get("kind") in _TRIAL_TRANSITION_KINDS:
            return (1, 0)
        return (3, min(100, user_elapsed_percent if user_elapsed_percent is not None else 0))
    threshold = candidate.get("threshold_trigger")
    if threshold:
        consumed = compute_consumed_percent(
            threshold, entitlements_state if is_record(entitlements_state) else None
        )
        if consumed is not None and consumed >= 100:
            return (2, 100)
        return (3, consumed if consumed is not None else 0)
    return (3, 0)


def _shared_tier_category_rank(category: str) -> int:
    """Tiebreak between the two categories that share a tier. Studio drag
    order restarts at 0 per category, so equal ``order`` across
    Usage/Credit/Seat and Trials (tier 3), or Conversion/Expansion and
    Retention (tier 4), resolves in the All Placements view's group order —
    never by database row order.

    Source: local-resolver.ts sharedTierCategoryRank
    """
    normalized = category.lower()
    if "trial" in normalized:
        return 1
    if "retention" in normalized or "winback" in normalized or "churn" in normalized:
        return 1
    return 0


def _rank_candidates(
    candidates: list[_CandidateOutput],
    entitlements_state: Any,
    user_elapsed_percent: float | None,
) -> list[_CandidateOutput]:
    """Category first (§2): Access Gates, Fixed, tier 3, tier 4. Within a tier
    (§3): tier 3 by two-stage urgency, then drag order; Access Gates, Fixed
    and tier 4 by drag order (tier 4's stopgap until LTV × propensity scoring
    ships). Drag order is the placement's ``order``, then the shared-tier
    category rank, then payload order within the placement.

    Source: local-resolver.ts rankCandidates
    """
    keyed: list[tuple[tuple[Any, ...], _CandidateOutput]] = []
    for index, c in enumerate(candidates):
        category = _candidate_category(c)
        bucket = category_bucket(category)
        cls, proximity = (
            _tier3_urgency(c, entitlements_state, user_elapsed_percent) if bucket == 2 else (0, 0)
        )
        key = (
            bucket,
            -_shared_tier_category_rank(category) if bucket == 4 else 0,
            cls,
            -proximity,
            c["moment_names"] is None,
            c["entry_order"],
            _shared_tier_category_rank(category),
            c["payload_order"],
            index,
        )
        keyed.append((key, c))
    keyed.sort(key=lambda k: k[0])
    return [c for _, c in keyed]


def create_static_placement_resolver(
    placements: LocalPlacementDataset,
    playbook: Playbook | None = None,
    impression_history: ImpressionHistory | None = None,
) -> PlacementResolver:
    """Create a placement resolver from a static dataset.

    Supports plan-target filtering from payload targets, token
    interpolation from payload content, usage-token injection from the
    resolved provider context, and selection by slot and moment.

    Source: local-resolver.ts:129-449
    """
    if playbook is None:
        raise ValueError("create_static_placement_resolver: 'playbook' is required")
    template_to_surface: dict[str, str] = {**BUILT_IN_TEMPLATE_COMPONENT_TYPES}
    for template in playbook.get("surface_templates") or []:
        if is_record(template):
            surface_type_value = template.get("surface_type")
            if isinstance(surface_type_value, str):
                component_type = _resolve_component_type(surface_type_value)
                if component_type is None:
                    # Failure is local: skip only this authored template.
                    _logger.warning(
                        '[revturbine] surface template "%s" has no canonical ComponentType '
                        'for "%s"; skipping it.',
                        template.get("id"),
                        surface_type_value,
                    )
                    continue
                template_to_surface[template["id"]] = component_type

    plan_handle_to_id: dict[str, str] = {}
    for plan in playbook.get("plans") or []:
        if is_record(plan):
            # Resolve by handle: the canonical Playbook (post plan-120, and every
            # `bundle_to_playbook` output) is handle-only — no separate `id`. Fall
            # back to `id` for legacy id-bearing configs.
            plan_handle_to_id[plan["unique_handle"]] = plan.get("id") or plan["unique_handle"]

    # Plan 138 TASK-4: ordered tier ladder per entitlement handle, from the
    # authored ``tier_definitions`` (array order = rank). Handles only — the
    # gate ranks by handle. Source: local-resolver.ts readJsonCandidates.
    tier_ladders_by_handle: dict[str, list[str]] = {}
    for ent in playbook.get("entitlements") or []:
        if not is_record(ent):
            continue
        defs = ent.get("tier_definitions")
        if isinstance(defs, list) and defs:
            handles = [
                t["handle"] for t in defs if is_record(t) and isinstance(t.get("handle"), str)
            ]
            if handles:
                tier_ladders_by_handle[ent["unique_handle"]] = handles

    # `placements` is the public keyword (callers pass `placements=`), but it
    # reads badly indexed — `placements["placements"]`. Bind the dataset once
    # (Kent 2026-09-23) so every use below reads `dataset["placements"]`.
    dataset: LocalPlacementDataset = placements

    config_version = playbook.get("format_version") or playbook.get("version")

    # Content-linked content provider (plan 77). Built once per resolver from
    # the config's content-linked payloads + message blocks. When present, the
    # selected candidate's display copy is resolved against the user's segments
    # at decision time; when absent, candidates keep their inline surface
    # content.
    content_provider = _build_json_content_provider(playbook, dataset)

    # ── Index: template_id → candidate outputs (sorted by entry order) ──
    authored_cta_sources: dict[str, tuple[list[dict[str, Any]], str]] = {}
    ui_paths = playbook.get("content_ui_paths") or []
    outputs_by_template: dict[str, list[_CandidateOutput]] = {}
    outputs_by_name: dict[str, list[_CandidateOutput]] = {}

    for entry in dataset["placements"]:
        # BL-0122: EVERY payload of an entry is a candidate, not just
        # the first. Targeting is a per-payload property — "the user's plan and
        # segment match a payload" (placement-prioritization.md §1 stage 3) —
        # so a placement whose payloads are chipped to different segments must
        # offer all of them to the eligibility filter. Indexing only the first
        # made payloads 2+ unreachable and their ``segment_chips``
        # unevaluatable. Drag precedence still ranks among payloads the user
        # DOES match; it is not a pre-filter. Mirrors the TS resolver.
        #
        # BL-0151: and no `status` filter either. Runtime status is derived
        # control-plane side (plan 76 REQ-1; Q-1 RESOLVED → DROP, which called
        # for removing the local resolver's status filter), the stored column
        # is gone, and `RevTurbineConfigStudioPayload` has no `status` field —
        # so `status == "active"` was false for EVERY payload of a real
        # Playbook and this port served nothing at all. Only a hand-written
        # fixture that set `status` (a key the schema strips) kept the gate
        # green. Presence in an exported config means released.
        payload_order = -1
        for payload in entry.get("payloads") or []:
            if not is_record(payload):
                continue
            payload_order += 1

            surfaces = payload.get("surfaces")
            if not isinstance(surfaces, list) or not surfaces:
                continue
            surface = surfaces[0]
            if not surface:
                continue

            template_id = surface["template_id"]
            surface_type = template_to_surface.get(template_id)
            if surface_type is None:
                _logger.warning(
                    '[revturbine] payload "%s" uses surface template "%s", which has no '
                    "canonical ComponentType; skipping the payload.",
                    payload.get("id"),
                    template_id,
                )
                continue

            fields = surface.get("fields")
            content: dict[str, Any] = {**fields} if is_record(fields) else {}

            authored = authored_surface_ctas(surface)
            resolved_ctas = resolve_ctas(authored, surface_type, ui_paths)
            compat = project_compatibility(resolved_ctas)
            for key in ("cta_label", "secondary_cta_label"):
                if compat.get(key):
                    content[key] = compat[key]
            cta0 = (surface.get("ctas") or [None])[0]
            cta_path = compat.get("cta_path", _normalize_cta_path(cta0))
            if resolved_ctas:
                authored_cta_sources[payload.get("id", "")] = (authored, surface_type)

            entry_id = entry.get("id")
            output: PlacementOutput = {
                "output_id": payload.get("id"),
                "category": entry.get("category"),
                "surface": {
                    "template": template_id,
                    "type": surface_type,
                    "slot_id": entry_id,
                },
                "content": content,
                "cta_path": cta_path,
                "ui_path": cta_path,
                **({"ctas": resolved_ctas} if resolved_ctas else {}),
                "rule_id": entry_id,
                "decision_id": payload.get("id"),
                "config_version": config_version,
                "present_upsell": True,
            }

            target = payload.get("target")
            plan_ids = target.get("plan_ids") if is_record(target) else None
            chips = target.get("segment_chips") if is_record(target) else None
            output["content"] = {
                **output["content"],
                "__target_plan_ids": plan_ids if isinstance(plan_ids, list) else [],
                "__target_segment_chips": chips if isinstance(chips, list) else [],
            }

            trigger = entry.get("trigger")
            trigger_entitlement_handle = _read_entitlement_handle_from_trigger(trigger)
            if trigger_entitlement_handle:
                output["content"] = {
                    **output["content"],
                    "__trigger_entitlement_handle": trigger_entitlement_handle,
                }

            trigger_slot_id = _read_slot_id_from_trigger(trigger)
            trial_trigger = normalize_json_trigger(trigger)
            threshold_trigger = _read_json_threshold_trigger(trigger, trigger_entitlement_handle)
            qualifier_trigger = _read_json_qualifier_trigger(trigger)
            entitlement_gate_trigger = _read_json_entitlement_gate_trigger(
                trigger, trigger_entitlement_handle
            )

            if trial_trigger:
                trigger_kind = trial_trigger.get("kind") if is_record(trial_trigger) else None
                if trigger_kind:
                    output["content"] = {
                        **output["content"],
                        "__trigger_kind": trigger_kind,
                    }

            # D-59: the payload's authored caps ride on the output (as in the
            # TS canonical) so a client cap gate can enforce them.
            payload_caps = payload.get("caps") if is_record(payload) else None
            if is_record(payload_caps) and payload_caps:
                output["content"] = {**output["content"], "__caps": payload_caps}

            entry_order = entry.get("order")
            candidate: _CandidateOutput = {
                "output": output,
                "entry_order": entry_order if entry_order is not None else 0,
                "payload_order": payload_order,
                "entry_category": entry.get("category"),
                "trigger_entitlement_handle": trigger_entitlement_handle,
                "trigger_slot_id": trigger_slot_id,
                "moment_names": entry["moment"].get("names", [])
                if isinstance(entry.get("moment"), dict) and entry["moment"].get("type") == "named"
                else None,
                "target_slot_ids": payload.get("surface_slot_ids") or [],
                "slot_default": entry.get("slot_default") is True,
                "trial_trigger": trial_trigger,
                "threshold_trigger": threshold_trigger,
                "qualifier_trigger": qualifier_trigger,
                "entitlement_gate_trigger": entitlement_gate_trigger,
                "unknown_trigger_type": _has_unknown_trigger_type(trigger),
            }
            outputs_by_template.setdefault(template_id, []).append(candidate)

            # The direct-lookup path resolves by name too, so it needs the
            # same full candidate list — one entry name now maps to every one
            # of its payloads, in authored order, and the lookup picks the
            # first ELIGIBLE one.
            if isinstance(entry_id, str):
                for key in (re.sub(r"^pl_", "", entry_id), entry_id):
                    outputs_by_name.setdefault(key, []).append(candidate)

    for bucket in outputs_by_template.values():
        bucket.sort(key=lambda c: (c["entry_order"], c["payload_order"]))

    # ── Eligibility helpers ─────────────────────────────────────────────
    def _segment_handles(providers: Any) -> list[str]:
        """Segment handles the user belongs to, for chip matching.

        ``segment_slugs`` is the handle-bearing field and is the SAME field in
        every runtime (plan 233 TASK-7). ``segment_ids`` is deliberately not
        consulted: it carries minted ids here, and matching a handle against an
        id set would silently match nothing. Parity depends on all three
        languages reading the same field, not analogous ones.
        """
        segments = providers.get("segments") if is_record(providers) else None
        raw = segments.get("segment_slugs") if is_record(segments) else None
        return [s for s in raw if isinstance(s, str)] if isinstance(raw, list) else []

    def _is_eligible_for_segments(output: PlacementOutput, providers: Any) -> bool:
        oc = output.get("content")
        oc = oc if is_record(oc) else {}
        raw = oc.get("__target_segment_chips")
        chips = [c for c in raw if isinstance(c, str)] if isinstance(raw, list) else []
        return evaluate_segment_eligibility(
            {"target_segment_chips": chips},
            {"segment_ids": _segment_handles(providers)},
        )["eligible"]

    def _is_eligible_for_plan(
        output: PlacementOutput,
        current_plan_id: str | None,
        plan_handle: str | None,
        billing_period: str | None = None,
    ) -> bool:
        oc = output.get("content")
        oc = oc if is_record(oc) else {}
        tpi = oc.get("__target_plan_ids")
        target_plan_ids = [x for x in tpi if isinstance(x, str)] if isinstance(tpi, list) else []
        tbp = oc.get("__target_billing_periods")
        target_billing_periods = (
            [x for x in tbp if isinstance(x, str)] if isinstance(tbp, list) else []
        )
        return evaluate_plan_eligibility(
            {
                "target_plan_ids": target_plan_ids,
                "target_billing_periods": target_billing_periods,
                "category": output.get("category"),
            },
            {
                "current_plan_id": current_plan_id,
                "plan_handle": plan_handle,
                "billing_period": billing_period,
            },
        )["eligible"]

    # ── Resolve closure ─────────────────────────────────────────────────
    def _resolve(
        input_data: PlacementDecisionInput,
        placement: PlacementRecord | None = None,
        context: dict[str, Any] | None = None,
    ) -> PlacementDecision:
        request_id = f"local_{int(time.time() * 1000)}"

        providers = context.get("__providers") if is_record(context) else None
        plan = providers.get("plan") if is_record(providers) else None
        entitlements_state = providers.get("entitlements") if is_record(providers) else None
        plan_handle = plan.get("current_plan_handle") if is_record(plan) else None
        billing_period = plan.get("billing_period") if is_record(plan) else None
        current_plan_id = plan_handle_to_id.get(plan_handle) if plan_handle else None

        # Slot metadata. The TS record nests these under ``metadata``; the
        # Python ``PlacementRecord`` flattens them. Read the nested dict
        # when present, else the record top-level — works with both shapes.
        meta = placement.get("metadata") if is_record(placement) else None
        if not is_record(meta):
            meta = placement if is_record(placement) else {}

        stids = meta.get("surface_template_ids")
        allowed_template_ids = stids if isinstance(stids, list) else None
        slot_id = meta.get("surface_slot_id")

        def _slot_refusal(candidate: _CandidateOutput) -> str | None:
            if not slot_id:
                return None
            if candidate["target_slot_ids"]:
                return None if slot_id in candidate["target_slot_ids"] else "slot_not_listed"
            if candidate["trigger_slot_id"] and candidate["trigger_slot_id"] != slot_id:
                return "no_eligible_candidate"
            return None

        # D-60 (Kent, 2026-10-06): an Access Gate placement appears only in
        # an Access Gate slot, and only while its entitlement is denied or
        # limited. The slot's own check result (``entitlement_status``, set by
        # the gate slot) wins; otherwise the entitlement provider's entry
        # decides. No known status means the gate does not fire.
        # Source: local-resolver.ts gateRefusal
        slot_category_of = meta.get("surface_slot_category")

        def _gate_refusal(candidate: _CandidateOutput, require_gate_slot: bool) -> str | None:
            if category_bucket(_candidate_category(candidate)) != 0:
                return None
            if require_gate_slot:
                outside = slot_category_of != "gated"
            else:
                outside = slot_category_of is not None and slot_category_of != "gated"
            if outside:
                return "gate_outside_access_gate"
            # A tier-scoped gate below its tier is the limited circumstance;
            # the tier check (matches_entitlement_gate_trigger) decides it.
            gate_trigger = candidate.get("entitlement_gate_trigger")
            if is_record(gate_trigger) and gate_trigger.get("tier_threshold"):
                return None
            handle = candidate.get("trigger_entitlement_handle")
            if handle == "all":
                from ..entitlements.entitlement_check import (
                    derive_local_entitlement_from_configured_rules,
                )

                denied = meta.get("entitlement_handle")
                if not isinstance(denied, str) or denied == "all" or not playbook:
                    return "no_gate_for_entitlement"
                state = meta.get("entitlement_status")
                if state is None:
                    state = (
                        (entitlements_state or {}).get("entries", {}).get(denied, {}).get("status")
                    )
                if state != "denied":
                    return "entitlement_not_denied"
                for plan_id in plan_handle_to_id:
                    result = derive_local_entitlement_from_configured_rules(
                        playbook=playbook,
                        handle=denied,
                        current_plan_handle=plan_id,
                        segment_ids=set(
                            (providers or {}).get("segments", {}).get("segment_ids", [])
                        ),
                        usage_balances={},
                        billing_period=billing_period,
                    )
                    if result and result.get("allowed"):
                        return None
                return "no_gate_for_entitlement"
            status: Any = None
            if (
                handle
                and meta.get("entitlement_handle") == handle
                and isinstance(meta.get("entitlement_status"), str)
            ):
                status = meta.get("entitlement_status")
            elif handle:
                entries = (
                    entitlements_state.get("entries") if is_record(entitlements_state) else None
                )
                entry = entries.get(handle) if is_record(entries) else None
                status = entry.get("status") if is_record(entry) else None
            return None if status in ("denied", "limited") else "entitlement_not_denied"

        selected_output: PlacementOutput | None = None
        reason_codes: list[str] = []

        if allowed_template_ids:
            candidates: list[_CandidateOutput] = []
            # Slot matching is by equivalence class (legacy or canonical name);
            # dedupe across the whole list so no candidate appears twice.
            expanded_ids = dict.fromkeys(
                equivalent
                for tid in allowed_template_ids
                for equivalent in template_id_equivalents(tid)
            )
            for tid in expanded_ids:
                bucket = outputs_by_template.get(tid)
                if bucket:
                    candidates.extend(bucket)

            if not candidates:
                return PlacementDecision(
                    placement_id=input_data["placement_id"],
                    request_id=request_id,
                    visible=False,
                    decision_source="fallback",
                    reason_codes=["no_candidates_for_template"],
                    content=_decision_content(
                        "No placements configured for this surface template",
                        "",
                        "",
                    ),
                )

            candidates.sort(key=lambda c: (c["entry_order"], c["payload_order"]))

            slot_entitlement_handle = meta.get("entitlement_handle")
            slot_category = meta.get("surface_slot_category")

            category_map: dict[str, list[str]] = {
                "gated": ["gated"],
                "fixed": ["fixed"],
                "triggered": [
                    "usage_credit_seat",
                    "trials",
                    "other_conversion",
                    "retention",
                ],
            }
            preferred_categories = category_map.get(slot_category) if slot_category else None

            filtered = [
                c
                for c in candidates
                if c["moment_names"] is None or input_data.get("moment") in c["moment_names"]
            ]
            if slot_entitlement_handle:
                # D-59 (2026-10-06): a slot that asks for an entitlement is
                # answered only by placements for THAT entitlement. With none
                # authored the decision is an explicit miss the SDK renders as
                # an access-denied placeholder — never another entitlement's gate.
                filtered = [
                    c
                    for c in filtered
                    if c["trigger_entitlement_handle"] == slot_entitlement_handle
                    or (slot_category == "gated" and c["trigger_entitlement_handle"] == "all")
                ]
                if not filtered:
                    message = "No placement configured for this entitlement"
                    return PlacementDecision(
                        placement_id=input_data["placement_id"],
                        request_id=request_id,
                        visible=False,
                        decision_source="fallback",
                        reason_codes=["no_gate_for_entitlement"],
                        content=_decision_content(message, "", ""),
                    )

            slot_eligible = []
            for candidate in filtered:
                refusal = _slot_refusal(candidate)
                if refusal == "slot_not_listed" and refusal not in reason_codes:
                    reason_codes.append(refusal)
                if refusal is None:
                    slot_eligible.append(candidate)
            filtered = slot_eligible

            filtered = [
                c
                for c in filtered
                if (slot_category != "gated" or category_bucket(_candidate_category(c)) == 0)
                and _gate_refusal(c, True) is None
            ]

            # §4 ``fixed_only``: a slot reserved for PM-wired content renders
            # only Fixed-category candidates — RT-initiated placements (Usage /
            # Trial / Conversion / Retention) are filtered out even if they
            # would match. A hard filter (may leave nothing) so the slot never
            # renders an RT-initiated nudge. The record built by
            # ``_slot_record_for_config`` keys this snake_case (``fixed_only``)
            # to match the resolver's other ``meta.get`` reads; the TS metadata
            # key is ``fixedOnly``. Source: local-resolver.ts:767-774
            if meta.get("fixed_only") is True:
                filtered = [c for c in filtered if c["entry_category"] == "fixed"]

            if slot_category == "triggered":
                # ST-9991 (placement-decision-rules.md §4.2, superseding D-62):
                # Fixed content is eligible in a message slot; only Access Gate
                # content stays out (§4.1) — a hard filter, never a preference.
                filtered = [c for c in filtered if category_bucket(_candidate_category(c)) != 0]
            elif preferred_categories and slot_category != "fixed" and len(filtered) > 1:
                cat_filtered = [c for c in filtered if c["entry_category"] in preferred_categories]
                if cat_filtered:
                    filtered = cat_filtered

            if impression_history is not None:
                filtered = [
                    c
                    for c in filtered
                    if category_bucket(c["output"].get("category") or "") == 1
                    or not impression_history.is_hidden_sync(
                        c["output"].get("rule_id") or "", c["output"].get("category")
                    )
                ]

            # BL-0514: a trigger type this resolver does not know has no gate
            # to evaluate, so the candidate never shows.
            filtered = [c for c in filtered if not c.get("unknown_trigger_type")]

            # Trial-trigger gating + milestone supersession (plan 43
            # TASK-12). Shared logic with the TS resolver via
            # ``trial_gating.py`` (byte-faithful port of
            # ``trial-gating.ts``).
            filtered = [c for c in filtered if matches_trial_trigger(c.get("trial_trigger"), plan)]

            # Usage / credit / seat threshold gating (plan 138) — parity with
            # the TS resolver via threshold_gating.py.
            filtered = [
                c
                for c in filtered
                if matches_threshold_trigger(c.get("threshold_trigger"), entitlements_state)
            ]

            # Qualifier gating (plan 138) — parity via qualifier_gating.py.
            filtered = [
                c
                for c in filtered
                if matches_qualifier_trigger(
                    c.get("qualifier_trigger"), c.get("entry_category"), plan
                )
            ]

            # Entitlement-gate tier gating (plan 138 TASK-4) — parity via
            # entitlement_gate_gating.py. A tier-scoped gate fires only when the
            # user's current tier ranks below the trigger's ``tier_threshold`` on
            # the entitlement's ordered ladder; non-tier gates pass through.
            filtered = [
                c
                for c in filtered
                if matches_entitlement_gate_trigger(
                    c.get("entitlement_gate_trigger"),
                    tier_ladders_by_handle,
                    entitlements_state,
                )
            ]

            supersession_winner: TrialCandidate | None = None
            superseded_ids: list[str] = []
            user_elapsed_percent = compute_user_elapsed_percent(plan)
            if user_elapsed_percent is not None and len(filtered) > 1:
                trial_candidates: list[TrialCandidate] = [
                    {
                        "rule_id": c["output"].get("rule_id"),
                        "entry_order": c["entry_order"],
                        "trial_trigger": c.get("trial_trigger"),
                        "output": c["output"],
                    }
                    for c in filtered
                ]
                result = apply_milestone_supersession(trial_candidates, user_elapsed_percent)
                if result is not None:
                    supersession_winner = result["winner"]
                    superseded_ids = result["superseded_ids"]
                    winner_rule_id = supersession_winner["rule_id"]
                    filtered = [
                        c
                        for c in filtered
                        if (c.get("trial_trigger") or {}).get("kind") != "trial_progress"
                        or c["output"].get("rule_id") == winner_rule_id
                    ]

            # The decision contract (D-59, 2026-10-06, supersedes D-34):
            # category first, then within-category ranking, per
            # placement-prioritization.md §2–§3. Targeting (plan AND segment)
            # narrows first, so supersession and ranking only ever see
            # candidates this user could be shown.
            eligible: list[_CandidateOutput] = []
            saw_segment_mismatch = False
            for cand in filtered:
                if not _is_eligible_for_plan(
                    cand["output"], current_plan_id, plan_handle, billing_period
                ):
                    continue
                # Plan 233 TASK-7: segment targeting is ANDed with plan
                # targeting, matching the TS resolver.
                if not _is_eligible_for_segments(cand["output"], providers):
                    saw_segment_mismatch = True
                    continue
                eligible.append(cand)

            ranked = _rank_candidates(
                _apply_threshold_milestone_supersession(eligible),
                entitlements_state,
                user_elapsed_percent,
            )
            if slot_category == "gated":
                ranked.sort(key=lambda c: c["trigger_entitlement_handle"] == "all")
            # ST-9991 (§4.2): in an inline slot the slot default ranks LAST,
            # after every other eligible candidate whatever its tier, so it
            # shows only when nothing else qualifies. On the overlay slot (slot
            # id ``overlay``) it is an ordinary candidate. Stable partition.
            if slot_id != OVERLAY_SLOT_ID:
                ranked = [c for c in ranked if not c["slot_default"]] + [
                    c for c in ranked if c["slot_default"]
                ]
            # Server ports carry no presentation (cap) state, so the TS
            # ``candidateGate`` hook (§1 stage 4) has no equivalent here: the
            # first ranked candidate outside a dismissal window wins.
            selected_candidate: _CandidateOutput | None = None
            fixed_dismissed = False
            for candidate in ranked:
                output = candidate["output"]
                if (
                    impression_history is not None
                    and category_bucket(output.get("category") or "") == 1
                    and impression_history.is_hidden_sync(
                        output.get("rule_id") or "", output.get("category")
                    )
                ):
                    fixed_dismissed = True
                    continue
                selected_candidate = candidate
                selected_output = output
                break

            if (
                selected_candidate is not None
                and selected_output is not None
                and supersession_winner is not None
                and supersession_winner["rule_id"] == selected_candidate["output"].get("rule_id")
                and superseded_ids
            ):
                # Attach the supersession diagnostic, matching the TS
                # resolver's ``__superseded_placement_ids`` content key.
                prev_content = selected_output.get("content")
                merged_content: dict[str, Any] = (
                    {**prev_content} if isinstance(prev_content, dict) else {}
                )
                merged_content["__superseded_placement_ids"] = superseded_ids
                selected_output = {**selected_output, "content": merged_content}

            if selected_output is None:
                # Keep the specific reason when there is one: "no eligible
                # candidate" and "every candidate was chipped to a segment you
                # are not in" are the same outcome with very different fixes.
                if slot_category == "gated" and slot_entitlement_handle:
                    return PlacementDecision(
                        placement_id=input_data["placement_id"],
                        request_id=request_id,
                        visible=False,
                        decision_source="fallback",
                        reason_codes=["no_gate_for_entitlement"],
                        content=_decision_content(
                            "No eligible placement for this entitlement", "", ""
                        ),
                    )
                if fixed_dismissed:
                    reason_codes = ["suppressed_by_dismiss_cooldown"]
                else:
                    reason_codes = [
                        "segment_target_mismatch"
                        if saw_segment_mismatch
                        else (reason_codes[0] if reason_codes else "no_eligible_candidate")
                    ]
        else:
            # Direct lookup: try placement.name first (registered surface-slot
            # path), then fall back to input.placementId. The fallback lets
            # callers resolve placements directly by id without prior
            # `register_placement` — every placement comes from
            # `playbook.placements`. Plan 43 TASK-12.
            name = placement.get("name") if is_record(placement) else None
            # BL-0122: a name maps to EVERY payload of the entry, in authored
            # order. Each is gated independently and the first one this user is
            # eligible for wins — the same per-payload targeting the slot path
            # applies, so neither path is the unguarded back door the other
            # closes. Mirrors the TS resolver.
            direct_candidates: list[_CandidateOutput] | None = (
                outputs_by_name.get(name) if name else None
            )
            if direct_candidates is None:
                direct_candidates = outputs_by_name.get(input_data["placement_id"])

            def _refusal_for(candidate: _CandidateOutput) -> str | None:
                """``None`` when this candidate may be served; else its reason."""
                output = candidate["output"]
                if (
                    candidate["moment_names"] is not None
                    and input_data.get("moment") not in candidate["moment_names"]
                ):
                    return "moment_mismatch"
                slot_refusal = _slot_refusal(candidate)
                if slot_refusal is not None:
                    return slot_refusal
                if impression_history is not None and impression_history.is_hidden_sync(
                    output.get("rule_id") or "", output.get("category")
                ):
                    return "placement_retired"
                # BL-0514: an unrecognised trigger type never shows — on the
                # direct-lookup path as on the slot path.
                if candidate.get("unknown_trigger_type"):
                    return "unknown_trigger_type"
                # Plan 43 TASK-12: symmetric with the slot-based path.
                if not matches_trial_trigger(candidate.get("trial_trigger"), plan):
                    return "trial_trigger_unmet"
                # Plan 138: threshold gating on direct lookup too.
                if not matches_threshold_trigger(
                    candidate.get("threshold_trigger"), entitlements_state
                ):
                    return "threshold_trigger_unmet"
                # Plan 138: qualifier gating on direct lookup too.
                if not matches_qualifier_trigger(
                    candidate.get("qualifier_trigger"),
                    str(candidate.get("entry_category") or output.get("category") or ""),
                    plan,
                ):
                    return "qualifier_trigger_unmet"
                # Plan 138 TASK-4: entitlement-gate tier gating on direct lookup
                # too — symmetric with the trial/threshold/qualifier gates.
                if not matches_entitlement_gate_trigger(
                    candidate.get("entitlement_gate_trigger"),
                    tier_ladders_by_handle,
                    entitlements_state,
                ):
                    return "entitlement_gate_unmet"
                if not _is_eligible_for_plan(output, current_plan_id, plan_handle, billing_period):
                    return "plan_target_mismatch"
                # Gating only the slot path would leave direct lookup an
                # unguarded back door, as plan 138 found for entitlement gates.
                if not _is_eligible_for_segments(output, providers):
                    return "segment_target_mismatch"
                # D-60: a gate fetched by id still needs a denied/limited
                # entitlement, and never renders in a registered non-gate slot.
                return _gate_refusal(candidate, False)

            if not direct_candidates:
                reason_codes = ["placement_not_found"]
            else:
                first_refusal: str | None = None
                for candidate in direct_candidates:
                    refusal = _refusal_for(candidate)
                    if refusal is None:
                        selected_output = candidate["output"]
                        break
                    if refusal == "slot_not_listed" and refusal not in reason_codes:
                        reason_codes.append(refusal)
                    if first_refusal is None:
                        first_refusal = refusal
                # No candidate served: report the FIRST payload's refusal, the
                # reason the single-payload path has always reported.
                if selected_output is None:
                    reason_codes = [first_refusal or "no_eligible_candidate"]

        if selected_output is None:
            code = reason_codes[0] if reason_codes else "placement_not_found"
            return PlacementDecision(
                placement_id=input_data["placement_id"],
                request_id=request_id,
                visible=False,
                decision_source="fallback",
                reason_codes=[code],
                content=_decision_content("Placement not configured", "", ""),
            )

        # ── Segment-aware content (plan 77) ──────────────────────────────
        # If the config ships content-linked payloads + message blocks for the
        # winning surface template, resolve the copy variant against the user's
        # segments via the content-lookup provider and overlay it onto the
        # selected candidate's content. Selection is unchanged — only display
        # fields are swapped; the ``__``-prefixed meta keys (read by the usage
        # enrichment below) are preserved by spreading the existing content
        # first. No content-linked match → inline content stands.
        surface = selected_output.get("surface")
        surface_template_id = surface.get("template") if is_record(surface) else None
        if content_provider is not None and surface_template_id:
            segments = providers.get("segments") if is_record(providers) else None
            # Plan 120: segment identity is the handle. Content-override refs
            # (`segment_value_id`) are handles and the core matches overrides by
            # handle, so key the user's segment set off `segment_slugs` (handles),
            # not `segment_ids`.
            raw_segment_slugs = segments.get("segment_slugs") if is_record(segments) else None
            segment_slugs: list[str] = (
                [s for s in raw_segment_slugs if isinstance(s, str)]
                if isinstance(raw_segment_slugs, list)
                else []
            )
            resolved_payload = resolve_payload_for_user_with_provider(
                surface_template_id, {"segment_ids": segment_slugs}, content_provider, {}
            )
            if resolved_payload is not None:
                prev = selected_output.get("content")
                prev = prev if is_record(prev) else {}
                selected_output = {
                    **selected_output,
                    "content": {**prev, **resolved_payload["resolved_content"]},
                    "message_block_handle": resolved_payload["message_block"]["block_id"],
                }

                block_content = resolved_payload["resolved_content"]
                source = authored_cta_sources.get(selected_output.get("output_id", ""))
                if source and (
                    block_content.get("ctas")
                    or any(
                        isinstance(block_content.get(k), str)
                        for k in ("cta_label", "secondary_cta_label")
                    )
                ):
                    overlaid = resolve_ctas(
                        overlay_ctas(source[0], block_content), source[1], ui_paths
                    )
                    selected_output["ctas"] = overlaid
                    if block_content.get("ctas"):
                        compat = project_compatibility(overlaid)
                        for key in ("ctas", "cta_label", "secondary_cta_label"):
                            selected_output["content"].pop(key, None)
                        for key in ("cta_label", "secondary_cta_label"):
                            if compat.get(key):
                                selected_output["content"][key] = compat[key]
                        if "cta_path" in compat:
                            selected_output["cta_path"] = compat["cta_path"]
                            selected_output["ui_path"] = compat["cta_path"]

        # ── Enrich with usage data & interpolation ───────────────────────
        oc_src = selected_output.get("content")
        output_content: dict[str, Any] = {**oc_src} if is_record(oc_src) else {}

        entitlement = output_content.get("entitlement")
        trig_handle = output_content.get("__trigger_entitlement_handle")
        if isinstance(entitlement, str):
            entitlement_handle: str | None = entitlement
        elif isinstance(trig_handle, str):
            entitlement_handle = trig_handle
        else:
            entitlement_handle = None

        entitlements = providers.get("entitlements") if is_record(providers) else None
        usage_map = entitlements.get("usage") if is_record(entitlements) else None
        usage_entry = (
            usage_map.get(entitlement_handle)
            if entitlement_handle and is_record(usage_map)
            else None
        )

        if usage_entry:
            remaining = usage_entry.get("remaining")
            limit = usage_entry.get("limit")
            used = usage_entry.get("used")
            output_content["usage_remaining"] = remaining if _is_finite_number(remaining) else 0
            output_content["usage_limit"] = limit if _is_finite_number(limit) else 0
            output_content["usage_current"] = used if _is_finite_number(used) else 0
            if _is_finite_number(limit) and limit > 0:
                # TS divides raw ``used``; non-finite ``used`` would yield
                # NaN there. Real corpora always carry finite usage, so we
                # treat non-finite ``used`` as 0 to keep JSON-serializable
                # parity (the parity suite guards the edge).
                used_num = used if _is_finite_number(used) else 0
                output_content["usage_percent"] = min(100, _js_math_round((used_num / limit) * 100))
            else:
                output_content["usage_percent"] = 0
            reset_date = usage_entry.get("reset_date")
            if isinstance(reset_date, str) and len(reset_date) > 0:
                output_content["reset_date"] = reset_date

        # Trial tokens (BL-0169). ``_interpolate_content_tokens`` sources its
        # token map from the output content itself, so a provider-derived token
        # only reaches the copy if it is written here. Mirrors
        # ``ts:local-resolver.ts`` verbatim: the same two token names, the same
        # ``Number.isFinite`` guard, the same provider-wins precedence, and the
        # value passed through without widening (BL-0155).
        if is_record(plan):
            trial_days_remaining = plan.get("trial_days_remaining")
            if _is_finite_number(trial_days_remaining):
                output_content["trial_days_remaining"] = trial_days_remaining
            trial_days_total = plan.get("trial_days_total")
            if _is_finite_number(trial_days_total):
                output_content["trial_days_total"] = trial_days_total

        interpolated_content = _interpolate_content_tokens(output_content)
        resolved_output: PlacementOutput = {
            **selected_output,
            "content": interpolated_content,
        }

        decision = PlacementDecision(
            placement_id=input_data["placement_id"],
            request_id=request_id,
            visible=True,
            decision_source="fallback",
            reason_codes=reason_codes,
            content=_decision_content(
                _header_str(resolved_output["content"].get("header")),
                _header_str(resolved_output["content"].get("body")),
                _header_str(resolved_output["content"].get("cta_label")),
            ),
        )
        decision["output"] = resolved_output
        return decision

    return _resolve
