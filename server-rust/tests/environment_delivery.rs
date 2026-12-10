//! Native transport, source parsing, and atomic refresh regressions.
#![cfg(feature = "connected-delivery")]
use revturbine::delivery::{
    init_revturbine, ConnectedDelivery, Delivery, DeliveryError, DeliveryRequest, DeliveryResponse,
    DeliveryScope, RequestedPlaybook, ScopedUserContext, Transport,
};
use revturbine::sdk::UserContext;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::sync::Arc;

fn context(environment: &str) -> ScopedUserContext {
    ScopedUserContext {
        scope: DeliveryScope {
            tenant_id: "tenant_one".into(),
            environment_id: environment.into(),
        },
        context: UserContext {
            tenant_id: "tenant_one".into(),
            user_id: "user".into(),
            ..Default::default()
        },
    }
}
struct Example<'a>(&'a [u8]);
impl Transport for Example<'static> {
    fn get(&self, request: &DeliveryRequest) -> Result<DeliveryResponse, DeliveryError> {
        assert_eq!(
            request.url.as_str(),
            "https://example.invalid/api/sdk/config?environment_id=sandbox&playbook=draft"
        );
        let artifact: Value = serde_json::from_slice(self.0).unwrap();
        let source = artifact["playbook_source"]["kind"].as_str().unwrap();
        let metadata = if source == "draft" {
            ("x-rt-draft-id", "draft_one")
        } else {
            ("x-rt-playbook-reason", "no_active_draft")
        };
        Ok(DeliveryResponse {
            status: 200,
            body: self.0.to_vec(),
            headers: vec![
                (
                    "x-bundle-sha256".into(),
                    format!("{:x}", Sha256::digest(self.0)),
                ),
                ("x-rt-environment-id".into(), "sandbox".into()),
                ("x-rt-playbook-source".into(), source.into()),
                (metadata.0.into(), metadata.1.into()),
            ],
        })
    }
}
#[test]
fn direct_transport_accepts_both_canonical_sources_and_revokes_on_bad_context() {
    for (body, source) in [
        (
            include_bytes!("../../tests/parity/delivery-source/draft.json").as_slice(),
            "draft",
        ),
        (
            include_bytes!("../../tests/parity/delivery-source/released.json").as_slice(),
            "released",
        ),
    ] {
        let session = init_revturbine(
            Delivery::Connected(ConnectedDelivery {
                origin: "https://example.invalid".into(),
                server_key: "test-fake".into(),
                environment_id: Some("sandbox".into()),
                playbook_source: Some(RequestedPlaybook::Draft),
            }),
            context("sandbox"),
            Arc::new(Example(body)),
        )
        .unwrap();
        assert_eq!(session.delivery_info().unwrap().actual_source, source);
        assert!(session.get_eligible_plans().is_ok());
        assert_eq!(
            session.refresh(context("production")).unwrap_err().code,
            "user_context_identity_mismatch"
        );
        assert_eq!(
            session.delivery_info().unwrap_err().code,
            "playbook_unavailable"
        );
        assert!(session.refresh(context("sandbox")).is_ok());
    }
}

#[test]
fn newer_failed_refresh_prevents_older_success_from_restoring_decisions() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Barrier;
    struct Delayed {
        calls: AtomicUsize,
        entered: Barrier,
        resume: Barrier,
    }
    impl Transport for Delayed {
        fn get(&self, request: &DeliveryRequest) -> Result<DeliveryResponse, DeliveryError> {
            match self.calls.fetch_add(1, Ordering::SeqCst) {
                1 => {
                    self.entered.wait();
                    self.resume.wait();
                }
                2 => {
                    return Ok(DeliveryResponse {
                        status: 422,
                        headers: vec![],
                        body: br#"{"error":"draft_invalid","request_id":"req_1","findings":[]}"#
                            .to_vec(),
                    })
                }
                _ => {}
            }
            Example(include_bytes!(
                "../../tests/parity/delivery-source/draft.json"
            ))
            .get(request)
        }
    }
    let transport = Arc::new(Delayed {
        calls: AtomicUsize::new(0),
        entered: Barrier::new(2),
        resume: Barrier::new(2),
    });
    let session = init_revturbine(
        Delivery::Connected(ConnectedDelivery {
            origin: "https://example.invalid".into(),
            server_key: "test-only".into(),
            environment_id: Some("sandbox".into()),
            playbook_source: Some(RequestedPlaybook::Draft),
        }),
        context("sandbox"),
        transport.clone(),
    )
    .unwrap();
    std::thread::scope(|threads| {
        let old = threads.spawn(|| session.refresh(context("sandbox")));
        transport.entered.wait();
        assert!(session.can("feature").is_err());
        let error = session.refresh(context("sandbox")).unwrap_err();
        assert_eq!(error.code, "draft_invalid");
        assert_eq!(error.request_id.as_deref(), Some("req_1"));
        transport.resume.wait();
        assert_eq!(old.join().unwrap().unwrap_err().code, "refresh_superseded");
        assert!(session.get_eligible_plans().is_err());
    });
    assert!(session.refresh(context("sandbox")).is_ok());
}
