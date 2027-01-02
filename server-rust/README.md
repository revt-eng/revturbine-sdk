# revturbine — RevTurbine SDK for Rust

Headless, local-mode placement and entitlement decisioning. A stateless,
in-memory port of the same decision core the TypeScript SDK and the Python port
implement, held **byte-identical** to them by a cross-language parity gate.

Given a user context and a Playbook, it answers the server-side decision
questions:

- **`check_entitlement`** (alias **`can`**) — is a feature or limit allowed for
  this user?
- **`get_placement_decision`** / **`get_placement_decisions`** — which placement
  payload, if any, should this user see?
- **`get_eligible_plans`** / **`get_eligible_addons`** — which public catalog
  variations may this user be offered?
- **`evaluate_trial_status`** — what is this customer's trial state, per the
  Playbook's own trial rules?

No network call, no persistence, no async runtime. An entitlement gate is a
pure in-process computation, safe on a request hot path.

## Install

```bash
cargo add revturbine
```

`cargo add` writes the latest published version. The crate, the npm package and
the PyPI package are released together under one version number; to pin, use
the same version as the other RevTurbine SDKs you run
(`revturbine = "=<version>"`).

MSRV is **1.88**, declared as `rust-version` in `Cargo.toml`.

## Quick start

Construct one SDK per `(user_context, playbook)`:

```rust
use revturbine::runtime::PlacementDecisionInput;
use revturbine::sdk::{RevTurbineCustomerSdk, UserContext};
use serde_json::json;

let playbook: serde_json::Value =
    serde_json::from_str(&std::fs::read_to_string("playbook.json")?)?;

let user = UserContext {
    tenant_id: "tenant_abc".to_string(),
    user_id: "user_123".to_string(),
    // Optional — the user's current plan and usage:
    plan_handle: Some("pro".to_string()),
    usage: Some(json!({ "api_calls": { "used": 900, "limit": 1000 } })),
    ..Default::default()
};

let mut sdk = RevTurbineCustomerSdk::new(&user, &playbook)?;

// Entitlement gate. Read `allowed`, not `status` — the `degrade` enforcement
// mode is `limited` AND allowed.
let check = sdk.check_entitlement("advanced_analytics", None);
if !check.allowed {
    return Err(check.reason.unwrap_or_else(|| "denied".to_string()).into());
}

// Placement decision — which payload, if any, to show.
let decision = sdk.get_placement_decision(&PlacementDecisionInput {
    placement_id: "pl_dashboard_upsell".to_string(),
    user_id: "user_123".to_string(),
});
if decision["visible"] == true {
    render(&decision["output"]);
}
```

### User context

| Field | Required | Meaning |
|---|---|---|
| `tenant_id` | ✅ | Tenant identifier. |
| `user_id` | ✅ | Current user identifier. |
| `plan_handle` | — | The user's current plan handle (feeds the plan + entitlements providers). |
| `plan_name` | — | Display name; defaults to `plan_handle`. |
| `usage` | — | Per-entitlement overrides: `{handle: {used, limit}}`. |
| `trial_status` | — | Already-derived `UserTrialStatus`; overlaid onto the plan provider so `trial_*` gates can evaluate. |
| `payment_failed` | — | Billing-recovery signal for the retention qualifiers. |
| `payment_at_risk` | — | Billing-recovery signal for the retention qualifiers. |
| `tiers` | — | Current tier per `capability_tier` entitlement, for the tier gate. |
| `segment_ids` | — | Tenant segment handles the app already resolved. They count as membership for chipped payloads, segment-targeted rules and catalog eligibility. |
| `custom` | — | Customer traits that segment predicates evaluate over. |
| `builtin_dimensions` | — | Built-in dimension values the app sets (plan 279 PD-3). This is the only way a built-in `rt.<dimension>.<value>` segment can match. |
| `experiments` | — | Experiment-handle to variant-handle assignments, for experiment segments. |

Everything but `tenant_id` / `user_id` is optional, and every optional field
that is absent decides as "not set" rather than as a default value.

Segment membership fails closed. A segment counts only if `segment_ids` names
it or its predicates match `custom`, the plan or `builtin_dimensions`. Before
BL-0369 every configured segment was treated as matched.

Omitting `trial_status` is the one easy mistake: without it every `trial_*`
gate reads "no trial" and silently declines rather than erroring.

### Public surface

