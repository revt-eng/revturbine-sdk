//! Server-key calls to the RevTurbine control plane.
//!
//! [`RevTurbineServer`] holds the customer's **server key**. It mints
//! browser-safe client sessions, assigns a user's seat type, sets and reads a
//! user's built-in dimensions, and sends the plan, usage and approved custom
//! traits a backend holds for one user, which a scheduled (out-of-app) slot
//! reads while the user is away (ST-1818). It evaluates nothing: evaluation is
//! [`crate::sdk::RevTurbineCustomerSdk`].
//!
//! Each method is the counterpart of the camelCase method on the Node server
//! client (`createClientSession`, `assignSeatType`, `setBuiltinDimensions`,
//! `getBuiltinDimensions`, `setServerHeldContext`) and of the same snake_case
//! method in the Python package. All three send the same method, path and body
//! bytes and classify the control plane's answers the same way
//! (`tests/parity/fixtures/server_key_calls_request.json` and
//! `server_held_context_request.json`).
//!
//! What a call takes and returns is a generated type from [`crate::types`]
//! wherever one can carry the value: the write of
//! [`RevTurbineServer::set_server_held_context`] is a
//! [`ServerHeldContextWrite`] and its request body is built as a
//! [`ServerHeldContextUpsert`], a built-in dimension write can be built from a
//! [`ServerBuiltinDimensionsWrite`], the three user-context writes return a
//! [`ServerUserContextAssignment`], the read returns a
//! [`ServerUserBuiltinDimensions`], and the client-session mint sends a
//! [`ServerClientSessionCreate`] and returns a [`ServerClientSession`] (inside
//! [`ClientSessionResult`], which only keeps the token out of `Debug`). The
//! request types are closed: an unknown
//! field is refused. The response types are open: a field a newer control
//! plane adds is ignored, at the root and nested. An answer that lacks a
//! required field or holds a value the type does not accept is a typed error
//! with code `invalid_response`. [`BuiltinDimensionsWrite`] stays hand-written
//! because the generated write cannot clear a dimension.
//!
//! Checking the input and building the request need no optional dependency.
//! The built-in HTTPS transport ([`RevTurbineServer::new`]) is behind the
//! `connected-delivery` feature; without it, supply a [`ServerTransport`] to
//! [`RevTurbineServer::with_transport`].

use std::collections::hash_map::RandomState;
use std::fmt;
use std::hash::{BuildHasher, Hasher};

use chrono::SecondsFormat;
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

use crate::canonical_json::canonicalize_json;
use crate::email_type::{DEFAULT_EMAIL_TYPE, EMAIL_TYPES, LEGACY_EMAIL_TYPE_UNKNOWN};
use crate::types::{
    ServerBuiltinDimensionsWrite, ServerClientSession, ServerClientSessionCreate,
    ServerHeldContextUpsert, ServerHeldContextWrite, ServerHeldContextWriteCustomValue,
    ServerUserBuiltinDimensions, ServerUserContextAssignment,
};

const USER_CONTEXTS_PATH: &str = "/api/sdk/user-contexts";
const CLIENT_SESSIONS_PATH: &str = "/api/sdk/client-sessions";
const UNKNOWN_DIMENSION_VALUE: &str = "UNKNOWN_DIMENSION_VALUE";

/// What a client session may do when the caller names no capabilities. The
/// same list as the Node server client's default and the contract's
/// `CLIENT_SESSION_DEFAULT_CAPABILITIES`; it is always sent.
pub const CLIENT_SESSION_DEFAULT_CAPABILITIES: &[&str] = &["context:read"];

/// How every refusal of a server-key call is built: from the status (when a
/// response arrived), the request id and a code.
trait Refusal {
    fn refusal(status: Option<u16>, request_id: &str, code: Option<&str>) -> Self;
}

/// The part of the status mapping every server-key call shares. `None` for a
/// 422, which each call reads its own way.
#[derive(Clone, Copy)]
enum BasicReason {
    InvalidRequest,
    Unauthorized,
    Forbidden,
    RequestFailed,
}

impl BasicReason {
    fn of(status: Option<u16>, code: Option<&str>) -> Option<Self> {
        match (status, code) {
            (None, Some("transport_failed")) => Some(Self::RequestFailed),
            (None, _) | (Some(400), _) => Some(Self::InvalidRequest),
            (Some(401), _) => Some(Self::Unauthorized),
            (Some(403), _) => Some(Self::Forbidden),
            (Some(422), _) => None,
            _ => Some(Self::RequestFailed),
        }
    }
}

/// Defines the error of one server-key call: its fields, `Display` and
/// `std::error::Error`.
macro_rules! server_call_error {
    ($(#[$doc:meta])* $name:ident, $what:literal $(, $reason:ty)?) => {
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq)]
        pub struct $name {
            $(
                /// Typed classification of the refusal.
                pub reason: $reason,
            )?
            /// HTTP status returned by the control plane; `None` when no response arrived.
            pub status: Option<u16>,
            /// Correlation id sent as `x-request-id` (generated even when nothing was sent).
            pub request_id: String,
            /// A machine-readable code: the control plane's (upper case), or
            /// the SDK's own lower-case code when it refused the input, the
            /// transport failed or a success answer could not be read.
            pub code: Option<String>,
        }

        impl Refusal for $name {
            fn refusal(status: Option<u16>, request_id: &str, code: Option<&str>) -> Self {
                Self {
                    $(reason: <$reason>::of(status, code),)?
                    status,
                    request_id: request_id.to_owned(),
                    code: code.map(str::to_owned),
                }
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                match (self.status, &self.code) {
                    (Some(status), _) => {
                        write!(f, concat!("RevTurbine ", $what, " failed (status {})"), status)
                    }
                    (None, code) => write!(
                        f,
                        concat!("RevTurbine ", $what, " failed ({})"),
                        code.as_deref().unwrap_or("not sent")
                    ),
                }
            }
        }

        impl std::error::Error for $name {}
    };
}

server_call_error!(
    /// A client-session mint ([`RevTurbineServer::create_client_session`])
    /// failed.
    ///
    /// Carries the HTTP status when a response arrived and the request id:
    /// never the server key, the request or the response body. With no status,
    /// `code` says why nothing was answered (`invalid_body`: the request is
    /// not a [`ServerClientSessionCreate`], for example a blank subject or an
    /// environment name outside its pattern; `endpoint_invalid`,
    /// `credential_invalid` or `transport_failed`). A success answer that is
    /// not a [`ServerClientSession`] has the status and the code
    /// `invalid_response`. The
    /// control plane's own error code is not read, as in the Node SDK.
    ClientSessionError,
    "client-session mint"
);

