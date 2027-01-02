//! ST-1818: `RevTurbineServer::set_server_held_context`.
//!
//! The customer's backend sends the plan, usage and approved custom traits it
//! holds for one user to `POST /api/sdk/user-contexts` with the server key. A
//! fake transport stands in for the control plane: no test opens a socket. The
//! bytes sent are the ones the Node and Python server SDKs send
//! (`tests/parity/fixtures/server_held_context_request.json`).

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use chrono::{DateTime, Utc};
use revturbine::server::{
    RevTurbineServer, ServerHeldContextError, ServerHeldContextErrorReason as Reason,
    ServerRequest, ServerResponse, ServerTransport, ServerTransportError,
};
use revturbine::types::{
    ServerHeldContextUpsert, ServerHeldContextWrite, ServerHeldContextWriteCustomValue as Trait,
    ServerHeldUsageEntry, ServerUserContextAssignment,
};
use serde_json::{json, Value};

const SECRET: &str = "rtk_server_key_super_sensitive_value_do_not_leak";

/// (url, bearer, request id, body) of each request the client sent.
type Sent = Arc<Mutex<Vec<(String, String, String, String)>>>;

struct Fake {
    sent: Sent,
    answer: Option<(u16, Vec<u8>)>,
}

impl ServerTransport for Fake {
    fn send(&self, request: &ServerRequest) -> Result<ServerResponse, ServerTransportError> {
        self.sent.lock().unwrap().push((
            request.url.clone(),
            request.bearer.clone(),
            request.request_id.clone(),
            request.body.clone(),
        ));
        let (status, body) = self.answer.clone().ok_or(ServerTransportError)?;
        Ok(ServerResponse { status, body })
    }
}

fn state() -> Value {
    json!({
        "tenant_id": "tenant_abc",
        "user_id": "user_123",
        "updated_at": "2026-12-31T00:00:00.000Z",
        "seat_type_handle": null,
        "builtin_dimensions": {},
        "overrides": [],
    })
}

fn server_at(endpoint: &str, key: &str, answer: Option<(u16, Value)>) -> (RevTurbineServer, Sent) {
    let sent = Sent::default();
    let fake = Fake {
        sent: sent.clone(),
        answer: answer.map(|(status, body)| (status, body.to_string().into_bytes())),
    };
    (
        RevTurbineServer::with_transport(endpoint, key, Box::new(fake)),
        sent,
    )
}

fn server(status: u16, body: Value) -> (RevTurbineServer, Sent) {
    server_at("https://edge.example.com/", SECRET, Some((status, body)))
}

fn usage(handle: &str, unit: &str, amount: f64, limit: Option<f64>) -> ServerHeldUsageEntry {
    let mut entry = json!({ "entitlement_handle": handle, "unit": unit, "amount": amount });
    if let Some(limit) = limit {
        entry["limit"] = json!(limit);
    }
    serde_json::from_value(entry).unwrap()
}

fn at(text: &str) -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(text)
        .unwrap()
        .with_timezone(&Utc)
}

fn clear_plan() -> ServerHeldContextWrite {
    ServerHeldContextWrite {
        plan: Some(None),
        ..Default::default()
    }
}

fn full() -> ServerHeldContextWrite {
    ServerHeldContextWrite {
        plan: Some(Some(
            serde_json::from_value(
                json!({ "name": "Pro", "handle": "pro", "billing_period": "monthly" }),
            )
            .unwrap(),
        )),
        usage: HashMap::from([
            (
                "ai_credits".parse().unwrap(),
                Some(usage("ai_credits", "credits", 420.5, Some(1000.0))),
            ),
            ("9_seats".parse().unwrap(), None),
            (
                "10_seats".parse().unwrap(),
                Some(usage("10_seats", "seats", 3.0, None)),
            ),
        ]),
        custom: HashMap::from([
            (
                "onboarding_stage".parse().unwrap(),
                Some(Trait::String("activated".parse().unwrap())),
            ),
            ("nps".parse().unwrap(), Some(Trait::Number(9.0))),
            ("churn_risk".parse().unwrap(), Some(Trait::Boolean(false))),
            ("legacy_flag".parse().unwrap(), None),
        ]),
        observed_at: Some(at("2026-12-30T08:15:30.123999Z")),
    }
}

