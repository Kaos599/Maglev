//! Pure decisions for stream downloads: what the probe reports, which variant a download uses, file names, size
//! estimates and where a stopped download continues. No IO.

use serde::Serialize;

use super::dash::{Dash, DashRep};
use super::hls::{AudioEntry, Master, Variant};
use super::{MediaPlan, StreamError, StreamKind, StreamSpec, TrackRole, MAX_SEGMENTS};
use crate::http_dl::sidecar::TrackSide;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct MixedAudio {
    pub default_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct VariantOut {
    pub id: String,
    pub height: Option<u32>,
    pub width: Option<u32>,
    pub bandwidth: u64,
    pub codecs: Option<String>,
    pub est_bytes: Option<u64>,
    /// `muxed` (audio inside), `separate` (its own track, joined at the end) or `none`.
    pub audio: &'static str,
    /// Original track IDs from this rendition's HLS audio group, for interactive selection.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_track_ids: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mixed_audio: Option<MixedAudio>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AudioOut {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub codecs: Option<String>,
    pub id: String,
    pub lang: Option<String>,
    pub name: Option<String>,
    pub bandwidth: Option<u64>,
}

/// The answer of `nativeProbeStream` (snake_case here; the module turns it into camelCase for JS).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StreamProbe {
    pub kind: StreamKind,
    pub title: Option<String>,
    pub duration_sec: f64,
    pub variants: Vec<VariantOut>,
    pub audio_tracks: Vec<AudioOut>,
    pub subtitle_tracks: Vec<super::captions::Caption>,
}

/// Longest duration a size is estimated for: 24 hours. A video-on-demand playlist that adds up to more has a wrong
/// duration (live streams are refused before this), and a size from it would refuse a download that fits.
pub const EST_MAX_DURATION_SEC: f64 = 24.0 * 3600.0;
/// Highest bitrate a size is estimated for: 400 Mbit/s, several times a high 8K stream. A larger `BANDWIDTH` is a
/// wrong figure, not a real stream.
pub const EST_MAX_BANDWIDTH_BPS: u64 = 400_000_000;

/// `bandwidth / 8 x duration`, or `None` when either is unknown or past what a real stream has (then the size is
/// unknown: the app does not refuse on it, and the download stops as Storage full only if it really runs out).
pub fn est_bytes(bandwidth_bps: u64, duration_sec: f64) -> Option<u64> {
    if bandwidth_bps == 0 || bandwidth_bps > EST_MAX_BANDWIDTH_BPS || !(duration_sec > 0.0) || duration_sec > EST_MAX_DURATION_SEC {
        return None;
    }
    Some((bandwidth_bps as f64 / 8.0 * duration_sec) as u64)
}

/// The estimate the engine keeps as the size (and checks space with), from `est_bytes` and the volume's total bytes:
/// `None` when it is larger than the whole volume, since no real file is (a wrong `BANDWIDTH` or duration under the
/// limits above can still give one). Together with `est_bytes` this is the one rule for stream estimates; the app's
/// `usableEstimate` (utils/admission.ts) drops the same estimates, so neither side refuses a download on it.
pub fn usable_est(est: Option<u64>, total: Option<u64>) -> Option<u64> {
    match (est, total) {
        (Some(0), _) => None,
        (Some(e), Some(t)) if t > 0 && e > t => None,
        _ => est,
    }
}

/// Height first (tallest on top, unknown last), then bandwidth. Stable.
pub fn sort_variants(v: &mut [VariantOut]) {
    v.sort_by(|a, b| b.height.cmp(&a.height).then(b.bandwidth.cmp(&a.bandwidth)));
}

/// More than 20,000 segments in a track is not supported.
pub fn check_count(n: usize) -> Result<(), StreamError> {
    if n > MAX_SEGMENTS {
        Err(StreamError::Unsupported)
    } else {
        Ok(())
    }
}

fn has_audio_codec(codecs: &str) -> bool {
    let c = codecs.to_ascii_lowercase();
    ["mp4a", "ac-3", "ec-3", "opus", "flac", "mp3", "vorbis"].iter().any(|p| c.contains(p))
}

// ---- HLS ----

/// The variant a probe reads a media playlist from: tallest, then highest bandwidth.
pub fn best_hls_variant<'a>(m: &'a Master, unavailable: &[&str]) -> Option<&'a Variant> {
    m.variants.iter().filter(|v| available(v, unavailable)).max_by_key(|v| (v.height.unwrap_or(0), v.bandwidth))
}

/// Match codec families, not substrings. Some masters list audio before video.
pub(super) fn hls_audio_codec(codecs: &str) -> bool {
    codecs.split(',').any(|token| {
        let family = token.trim().split('.').next().unwrap_or_default();
        matches!(
            family.to_ascii_lowercase().as_str(),
            "mp4a" | "aac" | "ac-3" | "ec-3" | "ac-4" | "ac3" | "eac3" | "opus" | "flac" | "alac" | "mp3" | "vorbis"
                | "dts" | "dtsc" | "dtse" | "dtsh" | "dtsl"
        )
    })
}

/// A declared group must resolve. A matching URI-less entry means in-band audio.
/// Without a group, omitted CODECS keeps the existing unverified single-stream fallback.
fn hls_audio_kind(m: &Master, v: &Variant, has_external: bool) -> &'static str {
    if has_external {
        return "separate";
    }
    if let Some(group) = &v.audio_group {
        return if !group.is_empty() && m.audio.iter().any(|a| &a.group == group && a.uri.is_none()) {
            "muxed"
        } else {
            "none"
        };
    }
    match v.codecs.as_deref() {
        None => "muxed",
        Some(codecs) if hls_audio_codec(codecs) => "muxed",
        Some(_) => "none",
    }
}

fn group_audio<'a>(m: &'a Master, v: &Variant) -> Vec<&'a AudioEntry> {
    match &v.audio_group {
        Some(g) => m.audio.iter().filter(|a| &a.group == g && a.uri.is_some()).collect(),
        None => Vec::new(),
    }
}

// IDs cross the bridge and are persisted. Keep addresses and credentials out of them.
pub(super) fn identity(kind: &str, parts: &str) -> String {
    use sha1w::ISha1;
    let mut hash = sha1w::Sha1::new();
    hash.update(kind.as_bytes());
    hash.update(parts.as_bytes());
    let bytes = hash.finish();
    let mut out = String::with_capacity(kind.len() + bytes.len() * 2);
    out.push_str(kind);
    for byte in bytes { use std::fmt::Write; write!(&mut out, "{byte:02x}").expect("writing to a string"); }
    out
}

fn audio_identity(a: &AudioEntry) -> String {
    identity("ha1", &format!("{:?}", (&a.uri, &a.identity_attrs)))
}

fn variant_identity(v: &Variant) -> String {
    identity("hv1", &format!("{:?}", (&v.uri, &v.identity_attrs)))
}

/// Only redact nonempty values in recognized signing fields. Keep the raw order, names,
/// path and every other query byte because these can select a different episode or language.
fn renewal_resource(uri: &str) -> Option<String> {
    let (base, query) = uri.split('#').next()?.split_once('?')?;
    let mut changed = false;
    let mut fields = Vec::new();
    for field in query.split('&') {
        if let Some((key, value)) = field.split_once('=') {
            if !value.is_empty() && matches!(key, "token" | "sig" | "signature" | "expires"
                | "X-Amz-Signature" | "X-Amz-Date" | "X-Amz-Expires" | "X-Goog-Signature" | "X-Goog-Date" | "X-Goog-Expires")
            {
                fields.push((key, true));
                changed = true;
                continue;
            }
        }
        fields.push((field, false));
    }
    changed.then(|| format!("{base:?}{fields:?}"))
}

/// The HLS stable ID alphabet is narrower than an arbitrary quoted-string.
fn stable_id(id: &str) -> bool {
    !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric() || b"+/=.-_".contains(&b))
}

/// An exact ID is sufficient for unchanged tracks, including saved choices from older builds.
/// A second ID permits renewal only for a unique declared stable ID in the same presentation.
/// Count the entire declaration set once, including tracks without renewable URLs.
fn track_ids<'a>(
    m: &Master,
    key: &str,
    tracks: impl Iterator<Item = (&'a [(String, String)], Option<&'a str>, String)>,
) -> Vec<String> {
    let mut counts = std::collections::HashMap::new();
    let tracks: Vec<_> = tracks.map(|(attrs, uri, exact)| {
        let mut stable = None;
        for (name, value) in attrs {
            if name == key {
                *counts.entry(value.as_str()).or_insert(0usize) += 1;
                stable = Some(value.as_str());
            }
        }
        (attrs, uri, exact, stable)
    }).collect();
    let scope = media_variant_id(&m.presentation_url);
    tracks.into_iter().map(|(attrs, uri, exact, stable)| {
        if !stable.is_some_and(|id| stable_id(id) && counts[id] == 1)
            || attrs.windows(2).any(|pair| pair[0].0 >= pair[1].0)
        {
            return exact;
        }
        let Some(resource) = uri.and_then(renewal_resource) else { return exact };
        let renewal = identity("hs1", &format!("{scope}{resource}{attrs:?}"));
        format!("{exact}~{renewal}")
    }).collect()
}

fn video_ids(m: &Master) -> Vec<String> {
    track_ids(m, "STABLE-VARIANT-ID", m.variants.iter().map(|v| (v.identity_attrs.as_slice(), Some(v.uri.as_str()), variant_identity(v))))
}

fn audio_ids(m: &Master) -> Vec<String> {
    track_ids(m, "STABLE-RENDITION-ID", m.audio.iter().map(|a| (a.identity_attrs.as_slice(), a.uri.as_deref(), audio_identity(a))))
}

/// Never upgrade an old exact-only choice to a renewable one during resolution.
fn track_matches(current: &str, saved: &str) -> bool {
    fn parts(s: &str) -> (&str, Option<&str>) {
        s.split_once('~').map_or((s, None), |(id, renewal)| (id, Some(renewal)))
    }
    let (exact, renewal) = parts(current);
    let (original, proof) = parts(saved);
    exact == original || (proof.is_some() && renewal == proof)
}