/// Why a seat-type assignment was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum SeatAssignmentErrorReason {
    /// 400, or the SDK refused before sending (no status; the code is
    /// `endpoint_invalid` or `credential_invalid`).
    InvalidRequest,
    /// 401: missing or invalid credential.
    Unauthorized,
    /// 403: the credential is not a server key.
    Forbidden,
    /// 422: the handle is not one of the tenant's current seat types.
    UnknownSeatType,
    /// 422 `UNKNOWN_DIMENSION_VALUE`: a dimension value written with the seat
    /// is outside its vocabulary.
    UnknownDimensionValue,
    /// Any other status, a transport failure (no status, code
    /// `transport_failed`) or an unreadable success body (`invalid_response`).
    RequestFailed,
}

impl SeatAssignmentErrorReason {
    /// The reason as the Node and Python SDKs spell it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::InvalidRequest => "invalid_request",
            Self::Unauthorized => "unauthorized",
            Self::Forbidden => "forbidden",
            Self::UnknownSeatType => "unknown_seat_type",
            Self::UnknownDimensionValue => "unknown_dimension_value",
            Self::RequestFailed => "request_failed",
        }
    }

    fn of(status: Option<u16>, code: Option<&str>) -> Self {
        match BasicReason::of(status, code) {
            Some(BasicReason::InvalidRequest) => Self::InvalidRequest,
            Some(BasicReason::Unauthorized) => Self::Unauthorized,
            Some(BasicReason::Forbidden) => Self::Forbidden,
            Some(BasicReason::RequestFailed) => Self::RequestFailed,
            None if code == Some(UNKNOWN_DIMENSION_VALUE) => Self::UnknownDimensionValue,
            None => Self::UnknownSeatType,
        }
    }
}

server_call_error!(
    /// A seat-type assignment ([`RevTurbineServer::assign_seat_type`]) was
    /// refused.
    ///
    /// Carries a typed reason, the HTTP status when a response arrived, the
    /// control plane's machine-readable code when it sent one and the request
    /// id: never the server key or the free-text response message.
    SeatAssignmentError,
    "seat-type assignment",
    SeatAssignmentErrorReason
);

/// Why a built-in dimension write was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum DimensionWriteErrorReason {
    /// 400 (an empty user id, no dimension named, `seat_type` or an unknown
    /// key), or the SDK refused before sending (no status; the code is
    /// `endpoint_invalid` or `credential_invalid`).
    InvalidRequest,
    /// 401: missing or invalid credential.
    Unauthorized,
    /// 403: the credential is not a server key.
    Forbidden,
    /// 422: a value is outside its dimension's vocabulary.
    UnknownDimensionValue,
    /// Any other status, a transport failure (no status, code
    /// `transport_failed`) or an unreadable success body (`invalid_response`).
    RequestFailed,
}

impl DimensionWriteErrorReason {
    /// The reason as the Node and Python SDKs spell it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::InvalidRequest => "invalid_request",
            Self::Unauthorized => "unauthorized",
            Self::Forbidden => "forbidden",
            Self::UnknownDimensionValue => "unknown_dimension_value",
            Self::RequestFailed => "request_failed",
        }
    }

    fn of(status: Option<u16>, code: Option<&str>) -> Self {
        match BasicReason::of(status, code) {
            Some(BasicReason::InvalidRequest) => Self::InvalidRequest,
            Some(BasicReason::Unauthorized) => Self::Unauthorized,
            Some(BasicReason::Forbidden) => Self::Forbidden,
            Some(BasicReason::RequestFailed) => Self::RequestFailed,
            None => Self::UnknownDimensionValue,
        }
    }
}

server_call_error!(
    /// A built-in dimension write
    /// ([`RevTurbineServer::set_builtin_dimensions`]) was refused. Same fields
    /// as [`SeatAssignmentError`].
    DimensionWriteError,
    "built-in dimension write",
    DimensionWriteErrorReason
);

/// Why a built-in dimension read was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum BuiltinDimensionsErrorReason {
    /// 400, or the SDK refused before sending (no status; the code is
    /// `user_id_invalid` for a user id of `.` or `..`, `endpoint_invalid` or
    /// `credential_invalid`).
    InvalidRequest,
    /// 401: missing or invalid credential.
    Unauthorized,
    /// 403: the credential is not a server key.
    Forbidden,
    /// Any other status, a transport failure (no status, code
    /// `transport_failed`) or an unreadable success body (`invalid_response`).
    RequestFailed,
}

impl BuiltinDimensionsErrorReason {
    /// The reason as the Node and Python SDKs spell it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::InvalidRequest => "invalid_request",
            Self::Unauthorized => "unauthorized",
            Self::Forbidden => "forbidden",
            Self::RequestFailed => "request_failed",
        }
    }

    fn of(status: Option<u16>, code: Option<&str>) -> Self {
        match BasicReason::of(status, code) {
            Some(BasicReason::InvalidRequest) => Self::InvalidRequest,
            Some(BasicReason::Unauthorized) => Self::Unauthorized,
            Some(BasicReason::Forbidden) => Self::Forbidden,
            Some(BasicReason::RequestFailed) | None => Self::RequestFailed,
        }
    }
}

server_call_error!(
    /// A built-in dimension read
    /// ([`RevTurbineServer::get_builtin_dimensions`]) was refused. Same fields
    /// as [`SeatAssignmentError`].
    BuiltinDimensionsError,
    "built-in dimension read",
    BuiltinDimensionsErrorReason
);

/// A minted client session: a short-lived, opaque browser token.
///
/// Holds the generated [`ServerClientSession`] and differs from it in one
/// way: `Debug` does not print the token, so a logged result is not a logged
/// credential. Read the token with [`ClientSessionResult::client_token`] and
/// hand it to the frontend.
#[derive(Clone)]
pub struct ClientSessionResult(ServerClientSession);

impl ClientSessionResult {
    /// The opaque `rt_client_` token to hand to the browser. A credential:
    /// never log it.
    pub fn client_token(&self) -> &str {
        &self.0.client_token
    }

