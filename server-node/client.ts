/**
 * RevTurbine Server-Side SDK Client.
 *
 * Holds the customer's **server key** and mints short-lived, browser-safe
 * `rt_client_` session keys for one end user at a time, and writes server-only
 * user state such as a user's seat-type assignment and the plan, usage and
 * traits held for users who are away. Evaluation does not happen
 * here (plan 192) — it runs in the customer SDKs.
 *
 * Designed for:
 * - Next.js RSC / route handlers / `getServerSideProps`
 * - Express / Fastify middleware
 * - Any Node.js backend
 *
 * @example
 * ```ts
 * import { RevTurbineServer } from '@revturbine/sdk/headless';
 *
 * const server = new RevTurbineServer({
 *   tenantId: 'tenant_abc',
 *   apiKey: process.env.REVTURBINE_API_KEY!, // the server key (rtk_…, type server)
 *   endpoint: 'https://revturbine.com/app',
 * });
 *
 * // Mint a session key for the signed-in user and hand it to the browser.
 * const { client_token } = await server.createClientSession({ subject: session.user.id });
 * ```
 */

import createClient, { type Client } from 'openapi-fetch';
import { canonicalizeJson } from '@revt-eng/core/bundle';
import type { paths } from '../web-sdk/generated/openapi';
import { readBuiltinDimensions, writeBuiltinDimensions } from '../web-sdk/legacy-email-type';
import type {
  ClientSessionResult,
  CreateClientSessionInput,
  PlacementDecisionOutput,
  RevTurbineServerOptions,
  AssignSeatTypeOptions,
  BuiltinDimensionsErrorReason,
  DimensionWriteErrorReason,
  SeatAssignmentErrorReason,
  ServerBuiltinDimensionsWrite,
  ServerHeldContextErrorReason,
  ServerHeldContextInput,
  SetBuiltinDimensionsOptions,
  ServerEvaluationPayload,
  ServerEvaluationPayloadDecisionsItem,
  ServerEvaluationPayloadEntitlementsValue,
  ServerEvaluationPayloadTrialStatus,
  ServerEvaluationPayloadUserContext,
  ServerEvaluationRequest,
  ServerPlacementRequest,
  ServerUserBuiltinDimensions,
  ServerUserContextAssignment,
} from './types';

function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Error thrown when a client-session mint request is rejected by the control
 * plane. Carries only the HTTP status and a correlation id — deliberately never
 * the server key, request headers, or response body — so the key cannot leak
 * through error logs (plan 157 AC-8).
 */
export class RevTurbineClientSessionError extends Error {
  constructor(
    /** HTTP status returned by the control plane. */
    readonly status: number,
    /** Correlation id for the failed request. */
    readonly requestId: string,
  ) {
    super(`RevTurbine client-session mint failed (status ${status})`);
    this.name = 'RevTurbineClientSessionError';
  }
}

/** The control plane's error code for an out-of-vocabulary dimension value (BL-0382). */
const UNKNOWN_DIMENSION_VALUE = 'UNKNOWN_DIMENSION_VALUE';

function seatAssignmentReason(status: number, code: string | undefined): SeatAssignmentErrorReason {
  switch (status) {
    case 400:
      return 'invalid_request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 422:
      return code === UNKNOWN_DIMENSION_VALUE ? 'unknown_dimension_value' : 'unknown_seat_type';
    default:
      return 'request_failed';
  }
}

function dimensionWriteReason(status: number): DimensionWriteErrorReason {
  switch (status) {
    case 400:
      return 'invalid_request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 422:
      return 'unknown_dimension_value';
    default:
      return 'request_failed';
  }
}

