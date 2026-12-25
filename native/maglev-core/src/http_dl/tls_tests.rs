//! Which library does TLS (`librqbit::maglev_tls`): ring where the kernel has no getrandom, reqwest's aws-lc elsewhere.

use std::io::Error;

use librqbit::maglev_tls::{chacha_first, client_builder, provider_for};
use tokio::io::AsyncReadExt;
use tokio::net::TcpListener;

#[test]
fn only_a_kernel_without_getrandom_gets_ring() {
    let ring = provider_for(Err(Error::from_raw_os_error(libc::ENOSYS))).unwrap();
    assert_eq!(format!("{:?}", ring.secure_random), "Ring");

    assert!(provider_for(Ok(())).is_none());
    // EAGAIN: the call is there and its pool is still filling, a moment after a boot.
    for errno in [libc::EAGAIN, libc::EINTR, libc::EPERM] {
        assert!(provider_for(Err(Error::from_raw_os_error(errno))).is_none(), "errno {errno}");
    }
}

#[test]
fn chacha_leads_each_tls_version_and_no_suite_is_lost() {
    let mut suites = provider_for(Err(Error::from_raw_os_error(libc::ENOSYS))).unwrap().cipher_suites;
    chacha_first(&mut suites);
    let ids: Vec<u16> = suites.iter().map(|s| s.suite().into()).collect();
    assert_eq!(ids, [0x1303, 0x1302, 0x1301, 0xcca9, 0xcca8, 0xc02c, 0xc02b, 0xc030, 0xc02f]);
}

/// The machine that runs this has getrandom, like nearly every phone. Its first message to a server must stay the one
/// aws-lc sends: a site can tell clients apart by it, and ring has no X25519MLKEM768.
#[tokio::test]
async fn with_getrandom_the_client_hello_stays_the_one_of_aws_lc() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let url = format!("https://{}/", listener.local_addr().unwrap());
    let client = client_builder().no_proxy().build().unwrap();
    let request = tokio::spawn(async move { client.get(url).send().await });
    let (mut sock, _) = listener.accept().await.unwrap();
    let mut head = [0u8; 5];
    sock.read_exact(&mut head).await.unwrap();
    let mut hello = vec![0u8; usize::from(u16::from_be_bytes([head[3], head[4]]))];
    sock.read_exact(&mut hello).await.unwrap();
    request.abort();

    let sent = |ids: &[u16]| {
        let bytes: Vec<u8> = ids.iter().flat_map(|id| id.to_be_bytes()).collect();
        hello.windows(bytes.len()).any(|w| w == bytes)
    };
    // The length in bytes, then AES-256, AES-128 and ChaCha20 for TLS 1.3, ECDSA and RSA, and the renegotiation mark.
    let suites = [20, 0x1302, 0x1301, 0x1303, 0xc02c, 0xc02b, 0xcca9, 0xc030, 0xc02f, 0xcca8, 0x00ff];
    assert!(sent(&suites), "cipher suites or their order changed");
    // supported_groups, its two lengths, then X25519, P-256, P-384 and X25519MLKEM768.
    assert!(sent(&[0x000a, 10, 8, 0x001d, 0x0017, 0x0018, 0x11ec]), "key exchange groups or their order changed");
}
