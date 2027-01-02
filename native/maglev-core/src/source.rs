//! Validation and normalisation of torrent sources (magnet URI, `.torrent` URL, `.torrent` file path).
//!
//! This is deliberately independent of librqbit so duplicate detection and `INVALID_SOURCE`
//! decisions are testable without a session.

use crate::error::{EngineError, ErrorCode};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Source {
    Magnet(MagnetInfo),
    Url(String),
    File(String),
}

/// Where a source may look for peers. `Private` keeps to its own tracker, whatever the metadata says. `Unclassified`
/// comes from an indexer that omits privacy: it is looked up like any magnet, and only sharing and cloud services wait
/// until the torrent's own private flag is known.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Discovery {
    Normal,
    Unclassified,
    Private,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MagnetInfo {
    /// 40 character lower case hex, whatever form the link used.
    pub info_hash: String,
    /// What the indexer said about privacy, if the link came from one.
    pub discovery: Discovery,
    /// The `dn` display name, percent-decoded.
    pub name: Option<String>,
    /// The `tr` announce URLs, percent-decoded, in link order.
    pub trackers: Vec<String>,
    /// The `xs` exact sources (BEP 9): https links to the `.torrent`, percent-decoded, in link order.
    /// Anything else (`http`, `urn:`, a local address) is dropped here, so a caller never has to re-check.
    pub exact_sources: Vec<String>,
    /// The `ws` web seeds (BEP 19): https links, percent-decoded, in link order, local addresses dropped.
    pub web_seeds: Vec<String>,
}

/// At most this many `xs` / `ws` links are kept from one magnet; a link can carry hundreds.
pub const MAX_MAGNET_LINKS: usize = 8;

/// A link a magnet may make the engine fetch: https, a host, and nowhere on the local network. A link in a pasted
/// magnet is untrusted, so it must never reach a router page or a device at home.
pub fn is_fetchable_https(url: &str) -> bool {
    is_public_torrent_url(url, false)
}

fn is_public_torrent_url(url: &str, allow_http: bool) -> bool {
    let lower = url.to_ascii_lowercase();
    let Some(rest) = lower.strip_prefix("https://").or_else(|| {
        if allow_http { lower.strip_prefix("http://") } else { None }
    }) else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    // Credentials in the link are not allowed; `user@host` also hides which host is really used.
    if authority.is_empty() || authority.contains('@') {
        return false;
    }
    let host = if authority.starts_with('[') {
        authority.split(']').next().unwrap_or("")
    } else {
        authority.split(':').next().unwrap_or("")
    };
    !host.trim_start_matches('[').is_empty() && !crate::http_dl::rules::is_non_public_host(host)
        && reqwest::Url::parse(url).is_ok_and(|parsed| {
            parsed.host_str().is_some_and(|h| !crate::http_dl::rules::is_non_public_host(h))
        })
}

fn invalid(msg: &str) -> EngineError {
    EngineError::new(ErrorCode::InvalidSource, msg)
}

pub fn parse_source(raw: &str) -> Result<Source, EngineError> {
    let s = raw.trim();
    if s.is_empty() {
        return Err(invalid("Paste a magnet link, a web address or pick a .torrent file"));
    }
    let lower = s.to_ascii_lowercase();
    if lower.starts_with("magnet:") {
        return parse_magnet(s).map(Source::Magnet);
    }
    if lower.starts_with("http://") || lower.starts_with("https://") {
        let after = &s[s.find("://").map(|i| i + 3).unwrap_or(0)..];
        if after.is_empty() || after.starts_with('/') {
            return Err(invalid("That web address isn't complete"));
        }
        return Ok(Source::Url(s.to_string()));
    }
    // A bare info hash is accepted as a magnet.
    if is_hex40(s) {
        return Ok(Source::Magnet(MagnetInfo {
            info_hash: s.to_ascii_lowercase(),
            discovery: Discovery::Normal,
            name: None,
            trackers: Vec::new(),
            exact_sources: Vec::new(),
            web_seeds: Vec::new(),
        }));
    }
    if s.starts_with('/') {
        return Ok(Source::File(s.to_string()));
    }
    Err(invalid(
        "That isn't a magnet link, a web address or a .torrent file",
    ))
}

/// Android localizes user-entered torrent URLs before entering Rust. Any
/// remaining remote source must use a public destination.
pub fn check_supported(src: &Source) -> Result<(), EngineError> {
    if let Source::Url(url) = src {
        if !is_public_torrent_url(url, true) {
            return Err(invalid("Use a public torrent link or open the .torrent file."));
        }
    }
    Ok(())
}