/// The previously inspected standalone media request; fragments are never sent in requests.
pub fn media_variant_id(url: &str) -> String {
    identity("hm1", url.split('#').next().unwrap_or(url))
}

/// A legacy positional ID cannot distinguish an old master from a standalone playlist.
pub fn matches_hls_media(url: &str, spec: &StreamSpec) -> bool {
    spec.audio_id.is_none() && spec.variant_id == media_variant_id(url)
}

/// An in-band selection keeps the complete declared set. The player cannot choose
/// a particular embedded language, so there must be one unambiguous default.
fn embedded_identity(m: &Master, v: &Variant) -> Option<String> {
    use std::fmt::Write;

    let Some(group) = &v.audio_group else { return Some("none".to_owned()) };
    let mut entries: Vec<_> = m.audio.iter().filter(|a| &a.group == group && a.uri.is_none()).collect();
    if group.is_empty() || entries.is_empty() || entries.iter().any(|a| a.name.as_deref().is_none_or(str::is_empty)) {
        return None;
    }
    entries.sort_unstable_by(|a, b| a.name.cmp(&b.name));
    if entries.windows(2).any(|pair| pair[0].name == pair[1].name)
        || (entries.len() > 1 && entries.iter().filter(|a| a.default).count() != 1)
    {
        return None;
    }
    // Persist a versioned sequence of counts and UTF-8 byte lengths independent of Rust Debug output.
    let mut fields = String::new();
    for a in entries {
        write!(&mut fields, "{}:{}:", u8::from(a.default), a.identity_attrs.len()).unwrap();
        for (key, value) in &a.identity_attrs {
            write!(&mut fields, "{}:{key}{}:{value}", key.len(), value.len()).unwrap();
        }
    }
    Some(identity("hi1", &fields))
}

/// When a group also advertises embedded audio, never assume the first external track is the default.
fn automatic_external(m: &Master, track: &AudioEntry) -> bool {
    let defaults = m.audio.iter().filter(|a| a.group == track.group && a.default).count();
    defaults <= 1 && (!m.audio.iter().any(|a| a.group == track.group && a.uri.is_none())
        || (track.default && defaults == 1))
}

/// Fragments never reach the server. Query parameters can select a rendition.
fn available(v: &Variant, unavailable: &[&str]) -> bool {
    !unavailable.contains(&v.uri.split('#').next().unwrap_or_default())
}

// The master describes a group, not a specific language. Only report a
// codec when all renditions agree and none advertises alternatives.
fn group_codec(m: &Master, group: &str) -> Option<String> {
    let mut value = None;
    for v in m.variants.iter().filter(|v| v.audio_group.as_deref() == Some(group)) {
        let mut tokens = v.codecs.as_deref()?.split(',').map(str::trim).filter(|c| hls_audio_codec(c));
        let codec = tokens.next()?;
        if tokens.next().is_some() || value.is_some_and(|s: &str| !s.eq_ignore_ascii_case(codec)) {
            return None;
        }
        value = Some(codec);
    }
    value.map(str::to_owned)
}

#[cfg(test)]
pub fn probe_hls_master(m: &Master, duration_sec: f64, interactive: bool) -> StreamProbe {
    probe_available_hls(m, duration_sec, interactive, &[])
}

/// Exclude unavailable qualities only after establishing uniqueness across the entire master.
pub fn probe_available_hls(m: &Master, duration_sec: f64, interactive: bool, unavailable: &[&str]) -> StreamProbe {
    let audio_ids = audio_ids(m);
    let mut groups = std::collections::HashMap::<&str, Vec<(&AudioEntry, &String)>>::new();
    for (a, id) in m.audio.iter().zip(&audio_ids).filter(|(a, _)| a.uri.is_some()) {
        groups.entry(&a.group).or_default().push((a, id));
    }
    let mut variants: Vec<VariantOut> = m.variants.iter().zip(video_ids(m))
        .filter(|(v, _)| available(v, unavailable))
        .map(|(v, video)| {
            let tracks = v.audio_group.as_deref().and_then(|g| groups.get(g)).map(Vec::as_slice).unwrap_or_default();
            let automatic = tracks.iter().find(|(a, _)| a.default).or_else(|| tracks.first());
            let suffix = match automatic {
                Some((a, id)) => automatic_external(m, a).then(|| (*id).clone()),
                None => embedded_identity(m, v),
            };
            let audio = hls_audio_kind(m, v, !tracks.is_empty());
            VariantOut {
                id: format!("{video}.{}", suffix.as_deref().unwrap_or("unresolved")),
                height: v.height,
                width: v.width,
                bandwidth: v.bandwidth,
                codecs: v.codecs.clone(),
                est_bytes: est_bytes(v.avg_bandwidth.unwrap_or(v.bandwidth), duration_sec),
                audio,
                audio_track_ids: Some(tracks.iter().map(|(_, id)| (*id).clone()).collect()),
                // Both clients otherwise send the first external ID as an explicit user choice.
                mixed_audio: tracks.first().filter(|(first, id)| {
                    suffix.as_ref() != Some(*id) || m.audio.iter().any(|a| a.group == first.group && a.uri.is_none())
                }).map(|_| MixedAudio { default_id: suffix }),
            }
        })
        .collect();
    variants.retain(|v| v.audio != "separate" || !super::incompatible_join_audio(v.codecs.as_deref()));
    sort_variants(&mut variants);
    let visible_audio: std::collections::HashSet<&str> = variants.iter()
        .flat_map(|v| v.audio_track_ids.iter().flatten().map(String::as_str))
        .collect();
    let audio_tracks = m.audio.iter().zip(audio_ids)
        .filter(|(a, id)| a.uri.is_some() && (!interactive || visible_audio.contains(id.as_str())))
        .map(|(a, id)| AudioOut { id, codecs: group_codec(m, &a.group), lang: a.lang.clone(), name: a.name.clone(), bandwidth: None })
        .collect();
    StreamProbe { kind: StreamKind::Hls, title: None, duration_sec, variants, audio_tracks, subtitle_tracks: m.subtitles.clone() }
}

/// A media playlist opened on its own: one variant.
pub fn probe_hls_media(p: &MediaPlan, url: &str) -> StreamProbe {
    StreamProbe {
        kind: StreamKind::Hls,
        title: None,
        duration_sec: p.duration_sec,
        variants: vec![VariantOut {
            id: media_variant_id(url),
            height: None,
            width: None,
            bandwidth: 0,
            codecs: None,
            est_bytes: None,
            audio_track_ids: None,
            mixed_audio: None,
            audio: "muxed",
        }],
        audio_tracks: vec![],
        subtitle_tracks: vec![],
    }
}

/// What a download of an HLS master playlist fetches.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Selected {
    pub video_uri: String,
    pub audio_uri: Option<String>,
    pub audio_language: Option<String>,
    pub codecs: Option<String>,
    pub height: Option<u32>,
    pub bandwidth: u64,
}

/// The suffix records the automatic track. It can change on reorder without changing an explicit track.
pub(crate) fn hls_choice(spec: &StreamSpec) -> Option<(&str, &str)> {
    let (variant, automatic) = spec.variant_id.split_once('.')?;
    Some((variant, spec.audio_id.as_deref().unwrap_or(automatic)))
}

/// Confirmation and resolution must recognize the same renewed video and audio.
pub(crate) fn same_hls_choice(saved: &StreamSpec, pick: &StreamSpec) -> bool {
    let (Some((v, a)), Some((video, audio))) = (hls_choice(saved), hls_choice(pick)) else { return false };
    track_matches(video, v) && track_matches(audio, a)
}

/// Resolve only a unique previously inspected rendition and its exact selected or automatic audio.
pub fn select_hls(m: &Master, spec: &StreamSpec) -> Result<Selected, StreamError> {
    let (variant_id, wanted) = hls_choice(spec).ok_or(StreamError::Unsupported)?;
    let mut variants = m.variants.iter().zip(video_ids(m)).filter(|(_, id)| track_matches(id, variant_id)).map(|(v, _)| v);
    let v = variants.next().ok_or(StreamError::Unsupported)?;
    if variants.next().is_some() { return Err(StreamError::Unsupported); }
    let group = group_audio(m, v);
    let (audio_uri, audio_language) = if spec.audio_id.is_none() && group.is_empty() {
        if embedded_identity(m, v).as_deref() != Some(wanted) { return Err(StreamError::Unsupported); }
        // The extractor takes the first embedded track. Multiple declarations do not identify it.
        let mut embedded = m.audio.iter().filter(|a| Some(&a.group) == v.audio_group.as_ref());
        let language = embedded.next().and_then(|a| a.lang.clone()).filter(|_| embedded.next().is_none());
        (None, language)
    } else {
        let mut matches = m.audio.iter().zip(audio_ids(m))
            .filter(|(a, id)| a.uri.is_some() && Some(&a.group) == v.audio_group.as_ref() && track_matches(id, wanted))
            .map(|(a, _)| a);
        let audio = matches.next().ok_or(StreamError::Unsupported)?;
        if matches.next().is_some() { return Err(StreamError::Unsupported); }
        if spec.audio_id.is_none() && !automatic_external(m, audio) { return Err(StreamError::Unsupported); }
        (audio.uri.clone(), audio.lang.clone())
    };
    Ok(Selected { video_uri: v.uri.clone(), audio_uri, audio_language, codecs: v.codecs.clone(), height: v.height, bandwidth: v.avg_bandwidth.unwrap_or(v.bandwidth) })
}

// ---- DASH ----

// A refreshed MPD can reorder sets. Bind new choices to the selected sound, without storing URLs.
fn dash_audio_id(set: &super::dash::AudioSet) -> String {
    let best = set.best().map(|r| (&r.representation_id, &r.lang));
    identity("da1", &format!("{:?}", (&set.manifest_id, &set.lang, &set.label, best)))
}

// A separate track has to pass through the AAC muxer. Prefer an advertised AAC
// representation within the chosen language, then an unknown one over a known failure.
// Audio-only manifests and existing download identities keep their original representation.
fn advertised_aac(rep: &DashRep) -> bool {
    rep.codecs.as_deref().is_some_and(|s| s.split(',').any(|token| {
        let c = token.trim().to_ascii_lowercase();
        c == "aac" || c == "mp4a" || c.starts_with("mp4a.40.")
    }))
}