/** Read the machine-readable `code` from an error body; a non-JSON body arrives as a string. */
function errorCode(error: unknown): string | undefined { // sdk-ok: boundary-parse
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const { code } = error;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Error thrown when a seat-type assignment ({@link RevTurbineServer.assignSeatType})
 * is refused by the control plane.
 *
 * Like {@link RevTurbineClientSessionError} it carries only the HTTP status, a
 * typed {@link SeatAssignmentErrorReason}, the control plane's machine-readable
 * error `code` when one was returned, and a correlation id — never the server
 * key, request headers, or the free-text response message.
 */
export class RevTurbineSeatAssignmentError extends Error {
  /** Typed classification of {@link RevTurbineSeatAssignmentError.status}. */
  readonly reason: SeatAssignmentErrorReason;

  constructor(
    /** HTTP status returned by the control plane. */
    readonly status: number,
    /** Correlation id sent as `x-request-id` on the failed request. */
    readonly requestId: string,
    /** The control plane's machine-readable error code, when the body carried one. */
    readonly code?: string,
  ) {
    super(`RevTurbine seat-type assignment failed (status ${status})`);
    this.name = 'RevTurbineSeatAssignmentError';
    this.reason = seatAssignmentReason(status, code);
  }
}

/**
 * Error thrown when a built-in dimension write
 * ({@link RevTurbineServer.setBuiltinDimensions}) is refused by the control
 * plane (BL-0382).
 *
 * Like {@link RevTurbineSeatAssignmentError} it carries only the HTTP status, a
 * typed {@link DimensionWriteErrorReason}, the control plane's machine-readable
 * error `code` when one was returned, and a correlation id — never the server
 * key, request headers, or the free-text response message.
 */
export class RevTurbineDimensionWriteError extends Error {
  /** Typed classification of {@link RevTurbineDimensionWriteError.status}. */
  readonly reason: DimensionWriteErrorReason;

  constructor(
    /** HTTP status returned by the control plane. */
    readonly status: number,
    /** Correlation id sent as `x-request-id` on the failed request. */
    readonly requestId: string,
    /** The control plane's machine-readable error code, when the body carried one. */
    readonly code?: string,
  ) {
    super(`RevTurbine built-in dimension write failed (status ${status})`);
    this.name = 'RevTurbineDimensionWriteError';
    this.reason = dimensionWriteReason(status);
  }
}

function builtinDimensionsReason(status: number): BuiltinDimensionsErrorReason {
  switch (status) {
    case 400:
      return 'invalid_request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    default:
      return 'request_failed';
  }
}

/**
 * Error thrown when a built-in dimension read
 * ({@link RevTurbineServer.getBuiltinDimensions}) is refused by the control
 * plane.
 *
 * Like {@link RevTurbineSeatAssignmentError} it carries only the HTTP status, a
 * typed {@link BuiltinDimensionsErrorReason}, the control plane's
 * machine-readable error `code` when one was returned, and a correlation id —
 * never the server key, request headers, or the free-text response message.
 */
export class RevTurbineBuiltinDimensionsError extends Error {
  /** Typed classification of {@link RevTurbineBuiltinDimensionsError.status}. */
  readonly reason: BuiltinDimensionsErrorReason;

  constructor(
    /** HTTP status returned by the control plane. */
    readonly status: number,
    /** Correlation id sent as `x-request-id` on the failed request. */
    readonly requestId: string,
    /** The control plane's machine-readable error code, when the body carried one. */
    readonly code?: string,
  ) {
    super(`RevTurbine built-in dimension read failed (status ${status})`);
    this.name = 'RevTurbineBuiltinDimensionsError';
    this.reason = builtinDimensionsReason(status);
  }
}

/** The request body of `POST /api/sdk/user-contexts` (`upsertServerUserContext`). */
type ServerUserContextUpsertBody = paths['/api/sdk/user-contexts']['post']['requestBody']['content']['application/json'];

/** The keys {@link ServerHeldContextInput} may carry. Anything else is refused, never dropped. */
const SERVER_HELD_INPUT_KEYS: readonly string[] = ['plan', 'usage', 'custom', 'observedAt'];

/** A machine-readable code is short and has no free text; anything else is not surfaced. */
const ERROR_CODE_PATTERN = /^[A-Za-z0-9_]{1,64}$/;

function serverHeldContextReason(status: number | undefined, code: string | undefined): ServerHeldContextErrorReason {
  switch (status) {
    case undefined:
      return code === 'transport_failed' ? 'request_failed' : 'invalid_request';
    case 400:
      return 'invalid_request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 409:
      return code === 'SERVER_HELD_WRITE_CONFLICT' ? 'conflict' : 'request_failed';
    case 422:
      if (code === 'OBSERVED_AT_IN_FUTURE') return 'observed_at_in_future';
      if (code === 'UNKNOWN_ENTITLEMENT') return 'unknown_entitlement';
      if (code === 'UNAPPROVED_TRAIT') return 'unapproved_trait';
      return 'invalid_request';
    default:
      return 'request_failed';
  }
}

/**
 * Error thrown when a server-held context write
 * ({@link RevTurbineServer.setServerHeldContext}) is refused, by the SDK before
 * sending or by the control plane (ST-1818).
 *
 * It carries only a typed {@link ServerHeldContextErrorReason}, the HTTP status
 * when a response arrived, a machine-readable `code` and a correlation id:
 * never the server key, request headers, the values you sent or the free-text
 * response message.
 */
export class RevTurbineServerHeldContextError extends Error {
  /** Typed classification of the refusal. */
  readonly reason: ServerHeldContextErrorReason;

  constructor(
    /** HTTP status returned by the control plane; `undefined` when no response arrived. */
    readonly status: number | undefined,
    /** Correlation id sent as `x-request-id` (generated even when nothing was sent). */
    readonly requestId: string,
    /**
     * The control plane's machine-readable error code (upper case), or the
     * SDK's own lower-case code when it refused the input or the transport failed.
     */
    readonly code?: string,
  ) {
    super(
      status === undefined
        ? `RevTurbine server-held context write failed (${code ?? 'not sent'})`
        : `RevTurbine server-held context write failed (status ${status})`,
    );
    this.name = 'RevTurbineServerHeldContextError';
    this.reason = serverHeldContextReason(status, code);
  }
}

/** A JSON object, as opposed to an array, a scalar or `null`. Does not narrow: the response type is kept. */
function isJsonObject(value: unknown): boolean { // sdk-ok: boundary-parse
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasNonFiniteNumber(input: ServerHeldContextInput): boolean {
  const bad = (value: unknown): boolean => typeof value === 'number' && !Number.isFinite(value); // sdk-ok: boundary-parse
  for (const entry of Object.values(input.usage ?? {})) {
    if (entry && (bad(entry.amount) || bad(entry.limit))) return true;
  }
  return Object.values(input.custom ?? {}).some(bad);
}

/**
 * Check the input and build the exact body sent. The same rules, in the same
 * order, as `set_server_held_context` in the Python and Rust server SDKs
 * (`tests/parity/fixtures/server_held_context_request.json`).
 */
function serverHeldContextBody(
  userId: string,
  input: ServerHeldContextInput,
  requestId: string,
): { body: ServerUserContextUpsertBody; serialized: string } {
  const refuse = (code: string) => new RevTurbineServerHeldContextError(undefined, requestId, code);
  if (typeof userId !== 'string' || userId.trim() === '') throw refuse('user_id_required');
  if (!isJsonObject(input) || Object.keys(input).some((key) => !SERVER_HELD_INPUT_KEYS.includes(key))) {
    throw refuse('unknown_field');
  }
  const usage = input.usage && Object.keys(input.usage).length > 0 ? input.usage : undefined;
  const custom = input.custom && Object.keys(input.custom).length > 0 ? input.custom : undefined;
  if (input.plan === undefined && usage === undefined && custom === undefined) throw refuse('empty_write');
  const { observedAt } = input;
  if (observedAt !== undefined && (!(observedAt instanceof Date) || Number.isNaN(observedAt.getTime()))) {
    throw refuse('observed_at_invalid');
  }
  if (hasNonFiniteNumber(input)) throw refuse('invalid_number');
  const body: ServerUserContextUpsertBody = {
    user_id: userId,
    ...(input.plan !== undefined ? { plan: input.plan } : {}),
    ...(usage !== undefined ? { usage } : {}),
    ...(custom !== undefined ? { custom } : {}),
    ...(observedAt !== undefined ? { observed_at: observedAt.toISOString() } : {}),
  };
  try {
    // Canonical JSON (RFC 8785): one byte sequence for the same values in
    // every server SDK, whatever order the caller built the object in.
    return { body, serialized: canonicalizeJson(body) };
  } catch {
    throw refuse('invalid_body');
  }
}

/**
 * The RevTurbine server-side client. Holds the server key; mints client
 * sessions ({@link RevTurbineServer.createClientSession}), writes
 * server-only user state ({@link RevTurbineServer.assignSeatType}) and reads
 * the user's server-resolved built-in dimensions
 * ({@link RevTurbineServer.getBuiltinDimensions}).
 */
export class RevTurbineServer {
  private readonly tenantId: string;
  private readonly apiKey: string;
  private readonly endpoint: string;
  private readonly defaultTtlSeconds: number;
  private readonly fetchFn: typeof globalThis.fetch;
  private readonly api: Client<paths>;

  constructor(options: RevTurbineServerOptions) {
    this.tenantId = options.tenantId;
    this.apiKey = options.apiKey;
    this.endpoint = options.endpoint.replace(/\/$/, '');
    this.defaultTtlSeconds = options.defaultTtlSeconds ?? 60;
    this.fetchFn = options.fetch ?? globalThis.fetch;
    // The generated, typed client (web-sdk/generated/openapi.d.ts). It sends no
    // tenant header: operations called through it take the tenant from the
    // server key.
    this.api = createClient<paths>({
      baseUrl: this.endpoint,
      headers: { authorization: `Bearer ${this.apiKey}` },
      fetch: (request: Request) => this.fetchFn(request),
    });
  }

  /**
   * Client-session minting namespace (plan 157). Ergonomic form of
   * {@link createClientSession}:
   *
   * @example
   * ```ts
   * const { client_token, expires_at } = await server.clientSessions.create({
   *   subject: session.user.id,
   * });
   * // return client_token to the frontend
   * ```
   */
  get clientSessions(): {
    create: (input: CreateClientSessionInput) => Promise<ClientSessionResult>;
  } {
    return { create: (input: CreateClientSessionInput) => this.createClientSession(input) };
  }

  /**
   * Mint a short-lived, opaque per-user client-session token (plan 157; the
   * server key is the minting authority, plan 256).
   *
   * The customer backend — which holds the server key (passed as
   * {@link RevTurbineServerOptions.apiKey}) — calls this to obtain a browser-safe
   * `rt_client_` token scoped to one end-user subject, then returns the token to
   * its frontend. The frontend authenticates `GET /api/sdk/client-context` with
   * it to read the user's client-safe context.
   *
   * This is a **server-only** capability: the browser SDK never mints tokens (it
   * only consumes them). The tenant is derived server-side from the server key,
   * never from this call.
   *
   * @throws {RevTurbineClientSessionError} if the control plane rejects the mint.
   *   The error carries only the HTTP status + request id — never the key.
   */
  async createClientSession(input: CreateClientSessionInput): Promise<ClientSessionResult> {
    const requestId = generateRequestId();
    // @revturbine-graph source:revturbine-sdk-internal:server-node/client.ts#createClientSession
    const response = await this.apiCall(requestId, '/api/sdk/client-sessions', {
      subject: input.subject,
      environment_id: input.environmentId,
      surface: input.surface,
      capabilities: input.capabilities ?? ['context:read'],
    });

    if (!response.ok) {
      throw new RevTurbineClientSessionError(response.status, requestId);
    }

    const data = (await response.json()) as { client_token: string; expires_at: string };
    return { client_token: data.client_token, expires_at: data.expires_at };
  }

  /**
   * Assign a user's seat type, or clear it with `null` (plan 279 TASK-16a).
   *
   * Calls `POST /api/sdk/user-contexts` (`upsertServerUserContext`) with exactly
   * `{ user_id, seat_type_handle }`, authenticated by the server key this client
   * holds. The tenant is taken from that key — it is never a parameter, and no
   * tenant header is sent.
   *
   * **Server-written only (D-36).** A user's seat-type assignment is written
   * only by the tenant's backend through this server-key call (or by RevTurbine
   * enrichment). It is never set from the browser: the client SDK's
   * `identify()` / `update()` do not accept `seat_type_handle`, and the endpoint
   * refuses every credential except a server key.
   *
   * Pass `options.builtinDimensions` (and `options.override`) to set built-in
   * dimension values in the same write — see {@link setBuiltinDimensions} for
   * their semantics (BL-0382).
   *
   * @param userId - The tenant's own identifier for the user (non-empty).
   * @param seatTypeHandle - One of the tenant's current seat-type handles, or
   *   `null` to clear the user's assignment.
   * @param options - Optional built-in dimension values to write with the seat.
   * @returns The resulting state, including the stored `seat_type_handle`, the
   *   customer-set `builtin_dimensions`, the pinned `overrides` and `updated_at`.
   * @throws {RevTurbineSeatAssignmentError} if the control plane refuses the
   *   write — `reason` is `unknown_seat_type` for a 422 on the handle,
   *   `unknown_dimension_value` for a 422 on a dimension value, and `forbidden`
   *   for a 403 (the key is not a server key). The error never carries the key.
   *
   * @example
   * ```ts
   * await server.assignSeatType('user_123', 'admin');
   * await server.assignSeatType('user_123', null); // clear the assignment
   * ```
   */
  async assignSeatType(
    userId: string,
    seatTypeHandle: string | null,
    options: AssignSeatTypeOptions = {},
  ): Promise<ServerUserContextAssignment> {
    const requestId = generateRequestId();
    // @revturbine-graph source:revturbine-sdk-internal:server-node/client.ts#assignSeatType
    const { data, error, response } = await this.api.POST('/api/sdk/user-contexts', {
      body: {
        user_id: userId,
        seat_type_handle: seatTypeHandle,
        ...(options.builtinDimensions !== undefined
          ? { builtin_dimensions: writeBuiltinDimensions(options.builtinDimensions), override: options.override === true }
          : {}),
      },
      headers: { 'x-request-id': requestId },
    });

    if (data === undefined) {
      throw new RevTurbineSeatAssignmentError(response.status, requestId, errorCode(error));
    }
    return { ...data, builtin_dimensions: readBuiltinDimensions(data.builtin_dimensions) };
  }

  /**
   * Set a user's built-in segment dimension values from your backend (BL-0382,
   * rulings D-46 / D-47).
   *
   * Calls `POST /api/sdk/user-contexts` (`upsertServerUserContext`) with
   * `{ user_id, builtin_dimensions, override }`, authenticated by the server key
   * this client holds. The tenant is taken from that key — never a parameter.
   * The write is an UPSERT per dimension: dimensions you do not name are left
   * alone, and `null` clears a dimension (its value and its pin). The seat
   * assignment is untouched (use {@link assignSeatType}).
   *
   * Settable dimensions: `subscription_state`, `trial_type`, `billing_health`,
   * `activity_level`, `buyer_role`, `email_type`, `region`, `device_type` —
   * each takes a value from its closed vocabulary (the types enforce it).
   * `seat_type` is not settable here; it is `assignSeatType`.
   *
   * The control plane applies the value before delivery, so both the browser
   * SDK's client context and {@link getBuiltinDimensions} return it:
   * - `override: false` (default): delivered until a newer RevTurbine
   *   enrichment change supersedes it (last writer wins, enrichment included);
   *   writing a pinned dimension without the flag unpins it.
   * - `override: true`: pinned — enrichment never replaces it until you write
   *   the dimension again without the flag, or clear it.
   *
   * @param userId - The tenant's own identifier for the user (non-empty) — the
   *   same key `assignSeatType` and `createClientSession` use.
   * @param dimensions - Dimension → value (or `null` to clear). Must name at
   *   least one dimension.
   * @param options - `{ override }` — see above.
   * @returns The resulting state: `seat_type_handle`, every customer-set
   *   `builtin_dimensions` value now stored, the pinned `overrides`, and
   *   `updated_at`.
   * @throws {RevTurbineDimensionWriteError} if the control plane refuses the
   *   write — `reason` is `unknown_dimension_value` for a 422 and `forbidden`
   *   for a 403 (the key is not a server key). The error never carries the key.
   *
   * @example
   * ```ts
   * // Your billing system knows better than RevTurbine's Stripe view: pin it.
   * await server.setBuiltinDimensions('user_123', { subscription_state: 'paid' }, { override: true });
   * // Hand the dimension back to RevTurbine enrichment.
   * await server.setBuiltinDimensions('user_123', { subscription_state: null });
   * ```
   */
  async setBuiltinDimensions(
    userId: string,
    dimensions: ServerBuiltinDimensionsWrite,
    options: SetBuiltinDimensionsOptions = {},
  ): Promise<ServerUserContextAssignment> {
    const requestId = generateRequestId();
    // @revturbine-graph source:revturbine-sdk-internal:server-node/client.ts#setBuiltinDimensions
    const { data, error, response } = await this.api.POST('/api/sdk/user-contexts', {
      body: { user_id: userId, builtin_dimensions: writeBuiltinDimensions(dimensions), override: options.override === true },
      headers: { 'x-request-id': requestId },
    });

    if (data === undefined) {
      throw new RevTurbineDimensionWriteError(response.status, requestId, errorCode(error));
    }
    return { ...data, builtin_dimensions: readBuiltinDimensions(data.builtin_dimensions) };
  }

  /**
   * Send the plan, usage and approved custom traits your backend holds for one
   * user, for scheduled (out-of-app) slots to read while the user is away
   * (ST-1818).
   *
   * Calls `POST /api/sdk/user-contexts` (`upsertServerUserContext`) with
   * `{ user_id, plan?, usage?, custom?, observed_at? }`, authenticated by the
   * server key this client holds. The tenant is taken from that key — never a
   * parameter. The seat assignment and built-in dimensions are untouched (use
   * {@link assignSeatType} and {@link setBuiltinDimensions}).
   *
   * - A field you do not name is left as stored; `plan: null`, a `null` usage
   *   entry or a `null` trait clears that one value.
   * - `usage` is keyed by entitlement handle, and every key must be one of the
   *   tenant's current entitlements. `custom` holds approved traits only: a
   *   trait is approved when the tenant has a custom personalization variable
   *   with that handle.
   * - Each value is stored with the time RevTurbine received it.
   *   `observedAt` may date the values earlier, never later.
   * - These values do not overwrite billing-provider values, and the response
   *   does not echo them back.
   *
   * The SDK checks the input before sending (a blank user id, a write naming
   * no value, an invalid `observedAt`, a non-finite number) and sends the body
   * as canonical JSON, the same bytes the Python and Rust server SDKs send.
   *
   * @param userId - The tenant's own identifier for the user (non-empty) — the
   *   same key `assignSeatType` and `createClientSession` use.
   * @param context - `{ plan?, usage?, custom?, observedAt? }`; must name at
   *   least one of `plan`, `usage` or `custom`.
   * @returns The user's server-written state: `seat_type_handle`,
   *   `builtin_dimensions`, `overrides` and `updated_at`. The server-held
   *   values themselves are not returned.
   * @throws {RevTurbineServerHeldContextError} when the SDK or the control plane
   *   refuses the write. `reason` is `conflict` for a 409, which is safe to
   *   send again. The error never carries the key or the values.
   *
   * @example
   * ```ts
   * await server.setServerHeldContext('user_123', {
   *   plan: { handle: 'pro', name: 'Pro', billing_period: 'monthly' },
   *   usage: { ai_credits: { entitlement_handle: 'ai_credits', unit: 'credits', amount: 420, limit: 1000 } },
   *   custom: { onboarding_stage: 'activated' },
   *   observedAt: new Date(),
   * });
   * await server.setServerHeldContext('user_123', { plan: null }); // clear the plan
   * ```
   */
  async setServerHeldContext(userId: string, context: ServerHeldContextInput): Promise<ServerUserContextAssignment> {
    const requestId = generateRequestId();
    const { body, serialized } = serverHeldContextBody(userId, context, requestId);
    let result;
    try {
      // @revturbine-graph source:revturbine-sdk-internal:server-node/client.ts#setServerHeldContext
      result = await this.api.POST('/api/sdk/user-contexts', {
        body,
        // The canonical bytes of `body`, serialized once above so a value
        // JSON cannot carry is refused before anything is sent.
        bodySerializer: () => serialized,
        headers: { 'x-request-id': requestId },
      });
    } catch {
      // The cause is dropped on purpose: a transport error can quote the request.
      throw new RevTurbineServerHeldContextError(undefined, requestId, 'transport_failed');
    }
    const { data, error, response } = result;
    // A success must be a JSON object; anything else is not the stored state.
    if (data === undefined || !isJsonObject(data)) {
      const code = response.ok ? 'invalid_response' : errorCode(error);
      throw new RevTurbineServerHeldContextError(
        response.status,
        requestId,
        code !== undefined && ERROR_CODE_PATTERN.test(code) ? code : undefined,
      );
    }
    return isJsonObject(data.builtin_dimensions)
      ? { ...data, builtin_dimensions: readBuiltinDimensions(data.builtin_dimensions) }
      : data;
  }

  /**
   * Read the control plane's server-resolved built-in segment dimensions for
   * one user (BL-0366).
   *
   * Calls `GET /api/sdk/user-contexts/{userId}/builtin-dimensions`
   * (`getServerUserBuiltinDimensions`), authenticated by the server key this
   * client holds. The tenant is taken from that key — it is never a parameter,
   * and no tenant header is sent. The result's `builtin_dimensions` carries the
   * values the browser SDK would receive through the client context
   * (Subscription State, Trial Type, Activity State, Seat Type, Buyer Role,
   * Billing Health, Email Type); `region` / `device_type` are request-derived
   * and never present. An unknown user resolves to each dimension's default.
   *
   * Feed it to local evaluation as the server overlay: pass
   * `result.builtin_dimensions` as `createStaticProviders({ …, userContext,
   * serverBuiltinDimensions })`, which overlays it per key on
   * `userContext.builtin_dimensions` — the server value wins (plan 279 PD-3).
   * The Python and Rust server SDKs accept the same object through
   * `server_builtin_dimensions`.
   *
   * @param userId - The tenant's own identifier for the user (non-empty) — the
   *   same key `assignSeatType` and `createClientSession` use.
   * @returns `{ tenant_id, user_id, builtin_dimensions, resolved_at }`.
   * @throws {RevTurbineBuiltinDimensionsError} if the control plane refuses the
   *   read — `reason` is `forbidden` for a 403 (the key is not a server key).
   *   The error never carries the key.
   *
   * @example
   * ```ts
   * const { builtin_dimensions } = await server.getBuiltinDimensions('user_123');
   * const providers = createStaticProviders({
   *   config: playbook,
   *   userContext: { id: 'user_123' },
   *   serverBuiltinDimensions: builtin_dimensions,
   * });
   * ```
   */
  async getBuiltinDimensions(userId: string): Promise<ServerUserBuiltinDimensions> {
    const requestId = generateRequestId();
    // @revturbine-graph source:revturbine-sdk-internal:server-node/client.ts#getBuiltinDimensions
    const { data, error, response } = await this.api.GET('/api/sdk/user-contexts/{userId}/builtin-dimensions', {
      params: { path: { userId } },
      headers: { 'x-request-id': requestId },
    });

    if (data === undefined) {
      throw new RevTurbineBuiltinDimensionsError(response.status, requestId, errorCode(error));
    }
    return { ...data, builtin_dimensions: readBuiltinDimensions(data.builtin_dimensions) };
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  private async apiCall(requestId: string, path: string, body: unknown): Promise<Response> { // sdk-ok: boundary-parse — transport accepts any JSON-serializable body
    return this.fetchFn(`${this.endpoint}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${this.apiKey}`,
        'x-tenant-id': this.tenantId,
        'x-request-id': requestId,
      },
      body: JSON.stringify(body),
    });
  }

  private async apiGet(requestId: string, path: string): Promise<Response> {
    return this.fetchFn(`${this.endpoint}${path}`, {
      method: 'GET',
      headers: {
        'authorization': `Bearer ${this.apiKey}`,
        'x-tenant-id': this.tenantId,
        'x-request-id': requestId,
      },
    });
  }

}
