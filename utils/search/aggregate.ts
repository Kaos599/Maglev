// Fan-out search across providers with per-provider timeout, mirrors, health, merge and sort.
// Each source answers on its own: one slow or broken source never holds up the rest, and the same result from
// several sources merges into one row keyed by info hash.

import { PROVIDERS } from './providers/index.ts';
import { createTorznabProvider } from './providers/torznab.ts';
import { ProviderError } from './http.ts';
import { dropClearance } from './clearance.ts';
import { newPass, noteCheckPage, refusesAfterCheck, searchAddress, settleCheck } from './siteCheck.ts';
import { normalizeInfoHash, privateFileSource, withTorrentSource } from './magnet.ts';
import { pausedFor, recordFailure, recordSuccess } from './health.ts';
import { CATEGORY_ORDER } from './types.ts';
import { decodeEntities } from './text.ts';
import { looksAdult } from './adultName.ts';
import { missingTokens, titleTokens } from './match.ts';
import { applyListOverrides, listDisabled } from '../lists/store.ts';
import { validateTrackerUrl } from '../../modules/maglev-engine/src/trackerUrl.ts';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';
import { resultsCopy } from '../../constants/resultsCopy.ts';
import type { Category, MergedResult, SearchProvider, SearchResult, SearchUpdate, SortKey, SourceStatus } from './types.ts';

export { PROVIDERS, createTorznabProvider };
export type { TorznabConfig } from './providers/torznab.ts';
export * from './types.ts';

export interface ProviderPrefs {
  /** Provider ids in priority order (the On list). */
  enabled: string[];
  /** Per-provider category restriction; missing = all of the provider's categories. */
  useFor?: Record<string, Category[]>;
  adult?: boolean;
  /** With adult on, also search adult sources and keep adult rows in an All search. Off: they show only under the Adult chip. */
  adultInAll?: boolean;
  /** Drop results from untrusted uploaders on sources that report an uploader status (TPB). */
  trustedUploadersOnly?: boolean;
  /** User-added providers (for example from createTorznabProvider). */
  extraProviders?: SearchProvider[];
}

export interface SearchOptions extends ProviderPrefs {
  mirrorOverride?: Record<string, string>;
  /** Seconds to wait per provider: 5, 8 or 15. Default 8. Fractions allowed. */
  waitSeconds?: number;
  /** Results per provider: 25, 50 or 100. Default 50. */
  limit?: number;
  /** Drop results with 0 seeders (undefined is kept). Default true. */
  hideDead?: boolean;
  sort?: SortKey;
  page?: number;
  signal?: AbortSignal;
  onUpdate?: (update: SearchUpdate) => void;
  /**
   * False when the listener reads only the sources (the assistant's progress line): updates before the last carry no
   * results, so the list isn't merged and sorted for nobody after every answer. Default true.
   */
  streamResults?: boolean;
}

/**
 * Built-in providers carry the applied source list's mirrors and warning.
 * Mirror precedence: the user's own override (runProvider), then the file's mirrors, then the built-in ones.
 */
function lookup(id: string, extra?: SearchProvider[]): SearchProvider | undefined {
  const builtIn = PROVIDERS.find((p) => p.id === id);
  return builtIn ? applyListOverrides(builtIn) : extra?.find((p) => p.id === id);
}

/** Only shipped endpoints qualify, including a fallback that may be tried after the first mirror fails. */
function isPublicProvider(provider: SearchProvider, mirrorOverride?: string): boolean {
  const builtIn = PROVIDERS.find((p) => p.id === provider.id);
  if (!builtIn || provider.method === 'torznab' || mirrorOverride || !provider.mirrors.length) return false;
  const shipped = new Set(builtIn.mirrors.map((mirror) => mirror.replace(/\/+$/, '')));
  return provider.mirrors.every((mirror) => shipped.has(mirror.replace(/\/+$/, '')));
}

const NO_PRIVATE_SOURCE = resultsCopy.providers.privateLinkMissing;

function knownResult<T extends SearchResult>(row: T): T {
  if (row.trackerPolicy === 'private') {
    if (!row.magnet && !row.torrentUrl) throw new ProviderError('parse', NO_PRIVATE_SOURCE);
    return row;
  }
  return row.torrentUrl && row.magnet ? { ...row, magnet: withTorrentSource(row.magnet, row.torrentUrl) } : row;
}

function sameResultSource(current: SearchResult, requested: SearchResult): boolean {
  return current.infoHash === requested.infoHash && current.providerId === requested.providerId &&
    current.magnet === requested.magnet && current.torrentUrl === requested.torrentUrl &&
    current.directUrl === requested.directUrl && current.detailUrl === requested.detailUrl;
}

