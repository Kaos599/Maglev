//! Debrid-Link API v2 request builders and response parsers.
//!
//! The API wraps successful payloads in { success: true, value: ... }. API keys are Bearer
//! credentials and are never placed in URLs, formatted output, or returned model values.
use serde_json::Value;

use super::errors::{DebridCode, DebridError};
use super::http::{Body, HttpReply, Method, RequestSpec};
use super::{AccountInfo, Plan, Service, ServiceFile};

pub const BASE: &str = "https://debrid-link.com/api/v2";
const S: Service = Service::DebridLink;

pub fn account(key: &str) -> RequestSpec {
    RequestSpec::new(S, "debridlink.account", Method::Get, format!("{BASE}/account/infos")).bearer(key)
}
pub fn add(key: &str, url: &str) -> RequestSpec {
    RequestSpec::new(S, "debridlink.add", Method::Post, format!("{BASE}/seedbox/add"))
        .bearer(key).body(Body::Form(vec![("url".into(), url.into())]))
}
pub fn list(key: &str) -> RequestSpec {
    RequestSpec::new(S, "debridlink.list", Method::Get, format!("{BASE}/seedbox/list")).bearer(key)
}

fn parse_value(reply: &HttpReply) -> Result<Value, DebridError> {
    let body: Value = serde_json::from_str(&reply.body)
        .map_err(|_| DebridError::unreadable(S, Some(reply.status)))?;
    if body.get("success").and_then(Value::as_bool) == Some(true) {
        return body.get("value").cloned().ok_or_else(|| DebridError::unreadable(S, Some(reply.status)));
    }
    let error = body.get("error").and_then(Value::as_str).unwrap_or("").to_ascii_lowercase();
    let code = if reply.status == 401 || error.contains("badtoken") || error.contains("token") {
        DebridCode::SignIn
    } else if error.contains("torrenttoobig") {
        DebridCode::TooLarge
    } else if error.contains("maxlink") || error.contains("maxdata") || error.contains("maxtorrent") || error.contains("limit") {
        DebridCode::Limit
    } else if error.contains("flooddetected") || error.contains("freeserveroverload") || reply.status == 429 || reply.status >= 500 {
        DebridCode::Unavailable
    } else if error.contains("already") || error.contains("duplicate") {
        DebridCode::AlreadyOnService
    } else if error.contains("notorrent") || error.contains("invalid") {
        DebridCode::InvalidSource
    } else {
        DebridCode::Refused
    };
    Err(DebridError::new(S, code, Some(reply.status), body.get("error").and_then(Value::as_str).map(str::to_owned)))
}

pub fn parse_account(reply: &HttpReply) -> Result<AccountInfo, DebridError> {
    let v = parse_value(reply)?;
    let account_id = match v.get("id") {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => v.get("username").or_else(|| v.get("email")).and_then(Value::as_str)
            .map(str::to_owned).ok_or_else(|| DebridError::unreadable(S, Some(reply.status)))?,
    };
    let name = v.get("username").or_else(|| v.get("email")).and_then(Value::as_str)
        .unwrap_or(&account_id).to_owned();
    let plan = match v.get("accountType").and_then(Value::as_i64) {
        Some(0) => Plan::Free,
        Some(1 | 2) => Plan::Paid,
        _ => Plan::Unknown,
    };
    Ok(AccountInfo { account_id, name, plan, premium_until: None, is_trial: false })
}

pub fn parse_added(reply: &HttpReply) -> Result<String, DebridError> {
    let v = parse_value(reply)?;
    v.get("id").map(|id| match id {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }).filter(|s| !s.is_empty()).ok_or_else(|| DebridError::unreadable(S, Some(reply.status)))
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ListedFile {
    pub id: String,
    pub path: String,
    pub size: u64,
    pub download_url: String,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ListedTorrent {
    pub id: String,
    pub hash: Option<String>,
    pub name: String,
    pub progress: u8,
    pub files: Vec<ListedFile>,
}

pub fn parse_list(reply: &HttpReply) -> Result<Vec<ListedTorrent>, DebridError> {
    let rows = parse_value(reply)?;
    let mut entries: Vec<(Option<String>, &Value)> = Vec::new();
    match &rows {
        Value::Array(items) => entries.extend(items.iter().map(|row| (None, row))),
        Value::Object(items) => entries.extend(items.iter().map(|(hash, row)| (Some(hash.clone()), row))),
        _ => return Err(DebridError::unreadable(S, Some(reply.status))),
    }
    Ok(entries.into_iter().filter_map(|(key_hash, row)| {
        let id = row.get("id").map(|id| match id {
            Value::String(s) => s.clone(), other => other.to_string()
        }).or_else(|| key_hash.clone())?;
        let hash = row.get("hash").or_else(|| row.get("hashString")).or_else(|| row.get("infoHash"))
            .and_then(Value::as_str).map(str::to_ascii_lowercase).or(key_hash);
        let name = row.get("name").and_then(Value::as_str).unwrap_or(&id).to_owned();
        let progress = row.get("downloadPercent").and_then(Value::as_f64).unwrap_or(0.0)
            .clamp(0.0, 100.0).round() as u8;
        let files = row.get("files").and_then(Value::as_array).into_iter().flatten()
            .filter_map(|file| {
                let url = file.get("downloadUrl").and_then(Value::as_str)?.to_owned();
                if url.is_empty() { return None; }
                let path = file.get("name").and_then(Value::as_str).unwrap_or("download").to_owned();
                let file_id = file.get("id").map(|id| match id {
                    Value::String(s) => s.clone(), other => other.to_string()
                }).unwrap_or_else(|| path.clone());
                Some(ListedFile {
                    id: file_id, path,
                    size: file.get("size").and_then(Value::as_u64).unwrap_or(0),
                    download_url: url,
                })
            }).collect();
        Some(ListedTorrent { id, hash, name, progress, files })
    }).collect())
}

pub fn service_files(files: &[ListedFile]) -> Vec<ServiceFile> {
    files.iter().map(|f| ServiceFile { id: f.id.clone(), path: f.path.clone(), size: f.size }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(body: &str) -> HttpReply {
        HttpReply { status: 200, retry_after: None, body: body.to_owned() }
    }
    #[test]
    fn bearer_key_is_not_in_debug_or_url() {
        let spec = add("private-api-key", "magnet:?xt=urn:btih:abc");
        assert!(!format!("{spec:?}").contains("private-api-key"));
        assert!(!spec.url().contains("private-api-key"));
        assert_eq!(spec.endpoint, "debridlink.add");
    }
    #[test]
    fn parses_account_envelope() {
        let a = parse_account(&reply(r#"{"success":true,"value":{"id":42,"username":"demo","accountType":2}}"#)).unwrap();
        assert_eq!(a.account_id, "42");
        assert_eq!(a.name, "demo");
        assert_eq!(a.plan, Plan::Paid);
    }
    #[test]
    fn parses_seedbox_files_with_direct_urls() {
        let rows = parse_list(&reply(r#"{"success":true,"value":[{"id":7,"name":"Example","downloadPercent":100,"files":[{"id":3,"name":"video.mkv","size":99,"downloadUrl":"https://cdn.invalid/file"}]}]}"#)).unwrap();
        assert_eq!(rows[0].progress, 100);
        assert_eq!(rows[0].files[0].download_url, "https://cdn.invalid/file");
    }
}
