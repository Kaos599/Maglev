// Pure helpers for YouTube playlist intake, selection, and per-video quality matching.
// Plain Node can import this file directly (relative `.ts` imports only).
import { cleanTitle, type VideoSiteInfo, type VideoSiteOption } from './videoSites.ts';

export type PlaylistQuality = '1080p' | '720p' | '480p' | '360p' | 'audio';

export const PLAYLIST_QUALITIES: readonly { value: PlaylistQuality; label: string }[] = [
  { value: '1080p', label: '1080p' },
  { value: '720p', label: '720p' },
  { value: '480p', label: '480p' },
  { value: '360p', label: '360p' },
  { value: 'audio', label: 'Audio only' },
];

export interface VideoPlaylistEntry {
  id: string;
  title: string;
  url: string;
  durationSec: number | null;
}

export interface VideoPlaylistInfo {
  id: string;
  title: string;
  url: string;
  truncated: boolean;
  entries: VideoPlaylistEntry[];
}

function parseYouTubeUrl(rawUrl: string): { host: string; path: string; params: URLSearchParams } | null {
  const m = /^https?:\/\/(?:[^/?#@]*@)?([^/?#:]+)(?::\d+)?(\/[^?#]*)?(?:\?([^#]*))?/i.exec((rawUrl ?? '').trim());
  if (!m) return null;
  const host = m[1].toLowerCase();
  if (host !== 'youtube.com' && !host.endsWith('.youtube.com') && host !== 'youtu.be') return null;
  return { host, path: m[2] || '/', params: new URLSearchParams(m[3] || '') };
}

function usableListId(list: string | null): string | null {
  const clean = (list ?? '').trim();
  if (!clean) return null;
  // Auto-generated mixes/radios (`RD...`) are endless personalized streams, not user playlists.
  if (/^RD/i.test(clean)) return null;
  return clean;
}

/** True for dedicated YouTube playlist URLs (`youtube.com/playlist?list=...`). */
export function isYouTubePlaylistUrl(url: string): boolean {
  const parsed = parseYouTubeUrl(url);
  if (!parsed) return false;
  if (!/^\/playlist\/?$/i.test(parsed.path)) return false;
  return usableListId(parsed.params.get('list')) !== null;
}

/** Canonical playlist URL for either `/playlist?list=...` or `/watch?v=...&list=...` (skipping auto-mix `RD*`), else null. */
export function extractYouTubePlaylistUrl(url: string): string | null {
  const parsed = parseYouTubeUrl(url);
  if (!parsed) return null;
  const listId = usableListId(parsed.params.get('list'));
  if (!listId) return null;
  return `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`;
}

/** Builds a clean playlist summary and selectable entry list from `videoSitesResolvePlaylist` JSON. */
export function buildVideoPlaylistInfo(raw: unknown): VideoPlaylistInfo {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = typeof r.id === 'string' || typeof r.id === 'number' ? String(r.id).trim() : '';
  const title = cleanTitle(typeof r.title === 'string' ? r.title.trim() : '') || (id ? `Playlist ${id}` : 'Playlist');
  const url = typeof r.webpage_url === 'string' ? r.webpage_url.trim() : '';
  const truncated = r.truncated === true;
  const rawEntries = Array.isArray(r.entries) ? r.entries : [];
  const seenUrls = new Set<string>();
  const entries: VideoPlaylistEntry[] = [];
  for (let i = 0; i < rawEntries.length; i++) {
    const e = rawEntries[i] as Record<string, unknown> | null;
    if (!e || typeof e !== 'object') continue;
    const eid = typeof e.id === 'string' || typeof e.id === 'number' ? String(e.id).trim() : '';
    const entryUrl = typeof e.url === 'string' ? e.url.trim() : '';
    if (!/^https?:\/\//i.test(entryUrl) || seenUrls.has(entryUrl)) continue;
    seenUrls.add(entryUrl);
    const rawTitle = typeof e.title === 'string' ? e.title.trim() : '';
    const dur = typeof e.duration === 'number' && Number.isFinite(e.duration) && e.duration > 0 ? Math.round(e.duration) : null;
    entries.push({
      id: eid || `entry-${i}`,
      title: rawTitle || eid || `Video ${entries.length + 1}`,
      url: entryUrl,
      durationSec: dur,
    });
  }
  return { id, title, url, truncated, entries };
}

/** Picks the closest matching option on an entry (`<=` target height, else smallest video; or Audio only). */
export function pickPlaylistOption(info: VideoSiteInfo, target: PlaylistQuality): VideoSiteOption | null {
  if (!info.options.length) return null;
  if (target === 'audio') {
    return info.options.find((o) => o.audioOnly) ?? null;
  }
  const want = Number(target.replace('p', ''));
  const videos = info.options.filter((o) => !o.audioOnly);
  if (!videos.length) return info.options[0] ?? null;
  const withHeight = videos.filter((o): o is VideoSiteOption & { height: number } => o.height !== null);
  const underCap = withHeight.filter((o) => o.height <= want).sort((a, b) => b.height - a.height);
  if (underCap.length > 0) return underCap[0];
  if (withHeight.length > 0) return [...withHeight].sort((a, b) => a.height - b.height)[0];
  return videos[0];
}

/** Plain-English duration string (`3:45` or `1:02:03`), or empty string when unknown. */
export function formatPlaylistDuration(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
