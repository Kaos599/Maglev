//! A small, line based reader for HLS playlists (RFC 8216). No crate: the format is a list of tags and links.
//!
//! What it refuses:
//! - `STREAM_PROTECTED`: any `#EXT-X-KEY` that is not `METHOD=NONE` or plain `METHOD=AES-128` (`SAMPLE-AES`,
//!   `SAMPLE-AES-CTR`, a `KEYFORMAT` other than `identity`, a key link that is not http(s)).
//! - `STREAM_LIVE`: a media playlist with neither `#EXT-X-ENDLIST` nor `#EXT-X-PLAYLIST-TYPE:VOD`, which says as well that
//!   nothing is added to it any more.
//!
//! A segment under `#EXT-X-GAP` has no media and is left out. It still counts for the numbers of the ones behind it.
//! - `STREAM_UNSUPPORTED`: more than 20,000 segments, no segments, an invalid `IV`, `#EXT-X-I-FRAMES-ONLY`,
//!   malformed ranges, mixed playlists or an incomplete recording (deltas or orphan parts).
//!
//! A key link is only resolved here; it is never fetched by the parser.

use super::{is_http, resolve_url, MediaPlan, SegKey, Segment, StreamError, MAX_SEGMENTS};

/// One `#EXT-X-STREAM-INF` entry of a master playlist.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Variant {
    /// Original position among the stream entries.
    pub index: usize,
    pub uri: String,
    pub bandwidth: u64,
    pub avg_bandwidth: Option<u64>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub codecs: Option<String>,
    pub audio_group: Option<String>,
    /// Advertised rendition attributes, independent of their order in the manifest.
    pub identity_attrs: Vec<(String, String)>,
}

/// One `#EXT-X-MEDIA:TYPE=AUDIO` entry.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AudioEntry {
    /// Original position among the audio entries.
    pub index: usize,
    pub group: String,
    pub name: Option<String>,
    pub lang: Option<String>,
    /// `None` when the audio is inside the video segments.
    pub uri: Option<String>,
    pub default: bool,
    /// Rendition attributes except the mutable default flag and separately resolved URI.
    pub identity_attrs: Vec<(String, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Master {
    /// A stable rendition ID is meaningful only in the presentation that declared it.
    pub presentation_url: String,
    pub variants: Vec<Variant>,
    pub audio: Vec<AudioEntry>,
    pub subtitles: Vec<super::captions::Caption>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Doc {
    Master(Master),
    Media(MediaPlan),
}

/// `KEY=value,KEY="quoted, value"` into upper-case keys and unquoted values. A comma inside quotes stays.
pub fn parse_attrs(s: &str) -> Vec<(String, String)> {
    let b: Vec<char> = s.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        while i < b.len() && (b[i] == ',' || b[i].is_whitespace()) {
            i += 1;
        }
        let ks = i;
        while i < b.len() && b[i] != '=' && b[i] != ',' {
            i += 1;
        }
        let key: String = b[ks..i].iter().collect();
        if i >= b.len() || b[i] != '=' {
            if !key.trim().is_empty() {
                out.push((key.trim().to_ascii_uppercase(), String::new()));
            }
            continue;
        }
        i += 1;
        let val: String;
        if i < b.len() && b[i] == '"' {
            i += 1;
            let vs = i;
            while i < b.len() && b[i] != '"' {
                i += 1;
            }
            val = b[vs..i].iter().collect();
            if i < b.len() {
                i += 1;
            }
        } else {
            let vs = i;
            while i < b.len() && b[i] != ',' {
                i += 1;
            }
            val = b[vs..i].iter().collect::<String>().trim().to_string();
        }
        out.push((key.trim().to_ascii_uppercase(), val));
    }
    out
}

// Attribute order is immaterial only when every name is unique: the reader uses the first duplicate.
fn identity_attrs(attrs: &[(String, String)], omit: &[&str]) -> Vec<(String, String)> {
    let mut out: Vec<_> = attrs.iter().filter(|(key, _)| !omit.contains(&key.as_str())).cloned().collect();
    let mut seen = std::collections::HashSet::new();
    if out.iter().all(|(name, _)| seen.insert(name)) {
        out.sort();
    }
    out
}

fn attr<'a>(attrs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    attrs.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str())
}

/// `0x...` of up to 32 hex digits as a 16 byte big-endian IV.
pub fn parse_iv(s: &str) -> Option<[u8; 16]> {
    let h = s.trim().strip_prefix("0x").or_else(|| s.trim().strip_prefix("0X"))?;
    if h.is_empty() || h.len() > 32 || !h.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    Some(u128::from_str_radix(h, 16).ok()?.to_be_bytes())
}

/// The IV of a segment with no `IV` attribute: its media sequence number as a 128-bit big-endian integer.
pub fn iv_from_sequence(seq: u64) -> [u8; 16] {
    (seq as u128).to_be_bytes()
}

/// `len` or `len@offset`.
fn parse_byterange(s: &str) -> Option<(u64, Option<u64>)> {
    let (length, offset) = match s.trim().split_once('@') {
        Some((l, o)) => (l.trim().parse().ok()?, Some(o.trim().parse().ok()?)),
        None => (s.trim().parse().ok()?, None),
    };
    (length > 0).then_some((length, offset))
}

#[derive(Clone, PartialEq, Eq)]
struct KeyState {
    uri: String,
    iv: Option<[u8; 16]>,
}

