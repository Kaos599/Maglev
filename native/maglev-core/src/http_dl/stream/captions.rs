//! Selected manifest captions use the normal bounded segment downloader. Only
//! opaque IDs and labels cross the bridge. URLs stay in the current manifest.
use super::{plan, Resolved, Segment, StreamError, StreamSpec, TrackPlan, TrackRole};
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Caption {
    pub id: String,
    pub lang: Option<String>,
    pub name: String,
    pub format: &'static str,
    #[serde(skip)]
    pub uri: String,
}

impl Caption {
    pub fn new(uri: String, lang: Option<&str>, label: Option<&str>, format: &'static str) -> Self {
        let name = label.filter(|s| !s.is_empty()).or(lang).unwrap_or(format).chars().take(80).collect();
        let id = plan::identity("sub1", &format!("{:?}", (&uri, lang, label, format)));
        Self { id, name, lang: lang.map(|s| s.chars().take(40).collect()), format, uri }
    }
}

pub fn select<'a>(tracks: &'a [Caption], spec: &StreamSpec, audio_only: bool) -> Result<&'a Caption, StreamError> {
    if audio_only || spec.audio_id.is_some() { return Err(StreamError::Unsupported); }
    tracks.iter().find(|c| c.id == spec.variant_id).ok_or(StreamError::Unsupported)
}

pub fn resolve(c: &Caption, items: Vec<Segment>, duration_sec: f64) -> Resolved {
    let role = if c.format == "ttml" { TrackRole::Ttml } else { TrackRole::Vtt };
    Resolved {
        tracks: vec![TrackPlan { role, items, fmp4: false, last_optional: false }],
        duration_sec, est_bytes: None, height: None, audio_language: None, tagged_aac_audio_only: false,
    }
}

/// WebVTT cues use the presentation timeline. Remove repeated file headers
/// between fragments. A changing MPEG clock needs a timestamp conversion,
/// so refuse that case rather than silently producing out-of-sync subtitles.
pub fn text(role: TrackRole, index: usize, data: &[u8]) -> Option<Vec<u8>> {
    let raw = std::str::from_utf8(data).ok()?.trim_start_matches('\u{feff}');
    if role == TrackRole::Ttml {
        if data.len() as u64 > crate::subtitle_cues::MAX_FILE_BYTES { return None; }
        let doc = roxmltree::Document::parse_with_options(raw, roxmltree::ParsingOptions {
            nodes_limit: 250_000, ..Default::default()
        }).ok()?;
        return (index == 0 && doc.root_element().tag_name().name() == "tt").then(|| data.to_vec());
    }
    let normalized = raw.replace("\r\n", "\n");
    let (header, cues) = normalized.split_once("\n\n").unwrap_or((&normalized, ""));
    if header.split_whitespace().next()? != "WEBVTT" { return None; }
    for line in header.lines().skip(1) {
        if let Some(map) = line.strip_prefix("X-TIMESTAMP-MAP=") {
            if !matches!(map, "LOCAL:00:00:00.000,MPEGTS:0" | "MPEGTS:0,LOCAL:00:00:00.000") {
                return None;
            }
        }
    }
    let part = if index == 0 { normalized.as_str() } else { cues };
    Some(format!("{}\n\n", part.trim_end()).into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn join_cues_without_repeating_headers_or_guessing_time_offsets() {
        let frag = b"WEBVTT\r\n\r\n00:01.000 --> 00:02.000\r\nHello";
        let first = text(TrackRole::Vtt, 0, frag).unwrap();
        let second = text(TrackRole::Vtt, 1, frag).unwrap();
        assert!(first.starts_with(b"WEBVTT\n\n"));
        assert!(second.starts_with(b"00:01."));
        assert!(text(TrackRole::Vtt, 1, b"WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:90000,LOCAL:00:00:00.000\n\n").is_none());
        assert!(text(TrackRole::Ttml, 0, b"<tt><body/></tt>").is_some());
        assert!(text(TrackRole::Ttml, 0, b"<html/>").is_none());
    }
}
