/** The shapes of handbook/engine-boundary.md, "Saved passwords". Only the calls marked there carry a password. */
export type Charge = 'phone' | 'maglev';

export type PasswordFailure = { ok: false; code: string; message?: string; details?: Record<string, unknown> };
export type Reply<T = object> = ({ ok: true } & T) | PasswordFailure;

export type PasswordsStatus = {
  inCharge: Charge;
  chosen: Charge | null;
  /** name is null when Android doesn't say which app it is (below Android 9). */
  phoneApp: { set: boolean; name: string | null };
  canSave: boolean;
  whyNot: string | null;
  asking: boolean;
  firstLine: boolean;
  saved: number;
  lost: number;
  never: number;
  undo: { at: number; added: number; replaced: number } | null;
  revision: number;
};

export type PasswordRow = {
  id: string;
  origin: string;
  host: string;
  username: string;
  realm: string | null;
  lost: boolean;
  hasPrevious: boolean;
  /** A sign-in with this password seems to have gone through since it was saved. */
  worked?: boolean;
  addedBy: 'page' | 'box' | 'hand' | 'import';
  changedAt: number;
  usedAt: number | null;
};

export type FillName = { id: string; username: string; origin: string; realm: string | null; lost: boolean };
export type FillEvent = { fillId: string; origin: string; names: FillName[] } | { fillId: null };

export type PasswordOffer = {
  offerId: string;
  kind: 'save' | 'update' | 'new';
  origin: string;
  username: string;
  accounts: { id: string; username: string }[];
};
export type OfferAnswer = { answer: 'save' | 'notNow' | 'never'; username?: string; entryId?: string };

export type ImportPreview = {
  importId: string;
  new: number;
  same: number;
  /** At most 500 rows; the counts beside the lists are the whole. */
  differs: { origin: string; username: string; realm?: string | null }[];
  differsCount?: number;
  leftOut: { line: number; why: string; origin: string | null; title?: string }[];
  leftOutCounts?: Record<string, number>;
  repeated?: number;
  severalAccounts?: number;
  alsoHas?: Record<string, number>;
  cut?: boolean;
};
export type Differs = 'keep' | 'replace';
/** Something in the file isn't in Maglev when keepFileFirst is true: deleting it could lose the only copy. */
export type ImportResult = { added: number; replaced: number; kept: number; same: number; keepFileFirst?: boolean };
export type FileDeleted = 'deleted' | 'notAllowed' | 'failed';

export interface PasswordsApi {
  passwordsStatus(): Promise<Reply<PasswordsStatus>>;
  passwordsSetCharge(who: Charge): Promise<Reply<PasswordsStatus>>;
  passwordsSetAsking(on: boolean): Promise<Reply>;
  passwordsLineShown(): Promise<Reply>;
  passwordsList(): Promise<Reply<{ entries: PasswordRow[]; never: string[] }>>;
  passwordAdd(entry: { address: string; username: string; password: string }): Promise<Reply<{ id: string }>>;
  passwordShow(id: string): Promise<Reply<{ password: string }>>;
  passwordCopy(id: string): Promise<Reply>;
  passwordEditBegin(id: string): Promise<Reply<{ ticket: string; username: string; password: string | null }>>;
  passwordEditSave(ticket: string, entry: { username: string; password: string | null }): Promise<Reply>;
  passwordEditDrop(ticket: string): Promise<Reply>;
  passwordRestorePrevious(id: string): Promise<Reply>;
  passwordDelete(id: string): Promise<Reply>;
  passwordsNeverRemove(origin: string): Promise<Reply>;
  passwordsClear(): Promise<Reply<{ removed: number }>>;
  passwordOffer(): Promise<Reply<{ offer: PasswordOffer | null }>>;
  passwordOfferSeen(offerId: string): Promise<Reply>;
  passwordOfferShow(offerId: string): Promise<Reply<{ password: string }>>;
  passwordOfferAnswer(offerId: string, answer: OfferAnswer): Promise<Reply<{ id?: string; result?: 'saved' | 'updated' | 'same' }>>;
  passwordFill(fillId: string, entryId: string, otherAddress?: boolean): Promise<Reply>;
  passwordsForSite(origin: string): Promise<Reply<{ names: FillName[]; canSave: boolean; inCharge: Charge }>>;
  passwordsImportOpen(uri: string): Promise<Reply<ImportPreview>>;
  passwordsImportApply(importId: string, differs: Differs): Promise<Reply<ImportResult>>;
  passwordsImportDrop(importId: string): Promise<Reply>;
  passwordsImportUndo(): Promise<Reply<{ removed: number; restored: number; kept: number }>>;
  /** Only for an import that was applied, until its page closes. Kotlin remembers which file it was. */
  passwordsImportDeleteFile(importId: string): Promise<Reply<{ result: FileDeleted }>>;
  passwordsExport(folderUri: string): Promise<Reply<{ name: string; count: number; lost: number }>>;
  passwordsMoveOld(raw: string): Promise<Reply<{ moved: number; kept: number }>>;
}
export type PasswordEvents = { onPasswordsChanged: { revision: number }; onPasswordOffer: { offer: PasswordOffer | null } };

/** What the browser view's sign-in calls answer. */
export type BoxAnswer = { accepted: boolean; saved?: 'saved' | 'updated' | 'same' | null; saveCode?: string | null };
export interface PasswordBrowser {
  answerHttpAuth(id: number, username: string | null, password: string, save: boolean): Promise<BoxAnswer | PasswordFailure | boolean>;
  answerHttpAuthSaved(id: number, entryId: string): Promise<BoxAnswer | PasswordFailure>;
}
