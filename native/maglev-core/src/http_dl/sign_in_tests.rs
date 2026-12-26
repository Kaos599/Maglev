use std::sync::Arc;

use super::*;
use crate::http_dl::driver::build_client;
use crate::http_dl::redirect::{send_following, CookiePicker};
use crate::http_dl::rules::LanScope;
use reqwest::header::ORIGIN;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

/// "ann:secret".
const GOOD: &str = "Basic YW5uOnNlY3JldA==";

fn asks(values: &[&str]) -> HeaderMap {
    let mut h = HeaderMap::new();
    for v in values {
        h.append(WWW_AUTHENTICATE, HeaderValue::from_str(v).unwrap());
    }
    h
}

/// A server that logs each request's path and `Authorization` and answers with `handler(path, authorization)`.
type Seen = Arc<parking_lot::Mutex<Vec<(String, Option<String>)>>>;
async fn serve(handler: impl Fn(&str, Option<&str>) -> String + Send + Sync + 'static) -> (u16, Seen) {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = l.local_addr().unwrap().port();
    let (log, handler) = (Seen::default(), Arc::new(handler));
    let seen = log.clone();
    tokio::spawn(async move {
        while let Ok((mut sock, _)) = l.accept().await {
            let (seen, handler) = (seen.clone(), handler.clone());
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut chunk = [0u8; 2048];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match sock.read(&mut chunk).await {
                        Ok(n) if n > 0 => buf.extend_from_slice(&chunk[..n]),
                        _ => return,
                    }
                }
                let head = String::from_utf8_lossy(&buf).into_owned();
                let path = head.split(' ').nth(1).unwrap_or("").to_string();
                let auth = head.lines().find_map(|l| {
                    let (k, v) = l.split_once(':')?;
                    k.eq_ignore_ascii_case("authorization").then(|| v.trim().to_string())
                });
                seen.lock().push((path.clone(), auth.clone()));
                let _ = sock.write_all(handler(&path, auth.as_deref()).as_bytes()).await;
                let _ = sock.shutdown().await;
            });
        }
    });
    (port, log)
}