    /// When the token expires.
    pub fn expires_at(&self) -> chrono::DateTime<chrono::Utc> {
        self.0.expires_at
    }

    /// The generated model itself, for example to serialize as the answer to
    /// your frontend. Its own `Debug` prints the token.
    pub fn into_inner(self) -> ServerClientSession {
        self.0
    }
}

impl From<ClientSessionResult> for ServerClientSession {
    fn from(session: ClientSessionResult) -> Self {
        session.0
    }
}

impl fmt::Debug for ClientSessionResult {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ClientSessionResult")
            .field("expires_at", &self.0.expires_at)
            .finish_non_exhaustive()
    }
}

/// Only the subject: the environment is the server key's default and the
/// capabilities are [`CLIENT_SESSION_DEFAULT_CAPABILITIES`]. Fails when the
/// subject is empty or only white space.
impl std::str::FromStr for ServerClientSessionCreate {
    type Err = crate::types::error::ConversionError;

    fn from_str(subject: &str) -> Result<Self, Self::Err> {
        Ok(Self {
            subject: subject.parse()?,
            environment_id: None,
            surface: None,
            capabilities: None,
        })
    }
}

/// Only the subject, as [`str::parse`] reads it.
impl TryFrom<&str> for ServerClientSessionCreate {
    type Error = crate::types::error::ConversionError;

    fn try_from(subject: &str) -> Result<Self, Self::Error> {
        subject.parse()
    }
}

/// Only the subject, as from a `&str`.
impl TryFrom<String> for ServerClientSessionCreate {
    type Error = crate::types::error::ConversionError;

    fn try_from(subject: String) -> Result<Self, Self::Error> {
        subject.parse()
    }
}

/// A copy of a request you keep.
impl From<&ServerClientSessionCreate> for ServerClientSessionCreate {
    fn from(request: &ServerClientSessionCreate) -> Self {
        request.clone()
    }
}

/// The request as JSON, with plain strings:
/// `json!({ "subject": "user_123", "environment_id": "production" })`. Fails
/// on anything the request type refuses: a blank subject, an environment name
/// outside its pattern, an unknown field.
impl TryFrom<Value> for ServerClientSessionCreate {
    type Error = serde_json::Error;

    fn try_from(request: Value) -> Result<Self, Self::Error> {
        serde_json::from_value(request)
    }
}

/// Built-in dimension values to write for one user, in the order they were
/// named: the order they are sent in.
///
/// Settable dimensions: `subscription_state`, `trial_type`, `billing_health`,
/// `activity_level`, `buyer_role`, `email_type`, `region`, `device_type`, each
/// with a value from its closed vocabulary. The control plane refuses any
/// other key or value.
///
/// Build one from the generated [`ServerBuiltinDimensionsWrite`] with `From`
/// to have the vocabulary checked by the compiler, then [`Self::clear`] what
/// should be cleared: the generated type has no way to say "clear", which is
/// why this one is hand-written.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BuiltinDimensionsWrite {
    entries: Vec<(String, Option<String>)>,
}

impl BuiltinDimensionsWrite {
    /// A write that names no dimension yet.
    pub fn new() -> Self {
        Self::default()
    }

    /// Set `dimension` to `value`. Naming a dimension again replaces its value
    /// and keeps its place.
    pub fn set(self, dimension: impl Into<String>, value: impl Into<String>) -> Self {
        self.put(dimension.into(), Some(value.into()))
    }

    /// Clear `dimension`: its customer-set value and its pin.
    pub fn clear(self, dimension: impl Into<String>) -> Self {
        self.put(dimension.into(), None)
    }

    fn put(mut self, dimension: String, value: Option<String>) -> Self {
        match self.entries.iter_mut().find(|(key, _)| *key == dimension) {
            Some(entry) => entry.1 = value,
            None => self.entries.push((dimension, value)),
        }
        self
    }

    /// The JSON object sent as `builtin_dimensions`. A retired Email Type
    /// `unknown` goes out as `business`, placed last, as the Node SDK sends it.
    fn to_json(&self) -> String {
        let retired = |entry: &&(String, Option<String>)| {
            entry.0 == "email_type" && entry.1.as_deref() == Some(LEGACY_EMAIL_TYPE_UNKNOWN)
        };
        let mut members: Vec<String> = self
            .entries
            .iter()
            .filter(|entry| !retired(entry))
            .map(|(key, value)| {
                let value = value
                    .as_deref()
                    .map_or_else(|| "null".to_owned(), json_text);
                format!("{}:{value}", json_text(key))
            })
            .collect();
        if self.entries.iter().any(|entry| retired(&entry)) {
            members.push(format!("\"email_type\":{}", json_text(DEFAULT_EMAIL_TYPE)));
        }
        format!("{{{}}}", members.join(","))
    }
}

/// The dimensions the generated write sets, in the order the control plane's
/// schema declares them: the order the Python SDK sends the same generated
/// write in. A dimension left `None` is not named.
impl From<&ServerBuiltinDimensionsWrite> for BuiltinDimensionsWrite {
    fn from(write: &ServerBuiltinDimensionsWrite) -> Self {
        fn text<T: Serialize>(value: &Option<T>) -> Option<String> {
            let value = serde_json::to_value(value.as_ref()?).ok()?;
            value.as_str().map(str::to_owned)
        }
        let named = [
            ("activity_level", text(&write.activity_level)),
            ("subscription_state", text(&write.subscription_state)),
            ("trial_type", text(&write.trial_type)),
            ("buyer_role", text(&write.buyer_role)),
            ("email_type", text(&write.email_type)),
            ("billing_health", text(&write.billing_health)),
            ("region", text(&write.region)),
            ("device_type", text(&write.device_type)),
        ];
        let entries = named
            .into_iter()
            .filter_map(|(dimension, value)| Some((dimension.to_owned(), Some(value?))))
            .collect();
        Self { entries }
    }
}

impl From<ServerBuiltinDimensionsWrite> for BuiltinDimensionsWrite {
    fn from(write: ServerBuiltinDimensionsWrite) -> Self {
        Self::from(&write)
    }
}

impl From<&BuiltinDimensionsWrite> for BuiltinDimensionsWrite {
    fn from(write: &BuiltinDimensionsWrite) -> Self {
        write.clone()
    }
}