fn refusal(
    server: &RevTurbineServer,
    user_id: &str,
    context: &ServerHeldContextWrite,
) -> ServerHeldContextError {
    server
        .set_server_held_context(user_id, context)
        .expect_err("expected the write to be refused")
}

#[test]
fn posts_the_canonical_body_with_the_server_key_and_returns_the_state() {
    let (server, sent) = server(200, state());
    let result = server.set_server_held_context("user_123", &full()).unwrap();

    // The generated type, read from the answer: no field is lost or renamed.
    let expected: ServerUserContextAssignment = serde_json::from_value(state()).unwrap();
    assert_eq!(
        serde_json::to_value(&result).unwrap(),
        serde_json::to_value(&expected).unwrap()
    );
    assert_eq!(result.tenant_id.as_str(), "tenant_abc");
    assert_eq!(result.user_id.as_str(), "user_123");
    assert!(result.seat_type_handle.is_none() && result.overrides.is_empty());
    assert_eq!(result.updated_at.to_rfc3339(), "2026-12-31T00:00:00+00:00");
    let sent = sent.lock().unwrap();
    let (url, bearer, request_id, body) = &sent[0];
    assert_eq!(url, "https://edge.example.com/api/sdk/user-contexts");
    assert_eq!(bearer, SECRET);
    assert_eq!(request_id.len(), 32);
    // Byte for byte the body the Node test expects for the same values: keys in
    // UTF-16 code-unit order, JavaScript number text (3.0 is 3), milliseconds.
    assert_eq!(
        body,
        concat!(
            r#"{"custom":{"churn_risk":false,"legacy_flag":null,"nps":9,"onboarding_stage":"activated"},"#,
            r#""observed_at":"2026-12-30T08:15:30.123Z","#,
            r#""plan":{"billing_period":"monthly","handle":"pro","name":"Pro"},"#,
            r#""usage":{"10_seats":{"amount":3,"entitlement_handle":"10_seats","unit":"seats"},"#,
            r#""9_seats":null,"#,
            r#""ai_credits":{"amount":420.5,"entitlement_handle":"ai_credits","limit":1000,"unit":"credits"}},"#,
            r#""user_id":"user_123"}"#,
        )
    );
}

#[test]
fn sends_only_what_the_call_names() {
    let (server, sent) = server(200, state());
    let context = ServerHeldContextWrite {
        custom: HashMap::from([(
            "onboarding_stage".parse().unwrap(),
            Some(Trait::String("activated".parse().unwrap())),
        )]),
        ..Default::default()
    };
    server
        .set_server_held_context("user_123", &context)
        .unwrap();
    assert_eq!(
        sent.lock().unwrap()[0].3,
        r#"{"custom":{"onboarding_stage":"activated"},"user_id":"user_123"}"#
    );
}

#[test]
fn none_clears_the_plan_one_usage_entry_or_one_trait() {
    let (server, sent) = server(200, state());
    let context = ServerHeldContextWrite {
        plan: Some(None),
        usage: HashMap::from([("ai_credits".parse().unwrap(), None)]),
        custom: HashMap::from([("nps".parse().unwrap(), None)]),
        observed_at: None,
    };
    server
        .set_server_held_context("user_123", &context)
        .unwrap();
    assert_eq!(
        sent.lock().unwrap()[0].3,
        r#"{"custom":{"nps":null},"plan":null,"usage":{"ai_credits":null},"user_id":"user_123"}"#
    );
}

#[test]
fn observed_at_is_sent_in_utc_with_milliseconds() {
    let (server, sent) = server(200, state());
    let context = ServerHeldContextWrite {
        observed_at: Some(at("2026-12-30T10:15:30+02:00")),
        ..clear_plan()
    };
    server
        .set_server_held_context("user_123", &context)
        .unwrap();
    assert_eq!(
        sent.lock().unwrap()[0].3,
        r#"{"observed_at":"2026-12-30T08:15:30.000Z","plan":null,"user_id":"user_123"}"#
    );
}

#[test]
fn a_path_prefix_is_kept_in_the_url() {
    let (server, sent) = server_at("https://revturbine.com/app", SECRET, Some((200, state())));
    server
        .set_server_held_context("user_123", &clear_plan())
        .unwrap();
    assert_eq!(
        sent.lock().unwrap()[0].0,
        "https://revturbine.com/app/api/sdk/user-contexts"
    );
}

