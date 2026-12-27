const assert = require('node:assert/strict');
const test = require('node:test');
const { publishPeriodicBackup, recoverPeriodicBackup } = require('../utils/backup/rotation.ts');

const previous = { id: 'previous', verifiedAt: 100, fingerprint: 'initial' };
const unrelated = { id: 'unrelated' };
const serialized = 'next backup';

class Interrupted extends Error {}

function fixture({ current = previous, pending = null, cleanup = null, enabled = true } = {}) {
  const state = { enabled, revision: 7, current, pending, cleanup };
  const documents = new Map([[unrelated.id, 'user file']]);
  for (const copy of [current, pending, cleanup]) {
    if (copy && !documents.has(copy.id)) documents.set(copy.id, 'existing backup');
  }
  const calls = [];
  const faults = {};
  let attempts = 0;

  function checkInterrupted(step) {
    if (faults.interrupt === step) throw new Interrupted(step);
  }

  const ports = {
    async load() {
      return structuredClone(state);
    },
    async create() {
      const candidate = { id: `candidate-${++attempts}` };
      calls.push('create');
      if (faults.alias) return { id: current.id };
      documents.set(candidate.id, '');
      checkInterrupted('create');
      return candidate;
    },
    async savePending(revision, candidate) {
      calls.push('journal');
      if (!state.enabled || state.revision !== revision || state.pending || state.cleanup) return false;
      state.pending = candidate;
      if (faults.disableAtJournal) {
        state.enabled = false;
        state.revision++;
      }
      checkInterrupted('journal');
      return true;
    },
    async writeAndClose(candidate, body, revision) {
      assert.equal(revision, 7, 'writer must receive the scheduled revision');
      if (!state.enabled || state.revision !== revision) return false;
      assert.equal(state.pending.id, candidate.id, 'journal the candidate before opening a writer');
      calls.push('write');
      documents.set(candidate.id, body);
      checkInterrupted('write');
      return true;
    },
    async readVerified(candidate) {
      calls.push(`read:${candidate.id}`);
      if (state.pending?.id === candidate.id) {
        checkInterrupted('read');
        if (faults.disableAtRead) {
          state.enabled = faults.disableAtRead === 'reenable';
          state.revision++;
        }
        if (faults.replacePending) state.pending = unrelated;
      }
      if (!documents.has(candidate.id) || faults.invalidRead === candidate.id) return null;
      return {
        identity: faults.wrongRead === candidate.id ? unrelated : candidate,
        fingerprint: faults.changedAfterCommit && state.current?.id === candidate.id ? 'changed' : 'initial',
        serialized: faults.emptyRead === candidate.id ? '' :
          faults.wrongContent === candidate.id ? 'another valid backup' : documents.get(candidate.id),
      };
    },
    now() {
      assert(calls.includes(`read:candidate-${attempts}`), 'capture verified time after the re-read');
      return 200;
    },
    async commit(revision, expected, next) {
      calls.push('commit');
      if (!state.enabled || state.revision !== revision ||
          state.current?.id !== expected.current?.id || state.pending?.id !== expected.pending?.id) return false;
      assert.equal(next.current.id, expected.pending.id);
      assert.equal(next.current.verifiedAt, 200);
      assert.equal(next.pending, null);
      assert.equal(next.cleanup?.id, expected.current?.id);
      checkInterrupted('commit-before');
      Object.assign(state, next);
      if (faults.loseAfterCommit) documents.delete(next.current.id);
      checkInterrupted('commit-after');
      return true;
    },
    async confirmedAbsent(document) {
      return !faults.unknownAbsence && !documents.has(document.id);
    },
    async removeIfUnchanged(document) {
      calls.push(`remove:${document.id}`);
      assert.notEqual(document.id, unrelated.id);
      assert.notEqual(document.id, state.current?.id);
      assert.equal(document.id, (state.pending ?? state.cleanup)?.id);
      if (faults.refuseCleanup) return false;
      documents.delete(document.id);
      if (faults.replaceJournal) state.pending = unrelated;
      checkInterrupted('remove');
      return true;
    },
    async clearCleanup(document) {
      calls.push(`clear:${document.id}`);
      if (state.pending?.id === document.id) state.pending = null;
      else if (state.cleanup?.id === document.id) state.cleanup = null;
      else return false;
      return !state.pending && !state.cleanup;
    },
  };

  return {
    state, documents, calls, faults,
    publish: () => publishPeriodicBackup(ports, { revision: 7, serialized }),
    recover: () => recoverPeriodicBackup(ports),
  };
}

