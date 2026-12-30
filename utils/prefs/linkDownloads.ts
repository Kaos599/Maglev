/**
 * Link download prefs: how many byte ranges a plain-file link download uses, and how many chunks of a
 * video stream are fetched at once.
 * New downloads accept Auto or 1 to 32 parts. Servers without range support use one part.
 * Persisted in the kv store and read through a hook, like utils/prefs/lists.ts.
 */
import { useSyncExternalStore } from 'react';
import { kvGet, kvSet } from './kv.ts';
import { existingPartsInstall, markAutoPartsChosen } from './autoPartsUpgrade.ts';

export const PART_CHOICES = [1, 2, 4, 8, 16, 32] as const;
export const DOWNLOAD_PART_CHOICES = ['auto', ...PART_CHOICES] as const;
export type DownloadParts = (typeof DOWNLOAD_PART_CHOICES)[number];

export const DEFAULT_DOWNLOAD_PARTS: DownloadParts = 'auto';
const LEGACY_DEFAULT: DownloadParts = 8;

/** Only counts that appeared in previous pickers may be migrated from a backup. */
export function legacyPartsChoice(raw: unknown): boolean {
  return raw === 64 || raw === 128 || raw === 256;
}

/**
 * Why a file gets one connection whatever the Parts value is, or null when the person's choice still counts.
 * Mirrors split_count in native/maglev-core/src/http_dl/driver/segments.rs: no known size, a server that can't resume,
 * a size under MIN_SPLIT_BYTES (8 MiB), and a server whose probe allows no split (`splittable: false`: no 206 range
 * answer, or no strong ETag for If-Range, so it resumes on one part only) are never split.
 */
export const MIN_SPLIT_BYTES = 8 * 1024 * 1024;
export type PartsDecided = 'sizeUnknown' | 'oneServer' | 'small';
export function partsDecidedByFile(probe: { size: number | null; resumable: boolean; splittable?: boolean }): PartsDecided | null {
  if (probe.size == null) return 'sizeUnknown';
  if (!probe.resumable) return 'oneServer';
  if (probe.size < MIN_SPLIT_BYTES) return 'small';
  if (probe.splittable === false) return 'oneServer';
  return null;
}

/** More chunks at once can be faster on a fast connection; each one is held in memory until it is written. */
export const STREAM_CHUNK_CHOICES = [3, 6, 9, 12] as const;
export type StreamChunks = (typeof STREAM_CHUNK_CHOICES)[number];

/** Six is what streams always used, so anyone who never picked keeps today's behaviour. */
export const DEFAULT_STREAM_CHUNKS: StreamChunks = 6;

export interface LinkDownloadPrefs {
  /** Parts per download (links, video sites, the browser, playlists): Auto or powers of two from 1 to 32. */
  downloadParts: DownloadParts;
  /** Chunks of a video stream (HLS, DASH, or a joined video and sound pair) fetched at once: 3, 6, 9 or 12. */
  streamChunks: StreamChunks;
}

const KEY = 'maglev.linkDownloads.prefs.v1';

/** An absent choice follows the install. Malformed data, including wire zero, retains the legacy fallback. */
export function normalizeDownloadParts(raw: unknown): DownloadParts {
  if (raw === undefined) return existingPartsInstall() ? LEGACY_DEFAULT : DEFAULT_DOWNLOAD_PARTS;
  if (legacyPartsChoice(raw)) return 32;
  return (DOWNLOAD_PART_CHOICES as readonly unknown[]).includes(raw) ? (raw as DownloadParts) : LEGACY_DEFAULT;
}

/** Anything that is not one of the allowed chunk counts becomes the default. */
export function normalizeStreamChunks(raw: unknown): StreamChunks {
  return (STREAM_CHUNK_CHOICES as readonly unknown[]).includes(raw) ? (raw as StreamChunks) : DEFAULT_STREAM_CHUNKS;
}

/** Tolerant parse: unknown or missing fields fall back to defaults. */
function normalizeLinkDownloadPrefs(raw: unknown): LinkDownloadPrefs {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { downloadParts: normalizeDownloadParts(o.downloadParts), streamChunks: normalizeStreamChunks(o.streamChunks) };
}

let cache: LinkDownloadPrefs | null = null;

/** Convert the choice to the numeric engine value. Never persist zero in settings or backups. */
export function segmentCount(choice: DownloadParts): number {
  const value = normalizeDownloadParts(choice);
  return value === 'auto' ? 0 : value;
}

/** The `segments` option every plain-file add carries, read at the moment of the add. */
export function partsSegments(): { segments: number } {
  return { segments: segmentCount(getLinkDownloadPrefs().downloadParts) };
}
const listeners = new Set<() => void>();

export function getLinkDownloadPrefs(): LinkDownloadPrefs {
  if (cache) return cache;
  let parsed: unknown = null;
  try {
    const raw = kvGet(KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch {
    parsed = { downloadParts: LEGACY_DEFAULT };
  }
  cache = normalizeLinkDownloadPrefs(parsed);
  return cache;
}

export function updateLinkDownloadPrefs(
  change: Partial<LinkDownloadPrefs> | ((p: LinkDownloadPrefs) => Partial<LinkDownloadPrefs>),
): LinkDownloadPrefs {
  const prev = getLinkDownloadPrefs();
  const patch = typeof change === 'function' ? change(prev) : change;
  cache = normalizeLinkDownloadPrefs({ ...prev, ...patch });
  try {
    kvSet(KEY, JSON.stringify(cache));
    if (patch.downloadParts === 'auto' || (prev.downloadParts === 'auto' && patch.downloadParts !== undefined)) markAutoPartsChosen();
  } catch {
    // Kept in memory only.
  }
  listeners.forEach((l) => l());
  return cache;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Calls `l` after every change to the prefs. Returns the unsubscribe. */
export const subscribeLinkDownloadPrefs = subscribe;

/** Reactive prefs plus the updater. */
export function useLinkDownloadPrefs(): [LinkDownloadPrefs, typeof updateLinkDownloadPrefs] {
  const prefs = useSyncExternalStore(subscribe, getLinkDownloadPrefs, getLinkDownloadPrefs);
  return [prefs, updateLinkDownloadPrefs];
}
