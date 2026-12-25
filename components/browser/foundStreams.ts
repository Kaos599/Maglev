/**
 * How the Files list shows the streams of a page. Pure TypeScript so plain Node tests can import it.
 */
import type { FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';
import { sanitizeFileName } from '../../modules/maglev-engine/src/downloadLink.ts';
import { preferredStreamName } from './defaultName.ts';
import { coversPlaylist, foldVariants, hlsParts } from './foundFilter.ts';

type Parts = NonNullable<ReturnType<typeof hlsParts>>;
type Group = { first: FoundItem; newest: FoundItem; parts: Parts; asked: number | null; master: boolean; row: Group };

const wasAsked = (asked: number | null | undefined): asked is number => typeof asked === 'number';

/**
 * Whether `above` is the main playlist and `below` a part of it. In one folder an address alone can't say which of two
 * playlists is the main one, so it takes evidence: the player asked for the main one first, or it is called "master".
 * With neither, both stay in the list: a row too many is better than a video without its qualities or its sound.
 */
function isMainOf(above: Group, below: Group): boolean {
  if (above.first.pageUrl !== below.first.pageUrl || !coversPlaylist(above.parts, below.parts)) return false;
  if (wasAsked(above.asked) && wasAsked(below.asked)) return above.asked < below.asked;
  if (below.master) return false;
  return above.master || (!wasAsked(below.asked) && below.parts.dir.length > above.parts.dir.length);
}

/** Two playlists named after their page that are one address renewed: the newer one takes the row (foldVariants). */
const renews = (older: FoundItem, newer: FoundItem) => foldVariants([older, newer]).rows[0] === newer;

/**
 * The rows of the Files list and, for every item, the row that stands for it, like foldVariants, but by when the page
 * asked for each playlist (`asked`) instead of when its row arrived. A main playlist whose address doesn't look like
 * one is recognised only after its reply, often later than the qualities in it.
 */
export function foldStreams(items: readonly FoundItem[]): { rows: FoundItem[]; rowOf: Map<string, FoundItem> } {
  if (items.every((i) => i.asked === undefined)) return foldVariants(items);
  const groups: Group[] = [];
  const groupOf = new Map<string, Group>();
  // Never-requested ones sort last, so a renewed address keeps the place of its first request.
  const place = (i: FoundItem) => (wasAsked(i.asked) ? i.asked : Infinity);
  const lists = items.filter((i) => i.stream === 'hls').sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
  for (const item of lists) {
    const parts = hlsParts(item.url);
    if (!parts) continue;
    const same = groups.find((g) => renews(g.first, item));
    if (same) {
      same.newest = item;
      groupOf.set(item.id, same);
      continue;
    }
    const master = /\/master(?:\.m3u8)?$/i.test(parts.path);
    const group = { first: item, newest: item, parts, asked: item.asked ?? null, master } as Group;
    group.row = group;
    groups.push(group);
    groupOf.set(item.id, group);
  }
  // Only a playlist that has a row of its own can take in others, so a main playlist asked for again stays listed.
  const rank = (g: Group) => (wasAsked(g.asked) ? g.asked : g.master ? -1 : Infinity);
  const order = [...groups].sort((a, b) => (rank(a) === rank(b) ? a.parts.dir.length - b.parts.dir.length : rank(a) - rank(b)));
  const mains: Group[] = [];
  for (const group of order) {
    const main = mains.find((m) => isMainOf(m, group));
    if (main) group.row = main;
    else mains.push(group);
  }
  const rows: FoundItem[] = [];
  const rowOf = new Map<string, FoundItem>();
  const listed = new Set<Group>();
  for (const item of items) {
    const group = groupOf.get(item.id);
    rowOf.set(item.id, group ? group.row.newest : item);
    if (group && (group.row !== group || listed.has(group))) continue;
    if (group) listed.add(group);
    rows.push(group ? group.newest : item);
  }
  return { rows, rowOf };
}

/** Rows the list already holds take the place of their first request when it is seen later (`mergeFound` keeps the rest). */
export function withAsked(rows: FoundItem[], incoming: readonly FoundItem[], currentId?: string, incomingId?: string): FoundItem[] {
  if (currentId && incomingId !== currentId) return rows;
  const asked = new Map(incoming.flatMap((i) => (wasAsked(i.asked) ? [[i.id, i] as const] : [])));
  return rows.map((row) => {
    const hit = asked.get(row.id);
    return hit && hit.asked !== row.asked && hit.pageUrl === row.pageUrl ? { ...row, asked: hit.asked } : row;
  });
}

/**
 * A stream's row named the way the save sheet names the file. A playlist's own name (`master.m3u8`) says nothing, and
 * the file never gets it. Two streams of one page can share a name; the line below it says the quality or the server.
 */
export function withSavedName(item: FoundItem): FoundItem {
  if (!item.stream) return item;
  const name = preferredStreamName({
    playerTitle: item.playerTitle, itemPageTitle: item.pageTitle, itemPageUrl: item.pageUrl, itemName: item.name,
  });
  return name ? { ...item, name: sanitizeFileName(name) } : item;
}
