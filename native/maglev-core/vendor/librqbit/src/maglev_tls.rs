//! MAGLEV PATCH: *ring* does the cryptography of every TLS connection, not aws-lc (reqwest's `rustls` feature).
//!
//! Linux before 3.17 has no getrandom(2), and phones on Android 7 can run such a kernel. aws-lc's random source then
//! sleeps until the kernel reports 256 bits of entropy (`ensure_dev_urandom_is_initialized` in its
//! `crypto/rand_extra/urandom.c`). On these kernels a read of /dev/urandom takes the pool down again from 192 bits, so
//! it may never get there: the first https request hung before it sent a byte. ring waits too, but only until
//! /dev/random is readable, which takes 64 bits, and /dev/urandom always leaves 128.
//!
//! reqwest's `rustls-no-provider` panics in `build()` when no provider is installed, so every client, here and in the
//! app, starts from [`client_builder`].

/// `reqwest::Client::builder()`, with the TLS provider installed first.
pub fn client_builder() -> reqwest::ClientBuilder {
    #[cfg(feature = "rust-tls")]
    install();
    reqwest::Client::builder()
}

#[cfg(feature = "rust-tls")]
fn install() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let mut provider = rustls::crypto::ring::default_provider();
        // ring uses no AES instructions on 32-bit ARM, so AES-GCM costs about three times what ChaCha20 does there.
        if cfg!(target_arch = "arm") {
            chacha_first(&mut provider.cipher_suites);
        }
        // An error means a provider is installed already, and nothing else in the app installs one.
        let _ = provider.install_default();
    });
}

/// ChaCha20-Poly1305 before AES-GCM, TLS 1.3 still before 1.2. Servers that let the client choose then pick ChaCha20.
#[cfg(feature = "rust-tls")]
fn chacha_first(suites: &mut [rustls::SupportedCipherSuite]) {
    use rustls::CipherSuite;
    suites.sort_by_key(|s| {
        let chacha = matches!(
            s.suite(),
            CipherSuite::TLS13_CHACHA20_POLY1305_SHA256
                | CipherSuite::TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256
                | CipherSuite::TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256
        );
        (s.tls13().is_none(), !chacha)
    });
}

#[cfg(all(test, feature = "rust-tls"))]
mod tests {
    use super::*;
    use rustls::CipherSuite::*;

    #[test]
    fn chacha_leads_each_tls_version_and_no_suite_is_lost() {
        let mut suites = rustls::crypto::ring::default_provider().cipher_suites;
        chacha_first(&mut suites);
        assert_eq!(
            suites.iter().map(|s| s.suite()).collect::<Vec<_>>(),
            [
                TLS13_CHACHA20_POLY1305_SHA256,
                TLS13_AES_256_GCM_SHA384,
                TLS13_AES_128_GCM_SHA256,
                TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256,
                TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256,
                TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384,
                TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256,
                TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384,
                TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256,
            ]
        );
    }

    #[test]
    fn a_client_builds_without_any_other_setup() {
        client_builder().build().unwrap();
    }
}
