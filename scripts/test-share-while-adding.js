#!/usr/bin/env node
// A link handed over while an add screen is still finishing the one before it is never lost. The screens are the app's
// own, drawn for real; the stack they sit in is run by the router's own StackRouter, and like the router it takes what
// it is asked in order, a moment later. In that moment a screen that closes would take the new link with it.
// What it can't show: how Android orders the hand-off and the timers of a paused app.
process.removeAllListeners('warning');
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

const NAMES = ['(tabs)', 'add-download', 'add-torrent', 'add-links', 'choose-videos', 'download-options', 'download/[id]', 'torrent/[id]'];

/** The stack: Transfers with `first` over it. What is asked of it waits in `queue` until `land()`, like the router's own. */
function makeStack(first) {
  const stack = StackRouter({});
  const options = { routeNames: NAMES, routeGetIdList: {} };
  const nav = {
    queue: [], watchers: new Set(),
    state: { key: 'root', type: 'stack', stale: false, index: 1, routeNames: NAMES, routeKeySeq: 9, routes: [{ key: 'home', name: '(tabs)' }, { key: 'first', ...first }] },
    ask(action) { nav.queue.push(action); },
    land() {
      for (const action of nav.queue.splice(0)) nav.state = stack.getStateForAction(nav.state, action, options).state ?? nav.state;
      nav.watchers.forEach((fn) => fn());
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
async function open(first, engine) {
  const nav = makeStack(first);
  let app;
  const here = {};
  const router = {
    push: (to) => nav.ask({ type: 'PUSH', payload: parse(to) }), navigate: (to) => nav.ask({ type: 'NAVIGATE', payload: { ...parse(to), pop: true } }),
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
    useIsFocused: () => nav.top.key === app.React.useContext(here.Route).key,
    useFocusEffect: (effect) => app.React.useEffect(() => effect(), [effect]),
  };
  const expoRouter = new Proxy(known, { get: (t, k) => (k in t ? t[k] : /^[A-Z]/.test(String(k)) ? app.primitive(k) : () => undefined), has: () => true });
  const adds = [];
  const add = (...args) => new Promise((done) => adds.push({ args, done }));
  app = createApp({
    stubs: { 'expo-router': expoRouter, 'components/add/SaveToCard': { SaveToCard: () => null, SaveBlockedBanner: () => null } },
    engine: { getFreeSpace: async () => ({ ok: true, known: true, freeBytes: 9e11, totalBytes: 1e12 }), addDownload: add, addTorrent: add, linkQueueStart: add, videoQueueStart: add, ...engine },
  });
  const { createElement: h, createContext, useSyncExternalStore } = app.React;
  here.Route = createContext(null);
  const Home = () => 'Transfers';
  const Stack = () => {
    const { routes, index } = useSyncExternalStore((fn) => { nav.watchers.add(fn); return () => nav.watchers.delete(fn); }, () => nav.state);
    return routes.slice(0, index + 1).map((route) => h(here.Route.Provider, { key: route.key, value: route }, h(route.name === '(tabs)' ? Home : screen(route.name))));
  };
  const screen = (name) => (/\[id\]/.test(name) ? Home : app.use(`app/${name}`).default);
  const { settingsStore } = app.use('modules/maglev-engine/src/MaglevSettingsStore');
  settingsStore.getSettings().onboarded = true;
  await app.mount(h(Stack));
  await app.run(() => wait(30));
  const { redirectSystemPath } = app.use('app/+native-intent');
  return {
    app, nav, adds, router,
    /** Another app hands a link over: the router asks the app where it goes and queues the way there. */
    share: (link) => router.navigate(redirectSystemPath({ path: link, initial: false })),
    /** The engine answers the add. The screen hears it now, the stack moves after that. */
    async added(res = { ok: true, id: 'dl_1' }) { await app.run(async () => { adds.shift()?.done(res); await wait(30); }); },
    async land() { await app.run(async () => { nav.land(); await wait(30); }); },
    /** Everything both of them still had in mind has happened. */
    async settle() { for (let i = 0; i < 14; i++) await app.run(async () => { nav.land(); await wait(100); }); },
    start: () => app.run(async () => { void app.find('MorphButton')?.onPress(); await wait(30); }),
    linkOf: () => madeFor(nav.top),
  };
}

const GB = 1024 ** 3;
const FILE = { ok: true, name: 'one.zip', size: GB, resumable: true, contentType: 'application/zip' };
const film = (url) => JSON.stringify({
  id: 'x', title: 'Film', webpage_url: url, extractor_key: 'Youtube', duration: 60,
  formats: [{ format_id: '18', url: 'https://cdn.test/v.mp4', ext: 'mp4', vcodec: 'avc1.42001E', acodec: 'mp4a.40.2', height: 360, width: 640, protocol: 'https', filesize: GB }],
});
const master = (url) => ({ ok: true, kind: 'hls', live: false, title: null, url, durationSec: 60, audioTracks: [], variants: [{ id: 'v0', bandwidth: 1e6, width: 640, height: 360, audio: 'muxed', codecs: null, estBytes: 1e6, url }] });
const read = async (url) => ({ ok: true, json: film(url), readAt: Date.now() });
const magnet = (c) => `magnet:?xt=urn:btih:${c.repeat(40)}&dn=${c}`;
const files = async (source) => ({ ok: true, infoHash: /btih:(\w{40})/.exec(source)[1], name: 'Film', totalBytes: GB, files: [{ index: 0, path: 'Film.mkv', name: 'Film.mkv', size: GB }] });
const engine = {
  probeUrl: async (url) => ({ ...FILE, urlDisplay: url }), probeStream: async (url) => master(url), downloadConflict: async () => ({ ok: true, conflict: null, plan: 'p' }),
  linkShareTake: async (id) => ({ ok: true, text: `https://files.test/${id[0]}1.zip https://files.test/${id[0]}2.zip` }),
  videoSitesResolvePlaylist: async () => ({ ok: true, json: JSON.stringify({ title: 'List', entries: [1, 2].map((n) => ({ id: `v${n}`, title: `Video ${n}`, url: `https://www.youtube.com/watch?v=aqz-KE-bpK${n}` })) }) }),
  videoSitesPeek: async () => null, videoSitesResolve: read, videoSitesOptions: read, resolveMetadata: files,
};

const LINK_A = 'https://files.test/one.zip';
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
/** The page an add ends on, where it isn't Transfers. */
const ENDS_ON = { 'add-torrent': 'torrent/[id]', 'choose-videos': 'choose-videos' };
const madeFor = (route) => route.params?.url ?? route.params?.source ?? route.params?.file ?? null;

module.exports = { open, engine, FIRST, LINK_A, LINK_B, magnet };
if (require.main === module) (async () => {
  for (const [what, first] of Object.entries(FIRST)) {
    const torrent = first.name === 'add-torrent';
    const own = madeFor(first);
    const end = ENDS_ON[first.name] ?? '(tabs)';
    // The link that lands on the same screen, and one that opens another screen over it.
    const same = { 'add-torrent': magnet('b'), 'add-download': LINK_B, 'add-links': `maglev://add-links?file=${'b'.repeat(32)}` }[first.name] ?? null;
    const other = torrent ? LINK_B : magnet('b');
    console.log(what);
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
        s.share(link);
        if (landsFirst) await s.land();
        await s.added();
        await s.settle();
        check(`${link === same ? 'a link for the same screen' : 'a link for another screen'}, ${when}, is on screen`, s.linkOf() === (link.startsWith('maglev:') ? link.split('=')[1] : link), s.nav.state.routes.map((r) => [r.name, r.params]));
        check('  and the finished screen is not left under it', !s.nav.state.routes.some((r) => madeFor(r) === own));
        if (link === same) {
          await s.start();
          check('  and Start works for it', s.adds.length === 1);
          await s.added({ ok: true, id: 'dl_2' });
          await s.settle();
          check('  and then the screen goes away', s.nav.top.name === end, s.nav.state.routes);
        }
        await s.app.unmount();
      }
    }
    if (!same) continue;
    const s = await open(first, engine);
    await s.start();
    s.share(first.name === 'add-links' ? `maglev://add-links?file=${own}` : own);
    await s.added();
    await s.settle();
    check('the same link shared again just before the screen closes does not hold it open', s.nav.top.name === end, s.nav.state.routes);
    await s.app.unmount();
  }
  console.log(failed ? `${failed} failed` : 'All good');
  process.exit(failed ? 1 : 0);
})();
