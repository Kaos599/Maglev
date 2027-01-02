/**
 * Pure choices for the stream sheet: quality labels,
 * the preselected quality and audio track, and the selection sent to startDownload.
 */
import type { StreamAudioTrack, StreamKind, StreamProbe, StreamSelection, StreamVariant } from '../../modules/maglev-engine/src/MaglevEngine.types';
import { playlistKind } from './defaultName.ts';
import { sizeLabel } from '../../constants/format.ts';
import { browserCopy as bc } from '../../constants/browserCopy.ts';
import type { StreamQuality } from '../../utils/prefs/browser.ts';

/** Some playlists advertise 0x0 when the video dimensions are unknown. */
function hasHeight(v: StreamVariant): v is StreamVariant & { height: number } {
  return Number.isInteger(v.height) && (v.height ?? 0) > 0;
}

/** The tallest variant; without heights, the one with the most bandwidth. Null when there are none. */
export function defaultVariant(variants: readonly StreamVariant[]): StreamVariant | null {
  let best: StreamVariant | null = null;
  let tallest = 0;
  for (const v of variants) {
    const height = hasHeight(v) ? v.height : 0;
    if (!best || height > tallest || (height === tallest && v.bandwidth > best.bandwidth)) {
      best = v;
      tallest = height;
    }
  }
  return best;
}

/**
 * The variant the stream sheet preselects for the "Video quality" setting. A height ('2160' to '360') takes the
 * tallest variant at or below it; when every variant is taller, the shortest one.
 * Without any heights, the lowest bandwidth picture. 'ask' preselects nothing (null), so the user picks.
 */
export function pickStreamVariant(variants: readonly StreamVariant[], quality: StreamQuality): StreamVariant | null {
  if (quality === 'ask') return null;
  if (variants.length === 0) return defaultVariant(variants);
  const cap = Number(quality);
  const sized = variants.filter(hasHeight);
  if (sized.length === 0) {
    const pictures = variants.filter((v) => !isAudioOnly(v));
    return (pictures.length ? pictures : variants).reduce((a, b) => (b.bandwidth < a.bandwidth ? b : a));
  }
  const under = sized.filter((v) => (v.height as number) <= cap);
  if (under.length) return defaultVariant(under);
  return sized.reduce((a, b) => ((b.height as number) < (a.height as number) ? b : a));
}

const VIDEO_CODEC = /(^|,)\s*(avc[1-4]|hvc1|hev1|vp0?[89]|av01|dv[ah][1e]|mp4v|theora)/i;

/** True for a variant that has no picture: no height and CODECS that name no video codec. */
export function isAudioOnly(v: StreamVariant): boolean {
  return !hasHeight(v) && typeof v.codecs === 'string' && !!v.codecs.trim() && !VIDEO_CODEC.test(v.codecs);
}

/** "1080p", "Audio only", or Low / Medium / High quality by bandwidth when the stream gives no height. */
export function qualityName(v: StreamVariant, all: readonly StreamVariant[]): string {
  if (hasHeight(v)) return bc.stream.height({ pixels: v.height });
  if (isAudioOnly(v)) return bc.stream.audioOnly;
  if (!Number.isFinite(v.bandwidth) || v.bandwidth <= 0) {
    const index = all.findIndex(x => x.id === v.id);
    return all.length > 1 && index >= 0 ? bc.stream.numbered({ position: index + 1 }) : bc.stream.title;
  }
  const blind = all.filter((x) => !hasHeight(x) && !isAudioOnly(x) && x.bandwidth > 0 && Number.isFinite(x.bandwidth)).sort((a, b) => a.bandwidth - b.bandwidth);
  if (blind.length <= 1) return bc.stream.mediumQuality;
  const i = blind.findIndex((x) => x.id === v.id);
  if (i <= 0) return bc.stream.lowQuality;
  if (i === blind.length - 1) return bc.stream.highQuality;
  return bc.stream.mediumQuality;
}

