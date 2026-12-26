#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const read = (path) => fs.readFileSync(path, 'utf8');
const run = (source, context) => vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);

async function checkQueueUi() {
  const P = await import('../utils/videoPlaylist.ts');
  const { signInBlock } = await import('../utils/signIn.ts');
  const account = { id: 'a', result: 'failed', code: 'SITE_MAY_NEED_LOGIN' };
  const ordinary = { id: 'b', result: 'failed', code: 'NETWORK' };
  const q = { state: 'done', entries: [account], pageUrl: 'https://example.invalid/list' };
  for (const state of ['running', 'full', 'stopped', 'waitingNetwork', 'undoing', 'undone', 'paused']) {
    assert.equal(P.canTryWithAccount({ ...q, state }), false, `account retry unavailable for ${state}`);
  }
  assert.equal(P.canTryWithAccount(q), true);
  for (const grant of ['missing', 'revoked', 'retained']) {
    assert.equal(P.bulkRetryCount({ ...q, grant }), null, `${grant}: account-only bulk eligibility is unknown`);
    assert.equal(P.bulkRetryCount({ ...q, entries: [account, ordinary], grant }), null, `${grant}: mixed bulk eligibility is unknown`);
  }
  assert.equal(P.bulkRetryCount({ ...q, entries: [ordinary] }), 1);
  assert.equal(P.bulkRetryCount({ ...q, entries: [{ ...ordinary, result: 'listStopped' }], stoppedWhy: 'account' }), null);
  {
    const rowsSource = read('components/transfers/WorkRows.tsx');
    const from = rowsSource.indexOf('export function useWorkRows(');
    const to = rowsSource.indexOf('\n/** The rows the filter', from);
    assert(from >= 0 && to > from);
    const makeRows = run(rowsSource.slice(from, to).replace('export function', 'function') + '\nuseWorkRows;', {
      useRouter: () => ({ push() {} }), useMemo: (fn) => fn(), Date,
      ...P, queueAllAdded: () => false, queuePaused: () => false,
      queueLive: (item) => item.state === 'running' || item.state === 'waitingNetwork', batchCanUndo: () => false,
      listStoppedLine: () => null,
      C: { title: 'Videos', summary: { done: () => 'Done', full: () => 'Full', stopped: () => 'Stopped' }, tryAgainFailed: (n) => `Retry ${n}`, showDetails: 'Details' },
      signInCopy: { queueNeedAccount: () => 'Needs account', queueTryWithAccount: 'Use account' },
      workRowCopy: { remove: 'Remove', resume: 'Resume' }, BC: {},
    });
    const work = { queues: [], jobs: [], busy: {}, retryRefused: {}, tryWithAccount() {}, retryFailed() {}, dismiss() {} };
    for (const state of ['done', 'full', 'stopped', 'running']) {
      const item = { ...q, id: 'q', title: 'Test', total: 1, entries: [account], state };
      const rows = makeRows({ ...work, queues: [item] });
      if (state === 'running') { assert.equal(rows.length, 0); continue; }
      assert.equal(rows[0].buttons.some((b) => b.label === 'Use account'), state === 'done', `Transfers account action in ${state}`);
      assert(!rows[0].buttons.some((b) => b.label.startsWith('Retry ')), `Transfers never promises uncertain bulk count in ${state}`);
    }
    const mixed = makeRows({ ...work, queues: [{ ...q, id: 'q', total: 2, entries: [account, ordinary] }] });
    assert(!mixed[0].buttons.some((b) => b.label.startsWith('Retry ')), 'Transfers does not overcount mixed failures');
    const clear = makeRows({ ...work, queues: [{ ...q, id: 'q', total: 1, entries: [ordinary] }] });
    assert(clear[0].buttons.some((b) => b.label === 'Retry 1'), 'Transfers keeps known ordinary bulk retry');
    const waiting = { ...q, id: 'q', total: 4, stoppedWhy: 'other', listStoppedBy: 'SITE_RATE_LIMITED', entries: [account,
      { ...ordinary, code: 'SITE_RATE_LIMITED' }, { id: 'c', result: 'listStopped' }, { id: 'd', result: 'listStopped' }] };
    assert(makeRows({ ...work, queues: [waiting] })[0].buttons.some((b) => b.label === 'Resume'), 'waiting entries retain Resume when bulk count is uncertain');
  }
  const unreadable = signInBlock({ code: 'SITE_MAY_NEED_LOGIN', details: { site: 'example.invalid' }, status: {
    known: false, browser: { available: false }, file: { covers: true, unreadable: true },
  } });
  assert(!unreadable.buttons.some((b) => b.id === 'tryWithAccount'), 'unreadable file cannot enable account retry');
  const readable = signInBlock({ code: 'SITE_MAY_NEED_LOGIN', details: { site: 'example.invalid' }, status: {
    known: false, browser: { available: false }, file: { covers: true, unreadable: false },
  } });
  assert(readable.buttons.some((b) => b.id === 'tryWithAccount'), 'readable file keeps account retry');

  const screen = read('app/choose-videos.tsx');
  {
    const start = screen.indexOf('  useEffect(() => {\n    let alive = true;', screen.indexOf('function QueueView('));
    const end = screen.indexOf('\n\n  const tryWithAccount', start);
    assert(start >= 0 && end > start);
    const requests = [], timers = new Map(), reload = { current: () => {} }, shown = [];
    let nextTimer = 0;
    const env = { id: 'q', reload, READ_RETRIES: 3, READ_RETRY_MS: 100, POLL_MS: 1000,
      useEffect: (fn) => fn(), setGone() {}, setQueue: (v) => shown.push(v),
      setTimeout: (fn) => { const id = ++nextTimer; timers.set(id, fn); return id; }, clearTimeout: (id) => timers.delete(id),
      maglevEngine: { videoWorkList: () => new Promise((resolve) => requests.push(resolve)) } };
    env.maglevEngine.linkQueueGet = () => new Promise((resolve) => { env.finishBatch = resolve; });
    run(screen.slice(start, end), env);
    reload.current();
    assert.equal(requests.length, 2);
    requests[1]({ ok: true, queues: [{ id: 'q', state: 'running', title: 'new' }] });
    await new Promise(setImmediate);
    requests[0]({ ok: true, queues: [{ id: 'q', state: 'running', title: 'old' }] });
    await new Promise(setImmediate);
    assert.equal(timers.size, 1, 'a superseded response cannot create a second poll timer');
    assert.equal(shown.at(-1).title, 'new', 'a stale refresh cannot overwrite the latest queue');
    const timer = [...timers.values()][0]; timers.clear(); timer();
    requests[2]({ ok: true, queues: [{ id: 'q', state: 'running', batch: true, title: 'batch' }] });
    await new Promise(setImmediate);
    reload.current();
    requests[3]({ ok: true, queues: [{ id: 'q', state: 'running', title: 'latest' }] });
    await new Promise(setImmediate);
    env.finishBatch({ ok: true, queue: { id: 'q', state: 'running', title: 'late batch' } });
    await new Promise(setImmediate);
    assert.equal(shown.at(-1).title, 'latest', 'a late batch detail cannot replace a newer refresh');
    assert.equal(timers.size, 1, 'a late batch detail cannot schedule another timer');
  }
  const countLine = screen.match(/const retryable = [^\n]+/);
  assert(countLine, 'queue details has a retry count');
  for (const entries of [[account], [account, ordinary]]) {
    const visibleCount = run(countLine[0] + '\nretryable;', {
      isBatch: false, reopen: null, unreached: 0, queue: { ...q, entries }, bulkRetryCount: P.bulkRetryCount,
      retryableEntries: P.retryableEntries,
    });
    assert.equal(visibleCount, 0, 'queue details hides uncertain bulk count');
  }
  {
    const queue = { ...q, stoppedWhy: 'other', listStoppedBy: 'SITE_RATE_LIMITED',
      entries: [account, { ...ordinary, code: 'SITE_RATE_LIMITED' }, { id: 'c', result: 'listStopped' }, { id: 'd', result: 'listStopped' }] };
    const result = run(countLine[0] + '\nretryable;', {
      isBatch: false, reopen: null, queue, unreached: P.unreachedCount(queue),
      bulkRetryCount: P.bulkRetryCount, retryableEntries: P.retryableEntries,
    });
    assert.equal(result, 2, 'queue details enables the unnumbered Resume for the independently eligible entries');
  }
  const start = screen.indexOf('  const stop = async () => {', screen.indexOf('function QueueView('));
  const end = screen.indexOf('\n  const done = async () => {', start);
  assert(start >= 0 && end > start);
  for (const outcome of ['ok', 'failure', 'reject']) {
    let complete, enabled = true, refused = false, calls = 0, reloaded = 0;
    const stopInFlight = { current: false };
    const handler = run(screen.slice(start, end) + '\nstop;', {
      stopInFlight, stopping: false, id: 'q', haptic() {}, setStopping: (v) => { enabled = !v; },
      setStopFailed: (v) => { refused = v; }, reload: { current: () => { reloaded++; } },
      maglevEngine: { videoQueueStop: () => { calls++; return new Promise((resolve, reject) => { complete = () => outcome === 'reject' ? reject(Error('offline')) : resolve({ ok: outcome === 'ok' }); }); } },
    });
    const first = handler();
    await handler();
    assert.equal(calls, 1, 'a pending stop cannot be sent twice');
    assert.equal(stopInFlight.current, true);
    complete(); await first;
    assert.equal(stopInFlight.current, false);
    assert.equal(enabled, true, 'Stop is available after a delayed response');
    assert.equal(refused, outcome !== 'ok', 'failed or rejected stop is reported');
    assert.equal(reloaded, 1, 'the current queue is re-read after a stop response');
  }
  const retryStart = screen.indexOf('  const retry = async () => {', screen.indexOf('function QueueView('));
  const retryEnd = screen.indexOf('\n  if (gone && !queue)', retryStart);
  let calls = 0;
  const retry = run(screen.slice(retryStart, retryEnd) + '\nretry;', {
    queue: { state: 'full', entries: [ordinary] }, busy: false, stopInFlight: { current: true },
    retryableEntries: P.retryableEntries, id: 'q', haptic() {}, setBusy() {}, setNoRoom() {}, setRefused() {}, setStopping() {},
    maglevEngine: { getFreeSpace: async () => { calls++; return null; }, videoQueueRetryFailed: async () => ({ ok: true }) },
    noRoomLeft: () => false, reload: { current() {} },
  });
  await retry();
  assert.equal(calls, 0, 'a retry cannot race a still-pending stop');
  {
    let finishStop, stopCalls = 0, retries = 0;
    const inFlight = { current: false };
    const queue = { state: 'full', entries: [ordinary] };
    const ctx = {
      queue, busy: false, stopInFlight: inFlight, id: 'q', retryableEntries: P.retryableEntries,
      haptic() {}, setBusy() {}, setNoRoom() {}, setRefused() {}, setStopping() {}, setStopFailed() {},
      noRoomLeft: () => false, reload: { current() {} },
      maglevEngine: {
        videoQueueStop: () => { stopCalls++; return stopCalls === 1 ? new Promise((resolve) => { finishStop = resolve; }) : Promise.resolve({ ok: true }); },
        getFreeSpace: async () => ({ ok: true }), videoQueueRetryFailed: async () => { retries++; return { ok: true }; },
      },
    };
    const stopAgain = run(screen.slice(start, end) + '\nstop;', ctx);
    const retryAgain = run(screen.slice(retryStart, retryEnd) + '\nretry;', ctx);
    const pending = stopAgain();
    await retryAgain();
    assert.equal(retries, 0, 'full queue waits for the delayed stop reply');
    finishStop({ ok: true }); await pending;
    await retryAgain();
    assert.equal(retries, 1, 'the same full queue can retry after stop settles');
    queue.state = 'running';
    await stopAgain();
    assert.equal(stopCalls, 2, 'the retried queue can be stopped again');
  }
  assert.match(read('components/ui/EmptyBlock.tsx'), /accessibilityLabel=\{(?:primary|secondary)\.accessibilityLabel\}/, 'empty actions forward their spoken label');
  assert.match(read('components/videoSites/SignInBlock.tsx'), /accessibilityLabel=\{b\.id === 'openBrowser'/, 'ordinary account fallback names the browser');
  for (const path of ['app/choose-videos.tsx', 'app/add-download.tsx', 'app/download-options.tsx', 'components/transfers/WorkRows.tsx']) {
    assert.match(read(path), /BROWSER_ACTION_ACCESSIBILITY_LABEL/, `${path} supplies the spoken browser name`);
  }
  console.log('queue UI review: all checks passed');
}

module.exports = checkQueueUi;
if (require.main === module) checkQueueUi().catch((e) => { console.error(e); process.exitCode = 1; });
