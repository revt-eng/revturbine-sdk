# RevTurbine Server SDK — Node.js

Server-side support for RevTurbine on Node.

**Evaluation does not happen here.** It is a pure function of (UserContext,
Playbook) and runs in the customer SDKs — there is no hosted decision endpoint
(plan 192). This package gives a Node backend the two things it *does* need
from the server side: a way to mint browser-safe session tokens, and a way to
evaluate locally.

## Minting a client session

`RevTurbineServer` uses your **server key** (`rtk_…`, type `server`, minted under
**Settings → API Token Management → Server Token**) to mint a short-lived, browser-safe
`rt_client_` session key for one user. The client SDK's `clientSession` callback consumes it and
re-mints on expiry, so server-derived plan / trial / payment state stays fresh
with no further application code.

```ts
import { RevTurbineServer } from '@revturbine/sdk/headless'; // customers import it from the published package

const server = new RevTurbineServer({
  tenantId: 'tenant_abc',
  apiKey: process.env.REVTURBINE_API_KEY!, // the server key — never the browser publicKey
  endpoint: 'https://revturbine.com/app',
});

// Hand the token to the browser.
const { client_token } = await server.createClientSession({ subject: 'user_123' });
```

## Evaluating locally

`LocalEvaluationServer` fetches a Playbook and evaluates in-process — the same
engine the client SDKs run, so it decides identically.

## API

### `RevTurbineServer`

- `createClientSession(input)` — Mint a browser-safe `rt_client_` session token.
- `clientSessions.create(input)` — Namespaced alias of the same call.
- `assignSeatType(userId, seatTypeHandle)` — Assign a user's seat type, or clear
  it with `null`, via `POST /api/sdk/user-contexts`. Server key only; the tenant
  comes from the key. Seat assignment is server-written only — never from the
  browser. Throws `RevTurbineSeatAssignmentError` (`reason`:
  `unknown_seat_type` on 422, `forbidden` on 403, …).

- `setServerHeldContext(userId, { plan?, usage?, custom?, observedAt? })` — Send
  the plan, usage (by entitlement handle) and approved custom traits you hold
  for a user, for scheduled slots to read while the user is away (ST-1818).
  `null` clears a value; a value you do not name is kept. The body is sent as
  canonical JSON, the same bytes the Python and Rust SDKs send. Throws
  `RevTurbineServerHeldContextError` (`reason`: `observed_at_in_future`,
  `unknown_entitlement`, `unapproved_trait` on 422, `conflict` on 409, …).

### `LocalEvaluationServer`

- `evaluate(request)` — Evaluate placements and entitlements locally against a
  fetched Playbook.

### Removed in plan 194 TASK-9

`evaluate`, `getPlacement`, `checkEntitlement` and `getTrialStatus` were removed
from `RevTurbineServer`. Each called a hosted decision endpoint that plan 192
deleted, so each had been returning a network error since that shipped. Use
`LocalEvaluationServer` for evaluation, or the client SDK.

The Python thin-RPC client (`revturbine_server`) was removed in the same change
for the same reason — every one of its methods was a decision verb, and unlike
this class it had no session mint to keep. The Python server story is
`RevTurbineCustomerSdk`, which evaluates locally.

### Types

Payload types are re-exported from `@revt-eng/schema`.

## See Also

- [server-python/](../server-python/) — Python implementation (`RevTurbineCustomerSdk`)
