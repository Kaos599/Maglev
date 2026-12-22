//! Premiumize.me: request builders and answer parsers, all pure. `http::send` runs the requests.
//!
//! Read in Premiumize's own API reference (https://www.premiumize.me/api) on 2026-12-20:
//! - auth: `Authorization: Bearer <key>` (an API key or an OAuth 2.0 access token); the legacy `?apikey=` forms are
//!   still accepted but not used here, because a key in a URL ends up in server and proxy logs;
//! - envelope: every answer is JSON with `status`; an error is `{status:"error", message, code}` on HTTP 200 (500 only
//!   for a catastrophic failure);
//! - calls: `account/info`, `cache/check`, `transfer/create`, `transfer/directdl`, `transfer/list`,
//!   `transfer/delete`, `folder/list`, `item/details`, `item/delete`.
//!
//! Sign-in is a pasted API key for now, like Offcloud. Premiumize does offer an OAuth device-code flow
//! (`POST /token` with `response_type=device_code`), but it needs a client id from premiumize.me/registerclient,
//! which Maglev does not have. When one exists, the flow fits `signin.rs` unchanged: start, poll, then save the
//! access token as the key.
//!
//! Not proved on a real account: whether a .torrent file goes as the multipart `src` part, what `transfer/create`
//! answers for a torrent already on the account, and how long the file links live.

use serde_json::Value;

use super::errors::{code_from_status, DebridCode, DebridError};
use super::http::{Body, HttpReply, Method, MultipartBuilder, RequestSpec, UPLOAD_TIMEOUT};
use super::{AccountInfo, Cached, Plan, Service, ServiceFile};

pub const BASE: &str = "https://www.premiumize.me/api";
const S: Service = Service::Premiumize;

/// A fixed boundary: the parts are a magnet text or a .torrent file, and neither can contain this line.
const BOUNDARY: &str = "----MaglevPremiumizeBoundary3b7c1e92a6d4";

fn url(path: &str) -> String {
    format!("{BASE}{path}")
}

fn authed(spec: RequestSpec, key: &str) -> RequestSpec {
    spec.bearer(key)
}