/// `Ok(None)` is `METHOD=NONE`.
fn parse_key(attrs: &[(String, String)], base: &str) -> Result<Option<KeyState>, StreamError> {
    match attr(attrs, "METHOD") {
        Some("NONE") => Ok(None),
        Some("AES-128") => {
            if let Some(kf) = attr(attrs, "KEYFORMAT") {
                if !kf.eq_ignore_ascii_case("identity") {
                    return Err(StreamError::Protected);
                }
            }
            let raw = attr(attrs, "URI").filter(|u| !u.trim().is_empty()).ok_or(StreamError::Unsupported)?;
            let abs = resolve_url(base, raw).ok_or(StreamError::Unsupported)?;
            if !is_http(&abs) {
                return Err(StreamError::Protected);
            }
            let iv = match attr(attrs, "IV") {
                Some(v) => Some(parse_iv(v).ok_or(StreamError::Unsupported)?),
                None => None,
            };
            Ok(Some(KeyState { uri: abs, iv }))
        }
        // SAMPLE-AES, SAMPLE-AES-CTR and anything we don't know.
        Some(_) => Err(StreamError::Protected),
        None => Err(StreamError::Unsupported),
    }
}

/// Check the file suffix independent of a signed query or fragment.
fn has_extension(url: &str, extensions: &[&str]) -> bool {
    let path = url.split(['?', '#']).next().unwrap_or("");
    path.rsplit_once('.').is_some_and(|(_, ext)| extensions.iter().any(|e| ext.eq_ignore_ascii_case(e)))
}

fn data_lines(text: &str) -> Vec<&str> {
    text.trim_start_matches('\u{feff}').lines().map(str::trim).filter(|l| !l.is_empty()).collect()
}

/// Reads a master or a media playlist. `base` is the playlist's own (final) link; every other link is resolved
/// against it.
pub fn parse(text: &str, base: &str) -> Result<Doc, StreamError> {
    let lines = data_lines(text);
    if lines.first() != Some(&"#EXTM3U") {
        return Err(StreamError::Unsupported);
    }
    let mut master = false;
    let mut media = false;
    for line in &lines[1..] {
        let tag = line.split_once(':').map_or(*line, |(name, _)| name);
        match tag {
            "#EXTM3U" => return Err(StreamError::Unsupported),
            "#EXT-X-STREAM-INF" | "#EXT-X-MEDIA" | "#EXT-X-I-FRAME-STREAM-INF" | "#EXT-X-SESSION-DATA"
            | "#EXT-X-SESSION-KEY" | "#EXT-X-CONTENT-STEERING" => master = true,
            "#EXTINF" | "#EXT-X-BYTERANGE" | "#EXT-X-DISCONTINUITY" | "#EXT-X-KEY" | "#EXT-X-MAP"
            | "#EXT-X-PROGRAM-DATE-TIME" | "#EXT-X-DATERANGE" | "#EXT-X-TARGETDURATION" | "#EXT-X-MEDIA-SEQUENCE"
            | "#EXT-X-DISCONTINUITY-SEQUENCE" | "#EXT-X-ENDLIST" | "#EXT-X-PLAYLIST-TYPE" | "#EXT-X-I-FRAMES-ONLY"
            | "#EXT-X-GAP" | "#EXT-X-SKIP" | "#EXT-X-PART" | "#EXT-X-PART-INF" | "#EXT-X-SERVER-CONTROL"
            | "#EXT-X-PRELOAD-HINT" | "#EXT-X-RENDITION-REPORT" => media = true,
            _ => {}
        }
    }
    match (master, media) {
        (true, true) => Err(StreamError::Unsupported),
        (true, false) => parse_master(&lines, base).map(Doc::Master),
        (false, _) => parse_media(&lines, base).map(Doc::Media),
    }
}

fn parse_height_token(token: &str) -> Option<u32> {
    let digit_len = token.bytes().take_while(|b| b.is_ascii_digit()).count();
    if digit_len == 0 {
        return None;
    }
    let after_p = token[digit_len..].strip_prefix(['p', 'P'])?;
    if !after_p.is_empty() {
        let fps_digits = after_p.bytes().take_while(|b| b.is_ascii_digit()).count();
        let tail = &after_p[fps_digits..];
        if !(1..=3).contains(&fps_digits) || (!tail.is_empty() && !tail.eq_ignore_ascii_case("fps")) {
            return None;
        }
    }
    let height: u32 = token[..digit_len].parse().ok()?;
    (144..=8640).contains(&height).then_some(height)
}

fn parse_name_height(name: &str) -> Option<u32> {
    let mut found = None;
    for token in name.split(|c: char| !c.is_alphanumeric()) {
        if let Some(h) = parse_height_token(token) {
            if found.is_some_and(|prev| prev != h) {
                return None;
            }
            found = Some(h);
        }
    }
    found
}

