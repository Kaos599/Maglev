import { sha256Hex } from './search/sha256.ts';
import { sizeLabel } from '../constants/format.ts';
import { photoCopy } from '../constants/copy.ts';
import type { AudioFormatPref } from './audioLadder.ts';
import { languageName, linkKind, lyricsPrivateOf, readingLine, photoIdentity, photoPage, photoPosition, type VideoSiteInfo, type VideoSiteOption, type VideoSitePhoto, type VideoSitePostVideo, type VideoSiteSubtitle } from './videoSites.ts';

/**
 * What one download is: the picture and sound, the sound alone, a post's photos, or every item of a post with photos
 * and videos (`all`: photos as photos, videos as video).
 */
export type DownloadMode = 'all' | 'video' | 'audio' | 'photo';

/** The kinds a read has. `hasAll` is a post with photos and videos together. */
export interface ModeChoices {
  hasVideo: boolean;
  hasAudio: boolean;
  hasPhoto: boolean;
  hasAll: boolean;
}

/** The old two-tier MP3 quality, kept only for the estimate and the line below when no fixed bitrate is given. Normal is variable bit rate (`mp3Bitrate` 0), up to about 190 kbps; quiet or narrow sound comes out lower, so the size below is a ceiling. Small is variable too, at about 130 kbps, so it is always the smaller file. */
export type Mp3Quality = 'normal' | 'small';

/** About how big the MP3 comes out, from the length of the video. Null when the length is unknown. */
export function mp3EstBytes(q: Mp3Quality, durationSec: number | null): number | null {
  if (!durationSec || durationSec <= 0) return null;
  const kbps = q === 'small' ? 130 : 190;
  return Math.round((kbps * 1000 / 8) * durationSec);
}

/** A read answer is usable for a download for this long: site links expire (the same 10 minutes the native read cache keeps). */
export const OPTIONS_FRESH_MS = 10 * 60 * 1000;

/** Download options never waits on a read longer than this (the same limit as the card's background job). */
export const OPTIONS_HARD_LIMIT_MS = 3 * 60 * 1000;

/**
 * How long a read may still run: the 3-minute limit counted from [since], when the Quick card began it (a read handed
 * over from the card has used part of it), or the whole limit when there is no usable start.
 */
export function msLeftOfReadLimit(since: number | null, now: number): number {
  if (since === null || since > now || now - since >= OPTIONS_HARD_LIMIT_MS) return OPTIONS_HARD_LIMIT_MS;
  return OPTIONS_HARD_LIMIT_MS - (now - since);
}

/** True while an answer read at [readAt] is less than 10 minutes old. */
export function answerIsFresh(readAt: number, now: number): boolean {
  return now - readAt >= 0 && now - readAt < OPTIONS_FRESH_MS;
}

/** How long until an answer read at [readAt] goes stale; 0 when it already has. */
export function msUntilStale(readAt: number, now: number): number {
  return Math.max(0, readAt + OPTIONS_FRESH_MS - now);
}

/** A row's identity across reads and language changes: its height (an HDR row has its own), or "audio". Row ids change with the sound track. */
export function optionKey(o: Pick<VideoSiteOption, 'audioOnly' | 'height' | 'hdr'>): string {
  return o.audioOnly ? 'audio' : `${o.height}${o.hdr ? 'hdr' : ''}`;
}

/**
 * The kinds the switch offers match the post: a video (a reel, a video tweet) is Video and Audio, never Photo (its cover
 * is not a photo); a post of photos only is Photo; photos with videos add All; a sound only is Audio. [photoCount] and
 * [videoItemCount] are the post's photos and the videos placed among them (`info.photos`, `info.videoItems`).
 */
export function modeChoices(options: readonly VideoSiteOption[], photoCount = 0, videoItemCount = 0, sourceCount = 0): ModeChoices {
  const hasVideo = options.some((o) => !o.audioOnly);
  return { hasVideo, hasAudio: sourceCount > 0 || options.some((o) => o.audioOnly), hasPhoto: photoCount > 0, hasAll: photoCount > 0 && videoItemCount > 0 };
}

