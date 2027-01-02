//! Clear, finite Smooth Streaming presentations. Keep each choice bound to the
//! same rendition and fragment clock when the engine reads the manifest again.
use super::smooth_init::{Codec, Init};
use super::{plan, Resolved, Segment, StreamError, StreamKind, StreamSpec, TrackPlan, TrackRole, MAX_SEGMENTS};
use super::StreamError::Unsupported;
use roxmltree::Node;

struct Rendition {
    id: String,
    init: Init,
    lang: Option<String>,
    rate: u64,
    template: String,
    times: std::sync::Arc<[u64]>,
}

struct Presentation {
    seconds: f64,
    video: Vec<Rendition>,
    audio: Vec<Rendition>,
}

fn number<T: std::str::FromStr>(node: Node, key: &str) -> Result<T, StreamError> {
    node.attribute(key).ok_or(Unsupported)?.parse().map_err(|_| Unsupported)
}

fn setup(q: Node, video: bool) -> Option<Codec> {
    let raw = q.attribute("CodecPrivateData").unwrap_or("");
    if raw.len() > 8192 || !raw.bytes().all(|b| b.is_ascii_hexdigit()) || raw.len() % 2 != 0 { return None; }
    let bytes = (0..raw.len()).step_by(2).map(|i| u8::from_str_radix(&raw[i..i+2], 16).ok()).collect::<Option<Vec<_>>>()?;
    match q.attribute("FourCC")?.to_ascii_uppercase().as_str() {
        "H264" | "AVC1" if video => {
            let width = number(q, "MaxWidth").ok()?;
            let height = number(q, "MaxHeight").ok()?;
            if width == 0 || height == 0 || q.attribute("NALUnitLengthField").is_some_and(|n| n != "4") { return None; }
            let nals = bytes.strip_prefix(&[0,0,0,1])?;
            let split = nals.windows(4).position(|w| w == [0,0,0,1])?;
            let (sps, pps) = (&nals[..split], &nals[split+4..]);
            if sps.len() < 4 || pps.len() < 2 || sps[0] & 0x9f != 7 || pps[0] & 0x9f != 8
                || pps.windows(3).any(|w| w == [0,0,1]) { return None; }
            Some(Codec::H264 { width, height, sps: sps.to_vec(), pps: pps.to_vec() })
        }
        "AAC" | "AACL" if !video => {
            let channels: u16 = number(q, "Channels").ok()?;
            let sample_rate: u16 = number(q, "SamplingRate").ok()?;
            if !(1..=2).contains(&channels) { return None; }
            // AudioSpecificConfig for AAC-LC, indexed sample frequency and mono/stereo.
            let rates = [64000,48000,44100,32000,24000,22050,16000,12000,11025,8000,7350];
            let index = rates.iter().position(|&r| r == sample_rate)? as u16 + 2;
            let config = ((2u16 << 11) | (index << 7) | (channels << 3)).to_be_bytes().to_vec();
            // Some encoders explicitly signal SBR absent after the two-byte config.
            if !bytes.is_empty() && bytes != config && bytes.strip_suffix(&[0x56, 0xe5, 0]) != Some(config.as_slice()) {
                return None;
            }
            Some(Codec::Aac { sample_rate, channels, config })
        }
        _ => None,
    }
}

