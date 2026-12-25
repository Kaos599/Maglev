/**
 * Matches found files against Transfers.
 * Pure: no React, no native modules.
 *
 * The downloads snapshot carries `urlDisplay` only: scheme, host and path, never the query.
 * So a link is compared on those three parts, with the lower-casing and fragment rules of the native
 * `FoundClassifier.normalize`. A row whose link has a query (other than `range` or `bytes`, which the
 * native dedupe drops) is never matched: two files can differ only by `?id=`, and a wrong "In Transfers" is worse
 * than none.
 */
import type { DownloadSnapshot } from '../../modules/maglev-engine/src/MaglevEngine.types';
import type { FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';

const URL_RE = /^(https?):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i;
const DROPPED = new Set(['range', 'bytes']);

function parts(url: string | null | undefined): { key: string; hasQuery: boolean } | null {
  const m = URL_RE.exec((url ?? '').trim());
  if (!m) return null;
  const authority = m[2];
  const hostPort = authority.slice(authority.lastIndexOf('@') + 1).toLowerCase();
  if (!hostPort) return null;
  const query = (m[4] ?? '').replace(/^\?/, '');
  const kept = query.split('&').filter((p) => p && !DROPPED.has(p.split('=')[0].toLowerCase()));
  return { key: `${m[1].toLowerCase()}://${hostPort}${m[3] || '/'}`, hasQuery: kept.length > 0 };
}

/** scheme://host/path in lower case, no credentials, query or fragment. Null for anything but http and https. */
export function transferKey(url: string): string | null {
  return parts(url)?.key ?? null;
}

/** found item id to the id of the download that already has its link. Newest download wins. */
export function matchTransfers(
  items: readonly Pick<FoundItem, 'id' | 'url'>[],
  downloads: readonly Pick<DownloadSnapshot, 'id' | 'urlDisplay' | 'addedAt'>[],
): Map<string, string> {
  const out = new Map<string, string>();
  if (downloads.length === 0) return out;
  const byKey = new Map<string, { id: string; addedAt: number }>();
  for (const d of downloads) {
    const key = transferKey(d.urlDisplay);
    if (!key) continue;
    const have = byKey.get(key);
    if (!have || d.addedAt >= have.addedAt) byKey.set(key, { id: d.id, addedAt: d.addedAt });
  }
  for (const item of items) {
    const p = parts(item.url);
    if (!p || p.hasQuery) continue;
    const hit = byKey.get(p.key);
    if (hit) out.set(item.id, hit.id);
  }
  return out;
}
