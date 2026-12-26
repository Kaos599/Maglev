//! MAGLEV PATCH: which library does the cryptography of TLS. aws-lc, reqwest's own choice, except on a kernel without
//! getrandom(2), where *ring* does it.
//!
//! Linux before 3.17 has no getrandom, and phones on Android 7 can run such a kernel. aws-lc's random source then
//! sleeps until the kernel reports 256 bits of entropy (`ensure_dev_urandom_is_initialized` in its
//! `crypto/rand_extra/urandom.c`). On these kernels a read of /dev/urandom takes the pool down again from 192 bits, so
//! it may never get there: the first https request hung before it sent a byte. ring waits too, but only until
//! /dev/random is readable, which takes 64 bits, and /dev/urandom always leaves 128.
//!
//! reqwest asks rustls for the process's provider each time it builds a client and takes aws-lc when there is none. So
//! ring is installed as that provider where it is needed, and nothing is installed anywhere else. Every client, here
//! and in the app, starts from [`client_builder`], so the choice is made before the first one. Only librqbit-upnp makes
//! a client without it, and the session makes its own client first.

/// `reqwest::Client::builder()`, once the TLS provider of this process is chosen.
pub fn client_builder() -> reqwest::ClientBuilder {
    #[cfg(feature = "rust-tls")]
    {
        static CHOICE: std::sync::Once = std::sync::Once::new();
        CHOICE.call_once(|| {
            if let Some(provider) = provider_for(ask_getrandom()) {
                // An error means a provider is installed already, and nothing else in the app installs one.
                let _ = provider.install_default();
            }
        });
    }
    reqwest::Client::builder()
}

/// Asks the kernel for one random byte without waiting, as aws-lc does to pick its random source. The system call
/// itself, because the C library of Android 7 has no function for it.
#[cfg(feature = "rust-tls")]
fn ask_getrandom() -> std::io::Result<()> {
    #[cfg(any(target_os = "android", target_os = "linux"))]
    {
        use nix::libc;
        let mut byte = 0u8;
        // SAFETY: the kernel writes at most one byte, to a byte that outlives the call.
        let got = unsafe { libc::syscall(libc::SYS_getrandom, &raw mut byte, 1usize, libc::GRND_NONBLOCK) };
        if got < 0 {
            return Err(std::io::Error::last_os_error());
        }
    }
    Ok(())
}

/// The provider to install for the kernel's answer to getrandom, or `None` to leave reqwest its own. Only ENOSYS means
/// that the call is missing. Any other error comes from a kernel that has it, for example EAGAIN soon after a boot.
#[cfg(feature = "rust-tls")]
pub fn provider_for(getrandom: std::io::Result<()>) -> Option<rustls::crypto::CryptoProvider> {
    if getrandom.err()?.raw_os_error() != Some(nix::libc::ENOSYS) {
        return None;
    }
    let mut provider = rustls::crypto::ring::default_provider();
    // ring has no AES instructions on 32-bit ARM, so AES-GCM is much slower than ChaCha20 there.
    if cfg!(target_arch = "arm") {
        chacha_first(&mut provider.cipher_suites);
    }
    Some(provider)
}

/// ChaCha20-Poly1305 before AES-GCM, TLS 1.3 still before 1.2. Servers that let the client choose then pick ChaCha20.
#[cfg(feature = "rust-tls")]
pub fn chacha_first(suites: &mut [rustls::SupportedCipherSuite]) {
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
