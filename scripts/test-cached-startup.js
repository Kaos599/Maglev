#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const { empty } = require('../constants/copy.ts');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const parse = (file) => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
function evaluate(source, bindings) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
  });
  return vm.runInNewContext(outputText, bindings);
}

function layout({ cache = true, pathname = '/', onboarded = true } = {}) {
  const source = parse('app/_layout.tsx');
  const local = source.statements.filter((statement) =>
    !ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)).map((statement) => statement.getText(source));
  let now = 0;
  let status = { kind: 'starting', message: 'Starting' };
  let slot = 0;
  const state = [];
  const effects = [];
  const timers = new Map();
  const handoffs = [];
  let pendingShare = null;
  let notifyShare;
  let notifyUrl;
  let shareSlot = 0;
  const shareEffects = [];
  const createElement = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) });
  const Stack = Object.assign(() => {}, { Protected: 'Protected', Screen: 'Screen' });
  const names = ['View', 'Text', 'ActivityIndicator', 'StatusBar', 'NavigationBarSync', 'NavigationBarBackdrop',
    'UiTraceHost', 'DebugActionHost', 'NoticeHost', 'AfterFirstPaint', 'ShareHandoff', 'HighlightSheet', 'EngineErrorScreen',
    'Screen', 'EmptyBlock'];
  const bindings = Object.fromEntries(names.map((name) => [name, name]));
  const render = evaluate(local.join('\n') + '\nAppNavigation;', {
    ...bindings, exports: {}, React: { createElement, Fragment: 'Fragment' }, Stack, empty,
    useMemo: (work) => work(), useCallback: (work) => work,
    useState: (initial) => {
      const index = slot++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], (value) => { state[index] = value; }];
    },
    useEffect: (work, deps) => {
      const index = slot++;
      const effect = effects[index];
      if (effect && deps.every((item, i) => item === effect.deps[i])) return;
      effect?.cleanup?.();
      effects[index] = { deps, cleanup: work() };
    },
    useTheme: () => ({ colors: { bg: 'bg', text: 'text' }, dark: true }),
    useSettings: () => ({ settings: { onboarded } }),
    useEngineStatus: () => ({ engineStatus: status, hasCachedList: cache }),
    usePathname: () => pathname,
    setTimeout(work, delay) {
      const key = Symbol();
      timers.set(key, { at: now + delay, work });
      return key;
    },
    clearTimeout: (key) => timers.delete(key),
    SplashScreen: { preventAutoHideAsync: async () => {}, hideAsync: async () => {} },
    lazyHost: () => 'NewsSync', installGlobalHandler() {}, setCurrentRoute() {}, afterFirstFrame() {},
    privateSession: { wipe() {} }, endPrivateSiteChoices() {}, watchRollup() {},
    syncScheduleToNative() {}, syncFeedAutomationToNative() {},
  });
  function find(node, predicate) {
    if (!node || typeof node !== 'object') return undefined;
    return predicate(node) ? node : node.children?.map((child) => find(child, predicate)).find(Boolean);
  }
  const handoff = parse('components/ShareHandoff.tsx').statements.find(ts.isFunctionDeclaration);
  const navigate = (to) => { handoffs.push(to); pathname = to.split('?')[0]; };
  const router = { navigate, push: navigate };
  const mountShare = evaluate(`${handoff.getText().replace(/^export /, '')}\nShareHandoff;`, {
    useRouter: () => router,
    useEngineStatus: () => ({ engineStatus: status }),
    useEffect: (work, deps) => {
      const index = shareSlot++;
      const effect = shareEffects[index];
      if (effect && deps.length === effect.deps.length && deps.every((item, i) => item === effect.deps[i])) return;
      effect?.cleanup?.();
      shareEffects[index] = { deps, cleanup: work() };
    },
    takeSharedLink: () => { const link = pendingShare; pendingShare = null; return link; },
    redirectSystemPath: ({ path }) => path, appPath: (link) => link,
    isRepickHandoff: () => false, dropPendingShare: () => { pendingShare = null; },
    onShareWaiting: (listener) => { notifyShare = listener; return () => { notifyShare = undefined; }; },
    AppState: { addEventListener: () => ({ remove() {} }) },
    Linking: { addEventListener: (_event, listener) => { notifyUrl = listener; return { remove() { notifyUrl = undefined; } }; } },
  });
  function frame() {
    slot = 0;
    const tree = render();
    const share = find(tree, (node) => node.type === 'ShareHandoff');
    if (share) {
      const highlight = tree.children.findIndex((node) => node?.type === 'HighlightSheet');
      assert.ok(highlight >= 0 && highlight < tree.children.indexOf(share), 'HighlightSheet listens first');
      shareSlot = 0;
      mountShare(share.props);
    } else {
      for (const effect of shareEffects.splice(0)) effect?.cleanup?.();
    }
    return tree;
  }
  return {
    at(time) {
      now = time;
      for (const [key, { at, work }] of timers) {
        if (at <= now) { timers.delete(key); work(); }
      }
    },
    status(next) { status = next; },
    share(link) { pendingShare = link; notifyShare?.(); },
    url(next) { pathname = next; notifyUrl?.(); },
    handoffs,
    scene(name) {
      const stack = find(frame(), (node) => node.type === Stack);
      if (!stack) return undefined;
      const available = stack.children.some((group) => group.props.guard && group.children.some((screen) => screen.props.name === name));
      if (!available) return undefined;
      const screen = createElement('Scene', { name });
      return stack.props.screenLayout ? stack.props.screenLayout({ route: { name }, children: screen }) : screen;
    },
    view(name, type) { return find(this.scene(name), (node) => node.type === type); },
    shows(name, type) { return !!this.view(name, type); },
  };
}