fn form(pairs: Vec<(&str, String)>) -> Body {
    Body::Form(pairs.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

/// The magnet of an info-hash, for the calls that take a link (`cache/check`).
pub fn magnet_for_hash(hash: &str) -> String {
    format!("magnet:?xt=urn:btih:{}", hash.to_ascii_lowercase())
}

// ---- request builders ------------------------------------------------------------------------------------------

pub fn account(key: &str) -> RequestSpec {
    authed(RequestSpec::new(S, "premiumize.account", Method::Get, url("/account/info")), key)
}

/// Are these links cached? One `items[]` field per link; the answer's arrays follow the same order.
pub fn cache_check(key: &str, items: &[&str]) -> RequestSpec {
    let pairs: Vec<(String, String)> = items.iter().map(|i| ("items[]".to_string(), i.to_string())).collect();
    authed(RequestSpec::new(S, "premiumize.cache_check", Method::Post, url("/cache/check")), key).body(Body::Form(pairs))
}

/// Add a magnet (or any supported link) as a transfer.
pub fn create_transfer(key: &str, src: &str) -> RequestSpec {
    authed(RequestSpec::new(S, "premiumize.transfer_create", Method::Post, url("/transfer/create")), key)
        .body(form(vec![("src", src.to_string())]))
}

/// Add a .torrent file as a transfer: `src` as a file part.
pub fn create_transfer_file(key: &str, file_name: &str, bytes: &[u8]) -> RequestSpec {
    let body = MultipartBuilder::new(BOUNDARY).file("src", file_name, "application/x-bittorrent", bytes).finish();
    authed(RequestSpec::new(S, "premiumize.transfer_create", Method::Post, url("/transfer/create")), key)
        .body(body)
        .timeout(UPLOAD_TIMEOUT)
}

/// Every transfer on the account, newest first.
pub fn transfer_list(key: &str) -> RequestSpec {
    authed(RequestSpec::new(S, "premiumize.transfer_list", Method::Get, url("/transfer/list")), key)
}

pub fn transfer_delete(key: &str, id: &str) -> RequestSpec {
    authed(RequestSpec::new(S, "premiumize.transfer_delete", Method::Post, url("/transfer/delete")), key)
        .body(form(vec![("id", id.to_string())]))
}

/// Direct links for a source, without keeping it in the cloud.
pub fn directdl(key: &str, src: &str) -> RequestSpec {
    authed(RequestSpec::new(S, "premiumize.directdl", Method::Post, url("/transfer/directdl")), key)
        .body(form(vec![("src", src.to_string())]))
}

pub fn folder_list(key: &str, folder_id: &str) -> RequestSpec {
    authed(
        RequestSpec::new(S, "premiumize.folder_list", Method::Get, url("/folder/list")).query("id", folder_id),
        key,
    )
}

pub fn item_details(key: &str, file_id: &str) -> RequestSpec {
    authed(
        RequestSpec::new(S, "premiumize.item_details", Method::Get, url("/item/details")).query("id", file_id),
        key,
    )
}

// ---- answers ---------------------------------------------------------------------------------------------------

/// Map a Premiumize error code and HTTP status to a [`DebridError`]. The codes are documented in groups by what
/// retrying does: transient ones are retried, permanent ones stop the job.
pub fn map_error(status: u16, code: Option<&str>) -> DebridError {
    let c = match code {
        Some("authentication_failed") => DebridCode::SignIn,
        // The account is restricted or unconfirmed, or the resource is not this account's.
        Some("permission_denied") => DebridCode::Plan,
        Some("account_limit_reached") | Some("service_limit_reached") => DebridCode::Limit,
        // Busy, unreachable or rate limited: the job keeps its phase and tries later.
        Some("rate_limit_reached") | Some("service_down") | Some("transient_error") | Some("link_generation_failed") | Some("unknown_error") => {
            DebridCode::Unavailable
        }
        Some("not_found") => DebridCode::Gone,
        // The source is of a kind Premiumize can't process: the magnet or file itself is the problem.
        Some("service_unsupported") => DebridCode::InvalidSource,
        Some("permanent_error") => DebridCode::Failed,
        // "wait, raise quota, or upgrade, then retry" and "the request is malformed": Maglev can't tell which, so it
        // stops with a plain "not understood" rather than retrying forever or claiming a plan problem.
        Some("semi_permanent_error") | Some("invalid_request") => DebridCode::Unknown,
        _ => code_from_status(status),
    };
    DebridError::new(S, c, Some(status), code.map(str::to_string))
}

/// The JSON of an answer, or the mapped error. A `{status:"error"}` object is an error even on HTTP 200.
pub fn read(reply: &HttpReply) -> Result<Value, DebridError> {
    let v: Value = match serde_json::from_str(&reply.body) {
        Ok(v) => v,
        Err(_) => {
            let code = code_from_status(reply.status);
            return Err(DebridError::new(S, code, Some(reply.status), None).with_retry_after(reply.retry_after));
        }
    };
    if v.get("status").and_then(Value::as_str) == Some("error") {
        let code = v.get("code").and_then(Value::as_str);
        return Err(map_error(reply.status, code).with_retry_after(reply.retry_after));
    }
    if !(200..300).contains(&reply.status) {
        return Err(map_error(reply.status, v.get("code").and_then(Value::as_str)).with_retry_after(reply.retry_after));
    }
    if v["status"] != "success" {
        return Err(DebridError::unreadable(S, Some(reply.status)));
    }
    Ok(v)
}

pub fn parse_account(reply: &HttpReply, now: i64) -> Result<(AccountInfo, super::AccountLimits), DebridError> {
    let v = read(reply)?;
    let id = match v.get("customer_id") {
        Some(Value::String(s)) if !s.trim().is_empty() => s.clone(),
        Some(Value::Number(n)) if n.is_u64() => n.to_string(),
        _ => return Err(DebridError::unreadable(S, Some(reply.status))),
    };
    // Unix seconds, or null on a free account. Read as text too, in case the field ever changes shape.
    let until = match v.get("premium_until") {
        Some(Value::Number(n)) => n.as_i64(),
        Some(Value::String(s)) => s.trim().parse().ok(),
        _ => None,
    }
    .filter(|t| *t > now);
    let limits = super::AccountLimits {
        limit_used: v["limit_used"].as_f64().filter(|n| (0.0..=1.0).contains(n)),
        booster_points: v["booster_points"].as_f64().filter(|n| *n >= 0.0),
    };
    let info = AccountInfo {
        account_id: id.clone(),
        // The account answer carries no email, only the public customer id.
        name: id,
        plan: if until.is_some() { Plan::Paid } else { Plan::Free },
        premium_until: until,
        is_trial: false,
    };
    Ok((info, limits))
}

/// One cache answer by request order. The arrays are parallel to the `items[]` sent.
pub fn parse_cache_check(reply: &HttpReply, index: usize) -> Result<Cached, DebridError> {
    let v = read(reply)?;
    match v.get("response").and_then(Value::as_array) {
        Some(a) => match a.get(index).and_then(Value::as_bool) {
            Some(true) => Ok(Cached::Yes),
            Some(false) => Ok(Cached::No),
            None => Ok(Cached::Unknown),
        },
        None => Ok(Cached::Unknown),
    }
}

/// One transfer on the account.
#[derive(Debug, Clone, PartialEq)]
pub struct Transfer {
    pub id: String,
    pub name: String,
    /// `queued`, `running`, `finished`, `seeding` or `error`.
    pub status: String,
    /// 0.0 to 1.0.
    pub progress: Option<f64>,
    /// Where the finished files are, in the cloud.
    pub folder_id: Option<String>,
    /// The one file, when the transfer made a single file rather than a folder.
    pub file_id: Option<String>,
    /// Free-form text from the service. Never shown to the user as it is.
    pub message: String,
}

fn id_text(v: &Value, k: &str) -> Option<String> {
    match v.get(k) {
        Some(Value::String(s)) if !s.is_empty() && s.trim() == s => Some(s.clone()),
        Some(Value::Number(n)) if n.is_u64() => Some(n.to_string()),
        _ => None,
    }
}

fn parse_transfer(v: &Value) -> Option<Transfer> {
    Some(Transfer {
        id: id_text(v, "id")?,
        name: v.get("name").and_then(Value::as_str).unwrap_or("").to_string(),
        status: v.get("status").and_then(Value::as_str).unwrap_or("").to_ascii_lowercase(),
        // The docs say 0 to 1; a value above 1 is read as a percentage, as TorBox's is.
        progress: v.get("progress").and_then(Value::as_f64).map(|p| if p > 1.0 { (p / 100.0).min(1.0) } else { p.max(0.0) }),
        folder_id: id_text(v, "folder_id"),
        file_id: id_text(v, "file_id"),
        message: v.get("message").and_then(Value::as_str).unwrap_or("").to_string(),
    })
}

pub fn parse_transfers(reply: &HttpReply) -> Result<Vec<Transfer>, DebridError> {
    let v = read(reply)?;
    match v.get("transfers") {
        Some(Value::Array(a)) => a.iter().map(parse_transfer).collect::<Option<Vec<_>>>()
            .ok_or_else(|| DebridError::unreadable(S, Some(reply.status))),
        // Only an explicit empty array proves that no ID was present before create.
        _ => Err(DebridError::unreadable(S, Some(reply.status))),
    }
}

pub fn find_by_id<'a>(list: &'a [Transfer], id: &str) -> Option<&'a Transfer> {
    list.iter().find(|t| t.id == id)
}