fn parse(text: &str, url: &str) -> Result<Presentation, StreamError> {
    let doc = roxmltree::Document::parse_with_options(text, roxmltree::ParsingOptions {
        nodes_limit: 100_000, ..Default::default()
    }).map_err(|_| Unsupported)?;
    let root = doc.root_element();
    if !root.has_tag_name("SmoothStreamingMedia") { return Err(Unsupported); }
    if doc.descendants().any(|n| matches!(n.tag_name().name(), "Protection" | "ProtectionHeader" | "ContentProtection")) {
        return Err(StreamError::Protected);
    }
    if root.attribute("IsLive").is_some_and(|s| !s.eq_ignore_ascii_case("false") && s != "0") {
        return Err(StreamError::Live);
    }
    let clock: u32 = number_or(root, "TimeScale", 10_000_000)?;
    let duration: u64 = number(root, "Duration")?;
    if clock == 0 || duration == 0 { return Err(Unsupported); }
    let seconds = duration as f64 / f64::from(clock);
    let mut result = Presentation { seconds, audio: vec![], video: vec![] };
    let base = reqwest::Url::parse(url).map_err(|_| Unsupported)?;
    let mut budget = MAX_SEGMENTS * 4;
    let mut ids = std::collections::HashSet::new();
    for stream in root.children().filter(|n| n.has_tag_name("StreamIndex")) {
        let video = match stream.attribute("Type") {
            Some("video") => true, Some("audio") => false, Some("text") => continue, _ => return Err(Unsupported),
        };
        let timescale = number_or(stream, "TimeScale", clock)?;
        if timescale == 0 { return Err(Unsupported); }
        let mut times = Vec::new();
        let mut end: u64 = 0;
        for chunk in stream.children().filter(|n| n.has_tag_name("c")) {
            let step: u64 = number(chunk, "d")?;
            let repeat = number_or(chunk, "r", 1usize)?;
            // Smooth counts the first fragment in r, unlike a DASH timeline.
            if step == 0 || repeat == 0 || repeat > MAX_SEGMENTS - times.len()
                || number_or(chunk, "t", end)? != end { return Err(Unsupported); }
            budget = budget.checked_sub(repeat).ok_or(Unsupported)?;
            for _ in 0..repeat {
                times.push(end);
                end = end.checked_add(step).ok_or(Unsupported)?;
            }
        }
        if times.is_empty() || number_or(stream, "Chunks", times.len())? != times.len()
            || (end as f64 / f64::from(timescale) - seconds).abs() > 0.1 { return Err(Unsupported); }
        let moments = plan::identity("st1", &format!("{times:?}"));
        let times: std::sync::Arc<[u64]> = times.into();
        let raw = stream.attribute("Url").ok_or(Unsupported)?;
        if raw.len() > 2048 { return Err(Unsupported); }
        let pattern = raw.replace("{Bitrate}", "{bitrate}").replace("{start time}", "{start_time}");
        if pattern.matches("{start_time}").count() != 1 || pattern.matches("{bitrate}").count() > 1 { return Err(Unsupported); }
        if !pattern.contains("{bitrate}") && stream.children().filter(|n| n.has_tag_name("QualityLevel")).nth(1).is_some() {
            return Err(Unsupported);
        }
        let list = if video { &mut result.video } else { &mut result.audio };
        let old = list.len();
        for q in stream.children().filter(|n| n.has_tag_name("QualityLevel")) {
            let Some(codec) = setup(q, video) else { continue };
            let rate: u64 = number(q, "Bitrate")?;
            if rate == 0 || ids.len() >= 128 { return Err(Unsupported); }
            let path = pattern.replace("{bitrate}", &rate.to_string()).replace("{start_time}", "__MGL_TIME__");
            if path.contains(['{','}']) || path.matches("__MGL_TIME__").count() != 1 { return Err(Unsupported); }
            let target = base.join(&path).map_err(|_| Unsupported)?;
            if target.origin() != base.origin() || !matches!(target.scheme(), "http" | "https")
                || !target.username().is_empty() || target.password().is_some() || target.fragment().is_some()
                || target.as_str().len() > 2048 || !target.as_str().contains("__MGL_TIME__") { return Err(Unsupported); }
            let template = target.to_string();
            let lang = stream.attribute("Language").map(|s| s.chars().take(40).collect::<String>());
            let init = Init { timescale, duration: end, codec };
            let id = plan::identity(if video { "sv1" } else { "sa1" }, &format!("{:?}", (&init, &lang, rate, &moments, &template)));
            if !ids.insert(id.clone()) { return Err(Unsupported); }
            list.push(Rendition { id, init, lang, rate, template, times: times.clone() });
        }
        if list.len() == old { return Err(Unsupported); }
    }
    if ids.is_empty() { return Err(StreamError::Empty); }
    Ok(result)
}

