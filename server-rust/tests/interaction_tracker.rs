//! Interaction tracking and suppression windows.
//!
//! Mirrors `server-python/tests/state/test_interaction_tracker.py`. The clock
//! is pinned throughout — suppression is time-dependent, and every window
//! boundary below would otherwise need a sleep.

use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::Arc;

use serde_json::json;

use revturbine::state::{
    InMemoryStorage, InteractionTracker, RevTurbineStorage, TreatmentInteractionInput,
    DEFAULT_DISMISS_COOLDOWN_MS, DEFAULT_REMIND_LATER_MS,
};

const T0: i64 = 1_700_000_000_000;

#[derive(Clone)]
struct TestClock(Arc<AtomicI64>);

impl TestClock {
    fn new(at: i64) -> Self {
        Self(Arc::new(AtomicI64::new(at)))
    }
    fn advance(&self, ms: i64) {
        self.0.fetch_add(ms, Ordering::SeqCst);
    }
}

fn tracker(clock: &TestClock) -> InteractionTracker<InMemoryStorage> {
    let c = clock.0.clone();
    InteractionTracker::with_options(
        InMemoryStorage::new(),
        "tenant_1",
        "user_1",
        DEFAULT_DISMISS_COOLDOWN_MS,
        DEFAULT_REMIND_LATER_MS,
        Box::new(move || c.load(Ordering::SeqCst)),
    )
}

