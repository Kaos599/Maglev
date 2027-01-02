#!/usr/bin/env node
// A link handed over while an add screen is still finishing the one before it is never lost. The screens are the app's
// own, drawn for real; the stack they sit in is run by the router's own StackRouter, and like the router it takes what
// it is asked in order, a moment later. In that moment a screen that closes would take the new link with it.
// What it can't show: how Android orders the hand-off and the timers of a paused app.
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const { createApp } = require('./lib/render-screen');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}${extra === undefined ? '' : `: ${JSON.stringify(extra)}`}`); }
}
globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 16);
globalThis.cancelAnimationFrame ??= clearTimeout;
// Every wait of the screens is five times shorter here, so the check takes seconds.
const realTimeout = setTimeout;
globalThis.setTimeout = (fn, ms, ...rest) => realTimeout(fn, (ms ?? 0) / 5, ...rest);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// The router's file asks react-native which phone it is on, and nothing else.
const realLoad = Module._load;
Module._load = function (id, ...rest) { return id === 'react-native' ? { Platform: { OS: 'android', select: (o) => o.android ?? o.default } } : realLoad.call(this, id, ...rest); };
const { StackRouter } = require(path.join(__dirname, '..', 'node_modules/expo-router/build/react-navigation/routers/StackRouter.js'));

const NAMES = ['(tabs)', 'browser', 'add-download', 'add-torrent', 'add-links', 'choose-videos', 'download-options', 'download/[id]', 'torrent/[id]'];

/** The stack: Transfers and the browser with `first` over them. What is asked of it waits in `queue` until `land()`, like the router's own. */
function makeStack(first) {
  const stack = StackRouter({});
  const options = { routeNames: NAMES, routeGetIdList: {} };
  const nav = {
    queue: [], watchers: new Set(),
    state: { key: 'root', type: 'stack', stale: false, index: 2, routeNames: NAMES, routeKeySeq: 9, routes: [{ key: 'home', name: '(tabs)' }, { key: 'under', name: 'browser' }, { key: 'first', ...first }] },
    tell() { nav.watchers.forEach((fn) => fn()); },
    ask(action) { nav.queue.push(action); nav.tell(); },
    land() {
      for (const action of nav.queue.splice(0)) nav.state = stack.getStateForAction(nav.state, action, options).state ?? nav.state;
      nav.tell();
    },
    get top() { return nav.state.routes[nav.state.index]; },
  };
  return nav;
}
const parse = (href) => {
  if (typeof href !== 'string') return { name: href.pathname.slice(1), params: href.params };
  const [at, query = ''] = href.split('?');
  return { name: at === '/' ? '(tabs)' : at.slice(1), params: Object.fromEntries(query.split('&').filter(Boolean).map((p) => p.split('=').map(decodeURIComponent))) };
};

/** An app with `first` open over Transfers, and the ways another app and the engine reach it. */
async function open(first, engine, debrid = {}) {
  const nav = makeStack(first);
  let app;
  const here = {};
  const router = {
    push: (to) => nav.ask({ type: 'PUSH', payload: parse(to) }), navigate: (to) => nav.ask({ type: 'NAVIGATE', payload: parse(to) }),
    replace: (to) => nav.ask({ type: 'REPLACE', payload: parse(to) }), dismissTo: (to) => nav.ask({ type: 'POP_TO', payload: parse(to) }),
    back: () => nav.ask({ type: 'GO_BACK' }), canGoBack: () => nav.state.index > 0, setParams() {}, prefetch() {},
  };
  const known = {
    __esModule: true, useRouter: () => router,
    useRoute: () => app.React.useContext(here.Route), useLocalSearchParams: () => app.React.useContext(here.Route).params ?? {},
    useNavigation: () => {
      const { key } = app.React.useContext(here.Route);
      return app.React.useMemo(() => ({
        getState: () => nav.state, isFocused: () => nav.top.key === key, addListener: () => () => {}, setOptions() {},
        dispatch: (action) => nav.ask({ source: key, ...action }),
      }), [key]);
    },
    // Like the router's: true from the moment something is asked of it until the stack has moved.
    unstable_useIsNavigating: () => app.React.useSyncExternalStore((fn) => { nav.watchers.add(fn); return () => nav.watchers.delete(fn); }, () => nav.queue.length > 0),
    useIsFocused: () => nav.top.key === app.React.useContext(here.Route).key,
    // Like the router's: it cleans up when another screen comes over this one, when the effect changes and at the end.
    useFocusEffect: (effect) => {
      const { key } = app.React.useContext(here.Route);
      const front = app.React.useSyncExternalStore((fn) => { nav.watchers.add(fn); return () => nav.watchers.delete(fn); }, () => nav.top.key === key);
      app.React.useEffect(() => (front ? effect() : undefined), [effect, front]);
    },
  };
  const expoRouter = new Proxy(known, { get: (t, k) => (k in t ? t[k] : /^[A-Z]/.test(String(k)) ? app.primitive(k) : () => undefined), has: () => true });
  const adds = [];
  // The app's own notices, and what was asked of the subtitles.
  const told = [];
  const subtitles = [];
  const add = (...args) => new Promise((done) => adds.push({ args, done }));
  app = createApp({
    morphMs: 100, sheets: ['ResolveProgress'],
    stubs: {
      'expo-router': expoRouter, 'components/add/SaveToCard': { SaveToCard: ({ save }) => { here.save = save; return null; }, SaveBlockedBanner: () => null },
      'components/search/SubtitlesAutoRow': { SubtitlesAutoRow: () => null, useSubtitlesAuto: (isVideo) => ({ show: isVideo, on: true, setOn() {}, settingsOn: true, node: null }) },
    },
    engine: { getFreeSpace: async () => ({ ok: true, known: true, freeBytes: 9e11, totalBytes: 1e12 }), addDownload: add, addTorrent: add, addDebridTorrent: add, linkQueueStart: add, videoQueueStart: add, ...engine },
  });
  const { createElement: h, createContext, useSyncExternalStore } = app.React;
  here.Route = createContext(null);
  const Home = () => 'Transfers';
  const Notices = () => {
    const { notice } = app.use('context/EngineContext').useEngineNotice();
    app.React.useEffect(() => { if (notice) told.push(notice.message); }, [notice]);
    return null;
  };
  const requests = app.use('utils/subtitles/requests');
  requests.askSubtitles = (asks) => subtitles.push(...asks.map((a) => a.key ?? a.infoHash));
  const Stack = () => {
    const { routes, index } = useSyncExternalStore((fn) => { nav.watchers.add(fn); return () => nav.watchers.delete(fn); }, () => nav.state);
    return routes.slice(0, index + 1).map((route) => h(here.Route.Provider, { key: route.key, value: route }, h(screen(route.name))));
  };
  const screen = (name) => (/\[id\]|tabs|browser/.test(name) ? Home : app.use(`app/${name}`).default);
  const { settingsStore } = app.use('modules/maglev-engine/src/MaglevSettingsStore');
  settingsStore.getSettings().onboarded = true;
  Object.assign(settingsStore.getSettings().debrid, debrid);
  await app.mount(h(app.React.Fragment, null, h(Stack), h(Notices)));
  await app.run(() => wait(30));
  const { redirectSystemPath } = app.use('app/+native-intent');
  const press = (find) => app.run(async () => { void find()?.(); await wait(30); });
  return {
    app, nav, adds, router, told, subtitles, press,
    /**
     * Another app hands a link over: the router asks the app where it goes, hears the answer a moment later and queues the
     * way there. A link sent straight to the app goes back to an open screen of its kind; one from the share card
     * (`card`) opens a new one over whatever is on top.
     */
    share: (link, card = false) => app.run(async () => {
      const to = await redirectSystemPath({ path: link, initial: false });
      if (card) router.navigate(to);
      else nav.ask({ type: 'NAVIGATE', payload: { ...parse(to), pop: true } });
    }),
    /** A link is counted, and no screen ever comes of it. */
    shareNothing: () => app.use('utils/linkArrivals').noteLinkArrived(),
    /** The person goes to another app (`background`) or comes back (`active`). */
    phone: (state) => app.run(() => { app.appState.currentState = state; app.appState.listeners.forEach((fn) => fn(state)); }),
    /** The engine answers the add. The screen hears it now, the stack moves after that. */
    async added(res = { ok: true, id: 'dl_1' }) { await app.run(async () => { adds.shift()?.done(res); await wait(30); }); },
    async land() { await app.run(async () => { nav.land(); await wait(30); }); },
    /** Everything both of them still had in mind has happened. */
    async settle() { for (let i = 0; i < 14; i++) await app.run(async () => { nav.land(); await wait(100); }); },
    start: () => press(() => app.find('MorphButton')?.onPress),
    queue: () => press(() => app.find('Button', (b) => b.label === 'Add to queue')?.onPress),
    startNow: () => press(() => app.find('ResolveProgress')?.onStartNow),
    back: () => press(() => app.find('Screen')?.onBack),
    /** The button can't be used: it is gone, it is off, or it has become the bar. */
    busy: () => { const b = app.find('MorphButton'); return !b || !!(b.disabled || b.morphed); },
    keepIn: (path) => app.run(() => here.save.select({ kind: 'folder', path })),
    kept: () => settingsStore.getSettings().storage.savedFolders,
    linkOf: () => madeFor(nav.top),
    left: (own) => !nav.state.routes.some((r) => madeFor(r) === own),
  };
}

const GB = 1024 ** 3;
const FILE = { ok: true, size: GB, resumable: true, contentType: 'application/octet-stream' };
const film = (url) => JSON.stringify({
  id: 'x', title: 'Film', webpage_url: url, extractor_key: 'Youtube', duration: 60,
  formats: [{ format_id: '18', url: 'https://cdn.test/v.mp4', ext: 'mp4', vcodec: 'avc1.42001E', acodec: 'mp4a.40.2', height: 360, width: 640, protocol: 'https', filesize: GB }],
});
const master = (url) => ({ ok: true, kind: 'hls', live: false, title: null, url, durationSec: 60, audioTracks: [], variants: [{ id: 'v0', bandwidth: 1e6, width: 640, height: 360, audio: 'muxed', codecs: null, estBytes: 1e6, url }] });
const read = async (url) => ({ ok: true, json: film(url), readAt: Date.now() });
const magnet = (c) => `magnet:?xt=urn:btih:${c.repeat(40)}&dn=${c}`;
const files = async (source) => ({ ok: true, infoHash: /btih:(\w{40})/.exec(source)[1], name: 'Film', totalBytes: GB, files: [{ index: 0, path: 'Film.mkv', name: 'Film.mkv', size: GB }] });
const engine = {
  probeUrl: async (url) => ({ ...FILE, name: url.split('/').pop(), urlDisplay: url }), probeStream: async (url) => master(url), downloadConflict: async () => ({ ok: true, conflict: null, plan: 'p' }),
  linkShareTake: async (id) => ({ ok: true, text: `https://files.test/${id[0]}1.zip https://files.test/${id[0]}2.zip` }),
  videoSitesResolvePlaylist: async () => ({ ok: true, json: JSON.stringify({ title: 'List', entries: [1, 2].map((n) => ({ id: `v${n}`, title: `Video ${n}`, url: `https://www.youtube.com/watch?v=aqz-KE-bpK${n}` })) }) }),
  videoSitesPeek: async () => null, videoSitesResolve: read, videoSitesOptions: read, resolveMetadata: files,
};

