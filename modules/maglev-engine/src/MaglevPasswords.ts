import { Platform, requireOptionalNativeModule } from 'expo-modules-core';
import { accountControlsCopy } from '../../../constants/accountControlsCopy.ts';
import { passwordCopy as passwordWords } from '../../../constants/passwordCopy.ts';
import type { DownloadOptions } from './MaglevEngine.types';

// Maglev's own saved passwords (handbook/engine-boundary.md, "Saved passwords"). Native side: PasswordModulePart.kt.
// Every call resolves. A failure's text is one of the fixed lines there and never an exception's own message. Only the
// calls that say so carry a password; nothing here keeps or logs one.

export type PasswordCharge = 'phone' | 'maglev';
/** `retryAfterSecs`: only from `passwordSignInDownload`, while a busy site is left alone. */
export type PasswordFailure = { ok: false; code: string; message?: string; details?: Record<string, unknown>; retryAfterSecs?: number };
export type PasswordReply<T = object> = ({ ok: true } & T) | PasswordFailure;

let Native: any = null;
try {
  Native = Platform.OS === 'android' ? requireOptionalNativeModule('MaglevEngine') : null;
} catch {
  Native = null;
}

const UNAVAILABLE: PasswordFailure = { ok: false, code: 'PW_NOT_AVAILABLE', message: accountControlsCopy.passwordFailure.needsAndroid };
const BUSY: PasswordFailure = { ok: false, code: 'PW_BUSY', message: passwordWords.page.busy.body };

async function callNative<T = object>(name: string, ...args: unknown[]): Promise<PasswordReply<T>> {
  if (typeof Native?.[name] !== 'function') return UNAVAILABLE;
  try {
    return (await Native[name](...args)) as PasswordReply<T>;
  } catch {
    // Expo rejects an argument of the wrong type with a message that can quote it, so the message goes no further.
    return BUSY;
  }
}

export type PasswordsStatus = {
  inCharge: PasswordCharge;
  chosen: PasswordCharge | null;
  phoneApp: { set: boolean; name: string | null };
  canSave: boolean;
  whyNot: string | null;
  asking: boolean;
  firstLine: boolean;
  saved: number;
  lost: number;
  never: number;
  /** What undoing the last import would do now: passwords that go, and entries that get their old one back. */
  undo: { at: number; added: number; replaced: number } | null;
  revision: number;
  /** Null means the preceding Clear has not been confirmed; missing on older native builds. */
  oldClearPending?: boolean | null;
  /** Legacy cleanup was acknowledged, but the foreground has not verified the empty vault yet. */
  oldClearReviewPending?: boolean;
  /** Whether the saved and never counts were actually read. */
  oldClearSavedKnown?: boolean;
};
export type PasswordRow = {
  id: string;
  origin: string;
  host: string;
  username: string;
  realm: string | null;
  lost: boolean;
  hasPrevious: boolean;
  worked: boolean;
  addedBy: 'page' | 'box' | 'hand' | 'import';
  changedAt: number;
  usedAt: number | null;
};
export type PasswordFillName = { id: string; username: string; origin: string; realm: string | null; lost: boolean };
/** A saved name of the very address and area that ask for a download's sign-in. */
export type PasswordDownloadName = { id: string; username: string };
/**
 * A sign-in box of the page has the focus and this site has something saved. Names only, never a password. fillId stands
 * for one tab, one document and one box; null when the box lost the focus or the page went away.
 */
export type PasswordFillEvent = { fillId: string; origin: string; names: PasswordFillName[] } | { fillId: null };
/** The person is in a sign-in box and no names come for it. Only until the line about who is in charge was shown once. */
export type PasswordChargeEvent = { inCharge: PasswordCharge };
export type PasswordOffer = {
  offerId: string;
  kind: 'save' | 'update' | 'new';
  origin: string;
  username: string;
  accounts: { id: string; username: string }[];
};
export type PasswordOfferAnswer = { answer: 'save' | 'notNow' | 'never'; username?: string; entryId?: string };
export type PasswordImportPreview = {
  importId: string;
  new: number;
  same: number;
  /** At most 500 rows; the counts beside the lists are the whole. */
  differs: { origin: string; username: string; realm: string | null }[];
  differsCount: number;
  leftOut: { line: number; why: string; origin: string | null; title: string }[];
  leftOutCounts: Record<string, number>;
  repeated: number;
  severalAccounts: number;
  alsoHas: Record<string, number>;
  cut: boolean;
};
export type PasswordImportDiffers = 'keep' | 'replace';
/**
 * Something in the file isn't in Maglev when keepFileFirst is true: deleting it could lose the only copy. undo: as in the
 * status. An entry that got the same password again counts as added, and undoing leaves it alone.
 */
export type PasswordImportResult = {
  added: number; replaced: number; kept: number; same: number; keepFileFirst: boolean; undo: PasswordsStatus['undo'];
};
export type PasswordFileDeleted = 'deleted' | 'notAllowed' | 'failed';

