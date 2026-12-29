import { collectScheduledBackup, type ScheduledRun } from './scheduled.ts';

type DocumentRef = { id: string };
type VerifiedCopy = DocumentRef & { verifiedAt: number; fingerprint: string };

type Rotation = {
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
  // Reopen the encrypted document, authenticate it and parse the backup before returning.
  readVerified(candidate: DocumentRef): Promise<{ identity: DocumentRef; serialized: string; fingerprint: string } | null>;
  now(): number;
  // Check consent and both identities in the same transaction that changes the journal.
  commit(
    revision: number,
    expected: { current: VerifiedCopy | null; pending: DocumentRef },
    next: Rotation,
  ): Promise<boolean>;
  // Unreadable or revoked access cannot establish that a document is gone.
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

  const { current } = state;
  const pending = await store.create();
  if (!pending.id || pending.id === current?.id) return 'unverified';
  if (!(await store.savePending(revision, pending))) return 'skipped';

  if (!(await store.writeAndClose(pending, serialized, revision))) return 'skipped';
  const checked = await store.readVerified(pending);
  if (!checked?.fingerprint || checked.identity.id !== pending.id || checked.serialized !== serialized) return 'unverified';

  const copy = { ...pending, verifiedAt: store.now(), fingerprint: checked.fingerprint };
  const saved = await store.commit(revision, { current, pending }, {
    current: copy,
    pending: null,
    cleanup: current,
  });
  if (!saved) return 'skipped';
  if (!(await confirmCopy(store, copy))) return current ? 'cleanup-pending' : 'unverified';
  if (current && !(await discard(store, current))) return 'cleanup-pending';
  return 'saved';
}

// A provider can return different, valid content for the same document after a restart.
async function confirmCopy(store: BackupStore, copy: VerifiedCopy) {
  if (!copy.id || !copy.fingerprint) return false;
  const checked = await store.readVerified(copy);
  return Boolean(checked?.serialized && checked.identity.id === copy.id && checked.fingerprint === copy.fingerprint);
}

/** Reconcile the journal under the worker lease after commit or on restart. */
export async function recoverPeriodicBackup(store: BackupStore) {
  const { current, pending, cleanup } = await store.load();
  if (pending && cleanup) return false;
  const abandoned = pending ?? cleanup;
  if (!abandoned) return true;
  if (!abandoned.id || abandoned.id === current?.id) return false;
  if (pending && await store.retainPartial?.(pending)) return true;
  if (cleanup && (!current || !(await confirmCopy(store, current)))) {
    // A crash can follow deletion but precede the journal update. Never try a second delete here.
    return (await store.confirmedAbsent(cleanup)) && store.clearCleanup(cleanup);
  }
  return discard(store, abandoned);
}