#[test]
fn invalid_input_is_refused_before_anything_is_sent() {
    let nan_trait = ServerHeldContextWrite {
        custom: HashMap::from([("nps".parse().unwrap(), Some(Trait::Number(f64::NAN)))]),
        ..Default::default()
    };
    let infinite_usage = ServerHeldContextWrite {
        usage: HashMap::from([(
            "ai_credits".parse().unwrap(),
            Some(ServerHeldUsageEntry {
                amount: f64::INFINITY,
                ..usage("ai_credits", "credits", 1.0, None)
            }),
        )]),
        ..Default::default()
    };
    let only_observed_at = ServerHeldContextWrite {
        observed_at: Some(at("2026-12-30T08:15:30Z")),
        ..Default::default()
    };
    let cases = [
        ("  ", clear_plan(), "user_id_required"),
        ("", clear_plan(), "user_id_required"),
        ("\u{feff}\u{3000}\n", clear_plan(), "user_id_required"),
        ("user_123", ServerHeldContextWrite::default(), "empty_write"),
        ("user_123", only_observed_at, "empty_write"),
        ("user_123", nan_trait, "invalid_number"),
        ("user_123", infinite_usage, "invalid_number"),
    ];
    for (user_id, context, code) in cases {
        let (server, sent) = server(200, state());
        let error = refusal(&server, user_id, &context);
        assert!(sent.lock().unwrap().is_empty(), "{code}: nothing is sent");
        assert_eq!(error.status, None);
        assert_eq!(error.reason, Reason::InvalidRequest);
        assert_eq!(error.code.as_deref(), Some(code));
        assert!(!error.request_id.is_empty());
    }
}

#[test]
fn a_server_key_is_only_sent_to_a_plain_https_endpoint() {
    for endpoint in [
        "http://edge.example.com",
        "https://",
        "https:///app",
        "https://user@edge.example.com",
        "https://edge.example.com/?a=1",
        "edge.example.com",
        "https://edge.example.com/a b",
    ] {
        let (server, sent) = server_at(endpoint, SECRET, Some((200, state())));
        let error = refusal(&server, "user_123", &clear_plan());
        assert!(sent.lock().unwrap().is_empty(), "{endpoint}");
        assert_eq!(error.reason, Reason::InvalidRequest);
        assert_eq!(error.code.as_deref(), Some("endpoint_invalid"));
    }
    for key in ["", "rtk with space", "rtk_\n"] {
        let (server, sent) = server_at("https://edge.example.com", key, Some((200, state())));
        let error = refusal(&server, "user_123", &clear_plan());
        assert!(sent.lock().unwrap().is_empty());
        assert_eq!(error.code.as_deref(), Some("credential_invalid"));
    }
}

#[test]
fn each_refusal_of_the_control_plane_has_a_typed_reason() {
    let cases = [
        (400, "INVALID_BODY", Reason::InvalidRequest),
        (401, "UNAUTHORIZED", Reason::Unauthorized),
        (403, "SERVER_TOKEN_REQUIRED", Reason::Forbidden),
        (409, "SERVER_HELD_WRITE_CONFLICT", Reason::Conflict),
        (409, "SOMETHING_ELSE", Reason::RequestFailed),
        (422, "OBSERVED_AT_IN_FUTURE", Reason::ObservedAtInFuture),
        (422, "UNKNOWN_ENTITLEMENT", Reason::UnknownEntitlement),
        (422, "UNAPPROVED_TRAIT", Reason::UnapprovedTrait),
        (422, "INVALID_BODY", Reason::InvalidRequest),
        (500, "INTERNAL", Reason::RequestFailed),
    ];
    for (status, code, reason) in cases {
        let (server, _) = server(
            status,
            json!({ "error": "x", "code": code, "request_id": "r" }),
        );
        let error = refusal(&server, "user_123", &full());
        assert_eq!(error.status, Some(status));
        assert_eq!(error.code.as_deref(), Some(code));
        assert_eq!(error.reason, reason, "{status} {code}");
    }
}

