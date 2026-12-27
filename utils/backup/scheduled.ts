import { findFolder, mergeBookmarks, mergeFolders } from '../browser/bookmarks.ts';
import { normalizeBrowserPrefs } from '../prefs/browser.ts';
import { serializeBackup, type ExportOptions } from './export.ts';
import { ALL_BACKUP_PARTS, BROWSER_RESTORE_KEYS, PART_PREFS, PREF_KEYS, isPlainObject, type Backup, type BackupPart } from './format.ts';
import { parseBackup } from './migrate.ts';

export type ScheduledRun = {
  revision: number;
  options: { parts: readonly BackupPart[]; includeStats: boolean };
  collect: (options: ExportOptions) => Promise<Backup>;
};

function incomplete(): never {
  throw new Error('Incomplete scheduled backup');
}

// Only portable fields count. A normalizer's fallback would silently change a saved choice.
function checkBrowserChoices(prefs: Backup['prefs']) {
  const browser = prefs[PREF_KEYS.browser];
  if (browser !== undefined) {
    if (!isPlainObject(browser)) incomplete();
    const fields = BROWSER_RESTORE_KEYS.filter(key => Object.hasOwn(browser, key));
    if (!fields.length) incomplete();
    // Restore treats the old "best" choice as a 1080p cap. Keep the archived value intact.
    const proposed: Record<string, unknown> = browser.streamQuality === 'best'
      ? { ...browser, streamQuality: '1080' } : browser;
    const normalized = normalizeBrowserPrefs(proposed);
    for (const key of fields) {
      const value = proposed[key];
      if (key === 'filesButtonSpot') {
        const spot = normalized.filesButtonSpot;
        if (!isPlainObject(value) || !Object.keys(value).length ||
            Object.entries(value).some(([k, v]) => v !== spot[k as keyof typeof spot])) incomplete();
      } else if (value !== normalized[key]) incomplete();
    }
  }

  const folders = prefs[PREF_KEYS.bookmarkFolders] ?? [];
  const pages = prefs[PREF_KEYS.bookmarks] ?? [];
  if (!Array.isArray(folders) || !Array.isArray(pages)) incomplete();
  const names = mergeFolders([], folders);
  const bookmarks = mergeBookmarks([], pages);
  if (names.length !== folders.length || bookmarks.length !== pages.length ||
      bookmarks.some(page => page.folder && !findFolder(names, page.folder))) incomplete();
}

// Parsing older or damaged archives deliberately salvages whatever can be restored.
// A scheduled replacement must retain the usable content of this entire collection.
function checkSections(b: Backup, { parts, includeStats }: ScheduledRun['options']) {
  const allowedPrefs = new Set<string>(parts.flatMap(part =>
    part === 'torrents' || part === 'downloads' || part === 'history' ? [] : PART_PREFS[part]));
  if (Object.keys(b.prefs).some(key => !allowedPrefs.has(key)) ||
      (!parts.includes('settings') && b.debridServices?.length) ||
      (!parts.includes('downloads') && b.downloads.length) || (!parts.includes('torrents') && b.torrents.length) ||
      !b.parts || b.parts.length !== parts.length || parts.some(part => !b.parts?.includes(part)) ||
      parts.includes('settings') !== !!b.settings || b.history !== undefined ||
      includeStats !== !!b.stats || b.settingsRejected || b.statsRejected || b.resetSortFolders?.length ||
      b.rejectedPrefs?.length || b.rejectedTorrents || b.rejectedDownloads || b.omittedDownloadLinks ||
      b.downloads.some(row => row.video && !row.video.page)) incomplete();
}

/** Collect with the schedule's explicit selection and validate the exact bytes before creating a document. */
export async function collectScheduledBackup(collect: ScheduledRun['collect'], options: ScheduledRun['options']) {
  const { parts, includeStats } = options;
  if (!Array.isArray(parts) || typeof includeStats !== 'boolean' || new Set(parts).size !== parts.length ||
      parts.some(part => part === 'history' || !ALL_BACKUP_PARTS.includes(part))) incomplete();
  const backup = await collect({ parts: [...parts], includeStats, scheduled: true });
  checkSections(backup, options);
  const serialized = serializeBackup(backup);
  const parsed = parseBackup(serialized);
  if (!parsed.ok) incomplete();
  const b = parsed.backup;
  checkSections(b, options);
  checkBrowserChoices(b.prefs);
  if (b.torrents.length !== backup.torrents.length || b.downloads.length !== backup.downloads.length ||
      b.stats?.records.length !== backup.stats?.records.length ||
      b.stats?.daily.length !== backup.stats?.daily.length || b.stats?.monthly.length !== backup.stats?.monthly.length ||
      Object.keys(b.prefs).length !== Object.keys(backup.prefs).length ||
      (b.debridServices?.length ?? 0) !== (backup.debridServices?.length ?? 0)) incomplete();

  const hasPrefs = Object.values(b.prefs).some(value =>
    Array.isArray(value) ? value.length > 0 : isPlainObject(value) && Object.keys(value).length > 0);
  if (!b.settings && !hasPrefs && !b.torrents.length && !b.downloads.length &&
      !b.stats?.daily.length && !b.stats?.monthly.length && !b.stats?.records.length) incomplete();
  return serialized;
}
