"""Direct Playbook transport for the server delivery adapter."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from http.client import HTTPException, HTTPSConnection
from typing import Literal
from urllib.parse import urlencode, urlsplit

from .types import ValidationFinding

_RESERVED = {"production", "default", "simulation", "local", "live", "test"}


def valid_named_environment(name: str) -> bool:
    return name not in _RESERVED and re.fullmatch(r"[a-z][a-z0-9-]{1,31}", name) is not None


class DeliveryError(Exception):
    """A stable, credential-free refusal from the delivery adapter."""

    def __init__(
        self,
        code: str,
        *,
        status: int | None = None,
        request_id: str | None = None,
        requested_environment: str | None = None,
        findings: tuple[ValidationFinding, ...] = (),
    ) -> None:
        self.findings = findings
        self.code = code
        self.status = status
        self.request_id = request_id
        self.requested_environment = requested_environment
        super().__init__(code)


@dataclass(frozen=True)
class ConnectedDelivery:
    origin: str
    server_key: str = field(repr=False)
    environment_id: str | None = None
    playbook_source: Literal["draft", "launched"] = "launched"


@dataclass(frozen=True)
class DeliveryRequest:
    host: str
    port: int | None
    path: str
    bearer: str = field(repr=False)


@dataclass(frozen=True)
class DeliveryResponse:
    status: int
    headers: tuple[tuple[str, str], ...]
    body: bytes = field(repr=False)


def config_request(delivery: ConnectedDelivery) -> DeliveryRequest:
    try:
        origin = urlsplit(delivery.origin)
        port = origin.port
    except ValueError:
        raise DeliveryError("delivery_origin_invalid") from None
    if (
        origin.scheme != "https"
        or not origin.hostname
        or origin.path not in ("", "/")
        or origin.username is not None
        or origin.password is not None
        or origin.fragment
        or origin.query
    ):
        raise DeliveryError("delivery_origin_invalid")
    if not delivery.server_key.strip() or any(
        ord(c) < 33 or ord(c) > 126 for c in delivery.server_key
    ):
        raise DeliveryError("delivery_credential_invalid")
    environment = (delivery.environment_id or "").strip()
    if delivery.playbook_source not in ("draft", "launched"):
        raise DeliveryError("invalid_playbook_selector")
    if delivery.playbook_source == "draft" and (not environment or environment == "production"):
        raise DeliveryError("draft_not_allowed_in_production")
    if environment and environment != "production" and not valid_named_environment(environment):
        raise DeliveryError("environment_invalid")
    query = {"environment_id": environment} if environment else {}
    if delivery.playbook_source == "draft":
        query["playbook"] = "draft"
    path = "/api/sdk/config" + ("?" + urlencode(query) if query else "")
    return DeliveryRequest(origin.hostname, port, path, delivery.server_key)


def get_config(request: DeliveryRequest) -> DeliveryResponse:
    """Issue a single HTTPS GET. The connection API does not follow redirects."""
    connection = HTTPSConnection(request.host, request.port, timeout=10)
    try:
        connection.request(
            "GET",
            request.path,
            headers={
                "Authorization": "Bearer " + request.bearer,
                "Accept": "application/json",
                "Cache-Control": "no-store",
            },
        )
        response = connection.getresponse()
        if 300 <= response.status < 400 and response.status != 304:
            raise DeliveryError("environment_delivery_destination")
        limit = 16 * 1024 * 1024
        body = response.read(limit + 1)
        if len(body) > limit:
            raise DeliveryError("playbook_response_too_large")
        return DeliveryResponse(response.status, tuple(response.getheaders()), body)
    except (OSError, HTTPException, ValueError):
        raise DeliveryError("playbook_delivery_unavailable") from None
    finally:
        connection.close()
