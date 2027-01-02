//! ST-12122: the server-key calls the Node server client already had.
//!
//! `create_client_session`, `assign_seat_type`, `set_builtin_dimensions` and
//! `get_builtin_dimensions` on `RevTurbineServer`. A fake transport stands in
//! for the control plane: no test opens a socket. Method, path and body bytes
//! are the ones the Node and Python server SDKs send
//! (`tests/parity/fixtures/server_key_calls_request.json`).

use std::sync::{Arc, Mutex};

use revturbine::server::{
    AssignSeatTypeOptions, BuiltinDimensionsErrorReason, BuiltinDimensionsWrite,
    DimensionWriteErrorReason, RevTurbineServer, SeatAssignmentErrorReason, ServerRequest,
    ServerResponse, ServerTransport, ServerTransportError, CLIENT_SESSION_DEFAULT_CAPABILITIES,
};
use revturbine::types::{
    ServerClientSession, ServerClientSessionCreate, ServerUserBuiltinDimensions,
    ServerUserContextAssignment,
};
use serde_json::{json, Value};

const SECRET: &str = "rtk_server_key_super_sensitive_value_do_not_leak";
const TOKEN: &str = "rt_client_opaque_browser_token_do_not_log";

/// What the client handed to its transport.
#[derive(Clone)]
struct Request {
    method: &'static str,
    url: String,
    bearer: String,
    request_id: String,
    body: String,
    headers: Vec<(&'static str, String)>,
}

type Sent = Arc<Mutex<Vec<Request>>>;

struct Fake {
    sent: Sent,
    answer: Option<(u16, Vec<u8>)>,
}

impl ServerTransport for Fake {
    fn send(&self, request: &ServerRequest) -> Result<ServerResponse, ServerTransportError> {
        self.sent.lock().unwrap().push(Request {
            method: request.method,
            url: request.url.clone(),
            bearer: request.bearer.clone(),
            request_id: request.request_id.clone(),
            body: request.body.clone(),
            headers: request.headers(),
        });
        let (status, body) = self.answer.clone().ok_or(ServerTransportError)?;
        Ok(ServerResponse { status, body })
    }
}

fn server_raw(
    endpoint: &str,
    key: &str,
    answer: Option<(u16, Vec<u8>)>,
) -> (RevTurbineServer, Sent) {
    let sent = Sent::default();
    let fake = Fake {
        sent: sent.clone(),
        answer,
    };
    (
        RevTurbineServer::with_transport(endpoint, key, Box::new(fake)),
        sent,
    )
}

fn answering(status: u16, body: Value) -> (RevTurbineServer, Sent) {
    server_raw(
        "https://revturbine.com/app",
        SECRET,
        Some((status, body.to_string().into_bytes())),
    )
}

fn only(sent: &Sent) -> Request {
    let sent = sent.lock().unwrap();
    assert_eq!(sent.len(), 1, "exactly one request");
    sent[0].clone()
}

fn state() -> Value {
    json!({
        "tenant_id": "tenant_abc",
        "user_id": "user_123",
        "updated_at": "2026-12-31T00:00:00.000Z",
        "seat_type_handle": "admin",
        "builtin_dimensions": { "subscription_state": "paid" },
        "overrides": ["subscription_state"],
    })
}

fn resolved() -> Value {
    json!({
        "tenant_id": "tenant_abc",
        "user_id": "user_123",
        "builtin_dimensions": { "subscription_state": "paid", "email_type": "personal" },
        "resolved_at": "2026-12-31T00:00:00.000Z",
    })
}

fn session() -> Value {
    json!({ "client_token": TOKEN, "expires_at": "2026-12-31T00:05:00.000Z" })
}

fn no_options() -> AssignSeatTypeOptions {
    AssignSeatTypeOptions::default()
}

fn region() -> BuiltinDimensionsWrite {
    BuiltinDimensionsWrite::new().set("region", "europe")
}

/// A returned generated type as JSON, and the JSON the same type reads `answer` as.
fn read_as<T: serde::Serialize + serde::de::DeserializeOwned>(
    got: &T,
    answer: Value,
) -> (Value, Value) {
    let expected: T = serde_json::from_value(answer).expect("the answer is the generated type");
    (
        serde_json::to_value(got).unwrap(),
        serde_json::to_value(&expected).unwrap(),
    )
}

/// (status, code) of every call's refusal against one server.
fn refusals(server: &RevTurbineServer) -> Vec<(&'static str, Option<u16>, Option<String>)> {
    let mint = server
        .create_client_session("user_123")
        .expect_err("mint refused");
    let seat = server
        .assign_seat_type("user_123", Some("admin"), &no_options())
        .expect_err("seat refused");
    let write = server
        .set_builtin_dimensions("user_123", region(), false)
        .expect_err("write refused");
    let read = server
        .get_builtin_dimensions("user_123")
        .expect_err("read refused");
    vec![
        ("create_client_session", mint.status, mint.code),
        ("assign_seat_type", seat.status, seat.code),
        ("set_builtin_dimensions", write.status, write.code),
        ("get_builtin_dimensions", read.status, read.code),
    ]
}

// --- create_client_session --------------------------------------------------

#[test]
fn create_client_session_posts_the_subject_and_returns_the_token() {
    let (server, sent) = server_raw(
        "https://revturbine.com/app/",
        SECRET,
        Some((201, session().to_string().into_bytes())),
    );
    let minted = server.create_client_session("user_123").expect("minted");

    // The generated ServerClientSession: the token and a UTC time.
    assert_eq!(minted.client_token(), TOKEN);
    assert_eq!(
        minted.expires_at().to_rfc3339(),
        "2026-12-31T00:05:00+00:00"
    );
    let generated: ServerClientSession = minted.into();
    assert_eq!(
        json!(generated),
        json!({ "client_token": TOKEN, "expires_at": "2026-12-31T00:05:00Z" })
    );
    let request = only(&sent);
    assert_eq!(request.method, "POST");
    assert_eq!(
        request.url,
        "https://revturbine.com/app/api/sdk/client-sessions"
    );
    assert_eq!(
        request.body,
        r#"{"subject":"user_123","capabilities":["context:read"]}"#
    );
    assert_eq!(request.bearer, SECRET);
    assert_eq!(
        request.headers,
        vec![
            ("Authorization", format!("Bearer {SECRET}")),
            ("Content-Type", "application/json".to_owned()),
            ("Accept", "application/json".to_owned()),
            ("X-Request-Id", request.request_id.clone()),
        ]
    );
    assert!(!request.request_id.is_empty());
}

#[test]
fn create_client_session_sends_the_optional_fields_in_the_node_order() {
    // Plain strings, as JSON, named out of order.
    let (server, sent) = answering(200, session());
    server
        .create_client_session(json!({
            "capabilities": ["context:read", "café"],
            "surface": "billing",
            "environment_id": "staging",
            "subject": "u \"1\"\n",
        }))
        .expect("minted");
    let expected = r#"{"subject":"u \"1\"\n","environment_id":"staging","surface":"billing","capabilities":["context:read","café"]}"#;
    assert_eq!(only(&sent).body, expected);

    // The generated request type, owned and borrowed: the same bytes.
    let request = ServerClientSessionCreate {
        subject: "u \"1\"\n".parse().expect("subject"),
        environment_id: Some("staging".parse().expect("environment")),
        surface: Some("billing".to_owned()),
        capabilities: Some(vec!["context:read".to_owned(), "café".to_owned()]),
    };
    let (server, sent) = answering(200, session());
    server.create_client_session(&request).expect("minted");
    assert_eq!(only(&sent).body, expected);
    let (server, sent) = answering(200, session());
    server.create_client_session(request).expect("minted");
    assert_eq!(only(&sent).body, expected);

    // An empty list is sent as given, not replaced by the default.
    let (server, sent) = answering(200, session());
    server
        .create_client_session(json!({ "subject": "user_123", "capabilities": [] }))
        .expect("minted");
    assert_eq!(
        only(&sent).body,
        r#"{"subject":"user_123","capabilities":[]}"#
    );

    // No capabilities: the default is sent, from a String subject too.
    let (server, sent) = answering(200, session());
    server
        .create_client_session(String::from("user_123"))
        .expect("minted");
    assert_eq!(
        only(&sent).body,
        r#"{"subject":"user_123","capabilities":["context:read"]}"#
    );
    assert_eq!(CLIENT_SESSION_DEFAULT_CAPABILITIES, ["context:read"]);
}

#[test]
fn create_client_session_ignores_a_field_a_newer_control_plane_adds() {
    let mut answer = session();
    answer["tenant_id"] = json!("tenant_abc");
    answer["scope"] = json!({ "a": 1 });
    let (server, _) = answering(200, answer);
    let minted = server.create_client_session("user_123").expect("minted");
    assert_eq!(minted.client_token(), TOKEN);
    assert_eq!(
        json!(minted.into_inner()),
        json!({ "client_token": TOKEN, "expires_at": "2026-12-31T00:05:00Z" })
    );
}

#[test]
fn formatting_a_minted_session_never_prints_the_token() {
    let (server, _) = answering(201, session());
    let minted = server.create_client_session("user_123").expect("minted");
    let wrapped: Result<_, ()> = Ok(minted.clone());
    for text in [
        format!("{minted:?}"),
        format!("{minted:#?}"),
        format!("{:?}", minted.clone()),
        format!("{wrapped:?}"),
        format!("{:?}", vec![minted.clone()]),
    ] {
        assert!(!text.contains(TOKEN), "{text}");
        assert!(!text.contains("client_token"), "{text}");
        assert!(text.contains("expires_at"), "{text}");
    }
    // The token is still there to hand to the frontend.
    assert_eq!(minted.client_token(), TOKEN);
}

#[test]
fn a_mint_the_generated_request_refuses_is_refused_before_sending() {
    let refused = |request: Value| {
        let (server, sent) = answering(200, session());
        let error = server
            .create_client_session(request.clone())
            .expect_err("refused");
        assert_eq!(
            (error.status, error.code.as_deref()),
            (None, Some("invalid_body")),
            "{request}"
        );
        assert_eq!(
            error.to_string(),
            "RevTurbine client-session mint failed (invalid_body)"
        );
        assert!(sent.lock().expect("lock").is_empty(), "{request}");
    };
    // A blank subject: empty, white space, and what JavaScript calls white space.
    for blank in ["", "   ", "\t\n", "\u{feff}", "\u{2028}\u{3000}"] {
        refused(json!({ "subject": blank }));
        let (server, sent) = answering(200, session());
        let error = server.create_client_session(blank).expect_err("refused");
        assert_eq!(
            (error.status, error.code.as_deref()),
            (None, Some("invalid_body"))
        );
        assert!(sent.lock().expect("lock").is_empty());
    }
    // An environment name outside the generated pattern.
    for environment in ["Production", "p", "prod env", "", &"x".repeat(33)] {
        refused(json!({ "subject": "u", "environment_id": environment }));
    }
    // Not the request type: no subject, a value of the wrong type, an unknown field.
    refused(json!({}));
    refused(json!("user_123"));
    refused(json!({ "subject": 5 }));
    refused(json!({ "subject": "u", "surface": 5 }));
    refused(json!({ "subject": "u", "capabilities": "context:read" }));
    refused(json!({ "subject": "u", "capabilities": ["context:read", 5] }));
    refused(json!({ "subject": "u", "environmentId": "staging" }));
}

#[test]
fn a_refused_mint_carries_the_status_and_no_code() {
    for status in [400, 401, 403, 422, 500] {
        let (server, sent) = answering(
            status,
            json!({ "code": "SOME_CODE", "message": "free text" }),
        );
        let error = server
            .create_client_session("user_123")
            .expect_err("refused");
        assert_eq!((error.status, error.code.as_deref()), (Some(status), None));
        assert_eq!(error.request_id, only(&sent).request_id);
        assert_eq!(
            error.to_string(),
            format!("RevTurbine client-session mint failed (status {status})")
        );
    }
}

#[test]
fn a_success_that_is_not_a_session_is_a_typed_error() {
    for body in [
        Value::Null,
        json!([]),
        json!("token"),
        json!({ "client_token": TOKEN }),
        json!({ "expires_at": "2026-12-31T00:05:00.000Z" }),
        json!({ "client_token": TOKEN, "expires_at": 5 }),
        json!({ "client_token": TOKEN, "expires_at": "soon" }),
        json!({ "client_token": TOKEN, "expires_at": "2026-12-31T00:05:00" }),
        json!({ "client_token": 5, "expires_at": "2026-12-31T00:05:00.000Z" }),
        json!({ "client_token": null, "expires_at": "2026-12-31T00:05:00.000Z" }),
    ] {
        let (server, _) = answering(200, body);
        let error = server
            .create_client_session("user_123")
            .expect_err("refused");
        assert_eq!(
            (error.status, error.code.as_deref()),
            (Some(200), Some("invalid_response"))
        );
        assert!(!format!("{error} {error:?}").contains(TOKEN));
    }
}

// --- assign_seat_type -------------------------------------------------------

#[test]
fn assign_seat_type_posts_the_user_and_handle_and_returns_the_state() {
    let (server, sent) = answering(200, state());
    let stored = server
        .assign_seat_type("user_123", Some("admin"), &no_options())
        .expect("assigned");

    let (got, expected) = read_as::<ServerUserContextAssignment>(&stored, state());
    assert_eq!(got, expected);
    assert_eq!(stored.tenant_id.as_str(), "tenant_abc");
    assert_eq!(
        stored
            .seat_type_handle
            .as_ref()
            .map(|handle| handle.as_str()),
        Some("admin")
    );
    assert_eq!(
        serde_json::to_value(&stored.overrides).unwrap(),
        json!(["subscription_state"])
    );
    let request = only(&sent);
    assert_eq!(request.method, "POST");
    assert_eq!(
        request.url,
        "https://revturbine.com/app/api/sdk/user-contexts"
    );
    assert_eq!(
        request.body,
        r#"{"user_id":"user_123","seat_type_handle":"admin"}"#
    );
    assert_eq!(request.bearer, SECRET);
}

#[test]
fn assign_seat_type_none_clears_the_assignment() {
    let (server, sent) = answering(200, state());
    server
        .assign_seat_type("user_123", None, &no_options())
        .expect("cleared");
    assert_eq!(
        only(&sent).body,
        r#"{"user_id":"user_123","seat_type_handle":null}"#
    );
}

#[test]
fn assign_seat_type_writes_dimensions_in_the_same_call() {
    let (server, sent) = answering(200, state());
    let options = AssignSeatTypeOptions {
        builtin_dimensions: Some(
            BuiltinDimensionsWrite::new()
                .set("trial_type", "free")
                .clear("buyer_role"),
        ),
        override_: true,
    };
    server
        .assign_seat_type("user_123", Some("admin"), &options)
        .expect("assigned");
    assert_eq!(
        only(&sent).body,
        r#"{"user_id":"user_123","seat_type_handle":"admin","builtin_dimensions":{"trial_type":"free","buyer_role":null},"override":true}"#
    );
}

#[test]
fn override_without_dimensions_is_not_sent() {
    let (server, sent) = answering(200, state());
    let options = AssignSeatTypeOptions {
        builtin_dimensions: None,
        override_: true,
    };
    server
        .assign_seat_type("user_123", Some("admin"), &options)
        .expect("assigned");
    assert_eq!(
        only(&sent).body,
        r#"{"user_id":"user_123","seat_type_handle":"admin"}"#
    );
}

#[test]
fn each_seat_refusal_has_a_typed_reason() {
    use SeatAssignmentErrorReason as Reason;
    let cases = [
        (
            400,
            json!({ "code": "INVALID_REQUEST" }),
            Reason::InvalidRequest,
            Some("INVALID_REQUEST"),
        ),
        (401, json!({}), Reason::Unauthorized, None),
        (
            403,
            json!({ "code": "SERVER_KEY_REQUIRED" }),
            Reason::Forbidden,
            Some("SERVER_KEY_REQUIRED"),
        ),
        (
            422,
            json!({ "code": "UNKNOWN_SEAT_TYPE" }),
            Reason::UnknownSeatType,
            Some("UNKNOWN_SEAT_TYPE"),
        ),
        (422, json!({}), Reason::UnknownSeatType, None),
        (
            422,
            json!({ "code": "UNKNOWN_DIMENSION_VALUE" }),
            Reason::UnknownDimensionValue,
            Some("UNKNOWN_DIMENSION_VALUE"),
        ),
        (404, json!("<html>"), Reason::RequestFailed, None),
        (500, json!({ "code": 7 }), Reason::RequestFailed, None),
    ];
    for (status, body, reason, code) in cases {
        let (server, sent) = answering(status, body);
        let error = server
            .assign_seat_type("user_123", Some("admin"), &no_options())
            .expect_err("refused");
        assert_eq!(
            (error.reason, error.status, error.code.as_deref()),
            (reason, Some(status), code)
        );
        assert_eq!(error.request_id, only(&sent).request_id);
        assert_eq!(
            error.to_string(),
            format!("RevTurbine seat-type assignment failed (status {status})")
        );
    }
}

// --- set_builtin_dimensions -------------------------------------------------

#[test]
fn set_builtin_dimensions_posts_the_values_unpinned_or_pinned_in_the_callers_order() {
    let (server, sent) = answering(200, state());
    let dimensions = BuiltinDimensionsWrite::new()
        .set("subscription_state", "paid")
        .clear("activity_level");
    let stored = server
        .set_builtin_dimensions("user_123", &dimensions, false)
        .expect("written");
    let (got, expected) = read_as::<ServerUserContextAssignment>(&stored, state());
    assert_eq!(got, expected);
    assert_eq!(stored.tenant_id.as_str(), "tenant_abc");
    assert_eq!(
        stored
            .seat_type_handle
            .as_ref()
            .map(|handle| handle.as_str()),
        Some("admin")
    );
    assert_eq!(
        serde_json::to_value(&stored.overrides).unwrap(),
        json!(["subscription_state"])
    );
    let request = only(&sent);
    assert_eq!(request.method, "POST");
    assert_eq!(
        request.url,
        "https://revturbine.com/app/api/sdk/user-contexts"
    );
    assert_eq!(
        request.body,
        r#"{"user_id":"user_123","builtin_dimensions":{"subscription_state":"paid","activity_level":null},"override":false}"#
    );

    let (server, sent) = answering(200, state());
    let dimensions = BuiltinDimensionsWrite::new()
        .set("trial_type", "free")
        .set("billing_health", "past_due");
    server
        .set_builtin_dimensions("user_123", &dimensions, true)
        .expect("written");
    assert_eq!(
        only(&sent).body,
        r#"{"user_id":"user_123","builtin_dimensions":{"trial_type":"free","billing_health":"past_due"},"override":true}"#
    );
}

#[test]
fn naming_a_dimension_again_replaces_its_value_and_keeps_its_place() {
    let (server, sent) = answering(200, state());
    let dimensions = BuiltinDimensionsWrite::new()
        .set("region", "emea")
        .set("trial_type", "free")
        .clear("region");
    server
        .set_builtin_dimensions("user_123", &dimensions, false)
        .expect("written");
    assert_eq!(
        only(&sent).body,
        r#"{"user_id":"user_123","builtin_dimensions":{"region":null,"trial_type":"free"},"override":false}"#
    );
}

#[test]
fn a_retired_email_type_is_sent_as_business_and_placed_last() {
    let (server, sent) = answering(200, state());
    let dimensions = BuiltinDimensionsWrite::new()
        .set("email_type", "unknown")
        .set("region", "emea");
    server
        .set_builtin_dimensions("user_123", &dimensions, false)
        .expect("written");
    assert_eq!(
        only(&sent).body,
        r#"{"user_id":"user_123","builtin_dimensions":{"region":"emea","email_type":"business"},"override":false}"#
    );
}

#[test]
fn an_empty_write_is_sent_for_the_control_plane_to_refuse() {
    let (server, sent) = answering(400, json!({ "code": "INVALID_REQUEST" }));
    let error = server
        .set_builtin_dimensions("", BuiltinDimensionsWrite::new(), false)
        .expect_err("refused");
    assert_eq!(
        only(&sent).body,
        r#"{"user_id":"","builtin_dimensions":{},"override":false}"#
    );
    assert_eq!(error.reason, DimensionWriteErrorReason::InvalidRequest);
}

#[test]
fn each_dimension_write_refusal_has_a_typed_reason() {
    use DimensionWriteErrorReason as Reason;
    let cases = [
        (400, json!({}), Reason::InvalidRequest),
        (401, json!({}), Reason::Unauthorized),
        (403, json!({}), Reason::Forbidden),
        (
            422,
            json!({ "code": "UNKNOWN_DIMENSION_VALUE" }),
            Reason::UnknownDimensionValue,
        ),
        (422, json!({}), Reason::UnknownDimensionValue),
        (409, json!({}), Reason::RequestFailed),
        (503, json!(""), Reason::RequestFailed),
    ];
    for (status, body, reason) in cases {
        let (server, _) = answering(status, body);
        let error = server
            .set_builtin_dimensions("user_123", region(), false)
            .expect_err("refused");
        assert_eq!((error.reason, error.status), (reason, Some(status)));
        assert_eq!(
            error.to_string(),
            format!("RevTurbine built-in dimension write failed (status {status})")
        );
    }
}

// --- get_builtin_dimensions -------------------------------------------------

#[test]
fn get_builtin_dimensions_gets_the_users_path_with_no_body() {
    let (server, sent) = server_raw(
        "https://revturbine.com/app/",
        SECRET,
        Some((200, resolved().to_string().into_bytes())),
    );
    let read = server.get_builtin_dimensions("user_123").expect("read");

    let (got, expected) = read_as::<ServerUserBuiltinDimensions>(&read, resolved());
    assert_eq!(got, expected);
    assert_eq!(read.user_id.as_str(), "user_123");
    assert_eq!(
        serde_json::to_value(&read.builtin_dimensions).unwrap(),
        json!({ "subscription_state": "paid", "email_type": "personal" })
    );
    let request = only(&sent);
    assert_eq!(request.method, "GET");
    assert_eq!(
        request.url,
        "https://revturbine.com/app/api/sdk/user-contexts/user_123/builtin-dimensions"
    );
    assert_eq!(request.body, "");
    assert_eq!(
        request.headers,
        vec![
            ("Authorization", format!("Bearer {SECRET}")),
            ("Accept", "application/json".to_owned()),
            ("X-Request-Id", request.request_id.clone()),
        ]
    );
}

#[test]
fn the_user_id_is_encoded_as_encode_uri_component_does() {
    for (user_id, segment) in [
        ("org/7 user?x=1#y", "org%2F7%20user%3Fx%3D1%23y"),
        ("a+b@example.com", "a%2Bb%40example.com"),
        ("café😀", "caf%C3%A9%F0%9F%98%80"),
        ("-_.!~*'()", "-_.!~*'()"),
        ("100%", "100%25"),
        ("", ""),
    ] {
        let (server, sent) = answering(200, resolved());
        server.get_builtin_dimensions(user_id).expect("read");
        assert_eq!(
            only(&sent).url,
            format!(
                "https://revturbine.com/app/api/sdk/user-contexts/{segment}/builtin-dimensions"
            )
        );
    }
}

#[test]
fn a_user_id_that_is_a_path_step_is_refused_before_sending() {
    for user_id in [".", ".."] {
        let (server, sent) = answering(200, resolved());
        let error = server.get_builtin_dimensions(user_id).expect_err("refused");
        assert_eq!(
            (error.reason, error.status, error.code.as_deref()),
            (
                BuiltinDimensionsErrorReason::InvalidRequest,
                None,
                Some("user_id_invalid")
            )
        );
        assert!(sent.lock().unwrap().is_empty());
    }
}

#[test]
fn each_dimension_read_refusal_has_a_typed_reason() {
    use BuiltinDimensionsErrorReason as Reason;
    for (status, reason) in [
        (400, Reason::InvalidRequest),
        (401, Reason::Unauthorized),
        (403, Reason::Forbidden),
        (404, Reason::RequestFailed),
        (422, Reason::RequestFailed),
        (500, Reason::RequestFailed),
    ] {
        let (server, _) = answering(status, json!({ "code": "A_CODE" }));
        let error = server
            .get_builtin_dimensions("user_123")
            .expect_err("refused");
        assert_eq!(
            (error.reason, error.status, error.code.as_deref()),
            (reason, Some(status), Some("A_CODE"))
        );
        assert_eq!(
            error.to_string(),
            format!("RevTurbine built-in dimension read failed (status {status})")
        );
    }
}

#[test]
fn a_received_email_type_is_read_as_the_node_sdk_reads_it() {
    for (received, read) in [
        (
            json!({ "email_type": "unknown", "region": "europe" }),
            json!({ "region": "europe", "email_type": "business" }),
        ),
        (
            json!({ "email_type": "personal" }),
            json!({ "email_type": "personal" }),
        ),
        (
            json!({ "email_type": null, "region": "europe" }),
            json!({ "region": "europe" }),
        ),
        (json!({ "email_type": "work" }), json!({})),
        (json!({ "region": "europe" }), json!({ "region": "europe" })),
    ] {
        let mut answer = resolved();
        answer["builtin_dimensions"] = received.clone();
        let (server, _) = answering(200, answer);
        let got = server.get_builtin_dimensions("user_123").expect("read");
        assert_eq!(serde_json::to_value(&got.builtin_dimensions).unwrap(), read);

        let mut answer = state();
        answer["builtin_dimensions"] = received;
        let (server, _) = answering(200, answer);
        let seat = server
            .assign_seat_type("user_123", Some("admin"), &no_options())
            .expect("assigned");
        assert_eq!(
            serde_json::to_value(&seat.builtin_dimensions).unwrap(),
            read
        );
        let write = server
            .set_builtin_dimensions("user_123", region(), false)
            .expect("written");
        assert_eq!(
            serde_json::to_value(&write.builtin_dimensions).unwrap(),
            read
        );
    }
}

#[test]
fn an_answer_that_is_not_the_generated_type_is_invalid_response() {
    let mut outside = resolved();
    outside["builtin_dimensions"] = json!({ "region": "atlantis" });
    let mut not_a_time = resolved();
    not_a_time["resolved_at"] = json!("yesterday");
    for answer in [
        json!({ "user_id": "user_123", "builtin_dimensions": null }),
        outside,
        not_a_time,
    ] {
        let (server, _) = answering(200, answer);
        let read = server
            .get_builtin_dimensions("user_123")
            .expect_err("not the generated type");
        assert_eq!(read.reason, BuiltinDimensionsErrorReason::RequestFailed);
        assert_eq!(read.status, Some(200));
        assert_eq!(read.code.as_deref(), Some("invalid_response"));
        let seat = server
            .assign_seat_type("user_123", Some("admin"), &no_options())
            .expect_err("not the generated type");
        assert_eq!(
            (seat.status, seat.code.as_deref()),
            (Some(200), Some("invalid_response"))
        );
        let write = server
            .set_builtin_dimensions("user_123", region(), false)
            .expect_err("not the generated type");
        assert_eq!(
            (write.status, write.code.as_deref()),
            (Some(200), Some("invalid_response"))
        );
    }
}

#[test]
fn a_field_a_newer_control_plane_adds_is_ignored_at_the_root_and_nested() {
    // The response types are open (Scaffold #832): an added field is not a refusal.
    let mut added = resolved();
    added["added_later"] = json!(true);
    added["builtin_dimensions"]["added_dimension"] = json!("value");
    let (server, _) = answering(200, added);
    let read = server
        .get_builtin_dimensions("user_123")
        .expect("an added field is ignored");
    let expected: ServerUserBuiltinDimensions = serde_json::from_value(resolved()).unwrap();
    assert_eq!(
        serde_json::to_value(&read).unwrap(),
        serde_json::to_value(&expected).unwrap()
    );

    let mut added = state();
    added["added_later"] = json!({ "any": ["shape"] });
    added["builtin_dimensions"]["added_dimension"] = json!("value");
    let (server, _) = answering(200, added);
    let expected: ServerUserContextAssignment = serde_json::from_value(state()).unwrap();
    let expected = serde_json::to_value(&expected).unwrap();
    let seat = server
        .assign_seat_type("user_123", Some("admin"), &no_options())
        .expect("an added field is ignored");
    assert_eq!(serde_json::to_value(&seat).unwrap(), expected);
    let write = server
        .set_builtin_dimensions("user_123", region(), false)
        .expect("an added field is ignored");
    assert_eq!(serde_json::to_value(&write).unwrap(), expected);
}

#[test]
fn the_generated_dimension_write_refuses_an_unknown_field() {
    // Requests stay closed: the generated write refuses a field it does not name.
    assert!(
        serde_json::from_value::<revturbine::types::ServerBuiltinDimensionsWrite>(
            json!({ "region": "europe", "added_later": "x" })
        )
        .is_err()
    );
}

#[test]
fn a_generated_dimension_write_sends_what_was_set_in_the_schemas_order() {
    use revturbine::types::{
        ServerBuiltinDimensionsWrite, ServerBuiltinDimensionsWriteActivityLevel as Activity,
        ServerBuiltinDimensionsWriteRegion as Region,
        ServerBuiltinDimensionsWriteTrialType as Trial,
    };
    let (server, sent) = answering(200, state());
    let write = ServerBuiltinDimensionsWrite {
        region: Some(Region::Europe),
        trial_type: Some(Trial::FreeTrial),
        activity_level: Some(Activity::High),
        ..Default::default()
    };
    // The generated write cannot clear, so the clear is added to the
    // hand-written one built from it. The Python SDK sends the same bytes for
    // the same generated write (server-python/tests/test_server_key_calls.py).
    let with_clear = BuiltinDimensionsWrite::from(&write).clear("buyer_role");
    server
        .set_builtin_dimensions("user_123", &write, true)
        .expect("written");
    server
        .set_builtin_dimensions("user_123", write.clone(), false)
        .expect("written");
    let options = AssignSeatTypeOptions {
        builtin_dimensions: Some(with_clear),
        override_: false,
    };
    server
        .assign_seat_type("user_123", Some("admin"), &options)
        .expect("assigned");
    server
        .set_builtin_dimensions("user_123", ServerBuiltinDimensionsWrite::default(), false)
        .expect("written");
    let bodies: Vec<String> = sent
        .lock()
        .unwrap()
        .iter()
        .map(|request| request.body.clone())
        .collect();
    let dimensions = r#"{"activity_level":"high","trial_type":"free_trial","region":"europe"}"#;
    assert_eq!(
        bodies,
        [
            format!(
                r#"{{"user_id":"user_123","builtin_dimensions":{dimensions},"override":true}}"#
            ),
            format!(
                r#"{{"user_id":"user_123","builtin_dimensions":{dimensions},"override":false}}"#
            ),
            concat!(
                r#"{"user_id":"user_123","seat_type_handle":"admin","builtin_dimensions":"#,
                r#"{"activity_level":"high","trial_type":"free_trial","region":"europe","buyer_role":null},"#,
                r#""override":false}"#
            )
            .to_owned(),
            r#"{"user_id":"user_123","builtin_dimensions":{},"override":false}"#.to_owned(),
        ]
    );
}

// --- every call -------------------------------------------------------------

#[test]
fn reasons_are_spelled_as_the_other_sdks_spell_them() {
    use BuiltinDimensionsErrorReason as Read;
    use DimensionWriteErrorReason as Write;
    use SeatAssignmentErrorReason as Seat;
    assert_eq!(
        [
            Seat::InvalidRequest.as_str(),
            Seat::Unauthorized.as_str(),
            Seat::Forbidden.as_str(),
            Seat::UnknownSeatType.as_str(),
            Seat::UnknownDimensionValue.as_str(),
            Seat::RequestFailed.as_str(),
        ],
        [
            "invalid_request",
            "unauthorized",
            "forbidden",
            "unknown_seat_type",
            "unknown_dimension_value",
            "request_failed",
        ]
    );
    assert_eq!(
        [
            Write::InvalidRequest.as_str(),
            Write::Unauthorized.as_str(),
            Write::Forbidden.as_str(),
            Write::UnknownDimensionValue.as_str(),
            Write::RequestFailed.as_str(),
        ],
        [
            "invalid_request",
            "unauthorized",
            "forbidden",
            "unknown_dimension_value",
            "request_failed",
        ]
    );
    assert_eq!(
        [
            Read::InvalidRequest.as_str(),
            Read::Unauthorized.as_str(),
            Read::Forbidden.as_str(),
            Read::RequestFailed.as_str(),
        ],
        [
            "invalid_request",
            "unauthorized",
            "forbidden",
            "request_failed"
        ]
    );
}

#[test]
fn a_server_key_is_only_sent_to_a_plain_https_endpoint() {
    for endpoint in [
        "http://revturbine.com/app",
        "https://",
        "https://user@revturbine.com",
        "revturbine.com",
    ] {
        let (server, sent) = server_raw(endpoint, SECRET, Some((200, b"{}".to_vec())));
        for (call, status, code) in refusals(&server) {
            assert_eq!(
                (status, code.as_deref()),
                (None, Some("endpoint_invalid")),
                "{call} at {endpoint}"
            );
        }
        assert!(sent.lock().unwrap().is_empty());
    }
}

#[test]
fn a_malformed_server_key_is_refused_before_sending() {
    for key in ["", "rtk with space", "rtk_\n", "rtk_é"] {
        let (server, sent) = server_raw(
            "https://revturbine.com/app",
            key,
            Some((200, b"{}".to_vec())),
        );
        for (call, status, code) in refusals(&server) {
            assert_eq!(
                (status, code.as_deref()),
                (None, Some("credential_invalid")),
                "{call}"
            );
        }
        assert!(sent.lock().unwrap().is_empty());
    }
}

#[test]
fn a_transport_failure_is_typed_with_no_status() {
    let (server, sent) = server_raw("https://revturbine.com/app", SECRET, None);
    for (call, status, code) in refusals(&server) {
        assert_eq!(
            (status, code.as_deref()),
            (None, Some("transport_failed")),
            "{call}"
        );
    }
    assert_eq!(sent.lock().unwrap().len(), 4);
    let seat = server
        .assign_seat_type("user_123", None, &no_options())
        .expect_err("refused");
    assert_eq!(seat.reason, SeatAssignmentErrorReason::RequestFailed);
    let write = server
        .set_builtin_dimensions("user_123", region(), false)
        .expect_err("refused");
    assert_eq!(write.reason, DimensionWriteErrorReason::RequestFailed);
    let read = server
        .get_builtin_dimensions("user_123")
        .expect_err("refused");
    assert_eq!(read.reason, BuiltinDimensionsErrorReason::RequestFailed);
}

#[test]
fn a_success_that_is_not_a_json_object_is_typed_not_a_panic() {
    for body in [
        &b"null"[..],
        b"[]",
        b"\"text\"",
        b"7",
        b"",
        b"<html>",
        b"\xff",
    ] {
        let (server, _) = server_raw(
            "https://revturbine.com/app",
            SECRET,
            Some((200, body.to_vec())),
        );
        for (call, status, code) in refusals(&server) {
            assert_eq!(
                (status, code.as_deref()),
                (Some(200), Some("invalid_response")),
                "{call}"
            );
        }
        let seat = server
            .assign_seat_type("user_123", None, &no_options())
            .expect_err("refused");
        assert_eq!(seat.reason, SeatAssignmentErrorReason::RequestFailed);
    }
}

#[test]
fn the_errors_and_the_client_never_carry_the_key_or_the_free_text() {
    let (server, _) = answering(
        403,
        json!({ "code": "SERVER_KEY_REQUIRED", "message": "key rtk_… refused" }),
    );
    let mint = server
        .create_client_session("user_123")
        .expect_err("refused");
    let seat = server
        .assign_seat_type("user_123", Some("admin"), &no_options())
        .expect_err("refused");
    let write = server
        .set_builtin_dimensions("user_123", region(), false)
        .expect_err("refused");
    let read = server
        .get_builtin_dimensions("user_123")
        .expect_err("refused");
    let shown =
        format!("{mint} {mint:?} {seat} {seat:?} {write} {write:?} {read} {read:?} {server:?}");
    assert!(!shown.contains(SECRET));
    assert!(!shown.contains("refused"));
}
