//! Environment-scoped Playbook delivery for a single application user.
mod file;
mod http;

use crate::config::{parse_playbook_or_throw, LegacyConfigTargetDefaults};
use crate::decisions::EntitlementCheckResult;
use crate::plans::{EligibleAddon, EligiblePlan};
use crate::runtime::PlacementDecisionInput;
use crate::sdk::{RevTurbineCustomerSdk, UserContext};
use crate::trials::TrialEvaluation;
use crate::types::ValidationFinding;
pub use http::{
    ConnectedDelivery, DeliveryRequest, DeliveryResponse, HttpTransport, RequestedPlaybook,
    Transport,
};
use serde_json::Value;
use std::collections::BTreeSet;
use std::fmt;
use std::sync::{Arc, Mutex};

/// A stable code safe for application diagnostics.
#[derive(Debug, Clone)]
pub struct DeliveryError {
    /// Stable SDK or producer refusal.
    pub code: &'static str,
    /// Structured validation findings from an invalid draft.
    pub findings: Box<[ValidationFinding]>,
    /// HTTP response status, when available.
    pub status: Option<u16>,
    /// Bounded producer request identifier.
    pub request_id: Option<String>,
    /// Explicit environment requested by this server.
    pub requested_environment: Option<String>,
}
impl DeliveryError {
    /// Construct a local refusal without HTTP diagnostics.
    pub fn new(code: &'static str) -> Self {
        Self {
            code,
            findings: Box::default(),
            status: None,
            request_id: None,
            requested_environment: None,
        }
    }
}
impl fmt::Display for DeliveryError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.code)
    }
}
impl std::error::Error for DeliveryError {}

/// The application asserts that it loaded the context under this scope.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeliveryScope {
    /// Customer tenant identifier.
    pub tenant_id: String,
    /// Environment selected by the application.
    pub environment_id: String,
}
/// User context and its independently supplied scope.
pub struct ScopedUserContext {
    /// Origin of the application-owned context.
    pub scope: DeliveryScope,
    /// Existing SDK context. Moved into this attempt.
    pub context: UserContext,
}
/// File preparation or a direct authenticated GET.
pub enum Delivery {
    /// A portable or legacy file supplied by the host.
    Local {
        /// Original authoring artifact.
        playbook: Value,
        /// Explicit target for a portable file.
        environment_id: Option<String>,
    },
    /// A trusted server endpoint and credential.
    Connected(ConnectedDelivery),
}
/// Provenance and scope of a successfully admitted snapshot.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeliveryInfo {
    /// Resolved tenant/environment.
    pub scope: DeliveryScope,
    /// Local, draft or launched intent.
    pub requested_source: String,
    /// Local, draft or released.
    pub actual_source: String,
    /// Payload version identifier.
    pub version_id: Option<String>,
    /// Exact authenticated bytes of a connected response.
    pub content_sha256: Option<String>,
    /// Explicit producer fallback reason, if present.
    pub fallback_reason: Option<String>,
}
#[derive(Default)]
struct State {
    generation: u64,
    warned: BTreeSet<(String, String, String)>,
    identity: Option<(DeliveryScope, String)>,
    ready: Option<(RevTurbineCustomerSdk, DeliveryInfo)>,
}
/// Optional development callback receiving environment, variation kind, and handle.
pub type DevelopmentWarning = Arc<dyn Fn(&str, &str, &str) + Send + Sync>;

/// Hold this session across refreshes. All decisions consult current readiness.
pub struct DeliverySession {
    delivery: Delivery,
    transport: Arc<dyn Transport>,
    state: Mutex<State>,
    warning: Option<DevelopmentWarning>,
}
/// Load and admit the initial scope before returning a usable session.
pub fn init_revturbine(
    delivery: Delivery,
    scoped_context: ScopedUserContext,
    transport: Arc<dyn Transport>,
) -> Result<DeliverySession, DeliveryError> {
    init_with_development_warning(delivery, scoped_context, transport, None)
}