/// Options of [`RevTurbineServer::assign_seat_type`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AssignSeatTypeOptions {
    /// Built-in dimension values to write in the same call as the seat.
    pub builtin_dimensions: Option<BuiltinDimensionsWrite>,
    /// Pin the `builtin_dimensions` written in this call. Ignored when
    /// `builtin_dimensions` is `None`.
    pub override_: bool,
}

/// Why a server-held context write was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum ServerHeldContextErrorReason {
    /// The SDK refused the input before sending (no status; the code is one of
    /// `user_id_required`, `empty_write`, `invalid_number`, `invalid_body`,
    /// `endpoint_invalid`, `credential_invalid`), or the control plane
    /// answered 400, or 422 with a code that has no reason of its own.
    InvalidRequest,
    /// 401: missing or invalid credential.
    Unauthorized,
    /// 403: the credential is not a server key.
    Forbidden,
    /// 422 `OBSERVED_AT_IN_FUTURE`.
    ObservedAtInFuture,
    /// 422 `UNKNOWN_ENTITLEMENT`: a usage entry names no current entitlement.
    UnknownEntitlement,
    /// 422 `UNAPPROVED_TRAIT`: a custom trait is not an approved variable.
    UnapprovedTrait,
    /// 409 `SERVER_HELD_WRITE_CONFLICT`: the stored values changed while this
    /// write was merged. Send it again; a repeat is harmless.
    Conflict,
    /// Any other status, a transport failure (no status, code
    /// `transport_failed`) or an unreadable success body (`invalid_response`).
    RequestFailed,
}

impl ServerHeldContextErrorReason {
    /// The reason as the Node and Python SDKs spell it.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::InvalidRequest => "invalid_request",
            Self::Unauthorized => "unauthorized",
            Self::Forbidden => "forbidden",
            Self::ObservedAtInFuture => "observed_at_in_future",
            Self::UnknownEntitlement => "unknown_entitlement",
            Self::UnapprovedTrait => "unapproved_trait",
            Self::Conflict => "conflict",
            Self::RequestFailed => "request_failed",
        }
    }

    fn of(status: Option<u16>, code: Option<&str>) -> Self {
        match (status, code) {
            (None, Some("transport_failed")) => Self::RequestFailed,
            (None, _) | (Some(400), _) => Self::InvalidRequest,
            (Some(401), _) => Self::Unauthorized,
            (Some(403), _) => Self::Forbidden,
            (Some(409), Some("SERVER_HELD_WRITE_CONFLICT")) => Self::Conflict,
            (Some(422), Some("OBSERVED_AT_IN_FUTURE")) => Self::ObservedAtInFuture,
            (Some(422), Some("UNKNOWN_ENTITLEMENT")) => Self::UnknownEntitlement,
            (Some(422), Some("UNAPPROVED_TRAIT")) => Self::UnapprovedTrait,
            (Some(422), _) => Self::InvalidRequest,
            _ => Self::RequestFailed,
        }
    }
}

/// A server-held context write was refused, by the SDK or the control plane.
///
/// Carries only a typed reason, the HTTP status when a response arrived, a
/// machine-readable code and the request id sent as `x-request-id`: never the
/// server key, the values sent or the free-text response message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerHeldContextError {
    /// Typed classification of the refusal.
    pub reason: ServerHeldContextErrorReason,
    /// HTTP status returned by the control plane; `None` when no response arrived.
    pub status: Option<u16>,
    /// Correlation id sent as `x-request-id` (generated even when nothing was sent).
    pub request_id: String,
    /// The control plane's error code (upper case), or the SDK's own
    /// lower-case code when it refused the input or the transport failed.
    pub code: Option<String>,
}

impl ServerHeldContextError {
    fn new(status: Option<u16>, request_id: &str, code: Option<&str>) -> Self {
        Self {
            reason: ServerHeldContextErrorReason::of(status, code),
            status,
            request_id: request_id.to_owned(),
            code: code.map(str::to_owned),
        }
    }
}

impl Refusal for ServerHeldContextError {
    fn refusal(status: Option<u16>, request_id: &str, code: Option<&str>) -> Self {
        Self::new(status, request_id, code)
    }
}

impl fmt::Display for ServerHeldContextError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match (self.status, &self.code) {
            (Some(status), _) => write!(
                f,
                "RevTurbine server-held context write failed (status {status})"
            ),
            (None, code) => write!(
                f,
                "RevTurbine server-held context write failed ({})",
                code.as_deref().unwrap_or("not sent")
            ),
        }
    }
}

impl std::error::Error for ServerHeldContextError {}

/// One checked request to the control plane. Intentionally not `Debug`: it
/// holds the credential.
pub struct ServerRequest {
    /// `"POST"` or `"GET"`.
    pub method: &'static str,
    /// Destination: the endpoint followed by the path of the call.
    pub url: String,
    /// The server key, sent as `Authorization: Bearer`.
    pub bearer: String,
    /// Sent as `x-request-id`.
    pub request_id: String,
    /// The JSON body of a `POST`, sent as `application/json`. Empty for a
    /// `GET`, which sends no body.
    pub body: String,
}

impl ServerRequest {
    /// The headers every transport sends: `Authorization`, `Content-Type`
    /// (not on a `GET`), `Accept` and `X-Request-Id`. Holds the credential:
    /// never log it.
    pub fn headers(&self) -> Vec<(&'static str, String)> {
        let mut headers = vec![("Authorization", format!("Bearer {}", self.bearer))];
        if self.method != "GET" {
            headers.push(("Content-Type", "application/json".to_owned()));
        }
        headers.push(("Accept", "application/json".to_owned()));
        headers.push(("X-Request-Id", self.request_id.clone()));
        headers
    }
}

/// The status and raw body of the control plane's answer.
pub struct ServerResponse {
    /// HTTP status.
    pub status: u16,
    /// Raw bytes.
    pub body: Vec<u8>,
}

/// A transport could not deliver the request. Carries no detail on purpose: a
/// transport error can quote the request.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ServerTransportError;

/// Sends one request without following redirects and returns one response.
pub trait ServerTransport: Send + Sync {
    /// Send `request` with its [`ServerRequest::method`], its
    /// [`ServerRequest::headers`] and, unless it is a `GET`, its body.
    fn send(&self, request: &ServerRequest) -> Result<ServerResponse, ServerTransportError>;
}

/// Native TLS-backed transport, limited to one response and 1 MiB.
#[cfg(feature = "connected-delivery")]
pub struct HttpServerTransport;

