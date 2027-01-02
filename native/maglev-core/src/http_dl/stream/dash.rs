//! A reader for DASH manifests (MPD), for video on demand only.
//!
//! XML comes from `roxmltree` 0.20 (docs.rs/roxmltree/0.20: `Document::parse`, `Document::{root_element,
//! descendants}`, `Node::{children, is_element, tag_name, attribute, text}`; a document with a DTD is an error, so
//! entity tricks never run).
//!
//! Refused: any `ContentProtection` (`STREAM_PROTECTED`), `type="dynamic"` (`STREAM_LIVE`), incompatible periods,
//! no duration, anything that would need more than 20,000 segments (`STREAM_UNSUPPORTED`).
//!
//! Segments come from `SegmentTemplate` (`$Number$` or `$Time$`, with or without a `SegmentTimeline`),
//! `SegmentList`, or a plain `BaseURL` file (`SegmentBase`: the whole file is saved, so the `sidx` index is not
//! needed). `BaseURL` nests: MPD, Period, AdaptationSet, Representation.

use super::{resolve_url, MediaPlan, Segment, StreamError, MAX_SEGMENTS};

type Node<'a, 'i> = roxmltree::Node<'a, 'i>;

#[derive(Debug, Clone, PartialEq)]
pub struct Dash {
    pub duration_sec: f64,
    pub title: Option<String>,
    /// Video representations, in manifest order. Ids are `v<adaptation>.<representation>`.
    pub video: Vec<DashRep>,
    pub audio: Vec<AudioSet>,
    pub subtitles: Vec<super::captions::Caption>,
}

/// One audio `AdaptationSet` (an id is `a<index>`).
#[derive(Debug, Clone, PartialEq)]
pub struct AudioSet {
    pub index: usize,
    pub manifest_id: Option<String>,
    pub lang: Option<String>,
    pub label: Option<String>,
    pub reps: Vec<DashRep>,
}

