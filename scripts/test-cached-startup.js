#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');
const { empty, RESTART_MAGLEV } = require('../constants/copy.ts');
const accessRules = require('../utils/accessRules.ts');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const parse = (file) => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
function evaluate(source, bindings) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS },
  });
  return vm.runInNewContext(outputText, bindings);
}

function layout({ cache = true, pathname = '/', onboarded = true, access = 'unavailable' } = {}) {
  const source = parse('app/_layout.tsx');
  const local = source.statements.filter((statement) =>
    !ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)).map((statement) => statement.getText(source));
  let now = 0;
  let status = { kind: 'starting', message: 'Starting' };
  let slot = 0;
  let splash = true;
  const state = [];
  const effects = [];
  const timers = new Map();
  const handoffs = [];
  // The native store as ShareHandoff.kt keeps it: a take while the app runs drops a link older than a minute, unless
  // the app said it saw the link and can't open it yet.
  let pendingShare = null;
  const restarts = [];
  let restartWorks = true;
  let notifyShare;
  let notifyUrl;
  let shareSlot = 0;
  const shareEffects = [];
  const createElement = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) });
  const Stack = Object.assign(() => {}, { Protected: 'Protected', Screen: 'Screen' });
  const names = ['View', 'Text', 'ActivityIndicator', 'StatusBar', 'NavigationBarSync', 'NavigationBarBackdrop',
    'UiTraceHost', 'DebugActionHost', 'NoticeHost', 'AfterFirstPaint', 'ShareHandoff', 'HighlightSheet', 'EngineErrorScreen',
    'Screen', 'EmptyBlock', 'AllFilesGate'];
  const bindings = Object.fromEntries(names.map((name) => [name, name]));
  const render = evaluate(local.join('\n') + '\nAppNavigation;', {
    ...bindings, exports: {}, React: { createElement, Fragment: 'Fragment', memo: (component) => component }, Stack, empty, RESTART_MAGLEV,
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
    useAllFilesAccess: () => access, opensWithoutAccess: accessRules.opensWithoutAccess, UPDATES_ROUTE: accessRules.UPDATES_ROUTE,
    setTimeout(work, delay) {
      const key = Symbol();
      timers.set(key, { at: now + delay, work });
      return key;
    },
    clearTimeout: (key) => timers.delete(key),
    async syncTrackers() {},
    SplashScreen: { preventAutoHideAsync: async () => {}, hideAsync: async () => { splash = false; } },
    lazyHost: () => 'NewsSync', installGlobalHandler() {}, setCurrentRoute() {}, afterFirstFrame: () => () => {},
    forgetLegacyPrivateHosts() {}, endPrivateSiteChoices() {}, watchRollup() {},
    syncScheduleToNative() {}, syncFeedAutomationToNative() {}, syncWatchTask() {}, async syncPeriodic() {},
    restartStalledStart: async () => { restarts.push(now); return restartWorks; },
  });
  function find(node, predicate) {
    if (!node || typeof node !== 'object') return undefined;
    return predicate(node) ? node : node.children?.map((child) => find(child, predicate)).find(Boolean);
  }
  const functions = parse('components/ShareHandoff.tsx').statements.filter(ts.isFunctionDeclaration);
  const handoff = ['routeFor', 'ShareHandoff'].map((name) => functions.find((f) => f.name.text === name).getText().replace(/^export /, ''));
  const navigate = (to) => { handoffs.push(to); pathname = to.split('?')[0]; };
  const router = { navigate, push: navigate };
  const mountShare = evaluate(`${handoff.join('\n')}\nShareHandoff;`, {
    useRouter: () => router,
    useEngineStatus: () => ({ engineStatus: status }),
    useEffect: (work, deps) => {
      const index = shareSlot++;
      const effect = shareEffects[index];
      if (effect && deps.length === effect.deps.length && deps.every((item, i) => item === effect.deps[i])) return;
      effect?.cleanup?.();
      shareEffects[index] = { deps, cleanup: work() };
    },
    takeSharedLink: () => {
      const entry = pendingShare;
      pendingShare = null;
      return entry && (entry.kept || now - entry.at <= 60000) ? entry.link : null;
    },
    keepPendingShare: () => { if (pendingShare && now - pendingShare.at <= 600000) pendingShare.kept = true; },
    redirectSystemPath: ({ path }) => path, appPath: (link) => link,
    isRepickHandoff: () => false, dropPendingShare: () => { pendingShare = null; },
    onShareWaiting: (listener) => { notifyShare = listener; return () => { notifyShare = undefined; }; },
    AppState: { addEventListener: () => ({ remove() {} }) },
    Linking: { addEventListener: (_event, listener) => { notifyUrl = listener; return { remove() { notifyUrl = undefined; } }; } },
  });
  function frame() {
    slot = 0;
    // AppNavigation follows the open page and hands the rest to one component, drawn here in its place.
    const screens = render();
    const tree = screens.type(screens.props);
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
    access(next) { access = next; },
    /** Another page opened by a tap, with no link from outside. */
    go(next) { pathname = next; },
    /** True while the one page that asks for the access covers everything. */
    asks() { return !!find(frame(), (node) => node.type === 'AllFilesGate'); },
    host(name) { return !!find(frame(), (node) => node.type === name || node.type?.name === name); },
    splashUp() { frame(); return splash; },
    share(link) { pendingShare = { link, at: now, kept: false }; notifyShare?.(); },
    /** A share the card left while the access was off: the store keeps it with no time limit (ShareHandoff.kt). */
    shareHeld(link) { pendingShare = { link, at: now, kept: true }; notifyShare?.(); },
    restarts,
    refuseRestart() { restartWorks = false; },
    notices() { return find(frame(), (node) => node.type === 'NoticeHost')?.props; },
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

test('a share waits out a start longer than its one-minute limit and opens once', () => {
  const app = layout();
  assert.ok(app.shows('(tabs)', 'Scene'));
  app.at(1000);
  const link = '/add-torrent?source=long-start';
  app.share(link);
  app.at(200000);
  app.status({ kind: 'ready' });
  assert.ok(app.shows('add-torrent', 'Scene'), 'the share vanished while the downloader was starting');
  assert.ok(app.shows('add-torrent', 'Scene'));
  assert.deepEqual(app.handoffs, [link]);
});

test('a share left before the app could listen also waits out a long start', () => {
  const app = layout();
  app.share('/add-torrent?source=before-mount');
  assert.ok(app.shows('(tabs)', 'Scene'));
  app.at(90000);
  app.status({ kind: 'ready' });
  app.scene('(tabs)');
  assert.deepEqual(app.handoffs, ['/add-torrent?source=before-mount']);
});

test('the newest of two shares wins a long start, and a failed start keeps it for the retry', () => {
  const app = layout();
  assert.ok(app.shows('(tabs)', 'Scene'));
  app.share('/add-torrent?source=older');
  app.at(40000);
  app.share('/add-torrent?source=newer');
  app.at(130000);
  app.status({ kind: 'unavailable', message: 'Storage' });
  assert.ok(app.shows('(tabs)', 'EngineErrorScreen'));
  assert.deepEqual(app.handoffs, []);
  app.at(260000);
  app.status({ kind: 'ready' });
  app.scene('(tabs)');
  app.scene('(tabs)');
  assert.deepEqual(app.handoffs, ['/add-torrent?source=newer']);
});

test('a slow restore reads as loading, not as a delay, until it is really stuck', () => {
  const app = layout({ cache: false });
  app.scene('(tabs)');
  app.at(15000);
  assert.equal(app.scene('(tabs)').props.testID, 'engine-starting');
  const calm = app.view('(tabs)', 'EmptyBlock').props;
  assert.equal(calm.primary, undefined);
  assert.doesNotMatch(calm.title + calm.body, /longer|too long|still|didn't/i, 'a restore in progress must not look like a timeout');
  app.at(59000);
  assert.equal(app.scene('(tabs)').props.testID, 'engine-starting');
  app.status({ kind: 'ready' });
  assert.ok(app.shows('(tabs)', 'Scene'));
});

test('a stuck start offers a restart that works, says what to do when it is refused, and clears on a late start', async () => {
  const app = layout({ cache: false });
  app.scene('(tabs)');
  app.at(60000);
  assert.equal(app.scene('(tabs)').props.testID, 'engine-stuck');
  let block = app.view('(tabs)', 'EmptyBlock').props;
  assert.equal(block.title, empty.engineStuck.title);
  assert.equal(block.primary?.label, RESTART_MAGLEV);
  app.refuseRestart();
  await block.primary.onPress();
  assert.deepEqual(app.restarts, [60000]);
  block = app.view('(tabs)', 'EmptyBlock').props;
  assert.equal(block.body, empty.engineStuck.restartFailed);
  assert.ok(block.primary, 'the restart can be tried again');
  app.at(75000);
  app.status({ kind: 'ready' });
  app.scene('(tabs)');
  assert.ok(app.shows('(tabs)', 'Scene'));
  app.status({ kind: 'starting' });
  app.scene('(tabs)');
  assert.notEqual(app.scene('(tabs)').props.testID, 'engine-stuck', 'a later start gets its own time');
});

test('a stuck start keeps the saved list on screen and offers the restart over it', async () => {
  const app = layout();
  app.scene('(tabs)');
  app.at(59000);
  assert.equal(app.notices().stuckStart, undefined);
  app.at(60000);
  assert.ok(app.shows('(tabs)', 'Scene'), 'the saved list stays');
  const { stuckStart } = app.notices();
  assert.equal(stuckStart.failed, false);
  await stuckStart.onRestart();
  assert.deepEqual(app.restarts, [60000]);
  app.status({ kind: 'ready' });
  app.scene('(tabs)');
  assert.equal(app.notices().stuckStart, undefined, 'a late start clears it');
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

// ---- Android's access to all files: Maglev does not go ahead without it.
test('without the access nothing of the app shows, and it opens by itself once the access is there', () => {
  const app = layout({ access: 'off' });
  assert.equal(app.asks(), true, 'the question covers the app');
  assert.equal(app.shows('(tabs)', 'Scene'), false, 'the saved list must not flash behind it');
  assert.equal(app.splashUp(), false, 'the question does not wait for the downloader');
  app.status({ kind: 'ready' });
  assert.equal(app.shows('(tabs)', 'Scene'), false);
  for (const host of ['NoticeHost', 'HighlightSheet', 'ShareHandoff', 'UnfinishedBatch']) assert.equal(app.host(host), false, host);
  assert.equal(app.host('VideoSiteRefresher'), true, 'work with no screen goes on');
  app.access('on');
  assert.equal(app.asks(), false);
  assert.ok(app.shows('(tabs)', 'Scene'));
});

test('access taken away later is asked for again', () => {
  const app = layout({ access: 'on' });
  app.status({ kind: 'ready' });
  assert.ok(app.shows('(tabs)', 'Scene'));
  app.access('off');
  assert.equal(app.asks(), true);
  assert.equal(app.shows('(tabs)', 'Scene'), false);
});

// The module that reads the access, run on its own with stand-ins for React and the app's state.
function accessModule() {
  const ts = require('typescript');
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', 'utils', 'allFilesAccess.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const phone = { access: 'off', mounts: [] };
  const stubs = {
    react: { useSyncExternalStore: (subscribe, get) => { phone.mounts.push(() => subscribe(() => {})); return get(); } },
    'react-native': { AppState: { addEventListener: () => ({ remove() {} }) } },
    '../modules/maglev-engine/src/MaglevAllFiles': { allFilesState: () => phone.access },
    '../modules/maglev-engine/src/MaglevQuickShare': { keepPendingShare() {} },
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)((id) => stubs[id], mod, mod.exports);
  return { phone, use: mod.exports.useAllFilesAccess };
}

test('screens built again in the same process ask Android, not what the screens before them heard', () => {
  const { phone, use } = accessModule();
  assert.equal(use(), 'off');
  const gone = phone.mounts.pop()();
  gone();
  // Given in Android's settings while Maglev had no screen: no event reaches anyone.
  phone.access = 'on';
  assert.equal(use(), 'on');
});

test('a screen that starts while others are up asks Android too', () => {
  const { phone, use } = accessModule();
  use();
  phone.mounts.pop()();
  phone.access = 'on';
  use();
  phone.mounts.pop()();
  assert.equal(use(), 'on');
});

test('a notice sent while the page covers the app waits, and is said once the page is gone', () => {
  const said = [];
  assert.equal(accessRules.saidLater(() => said.push('now')), false);
  accessRules.coverApp(true);
  assert.equal(accessRules.saidLater(() => said.push('a')), true);
  assert.equal(accessRules.saidLater(() => said.push('b')), true);
  assert.deepEqual(said, []);
  accessRules.coverApp(false);
  assert.deepEqual(said, ['a', 'b']);
  accessRules.coverApp(false);
  assert.deepEqual(said, ['a', 'b']);
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  assert.match(read('context/EngineContext.tsx'), /const showNotice = useCallback\([\s\S]{0,200}if \(saidLater\(\(\) => showNotice\(next, autoDismissMs\)\)\) return;/);
  assert.match(read('components/onboarding/AllFilesPage.tsx'), /coverApp\(true\);[\s\S]*?coverApp\(false\);/);
});

test('one failed try to open Android\'s page is not a phone without one', () => {
  const kt = fs.readFileSync(path.join(__dirname, '..', 'modules/maglev-engine/android/src/main/java/com/maglev/engine/permissions/PermissionHelper.kt'), 'utf8');
  assert.match(kt, /catch \(e: Exception\) \{[\s\S]{0,200}missing\.add\(e is ActivityNotFoundException\)/);
  assert.match(kt, /if \(neitherPageExists\(missing\)\)[\s\S]{0,200}KEY_NO_ALL_FILES_PAGE, Build\.FINGERPRINT/);
  const page = fs.readFileSync(path.join(__dirname, '..', 'components/onboarding/AllFilesPage.tsx'), 'utf8');
  assert.match(page, /copy\.notOpened/);
});

test('a phone or build without this access is never asked', () => {
  const app = layout({ access: 'unavailable' });
  assert.equal(app.asks(), false);
  assert.ok(app.shows('(tabs)', 'Scene'));
});

test('setup asks on its own page, not with the one over the app', () => {
  const app = layout({ access: 'off', onboarded: false });
  app.status({ kind: 'ready' });
  assert.equal(app.asks(), false);
  assert.ok(app.shows('onboarding', 'Scene'));
});

test('a link opened without the access keeps its page and draws it once the access is there', () => {
  const app = layout({ access: 'off', pathname: '/add-torrent' });
  app.status({ kind: 'ready' });
  assert.equal(app.asks(), true);
  assert.ok(app.scene('add-torrent'), 'the route stays in the stack');
  assert.equal(app.shows('add-torrent', 'Scene'), false);
  app.access('on');
  assert.ok(app.shows('add-torrent', 'Scene'));
});

test('a share waits in the store for the access, however long that takes', () => {
  const app = layout({ access: 'off' });
  app.status({ kind: 'ready' });
  app.shareHeld('https://example.com/file.zip');
  app.scene('(tabs)');
  app.at(3600000);
  assert.deepEqual(app.handoffs, []);
  app.access('on');
  app.scene('(tabs)');
  assert.deepEqual(app.handoffs, ['https://example.com/file.zip']);
});

test('an update can be installed without the access: only that page opens', () => {
  const app = layout({ access: 'off', pathname: '/settings/updates' });
  app.status({ kind: 'ready' });
  assert.equal(app.asks(), false);
  assert.ok(app.shows('settings/updates', 'Scene'));
  assert.equal(app.shows('(tabs)', 'Scene'), false, 'the app under it stays closed');
  app.go('/settings/whats-new');
  assert.equal(app.asks(), true);
  assert.equal(app.shows('settings/whats-new', 'Scene'), false);
});

test('a downloader that cannot start says so before anything is asked', () => {
  const app = layout({ access: 'off' });
  app.status({ kind: 'unavailable', code: 'INTERNAL', message: 'x' });
  assert.equal(app.asks(), false);
  assert.ok(app.shows('(tabs)', 'EngineErrorScreen'));
});