/**
 * The mode the screen is on: what you picked when the read has it; a post of photos only is Photo; else the one kind
 * the read has. The switch shows only when there are two kinds or more. A post with photos and videos opens on All
 * ([picked] false: you haven't touched the switch yet).
 */
export function activeModeOf(mode: DownloadMode, c: ModeChoices, picked = true): DownloadMode {
  if (c.hasAll && (!picked || mode === 'all')) return 'all';
  if (!c.hasVideo && !c.hasAudio) return 'photo';
  if (mode === 'photo') return c.hasPhoto ? 'photo' : c.hasVideo ? 'video' : 'audio';
  if (mode === 'all') return c.hasVideo ? 'video' : 'audio';
  return !c.hasAudio ? 'video' : !c.hasVideo ? 'audio' : mode;
}

/** The switch's halves, in its order: only the kinds the read has. */
export function modeOptions(c: ModeChoices): DownloadMode[] {
  return [c.hasAll ? 'all' : null, c.hasVideo ? 'video' : null, c.hasAudio ? 'audio' : null, c.hasPhoto ? 'photo' : null].filter((m): m is DownloadMode => m !== null);
}

/**
 * The queue quality All saves a post's videos at, from the Video quality setting ('2160' … '360', 'ask'): the setting
 * when the queue has it, else "best" (up to 1080p). As `QuickVideoFlow.allQuality` in Kotlin.
 */
export function allQueueQuality(setting: string): 'best' | '1080p' | '720p' | '480p' | '360p' {
  const q = setting.endsWith('p') ? setting : `${setting}p`;
  return q === '1080p' || q === '720p' || q === '480p' || q === '360p' ? q : 'best';
}

/**
 * The footer summarizes the selected file. For a joined video the total follows the resolution,
 * before optional sound and subtitle details. The sound language shows only when the video
 * has more than one; the sound quality only when there is a choice. The size is plain when the site gave the real length, "~" when it is an estimate, and "size unknown" when there is none.
 */
export function youllGet(p: {
  mode: DownloadMode;
  picked: Pick<VideoSiteOption, 'height' | 'estBytes' | 'sizeExact' | 'hdr'> & Partial<Pick<VideoSiteOption, 'audio' | 'extractAudio'>>;
  soundLanguage: string | null;
  soundQuality?: 'small' | 'normal' | null;
  videoAudioKbps?: number | null;
  subtitleCount: number;
  /** Audio only: MP3 and its quality, when the sound is saved as MP3. */
  mp3?: Mp3Quality | null;
  /**
   * Audio only, from the sound ladder: the format, the rate text ("160 kbps", "Variable", "Lossless", or null when
   * unknown) and, for Original, the file's container ("WebM"). Replaces the M4A/MP3 wording above.
   */
  audio?: { format: AudioFormatPref; rate: string | null; container?: string | null };
}): string {
  const parts: string[] = [];
  if (p.mode === 'audio' && p.audio) {
    const { format, rate, container } = p.audio;
    parts.push(format === 'original' ? `Original audio${container ? ` (${container})` : ''}` : `${AUDIO_FORMAT_NAME[format]} audio`);
    if (rate) parts.push(rate);
  } else if (p.mode === 'audio' && p.mp3) {
    parts.push('MP3 audio', `${p.mp3 === 'small' ? 'Small' : 'Normal'} quality`);
  } else if (p.mode === 'audio') {
    parts.push('M4A audio');
    if (p.soundQuality) parts.push(`${p.soundQuality === 'small' ? 'Small' : 'Normal'} quality`);
  } else {
    const quality = p.picked.height ? `${p.picked.height}p${p.picked.hdr ? ' HDR' : ''}` : null;
    parts.push(quality ? (p.picked.audio ? quality : `${quality} video`) : 'Video');
    if (p.videoAudioKbps) parts.push(`AAC ${Math.round(p.videoAudioKbps)} kbps`);
    if (p.soundLanguage) parts.push(`${p.soundLanguage} sound`);
    if (p.subtitleCount > 0) parts.push(`${p.subtitleCount} ${p.subtitleCount === 1 ? 'subtitle' : 'subtitles'}`);
  }
  const est = p.picked.estBytes;
  if (p.mode === 'video' && p.picked.audio) {
    // A joined row already includes its selected audio, even after a change of bitrate.
    const total = est ? `${sizeLabel(est, p.picked.sizeExact)} total` : 'total size unknown';
    parts.splice(1, 0, total);
    return parts.join(' · ');
  }
  // M4A taken out of a video: the number is what is downloaded, the m4a that comes out is smaller.
  const converted = p.audio ? p.audio.format === 'mp3' || p.audio.format === 'opus' : !!p.mp3;
  const takenOut = p.mode === 'audio' && !converted && p.picked.extractAudio === true;
  const size = !est ? 'size unknown' : takenOut ? `downloads ${sizeLabel(est, false)}` : sizeLabel(est, p.picked.sizeExact);
  return `${parts.join(', ')} · ${size}`;
}

