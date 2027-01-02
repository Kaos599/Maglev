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
      ...P, queueAllAdded: (item) => !!item.allAdded, queuePaused: () => false,
      queueLive: (item) => item.state === 'running' || item.state === 'waitingNetwork', batchCanUndo: () => false,
      listStoppedLine: () => null,
      C: { title: 'Videos', summary: { done: () => 'Done', full: () => 'Full', stopped: () => 'Stopped' }, tryAgain: 'Try again', tryAgainFailed: (n) => `Retry ${n}`, showDetails: 'Details', cleanupFailed: 'Could not finish stopping' },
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
    assert(mixed[0].buttons.some((b) => b.label === 'Try again'), 'Transfers offers an unnumbered retry for the ordinary failure');
    const clear = makeRows({ ...work, queues: [{ ...q, id: 'q', total: 1, entries: [ordinary] }] });
    assert(clear[0].buttons.some((b) => b.label === 'Retry 1'), 'Transfers keeps known ordinary bulk retry');
    const finished = { ...q, id: 'q', total: 1, allAdded: true, entries: [{ ...ordinary, result: 'added' }] };
    assert.equal(makeRows({ ...work, queues: [finished] }).length, 0, 'ordinary completed queue remains hidden');
    const cleanup = makeRows({ ...work, queues: [{ ...finished, cleanupPending: true }] });
    assert.equal(cleanup.length, 1, 'completed queue remains visible while cleanup needs attention');
    assert(cleanup[0].buttons.some((b) => b.label === 'Details'), 'cleanup has an explicit recovery route');
    assert(!cleanup[0].buttons.some((b) => b.label === 'Remove'), 'cleanup is not dismissible early');
    for (const batch of [true, false]) {
      for (const cleanupPending of [true, false]) {
        for (const undoRetryable of [true, false]) {
          const calls = [];
          const item = { ...q, id: 'receipt', title: 'Test', state: 'undoIncomplete', entries: [ordinary], total: 1, batch, cleanupPending, undoRetryable };
          const [row] = makeRows({ ...work, queues: [item], undo: (...args) => calls.push(args) });
          const labels = row.buttons.map((button) => button.label);
          assert.equal(labels.includes('Remove'), !cleanupPending && !undoRetryable);
          assert.equal(labels.includes('Try again'), undoRetryable);
          if (cleanupPending) assert(labels.includes('Details'), 'cleanup stays accessible beside removal retry');
          row.buttons.find((button) => button.label === 'Try again')?.onPress();
          assert.deepEqual(calls, undoRetryable ? [['receipt', true]] : []);
        }
      }
    }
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
  assert.match(screen, /const canStopAdding = queue.state === 'running' \|\| queue.state === 'waitingNetwork'/, 'Undo in progress cannot show a Stop adding control');
  assert.match(screen, /const canRetryStop = settled && \(cleanupPending \|\| stopFailed\)/, 'pending cleanup exposes a retry after Undo settles');
  const accountAction = screen.match(/const accountAction = ([^;]+);/)?.[1] ?? '';
  const stopAction = screen.match(/const stopAction = ([^;]+);/)?.[1] ?? '';
  assert.match(accountAction, /^accountStopFailed \|\| \(canStopAdding && queue\.usesAccount\) \? \(\s*<Button label=\{signInCopy\.queueStopAccount\}/);
  assert.match(accountAction, /disabled=\{busy \|\| stopping\} onPress=\{\(\) => void stopAccount\(\)\}/);
  assert.match(stopAction, /^canStopAdding \|\| canRetryStop \? \(\s*<Button label=\{stopping \? C\.stopping : canStopAdding \? C\.stopAdding : C\.tryAgain\}/);
  assert.match(stopAction, /disabled=\{busy \|\| stopping\} onPress=\{\(\) => void stop\(\)\}/);
  assert.match(screen, /accountAction && stopAction \? <ButtonPair keepOrder>\{accountAction\}\{stopAction\}<\/ButtonPair> : accountAction \?\? stopAction/,
    'running queue stops share an accessible pair in account-first order, otherwise show only the available stop');
  assert.match(read('modules/maglev-engine/src/MaglevEngine.types.ts'), /cleanupPending\?: boolean/, 'cleanup is a typed queue bridge field');
  {
    const start = screen.indexOf('  useEffect(() => {\n    if (!focused) return;', screen.indexOf('function QueueView('));
    const end = screen.indexOf('\n\n  const tryWithAccount', start);
    assert(start >= 0 && end > start);
    const requests = [], timers = new Map(), reload = { current: () => {} }, shown = [];
    let nextTimer = 0, appStateChanged;
    const env = { focused: true, lastSnapshot: { current: null }, AppState: {
      currentState: 'active',
      addEventListener: (_, fn) => { appStateChanged = fn; return { remove() {} }; },
    }, id: 'q', onClose() {}, retriedPostUndo: { current: false }, reload, READ_RETRIES: 3, READ_RETRY_MS: 100, POLL_MS: 1000,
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
    reload.current();
    requests[4]({ ok: true, queues: [{ id: 'q', state: 'undone', cleanupPending: true }] });
    await new Promise(setImmediate);
    reload.current();
    requests[5]({ ok: false });
    await new Promise(setImmediate);
    assert.equal(shown.at(-1).cleanupPending, true, 'a failed read cannot confirm removal');
    reload.current();
    requests[6]({ ok: true, queues: [] });
    await new Promise(setImmediate);
    assert.equal(shown.at(-1), null, 'a removed receipt cannot keep showing a cleanup failure');
    appStateChanged('background');
    reload.current();
    assert.equal(requests.length, 7, 'a background queue cannot poll');
    appStateChanged('active');
    requests[7]({ ok: true, queues: [{ id: 'q', state: 'running' }] });
    await new Promise(setImmediate);
    const rendered = shown.length;
    reload.current();
    requests[8]({ ok: true, queues: [{ id: 'q', state: 'running' }] });
    await new Promise(setImmediate);
    assert.equal(shown.length, rendered, 'an unchanged queue does not render again');
  }
  const countLine = screen.match(/const retryable = [^\n]+/);
  assert(countLine, 'queue details has a retry count');
  for (const [entries, expected] of [[[account], 0], [[account, ordinary], 1]]) {
    const visibleCount = run(countLine[0] + '\nretryable;', {
      undoIncomplete: false, isBatch: false, reopen: null, unreached: 0, queue: { ...q, entries }, bulkRetryCount: P.bulkRetryCount,
      retryableEntries: P.retryableEntries, safeBulkRetryCount: P.safeBulkRetryCount,
    });
    assert.equal(visibleCount, expected, 'queue details enables only a known non-account retry');
  }
  {
    const queue = { ...q, stoppedWhy: 'other', listStoppedBy: 'SITE_RATE_LIMITED',
      entries: [account, { ...ordinary, code: 'SITE_RATE_LIMITED' }, { id: 'c', result: 'listStopped' }, { id: 'd', result: 'listStopped' }] };
    const result = run(countLine[0] + '\nretryable;', {
      undoIncomplete: false, isBatch: false, reopen: null, queue, unreached: P.unreachedCount(queue),
      bulkRetryCount: P.bulkRetryCount, safeBulkRetryCount: P.safeBulkRetryCount, retryableEntries: P.retryableEntries,
    });
    assert.equal(result, 3, 'queue details enables the unnumbered Resume for the independently eligible entries');
  }
  {
    const from = screen.indexOf('      let shown = found;');
    const to = screen.indexOf('      // A completed cleanup', from);
    for (const state of ['running', 'paused', 'done']) {
      const found = { state, batch: true, usesAccount: state === 'running', cleanupPending: state === 'done', noticeShowing: true };
      const entry = { id: 'entry' };
      let shown;
      const merge = run('(async () => {' + screen.slice(from, to) + '})', {
        found, id: 'q', alive: true, mine: 1, generation: 1, lastSnapshot: { current: null }, setGone() {}, setQueue: (value) => { shown = value; },
        maglevEngine: { linkQueueGet: async () => ({ ok: true, queue: { state: 'running', entries: [entry] } }) },
      });
      await merge();
      assert.deepEqual({ ...shown }, { ...found, entries: [entry] });
    }
    const fromRetry = screen.indexOf('  const retryFailedHere = async');
    const toRetry = screen.indexOf('  const retry = async', fromRetry);
    let busy = false, refused = false;
    const stopInFlight = { current: false };
    const failed = run(screen.slice(fromRetry, toRetry) + '\nretryFailedHere;', {
      busy, stopInFlight, id: 'q', haptic() {}, setBusy: (value) => { busy = value; },
      setRefused: (value) => { refused = value; },
      maglevEngine: { videoQueueRetryFailed: async () => { throw Error('offline'); } },
    });
    await failed();
    assert.equal(busy, false);
    assert.equal(stopInFlight.current, false);
    assert.equal(refused, true);
  }
  const start = screen.indexOf('  const stop = async () => {', screen.indexOf('function QueueView('));
  const end = screen.indexOf('\n  const done = async () => {', start);
  assert(start >= 0 && end > start);
  for (const outcome of ['ok', 'failure', 'reject']) {
    let complete, enabled = true, refused = false, calls = 0, reloaded = 0;
    const stopInFlight = { current: false };
    const handler = run(screen.slice(start, end) + '\nstop;', {
      stopInFlight, busy: false, stopping: false, id: 'q', haptic() {}, setStopping: (v) => { enabled = !v; },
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
  assert.match(screen, /accessibilityLabel=\{canRetryStop && !stopping \? C\.cleanupFailed : undefined\}/,
    'cleanup retry has a distinct spoken name from a download retry');
  for (const [state, cleanupPending, expected] of [
    ['paused', false, 0], ['undone', true, 0], ['undone', false, 0], ['stopped', true, 0],
    ['stopped', false, 1], ['full', true, 1], ['done', true, 1],
  ]) {
    const queue = { ...q, state, cleanupPending, entries: [ordinary], quality: '720p', title: 'List' };
    const legacy = { ...queue, entries: [{ ...ordinary, kind: 'photo', id: 'photo-3' }] };
    assert.equal(!!P.reselectPost(legacy), !!expected, 'legacy positions cannot restart a held or withdrawn post');
    const calls = [];
    const env = {
      ...P, queue, undoIncomplete: false, isBatch: false, reopen: null, undoIncomplete: false, busy: false, stopInFlight: { current: false },
      id: 'old', haptic() {}, setBusy() {}, setNoRoom() {}, setRefused() {}, setStopping() {}, noRoomLeft: () => false,
      retryFailedHere: async () => calls.push('in-place'), reload: { current() {} },
      router: { replace: ({params}) => calls.push(params.queue) }, showNotice: () => calls.push('notice'),
      notices: { engine: { removeFailed: () => 'dismiss failed' } },
      maglevEngine: {
        getFreeSpace: async () => null, videoQueueRetryFailed: async () => { calls.push('in-place'); return {ok:true}; },
        videoQueueStart: async () => { calls.push('start'); return {ok:true,id:'new'}; },
        videoWorkDismiss: async () => { calls.push('dismiss'); return {ok:false}; },
      },
    };
    assert.equal(run(countLine[0] + '\nretryable;', env), expected, state + ' cleanup=' + cleanupPending);
    const retryQueue = run(screen.slice(retryStart, retryEnd) + '\nretry;', env);
    await retryQueue();
    assert.deepEqual(calls, !expected ? [] : state === 'stopped' ? ['start','dismiss','notice','new'] : ['in-place']);
    // A batch of links runs again in place only after it filled the storage.
    assert.equal(run(countLine[0] + '\nretryable;', { ...env, isBatch: true, queue: { ...queue, batch: true } }), state === 'full' ? 1 : 0, 'batch ' + state);
    if (state === 'stopped' && expected) {
      calls.length = 0;
      env.maglevEngine.videoWorkDismiss = async () => { throw Error('lost reply'); };
      await retryQueue();
      assert.deepEqual(calls, ['start','notice','new']);
    }
  }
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
  await require('./test-queue-recovery-review')();
  console.log('queue UI review: all checks passed');
}

module.exports = checkQueueUi;
if (require.main === module) checkQueueUi().catch((e) => { console.error(e); process.exitCode = 1; });
