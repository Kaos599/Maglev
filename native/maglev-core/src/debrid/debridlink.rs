//! Debrid-Link API v2 adapter. API keys and direct URLs stay out of Debug/errors/logs.
use serde_json::Value;
use super::errors::{code_from_status, DebridCode, DebridError};
use super::http::{Body, HttpReply, Method, RequestSpec};
use super::{AccountInfo, Plan, Service, ServiceFile};

pub const BASE: &str = "https://debrid-link.com/api/v2";
const S: Service = Service::DebridLink;

fn request(endpoint: &'static str, method: Method, path: &str, key: &str) -> RequestSpec {
    RequestSpec::new(S, endpoint, method, format!("{BASE}{path}")).bearer(key)
}
pub fn account(key: &str) -> RequestSpec { request("debridlink.account", Method::Get, "/account/infos", key) }
pub fn list(key: &str) -> RequestSpec { request("debridlink.seedbox_list", Method::Get, "/seedbox/list", key) }
pub fn add(key: &str, url: &str) -> RequestSpec {
    request("debridlink.seedbox_add", Method::Post, "/seedbox/add", key)
        .body(Body::Form(vec![("url".to_owned(), url.to_owned()), ("async".to_owned(), "true".to_owned())]))
}

fn parse_body(reply: &HttpReply) -> Result<Value, DebridError> {
    let v: Value = serde_json::from_str(&reply.body).map_err(|_| reply.not_json(S))?;
    if !(200..300).contains(&reply.status) {
        let error = v.get("error").and_then(Value::as_str);
        let error_id = v.get("error_id").and_then(Value::as_str).map(str::to_owned);
        let code = match error_id.as_deref().or(error) {
            Some("invalidToken") | Some("invalidApiKey") | Some("unauthorized") => DebridCode::SignIn,
            Some("torrentTooBig") => DebridCode::TooLarge,
            Some("maxLink") | Some("maxData") | Some("maxLinkHost") | Some("maxDataHost") => DebridCode::Quota,
            Some("floodDetected") => DebridCode::Unavailable,
            _ => code_from_status(reply.status),
        };
        return Err(DebridError::new(S, code, Some(reply.status), error_id));
    }
    if v.get("success").and_then(Value::as_bool) != Some(true) {
        let error = v.get("error").and_then(Value::as_str).unwrap_or("");
        let error_id = v.get("error_id").and_then(Value::as_str).map(str::to_owned);
        let code = match error_id.as_deref().or(Some(error)) {
            Some("invalidToken") | Some("invalidApiKey") | Some("unauthorized") => DebridCode::SignIn,
            Some("torrentTooBig") => DebridCode::TooLarge,
            Some("maxLink") | Some("maxData") | Some("maxLinkHost") | Some("maxDataHost") => DebridCode::Quota,
            Some("floodDetected") => DebridCode::Unavailable,
            _ => DebridCode::Unknown,
        };
        return Err(DebridError::new(S, code, Some(reply.status), error_id));
    }
    Ok(v)
}
fn value(reply: &HttpReply) -> Result<Value, DebridError> {
    parse_body(reply)?.get("value").cloned().ok_or_else(|| DebridError::unreadable(S, Some(reply.status)))
}
fn id_string(v: &Value) -> Option<String> {
    match v { Value::String(s) if !s.is_empty() => Some(s.clone()), Value::Number(n) => Some(n.to_string()), _ => None }
}

