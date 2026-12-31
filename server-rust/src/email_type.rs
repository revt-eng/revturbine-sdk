//! Email Type: the shared classifier and the customer-override rule (ST-1810).
//!
//! Rust port of scaffold's `src/user/controllers/email-type.ts`. Email Type is
//! `business` or `personal` (Kent, 2026-12-29: unknown is not allowed, the
//! default is business). Only the domain of an address is read, and only the
//! type ever leaves this module: never the address.
//!
//! `tests/parity/email-type-ports.test.ts` fails when the two lists below differ from
//! scaffold's, and the `resolve_email_type` parity fixture runs the same cases
//! through every port.

use serde_json::Value;

/// What an address nobody classified as personal reads as.
pub const DEFAULT_EMAIL_TYPE: &str = "business";

/// The Email Type vocabulary.
pub const EMAIL_TYPES: [&str; 2] = ["business", "personal"];

/// The value the vocabulary carried before ST-1810. Read as business, never
/// written.
pub const LEGACY_EMAIL_TYPE_UNKNOWN: &str = "unknown";

/// Consumer mailbox domains. Sorted.
///
/// Source: email-type.ts (`PERSONAL_EMAIL_DOMAINS`)
pub const PERSONAL_EMAIL_DOMAINS: [&str; 70] = [
    "126.com",
    "139.com",
    "163.com",
    "alice.it",
    "att.net",
    "bellsouth.net",
    "bigpond.com",
    "bk.ru",
    "bol.com.br",
    "btinternet.com",
    "charter.net",
    "comcast.net",
    "cox.net",
    "daum.net",
    "docomo.ne.jp",
    "duck.com",
    "ezweb.ne.jp",
    "fastmail.com",
    "foxmail.com",
    "free.fr",
    "gmail.com",
    "googlemail.com",
    "hanmail.net",
    "hey.com",
    "icloud.com",
    "inbox.ru",
    "interia.pl",
    "laposte.net",
    "libero.it",
    "list.ru",
    "mac.com",
    "mail.com",
    "mail.ru",
    "me.com",
    "msn.com",
    "naver.com",
    "ntlworld.com",
    "o2.pl",
    "optusnet.com.au",
    "orange.fr",
    "pm.me",
    "proton.me",
    "protonmail.com",
    "qq.com",
    "rediffmail.com",
    "rogers.com",
    "sbcglobal.net",
    "seznam.cz",
    "sfr.fr",
    "shaw.ca",
    "sina.com",
    "sky.com",
    "softbank.ne.jp",
    "t-online.de",
    "terra.com.br",
    "tiscali.it",
    "tuta.io",
    "tutanota.com",
    "uol.com.br",
    "verizon.net",
    "virgilio.it",
    "virginmedia.com",
    "wanadoo.fr",
    "web.de",
    "wp.pl",
    "yandex.com",
    "yandex.ru",
    "yeah.net",
    "ymail.com",
    "zoho.com",
];

/// Providers that run one consumer brand under many regional domains
/// (`yahoo.co.jp`, `hotmail.fr`). A domain that starts with one of these is
/// personal. Sorted.
///
/// Source: email-type.ts (`PERSONAL_EMAIL_DOMAIN_PREFIXES`)
pub const PERSONAL_EMAIL_DOMAIN_PREFIXES: [&str; 6] =
    ["aol.", "gmx.", "hotmail.", "live.", "outlook.", "yahoo."];

/// What JavaScript's `String.prototype.trim()` and the `\s` class treat as
/// white space. Rust's own `char::is_whitespace` set differs (it has U+0085
/// and lacks U+FEFF), so the set is spelled out to keep the ports identical.
fn is_js_whitespace(c: char) -> bool {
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
}