fn interaction(kind: &'static str) -> TreatmentInteractionInput<'static> {
    TreatmentInteractionInput {
        placement_id: "pl_1",
        user_id: "user_1",
        treatment_id: None,
        interaction_type: kind,
        interaction_at: None,
        metadata: None,
    }
}

#[test]
fn nothing_is_suppressed_before_any_interaction() {
    let clock = TestClock::new(T0);
    let t = tracker(&clock);
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}

#[test]
fn dismiss_suppresses_for_the_default_cooldown() {
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    t.track(&interaction("dismiss"));

    let r = t.check_suppression("pl_1", "user_1", None);
    assert!(r.suppressed);
    assert_eq!(r.reason.as_deref(), Some("suppressed_by_dismiss_cooldown"));

    // Exactly at expiry the window releases — `<= now` is not suppressed.
    clock.advance(DEFAULT_DISMISS_COOLDOWN_MS);
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}

#[test]
fn remind_me_later_uses_its_own_window_and_reason() {
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    t.track(&interaction("remind_me_later"));

    let r = t.check_suppression("pl_1", "user_1", None);
    assert!(r.suppressed);
    assert_eq!(
        r.reason.as_deref(),
        Some("suppressed_until_remind_window"),
        "remind-me-later must be distinguishable from a dismissal",
    );

    clock.advance(DEFAULT_REMIND_LATER_MS - 1);
    assert!(t.check_suppression("pl_1", "user_1", None).suppressed);
    clock.advance(1);
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}

#[test]
fn a_bare_cta_click_starts_no_dismissal_cooldown() {
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    t.track(&interaction("cta_clicked"));
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}

#[test]
fn zero_dismissal_cooldown_is_immediate_but_absent_is_seven_days() {
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    let metadata = json!({"cooldown_ms": 0});
    let mut input = interaction("dismiss");
    input.metadata = Some(&metadata);
    t.track(&input);
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
    t.track(&interaction("dismiss"));
    clock.advance(DEFAULT_DISMISS_COOLDOWN_MS - 1);
    assert!(t.check_suppression("pl_1", "user_1", None).suppressed);
    clock.advance(1);
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}

#[test]
fn a_completed_cta_does_not_suppress() {
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    t.track(&interaction("cta_completed"));

    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
    clock.advance(5 * 60 * 1000);
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}

#[test]
fn metadata_overrides_the_default_windows() {
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    let meta = json!({ "cooldown_ms": 1_000 });
    t.track(&TreatmentInteractionInput {
        metadata: Some(&meta),
        ..interaction("dismiss")
    });

    clock.advance(999);
    assert!(t.check_suppression("pl_1", "user_1", None).suppressed);
    clock.advance(1);
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}

#[test]
fn remind_after_seconds_is_seconds_not_milliseconds() {
    // A unit mix-up here would shorten every reminder by 1000x.
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    let meta = json!({ "remind_after_seconds": 30 });
    t.track(&TreatmentInteractionInput {
        metadata: Some(&meta),
        ..interaction("remind_me_later")
    });

    clock.advance(29_999);
    assert!(t.check_suppression("pl_1", "user_1", None).suppressed);
    clock.advance(1);
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}

#[test]
fn invalid_metadata_falls_back_to_the_default() {
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    for bad in [json!(-5), json!("abc"), json!(null)] {
        let meta = json!({ "cooldown_ms": bad });
        let mut t2 = tracker(&clock);
        t2.track(&TreatmentInteractionInput {
            metadata: Some(&meta),
            ..interaction("dismiss")
        });
        assert!(
            t2.check_suppression("pl_1", "user_1", None).suppressed,
            "bad override {bad} should fall back, not disable suppression",
        );
    }
    t.track(&interaction("dismiss"));
}

#[test]
fn suppression_is_scoped_per_placement_and_treatment() {
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    t.track(&interaction("dismiss"));

    assert!(t.check_suppression("pl_1", "user_1", None).suppressed);
    assert!(!t.check_suppression("pl_2", "user_1", None).suppressed);
    assert!(
        !t.check_suppression("pl_1", "user_1", Some("tr_a"))
            .suppressed
    );
    assert!(!t.check_suppression("pl_1", "user_2", None).suppressed);
}

#[test]
fn clear_suppression_drops_the_window() {
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    t.track(&interaction("dismiss"));
    assert!(t.check_suppression("pl_1", "user_1", None).suppressed);

    t.clear_suppression("pl_1", "user_1", None);
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}

#[test]
fn an_unrecognized_interaction_type_leaves_an_existing_window_intact() {
    // The TS spreads the prior state then sets per-branch, so an unknown type
    // records the interaction without clearing suppression. Dropping the
    // window here would let a stray event un-dismiss a placement.
    let clock = TestClock::new(T0);
    let mut t = tracker(&clock);
    t.track(&interaction("dismiss"));
    t.track(&interaction("some_future_event"));

    assert!(
        t.check_suppression("pl_1", "user_1", None).suppressed,
        "an unknown event must not clear an active dismissal",
    );
}

#[test]
fn state_persists_and_rehydrates_across_instances() {
    let clock = TestClock::new(T0);
    let mut storage = InMemoryStorage::new();
    {
        let c = clock.0.clone();
        let mut t = InteractionTracker::with_options(
            &mut storage as &mut dyn RevTurbineStorage,
            "tenant_1",
            "user_1",
            DEFAULT_DISMISS_COOLDOWN_MS,
            DEFAULT_REMIND_LATER_MS,
            Box::new(move || c.load(Ordering::SeqCst)),
        );
        t.track(&interaction("dismiss"));
    }

    let c = clock.0.clone();
    let t2 = InteractionTracker::with_options(
        &mut storage as &mut dyn RevTurbineStorage,
        "tenant_1",
        "user_1",
        DEFAULT_DISMISS_COOLDOWN_MS,
        DEFAULT_REMIND_LATER_MS,
        Box::new(move || c.load(Ordering::SeqCst)),
    );
    assert!(
        t2.check_suppression("pl_1", "user_1", None).suppressed,
        "a dismissal must survive a process restart",
    );
}

#[test]
fn malformed_stored_json_is_discarded_not_fatal() {
    let clock = TestClock::new(T0);
    let mut storage = InMemoryStorage::new();
    storage.set_item("revturbine:interaction-state:tenant_1:user_1", "{not json");

    let c = clock.0.clone();
    let t = InteractionTracker::with_options(
        &mut storage as &mut dyn RevTurbineStorage,
        "tenant_1",
        "user_1",
        DEFAULT_DISMISS_COOLDOWN_MS,
        DEFAULT_REMIND_LATER_MS,
        Box::new(move || c.load(Ordering::SeqCst)),
    );
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}

#[test]
fn independent_explicit_and_reminder_windows_survive_reload() {
    for category in ["fixed", "gated", "upsell", "usage", "trials", "retention"] {
        for (explicit_ms, remind_seconds) in [(1_000, 60), (60_000, 1)] {
            let clock = TestClock::new(T0);
            let mut storage = InMemoryStorage::new();
            storage.set_item("revturbine:interaction-state:tenant_1:user_1", &json!({
                "tenant_1:user_1:pl_1:default": { "updated_at": "2026-01-01T00:00:00Z", "last_interaction_type": "suppress", "suppressed_until": T0 + explicit_ms }
            }).to_string());
            {
                let c = clock.0.clone();
                let mut t = InteractionTracker::with_options(
                    &mut storage as &mut dyn RevTurbineStorage,
                    "tenant_1",
                    "user_1",
                    DEFAULT_DISMISS_COOLDOWN_MS,
                    DEFAULT_REMIND_LATER_MS,
                    Box::new(move || c.load(Ordering::SeqCst)),
                );
                let meta = json!({ "remind_after_seconds": remind_seconds });
                t.track(&TreatmentInteractionInput {
                    metadata: Some(&meta),
                    ..interaction("remind_me_later")
                });
            }
            clock.advance(2_000);
            let c = clock.0.clone();
            let t = InteractionTracker::with_options(
                storage,
                "tenant_1",
                "user_1",
                DEFAULT_DISMISS_COOLDOWN_MS,
                DEFAULT_REMIND_LATER_MS,
                Box::new(move || c.load(Ordering::SeqCst)),
            );
            let explicit_window_open = explicit_ms > 2_000;
            let reminder_window_open = category != "gated" && remind_seconds * 1_000 > 2_000;
            assert_eq!(
                t.check_suppression_for_category("pl_1", "user_1", None, category)
                    .suppressed,
                explicit_window_open || reminder_window_open,
                "category={category}, explicit_ms={explicit_ms}, remind_seconds={remind_seconds}",
            );
        }
    }
}

#[test]
fn legacy_conversion_window_cannot_return_after_impression() {
    let clock = TestClock::new(T0);
    let mut storage = InMemoryStorage::new();
    storage.set_item("revturbine:interaction-state:tenant_1:user_1", &json!({
        "tenant_1:user_1:pl_1:default": { "updated_at": "2026-01-01T00:00:00Z", "last_interaction_type": "cta_completed", "suppressed_until": T0 + 60_000 }
    }).to_string());
    {
        let c = clock.0.clone();
        let mut t = InteractionTracker::with_options(
            &mut storage as &mut dyn RevTurbineStorage,
            "tenant_1",
            "user_1",
            DEFAULT_DISMISS_COOLDOWN_MS,
            DEFAULT_REMIND_LATER_MS,
            Box::new(move || c.load(Ordering::SeqCst)),
        );
        t.track(&interaction("impression"));
        assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
    }
    let c = clock.0.clone();
    let t = InteractionTracker::with_options(
        storage,
        "tenant_1",
        "user_1",
        DEFAULT_DISMISS_COOLDOWN_MS,
        DEFAULT_REMIND_LATER_MS,
        Box::new(move || c.load(Ordering::SeqCst)),
    );
    assert!(!t.check_suppression("pl_1", "user_1", None).suppressed);
}
