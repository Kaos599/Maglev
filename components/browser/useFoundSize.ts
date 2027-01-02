import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DownloadOptions, FoundItem, StreamProbe } from 'maglev-engine';
import { isEmbeddedVideoPage, isVideoSiteUrl } from '../../utils/videoSites';
import { createHostRests, createSizeProber, fetchFileInfo, isProbeable, streamEstimate } from '../../utils/foundSize';
import { getBrowserPrefs, subscribeBrowserPrefs, type StreamQuality } from '../../utils/prefs/browser';
import { downloadHeaders } from './FoundDownload';
import { listedFound } from './foundFilter';

export interface FoundSize {
  /** Bytes, or null while unknown. */
  size: number | null;
  /** True when `size` comes from a stream manifest (bandwidth x duration). */
  estimate: boolean;
  /** The height of the quality the estimate is for. */
  height: number | null;
  /** The link answered with a web page: it only looks like a file by its address. */
  page?: boolean;
}

type ProbeStream = (url: string, options?: Pick<DownloadOptions, 'headers'>) => Promise<{ ok: boolean } & Partial<StreamProbe>>;

// One prober for the whole app: sizes are cached per address, three requests at a time.
const prober = createSizeProber();
// Servers that asked for a break get no lookup until it is over, from no row and from no list.
let rests = createHostRests();

const UNKNOWN: FoundSize = { size: null, estimate: false, height: null };

function sizeKey(item: Pick<FoundItem, 'stream' | 'url' | 'referer' | 'noReferer' | 'private' | 'session'>): string {
  return `${item.stream ? 's' : 'f'}:${item.url}\0${item.referer ?? ''}\0${item.noReferer ? 'n' : ''}${item.private ? `p${item.session ?? ''}` : ''}`;
}

// Defer these estimates until selection because they require a full manifest read.
function requiresManifest(stream: FoundItem['stream']): boolean {
  return stream === 'dash' || stream === 'smooth';
}

/** Whether asking the server can tell this file's size. A video site's page is HTML, never the file: its size would be wrong. */
function askable(item: FoundItem): boolean {
  return !requiresManifest(item.stream) && !item.provisional && !(item.size != null && item.size > 0) && isProbeable(item.url) && !isVideoSiteUrl(item.url) && !isEmbeddedVideoPage(item.url);
}

// Both answers take several looks at the address, and a list of hundreds needs them for every file each time sizes come
// in. A file that changes is a new object, so they hold for as long as the object does.
const facts = new WeakMap<FoundItem, { ask: boolean; key: string }>();
function factsOf(item: FoundItem): { ask: boolean; key: string } {
  let f = facts.get(item);
  if (!f) facts.set(item, (f = { ask: askable(item), key: sizeKey(item) }));
  return f;
}

const missing = (item: FoundItem): boolean => factsOf(item).ask && prober.peek(factsOf(item).key) === undefined;

/**
 * True when there is nothing to wait for now: the size is known, was asked for without an answer, can't be asked, or its
 * server asked for a break or only ever refuses.
 */
export function sizeSettled(item: FoundItem): boolean {
  return !missing(item) || rests.gaveUp(item.url) || rests.left(item.url) > 0;
}

/** How long until a size that is still missing may be asked for, because its server asked for a break. Mostly 0. */
export function restLeft(item: FoundItem): number {
  return missing(item) ? rests.left(item.url) : 0;
}

// Goes up with each Scan again, so rows that stay on screen ask again too.
let askRound = 0;
export const useAskRound = (): number => useSyncExternalStore(prober.subscribe, () => askRound, () => askRound);

/** "Scan again": asks again for the files whose size nobody would tell, also at servers that only refused. */
export const forgetUnknownSizes = (): void => {
  askRound++;
  rests.forget();
  prober.forgetUnknown();
};
// A stream's size is that of one quality, the one the setting picks. Null while no stream was asked.
let quality: StreamQuality | null = null;
subscribeBrowserPrefs(() => {
  const next = getBrowserPrefs().streamQuality;
  if (quality === null || next === quality) return;
  quality = next;
  askRound++;
  prober.forget((key) => key.startsWith('s:'));
});
/** The end of private browsing: forgets every address. */
export const clearFoundSizes = (): void => {
  prober.clear();
  rests = createHostRests();
};

/** A sheet that never says it is open holds the lookups no longer than this. */
const HOLD_MAX_MS = 600;
let opening: Promise<void> | null = null;

/**
 * The Files list is opening: no lookup starts until the returned function is called, so the cookies, the requests and
 * the rows they draw again don't compete with the list coming on screen.
 */
export function holdLookups(): () => void {
  let end = () => {};
  const mine = new Promise<void>((resolve) => {
    end = resolve;
  });
  opening = mine;
  const release = () => {
    clearTimeout(timer);
    if (opening === mine) opening = null;
    end();
  };
  const timer = setTimeout(release, HOLD_MAX_MS);
  return release;
}

/**
 * Asks for a size once: a HEAD (or ranged GET) for a direct file, or the stream probe for HLS. Undefined when
 * the server asked for a break: see restLeft. Unknown, without a request, when it only ever refuses.
 */
