# RevTurbine SDK — Python

Headless, **in-memory** entitlement and placement decisioning for Python
services. `RevTurbineCustomerSdk` (plan 33 TASK-7) decides in-process from a
caller-supplied user context + Playbook snapshot — no network, no
persistence beyond memory. Its decision output is **byte-identical** to the
canonical TypeScript `LocalRuntime` (cross-language parity is gate-enforced via
`revturbine-sdk-internal/tests/parity/`).

**Full docs:** the published Astro docs site — *Getting Started → Python SDK*
(source: `pages-build/src/content/docs/getting-started/python.mdx`).

## Install

Published on **PyPI** as [`revturbine`](https://pypi.org/project/revturbine/).
Requires Python ≥ 3.10.

```bash
pip install revturbine
```

Releases are tag-driven and version-locked with `@revturbine/sdk` — the same
version number always ships for both. (Contributors developing in this repo
use the editable install under [Local development](#local-development)
instead. The old GitHub-Release distribution on the now-archived
`revt-eng/revturbine-external` is retired.)

## Quick start

```python
import json
from revturbine import RevTurbineCustomerSdk

with open("playbook.json") as f:
    playbook = json.load(f)

sdk = RevTurbineCustomerSdk(
    user_context={"tenant_id": "tenant_abc", "user_id": "user_123", "plan_handle": "pro"},
    playbook=playbook,
)

if not sdk.check_entitlement("advanced_analytics")["allowed"]:
    raise PermissionError("not entitled")

decision = sdk.get_placement_decision(
    {"placement_id": "pl_dashboard_upsell", "user_id": "user_123"}
)
```

### Public API

- `RevTurbineCustomerSdk(*, user_context, playbook)` — keyword-only;
  `user_context` requires `tenant_id` + `user_id` (optional `plan_handle`,
  `plan_name`, `usage`). Stateless / in-memory — no storage parameter.
- `check_entitlement(handle, context=None) -> EntitlementCheckResult`
- `can(handle, context=None)` — the advertised alias of `check_entitlement`
  (same canonical/alias pair as the scaffold SDK function surface and the
  server-node port)
- `get_placement_decision(input) -> PlacementDecision`
- `get_placement_decisions(inputs) -> list[PlacementDecision]`

`revturbine.delivery.init_revturbine` prepares a connected or portable
Playbook for an application-supplied scoped user context. It returns a session
that checks readiness on every decision. Call `refresh` with the same identity
and scope to read current content. A rejected refresh invalidates the session
until a later refresh succeeds. A validated `draft_invalid` error includes
the producer's structured findings, request ID when available, and HTTP status.

`revturbine.server.RevTurbineServer(endpoint=..., api_key=...)` holds your server
key and makes the server-key calls. It evaluates nothing. The calls are the
ones the Node client (`RevTurbineServer` in `@revturbine/sdk/headless`) and the
Rust crate make, with the same requests and the same `reason` values. The key
is sent to an `https` endpoint only.

- `create_client_session(subject, *, environment_id=None, surface=None,
  capabilities=None)` mints a short-lived `rt_client_` token for one signed-in
  user. The request is the generated `ServerClientSessionCreate` (you can also
  pass one in place of the subject) and the result is the generated
  `ServerClientSession`, returned as `ClientSessionResult`: the same model,
  except that `repr()` and `str()` leave the token out. `session.client_token`
  is the token to hand to your frontend, `session.expires_at` a timezone-aware
  `datetime`. With no `capabilities`, `["context:read"]` is sent. It raises
  `ClientSessionError` (the HTTP `status`, no `reason`); a blank subject or an
  environment name the model does not accept is refused before anything is
  sent, with no status and code `invalid_body`.
- `assign_seat_type(user_id, seat_type_handle, *, builtin_dimensions=None,
  override=False)` assigns a user's seat type; `None` clears it. It returns a
  `ServerUserContextAssignment`. It raises
  `SeatAssignmentError` with a `reason` (`invalid_request`, `unauthorized`,
  `forbidden`, `unknown_seat_type`, `unknown_dimension_value`,
  `request_failed`).
- `set_builtin_dimensions(user_id, {"subscription_state": "paid"}, *,
  override=False)` sets built-in dimension values; `None` clears one, and
  `override=True` pins the values against RevTurbine enrichment. The values are
  a mapping or a generated `ServerBuiltinDimensionsWrite`; it returns a
  `ServerUserContextAssignment`. It raises
  `DimensionWriteError` (`invalid_request`, `unauthorized`, `forbidden`,
  `unknown_dimension_value`, `request_failed`).
- `get_builtin_dimensions(user_id)` reads the control plane's built-in
  dimensions for a user as a `ServerUserBuiltinDimensions`; pass
  `result.builtin_dimensions.model_dump(mode="json", exclude_none=True)` to
  local evaluation as `server_builtin_dimensions`. It raises
  `BuiltinDimensionsError` (`invalid_request`, `unauthorized`, `forbidden`,
  `request_failed`).
- `set_server_held_context(user_id, {"plan", "usage", "custom", "observed_at"})`
  sends the plan, usage (by entitlement handle) and approved custom traits you
  hold for a user, for scheduled slots to read while the user is away
  (ST-1818). The context is a generated `ServerHeldContextWrite` or a mapping
  of the same shape, which is validated into one before anything is sent; it
  returns a `ServerUserContextAssignment`. `None` clears a value; a key you
  leave out is kept. It raises
  `ServerHeldContextError` with a `reason` (`invalid_request`, `unauthorized`,
  `forbidden`, `observed_at_in_future`, `unknown_entitlement`,
  `unapproved_trait`, `conflict`, `request_failed`). The request is the one
  the Node and Rust SDKs send, byte for byte. The key is sent to an `https`
  endpoint only.

The request and response models are the generated ones in `revturbine.types`
(`ServerHeldContextWrite`, `ServerHeldPlan`, `ServerHeldUsageEntry`,
`ServerBuiltinDimensionsWrite`, `ServerUserContextAssignment`,
`ServerUserBuiltinDimensions`, `ServerClientSessionCreate`,
`ServerClientSession`), and the body `set_server_held_context` sends
is a generated `ServerHeldContextUpsert`. The request models are closed: an
unknown field is refused before anything is sent. The response models are
open: a field a newer control plane adds is ignored. An answer that lacks a
required field or holds a value the model does not accept is refused as
`request_failed` with code `invalid_response`, never returned as a plain
`dict`. `ClientSessionResult` is a subclass of the generated
`ServerClientSession` and adds no field: it exists so that a logged or printed
session does not show the token.

## Project layout

```
server-python/
├── pyproject.toml          ← package metadata + tool config (ruff, mypy, pytest)
├── tox.ini                 ← test/lint/type matrix
├── .pre-commit-config.yaml ← ruff + mypy hooks (scoped to this dir)
├── src/revturbine/         ← the headless SDK (sdk.py + core/ port)
└── tests/                  ← pytest suite (incl. tests/test_public_api.py)
```

## Local development

```bash
pip install -e ".[dev]"
pytest                  # unit + smoke + parity-contract tests
mypy                    # strict type-check of src/ and tests/
ruff check src tests    # lint (CI scope)
ruff format --check src tests
tox                     # full matrix (py310–py313 + lint + type)
```

Cross-language parity (run from the SDK repo root):

```bash
node scripts/run-parity.mjs   # TS + Python runners, byte-diff (the gate)
```

### Regenerating vendored types

`src/revturbine/types.py` is a copy of the Pydantic models revturbine-scaffold
generates, and `server-rust/src/types.rs` is the Rust copy. Never hand-edit
either. Both come from one revturbine-scaffold checkout, the file under
`published/v<VERSION>/sdk-python` (or `sdk-rust`), and
`scripts/vendored-types.record.json` records which: the Scaffold commit, its
`VERSION` and the sha256 of each source file and each copy.

To refresh them, from the SDK repo root:

```bash
REVTURBINE_SCAFFOLD_DIR=../revturbine-scaffold pnpm sync:python-types
REVTURBINE_SCAFFOLD_DIR=../revturbine-scaffold pnpm sync:rust-types
```

Without `REVTURBINE_SCAFFOLD_DIR`, the sync reads `@revt-eng/schema` where it
is a workspace link to a checkout, and the installed registry package last. A
registry package is used only when its version is later than the recorded one,
so `pnpm revt:sync` on an older pin keeps the newer copies and says so. Commit
the two copies and the record together.

`pnpm check:vendored-types` (part of `pnpm verify`) reads no registry and does
not compare versions with the pin. On its own it checks each copy against the
record, so a hand edit or a copy from another source fails. With
`REVTURBINE_SCAFFOLD_DIR` set, or `@revt-eng/schema` linked to a checkout, it
also compares each copy with that checkout's generated file, byte for byte, and
fails if the directory is named but cannot be read.
`pnpm sync:python-types --check` and `pnpm sync:rust-types --check` run the
same check for one language.

## Dependencies

- Runtime: `pydantic>=2.0`.
- Connected delivery and `revturbine.server` use the Python standard library
  for their HTTPS transport.
