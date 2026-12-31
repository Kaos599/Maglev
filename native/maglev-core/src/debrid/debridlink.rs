//! Debrid-Link API v2 request descriptions and response parsing.
//!
//! This module deliberately keeps API keys out of URLs and debug output. The engine adapter
//! converts these small request descriptions to the shared HTTP RequestSpec in client.rs.
//! Debrid-Link uses the { success, value } envelope (not the { status, data } used by other providers).
use serde_json::Value;

pub const BASE: &str = "https://debrid-link.com/api/v2";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method { Get, Post }

/// Debug is intentionally redacted: form values can contain a private magnet URL.
#[derive(Clone)]
pub struct Request {
    pub method: Method,
    pub path: &'static str,
    pub form: Vec<(String, String)>,
    pub bearer: String,
}
impl std::fmt::Debug for Request {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DebridLinkRequest").field("method", &self.method)
            .field("path", &self.path).field("has_bearer", &!self.bearer.is_empty())
            .field("form_field_count", &self.form.len()).finish()
    }
}
fn req(method: Method, path: &'static str, key: &str) -> Request {
    Request { method, path, form: Vec::new(), bearer: key.to_owned() }
}
pub fn account(key: &str) -> Request { req(Method::Get, "/account/infos", key) }
pub fn add(key: &str, url: &str) -> Request {
    let mut r = req(Method::Post, "/seedbox/add", key);
    r.form.push(("url".into(), url.into()));
    r
}
pub fn list(key: &str) -> Request { req(Method::Get, "/seedbox/list", key) }

fn value(reply: &Value) -> Result<&Value, String> {
    if reply.get("success").and_then(Value::as_bool) != Some(true) {
        let code = reply.get("error").and_then(Value::as_str).unwrap_or("unknown");
        return Err(format!("Debrid-Link refused the request ({code})"));
    }
    reply.get("value").ok_or_else(|| "Debrid-Link response had no value".to_owned())
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Account {
    pub account_id: String,
    pub name: String,
    /// Debrid-Link accountType: 0 free, 1 premium, 2 lifetime premium.
    pub account_type: i64,
    pub premium_left: Option<i64>,
}
pub fn parse_account(reply: &Value) -> Result<Account, String> {
    let v = value(reply)?;
    let account_id = v.get("id").or_else(|| v.get("username")).or_else(|| v.get("email"))
        .and_then(Value::as_str).or_else(|| v.get("id").and_then(Value::as_i64).map(|_| ""))
        .map(str::to_owned)
        .or_else(|| v.get("id").and_then(Value::as_i64).map(|n| n.to_string()))
        .ok_or_else(|| "Debrid-Link account response had no account identifier".to_owned())?;
    let name = v.get("username").or_else(|| v.get("email")).and_then(Value::as_str)
        .unwrap_or(&account_id).to_owned();
    let account_type = v.get("accountType").and_then(Value::as_i64).unwrap_or(-1);
    let premium_left = v.get("premiumLeft").and_then(Value::as_i64);
    Ok(Account { account_id, name, account_type, premium_left })
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct File {
    pub name: String,
    pub download_url: String,
    pub size: u64,
}
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Torrent {
    pub id: String,
    pub name: String,
    pub download_percent: u8,
    pub files: Vec<File>,
}
pub fn parse_added(reply: &Value) -> Result<String, String> {
    let v = value(reply)?;
    v.get("id").map(|id| match id {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }).filter(|s| !s.is_empty()).ok_or_else(|| "Debrid-Link did not return a torrent id".to_owned())
}
pub fn parse_list(reply: &Value) -> Result<Vec<Torrent>, String> {
    let rows = value(reply)?.as_array().ok_or_else(|| "Debrid-Link seedbox list was not an array".to_owned())?;
    let mut out = Vec::new();
    for row in rows {
        let Some(id) = row.get("id") else { continue };
        let id = match id { Value::String(s) => s.clone(), other => other.to_string() };
        let name = row.get("name").and_then(Value::as_str).unwrap_or(&id).to_owned();
        let percent = row.get("downloadPercent").and_then(Value::as_f64).unwrap_or(0.0)
            .clamp(0.0, 100.0).round() as u8;
        let files = row.get("files").and_then(Value::as_array).into_iter().flatten()
            .filter_map(|f| {
                let url = f.get("downloadUrl").and_then(Value::as_str)?.to_owned();
                if url.is_empty() { return None; }
                Some(File {
                    name: f.get("name").and_then(Value::as_str).unwrap_or("download").to_owned(),
                    download_url: url,
                    size: f.get("size").and_then(Value::as_u64).unwrap_or(0),
                })
            }).collect();
        out.push(Torrent { id, name, download_percent: percent, files });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn requests_keep_keys_out_of_urls_and_debug() {
        let r = add("private-key", "magnet:?xt=urn:btih:abc");
        assert_eq!(r.path, "/seedbox/add");
        assert_eq!(r.form[0].0, "url");
        assert!(!format!("{r:?}").contains("private-key"));
        assert!(!format!("{r:?}").contains("magnet:"));
    }
    #[test]
    fn account_uses_the_v2_value_envelope() {
        let a = parse_account(&json!({"success":true,"value":{"id":42,"username":"demo","accountType":2,"premiumLeft":123}})).unwrap();
        assert_eq!(a.account_id, "42");
        assert_eq!(a.name, "demo");
        assert_eq!(a.account_type, 2);
    }
    #[test]
    fn list_keeps_direct_file_urls_and_progress() {
        let rows = parse_list(&json!({"success":true,"value":[{"id":7,"name":"Example","downloadPercent":100,"files":[{"name":"video.mkv","size":99,"downloadUrl":"https://cdn.invalid/file"}]}]})).unwrap();
        assert_eq!(rows[0].id, "7");
        assert_eq!(rows[0].download_percent, 100);
        assert_eq!(rows[0].files[0].download_url, "https://cdn.invalid/file");
    }
}