export function lookUpSize(item: FoundItem, userAgent: string, probeStream: ProbeStream, wanted: () => boolean): Promise<FoundSize | undefined> {
  if (requiresManifest(item.stream)) return Promise.resolve(UNKNOWN);
  if (opening) return opening.then(() => lookUpSize(item, userAgent, probeStream, wanted));
  const resting = rests;
  return prober.run<FoundSize | undefined>(
    factsOf(item).key,
    async () => {
      if (resting.gaveUp(item.url)) return UNKNOWN;
      const headers = await downloadHeaders({ url: item.url, pageUrl: item.pageUrl, referer: item.referer, noReferer: item.noReferer, isPrivate: item.private === true, session: item.session, userAgent: item.userAgent || userAgent });
      if (item.stream) {
        const res = await probeStream(item.url, { headers });
        quality = getBrowserPrefs().streamQuality;
        const est = res.ok ? streamEstimate(res.variants ?? [], quality) : null;
        return est ? { size: est.bytes, estimate: true, height: est.height } : UNKNOWN;
      }
      // A plain fetch takes string headers only: the per-host cookie list is for the engine's stream requests.
      const { Cookies: _perHost, ...plain } = headers;
      const info = await fetchFileInfo(item.url, plain as Record<string, string>);
      if (info.restMs) {
        resting.rest(item.url, info.restMs);
        return resting.gaveUp(item.url) ? UNKNOWN : undefined;
      }
      if (info.size !== null || info.page) resting.answered(item.url);
      return { size: info.size, estimate: false, height: null, page: info.page };
    },
    () => resting.left(item.url) === 0 && wanted(),
  );
}

/**
 * The size of a found file. Rows ask only when they are on screen. The engine's own size wins; then what the server
 * says. Unknown stays unknown. `pending` while an answer may still come.
 */
export function useFoundSize(item: FoundItem, userAgent: string, probeStream: ProbeStream): FoundSize & { pending: boolean } {
  const { ask, key } = factsOf(item);
  const [found, setFound] = useState<FoundSize | null>(() => (ask ? prober.peek<FoundSize>(key) ?? null : null));
  const latest = useRef(item);
  latest.current = item;
  const round = useAskRound();

  useEffect(() => {
    if (!ask) return;
    // A size that is known stays; "Size unknown" turns back into waiting for an answer.
    setFound(prober.peek<FoundSize>(key) ?? null);
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const v = await lookUpSize(latest.current, userAgent, probeStream, () => live);
      if (!live) return;
      setFound(v ?? UNKNOWN);
      const wait = v ? 0 : restLeft(latest.current);
      if (wait > 0) timer = setTimeout(() => void look(), wait);
    };
    void look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, ask, round, userAgent, probeStream]);

  if (item.size != null && item.size > 0) return { size: item.size, estimate: false, height: null, pending: false };
  if (!ask) return { ...UNKNOWN, pending: item.provisional === true };
  return { ...(found ?? UNKNOWN), pending: found === null };
}

/**
 * Renders again when rows have looked up new sizes, so what is counted with knownSizeOf (Hide small files, the Files
 * count) follows the sizes the rows show. Returns a number that changes with each batch of answers.
 */
export function useKnownSizes(): number {
  return useSyncExternalStore(prober.subscribe, prober.version, prober.version);
}

/**
 * The Files count (what the list shows by default). Reads the answers through the store itself, so the screen draws
 * again only when the number changes, not each time a batch of sizes lands.
 */
export function useListedCount(items: readonly FoundItem[], hideSmall: boolean): number {
  const snap = useCallback(() => listedFound(items, hideSmall, knownSizeOf, knownPageOf).shown.length, [items, hideSmall]);
  return useSyncExternalStore(prober.subscribe, snap, snap);
}

/** What the rows have learned about the files so far: their sizes, and which links turned out to be web pages. */
export interface KnownFiles {
  sizeOf: (item: FoundItem) => number | null;
  pageOf: (item: FoundItem) => boolean;
}

let knownNow: { version: number; files: KnownFiles } = { version: -1, files: { sizeOf: (i) => knownSizeOf(i), pageOf: (i) => knownPageOf(i) } };

/** knownSizeOf and knownPageOf as functions that are new after each batch of answers, for useMemo lists that count by them. */
export function useKnownFiles(): KnownFiles {
  const version = useKnownSizes();
  if (knownNow.version !== version) knownNow = { version, files: { sizeOf: (i) => knownSizeOf(i), pageOf: (i) => knownPageOf(i) } };
  return knownNow.files;
}

/** True once a row's lookup found that the link answers with a web page, not a file. */
export function knownPageOf(item: FoundItem): boolean {
  if (item.provisional || item.stream) return false;
  return prober.peek<FoundSize>(factsOf(item).key)?.page === true;
}

/** The size to count for a row right now: the engine's own, else an answer a row already probed. Null when unknown. */
export function knownSizeOf(item: FoundItem): number | null {
  if (item.size != null && item.size > 0) return item.size;
  if (item.provisional || requiresManifest(item.stream)) return null;
  const cached = prober.peek<FoundSize>(factsOf(item).key);
  return cached?.size != null && cached.size > 0 ? cached.size : null;
}