/// Classify an address by its domain and return only the coarse type.
///
/// A domain on the personal-provider list is `personal`; anything else is
/// `business`, including an absent or malformed address and one with no
/// usable domain.
///
/// Source: email-type.ts (`classifyEmailType`)
#[must_use]
pub fn classify_email_type(email: Option<&str>) -> &'static str {
    let Some(email) = email else {
        return DEFAULT_EMAIL_TYPE;
    };
    let address = email.trim_matches(is_js_whitespace);
    let at = match address.rfind('@') {
        Some(at) if at > 0 => at,
        _ => return DEFAULT_EMAIL_TYPE,
    };
    let domain = address[at + 1..]
        .trim_matches(is_js_whitespace)
        .to_lowercase();
    if domain.is_empty()
        || domain.chars().any(is_js_whitespace)
        || domain.starts_with('.')
        || domain.ends_with('.')
    {
        return DEFAULT_EMAIL_TYPE;
    }
    let is_personal = PERSONAL_EMAIL_DOMAINS.contains(&domain.as_str())
        || PERSONAL_EMAIL_DOMAIN_PREFIXES
            .iter()
            .any(|prefix| domain.starts_with(prefix));
    if is_personal {
        "personal"
    } else {
        "business"
    }
}

/// Decide an Email Type: the customer's own value, else the classifier.
///
/// `override_value` is the customer's own classification when they supplied
/// one. A vocabulary value wins over the classifier; the retired `unknown`
/// reads as `business`; absent, `null` or any other value falls through to
/// the classifier for `email`.
///
/// Source: email-type.ts (`resolveEmailType`)
#[must_use]
pub fn resolve_email_type(email: Option<&str>, override_value: Option<&Value>) -> &'static str {
    match override_value.and_then(Value::as_str) {
        Some("personal") => "personal",
        Some("business" | LEGACY_EMAIL_TYPE_UNKNOWN) => DEFAULT_EMAIL_TYPE,
        _ => classify_email_type(email),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn classifies_by_domain_and_defaults_to_business() {
        assert_eq!(classify_email_type(Some(" Ada@Gmail.com ")), "personal");
        assert_eq!(classify_email_type(Some("ada@yahoo.co.jp")), "personal");
        assert_eq!(classify_email_type(Some("ada@acme.io")), "business");
        assert_eq!(classify_email_type(Some("@gmail.com")), "business");
        assert_eq!(classify_email_type(Some("ada@gmail.com.")), "business");
        assert_eq!(classify_email_type(Some("ada@gm ail.com")), "business");
        assert_eq!(classify_email_type(Some("no-at-sign")), "business");
        assert_eq!(classify_email_type(None), "business");
    }

    #[test]
    fn the_customers_own_value_wins_and_unknown_reads_as_business() {
        let personal = json!("personal");
        let business = json!("business");
        let unknown = json!("unknown");
        let junk = json!("work");
        let number = json!(7);
        assert_eq!(
            resolve_email_type(Some("a@acme.io"), Some(&personal)),
            "personal"
        );
        assert_eq!(
            resolve_email_type(Some("a@gmail.com"), Some(&business)),
            "business"
        );
        assert_eq!(
            resolve_email_type(Some("a@gmail.com"), Some(&unknown)),
            "business"
        );
        assert_eq!(
            resolve_email_type(Some("a@gmail.com"), Some(&junk)),
            "personal"
        );
        assert_eq!(
            resolve_email_type(Some("a@gmail.com"), Some(&number)),
            "personal"
        );
        assert_eq!(
            resolve_email_type(Some("a@gmail.com"), Some(&Value::Null)),
            "personal"
        );
        assert_eq!(resolve_email_type(None, None), "business");
    }

    #[test]
    fn the_lists_are_sorted_and_lower_case() {
        assert!(PERSONAL_EMAIL_DOMAINS
            .windows(2)
            .all(|pair| pair[0] < pair[1]));
        assert!(PERSONAL_EMAIL_DOMAIN_PREFIXES
            .windows(2)
            .all(|pair| pair[0] < pair[1]));
        assert!(PERSONAL_EMAIL_DOMAINS
            .iter()
            .all(|domain| *domain == domain.to_lowercase()));
    }
}
