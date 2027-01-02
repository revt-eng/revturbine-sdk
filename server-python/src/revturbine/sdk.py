"""RevTurbineCustomerSdk — the public headless server SDK class.

Plan 33 TASK-7, narrowed per the 2026-05-16 scope decision: a thin,
**stateless, in-memory** wrapper over the cross-language-parity-locked
decision substrate. Constructed from exactly a *user context* + an
*Playbook* (both supplied by the caller — the server holds them;
the SDK fetches/persists nothing), it exposes the two server-side
decision capabilities:

- ``check_entitlement`` — is a feature/limit allowed for this user?
- ``get_placement_decision`` / ``get_placement_decisions`` — which
  placement payload (if any) should this user see?

It composes the already-shipped, parity-locked pieces —
``create_static_providers`` (TASK-7-b1) → ``LocalRuntime`` (TASK-6) →
the §2.6.5 most-permissive Playbook-rule entitlement evaluator
(TASK-13) — adding **zero** decision logic of its own. Every method is
a pure delegation, so this class's output is byte-identical to
``LocalRuntime``'s and the cross-language parity gate (which drives
this public class, per ``tests/parity/py_runner.py``) stays green by
construction.

Out of scope — the browser ``customer-side.ts`` bespoke decision engine
(plan 33 REQ-14 non-goals; intentionally absent from the headless
*server* library): ``identify``, ``dismiss`` / ``snooze`` /
``convert``, ``track_treatment_interaction``, ``get_trial_status``,
``capture``, ``bootstrap_placement_decisions``, ``get_user_context``,
decision-cache / interaction-state hydration, the HTTP-backed dual-mode
dispatch, and personalization-token derivation. (Segment membership IS
derived here since BL-0369 - see :class:`UserContext`.)
For connected Playbook loading and scoped refresh, use
:func:`revturbine.delivery.init_revturbine`. It composes this evaluator.

No persistence beyond memory: ``LocalRuntime`` defaults to
``InMemoryStorage`` / ``InMemoryImpressionStore`` and this class never
injects file-backed storage nor calls ``hydrate()`` — there is
deliberately no storage injection point on the constructor.

Source (canonical, parity-locked): the headless decision surface of
revturbine-scaffold/src/core/runtime/local-runtime.ts, composed exactly
as tests/parity/{ts_runner.ts,py_runner.py} compose it.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from typing import Any, TypedDict

from revturbine.config import ConfigArtifact, parse_playbook_or_throw
from revturbine.core.adapters import create_static_providers
from revturbine.core.adapters.static import _StaticProvider
from revturbine.core.decisions import (
    EntitlementCheckResult,
    PlacementDecision,
    PlacementDecisionInput,
)
from revturbine.core.entitlements.effective_entitlement import (
    EntitlementMergeOptions,
    MirroredEntitlement,
)
from revturbine.core.plans import get_eligible_addons, get_eligible_plans
from revturbine.core.providers.types import DomainProvider, DomainProviderName
from revturbine.core.runtime import LocalRuntime
from revturbine.core.segments import segment_dimension_keys
from revturbine.core.trials import evaluate_trial_status as _evaluate_trial_status

__all__ = ["RevTurbineCustomerSdk", "UserContext"]

_PRODUCTION_ENVIRONMENT_ID = "production"


class _UserContextRequired(TypedDict):
    """Identity required for every decision."""

    tenant_id: str
    user_id: str


class UserContext(_UserContextRequired, total=False):
    """The server-supplied user context.

    Mirrors the parity corpus' ``userContext`` (the headless model:
    plan + usage are supplied at construction, never fetched).

    Required: ``tenant_id``, ``user_id``. Optional:

    - ``plan_handle`` / ``plan_name`` — the user's current plan; feeds
      ``create_static_providers`` (the plan + entitlements providers).
    - ``usage`` — per-entitlement ``{used, limit}`` overrides.
    - ``trial_status`` — already-derived trial state (plan 43 TASK-12).
      The dict mirrors ``UserTrialStatus``: ``in_trial`` /
      ``trial_limit_type`` / ``progress_percent`` / ``state`` /
      ``days_remaining`` / ``day_number`` / ``usage_*``. When present,
      the SDK overlays the corresponding PlanProvider trial fields so
      trial-trigger placements (``trial_progress`` / ``trial_ending``
      / ``trial_ended`` / ``trial_converted``) and milestone
      supersession evaluate correctly. It also feeds reverse-trial
      entitlement grants (``in_trial`` / ``trial_type`` /
      ``plan_handle``), so the server verifies exactly what the browser
      granted (D-61).
    - ``entitlements`` — Entitlement Mirroring (D-61): the app's own
      entitlement data per handle, a boolean or a grant-shaped record
      (``status`` / ``allowed`` / ``limit`` / ``used`` / ``remaining`` /
      ``reason``). Merged with the Playbook evaluation — app wins by
      default; see ``entitlement_merge`` on :class:`RevTurbineCustomerSdk`.

    Segment membership (BL-0369) — what segment-chipped payloads and
    segment-targeted entitlement rules match against — is, in order:

    - ``segment_ids`` — tenant segment handles the app already resolved
      for this user, taken verbatim;
    - every configured segment whose predicates match the user's
      targeting traits, derived exactly as the browser SDK derives them:
      ``custom`` traits, the plan, and the reserved ``rt_<dimension>``
      traits the generated built-in segments (``rt.<dimension>.<value>``)
      match on, which come ONLY from ``builtin_dimensions`` (plan 279
      PD-3 — the app sets them on a server port); ``experiments`` is the
      enrollment map for experiment segments.

    ``server_builtin_dimensions`` (BL-0366) is the control plane's
    server-resolved ``builtin_dimensions`` for this user - the
    ``builtin_dimensions`` of ``GET /api/sdk/user-contexts/{userId}/builtin-dimensions``,
    which the app's backend reads with its server key (this port has no
    HTTP transport and never fetches it itself). It overlays
    ``builtin_dimensions`` per key: a delivered leaf wins over the app-set
    value (plan 279 PD-3), an app-set leaf the server did not deliver is
    kept.

    Anything else is not a member: an unset dimension, a trait the user
    does not carry, or a chip naming an unknown segment fails closed.
    Before BL-0369 every configured segment was reported as matched, so
    chipped payloads were served to every user.
    """

    plan_handle: str | None
    addons: list[dict[str, Any]]
    billing_period: str
    plan_name: str | None
    usage: dict[str, dict[str, float]] | None
    trial_status: dict[str, Any] | None
    # Entitlement Mirroring (D-61): the app's own grants, per handle.
    entitlements: dict[str, MirroredEntitlement] | None
    # Billing-recovery signals for the Retention qualifier triggers (§3.7).
    payment_failed: bool | None
    payment_at_risk: bool | None
    # Current tier per capability_tier entitlement handle, for the
    # entitlement_gate.tier_threshold gate (plan 138 TASK-4).
    tiers: dict[str, str] | None
    segment_ids: list[str] | None
    # Customer-defined traits segment predicates evaluate over (BL-0369).
    custom: dict[str, Any] | None
    # Built-in segment dimension values, app-set on a server port (plan 279
    # PD-3): the only source of the reserved ``rt_<dimension>`` traits.
    builtin_dimensions: dict[str, str] | None
    # The control plane's server-resolved built-in dimensions (BL-0366),
    # overlaid per key on ``builtin_dimensions`` - the server value wins.
    server_builtin_dimensions: dict[str, str] | None
    # Experiment-handle -> variant-handle assignments (experiment segments).
    experiments: dict[str, str] | None


class RevTurbineCustomerSdk:
    """Public, stateless, in-memory headless server SDK.

    Construct once per ``(user_context, playbook)``, then call
    :meth:`check_entitlement` / :meth:`get_placement_decision` /
    :meth:`get_placement_decisions`. The instance carries no cross-user
    state — construct a fresh one per user context.

    Source: composes ``create_static_providers`` + ``LocalRuntime``
    exactly as the parity runners do (``tests/parity/py_runner.py``);
    every public method is a pure pass-through, so a byte-diff of this
    class's output against the TS ``LocalRuntime`` is a true
    cross-language equivalence check.
    """

    def __init__(
        self,
        *,
        user_context: UserContext,
        playbook: ConfigArtifact | None = None,
        entitlement_merge: EntitlementMergeOptions | None = None,
        on_unknown_entitlement: Callable[[str], None] | None = None,
    ) -> None:
        """Compose the parity-locked substrate for one user context.

        ``playbook`` is required; omitting it raises ``ValueError``.

        ``entitlement_merge`` (D-61) sets how ``user_context["entitlements"]``
        merges with the Playbook evaluation — provider-level
        ``precedence`` (default ``'app'``) with optional per-field
        overrides. ``on_unknown_entitlement`` is called once per handle
        neither the Playbook nor the app knows (it is denied and a
        :class:`RuntimeWarning` is emitted); wire telemetry there.

        Raises ``ValueError`` if ``tenant_id`` / ``user_id`` are absent
        or empty (the only required identity). Storage defaults to
        in-memory — there is intentionally no persistence injection
        point.

        Source: local-runtime.ts constructor, via create_static_providers.
        """
        tenant_id = user_context.get("tenant_id") or ""
        user_id = user_context.get("user_id") or ""
        if not tenant_id or not user_id:
            raise ValueError("user_context requires non-empty 'tenant_id' and 'user_id'")

        if playbook is None:
            raise ValueError("RevTurbineCustomerSdk: 'playbook' is required")
        parsed = parse_playbook_or_throw(
            playbook,
            "playbook",
            {
                "tenant_id": tenant_id,
                "environment_id": _PRODUCTION_ENVIRONMENT_ID,
            },
        )
        if parsed is None:
            raise ValueError("playbook is required")
        playbook = parsed
        self._playbook = playbook
        self._segment_ids = user_context.get("segment_ids") or []

        # Trial-rule arrays for config-driven trial evaluation
        # (:meth:`evaluate_trial_status`). The Playbook carries them as
        # plain dict records; the derivation reads them by field.
        self._free_trial_rules: list[Any] = playbook.get("free_trial_rules") or []
        self._reverse_trial_rules: list[Any] = playbook.get("reverse_trial_rules") or []

        providers = create_static_providers(
            config=playbook,
            plan_handle=user_context.get("plan_handle"),
            plan_name=user_context.get("plan_name"),
            addons=user_context.get("addons"),
            billing_period=user_context.get("billing_period"),
            usage=user_context.get("usage"),
            payment_failed=user_context.get("payment_failed"),
            payment_at_risk=user_context.get("payment_at_risk"),
            tiers=user_context.get("tiers"),
            segment_ids=self._segment_ids,
            user_context=_targeting_context(user_id, user_context),
            server_builtin_dimensions=user_context.get("server_builtin_dimensions"),
        )

        # Plan 43 TASK-12 — overlay PlanProvider trial fields when
        # ``trial_status`` is supplied. Mirrors the TS parity runner's
        # overlay so trial-trigger placements (``trial_progress`` /
        # ``trial_ending`` / etc.) and milestone supersession evaluate
        # against the server-derived trial state. Without this, the
        # PlanProviderState carries no trial fields and trial-trigger
        # gating returns ``False`` for every trial-categorized placement.
        trial_status = user_context.get("trial_status")
        if isinstance(trial_status, dict):
            # A user with trial data and no plan has no plan provider for the
            # overlay to wrap, so no trial trigger could fire. Scaffold core
            # (`createStaticProvidersFromUserContext`) and the browser SDK give
            # that user plan state; so does this.
            if _trial_status_carries_data(trial_status) and not any(
                provider.domain == "plan" for provider in providers
            ):
                providers = [_plan_provider_without_plan(user_context), *providers]
            providers = _overlay_trial_status_on_plan_provider(providers, trial_status)

        # InMemoryStorage / InMemoryImpressionStore by default — no
        # persistence beyond memory (the narrowed-scope contract).
        self._runtime = LocalRuntime(
            tenant_id=tenant_id,
            user_id=user_id,
            playbook=playbook,
            providers=providers,
            # D-61: the same user-context entitlement data and trial status
            # the browser SDK evaluates, so the server verifies what it showed.
            user_entitlements=user_context.get("entitlements") or None,
            trial_status=trial_status if isinstance(trial_status, dict) else None,
            entitlement_merge=entitlement_merge,
            on_unknown_entitlement=on_unknown_entitlement,
        )

    def _segment_dimensions(self) -> dict[str, str]:
        # ST-1391: derived from each segment's predicates, not the stored id.
        return segment_dimension_keys(self._playbook.get("segments"))

    def get_eligible_plans(self) -> list[dict[str, Any]]:
        """Return public plan variations eligible for this user."""
        return get_eligible_plans(
            self._playbook.get("plans") or [],
            self._playbook.get("plan_variations") or [],
            segment_ids=self._segment_ids,
            segment_dimensions=self._segment_dimensions(),
        )

    def get_eligible_addons(self) -> list[dict[str, Any]]:
        """Return public add-on variations eligible for this user."""
        return get_eligible_addons(
            self._playbook.get("addons") or [],
            self._playbook.get("addon_variations") or [],
            segment_ids=self._segment_ids,
            segment_dimensions=self._segment_dimensions(),
        )

    def check_entitlement(
        self,
        handle: str,
        context: dict[str, Any] | None = None,
    ) -> EntitlementCheckResult:
        """Resolve an entitlement for the constructed user.

        Pure delegation to the parity-locked
        ``LocalRuntime.check_entitlement`` — the one effective answer
        (D-61): the §2.6.5 most-permissive Playbook-rule evaluation,
        merged with ``user_context["entitlements"]``.

        ``context`` may carry (all optional): ``used`` (usage override),
        ``balance`` (remaining credits) and ``cost`` (what THIS call would
        consume, per call, never a Playbook field). On a ``usage_limit`` or
        ``credits`` entitlement: ``cost > 0`` is allowed while
        ``used + cost <= limit``; ``cost == 0`` is always allowed (free) with a
        warning; a missing or invalid ``cost`` keeps today's check
        (``used >= limit``) and reports the error diagnostic
        ``entitlement_cost_missing`` / ``entitlement_cost_invalid`` on
        ``result["diagnostic"]`` (also logged on the ``revturbine`` logger and
        raised as a ``RuntimeWarning``, once per handle and code). Pass
        ``cost=0`` for a free action. Other kinds ignore ``cost``.

        Source: local-runtime.ts checkEntitlement (parity-locked).
        """
        return self._runtime.check_entitlement(handle, context)

    def can(
        self,
        handle: str,
        context: dict[str, Any] | None = None,
    ) -> EntitlementCheckResult:
        """The advertised ``can`` alias of :meth:`check_entitlement`.

        Mirrors the server-node port and the scaffold SDK function
        surface (canonical ``checkEntitlement``, alias ``can``), so the
        documented server re-check verb works verbatim on this port too
        (plan 174 TASK-5 / REQ-7).
        """
        return self.check_entitlement(handle, context)

    def get_placement_decision(
        self,
        input_data: PlacementDecisionInput,
    ) -> PlacementDecision:
        """Decide a single placement (visibility + resolved payload).

        Pure delegation to ``LocalRuntime.get_placement_decision``.

        Source: local-runtime.ts getPlacementDecision (parity-locked).
        """
        return self._runtime.get_placement_decision(input_data)

    def get_placement_decisions(
        self,
        inputs: list[PlacementDecisionInput],
    ) -> list[PlacementDecision]:
        """Decide multiple placements, order-preserving.

        The batch form of :meth:`get_placement_decision` — the same
        decision path ("getting placement decisions" in the server
        surface). Pure delegation to
        ``LocalRuntime.get_placement_decisions``.

        Source: local-runtime.ts getPlacementDecisions (parity-locked).
        """
        return self._runtime.get_placement_decisions(inputs)

    def get_placement(
        self,
        config: dict[str, Any],
    ) -> PlacementDecision | None:
        """Resolve the winning placement for a surface slot (plan 147
        REQ-11) — the surface-keyed counterpart to
        :meth:`get_placement_decision`. Pure delegation to
        ``LocalRuntime.get_placement``: the slot is resolved from the
        config's ``placement_slots`` registry into a placement record, then
        the same resolver pipeline decides. Returns ``None`` when no slot
        matches.

        Source: local-runtime.ts getPlacement (parity-locked).
        """
        return self._runtime.get_placement(config)

    def evaluate_trial_status(
        self,
        *,
        instances: Sequence[Mapping[str, Any]],
        now_iso: str,
        base_plan_handle: str | None = None,
        usage_balances: Mapping[str, float] | None = None,
    ) -> dict[str, Any]:
        """Evaluate this tenant's ``free_trial_rules`` /
        ``reverse_trial_rules`` against a customer's trial instances →
        the runtime ``UserTrialStatus``.

        Reads the trial-rule arrays from the exported config this SDK was
        constructed with, resolves the matching rule for the active
        trial instance, and derives the status. Returns
        ``{"trial": <UserTrialStatus dict> | None, "reverse_grants": ...}``.

        Pure + deterministic (caller supplies ``now_iso``); the same
        evaluator runs in the TS core (``@revt-eng/core``'s
        ``evaluateTrialStatus``), so both decide identically.

        Source: trial-status.ts evaluateTrialStatus (parity-locked).
        """
        return _evaluate_trial_status(
            instances=instances,
            now_iso=now_iso,
            free_trial_rules=self._free_trial_rules,
            reverse_trial_rules=self._reverse_trial_rules,
            base_plan_handle=base_plan_handle,
            usage_balances=usage_balances,
        )


# ── Trial-status PlanProvider overlay (plan 43 TASK-12) ────────────────────

#: ``UserTrialStatus`` key → ``PlanProviderState`` key, in the same order and
#: with the same membership as the TS canonical's ``planTrialFields`` block
#: and Rust's ``overlay_trial_status_on_plan_provider``. Values are written
#: verbatim — see :class:`_TrialOverlayPlanProvider` on why no port coerces.
_TRIAL_OVERLAY_FIELD_MAP: tuple[tuple[str, str], ...] = (
    ("in_trial", "trial_active"),
    ("trial_limit_type", "trial_limit_type"),
    ("progress_percent", "trial_progress_percent"),
    ("days_remaining", "trial_days_remaining"),
    ("state", "trial_state"),
    ("usage_entitlement_handle", "trial_usage_entitlement_handle"),
    ("usage_consumed", "trial_usage_consumed"),
    ("usage_limit", "trial_usage_limit"),
)


def _targeting_context(user_id: str, user_context: UserContext) -> dict[str, Any]:
    """The user-context snapshot segment membership is evaluated from.

    The same fields the parity TS side hands ``createStaticProviders``
    (BL-0369): identity (``id`` drives ``rt_registration_state``), plan,
    ``custom`` traits, ``builtin_dimensions`` and ``experiments``. Absent
    fields are omitted, never ``None`` - an unset dimension is absence
    (plan 279 PD-4).
    """
    context: dict[str, Any] = {"id": user_id}
    plan_handle = user_context.get("plan_handle")
    if plan_handle:
        context["plan_handle"] = plan_handle
    for key in ("custom", "builtin_dimensions", "experiments"):
        value = user_context.get(key)
        if isinstance(value, dict):
            context[key] = value
    return context


def _numeric_or_none(value: Any) -> int | float | None:
    """Return ``value`` when it is a real ``int``/``float``, else ``None``.

    ``bool`` is excluded deliberately: it is an ``int`` subclass in Python but
    not a number in JSON, so treating ``True`` as ``1`` would let this port
    derive a ``trial_days_total`` neither TS nor Rust produces.
    """
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return value
    return None


class _TrialOverlayPlanProvider:
    """Wraps the static PlanProvider, merging the customer-supplied
    ``trial_status`` onto the resolved PlanProviderState. The trial
    fields drive the placement resolver's ``trial_progress`` /
    ``trial_ending`` / ``trial_ended`` / ``trial_converted`` gating
    plus milestone supersession (see ``trial_gating.py``).

    Mirrors the field-by-field mapping in the TS SDK's
    ``synthesizeProviderContext`` and the parity TS runner's overlay
    helper — keep these aligned when either side adds a field.

    **Numeric representation is passed through, not coerced** (BL-0155).
    The TS canonical's ``planTrialFields`` block spreads every
    ``UserTrialStatus`` field verbatim, so an integer ``progress_percent``
    stays an integer on the PlanProviderState. This port used to widen the
    four numeric fields through ``float()``, which made the provider-state
    map structurally different from TS's and Rust's for the same input —
    invisible to the parity gate only because its normalizer collapses
    integral floats and every ``trial_gating`` reader widens on read.
    ``trial_days_total`` is likewise derived with native ``+``, so
    ``int + int`` stays an ``int`` exactly as JS integer addition does.

    Source: web-sdk/customer-side.ts ``synthesizeProviderContext``
    (TS reference).
    """

    def __init__(self, base: DomainProvider, trial_status: dict[str, Any]) -> None:
        self._base = base
        self._trial_status = trial_status

    @property
    def domain(self) -> DomainProviderName:
        return self._base.domain

    @property
    def cache_ttl_ms(self) -> int | None:
        return getattr(self._base, "cache_ttl_ms", None)

    def resolve(self) -> Any:
        base_state = self._base.resolve()
        merged: dict[str, Any] = {**base_state} if isinstance(base_state, dict) else {}
        ts = self._trial_status

        for source_key, target_key in _TRIAL_OVERLAY_FIELD_MAP:
            value = ts.get(source_key)
            if value is not None:
                merged[target_key] = value

        # Time-mode only, and only when BOTH halves are present — mirroring
        # the TS `trial.day_number !== undefined && trial.days_remaining
        # !== undefined` guard rather than defaulting a missing half to zero.
        # Native `+` preserves the input kind (int + int -> int), matching
        # both JS arithmetic and Rust's integer-preserving sum; a
        # non-numeric half is skipped rather than raised, which is what the
        # Rust port's `as_f64()` guard does.
        day_number = _numeric_or_none(ts.get("day_number"))
        days_remaining = _numeric_or_none(ts.get("days_remaining"))
        if day_number is not None and days_remaining is not None:
            merged["trial_days_total"] = day_number + days_remaining

        return merged


_TRIAL_DATA_FIELDS: tuple[str, ...] = (
    "trial_limit_type",
    "progress_percent",
    "days_remaining",
    "day_number",
    "state",
    "usage_entitlement_handle",
    "usage_consumed",
    "usage_limit",
)


def _trial_status_carries_data(trial_status: dict[str, Any]) -> bool:
    """Whether a trial status carries data, as opposed to an untouched
    ``{"in_trial": False}`` default (BL-0120).

    The fields other than ``in_trial`` count too, so a usage-mode or
    edge-state trial (only ``state`` or the usage fields set) is recognised.
    Scaffold core's ``trialStatusCarriesData`` and the browser SDK's
    ``carriesTrialData``, field for field. ``None`` is an absent field, as
    everywhere in this port's trial overlay.
    """
    return trial_status.get("in_trial") is True or any(
        trial_status.get(field) is not None for field in _TRIAL_DATA_FIELDS
    )


def _plan_provider_without_plan(user_context: UserContext) -> DomainProvider:
    """The plan provider of a user who has trial data but no plan and no add-ons.

    ``create_static_providers`` builds none for that user. The state is the
    one Scaffold core's ``planProviderWithoutPlan`` and the browser SDK
    synthesize: an empty plan handle, plus the plan name, billing period and
    payment signals the context carries.
    """

    def _plan() -> dict[str, Any]:
        state: dict[str, Any] = {"current_plan_handle": ""}
        for source_key, target_key in (
            ("plan_name", "current_plan_name"),
            ("billing_period", "billing_period"),
            ("payment_failed", "payment_failed"),
            ("payment_at_risk", "payment_at_risk"),
        ):
            value = user_context.get(source_key)
            if value is not None:
                state[target_key] = value
        return state

    return _StaticProvider("plan", _plan, None)


def _overlay_trial_status_on_plan_provider(
    providers: list[DomainProvider],
    trial_status: dict[str, Any],
) -> list[DomainProvider]:
    """Replace the plan provider in ``providers`` with a wrapper that
    overlays ``trial_status`` fields onto the resolved PlanProviderState.

    Pure (returns a new list); no in-place mutation. Non-plan providers
    are passed through untouched. If no plan provider is present the input
    list is returned unchanged: the caller adds one first for a user whose
    trial carries data (:func:`_plan_provider_without_plan`).
    """
    return [
        _TrialOverlayPlanProvider(p, trial_status) if p.domain == "plan" else p for p in providers
    ]
