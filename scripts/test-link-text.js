#!/usr/bin/env node
// Links that hold raw spaces: what is one link and what is words (linkText.fixture.json, which LinkTextTest runs in Kotlin
// too), and that every way in uses that rule. Such a link often holds an access key, so none may reach a search engine.
// Needs Node 22.18+ (runs the TypeScript source directly via type stripping).

process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const SHARE_KT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/share';

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra === undefined ? '' : ` (${JSON.stringify(extra)})`}`);
  }
}

/** Runs a file whose imports have no extension, with `stubs` for the ones that need the app around them. */
function load(file, stubs) {
  const ts = require('typescript');
  const out = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', out)((id) => {
    if (id in stubs) return stubs[id];
    const at = path.resolve(root, path.dirname(file), id);
    return require(at.endsWith('.ts') ? at : `${at}.ts`);
  }, mod, mod.exports);
  return mod.exports;
}

async function main() {
  const lt = await import('../modules/maglev-engine/src/linkText.ts');
  const fixture = JSON.parse(read('modules/maglev-engine/src/linkText.fixture.json'));
  const SIGNED = fixture.join[0].text;
  const SIGNED_OUT = fixture.join[0].out;

  {
    const access = (native, Version = 30) => {
      const Platform = { OS: 'android', Version };
      return load('modules/maglev-engine/src/MaglevAllFiles.ts', {
        'expo-modules-core': { Platform, requireOptionalNativeModule: () => native },
        'react-native': { Platform },
      }).allFilesState;
    };
    let answer;
    const readState = access({ allFilesState: () => answer });
    check('an empty Android access reply keeps the gate closed', readState() === 'off');
    answer = 'on';
    check('the next successful permission read opens the gate', readState() === 'on');
    answer = 'unavailable';
    check('a confirmed unavailable reply lets the app proceed', readState() === 'unavailable');
    const failure = { allFilesState: () => { throw Error('temporarily unavailable'); } };
    check('a transient read failure holds Android 11 and later', access(failure)() === 'off');
    check('Android 10 does not need the grant', access(failure, 29)() === 'unavailable');
    check('missing native engine still reaches its startup error', access(null)() === 'unavailable');
  }

  console.log('the rule');
  for (const v of fixture.join) {
    check(`join: ${v.label}`, lt.joinLinks(v.text) === v.out, lt.joinLinks(v.text));
    check(`join twice: ${v.label}`, lt.joinLinks(v.out) === v.out, lt.joinLinks(v.out));
  }
  for (const v of fixture.typed) check(`typed: ${v.label}`, lt.typedLink(v.text) === v.out, lt.typedLink(v.text));
  for (const v of fixture.app) check(`from an app: ${v.label}`, lt.linkFromApp(v.text) === v.out, lt.linkFromApp(v.text));
  for (const v of fixture.attachment) {
    const got = lt.linkAttachment(v.url);
    check(`attachment: ${v.label}`, (got !== null) === v.file && (got?.name ?? null) === v.name, got);
  }
  for (const v of fixture.expired) check(`expired: ${v.label}`, lt.isExpiredLink(v.url, fixture.now) === v.expired);

  console.log('a link that travels through a route');
  // expo-router reads the query (one decode) and useLocalSearchParams decodes the value again, so a link with an escape in
  // it changed on the way: %2B in a signature became +, %20 a space. The route itself holds the link as it was sent. This
  // runs the installed router, so an update that changes either half shows here.
  {
    const lib = (p) => require(path.join(root, 'node_modules', p));
    const React = lib('react');
    const { renderToString } = lib('react-dom/server');
    const { getStateFromPath } = lib('expo-router/build/fork/getStateFromPath.js');
    const { resolveHref } = lib('expo-router/build/link/href.js');
    const { LocalRouteParamsContext } = lib('expo-router/build/Route.js');
    const { useLocalSearchParams } = lib('expo-router/build/hooks/useLocalSearchParams.js');
    const { useRoute } = lib('expo-router/build/react-navigation/core/useRoute.js');
    const { NavigationRouteContext } = lib('expo-router/build/react-navigation/core/NavigationProvider.js');
    const { useLinkParams } = load('utils/useLinkParams.ts', { 'expo-router': { useRoute } });
    const through = (href) => {
      const route = getStateFromPath(resolveHref(href), { screens: { browser: 'browser' } }).routes[0];
      const got = { route };
      const Screen = () => {
        got.local = useLocalSearchParams().url;
        got.params = useLinkParams();
        got.link = got.params.url;
        return null;
      };
      const h = React.createElement;
      renderToString(h(NavigationRouteContext.Provider, { value: route }, h(LocalRouteParamsContext.Provider, { value: route.params }, h(Screen))));
      return got;
    };
    for (const url of [SIGNED_OUT, 'https://x.test/a%20b?sig=ab%2Bc%3D&n=100%25', 'magnet:?xt=urn:btih:abc&dn=A%26B&tr=https%3A%2F%2Ft.test%2Fa%3Fkey%3D1%262']) {
      const pushed = through({ pathname: '/browser', params: { url } });
      const linked = through(`/browser?url=${encodeURIComponent(url)}`);
      check(`useLinkParams keeps ${url.slice(0, 40)}`, pushed.link === url && linked.link === url, pushed.link);
      check(`useLocalSearchParams would change ${url.slice(0, 40)}`, pushed.local !== url);
    }
    // The router gives a list for a parameter that is there twice, and every screen that reads one expects text.
    const twice = through('/browser?url=https%3A%2F%2Fa.test%2F1.zip&url=https%3A%2F%2Fa.test%2F2.zip&private=1&foundOn=a&foundOn=b');
    check('the router gives a list for a repeated parameter', Array.isArray(twice.route.params.url) && Array.isArray(twice.route.params.foundOn));
    check('useLinkParams leaves a repeated parameter out and keeps the rest', JSON.stringify(twice.params) === '{"private":"1"}', twice.params);
    const once = through('/browser?url=x&open=5');
    check('it hands over the same object when there is nothing to leave out, so a screen sees no change', once.params === once.route.params);
    check('no parameters at all are none', JSON.stringify(through('/browser').params) === '{}');
  }
  for (const f of ['app/browser.tsx', 'app/add-download.tsx', 'app/add-torrent.tsx', 'app/download-options.tsx', 'app/choose-videos.tsx']) {
    check(`${f} reads its link with useLinkParams`, /useLinkParams</.test(read(f)) && !/useLocalSearchParams/.test(read(f)));
  }

  console.log('handed over while the access to all files is off');
  {
    let access = 'off';
    let onboarded = true;
    let room = true;
    let stored = 'https://x.test/waiting.zip';
    const held = [];
    const { redirectSystemPath } = load('app/+native-intent.tsx', {
      '../utils/shareHandoff': { isRepickHandoff: () => false, takeStartLink: () => stored, holdLink: (...args) => { held.push(args); return true; } },
      '../modules/maglev-engine/src/MaglevAllFiles': { allFilesState: () => access },
      '../modules/maglev-engine/src/MaglevSettingsStore': { settingsStore: { getSettings: () => ({ onboarded }) } },
      '../components/tabs/tabPrefs': { visibleTabs: () => [] },
      '../components/tabs/tabPrefsStore': { getTabPrefs: () => ({}) },
    });
    const go = (p, initial) => redirectSystemPath({ path: p, initial });
    check('a start leaves the waiting link in the store', go('maglev://', true) !== '/add-download?url=https%3A%2F%2Fx.test%2Fwaiting.zip&from=share' && held.length === 0);
    check('a start on a page keeps that page for later', go('maglev://torrent/dl_1a', true) === '/download/dl_1a' && held.length === 0);
    check('a link that arrives while the question is up waits in the store', go('maglev://add-torrent?source=abc', false) === null && JSON.stringify(held.pop()) === '["maglev://add-torrent?source=abc"]');
    const hours = (n) => Date.now() - n * 3600_000;
    check('the link of an update notice is not followed again later', go(`maglev://settings/updates?at=${hours(1)}`, true) === '/' && go(`maglev://settings/updates?at=${Date.now()}`, true).startsWith('/settings/updates') && held.length === 0);
    [access, stored] = ['on', null];
    check('nor once the access is there', go(`maglev://settings/updates?at=${hours(1)}`, true) === '/' && go(`maglev://settings/updates?at=${Date.now()}`, true).startsWith('/settings/updates'));
    [access, stored] = ['off', 'https://x.test/waiting.zip'];
    check('the page of updates still opens', go('maglev://settings/updates', false) === '/settings/updates' && go('maglev://settings/updates', true) === '/settings/updates' && held.length === 0);
    onboarded = false;
    check('a link that started setup waits for its end', go('maglev://add-torrent?source=abc', true) === '/' && JSON.stringify(held.pop()) === '["maglev://add-torrent?source=abc"]');
    check('a plain start of setup holds nothing', go('maglev://', true) !== null && go('', true) !== null && held.length === 0);
    onboarded = true;
    access = 'on';
    check('with the access the waiting link opens', go('maglev://', true).startsWith('/add-download?url=https%3A%2F%2Fx.test%2Fwaiting.zip'));
  }

  console.log('everything that waited arrives, one page at a time');
  {
    const queue = ['maglev://from/tile', 'magnet:?xt=urn:btih:abc', 'maglev-internal-repick:queue', 'https://x.test/b.zip'];
    const map = { 'maglev-internal-repick:queue': '/add-torrent?repick=queue' };
    const { nextHeldRoute } = load('components/ShareHandoff.tsx', {
      react: { useEffect() {} },
      'react-native': {},
      'expo-router': {},
      '../context/EngineContext': {},
      '../modules/maglev-engine/src/MaglevQuickShare': {},
      '../utils/browserUrl': { appPath: (r) => r },
      '../app/+native-intent': { redirectSystemPath: ({ path: p }) => (p.startsWith('maglev://from') ? '/' : `/page?${p}`) },
      '../utils/shareHandoff': { isRepickHandoff: (l) => l.startsWith('/add-torrent?repick='), takeHeldLink: () => { const l = queue.shift() ?? null; return map[l] ?? l; } },
    });
    const got = [nextHeldRoute(), nextHeldRoute(), nextHeldRoute(), nextHeldRoute()];
    check('each in the order it was handed over, and a tap with no page of its own is passed by', JSON.stringify(got) === JSON.stringify(['/page?magnet:?xt=urn:btih:abc', '/add-torrent?repick=queue', '/page?https://x.test/b.zip', null]), got);
    const home = read('app/(tabs)/index.tsx');
    check('Transfers opens the next one each time it is back in front, after the files shared together', /takeNextShared\(\);[\s\S]{0,200}return;[\s\S]{0,200}if \(!ready\) return;\s+const held = nextHeldRoute\(\);\s+if \(held\) router\.push\(held\);/.test(home));
  }
  {
    let now = 'off';
    let kept = 0;
    const { readAllFilesAccess } = load('utils/allFilesAccess.ts', {
      react: {},
      'react-native': {},
      '../modules/maglev-engine/src/MaglevAllFiles': { allFilesState: () => now },
      '../modules/maglev-engine/src/MaglevQuickShare': { keepPendingShare: () => { kept++; } },
    });
    readAllFilesAccess();
    check('finding the access off takes a link still waiting out of its time limit', kept === 1);
    now = 'on';
    readAllFilesAccess();
    check('with the access the link keeps its limit', kept === 1);
  }

  {
    const { allFilesAccessCopy } = await import('../constants/copy.ts');
    const { relinkOutcome } = load('components/transfers/relink.ts', {
      '../../constants/copy': { RELINK: {}, allFilesAccessCopy },
      '../../utils/blocks/reasons': {},
      '../../utils/downloadCopy': {},
    });
    const got = relinkOutcome({ ok: false, code: 'ALL_FILES_ACCESS_OFF' }, 'paused');
    check('a new link refused for want of the access says so', got.message === `${allFilesAccessCopy.held}.`, got);
  }

  console.log('handed over by another app');
  {
    const { redirectSystemPath } = load('app/+native-intent.tsx', {
      '../utils/shareHandoff': { isRepickHandoff: () => false, takeStartLink: () => null },
      '../modules/maglev-engine/src/MaglevAllFiles': { allFilesState: () => 'on' },
      '../modules/maglev-engine/src/MaglevSettingsStore': { settingsStore: { getSettings: () => ({ onboarded: true }) } },
      '../components/tabs/tabPrefs': { visibleTabs: () => [] },
      '../components/tabs/tabPrefsStore': { getTabPrefs: () => ({}) },
    });
    const go = (p) => redirectSystemPath({ path: p, initial: false });
    // The router's own way from an address to a screen's parameters: what redirectSystemPath returns goes through
    // extractExpoPathFromURL, which decodes twice whatever still has a scheme in front.
    const lib = (p) => require(path.join(root, 'node_modules', p));
    const Module = require('module');
    const realLoad = Module._load;
    // expo-linking needs the app around it. The one function used here only unwraps the address of a development launcher.
    Module._load = function (id, ...rest) { return id === 'expo-linking' ? { unwrapDevLaunchURL: (u) => u } : realLoad.call(this, id, ...rest); };
    const { extractExpoPathFromURL } = lib('expo-router/build/fork/extractPathFromURL.js');
    const { getStateFromPath } = lib('expo-router/build/fork/getStateFromPath.js');
    const arrives = (address) => {
      const screens = Object.fromEntries(['add-download', 'add-torrent', 'download-options', 'choose-videos', 'search'].map((n) => [n, n]));
      const sent = extractExpoPathFromURL([], go(address));
      const route = getStateFromPath(sent.startsWith('/') ? sent : `/${sent}`, { screens })?.routes[0];
      return { name: route?.name, params: { ...route?.params } };
    };
    const only = (address, name, params) => {
      const got = arrives(address);
      check(`${JSON.stringify(address.slice(0, 60))} arrives as it should`, got.name === name && JSON.stringify(got.params) === JSON.stringify(params), got);
    };
    const kept = ['https://x.test/v?id=1&sig=ab%2Bc%3D&k=2', 'https://www.youtube.com/watch?v=abc&list=PL1&index=3', SIGNED_OUT, 'https://x.test/a%20b?q=100%25#part'];
    for (const link of kept) for (const screen of ['download-options', 'choose-videos', 'add-download']) only(`maglev://${screen}?url=${encodeURIComponent(link)}`, screen, { url: link });
    const magnet = 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=A%26B&tr=https%3A%2F%2Ft.test%2Fa%3Fkey%3D1';
    only(`maglev://add-torrent?source=${encodeURIComponent(magnet)}`, 'add-torrent', { source: magnet });
    // Parameters hidden inside a value stay inside it, so a web page can't claim to be a share, whatever scheme it uses.
    for (const scheme of ['maglev://', 'maglev:///', 'MAGLEV://', 'maglev://///', 'com.maglev://', '']) {
      only(`${scheme}add-download?url=http%3A%2F%2F192.168.1.1%2Fx%3Fa%3D1%26from%3Dshare`, 'add-download', { url: 'http://192.168.1.1/x?a=1&from=share' });
      only(`${scheme}add-download?url=https%3A%2F%2Fx.test%2Fa&from=share`, 'add-download', { url: 'https://x.test/a' });
    }
    // The page a video was found on is the browser's own word too, however the name is spelled.
    for (const name of ['foundOn', 'FOUNDON', 'found%4Fn', 'found\tOn']) only(`maglev://add-download?url=https%3A%2F%2Fx.test%2Fa&${name}=https%3A%2F%2Fknown.test%2F`, 'add-download', { url: 'https://x.test/a' });
    only('maglev://add-download?url=http%3A%2F%2Fx.test%2F%3Ffrom%3Da%26foundOn%3Db', 'add-download', { url: 'http://x.test/?from=a&foundOn=b' });
    only('maglev://add-torrent?source=abc%26repick%3Dqueue', 'add-torrent', { source: 'abc&repick=queue' });
    only('maglev://download-options?url=abc%26signInTicket%3Dx', 'download-options', { url: 'abc&signInTicket=x' });
    // However an address is spelled, the route is cleaned first and every rule then reads that one route. A web page can send
    // any of these, so the browser must get its link as a tapped link, with nothing else the address asked for.
    const urlIn = (route) => new URL(route, 'file:').searchParams.get('url');
    const LOCAL = 'http://192.168.1.1/';
    const asked = `url=${encodeURIComponent(LOCAL)}&relink=dl_1&open=5`;
    for (const name of ['browser', 'browse']) {
      for (const at of ['maglev://', 'maglev:', 'maglev:///', 'maglev://///', 'MAGLEV://', 'com.maglev://', '/', '//', '\\', 'maglev://\\', 'maglev://(tabs)/', 'maglev://(tabs)//', 'maglev:/\t/']) {
        for (const end of ['', '/', '//', '\\', '\n']) {
          const got = go(`${at}${name}${end}?${asked}`);
          check(`${JSON.stringify(`${at}${name}${end}`)} opens as a tapped link`, /^\/browser\?url=http%3A%2F%2F192\.168\.1\.1%2F&source=link&open=\d+$/.test(got) && !/open=5$/.test(got), got);
        }
      }
      for (const dots of ['./', 'x/../', '%2e/', 'x/%2E%2e/', 'x/.%2e/', 'x\\..\\', '.\t./']) {
        check(`${JSON.stringify(`maglev://${dots}${name}`)} is refused`, go(`maglev://${dots}${name}?${asked}`) === '/', go(`maglev://${dots}${name}?${asked}`));
      }
      check(`a line break inside ${name} is dropped`, /&source=link&/.test(go(`maglev://${name.slice(0, 4)}\t${name.slice(4)}?${asked}`)) && /&source=link&/.test(go(`maglev://${name.slice(0, 2)}\r\n${name.slice(2)}?${asked}`)));
    }
    only('maglev://add-download?url=https%3A%2F%2Fx.test%2Fa&fr\tom=share', 'add-download', { url: 'https://x.test/a' });
    only('maglev://add-download?url=https%3A%2F%2Fx.test%2Fa&f\r\nrom=share', 'add-download', { url: 'https://x.test/a' });
    only('maglev://add-download?url=https%3A%2F%2Fx.test%2Fa&sign\tInFor=x&SIGNinRead=1', 'add-download', { url: 'https://x.test/a' });
    only('maglev://add-torrent?source=abc&re\tpick=queue', 'add-torrent', { source: 'abc' });
    only('maglev://x/y/../../add-download?url=https%3A%2F%2Fx.test%2Fa', undefined, {});
    for (const at of ['add-links', 'add-links/', 'add-links//', '/add-links', 'add-\tlinks']) {
      check(`${JSON.stringify(at)} takes only a plain id`, go(`maglev://${at}?file=ab12_-X`) === '/add-links?file=ab12_-X' && go(`maglev://${at}?x=1&file=ab12`) === '/add-links?file=ab12' && go(`maglev://${at}?file=a/b`) === '/' && go(`maglev://${at}?file=..%2Fx`) === '/' && go(`maglev://${at}?f%69le=..%2Fx`) === '/', go(`maglev://${at}?file=..%2Fx`));
    }
    check('slashes and dots inside a value are left alone', urlIn(go(`maglev://add-download?url=${encodeURIComponent('https://x.test/a/../b//c')}`)) === 'https://x.test/a/../b//c' && go('maglev://add-download?url=https://x.test/a/../b//c') === '/add-download?url=https://x.test/a/../b//c');
    check('a .torrent path with no scheme is still that file', go('/storage/emulated/0/Download/my file.torrent') === '/add-torrent?source=file%3A%2F%2F%2Fstorage%2Femulated%2F0%2FDownload%2Fmy%20file.torrent&from=share', go('/storage/emulated/0/Download/my file.torrent'));
    check('a magnet inside a route is still that magnet', go('/magnet:?xt=urn:btih:abc&tr=http://t.test//a').startsWith('/add-torrent?source=magnet%3A%3Fxt') && go('maglev://torrent/dl_1a') === '/download/dl_1a' && go('maglev://from/tile') === '/');
    check('a route with no query starts with a slash', go('maglev://settings/updates') === '/settings/updates' && go('maglev://free-space') === '/free-space');
    const url = (route) => new URL(route, 'file:').searchParams.get('url');
    check('a link with a raw space opens Add a link whole', go(SIGNED).startsWith('/add-download?') && url(go(SIGNED)) === SIGNED_OUT, go(SIGNED));
    check('a link with no space is not touched', url(go(SIGNED_OUT)) === SIGNED_OUT);
    check('a .torrent link with a raw space opens Add torrent', go('https://x.test/my file.torrent') === '/add-torrent?source=https%3A%2F%2Fx.test%2Fmy%2520file.torrent&from=share', go('https://x.test/my file.torrent'));
    for (const sent of [SIGNED, SIGNED_OUT]) {
      const route = go(`maglev://browser?url=${encodeURIComponent(sent)}`);
      check('the browser route opens the link whole', route.startsWith('/browser?') && url(route) === SIGNED_OUT, route);
    }
    const quote = "https://x.test/it's.zip?a=%27";
    check('the browser route does not touch a quote', url(go(`maglev://browser?url=${encodeURIComponent(quote)}`)) === quote);
    const card = read(`${SHARE_KT}/QuickShareActivity.kt`);
    check('the card reads the whole address of an Open with and of a VIEW', /WEB_LINK\.matches\(it\)\) it else LinkText\.fromApp\(it\)/.test(card) && /ACTION_VIEW -> out \+= i\.dataString\?\.let \{ LinkText\.fromApp\(it\) \?: it \}/.test(card));
    check('LinkTextTest runs this fixture', /linkText\.fixture\.json/.test(read('modules/maglev-engine/android/src/test/java/com/maglev/engine/share/LinkTextTest.kt')));
  }

  console.log('typed or pasted');
  {
    const { toBrowserUrl, searchUrlFor, SEARCH_TEMPLATES } = await import('../utils/browserUrl.ts');
    for (const v of fixture.typed) {
      const got = toBrowserUrl(v.text).url;
      // Nothing in the fixture is an address without a scheme, so what is not a link is a search.
      check(`address bar: ${v.label}`, got === (v.out ?? searchUrlFor(SEARCH_TEMPLATES.duckduckgo, v.text.trim())), got);
    }
    // An address typed without https:// may hold a second link in its path or query. It is still the first site's address.
    for (const own of [
      'web.archive.org/web/2024/https://example.org/?p=1', 'web.archive.org/web/2024/https://example.org/page#part',
      'translate.google.com/translate?sl=ja&u=https://a.test/x?id=1', 'x.test/go?to=https://me:secret@a.test/',
    ]) check(`address bar: ${own} keeps its site`, toBrowserUrl(own).url === `https://${own}`, toBrowserUrl(own).url);
    check('address bar: a numeric address keeps its site', toBrowserUrl('192.168.1.5:8080/proxy?url=https://a.test/x?id=1').url === 'http://192.168.1.5:8080/proxy?url=https://a.test/x?id=1');
    // The copied row shows and picks what toBrowserUrl opens, so a link with words after it names the link alone.
    check('the copied row shows the link it opens', /sub: t\.kind === 'url' && !isSearch && \/\\s\/\.test\(clip\) \? t\.url : clip/.test(read('components/browser/HistorySuggestions.tsx')));

    const link = await import('../modules/maglev-engine/src/downloadLink.ts');
    for (const [text, out] of [
      [SIGNED, SIGNED_OUT],
      [`Get it here: ${SIGNED} thanks`, SIGNED_OUT],
      ['https://gofile.io/d/AbC123 Show.S01E01.mkv', 'https://gofile.io/d/AbC123'],
      ['https://me:my pass@x.test/a.zip', 'https://me:my'],
      ['Server: https://nas.example.org:8443, login admin@corp.example', 'https://nas.example.org:8443'],
      ['https://x.test/watch?v=abc (use &t=30 to skip)', 'https://x.test/watch?v=abc'],
      ["https://x.test/a?d=attachment;filename*=UTF-8''App.apk&k=1", 'https://x.test/a?d=attachment;filename*=UTF-8%27%27App.apk&k=1'],
      ['https://x.test/a.zip and the notes.pdf', 'https://x.test/a.zip'],
    ]) {
      const got = link.normalizeIncoming(text);
      check(`Add a link takes ${text.slice(0, 44)}`, got === out && link.isDownloadLink(got), got);
    }
    const { isAddableLink } = await import('../utils/addableLink.ts');
    check('Paste link and the copied-link offer take a link with raw spaces', isAddableLink(SIGNED) && !isAddableLink('https://gofile.io/d/AbC123 Show.S01E01.mkv'));
    check('words after a page are still not one link', !isAddableLink('https://x.test/story great read') && !isAddableLink('https://example.org is this site down'));
    const { recognisedLink } = await import('../utils/linkRecognised.ts');
    check('the field says what it recognised', recognisedLink(SIGNED) !== null && recognisedLink(SIGNED) === recognisedLink(SIGNED_OUT) && recognisedLink('https://example.org is this site down') === null);
    check('the add screen for links and torrents joins what it is given', /const input = fromFile \? raw\.trim\(\) : joinLinks\(raw\)\.trim\(\)/.test(read('app/add-torrent.tsx')));
  }

  console.log('the site of a link');
  {
    // Joining may add to a link, but never decide which site it goes to: that is always the one the plain reader finds,
    // which ends a link at the first space, quote or angle bracket.
    const { normalizeIncoming, extractHttpUrl } = await import('../modules/maglev-engine/src/downloadLink.ts');
    const { classifyShare } = await import('../modules/maglev-engine/src/shareClassify.ts');
    const { extractLinks } = await import('../utils/linkBatch.ts');
    const { toBrowserUrl } = await import('../utils/browserUrl.ts');
    const PLAIN = /https?:\/\/[^\s"'<>]+/gi;
    const bare = (name) => lt.trimEnding(lt.trimUnseen(name));
    const site = (url) => bare(bare(/^https?:\/\/([^/?#]*)/i.exec(url)?.[1] ?? '')).toLowerCase();
    const sites = (text) => (text.match(PLAIN) ?? []).map(site);
    const wrong = (text) => {
      const all = sites(text);
      const bad = [];
      const same = (who, url) => { if (url !== null && site(url) !== all[0]) bad.push([who, url]); };
      const known = (who, url) => { if (url !== null && !all.includes(site(url))) bad.push([who, url]); };
      const joined = lt.joinLinks(text);
      if (all.length > 0) {
        same('joinLinks', joined.match(PLAIN)[0]);
        same('extractHttpUrl', extractHttpUrl(text));
        if (extractHttpUrl(text) !== null && !/^\s*magnet:/i.test(text)) same('normalizeIncoming', normalizeIncoming(text));
      }
      for (const url of joined.match(PLAIN) ?? []) known('joinLinks', url);
      same('linkFromApp', lt.linkFromApp(text));
      known('typedLink', lt.typedLink(text));
      const typed = toBrowserUrl(text);
      if (/\s/.test(lt.trimUnseen(text)) && typed.kind === 'url' && !typed.url.startsWith('https://html.duckduckgo.com/')) known('toBrowserUrl', typed.url);
      // Without a space, text that starts with a site's name is that site's address, whatever stands after it.
      const own = /^((?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d{1,5})?)[/?#]\S*$/i.exec(lt.trimUnseen(text));
      if (own && site(typed.url) !== own[1].toLowerCase()) bad.push(['toBrowserUrl', typed.url]);
      const shared = classifyShare(text, null);
      // A share ends a torrent link at its ".torrent", also inside a site's name.
      const torrents = all.map((a) => /^.*\.torrent/.exec(a)?.[0]);
      if (shared.kind !== 'magnet' && /^https?:/i.test(shared.source ?? '') && !torrents.includes(site(shared.source))) known('classifyShare', shared.source);
      for (const l of extractLinks(text)) if (/^https?:/i.test(l.url)) known('extractLinks', l.url);
      return bad;
    };
    const rows = [...fixture.join, ...fixture.typed, ...fixture.app].map((v) => v.text);
    const off = rows.map((t) => [t, wrong(t)]).filter(([, bad]) => bad.length > 0);
    check(`all ${rows.length} rows keep their site`, off.length === 0, off.slice(0, 5));
    // Hostile text: pieces that end a site, hide one or look like more of a link, in any order. The same every run.
    const PIECES = ['https://a.test', 'https://a.test/x?d=attachment; filename=', 'http://b.test/y', 'https://nas.test:8443', 'https://me:my', 'https://u:p@c.test/', 'https://[2001:db8::1]', 'HTTPS://d.test/f.torrent',
      '@evil.test/', '@', 'me@evil.test', 'evil.test/x', '//evil.test', '\\', '/', '?', '?a=1', '&', '&b=2', '=', ';', '; c=', '%', '%2', '%3B', '5@', 'k=v', '"', '="', "'", '<', '>', '(', ')', '#', ',', '.', ':',
      'attachment', 'filename=', "*=UTF-8''", 'App.apk', '.torrent', 'word', 'magnet:', ' ', ' ', ' ', ' ', '\n', '\n', '\r\n', '\t', '\xa0', String.fromCodePoint(0x3000), String.fromCodePoint(0x200e)];
    let seed = 1137;
    const next = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
    const caught = [];
    let joins = 0;
    for (let i = 0; i < 40000; i++) {
      let text = next(3) ? PIECES[next(8)] : '';
      for (let k = 3 + next(9); k > 0; k--) text += PIECES[next(PIECES.length)];
      if (lt.joinLinks(text) !== text) joins++;
      const bad = wrong(text);
      if (bad.length > 0) caught.push([text, bad[0]]);
    }
    check('40,000 hostile texts keep their site', caught.length === 0, caught.slice(0, 5));
    check('the hostile texts do join links', joins > 500, joins);
  }

  console.log('long text');
  {
    // Another app can share any text. Work that grows with the square of its length would hold the app for seconds.
    const { normalizeIncoming } = await import('../modules/maglev-engine/src/downloadLink.ts');
    const { classifyShare } = await import('../modules/maglev-engine/src/shareClassify.ts');
    const { extractLinks } = await import('../utils/linkBatch.ts');
    const { toBrowserUrl } = await import('../utils/browserUrl.ts');
    // The parsers are synchronous. Measure CPU work so other CI jobs cannot consume their 400 ms budget.
    // Node versions without threadCpuUsage use the process total, including helper threads.
    const usage = process.threadCpuUsage ?? process.cpuUsage;
    const n = 200000;
    const texts = {
      'closing brackets after a file name': `https://x.test/get?filename=a ${')'.repeat(n)}x`,
      'closing brackets after a link': `https://x.test/a${')'.repeat(n)}x`,
      'full stops and words': `https://x.test/a?b=c ${'.'.repeat(n)}x &d=e`,
      'spaces': `https://x.test/a?b=c${' '.repeat(n)}x &d=e`,
      'unseen marks': `a${String.fromCodePoint(0x200e).repeat(n)}b https://x.test/a`,
      'links with no space between': 'https://'.repeat(n / 8) + 'a',
      'torrent links with no space between': 'https://a.torrentx'.repeat(n / 16),
      'dots': `https://x.test/a?b= ${'a.'.repeat(n / 2)}`,
      'ampersands': `https://x.test/a?b=${'&a'.repeat(n / 2)} ${'&a'.repeat(n / 2)}`,
      'many wrapped lines': `https://x.test/a?b=${'\n&c='.repeat(n / 4)}`,
      'many links with a query': 'https://x.test/a?b=c two words '.repeat(n / 30),
      'a password that never ends': `https://me:my ${'pass '.repeat(n / 5)}`,
      'quotes': `https://x.test/a?b="${'c '.repeat(n / 2)}`,
    };
    for (const [name, text] of Object.entries(texts)) {
      const slow = [];
      for (const [who, read1] of Object.entries({ joinLinks: lt.joinLinks, typedLink: lt.typedLink, linkFromApp: lt.linkFromApp, linkAttachment: lt.linkAttachment, normalizeIncoming, classifyShare, extractLinks, toBrowserUrl })) {
        const from = usage();
        read1(text);
        const { user, system } = usage(from);
        const took = Math.round((user + system) / 1000);
        if (took > 400) slow.push(`${who} ${took} ms CPU`);
      }
      check(`${name}: 200 KB is read quickly`, slow.length === 0, slow);
    }
    const act = read(`${SHARE_KT}/QuickShareActivity.kt`);
    const part = (from, to) => act.slice(act.indexOf(from), act.indexOf(to));
    const reads = /LinkText\.|LinkFinder\.|wantsReview\(|ShareClassify\.classify|classifyHandOff\(\)/;
    check('the card reads a hand-off off the main thread', /worker\.execute \{[\s\S]*wantsReview\(text\)[\s\S]*classifyHandOff\(\)[\s\S]*ui\.post/.test(part('private fun readHandOff', 'private class HandOff'))
      && !reads.test(part('override fun onCreate', 'private fun readHandOff')) && !reads.test(part('private fun showCard', 'private fun textStream')));
  }

  console.log('a link that has run out');
  {
    const { probeErrorView } = await import('../utils/downloadCopy.ts');
    const { quickShareCopy } = await import('../constants/copy.ts');
    const old = 'https://x.test/a?Expires=1700000000&Signature=a';
    const good = 'https://x.test/a?Expires=4000000000&Signature=a';
    const view = (code, status, url, where = 'add') => probeErrorView(code, 'engine words', status, where, url);
    for (const [code, status] of [['LINK_REFUSED', 403], ['AUTH_REQUIRED', 401], ['HTTP_STATUS', 400], ['HTTP_STATUS', 410]]) {
      const v = view(code, status, old);
      check(`refused with ${status}, the link says it expired`, v.expired === true && v.title === quickShareCopy.linkExpired && v.body === quickShareCopy.linkExpiredBody && v.primary === 'pasteAnother', JSON.stringify(v));
      check(`refused with ${status} and still in time, it does not`, !view(code, status, good).expired && !view(code, status).expired);
    }
    // The phone's clock may be wrong, so the link's own date never beats what the server said or didn't say.
    for (const [code, status] of [['NETWORK', null], ['HTTP_STATUS', 503], ['HTTP_STATUS', 429], ['NOT_A_FILE', 200], ['BLOCKED', null]]) check(`${code} ${status} is not blamed on the link's date`, !view(code, status, old).expired);
    check('a browser sheet keeps its own words', !view('LINK_REFUSED', 403, old, 'file').expired);
    const add = read('app/add-download.tsx');
    check('Add a link passes the link, and looks for no video behind an expired one', /probeErrorView\(res\.code, res\.debugMessage, res\.httpStatus, 'add', input\)/.test(add) && /pageGuess = !cloudShare && !view\.expired &&/.test(add));
    const act = read(`${SHARE_KT}/QuickShareActivity.kt`);
    const adds = read(`${SHARE_KT}/QuickShareAdd.kt`);
    check('the card asks the date only after a refusal', /if \(refused\(probe\) && LinkText\.expired\(url, System\.currentTimeMillis\(\)\)\) Answer\.Expired/.test(adds));
    check('the card says so, with Paste another link', /info\.expired && e == null -> CardState\([\s\S]{0,240}LINK_EXPIRED_BODY[\s\S]{0,120}PASTE_ANOTHER[\s\S]{0,120}info\.plan == null/.test(act) && /QuickShareAdd\.Answer\.Expired ->/.test(act));
    // Add without asking has no card yet, so the add itself has to say why it stopped.
    const adding = adds.slice(adds.indexOf('    fun add('));
    const finish = act.slice(act.indexOf('    private fun finishAdd('), act.indexOf('    private fun toast('));
    const told = adding.indexOf('if (candidate?.expired == true) return Outcome(false, "CHECK_LINK", false, false, expired = true)');
    check('an add without a card tells an expired link apart', told > 0 && told < adding.indexOf('candidate.name.isNullOrBlank()'));
    check('its card then says Link expired too', /out\.code == "CHECK_LINK"[\s\S]*?if \(out\.expired\) info = QuickShareAdd\.Info\(null, null, null, null, expired = true\)\s+render\(\)/.test(finish));
  }

  if (failed) {
    console.error(`${failed} failed`);
    process.exit(1);
  }
  console.log('link text: all good');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