#[test]
fn reasons_are_spelled_as_the_other_sdks_spell_them() {
    let spelled: Vec<&str> = [
        Reason::InvalidRequest,
        Reason::Unauthorized,
        Reason::Forbidden,
        Reason::ObservedAtInFuture,
        Reason::UnknownEntitlement,
        Reason::UnapprovedTrait,
        Reason::Conflict,
        Reason::RequestFailed,
    ]
    .into_iter()
    .map(Reason::as_str)
    .collect();
    assert_eq!(
        spelled,
        [
            "invalid_request",
            "unauthorized",
            "forbidden",
            "observed_at_in_future",
            "unknown_entitlement",
            "unapproved_trait",
            "conflict",
            "request_failed",
        ]
    );
}

#[test]
fn the_error_and_the_client_never_carry_the_key_the_values_or_the_free_text() {
    let (server, sent) = server(
        422,
        json!({ "error": format!("echo {SECRET} activated"), "code": "UNAPPROVED_TRAIT" }),
    );
    let error = refusal(&server, "user_123", &full());
    let dump = format!("{error} {error:?} {server:?}");
    assert!(!dump.contains(SECRET));
    assert!(!dump.contains("activated"));
    assert_eq!(error.request_id, sent.lock().unwrap()[0].2);
}

#[test]
fn a_code_that_is_not_machine_shaped_and_a_non_json_body_surface_no_code() {
    let (server, _) = server(
        422,
        json!({ "error": "x", "code": format!("leak {SECRET}") }),
    );
    assert_eq!(refusal(&server, "user_123", &full()).code, None);

    let sent = Sent::default();
    let html = RevTurbineServer::with_transport(
        "https://edge.example.com",
        SECRET,
        Box::new(Fake {
            sent,
            answer: Some((502, b"<html>bad gateway</html>".to_vec())),
        }),
    );
    let error = refusal(&html, "user_123", &full());
    assert_eq!(error.code, None);
    assert_eq!(error.reason, Reason::RequestFailed);
}

#[test]
fn a_transport_failure_is_request_failed_with_no_status() {
    let (server, _) = server_at("https://edge.example.com", SECRET, None);
    let error = refusal(&server, "user_123", &full());
    assert_eq!(error.status, None);
    assert_eq!(error.code.as_deref(), Some("transport_failed"));
    assert_eq!(error.reason, Reason::RequestFailed);
}

#[test]
fn a_success_that_is_not_a_json_object_is_request_failed() {
    let (server, _) = server(200, json!([]));
    let error = refusal(&server, "user_123", &full());
    assert_eq!(error.status, Some(200));
    assert_eq!(error.code.as_deref(), Some("invalid_response"));
    assert_eq!(error.reason, Reason::RequestFailed);
}

#[test]
fn a_stored_retired_email_type_reads_as_business() {
    let mut stored = state();
    stored["builtin_dimensions"] = json!({ "email_type": "unknown", "region": "europe" });
    let (server, _) = server(200, stored);
    let result = server
        .set_server_held_context("user_123", &clear_plan())
        .unwrap();
    assert_eq!(
        serde_json::to_value(&result.builtin_dimensions).unwrap(),
        json!({ "email_type": "business", "region": "europe" })
    );
}

#[test]
fn a_success_that_is_not_the_generated_state_is_invalid_response() {
    let mut outside = state();
    outside["builtin_dimensions"] = json!({ "region": "atlantis" });
    let mut not_a_time = state();
    not_a_time["updated_at"] = json!("yesterday");
    let mut missing = state();
    missing.as_object_mut().unwrap().remove("overrides");
    for answer in [outside, not_a_time, missing] {
        let (server, sent) = server(200, answer);
        let error = refusal(&server, "user_123", &clear_plan());
        assert_eq!(sent.lock().unwrap().len(), 1);
        assert_eq!(error.status, Some(200));
        assert_eq!(error.code.as_deref(), Some("invalid_response"));
        assert_eq!(error.reason, Reason::RequestFailed);
    }
}

