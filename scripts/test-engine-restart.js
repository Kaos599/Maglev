#!/usr/bin/env node
/**
 * Engine restart contract: after the native engine was stopped (notification "Shut down", auto-exit) the process
 * and the bridge survive. A call that returns NOT_INITIALIZED restarts the engine once with the last config
 * and retries once, but only for user actions (NATIVE_CONTRACT 39.3 E1; reads return NOT_INITIALIZED untouched).
 * Concurrent calls share one init. A failed restart surfaces its own error.
 *
 *   node scripts/test-engine-restart.js
 */
const { register, stripTypeScriptTypes } = require('node:module');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  ' + JSON.stringify(detail)}`);
  if (!ok) failed++;
}

const calls = [];
let running = true;
let initResult = { ok: true };
let initDelay = 0;
const native = {
  addListener: () => ({ remove() {} }),
  init: async (cfg) => {
    calls.push({ m: 'init', cfg });
    if (initDelay) await new Promise((r) => setTimeout(r, initDelay));
    if (initResult.ok) running = true;
    return initResult;
  },
  shutdown: async () => {
    calls.push({ m: 'shutdown' });
    return { ok: true };
  },
  setGovernance: async () => ({ ok: true }),
  setGlobalLimits: async () => ({ ok: true }),
  addTorrent: async (source, options) => {
    calls.push({ m: 'addTorrent', source, options });
    return running ? { ok: true, id: 'a', info_hash: 'h' } : { ok: false, code: 'NOT_INITIALIZED', message: "The download engine isn't running yet." };
  },
  probeUrl: async (_url, options) => {
    calls.push({ m: 'probeUrl', options });
    return running ? { ok: true, name: 'a.bin' } : { ok: false, code: 'NOT_INITIALIZED' };
  },
  probeStream: async (_url, options) => {
    calls.push({ m: 'probeStream', options });
    return running ? { ok: true } : { ok: false, code: 'NOT_INITIALIZED' };
  },
  downloadConflict: async () => {
    calls.push({ m: 'downloadConflict' });
    return running ? { ok: true, conflict: null, plan: "fresh" } : { ok: false, code: 'NOT_INITIALIZED' };
  },
  listTorrents: async () => {
    calls.push({ m: 'listTorrents' });
    return running ? { ok: true, torrents: [] } : { ok: false, code: 'NOT_INITIALIZED', message: 'stopped' };
  },
};
const inits = () => calls.filter((c) => c.m === 'init');
const count = (m) => calls.filter((c) => c.m === m).length;

register(
  'data:text/javascript,' +
    encodeURIComponent(
      `export async function resolve(s,c,n){ if(s==='expo-modules-core') return {url:'data:text/javascript,'+encodeURIComponent('export const Platform=globalThis.__fake.Platform;export const requireOptionalNativeModule=()=>globalThis.__fake.native;'),shortCircuit:true}; return n(s,c);}`
    )
);
globalThis.__DEV__ = false;
globalThis.__fake = { Platform: { OS: 'android' }, native };

