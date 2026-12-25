/**
 * Batch download from the found-files tray. Pure: no React, no native modules.
 * Select all never takes a stream (it needs its quality sheet) or an installer (it needs a warning). The user
 * can still tick an installer by hand; the batch sheet then shows the installer warning. A stream cannot be ticked.
 */
import type { FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';
import { fileKind } from '../../utils/fileKind.ts';
import { createHostRests } from '../../utils/foundSize.ts';
import { hostOf } from '../../utils/ownNetwork.ts';
import { KNOWN_EXT } from '../../utils/assistant/releaseName.ts';
import { foundMediaType, isSameUrl, mediaName, preferredFoundFileName, SCRIPT_EXTS } from './defaultName.ts';
import { isInstaller, warnsInstaller } from './foundFilter.ts';

/** Files being checked and added at once. The rest of a batch waits, and then waits its turn in the engine's queue. */
const CONCURRENCY = 3;
/** The first break a server gets that answers "too many requests". The next one in a row is twice as long. */
const BUSY_MS = 20_000;

/** True for a plain file: not a stream and not an installer. Only these are picked by Select all. */
export function isBatchable(item: Pick<FoundItem, 'stream' | 'ext' | 'name'>): boolean {
  return !item.stream && !isInstaller(item);
}

/** True when a row can be ticked. Streams cannot: they are saved one at a time from their own sheet. */
export function canSelect(item: Pick<FoundItem, 'stream'>): boolean {
  return !item.stream;
}

/**
 * Ids after Select all: what is ticked already, then the batchable rows in list order. `skip` leaves out rows the list
 * knows more about (already in Transfers, say). There is no limit of its own: a page lists 500 files at most.
 */
export function selectAllIds(items: readonly FoundItem[], picked: ReadonlySet<string> = new Set(), skip: (item: FoundItem) => boolean = () => false): string[] {
  const ids = new Set(picked);
  for (const item of items) if (isBatchable(item) && !skip(item)) ids.add(item.id);
  return [...ids];
}

/** True when Select all has nothing left to add. */
export function allSelected(selected: ReadonlySet<string>, items: readonly FoundItem[], skip?: (item: FoundItem) => boolean): boolean {
  return selected.size > 0 && selectAllIds(items, selected, skip).length === selected.size;
}

/** Ticks or unticks one id. Returns a new set. */
export function toggleSelected(selected: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(selected);
  if (!next.delete(id)) next.add(id);
  return next;
}

export interface BatchTotals {
  knownBytes: number;
  knownCount: number;
  unknownCount: number;
}

/** Sums the sizes that are known. An unknown size is counted as unknown and adds nothing. */
export function batchTotals(items: readonly FoundItem[], sizeOf: (item: FoundItem) => number | null | undefined): BatchTotals {
  let knownBytes = 0;
  let knownCount = 0;
  let unknownCount = 0;
  for (const item of items) {
    const n = sizeOf(item);
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) {
      knownBytes += n;
      knownCount++;
    } else unknownCount++;
  }
  return { knownBytes, knownCount, unknownCount };
}

/** `httpStatus` is what the server answered the check with, when it was that. */
export type StartOutcome = { ok: true } | { ok: false; code?: string; debugMessage?: string; httpStatus?: number | null };

/** Answers that ask for a break and say nothing about the file, which is tried again later. */
const isBusy = (httpStatus: number | null | undefined): boolean => httpStatus === 429 || httpStatus === 503;

export interface BatchResult {
  added: number;
  /** Already in Transfers (the engine said DUPLICATE). Not a failure. */
  duplicate: number;
  /** In list order, for Retry. */
  failed: FoundItem[];
  /** The chosen folder can't be written: trying again into it would fail the same way. */
  folderRefused: boolean;
}