fn join_rep(set: &super::dash::AudioSet) -> Option<&DashRep> {
    set.reps.iter()
        .filter(|r| !r.webm && !super::incompatible_join_audio(r.codecs.as_deref()))
        .max_by_key(|rep| (advertised_aac(rep), rep.bandwidth))
}

fn legacy_join_identity(set: &super::dash::AudioSet, rep: &DashRep) -> String {
    let sound = (&rep.representation_id, &rep.lang, &rep.codecs, rep.bandwidth);
    identity("da2", &format!("{:?}", (&set.manifest_id, &set.lang, &set.label, sound)))
}

/// Anonymous representations can exchange bitrates between reads. Keep their source as well.
fn join_identity(set: &super::dash::AudioSet, rep: &DashRep) -> String {
    let old = legacy_join_identity(set, rep);
    match rep.anonymous_source() {
        Some(source) => identity("da3", &format!("{old}{source}")),
        None => old,
    }
}

// Match across the whole manifest. A duplicate within one set is just as ambiguous
// as two sets with the same IDs. Never fall through to another language on refresh.
fn unique_join<'a>(d: &'a Dash, id: &str) -> Option<&'a DashRep> {
    let mut matches = d.audio.iter().flat_map(|set| {
        set.reps.iter().filter(move |rep| {
            if id.starts_with("da2") { rep.has_legacy_layout() && legacy_join_identity(set, rep) == id }
            else { join_identity(set, rep) == id }
        })
    });
    let first = matches.next()?;
    if matches.next().is_some() { return None; }
    Some(first)
}

/// Withhold duplicate choices before one of the indistinguishable rows can disappear.
fn duplicate_ids(ids: impl Iterator<Item = String>) -> std::collections::HashSet<String> {
    let mut seen = std::collections::HashSet::new();
    ids.filter(|id| !seen.insert(id.clone())).collect()
}

fn incompatible_join_video(r: &DashRep) -> bool {
    r.codecs.as_deref().is_some_and(|codecs| codecs.split(',').any(|codec| {
        matches!(codec.trim().split('.').next().unwrap_or("").to_ascii_lowercase().as_str(), "vp8" | "vp08" | "theora")
    }))
}

pub fn probe_dash(d: &Dash) -> StreamProbe {
    let ambiguous_audio = duplicate_ids(d.audio.iter().flat_map(|set| {
        set.reps.iter().map(move |rep| join_identity(set, rep))
    }));
    // Record the actual representation even when AAC is already the highest bitrate.
    // A later read may rank a different, anonymous codec first in the same set.
    let mut choices: Vec<_> = d.audio.iter().filter_map(|a| join_rep(a).map(|r| (a, r))).collect();
    choices.sort_by_key(|(_, r)| !advertised_aac(r));
    // An ambiguous default needs a deliberate choice, never an automatic language switch.
    let automatic = choices.first().map(|(set, r)| join_identity(set, r))
        .filter(|id| !ambiguous_audio.contains(id));
    let has_sets = !d.audio.is_empty();
    let mut variants: Vec<VariantOut> = d
        .video
        .iter()
        .filter(|r| !has_sets || !incompatible_join_video(r))
        .map(|r| VariantOut {
            id: match &automatic {
                Some(a) => format!("{}:{a}", r.video_identity()),
                // An ambiguous default requires an explicit choice even if all audio disappears later.
                None if has_sets => format!("{}:", r.video_identity()),
                None => r.video_identity(),
            },
            height: r.height,
            width: r.width,
            bandwidth: r.bandwidth,
            codecs: r.codecs.clone(),
            est_bytes: est_bytes(r.bandwidth, d.duration_sec),
            audio_track_ids: None,
            mixed_audio: None,
            audio: if has_sets {
                "separate"
            } else if r.codecs.as_deref().map(has_audio_codec).unwrap_or(false) {
                "muxed"
            } else {
                "none"
            },
        })
        .collect();
    let ambiguous_video = duplicate_ids(variants.iter().map(|v| v.id.clone()));
    variants.retain(|v| !ambiguous_video.contains(&v.id));
    // A manifest with audio only: one entry per audio set, so the user can still save it.
    if d.video.is_empty() {
        for a in &d.audio {
            if let Some(best) = a.best() {
                let id = join_identity(a, best);
                if ambiguous_audio.contains(&id) { continue; }
                variants.push(VariantOut {
                    id,
                    height: None,
                    width: None,
                    bandwidth: best.bandwidth,
                    codecs: best.codecs.clone(),
                    est_bytes: est_bytes(best.bandwidth, d.duration_sec),
                    audio_track_ids: None,
                    mixed_audio: None,
                    audio: "muxed",
                });
            }
        }
    }
    sort_variants(&mut variants);
    let audio_tracks: Vec<AudioOut> = if d.video.is_empty() {
        vec![]
    } else {
        choices.into_iter()
            .filter_map(|(a, rep)| {
                let id = join_identity(a, rep);
                if ambiguous_audio.contains(&id) { return None; }
                Some(AudioOut {
                    id,
                    lang: a.lang.clone(),
                    name: a.label.clone(),
                    codecs: rep.codecs.clone(),
                    bandwidth: Some(rep.bandwidth),
                })
            })
            .collect()
    };
    if !d.video.is_empty() && has_sets && audio_tracks.is_empty() {
        variants.clear();
    }
    StreamProbe { kind: StreamKind::Dash, title: d.title.clone(), duration_sec: d.duration_sec, variants, audio_tracks, subtitle_tracks: d.subtitles.clone() }
}

/// Resolve the recorded representation and its explicit or automatic sound. Only legacy
/// positional video selections without a recorded audio choice may use the new first set.
pub fn select_dash<'a>(d: &'a Dash, spec: &StreamSpec) -> Result<(&'a DashRep, Option<&'a DashRep>), StreamError> {
    // Positional IDs are kept for downloads saved before the audio identity was recorded.
    let choose = |id: &str| {
        if id.starts_with("da2") || id.starts_with("da3") {
            return unique_join(d, id);
        }
        let mut sets = d.audio.iter().filter(|a| dash_audio_id(a) == id || format!("a{}", a.index) == id);
        let first = sets.next()?;
        if sets.next().is_some() { return None; }
        first.best()
    };
    if d.video.is_empty() {
        let rep = choose(&spec.variant_id).or_else(|| d.audio.iter().flat_map(|a| &a.reps).find(|r| r.id == spec.variant_id));
        return Ok((rep.ok_or(StreamError::Unsupported)?, None));
    }
    let (video_id, automatic) = match spec.variant_id.split_once(':') {
        Some((v, a)) => (v, Some(a)),
        None => (spec.variant_id.as_str(), None),
    };
    let stable = video_id.starts_with("dv1");
    let video = if stable {
        let mut matches = d.video.iter().filter(|r| r.video_identity() == video_id);
        let first = matches.next().ok_or(StreamError::Unsupported)?;
        if matches.next().is_some() { return Err(StreamError::Unsupported); }
        first
    } else {
        d.video.iter().find(|r| r.id == video_id).ok_or(StreamError::Unsupported)?
    };
    let audio = match spec.audio_id.as_deref().or(automatic) {
        Some(id) => Some(choose(id).ok_or(StreamError::Unsupported)?),
        None if stable && !d.audio.is_empty() => return Err(StreamError::Unsupported),
        None => d.audio.first().and_then(|a| a.best()),
    };
    if audio.is_some() && incompatible_join_video(video) { return Err(StreamError::Unsupported); }
    Ok((video, audio))
}

// ---- names and files ----

/// The name part of a download: the name the app gave (page title), else the link's last path segment, else
/// `Video`. A trailing extension of a playlist or a video is removed.
pub fn base_name(requested: Option<&str>, url: &str) -> String {
    let from_url = || {
        super::super::content_disposition::filename_from_url(url).filter(|n| !n.trim().is_empty())
    };
    let raw = requested.map(str::to_string).filter(|n| !n.trim().is_empty()).or_else(from_url).unwrap_or_else(|| "Video".to_string());
    let lower = raw.to_ascii_lowercase();
    // `.m4a` and `.mp3` are the names an audio save is given; the extension is added once, from the saved format.
    for ext in [".m3u8", ".mpd", ".mp4", ".m4v", ".ts", ".mkv", ".webm", ".m4a", ".mp3"] {
        if lower.ends_with(ext) && raw.len() > ext.len() {
            return raw[..raw.len() - ext.len()].trim().to_string();
        }
    }
    raw.trim().to_string()
}

/// `<base> <height>p.<ext>` (no height: `<base>.<ext>`).
pub fn output_name(base: &str, height: Option<u32>, ext: &str) -> String {
    match height {
        Some(h) if h > 0 => format!("{base} {h}p.{ext}"),
        _ => format!("{base}.{ext}"),
    }
}

/// The part file of a track: `<name>.part` for a single track, `<name>.video.part` / `<name>.audio.part` otherwise.
pub fn part_file_name(name: &str, role: TrackRole) -> String {
    match role {
        TrackRole::Main | TrackRole::SoundOnly | TrackRole::WebM | TrackRole::Vtt | TrackRole::Ttml => format!("{name}.part"),
        TrackRole::Video => format!("{name}.video.part"),
        TrackRole::Audio => format!("{name}.audio.part"),
    }
}

/// Where a track continues. `saved` is what the sidecar says (`done` segments, `bytes` after them); `file_len` is
/// the part file's length. The file is cut to the returned byte length before writing goes on. Anything that does
/// not fit (another segment count, a file shorter than the record) starts the track over.
pub fn resume_point(saved: Option<&TrackSide>, total_items: usize, file_len: u64) -> (usize, u64) {
    match saved {
        Some(s) if s.total == total_items && s.done <= total_items && s.bytes <= file_len => (s.done, s.bytes),
        _ => (0, 0),
    }
}

