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
  // Match the tray's own deduplication, which keeps every HLS query byte.
  const rowKey = (item: FoundItem) => `${item.stream === 'hls' ? 'hls:' : 'file:'}${foundUrlKey(item.url, item.stream === 'hls')}`;
  const byKey = new Map<string, FoundItem>();
  for (const row of rows) if (!byKey.has(rowKey(row))) byKey.set(rowKey(row), row);
  const shown = new Set(listed.map((i) => i.id));
  const out = new Set<string>();
  const mark = (item: FoundItem | null | undefined) => {
    const row = item && rowOf.get(item.id);
    const listedRow = row && (byKey.get(rowKey(row)) ?? row);
    // File deduplication can hide a different request. It must not acquire that request's playing mark.
    if (row && listedRow && row.id === item?.id && foundUrlKey(row.url, true) !== foundUrlKey(listedRow.url, true)) return;
    if (listedRow && shown.has(listedRow.id)) out.add(listedRow.id);
  };
  // Request queries are opaque: order, encoding and every parameter can change what is playing.
  const at = new Map<string, FoundItem | null>();
  for (const item of found) {
    if (!normalizeMediaUrl(item.url)) continue;
    const key = foundUrlKey(item.url, true);
    const previous = at.get(key);
    if (previous === undefined) at.set(key, item);
    else if (previous && rowKey(rowOf.get(previous.id) ?? previous) !== rowKey(rowOf.get(item.id) ?? item)) at.set(key, null);
  }
  const itemAt = (url: string) => normalizeMediaUrl(url) ? at.get(foundUrlKey(url, true)) : undefined;
  for (const url of playing.urls) mark(itemAt(url));
  for (const url of playing.streams) {
    const item = itemAt(url);
    if (item && !sharesFolder(rows, rowOf.get(item.id), url)) mark(item);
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