/** "1080p · ~1.2 GB" (a stream's size is always an estimate). The size is left out when it is unknown. */
export function qualityLabel(v: StreamVariant, all: readonly StreamVariant[], size = v.estBytes): string {
  const name = qualityName(v, all);
  return size != null && size > 0 ? bc.stream.withSize({ name, size: sizeLabel(size, false) }) : name;
}

/** The track name, else its language, else "Track N" (N counts from 1). */
export function audioLabel(t: StreamAudioTrack, index: number): string {
  const name = t.name?.trim() || t.lang?.trim() || bc.stream.track({ position: index + 1 });
  return /^(?:mp4a(?:\.40\.\d+)?|aac)$/i.test(t.codecs?.trim() ?? '') ? `${name} · AAC` : name;
}

/** Keep probe order and original IDs. An empty HLS group shares no tracks. */
export function audioTracksFor(v: StreamVariant | null | undefined, tracks: readonly StreamAudioTrack[]): readonly StreamAudioTrack[] {
  // A visible switch to a muxed picture must clear the previous language, even if the
  // manifest names the same audio group. A stale pick at submission is still rejected.
  if (!v || v.audio !== 'separate') return [];
  if (!v.audioTrackIds) return tracks;
  const ids = new Set(v.audioTrackIds);
  return tracks.filter((t) => ids.has(t.id));
}

/** HLS variant rates already include sound. Other manifests advertise the streams separately. */
export function selectionBytes(v: StreamVariant | undefined | null, probe: StreamProbe | null, picked: string | null): number | null {
  if (!v || v.estBytes == null) return null;
  if (!probe || probe.kind === 'hls' || v.audio !== 'separate') return v.estBytes;
  const tracks = audioTracksFor(v, probe.audioTracks);
  const id = displayedAudio(v, tracks, picked);
  const rate = tracks.find(track => track.id === id)?.bandwidth;
  if (!rate || rate < 0 || rate > 400_000_000 || !(probe.durationSec > 0)) return null;
  const total = v.estBytes + Math.floor(rate / 8 * probe.durationSec);
  return Number.isSafeInteger(total) ? total : null;
}

/** True when the sheet should ask for an audio language. */
export function needsAudioPicker(v: StreamVariant | null | undefined, tracks: readonly StreamAudioTrack[]): boolean {
  return !!v && v.audio === 'separate' && audioTracksFor(v, tracks).length > (v.mixedAudio ? 0 : 1);
}

/** The first track, unless the user picked one that still exists. Null when there are none. */
export function defaultAudio(tracks: readonly StreamAudioTrack[], pickedId?: string | null): string | null {
  return tracks.find((t) => t.id === pickedId)?.id ?? tracks[0]?.id ?? null;
}

/** A displayed default is not evidence of a language press. */
export function displayedAudio(v: StreamVariant | null, tracks: readonly StreamAudioTrack[], picked?: string | null): string | null {
  if (!v?.mixedAudio) return defaultAudio(tracks, picked);
  const id = picked ?? v.mixedAudio.defaultId;
  return tracks.find((t) => t.id === id)?.id ?? null;
}

/** What startDownload receives as `stream`. Audio is sent only for a variant whose audio is separate. */
export function buildSelection(kind: StreamKind, probe: Pick<StreamProbe, 'audioTracks'>, v: StreamVariant, pickedAudio?: string | null): StreamSelection | null {
  const sel: StreamSelection = { kind, variantId: v.id };
  if (v.audio === 'separate') {
    const tracks = audioTracksFor(v, probe.audioTracks);
    if (v.mixedAudio && pickedAudio == null) {
      return displayedAudio(v, tracks) == null ? null : sel;
    }
    sel.audioId = defaultAudio(tracks, pickedAudio);
    if (v.audioTrackIds && sel.audioId == null) return null;
  }
  // Only a visible quality change may replace a pick. Never submit a different track or drop one.
  if ((v.audioTrackIds || (kind !== 'hls' && v.audio === 'separate')) && pickedAudio != null && sel.audioId !== pickedAudio) return null;
  return sel;
}

/** Identify a candidate from its path before probing the playlist. */
export function streamKindOfLink(url: string): StreamKind | null {
  return playlistKind(null, url);
}
