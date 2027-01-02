/**
 * Pure logic for the found-files tray: merge, count, filter, sort.
 * Items arrive in the order they were found, so a higher index is newer.
 */
import { INSTALLER_EXT } from '../../constants/fileRegistry.ts';
import type { FoundItem, FoundKind } from '../../modules/maglev-engine/src/MaglevBrowser';
import { tokenVideoExtension } from './defaultName.ts';
import { formatBytes } from '../../constants/format.ts';
import { hostOf } from '../../utils/browserUrl.ts';
import { foundStreamItemName, stripSiteSuffix, usablePageTitle, usablePlayerTitle } from './defaultName.ts';

/** The most files one page's list holds: the native tracker's limit too (FoundClassifier.MAX_ITEMS). */
export const MAX_FOUND = 500;

/** The most User-Agent candidates one item keeps. Matches the native side. */
export const MAX_USER_AGENTS = 3;

/** The newest list first (it already holds the older ones), then what we had; deduped and capped. */
export function mergeUserAgents(incoming: readonly string[] | undefined, previous: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const u of [...(incoming ?? []), ...(previous ?? [])]) {
    const t = typeof u === 'string' ? u.trim() : '';
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, MAX_USER_AGENTS);
}

/** What the quality sheet needs from the page its stream came from. */
type StreamPage = { url: string; title: string; userAgent: string };
type LivePage = { documentId?: string; url: string; title?: string; userAgent?: string; private?: boolean; session?: string | null };
export type SelectedStream = FoundItem & {
  /** Opaque in-memory identity for one deliberate picker opening. */
  selectionOccurrence: object;
  selectedTab?: string;
  selectedDocument?: string;
  diagnosticTab?: string;
  page?: StreamPage;
  /** Another page replaced the one this stream came from while the sheet was open. */
  pageLeft?: boolean;
  /** The user allowed this address on the save sheet, though it is a device on their own network. */
  allowLan?: boolean;
};

/**
 * The browser can already know an extensionless link's type when the user asks to save it.
 * Use the current document's exact request only. A different query may name a different file.
 */
