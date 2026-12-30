import { collectScheduledBackup, verifiedScheduledBackup, type ScheduledRun } from './scheduled.ts';

type DocumentRef = { id: string; fileName?: string; folderName?: string };
type VerifiedCopy = DocumentRef & { verifiedAt: number; fingerprint: string };

type Rotation = {
  safeguard?: VerifiedCopy | null;
  current: VerifiedCopy | null;
  pending: DocumentRef | null;
  cleanup: DocumentRef | null;
};

/** The caller holds a single worker lease across recovery, collection and publication. */
type BackupStore = {
  load(): Promise<Rotation & { enabled: boolean; revision: number }>;
  // Create a distinct empty document. IDs are provider identities, never display names.
  create(): Promise<DocumentRef>;
  // Record only if still enabled at the same revision with no outstanding work.
  savePending(revision: number, candidate: DocumentRef): Promise<boolean>;
  // Check the pending identity and active revision at writer open. Never fall back to plaintext.
  writeAndClose(candidate: DocumentRef, serialized: string, revision: number): Promise<boolean>;
  // Reopen and authenticate the encrypted document. Rotation checks the returned plaintext.
  readVerified(candidate: DocumentRef): Promise<{ identity: DocumentRef; serialized: string; fingerprint: string } | null>;
  now(): number;
  // Check consent and both identities in the same transaction that changes the journal.
  commit(
    revision: number,
    expected: { current: VerifiedCopy | null; pending: DocumentRef; safeguard: VerifiedCopy | null },
    next: Rotation,
  ): Promise<boolean>;
  // Unreadable or revoked access cannot establish that a document is gone.
  retainLegacy?(current: VerifiedCopy, cleanup: DocumentRef): Promise<boolean>;
  retainPartial?(document: DocumentRef): Promise<boolean>;
  confirmedAbsent(document: DocumentRef): Promise<boolean>;
  // True only for confirmed absence or removal of the unchanged, owned copy.
  removeIfUnchanged(document: DocumentRef): Promise<boolean>;
  // Only acknowledge the matching journal entry and report whether the journal is clear.
  clearCleanup(document: DocumentRef): Promise<boolean>;
};

async function discard(store: BackupStore, document: DocumentRef) {
  if (!(await store.removeIfUnchanged(document))) return false;
  return store.clearCleanup(document);
}

/** Keep the last good copy until its replacement is durable and verified. */
export async function publishPeriodicBackup(
  store: BackupStore,
  { revision, collect, options }: ScheduledRun,
) {
  const ready = (state: Awaited<ReturnType<BackupStore['load']>>) =>
    state.enabled && state.revision === revision && !state.pending && !state.cleanup;
  if (!ready(await store.load())) return 'skipped';
  const serialized = await collectScheduledBackup(collect, options);
  const state = await store.load();
  if (!ready(state)) return 'skipped';

  const { current, safeguard = null } = state;
  const pending = await store.create();
  if (!pending.id || pending.id === current?.id || pending.id === safeguard?.id) return 'unverified';
  if (!(await store.savePending(revision, pending))) return 'skipped';

  if (!(await store.writeAndClose(pending, serialized, revision))) return 'skipped';
  const checked = await store.readVerified(pending);
  if (!checked?.fingerprint || checked.identity.id !== pending.id || checked.serialized !== serialized) return 'unverified';

  const copy = { ...pending, verifiedAt: store.now(), fingerprint: checked.fingerprint };
  // A legacy copy may be inaccessible after changing folders. Leave it alone in either case.
  const seed = !safeguard && current && await confirmCopy(store, current) === 'verified' ? current : copy;
  const cleanup = safeguard && current?.id !== safeguard.id ? current : null;
  const saved = await store.commit(revision, { current, pending, safeguard }, {
    safeguard: safeguard ?? seed,
    current: copy,
    pending: null,
    cleanup,
  });
  if (!saved) return 'skipped';
  if (await confirmCopy(store, copy) !== 'verified') return cleanup ? 'cleanup-pending' : 'unverified';
  if (cleanup && !(await discard(store, cleanup))) return 'cleanup-pending';
  return 'saved';
}

// A provider can return different, valid content for the same document after a restart.
async function confirmCopy(store: BackupStore, copy: VerifiedCopy): Promise<'unavailable' | 'rejected' | 'verified'> {
  if (!copy.id || !copy.fingerprint) return 'unavailable';
  const checked = await store.readVerified(copy);
  if (!checked?.serialized || checked.identity.id !== copy.id || checked.fingerprint !== copy.fingerprint) return 'unavailable';
  try {
    verifiedScheduledBackup(checked.serialized);
    return 'verified';
  } catch {
    return 'rejected';
  }
}

/** Reconcile the journal under the worker lease after commit or on restart. */
export async function recoverPeriodicBackup(store: BackupStore) {
  const { current, pending, cleanup, safeguard } = await store.load();
  if (pending && cleanup) return false;
  const abandoned = pending ?? cleanup;
  if (!abandoned) return true;
  if (!abandoned.id || abandoned.id === current?.id || abandoned.id === safeguard?.id) return false;
  if (pending && await store.retainPartial?.(pending)) return true;
  if (cleanup) {
    const result = current && await confirmCopy(store, current);
    if (result === 'verified') return discard(store, cleanup);
    // An older worker could commit a salvage-only archive. Cancel the deletion without touching either file.
    if (result === 'rejected' && !safeguard && current && store.retainLegacy) {
      return store.retainLegacy(current, cleanup);
    }
    // A crash can follow deletion but precede the journal update. Never try a second delete here.
    return (await store.confirmedAbsent(cleanup)) && store.clearCleanup(cleanup);
  }
  return discard(store, abandoned);
}
