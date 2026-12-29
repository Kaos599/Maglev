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

/**
 * The variant (and sound track) of a probe that a row stands for. A site's row is one rendition (yt-dlp lists each
 * playlist rendition on its own), so a media playlist has the one variant; a master playlist gives the picture at the
 * row's height, or for Audio only the variant with no picture, else the one with the most bandwidth.
 */
export function chooseStreamSelection(probe: StreamProbe, option: Pick<VideoSiteOption, 'height' | 'audioOnly'> & Partial<Pick<VideoSiteOption, 'video'>>): StreamSelection | null {
  if (probe.variants.length === 0) return null;
  let variant: StreamVariant | null;
  if (option.audioOnly) {
    const sounds = probe.variants.filter(isAudioOnly);
    const pool = sounds.length > 0 ? sounds : probe.variants;
    variant = pool.reduce((a, b) => (b.bandwidth > a.bandwidth ? b : a));
  } else {
    variant = pictureVariant(probe.variants, option.height);
  }
  if (!variant) return null;
  if (!option.video?.sharedStreamSoundConflict) return buildSelection(probe.kind, probe, variant);

  // Only this variant's separate tracks can prove which language the engine will download.
  const language = option.video.soundIdentity?.language;
  if (probe.kind !== 'hls' || variant.audio !== 'separate' || !variant.audioTrackIds || !language) return null;
  const matching = audioTracksFor(variant, probe.audioTracks).filter((track) => normalizedSoundLanguage(track.lang) === language);
  const id = matching.length === 1 ? matching[0].id : null;
  // The probe and its scope must both identify that track unambiguously by the ID sent to the engine.
  if (!id || variant.audioTrackIds.filter((scopedId) => scopedId === id).length !== 1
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
