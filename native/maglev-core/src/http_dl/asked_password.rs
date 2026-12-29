//! Does a site ask for a name and password itself (HTTP Basic or Digest)?
//!
//! The browser answers such a prompt on its own and keeps the password: nothing hands it to the engine. So the app must not
//! say that signing in there makes a download go on. A 401 without such a prompt is a sign-in on a page, whose cookies the
//! download can go on with.
//!
//! API checked against reqwest 0.13 (docs.rs/reqwest/0.13): `Response::{status, headers}`, `header::HeaderMap::get_all`.

use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::Arc;

use reqwest::header::{HeaderMap, WWW_AUTHENTICATE};

/// What the last 401 to one download's requests asked for. Clones share it, so it travels with the request headers and
/// whoever judges the refusal can still read it.
#[derive(Debug, Clone, Default)]
pub struct AskedPassword(Arc<AtomicBool>);

impl AskedPassword {
    /// Notes a final answer. Only a 401 says anything here.
    pub fn note(&self, status: u16, headers: &HeaderMap) {
        if status == 401 {
            self.0.store(asks_password(headers), Relaxed);
        }
    }

    /// Publishes a 401 challenge that was recorded separately while requests ran concurrently.
    pub(super) fn copy_from(&self, other: &Self) {
        self.0.store(other.get(), Relaxed);
    }

    pub fn get(&self) -> bool {
        self.0.load(Relaxed)
    }
}

/// True when one of the challenges is Basic or Digest. A header can hold several, with commas between them and between
/// the values of each, and a comma or a word inside quotes is only text.
fn asks_password(headers: &HeaderMap) -> bool {
    headers.get_all(WWW_AUTHENTICATE).iter().any(|v| {
        let bare = without_quoted(&String::from_utf8_lossy(v.as_bytes()));
        bare.split(',')
            .filter_map(|part| part.split_whitespace().next())
            .any(|word| word.eq_ignore_ascii_case("basic") || word.eq_ignore_ascii_case("digest"))
    })
}

fn without_quoted(s: &str) -> String {
    let (mut out, mut quoted, mut escaped) = (String::new(), false, false);
    for c in s.chars() {
        match c {
            _ if escaped => escaped = false,
            '\\' if quoted => escaped = true,
            '"' => quoted = !quoted,
            _ if quoted => {}
            _ => out.push(c),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::header::HeaderValue;

    fn asked(challenges: &[&'static str]) -> bool {
        let mut h = HeaderMap::new();
        for &c in challenges {
            h.append(WWW_AUTHENTICATE, HeaderValue::from_static(c));
        }
        asks_password(&h)
    }

    #[test]
    fn basic_and_digest_ask_for_a_password() {
        for one in ["Basic", "basic realm=\"Library\"", "Digest realm=\"a, b\", nonce=\"x\", qop=\"auth\"", "Bearer realm=\"x\", Basic realm=\"y\""] {
            assert!(asked(&[one]), "{one}");
        }
        assert!(asked(&["Negotiate", "Basic realm=\"y\""]), "one of several headers");
    }

    #[test]
    fn a_sign_in_on_a_page_does_not() {
        assert!(!asked(&[]));
        for one in ["", "Bearer realm=\"x\"", "Negotiate", "Bearer realm=\"say \\\", Basic \", scope=\"a\"", "Bearer digest=\"1\"", "BasicPlus realm=\"x\""] {
            assert!(!asked(&[one]), "{one}");
        }
    }

    #[test]
    fn only_a_401_changes_what_was_asked_and_clones_share_it() {
        let mut basic = HeaderMap::new();
        basic.insert(WWW_AUTHENTICATE, HeaderValue::from_static("Basic"));
        let a = AskedPassword::default();
        let b = a.clone();
        a.note(403, &basic);
        assert!(!b.get());
        a.note(401, &basic);
        assert!(b.get());
        a.note(200, &HeaderMap::new());
        assert!(b.get());
        a.note(401, &HeaderMap::new());
        assert!(!b.get());
    }
}
