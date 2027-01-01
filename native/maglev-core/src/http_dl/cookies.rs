//! Which of the browser's cookies go with a request.
//!
//! The app reads the WebView jar and hands each cookie over with the scope it was set for (`HostCookie`). `pick_cookie` is the
//! one place that decides, for a first request, a stream piece and every redirect alike, and it goes by the whole address:
//! host, path and scheme, as a browser does (RFC 6265, 5.4). So a cookie of one host never reaches another, and one marked
//! Secure never leaves over plain http. Cookies are kept in memory only.

use reqwest::Url;
use serde::Deserialize;

use super::stream::fetch::host_in_domain;

/// Cookies of one scope, as one `Cookie` header value.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct HostCookie {
    pub host: String,
    pub cookie: String,
    /// `true`: this host alone. `false`: the site set it for its whole domain, so every host below gets it too. `None`: the
    /// caller made one whole header per host (a video-site read); the entry of the longest matching host is sent alone.
    #[serde(alias = "hostOnly")]
    pub host_only: Option<bool>,
    /// Never over plain http.
    pub secure: bool,
    /// Only for addresses at or below this path.
    pub path: Option<String>,
}

/// One whole header for a host and the hosts below it.
impl From<(&str, &str)> for HostCookie {
    fn from((host, cookie): (&str, &str)) -> Self {
        Self { host: host.to_string(), cookie: cookie.to_string(), ..Self::default() }
    }
}

impl HostCookie {
    fn domain(&self) -> String {
        self.host.trim_start_matches('.').to_ascii_lowercase()
    }

    /// True when the entry belongs to `host` (in lower case), whatever the path and scheme.
    pub(crate) fn covers_host(&self, host: &str) -> bool {
        let domain = self.domain();
        if self.host_only == Some(true) {
            !domain.is_empty() && host == domain
        } else {
            host_in_domain(host, &domain)
        }
    }

    /// RFC 6265, 5.1.4: the same path, or one below it. `/a` covers `/a/b` and not `/ab`.
    fn covers_path(&self, path: &str) -> bool {
        let Some(own) = self.path.as_deref().filter(|p| p.starts_with('/')) else { return true };
        match path.strip_prefix(own) {
            Some(rest) => rest.is_empty() || own.ends_with('/') || rest.starts_with('/'),
            None => false,
        }
    }
}