impl AudioSet {
    /// The representation with the highest bandwidth.
    pub fn best(&self) -> Option<&DashRep> {
        self.reps.iter().max_by_key(|r| r.bandwidth)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct DashRep {
    pub id: String,
    pub adaptation_id: Option<String>,
    pub representation_id: String,
    pub lang: Option<String>,
    pub bandwidth: u64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub codecs: Option<String>,
    pub webm: bool,
    following: Vec<DashRep>,
    src: SegSource,
    period_dur: f64,
    /// The unit of the last digit `period_dur` was written with, in seconds.
    rounding: f64,
}

#[derive(Debug, Clone, PartialEq)]
enum SegSource {
    Template(Tpl),
    List { init: Option<Segment>, items: Vec<Segment> },
    Single(String),
}

#[derive(Debug, Clone, PartialEq)]
struct Tpl {
    init: Option<String>,
    media: String,
    start: u64,
    timescale: f64,
    presentation_time_offset: u64,
    duration: Option<u64>,
    /// `(t, d, r)` of every `<S>`.
    timeline: Vec<(Option<u64>, u64, i64)>,
    rep_id: String,
    bandwidth: u64,
    base: String,
}

/// `PT1H2M3.5S` and friends, in seconds. Years and months count as 365 and 30 days.
pub fn parse_iso_duration(s: &str) -> Option<f64> {
    let s = s.trim().strip_prefix('P')?;
    let (date, time) = match s.split_once('T') {
        Some((d, t)) => (d, t),
        None => (s, ""),
    };
    let mut total = 0.0_f64;
    let mut num = String::new();
    for c in date.chars() {
        if c.is_ascii_digit() || c == '.' {
            num.push(c);
        } else {
            let v: f64 = num.parse().ok()?;
            num.clear();
            total += match c {
                'Y' => v * 31_536_000.0,
                'M' => v * 2_592_000.0,
                'W' => v * 604_800.0,
                'D' => v * 86_400.0,
                _ => return None,
            };
        }
    }
    if !num.is_empty() {
        return None;
    }
    for c in time.chars() {
        if c.is_ascii_digit() || c == '.' {
            num.push(c);
        } else {
            let v: f64 = num.parse().ok()?;
            num.clear();
            total += match c {
                'H' => v * 3600.0,
                'M' => v * 60.0,
                'S' => v,
                _ => return None,
            };
        }
    }
    if !num.is_empty() {
        return None;
    }
    Some(total)
}

/// The unit of the last digit of a written duration, in seconds: 0.1 for `PT134.2S`, 1 for `PT2M`. A zero at the end is a
/// digit like any other: `PT134.200S` was written to the millisecond.
fn duration_unit(s: &str) -> f64 {
    let decimals = s.trim().rsplit_once('.').map_or(0, |(_, rest)| {
        rest.trim_end_matches(|c: char| !c.is_ascii_digit()).len()
    });
    0.1_f64.powi(decimals.min(9) as i32)
}

/// A duration in whole ticks. Part of a tick counts as one, so a short last segment is never rounded away. The product of
/// two floats can be a hair off the whole number it stands for, and that hair, far shorter than any sample, adds nothing.
fn whole_ticks(seconds: f64, timescale: f64) -> Result<u64, StreamError> {
    let exact = seconds * timescale;
    // A float-to-integer cast would saturate an out-of-range value.
    if !exact.is_finite() || exact >= u64::MAX as f64 {
        return Err(StreamError::Unsupported);
    }
    let near = exact.round();
    let ticks = if (exact - near).abs() < 0.001 { near } else { exact.ceil() };
    Ok(ticks as u64)
}

fn parse_width(fmt: &str) -> Option<usize> {
    let f = fmt.strip_suffix('d')?.trim_start_matches('0');
    // A manifest picks the width, and `{:0>width$}` panics above 65535 and allocates that much below it, for every
    // segment. No real one is near 255, the longest a file name can be.
    f.parse::<usize>().ok().map(|w| w.min(255))
}

/// Fills `$RepresentationID$`, `$Number$`, `$Time$` and `$Bandwidth$` (the numbers may carry `%05d`). `$$` is a
/// dollar sign; an identifier we don't know is left as it is.
pub fn expand_template(t: &str, rep_id: &str, bandwidth: u64, number: u64, time: u64) -> String {
    let mut out = String::new();
    let mut rest = t;
    while let Some(i) = rest.find('$') {
        out.push_str(&rest[..i]);
        let after = &rest[i + 1..];
        match after.find('$') {
            None => {
                out.push_str(&rest[i..]);
                return out;
            }
            Some(j) => {
                let spec = &after[..j];
                if spec.is_empty() {
                    out.push('$');
                } else {
                    let (name, fmt) = match spec.split_once('%') {
                        Some((n, f)) => (n, Some(f)),
                        None => (spec, None),
                    };
                    let num = |v: u64| -> String {
                        match fmt.and_then(parse_width) {
                            Some(width) => format!("{:0>width$}", v, width = width),
                            None => v.to_string(),
                        }
                    };
                    match name {
                        "RepresentationID" => out.push_str(rep_id),
                        "Number" => out.push_str(&num(number)),
                        "Time" => out.push_str(&num(time)),
                        "Bandwidth" => out.push_str(&num(bandwidth)),
                        _ => {
                            out.push('$');
                            out.push_str(spec);
                            out.push('$');
                        }
                    }
                }
                rest = &after[j + 1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn child<'a, 'i>(n: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    n.children().find(|c| c.is_element() && c.tag_name().name() == name)
}

/// The first `BaseURL` child, resolved against `current`. The flag says a `BaseURL` was found.
fn base_of(n: Node, current: &str) -> (String, bool) {
    match child(n, "BaseURL").and_then(|b| b.text()).map(str::trim).filter(|t| !t.is_empty()) {
        Some(t) => match resolve_url(current, t) {
            Some(u) => (u, true),
            None => (current.to_string(), false),
        },
        None => (current.to_string(), false),
    }
}

/// An attribute from the first of these nodes that has it (Representation, then AdaptationSet, then Period).
fn inherited<'a>(nodes: &[Node<'a, '_>], name: &str) -> Option<&'a str> {
    nodes.iter().find_map(|n| n.attribute(name))
}

/// `a-b` (inclusive) as `(offset, length)`.
fn parse_range(s: &str) -> Option<(u64, u64)> {
    let (a, b) = s.trim().split_once('-')?;
    let a: u64 = a.trim().parse().ok()?;
    let b: u64 = b.trim().parse().ok()?;
    Some((a, b.checked_sub(a)?.checked_add(1)?))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Video,
    Audio,
    Other,
}

fn kind_of(adapt: Node, rep: Node) -> Kind {
    let ct = adapt.attribute("contentType");
    let mime = rep.attribute("mimeType").or_else(|| adapt.attribute("mimeType"));
    let codecs = rep.attribute("codecs").or_else(|| adapt.attribute("codecs")).unwrap_or("");
    if ct == Some("video") || mime.map(|m| m.starts_with("video/")).unwrap_or(false) {
        return Kind::Video;
    }
    if ct == Some("audio") || mime.map(|m| m.starts_with("audio/")).unwrap_or(false) {
        return Kind::Audio;
    }
    if ct.is_some() || mime.is_some() {
        // Subtitles and images.
        return Kind::Other;
    }
    let c = codecs.to_ascii_lowercase();
    if ["avc", "hvc", "hev", "vp0", "vp9", "av01"].iter().any(|p| c.starts_with(p)) {
        return Kind::Video;
    }
    if ["mp4a", "ac-3", "ec-3", "opus", "flac"].iter().any(|p| c.starts_with(p)) {
        return Kind::Audio;
    }
    if rep.attribute("height").or_else(|| adapt.attribute("height")).is_some() {
        return Kind::Video;
    }
    Kind::Other
}

fn parse_u32(v: Option<&str>) -> Option<u32> {
    v.and_then(|s| s.trim().parse().ok())
}

/// Only omitted timing attributes can use the DASH defaults.
fn timing_value<T: std::str::FromStr>(value: Option<&str>) -> Result<Option<T>, StreamError> {
    value.map(|v| v.trim().parse().map_err(|_| StreamError::Unsupported)).transpose()
}

fn template_src(
    tpls: &[Node],
    rep_id: &str,
    bandwidth: u64,
    base: &str,
) -> Result<Tpl, StreamError> {
    let first = |name: &str| tpls.iter().find_map(|t| t.attribute(name));
    let media = first("media").ok_or(StreamError::Unsupported)?.to_string();
    let timeline_node = tpls.iter().find_map(|t| child(*t, "SegmentTimeline"));
    let mut timeline = Vec::new();
    if let Some(tl) = timeline_node {
        for s in tl.children().filter(|c| c.is_element() && c.tag_name().name() == "S") {
            let d: u64 = s.attribute("d").and_then(|v| v.trim().parse().ok()).ok_or(StreamError::Unsupported)?;
            let t = timing_value(s.attribute("t"))?;
            let r = timing_value(s.attribute("r"))?.unwrap_or(0);
            timeline.push((t, d, r));
            if timeline.len() > MAX_SEGMENTS {
                return Err(StreamError::Unsupported);
            }
        }
    }
    let timescale = timing_value::<f64>(first("timescale"))?.unwrap_or(1.0);
    if !timescale.is_finite() || timescale <= 0.0 {
        return Err(StreamError::Unsupported);
    }
    Ok(Tpl {
        init: first("initialization").map(str::to_string),
        media,
        start: timing_value(first("startNumber"))?.unwrap_or(1),
        timescale,
        presentation_time_offset: timing_value(first("presentationTimeOffset"))?.unwrap_or(0),
        duration: timing_value(first("duration"))?,
        timeline,
        rep_id: rep_id.to_string(),
        bandwidth,
        base: base.to_string(),
    })
}

/// A missing range means the entire resource. An invalid range must fail the plan.
fn list_range(range: Option<&str>) -> Result<Option<(u64, u64)>, StreamError> {
    range.map(|value| parse_range(value).ok_or(StreamError::Unsupported)).transpose()
}

fn list_src(lists: &[Node], base: &str, mut admit: impl FnMut(&str) -> Result<(), StreamError>) -> Result<SegSource, StreamError> {
    let init = match lists.iter().find_map(|l| child(*l, "Initialization")) {
        Some(i) => {
            let url = match i.attribute("sourceURL") {
                Some(u) => resolve_url(base, u).ok_or(StreamError::Unsupported)?,
                None => base.to_string(),
            };
            Some(Segment { url, range: list_range(i.attribute("range"))?, key: None, whole_file: false })
        }
        None => None,
    };
    let list = lists.iter().find(|l| child(**l, "SegmentURL").is_some()).ok_or(StreamError::Unsupported)?;
    let mut items = Vec::new();
    for s in list.children().filter(|c| c.is_element() && c.tag_name().name() == "SegmentURL") {
        if items.len() >= MAX_SEGMENTS {
            return Err(StreamError::Unsupported);
        }
        let url = match s.attribute("media") {
            Some(m) => resolve_url(base, m).ok_or(StreamError::Unsupported)?,
            None => base.to_string(),
        };
        admit(&url)?;
        items.push(Segment { url, range: list_range(s.attribute("mediaRange"))?, key: None, whole_file: false });
    }
    if items.is_empty() {
        return Err(StreamError::Unsupported);
    }
    Ok(SegSource::List { init, items })
}

fn build_rep(
    rep: Node,
    adapt: Node,
    period: Node,
    base: &str,
    has_base: bool,
    id: String,
    (period_dur, rounding): (f64, f64),
) -> Result<DashRep, StreamError> {
    let nodes = [rep, adapt, period];
    let bandwidth: u64 = rep.attribute("bandwidth").and_then(|v| v.trim().parse().ok()).unwrap_or(0);
    let rep_id = rep.attribute("id").unwrap_or("");
    let tpls: Vec<Node> = nodes.iter().filter_map(|n| child(*n, "SegmentTemplate")).collect();
    let lists: Vec<Node> = nodes.iter().filter_map(|n| child(*n, "SegmentList")).collect();
    let src = if !tpls.is_empty() {
        SegSource::Template(template_src(&tpls, rep_id, bandwidth, base)?)
    } else if !lists.is_empty() {
        list_src(&lists, base, |_| Ok(()))?
    } else if has_base {
        // `SegmentBase` (with `indexRange`) or nothing: the BaseURL is one whole file.
        SegSource::Single(base.to_string())
    } else {
        return Err(StreamError::Unsupported);
    };
    let webm = match inherited(&nodes[..2], "mimeType") {
        Some(mime) => mime.split(';').next().is_some_and(|m| m.trim().eq_ignore_ascii_case("video/webm")
            || m.trim().eq_ignore_ascii_case("audio/webm")),
        None => {
            let url = match &src {
                SegSource::Single(url) => Some(url),
                SegSource::Template(t) => t.init.as_ref().or(Some(&t.media)),
                SegSource::List { init, items } => init.as_ref().or_else(|| items.first()).map(|i| &i.url),
            };
            url.is_some_and(|u| u.split(['?', '#']).next().unwrap_or("").to_ascii_lowercase().ends_with(".webm"))
        }
    };
    Ok(DashRep {
        id,
        adaptation_id: adapt.attribute("id").map(str::to_owned),
        representation_id: rep_id.to_owned(),
        lang: inherited(&nodes[..2], "lang").map(str::to_string),
        bandwidth,
        width: parse_u32(inherited(&nodes[..2], "width")),
        height: parse_u32(inherited(&nodes[..2], "height")),
        webm,
        following: Vec::new(),
        codecs: inherited(&nodes[..2], "codecs").map(str::to_string),
        src,
        period_dur,
        rounding,
    })
}

impl DashRep {
    /// Old saved audio IDs predate WebM and joined periods.
    pub(super) fn has_legacy_layout(&self) -> bool {
        !self.webm && self.following.is_empty()
    }

    /// Hash only the addresses used by a template. A relative segment path discards the manifest query.
    pub(super) fn anonymous_source(&self) -> Option<String> {
        // Preserve the old identity for single MP4 periods. For new containers
        // and joined periods, never let a refresh silently change the layout.
        let layout = if self.webm {
            Some("webm".to_owned())
        } else if !self.following.is_empty() {
            let clocks = std::iter::once(self).chain(&self.following).map(|r| {
                let SegSource::Template(t) = &r.src else { unreachable!() };
                (t.presentation_time_offset, t.timescale, &t.timeline)
            }).collect::<Vec<_>>();
            Some(format!("periods:{clocks:?}"))
        } else { None };
        if !self.representation_id.is_empty() {
            return layout.map(|s| super::plan::identity("ds2", &s));
        }
        let source = match &self.src {
            SegSource::Template(t) => {
                let address = |s: &str| resolve_url(&t.base, s).unwrap_or_else(|| s.to_owned());
                let paths = (t.init.as_deref().map(address), address(&t.media));
                let timing = (t.start, t.timescale, t.presentation_time_offset, t.duration, &t.timeline);
                format!("Template({paths:?}, {timing:?})")
            }
            other => format!("{other:?}"),
        };
        Some(match layout {
            Some(tag) => super::plan::identity("ds2", &format!("{tag}:{source}")),
            None => super::plan::identity("ds1", &source),
        })
    }

    /// Bind anonymous video to its source as equal dimensions and bitrate can describe different pictures.
    pub(super) fn video_identity(&self) -> String {
        let source = self.anonymous_source();
        let picture = (&self.adaptation_id, &self.representation_id, &self.lang, &self.codecs,
                       self.width, self.height, self.bandwidth, source);
        super::plan::identity("dv1", &format!("{picture:?}"))
    }

    /// Whether the last segment, which starts `start` ticks into the period and has `d` ticks, may be there only because
    /// the duration was rounded up: 134.134 s written as `PT134.2S` leaves 66 ms that no segment has. A real last segment
    /// can be as short, so it stays in the plan, and only the server saying that it isn't there ends the track before it.
    /// Counted in seconds, since a tick can be longer than what is left. Under a millisecond there is nothing to play.
    fn may_be_rounding(&self, start: u64, d: u64, timescale: f64) -> bool {
        // Two floats can be a hair further apart than the numbers they stand for.
        const HAIR: f64 = 1e-6;
        let rest = self.period_dur - start as f64 / timescale;
        rest < d as f64 / timescale - HAIR && rest <= self.rounding.max(0.001) + HAIR
    }

    /// The segments of this representation (`STREAM_UNSUPPORTED` when there would be too many or none).
    pub fn plan(&self) -> Result<MediaPlan, StreamError> {
        let mut plan = self.period_plan()?;
        if self.following.is_empty() { return Ok(plan); }
        for rep in &self.following {
            let next = rep.period_plan()?;
            if next.init != plan.init || plan.segments.len() + next.segments.len() > MAX_SEGMENTS {
                return Err(StreamError::Unsupported);
            }
            if plan.last_optional { return Err(StreamError::Unsupported); }
            plan.last_optional = next.last_optional;
            plan.segments.extend(next.segments);
            plan.duration_sec += next.duration_sec;
        }
        let mut seen = std::collections::HashSet::new();
        if plan.segments.iter().any(|s| !seen.insert(&s.url)) { return Err(StreamError::Unsupported); }
        Ok(plan)
    }

    fn period_plan(&self) -> Result<MediaPlan, StreamError> {
        self.bounded_plan(|_| Ok(()))
    }

    fn bounded_plan(&self, mut admit: impl FnMut(&str) -> Result<(), StreamError>) -> Result<MediaPlan, StreamError> {
        match &self.src {
            SegSource::Single(url) => Ok(MediaPlan {
                later_maps: vec![],
                init: None,
                segments: vec![Segment { url: url.clone(), range: None, key: None, whole_file: true }],
                duration_sec: self.period_dur,
                fmp4: true,
                last_optional: false,
                gaps: vec![],
            }),
            SegSource::List { init, items } => Ok(MediaPlan {
                later_maps: vec![],
                init: init.clone(),
                segments: items.clone(),
                duration_sec: self.period_dur,
                fmp4: true,
                last_optional: false,
                gaps: vec![],
            }),
            SegSource::Template(t) => {
                let mut url = |number: u64, time: u64| -> Result<String, StreamError> {
                    let url = resolve_url(&t.base, &expand_template(&t.media, &t.rep_id, t.bandwidth, number, time))
                        .ok_or(StreamError::Unsupported)?;
                    admit(&url)?;
                    Ok(url)
                };
                let mut segments: Vec<Segment> = Vec::new();
                let mut last_optional = false;
                if !t.timeline.is_empty() {
                    let mut cursor: u64 = 0;
                    for (i, (tt, d, r)) in t.timeline.iter().enumerate() {
                        if let Some(v) = tt {
                            cursor = *v;
                        }
                        if *d == 0 {
                            return Err(StreamError::Unsupported);
                        }
                        let reps: u64 = if *r >= 0 {
                            *r as u64 + 1
                        } else {
                            // r = -1: repeat until the next `t`, or the end of the period.
                            let limit = match t.timeline.get(i + 1).and_then(|n| n.0) {
                                Some(next) => next,
                                None => {
                                    let end = whole_ticks(self.period_dur, t.timescale)?
                                        .checked_add(t.presentation_time_offset)
                                        .ok_or(StreamError::Unsupported)?;
                                    let left = end.saturating_sub(cursor);
                                    if i + 1 == t.timeline.len() && left > *d {
                                        let last = cursor + (left - 1) / *d * *d;
                                        last_optional = self.may_be_rounding(
                                            last.saturating_sub(t.presentation_time_offset), *d, t.timescale,
                                        );
                                    }
                                    end
                                }
                            };
                            if limit > cursor {
                                (limit - cursor).div_ceil(*d)
                            } else {
                                1
                            }
                        };
                        for _ in 0..reps {
                            if segments.len() >= MAX_SEGMENTS {
                                return Err(StreamError::Unsupported);
                            }
                            let number = t.start.checked_add(segments.len() as u64).ok_or(StreamError::Unsupported)?;
                            segments.push(Segment::plain(url(number, cursor)?));
                            cursor = cursor.checked_add(*d).ok_or(StreamError::Unsupported)?;
                        }
                    }
                } else {
                    let d = t.duration.filter(|d| *d > 0).ok_or(StreamError::Unsupported)?;
                    let ticks = whole_ticks(self.period_dur, t.timescale)?;
                    let count = ticks.div_ceil(d).max(1);
                    if count > MAX_SEGMENTS as u64 {
                        return Err(StreamError::Unsupported);
                    }
                    last_optional = count > 1 && self.may_be_rounding((count - 1) * d, d, t.timescale);
                    for n in 0..count {
                        let number = t.start.checked_add(n).ok_or(StreamError::Unsupported)?;
                        let time = n.checked_mul(d).ok_or(StreamError::Unsupported)?;
                        segments.push(Segment::plain(url(number, time)?));
                    }
                }
                if segments.is_empty() {
                    return Err(StreamError::Unsupported);
                }
                let init = match &t.init {
                    Some(i) => {
                        let u = resolve_url(&t.base, &expand_template(i, &t.rep_id, t.bandwidth, 0, 0))
                            .ok_or(StreamError::Unsupported)?;
                        Some(Segment::plain(u))
                    }
                    None => None,
                };
                Ok(MediaPlan { later_maps: vec![], init, segments, duration_sec: self.period_dur, fmp4: true, last_optional, gaps: vec![] })
            }
        }
    }
}

/// Reads an MPD. `base` is the manifest's own (final) link.
pub fn parse(text: &str, base: &str) -> Result<Dash, StreamError> {
    let doc = roxmltree::Document::parse(text).map_err(|_| StreamError::Unsupported)?;
    let root = doc.root_element();
    if root.tag_name().name() != "MPD" {
        return Err(StreamError::Unsupported);
    }
    if doc.descendants().any(|n| n.is_element() && n.tag_name().name() == "ContentProtection") {
        return Err(StreamError::Protected);
    }
    if root.attribute("type") == Some("dynamic") {
        return Err(StreamError::Live);
    }
    let periods: Vec<Node> = root.children().filter(|c| c.is_element() && c.tag_name().name() == "Period").collect();
    let title = child(root, "ProgramInformation")
        .and_then(|p| child(p, "Title"))
        .and_then(|t| t.text())
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty());

    let (mpd_base, mpd_has) = base_of(root, base);
    if periods.len() > MAX_SEGMENTS { return Err(StreamError::Unsupported); }
    if periods.len() == 1 {
        let duration = periods[0].attribute("duration").or_else(|| root.attribute("mediaPresentationDuration"))
            .and_then(parse_iso_duration).filter(|d| d.is_finite() && *d > 0.0).ok_or(StreamError::Unsupported)?;
        let rounding = periods[0].attribute("duration").or_else(|| root.attribute("mediaPresentationDuration"))
            .map_or(0.0, duration_unit);
        return parse_period(periods[0], &mpd_base, mpd_has, (duration, rounding), title, false);
    }
    let seconds = |s: &str| parse_iso_duration(s).filter(|d| d.is_finite()).ok_or(StreamError::Unsupported);
    let total = root.attribute("mediaPresentationDuration").map(seconds).transpose()?;
    let mut result: Option<Dash> = None;
    let mut cursor = 0.0;
    for (i, &period) in periods.iter().enumerate() {
        let start = period.attribute("start").map(seconds).transpose()?.unwrap_or(cursor);
        let boundary = match periods.get(i + 1) {
            Some(next) => next.attribute("start").map(seconds).transpose()?,
            None => total,
        };
        let duration = period.attribute("duration").map(seconds).transpose()?
            .or_else(|| boundary.map(|end| end - start)).ok_or(StreamError::Unsupported)?;
        let end = start + duration;
        if (start - cursor).abs() > 1e-7 || end <= start || !end.is_finite()
            || boundary.is_some_and(|limit| (limit - end).abs() > 1e-7) {
            return Err(StreamError::Unsupported);
        }
        let next = parse_period(period, &mpd_base, mpd_has, (duration, 0.0), None, true)?;
        for rep in next.video.iter().chain(next.audio.iter().flat_map(|set| &set.reps)) {
            rep.continuous_template(start, end)?;
        }
        if let Some(all) = &mut result {
            all.append(next)?;
        } else {
            result = Some(next);
        }
        cursor = end;
    }
    let mut result = result.ok_or(StreamError::Unsupported)?;
    result.title = title;
    Ok(result)
}

impl DashRep {
    // Concatenating fragments cannot retime them. Require an explicit continuous
    // media clock, including presentationTimeOffset, across every boundary.
    fn continuous_template(&self, start: f64, end: f64) -> Result<(), StreamError> {
        let SegSource::Template(t) = &self.src else { return Err(StreamError::Unsupported) };
        if self.webm || self.codecs.as_deref().is_none_or(|c| c.trim().is_empty())
            || self.representation_id.is_empty() || t.timeline.is_empty()
            || t.init.as_deref().is_none_or(|i| i.trim().is_empty()) || t.media.trim().is_empty()
            || t.timescale.fract() != 0.0 {
            return Err(StreamError::Unsupported);
        }
        let ticks = |s: f64| {
            let n = s * t.timescale;
            if n > (1u64 << 53) as f64 || (n - n.round()).abs() > 1e-5 { return Err(StreamError::Unsupported); }
            Ok(n.round() as u64)
        };
        let mut cursor = ticks(start)?;
        let limit = ticks(end)?;
        if t.presentation_time_offset != cursor || t.timeline[0].0.unwrap_or(0) != cursor || limit <= cursor {
            return Err(StreamError::Unsupported);
        }
        for (i, &(at, d, r)) in t.timeline.iter().enumerate() {
            if at.is_some_and(|a| a != cursor) || d == 0 || r < -1 { return Err(StreamError::Unsupported); }
            let span = if r == -1 {
                let until = match t.timeline.get(i + 1) {
                    Some(next) => next.0.ok_or(StreamError::Unsupported)?,
                    None => limit,
                };
                until.checked_sub(cursor).filter(|v| *v > 0 && v % d == 0).ok_or(StreamError::Unsupported)?
            } else {
                d.checked_mul(r as u64 + 1).ok_or(StreamError::Unsupported)?
            };
            cursor = cursor.checked_add(span).ok_or(StreamError::Unsupported)?;
        }
        if cursor != limit { return Err(StreamError::Unsupported); }
        Ok(())
    }

    fn append_reps(existing: &mut [Self], next: Vec<Self>) -> Result<(), StreamError> {
        if existing.len() != next.len() { return Err(StreamError::Unsupported); }
        for (rep, other) in existing.iter_mut().zip(next) {
            let (SegSource::Template(a), SegSource::Template(b)) = (&rep.src, &other.src) else {
                return Err(StreamError::Unsupported);
            };
            if rep.representation_id != other.representation_id || rep.adaptation_id != other.adaptation_id
                || rep.codecs != other.codecs || rep.width != other.width || rep.height != other.height
                || rep.lang != other.lang || a.timescale != b.timescale || a.init != b.init || a.base != b.base
                || rep.bandwidth != other.bandwidth {
                return Err(StreamError::Unsupported);
            }
            rep.following.push(other);
        }
        Ok(())
    }
}

impl Dash {
    fn append(&mut self, next: Dash) -> Result<(), StreamError> {
        DashRep::append_reps(&mut self.video, next.video)?;
        if self.audio.len() != next.audio.len() { return Err(StreamError::Unsupported); }
        for (set, other) in self.audio.iter_mut().zip(next.audio) {
            if set.label != other.label || set.lang != other.lang || set.manifest_id != other.manifest_id {
                return Err(StreamError::Unsupported);
            }
            DashRep::append_reps(&mut set.reps, other.reps)?;
        }
        self.subtitles.retain(|c| next.subtitles.contains(c));
        self.duration_sec += next.duration_sec;
        Ok(())
    }
}

/// Unlike video, caption segments are enumerated during probing. Charge
/// all tracks against one budget, including work on a malformed track.
struct CaptionBudget {
    segments: usize,
    bytes: usize,
}

impl CaptionBudget {
    fn accept(&mut self, url: &str) -> Result<(), StreamError> {
        self.segments = self.segments.checked_sub(1).ok_or(StreamError::Unsupported)?;
        self.bytes = self.bytes.checked_sub(url.len()).ok_or(StreamError::Unsupported)?;
        let path = url.split(['?', '#']).next().unwrap_or_default().to_ascii_lowercase();
        if !super::is_http(url) || url.len() > 8192 || path.ends_with('/') ||
            [".mp4", ".m4s", ".cmft", ".cmfv"].iter().any(|ext| path.ends_with(ext)) {
            return Err(StreamError::Unsupported);
        }
        Ok(())
    }

    /// Plain WebVTT documents already carry presentation timestamps. Do
    /// not infer segment-relative offsets or try to concatenate MP4 boxes.
    fn vtt(&mut self, nodes: &[Node; 3], base: &str, duration: f64) -> Option<Vec<Segment>> {
        if self.segments == 0 || self.bytes == 0 || base.len() > 8192
            || inherited(nodes, "codecs").is_some_and(|c| c != "vtt")
            || parse_iso_duration(nodes[2].attribute("start").unwrap_or("PT0S"))? != 0.0 {
            return None;
        }
        let lists: Vec<_> = nodes.iter().filter_map(|&n| child(n, "SegmentList")).collect();
        let templates: Vec<_> = nodes.iter().filter_map(|&n| child(n, "SegmentTemplate")).collect();
        if lists.is_empty() == templates.is_empty() { return None; }
        for &node in lists.iter().chain(&templates) {
            if node.attribute("initialization").is_some() || child(node, "Initialization").is_some()
                || node.attribute("presentationTimeOffset").unwrap_or("0").parse::<u64>().ok()? != 0 {
                return None;
            }
        }
        let items = if lists.is_empty() {
            let media = inherited(&templates, "media")?;
            if media.len() > 2048 || media.matches('$').count() > 16 ||
                nodes[0].attribute("id").unwrap_or("").len() > 256 { return None; }
            let rep = build_rep(nodes[0], nodes[1], nodes[2], base, false, String::new(), (duration, 0.0)).ok()?;
            rep.bounded_plan(|url| self.accept(url)).ok()?.segments
        } else {
            let SegSource::List { items, .. } = list_src(&lists, base, |url| self.accept(url)).ok()? else { return None };
            items
        };
        let mut seen = std::collections::HashSet::new();
        if items.iter().any(|s| !seen.insert((&s.url, s.range))) { return None; }
        Some(items)
    }
}

fn parse_period(
    period: Node, mpd_base: &str, mpd_has: bool, (duration_sec, rounding): (f64, f64), title: Option<String>, multiple: bool,
) -> Result<Dash, StreamError> {
    let (period_base, period_has) = base_of(period, mpd_base);
    let mut subtitles = Vec::new();
    let mut budget = CaptionBudget { segments: MAX_SEGMENTS, bytes: 8 * 1024 * 1024 };
    let mut video = Vec::new();
    let mut audio = Vec::new();
    let adapts = period.children().filter(|c| c.is_element() && c.tag_name().name() == "AdaptationSet");
    for (ai, adapt) in adapts.enumerate() {
        let (adapt_base, adapt_has) = base_of(adapt, &period_base);
        let mut set_reps: Vec<DashRep> = Vec::new();
        let mut set_kind = Kind::Other;
        let reps = adapt.children().filter(|c| c.is_element() && c.tag_name().name() == "Representation");
        for (ri, rep) in reps.enumerate() {
            let kind = kind_of(adapt, rep);
            if kind == Kind::Other {
                // A text BaseURL is a complete sidecar. Fragmented MP4 text
                // needs a sample demuxer and cannot be saved as raw XML.
                let nodes = [rep, adapt, period];
                let format = match inherited(&nodes, "mimeType") {
                    Some("text/vtt") => "vtt",
                    Some("application/ttml+xml" | "application/dfxp+xml") => "ttml",
                    _ => continue,
                };
                if subtitles.len() >= 64 || nodes.iter().any(|&n| child(n, "SegmentBase").is_some()) { continue; }
                let (uri, direct) = base_of(rep, &adapt_base);
                let label = child(adapt, "Label").and_then(|n| n.text());
                let lang = inherited(&nodes, "lang");
                let caption = if nodes.iter().any(|&n| child(n, "SegmentTemplate").is_some() || child(n, "SegmentList").is_some()) {
                    if multiple || format != "vtt" { continue; }
                    let Some(items) = budget.vtt(&nodes, &uri, duration_sec) else { continue };
                    super::captions::Caption::segmented(items, lang, label)
                } else if direct || (adapt_has && child(rep, "BaseURL").is_none() && !uri.ends_with('/')) {
                    super::captions::Caption::new(uri, lang, label, format)
                } else { continue };
                if !subtitles.contains(&caption) { subtitles.push(caption); }
                continue;
            }
            if multiple {
                let expected = if kind == Kind::Video { "video/mp4" } else { "audio/mp4" };
                if inherited(&[rep, adapt], "mimeType") != Some(expected)
                    || (set_kind != Kind::Other && kind != set_kind) {
                    return Err(StreamError::Unsupported);
                }
            }
            set_kind = kind;
            let (rep_base, rep_has) = base_of(rep, &adapt_base);
            let prefix = if kind == Kind::Video { "v" } else { "a" };
            let id = format!("{prefix}{ai}.{ri}");
            let r = build_rep(rep, adapt, period, &rep_base, mpd_has || period_has || adapt_has || rep_has, id, (duration_sec, rounding))?;
            if kind == Kind::Video {
                video.push(r);
            } else {
                set_reps.push(r);
            }
        }
        if set_kind == Kind::Audio && !set_reps.is_empty() {
            audio.push(AudioSet {
                index: ai,
                manifest_id: adapt.attribute("id").map(str::to_owned),
                lang: adapt.attribute("lang").map(str::to_string),
                label: child(adapt, "Label").and_then(|l| l.text()).map(|t| t.trim().to_string()).filter(|t| !t.is_empty()),
                reps: set_reps,
            });
        }
    }
    if video.is_empty() && audio.is_empty() {
        return Err(StreamError::Unsupported);
    }
    Ok(Dash { duration_sec, title, video, audio, subtitles })
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE: &str = "https://cdn.test/dash/manifest.mpd";

    fn mpd(body: &str) -> String {
        format!(
            "<?xml version=\"1.0\"?><MPD xmlns=\"urn:mpeg:dash:schema:mpd:2011\" type=\"static\" \
mediaPresentationDuration=\"PT30S\">{body}</MPD>"
        )
    }

    fn urls(p: &MediaPlan) -> Vec<String> {
        p.segments.iter().map(|s| s.url.clone()).collect()
    }

    fn with_vtt(source: &str) -> Dash {
        parse(&mpd(&format!(r#"<Period><AdaptationSet mimeType="video/mp4"><Representation><BaseURL>movie.mp4</BaseURL></Representation></AdaptationSet><AdaptationSet mimeType="text/vtt" lang="fr"><Representation id="captions">{source}</Representation></AdaptationSet></Period>"#)), BASE).unwrap()
    }

    #[test]
    fn vtt_template_and_list_are_ordered_and_do_not_expose_urls() {
        let template = r#"<SegmentTemplate duration="10" startNumber="2" media="sub-$Number$.vtt?secret=one"/>"#;
        let d = with_vtt(template);
        assert_eq!(d.subtitles.len(), 1);
        let c = &d.subtitles[0];
        assert!(c.id.starts_with("sub1"));
        assert_eq!(c.id, with_vtt(template).subtitles[0].id);
        assert_ne!(c.id, with_vtt(&template.replace("sub-", "other-")).subtitles[0].id);
        let json = serde_json::to_string(c).unwrap();
        assert!(!json.contains("secret") && !json.contains("cdn.test"));
        let segments = c.dash_items();
        assert_eq!(segments.len(), 3);
        assert_eq!(segments[0].url, "https://cdn.test/dash/sub-2.vtt?secret=one");
        assert!(segments[2].url.ends_with("sub-4.vtt?secret=one"));
        let listed = with_vtt(r#"<SegmentList><SegmentURL media="en.vtt" mediaRange="0-89"/><SegmentURL media="en.vtt" mediaRange="90-169"/></SegmentList>"#);
        assert_eq!(listed.subtitles[0].dash_items()[1].range, Some((90, 80)));
    }

    #[test]
    fn caption_templates_and_lists_share_a_single_budget() {
        let xml = r#"<Period><AdaptationSet><Representation><SegmentTemplate duration="10" media="$Number$.vtt"/></Representation><Representation><SegmentList><SegmentURL media="one.vtt"/><SegmentURL media="two.vtt"/></SegmentList></Representation></AdaptationSet></Period>"#;
        let doc = roxmltree::Document::parse(xml).unwrap();
        let period = doc.root_element();
        let adapt = child(period, "AdaptationSet").unwrap();
        let mut reps = adapt.children().filter(|n| n.is_element());
        let mut budget = CaptionBudget { segments: 4, bytes: 1024 };
        assert_eq!(budget.vtt(&[reps.next().unwrap(), adapt, period], BASE, 30.0).unwrap().len(), 3);
        assert!(budget.vtt(&[reps.next().unwrap(), adapt, period], BASE, 30.0).is_none());
        assert_eq!(budget.segments, 0);
    }

    #[test]
    fn unsupported_subtitle_segments_never_break_the_video() {
        for source in [
            r#"<SegmentTemplate duration="1" initialization="init.mp4" media="sub-$Number$.m4s"/>"#,
            r#"<SegmentTemplate duration="1" presentationTimeOffset="30" media="sub-$Number$.vtt"/>"#,
            r#"<SegmentTemplate duration="1" timescale="1000" media="sub-$Number$.vtt"/>"#,
            r#"<SegmentTemplate duration="1" media="same.vtt"/>"#,
            r#"<SegmentList><SegmentURL media="file.m4s"/></SegmentList>"#,
            r#"<SegmentList><SegmentURL media="file.vtt" mediaRange="7-3"/></SegmentList>"#,
        ] {
            assert!(with_vtt(source).subtitles.is_empty(), "{source}");
        }
    }

    #[test]
    fn open_timeline_ends_at_period_offset_plus_duration() {
        let text = r#"<MPD type="static" mediaPresentationDuration="PT6S"><Period><AdaptationSet mimeType="video/mp4"><SegmentTemplate timescale="1000" presentationTimeOffset="90000" media="$Time$.m4s"><SegmentTimeline><S t="90000" d="2000" r="-1"/></SegmentTimeline></SegmentTemplate><Representation id="v"/></AdaptationSet></Period></MPD>"#;
        let plan = parse(text, BASE).unwrap().video[0].plan().unwrap();
        assert_eq!(plan.segments.iter().map(|s| s.url.as_str()).collect::<Vec<_>>(), vec![
            "https://cdn.test/dash/90000.m4s", "https://cdn.test/dash/92000.m4s", "https://cdn.test/dash/94000.m4s"
        ]);
    }

    #[test]
    fn mpd_level_base_url_resolves_single_file_representation() {
        let text = r#"<MPD type="static" mediaPresentationDuration="PT6S"><BaseURL>movie.mp4</BaseURL><Period><AdaptationSet mimeType="video/mp4"><Representation id="v"><SegmentBase indexRange="0-10"/></Representation></AdaptationSet></Period></MPD>"#;
        let plan = parse(text, BASE).unwrap().video[0].plan().unwrap();
        assert_eq!(plan.segments.len(), 1);
        assert!(plan.segments[0].whole_file);
        assert_eq!(plan.segments[0].url, "https://cdn.test/dash/movie.mp4");
    }

    #[test]
    fn iso_durations() {
        assert_eq!(parse_iso_duration("PT30S"), Some(30.0));
        assert_eq!(parse_iso_duration("PT1H2M3.5S"), Some(3723.5));
        assert_eq!(parse_iso_duration("P1DT1H"), Some(90_000.0));
        assert_eq!(parse_iso_duration("PT10M"), Some(600.0));
        assert_eq!(parse_iso_duration("30S"), None);
        assert_eq!(parse_iso_duration("PT3"), None);
    }

    #[test]
    fn template_expansion() {
        assert_eq!(expand_template("seg-$Number$.m4s", "v1", 100, 7, 0), "seg-7.m4s");
        assert_eq!(expand_template("$RepresentationID$/$Number%05d$.m4s", "720p", 100, 42, 0), "720p/00042.m4s");
        assert_eq!(expand_template("t$Time$-$Bandwidth$", "r", 2500, 1, 90000), "t90000-2500");
        assert_eq!(expand_template("a$$b", "r", 1, 1, 1), "a$b");
        assert_eq!(expand_template("x$Unknown$y", "r", 1, 1, 1), "x$Unknown$y");
        assert_eq!(expand_template("lone$", "r", 1, 1, 1), "lone$");
    }

    #[test]
    fn number_template_with_start_number_and_duration() {
        let text = mpd(
            "<Period><AdaptationSet mimeType=\"video/mp4\" codecs=\"avc1.64001f\">\
<SegmentTemplate timescale=\"1000\" duration=\"4000\" startNumber=\"5\" initialization=\"$RepresentationID$/init.mp4\" \
media=\"$RepresentationID$/s$Number$.m4s\"/>\
<Representation id=\"hd\" bandwidth=\"2000000\" width=\"1280\" height=\"720\"/></AdaptationSet></Period>",
        );
        let d = parse(&text, BASE).unwrap();
        assert_eq!(d.video.len(), 1);
        assert_eq!(d.video[0].id, "v0.0");
        assert_eq!(d.video[0].height, Some(720));
        assert_eq!(d.video[0].codecs.as_deref(), Some("avc1.64001f"));
        let p = d.video[0].plan().unwrap();
        // 30 s / 4 s = 8 segments (the last is short), numbered from 5.
        assert_eq!(p.segments.len(), 8);
        assert_eq!(p.segments[0].url, "https://cdn.test/dash/hd/s5.m4s");
        assert_eq!(p.segments[7].url, "https://cdn.test/dash/hd/s12.m4s");
        assert_eq!(p.init.as_ref().unwrap().url, "https://cdn.test/dash/hd/init.mp4");
        assert!(p.fmp4);
        assert_eq!(p.items().len(), 9);
    }

    /// How many segments a video of `length` has in segments of `d` ticks, and whether the last one may not exist.
    fn counted(length: &str, timescale: &str, d: u64) -> (usize, bool) {
        let text = format!(
            r#"<MPD type="static" mediaPresentationDuration="{length}"><Period><AdaptationSet mimeType="video/mp4"><SegmentTemplate timescale="{timescale}" duration="{d}" media="$Number$.m4s"/><Representation id="v"/></AdaptationSet></Period></MPD>"#
        );
        let plan = parse(&text, BASE).unwrap().video[0].plan().unwrap();
        (plan.segments.len(), plan.last_optional)
    }

    #[test]
    fn a_rounded_duration_leaves_the_last_segment_to_the_server() {
        // 67 segments of 2.002 s are 134.134 s. Written with one decimal that is 134.2, which leaves room for a 68th.
        assert_eq!(counted("PT2M14.2S", "1000", 2002), (68, true));
        assert_eq!(counted("PT134.2S", "24000", 48048), (68, true));
        // Ticks of a whole second are longer than what is left.
        assert_eq!(counted("PT6.1S", "1", 2), (4, true));
        assert_eq!(counted("PT6.1S", "1", 1), (7, true));
        assert_eq!(counted("PT6S", "1", 1), (6, false));
        // The exact duration has no 68th.
        assert_eq!(counted("PT134.134S", "1000", 2002), (67, false));
        // More is left than rounding explains: a short last segment that has to be there.
        assert_eq!(counted("PT134.3S", "1000", 2002), (68, false));
        assert_eq!(counted("PT134.14S", "1000", 2002), (68, true));
        // Written to the millisecond, rounding doesn't explain 6 or 66 of them.
        assert_eq!(counted("PT134.140S", "1000", 2002), (68, false));
        assert_eq!(counted("PT134.200S", "24000", 48048), (68, false));
        assert_eq!(counted("PT134.145S", "1000", 2002), (68, false));
        // Part of a tick is still a segment.
        assert_eq!(counted("PT30.4S", "1", 10), (4, false));
        // As floats, 4.35 * 100 is 434.99999999999994 and 0.07 * 100 is 7.000000000000001.
        assert_eq!(counted("PT4.35S", "100", 435), (1, false));
        assert_eq!(counted("PT0.07S", "100", 7), (1, false));
        assert_eq!(counted("PT0.5S", "1", 10), (1, false));
    }

    #[test]
    fn an_open_timeline_leaves_its_rounded_end_to_the_server() {
        // The last length leaves a part of one tick.
        for (length, timescale, offset, d, count, optional) in [
            ("PT134.2S", 1000, 0, 2002, 68, true),
            ("PT134.2S", 1000, 500_000, 2002, 68, true),
            ("PT134.3S", 1000, 0, 2002, 68, false),
            ("PT6.006006S", 90_000, 0, 180_180, 4, true),
        ] {
            let text = format!(
                r#"<MPD type="static" mediaPresentationDuration="{length}"><Period><AdaptationSet mimeType="video/mp4"><SegmentTemplate timescale="{timescale}" presentationTimeOffset="{offset}" media="$Time$.m4s"><SegmentTimeline><S t="{offset}" d="{d}" r="-1"/></SegmentTimeline></SegmentTemplate><Representation id="v"/></AdaptationSet></Period></MPD>"#
            );
            let plan = parse(&text, BASE).unwrap().video[0].plan().unwrap();
            assert_eq!((plan.segments.len(), plan.last_optional), (count, optional), "{length} {offset}");
        }
    }

    #[test]
    fn time_template_with_repeats_and_open_repeat() {
        let text = mpd(
            "<Period><AdaptationSet contentType=\"video\">\
<SegmentTemplate timescale=\"1000\" media=\"v-$Time$.m4s\" initialization=\"i.mp4\">\
<SegmentTimeline><S t=\"0\" d=\"4000\" r=\"2\"/><S d=\"2000\"/><S t=\"14000\" d=\"8000\" r=\"-1\"/></SegmentTimeline>\
</SegmentTemplate><Representation id=\"a\" bandwidth=\"1\" height=\"360\"/></AdaptationSet></Period>",
        );
        let p = parse(&text, BASE).unwrap().video[0].plan().unwrap();
        // 3 x 4 s, 1 x 2 s, then from 14 s to the end at 30 s in steps of 8 s: ceil(16/8) = 2.
        assert_eq!(
            urls(&p),
            vec![
                "https://cdn.test/dash/v-0.m4s",
                "https://cdn.test/dash/v-4000.m4s",
                "https://cdn.test/dash/v-8000.m4s",
                "https://cdn.test/dash/v-12000.m4s",
                "https://cdn.test/dash/v-14000.m4s",
                "https://cdn.test/dash/v-22000.m4s",
            ]
        );
    }

    #[test]
    fn timeline_numbers_continue_from_start_number() {
        let text = mpd(
            "<Period><AdaptationSet contentType=\"video\"><SegmentTemplate timescale=\"1\" startNumber=\"10\" \
media=\"s$Number$.m4s\"><SegmentTimeline><S t=\"0\" d=\"10\" r=\"1\"/></SegmentTimeline></SegmentTemplate>\
<Representation id=\"a\" bandwidth=\"1\"/></AdaptationSet></Period>",
        );
        let p = parse(&text, BASE).unwrap().video[0].plan().unwrap();
        assert_eq!(urls(&p), vec!["https://cdn.test/dash/s10.m4s", "https://cdn.test/dash/s11.m4s"]);
    }

    #[test]
    fn invalid_segment_list_ranges_cannot_become_whole_file_requests() {
        for element in [
            format!(r#"<Initialization range="0-{}"/><SegmentURL media="one.m4s"/>"#, u64::MAX),
            format!(r#"<SegmentURL media="one.m4s" mediaRange="0-{}"/>"#, u64::MAX),
            r#"<SegmentURL media="one.m4s" mediaRange="99-10"/>"#.to_string(),
        ] {
            let text = mpd(&format!(
                r#"<Period><AdaptationSet contentType="video"><SegmentList>{element}</SegmentList><Representation/></AdaptationSet></Period>"#
            ));
            assert!(matches!(parse(&text, BASE), Err(StreamError::Unsupported)));
        }
    }

    #[test]
    fn timeline_arithmetic_must_fit_u64() {
        let max = u64::MAX;
        let plan = |start, timeline: &str| {
            let text = mpd(&format!(
                r#"<Period><AdaptationSet contentType="video"><SegmentTemplate startNumber="{start}" media="$Number$-$Time$.m4s"><SegmentTimeline>{timeline}</SegmentTimeline></SegmentTemplate><Representation/></AdaptationSet></Period>"#
            ));
            parse(&text, BASE).unwrap().video[0].plan()
        };
        let last = plan(max, r#"<S d="1"/>"#).unwrap();
        assert_eq!(last.segments[0].url, format!("https://cdn.test/dash/{max}-0.m4s"));
        assert_eq!(plan(max, r#"<S d="1" r="1"/>"#), Err(StreamError::Unsupported));
        assert_eq!(plan(1, &format!(r#"<S t="{max}" d="2"/>"#)), Err(StreamError::Unsupported));
        let open = plan(1, &format!(r#"<S d="{max}" r="-1"/>"#)).unwrap();
        assert_eq!(open.segments.len(), 1);
    }

    #[test]
    fn out_of_range_timing_attributes_cannot_use_defaults() {
        let too_large = u128::from(u64::MAX) + 1;
        for template in [
            format!(r#"startNumber="{too_large}" duration="10"/>"#),
            format!(r#"presentationTimeOffset="{too_large}" duration="10"/>"#),
            format!(r#"><SegmentTimeline><S t="{too_large}" d="10"/></SegmentTimeline></SegmentTemplate>"#),
            format!(r#"><SegmentTimeline><S d="10" r="{too_large}"/></SegmentTimeline></SegmentTemplate>"#),
        ] {
            let text = mpd(&format!(
                r#"<Period><AdaptationSet contentType="video"><SegmentTemplate media="$Number$.m4s" {template}<Representation/></AdaptationSet></Period>"#
            ));
            assert!(matches!(parse(&text, BASE), Err(StreamError::Unsupported)));
        }
    }

    #[test]
    fn fixed_duration_arithmetic_must_fit_u64() {
        for (start, duration, timescale) in [(u64::MAX, 10, "1"), (1, u64::MAX, "2000000000000000000")] {
            let text = mpd(&format!(
                r#"<Period><AdaptationSet contentType="video"><SegmentTemplate startNumber="{start}" duration="{duration}" timescale="{timescale}" media="$Number$-$Time$.m4s"/><Representation/></AdaptationSet></Period>"#
            ));
            assert_eq!(parse(&text, BASE).unwrap().video[0].plan(), Err(StreamError::Unsupported));
        }
    }

    #[test]
    fn segment_list_with_ranges() {
        let text = mpd(
            "<Period><AdaptationSet mimeType=\"video/mp4\"><Representation id=\"a\" bandwidth=\"5\" height=\"480\">\
<SegmentList duration=\"10\"><Initialization sourceURL=\"init.mp4\" range=\"0-99\"/>\
<SegmentURL media=\"one.m4s\"/><SegmentURL media=\"big.mp4\" mediaRange=\"100-199\"/></SegmentList>\
</Representation></AdaptationSet></Period>",
        );
        let p = parse(&text, BASE).unwrap().video[0].plan().unwrap();
        assert_eq!(p.init.as_ref().unwrap().range, Some((0, 100)));
        assert_eq!(p.segments.len(), 2);
        assert_eq!(p.segments[0].url, "https://cdn.test/dash/one.m4s");
        assert_eq!(p.segments[1].range, Some((100, 100)));
    }

    #[test]
    fn base_urls_nest() {
        let text = mpd(
            "<BaseURL>https://root.test/m/</BaseURL><Period><BaseURL>p1/</BaseURL><AdaptationSet mimeType=\"video/mp4\">\
<BaseURL>a/</BaseURL><Representation id=\"r\" bandwidth=\"5\" height=\"480\"><BaseURL>rep/</BaseURL>\
<SegmentTemplate timescale=\"1\" duration=\"30\" media=\"s$Number$.m4s\"/></Representation></AdaptationSet></Period>",
        );
        let p = parse(&text, BASE).unwrap().video[0].plan().unwrap();
        assert_eq!(urls(&p), vec!["https://root.test/m/p1/a/rep/s1.m4s"]);
    }

    #[test]
    fn segment_base_with_index_range_is_one_whole_file() {
        let text = mpd(
            "<Period><AdaptationSet mimeType=\"video/mp4\"><Representation id=\"r\" bandwidth=\"5\" height=\"480\">\
<BaseURL>movie.mp4</BaseURL><SegmentBase indexRange=\"100-500\"><Initialization range=\"0-99\"/></SegmentBase>\
</Representation></AdaptationSet></Period>",
        );
        let p = parse(&text, BASE).unwrap().video[0].plan().unwrap();
        assert_eq!(p.segments.len(), 1);
        assert_eq!(p.segments[0].url, "https://cdn.test/dash/movie.mp4");
        assert!(p.segments[0].whole_file);
        assert!(p.init.is_none());
    }

    #[test]
    fn video_and_audio_sets_and_title() {
        let text = mpd(
            "<ProgramInformation><Title> My film </Title></ProgramInformation><Period>\
<AdaptationSet mimeType=\"video/mp4\"><SegmentTemplate timescale=\"1\" duration=\"10\" media=\"v$RepresentationID$-$Number$.m4s\"/>\
<Representation id=\"lo\" bandwidth=\"500\" height=\"360\"/><Representation id=\"hi\" bandwidth=\"2000\" height=\"720\"/></AdaptationSet>\
<AdaptationSet mimeType=\"audio/mp4\" lang=\"en\"><SegmentTemplate timescale=\"1\" duration=\"10\" media=\"a-$Number$.m4s\"/>\
<Representation id=\"a1\" bandwidth=\"64\"/><Representation id=\"a2\" bandwidth=\"128\"/></AdaptationSet>\
<AdaptationSet mimeType=\"text/vtt\"><Representation id=\"t\" bandwidth=\"1\"/></AdaptationSet></Period>",
        );
        let d = parse(&text, BASE).unwrap();
        assert_eq!(d.title.as_deref(), Some("My film"));
        assert_eq!(d.video.iter().map(|v| v.id.as_str()).collect::<Vec<_>>(), vec!["v0.0", "v0.1"]);
        assert_eq!(d.audio.len(), 1);
        assert_eq!(d.audio[0].index, 1);
        assert_eq!(d.audio[0].lang.as_deref(), Some("en"));
        assert_eq!(d.audio[0].best().unwrap().bandwidth, 128);
        assert_eq!(d.audio[0].reps[1].id, "a1.1");
        assert_eq!(d.duration_sec, 30.0);
    }

    #[test]
    fn dynamic_is_live() {
        let text = "<MPD type=\"dynamic\" mediaPresentationDuration=\"PT30S\"><Period/></MPD>";
        assert_eq!(parse(text, BASE), Err(StreamError::Live));
    }

    #[test]
    fn content_protection_is_protected() {
        let text = mpd(
            "<Period><AdaptationSet mimeType=\"video/mp4\"><ContentProtection schemeIdUri=\"urn:mpeg:dash:mp4protection:2011\" value=\"cenc\"/>\
<SegmentTemplate timescale=\"1\" duration=\"10\" media=\"s$Number$.m4s\"/><Representation id=\"r\" bandwidth=\"1\"/></AdaptationSet></Period>",
        );
        assert_eq!(parse(&text, BASE), Err(StreamError::Protected));
    }

    #[test]
    fn continuous_periods_keep_one_init_and_the_complete_timeline() {
        let first = r#"<Period><AdaptationSet mimeType="video/mp4" codecs="avc1.64001f"><Representation id="v"><SegmentTemplate initialization="init.mp4" media="a-$Time$.m4s"><SegmentTimeline><S t="0" d="5" r="-1"/></SegmentTimeline></SegmentTemplate></Representation></AdaptationSet></Period>"#;
        let next = r#"<Period start="PT10S"><AdaptationSet mimeType="video/mp4" codecs="avc1.64001f"><Representation id="v"><SegmentTemplate presentationTimeOffset="10" initialization="init.mp4" media="b-$Time$.m4s"><SegmentTimeline><S t="10" d="10" r="1"/></SegmentTimeline></SegmentTemplate></Representation></AdaptationSet></Period>"#;
        let join = |tail: &str| parse(&mpd(&format!("{first}{tail}")), BASE);
        let d = join(next).unwrap();
        let plan = d.video[0].plan().unwrap();
        assert_eq!(plan.duration_sec, 30.0);
        assert_eq!(plan.items().len(), 5);
        assert_eq!(urls(&plan), ["a-0", "a-5", "b-10", "b-20"].map(|n| format!("https://cdn.test/dash/{n}.m4s")));
        for invalid in [
            next.replace("init.mp4", "other.mp4"),
            next.replace("video/mp4", "video/mp2t"),
            next.replace("video/mp4", "video/webm"),
            next.replace("avc1", "hvc1"),
            next.replace("t=\"10\" d", "t=\"0\" d"),
            next.replace("Offset=\"10\"", "Offset=\"0\""),
            next.replace("PT10S", "PT11S"),
            next.replace("r=\"1\"", "r=\"2\""),
            next.replace("PT10S", "PT10S\" duration=\"PT19S"),
        ] {
            assert_eq!(join(&invalid), Err(StreamError::Unsupported), "{invalid}");
        }
        assert_eq!(join(&next.replace("<Representation", "<ContentProtection/><Representation")), Err(StreamError::Protected));
    }

    #[test]
    fn webm_representation_keeps_its_container_without_guessing_from_codec() {
        let text = mpd(r#"<Period><AdaptationSet mimeType="video/webm"><Representation id="v" codecs="vp09"><BaseURL>opaque</BaseURL></Representation></AdaptationSet></Period>"#);
        assert!(parse(&text, BASE).unwrap().video[0].webm);
        assert!(!parse(&text.replace("video/webm", "video/mp4"), BASE).unwrap().video[0].webm);
        assert!(parse(&text.replace("video/webm", "audio/webm"), BASE).unwrap().audio[0].reps[0].webm);
        assert!(parse(&text.replace("mimeType=\"video/webm\"", "contentType=\"video\"")
            .replace("opaque", "clip.webm?version=1"), BASE).unwrap().video[0].webm);
    }

    #[test]
    fn odd_manifests_are_unsupported() {
        assert_eq!(parse("not xml", BASE), Err(StreamError::Unsupported));
        assert_eq!(parse("<html/>", BASE), Err(StreamError::Unsupported));
        let two = mpd("<Period><AdaptationSet mimeType=\"video/mp4\"/></Period><Period/>");
        assert_eq!(parse(&two, BASE), Err(StreamError::Unsupported));
        let no_dur = "<MPD type=\"static\"><Period><AdaptationSet mimeType=\"video/mp4\"/></Period></MPD>";
        assert_eq!(parse(no_dur, BASE), Err(StreamError::Unsupported));
        let dtd = "<!DOCTYPE MPD [<!ENTITY a \"b\">]><MPD type=\"static\" mediaPresentationDuration=\"PT1S\"><Period/></MPD>";
        assert_eq!(parse(dtd, BASE), Err(StreamError::Unsupported));
    }

    #[test]
    fn too_many_segments_are_refused() {
        let text = mpd(
            "<Period><AdaptationSet mimeType=\"video/mp4\"><SegmentTemplate timescale=\"1000\" duration=\"1\" media=\"s$Number$.m4s\"/>\
<Representation id=\"r\" bandwidth=\"1\"/></AdaptationSet></Period>",
        );
        // 30 s at 1 ms per segment is 30,000 segments.
        let d = parse(&text, BASE).unwrap();
        assert_eq!(d.video[0].plan(), Err(StreamError::Unsupported));
    }
}
