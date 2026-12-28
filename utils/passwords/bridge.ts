/**
 * The one door from the screens to Maglev's saved passwords (handbook/engine-boundary.md, "Saved passwords"). Every call
 * resolves; without the native store it answers PW_NOT_AVAILABLE. Nothing here keeps, logs or copies a reply.
 */
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as SecureStore from 'expo-secure-store';
import * as engine from 'maglev-engine';
import type { PasswordEvents, PasswordsApi } from './types';

type Events = { addListener<K extends keyof PasswordEvents>(name: K, fn: (e: PasswordEvents[K]) => void): { remove(): void } };

let source: Omit<PasswordsApi, 'passwordsClear'> & { passwordsClear: (revision: number) => ReturnType<PasswordsApi['passwordsClear']> } = engine;
let events: Events | null = null;
if (__DEV__ && Platform.OS === 'web') {
  // Development only: Metro drops this branch, and the file with it, from a release bundle.
  source = events = (require('./mock.ts') as typeof import('./mock')).mockPasswords;
} else {
  try {
    events = requireOptionalNativeModule('MaglevEngine') as Events | null;
  } catch {
    events = null;
  }
}

const OLD_SIGN_INS = 'browser.httpAuth';
const CLEAR_COMPLETE = '__maglev_clear_complete__';
const WRITE_FAILED = { ok: false, code: 'PW_WRITE_FAILED' } as const;
const BUSY = { ok: false, code: 'PW_BUSY' } as const;
const PARTIAL = { ok: false, code: 'PW_CLEAR_PARTIAL', message: "Passwords were removed, but clearing isn't finished. Check your saved passwords and try again." } as const;
const CHANGED = { ok: false, code: 'PW_CLEAR_PARTIAL', message: 'Passwords were cleared, but newer passwords or exceptions may remain. Check them first. Clearing again removes all saved passwords and exceptions.' } as const;
const UNREADABLE = { ok: false, code: 'PW_STORE_UNREADABLE' } as const;
const REFUSED = { ok: false, code: 'PW_CLEAR_CHANGED' } as const;
const UNCERTAIN = { ok: false, code: 'PW_CLEAR_PARTIAL', message: "A previous clear wasn't confirmed. Passwords may have been removed. Check them first. Clearing again removes all saved passwords and exceptions." } as const;

// Keep a foreground Clear and restart cleanup in order. A second Clear tap joins the first one.
let pendingWork: Promise<void> = Promise.resolve();
let clearing: ReturnType<PasswordsApi['passwordsClear']> | null = null;
type ClearReply = Awaited<ReturnType<PasswordsApi['passwordsClear']>>;
let recovering: Promise<ClearReply | null> | null = null;
// A background acknowledgement still needs a foreground check. Only a foreground
// notice can turn a later, separate tap into a fresh request for the native unlock.
type FollowUp = 'retry' | { kind: 'verify' | 'finishingReview' | 'warned' | 'refused'; state: ClearState };
let followUp: FollowUp | undefined;
function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const next = pendingWork.then(work, work);
  pendingWork = next.then(() => {}, () => {});
  return next;
}

type ClearState = { unreadable: boolean; pending: boolean | null; review: boolean; saved: number | null; never: number | null; revision: number | null };
async function clearState(): Promise<ClearState | undefined> {
  try {
    const status = await source.passwordsStatus();
    if (!status.ok) return undefined;
    const pending = status.oldClearPending;
    const review = status.oldClearReviewPending;
    if (pending !== null && typeof pending !== 'boolean') return undefined;
    if (typeof review !== 'boolean' || (review && pending !== false)) return undefined;
    const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
    const known = status.oldClearSavedKnown === true;
    return { unreadable: status.whyNot === 'PW_STORE_UNREADABLE', pending, review, saved: known && valid(status.saved) ? status.saved : null,
      never: known && valid(status.never) ? status.never : null,
      revision: known && valid(status.revision) ? status.revision : null };
  } catch {
    return undefined;
  }
}

async function finishOldClear() {
  try {
    await SecureStore.deleteItemAsync(OLD_SIGN_INS);
    return await source.passwordsMoveOld(CLEAR_COMPLETE);
  } catch {
    return WRITE_FAILED;
  }
}

/** Continue only a Clear the native store already completed, never a normal legacy migration. */
export function finishPendingPasswordClear(): Promise<void> {
  if (Platform.OS !== 'android') return Promise.resolve();
  if (recovering) return recovering.then(() => {});
  const work: Promise<ClearReply | null> = inOrder(async () => {
    const state = await clearState();
    if (state?.pending !== true) return null;
    followUp = 'retry';
    if (!(await finishOldClear()).ok) return PARTIAL;
    followUp = { kind: 'verify', state };
    return { ok: true as const, removed: 0 };
  }).catch(() => PARTIAL);
  recovering = work;
  void work.then(() => { if (recovering === work) recovering = null; });
  return work.then(() => {});
}

/** A notice applies only to the vault the person was asked to review. */
function notice(state: ClearState): ClearReply {
  followUp = { kind: 'warned', state };
  return state.pending === null ? UNCERTAIN : CHANGED;
}