/// Only a definite refusal can release the saved create reservation. Decode
/// the original envelope strictly so a duplicate field or transfer id vetoes replay.
pub(super) fn busy_create(reply: &HttpReply) -> bool {
    #[derive(serde::Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Refusal {
        status: String,
        code: String,
        #[serde(rename = "message")]
        _message: Option<String>,
    }
    reply.status == 200 && serde_json::from_str::<Refusal>(&reply.body).is_ok_and(|r| {
        r.status == "error" && matches!(r.code.as_str(), "rate_limit_reached" | "service_down" | "transient_error")
    })
}

/// What `transfer/create` returns: the new transfer's id and name. Its files aren't there yet.
pub fn parse_created(reply: &HttpReply) -> Result<Transfer, DebridError> {
    let v = read(reply)?;
    parse_transfer(&v).ok_or_else(|| DebridError::unreadable(S, Some(reply.status)))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    Working,
    Ready,
    Failed,
}

pub fn phase_of(status: &str) -> Phase {
    match status {
        // `seeding` means the torrent finished and the files are in the cloud.
        "finished" | "seeding" => Phase::Ready,
        "error" => Phase::Failed,
        "queued" | "running" => Phase::Working,
        other => {
            super::note_unknown_status(S, other);
            Phase::Working
        }
    }
}