export const passwordsStatus = () => callNative<PasswordsStatus>('passwordsStatus');
export const passwordsSetCharge = (who: PasswordCharge) => callNative<PasswordsStatus>('passwordsSetCharge', who);
export const passwordsSetAsking = (on: boolean) => callNative('passwordsSetAsking', on);
export const passwordsLineShown = () => callNative('passwordsLineShown');
export const passwordsList = () => callNative<{ entries: PasswordRow[]; never: string[] }>('passwordsList');
/** Carries the password the person typed. */
export const passwordAdd = (e: { address: string; username: string; password: string }) =>
  callNative<{ id: string }>('passwordAdd', e.address, e.username, e.password);
/** Answers with one password, after an unlock. */
export const passwordShow = (id: string) => callNative<{ password: string }>('passwordShow', id);
export const passwordCopy = (id: string) => callNative('passwordCopy', id);
/** Answers with one password, after an unlock. */
export const passwordEditBegin = (id: string) =>
  callNative<{ ticket: string; username: string; password: string | null }>('passwordEditBegin', id);
/** Carries the password the person typed, or null to keep the saved one. */
export const passwordEditSave = (ticket: string, e: { username: string; password: string | null }) =>
  callNative('passwordEditSave', ticket, e.username, e.password);
export const passwordEditDrop = (ticket: string) => callNative('passwordEditDrop', ticket);
export const passwordRestorePrevious = (id: string) => callNative('passwordRestorePrevious', id);
export const passwordDelete = (id: string) => callNative('passwordDelete', id);
export const passwordsNeverRemove = (origin: string) => callNative('passwordsNeverRemove', origin);
/** Clears only the vault revision reviewed before the unlock. */
export const passwordsClear = (expectedRevision: number) => callNative<{ removed: number }>('passwordsClear', expectedRevision);
/** Deletes a store that can't be read for good, and nothing else. The native side reads it again after the unlock. */
export const passwordsClearUnreadable = () => callNative('passwordsClearUnreadable');

/** Completes only the foreground check. Never deletes passwords. */
export const passwordsFinishClearReview = (expectedRevision: number) => callNative('passwordsFinishClearReview', expectedRevision);

export const passwordOffer = () => callNative<{ offer: PasswordOffer | null }>('passwordOffer');
export const passwordOfferSeen = (offerId: string) => callNative('passwordOfferSeen', offerId);
/** Answers with the password of the sent form. Asks for the unlock unless the person typed it a moment ago; always where Maglev filled one in. */
export const passwordOfferShow = (offerId: string) => callNative<{ password: string }>('passwordOfferShow', offerId);
export const passwordOfferAnswer = (offerId: string, a: PasswordOfferAnswer) =>
  callNative<{ id?: string; result?: 'saved' | 'updated' | 'same' }>('passwordOfferAnswer', offerId, a.answer, a.username ?? null, a.entryId ?? null);
export const passwordFill = (fillId: string, entryId: string, otherAddress = false) =>
  callNative('passwordFill', fillId, entryId, otherAddress);
export const passwordsForSite = (origin: string) =>
  callNative<{ names: PasswordFillName[]; canSave: boolean; inCharge: PasswordCharge }>('passwordsForSite', origin);

/** `answered` is false when the site couldn't be asked, or gave no answer: asking later may bring names. */
export type PasswordDownloadNames = { names: PasswordDownloadName[]; answered: boolean };
/** The saved names that can answer the site of a waiting download. Asks the site, so it can take a while. */
export const passwordsForDownload = (id: string) => callNative<PasswordDownloadNames>('passwordsForDownload', id);
/** The same for a link that isn't a download yet, with the options it was looked up with. */
export const passwordsForLink = (url: string, options: Pick<DownloadOptions, 'allowLan' | 'headers'>) =>
  callNative<PasswordDownloadNames>('passwordsForLink', url, options);
/** The unlock, then one try. A failure can also carry a code of the engine, without a text. */
export const passwordSignInDownload = (id: string, entryId: string) => callNative('passwordSignInDownload', id, entryId);

export const passwordsImportOpen = (uri: string) => callNative<PasswordImportPreview>('passwordsImportOpen', uri);
export const passwordsImportApply = (importId: string, differs: PasswordImportDiffers) =>
  callNative<PasswordImportResult>('passwordsImportApply', importId, differs);
export const passwordsImportDeleteFile = (importId: string) =>
  callNative<{ result: PasswordFileDeleted }>('passwordsImportDeleteFile', importId);
export const passwordsImportDrop = (importId: string) => callNative('passwordsImportDrop', importId);
export const passwordsImportUndo = () => callNative<{ removed: number; restored: number; kept: number }>('passwordsImportUndo');
export const passwordsExport = (folderUri: string) => callNative<{ name: string; count: number; lost: number; unopened: number }>('passwordsExport', folderUri);
/** Hands over the text an early test build kept in SecureStore, unread. */
export const passwordsMoveOld = (raw: string) => callNative<{ moved: number; kept: number }>('passwordsMoveOld', raw);