#[cfg(feature = "connected-delivery")]
impl ServerTransport for HttpServerTransport {
    fn send(&self, request: &ServerRequest) -> Result<ServerResponse, ServerTransportError> {
        use std::io::Read;
        let agent = ureq::AgentBuilder::new()
            .redirects(0)
            .timeout(std::time::Duration::from_secs(10))
            .build();
        let mut call = agent.request(request.method, &request.url);
        for (name, value) in request.headers() {
            call = call.set(name, &value);
        }
        let answer = if request.method == "GET" {
            call.call()
        } else {
            call.send_string(&request.body)
        };
        let response = match answer {
            Ok(response) | Err(ureq::Error::Status(_, response)) => response,
            Err(_) => return Err(ServerTransportError),
        };
        let status = response.status();
        const LIMIT: u64 = 1024 * 1024;
        let mut body = Vec::new();
        response
            .into_reader()
            .take(LIMIT + 1)
            .read_to_end(&mut body)
            .map_err(|_| ServerTransportError)?;
        if body.len() as u64 > LIMIT {
            return Err(ServerTransportError);
        }
        Ok(ServerResponse { status, body })
    }
}

/// The RevTurbine server-side client. Holds the server key; the tenant is
/// taken from that key and is never a parameter.
pub struct RevTurbineServer {
    endpoint: String,
    api_key: String,
    transport: Box<dyn ServerTransport>,
}

impl fmt::Debug for RevTurbineServer {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("RevTurbineServer")
            .field("endpoint", &self.endpoint)
            .finish_non_exhaustive()
    }
}

impl RevTurbineServer {
    /// A client that sends over the built-in HTTPS transport.
    ///
    /// `endpoint` is the base URL of the RevTurbine API, `https` only, for
    /// example `https://revturbine.com/app`; one trailing slash is ignored.
    /// `api_key` is your **server key** (`rtk_…`, type `server`).
    #[cfg(feature = "connected-delivery")]
    pub fn new(endpoint: impl Into<String>, api_key: impl Into<String>) -> Self {
        Self::with_transport(endpoint, api_key, Box::new(HttpServerTransport))
    }

    /// A client that sends through `transport`, for tests or a build without
    /// the `connected-delivery` feature.
    pub fn with_transport(
        endpoint: impl Into<String>,
        api_key: impl Into<String>,
        transport: Box<dyn ServerTransport>,
    ) -> Self {
        let endpoint = endpoint.into();
        Self {
            endpoint: endpoint
                .strip_suffix('/')
                .map(str::to_owned)
                .unwrap_or(endpoint),
            api_key: api_key.into(),
            transport,
        }
    }

    /// Send the plan, usage and approved custom traits held for one user.
    ///
    /// Calls `POST /api/sdk/user-contexts` with `{user_id, plan?, usage?,
    /// custom?, observed_at?}`, authenticated by the server key. The seat
    /// assignment and built-in dimensions are untouched. `context` must name
    /// at least one of `plan`, `usage` or `custom`; every usage key must be a
    /// current entitlement of the tenant and every custom trait an approved
    /// custom personalization variable.
    ///
    /// `context` is the generated [`ServerHeldContextWrite`]: `plan` is
    /// `Some(Some(plan))` to set it, `Some(None)` to clear the stored plan and
    /// `None` to leave it alone; a `usage` or `custom` entry of `None` clears
    /// that entry, and entries not named are kept. Its keys and strings are
    /// checked when they are built (`"ai_credits".parse()?`), so a value the
    /// control plane's schema refuses cannot be sent.
    ///
    /// Returns the user's server-written state, the generated
    /// [`ServerUserContextAssignment`] (`tenant_id`, `user_id`, `updated_at`,
    /// `seat_type_handle`, `builtin_dimensions`, `overrides`). The server-held
    /// values are not echoed back.
    ///
    /// # Errors
    /// [`ServerHeldContextError`] when the SDK or the control plane refuses
    /// the write. [`ServerHeldContextErrorReason::Conflict`] is safe to send
    /// again. An answer that is not a [`ServerUserContextAssignment`] is
    /// `RequestFailed` with code `invalid_response`.
    ///
    /// # Example
    /// ```no_run
    /// # #[cfg(feature = "connected-delivery")]
    /// # fn main() -> Result<(), revturbine::server::ServerHeldContextError> {
    /// use revturbine::server::RevTurbineServer;
    /// use revturbine::types::ServerHeldContextWrite;
    ///
    /// let server = RevTurbineServer::new("https://revturbine.com/app", "rtk_...");
    /// // Clear the stored plan.
    /// let clear = ServerHeldContextWrite { plan: Some(None), ..Default::default() };
    /// let state = server.set_server_held_context("user_123", &clear)?;
    /// # let _ = state.updated_at;
    /// # Ok(())
    /// # }
    /// # #[cfg(not(feature = "connected-delivery"))]
    /// # fn main() {}
    /// ```
    pub fn set_server_held_context(
        &self,
        user_id: &str,
        context: &ServerHeldContextWrite,
    ) -> Result<ServerUserContextAssignment, ServerHeldContextError> {
        let request_id = new_request_id();
        let refuse = |code: &str| ServerHeldContextError::new(None, &request_id, Some(code));

        // Same checks, same order, as the Node and Python server SDKs.
        if is_js_blank(user_id) {
            return Err(refuse("user_id_required"));
        }
        if context.plan.is_none() && context.usage.is_empty() && context.custom.is_empty() {
            return Err(refuse("empty_write"));
        }
        let non_finite_usage =
            context.usage.values().flatten().any(|entry| {
                !entry.amount.is_finite() || entry.limit.is_some_and(|v| !v.is_finite())
            });
        let non_finite_trait = context.custom.values().flatten().any(
            |value| matches!(value, ServerHeldContextWriteCustomValue::Number(n) if !n.is_finite()),
        );
        if non_finite_usage || non_finite_trait {
            return Err(refuse("invalid_number"));
        }
        // The body is the generated request type, `ServerHeldContextUpsert`:
        // the write plus `user_id`, read into it so that a value the request
        // schema refuses is not sent. It leaves out what was not set: an unset
        // plan, an empty map.
        let Ok(Value::Object(mut named)) = serde_json::to_value(context) else {
            return Err(refuse("invalid_body"));
        };
        named.insert("user_id".into(), Value::String(user_id.to_owned()));
        let upsert: ServerHeldContextUpsert =
            serde_json::from_value(Value::Object(named)).map_err(|_| refuse("invalid_body"))?;
        let Ok(Value::Object(mut body)) = serde_json::to_value(&upsert) else {
            return Err(refuse("invalid_body"));
        };
        if let Some(observed_at) = upsert.observed_at {
            // Written by hand: the generated type's own text drops a zero
            // fraction (`…:00Z`); the wire text is JavaScript's
            // `Date#toISOString`, always milliseconds (`…:00.000Z`).
            let text = observed_at.to_rfc3339_opts(SecondsFormat::Millis, true);
            body.insert("observed_at".into(), Value::String(text));
        }
        // Canonical JSON (RFC 8785): the bytes the other server SDKs send,
        // whatever order the generated maps iterate in.
        let serialized =
            canonicalize_json(&Value::Object(body)).map_err(|_| refuse("invalid_body"))?;

        let (status, parsed) = self.call::<ServerHeldContextError>(
            &request_id,
            "POST",
            USER_CONTEXTS_PATH,
            serialized,
        )?;
        let (status, ok) = (Some(status), (200..300).contains(&status));
        if !ok {
            let code = parsed["code"].as_str().filter(|code| {
                (1..=64).contains(&code.len())
                    && code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
            });
            return Err(ServerHeldContextError::new(status, &request_id, code));
        }
        let invalid_response =
            || ServerHeldContextError::new(status, &request_id, Some("invalid_response"));
        let Value::Object(mut state) = parsed else {
            return Err(invalid_response());
        };
        // The retired Email Type `unknown` reads as `business` (ST-1810).
        if let Some(email_type) = state
            .get_mut("builtin_dimensions")
            .and_then(|dimensions| dimensions.get_mut("email_type"))
            .filter(|value| value.as_str() == Some(LEGACY_EMAIL_TYPE_UNKNOWN))
        {
            *email_type = Value::String(DEFAULT_EMAIL_TYPE.to_owned());
        }
        serde_json::from_value(Value::Object(state)).map_err(|_| invalid_response())
    }