/// One entry of a cloud folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FolderEntry {
    pub id: String,
    pub name: String,
    pub is_folder: bool,
    pub size: u64,
}

pub fn parse_folder(reply: &HttpReply) -> Result<Vec<FolderEntry>, DebridError> {
    let v = read(reply)?;
    let invalid = || DebridError::unreadable(S, Some(reply.status));
    let list = v["content"].as_array().ok_or_else(invalid)?;
    let mut names = std::collections::HashSet::new();
    // Losing one entry can turn a selection into an automatic single-file download.
    list.iter().map(|e| {
        let id = id_text(e, "id").ok_or_else(invalid)?;
        let name = e["name"].as_str().filter(|s| !s.trim().is_empty()).ok_or_else(invalid)?;
        // Each sibling contributes exactly one unique component to the child's key.
        if matches!(name, "." | "..") || name.contains(['/', '\\']) || !names.insert(name) {
            return Err(invalid());
        }
        let (is_folder, size) = match e["type"].as_str() {
            Some("folder") => (true, 0),
            Some("file") => (false, e["size"].as_u64().ok_or_else(invalid)?),
            _ => return Err(invalid()),
        };
        Ok(FolderEntry { id, name: name.to_string(), is_folder, size })
    }).collect()
}

/// One file in the cloud: what `item/details` says. `link` is a direct link, a secret: memory only.
#[derive(Clone, PartialEq, Eq)]
pub struct Item {
    pub file: ServiceFile,
    pub link: String,
}

impl std::fmt::Debug for Item {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Item({:?}, {}, [link])", self.file.path, self.file.size)
    }
}

/// Premiumize documents id, name, size in bytes and link at https://www.premiumize.me/api (GET /api/item/details).
/// Only the first single-file listing lacks a prior byte count. A known zero must still match.
pub fn parse_item(reply: &HttpReply, expected_id: &str, expected_size: Option<u64>) -> Result<Item, DebridError> {
    let v = read(reply)?;
    let invalid = || DebridError::unreadable(S, Some(reply.status));
    let id = id_text(&v, "id").ok_or_else(invalid)?;
    let size = v["size"].as_u64().ok_or_else(invalid)?;
    if id != expected_id || expected_size.is_some_and(|n| n != size) {
        return Err(invalid());
    }
    let name = v["name"].as_str().filter(|s| !s.trim().is_empty()).ok_or_else(invalid)?;
    let link = v["link"].as_str().filter(|s| !s.trim().is_empty()).ok_or_else(invalid)?;
    Ok(Item { file: ServiceFile { id, path: name.into(), size }, link: link.into() })
}

/// One file of a `directdl` answer. `link` is a direct link, a secret: memory only.
#[derive(Clone, PartialEq, Eq)]
pub struct Content {
    pub path: String,
    pub size: u64,
    pub link: String,
}

impl std::fmt::Debug for Content {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Content({:?}, {}, [link])", self.path, self.size)
    }
}

pub fn parse_directdl(reply: &HttpReply) -> Result<Vec<Content>, DebridError> {
    let v = read(reply)?;
    let Some(list) = v.get("content").and_then(Value::as_array) else {
        return Err(DebridError::unreadable(S, Some(reply.status)));
    };
    let invalid = || DebridError::unreadable(S, Some(reply.status));
    let mut paths = std::collections::HashSet::new();
    let mut files = Vec::new();
    for c in list {
        let path = c["path"].as_str().ok_or_else(invalid)?.trim_start_matches('/');
        let link = c["link"].as_str().ok_or_else(invalid)?;
        let size = c["size"].as_u64().ok_or_else(invalid)?;
        if path.is_empty() || link.is_empty() || !paths.insert(path) {
            return Err(invalid());
        }
        files.push(Content { path: path.into(), size, link: link.into() });
    }
    if files.is_empty() {
        return Err(invalid());
    }
    Ok(files)
}