/** How a batch waits for a busy server. Passed in by the checks, which don't wait for real. */
export interface BatchPace {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Starts each item through `startOne` (the single-download path), a few at a time. One failing item, or a throw,
 * never stops the others, and every item ends up in the result. A server that asks for a break gets one, while the
 * files of other servers go on; the files of one that only refuses fail without asking it for each. A folder that
 * can't be written ends the batch, because every other file goes to the same one.
 */
export async function runBatch(list: readonly FoundItem[], startOne: (item: FoundItem) => Promise<StartOutcome>, pace: BatchPace = {}): Promise<BatchResult> {
  const { now, sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)) } = pace;
  const rests = createHostRests(now);
  const outcomes: ('added' | 'duplicate' | 'failed')[] = new Array(list.length).fill('failed');
  const queue = list.map((_, i) => i);
  let folderRefused = false;
  const worker = async () => {
    while (queue.length > 0 && !folderRefused) {
      const at = queue.findIndex((i) => rests.left(list[i].url) === 0);
      if (at < 0) {
        await sleep(Math.min(...queue.map((i) => rests.left(list[i].url))));
        continue;
      }
      const [i] = queue.splice(at, 1);
      const { url } = list[i];
      if (rests.gaveUp(url)) continue;
      try {
        const res = await startOne(list[i]);
        if (!res.ok && isBusy(res.httpStatus)) {
          rests.rest(url, BUSY_MS);
          queue.unshift(i);
          continue;
        }
        rests.answered(url);
        outcomes[i] = res.ok ? 'added' : res.code === 'DUPLICATE' ? 'duplicate' : 'failed';
        if (!res.ok && (res.code === 'PERMISSION' || res.code === 'STORAGE_UNAVAILABLE')) folderRefused = true;
      } catch {
        // Counted as failed. The others go on.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, list.length) }, worker));
  return {
    added: outcomes.filter((o) => o === 'added').length,
    duplicate: outcomes.filter((o) => o === 'duplicate').length,
    failed: list.filter((_, i) => outcomes[i] === 'failed'),
    folderRefused,
  };
}

/** What the check before saving says about a file. */
export interface ServerFile {
  name?: string | null;
  contentType?: string | null;
}

/**
 * The name a file of a batch gets when it was not renamed: the server's, or the page's title when
 * `nameFilesAfterPage` is on and the server's name says nothing. Before the server has answered (`server` null) the
 * name the browser found stands in for it.
 */
export function defaultBatchName(
  item: Pick<FoundItem, 'name' | 'stream' | 'pageUrl' | 'pageTitle' | 'mime' | 'kind'>,
  page: { url?: string; title?: string } | null | undefined,
  nameFilesAfterPage: boolean,
  sanitize: (raw: string) => string,
  server?: ServerFile | null,
): string {
  const original = server?.name || item.name;
  const found = mediaName(original, server?.contentType);
  if (!nameFilesAfterPage || item.stream) return found;
  const pageUrl = item.pageUrl || page?.url || '';
  const name = preferredFoundFileName({
    pageTitle: item.pageTitle || (item.pageUrl && isSameUrl(item.pageUrl, page?.url) ? page?.title ?? '' : ''),
    itemName: item.name,
    probeName: server?.name,
    pageUrl,
    mime: foundMediaType(server?.contentType, item.mime),
    video: item.kind === 'video',
    titleFirst: true,
  });
  return name && name !== original ? mediaName(sanitize(name), server?.contentType) : found;
}

/** The name one row is saved under, for the sheet to show and the queue to send: a rename wins over the default. */
export function savedBatchName(
  item: Parameters<typeof defaultBatchName>[0] & Pick<FoundItem, 'id'>,
  server: ServerFile | null | undefined,
  customNames: Record<string, string> | undefined,
  page: Parameters<typeof defaultBatchName>[1],
  nameFilesAfterPage: boolean,
  sanitize: (raw: string) => string,
): string {
  const fallback = defaultBatchName(item, page, nameFilesAfterPage, sanitize, server);
  // Cleaned the way it is stored, so the row shows the name the file will get.
  return resolveBatchName(item, customNames, fallback, sanitize) ?? sanitize(fallback);
}

/**
 * What the sheet showed for each row, for the queue to save it under. A row nobody named that shows no known ending
 * ("get") is left out: the engine names it once it knows what the file is.
 */
export function namesToSend<I extends Pick<FoundItem, 'id'>>(
  items: readonly I[],
  typed: Record<string, string>,
  shown: (item: I) => string,
): Record<string, string> {
  const names: Record<string, string> = {};
  for (const item of items) {
    const name = shown(item);
    if (hasRealFileName(typed[item.id]?.trim() ?? '') || hasKnownEnding(name)) names[item.id] = name;
  }
  return names;
}

/**
 * The name the queue saves a file under. `names` holds what the sheet showed (`namesToSend`): one that already ends
 * in a type is final, whatever the server says now. A typed one with no ending still takes the server's.
 */
export function queuedBatchName(
  item: Parameters<typeof savedBatchName>[0],
  server: ServerFile,
  names: Record<string, string> | undefined,
  page: Parameters<typeof defaultBatchName>[1],
  nameFilesAfterPage: boolean,
  sanitize: (raw: string) => string,
): string {
  const shown = names?.[item.id];
  if (shown && looksLikeEnding(shown)) return sanitize(shown);
  return savedBatchName(item, server, names, page, nameFilesAfterPage, sanitize);
}

/** How `startFound` names one file of a batch: after its check, and when that check only times out. */
export function queueNaming(
  item: FoundItem,
  names: Record<string, string>,
  page: Parameters<typeof defaultBatchName>[1],
  nameFilesAfterPage: boolean,
  sanitize: (raw: string) => string,
): { suggest: (probe: { name: string; contentType?: string | null }) => string | undefined; ifSlow?: { name?: string } } {
  return {
    suggest: (probe) => {
      const name = queuedBatchName(item, probe, names, page, nameFilesAfterPage, sanitize);
      // The server's own name is sent only when the sheet showed it: the server may give the download another one.
      return names[item.id] || name !== probe.name ? name : undefined;
    },
    ifSlow: typeUnknown(item, item.name) ? undefined : { name: names[item.id] },
  };
}

/** One address on the network: `address` is its host and port, `name` what the person is shown for it. */
export interface LocalDevice {
  address: string;
  name: string;
}

/** The host and port a link leads to. The port is part of the name unless it is the usual one for the link. */
function deviceOf(url: string): LocalDevice | null {
  // Read the way the engine's URL parser does: tabs and line breaks are dropped, a backslash ends the host, and
  // everything up to the last @ is a sign-in name, so the host shown is the one that would be contacted.
  const link = /^(https?):\/\/([^/?#\\]+)/i.exec(url.replace(/[\t\n\r]/g, '').trim());
  const host = /^(\[[^\]]+\]|[^:]+)(?::(\d*))?$/.exec(link ? link[2].slice(link[2].lastIndexOf('@') + 1).toLowerCase() : '');
  if (!link || !host) return null;
  const usual = link[1].toLowerCase() === 'https' ? 443 : 80;
  const port = Number(host[2] || usual);
  const address = `${host[1]}:${port}`;
  return { address, name: port === usual ? host[1] : address };
}

/**
 * runBatch for files that may sit on devices on the user's network. Only files on an address in `allowed`, the ones the
 * user tapped to allow for this batch, are started with that permission. `deviceToAllow` is the one to ask about next.
 * `refused` is each refused file's link with its device, for the Files list.
 */
export async function runAllowingDevice(
  items: readonly FoundItem[],
  allowed: readonly string[],
  start: (item: FoundItem, allowLan: boolean) => Promise<StartOutcome>,
  pace?: BatchPace,
): Promise<BatchResult & { deviceToAllow: LocalDevice | null; refused: Record<string, string> }> {
  const lan = new Set<string>();
  const result = await runBatch(items, async (item) => {
    const device = deviceOf(item.url);
    const res = await start(item, !!device && allowed.includes(device.address));
    if (!res.ok && res.code === 'LAN_ADDRESS') lan.add(item.id);
    return res;
  }, pace);
  const refused: Record<string, string> = {};
  const devices: LocalDevice[] = [];
  for (const item of result.failed) {
    const device = lan.has(item.id) ? deviceOf(item.url) : null;
    if (!device) continue;
    refused[item.url] = device.name;
    devices.push(device);
  }
  // An allowed device can be refused again when its name now leads to another address. It is asked about last.
  const next = devices.find((d) => !allowed.includes(d.address)) ?? devices[0] ?? null;
  // A second port of a device already allowed is shown with its port, or the same question would seem to come twice.
  const hostPart = (address: string) => address.slice(0, address.lastIndexOf(':'));
  const again = !!next && allowed.some((a) => a !== next.address && hostPart(a) === hostPart(next.address));
  return { ...result, refused, deviceToAllow: next && again ? { ...next, name: next.address } : next };
}

/** The refused files the Files list explains, after a batch tried `items`: what was noted for those is replaced. */
export function noteRefused(
  before: Readonly<Record<string, string>> | undefined,
  items: readonly Pick<FoundItem, 'url'>[],
  refused: Readonly<Record<string, string>>,
): Record<string, string> {
  const next = { ...before };
  for (const item of items) delete next[item.url];
  return { ...next, ...refused };
}

export type PinnedReason = 'folder' | 'space' | 'checking' | 'installer' | 'unchecked' | 'mobile';

/**
 * The one thing the batch sheet says next to Start, where it can't scroll away: what blocks it first, then what the
 * person should know before tapping it. The rest stays in the scrolling list, so the list keeps its room.
 */
export function pinnedReason(s: { blocked: boolean; doesntFit: boolean; held: boolean; installers: boolean; unchecked: number; mobile: boolean }): PinnedReason | null {
  if (s.blocked) return 'folder';
  if (s.doesntFit) return 'space';
  if (s.held) return 'checking';
  if (s.installers) return 'installer';
  if (s.unchecked > 0) return 'unchecked';
  return s.mobile ? 'mobile' : null;
}

/** Files of a big batch whose names the sheet asks the server for. The others keep the name the page gave them. */
const NAMES_TO_ASK = 25;

/**
 * The files the batch sheet asks the server about: first those Start waits for, because only the server knows whether
 * they are apps, then a few more for their names. Every file is checked once again when it is added, so asking about
 * all of a big batch here would double the requests.
 */
export function filesToAsk(items: readonly FoundItem[]): FoundItem[] {
  const unknown = items.filter((i) => typeUnknown(i, i.name));
  const rest = items.filter((i) => !typeUnknown(i, i.name));
  return [...unknown, ...rest.slice(0, NAMES_TO_ASK)];
}

/**
 * Whether ticked files can go straight to the queue. An app needs its warning read, and a file nobody knows the type
 * of may be one, so those open the batch sheet, which shows the warning and asks the server.
 */
export function needsBatchSheet(items: readonly FoundItem[], nameOf: (item: FoundItem) => string): boolean {
  return items.some((i) => warnsInstaller(isInstaller(i), [i.name, nameOf(i)]) || typeUnknown(i, nameOf(i)));
}

/** The longest the whole sheet holds Start for the server's answers, counted from opening. */
export const CHECK_LIMIT_MS = 4000;

/** True when nothing the page scan saw says what a file is, so only the server can tell whether it is an app. */
export function typeUnknown(item: Pick<FoundItem, 'kind' | 'mime' | 'url' | 'name' | 'ext'>, name: string): boolean {
  if (item.kind !== 'other' || isInstaller(item)) return false;
  const type = (item.mime ?? '').split(';')[0].trim().toLowerCase();
  if (type && type !== 'application/octet-stream') return false;
  const names = [name, item.url.split(/[?#]/)[0]];
  // `.bin` is what a server calls a file it knows nothing about.
  return names.some((n) => /\.bin$/i.test(n)) || !names.some(hasKnownEnding);
}

/**
 * Whether Start waits, and how many files of unknown type got no answer. A failed check counts at once, a slow one once
 * the limit has passed.
 */
export function batchGate<I extends Parameters<typeof typeUnknown>[0] & Pick<FoundItem, 'id'>>(
  items: readonly I[],
  nameOf: (item: I) => string,
  answers: Record<string, ServerFile | null>,
  waitedMs: number,
): { held: boolean; unchecked: number } {
  const unknown = items.filter((i) => typeUnknown(i, nameOf(i)));
  const waiting = unknown.filter((i) => answers[i.id] === undefined).length;
  const failed = unknown.filter((i) => answers[i.id] === null).length;
  const over = waitedMs >= CHECK_LIMIT_MS;
  return { held: !over && waiting > 0, unchecked: failed + (over ? waiting : 0) };
}

/**
 * Asks the server about each file of the batch sheet, a few at a time. Each file is answered once, with null when the
 * check failed. Nothing more is requested or answered once `live` turns false (the sheet closed or the batch started).
 * A server that asks for a break is not asked about its other files: Start would only find it busier.
 */
export async function askServer<H>(
  items: readonly FoundItem[],
  headersFor: (item: FoundItem) => Promise<H>,
  probe: (url: string, options: { headers: H }) => Promise<{ ok: boolean; name?: string; contentType?: string | null; httpStatus?: number | null }>,
  live: () => boolean,
  answer: (id: string, file: ServerFile | null) => void,
): Promise<void> {
  const busy = new Set<string>();
  await runBatch(items, async (item) => {
    let file: ServerFile | null = null;
    try {
      if (!live()) return { ok: true };
      if (busy.has(hostOf(item.url))) {
        answer(item.id, null);
        return { ok: true };
      }
      const headers = await headersFor(item);
      if (!live()) return { ok: true };
      const res = await probe(item.url, { headers });
      if (res.ok) file = { name: res.name, contentType: res.contentType };
      else if (isBusy(res.httpStatus)) busy.add(hostOf(item.url));
    } catch {
      // Answered with nothing: the queue checks again and reports what is wrong.
    }
    if (live()) answer(item.id, file);
    return { ok: true };
  });
}

const RESERVED_OR_INVISIBLE = /[\u0000-\u001f\u007f:*?"<>|\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;
const COMPOUND_EXT = /^(.+?)(\.tar\.(?:gz|bz2|xz|zst|lz|lz4)|\.part\d+\.rar|\.user\.js)$/i;

/** Extracts the file extension (including dot), respecting compound extensions and long extensions. */
function fileExtension(name: string): string {
  const trimmed = name.trim();
  const compound = COMPOUND_EXT.exec(trimmed);
  if (compound) return compound[2];
  const i = trimmed.lastIndexOf('.');
  if (i <= 0 || i >= trimmed.length - 1 || /\s/.test(trimmed.slice(i))) return '';
  return trimmed.slice(i);
}

// Endings a rename may type that release names don't carry: many are also words in a title, so they stay out of the
// shared table the release parser reads.
const RENAME_EXT = new Set([
  ...KNOWN_EXT,
  // Documents, data and web pages
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'epub', 'mobi', 'azw3', 'md', 'cbz', 'cbr',
  'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'sql', 'db', 'html', 'htm', 'css',
  // Images and archives
  'gif', 'webp', 'bmp', 'heic', 'svg', 'avif', 'tif', 'tiff', 'ico', 'psd', 'zst', 'lz', 'lz4', 'tbz2',
  // Model weights and other data blobs
  'safetensors', 'gguf', 'ggml', 'onnx', 'ckpt', 'pt', 'pth', 'h5', 'tflite', 'bin',
]);

/** True when a typed name ends in a file type the app knows. "Show.S01E02", "v1.2" and "example.com" do not. */
function hasKnownEnding(name: string): boolean {
  const last = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase();
  // ".com" is far more often a web address in a title than a program.
  if (!last || last === 'com') return false;
  return COMPOUND_EXT.test(name) || fileKind(name) !== 'other' || isInstaller({ ext: null, name }) || RENAME_EXT.has(last);
}

// Endings of a name that say nothing about its type: episodes, versions, picture sizes and codecs.
const NOT_A_TYPE = /^(?:s\d+(?:e\d+)?|e\d+|ep\d+|v\d+|\d{3,4}[pi]|\d+k|x26[45]|h26[45]|hevc)$/i;

/** True when a name ends in something that can be a file type, known to the app or not. */
function looksLikeEnding(name: string): boolean {
  const last = /\.([A-Za-z0-9]+)$/.exec(name)?.[1];
  return !!last && /[A-Za-z]/.test(last) && !NOT_A_TYPE.test(last);
}

// Draw nothing on screen: format and control characters, every kind of space, and the fillers that are blank glyphs.
const UNSEEN = '\\p{Cf}\\p{Cc}\\s\\u{34f}\\u{115f}\\u{1160}\\u{17b4}\\u{17b5}\\u{180b}-\\u{180f}\\u{2800}\\u{3164}\\u{ffa0}';
const UNSEEN_ALL = new RegExp(`[${UNSEEN}\\u{fe00}-\\u{fe0f}]`, 'gu');
const EDGES = new RegExp(`^[${UNSEEN}.]+|[${UNSEEN}.]+$`, 'gu');

/** True when a custom name still has real characters after stripping path prefixes, reserved/invisible chars, and edge dots/spaces. */
function hasRealFileName(raw: string): boolean {
  const last = raw.split(/[/\\]/).pop() ?? '';
  const stripped = last.replace(RESERVED_OR_INVISIBLE, '').replace(UNSEEN_ALL, '').replace(/^\.+|\.+$/g, '');
  return stripped.length > 0;
}

/**
 * Resolves the filename to pass to `startFound` for a batch item. A valid user-entered name overrides the
 * default (sanitized). The original extension is kept unless the user typed a known one, or typed any likely one over a
 * server ending that says nothing (`.php`, `.bin`). Empty, dot-only, traversal-only,
 * or reserved/invisible-only inputs fall back to `defaultName` (returning `undefined` when it matches `item.name`).
 */
export function resolveBatchName(
  item: Pick<FoundItem, 'id' | 'name'>,
  customNames: Record<string, string> | undefined,
  defaultName: string,
  sanitize: (raw: string) => string,
): string | undefined {
  const raw = customNames?.[item.id]?.trim();
  if (raw && hasRealFileName(raw)) {
    const cleaned = sanitize(raw).replace(EDGES, '');
    if (cleaned && cleaned !== '.' && cleaned !== '..') {
      const fallbackExt = fileExtension(defaultName) || fileExtension(item.name);
      // "Track.Md" over a song is a title with a word after a dot, not a wish for a Markdown file.
      const media = ['video', 'audio', 'image'].includes(fileKind(fallbackExt));
      const word = media && /\.[A-Z][a-z]+$/.test(cleaned) && fileKind(cleaned) !== fileKind(fallbackExt) && !isInstaller({ ext: null, name: cleaned });
      if (!fallbackExt || cleaned.toLowerCase().endsWith(fallbackExt.toLowerCase()) || (!word && hasKnownEnding(cleaned))) return cleaned;
      // A script's ending is never the file's type, so it is never added.
      const script = SCRIPT_EXTS.has(fallbackExt.slice(1).toLowerCase());
      if (script || (fallbackExt.toLowerCase() === '.bin' && looksLikeEnding(cleaned))) return cleaned;
      return `${cleaned}${fallbackExt}`;
    }
  }
  return defaultName && defaultName !== item.name ? defaultName : undefined;
}
