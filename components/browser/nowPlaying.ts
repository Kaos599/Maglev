/**
 * Which rows of the Files tray to mark as playing. Only a known variant can give its mark to another row.
 */
import type { BrowserPlayingMediaEvent, FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';
import { coversPlaylist, hlsParts } from './foundFilter.ts';
import { foldStreams } from './foundStreams.ts';

export const NONE_PLAYING: ReadonlySet<string> = new Set();

/** `found` is everything the page gave, `listed` the rows the tray shows. A row the user removed is never marked. */
export function playingIds(found: readonly FoundItem[], listed: readonly FoundItem[], playing: BrowserPlayingMediaEvent | null | undefined): ReadonlySet<string> {
  if (!playing || (!playing.ids.length && !playing.streamIds.length)) return NONE_PLAYING;
  const { rows, rowOf } = foldStreams(found);
  const byId = new Map<string, FoundItem | null>();
  for (const item of found) {
    const previous = byId.get(item.id);
    if (previous === undefined) byId.set(item.id, item);
    else if (previous && previous.stream !== item.stream) byId.set(item.id, null);
  }
  const shown = new Set(listed.map((item) => item.id));
  const out = new Set<string>();
  const mark = (id: string, inferred: boolean) => {
    const item = byId.get(id);
    const row = rowOf.get(id);
    if (item && row && shown.has(row.id) && (!inferred || !ambiguousPlaylist(rows, row, item.url))) out.add(row.id);
  };
  for (const id of playing.ids) mark(id, false);
  for (const id of playing.streamIds) mark(id, true);
  return out;
}

/**
 * Inferred playback cannot distinguish separate requests at the same path, or a second playlist below that folder.
 * A direct media address has exact request evidence and does not need this check.
 */
function ambiguousPlaylist(rows: readonly FoundItem[], own: FoundItem, url: string): boolean {
  const at = hlsParts(url);
  return !!at && rows.some((row) => {
    const parts = row.id !== own.id && row.stream ? hlsParts(row.url) : null;
    return !!parts && ((at.origin === parts.origin && at.path === parts.path)
      || (row.stream === 'hls' && coversPlaylist(at, parts)));
  });
}

/** The playing rows that are on screen. Gives `last` back when nothing changed, so a scroll does not redraw the list. */
export function movingIds(playing: ReadonlySet<string>, onScreen: ReadonlySet<string>, last: ReadonlySet<string>): ReadonlySet<string> {
  const now = [...playing].filter((id) => onScreen.has(id));
  return now.length === last.size && now.every((id) => last.has(id)) ? last : new Set(now);
}