/** A private or unclassified row with the only source Add may use for it. */
function restrictedResult<T extends SearchResult>(row: T): T {
  const magnet = row.trackerPolicy === 'private' ? privateAddSource(row) : unknownAddMagnet(row);
  return { ...row, magnet, torrentUrl: undefined };
}

/**
 * The private or unclassified row, shown or hidden, of a torrent this source names. A row whose magnet sits on a detail
 * page has a stand-in key until that page is read, so merging by key never sees that the two are one torrent. Every
 * torrent link that Add, Share or Copy lets out of Search is checked here by its real hash, right before it goes.
 */
function restrictedCopyOf(source: SearchResult, updates: readonly (SearchUpdate | null)[]): MergedResult | undefined {
  const named = new Set([normalizeInfoHash(source.infoHash), ...magnetHashes(source.magnet)]);
  named.delete(null);
  return updates
    .flatMap((update) => [...(update?.results ?? []), ...(update?.hiddenPrivateResults ?? [])])
    .filter((row) => restrictedTrackerPolicy(row) &&
      [normalizeInfoHash(row.infoHash), ...magnetHashes(row.magnet)].some((hash) => named.has(hash)))
    .sort((a, b) => magnetRank(b) - magnetRank(a))[0];
}

/**
 * Check the current winner immediately before dispatching Add after an async read. `updates` are the results at the tap
 * and the ones now: a restricted copy of the torrent in either supplies the source, the newest one when they are equal.
 */
export function selectResolvedResult<T extends SearchResult>(
  ready: T, current: T | undefined, requested: T, ...updates: [SearchUpdate | null, ...(SearchUpdate | null)[]]
): T | MergedResult {
  const selected = currentSource(ready, current, requested);
  const restricted = restrictedCopyOf(selected, [...updates].reverse());
  return restricted ? restrictedResult(restricted) : selected;
}

function currentSource<T extends SearchResult>(ready: T, current: T | undefined, requested: T): T {
  if (current && restrictedTrackerPolicy(current)) return restrictedResult(current);
  if (restrictedTrackerPolicy(requested)) {
    throw new ProviderError('cancelled', resultsCopy.providers.resultChanged);
  }
  if (current && sameResultSource(current, requested)) return ready;
  if (current?.magnet || current?.directUrl) return knownResult(current);
  throw new ProviderError('cancelled', resultsCopy.providers.resultChanged);
}

function restrictedTrackerPolicy(row: Pick<SearchResult, 'trackerPolicy'>): boolean {
  return row.trackerPolicy === 'private' || row.trackerPolicy === 'unknown';
}

export function canShareSearchResult(update: SearchUpdate | null, row: SearchResult | undefined): row is SearchResult {
  return !!row && !restrictedTrackerPolicy(row) && update?.publicSources?.includes(row.providerId) === true;
}

/** Every info hash a magnet names, in order. Null stands for a part that can't be read. */
function magnetHashes(magnet: string): (string | null)[] {
  const hashes: (string | null)[] = [];
  if (!/^magnet:\?/i.test(magnet)) return hashes;
  for (const pair of magnet.slice(8).split('#', 1)[0].replace(/[\t\r\n]/g, '').split('&')) {
    const separator = pair.indexOf('=');
    if (separator < 0) continue;
    try {
      if (!/^xt(?:\.[0-9]+)?$/i.test(decodeURIComponent(pair.slice(0, separator)))) continue;
      const topic = decodeURIComponent(pair.slice(separator + 1));
      if (!/^urn:btih:/i.test(topic)) continue;
      hashes.push(normalizeInfoHash(topic.slice(9)));
    } catch {
      hashes.push(null);
    }
  }
  return hashes;
}

/** The one hash a magnet names, or null when it names none, several, or can't be read whole. */
function verifiedMagnetHash(magnet: string): string | null {
  const [hash = null, ...rest] = magnetHashes(magnet);
  return rest.every((other) => other === hash) ? hash : null;
}

function matchingHash(row: SearchResult): string {
  const hash = verifiedMagnetHash(row.magnet);
  if (!hash || hash !== normalizeInfoHash(row.infoHash)) {
    throw new ProviderError('parse', resultsCopy.providers.mismatchedMagnet);
  }
  return hash;
}

/**
 * The indexer said nothing about privacy, so the magnet works like any other and keeps every tracker. The mark holds back
 * sharing and cloud services until the torrent's own private flag is known. A feed cannot set or clear it.
 */