pub fn parse_ok(reply: &HttpReply) -> Result<(), DebridError> {
    read(reply).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(status: u16, body: &str) -> HttpReply {
        HttpReply { status, retry_after: None, body: body.to_string() }
    }

    #[test]
    fn rejects_incomplete_or_ambiguous_answers() {
        assert!(parse_account(&reply(200, r#"{"customer_id":"1"}"#), 0).is_err());
        assert!(parse_ok(&reply(200, "{}")).is_err());
        assert!(parse_transfers(&reply(200, r#"{"status":"success","transfers":[{}]}"#)).is_err());
        assert!(parse_directdl(&reply(200, r#"{"status":"success","content":[]}"#)).is_err());
        let repeated = r#"{"status":"success","content":[{"path":"a","link":"https://example.test/a","size":1},{"path":"a","link":"https://example.test/b","size":2}]}"#;
        assert!(parse_directdl(&reply(200, repeated)).is_err());
    }

    #[test]
    fn requests_send_the_key_as_a_header_and_hide_it() {
        let r = create_transfer("KEY-FIXTURE", "magnet:?xt=urn:btih:abc");
        assert_eq!(r.base_url, "https://www.premiumize.me/api/transfer/create");
        assert_eq!(r.bearer.as_deref(), Some("KEY-FIXTURE"));
        assert!(!r.url().contains("KEY-FIXTURE"));
        assert!(!format!("{r:?}").contains("KEY-FIXTURE"));
        assert_eq!(String::from_utf8(r.body_bytes().unwrap()).unwrap(), "src=magnet%3A%3Fxt%3Durn%3Abtih%3Aabc");
        let c = cache_check("K", &[&magnet_for_hash("ABC"), "m2"]);
        assert_eq!(
            String::from_utf8(c.body_bytes().unwrap()).unwrap(),
            "items%5B%5D=magnet%3A%3Fxt%3Durn%3Abtih%3Aabc&items%5B%5D=m2"
        );
        assert_eq!(folder_list("K", "F1").url(), "https://www.premiumize.me/api/folder/list?id=F1");
        assert_eq!(item_details("K", "X1").url(), "https://www.premiumize.me/api/item/details?id=X1");
    }

    #[test]
    fn a_torrent_file_goes_as_the_multipart_src_part() {
        let r = create_transfer_file("K", "a.torrent", b"d4:infod4:name1:xe");
        let s = String::from_utf8(r.body_bytes().unwrap()).unwrap();
        assert!(s.contains("name=\"src\"; filename=\"a.torrent\"\r\nContent-Type: application/x-bittorrent\r\n\r\nd4:infod4:name1:xe"));
        assert!(r.content_type().unwrap().starts_with("multipart/form-data; boundary="));
    }

    #[test]
    fn only_explicit_busy_create_errors_prove_no_transfer() {
        let body = r#"{"status":"error","message":"Try later","code":"service_down"}"#;
        assert!(busy_create(&reply(200, body)));
        for status in [429, 500, 503] {
            assert!(!busy_create(&reply(status, body)));
        }
        for ambiguous in [
            "broken", "{}", r#"{"code":"transient_error"}"#,
            r#"{"status":"success","code":"rate_limit_reached"}"#,
            r#"{"status":"error","code":"unknown_error"}"#,
            r#"{"status":"error","code":"link_generation_failed"}"#,
            r#"{"status":"error","code":"service_down","id":"t"}"#,
            r#"{"status":"success","status":"error","code":"service_down"}"#,
        ] {
            assert!(!busy_create(&reply(200, ambiguous)), "{ambiguous}");
        }
    }

    #[test]
    fn maps_documented_errors() {
        let e = |code: &str, status| read(&reply(status, &format!(r#"{{"status":"error","message":"m","code":"{code}"}}"#))).unwrap_err();
        assert_eq!(e("authentication_failed", 200).code, DebridCode::SignIn);
        assert_eq!(e("permission_denied", 200).code, DebridCode::Plan);
        assert_eq!(e("account_limit_reached", 200).code, DebridCode::Limit);
        assert_eq!(e("service_limit_reached", 200).code, DebridCode::Limit);
        assert_eq!(e("rate_limit_reached", 200).code, DebridCode::Unavailable);
        assert_eq!(e("service_down", 200).code, DebridCode::Unavailable);
        assert_eq!(e("transient_error", 200).code, DebridCode::Unavailable);
        assert_eq!(e("link_generation_failed", 200).code, DebridCode::Unavailable);
        assert_eq!(e("not_found", 200).code, DebridCode::Gone);
        assert_eq!(e("service_unsupported", 200).code, DebridCode::InvalidSource);
        assert_eq!(e("permanent_error", 200).code, DebridCode::Failed);
        assert_eq!(e("semi_permanent_error", 200).code, DebridCode::Unknown);
        assert_eq!(e("invalid_request", 200).code, DebridCode::Unknown);
        assert_eq!(e("something_new", 401).code, DebridCode::SignIn);
        assert_eq!(e("something_new", 503).code, DebridCode::Unavailable);
        // The service's own code is kept for "Copy details".
        assert_eq!(e("account_limit_reached", 200).service_code.as_deref(), Some("account_limit_reached"));
    }

    #[test]
    fn html_gateway_error_is_unavailable_and_keeps_retry_after() {
        let r = HttpReply { status: 503, retry_after: Some(std::time::Duration::from_secs(30)), body: "<html>".into() };
        let e = read(&r).unwrap_err();
        assert_eq!(e.code, DebridCode::Unavailable);
        assert_eq!(e.retry_after, Some(std::time::Duration::from_secs(30)));
    }

    #[test]
    fn parses_account_and_plan_from_the_expiry() {
        let body = r#"{"status":"success","customer_id":"1234567","premium_until":1798934400,"limit_used":0.42,"booster_points":0}"#;
        let (a, limits) = parse_account(&reply(200, body), 1_798_934_399).unwrap();
        assert_eq!((limits.limit_used, limits.booster_points), (Some(0.42), Some(0.0)));
        let (expired, _) = parse_account(&reply(200, body), 1_798_934_400).unwrap();
        assert_eq!((expired.plan, expired.premium_until), (Plan::Free, None));
        assert_eq!((a.account_id.as_str(), a.name.as_str()), ("1234567", "1234567"));
        assert_eq!((a.plan, a.premium_until), (Plan::Paid, Some(1_798_934_400)));
        let free = r#"{"status":"success","customer_id":"9","premium_until":null,"limit_used":1.0}"#;
        let (a, limits) = parse_account(&reply(200, free), 100).unwrap();
        assert_eq!((limits.limit_used, limits.booster_points), (Some(1.0), None));
        assert_eq!((a.plan, a.premium_until), (Plan::Free, None));
        let n = r#"{"status":"success","customer_id":42}"#;
        assert_eq!(parse_account(&reply(200, n), 100).unwrap().0.account_id, "42");
        let text = r#"{"status":"success","customer_id":"1","premium_until":"1798934400"}"#;
        assert_eq!(parse_account(&reply(200, text), 100).unwrap().0.premium_until, Some(1_798_934_400));
    }

    #[test]
    fn cache_answers_are_parallel_arrays() {
        let body = r#"{"status":"success","response":[true,false],"filename":["My.Transfer",null],"filesize":["123",0]}"#;
        assert_eq!(parse_cache_check(&reply(200, body), 0).unwrap(), Cached::Yes);
        assert_eq!(parse_cache_check(&reply(200, body), 1).unwrap(), Cached::No);
        // An index the service didn't answer for is "unknown", never a made-up "no".
        assert_eq!(parse_cache_check(&reply(200, body), 2).unwrap(), Cached::Unknown);
        assert_eq!(parse_cache_check(&reply(200, r#"{"status":"success"}"#), 0).unwrap(), Cached::Unknown);
    }

    #[test]
    fn parses_transfers_and_their_phases() {
        let body = r#"{"status":"success","transfers":[{"id":"t1","name":"ubuntu","status":"running","progress":0.42,"message":"Downloading","folder_id":null,"file_id":null},{"id":"t2","name":"movie","status":"finished","progress":1.0,"folder_id":"F2","file_id":null},{"id":"t3","name":"one.mkv","status":"seeding","progress":1.0,"folder_id":"F3","file_id":"X3"},{"id":"t4","name":"bad","status":"error","progress":0,"message":"no peers"}]}"#;
        let l = parse_transfers(&reply(200, body)).unwrap();
        assert_eq!(l.len(), 4);
        assert_eq!(find_by_id(&l, "t1").unwrap().progress, Some(0.42));
        assert_eq!(phase_of(&l[0].status), Phase::Working);
        assert_eq!(phase_of(&l[1].status), Phase::Ready);
        assert_eq!(phase_of(&l[2].status), Phase::Ready);
        assert_eq!(phase_of(&l[3].status), Phase::Failed);
        assert_eq!(find_by_id(&l, "t3").unwrap().file_id.as_deref(), Some("X3"));
        assert!(parse_transfers(&reply(200, r#"{"status":"success","transfers":[]}"#)).unwrap().is_empty());
        for bad in [r#"{"status":"success"}"#, r#"{"status":"success","transfers":null}"#] {
            assert!(parse_transfers(&reply(200, bad)).is_err());
        }
        assert_eq!(phase_of("a_new_word"), Phase::Working);
    }

    #[test]
    fn expired_accounts_are_free() {
        let expired = r#"{"status":"success","customer_id":1,"premium_until":1}"#;
        assert_eq!(parse_account(&reply(200, expired), 100).unwrap().0.plan, Plan::Free);
    }

    #[test]
    fn ambiguous_cloud_names_fail_the_whole_listing() {
        for (name, kind) in [("x", "file"), ("x", "folder"), ("a/b", "file"), ("..", "folder")] {
            let body = serde_json::json!({"status":"success","content":[
                {"id":"1","name":"x","type":"file","size":1},
                {"id":"2","name":name,"type":kind,"size":2}
            ]});
            assert!(parse_folder(&reply(200, &body.to_string())).is_err(), "{name} {kind}");
        }
    }

    #[test]
    fn rejects_partial_folder_even_with_one_good_file() {
        assert!(parse_folder(&reply(200, r#"{"status":"success"}"#)).is_err());
        for bad in [r#"{}"#, r#"{"name":"b","id":"b","type":"file"}"#, r#"{"name":"b","id":"b","type":"other"}"#] {
            let body = format!(r#"{{"status":"success","content":[{{"id":"a","name":"a","size":1,"type":"file"}},{bad}]}}"#);
            assert!(parse_folder(&reply(200, &body)).is_err());
        }
    }

    #[test]
    fn parses_a_folder_an_item_and_directdl() {
        let f = r#"{"status":"success","name":"MyFolder","folder_id":"F1","content":[{"id":"F2","name":"Sub","type":"folder","created_at":1},{"id":"X1","name":"video.mkv","type":"file","size":100,"link":"https://cdn.example/1"}]}"#;
        let e = parse_folder(&reply(200, f)).unwrap();
        assert_eq!(e.len(), 2);
        assert!(e[0].is_folder);
        assert_eq!((e[1].id.as_str(), e[1].size), ("X1", 100));
        let item = reply(200, r#"{"status":"success","id":"X1","name":"video.mkv","size":100,"link":"https://cdn.example/1?sig=s"}"#);
        let i = parse_item(&item, "X1", None).unwrap();
        assert_eq!(i.file, ServiceFile { id: "X1".into(), path: "video.mkv".into(), size: 100 });
        assert!(!format!("{i:?}").contains("sig=s"));
        assert!(parse_item(&reply(200, r#"{"status":"success","id":"X1"}"#), "X1", None).is_err());
        let d = r#"{"status":"success","content":[{"path":"Folder/a.mkv","size":5,"link":"https://cdn.example/a"},{"path":"Folder/b.srt","size":1,"link":"https://cdn.example/b"}],"location":"https://cdn.example/a"}"#;
        let c = parse_directdl(&reply(200, d)).unwrap();
        assert_eq!(c.len(), 2);
        assert_eq!((c[0].path.as_str(), c[0].size), ("Folder/a.mkv", 5));
        assert!(!format!("{:?}", c[0]).contains("cdn.example"));
    }
}
