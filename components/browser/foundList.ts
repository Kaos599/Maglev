/**
 * The Files list's rules: types, order, filters, search, Select all, late sizes and which sizes to look up.
 * Pure: no React, no native modules.
 */
import type { FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';
import { foundTray } from '../../constants/copy.ts';
import { hasSizeFilter, sizeLabel, type SizeFilter } from '../search/sizeRange.ts';
import { stableOrder } from '../search/stableOrder.ts';
import { BATCH_CAP, selectAllIds } from './foundBatch.ts';
import { foundFormat, isInstaller } from './foundFilter.ts';

export type FileType = 'video' | 'audio' | 'image' | 'subtitle' | 'document' | 'archive' | 'app' | 'other';
export const TYPE_ORDER: readonly FileType[] = ['video', 'audio', 'image', 'subtitle', 'document', 'archive', 'app', 'other'];

const SUBTITLE_EXT = new Set(['srt', 'vtt', 'ass', 'sub']);
const SUBTITLE_MIME = new Set(['text/vtt', 'application/x-subrip', 'text/srt', 'text/x-ssa', 'text/x-ass']);
const ARCHIVE_EXT = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'tbz2', 'xz', 'txz', 'zst', 'lz', 'lz4', 'cab']);
const ARCHIVE_MIME = new Set([
  'application/zip', 'application/x-zip-compressed', 'application/x-rar-compressed', 'application/vnd.rar', 'application/x-7z-compressed',
  'application/x-tar', 'application/gzip', 'application/x-gzip', 'application/x-bzip2', 'application/x-xz', 'application/zstd',
]);

/** By extension and MIME type first: a subtitle is not a document, and an app is what the installer warning says. */
export function fileTypeOf(item: Pick<FoundItem, 'kind' | 'ext' | 'name' | 'mime'>): FileType {
  if (isInstaller(item)) return 'app';
  const ext = (item.ext ?? /\.([A-Za-z0-9]+)$/.exec(item.name)?.[1] ?? '').replace(/^\./, '').toLowerCase();
  const mime = (item.mime ?? '').split(';')[0].trim().toLowerCase();
  if (SUBTITLE_EXT.has(ext) || SUBTITLE_MIME.has(mime)) return 'subtitle';
  if (ARCHIVE_EXT.has(ext) || ARCHIVE_MIME.has(mime)) return 'archive';
  return item.kind;
}

export type FileSort = 'largest' | 'newest' | 'name';

type SizeOf = (item: FoundItem) => number | null | undefined;

/**
 * `items` in the order they were found. Largest: videos and streams of unknown size first (the video wanted is often
 * one of them), then known sizes, then the other unknowns. Ties: newest found first.
 */
export function sortFiles(items: readonly FoundItem[], sort: FileSort, sizeOf: SizeOf, nameOf: (item: FoundItem) => string): FoundItem[] {
  const rows = items.map((item, index) => {
    const size = sizeOf(item) ?? 0;
    const group = size > 0 ? 1 : item.stream || item.kind === 'video' ? 0 : 2;
    return { item, index, size, group, name: sort === 'name' ? nameOf(item) : '' };
  });
  rows.sort((a, b) => {
    const by = sort === 'largest' ? a.group - b.group || b.size - a.size : sort === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : 0;
    return by || b.index - a.index;
  });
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
export function noMatchText(f: FileFilters): string {
  if (f.query.trim()) return foundTray.noName(f.query.trim());
  const types = TYPE_ORDER.filter((t) => f.types.has(t)).map((t) => foundTray.typePlural[t]);
  const size = hasSizeFilter(f.size) ? sizeLabel(f.size).replace(/^[OU]/, (c) => c.toLowerCase()) : '';
  return foundTray.noneOf(types.join(' or '), size, [...f.formats].join(' or '));
}

/** What Select all leaves out, on top of streams and installers. */
export function notForSelectAll(inTransfers: (item: FoundItem) => boolean, sizeOf: SizeOf, sizeLimited: boolean): (item: FoundItem) => boolean {
  return (item) => inTransfers(item) || (sizeLimited && !((sizeOf(item) ?? 0) > 0));
}

/** The ticks after Select all. */
export function selectMore(shown: readonly FoundItem[], picked: ReadonlySet<string>, skip: (item: FoundItem) => boolean): Set<string> {
  return new Set(selectAllIds(shown, BATCH_CAP, picked, skip));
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
  /** How many files arrived since the last sort. */
  fresh: number;
}

/**
 * Keeps rows where the person last saw them. `ranked` is the list as it would be sorted now; `held` null sorts
 * afresh. A late size moves nothing, and a new file goes after the rows already there, never above them.
 */
export function holdOrder(held: HeldOrder | null, ranked: readonly string[]): HeldOrder {
  if (!held) return { order: ranked, sorted: new Set(ranked), view: ranked, stale: false, fresh: 0 };
  const view = stableOrder(held.order, ranked, held.order.length, (id) => id);
  const placed = new Set(held.order);
  const added = view.filter((id) => !placed.has(id));
  return {
    order: added.length ? [...held.order, ...added] : held.order,
    sorted: held.sorted,
    view,
    stale: view.some((id, i) => ranked[i] !== id),
    fresh: ranked.filter((id) => !held.sorted.has(id)).length,
  };
}

/** How many sizes one page is asked for just to sort by size. */
export const SORT_LOOKUP_CAP = 60;
const SORT_LOOKUP_TYPES: readonly FileType[] = ['video', 'audio', 'archive', 'app', 'document', 'other'];

/**
 * The files to look up in the background, in order (rows on screen ask for their own first). With a size limit:
 * every file of the chosen types. Sorted by size: no pictures, SORT_LOOKUP_CAP a page, and nothing on mobile data.
 */
export function lookupPlan(
  items: readonly FoundItem[],
  o: { sort: FileSort; sizeLimited: boolean; types: ReadonlySet<FileType>; metered: boolean; asked: number },
): FoundItem[] {
  if (o.sizeLimited) return items.filter((i) => !o.types.size || o.types.has(fileTypeOf(i)));
  if (o.sort !== 'largest' || o.metered) return [];
  return SORT_LOOKUP_TYPES.flatMap((type) => items.filter((i) => fileTypeOf(i) === type)).slice(0, Math.max(0, SORT_LOOKUP_CAP - o.asked));
}
