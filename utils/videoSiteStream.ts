// Starting a video-site row that is a playlist (HLS or DASH): the site only streams it, so the same stream download the
// browser's stream sheet starts is used. Pure apart from the two engine calls it is handed. Plain node can import this file.
import type { DownloadOptions, EngineResult, StreamProbe, StreamSelection, StreamVariant } from 'maglev-engine';
import { audioTracksFor, buildSelection, defaultVariant, isAudioOnly } from '../components/browser/streamChoice.ts';
import { engineHeaders, normalizedSoundLanguage, type VideoSiteOption } from './videoSites.ts';

/** The tallest variant at or below `height`; when every variant is taller, the shortest (as the stream sheet's quality pick). */
function pictureVariant(variants: readonly StreamVariant[], height: number | null): StreamVariant | null {
  const sized = variants.filter((v) => v.height != null);
  if (height == null || sized.length === 0) return defaultVariant(variants);
  const under = sized.filter((v) => (v.height as number) <= height);
  if (under.length > 0) return defaultVariant(under);
  return sized.reduce((a, b) => ((b.height as number) < (a.height as number) ? b : a));
}

/** A fully specified codec must keep its profile. A generic AV1 row was ranked as 8-bit. */
function codecMatches(reader: string, probe: string): boolean {
  if (reader === probe) return true;
  if (reader.includes('.')) return false;
  const parts = probe.split('.');
  if (reader === 'h264' || reader === 'avc1' || reader === 'avc3') {
    return parts[0] === 'avc1' || parts[0] === 'avc3' || probe === 'h264';
  }
  if (reader === 'av1' || reader === 'av01') {
    return probe === 'av1' || (parts[0] === 'av01' && (parts.length === 1 || parts[3] === '08'));
  }
  return probe.startsWith(reader + '.');
}

/** A media playlist has no choices. On a master, match the original dimensions (also for portrait video)
 * and codec before using the reader's bitrate to disambiguate otherwise identical pictures. */
function matchedPicture(variants: readonly StreamVariant[], picture: NonNullable<VideoSiteOption['video']['streamPicture']>, kind: StreamProbe['kind']): StreamVariant | null {
  const only = variants[0];
  if (kind === 'hls' && variants.length === 1 && only.audio === 'muxed' && only.height == null && only.codecs == null && only.bandwidth === 0) return only;
  const matches = variants.filter((v) => {
    if (v.audio === 'none') return false;
    if (picture.height != null && v.height !== picture.height) return false;
    if (picture.width != null && v.width != null && v.width !== picture.width) return false;
    if (!picture.codec) return !isAudioOnly(v);
    if (typeof v.codecs !== 'string') return false;
    return v.codecs.toLowerCase().split(',').some(raw => codecMatches(picture.codec, raw.trim()));
  });
  if (matches.length === 1) return matches[0];
  const exact = matches.filter(v => v.bandwidth === picture.bandwidth);
  return exact.length === 1 ? exact[0] : null;
}

/**
 * The variant (and sound track) of a probe that a row stands for. A site's row is one rendition (yt-dlp lists each
 * playlist rendition on its own). Match a reader row before considering bandwidth. Only callers without
 * a reader picture use a height preference. Audio only prefers the sound-only variant with most bandwidth.
 */
export function chooseStreamSelection(probe: StreamProbe, option: Pick<VideoSiteOption, 'height' | 'audioOnly'> & Partial<Pick<VideoSiteOption, 'video' | 'stream'>>): StreamSelection | null {
  if ((option.stream && option.stream !== probe.kind) || probe.variants.length === 0) return null;
  let variant: StreamVariant | null;
  if (option.audioOnly) {
    const eligible = probe.variants.filter(v => v.audio !== 'none' && selectionWithSound(probe, v, option.video) !== null);
    if (!eligible.length) return null;
    const sounds = eligible.filter(isAudioOnly);
    const pool = sounds.length > 0 ? sounds : eligible;
    variant = pool.reduce((a, b) => (b.bandwidth > a.bandwidth ? b : a));
  } else if (option.video?.streamPicture) {
    const eligible = probe.variants.filter(v => selectionWithSound(probe, v, option.video) !== null);
    variant = matchedPicture(eligible, option.video.streamPicture, probe.kind);
  } else {
    // A sound-only rendition cannot replace a picture whose sound group is unavailable.
    const pictures = probe.variants.filter(v => !isAudioOnly(v));
    const eligible = (pictures.length ? pictures : probe.variants).filter(v => selectionWithSound(probe, v, option.video) !== null);
    const preferred = pictureVariant(eligible, option.height);
    const audible = eligible.filter(v => v.height === preferred?.height && v.audio !== 'none');
    variant = preferred?.audio === 'none' ? defaultVariant(audible) ?? preferred : preferred;
  }
  if (!variant?.id?.trim() || probe.variants.filter(v => v.id === variant.id).length !== 1) return null;
  return selectionWithSound(probe, variant, option.video);
}

/** Check each picture's audio group before breaking a tie on bitrate. */
function selectionWithSound(probe: StreamProbe, variant: StreamVariant, video?: VideoSiteOption['video']): StreamSelection | null {
  const language = video?.soundIdentity?.language;
  if (!video?.sharedStreamSoundConflict && !(language && variant.audio === 'separate')) {
    const selected = buildSelection(probe.kind, probe, variant);
    if (variant.audio === 'separate' && !variant.mixedAudio && !selected?.audioId?.trim()) return null;
    return selected;
  }

  // Only this variant's separate tracks can prove which language the engine will download.
  if (variant.audio !== 'separate' || !language || (probe.kind === 'hls' && !variant.audioTrackIds)) return null;
  const matching = audioTracksFor(variant, probe.audioTracks).filter((track) => normalizedSoundLanguage(track.lang) === language);
  const id = matching.length === 1 ? matching[0].id : null;
  // The probe and its scope must both identify that track unambiguously by the ID sent to the engine.
  if (!id?.trim() || (variant.audioTrackIds && variant.audioTrackIds.filter((scopedId) => scopedId === id).length !== 1)
    || probe.audioTracks.filter((track) => track.id === id).length !== 1) return null;
  return buildSelection(probe.kind, probe, variant, id);
}

interface StreamDeps {
  probeStream: (url: string, options?: DownloadOptions) => Promise<EngineResult<StreamProbe>>;
  startDownload: (url: string, options?: DownloadOptions) => Promise<EngineResult<{ id: string }>>;
}

/**
 * Reads the row's playlist, then starts the stream download for it with `options` (name, folder, page address). A
 * playlist the engine can't read (locked, live, unsupported) comes back as its own error, which the screen words.
 */
export async function startVideoSiteStream(
  deps: StreamDeps,
  option: VideoSiteOption,
  options: DownloadOptions,
): Promise<EngineResult<{ id: string }>> {
  const headers = engineHeaders(option.video);
  const probe = await deps.probeStream(option.video.url, { headers });
  if (!probe.ok) return probe;
  const stream = chooseStreamSelection(probe, option);
  if (!stream) return { ok: false, code: 'STREAM_UNSUPPORTED', debugMessage: 'no stream variant matched the row' };
  // Audio only takes the sound out of the saved stream (an `.m4a`, or an MP3 when `options` ask for one); the engine
  // reads the one saved track, so a sound row says so here and a picture row does not.
  return deps.startDownload(option.video.url, { ...options, headers, stream, ...(option.audioOnly ? { extractAudio: true } : {}) });
}
