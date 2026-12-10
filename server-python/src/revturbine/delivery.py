"""Environment-scoped Playbook delivery sessions for one application user."""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from copy import deepcopy
from dataclasses import dataclass
from math import isfinite
from threading import Lock
from typing import Any

from ._delivery_http import (
    ConnectedDelivery,
    DeliveryError,
    DeliveryRequest,
    DeliveryResponse,
    config_request,
    get_config,
)
from .config import Playbook, parse_playbook_or_throw
from .core.decisions import EntitlementCheckResult, PlacementDecision, PlacementDecisionInput
from .sdk import RevTurbineCustomerSdk, UserContext

__all__ = [
    "ConnectedDelivery",
    "DeliveryError",
    "DeliveryInfo",
    "DeliveryRequest",
    "DeliveryResponse",
    "DeliveryScope",
    "DeliverySession",
    "LocalDelivery",
    "ScopedUserContext",
    "init_revturbine",
]


@dataclass(frozen=True)
class DeliveryScope:
    tenant_id: str
    environment_id: str


@dataclass(frozen=True)
class ScopedUserContext:
    """The app asserts where it loaded this user context."""

    scope: DeliveryScope
    context: UserContext


@dataclass(frozen=True)
class DeliveryInfo:
    scope: DeliveryScope
    requested_source: str
    actual_source: str
    version_id: str | None
    content_sha256: str | None
    fallback_reason: str | None = None


@dataclass(frozen=True)
class LocalDelivery:
    """A caller-owned file, optionally carrying named-environment price settings."""

    playbook: Playbook
    environment_id: str | None = None


def _unbound(view: Playbook, environment: str) -> set[tuple[str, str, str]]:
    findings = set()
    for kind in ("plan_variations", "addon_variations"):
        for row in view.get(kind, []):
            amount = row.get("price_amount")
            if (
                row.get("price_source") in {"static", "stripe"}
                and type(amount) in (float, int)
                and isfinite(amount)
                and amount > 0
                and not row.get("stripe_price_id")
                and isinstance(row.get("handle"), str)
            ):
                findings.add((environment, kind, row["handle"]))
    return findings


