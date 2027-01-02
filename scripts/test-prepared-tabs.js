#!/usr/bin/env node
// Settings and Search are made ready shortly after the start, so their first tap doesn't build the screen. Two promises:
// when that happens (once, in quiet, never in the way of a start from a link), and that a tab nobody opened yet does
// nothing a person or a server could notice. Draws the real tab layout and the real screens; only the clock is a stand-in.
process.removeAllListeners('warning');
const { createApp } = require('./lib/render-screen');
require('react-dom/client'); // takes the real timers before they are replaced below

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}${extra === undefined ? '' : `: ${JSON.stringify(extra)}`}`); }
}

// ---- The clock: timers and idle moments happen when the check says so.
const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
let now = 0;
let nextId = 1;
let timers = new Map();
let idle = new Map();
globalThis.setTimeout = (fn, ms = 0, ...args) => { timers.set(nextId, { at: now + ms, fn: () => fn(...args) }); return nextId++; };
globalThis.clearTimeout = (id) => void timers.delete(id);
globalThis.requestAnimationFrame = (fn) => globalThis.setTimeout(fn, 16);
globalThis.cancelAnimationFrame = globalThis.clearTimeout;
globalThis.requestIdleCallback = (fn) => { idle.set(nextId, fn); return nextId++; };
globalThis.cancelIdleCallback = (id) => void idle.delete(id);
const requests = [];
globalThis.fetch = async (url) => { requests.push(String(url)); throw new Error('offline'); };

/** Lets `ms` pass. With `busy` the app never has an idle moment in that time. */
async function pass(app, ms, { busy = false } = {}) {
  const until = now + ms;
  for (;;) {
    const due = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
    if (due) {
      timers.delete(due[0]);
      now = Math.max(now, due[1].at);
      await app.run(due[1].fn);
    } else if (!busy && idle.size > 0) {
      const [id, fn] = [...idle][0];
      idle.delete(id);
      await app.run(() => fn({ didTimeout: false, timeRemaining: () => 40 }));
    } else break;
  }
  now = until;
}

const LAYOUT = 'app/(tabs)/_layout.tsx';
/** The tab bar on screen, as the router would run it: `open` are the tabs that were opened, the last one in front. */
async function start({ open = ['index'], front = true, away = false, small = false, tabs, engine, before } = {}) {
  timers = new Map();
  idle = new Map();
  const app = createApp({ engine });
  if (away) app.appState.currentState = 'background';
  if (!front) await app.setFront(false);
  app.use('modules/maglev-engine/src/MaglevBrowser').lowMemory = () => small;
  if (tabs) app.use('components/tabs/tabPrefsStore').setTabPrefs(tabs);
  const Layout = app.use(LAYOUT).default;
  await app.mount(app.React.createElement(Layout));
  await before?.(app);
  const navigation = {
    navigate() {}, isFocused: () => true,
    getState: () => ({ index: open.length - 1, routes: [...open, ...prepared(app)].map((name) => ({ key: name, name })) }),
  };
  app.find('Tabs').screenListeners({ route: { name: open[open.length - 1] }, navigation }).focus();
  return app;
}
const prepared = (app) => app.routes.filter(([how]) => how === 'prefetch').map(([, to]) => String(to).replace(/^\//, ''));
const sorted = (list) => [...list].sort().join();

(async () => {
  for (const [settingsFirst, loadsWithBrowser] of [[false, true], [true, true], [true, false]]) {
    const app = createApp();
    const browser = app.use('modules/maglev-engine/src/MaglevBrowser');
    const calls = [];
    let publish, resolve;
    const configured = [];
    const cold = { ok: true, lists: [], state: 'starting', loadsWithBrowser: true, revertCount: 0 };
    browser.addFilterStatusListener = (fn) => { publish = fn; return () => {}; };
    browser.filtersConfigure = () => { calls.push('configure'); return new Promise((done) => { configured.push(done); }); };
    browser.filtersStatus = () => { calls.push('status'); return new Promise((done) => { resolve = done; }); };
    const { startFilters, toggleFilterList, useFilterStatus } = app.use('utils/filters');
    const Reader = () => useFilterStatus()?.state ?? null;
    const mount = () => app.mount([1, 2].map((key) => app.React.createElement(Reader, { key })));
    // A restored Settings screen can mount before the updater starts after the first frame.
    if (settingsFirst) await mount();
    const stop = startFilters();
    if (!settingsFirst) {
      check('startup syncs browser switches without loading the rule lists', calls.join() === 'configure', calls);
      await mount();
    }
    check('the first Settings readers share one filter status request', calls.join() === 'configure,status', calls);
    const ready = { ...cold, state: 'ready', loadsWithBrowser: false };
    await app.run(() => publish(ready));
    await app.run(() => resolve(cold));
    check('a delayed status response cannot replace a newer native event', app.text === 'ready ready', app.text);
    await app.run(() => configured[0]({ ...cold, loadsWithBrowser }));
    check('a delayed configure reply cannot return a live engine to starting', app.text === 'ready ready', { loadsWithBrowser, text: app.text });
    await app.run(() => publish({ ...ready, state: 'applying' }));
    check('live engines can apply switches', app.text === 'applying applying', app.text);
    // A quick sequence of taps can send the same switches twice with a different choice in between.
    await app.run(() => {
      for (const on of [false, true, false]) toggleFilterList('easylist', on);
    });
    await app.run(() => configured[3](ready));
    check('the latest configure reply can report completion', app.text === 'ready ready', app.text);
    await app.run(() => configured[1]({ ...ready, state: 'applying' }));
    check('an older reply with matching switches cannot undo completion', app.text === 'ready ready', app.text);
    await app.run(() => publish({ ...ready, state: 'updating' }));
    await app.run(() => configured[2](ready));
    check('an active update survives a late reply', app.text === 'updating updating', app.text);
    await app.run(() => publish(ready));
    check('a native update can finish', app.text === 'ready ready', app.text);
    await app.run(() => toggleFilterList('easylist', true));
    await app.run(() => publish(ready));
    await app.run(() => configured[4]({ ...ready, state: 'applying' }));
    check('a native completion supersedes even the most recent configure snapshot', app.text === 'ready ready', app.text);
    await app.unmount();
    stop();
  }
  console.log('When the tabs are made ready');
  {
    const app = await start();
    await pass(app, 16);
    check('nothing is made ready in the first frame', prepared(app).length === 0, prepared(app));
    await pass(app, 30_000, { busy: true });
    check('nothing is made ready while the app is busy', prepared(app).length === 0, prepared(app));
    await pass(app, 10_000);
    check('Settings and Search are made ready once the app is idle, and no other tab', sorted(prepared(app)) === 'search,settings', prepared(app));
    await app.setFront(false);
    await app.setFront(true);
    await pass(app, 60_000);
    check('only once', prepared(app).length === 2, prepared(app));
    check('nothing else opens or moves', app.routes.length === 2, app.routes);
    await app.unmount();
  }
  {
    const order = [];
    const app = await start();
    for (let i = 0; i < 200 && prepared(app).length < 2; i++) {
      const had = prepared(app).length;
      await pass(app, 100);
      if (prepared(app).length > had) order.push(prepared(app).length - had);
    }
    check('one tab at a time, so neither holds up a tap for long', order.join() === '1,1', order);
    await app.unmount();
  }
  {
    let begin;
    const app = await start({ engine: { engineStatus: { kind: 'starting' }, start: () => new Promise((r) => { begin = r; }) } });
    await pass(app, 60_000);
    check('not while the downloader starts', prepared(app).length === 0, prepared(app));
    await app.unmount();
  }
  {
    const app = await start({ front: false });
    await pass(app, 60_000);
    check('not behind the screen a link, share or notification opened', prepared(app).length === 0, prepared(app));
    await app.setFront(true);
    await pass(app, 200);
    await app.setFront(false);
    await pass(app, 60_000);
    check('a screen that opens in the meantime puts it off', prepared(app).length === 0, prepared(app));
    await app.setFront(true);
    await pass(app, 60_000);
    check('back on the tabs, they are made ready', sorted(prepared(app)) === 'search,settings', prepared(app));
    await app.unmount();
  }
  {
    const app = await start({ away: true });
    await pass(app, 60_000);
    check('not when the app starts in the background', prepared(app).length === 0, prepared(app));
    await app.run(() => { app.appState.currentState = 'active'; app.appState.listeners.forEach((fn) => fn('active')); });
    await pass(app, 60_000);
    check('coming to the front, they are made ready', sorted(prepared(app)) === 'search,settings', prepared(app));
    await app.unmount();
  }
  {
    const app = await start({ tabs: { order: ['index', 'search', 'browse', 'settings', 'assistant', 'feeds'], hidden: ['search', 'feeds'], showNames: true } });
    await pass(app, 60_000);
    check('a Search tab that is turned off is left alone', sorted(prepared(app)) === 'settings', prepared(app));
    await app.unmount();
  }
  {
    const app = await start({ open: ['search'] });
    await pass(app, 60_000);
    check('a tab that is already open is left alone, so what was asked of it stays', sorted(prepared(app)) === 'settings', prepared(app));
    await app.unmount();
  }
  {
    const app = await start({ small: true });
    await pass(app, 60_000);
    check('a phone with little memory builds each tab on its first tap, as before', prepared(app).length === 0, prepared(app));
    await app.unmount();
  }

  console.log('A tab that is ready but was never opened');
  const layout = await start();
  const hides = (name) => layout.find('Tabs').children.flat(2).find((s) => s?.props?.name === name).props.activityEnabled;
  const byRouter = { settings: hides('settings'), search: hides('search') };
  await layout.unmount();
  const row = (done) => ({ id: 'a'.repeat(40), infoHash: 'a'.repeat(40), name: 'Film', state: 'DOWNLOADING', progress: done / 100, totalBytes: 1000, downloadedBytes: done * 10, downloadSpeedBytes: 10 + done, uploadSpeedBytes: 0, peersConnected: 1, seedsConnected: 1, eta: 9 });
  for (const name of ['settings', 'search']) {
    const hidden = byRouter[name];
    timers = new Map();
    idle = new Map();
    requests.length = 0;
    const app = createApp();
    await app.setFront(false);
    const Screen = app.use(`app/(tabs)/${name}.tsx`).default;
    const { Activity, createElement, useSyncExternalStore } = app.React;
    // What the router puts around the screen when the tab asks for it (expo-router views/NavigationAwareActivity.js).
    const seen = { on: false, listeners: new Set() };
    const Tab = () => {
      const on = useSyncExternalStore((fn) => { seen.listeners.add(fn); return () => seen.listeners.delete(fn); }, () => seen.on);
      return hidden ? createElement(Activity, { mode: on ? 'visible' : 'hidden' }, createElement(Screen)) : createElement(Screen);
    };
    // The app around it makes its own calls at the start, so only what comes on top of those counts.
    await app.mount(null);
    await pass(app, 5_000);
    const store = app.use('utils/prefs/kv');
    const kept = () => JSON.stringify(['maglev.settings.moreHintSeen.v2', 'maglev.search.recents.v1'].map((k) => store.kvGet(k)));
    const keptBefore = kept();
    await app.tick({ torrents: [row(0)] });
    await pass(app, 60_000);
    app.calls.length = 0;
    await app.show(createElement(Tab));
    await pass(app, 60_000);
    // Category chips live in a closed sheet. The search field and idle prompt mount with the tab itself.
    const markers = name === 'settings' ? ['ListRow'] : ['TextField', 'EmptyBlock'];
    check(`${name}: the screen is built`, markers.every(k => (app.draws[k] ?? 0) >= (name === 'settings' ? 2 : 1)), app.draws);
    const effectsRan = () => markers.every(k => app.all(k).length > 0);
    check(`${name}: no effect of the screen has run`, markers.every(k => app.all(k).length === 0));
    check(`${name}: no timer is left running`, timers.size === 0, timers.size);
    const drawn = JSON.stringify(app.draws);
    for (let i = 1; i <= 5; i++) { await app.tick({ torrents: [row(i)] }); await pass(app, 1_000); }
    const afterTicks = JSON.stringify(app.draws);
    check(`${name}: no redraw while something downloads`, afterTicks === drawn, [drawn, afterTicks]);
    check(`${name}: no request`, requests.length === 0, requests);
    // The engine context asks which engine it has as each list lands, whatever is on screen.
    check(`${name}: no call to the phone`, app.calls.filter(([k]) => k !== 'isNativeMode').length === 0, app.calls);
    check(`${name}: no vibration, no spoken word, no screen reader focus`, app.asides.length === 0, app.asides);
    check(`${name}: opens nothing`, app.routes.length === 0, app.routes);
    check(`${name}: nothing is marked as seen`, kept() === keptBefore, kept());
    await app.run(() => { seen.on = true; seen.listeners.forEach((fn) => fn()); });
    await app.setFront(true);
    check(`${name}: opening it runs them`, effectsRan());
    check(`${name}: opening it reads the debrid accounts, as a first open does`, app.calls.some(([k]) => k === 'debridAccounts'), app.calls);
    if (name === 'search') {
      await app.setFront(false);
      check('search: once opened it stays live, so a search goes on while another tab is open', effectsRan());
    }
    await app.unmount();
  }

  console.log('The router keeps a prepared tab where it is');
  {
    const at = (p) => require(`expo-router/build/react-navigation/${p}`);
    const { TabRouter } = at('routers/TabRouter');
    const routeNames = ['index', 'search', 'settings', 'browse'];
    const options = { routeNames, routeGetIdList: {}, routeParamList: {} };
    const router = TabRouter({});
    const first = { ...at('core/createInitialState').createInitialState({ routeNames, parentChain: '0' }), type: 'tab' };
    const ready = router.getStateForAction(first, { type: 'PRELOAD', payload: { name: 'search', params: {} } }, options).state;
    check('the tab in front stays in front', ready.routes[ready.index].name === 'index' && ready.routes.length === 2, ready);
    const opened = router.normalizeState(router.getStateForAction(ready, { type: 'NAVIGATE', payload: { name: 'search', params: { q: 'x' } } }, options).state);
    const tab = opened.routes[opened.index];
    check('opening it shows the same screen, with what was asked of it', tab.key === ready.routes[1].key && tab.params.q === 'x' && !tab.isPreloaded, opened);
  }

  Object.assign(globalThis, real);
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