/// Is the last whole segment of a track still what the part file holds? `fetched` is segment `done - 1` fetched again
/// (decrypted and trimmed as it was when written); `on_disk` is the part file's last `last_len` bytes. A saved track with
/// no `last_len`, or a segment that came back another length, is another rendition under the same name.
pub fn last_segment_matches(saved: &TrackSide, fetched: &[u8], on_disk: &[u8]) -> bool {
    match saved.last_len {
        Some(n) => n > 0 && fetched.len() as u64 == n && on_disk.len() as u64 == n && fetched == on_disk,
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::super::hls::{self, Doc};
    use super::*;

    fn spec(kind: StreamKind, v: &str, a: Option<&str>) -> StreamSpec {
        StreamSpec { kind, variant_id: v.to_string(), audio_id: a.map(str::to_string) }
    }

    fn master(text: &str) -> Master {
        match hls::parse(text, "https://cdn.test/m.m3u8").unwrap() {
            Doc::Master(m) => m,
            _ => panic!("master"),
        }
    }

    fn variant_choice_id(m: &Master, v: &Variant) -> String {
        let prefix = variant_identity(v);
        probe_hls_master(m, 1.0, true).variants.into_iter().find(|row| row.id.starts_with(&prefix)).unwrap().id
    }

    const MASTER: &str = "#EXTM3U\n\
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"English\",LANGUAGE=\"en\",DEFAULT=YES,URI=\"en.m3u8\"\n\
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"Francais\",LANGUAGE=\"fr\",URI=\"fr.m3u8\"\n\
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS=\"avc1.4d401e,mp4a.40.2\",AUDIO=\"a\"\n360.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080,CODECS=\"avc1.640028,mp4a.40.2\",AUDIO=\"a\"\n1080.m3u8\n\
#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720,CODECS=\"avc1.64001f\"\n720.m3u8\n";

    #[test]
    fn estimate_is_bandwidth_over_eight_times_duration() {
        assert_eq!(est_bytes(8_000_000, 100.0), Some(100_000_000));
        assert_eq!(est_bytes(0, 100.0), None);
        assert_eq!(est_bytes(100, 0.0), None);
        assert_eq!(est_bytes(100, f64::NAN), None);
        // Past what a real stream has: unknown, not a size that refuses a download that fits.
        assert_eq!(est_bytes(8_000_000, EST_MAX_DURATION_SEC + 1.0), None);
        assert_eq!(est_bytes(8_000_000, f64::INFINITY), None);
        assert_eq!(est_bytes(EST_MAX_BANDWIDTH_BPS + 1, 60.0), None);
        assert_eq!(est_bytes(EST_MAX_BANDWIDTH_BPS, 60.0), Some(3_000_000_000));
        // Larger than the whole volume: unknown. An unknown total keeps the estimate.
        assert_eq!(usable_est(Some(300), Some(200)), None);
        assert_eq!(usable_est(Some(200), Some(200)), Some(200));
        assert_eq!(usable_est(Some(300), None), Some(300));
        assert_eq!(usable_est(Some(0), Some(200)), None);
        assert_eq!(usable_est(None, Some(200)), None);
    }

    #[test]
    fn variants_sort_by_height_then_bandwidth() {
        let v = |id: &str, h: Option<u32>, b: u64| VariantOut {
            id: id.into(),
            height: h,
            width: None,
            bandwidth: b,
            codecs: None,
            est_bytes: None,
            audio_track_ids: None,
            mixed_audio: None,
            audio: "muxed",
        };
        let mut list = vec![v("a", Some(360), 500), v("b", None, 9999), v("c", Some(1080), 100), v("d", Some(360), 900)];
        sort_variants(&mut list);
        let ids: Vec<&str> = list.iter().map(|x| x.id.as_str()).collect();
        assert_eq!(ids, vec!["c", "d", "a", "b"]);
    }

    #[test]
    fn segment_cap() {
        assert!(check_count(20_000).is_ok());
        assert_eq!(check_count(20_001), Err(StreamError::Unsupported));
    }

    fn audio_master(entries: &str) -> Master {
        master(&format!("#EXTM3U\n{entries}#EXT-X-STREAM-INF:BANDWIDTH=1000,AUDIO=\"g\"\nvideo.m3u8\n"))
    }

    const INSIDE: &str = "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"g\",NAME=\"English\",LANGUAGE=\"en\",AUTOSELECT=YES,DEFAULT=YES\n";
    const OTHER: &str = "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"g\",NAME=\"Hindi\",LANGUAGE=\"hi\",AUTOSELECT=YES,DEFAULT=NO\n";

    fn automatic_spec(m: &Master) -> StreamSpec {
        spec(StreamKind::Hls, &probe_hls_master(m, 10.0, true).variants[0].id, None)
    }

    #[test]
    fn muxed_contract_identity_survives_reorder_but_not_a_change_of_sound() {
        let one = audio_master(INSIDE);
        let saved = automatic_spec(&one);
        assert_eq!(select_hls(&one, &saved).unwrap().audio_uri, None);
        for changed in [OTHER.to_owned(), String::new(), INSIDE.replace("AUTOSELECT=", "CHANNELS=\"6\",AUTOSELECT=")] {
            assert_eq!(select_hls(&audio_master(&changed), &saved), Err(StreamError::Unsupported));
        }
        let reordered = "#EXT-X-MEDIA:DEFAULT=YES,AUTOSELECT=YES,LANGUAGE=\"en\",NAME=\"English\",GROUP-ID=\"g\",TYPE=AUDIO\n";
        let unrelated = OTHER.replace("\"g\"", "\"other\"");
        assert_eq!(saved, automatic_spec(&audio_master(&format!("{unrelated}{reordered}"))));
        let pair = audio_master(&format!("{INSIDE}{OTHER}"));
        let reversed = audio_master(&format!("{OTHER}{INSIDE}"));
        let pair_pick = automatic_spec(&pair);
        assert_eq!(pair_pick, automatic_spec(&reversed));
        assert!(select_hls(&reversed, &pair_pick).is_ok());
        assert!(select_hls(&pair, &saved).is_err());
        let flipped = audio_master(&format!("{}{}", INSIDE.replace("DEFAULT=YES", "DEFAULT=NO"), OTHER.replace("DEFAULT=NO", "DEFAULT=YES")));
        assert!(select_hls(&flipped, &pair_pick).is_err());
        let weak = spec(StreamKind::Hls, &format!("{}.none", variant_identity(&one.variants[0])), None);
        assert!(select_hls(&one, &weak).is_err());
        let plain = master("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000\nvideo.m3u8\n");
        assert!(automatic_spec(&plain).variant_id.ends_with(".none"));
        assert!(select_hls(&plain, &automatic_spec(&plain)).is_ok());
    }

    #[test]
    fn muxed_contract_missing_or_ambiguous_group_never_confirms_itself() {
        for entries in [String::new(), INSIDE.replace("\"g\"", "\"other\""), format!("{INSIDE}{INSIDE}"),
            format!("{}{OTHER}", INSIDE.replace("DEFAULT=YES", "DEFAULT=NO")),
            format!("{INSIDE}{}", OTHER.replace("DEFAULT=NO", "DEFAULT=YES")),
            format!("{INSIDE}{}", OTHER.replace("Hindi", "English"))] {
            let m = audio_master(&entries);
            assert_eq!(select_hls(&m, &automatic_spec(&m)), Err(StreamError::Unsupported), "{entries}");
        }
    }

    #[test]
    fn muxed_contract_mixed_group_preserves_explicit_external_only_when_present() {
        let outside = OTHER.replace("NAME=", "URI=\"hi.m3u8\",NAME=");
        let mixed = audio_master(&format!("{INSIDE}{outside}"));
        let auto = automatic_spec(&mixed);
        let explicit = spec(StreamKind::Hls, &auto.variant_id, Some(&audio_identity(&mixed.audio[1])));
        let reordered = audio_master(&format!("{outside}{INSIDE}"));
        assert_eq!(select_hls(&reordered, &explicit).unwrap().audio_uri.as_deref(), Some("https://cdn.test/hi.m3u8"));
        assert!(select_hls(&audio_master(INSIDE), &explicit).is_err());
        assert!(select_hls(&mixed, &auto).is_err());
        let ext_default = audio_master(&format!("{}{}", INSIDE.replace("DEFAULT=YES", "DEFAULT=NO"), outside.replace("DEFAULT=NO", "DEFAULT=YES")));
        assert!(select_hls(&ext_default, &auto).is_err());
        let hints = |m: &Master| serde_json::to_value(probe_hls_master(m, 12.0, true)).unwrap();
        assert_eq!(hints(&mixed)["variants"][0]["mixed_audio"], serde_json::json!({"default_id":null}));
        assert_eq!(hints(&ext_default)["variants"][0]["mixed_audio"]["default_id"], audio_identity(&ext_default.audio[1]));
        assert!(hints(&audio_master(INSIDE))["variants"][0].get("mixed_audio").is_none());
        assert_eq!(select_hls(&ext_default, &automatic_spec(&ext_default)), select_hls(&mixed, &explicit));
    }

    #[test]
    fn hls_audio_evidence_keeps_in_band_audio_and_valid_groups() {
        let inside = "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"g\",NAME=\"Inside\"";
        let outside = "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"g\",NAME=\"Track\",URI=\"a.m3u8\"";
        let both = format!("{inside}\n{outside}");
        let mut failures = Vec::new();
        let mut check = |label: &str, codecs: &str, group: &str, entries: &str, expected: &str| {
            let codec_attr = if codecs.is_empty() { String::new() } else { format!(",CODECS=\"{codecs}\"") };
            let group_attr = if group.is_empty() { String::new() } else { format!(",AUDIO=\"{group}\"") };
            let text = format!("#EXTM3U\n{entries}\n#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=720x1280{codec_attr}{group_attr}\nv.m3u8");
            let m = master(&text);
            for interactive in [false, true] {
                let probe = probe_hls_master(&m, 12.0, interactive);
                let v = &probe.variants[0];
                if v.audio != expected {
                    failures.push(format!("{label} interactive={interactive} expected {expected}, got {}", v.audio));
                }
                if expected == "separate" {
                    assert_eq!(probe.audio_tracks.len(), 1);
                    if interactive {
                        assert_eq!(v.audio_track_ids.as_deref(), Some(&[probe.audio_tracks[0].id.clone()][..]));
                    }
                }
            }
        };
        for codec in ["aac", "ALAC", "ac-4.02.01", "AC3", "eac3", "dts", "dtsc", "dtse", "dtsh", "dtsl",
                      "mp4a.40.2", "AC-3", "ec-3", "opus", "fLaC", "mp3", "vorbis"] {
            check(codec, &format!("avc1.640028, {codec} "), "", "", "muxed");
        }
        check("audio first", "AAC, avc1.640028", "", "", "muxed");
        check("in band", "avc1", "g", inside, "muxed");
        check("unrelated group", "avc1", "other", inside, "none");
        check("unreferenced group", "avc1", "", inside, "none");
        check("external", "avc1", "g", outside, "separate");
        check("external priority", "avc1,mp4a", "g", &both, "separate");
        check("broken group", "avc1,mp4a", "missing", outside, "none");
        check("missing codecs", "", "", "", "muxed");
        check("silent", "avc1.640028", "", "", "none");
        check("unknown", "avc1.640028,zzzz", "", "", "none");
        check("substring", "avc1.640028,notmp4a", "", "", "none");
        assert!(failures.is_empty(), "{}", failures.join("\n"));
    }

    #[test]
    fn hls_separate_audio_only_claims_an_unambiguous_codec() {
        let m = master(MASTER);
        assert_eq!(probe_hls_master(&m, 600.0, true).audio_tracks[0].codecs.as_deref(), Some("mp4a.40.2"));
        let mixed = master(&MASTER.replacen("mp4a.40.2", "opus,mp4a.40.2", 1));
        assert!(probe_hls_master(&mixed, 600.0, true).audio_tracks[0].codecs.is_none());
        let bad = master(&MASTER.replace("mp4a.40.2", "ec-3"));
        let remaining = probe_hls_master(&bad, 600.0, true);
        assert_eq!(remaining.variants.len(), 1);
        assert_eq!(remaining.variants[0].height, Some(720));
        assert!(remaining.audio_tracks.is_empty());
    }

    #[test]
    fn master_probe_lists_sorted_variants_audio_kinds_and_tracks() {
        let m = master(MASTER);
        let p = probe_hls_master(&m, 600.0, false);
        assert_eq!(p.variants.iter().map(|v| v.height).collect::<Vec<_>>(), vec![Some(1080), Some(720), Some(360)]);
        assert_eq!(p.variants[0].id, variant_choice_id(&m, &m.variants[1]));
        assert_eq!(p.variants[0].audio, "separate");
        assert_eq!(p.variants[0].est_bytes, Some(225_000_000));
        // The 720p entry has no audio group and no audio codec listed.
        assert_eq!(p.variants[1].audio, "none");
        assert_eq!(p.audio_tracks.len(), 2);
        assert_eq!(p.audio_tracks[0].id, audio_identity(&m.audio[0]));
        assert_eq!(p.audio_tracks[1].lang.as_deref(), Some("fr"));
        assert_eq!(best_hls_variant(&m, &[]).unwrap().index, 1);
    }

    #[test]
    fn quality_ladder_lists_audio_only_for_the_matching_group() {
        let m = master("#EXTM3U\n\
            #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"en\",NAME=\"English\",LANGUAGE=\"en\",URI=\"en.m3u8\"\n\
            #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"fr\",NAME=\"French\",LANGUAGE=\"fr\",URI=\"fr.m3u8\"\n\
            #EXT-X-STREAM-INF:BANDWIDTH=900000,AUDIO=\"en\"\n720.m3u8\n\
            #EXT-X-STREAM-INF:BANDWIDTH=500000,AUDIO=\"fr\"\n480.m3u8\n");
        let data = serde_json::to_value(probe_hls_master(&m, 4.0, true)).unwrap();
        assert_eq!(data["variants"][0]["audio_track_ids"], serde_json::json!([audio_identity(&m.audio[0])]));
        assert_eq!(data["variants"][1]["audio_track_ids"], serde_json::json!([audio_identity(&m.audio[1])]));
    }

    #[test]
    fn hls_selection_picks_variant_and_audio() {
        let m = master(MASTER);
        let s = select_hls(&m, &spec(StreamKind::Hls, &variant_choice_id(&m, &m.variants[1]), None)).unwrap();
        assert_eq!(s.video_uri, "https://cdn.test/1080.m3u8");
        assert_eq!(s.audio_uri.as_deref(), Some("https://cdn.test/en.m3u8"));
        assert_eq!(s.height, Some(1080));
        let s = select_hls(&m, &spec(StreamKind::Hls, &variant_choice_id(&m, &m.variants[0]), Some(&audio_identity(&m.audio[1])))).unwrap();
        assert_eq!(s.audio_uri.as_deref(), Some("https://cdn.test/fr.m3u8"));
        // An explicit audio choice cannot apply to a variant without that track.
        assert_eq!(select_hls(&m, &spec(StreamKind::Hls, &variant_choice_id(&m, &m.variants[2]), Some(&audio_identity(&m.audio[1])))), Err(StreamError::Unsupported));
        assert_eq!(select_hls(&m, &spec(StreamKind::Hls, "v9", None)), Err(StreamError::Unsupported));
    }

    #[test]
    fn filtered_probe_ids_resolve_in_the_original_master_without_renumbering() {
        let original = master(MASTER);
        let mut filtered = original.clone();
        filtered.variants.retain(|v| v.height != Some(1080));
        let probe = probe_hls_master(&filtered, 1.0, true);
        assert_eq!(probe.variants.len(), 2);
        for variant in &probe.variants {
            let selected = select_hls(&original, &spec(StreamKind::Hls, &variant.id, None)).unwrap();
            assert_eq!(selected.height, variant.height);
            assert_eq!(selected.video_uri, if variant.height == Some(720) { "https://cdn.test/720.m3u8" } else { "https://cdn.test/360.m3u8" });
        }
    }

    const SIGNED: &str = "#EXTM3U\n\
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"g\",NAME=\"EN\",LANGUAGE=\"en\",STABLE-RENDITION-ID=\"eng\",URI=\"en.m3u8?sig=old\"\n\
#EXT-X-STREAM-INF:BANDWIDTH=1000,AUDIO=\"g\",STABLE-VARIANT-ID=\"main\"\nvideo.m3u8?id=1&token=old\n";

    #[test]
    fn hls_renewal_requires_stable_ids_and_unchanged_selection_on_both_tracks() {
        let original = master(SIGNED);
        let probe = probe_hls_master(&original, 1.0, true);
        let renewed = SIGNED.replace("old", "fresh");
        let mut other_master = master(&renewed);
        other_master.presentation_url.push_str("?episode=2");
        for audio in [None, Some(probe.audio_tracks[0].id.as_str())] {
            let saved = spec(StreamKind::Hls, &probe.variants[0].id, audio);
            assert!(!saved.variant_id.contains("old"));
            let selected = select_hls(&master(&renewed), &saved).unwrap();
            assert!(selected.video_uri.ends_with("token=fresh"));
            assert!(selected.audio_uri.unwrap().ends_with("sig=fresh"));
            assert!(select_hls(&other_master, &saved).is_err());
            for changed in [
                renewed.replace("video.m3u8", "other.m3u8"),
                renewed.replace("en.m3u8", "other.m3u8"),
                renewed.replace("id=1", "id=2"),
                renewed.replace("main", "trailer"),
                renewed.replace("eng", "dub"),
                renewed.replace("LANGUAGE=\"en\"", "LANGUAGE=\"de\""),
                renewed.replace("video.m3u8", "https://other.test/video.m3u8"),
            ] {
                assert!(select_hls(&master(&changed), &saved).is_err(), "{changed}");
            }
        }
        let legacy = spec(StreamKind::Hls, &format!("{}.{}", variant_identity(&original.variants[0]), audio_identity(&original.audio[0])), None);
        assert!(select_hls(&original, &legacy).is_ok());
        assert!(select_hls(&master(&renewed), &legacy).is_err());
    }

    #[test]
    fn hls_discovery_cannot_hide_conflicting_stable_ids() {
        let conflict = format!("{SIGNED}\
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"other\",NAME=\"Other\",STABLE-RENDITION-ID=\"eng\",URI=\"other.m3u8\"\n\
#EXT-X-STREAM-INF:BANDWIDTH=2000,AUDIO=\"other\",STABLE-VARIANT-ID=\"main\"\nunavailable.m3u8\n");
        let original = master(&conflict);
        let probe = probe_available_hls(&original, 1.0, true, &["https://cdn.test/unavailable.m3u8"]);
        assert_eq!(probe.variants.len(), 1);
        assert_eq!(probe.audio_tracks.len(), 1);
        let saved = spec(StreamKind::Hls, &probe.variants[0].id, None);
        assert!(!saved.variant_id.contains('~'));
        assert!(select_hls(&original, &saved).is_ok());
        let renewed = master(&SIGNED.replace("old", "fresh"));
        assert!(!same_hls_choice(&saved, &automatic_spec(&renewed)));
        assert!(select_hls(&renewed, &saved).is_err());
        assert!(same_hls_choice(&automatic_spec(&master(SIGNED)), &automatic_spec(&renewed)));
    }

    #[test]
    fn all_external_audio_advertises_the_same_default_to_both_clients() {
        let mut m = master(MASTER);
        m.audio.reverse();
        let p = probe_hls_master(&m, 1.0, true);
        let expected = MixedAudio { default_id: Some(p.audio_tracks[1].id.clone()) };
        assert_eq!(p.variants[0].mixed_audio, Some(expected));
        assert_eq!(select_hls(&m, &automatic_spec(&m)).unwrap().audio_language.as_deref(), Some("en"));
        m.audio[1].default = false;
        assert!(probe_hls_master(&m, 1.0, true).variants[0].mixed_audio.is_none());
        assert_eq!(select_hls(&m, &automatic_spec(&m)).unwrap().audio_language.as_deref(), Some("fr"));
    }

    #[test]
    fn conflicting_external_defaults_require_an_explicit_choice() {
        let m = master(&MASTER.replace("NAME=\"Francais\"", "DEFAULT=YES,NAME=\"Francais\""));
        let mut saved = automatic_spec(&m);
        assert_eq!(probe_hls_master(&m, 1.0, true).variants[0].mixed_audio, Some(MixedAudio { default_id: None }));
        assert!(select_hls(&m, &saved).is_err());
        saved.audio_id = Some(audio_identity(&m.audio[1]));
        assert!(select_hls(&m, &saved).is_ok());
    }

    #[test]
    fn hls_renewal_requires_unique_stable_ids_at_probe_and_resolution() {
        for extra in [
            "#EXT-X-STREAM-INF:BANDWIDTH=100,STABLE-VARIANT-ID=\"main\"\nother.m3u8\n",
            "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"g\",NAME=\"Other\",STABLE-RENDITION-ID=\"eng\",URI=\"other.m3u8\"\n",
        ] {
            let duplicate = format!("{SIGNED}{extra}");
            assert!(select_hls(&master(&duplicate), &automatic_spec(&master(&duplicate))).is_ok());
            let renewed = |s: &str| master(&s.replace("old", "fresh"));
            assert!(select_hls(&renewed(&duplicate), &automatic_spec(&master(SIGNED))).is_err());
            assert!(select_hls(&renewed(SIGNED), &automatic_spec(&master(&duplicate))).is_err());
        }
        for bad in ["", "bad id", "bad:id"] {
            let malformed = SIGNED.replace("main", bad);
            let saved = automatic_spec(&master(&malformed));
            assert!(select_hls(&master(&malformed.replace("old", "fresh")), &saved).is_err());
        }
        let plain = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000\nvideo.m3u8?token=old\n";
        let saved = automatic_spec(&master(plain));
        for changed in [plain.replace("old", "fresh"), plain.replace("video", "trailer")] {
            assert!(select_hls(&master(&changed), &saved).is_err());
        }
    }

    #[test]
    fn selected_hls_quality_and_audio_survive_reorder_on_start_and_resume() {
        let before = master(MASTER);
        let probe = probe_hls_master(&before, 10.0, true);
        let selected_v = &probe.variants.iter().find(|v| v.height == Some(1080)).unwrap().id;
        let selected_a = &probe.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("fr")).unwrap().id;
        let selection = spec(StreamKind::Hls, selected_v, Some(selected_a));
        let mut after = before.clone();
        after.variants.rotate_left(1);
        after.audio.reverse();
        for (i, v) in after.variants.iter_mut().enumerate() { v.index = i; }
        for (i, a) in after.audio.iter_mut().enumerate() { a.index = i; }
        for _ in 0..2 {
            let picked = select_hls(&after, &selection).unwrap();
            assert_eq!(picked.video_uri, "https://cdn.test/1080.m3u8");
            assert_eq!(picked.audio_uri.as_deref(), Some("https://cdn.test/fr.m3u8"));
        }
    }

    #[test]
    fn saved_selection_reloads_and_resolves_after_a_master_reorder() {
        let before = master(MASTER);
        let probe = probe_hls_master(&before, 5.0, true);
        let v = probe.variants.iter().find(|v| v.height == Some(1080)).unwrap();
        let a = probe.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("fr")).unwrap();
        let record = super::super::StreamRec {
            kind: StreamKind::Hls, variant_id: v.id.clone(), audio_id: Some(a.id.clone()),
            segments_done: 2, segments_total: 5, chunks: 4,
        };
        let encoded = serde_json::to_string(&record).unwrap();
        assert!(!encoded.contains("cdn.test") && !encoded.contains("m3u8"));
        let restored: super::super::StreamRec = serde_json::from_str(&encoded).unwrap();
        assert_eq!((restored.segments_done, restored.segments_total), (2, 5));
        let mut after = before.clone();
        after.variants.reverse();
        after.audio.reverse();
        for (i, item) in after.variants.iter_mut().enumerate() { item.index = i; }
        for (i, item) in after.audio.iter_mut().enumerate() { item.index = i; }
        let selected = select_hls(&after, &restored.spec()).unwrap();
        assert_eq!(selected.video_uri, "https://cdn.test/1080.m3u8");
        assert_eq!(selected.audio_uri.as_deref(), Some("https://cdn.test/fr.m3u8"));
    }

    #[test]
    fn removed_hls_quality_cannot_reuse_its_position() {
        let before = master(MASTER);
        let probe = probe_hls_master(&before, 10.0, true);
        let selected_v = &probe.variants.iter().find(|v| v.height == Some(1080)).unwrap().id;
        let mut after = before.clone();
        after.variants.retain(|v| v.height != Some(1080));
        for (i, v) in after.variants.iter_mut().enumerate() { v.index = i; }
        assert_eq!(select_hls(&after, &spec(StreamKind::Hls, selected_v, None)), Err(StreamError::Unsupported));
    }

    #[test]
    fn reordered_hls_audio_does_not_change_the_selected_language() {
        let before = master(MASTER);
        let probe = probe_hls_master(&before, 10.0, true);
        let variant = &probe.variants.iter().find(|v| v.height == Some(1080)).unwrap().id;
        let audio = &probe.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("fr")).unwrap().id;
        let mut after = before.clone();
        after.audio.reverse();
        for (i, a) in after.audio.iter_mut().enumerate() { a.index = i; }
        let selected = select_hls(&after, &spec(StreamKind::Hls, variant, Some(audio))).unwrap();
        assert_eq!(selected.audio_uri.as_deref(), Some("https://cdn.test/fr.m3u8"));
    }

    #[test]
    fn removed_or_foreign_hls_audio_never_falls_back() {
        let before = master(MASTER);
        let probe = probe_hls_master(&before, 10.0, true);
        let variant = &probe.variants.iter().find(|v| v.height == Some(1080)).unwrap().id;
        let audio = &probe.audio_tracks.iter().find(|a| a.lang.as_deref() == Some("fr")).unwrap().id;
        let selection = spec(StreamKind::Hls, variant, Some(audio));
        let mut after = before.clone();
        after.audio.retain(|a| a.lang.as_deref() != Some("fr"));
        assert_eq!(select_hls(&after, &selection), Err(StreamError::Unsupported));
        assert_eq!(select_hls(&before, &spec(StreamKind::Hls, variant, Some("absent"))), Err(StreamError::Unsupported));
    }

    #[test]
    fn audio_from_another_group_is_not_an_equivalent_choice() {
        let m = master("#EXTM3U\n\
            #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"one\",NAME=\"English 1\",LANGUAGE=\"en\",URI=\"one.m3u8\"\n\
            #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"two\",NAME=\"English 2\",LANGUAGE=\"en\",URI=\"two.m3u8\"\n\
            #EXT-X-STREAM-INF:BANDWIDTH=900000,AUDIO=\"one\"\n720.m3u8\n");
        assert_eq!(select_hls(&m, &spec(StreamKind::Hls, &variant_choice_id(&m, &m.variants[0]), Some(&audio_identity(&m.audio[1])))), Err(StreamError::Unsupported));
    }

    #[test]
    fn positional_master_ids_are_readable_but_never_authorize_a_choice() {
        let old = spec(StreamKind::Hls, "v0", Some("a0"));
        assert_eq!(select_hls(&master(MASTER), &old), Err(StreamError::Unsupported));
    }

    #[test]
    fn automatic_audio_keeps_its_probe_choice_across_reorder_and_default_change() {
        let before = master(MASTER);
        let probe = probe_hls_master(&before, 10.0, true);
        let variant = &probe.variants.iter().find(|v| v.height == Some(1080)).unwrap().id;
        let saved = spec(StreamKind::Hls, variant, None);
        let mut after = before.clone();
        after.audio.reverse();
        for (i, a) in after.audio.iter_mut().enumerate() { a.index = i; a.default = a.lang.as_deref() == Some("fr"); }
        assert_eq!(select_hls(&after, &saved).unwrap().audio_uri.as_deref(), Some("https://cdn.test/en.m3u8"));
        after.audio.retain(|a| a.lang.as_deref() != Some("en"));
        assert_eq!(select_hls(&after, &saved), Err(StreamError::Unsupported));
    }

    #[test]
    fn duplicate_rendition_identity_is_ambiguous() {
        let before = master(MASTER);
        let probe = probe_hls_master(&before, 10.0, true);
        let variant = &probe.variants.iter().find(|v| v.height == Some(1080)).unwrap().id;
        let mut after = before.clone();
        let mut duplicate = after.variants.iter().find(|v| v.height == Some(1080)).unwrap().clone();
        duplicate.index = after.variants.len();
        after.variants.push(duplicate);
        assert_eq!(select_hls(&after, &spec(StreamKind::Hls, variant, None)), Err(StreamError::Unsupported));
    }

    #[test]
    fn changes_to_other_rendition_attributes_are_not_assumed_equivalent() {
        let before = master("#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"English\",LANGUAGE=\"en\",CHANNELS=\"2\",URI=\"en.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=100,AUDIO=\"a\",VIDEO-RANGE=SDR\nv.m3u8\n");
        let probe = probe_hls_master(&before, 1.0, true);
        let selection = spec(StreamKind::Hls, &probe.variants[0].id, Some(&probe.audio_tracks[0].id));
        let changed_video = master("#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"English\",LANGUAGE=\"en\",CHANNELS=\"2\",URI=\"en.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=100,AUDIO=\"a\",VIDEO-RANGE=PQ\nv.m3u8\n");
        let changed_audio = master("#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"English\",LANGUAGE=\"en\",CHANNELS=\"6\",URI=\"en.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=100,AUDIO=\"a\",VIDEO-RANGE=SDR\nv.m3u8\n");
        assert_eq!(select_hls(&changed_video, &selection), Err(StreamError::Unsupported));
        assert_eq!(select_hls(&changed_audio, &selection), Err(StreamError::Unsupported));
    }

    #[test]
    fn reordered_duplicate_attribute_names_do_not_share_an_identity() {
        let before = master("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100,BANDWIDTH=200\nv.m3u8\n");
        let after = master("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=200,BANDWIDTH=100\nv.m3u8\n");
        let probe = probe_hls_master(&before, 1.0, true);
        assert_eq!(select_hls(&after, &spec(StreamKind::Hls, &probe.variants[0].id, None)), Err(StreamError::Unsupported));
    }

    #[test]
    fn reordering_tag_attributes_keeps_the_same_track() {
        let before = master("#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"a\",NAME=\"English\",LANGUAGE=\"en\",URI=\"en.m3u8\"\n#EXT-X-STREAM-INF:BANDWIDTH=100,AUDIO=\"a\"\nv.m3u8\n");
        let after = master("#EXTM3U\n#EXT-X-MEDIA:LANGUAGE=\"en\",URI=\"en.m3u8\",NAME=\"English\",GROUP-ID=\"a\",TYPE=AUDIO\n#EXT-X-STREAM-INF:AUDIO=\"a\",BANDWIDTH=100\nv.m3u8\n");
        let probe = probe_hls_master(&before, 1.0, true);
        let sel = spec(StreamKind::Hls, &probe.variants[0].id, Some(&probe.audio_tracks[0].id));
        assert_eq!(select_hls(&after, &sel).unwrap().audio_uri.as_deref(), Some("https://cdn.test/en.m3u8"));
    }

    #[test]
    fn hls_ids_are_opaque_and_keep_query_differences() {
        let one = master("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100\na.m3u8?token=secret-one\n");
        let two = master("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100\na.m3u8?token=secret-two\n");
        let a = &probe_hls_master(&one, 1.0, true).variants[0].id;
        let b = &probe_hls_master(&two, 1.0, true).variants[0].id;
        assert_ne!(a, b);
        assert!(!a.contains("secret") && !a.contains("https://") && !a.contains("m3u8"));
    }

    #[test]
    fn duplicate_audio_is_ambiguous_even_when_one_is_default() {
        let mut m = master(MASTER);
        let probe = probe_hls_master(&m, 1.0, true);
        let v = &probe.variants.iter().find(|v| v.height == Some(1080)).unwrap().id;
        let a = &probe.audio_tracks[0].id;
        let mut duplicate = m.audio[0].clone();
        duplicate.index = m.audio.len();
        duplicate.default = false;
        m.audio.push(duplicate);
        assert_eq!(select_hls(&m, &spec(StreamKind::Hls, v, Some(a))), Err(StreamError::Unsupported));
    }

    #[test]
    fn media_selection_requires_the_original_request_and_never_a_legacy_index() {
        let url = "https://cdn.test/movie.m3u8?sig=one";
        let selection = spec(StreamKind::Hls, &media_variant_id(url), None);
        assert!(matches_hls_media(url, &selection));
        assert!(matches_hls_media(&format!("{url}#fragment"), &selection));
        assert!(!matches_hls_media("https://cdn.test/movie.m3u8?sig=two", &selection));
        assert!(!matches_hls_media(url, &spec(StreamKind::Hls, "v0", None)));
        assert!(!matches_hls_media(url, &spec(StreamKind::Hls, &media_variant_id(url), Some("a0"))));
    }

    #[test]
    fn media_playlist_alone_is_one_variant() {
        let Doc::Media(p) = hls::parse("#EXTM3U\n#EXTINF:5,\na.ts\n#EXT-X-ENDLIST", "https://a.test/x.m3u8").unwrap() else {
            panic!("media")
        };
        let url = "https://a.test/x.m3u8?token=secret";
        let probe = probe_hls_media(&p, url);
        assert_eq!(probe.variants.len(), 1);
        assert_eq!(probe.variants[0].id, media_variant_id(url));
        assert_ne!(probe.variants[0].id, media_variant_id("https://a.test/x.m3u8?token=other"));
        assert!(!probe.variants[0].id.contains("secret"));
        assert_eq!(probe.duration_sec, 5.0);
    }

    #[test]
    fn names() {
        assert_eq!(base_name(Some("My Show.mp4"), "https://a.test/x.m3u8"), "My Show");
        assert_eq!(base_name(Some("  "), "https://a.test/path/clip.m3u8"), "clip");
        assert_eq!(base_name(None, "https://a.test/"), "Video");
        // An audio save is asked for by `Song.m4a` or `Song.mp3`; the extension is added once, from the saved format.
        assert_eq!(base_name(Some("Song.m4a"), "https://a.test/x.m3u8"), "Song");
        assert_eq!(base_name(Some("Song.mp3"), "https://a.test/x.m3u8"), "Song");
        assert_eq!(output_name("Song", None, "m4a"), "Song.m4a");
        assert_eq!(output_name("Film", Some(1080), "mp4"), "Film 1080p.mp4");
        assert_eq!(output_name("Film", None, "ts"), "Film.ts");
        assert_eq!(part_file_name("Film 1080p.mp4", TrackRole::Main), "Film 1080p.mp4.part");
        assert_eq!(part_file_name("Film 1080p.mp4", TrackRole::Video), "Film 1080p.mp4.video.part");
        assert_eq!(part_file_name("Film 1080p.mp4", TrackRole::Audio), "Film 1080p.mp4.audio.part");
    }

    #[test]
    fn resume_cuts_to_the_recorded_length() {
        let side = TrackSide { done: 12, bytes: 5000, total: 100, last_len: Some(400) };
        // The file has more bytes than the record (the last segments were written, the sidecar lagged): cut back.
        assert_eq!(resume_point(Some(&side), 100, 5600), (12, 5000));
        assert_eq!(resume_point(Some(&side), 100, 5000), (12, 5000));
        // A shorter file than the record, another segment count, or no record: start over.
        assert_eq!(resume_point(Some(&side), 100, 4999), (0, 0));
        assert_eq!(resume_point(Some(&side), 99, 6000), (0, 0));
        assert_eq!(resume_point(None, 100, 6000), (0, 0));
        let odd = TrackSide { done: 101, bytes: 1, total: 100, last_len: None };
        assert_eq!(resume_point(Some(&odd), 100, 10), (0, 0));
    }

    #[test]
    fn the_last_segment_must_match_what_the_part_holds() {
        let side = TrackSide { done: 3, bytes: 30, total: 9, last_len: Some(4) };
        assert!(last_segment_matches(&side, b"abcd", b"abcd"));
        // Another rendition: same length, other bytes; or another length.
        assert!(!last_segment_matches(&side, b"abcd", b"abce"));
        assert!(!last_segment_matches(&side, b"abcde", b"bcde"));
        // A record with no length can't vouch for anything.
        assert!(!last_segment_matches(&TrackSide { last_len: None, ..side.clone() }, b"abcd", b"abcd"));
    }

    fn dash(body: &str) -> Dash {
        let text = format!(
            "<MPD type=\"static\" mediaPresentationDuration=\"PT100S\">{body}</MPD>"
        );
        super::super::dash::parse(&text, "https://cdn.test/m.mpd").unwrap()
    }

    const DASH_BODY: &str = "<Period>\
<AdaptationSet mimeType=\"video/mp4\"><SegmentTemplate timescale=\"1\" duration=\"10\" media=\"v$RepresentationID$-$Number$.m4s\"/>\
<Representation id=\"lo\" bandwidth=\"800000\" height=\"360\"/><Representation id=\"hi\" bandwidth=\"4000000\" height=\"1080\"/></AdaptationSet>\
<AdaptationSet mimeType=\"audio/mp4\" lang=\"en\"><SegmentTemplate timescale=\"1\" duration=\"10\" media=\"a-$Number$.m4s\"/>\
<Representation id=\"a\" bandwidth=\"128000\"/></AdaptationSet>\
<AdaptationSet mimeType=\"audio/mp4\" lang=\"de\"><SegmentTemplate timescale=\"1\" duration=\"10\" media=\"d-$Number$.m4s\"/>\
<Representation id=\"d\" bandwidth=\"96000\"/></AdaptationSet></Period>";

    #[test]
    fn separate_audio_requires_a_joinable_video() {
        let mut d = dash(DASH_BODY);
        let choice = probe_dash(&d).variants[0].id.clone();
        for r in &mut d.video {
            r.codecs = Some("vp08.00".to_owned());
            r.webm = true;
        }
        assert!(probe_dash(&d).variants.is_empty());
        assert!(select_dash(&d, &spec(StreamKind::Dash, &choice, None)).is_err());
        d.audio.clear();
        assert_eq!(probe_dash(&d).variants.len(), 2);
        for codec in ["ac-4", "dtsc", "alac", "ac3", "eac3", "dtsh"] {
            assert!(super::super::incompatible_join_audio(Some(codec)), "{codec}");
        }
        assert!(!super::super::incompatible_join_audio(Some("unknown")));
    }

    #[test]
    fn mux_language_embedded_only_when_unique() {
        let one = audio_master(OTHER);
        assert_eq!(select_hls(&one, &automatic_spec(&one)).unwrap().audio_language.as_deref(), Some("hi"));
        let pair = audio_master(&format!("{INSIDE}{OTHER}"));
        assert_eq!(select_hls(&pair, &automatic_spec(&pair)).unwrap().audio_language, None);
    }

    #[test]
    fn mux_language_dash_reorder_and_removal() {
        let mut d = dash(DASH_BODY);
        let p = probe_dash(&d);
        let explicit = spec(StreamKind::Dash, &p.variants[0].id, Some(&p.audio_tracks[1].id));
        let auto = spec(StreamKind::Dash, &p.variants[0].id, None);
        d.audio.swap(0, 1);
        for (index, set) in d.audio.iter_mut().enumerate() { set.index = index + 1; }
        assert_eq!(select_dash(&d, &explicit).unwrap().1.unwrap().lang.as_deref(), Some("de"));
        assert_eq!(select_dash(&d, &auto).unwrap().1.unwrap().lang.as_deref(), Some("en"));
        d.audio.remove(0);
        assert!(select_dash(&d, &explicit).is_err());
    }

    #[test]
    fn dash_container_change_cannot_take_over_a_saved_choice() {
        let mut d = dash(DASH_BODY);
        let probe = probe_dash(&d);
        let id = &probe.variants[0].id;
        d.video[1].webm = true;
        // Media3 can read WebM VP9 pictures for a join with separate AAC.
        assert_eq!(probe_dash(&d).variants.len(), 2);
        assert!(select_dash(&d, &spec(StreamKind::Dash, id, None)).is_err());
        d.video[1].webm = false;
        d.audio[0].reps[0].webm = true;
        assert!(select_dash(&d, &spec(StreamKind::Dash, id, None)).is_err());
    }

    #[test]
    fn dash_automatic_and_picker_avoid_an_unjoinable_first_language() {
        let mut d = dash(DASH_BODY);
        d.audio[0].reps[0].codecs = Some("opus".into());
        d.audio[1].reps[0].codecs = Some("mp4a.40.2".into());
        let p = probe_dash(&d);
        let auto = spec(StreamKind::Dash, &p.variants[0].id, None);
        assert_eq!(select_dash(&d, &auto).unwrap().1.unwrap().lang.as_deref(), Some("de"));
        assert_eq!(p.audio_tracks.len(), 1);
        assert_eq!(p.audio_tracks[0].lang.as_deref(), Some("de"));
        assert_eq!(serde_json::to_value(&p.audio_tracks[0]).unwrap()["codecs"], "mp4a.40.2");
        d.video.clear();
        assert_eq!(probe_dash(&d).variants.len(), 2);
    }

    #[test]
    fn dash_prefers_joinable_audio_without_changing_saved_choices() {
        let mut d = dash(&DASH_BODY.replace(
            r#"<Representation id="a" bandwidth="128000"/>"#,
            r#"<Representation id="a" bandwidth="128000" codecs="opus"/>
               <Representation id="b" bandwidth="96000" codecs="mp4a.40.2"/>"#,
        ));
        let old = dash_audio_id(&d.audio[0]);
        let probe = probe_dash(&d);
        let picked = spec(StreamKind::Dash, &probe.variants[0].id, Some(&probe.audio_tracks[0].id));
        assert_eq!(probe.audio_tracks[0].bandwidth, Some(96000));
        assert_eq!(select_dash(&d, &picked).unwrap().1.unwrap().bandwidth, 96000);
        assert_eq!(select_dash(&d, &spec(StreamKind::Dash, &probe.variants[0].id, None)).unwrap().1.unwrap().bandwidth, 96000);
        assert_eq!(select_dash(&d, &spec(StreamKind::Dash, "v0.0", Some(&old))).unwrap().1.unwrap().bandwidth, 128000);
        let other = d.audio[0].reps.remove(0);
        assert_eq!(select_dash(&d, &picked).unwrap().1.unwrap().bandwidth, 96000);
        d.audio[0].reps[0] = other;
        assert!(select_dash(&d, &picked).is_err());
        d.video.clear();
        assert_eq!(select_dash(&d, &spec(StreamKind::Dash, &old, None)).unwrap().0.bandwidth, 128000);
    }

    #[test]
    fn dash_anonymous_audio_uses_bandwidth_and_refuses_ambiguous_refreshes() {
        let mut d = dash(&DASH_BODY.replace(
            r#"<Representation id="a" bandwidth="128000"/>"#,
            r#"<Representation bandwidth="128000" codecs="opus"/>
               <Representation bandwidth="96000" codecs="mp4a.40.2"/>
               <Representation bandwidth="64000" codecs="mp4a.40.2"/>"#,
        ));
        let p = probe_dash(&d);
        let choice = spec(StreamKind::Dash, &p.variants[0].id, Some(&p.audio_tracks[0].id));
        assert_eq!(select_dash(&d, &choice).unwrap().1.unwrap().bandwidth, 96000);
        let duplicate = d.audio[0].reps[1].clone();
        d.audio[0].reps.push(duplicate);
        assert!(select_dash(&d, &choice).is_err());
        let ambiguous = probe_dash(&d);
        assert!(!ambiguous.audio_tracks.iter().any(|a| a.id == p.audio_tracks[0].id));
        let auto = spec(StreamKind::Dash, &ambiguous.variants[0].id, None);
        assert!(select_dash(&d, &auto).is_err());
        d.audio.push(d.audio[0].clone());
        d.audio.last_mut().unwrap().reps.pop();
        assert!(select_dash(&d, &choice).is_err());
    }

    #[test]
    fn dash_reordered_same_height_selects_original_segments_or_refuses() {
        let a = r#"<Representation id="a" height="720" bandwidth="800"><BaseURL>a.mp4</BaseURL></Representation>"#;
        let b = r#"<Representation id="b" height="720" bandwidth="800"><BaseURL>b.mp4</BaseURL></Representation>"#;
        let read = |rows: &str| dash(&format!(r#"<Period><AdaptationSet mimeType="video/mp4">{rows}</AdaptationSet></Period>"#));
        let p = probe_dash(&read(&format!("{a}{b}")));
        let choice = spec(StreamKind::Dash, &p.variants[0].id, None);
        let reordered = read(&format!("{b}{a}"));
        let (video, _) = select_dash(&reordered, &choice).unwrap();
        assert_eq!(video.plan().unwrap().segments[0].url, "https://cdn.test/a.mp4");
        assert!(select_dash(&read(b), &choice).is_err());
        assert!(select_dash(&read(&format!("{a}{a}")), &choice).is_err());

        let a = a.replace(r#"id="a""#, "");
        let b = b.replace(r#"id="b""#, "");
        let anonymous = probe_dash(&read(&format!("{a}{b}")));
        let choice = spec(StreamKind::Dash, &anonymous.variants[0].id, None);
        let reordered = read(&format!("{b}{a}"));
        let (video, _) = select_dash(&reordered, &choice).unwrap();
        assert_eq!(video.plan().unwrap().segments[0].url, "https://cdn.test/a.mp4");
    }

    #[test]
    fn dash_video_without_audio_does_not_acquire_a_new_automatic_track() {
        let mut d = dash(DASH_BODY);
        let audio = std::mem::take(&mut d.audio);
        let choice = spec(StreamKind::Dash, &probe_dash(&d).variants[0].id, None);
        assert!(select_dash(&d, &choice).unwrap().1.is_none());
        d.audio = audio;
        assert!(select_dash(&d, &choice).is_err());
    }

    #[test]
    fn dash_anonymous_aac_stays_selected_when_opus_becomes_faster() {
        let body = DASH_BODY.replace(
            r#"<Representation id="a" bandwidth="128000"/>"#,
            r#"<Representation bandwidth="64000" codecs="opus"/>
               <Representation bandwidth="96000" codecs="mp4a.40.2"/>"#,
        );
        let p = probe_dash(&dash(&body));
        let refreshed = dash(&body.replace("64000", "128000"));
        for audio in [None, Some(p.audio_tracks[0].id.as_str())] {
            let choice = spec(StreamKind::Dash, &p.variants[0].id, audio);
            let selected = select_dash(&refreshed, &choice).unwrap().1.unwrap();
            assert_eq!(selected.codecs.as_deref(), Some("mp4a.40.2"));
        }
        let mut sound_only = dash(&body);
        sound_only.video.clear();
        let id = probe_dash(&sound_only).variants[0].id.clone();
        sound_only.audio[0].reps[0].bandwidth = 128000;
        let choice = spec(StreamKind::Dash, &id, None);
        assert_eq!(select_dash(&sound_only, &choice).unwrap().0.codecs.as_deref(), Some("mp4a.40.2"));
    }

    #[test]
    fn dash_anonymous_audio_rejects_replacement_at_same_bitrate() {
        let a = r#"<Representation bandwidth="96000" codecs="mp4a.40.2"><BaseURL>a.m4a</BaseURL></Representation>"#;
        let b = r#"<Representation bandwidth="64000" codecs="mp4a.40.2"><BaseURL>b.m4a</BaseURL></Representation>"#;
        let read = |rows: &str| dash(&format!(r#"<Period>
            <AdaptationSet mimeType="video/mp4"><Representation id="v"><BaseURL>v.mp4</BaseURL></Representation></AdaptationSet>
            <AdaptationSet mimeType="audio/mp4">{rows}</AdaptationSet></Period>"#));
        let first = read(&format!("{a}{b}"));
        let p = probe_dash(&first);
        let replacement = read(&b.replace("64000", "96000"));
        let old = legacy_join_identity(&first.audio[0], &first.audio[0].reps[0]);
        let saved = spec(StreamKind::Dash, "v0.0", Some(&old));
        assert_eq!(select_dash(&first, &saved).unwrap().1.unwrap().bandwidth, 96000);
        for audio in [None, Some(p.audio_tracks[0].id.as_str())] {
            let choice = spec(StreamKind::Dash, &p.variants[0].id, audio);
            assert!(select_dash(&first, &choice).is_ok());
            assert!(select_dash(&replacement, &choice).is_err());
        }
    }

    #[test]
    fn dash_ambiguous_probe_cannot_become_unique_after_one_copy_disappears() {
        let a = r#"<Representation id="same" height="720"><BaseURL>a.mp4</BaseURL></Representation>"#;
        let b = a.replace("a.mp4", "b.mp4");
        let read = |rows: &str| dash(&format!(r#"<Period><AdaptationSet mimeType="video/mp4">{rows}</AdaptationSet></Period>"#));
        assert!(probe_dash(&read(&format!("{a}{b}"))).variants.is_empty());
        assert_eq!(probe_dash(&read(&b)).variants.len(), 1);
    }

    #[test]
    fn dash_anonymous_templates_ignore_unused_manifest_tokens() {
        let body = DASH_BODY.replace(r#"id="lo""#, "").replace(r#"id="a""#, "");
        let text = format!(r#"<MPD mediaPresentationDuration="PT100S">{body}</MPD>"#);
        let read = |token: &str| super::super::dash::parse(&text, &format!("https://cdn.test/m.mpd?token={token}")).unwrap();
        let p = probe_dash(&read("one"));
        let choice = spec(StreamKind::Dash, &p.variants[1].id, None);
        assert!(select_dash(&read("two"), &choice).is_ok());
    }

    #[test]
    fn dash_probe_and_selection() {
        let d = dash(DASH_BODY);
        let p = probe_dash(&d);
        assert_eq!(p.variants[0].id, format!("{}:{}", d.video[1].video_identity(), p.audio_tracks[0].id));
        assert_eq!(p.variants[0].est_bytes, Some(50_000_000));
        assert_eq!(p.variants[0].audio, "separate");
        assert_eq!(p.audio_tracks.len(), 2);
        assert_ne!(p.audio_tracks[0].id, p.audio_tracks[1].id);
        let (v, a) = select_dash(&d, &spec(StreamKind::Dash, "v0.0", Some("a2"))).unwrap();
        assert_eq!(v.height, Some(360));
        assert_eq!(a.unwrap().id, "a2.0");
        let (_, a) = select_dash(&d, &spec(StreamKind::Dash, "v0.1", None)).unwrap();
        assert_eq!(a.unwrap().id, "a1.0");
        assert!(select_dash(&d, &spec(StreamKind::Dash, "nope", None)).is_err());
    }
}