class DeliverySession:
    """Make decisions against the latest successfully admitted snapshot."""

    def __init__(
        self,
        load: Callable[[], tuple[Playbook, DeliveryInfo]],
        *,
        on_development_warning: Callable[[str, str, str], None] | None = None,
    ) -> None:
        self._load = load
        self._on_warning = on_development_warning
        self._warned: set[tuple[str, str, str]] = set()
        self._lock = Lock()
        self._generation = 0
        self._identity: tuple[DeliveryScope, str] | None = None
        self._ready: tuple[RevTurbineCustomerSdk, DeliveryInfo] | None = None

    def refresh(self, *, scoped_context: ScopedUserContext) -> DeliveryInfo:
        with self._lock:
            self._generation += 1
            generation = self._generation
            self._ready = None
            identity = self._identity
        try:
            if not isinstance(scoped_context, ScopedUserContext):
                raise DeliveryError("user_context_scope_required")
            scoped = deepcopy(scoped_context)
            user = scoped.context.get("user_id")
            if (
                not scoped.scope.tenant_id.strip()
                or not scoped.scope.environment_id.strip()
                or not isinstance(user, str)
                or not user.strip()
            ):
                raise DeliveryError("user_context_scope_required")
            if scoped.context.get("tenant_id") != scoped.scope.tenant_id:
                raise DeliveryError("user_context_scope_mismatch")
            if identity is not None and identity != (scoped.scope, user):
                raise DeliveryError("user_context_identity_mismatch")
            playbook, info = self._load()
            if info.scope != scoped.scope:
                raise DeliveryError("user_context_scope_mismatch")
            evaluator = RevTurbineCustomerSdk(user_context=scoped.context, playbook=playbook)
        except Exception as error:
            with self._lock:
                if generation != self._generation:
                    raise DeliveryError("refresh_superseded") from None
            if isinstance(error, DeliveryError):
                raise
            raise DeliveryError("playbook_unavailable") from None
        with self._lock:
            if generation != self._generation:
                raise DeliveryError("refresh_superseded")
            self._identity = (scoped.scope, user)
            self._ready = (evaluator, info)
            new_warnings = (
                _unbound(playbook, info.scope.environment_id) - self._warned
                if self._on_warning
                else set()
            )
            self._warned.update(new_warnings)
        if self._on_warning:
            for warning in sorted(new_warnings):
                self._on_warning(*warning)
        return info

    def _snapshot(self) -> tuple[RevTurbineCustomerSdk, DeliveryInfo]:
        if self._ready is None:
            raise DeliveryError("playbook_unavailable")
        return self._ready

    def delivery_info(self) -> DeliveryInfo:
        with self._lock:
            return self._snapshot()[1]

    def can(self, handle: str) -> EntitlementCheckResult:
        with self._lock:
            return self._snapshot()[0].can(handle)

    def check_entitlement(self, handle: str) -> EntitlementCheckResult:
        return self.can(handle)

    def get_eligible_plans(self) -> list[dict[str, Any]]:
        with self._lock:
            return deepcopy(self._snapshot()[0].get_eligible_plans())

    def get_eligible_addons(self) -> list[dict[str, Any]]:
        with self._lock:
            return deepcopy(self._snapshot()[0].get_eligible_addons())

    def get_placement_decision(self, input_data: PlacementDecisionInput) -> PlacementDecision:
        with self._lock:
            return deepcopy(self._snapshot()[0].get_placement_decision(input_data))

    def get_placement_decisions(
        self, inputs: list[PlacementDecisionInput]
    ) -> list[PlacementDecision]:
        with self._lock:
            return deepcopy(self._snapshot()[0].get_placement_decisions(inputs))

    def get_placement(self, config: dict[str, Any]) -> PlacementDecision | None:
        with self._lock:
            return deepcopy(self._snapshot()[0].get_placement(config))

    def evaluate_trial_status(
        self,
        *,
        instances: Sequence[Mapping[str, Any]],
        now_iso: str,
        base_plan_handle: str | None = None,
        usage_balances: Mapping[str, float] | None = None,
    ) -> dict[str, Any]:
        with self._lock:
            return self._snapshot()[0].evaluate_trial_status(
                instances=instances,
                now_iso=now_iso,
                base_plan_handle=base_plan_handle,
                usage_balances=usage_balances,
            )


def init_revturbine(
    *,
    delivery: ConnectedDelivery | LocalDelivery,
    scoped_context: ScopedUserContext,
    transport: Callable[[DeliveryRequest], DeliveryResponse] = get_config,
    on_development_warning: Callable[[str, str, str], None] | None = None,
) -> DeliverySession:
    """Load an authenticated Playbook for the caller's asserted user scope."""
    from ._delivery_payload import admit_response

    if isinstance(delivery, LocalDelivery):
        from ._delivery_file import prepare_local

        target = (delivery.environment_id or "").strip() or "production"
        file = deepcopy(delivery.playbook)

        def local() -> tuple[Playbook, DeliveryInfo]:
            prepared = prepare_local(file, target)
            playbook = parse_playbook_or_throw(
                prepared,
                "local Playbook",
                {
                    "tenant_id": scoped_context.scope.tenant_id,
                    "environment_id": target,
                },
            )
            if playbook is None:
                raise DeliveryError("playbook_unavailable")
            info = DeliveryInfo(
                DeliveryScope(playbook["tenant_id"], playbook["environment_id"]),
                "local",
                "local",
                playbook.get("playbook_version_id"),
                None,
            )
            return playbook, info

        session = DeliverySession(local, on_development_warning=on_development_warning)
    else:
        request = config_request(delivery)
        session = DeliverySession(
            lambda: admit_response(transport(request), delivery),
            on_development_warning=on_development_warning,
        )
    session.refresh(scoped_context=scoped_context)
    return session