const AUDIO_FORMAT_NAME: Record<AudioFormatPref, string> = { best: 'Best', original: 'Original', opus: 'Opus', m4a: 'M4A', mp3: 'MP3' };

const CONTAINER_NAME: Record<string, string> = { webm: 'WebM', m4a: 'M4A', mp4: 'M4A', mp3: 'MP3', opus: 'Opus', ogg: 'Ogg', flac: 'FLAC', wav: 'WAV' };

/** The name of a file extension for the "Original audio (WebM)" line; the extension in capitals when unknown. */
export function containerName(ext: string): string {
  return CONTAINER_NAME[ext.toLowerCase()] ?? ext.toUpperCase();
}

/** The Audio card's title when the sound is saved as MP3: the MP3's estimate with "~", or "—" when the length is unknown. */
export function mp3RowLabel(estBytes: number | null): string {
  return estBytes ? `Audio only · ${sizeLabel(estBytes, false)}` : 'Audio only · —';
}

/** The Languages row's value: the picked names, or "None". */
export function subtitleSummary(picked: readonly string[]): string {
  if (picked.length === 0) return 'None';
  return picked.map((l) => languageName(l) || l).join(', ');
}

/** The site's own subtitle tracks, then the ones it made automatically. */
export function splitSubtitles(all: readonly VideoSiteSubtitle[]): { own: VideoSiteSubtitle[]; auto: VideoSiteSubtitle[] } {
  return { own: all.filter((s) => !s.auto), auto: all.filter((s) => s.auto) };
}

/** `maglev://download-options?url=&holder=&since=` as the router path. The holder is the read the Quick card handed over, `since` when it began (epoch ms). */
export const OPTIONS_COPY = {
  title: 'Download options',
  /** A video saved as audio is still a video. A post or an unknown page is "media" until it is read. */
  readingFor(url: string, again: boolean): string {
    return readingLine(url, false, again);
  },
  /** Show the host before the user chooses to read a link. */
  readPrompt(url: string, host: string) {
    const kind = linkKind(url);
    if (kind === 'post' || kind === 'page') return { label: 'Look for media', title: `Look for media on ${host}`, icon: 'link' } as const;
    const label = kind === 'song' ? 'Read this song' : 'Read this video';
    return { label, title: `${label} from ${host}`, icon: kind === 'song' ? 'file-audio' : 'file-video' } as const;
  },
  readThisBody: 'Maglev reads the page to find the sizes you can pick.',
  pickLanguage: 'Pick a subtitle language, or turn Save subtitles off.',
  updated: 'Updated. Tap Download again.',
  qualityChanged: 'The quality you picked has changed.',
  video: 'Video',
  audio: 'Audio',
  /** Under a quality row whose picture this phone has no decoder for. */
  wontPlay: "This phone's player can't play this format.",
  youllGet: "You'll get",
  saves: 'Save as',
  sound: 'Sound',
  soundLanguage: 'Sound language',
  soundQuality: 'Sound quality',
  audioChoices: (opus: boolean) => opus
    ? 'MP4 video uses AAC for playback compatibility. To save Opus, choose Audio.'
    : 'Choose Audio to save just the sound as MP3 or M4A.',
  audioFormat: 'Format',
  subtitles: 'Subtitles',
  saveSubtitles: 'Save subtitles',
  saveSubtitlesBody: 'Saved as a separate file next to the video.',
  languages: 'Languages',
  subtitleLanguages: 'Subtitle languages',
  subtitleLanguagesBody: 'Each one is saved as its own file.',
  madeAutomatically: 'Made automatically',
  madeAutomaticallyBody: 'Made by the site, may have mistakes',
  done: 'Done',
  saveTo: 'Save to',
  download: 'Download',
  tryAgain: 'Try again',
  close: 'Close',
  openElsewhere: 'Open in another app',
  noOtherApp: 'No other app on this phone can take this link.',
  openElsewhereFailed: "Couldn't open the list of apps. Try again.",
} as const;