function unknownAddMagnet(row: SearchResult): string {
  matchingHash(row);
  const kept = row.magnet.split('#', 1)[0].slice(8).split('&').filter((pair) => {
    try {
      return !/^x\.maglev\./i.test(decodeURIComponent(pair.split('=', 1)[0]));
    } catch {
      return true;
    }
  });
  return withTorrentSource(`magnet:?${kept.join('&')}&x.maglev.private=unknown`, row.torrentUrl);
}

/** The result's own tracker, or its own .torrent file when it has none. Never public discovery. */
function privateAddSource(row: SearchResult): string {
  if (row.magnet) {
    const hash = matchingHash(row);
    // The indexer parser normalizes tracker keys to tr. Keep the first valid spelling, including the passkey.
    for (const pair of row.magnet.slice(8).split('#', 1)[0].split('&')) {
      if (!/^tr=/i.test(pair)) continue;
      let tracker: string;
      try {
        tracker = decodeURIComponent(pair.slice(3).replace(/\+/g, ' '));
      } catch {
        continue;
      }
      if (tracker === tracker.trim() && validateTrackerUrl(tracker).ok) {
        return `magnet:?xt=urn:btih:${hash}&tr=${encodeURIComponent(tracker)}&x.maglev.private=1`;
      }
    }
  } else if (row.torrentUrl) {
    const hash = normalizeInfoHash(row.infoHash);
    if (hash) return privateFileSource(row.torrentUrl, hash);
  }
  throw new ProviderError('parse', NO_PRIVATE_SOURCE);
}

