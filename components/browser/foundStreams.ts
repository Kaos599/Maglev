/**
 * How the Files list shows the streams of a page. Pure TypeScript so plain Node tests can import it.
 */
import type { FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';
import { sanitizeFileName } from '../../modules/maglev-engine/src/downloadLink.ts';
import { preferredStreamName } from './defaultName.ts';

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
