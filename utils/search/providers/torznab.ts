import { validateTrackerUrl } from '../../../modules/maglev-engine/src/trackerUrl.ts';
import type { Category, ParseContext, SearchProvider, SearchResult } from '../types.ts';
import { httpText, onUserHost, ProviderError } from '../http.ts';
import { isOwnNetworkLink } from '../../guardedFetch.ts';
import { bareMagnet, buildMagnet, normalizeInfoHash } from '../magnet.ts';
import { extractBlocks, tagFields, tagText, toInt, toMs, torznabAttrs, xmlForTags } from '../text.ts';

export interface TorznabConfig {
  id: string;
  name: string;
  url: string;
  categories: Category[];
}

// Maglev category -> Torznab category code. 'all' sends no filter.
const TORZNAB_CODES: Partial<Record<Category, number>> = {
  movies: 2000,
  tv: 5000,
  music: 3000,
  apps: 4000,
  games: 4050,
  books: 7000,
  anime: 5070,
  other: 8000,
  adult: 6000,
};

function categoryFromCode(code: number | undefined): Category | undefined {
  if (code == null) return undefined;
  if (code === 5070) return 'anime';
  if (code === 4050) return 'games';
  switch (Math.floor(code / 1000)) {
    case 1:
      return 'games';
    case 2:
      return 'movies';
    case 3:
      return 'music';
    case 4:
      return 'apps';
    case 5:
      return 'tv';
    case 6:
      return 'adult';
    case 7:
      return 'books';
    default:
      return 'other';
  }
}

/** Match librqbit's decoded query keys before checking for conflicting hashes.
 * Emit literal xt and tr for numbered keys and preserve encoded tracker values. */
function readMagnet(value: string) {
  let hash: string | null = null;
  let tracked = false;
  const pairs = value.slice('magnet:?'.length).split('#', 1)[0].replace(/[\t\r\n]/g, '').split('&');
  for (const [index, pair] of pairs.entries()) {
    const equals = pair.indexOf('=');
    const rawKey = equals < 0 ? pair : pair.slice(0, equals);
    let key: string;
    try {
      key = decodeURIComponent(rawKey).toLowerCase();
    } catch {
      // A malformed escape may still follow a literal dotted prefix in source.rs.
      key = rawKey.toLowerCase();
    }
    const field = /^(xt|tr)(?:\.[0-9]+)?$/.exec(key)?.[1];
    if (!field) {
      // source.rs also reads arbitrary dotted suffixes. Keep those out of both native parsers.
      if (key.startsWith('xt.') || key.startsWith('tr.')) pairs[index] = '';
      continue;
    }
    const topic = field === 'xt';
    // Native readers also accept numbered keys. Restore a tracker only after validation.
    if (!topic) pairs[index] = '';
    if (equals < 0) {
      if (topic) return null;
      continue;
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(pair.slice(equals + 1).replace(/\+/g, ' '));
    } catch {
      if (topic) return null;
      continue;
    }
    if (!topic) {
      if (decoded === decoded.trim() && validateTrackerUrl(decoded).ok) {
        tracked = true;
        pairs[index] = 'tr' + pair.slice(equals);
      }
    } else if (/^urn:btih:/i.test(decoded)) {
      const raw = decoded.slice('urn:btih:'.length);
      const next = normalizeInfoHash(raw);
      if (!next || raw !== raw.trim() || (hash && hash !== next)) return null;
      hash = next;
      pairs[index] = `xt=urn:btih:${raw.length === 32 ? raw.toUpperCase() : raw}`;
    } else {
      // librqbit-core's Magnet::parse accepts only BTIH and BTMH 1220. Id32 takes
      // 64 hex digits or padded base32 (one data bit in the last symbol).
      const v2 = /^urn:btmh:1220([a-f0-9]{64}|[a-z2-7]{51}[aq]====)$/i.exec(decoded);
      if (!v2) return null;
      const digest = v2[1].endsWith('=') ? v2[1].toUpperCase() : v2[1];
      pairs[index] = `xt=urn:btmh:1220${digest}`;
    }
  }
  return hash ? { hash, tracked, source: value, magnet: 'magnet:?' + pairs.filter(Boolean).join('&') } : null;
}

/** All magnet enclosures have already been checked against the item's hash.
 * Prefer the selected URL, then another spelling of its magnet, then a typed torrent. */