| Method | Returns |
|---|---|
| `check_entitlement(handle, context)` | `EntitlementCheckResult` |
| `can(handle, context)` | `EntitlementCheckResult` — the advertised alias |
| `get_placement_decision(input)` | `serde_json::Value` |
| `get_placement_decisions(inputs)` | `Vec<Value>`, order preserved |
| `get_placement(config)` | `Option<Value>` — surface-keyed slot resolution |
| `get_eligible_plans()` | `Vec<EligiblePlan>` |
| `get_eligible_addons()` | `Vec<EligibleAddon>` |
| `evaluate_trial_status(instances, now_iso, base_plan_handle, usage_balances)` | `TrialEvaluation` |

Plus one free function, `revturbine::format_currency_minor_units(amount,
currency, locale)`, which renders a catalog variation's minor-unit price the
way the browser SDK and the Python port render it.

That is the entire decision API. There is no storage or persistence parameter —
the instance is stateless by construction, so "refresh the Playbook" is just
"build a new SDK" and atomically swap the reference your handlers read.

A malformed Playbook is an **error at construction**, not a degraded decision:
`RevTurbineCustomerSdk::new` returns `Err`. A partially-understood Playbook can
silently over-grant, so it fails closed instead.

### Server-key calls

`revturbine::server::RevTurbineServer` holds your server key and makes the
server-key calls. It evaluates nothing. The calls are the ones the Node client
(`RevTurbineServer` in `@revturbine/sdk/headless`) and the Python package make,
with the same requests and the same `reason` values. The key is sent to an
`https` endpoint only.

- `create_client_session(request)` mints a short-lived `rt_client_` token for
  one signed-in user. `request` is anything that becomes the generated
  `ServerClientSessionCreate`: a subject (`"user_123"`),
  `json!({ "subject": "user_123", "environment_id": "staging", "surface":
  "billing", "capabilities": ["context:read"] })` with plain strings, or the
  generated type itself. With no `capabilities`, `["context:read"]` is sent.
  The answer is read as the generated `ServerClientSession` and returned
  inside `ClientSessionResult`, whose `Debug` leaves the token out:
  `session.client_token()` is the token to hand to your frontend,
  `session.expires_at()` a `chrono::DateTime<Utc>`, and `into_inner()` the
  generated type. It returns `Err(ClientSessionError)` (the HTTP `status`, no
  `reason`); a blank subject, an environment name the type does not accept or
  an unknown field is refused before anything is sent, with no status and code
  `invalid_body`.
- `assign_seat_type(user_id, Some("admin"), &AssignSeatTypeOptions::default())`
  assigns a user's seat type; `None` clears it. It returns the generated
  `ServerUserContextAssignment`, or
  `Err(SeatAssignmentError)` with a `reason` (`InvalidRequest`, `Unauthorized`,
  `Forbidden`, `UnknownSeatType`, `UnknownDimensionValue`, `RequestFailed`).
- `set_builtin_dimensions(user_id, &BuiltinDimensionsWrite::new()
  .set("subscription_state", "paid"), override_)` sets built-in dimension
  values; `.clear(..)` clears one, and `override_: true` pins the values
  against RevTurbine enrichment. It also takes a generated
  `ServerBuiltinDimensionsWrite`, which cannot express a clear. It returns
  `ServerUserContextAssignment`, or `Err(DimensionWriteError)`
  (`InvalidRequest`, `Unauthorized`, `Forbidden`, `UnknownDimensionValue`,
  `RequestFailed`).
- `get_builtin_dimensions(user_id)` reads the control plane's built-in
  dimensions for a user as the generated `ServerUserBuiltinDimensions`; pass
  `serde_json::to_value(&resolved.builtin_dimensions)?` to local evaluation as
  `server_builtin_dimensions`. It returns `Err(BuiltinDimensionsError)`
  (`InvalidRequest`, `Unauthorized`, `Forbidden`, `RequestFailed`).

`set_server_held_context(user_id, &ServerHeldContextWrite { plan, usage,
custom, observed_at })` takes the generated `revturbine::types::ServerHeldContextWrite`
and sends the plan, usage (by entitlement handle) and
approved custom traits you hold for a user, for scheduled slots to read while
the user is away (ST-1818). `plan: Some(None)` and a `None` map entry clear a
value; a field left at its default is kept. It returns
`ServerUserContextAssignment`, or `Err(ServerHeldContextError)` with a `reason` (`InvalidRequest`,
`Unauthorized`, `Forbidden`, `ObservedAtInFuture`, `UnknownEntitlement`,
`UnapprovedTrait`, `Conflict`, `RequestFailed`). The request is the one the
Node and Python SDKs send, byte for byte, and the key is sent to an `https`
endpoint only.