    /// Check the endpoint and key, send once and return the status and the
    /// parsed JSON (`Null` when the body is not JSON).
    fn call<E: Refusal>(
        &self,
        request_id: &str,
        method: &'static str,
        path: &str,
        body: String,
    ) -> Result<(u16, Value), E> {
        let refuse = |code: &str| E::refusal(None, request_id, Some(code));
        if !valid_endpoint(&self.endpoint) {
            return Err(refuse("endpoint_invalid"));
        }
        if self.api_key.is_empty() || !self.api_key.bytes().all(|b| b.is_ascii_graphic()) {
            return Err(refuse("credential_invalid"));
        }
        let response = self
            .transport
            .send(&ServerRequest {
                method,
                url: format!("{}{path}", self.endpoint),
                bearer: self.api_key.clone(),
                request_id: request_id.to_owned(),
                body,
            })
            .map_err(|_| refuse("transport_failed"))?;
        let parsed = serde_json::from_slice(&response.body).unwrap_or(Value::Null);
        Ok((response.status, parsed))
    }

    /// Send a user-context call and read the generated type a success answers with.
    fn user_state<E: Refusal, T: DeserializeOwned>(
        &self,
        request_id: &str,
        method: &'static str,
        path: &str,
        body: String,
    ) -> Result<T, E> {
        let (status, parsed) = self.call::<E>(request_id, method, path, body)?;
        if !(200..300).contains(&status) {
            return Err(E::refusal(
                Some(status),
                request_id,
                parsed.get("code").and_then(Value::as_str),
            ));
        }
        let Value::Object(mut state) = parsed else {
            return Err(E::refusal(
                Some(status),
                request_id,
                Some("invalid_response"),
            ));
        };
        // The retired Email Type `unknown` reads as `business` (ST-1810); a
        // value that is neither current nor `unknown` is left out, as the
        // Node SDK reads it.
        if let Some(Value::Object(dimensions)) = state.get_mut("builtin_dimensions") {
            let received = dimensions.get("email_type").map(|value| value.as_str());
            match received {
                None => {}
                Some(Some(current)) if EMAIL_TYPES.contains(&current) => {}
                Some(Some(LEGACY_EMAIL_TYPE_UNKNOWN)) => {
                    dimensions.insert("email_type".into(), DEFAULT_EMAIL_TYPE.into());
                }
                Some(_) => {
                    dimensions.remove("email_type");
                }
            }
        }
        // The cause is dropped on purpose: a serde error can quote the answer.
        serde_json::from_value(Value::Object(state))
            .map_err(|_| E::refusal(Some(status), request_id, Some("invalid_response")))
    }

