const assert = require('node:assert/strict');
const test = require('node:test');
const { publishPeriodicBackup, recoverPeriodicBackup } = require('../utils/backup/rotation.ts');

const previous = { id: 'previous', verifiedAt: 100, fingerprint: 'initial' };
const pinned = { id: 'pinned', verifiedAt: 10, fingerprint: 'initial' };
const unrelated = { id: 'unrelated' };
const { buildBackup, serializeBackup } = require('../utils/backup/export.ts');
const { parseBackup } = require('../utils/backup/migrate.ts');
const { PREF_KEYS } = require('../utils/backup/format.ts');
const options = { parts: ['browser', 'torrents', 'downloads'], includeStats: false };
const source = {
  requireTorrentDetails: true, requireWholeDownloadLinks: true,
  appVersion: 'test', now: () => 100, settings: null,
  readPref: key => key === PREF_KEYS.browser ? { desktopMode: true } : undefined,
  torrents: [], downloads: [], torrentData: async () => null,
};
const collect = opts => buildBackup(source, opts);

class Interrupted extends Error {}

function fixture({ current = previous, safeguard = current ? pinned : null, pending = null, cleanup = null, enabled = true } = {}) {
  const state = { enabled, revision: 7, current, safeguard, pending, cleanup };
  const documents = new Map([[unrelated.id, 'user file']]);
  for (const copy of [current, safeguard, pending, cleanup]) {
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
      if (faults.pinAlias) return { id: state.safeguard.id };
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
      assert.deepEqual(expected.safeguard ?? null, state.safeguard);
      assert.equal(next.cleanup?.id, state.safeguard && state.safeguard.id !== state.current?.id ? state.current?.id : undefined);
      if (state.safeguard) assert.deepEqual(next.safeguard, state.safeguard);
      checkInterrupted('commit-before');
      Object.assign(state, next);
      if (faults.loseAfterCommit) documents.delete(next.current.id);
      checkInterrupted('commit-after');
      return true;
    },
    async retainLegacy(current, cleanup) {
      calls.push('retainLegacy');
      assert.equal(state.safeguard, null);
      assert.deepEqual(state.current, current);
      assert.deepEqual(state.cleanup, cleanup);
      state.cleanup = null;
      return true;
    },
    async retainPartial(doc) {
      if (!faults.partial) return false;
      assert.equal(doc.id, state.pending.id);
      state.pending = null;
      return true;
    },
    async confirmedAbsent(document) {
      return !faults.unknownAbsence && !documents.has(document.id);
    },
    async removeIfUnchanged(document) {
      calls.push(`remove:${document.id}`);
      assert.notEqual(document.id, unrelated.id);
      assert.notEqual(document.id, state.safeguard?.id);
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
    publish: (read = collect, selection = options) => publishPeriodicBackup(ports, { revision: 7, collect: read, options: selection }),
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
  assert.deepEqual(f.documents, new Map([[unrelated.id, 'user file'], [pinned.id, 'existing backup'], ['candidate-2', serializeBackup(await collect(options))]]));
});

