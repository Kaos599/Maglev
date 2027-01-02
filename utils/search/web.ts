import { FILE_RULES } from '../../constants/fileRegistry.ts';
import { guardedFetch, isOwnNetworkLink, readCapped, stoppable } from '../guardedFetch.ts';
import { ProviderError, USER_AGENT } from './http.ts';
import { sha256Hex } from './sha256.ts';
import { decodeEntities } from './text.ts';
import type { SearchProvider, SearchResult } from './types.ts';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';

export interface WebSource {
  id: string;
  kind: 'directory' | 'search' | 'website';
  name: string;
  url: string;
  enabled: boolean;
}

const FILE_EXTENSIONS = new Set(FILE_RULES
  .filter(rule => !rule.installer && (rule.saved === 'image' || (rule.anchor && rule.saved !== 'other')))
  .flatMap(rule => rule.extensions));
const UNCLEAR = /[\x00-\x1f\x7f\\\u200b-\u200f\u2028\u2029\ufffd\u202a-\u202e\u2066-\u2069]/;

/** Restrict the placeholder to one query value. No stored credentials, arbitrary parameters or host substitutions. */
export function validWebAddress(kind: WebSource['kind'], raw: string): boolean {
  if (!raw || raw.length > 2048 || UNCLEAR.test(raw) || /[\s#@]/.test(raw)) return false;
  const parts = raw.split('?');
  if (!/^https:\/\/[a-z\d.-]+(?:\/[^{}]*)?$/i.test(parts[0])) return false;
  if (kind === 'directory' ? parts.length !== 1 : parts.length !== 2 || !/^[\w.-]+=\{query\}$/.test(parts[1])) return false;
  try {
    const url = new URL(raw);
    if (url.hostname.length > 253 || url.hostname.split('.').some(label =>
      !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) return false;
    return !isOwnNetworkLink(raw) && !UNCLEAR.test(decodeURIComponent(url.pathname));
  } catch {
    return false;
  }
}

/** A browser shortcut is never eligible for a provider request. */
export function readsWebFiles(source: WebSource): boolean {
  return source.kind !== 'website';
}

export interface WebsiteSearchTarget {
  id: string;
  name: string;
  host: string;
  template: string;
  destination: 'browser' | 'youtube';
}

export interface WebsiteSearchAction {
  kind: 'page';
  destination: WebsiteSearchTarget['destination'];
  url: string;
}

/** Populate the destination picker from saved preferences without opening any site. */
export function websiteSearchTargets(sources: readonly WebSource[]): WebsiteSearchTarget[] {
  return [
    ...sources.filter(s => s.enabled && s.kind === 'website' && validWebAddress(s.kind, s.url)).map(s => ({
      id: s.id, name: s.name, host: new URL(s.url).host, template: s.url, destination: 'browser' as const,
    })),
    { id: 'youtube', name: 'YouTube', host: 'www.youtube.com',
      template: 'https://www.youtube.com/results?search_query={query}', destination: 'youtube' },
  ];
}

/** Resolve the page action when the user selects a destination. */
export function websiteSearchAction(target: WebsiteSearchTarget, query: string): WebsiteSearchAction | null {
  const term = query.trim();
  if (!term || !validWebAddress('website', target.template)) return null;
  try {
    const url = new URL(target.template.replace('{query}', encodeURIComponent(term))).href;
    return { kind: 'page', destination: target.destination, url };
  } catch {
    return null;
  }
}

/** Consume each full value, including a tooltip containing something that looks like another attribute. */
function firstHref(attributes: string): string | undefined {
  const attr = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const match of attributes.matchAll(attr)) {
    if (match[1].toLowerCase() === 'href') return decodeEntities(match[2] ?? match[3] ?? match[4] ?? '').trim();
  }
  return undefined;
}

/** The first active base applies even to links earlier on the page. Never take it as permission to change host. */
function fileLinks(html: string, page: string): { base: string; links: string[] } {
  const tags = /<(\/?)([a-z][\w:-]*)(?=[\s/>])((?:[^<>"']|"[^"]*"|'[^']*')*)>/iy;
  const links: string[] = [];
  let depth = 0;
  let cursor = 0;
  let base: string | undefined;
  const invalid = { base: page, links: [] };
  while (cursor < html.length) {
    const start = html.indexOf('<', cursor);
    if (start < 0) break;
    if (html.startsWith('<!--', start)) {
      const end = html.indexOf('-->', start + 4);
      if (end < 0) break;
      cursor = end + 3;
      continue;
    }
    cursor = start + 1;
    if (!/[a-z/]/i.test(html[cursor])) continue;
    tags.lastIndex = start;
    const tag = tags.exec(html);
    if (!tag) return invalid;
    cursor = tags.lastIndex;
    const name = tag[2].toLowerCase();
    if (name === 'template') {
      depth = tag[1] ? Math.max(0, depth - 1) : depth + 1;
    } else if (tag[1]) {
      continue;
    } else if (['script', 'style', 'textarea', 'title', 'iframe', 'noscript', 'xmp'].includes(name)) {
      const close = new RegExp('</' + name + '\\s*>', 'gi');
      close.lastIndex = cursor;
      if (!close.exec(html)) break;
      cursor = close.lastIndex;
    } else if (!depth && name === 'base' && base === undefined) {
      const href = firstHref(tag[3]);
      if (href === undefined) continue;
      try {
        if (href.length > 2048 || UNCLEAR.test(href)) return invalid;
        base = new URL(href, page).href;
      } catch {
        return invalid;
      }
    } else if (!depth && name === 'a' && links.length < 5000 && tag[0].length <= 4096) {
      const href = firstHref(tag[3]);
      if (href && !href.startsWith('#')) links.push(href);
    }
  }
  return { base: base ?? page, links };
}

/** Only same-site files with a recognizable filename. The link label cannot disguise the file type. */
function parseFiles(html: string, page: string, source: WebSource, query: string, limit: number): SearchResult[] {
  const host = new URL(page).host;
  const { base, links } = fileLinks(html, page);
  const rows: SearchResult[] = [];
  const seen = new Set<string>();
  const words = query ? [...new Set(query.toLowerCase().split(/\s+/))] : [];
  if (words.length > 64) return [];
  for (const href of links) {
    if (rows.length >= limit) break;
    if (UNCLEAR.test(href) || href.length > 2048) continue;
    try {
      const link = new URL(href, base);
      if (link.protocol !== 'https:' || link.host !== host || link.username || link.password || link.search) continue;
      const name = decodeURIComponent(link.pathname.slice(link.pathname.lastIndexOf('/') + 1));
      if (name.length > 255 || name.includes('/') || UNCLEAR.test(name)) continue;
      const lower = name.toLowerCase();
      const dot = lower.lastIndexOf('.');
      if (dot < 1 || !FILE_EXTENSIONS.has(lower.slice(dot + 1))) continue;
      if (!words.every(word => lower.includes(word))) continue;
      const directUrl = 'https://' + link.host + link.pathname;
      if (seen.has(directUrl)) continue;
      seen.add(directUrl);
      rows.push({ name, providerId: source.id, directUrl, magnet: '', infoHash: source.id + ':' + sha256Hex(directUrl), category: 'other' });
    } catch {
      // One malformed link must not hide later files.
    }
  }
  return rows;
}

/** Use Expo's manual redirect transport. A search term must never travel to a second address. */
async function webPage(url: string, signal: AbortSignal): Promise<string> {
  const request = stoppable(signal);
  try {
    const res = await guardedFetch(url, {
      signal: request.signal,
      headers: { Accept: 'text/html, application/xhtml+xml', 'User-Agent': USER_AGENT },
      credentials: 'omit',
      beforeRequest: async hop => {
        if (hop !== 0) throw new ProviderError('blocked', discoveryCopy.webSources.redirected);
      },
    });
    if (!res.ok || res.redirected || (res.url && res.url !== url)) throw new ProviderError('http', discoveryCopy.webSources.checkSourceAddress);
    if (!/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(res.headers.get('content-type') ?? '')) {
      throw new ProviderError('parse', discoveryCopy.webSources.notAFileList);
    }
    const bytes = await readCapped(res, 1024 * 1024, request.stop);
    if (!bytes) throw new ProviderError('parse', discoveryCopy.webSources.pageTooLarge);
    return new TextDecoder().decode(bytes);
  } catch (error) {
    request.stop();
    if (error instanceof ProviderError) throw error;
    throw new ProviderError('network', discoveryCopy.webSources.loadFailed);
  }
}

/** Only Search supplies these providers. Ignore any mirror a separate source list might specify. */
export function createWebProvider(source: WebSource): SearchProvider {
  return webProvider(source, source.kind === 'directory');
}

/** A generic logo link alone cannot confirm the sample query worked. */
export function createWebProbe(source: WebSource): SearchProvider {
  return webProvider(source, true);
}

function webProvider(source: WebSource, matchFilename: boolean): SearchProvider {
  if (!readsWebFiles(source) || !validWebAddress(source.kind, source.url)) throw new ProviderError('parse', discoveryCopy.webSources.checkAddress);
  const homepage = 'https://' + new URL(source.url).host;
  return {
    id: source.id, name: source.name, abbr: source.kind === 'directory' ? 'FD' : 'WS',
    webRequestKey: new URL(source.url).href,
    homepage, mirrors: [homepage], categories: ['other'], nsfw: false, enabledByDefault: false, method: 'html', canPage: false,
    async search(query, category, page, ctx) {
      const term = query.trim();
      if (!term || page !== 1 || (category !== 'all' && category !== 'other')) return [];
      const url = new URL(source.url.replace('{query}', encodeURIComponent(term))).href;
      const body = await webPage(url, ctx.signal);
      return parseFiles(body, url, source, matchFilename ? term : '', ctx.limit);
    },
  };
}