function publicDirectLink(row: SearchResult): string | null {
  const url = row.directUrl;
  if (!url) return null;
  if (row.providerId === 'gutenberg') {
    const [, id] = /^gutenberg:(\d+)$/.exec(row.infoHash) ?? [];
    return id && url === `https://www.gutenberg.org/ebooks/${id}.epub3.images` ? url : null;
  }
  // LibriVox publishes ZIPs in these public Internet Archive routes.
  if (row.providerId !== 'librivox') return null;
  const archive = /^https:\/\/archive\.org\/(compress|download)\/([A-Za-z0-9][\w.-]*)\/([^?#]+)$/.exec(url);
  if (!archive) return null;
  const [, route, item, file] = archive;
  if (route === 'compress') {
    return ['64KBPS', '128KBPS'].some((format) => file === `formats=${format}%20MP3&file=/${item}.zip`) ? url : null;
  }
  return ['.zip', '_64kb_mp3.zip', '_128kb_mp3.zip'].some((suffix) => file === item + suffix) ? url : null;
}

/** Export a public identifier or a verified public file URL, never the private source assembled for Add. */
export function selectSearchShareLink(
  ready: SearchResult, current: SearchResult | undefined, requested: SearchResult, update: SearchUpdate | null,
): string | null {
  if (!canShareSearchResult(update, requested) || !canShareSearchResult(update, current)) return null;
  const selected = sameResultSource(current, requested) ? ready : current;
  if (selected.providerId !== current.providerId || !canShareSearchResult(update, selected)) return null;
  if (restrictedCopyOf(selected, [update])) return null;
  if (selected.directUrl && !selected.magnet) return publicDirectLink(selected);
  const hash = verifiedMagnetHash(selected.magnet);
  const expected = normalizeInfoHash(current.infoHash) ?? normalizeInfoHash(selected.infoHash);
  return hash && hash === expected ? `magnet:?xt=urn:btih:${hash}` : null;
}

/**
 * Gives a result its real magnet and info hash before it is added. Rows that already have a magnet pass through.
 * Throws a ProviderError (for example 'challenge' when the site wants its check again).
 */
export async function resolveResult<T extends SearchResult>(r: T, signal: AbortSignal, extra?: SearchProvider[], mirrorOverride?: Record<string, string>): Promise<T> {
  if (r.trackerPolicy === 'private' || r.magnet) return knownResult(r);
  if (r.directUrl) return r; // a direct file has nothing to resolve
  const p = lookup(r.providerId, extra);
  if (!p?.resolveMagnet) throw new ProviderError('parse', resultsCopy.providers.noMagnet);
  const { magnet, infoHash } = await p.resolveMagnet(r, signal, mirrorOverride?.[r.providerId] || undefined);
  return { ...r, magnet, infoHash };
}

/** Resolve a Share preview only through the currently effective shipped provider endpoints. */
export async function resolveSearchShareResult<T extends SearchResult>(r: T, signal: AbortSignal): Promise<T | null> {
  const provider = lookup(r.providerId);
  if (!provider?.resolveMagnet || !r.detailUrl || !isPublicProvider(provider)) return null;
  let detail: URL;
  try {
    detail = new URL(r.detailUrl);
  } catch {
    return null;
  }
  if (detail.username || detail.password ||
      !provider.mirrors.some((mirror) => new URL(mirror).origin === detail.origin)) return null;
  const { magnet, infoHash } = await provider.resolveMagnet(r, signal);
  return { ...r, magnet, infoHash };
}

/** Where Add sends a direct-file result: the link flow. Null for a magnet result. */
export function directAddRoute(r: Pick<SearchResult, 'directUrl' | 'trackerPolicy'>): { pathname: '/add-download'; params: { source: string } } | null {
  return !restrictedTrackerPolicy(r) && r.directUrl && /^https:\/\//i.test(r.directUrl)
    ? { pathname: '/add-download', params: { source: r.directUrl } } : null;
}

function effectiveCategories(p: SearchProvider, prefs: Pick<ProviderPrefs, 'useFor' | 'adult'>): Category[] {
  const pick = prefs.useFor?.[p.id];
  let cats = pick ? p.categories.filter((c) => pick.includes(c)) : p.categories.slice();
  if (!prefs.adult) cats = cats.filter((c) => c !== 'adult');
  return cats;
}

/** Enabled providers that should receive a query in `category`, in priority order. */
export function eligibleProviders(category: Category, prefs: ProviderPrefs): SearchProvider[] {
  const out: SearchProvider[] = [];
  const seen = new Set<string>();
  const webRequests = new Set<string>();
  for (const id of prefs.enabled) {
    if (seen.has(id)) continue;
    seen.add(id);
    const p = lookup(id, prefs.extraProviders);
    if (!p) continue;
    // Turned off by the source list: skipped until a later file turns it back on.
    if (listDisabled(p.id)) continue;
    if (p.nsfw && !prefs.adult) continue;
    if (p.nsfw && category === 'all' && !prefs.adultInAll) continue;
    if (category === 'adult' && !prefs.adult) continue;
    const eff = effectiveCategories(p, prefs);
    if (category === 'all' ? !eff.length : !eff.includes(category)) continue;
    if (p.webRequestKey) {
      if (webRequests.has(p.webRequestKey)) continue;
      webRequests.add(p.webRequestKey);
    }
    out.push(p);
  }
  return out;
}

/** Chips for the Search screen: All plus every category some enabled provider supports. */
export function availableCategories(prefs: ProviderPrefs): Category[] {
  const out: Category[] = ['all'];
  for (const c of CATEGORY_ORDER) {
    if (c === 'all') continue;
    if (c === 'adult' && !prefs.adult) continue;
    if (eligibleProviders(c, prefs).length > 0) out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------- merge and sort

const rank = (n: number | undefined) => (n === undefined ? -Infinity : n);

/** A source's place in the user's order (unknown last), looked up in a map: sorts call it for every pair of rows. */
function priorityOf(priority: readonly string[]): (id: string) => number {
  const at = new Map<string, number>();
  priority.forEach((id, i) => {
    if (!at.has(id)) at.set(id, i);
  });
  return (id) => at.get(id) ?? Number.MAX_SAFE_INTEGER;
}

/** Never splice a tracker or metadata source from another row into an indexer magnet.
 * Choose privacy first, then a tracked magnet, then a private row's own .torrent file, then the usual seed and provider order. */
function magnetRank(row: SearchResult): number {
  const scope = row.trackerPolicy === 'private' ? 3 : row.trackerPolicy === 'unknown' ? 2 : row.trackerPolicy === 'supplied' ? 1 : 0;
  const own = /(?:^magnet:\?|&)tr=/i.test(row.magnet) ? 2 : row.trackerPolicy === 'private' && row.torrentUrl ? 1 : 0;
  return scope * 3 + own;
}

function sourceSeeders(row: SearchResult | MergedResult): number | undefined {
  return 'winnerSeeders' in row ? row.winnerSeeders ?? undefined : row.seeders;
}

function compareSources(a: SearchResult, b: SearchResult, prio: (id: string) => number): number {
  return magnetRank(b) - magnetRank(a) || rank(sourceSeeders(b)) - rank(sourceSeeders(a)) ||
    prio(a.providerId) - prio(b.providerId);
}

export function mergeResults(rows: SearchResult[], priority: string[]): MergedResult[] {
  const prio = priorityOf(priority);
  const groups = new Map<string, SearchResult[]>();
  for (const raw of rows) {
    // JSON providers (e.g. Internet Archive) return HTML-escaped titles too.
    // Web filenames already came from the decoded URL path and may contain literal entities.
    const r = !raw.providerId.startsWith('web:') && raw.name.includes('&') ? { ...raw, name: decodeEntities(raw.name) } : raw;
    const g = groups.get(r.infoHash);
    if (g) g.push(r);
    else groups.set(r.infoHash, [r]);
  }
  const out: MergedResult[] = [];
  for (const g of groups.values()) {
    let best = g[0];
    let bestTorrent: SearchResult | undefined;
    let seeds: number | undefined;
    let leech: number | undefined;
    let date: number | undefined;
    let size: number | undefined;
    const sourceIds = new Set<string>();
    for (const r of g) {
      if (r !== best && compareSources(r, best, prio) < 0) best = r;
      if (r.torrentUrl && (!bestTorrent || compareSources(r, bestTorrent, prio) < 0)) bestTorrent = r;
      if (r.seeders !== undefined) seeds = seeds === undefined ? r.seeders : Math.max(seeds, r.seeders);
      if (r.leechers !== undefined) leech = leech === undefined ? r.leechers : Math.max(leech, r.leechers);
      if (r.publishedAt !== undefined) date = date === undefined ? r.publishedAt : Math.min(date, r.publishedAt);
      if (size === undefined) size = r.sizeBytes;
      sourceIds.add(r.providerId);
    }
    const sources = Array.from(sourceIds).sort((a, b) => prio(a) - prio(b));
    out.push({
      ...best,
      winnerSeeders: sourceSeeders(best) ?? null,
      seeders: seeds,
      leechers: leech,
      publishedAt: date,
      sizeBytes: best.sizeBytes ?? size,
      // The winning row may lack the .torrent link another source gave for the same hash.
      torrentUrl: best.trackerPolicy ? best.torrentUrl : best.torrentUrl ?? bestTorrent?.torrentUrl,
      sources,
    });
  }
  return out;
}

/** Adds one provider's late rows (for example after a solved check) to an existing merged list. */
export function mergeInto(existing: MergedResult[], rows: SearchResult[], priority: string[]): MergedResult[] {
  const prio = priorityOf(priority);
  const byHash = new Map(existing.map((m) => [m.infoHash, m]));
  for (const r of rows) {
    const m = byHash.get(r.infoHash);
    if (!m) {
      byHash.set(r.infoHash, { ...r, winnerSeeders: sourceSeeders(r) ?? null, sources: [r.providerId] });
      continue;
    }
    const pick = (a?: number, b?: number, f: (x: number, y: number) => number = Math.max) => (a === undefined ? b : b === undefined ? a : f(a, b));
    const sources = Array.from(new Set([...m.sources, r.providerId])).sort((a, b) => prio(a) - prio(b));
    const best = compareSources(r, m, prio) < 0 ? r : m;
    byHash.set(r.infoHash, {
      ...best,
      winnerSeeders: sourceSeeders(best) ?? null,
      seeders: pick(m.seeders, r.seeders),
      leechers: pick(m.leechers, r.leechers),
      publishedAt: pick(m.publishedAt, r.publishedAt, Math.min),
      sizeBytes: m.sizeBytes ?? r.sizeBytes,
      torrentUrl: best.trackerPolicy ? best.torrentUrl : m.torrentUrl ?? r.torrentUrl,
      sources,
    });
  }
  return Array.from(byHash.values());
}

function visibleResults(merged: MergedResult[], hideDead: boolean): Pick<SearchUpdate, 'results' | 'hiddenPrivateResults'> {
  if (!hideDead) return { results: merged, hiddenPrivateResults: undefined };
  return {
    results: merged.filter((r) => r.seeders !== 0),
    hiddenPrivateResults: merged.filter((r) => r.seeders === 0 && restrictedTrackerPolicy(r)),
  };
}

export function mergeSearchUpdate(update: SearchUpdate, late: SearchResult[], priority: string[], hideDead: boolean): SearchUpdate {
  const merged = mergeInto([...update.results, ...(update.hiddenPrivateResults ?? [])], late, priority);
  return { ...update, ...visibleResults(merged, hideDead) };
}

/** Overlay retries onto the original stream. A later original snapshot never contains those outcomes itself. */
export function applySearchRetries(
  original: SearchUpdate, retries: ReadonlyMap<string, RunOutcome>, priority: string[], hideDead: boolean,
): SearchUpdate {
  if (!retries.size) return original;
  const late = Array.from(retries.values()).flatMap((outcome) => outcome.results);
  return {
    ...mergeSearchUpdate(original, late, priority, hideDead),
    publicSources: original.publicSources?.filter((id) => retries.get(id)?.publicSource !== false),
    publicOnly: original.publicOnly && Array.from(retries.values()).every((outcome) => outcome.publicSource),
    sources: original.sources.map((source) => retries.get(source.providerId)?.status ?? source),
  };
}

export function canPrefetchSearch(update: SearchUpdate | null): boolean {
  return !!update?.publicOnly && !update.hiddenPrivateResults?.length && !update.results.some(restrictedTrackerPolicy);
}

/** Only Search's speculative reader uses this gate. Add still resolves the selected source on demand. */
export function searchPrefetchSource(update: SearchUpdate | null, row: SearchResult | undefined): string | null {
  if (!canPrefetchSearch(update) || !row?.magnet || restrictedTrackerPolicy(row)) return null;
  return withTorrentSource(row.magnet, row.torrentUrl);
}

/** How well a name covers the query words: 0 has every word, 1 lacks one word of a 3+ word query, 2 is the rest. */
function matchTier(want: readonly string[], name: string): number {
  if (want.length === 0) return 0;
  const missing = missingTokens(want, titleTokens(name)).length;
  if (missing === 0) return 0;
  return missing === 1 && want.length >= 3 ? 1 : 2;
}

/** Sorts a copy of the list. "best" puts rows that show every query word first; it demotes rows and never drops them. */
export function sortResults(list: MergedResult[], sort: SortKey = 'best', query = ''): MergedResult[] {
  const bySeeders = (a: MergedResult, b: MergedResult) => rank(b.seeders) - rank(a.seeders);
  if (sort === 'best') {
    const want = titleTokens(query);
    const tiers = new Map<MergedResult, number>(list.map((r) => [r, matchTier(want, r.name)]));
    return list.slice().sort((a, b) => tiers.get(a)! - tiers.get(b)! || bySeeders(a, b));
  }
  const cmp: Record<Exclude<SortKey, 'best'>, (a: MergedResult, b: MergedResult) => number> = {
    seeders: bySeeders,
    newest: (a, b) => rank(b.publishedAt) - rank(a.publishedAt) || bySeeders(a, b),
    size: (a, b) => rank(b.sizeBytes) - rank(a.sizeBytes) || bySeeders(a, b),
    name: (a, b) => a.name.localeCompare(b.name) || bySeeders(a, b),
  };
  return list.slice().sort(cmp[sort] ?? bySeeders);
}

// ---------------------------------------------------------------- running one provider

interface RunArgs {
  provider: SearchProvider;
  q: string;
  category: Category;
  page: number;
  limit: number;
  hideAdult: boolean;
  hideDead: boolean;
  trustedOnly?: boolean;
  waitMs: number;
  mirrorOverride?: string;
  cancel?: AbortSignal;
}

export interface RunOutcome {
  status: SourceStatus;
  results: SearchResult[];
  publicSource: boolean;
}

async function runProvider(a: RunArgs): Promise<RunOutcome> {
  const { provider: p } = a;
  const started = Date.now();
  const publicSource = isPublicProvider(p, a.mirrorOverride);
  const address = searchAddress(p, a.mirrorOverride);
  const pass = newPass(p.id);
  const finish = (state: SourceStatus['state'], results: SearchResult[], message?: string, error?: ProviderError): RunOutcome => {
    const refusal = state === 'blocked' || state === 'challenge' ? error : undefined;
    const page = refusal?.page;
    const failureReason = error?.reason;
    if (page) noteCheckPage(p.id, address, page);
    // Settled here and not by a screen, so the answer counts even when a newer search no longer waits for it.
    settleCheck(p.id, address, pass, state, refusal?.cleared, page);
    return {
      status: {
        providerId: p.id,
        state,
        count: results.length,
        ms: Date.now() - started,
        message,
        ...(failureReason ? { failureReason } : {}),
        ...(page ? { checkPage: page } : {}),
      },
      results,
      publicSource,
    };
  };

  const left = pausedFor(p.id);
  if (left > 0) return finish('error', [], resultsCopy.providers.tryAgainIn({ minutes: Math.ceil(left / 60000) }));

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, a.waitMs);
  const onCancel = () => controller.abort();
  if (a.cancel) {
    if (a.cancel.aborted) controller.abort();
    else a.cancel.addEventListener('abort', onCancel, { once: true });
  }

  // Settles when the controller aborts, even if the provider ignores the signal.
  let gateListener: (() => void) | undefined;
  const gate = new Promise<never>((_, reject) => {
    const fire = () =>
      reject(timedOut ? new ProviderError('timeout', resultsCopy.providers.answerTimeout({ seconds: Math.round((a.waitMs / 1000) * 10) / 10 })) : new ProviderError('cancelled', resultsCopy.providers.canceled));
    if (controller.signal.aborted) fire();
    else {
      gateListener = fire;
      controller.signal.addEventListener('abort', fire, { once: true });
    }
  });
  gate.catch(() => {});

  const bases = a.mirrorOverride ? [a.mirrorOverride] : p.mirrors;

  const work = (async (): Promise<SearchResult[]> => {
    const attempts = Math.min(bases.length, 2); // one retry on the next mirror
    let lastErr: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        return await p.search(a.q, a.category, a.page, {
          baseUrl: bases[i],
          signal: controller.signal,
          hideAdult: a.hideAdult,
          limit: a.limit,
          trustedOnly: a.trustedOnly,
          userBase: a.mirrorOverride !== undefined || p.method === 'torznab',
        });
      } catch (e) {
        lastErr = e;
        if (controller.signal.aborted) throw e;
        const retry = e instanceof ProviderError ? e.retryable : false;
        if (!retry || i + 1 >= attempts) throw e;
      }
    }
    throw lastErr;
  })();
  work.catch(() => {});

  try {
    let rows = await Promise.race([work, gate]);
    // A source's own movies or tv label wins over the name check, so a film called "xXx" stays.
    if (a.hideAdult) rows = rows.filter((r) => r.category === 'movies' || r.category === 'tv' || (r.category !== 'adult' && !looksAdult(r.name)));
    // A zero-seed restricted row still carries the scope of any duplicate that another source reported.
    if (a.hideDead) rows = rows.filter((r) => r.seeders !== 0 || restrictedTrackerPolicy(r));
    recordSuccess(p.id);
    return finish(rows.length ? 'done' : 'empty', rows);
  } catch (e) {
    if (e instanceof ProviderError) {
      if (e.kind === 'cancelled') return finish('error', [], resultsCopy.providers.canceled);
      // A check page is not a failure of the source: no health penalty. Without a solver URL it stays 'blocked'.
      if (e.kind === 'challenge') {
        // The site no longer takes the pass this search used, so the check is needed again. Never a newer pass: the user
        // may have got one while this was out.
        if (e.cleared) dropClearance(e.cleared);
        return p.cloudflare ? finish('challenge', [], discoveryCopy.search.needsQuickCheck, e) : finish('blocked', [], discoveryCopy.search.blockedByBotCheck, e);
      }
      const out =
        finish(e.kind === 'timeout' ? 'timeout' : e.kind === 'blocked' ? 'blocked' : 'error', [], e.message, e);
      // A source known to refuse Maglev is not paused as well: the pause would hide the reason. Asked after finish,
      // which is what learns of this refusal.
      if (e.kind !== 'blocked' || !refusesAfterCheck(p.id, address)) recordFailure(p.id);
      return out;
    }
    recordFailure(p.id);
    return finish('error', [], e instanceof Error ? e.message : resultsCopy.providers.unexpectedError);
  } finally {
    clearTimeout(timer);
    a.cancel?.removeEventListener('abort', onCancel);
    if (gateListener) controller.signal.removeEventListener('abort', gateListener);
  }
}

// ---------------------------------------------------------------- public API

/**
 * Runs the query on every eligible provider in parallel. `onUpdate` fires at start, after each
 * provider settles, and once more with done: true. The returned promise resolves to that final update.
 */
export async function searchAll(q: string, category: Category, opts: SearchOptions): Promise<SearchUpdate> {
  const providers = eligibleProviders(category, opts);
  // Derive this from the requested sources, before any reply or Cloudflare check can settle.
  const publicSources = providers.filter((p) => isPublicProvider(p, opts.mirrorOverride?.[p.id])).map((p) => p.id);
  const publicOnly = publicSources.length > 0 && publicSources.length === providers.length;
  const limit = opts.limit ?? 50;
  const waitMs = (opts.waitSeconds ?? 8) * 1000;
  // Adult rows show in All only when asked for; the Adult chip always shows them while adult is on.
  const hideAdult = !opts.adult || (category === 'all' && !opts.adultInAll);
  const hideDead = opts.hideDead ?? true;
  const page = opts.page ?? 1;

  const statuses = new Map<string, SourceStatus>();
  const rows = new Map<string, SearchResult[]>();
  for (const p of providers) statuses.set(p.id, { providerId: p.id, state: 'searching', count: 0, ms: 0 });

  // Results are merged and sorted only for someone who reads them: the final update, or a listener that shows them.
  const streamResults = opts.streamResults ?? true;
  const snapshot = (done: boolean): SearchUpdate => {
    const merged = done || streamResults ? mergeResults(providers.flatMap((p) => rows.get(p.id) ?? []), opts.enabled) : [];
    const visible = visibleResults(merged, hideDead);
    return {
      ...visible,
      publicOnly,
      publicSources,
      results: sortResults(visible.results, opts.sort, q),
      sources: providers.map((p) => ({ ...statuses.get(p.id)! })),
      done,
    };
  };
  const listening = typeof opts.onUpdate === 'function';
  const emit = (u: SearchUpdate) => {
    try {
      opts.onUpdate?.(u);
    } catch {
      // A listener must not break the search.
    }
  };

  const trimmed = q.trim();
  if (!trimmed || providers.length === 0) {
    const u = snapshot(true);
    emit(u);
    return u;
  }

  if (listening) emit(snapshot(false));
  await Promise.all(
    providers.map(async (p) => {
      const out = await runProvider({
        provider: p,
        q: trimmed,
        category,
        page,
        limit,
        hideAdult,
        hideDead,
        trustedOnly: opts.trustedUploadersOnly,
        waitMs,
        mirrorOverride: opts.mirrorOverride?.[p.id] || undefined,
        cancel: opts.signal,
      });
      statuses.set(p.id, out.status);
      rows.set(p.id, out.results);
      if (listening) emit(snapshot(false));
    }),
  );
  const final = snapshot(true);
  emit(final);
  return final;
}

export interface RerunOptions extends ProviderPrefs {
  mirrorOverride?: Record<string, string>;
  waitSeconds?: number;
  limit?: number;
  hideDead?: boolean;
  page?: number;
  signal?: AbortSignal;
}

/**
 * Re-runs one provider after the user solved its Cloudflare check. Exactly one attempt: if the host answers
 * with a challenge again it stays 'challenge' (and the pass it used is dropped), and siteCheck.ts remembers that the
 * check doesn't help, so the screens stop offering it.
 */
export async function rerunProvider(
  id: string,
  q: string,
  category: Category,
  opts: RerunOptions,
): Promise<RunOutcome | null> {
  const p = lookup(id, opts.extraProviders);
  if (!p || !q.trim()) return null;
  return runProvider({
    provider: p,
    q: q.trim(),
    category,
    page: opts.page ?? 1,
    limit: opts.limit ?? 50,
    hideAdult: !opts.adult || (category === 'all' && !opts.adultInAll),
    hideDead: opts.hideDead ?? true,
    trustedOnly: opts.trustedUploadersOnly,
    waitMs: (opts.waitSeconds ?? 8) * 1000,
    mirrorOverride: opts.mirrorOverride?.[p.id] || undefined,
    cancel: opts.signal,
  });
}

export interface TestOptions {
  extraProviders?: SearchProvider[];
  mirrorOverride?: Record<string, string>;
  waitSeconds?: number;
  signal?: AbortSignal;
}

/** One live probe for the provider sheet's Test now button. */
export async function testProvider(
  id: string,
  opts: TestOptions = {},
): Promise<{ ok: boolean; state: SourceStatus['state']; ms: number; count: number; message: string }> {
  const p = lookup(id, opts.extraProviders);
  if (!p) return { ok: false, state: 'error', ms: 0, count: 0, message: discoveryCopy.search.unknownSource };
  const category: Category = p.categories.every((c) => c === 'adult') ? 'adult' : 'all';
  const out = await runProvider({
    provider: p,
    q: 'ubuntu',
    category,
    page: 1,
    limit: 10,
    hideAdult: category !== 'adult',
    hideDead: false,
    waitMs: (opts.waitSeconds ?? 8) * 1000,
    mirrorOverride: opts.mirrorOverride?.[p.id] || undefined,
    cancel: opts.signal,
  });
  const { state, count, ms, message } = out.status;
  if (id.startsWith('web:') && (state === 'done' || state === 'empty')) {
    const matches = out.results.filter(row => row.name.toLowerCase().includes('ubuntu')).length;
    return {
      ok: true, state: matches ? 'done' : 'empty', ms, count: matches,
      message: matches ? discoveryCopy.search.webProbeFound(matches) : discoveryCopy.search.webProbeEmpty,
    };
  }
  if (state === 'done') return { ok: true, state, ms, count, message: discoveryCopy.search.probeWorking(count) };
  if (state === 'empty') return { ok: true, state, ms, count: 0, message: discoveryCopy.search.probeEmpty };
  return { ok: false, state, ms, count: 0, message: message ?? resultsCopy.providers.failed };
}