/// The `Cookie` header for a request to `url`, or none.
///
/// Every scoped entry that covers the address is sent, the longest path first. Without one, the unscoped entry of the
/// longest matching host. Without that, the link's own cookie, when `url` is on `link_host`; an https link's cookie may hold
/// Secure ones, so it stays off plain http (`link_https`). When the jar's scoped entries do name this host, they are the
/// whole answer: a cookie they keep off this path or scheme must not come back through the link's header.
pub(crate) fn pick_cookie(
    entries: &[HostCookie],
    link_cookie: Option<&str>,
    link_host: &str,
    link_https: bool,
    url: &str,
) -> Option<String> {
    if entries.is_empty() && link_cookie.is_none() {
        return None;
    }
    let url = Url::parse(url).ok()?;
    let host = url.host_str()?.to_ascii_lowercase();
    let https = url.scheme() == "https";
    let mut known = false;
    let mut scoped: Vec<&HostCookie> = Vec::new();
    let mut widest: Option<(&HostCookie, usize)> = None;
    for e in entries.iter().filter(|e| !e.cookie.is_empty() && e.covers_host(&host)) {
        if e.host_only.is_some() {
            known = true;
            if (https || !e.secure) && e.covers_path(url.path()) {
                scoped.push(e);
            }
            continue;
        }
        let len = e.domain().len();
        if widest.map_or(true, |(_, n)| len > n) {
            widest = Some((e, len));
        }
    }
    if !scoped.is_empty() {
        // A stable sort: cookies of one path keep the jar's order.
        scoped.sort_by_key(|e| std::cmp::Reverse(e.path.as_deref().map_or(0, str::len)));
        return Some(scoped.iter().map(|e| e.cookie.as_str()).collect::<Vec<_>>().join("; "));
    }
    if let Some((e, _)) = widest {
        return (https || !e.secure).then(|| e.cookie.clone());
    }
    if !known && host == link_host.to_ascii_lowercase() && (https || !link_https) {
        return link_cookie.map(str::to_string);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(host: &str, cookie: &str, host_only: bool, path: &str, secure: bool) -> HostCookie {
        HostCookie { host: host.into(), cookie: cookie.into(), host_only: Some(host_only), secure, path: Some(path.into()) }
    }

    fn pick(entries: &[HostCookie], url: &str) -> Option<String> {
        pick_cookie(entries, None, "", false, url)
    }

    #[test]
    fn a_host_only_cookie_stays_on_its_host_and_a_site_cookie_reaches_sister_hosts() {
        let jar = [entry("www.site.test", "only=1", true, "/", false), entry("site.test", "all=2", false, "/", false)];
        assert_eq!(pick(&jar, "https://www.site.test/v").as_deref(), Some("only=1; all=2"));
        assert_eq!(pick(&jar, "https://cdn.site.test/1.ts").as_deref(), Some("all=2"));
        assert_eq!(pick(&jar, "https://a.www.site.test/1.ts").as_deref(), Some("all=2"));
        assert_eq!(pick(&jar, "https://site.test/").as_deref(), Some("all=2"));
        assert_eq!(pick(&jar, "https://evilsite.test/"), None);
        assert_eq!(pick(&jar, "https://other.test/"), None);
    }

    #[test]
    fn a_secure_cookie_never_goes_over_plain_http() {
        let jar = [entry("site.test", "sid=1", false, "/", true), entry("site.test", "theme=2", false, "/", false)];
        assert_eq!(pick(&jar, "https://cdn.site.test/a").as_deref(), Some("sid=1; theme=2"));
        assert_eq!(pick(&jar, "http://cdn.site.test/a").as_deref(), Some("theme=2"));
        let whole = [HostCookie { secure: true, ..HostCookie::from(("site.test", "tok=1")) }];
        assert_eq!(pick(&whole, "https://site.test/a").as_deref(), Some("tok=1"));
        assert_eq!(pick(&whole, "http://site.test/a"), None);
    }

    #[test]
    fn a_path_covers_itself_and_what_is_below_and_the_longest_goes_first() {
        let jar = [entry("site.test", "top=1", true, "/", false), entry("site.test", "deep=2", true, "/a", false)];
        assert_eq!(pick(&jar, "https://site.test/a").as_deref(), Some("deep=2; top=1"));
        assert_eq!(pick(&jar, "https://site.test/a/b.ts").as_deref(), Some("deep=2; top=1"));
        assert_eq!(pick(&jar, "https://site.test/ab").as_deref(), Some("top=1"));
        assert_eq!(pick(&jar, "https://site.test/").as_deref(), Some("top=1"));
    }

    #[test]
    fn the_links_own_cookie_stays_on_its_host_and_off_plain_http() {
        let at = |entries: &[HostCookie], https: bool, url: &str| pick_cookie(entries, Some("sid=1"), "Page.test", https, url);
        assert_eq!(at(&[], true, "https://page.test/x").as_deref(), Some("sid=1"));
        assert_eq!(at(&[], true, "http://page.test/x"), None, "an https link's cookie went out over http");
        assert_eq!(at(&[], false, "http://page.test/x").as_deref(), Some("sid=1"));
        assert_eq!(at(&[], true, "https://www.page.test/x"), None);
        // The jar named this host and keeps its cookie off this path: the link's header must not bring it back.
        let jar = [entry("page.test", "sid=1", true, "/a", true)];
        assert_eq!(at(&jar, true, "https://page.test/a/x").as_deref(), Some("sid=1"));
        assert_eq!(at(&jar, true, "https://page.test/b"), None);
    }

    #[test]
    fn an_entry_is_read_in_both_spellings_and_an_older_one_has_no_scope() {
        let read = |s: &str| serde_json::from_str::<HostCookie>(s).unwrap();
        assert_eq!(
            read(r#"{"host":"a.test","cookie":"k=1","hostOnly":true,"path":"/v","secure":true}"#),
            entry("a.test", "k=1", true, "/v", true)
        );
        assert_eq!(
            read(r#"{"host":"a.test","cookie":"k=1","host_only":false,"path":"/","secure":false}"#),
            entry("a.test", "k=1", false, "/", false)
        );
        assert_eq!(read(r#"{"host":"a.test","cookie":"k=1"}"#), HostCookie::from(("a.test", "k=1")));
    }
}