test('an interruption after commit preserves the replacement and leaves debt to reconcile', async () => {
  for (const step of ['commit-after', 'remove']) {
    const f = fixture();
    f.faults.interrupt = step;
    await runUntilInterrupted(f);
    assert.equal(f.state.current.id, 'candidate-1');
    assert.equal(f.documents.get('candidate-1'), serializeBackup(await collect(options)));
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
  assert.equal(f.documents.get('candidate-1'), serializeBackup(await collect(options)));
  assert.equal(await f.recover(), false);
  assert.equal(await f.publish(), 'skipped');
  assert.equal(f.calls.filter((call) => call === 'create').length, 1);
  assert.equal(f.state.cleanup.id, previous.id);
});

test('first publication pins a safeguard and subsequent rotations retain it', async () => {
  for (const current of [null, previous]) {
    const f = fixture({ current });
    assert.equal(await f.publish(), 'saved');
    assert.deepEqual(f.state.current, { id: 'candidate-1', verifiedAt: 200, fingerprint: 'initial' });
    assert.equal(f.state.pending, null);
    assert.equal(f.state.cleanup, null);
    assert.deepEqual(f.state.safeguard, current ? pinned : f.state.current);
    assert.deepEqual(f.documents, new Map([[unrelated.id, 'user file'], ['candidate-1', serializeBackup(await collect(options))],
      ...(current ? [[pinned.id, 'existing backup']] : [])]));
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

const listed = {
  id: 'a'.repeat(40), backupInstanceId: 'e'.repeat(32), addedAt: 10,
  metadataKnown: true, privateDiscovery: false, name: 'Public', state: 'PAUSED',
};
const video = {
  id: 'dl_video', fromRead: true, privateTab: false, name: 'video.mp4', addedAt: 10, state: 'paused',
  urlDisplay: 'https://example.com/video.mp4', backupLinkWhole: true,
};

for (const [label, rows, checkManual] of [
  ['moving torrent with temporarily unavailable metadata', {
    torrents: [{ ...listed, state: 'MOVING', metadataKnown: false }],
  }, b => assert.equal(b.torrents.length, 0)],
  ['listed torrent without metadata evidence', {
    torrents: [{ ...listed, metadataKnown: undefined }],
  }, b => assert.equal(b.torrents.length, 0)],
  ...['ERROR', 'CHECKING'].map(state => [state + ' torrent with unknown privacy', {
    torrents: [{ ...listed, state, metadataKnown: false, privateDiscovery: true }],
  }, b => assert.equal(b.torrents.length, 0)]),
  ['public detail missing privacy evidence', {
    torrents: [listed],
    torrentData: async () => ({ ...listed, privateDiscovery: undefined, trackers: [], files: [] }),
  }, b => assert.equal(b.torrents.length, 0)],
]) {
  test('manual export stays readable but scheduled rotation refuses ' + label, async () => {
    const read = opts => buildBackup({ ...source, ...rows }, opts);
    const text = serializeBackup(await read(options));
    const manual = parseBackup(text);
    assert.equal(manual.ok, true);
    assert.equal(manual.backup.prefs[PREF_KEYS.browser].desktopMode, true);
    checkManual(manual.backup);
    const f = fixture();
    await assert.rejects(f.publish(read), /incomplete scheduled backup/i);
    assert.deepEqual(f.calls, []);
    assertPrevious(f);
  });
}

test('scheduled rotation refuses empty, rejected, truncated or unrequested sections before creation', async () => {
  const base = await collect(options);
  for (const changes of [
    { prefs: {} }, { parts: ['browser'] }, { downloads: [{ url: 'file:///bad' }] },
    { torrents: [{ infoHash: 'bad' }] }, { statsRejected: true }, { prefs: { [PREF_KEYS.browser]: 1 } },
    { stats: { v: 2, records: [], daily: [], monthly: [] } },
  ]) {
    const f = fixture();
    await assert.rejects(f.publish(async () => ({ ...base, ...changes })), /incomplete scheduled backup/i);
    assert.deepEqual(f.calls, []);
    assertPrevious(f);
  }
  for (const selection of [{ ...options, includeStats: true }, { ...options, parts: ['browser', 'settings'] },
    { ...options, parts: ['browser', 'history'] }, { ...options, parts: ['browser', 'unknown'] }]) {
    const f = fixture();
    await assert.rejects(f.publish(async () => ({ ...base, parts: selection.parts }), selection), /incomplete scheduled backup/i);
    assert.deepEqual(f.calls, []);
    assertPrevious(f);
  }
});

test('collection cannot outlive the revision that authorized it', async () => {
  const f = fixture();
  assert.equal(await f.publish(async opts => {
    f.state.revision++;
    return collect(opts);
  }), 'skipped');
  assert.deepEqual(f.calls, []);
  assertPrevious(f);
});

test('a complete mixed archive can rotate while respecting private rows and empty preferences', async () => {
  const f = fixture();
  const read = opts => buildBackup({
    ...source, torrents: [listed, { metadataKnown: true, privateDiscovery: true }],
    torrentData: async id => {
      assert.equal(id, listed.id);
      return { ...listed, trackers: [], files: [{ index: 0, included: true }] };
    },
    downloads: [{ ...video, pageUrl: 'https://example.com/watch', backupPageWhole: true }, { privateTab: true }],
  }, opts);
  assert.equal(await f.publish(read, { ...options, parts: [...options.parts, 'bookmarks'] }), 'saved');
  const result = parseBackup(f.documents.get(f.state.current.id));
  assert.equal(result.backup.torrents.length, 1);
  assert.equal(result.backup.downloads.length, 1);
});

test('a collector cannot silently add an unselected preference or transfer', async () => {
  const selection = { parts: ['browser'], includeStats: false };
  const base = await collect(selection);
  for (const changes of [
    { prefs: { ...base.prefs, [PREF_KEYS.feeds]: [] } },
    { downloads: [{ url: 'https://example.com/file.zip' }] },
    { debridServices: ['torbox'] },
    { history: { url: 'https://example.com/' } },
  ]) {
    const f = fixture();
    await assert.rejects(f.publish(async () => ({ ...base, ...changes }), selection), /incomplete scheduled backup/i);
    assert.deepEqual(f.calls, []);
    assertPrevious(f);
  }
});

const link = {
  id: 'dl_link', privateTab: false, name: 'file', addedAt: 10, state: 'paused',
  urlDisplay: 'https://example.com/whole', backupLinkWhole: true,
};
const savedCopy = f => parseBackup(f.documents.get(f.state.current.id)).backup;
const bytesWith = async downloads => serializeBackup(await buildBackup({ ...source, downloads }, { ...options, scheduled: true }));

test('a scheduled copy leaves out and counts a link it cannot restore, and never writes its address', async () => {
  for (const [label, row] of [
    ['cut address', { ...link, urlDisplay: 'https://example.com/unproved', backupLinkWhole: false }],
    ['no proof of a whole address', { ...link, urlDisplay: 'https://example.com/unproved', backupLinkWhole: undefined }],
    ['link that needs a new address', { ...link, urlDisplay: 'https://example.com/unproved', state: 'needs_link' }],
    ['unverified media page', { ...video, pageUrl: 'https://example.com/unproved', backupPageWhole: false }],
    ['video with no restorable page', { ...video, urlDisplay: 'https://example.com/unproved' }],
  ]) {
    const f = fixture();
    f.documents.set(previous.id, await bytesWith([link]));
    // The collector's own setting can't loosen what a scheduled copy asks for.
    assert.equal(await f.publish(opts => buildBackup({
      ...source, requireWholeDownloadLinks: false, downloads: [link, { ...row, id: 'dl_row', addedAt: 20 }],
    }, opts)), 'saved', label);
    const text = f.documents.get(f.state.current.id);
    assert.doesNotMatch(text, /unproved|savedLinkUnsure/, label);
    assert.equal(savedCopy(f).omittedDownloadLinks, 1, label);
    assert.deepEqual(savedCopy(f).downloads.map(d => d.url), [link.urlDisplay], label);
    assert.equal(f.documents.has(previous.id), false, label);
  }
});

test('the same link or the same video listed twice is saved once in a scheduled copy', async () => {
  const page = { ...video, pageUrl: 'https://example.com/watch?v=1', backupPageWhole: true };
  const f = fixture();
  assert.equal(await f.publish(opts => buildBackup({ ...source, downloads: [
    link, { ...link, id: 'dl_link2', addedAt: 20, name: 'again' }, page, { ...page, id: 'dl_video2', addedAt: 30, name: 'again.mp4' },
  ] }, opts)), 'saved');
  assert.deepEqual(savedCopy(f).downloads.map(d => d.url), [link.urlDisplay, page.pageUrl]);
  assert.equal(savedCopy(f).omittedDownloadLinks, undefined);
});

const cut = { ...link, urlDisplay: 'https://example.com/unproved', backupLinkWhole: false };
const other = { ...link, id: 'dl_other', urlDisplay: 'https://example.com/other', addedAt: 20 };
const listing = downloads => opts => buildBackup({ ...source, downloads }, opts);
const urls = f => savedCopy(f).downloads.map(d => d.url).sort();
/** A copy as it was written before links kept the ids of their downloads. */
const withoutIds = text => {
  const copy = JSON.parse(text);
  for (const row of copy.downloads) delete row.ids;
  return JSON.stringify(copy);
};

test('a saved link stays in every later copy while its download is listed, even when the list only has a cut one', async () => {
  const f = fixture();
  f.documents.set(previous.id, await bytesWith([link, other]));
  for (const change of [{ name: 'renamed' }, { state: 'needs_link' }, { pausedBy: 'user', folder: '/sdcard/New' }]) {
    const older = f.state.current.id;
    assert.equal(await f.publish(listing([{ ...cut, ...change }, other])), 'saved');
    assert.equal(f.documents.has(older), false);
    assert.doesNotMatch(f.documents.get(f.state.current.id), /unproved/);
    assert.deepEqual(urls(f), [other.urlDisplay, link.urlDisplay]);
    assert.equal(savedCopy(f).omittedDownloadLinks, undefined);
    // Only the address is the earlier one.
    const row = savedCopy(f).downloads.find(d => d.url === link.urlDisplay);
    assert.equal(row.name, change.name ?? link.name);
    assert.equal(row.folder, change.folder ?? null);
  }
  // A new whole link takes its place.
  assert.equal(await f.publish(listing([{ ...link, urlDisplay: 'https://example.com/new' }, other])), 'saved');
  assert.deepEqual(urls(f), ['https://example.com/new', other.urlDisplay]);
});

test('a download you removed never comes back, even through one added in the same second with the same name', async () => {
  const f = fixture();
  f.documents.set(previous.id, await bytesWith([link, other]));
  assert.equal(await f.publish(listing([{ ...cut, id: 'dl_later' }, other])), 'saved');
  assert.deepEqual(urls(f), [other.urlDisplay]);
  assert.equal(savedCopy(f).omittedDownloadLinks, 1);
  assert.equal(f.documents.has(previous.id), false);
});

test('a download that is private or secret now takes no earlier link along', async () => {
  const page = { ...video, pageUrl: 'https://example.com/watch?v=1', backupPageWhole: true };
  for (const [row, change, omitted] of [
    [link, { privateTab: true }], [link, { secretLink: true }], [link, { debridJobId: 'job' }], [link, { stats: { noSite: true } }],
    [page, { privateTab: true }], [page, { pageUrl: page.pageUrl + '&token=private', backupPageWhole: false }, 1],
  ]) {
    const f = fixture();
    f.documents.set(previous.id, await bytesWith([row, other]));
    assert.equal(await f.publish(listing([{ ...row, backupLinkWhole: false, ...change }, other])), 'saved');
    assert.deepEqual(urls(f), [other.urlDisplay], JSON.stringify(change));
    assert.equal(savedCopy(f).omittedDownloadLinks, omitted);
  }
});

test('a saved page link and its sound choice are carried, and never replace a whole link', async () => {
  const page = { ...video, name: 'song.mp3', pageUrl: 'https://example.com/watch?v=1', backupPageWhole: true };
  for (const change of [{ backupPageWhole: false, pageUrl: 'https://example.com/unproved' }, { name: 'song', sound: true }, { fromRead: false, state: 'needs_link' }]) {
    const f = fixture();
    f.documents.set(previous.id, await bytesWith([page]));
    assert.equal(await f.publish(listing([{ ...page, ...change }])), 'saved');
    assert.deepEqual(savedCopy(f).downloads.map(d => d.video), [{ page: page.pageUrl, kind: 'audio', audio: { format: 'mp3', mp3Bitrate: 0 } }]);
    assert.equal(savedCopy(f).omittedDownloadLinks, undefined);
  }
  // The page is listed again, whole and as another sound format. The file has room for one, and the whole one wins.
  const f = fixture();
  f.documents.set(previous.id, await bytesWith([page]));
  assert.equal(await f.publish(listing([{ ...page, backupPageWhole: false }, { ...page, id: 'dl_opus', name: 'song.opus' }])), 'saved');
  assert.deepEqual(savedCopy(f).downloads.map(d => d.video.audio.format), ['opus']);
  assert.equal(savedCopy(f).omittedDownloadLinks, 1);
});

test('a link saved once for two downloads outlives the removal of either', async () => {
  const again = { ...link, id: 'dl_again', addedAt: 30, name: 'again' };
  for (const left of [link, again]) {
    const f = fixture();
    f.documents.set(previous.id, await bytesWith([link, again]));
    assert.equal(await f.publish(listing([{ ...left, backupLinkWhole: false }])), 'saved');
    assert.deepEqual(savedCopy(f).downloads.map(d => [d.url, d.name, d.ids]), [[link.urlDisplay, left.name, [left.id]]]);
  }
});

test('the current copy is only read when a listed download has no whole link', async () => {
  const f = fixture();
  assert.equal(await f.publish(listing([link, other])), 'saved');
  assert.equal(f.calls[0], 'create');
});

test('a current copy that may hold a missing link and cannot be read or checked is kept', async () => {
  const held = await bytesWith([link, other]);
  for (const fault of ['invalidRead', 'wrongRead', 'emptyRead', 'wrongContent', 'changed bytes']) {
    const f = fixture();
    f.documents.set(previous.id, held);
    if (fault === 'changed bytes') f.faults.changedAfterCommit = true;
    else f.faults[fault] = previous.id;
    assert.equal(await f.publish(listing([cut, other])), 'kept', fault);
    assert.deepEqual(f.calls, ['read:previous'], fault);
    assert.deepEqual(f.state.current, previous, fault);
    assert.equal(f.documents.get(previous.id), held, fault);
    // Nothing is missing from a copy with every link, so it still takes over.
    if (fault !== 'changed bytes') assert.equal(await f.publish(listing([link, other])), 'saved', fault);
  }
  const gone = fixture();
  gone.documents.delete(previous.id);
  assert.equal(await gone.publish(listing([cut, other])), 'saved');
  assert.equal(savedCopy(gone).omittedDownloadLinks, 1);

  // The safeguard is never deleted, so both copies stay without growing the set.
  const first = fixture({ current: null });
  assert.equal(await first.publish(listing([link, other])), 'saved');
  const pin = first.state.safeguard;
  first.faults.invalidRead = pin.id;
  assert.equal(await first.publish(listing([cut, other])), 'saved');
  assert.match(first.documents.get(pin.id), /example\.com\/whole/);
  assert.equal(first.documents.size, 3);
});

test('links in copies from before ids are matched by time, then name, and never guessed', async () => {
  const batch = { ...link, id: 'dl_batch', name: 'batch', urlDisplay: 'https://example.com/batch' };
  const publish = async (saved, listed) => {
    const f = fixture();
    f.documents.set(previous.id, withoutIds(await bytesWith(saved)));
    return [await f.publish(listing(listed)), f];
  };
  let [result, f] = await publish([link, other], [{ ...cut, name: 'renamed' }, other]);
  assert.equal(result, 'saved');
  assert.deepEqual(urls(f), [other.urlDisplay, link.urlDisplay]);

  // Two added in one second: the one still listed gets its own link, and the removed one stays out.
  [result, f] = await publish([batch, link], [cut, other]);
  assert.equal(result, 'saved');
  assert.deepEqual(urls(f), [other.urlDisplay, link.urlDisplay]);

  [result, f] = await publish([batch, link], [{ ...cut, name: 'renamed' }, other]);
  assert.equal(result, 'kept');
  assert.deepEqual(f.state.current, previous);
});

test('an interrupted rotation to a copy with links left out finishes its cleanup', async () => {
  const f = fixture();
  f.documents.set(previous.id, await bytesWith([{ ...link, id: 'dl_removed', addedAt: 5 }]));
  f.faults.interrupt = 'commit-after';
  await assert.rejects(f.publish(opts => buildBackup({
    ...source, downloads: [{ ...link, backupLinkWhole: false }],
  }, opts)), Interrupted);
  f.faults.interrupt = null;
  assert.equal(await f.recover(), true);
  assert.equal(f.documents.has(previous.id), false);
  assert.equal(savedCopy(f).omittedDownloadLinks, 1);
});

test('a scheduled copy with nothing but left out links is not written', async () => {
  const f = fixture();
  await assert.rejects(f.publish(opts => buildBackup({
    ...source, downloads: [{ ...link, backupLinkWhole: false }],
  }, opts), { parts: ['downloads'], includeStats: false }), /incomplete scheduled backup/i);
  assert.deepEqual(f.calls, ['read:previous']);
  assertPrevious(f);
});

test('scheduled history selection stops before the collector reads any data', async () => {
  const f = fixture();
  let reads = 0;
  const read = opts => {
    reads++;
    return buildBackup({ ...source, readHistory: async () => [] }, opts);
  };
  await assert.rejects(f.publish(read, { parts: ['browser', 'history'], includeStats: false }), /incomplete scheduled backup/i);
  assert.equal(reads, 0);
  assert.deepEqual(f.calls, []);
  assertPrevious(f);
});

test('a missing privacy flag cannot silently drop a listed torrent from a mixed scheduled backup', async () => {
  const read = opts => buildBackup({ ...source, torrents: [{ ...listed, privateDiscovery: undefined }] }, opts);
  assert.equal((await read(options)).torrents.length, 0);
  const f = fixture();
  await assert.rejects(f.publish(read), /incomplete scheduled backup/i);
  assert.deepEqual(f.calls, []);
  assertPrevious(f);
});

for (const [label, key, value] of [
  ['only nonportable browser choices', PREF_KEYS.browser, { saveHistory: true }],
  ['invalid browser choice', PREF_KEYS.browser, { desktopMode: 'invalid' }],
  ['partially invalid browser choices', PREF_KEYS.browser, { desktopMode: true, filesButtonSpot: { y: 2 } }],
  ['invalid bookmark', PREF_KEYS.bookmarks, [{}]],
  ['missing bookmark folder', PREF_KEYS.bookmarks, [{ id: 'x', url: 'https://example.com/', folder: 'Lost' }]],
  ['invalid bookmark folder', PREF_KEYS.bookmarkFolders, ['  ']],
]) {
  test('scheduled backup rejects ' + label + ' without changing manual export', async () => {
    const selection = { parts: [key === PREF_KEYS.browser ? 'browser' : 'bookmarks'], includeStats: false };
    const read = opts => buildBackup({ ...source, readPref: k => k === key ? value : undefined }, opts);
    assert.deepEqual((await read(selection)).prefs[key], value);
    const f = fixture();
    await assert.rejects(f.publish(read, selection), /incomplete scheduled backup/i);
    assert.deepEqual(f.calls, []);
    assertPrevious(f);
  });
}

test('portable browser choices and bookmarks in a valid folder survive a scheduled rotation', async () => {
  const prefs = {
    [PREF_KEYS.browser]: { desktopMode: false, saveHistory: true, filesButtonSpot: { y: 0, side: 'left' } },
    [PREF_KEYS.bookmarks]: [{ id: 'x', url: 'https://example.com/', folder: 'News' }],
    [PREF_KEYS.bookmarkFolders]: ['News'],
  };
  const read = opts => buildBackup({ ...source, readPref: key => prefs[key] }, opts);
  const f = fixture();
  assert.equal(await f.publish(read, { parts: ['browser', 'bookmarks'], includeStats: false }), 'saved');
});

test('scheduled validation accepts the legacy best quality restored as 1080p and rejects unknown values', async () => {
  const selection = { parts: ['browser'], includeStats: false };
  const read = streamQuality => opts => buildBackup({ ...source, readPref: () => ({ streamQuality }) }, opts);
  const f = fixture();
  await assert.rejects(f.publish(read('unknown'), selection), /incomplete scheduled backup/i);
  assert.deepEqual(f.calls, []);
  assert.equal(await f.publish(read('best'), selection), 'saved');
  const saved = parseBackup(f.documents.get(f.state.current.id));
  assert.equal(saved.backup.prefs[PREF_KEYS.browser].streamQuality, 'best');
});

test('partial pending bytes remain untouched and the next backup can publish', async () => {
  const f = fixture({pending:{id:'partial'}});
  f.faults.partial = true;
  f.documents.set('partial', 'partial bytes');
  assert.equal(await f.recover(), true);
  assert.equal(f.state.current.id, previous.id);
  assert.equal(await f.publish(), 'saved');
  assert.equal(f.documents.get('partial'), 'partial bytes');
  assert(!f.calls.includes('remove:partial'));
});

test('rotation requires restorable feeds, search addresses and schedules before creating a document', async (t) => {
  const feed = { id: 'b', name: 'B', url: 'https://example.org/b' };
  const automation = feedIds => ({ enabled: false, intervalMins: 30, rules: [{
    id: 'rule', name: 'News', feedIds, include: '', exclude: '', episodes: 'all', startPaused: true, enabled: true,
  }] });
  const schedule = { id: 'night', days: [1], start: '22:00', end: '06:00', action: 'pause' };
  const prefs = {
    [PREF_KEYS.feeds]: [feed], [PREF_KEYS.feedAutomation]: automation(['b']),
    [PREF_KEYS.search]: { torznab: [{ ...feed, categories: [] }] },
    [PREF_KEYS.schedule]: { enabled: true, rules: [schedule] },
  };
  const selection = { parts: ['feeds', 'search', 'schedule'], includeStats: false };
  const read = patch => opts => buildBackup({ ...source, readPref: key => ({ ...prefs, ...patch })[key] }, opts);
  for (const [name, patch] of [
    ['removed feed', { [PREF_KEYS.feedAutomation]: automation(['a', 'b']) }],
    ['missing list', { [PREF_KEYS.feeds]: undefined }],
    ['unscoped rule', { [PREF_KEYS.feeds]: [], [PREF_KEYS.feedAutomation]: automation([]) }],
    ['private rule target', { [PREF_KEYS.feeds]: [{ ...feed, url: feed.url + '?token=private' }] }],
    ['redacted address', { [PREF_KEYS.search]: { torznab: [{ ...feed, categories: [], url: feed.url + '?apikey=private' }] } }],
    ['already redacted', { [PREF_KEYS.search]: { torznab: [{ ...feed, categories: [], needsLink: true }] } }],
    ...[
      ['missing enabled source', { enabled: ['torznab:removed'] }],
      ['missing restricted source', { useFor: { 'torznab:removed': ['tv'] } }],
      ['bad restriction', { useFor: { 'torznab:b': ['unknown'] } }],
      ['missing categories', { torznab: [feed] }],
      ['unknown category', { torznab: [{ ...feed, categories: ['invalid'] }] }],
      ['invalid identity', { torznab: [{ ...feed, id: 'not valid', categories: [] }] }],
      ['enabled adult source', { torznab: [{ ...feed, categories: ['adult'] }], enabled: ['torznab:b'] }],
      ['bad limit', { limit: -1 }],
      ['bad sort', { sort: 'invalid' }],
      ['bad timeout', { waitSeconds: 0 }],
      ['bad dead filter', { hideDead: 1 }],
      ['bad result lines', { resultNameLines: 4 }],
      ['no portable choices', { torznab: [], enabled: ['site'] }],
    ].map(([name, patch]) => [name, { [PREF_KEYS.search]: { ...prefs[PREF_KEYS.search], ...patch } }]),
    ['bad clock', { [PREF_KEYS.schedule]: { enabled: true, rules: [{ ...schedule, start: '25:00' }] } }],
    ['dayless', { [PREF_KEYS.schedule]: { enabled: true, rules: [{ ...schedule, days: [] }] } }],
  ]) await t.test(name, async () => {
    const f = fixture();
    const manual = serializeBackup(await read(patch)(selection));
    assert.equal(parseBackup(manual).ok, true);
    assert(!manual.includes('=private'));
    await assert.rejects(f.publish(read(patch), selection), /incomplete scheduled backup/i);
    assert.deepEqual(f.calls, []);
    const interrupted = fixture({ current: { id: 'replacement', verifiedAt: 200, fingerprint: 'initial' }, cleanup: previous });
    interrupted.documents.set('replacement', manual);
    assert.equal(await interrupted.recover(), false);
    assert.equal(interrupted.documents.get(previous.id), 'existing backup');
    assert.deepEqual(interrupted.state.cleanup, previous);
    assertPrevious(f);
  });
  assert.equal(await fixture().publish(read({}), selection), 'saved');
});

test('an interval selected before the first feed does not block unrelated scheduled backup parts', async () => {
  for (const feeds of [undefined, []]) {
    const selection = { parts: ['browser', 'feeds'], includeStats: false };
    const automation = { enabled: false, intervalMins: 60, rules: [] };
    const read = opts => buildBackup({ ...source, readPref: key => key === PREF_KEYS.feedAutomation ? automation :
      key === PREF_KEYS.feeds ? feeds : source.readPref(key) }, opts);
    assert.deepEqual((await read(selection)).prefs[PREF_KEYS.feedAutomation], automation);
    const f = fixture();
    assert.equal(await f.publish(read, selection), 'saved');
    const saved = parseBackup(f.documents.get(f.state.current.id)).backup;
    assert.equal(saved.prefs[PREF_KEYS.feedAutomation], undefined);
    assert.deepEqual(saved.prefs[PREF_KEYS.browser], { desktopMode: true });
  }
});

test('first verified copy survives three publications, crashes and recovery', async () => {
  const f = fixture({ current: null });
  f.faults.interrupt = 'commit-after';
  await runUntilInterrupted(f);
  assert.deepEqual(f.state.safeguard, f.state.current);
  const bytes = f.documents.get('candidate-1');
  assert.equal(await f.recover(), true);
  f.faults.interrupt = null;
  assert.equal(await f.publish(), 'saved');
  assert.equal(f.state.safeguard.id, 'candidate-1');
  assert.equal(f.state.current.id, 'candidate-2');
  f.faults.interrupt = 'commit-after';
  await runUntilInterrupted(f);
  assert.equal(f.state.cleanup.id, 'candidate-2');
  assert.equal(await f.recover(), true);
  assert.equal(f.state.current.id, 'candidate-3');
  assert.equal(f.documents.get('candidate-1'), bytes);
  assert(!f.documents.has('candidate-2'));
});

test('legacy upgrade pins only a reverified current and never deletes an unverified legacy file', async () => {
  for (const mode of ['verified', 'unreadable', 'changed', 'unrestorable']) {
    const f = fixture({ safeguard: null });
    if (mode !== 'unrestorable') f.documents.set(previous.id, serializeBackup(await collect(options)));
    if (mode === 'unreadable') f.faults.invalidRead = previous.id;
    if (mode === 'changed') f.faults.changedAfterCommit = true;
    await f.publish();
    assert.equal(f.state.safeguard.id, mode === 'verified' ? previous.id : 'candidate-1');
    assert.equal(f.state.cleanup, null);
    assert(f.documents.has(previous.id));
  }
});

test('a provider alias of the safeguard is never written, adopted or removed', async () => {
  const f = fixture();
  f.faults.pinAlias = true;
  assert.equal(await f.publish(), 'unverified');
  assert(!f.calls.includes('write'));
  for (const field of ['cleanup', 'pending']) {
    const interrupted = fixture({ [field]: pinned });
    assert.equal(await interrupted.recover(), false);
    assert.deepEqual(interrupted.calls, []);
  }
});

test('an interrupted legacy rotation can recover and pin a usable archive with only local feed policy', async () => {
  const current = { id: 'legacy', verifiedAt: 200, fingerprint: 'initial' };
  const f = fixture({ current, safeguard: null, cleanup: previous });
  const backup = await collect({ parts: ['browser', 'feeds'], includeStats: false });
  backup.prefs[PREF_KEYS.feedAutomation] = { enabled: false, intervalMins: 60, rules: [] };
  const bytes = serializeBackup(backup);
  f.documents.set(current.id, bytes);
  assert.equal(await f.recover(), true);
  assert.equal(f.state.cleanup, null);
  assert.equal(await f.publish(), 'saved');
  assert.deepEqual(f.state.safeguard, current);
  assert.equal(f.documents.get(current.id), bytes);
});

test('recovery and migration refuse empty or rejected archives even if manual salvage succeeds', async () => {
  const current = { id: 'legacy', verifiedAt: 200, fingerprint: 'initial' };
  const base = await collect(options);
  for (const patch of [
    { parts: ['settings'], settings: 'broken', prefs: {} },
    { parts: ['browser', 'settings'], settings: 'broken' },
    { parts: ['browser'], stats: 'broken' },
    { parts: ['downloads'], downloads: [{ url: 'file:///bad' }], prefs: {} },
    { parts: ['torrents'], torrents: [{ infoHash: 'bad' }], prefs: {} },
    { parts: ['feeds'], prefs: { [PREF_KEYS.feedAutomation]: { enabled: false, intervalMins: 60, rules: [] } } },
    { parts: ['feeds'], prefs: { [PREF_KEYS.feeds]: [], [PREF_KEYS.feedAutomation]: { enabled: false, intervalMins: 60, rules: [] } } },
    { parts: ['browser'], prefs: {} },
    { parts: ['feeds'] },
    { parts: ['browser', 'history'] },
    { omittedDownloadLinks: 1 },
  ]) {
    const bytes = JSON.stringify({ ...base, ...patch });
    assert.equal(parseBackup(bytes).ok, true);
    const f = fixture({ current, safeguard: null, cleanup: previous });
    f.documents.set(current.id, bytes);
    assert.equal(await f.recover(), true, JSON.stringify(patch));
    assert.deepEqual(f.calls, ['read:legacy', 'retainLegacy']);
    assert.equal(f.state.cleanup, null);
    assert.equal(await f.publish(), 'saved');
    assert.equal(f.state.safeguard.id, 'candidate-1');
    assert.equal(f.documents.get(current.id), bytes);
    assert.equal(f.documents.get(previous.id), 'existing backup');
    const upgrade = fixture({ current, safeguard: null });
    upgrade.documents.set(current.id, bytes);
    assert.equal(await upgrade.publish(), 'saved');
    assert.equal(upgrade.state.safeguard.id, 'candidate-1');
    assert.equal(upgrade.documents.get(current.id), bytes);
  }
});

test('transient or changed legacy reads cannot disown the fallback', async () => {
  for (const fault of ['invalidRead', 'wrongRead', 'changedAfterCommit']) {
    const current = { id: 'legacy', verifiedAt: 200, fingerprint: 'initial' };
    const f = fixture({ current, safeguard: null, cleanup: previous });
    f.faults[fault] = current.id;
    assert.equal(await f.recover(), false);
    assert.deepEqual(f.calls, ['read:legacy']);
    assert.deepEqual(f.state.cleanup, previous);
  }
});
