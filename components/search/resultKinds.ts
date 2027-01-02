import { resultsCopy } from '../../constants/resultsCopy.ts';
import { directAddRoute } from '../../utils/search/aggregate.ts';
import { FILE_RULES } from '../../constants/fileRegistry.ts';
import { mediaKind, type MediaKind } from '../../utils/search/mediaType.ts';
import type { SearchResult } from '../../utils/search/types';

export const RESULT_LABEL = resultsCopy.kinds;
export type ResultKind = keyof typeof RESULT_LABEL;
export const RESULT_KINDS = Object.keys(RESULT_LABEL) as ResultKind[];

const extensions = new Map(FILE_RULES.flatMap(rule => rule.extensions.map(ext => [ext, rule.saved] as const)));

/** Only identify known formats. Gutenberg uses one EPUB endpoint per public book number. */
export function fileLabel(row: SearchResult): string | null {
  const direct = directAddRoute(row);
  if (!direct) return null;
  const path = direct.params.source.split(/[?#]/, 1)[0];
  const book = row.providerId === 'gutenberg' && /\/ebooks\/(\d+)\.epub3\.images$/i.exec(path);
  if (book) return resultsCopy.fileType.book({ number: book[1] });
  for (const filename of [row.name, path]) {
    const ext = /\.([a-z0-9]+)$/i.exec(filename)?.[1]?.toLowerCase();
    if (ext && extensions.has(ext)) return ext.toUpperCase();
  }
  return resultsCopy.fileType.file;
}

/** Direct filenames can carry stronger evidence than a category or a word in the title. */
export function directMediaKind(name: string, category?: string): MediaKind {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  const kind = extension && extensions.get(extension);
  if (!kind) return mediaKind({ name, category });
  if (kind === 'doc') return 'book';
  if (kind === 'disc' || kind === 'other') return 'unknown';
  return kind;
}

/** A video or a source page is an attribute of a result, independent of its download action. */
export function matchesKind(row: SearchResult, kind: ResultKind): boolean {
  switch (kind) {
    case 'all': return true;
    case 'file': return !!directAddRoute(row);
    case 'torrent': return !directAddRoute(row);
    case 'video': return (directAddRoute(row) ? directMediaKind(row.name, row.category) : mediaKind(row)) === 'video';
    case 'page': return !!row.detailUrl;
  }
}

/** Count only the results already received, never fetching a page or resolving a magnet. */
export function kindCounts(rows: readonly SearchResult[]): Record<ResultKind, number> {
  const counts = { all: rows.length, file: 0, torrent: 0, video: 0, page: 0 };
  for (const row of rows) {
    counts[matchesKind(row, 'file') ? 'file' : 'torrent']++;
    if (matchesKind(row, 'video')) counts.video++;
    if (matchesKind(row, 'page')) counts.page++;
  }
  return counts;
}