fn is_hex40(s: &str) -> bool {
    s.len() == 40 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Check the local restriction before a service can receive even the info hash. A magnet carries it in its query, a
/// private result's .torrent link after the `#`.
pub fn restricted_magnet(raw: &str) -> bool {
    let raw = raw.trim();
    let magnet = raw.get(..7).is_some_and(|scheme| scheme.eq_ignore_ascii_case("magnet:"));
    raw.split_once(if magnet { '?' } else { '#' })
        .is_some_and(|(_, fields)| discovery_policy(fields) != Discovery::Normal)
}

fn discovery_policy(query: &str) -> Discovery {
    if query.split('&').any(|pair| pair == "x.maglev.private=1") {
        Discovery::Private
    } else if query.split('&').any(|pair| pair == "x.maglev.private=unknown") {
        Discovery::Unclassified
    } else {
        Discovery::Normal
    }
}

fn parse_magnet(s: &str) -> Result<MagnetInfo, EngineError> {
    let query = match s.split_once('?') {
        Some((_, q)) => q,
        None => return Err(invalid("This magnet link has no info hash")),
    };
    let discovery = discovery_policy(query);
    // Search constructs exactly these three fields for a private result. Reject ambiguous sources before either
    // parser can select a different tracker or fetch metadata from an extra URL.
    if discovery == Discovery::Private && (query.contains('#') || query.split('&').count() != 3 ||
        !query.split('&').any(|pair| pair.starts_with("xt=urn:btih:")) ||
        !query.split('&').any(|pair| pair.starts_with("tr="))) {
        return Err(invalid("This private link isn't complete. Try the indexer again."));
    }
    let mut info_hash: Option<String> = None;
    let mut saw_v2_only = false;
    let mut name: Option<String> = None;
    let mut trackers: Vec<String> = Vec::new();
    let mut exact_sources: Vec<String> = Vec::new();
    let mut web_seeds: Vec<String> = Vec::new();
    for pair in query.split('&') {
        let (k, v) = match pair.split_once('=') {
            Some(kv) => kv,
            None => continue,
        };
        let key = k.to_ascii_lowercase();
        if key == "xt" || key.starts_with("xt.") {
            let value = percent_decode(v);
            let lv = value.to_ascii_lowercase();
            if let Some(h) = lv.strip_prefix("urn:btih:") {
                let hash = normalize_btih(h).ok_or_else(|| {
                    invalid("This magnet link has an info hash that isn't valid")
                })?;
                if info_hash.is_none() {
                    info_hash = Some(hash);
                }
            } else if lv.starts_with("urn:btmh:") {
                saw_v2_only = true;
            }
        } else if key == "dn" && !v.is_empty() && name.is_none() {
            name = Some(percent_decode(v));
        } else if (key == "tr" || key.starts_with("tr.")) && !v.is_empty() {
            trackers.push(percent_decode(v));
        } else if (key == "xs" || key.starts_with("xs.")) && exact_sources.len() < MAX_MAGNET_LINKS {
            let link = percent_decode(v);
            if is_fetchable_https(&link) && !exact_sources.contains(&link) {
                exact_sources.push(link);
            }
        } else if (key == "ws" || key.starts_with("ws.")) && web_seeds.len() < MAX_MAGNET_LINKS {
            let link = percent_decode(v);
            if is_fetchable_https(&link) && !web_seeds.contains(&link) {
                web_seeds.push(link);
            }
        }
    }
    if discovery == Discovery::Private && !trackers.first().is_some_and(|tr| crate::trackers::validate_tracker_url(tr).is_ok()) {
        return Err(invalid("This private link has no valid tracker. Try the indexer again."));
    }
    match info_hash {
        Some(info_hash) => Ok(MagnetInfo { info_hash, discovery, name, trackers, exact_sources, web_seeds }),
        None if saw_v2_only => Err(invalid(
            "This magnet link only has a BitTorrent v2 hash, which isn't supported yet",
        )),
        None => Err(invalid("This magnet link has no info hash")),
    }
}

/// Accepts a 40 character hex or a 32 character base32 info hash and returns lower case hex.
pub fn normalize_btih(h: &str) -> Option<String> {
    let h = h.trim();
    if is_hex40(h) {
        return Some(h.to_ascii_lowercase());
    }
    if h.len() == 32 {
        let bytes = base32_decode(h)?;
        if bytes.len() == 20 {
            let mut out = String::with_capacity(40);
            for b in bytes {
                out.push_str(&format!("{b:02x}"));
            }
            return Some(out);
        }
    }
    None
}

/// RFC 4648 base32, no padding, case insensitive.
fn base32_decode(s: &str) -> Option<Vec<u8>> {
    let mut out = Vec::with_capacity(s.len() * 5 / 8);
    let mut buffer: u32 = 0;
    let mut bits: u32 = 0;
    for c in s.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a',
            b'2'..=b'7' => c - b'2' + 26,
            _ => return None,
        } as u32;
        buffer = (buffer << 5) | v;
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            out.push(((buffer >> bits) & 0xFF) as u8);
            buffer &= (1 << bits) - 1;
        }
    }
    Some(out)
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
                match hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                    Some(b) => {
                        out.push(b);
                        i += 3;
                    }
                    None => {
                        out.push(b'%');
                        i += 1;
                    }
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn private_discovery_survives_reparse_and_rejects_fallbacks() {
        let base = "magnet:?xt=urn:btih:1111111111111111111111111111111111111111";
        let tracker = "&tr=https%3A%2F%2Ftracker.example%2Fa";
        let marked = format!("{base}{tracker}&x.maglev.private=1");
        let pending: String = serde_json::from_str(&serde_json::to_string(&marked).unwrap()).unwrap();
        for raw in [&marked, &pending] {
            let Source::Magnet(m) = parse_source(raw).unwrap() else { panic!() };
            assert_eq!(m.discovery, Discovery::Private);
            assert_eq!(m.trackers, ["https://tracker.example/a"]);
        }
        let unclassified = marked.replace("private=1", "private=unknown");
        let Source::Magnet(unknown) = parse_source(&unclassified).unwrap() else { panic!() };
        assert_eq!(unknown.discovery, Discovery::Unclassified);
        // An indexer that says nothing about privacy must not lose what it supplied.
        let several = format!("{base}&dn=Example{tracker}{}&xs=https%3A%2F%2Findexer.example%2Fa&x.maglev.private=unknown", tracker.replace("%2Fa", "%2Fb"));
        let Source::Magnet(unknown) = parse_source(&several).unwrap() else { panic!() };
        assert_eq!(unknown.trackers, ["https://tracker.example/a", "https://tracker.example/b"]);
        assert_eq!(unknown.exact_sources, ["https://indexer.example/a"]);
        assert!(parse_source(&format!("{base}&dn=Example&x.maglev.private=unknown")).is_ok());
        let Source::Magnet(public) = parse_source(&format!("{base}{tracker}")).unwrap() else { panic!() };
        assert_eq!(public.discovery, Discovery::Normal);
        assert!(parse_source(&format!("{base}&x.maglev.private=1")).is_err());
        assert!(parse_source(&marked.replace(tracker, "&tr=bad")).is_err());
        assert!(parse_source(&marked.replace(tracker, "&tr=")).is_err());
        for extra in [tracker, "&xs=https://extra.example/a", "&ws=https://extra.example/b"] {
            assert!(parse_source(&format!("{marked}{extra}")).is_err());
        }
        // A private result's .torrent link carries the mark after its "#"; a site's own query cannot stand in for it.
        assert!(restricted_magnet("https://indexer.example/dl?id=1#x.maglev.private=1&xt=urn:btih:1"));
        assert!(!restricted_magnet("https://indexer.example/dl?x.maglev.private=1"));
        assert!(restricted_magnet(&unclassified) && !restricted_magnet(base));
    }


    const HEX: &str = "0123456789abcdef0123456789abcdef01234567";

    #[test]
    fn magnet_collects_tracker_urls() {
        let src = format!(
            "magnet:?xt=urn:btih:{HEX}&tr=udp%3A%2F%2Ft.example.com%3A1%2Fannounce&tr=http%3A%2F%2Fa.example.com%2Fannounce&tr="
        );
        match parse_source(&src).unwrap() {
            Source::Magnet(m) => assert_eq!(
                m.trackers,
                vec![
                    "udp://t.example.com:1/announce".to_string(),
                    "http://a.example.com/announce".to_string()
                ]
            ),
            _ => panic!("expected a magnet"),
        }
    }

    #[test]
    fn magnet_keeps_only_public_https_exact_sources_and_web_seeds() {
        let src = format!(
            "magnet:?xt=urn:btih:{HEX}\
             &xs=https%3A%2F%2Farchive.org%2Fdownload%2Fx%2Fx_archive.torrent\
             &xs=http%3A%2F%2Fexample.com%2Fa.torrent\
             &xs=https%3A%2F%2F192.168.1.1%2Fa.torrent\
             &xs=https%3A%2F%2Flocalhost%2Fa.torrent\
             &xs=https%3A%2F%2Fuser%40example.com%2Fa.torrent\
             &xs=urn%3Abtih%3A{HEX}\
             &ws=https%3A%2F%2Farchive.org%2Fdownload%2F\
             &ws=https%3A%2F%2F[::1]%2F\
             &ws=https%3A%2F%2Farchive.org%2Fdownload%2F"
        );
        match parse_source(&src).unwrap() {
            Source::Magnet(m) => {
                assert_eq!(m.exact_sources, vec!["https://archive.org/download/x/x_archive.torrent".to_string()]);
                assert_eq!(m.web_seeds, vec!["https://archive.org/download/".to_string()]);
            }
            _ => panic!("expected a magnet"),
        }
    }

    #[test]
    fn fetchable_links_are_public_https_only() {
        assert!(is_fetchable_https("https://example.com:8443/a.torrent"));
        assert!(is_fetchable_https("HTTPS://Example.com/a"));
        assert!(!is_fetchable_https("http://example.com/a"));
        assert!(!is_fetchable_https("https://"));
        assert!(!is_fetchable_https("https://10.0.0.2/a"));
        assert!(!is_fetchable_https("https://[fd00::1]/a"));
        assert!(!is_fetchable_https("https://nas/a"));
        assert!(!is_fetchable_https("https://router.local/a"));
        assert!(!is_fetchable_https("https://a@example.com/a"));
    }

    #[test]
    fn magnet_without_btih_is_invalid_source() {
        let e = parse_source("magnet:?dn=x").unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidSource);
        let e = parse_source("magnet:").unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidSource);
        let e = parse_source("magnet:?xt=urn:btih:nothex&dn=x").unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidSource);
    }

    #[test]
    fn hex_magnet_is_lowercased() {
        let s = parse_source(&format!(
            "magnet:?xt=urn:btih:{}&dn=My+Movie%20%282024%29&tr=udp%3A%2F%2Ft.example%3A1",
            HEX.to_ascii_uppercase()
        ))
        .unwrap();
        match s {
            Source::Magnet(m) => {
                assert_eq!(m.info_hash, HEX);
                assert_eq!(m.name.as_deref(), Some("My Movie (2024)"));
            }
            _ => panic!("expected magnet"),
        }
    }

    #[test]
    fn base32_btih_normalizes_to_hex_for_duplicate_detection() {
        let zeros = "A".repeat(32);
        let ones = "7".repeat(32);
        let one = format!("{}B", "A".repeat(31));
        assert_eq!(normalize_btih(&zeros).unwrap(), "0".repeat(40));
        assert_eq!(normalize_btih(&ones).unwrap(), "f".repeat(40));
        assert_eq!(normalize_btih(&one).unwrap(), format!("{}1", "0".repeat(39)));
        assert_eq!(normalize_btih(&one.to_ascii_lowercase()), normalize_btih(&one));
        // The same torrent in both spellings produces the same key.
        let a = parse_source(&format!("magnet:?xt=urn:btih:{zeros}")).unwrap();
        let b = parse_source(&format!("magnet:?xt=urn:btih:{}", "0".repeat(40))).unwrap();
        assert_eq!(a, b);
        assert!(normalize_btih("short").is_none());
        assert!(normalize_btih(&"1".repeat(32)).is_none());
    }

    #[test]
    fn v2_only_magnet_is_rejected_with_a_clear_message() {
        let e = parse_source(&format!("magnet:?xt=urn:btmh:1220{}", "a".repeat(64))).unwrap_err();
        assert_eq!(e.code, ErrorCode::InvalidSource);
        assert!(e.message.contains("v2"));
    }

    #[test]
    fn urls_files_and_bare_hashes() {
        assert!(matches!(
            parse_source("https://example.org/a.torrent").unwrap(),
            Source::Url(_)
        ));
        assert!(matches!(
            parse_source("/storage/emulated/0/Download/a.torrent").unwrap(),
            Source::File(_)
        ));
        match parse_source(&HEX.to_ascii_uppercase()).unwrap() {
            Source::Magnet(m) => assert_eq!(m.info_hash, HEX),
            _ => panic!(),
        }
        for bad in ["", "   ", "ftp://x/y.torrent", "relative/path.torrent", "https://", "hello"] {
            assert_eq!(parse_source(bad).unwrap_err().code, ErrorCode::InvalidSource, "{bad}");
        }
    }

    #[test]
    fn native_torrent_urls_require_public_hosts() {
        assert!(check_supported(&parse_source("https://example.org/a.torrent").unwrap()).is_ok());
        assert!(check_supported(&parse_source("http://example.org/a.torrent").unwrap()).is_ok());
        for url in ["http://127.0.0.1/a.torrent", "https://127.0.0.1/a.torrent", "https://[::1]/a.torrent"] {
            assert!(check_supported(&parse_source(url).unwrap()).is_err());
        }
        assert!(check_supported(&parse_source(&format!("magnet:?xt=urn:btih:{}", "a".repeat(40))).unwrap()).is_ok());
    }

    #[test]
    fn percent_decoding_handles_edges() {
        assert_eq!(percent_decode("a%20b+c"), "a b c");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz"), "%zz");
        assert_eq!(percent_decode("%41"), "A");
    }
}
