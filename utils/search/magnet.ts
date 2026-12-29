// Magnet and info-hash helpers.
import { trackerKey } from '../../modules/maglev-engine/src/trackerUrl.ts';
import { listTrackers } from '../lists/store.ts';

const PRIVATE_FILE = /^https?:\/\/[^\s#]+#x\.maglev\.private=1&xt=urn:btih:([0-9a-f]{40})$/i;

/**
 * A private result with no tracker opens with its .torrent link. The restriction and the expected hash go after the "#",
 * which never reaches the server.
 */
export function privateFileSource(url: string, infoHash: string): string {
  return `${url.split('#', 1)[0]}#x.maglev.private=1&xt=urn:btih:${infoHash.toLowerCase()}`;
}

/** The hash the file behind a marked .torrent link must have, or null for any other source. */
export function privateFileHash(source: string | undefined): string | null {
  return PRIVATE_FILE.exec((source ?? '').trim())?.[1].toLowerCase() ?? null;
}

/** Recognize the restriction put on a private or unclassified source before it leaves Search. */
export function privateMagnet(source: string | undefined): boolean {
  const input = (source ?? '').trim();
  if (privateFileHash(input)) return true;
  if (!/^magnet:\?/i.test(input)) return false;
  return input.slice(input.indexOf('?') + 1).split('&').some(
    (pair) => pair === 'x.maglev.private=1' || pair === 'x.maglev.private=unknown',
  );
}

/** The built-in trackers. A signed source list can replace them: see defaultTrackers(). */
export const DEFAULT_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://open.stealth.si:80/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://tracker.tiny-vps.com:6969/announce',
];

let useBuiltIns = true;
export function setBuiltInTrackers(enabled: boolean) {
  useBuiltIns = enabled;
}

/** The default trackers in force now: the applied source list's, else the built-in ones. */
export function defaultTrackers(): string[] {
  return useBuiltIns ? listTrackers() ?? DEFAULT_TRACKERS : [];
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32ToHex(s: string): string | null {
  let bits = '';
  for (const ch of s.toUpperCase()) {
    const i = B32.indexOf(ch);
    if (i < 0) return null;
    bits += i.toString(2).padStart(5, '0');
  }
  let hex = '';
  for (let i = 0; i + 4 <= bits.length && hex.length < 40; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex.length === 40 ? hex : null;
}

/** Returns a lowercase 40-hex info hash, or null if the input is not a valid hex or base32 hash. */
export function normalizeInfoHash(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (/^[0-9a-fA-F]{40}$/.test(s)) {
    const h = s.toLowerCase();
    return h === '0'.repeat(40) ? null : h;
  }
  if (/^[A-Za-z2-7]{32}$/.test(s)) return base32ToHex(s);
  return null;
}

/** Extracts the info hash from a magnet URI (hex or base32 btih). */
export function infoHashFromMagnet(magnet: string | undefined | null): string | null {
  if (!magnet) return null;
  const m = /[?&]xt=urn:btih:([0-9A-Za-z]+)/i.exec(magnet);
  return m ? normalizeInfoHash(m[1]) : null;
}

/**
 * Adds the `.torrent` link to a magnet as `xs` (BEP 9). The engine then reads that file first and checks its info hash
 * against the magnet's; if the link fails or the hash differs it looks for peers as it always did. Only an https link is
 * added, and a magnet that already has an `xs` is left alone.
 */
export function withTorrentSource(magnet: string, torrentUrl: string | undefined | null): string {
  if (!torrentUrl || !/^https:\/\/[^\s/]/i.test(torrentUrl)) return magnet;
  if (!/^magnet:\?/i.test(magnet) || /[?&]xs=/i.test(magnet)) return magnet;
  return `${magnet}&xs=${encodeURIComponent(torrentUrl)}`;
}

/** A custom indexer may omit privacy metadata. Do not add public trackers on its behalf. */
export function bareMagnet(infoHash: string, name: string): string {
  return `magnet:?xt=urn:btih:${infoHash.toLowerCase()}&dn=${encodeURIComponent(name)}`;
}

/** Keep the first spelling of each tracker, with provider addresses ahead of defaults. */
export function buildMagnet(infoHash: string, name: string, extraTrackers: string[] = []): string {
  const seen = new Set<string>();
  let out = bareMagnet(infoHash, name);
  for (const tracker of [...extraTrackers, ...defaultTrackers()]) {
    const key = trackerKey(tracker);
    if (seen.has(key)) continue;
    seen.add(key);
    out += `&tr=${encodeURIComponent(tracker)}`;
  }
  return out;
}
