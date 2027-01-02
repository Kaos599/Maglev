/**
 * The Files list's rules: types, order, filters, search, Select all, late sizes and which sizes to look up.
 * Pure: no React, no native modules.
 */
import { SUBTITLE_EXT, ARCHIVE_EXT } from '../../constants/fileRegistry.ts';
import type { FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';
import { foundTray } from '../../constants/copy.ts';
import { joinList, joinOr } from '../../constants/joinedListCopy.ts';
import { hasSizeFilter, sizeLabel, type SizeFilter } from '../search/sizeRange.ts';
import { stableOrder } from '../search/stableOrder.ts';
import { formatBytes } from '../../constants/format.ts';
import { batchTotals, selectAllIds } from './foundBatch.ts';
import { foundFormat, isInstaller, MAX_FOUND } from './foundFilter.ts';

export type FileType = 'video' | 'audio' | 'image' | 'subtitle' | 'document' | 'archive' | 'app' | 'other';
export const TYPE_ORDER: readonly FileType[] = ['video', 'audio', 'image', 'subtitle', 'document', 'archive', 'app', 'other'];

const SUBTITLE_MIME = new Set(['text/vtt', 'application/ttml+xml', 'application/dfxp+xml', 'application/x-subrip', 'text/srt', 'text/x-ssa', 'text/x-ass']);
const ARCHIVE_MIME = new Set([
  'application/zip', 'application/x-zip-compressed', 'application/x-rar-compressed', 'application/vnd.rar', 'application/x-7z-compressed',
  'application/x-tar', 'application/gzip', 'application/x-gzip', 'application/x-bzip2', 'application/x-xz', 'application/zstd',
]);

type Typed = Pick<FoundItem, 'kind' | 'ext' | 'name' | 'mime'>;
// A file that changes is a new object, so its type is read once however often the list is sorted and counted.
const typeCache = new WeakMap<Typed, FileType>();

/** By extension and MIME type first: a subtitle is not a document, and an app is what the installer warning says. */
export function fileTypeOf(item: Typed): FileType {
  let type = typeCache.get(item);
  if (!type) typeCache.set(item, (type = readType(item)));
  return type;
}

function readType(item: Typed): FileType {
  if (isInstaller(item)) return 'app';
  const ext = (item.ext ?? /\.([A-Za-z0-9]+)$/.exec(item.name)?.[1] ?? '').replace(/^\./, '').toLowerCase();
  const mime = (item.mime ?? '').split(';')[0].trim().toLowerCase();
  if (SUBTITLE_EXT.has(ext) || SUBTITLE_MIME.has(mime)) return 'subtitle';
  if (ARCHIVE_EXT.has(ext) || ARCHIVE_MIME.has(mime)) return 'archive';
  return item.kind;
}

/** "found" is the order the files were found in. The scan knows no places on the page: requests and links arrive mixed. */
export type FileSort = 'largest' | 'newest' | 'name' | 'found';

type SizeOf = (item: FoundItem) => number | null | undefined;

/** How far the size lookup of a file is: over (with or without a size), still to answer, or not planned. */
export type Lookup = 'done' | 'asking' | 'later';
type LookupOf = (item: FoundItem) => Lookup;

/** Places under "Largest", first to last, before `sortFiles` moves the unknown videos below the largest known one. */
const PLACE = { unknownVideo: 0, known: 1, asking: 2, later: 3, unknown: 4 } as const;

/**
 * `items` in the order they were found. Largest: known sizes first, then the files whose size is on its way in page
 * order, then the other files. Streams without a size and videos whose size nobody would tell, or nobody will ask for
 * (on mobile data), go right after the largest known video, and first when there is none: the video wanted is often one
 * of them, but not knowing a size is no reason to beat a video that is known to be large. "On its way" is not
 * "unknown": put that high, those files would push the measured ones off the screen while the answers come in. Ties:
 * newest found first.
 */
export function sortFiles(items: readonly FoundItem[], sort: FileSort, sizeOf: SizeOf, nameOf: (item: FoundItem) => string, lookup: LookupOf = () => 'done'): FoundItem[] {
  if (sort === 'found') return [...items];
  const isVideo = (item: FoundItem): boolean => !!item.stream || item.kind === 'video';
  const placeOf = (item: FoundItem, size: number): number => {
    if (size > 0) return PLACE.known;
    const state = lookup(item);
    if (item.stream || (item.kind === 'video' && state !== 'asking')) return PLACE.unknownVideo;
    return state === 'asking' ? PLACE.asking : state === 'later' ? PLACE.later : PLACE.unknown;
  };
  const rows = items.map((item, index) => {
    const size = sizeOf(item) ?? 0;
    return { item, index, size, place: sort === 'largest' ? placeOf(item, size) : 0, name: sort === 'name' ? nameOf(item) : '' };
  });
  rows.sort((a, b) => {
    if (sort === 'largest' && a.place === b.place && a.place >= PLACE.asking && a.place <= PLACE.later) return a.index - b.index;
    const by = sort === 'largest' ? a.place - b.place || b.size - a.size : sort === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : 0;
    return by || b.index - a.index;
  });
  if (sort === 'largest') {
    const unknown = rows.filter((r) => r.place === PLACE.unknownVideo).length;
    const main = rows.findIndex((r) => r.place === PLACE.known && isVideo(r.item));
    if (main > 0) rows.splice(main + 1 - unknown, 0, ...rows.splice(0, unknown));
  }
  return rows.map((r) => r.item);
}

export interface FileFilters {
  /** The type chips that are on. None means all. */
  types: ReadonlySet<FileType>;
  size: SizeFilter;
  /** Only matters while a size limit is set. */
  unknownSize: boolean;
  formats: ReadonlySet<string>;
  hideInTransfers: boolean;
  query: string;
}

export const NO_FILTERS: FileFilters = { types: new Set(), size: {}, unknownSize: true, formats: new Set(), hideInTransfers: false, query: '' };

export interface FilterContext {
  sizeOf: SizeOf;
  /** The name the row shows. Search matches it and the file's own name. */
  nameOf: (item: FoundItem) => string;
  inTransfers: (item: FoundItem) => boolean;
  /** Left out: every lookup is over. */
  lookup?: LookupOf;
}

/** Lower case with the accents taken off. */
const fold = (s: string): string => s.normalize('NFD').replace(/[\u{300}-\u{36f}]/gu, '').toLowerCase();

/** Whether the row fits the size limit. Alone, because a listed row whose size arrives late stays and is marked. */
export function fitsSize(item: FoundItem, f: Pick<FileFilters, 'size' | 'unknownSize'>, sizeOf: SizeOf): boolean {
  if (!hasSizeFilter(f.size)) return true;
  const size = sizeOf(item);
  if (!size || size <= 0) return f.unknownSize;
  return size >= (f.size.minBytes ?? 0) && size <= (f.size.maxBytes ?? Infinity);
}

export function passes(item: FoundItem, f: FileFilters, ctx: FilterContext): boolean {
  if (f.types.size && !f.types.has(fileTypeOf(item))) return false;
  if (f.formats.size && !f.formats.has(foundFormat(item) ?? '')) return false;
  if (f.hideInTransfers && ctx.inTransfers(item)) return false;
  const q = fold(f.query.trim());
  if (q && !fold(ctx.nameOf(item)).includes(q) && !fold(item.name).includes(q)) return false;
  return fitsSize(item, f, ctx.sizeOf);
}

/** `f` without the filters that hide `item`. The others stay as they are. */
export function clearHiding(item: FoundItem, f: FileFilters, ctx: FilterContext): FileFilters {
  const alone = (part: Partial<FileFilters>) => !passes(item, { ...NO_FILTERS, ...part }, ctx);
  return {
    ...f,
    ...(alone({ types: f.types }) ? { types: NO_FILTERS.types } : {}),
    ...(alone({ size: f.size, unknownSize: f.unknownSize }) ? { size: NO_FILTERS.size, unknownSize: true } : {}),
    ...(alone({ formats: f.formats }) ? { formats: NO_FILTERS.formats } : {}),
    ...(alone({ hideInTransfers: f.hideInTransfers }) ? { hideInTransfers: false } : {}),
    ...(alone({ query: f.query }) ? { query: '' } : {}),
  };
}

/** What one tab's Files list remembers. It ends with the page and is never saved. */
export interface FilesView {
  filters: FileFilters;
  /** "Show 3 small" was tapped. */
  showSmall: boolean;
  searching: boolean;
  /** The ticked ids. Null: not selecting. */
  picked: ReadonlySet<string> | null;
  /** Files a batch took from here, so the next Select all leaves them out. */
  started: ReadonlySet<string>;
  /** Files whose size was asked for in the background, for SORT_LOOKUP_CAP. Changed in place: no screen shows it. */
  asked: Set<string>;
}

/**
 * "Show all images" outlives the page, and most of its pictures are small. So while it is on, small files shown on the
 * last page show on the next one too, and small files the person hid again stay hidden.
 */
export const newFilesView = (showSmall = false): FilesView => ({ filters: NO_FILTERS, showSmall, searching: false, picked: null, started: new Set(), asked: new Set() });

/**
 * A batch starts (`failed` null) or is over. None of its files stays ticked, and none is picked again by Select all,
 * also while a long batch is still being added. The ones that failed can be picked again. Its end never closes select
 * mode: the person may have started to tick other files meanwhile.
 */
export function afterBatch(view: FilesView, items: readonly FoundItem[], failed: readonly FoundItem[] | null): FilesView {
  const ids = new Set(items.map((i) => i.id));
  const left = view.picked && [...view.picked].filter((id) => !ids.has(id));
  const bad = new Set(failed?.map((i) => i.id));
  return {
    ...view,
    picked: left && (left.length || failed) ? new Set(left) : null,
    started: new Set([...view.started, ...ids].filter((id) => !bad.has(id))),
  };
}

/**
 * The files to list. A page that goes on finding files pushes the oldest out once its list is full, and a ticked file
 * must not be taken out of a selection without a word: it stays, in its place, until it is no longer ticked. A ticked
 * file can turn out to be a stream, and a page with many streams gives up its oldest long before the list is full, so a
 * ticked stream stays however short the list is.
 */
export function keepTicked(before: readonly FoundItem[], live: readonly FoundItem[], picked: ReadonlySet<string> | null): readonly FoundItem[] {
  if (!picked?.size) return live;
  const full = Math.max(before.length, live.length) >= MAX_FOUND;
  const listed = new Set(live.map((i) => i.id));
  const kept = before.filter((i) => (full || i.stream) && picked.has(i.id) && !listed.has(i.id));
  return kept.length > 0 ? [...kept, ...live] : live;
}

/** The filters set in Sort and filter, for its badge. Type chips and search are on the list itself. */
export function filterCount(f: FileFilters): number {
  return Number(hasSizeFilter(f.size)) + Number(f.formats.size > 0) + Number(f.hideInTransfers);
}

export function isFiltered(f: FileFilters): boolean {
  return filterCount(f) > 0 || f.types.size > 0 || f.query.trim() !== '';
}

/** The formats of the chosen types, in the order found. */
export function availableFormats(items: readonly FoundItem[], types: ReadonlySet<FileType>): string[] {
  const out = new Set<string>();
  for (const i of items) {
    const format = !types.size || types.has(fileTypeOf(i)) ? foundFormat(i) : null;
    if (format) out.add(format);
  }
  return [...out];
}

/** A chosen format the chosen types don't have would hide everything with no way to untick it, so it is dropped. */
export function keptFormats(formats: ReadonlySet<string>, types: ReadonlySet<FileType>, items: readonly FoundItem[]): ReadonlySet<string> {
  const have = new Set(availableFormats(items, types));
  const next = [...formats].filter((f) => have.has(f));
  return next.length === formats.size ? formats : new Set(next);
}

/** Slider stops for files, far smaller than Search's. */
export const FILE_SIZE_STOPS: readonly number[] = [
  0, 100 * 1024, 500 * 1024, ...[1, 5, 10, 50, 100, 250, 500, 1024, 2048, 5120].map((mb) => mb * 1024 * 1024), Infinity,
];

/** Why the list is empty, in words. */
export function noMatchText(f: FileFilters, hiddenNamed = 0): string {
  if (f.query.trim()) return hiddenNamed > 0 ? foundTray.hiddenName(hiddenNamed, f.query.trim()) : foundTray.noName(f.query.trim());
  const types = TYPE_ORDER.filter((t) => f.types.has(t)).map((t) => foundTray.typePlural[t]);
  const size = hasSizeFilter(f.size) ? sizeLabel(f.size).replace(/^[OU]/, (c) => c.toLowerCase()) : '';
  return foundTray.noneOf(joinOr(types), size, joinOr([...f.formats]));
}

/** The line under "Select files": how many are ticked, how many of them the filters hide, and their size. */
export function selectedText(picked: readonly FoundItem[], hidden: number, sizeOf: SizeOf): string {
  const n = picked.length;
  if (n === 0) return foundTray.tapToSelect;
  const t = batchTotals(picked, sizeOf);
  const count = joinList([foundTray.selectedLabel(n), ...(hidden > 0 ? [foundTray.selectedHidden(hidden)] : [])]);
  if (t.knownCount === 0) return `${count} · ${foundTray.sizeUnknown}`;
  const size = formatBytes(t.knownBytes);
  return `${count} · ${t.unknownCount > 0 ? foundTray.overSize(size) : size}`;
}

/** The line under the chips while no other message needs it: the order, then the filters. */
export function orderText(sort: FileSort, f: FileFilters): string {
  const size = hasSizeFilter(f.size) ? sizeLabel(f.size).replace(/^[OU]/, (c) => c.toLowerCase()) : '';
  return [foundTray.sortLines[sort], size, joinList([...f.formats]), f.hideInTransfers ? foundTray.notInTransfers : ''].filter(Boolean).join(' · ');
}

export type LeftOut = 'stream' | 'app' | 'transfers' | 'unknown' | 'outside' | 'small';
const LEFT_ORDER: readonly LeftOut[] = ['stream', 'app', 'transfers', 'unknown', 'outside', 'small'];

export interface LeftOutContext {
  inTransfers: (item: FoundItem) => boolean;
  sizeOf: SizeOf;
  sizeLimited: boolean;
  /** Rows that stay listed although their late size no longer fits the size limit, or makes them small. */
  outside?: ReadonlySet<string>;
  small?: ReadonlySet<string>;
}

/** Why Select all leaves a file out, or null when it takes it. */
export function whyLeftOut(item: FoundItem, c: LeftOutContext): LeftOut | null {
  if (item.stream) return 'stream';
  if (isInstaller(item)) return 'app';
  if (c.inTransfers(item)) return 'transfers';
  if (c.sizeLimited && !((c.sizeOf(item) ?? 0) > 0)) return 'unknown';
  if (c.outside?.has(item.id)) return 'outside';
  return c.small?.has(item.id) ? 'small' : null;
}

/** The files Select all left out, counted by reason. One the person ticked by hand is not left out. */
export function leftOut(shown: readonly FoundItem[], picked: ReadonlySet<string>, why: (item: FoundItem) => LeftOut | null): { total: number; reasons: { why: LeftOut; n: number }[] } {
  const n = new Map<LeftOut, number>();
  for (const item of shown) {
    const reason = picked.has(item.id) ? null : why(item);
    if (reason) n.set(reason, (n.get(reason) ?? 0) + 1);
  }
  const reasons = LEFT_ORDER.filter((w) => n.has(w)).map((w) => ({ why: w, n: n.get(w)! }));
  return { total: reasons.reduce((t, r) => t + r.n, 0), reasons };
}

/** The ticks after Select all. */
export function selectMore(shown: readonly FoundItem[], picked: ReadonlySet<string>, skip: (item: FoundItem) => boolean): Set<string> {
  return new Set(selectAllIds(shown, picked, skip));
}

export interface HeldOrder {
  /** Every id the list has placed, removed ones too, so Undo puts a row back where it was. */
  order: readonly string[];
  /** The ids there were at the last sort. */
  sorted: ReadonlySet<string>;
  /** The ids to show, in order. */
  view: readonly string[];
  /** The order has moved on since the last sort: offer to sort again. */
  stale: boolean;
  /** What the list held before it was emptied, so Undo of "Clear all" finds the old places. */
  emptied?: Pick<HeldOrder, 'order' | 'sorted'>;
}

/**
 * The order to hold on to for the files there are now. An emptied list has nothing on screen to keep still, so the next
 * files are sorted afresh; but when the old ones come back they take their old places, with later files after them.
 */
function heldFor(held: HeldOrder | null, ids: ReadonlySet<string>): { before: HeldOrder | null; emptied?: HeldOrder['emptied'] } {
  if (!held) return { before: null };
  const old = held.emptied;
  const joined = old ? { order: [...new Set([...old.order, ...held.order])], sorted: old.sorted } : { order: held.order, sorted: held.sorted };
  const isBack = (order: readonly string[]) => order.some((id) => ids.has(id));
  if (!held.view.length) return isBack(joined.order) ? { before: { ...held, ...joined, emptied: undefined } } : { before: null, emptied: joined };
  if (old && isBack(old.order)) return { before: { ...held, ...joined, emptied: undefined } };
  return { before: held, emptied: old };
}

const NO_LEAD: ReadonlySet<string> = new Set();

/** `ids` with those of `lead` first, otherwise as they were. */
function leadFirst(ids: readonly string[], lead: ReadonlySet<string>): readonly string[] {
  return ids.some((id) => lead.has(id)) ? [...ids.filter((id) => lead.has(id)), ...ids.filter((id) => !lead.has(id))] : ids;
}

/**
 * The rows to put first: what plays, when the list opens (`lead` null) and when something else starts. A pause moves
 * nothing, and neither does anything while the rows have to keep `still`.
 */
export function nextLead(lead: ReadonlySet<string> | null, playing: ReadonlySet<string>, still: boolean): ReadonlySet<string> {
  if (!lead) return playing;
  return still || !playing.size || sameIds(lead, playing) ? lead : playing;
}

/**
 * Keeps rows where the person last saw them. `ranked` is the list as it would be sorted now; `held` null sorts
 * afresh. A late size moves nothing, and a new file goes after the rows already there, never above them. Only the rows
 * of `lead` go to the top.
 */
export function holdOrder(held: HeldOrder | null, ranked: readonly string[], lead: ReadonlySet<string> = NO_LEAD): HeldOrder {
  if (!held) {
    const order = leadFirst(ranked, lead);
    return { order, sorted: new Set(ranked), view: order, stale: false };
  }
  const view = leadFirst(stableOrder(held.order, ranked, held.order.length, (id) => id), lead);
  const placed = new Set(held.order);
  const added = view.filter((id) => !placed.has(id));
  return {
    order: leadFirst(added.length ? [...held.order, ...added] : held.order, lead),
    sorted: held.sorted,
    view,
    stale: leadFirst(ranked, lead).some((id, i) => view[i] !== id),
  };
}

export interface FileList {
  held: HeldOrder;
  /** The files the list is about: all but the small ones that are hidden. */
  base: FoundItem[];
  /** The rows, in order. */
  shown: FoundItem[];
  /** Files of each type that the other filters let through, and all of them together. */
  counts: ReadonlyMap<FileType, number>;
  all: number;
  /** The types there are, for the chips. A chosen type stays, so it can be switched off. */
  types: FileType[];
  /** Small files that are listed: the person asked for them, or their size came after they were listed. */
  smallListed: ReadonlySet<string>;
  /** Listed files whose size came later and does not fit the size limit. */
  outside: ReadonlySet<string>;
  /** How many more rows "Show small" would give. */
  smallHidden: number;
  /** Nothing matches the search, but this many files with that name are hidden by a filter or as small. */
  hiddenNamed: number;
}

/**
 * The rows and the numbers around them. `tiny` are the files known to be small. A file that `held` has placed stays
 * listed whatever its size turns out to be: a row must not vanish under a finger, and a screen reader would lose its place.
 */
export function listFiles(o: {
  items: readonly FoundItem[];
  tiny: readonly FoundItem[];
  filters: FileFilters;
  sort: FileSort;
  hideSmall: boolean;
  showSmall: boolean;
  ctx: FilterContext;
  held: HeldOrder | null;
  /** What plays, from `nextLead`: it goes first in every order. */
  lead?: ReadonlySet<string>;
}): FileList {
  const { items, filters, ctx } = o;
  const { before, emptied } = heldFor(o.held, new Set(items.map((i) => i.id)));
  const placed = new Set(before?.order);
  const small = new Set(o.tiny.map((i) => i.id));
  const hidden = (i: FoundItem) => o.hideSmall && !o.showSmall && small.has(i.id) && !placed.has(i.id);
  const base = items.filter((i) => !hidden(i));
  const rows = base.filter((i) => placed.has(i.id) || passes(i, filters, ctx));
  const held = { ...holdOrder(before, sortFiles(rows, o.sort, ctx.sizeOf, ctx.nameOf, ctx.lookup).map((i) => i.id), o.lead), emptied };
  const byId = new Map(rows.map((i) => [i.id, i]));
  const counts = new Map<FileType, number>();
  let all = 0;
  const present = new Set(filters.types);
  const anyType = { ...filters, types: NO_FILTERS.types };
  for (const i of base) {
    const type = fileTypeOf(i);
    present.add(type);
    if (!placed.has(i.id) && !passes(i, anyType, ctx)) continue;
    all++;
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return {
    held, base, counts, all,
    shown: held.view.flatMap((id) => byId.get(id) ?? []),
    types: TYPE_ORDER.filter((t) => present.has(t)),
    smallListed: new Set(o.hideSmall ? rows.filter((i) => small.has(i.id)).map((i) => i.id) : []),
    outside: new Set(rows.filter((i) => !fitsSize(i, filters, ctx.sizeOf)).map((i) => i.id)),
    smallHidden: items.filter((i) => hidden(i) && passes(i, filters, ctx)).length,
    hiddenNamed: filters.query.trim() && !rows.length ? items.filter((i) => passes(i, { ...NO_FILTERS, query: filters.query }, ctx)).length : 0,
  };
}

const sameRows = (a: readonly FoundItem[], b: readonly FoundItem[]) => a.length === b.length && a.every((item, i) => item === b[i]);
const sameIds = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

/** `next` with the parts of `before` that say the same, so sizes that change nothing in the list draw none of its rows. */
export function keepParts(before: FileList | null, next: FileList): FileList {
  if (!before) return next;
  return {
    ...next,
    base: sameRows(before.base, next.base) ? before.base : next.base,
    shown: sameRows(before.shown, next.shown) ? before.shown : next.shown,
    smallListed: sameIds(before.smallListed, next.smallListed) ? before.smallListed : next.smallListed,
    outside: sameIds(before.outside, next.outside) ? before.outside : next.outside,
  };
}

/** How many sizes one page is asked for just to sort by size. */
export const SORT_LOOKUP_CAP = 60;
/**
 * How many streams of one server are asked for that. Each costs a playlist or two, and a feed can list dozens. A row on
 * screen still asks for its own.
 */
export const STREAM_LOOKUP_CAP = 8;
const serverOf = (url: string): string => /^https?:\/\/([^/?#]+)/i.exec(url)?.[1].toLowerCase() ?? '';
/** The likely largest first, so the order is right early. */
const LOOKUP_TYPES: readonly FileType[] = ['video', 'audio', 'archive', 'app', 'document', 'other', 'image', 'subtitle'];
const NOT_FOR_SORT: ReadonlySet<FileType> = new Set(['image', 'subtitle']);

/**
 * The files to look up in the background, in order (rows on screen ask for their own first). With a size limit:
 * every file of the chosen types. Sorted by size: no pictures, and nothing on mobile data.
 */
export function lookupPlan(
  items: readonly FoundItem[],
  o: { sort: FileSort; sizeLimited: boolean; types: ReadonlySet<FileType>; metered: boolean },
): FoundItem[] {
  const inOrder = (types: readonly FileType[]) => {
    const byType = new Map<FileType, FoundItem[]>(types.map((type) => [type, []]));
    for (const i of items) byType.get(fileTypeOf(i))?.push(i);
    return [...byType.values()].flat();
  };
  if (o.sizeLimited) return inOrder(LOOKUP_TYPES.filter((t) => !o.types.size || o.types.has(t)));
  if (o.sort !== 'largest' || o.metered) return [];
  return inOrder(LOOKUP_TYPES.filter((t) => !NOT_FOR_SORT.has(t)));
}

/**
 * What is left of that plan, at most SORT_LOOKUP_CAP a page and STREAM_LOOKUP_CAP a server to sort by size. `asked` counts against the cap, but does
 * not mean the size is known: an answer can be forgotten (other pages needed the room), and then the file is asked
 * about again.
 */
export function lookupsLeft(
  items: readonly FoundItem[],
  settled: (item: FoundItem) => boolean,
  asked: ReadonlySet<string>,
  o: Parameters<typeof lookupPlan>[1],
): FoundItem[] {
  let room = o.sizeLimited ? Infinity : SORT_LOOKUP_CAP - asked.size;
  const streams = new Map<string, number>();
  const count = (i: FoundItem): number => {
    const server = serverOf(i.url), n = (streams.get(server) ?? 0) + 1;
    streams.set(server, n);
    return n;
  };
  if (asked.size) for (const i of items) if (i.stream && asked.has(i.id)) count(i);
  return lookupPlan(items.filter((i) => !settled(i)), o).filter((i) =>
    asked.has(i.id) || ((o.sizeLimited || !i.stream || count(i) <= STREAM_LOOKUP_CAP) && room-- > 0));
}

export interface FilesAnchor { id: string; order: object; alignTop: true }

/** Restore the visible file only while the page and filter order stay the same. */
export function filesReturnTarget(anchor: FilesAnchor | null, order: object): FilesAnchor | null {
  return anchor?.order === order ? anchor : null;
}
