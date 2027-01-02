//! Debrid-Link API v2. The endpoint and error schemas are published at
//! https://debrid-link.com/api/v2/api_doc/infos and https://debrid-link.com/api/v2/api_doc/errors.
//! As in PR #1270, the seedbox supplies files directly. Signed links stay in memory and seedbox copies are retained.

use std::time::Duration;

use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::Value;

use super::errors::{code_from_status, DebridCode, DebridError};
use super::http::{Body, HttpReply, Method, MultipartBuilder, RequestSpec, UPLOAD_TIMEOUT};
use super::{AccountInfo, Plan, Service, ServiceFile};

const BASE: &str = "https://debrid-link.com/api/v2";
const S: Service = Service::DebridLink;
const BOUNDARY: &str = "----MaglevDebridLinkBoundary5aaef6b18a70";

fn request(endpoint: &'static str, method: Method, path: &str, key: &str) -> RequestSpec {
    RequestSpec::new(S, endpoint, method, format!("{BASE}{path}")).bearer(key)
}

pub fn account(key: &str) -> RequestSpec {
    request("debridlink.account", Method::Get, "/account/infos", key)
}

pub fn add_magnet(key: &str, source: &str) -> RequestSpec {
    request("debridlink.add", Method::Post, "/seedbox/add", key)
        .body(Body::Json(serde_json::json!({ "url": source }).to_string()))
}

pub fn add_torrent(key: &str, bytes: &[u8]) -> RequestSpec {
    // The uploaded bytes can contain any string, including our initial boundary.
    let mut boundary = BOUNDARY.to_string();
    while bytes
        .windows(boundary.len())
        .any(|part| part == boundary.as_bytes())
    {
        boundary.push('0');
    }
    let body = MultipartBuilder::new(&boundary)
        .file("file", "source.torrent", "application/x-bittorrent", bytes)
        .finish();
    request("debridlink.add", Method::Post, "/seedbox/add", key)
        .body(body)
        .timeout(UPLOAD_TIMEOUT)
}

pub fn list_page(key: &str, page: u32) -> RequestSpec {
    request("debridlink.list", Method::Get, "/seedbox/list", key)
        .query("page", page.to_string())
        .query("perPage", "100")
}

pub fn list_one(key: &str, id: &str) -> RequestSpec {
    // The full account listing can replace a large torrent's files with a ZIP entry.
    request("debridlink.list_one", Method::Get, "/seedbox/list", key)
        .query("ids", id)
        .query("structureType", "tree")
}

#[derive(Deserialize)]
struct Envelope {
    success: bool,
    value: Option<Value>,
    error: Option<String>,
    pagination: Option<Pagination>,
}

fn parse(reply: &HttpReply) -> Result<Envelope, DebridError> {
    let body: Envelope = serde_json::from_str(&reply.body).map_err(|_| {
        if serde_json::from_str::<serde_json::Value>(&reply.body).is_ok()
            && (200..300).contains(&reply.status)
        {
            DebridError::unreadable(S, Some(reply.status))
        } else {
            reply.not_json(S)
        }
    })?;
    if body.success && (200..300).contains(&reply.status) {
        return Ok(body);
    }
    let word = body.error.as_deref();
    let mapped = match word {
        Some("badToken") => Some(DebridCode::SignIn),
        Some("torrentTooBig") => Some(DebridCode::TooLarge),
        Some("maxTorrent" | "maxTransfer") => Some(DebridCode::Limit),
        Some("badTorrentFile" | "badArguments") => Some(DebridCode::InvalidSource),
        Some("badId") => Some(DebridCode::Gone),
        Some("notAddTorrent") => Some(DebridCode::Failed),
        Some("infringingFile") => Some(DebridCode::Refused),
        Some("unverifiedEmail") => Some(DebridCode::Plan),
        Some("floodDetected" | "freeServerOverload" | "internalError") => {
            Some(DebridCode::Unavailable)
        }
        _ => None,
    };
    let wait = if word == Some("floodDetected") {
        reply.retry_after.or(Some(Duration::from_secs(3600)))
    } else {
        reply.retry_after
    };
    // Only catalogued codes can be copied to diagnostics. Never include arbitrary server text.
    let detail = mapped.and(word).map(str::to_owned);
    let mut error = DebridError::new(
        S,
        mapped.unwrap_or_else(|| code_from_status(reply.status)),
        Some(reply.status),
        detail,
    )
    .with_retry_after(wait);
    if word == Some("unverifiedEmail") {
        error.message = "Verify your email on Debrid-Link or upgrade your account.".into();
    }
    Err(error)
}