(async () => {
  const { MaglevEngineBridge } = await import('../modules/maglev-engine/src/MaglevNativeBridge.ts');
  const { DEFAULT_SETTINGS } = await import('../modules/maglev-engine/src/MaglevSettings.types.ts');
  const { toNativeConfig } = await import('../modules/maglev-engine/src/toNativeConfig.ts');
  const { addErrorNotice, engineFailureAction } = await import('../utils/addErrorNotice.ts');
  const cfg = toNativeConfig(DEFAULT_SETTINGS);

  const fresh = async () => {
    calls.length = 0;
    running = true;
    initResult = { ok: true };
    initDelay = 0;
    const b = new MaglevEngineBridge();
    await b.start(DEFAULT_SETTINGS);
    calls.length = 0;
    return b;
  };

  for (const [method, args] of [
    ['shareFiles', ['t1', [{ index: 1, path: 'A/a.mp4', length: 23 }, { index: 7, path: 'B/b.txt', length: 19 }]]],
    ['shareDownloads', [[{ id: 'dl_1', name: 'a.zip' }, { id: 'dl_2', name: 'b.pdf' }]]],
  ]) {
    const b = await fresh();
    check(method + ' is available', typeof b[method] === 'function');
    if (typeof b[method] !== 'function') continue;
    const received = [];
    native[method] = async (...payload) => {
      received.push(payload);
      return running ? { ok: true } : { ok: false, code: 'NOT_INITIALIZED' };
    };
    const expected = JSON.stringify(args);
    const result = await b[method](...args);
    check(method + ' sends the complete selection once', result.ok && received.length === 1 && JSON.stringify(received[0]) === expected);
    running = false;
    const stopped = await b[method](...args);
    check(method + ' never reopens the chooser after shutdown', !stopped.ok && stopped.code === 'NOT_INITIALIZED' &&
      received.length === 2 && !running && !inits().length);
    delete native[method];
  }

  {
    const b = await fresh();
    let admissions = 0;
    native.resumeRestoredTorrent = async () => {
      calls.push({ m: 'resumeRestoredTorrent' });
      if (++admissions === 1) {
        running = false;
        return { ok: false, code: 'NOT_INITIALIZED' };
      }
      return { ok: true, started: true };
    };
    const result = await b.resumeRestoredTorrent('torrent', 'a'.repeat(32), 7);
    check('a restored torrent reply can be lost during shutdown without starting it again',
      !result.ok && result.code === 'NOT_INITIALIZED' && admissions === 1 && !inits().length && !running);
    delete native.resumeRestoredTorrent;
  }

  // A restart must not submit a superseded key as a new attempt.
  for (const action of ['replace', 'disconnect', 'cancel', 'other service']) {
    const b = await fresh();
    const init = native.init;
    let release, started;
    const restarting = new Promise(resolve => { started = resolve; });
    native.init = () => new Promise(resolve => { release = resolve; started(); });
    let attempts = 0;
    native.debridSaveKey = async () => ++attempts === 1 ? { ok: false, code: 'NOT_INITIALIZED' } : { ok: true };
    native.debridDisconnect = native.debridConnectCancel = async () => ({ ok: true });
    const pending = b.debridSaveKey('premiumize', 'fixture-A', 'A');
    await restarting;
    if (action === 'replace') await b.debridSaveKey('premiumize', 'fixture-B', 'B');
    else if (action === 'disconnect') await b.debridDisconnect('premiumize');
    else await b.debridConnectCancel(action === 'cancel' ? 'premiumize' : 'offcloud', 'A');
    release({ ok: true });
    const result = await pending;
    native.init = init;
    check('pending paste across restart: ' + action, action === 'other service'
      ? result.ok && attempts === 2
      : result.code === 'CANCELLED' && attempts === (action === 'replace' ? 2 : 1));
  }

  for (const method of ['debridConnectStart', 'debridConnectPoll']) {
    for (const action of ['cancel', 'disconnect', 'start', 'paste', 'other service']) {
      const b = await fresh();
      const init = native.init;
      let release, started;
      const restarting = new Promise(resolve => { started = resolve; });
      native.init = () => new Promise(resolve => { release = resolve; started(); });
      native.debridDisconnect = native.debridConnectCancel = async () => ({ ok: true });
      native.debridConnectStart = native.debridSaveKey = async () => ({ ok: true });
      if (method === 'debridConnectPoll') await b.debridConnectStart('torbox', 'A');
      let attempts = 0;
      native[method] = async () => ++attempts === 1 ? { ok: false, code: 'NOT_INITIALIZED' } : { ok: true };
      const pending = b[method]('torbox', 'A');
      await restarting;
      if (action === 'start') await b.debridConnectStart('torbox', 'B');
      else if (action === 'paste') await b.debridSaveKey('torbox', 'fixture', 'B');
      else if (action === 'disconnect') await b.debridDisconnect('torbox');
      else await b.debridConnectCancel(action === 'cancel' ? 'torbox' : 'alldebrid', 'A');
      release({ ok: true });
      const result = await pending;
      native.init = init;
      check(method + ' during restart: ' + action, action === 'other service'
        ? result.ok && attempts === 2
        : result.code === 'CANCELLED' && attempts === (action === 'start' && method === 'debridConnectStart' ? 2 : 1));
    }
  }

  // A dismissal while the retry itself is waiting must suppress its late result too.
  {
    const b = await fresh();
    let release, started;
    const retrying = new Promise(resolve => { started = resolve; });
    let attempts = 0;
    native.debridConnectStart = async () => ({ ok: true });
    native.debridConnectCancel = async () => ({ ok: true });
    native.debridConnectPoll = async () => ++attempts === 1 ? { ok: false, code: 'NOT_INITIALIZED' }
      : new Promise(resolve => { release = resolve; started(); });
    await b.debridConnectStart('torbox', 'A');
    const pending = b.debridConnectPoll('torbox', 'A');
    await retrying;
    await b.debridConnectCancel('torbox', 'A');
    release({ ok: true, state: 'connected' });
    check('late device poll retry cannot announce a cancelled connection', (await pending).code === 'CANCELLED');
  }

  {
    const b = await fresh();
    native.debridConnectStart = async () => ({ ok: true });
    native.debridConnectCancel = async () => ({ ok: true });
    let polls = 0;
    native.debridConnectPoll = async () => { polls++; return { ok: true, state: 'waiting' }; };
    await b.debridConnectStart('torbox', 'A');
    await b.debridConnectCancel('torbox', 'A');
    check('a poll after dismissal cannot create a new device attempt', (await b.debridConnectPoll('torbox', 'A')).code === 'CANCELLED' && polls === 0);
    await b.debridConnectStart('torbox', 'B');
    check('a new device attempt polls normally', (await b.debridConnectPoll('torbox', 'B')).ok && polls === 1);
  }

  {
    const b = await fresh();
    let polls = 0, cancels = 0;
    native.debridConnectStart = async (service, attemptId) => ({ ok: true, userCode: attemptId });
    native.debridConnectPoll = async (service, attemptId) => { polls++; return { ok: true, state: 'waiting', name: attemptId }; };
    native.debridConnectCancel = async () => { cancels++; return { ok: true }; };
    await b.debridConnectStart('torbox', 'A');
    const started = await b.debridConnectStart('torbox', 'B');
    check('a late poll from A cannot adopt replacement B', (await b.debridConnectPoll('torbox', 'A')).code === 'CANCELLED' && polls === 0);
    check('a late cancel from A cannot retire replacement B', (await b.debridConnectCancel('torbox', 'A')).code === 'CANCELLED' && cancels === 0);
    const current = await b.debridConnectPoll('torbox', 'B');
    check('the originating ID reaches native Start and Poll', started.userCode === 'B' && current.name === 'B' && polls === 1);
    check('cancel still reaches native for the current attempt', (await b.debridConnectCancel('torbox', 'B')).ok && cancels === 1);
  }

  {
    const source = readFileSync(join(__dirname, '../components/settings/DebridAccountSheet.tsx'), 'utf8');
    const hooks = source.slice(source.indexOf('  const [view,'), source.indexOf('  const copyCode ='));
    const slots = [], effects = [], timers = [], starts = [], polls = [], cancels = [];
    let at = 0, ids = 0, closed = 0, finishStart;
    const slot = f => slots[at++] ??= f();
    const memo = (f, deps) => {
      const state = slot(() => ({}));
      if (!state.deps || deps.some((v, i) => v !== state.deps[i])) {
        state.value = f();
        state.deps = deps;
      }
      return state.value;
    };
    const effect = (f, deps) => {
      const state = slot(() => ({}));
      memo(() => effects.push(() => { state.clean?.(); state.clean = f(); }), deps);
    };
    const renderHooks = runInNewContext(stripTypeScriptTypes(`(function (visible) {${hooks}\nreturn { start, close }; })`), {
      useRef: current => slot(() => ({ current })),
      useState: value => {
        const state = slot(() => ({ value }));
        return [state.value, next => { state.value = next; }];
      },
      useCallback: (f, deps) => memo(() => f, deps),
      useMemo: memo,
      useEffect: effect,
      useLayoutEffect: effect,
      setTimeout: f => { timers.push(f); return timers.length; },
      clearTimeout() {}, // A timer already queued can still run.
      randomUUID: () => String(++ids),
      haptic() {}, showNotice() {}, onChanged() {}, onClose: () => { closed++; },
      connected: false, name: 'TorBox', service: 'torbox', vpnOnly: false, DEFAULT_POLL_SEC: 5,
      maglevEngine: {
        debridConnectStart: async (_, id) => {
          starts.push(id);
          if (id === '3') return new Promise(resolve => { finishStart = resolve; });
          return { ok: true, intervalSec: 1 };
        },
        debridConnectPoll: async (service, id) => { polls.push(id); return { ok: true, state: 'waiting' }; },
        debridConnectCancel: async (service, id) => { cancels.push(id); return { ok: true }; },
      },
    });
    const render = (visible = true) => {
      at = 0;
      const result = renderHooks(visible);
      effects.splice(0).forEach(f => f());
      return result;
    };
    await render().start();
    const first = render();
    const oldTimer = timers[0];
    await first.start();
    const current = render();
    await oldTimer();
    check('the old sheet timer does not dispatch after the replacement starts', polls.length === 0);
    const before = cancels.length;
    first.close();
    check('the old sheet close callback leaves the replacement open', cancels.length === before && closed === 0);
    await timers.at(-1)();
    check('the current sheet timer sends the ID from its own Start', polls.length === 1 && polls[0] === '2');
    current.close();
    check('the current sheet close cancels its own Start', cancels.at(-1) === '2' && closed === 1);

    render(false);
    const startView = render();
    const beforeStartCancel = cancels.length;
    const beforeStartTimers = timers.length;
    const pending = startView.start();
    startView.close();
    check('Close before device Start renders cancels its exact attempt and dismisses',
      closed === 2 && cancels.length === beforeStartCancel + 1 && cancels.at(-1) === '3');
    finishStart({ ok: true, intervalSec: 1 });
    await pending;
    render();
    check('device Start success after early Close cannot schedule a poll', timers.length === beforeStartTimers);

    render(false);
    const queuedView = render();
    const beforeQueuedStart = starts.length;
    queuedView.close();
    await queuedView.start();
    check('queued device Start cannot dispatch after Close before the sheet hides', starts.length === beforeQueuedStart);
    render(false);
    render();
    const beforeReopenedStart = starts.length;
    await queuedView.start();
    check('queued device Start cannot dispatch in a reopened sheet', starts.length === beforeReopenedStart);
  }

  for (const method of ['probeUrl', 'probeStream']) {
    const b = await fresh();
    running = false;
    const url = 'https://files.test/a';
    const result = await b[method](url, { passiveProbe: true, name: 'test' });
    check(method + ' automatic probe leaves shutdown intact', !result.ok && result.code === 'NOT_INITIALIZED' &&
      count(method) === 1 && !running && !inits().length);
    check(method + ' consumes the policy flag before native', calls[0].options.name === 'test' && !('passiveProbe' in calls[0].options));
    const explicit = await b[method](url, {});
    check(method + ' deliberate user command keeps restart behavior', explicit.ok && running && inits().length === 1);
  }

  // A Found file arrives asynchronously. The restart prompt must precede any init.
  {
    const b = await fresh();
    const url = 'https://files.test/auto.bin';
    const { lookupRecovery } = await import('../utils/downloadDuplicate.ts');
    const probe = async () => {
      const result = await b.probeUrl(url, { passiveProbe: true });
      return result.ok ? b.downloadConflict(url, { name: result.name }) : result;
    };
    running = false;
    const stopped = await probe();
    let retried;
    const button = lookupRecovery(stopped, async () => (await b.restart(DEFAULT_SETTINGS)).ok, () => { retried = probe(); });
    check('automatic entry stops after the first probe', button.stopped && calls.map(c => c.m).join() === 'probeUrl');
    await button.onPress();
    check('approved restart checks the URL and destination in order', (await retried)?.plan === 'fresh' &&
      calls.filter(c => ['probeUrl', 'init', 'downloadConflict'].includes(c.m)).map(c => c.m).join() ===
        'probeUrl,init,probeUrl,downloadConflict');
  }

  // A hidden transfer causes automatic rechecks even after Shut down.
  {
    const b = await fresh();
    running = false;
    const poll = () => b.downloadConflict('https://files.test/a', { name: 'a.bin' });
    const first = await poll();
    const second = await poll();
    check('duplicate polling leaves a stopped engine stopped',
      !first.ok && !second.ok && second.code === 'NOT_INITIALIZED' && count('downloadConflict') === 2 && !running && !inits().length);
    const { lookupRecovery } = await import('../utils/downloadDuplicate.ts');
    let after;
    const button = lookupRecovery(second, async () => (await b.restart(DEFAULT_SETTINGS)).ok, () => { after = poll(); });
    check('showing restart leaves the engine stopped', !running && !after && !inits().length);
    await button.onPress();
    check('explicit restart polls once for a fresh destination', (await after)?.plan === 'fresh' &&
      count('downloadConflict') === 3 && running && inits().length === 1);
  }

  calls.length = 0;
  {
    const b = new MaglevEngineBridge();
    const seen = [];
    let enabled = false;
    native.newsState = async () => ({ enabled, locked: false, channel_blocked: true });
    native.setNewsEnabled = async value => { enabled = value; return native.newsState(); };
    native.noteNewsUse = async kind => { seen.push(kind); };
    native.newsReady = async (...args) => { seen.push(args); };
    native.openNotificationSettings = async channel => { seen.push(channel); };
    check('reminders start off', !(await b.newsState()).enabled);
    const saved = await b.setNewsEnabled(true);
    check('blocked channel keeps the native choice', saved.enabled && saved.channelBlocked);
    await b.noteNewsUse('browser');
    await b.newsReady('1.8', true, false, ['support']);
    await b.openNotificationSettings('news');
    check('reminders work before init with no restart', !inits().length && JSON.stringify(seen) === '["browser",["1.8",true,false,["support"]],"news"]');
    native.openNotificationSettings = async () => ({ ok: false });
    check('Android settings error is visible to the caller', await b.openNotificationSettings('news').then(() => false, () => true));
    native.newsState = async () => ({ ok: false, enabled: false, locked: true, channelBlocked: false });
    check('native error wins over lock flags', await b.newsState().then(() => false, () => true));
    native.newsState = async () => ({ ok: false });
    check('failed read never masquerades as off', await b.newsState().then(() => false, () => true));
    delete native.setNewsEnabled;
    check('missing native setter never reports success', await b.setNewsEnabled(false).then(() => false, () => true));
    const { MaglevMockEngine } = await import('../modules/maglev-engine/src/MaglevMockEngine.ts');
    const mock = new MaglevMockEngine();
    check('mock starts enabled and preserves an explicit opt-out', (await mock.newsState()).enabled && !(await mock.setNewsEnabled(false)).enabled && !(await mock.newsState()).enabled && (await mock.setNewsEnabled(true)).enabled);
  }

  // Reminder reads and passive storage probes must both leave a stopped engine alone.
  {
    const b = await fresh();
    running = false;
    native.newsState = async () => ({ enabled: true, locked: false, channel_blocked: false });
    const reminder = await b.newsState();
    const probe = await b.probeUrl('https://files.test/stopped', { passiveProbe: true });
    check('reminder read and passive storage probe do not restart a stopped engine',
      reminder.enabled && !probe.ok && probe.code === 'NOT_INITIALIZED' && !running && inits().length === 0 && count('probeUrl') === 1);
    const restarted = await b.restart(DEFAULT_SETTINGS);
    const checked = await b.probeUrl('https://files.test/stopped', { passiveProbe: true });
    check('explicit restart permits the later passive probe without an extra restart',
      restarted.ok && checked.ok && running && inits().length === 1 && count('probeUrl') === 2);
  }

  for (const method of ['delete', 'removeDownload']) {
    const booting = new MaglevEngineBridge();
    let callsDuringStartup = 0;
    native[method] = async () => {
      callsDuringStartup++;
      return { ok: true };
    };
    booting.expectStart();
    const pending = booting[method]('same-id', true, 'original');
    await booting.start(DEFAULT_SETTINGS);
    check(method + ' does not wait for startup to act on a replacement',
      (await pending).code === 'NOT_INITIALIZED' && callsDuringStartup === 0);

    const b = await fresh();
    let replacementRemoved = false;
    native[method] = async (id, deleteFiles, transferInstance) => {
      calls.push({ m: method, id, deleteFiles, transferInstance });
      if (!running) return { ok: false, code: 'NOT_INITIALIZED' };
      replacementRemoved = true;
      return { ok: true };
    };
    const missing = await b[method]('same-id', true);
    check(method + ' rejects a missing instance before native', !missing.ok && count(method) === 0);
    running = false;
    const result = await b[method]('same-id', true, 'original');
    check(method + ' leaves the confirmation stopped without replaying on a replacement',
      result.code === 'NOT_INITIALIZED' && count(method) === 1 && inits().length === 0 && !replacementRemoved && calls.find((call) => call.m === method)?.transferInstance === 'original');
    // A restart and a separately confirmed action can still use the current row.
    if (!running) {
      const init = native.init;
      let finishInit;
      native.init = () => new Promise((resolve) => { finishInit = resolve; });
      const restarting = b.restart();
      try {
        const duringRestart = await b[method]('same-id', true, 'original');
        check(method + ' is refused while an explicit restart is pending',
          duringRestart.code === 'NOT_INITIALIZED' && count(method) === 1);
      } finally {
        native.init = init;
        running = true;
        finishInit({ ok: true });
        await restarting;
      }
      check(method + ' permits a new confirmation after an explicit restart',
        (await b[method]('same-id', true, 'replacement')).ok && count(method) === 2);
    }
    native[method] = async () => ({ ok: false, code: 'STORAGE_UNAVAILABLE', details: { row_removed: true } });
    check(method + ' preserves a partial retirement result', (await b[method]('same-id', true, 'latest')).details?.rowRemoved === true);
  }

  {
    const b = await fresh();
    native.debridJobAction = async (id, action, children) => {
      calls.push({ m: 'debridJobAction', id, action, children });
      return running ? { ok: true } : { ok: false, code: 'NOT_INITIALIZED' };
    };
    const missing = await b.debridJobAction('job', 'cancel');
    check('debrid Cancel requires the selected child instance map', !missing.ok && count('debridJobAction') === 0);
    running = false;
    const stopped = await b.debridJobAction('job', 'cancel', { link: 'original' });
    const sent = calls.find((call) => call.m === 'debridJobAction');
    check('debrid Cancel sends the original child map and never replays after shutdown',
      stopped.code === 'NOT_INITIALIZED' && inits().length === 0 && sent && JSON.parse(sent.children).link === 'original');
    check('non-removal debrid actions keep normal engine restart behavior',
      (await b.debridJobAction('job', 'retry')).ok && inits().length === 1);
    native.debridJobAction = async () => ({ ok: true, children_unconfirmed: true });
    const partial = await b.debridJobAction('job', 'cancel', { link: 'original' });
    check('debrid Cancel preserves unconfirmed child cleanup', partial.ok && partial.childrenUnconfirmed === true);
  }

  {
    const b = await fresh();
    const files = [{ index: 2, path: 'Original folder/a.bin' }];
    const selection = { transferInstance: 'original', files };
    native.removeFiles = async (id, entries, token) => {
      calls.push({ m: 'removeFiles', id, entries, token });
      return running ? { ok: true, freed_bytes: 1 } : { ok: false, code: 'NOT_INITIALIZED' };
    };
    native.resolveFiles = async (id, action, indices, dir, proof) => {
      calls.push({ m: 'resolveFiles', id, action, indices, dir, proof });
      return running ? { ok: true } : { ok: false, code: 'NOT_INITIALIZED' };
    };
    check('the file actions require the selected instance before native',
      !(await b.removeFiles('same-id', files)).ok &&
      !(await b.resolveFiles('same-id', 'stop', [2], '')).ok &&
      count('removeFiles') === 0 && count('resolveFiles') === 0);
    running = false;
    const refused = await b.removeFiles('same-id', files, 'original');
    const refusedStop = await b.resolveFiles('same-id', 'stop', [2], '', selection);
    const sentRemove = calls.find((call) => call.m === 'removeFiles');
    const sentStop = calls.find((call) => call.m === 'resolveFiles');
    check('confirmed file actions forward the original values and never restart or replay',
      refused.code === 'NOT_INITIALIZED' && refusedStop.code === 'NOT_INITIALIZED' &&
      count('removeFiles') === 1 && count('resolveFiles') === 1 && inits().length === 0 &&
      sentRemove?.token === 'original' && JSON.stringify(sentRemove.entries) === JSON.stringify(files) &&
      sentStop?.proof === JSON.stringify(selection));
    check('ordinary file recovery still restarts and sends explicit null selection',
      (await b.resolveFiles('same-id', 'again', [2], '')).ok &&
      inits().length === 1 && calls.filter((call) => call.m === 'resolveFiles').at(-1).proof === 'null');
  }

  // (a) stopped engine: add restarts with lastConfig and succeeds
  {
    const b = await fresh();
    running = false;
    const r = await b.addTorrent('magnet:?xt=urn:btih:x');
    check('a: add succeeds after a restart', r.ok === true, r);
    check('a: init ran once with the last config', inits().length === 1 && JSON.stringify(inits()[0].cfg) === JSON.stringify(cfg), inits());
    check('a: add was tried twice (original, retry)', count('addTorrent') === 2, count('addTorrent'));
    check('a: later calls do not restart again', (await b.listTorrents()).ok && inits().length === 1);
  }

  {
    const b = await fresh();
    running = false;
    await b.addTorrent('content://fixture', { repairInfoHash: 'saved' });
    const attempts = calls.filter(c => c.m === 'addTorrent');
    check('a repair stays bound to the preview hash across a native restart', attempts.length === 2 &&
      attempts.every(c => c.source === 'content://fixture' && JSON.stringify(c.options) === '{"repair_info_hash":"saved"}'), attempts);
  }

  // (b) concurrent calls: one init
  {
    const b = await fresh();
    running = false;
    initDelay = 30;
    const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => b.addTorrent('x' + i)));
    check('b: all ten calls succeed', rs.every((r) => r.ok), rs.map((r) => r.code));
    check('b: exactly one init', inits().length === 1, inits().length);
  }

  // (c) init fails: the call carries init's failure, no second retry
  {
    const b = await fresh();
    running = false;
    initResult = { ok: false, code: 'STORAGE_UNAVAILABLE', message: 'Pick the folder again.' };
    const r = await b.addTorrent('x');
    check('c: result is the init failure', !r.ok && r.code === 'STORAGE_UNAVAILABLE' && r.debugMessage === 'Pick the folder again.', r);
    check('c: one init, one add attempt', inits().length === 1 && count('addTorrent') === 1, { i: inits().length, a: count('addTorrent') });
    check('c: the failure is marked engineStopped for the UI', r.engineStopped === true, r);
    check('c: screens stay mounted (status unchanged)', b.engineStatus.kind === 'ready', b.engineStatus);
  }

  // (d) init and shutdown never trigger a restart
  {
    const b = await fresh();
    running = false;
    initResult = { ok: false, code: 'NOT_INITIALIZED', message: 'x' };
    const r = await b.init(cfg);
    check('d: a failing init is not retried', !r.ok && inits().length === 1, inits().length);
    calls.length = 0;
    const s = await b.shutdown();
    check('d: shutdown does not init', inits().length === 0 && count('shutdown') === 1 && s.ok === true);
  }

  // (e) copy and the button
  {
    const n = addErrorNotice({ code: 'NOT_INITIALIZED', message: "The download engine isn't running yet." });
    check('e: bare NOT_INITIALIZED gets the plain fallback body, no button without a handler',
      n.notice.title === 'The downloader stopped' && n.notice.body === "It couldn't be started again." && !n.notice.actionLabel && !n.duplicate, n);
    check('e: DUPLICATE still maps', addErrorNotice({ code: 'DUPLICATE' }).duplicate === true);
  }

  // (f) button path: restart fails -> notice with action -> press it -> restart works -> retry succeeds
  {
    const b = await fresh();
    running = false;
    initResult = { ok: false, code: 'STORAGE_UNAVAILABLE', message: 'The folder is not available.' };
    const failedAdd = await b.addTorrent('x');
    const err = Object.assign(new Error(failedAdd.debugMessage), { code: failedAdd.code, engineStopped: failedAdd.engineStopped });
    let retried = null;
    const { notice } = addErrorNotice(err, () => {
      retried = b.restart().then(async (r) => (r.ok ? b.addTorrent('x') : r));
    });
    check('f: notice shows the real reason with a Start the downloader button',
      notice.title === 'The downloader stopped' && notice.body === 'The folder is not available.' && notice.actionLabel === 'Start the downloader' && typeof notice.onAction === 'function', notice);
    initResult = { ok: true }; // the user fixed the cause
    notice.onAction();
    const r = await retried;
    check('f: pressing it restarts and the retried add succeeds', r.ok === true && b.engineStatus.kind === 'ready', r);
    check('f: two inits in total (automatic attempt, button)', inits().length === 2, inits().length);
    // restart() reports a failure with the reason
    running = false;
    initResult = { ok: false, code: 'INTERNAL', message: 'boom' };
    const bad = await b.restart();
    check('f: restart() failure carries the reason', !bad.ok && bad.debugMessage === 'boom', bad);
  }

  // (g) unavailable-screen action mapping
  {
    check('g: PERMISSION -> Pick folder again', engineFailureAction('PERMISSION').action === 'pickFolder' && engineFailureAction('PERMISSION').label === 'Pick folder again');
    check('g: DISK_FULL and STORAGE_UNAVAILABLE -> Pick folder again', engineFailureAction('DISK_FULL').action === 'pickFolder' && engineFailureAction('STORAGE_UNAVAILABLE').action === 'pickFolder');
    check('g: other and unknown codes -> Start the downloader', engineFailureAction('INTERNAL').label === 'Start the downloader' && engineFailureAction(undefined).action === 'startEngine' && engineFailureAction('ENGINE_UNAVAILABLE').action === 'startEngine');
  }

  // (h) boot failure: status carries the code; restart() starts the engine
  {
    calls.length = 0;
    running = false;
    initResult = { ok: false, code: 'PERMISSION', message: 'No access to the folder.' };
    const b = new MaglevEngineBridge();
    await b.start(DEFAULT_SETTINGS);
    check('h: unavailable status carries the init code', b.engineStatus.kind === 'unavailable' && b.engineStatus.code === 'PERMISSION', b.engineStatus);
    initResult = { ok: true };
    const r = await b.restart(DEFAULT_SETTINGS);
    check('h: restart() after a failed boot brings the engine up', r.ok === true && b.engineStatus.kind === 'ready', { r, s: b.engineStatus });
  }

  // Run the native handoff checks outside this test's fake module loader.
  require('node:child_process').execFileSync(process.execPath, [require.resolve('./test-host-torrent-ticket')], { stdio: 'inherit' });
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed || process.exitCode ? 1 : 0);
})();