    /// Mint a short-lived, browser-safe client-session token for one end user.
    ///
    /// Calls `POST /api/sdk/client-sessions`, authenticated by the server key.
    /// The request body is the generated [`ServerClientSessionCreate`]
    /// (`{subject, environment_id?, surface?, capabilities}`) and the answer is
    /// read as the generated [`ServerClientSession`]. Your backend attests the
    /// user, mints the token and returns it to its frontend, which
    /// authenticates `GET /api/sdk/client-context` with it. The browser never
    /// mints a token.
    ///
    /// `request` is anything that can become a [`ServerClientSessionCreate`]:
    ///
    /// - a subject (`&str` or `String`): the end user the token is for;
    /// - `serde_json::json!({ "subject": …, "environment_id": …, "surface": …,
    ///   "capabilities": […] })`, with plain strings;
    /// - a [`ServerClientSessionCreate`], owned or borrowed.
    ///
    /// With no `capabilities`, [`CLIENT_SESSION_DEFAULT_CAPABILITIES`]
    /// (`["context:read"]`) is sent.
    ///
    /// # Errors
    /// [`ClientSessionError`] when the mint fails. It carries the status and
    /// the request id, never the key. A request the generated type does not
    /// accept (a blank subject, an environment name outside its pattern, an
    /// unknown field) is refused before anything is sent, with no status and
    /// the code `invalid_body`.
    ///
    /// # Example
    /// ```no_run
    /// # #[cfg(feature = "connected-delivery")]
    /// # fn main() -> Result<(), revturbine::server::ClientSessionError> {
    /// use revturbine::server::RevTurbineServer;
    /// use serde_json::json;
    ///
    /// let server = RevTurbineServer::new("https://revturbine.com/app", "rtk_...");
    /// let session = server.create_client_session("user_123")?;
    /// // Return session.client_token() to the frontend.
    /// # let _ = session;
    ///
    /// let scoped = server.create_client_session(json!({
    ///     "subject": "user_123",
    ///     "environment_id": "staging",
    ///     "surface": "billing",
    /// }))?;
    /// # let _ = scoped;
    /// # Ok(())
    /// # }
    /// # #[cfg(not(feature = "connected-delivery"))]
    /// # fn main() {}
    /// ```
    pub fn create_client_session<R>(
        &self,
        request: R,
    ) -> Result<ClientSessionResult, ClientSessionError>
    where
        R: TryInto<ServerClientSessionCreate>,
    {
        let request_id = new_request_id();
        let refuse = |code: &str| ClientSessionError::refusal(None, &request_id, Some(code));
        // The cause is dropped on purpose: a conversion error can quote the values.
        let mut create: ServerClientSessionCreate =
            request.try_into().map_err(|_| refuse("invalid_body"))?;
        if create.capabilities.is_none() {
            // Always sent, as the Node server client sends it.
            create.capabilities = Some(
                CLIENT_SESSION_DEFAULT_CAPABILITIES
                    .iter()
                    .map(|&capability| capability.to_owned())
                    .collect(),
            );
        }
        // The body is the generated request type as it serializes, written in
        // the Node server client's key order so that the bytes are the same.
        // The type itself lists its fields alphabetically.
        let Ok(Value::Object(mut fields)) = serde_json::to_value(&create) else {
            return Err(refuse("invalid_body"));
        };
        let mut members = Vec::with_capacity(fields.len());
        for key in ["subject", "environment_id", "surface", "capabilities"] {
            if let Some(value) = fields.remove(key) {
                members.push(format!("{}:{value}", json_text(key)));
            }
        }
        // A field a later request type adds is sent too, after the four.
        for (key, value) in &fields {
            members.push(format!("{}:{value}", json_text(key)));
        }
        let body = format!("{{{}}}", members.join(","));

        let (status, parsed) =
            self.call::<ClientSessionError>(&request_id, "POST", CLIENT_SESSIONS_PATH, body)?;
        if !(200..300).contains(&status) {
            return Err(ClientSessionError::refusal(Some(status), &request_id, None));
        }
        // The cause is dropped on purpose: a serde error can quote the answer.
        serde_json::from_value::<ServerClientSession>(parsed)
            .map(ClientSessionResult)
            .map_err(|_| {
                ClientSessionError::refusal(Some(status), &request_id, Some("invalid_response"))
            })
    }

    /// The body of a seat or dimension write, in the Node server client's key
    /// order: `user_id`, `seat_type_handle`, `builtin_dimensions`, `override`.
    fn user_context_body(
        user_id: &str,
        seat: Option<Option<&str>>,
        dimensions: Option<(&BuiltinDimensionsWrite, bool)>,
    ) -> String {
        let mut body = format!("{{\"user_id\":{}", json_text(user_id));
        if let Some(handle) = seat {
            let handle = handle.map_or_else(|| "null".to_owned(), json_text);
            body.push_str(&format!(",\"seat_type_handle\":{handle}"));
        }
        if let Some((dimensions, pinned)) = dimensions {
            body.push_str(&format!(
                ",\"builtin_dimensions\":{},\"override\":{pinned}",
                dimensions.to_json()
            ));
        }
        body.push('}');
        body
    }

    /// Assign a user's seat type, or clear it with `None`.
    ///
    /// Calls `POST /api/sdk/user-contexts` with `{user_id, seat_type_handle}`,
    /// authenticated by the server key. A seat assignment is written only by
    /// your backend: the browser SDK cannot set it, and the endpoint refuses
    /// every credential except a server key. `options.builtin_dimensions`
    /// writes built-in dimension values in the same call; see
    /// [`RevTurbineServer::set_builtin_dimensions`].
    ///
    /// Returns the user's server-written state, the generated
    /// [`ServerUserContextAssignment`] (`tenant_id`, `user_id`, `updated_at`,
    /// `seat_type_handle`, `builtin_dimensions`, `overrides`).
    ///
    /// # Errors
    /// [`SeatAssignmentError`] when the write is refused.
    /// [`SeatAssignmentErrorReason::UnknownSeatType`] is a handle that is not
    /// one of the tenant's current seat types. An answer that is not a
    /// [`ServerUserContextAssignment`] is `RequestFailed` with code
    /// `invalid_response`.
    ///
    /// # Example
    /// ```no_run
    /// # #[cfg(feature = "connected-delivery")]
    /// # fn main() -> Result<(), revturbine::server::SeatAssignmentError> {
    /// use revturbine::server::{AssignSeatTypeOptions, RevTurbineServer};
    ///
    /// let server = RevTurbineServer::new("https://revturbine.com/app", "rtk_...");
    /// server.assign_seat_type("user_123", Some("admin"), &AssignSeatTypeOptions::default())?;
    /// // Clear the assignment.
    /// server.assign_seat_type("user_123", None, &AssignSeatTypeOptions::default())?;
    /// # Ok(())
    /// # }
    /// # #[cfg(not(feature = "connected-delivery"))]
    /// # fn main() {}
    /// ```
    pub fn assign_seat_type(
        &self,
        user_id: &str,
        seat_type_handle: Option<&str>,
        options: &AssignSeatTypeOptions,
    ) -> Result<ServerUserContextAssignment, SeatAssignmentError> {
        let dimensions = options
            .builtin_dimensions
            .as_ref()
            .map(|dimensions| (dimensions, options.override_));
        let body = Self::user_context_body(user_id, Some(seat_type_handle), dimensions);
        self.user_state(&new_request_id(), "POST", USER_CONTEXTS_PATH, body)
    }