pub fn parse_account(reply: &HttpReply) -> Result<AccountInfo, DebridError> {
    let v = value(reply)?;
    let username = v.get("username").and_then(Value::as_str).filter(|s| !s.is_empty());
    let email = v.get("email").and_then(Value::as_str).filter(|s| !s.is_empty());
    let account_id = username.or(email).map(str::to_owned)
        .or_else(|| v.get("id").and_then(id_string))
        .ok_or_else(|| DebridError::unreadable(S, Some(reply.status)))?;
    let account_type = v.get("accountType").and_then(Value::as_i64).unwrap_or(0);
    let premium_left = v.get("premiumLeft").and_then(Value::as_i64).unwrap_or(0);
    let paid = account_type > 0 || premium_left > 0;
    Ok(AccountInfo {
        account_id: account_id.clone(),
        name: username.or(email).unwrap_or(&account_id).to_owned(),
        plan: if paid { Plan::Paid } else { Plan::Free },
        premium_until: if premium_left > 0 { Some(super::jobs::now_ms() as i64 / 1000 + premium_left) } else { None },
        is_trial: false,
    })
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct File {
    pub id: String,
    pub path: String,
    pub size: u64,
    pub download_url: String,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Torrent {
    pub id: String,
    pub name: String,
    pub hash: Option<String>,
    pub progress: u8,
    pub files: Vec<File>,
}
fn parse_torrent(v: &Value) -> Option<Torrent> {
    let id = id_string(v.get("id")?)?;
    let name = v.get("name").or_else(|| v.get("filename")).and_then(Value::as_str).unwrap_or(&id).to_owned();
    let hash = v.get("hashString").or_else(|| v.get("hash")).and_then(Value::as_str)
        .map(|s| s.to_ascii_lowercase());
    let p = v.get("downloadPercent").and_then(Value::as_f64).unwrap_or(0.0).clamp(0.0, 100.0);
    let files = v.get("files").and_then(Value::as_array).into_iter().flatten().filter_map(|f| {
        let path = f.get("name").or_else(|| f.get("filename")).and_then(Value::as_str)?.to_owned();
        let url = f.get("downloadUrl").and_then(Value::as_str)?.to_owned();
        // Do not hand an unencrypted link to the downloader.
        if !url.starts_with("https://") { return None; }
        Some(File { id: url.clone(), path, size: f.get("size").and_then(Value::as_u64).unwrap_or(0), download_url: url })
    }).collect();
    Some(Torrent { id, name, hash, progress: p.round() as u8, files })
}
pub fn parse_list(reply: &HttpReply) -> Result<Vec<Torrent>, DebridError> {
    let v = value(reply)?;
    let rows = v.as_array().or_else(|| v.get("torrents").and_then(Value::as_array))
        .ok_or_else(|| DebridError::unreadable(S, Some(reply.status)))?;
    // A malformed row makes a negative lookup unsafe; reject the list rather than treating it as empty.
    rows.iter().map(|r| parse_torrent(r).ok_or_else(|| DebridError::unreadable(S, Some(reply.status)))).collect()
}
pub fn parse_added(reply: &HttpReply) -> Result<String, DebridError> {
    let v = value(reply)?;
    let id = v.get("id").and_then(id_string).or_else(|| {
        // Some async responses wrap the created item in value.torrent.
        v.get("torrent").and_then(|t| t.get("id")).and_then(id_string)
    });
    id.ok_or_else(|| DebridError::unreadable(S, Some(reply.status)))
}
pub fn service_files(files: &[File]) -> Vec<ServiceFile> {
    files.iter().map(|f| ServiceFile { id: f.id.clone(), path: f.path.clone(), size: f.size }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    fn reply(body: &str) -> HttpReply { HttpReply { status: 200, retry_after: None, body: body.into() } }
    #[test]
    fn requests_use_bearer_and_form_without_debugging_secrets() {
        let r = add("secret", "magnet:?xt=urn:btih:abc");
        assert_eq!(r.service, Service::DebridLink);
        assert_eq!(r.bearer.as_deref(), Some("secret"));
        assert!(format!("{r:?}").contains("debridlink.seedbox_add"));
        assert!(!format!("{r:?}").contains("secret"));
    }
    #[test]
    fn account_uses_value_envelope() {
        let a = parse_account(&reply(r#"{"success":true,"value":{"username":"demo","accountType":1,"premiumLeft":3600}}"#)).unwrap();
        assert_eq!(a.account_id, "demo");
        assert_eq!(a.plan, Plan::Paid);
    }
    #[test]
    fn parses_list_and_https_direct_file_urls() {
        let rows = parse_list(&reply(r#"{"success":true,"value":[{"id":7,"name":"Example","hashString":"abc","downloadPercent":100,"files":[{"name":"video.mkv","size":99,"downloadUrl":"https://cdn.invalid/file"},{"name":"bad","downloadUrl":"http://invalid"}]}]}"#)).unwrap();
        assert_eq!(rows[0].id, "7");
        assert_eq!(rows[0].hash.as_deref(), Some("abc"));
        assert_eq!(rows[0].progress, 100);
        assert_eq!(rows[0].files.len(), 1);
    }
    #[test]
    fn rejects_unsuccessful_envelope() {
        assert_eq!(parse_account(&reply(r#"{"success":false,"error":"bad"}"#)).unwrap_err().code, DebridCode::Unknown);
    }
}