fn number_or<T: std::str::FromStr>(n: Node, key: &str, default: T) -> Result<T, StreamError> {
    if n.attribute(key).is_some() { number(n, key) } else { Ok(default) }
}

impl Presentation {
    fn choices(&self) -> &[Rendition] {
        if self.video.is_empty() { &self.audio } else { &self.video }
    }

    fn variant(&self, r: &Rendition) -> plan::VariantOut {
        let (width, height, codec, audio) = match r.init.codec {
            Codec::H264 { width, height, .. } => (Some(width.into()), Some(height.into()), "avc1", !self.audio.is_empty()),
            Codec::Aac { .. } => (None, None, "mp4a.40.2", false),
        };
        let default = if audio { self.audio[0].id.as_str() } else { "" };
        plan::VariantOut {
            id: format!("{}:{default}", r.id), width, height, bandwidth: r.rate, codecs: Some(codec.into()),
            est_bytes: plan::est_bytes(r.rate, self.seconds), audio_track_ids: None, mixed_audio: None,
            audio: if audio { "separate" } else if height.is_some() { "none" } else { "muxed" },
        }
    }
}

pub(super) fn probe(text: &str, url: &str) -> Result<plan::StreamProbe, StreamError> {
    let p = parse(text, url)?;
    let mut variants = p.choices().iter().map(|r| p.variant(r)).collect::<Vec<_>>();
    plan::sort_variants(&mut variants);
    let audio_tracks = if p.video.is_empty() { vec![] } else {
        p.audio.iter().map(|a| plan::AudioOut {
            id: a.id.clone(), lang: a.lang.clone(), name: None, bandwidth: Some(a.rate), codecs: Some("mp4a.40.2".into())
        }).collect()
    };
    Ok(plan::StreamProbe { kind: StreamKind::Smooth, duration_sec: p.seconds, title: None,
        variants, audio_tracks, subtitle_tracks: vec![] })
}

fn track(r: &Rendition, role: TrackRole) -> TrackPlan {
    let items = r.times.iter().map(|time| Segment::plain(r.template.replace("__MGL_TIME__", &time.to_string()))).collect();
    TrackPlan { role, items, init_items: 0, smooth: Some(r.init.clone()), fmp4: true, last_optional: false, gaps: vec![] }
}

pub(super) fn resolve(text: &str, url: &str, spec: &StreamSpec) -> Result<Resolved, StreamError> {
    let p = parse(text, url)?;
    let (key, default) = spec.variant_id.split_once(':').ok_or(Unsupported)?;
    let main = p.choices().iter().find(|r| r.id == key).ok_or(Unsupported)?;
    let variant = p.variant(main);
    let mut rate = main.rate;
    let (tracks, audio_language) = if variant.audio == "separate" {
        let id = spec.audio_id.as_deref().unwrap_or(default);
        let sound = p.audio.iter().find(|a| a.id == id).ok_or(Unsupported)?;
        rate = rate.checked_add(sound.rate).ok_or(Unsupported)?;
        (vec![track(main, TrackRole::Video), track(sound, TrackRole::Audio)], sound.lang.clone())
    } else {
        if spec.audio_id.is_some() || !default.is_empty() { return Err(Unsupported); }
        let role = if p.video.is_empty() { TrackRole::SoundOnly } else { TrackRole::Main };
        (vec![track(main, role)], main.lang.clone())
    };
    Ok(Resolved { tracks, audio_language, tagged_aac_audio_only: false,
        duration_sec: p.seconds, height: variant.height, est_bytes: plan::est_bytes(rate, p.seconds) })
}

