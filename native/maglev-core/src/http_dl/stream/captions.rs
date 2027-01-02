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
        tracks: vec![TrackPlan { smooth: None, init_items: 0, role, items, fmp4: false, last_optional: false, gaps: vec![] }],
        duration_sec, est_bytes: None, height: None, audio_language: None, tagged_aac_audio_only: false,
    }
}

/// A TTML file as it is saved, and a WebVTT part as Maglev saved it up to 1.8: without the file header that every part
/// repeats, and only on a clock that starts at zero. `part` writes the WebVTT of today; a part saved by an older
/// version is still compared with this.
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

/// How much of the saved captions `part` is given: the file header, and the cues a later part may repeat.
const HEAD_BYTES: u64 = 4 * 1024;
const TAIL_BYTES: u64 = 64 * 1024;

/// The start and the end of what a caption file held when it was `len` long.
pub fn saved_ends(file: &std::fs::File, len: u64) -> std::io::Result<(Vec<u8>, Vec<u8>)> {
    use std::os::unix::fs::FileExt;
    let read = |from: u64, n: u64| {
        let mut bytes = vec![0u8; n as usize];
        file.read_exact_at(&mut bytes, from).map(|()| bytes)
    };
    let tail = len.min(TAIL_BYTES);
    Ok((read(0, len.min(HEAD_BYTES))?, read(len - tail, tail)?))
}

/// What the cue times of a part are counted from (`X-TIMESTAMP-MAP`): this local time is that tick of the video's clock.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Clock {
    local_ms: i64,
    ticks: i64,
}

/// The video's clock counts 90,000 a second in 33 bits, and starts again at zero after 26 hours.
const CLOCK_WRAP: i64 = 1 << 33;

impl Clock {
    /// `Ok(None)` when the header names none, `Err` when it can't be read.
    fn of(header: &str) -> Result<Option<Clock>, ()> {
        let Some(map) = header.lines().skip(1).find_map(|l| l.trim().strip_prefix("X-TIMESTAMP-MAP=")) else { return Ok(None) };
        let (mut local, mut ticks) = (None, None);
        for field in map.split(',').map(str::trim) {
            if let Some(time) = field.strip_prefix("LOCAL:") {
                local = time_ms(time);
            } else if let Some(n) = field.strip_prefix("MPEGTS:") {
                ticks = n.parse::<i64>().ok().filter(|n| (0..CLOCK_WRAP).contains(n));
            }
        }
        Ok(Some(Clock { local_ms: local.ok_or(())?, ticks: ticks.ok_or(())? }))
    }

    /// How much later the same local time is here than in a part that counts from `first`.
    fn after(self, first: Clock) -> i64 {
        let half = CLOCK_WRAP / 2;
        let ticks = (self.ticks - first.ticks + half).rem_euclid(CLOCK_WRAP) - half;
        (ticks as f64 / 90.0).round() as i64 - self.local_ms + first.local_ms
    }
}

/// `hh:mm:ss.mmm` or `mm:ss.mmm`.
fn time_ms(text: &str) -> Option<i64> {
    let (clock, ms) = text.trim().split_once('.')?;
    let number = |s: &str| s.bytes().all(|b| b.is_ascii_digit()).then(|| s.parse::<u32>().ok().map(i64::from)).flatten();
    let fields = clock.split(':').map(number).collect::<Option<Vec<i64>>>()?;
    if ms.len() != 3 || !(2..=3).contains(&fields.len()) { return None; }
    Some(fields.iter().fold(0, |sum, n| sum * 60 + n) * 1000 + number(ms)?)
}

fn time_text(ms: i64) -> String {
    format!("{:02}:{:02}:{:02}.{:03}", ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000)
}

/// One cue without its number: its times, and the settings and the words behind them.
#[derive(PartialEq, Eq, Hash)]
struct Cue<'a> {
    start: i64,
    end: i64,
    rest: &'a str,
}

/// The cue in a block of a WebVTT file and where its line with the times begins. None for a note or a style.
fn cue_in(block: &str) -> Option<(usize, Cue<'_>)> {
    let arrow = block.find("-->")?;
    let line = block[..arrow].rfind('\n').map_or(0, |i| i + 1);
    let after = block[arrow + 3..].trim_start_matches([' ', '\t']);
    let (end, rest) = after.split_at(after.find(|c: char| c.is_whitespace()).unwrap_or(after.len()));
    Some((line, Cue { start: time_ms(&block[line..arrow])?, end: time_ms(end)?, rest: rest.trim_end() }))
}

