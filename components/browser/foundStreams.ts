/**
 * How the Files list shows the streams of a page. Pure TypeScript so plain Node tests can import it.
 */
import type { FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';
import { sanitizeFileName } from '../../modules/maglev-engine/src/downloadLink.ts';
import { preferredStreamName } from './defaultName.ts';
import { hlsParts, renewalKey, type HlsParts } from './foundFilter.ts';

type Group = { page: string; parts: HlsParts; newest: FoundItem; master: boolean; main: Group | null; read: boolean };

const wasAsked = (asked: number | null | undefined): asked is number => typeof asked === 'number';
const MAX_FOLDERS = 32;

/**
 * The rows of the Files list and, for every item, the row that stands for it.
 *
 * A playlist gives up its row only to a main playlist known to hold it: one that names it (`partOf`), or, while nobody
 * has read that one, a playlist called "master" in its folder or above. When each was asked for or found says nothing: a
 * page can ask for a short film, or a sound playlist, before the main one. Anything unproven stays listed, because a row
 * too many is better than a film nobody can reach. A playlist at the top of a server never counts as the folder's
 * master: it would cover everything there.
 *
 * Two addresses of one playlist (renewalKey) are one row with the newest, as the older token may have run out.
 */
export function foldStreams(items: readonly FoundItem[]): { rows: FoundItem[]; rowOf: Map<string, FoundItem> } {
  const groups = new Map<string, Group>();
  const groupOf = new Map<string, Group>();
  // One the page only names has no request, so it can't be older than one that has.
  const place = (i: FoundItem) => (wasAsked(i.asked) ? i.asked : Infinity);
  const lists = items.filter((i) => i.stream === 'hls').sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
  for (const item of lists) {
    const parts = hlsParts(item.url);
    if (!parts) continue;
    const key = renewalKey(item, parts) ?? item.id;
    let group = groups.get(key);
    if (group) group.newest = item;
    else {
      group = { page: item.pageUrl, parts, newest: item, master: /\/master(?:\.m3u8)?$/i.test(parts.path), main: null, read: false };
      groups.set(key, group);
    }
    groupOf.set(item.id, group);
  }
  for (const item of lists) {
    const group = groupOf.get(item.id);
    const main = item.partOf ? groupOf.get(item.partOf) : undefined;
    if (!group || !main || main === group || main.page !== group.page) continue;
    group.main ??= main;
    main.read = true;
  }
  const folder = (g: Group, dir: string) => `${g.page}\n${g.parts.origin}\n${dir}`;
  const masters = new Map<string, Group>();
  for (const g of groups.values()) {
    if (g.master && !g.read && g.parts.dir !== '/' && !masters.has(folder(g, g.parts.dir))) masters.set(folder(g, g.parts.dir), g);
  }
  // The length alone rules most folders out before their long addresses are compared.
  const lengths = new Set([...masters.values()].map((g) => g.parts.dir.length));
  if (masters.size) for (const g of groups.values()) {
    if (g.master) continue;
    let dir = g.parts.dir;
    for (let i = 0; !g.main && i < MAX_FOLDERS && dir.length > 1; i++) {
      if (lengths.has(dir.length)) g.main = masters.get(folder(g, dir)) ?? null;
      dir = dir.slice(0, dir.lastIndexOf('/', dir.length - 2) + 1);
    }
  }
  const rows: FoundItem[] = [];
  const rowOf = new Map<string, FoundItem>();
  const tops = new Map<Group, Group>();
  const listed = new Set<Group>();
  for (const item of items) {
    const group = groupOf.get(item.id);
    const top = group && topOf(group, tops);
    rowOf.set(item.id, top ? top.newest : item);
    if (group && (top !== group || listed.has(group))) continue;
    if (group) listed.add(group);
    rows.push(group ? group.newest : item);
  }
  return { rows, rowOf };
}

/** The group whose row stands for this one. Playlists that name each other in a circle each keep their own. */
function topOf(group: Group, tops: Map<Group, Group>): Group {
  const path: Group[] = [];
  const seen = new Set<Group>();
  let at = group;
  while (at.main && !tops.has(at) && !seen.has(at)) {
    seen.add(at);
    path.push(at);
    at = at.main;
  }
  const circle = seen.has(at);
  const top = tops.get(at) ?? at;
  for (const g of path) tops.set(g, circle ? g : top);
  return tops.get(group) ?? group;
}

/**
 * What later batches learn about rows the list already holds (`mergeFound` keeps the rest): when a row's address was
 * first requested, and which main playlist names it.
 */
export function withAsked(rows: FoundItem[], incoming: readonly FoundItem[], currentId?: string, incomingId?: string): FoundItem[] {
  if (currentId && incomingId !== currentId) return rows;
  const news = new Map(incoming.flatMap((i) => (wasAsked(i.asked) || i.partOf ? [[i.id, i] as const] : [])));
  return rows.map((row) => {
    const hit = news.get(row.id);
    if (!hit || hit.pageUrl !== row.pageUrl) return row;
    const asked = wasAsked(hit.asked) ? hit.asked : row.asked, partOf = hit.partOf ?? row.partOf;
    return asked === row.asked && partOf === row.partOf ? row : { ...row, asked, partOf };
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
