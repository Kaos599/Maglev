import { RELINK, allFilesAccessCopy, sessionCopy } from '../../constants/copy.ts';
import { passwordCopy as c } from '../../constants/passwordCopy.ts';
import { PERMISSION_TEXT } from '../downloadCopy.ts';
import type { PasswordFailure, Reply } from './types.ts';

/** What the button next to the text does. The screen that shows it decides how. */
export type FailureAction = 'settings' | 'edit' | 'retry' | 'open' | 'import' | 'pickFile' | 'pickFolder';
export type Failure = { text: string; action?: FailureAction; label?: string };

const LABEL: Record<FailureAction, string> = {
  settings: c.page.noLock.action,
  edit: c.entry.edit,
  retry: c.tryAgain,
  open: 'Open it',
  import: 'Import',
  pickFile: 'Pick a file',
  pickFolder: 'Pick folder',
};

const LINES: Record<string, [string, FailureAction?, string?]> = {
  PW_NO_SCREEN_LOCK: [c.page.noLock.body, 'settings'],
  PW_KEY_LOST: [c.entry.lost, 'edit'],
  PW_UNLOCK_FAILED: ["Couldn't check that it's you.", 'retry'],
  PW_UNLOCK_LOCKED: ['Too many tries. Lock your phone, unlock it, and try again.', 'retry'],
  PW_USE_PIN: ['Use your PIN, pattern or password this time.', 'retry'],
  PW_BUSY: [c.page.busy.body, 'retry'],
  PW_STORE_UNREADABLE: ["Maglev can't read your saved passwords.", 'retry'],
  PW_WRITE_FAILED: ["Couldn't save. Your phone may be full. Nothing was changed.", 'retry'],
  PW_CLEAR_PARTIAL: ["Passwords were removed, but clearing isn't finished. Try again.", 'retry'],
  PW_CLEAR_CHANGED: ['Your saved passwords changed. Check them before clearing again.', 'retry'],
  PW_GONE: ["This password isn't saved any more."],
  PW_EXISTS: ['That name is already saved for this site.', 'open'],
  PW_BAD_ADDRESS: ['Type a website address, like example.com.'],
  PW_NOT_SECURE: ["This address isn't secure, so Maglev won't save or fill a password for it."],
  PW_EMPTY: ['Type a password.'],
  PW_TOO_LONG: ["That's too long to save."],
  PW_PICK_ACCOUNT: ['Choose which account this is for.'],
  PW_PAGE_CHANGED: ['The page changed, so nothing was filled in. Tap the box again.'],
  PW_OFFER_GONE: ['There is nothing left to save.'],
  PW_OLD_WEBVIEW: [c.page.oldWebView.body],
  PW_IMPORT_CHANGED: [c.import.changed, 'import'],
  PW_IMPORT_GONE: ['Pick the file again.', 'pickFile'],
  PW_FILE_UNREADABLE: ["Maglev couldn't read that file.", 'pickFile', 'Pick another file'],
  PW_FILE_EMPTY: ['There are no passwords in that file.', 'pickFile', 'Pick another file'],
  PW_FILE_TOO_BIG: ['That file is too big.', 'pickFile', 'Pick another file'],
  PW_FILE_LOCKED: ['That file is locked with a password. Export it again without one.', 'pickFile', 'Pick another file'],
  PW_FILE_NOT_PASSWORDS: ['That file has no address, name and password columns.', 'pickFile', 'Pick another file'],
  PW_UNDO_GONE: ["This import can't be undone any more."],
  PW_EXPORT_FAILED: ["Couldn't write the file. Pick another folder.", 'pickFolder'],
  PW_NOT_AVAILABLE: [`${c.needsAndroid}.`],
};

/** The person closed the prompt, or the phone's app took over meanwhile: nothing to say. */
const QUIET = new Set(['PW_UNLOCK_CANCELLED', 'PW_NOT_IN_CHARGE']);

/**
 * What a failed call says and offers. Null: say nothing. One code can have several texts, so the one that came with the
 * reply is shown; the table is for a code without one. A code that isn't in the contract shows none of its own text.
 */
export function failure(reply: PasswordFailure): Failure | null {
  if (QUIET.has(reply.code)) return null;
  const line = LINES[reply.code];
  if (!line) return { text: c.unknownError };
  const [text, action, label] = line;
  return { text: reply.message || text, action, label: label ?? (action && LABEL[action]) };
}

/**
 * The one line after a saved name was tapped for a download. Null: it goes on, or the person closed the prompt. The first two
 * codes come only for a password that the site got and refused, so nobody is sent to check a good one.
 * `gaveLink`: the download has a link you gave that nothing has proven yet, so that link leads to the other file.
 */
export function signInLine(reply: Reply, gaveLink = false): string | null {
  if (reply.ok) return null;
  // Nothing goes out before that time is over, so "try again" alone would be wrong.
  if (reply.retryAfterSecs) return sessionCopy.stripWait(reply.retryAfterSecs);
  switch (reply.code) {
    case 'AUTH_REQUIRED':
    case 'LINK_REFUSED':
      return c.download.refused;
    case 'SITE_CHECK':
      return sessionCopy.check.title;
    case 'BLOCKED':
      return RELINK.blocked;
    case 'FILE_CHANGED':
      return gaveLink ? c.download.wrongLink : c.download.otherFile;
    // Nothing could be compared, so nobody knows whether that link is another file.
    case 'ADD_AGAIN':
      return RELINK.addAgain;
    // The bytes on disk may all still be there, so nobody should remove the download.
    case 'STORAGE_UNAVAILABLE':
      return RELINK.storageFailed;
    case 'PERMISSION':
      return PERMISSION_TEXT;
    case 'ALL_FILES_ACCESS_OFF':
      return `${allFilesAccessCopy.held}.`;
    default:
      return failure(reply)?.text ?? null;
  }
}