test('an 18-second start preserves the cached shell at the 15-second deadline', () => {
  const app = layout();
  assert.ok(app.shows('(tabs)', 'Scene'));
  app.at(15000);
  assert.ok(app.shows('(tabs)', 'Scene'), 'the saved Transfers scene disappeared at 15 seconds');
  assert.equal(app.shows('(tabs)', 'EngineErrorScreen'), false);
  app.at(18000);
  app.status({ kind: 'ready' });
  assert.ok(app.shows('(tabs)', 'Scene'));
});

test('a launch route waits in the stack and a genuine storage failure keeps the same route for recovery', () => {
  const app = layout({ pathname: '/add-torrent', cache: false });
  assert.equal(app.shows('add-torrent', 'Scene'), false);
  app.at(15000);
  assert.ok(app.scene('add-torrent'), 'Expo must keep the original add route registered');
  assert.equal(app.shows('add-torrent', 'Scene'), false);
  assert.equal(app.shows('add-torrent', 'EngineErrorScreen'), false);
  assert.equal(app.scene('add-torrent').props.testID, 'engine-starting');
  const waitingCopy = app.view('add-torrent', 'EmptyBlock');
  assert.equal(waitingCopy?.props.title, empty.engineStarting.title);
  assert.equal(waitingCopy?.props.body, empty.engineStarting.body);
  app.at(18000);
  app.status({ kind: 'unavailable', code: 'STORAGE_UNAVAILABLE', message: 'Pick the folder again' });
  assert.ok(app.shows('add-torrent', 'EngineErrorScreen'), 'the retained route must show the genuine failure');
  app.status({ kind: 'starting' });
  assert.equal(app.shows('add-torrent', 'Scene'), false);
  app.status({ kind: 'ready' });
  assert.ok(app.shows('add-torrent', 'Scene'));
});

test('a share arriving on the cached shell keeps its exact route and waits to mount once ready', () => {
  const app = layout();
  assert.ok(app.shows('(tabs)', 'Scene'));
  const link = '/add-torrent?source=content%3A%2F%2Fdownloads%2F123&from=share';
  app.share(link);
  assert.deepEqual(app.handoffs, [], 'the waiting share stays in the store before readiness');
  assert.equal(app.shows('add-torrent', 'Scene'), false, 'the add scene must wait before using the engine');
  app.at(15000);
  assert.ok(app.scene('add-torrent'));
  app.at(18000);
  app.status({ kind: 'ready' });
  assert.ok(app.shows('add-torrent', 'Scene'));
  assert.deepEqual(app.handoffs, [link], 'readiness must not replay the stored share');
  assert.ok(app.shows('add-torrent', 'Scene'));
  assert.deepEqual(app.handoffs, [link]);
});

test('a newer URL discards the waiting share before the late init settles', () => {
  const app = layout();
  assert.ok(app.shows('(tabs)', 'Scene'));
  app.share('/add-torrent?source=old-share');
  app.at(15000);
  app.url('/download/dl_123abc');
  assert.equal(app.shows('download/[id]', 'Scene'), false);
  app.at(18000);
  app.status({ kind: 'ready' });
  assert.ok(app.shows('download/[id]', 'Scene'));
  assert.deepEqual(app.handoffs, [], 'the newer URL must win over the old stored share');
});

test('a share received after the newer URL still opens once', () => {
  const app = layout();
  assert.ok(app.shows('(tabs)', 'Scene'));
  app.share('/add-torrent?source=old-share');
  app.url('/download/dl_123abc');
  const newerShare = '/add-torrent?source=new-share';
  app.share(newerShare);
  app.at(15000);
  assert.equal(app.shows('download/[id]', 'Scene'), false);
  app.at(18000);
  app.status({ kind: 'ready' });
  assert.ok(app.shows('add-torrent', 'Scene'));
  assert.ok(app.shows('add-torrent', 'Scene'));
  assert.deepEqual(app.handoffs, [newerShare]);
});

test('startup retry taps share the provider’s existing init and a settled failure can be retried', async () => {
  const source = parse('context/EngineContext.tsx');
  const names = new Set(['engineStart', 'requestEngineStart', 'start', 'retryEngine', 'restartEngine']);
  const declarations = [];
  function visit(node) {
    if (ts.isVariableStatement(node) && node.declarationList.declarations.some(({ name }) => names.has(name.getText(source)))) {
      declarations.push(node.getText(source));
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  let nativeStarts = 0;
  const replies = [];
  const bridge = {
    engineStatus: { kind: 'starting' },
    start() { return this.pending ||= this.dispatch(true); },
    restart() { return this.dispatch(false); },
    dispatch(boot) {
      nativeStarts++;
      this.engineStatus = { kind: 'starting' };
      return new Promise((resolve) => replies.push((kind) => {
        this.engineStatus = { kind };
        this.pending = null;
        resolve(boot ? this.engineStatus : { ok: kind === 'ready' });
      }));
    },
  };
  const provider = evaluate(declarations.join('\n') + '\n({ start, retryEngine, restartEngine });', {
    useRef: (current) => ({ current }), useCallback: (fn) => fn, cancelled: false,
    maglevEngine: bridge, settingsStore: { getSettings: () => ({}) },
    setEngineStatus() {}, setConfigWarning() {}, syncState() {}, afterStart: async () => {},
  });
  const first = provider.start();
  const tap = provider.retryEngine();
  const repeat = provider.restartEngine();
  assert.equal(nativeStarts, 1, 'retry dispatched a second native init while startup was pending');
  replies.shift()('unavailable');
  await Promise.all([first, tap, repeat]);
  const retry = provider.retryEngine();
  assert.equal(nativeStarts, 2);
  replies.shift()('ready');
  await retry;
});