The body sent is a generated `ServerHeldContextUpsert`. The request types are
closed: an unknown field is refused. The response types are open: a field a
newer control plane adds is ignored. An answer that lacks a required field or
holds a value the type does not accept is refused as `RequestFailed` with
code `invalid_response`, never returned as a `serde_json::Map`.
`ClientSessionResult` wraps the generated `ServerClientSession` and adds no
field: it exists so that a logged session does not show the token (the
generated type derives `Debug`). `BuiltinDimensionsWrite` stays hand-written:
the generated dimension write cannot send a `null` clear or keep the order the
values were set in.

`RevTurbineServer::new` uses the built-in HTTPS transport and needs the
`connected-delivery` feature. Without the feature,
`RevTurbineServer::with_transport` takes your own `ServerTransport`.

## Scope

This crate mirrors [`server-python`](../server-python/) exactly: the
`create_static_providers` → `LocalRuntime` substrate plus a thin,
output-transparent public type that adds zero decision logic of its own.

It is deliberately **not** a port of the browser SDK. Intentionally absent
(plan 33 REQ-14, inherited by plan 185 REQ-2): `identify`,
dismiss/snooze/convert, treatment-interaction tracking, `capture`,
`bootstrap_placement_decisions`, decision-cache and interaction-state
hydration, HTTP-backed dual-mode dispatch, segment and personalization-token
derivation from raw traits, analytics, theming, and browser storage.

## Parity guarantee

Every public method delegates to the same decision substrate the TypeScript SDK
uses. `tests/parity/` drives all three languages through one shared fixture
corpus and asserts **byte-identical** normalized output on every commit.

A divergence is a **Rust-port bug, never a fixture to loosen.** TypeScript is
canonical — including where it is arguably wrong, because a port that is "more
correct" in isolation is still divergent. Where the shared contract itself
needs to change, it changes in all three ports together.

## Naming and versioning

Distribution name and import name are both `revturbine`, unscoped — the Python
port's scheme verbatim. crates.io has no scoping mechanism, which makes the
unscoped PyPI name the exact analog rather than a compromise. (The TypeScript
packages stay scoped: `@revt-eng/sdk` internally, `@revturbine/sdk` publicly.)

The version is **lockstep** with `web-sdk/package.json` and
`server-python/pyproject.toml` — all three always carry the same number.

## Generated code

Two modules are generated and committed. Never hand-edit either; the next sync
silently discards the change.

| Module | Source of truth | Regenerate with |
|---|---|---|
| `src/types.rs` | scaffold Zod schemas → JSON Schema → typify | `node scripts/sync-rust-types.mjs` (repo root) |

The sync copies `published/v<VERSION>/sdk-rust/revturbine_types.rs` from a
revturbine-scaffold checkout: `$REVTURBINE_SCAFFOLD_DIR` when set, else
`@revt-eng/schema` where it is a workspace link to a checkout, else the
installed registry package, and that last one only when its version is later
than the recorded one. `scripts/vendored-types.record.json` records the Scaffold
commit, its `VERSION` and the sha256 of the source file and of `src/types.rs`;
commit it with the copy.

`pnpm check:vendored-types` (part of `pnpm verify`) reads no registry and does
not compare versions with the pin. On its own it checks `src/types.rs` against
the record. With `$REVTURBINE_SCAFFOLD_DIR` set, or the workspace link present,
it also compares the copy with that checkout's file, byte for byte, and fails
if the directory is named but cannot be read.
`node scripts/sync-rust-types.mjs --check` runs the same check for this file.

### Lints and generated code

The crate denies `unsafe_code` and `clippy::all`, and warns on `missing_docs`.
Generated modules are exempted **at the module boundary** in `src/lib.rs` —
never by editing the generated file and never by relaxing the crate-wide
setting.

## Development

```bash
cargo test
cargo clippy --all-targets   # denies clippy::all in hand-written code
cargo fmt --check
```

Raise the MSRV deliberately, never incidentally — customers pin against it.
