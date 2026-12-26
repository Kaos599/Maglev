/**
 * What a row of the Files list says: its name and its size line, on screen and aloud.
 * Pure: no React, no native modules.
 */
import type { FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';
import { foundTray } from '../../constants/copy.ts';
import { formatBytes } from '../../constants/format.ts';
import { isMeaninglessFileName, preferredFoundFileName, stripSiteSuffix, usablePageTitle } from './defaultName.ts';
import { foundDetail, foundSizeLabel, streamHostLabel } from './foundFilter.ts';

/** The name a row shows: the one the download sheet and Transfers will give the file. `clean` is the engine's sanitizeFileName. */
export function foundRowName(item: FoundItem, nameAfterPage: boolean, clean: (name: string) => string): string {
  // A stream already carries the name it will be saved under (withSavedName in foundStreams.ts).
  if (item.stream) return item.name;
  if (!nameAfterPage) return item.name;
  const video = item.kind === 'video';
  const titled = preferredFoundFileName({ pageTitle: item.pageTitle, itemName: item.name, pageUrl: item.pageUrl, mime: item.mime, video, titleFirst: true });
  if (titled && titled !== item.name) return clean(titled);
  // Until the sheet's probe tells the file's type there may be no extension to add, so the row shows the page title alone.
  const alone = isMeaninglessFileName(item.name, video) ? stripSiteSuffix(usablePageTitle(item.pageTitle, item.pageUrl), item.pageUrl) : '';
  return alone ? clean(alone) : item.name;
}

/** Disambiguate otherwise alike stream rows without displaying their addresses or query parameters. */
export function streamRowLabels(items: readonly FoundItem[]): Map<string, string> {
  const groups = new Map<string, FoundItem[]>();
  for (const item of items) {
    if (!item.stream) continue;
    // A probe can replace different format names with the same quality.
    const key = JSON.stringify([item.name, item.height || null, streamHostLabel(item)]);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const labels = new Map<string, string>();
  for (const group of groups.values()) if (group.length > 1) {
    group.forEach((item, i) => labels.set(item.id, `${i + 1} / ${group.length}`));
  }
  return labels;
}

/** The size line. The page's title is left out: every row is from the same page. */
export function foundRowMeta(
  item: FoundItem,
  found: { size: number | null; estimate: boolean; height: number | null; pending: boolean },
  rtl = false,
  streamLabel = '',
): { text: string; spoken: string } {
  const known = { ...item, height: item.height ?? found.height };
  const rest = [foundDetail(known), streamHostLabel(item), streamLabel];
  const asked = found.size === null && !found.pending;
  const size = asked ? foundTray.sizeUnknown : foundSizeLabel(found);
  const spokenSize = asked ? size : found.size === null ? null : found.estimate ? `${foundTray.about} ${formatBytes(found.size)}` : size;
  return {
    // Left-to-right marks keep "312 MB" in one piece in a right-to-left language.
    text: [rtl ? `\u{2066}${size}\u{2069}` : size, ...rest].filter(Boolean).join(' · '),
    spoken: [spokenSize, ...rest].filter(Boolean).join(', '),
  };
}
