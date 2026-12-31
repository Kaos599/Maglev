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
    #[serde(skip)]
    segments: Vec<Segment>,
}

impl Caption {
    pub(super) fn segmented(items: Vec<Segment>, lang: Option<&str>, label: Option<&str>) -> Self {
        let mut caption = Self::new(String::new(), lang, label, "vtt");
        caption.id = plan::identity("sub1", &format!("vtt:{:?}", (&items, lang, label)));
        caption.segments = items;
        caption
    }

    pub(super) fn dash_items(&self) -> Vec<Segment> {
        if self.segments.is_empty() { vec![Segment::plain(self.uri.clone())] } else { self.segments.clone() }
    }

    pub fn new(uri: String, lang: Option<&str>, label: Option<&str>, format: &'static str) -> Self {
        let name = label.filter(|s| !s.is_empty()).or(lang).unwrap_or(format).chars().take(80).collect();
        let id = plan::identity("sub1", &format!("{:?}", (&uri, lang, label, format)));
        Self { id, name, lang: lang.map(|s| s.chars().take(40).collect()), format, uri, segments: Vec::new() }
    }
}

pub fn select<'a>(tracks: &'a [Caption], spec: &StreamSpec, audio_only: bool) -> Result<&'a Caption, StreamError> {
    if audio_only || spec.audio_id.is_some() { return Err(StreamError::Unsupported); }
    tracks.iter().find(|c| c.id == spec.variant_id).ok_or(StreamError::Unsupported)
}

pub fn resolve(c: &Caption, items: Vec<Segment>, duration_sec: f64) -> Resolved {
    let role = if c.format == "ttml" { TrackRole::Ttml } else { TrackRole::Vtt };
    Resolved {
        tracks: vec![TrackPlan { smooth: None, init_items: 0, role, items, fmp4: false }],
        duration_sec, est_bytes: None, height: None, audio_language: None, tagged_aac_audio_only: false,
    }
}

/// WebVTT clocks have a millisecond fraction. Parsing them strictly matters
/// when converting a fragment because guessing a field shifts every cue.
fn millis(s: &str) -> Option<i64> {
    fn number(s: &str) -> Option<i64> {
        if !s.bytes().all(|v| v.is_ascii_digit()) { return None; }
        s.parse().ok()
    }
    let (time, ms) = s.split_once('.')?;
    let (prefix, sec) = time.rsplit_once(':')?;
    let (hours, mins) = prefix.split_once(':').unwrap_or(("00", prefix));
    if hours.len() < 2 || mins.len() != 2 || sec.len() != 2 || ms.len() != 3 { return None; }
    let (mins, sec) = (number(mins)?, number(sec)?);
    if mins >= 60 || sec >= 60 { return None; }
    number(hours)?.checked_mul(3_600_000)?.checked_add(mins * 60_000 + sec * 1000 + number(ms)?)
}

const PTS_WRAP: i64 = 1 << 33;

/// RFC 8216 section 3.5 maps a local cue clock to the 90 kHz presentation clock.
fn offset_ticks(map: &str) -> Option<i64> {
    let (a, b) = map.split_once(',')?;
    let (local, pts) = if a.starts_with("LOCAL:") { (a, b) } else { (b, a) };
    let local = millis(local.strip_prefix("LOCAL:")?)?;
    let pts = pts.strip_prefix("MPEGTS:")?;
    if !pts.bytes().all(|v| v.is_ascii_digit()) { return None; }
    let ticks = pts.parse::<i64>().ok()?;
    if ticks >= PTS_WRAP { return None; }
    ticks.checked_sub(local.checked_mul(90)?)
}