    /// Set a user's built-in segment dimension values from your backend.
    ///
    /// Calls `POST /api/sdk/user-contexts` with `{user_id, builtin_dimensions,
    /// override}`, authenticated by the server key. The write is an upsert per
    /// dimension: a dimension you do not name is left alone, and a cleared one
    /// loses its value and its pin. The seat assignment is untouched.
    ///
    /// `override_` false: the value is delivered until a newer RevTurbine
    /// enrichment change supersedes it, and writing a pinned dimension unpins
    /// it. `override_` true: the values are pinned, and enrichment never
    /// replaces them until you write the dimension again without the flag or
    /// clear it.
    ///
    /// `dimensions` is the generated [`ServerBuiltinDimensionsWrite`] (or a
    /// reference to one), or a [`BuiltinDimensionsWrite`] when a dimension is
    /// to be cleared.
    ///
    /// Returns the user's server-written state, as
    /// [`RevTurbineServer::assign_seat_type`] does.
    ///
    /// # Errors
    /// [`DimensionWriteError`] when the write is refused.
    /// [`DimensionWriteErrorReason::UnknownDimensionValue`] is a value outside
    /// its dimension's vocabulary.
    ///
    /// # Example
    /// ```no_run
    /// # #[cfg(feature = "connected-delivery")]
    /// # fn main() -> Result<(), revturbine::server::DimensionWriteError> {
    /// use revturbine::server::{BuiltinDimensionsWrite, RevTurbineServer};
    /// use revturbine::types::{
    ///     ServerBuiltinDimensionsWrite, ServerBuiltinDimensionsWriteSubscriptionState,
    /// };
    ///
    /// let server = RevTurbineServer::new("https://revturbine.com/app", "rtk_...");
    /// // Your billing system knows better: pin it. The generated write holds
    /// // the vocabulary.
    /// let paid = ServerBuiltinDimensionsWrite {
    ///     subscription_state: Some(ServerBuiltinDimensionsWriteSubscriptionState::Paid),
    ///     ..Default::default()
    /// };
    /// server.set_builtin_dimensions("user_123", &paid, true)?;
    /// // Hand the dimension back to RevTurbine enrichment.
    /// let cleared = BuiltinDimensionsWrite::new().clear("subscription_state");
    /// server.set_builtin_dimensions("user_123", &cleared, false)?;
    /// # Ok(())
    /// # }
    /// # #[cfg(not(feature = "connected-delivery"))]
    /// # fn main() {}
    /// ```
    pub fn set_builtin_dimensions(
        &self,
        user_id: &str,
        dimensions: impl Into<BuiltinDimensionsWrite>,
        override_: bool,
    ) -> Result<ServerUserContextAssignment, DimensionWriteError> {
        let dimensions = dimensions.into();
        let body = Self::user_context_body(user_id, None, Some((&dimensions, override_)));
        self.user_state(&new_request_id(), "POST", USER_CONTEXTS_PATH, body)
    }

    /// Read the control plane's built-in segment dimensions for one user.
    ///
    /// Calls `GET /api/sdk/user-contexts/{user_id}/builtin-dimensions`,
    /// authenticated by the server key. `builtin_dimensions` in the result
    /// holds the values the browser SDK would receive through the client
    /// context; `region` and `device_type` come from a request and are never
    /// present. An unknown user resolves to each dimension's default. Pass it
    /// to local evaluation as `server_builtin_dimensions`: it is overlaid per
    /// key on the app's own values, and the server value wins.
    ///
    /// Returns the generated [`ServerUserBuiltinDimensions`] (`tenant_id`,
    /// `user_id`, `builtin_dimensions`, `resolved_at`).
    ///
    /// # Errors
    /// [`BuiltinDimensionsError`] when the read is refused, or the answer is
    /// not a [`ServerUserBuiltinDimensions`] (`invalid_response`).
    ///
    /// # Example
    /// ```no_run
    /// # #[cfg(feature = "connected-delivery")]
    /// # fn main() -> Result<(), revturbine::server::BuiltinDimensionsError> {
    /// use revturbine::server::RevTurbineServer;
    ///
    /// let server = RevTurbineServer::new("https://revturbine.com/app", "rtk_...");
    /// let resolved = server.get_builtin_dimensions("user_123")?;
    /// let dimensions = &resolved.builtin_dimensions;
    /// # let _ = dimensions;
    /// # Ok(())
    /// # }
    /// # #[cfg(not(feature = "connected-delivery"))]
    /// # fn main() {}
    /// ```
    pub fn get_builtin_dimensions(
        &self,
        user_id: &str,
    ) -> Result<ServerUserBuiltinDimensions, BuiltinDimensionsError> {
        let request_id = new_request_id();
        if user_id == "." || user_id == ".." {
            // A URL parser reads these as path steps, not as a user id.
            return Err(BuiltinDimensionsError::refusal(
                None,
                &request_id,
                Some("user_id_invalid"),
            ));
        }
        let path = format!(
            "{USER_CONTEXTS_PATH}/{}/builtin-dimensions",
            encode_uri_component(user_id)
        );
        self.user_state(&request_id, "GET", &path, String::new())
    }
}

/// `text` as a JSON string, escaped as JavaScript's `JSON.stringify` does.
fn json_text(text: &str) -> String {
    Value::String(text.to_owned()).to_string()
}

/// JavaScript's `encodeURIComponent`: every byte of the UTF-8 text is
/// percent-encoded except letters, digits and `- _ . ! ~ * ' ( )`.
fn encode_uri_component(text: &str) -> String {
    let mut encoded = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{byte:02X}"));
        }
    }
    encoded
}

/// `user_id.trim() === ''` as JavaScript decides it: empty, or only white
/// space and line terminators (ECMA-262 `String.prototype.trim`).
fn is_js_blank(text: &str) -> bool {
    text.chars().all(|c| {
        matches!(
            c,
            '\u{0009}'..='\u{000D}'
                | '\u{0020}'
                | '\u{00A0}'
                | '\u{1680}'
                | '\u{2000}'..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202F}'
                | '\u{205F}'
                | '\u{3000}'
                | '\u{FEFF}'
        )
    })
}

/// A server key is only sent to a plain `https` URL: a host, an optional path
/// prefix, and no user info, query, fragment, white space or control character.
fn valid_endpoint(endpoint: &str) -> bool {
    endpoint.strip_prefix("https://").is_some_and(|rest| {
        !rest.is_empty()
            && !rest.starts_with('/')
            && !endpoint
                .chars()
                .any(|c| (c as u32) < 33 || c as u32 == 127 || matches!(c, '?' | '#' | '@' | '\\'))
    })
}

/// A correlation id: 128 random bits as hex. `RandomState` is seeded from the
/// operating system per instance, which is all a correlation id needs.
fn new_request_id() -> String {
    let word = || RandomState::new().build_hasher().finish();
    format!("{:016x}{:016x}", word(), word())
}