async function runUntilInterrupted(f) {
  try {
    await f.publish();
  } catch (error) {
    if (!(error instanceof Interrupted)) throw error;
  }
}

function assertPrevious(f) {
  assert.deepEqual(f.state.current, previous);
  assert.equal(f.documents.get(previous.id), 'existing backup');
  assert.equal(f.documents.get(unrelated.id), 'user file');
}

test('interruption before commit preserves the last good backup', async () => {
  for (const step of ['create', 'journal', 'write', 'read', 'commit-before']) {
    const f = fixture();
    f.faults.interrupt = step;
    await runUntilInterrupted(f);
    assertPrevious(f);
    assert(!f.calls.some((call) => call.startsWith('remove:')));
  }
});

test('interrupted publication recovers the abandoned candidate before rotating again', async () => {
  const f = fixture();
  f.faults.interrupt = 'commit-before';
  await runUntilInterrupted(f);
  assertPrevious(f);
  assert.equal(f.state.pending.id, 'candidate-1');
  assert.equal(await f.publish(), 'skipped');
  assert.equal(await f.recover(), true);
  assert.equal(f.documents.has('candidate-1'), false);
  delete f.faults.interrupt;
  assert.equal(await f.publish(), 'saved');
  assert.equal(f.state.current.id, 'candidate-2');
  assert.deepEqual(f.documents, new Map([[unrelated.id, 'user file'], ['candidate-2', serialized]]));
});

test('an interruption after commit preserves the replacement and leaves debt to reconcile', async () => {
  for (const step of ['commit-after', 'remove']) {
    const f = fixture();
    f.faults.interrupt = step;
    await runUntilInterrupted(f);
    assert.equal(f.state.current.id, 'candidate-1');
    assert.equal(f.documents.get('candidate-1'), serialized);
    assert.equal(f.state.cleanup.id, previous.id);
    delete f.faults.interrupt;
    assert.equal(await f.recover(), true);
    assert.equal(f.state.cleanup, null);
    assert.equal(f.documents.has(previous.id), false);
  }
});

test('recovery preserves the retired good copy if the committed replacement is unavailable', async () => {
  const f = fixture();
  f.faults.interrupt = 'commit-after';
  await runUntilInterrupted(f);
  f.documents.delete(f.state.current.id);
  f.calls.length = 0;
  assert.equal(await f.recover(), false);
  assert.deepEqual(f.calls, ['read:candidate-1']);
  assert.equal(f.state.cleanup.id, previous.id);
  assert.equal(f.documents.get(previous.id), 'existing backup');
});

test('cleanup preserves the retired copy without an identifiable, valid current backup', async () => {
  for (const fault of ['invalidRead', 'wrongRead', 'emptyRead']) {
    const f = fixture({ current: { id: 'replacement', verifiedAt: 200, fingerprint: 'initial' }, cleanup: previous });
    f.faults[fault] = 'replacement';
    assert.equal(await f.recover(), false, fault);
    assert.deepEqual(f.calls, ['read:replacement'], fault);
    assert.equal(f.documents.get(previous.id), 'existing backup', fault);
  }
  const f = fixture({ current: null, cleanup: previous });
  assert.equal(await f.recover(), false);
  assert.equal(f.state.current, null);
  assert.equal(f.state.cleanup.id, previous.id);
  assert.equal(f.documents.get(previous.id), 'existing backup');
});

test('recovery can discard an uncommitted first-run candidate without adopting it', async () => {
  const f = fixture({ current: null, pending: { id: 'abandoned' } });
  assert.equal(await f.recover(), true);
  assert.equal(f.state.current, null);
  assert.equal(f.state.pending, null);
  assert.equal(f.documents.has('abandoned'), false);
});

test('bad verification or alias leaves the prior backup intact', async () => {
  for (const fault of ['invalidRead', 'wrongRead', 'emptyRead', 'wrongContent', 'alias']) {
    const f = fixture();
    f.faults[fault] = fault === 'alias' ? true : 'candidate-1';
    assert.equal(await f.publish(), 'unverified', fault);
    assert(!f.calls.includes('commit'), fault);
    if (fault === 'alias') assert(!f.calls.includes('write'));
    assertPrevious(f);
  }
});