export function foundPlaylist(items: readonly FoundItem[], page: LivePage | null | undefined, url: string): FoundItem | undefined {
  if (!page?.url || !/^https?:\/\//i.test(url)) return;
  const address = documentOf(url);
  let match: FoundItem | undefined;
  for (const item of items) {
    if (documentOf(item.url) !== address || documentOf(item.pageUrl) !== documentOf(page.url)) continue;
    if (!!item.private !== !!page.private || (item.session ?? null) !== (page.session ?? null)) continue;
    if (isInstaller(item)) return;
    if (!item.stream || item.provisional) continue;
    if (match && match.stream !== item.stream) return;
    match = item;
  }
  return match;
}

/**
 * Opens the quality sheet on a stream with its own copy of the page's details: an advert or a timed refresh can replace
 * the page while the sheet is open. A stream handed over after its page was replaced takes no title from the new one.
 */
export function selectStream(item: FoundItem, tab: string, page: LivePage | null | undefined, diagnosticTab?: string): SelectedStream {
  const showing = !!page && !isNewDocument(item.pageUrl, page.url);
  return {
    ...item,
    selectionOccurrence: {},
    // Kept with the stream: the sheet can outlive the page, and private browsing can end while it is open.
    // A stream that says which tab it came from is not asked again: `page` can be another tab's by now.
    private: item.private === undefined ? page?.private === true : item.private,
    session: item.private === undefined ? page?.session : item.session,
    selectedTab: tab,
    selectedDocument: showing ? page.documentId : undefined,
    diagnosticTab,
    page: { url: page?.url ?? '', title: (showing && page.title) || '', userAgent: page?.userAgent ?? '' },
  };
}

/** Follows the page a selected stream came from: its title can still arrive, and once it is replaced nothing else changes. */
export function followStreamPage(selected: SelectedStream | null, tab: string, page: LivePage, replaced: boolean): SelectedStream | null {
  if (!selected || selected.selectedTab !== tab || selected.pageLeft) return selected;
  if (replaced) return { ...selected, pageLeft: true };
  if (!selected.page || !page.documentId || selected.selectedDocument !== page.documentId) return selected;
  const title = page.title ?? '';
  return title === selected.page.title ? selected : { ...selected, page: { ...selected.page, title } };
}

/** A title can arrive after the sheet opened. Keep its original request and diagnostic consent intact. */
export function withPlayerTitle(
  selected: SelectedStream | null, tab: string, documentId: string | undefined, items: readonly FoundItem[], removedIds?: readonly string[],
): SelectedStream | null {
  if (!selected || !documentId || selected.selectedTab !== tab || selected.selectedDocument !== documentId) return selected;
  // Retire before looking at additions. A new frame can declare the same URL in this very batch.
  if (removedIds?.includes(selected.id)) return { ...selected, selectedDocument: undefined };
  if (usablePlayerTitle(selected.playerTitle)) return selected;
  const match = items.find(item => item.id === selected.id && item.url === selected.url);
  return usablePlayerTitle(match?.playerTitle) ? { ...selected, playerTitle: match?.playerTitle } : selected;
}

/** Listed only by "Show all images": a small picture or a page background. */
const isMore = (item: FoundItem) => item.source === 'page-more';

/**
 * Adds new items to the list (newest last), merging header fields on known ids, keeping the newest MAX_FOUND. A small
 * picture never takes a file's place, as in FoundTracker.
 */
export function mergeFound(
  previous: readonly FoundItem[],
  incoming: readonly FoundItem[],
  removedIds?: readonly string[],
  pageUrl?: string,
  currentId?: string,
  incomingId?: string,
): FoundItem[] {
  // A delayed batch can withdraw an id that the replacement has already rediscovered.
  if (currentId && incomingId !== currentId) return [...previous];
  const removed = removedIds?.length ? new Set(removedIds) : null;
  const existing = removed ? previous.filter(item => !removed.has(item.id)) : previous;
  const indexById = new Map<string, number>();
  existing.forEach((i, idx) => indexById.set(i.id, idx));
  const next = [...existing];
  for (const item of incoming) {
    // The main request can precede onPage. A delayed subresource or scan cannot refill a departed page.
    const direct = item.source === 'network' && documentOf(item.url) === documentOf(item.pageUrl);
    if (pageUrl && !direct && isNewDocument(item.pageUrl, pageUrl)) continue;
    const idx = indexById.get(item.id);
    if (idx !== undefined) {
      const prev = next[idx];
      const referer = item.referer === undefined ? prev.referer : item.referer;
      const noReferer = prev.noReferer || item.noReferer;
      const userAgents = mergeUserAgents(item.userAgents, prev.userAgents);
      const userAgent = userAgents[0] ?? prev.userAgent ?? item.userAgent;
      const sameUas = (userAgents.length === 0 && !prev.userAgents) || (prev.userAgents?.length === userAgents.length && userAgents.every((u, k) => u === prev.userAgents![k]));
      // The native side turns an entry into a stream once a response proves it is a playlist; take its new type.
      const promote = !!item.stream && (!prev.stream ||
        prev.source === 'page' && (item.source === 'stream-sniff' || item.source === 'page' && item.stream !== prev.stream));
      // Confirmation survives later declarations until this row is withdrawn or the document changes.
      const confirm = prev.provisional && !item.provisional;
      // A picture that was only a background is now on the page itself, so it stays when Show all images goes off.
      const shown = isMore(prev) && !isMore(item);
      const playerTitle = usablePlayerTitle(prev.playerTitle) ? prev.playerTitle : item.playerTitle;
      const named = item.declaredName && (!prev.declaredName || item.name !== prev.name);
      const newType = prev.kind === 'other' && prev.ext == null && item.ext != null;
      const explicit = item.explicitDownload && !prev.explicitDownload;
      const installer = item.installer && !prev.installer;
      if (confirm || promote || shown || named || newType || explicit || installer || playerTitle !== prev.playerTitle || !!noReferer !== !!prev.noReferer || referer !== prev.referer || userAgent !== prev.userAgent || !sameUas) {
        const base = promote
          ? { ...prev, url: item.url, kind: item.kind, ext: item.ext, stream: item.stream, size: null, mime: item.mime ?? prev.mime, source: item.source, name: foundStreamItemName(item) }
          : shown
            ? { ...prev, source: item.source, width: item.width ?? prev.width, height: item.height ?? prev.height }
            : prev;
        next[idx] = {
          ...base,
          ...(named ? { declaredName: true, name: foundStreamItemName(item) } : {}),
          ...(newType ? { kind: item.kind, ext: item.ext, mime: item.mime ?? prev.mime } : {}),
          ...(explicit ? { explicitDownload: true, url: item.url } : {}),
          ...(installer ? { installer: true } : {}),
          ...(confirm ? { provisional: false } : {}),
          ...(playerTitle ? { playerTitle } : {}),
          ...(noReferer ? { noReferer } : {}),
          ...(referer !== undefined ? { referer } : {}),
          ...(userAgent !== undefined ? { userAgent } : {}),
          ...(userAgents.length ? { userAgents } : {}),
        };
      }
      continue;
    }
    if (isMore(item) && next.length >= MAX_FOUND) continue;
    indexById.set(item.id, next.length);
    const name = foundStreamItemName(item);
    next.push(name === item.name ? item : { ...item, name });
  }
  let over = next.length - MAX_FOUND;
  if (over <= 0) return next;
  const kept = next.filter((item) => !(over > 0 && isMore(item) && over--));
  return kept.slice(over);
}

const SMALL_MEDIA_BYTES = 1024 * 1024;
const SMALL_IMAGE_BYTES = 50 * 1024;

/** Addresses that name a web page on purpose: their answer being a page says nothing. */
const PAGE_EXT = /^(?:html?|xhtml|php|aspx?|jsp)$/i;

/**
 * Splits out files too small to be what the user wants: video and audio under 1 MB, images under 50 KB. A link whose
 * lookup answered with a web page (`pageOf`) goes too, whatever its kind: it only looked like a file by its address.
 * Unknown sizes, streams, documents and other files always stay shown.
 */
export function splitSmall(
  items: readonly FoundItem[],
  sizeOf: (item: FoundItem) => number | null | undefined = (i) => i.size,
  pageOf: (item: FoundItem) => boolean = () => false,
): { shown: FoundItem[]; hidden: FoundItem[] } {
  const shown: FoundItem[] = [];
  const hidden: FoundItem[] = [];
  for (const item of items) {
    const size = sizeOf(item);
    const known = typeof size === 'number' && Number.isFinite(size) && size > 0;
    const limit = item.kind === 'image' ? SMALL_IMAGE_BYTES : item.kind === 'video' || item.kind === 'audio' ? SMALL_MEDIA_BYTES : 0;
    const page = !item.stream && !PAGE_EXT.test(item.ext ?? '') && pageOf(item);
    (page || (!item.stream && known && size < limit) ? hidden : shown).push(item);
  }
  return { shown, hidden };
}

/**
 * What the Files list shows by default, and so the number the Files button, the found note and the list's title all
 * give. With "Hide small files" on, the files known to be small and the links that turned out to be web pages
 * (splitSmall) are left out; `sizeOf` and `pageOf` should know what the rows already looked up.
 */
export function listedFound(
  items: readonly FoundItem[],
  hideSmall: boolean,
  sizeOf: (item: FoundItem) => number | null | undefined = (i) => i.size,
  pageOf: (item: FoundItem) => boolean = () => false,
): { shown: FoundItem[]; hidden: FoundItem[] } {
  return hideSmall ? splitSmall(items, sizeOf, pageOf) : { shown: items as FoundItem[], hidden: [] };
}

/** Query parameters that only say where a link was shared from: the same file with or without them is one file. */
const SHARE_TRACKING = /^(?:utm_.*|fbclid|gclid|igsh|igshid)$/i;

/** The list key for a file, or for an HLS request whose complete query may be signed. */
export function foundUrlKey(url: string, exactQuery = false): string {
  const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)([^?#]*)(\?[^#]*)?/i.exec(url.trim());
  if (!m) return documentOf(url);
  if (exactQuery) {
    const at = m[2].lastIndexOf('@');
    const userinfo = at >= 0 ? m[2].slice(0, at + 1) : '';
    const host = m[2].slice(at + 1).toLowerCase();
    return `${m[1].toLowerCase()}${userinfo}${host}${m[3] || '/'}${m[4] ?? ''}`;
  }
  const kept = (m[4] ?? '').replace(/^\?/, '').split('&').filter((p) => p && !SHARE_TRACKING.test(p.split('=')[0]));
  return `${m[1].toLowerCase()}${m[2].toLowerCase()}${m[3] || '/'}${kept.length ? `?${kept.join('&')}` : ''}`;
}

/**
 * Lists each request once. Ordinary files may ignore sharing parameters. Stream and download queries stay whole because any field may
 * select or authorize the stream. Fragments do not go in requests.
 */
export function dedupeByUrl(items: readonly FoundItem[]): FoundItem[] {
  const seen = new Set<string>();
  const out: FoundItem[] = [];
  for (const item of items) {
    const path = item.url.split(/[?#]/, 1)[0];
    const encoded = path.lastIndexOf('%') > path.lastIndexOf('/');
    const group = item.stream ?? (item.explicitDownload ? 'download' : encoded ? 'encoded' : 'file');
    const key = `${group}:${foundUrlKey(item.url, group !== 'file')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out.length === items.length ? (items as FoundItem[]) : out;
}

export function isInstaller(item: Pick<FoundItem, 'ext' | 'name'> & { mime?: string | null; installer?: boolean }): boolean {
  if (item.installer) return true;
  if ((item.mime ?? '').split(';')[0].trim().toLowerCase() === 'application/vnd.android.package-archive') return true;
  const nameExt = /\.([A-Za-z0-9]+)$/.exec(item.name)?.[1] ?? '';
  return INSTALLER_EXT.has((item.ext ?? '').toLowerCase()) || INSTALLER_EXT.has(nameExt.toLowerCase());
}

/**
 * The warning before a download: the browser already knows it is an installer, or one of its names (the server's, the
 * one it will be saved under) ends like one.
 */
export function warnsInstaller(known: boolean | null | undefined, names: readonly (string | null | undefined)[]): boolean {
  return known === true || names.some((name) => !!name && isInstaller({ ext: null, name }));
}

export function streamTag(item: Pick<FoundItem, 'stream'>): 'HLS' | 'DASH' | 'Smooth' | null {
  const { stream } = item;
  return stream === 'hls' ? 'HLS' : stream === 'dash' ? 'DASH' : stream === 'smooth' ? 'Smooth' : null;
}

export function hlsParts(url: string): HlsParts | null {
  const m = /^(https?:\/\/[^/?#]+)(\/[^?#]*)?/i.exec(url);
  if (!m) return null;
  const path = m[2] ?? '/';
  return { origin: m[1].toLowerCase(), dir: path.slice(0, path.lastIndexOf('/') + 1), path };
}

export type HlsParts = { origin: string; dir: string; path: string };

/** True when the playlist at `below` lies in or below the folder of the one at `above`. That alone proves nothing. */
export function coversPlaylist(above: HlsParts, below: HlsParts): boolean {
  return above.dir !== '/' && above.origin === below.origin && above.path !== below.path && below.dir.startsWith(above.dir);
}

/** The list after Clear. */
export function clearFound(): FoundItem[] {
  return [];
}

function documentOf(url: string): string {
  const i = url.indexOf('#');
  return i < 0 ? url : url.slice(0, i);
}

/**
 * Matches FoundClassifier.navigationAddress for addresses WebView reports, which are ASCII already. That one also turns
 * the other letters of a typed address into ASCII; this one leaves them.
 */
export function navigationAddress(url: string): string {
  const m = /^(https?):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(url);
  if (!m) return documentOf(url);
  const scheme = m[1].toLowerCase();
  const start = m[2].lastIndexOf('@') + 1;
  const host = m[2].slice(start).toLowerCase();
  if (!host) return documentOf(url);
  const port = scheme === 'https' ? ':443' : ':80';
  const authority = m[2].slice(0, start) + (host.endsWith(port) ? host.slice(0, -port.length) : host);
  return scheme + '://' + authority + (m[3] || '/') + (m[4] ?? '');
}

/**
 * Whether the page moved to another document. A #fragment change is the same document, and so is the gap during a
 * load (an empty address or about:blank), so neither should forget what the user already cleared.
 */
export function isNewDocument(prevUrl: string | null | undefined, nextUrl: string): boolean {
  if (!nextUrl || nextUrl.startsWith('about:')) return false;
  return documentOf(prevUrl ?? '') !== documentOf(nextUrl);
}

/**
 * Gives files found before the page's title arrived (or while it still read as an address) the title of the page they
 * were found on, and renames a stream that was only named after the site. Only an item of this very document is touched, and one that already has a usable title keeps it, so a
 * title never carries over from another page.
 */
export function fillPageTitle(items: readonly FoundItem[], pageUrl: string, title: string | null | undefined): FoundItem[] {
  const usable = usablePageTitle(title, pageUrl);
  if (!usable || !pageUrl) return items as FoundItem[];
  const now = documentOf(pageUrl);
  let changed = false;
  const next = items.map((i) => {
    if (documentOf(i.pageUrl) !== now || usablePageTitle(i.pageTitle, i.pageUrl)) return i;
    changed = true;
    const titled = { ...i, pageTitle: usable };
    // A stream named after the site while its page had no title takes the real title; a real playlist name stays.
    return { ...titled, name: foundStreamItemName(titled) };
  });
  return changed ? next : (items as FoundItem[]);
}

/**
 * The host a stream is served from, for a row whose quality is still unknown: two playlists of one video look the same
 * otherwise. Empty for files and for streams that already show a quality.
 */
export function streamHostLabel(item: Pick<FoundItem, 'stream' | 'url' | 'height'>): string {
  if (!item.stream || item.height) return '';
  return hostOf(item.url).replace(/^www\./, '');
}

/**
 * Keeps only the files found on the document now showing. A new address (a different path or query) is a new
 * document. A changed generation also clears a same-address reload. Within one generation, fragments and blank gaps keep the list.
 */
export function pruneToPage(items: readonly FoundItem[], pageUrl: string, previousId?: string, nextId?: string): FoundItem[] {
  if (previousId && nextId && previousId !== nextId) return [];
  if (!pageUrl || pageUrl.startsWith('about:')) return items as FoundItem[];
  const now = documentOf(pageUrl);
  const kept = items.filter((i) => documentOf(i.pageUrl) === now);
  return kept.length === items.length ? (items as FoundItem[]) : kept;
}

/** "5.2 MB", "~1.2 GB" for an estimate, "\u2014" when the size is not known. Never a made-up number. */
export function foundSizeLabel({ size, estimate = false }: { size?: number | null; estimate?: boolean }): string {
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) return '\u2014';
  return `${estimate ? '~' : ''}${formatBytes(size)}`;
}

/** A file's format: "HLS", "DASH", "MP4", or null. */
export function foundFormat(item: Pick<FoundItem, 'stream' | 'ext' | 'name' | 'kind' | 'mime'>): string | null {
  const tag = streamTag(item);
  if (tag) return tag;
  const videoExt = item.kind === 'video' ? tokenVideoExtension(item.name, item.mime) : null;
  const ext = (videoExt ?? item.ext)?.replace(/^\./, '').trim();
  return ext ? ext.toUpperCase() : null;
}

/** A picture's dimensions, a video's quality ("1080p") when known, else the format. */
export function foundDetail(item: Pick<FoundItem, 'stream' | 'height' | 'ext' | 'name' | 'kind' | 'mime'> & { width?: number | null }): string | null {
  if (item.kind === 'image' && item.width && item.height) return `${item.width} × ${item.height}`;
  if (item.height) return `${item.height}p`;
  return foundFormat(item);
}

const MEDIA_URL_RE = /^(https?):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i;
// A byte range, and what a low-latency HLS player adds to each reload of its playlist. The same as `dropParams` in
// FoundClassifier.kt.
const DROP_RANGE_PARAMS = new Set(['range', 'bytes', '_hls_msn', '_hls_part', '_hls_skip']);

/**
 * Matches `FoundClassifier.normalize`: lowercase scheme and host, strip #fragment and the query params above, keep the
 * others in order. Returns null for non-http(s) URLs.
 */
export function normalizeMediaUrl(url: string): string | null {
  const m = MEDIA_URL_RE.exec(url.trim());
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  const authority = m[2];
  if (!authority) return null;
  const at = authority.lastIndexOf('@');
  const userinfo = at >= 0 ? authority.slice(0, at + 1) : '';
  const hostPort = authority.slice(at + 1).toLowerCase();
  if (!hostPort) return null;
  const path = m[3] || '/';
  const rawQuery = (m[4] ?? '').replace(/^\?/, '');
  const kept = rawQuery
    ? rawQuery.split('&').filter((part) => part.length > 0 && !DROP_RANGE_PARAMS.has(part.split('=')[0].toLowerCase()))
    : [];
  const q = kept.length > 0 ? `?${kept.join('&')}` : '';
  return `${scheme}://${userinfo}${hostPort}${path}${q}`;
}

/** True when `item.url` matches any URL in `playingUrls` after `FoundClassifier.normalize`-equivalent normalization. */
export function isItemPlaying(item: Pick<FoundItem, 'url'>, playingUrls: readonly string[]): boolean {
  if (!playingUrls.length) return false;
  const target = normalizeMediaUrl(item.url);
  if (!target) return false;
  for (const u of playingUrls) {
    if (normalizeMediaUrl(u) === target) return true;
  }
  return false;
}
