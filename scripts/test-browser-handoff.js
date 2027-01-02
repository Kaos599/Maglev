#!/usr/bin/env node
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const sheet = fs.readFileSync('components/browser/StreamSheet.tsx', 'utf8');
const handler = sheet.indexOf('  const actionToken = token.current;');
assert(handler >= 0, 'the handler captures its render token before receiving a press');
const source = sheet.slice(handler, sheet.indexOf('\n  // `queued` adds', handler));
const js = ts.transpileModule(source + '\nexports.giveLink = giveLink;', { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
async function run(oldId, nextId, {
  replace = true, whileReadingHeaders = false, beforeSheetRender = false,
  succeeds = true, telemetryEnded = false, actionReplaced = false,
} = {}) {
  let finish, headersReady, isCancelled, dispatched = 0, closed = 0, ended = 0;
  const notices = [], viewed = [], messages = [];
  let ownerCurrent = true;
  const firstEnd = Object.assign(() => {
    if (!ownerCurrent && !telemetryEnded) return false;
    ended++;
    return true;
  }, { isCurrent: () => ownerCurrent });
  const nextEnd = Object.assign(() => { ended++; return true; }, { isCurrent: () => true });
  const context = { exports: {}, waiting: { id: oldId, state: 'needs_link' }, relinking: false, token: { current: 1 },
    actionAttempt: { current: null }, explicitPick: { current: null },
    relinkNow: { current: { id: oldId, done: firstEnd } }, onRelinkDone: firstEnd,
    setRelinking() {}, setMessage: message => messages.push(message), streamHeaders: (_, cancelled) => new Promise(resolve => { headersReady = resolve; isCancelled = cancelled; }), headerTarget: () => ({}),
    refreshDownloadUrl: () => new Promise(resolve => { dispatched++; finish = resolve; }),
    accepted: { current: { url: 'https://sample.test/a', userAgent: '' } }, it: { url: 'https://sample.test/a', private: true },
    allowLan: false, privateOption: {}, pageUrlOption: () => ({}), pageUrl: '',
    relinkOutcome: res => res.ok ? { kind: 'updated' } : { kind: 'error', message: 'Could not update the link' },
    haptic() {}, closeSheet: () => { closed++; },
    afterSheetCloses: fn => fn(), showNotice: notice => notices.push(notice), RELINK: { updated: 'Link updated' },
    foundTray: { view: 'View' }, onView: id => viewed.push(id),
  };
  vm.runInNewContext(js, context);
  const pending = context.exports.giveLink();
  if (whileReadingHeaders && replace) {
    if (beforeSheetRender) ownerCurrent = false;
    else context.relinkNow.current = { id: nextId, done: nextEnd };
  }
  const cancelledBeforeHeaders = isCancelled();
  headersReady({});
  await new Promise(resolve => setImmediate(resolve));
  if (whileReadingHeaders && replace) {
    assert.equal(dispatched, 0, 'replaced handoff must not send a refresh after headers arrive');
    assert.equal(cancelledBeforeHeaders, true, 'header fetch sees the replaced handoff');
    await pending;
    assert.deepEqual([closed, ended, notices.length], [0, 0, 0]);
    return;
  }
  assert.equal(typeof finish, "function", "refresh must be in flight");
  if (replace) {
    ownerCurrent = false;
    context.relinkNow.current = { id: nextId, done: nextEnd };
  }
  if (telemetryEnded) {
    ownerCurrent = false;
    context.relinkNow.current = { id: undefined, done: nextEnd };
  }
  if (actionReplaced) context.actionAttempt.current = { isStale: () => false };
  finish({ ok: succeeds });
  await pending;
  const shouldConfirm = !replace && succeeds && !actionReplaced;
  assert.deepEqual([closed, ended], shouldConfirm ? [1, 1] : [0, 0],
    'a successful refresh still closes its picker after telemetry retires the offer');
  assert.deepEqual(messages, !replace && !succeeds ? [null, 'Could not update the link'] : [null],
    'only a current failure can set a sheet error');
  assert.equal(notices.length, shouldConfirm ? 1 : 0, 'a successful refresh confirms the update even after telemetry retires its offer');
  if (shouldConfirm) {
    assert.equal(notices[0].message, 'Link updated');
    assert.equal(notices[0].actionLabel, 'View');
    notices[0].onAction();
    assert.deepEqual(viewed, [oldId], 'View opens the refreshed download');
  }
}
async function queuedPresses(replacement, replaceSelection = false) {
  let dispatched = 0, closed = 0, consumed = 0;
  let isCurrent = true;
  const first = Object.assign(() => { consumed++; return true; }, { isCurrent: () => isCurrent });
  const next = Object.assign(() => { consumed++; return true; }, { isCurrent: () => true });
  const context = {
    exports: {}, waiting: { id: 'first', state: 'needs_link' }, relinking: false, token: { current: 1 },
    actionAttempt: { current: null }, explicitPick: { current: null },
    relinkNow: { current: { id: 'first', done: first } }, onRelinkDone: first,
    setRelinking() {}, setMessage() {}, headerTarget: () => ({}), streamHeaders: async () => ({}),
    refreshDownloadUrl: async () => { dispatched++; return { ok: true }; },
    accepted: { current: { url: 'https://sample.test/a' } }, it: { url: 'https://sample.test/a', private: true },
    privateOption: {}, allowLan: false, relinkOutcome: () => ({ kind: 'updated' }), haptic() {},
    closeSheet: () => { closed++; }, afterSheetCloses() {},
  };
  vm.runInNewContext(js, context);
  if (replacement || replaceSelection) {
    if (replacement) {
      isCurrent = false;
      context.relinkNow.current = { id: replacement, done: next };
    }
    if (replaceSelection) context.token.current++;
    await context.exports.giveLink();
    assert.deepEqual([dispatched, closed, consumed], [0, 0, 0], 'a callback queued for the prior render must not adopt a new owner');
  } else {
    await Promise.all([context.exports.giveLink(), context.exports.giveLink()]);
    assert.deepEqual([dispatched, closed, consumed], [1, 1, 1], 'two presses before loading commits must have one effect');
  }
}

async function pickerActions() {
  const source = sheet.slice(sheet.indexOf('  const headerTarget ='), sheet.indexOf('  // The stream the download waits for:'));
  const close = sheet.slice(sheet.indexOf('  const closeSheet ='), sheet.indexOf('  if (!it) return null;'));
  const compiled = ts.transpileModule(close + source + '\nexports.actions = { start, giveLink, choose: rememberChoice, closeSheet };', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const noop = () => {};
  const empty = () => ({});
  const flush = () => new Promise(resolve => setImmediate(resolve));

  function picker() {
    const accepted = { current: null }, token = { current: 1 }, actionAttempt = { current: null };
    const relinkNow = { current: null }, explicitPick = { current: null };
    const reads = [], adds = [], refreshes = [], finishes = [], addReplies = [], feedback = [];
    function render(name, isPrivate = false, holdAdd = false, state = 'needs_link') {
      const it = { url: `https://sample.test/${name}`, session: name, private: isPrivate, stream: 'hls' };
      const done = Object.assign(() => done.isCurrent(), { isCurrent: () => relinkNow.current.done === done });
      relinkNow.current = { id: 'waiting', done };
      accepted.current = { url: `${it.url}?probe`, userAgent: name, referer: `${it.url}/frame` };
      const ctx = {
        exports: {}, token, accepted, actionAttempt, relinkNow, explicitPick, pendingPreview: { current: null },
        it, phase: 'ready', probe: { kind: 'hls' }, variant: {}, selection: { variantId: name }, name, pageUrl: '',
        relink: { download: { id: 'waiting', state } }, onRelinkDone: done, relinking: false,
        takesStream: () => true, looksLikeSameStream: () => false,
        streamHeaders: async (target, cancelled) => {
          reads.push(target);
          await Promise.resolve();
          return cancelled() ? null : {};
        },
        startDownload: async (url, options) => {
          adds.push({ url, options });
          return holdAdd ? new Promise(resolve => addReplies.push(resolve)) : { ok: true };
        },
        refreshDownloadUrl: (id, url, options) => new Promise(resolve => { refreshes.push({ id, url, options }); finishes.push(resolve); }),
        relinkOutcome: res => res.ok ? { kind: 'updated' } : { kind: 'error', message: 'link failed' },
        allowLan: false, getBrowserPrefs: empty,
        visitOf: noop, browserTag: noop, onAdded: noop, setQueuedAdd: noop, setPhase: noop,
        setMessage: value => { if (value) feedback.push(value); }, setRelinking: noop, keepUnread: noop, sanitizeFileName: x => x,
        pageUrlOption: empty, statsOption: empty, saveOptions: empty, save: { target: {}, remember: noop },
        onStarted: noop, haptic: kind => feedback.push(kind), afterSheetCloses: () => feedback.push('notice'), settleMorph: noop,
        onClose: () => feedback.push('closed'), showNotice: noop, queuedNotice: empty,
      };
      vm.runInNewContext(compiled, ctx);
      return ctx.exports.actions;
    }
    return { token, render, reads, adds, refreshes, finishes, addReplies, feedback };
  }

  const compact = sheet.match(/const sameStream = ([^;]+);/)[1];
  const disabled = sheet.match(/<Button label=\{RELINK.useFor\(waiting.name\)\}[^>]*disabled=\{([^}]+)\}/)[1];
  for (const [stream, downloaded, segmentsDone, expected] of [
    ['hls', 1024, 1, false], ['hls', 0, 1, false], ['hls', 1024, 0, false],
    ['hls', 0, 0, true], ['dash', 1024, 1, true],
  ]) {
    const waiting = { downloaded, stream: { kind: stream, segmentsDone } };
    assert.equal(vm.runInNewContext(compact, { waiting, it: { stream: null }, probe: { kind: stream }, name: 'movie.mp4', looksLikeSameStream: () => true }),
      expected, 'a same-name HLS partial needs a reachable picker');
  }
  for (const selection of [null, { variantId: 'video', audioId: 'en' }]) {
    const variant = { mixedAudio: { defaultId: null } };
    assert.equal(vm.runInNewContext(disabled, { waiting: { state: 'needs_link' }, it: { stream: null }, probe: { kind: 'hls' }, variant, selection, relinking: false }),
      !selection, 'Use must wait for a required sound choice');
  }
  {
    const p = picker();
    const act = p.render('incomplete');
    assert.equal(act.choose(null), true);
    await act.giveLink();
    assert.deepEqual([p.reads.length, p.refreshes.length], [0, 0]);
  }
  const chosen = { kind: 'hls', variantId: 'saved-video', audioId: 'saved-audio' };
  {
    const p = picker();
    const act = p.render('held', false, false, 'paused');
    const unconfirmed = act.giveLink();
    await flush();
    assert.equal(p.reads.length, 0, 'a paused stream requires a manual choice before headers are read');
    await unconfirmed;
    act.choose(chosen);
    const request = act.giveLink();
    await flush();
    assert.deepEqual(p.refreshes[0].options.confirmedStream, chosen);
    assert.equal(p.refreshes[0].options.paused, true);
    assert.equal(p.refreshes[0].options.start, undefined);
    p.finishes[0]({ ok: true });
    await request;
  }
  for (const when of ['headers', 'submitted', 'failed']) {
    const p = picker();
    const act = p.render('restored');
    assert.equal(act.choose(chosen), true);
    const request = act.giveLink();
    if (when !== 'headers') await flush();
    act.closeSheet();
    if (when !== 'headers') {
      assert.deepEqual(p.refreshes[0].options.confirmedStream, chosen);
      p.finishes[0]({ ok: when === 'submitted' });
    }
    await request;
    assert.equal(p.refreshes.length, when === 'headers' ? 0 : 1, 'dismiss stops only unsubmitted requests');
    assert.deepEqual(p.feedback, ['closed'], 'a dismissed picker cannot close again, vibrate or announce a stale result');
  }
  for (const manual of [true, false]) {
    const p = picker();
    const act = p.render('restored');
    if (manual) assert.equal(act.choose(chosen), true);
    const pending = act.giveLink();
    assert.equal(act.choose(chosen), false, 'radio presses cannot change the claim during the header read');
    await flush();
    const hit = p.refreshes[0];
    assert.equal(hit.id, 'waiting');
    assert.equal(hit.url, 'https://sample.test/restored?probe');
    assert.deepEqual(hit.options.confirmedStream, manual ? chosen : undefined, 'only a deliberate radio choice confirms video and audio');
    assert.equal(act.choose(chosen), false, 'do not change the visible choice during a submitted refresh');
    p.finishes[0]({ ok: true });
    await pending;
  }
  {
    const p = picker();
    const old = p.render('old');
    old.choose(chosen);
    const next = p.render('replacement');
    assert.equal(old.choose(chosen), false, 'late radio presses must not change a replacement');
    const pending = next.giveLink();
    await flush();
    assert.equal(p.refreshes[0].options.confirmedStream, undefined);
    p.finishes[0]({ ok: true });
    await pending;
  }
  {
    const p = picker();
    const act = p.render('public');
    p.token.current++;
    const current = p.render('private', true);
    await act.start(true);
    assert.deepEqual([p.reads.length, p.adds.length], [0, 0], 'stale queued Add must not read or send the replacement private link');
    await current.start(true);
    assert.deepEqual(
      [p.reads[0].url, p.reads[0].isPrivate, p.reads[0].session, p.adds[0].url, p.adds[0].options.privateTab,
        p.adds[0].options.queued, p.adds[0].options.stream.variantId],
      ['https://sample.test/private?probe', true, 'private', 'https://sample.test/private?probe', true, true, 'private'],
    );
  }
  for (const duringHeaders of [false, true]) {
    const p = picker();
    const act = p.render('closed');
    const pending = duringHeaders ? act.start() : null;
    p.token.current++;
    await (pending ?? act.start());
    assert.deepEqual([p.reads.length, p.adds.length], [Number(duringHeaders), 0], 'closing cancels a queued or unsubmitted Start');
  }
  {
    const p = picker();
    const act = p.render('ready');
    await Promise.all([act.start(), act.start(true)]);
    assert.equal(p.reads[0].referer, p.reads[0].url.split('?')[0] + '/frame', 'Start uses the accepted frame');
    assert.deepEqual([p.reads.length, p.adds.length], [1, 1], 'Start and Add to queue share a claim');
  }
  for (const queued of [false, true]) {
    for (const refreshFirst of [false, true]) {
      const p = picker();
      const act = p.render('ready');
      const pending = refreshFirst ? [act.giveLink(), act.start(queued)] : [act.start(queued), act.giveLink()];
      await flush();
      assert.deepEqual([p.reads.length, p.adds.length, p.refreshes.length], refreshFirst ? [1, 0, 1] : [1, 1, 0],
        'the first action owns the picker before loading renders');
      p.finishes[0]?.({ ok: true });
      await Promise.all(pending);
    }
  }
  for (const replaceSelection of [false, true]) {
    const p = picker();
    const pending = p.render('old').giveLink();
    await flush();
    if (replaceSelection) p.token.current++;
    const current = p.render(replaceSelection ? 'new' : 'old');
    const refreshing = current.giveLink();
    await flush();
    assert.equal(p.refreshes.length, 2, 'replacement can start while the old operation settles');
    p.finishes[0]({ ok: true });
    await pending;
    await current.start(true);
    assert.equal(p.adds.length, 0, 'old completion must retain a newer claim');
    p.finishes[1]({ ok: true });
    await refreshing;
  }
  {
    const p = picker();
    const pending = p.render('old', false, true).start(true);
    await flush();
    p.token.current++;
    const current = p.render('new', true);
    const refreshing = current.giveLink();
    await flush();
    assert.equal(p.refreshes.length, 1);
    p.addReplies[0]({ ok: true });
    await pending;
    await current.start();
    assert.equal(p.adds.length, 1, 'an old native add result must retain the newer refresh claim');
    p.finishes[0]({ ok: true });
    await refreshing;
  }
}

async function deferredProbe() {
  const start = sheet.indexOf('    if (!url || !item) {', sheet.indexOf('useLayoutEffect(() => {'));
  const end = sheet.indexOf('    // The item object changes on every render.', start);
  assert(start >= 0 && end > start);
  const body = sheet.slice(start, end);
  const program = ts.transpileModule('exports.run = function() {\n' + body + '\n}', { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const token = { current: 0 }, accepted = { current: null }, nameOwner = { current: null }, editedRef = { current: false };
  const pending = [], states = [];
  function mount(document, session, owner) {
    const item = { id: 'same', url: 'https://sample.test/manifest', pageUrl: 'https://sample.test/page', selectedDocument: document, session, stream: 'hls' };
    const ctx = { exports: {}, item, url: item.url, referer: null, selectionOwner: owner, token, accepted, nameOwner, editedRef,
      pageLeftNow: { current: false }, diagnosticsNow: { current: false }, resetSave: { current() {} },
      setRelinking() {}, setPhase: p => states.push(p), setProbe() {}, setMessage() {}, setVariantId() {}, setAudioId() {}, setCanRetry() {},
      setName() {}, preferredStreamName: () => 'Title', sanitizeFileName: s => s, pageTitle: '', pageUrl: item.pageUrl,
      probeStreamWithAgents: () => new Promise(resolve => pending.push(resolve)), streamHeaders() {}, probeStream() {}, resolveFreshStreamLink() {},
      getDownloadCookies() {}, getCookies() {}, userAgentCandidates: () => [], userAgent: '', allowLan: false,
      pickStreamVariant: () => null, getBrowserPrefs: () => ({}), defaultAudio: () => null, audioTracksFor: () => [],
    };
    vm.runInNewContext(program, ctx);
    return ctx.exports.run();
  }
  const cleanup = mount('same-document', 'same-session', {});
  assert.equal(pending.length, 1);
  cleanup();
  mount('same-document', 'same-session', {});
  assert.equal(pending.length, 2);
  pending[1]({ res: { ok: true, variants: [], audioTracks: [] }, url: 'https://sample.test/new', userAgent: 'new', referer: 'https://sample.test/embed' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(accepted.current?.url, 'https://sample.test/new');
  assert.equal(accepted.current?.referer, 'https://sample.test/embed');
  pending[0]({ res: { ok: true, variants: [], audioTracks: [] }, url: 'https://sample.test/old', userAgent: 'old' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(accepted.current?.url, 'https://sample.test/new', 'late prior probe must not replace the current accepted request');
  assert.equal(states.filter(p => p === 'ready').length, 1);
}

function recovery() {
  const match = sheet.match(/useLayoutEffect\(\(\) => \{\s*setRelinking\(false\);\s*\}, \[onRelinkDone, relink\?\.download\.id\]\);/);
  assert(match, 'a new handoff must unlock the picker after an old refresh');
}

function hookCases() {
  const hookSource = fs.readFileSync('components/browser/useRelinkHandOff.ts', 'utf8');
  const compiled = ts.transpileModule(hookSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const slots = []; let index = 0, effects = [];
  const slot = init => slots[index++] ??= init();
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const react = {
    useRef: initial => slot(() => ({ current: initial })),
    useState: initial => { const s = slot(() => ({ value: initial })); return [s.value, v => { s.value = typeof v === 'function' ? v(s.value) : v; }]; },
    useMemo: (f, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) { s.value = f(); s.deps = deps; } return s.value; },
    useCallback: (f, deps) => react.useMemo(() => f, deps),
    useEffect: (f, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) effects.push(() => { s.cleanup?.(); s.cleanup = f(); s.deps = deps; }); },
  };
  const exports = {};
  const telemetry = { downloads: [{ id: 'same', state: 'paused', pausedBy: 'user' }] };
  vm.runInNewContext(compiled, { exports, require: name => ({ react, '../../context/EngineContext': { useEngineTelemetry: () => telemetry }, '../transfers/relink': { waitsForLink: download => download.state === 'paused' } })[name] });
  const resumeDownload = () => {};
  const render = (open, id) => { index = 0; effects = []; const out = exports.useRelinkHandOff({ open, relinkId: id, relinkResume: '0', tabIds: [], focused: true, resumeDownload }); const run = effects; effects = []; run.forEach(f => f()); return out; };
  render('first', 'same'); let first = render('first', 'same');
  const oldEnd = first.end, oldWatcher = first.onDownload;
  assert.equal(oldEnd.isCurrent(), true);
  render(undefined, undefined);
  assert.equal(oldEnd.isCurrent(), true, 'omitted route params do not start another handoff');
  render('second', 'same'); let second = render('second', 'same');
  assert.equal(oldEnd.isCurrent(), false);
  assert.equal(oldEnd(true), false, 'old completion cannot end the reopened download');
  second.downloadRef.current = null;
  index = 0; effects = [];
  exports.RelinkDownloadsWatcher({ id: 'same', downloadRef: second.downloadRef, onDownload: oldWatcher });
  assert.equal(second.downloadRef.current, null, 'old watcher render cannot replace the current download reference');
  oldWatcher(null);
  second = render('second', 'same');
  assert.equal(second.handOff?.open, 'second', 'old watcher cannot cancel a new handoff');
  assert.equal(second.end(true), true, 'current handoff can complete');
  assert.equal(second.end(true), false, 'current handoff can only complete once');
  render('third', 'same');
  const third = render('third', 'same');
  const successfulEnd = third.end;
  third.onDownload({ id: 'same', state: 'downloading' });
  assert.equal(successfulEnd.isCurrent(), false, 'retired handoff cannot dispatch another refresh');
  assert.equal(successfulEnd(true), true, 'an already-dispatched success can finish after telemetry retires the handoff');
  assert.equal(successfulEnd(true), false, 'a retired handoff can confirm only once');
  render('fourth', 'same');
  const fourth = render('fourth', 'same');
  fourth.onDownload({ id: 'same', state: 'downloading' });
  render('fifth', 'same');
  assert.equal(fourth.end(true), false, 'telemetry retirement cannot let old success end a new open');
}
function pausedEligibility() {
  const code = ts.transpileModule(fs.readFileSync('components/transfers/relink.ts', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const r = {};
  vm.runInNewContext(code, { exports: r, require: () => ({}) });
  const partial = { state: 'paused', pausedBy: 'user', stream: { kind: 'hls', segmentsDone: 1, canVerifyPartial: true }, pageUrl: 'https://sample.test/page' };
  assert.equal(r.canUpdateLink(partial), false, 'a stream cannot take a pasted file address');
  assert.equal(r.canOpenPageForLink(partial), true, 'a paused HLS partial can return to its player');
  assert.equal(r.waitsForLink(partial), true);
  assert.equal(r.takesStream(partial, 'hls'), true);
  assert.equal(r.takesStream(partial, 'dash'), false);
  for (const change of [{ pausedBy: 'wifi_only' }, { state: 'downloading' }, { privateTab: true }, { pageUrl: null },
      { secretLink: true }, { debridJobId: 'private' }, { stream: { kind: 'hls', segmentsDone: 0, canVerifyPartial: true } },
      { stream: { kind: 'hls', segmentsDone: 1 } }, { stream: { ...partial.stream, canVerifyPartial: false } },
      { stream: { kind: 'dash', segmentsDone: 1 } }]) {
    const d = { ...partial, ...change };
    assert.equal(r.canOpenPageForLink(d), false);
    assert.equal(r.waitsForLink(d), false);
    assert.equal(r.takesStream(d, 'hls'), false);
  }
  assert.equal(r.takesStream({ ...partial, state: 'needs_link', stream: { kind: 'dash' } }, 'dash'), true);
}
(async () => {
  pausedEligibility();
  assert.match(sheet, /onPress=\{\(\) => void giveLink\(\)\}/);
  await queuedPresses('first');
  await queuedPresses(null, true);
  await queuedPresses('next');
  await queuedPresses(null);
  await run('old', 'new', { whileReadingHeaders: true });
  await run('same', 'same', { whileReadingHeaders: true });
  await run('same', 'same', { whileReadingHeaders: true, beforeSheetRender: true });
  await run('same', 'same', { replace: false, whileReadingHeaders: true });
  await run('old', 'new');
  await run('same', 'same');
  await run('same', 'same', { replace: false });
  await run('same', 'same', { replace: false, telemetryEnded: true });
  await run('same', 'same', { replace: false, telemetryEnded: true, actionReplaced: true });
  await run('old', 'new', { succeeds: false });
  await run('same', 'same', { replace: false, succeeds: false });
  hookCases();
  recovery();
  await deferredProbe();
  await pickerActions();
  const { browserCopy } = await import('../constants/browserCopy.ts');
  assert.equal(browserCopy.stream.cancel, 'Cancel');
  const cancel = [...sheet.matchAll(/<Button label=\{bc\.stream\.cancel\}[^>]*disabled=\{([^}]+)\}[^>]*onPress=\{closeSheet\}/g)];
  assert.equal(cancel.length, 2);
  for (const [, disabled] of cancel) {
    for (const relinking of [true, false]) {
      assert.equal(vm.runInNewContext(disabled, { adding: false, relinking }), relinking,
        'neither picker should offer Cancel while a link is being applied');
    }
  }
  console.log('handoff: stale dispatch, completion, probe, watcher and picker action cases passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
