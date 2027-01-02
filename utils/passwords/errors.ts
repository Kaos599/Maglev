import { RELINK, allFilesAccessCopy, sessionCopy } from '../../constants/copy.ts';
import { accountControlsCopy } from '../../constants/accountControlsCopy.ts';
import { passwordCopy as c } from '../../constants/passwordCopy.ts';
import { PERMISSION_TEXT } from '../downloadCopy.ts';
import type { PasswordFailure, Reply } from './types.ts';

/** What the button next to the text does. The screen that shows it decides how. */
export type FailureAction = 'settings' | 'edit' | 'retry' | 'open' | 'import' | 'pickFile' | 'pickFolder';
export type Failure = { text: string; action?: FailureAction; label?: string };

const words = accountControlsCopy.passwordFailure;

const LABEL: Record<FailureAction, string> = {
  settings: c.page.noLock.action,
  edit: c.entry.edit,
  retry: c.tryAgain,
  open: words.labels.open,
  import: words.labels.import,
  pickFile: words.labels.pickFile,
  pickFolder: words.labels.pickFolder,
};

const LINES: Record<string, [string, FailureAction?, string?]> = {
  PW_NO_SCREEN_LOCK: [c.page.noLock.body, 'settings'],
  PW_KEY_LOST: [c.entry.lost, 'edit'],
  PW_UNLOCK_FAILED: [words.unlockFailed, 'retry'],
  PW_UNLOCK_LOCKED: [words.unlockLocked, 'retry'],
  PW_USE_PIN: [words.usePin, 'retry'],
  PW_BUSY: [c.page.busy.body, 'retry'],
  PW_STORE_UNREADABLE: [words.storeUnreadable, 'retry'],
  PW_WRITE_FAILED: [words.writeFailed, 'retry'],
  PW_CLEAR_PARTIAL: [words.clearPartial, 'retry'],
  PW_CLEAR_CHANGED: [words.clearChanged, 'retry'],
  PW_GONE: [words.gone],
  PW_EXISTS: [words.exists, 'open'],
  PW_BAD_ADDRESS: [words.badAddress({ example: c.add.addressPlaceholder })],
  PW_NOT_SECURE: [words.notSecure],
  PW_EMPTY: [words.empty],
  PW_TOO_LONG: [words.tooLong],
  PW_PICK_ACCOUNT: [words.pickAccount],
  PW_PAGE_CHANGED: [words.pageChanged],
  PW_OFFER_GONE: [words.offerGone],
  PW_OLD_WEBVIEW: [c.page.oldWebView.body],
  PW_IMPORT_CHANGED: [c.import.changed, 'import'],
  PW_IMPORT_GONE: [words.importGone, 'pickFile'],
  PW_FILE_UNREADABLE: [words.fileUnreadable, 'pickFile', words.labels.pickAnother],
  PW_FILE_EMPTY: [words.fileEmpty, 'pickFile', words.labels.pickAnother],
  PW_FILE_TOO_BIG: [words.fileTooBig, 'pickFile', words.labels.pickAnother],
  PW_FILE_LOCKED: [words.fileLocked, 'pickFile', words.labels.pickAnother],
  PW_FILE_NOT_PASSWORDS: [words.fileNotPasswords, 'pickFile', words.labels.pickAnother],
  PW_UNDO_GONE: [words.undoGone],
  PW_EXPORT_FAILED: [words.exportFailed, 'pickFolder'],
  PW_NOT_AVAILABLE: [words.needsAndroid],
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
      return allFilesAccessCopy.heldSentence;
    default:
      return failure(reply)?.text ?? null;
  }
}
