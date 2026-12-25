import { passwordCopy as c } from '../../constants/passwordCopy.ts';
import type { PasswordFailure } from './types.ts';

/** What the button next to the text does. The screen that shows it decides how. */
export type FailureAction = 'settings' | 'edit' | 'retry' | 'retryOrDelete' | 'open' | 'import' | 'pickFile' | 'pickFolder';
export type Failure = { text: string; action?: FailureAction; label?: string };

const LABEL: Record<FailureAction, string> = {
  settings: 'Open settings',
  edit: 'Edit',
  retry: 'Try again',
  retryOrDelete: 'Try again',
  open: 'Open it',
  import: 'Import',
  pickFile: 'Pick a file',
  pickFolder: 'Pick folder',
};

const LINES: Record<string, [string, FailureAction?, string?]> = {
  PW_NO_SCREEN_LOCK: ["Your phone has no screen lock, so Maglev can't keep passwords safe. Set one first.", 'settings'],
  PW_KEY_LOST: ['This password was erased when the screen lock was turned off. Type it again.', 'edit'],
  PW_UNLOCK_FAILED: ["Couldn't check that it's you.", 'retry'],
  PW_UNLOCK_LOCKED: ['Too many tries. Lock your phone, unlock it, and try again.', 'retry'],
  PW_USE_PIN: ['Use your PIN, pattern or password this time.', 'retry'],
  PW_BUSY: ["Your phone didn't open the passwords. Try again.", 'retry'],
  PW_STORE_UNREADABLE: ["Maglev can't read your saved passwords.", 'retryOrDelete'],
  PW_WRITE_FAILED: ["Couldn't save. Your phone may be full. Nothing was changed.", 'retry'],
  PW_GONE: ["This password isn't saved any more."],
  PW_EXISTS: ['That name is already saved for this site.', 'open'],
  PW_BAD_ADDRESS: ['Type a website address, like example.com.'],
  PW_NOT_SECURE: ["This address isn't secure, so Maglev won't save or fill a password for it."],
  PW_EMPTY: ['Type a password.'],
  PW_TOO_LONG: ["That's too long to save."],
  PW_PICK_ACCOUNT: ['Choose which account this is for.'],
  PW_PAGE_CHANGED: ['The page changed, so nothing was filled in. Tap the box again.'],
  PW_OFFER_GONE: ['There is nothing left to save.'],
  PW_OLD_WEBVIEW: ['Update Android System WebView to save and fill in passwords here.'],
  PW_IMPORT_CHANGED: ['Your saved passwords changed. Check this again.', 'import'],
  PW_IMPORT_GONE: ['Pick the file again.', 'pickFile'],
  PW_FILE_UNREADABLE: ["Maglev couldn't read that file.", 'pickFile', 'Pick another file'],
  PW_FILE_EMPTY: ['There are no passwords in that file.', 'pickFile', 'Pick another file'],
  PW_FILE_TOO_BIG: ['That file is too big.', 'pickFile', 'Pick another file'],
  PW_FILE_LOCKED: ['That file is locked with a password. Export it again without one.', 'pickFile', 'Pick another file'],
  PW_FILE_NOT_PASSWORDS: ['That file has no address, name and password columns.', 'pickFile', 'Pick another file'],
  PW_UNDO_GONE: ["This import can't be undone any more."],
  PW_EXPORT_FAILED: ["Couldn't write the file. Pick another folder.", 'pickFolder'],
  PW_NOT_AVAILABLE: ['Saved passwords need the Android app.'],
};

/** The person closed the prompt, or the phone's app took over meanwhile: nothing to say. */
const QUIET = new Set(['PW_UNLOCK_CANCELLED', 'PW_NOT_IN_CHARGE']);

/**
 * What a failed call says and offers. Null: say nothing. A file has several ways to be wrong under one code, so its
 * text comes with the reply; any other text in a reply is never shown.
 */
export function failure(reply: PasswordFailure): Failure | null {
  if (QUIET.has(reply.code)) return null;
  const line = LINES[reply.code];
  if (!line) return { text: c.unknownError };
  const [text, action, label] = line;
  const own = reply.code.startsWith('PW_FILE_') && reply.message ? reply.message : text;
  return { text: own, action, label: label ?? (action && LABEL[action]) };
}