fn parse_master(lines: &[&str], base: &str) -> Result<Master, StreamError> {
    let mut variants: Vec<Variant> = Vec::new();
    let mut subtitles = Vec::new();
    let mut audio: Vec<AudioEntry> = Vec::new();
    let mut i = 0;
    while i < lines.len() {
        let l = lines[i];
        if let Some(rest) = l.strip_prefix("#EXT-X-STREAM-INF:") {
            let attrs = parse_attrs(rest);
            // Comments can intervene, but skipping another declaration would bind the wrong URI.
            let mut j = i + 1;
            while j < lines.len() && lines[j].starts_with('#') && !lines[j].starts_with("#EXT") {
                j += 1;
            }
            let raw = lines.get(j).filter(|line| !line.starts_with('#')).ok_or(StreamError::Unsupported)?;
            let uri = resolve_url(base, raw).ok_or(StreamError::Unsupported)?;
            let (mut width, mut height) = match attr(&attrs, "RESOLUTION").and_then(|r| r.split_once(['x', 'X'])) {
                Some((w, h)) => (w.trim().parse().ok(), h.trim().parse().ok()),
                None => (None, None),
            };
            if height.is_none_or(|h| h == 0) {
                if let Some(h) = attr(&attrs, "NAME").and_then(parse_name_height) {
                    if width == Some(0) {
                        width = None;
                    }
                    height = Some(h);
                }
            }
            let identity_attrs = identity_attrs(&attrs, &[]);
            variants.push(Variant {
                index: variants.len(),
                uri,
                bandwidth: attr(&attrs, "BANDWIDTH").and_then(|v| v.parse().ok()).ok_or(StreamError::Unsupported)?,
                avg_bandwidth: attr(&attrs, "AVERAGE-BANDWIDTH").and_then(|v| v.parse().ok()),
                width,
                height,
                codecs: attr(&attrs, "CODECS").map(str::to_string).filter(|c| !c.is_empty()),
                audio_group: attr(&attrs, "AUDIO").map(str::to_string),
                identity_attrs,
            });
            if variants.len() > 200 {
                return Err(StreamError::Unsupported);
            }
            i = j + 1;
            continue;
        }
        if !l.starts_with('#') || l == "#EXT-X-STREAM-INF" {
            return Err(StreamError::Unsupported);
        }
        if let Some(rest) = l.strip_prefix("#EXT-X-MEDIA:") {
            let attrs = parse_attrs(rest);
            if attr(&attrs, "TYPE") == Some("SUBTITLES") && subtitles.len() < 64 {
                if let Some(uri) = attr(&attrs, "URI").filter(|u| !u.is_empty()).and_then(|u| resolve_url(base, u)) {
                    let caption = super::captions::Caption::new(uri, attr(&attrs, "LANGUAGE"), attr(&attrs, "NAME"), "vtt");
                    if !subtitles.contains(&caption) { subtitles.push(caption); }
                }
            }
            if attr(&attrs, "TYPE") == Some("AUDIO") {
                let uri = match attr(&attrs, "URI").filter(|u| !u.is_empty()) {
                    Some(u) => Some(resolve_url(base, u).ok_or(StreamError::Unsupported)?),
                    None => None,
                };
                let identity_attrs = identity_attrs(&attrs, &["DEFAULT", "URI"]);
                audio.push(AudioEntry {
                    index: audio.len(),
                    group: attr(&attrs, "GROUP-ID").unwrap_or("").to_string(),
                    name: attr(&attrs, "NAME").map(str::to_string),
                    lang: attr(&attrs, "LANGUAGE").map(str::to_string),
                    uri,
                    default: attr(&attrs, "DEFAULT") == Some("YES"),
                    identity_attrs,
                });
            }
        }
        i += 1;
    }
    if variants.is_empty() {
        return Err(StreamError::Empty);
    }
    Ok(Master { presentation_url: base.to_owned(), variants, audio, subtitles })
}

/// Keep every byte affecting track configuration and offsets. Only equal-sized
/// top-level ISO BMFF free space between ftyp and moov can vary. Other layouts
/// (including extended sizes) still qualify when the full sections match.
pub(super) fn same_init(mut a: &[u8], mut b: &[u8]) -> bool {
    if a == b { return !a.is_empty(); }
    if a.len() != b.len() || a.get(4..8) != Some(b"ftyp") { return false; }
    let mut first = true;
    while a.len() >= 8 {
        if a[..8] != b[..8] { return false; }
        let len = u32::from_be_bytes(a[..4].try_into().unwrap()) as usize;
        if len < 8 || len > a.len() { return false; }
        match &a[4..8] {
            b"ftyp" if first && len >= 16 && a[..len] == b[..len] => {}
            b"free" => {}
            b"moov" => return len >= 16 && len == a.len() && a == b,
            _ => return false,
        }
        first = false;
        a = &a[len..];
        b = &b[len..];
    }
    false
}

