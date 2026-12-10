"""Prepare a portable file for evaluation without exposing authoring settings."""

from __future__ import annotations

import re
from copy import deepcopy
from typing import Any

from pydantic import ValidationError

from ._delivery_http import DeliveryError, valid_named_environment
from .config import Playbook, assert_playbook_extensions_supported
from .types import PortablePlaybookEnvironmentConfig

_KINDS = ("plan_variations", "addon_variations")
_FIELD = re.compile(r"(?:stripe|provider).*price.*(?:id|ids)|^price_?ids?$", re.IGNORECASE)
_PRICE = re.compile(r"\bprice_[A-Za-z0-9_]+\b")


def _inventory(value: Any, prices: set[str], opaque: bool = False) -> None:
    if isinstance(value, list):
        for item in value:
            _inventory(item, prices, opaque)
    elif isinstance(value, dict):
        for key, child in value.items():
            field = _FIELD.search(key) is not None
            if opaque:
                prices.update(_PRICE.findall(key))
            if field and isinstance(child, str):
                prices.add(child)
            _inventory(child, prices, opaque or field or key == "extension_rules")
    elif opaque and isinstance(value, str):
        prices.update(_PRICE.findall(value))


def _strip(value: Any) -> None:
    if isinstance(value, list):
        for item in value:
            _strip(item)
    elif isinstance(value, dict):
        for key, child in value.items():
            if _FIELD.search(key):
                value[key] = None
            elif key == "extension_rules" and isinstance(child, list):
                kept = []
                for rule in child:
                    ids: set[str] = set()
                    _inventory(rule, ids, True)
                    if not ids:
                        kept.append(rule)
                value[key] = kept
            else:
                _strip(child)


def prepare_local(file: Playbook, environment: str) -> Playbook:
    view = deepcopy(file)
    if "environments" not in view:
        return view
    assert_playbook_extensions_supported(view)
    if environment != "production" and not valid_named_environment(environment):
        raise DeliveryError("environment_invalid")
    settings = view.pop("environments")
    if not isinstance(settings, dict):
        raise DeliveryError("invalid_environment_price_settings")
    production: set[str] = set()
    _inventory(view, production)
    rows = {kind: view.get(kind, []) for kind in _KINDS}
    if any(
        not isinstance(group, list) or any(not isinstance(row, dict) for row in group)
        for group in rows.values()
    ):
        raise DeliveryError("invalid_playbook_variations")
    chosen: dict[tuple[str, str], str] = {}
    for name, body in settings.items():
        if not isinstance(name, str) or not valid_named_environment(name):
            raise DeliveryError("environment_invalid")
        try:
            config = PortablePlaybookEnvironmentConfig.model_validate(body)
        except ValidationError:
            raise DeliveryError("invalid_environment_price_settings") from None
        if config.price_links is None:
            continue
        owners: set[str] = set()
        for kind in _KINDS:
            seen: set[str] = set()
            current = {
                r.get("handle"): r
                for r in rows[kind]
                if r.get("is_current") is not False and not r.get("is_deleted")
            }
            for link in getattr(config.price_links, kind) or []:
                handle, price = link.handle, link.stripe_price_id
                row = current.get(handle)
                if (
                    row is None
                    or row.get("price_source") == "clerk"
                    or handle in seen
                    or price in owners
                    or price in production
                ):
                    raise DeliveryError("invalid_environment_price_settings")
                owners.add(price)
                seen.add(handle)
                if name == environment:
                    chosen[(kind, handle)] = price
    view["environment_id"] = environment
    if environment != "production":
        _strip(view)
        for kind in _KINDS:
            for row in rows[kind]:
                row["stripe_price_id"] = chosen.get((kind, row.get("handle")))
    return view