fn ask(realm: &str) -> String {
    format!("HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"{realm}\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
}
fn ok() -> String {
    "HTTP/1.1 200 OK\r\nContent-Length: 4\r\nConnection: close\r\n\r\nfile".to_string()
}
fn moved(to: &str) -> String {
    format!("HTTP/1.1 302 Found\r\nLocation: {to}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
}

fn client() -> Client {
    build_client(None, LanScope::LanOrigin).unwrap()
}
fn picker(port: u16, password: &str) -> CookiePicker {
    CookiePicker {
        sign_in: Some(Arc::new(SignIn::any_scheme(&client(), &format!("http://127.0.0.1:{port}"), "Media", "ann", password))),
        ..CookiePicker::default()
    }
}
async fn get(port: u16, path: &str, p: &CookiePicker) -> u16 {
    let c = client();
    send_following(&c, c.get(format!("http://127.0.0.1:{port}{path}")), p).await.unwrap().status().as_u16()
}
fn auths(log: &Seen) -> Vec<Option<String>> {
    log.lock().iter().map(|(_, a)| a.clone()).collect()
}

#[test]
fn the_area_is_read_out_of_any_challenge() {
    let read = |v: &[&str]| basic_realms(&asks(v));
    assert_eq!(read(&["Basic realm=\"Media\""]), ["Media"]);
    assert_eq!(read(&["basic Realm=Media, charset=\"UTF-8\""]), ["Media"]);
    assert_eq!(read(&["Basic charset=\"UTF-8\", realm = \"a, b \\\"c\\\"\""]), ["a, b \"c\""]);
    assert_eq!(read(&["Digest realm=\"D\", nonce=\"x\", Basic realm=\"B\""]), ["B"]);
    assert_eq!(read(&["Digest realm=\"D\"", "Basic realm=\"B\""]), ["B"]);
    assert_eq!(read(&["Basic"]), [""]);
    assert!(read(&["Digest realm=\"D\", nonce=\"x\""]).is_empty());
    assert!(read(&["Negotiate abc=="]).is_empty());
    assert!(read(&[]).is_empty());
}

#[test]
fn only_a_secure_address_can_ask() {
    let url = |u: &str| Url::parse(u).unwrap();
    let h = asks(&["Basic realm=\"Media\""]);
    let found = asking(&url("https://nas.example.com:8443/f/a.bin?x=1"), &h).unwrap();
    assert_eq!(found, Asking { origin: "https://nas.example.com:8443".into(), realm: "Media".into() });
    assert_eq!(asking(&url("http://nas.example.com/f"), &h), None);
    let plain = Asking { origin: "http://nas.example.com".into(), realm: "Media".into() };
    assert!(SignIn::new(&client(), &plain, "ann", "secret").is_none());
}

#[test]
fn it_fits_only_its_own_scheme_host_port_and_area() {
    let at = Asking { origin: "https://nas.example.com:8443".into(), realm: "Media".into() };
    let s = SignIn::new(&client(), &at, "ann", "secret").unwrap();
    let fits = |u: &str, realm: &str| s.fits(&Url::parse(u).unwrap(), &asks(&[&format!("Basic realm=\"{realm}\"")]));
    assert!(fits("https://nas.example.com:8443/other/b.bin", "Media"));
    assert!(!fits("http://nas.example.com:8443/a", "Media"), "the same host and port without encryption");
    assert!(!fits("https://nas.example.com/a", "Media"));
    assert!(!fits("https://www.nas.example.com:8443/a", "Media"));
    assert!(!fits("https://nas.example.com:8443/a", "Admin"));
}

#[test]
fn its_text_form_says_nothing() {
    let at = Asking { origin: "https://nas.example.com".into(), realm: "Media".into() };
    let p = CookiePicker { sign_in: SignIn::new(&client(), &at, "ann", "secret").map(Arc::new), ..CookiePicker::default() };
    let text = format!("{p:?}");
    assert!(!text.contains("ann") && !text.contains("secret") && !text.contains("YW5u"), "{text}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn it_answers_the_site_that_asks_and_goes_nowhere_unasked() {
    let (port, log) = serve(|path, a| if path == "/open" || a == Some(GOOD) { ok() } else { ask("Media") }).await;
    let p = picker(port, "secret");
    assert_eq!(get(port, "/open", &p).await, 200);
    assert_eq!(get(port, "/f", &p).await, 200);
    assert_eq!(auths(&log), [None, None, Some(GOOD.to_string())]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_wrong_password_reaches_the_site_once_however_many_connections_ask() {
    let (port, log) = serve(|_, _| ask("Media")).await;
    let mut p = picker(port, "wrong");
    // The retry with `Origin` that a 401 gets must not send it again either.
    p.origin = Some(HeaderValue::from_static("https://page.test"));
    let all = (0..6).map(|_| {
        let p = p.clone();
        tokio::spawn(async move { get(port, "/f", &p).await })
    });
    for t in all.collect::<Vec<_>>() {
        assert_eq!(t.await.unwrap(), 401);
    }
    assert_eq!(auths(&log).iter().flatten().count(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn another_area_of_the_same_server_gets_nothing() {
    let (port, log) = serve(|_, a| if a.is_some() { ok() } else { ask("Admin") }).await;
    assert_eq!(get(port, "/admin", &picker(port, "secret")).await, 401);
    assert_eq!(auths(&log), [None]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_redirect_after_the_sign_in_carries_nothing() {
    // The other server is another port, and asks for the very same area.
    let (other, other_log) = serve(|_, _| ask("Media")).await;
    let (port, log) = serve(move |path, a| match (path, a) {
        ("/open", _) => ok(),
        (_, None) => ask("Media"),
        ("/away", _) => moved(&format!("http://127.0.0.1:{other}/f")),
        _ => moved("/open"),
    })
    .await;
    let p = picker(port, "secret");
    assert_eq!(get(port, "/away", &p).await, 401);
    assert_eq!(auths(&other_log), [None]);
    // A move on the same server goes out without it as well, and gets it only when asked again.
    assert_eq!(get(port, "/here", &p).await, 200);
    assert_eq!(log.lock().last().unwrap(), &("/open".to_string(), None));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_link_with_its_own_user_name_is_not_answered_a_second_time() {
    let (port, log) = serve(|_, _| ask("Media")).await;
    let c = client();
    let first = c.get(format!("http://127.0.0.1:{port}/f")).basic_auth("bob", Some("x")).header(ORIGIN, "http://a.test");
    let resp = send_following(&c, first, &picker(port, "secret")).await.unwrap();
    assert_eq!(resp.status().as_u16(), 401);
    assert_eq!(log.lock().len(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_check_for_a_person_that_names_the_area_gets_nothing() {
    // By its header, and by its page alone.
    for (more, body) in [("cf-mitigated: challenge\r\n", ""), ("Content-Type: text/html\r\n", "<script>window._cf_chl_opt={}</script>")] {
        let answer = format!(
            "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"Media\"\r\n{more}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let (port, log) = serve(move |_, a| if a.is_some() { ok() } else { answer.clone() }).await;
        assert_eq!(get(port, "/f", &picker(port, "secret")).await, 401);
        assert_eq!(auths(&log), [None], "{more}");
    }
    // An ordinary page with the 401 is no check.
    let plain = "HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"Media\"\r\nContent-Type: text/html\r\nContent-Length: 16\r\nConnection: close\r\n\r\n<h1>Sign in</h1>".to_string();
    let (port, log) = serve(move |_, a| if a.is_some() { ok() } else { plain.clone() }).await;
    assert_eq!(get(port, "/f", &picker(port, "secret")).await, 200);
    assert_eq!(auths(&log), [None, Some(GOOD.into())]);
}
