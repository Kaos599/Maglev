/**
 * Which rows of the Files tray to mark as playing. The page says what plays by address; the tray folds variant
 * playlists behind their master and lists each address once, so the mark goes to the row that stands for it.
 */
import type { BrowserPlayingMediaEvent, FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';
import { coversPlaylist, foundUrlKey, hlsParts, normalizeMediaUrl } from './foundFilter.ts';
import { foldStreams } from './foundStreams.ts';

export const NONE_PLAYING: ReadonlySet<string> = new Set();

/** `found` is everything the page gave, `listed` the rows the tray shows. A row the user removed is never marked. */
export function playingIds(found: readonly FoundItem[], listed: readonly FoundItem[], playing: BrowserPlayingMediaEvent | null | undefined): ReadonlySet<string> {
  if (!playing || (!playing.urls.length && !playing.streams.length)) return NONE_PLAYING;
  const { rows, rowOf } = foldStreams(found);
  const byKey = new Map<string, FoundItem>();
  for (const row of rows) if (!byKey.has(foundUrlKey(row.url))) byKey.set(foundUrlKey(row.url), row);
  const shown = new Set(listed.map((i) => i.id));
  const out = new Set<string>();
  const mark = (item: FoundItem | undefined) => {
    const row = item && rowOf.get(item.id);
    // Two rows for one address are listed as the first of them.
    const id = row && (byKey.get(foundUrlKey(row.url)) ?? row).id;
    if (id !== undefined && shown.has(id)) out.add(id);
  };
  // The first row for an address, as the tray lists it. Read once: a page can list hundreds of files.
  const at = new Map<string, FoundItem>();
  for (const item of found) {
    const key = normalizeMediaUrl(item.url);
    if (key && !at.has(key)) at.set(key, item);
  }
  const itemAt = (url: string) => at.get(normalizeMediaUrl(url) ?? '');
  for (const url of playing.urls) mark(itemAt(url));
  for (const url of playing.streams) {
    const item = itemAt(url);
    if (!item || !sharesFolder(rows, rowOf.get(item.id), url)) mark(item ?? playlistRow(rows, url));
  }
  return out;
}

/**
 * Whether another film's playlist is in the folder of the one at `url`, or below it. The page names the first playlist
 * of a folder for every player there, so then it can't tell which of them plays. No mark is better than a wrong one.
 */
function sharesFolder(rows: readonly FoundItem[], own: FoundItem | undefined, url: string): boolean {
  const at = hlsParts(url);
  return !!at && rows.some((row) => {
    const parts = row !== own && row.stream === 'hls' ? hlsParts(row.url) : null;
    return !!parts && coversPlaylist(at, parts);
  });
}

/** The playing rows that are on screen. Gives `last` back when nothing changed, so a scroll does not redraw the list. */
export function movingIds(playing: ReadonlySet<string>, onScreen: ReadonlySet<string>, last: ReadonlySet<string>): ReadonlySet<string> {
  const now = [...playing].filter((id) => onScreen.has(id));
  return now.length === last.size && now.every((id) => last.has(id)) ? last : new Set(now);
}

/**
 * The row for a playlist the tray does not list by its own address: the master above it, or, when only a variant was
 * listed (a page that changed its address keeps its player), the one playlist below it.
 */
function playlistRow(rows: readonly FoundItem[], url: string): FoundItem | undefined {
  const own = hlsParts(url);
  if (!own) return undefined;
  const lists = rows.flatMap((row) => {
    const parts = row.stream === 'hls' ? hlsParts(row.url) : null;
    return parts ? [{ row, parts }] : [];
  });
  const above = lists.find((l) => coversPlaylist(l.parts, own));
  if (above) return above.row;
  const below = lists.filter((l) => coversPlaylist(own, l.parts));
  return below.length === 1 ? below[0].row : undefined;
}