fn value<T: DeserializeOwned>(body: Envelope, reply: &HttpReply) -> Result<T, DebridError> {
    body.value
        .and_then(|value| serde_json::from_value(value).ok())
        .ok_or_else(|| DebridError::unreadable(S, Some(reply.status)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Account {
    username: String,
    account_type: Option<u32>,
    premium_left: Option<i64>,
}

pub fn parse_account(reply: &HttpReply, now_sec: i64) -> Result<AccountInfo, DebridError> {
    let a: Account = value(parse(reply)?, reply)?;
    if a.username.trim().is_empty() {
        return Err(DebridError::unreadable(S, Some(reply.status)));
    }
    Ok(AccountInfo {
        account_id: a.username.clone(),
        name: a.username,
        plan: match a.account_type {
            Some(0) => Plan::Free,
            Some(1 | 2) => Plan::Paid,
            _ => Plan::Unknown,
        },
        premium_until: a
            .premium_left
            .filter(|left| a.account_type == Some(1) && *left > 0)
            .and_then(|left| now_sec.checked_add(left)),
        is_trial: false,
    })
}

#[derive(Deserialize)]
struct Added {
    id: String,
}

pub fn parse_added(reply: &HttpReply) -> Result<String, DebridError> {
    let added: Added = value(parse(reply)?, reply)?;
    if added.id.is_empty() {
        return Err(DebridError::unreadable(S, Some(reply.status)));
    }
    Ok(added.id)
}

// These API objects may contain signed URLs. Deliberately omit Debug.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Torrent {
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub hash_string: Option<String>,
    pub download_percent: Option<f64>,
    #[serde(default)]
    pub total_size: u64,
    pub status: Option<u8>,
    pub peers_connected: Option<u32>,
    #[serde(default)]
    pub is_zip: bool,
    #[serde(default)]
    pub wait: bool,
    #[serde(default)]
    files: Vec<File>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct File {
    #[serde(rename = "type")]
    kind: Option<String>,
    id: Option<String>,
    i: Option<u32>,
    name: String,
    size: Option<u64>,
    download_percent: Option<f64>,
    download_url: Option<String>,
    #[serde(default)]
    files: Vec<File>,
}

impl File {
    fn visit<'a>(&'a self, parent: &str, out: &mut Vec<(String, &'a File)>) {
        let path = if parent.is_empty() {
            self.name.clone()
        } else {
            format!("{parent}/{}", self.name)
        };
        if self.kind.as_deref() == Some("folder") {
            for child in &self.files {
                child.visit(&path, out);
            }
        } else {
            out.push((path, self));
        }
    }

    fn id(&self) -> Option<String> {
        self.id
            .as_ref()
            .filter(|id| !id.is_empty())
            .cloned()
            .or_else(|| self.i.map(|i| format!("index:{i}")))
    }

    fn url(&self) -> Option<&str> {
        let raw = self.download_url.as_deref()?;
        let url = reqwest::Url::parse(raw).ok()?;
        (self.download_percent == Some(100.0)
            && url.scheme() == "https"
            && url.host().is_some()
            && url.username().is_empty()
            && url.password().is_none())
        .then_some(raw)
    }
}

impl Torrent {
    fn flat_files(&self) -> Vec<(String, &File)> {
        let mut files = Vec::new();
        for file in &self.files {
            file.visit("", &mut files);
        }
        files
    }

    /// A working torrent can expose individually ready files. Hand over the full list together so the picker
    /// never presents a partial torrent as complete.
    pub fn ready_files(&self) -> Option<Vec<ServiceFile>> {
        if !self.complete() || self.is_zip {
            return None;
        }
        let files = self.flat_files();
        if files.is_empty() {
            return None;
        }
        files
            .into_iter()
            .map(|(path, file)| {
                file.url()?;
                Some(ServiceFile {
                    id: file.id()?,
                    path,
                    size: file.size?,
                })
            })
            .collect()
    }

    pub fn complete(&self) -> bool {
        self.download_percent == Some(100.0)
    }

    /// A file link is renewed against the exact remote ID and stable file identity, not a displayed basename.
    pub fn link(&self, selected: &ServiceFile) -> Option<String> {
        if self.is_zip {
            return None;
        }
        let files = self.flat_files();
        let mut matches = files.into_iter().filter(|(path, f)| {
            path == &selected.path
                && f.id().as_deref() == Some(selected.id.as_str())
                && f.size == Some(selected.size)
        });
        let (_, file) = matches.next()?;
        if matches.next().is_some() {
            return None;
        }
        file.url().map(str::to_owned)
    }
}

#[derive(Deserialize)]
struct Pagination {
    page: u32,
    pages: u32,
    next: i64,
}

pub fn page(reply: &HttpReply, requested: u32) -> Result<(Vec<Torrent>, Option<u32>), DebridError> {
    let body = parse(reply)?;
    let bad = || DebridError::unreadable(S, Some(reply.status));
    let pagination = body.pagination.as_ref().ok_or_else(bad)?;
    let following = requested.checked_add(1).ok_or_else(bad)?;
    if pagination.page != requested || (pagination.pages > 0 && following > pagination.pages) {
        return Err(bad());
    }
    let empty = pagination.pages == 0;
    let next = (following < pagination.pages).then_some(following);
    if pagination.next != next.map_or(-1, i64::from) {
        return Err(bad());
    }
    let rows: Vec<Torrent> = value(body, reply)?;
    if (empty && (requested != 0 || !rows.is_empty())) || rows.iter().any(|row| row.id.is_empty()) {
        return Err(bad());
    }
    Ok((rows, next))
}

pub fn one(reply: &HttpReply, id: &str) -> Result<Option<Torrent>, DebridError> {
    let mut rows: Vec<Torrent> = value(parse(reply)?, reply)?;
    if rows.len() > 1 || rows.first().is_some_and(|row| row.id != id) {
        return Err(DebridError::unreadable(S, Some(reply.status)));
    }
    Ok(rows.pop())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(body: &str) -> HttpReply {
        HttpReply {
            status: 200,
            retry_after: None,
            body: body.into(),
        }
    }

    // The published account/infos example, reduced to the fields Maglev reads.
    #[test]
    fn account_uses_username_and_distinguishes_lifetime_from_expiring_premium() {
        let on = |body| parse_account(&reply(body), 1_000).unwrap();
        let premium =
            on(r#"{"success":true,"value":{"username":"Amy","accountType":1,"premiumLeft":3600}}"#);
        assert_eq!(premium.account_id, "Amy");
        assert_eq!(
            (premium.plan, premium.premium_until),
            (Plan::Paid, Some(4_600))
        );
        let lifetime =
            on(r#"{"success":true,"value":{"username":"Amy","accountType":2,"premiumLeft":3600}}"#);
        assert_eq!((lifetime.plan, lifetime.premium_until), (Plan::Paid, None));
        let free =
            on(r#"{"success":true,"value":{"username":"Amy","accountType":0,"premiumLeft":0}}"#);
        assert_eq!((free.plan, free.premium_until), (Plan::Free, None));
    }

    #[test]
    fn list_distinguishes_complete_pages_from_truncated_answers() {
        let first =
            r#"{"success":true,"value":[{"id":"a"}],"pagination":{"page":0,"pages":2,"next":1}}"#;
        let second =
            r#"{"success":true,"value":[{"id":"b"}],"pagination":{"page":1,"pages":2,"next":-1}}"#;
        assert_eq!(page(&reply(first), 0).unwrap().1, Some(1));
        assert_eq!(page(&reply(second), 1).unwrap().1, None);
        assert!(page(&reply(&first.replace(r#""next":1"#, r#""next":-1"#)), 0).is_err());
    }

    #[test]
    fn multipart_upload_keeps_original_payload_and_uses_a_fixed_safe_filename() {
        let bytes = b"d4:infod4:name4:testee";
        let req = add_torrent("private-fixture-key", bytes);
        assert_eq!(req.base_url, "https://debrid-link.com/api/v2/seedbox/add");
        assert_eq!(req.bearer.as_deref(), Some("private-fixture-key"));
        assert!(req
            .content_type()
            .unwrap()
            .starts_with("multipart/form-data; boundary="));
        let body = req.body_bytes().unwrap();
        assert!(body.windows(bytes.len()).any(|part| part == bytes));
        assert!(
            String::from_utf8_lossy(&body).contains("name=\"file\"; filename=\"source.torrent\"")
        );
        assert!(!format!("{req:?}").contains("private-fixture-key"));
    }

    #[test]
    fn tree_retains_paths_and_uses_provider_ids_without_signed_urls() {
        let page = reply(
            r#"{"success":true,"value":[{"id":"2115ca3cf4356d24510","name":"Example","totalSize":12,
                "downloadPercent":100,"files":[{"type":"folder","name":"extras","files":[{"type":"file",
                "id":"2115ca3cf4356d24510-1","name":"movie.mkv","size":12,"downloadPercent":100,
                "downloadUrl":"https://seed20.debrid.link/dl/fixture-signed-link"}]}]}],
                "pagination":{"page":0,"pages":1,"next":-1,"previous":-1}}"#,
        );
        let torrent = one(&page, "2115ca3cf4356d24510").unwrap().unwrap();
        let files = torrent.ready_files().unwrap();
        assert_eq!(files[0].path, "extras/movie.mkv");
        assert_eq!(files[0].id, "2115ca3cf4356d24510-1");
        assert_eq!(files[0].size, 12);
        assert!(!format!("{files:?}").contains("fixture-signed-link"));
        assert!(torrent
            .link(&files[0])
            .unwrap()
            .ends_with("fixture-signed-link"));
    }

    #[test]
    fn ready_requires_file_progress_and_https_links_for_every_file() {
        let row = |progress, url| {
            reply(&format!(
                r#"{{"success":true,"value":[{{"id":"t1","downloadPercent":100,"files":[
                {{"id":"t1-0","name":"a","size":1,"downloadPercent":100,"downloadUrl":"https://site.invalid/a"}},
                {{"id":"t1-1","name":"b","size":1,"downloadPercent":{progress},"downloadUrl":"{url}"}}
            ]}}]}}"#
            ))
        };
        assert!(one(&row(99.9, "https://site.invalid/b"), "t1")
            .unwrap()
            .unwrap()
            .ready_files()
            .is_none());
        assert!(one(&row(100.0, "http://site.invalid/b"), "t1")
            .unwrap()
            .unwrap()
            .ready_files()
            .is_none());
        assert_eq!(
            one(&row(100.0, "https://site.invalid/b"), "t1")
                .unwrap()
                .unwrap()
                .ready_files()
                .unwrap()
                .len(),
            2
        );
    }

    #[test]
    fn errors_use_the_public_codes_and_never_store_arbitrary_text() {
        for (word, code) in [
            ("badToken", DebridCode::SignIn),
            ("maxTransfer", DebridCode::Limit),
            ("torrentTooBig", DebridCode::TooLarge),
            ("badTorrentFile", DebridCode::InvalidSource),
            ("badId", DebridCode::Gone),
        ] {
            let err = parse_added(&reply(&format!(r#"{{"success":false,"error":"{word}"}}"#)))
                .unwrap_err();
            assert_eq!(err.code, code);
            assert_eq!(err.service_code.as_deref(), Some(word));
        }
        let err = parse_added(&reply(
            r#"{"success":false,"error":"https://site.invalid/private"}"#,
        ))
        .unwrap_err();
        assert_eq!(err.code, DebridCode::Unknown);
        assert!(err.service_code.is_none());
    }
}
