# Changelog

Release notes and breaking changes for the RevTurbine SDKs. `@revturbine/sdk` (npm), `revturbine`
(PyPI) and `revturbine` (crates.io) are **version-locked** — they always ship the
same version number, so a version here applies to all three unless an entry says
otherwise.

Verified for `0.8.1`: npm `0.8.1`, PyPI `0.8.1`, crates.io `0.8.1` (2026-09-14).

Every breaking change is recorded in the same shape, because the thing that cost
an integration the most time was not the change itself but not being able to
answer *"which version broke this, and which version made it loud?"*:

| field | what it answers |
|---|---|
| **What changed** | the old shape and the new one, concretely |
| **Landed in** | the version that introduced the change |
| **Fail-closed in** | the version where the old shape stopped being silently tolerated. Often the same version; when it is **not**, the gap is where integrations break quietly. |
| **Proving test** | the test in this repo that would fail if the behaviour regressed |

A change whose "Fail-closed in" is later than its "Landed in" had a window where
the old shape was accepted and did nothing. Those windows are the expensive ones.

> **What this file is not yet.** A CI guard fails any PR that changes a
> `@public`-tagged export signature without touching this file. That tagging
> was thin (4 of ~73 methods) until BL-0005 (2026-09-22, no release — TSDoc
> and snapshot only) widened it to **34** of `RevTurbineCustomerSdk`'s **67**
> non-private methods, plus 5 provider/hook entry points
> (`initRevTurbine`, `RevTurbineProvider`, `useCan`, `useEntitlement`,
> `useGatedAction`) — every method a customer-facing guide, skill, the
> starter, or a demo app calls directly. The remaining ~33 methods are
> internal-only paths (called only by the SDK's own placement components,
> React bindings, or other internal packages) and stay untagged, so a
> breaking change to one of *those* still will not be caught automatically —
> it depends on whoever writes the PR. Entries here are reliable; the absence
> of an entry for a currently-untagged method is not yet proof that nothing
> changed.

> **Note on 0.x.** These packages are pre-1.0, so breaking changes ship in the
> **minor** position (`0.6.0` → `0.7.0`), not the major. `npm`'s caret on a `0.x`
> range does **not** span minors, so `^0.7.0` will not silently pull `0.8.0`.

Built-in decision reason values have a separate reviewed
[compatibility baseline](docs/reason-code-contract.md). Live fixture checks
protect those values independently of `@public` method tags; baseline changes
also require a changelog entry.

## Unreleased

- **Python and Rust `create_client_session` sends and returns the generated
  client-session models** (ST-12122). The call was never in a published
  version. Node's `createClientSession` is unchanged.
  - **What changed.** The request is built as the generated
    `ServerClientSessionCreate` and the answer is read as the generated
    `ServerClientSession` (`revturbine.types` / `revturbine::types`, vendored
    from Scaffold `358e44e1`, version 0.1.568). Python keeps
    `create_client_session(subject, *, environment_id=None, surface=None,
    capabilities=None)` and also takes a `ServerClientSessionCreate` in place
    of the subject. Rust takes `impl TryInto<ServerClientSessionCreate>`: a
    subject (`&str`, `String`), `serde_json::json!({ "subject": …,
    "environment_id": …, "surface": …, "capabilities": […] })`, or the
    generated type, owned or borrowed. Rust's hand-written
    `CreateClientSessionInput` is removed.
  - **The result keeps the token out of logs.** `ClientSessionResult` is now
    the generated model with one difference: Python's is a subclass of
    `ServerClientSession` whose `repr()` and `str()` leave `client_token` out;
    Rust's wraps `ServerClientSession` with a `Debug` that leaves it out, and
    gives `client_token()`, `expires_at()` and `into_inner()`. `expires_at` is
    a date-time (`datetime` with a timezone, `chrono::DateTime<Utc>`), not
    text. A field a newer control plane adds to the answer is ignored; an
    answer without a token or with an `expires_at` that is not an RFC 3339
    date-time with a zone is `ClientSessionError` with code
    `invalid_response`.
  - **Refused before sending.** A request the generated model does not accept
    is `ClientSessionError` with no status and code `invalid_body`: a subject
    that is empty or only white space, an `environment_id` outside
    `^[a-z][a-z0-9-]{1,31}$`, and in Rust's JSON form an unknown field. Node
    sends such a request and the control plane answers 400.
  - **Same bytes as Node.** The body is the generated model written in Node's
    key order (`subject`, `environment_id`, `surface`, `capabilities`), and
    `capabilities` is always sent: `["context:read"]`
    (`CLIENT_SESSION_DEFAULT_CAPABILITIES`, exported by both) when none is
    named, an empty list as given.
  - **Python typing.** The vendored models now write every optional field as
    `Field(default=…)`, so mypy reads them as optional without pydantic's
    mypy plugin. The SDK's own `plugins = ["pydantic.mypy"]` line is removed
    and `mypy --strict` passes without it.
  - **Proving tests.** `server-python/tests/test_server_key_calls.py`,
    `server-rust/tests/server_key_calls.rs` (request bytes, an answer with
    extra fields, the refusals before sending, formatting never prints the
    token) and the parity corpus
    `tests/parity/fixtures/server_key_calls_request.json` (ts ≡ py ≡ rs).