#[test]
fn a_field_a_newer_control_plane_adds_is_ignored_at_the_root_and_nested() {
    // The response type is open (Scaffold #832): an added field is not a refusal.
    let mut added = state();
    added["added_later"] = json!({ "any": ["shape"] });
    added["builtin_dimensions"] = json!({ "region": "europe", "added_dimension": "value" });
    let (server, _) = server(200, added);
    let result = server
        .set_server_held_context("user_123", &clear_plan())
        .expect("an added field is ignored");
    assert_eq!(
        serde_json::to_value(&result).unwrap(),
        json!({
            "tenant_id": "tenant_abc",
            "user_id": "user_123",
            "updated_at": "2026-12-31T00:00:00Z",
            "seat_type_handle": null,
            "builtin_dimensions": { "region": "europe" },
            "overrides": [],
        })
    );
}

#[test]
fn the_request_types_refuse_an_unknown_field() {
    // Requests stay closed: the generated types refuse a field they do not name.
    assert!(serde_json::from_value::<ServerHeldContextWrite>(
        json!({ "plan": null, "added_later": 1 })
    )
    .is_err());
    assert!(serde_json::from_value::<ServerHeldContextUpsert>(
        json!({ "user_id": "user_123", "plan": null, "added_later": 1 })
    )
    .is_err());
    // Nested.
    assert!(serde_json::from_value::<ServerHeldContextUpsert>(json!({
        "user_id": "user_123",
        "plan": { "handle": "pro", "name": "Pro", "added_later": 1 },
    }))
    .is_err());
}

#[test]
fn the_body_sent_is_a_generated_upsert_with_observed_at_in_milliseconds() {
    let (server, sent) = server(200, state());
    server.set_server_held_context("user_123", &full()).unwrap();
    let body: Value = serde_json::from_str(&sent.lock().unwrap()[0].3).unwrap();
    let upsert: ServerHeldContextUpsert = serde_json::from_value(body).expect("a generated upsert");
    assert_eq!(upsert.user_id.as_str(), "user_123");
    assert!(upsert.plan.is_some() && upsert.usage.len() == 3 && upsert.custom.len() == 4);

    // `observed_at` is the one hand-written value: the wire text is
    // JavaScript's `toISOString`, always milliseconds. The generated type's
    // own serializer writes a whole second without them.
    let whole_second = ServerHeldContextWrite {
        plan: Some(None),
        observed_at: Some(at("2026-12-29T11:00:00Z")),
        ..Default::default()
    };
    server
        .set_server_held_context("user_123", &whole_second)
        .unwrap();
    let text = sent.lock().unwrap()[1].3.clone();
    assert_eq!(
        text,
        r#"{"observed_at":"2026-12-29T11:00:00.000Z","plan":null,"user_id":"user_123"}"#
    );
    let generated: ServerHeldContextUpsert = serde_json::from_str(&text).unwrap();
    assert_eq!(
        serde_json::to_value(&generated).unwrap()["observed_at"],
        json!("2026-12-29T11:00:00Z")
    );
}

#[test]
fn the_generated_write_cannot_hold_what_the_schema_refuses() {
    // Keys and strings are checked when they are built, so there is nothing
    // for the client to refuse and nothing out of contract to send.
    use revturbine::types::{
        ServerHeldContextWriteCustomKey, ServerHeldContextWriteUsageKey, ServerHeldPlan,
    };
    assert!("AI Credits"
        .parse::<ServerHeldContextWriteUsageKey>()
        .is_err());
    assert!("Onboarding-Stage"
        .parse::<ServerHeldContextWriteCustomKey>()
        .is_err());
    assert!(
        serde_json::from_value::<ServerHeldPlan>(json!({ "handle": "", "name": "Pro" })).is_err()
    );
    assert!(serde_json::from_value::<ServerHeldContextWrite>(json!({ "seats": 3 })).is_err());
    // null clears the plan; an absent plan leaves it alone.
    let clear: ServerHeldContextWrite = serde_json::from_value(json!({ "plan": null })).unwrap();
    assert!(matches!(clear.plan, Some(None)));
    let untouched: ServerHeldContextWrite =
        serde_json::from_value(json!({ "custom": { "nps": 9 } })).unwrap();
    assert!(untouched.plan.is_none());
}

#[test]
fn request_ids_differ_between_calls() {
    let (server, sent) = server(200, state());
    server
        .set_server_held_context("user_123", &clear_plan())
        .unwrap();
    server
        .set_server_held_context("user_123", &clear_plan())
        .unwrap();
    let sent = sent.lock().unwrap();
    assert_ne!(sent[0].2, sent[1].2);
}
