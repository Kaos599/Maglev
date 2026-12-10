/**
 * Device glue for moving bookmarks in and out as a file. The parsing and merging are pure (bookmarkFile.ts, bookmarks.ts);
 * this file only picks the file, reads it and says what happened.
 *
 * Read: expo-document-picker `getDocumentAsync` (copies to cache), then `File.text()`; a Safari ZIP goes to the engine's
 * `readZipEntryText`. The cache copy is deleted when the read ends. Save: `Directory.pickDirectoryAsync()`, `createFile`,
 * `write` (the same as backup).
 */
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File } from 'expo-file-system';
import { maglevEngine } from 'maglev-engine';
import { bookmarkCopy } from '../../constants/bookmarkCopy';
import { BOOKMARK_UNDO_MS, type ShowNotice } from '../../components/browser/bookmarkActions';
import { BOOKMARK_CAP, importBookmarkLinks, listBookmarks } from './bookmarks';
import { FILE_LINK_LIMIT, bookmarksFileName, bookmarksToHtml, parseBookmarkFile } from './bookmarkFile';

/** The biggest bookmarks file read, HTML or the one entry of a ZIP. Parsing runs on the JS thread, so it stays modest. */
export const IMPORT_MAX_BYTES = 10 * 1024 * 1024;

const copy = bookmarkCopy.importResult;
const NOTICE_MS = 5000;
/** The "Importing" notice is replaced by the result; this only bounds it if something goes wrong in between. */
const IMPORTING_MS = 30000;

const tooBig = (bytes: number | null | undefined, limit: number) => typeof bytes === 'number' && bytes > limit;

/** A size the picker didn't report (some providers leave it out) is read from the cache copy. */
function sizeOf(asset: DocumentPicker.DocumentPickerAsset): number | null {
  if (typeof asset.size === 'number') return asset.size;
  try {
    const s = new File(asset.uri).size;
    return typeof s === 'number' ? s : null;
  } catch {
    return null;
  }
}

/** Reads the picked file's HTML, or says why it can't be used. */
async function readAsset(asset: DocumentPicker.DocumentPickerAsset): Promise<{ html: string } | { message: string }> {
  const size = sizeOf(asset);
  const looksZip = /\.zip$/i.test(asset.name ?? '') || /zip/i.test(asset.mimeType ?? '');
  try {
    if (!looksZip) {
      if (tooBig(size, IMPORT_MAX_BYTES)) return { message: copy.tooBig };
      const text = await new File(asset.uri).text();
      // A ZIP renamed or sent without a name still starts with "PK".
      if (!text.startsWith('PK')) return { html: text };
    }
    // A ZIP holds other files too, so its own size gets more room than the one entry read from it.
    if (tooBig(size, IMPORT_MAX_BYTES * 2)) return { message: copy.tooBig };
    const zip = await maglevEngine.readZipEntryText(asset.uri, 'Bookmarks', IMPORT_MAX_BYTES);
    if (zip.ok) return { html: zip.text };
    if (zip.code === 'ZIP_ENTRY_NOT_FOUND') return { message: copy.zipNoEntry };
    if (zip.code === 'ZIP_ENTRY_TOO_BIG') return { message: copy.tooBig };
    if (zip.code === 'ZIP_UNREADABLE') return { message: copy.zipUnreadable };
    // ENGINE_UNAVAILABLE (module not attached), UNSUPPORTED (no native build) or anything unexpected.
    return { message: copy.unreadable };
  } catch {
    return { message: copy.unreadable };
  }
}

let importing = false;

/** Pick, read and merge. Shows one notice with the outcome; nothing when the picker was closed. */
export async function importBookmarksFromFile(showNotice: ShowNotice): Promise<void> {
  if (importing) return;
  importing = true;
  let cacheUri: string | null = null;
  try {
    const again = () => void importBookmarksFromFile(showNotice);
    const fail = (message: string) => showNotice({ message, actionLabel: copy.pickAnother, onAction: again }, NOTICE_MS);
    let res: DocumentPicker.DocumentPickerResult;
    try {
      res = await DocumentPicker.getDocumentAsync({
        type: ['text/html', 'application/zip', 'application/x-zip-compressed', 'application/octet-stream', '*/*'],
        copyToCacheDirectory: true,
      });
    } catch {
      // The picker reports closing it as `canceled`, so a rejection is a real failure (no picker app, no permission).
      fail(copy.unreadable);
      return;
    }
    if (res.canceled || !res.assets?.length) return;
    const asset = res.assets[0];
    cacheUri = asset.uri;
    showNotice({ message: copy.importing }, IMPORTING_MS);
    // Let the notice paint before the read and the parse hold the JS thread.
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
    const picked = await readAsset(asset);
    if ('message' in picked) {
      fail(picked.message);
      return;
    }
    const parsed = parseBookmarkFile(picked.html);
    if (parsed.kind === 'notBookmarks') {
      fail(copy.notBookmarks);
      return;
    }
    if (parsed.links.length === 0) {
      fail(copy.empty);
      return;
    }
    const r = importBookmarkLinks(parsed.links);
    const tail = parsed.truncated ? copy.fileTooLong(FILE_LINK_LIMIT) : '';
    if (r.added > 0) {
      const undo = r.undo;
      showNotice(
        {
          message: copy.added(r.added, r.duplicates, r.overCap, BOOKMARK_CAP, parsed.truncated ? FILE_LINK_LIMIT : 0),
          actionLabel: bookmarkCopy.notices.undo,
          onAction: () => {
            undo?.();
          },
        },
        BOOKMARK_UNDO_MS,
      );
    } else {
      showNotice({ message: (r.overCap > 0 ? copy.full(BOOKMARK_CAP) : copy.allThere(r.duplicates)) + tail }, NOTICE_MS);
    }
  } finally {
    importing = false;
    if (cacheUri) {
      try {
        new File(cacheUri).delete();
      } catch {
        // Already gone, or not ours to delete: the cache is cleared by Android anyway.
      }
    }
  }
}

/** True when the folder picker rejected because the user closed it. */
const pickerCancelled = (e: unknown) => /cancel/i.test(String((e as { code?: unknown })?.code ?? '') + String((e as { message?: unknown })?.message ?? ''));

/** Writes every bookmark to a folder the user picks. Says what happened; nothing when the picker was closed. */
export async function exportBookmarksToFile(showNotice: ShowNotice): Promise<void> {
  const list = listBookmarks();
  if (list.length === 0) return;
  const again = () => void exportBookmarksToFile(showNotice);
  const R = bookmarkCopy.exportResult;
  let dir: Directory;
  try {
    dir = await Directory.pickDirectoryAsync();
  } catch (e) {
    if (!pickerCancelled(e)) showNotice({ message: R.picker, actionLabel: R.pickFolder, onAction: again }, NOTICE_MS);
    return;
  }
  try {
    const name = bookmarksFileName(Date.now());
    const file = dir.createFile(name, 'text/html');
    await file.write(bookmarksToHtml(list));
    // The folder may already hold that name, in which case the file was saved under another one.
    showNotice({ message: R.saved(file.name || name) }, NOTICE_MS);
  } catch {
    showNotice({ message: R.folder, actionLabel: R.pickFolder, onAction: again }, NOTICE_MS);
  }
}