- **The Python and Rust server-key calls take and return the generated models**
  (ST-12122; Kent, 2026-12-31: "Not returning the correct generated types is
  unacceptable. Fix it."). None of these calls was in a published version.
  - **What changed.** `set_server_held_context`, `assign_seat_type` and
    `set_builtin_dimensions` return `ServerUserContextAssignment`, and
    `get_builtin_dimensions` returns `ServerUserBuiltinDimensions`, both from
    `revturbine.types` / `revturbine::types`. They returned a `dict` and a
    `serde_json::Map`. `set_server_held_context` takes the generated
    `ServerHeldContextWrite`: Rust's hand-written `ServerHeldContextInput` is
    removed, and Python validates a mapping into the model before sending.
    `set_builtin_dimensions` and `assign_seat_type` also take a generated
    `ServerBuiltinDimensionsWrite`.
  - An answer that is not the generated model (a missing field, a value
    outside the vocabulary) is the call's own error with code
    `invalid_response`. The response models (`ServerUserContextAssignment`,
    `ServerUserBuiltinDimensions`) are open: a field a control plane newer
    than the SDK adds, at the root or nested, is ignored, so such an answer
    still reads. Node returns an answer as it came. The request models stay
    closed: an unknown field is refused before anything is sent.
  - The body `set_server_held_context` sends is built as the generated
    request model `ServerHeldContextUpsert` (the write plus `user_id`).
  - Python refuses, before sending, a held-context mapping the generated model
    refuses (`invalid_request`, code `invalid_body`).
  - Still hand-written, because the generated models cannot express them:
    Rust's `BuiltinDimensionsWrite` and Python's mapping form of the
    dimension writes (a `null` clear, the caller's key order and a value the
    control plane is left to refuse); the `user_id` / `seat_type_handle` /
    `override` envelope of the seat and dimension writes to
    `POST /api/sdk/user-contexts`; and the millisecond text of `observed_at`
    (`…:00.000Z`, as JavaScript's `toISOString` writes it: the generated
    serializers write `…:00Z`). The bytes sent are unchanged.
  - **Proving tests:** `server-python/tests/test_server_held_context.py`,
    `server-python/tests/test_server_key_calls.py`,
    `server-rust/tests/server_held_context.rs`,
    `server-rust/tests/server_key_calls.rs`, and the
    `server_held_context_request` and `server_key_calls_request` parity
    fixtures (the request half of every TypeScript snapshot is unchanged).

- **Behaviour change (Python and Rust): a user in a trial with no plan gets
  plan state, so trial placements fire** (ST-12122; Scaffold core
  `trialStatusCarriesData`).
  - **What changed.** For a user context with a `trial_status` and no plan
    handle or add-ons, Python built no plan state, so no trial trigger could
    fire; Rust built an empty plan for any trial status, including the
    untouched `{ "in_trial": false }`. Both now do what Scaffold core and the
    browser SDK do: when the trial carries data (`in_trial` is true, or any of
    `trial_limit_type`, `progress_percent`, `days_remaining`, `day_number`,
    `state`, `usage_entitlement_handle`, `usage_consumed`, `usage_limit` is
    set), the user gets plan state with an empty plan handle plus the plan
    name, billing period and payment signals the context carries, and the
    trial fields on top. `{ "in_trial": false }` alone adds none.
  - Rust: new `revturbine::overlay_trial_status_on_providers` and
    `revturbine::trial_status_carries_data`.
  - **Check your integration if** it evaluates trial placements in Python for
    users with no plan (they now fire), or read an empty plan state in Rust for
    a user whose trial status was only `{ "in_trial": false }`.
  - **Landed in / Fail-closed in:** the next release.
  - **Proving tests:** the `trial_only_user_time_mode`,
    `trial_only_user_state_only` and `trial_only_user_untouched_default` parity
    fixtures, `server-python/tests/test_trial_overlay_upsert.py` and
    `server-rust/src/sdk.rs`.

- The vendored generated types (`revturbine.types`, `revturbine::types`) are
  copied from a revturbine-scaffold checkout, and
  `scripts/vendored-types.record.json` records the Scaffold commit and the
  sha256 of each file. They now carry `ServerHeldContextWrite` and the other
  models above. `pnpm check:vendored-types` no longer reads the registry.

- **New: the Python and Rust server clients make the four server-key calls the
  Node client already had** (ST-12122; Kent, 2026-12-31: "SDKs must maintain
  language parity"). On `RevTurbineServer` in `revturbine.server` (Python) and
  `revturbine::server` (Rust), named as the Node methods are, in snake_case:

  | Node | Python and Rust | Request | Error (Python and Rust) |
  |---|---|---|---|
  | `createClientSession` | `create_client_session` | `POST /api/sdk/client-sessions` | `ClientSessionError` |
  | `assignSeatType` | `assign_seat_type` | `POST /api/sdk/user-contexts` | `SeatAssignmentError` |
  | `setBuiltinDimensions` | `set_builtin_dimensions` | `POST /api/sdk/user-contexts` | `DimensionWriteError` |
  | `getBuiltinDimensions` | `get_builtin_dimensions` | `GET /api/sdk/user-contexts/{userId}/builtin-dimensions` | `BuiltinDimensionsError` |

  - Each sends the method, path and body bytes the Node client sends (the body
    is `JSON.stringify` of Node's object, in Node's key order, not canonical
    JSON) and reports the same `reason` values: `invalid_request`,
    `unauthorized`, `forbidden`, `unknown_seat_type`,
    `unknown_dimension_value`, `request_failed`. A refused mint carries the
    status and no reason, as in Node.
  - Python: `create_client_session(subject, *, environment_id=None,
    surface=None, capabilities=None)` returns `ClientSessionResult` (the
    generated `ServerClientSession`; see the first entry above);
    `assign_seat_type(user_id, seat_type_handle, *, builtin_dimensions=None,
    override=False)`, `set_builtin_dimensions(user_id, dimensions, *,
    override=False)` return the generated `ServerUserContextAssignment`, and
    `get_builtin_dimensions(user_id)` the generated
    `ServerUserBuiltinDimensions` (see the generated-types entry above).
  - Rust: `create_client_session(impl TryInto<ServerClientSessionCreate>)`
    returns `ClientSessionResult` (see the first entry above); `assign_seat_type(user_id, Option<&str>,
    &AssignSeatTypeOptions)`, `set_builtin_dimensions(user_id,
    impl Into<BuiltinDimensionsWrite>, override_)` return the generated
    `ServerUserContextAssignment`, and `get_builtin_dimensions(user_id)` the
    generated `ServerUserBuiltinDimensions`.
    `BuiltinDimensionsWrite::new().set(..).clear(..)` keeps the order you name
    the dimensions in.
  - Where Python and Rust differ from Node, on purpose: they send the key to an
    `https` endpoint only and check its shape; they take the tenant from the
    key and send no `x-tenant-id`; a success answer that is not a JSON object
    (or not a session) is a typed error with code `invalid_response`, where
    Node throws a `TypeError`; a transport failure is a typed error with code
    `transport_failed`; and `get_builtin_dimensions` refuses the user ids `.`
    and `..` (`user_id_invalid`), which Node's URL parser folds into the path.
    Node's behaviour is unchanged.
  - The transport seam of both clients now carries a method: Python's
    `ServerRequest` gains `method` (default `"POST"`); Rust's `ServerRequest`
    gains `method` and `headers()`, and `ServerTransport::post` is renamed
    `send`. Neither was in a published version. No dependency was added.
  - **Proving tests:** `server-python/tests/test_server_key_calls.py`,
    `server-rust/tests/server_key_calls.rs`, and the
    `server_key_calls_request` parity fixture, which drives the shipped client
    of each language and compares method, URL, headers, body and outcome.

- **New: the server SDKs send the plan, usage and traits you hold for users who
  are away** (ST-1818). A scheduled, out-of-app slot can only use what your
  server last sent. Node: `RevTurbineServer.setServerHeldContext(userId,
  { plan?, usage?, custom?, observedAt? })`, error
  `RevTurbineServerHeldContextError`, types `ServerHeldContextInput` and
  `ServerHeldContextErrorReason`. Python: `revturbine.server.RevTurbineServer
  .set_server_held_context(user_id, {...})`, error `ServerHeldContextError`.
  Rust: `revturbine::server::RevTurbineServer::set_server_held_context(user_id,
  &ServerHeldContextWrite)` (the generated `revturbine::types` model), error
  `ServerHeldContextError`.
  - Calls `POST /api/sdk/user-contexts` with the server key. `null` / `None`
    clears a value; a value you do not name is kept. `usage` keys must be
    current entitlements and `custom` traits must be approved custom
    personalization variables.
  - The three SDKs check the same things before sending, send the same
    canonical JSON bytes and report the same `reason` values. Additive: no
    existing export changed.
  - Python and Rust gain their first server-key client. The other Node
    server-key calls (`createClientSession`, `assignSeatType`,
    `setBuiltinDimensions`, `getBuiltinDimensions`) follow in the entry above
    (ST-12122). Both send the key to an `https` endpoint only. Rust's built-in transport is
    behind the existing `connected-delivery` feature; no dependency was added
    in any language.
  - **Proving tests:** `tests/server-node-set-server-held-context.test.ts`,
    `server-python/tests/test_server_held_context.py`,
    `server-rust/tests/server_held_context.rs`, and the
    `server_held_context_request` parity fixture.

- **Behaviour change: Email Type is `business` or `personal`; `unknown` is
  retired and your own value wins over the classifier** (ST-1810).
  - **What changed:** the built-in Email Type vocabulary was `business`,
    `personal` or `unknown`. It is now `business` or `personal`, and an address
    nobody classified as personal reads as `business`. In the browser SDK,
    `email_type` passed to `init`, `identify()`, `setUserContext()` or
    `update()` used to lose to the SDK's own classification of `email`; now
    your `business` or `personal` wins, the address is classified only when
    you pass no value, and the result is never `unknown` (a missing or
    malformed address reads as `business`). Email Type is a segmentation trait:
    it decides which `rt.email_type.*` built-in segment a user is in.
  - **Old values keep working.** An `unknown` from a stored row, an older
    control plane or browser storage is read as `business` by all four SDKs:
    the browser SDK's client-context delivery, server-node
    `getBuiltinDimensions()`, `setBuiltinDimensions()` and `assignSeatType()`
    results, and the Python and Rust `derive_builtin_dimension_traits` /
    `build_targeting_state`. No SDK sends `unknown`: server-node sends
    `business` in its place. A Playbook that still names the
    `rt.email_type.unknown` segment loads; that segment matches nobody.
  - **Check your integration if** it passes `email_type` together with an
    `email` and relied on the address deciding, or targets
    `rt.email_type.unknown`. Users who were `unknown` are now `business`.
  - Python and Rust: `BUILTIN_DIMENSION_VOCABULARIES["email_type"]` lists two
    values. Generated types (`web-sdk/generated`, `revturbine.types`,
    `types.rs`) still list `unknown` until the SDK takes the next schema
    version; code that compiles today compiles then if it does not name
    `unknown`.
  - **Landed in / Fail-closed in:** the next release.
  - **Proving tests:** `web-sdk/legacy-email-type.test.ts`,
    `web-sdk/identify-guardrails.test.ts`,
    `web-sdk/customer-side-client-context.test.ts`,
    `tests/server-node-set-builtin-dimensions.test.ts`,
    `tests/server-node-get-builtin-dimensions.test.ts`,
    `server-python/tests/test_builtin_dimension_traits.py`,
    `server-rust/src/user_context.rs`, and the `builtin_dimension_traits`
    parity fixture.
- A button with the `open_rt_placement` path can open its authored follow-on in
  the React modal lane. Headless apps can call `dispatchChainedPlacement` for
  the decision. Registered CTA resolvers take precedence. Follow-on decisions
  and checkout metadata carry the originating placement and payload IDs.
- SDK-rendered React slots charge a placement cap when the placement's visual
  root renders. A discarded decision uses no budget, and refreshing a slot
  that retains the same placement does not charge it again.
- **Behaviour change: a decision your app draws itself counts once for each
  new winner in a slot, not on every call** (ST-557).
  - **What changed:** `getPlacementDecision()` and a headless
    `PlacementController` used to count a presentation on every resolver pass,
    so a second call for the same slot met the offer's own limit and returned
    the next candidate, or `visible: false` with a cap or cooldown reason. Now
    the first decision that returns a new winner for a slot counts it once.
    While the slot keeps that winner, further calls and passive re-evaluations
    return it again, count nothing and are not held back by its own record.
    The slot keeps its winner until a decision for the slot returns a
    different offer or none, or the user changes. The same offer in another
    slot, or after a page load, is a new presentation and meets the limit.
    A decision served from the persisted decision cache after a page load is
    now counted too.
  - **Check your integration if** it relied on the second call returning
    `visible: false` to show an offer once per page (for example a one-time
    milestone toast re-requested on each route change). Show it when the
    decision's `output_id` changes, or report a dismissal when it closes.
  - `preloadPlacementDecisions()` and `bootstrapPlacementDecisions()` count
    nothing. They used to use one presentation per preloaded decision.
  - New init option `placementBehavior.enableRenderReporting` (default
    `false`). With it on, an app-drawn decision counts nothing until the app
    reports the render: `recordImpression(rule_id, output_id)`, an
    `impression` through `trackTreatmentInteraction()`, or
    `PlacementController.markRendered()`. SDK-drawn slots are unaffected.
    `getPolicy().placementBehavior` now includes the flag.
  - Two tabs on the same storage share one count. A tab reads the other tab's
    presentations before it counts its own and no longer overwrites them.
  - Server SDKs (Node, Python, Rust) apply no per-payload frequency limits in
    this version. Their behaviour is unchanged.
  - **Landed in / Fail-closed in:** the next release.
  - **Proving tests:** `web-sdk/presentation-counting-app-drawn.test.ts`,
    `web-sdk/placements/MountedSlots.presentation-counting.test.tsx`.

- React adds `<Protected>` to pause the root overlay during critical flows. Gate responses remain available, and the overlay can show again at the next safe moment after the flow ends.
- A payload with a non-empty slot list is eligible only in its listed slots,
  including on Fixed placements. An empty list uses the placement's trigger
  slot when one is set. If no payload qualifies for the requested slot, the
  decision contains no visible placement. Check that each Fixed payload lists
  every intended slot. The validator warns when a list omits the trigger slot.
  Verify listed and unlisted slots with this behavior before removing any
  app-side guard that only duplicates the SDK's slot-list check.
- A Fixed placement dismissed with Not now stays hidden through reloads for
  its payload's cooldown. Existing dismissal records apply until their
  windows expire. Fixed placements remain exempt from presentation caps.
- Checkout from a follow-on dialog keeps the original placement, payload and
  decision IDs. The follow-on uses its own payload cap and shares the overall
  presentation allowance already charged by the opening offer.

- The React SDK adds `InlineSlot`, `OverlaySlot` and `moment()`. Migrate manual
  message-slot polling and trigger calls to one app-root overlay and explicit
  safe moments. Ordinary `track()` calls continue to send analytics.
- Register a Studio custom action with `custom:<handle>`. An explicitly closed
  toast records a dismissal. An expired toast does not start a cooldown.
- A legacy `Slot` or `MessageSurfaceSlot` waits for a safe moment or its explicit
  trigger before opening a modal or toast. User-state updates can close a
  placement whose qualifier no longer holds.

## 0.19.6

- **Behaviour change: a message variable can carry a fallback and a maximum
  age, and a message whose declared variable has no usable value is not
  shown** (ST-11960).
  - **What changed:** in-app copy is now rendered by the same function as
    scheduled copy (Scaffold's `resolveTokensOrWithhold`). For a variable your
    Playbook declares: a value is written in as before; with no usable value
    the variable's authored `fallback` is written in; with no fallback the
    whole message is withheld, so the slot renders nothing (its `fallback`
    prop, if you pass one) and no impression is counted. Before, the message
    was shown with the raw `{{variable}}` in it. A variable the Playbook does
    not declare still stays as written, and a message with every value
    present reads exactly as before.
  - **`max_age_seconds`:** a declared variable with a maximum age is usable
    only while the value your app supplied is that fresh. It applies to custom
    traits and usage values (`<unit>_usage_current`, `_limit`, `_remaining`,
    `_percent` and the unprefixed `usage_*` forms). The age is the time since
    your app last passed the value to `init`, `identify()`, `setUserContext()`
    or `update()` in this page session; supply it again to make it fresh. A
    value the SDK restored from storage, or received from RevTurbine, that
    your app has not supplied in this session has no known age and counts as
    too old. Values the SDK works out itself (plan, price, trial,
    recommendation) and values passed to a component's `personalization` prop
    are never too old.
  - **Check your integration if** your Playbook declares a variable that your
    app supplies only sometimes: give it a fallback in Content Studio, or the
    message is withheld when the value is absent. Nothing changes for a
    Playbook whose variables carry neither field.
  - **Not covered:** the headless `getPlacementDecision()` content keeps a
    too-old or missing variable as written rather than withholding; apply
    your own rule there. Python and Rust do not render in-app copy and are
    unchanged.
  - **Landed in / fail-closed in:** 0.19.6.
  - **Proving test:** `web-sdk/placements/token-fallback.test.tsx`;
    `web-sdk/usage-reaches-placements.test.ts` ("ST-11960").

- **New: `recordAccountCreated` stamps the sign-up with an email type, and
  never sends the address** (ST-1810).
  - **What changed:** `AccountCreatedPayload` takes two new optional fields.
    `email_type` is your own classification, `business` or `personal`. `email`
    is the signing-up address, read only on the device to classify it by its
    domain (a consumer mailbox such as `gmail.com` is `personal`, anything
    else `business`). The `account_created` event carries the resulting
    `email_type`; the address is removed before anything is sent.
  - **Which value wins:** your `email_type` when you pass one, otherwise the
    classification of `email`. The retired value `unknown` is read as
    `business`. When you pass neither, nothing is stamped and the sign-up
    reads as `business`.
  - **Python and Rust:** `record_account_created` applies the same rule and
    returns a payload with `email_type` and without `email`. The rule is in
    `revturbine.core.email_type` (Python) and `revturbine::email_type`
    (Rust), and a shared fixture checks that all three give the same answer.
  - **What you need to do:** nothing. Existing calls are unchanged. To
    segment sign-ups by email type, pass `email` or `email_type`.

## 0.19.4

### Fixed

- Keep app-supplied email addresses in memory and remove previously saved addresses
  from the browser SDK’s local runtime state when it reloads.

## 0.19.2

### Fixed

- Restore the bundled Playbook fallback for JavaScript/TypeScript hosted
  clients. While first delivery is pending or temporarily unavailable,
  placements, mirrored entitlements, plan rules and credit costs evaluate
  against the supplied bundle. For draft requests, the app supplies the
  intended draft copy. Authenticated delivery replaces the bundle and supplies
  environment identity and Stripe price bindings.
  See [Hosted startup and outages](pages-build/src/content/docs/guides/runtime-modes.mdx#hosted-startup-and-outages).

## 0.19.1

Release RL-4.

### Added

- Node backends can pass `environmentId` to `createClientSession` or
  `clientSessions.create` to mint a child session for an environment their
  server key can access. Omission keeps the key's default environment.

- Python and Rust server applications can load a tenant and environment scoped
  Playbook through a refreshable delivery session. Rust applications opt into
  the `connected-delivery` feature. Local portable files select price links by
  environment in JavaScript, Python and Rust.
- SDK telemetry records a draft's identifier and exact content digest when the
  event is captured. A delayed batch preserves the version a user experienced.


- Connected Web and React clients can request the current Playbook with
  `playbook: 'draft'` in a named non-production environment that has draft
  delivery enabled. `getPlaybookDeliveryInfo()` reports the admitted source
  and content digest. `refreshPlaybook()` checks the current source again.
  A valid released fallback is identified by `no_active_draft`; an invalid
  draft rejects with its validation findings.

- Placement decisions expose each button's authored string settings in
  `ctas[].config`. Click resolvers receive the activated button's settings in
  `context.config`. Existing action paths and callbacks keep their behavior.

- Connected Web/React released delivery admits one authenticated environment
  for Playbooks, optional context reads and behavioral event stamps. A key valid
  for production can select a named environment in its tenant. An omitted or
  blank `environmentId` uses the key's default environment. For a local Playbook,
  its declared environment wins. An explicit mismatch warns once per value pair
  within the same initialization, including in production builds.
  Unknown or conflicting environments reject asynchronous init with
  `RevTurbineEnvironmentError`. React retains children and exposes the original
  error through `initStatus.cause` and the optional `onError` callback.
- Development builds warn once per definite paid non-Clerk unbound variation
  and environment. The optional `checkoutSelection` callback supplies the exact
  selected plan/add-on variation. For a paid unbound non-production Stripe price,
  SDK CTA dispatch invokes the application fallback with
  `RevTurbineCheckoutUnavailableError` (`price_not_bound_in_environment`) before
  any registered checkout resolver. React forwards it as the optional second
  `onCtaClick` argument. Headless callers use `sdk.dispatchCtaClick` or check
  `sdk.getCheckoutUnavailableReason` after choosing a variation. Missing or
  ambiguous selection permits choosing; bound, free, other-provider and
  production purchases retain existing behavior. Dispatch still returns a
  boolean and resolvers retain their existing return signatures.

### Changed

- **What changed:** Connected startup seeds cannot establish environment
  authority. Published 0.19.1 also inadvertently stopped using bundled seeds
  for evaluation: placements remain hidden and checks deny with
  `config_unavailable` until the first authenticated hosted Playbook loads,
  including checks with `user.entitlements`. See [0.19.2](#0192)
  for the fix.
  Unbound persisted and hydrated answers also cannot establish environment
  authority. Connected decision caches
  now stay within one provider instance and clear on a new Playbook snapshot;
  legacy persisted keys are left untouched for local-only/custom providers.
  Scoped delivery verifies raw scope, tenant and exact bytes; configured
  manifest trust cannot fall back to unsigned content. Pending events wait for
  admission, and scope refusals/disposal discard unadmitted work.
  **Landed in / Fail-closed in:** 0.19.1. **Proving tests:**
  `connected-environment.test.ts`, `playbook-load-failure.test.ts`,
  `RevTurbineProvider.connected-environment.test.tsx`, and
  `e2e/environment-http-cache.spec.ts`.

### Fixed

- The TypeScript SDK keeps environment scope out of browser user-context inputs
  and snapshots. Applications can continue to initialize with a user ID alone.

- The TypeScript SDK warns when an explicitly requested environment differs
  from a local Playbook's environment. The Playbook still keeps its environment
  and initialization succeeds. Omitted, empty and whitespace-only environment
  options stay quiet; repeated reads and refreshes warn once per distinct pair
  within each SDK context. Existing event stamps and connected requests keep
  their behavior.
- The optional `ConfigTargetDefaults.environmentIdDefaulted` flag lets artifact
  loader callers distinguish a default from an explicit production choice.
  `LegacyConfigTargetDefaults` remains a compatible alias.
- **Python: an out-of-range integer `used` or Playbook limit no longer raises
  `OverflowError` (BUG-1737).** `can` / `check_entitlement` converted
  `context.used` and a rule's `limit_value` (and the same `resolve_limit_value`
  path for credits/seats) with `float()` / `math.isfinite`, which raise on an
  int beyond the IEEE-754 range (`10**400`). Cost and balance were guarded in
  0.16.0; these two were not. A huge `used` is read as infinity (over any
  finite limit); a huge Playbook limit is not a usable finite cap, matching
  TypeScript `Number.isFinite`. **Proving test:**
  `server-python/tests/entitlements/test_entitlement_check.py`
  (`TestHugeIntegerUsedAndLimit`).

## 0.19.0

Release RL-3.

Playbook changes for all three SDKs. No public method changes, and existing
Playbooks keep working. One behaviour change: a Fixed placement that targets a
message slot now shows there (see *Changed*).

### Added

- **Slot defaults (ST-9990, ST-9991).** A Fixed placement may set
  `slot_default: true` to be its inline slot's default: it ranks after every
  other eligible candidate and shows only when nothing else qualifies. On the
  overlay slot a default does not rank last; it competes as an ordinary Fixed
  placement. Docs: the Placements guide, *Fixed Slots*
  (`pages-build/src/content/docs/guides/placements.mdx`).
- **Bundle schema 19.** A Playbook whose placements use `slot_default` is
  delivered as bundle schema 19; Playbooks without one stay at schema 18. This
  release reads schema 19 (browser SDK through `@revt-eng/core`; Python and Rust
  `BUNDLE_SCHEMA_VERSION = 19`). An SDK that reads only schema 18 refuses a
  schema 19 Playbook rather than ranking the default wrongly, so upgrade every
  SDK that loads a Playbook before you launch a slot default. See the Placements
  guide (`pages-build/src/content/docs/guides/placements.mdx`).
  **Proving test:** parity fixture
  `tests/parity/fixtures/placement_slot_default_ranks_last.json` (ts == py == rs);
  `server-rust/tests/version_refusal.rs`.
- **Credit packs in several sizes (ST-3164).** One add-on can sell a credit
  pack in several sizes: one Public variation per size, each sized by its own
  credits rule's `one_time_grant`. A checkout button for such a pack names the
  variation of the size it sells; naming the add-on fails launch with
  `VAL-PLC-16` (below). No SDK code changed for this. Docs: the Entitlements
  guide, *Credit grants and credit packs*
  (`pages-build/src/content/docs/guides/entitlements.mdx`).
- **New validation codes.** These come from Playbook validation (the CLI,
  import and launch), not from the SDK at runtime:
  - `VAL-PLC-16` (error, blocks launch): an `open_checkout` CTA's `purchase`
    names an add-on that sells several sizes (more than one Public, current
    variation for the same billing period and segment). Name the variation of
    the size the button sells.
  - `VAL-PLC-17` (warning): a slot default can never show as one, because its
    slot is the overlay or because the slot accepts none of its payload
    templates.
  - `VAL-PLC-18` (warning): more than one placement is the default for the same
    slot; only one can rank last.

### Changed

#### Message slots admit Fixed placements (ST-9991, reversing 0.11.22's D-62)

**What changed.** Behaviour change in every port; no signature changes. A
message slot (`<MessageSurfaceSlot>`, `surface_slot_category: triggered`) now
shows a Fixed placement that targets the slot, as well as RevTurbine-initiated
placements whose targeting rule fires. It still never shows Access Gate
content. Since 0.11.22 a message slot showed RevTurbine-initiated placements
only, and rendered nothing when just a Fixed placement qualified. Where a Fixed
placement and a RevTurbine-initiated placement both qualify in a message slot,
the Fixed one ranks first, as in any other slot.

**What to check.** A Playbook that targets a Fixed placement at a message slot
used to show nothing there and now shows that placement. If you relied on the
slot staying empty, remove the Fixed placement's targeting of that slot. Docs:
the Placements guide, *Message Slots*
(`pages-build/src/content/docs/guides/placements.mdx`), and the SDK upgrades
guide (`pages-build/src/content/docs/guides/placements.mdx`).

**Landed in:** this release. **Fail-closed in:** not applicable; nothing is
refused.
**Proving test:** `server-python/tests/placements/test_local_resolver.py`
(`TestMessageSlotsAdmitFixed`) and `server-rust/tests/static_resolver.rs`
(`a_message_slot_shows_fixed_content_alone`,
`fixed_outranks_rt_initiated_content_in_a_message_slot`).

#### `placement_slots` entries are references; `placement_handle` is optional (ST-9947, ST-9990)

**What changed.** A Playbook's `placement_slots` entries are references to the
slots your app defines and RevTurbine discovers; they do not configure a slot.
An entry carries the slot `id`, an optional `label` and `description`, and
optionally the `placement_handle` of a placement that uses it. A slot listed
with no `placement_handle` is valid, and every SDK reads it. A slot shows
whichever placements target it. Existing Playbooks, where every entry names a
placement, read exactly as before. Docs: the Playbook field map
(`pages-build/src/content/docs/reference/playbook-map.mdx`).

**Landed in:** this release. **Fail-closed in:** not applicable.
**Proving test:** `web-sdk/local-slot-id-lookup.test.ts` and
`server-python/tests/runtime/test_local_runtime.py`
(`test_slot_record_without_placement_handle_named_by_slot_id`). In Rust the
field is an `Option` on the generated `placement_slots` item type
(`server-rust/src/types.rs`).

### Deprecated

#### `initial_grant` is renamed `one_time_grant` (ST-3163, `VAL-ENT-04`)

**What changed.** A credits entitlement rule's once-only grant (a plan's signup
bonus, or what one purchase of a credit-pack add-on adds) is now
`one_time_grant`. The old name `initial_grant` is still read: every SDK reads
`one_time_grant` first and falls back to `initial_grant` when the new field is
absent or `null`, so a Playbook with either name grants the same credits.
Validation warns with `VAL-ENT-04` on a rule that still uses `initial_grant`.
No removal version is decided.

**Migration.** Rename the field in each entitlement rule of your Playbook:

```diff
 "entitlement_rules": [
   {
     "id": "ev_core_credits_free",
     "entitlement_id": "core_credits",
-    "initial_grant": 30,
+    "one_time_grant": 30,
     "allowance_value": 5,
     "reset_period": "month"
   }
 ]
```

If a rule carries both, `one_time_grant` wins; delete `initial_grant`. The
upgrade worked when validation (`revturbine validate`) no longer reports
`VAL-ENT-04`. Docs: the Entitlements guide, *Credit grants and credit packs*
(`pages-build/src/content/docs/guides/entitlements.mdx`).

**Landed in:** this release. **Fail-closed in:** not applicable; the old name
keeps working.
**Proving test:** `server-python/tests/entitlements/test_entitlement_check.py`
(`test_one_time_grant_wins_over_the_old_name_and_null_falls_back`) and
`server-rust/tests/entitlement_check.rs`
(`one_time_grant_wins_over_the_old_name_and_a_null_one_falls_back`).

## 0.18.0

An additive minor release for all three SDKs (ST-1425). Existing Playbooks,
legacy output fields, customer resolvers and two-button integrations keep working.

### Added

- Ordered `ctas` carries up to five buttons, each with its own label, path,
  semantic `role`, `role_overridden` and visual `emphasis`.
- Browser modal, banner, toast and inline renderers show all actions, with
  primary and secondary buttons followed by text actions. Blocking modals
  honor authored `modal_type` and retain their semantic continue exits.
- Resolver context adds `index`, `label`, `path`, `role` and `role_overridden`.
  Legacy `kind` remains, derived from emphasis. Init `uiPathResolvers` accepts
  the same context as an optional second argument; dispatch still uses path type.
- CTA interaction telemetry adds `cta_index`, `cta_label`, `cta_target`,
  `cta_role` and `cta_role_overridden`. Close-X dismissals omit these fields.
  Registered resolvers and server actions report one interaction per activation.
  Authored snooze emits one reminder interaction with the same CTA identity.
  Legacy slot callbacks retain attribution when decisions include `ctas`.

### Deprecated

`cta_path`, `ui_path`, `content.cta_label` and `content.secondary_cta_label`
remain available as compatibility projections of `ctas`. Removal is reserved
for a future major release. New renderers should read the ordered `ctas` list.

### Changed

Python and Rust dismissal cooldowns now match browser behavior: authored
`cooldown_days: 0` means none, absence means seven days, and presentation or a
bare CTA click starts no dismissal cooldown. A dismiss path or notification
`dismiss` role records an actual dismissal. Python and Rust retain their existing
decision fields and add `ctas`; their headless APIs do not introduce browser
resolver callbacks.

## 0.17.0

The three packages ship at `0.17.0` together. One change, in all three runtimes
(ST-1741, Kent's D-7): the per-call `cost` now counts **credits down** and
**usage limits up**, and the numbers an app mirrors take part in the comparison.
The browser SDK takes it through `@revt-eng/core` (pin `0.1.559` to `0.1.560`);
Python and Rust carry the same rule, ported with parity fixtures that are
byte-identical to scaffold's TypeScript snapshots. No new prop, option or public
input on `<Gate>`, the hooks or the functions. The SDK never decrements a
balance. Cost `0`, a missing cost and an invalid cost decide exactly as on
`0.16.0`.

### Breaking

1. **Credits count down and usage limits count up from the numbers the app
   mirrored, per kind (all runtimes; ST-1741).**
   - **What changed:** with a cost above 0, a `credits` entitlement is over when
     the cost exceeds the balance, from the first available of the call's
     `balance`, the call's `used` (allowance minus used), the app's mirrored
     `remaining` (or `limit - used` when it sent both and no `remaining`), then
     held usage. A `usage_limit` is over when `used + cost` exceeds the limit,
     from the call's `used`, else the app's mirrored `used` / `limit` (a missing
     half falls back to held usage or the rule's limit; a mirrored finite limit
     applies even when the rule is unlimited), else held usage. A mirrored
     `remaining` alone and a per-call `balance` are ignored on a usage limit. A
     derived pair (`limit`, `used`) is compared as `used + cost <= limit`, so
     `999.7 + 0.3` fits `1000`. The over result is the matching rule's own
     (enforcement mode, existing reasons, its `rule_handle`); with no rule or no
     plan and the app having said "allowed" it is `status: 'limited'`,
     `allowed: false`, the plain reason and no `rule_handle`. No new reason codes.
   - **Landed in / Fail-closed in:** `0.17.0` / `0.17.0`. An app that mirrors
     numbers (for example Color42's `{ status: 'allowed', limit, used }` on a
     credits rule) and passes a `cost` above 0 now gets an over result where
     `0.16.0` returned the mirrored "allowed".
   - **Migration:** none needed for a correct integration. Check that the app's
     mirrored numbers are current: they now decide.
   - **Proving tests:** parity fixtures `entitlement_credits_count_down_mirrored`,
     `entitlement_usage_limit_count_up_mirrored`, `entitlement_countdown_precedence`
     (TypeScript, Python, Rust byte-identical to scaffold v0.1.560);
     `web-sdk/entitlement-countdown.test.ts`;
     `web-sdk/placements/AccessGateSurfaceSlot.countdown.test.tsx`;
     `server-python/tests/entitlements/test_effective_entitlement.py`
     (`TestDerivedRemainingFallback`); `server-rust/tests/effective_entitlement.rs`.
2. **A mirrored "allowed" no longer overrides an over result (all runtimes;
   ST-1741, D-2).**
   - **What changed:** when the numbers compared were the app's or the call's, a
     mirrored "allowed" does not turn an over result back into "allowed". A
     mirrored denial always stays denied, and a mirrored answer with no numbers
     and no per-call `balance` / `used` (`true`, `{ status: 'allowed' }`) is
     unchanged.
   - **Landed in / Fail-closed in:** `0.17.0` / `0.17.0`.
   - **Migration:** an integration that mirrored "allowed" to force a grant past
     the numbers must stop reporting numbers it does not want enforced.
   - **Proving tests:** parity fixture `entitlement_countdown_unchanged` (the
     cases that must not change, byte for byte) and `entitlement_countdown_precedence`.
3. **A mirrored record with a boolean `allowed` and no valid `status` sets the
   answer (all runtimes; ST-1741, D-6).**
   - **What changed:** `{ allowed: true }` is `allowed` and `{ allowed: false }` is
     `denied`, with the reason `entitlement_mirrored` and no `rule_handle`.
     Before, the flag of a status-less record was ignored and the Playbook
     decided.
   - **Landed in / Fail-closed in:** `0.17.0` / `0.17.0`.
   - **Migration:** a record that carried `allowed: false` beside a granting
     Playbook now denies. Send a `status` when you mean something else.
   - **Proving tests:** parity fixture `entitlement_mirrored_allowed_without_status`;
     `web-sdk/entitlement-countdown.test.ts` (D-6).

### Public surface added in 0.17.0

**Rust:** none. The rule is carried by crate-internal types (`AppReportedNumbers`,
`CostTrace`, the merge's extras); `LocalEntitlementInput` and every exported
signature are unchanged, so existing struct literals and `..Default::default()`
keep compiling.

**Python:** no new public function or class. The helpers added for the rule are
underscore-private, and nothing is added to a package `__all__`. The keyword-only
parameters `app_numbers` and `cost_trace` on
`derive_local_entitlement_from_configured_rules`, and `used_given`, `app` and
`trace` on `derive_result_from_rule_type_fields`, are internal plumbing for the
mirrored merge (optional; `used_given` defaults to `False`, the others to
`None`); do not pass them.

**Browser:** no new export, prop or option.

## 0.16.0

The three packages ship at `0.16.0` together. The browser SDK carries most
changes below; Python and Rust carry the engine changes marked "all runtimes"
(plan targeting that fails closed, credit `balance`, and the per-call `cost`),
ported from scaffold with parity fixtures. The `@revt-eng/core` and
`@revt-eng/schema` pins moved from `0.1.542` to `0.1.559`.

**Most visible upgrade effect:** every existing check on a `usage_limit` or
`credits` entitlement now logs a developer **error** once per handle until you
pass a `cost` (see "The per-call `cost`" below). The decision itself does not
change.

### Breaking

1. **Per-call `cost` on usage-limit and credits checks, with a developer error
   when it is missing (all runtimes; ST-1696).**
   - **What changed:** `can(handle, { cost })` / `checkEntitlement` /
     `check_entitlement` take an optional per-call `cost` (what THIS call would
     consume; not a Playbook field). Above 0: allowed while
     `usage + cost <= limit` (credits evaluated from a `balance`: while
     `cost <= balance`), with the rule's enforcement mode deciding when it is
     not. `0`: always allowed (free), with a **warning** (`entitlement_cost_zero`).
     Left out: today's check (`used >= limit`, `balance <= 0`) and an **error**
     (`entitlement_cost_missing`). Negative, `NaN`, infinite or non-number:
     treated as left out, with `entitlement_cost_invalid` naming only the kind
     (`negative` | `nan` | `infinite` | `non_number`), never the value. The
     over-the-limit comparison uses a tolerance for binary floating-point error
     (`0.1 + 0.2` fits a limit of `0.3`), identical in all three runtimes. Other
     entitlement kinds, unlimited entitlements, and credits with neither a finite
     allowance nor a balance ignore `cost` silently. The result carries an
     optional `diagnostic { level, code, handle, received? }` on single-handle
     checks only (never on a bulk read of every entitlement); it never changes
     `allowed`, `status` or `reason`. Each handle and code is reported once per
     process: `console.warn` / `console.error` in the browser (core's own
     routing; the SDK adds no second line), a `RuntimeWarning` plus an ERROR on
     the `revturbine` logger in Python, one line on stderr in Rust. Nothing
     throws or panics. Browser surfaces: `can` / `checkEntitlement` context,
     `useEntitlement({ cost })`, `useCan(handle, { cost })`, `useGatedAction`
     (through its context) and `<Gate cost>`. The diagnostics are not sent on the
     anonymous meta lane or the clickstream.
   - **Landed in / Fail-closed in:** `0.16.0` / `0.16.0` (a missing cost still
     decides as before; only the diagnostic is new).
   - **Migration:** pass `cost` (`0` for a free action) on every usage-limit and
     credits check, `<Gate>` included.
   - **Proving tests:** parity fixtures `entitlement_usage_limit_cost` and
     `entitlement_credits_cost` (TypeScript, Python, Rust byte-identical to
     scaffold's snapshots); `web-sdk/entitlement-cost.test.ts`;
     `web-sdk/placements/AccessGateSurfaceSlot.cost.test.tsx`;
     `server-python/tests/entitlements/test_entitlement_check.py`
     (`TestCostRule`); `server-rust/tests/entitlement_check.rs`.
2. **A `<Gate>` given more than one entitlement check fails closed (BUG-1541).**
   - **What changed:** a Gate used to evaluate only the first entitlement check
     (`can` plus an entitlement in `check`, or two in `check`) and silently
     ignore the rest, so it could open without checking the second. A Gate
     checks exactly one entitlement (usage thresholds still combine with it); a
     second entitlement check is a developer error: the Gate renders as denied
     and logs one `console.error` naming the Gate id and the count (once per
     Gate id per page load, not once per mount). Nest Gates to
     require two entitlements.
   - **Landed in / Fail-closed in:** `0.16.0` / `0.16.0`.
   - **Migration:** nest one Gate inside another.
   - **Proving tests:** `web-sdk/placements/AccessGateSurfaceSlot.cost.test.tsx`.

3. **Plan-targeted placement payloads fail closed (all runtimes; ST-1696).**
   - **What changed:** a payload that targets plans was eligible for a user with
     no plan, or with a plan the Playbook does not define (the check only
     excluded a user whose plan was set and not targeted). It is now eligible
     only for a user whose resolved plan is one of the targets. The reason on a
     direct decision stays `plan_target_mismatch`. The billing-period tolerance
     is unchanged. This is the same in the browser SDK (through core), Python and
     Rust, and the SDK inspector's `matchesPlan` agrees. The browser's
     `placementMatchesPlanTarget` (re-exported from core) is now an exact plan
     handle compare: the alias and substring matching it used to do is gone.
   - **Landed in / Fail-closed in:** `0.16.0` / `0.16.0`. An app that never
     supplies a plan loses every plan-targeted placement; untargeted payloads
     are unaffected. The browser inspector (`explainPlacementDecision`) now
     calls core's own predicate, so it also compares plan handles exactly (a
     case-different handle matches in neither the inspector nor the resolver).
   - **Migration:** pass the user's `plan_handle` (`identify()` / `user`), and use
     the plan's exact `unique_handle`.
   - **Proving tests:** parity fixtures `placement_plan_target_requires_plan_identity`,
     `placement_plan_target_unknown_plan`, `placement_plan_target_matching_plan`
     (TypeScript, Python, Rust byte-identical);
     `web-sdk/placement-explanation-segments.test.ts`;
     `server-python/tests/rules/test_plan_eligibility.py`;
     `server-rust/src/rules/plan_eligibility.rs` tests.

4. **A bare CTA click no longer starts a dismissal cooldown, and
   `caps.cooldown_days: 0` means no cooldown (ST-1696).**
   - **What changed:** `trackTreatmentInteraction({ interactionType:
     'cta_clicked' })` used to hide the placement for the dismiss cooldown
     (7 days by default). It now starts none; only `dismiss`,
     `remind_me_later` and `suppress` do (placement decision rules, "Bare CTA
     clicks create no cooldown"). A window an older SDK persisted from a click
     is not honoured after an upgrade, in either persisted store (the
     interaction state and the impression history); a dismissal is still
     honoured, even one older than a click. The public `recordClickThru()`
     records the click and starts no cooldown. Separately, an authored
     `caps.cooldown_days: 0` (or `metadata.cooldown_ms: 0`) was read as "unset"
     and took the 7-day default; it now means no cooldown. An absent value
     still gives seven days.
   - **Landed in / Fail-closed in:** `0.16.0` / `0.16.0`.
   - **Migration:** if you relied on a click hiding the placement, dismiss it
     yourself (`dismiss` or `remind_me_later`) when the click should hide it.
   - **Proving tests:** `web-sdk/customer-side-cooldown-suppression.test.ts`
     (ST-1696 C3a, C3b), `web-sdk/conversion-eligibility.test.ts`.
5. **`user.entitlements` is typed as the documented mirrored shape (ST-1696).**
   - **What changed:** the TypeScript type of `entitlements` on the init
     `user`, `identify()`, `update()` and `setUserContext()` was the control
     plane row (`entitlement_id` and `entitlement_handle` required), while the
     runtime always read `status`, `allowed`, `limit`, `used`, `remaining` and
     `reason`, all optional. It now accepts a boolean or that record. Types
     only; no runtime change. `getUserContext()` returns the new exported
     `RevTurbineHeldUserContext`, whose `entitlements` carries the mirrored
     shape.
   - **Landed in / Fail-closed in:** `0.16.0` / `0.16.0`.
   - **Migration:** none for callers; code that read `entitlement_id` off
     `getUserContext().entitlements` must narrow first.
   - **Proving tests:** `web-sdk/mirrored-entitlements.test-d.ts`.

6. **Anonymous SDK init and error events no longer depend on `analytics` or
   `telemetry.consent`, and keyed installs send `sdk_init` (ST-1696).**
   - **What changed:** `resolution_failure` diagnostics were silenced by
     `analytics: false`, and the `sdk_init` beacon was sent only by installs
     with no `publicKey`. Now `sdk_init`, `sdk_error` and `resolution_failure`
     go to `POST /api/sdk/meta` from every install (connected or `local_only`,
     keyed or keyless; browser, not `previewMode`) unless
     `anonymousTelemetry: false`, whatever `analytics` and `telemetry.consent`
     say: they are not behavior events. With a **public** key configured in a
     connected mode the request carries `Authorization: Bearer <public key>`,
     only so the row is attributed to your tenant and appears in its SDK health
     view (a server key is never sent; no key, no header; the body still has no
     user, tenant or URL field). The events contain the SDK version, runtime
     and bundle versions, a one-way config hash, config-shape counts, closed
     reason codes, author-defined handles and fixed-vocabulary messages; the
     `provider_init_failed` message is now `provider_init_failed at <phase>:
     <ErrorName>` instead of the caught exception's text. The header makes the
     request cross-origin non-simple (a CORS preflight); a failed preflight or
     network error is silent and never retried.
   - **Landed in / Fail-closed in:** `0.16.0` / `0.16.0`.
   - **Migration:** if you relied on `analytics: false` or a denied consent to
     keep these quiet, set `anonymousTelemetry: false` (or route them to your own
     endpoint with `sdkTelemetryProviders`).
   - **Proving tests:** `web-sdk/sdk-telemetry-providers.test.ts`,
     `web-sdk/resolution-failure-diagnostics.test.ts`,
     `web-sdk/customer-side-telemetry.test.ts`.

### Rust crate: public API additions (breaking for literal constructors)

- `LocalEntitlementInput` gains a public field `context_balance: Option<f64>`
  and `EffectiveEntitlementBase` gains `context_balance: Option<f64>` (the
  caller's `{ balance }`, remaining credits). The crate-internal
  `derive_result_with_allowance` takes a new `balance: Option<f64>` parameter;
  the public `derive_result_from_rule_type_fields` keeps its signature. Callers
  that build these structs with `..Default::default()` are unaffected; code that
  constructs them with a full struct literal must add the field.
- **Per-call `cost` (all new, additive; ST-1696).** `LocalEntitlementInput`
  gains `context_cost: Option<serde_json::Value>` (the raw `cost`, where `None`
  and JSON `null` are "missing") and `diagnostics: bool` (attach the developer
  diagnostic; the single-handle paths set it), and `EffectiveEntitlementBase`
  gains `context_cost: Option<serde_json::Value>`; the same literal-constructor
  note applies, `..Default::default()` callers are unaffected.
  `EntitlementCheckResult` gains `diagnostic: Option<EntitlementDiagnostic>`,
  and the new `EntitlementDiagnostic { level, code, handle, received }` is
  public in `decisions` (it is a field type of the public result). One new
  public function in `entitlements`:
  `report_entitlement_diagnostic(&EntitlementCheckResult)` (once per handle and
  code, to stderr), kept public so a caller that evaluates with
  `diagnostics: true` itself can route the diagnostic the way the runtime does.
  The two comparison helpers are crate-internal. The crate-internal
  `derive_result_with_allowance` takes a new `CostInput` parameter. Through the runtime, pass `cost` in the context
  `Value` given to `check_entitlement`. `EntitlementCheckResult`
  struct literals outside the crate must add `diagnostic: None`.
- **Python:** `check_entitlement` / `can` accept `cost` in the context dict;
  new helpers in `revturbine.core.entitlements.entitlement_check`
  (`evaluate_cost_limit`, `report_entitlement_diagnostic`, `context_balance`;
  the two comparison helpers are underscore-private and not exported), the `diagnostics`
  keyword on `derive_local_entitlement_from_configured_rules`, and the
  `EntitlementDiagnostic` TypedDict. Python routes diagnostics through
  `warnings.warn` (a `RuntimeWarning`) and, for the two errors, also logs at
  ERROR level on the `revturbine` logger.

### Vendored scaffold types

- **Scaffold pin 0.1.542 → 0.1.559** (`@revt-eng/core` / `schema` /
  `schema-external`; vendored `types.py` / `types.rs` refreshed and the browser
  API client regenerated; `0.1.559` adds the generated `diagnostic` on an
  entitlement result). The generators renumbered generated enum class names
  (`Status`, `Status1`, `Kind1`, ...) and dropped generated types nothing
  referenced any more; code that imported a generated enum by its numbered name
  from `revturbine.types` or the crate's `types` module must re-check the name.
  The public SDK surfaces did not change from the refresh.

### Reporting posture and documentation

- **RevTurbine reporting is opt-out (documented and pinned by test; no
  behaviour change).** `analytics` defaults on and `telemetry.consent` defaults
  to `granted`; clickstream and placement-interaction reporting are functional
  (attribution, and planned caps and cooldowns) and stop only when you set
  `analytics: false`, `telemetry.consent: 'denied' | 'pending'`, or call
  `setTelemetryConsent()`. Turning them off never changes Playbook delivery or
  decisions. The events guide, initialization guide and configuration reference
  say so; the "when you opt in" sentence now refers to `domCapture` only.
  Test: `web-sdk/reporting-defaults.test.ts`.
- Docs fixes: the toast `duration` is in seconds, default 5 (BUG-1538); the
  troubleshooting quick checks no longer send consumers to maintainer scripts
  (BUG-1167); the compatibility page names `0.16.x` as current (BUG-1164); the
  docs `og:image` is an absolute URL on the served origin and base, and
  `twitter:image` is set (BUG-1157).

### Added

- **`can(handle, { balance })` reads the balance on a credits entitlement
  (all runtimes; ST-1696).** `balance` is the REMAINING credits: the check is
  exhausted when `balance <= 0` (with the rule's enforcement mode), `remaining`
  is `max(0, balance)`, `used` is `max(0, allowance - balance)`, and `balance`
  wins over `used` and stored usage for that call. It is ignored for other
  kinds and when it is not a finite number. Before, the documented argument was
  accepted and read nowhere. Proving tests: parity fixture
  `entitlement_credits_context_balance` (including `balance: -5` giving
  `used: 105`, `remaining: 0`), `server-python/tests/entitlements/test_entitlement_check.py`,
  `server-rust/tests/entitlement_check.rs`.
- **A missing user is reported anonymously (ST-1696).** The one request an SDK
  without a user makes: in a connected mode, one `sdk_error` with
  `reason: 'user_id_required'` and the message `user_id_required at <init |
  identify | setUserContext | user_promise_rejected |
  user_promise_resolved_blank>`, once per context per session. Never an id, a
  trait, a URL or a rejection's text. `local_only` sends nothing to RevTurbine
  (providers still receive it). Console error and disabled state are unchanged.
- **`sdkTelemetryProviders` and `createHttpSdkTelemetryProvider` (ST-1696).**
  `sdkTelemetryProviders?: SdkTelemetryProvider[]` (`{ name: string;
  send(events: SdkMetaEvent[]): void | Promise<void> }`) receives the same
  anonymous events RevTurbine does, after the same de-duplication, cap and
  gates, in every runtime mode: alongside RevTurbine, or instead of it with
  `anonymousTelemetry: false`. A provider that throws or rejects is ignored
  (one warning per provider per session). Providers never receive the public
  key. `createHttpSdkTelemetryProvider({ url, headers?, name? })` POSTs
  `{ events }` with `keepalive`, sending only the headers you pass. Separate
  from the clickstream event consumers.
- **`user` may be a `Promise` of the user (ST-1696).** For an app that resolves
  the signed-in user asynchronously. Type: `RevTurbineInitUserPromise`
  (`PromiseLike<{ id: string } & IdentifyContextInput>`), accepted by
  `initRevTurbine` (both the core and the session entry points) and
  `<RevTurbineProvider options>`. While it is pending the SDK is disabled and
  silent (no console output, no diagnostic, no request, no evaluation, no
  storage, no Playbook fetch), a `Gate` renders nothing (no `deniedFallback`, no
  placeholder, no gate placement, no `onDenied`), and events are dropped, not
  buffered. `sdk.isUserPending()` (new, `@public`) reports that window; once the
  promise settles badly, or for an omitted / blank user, a `Gate` behaves exactly
  as in 0.15.0. When it resolves to a user the SDK behaves exactly as
  `identify()` with that user, and the deferred first `page_view` is sent. A
  missing or blank id in the result, or a rejection, is the loud
  `user_id_required` error (the rejection reason is in the message) and the SDK
  stays disabled. An explicit `identify()` while pending wins; a result after
  `dispose()` or unmount is ignored. Keep the promise stable (memoise it): a new
  identity re-initialises the SDK like a new `user` object. A missing user is
  still an error everywhere else: omitting `user` is a compile error, and an
  omitted or `null` `user`, or a `null` or blank `user.id`, logs
  `user_id_required` as before. Proving tests: `web-sdk/user-required.test.ts`,
  `web-sdk/placements/AccessGateSurfaceSlot.unidentified.test.tsx`,
  `web-sdk/user-required.test-d.ts`.

---

## 0.15.0

Python and Rust ship at `0.15.0` only to keep the version lock; they send no
interaction data and have no behaviour change.

### Breaking

1. **Placement interactions are reported once, as `placement_interaction`
   clickstream events: the `/api/events/interactions` lane is gone (EP-1692,
   ST-1695).**
   - **What changed:** until `0.14.x` the browser SDK reported every treatment
     interaction (`impression`, `dismiss`, `remind_me_later`, `cta_clicked`,
     `cta_completed`, `suppress`) twice: a typed row POSTed to
     `/api/events/interactions`, and a `placement_interaction` event through
     `/api/track`. The POST ignored `telemetry.consent` and `analytics: false`,
     was refused by browser CORS preflight, and never checked the key's origin
     allowlist. It is removed: `trackTreatmentInteraction()` no longer makes
     that request, the interaction queue and its flush are gone, the
     `touchpointTransition` key of `RevTurbineEndpointOverrides` is removed
     (passing it is now a type error; it was ignored apart from this lane), and
     the `interaction_flush_failed` diagnostic no longer exists. Every field the
     POST carried now rides the one `placement_interaction` event, which
     RevTurbine derives the presentation row from: `user_id`, `account_id`
     (resolved when the interaction happens), `placement_id`, `treatment_id`,
     `interaction_type`, `interaction_at`, `surface_slot_id`,
     `surface_template_id`, `payload_id`, `message_block_handle`,
     `experiment_id`, `variant_key`, `rule_handle`, `trigger_source`,
     `entitlement_handle`, `playbook_version`, `decision_id`,
     `segment_handles`, `segment_ids` and `metadata`. Optional keys are absent,
     never `null` or empty. `account_id`, `playbook_version`,
     `surface_slot_id`, `placement_id`, `payload_id`, `experiment_id`,
     `variant_key` and `decision_id` also lift to the `/api/track` row's own
     columns. The envelope's legacy `segment_ids` stamp (the latest effective
     set, handles in local mode) is no longer written over a
     `placement_interaction`: it carries `segment_handles` and, only when a
     hosted context supplied minted ids, its own `segment_ids`, both as of the
     interaction. Every other event keeps the stamp.
   - **Server-action CTA clicks.** A click handled by a `serverActions`
     resolver is the one `placement_interaction` for that click (the resolver
     replaces the `onCtaClick` path, so no second event exists). It now carries
     the same full record as any interaction, with the real placement id for an
     output this SDK decided, plus `action_type`, `action_success` and
     `action_outcome`. Before, its `placement_id` held the surface slot id.
   - **Consequence you must know about:** interactions now inherit the
     clickstream gates. With `telemetry.consent` `denied` or `pending`, or
     `analytics: false`, the SDK sends **no** interaction data, where `0.14.x`
     still POSTed it. Nothing else changes with consent: Playbook delivery,
     entitlement and placement decisions, dismissal cooldowns, suppression and
     presentation caps run from local state exactly as with consent granted, and
     local runtime persistence is unchanged. Hosted integrations that kept
     `local_only` only to honour consent can now use a connected mode.
   - **Landed in / Fail-closed in:** `0.15.0` / `0.15.0` (no tolerated window).
     A `0.14.x` SDK keeps POSTing to the old route until the control plane
     removes it; upgrade the SDK before that.
   - **Migration:** delete `touchpointTransition` from `endpointOverrides`; a
     proxy for `custom_endpoints` need only forward `ingestEvents`. Read
     interaction data from the `placement_interaction` clickstream rows or the
     presentation table RevTurbine derives from them.
   - **Proving tests:** `web-sdk/interaction-single-lane.test.ts` (AC-1 consent
     `denied`/`pending` and `analytics: false` send nothing while cooldowns and
     caps hold; AC-2 one event per interaction with the full record and no
     request to the old route; AC-3 runtime consent flip),
     `web-sdk/interaction-wire-contract.test.ts` (payload contract, lifted
     columns, account at interaction time),
     `web-sdk/endpoint-default-routes.test.ts` (the lane and key are gone).

2. **A bundled Playbook with a connected `runtimeMode` no longer takes local
   placeholders for `tenantId`, `publicKey` and `endpoint` (EP-1692, ST-1695).**
   - **What changed:** `initRevTurbine` filled `tenantId: 'local'`, a placeholder
     `publicKey` and the placeholder endpoint whenever `localRuntime.playbook`
     was present, whatever `runtimeMode` said. A browser init with `publicKey`,
     `runtimeMode: RuntimeMode.Server` and a bundled seed therefore asked a
     non-existent host for the Playbook and claimed tenant `local`. The
     placeholders now apply only when the mode resolves to `local_only` (an
     explicit `local_only`, or a Playbook with no `runtimeMode`, which still
     defaults to it). With an explicit connected mode the SDK keeps the options
     you passed: a key-only init uses the hosted default endpoint and learns its
     tenant from the key. From 0.15.0 through 0.19.0 the seed answered until
     delivery landed and stayed active if delivery failed. See [0.19.1](#0191)
     for the startup regression and [0.19.2](#0192) for its restoration.
   - **Landed in / Fail-closed in:** `0.15.0` / `0.15.0`. Before it, the connected
     seed was only reliable when `tenantId`, `publicKey` and `endpoint` were all
     passed.
   - **Migration:** none for an init that passes them. If you relied on the
     placeholder endpoint in a connected mode, pass `endpoint`; if you meant
     `local_only`, say so.
   - **Proving test:** `web-sdk/interaction-single-lane.test.ts` (AC-8).

Public API: `RevTurbineEndpointOverrides` loses `touchpointTransition`; the TSDoc of
`analytics`, `telemetry.consent`, `runtimeMode`, `localRuntime` and
`trackTreatmentInteraction` now states the scope above.

---

## 0.14.0

### Added

- The web SDK stamps what triggered a placement exposure on its interaction
  rows (ST-912). Three optional fields join the body sent to
  `/api/events/interactions` for every interaction of a placement
  (`impression`, `cta_clicked`, `cta_completed`, `dismiss`, ...). Nothing
  breaks: no existing field changes, no new field is ever required, and the
  Python and Rust ports are unchanged (they send no interaction rows); they
  move to `0.14.0` only to keep the version lock.
  - `trigger_source`: `"gate"` when the slot was requested through a gate
    (it carries an `entitlement_handle`, or `surface_slot_category: "gated"`).
    Absent otherwise. `threshold` and `trial` are not stamped: the SDK has no
    such request concept.
  - `entitlement_handle`: the gated slot's entitlement handle. Absent when the
    slot is not gated.
  - `playbook_version`: the configured Playbook release id
    (`playbook_version_id`). Absent when no Playbook is configured.
  - SDKs before `0.14.0` leave all three absent, so their rows read as
    unclassified, never guessed. `placement_exposed` is unchanged.

Proving test: `web-sdk/interaction-exposure-stamp.test.ts`.

The unreleased ST-1447 changes from `main` ship in this same release:

### Fixed (ST-1447, SDK runtime)

Each changes what the SDK does at runtime. The one signature change is additive:
the `@public` interface `ConfigTargetDefaults` gains an optional
`tenantIdDefaulted?: boolean` (item 4), so no existing caller breaks.

1. **No request to `/api/sdk/user-context` unless you name one (BUG-1185).**
   `identify()` and `update({ usage })` called `fetchUserContext`, which posted
   to a singular route the control plane does not have, so every call was a 404
   (twice per identify). It now makes the request only when
   `endpointOverrides.userContext` is set. The server-key upsert is the plural
   `POST /api/sdk/user-contexts`, unchanged. Proving test:
   `web-sdk/user-context-route.test.ts`.
2. **`<Gate deniedFallback>` renders when the SDK failed to initialize
   (BUG-1194).** A terminal init failure used to leave every gate rendering
   nothing. `useEntitlement` (and so `useCan` and `<Gate>`) now reports an
   error, which denies, and the fallback shows beside the dev banner. A gate
   still renders nothing while init is pending. Proving test:
   `web-sdk/placements/AccessGateSurfaceSlot.init-failure.test.tsx`.
3. **A 401/403 reports the response body and tells a challenge from a refused
   key (BUG-1184).** `getPlaybookLoadFailure().message` appends the body's
   `{ error: { code, message } }`, and a challenge, firewall or block answer
   (including `x-vercel-mitigated`) is worded as such rather than as "refused
   the key". Proving test: `web-sdk/playbook-load-failure.test.ts`.
4. **Startup warnings fire only for author-fixable conditions.** The
   `uiPathResolvers` coverage-gap warning is skipped on a headless/server
   instance, which renders no CTA (BUG-817). A local-only init that gave no
   `tenantId` no longer warns that the Playbook's tenant differs from the
   `"local"` placeholder the SDK stamped (BUG-825). A Playbook without
   `bundle_schema_version` no longer warns, because the schema marks the field
   read-only (BUG-1191). Proving tests: `web-sdk/config-artifact.test.ts`,
   `web-sdk/customer-side-ui-path-resolvers.test.ts`.
5. **No request to `/api/sdk/trial-status` unless you name one (BUG-1470).**
   `getTrialStatus()` posted to a route the control plane does not have, so every
   hosted call was a 404. It now makes the request only when
   `endpointOverrides.trialStatus` is set (as `userContext` does); otherwise it
   reports the trial the app supplied. A test now walks every `endpointFor`
   default and fails on one the hosted API does not serve. Proving test:
   `web-sdk/endpoint-default-routes.test.ts`.
6. **`getUserContext()` and the user-context types follow the observed-identity
   contract.** The pin moved to `@revt-eng/*` `0.1.542`, whose `UserContext` has
   a required, server-only `observed_only`. The SDK reports `observed_only:
   false` for the identified app user, and treats `observed_only` as a
   server-assigned key: `RevTurbineUserContext` no longer has it, and a caller
   that passes it has it dropped and reported, like `retired_at`.

### Changed (ST-1447, nullable `EligiblePlan` fields)

A public plan authored with no price variation (a free plan) is part of the
catalog (BUG-818). `getEligiblePlans()` now returns it once, with
`variationHandle`, `segmentHandle` and `price` all `null`. **Callers that read
`plan.price.price` or `plan.variationHandle` without a null check must add
one.** `EligiblePlan.variationHandle` is now `string | null` and
`EligiblePlan.price` is `EligiblePrice | null` (`EligibleAddon` is unchanged);
the `plan_price` and `upgrade_plan_price` tokens render `''` for a plan with no
price. A plan whose variations exist but none is eligible for the user is still
left out. The Python (`get_eligible_plans`) and Rust (`get_eligible_plans`)
servers return the same shape (`variation_handle`, `segment_handle` and `price`
null). Proving tests: `web-sdk/customer-side-catalog.test.ts`,
`server-python/tests/test_catalog_eligibility.py`, the parity scenario
`catalog_variation_eligibility`.

### Changed (ST-1447, CTA types delivered as authored; BUG-1192)

A placement's `cta_path.type` is now exactly the authored CTA: `open_checkout`
and `view_plans` are no longer renamed to `open_checkout_modal` and
`navigate_to_plans` (all three SDKs). Register resolvers under the authored
names. `open_checkout_modal` and `navigate_to_plans` stay accepted as
registrations and address the same resolver, but are **deprecated**: the first
registration of either logs one warning. `validateUiPathResolvers()` also
covers the CTA paths authored on placements (`dismiss` and `snooze` excepted),
reporting each gap with `source: 'cta_path'` and its `placementId`, and its
report gains `totalCtaPaths` and `resolvedCtaPaths`. The Placements guide now
lists this one vocabulary. Proving test: `web-sdk/cta-path-vocabulary.test.ts`.

---

## 0.13.0

### Breaking

Pre-1.0, breaking changes ship in the minor. Each item names its migration.

1. **`user` with a non-empty `id` is required, in every runtime mode and at
   every entry point; there is no anonymous mode (ST-1416).** Ruling (Kent,
   2026-11-01): "the playbook can't actually do anything without a UserContext
   to evaluate against" — and anonymous users never receive a playbook.
   - **What changed.** `RevTurbineInitOptions.user` is no longer optional. It is
     the new exported type `RevTurbineInitUser` (`RevTurbineUserContext & { id:
     string }`), and omitting `user` or `user.id` is a compile error in
     `initRevTurbine` (core and session), `RevTurbineInitOptions`,
     `<RevTurbineProvider options>`, `createServerRuntimeConfig` /
     `createCustomEndpointRuntimeConfig` / `createLocalRuntimeConfig` and the
     snippet `window.RevTurbine.init`. Before, omitting it left the SDK on a
     random per-browser anonymous id (`revturbine:<namespace>:anon`) and it
     evaluated the Playbook for that id.
   - **At runtime, without a usable id** (omitted, `''`, whitespace, a
     non-string) the SDK never throws into the host app. It stays in its
     disabled/fallback state in every mode, `local_only` included: no network
     request at all (no `/api/sdk/config`, no `/api/track`, no `/api/sdk/meta`
     — the keyless `sdk_init` beacon included), no evaluation, no
     user-scoped storage read or write. Every entitlement check is denied with
     the new protected reason `user_id_required`, every placement decision is
     hidden with the reason code `user_id_required` (never a placeholder), and
     one typed diagnostic is logged and kept: new
     `getUserRequiredDiagnostic()` returns `RevTurbineUserRequiredDiagnostic`
     (`{ code: 'user_id_required', entryPoint, message }`).
   - **`identify(id)`** still names the user and, after an init that had none,
     starts what init withheld (Playbook load, storage, the init beacon). An
     empty id is refused the same way (same diagnostic, entry point
     `identify`) and keeps the held user. `setUserContext({ id: '' })` cannot
     blank the identity either. `reset()` / `resetIdentity()` now leaves the SDK
     with no user, so it is **disabled until the next `identify()`**; it no
     longer returns to an anonymous visitor.
   - **No anonymous id stands in for a user anywhere.** The per-browser
     anonymous id and every fallback to it are removed: impression history,
     decision/interaction/cap storage keys, presentation-cap history, the
     account fallback, the event `user_id` and `/api/track` rows now use the
     identified user's id or nothing. User-scoped storage is keyed
     `<prefix>:<namespace>:<user id>` and follows `identify()`. The event
     envelope's `anonymous_id` field (a core contract) now carries a random
     per-SDK-instance correlation id that is never persisted and never a user
     identity. `contextPolicy.inferUser` still infers traits for an identified
     user but cannot create an identity.
   - **The keyless `sdk_init` beacon** carries no user identity and no install
     id (it never had either: a one-way config hash and config-shape counts). It
     is now also withheld until the SDK has an identified user, so an SDK
     without one makes no request at all.
   - **Persisted local state** (`local_only`) is restored only for the user it
     was written for; a blob persisted for another or id-less user is ignored.
   - **Python and Rust are unchanged.** Both already require a non-empty
     `user_id`/`tenant_id` and reject an empty one; neither defaults an
     anonymous user. The server-node `LocalEvaluationRequest.anonymousId` stays
     an optional correlation field.
   - **Landed in / Fail-closed in:** `0.13.0` / `0.13.0` (no tolerated window).
   - **Migration:** initialise after login and pass `user: { id }` (your stable
     internal user id) to every `initRevTurbine`, `<RevTurbineProvider
     options>` and `window.RevTurbine.init`; mount the provider inside the
     authenticated tree. On logout unmount it, or `identify()` the next user.
     Do not use a blank string as a loading state: wait for the id. State the SDK
     kept under the old anonymous key (dismissal cooldowns, caps, decision
     cache) is not carried over; the identified user starts fresh the first
     time it is initialised.
   - **Proving tests:** `web-sdk/user-required.test-d.ts` (compile errors),
     `web-sdk/user-required.test.ts` (no request, no storage, one diagnostic in
     every mode), `web-sdk/blank-user-id.test.ts`,
     `web-sdk/no-anonymous-user-identity.guard.test.ts` (fails if an anonymous
     id stands in for a user), `web-sdk/reason-contract.test.ts` (the new
     protected reason).

The protected reason baseline gains `user_id_required` (entitlement and
placement); see [docs/reason-code-contract.md](docs/reason-code-contract.md).

The user requirement is Web SDK only: the Python and Rust ports ship at the same
version for lockstep, and carry the alias removals below.

### Removed

The deprecated `ExportedConfig`-era aliases are removed (ST-1418; scheduled by
BL-0156/BL-0167, window set to 0.13.0 on 2026-10-20). Pre-1.0, breaking changes
ship in the minor. The canonical `Playbook` names were added in 0.11.0 and work
unchanged, so migrating is a rename. The old spellings emitted a one-time
deprecation warning since 0.11.0; they now simply do not exist (a TypeScript
compile error, a Python `TypeError` / `ImportError` / `AttributeError`, a Rust
compile error).

- **What changed.** TypeScript (`@revturbine/sdk`):

  | Removed | Use instead |
  |---|---|
  | `localRuntime.exportedConfig` (and `exportedConfig` on `BrowserRuntime` and `LocalEvaluationServer` options) | `localRuntime.playbook` (`playbook`) |
  | `configProvider.getExportedConfig()` (and `RevTurbineCustomerSdk.getExportedConfig()`) | `getPlaybook()`, now required on `RevTurbineConfigProvider` |
  | `localRuntime.resolvers.resolveExportedConfig` | `localRuntime.resolvers.resolvePlaybook` |
  | `RevTurbinePolicySnapshot.exportedConfigVersion` | `RevTurbinePolicySnapshot.playbookVersion` |
  | type `ExportedConfigProvider` | `RevTurbineConfigProvider` (or `PlaybookProvider`) |
  | type `ExportedConfig` | `Playbook` |

  Python (`revturbine`):

  | Removed | Use instead |
  |---|---|
  | `RevTurbineCustomerSdk(exported_config=...)`, `LocalRuntime(exported_config=...)`, `create_static_placement_resolver(exported_config=...)`, `derive_local_entitlement_from_configured_rules(exported_config=...)` | `playbook=...` |
  | `LocalRuntime.get_exported_config()` | `LocalRuntime.get_playbook()` |
  | `configured_plan_name_from_exported_config` | `configured_plan_name_from_playbook` |
  | `parse_exported_config_or_throw` | `parse_playbook_or_throw` |
  | type alias `ExportedConfig` (`revturbine.core.adapters.static`, `.placements`, `.entitlements.entitlement_check`) | `Playbook` |

  Rust (`revturbine` crate):

  | Removed | Use instead |
  |---|---|
  | `configured_plan_name_from_exported_config` | `configured_plan_name_from_playbook` |

  Also removed with them: the emitted policy-snapshot field
  `exportedConfigVersion`; read `playbookVersion`.
- **Landed in** 0.11.0 (the canonical names); **Fail-closed in** 0.13.0.
- **Proving test** `tests/parity/facade-presence.test.ts` (its alias manifest is
  now empty, so any alias re-added without an entry and a removal version
  is a visible diff), plus `web-sdk/local-playbook-option.test.ts`,
  `server-python/tests/test_public_api.py`.

## 0.12.7

### Changed

- Segment evaluation and rule targeting read a segment's mode and dimension
  from its predicates (ST-1391, fixes BUG-1389). All three ports (web SDK,
  Python, Rust) pin `@revt-eng/schema` / `@revt-eng/core` 0.1.527.
  - A segment is **basic** when every predicate operator is `eq` or `in`
    (or it carries `mode: "basic"`), otherwise **advanced**. The Playbook
    segment gains an optional `mode`; `SCHEMA_VERSION` is unchanged.
  - Basic segments OR predicates on the same field and AND across fields.
    A repeated-field `eq` pair used to be unsatisfiable and now matches either
    value. Advanced segments keep the flat AND, so ranges such as
    `gte` + `lte` on one field are unchanged. Segments with one predicate per
    field evaluate exactly as before.
  - A rule's `segment_ids` are bucketed by a dimension derived from the
    segment (single-field basic segment: its field, `rt_<key>` becoming
    `rt.<key>`; otherwise its `dimension_id`), not by the stored
    `dimension_id` alone. A Playbook whose uploaded segments all share one
    placeholder `dimension_id` now evaluates as OR within a dimension and AND
    across dimensions instead of a flat OR.
  - Python gains `revturbine.core.segments.classify_segment`,
    `segment_dimension_keys` and `canonicalize_segment_predicates`; Rust gains
    the same under `revturbine::segments`.

Proving tests: `tests/parity/fixtures/segment_evaluation.json`,
`tests/parity/fixtures/entitlement_segment_derived_dimensions.json`,
`server-python/tests/test_segment_mode.py`.

## 0.12.6

### Added

- The React telemetry hierarchy is now area -> feature -> action (ST-1344,
  ruling of 2026-10-29 on ST-1259 Q-1). Purely additive: existing calls behave
  as before.
  - `TelemetryScopeValue.feature` names the product feature within the scope's
    `area`.
  - `EngagementArea` gains `feature` (the value formerly modelled as the spec's
    `id`); the outer `area` is preserved, so `area` is now optional on
    `EngagementArea` and a dev warning fires when neither `area` nor `feature`
    is set.
  - `TrackOptions.feature` overrides the scope feature for one event. Every
    emit carries the resolved value as `payload.feature`.
  - `TelemetryScope` accepts an optional low-cardinality `properties` bag,
    merged into every event's properties (outer -> inner -> per-event data;
    data wins). Reserved property names are dropped by `useTrack`.
  - Inheritance is per field: a scope or `EngagementArea` that sets `area`
    does not reset an inherited `feature`.

Web SDK only; the Python and Rust ports are unchanged and ship at the same
version for lockstep.

Regression coverage: `web-sdk/react/EngagementArea.hierarchy.test.tsx`.

## 0.12.5

### Fixed

- Legacy template ids load again with no authored `surface_templates`
  (BUG-1345). `toast_message`, `push_notification`, `plans_pricing_ctas`,
  `plans_pricing_full` and `credit_balance_counter` resolve to their component
  types, like `modal_overlay` and `banner_placement` already did. In 0.12.4 a
  payload using `toast_message` made the SDK throw `Surface template
  toast_message has no canonical ComponentType`: no placement rendered, and
  the Python `RevTurbineCustomerSdk` constructor raised.
- An unresolvable template now fails locally in all three ports. A payload whose
  template has no canonical ComponentType, or an authored template with an
  unknown `surface_type`, is skipped with a `[revturbine]` warning; the rest of
  the Playbook keeps resolving (ST-1346).
- Slots match a template by either its legacy or canonical name (ST-1347). The
  default `MessageSurfaceSlot` (`toast_message`) now shows a payload authored as
  `toast`, and a `toast` slot shows `toast_message` payloads. The same applies to
  the modal, banner, push, plans-page and credit-counter pairs; `modal_blocking`
  stays distinct from `modal_overlay`, and a custom template id matches only
  itself.

`revturbine validate` gains a matching launch-blocking rule, `VAL-PLC-11`, for a
payload template that is neither built in nor authored (schema 0.1.523+).

The placement reason `no_candidates_for_template` (a slot whose templates match
no payload, including one skipped for an unresolvable template) is now part of
the protected reason baseline. The value is unchanged; it was emitted before but
reached by no live fixture until `placement_legacy_template_aliases`.

Regression coverage: `local-resolver.test.ts` (scaffold), `test_local_resolver.py`,
`server-rust/tests/static_resolver.rs`, and the cross-language parity scenario
`placement_legacy_template_aliases`.

## 0.12.4

### Fixed

- Usage personalization and threshold triggers read seat allowances, derive missing
  rule kind/unit from the entitlement, and recalculate after Playbook loading.
- Trial lifecycle triggers retain episode identity across context delivery,
  hydration and reloads, preventing duplicate stages while allowing a new trial.
- Branding defaults follow the resolved light/dark scheme in React and headless
  integrations. Added `setColorScheme(scheme)` and the `colorScheme` init option.
- Connected initialization refreshes a supplied startup Playbook; LocalOnly
  initialization continues to use its supplied snapshot without fetching.
- All three SDK ports reject incompatible versioned constructor inputs and
  unsupported mandatory extensions before evaluation. Reader versions track
  schema 18 (readable floor 11), including historical versions 15 and 16.
- Hydrated decisions cannot bypass rejection of an unreadable hosted Playbook
  when no readable snapshot is available.
- Legacy hydration no longer persists unbound placement decisions. Placements
  recompute from the current context and Playbook; other hydrated state remains
  supported (`hydration-placement-context.test.ts`).
- Python and Rust trial derivation retain `instance_id` and `started_at`,
  matching TypeScript. Cross-port regression coverage now also protects the
  `unknown_entitlement_kind` and `unknown_trigger_type` denial reasons; no
  existing reason is renamed.

Evaluation remains local over `UserContext` and `Playbook`. Python integration
guidance now shares only the snapshot and keeps user-bound evaluators separate.

Regression coverage: `usage-reaches-placements.test.ts`,
`trial-reset-lifecycle.test.ts`, `RevTurbineProvider.color-scheme.test.tsx`,
`hosted-server-key.test.ts`, `playbook-load-failure.test.ts`,
`reader-version-drift.test.ts`, and the cross-language version-refusal matrix.

## 0.12.3

### Changed (behaviour)

1. **`rate_limit` and `price_per_unit` are not access entitlements (DEC-880,
   BL-0514).** `can()` / `checkEntitlement()` on one of these kinds used to
   answer `allowed` whenever a rule matched (the retired "non-gating
   carve-out"). It now answers `status: "denied"`, `allowed: false`, reason
   `not_access_entitlement_kind`, in all three ports, and warns. They describe
   a price or a ceiling for upgrade copy and plan comparison; read their
   values from the Playbook, and enforce a rate limit with your own limiter.
   **Migration:** a gate that called `can()` on a `rate_limit` or
   `price_per_unit` handle and relied on `allowed: true` must stop doing so.
2. **An unrecognised entitlement kind fails closed (BL-0514).** In Python and
   Rust a matched rule of a kind the SDK does not know fell through to the
   static provider's default allow. It now denies with
   `unknown_entitlement_kind`, as the TypeScript core does. Seats (`seat`),
   the `seats` / `tiered` spellings and every other shaped kind decide as
   before.
3. **An unknown placement trigger type never shows (BL-0514).** In Python and
   Rust a placement whose trigger type the SDK does not recognise is skipped
   on the slot path, and a direct lookup reports `unknown_trigger_type`.

The TypeScript SDKs (`@revturbine/sdk`, its `/headless` server entry) get
items 1 and 2 through the `@revt-eng/core` 0.1.517 pin.

| | |
|---|---|
| **Landed in** | 0.12.3 |
| **Fail-closed in** | 0.12.3 |
| **Proving tests** | parity fixture `tests/parity/fixtures/entitlement_nongating_types.json` (TS, Python and Rust snapshots), `server-python/tests/entitlements/test_entitlement_check.py`, `server-python/tests/placements/test_unknown_trigger.py`, `server-rust/tests/entitlement_check.rs`, `server-rust/tests/static_resolver.rs`, `server-rust/tests/local_runtime.rs` |

## 0.12.2

### Changed (behaviour)

1. **A user switch without a reset is a full reset (BL-0421).** `identify(B)`,
   `setUserContext({ id: B })` and `hydrate()` for a different identified user
   used to drop only A's trial and usage. A's plan handle and plan,
   entitlements, payment flags, tiers, instances, add-ons, built-in
   dimensions, experiments, custom and personalization fields, email and
   account were merged into B, so B could be granted A's plan until the next
   server delivery. Now nothing of A survives; B's own values apply.
   Anonymous → identified and re-identifying the same user still merge. A
   `setUserContext({ id: B })` switch re-mints the client-session token, as
   `identify()` does.
2. **Headless theme fetching is opt-in, as in `<RevTurbineProvider>` (BL-0477).**
   `initRevTurbine()` from `/headless` used to call `GET /api/sdk/theme`
   unconditionally whenever the Playbook carried no theme. In local mode it
   sent a placeholder bearer to a placeholder host. It also ignored the
   explicit `branding` option. Now it resolves the same branding ladder as the
   provider (explicit `branding` → branding API → legacy Playbook `theme` →
   embedded default). It fetches the theme only with `fetchThemeOverride: true`
   and a `publicKey`. **Migration:** pass `fetchThemeOverride: true` to keep
   fetching the control-plane theme in a headless session.
3. **The theme API authenticates with the public key alone (BL-0477).**
   `loadTheme()` takes `publicKey`. `apiKey` and `tenantId` are deprecated and
   **ignored**: `apiKey` is the secret server key everywhere else, so a
   `loadTheme({ apiKey })` call sends nothing, warns once and returns the
   persisted or `base` theme. **Migration:** pass the public key as
   `publicKey`. `x-tenant-id` is never sent. The persisted theme is scoped per
   key, not per tenant, so a cached theme is fetched again once after
   upgrading. Without a public key nothing is fetched.
4. **`getBranding()` with nothing supplied reports the embedded default
   theme** instead of an empty `theme`, so it agrees with what the provider and
   headless sessions render (BL-0477).
5. **Hosted server mode: `apiKey` authenticates a backend instance.** On a
   backend, a hosted `RuntimeMode.Server` / headless instance now loads the
   launched Playbook (`/api/sdk/bootstrap`, `/api/sdk/config`, refreshed on
   its TTL) and reports events (`/api/track`) with the server key passed as
   `apiKey`. Before, it read only `publicKey`: an `apiKey`-only Node server
   loaded no Playbook (every check answered `config_unavailable`) and posted
   events with an empty bearer. When both keys are passed on a backend, the
   server key is used. Every browser context — a page, a Web Worker, a shared
   worker or a service worker — uses only `publicKey` and never sends
   `apiKey`, whatever was passed. Server runtimes with a worker-style global
   (Cloudflare Workers, Vercel Edge, Deno, Bun) count as backends. Needs the
   control plane's server-key lanes (revturbine-web#1207).
6. **One client-session mint per user.** A headless
   `initRevTurbine({ user, clientSession })` minted the client-session token
   twice (once at construction, again from the initial `identify`). It now
   mints once per user: overlapping triggers share one request, and only a
   real user switch or a reset mints again.

### Fixed

1. **CommonJS servers on TypeScript 5.0–5.7 compile against the SDK.** A
   CommonJS TypeScript project (`module: node16` or `nodenext`) on TypeScript
   older than 5.8 failed with TS1479 on every entry point (`@revturbine/sdk`,
   `/headless`, `/growthbook`, `/optimizely`): the package is an ES module,
   and those TypeScript versions do not let a CommonJS file import one. Each
   entry's `require` condition now resolves CommonJS-typed declarations
   (`dist/<entry>.d.cts`); the `import` condition keeps `dist/<entry>.d.ts`.
   The runtime is unchanged: Node ≥ 22.13 `require()`s the ES module build.
   With `skipLibCheck: false` the floor is TypeScript 5.4, which the `zod`
   declarations require; TypeScript 5.0–5.3 needs `skipLibCheck: true`.

### Added

1. **`getPlaybookLoadFailure()` and `RevTurbinePlaybookLoadFailure` (BL-0012).**
   A failed hosted Playbook load used to look exactly like "not loaded yet":
   checks answered `config_unavailable`, and nothing named the endpoint or the
   credential. Now the failing step, URL, HTTP status and, for a 401/403 or a
   missing `publicKey`, the credential to check, are readable. The SDK also
   warns once per distinct failure while no Playbook is loaded. An
   `apiKey`-only browser init warns at init that `apiKey` is never sent. A
   throwing `resolvePlaybook()` resolver is reported too.
2. **A malformed Playbook fails init with one descriptive error (BL-0426).** A
   segment without a `handle` crashed init with
   `Cannot read properties of undefined (reading 'startsWith')`. A segment,
   plan or entitlement row without its identity key now throws
   `Invalid <source>: segments[<i>] ("<id or name>") has no "handle"`.
3. **A rule naming no entitlement warns (BL-0426).** In development builds, a
   rule whose `entitlement_id` matches no entitlement `unique_handle` warns
   once, naming the rule and the handle. The check's reason is unchanged
   (`no_matching_entitlement_rule`).
4. **Headless `autoGate` finds the Access Gate placement in local mode
   (BL-0426).** `EntitlementGate` / `session.entitlement({ autoGate: true })`
   asked `getPlacement({ entitlementHandle })`, which names no slot, so a
   denied gate resolved no placement. When that finds nothing, the gate now
   decides through the same gated surface slot `<Gate>` uses.
5. **`session.getPlacementBySlotId(slotId, { surfaceTemplateIds })` (BL-0426).**
   This restricts the one-shot slot to those templates. Omitted, the
   Playbook's declaration for the slot applies.
6. `getUserContext()` also returns `plan_handle` and `builtin_dimensions`
   (read-only copies), as the `RevTurbineUserContext` TSDoc promised (BL-0421).

| | |
|---|---|
| **Landed in** | 0.12.2 |
| **Proving tests** | `web-sdk/user-switch-full-reset.test.ts`, `web-sdk/playbook-load-failure.test.ts`, `web-sdk/playbook-init-validation.test.ts`, `web-sdk/headless-gate-local.test.ts`, `web-sdk/theme/theme-resolution-public-key.test.ts`, `web-sdk/hosted-server-key.test.ts`, `web-sdk/env.test.ts`, `web-sdk/customer-side-client-session-autowire.test.ts`; for the CommonJS fix, `web-sdk/scripts/check-packed-consumer.mjs` (CommonJS legs on TypeScript 5.5, 5.4 and 5.0) |

## 0.12.1

### Fixed: the published types compile for customers (BUG-711)

`@revturbine/sdk` now type-checks from a plain public install with
`strict: true` and `skipLibCheck: false`, from both the React root and the
`/headless` (server) entry.

1. **No private module references in the shipped declarations.**
   `dist/index.d.ts` and `dist/headless.d.ts` imported `@revt-eng/core/bundle`
   and `@revt-eng/core/trials`, which customers cannot install (TS2307). They
   are now inlined like every other internal type.
2. **Every server method type is importable by name.** `/headless` (and so
   the root) now exports `CreateClientSessionInput`, `ClientSessionResult`,
   `AssignSeatTypeOptions`, `SetBuiltinDimensionsOptions`,
   `ServerBuiltinDimensionsWrite`, `ServerUserBuiltinDimensions`,
   `ServerUserContextAssignment`, the `ServerEvaluationPayload*` item types and
   the error reasons, plus the error classes `RevTurbineServer` methods throw
   (`RevTurbineClientSessionError`, `RevTurbineSeatAssignmentError`,
   `RevTurbineDimensionWriteError`, `RevTurbineBuiltinDimensionsError`).
   Before, they failed with TS2459 or TS2305.
3. **Two more declaration errors are gone.** An inlined OpenAPI helper type
   (`IExtensionName`) lost its declaration (TS2304, TS1268). A project that
   imported both the root and `/headless` met two conflicting
   `Window.RevTurbine` declarations (TS2717). `window.RevTurbine.init()` still
   works for plain-script pages, but it is no longer declared on `Window`.
   Module code imports `initRevTurbine`.
4. **Resolution works from CommonJS and older TypeScript settings.** Every
   entry lists `types` first and gains a `default` condition. The package
   adds top-level `main` / `types` and `typesVersions`. A CommonJS server
   (`moduleResolution: node16/nodenext`) and a `moduleResolution: node`
   project now resolve `@revturbine/sdk/headless`, and Node `require()` loads
   it (Node ≥ 22.13).
5. The `./source*` subpath exports are removed. They pointed at TypeScript
   sources that were never in the package. The package no longer ships the
   intermediate `dist/types/` declaration tree, which referenced the private
   modules throughout. It ships only the bundled `dist/*.js`, `*.js.map` and
   `*.d.ts`.

| | |
|---|---|
| **Landed in** | 0.12.1 |
| **Proving test** | `web-sdk/scripts/check-packed-consumer.mjs` (packs the public manifest, scans declarations, then compiles a public-npm consumer under Bundler, NodeNext ESM and CJS, and node10). It runs in the public-build check on every PR and before tagging. Also `web-sdk/headless-server-exports.test.ts`. |

## 0.12.0

### Breaking

Pre-1.0, breaking changes ship in the minor. Each item names its migration.

1. **Rust struct literals (BUG-554).** No function signature changed, but new
   `pub` fields on `UserContext`, `StaticProviderOptions`,
   `LocalEntitlementInput`, `EffectiveEntitlementBase` and
   `RuleEvaluationContext` (`addons`, `billing_period`,
   `matched_plan_variation_ids`) and on `EntitlementCheckResult`
   (`contributing_rule_handles`) mean a struct literal that lists every field
   no longer compiles. **Migration:** add `..Default::default()` to such
   literals.
2. **`localRuntime.initialData.placementsByLookupKey` is removed (BL-0537;
   D-39/BL-0379).** It has been ignored, with a warning, since 0.11.21:
   `getPlacement` is a pure function of the user context and the Playbook.
   The field is gone from `RevTurbineLocalRuntimeData`, and the warning is
   gone with it. The server ports' copies of the selection helper it fed are
   removed too: Python `resolve_local_placement_from_candidates` and
   `CandidateResolutionOptions`, and Rust
   `placements::resolve_local_placement_from_candidates` and
   `CandidateResolutionOptions`. No runtime path called them; the decision
   ranks category first in every resolver (D-59). **Migration:** delete the
   key, author the placement in `localRuntime.playbook`, or implement the
   `getPlacement` resolver for a custom source. A plain-JS caller that still
   sends the key is unaffected at runtime; TypeScript now rejects it.
3. **`setUserContext()` is `Exact<>`, and `identify()` accepts only the keys it
   merges.**
   - `setUserContext()` now rejects, at compile time, a key
     `RevTurbineUserContext` does not declare, even when the object arrives
     through a variable, as `identify()` and `update()` already did.
   - `IdentifyContextInput` no longer declares the ten session fields
     `identify()` dropped with a warning: `email_type`, `trial`,
     `payment_failed`, `payment_at_risk`, `tiers`, `instances`, `experiments`,
     `derived_config_version`, `context_hash` and `derived_computed_at`.
   - Runtime behaviour is unchanged: unknown keys are still dropped and
     reported.

   **Migration:** move free-form values under `custom`. Set session fields
   through `update()` or `setUserContext()` instead of `identify()`, or let
   client-context enrichment deliver them.

### Purchased add-ons add to seat, usage and credit allowances (BUG-554)

**What changed.** Behaviour change in every port, plus new inputs. The Rust
struct-literal break is item 1 under Breaking.

- Seats, usage limits and recurring credit allowances resolve to the largest
  ordinary entitlement grant **plus** purchased add-on contributions (Kent
  rulings 2476/2480): 10 seats plus a purchased 5-seat pack is 15, and 1,000
  calls plus 2 x 500 is 2,000. Each holding uses its most permissive matching
  rule, multiplied by its quantity. Features and capability tiers still use
  the most permissive grant.
- New `addons` purchased-holding input (`{ addon_handle, addon_variation_handle?,
  quantity }`) on the browser `identify` / `update` / client-context refresh
  and on the Python and Rust user context. A quantity-only refresh re-evaluates;
  an explicit empty list clears holdings.
- Additive grants must share a reset period and scope. A mismatch is an error
  at evaluation (`Incompatible purchased allowances: … require matching periods
  and scopes`), never a silent sum or a baseline-only answer. One-time credit
  grants (no `reset_period`) stay on the customer-owned balance path.
- Unknown add-ons, unknown variations and a variation that belongs to another
  add-on contribute nothing; they no longer fail the evaluation.
- Seat results report `limit` / `used` / `remaining`, and results carry
  `contributing_rule_handles` when purchases contributed.
- Rust (additive): new `try_check_entitlement`, `try_engine_check_entitlement`,
  `try_derive_effective_entitlement` and
  `try_derive_local_entitlement_from_configured_rules` return the rejection
  message as `Err`. The existing infallible functions keep their signatures and
  deny with `invalid_purchased_allowance`.
- Payload `bundle_schema_version` 17 accepted (readable floor 11).
- **Scaffold pin 0.1.503 → 0.1.507** (revturbine-scaffold #584 and #585;
  vendored `types.py` / `types.rs` refreshed). 0.1.507 escapes a zero-width
  regex that 0.1.506 shipped with literal characters (BUG-809), which kept the
  bundled SDK from starting on a page that does not decode scripts as UTF-8.

**Landed in** 0.12.0. **Fail-closed in** 0.12.0.

### Deprecated `ExportedConfig` aliases stay one more minor

Removal of the deprecated ExportedConfig aliases moved from 0.12.0 to 0.13.0
(Kent, 2026-10-20). They keep working and warning in 0.12.0:
`localRuntime.exportedConfig`, `getExportedConfig`,
`resolvers.resolveExportedConfig`, `exportedConfigVersion`,
`ExportedConfigProvider` and `ExportedConfig` (TS); `exported_config`,
`get_exported_config`, `configured_plan_name_from_exported_config`,
`parse_exported_config_or_throw` and `ExportedConfig` (Python);
`configured_plan_name_from_exported_config` (Rust). Deprecation warnings now
name 0.13.0.

**Proving tests.**
- **Purchased allowances:**
  - parity scenarios `entitlement_purchased_allowances`, `entitlement_purchased_unknown_addons`, `entitlement_purchased_period_mismatch` and `entitlement_purchased_one_time_credit`;
  - web-sdk `customer-side-purchased-allowances.test.ts`;
  - py `test_purchased_allowances.py`;
  - rs `tests/entitlement_check.rs` (purchased cases) and `unknown_or_mismatched_purchased_variation_contributes_nothing`.
- **Breaking items 2 and 3:** the `@ts-expect-error` assertions in `web-sdk/update-keys-exhaustiveness.test-d.ts`, which `pnpm check:types:exact` compiles, and `web-sdk/pure-getplacement.test.ts`.

Removal of the deprecated ExportedConfig aliases moved from 0.12.0 to 0.13.0 (Kent, 2026-10-20). Removing `placementsByLookupKey` and narrowing `setUserContext` / `identify` ship in 0.12.0 (Kent, 2026-10-20).

## 0.11.22

### Message slots never show Fixed or Access Gate content (D-62)

**What changed.** Behaviour change in every port; no signature changes.

- A message slot (`<MessageSurfaceSlot>`, `surface_slot_category: triggered`)
  shows only RT-initiated placements: usage/credit/seat and trial alerts,
  conversion/expansion and retention nudges. 0.11.21 treated this as a
  preference — Fixed content still rendered when no RT-initiated placement
  qualified. Now the slot shows nothing in that case. Access Gate content was
  already excluded (D-60).
- The filter judges by category tier, so every category spelling agrees.
- **Scaffold pin 0.1.409 → 0.1.411** (revturbine-scaffold #473; vendored `types.py` / `types.rs` refreshed).

**Landed in** 0.11.22. **Fail-closed in** 0.11.22.

**Proving tests.** D-62 blocks in scaffold `local-resolver.test.ts`, py
`TestMessageSlotsShowOnlyRtInitiated`, rs `d62_*` in `tests/static_resolver.rs`.

## 0.11.21

### `getPlacement` is a pure function of (user context, Playbook) (D-39, BL-0379)

**What changed.** Behaviour change in the browser SDK; no signature changes.

- **One decision path.** `getPlacement(config)` resolves the Playbook's
  authored slot through the same decision path as `getPlacementDecision` and
  the server SDKs' `get_placement` / `LocalRuntime.getPlacement`. 0.11.20 first
  consulted a lane of previously decided or seeded outputs and ranked them with
  a separate selection layer (category bucket, urgency, score), so it could
  return a different placement than the decision path for the same user.
- **Always current.** Each call reflects the current user context; the only
  caching is the decision path's own memo keyed by the request and context.
- **`getPlacementContent`** in local-only mode now decides through the same
  path instead of reading seeded outputs.
- **Deprecated, ignored:** `localRuntime.initialData.placementsByLookupKey`
  (warns once when supplied). Author placements in `localRuntime.playbook`, or
  implement the `getPlacement` resolver for a custom source. The field, and
  the ports' copies of the `resolveLocalPlacementFromCandidates` selection
  helper, were removed in 0.12.0 (BL-0537). Scaffold core's TS original is
  removed separately in a scaffold release.
- **Live design partner:** an integration that seeded placement outputs, or
  relied on the old cached ranking, now sees the Playbook's decision.

**Landed in** 0.11.21. **Fail-closed in** 0.11.21.

**Proving tests.** `web-sdk/pure-getplacement.test.ts` (browser `getPlacement`
equals the server runtime for the same inputs; reflects a changed user
context; ignores seeded outputs); `web-sdk/customer-side-fixed-only.test.ts`.

## 0.11.20

### One entitlement answer for browser and server, with Entitlement Mirroring; Access Gates only fire while denied (D-60, D-61)

**What changed.** Behaviour change in every port. Browser and server now run
the same evaluation on the same inputs: the browser is trusted for
interaction, and the server verifies.

- **One effective entitlement (ts/py/rs/web).** Every entitlement check runs
  the shared core evaluator over the Playbook and the user context (plan,
  segments, usage, reverse-trial grants), then merges app-supplied data. Server
  runtimes previously used a separate rule path that ignored reverse-trial
  grants and allowed everything when the Playbook had no entitlement rules.
  **Server-side results change for the live design partner:** a configured
  entitlement with no rule for the user's plan is now denied on the server
  too, and reverse-trial grants are honoured there.
- **Entitlement Mirroring.** `UserContext.entitlements` accepts a boolean or a
  grant (`status`, `limit`, `used`), and an app entitlement provider's
  entries count as app data. By default the app's data wins;
  `entitlementMerge` (`entitlement_merge` in Python and Rust) sets provider-level
  `precedence` and per-field overrides. Browser-supplied data shapes the UI;
  the server re-check stays authoritative.
- **Unknown entitlement handles fail closed.** A handle neither the Playbook
  nor the app knows is denied with `entitlement_not_in_playbook`, warned once,
  and reported (browser telemetry; `onUnknownEntitlement` on the server).
  0.11.19 returned `entitlement_not_found_default_allow`.
- **Access Gates (D-60).** A gate placement appears only in an Access Gate
  slot and fires only while its entitlement is denied or limited (a
  tier-scoped gate below its tier counts as limited). Placement gates read the
  same effective entitlements `checkEntitlement` returns.
- **Reason codes.** New entitlement reason `entitlement_mirrored`; new
  placement reasons `entitlement_not_denied` and `gate_outside_access_gate`.
- **Scaffold pin 0.1.402 → 0.1.409** (revturbine-scaffold #462, #465
  and #468; vendored `types.py` / `types.rs` refreshed).

**Landed in** 0.11.20. **Fail-closed in** 0.11.20.

**Proving tests.** `web-sdk/entitlement-mirroring.test.ts`; the D-60/D-61
blocks in each port's resolver and runtime tests; parity fixtures
`placement_slot_selection_is_category_first` and
`placement_category_interactions`.

## 0.11.19

### Placement decisions rank category first; caps run before the pick; overall presentation cap rules enforced (D-59, BL-0536)

**What changed.** Behaviour change in every port; no public signature changes.

- **Ranking (ts/py/rs).** When several placements qualify for one slot, the
  decision now ranks by category first — Access Gates, then Fixed, then
  usage/credit/seat + trial alerts, then conversion/retention nudges — and
  then within the category: two-stage urgency for alerts (trial transition,
  then limit reached, then approaching; then proximity), drag order
  otherwise. 0.11.18 took the first eligible placement in list order (D-34),
  so an "approaching" warning listed above a "limit reached" alert used to
  win; now the limit-reached alert wins. Equal drag order across the two
  categories of a shared tier resolves Usage before Trials and Conversion
  before Retention. Among fired usage thresholds on one entitlement, the
  highest wins.
- **Caps before the pick (web).** A placement over its per-payload cap or an
  overall presentation cap is skipped and the next-ranked placement is shown.
  0.11.18 picked first, then hid the slot. A cached decision whose winner is
  now capped re-resolves instead of blanking the slot.
- **Payload caps are enforced (web).** Playbook-authored `max_per_period` /
  `cooldown_days` never reached the cap check; they now do. A placement with
  authored caps may now stop showing where 0.11.18 kept showing it.
- **Overall presentation cap rules (web).** The Placement Settings cap rules
  and session cooldown (`placement_settings[].global_frequency_cap`) are
  enforced for conversion/retention placements, persisted per user;
  `session` periods count from the tab session's start.
- **Access Gate slots (all ports + web).** A slot that asks for an
  entitlement is answered only by that entitlement's placements; with none
  authored, the decision is `no_gate_for_entitlement` and
  `<AccessGateSurfaceSlot>` renders the new `<AccessDeniedPlaceholder>`
  unless the app passes `deniedFallback`. 0.11.18 showed any other gate on
  the same template.
- **Reason codes.** New placement reasons `no_gate_for_entitlement`,
  `suppressed_by_presentation_cap` and `suppressed_by_system_cooldown`
  (added to the reason-code baseline).
- **Scaffold pin 0.1.383 → 0.1.402** (`@revt-eng/core` with revturbine-scaffold #460; vendored `types.py` / `types.rs` refreshed).

**Landed in** 0.11.19. **Fail-closed in** 0.11.19.

**Proving tests.** Parity fixtures `placement_slot_selection_is_category_first`,
`placement_limit_reached_beats_approaching` and
`placement_shared_tier_tie_resolves_by_category` (they replace
`placement_slot_selection_is_entry_order` and
`placement_first_eligible_beats_urgency`); `web-sdk/presentation-cap-rules.test.ts`;
`web-sdk/placements/AccessGateSurfaceSlot.placeholder.test.tsx`.

## 0.11.18

### Scaffold pin 0.1.383: interaction decision context moves onto core's input type; `growth_signal_observed` retired (plan 282 TASK-9 follow-up, BL-0463)

**What changed.** Three related changes; none of them changes
`trackTreatmentInteraction`'s accepted shape.

- **`@revt-eng/core` / `@revt-eng/schema` / `@revt-eng/schema-external`**
  pinned 0.1.381 → 0.1.383 (scaffold #438, #439, #440). Re-vendored
  `server-python/src/revturbine/types.py` and `server-rust/src/types.rs`;
  regenerated `web-sdk/generated/openapi.d.ts` (byte-identical — no
  external-tagged operation changed) and `web-sdk/generated/public-api.json`.
- **`RevTurbineTreatmentInteractionRequest`** is now a plain alias of core's
  `RevTurbineTreatmentInteractionInput`. 0.11.17 defined this SDK's own
  `RevTurbineTreatmentInteractionDecisionContext` (`decisionId`,
  `segmentHandles`, `segmentIds`) and intersected it onto the input type
  because core did not carry those fields yet. Scaffold 0.1.383 moved that
  same shape — TSDoc included — onto `RevTurbineTreatmentInteractionInput`
  itself (#439), so the local interface and the intersection are gone. The
  shape `trackTreatmentInteraction` accepts is byte-identical to 0.11.17; this
  is a refactor of where the type is declared, not a signature change.
- **`growth_signal_observed`** is retired from the platform event taxonomy
  (v6 → v7, scaffold #440): it and `GrowthSignalObservedPayload` no longer
  exist. `EmittablePlatformEventName` no longer accepts the literal, so code
  naming it in `emitPlatformEvent('growth_signal_observed', …)` now fails to
  compile. No SDK code emitted this event internally.

**Landed in** 0.11.18. **Fail-closed in** 0.11.18 — the taxonomy removal is a
type-level break with no silent-tolerate window: a caller passing the retired
literal gets a compile error immediately, not a runtime no-op.

**Proving tests.** `web-sdk/interaction-decision-context.test.ts` (unchanged,
still green against the aliased type), `web-sdk/interaction-wire-contract.test.ts`,
`web-sdk/platform-emit-exclusion.test-d.ts` (`check:types:exact`),
`check:public-api`.

## 0.11.17

### Checkout metadata helper, `checkout_started`, and decision context on interactions (plan 282 TASK-9, BL-0432)

**What changed.** Three additive changes to the browser SDK (`@revturbine/sdk`);
no existing signature narrows.

- **`checkoutMetadata(outputId)`** (new, `@public`) returns the Stripe Checkout
  `revturbine_*` metadata bag for an output this SDK decided — user, account,
  placement, decision, output, rule and target plan — plus
  `client_reference_id` (the user id). Pass `metadata` as both the session's
  `metadata` and `subscription_data.metadata`; the mirror is what reaches each
  invoice's `parent.subscription_details.metadata`. A key the SDK does not hold
  is absent, never empty; `null` for an output this SDK did not decide. New
  types `RevTurbineCheckoutMetadata` and `RevTurbineCheckoutMetadataBag`.
- **`checkout_started`** (taxonomy v6, `@revt-eng/schema` 0.1.381) is emitted on
  a `cta_clicked` whose CTA opens a plan picker or pricing page
  (`CHECKOUT_STARTED_CTA_ACTION_TYPES`: `navigate_to_plans`, `view_plans`) with
  `{ placement_id, payload_id, decision_id, plan_handle, rule_handle }`. Never
  for `open_checkout_modal` — that CTA opens checkout directly ("on click"), so
  its started count is its clicked count.
- **`trackTreatmentInteraction`** accepts optional `decisionId`,
  `segmentHandles` and `segmentIds` (`RevTurbineTreatmentInteractionDecisionContext`;
  the parameter type is now `RevTurbineTreatmentInteractionRequest`, a
  superset of the previous `RevTurbineTreatmentInteractionInput`) and sends
  them as `decision_id` / `segment_handles` / `segment_ids`. Segments are
  handles: `segment_handles` is the effective set scaffold's `evaluateSegments`
  built plus any hosted-resolved slugs — the analytics join key — and
  `segment_ids` carries only the minted ids a hosted context supplied
  (telemetry; omitted entirely in local mode). When not given, they are filled
  from the output this SDK indexed for `payloadId`; a caller that gives none
  and names no indexed output sends exactly the row it sent before. The React
  controller's clicks and the output-addressed `convert()` / `dismiss()` /
  `snooze()` carry them.

**Landed in** 0.11.17. **Fail-closed in** n/a — additive. The headless ports
(Python, Rust, `server-node`) carry only the re-vendored generated types for
the 0.1.381 pin; the cross-language parity corpus is untouched.

**Docs.** `guides/billing.mdx` "Where checkout fits" now documents the bag, the
`subscription_data.metadata` mirror, `client_reference_id`, and that Customer
metadata cannot be set from Checkout.

**Proving tests.** `web-sdk/checkout-metadata.test.ts`,
`web-sdk/checkout-started-emit.test.ts`,
`web-sdk/interaction-decision-context.test.ts`.

### `update({ usage })` now reaches usage and credit threshold placements and their usage tokens (BL-0402, BL-0409)

**What changed.** A behaviour fix in the browser SDK (`@revturbine/sdk`); no
signature changes. `update({ usage })` / `updateUsage()` wrote only the SDK's
private usage balances. `can()` and `getUsage()` read those balances, but the
placement resolver built its usage state from the user context's `usage`
entries alone, and took each entry's `limit` only from a per-entry field
(default `0`). The shared threshold gate fails closed on a missing or zero
limit. So `usage_threshold` and `credit_threshold` placements (the 80% usage
banner, the low-credits warning) never fired for app-reported usage, and
`{{usage_current}}` / `{{usage_limit}}` / `{{usage_remaining}}` /
`{{usage_percent}}` stayed stale or unresolved, while the gate and the meter
moved.

Placements now read one usage view, the same one `getUsage()` reports:

- **Used**: the balance the app reported through `update({ usage })` /
  `updateUsage()` / `identify(…, { usage })` wins (the most recent write),
  else the context entry's `amount`.
- **Limit**: the context entry's own `limit` wins, else the Playbook
  allowance for the user's **current plan** (the plan-scoped `usage_limit`
  rule's `limit_value` or `credits` rule's `allowance_value`, which is the
  `limit` `getUsage()` already returned). An `unlimited` or absent allowance
  means no threshold: the placement does not fire.
- **Tokens**: the SDK now fills the usage token family in decision content
  from the same view. It fills `{{usage_current}}` whenever usage is known.
  It fills `{{usage_limit}}`, `{{usage_remaining}}` and `{{usage_percent}}`
  only when a positive limit is known, so an unlimited allowance leaves
  those tokens untouched instead of rendering `0`. The `<unit>_usage_*`
  forms and the aliases (`current_usage`, `current_limit`,
  `remaining_usage`) are filled too. A registered entitlements provider
  still supplies its own usage state, as before.

`can()` and `getUsage()` are unchanged. The headless server ports (Python,
Rust, `server-node`) take usage counters from the caller and are unaffected;
the cross-language parity corpus is untouched.

**Docs.** `tutorials/usage-quota-meter.mdx` and
`tutorials/low-credits-warning.mdx` now use the canonical flat Playbook rule
shape (`kind` + `limit_value` / `allowance_value`, handle-valued ids). The
old nested `type_fields` shape resolved no allowance, so neither tutorial's
banner could fire. The expected-behaviour table now matches what the SDK
does: the banner shows from 80%, and at 100% `can('api_calls')` denies.

**Proving test.** `web-sdk/usage-reaches-placements.test.ts`.

### App-supplied trial context now reaches trial placements, trial tokens and reverse-trial grants (BL-0403)

**What changed.** A behaviour fix in the browser SDK (`@revturbine/sdk`); no
signature changes. `user.trial` at init, `update({ trial })`,
`setUserContext({ trial })` and a server action's `userContext` result all
merged into the user context's `trial`, but neither trial reader looked there.
The placement resolver's plan state (which gates `trial_started`,
`trial_progress`, `trial_ending`, `trial_ended` and `trial_converted`
placements) and the reverse-trial entitlement grants read only the SDK's own
trial status, written by `localRuntime.initialData.trialStatus`, `hydrate()`,
`getTrialStatus()` and `setTrialInstances()`. So an app that supplied its
trial saw no trial placement fire, no reverse-trial grant apply, and
`{{trial_days_remaining}}` stay raw.

Both readers now use one trial view:

- **Sources.** The user context's `trial` (what the app supplies, plus the
  authenticated client-context delivery, which merges its trial into the same
  field) and the SDK trial status (`initialData.trialStatus`, `hydrate()`,
  `getTrialStatus()`, `setTrialInstances()`).
- **Precedence: the most recent change wins**, the same rule the usage view
  applies to reported balances (BL-0402). A server-delivered or hydrated
  status wins when it arrives after the app's trial (an
  `initialData.trialStatus` passed alongside init `user.trial` counts as
  later). An app `update({ trial })` made after it wins over it. Re-sending
  an unchanged trial is not a newer write, so passing the same trial on every
  render never displaces a fresher server status. A source that was never
  supplied does not compete.
- **Tokens.** The SDK now fills `{{trial_days_remaining}}` and
  `{{trial_days_total}}` in decision content from the same plan state the
  trial gate read. A token whose value is unknown is left untouched.
- **`getTrialStatus()`** in `local_only` mode with no `getTrialStatus`
  resolver returns this trial view, the app-supplied trial included.

**React.** `<RevTurbineProvider>` no longer reports `trial`, `tiers`,
`payment_failed`, `payment_at_risk`, `instances`, `experiments`, `email_type`,
`derived_config_version`, `context_hash` or `derived_computed_at` in
`options.user` as "dropped unrecognized user-context key(s)" on mount. The SDK
constructor already merges them from `options.user`; the provider now forwards
only the identity fields `identify()` merges. Unknown keys and server-assigned
keys are still reported.

The headless server ports (Python, Rust, `server-node`) take an
already-derived trial status and are unaffected; the cross-language parity
corpus is untouched.

**Proving tests.** `web-sdk/trial-reaches-placements.test.ts`,
`web-sdk/react/RevTurbineProvider.identify-context.test.tsx`.

### Trial state no longer leaks across users; app-supplied trials fire lifecycle triggers; `getUserContext()` reports trial and billing fields (BL-0417)

**What changed.** Behaviour fixes in the browser SDK (`@revturbine/sdk`)
that follow up BL-0403. No signature changes.

- **Reset and user switch.** `resetIdentity()` / `resetUserContext()`
  cleared the user context but kept the SDK trial status (from
  `initialData.trialStatus`, `hydrate()`, `getTrialStatus()` or
  `setTrialInstances()`). They also kept which trial source was newest and
  the last lifecycle stage. So the next user saw the previous user's trial
  placements, reverse-trial grants and `{{trial_days_*}}` tokens, and a
  trial-less next user could emit `trial_expired`. A reset now clears all of
  that, and the next user starts with no trial. Identifying a **different**
  user without a reset (`identify()`, `setUserContext({ id })`, or a
  `hydrate()` payload for another user) now drops the previous user's trial
  (both sources) and usage (reported balances and context `usage`) before
  merging the new user's values. The new user's own values still apply. Going
  from anonymous to identified, or re-identifying the same user, keeps what
  is held. Reported usage was already cleared on reset; only the
  switch-without-reset path leaked it.
- **Lifecycle triggers.** `trial_midpoint`, `trial_expiring` and
  `trial_expired` fired only from `getTrialStatus()` and
  `setTrialInstances()`. The SDK now also runs the lifecycle evaluation
  against the resolved trial view after every change that can move it:
  `user.trial` at init, `update({ trial })`, `setUserContext`, a server
  action's context, the client-context delivery, `hydrate()`, a reset, and a
  Playbook load that turns the triggers on. The dedupe has not changed: a
  stage fires only when it differs from the last stage seen. So an unchanged
  trial, or both sources reporting the same threshold, fires once.
  `enableTrialAutoTriggers: false` still silences them.
- **`getUserContext()`** now includes `trial` (the resolved trial view, the
  one placements and grants decide with), `tiers`, `payment_failed`,
  `payment_at_risk` and `instances` when they are held. The snapshot is a
  copy, so changing it does not change SDK state.

The headless server ports are unaffected, and the cross-language parity
corpus is untouched.

**Proving test.** `web-sdk/trial-reset-lifecycle.test.ts`.

## 0.11.16

### Build fix, part two: the npm declaration build resolves `openapi-fetch` too (no API change)

**What changed.** 0.11.15 fixed the bundle step, but the public npm publish
then failed one command later, in the declaration emit
(`tsc -p tsconfig.build.json`). It reported
`../server-node/client.ts(29,43): error TS2307: Cannot find module 'openapi-fetch'`,
for the same reason as before: TypeScript resolves the bare import by walking
up from `server-node/`, and the public repo installs the package only under
`web-sdk/`. `web-sdk/tsconfig.build.json` now maps `openapi-fetch` to
`./node_modules/openapi-fetch`.

**npm users:** the 0.11.14 changes first reach npm in 0.11.16. Neither 0.11.14
nor 0.11.15 was published to npm (both are on GitHub Packages, PyPI and
crates.io). There is no behavior change across 0.11.14 through 0.11.16.

**Landed in:** 0.11.16.
**Fail-closed in:** n/a (build only).
**Proving test:** the public repo's `release-npm.yml` build step for
`v0.11.16`. It was reproduced locally by hiding the root `openapi-fetch` link
to match the public layout: the declaration emit failed with the same TS2307
before this change, and tsup, the declaration emit and rollup dts all pass
after it.

## 0.11.15

### Build fix: the npm package publishes again (no API change)

**What changed.** 0.11.14 was published to GitHub Packages, PyPI and
crates.io, but the public npm publish of `@revturbine/sdk` failed at the bundle
step: `Could not resolve "openapi-fetch"` from `server-node/client.ts`, which
the `headless` entry re-exports. `openapi-fetch` has been bundled since BL-0354
(0.11.14 was the first release to carry it). A bare import resolves by walking
up from the importing file, so from `server-node/` it never reached
`web-sdk/node_modules`, which is the only place the public repo installs it.
`web-sdk/tsup.config.ts` now gives esbuild `web-sdk/node_modules` as a fallback
`nodePaths` entry, so every file the SDK bundles resolves the SDK's own
dependencies.

**npm users:** everything listed under 0.11.14 below first reaches npm in
0.11.15. There is no behavior change between 0.11.14 and 0.11.15. PyPI and
crates.io get 0.11.15 in lockstep, with no change.

**Landed in:** 0.11.15.
**Fail-closed in:** n/a (build only).
**Proving test:** the public repo's `release-npm.yml` bundle step (tsup +
declarations) for `v0.11.15`. Locally, `web-sdk/tsup.config.ts` builds the
bundle, and an esbuild probe confirms `nodePaths` resolves a bare import from a
sibling directory that has no `node_modules` of its own.

## 0.11.14

This release carries the BL-0335 change below plus every entry that main held
under "Unreleased" since 0.11.13 (BL-0381, BL-0382, BL-0366, BL-0375, BL-0369,
BL-0352, BL-0354 and BL-0351).

### `tenantId` is optional on a browser init with a `publicKey`; the key is the sole arbiter of the tenant (BL-0335, D-49)

**What changed.** Before, a browser init needed both a `tenantId` and a
`publicKey`. The public key is bound to exactly one tenant, and the control
plane already resolved the tenant from the key alone, so the id was redundant
configuration, and a wrong one was silently ignored. Now:

- `RevTurbineInitOptions.tenantId` is **optional**. The minimal hosted init is
  `{ publicKey, endpoint }`.
- A key-only integration sends **no** `x-tenant-id`. It reads the tenant from
  the key-authenticated Playbook delivery: the signed manifest's `tenant_id`
  and the Playbook's own `tenant_id`. Until the first Playbook loads, the
  tenant is unknown, so `getUserContext().tenant_id` and the event envelope's
  `tenant_id` read `''` and the `/api/track` row omits `tenant_id`. The
  control plane stamps the key's tenant regardless.
- A **configured** `tenantId` that matches the key's tenant behaves exactly as
  before: it is still sent, and every locally persisted key (anonymous id,
  decision cache, caps, interaction state) is unchanged.
- A **configured** `tenantId` that does **not** match the key's tenant is no
  longer silently ignored, and it is not refused either (D-49). When the
  key-authenticated delivery names another tenant, the SDK logs one warning
  per init and adopts the key's tenant:

  ```
  [RevTurbine] tenantId <configured> does not match the key's tenant <key tenant>; using <key tenant>
  ```

  The signed manifest is activated (before, a manifest whose tenant differed
  from the configured one was refused and the SDK fell back to the legacy
  config fetch). After adoption, `getUserContext().tenant_id`, event envelopes
  and the `x-tenant-id` the SDK still sends all carry the key's tenant. Local
  storage keys stay namespaced by the configured id, so nothing persisted is
  lost.
- A key-only integration keys local state by a short hash of the public key
  (`revturbine:pk-…:`), so rotating the key starts a fresh local namespace,
  just as changing `tenantId` always did.
- The theme loader (`fetchThemeOverride`) no longer sends the `'local'`
  placeholder as a tenant header. `ThemeLoaderOptions.tenantId` is optional,
  and the new `storageScope` option keeps the persisted-theme key.
- `ConfigTargetDefaults.tenantId` is optional. Without it, the artifact's own
  `tenant_id` is used.
- Init now fails loudly when no tenant can be identified. It throws when
  neither `publicKey` nor `tenantId` is present, and when a `local_only` init
  has no `tenantId` and no `localRuntime.playbook`. With a local Playbook,
  `local_only` still defaults the tenant to `'local'`, and a local Playbook's
  `tenant_id` stays a guard behind the init option (plan 233 REQ-2): there is
  no key there to arbitrate.

**Server side (web #927).** The control plane uses the key's tenant
unconditionally on every public-key lane. A tenant id that IS sent, whether as
a header or as `tenant_id` in an event or interaction body, is diagnostic only:
a mismatch is logged server-side and ignored. No request is refused for it.

**Landed in:** 0.11.14 (`web-sdk` only; `server-python`/`server-rust` bumped
in lockstep with no behavior change: the server ports authenticate with the
server key and build a per-request context with a `tenant_id`, and they have
no browser `publicKey` init option to relax).
**Fail-closed in:** 0.11.14. An init with no identifiable tenant throws;
before, it was a type error only, and JS callers got `undefined`. A mismatching
configured tenant warns from 0.11.14; before, it was silent.
**Proving test:**
- `web-sdk/customer-side-tenant-optional.test.ts`: key-only init on both
  delivery lanes (no tenant header; tenant adopted from the manifest and
  Playbook), configured matching tenant unchanged (header sent, storage keys
  byte-identical), a mismatching configured tenant warned once and the key's
  tenant adopted on both lanes, the key-hash namespace, the init guards, and
  the theme loader.
- `web-sdk/init-options-exactness.test-d.ts`: a key-only init compiles.

### server-node `setBuiltinDimensions()` — your backend sets built-in dimension values, with an `override` flag (BL-0382, rulings D-46 / D-47)

**What changed.** Additive. The customer's backend can now SET built-in
segment dimension values for a user, not just read the control plane's
(D-46: "the customer's backend calling revturbine to set the dimension").

- **server-node** — `RevTurbineServer.setBuiltinDimensions(userId, dimensions,
  { override })` calls the widened `upsertServerUserContext`
  (`POST /api/sdk/user-contexts`) with `{ user_id, builtin_dimensions,
  override }` and the server key. Settable: `subscription_state`,
  `trial_type`, `billing_health`, `activity_level`, `buyer_role`,
  `email_type`, `region`, `device_type` (typed as
  `ServerBuiltinDimensionsWrite`, each a closed vocabulary; `null` clears a
  dimension). `seat_type` stays `assignSeatType`. It resolves to the stored
  state — `seat_type_handle`, the customer-set `builtin_dimensions`, the
  pinned `overrides`, `updated_at`. A refusal throws the new
  `RevTurbineDimensionWriteError` (`status`, `requestId`, machine `code`,
  typed `reason`: `invalid_request` / `unauthorized` / `forbidden` /
  `unknown_dimension_value` / `request_failed`); it never carries the key.
- **`override` (D-47).** `false` (default) is an UPDATE: the value is delivered
  until a newer RevTurbine enrichment change supersedes it (last writer wins,
  enrichment included), and writing a pinned dimension without the flag
  unpins it. `true` is an OVERRIDE: the dimension is pinned and enrichment
  never replaces it until you write it again without the flag or clear it.
  The control plane applies this before delivery, so the browser SDK's client
  context and `getBuiltinDimensions()` both return the result; the SDK
  delivery rule and the parity goldens are unchanged.
- **`assignSeatType(userId, handle, { builtinDimensions, override })`** can
  write dimension values in the same upsert. Its `SeatAssignmentErrorReason`
  gains `unknown_dimension_value` (a 422 with code `UNKNOWN_DIMENSION_VALUE`).
  Its response now also carries `builtin_dimensions` and `overrides`.
- **Python and Rust get no HTTP client** (unchanged: neither port has a
  server-key transport). A backend on those stacks calls the endpoint itself.
- Browser input types are untouched: `builtin_dimensions` is never a browser
  write path.

The `@revt-eng/*` pins move to `0.1.374`, which widens the operation
(scaffold #431).

**Landed in:** 0.11.14.
**Fail-closed in:** n/a (additive).
**Proving test:** `tests/server-node-set-builtin-dimensions.test.ts`,
`tests/server-node-assign-seat-type.test.ts`.

### Behaviour change: the browser SDK ignores app-set `builtin_dimensions` (BL-0381, ruling D-46)

**What changed.** Trust in a built-in dimension value is decided by *party*
(Kent, D-46): the browser client never asserts one, the customer's server may,
and RevTurbine's own enrichment is optional. `builtin_dimensions` therefore
joins `seat_type_handle`, `activity_score` and `activity_score_computed_at`
as a server-assigned key in the browser SDK.

- **Types.** `builtin_dimensions` is omitted from `RevTurbineUserContext`,
  `RevTurbineUpdateInput` and `IdentifyContextInput`, so
  `update({ builtin_dimensions })`, `setUserContext({ builtin_dimensions })`,
  `identify(id, { builtin_dimensions })` and `user: { builtin_dimensions }`
  no longer compile.
- **Runtime.** Every browser entry point drops the key and warns with the
  server-assigned diagnostic (`update()`, `identify()`, `setUserContext()`,
  the `user` init option). A persisted `local_only` state blob that carries it
  is purged on restore, and a server-action result that echoes it is stripped
  silently. Before this change, 0.11.12 and 0.11.13 merged an app-set value
  through `setUserContext()` and the `user` option. An app could then claim
  any built-in segment (for example `rt.subscription_state.paid`) from the
  browser.
- **The one browser source** is the authenticated
  `GET /api/sdk/client-context` delivery (`fetchClientContext`, or a
  `clientSession` minter). Its values overlay per leaf exactly as before.
  `getUserContext()` still returns the held value.
- **`local_only`.** Built-in segment *definitions* are still synthesized for
  a local Playbook (BL-0365), so chips and rules naming `rt.*` segments stay
  valid. Their *values* no longer come from the app: **a browser `local_only`
  app can no longer target built-ins unless a server-provided context
  delivers them.** With no delivery every `rt_*` trait is absent and the
  built-in segments fail closed (PD-4). `rt.registration_state.*` still
  resolves from the identified id alone.
- **Unchanged: server SDKs.** They are the customer's server. Their overlay
  inputs stay: server-node's `createStaticProviders({ userContext:
  { builtin_dimensions }, serverBuiltinDimensions })`, Python's
  `builtin_dimensions` / `server_builtin_dimensions` and Rust's
  `builtin_dimensions` / `server_builtin_dimensions`. Parity goldens are
  unchanged.

This supersedes the part of BL-0352 (below) that made `update()` apply
`builtin_dimensions`. That change never shipped.

**Landed in:** 0.11.14.
**Fail-closed in:** the same release. The compile-time omission and the
runtime drop ship together.
**Proving test:**
- `web-sdk/update-keys-exhaustiveness.test-d.ts` (`pnpm check:types:exact`):
  `builtin_dimensions` is in the server-assigned set.
- `web-sdk/identify-guardrails.test.ts`: describe block
  `builtin_dimensions never enters the browser context from the app`.
- `web-sdk/local-builtin-segments.test.ts`: `chip … with app-set … fails
  closed` (and the delivered cases still match).
- `web-sdk/customer-side-rt-entitlement-gate.test.ts`: `denies when the app
  sets builtin_dimensions itself via update()`.
- `web-sdk/customer-side-client-context.test.ts`: `holds exactly the
  delivered value; an app-set value never reaches the context`.

### Server SDKs get the control plane's built-in dimensions: `getBuiltinDimensions()` + a server overlay (BL-0366, plan 279 PD-3)

**What changed.** Additive. Before this, a server-side decision never saw the
control plane's Subscription State, Trial Type, Activity State, Seat Type or
Buyer Role. The Python and Rust ports stamped `rt_*` traits only from the
app-supplied `builtin_dimensions`, and the fetch that delivers the server's
values existed only in the browser SDK's client-context lane.

- **server-node** — `RevTurbineServer.getBuiltinDimensions(userId)` calls
  `getServerUserBuiltinDimensions`
  (`GET /api/sdk/user-contexts/{userId}/builtin-dimensions`) through the
  generated typed client with the server key the client already holds. It
  resolves to `{ tenant_id, user_id, builtin_dimensions, resolved_at }`
  (re-exported as `ServerUserBuiltinDimensions`). The tenant comes from the
  key: it is not a parameter, and no tenant header is sent. A refusal throws
  the new `RevTurbineBuiltinDimensionsError` (`status`, `requestId`, machine
  `code`, typed `reason`: `invalid_request` / `unauthorized` / `forbidden` /
  `request_failed`). It never carries the key.
- **The overlay (all three ports).** `createStaticProviders` takes
  `serverBuiltinDimensions` (from `@revt-eng/core`, re-exported by server-node
  together with `applyServerBuiltinDimensions`). Python's
  `create_static_providers(server_builtin_dimensions=…)` and the
  `RevTurbineCustomerSdk` user context key `server_builtin_dimensions` take
  the same object. So do Rust's `StaticProviderOptions::server_builtin_dimensions`
  and `sdk::UserContext::server_builtin_dimensions`, plus the
  `apply_server_builtin_dimensions` helper in both ports. The object is
  overlaid per key on the app-set `builtin_dimensions` before segment
  membership is evaluated. A delivered leaf wins over the app's value (PD-3),
  and an app-set leaf the server did not deliver is kept. This is the overlay
  the browser SDK already applies to a client-context delivery. Without a user
  context it is ignored, because nothing is evaluated then.
- **Python and Rust get no HTTP client.** Neither port has a transport or a
  server-key client (BL-0354), and this change does not add one. The app's
  backend reads the endpoint itself (or through server-node) and passes the
  response's `builtin_dimensions` in.

Rust callers that build `StaticProviderOptions` or `sdk::UserContext` as a
full struct literal without `..Default::default()` must add the new field.

The `@revt-eng/*` pins move to `0.1.373`, which adds the operation and the
core overlay (scaffold #430).

**Landed in:** 0.11.14.
**Fail-closed in:** n/a (additive).
**Proving test:** `tests/server-node-get-builtin-dimensions.test.ts`,
`server-python/tests/adapters/test_static.py`,
`server-rust/tests/static_providers.rs`, and the parity fixtures
`segment_membership_server_overlay_wins` / `segment_membership_server_overlay_demotes`.

### `RevTurbineProvider` disposes the previous SDK instance on an `options` change (BL-0375)

**What changed.** `RevTurbineProvider`'s init effect creates a new SDK instance
whenever the `options` prop (or `bootstrapPlacements`) changes identity, but its
cleanup previously only flipped an internal `mounted` flag — it never called
`dispose()` on the instance it was replacing. A host that rebuilds `options` on
every render (an unmemoized `options={{ ... }}` literal, or an object built in
an un-annotated `useMemo` with an unstable dependency — the shape web's dogfood
provider had until web #944) therefore re-initialized on every render and
leaked every earlier instance's flush-interval timer, `pagehide` /
`visibilitychange` listeners, and any buffered telemetry.

The cleanup now calls the previous instance's existing `dispose()` (flushes
pending telemetry, detaches its listeners and timer) before the next render's
instance is constructed. The re-init contract is unchanged: a new `options`
object identity — even one with identical content — still creates a new SDK
instance; that documented behavior was never the bug, the leak was. When a new
`options` object is recreated with the same content as the previous one, the
provider now also logs a one-time (per mounted provider lifetime) development
warning pointing integrators at memoizing `options`, in addition to the
existing every-time identity-change warning.

**Landed in:** no release — no signature changed; `dispose()` on
`RevTurbineCustomerSdk` already existed (documented for manual SPA-unmount
teardown) and is now also called automatically by the provider.
**Fail-closed in:** n/a — purely a leak fix; no customer-visible API changed.
**Proving test:**
`web-sdk/react/RevTurbineProvider.dispose-on-options-change.test.tsx`.

### Behaviour fix: server SDKs stop serving segment-chipped payloads to every user (BL-0369)

**What changed.** On the server lanes, every configured Playbook segment
counted as a segment the user was in. That covered the Python and Rust
`RevTurbineCustomerSdk`, `LocalRuntime`, and server-node's
`LocalEvaluationServer` fed by `createStaticProviders`. So a payload chipped
to any segment was shown to every user, and an entitlement rule targeted at
any segment granted to every user on the plan. This included the generated
built-in segments (`rt.<dimension>.<value>`, e.g.
`rt.subscription_state.paid`) that hosted Playbooks now export. The browser
SDK was not affected.

A user is now in a segment only when one of these is true, the same rule the
browser SDK applies:

- your app passed its handle in `segment_ids` (Python / Rust) or
  `segmentIds` (`createStaticProviders`), or
- its predicates match the user's targeting traits. Those traits are built
  from `custom`, the plan, and the reserved `rt_<dimension>` traits.
  `rt_<dimension>` traits come **only** from `builtin_dimensions`, which the
  server sets (plan 279 PD-3). For experiment segments, the user's
  `experiments` assignments decide enrollment.

Anything else fails closed. An unset dimension, a trait the user doesn't
carry, or a chip that names an unknown segment serves nothing (PD-4).

New inputs (all additive): `custom`, `builtin_dimensions` and `experiments`
on the Python `UserContext` and the Rust `UserContext` struct. `segment_ids`
now also drives chips and rules, not just the catalog helpers.
`createStaticProviders` gets `segmentIds` and `userContext` from
`@revt-eng/core`. A side fix: the Python and Rust rules providers now carry
`segment_dimensions` and the Playbook's `format_version`, like TypeScript.
Without `segment_dimensions`, a rule targeted at segments in two dimensions
would have matched on either one once membership became real.

**Impact on existing integrations.** This is a correctness fix, but you may
notice it. If a server-side integration shows segment-chipped payloads or
grants segment-targeted entitlements, and it passes none of the inputs
above, those payloads now **stop showing** and those rules **stop
granting**. They were being over-served before. To keep serving users who
really are in the segment, pass `segment_ids` for segments your app
resolves, and `builtin_dimensions` / `custom` for predicate and built-in
segments. The Rust `UserContext` struct gains three fields. A struct literal
that does not end in `..Default::default()` needs them added.

The `@revt-eng/*` pins move to `0.1.372`: scaffold #429 is the BL-0369 core
fix, and it carries scaffold #428 (0.1.371: the `billing_health`
built-in dimension leaf, BL-0317, and `seat_type_handle` becoming
required-nullable on `ServerUserContextUpsert`, BL-0367). The vendored port
types follow: in Python, `ServerUserContextUpsert.seat_type_handle` loses its
default; in Rust, `ClientContextBuiltinDimensionsBillingHealth` is added.

**Landed in:** 0.11.14 (`@revt-eng/core` 0.1.372 carries
the scaffold BL-0369 fix).
**Fail-closed in:** the same release.
**Proving test:**
- `tests/parity/fixtures/segment_membership_{no_inputs,builtin_and_traits,explicit_ids}.json`
  (TS == Python == Rust).
- `server-python/tests/adapters/test_static.py` and
  `server-rust/tests/static_providers.rs` (segment membership tests).
- `tests/server-node-local-segment-membership.test.ts`.

### `update()` carries `experiments` and `builtin_dimensions`; server-computed keys are dropped at every browser entry point (BL-0352, ruling D-36)

**What changed.** `update()`'s exhaustiveness check never ran. It was an
`expectTypeOf` inside a vitest `.test.ts`, and vitest does not typecheck. Four
fields had reached `RevTurbineUpdateInput` without reaching
`RECOGNIZED_UPDATE_KEYS`, so `update()` accepted them at compile time and
silently dropped them at runtime. Each one now has an explicit disposition:

- *(`builtin_dimensions` superseded by BL-0381 above: it is server-assigned
  and dropped.)* `experiments` and `builtin_dimensions` are **now applied**
  by `update()`.
  The app may supply experiment assignments it already knows
  (`runtime/experiment-assignment.md` §3, plan 183), and it may seed built-in
  dimensions, for example in `local_only` mode. The client-context overlay
  still wins when it is present (`targeting-studio-ui.md` §4.1). Before this
  change, `update({ experiments })` compiled and did nothing.
- `activity_score` and `activity_score_computed_at` are **server-computed**.
  The control plane's hourly activity-score refresh writes them (plan 180),
  and the browser receives only the derived `activity_level` dimension. Like
  `seat_type_handle` (BL-0351), they are now omitted from
  `RevTurbineUserContext`, `RevTurbineUpdateInput` and `IdentifyContextInput`.
- `setUserContext()` and the `user` init option now **drop server-assigned
  keys at runtime** (`seat_type_handle`, `activity_score`,
  `activity_score_computed_at`) and report them. `identify()` and `update()`
  already dropped them, and now report them with a server-assigned warning
  that names the backend as the writer, not the "pass it under `custom`"
  hint. Before this change, a plain-JS `setUserContext({ seat_type_handle })`
  merged the key into the held context, and local mode persisted it. A state
  blob persisted before this change is purged of those keys when it is
  restored. A server-action result that echoes them back is stripped without
  a warning.
- New exported types `RecognizedUpdateKey` and `RecognizedIdentifyKey`
  (additive) back a real compile-time derivation in
  `web-sdk/update-keys-exhaustiveness.test-d.ts`, which
  `pnpm check:types:exact` compiles. A future `UserContext` field fails the
  build until it is added to the runtime list or omitted as server-assigned.

**Deferred to `0.12.0`:** `setUserContext()` still takes
`RevTurbineUserContext` without `Exact<>`, so other undeclared keys that
arrive through a variable are not rejected at compile time. Adding `Exact<>`
would break callers that pass a wider object today. `IdentifyContextInput`
also still declares 11 keys that `identify()` drops with a warning (`trial`,
`tiers`, `experiments`, …). The type-test pins that list, so it cannot grow
silently. Narrowing the type is a breaking change and waits for the minor.
(Both shipped in 0.12.0: `setUserContext()` is `Exact<>`, and
`IdentifyContextInput` declares only the keys `identify()` merges.)

The `@revt-eng/*` pins move to `0.1.370` (scaffold #427: discovery-owned
`SurfaceSlotSchema.slot_name`). That field now appears in the generated client
types and the vendored Python and Rust port types. The SDK does not write it.

**Landed in:** 0.11.14.
**Fail-closed in:** the same release. The compile-time omission and the
runtime drop at all four entry points both ship in it.
**Proving test:**
- `web-sdk/update-keys-exhaustiveness.test-d.ts` (`pnpm check:types:exact`).
- `web-sdk/identify-guardrails.test.ts`: describe blocks
  `server-computed keys never enter the browser context`,
  `setUserContext() drops server-assigned keys at its runtime boundary` and
  `update() carries app-owned experiments` (renamed by BL-0381).

### server-node `assignSeatType()` writes a user's seat type (BL-0354, plan 279 TASK-16a, ruling D-36)

**What changed.** Additive. `RevTurbineServer` (server-node) gains
`assignSeatType(userId: string, seatTypeHandle: string | null)`. It calls
`upsertServerUserContext` (`POST /api/sdk/user-contexts`) through the generated
typed client with the server key the client already holds. The request body is
exactly `{ user_id, seat_type_handle }`. `null` clears the assignment. The
tenant comes from the key: it is not a parameter, and no tenant header is sent.
It resolves to the stored assignment
`{ tenant_id, user_id, updated_at, seat_type_handle }` (re-exported as
`ServerUserContextAssignment`).

A refusal throws the new `RevTurbineSeatAssignmentError`. It carries `status`,
`requestId`, the control plane's machine `code` when present, and a typed
`reason`: `unknown_seat_type` (422: the handle is not one of the tenant's seat
types), `forbidden` (403: the credential is not a server key), `unauthorized`
(401), `invalid_request` (400) or `request_failed`. Like
`RevTurbineClientSessionError`, it never carries the key or the free-text
response message.

Per D-36 the seat assignment is server-written only, so there is no browser SDK
surface for this. The Python and Rust ports have no HTTP client or server-key
client, only the vendored `ServerUserContextUpsert` / `ServerUserContextAssignment`
models, so they gain no helper.

The `@revt-eng/*` pins move to `0.1.369`, which adds that operation to the
external contract (scaffold #425).

**Landed in:** 0.11.14.
**Fail-closed in:** n/a (additive).
**Proving test:** `tests/server-node-assign-seat-type.test.ts`.

### `seat_type_handle` is server-assigned and never a browser input (BL-0351, plan 279 TASK-16a, ruling D-36)

**What changed.** Scaffold `0.1.368` adds `UserContextSchema.seat_type_handle`,
the user's persisted seat-type assignment. Per D-36 it has exactly two writers:
the tenant's backend (a server-key user-context upsert) and RevTurbine's own
server-side enrichment in hosted mode. The browser never writes it. Without a
change here the new field would have flowed into the browser input types
through `UserContextInput`. Instead:

- `RevTurbineUserContext` omits `seat_type_handle`. So do
  `RevTurbineUpdateInput`, which derives from it, and `IdentifyContextInput`.
  `identify()`, `update()` and the `user` init option reject the key at compile
  time, including when it arrives through a variable (`Exact<…>`).
  `setUserContext()` rejects it in an object literal.
- The key stays out of the runtime recognized-key lists, so a plain-JS caller's
  `seat_type_handle` is dropped at the `identify()`/`update()` boundary and
  reported by the existing unrecognized-key warning. It is never merged into the
  held context.
- The browser receives the **resolved** seat type as
  `builtin_dimensions.seat_type` / `builtin_dimensions.buyer_role` from the
  client-context fetch (plan 279 TASK-16, web), unchanged here.

No released SDK type ever carried `seat_type_handle`, so nothing an
integration compiles today stops compiling. The `@revt-eng/*` pins move to
`0.1.368`. That version also adds `SeatTypeSchema.is_buyer` (default `false`),
which now appears in the vendored Python and Rust port types.

A server-node `assignSeatType(userId, handle | null)` helper was **not** in this
change, because the server-key operation it wraps (`upsertServerUserContext`,
`POST /api/sdk/user-contexts`, plan 279 TASK-15a) was not yet in the published
external contract. It shipped with scaffold `0.1.369` (see the BL-0354 entry
above).

**Landed in:** 0.11.14. This PR bumps pins only.
**Fail-closed in:** the same release (compile-time rejection; runtime drop).
**Proving test:**
- `web-sdk/user-context-exactness.test-d.ts`: the `@ts-expect-error` block
  "Server-assigned fields" (`pnpm check:types:exact`).
- `web-sdk/identify-guardrails.test.ts`: describe block
  `seat_type_handle never enters the browser context`.

## 0.11.13

### Slot lifecycle events carry the slot's `route` (BL-0207, ruling D-30)

**What changed.** Every slot lifecycle event (`slot_evaluated`, `slot_filled`,
`slot_empty`, `slot_suppressed`, `slot_error`) now carries `route`: the app
route the slot rendered on. Ingestion-driven surface-slot discovery reads it
and persists it on the discovered slot. There is no SDK write to any CRUD
route. The field is additive and optional in the scaffold contract
(`slotContextBase.route`).

A route is a **path, never a URL**. It has no origin, query string or
fragment. The React layer computes it at emission time:

- **Default:** `window.location.pathname`, with identifier-like segments
  templated to `:id`. That covers numbers, UUIDs, long hex, prefixed ids like
  `cus_…`, long opaque tokens and email-shaped values, raw or
  percent-encoded. For example, `/accounts/4821/billing?coupon=X` reports
  `/accounts/:id/billing`.
- **`<RevTurbineRoute route={…}>`** (new, renderless) declares the framework
  route pattern for its subtree, and the innermost boundary wins.
- **Next.js App Router:** build the pattern with the new pure helper
  `routePatternFromParams(usePathname(), useParams())`, which gives
  `/projects/[projectId]/settings`. The SDK does not import `next/navigation`.

Also new:

- **Headless exports:** `normalizeSlotRoute`, `routePatternFromParams`,
  `currentBrowserRoute`, `isIdentifierLikeSegment` and `SLOT_ROUTE_MAX_LENGTH`
  (512).
- **React hook:** `useSlotRoute()`.
- **Headless controller option:** `PlacementControllerOptions.route` accepts a
  string or a getter. When it is omitted, a headless controller emits
  `route: null`.

**Landed in:** 0.11.13 (`web-sdk` only; `server-python`/`server-rust` bumped
in lockstep with no behavior change — no port emits slot events). The
`@revt-eng/*` pins move to `0.1.366` (the scaffold contract: `slotContextBase.route`,
`SurfaceSlotSchema.route`, and the `SurfaceSlotStatus` = `live | idle`
vocabulary), and the vendored port types are re-synced — `SurfaceSlot.status`
is now `SurfaceSlotStatus` (`live`/`idle`, default `idle`) in both ports.
**Fail-closed in:** n/a (additive telemetry field).
**Proving test:**
- `web-sdk/slot-route.test.ts`: normalization, PII/query stripping, the
  Next.js params recipe, and controller emission including the
  throwing-getter case.
- `web-sdk/react/usePlacement.route.test.tsx`: the plain-DOM pathname case and
  the `<RevTurbineRoute>` Next.js pattern case.

## 0.11.12

### `builtin_dimensions` now reaches the browser SDK from the client-context fetch (BL-0312, plan 279 TASK-5)

**What changed.** `0.11.11` (BL-0310/BL-0311) taught the shared evaluator to
stamp `rt_<dimension>` segment traits from a `builtin_dimensions` object on the
user context, but nothing yet delivered that object into `web-sdk`'s held
context. `fetchClientContext` (`GET /api/sdk/client-context`) now maps the
response's `builtin_dimensions` onto `RevTurbineUserContext.builtin_dimensions`,
overlaying per leaf the same way it overlays `plan_handle`: a leaf the server
evaluated on this fetch replaces the held value; a leaf it did not evaluate
leaves whatever the app (or a prior fetch) had set untouched. A leaf absent on
both sides stays absent — unknown is trait absence (plan 255), never a
sentinel.

The hash-skip that decides whether a fetch actually changed anything and
should re-apply (and so re-evaluate segments) now accounts for
`builtin_dimensions`. This surfaced a real gap: the shared
`computeUserContextHash` helper re-projects its input to a fixed key set
(`plan_handle`, `plan`, `usage`, `custom`, `trial`, `instances`) and silently
drops anything outside it, so simply adding `builtin_dimensions` to the object
passed to it was a no-op. `builtin_dimensions` is folded into the skip key as
a literal suffix instead — the same technique already used for the coarse
`payment_at_risk` signal, which has the identical problem.

**Landed in:** 0.11.12 (`web-sdk` only; `server-python`/`server-rust` bumped
in lockstep with no behavior change — the ports have no client-context fetch
of their own and resolve built-ins only from an app-supplied
`builtin_dimensions`, per plan 279's TASK-17 backlog note).
**Fail-closed in:** 0.11.12. Before this release, a client-context response
that changed only `builtin_dimensions` was hash-skipped and segments never
re-evaluated against the new value.
**Proving test:** `web-sdk/customer-side-client-context.test.ts`, describe
block `builtin_dimensions (plan 279 AC-4)` — server-overlays-app, an
unevaluated leaf survives, a changed value re-applies (new context object),
an unchanged value does not.

## 0.11.11

### Built-in segment dimensions: reserved `rt_*` segment traits (BL-0310/BL-0311, plan 279 TASK-3/TASK-4)

**What changed.** The user context gains an optional `builtin_dimensions` object with the
built-in segment dimension values: `activity_level`, `subscription_state`, `trial_type`,
`seat_type`, `buyer_role`, `email_type`, `billing_health`, `region` and `device_type`.
Targeting-state derivation (`buildTargetingState`, Python `build_targeting_state`, Rust
`build_targeting_state`) now:

- always stamps `rt_registration_state`: `registered` when the context has a non-empty
  `id`, otherwise `unregistered`;
- stamps each other `rt_<dimension>` segment trait **only** from an in-vocabulary
  `builtin_dimensions` value. An absent or unknown value stamps nothing, so every
  built-in segment of that dimension fails closed;
- **deletes** any `rt_*` key that arrives through `custom`, `entitlements`, usage
  entries or usage overrides. `rt_` is now a reserved trait-key prefix, like
  `plan_handle`.

Before this release, an app trait named `rt_<anything>` reached segment evaluation. It is
now removed. Python and Rust also export the new helpers: `derive_builtin_dimension_traits`,
`is_reserved_trait_key`, `BUILTIN_DIMENSION_VOCABULARIES` and `BUILTIN_TRAIT_KEY_PREFIX`.
Contract: targeting-studio-ui.md §4.1 "Built-in segment resolution contract".

**Landed in:** 0.11.11 (all three ports, `@revt-eng/core` 0.1.359).
**Fail-closed in:** 0.11.11. A custom `rt_*` trait is dropped from the first version that
reserves the prefix.
**Proving test:** parity fixture `tests/parity/fixtures/builtin_dimension_traits.json`
(ts == py == rs) with `tests/parity/builtin-dimension-chain.test.ts`, plus
`server-python/tests/test_builtin_dimension_traits.py` and the
`user_context::builtin_dimension_tests` Rust module.

## Unreleased (no version bump — docs and TSDoc only)

### `RevTurbineServer` documents `apiKey` as the server key (BL-0107, plan 256 TASK-4)

**What changed.** The control plane's `POST /api/sdk/client-sessions` now accepts
the customer's **server key** (`rtk_…`, type `server`) as the minting authority;
the separate `rt_secret_` mint secret it used to require was never issuable and
is retired (revturbine-web, plan 256 TASK-2/3). `RevTurbineServer`'s TSDoc,
`server-node/README.md` and the `@revt-eng/sdk/server` example now say so: pass
the server key as `apiKey`, read from `REVTURBINE_API_KEY` (was
`REVTURBINE_SECRET_KEY`). The examples also now call
`createClientSession({ subject })` and read `client_token` — the shapes the
method has always had (the old examples passed `userId` and read `token`).

**Landed in:** no release — no signature changed; the `apiKey` option already
existed and already sent the server key as the Bearer.
**Fail-closed in:** n/a — no customer-visible behaviour changed in this package.
**Proving test:** `tests/server-node-client-sessions.test.ts` (mints via the
endpoint with the key as Bearer; the key never reaches errors or the console).

## 0.11.9

### The SDK can record app-owned trial revisions and evidenced account creation (BL-0237, plan 276 TASK-13)

**What changed.** Three new `@public` methods on `RevTurbineCustomerSdk` and the
matching capability on the Python and Rust ports:

| Method | Does |
|---|---|
| `recordTrialRevision(episode, labels?)` | Classifies one trial episode's facts and emits one `trial_revision` if — and only if — the evidence supports a revision |
| `syncTrialRevisions(labels?)` | Does the same for every episode the registered `'trial'` domain provider states |
| `recordAccountCreated(payload)` | Emits `account_created` with plan 276 REQ-3 evidence; refuses a user-grain source |

**Trial execution and ownership stay with your app.** RevTurbine runs no trial,
enrols nobody, and decides nothing about when a trial ended. There is no
trial-enrollment service and no server-side evaluation. These methods *record*
the fact your app states, after running the same pure classifier every
RevTurbine port runs — so the fact that reaches the warehouse agrees with the
fact your app believes.

**The classifier reads no clock.** An episode whose scheduled end has merely
passed emits **nothing** and comes back `pending_unknown`. An elapsed deadline
proves only that the time passed, never that your app ended anything — supply
`actual_end_at` plus an `end_evidence` when it did. A conversion links only its
own episode's commitment, at or after that evidenced end, so card collection at
enrolment and unrelated paid activity cannot convert a trial. A usage-metered
episode needs exhaustion evidence before it can expire.

**The gentle nudge.** Registering no `'trial'` provider is a perfectly valid
integration: nothing breaks, no decision changes, every trial keeps working. But
trial revisions then go unrecorded, so the SDK logs **one** info-level console
line per runtime the first time trials exist and nothing will record them:

> `[RevTurbine] No trial provider supplied; trial revisions will not be recorded — see https://docs.revturbine.com/sdk/trials. Register a domain provider with domain: 'trial', or call recordTrialRevision(episode) yourself. Trials keep working; only the lifecycle facts are missing.`

It fires from `setTrialInstances()` (the moment your app hands the SDK trials)
and from `syncTrialRevisions()`. It is never a warning and never an error.

**Local mode.** In `local_only` the SDK makes no server calls at all, so a
recorded revision reaches any registered event consumer and never RevTurbine.
The result says `recorded_locally` rather than `recorded`, so an integrator can
tell the difference instead of assuming the warehouse has it.

**The ports.** `revturbine.core.trials.record_trial_revision` (Python) and
`revturbine::trial_revision::record_trial_revision` (Rust) classify an episode
and return the **validated payload for the host to ship** through its existing
ingest path. They emit nothing themselves: the server ports have never held an
event transport, and adding one would make each a second, unversioned ingest
client. What they guarantee is that the payload is byte-identical to the browser
SDK's for the same facts, asserted by the
`trial_revision_classification` cross-language parity fixture.

| field | value |
|---|---|
| Lands in | `0.11.9` |
| Fails closed in | n/a — additive. No existing call site changes behaviour. |
| Action needed | None to keep working. To record trial lifecycle facts, register a `'trial'` domain provider or call `recordTrialRevision` where your app changes a trial. |
| Proven by | `web-sdk/trial-revision.test.ts`, `tests/parity/fixtures/trial_revision_classification.json` (ts/py/rs), scaffold `src/trials/models/trial-revision.test.ts` |

Requires `@revt-eng/*` **0.1.352**, which adds the `trial_revision` taxonomy
name, the `TrialRevisionPayload` / `AccountCreatedPayload` contracts and the
`classifyTrialRevision` classifier.

---

## 0.11.8

### `account_id` falls back to a PREFIXED user key instead of a bare user id (BL-0117)

**What changed.** Every clickstream event the SDK sends to `/api/track` used to
carry `account_id: userContext.account_id || userId`. `TrackEvent.account_id`
was a required, min-length-1 field, so an app that identified no account had to
send *something* — and what it sent was the **user** id, bare and
indistinguishable from a real account. `monetization_funnel` and `cohort_rollup`
build their account map out of `events_clickstream.account_id`, and experiment
analysis reads that column whenever `analysis_unit = 'account'`: every such row
contributed a bogus `user_id → user_id` account, so an account-grain readout
returned a user-grain n while looking perfectly valid. The treatment-interaction
lane had the same hole from the other side — the SDK sent no `account_id` at all
and the ingest route's own `account_id ?? user_id` fallback stamped a user id
into `placement_presentations.account_id`.

Kent ruled on it, 2026-09-25 (**D-13**): *"Keep the user-id fallback but
explicitly prefix it to make it obvious its a fallback key."*

So the fallback stays — a row with no identified account still needs an
attribution handle, and a hole in a join key is not an improvement — but it is
now **self-describing**:

```text
identified account   →  account_id: "acct_acme"
no account           →  account_id: "user-fallback:user_123"
```

Both wire lanes (`/api/track` → `events_clickstream.account_id`, and
`/api/events/interactions` → `placement_presentations.account_id`) resolve the
value through one private helper, so they cannot drift apart: the funnel joins
one against the other, and a divergence in trimming, hashing or fallback
derivation joins nothing. The fallback is derived from the same
`userContext.id || anonymousId` the row's `user_id` comes from and redacted the
same way, so an email-shaped user id is the SAME hash behind the marker on both
lanes. A blank or whitespace-only `account_id` is not an account and falls
through to the fallback.

Two new `@public` exports carry the contract to integrators and to anything
reading the warehouse:

```ts
import { FALLBACK_ACCOUNT_ID_PREFIX, isFallbackAccountId } from '@revturbine/sdk';

FALLBACK_ACCOUNT_ID_PREFIX;                       // 'user-fallback:'
isFallbackAccountId('user-fallback:user_123');    // true  — fabricated
isFallbackAccountId('acct_acme');                 // false — a real account
```

`isFallbackAccountId` is position- and case-sensitive by contract, matching the
read-time SQL guards: an account id that merely *contains* the marker is a real
account, and the bare prefix with nothing after it is not a key at all. The same
constant and predicate ship in `server-python`
(`revturbine.core.account_identity`) and `server-rust`
(`revturbine::account_identity`, re-exported at the crate root), and the
cross-language parity corpus drives all three
(`tests/parity/fixtures/account_id_fallback_prefix.json`) so the literal cannot
drift between ports.

**Absence is still valid on the wire.** `@revt-eng/schema` 0.1.325 (scaffold
[#375](https://github.com/revt-eng/revturbine-scaffold/pull/375)) made
`TrackEvent.account_id` optional, and web migration 014 made
`events_clickstream.account_id` nullable — absence means "no account
identified", and a producer with no user identity to derive from may still omit
the field. The browser SDK always has an identity (an un-identified visitor
still has the anonymous id), so its default emit always sends the prefixed
fallback rather than a hole.

No public API change to an existing signature: nothing moved, and nothing new is
asked of the caller. `identify(userId, { account_id })` is still the only way to
supply an account. Integrations that identify one see no wire change at all.

**Read-time consequence, stated plainly.** Account-grain analytics exclude
fallback-prefixed ids from account denominators, so an app that never identifies
an account now reports **zero** accounts rather than one-per-user. That is a
correction, not a regression — those rows were never accounts — but a dashboard
that silently read them as account-grain will show a drop.

**Landed in** `0.11.8`. **Fail-closed in** `0.11.8` — the bare fallback is gone
in the same version that introduced the prefixed one; there is no window where
both shapes are emitted.

**Proving test:** `web-sdk/account-identity.test.ts` (the literal, the
classifier's position/case sensitivity, and the bare-prefix and absence cases)
plus `web-sdk/interaction-wire-contract.test.ts` — "the account identity on the
/api/track wire" and "the account identity the analytics joins key on": an
identified user with no account produces `user-fallback:<user_id>` on both
lanes, the prefix survives `/api/track` JSON serialization byte-for-byte, an
identified account reaches the wire byte-identically to the value supplied, a
blank account id is treated as absence, an un-identified visitor derives from
the anonymous id, and every body parses against the canonical
`TrackEventSchema` / `TreatmentInteractionInputSchema`. Also
`web-sdk/customer-side-ingest.test.ts` on the plain `capture()` path,
`server-python/tests/test_account_identity.py`, the unit tests in
`server-rust/src/account_identity.rs`, and the three-way parity fixture.

## 0.11.7

### A rebuilt gate/slot re-runs its check, so a page inside `<Gate>` no longer renders blank (BL-0251)

**What changed.** `RevTurbineProvider` re-initializes and publishes a **new**
`sdk` instance whenever its `options` prop changes identity, with `isReady`
staying `true`. Hosts do this routinely: options derived from an async session
change once, shortly after first paint.

`useEntitlement` rebuilt its `EntitlementGate` on that change, but the effect
that *runs* the check keyed on `[autoCheck, isReady, handle, contextKey]` — none
of which move when only `sdk` does. The replacement gate was therefore never
checked, and an unchecked gate reports `result: null` with `isLoading: false`,
which `<Gate>` reads as *unresolved* and renders as `null`. A page whose whole
body sits inside a `<Gate>` rendered **nothing**, permanently, until the gate was
remounted — which is why navigating away and back "fixed" it and a hard refresh
hit it every time (the session settles after the gate mounts).

`usePlacement` had the same defect: `loadDecision` was memoized on
`[isReady, resolvedUserId]`, so a controller rebuilt for a new `sdk` **or** a
changed slot config was never loaded and the slot stayed empty for the life of
the mount.

Both auto-run dependency lists are now supersets of the lists that rebuild the
object they act on (`sdk` added to both; `placementKey` added to
`loadDecision`). No retry, no polling — the trigger simply covers every reason
the underlying object was replaced.

**Landed in.** `0.11.7`.

**Fail-closed in.** n/a — this was a fail-**blank**, not a tolerated old shape.
Nothing a host passes changes.

**Proving test.** `web-sdk/placements/AccessGateSurfaceSlot.sdk-rebuild.test.tsx`
and `web-sdk/react/usePlacement.sdk-rebuild.test.tsx`.

## 0.11.6

### `sdk.convert()` reloads the UserContext, so a mounted slot re-decides (BL-0004)

**What changed.** `sdk.convert(outputId)` used to record the conversion and stop
there. Conversion writes **no** cooldown and **no** permanent retirement — by
design (Kent's plan 254 D-9 ruling; the `convert` row of the spec's interaction
table) — so eligibility is a function of the user's CURRENT plan and targeting.
That left a real gap: a host that called the public convert path while the
placement was mounted saw the upgrade banner stay on screen until the slot next
happened to resolve a decision. The documented workaround was a manual
`refresh()` or the component's `ctaComplete()`. Plan 236 TASK-13 recorded it as
an open product call rather than asserting it away.

Kent ruled on it, 2026-09-25: *"Converting should trigger a reloading of
UserContext with the new plan/billing state the user has converted to."*

So `convert()` now, after recording the interaction:

1. **Optimistically** moves the held plan when the converted output's CTA names
   one (`cta_path.plan_handle` — e.g. `open_checkout` with `config.purchase`).
   The Playbook supplies the plan's display name when it knows it.
2. Notifies user-context subscribers **either way** — a CTA that names no plan
   still re-decides mounted surfaces.
3. **Then** refreshes from `GET /api/sdk/client-context`, which overlays the
   RevTurbine-authoritative trial / billing-health / plan fields. Best-effort and
   never throwing, exactly as before; a no-op when no client-session minter is
   configured.

Optimistic-first because billing truth arrives by Stripe webhook: a
`client-context` read that races the webhook still reports the OLD plan, and
waiting for it would leave the upgrade prompt up at the exact moment the user
paid. For the same reason, while a conversion is pending a server plan **equal to
the plan converted away from** is dropped (plan fields only — trial and
billing-health always apply). Any other value clears the pending state and
applies, so the suppression cannot outlive the lag it covers.

Mounted `PlacementController`s re-decide and mounted `EntitlementGate`s re-check
through `watchUserContext()`. The React bindings attach it for you
(`usePlacement`, and so every surface slot built on it; `useEntitlement` /
`useCan` already did), and `SdkSession.placement()` / `.entitlement()` attach it
for headless consumers. `dispose()` drops it. `PlacementController.ctaComplete()`
is unchanged.

**What did NOT change.** `convert()`'s signature. Conversion still writes no
suppression and no retirement: back on the old plan, the placement is eligible
again. The optimistic plan move is a session-local overlay, not a new source of
plan truth — a host that re-declares `plan_handle` on mount wins, and that is the
intended precedence.

**Landed in.** `0.11.6` (BL-0004; refs BL-0177, BL-0179 for the re-decide
mechanism this reuses).

**Fail-closed in.** `0.11.6` — same version. Nothing was silently tolerated
before: the old behaviour was a placement that stayed visible, which is why the
limitation was documented rather than dated.

**Proving test.** `web-sdk/convert-reloads-user-context.test.ts` (headless: the
mounted controller's decision goes invisible, a failed conversion moves nothing,
a CTA with no plan still notifies, and the stale-server-plan guard both
suppresses and releases); `web-sdk/react/convert-reloads-user-context.test.tsx`
(a mounted `usePlacement` banner disappears in place and a mounted `useCan` gate
flips denied → granted, with no remount); `e2e/journey.spec.ts` BL-0004 legs (a
real browser: the converted placement leaves the screen with **no** page
refresh, and the optimistic overlay does not outrank the host's declaration).

**Ports.** No change. The Python and Rust SDKs are synchronous-with-config and
have no mounted surfaces to notify; they expose no `convert()` and no
UserContext-reload API, so there is no port-side behaviour to match. The
decision-level contract they do share — a context carrying the new plan yields
decisions for that plan — is unchanged, so no parity fixture moves.

---
## 0.11.5

### `registerSurfaceSlot()` no longer writes to the control plane (BL-0197)

**What changed.** Outside `local_only`, `registerSurfaceSlot()` used to mirror
every slot to the server: `upsertSurfaceSlot()` PUT a legacy surface-slot body
(`{name, slug, slot_type, status, targeting_rules, content, priority,
metadata}`) to `/api/placements/<slot id>`, then POSTed it to `/api/placements`
on the 404. `/api/placements` is RevTurbine's **authored-config** CRUD; it
validates against `PlacementSchema`, which requires `handle` and `category`, so
that body could only ever be rejected. In production every non-`local_only`
slot registration failed with `surface_slot_create_failed:422` and the React
runtime turned the rejection into a `slot_error`
(`dogfood_event_explorer`, 2026-09-24 18:36 UTC, request
`030ccf51-d74b-4d55-bf4e-2a929a4ab297`).

The write was also wrong in principle. On a same-origin integration the
signed-in user's session cookie authenticates the request, so a body the route
*did* accept would have created a draft placement in the tenant's Playbook just
from loading a gated page. Only the 422 prevented that.

`registerSurfaceSlot()` is now **client-local**: it records the slot in the
in-process registry and resolves, with no network write of any kind. A write
happens only when you configure `endpointOverrides.surfaceSlots` (or
`custom_endpoints.surfaceSlots`) to point at a slot-inventory service you run —
the same shape `persistPlacementTypes()` already uses. There is **no fallback
to `/api/placements`** under any configuration.

Nothing is lost by removing it. Surface-slot discovery is **ingestion-driven**:
the SDK already emits `slot_evaluated` / `slot_filled` / `slot_empty` /
`slot_suppressed` / `slot_error` and the `placement_*` lifecycle through
`/api/track`, carrying `surface_slot_id`, `slot_name`, `template_ids`,
`surface_type`, `category`, `decision_source` and `reason_codes`, and the
pipeline derives discovered slots from that telemetry. `SurfaceSlotSchema` is a
runtime-source (DISCOVERED) schema with `first_seen` / `last_seen` — it was
never meant to be written by a browser.

**Landed in.** `0.11.5` (BL-0197).

**Fail-closed in.** `0.11.5` — same version. The removed path had no silent
mode: before this release it threw `surface_slot_create_failed:<status>` on
every default-transport registration, so there is no window where the old
behaviour was quietly tolerated. An integration that genuinely relied on the
write must set `endpointOverrides.surfaceSlots`; one that did not was already
seeing `slot_error`.

**Proving test.** `web-sdk/surface-slot-registration-no-write.test.ts` — the
default transport performs zero writes (fetch spy, no `/api/placements` call)
and resolves even when the route replays the production 404/422; the override
path still PUTs, and falls back to POST on the override base, never on
`/api/placements`. `e2e/journey.transport.spec.ts` no longer stubs
`/api/placements` with a 200 (the stub that hid this): it records and aborts,
and `assertNoPlacementWrites()` fails the test if anything calls it.

**Ports.** No change — the Python and Rust SDKs never had a slot-registration
write.

---
## 0.11.4

### The treatment-interaction wire record now carries `rule_handle` (BL-0200)

**What changed.** `flushInteractionQueue`'s projection onto
`POST /api/events/interactions` now includes `rule_handle`, taken from the same
`ruleHandle` on `RevTurbineTreatmentInteractionInput` that 0.11.3 began stamping
on the `placement_interaction` clickstream event.

0.11.3 deliberately kept it off this record, and #530 asserted the omission with
a "never reaches the treatment-interaction wire record" test. The reasoning was
that the clickstream carries payload fields inside a JSON column — readable the
moment a producer sends them — while this record is column-shaped
(`placement_presentations`) and a new key needed a datasource migration.

The migration has since landed (revturbine-web ledger 015 added
`placement_exposure_attribution.rule_handle`), and the field is now declared on
`TreatmentInteractionInputSchema` (`revturbine-scaffold#394`, published as
`@revt-eng/*` v0.1.342). Sending it lets the app record the rule an exposure was
**decided by**, on the base exposure row, instead of waiting for the attribution
worker to reconstruct one from the clickstream when a conversion lands — which
is what makes presentation-grain analytics cuts per rule honest rather than
computed over the converted subset.

**Nothing to change in your integration.** `ruleHandle` was already public and
already populated by every `PlacementController` path; this only widens where the
value is sent. Spread, not set: the key is **absent** when no decision was in
scope. The contract accepts an explicit `null` for "a rule was selected and none
matched", but the SDK cannot distinguish that from "no decision in scope" —
`PlacementOutput.rule_id` is simply missing in both — so it asserts neither.

**No `@public` surface moved**, hence a patch release.

## 0.11.3

### `placement_interaction` now carries `rule_handle` (BL-0182)

**What changed.** #527 (BL-0062) stamped `rule_handle` at every verdict emit
site by reading `decision.output.rule_id`, but `placement_interaction` is not
a lifecycle event and does not spread `placementLifecycleBase` — its
placement keys are all optional, because a bare `trackTreatmentInteraction`
caller may supply none of them — so the click between exposure and outcome
was the one step of the funnel with no rule key. That is the step
click-through and CTR are computed over: the funnel was sliceable by rule at
both ends and not in the middle.

Five emit sites now reach the same stamped payload: `trackTreatmentInteraction`
(the projection itself), `PlacementController.trackInteraction`
(dismiss / remind_me_later / cta_clicked / cta_completed — and therefore every
React hook and `useSurfaceSlot` / `FixedSurfaceSlot` click handler built on
it), `PlacementController.fireImpression`, `trackOutputInteraction`
(output-addressed `convert()` / `dismiss()` / `snooze()`), and the
server-action `trackResult` resolver.

Spread, not set: `rule_handle` is **absent** when no decision was in scope
(a bare `trackTreatmentInteraction` call with no placement context), and
`null` on the wire means "a rule was selected and none matched" — conflating
the two would poison the slice's coverage numbers. The unknown-output branch
of `trackOutputInteraction` stamps nothing on purpose: no decision from this
SDK produced that output, so there is no rule to name.

Companion to `revturbine-scaffold#391`, which added `rule_handle` to the
`placement_interaction` payload contract and `ruleHandle` to
`RevTurbineTreatmentInteractionInput` (published as `@revt-eng/*` v0.1.339,
pinned in this release).

**No wire-shape change beyond the new optional field.** `rule_handle` is
optional-and-nullable on the schema side (#391), which keeps every
already-deployed SDK out of `quarantineVerdict`. `@public` signatures are
unchanged (`web-sdk/generated/public-api.json` untouched) and
`flushInteractionQueue` still maps the treatment-interaction record field by
field, so `ruleHandle` never reaches a customer webhook.

**Python and Rust are unaffected.** Neither port emits events.

**Landed in** `0.11.3` (BL-0182, #530).

**Fail-closed in** not applicable — additive field, nothing old is rejected.

**Proving test:** `web-sdk/customer-side-canonical-interaction.test.ts`.

---

### A gate no longer paywalls forever when it loses the cold-start config race (BL-0179)

**What changed.** BL-0177 (below) split `config_unavailable` into a transient and
a terminal state for **placements** and left `checkEntitlement` on the old
behaviour. So the same cold-start race denied entitlements instead: while the
Playbook load was in flight, `checkEntitlement` — and therefore `can()`,
`gate()`, `useCan`, `useEntitlement` and `useGatedAction` — returned the
fail-closed deny with reason `config_unavailable`, which is indistinguishable
from a rule denial. A gate mounted before config resolution rendered its paywall
and never re-evaluated, hiding a feature the user had paid for.

The entitlement path now takes the same two-state split:

| state | when | behaviour |
|---|---|---|
| **transient** | a Playbook load is in flight (`getPlaybookLoadState() === 'loading'`) | `checkEntitlement` waits for it (bounded, 4s) and re-evaluates. If the load outruns that bound, `EntitlementGate` **parks** the deny instead of publishing it — `result` stays `null`, `denied` stays `false`, `isLoading` stays `true`, and **no** `gate_evaluated` is emitted — then re-checks when the load settles, at most twice per cycle. |
| **terminal** | no config provider is configured, or the load settled without a config | unchanged: fail-CLOSED deny, reason `config_unavailable` in Server mode / `entitlement_not_in_playbook` in local mode, with its `resolution_failure` diagnostic and exactly one `gate_evaluated` carrying the verdict (and its `rule_handle`). |

The emission rule is the one worth stating plainly: **exactly one
`gate_evaluated` per settled verdict, and none for the transient state** — a
lost race is not an evaluation and must not enter the gate funnel as a denial.

**No API, wire or reason-code change.** `@public` signatures are unchanged
(`web-sdk/generated/public-api.json` is untouched), both reason codes keep their
meanings, and `tests/reason-contract.json` is unchanged. A `limited`-but-allowed
result is untouched; the fail-closed contract for terminal unavailability is
untouched.

**Python and Rust are unaffected by design**, for the same reason as BL-0177:
both take the Playbook as a required constructor argument, do no I/O, and have no
not-yet-loaded window.

**Landed in.** `0.11.3` (BL-0179, #529).

**Fail-closed in.** Not applicable — terminal behaviour is unchanged; only the
transient race is now absorbed.

**Proving test.** `web-sdk/react/useCan.config-race.test.tsx` (a gate mounted
mid-race ends on the rule's verdict, allow and deny) and
`web-sdk/entitlement-config-race.test.ts` (both states, the emission rule, and
the bounded post-bound retry for `PlacementController` and `EntitlementGate`,
reached by injecting a `0` wait bound rather than with fake timers).

---

### A slot no longer paints its fallback forever when it loses the cold-start config race (BL-0177)

**What changed.** `getPlacementDecision` returns `config_unavailable` when the
Playbook has not arrived, uncached, specifically so a retry can succeed — but
nothing retried. `useSurfaceSlot` / `FixedSurfaceSlot` decide once per mount, so
on a cold `revturbine_server` load, whenever the first decision beat the two-hop
bootstrap → `/api/sdk/config` chain, the slot rendered its `fallback`
permanently and every integration had to hand-roll a retry.

`config_unavailable` now has two distinct states and the SDK handles each:

| state | when | behaviour |
|---|---|---|
| **transient** | a Playbook load is in flight | `getPlacementDecision` waits for it (bounded, 4s) and re-resolves. If the load outruns that bound, `PlacementController` re-decides when it settles — at most twice per load cycle. The slot stays in `isLoading` meanwhile and emits **no** `placement_resolved` / `slot_empty`: a lost race is not a resolution and must not enter the funnel as one. |
| **terminal** | no config provider is configured, or the load settled without a config | unchanged from before: the decision is `config_unavailable`, `visible: false`, uncached, with the resolution-failure diagnostic and the lifecycle + slot events. Bounded retries mean it settles rather than spinning. |

**No API, wire or reason-code change.** `config_unavailable` is still the reason
code, the decision shape is untouched, and `tests/reason-contract.json` is
unchanged. Customer code that already hand-rolls a retry keeps working — it is
now redundant, not wrong.

**Python and Rust are unaffected by design.** Both ports take the Playbook as a
required constructor argument and raise on a missing or malformed one
(`server-python/src/revturbine/sdk.py` `__init__`, `server-rust/src/sdk.rs`
`new`), perform no I/O, and never emit `config_unavailable` — there is no
not-yet-loaded window to retry. This is a browser/hosted-mode state only.

**Landed in.** `0.11.3` (BL-0177, #528).

**Fail-closed in.** Not applicable — the terminal behaviour is unchanged; only
the transient race is now absorbed.

**Proving test.** `web-sdk/placements/FixedSurfaceSlot.config-race.test.tsx`
(both states), plus `e2e/journey.transport.spec.ts`, whose two hand-rolled retry
loops were deleted — a retry loop reappearing there is the regression signal.

---

## 0.11.1

### The generated schema *types* gained their `Playbook*` names (BL-0165)

**What changed.** `0.11.0` renamed every option, keyword and method that carries a
Playbook. It did not rename the **generated type identifiers**, which come from
scaffold and are vendored here — so a `0.11.0` integration still had to import
`ExportedConfigSegmentsItem` to name a segment. Those types now have `Playbook*`
spellings too.

| deprecated | canonical |
|---|---|
| `ExportedConfigSegmentsItem` | `PlaybookSegmentsItem` |
| `ExportedConfigSegmentsItemPredicatesItem` | `PlaybookSegmentsItemPredicatesItem` |
| `ExportedConfigPlacementItem` | `PlaybookPlacementItem` |
| `ExportedConfigUiPathActionType` | `PlaybookUiPathActionType` |
| `ExportedConfig` | `Playbook` (already shipped in `0.11.0`) |

**This renames nothing on the wire.** The names are generated from exported keys
of scaffold's Zod barrel: both spellings resolve to the **same schema object**, so
no payload field, default or validation rule differs between them, and the OpenAPI
component names are unchanged (they come from `.meta({ id })` on the underlying
schemas, not from the key). A Playbook written by an older SDK parses byte-for-byte
identically. Scaffold's payload contract — `bundle_schema_version` /
`bundle_min_readable_schema_version` — is untouched, so there is no minimum-reader
floor to raise.

**The aliases are duplicate definitions, not type aliases.** Scaffold's generators
emit one full TS type, Pydantic model and serde struct per barrel key rather than an
alias, so in Python (`revturbine.types`) and Rust (`revturbine::types`) the old
names remain as their own complete models/structs, generated from the same schema.
No hand-written shim exists in either port, and none is wanted: it would collide
with the generated definition. In TypeScript the `core` barrel re-exports the old
pair with `@deprecated` TSDoc.

Requires `@revt-eng/schema` / `@revt-eng/core` ≥ 0.1.335, which added the
`Playbook*` keys upstream (scaffold #387).

Ruling: Kent, 2026-09-23 (BL-0156 — `ExportedConfig` naming deprecated, Playbook
canonical).

**Landed in** `0.11.1` (additive — every old name still resolves).
**Fail-closed in** `0.13.0` (moved from `0.12.0`, Kent 2026-10-20), when BL-0167 removes the `ExportedConfig*` keys from
scaffold's barrel and the generated definitions disappear from the vendored types
along with them. That is the same window as the `0.11.0` option/method aliases, so
an integration has one removal to absorb, not two.

**Proving test:** scaffold's `src/core/zod/playbook-generated-names.test.ts` (each
`Playbook*` key is the same object as its `RevTurbineConfig*` and `ExportedConfig*`
counterparts; a legacy `export-config.json` payload parses to an equal result
through both spellings of the config schema), plus this repo's
`scripts/check-vendored-types.mjs` (the vendored py/rs copies agree with the pin).

**Public-API snapshot: unchanged.** `pnpm check:public-api` still reports the same
**62** `@public` exports and `web-sdk/generated/public-api.json` is byte-identical,
because the `core` barrel's type re-exports carry no `@public` tag. Recorded here
rather than left implicit: a rename touching the SDK's type vocabulary that moves
*no* snapshot entry is worth stating, so a reader does not go looking for the diff.
No existing export's signature changed and none was removed.

## 0.11.0

### `Playbook` is the canonical name for every option that carries one (BL-0156)

**What changed.** `ExportedConfig` is dead vocabulary. Plan 118 renamed the
domain object to **Playbook** and plan 104 renamed the schema type to
`RevTurbineConfig`, but the *option*, *keyword* and *method* names that carry a
Playbook around the SDK still spelled it `exportedConfig` / `exported_config`.
Every one of them now has a `Playbook`-named counterpart; every old name stays
as a deprecated alias that still works.

TypeScript:

| deprecated | canonical |
|---|---|
| `localRuntime.exportedConfig` | `localRuntime.playbook` (already shipped; see below) |
| `localRuntime.resolvers.resolveExportedConfig` | `localRuntime.resolvers.resolvePlaybook` |
| `configProvider.getExportedConfig()` | `configProvider.getPlaybook()` |
| `sdk.getExportedConfig()` | `sdk.getPlaybook()` |
| `getPolicy().exportedConfigVersion` | `getPolicy().playbookVersion` |
| `BrowserRuntimeOptions.exportedConfig` | `BrowserRuntimeOptions.playbook` |
| `LocalEvaluationServerOptions.exportedConfig` | `LocalEvaluationServerOptions.playbook` |
| `ExportedConfigProvider` (type) | `RevTurbineConfigProvider`, also exported as `PlaybookProvider` |
| `ExportedConfig` (type) | `Playbook` |

Python: `RevTurbineCustomerSdk(exported_config=…)`, `LocalRuntime(exported_config=…)`,
`LocalRuntime.get_exported_config()`, `create_static_placement_resolver(exported_config=…)`,
`derive_local_entitlement_from_configured_rules(exported_config=…)`,
`configured_plan_name_from_exported_config`, `parse_exported_config_or_throw` and
`static.ExportedConfig` all gained `playbook`-spelled counterparts.

Rust: `configured_plan_name_from_exported_config` is now
`configured_plan_name_from_playbook`, with the old name kept as the crate's
first `#[deprecated]` item. Rust has no keyword arguments, so nothing else in
that port was a caller-visible name.

`RevTurbineConfigProvider`'s two accessors are both OPTIONAL on the interface so
that an existing `implements RevTurbineConfigProvider` clause keeps compiling;
the `configProvider` option intersects it with a union that still requires
exactly one of them, so a provider implementing neither is a compile error where
it is passed.

Reading a deprecated name logs **one** development-build warning per runtime
(one `DeprecationWarning` per process on Python) naming the canonical
replacement — one flag for every alias, so an integration still spelling several
of them gets a single line, not a wall. Production builds are silent. Requires
`@revt-eng/core` ≥ 0.1.331, which made the same rename upstream (scaffold #380).

Ruling: Kent, 2026-09-23 (BL-0156).

**Landed in** `0.11.0`. **Fail-closed in** `0.13.0` (moved from `0.12.0`, Kent 2026-10-20) for the `ExportedConfig`
aliases — until then every old name works and warns once.

**Proving test:** `web-sdk/playbook-option.test.ts` (canonical never warns, the
alias still resolves, one warning across three read sites, both spellings reach
the same Playbook at every public read site),
`server-python/tests/test_playbook_option.py` (the same contract plus
`get_exported_config()`), and `server-rust/src/user_context.rs`
`playbook_rename_tests` (the alias returns exactly what the canonical returns).

### `localRuntime.playbook` is the canonical local-mode config key

**What changed.** The record this file owed and never carried: `localRuntime.playbook`
shipped earlier as the canonical spelling of `localRuntime.exportedConfig`, with
`resolveLocalPlaybook()` as the single resolver deciding precedence, but no
changelog entry was ever written for it — so an integration could not date the
change. It is recorded here rather than back-dated, because the version it
landed in is not the version this entry appears in and pretending otherwise is
exactly the confusion the "Landed in" / "Fail-closed in" split exists to
prevent. As of `0.11.0` the alias also warns once (it did not before).

**Landed in** a release before `0.11.0` (additive; the alias never stopped
working). **Fail-closed in** `0.13.0` (moved from `0.12.0`, Kent 2026-10-20), with the rest of the `ExportedConfig`
aliases.

**Proving test:** `web-sdk/playbook-option.test.ts` — `resolveLocalPlaybook`
accepts either key, prefers `playbook`, and warns only for the alias.

### `publicKey` is the only browser credential; `ingestPublicKey` is gone (BL-0113)

**What changed.** `0.10.0` made `publicKey` the browser credential and kept
`apiKey` and `ingestPublicKey` working as aliases "for one minor". This is that
minor:

- **`ingestPublicKey` is removed from `RevTurbineInitOptions`.** Passing it is
  now a **type error**, including when the options are built in a variable
  (`ExactInitOptions` rejects it there too).
- **`apiKey` is no longer read as a browser credential.** It still exists, and
  still means exactly one thing: the secret **server key**, for
  `@revturbine/sdk/server` and for the headless SDK on a backend. A browser init
  that supplies only `apiKey` now resolves **no** browser credential and fails
  at init, instead of silently sending a server key as the bearer.

`resolveBrowserPublicKey()` reads `publicKey` and nothing else, and
`resetBrowserKeyAliasWarning()` is gone with the warning it reset. Keyless
local-only init is unchanged, and the plan 95 anonymous `sdk_init` beacon now
keys off `publicKey` alone.

Ruling: Kent, 2026-09-23 (BL-0113), closing the window plan 257 opened.

**Landed in** `0.11.0`. **Fail-closed in** `0.11.0` — the same release. This IS
the fail-closed half of the `0.10.0` entry below; there is no further tolerance
window.

**Proving test:** `web-sdk/public-key-option.test.ts` (`publicKey` is the bearer
on ingest and every control-plane fetch; `apiKey` resolves nothing; nothing
warns), `web-sdk/customer-side-ingest.test.ts` (the bearer no longer carries the
server key), and `web-sdk/init-options-exactness.test-d.ts` (`ingestPublicKey`
is a type error inline AND in a variable — if the key is ever re-added, `tsc`
fails on the unused `@ts-expect-error`).

---

## 0.10.10

### Trial tokens now reach placement content, not only `getPersonalizationTokens()` (BL-0169)

**What changed.** A placement whose copy authors `{{trial_days_remaining}}` or
`{{trial_days_total}}` now renders the live values. Content interpolation sources
its token map from the **output content itself**, so a provider-derived token
only reaches the copy if the resolver writes it onto that content first. The
usage lane always did (`usage_current`, `usage_limit`, `usage_percent`,
`usage_remaining`, `reset_date`); the trial lane never did, so a `trial_ending`
body reading `"{{trial_days_remaining}} days left"` shipped the literal
`{{trial_days_remaining}}` to the end user — on every port. The two names were
derived for `getPersonalizationTokens()` all along, which is why the gap survived:
a host that read the token map saw the right numbers and a host that authored the
token into copy did not.

| | before | now |
|---|---|---|
| `getPersonalizationTokens().trial_days_remaining` | live value | live value (unchanged) |
| content `{{trial_days_remaining}}` / `{{trial_days_total}}` | literal `{{…}}` | live value |
| `outputContent.trial_days_remaining` / `_total` | absent | written when the plan provider carries a finite number |

Identical on all three ports (`ts:local-resolver.ts`,
`py:core/placements/local_resolver.py`, `rs:placements/static_resolver.rs`): the
same two token names, a `Number.isFinite` guard, provider state winning over an
authored content value of the same key, and the value passed through **without
widening** — `day_number` 7 + `days_remaining` 3 is `trial_days_total` `10`, never
`10.0` (BL-0155).

**Who this reaches.** Any host whose placement copy authors either token. Copy
that hard-coded one of those keys as a decorative literal now has it overwritten
by live state — the same precedence the usage lane and
`derivePlacementPersonalizationTokens` have always had. `{{trial_plan_name}}` and
`{{trial_features_used}}` remain **not yet wired** by the placement-studio-ui
spec's own note and are untouched.

**Landed in.** `0.10.10`.

**Fail-closed in.** `0.10.10` — absence still leaves the raw token standing
rather than rendering `0`, so a host with no trial provider state sees exactly
what it saw before.

**Proving test.** Parity scenario `trial_tokens_in_content` under
`"normalize": "preserve-representation"` (byte-locked ts ≡ py ≡ rs), plus
`py:tests/placements/test_local_resolver.py` and `rs:tests/static_resolver.rs`
`trial_tokens_are_injected_from_plan_provider_state` and its two neighbours,
mirroring the scaffold-side `local-resolver.test.ts` cases. Needs
`@revt-eng/core` 0.1.331 or later (scaffold #382) for the TS half; this release
pins 0.1.332.

---

## 0.10.9

### The trial-status overlay no longer changes a number's type (BL-0155)

**What changed.** The `UserTrialStatus` → `trial_*` PlanProviderState overlay now
passes each numeric field through on every port, instead of two ports widening
it to a float. The canonical behaviour is the TS SDK's
`synthesizeProviderContext` (`web-sdk/customer-side.ts`, the `planTrialFields`
block), which spreads every `UserTrialStatus` member verbatim: an integer
`progress_percent` stays an integer on the provider state, and
`trial_days_total` is `day_number + days_remaining` in the inputs' own kind, so
`7 + 3` is `14`. The two server ports diverged from it:

| field | Python before | Rust before | all three now |
|---|---|---|---|
| `progress_percent` → `trial_progress_percent` | `float(v)` | verbatim | verbatim |
| `days_remaining` → `trial_days_remaining` | `float(v)` | verbatim | verbatim |
| `usage_consumed` → `trial_usage_consumed` | `float(v)` | verbatim | verbatim |
| `usage_limit` → `trial_usage_limit` | `float(v)` | verbatim | verbatim |
| `in_trial` → `trial_active` | `bool(v)` | verbatim | verbatim |
| derived `trial_days_total` | `float(a) + float(b)` | `f64` sum | `int + int` → `int`; any fractional half → float |

**Who this reaches.** Only a host that reads the provider state it built —
`revturbine::overlay_trial_status_on_plan_provider` on Rust, or the merged
`PlanProviderState` on Python — and cares whether it holds `70` or `70.0`
(serializing it, comparing it to an integer, or logging it). No decision
changes: every reader in the trial-gating layer widens on read, which is exactly
why the divergence survived. A non-numeric `day_number`/`days_remaining` half
now derives no total on Python instead of raising, matching Rust's existing
numeric guard.

**Landed in.** `0.10.9`.

**Fail-closed in.** `0.10.9` — there was no tolerated-old-shape window; the
representation simply changes.

**Proving test.**
`server-python/tests/test_trial_overlay_upsert.py::test_overlay_preserves_integer_numeric_representation`
and `server-rust/src/sdk.rs::overlay_preserves_integer_numeric_representation`
— both assert the *type*, not just the value, because `100 == 100.0` in Python.
Scenario `trial_overlay_integer_fields` locks that the three ports still decide
identically from an all-integer trial status.

> **Correction, 2026-09-23 (BL-0158, harness-only — no release).** This entry
> originally said the parity corpus *cannot* see this class of divergence,
> because `tests/parity/normalize.*` rule 4 collapses integral floats by design
> and nothing in the corpus returned the overlaid provider state. Both halves
> are now closed and the sentence no longer holds:
> `trial_overlay_integer_fields` drives `resolveProviders` (already shipped on
> all three runtimes) under a new per-scenario
> `"normalize": "preserve-representation"` flag that turns the collapse off, so
> `14` and `14.0` are different bytes and the cross-language byte-diff fails on
> a widened field. No public API changed; the harness gained the ability to see
> provider state.

---

## 0.10.8

### `{{recommended_plan_name}}` and `{{plan_name}}` no longer reach end users as raw tokens (BL-0121)

**What changed.** The placement-decision lane now substitutes the five tokens
the SDK resolves from the Playbook — `plan_name`, `plan_price`,
`upgrade_plan_price`, `recommended_plan_handle`, `recommended_plan_name` —
into `RevTurbinePlacementDecision.content` (and the mirrored
`decision.output.content`). It previously substituted `plan_price` and
`upgrade_plan_price` only.

`recommended_plan_handle` / `recommended_plan_name` were already derived, by
the parity-locked `resolveRecommendedPlanTokens` dispatch, and already readable
via `getPersonalizationTokens()`. Nothing wrote them into rendered content, so
a placement authored with `"Upgrade to {{recommended_plan_name}}"` shipped the
literal braces to the end user. Observed on the CybeDefend demo, 2026-09-22.

Two properties of the substitution are deliberate:

| input | result |
|---|---|
| a token the SDK owns but cannot resolve (top-of-ladder user has no next plan) | empty string — the spec's documented empty-token convention |
| a token the SDK does not own (`{{usage_percent}}`, an app-defined token) | left verbatim, so the React render lane still resolves it |

`plan_name` resolves through the plan's `unique_handle`, the matching identity
— the lookup used to be handed the plan *object*, which by design resolves
nothing, so `{{plan_name}}` rendered raw for every user identified by
`plan_handle`.

**Landed in.** `0.10.8`.

**Not fixed here.** `{{upgrade_plan_price}}` still renders the ANNUAL amount
for a plan that has both an annual and a monthly variation. Variation
preference keys off the user's billing cadence, but no supported input carries
it (`billing_period` is absent from `UserContextSchema` and from the recognized
`identify()` / `update()` keys), so selection falls through to the
alphabetically-first variation and `<plan>_annual` always wins. Closing it
needs a schema field for the cadence and a contract for which period the token
reflects when the cadence is unknown; both are open on BL-0121.

**Proving test.** `web-sdk/customer-side-upgrade-tokens.test.ts`.

---

## 0.10.7

### The Python and Rust ports stop filtering payloads on `status` (BL-0151)

**What changed.** Payload `status` is no longer a runtime predicate in any port.
Python and Rust required `status == "active"` on a placement payload before it
could become a candidate, and read a `status` off each content-linked studio
payload before overlaying its copy. Both now ignore it, matching the TypeScript
port, which never gated on it.

| | Before | After |
|---|---|---|
| Placement payload candidacy (Python, Rust) | required `status == "active"` | every payload, status ignored |
| Content-linked copy overlay (Python, Rust) | required the studio payload's `status` to read `active` | always overlaid |
| TypeScript | already ignored `status` | unchanged |

**Why it mattered.** `status` is not a field of the exported Playbook.
`RevTurbineConfigStudioPayload` and `RevTurbineConfigPlacementPayloadItem` carry
no `status` key, unknown keys are stripped on parse, and the published JSON
Schema is `additionalProperties: false` — because runtime status is *derived*
control-plane side and the stored column was dropped. So `status == "active"` was
false for **every** payload of a real Playbook: the Python and Rust resolvers
indexed no candidates at all and returned `placement_not_found`, and their
content-lookup adapters dropped every content-linked payload, keeping the inline
copy where TypeScript overlaid the linked block. A config whose first payload
carried a stray authored `status` also decided differently across ports.

The cross-language parity gate could not see any of this: the only fixtures
reaching these paths hand-write `status` on each payload — a key the schema would
strip — so the ports were compared on a shape no Playbook has.

**Landed in.** 0.10.7 (`server-python`, `server-rust`). No `@revt-eng/core`
change rides with it: TypeScript was already correct, so there is no scaffold
release and no pin bump.

**Fail-closed in.** n/a — this release removes a fail-*closed* filter. Python and
Rust consumers on a real Playbook go from no decision to the decision
TypeScript has always returned.

**Proving test.** `tests/parity/fixtures/payload_status_filter.json` — two lanes:
a stray authored `status` that disagrees with drag order (payload 1 `draft`,
payload 2 `active`; payload 1 must still win), and the real wire shape with no
`status` anywhere plus a content-linked overlay. Mutation-checked by reinstating
the Python filter, which diverges on the first call. Plus
`server-python/tests/placements/test_local_resolver.py`,
`test_json_content_provider.py` and `server-rust/tests/static_resolver.rs`, each
covering both the stray-value and the no-key case.

**Who is affected.** Every `revturbine` (PyPI) and `revturbine` (crates.io)
consumer resolving placements from a schema-valid exported Playbook — that is,
one produced by the control plane rather than hand-written with a `status` field.
Those integrations were receiving no placement decisions at all.

---

## 0.10.6

### The trial-status PlanProvider overlay ships in the Rust crate (BL-0153)

**What changed.** `revturbine::overlay_trial_status_on_plan_provider` is a new
public function on the Rust crate: it maps a runtime `UserTrialStatus` onto the
`trial_*` fields of a resolved PlanProviderState, the fields the placement
resolver's `trial_progress` / `trial_ending` / `trial_ended` /
`trial_converted` gates and milestone supersession read. Python has always done
this inside its shipped package
(`revturbine.sdk._overlay_trial_status_on_plan_provider`); on Rust the mapping
existed only as a private helper the facade used, so a host that assembles its
own provider context — including this repo's own parity runner — had to
re-implement it. Additive: no existing signature changed.

Porting Python's mapping faithfully corrected two Rust-only divergences in the
overlay the facade applies:

| `UserTrialStatus` field | Rust before | Rust now (= TS/Python) |
|---|---|---|
| `day_number` + `days_remaining` | not derived | `trial_days_total = day_number + days_remaining`, only when both are present |
| `day_number` | written to `trial_day_number` | not written — no provider-state field reads it |
| `usage_entitlement_handle` | dropped | `trial_usage_entitlement_handle` |

`trial_days_total` is the input to the time-mode progress fallback in
`placements::trial_gating`, so before this the fallback could never fire on the
Rust port.

**Landed in.** `0.10.6`.

**Fail-closed in.** `0.10.6` — the parity facade-presence gate
(`tests/parity/facade-surface.json`) no longer allow-lists a runner-local
overlay, so a future re-implementation harness-side fails the gate.

**Proving test.** `server-rust/src/sdk.rs` `overlay_maps_every_canonical_trial_field`,
`trial_days_total_requires_both_halves`, `overlay_does_not_clobber_base_state_with_null`
(mirroring `server-python/tests/test_trial_overlay_upsert.py`), plus the
`trial_ending_days_before_end`, `trial_ended_post_expiry` and
`trial_progress_milestone_supersession` parity fixtures.

---

## 0.10.5

### Trial-only local integrations get provider context (BL-0120)

**What changed.** `synthesizeProviderContext()` — the fallback that builds
`DomainProvider` state from `userContext` when no explicit domain provider is
registered — dropped an integration's trial data whenever no commercial
`plan` / `plan_handle` was also present. An app supplying **only**
`initialData.trialStatus` (or `setTrialInstances()` / `setTrialStatus()` with
no plan) got no provider context at all: `providers.plan` came back
`undefined`, so `{{trial_days_remaining}}` (and every other `trial*` token
`derivePlacementPersonalizationTokens` derives from `providers.plan`) stayed
raw, unresolved, in placement copy. Reported against the CybeDefend demo
(SDK 0.7.13): a `trial_ending` placement with `in_trial: true,
days_remaining: 3` left `{{trial_days_remaining}}` literal in the rendered
body.

Two omissions, same root cause — trial was never checked alongside
`plan` / `plan_handle` / `usage` / `tiers` / `experiments`:

- the early-return guard (`if (!plan && !planHandle && !usage && !hasTiers
  && !hasExperiments) return undefined;`) treated a trial-only integration as
  having no signal whatsoever;
- even past that guard, the returned `plan` key itself was gated on
  `plan || planHandle` — so the trial fields (`trialActive`,
  `trialDaysRemaining`, etc.) it computed were still discarded for a
  plan-less trial.

Both gates now also check `hasTrial` (an explicit trial signal — the default
untouched `{ in_trial: false }` sentinel does not count, so the omitted-signal
short-circuit is otherwise unchanged for integrations that supply nothing at
all). `usage`-only, `tiers`-only, and `experiments`-only integrations already
threaded through correctly before this change; trial was the only signal
missing from both checks.

No public API change — `synthesizeProviderContext` is private, and the fix is
additive: a plan-less trial integration now gets a `providers.plan` it never
got before, with an empty `currentPlanHandle: ''` (no plan name/handle was
ever supplied to derive one from).

**Landed in** `0.10.5`. **Fail-closed in** n/a — a previously-dropped signal
is now included; nothing that resolved before stops resolving.

**Proving test:** `web-sdk/customer-side-trial-token-signal.test.ts` — a
trial-only local integration now gets a non-empty provider context with
`trialActive`/`trialDaysRemaining` set, and feeding those through
`derivePlacementPersonalizationTokens` + `resolveContent` renders
`{{trial_days_remaining}}` as `"3"` instead of leaving it literal. Includes
the positive control (trial + plan together — unchanged), the negative
control (no trial data at all — the token stays absent, never coerced to
`"0"`), and a sibling check confirming usage-only integrations were already
unaffected by the guard.

---

## 0.10.4

### Every payload is a selection candidate, not just the first (BL-0122)

**What changed.** A placement's payloads are now *all* candidates on both
selection paths, in all three ports. Previously each port considered exactly one
payload per placement — TypeScript took `payloads[0]`, Python and Rust the first
payload with `status == "active"` — so payloads 2+ were never candidates and
their `target.segment_chips` could not be evaluated at all.

| | Before | After |
|---|---|---|
| Candidacy | one payload per placement | every payload (Python/Rust: every `active` payload) |
| `target.segment_chips` on payloads 2+ | never evaluated | evaluated per payload |
| Drag precedence | a pre-filter — it chose the only candidate | a tiebreaker among the payloads the user **matches** |
| Direct lookup by name/id | mapped a name to one payload | maps a name to every payload, gated individually, first eligible wins |

The contract this restores is
[`placement-prioritization.md`](https://github.com/revt-eng/revturbine-devkit/blob/main/docs/specs/scaffold/placement-prioritization.md)
§1 stage 3 — "Targeting — the user's plan and segment match **a payload**" — with
§4 and Appendix D scoping drag precedence to payloads that are equally eligible.

**Why it mattered.** A placement holding an admin payload and a member payload
gave every member either the admin copy (when payload 1 was unchipped) or
nothing at all (when payload 1 was chipped to admins). An integration hit the
second shape on 0.7.13 and concluded config-driven segmentation was inert. Plan
233 TASK-7 had already made the chip predicate real — but the predicate was only
ever asked about one payload.

**Landed in.** 0.10.4 (all three ports, plus `@revt-eng/core` 0.1.326).

**Fail-closed in.** 0.10.4 — the same release. There is no tolerance window:
a user who matches no payload now receives `visible: false` with
`segment_target_mismatch` rather than payload 1's content.

**Proving test.** `tests/parity/fixtures/segment_chip_payload_selection.json`
(cross-language), plus `local-resolver-payload-selection.test.ts`,
`server-python/tests/placements/test_payload_selection.py` and
`server-rust/tests/payload_selection.rs` — each exercising **both** the slot and
the direct-lookup path, because gating one and not the other is exactly the back
door plans 138 and 233 each had to close.

**Who is affected.** Any Playbook authoring more than one payload on a
placement where payload 1 is not the payload a given user matches. Those users
now see the payload their chips select — which is the fix, and is a live
behaviour change for such configs. Single-payload placements are unaffected.

---

## 0.10.3

### The Rust port gains the decision surfaces Python already shipped (BL-0145)

**What changed.** `RevTurbineCustomerSdk` on the Rust port (`revturbine`,
crates.io) now exposes the same decision surfaces the Python port exposes.
Nothing on the TypeScript or Python side changes; this is a Rust-only,
purely additive release.

| Added | Shape |
|---|---|
| `RevTurbineCustomerSdk::can(handle, context)` | The advertised alias of `check_entitlement`, matching the scaffold SDK function surface (canonical `checkEntitlement`, alias `can`). |
| `RevTurbineCustomerSdk::get_eligible_plans()` | `Vec<EligiblePlan>` — public, segment-eligible plan variations. |
| `RevTurbineCustomerSdk::get_eligible_addons()` | `Vec<EligibleAddon>` — the add-on twin. |
| `RevTurbineCustomerSdk::evaluate_trial_status(instances, now_iso, base_plan_handle, usage_balances)` | `TrialEvaluation`, reading `free_trial_rules` / `reverse_trial_rules` from the constructed Playbook. |
| `revturbine::format_currency_minor_units(amount, currency, locale)` | Free function, because Python exposes it as a module function. |
| `revturbine::plans` | New module carrying the catalog eligibility port and the formatter. |
| `UserContext::segment_ids` | Pre-resolved segment ids the catalog methods match against. |

`UserContext` gains a field but derives `Default`, so existing construction
with `..Default::default()` keeps compiling.

**Why it was invisible.** The cross-language parity gate was green on the
catalog and currency scenarios only because the Rust parity runner
*reimplemented* `eligible_catalog` and `format_currency_minor_units` inline
rather than calling the crate — so the comparison never touched shipped code,
and the crate could lack the capability entirely without a single fixture
going red. The runner now calls `revturbine::plans`, and the inline copies are
deleted; all 102 comparisons stay byte-identical.

---

## 0.10.2

### Local mode resolves placements by slot id (BL-0119)

**What changed.** In `local_only` mode the browser SDK now resolves a placement
request against the Playbook's authored `placement_slots[]` registry.
`getPlacement({ slotId })` — with or without a `componentType` — previously
returned `null` for a slot the Playbook declared, and a controller/`usePlacement`
mount of that slot resolved to `placement_not_found`. Looking the same placement
up by **name** worked, which is what made this look like a config problem rather
than an SDK one.

Two things were missing, and both are now in place:

- **`registerSurfaceSlot()` adopts the declared template.** `surface_template_ids`
  on the registered record is what puts the shared resolver on its slot branch,
  where `trigger.slot_id` is matched. Without it the resolver fell back to direct
  lookup, which is keyed by placement **name**/id and therefore can never match a
  slot id — hence `placement_not_found`. An id passed explicitly at the call site
  still wins; the mounting code knows what it renders.
- **`getPlacement()` falls through to the slot registry.** The local placement
  cache only holds slots a decision has already run through, so a cold lookup
  found nothing and stopped. It now derives the record from `placement_slots`,
  matching on `id` and falling back to `surface_type` when only a component type
  is given — the same derivation scaffold's headless
  `LocalRuntime.slotRecordForConfig` has always performed. Registration on this
  path is local only: reading a placement never writes a surface slot back to the
  control plane.

This closes a browser-versus-headless divergence: the same Playbook decided
differently depending on which runtime read it. No public API change — no
signature moved, and nothing new is asked of the caller. A slot id that no
`placement_slots` entry declares still resolves to `null`, unchanged.

**Landed in** `0.10.2`. **Fail-closed in** n/a — a previously-`null` lookup now
returns the placement the Playbook authored.

**Proving test:** `web-sdk/local-slot-id-lookup.test.ts` — by-slot-id and
by-slot-id-plus-component-type both resolve, the controller path no longer
reports `placement_not_found`, an undeclared slot id still returns `null` and
gains no invented template, an explicit `surfaceTemplateIds` still wins, and the
by-name lookup that always worked keeps working (the positive control).

---

## 0.10.1

### Treatment interactions carry the identified `account_id`

**What changed.** Every treatment interaction the SDK sends to
`/api/events/interactions` — the impression that writes a
`placement_presentations` row, plus dismiss / click / conversion — now carries
`account_id`, taken from the account the integration identified
(`identify(userId, { account_id })` / `setUserContext`). It was never sent at
all, so the ingest route's `account_id ?? user_id` fallback stamped a **user**
id into an **account** column. `placement_presentations.account_id` is a join
key, not a label: `monetization_funnel` matches it against account ids from
`events_clickstream` / `events_billing`, and every experiment summary pipe
reads it when `analysis_unit='account'`. Those joins therefore matched only
where a user id happened to equal an account id — and an account-grain
experiment readout returned the user-grain n while looking perfectly valid.

Two details make it a usable key. The value is PII-redacted **identically to
`/api/track`**, so an email-shaped account id becomes the same hash in
`placement_presentations` and in `events_clickstream` and the funnel actually
joins. And when no account was identified the field is **omitted**, never set
to the user id — the route keeps its own fallback for SDKs that have not
upgraded, but a wrong join key is worse than a missing one.

No public API change: nothing new is asked of the caller, and
`RevTurbineTreatmentInteractionInput` is unchanged. Integrations that already
pass `account_id` to `identify()` get correct account-grain analytics with no
code change; integrations that never identify an account are unaffected on the
wire and see the same route-side fallback as before.

**Landed in** `0.10.1`. **Fail-closed in** n/a — additive; nothing old is
rejected.

**Proving test:** `web-sdk/interaction-wire-contract.test.ts` — "the account
identity the analytics joins key on": the identified account reaches the wire
distinct from `user_id`, an unidentified one is omitted rather than copied from
`user_id`, an email-shaped account id matches the `/api/track` lane
byte-for-byte, and a re-queued batch keeps the account that was acting when
each interaction happened.

---

## 0.10.0

### `publicKey` is the browser credential; `apiKey` is the server key

**What changed.** The browser init option for the ingest (public) key is
`publicKey` — on `initRevTurbine`, `<RevTurbineProvider options>`, and the
headless init alike. Every browser bearer (ingest, launched-Playbook delivery,
user context, branding, trial status) uses that one key. `apiKey` now means
one thing everywhere: the secret **server key**, as it always did on
`@revturbine/sdk/server` — pass it from backend code only (a route handler
using `@revturbine/sdk/headless` keeps using `apiKey`). The name states what the
credential is at the call site: a security scanner or an agent that meets
`publicKey` in a bundle knows it belongs there, where `apiKey` reads as a leak.

`apiKey` and `ingestPublicKey` are still accepted on a browser init as aliases
of `publicKey` for one minor (precedence: `publicKey`, then `ingestPublicKey`,
then `apiKey`). Using an alias without `publicKey` in a browser logs a one-time
development warning naming `publicKey`; production builds are silent. On the
browser `RevTurbineInitOptions` type, `apiKey` is now optional (it was required)
and `ingestPublicKey` is `@deprecated`. Keyless local-only init is unchanged,
and the plan 95 anonymous `sdk_init` beacon still fires only when no public key
(`publicKey` or `ingestPublicKey`) was supplied.

Ruling: Kent, 2026-09-21, devkit PR #808 (closed).

**Landed in** `0.10.0`. **Fail-closed in** `0.11.0` — `ingestPublicKey` was
removed from the options type and `apiKey` stopped being read as a browser
credential (BL-0113); see the `0.11.0` entry above.

**Proving test:** `web-sdk/public-key-option.test.ts` — precedence, the single
bearer across ingest and control-plane fetches, the browser-only warning, and
the keyless local-only init. Type-level: `web-sdk/init-options-exactness.test-d.ts`
accepts `publicKey` and rejects the `publickey` casing typo.

### `endpoint` and `mode` are optional on `initRevTurbine` and `<RevTurbineProvider>`

**What changed.** `RevTurbineInitOptions.endpoint` defaults to
`https://revturbine.com/app` (`DEFAULT_HOSTED_ENDPOINT`, exported) and
`RevTurbineInitOptions.mode` defaults to `'snippet'` (`DEFAULT_SDK_MODE`,
exported); `<RevTurbineProvider>` passes `'react'` when the app does not set it.
Both were required; `mode` only ever labelled telemetry (`page_view.mode` and a
diagnostics message), and every hosted integration used the same endpoint.
Existing calls that pass them are unchanged. Local mode is unchanged (its
placeholder defaults already applied). Additive, no version bump required.

**Landed in** `0.10.0`. **Fail-closed in** n/a — nothing old is rejected.

**Proving test:** `web-sdk/public-init.test.ts` — "defaults endpoint and mode
for a hosted init that omits them".

### Reason-code compatibility verification

Added a reviewed baseline for 27 entitlement and 21 placement reason values,
checked against live SDK/core fixtures. Removal/rename controls exercise every
protected value, and baseline changes require this changelog to change through
the existing public-API gate. Custom provider reasons remain extensible and
free-form diagnostics are excluded. This adds verification only; no runtime
reason values or package versions change.

Proving tests: `web-sdk/reason-contract.test.ts` and
`web-sdk/reason-contract-policy.test.ts`. The intentional-change procedure is
in `docs/reason-code-contract.md`.

## 0.9.3

### Fixed

- Placement explanations use the same published segment-eligibility helper as
  decisions, keeping OR-within-segments and AND-with-plan behavior aligned.
  The explanation/decision matrix covers local and provider-backed Playbooks,
  unknown or missing segments, exact handle matching and plan-filter combinations.

## 0.9.2

### Public initializer user context

`await initRevTurbine({ user: { id, ...context }, ...options })` from
`@revturbine/sdk` or `@revturbine/sdk/headless` now passes `id` only as the
identity argument. Supported user context retains its existing behavior without
the spurious unrecognized-context-key warning for `id`; genuinely unknown keys
still warn. Public quick starts now show the awaited `SdkSession` and
`session.sdk.getBranding()`. The separate synchronous core initializer is unchanged.

Proving tests: `web-sdk/public-init.test.ts` and the installed public-package
runtime/type examples in `web-sdk/scripts/check-public-diagnostics.mjs`.

## 0.9.1

### Public changelog distribution

The maintained changelog is now included as `CHANGELOG.md` in the npm package
and mirrored at the root of the public SDK repository. The docs Reference
navigation links directly to that authoritative public file. The independent,
hidden docs copy has been retired. The pre-0.3.0 history gap below remains;
this release does not reconstruct it. No SDK runtime behavior changed.

## 0.9.0

### Placement eligibility follows current context after conversion

- **What changed** — Conversion remains an analytics event and no longer retires
  or temporarily suppresses a placement. Legacy conversion-owned browser state
  is ignored. Supply the updated UserContext after a plan change; Playbook
  targeting determines whether the offer still applies.
- **What changed** — Fixed and Access Gate placements bypass dismissal, reminder
  and bare-click cooldowns. Dismiss and snooze close the current display; the
  next explicit trigger, refresh or mount evaluates again. This uses the resolved
  placement category, including when another category renders inside a Fixed slot.
  Other categories retain authored/default windows, and explicit system
  suppression and entitlement denial remain effective.
- **Landed in** — `0.9.0` across JavaScript, Python and Rust.
- **Fail-closed in** — Not applicable; no input shape was removed. Rust callers
  constructing `InteractionState` literals should supply the new optional
  `explicit_suppressed_until` field or use `..Default::default()`.
- **Proving test** — `web-sdk/conversion-eligibility.test.ts`,
  `web-sdk/placements/FixedSurfaceSlot.dismissal.test.tsx`, and the shared
  `placement_category_interactions` parity fixture.

## 0.8.9

### JavaScript: development diagnostics survive package minification

- **What changed** — The SDK package preserves the environment check until the
  consuming application builds it. Previously the minified package baked in
  production mode, hiding the React initialization-failure banner, app-theme
  override warning and legacy-theme warning even in development applications.
  Production applications still suppress those development diagnostics;
  `initStatus` and required initialization-error reporting remain available.
  The existing fallback for browsers without `process` is preserved.
- **Landed in** — `0.8.9`.
- **Fail-closed in** — Not applicable; no decision or initialization policy changes.
- **Proving test** — `web-sdk/scripts/check-public-diagnostics.mjs` installs the
  public tarball and runs Chromium against separate development, production
  and environment-preserving consumer bundles. The PR release-build gate
  retains the tarball, inventory, SHA-256 and observed diagnostics.

Python and Rust receive the matching version bump; their behavior is unchanged.

## 0.8.8

Behavioural fixes in Python; a new decision surface in Rust.

### Python: numeric coercion unified onto JS Number() semantics

- **What changed** — `parse_numberish`'s string branch used Python
  `float()`, which accepts forms JS `Number()` rejects (underscore
  separators: `"1_000"` scored 1000 here, NaN->0 in TypeScript — a
  candidate-flipping divergence in every selection scorer) and rejects
  forms JS accepts (`"0x10"` is 16). The one JS-semantics parser from the
  plan-233 segments port is promoted to `helpers.js_number` and every
  coercion site shares it. Ripple alignments: `Number("")` is 0 (the old
  is-None assertion pinned the float() behaviour), a whitespace-only
  `template_version` resolves to `"0"` exactly as TS does, and
  `superseded_versions` no longer fabricates a `"0"` entry from an empty
  string (mirrors TS's trim-then-filter).

### Rust: the candidate-selection layer, ported

- **What changed** — `resolve_local_placement_from_candidates` plus the
  full helper set (category buckets, plan-53 two-stage tier-3 urgency,
  milestone supersession, category conflict suppression, server-order
  dominance) now exists in Rust (`placements/selection.rs`). Until now the
  Rust port selected by entry order only; competing-category selections
  had no third side, which is why plan 234 TASK-15's fixture was deferred.
- **Proving test** — parity fixture `placement_selection_priority`
  (10 calls: cross-tier dominance, both tier-3 stages including a
  class-vs-proximity disagreement, retention/conversion tie, server_order
  skipping conflict suppression, fixed_only, milestone supersession, both
  REQ-5 coercion lanes, output_id tiebreak), byte-identical ts/py/rs on
  its first regen, plus mirrored port-local suites in Python and Rust.

## 0.8.7

No runtime behaviour change in any port; the release carries new parity
locks and one serde derive.

### All ports: trial-status derivation and allocation scoping parity-locked

- **What changed** — two decision surfaces every runtime already evaluated
  gained their first cross-language locks. `evaluateTrialStatus` (the
  free/reverse trial-rule derivation): the TS golden vectors mirrored the
  Python unit suite by hand-maintained convention, and Rust was never in
  the mirror at all; the `trial_status_evaluation` fixture makes the
  agreement a byte-checked property. `computeConsumedPercent` (the spec
  3.4 Pooling allocation-scoped grant selection): reachable from no
  placement fixture because the static provider has no grants lane; the
  `threshold_allocation_scoping` fixture drives every allocation label
  against a hierarchy whose levels carry DIFFERENT counters.
- **A wire divergence caught on first regen** — the reverse-trial grants
  set serialized three different ways (TS `JSON.stringify(Set)` = `{}`
  with the contents silently lost; Python's canonicalizer dropped the key;
  Rust emitted the honest list). The runners now own the wire form: a
  sorted array on every side.
- **Fail-closed in** — no evaluator changed; `TrialEvaluation` gained a
  `Serialize` derive in Rust (additive).
- **Proving test** — parity fixtures `trial_status_evaluation` (6 calls;
  the usage-lane call was sharpened after the first cut put
  `trial_limit_type` on the RULE and every side agreed on `time` - the
  non-discriminating shape REQ-3 forbids; it rides the INSTANCE) and
  `threshold_allocation_scoping` (9 calls).

## 0.8.6

One capability lands in the two ports; TypeScript is unchanged and ships this
version for lockstep alone.

### Python + Rust: targeting-state derivation ported (buildTargetingState)

- **What changed** — `LocalRuntime.build_targeting_state` raised
  NotImplementedError in Python (a REQ-14 deferral) and had no Rust port at
  all, so the derivation from a raw user context to the traits segment
  evaluation consumes existed only in TypeScript: segment parity proved
  "agrees given the same traits", never "agrees given the same user
  context". Both ports now carry the pure derivation
  (`core.user_context.build_targeting_state` / `user_context.rs`), byte-
  locked against the TS canonical.
- **Also aligned red-first** — Python's dormant
  `configured_plan_name_from_exported_config` (no callers until now) still
  carried pre-plan-120 semantics: id matching, plan-object resolution, and
  a `_handle` suffix fallback. Plans resolve by `unique_handle` alone; the
  drift-pinning tests were corrected with the alignment.
- **Fail-closed in** — identity rules are shadow-proof by construction:
  `plan_handle` is a reserved trait a `custom.plan_handle` can never
  impersonate, and no identity means the reserved trait is REMOVED and the
  effective plan omitted.
- **Proving test** — parity fixture `targeting_state_derivation` (6 calls:
  identity precedence, shadow-proofing, plan-OBJECT fallback, the id that
  must resolve nothing, the no-identity removal, override-wins usage with a
  legacy bare-number entry), byte-identical ts/py/rs, plus the corrected
  unit matrices in both ports.

## 0.8.5

One behavioural alignment, Python only. TypeScript and Rust are unchanged and
ship this version for lockstep alone.

### Python: category buckets and tier-3 urgency aligned to the plan-53 model

- **What changed** — this port's `category_bucket` carried the pre-plan-53
  map for months (trial=3, retention=5 where the canonical folds trial into
  priority tier 3 as bucket 2 and retention into the single discretionary
  bucket 4); its docstring cited source lines that had moved AND changed
  upstream. The map feeds the selection comparator, so a trial and a usage
  placement competing for one surface ordered STRICTLY here (usage always
  first) while the canonical ties them and applies the plan-53 two-stage
  urgency model — which this port also lacked. `tier3_class` is now ported
  and staged ahead of proximity in `resolve_local_placement_from_candidates`,
  the map matches the canonical, and the system-caps exemption boundary moved
  from the compensating `<= 3` to the canonical `<= 2` (the exempted category
  set is unchanged).
- **Landed in** — `helpers.category_bucket` / `helpers.tier3_class`, the
  comparator in `placement_decision.py`, and the caps exemption boundary.
- **Fail-closed in** — no gate changes; this is ordering. Exemptions and
  discretionary classification are set-identical before and after.
- **Proving test** — `tests/placements/test_selection_tier3.py` (class
  ordering with class-vs-proximity DISAGREEMENT cases; mutation-checked:
  disabling the tier3 stage fails exactly the two stage-1 tests), plus the
  bucket-map matrix in `test_helpers.py` whose old strict `usage < trial`
  invariant was pinning the drift. The cross-language fixture for this
  surface lands with the Rust selection-layer port (plan 234 TASK-8).

## 0.8.4

One behavioural alignment, Python only. TypeScript and Rust are unchanged and
ship this version for lockstep alone.

### Python: cap/cooldown maths consolidated onto the shared primitive

- **What changed** — `placement_decision.py` and `cap_enforcer.py` carried
  their own copies of the cap-window and cooldown arithmetic that TypeScript
  consolidated onto `evaluateCaps` (plan 233 TASK-15 / scaffold #351). Both
  now delegate to the new `cap_rules.evaluate_caps` port. Reading the bodies
  side by side surfaced two silent divergences, both aligned to the TS
  canonical: Fixed / Access-Gate categories are now exempt from per-payload
  caps in `check_placement_caps` (TS has exempted them since plan 167; this
  port capped them), and a cap deny now persists the UNFILTERED state — the
  old bodies trimmed `seen_at` to the tripping window (one comment claimed
  "Mirrors TS"; TS does no such trim), silently shrinking future week/month
  windows.
- **Landed in** — `core/placements/cap_rules.py` (the primitive),
  `check_placement_caps` / `check_system_presentation_caps` /
  `CapEnforcer.enforce` (the delegations).
- **Fail-closed in** — verdicts only ever tighten or stay: the exemption
  affects categories that are user-prompted by design, and the state
  alignment preserves more history, never less.
- **Proving test** — `tests/placements/test_cap_delegation.py`: a 12-case
  characterization matrix green before AND after the refactor, the two
  aligned behaviours run RED against the pre-refactor body, and a mutation
  of the shared window arithmetic fails four tests across both entry points
  (the shared maths is reached, not shadowed).

## 0.8.3

One behavioural fix, Rust only. TypeScript and Python are unchanged and ship
this version for lockstep alone.

### Rust: a confirmed conversion did not retire the placement

- **What changed** — the Rust port carried the full ImpressionHistory
  machinery (`record_conversion`, `is_hidden_sync`, the retired cache) since
  the port landed, but its placement resolver never consulted it. A user who
  completed a placement's CTA — a confirmed conversion — kept seeing that
  placement in this port alone, while TypeScript core
  (`local-resolver.ts:610-612`, `:726`) and Python both hide it permanently.
  This is the defect class plan 167's unshipped follow-up became as a
  customer P1: paying customers shown the upsell they already bought.
- **Landed in** — the retirement gate is wired at both decision lanes: the
  candidate filter (before the trigger gates, mirroring the TS order) and
  the direct-lookup path, which now answers `placement_retired`, keyed by
  the output's `rule_id` exactly as TS core and Python key it.
- **Fail-closed in** — the gate only ever hides; an empty or cold history
  changes nothing, and a placement with no recorded conversion is untouched.
- **Proving test** — parity fixture `placement_conversion_retires`
  (visible -> convert -> `placement_retired`, with an untouched control
  staying visible, byte-identical across ts/py/rs; mutation-checked: making
  the Rust gate inert diverges the snapshot) and
  `server-rust/tests/local_runtime.rs`
  (`a_confirmed_conversion_permanently_retires_the_placement`).

## 0.8.2

One behavioural fix, Rust only. TypeScript and Python are unchanged and ship
this version for lockstep alone.

### Rust: provider-path rule selection was source-order, not most-permissive

- **What changed** — on the provider path (`check_entitlement` with a rules
  provider, the path a static config registers), the Rust port's §2.6.5
  most-permissive selection scored each rule snapshot's root object instead
  of its `fields` sub-object, where the adapter actually nests the score keys
  (`limit_value`, `allowance`, `included_count`, `enabled`). Every rule
  scored 0, so the deterministic tie-break — earliest in source order —
  silently decided instead. Concretely: an entitlement carrying both a seat
  rule (listed first) and a `usage_limit` rule at limit 2 returned **allowed**
  at `used: 3` where TypeScript and Python return limited
  (`usage_limit_reached`). Whether you were affected depends on rule order in
  your Playbook, which is what made this silent. The ExportedConfig fallback
  path (`derive_local_entitlement_from_configured_rules`) was NOT affected —
  it passes the merged type-fields bag and scored correctly.
- **Landed in** — `0.8.2`.
- **Fail-closed in** — `0.8.2` (same release; no tolerated window).
- **Proving test** — parity fixture `entitlement_rule_seat_included_count`
  (byte-locked ts ≡ py ≡ rs; diverged on exactly the shadowed-limit call until
  the fix) and `most_permissive_scores_the_fields_sub_object_not_the_snapshot_root`
  (Rust unit, mutation-checked). The pre-existing Rust unit test had authored
  its score key at the snapshot root — a shape the adapter never emits — and
  passed over the bug; it now uses the production shape.

---

## 0.8.1

One behavioural fix, Python and Rust only. The TypeScript SDK is unchanged and
ships this version for lockstep alone.

### Python/Rust: cross-dimension segment AND no longer degrades to flat OR

- **What changed** — the config evaluator's segment→dimension lookup was keyed
  by the segment's `id` in the Python and Rust ports, where the TypeScript
  canonical keys it by `handle`. Rule `segment_ids` are handle-valued, so on
  any Playbook whose segment ids differ from their handles — every real
  export — the ports' lookups all missed, every rule segment collapsed into
  the uncategorised bucket, and a rule spanning two dimensions (which must
  require BOTH, intra-dimension OR + cross-dimension AND) matched on EITHER.
  Concretely: an entitlement rule scoped to `emea` (region) AND `admins`
  (role) **granted** a user who was only in `emea`. It now denies, matching
  the TypeScript SDK. If your integration passes a non-empty user segment set
  to `derive_local_entitlement_from_configured_rules` and relies on a
  cross-dimension rule, users who matched only one dimension lose the grant
  on upgrade — that is the fix working. The built-in runtime fallback path
  passes an empty segment set and is unaffected.
- **Landed in** — `0.8.1`.
- **Fail-closed in** — `0.8.1` (same release; no tolerated window).
- **Proving test** — parity fixtures `entitlement_segment_dimensions` /
  `entitlement_segment_no_dim_bucket` (byte-locked TS ≡ Python ≡ Rust; the
  regen diverged on exactly the cross-dimension calls until the fix), plus
  `TestSegmentDimensionLookup` (Python) and `cross_dimension_and_*` (Rust).

## 0.8.0

Plan 233 remediated four escalated defect families, and this is the release that
delivers them. Everything below sat merged on `main` and unpublished for the
length of that plan — 20 commits, twelve breaking changes — because the version
never moved off `0.7.13`.

**Read this section before upgrading from `0.7.x`.** Three of these change live
behaviour rather than only types: segment-targeted payloads stop showing to
users outside the segment, `sdk.dismiss()` starts writing suppression where it
previously did nothing, and a converted placement stops coming back. Each is the
fix working, and each is visible to your users the moment you upgrade.

### The `tenantId` init option is now the authority over a Playbook's `tenant_id`

- **What changed** — the Playbook's `tenant_id` used to win, and the init option
  was a fallback applied only to legacy artifacts. That combination killed every
  integration that served a canonical Playbook *and* passed the tenant at init:
  the artifact had no `tenant_id` to win with, and the option was withheld
  because the artifact was canonical, so init threw. The init option now wins.
  The artifact's `tenant_id` is a **guard** — it exists so the CLI can refuse to
  upload a config to the wrong tenant — and on a mismatch the SDK warns, naming
  both values, and proceeds. It never fails init.
- **Landed in** — `0.8.0`
- **Fail-closed in** — n/a. This change makes init *succeed* where it used to
  throw. The old behaviour was the failure.
- **Proving test** — `web-sdk/config-target-precedence-init.test.ts`

### Unrecognized and missing init options are compile errors

- **What changed** — init options are exact-checked. A typo (`apikey` for
  `apiKey`) or a stale option is a type error rather than a value the SDK
  silently ignores. This catches the case TypeScript's excess-property check
  never saw: options assembled in a variable, or in an un-annotated `useMemo`,
  which is exactly how React integrations build them.
- **Landed in** — `0.8.0`
- **Fail-closed in** — same. Unknown keys were ignored at runtime before and
  still are; what changed is that you cannot write them.
- **Proving test** — `web-sdk/init-options-exactness.test-d.ts`

### A truncated Playbook is a compile error at the `localRuntime` boundary

- **What changed** — `UnvalidatedConfigArtifact` was `Record<string, unknown>`
  and now structurally requires the body arrays (`plans`, `entitlements`,
  `entitlement_rules`, `segments`, `content_ui_paths`). A Playbook missing one is
  now caught by `tsc` instead of throwing at init.
- **Who this breaks** — only a caller who **explicitly annotated** their artifact
  `Record<string, unknown>`; that must now be narrowed. A JSON module import and
  a fetched artifact (`await res.json()`, typed `any`) both still compile with no
  cast.
- **Landed in** — `0.8.0`
- **Fail-closed in** — same version, at compile time. Runtime validation was
  already fail-closed and is unchanged.
- **Proving test** — `web-sdk/playbook-structural.test-d.ts`

### Init failure is observable without an SDK instance

- **What changed** — when init fails the provider used to log and render children
  anyway, so the SDK simply never started and every diagnostic probe was
  unreachable *in precisely the failure mode that matters most*. `initStatus` is
  now on the React context and is readable when the SDK instance is `null`, with
  a non-empty `remediation` string on every init-path error.
- **Landed in** — `0.8.0`
- **Fail-closed in** — same.
- **Proving test** — `web-sdk/react/RevTurbineProvider.init-status.test.tsx`

### The rendered theme resolves through the branding ladder

- **What changed** — `RevTurbineProvider` read `playbook?.theme` directly, so the
  `branding` init option never reached `useRevTurbineTheme()`. `getBranding()`
  and the rendered theme disagreed; that divergence *was* the defect. Both now
  resolve from the same rung.
- **Landed in** — `0.8.0`
- **Fail-closed in** — same.
- **Proving test** — `web-sdk/react/RevTurbineProvider.branding-ladder.test.tsx`

### `RevTurbineThemeProvider` merges partial themes, and an app-mounted one wins

- **What changed** — a partial theme replaced the defaults wholesale instead of
  merging, so supplying one token dropped every other. Partial themes now merge.
  Separately: if your app mounts its own `RevTurbineThemeProvider`, it wins over
  the SDK's internal default, and a conflict warns in development.
- **Landed in** — `0.8.0`
- **Fail-closed in** — same.
- **Proving test** — `web-sdk/theme/ThemeContext.partial.test.tsx`,
  `web-sdk/react/RevTurbineProvider.theme-nesting.test.tsx`

### Light/dark schemes no longer require re-initializing the SDK

- **What changed** — additive. A `colorScheme` option and `setColorScheme()` swap
  palettes while keeping SDK instance identity stable. The previous workaround
  was re-initializing the SDK, which discarded its state.
- **Landed in** — `0.8.0`
- **Fail-closed in** — n/a, additive.
- **Proving test** — `web-sdk/react/RevTurbineProvider.color-scheme.test.tsx`

### `segment_chips` are enforced in the decision path

- **What changed** — payload `segment_chips` were evaluated by
  `explainPlacementDecision` but **not** by the decision path itself, so the
  probe and the decision disagreed and a segment-targeted payload could show to a
  user outside the segment. Both now call one shared helper, in every port.
- **Who this breaks** — an integration relying, knowingly or not, on
  segment-targeted payloads showing to everyone will now see them correctly
  restricted. **There is no grace period**: this was ruled a bug, not a behaviour
  change.
- **Landed in** — `0.8.0`
- **Fail-closed in** — same version, and in all three runtimes together.
- **Proving test** — `tests/parity/fixtures/segment_chip_targeting.json` and
  `tests/parity/fixtures/segment_evaluation.json`, run byte-identical across
  TypeScript, Python and Rust.

### Dismissal actually suppresses, at the authored window

- **What changed** — two defects. The interaction-state **read** omitted
  `treatmentId` while the **write** included it, and the controllers always
  populate it, so the keys could never match and dismissal suppression was dead
  for every React integration. And the window was a hardcoded 24-hour literal
  passed explicitly at every call site, which made both the authored
  `cooldown_after_dismiss_days` and the 7-day default unreachable. The window now
  resolves: explicit caller value → **authored config** → SDK default.
  `remind_later_minutes` resolves independently, so "remind me" no longer means
  "hide for a week".
- **Who this breaks** — dismissal now suppresses where it previously did nothing.
  An integration that layered its own suppression on top may double-suppress.
- **Landed in** — `0.8.0`
- **Fail-closed in** — same. Note the *shape* of this one: it shipped in plan 167
  with a proving test that dismissed **without** a `treatmentId`, so both keys
  fell back to `'default'`, matched, and the feature appeared to work for a
  month.
- **Proving test** — `web-sdk/customer-side-cooldown-suppression.test.ts`

### A dismissal is no longer treated as "no match"

- **What changed** — `FixedSurfaceSlot` rendered its `fallback` whenever
  `!visible`, and dismissing sets `visible: false` — so closing a placement put
  the fallback back in the same space, a ghost replacing the thing just
  dismissed. A slot now distinguishes the two: no match still renders `fallback`;
  a dismissal renders nothing. `FixedSurfaceSlot` also gains `onDismissed`, and
  `MessageSurfaceSlot`'s `onDismissed` — a public prop whose handler was built
  and then discarded, so it could never fire — now works.
- **Who this breaks** — a host working around the ghost (one integration used a
  `MutationObserver`) can remove the workaround. `MessageSurfaceSlot`'s
  `onDismissed` goes from never firing to firing.
- **Landed in** — `0.8.0`
- **Fail-closed in** — same.
- **Proving test** — `web-sdk/placements/FixedSurfaceSlot.dismissal.test.tsx`

### `convert()` retires the placement instead of only reporting it

- **What changed** — `convert()` emitted a `placement_interaction` event and
  stopped: it never wrote the terminal state, so **a user who converted kept
  being shown the upsell they had just paid for**. `dismiss()` and `snooze()` had
  the identical report-but-never-act shape. All three now route through
  `trackTreatmentInteraction`.
  A second defect sat behind the same symptom: nothing in the decision path ever
  *read* the terminal state. `isRetired` was written by `recordConversion` and
  had no caller, so a 5-minute transient window was the only thing hiding a
  converted placement — the upsell returned five minutes after checkout even
  through the controller path. `getPlacementDecision` now checks retirement and
  answers `retired_by_conversion`.
- **Who this breaks** — `sdk.dismiss()` now writes suppression state where it
  previously did nothing.
- **Landed in** — `0.8.0`
- **Fail-closed in** — same.
- **Proving test** — `web-sdk/convert-retires-placement.test.ts`

### New: a slot-inventory probe

- **What changed** — additive. `sdk.getRegisteredSlots()` returns the slots this
  app has mounted, and `sdk.diagnoseSlotInventory()` diffs them against the
  Playbook's placement triggers in both directions. A placement targeting a slot
  no code mounts **can never show** and nothing reported it; a config-side audit
  cannot see call sites.
- **Landed in** — `0.8.0`
- **Fail-closed in** — n/a, additive and diagnostic.
- **Proving test** — `web-sdk/slot-inventory-probe.test.ts`

---

## 0.7.0

### `soft_block` → `block_with_upsell`

- **What changed** — the enforcement mode `soft_block` was renamed to
  `block_with_upsell`, and with it the reason codes the SDKs return:
  `usage_limit_reached_soft_block` → `usage_limit_reached_block_with_upsell`, and
  `credit_balance_exhausted_soft_block` → `credit_balance_exhausted_block_with_upsell`.
  **Any integration branching on the old reason string stops matching.**
- **Landed in** — `0.7.0`
- **Fail-closed in** — n/a. Behaviour is unchanged, and `soft_block` is still
  accepted wherever it appears in an already-compiled Playbook, decoding to
  exactly the decision it always made. Existing payloads keep working without
  recompilation; only the **string you match on** moved.
- **Proving test** — the cross-language parity corpus (`tests/parity/`), which
  asserts the reason codes byte-identically across all three runtimes.

---

## 0.6.0

### The server-side decision methods are gone

- **What changed** — removed `RevTurbineServer.evaluate` / `getPlacement` /
  `checkEntitlement` / `can` / `getTrialStatus` (Node), and the whole
  `revturbine_server` module (Python).
- **Why the breakage is nominal** — every removed method called a hosted decision
  endpoint that no longer exists, so each had been returning a **network error**
  since that endpoint was deleted, in two languages, unnoticed — because the
  cross-port gate only ever asked whether a method of that *name* existed.
- **What stays** — `RevTurbineServer` itself, and `createClientSession()`, which
  mints the browser-safe token the client SDK's `clientSession` callback
  consumes. An integration using the class only for that is unaffected.
- **Replacement** — evaluation is a pure function of (user context, Playbook) and
  runs in the SDK. Use `LocalEvaluationServer` (Node) or `RevTurbineCustomerSdk`
  (Python).
- **Landed in** — `0.6.0`
- **Fail-closed in** — effectively before `0.6.0`: the methods were already
  erroring. `0.6.0` made the failure a compile/import error instead of a runtime
  one.
- **Proving test** — `tests/no-decision-endpoint.test.ts`

---

## 0.5.0

### The access gate denies during server rendering

- **What changed** — the gate is constructed inside a `useEffect`, and effects do
  not run during SSR. So on the server there was no gate at all: `isLoading` read
  false, `result` was null, `denied` computed false — and the gate emitted its
  **children**. The server-rendered HTML for a gated feature was literally the
  paid affordance. It now denies until a real verdict exists.
- **Why this one mattered** — it is a fail-open in the one place the client
  cannot correct it. A crawler or a reader that never runs JS sees the paid
  content.
- **Landed in** — `0.5.0`
- **Fail-closed in** — `0.5.0`. This *is* the fail-closed change.
- **Proving test** — `web-sdk/placements/AccessGateSurfaceSlot.ssr.test.tsx`

---

## 0.4.0

### An unresolvable plan identity denies in Python and Rust

- **What changed** — the headless ports granted where TypeScript denied when a
  user context carried no resolvable plan identity. The ports now deny, matching
  TypeScript.
- **Landed in** — `0.4.0`
- **Fail-closed in** — `0.4.0` for Python and Rust; TypeScript already denied.
  **The window between `0.3.0` and `0.4.0` is the expensive one** — a context
  that failed closed in TS silently granted in the other two runtimes.
- **Proving test** — the cross-language parity corpus, which is what surfaced the
  divergence: the gate had been green while `deriveLocalEntitlementFromConfiguredRules`
  sat unreached by any fixture.

---

## 0.3.0

This release is where the `plan: { id }` → `plan_handle` migration landed. It was
a **minor** bump carrying breaking changes, authorised because there were no
active tenants and only in-org code referenced the changed surfaces.

### `plan: { id }` → `plan: { handle }` / `plan_handle`

- **What changed** — a plan's matching identity is its `unique_handle`.
  `plan.id` is DB-internal and no longer participates in matching anywhere, in
  any of the three runtimes.
- **Symptom if you do not migrate** — a context whose only plan signal is
  `plan.id` now matches **no** plan-targeted rule and fails closed. It does not
  error; it simply has no plan.
- **Landed in** — `0.2.89` for Web matching; `0.3.0` completed the Python,
  Rust, and plain-JS runtime enforcement.
- **Fail-closed in** — `0.3.0` across all three ports.
- **Proving test** — `web-sdk/user-context-exactness.test-d.ts` plus the
  plan-identity parity fixtures
  (`tests/parity/fixtures/entitlement_plan_identity_is_handle.json`,
  `entitlement_no_plan_identity_denies.json`).

### `identify()` no longer accepts an arbitrary traits bag

- **What changed** — unknown top-level context keys are a compile error.
  Free-form values go under `custom`, via `update()`.
- **Landed in** — `0.2.90` for the Web signature and runtime stripping;
  `0.3.0` was the lockstep minor release that announced the migration.
- **Fail-closed in** — `0.2.90`, at compile time and at the plain-JS boundary.
- **Proving test** — `web-sdk/user-context-exactness.test-d.ts`

### `local_runtime_default_allow` → `entitlement_not_in_playbook`

- **What changed** — the reason code was renamed with **no deprecated alias**,
  and the headless runtimes' terminal fallback now **denies** where it used to
  grant.
- **Landed in** — `0.3.0`
- **Fail-closed in** — `0.3.0`. The rename and the fail-closed flip shipped
  together, deliberately: the old name described a grant, so keeping it as an
  alias would have described the new behaviour incorrectly.
- **Proving test** — the fail-closed suites in `web-sdk/` and the corresponding
  Python and Rust port suites.

---

## Before 0.3.0

This history was reconstructed from the repository's local release tags and
the merge commits they name. The root cause of the former gap was procedural,
not missing Git data: this file was introduced with `0.8.0` (PR #443), after
the releases below, and the later publication work (PR #494) deliberately
preserved the gap instead of inferring it from commit subjects. The annotated
`v0.2.0` tag and the merge bodies attached to every subsequent release provide
the old/new contract, affected ports, and release boundary needed to document
the customer-visible breaks without guessing.

`0.2.13` was the first release described as public. The earlier entries remain
here because packages and tags existed and an old internal or prerelease
integration can still cross those boundaries. Versions omitted below were
additive, packaging-only, or fixes that required no integration migration;
this is a breaking-change history, not a feature-by-feature release log.

### 0.2.0 — telemetry moved to `/api/track`

- **What changed** — `RevTurbineEndpointOverrides.legacyTelemetry` and the
  `/api/telemetry` fallback were removed. Event delivery moved from
  `/api/events/ingest` to `/api/track`, whose body is `{ events: TrackEvent[] }`
  and whose browser credential is the public ingest key; the old tenant header
  and ingest envelope are not sent.
- **Landed in / Fail-closed in** — `0.2.0` / `0.2.0`. The annotated release tag
  calls out `legacyTelemetry` as breaking.
- **Migration** — remove `legacyTelemetry` overrides, implement `/api/track` if
  using a custom host, and supply `ingestPublicKey` for browser event delivery.
- **Proving test** — `web-sdk/customer-side-ingest.test.ts` pins the current
  `/api/track` request and credential contract.

### 0.2.9 — placement and targeting wire fields were removed

- **What changed** — the generated API and vendored port types dropped stored
  placement/payload `status`, replaced `target_plan_id` with
  `target_plan_ids[]`, and removed the stale `clicks_paid_feature` and
  `clicks_cancel` qualifiers. A payload present in a launched Playbook is
  active; there is no status field to inspect.
- **Landed in / Fail-closed in** — `0.2.9` / `0.2.9`, as recorded by the tagged
  pin-and-regeneration commit for schema wire v8.
- **Migration** — stop reading the removed status and qualifier fields and
  treat plan targeting as a list.
- **Proving test** — `pnpm check:client-drift` and the vendored-type checks pin
  the generated surface to the schema that removed these fields.

### 0.2.10 — a configured entitlement with no matching rule denies

- **What changed** — TypeScript and Python changed a fully-loaded Playbook's
  no-matching-rule result from allowed to `{ status: "denied", allowed: false,
  reason: "no_matching_entitlement_rule" }`. This did not yet change the
  infrastructure-failure fallback.
- **Landed in / Fail-closed in** — `0.2.10` / `0.2.10`.
- **Migration** — add an explicit rule for every plan that should receive the
  entitlement; an empty or nonmatching target set is not an implicit grant.
- **Proving test** — `web-sdk/entitlement-fail-closed.test.ts` and
  `server-python/tests/entitlements/test_entitlement_check.py`.

### 0.2.23 — `useCan()` changed its return shape

- **What changed** — the hook added in `0.2.22` stopped returning the raw
  `useEntitlement()` surface and returned `{ can, limited, result }` instead.
  Consumers needing `allowed`, `denied`, `error`, `recheck`, or
  `gatedPlacement` must call `useEntitlement()`.
- **Landed in / Fail-closed in** — `0.2.23` / `0.2.23` (a compile-time and
  destructuring break).
- **Migration** — read `can` for the access answer and `result` for the full
  entitlement result, or replace the call with `useEntitlement()`.
- **Proving test** — `web-sdk/react/useCan.test.tsx` pins the curated shape.

### 0.2.30 — infrastructure failures deny instead of grant

- **What changed** — `checkEntitlement()` / `can()` changed four no-answer
  fallbacks from allowed to denied: a non-OK server response, a network/parse
  failure, local mode without a Playbook or cache, and SDK disablement after a
  provider failure. The diagnostic reason remained available.
- **Landed in / Fail-closed in** — `0.2.30` / `0.2.30`.
- **Migration** — do not rely on an unavailable SDK to grant access. Keep a
  Playbook cached and enforce revenue-bearing actions on the server.
- **Proving test** — `web-sdk/entitlement-fail-closed.test.ts`.

### 0.2.35 — standalone placement interaction event names were retired

- **What changed** — `dismiss()`, `snooze()`, and `convert()` stopped emitting
  `placement_dismissed`, `placement_snoozed`, and `placement_converted`. They
  emit the canonical `placement_interaction` event with interaction types
  `dismiss`, `remind_me_later`, and `cta_completed`.
- **Landed in / Fail-closed in** — `0.2.35` / `0.2.35`; there was no dual-write
  window.
- **Migration** — consume `placement_interaction.interaction_type` instead of
  subscribing to the three retired event names.
- **Proving test** — `web-sdk/customer-side-canonical-interaction.test.ts`.

### 0.2.40 — the nonfunctional API adapter was removed

- **What changed** — `createApiProviders`, `ApiAdapterOptions`, and their public
  re-exports from the headless and server-node entries were deleted. The
  adapter called routes that the control plane never implemented;
  `createRevTurbineApiClient()` remained available.
- **Landed in / Fail-closed in** — `0.2.40` / `0.2.40` (import/compile time).
- **Migration** — use a `RevTurbineConfigProvider`, the runtime-mode helpers,
  or `createRevTurbineApiClient()` with a caller-supplied base URL.
- **Proving test** — `web-sdk/generated/public-api.json` is the guarded current
  public surface; the tagged `0.2.40` merge records the removed exports.

### 0.2.46 — local mode began sending the anonymous init beacon

- **What changed** — `local_only` stopped implicitly suppressing the keyless
  `POST /api/sdk/meta` adoption beacon. A new `previewMode` option became the
  purpose-specific way for demos and previews not to count as installs;
  `anonymousTelemetry: false` remained the customer opt-out.
- **Landed in / Fail-closed in** — `0.2.46` / `0.2.46`.
- **Migration** — set `anonymousTelemetry: false` to opt out, or set
  `previewMode: true` for a non-install preview. Do not infer zero network
  traffic solely from `local_only` when running this historical version.
- **Proving test** — `web-sdk/customer-side-telemetry.test.ts` pins the beacon,
  opt-out, local-mode, and preview behavior.

### 0.2.50 — connected entitlement checks became local evaluation

- **What changed** — connected/server mode stopped posting each entitlement
  check to `/api/sdk/check-entitlement`. It fetched the launched Playbook from
  `/api/sdk/config`, cached it, and evaluated with the local engine; without a
  usable Playbook it returned the fail-closed `config_unavailable` result.
- **Landed in / Fail-closed in** — `0.2.50` / `0.2.50`.
- **Migration** — a custom SDK host must serve the launched-Playbook contract;
  remove any implementation that expects per-check requests.
- **Proving test** — `web-sdk/entitlement-fail-closed.test.ts`.

### 0.2.54 — connected placement decisions became local evaluation

- **What changed** — placement decisions followed entitlements onto the
  fetched Playbook. The SDK retired `/api/sdk/decide-context`,
  `/api/sdk/bootstrap-context`, `/api/sdk/decide`, and
  `/api/sdk/get-placement`; a configless decision fails closed with
  `config_unavailable` and `getPlacement()` returns `null` while fetching.
- **Landed in / Fail-closed in** — `0.2.54` / `0.2.54`.
- **Migration** — custom hosts provide `/api/sdk/config`, not the four retired
  per-decision routes, and callers handle the documented empty decision.
- **Proving test** — `web-sdk/server-placement-local-eval.test.ts`.

### 0.2.58 and 0.2.60 — dismissal became a cooldown; conversion became terminal

- **What changed** — Web (`0.2.58`) and then Python (`0.2.60`) stopped treating
  dismissal/click-through as permanent suppression. They use a seven-day
  default cooldown (or the resolved override); `cta_completed` / conversion is
  the permanent-retirement outcome. The Web `recordDismissal()` and
  `recordClickThru()` methods gained an optional cooldown and
  `recordConversion()` was added.
- **Landed in / Fail-closed in** — `0.2.58` Web, `0.2.60` Python / the same
  versions. These are state-semantics changes rather than error fallbacks.
- **Migration** — use conversion, not dismissal or click-through, for permanent
  retirement; pass a cooldown override when seven days is not desired.
- **Proving test** — `web-sdk/customer-side-cooldown-suppression.test.ts` and
  `server-python/tests/state/test_impression_history.py`.

### 0.2.64 — missing CTA resolvers stopped throwing during initialization

- **What changed** — a missing `uiPathResolvers` entry changed from an
  initialization exception to a detailed warning and a no-op CTA fallback. The
  explicit `validateUiPathResolvers({ throwOnMissing: true })` check remained
  available for integrations that require strict validation.
- **Landed in / Fail-closed in** — `0.2.64` / `0.2.64`; this is an error-mode
  change rather than an access-decision fallback.
- **Migration** — callers that caught an initialization exception must call the
  strict validator explicitly. Supply every resolver to avoid the warning and
  no-op click path.
- **Proving test** — `web-sdk/customer-side-ui-path-resolvers.test.ts`.

### 0.2.69 — `useCan()` denies until its first answer

- **What changed** — `useCan().can` is `false` during initialization and the
  first check instead of optimistically `true`. `isLoading` was added so a UI
  can distinguish an unresolved check from a settled denial.
- **Landed in / Fail-closed in** — `0.2.69` / `0.2.69`.
- **Migration** — render loading behavior from `isLoading`; never treat the
  unresolved state as an affirmative entitlement grant.
- **Proving test** — `web-sdk/react/useCan.test.tsx`.

### 0.2.70 — invalid identity input stopped mutating the session

- **What changed** — `identify("")` and whitespace-only ids are rejected
  without changing the held identity. Unrecognized top-level context keys are
  reported instead of silently disappearing, and `plan_handle` became a
  first-class accepted spelling.
- **Landed in / Fail-closed in** — `0.2.70` / `0.2.70` for the invalid-id path.
- **Migration** — wait for a nonempty stable user id before calling
  `identify()`, put free-form traits under `custom`, and pass plan identity as
  `plan_handle`.
- **Proving test** — `web-sdk/blank-user-id.test.ts` and
  `web-sdk/customer-side-context-fields.test.ts`.

### 0.2.73 — `registerBuiltinSlotTypes` left the headless entry

- **What changed** — `registerBuiltinSlotTypes` was removed from
  `@revturbine/sdk/headless` so that importing the optional-React headless
  package no longer loaded React components. It remained exported from the
  main entry.
- **Landed in / Fail-closed in** — `0.2.73` / `0.2.73` (import/compile time).
- **Migration** — import this React-component registry helper from
  `@revturbine/sdk`, not `@revturbine/sdk/headless`.
- **Proving test** — `scripts/check-adapter-bundle-isolation.mjs` checks the
  package entry boundaries; the tagged `0.2.73` merge records the moved export.

### 0.2.75 — gates began honoring `allowed: false`

- **What changed** — `<Gate>`, `EntitlementGate`, auto-gated placements, and
  `useCan()` now deny a result whose status is `limited` but whose explicit
  `allowed` field is `false`. Previously only `status: "denied"` blocked, so a
  hard at-cap usage result leaked through.
- **Landed in / Fail-closed in** — `0.2.75` / `0.2.75`.
- **Migration** — if a custom provider returns `limited`, set `allowed` to the
  intended enforcement result; do not assume every limited result grants.
- **Proving test** — `web-sdk/controllers.test.ts` and
  `web-sdk/react/useCan.test.tsx` pin limited results with `allowed: false`.

### 0.2.86 — canonical JSON replaced FlatBuffers and the short-lived server API was removed

- **What changed** — connected Web delivery switched from the FlatBuffer
  octet-stream bundle to integrity-checked canonical JSON in `0.2.86` and
  rejects malformed, unversioned, or unreadably new payloads while retaining
  last-known-good. The same release removed the `createServerClient`,
  `getEntitlement`, `getPlacement`, `EntitlementView`, and `PlacementView`
  surface that had existed only in `0.2.82`–`0.2.85`; use the established
  headless SDK rather than that parallel evaluator.
- **Landed in / Fail-closed in** — `0.2.86` / `0.2.86`.
- **Migration** — custom delivery endpoints return the versioned canonical
  JSON Playbook (and its content hash when supplied). Replace the removed
  server helpers with `initRevTurbine()` from the headless entry and call the
  resulting session SDK.
- **Proving test** — `web-sdk/entitlement-fail-closed.test.ts` and the
  canonical-JSON parity corpus under `tests/parity/canonical/`; the guarded
  public snapshot pins the current entry-point surface.

### 0.2.87 — Python and Rust FlatBuffer decoders were removed

- **What changed** — the Python `revturbine.bundle` generated package and
  `core.bundle.decode` module, plus Rust's public `bundle` module, were deleted
  after canonical JSON became the sole Playbook wire format.
- **Landed in / Fail-closed in** — `0.2.87` / `0.2.87` (import/compile time).
- **Migration** — parse the versioned canonical JSON Playbook with the port's
  Playbook/config-payload parser rather than importing a FlatBuffer decoder.
- **Proving test** — `server-python/tests/test_config_payload.py` and the
  canonical-JSON parity corpus under `tests/parity/canonical/`.

### 0.2.89 — Web plan identity changed from id to handle

- **What changed** — the Web SDK stopped matching `plan: { id }` and custom
  plan traits. It reads first-class `plan_handle` or `plan: { handle }`; the DB
  id no longer identifies a plan. This Web-side break shipped before the
  cross-language/runtime enforcement completed in `0.3.0`.
- **Landed in / Fail-closed in** — `0.2.89` Web / `0.3.0`, when plain-JS legacy
  input was rejected and the Python and Rust evaluators became handle-only.
- **Migration** — replace `plan: { id }` with `plan: { handle }` or the flat
  `plan_handle` field.
- **Proving test** — `web-sdk/user-context-exactness.test-d.ts` and the parity
  fixtures `entitlement_plan_identity_is_handle.json` and
  `entitlement_no_plan_identity_denies.json`.

### 0.2.90 — Web `identify()` stopped accepting a traits bag

- **What changed** — Web `identify(id, { someTrait })` no longer routes unknown
  top-level keys into custom traits. Exact user-context typing makes them a
  compile error; plain-JS callers have the keys stripped and reported. The
  lockstep `0.3.0` release completed and announced this migration across the
  supported artifact set.
- **Landed in / Fail-closed in** — `0.2.90` Web / `0.2.90` at compile time and
  runtime for that Web call.
- **Migration** — pass `identify(id, { custom: { someTrait } })`, or patch
  free-form values with `update({ custom: ... })`.
- **Proving test** — `web-sdk/user-context-exactness.test-d.ts`.