#[cfg(test)]
mod tests {
    use super::*;
    const BASE: &str = "https://example.test/clear.ism/Manifest";
    const VIDEO: &str = r#"<SmoothStreamingMedia MajorVersion="2" Duration="100000000">
      <StreamIndex Type="video" Chunks="2" Url="QualityLevels({bitrate})/Fragments(video={start time})">
      <QualityLevel Bitrate="300000" FourCC="H264" MaxWidth="320" MaxHeight="180" CodecPrivateData="000000016764000dacb202833f3e0220000003002000000601e285490000000168ebccb22c"/>
      <c d="60000000"/><c d="40000000"/></StreamIndex></SmoothStreamingMedia>"#;
    const SOUND: &str = r#"<StreamIndex Type="audio" Language="en" Url="a/{Bitrate}/{start_time}">
      <QualityLevel FourCC="AACL" Channels="2" SamplingRate="44100" Bitrate="64000" CodecPrivateData="1210"/>
      <c d="50000000" r="2"/></StreamIndex>"#;
    fn both() -> String { VIDEO.replace("</SmoothStreamingMedia>", &format!("{SOUND}</SmoothStreamingMedia>")) }

    #[test]
    fn smooth_clear_video_and_audio_keep_clocks_and_selection() {
        let manifest = both();
        let p = probe(&manifest, BASE).unwrap();
        let choice = StreamSpec { kind: StreamKind::Smooth, variant_id: p.variants[0].id.clone(), audio_id: None };
        assert_eq!(p.audio_tracks[0].lang.as_deref(), Some("en"));
        let output = resolve(&manifest, BASE, &choice).unwrap();
        assert_eq!(output.tracks.len(), 2);
        assert_eq!(output.tracks[0].items[1].url, "https://example.test/clear.ism/QualityLevels(300000)/Fragments(video=60000000)");
        assert_eq!(output.tracks[1].items[1].url, "https://example.test/clear.ism/a/64000/50000000");
        assert!(output.tracks.iter().all(|t| t.smooth.is_some() && t.init_items == 0));
        assert!(resolve(VIDEO, BASE, &choice).is_err());
        assert!(resolve(&manifest.replace("300000", "500000"), BASE, &choice).is_err());
        assert!(resolve(&manifest.replace("Language=\"en\"", "Language=\"es\""), BASE, &choice).is_err());
    }

    #[test]
    fn multiple_qualities_must_not_share_a_static_url() {
        let q = VIDEO.lines().find(|line| line.contains("<QualityLevel ")).unwrap();
        let two = VIDEO.replace(q, &format!("{q}{}", q.replace("300000", "500000")));
        assert_eq!(probe(&two, BASE).unwrap().variants.len(), 2);
        assert!(probe(&two.replace("{bitrate}", "static"), BASE).is_err());
    }

    #[test]
    fn smooth_accepts_explicit_absence_of_aac_sbr() {
        let sound = SOUND.replace("44100", "48000").replace("1210", "119056e500");
        let doc = format!(r#"<SmoothStreamingMedia Duration="100000000">{sound}</SmoothStreamingMedia>"#);
        let p = probe(&doc, BASE).unwrap();
        let choice = StreamSpec { kind: StreamKind::Smooth, variant_id: p.variants[0].id.clone(), audio_id: None };
        assert_eq!(resolve(&doc, BASE, &choice).unwrap().tracks[0].role, TrackRole::SoundOnly);
        assert!(probe(&doc.replace("56e500", "56e580"), BASE).is_err());
    }

    #[test]
    fn smooth_rejects_unsafe_clocks_and_ambiguous_templates() {
        assert_eq!(probe(&VIDEO.replace("<c d=", "<Protection/><c d="), BASE), Err(StreamError::Protected));
        assert_eq!(probe(&VIDEO.replace("MajorVersion", "IsLive=\"TRUE\" MajorVersion"), BASE), Err(StreamError::Live));
        for bad in [
            VIDEO.replace("40000000", "0"), VIDEO.replace("40000000", "18446744073709551615"),
            VIDEO.replace("d=\"40000000\"", "t=\"5\" d=\"40000000\""),
            VIDEO.replace("{start time}", "fixed"), VIDEO.replace("Chunks=\"2\"", "Chunks=\"4\""),
            VIDEO.replace("QualityLevels", "https://else.test/"), VIDEO.replace("d=\"40000000\"", "d=\"40000000\" r=\"20001\""),
            VIDEO.replace("0000000168", "0000000167"), VIDEO.replace("H264", "WVC1"),
            both().replace("1210", "fff0"),
        ] { assert!(probe(&bad, BASE).is_err(), "{bad}"); }
    }
}