/// Each fragment must produce the same bytes on a retry or resume. Without
/// a reference clock from adjacent media, a wrap cannot be unambiguously placed.
fn shifted(s: &str, offset: i64) -> Option<String> {
    let ticks = millis(s)?.checked_mul(90)?.checked_add(offset)?;
    if !(0..PTS_WRAP).contains(&ticks) { return None; }
    let ms = (ticks + 45) / 90;
    Some(format!("{:02}:{:02}:{:02}.{:03}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000))
}

/// Inline word timestamps share the clock of their cue. Preserve all other markup.
fn shift_line(out: &mut String, line: &str, offset: i64) -> Option<()> {
    if let Some((start, tail)) = line.split_once("-->") {
        let tail = tail.trim_start();
        let end = tail.split_whitespace().next()?;
        if millis(start.trim())? >= millis(end)? { return None; }
        out.push_str(&shifted(start.trim(), offset)?);
        out.push_str(" --> ");
        out.push_str(&shifted(end, offset)?);
        out.push_str(&tail[end.len()..]);
    } else {
        let mut rest = line;
        while let Some((before, after)) = rest.split_once('<') {
            out.push_str(before);
            out.push('<');
            rest = after;
            if after.as_bytes().first().is_some_and(u8::is_ascii_digit) {
                let (word, tail) = after.split_once('>')?;
                out.push_str(&shifted(word, offset)?);
                out.push('>');
                rest = tail;
            }
        }
        out.push_str(rest);
    }
    Some(())
}

/// Join WebVTT fragments on the declared timeline with a single header.
pub fn text(role: TrackRole, index: usize, data: &[u8]) -> Option<Vec<u8>> {
    if data.len() as u64 > crate::subtitle_cues::MAX_FILE_BYTES { return None; }
    let raw = std::str::from_utf8(data).ok()?.trim_start_matches('\u{feff}');
    if role == TrackRole::Ttml {
        let doc = roxmltree::Document::parse_with_options(raw, roxmltree::ParsingOptions {
            nodes_limit: 250_000, ..Default::default()
        }).ok()?;
        return (index == 0 && doc.root_element().tag_name().name() == "tt").then(|| data.to_vec());
    }
    let normalized = raw.replace("\r\n", "\n");
    let (header, cues) = normalized.split_once("\n\n").unwrap_or((&normalized, ""));
    if header.split_whitespace().next()? != "WEBVTT" { return None; }
    let mut out = String::new();
    let mut offset = None;
    for line in header.lines() {
        if let Some(map) = line.strip_prefix("X-TIMESTAMP-MAP=") {
            if offset.is_some() { return None; }
            offset = Some(offset_ticks(map)?);
            // Keep previously accepted identity maps byte-stable for resume.
            if offset != Some(0) { continue; }
        }
        if index == 0 {
            out.push_str(line);
            out.push('\n');
        }
    }
    if index == 0 { out.push('\n'); }
    if let Some(delta) = offset.filter(|v| *v != 0) {
        for block in cues.split("\n\n") {
            let metadata = matches!(block.split_whitespace().next(), Some("NOTE"))
                || (matches!(block.lines().next(), Some("STYLE" | "REGION")) && !block.contains("-->"));
            for line in block.lines() {
                if metadata { out.push_str(line); } else { shift_line(&mut out, line, delta)?; }
                out.push('\n');
                if out.len() as u64 > crate::subtitle_cues::MAX_FILE_BYTES { return None; }
            }
            out.push('\n');
        }
    } else {
        out.push_str(cues);
    }
    out.truncate(out.trim_end().len());
    out.push_str("\n\n");
    Some(out.into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn join_cues_without_repeating_headers() {
        let frag = b"WEBVTT\r\n\r\n00:01.000 --> 00:02.000\r\nHello";
        let first = text(TrackRole::Vtt, 0, frag).unwrap();
        let second = text(TrackRole::Vtt, 1, frag).unwrap();
        assert!(first.starts_with(b"WEBVTT\n\n"));
        assert!(second.starts_with(b"00:01."));
        assert_eq!(text(TrackRole::Vtt, 1, b"WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:90000,LOCAL:00:00:00.000\n\n").unwrap(), b"\n\n");
        assert!(text(TrackRole::Ttml, 0, b"<tt><body/></tt>").is_some());
        assert!(text(TrackRole::Ttml, 0, b"<html/>").is_none());
    }

    #[test]
    fn identity_map_retains_saved_bytes_and_mapped_notes_stay_literal() {
        let old = b"WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:0,LOCAL:00:00:00.000\n\n00:01.000 --> 00:02.000\nHi\n\n";
        assert_eq!(text(TrackRole::Vtt, 0, old).unwrap(), old);
        let note = b"WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:90000,LOCAL:00:00:00.000\n\nNOTE sample\n<00:00.000>\n\nSTYLE\n00:01.000 --> 00:02.000\nHi\n\n";
        assert_eq!(text(TrackRole::Vtt, 1, note).unwrap(),
            b"NOTE sample\n<00:00.000>\n\nSTYLE\n00:00:02.000 --> 00:00:03.000\nHi\n\n");
    }

    #[test]
    fn mapped_fragments_retime_cues_settings_and_word_tags() {
        let a = b"WEBVTT test\r\nX-TIMESTAMP-MAP=LOCAL:00:00:01.000,MPEGTS:270000\r\n\r\n1\r\n00:01.500 --> 00:02.500 align:start\r\nA <00:01.750><b>word</b>";
        let b = b"WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:450000,LOCAL:00:00:09.000\n\n00:09.000 --> 00:10.000\nB";
        assert_eq!(text(TrackRole::Vtt, 0, a).unwrap(),
            b"WEBVTT test\n\n1\n00:00:03.500 --> 00:00:04.500 align:start\nA <00:00:03.750><b>word</b>\n\n");
        assert_eq!(text(TrackRole::Vtt, 1, b).unwrap(), b"00:00:05.000 --> 00:00:06.000\nB\n\n");
    }

    #[test]
    fn reject_ambiguous_clocks_and_invalid_cue_times() {
        for map in [
            "LOCAL:00:00:00.000,MPEGTS:8589934592",
            "LOCAL:00:00:00.000,MPEGTS:8589934591",
            "LOCAL:00:60:00.000,MPEGTS:0",
            "LOCAL:18446744073709551615:00:00.000,MPEGTS:0",
            "LOCAL:00:00:01.000,MPEGTS:0",
            "MPEGTS:90,MPEGTS:0",
            "LOCAL:00:00:00.000,MPEGTS:0\nX-TIMESTAMP-MAP=MPEGTS:90000,LOCAL:00:00:00.000",
        ] {
            let input = format!("WEBVTT\nX-TIMESTAMP-MAP={map}\n\n00:00.100 --> 00:00.500\nword");
            assert!(text(TrackRole::Vtt, 1, input.as_bytes()).is_none(), "{map}");
        }
    }
}