test('a disabled run does not create or open a candidate writer', async () => {
  const disabled = fixture({ enabled: false });
  assert.equal(await disabled.publish(), 'skipped');
  assert.deepEqual(disabled.calls, []);

  const f = fixture();
  f.faults.disableAtJournal = true;
  assert.equal(await f.publish(), 'skipped');
  assert.deepEqual(f.calls, ['create', 'journal']);
  assert.equal(f.documents.get('candidate-1'), '');
  assertPrevious(f);
});

test('disabling during verification invalidates the run even after re-enabling', async () => {
  for (const mode of ['disable', 'reenable']) {
    const f = fixture();
    f.faults.disableAtRead = mode;
    assert.equal(await f.publish(), 'skipped', mode);
    assertPrevious(f);
  }
});

test('a replacement pending journal prevents commit and survives conditional clearing', async () => {
  const f = fixture();
  f.faults.replacePending = true;
  assert.equal(await f.publish(), 'skipped');
  assert.equal(f.state.pending.id, unrelated.id);
  assertPrevious(f);

  const replaced = fixture({ pending: { id: 'abandoned' } });
  replaced.faults.replaceJournal = true;
  assert.equal(await replaced.recover(), false);
  assert.equal(replaced.state.pending.id, unrelated.id);
  assertPrevious(replaced);
});

test('ambiguous journal entries or aliases stay untouched', async () => {
  for (const journal of [
    { pending: { id: 'abandoned' }, cleanup: { id: 'retired' } },
    { pending: { id: previous.id } },
    { cleanup: { id: previous.id } },
  ]) {
    const f = fixture(journal);
    assert.equal(await f.recover(), false);
    assert.deepEqual(f.calls, []);
    assertPrevious(f);
  }
});

test('failed cleanup keeps debt and blocks the next rotation', async () => {
  const f = fixture();
  f.faults.refuseCleanup = true;
  assert.equal(await f.publish(), 'cleanup-pending');
  assert.equal(f.state.cleanup.id, previous.id);
  assert.equal(f.documents.get(previous.id), 'existing backup');
  assert.equal(f.documents.get('candidate-1'), serialized);
  assert.equal(await f.recover(), false);
  assert.equal(await f.publish(), 'skipped');
  assert.equal(f.calls.filter((call) => call === 'create').length, 1);
  assert.equal(f.state.cleanup.id, previous.id);
});

test('first publication and rotation both retain one verified scheduled copy', async () => {
  for (const current of [null, previous]) {
    const f = fixture({ current });
    assert.equal(await f.publish(), 'saved');
    assert.deepEqual(f.state.current, { id: 'candidate-1', verifiedAt: 200, fingerprint: 'initial' });
    assert.equal(f.state.pending, null);
    assert.equal(f.state.cleanup, null);
    assert.deepEqual(f.documents, new Map([[unrelated.id, 'user file'], ['candidate-1', serialized]]));
    const write = f.calls.indexOf('write');
    const read = f.calls.indexOf('read:candidate-1');
    const commit = f.calls.indexOf('commit');
    assert(write < read && read < commit);
    if (current) assert(commit < f.calls.indexOf('remove:previous'));
  }
});

test('the previous copy survives loss of the replacement immediately after commit', async () => {
  const f = fixture();
  f.faults.loseAfterCommit = true;
  assert.equal(await f.publish(), 'cleanup-pending');
  assert.deepEqual(f.state.cleanup, previous);
  assert.equal(f.documents.get(previous.id), 'existing backup');
  assert(!f.calls.includes('remove:previous'));
});

test('a different valid backup under the same document ID cannot retire the previous copy', async () => {
  const f = fixture();
  f.faults.changedAfterCommit = true;
  assert.equal(await f.publish(), 'cleanup-pending');
  assert.equal(await f.recover(), false);
  assert.equal(f.documents.get(previous.id), 'existing backup');
});

test('losing the first backup before final confirmation cannot report success', async () => {
  const f = fixture({ current: null });
  f.faults.loseAfterCommit = true;
  assert.equal(await f.publish(), 'unverified');
});

test('only confirmed absence clears an interrupted removal with a missing replacement', async () => {
  const f = fixture();
  f.faults.interrupt = 'remove';
  await runUntilInterrupted(f);
  assert.equal(f.documents.has(previous.id), false);
  f.documents.delete(f.state.current.id);
  f.faults.unknownAbsence = true;
  assert.equal(await f.recover(), false);
  assert.equal(f.state.cleanup.id, previous.id);
  f.faults.unknownAbsence = false;
  assert.equal(await f.recover(), true);
  assert.equal(f.state.cleanup, null);
  assert.equal(f.calls.filter((call) => call.startsWith('remove:')).length, 1);
});
