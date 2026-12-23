//! The tokens Kotlin hands to Rust, kept in memory only.
//!
//! Kotlin owns the stored key (Android Keystore). At every engine start it hands each saved key here through
//! `nativeRestoreDebridAccount`. Rust never writes one to disk, to a snapshot or to a log. `Token` has no `Debug` text of its
//! own beyond a placeholder, so a stray `{:?}` cannot leak it.

use std::collections::HashMap;
use std::fmt;
use std::sync::{Arc, LazyLock};

use parking_lot::Mutex;

use super::Service;

/// An API key. Opaque; read it only with [`Token::expose`] at the point of building a request.
#[derive(Clone, PartialEq, Eq)]
pub struct Token(Arc<String>);

impl Token {
    pub fn new(s: impl Into<String>) -> Token {
        Token(Arc::new(s.into()))
    }

    /// The key text. Call only when putting it into a request.
    pub fn expose(&self) -> &str {
        &self.0
    }

    pub(super) fn same_session(&self, other: &Token) -> bool {
        Arc::ptr_eq(&self.0, &other.0)
    }
}

impl fmt::Debug for Token {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Token([key])")
    }
}

#[derive(Default)]
pub struct Tokens {
    state: Mutex<TokenState>,
}

#[derive(Default)]
struct TokenState {
    active: HashMap<Service, Token>,
    refused: HashMap<Service, Token>,
}

impl Tokens {
    /// An engine opens its job store before Kotlin hands over the current credentials.
    pub(super) fn begin_engine(&self) {
        self.suspend_all();
    }

    /// A reset invalidates every live credential without disconnecting jobs or clearing refusals.
    pub(crate) fn suspend_all(&self) {
        self.state.lock().active.clear();
    }

    /// Set a service's key. An empty or blank key forgets it. Returns true when a key was forgotten or replaced
    /// by nothing, so the caller can cancel that service's jobs in the same step (a later part does).
    pub fn set(&self, service: Service, key: &str) -> bool {
        let key = key.trim();
        if key.is_empty() {
            let mut state = self.state.lock();
            state.refused.remove(&service);
            state.active.remove(&service).is_some()
        } else {
            self.activate(service, key);
            false
        }
    }

    pub(super) fn activate(&self, service: Service, key: &str) -> Token {
        let token = Token::new(key);
        let mut state = self.state.lock();
        state.refused.remove(&service);
        state.active.insert(service, token.clone());
        token
    }

    pub fn get(&self, service: Service) -> Option<Token> {
        self.state.lock().active.get(&service).cloned()
    }

    /// Clones share one sign-in. Saving even the same key creates a fresh instance.
    /// Candidate validation publishes nothing. Plan lookup compares key text so a
    /// token-only handover can retain the installed plan for the same key.
    pub fn is_current(&self, service: Service, captured: &Token) -> bool {
        self.state.lock().active.get(&service).is_some_and(|live| live.same_session(captured))
    }

    pub fn has(&self, service: Service) -> bool {
        self.state.lock().active.contains_key(&service)
    }

    pub(super) fn was_refused(&self, service: Service, key: &str) -> bool {
        self.state.lock().refused.get(&service).is_some_and(|tok| tok.expose() == key)
    }

    pub(super) fn refused_services(&self) -> Vec<Service> {
        self.state.lock().refused.keys().copied().collect()
    }

    pub(super) fn refuse(&self, service: Service, captured: Option<&Token>) -> bool {
        let mut state = self.state.lock();
        if captured.is_some_and(|used| !state.active.get(&service).is_some_and(|live| live.same_session(used))) {
            return false;
        }
        if let Some(tok) = state.active.remove(&service) {
            state.refused.insert(service, tok);
        }
        true
    }
}

/// The process-wide registry. Each engine starts with an empty active set, and a warm restart preserves refusals.
pub static TOKENS: LazyLock<Tokens> = LazyLock::new(Tokens::default);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn set_get_forget() {
        let t = Tokens::default();
        assert!(t.get(Service::TorBox).is_none());
        assert!(!t.set(Service::TorBox, "  abc  "));
        assert_eq!(t.get(Service::TorBox).unwrap().expose(), "abc");
        assert!(!t.has(Service::AllDebrid));
        assert!(t.set(Service::TorBox, ""));
        assert!(!t.has(Service::TorBox));
        assert!(!t.set(Service::TorBox, "   "));
    }

    #[test]
    fn reset_suspends_every_session_and_keeps_refusals() {
        let tokens = Tokens::default();
        let target = tokens.activate(Service::TorBox, "first");
        let other = tokens.activate(Service::Offcloud, "second");
        let refused = tokens.activate(Service::Premiumize, "third");
        assert!(tokens.refuse(Service::Premiumize, Some(&refused)));
        tokens.suspend_all();
        assert!(!tokens.is_current(Service::TorBox, &target));
        assert!(!tokens.is_current(Service::Offcloud, &other));
        assert!(tokens.was_refused(Service::Premiumize, "third"));
        let replacement = tokens.activate(Service::TorBox, "first");
        assert!(tokens.is_current(Service::TorBox, &replacement));
        assert!(!tokens.is_current(Service::TorBox, &target));
        assert!(!tokens.has(Service::Offcloud));
    }

    #[test]
    fn debug_never_shows_the_key() {
        let s = format!("{:?}", Token::new("super-secret"));
        assert!(!s.contains("super-secret"));
    }
}