function enclosureSize(rows: Record<string, string>[], source?: string): number | undefined {
  const sized = rows.filter(row => row.url && /^\d+$/.test(row.length?.trim()));
  const exact = sized.filter(row => row.url === source);
  const magnets = sized.filter(row => /^magnet:\?/i.test(row.url));
  const torrents = sized.filter(row => /^application\/x-bittorrent(?:\s*;|$)/i.test(row.type?.trim()));
  for (const matches of [exact, magnets, torrents]) {
    if (matches.length) return matches.length === 1 ? toInt(matches[0].length) : undefined;
  }
  // Some feeds omit the MIME type on their only download link.
  if (rows.length !== 1 || !sized.length) return undefined;
  const type = sized[0].type?.split(';')[0].trim().toLowerCase();
  return !type || type === 'application/octet-stream' ? toInt(sized[0].length) : undefined;
}

/** The item's .torrent file: a typed enclosure, a lone untyped one, or a link that ends in .torrent. */
function torrentLink(rows: Record<string, string>[], link: string | undefined): string | undefined {
  const type = (row: Record<string, string>) => row.type?.split(';')[0].trim().toLowerCase();
  const typed = rows.filter(row => type(row) === 'application/x-bittorrent').map(row => row.url);
  const only = rows.length === 1 && [undefined, '', 'application/octet-stream'].includes(type(rows[0])) ? rows[0].url : undefined;
  return [...typed, only, link && /^[^?#]+\.torrent(?:[?#]|$)/i.test(link) ? link : undefined]
    .find(url => !!url && /^https?:\/\/[^\s/?#]\S*$/i.test(url));
}

/** A feed names this link and Maglev opens it. It may lead to the home network only where the user's own indexer is. */
function mayOpen(url: string, baseUrl: string | undefined): boolean {
  if (onUserHost(url, baseUrl)) return true;
  try {
    return /^https:/i.test(url) && !isOwnNetworkLink(url);
  } catch {
    return false; // the host can be read two ways
  }
}

/** Jackett sends item/type, Prowlarr sends prowlarrindexer/@type.
 * Only consistent, explicit public metadata permits adding trackers. */
function indexerPrivacy(item: string, flags: string[]) {
  const types: string[] = [];
  // Only direct children describe the indexer. Quoted attributes may contain '>'.
  let depth = 0;
  for (const tag of item.matchAll(/<(\/?)([\w:.-]+)(?:[^"'>]|"[^"]*"|'[^']*')*>/g)) {
    if (tag[1]) {
      depth--;
      continue;
    }
    const empty = tag[0].endsWith('/>');
    if (depth === 0) {
      const name = tag[2].toLowerCase();
      if (name === 'type') {
        const text = item.slice(tag.index + tag[0].length);
        types.push(empty ? '' : /^([^<]*)<\/type\s*>/i.exec(text)?.[1].trim().toLowerCase() ?? '');
      } else if (name === 'prowlarrindexer') {
        types.push(tagFields(tag[0], name)[0]?.type?.trim().toLowerCase() ?? '');
      }
    }
    if (!empty) depth++;
  }
  if (types.some(type => type === 'private' || type === 'semi-private')) return 'private';
  if (depth === 0 && types.length && types.every(type => type === 'public') &&
      flags.every(value => /^(0|false|no)$/i.test(value.trim()))) return 'public';
  return 'unknown';
}

export function parse(body: string, ctx: ParseContext, providerId = 'torznab'): SearchResult[] {
  body = xmlForTags(body);
  const err = /<error\s[^>]*description="([^"]*)"/i.exec(body);
  if (err) throw new ProviderError('http', err[1] || 'Indexer error');
  if (!/<rss[\s>]/i.test(body) && !/<channel[\s>]/i.test(body)) throw new ProviderError('parse', 'Unexpected response');
  const out: SearchResult[] = [];
  for (const item of extractBlocks(body, 'item')) {
    const name = tagText(item, 'title');
    if (!name) continue;
    const attrs = torznabAttrs(item);
    const enclosures = tagFields(item, 'enclosure').filter(row => !/^image\//i.test(row.type?.trim()));
    const candidates = [...(attrs.magneturl ?? []), tagText(item, 'link'), ...enclosures.map(row => row.url)];
    const magnets = candidates.filter((value): value is string => !!value && /^magnet:\?/i.test(value))
      .map(readMagnet);
    const declaredHash = normalizeInfoHash(attrs.infohash?.[0]);
    const hash = declaredHash ?? magnets[0]?.hash;
    if (!hash) continue;
    const flagged = attrs.private?.some(value => /^(1|true|yes)$/i.test(value.trim()));
    const privacy = flagged ? 'private' : indexerPrivacy(item, attrs.private ?? []);
    const conflicts = magnets.some(value => value?.hash !== hash);
    if (conflicts && (privacy !== 'private' || !declaredHash)) continue;
    const tracked = conflicts ? undefined : magnets.find(value => value?.tracked);
    // Keep private provenance for duplicate selection even when there is no usable source.
    const selected = tracked ?? (privacy === 'private' ? undefined : magnets[0]);
    const file = torrentLink(enclosures, tagText(item, 'link'));
    // A private magnet with a tracker opens as it is. An unclassified one reads an https file first when there is one.
    const torrentUrl = file && (privacy === 'private' ? !tracked && mayOpen(file, ctx.baseUrl)
      : privacy === 'unknown' && /^https:/i.test(file)) ? file : undefined;
    const seeders = toInt(attrs.seeders?.[0]);
    const peers = toInt(attrs.peers?.[0]);
    const leechers = toInt(attrs.leechers?.[0]) ?? (peers != null && seeders != null ? Math.max(peers - seeders, 0) : peers);
    const codes = (attrs.category ?? []).map((c) => toInt(c)).filter((c): c is number => c != null);
    const specific = codes.find((c) => c % 1000 !== 0) ?? codes[0];
    const category = categoryFromCode(specific);
    if (ctx.hideAdult && category === 'adult') continue;
    out.push({
      providerId,
      name,
      infoHash: hash,
      magnet: selected?.magnet ?? (privacy === 'private' ? '' :
        privacy === 'public' ? buildMagnet(hash, name) : bareMagnet(hash, name)),
      trackerPolicy: privacy === 'public' ? (tracked ? 'supplied' : undefined) : privacy,
      torrentUrl,
      sizeBytes: toInt(attrs.size?.[0]) ?? toInt(tagText(item, 'size')) ?? enclosureSize(enclosures, selected?.source),
      seeders,
      leechers,
      publishedAt: toMs(tagText(item, 'pubDate')),
      category,
      detailUrl: tagText(item, 'comments') ?? (/^https?:/.test(tagText(item, 'guid') ?? '') ? tagText(item, 'guid') : undefined),
    });
    if (out.length >= ctx.limit) break;
  }
  return out;
}

// Strip copied search fields before storage and when reading older endpoints.
function endpointParts(base: string) {
  const withoutFragment = base.trim().split('#', 1)[0];
  const question = withoutFragment.indexOf('?');
  const path = (question < 0 ? withoutFragment : withoutFragment.slice(0, question)).replace(/\/+$/, '');
  const query = question < 0 ? '' : withoutFragment.slice(question + 1);
  const reserved = new Set(['t', 'q', 'apikey', 'cat', 'limit', 'offset']);
  const kept = query.split('&').filter(pair => {
    if (!pair) return false;
    const raw = pair.split('=', 1)[0];
    try {
      return !reserved.has(decodeURIComponent(raw.replace(/\+/g, ' ')).toLowerCase());
    } catch {
      // An unreadable key could conceal a search field; do not send it.
      return false;
    }
  });
  return { path, kept };
}

export function torznabAddress(base: string): string {
  const { path, kept } = endpointParts(base);
  return kept.length ? path + '?' + kept.join('&') : path;
}

function searchUrl(base: string, key: string, q: string, category: Category, page: number, limit: number): string {
  const { path, kept } = endpointParts(base);
  kept.push(`t=search`, `q=${encodeURIComponent(q)}`, `apikey=${encodeURIComponent(key)}`);
  const code = TORZNAB_CODES[category];
  if (code) kept.push(`cat=${code}`);
  kept.push(`limit=${limit}`, `offset=${(page - 1) * limit}`);
  return `${/\/api$/i.test(path) ? path : `${path}/api`}?${kept.join('&')}`;
}

export function createTorznabProvider(cfg: TorznabConfig, apiKey: string): SearchProvider {
  const id = cfg.id.startsWith('torznab:') ? cfg.id : `torznab:${cfg.id}`;
  const address = torznabAddress(cfg.url);
  const letters = cfg.name.replace(/[^A-Za-z0-9]/g, '');
  return {
    id,
    name: cfg.name,
    abbr: (letters.slice(0, 2) || 'TZ').toUpperCase(),
    homepage: address,
    mirrors: [address],
    categories: cfg.categories.length ? cfg.categories : ['movies', 'tv', 'anime', 'music', 'apps', 'games', 'books', 'other'],
    nsfw: cfg.categories.includes('adult'),
    enabledByDefault: false,
    method: 'torznab',
    canPage: true,
    async search(q, category, page, ctx) {
      const url = searchUrl(ctx.baseUrl, apiKey, q, category, page, ctx.limit);
      const text = await httpText(url, { signal: ctx.signal, allowOwnStart: ctx.userBase, accept: 'application/rss+xml, application/xml, text/xml', hasApiKey: apiKey.length > 0 });
      return parse(text, { baseUrl: ctx.baseUrl, category, hideAdult: ctx.hideAdult, limit: ctx.limit }, id);
    },
  };
}
