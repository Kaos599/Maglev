#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const read = (p) => fs.readFileSync(p, 'utf8');
const run = (s, env) => vm.runInNewContext(ts.transpileModule(s, {compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText, env);

async function main() {
  const P = await import('../utils/videoPlaylist.ts');
  const a = {result:'failed', code:'SITE_MAY_NEED_LOGIN'};
  const n = {result:'failed', code:'NETWORK'};
  const q = {state:'done', entries:[a,n], pageUrl:'https://example.invalid/list'};
  assert.equal(P.safeBulkRetryCount(q), 1, 'an ordinary failure remains retryable alongside an account failure');
  assert.equal(P.safeBulkRetryCount({...q, entries:[a]}), 0, 'an account-only failure does not invent consent');
  assert.equal(P.safeBulkRetryCount({...q, entries:[a,{result:'listStopped'}], stoppedWhy:'account'}), 0, 'account-stopped entries need consent');
  const screen = read('app/choose-videos.tsx');
  assert.match(screen, /cleanupPending/, 'cleanup exhaustion remains visible and retryable');
  assert.match(read('components/transfers/WorkRows.tsx'), /cleanupPending/, 'Transfers exposes cleanup recovery');
  const start = screen.indexOf('  const stopAccount = async () => {', screen.indexOf('function QueueView('));
  const end = screen.indexOf('\n  const stop = async () => {', start);
  assert(start >= 0 && end > start);
  for (const outcome of ['ok','failure','reject']) {
    let failed = false, reloads = 0;
    const f = run(screen.slice(start,end)+'\nstopAccount;', {busy:false, stopInFlight:{current:false}, id:'q', setBusy(){},
      setAccountStopFailed(v){failed=v}, reload:{current(){reloads++}},
      maglevEngine:{videoQueueStopAccount:async()=>{if(outcome==='reject')throw Error(); return {ok:outcome==='ok'}}}});
    await f();
    assert.equal(failed, outcome !== 'ok', `account stop ${outcome}`);
    assert.equal(reloads, 1);
  }
  {
    const calls = [];
    let release;
    const common = { busy: false, stopInFlight: { current: false }, id: 'q', setBusy() {},
      setAccountStopFailed() {}, setStopping() {}, setStopFailed() {}, haptic() {}, reload: { current() {} },
      maglevEngine: {
        videoQueueStopAccount: () => { calls.push('account'); return new Promise((resolve) => { release = resolve; }); },
        videoQueueStop: async () => { calls.push('queue'); return { ok: true }; },
      } };
    const stopEnd = screen.indexOf('  const done = async () => {', end);
    const handlers = run(screen.slice(start, stopEnd) + '\n({ stopAccount, stop })', common);
    const pending = handlers.stopAccount();
    await Promise.all([handlers.stopAccount(), handlers.stop()]);
    assert.deepEqual(calls, ['account'], 'both Stop controls share immediate admission');
    release({ ok: true });
    await pending;
    await handlers.stop();
    assert.deepEqual(calls, ['account', 'queue'], 'the other Stop is available after settlement');
  }
  {
    const source = read('components/transfers/useVideoWork.ts');
    const policies = source.slice(source.indexOf('export function queueLive'), source.indexOf('/**\n * The reason line')).replace(/^export /gm, '');
    const effectEnd = '  }, [queues, rerender, dismiss]);';
    const effect = source.slice(source.indexOf('  const settledAt ='), source.indexOf(effectEnd) + effectEnd.length);
    const pending = { id: 'pending', batch: true, state: 'done', createdAt: 0, cleanupPending: true };
    const failed = { ...pending, counts: {failed: 1} };
    const sent = [], seen = { current: { [pending.id]: 1 } };
    const env = {
      keepsWaiting: () => false, batchUndoWindowMs: () => 8000,
      Date: { now: () => 100000 }, useRef: () => seen, useEffect: (fn) => fn(),
      queues: [pending], dismiss: async (id) => { sent.push(id); }, setTimeout: () => 1,
      clearTimeout() {}, rerender: 0,
    };
    const results = run(`${policies}\n${effect}\n({staleQueueIds});`, { ...env });
    const stale = results.staleQueueIds([failed], new Set([failed.id]), 100000);
    assert.equal(sent.length + stale.length, 0, 'neither automatic dismissal path dispatches while cleanup is pending');
    assert.equal(seen.current[pending.id], undefined, 'pending cleanup retires the old completion timer');
    assert.equal(results.staleQueueIds([{ ...failed, cleanupPending: false }], new Set([failed.id]), 100000).join(), failed.id,
      'settled stale cleanup can be dismissed');
    env.queues = [{ ...pending, cleanupPending: false }];
    run(`${policies}\n${effect}`, { ...env });
    assert.equal(sent.length, 0, 'settled completion starts a new dismissal timer');
    env.Date.now = () => 109000;
    run(`${policies}\n${effect}`, { ...env });
    assert.deepEqual(sent, [pending.id], 'completed cleanup can be dismissed after its wait');
  }
  const native = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/VideoWork.kt');
  assert.match(native, /fun mayUseAccount\([\s\S]{0,200}catch \(_: Exception\) \{ true \}/, 'unknown grant state retains Stop');
  assert.match(native, /liveQueueStates = setOf\("running", "waitingNetwork"\)/, 'a network wait still offers revocation');
  assert.match(native, /val grants by lazy [^\n]*SignInGrants\.activeQueues\(c, liveIds\)/, 'one fresh grant read per interested poll');
  assert.match(native, /row\["usesAccount"\] = mayUseAccount\(item\.state in liveQueueStates, held\) \{ item\.id in grants\.getOrThrow\(\) \}/, 'grant read errors still use the fail-closed helper');
  assert.match(native, /if \(item\.state != "undoing" && PlaylistQueue\.cleanupPending\(item\.id\)\) row\["cleanupPending"\] = true/,
    'only a close that failed is offered to the person: not one under way, not one a start will finish, not a running Undo');
  assert.match(native, /optBoolean\("cleanupDue"\)[\s\S]{0,150}Finish stopping this list first/, 'unfinished cleanup cannot be silently dismissed');
  const playlist = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/PlaylistQueue.kt');
  assert.match(playlist, /fun closeOutSafely\(/, 'cleanup errors must be contained and retried');
  assert.match(playlist, /closeOutSafely\(c, qid\)/, 'automatic completion uses the safe cleanup');
  assert.match(playlist, /timer\.schedule\(/, 'cleanup retry is scheduled');
  assert.match(playlist, /class QueueCloseRetryGate/, 'each delayed retry has a cancellable ticket');
  assert.match(playlist, /fun attemptClose\([^\n]*try \{\s+cleanup\(\)\s+true\s+\} catch \(t: Exception\)/, 'cleanup does not catch fatal errors');
  assert.match(playlist, /closePending\.add\(qid\)\s+val ok = attemptClose\(/, 'a close cut off by a fatal error stays one to try again');
  assert.match(playlist, /runEntry\(c, q, e, iterSnap\)\s+\} catch \(t: Throwable\)/, 'one entry that runs out of memory fails alone and the list goes on');
  assert.match(playlist, /drained = loop\(c\)\s+\} catch \(t: Throwable\)/, 'a fatal error stops the runner, not the app');
  assert.match(playlist, /closeRetries\.cancel\(id\)/, 'restarting a queue cancels its pending retry');
  assert.match(playlist, /closeRetries\.take\(qid, ticket\)/, 'a cancelled timer cannot act');
  assert.match(playlist, /optString\("cleanupRun"\) == run/, 'a timer checks the current run before cleanup');
  assert.doesNotMatch(playlist, /closeOutSafely\(c, qid\)\s*\}\s*,\s*30/, 'a failed timer cannot reschedule itself');
  assert.match(playlist, /put\("cleanupDue", true\)[\s\S]{0,200}VideoWork\.save\(/, 'the cleanup obligation is saved before cleanup');
  for (const method of ['retryFailed', 'retryWithAccount']) {
    const start = playlist.indexOf(`    fun ${method}(`);
    const end = playlist.indexOf(`    private fun ${method}Locked(`, start);
    assert(start >= 0 && end > start);
    assert.doesNotMatch(playlist.slice(start, end), /closeRetries\.cancel/, `a refused ${method} preserves the scheduled cleanup`);
  }
  const again = playlist.slice(playlist.indexOf('    private fun retryFailedLocked('), playlist.indexOf('    private fun saveFailure('));
  assert.match(again, /if \(q0\.optBoolean\("batch"\) && !wasFull\) return refused/, 'a batch runs again only after it filled the storage');
  assert.match(again, /remove\("stoppedWhy"\)[\s\S]{0,120}q\.remove\("stoppedSites"\)/, 'a batch that runs again forgets which sites stopped it');
  const undo = playlist.slice(playlist.indexOf('    private fun beginUndoLocked('), playlist.indexOf('    private fun finishUndo('));
  assert.match(undo, /put\("cleanupDue", true\)\s+q\.put\("state", "undoing"\)\s+VideoWork\.save/, 'Undo persists cleanup before the worker is scheduled');
  assert.match(playlist, /resumeCleanup\(c\)\s+drained = loop\(c\)/, 'startup finishes the close of ended lists even if no live queues remain');
  assert.match(playlist, /canCloseQueue\(q\) && q\.optBoolean\("cleanupDue"\) && id !in closePending/, 'every ended list is closed at a start, and starting another queue cannot rearm an exhausted cleanup timer');
  assert.match(playlist, /told !in toldRuns\) \{\s+VideoNotices\.queueEnded\(c, q\)\s+toldRuns\.add\(told\)/, 'a close tried again posts its result once');
  assert.match(playlist, /isJobReceipt\(fresh, qid\) && !fresh\.optBoolean\("cleanupDue"\)/, 'post receipts survive until cleanup succeeds');
  assert.match(playlist, /fun canCloseQueue[^\n]*undoCleanupDue\(q\)/, 'Undo completion cannot strand an existing cleanup obligation');
  assert.match(playlist, /if \(canCloseQueue\(q\)\)/, 'explicit Stop can retry cleanup after Undo');
  const explicit = playlist.slice(playlist.indexOf('    private fun stopLocked('), playlist.indexOf('        if (!closeOutSafely(c, id))'));
  assert.doesNotMatch(explicit, /closeRetries\.cancel/, 'a Stop that cannot read or save the queue leaves the pending ticket active');
  const home = read('app/(tabs)/index.tsx');
  assert.match(home, /videoQueueStopAccount\(id\)/, 'Transfers handles the actual result');
  const hs = home.indexOf('  const stopAccount = useCallback(');
  const he = home.indexOf('\n  const work = useMemo(', hs);
  assert(hs >= 0 && he > hs);
  for (const which of ['stopAccount', 'stopQueue']) for (const outcome of ['ok', 'failure', 'reject']) {
    const notices = [], states = [], calls = [];
    const stop = run(home.slice(hs,he)+`\n${which};`, {
      useCallback: (fn) => fn, accountStops: {current:new Set()},
      setAccountStopBusy: (update) => { states.push(update(states.at(-1) ?? {})); },
      messageBarCopy: {tryAgain:'Try again'}, PLAYLIST_COPY: {stopFailed:'Could not stop', accountStopFailed:'Could not stop using your account'}, showNotice: (notice) => notices.push(notice),
      maglevEngine: Object.fromEntries(['videoQueueStopAccount','videoQueueStop'].map((name) => [name, async (id)=>{calls.push(id); if(outcome==='reject')throw Error(); return {ok:outcome==='ok'}}])),
    });
    await stop('q');
    assert.equal(notices.length, outcome === 'ok' ? 0 : 1, `Transfers ${which} reports ${outcome}`);
    assert.equal(states.at(-1).q, undefined, 'busy state clears');
    if (outcome !== 'ok') {
      assert.equal(typeof notices[0].onAction, 'function');
      notices[0].onAction();
      await new Promise(setImmediate);
      assert.deepEqual(calls, ['q','q'], 'the notice retries the same account stop');
    }
  }
  console.log('queue recovery review passed');
}
module.exports = main;
if (require.main === module) main().catch((e)=>{console.error(e); process.exitCode=1});