const LINK_A = 'https://files.test/one.mkv';
const LINK_B = 'https://files.test/two.zip';
const VIDEO_A = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const FIRST = {
  'a stream': { name: 'add-download', params: { url: 'https://files.test/one.m3u8', from: 'share' } },
  'a file': { name: 'add-download', params: { url: LINK_A, from: 'share' } },
  'a video': { name: 'add-download', params: { url: VIDEO_A, from: 'share' } },
  'a video on Download options': { name: 'download-options', params: { url: VIDEO_A, from: 'add-link' } },
  'a torrent': { name: 'add-torrent', params: { source: magnet('a'), from: 'share' } },
  'several links': { name: 'add-links', params: { file: 'a'.repeat(32) } },
  'a playlist': { name: 'choose-videos', params: { url: 'https://www.youtube.com/playlist?list=PLaaaaaaaaaaaa' } },
};
/** The page an add ends on, where it isn't Transfers. A stream goes back to where the person was. */
const ENDS_ON = { 'a stream': 'browser', 'a torrent': 'torrent/[id]', 'a playlist': 'choose-videos' };
const madeFor = (route) => route.params?.url ?? route.params?.source ?? route.params?.file ?? null;

module.exports = { open, engine, FIRST, LINK_A, LINK_B, magnet };
if (require.main === module) (async () => {
  // With no flag, npm test and direct invocations still exercise every case.
  const part = process.argv[2];
  // The stand-in answers for any name, so a name the installed router lacks would only show on a phone.
  const routerNames = fs.readFileSync(path.join(__dirname, '..', 'node_modules/expo-router/build/exports.js'), 'utf8');
  const asked = /import \{(.*)\} from 'expo-router'/.exec(fs.readFileSync(path.join(__dirname, '..', 'utils/useLeaveScreen.ts'), 'utf8'))[1].split(',').map((n) => n.trim().split(' ')[0]);
  if (part !== '--other') for (const name of asked) check(`the router has ${name}`, routerNames.includes(`get ${name} ()`));
  for (const [what, first] of Object.entries(FIRST)) {
    const download = first.name === 'add-download';
    if ((part === '--downloads' && !download) || (part === '--other' && download)) continue;
    const torrent = first.name === 'add-torrent';
    const own = madeFor(first);
    const end = ENDS_ON[what] ?? '(tabs)';
    // The link that lands on the same screen, and one that opens another screen over it.
    const same = { 'add-torrent': magnet('b'), 'add-download': LINK_B, 'add-links': `maglev://add-links?file=${'b'.repeat(32)}` }[first.name] ?? null;
    const other = torrent ? LINK_B : magnet('b');
    console.log(what);
    const linkShown = (link) => (link.startsWith('maglev:') ? link.split('=')[1] : link);
    {
      const s = await open(first, engine);
      check('Start is there', s.app.find('MorphButton')?.disabled === false, s.app.text.slice(0, 200));
      await s.start();
      check('Start adds it', s.adds.length === 1);
      await s.added();
      await s.settle();
      check('with nothing else going on, the screen goes away', s.nav.top.name === end && s.linkOf() !== own, s.nav.state.routes);
      await s.app.unmount();
    }
    for (const [when, landsFirst] of [['just before the screen closes', false], ['while it is still being added', true]]) {
      for (const link of [same, other].filter(Boolean)) {
        const s = await open(first, engine);
        await s.start();
        await s.share(link);
        if (landsFirst) await s.land();
        await s.added();
        await s.settle();
        check(`${link === same ? 'a link for the same screen' : 'a link for another screen'}, ${when}, is on screen`, s.linkOf() === linkShown(link), s.nav.state.routes.map((r) => [r.name, r.params]));
        check('  and the finished screen is not left under it', !s.nav.state.routes.some((r) => madeFor(r) === own));
        if (link === same) {
          await s.start();
          check('  and Start works for it', s.adds.length === 1);
          await s.added({ ok: true, id: 'dl_2' });
          await s.settle();
          check('  and then the screen goes away', s.nav.top.name === (ENDS_ON['a torrent'] === end ? end : '(tabs)'), s.nav.state.routes);
        }
        await s.app.unmount();
      }
    }
    {
      const s = await open(first, engine);
      s.shareNothing();
      await s.start();
      await s.added();
      await s.app.run(() => wait(200));
      check('while the finished screen waits, its button is off', s.busy());
      await s.start();
      check('  and a second tap adds nothing', s.adds.length === 0, s.adds.length);
      await s.settle();
      check('  and a link that never shows does not hold the screen open', s.nav.top.name === end && s.linkOf() !== own, s.nav.state.routes);
      await s.app.unmount();
    }
    for (const [when, waits] of [['at once', false], ['while a link is on its way that never shows', true]]) {
      const s = await open(first, engine);
      if (waits) s.shareNothing();
      await s.back();
      await s.back();
      await s.settle();
      check(`two taps on Back ${when} close this screen only`, s.nav.top.name === 'browser', s.nav.state.routes.map((r) => r.name));
      await s.app.unmount();
    }
    {
      const s = await open(first, engine);
      await s.start();
      await s.share(same ?? other);
      await s.app.run(() => wait(2000));
      await s.added();
      await s.app.run(() => wait(2000));
      await s.settle();
      check('a link the router takes long to show is on screen', s.linkOf() === linkShown(same ?? other), s.nav.state.routes);
      await s.app.unmount();
    }
    if (torrent || first.name === 'add-download') {
      const s = await open(first, engine);
      await s.start();
      await s.share(other);
      await s.land();
      await s.share(same, true);
      await s.added();
      await s.settle();
      check('of two links from the share card the last is on screen', s.linkOf() === same, s.nav.state.routes);
      check('  and the finished screen is not left under them', s.left(own));
      await s.app.unmount();
    }
    const MOVIES = '/storage/emulated/0/Movies/Kept';
    const links = [same, other].filter(Boolean);
    const FAILED = /Couldn't (add|save|start)/;
    // Review links has its folder behind a sheet, and Choose videos has none.
    for (const link of ['add-links', 'choose-videos'].includes(first.name) ? [] : [same, other].filter(Boolean)) {
      const s = await open(first, engine);
      const video = torrent || what === 'a file';
      await s.keepIn(MOVIES);
      await s.start();
      await s.share(link);
      await s.land();
      await s.added();
      await s.settle();
      check(`with ${link === same ? 'a link for the same screen' : 'a link for another screen'} there, a good add still keeps its folder`, s.kept().includes(MOVIES), s.kept());
      if (video) check('  and asks for its subtitles', s.subtitles.length === 1, s.subtitles);
      check('  and nothing is said to have failed', !s.told.some((m) => /^Couldn't/.test(m)), s.told);
      await s.app.unmount();
    }
    for (const link of links) {
      const s = await open(first, engine);
      await s.start();
      await s.share(link);
      await s.land();
      await s.added({ ok: false, code: 'DISK_FULL' });
      await s.settle();
      check(`with ${link === same ? 'a link for the same screen' : 'a link for another screen'} there, an add that fails says so`, s.told.length === 1 && /^Couldn't/.test(s.told[0]), s.told);
      check('  and the new link stays on screen', s.linkOf() === linkShown(link), s.nav.state.routes);
      check('  and its screen has no word of the failure', link !== same || !FAILED.test(s.app.text), s.app.text.slice(0, 300));
      await s.app.unmount();
    }
    for (const link of links) {
      const s = await open(first, engine);
      await s.start();
      await s.phone('background');
      await s.added({ ok: false, code: 'DISK_FULL' });
      check('an add that fails while another app is in front waits on its own screen', s.told.length === 0 && FAILED.test(s.app.text), s.told);
      await s.share(link);
      await s.phone('active');
      await s.land();
      await s.settle();
      check(`  and ${link === same ? 'a link for the same screen' : 'a link for another screen'} that comes with the person back gets it said`, s.told.length === 1 && /^Couldn't/.test(s.told[0]), s.told);
      check('  and that link is on screen', s.linkOf() === linkShown(link) && (link !== same || !FAILED.test(s.app.text)), s.nav.state.routes);
      await s.app.unmount();
    }
    {
      const s = await open(first, engine);
      await s.start();
      await s.phone('background');
      await s.added({ ok: false, code: 'DISK_FULL' });
      await s.phone('active');
      await s.app.run(() => wait(1500));
      await s.share(same ?? other);
      await s.settle();
      check('a failure the person came back to and read is not said again', s.told.length === 0, s.told);
      await s.app.unmount();
    }
    {
      const s = await open(first, engine);
      await s.start();
      await s.phone('background');
      await s.added({ ok: false, code: 'DISK_FULL' });
      await s.phone('active');
      await s.start();
      await s.added();
      await s.settle();
      check('  nor when it was tried again at once and worked', s.adds.length === 0 && s.left(own) && !s.told.some((m) => /^Couldn't/.test(m)), s.told);
      await s.app.unmount();
    }
    {
      const s = await open(first, engine);
      await s.start();
      await s.added({ ok: false, code: 'DISK_FULL' });
      check('on its own screen a failed add is said there only', s.told.length === 0 && !s.busy() && s.nav.top.key === 'first', s.told);
      await s.start();
      check('  and it can be tried again', s.adds.length === 1);
      await s.back();
      await s.settle();
      await s.added({ ok: false, code: 'DISK_FULL' });
      await s.settle();
      check('after Back an add that fails says so', s.told.length === 1, s.told);
      await s.app.unmount();
    }
    if (first.name !== 'add-links' && first.name !== 'choose-videos') {
      const s = await open(first, engine);
      await s.queue();
      await s.share(same ?? other);
      await s.land();
      await s.added();
      await s.settle();
      check('Add to queue says it did, whatever link has come', s.told.length === 1 && /queue/i.test(s.told[0]), s.told);
      await s.app.unmount();
    }
    if (!same) continue;
    {
      const s = await open(first, engine);
      await s.start();
      await s.share(same);
      await s.land();
      await s.start();
      check('a second add starts while the first is still out', s.adds.length === 2, s.adds.length);
      await s.added({ ok: false, code: 'DISK_FULL' });
      check('  and the first one failing does not free its button', s.busy());
      await s.app.unmount();
    }
    {
      const s = await open(first, engine);
      await s.start();
      await s.share(same);
      await s.land();
      await s.start();
      await s.phone('background');
      s.adds.reverse();
      await s.added({ ok: false, code: 'DISK_FULL' });
      await s.added();
      await s.app.run(() => new Promise((done) => realTimeout(done, 300)));
      await s.share(other);
      await s.land();
      await s.settle();
      check('the first add ending well later does not swallow that the second one failed', s.told.filter((m) => /^Couldn't/.test(m)).length === 1, s.told);
      await s.app.unmount();
    }
    {
      const s = await open(first, engine);
      await s.start();
      await s.phone('background');
      await s.added({ ok: false, code: 'DISK_FULL' });
      s.shareNothing();
      await s.phone('active');
      await s.settle();
      await s.settle();
      await s.share(same);
      await s.land();
      await s.settle();
      check('a failure read after a link that changed nothing is not said again', s.told.length === 0, s.told);
      await s.app.unmount();
    }
    const s = await open(first, engine);
    await s.start();
    await s.share(first.name === 'add-links' ? `maglev://add-links?file=${own}` : own);
    await s.added();
    await s.settle();
    check('the same link shared again just before the screen closes does not hold it open', s.nav.top.name === end, s.nav.state.routes);
    await s.app.unmount();
  }
  if (part === '--downloads') process.exit(failed ? 1 : 0);
  console.log('Two links in one breath');
  {
    const s = await open(FIRST['a file'], engine);
    await s.start();
    await s.share(LINK_A);
    await s.share(LINK_A);
    await s.land();
    // The app reads the clock for this one, and the clock is not five times faster here.
    await s.app.run(() => new Promise((done) => realTimeout(done, 1100)));
    await s.added({ ok: false, code: 'DISK_FULL' });
    check('once both have landed, a failed add is said on its own screen only', s.told.length === 0 && /Couldn't start/.test(s.app.text), s.told);
    await s.app.unmount();
  }
  console.log('A magnet sent to a debrid service');
  const service = { ...engine, debridAccounts: async () => ({ ok: true, accounts: [{ service: 'torbox', connected: true, state: 'ok', plan: 'paid' }] }), debridCheck: async () => ({ ok: true, cached: 'yes', files: [{ path: 'Film.mkv', size: GB }] }) };
  for (const res of [{ ok: true, id: 'j1' }, { ok: false, code: 'DISK_FULL' }]) {
    const s = await open(FIRST['a torrent'], service, { enabled: true, downloadWith: 'torbox' });
    await s.start();
    check('Start sends it to the service', s.app.calls.filter(([name]) => name === 'addDebridTorrent').length === 1 && s.adds.length === 1);
    await s.share(magnet('b'));
    await s.land();
    await s.added(res);
    await s.settle();
    check(`with a second magnet there, a send that ${res.ok ? 'works is not called a failure' : 'fails says so'}`, res.ok ? s.told.length === 0 : s.told.length === 1 && /^Couldn't/.test(s.told[0]), s.told);
    check('  and the second magnet stays on screen', s.linkOf() === magnet('b') && !s.busy(), s.nav.state.routes);
    await s.app.unmount();
  }
  console.log('Start now, choose files later');
  const lookingFor = { ...engine, resolveMetadata: () => new Promise(() => {}), cancelResolve: async () => ({ ok: true }) };
  const magnetA = FIRST['a torrent'];
  for (const [link, what] of [[null, 'no link'], [LINK_B, 'a link for another screen'], [magnet('b'), 'a second magnet']]) {
    for (const res of [{ ok: true, id: 't' }, { ok: false, code: 'DISK_FULL' }]) {
      const s = await open(magnetA, lookingFor);
      await s.startNow();
      check('Start now adds it', s.adds.length === 1);
      if (link) {
        await s.share(link);
        await s.land();
      }
      if (link === LINK_B) {
        check('  and it stays busy under another screen', s.app.find('ResolveProgress')?.starting === true);
        await s.startNow();
        check('  and a second tap adds nothing', s.adds.length === 1, s.adds.length);
      }
      await s.added(res);
      await s.settle();
      const name = `${what}: ${res.ok ? 'added' : 'failed'}`;
      check(`${name}, the right screen is on top`, link ? s.linkOf() === link : s.nav.top.name === (res.ok ? '(tabs)' : 'add-torrent'), s.nav.state.routes);
      if (res.ok) check(`${name}, no finished screen is left`, s.left(magnetA.params.source), s.nav.state.routes);
      if (res.ok && link !== magnet('b')) check(`${name}, it says so`, s.told.some((m) => /^Added/.test(m)), s.told);
      if (!res.ok) check(`${name}, it says so ${link ? 'over the new link' : 'on its own screen'}`, link ? s.told.length === 1 && /^Couldn't/.test(s.told[0]) : s.told.length === 0, s.told);
      await s.app.unmount();
    }
  }
  console.log('Back on Add torrent');
  for (const [what, link] of [['the same magnet under another name', `maglev://add-torrent?magnet=${encodeURIComponent(magnet('a'))}`], ['a link to the empty screen', 'maglev://add-torrent']]) {
    const s = await open(magnetA, engine);
    await s.share(link);
    await s.back();
    await s.settle();
    check(`${what} just before does not hold the screen open`, s.nav.top.name === 'browser', s.nav.state.routes);
    await s.app.unmount();
  }
  console.log(failed ? `${failed} failed` : 'All good');
  process.exit(failed ? 1 : 0);
})();