function sameVault(a: ClearState, b: ClearState): boolean {
  return a.saved !== null && a.never !== null && a.revision !== null &&
    a.saved === b.saved && a.never === b.never && a.revision === b.revision;
}

function clearInOrder(): Promise<ClearReply> {
  return inOrder(async () => {
    const state = await clearState();
    if (!state) return followUp === 'retry' ? PARTIAL : BUSY;
    // Nobody can review it, so trying again never helps here. passwordsClearUnreadable is the way out.
    if (state.unreadable) return UNREADABLE;
    if (state.pending === true) return finishClear(state, { ok: true, removed: 0 });

    if (followUp && followUp !== 'retry' && (followUp.kind === 'warned' || followUp.kind === 'refused')) {
      if (state.pending !== followUp.state.pending || state.review !== followUp.state.review || !sameVault(state, followUp.state)) {
        if (followUp.kind === 'refused') { followUp = { kind: 'refused', state }; return REFUSED; }
        return notice(state);
      }
    } else {
      // After restart an incomplete marker proves neither unlink nor completion.
      // Even an empty document cannot grant permission to remove the old copy.
      if (state.pending === null || followUp === 'retry') return notice(state);
      if (followUp) return verifyClear(followUp.state, state, { ok: true, removed: 0 });
      // Acknowledgement survives process death. The notice never does.
      if (state.review) return verifyClear(state, state, { ok: true, removed: 0 });
    }

    if (state.revision === null || state.saved === null || state.never === null) return BUSY;
    const result = await source.passwordsClear(state.revision);
    if (!result.ok && result.code === 'PW_CLEAR_CHANGED') {
      const current = await clearState();
      followUp = { kind: 'refused', state: current ?? state };
      return result;
    }
    return afterNativeClear(result);
  }).catch(() => followUp === 'retry' ? PARTIAL : BUSY);
}

/** The steps after the native store is gone are the same for both ways to clear. */
async function afterNativeClear(result: ClearReply): Promise<ClearReply> {
  if (!result.ok) {
    if (result.details?.clearUnconfirmed !== true) return result;
    followUp = 'retry';
    return PARTIAL;
  }
  followUp = 'retry';
  const before = await clearState();
  if (before?.pending !== true) return PARTIAL;
  return finishClear(before, result);
}

/**
 * Deletes a store that Maglev can't read for good. The native side decides that from a new read, so nothing here has to be
 * known first. Tried again after a deletion that wasn't finished, it only finishes that one.
 */
function clearUnreadable(): Promise<ClearReply> {
  return inOrder(async () => {
    const state = await clearState();
    if (state && !state.unreadable && state.pending === true) return finishClear(state, { ok: true, removed: 0 });
    if (state && !state.unreadable && state.review) return verifyClear(state, state, { ok: true, removed: 0 });
    const result = await source.passwordsClearUnreadable();
    return afterNativeClear(result.ok ? { ok: true, removed: 0 } : result);
  }).catch(() => followUp === 'retry' ? PARTIAL : BUSY);
}

/** Called only with a confirmed marker. A failed final status read leaves the check for the next tap. */
async function finishClear(before: ClearState, result: Extract<ClearReply, { ok: true }>): Promise<ClearReply> {
  followUp = 'retry';
  if (!(await finishOldClear()).ok) return PARTIAL;
  followUp = { kind: 'verify', state: before };
  const after = await clearState();
  return after?.pending === false ? verifyClear(before, after, result) : PARTIAL;
}

async function verifyClear(before: ClearState, after: ClearState, result: Extract<ClearReply, { ok: true }>): Promise<ClearReply> {
  if (before.revision === null || before.saved !== 0 || before.never !== 0 || !sameVault(before, after)) {
    return notice(after);
  }
  // Native rechecks emptiness under the vault lock. A save after the last
  // status read must keep the obligation alive across another restart.
  if (after.review) {
    followUp = { kind: 'finishingReview', state: before };
    const reply = await source.passwordsFinishClearReview(before.revision).catch(() => null);
    if (!reply?.ok) {
      const checked = await clearState();
      if (!checked || checked.pending !== false) return PARTIAL;
      if (!sameVault(before, checked)) return notice(checked);
      if (checked.review) return PARTIAL;
    }
  } else if (followUp === 'retry' || followUp?.kind !== 'finishingReview') {
    return PARTIAL;
  }
  followUp = undefined;
  return result;
}

function clearPasswords(): ReturnType<PasswordsApi['passwordsClear']> {
  if (Platform.OS !== 'android') return source.passwordsClear(0);
  if (clearing) return clearing;
  const work = recovering ? recovering.then((result) => {
    if (result && !result.ok) return result;
    return clearInOrder();
  }) : clearInOrder();
  clearing = work;
  void work.then(() => { if (clearing === work) clearing = null; });
  return work;
}

export const passwordsApi: PasswordsApi = { ...source, passwordsClear: clearPasswords,
  passwordsClearUnreadable: () => (Platform.OS === 'android' ? clearUnreadable() : source.passwordsClearUnreadable()) };

export function onPasswordEvent<K extends keyof PasswordEvents>(name: K, fn: (e: PasswordEvents[K]) => void): () => void {
  try {
    const sub = events?.addListener(name, fn);
    return () => sub?.remove();
  } catch {
    return () => {};
  }
}
