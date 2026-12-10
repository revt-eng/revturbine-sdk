//! Prepare the selected price overlay before handing a file to the evaluator.
use super::{http::valid_environment, DeliveryError};
use crate::config::assert_playbook_extensions_supported;
use crate::types::PortablePlaybookEnvironmentConfig;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

fn price_field(key: &str) -> bool {
    let key = key.to_ascii_lowercase();
    matches!(
        key.as_str(),
        "priceid" | "priceids" | "price_id" | "price_ids"
    ) || ["stripe", "provider"].iter().any(|prefix| {
        key.split_once(prefix).is_some_and(|(_, rest)| {
            rest.split_once("price")
                .is_some_and(|(_, tail)| tail.contains("id"))
        })
    })
}
fn collect_tokens(text: &str, result: &mut HashSet<String>) {
    for word in text.split(|c: char| !c.is_ascii_alphanumeric() && c != '_') {
        if word.starts_with("price_") && word.len() > 6 {
            result.insert(word.to_owned());
        }
    }
}
fn inventory(value: &Value, prices: &mut HashSet<String>, opaque: bool) {
    match value {
        Value::Array(items) => items.iter().for_each(|v| inventory(v, prices, opaque)),
        Value::Object(obj) => {
            for (key, child) in obj {
                if opaque {
                    collect_tokens(key, prices);
                }
                let field = price_field(key);
                if field {
                    if let Some(text) = child.as_str() {
                        prices.insert(text.to_owned());
                    }
                }
                inventory(child, prices, opaque || field || key == "extension_rules");
            }
        }
        Value::String(text) if opaque => collect_tokens(text, prices),
        _ => {}
    }
}
fn strip(value: &mut Value) {
    match value {
        Value::Object(obj) => {
            for (key, child) in obj.iter_mut() {
                if price_field(key) {
                    *child = Value::Null;
                } else if key == "extension_rules" {
                    if let Some(rules) = child.as_array_mut() {
                        rules.retain(|rule| {
                            let mut ids = HashSet::new();
                            inventory(rule, &mut ids, true);
                            ids.is_empty()
                        });
                    }
                } else {
                    strip(child);
                }
            }
        }
        Value::Array(items) => items.iter_mut().for_each(strip),
        _ => {}
    }
}
pub(super) fn prepare(raw: &Value, environment: &str) -> Result<Value, DeliveryError> {
    let mut view = raw.clone();
    let obj = view
        .as_object_mut()
        .ok_or(DeliveryError::new("invalid_delivery_playbook"))?;
    let Some(section) = obj.remove("environments") else {
        return Ok(view);
    };
    assert_playbook_extensions_supported(&view)
        .map_err(|_| DeliveryError::new("invalid_delivery_playbook"))?;
    if environment != "production" && !valid_environment(environment) {
        return Err(DeliveryError::new("environment_invalid"));
    }
    let invalid = DeliveryError::new("invalid_environment_price_settings");
    let mut known = HashSet::new();
    inventory(&view, &mut known, false);
    let mut selected = HashMap::new();
    for (name, body) in section.as_object().ok_or_else(|| invalid.clone())? {
        if !valid_environment(name) {
            return Err(DeliveryError::new("environment_invalid"));
        }
        let cfg: PortablePlaybookEnvironmentConfig =
            serde_json::from_value(body.clone()).map_err(|_| invalid.clone())?;
        let Some(links) = cfg.price_links else {
            continue;
        };
        let mut used = HashSet::new();
        for (kind, entries) in [
            ("plan_variations", links.plan_variations),
            ("addon_variations", links.addon_variations),
        ] {
            let mut handles = HashSet::new();
            for link in entries {
                let handle = link.handle.to_string();
                let price = link.stripe_price_id.to_string();
                let row = view[kind]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .find(|v| {
                        v["handle"] == handle && v["is_current"] != false && v["is_deleted"] != true
                    })
                    .ok_or_else(|| invalid.clone())?;
                if row["price_source"] == "clerk"
                    || known.contains(&price)
                    || !used.insert(price.clone())
                    || !handles.insert(handle.clone())
                {
                    return Err(invalid);
                }
                if name == environment {
                    selected.insert((kind, handle), price);
                }
            }
        }
    }
    view["environment_id"] = Value::String(environment.to_owned());
    if environment != "production" {
        strip(&mut view);
        for kind in ["plan_variations", "addon_variations"] {
            if let Some(rows) = view.get_mut(kind) {
                for row in rows.as_array_mut().ok_or_else(|| invalid.clone())? {
                    let key = row["handle"].as_str().unwrap_or_default().to_owned();
                    row.as_object_mut().ok_or_else(|| invalid.clone())?.insert(
                        "stripe_price_id".into(),
                        selected
                            .get(&(kind, key))
                            .cloned()
                            .map_or(Value::Null, Value::String),
                    );
                }
            }
        }
    }
    Ok(view)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prepares_shared_portable_file_without_modifying_it() {
        let file = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../tests/parity/portable-file/price-links.json");
        let fixture: Value = serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap();
        let original = fixture["file"].clone();
        for case in fixture["expected"].as_array().unwrap() {
            let env = case["environment"].as_str().unwrap();
            let view = prepare(&original, env).unwrap();
            assert_eq!(view["environment_id"], env);
            assert!(view.get("environments").is_none());
            assert_eq!(
                view["plan_variations"][0]["stripe_price_id"],
                case["plan_price"]
            );
            assert_eq!(
                view["addon_variations"][0]["stripe_price_id"],
                case["addon_price"]
            );
            assert_eq!(
                view["extension_rules"].as_array().unwrap().len() as u64,
                case["extension_count"].as_u64().unwrap()
            );
        }
        assert_eq!(original, fixture["file"]);
    }
}
