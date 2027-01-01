//! A saved password for one download whose site asks for a name and password (HTTP 401, Basic).
//!
//! A request never carries it by itself. `redirect::follow` sends every request without it, and only when the server at
//! the address the password is saved for answers 401 and names the same area does `answer` send that one request again
//! with it. So a redirect to another host, port or scheme, or to another area of the same server, gets nothing, and
//! neither does a check that a person is there, which can name the area too. One answer is on its way at a time, whatever
//! the number of connections, and the first refusal ends the password: a wrong one reaches the site once for each tap and
//! never by itself, so nothing here locks an account. States: `specs/link-downloads/SignIn.tla`.
//!
//! It lives in memory only (`Live::sign_in`), and its text form says nothing.
//!
//! API checked against reqwest 0.13 (docs.rs/reqwest/0.13): `RequestBuilder::{basic_auth, build}` (which marks the header
//! sensitive), `Request::{headers, headers_mut, url}`, `Response::{status, headers}`.

use std::fmt;
use std::sync::atomic::{AtomicBool, Ordering};

use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, WWW_AUTHENTICATE};
use reqwest::{Request, Response, Url};
use tokio::sync::Mutex;

use super::client::Client;
use super::driver::is_check;

/// What the site has said to this password.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Proof {
    Untried,
    Works,
    Refused,
}

/// Which server and area asked.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Asking {
    /// `https://host[:port]`.
    pub origin: String,
    pub realm: String,
}

pub struct SignIn {
    origin: String,
    realm: String,
    header: HeaderValue,
    turn: Mutex<Proof>,
    worked: AtomicBool,
}

impl fmt::Debug for SignIn {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SignIn")
    }
}

impl SignIn {
    /// `None` when `asking` is not an https address.
    pub fn new(client: &Client, asking: &Asking, username: &str, password: &str) -> Option<SignIn> {
        let url = Url::parse(&asking.origin).ok().filter(|u| u.scheme() == "https")?;
        SignIn::build(client, url, &asking.realm, username, password)
    }

    /// The same for a test server, which speaks plain http.
    #[cfg(test)]
    pub fn any_scheme(client: &Client, origin: &str, realm: &str, username: &str, password: &str) -> SignIn {
        SignIn::build(client, Url::parse(origin).unwrap(), realm, username, password).unwrap()
    }

    fn build(client: &Client, url: Url, realm: &str, username: &str, password: &str) -> Option<SignIn> {
        let origin = url.origin().ascii_serialization();
        let made = client.get(url).basic_auth(username, Some(password)).build().ok()?;
        let header = made.headers().get(AUTHORIZATION)?.clone();
        Some(SignIn { origin, realm: realm.to_string(), header, turn: Mutex::new(Proof::Untried), worked: AtomicBool::new(false) })
    }

    /// What the site has said so far. `Untried` also when it answered without asking for this password.
    pub async fn proof(&self) -> Proof {
        *self.turn.lock().await
    }

    /// Has the site taken it at least once? A 401 after that ends it (`answer`), but doesn't make it a wrong password: a link
    /// can be good for a few requests only, and a site can limit how often one signs in.
    pub fn has_worked(&self) -> bool {
        self.worked.load(Ordering::Relaxed)
    }

    /// Is this the server and the area the password is saved for?
    fn fits(&self, url: &Url, headers: &HeaderMap) -> bool {
        url.origin().ascii_serialization() == self.origin && basic_realms(headers).contains(&self.realm)
    }

    /// The answer to `resp`, when that is the 401 this password is for: `asked` once more, with it. `None` leaves the
    /// 401 as it is. The caller goes on from `asked`, which never held the password, so no later hop can carry it.
    pub(super) async fn answer(&self, client: &Client, asked: &Request, resp: &mut Response) -> Result<Option<Response>, super::redirect::SendError> {
        if resp.status().as_u16() != 401 || asked.headers().contains_key(AUTHORIZATION) || !self.fits(asked.url(), resp.headers()) {
            return Ok(None);
        }
        if is_check(resp).await {
            return Ok(None);
        }
        // Held until the site has answered, so the other connections wait and none sends a password that was just refused.
        let mut proof = self.turn.lock().await;
        if *proof == Proof::Refused {
            return Ok(None);
        }
        let mut signed = Request::new(asked.method().clone(), asked.url().clone());
        *signed.headers_mut() = asked.headers().clone();
        signed.headers_mut().insert(AUTHORIZATION, self.header.clone());
        // Never the other HTTP version after a refusal: that would send it twice.
        let answered = client.execute_with(signed, false).await?;
        *proof = match (answered.status().as_u16(), *proof) {
            (401, _) | (403, Proof::Untried) => Proof::Refused,
            (s, _) if s < 400 => Proof::Works,
            (_, before) => before,
        };
        if *proof == Proof::Works {
            self.worked.store(true, Ordering::Relaxed);
        }
        Ok(Some(answered))
    }
}

/// Who asks in a 401 that Maglev can answer: https and the Basic scheme. `None` for anything else.
pub fn asking(url: &Url, headers: &HeaderMap) -> Option<Asking> {
    if url.scheme() != "https" {
        return None;
    }
    let realm = basic_realms(headers).into_iter().next()?;
    Some(Asking { origin: url.origin().ascii_serialization(), realm })
}

/// The realms of the Basic challenges, in order; `""` for one without a realm. A header can hold several challenges, and
/// a comma inside quotes ends nothing. Bytes are read as Latin-1, as Android's WebView does, so an area saved in the
/// browser reads the same here.
fn basic_realms(headers: &HeaderMap) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for v in headers.get_all(WWW_AUTHENTICATE) {
        let text: String = v.as_bytes().iter().map(|b| *b as char).collect();
        let mut basic = false;
        for part in split_unquoted(&text) {
            let part = part.trim();
            let end = part.find([' ', '\t', '=']).unwrap_or(part.len());
            let (word, rest) = (&part[..end], part[end..].trim_start());
            if word.is_empty() {
                continue;
            }
            // `name=value` belongs to the challenge before it. Anything else starts a new one, maybe with a first value.
            let param = match rest.strip_prefix('=') {
                Some(value) => Some((word, value)),
                None => {
                    basic = word.eq_ignore_ascii_case("basic");
                    if basic {
                        out.push(String::new());
                    }
                    rest.split_once('=')
                }
            };
            if let (true, Some((name, value)), Some(last)) = (basic, param, out.last_mut()) {
                if name.trim().eq_ignore_ascii_case("realm") {
                    *last = unquoted(value.trim());
                }
            }
        }
    }
    out
}

fn split_unquoted(s: &str) -> Vec<&str> {
    let (mut out, mut from, mut quoted, mut escaped) = (Vec::new(), 0, false, false);
    for (i, c) in s.char_indices() {
        match c {
            _ if escaped => escaped = false,
            '\\' if quoted => escaped = true,
            '"' => quoted = !quoted,
            ',' if !quoted => {
                out.push(&s[from..i]);
                from = i + 1;
            }
            _ => {}
        }
    }
    out.push(&s[from..]);
    out
}

fn unquoted(v: &str) -> String {
    let Some(inner) = v.strip_prefix('"') else { return v.to_string() };
    let (mut out, mut escaped) = (String::new(), false);
    for c in inner.chars() {
        match c {
            _ if escaped => {
                out.push(c);
                escaped = false;
            }
            '\\' => escaped = true,
            '"' => break,
            _ => out.push(c),
        }
    }
    out
}

#[cfg(test)]
#[path = "sign_in_tests.rs"]
mod tests;
