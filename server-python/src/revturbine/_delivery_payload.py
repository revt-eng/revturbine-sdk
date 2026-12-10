"""Validate the direct response before exposing it to a local evaluator."""

from __future__ import annotations

import hashlib
import json
import re

from pydantic import TypeAdapter, ValidationError

from ._delivery_http import (
    ConnectedDelivery,
    DeliveryError,
    DeliveryResponse,
    valid_named_environment,
)
from .config import PLAYBOOK_FORMAT_VERSION, Playbook, assert_playbook_payload_readable
from .delivery import DeliveryInfo, DeliveryScope
from .types import DeliveryPlaybook, ValidationFinding
from .types import Playbook as AuthoredPlaybook

_FINDINGS = TypeAdapter(tuple[ValidationFinding, ...])

_REFUSALS = frozenset(
    {
        "environment_not_found",
        "environment_key_mismatch",
        "environment_archived",
        "draft_not_allowed_in_production",
        "draft_environment_key_required",
        "draft_delivery_disabled",
        "draft_delivery_forbidden",
        "environment_not_supported",
        "environment_scope_disabled",
        "environment_invalid",
        "environment_access_denied",
        "no_active_config",
        "no_active_release",
        "origin_not_allowed",
        "ip_not_allowed",
    }
)


def _refusal(response: DeliveryResponse, request: ConnectedDelivery) -> DeliveryError:
    try:
        body = json.loads(response.body.decode("utf-8"))
    except (ValueError, UnicodeError):
        body = None
    request_id = next(
        (value for name, value in response.headers if name.lower() == "x-request-id"), None
    )
    if isinstance(body, dict) and isinstance(body.get("request_id"), str):
        request_id = body["request_id"]
    if not isinstance(request_id, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", request_id):
        request_id = None

    def refusal(code: str, findings: tuple[ValidationFinding, ...] = ()) -> DeliveryError:
        return DeliveryError(
            code,
            status=response.status,
            request_id=request_id,
            requested_environment=request.environment_id,
            findings=findings,
        )

    if request.playbook_source == "draft" and response.status == 422:
        rows = body.get("findings") if isinstance(body, dict) else None
        if (
            isinstance(body, dict)
            and body.get("error") == "draft_invalid"
            and isinstance(rows, list)
            and len(rows) <= 256
        ):
            try:
                findings = _FINDINGS.validate_json(json.dumps(rows, allow_nan=False), strict=True)
            except ValueError:
                return refusal("draft_delivery_invalid_response")
            return refusal("draft_invalid", findings)
        return refusal("draft_delivery_invalid_response")

    if isinstance(body, dict):
        error = body.get("error")
        codes = [error, error.get("code") if isinstance(error, dict) else None, body.get("code")]
        details = body.get("details")
        if isinstance(details, list):
            codes.extend(item.get("code") for item in details if isinstance(item, dict))
        for code in codes:
            if isinstance(code, str) and code in _REFUSALS:
                return refusal(code)
    return refusal("playbook_unavailable")


def admit_response(
    response: DeliveryResponse, request: ConnectedDelivery
) -> tuple[Playbook, DeliveryInfo]:
    if response.status != 200:
        raise _refusal(response, request)
    headers: dict[str, str] = {}
    for name, value in response.headers:
        key = name.lower()
        if key.startswith("x-rt-") or key == "x-bundle-sha256":
            if key in headers:
                raise DeliveryError("draft_delivery_metadata_mismatch")
            headers[key] = value
    digest = hashlib.sha256(response.body).hexdigest()
    if headers.get("x-bundle-sha256") != digest:
        raise DeliveryError("environment_delivery_mismatch")
    try:
        raw = json.loads(response.body.decode("utf-8"))
        if not isinstance(raw, dict) or "environments" in raw:
            raise DeliveryError("environment_delivery_mismatch")
        assert_playbook_payload_readable(raw)
        tenant = raw.get("tenant_id")
        env = raw.get("environment_id")
        version = raw.get("playbook_version_id")
        if (
            not isinstance(tenant, str)
            or not tenant.strip()
            or not isinstance(env, str)
            or not env.strip()
            or not isinstance(version, str)
            or not version.strip()
        ):
            raise DeliveryError("environment_delivery_mismatch")
        selected = (request.environment_id or "").strip()
        if (selected and env != selected) or (
            headers.get("x-rt-environment-id", "production") != env
        ):
            raise DeliveryError("environment_delivery_mismatch")
        kind = "released"
        fallback = None
        if request.playbook_source == "draft":
            payload = DeliveryPlaybook.model_validate(raw)
            source = payload.playbook_source.root
            kind = source.kind
            if not valid_named_environment(env) or headers.get("x-rt-playbook-source") != kind:
                raise DeliveryError("draft_delivery_metadata_mismatch")
            if source.kind == "draft":
                if (
                    source.draft_id != version
                    or headers.get("x-rt-draft-id") != source.draft_id
                    or "x-rt-playbook-reason" in headers
                ):
                    raise DeliveryError("draft_delivery_metadata_mismatch")
            else:
                fallback = source.reason
                if headers.get("x-rt-playbook-reason") != fallback or "x-rt-draft-id" in headers:
                    raise DeliveryError("draft_delivery_metadata_mismatch")
            raw.pop("playbook_source")
            raw["format_version"] = PLAYBOOK_FORMAT_VERSION
        elif "playbook_source" in raw or any(
            k in headers for k in ("x-rt-playbook-source", "x-rt-draft-id", "x-rt-playbook-reason")
        ):
            raise DeliveryError("environment_delivery_mismatch")
        AuthoredPlaybook.model_validate(raw)
        return raw, DeliveryInfo(
            DeliveryScope(tenant, env), request.playbook_source, kind, version, digest, fallback
        )
    except (ValidationError, ValueError, UnicodeError):
        raise DeliveryError("invalid_delivery_playbook") from None
