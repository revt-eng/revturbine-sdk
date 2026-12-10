//! Direct config transport. A server credential never follows a redirect.
use super::{DeliveryError, DeliveryInfo, DeliveryScope};
use crate::config::assert_playbook_payload_readable;
use crate::types::{DeliveryPlaybook, Playbook, PlaybookSource};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::Read;
use std::time::Duration;
use url::Url;

/// Playbook selection for connected delivery.
#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub enum RequestedPlaybook {
    /// Load the selected environment's launched Playbook.
    #[default]
    Launched,
    /// Load the current draft, permitting an explicitly marked release fallback.
    Draft,
}

/// Server delivery settings. Credentials are excluded from diagnostics.
pub struct ConnectedDelivery {
    /// Absolute trusted HTTPS API origin.
    pub origin: String,
    /// Backend credential. Never expose it to a browser.
    pub server_key: String,
    /// Empty or absent lets Web resolve the credential's environment.
    pub environment_id: Option<String>,
    /// An absent selector requests the launched Playbook.
    pub playbook_source: Option<RequestedPlaybook>,
}
/// A single GET to a checked destination.
pub struct DeliveryRequest {
    /// Validated destination.
    pub url: Url,
    /// Authorization credential. Intentionally not Debug.
    pub bearer: String,
}
/// Exact response bytes and headers, preserving repeated fields.
pub struct DeliveryResponse {
    /// HTTP status.
    pub status: u16,
    /// Original headers.
    pub headers: Vec<(String, String)>,
    /// Raw bytes, before normalization.
    pub body: Vec<u8>,
}
/// Inject a GET transport that refuses redirects.
pub trait Transport: Send + Sync {
    /// Return one bounded HTTP response.
    fn get(&self, request: &DeliveryRequest) -> Result<DeliveryResponse, DeliveryError>;
}
/// Native TLS-backed GET transport, limited to one response and 16 MiB.
pub struct HttpTransport;
impl Transport for HttpTransport {
    fn get(&self, request: &DeliveryRequest) -> Result<DeliveryResponse, DeliveryError> {
        let agent = ureq::AgentBuilder::new()
            .redirects(0)
            .timeout(Duration::from_secs(10))
            .build();
        let response = match agent
            .get(request.url.as_str())
            .set("Authorization", &format!("Bearer {}", request.bearer))
            .set("Cache-Control", "no-store")
            .set("Accept", "application/json")
            .call()
        {
            Ok(response) | Err(ureq::Error::Status(_, response)) => response,
            Err(_) => return Err(DeliveryError::new("playbook_delivery_unavailable")),
        };
        let status = response.status();
        if (300..400).contains(&status) {
            return Err(DeliveryError::new("environment_delivery_destination"));
        }
        let mut headers = Vec::new();
        for name in [
            "x-request-id",
            "x-rt-playbook-source",
            "x-rt-environment-id",
            "x-rt-draft-id",
            "x-rt-playbook-reason",
            "x-bundle-sha256",
        ] {
            headers.extend(
                response
                    .all(name)
                    .into_iter()
                    .map(|v| (name.to_owned(), v.to_owned())),
            );
        }
        const LIMIT: u64 = 16 * 1024 * 1024;
        let mut body = Vec::new();
        response
            .into_reader()
            .take(LIMIT + 1)
            .read_to_end(&mut body)
            .map_err(|_| DeliveryError::new("playbook_delivery_unavailable"))?;
        if body.len() as u64 > LIMIT {
            return Err(DeliveryError::new("playbook_response_too_large"));
        }
        Ok(DeliveryResponse {
            status,
            headers,
            body,
        })
    }
}
pub(super) fn read_scope(raw: &Value) -> Result<DeliveryScope, DeliveryError> {
    let text = |key: &str| {
        raw[key]
            .as_str()
            .filter(|v| !v.trim().is_empty())
            .map(str::to_owned)
            .ok_or(DeliveryError::new("environment_delivery_mismatch"))
    };
    Ok(DeliveryScope {
        tenant_id: text("tenant_id")?,
        environment_id: text("environment_id")?,
    })
}
pub(super) fn valid_environment(name: &str) -> bool {
    let bytes = name.as_bytes();
    (2..=32).contains(&bytes.len())
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
        && !matches!(
            name,
            "production" | "default" | "simulation" | "local" | "live" | "test"
        )
}
fn refusal(body: &Value, draft: bool, status: u16) -> DeliveryError {
    if draft && status == 422 {
        let rows = body["findings"]
            .as_array()
            .filter(|rows| body["error"] == "draft_invalid" && rows.len() <= 256);
        let findings =
            rows.and_then(|rows| serde_json::from_value(Value::Array(rows.clone())).ok());
        return match findings {
            Some(findings) => DeliveryError {
                findings,
                ..DeliveryError::new("draft_invalid")
            },
            None => DeliveryError::new("draft_delivery_invalid_response"),
        };
    }
    let codes = [
        body["code"].as_str(),
        body["error"].as_str(),
        body["error"]["code"].as_str(),
    ]
    .into_iter()
    .chain(
        body["details"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|v| v["code"].as_str()),
    )
    .flatten();
    const CODES: &[&str] = &[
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
    ];
    for code in codes {
        if let Some(c) = CODES.iter().find(|c| **c == code) {
            return DeliveryError::new(c);
        }
    }
    DeliveryError::new("playbook_unavailable")
}
pub(super) fn load(
    config: &ConnectedDelivery,
    transport: &dyn Transport,
) -> Result<(Value, DeliveryInfo), DeliveryError> {
    let mut url =
        Url::parse(&config.origin).map_err(|_| DeliveryError::new("delivery_origin_invalid"))?;
    if url.scheme() != "https"
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(DeliveryError::new("delivery_origin_invalid"));
    }
    let environment = config
        .environment_id
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty());
    let draft = config.playbook_source.unwrap_or_default() == RequestedPlaybook::Draft;
    if draft && (environment.is_none() || environment == Some("production")) {
        return Err(DeliveryError::new("draft_not_allowed_in_production"));
    }
    if environment.is_some_and(|env| env != "production" && !valid_environment(env)) {
        return Err(DeliveryError::new("environment_invalid"));
    }
    if config.server_key.is_empty() || !config.server_key.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(DeliveryError::new("delivery_credential_invalid"));
    }
    url.set_path("/api/sdk/config");
    if let Some(env) = environment {
        url.query_pairs_mut().append_pair("environment_id", env);
    }
    if draft {
        url.query_pairs_mut().append_pair("playbook", "draft");
    }
    let response = transport.get(&DeliveryRequest {
        url,
        bearer: config.server_key.clone(),
    })?;
    if response.status != 200 {
        let body: Value = serde_json::from_slice(&response.body).unwrap_or(Value::Null);
        let mut error = refusal(&body, draft, response.status);
        error.status = Some(response.status);
        error.requested_environment = environment.map(str::to_owned);
        let request_id = body["request_id"].as_str().or_else(|| {
            response
                .headers
                .iter()
                .find(|(key, _)| key.eq_ignore_ascii_case("x-request-id"))
                .map(|(_, value)| value.as_str())
        });
        error.request_id = request_id
            .filter(|s| {
                !s.is_empty()
                    && s.len() <= 128
                    && s.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
            })
            .map(str::to_owned);
        return Err(error);
    }
    let mut headers = HashMap::new();
    for (name, value) in &response.headers {
        let key = name.to_ascii_lowercase();
        if (key.starts_with("x-rt-") || key == "x-bundle-sha256")
            && headers.insert(key, value.as_str()).is_some()
        {
            return Err(DeliveryError::new("environment_delivery_mismatch"));
        }
    }
    let digest = format!("{:x}", Sha256::digest(&response.body));
    let mismatch = DeliveryError::new("environment_delivery_mismatch");
    if headers.get("x-bundle-sha256") != Some(&digest.as_str()) {
        return Err(mismatch);
    }
    let mut raw: Value = serde_json::from_slice(&response.body)
        .map_err(|_| DeliveryError::new("invalid_delivery_playbook"))?;
    if raw.get("environments").is_some() {
        return Err(mismatch);
    }
    assert_playbook_payload_readable(&raw, None, None)
        .map_err(|_| DeliveryError::new("invalid_delivery_playbook"))?;
    let scope = read_scope(&raw)?;
    let version = raw["playbook_version_id"]
        .as_str()
        .filter(|v| !v.is_empty())
        .ok_or_else(|| mismatch.clone())?
        .to_owned();
    if environment.is_some_and(|env| env != scope.environment_id)
        || *headers.get("x-rt-environment-id").unwrap_or(&"production") != scope.environment_id
    {
        return Err(mismatch);
    }
    let mut actual = "released";
    let mut fallback = None;
    if draft {
        let source: DeliveryPlaybook = serde_json::from_value(raw.clone())
            .map_err(|_| DeliveryError::new("invalid_delivery_playbook"))?;
        if raw["format_version"] != "1.1.0"
            || raw["artifact_type"] != "playbook"
            || !valid_environment(&scope.environment_id)
        {
            return Err(mismatch);
        }
        match source.playbook_source {
            PlaybookSource::Draft { draft_id } => {
                actual = "draft";
                if draft_id.as_str() != version
                    || headers.get("x-rt-draft-id") != Some(&version.as_str())
                    || headers.contains_key("x-rt-playbook-reason")
                {
                    return Err(mismatch);
                }
            }
            PlaybookSource::Released { reason } => {
                if reason != "no_active_draft"
                    || headers.get("x-rt-playbook-reason") != Some(&reason.as_str())
                    || headers.contains_key("x-rt-draft-id")
                {
                    return Err(mismatch);
                }
                fallback = Some(reason);
            }
        }
        if headers.get("x-rt-playbook-source") != Some(&actual) {
            return Err(mismatch);
        }
        raw.as_object_mut()
            .ok_or_else(|| mismatch.clone())?
            .remove("playbook_source");
        raw["format_version"] = "1.0.0".into();
    } else if raw.get("playbook_source").is_some()
        || [
            "x-rt-playbook-source",
            "x-rt-draft-id",
            "x-rt-playbook-reason",
        ]
        .iter()
        .any(|p| headers.contains_key(*p))
    {
        return Err(mismatch);
    }
    serde_json::from_value::<Playbook>(raw.clone())
        .map_err(|_| DeliveryError::new("invalid_delivery_playbook"))?;
    Ok((
        raw,
        DeliveryInfo {
            scope,
            requested_source: (if draft { "draft" } else { "launched" }).into(),
            actual_source: actual.into(),
            version_id: Some(version),
            content_sha256: Some(digest),
            fallback_reason: fallback,
        },
    ))
}

#[cfg(test)]
mod refusal_tests {
    use super::refusal;
    use serde_json::{json, Value};

    #[test]
    fn invalid_draft_reports_only_valid_bounded_findings() {
        let body: Value = serde_json::from_str(include_str!(
            "../../../tests/parity/delivery-source/invalid.json"
        ))
        .unwrap();
        let error = refusal(&body, true, 422);
        assert_eq!(error.code, "draft_invalid");
        assert_eq!(error.findings.len(), 1);
        assert_eq!(
            error.findings[0].target_ref.object_type.as_deref(),
            Some("plan")
        );
        for rows in [
            Value::Null,
            json!([{}]),
            json!(vec![body["findings"][0].clone(); 257]),
        ] {
            let invalid = refusal(&json!({"error":"draft_invalid","findings":rows}), true, 422);
            assert_eq!(invalid.code, "draft_delivery_invalid_response");
            assert!(invalid.findings.is_empty());
        }
    }
}