fn parse_media(lines: &[&str], base: &str) -> Result<MediaPlan, StreamError> {
    let mut media_seq: u64 = 0;
    let mut key: Option<KeyState> = None;
    let mut map: Option<(String, Option<(u64, u64)>, Option<KeyState>)> = None;
    let mut pending_dur: Option<f64> = None;
    let mut seen_sequence = false;
    let mut incomplete = false;
    let mut pending_parts = false;
    let mut pending_range: Option<(u64, Option<u64>)> = None;
    // The resource and inclusive end of the previous byte range, for a range with no offset.
    let mut last_range_end: Option<(String, u64)> = None;
    let mut endlist = false;
    let mut vod = false;
    let mut duration = 0.0_f64;
    let mut segments: Vec<Segment> = Vec::new();
    // Every segment listed so far, the left out ones too: the media sequence numbers, and so the IVs, count them.
    let mut listed = 0usize;
    let mut gap = false;
    let mut gaps = Vec::new();
    let mut later_maps = Vec::new();
    // Each distinct address/range adds a bounded network read during verification.
    const MAX_LATER_MAPS: usize = 64;

    for l in lines {
        if let Some(rest) = l.strip_prefix("#EXT-X-MEDIA-SEQUENCE:") {
            if seen_sequence || !segments.is_empty() {
                return Err(StreamError::Unsupported);
            }
            seen_sequence = true;
            media_seq = rest.trim().parse().map_err(|_| StreamError::Unsupported)?;
        } else if let Some(rest) = l.strip_prefix("#EXT-X-KEY:") {
            key = parse_key(&parse_attrs(rest), base)?;
        } else if let Some(rest) = l.strip_prefix("#EXT-X-MAP:") {
            let attrs = parse_attrs(rest);
            let raw = attr(&attrs, "URI").filter(|u| !u.trim().is_empty()).ok_or(StreamError::Unsupported)?;
            let uri = resolve_url(base, raw).ok_or(StreamError::Unsupported)?;
            let range = match attr(&attrs, "BYTERANGE") {
                Some(r) => {
                    let (len, off) = parse_byterange(r).ok_or(StreamError::Unsupported)?;
                    let off = off.unwrap_or(0);
                    off.checked_add(len - 1).ok_or(StreamError::Unsupported)?;
                    Some((off, len))
                }
                None => None,
            };
            let next = (uri, range, key.clone());
            if !segments.is_empty() && map.as_ref() != Some(&next) {
                if key.is_some() || !matches!(&map, Some((_, _, None))) {
                    return Err(StreamError::ChangedInit);
                }
                let check = Segment { url: next.0, range, key: None, whole_file: false };
                // A new URI can serve the same init with or without a discontinuity.
                // Keep the first map as the output and verify every alternative.
                if !later_maps.contains(&check) {
                    if later_maps.len() >= MAX_LATER_MAPS { return Err(StreamError::ChangedInit); }
                    later_maps.push(check);
                }
                continue;
            }
            map = Some(next);
        } else if let Some(rest) = l.strip_prefix("#EXTINF:") {
            let d = rest.split(',').next().unwrap_or("").trim();
            let seconds: f64 = d.parse().map_err(|_| StreamError::Unsupported)?;
            if pending_dur.is_some() || !seconds.is_finite() || seconds < 0.0 {
                return Err(StreamError::Unsupported);
            }
            pending_dur = Some(seconds);
        } else if let Some(rest) = l.strip_prefix("#EXT-X-BYTERANGE:") {
            if pending_range.is_some() {
                return Err(StreamError::Unsupported);
            }
            pending_range = Some(parse_byterange(rest).ok_or(StreamError::Unsupported)?);
        } else if *l == "#EXT-X-GAP" && !gap {
            gap = true;
        } else if *l == "#EXT-X-GAP" || l.starts_with("#EXT-X-GAP:") || l.starts_with("#EXT-X-SKIP:") {
            // A standalone export has neither the missing segment nor the skipped playlist history.
            incomplete = true;
        } else if l.starts_with("#EXT-X-PART:") {
            pending_parts = true;
        } else if *l == "#EXT-X-DISCONTINUITY" {
            last_range_end = None;
        } else if *l == "#EXT-X-ENDLIST" && !endlist {
            endlist = true;
        } else if let Some(kind) = l.strip_prefix("#EXT-X-PLAYLIST-TYPE:") {
            vod |= kind.trim() == "VOD";
        } else if matches!(*l, "#EXT-X-I-FRAMES-ONLY" | "#EXT-X-ENDLIST" | "#EXT-X-BYTERANGE" | "#EXTINF"
            | "#EXT-X-SKIP" | "#EXT-X-PART" | "#EXT-X-MEDIA-SEQUENCE" | "#EXT-X-MAP" | "#EXT-X-KEY") {
            return Err(StreamError::Unsupported);
        } else if l.starts_with('#') {
            // Ignore comments and unrecognized extension tags.
        } else {
            if listed >= MAX_SEGMENTS {
                return Err(StreamError::Unsupported);
            }
            let url = resolve_url(base, l).ok_or(StreamError::Unsupported)?;
            let seq = media_seq.checked_add(listed as u64).ok_or(StreamError::Unsupported)?;
            listed += 1;
            let range = match pending_range.take() {
                Some((len, Some(off))) => Some((off, len)),
                Some((len, None)) => match &last_range_end {
                    Some((u, end)) if *u == url => {
                        Some((end.checked_add(1).ok_or(StreamError::Unsupported)?, len))
                    }
                    _ => return Err(StreamError::Unsupported),
                },
                None => None,
            };
            if let Some((off, len)) = range {
                let end = off.checked_add(len - 1).ok_or(StreamError::Unsupported)?;
                last_range_end = Some((url.clone(), end));
            } else {
                last_range_end = None;
            }
            if std::mem::take(&mut gap) {
                gaps.push(listed - 1);
                pending_dur.take();
                pending_parts = false;
                continue;
            }
            let seg_key = key.as_ref().map(|k| SegKey { uri: k.uri.clone(), iv: k.iv.unwrap_or_else(|| iv_from_sequence(seq)) });
            segments.push(Segment { url, range, key: seg_key, whole_file: false });
            duration += pending_dur.take().unwrap_or_default();
            // Save only the complete parent segment, never its low-latency parts a second time.
            pending_parts = false;
        }
    }
    let ended = endlist || vod;
    if !ended && (pending_parts || incomplete || gap) {
        return Err(StreamError::Live);
    }
    if pending_parts || incomplete || gap || pending_dur.is_some() || pending_range.is_some() || !duration.is_finite() {
        return Err(StreamError::Unsupported);
    }
    if segments.is_empty() {
        return Err(StreamError::Empty);
    }
    if !ended {
        return Err(StreamError::Live);
    }
    let init = match map {
        Some((url, range, k)) => {
            // RFC 8216 §4.3.2.5 requires an explicit IV for encrypted EXT-X-MAP.
            // Only media segments may fall back to the playlist sequence number.
            let seg_key = match k {
                Some(key) => Some(SegKey { uri: key.uri, iv: key.iv.ok_or(StreamError::Unsupported)? }),
                None => None,
            };
            Some(Segment { url, range, key: seg_key, whole_file: false })
        }
        None => None,
    };
    // A bare CMAF fragment lacks the track description needed to decode a saved file.
    if init.is_none() && segments.iter().any(|s| has_extension(&s.url, &["m4s", "cmfv", "cmfa"])) {
        return Err(StreamError::Unsupported);
    }
    let fmp4 = init.is_some() || has_extension(&segments[0].url, &["mp4", "m4a", "m4v", "cmf"]);
    Ok(MediaPlan { init, later_maps, segments, duration_sec: duration, fmp4, last_optional: false, gaps })
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE: &str = "https://cdn.test/v/index.m3u8";

    fn media(text: &str) -> Result<MediaPlan, StreamError> {
        match parse(text, BASE)? {
            Doc::Media(m) => Ok(m),
            Doc::Master(_) => panic!("expected a media playlist"),
        }
    }

    #[test]
    fn attributes_keep_commas_inside_quotes() {
        let a = parse_attrs("BANDWIDTH=800000,CODECS=\"avc1.4d401e,mp4a.40.2\",RESOLUTION=640x360,AUDIO=\"aud\"");
        assert_eq!(attr(&a, "BANDWIDTH"), Some("800000"));
        assert_eq!(attr(&a, "CODECS"), Some("avc1.4d401e,mp4a.40.2"));
        assert_eq!(attr(&a, "RESOLUTION"), Some("640x360"));
        assert_eq!(attr(&a, "AUDIO"), Some("aud"));
        assert_eq!(a.len(), 4);
    }

    #[test]
    fn a_video_on_demand_playlist_needs_no_end_tag() {
        let text = |kind: &str| format!("#EXTM3U\n{kind}#EXTINF:4,\na.ts\n#EXTINF:4,\nb.ts\n");
        assert_eq!(media(&text("#EXT-X-PLAYLIST-TYPE:VOD\n")).unwrap().segments.len(), 2);
        for live in ["", "#EXT-X-PLAYLIST-TYPE:EVENT\n"] {
            assert_eq!(media(&text(live)), Err(StreamError::Live), "{live}");
        }
    }

    #[test]
    fn a_gap_is_left_out_and_the_segments_behind_it_keep_their_numbers() {
        let text = "#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:7\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\"\n#EXTINF:4,\n#EXT-X-BYTERANGE:10@0\na.ts\n\
#EXTINF:4,\n#EXT-X-GAP\n#EXT-X-BYTERANGE:5\na.ts\n#EXTINF:4,\n#EXT-X-BYTERANGE:20\na.ts\n#EXT-X-ENDLIST\n";
        let m = media(text).unwrap();
        assert_eq!(m.segments.iter().map(|s| s.range).collect::<Vec<_>>(), [Some((0, 10)), Some((15, 20))]);
        assert_eq!(m.segments[1].key.as_ref().unwrap().iv, iv_from_sequence(9));
        assert_eq!((m.duration_sec, m.gaps), (8.0, vec![1]));
        assert_eq!(media("#EXTM3U\n#EXTINF:4,\n#EXT-X-GAP\na.ts\n#EXT-X-ENDLIST\n"), Err(StreamError::Empty));
    }

    #[test]
    fn master_lists_variants_and_audio_groups() {
        let text = "#EXTM3U\n\
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"aud\",NAME=\"English, main\",LANGUAGE=\"en\",DEFAULT=YES,URI=\"audio/en.m3u8\"\n\
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID=\"s\",NAME=\"x\",URI=\"s.m3u8\"\n\
#EXT-X-STREAM-INF:BANDWIDTH=2000000,AVERAGE-BANDWIDTH=1800000,RESOLUTION=1280x720,CODECS=\"avc1.64001f,mp4a.40.2\",AUDIO=\"aud\"\n\
720/index.m3u8\n\
#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=100,URI=\"iframe.m3u8\"\n\
#EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=640x360\n\
# a comment\n\
https://other.test/360.m3u8\n";
        let Doc::Master(m) = parse(text, BASE).unwrap() else { panic!("master") };
        assert_eq!(m.variants.len(), 2);
        assert_eq!(m.variants[0].uri, "https://cdn.test/v/720/index.m3u8");
        assert_eq!(m.variants[0].height, Some(720));
        assert_eq!(m.variants[0].width, Some(1280));
        assert_eq!(m.variants[0].avg_bandwidth, Some(1_800_000));
        assert_eq!(m.variants[0].audio_group.as_deref(), Some("aud"));
        assert_eq!(m.variants[1].uri, "https://other.test/360.m3u8");
        assert_eq!(m.variants[1].index, 1);
        assert_eq!(m.audio.len(), 1);
        assert_eq!(m.audio[0].name.as_deref(), Some("English, main"));
        assert_eq!(m.audio[0].uri.as_deref(), Some("https://cdn.test/v/audio/en.m3u8"));
        assert!(m.audio[0].default);
    }

    #[test]
    fn changed_map_addresses_always_need_byte_verification() {
        let text = "#EXTM3U\n#EXT-X-MAP:URI=\"a.mp4\"\n#EXTINF:2,\na.m4s\n#EXT-X-DISCONTINUITY\n#EXT-X-MAP:URI=\"b.mp4\"\n#EXTINF:2,\nb.m4s\n#EXT-X-ENDLIST";
        let checked = media(text).unwrap();
        assert_eq!(checked.later_maps.len(), 1);
        assert!(checked.later_maps[0].url.ends_with("b.mp4"));
        assert_eq!(media(&text.replace("#EXT-X-DISCONTINUITY", "")).unwrap(), checked);
        let same = text.replace("b.mp4", "a.mp4");
        let Doc::Media(plan) = parse(&same, BASE).unwrap() else { panic!("not media") };
        assert!(plan.init.unwrap().url.ends_with("a.mp4"));
        assert_eq!(plan.segments.len(), 2);
    }

    #[test]
    fn map_budget_counts_distinct_initializations_only() {
        let mut text = String::from("#EXTM3U\n#EXT-X-MAP:URI=\"first\"\nfirst.m4s\n");
        for i in 0..64 {
            text.push_str(&format!("#EXT-X-DISCONTINUITY\n#EXT-X-MAP:URI=\"same\",BYTERANGE=\"16@{}\"\n{i}.m4s\n", i * 16));
        }
        text.push_str("#EXT-X-MAP:URI=\"same\",BYTERANGE=\"16@0\"\nrepeat.m4s\n");
        let plan = media(&format!("{text}#EXT-X-ENDLIST")).unwrap();
        assert_eq!(plan.later_maps.len(), 64);
        assert_eq!(plan.segments.len(), 66);
        assert_eq!(plan.items().len(), 67);
        assert_eq!(media(&format!("{text}#EXT-X-MAP:URI=\"extra\"\nextra.m4s\n#EXT-X-ENDLIST")), Err(StreamError::ChangedInit));
    }

    #[test]
    fn changing_to_a_keyed_map_or_starting_without_an_init_is_refused() {
        let text = "#EXTM3U\n#EXT-X-MAP:URI=\"first\"\nfirst.m4s\n#EXT-X-DISCONTINUITY\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\"\n#EXT-X-MAP:URI=\"next\"\nnext.m4s\n#EXT-X-ENDLIST";
        assert_eq!(media(text), Err(StreamError::ChangedInit));
        assert_eq!(media("#EXTM3U\na.ts\n#EXT-X-MAP:URI=\"x\"\nb.m4s\n#EXT-X-ENDLIST"), Err(StreamError::ChangedInit));
    }

    #[test]
    fn map_equivalence_only_ignores_padding_in_an_intact_init() {
        let init = b"\0\0\0\x10ftypiso6abcd\0\0\0\x0cfreeaaaa\0\0\0\x10moov\0\0\0\x08mvhd";
        let mut alternate = *init;
        alternate[24..28].copy_from_slice(b"bbbb");
        assert!(same_init(init, &alternate));
        assert!(same_init(init, init));
        assert!(!same_init(&init[..28], &alternate[..28]));
        for i in 0..init.len() {
            if !(24..28).contains(&i) {
                let mut changed = *init;
                changed[i] ^= 1;
                assert!(!same_init(init, &changed), "byte {i}");
            }
            assert!(!same_init(init, &alternate[..i]));
        }
        for n in [0_u32, 1, 7, 13, u32::MAX] {
            let mut a = *init;
            let mut b = alternate;
            a[16..20].copy_from_slice(&n.to_be_bytes());
            b[16..20].copy_from_slice(&n.to_be_bytes());
            assert!(!same_init(&a, &b));
        }
    }

    #[test]
    fn bare_fragments_require_initialization_for_export_only() {
        for file in ["one.m4s", "one.CMFV?t=1", "one.cmfa#fragment", "one.ts\n#EXTINF:1,\ntwo.m4s"] {
            let text = format!("#EXTM3U\n#EXTINF:1,\n{file}");
            assert_eq!(media(&text), Err(StreamError::Live));
            assert_eq!(media(&format!("{text}\n#EXT-X-ENDLIST")), Err(StreamError::Unsupported));
        }
        let complete = media("#EXTM3U\n#EXTINF:1,\nfull.mp4?name=one.m4s\n#EXT-X-ENDLIST").unwrap();
        assert!(complete.fmp4);
    }

    #[test]
    fn media_playlist_with_map_and_endlist() {
        let text = "#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-MEDIA-SEQUENCE:10\n#EXT-X-MAP:URI=\"init.mp4\"\n\
#EXTINF:4.0,\nseg10.m4s\n#EXTINF:3.5,\nhttps://cdn2.test/seg11.m4s\n#EXT-X-ENDLIST\n";
        let m = media(text).unwrap();
        assert_eq!(m.init.as_ref().unwrap().url, "https://cdn.test/v/init.mp4");
        assert_eq!(m.segments.len(), 2);
        assert_eq!(m.segments[0].url, "https://cdn.test/v/seg10.m4s");
        assert_eq!(m.segments[1].url, "https://cdn2.test/seg11.m4s");
        assert!((m.duration_sec - 7.5).abs() < 1e-9);
        assert!(m.fmp4);
        assert_eq!(m.items().len(), 3);
        assert_eq!(m.items()[0].url, "https://cdn.test/v/init.mp4");
    }

    #[test]
    fn ts_playlist_is_not_fmp4_and_discontinuity_is_fine() {
        let text = "#EXTM3U\n#EXTINF:2,\na.ts\n#EXT-X-DISCONTINUITY\n#EXTINF:2,\nb.ts\n#EXT-X-ENDLIST";
        let m = media(text).unwrap();
        assert!(!m.fmp4);
        assert_eq!(m.segments.len(), 2);
        assert!(m.init.is_none());
    }

    #[test]
    fn byterange_with_and_without_offset() {
        let text = "#EXTM3U\n#EXT-X-MAP:URI=\"f.mp4\",BYTERANGE=\"720@0\"\n\
#EXTINF:2,\n#EXT-X-BYTERANGE:1000@720\nf.mp4\n\
#EXTINF:2,\n#EXT-X-BYTERANGE:500\nf.mp4\n#EXT-X-ENDLIST";
        let m = media(text).unwrap();
        assert_eq!(m.init.as_ref().unwrap().range, Some((0, 720)));
        assert_eq!(m.segments[0].range, Some((720, 1000)));
        assert_eq!(m.segments[1].range, Some((1720, 500)));
    }

    #[test]
    fn media_sequences_must_fit_u64() {
        let head = format!("#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:{}\n", u64::MAX);
        let one = format!("{head}a.ts\n#EXT-X-ENDLIST");
        assert_eq!(media(&one).unwrap().segments.len(), 1);
        let two = format!("{head}a.ts\nb.ts\n#EXT-X-ENDLIST");
        assert_eq!(media(&two), Err(StreamError::Unsupported));
    }

    #[test]
    fn byte_ranges_must_have_representable_inclusive_ends() {
        let max = u64::MAX;
        let one = format!("#EXTM3U\n#EXT-X-BYTERANGE:1@{max}\na.ts\n#EXT-X-ENDLIST");
        assert_eq!(media(&one).unwrap().segments[0].range, Some((max, 1)));
        for tags in [
            format!("#EXT-X-BYTERANGE:2@{max}\na.ts"),
            format!("#EXT-X-BYTERANGE:1@{max}\na.ts\n#EXT-X-BYTERANGE:1\na.ts"),
            format!("#EXT-X-MAP:URI=\"init.mp4\",BYTERANGE=\"2@{max}\"\na.m4s"),
            "#EXT-X-BYTERANGE:0@0\na.ts".to_string(),
        ] {
            assert_eq!(media(&format!("#EXTM3U\n{tags}\n#EXT-X-ENDLIST")), Err(StreamError::Unsupported));
        }
    }

    #[test]
    fn byterange_without_offset_and_no_previous_is_unsupported() {
        let text = "#EXTM3U\n#EXTINF:2,\n#EXT-X-BYTERANGE:500\nf.ts\n#EXT-X-ENDLIST";
        assert_eq!(media(text), Err(StreamError::Unsupported));
    }

    #[test]
    fn implicit_offsets_require_the_immediately_preceding_range() {
        for middle in ["a.ts", "b.ts", "#EXT-X-BYTERANGE:4@0\nb.ts"] {
            let text = format!("#EXTM3U\n#EXT-X-BYTERANGE:4@0\na.ts\n{middle}\n#EXT-X-BYTERANGE:4\na.ts\n#EXT-X-ENDLIST");
            assert_eq!(media(&text), Err(StreamError::Unsupported), "{middle}");
        }
    }

    #[test]
    fn variant_tags_cannot_steal_a_later_uri_or_mix_with_media() {
        let variant = "#EXT-X-STREAM-INF:BANDWIDTH=1";
        for tail in [
            "#EXT-X-STREAM-INF:BANDWIDTH=2",
            "#EXT-X-STREAM-INF:\nb.m3u8",
            "#EXT-X-STREAM-INF:BANDWIDTH=invalid\nb.m3u8",
            "#EXT-X-STREAM-INF:BANDWIDTH=2\n#EXT-X-STREAM-INF:BANDWIDTH=3\nb.m3u8",
            "#EXTINF:2,\na.ts",
            "#EXT-X-ENDLIST",
            "extra.m3u8",
        ] {
            let text = format!("#EXTM3U\n{variant}\na.m3u8\n{tail}");
            assert_eq!(parse(&text, BASE), Err(StreamError::Unsupported), "{tail}");
        }
    }

    #[test]
    fn incomplete_media_is_never_reported_as_a_complete_download() {
        assert_eq!(media("#EXTM3Ujunk\na.ts\n#EXT-X-ENDLIST"), Err(StreamError::Unsupported));
        assert_eq!(media("#EXTM3U\na.ts\n#EXT-X-ENDLIST-OTHER"), Err(StreamError::Live));
        for tail in [
            "#EXT-X-MAP:URI=\"\"\nb.ts",
            "#EXT-X-GAP",
            "#EXT-X-GAP:YES\nb.ts",
            "#EXT-X-SKIP:SKIPPED-SEGMENTS=4",
            "#EXT-X-PART:DURATION=1,URI=\"p1.ts\"",
            "#EXTINF:2,",
            "#EXTINF:NaN,\nb.ts",
            "#EXTINF:2,\n#EXTINF:4,\nb.ts",
            "#EXT-X-BYTERANGE:2@0",
            "#EXT-X-BYTERANGE:2@0\n#EXT-X-BYTERANGE:3@0\nb.ts",
            "#EXT-X-MEDIA-SEQUENCE:2\nb.ts",
            "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"audio\"",
            "#EXT-X-ENDLIST",
        ] {
            let text = format!("#EXTM3U\n#EXTINF:2,\na.ts\n{tail}\n#EXT-X-ENDLIST");
            assert_eq!(media(&text), Err(StreamError::Unsupported), "{tail}");
        }
    }

    #[test]
    fn complete_parent_supersedes_parts_and_live_input_remains_live() {
        let parts = "#EXTM3U\n#EXT-X-PART:DURATION=1,URI=\"p1.ts\"";
        assert_eq!(media(parts), Err(StreamError::Live));
        let complete = media(&format!("{parts}\n#EXTINF:2,\nfull.ts\n#EXT-X-ENDLIST")).unwrap();
        assert_eq!(complete.segments.len(), 1);
        assert!(complete.segments[0].url.ends_with("/full.ts"));
        assert_eq!(media("#EXTM3U\n#EXT-X-SKIP:SKIPPED-SEGMENTS=4\na.ts"), Err(StreamError::Live));
    }

    #[test]
    fn no_endlist_is_live() {
        let text = "#EXTM3U\n#EXTINF:2,\na.ts\n#EXTINF:2,\nb.ts\n";
        assert_eq!(media(text), Err(StreamError::Live));
    }

    #[test]
    fn key_method_none_is_fine() {
        let text = "#EXTM3U\n#EXT-X-KEY:METHOD=NONE\n#EXTINF:2,\na.ts\n#EXT-X-ENDLIST";
        let m = media(text).unwrap();
        assert!(m.segments[0].key.is_none());
    }

    #[test]
    fn aes128_gives_a_key_and_an_iv_per_segment() {
        let text = "#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:7\n\
#EXT-X-KEY:METHOD=AES-128,URI=\"keys/k1.bin\"\n#EXTINF:2,\na.ts\n#EXTINF:2,\nb.ts\n\
#EXT-X-KEY:METHOD=AES-128,URI=\"https://k.test/k2\",IV=0x000102030405060708090A0B0C0D0E0F\n#EXTINF:2,\nc.ts\n\
#EXT-X-KEY:METHOD=NONE\n#EXTINF:2,\nd.ts\n#EXT-X-ENDLIST";
        let m = media(text).unwrap();
        let k0 = m.segments[0].key.as_ref().unwrap();
        assert_eq!(k0.uri, "https://cdn.test/v/keys/k1.bin");
        assert_eq!(k0.iv, iv_from_sequence(7));
        assert_eq!(m.segments[1].key.as_ref().unwrap().iv, iv_from_sequence(8));
        let k2 = m.segments[2].key.as_ref().unwrap();
        assert_eq!(k2.uri, "https://k.test/k2");
        assert_eq!(k2.iv[15], 0x0f);
        assert_eq!(k2.iv[0], 0);
        assert_eq!(k2.iv[1], 1);
        assert!(m.segments[3].key.is_none());
    }

    #[test]
    fn iv_from_the_sequence_number_is_128_bit_big_endian() {
        let iv = iv_from_sequence(0x0102);
        assert_eq!(&iv[..14], &[0u8; 14]);
        assert_eq!(iv[14], 1);
        assert_eq!(iv[15], 2);
        let big = iv_from_sequence(u64::MAX);
        assert_eq!(&big[..8], &[0u8; 8]);
        assert_eq!(&big[8..], &[0xff; 8]);
    }

    #[test]
    fn iv_attribute_parsing() {
        assert_eq!(parse_iv("0x1").unwrap()[15], 1);
        assert!(parse_iv("1234").is_none());
        assert!(parse_iv("0x").is_none());
        assert!(parse_iv("0xzz").is_none());
        assert!(parse_iv(&format!("0x{}", "1".repeat(33))).is_none());
    }

    #[test]
    fn encrypted_maps_require_an_explicit_iv_regardless_of_sequence_order() {
        let seq = "#EXT-X-MEDIA-SEQUENCE:19";
        let map = "#EXT-X-KEY:METHOD=AES-128,URI=\"k\"\n#EXT-X-MAP:URI=\"i.mp4\"";
        for header in [format!("{seq}\n{map}"), format!("{map}\n{seq}")] {
            let text = format!("#EXTM3U\n{header}\n#EXTINF:2,\na.m4s\n#EXT-X-ENDLIST");
            assert_eq!(media(&text), Err(StreamError::Unsupported));
        }
    }

    #[test]
    fn encrypted_maps_keep_their_explicit_iv_and_key_across_a_later_sequence_and_key_change() {
        let text = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\",IV=0xff\n#EXT-X-MAP:URI=\"i.mp4\"\n\
#EXT-X-MEDIA-SEQUENCE:19\n#EXT-X-KEY:METHOD=AES-128,URI=\"next\"\n#EXTINF:2,\na.m4s\n#EXT-X-ENDLIST";
        let m = media(text).unwrap();
        let ik = m.init.as_ref().unwrap().key.as_ref().unwrap();
        assert_eq!(ik.uri, "https://cdn.test/v/k");
        assert_eq!(ik.iv, iv_from_sequence(255));
        assert_eq!(m.segments[0].key.as_ref().unwrap().iv, iv_from_sequence(19));
    }

    #[test]
    fn sample_aes_and_other_formats_are_protected() {
        for k in [
            "METHOD=SAMPLE-AES,URI=\"skd://x\"",
            "METHOD=SAMPLE-AES-CTR,URI=\"https://k.test/k\"",
            "METHOD=AES-128,URI=\"https://k.test/k\",KEYFORMAT=\"com.apple.streamingkeydelivery\"",
            "METHOD=AES-128,URI=\"skd://abc\"",
            "METHOD=AES-128,URI=\"data:text/plain;base64,AAAA\"",
            "METHOD=SOMETHING-NEW,URI=\"https://k.test/k\"",
        ] {
            let text = format!("#EXTM3U\n#EXT-X-KEY:{k}\n#EXTINF:2,\na.ts\n#EXT-X-ENDLIST");
            assert_eq!(media(&text), Err(StreamError::Protected), "{k}");
        }
    }

    #[test]
    fn keyformat_identity_is_allowed() {
        let text = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\",KEYFORMAT=\"identity\"\n#EXTINF:2,\na.ts\n#EXT-X-ENDLIST";
        assert!(media(text).unwrap().segments[0].key.is_some());
    }

    #[test]
    fn a_bad_iv_or_missing_uri_is_unsupported() {
        let bad_iv = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\",IV=nothex\n#EXTINF:2,\na.ts\n#EXT-X-ENDLIST";
        assert_eq!(media(bad_iv), Err(StreamError::Unsupported));
        let no_uri = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128\n#EXTINF:2,\na.ts\n#EXT-X-ENDLIST";
        assert_eq!(media(no_uri), Err(StreamError::Unsupported));
    }

    #[test]
    fn empty_and_odd_input_is_unsupported() {
        assert_eq!(media("#EXTM3U\n#EXT-X-ENDLIST"), Err(StreamError::Empty));
        assert!(parse("<html>", BASE).is_err());
        assert!(parse("#EXTM3U\n#EXT-X-I-FRAMES-ONLY\n#EXTINF:1,\na.ts\n#EXT-X-ENDLIST", BASE).is_err());
    }

    #[test]
    fn too_many_segments_are_refused() {
        let mut text = String::from("#EXTM3U\n");
        for i in 0..(MAX_SEGMENTS + 1) {
            text.push_str(&format!("#EXTINF:1,\ns{i}.ts\n"));
        }
        text.push_str("#EXT-X-ENDLIST\n");
        assert_eq!(media(&text), Err(StreamError::Unsupported));
    }
    #[test]
    fn master_falls_back_to_name_attribute_for_height() {
        let text = "#EXTM3U\n\
#EXT-X-STREAM-INF:BANDWIDTH=2500000,NAME=\"1080p\"\n1080.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=1200000,NAME=720p\n720.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=800000,NAME=\"480P HD\"\n480.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=640x360,NAME=\"999p\"\n360.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=200000,NAME=\"auto\"\nauto.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=4000000,NAME=\"1080p60\"\n1080p60.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=1800000,RESOLUTION=0x0,NAME=\"HD 720p\"\n720hd.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=600000,NAME=\"60p\"\nfps.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=600000,NAME=\"1080px\"\npx.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=600000,NAME=\"720p / 1080p\"\nambig.m3u8\n";
        let Doc::Master(m) = parse(text, BASE).unwrap() else {
            panic!("expected master playlist");
        };
        assert_eq!(m.variants.len(), 10);
        assert_eq!((m.variants[0].width, m.variants[0].height), (None, Some(1080)));
        assert_eq!((m.variants[1].width, m.variants[1].height), (None, Some(720)));
        assert_eq!((m.variants[2].width, m.variants[2].height), (None, Some(480)));
        assert_eq!((m.variants[3].width, m.variants[3].height), (Some(640), Some(360)));
        assert_eq!((m.variants[4].width, m.variants[4].height), (None, None));
        assert_eq!((m.variants[5].width, m.variants[5].height), (None, Some(1080)));
        assert_eq!((m.variants[6].width, m.variants[6].height), (None, Some(720)));
        assert_eq!((m.variants[7].width, m.variants[7].height), (None, None));
        assert_eq!((m.variants[8].width, m.variants[8].height), (None, None));
        assert_eq!((m.variants[9].width, m.variants[9].height), (None, None));
    }
}