/// Initialize the same guarded session with opt-in diagnostics for unbound paid prices.
pub fn init_with_development_warning(
    delivery: Delivery,
    scoped_context: ScopedUserContext,
    transport: Arc<dyn Transport>,
    warning: Option<DevelopmentWarning>,
) -> Result<DeliverySession, DeliveryError> {
    let session = DeliverySession {
        delivery,
        transport,
        state: Mutex::new(State::default()),
        warning,
    };
    session.refresh(scoped_context)?;
    Ok(session)
}
impl DeliverySession {
    fn state(&self) -> Result<std::sync::MutexGuard<'_, State>, DeliveryError> {
        self.state
            .lock()
            .map_err(|_| DeliveryError::new("playbook_unavailable"))
    }
    /// Immediately withdraw the old evaluator; only the latest attempt can publish.
    pub fn refresh(&self, scoped: ScopedUserContext) -> Result<DeliveryInfo, DeliveryError> {
        let (generation, identity) = {
            let mut state = self.state()?;
            state.generation += 1;
            state.ready = None;
            (state.generation, state.identity.clone())
        };
        let user = scoped.context.user_id.clone();
        let result = (|| {
            if scoped.scope.tenant_id.trim().is_empty()
                || scoped.scope.environment_id.trim().is_empty()
                || user.trim().is_empty()
            {
                return Err(DeliveryError::new("user_context_scope_required"));
            }
            if scoped.context.tenant_id != scoped.scope.tenant_id {
                return Err(DeliveryError::new("user_context_scope_mismatch"));
            }
            if let Some((old_scope, old_user)) = identity {
                if old_scope != scoped.scope || old_user != user {
                    return Err(DeliveryError::new("user_context_identity_mismatch"));
                }
            }
            let (view, info) = match &self.delivery {
                Delivery::Connected(config) => http::load(config, self.transport.as_ref())?,
                Delivery::Local {
                    playbook,
                    environment_id,
                } => {
                    let env = environment_id
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .unwrap_or("production");
                    let prepared = file::prepare(playbook, env)?;
                    let defaults = LegacyConfigTargetDefaults {
                        tenant_id: scoped.scope.tenant_id.clone(),
                        environment_id: env.to_owned(),
                    };
                    let view =
                        parse_playbook_or_throw(Some(&prepared), "local Playbook", Some(&defaults))
                            .map_err(|_| DeliveryError::new("invalid_delivery_playbook"))?
                            .ok_or(DeliveryError::new("playbook_unavailable"))?;
                    let info = DeliveryInfo {
                        scope: http::read_scope(&view)?,
                        requested_source: "local".into(),
                        actual_source: "local".into(),
                        version_id: view["playbook_version_id"].as_str().map(str::to_owned),
                        content_sha256: None,
                        fallback_reason: None,
                    };
                    (view, info)
                }
            };
            if info.scope != scoped.scope {
                return Err(DeliveryError::new("user_context_scope_mismatch"));
            }
            let sdk = RevTurbineCustomerSdk::new(&scoped.context, &view)
                .map_err(|_| DeliveryError::new("invalid_delivery_playbook"))?;
            let mut warnings = BTreeSet::new();
            if self.warning.is_some() {
                for kind in ["plan_variations", "addon_variations"] {
                    for row in view[kind].as_array().into_iter().flatten() {
                        if matches!(row["price_source"].as_str(), Some("static" | "stripe"))
                            && row["price_amount"]
                                .as_f64()
                                .is_some_and(|v| v.is_finite() && v > 0.0)
                            && row["stripe_price_id"]
                                .as_str()
                                .unwrap_or_default()
                                .is_empty()
                        {
                            if let Some(handle) = row["handle"].as_str() {
                                warnings.insert((
                                    info.scope.environment_id.clone(),
                                    kind.to_owned(),
                                    handle.to_owned(),
                                ));
                            }
                        }
                    }
                }
            }
            Ok((sdk, info, warnings))
        })();
        let mut state = self.state()?;
        if state.generation != generation {
            return Err(DeliveryError::new("refresh_superseded"));
        }
        let (sdk, info, warnings) = result?;
        state.identity = Some((scoped.scope, user));
        state.ready = Some((sdk, info.clone()));
        let newly_warned: Vec<_> = warnings
            .into_iter()
            .filter(|key| state.warned.insert(key.clone()))
            .collect();
        drop(state);
        if let Some(warn) = &self.warning {
            for (env, kind, handle) in newly_warned {
                warn(&env, &kind, &handle);
            }
        }
        Ok(info)
    }
    fn decide<T>(
        &self,
        f: impl FnOnce(&mut RevTurbineCustomerSdk) -> T,
    ) -> Result<T, DeliveryError> {
        let mut state = self.state()?;
        let (sdk, _) = state
            .ready
            .as_mut()
            .ok_or(DeliveryError::new("playbook_unavailable"))?;
        Ok(f(sdk))
    }
    /// Inspect current admission.
    pub fn delivery_info(&self) -> Result<DeliveryInfo, DeliveryError> {
        self.state()?
            .ready
            .as_ref()
            .map(|(_, info)| info.clone())
            .ok_or(DeliveryError::new("playbook_unavailable"))
    }
    /// Check an entitlement for the asserted user.
    pub fn can(&self, handle: &str) -> Result<EntitlementCheckResult, DeliveryError> {
        self.decide(|s| s.can(handle, None))
    }
    /// Check an entitlement.
    pub fn check_entitlement(&self, handle: &str) -> Result<EntitlementCheckResult, DeliveryError> {
        self.can(handle)
    }
    /// List eligible plans.
    pub fn get_eligible_plans(&self) -> Result<Vec<EligiblePlan>, DeliveryError> {
        self.decide(|s| s.get_eligible_plans())
    }
    /// List eligible addons.
    pub fn get_eligible_addons(&self) -> Result<Vec<EligibleAddon>, DeliveryError> {
        self.decide(|s| s.get_eligible_addons())
    }
    /// Resolve one placement.
    pub fn get_placement_decision(
        &self,
        input: &PlacementDecisionInput,
    ) -> Result<Value, DeliveryError> {
        self.decide(|s| s.get_placement_decision(input))
    }
    /// Resolve multiple placements in order.
    pub fn get_placement_decisions(
        &self,
        inputs: &[PlacementDecisionInput],
    ) -> Result<Vec<Value>, DeliveryError> {
        self.decide(|s| s.get_placement_decisions(inputs))
    }
    /// Resolve the placement for a surface slot.
    pub fn get_placement(&self, input: &Value) -> Result<Option<Value>, DeliveryError> {
        self.decide(|s| s.get_placement(input))
    }
    /// Evaluate trial status with caller-supplied time and current scoped rules.
    pub fn evaluate_trial_status(
        &self,
        instances: &[Value],
        now: &str,
        base_plan: Option<&str>,
        usage: Option<&Value>,
    ) -> Result<TrialEvaluation, DeliveryError> {
        self.decide(|s| s.evaluate_trial_status(instances, now, base_plan, usage))
    }
}