/** The text of a length in seconds, "4:12" or "1:02:03". */
export function clockText(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** Only mount visible pictures. Once both sources fail, wait for a new URL. */
export function tilePicture(visible: boolean, thumbnail: string | null, original: string | undefined, failedOriginal: string | null): string | null {
  if (!visible) return null;
  return thumbnail ?? (original && original !== failedOriginal ? original : null);
}

/** Eligible Instagram originals, separate from the thumbnail and download selection. */
export function fullPhotoLinks(
  raw: unknown,
  photos: readonly VideoSitePhoto[],
  access: { active: boolean; privateOpen: boolean; account: boolean; proxy: boolean; vpnOnly: boolean; wifiOnly: boolean; unmetered: boolean },
): ReadonlyMap<number, string> {
  const links = new Map<number, string>();
  if (!access.active || access.privateOpen || access.account || access.proxy || access.vpnOnly || (access.wifiOnly && !access.unmetered) || !raw || typeof raw !== 'object') return links;
  const post = raw as Record<string, unknown>;
  if (post.extractor_key !== 'Instagram' || post.maglev_public_album !== true || lyricsPrivateOf(post)) return links;
  for (const photo of photos) {
    if (/^https:\/\/(?:[a-z0-9-]+\.)+(?:cdninstagram\.com|fbcdn\.net)\/[^\\\s?#]+\.(?:jpe?g|png|webp|avif)(?:\?[^\\\s#]*)?$/i.test(photo.url)) {
      links.set(photo.position, photo.url);
    }
  }
  return links;
}

/** One tile of a post's preview grid: a photo or a video, in its place, with what the tile says and shows. */
export interface PostItemTile {
  selectable: boolean;
  identity: string;
  /** The item's place in the post (1-based, counting both kinds): its key, and the place the queue saves. */
  position: number;
  kind: 'photo' | 'video';
  /** "Photo 3 of 6": its place among the post's items of that kind, and how many there are. */
  name: string;
  /** The photo's size ("1080 × 1350", "Full size"), or the video's length ("Video · 4:12"). */
  detail: string;
  /** The picture the tile shows: a photo's preview or a video's thumbnail. Null when the read gave none. */
  preview: string | null;
  /** Ticked to save, or not. */
  checked: boolean;
  /** What a screen reader says: "Photo 3 of 6, ticked". */
  label: string;
}

/**
 * The grid follows post order. All includes videos alongside the photos.
 * Each tile is named by its place among its kind, says its size or length, and carries its tick state in its
 * screen-reader label. [off] holds the places the person unticked.
 */
export function postItemTiles(
  photos: readonly VideoSitePhoto[],
  videos: readonly VideoSitePostVideo[] = [],
  off: readonly number[] = [],
): PostItemTile[] {
  const count = { photo: photos.length, video: videos.length };
  const seen = { photo: 0, video: 0 };
  return [
    ...photos.map((p) => ({ position: p.position, kind: 'photo' as const, identity: photoIdentity(p), preview: p.preview?.split('#')[0] === p.url.split('#')[0] ? null : p.preview, detail: photoCopy.size(p.width, p.height) })),
    ...videos.map((v) => ({ position: v.position, kind: 'video' as const, identity: v.mediaId?.trim() ? sha256Hex(v.mediaId.trim()) : '', preview: v.thumbnail, detail: v.durationSec ? `${OPTIONS_COPY.video} · ${clockText(v.durationSec)}` : OPTIONS_COPY.video })),
  ]
    .sort((a, b) => a.position - b.position)
    .map((it) => {
      const place = ++seen[it.kind];
      const name = photoCopy.tileName(it.kind, place, count[it.kind]);
      const selectable = it.kind === 'photo' || !!it.identity;
      const checked = selectable && !off.includes(it.position);
      const detail = selectable ? it.detail : photoCopy.unknownVideo;
      const state = checked ? photoCopy.ticked : photoCopy.notTicked;
      return { ...it, name, detail, selectable, checked, label: `${name}, ${selectable ? state : detail}` };
    });
}

/** Carry only unambiguous picks across a fresh read, including items in hidden modes. */
export function reconcilePostOff(before: readonly PostItemTile[], after: readonly PostItemTile[], off: readonly number[]): number[] {
  const key = (t: PostItemTile) => t.kind + ':' + t.identity;
  function uniquePositions(tiles: readonly PostItemTile[]) {
    const positions = new Map<string, number | null>();
    for (const t of tiles) {
      const id = key(t);
      positions.set(id, !t.identity || positions.has(id) ? null : t.position);
    }
    return positions;
  }
  const old = uniquePositions(before);
  const current = uniquePositions(after);
  const excluded = new Set(off);
  return after.filter(t => {
    const position = old.get(key(t));
    return position == null || excluded.has(position) || current.get(key(t)) == null;
  }).map(t => t.position);
}

/** Bulk changes apply to the visible mode only. */
export function bulkOff(off: readonly number[], tiles: readonly PostItemTile[], clear: boolean): number[] {
  const visible = new Set(tiles.filter(t => t.selectable).map(t => t.position));
  const hidden = off.filter((p) => !visible.has(p));
  return clear ? [...hidden, ...visible] : hidden;
}

/** Keep original positions even when only one picture of a carousel was picked. */
export function postEntries(tiles: readonly PostItemTile[], url: string, base: string, all: boolean) {
  return tiles.filter((t) => t.selectable && t.checked).map((it) => ({
    id: postId(it),
    title: `${base} ${it.position}`,
    url: photoPage(url, it.position, tiles.length),
    ...(all ? { kind: it.kind } : {}),
  }));
}

/** Shared format for queue entry ids and direct photo origins. */
export function postId(t: PostItemTile): string {
  return t.kind + '-' + t.position + '@' + t.identity;
}

/**
 * The mark for a mixed post's video saved on its own, so a later save of the whole post finds it. The read's formats belong
 * to one item: mark it only when its id and any place in the link point at that item. As `PostMediaAdmission.fromVideoRead` in Kotlin.
 */
export function postVideoOrigin(info: Pick<VideoSiteInfo, 'id' | 'photos' | 'videoItems'>, url: string): string | undefined {
  const id = info.id.trim();
  const own = info.videoItems.filter((v) => !!id && v.mediaId === id);
  if (info.photos.length === 0 || own.length !== 1) return undefined;
  const place = photoPosition(url);
  if (place !== null && place !== own[0].position) return undefined;
  return postId(postItemTiles([], own)[0]);
}

/** A tap confirms the whole post, including the originals the person declined. */
export function postPickKey(mode: DownloadMode, tiles: readonly PostItemTile[]): string {
  if (mode !== 'photo' && mode !== 'all') return '';
  return [mode, ...tiles.map(t => (t.checked ? '+' : '-') + postId(t))].join(',');
}

/** Whether a fresh read shows another post than the one on screen. A video that was already unavailable is no change. */
export function postChangedSince(before: readonly PostItemTile[], after: readonly PostItemTile[]): boolean {
  return postPickKey('all', before) !== postPickKey('all', after);
}