/// Part `index` of a WebVTT track as it is appended to the captions saved so far, of which `head` and `tail` are the ends
/// (`saved_ends`). Everything it needs to know of earlier parts is read from the file, so a download that was paused
/// writes the same as one that was not. None when the part can't be read, or its times can't be placed for sure.
///
/// - The first part starts with the video, so its times stay, and those of a later part are moved by how much its
///   clock is ahead of the first one's. That needs to know the clock of the first.
/// - A cue that is shown across a border is in both parts. It is written once.
pub fn part(index: usize, data: &[u8], head: &[u8], tail: &[u8]) -> Option<Vec<u8>> {
    let normalized = std::str::from_utf8(data).ok()?.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let (header, cues) = normalized.split_once("\n\n").unwrap_or((&normalized, ""));
    if header.split_whitespace().next()? != "WEBVTT" { return None; }
    let clock = Clock::of(header).ok()?;
    if index == 0 {
        return clock.is_none_or(|c| c.local_ms == 0).then(|| format!("{}\n\n", normalized.trim_end()).into_bytes());
    }
    if cues.trim().is_empty() { return Some(b"\n\n".to_vec()); }
    let head = String::from_utf8_lossy(head);
    let first = Clock::of(head.split_once("\n\n").map_or(&*head, |(header, _)| header)).ok()?;
    let shift = match (first, clock) {
        (Some(first), Some(clock)) => clock.after(first),
        (None, None) => 0,
        // Only one of the two names a clock: that is the same clock when it starts at zero.
        (Some(only), None) | (None, Some(only)) if only == Clock::default() => 0,
        _ => return None,
    };
    let tail = String::from_utf8_lossy(tail);
    let saved: std::collections::HashSet<Cue> = tail.split("\n\n").filter_map(|b| cue_in(b.trim_matches('\n')).map(|(_, cue)| cue)).collect();
    let mut kept: Vec<std::borrow::Cow<str>> = Vec::new();
    let mut changed = false;
    for block in cues.split("\n\n") {
        let trimmed = block.trim_matches('\n');
        let Some((line, mut cue)) = cue_in(trimmed) else {
            // A line with times that can't be read can't be moved either.
            if shift != 0 && trimmed.contains("-->") { return None; }
            kept.push(block.into());
            continue;
        };
        cue.start = (cue.start + shift).max(0);
        cue.end += shift;
        if cue.end < 0 { return None; }
        if saved.contains(&cue) {
            changed = true;
        } else if shift == 0 {
            kept.push(block.into());
        } else {
            changed = true;
            kept.push(format!("{}{} --> {}{}", &trimmed[..line], time_text(cue.start), time_text(cue.end), cue.rest).into());
        }
    }
    // Nothing to change: as it came, so a part saved by an older version is the same.
    let out = if changed { kept.join("\n\n") } else { cues.to_string() };
    Some(format!("{}\n\n", out.trim_end()).into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes the parts one after the other as a download does.
    fn joined(parts: &[&str]) -> Option<String> {
        let mut out = Vec::new();
        for (i, p) in parts.iter().enumerate() {
            let tail = out.len().saturating_sub(TAIL_BYTES as usize);
            let next = part(i, p.as_bytes(), &out, &out[tail..])?;
            out.extend(next);
        }
        String::from_utf8(out).ok()
    }

    #[test]
    fn a_part_on_its_own_clock_is_moved_to_the_time_of_the_video() {
        let part = |ticks: u64, local: &str, cue: &str| format!("WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:{ticks},LOCAL:{local}\n\n{cue}\n\n");
        let hello = "00:01.000 --> 00:02.000 line:0\nHello";
        // The usual map: the video's own clock starts at ten seconds and every part counts from the start of the video.
        let same = joined(&[&part(900_000, "00:00:00.000", hello), &part(900_000, "00:00:00.000", "00:07.000 --> 00:08.000\nBye")]).unwrap();
        assert!(same.ends_with("\n\n00:07.000 --> 00:08.000\nBye\n\n"), "{same}");
        // Every part counts from its own start.
        let own = joined(&[&part(900_000, "00:00:00.000", hello), &part(1_440_000, "00:00:00.000", hello)]).unwrap();
        assert!(own.ends_with("\n\n00:00:07.000 --> 00:00:08.000 line:0\nHello\n\n"), "{own}");
        // The clock starts again at zero between the two.
        let wrap = (1u64 << 33) - 90_000;
        let over = joined(&[&part(wrap, "00:00:00.000", hello), &part(450_000, "00:00:00.000", hello)]).unwrap();
        assert!(over.ends_with("00:00:07.000 --> 00:00:08.000 line:0\nHello\n\n"), "{over}");
        // The local time moves on with the video.
        let local = joined(&[&part(900_000, "00:00:00.000", hello), &part(1_440_000, "00:00:06.000", "00:07.000 --> 00:08.000\nBye")]).unwrap();
        assert!(local.ends_with("00:07.000 --> 00:08.000\nBye\n\n"), "{local}");
        // Nobody can say where these belong.
        let bare = format!("WEBVTT\n\n{hello}\n\n");
        assert_eq!(joined(&[&bare, &part(900_000, "00:00:00.000", hello)]), None);
        assert_eq!(joined(&[&part(900_000, "00:00:00.000", hello), &bare]), None);
        assert_eq!(joined(&[&part(900_000, "01:00:00.000", hello)]), None);
        assert_eq!(joined(&["WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:x,LOCAL:00:00:00.000\n\n"]), None);
    }

    #[test]
    fn a_cue_shown_across_parts_is_written_once() {
        let one = "WEBVTT\n\n1\n00:05.000 --> 00:19.000\nLong\n\n2\n00:05.000 --> 00:06.000\nShort\n\n";
        let two = "WEBVTT\n\n7\n00:05.000 --> 00:19.000\nLong\n\n8\n00:07.000 --> 00:08.000\nShort\n\n";
        let all = joined(&[one, two, "WEBVTT\n\n00:00:05.000 --> 00:00:19.000\nLong\n\n", "WEBVTT\n\n"]).unwrap();
        assert_eq!((all.matches("Long").count(), all.matches("Short").count()), (1, 2), "{all}");
        assert!(all.contains("\n\n8\n00:07.000 --> 00:08.000\nShort\n\n"), "{all}");
    }

    #[test]
    fn a_part_with_nothing_to_change_is_saved_as_before() {
        for (i, p) in ["WEBVTT\r\n\r\n00:01.000 --> 00:02.000\r\nHi\r\n\r\n\r\nNOTE x", "WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:0\n\n\n1\n00:03.000 --> 00:04.000\nHo", "WEBVTT"].iter().enumerate() {
            assert_eq!(part(i, p.as_bytes(), b"WEBVTT\n\n", b""), text(TrackRole::Vtt, i, p.as_bytes()), "{i}");
        }
    }

    #[test]
    fn join_cues_without_repeating_headers() {
        let frag = b"WEBVTT\r\n\r\n00:01.000 --> 00:02.000\r\nHello";
        let first = text(TrackRole::Vtt, 0, frag).unwrap();
        let second = text(TrackRole::Vtt, 1, frag).unwrap();
        assert!(first.starts_with(b"WEBVTT\n\n"));
        assert!(second.starts_with(b"00:01."));
        assert!(text(TrackRole::Vtt, 1, b"WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:90000,LOCAL:00:00:00.000\n\n").is_none());
        assert!(text(TrackRole::Ttml, 0, b"<tt><body/></tt>").is_some());
        assert!(text(TrackRole::Ttml, 0, b"<html/>").is_none());
    }

    #[test]
    fn identity_map_retains_saved_bytes() {
        let old = b"WEBVTT\nX-TIMESTAMP-MAP=MPEGTS:0,LOCAL:00:00:00.000\n\n00:01.000 --> 00:02.000\nHi\n\n";
        assert_eq!(text(TrackRole::Vtt, 0, old).unwrap(), old);
    }

    #[test]
    fn standalone_captions_cannot_infer_the_video_time_base() {
        for map in ["LOCAL:00:00:01.000,MPEGTS:270000", "MPEGTS:450000,LOCAL:00:00:09.000"] {
            let input = format!("WEBVTT\nX-TIMESTAMP-MAP={map}\n\n00:09.000 --> 00:10.000\nHello");
            for index in [0, 1] {
                assert!(text(TrackRole::Vtt, index, input.as_bytes()).is_none());
            }
        }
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