// Notification and tile actions start the engine first when Android killed it (Pause all / Resume all).
{
  const host = require('fs').readFileSync(require('path').join(__dirname, '../modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt'), 'utf8');
  const body = (name) => { const i = host.indexOf(`fun ${name}()`); return i < 0 ? '' : host.slice(i, host.indexOf('\n    }\n', i)); };
  for (const fn of ['pauseAllFromNotification', 'resumeAllFromNotification']) {
    const b = body(fn);
    const guard = b.indexOf('engineReadyForAction(');
    const work = b.search(/pauseAll\(\)|resumeAll\((onlyPausedByAll = true)?\)/);
    if (!(guard >= 0 && work > guard)) { console.error(`  FAIL ${fn} starts the engine before acting`); process.exitCode = 1; }
    else console.log(`  ok   ${fn} starts the engine before acting`);
  }
  if (!/private fun engineReadyForAction[\s\S]*?ensureStarted\(\)/.test(host)) { console.error('  FAIL engineReadyForAction uses ensureStarted (lifecycle lock)'); process.exitCode = 1; }
  else console.log('  ok   engineReadyForAction uses ensureStarted (lifecycle lock)');
}

// Headless start takes the lifecycle lock, and a start queued before a shutdown never resurrects it (contract 8.1).
{
  const fs = require('fs');
  const path = require('path');
  const main = path.join(__dirname, '../modules/maglev-engine/android/src/main');
  const dir = path.join(main, 'java/com/maglev/engine');
  const host = fs.readFileSync(path.join(dir, 'EngineHost.kt'), 'utf8');
  const ok = (name, cond) => {
    if (!cond) { console.error(`  FAIL ${name}`); process.exitCode = 1; } else console.log(`  ok   ${name}`);
  };
  const fnBody = (src, sig) => { const i = src.indexOf(sig); return i < 0 ? '' : src.slice(i, src.indexOf('\n    }\n', i)); };
  // Find a real Kotlin brace scope; braces in comments or strings must not extend admission.
  const blockAt = (src, marker) => {
    const start = src.indexOf(marker);
    if (start < 0) return '';
    const open = src.indexOf('{', start + marker.length);
    if (open < 0) return '';
    let depth = 0;
    for (let i = open; i < src.length; i++) {
      if (src.startsWith('//', i)) { const end = src.indexOf('\n', i); if (end < 0) return ''; i = end; continue; }
      if (src.startsWith('/*', i)) { const end = src.indexOf('*/', i + 2); if (end < 0) return ''; i = end + 1; continue; }
      if (src[i] === '"' || src[i] === "'") {
        const q = src[i++];
        while (i < src.length && src[i] !== q) { if (src[i] === '\\') i++; i++; }
        continue;
      }
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
    }
    return '';
  };
  ok('EngineHost has no unresolved merge markers', !/^(?:<<<<<<<|\|\|\|\|\|\|\||=======|>>>>>>>)/m.test(host));

  // BusyRead.Safe: a start between the last idle read and handoff must interrupt the poll.
  // NewsPolicyTest checks the epoch itself. Check every direct call, including duplicate entry points.
  const files = fs.readdirSync(main, { recursive: true }).filter(file => file.endsWith('.kt'));
  const hostFile = path.relative(main, path.join(dir, 'EngineHost.kt'));
  ok('native admission invalidates the reminder sample around the engine call',
    /internal fun admit\(block: \(\) -> String\) = admitting \{ call\(block\) \}/.test(host) &&
    fnBody(host, 'fun <T> admitting(').includes('News.admitting(c, block)'));
  const news = fs.readFileSync(path.join(dir, 'news/News.kt'), 'utf8');
  const newsNotifications = fs.readFileSync(path.join(dir, 'news/NewsNotifications.kt'), 'utf8');
  ok('reminder channel refreshes its localized name on existing installs',
    /nm\.getNotificationChannel\(CHANNEL\)\?\.name != channelName/.test(newsNotifications) &&
    /NotificationChannel\(CHANNEL, channelName,/.test(newsNotifications));
  ok('work starts and the final notify call share the handoff gate',
    /fun <T> admitting\(block: \(\) -> T\): T = track\(\{ synchronized\(handoffLock\) \{ enter\(\) \} \}, block\)/.test(news) &&
    /return synchronized\(handoffLock\) \{\s*synchronized\(activityLock\) \{\s*if \(!stillIdle\(token\)\) return false\s*notifying = true\s*\}\s*try \{\s*notify\(\)/.test(news) &&
    /synchronized\(activityLock\) \{\s*if \(notifying\) \{\s*if \(afterNotification != null\) deferredAdmission = afterNotification\s*return null\s*\}\s*enter\(\)/.test(news) &&
    /return handOff \{ nm\.notify\(CHANNEL, ID, notification\) \}/.test(newsNotifications));
  ok('only restrictive rule changes use the nonwaiting admission',
    /else News\.restricting \{ call \{ NativeCore\.nativeSetTransfersAllowed\(false, reason\) \} \}/.test(host) &&
    /fun <T> restricting\(block: \(\) -> T\): T = track\(::enter, block\)/.test(news));
  ok('a reminder handoff validates the same idle epoch that reserved it',
    /val idle = work\.idleToken\(\)/.test(news) &&
    /NewsNotifications\.post\(c, id, kind\) \{ notify ->\s*state\.canHandOff[^\n]*&& work\.handOff\(idle, notify\)/.test(news));

  const admissions = [
    'Recheck', 'AddDebridTorrent', 'DebridJobAction', 'DebridCancelJob', 'DebridChooseFiles', 'DebridToTorrent',
    'DebridRefreshLink', 'SetIncludedFiles', 'SetFilePriorities', 'ResumeDownload', 'ResumeRestoredDownload', 'SetHealth',
    'ApplyConfig', 'SetTransfersAllowed', 'AddTorrent', 'Resume', 'ResolveMetadata', 'MoveStorage',
    'TakeOver', 'TakeOverDownload', 'ResolveFiles', 'RetryDownload', 'DownloadAgain', 'ResolveExistingDownload',
    'ResumeAnyway', 'ResumeDownloadAnyway', 'AddDownload', 'RefreshDownloadUrl',
    'Init', 'SetTargetFree', 'NetworkChanged',
  ];
  const seen = new Set();
  const bypasses = [];
  // These helpers guard more than one expression. Accept only their specific native calls.
  const add = fnBody(host, 'fun addDownload(');
  const guardedAdd = add.match(/val res = admitting \{[\s\S]*?\n        \}/)?.[0] || '';
  const waiting = fnBody(host, 'private fun giveWaitingLink(');
  const refresh = fnBody(host, 'fun refreshDownloadUrl(');
  const exempt = fnBody(host, 'private fun resumeExempt(');
  const effectiveConfig = fnBody(host, 'internal fun applyRunningConfig(');
  const guardedConfig = /^internal fun applyRunningConfig\([^\n]*= admitting \{\s*synchronized\(this\) \{[\s\S]*?if \(!releaseInputsCurrent\(inputs\)\) return@synchronized rulesChanged\(\)\s*confirmedReleaseInputs = null\s*val reply = call \{ NativeCore\.nativeApplyConfig\(json\) \}/.test(effectiveConfig) ? effectiveConfig : '';
  const localAdd = fnBody(host, 'private fun addLocalTorrent(');
  const install = fnBody(host, 'fun install(): Map<String, Any?>');
  const stagedImport = fnBody(host, 'private fun startStagedImport(');
  const stagedSettle = stagedImport.slice(stagedImport.indexOf('scope.launch settle@'));
  const stagedBlock = blockAt(stagedSettle, 'admitting ');
  const stagedResume = /admitting \{\s*if \(!initialized \|\| shutdownEpoch\.get\(\) != epoch\) return@admitting\s*copying\.startRows\(transferTargets\(id\)\) \{\s*NotStarted\.held \{\s*val resumeEpoch = pauseAlls\.get\(\)[\s\S]*?val resumed = call \{ NativeCore\.nativeResume\(id\) \}/.test(stagedBlock) ? stagedBlock : '';
  const selection = fnBody(host, 'private fun changeSelection(');
  const selectionAdmission = blockAt(selection, 'val res = admitting ');
  const selectionGuarded = /val res = admitting \{\s*withTorrentStart\(id\) \{\s*synchronized\(selectionLock\) \{[\s\S]*?val result = failure \?: call\(update\)/.test(selectionAdmission) &&
    (selection.match(/call\(update\)/g) ?? []).length === 1;
  const priorities = fnBody(host, 'fun setFilePriorities(');
  const included = fnBody(host, 'fun setIncludedFiles(');
  const resumeDownload = fnBody(host, 'fun resumeDownload(');
  const restored = blockAt(fnBody(host, 'fun resumeRestoredDownload('), 'return admitting ');
  const restoredRows = blockAt(restored, 'copying.changeRows ');
  const guardedRestored = /fun restoreStartAllowed\([^\n]+\s*!stopping\.get\(\) && pauseAlls\.get\(\) == pausesBefore/.test(host) &&
    /fun restoreQueueAllowed\([^\n]+\s*restoreStartAllowed\(pausesBefore\) && !videoHeld\(c, id\)/.test(host) &&
    /return admitting \{\s*withDownloadStart\(id\) \{\s*copying\.changeRows \{/.test(restored) &&
    /val list = call \{ NativeCore\.nativeListTorrents\(\) \}\s*if \(!isOk\(list\)\) return@changeRows list\s*val row = Json\.list\(list\["downloads"\]\)\.firstOrNull \{ it\["id"\] == id \}\s*if \(!RemovalIdentity\.matches\(instance, row\?\.get\("transferInstance"\) as\? String\)\) \{\s*return@changeRows Json\.failure\("NOT_FOUND"[\s\S]*?clearedFirst\(key,[^\n]*\{\s*(?:\/\/[^\n]*\s*)?if \(!allowed\(\)\) return@clearedFirst Json\.failure\("BUSY", [^\n]+\s*call \{ NativeCore\.nativeResumeRestoredDownload\(id, instance\) \}/.test(restoredRows)
    ? restoredRows : '';
  const move = blockAt(fnBody(host, 'fun moveStorage('), 'val res = admitting ');
  const resolveFiles = fnBody(host, 'fun resolveFiles(');
  const resolveOwned = fnBody(host, 'private fun resolveFilesOwned(');
  const recheck = fnBody(host, 'fun recheckTorrent(');
  const resumeTorrent = fnBody(host, 'fun resumeTorrent(');
  const retryDownload = fnBody(host, 'fun retryDownload(');
  const resolveExisting = blockAt(host, 'fun resolveExistingDownload(id: String, action: String) = admitting ');
  const guardedResolveExisting = /= admitting \{\s*withDownloadStart\(id\) \{\s*clearedFirst\(DownloadNoticeModel\.keyOfDownload\(id\)\) \{ call \{ NativeCore\.nativeResolveExistingDownload\(id, action\) \} \}\s*\}\s*\}$/.test(resolveExisting) ? resolveExisting : '';
  const guardedRetryBlock = blockAt(retryDownload, 'val res = admitting ');
  const guardedRetry = /val res = admitting \{\s*withDownloadStart\(id\) \{\s*clearedFirst\(DownloadNoticeModel\.keyOfDownload\(id\)\) \{ hadMark ->\s*val retried = call \{ NativeCore\.nativeRetryDownload\(id, false\) \}\s*if \(hadMark && isOk\(retried\) && retried\["held"\] != true\) call \{ NativeCore\.nativeResumeDownload\(id\) \}/.test(guardedRetryBlock) ? guardedRetryBlock : '';
  const again = blockAt(fnBody(host, 'private fun downloadAgain('), 'val res = admitting ');
  const guardedAgain = /val res = admitting \{\s*withDownloadStart\(id\) \{\s*copying\.changeRows \{\s*if \(!RemovalIdentity\.matches\(transferInstance, transferInstanceOf\(id, download = true\)\)\) return@changeRows staleTransfer\(\)\s*preservePublication\(c, id, key\)\s*val retried = call \{ NativeCore\.nativeDownloadAgain\(id, transferInstance\) \}\s*if \(isOk\(retried\)\) copying\.retire\(key, false\)/.test(again) ? again : '';
  const setHealth = fnBody(host, 'fun setHealth(');
  // Match the first call in this exact block, never another call elsewhere in EngineHost.
  const firstCallIn = (block, call) => block.includes(call[0]) &&
    host.indexOf(block) + block.indexOf(call[0]) === call.index;
  let checked = 0;
  for (const file of files) {
    const source = fs.readFileSync(path.join(main, file), 'utf8');
    for (const m of source.matchAll(/\bNativeCore\s*\.\s*native(\w+)\s*\(/g)) {
      const name = m[1];
      if (!admissions.includes(name)) continue;
      const args = source.slice(m.index + m[0].length);
      if (name === 'SetTransfersAllowed' && /^\s*false\s*,/.test(args)) continue;
      checked++;
      seen.add(name);
      const before = source.slice(0, m.index);
      if (/\bEngineHost\.admit\s*\{\s*$/.test(before)) continue;
      if (file.endsWith('/debrid/DebridModulePart.kt') &&
        ((name === 'DebridCancelJob' && /EngineHost\.admit \{\s*if \(action == "cancel"\) $/.test(before)) ||
         (name === 'DebridJobAction' && /EngineHost\.admit \{\s*if \(action == "cancel"\) NativeCore\.nativeDebridCancelJob\(id, childInstancesJson\)\s*else $/.test(before)))) continue;
      if (file === hostFile) {
        if (/\b(?:admit|admitIfReady)\s*\{\s*$/.test(before)) continue;
        if (name === 'SetTransfersAllowed' &&
            /\bcanSend\.admitIfReady\(afterNotification = \{\s*scope\.launch \{ evaluateGovernance\(force = false, retry = true\) \}\s*\}\) \{\s*$/.test(before)) continue;
        if (name === 'ResumeAnyway' && /resumeExempt\(DownloadNoticeModel\.keyOfTorrent\(id\), id\) \{\s*$/.test(before) &&
            /val res = admitting \{\s*when \{\s*torrentId != null -> withTorrentStart\(torrentId\) \{ freedAtStopRefusal\(torrentId\) \?: call\(block\) \}/.test(exempt)) continue;
        if (name === 'ResumeDownloadAnyway' && /resumeExempt\(DownloadNoticeModel\.keyOfDownload\(id\), downloadId = id\) \{\s*$/.test(before) &&
            /val res = admitting \{\s*when \{\s*torrentId != null -> [^\n]+\s*downloadId != null -> withDownloadStart\(downloadId\) \{ call\(block\) \}/.test(exempt)) continue;
        if (name === 'TakeOver' && /val res = admitting \{\s*withTorrentStart\(id\) \{ call \{\s*$/.test(before)) continue;
        if (name === 'TakeOverDownload' && /val res = admitting \{\s*copying\.startRows\(transferTargets\(id, download = true\) \+ copyTargets\(folder, tree\.toString\(\)\)\) \{\s*call \{\s*$/.test(before)) continue;
        if (name === 'ResolveFiles' && firstCallIn(resolveOwned, m) &&
            (host.match(/\bresolveFilesOwned\(/g) ?? []).length === 2 &&
            /return admitting \{\s*copying\.startRows\(transferTargets\(id\) \+ extra\) \{ resolveFilesOwned\(id, action, indices, dir, selectionJson\) \} \?: cleanupBusy\(\)/.test(resolveFiles)) continue;
        if (name === 'ResolveExistingDownload' && firstCallIn(guardedResolveExisting, m)) continue;
        if (name === 'RefreshDownloadUrl' &&
            (/val res = admitting \{\s*withDownloadStart\(id\) \{ call \{\s*$/.test(before) ||
            /return admitting \{\s*val target = \(opts\["folder"\] as\? String\)\?\.let \{ copyTargets\(it\) \}\.orEmpty\(\)\s*copying\.startRows\(transferTargets\(id, download = true\) \+ target\) \{\s*call \{\s*$/.test(before))) continue;
        if (name === 'AddDownload' && firstCallIn(guardedAdd, m)) continue;
        if (name === 'ApplyConfig' && firstCallIn(guardedConfig, m)) continue;
        if (name === 'AddTorrent' && /admitting \{\s*val targets = if \(repair && expected != null\) transferTargets\(expected\)\s*else copyTargets\(opts\["output_folder"\] as\? String, tree\)\s*copying\.startRows\(targets\) \{ install\(\) \} \?: cleanupBusy\(\)/.test(localAdd) &&
            (localAdd.match(/\binstall\(\)/g) ?? []).length === 2 && firstCallIn(install, m)) continue;
        if (name === 'Resume' && firstCallIn(stagedResume, m)) continue;
        if (name === 'SetFilePriorities' && selectionGuarded &&
            /return changeSelection\(id, priorities\) \{ NativeCore\.nativeSetFilePriorities\(id, json\) \}/.test(priorities) && firstCallIn(priorities, m)) continue;
        if (name === 'SetIncludedFiles' && selectionGuarded &&
            /changeSelection\(id, emptyList\(\), indices\.toSet\(\)\) \{ NativeCore\.nativeSetIncludedFiles\(id, Json\.toJson\(indices\)\) \}/.test(included) && firstCallIn(included, m)) continue;
        if (name === 'SetHealth' && /else News\.restricting \{ call \{\s*$/.test(before) &&
            /if \(tag\.isBlank\(\)\) \{\s*val canRelease = \{ releaseInputsCurrent\(confirmedReleaseInputs\) \}\s*withTorrentStart\(id\) \{\s*canRelease\.admitIfReady \{ NativeCore\.nativeSetHealth\(id, tag\) \} \?: rulesChanged\(\)\s*\}\s*\} else if \(tag\.all \{ it\.isWhitespace\(\) \|\| it == '\\u0085' \}\) \{[\s\S]*?return setHealth\(id, ""\)\s*\} else News\.restricting \{ call \{ NativeCore\.nativeSetHealth\(id, tag\) \}/.test(setHealth) &&
            m.index >= host.indexOf(setHealth) && m.index < host.indexOf(setHealth) + setHealth.length) continue;
        if (name === 'ResumeRestoredDownload' && firstCallIn(guardedRestored, m)) continue;
        if (name === 'ResumeDownload' && /return admitting \{\s*withDownloadStart\(id\) \{ clearedFirst\(key\) \{ call \{ NativeCore\.nativeResumeDownload\(id\) \} \} \}/.test(resumeDownload) && firstCallIn(resumeDownload, m)) continue;
        if (name === 'MoveStorage' && /val res = admitting \{\s*copying\.startRows\(transferTargets\(id\) \+ copyTargets\(dest\)\) \{ call \{ NativeCore\.nativeMoveStorage\(id, dest, savedElsewhere\(id\)\) \} \}\s*\?: cleanupBusy\(\)/.test(move) && firstCallIn(move, m)) continue;
        if (name === 'Recheck' && /= admitting \{\s*withTorrentStart\(id\) \{\s*stagedImportBusy\(id, userRecheck = true\) \?: call \{ NativeCore\.nativeRecheck\(id, true\) \}/.test(recheck) && firstCallIn(recheck, m)) continue;
        if (name === 'Resume' && /return admitting \{\s*withTorrentStart\(id\) \{\s*freedAtStopRefusal\(id\) \?: clearedFirst\(key\) \{ call \{ NativeCore\.nativeResume\(id\) \} \}\s*\}\s*\}/.test(resumeTorrent) && firstCallIn(resumeTorrent, m)) continue;
        if (name === 'DownloadAgain' && firstCallIn(guardedAgain, m)) continue;
        if ((name === 'RetryDownload' || name === 'ResumeDownload') && firstCallIn(guardedRetry, m)) continue;
        if (name === 'RefreshDownloadUrl') {
          if (guardedAdd.includes('giveWaitingLink(') && firstCallIn(waiting, m)) continue;
          if (refresh.includes('admitting { refresh() }') && firstCallIn(refresh, m)) continue;
        }
      }
      bypasses.push(file + ':' + before.split('\n').length + ' native' + name);
    }
  }
  const missing = admissions.filter(name => !seen.has(name));
  ok(missing.length ? 'missing admissions: ' + missing.join(', ') : 'scanned ' + files.length + ' production Kotlin files', !missing.length);
  ok(bypasses.length ? 'admission bypass: ' + bypasses.join(', ') : 'guarded ' + checked + ' native admission calls', !bypasses.length);

  const head = fnBody(host, 'fun headlessStart(');
  ok('headlessStart runs its body under synchronized(lifecycleLock)', /synchronized\(lifecycleLock\)\s*\{\s*headlessStartLocked\(/.test(head));
  const locked = fnBody(host, 'private fun headlessStartLocked(');
  ok('headlessStartLocked exists and reads the user-intent flags', locked.includes('KEY_USER_SHUTDOWN') && locked.includes('RestartPolicy.decide'));
  ok('headlessStartLocked starts via startEngine, never the locking init/ensureStarted (no self-deadlock)',
    locked.includes('startEngine("")') && !/\b(ensureStarted|init)\(/.test(locked.replace(/nativeInit/g, '')));
  ok('headlessStartLocked never takes pollLock (order is lifecycleLock then pollLock)', !locked.includes('synchronized(pollLock)'));
  ok('every engine start and stop entry point takes lifecycleLock',
    /fun init\([^\n]*synchronized\(lifecycleLock\)/.test(host) && /fun ensureStarted\(\)[^\n]*synchronized\(lifecycleLock\)/.test(host) &&
    /fun shutdownEngine\(\)[^\n]*synchronized\(lifecycleLock\)/.test(host));
  ok('headlessStart records the shutdown epoch when it is called, before it is queued',
    head.indexOf('shutdownEpoch.get()') >= 0 && head.indexOf('shutdownEpoch.get()') < head.indexOf('scope.launch'));
  ok('headlessStartLocked compares the epoch before it does anything else', (() => {
    const cmp = locked.indexOf('shutdownEpoch.get() != epochAtCall');
    return cmp > 0 && cmp < locked.indexOf('startEngine(') && cmp < locked.indexOf('putInt(KEY_KILLS');
  })());
  ok('a stale headless start stops the service only while the engine is not running', /shutdownEpoch\.get\(\) != epochAtCall\)\s*\{[^}]*if \(!initialized\) stopService\(\)\s*return/.test(locked));
  ok('shutdownEngineLocked raises the epoch first', /private fun shutdownEngineLocked\(\)[^{]*\{\s*shutdownEpoch\.incrementAndGet\(\)/.test(host));
  ok('callers of headlessStart stay non-user paths (service restart, scheduleResume)',
    fs.readFileSync(path.join(dir, 'service/MaglevTorrentService.kt'), 'utf8').includes('EngineHost.headlessStart(') && /fun scheduleResume\(\)[\s\S]*?headlessStart\(countKill = false\)/.test(host));
  const drive = fnBody(host, 'private fun driveService(');
  ok('driveService does not treat holdForPaused as wanted (keeps user_paused_all intact)',
    /val realWork\s*=/.test(drive) && /setWanted\(c,\s*realWork\s*\|\|\s*s\.pausedBySchedule\s*>\s*0\)/.test(drive));
  const notificationPause = fnBody(host, 'fun pauseAllFromNotification(');
  ok('notification Pause all installs the foreground hold in the same poll turn as the transfer pause',
    /synchronized\(pollLock\) \{\s*holdForPaused = true\s*pauseAll\(\)\s*\}/.test(notificationPause));
  const pauseAll = fnBody(host, 'fun pauseAll(');
  const heldByRule = fnBody(host, 'private fun heldByRule(');
  ok('pauseAll also holds rule-paused and schedule-paused torrents (keeps user, seed_limit and the health tags that wait for the user untouched)',
    /t\["state"\] != "PAUSED"\) return false/.test(heldByRule) &&
    /by != "user" && by != "seed_limit"/.test(heldByRule) &&
    /setOf\("files_changed", "files_missing", "files_foreign", "files_mismatch", "no_peers"\)/.test(heldByRule) &&
    /\|\|\s*heldByRule\(t\)/.test(pauseAll));

  // Notification actions follow the service (contract 8.2).
  const notif = fs.readFileSync(path.join(dir, 'service/Notifications.kt'), 'utf8');
  const ongoing = fnBody(notif, 'fun ongoing(');
  const model = fs.readFileSync(path.join(dir, 'service/DownloadNoticeModel.kt'), 'utf8');
  const poster = fs.readFileSync(path.join(dir, 'service/NoticePoster.kt'), 'utf8');
  ok('ongoing(): Stop Maglev is always the last action and goes to the service (the same path as the Settings row)',
    /b\.addAction\(0, DownloadNoticeText\.STOP_MAGLEV, serviceAction\(context, MaglevTorrentService\.ACTION_SHUTDOWN, 3\)\)\s*return b\.build\(\)/.test(ongoing) &&
    !/DownloadNoticeText\.OPEN_MAGLEV|openLabel/.test(ongoing + model) &&
    /action == ACTION_SHUTDOWN\) \{[\s\S]{0,200}EngineHost\.shutdownFromNotification\(\)/.test(fs.readFileSync(path.join(dir, 'service/MaglevTorrentService.kt'), 'utf8')));
  const svcSrc = fs.readFileSync(path.join(dir, 'service/MaglevTorrentService.kt'), 'utf8');
  const onStart = fnBody(svcSrc, 'override fun onStartCommand(');
  ok('Stop Maglev never enters the foreground just to stop (a second tap would post the notification again)',
    onStart.indexOf('ACTION_SHUTDOWN') >= 0 && onStart.indexOf('ACTION_SHUTDOWN') < onStart.indexOf('enterForeground()'));
  const exit = fnBody(host, 'private fun shutdownAndExit(');
  const start = fnBody(host, 'private fun startEngine(');
  const pending = fnBody(host, 'private fun runPendingStop(');
  ok('Stop Maglev never starts the engine: with none it saves the stop, and the next start pauses (twice if need be) before the startup hold lifts, which stays until that pause works',
    !/engineReadyForAction\("stop"\)/.test(host) &&
    /synchronized\(feedAddGate\) \{\}[\s\S]*?synchronized\(lifecycleLock\)[\s\S]*?StopPolicy\.onStopTap\(initialized, shut\)[\s\S]*?pauseAll\(\)[\s\S]*?putBoolean\(KEY_STOP_PENDING, true\)[\s\S]*?shutdownEngineLocked\(\)/.test(exit) &&
    start.indexOf('runPendingStop(c)') > 0 && start.indexOf('runPendingStop(c)') < start.indexOf('evaluateGovernance(force = true)') &&
    /if \(!runPendingStop\(c\)\) return\s+startupHeldForStop = false\s+evaluateGovernance\(force = false\)/.test(fnBody(host, 'private fun retryHeldStart(')) &&
    fnBody(host, 'private fun evaluateGovernance(').includes('val releaseStartup = startupPending && !startupHeldForStop') &&
    !host.includes('nativeSetTransfersAllowed(true, REASON_STARTUP)') &&
    /repeat\(2\)[\s\S]*?Thread\.sleep\(PENDING_STOP_RETRY_MS\)[\s\S]*?res\["failed"\][\s\S]*?remove\(KEY_STOP_PENDING\)/.test(pending));
  ok('a stop whose pause the engine refused with the engine up leaves stop_pending, and Resume all tries the held start again',
    /val paused = pauseAll\(\)[\s\S]{0,400}paused\["failed"\][\s\S]{0,200}putBoolean\(KEY_STOP_PENDING, true\)/.test(exit) &&
    /retryHeldStart\(\)/.test(fnBody(host, 'fun resumeAll(')) &&
    /if \(startupHeldForStop\) scope\.launch \{ retryHeldStart\(\) \}/.test(fnBody(host, 'fun onForeground(')));
  const pauseAllSrc = fnBody(host, 'fun pauseAll(byYou: Boolean = true): Map');
  ok('Pause all counts a refused pause as failed, but not a Not started row it paused (a stop left for the next start would never end)',
    /if \(!isOk\(call \{ NativeCore\.nativePause\(id\) \}\)\) \{\s*failed\+\+\s*\} else if \(!NotStarted\.waits\(marks, key, t\)\)/.test(pauseAllSrc) &&
    /if \(!isOk\(call \{ NativeCore\.nativePauseDownload\(id\) \}\)\) \{\s*failed\+\+\s*\} else if \(waiting\) \{[\s\S]{0,600}?\} else if \(!NotStarted\.waits\(marks, key, d\)\)/.test(pauseAllSrc));
  ok('Pause all, Stop Maglev and the pause a stop left for the next start all mark every download waiting for its link (a refusal counts as failed; a wait it marks is not counted)',
    /val waiting = st == "needs_link"\s*\n\s*if \(st in setOf\("downloading", "queued", "resolving"\) \|\| heldByRule \|\| waiting\)/.test(pauseAllSrc) &&
    /failed\+\+\s*\} else if \(waiting\) \{[\s\S]{0,300}if \(d\["keeps_pause"\] != true && !NotStarted\.waits\(marks, key, d\)\) stopped\.add\(key\)\s*\} else if/.test(pauseAllSrc) &&
    !/if \(!byYou\)/.test(pauseAllSrc));
  // Android can close Maglev between Rust's add and the mark, or before the mark is on disk. Rust saves `queued` with the
  // row, so the start puts the mark back, before anything can read the list.
  const notStarted = fs.readFileSync(path.join(dir, 'service/NotStarted.kt'), 'utf8');
  const rustAdd = fs.readFileSync(path.join(__dirname, '../native/maglev-core/src/http_dl/driver/actions.rs'), 'utf8');
  ok('a file added with Add to queue stays Not started when Maglev is closed before its mark is saved',
    /val queued = takeQueued\(opts\)\s*\n(\s*\/\/[^\n]*\n)*\s*if \(queued\) opts\["queued"\] = true/.test(fnBody(host, 'fun addDownload(')) &&
    start.indexOf('nativeInit(') > 0 && start.indexOf('nativeInit(') < start.indexOf('NotStarted.repair(') &&
    start.indexOf('NotStarted.repair(') < start.indexOf('initialized = true') &&
    /row\["added_queued"\] == true/.test(notStarted) &&
    /queued: opts\.queued/.test(rustAdd) && /"added_queued": r\.queued/.test(rustAdd));
  const downloadResumes = fnBody(host, 'fun resumeAll(').split('for (d in downloadRows)')[1] ?? '';
  ok('Resume all clears a waiting link’s bulk mark on success without counting it as started',
    /val key = DownloadNoticeModel\.keyOfDownload\(id\)\s*if \(only != null && key !in only\) continue\s*val waiting = keepsPause\(d\)/.test(downloadResumes) &&
    /if \(!paused && !waiting\) continue[\s\S]*?val res = copying\.startRows\(transferTargets\(id, download = true\)\) \{\s*canResume\.admitIfReady \{ NativeCore\.nativeResumeDownload\(id\) \} \?: rulesChanged\(\)\s*\} \?: cleanupBusy\(\)\s*if \(hostPauseAll\.completeResume\(key, res\) && !waiting\)/.test(downloadResumes) &&
    /val canResume = \{ pauseAlls\.get\(\) == pausesAtResume && !stopping\.get\(\) \}/.test(fnBody(host, 'fun resumeAll(')) &&
    /private fun keepsPause\(d: Map<String, Any\?>\): Boolean = d\["state"\] == "needs_link" && d\["keeps_pause"\] == true/.test(host));
  ok('Resume all clears the mark of a download waiting for its link, and only what Pause all stopped from the notification',
    /val key = DownloadNoticeModel\.keyOfDownload\(id\)\s*if \(only != null && key !in only\) continue\s*val waiting = keepsPause\(d\)/.test(downloadResumes) &&
    /if \(!paused && !waiting\) continue[\s\S]*?val res = copying\.startRows\(transferTargets\(id, download = true\)\) \{\s*canResume\.admitIfReady \{ NativeCore\.nativeResumeDownload\(id\) \} \?: rulesChanged\(\)\s*\} \?: cleanupBusy\(\)[\s\S]*?hostPauseAll\.completeResume\(key, res\)/.test(downloadResumes) &&
    /val canResume = \{ pauseAlls\.get\(\) == pausesAtResume && !stopping\.get\(\) \}/.test(fnBody(host, 'fun resumeAll(')) &&
    /private fun keepsPause\(d: Map<String, Any\?>\): Boolean = d\["state"\] == "needs_link" && d\["keeps_pause"\] == true/.test(host));
  const stopTap = fnBody(host, 'fun shutdownFromNotification(');
  const resumeTap = fnBody(host, 'fun resumeAllFromNotification(');
  ok('a second Stop Maglev tap, while the stop runs or once stopped, does nothing; one while Resume all starts the engine is a new stop',
    /if \(!stopping\.compareAndSet\(false, true\)\) return/.test(stopTap) &&
    /finally \{\s*if \(userStop\) stopping\.set\(false\)/.test(exit) &&
    resumeTap.indexOf('putBoolean(KEY_USER_SHUTDOWN, false)') > 0 && resumeTap.indexOf('putBoolean(KEY_USER_SHUTDOWN, false)') < resumeTap.indexOf('scope.launch') &&
    /synchronized\(lifecycleLock\) \{\s*if \(shutdownEpoch\.get\(\) != epoch\)/.test(resumeTap));
  const drain = fnBody(host, 'fun drainFeedAdds(');
  ok('only Stop Maglev holds feed matches (also while it runs with the engine up, judged again for each add under the gate the stop passes), and they keep their Tap to download notice',
    /StopPolicy\.holdsFeedMatches\(initialized,/.test(drain) && /Notifications\.notifyFeedMatches\(c, FeedStore\.pending\(c\)\)/.test(drain) &&
    /synchronized\(feedAddGate\) \{\s*\/\/[\s\S]*?StopPolicy\.holdsFeedMatches\(initialized, stopping\.get\(\)/.test(drain) &&
    !/RestartPolicy\.decide/.test(drain));
  const videoWorkSrc = fs.readFileSync(path.join(dir, 'videosites/VideoWork.kt'), 'utf8');
  const queueSrc = fs.readFileSync(path.join(dir, 'videosites/PlaylistQueue.kt'), 'utf8');
  const jobsSrc = fs.readFileSync(path.join(dir, 'videosites/VideoJobs.kt'), 'utf8');
  const moduleSrc = fs.readFileSync(path.join(dir, 'MaglevEngineModule.kt'), 'utf8');
  ok('Stop Maglev holds the playlist queues and video jobs it finds until each is resumed on its row or Resume all; an add already on its way is held at the add, under the lock the stop takes before its pause',
    /holdVideoWork\(it\) \}[\s\S]*?pauseAll\(\)/.test(exit) &&
    /fun holdVideoWork\(c: Context\) \{\s*synchronized\(com\.maglev\.engine\.videosites\.VideoWork\.lock\)/.test(host) &&
    /if \(!stopping\.get\(\)\) return false/.test(fnBody(host, 'fun videoAddHeld(')) &&
    /internal val addLock: Any get\(\) = VideoWork\.lock/.test(queueSrc) &&
    /lock = addLock,[\s\S]{0,400}isHeld = \{ EngineHost\.videoAddHeld\(c, it\) \}/.test(fnBody(queueSrc, 'private fun commit(')) &&
    /if \(isHeld\(qid\)\) return@synchronized null\s*val res = add\(fresh\)/.test(fnBody(queueSrc, 'internal fun commitWithStore(')) &&
    /if \(EngineHost\.videoAddHeld\(c, qid\)\) return/.test(fnBody(queueSrc, 'private fun addPhoto(')) &&
    /if \(EngineHost\.videoAddHeld\(c, id\)\) return false[\s\S]*?AudioAdd\.add/.test(fnBody(jobsSrc, 'private fun add(c: Context, id: String)')) &&
    /!EngineHost\.videoHeld\(c, it\.optString\("id"\)\)/.test(fnBody(queueSrc, 'fun nextRunning(')) &&
    /it\.optString\("id"\) !in held/.test(fnBody(jobsSrc, 'fun resume(c: Context)')) &&
    /PlaylistQueue\.kick\(c\.applicationContext\)/.test(fnBody(videoWorkSrc, 'fun resume(c: Context)')) &&
    /releaseVideoHold\(it\)/.test(fnBody(host, 'fun resumeAll(')) &&
    /AsyncFunction\("videoWorkResume"\) \{ id: String\?, promise: Promise ->\s*videoWork\(promise\) \{ com\.maglev\.engine\.videosites\.VideoWork\.resumeHeld\(it, id\) \}/.test(moduleSrc));
  const playlistStart = blockAt(queueSrc, 'private fun startLocked(c: Context, spec');
  const playlistPublish = blockAt(playlistStart, 'synchronized(addLock)');
  const playlistStop = blockAt(queueSrc, 'private fun stopLocked(c: Context, id: String)');
  const playlistStopWrite = blockAt(playlistStop, 'synchronized(addLock)');
  const stopAdmission = blockAt(playlistStop, 'synchronized(restoreAdmissionLock)');
  ok('Stop shares the admission gate with Start all until the restored queue is saved as stopped',
    blockAt(queueSrc, 'fun startAll(c: Context, id: String').includes('admissionLock = restoreAdmissionLock') &&
    stopAdmission.includes('synchronized(addLock)') && stopAdmission.includes(playlistStopWrite) &&
    playlistStopWrite.includes('q.put("state", "stopped")') && !stopAdmission.includes('closeOutSafely('));
  ok('Stop Maglev holds a new playlist queue before its first write, and a post queue keeps its job’s hold and id through the handoff',
    /fun start\(c: Context, spec: [^\n]*\)\s*:\s*Map<String, Any\?>\s*=\s*synchronized\(retryLock\) \{ startLocked\(c, spec, parentJob\) \}/.test(queueSrc) &&
    /val held = try \{\s*synchronized\(addLock\)/.test(playlistStart) &&
    /val held = EngineHost\.holdNewVideo\(c, id, parentJob\)\s*VideoWork\.save\(c, q, sync = true\)\s*checkpoint\.markSynced\(\)\s*closeRetries\.cancel\(id\)\s*closePending\.remove\(id\)\s*held\s*\}/.test(playlistPublish) &&
    (playlistStart.match(/VideoWork\.save\(c, q,/g) ?? []).length === 1 &&
    /catch \(t: Throwable\) \{\s*if \(parentJob == null\) EngineHost\.unholdVideo\(c, id\)\s*return saveFailure\(t, "videos"\)/.test(playlistStart) &&
    /val id = parentJob \?: VideoWork\.newId\("queue"\)/.test(playlistStart) &&
    /val q = JSONObject\(\)\s*\.put\("id", id\)/.test(playlistStart) &&
    /val parent = VideoWork\.load\(c, id\)\s*if \(parent\?\.optString\("kind"\) != "job" \|\| parent\.optString\("state"\) != "adding"\) \{\s*return Json\.failure\("INVALID_STATE",/.test(playlistPublish) &&
    /dropStaleVideoHolds\(c\)\s*com\.maglev\.engine\.videosites\.VideoWork\.resume\(c\)/.test(fnBody(host, 'private fun startEngine(')) &&
    /held\.filterTo\(HashSet\(\)\) \{ com\.maglev\.engine\.videosites\.VideoWork\.exists\(c, it\) \}/.test(fnBody(host, 'private fun dropStaleVideoHolds(')) &&
    /if \(held\) return mapOf\("ok" to true, "id" to id\)\s*\/\/[^\n]*\n\s*BackgroundStart\.start/.test(playlistStart) &&
    /if \(!stopping\.get\(\) && \(parent == null \|\| parent !in held\)\) return false/.test(fnBody(host, 'fun holdNewVideo(')) &&
    /PlaylistQueue\.start\(c, spec, parentJob = id\)/.test(fnBody(jobsSrc, 'private fun addPhotos(')) &&
    /EngineHost\.unholdVideo\(c, id\)/.test(fnBody(videoWorkSrc, 'fun delete(c: Context, id: String)')) &&
    /fun stop\(c: Context, id: String\): Map<String, Any\?> = synchronized\(retryLock\) \{ stopLocked\(c, id\) \}/.test(queueSrc) &&
    /q\.put\("state", "stopped"\)\s*VideoWork\.save\(c, q, sync = true\)\s*checkpoint\.markSynced\(\)\s*\/\/[^\n]*\n\s*EngineHost\.unholdVideo\(c, id\)/.test(playlistStopWrite));
  const startQueuedSrc = fnBody(host, 'fun startQueued(');
  ok('Start all ends at its next row once Stop Maglev is tapped (stopping) or a Pause all counted, with no lock (the stop runs behind it on maglev-control); the pause a stop left for the next start is not counted as a Pause all, the stop is',
    /if \(stopping\.get\(\) \|\| pauseAlls\.get\(\) != pauseAllsBefore\) \{\s*stopped = true\s*break/.test(startQueuedSrc) &&
    /val res = if \(torrent\) resumeTorrent\(id\) else resumeDownload\(id\)/.test(startQueuedSrc) && !startQueuedSrc.includes('lifecycleLock') &&
    /private fun shutdownAndExit\(userStop: Boolean = false\) \{\s*scope\.launch/.test(host) &&
    /if \(byYou\) pauseAllRequested\(\)/.test(pauseAllSrc) &&
    /val res = pauseAll\(byYou = false\)/.test(pending) &&
    /pauseAllRequested\(\)\s*c\?\.let \{\s*prefs\(it\)\.edit\(\)\.putBoolean\(KEY_STOP_PENDING, true\)\.putBoolean\(KEY_USER_PAUSED_ALL, true\)/.test(exit));
  ok('tapping Tap to download starts Maglev again after Stop Maglev',
    /serviceStart\(context, MaglevTorrentService\.ACTION_DRAIN_FEED_ADDS, 11, byUser = true\)/.test(notif) &&
    /drainFeedAdds\(byUser = intent\.getBooleanExtra\(EXTRA_BY_USER, false\)\)/.test(svcSrc) &&
    /if \(byUser && saved\.getBoolean\(KEY_USER_SHUTDOWN, false\)\) saved\.edit\(\)\.putBoolean\(KEY_USER_SHUTDOWN, false\)/.test(drain));
  const fg = fnBody(host, 'fun onForeground(');
  ok('opening Maglev clears Stop Maglev and adds the feed matches that waited',
    /putBoolean\(KEY_USER_SHUTDOWN, false\)/.test(fg) && /FeedStore\.pending\(c\)\.isNotEmpty\(\)\) drainFeedAdds\(\)/.test(fg));
  ok('ongoing(): Pause all only when something runs', /val pauseAll = s\.busy > 0/.test(model) && /if \(n\.pauseAll\) b\.addAction\(0, DownloadNoticeText\.PAUSE_ALL/.test(ongoing));
  ok('ongoing(): Resume all only when Pause all stopped something', /val resumeAll = s\.pausedByAll > 0/.test(model) && /if \(n\.resumeAll\) b\.addAction\(0, DownloadNoticeText\.RESUME_ALL/.test(ongoing));
  const batch = fnBody(notif, 'fun batchDone(');
  ok('the batch-done notice is a CH_COMPLETED notice: no Pause/Resume/Stop Maglev', batch.includes('CH_COMPLETED') && !/Pause all|Resume all|Shut down|STOP_MAGLEV/.test(batch));
  ok('the foreground service always starts with the actionful ongoing() notification',
    fs.readFileSync(path.join(dir, 'service/MaglevTorrentService.kt'), 'utf8').includes('Notifications.ongoing(this, EngineHost.foregroundNotice())'));
  ok('the poster skips a post only when the whole content key is the same, so the buttons change with the state',
    /val pauseAll: Boolean,\s*val resumeAll: Boolean/.test(model) && /val contentKey: String get\(\) = toString\(\)/.test(model) && /Request\(notice\.contentKey, notice\.grouped\)/.test(poster));
}

// Tile and plain notification taps open maglev://from/... so the launch is not "plain" (no new-feature dialog).
{
  const fs = require('fs');
  const path = require('path');
  const dir = path.join(__dirname, '../modules/maglev-engine/android/src/main/java/com/maglev/engine/service');
  const tile = fs.readFileSync(path.join(dir, 'MaglevTileService.kt'), 'utf8');
  const notif = fs.readFileSync(path.join(dir, 'Notifications.kt'), 'utf8');
  const ok = (n, c) => { if (!c) { console.error(`  FAIL ${n}`); process.exitCode = 1; } else console.log(`  ok   ${n}`); };
  const open = tile.slice(tile.indexOf('private fun openApp()'));
  // The tap reaches the app through the one-shot store (the card puts the route there and starts the app plainly), so
  // the route is the card intent's allowlisted extra rather than the app's own VIEW intent.
  ok('tile opens maglev://from/tile through the one-shot store', /ShareHandoff\.routeIntent\(this, "maglev:\/\/from\/tile"\)/.test(open));
  ok('tile keeps the API 34 PendingIntent branch', /SDK_INT >= 34[\s\S]*startActivityAndCollapse\(PendingIntent\.getActivity\(/.test(open) && /startActivityAndCollapse\(launch\)/.test(open));
  ok('tile no longer uses the launcher intent', !tile.includes('getLaunchIntentForPackage'));
  ok('no-route notification tap opens maglev://from/notification through the one-shot store', /else -> "maglev:\/\/from\/notification"/.test(notif) && /ShareHandoff\.routeIntent\(context, link\)/.test(notif) && !notif.includes('getLaunchIntentForPackage'));
  const nat = fs.readFileSync(path.join(__dirname, '../app/+native-intent.tsx'), 'utf8');
  ok('JS maps both hosts to "/"', /from\\\/\(tile\|notification\)/.test(nat));
}
