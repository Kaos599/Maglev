/**
 * Device glue for moving bookmarks in and out as a file. The parsing and merging are pure (bookmarkFile.ts, bookmarks.ts);
 * this file only picks the file, reads it and says what happened.
 *
 * Read: expo-document-picker `getDocumentAsync` (copies to cache), then `File.text()`; a Safari ZIP goes to the engine's
 * `readZipEntryText`. Save: `Directory.pickDirectoryAsync()`, `createFile`, `write` (the same as backup).
 */
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File } from 'expo-file-system';
import { maglevEngine } from 'maglev-engine';
import { bookmarkCopy } from '../../constants/bookmarkCopy';
import type { ShowNotice } from '../../components/browser/bookmarkActions';
import { BOOKMARK_CAP, importBookmarkLinks, listBookmarks } from './bookmarks';
import { bookmarksFileName, bookmarksToHtml, parseBookmarkFile } from './bookmarkFile';

/** The biggest bookmarks file read, HTML or the one entry of a ZIP. A library of 50,000 links is about 10 MB. */
export const IMPORT_MAX_BYTES = 20 * 1024 * 1024;

const copy = bookmarkCopy.importResult;
const NOTICE_MS = 5000;

/** Lets the user pick a file and returns its HTML, or the sentence to show when it can't be used. */
async function readPicked(): Promise<{ html: string } | { message: string } | null> {
  let res: DocumentPicker.DocumentPickerResult;
  try {
    res = await DocumentPicker.getDocumentAsync({
      type: ['text/html', 'application/zip', 'application/x-zip-compressed', 'application/octet-stream', '*/*'],
      copyToCacheDirectory: true,
    });
  } catch {
    return { message: copy.unreadable };
  }
  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  if (typeof asset.size === 'number' && asset.size > IMPORT_MAX_BYTES * 2) return { message: copy.tooBig };
  const looksZip = /\.zip$/i.test(asset.name ?? '') || /zip/i.test(asset.mimeType ?? '');
  try {
    if (!looksZip) {
      // A ZIP renamed or sent without a name still starts with "PK".
      if (typeof asset.size === 'number' && asset.size > IMPORT_MAX_BYTES) return { message: copy.tooBig };
      const text = await new File(asset.uri).text();
      if (!text.startsWith('PK')) return { html: text };
    }
    const zip = await maglevEngine.readZipEntryText(asset.uri, 'Bookmarks', IMPORT_MAX_BYTES);
    if (zip.ok) return { html: zip.text };
    if (zip.code === 'ZIP_ENTRY_NOT_FOUND') return { message: copy.zipNoEntry };
    if (zip.code === 'ZIP_ENTRY_TOO_BIG') return { message: copy.tooBig };
    return { message: copy.zipUnreadable };
  } catch {
    return { message: copy.unreadable };
  }
}

let importing = false;

/** Pick, read and merge. Shows one notice with the outcome; nothing when the picker was closed. */
export async function importBookmarksFromFile(showNotice: ShowNotice): Promise<void> {
  if (importing) return;
  importing = true;
  try {
    const picked = await readPicked();
    if (!picked) return;
    if ('message' in picked) {
      showNotice({ message: picked.message }, NOTICE_MS);
      return;
    }
    const parsed = parseBookmarkFile(picked.html);
    if (parsed.kind === 'notBookmarks') {
      showNotice({ message: copy.notBookmarks }, NOTICE_MS);
      return;
    }
    if (parsed.links.length === 0) {
      showNotice({ message: copy.empty }, NOTICE_MS);
      return;
    }
    const r = importBookmarkLinks(parsed.links);
    const message =
      r.added > 0
        ? copy.added(r.added, r.duplicates, r.overCap + (parsed.truncated ? 1 : 0), BOOKMARK_CAP)
        : r.overCap > 0
          ? copy.full(BOOKMARK_CAP)
          : copy.allThere(r.duplicates);
    showNotice({ message }, NOTICE_MS);
  } finally {
    importing = false;
  }
}

/** Writes every bookmark to a folder the user picks. Says what happened; nothing when the picker was closed. */
export async function exportBookmarksToFile(showNotice: ShowNotice): Promise<void> {
  const list = listBookmarks();
  if (list.length === 0) return;
  let dir: Directory;
  try {
    dir = await Directory.pickDirectoryAsync();
  } catch {
    // The picker rejects when the user backs out.
    return;
  }
  try {
    const name = bookmarksFileName(Date.now());
    const file = dir.createFile(name, 'text/html');
    await file.write(bookmarksToHtml(list));
    showNotice({ message: bookmarkCopy.exportResult.saved(name) }, NOTICE_MS);
  } catch {
    showNotice({ message: bookmarkCopy.exportResult.folder }, NOTICE_MS);
  }
}
