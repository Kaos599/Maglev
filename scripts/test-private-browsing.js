#!/usr/bin/env node
// Private browsing: one browser setting that stops history and saved tabs, hides history suggestions, bypasses the page
// cache and wipes the cookies of the sites visited when the browser is left (without touching Search's cookies).
// Pure logic runs against the TypeScript sources (Node 22.18+); wiring is checked by reading the source.
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
}
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  // ---- pref ----
  const kvStub = new Map();
  globalThis.__kv = kvStub;
  const prefsSrc = read('utils/prefs/browser.ts');
  check('pref type declared', /privateBrowsing: boolean;/.test(prefsSrc));
  check('pref defaults to off', /privateBrowsing: false,/.test(prefsSrc));
  check('pref normalised strictly (only true turns it on)', /privateBrowsing: o\.privateBrowsing === true,/.test(prefsSrc));

  // ---- pure host logic ----
  const ph = require(path.join(root, 'utils/browser/privateHosts.ts'));
  check('hostOf strips scheme, port and path but keeps www', ph.hostOf('https://www.Example.com:8080/a?b#c') === 'www.example.com');
  check('hostOf keeps an IPv6 address whole, with its brackets', ph.hostOf('http://[FD00::12]:8080/admin') === '[fd00::12]' && ph.hostOf('https://u:p@[fd00::12]/') === '[fd00::12]' && ph.hostOf('[fd00::12]') === '[fd00::12]', ph.hostOf('http://[fd00::12]:8080/admin'));
  check('hostsToWipe skips IPv6 addresses', ph.hostsToWipe(['http://[fd00::12]/', 'http://[::ffff:10.0.0.1]/'], []).length === 0);
  check('hostOf ignores non-web addresses', ['about:blank', 'data:text/html,x', 'magnet:?xt=1', 'file:///a', ''].every((u) => ph.hostOf(u) === ''));
  check('hostsToWipe adds parent domains', same(ph.hostsToWipe(['https://a.b.example.com/x'], []).sort(), ['a.b.example.com', 'b.example.com', 'example.com']));
  check('hostsToWipe keeps the www host itself and its parent', same(ph.hostsToWipe(['https://www.site.com/'], []).sort(), ['site.com', 'www.site.com']));
  check('hostsToWipe never targets a bare public suffix', same(ph.hostsToWipe(['https://www.shop.co.uk/'], []).sort(), ['shop.co.uk', 'www.shop.co.uk']), ph.hostsToWipe(['https://www.shop.co.uk/'], []).join(','));
  check('hostsToWipe skips IPs and single labels', ph.hostsToWipe(['http://192.168.1.2/', 'http://localhost/'], []).length === 0);
  const toClear = ph.hostsToClear ?? (() => []);
  check('clearing one site covers its own host, also one without a name', same(toClear('http://10.0.2.2:8799/a', []), ['10.0.2.2']) && same(toClear('http://nas/', []), ['nas']) &&
    same([...toClear('https://www.site.com/x', [])].sort(), ['site.com', 'www.site.com']), JSON.stringify(toClear('http://10.0.2.2:8799/a', [])));
  check('clearing one site leaves a host of Search alone, also one without a name', toClear('http://192.168.1.2/', ['http://192.168.1.2:9117/api']).length === 0 && toClear('https://nyaa.si/', ['nyaa.si']).length === 0 &&
    toClear('about:blank', []).length === 0);
  check('clearing one site covers an IPv6 address, and leaves the one Search uses alone', same(toClear('http://[fd00::12]:8080/a', []), ['[fd00::12]']) && toClear('http://[fd00::12]:8080/a', ['http://[fd00::12]:9117/api']).length === 0, JSON.stringify(toClear('http://[fd00::12]:8080/a', [])));
  {
    // "Clear this site's data" in a normal tab.
    const clearSite = ph.clearNormalSite ?? (async () => 'missing');
    const asked = [];
    const looked = [];
    const site = (left, keep = []) => ({ clearCookies: async (urls) => { asked.push(urls); return 1; }, keepHosts: () => keep, cookiesLeft: async (u) => { looked.push(u); return left; } });
    check('the page\'s own path is asked too, on its own host only', (await clearSite('https://www.site.com/admin/login?next=1#top', site(false))) === 'cleared' &&
      same([...(asked[0] ?? [])].sort(), ['https://site.com/', 'https://www.site.com/', 'https://www.site.com/admin/login']) && same(looked, ['https://www.site.com/admin/login']), JSON.stringify([asked, looked]));
    asked.length = 0;
    await clearSite('http://192.168.1.1:8080/admin/login', site(false));
    await clearSite('http://[fd00::12]:8080/admin/', site(false));
    await clearSite('http://nas?x=/y', site(false));
    check('a router\'s path is asked without its port, by name, number or IPv6 address',
      same(asked, [['https://192.168.1.1/', 'https://192.168.1.1/admin/login'], ['https://[fd00::12]/', 'https://[fd00::12]/admin/'], ['https://nas/']]), JSON.stringify(asked));
    asked.length = looked.length = 0;
    check('a cookie that stayed is never called cleared', (await clearSite('https://www.site.com/', site(true))) === 'kept');
    check('the site is cleared twice at most', asked.length === 2 && same(asked[0], asked[1]) && looked.length === 2, JSON.stringify([asked, looked]));
    asked.length = 0;
    const answersOf = [true, false];
    check('a cookie the open page wrote meanwhile goes too, and the site is then called cleared',
      (await clearSite('https://www.site.com/', { ...site(), cookiesLeft: async () => answersOf.shift() })) === 'cleared' && asked.length === 2 && answersOf.length === 0, JSON.stringify(asked));
    asked.length = 0;
    check('a host kept for Search is never called cleared, and nothing of it is', (await clearSite('http://192.168.1.2:8080/', site(false, ['http://192.168.1.2:9117/api']))) === 'kept' && asked.length === 0);
    check('a clear that fails is never called cleared', (await clearSite('https://site.com/', { ...site(false), clearCookies: async () => { throw new Error('x'); } })) === 'kept');
  }
  const kept = ph.hostsToWipe(['https://nyaa.si/', 'https://www.nyaa.si/x', 'https://cdn.nyaa.si/', 'https://www.other.org/'], ['nyaa.si']);
  check('search hosts and their subdomains are never wiped', same(kept.sort(), ['other.org', 'www.other.org']), kept.join(','));
  check('a parent of a search host is not wiped either', same(ph.hostsToWipe(['https://x.example.com/'], ['mirror.example.com']), ['x.example.com']));
  const keep = ph.searchKeepHosts({
    enabledProviders: [{ homepage: 'https://nyaa.si', mirrors: ['https://nyaa.land'] }],
    mirrorOverrides: ['https://my-mirror.net/'],
    torznabUrls: ['https://torz.example.org/api'],
    clearanceHosts: ['1337x.to'],
  });
  check('searchKeepHosts covers sources, mirrors, custom mirrors, Torznab and site checks',
    ['nyaa.si', 'nyaa.land', 'my-mirror.net', 'torz.example.org', '1337x.to'].every((h) => keep.includes(h)), keep.join(','));

  // ---- session: remember, persist, wipe at start ----
  const store = new Map();
  const cleared = [];
  let cacheCleared = 0;
  const mk = () =>
    ph.createPrivateSession({
      kvGet: (k) => (store.has(k) ? store.get(k) : null),
      kvSet: (k, v) => store.set(k, v),
      clearCookies: async (urls) => { cleared.push(urls); return urls.length; },
      clearCache: async () => { cacheCleared++; },
      keepHosts: () => ['nyaa.si'],
    });
  const s1 = mk();
  s1.note('https://www.site-a.com/page');
  s1.note('https://site-a.com/other');
  s1.note('https://nyaa.si/');
  s1.note('about:blank');
  check('hosts are remembered once each, web only', same(s1.pending().sort(), ['nyaa.si', 'site-a.com', 'www.site-a.com']));
  const persisted = JSON.parse(store.get(ph.PRIVATE_HOSTS_KEY));
  check('the list is persisted as host names only', same(persisted.sort(), ['nyaa.si', 'site-a.com', 'www.site-a.com']) && !JSON.stringify(persisted).includes('/page'));
  check('nothing is wiped before the browser is left', cleared.length === 0);

  // Simulated kill: a new session object (a fresh process) reads the persisted list and wipes it at start.
  const s2 = mk();
  check('a new process sees the leftover hosts', same(s2.pending().sort(), ['nyaa.si', 'site-a.com', 'www.site-a.com']));
  const removed = await s2.wipe();
  check('wipe expires cookies for the visited hosts only (search host skipped)', cleared.length === 1 && same(cleared[0].slice().sort(), ['https://site-a.com/', 'https://www.site-a.com/']), JSON.stringify(cleared));
  check('wipe returns the count and empties the page cache', removed === 2 && cacheCleared === 1);
  check('the persisted list is deleted after the wipe', same(JSON.parse(store.get(ph.PRIVATE_HOSTS_KEY)), []) && s2.pending().length === 0);
  await s2.wipe();
  check('an empty list wipes nothing (no needless cache clear)', cleared.length === 1 && cacheCleared === 1);
  const s3 = mk();
  check('the next start finds nothing', s3.pending().length === 0);

  let cacheRuns = 0;
  const fStore = new Map();
  const mkFail = (cookieOk) => ph.createPrivateSession({
    kvGet: (k) => (fStore.has(k) ? fStore.get(k) : null), kvSet: (k, v) => fStore.set(k, v),
    clearCookies: async () => { if (!cookieOk) throw new Error('x'); return 1; }, clearCache: async () => { cacheRuns++; }, keepHosts: () => [],
  });
  const sFail = mkFail(false);
  sFail.note('https://a.com/');
  let threw = false;
  try { await sFail.wipe(); } catch { threw = true; }
  check('a failing cookie clear does not throw and the cache is still emptied', !threw && cacheRuns === 1);
  check('a failing cookie clear keeps the host list so the next start retries', sFail.pending().includes('a.com') && JSON.parse(fStore.get(ph.PRIVATE_HOSTS_KEY)).includes('a.com'));
  const sRetry = mkFail(true);
  await sRetry.wipe();
  check('the retry succeeds and then drops the list', sRetry.pending().length === 0);
  const sCacheFail = ph.createPrivateSession({
    kvGet: () => null, kvSet: () => {}, clearCookies: async () => 1, clearCache: async () => { throw new Error('c'); }, keepHosts: () => [],
  });
  sCacheFail.note('https://b.com/');
  await sCacheFail.wipe();
  check('a failing cache clear does not keep the cookie list', sCacheFail.pending().length === 0);

  // ---- history gated ----
  const hs = read('utils/history/store.ts');
  check('HistoryPrefs carries privateBrowsing', /privateBrowsing\?: boolean/.test(hs));
  check('recordVisit skips while private', /if \(!prefs\(\)\.saveHistory \|\| prefs\(\)\.privateBrowsing\) return 'skipped'/.test(hs));
  check('suggestions are empty while private', /if \(!prefs\(\)\.suggestFromHistory \|\| prefs\(\)\.privateBrowsing\) return \[\]/.test(hs));
  check('saved tabs are not written while private', /if \(!prefs\(\)\.saveHistory \|\| prefs\(\)\.privateBrowsing\) return false/.test(hs));
  check('recent pages are hidden while private', /prefs\.saveHistory && !privateMode/.test(read('components/browser/StartPage.tsx')) && /privateMode=\{prefs\.privateBrowsing\}/.test(read('app/browser.tsx')));
  check('address suggestions are hidden while private', /prefs\.suggestFromHistory && !prefs\.privateBrowsing/.test(read('components/browser/HistorySuggestions.tsx')));

  // ---- tabs gated (store behaviour) ----
  const { createTabStore } = require(path.join(root, 'utils/browser/tabStore.ts'));
  let priv = false;
  let listener = () => {};
  const saves = [];
  let deleted = 0;
  let loaded = 0;
  const deps = {
    load: async () => { loaded++; return { tabs: [{ id: 'old', url: 'https://old.example/', title: 'Old', position: 0, opener: null, last_active: 1 }], activeId: 'old' }; },
    scheduleSave: (rows) => saves.push(rows),
    flush: async () => {},
    deleteSaved: async () => { deleted++; },
    saveHistory: () => true,
    isPrivate: () => priv,
    subscribePrefs: (fn) => { listener = fn; return () => {}; },
    wipeCount: async () => 0,
  };
  const ts = createTabStore();
  ts.bind(deps);
  priv = true;
  listener();
  check('turning private on deletes the saved tabs', deleted === 1);
  await ts.ensureRestored();
  check('nothing is restored while private', loaded === 0 && ts.getState());
  ts.open({ url: 'https://secret.example/', title: 'S' });
  check('tabs opened while private are not saved', saves.length === 0);
  priv = false;
  listener();
  check('turning private off drops the private tabs (no private URL is saved afterwards)',
    saves.every((rows) => !JSON.stringify(rows).includes('secret.example')) &&
    !JSON.stringify(ts.getState()).includes('secret.example'));
  const ts2 = createTabStore();
  ts2.bind({ ...deps, isPrivate: () => false });
  ts2.open({ url: 'https://normal.example/', title: 'N' });
  check('tabs are still saved when private is off', saves.some((rows) => JSON.stringify(rows).includes('normal.example')));
  check('the tab store reads the setting through useTabs', /isPrivate: \(\) => getBrowserPrefs\(\)\.privateBrowsing/.test(read('components/browser/useTabs.ts')));

  // ---- cache props ----
  const wvt = read('components/browser/TabWebView.tsx');
  check('TabWebView passes privateMode to the native view', /privateMode=\{privateMode\}/.test(wvt));
  check('the screen feeds the pref to every tab view', /privateMode=\{prefs\.privateBrowsing\}/.test(read('app/browser.tsx')));
  check('MaglevBrowser declares the privateMode prop', (read('modules/maglev-engine/src/MaglevBrowser.tsx').match(/privateMode\?: boolean/g) || []).length === 2);
  const kt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt');
  check('Kotlin sets LOAD_NO_CACHE while private and LOAD_DEFAULT otherwise', (kt.match(/WebSettings\.LOAD_NO_CACHE else WebSettings\.LOAD_DEFAULT/g) || []).length === 2);
  check('Kotlin prop is registered', /Prop\("privateMode"\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt')));
  check('the WebView incognito prop is not used (it would wipe Search cookies)', !/incognito=/.test(read('components/search/CloudflareSolverSheet.tsx')) && !/incognito=/.test(read('app/browser.tsx')));

  // ---- screen wiring ----
  const br = read('app/browser.tsx');
  const guardedNotes = br.match(/if \(getBrowserPrefs\(\)\.privateBrowsing && !signInForTab\(id\)\) (?:for \([^)]+\) )?privateSession\.note\(/g) ?? [];
  check('hosts are noted only while private (page, found files, downloads)',
    guardedNotes.length === 3 && (br.match(/privateSession\.note\(/g) ?? []).length === guardedNotes.length);
  check('private tabs cannot save a redirect exception', /if \(!pair \|\| getBrowserPrefs\(\)\.privateBrowsing\) return;/.test(br) &&
    /onAllowRedirect=\{prefs\.privateBrowsing \? undefined :/.test(br));
  check('leaving the browser (unmount) wipes, tab-bar blur does not', /useEffect\(\s*\(\) => \{[\s\S]{0,200}mountedScreens \+= 1[\s\S]{0,500}privateSession\.wipe\(\)/.test(br) && !/useFocusEffect\(\s*useCallback\(\s*\(\) => \(\) => \{\s*setTimeout/.test(br));
  check('app start wipes a killed session', /privateSession\.wipe\(\)/.test(read('app/_layout.tsx')));
  const sess = read('utils/browser/privateSession.ts');
  check('the wipe uses clearCookies, never the whole jar', /clearCookies/.test(sess) && !/cookies: true/.test(sess));
  check('the wipe keeps enabled search sources and site checks', /enabledProviders/.test(sess) && /clearances/.test(sess));
  check('a failed cookie clear is not swallowed (the list stays)', /if \(cookiesOk\)/.test(read('utils/browser/privateHosts.ts')));
  check('the cache clear leaves cookies alone', /cookies: false, cache: true/.test(sess));
  check('indicator shown while private', /prefs\.privateBrowsing \? \(\s*<PixelIcon name="shield"/.test(br));

  // ---- settings ----
  check('settings row is a toggle on the privacy page', /historyCopy\.settings\.private\}[\s\S]{0,200}prefs\.privateBrowsing/.test(read('app/settings/browser-privacy.tsx')));
  const idx = read('utils/settingsIndex.ts');
  check('settings index entry exists with keywords', /"browser-private-browsing",\s*"Private browsing"/.test(idx) && /"incognito"/.test(idx) && /"don't save"/.test(idx));
  const copy = read('constants/copy.ts');
  check('copy says what it does and what it leaves', /No history or tabs kept\. Cookies are cleared when you leave\. Site storage and third-party cookies can stay\./.test(copy));
  check('SECURITY.md states the limit', /Private browsing[^\n]*(site storage|third-party)/i.test(read('SECURITY.md')));
  const kt2 = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  check('native clearCookies expires host-only and Domain forms with Max-Age=0 and path variants', /Max-Age=0; Path=\$path; Secure/.test(kt2) && /Domain=\.\$host; Max-Age=0; Path=\$path/.test(kt2));

  // "Allow cookies from other sites" in a private tab belongs to that tab and is written nowhere.
  {
    const c = require(path.join(root, 'utils/browser/crossSiteCookies.ts'));
    const saved = ['shop.test'];
    check('a normal tab uses the saved list, a private tab does not', c.crossSiteHosts('n1', false, saved) === saved && c.crossSiteHosts('p1', true, saved).length === 0);
    c.toggleInPrivateTab('p1', 'www.player.test');
    check('a private tab allows a site for itself only', c.crossSiteHosts('p1', true, saved).join() === 'player.test' && c.crossSiteHosts('p2', true, saved).length === 0 && saved.join() === 'shop.test');
    check('the list keeps its identity between renders', c.crossSiteHosts('p1', true, saved) === c.crossSiteHosts('p1', true, saved) && c.crossSiteHosts('p2', true, saved) === c.crossSiteHosts('p3', true, saved));
    c.forgetPrivateTabs((id) => id !== 'p1');
    check('closing the tab ends it', c.crossSiteHosts('p1', true, saved).length === 0);
    c.toggleInPrivateTab('p2', 'player.test');
    c.toggleInPrivateTab('p2', 'm.player.test');
    check('switching it off again', c.crossSiteHosts('p2', true, saved).length === 0);
    const src = fs.readFileSync(path.join(root, 'utils/browser/crossSiteCookies.ts'), 'utf8');
    check('nothing about a private tab is stored', !/updateBrowserPrefs|kvStore|kv-store|setItem|storage/i.test(src));
    const screen = fs.readFileSync(path.join(root, 'app/browser.tsx'), 'utf8');
    const toggle = /const toggleSiteCookies = \(\) => \{[\s\S]*?\n  \};/.exec(screen)?.[0] ?? '';
    check('the switch writes the saved list only in a normal tab', /if \(privateTab\) \{?\s*toggleInPrivateTab\([\s\S]*else updateBrowserPrefs\(/.test(toggle));
  }

  // Site choices made in a private tab go back as they were when the session ends, unless the owner keeps them.
  {
    const sc = require(path.join(root, 'utils/browser/privateSiteChoices.ts'));
    const before = { popupAllowHosts: ['a.com'], popupBlockHosts: [], allowAdsHosts: ['keep.org'] };
    const rec = sc.noteBefore({}, 'm.example.com', before);
    const again = sc.noteBefore(rec, 'm.example.com', { ...before, popupAllowHosts: ['a.com', 'example.com'] });
    check('the first state of a site is the one kept', again === rec);
    const during = { popupAllowHosts: ['a.com', 'example.com'], popupBlockHosts: [], allowAdsHosts: ['keep.org', 'm.example.com'] };
    const after = sc.restoreLists(rec, during);
    check('ending the session removes the private choices for that site', !after.popupAllowHosts.includes('example.com') && !after.allowAdsHosts.includes('m.example.com'));
    check('other sites keep their choices', after.popupAllowHosts.includes('a.com') && after.allowAdsHosts.includes('keep.org'));
    const redirectRec = sc.noteBefore({}, 'r.com', { ...before, redirectBlockHosts: ['keep.org'] });
    const redirectBack = sc.restoreLists(redirectRec, { ...during, redirectBlockHosts: ['keep.org', 'r.com'] });
    check('ending the session removes a redirect block set in a private tab and keeps the others', JSON.stringify(redirectBack.redirectBlockHosts) === '["keep.org"]');
    const publicPair = ['www.r.com', 'login.test'];
    const otherPair = ['keep.org', 'video.test'];
    const publicChoices = { ...before, redirectBlockHosts: ['r.com', 'keep.org'], redirectAllowPairs: [publicPair, otherPair] };
    const saved = sc.noteBefore({}, 'r.com', publicChoices);
    const afterRestart = sc.parseSiteChoices(JSON.stringify(saved));
    const afterPrivate = sc.restoreLists(afterRestart, { ...publicChoices, redirectBlockHosts: ['keep.org'], redirectAllowPairs: [otherPair] });
    check('a temporary private redirect change restores a previously saved pair even after restart',
      afterPrivate.redirectBlockHosts.includes('r.com') && JSON.stringify(afterPrivate.redirectAllowPairs) === JSON.stringify([otherPair, publicPair]));
    const legacy = sc.parseSiteChoices(JSON.stringify(redirectRec));
    const legacyRestored = sc.restoreLists(legacy, { ...publicChoices, redirectBlockHosts: ['keep.org'], redirectAllowPairs: [otherPair] });
    check('a private-site record from an older build keeps unrelated saved redirect pairs',
      JSON.stringify(legacyRestored.redirectAllowPairs) === JSON.stringify([otherPair]));
    const blocked = sc.noteBefore({}, 'b.net', { popupAllowHosts: ['b.net'], popupBlockHosts: [], allowAdsHosts: [] });
    const back = sc.restoreLists(blocked, { popupAllowHosts: [], popupBlockHosts: ['b.net'], allowAdsHosts: [] });
    check('a site that was allowed before is allowed again', back.popupAllowHosts.includes('b.net') && !back.popupBlockHosts.includes('b.net'));
    // A subdomain then its parent: the second record must not keep the first private change as the "before" state.
    const empty = { popupAllowHosts: [], popupBlockHosts: [], allowAdsHosts: [] };
    let nested = sc.noteBefore({}, 'm.example.com', empty);
    nested = sc.noteBefore(nested, 'example.com', { ...empty, allowAdsHosts: ['m.example.com'] });
    const nestedBack = sc.restoreLists(nested, { ...empty, allowAdsHosts: ['m.example.com', 'example.com'] });
    check('a subdomain then its parent both go back to the state before the session', nestedBack.allowAdsHosts.length === 0);
    // The parent's other subdomains, untouched in the session, keep their choices.
    let sib = sc.noteBefore({}, 'm.example.com', { ...empty, allowAdsHosts: ['shop.example.com'] });
    sib = sc.noteBefore(sib, 'example.com', { ...empty, allowAdsHosts: ['shop.example.com', 'm.example.com'] });
    const sibBack = sc.restoreLists(sib, { ...empty, allowAdsHosts: ['shop.example.com', 'm.example.com', 'example.com'] });
    check('a choice from before the session on a related site stays', sibBack.allowAdsHosts.join() === 'shop.example.com');
    const browserTsx = fs.readFileSync(path.join(root, 'app/browser.tsx'), 'utf8');
    check('every site choice in the browser records first', (browserTsx.match(/beforeSiteChoice\(/g) || []).length === 5);
    const always = /const popupAlways = useCallback\(\(\) => \{[\s\S]*?\n  \}, \[/.exec(browserTsx);
    check('Always allow on a pop-up records the site before changing the lists', !!always && /beforeSiteChoice\([\s\S]*updateBrowserPrefs/.test(always[0]));
    check('the restore runs wherever the private wipe runs', (browserTsx.match(/endPrivateSiteChoices\(\)/g) || []).length === 2 && /endPrivateSiteChoices\(\)/.test(fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8')));
  }

  // A download from a private tab never carries the normal session: no request of it reads the Default jar, the only jar
  // the app can read, and no request of it lets Android add that jar's cookies by itself.
  {
    const { buildDownloadHeaders } = await import('../components/browser/downloadHeaders.ts');
    const { probeStreamWithAgents } = await import('../components/browser/streamProbe.ts');
    // Its imports carry no file ending, so node can't load it as it is; the two helpers it uses play no part here.
    const ts = require('typescript');
    const loaded = { exports: {} };
    require('node:vm').runInNewContext(
      ts.transpileModule(read('components/browser/startFound.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
      { module: loaded, exports: loaded.exports, require: () => ({ mediaName: (n) => n, pageUrlOption: () => ({}) }) },
    );
    const { startFound } = loaded.exports;
    const { selectStream } = await import('../components/browser/foundFilter.ts');
    const { createBatchJournal } = await import('../utils/browser/batchJournal.ts');
    const asked = [];
    const normalJar = async (u) => { asked.push(u); return 'session=me'; };
    const file = { url: 'https://cdn.site.test/a.zip', pageUrl: 'https://www.site.test/p', referer: 'https://player.test/e', userAgent: 'UA/1' };
    for (const [what, opts] of [['file', {}], ['stream', { stream: true }]]) {
      const h = await buildDownloadHeaders({ ...file, isPrivate: true }, normalJar, opts);
      check(`a private ${what} asks for no cookie and sends none`, asked.length === 0 && !('Cookie' in h) && !('Cookies' in h), JSON.stringify(h));
      check(`a private ${what} keeps its Referer and user agent`, h.Referer === file.referer && h['User-Agent'] === 'UA/1');
      asked.length = 0;
    }
    // With the session its page belonged to, only that session's jar is asked: the plain reader knows the normal jar alone.
    {
      const jarCalls = [];
      const answer = { cookie: 'private=1', cookies: [{ host: 'site.test', cookie: 'private=1', hostOnly: false, path: '/', secure: true }] };
      const jarFor = (res) => async (...a) => { jarCalls.push(a); return res; };
      const mine = { ...file, isPrivate: true, session: 'private-1-x-2' };
      const h = await buildDownloadHeaders(mine, normalJar, { stream: true, jarFor: jarFor(answer) });
      check('a private stream carries the cookies of its own private session', h.Cookie === 'private=1' && h.Cookies.length === 1 && asked.length === 0 &&
        JSON.stringify(jarCalls) === JSON.stringify([[[file.url, file.referer, file.pageUrl], file.pageUrl, 'private-1-x-2']]), JSON.stringify([h, jarCalls]));
      for (const [what, res] of [['closed', { cookie: '', cookies: [], closed: true }], ['can\'t be read', null]]) {
        const gone = await buildDownloadHeaders(mine, normalJar, { jarFor: jarFor(res) });
        check(`a private session that ${what} gives nothing and the normal jar is not asked`, asked.length === 0 && !('Cookie' in gone) && !('Cookies' in gone) && !('closed' in gone));
      }
      jarCalls.length = 0;
      await buildDownloadHeaders({ ...mine, isPrivate: false }, normalJar, { jarFor: jarFor(answer) });
      check('a session never goes along for a normal tab', jarCalls.length === 1 && jarCalls[0][2] === undefined);
      asked.length = 0;
      await buildDownloadHeaders({ ...mine, session: null }, normalJar, { jarFor: jarFor(answer) });
      check('a private file without a session asks no jar', jarCalls.length === 1 && asked.length === 0);
    }
    check('a normal tab still sends its session', (await buildDownloadHeaders({ ...file, isPrivate: false }, normalJar)).Cookie === 'session=me');
    asked.length = 0;

    // The player page read once after every user agent was refused.
    const reads = [];
    const flags = [];
    await probeStreamWithAgents({
      headersFor: async (t) => { flags.push(t.isPrivate); return {}; },
      probeStream: async () => ({ ok: false, code: 'LINK_REFUSED', httpStatus: 403 }),
      resolveFreshStreamLink: async (frame, url, ua, o) => { reads.push(o.cookie); return { ok: true, url: 'https://cdn.site.test/2.m3u8', userAgent: ua }; },
      cookieFor: normalJar,
    }, { url: 'https://cdn.site.test/1.m3u8', pageUrl: file.pageUrl, referer: file.referer, isPrivate: true, userAgents: ['UA/1'], settingsUa: 'UA/1' });
    check('a private stream does not reread its player page', asked.length === 0 && reads.length === 0, JSON.stringify([asked, reads]));
    {
      const seen = [];
      await probeStreamWithAgents({
        headersFor: async (t) => { seen.push(t.session); return {}; },
        probeStream: async () => ({ ok: false, code: 'LINK_REFUSED', httpStatus: 403 }),
        resolveFreshStreamLink: async (frame, url, ua, o) => { seen.push(o.cookie); return { ok: false, code: 'NOT_FOUND' }; },
        cookieFor: async (u, session) => `${session}@${u}`,
      }, { url: 'https://cdn.site.test/1.m3u8', pageUrl: file.pageUrl, referer: file.referer, isPrivate: true, session: 's1', userAgents: ['UA/1'], settingsUa: 'UA/1' });
      check('a private stream keeps its session on the attempted probe without rereading the page', JSON.stringify(seen) === JSON.stringify(['s1']), JSON.stringify(seen));
    }
    check('every try of a private stream is built as private', flags.length === 1 && flags.every((f) => f === true), JSON.stringify(flags));

    {
      let seen;
      await startFound({ headersFor: async (t) => { seen = t.isPrivate; return {}; }, probeUrl: async () => ({ ok: true, name: 'a.zip' }), startDownload: async () => ({ ok: true, id: 'd' }) }, { ...file, isPrivate: true });
      check('a ticked file tells the header builder it is private', seen === true);
    }
    const stream = { id: 's', url: 'https://cdn.site.test/1.m3u8', kind: 'video', stream: 'hls', pageUrl: file.pageUrl };
    check('a stream picked on a private page stays private after the page is gone',
      selectStream(stream, 't', { url: file.pageUrl, private: true }).private === true &&
      selectStream({ ...stream, private: true }, 't', null).private === true &&
      selectStream(stream, 't', { url: file.pageUrl, private: false }).private === false);
    {
      const kept = new Map();
      const disk = createBatchJournal({ getItemSync: (k) => kept.get(k) ?? null, setItemSync: (k, v) => kept.set(k, v), removeItemSync: (k) => kept.delete(k) });
      disk.begin([{ id: 'a', url: 'https://cdn.site.test/a.zip', private: true, session: 'private-1-x-2' }], {}, true);
      check('a private batch writes down no address and no session', kept.size === 1 && ![...kept.values()].some((v) => /site\.test|private-1/.test(v)));
      const journal = createBatchJournal({ get: () => null, set: () => {} });
      check('a batch with a file found in a private tab is private', journal.wasPrivate([{ id: 'a', private: true }]) && !journal.wasPrivate([{ id: 'b' }]));
    }

    // The size check goes out through the app's own fetch, which adds the Default jar's cookies unless told not to.
    const { fetchFileInfo } = await import('../utils/foundSize.ts');
    const realFetch = globalThis.fetch;
    const inits = [];
    globalThis.fetch = async (url, init) => { inits.push({ url, ...init }); return { ok: false, status: 404, url, headers: new Headers(), body: null }; };
    await fetchFileInfo('https://cdn.site.test/a.zip', { 'User-Agent': 'UA/1' });
    // A Cookie header set by hand must not follow a redirect to another site.
    globalThis.fetch = async (url, init) => {
      inits.push({ url, ...init });
      return url.startsWith('https://cdn.') ? { ok: false, status: 302, url, headers: new Headers({ location: 'https://other.test/f' }), body: null } : { ok: true, status: 200, url, headers: new Headers({ 'content-length': '9' }), body: null };
    };
    await fetchFileInfo('https://cdn.site.test/a.zip', { Cookie: 'session=me' });
    globalThis.fetch = realFetch;
    check('a size check never lets Android add the normal cookies', inits.length >= 4 && inits.every((i) => i.credentials === 'omit'), JSON.stringify(inits.map((i) => i.credentials)));
    const hop = inits.find((i) => i.url === 'https://other.test/f');
    check('a size check keeps its cookie off another site after a redirect', !!hop && !Object.keys(hop.headers).some((k) => k.toLowerCase() === 'cookie'), JSON.stringify(hop?.headers));

    // A .torrent link is read with the page's cookie set by hand: a redirect to another site must not take it along.
    {
      const sent = [];
      const mod = { exports: {} };
      const guarded = await import('../utils/guardedFetch.ts');
      const linkRules = await import('../components/browser/torrentLink.ts');
      globalThis.fetch = async (url, init) => {
        sent.push({ url, ...init });
        return url.startsWith('https://cdn.') ? { ok: false, status: 302, url, headers: new Headers({ location: 'https://other.test/f' }), body: null } : { ok: false, status: 404, url, headers: new Headers(), body: null };
      };
      const stubs = {
        'expo-file-system': { File: class {}, Paths: { cache: { uri: 'file:///cache' } } }, 'expo/fetch': { fetch: (...a) => globalThis.fetch(...a) },
        './downloadHeaders': { buildDownloadHeaders }, './torrentLink': linkRules, '../../utils/guardedFetch': guarded,
      };
      require('node:vm').runInNewContext(
        ts.transpileModule(read('components/browser/torrentFile.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
        { module: mod, exports: mod.exports, require: (n) => stubs[n] },
      );
      await mod.exports.fetchTorrentToCache({ ...file, url: 'https://cdn.site.test/a.torrent', isPrivate: false }, async () => 'session=me');
      globalThis.fetch = realFetch;
      const cookieOf = (r) => Object.entries(r?.headers ?? {}).find(([k]) => k.toLowerCase() === 'cookie')?.[1];
      check('a .torrent read sends the cookie to its own site only', sent.length === 2 && cookieOf(sent[0]) === 'session=me' && cookieOf(sent[1]) === undefined && sent.every((r) => r.credentials === 'omit'), JSON.stringify(sent));
    }

    // Wiring that only runs on a phone.
    check('the view marks what it reports from a private page',
      /private fun fromPrivate\(\): Boolean = privateMode \|\| privateDocument/.test(kt) &&
      (kt.match(/"private" to fromPrivate\(\)/g) || []).length === 4);
    check('the browser hands the mark on to every kind of save',
      /const openTarget = useCallback\(\s*\(raw: [\s\S]{0,500}isPrivate: known \? raw\.isPrivate === true : tabIsPrivate\(activeIdRef\.current\)/.test(br) &&
      (br.match(/isPrivate: tabIsPrivate\(id, e\.private\)/g) || []).length === 2 && /isPrivate: item\.private,/.test(br) && /isPrivate: t\.isPrivate/.test(br));
    check('size checks, the batch sheet, the stream sheet and the connection test pass it on',
      ['components/browser/useFoundSize.ts', 'components/browser/BatchSheet.tsx', 'components/browser/ConnectionTestPanel.tsx'].every((f) => /isPrivate: item\.private === true/.test(read(f))) &&
      /isPrivate: item\.private === true/.test(read('components/browser/StreamSheet.tsx')) && /isPrivate: it\.private === true/.test(read('components/browser/StreamSheet.tsx')));

    check('the view says which private session a page belongs to, noted when the page started',
      (kt.match(/"session" to pageSession\(\)/g) || []).length === 4 && /private fun pageSession\(\): String\? = if \(fromPrivate\(\)\) documentSession else null/.test(kt) &&
      /documentSession = if \(privateMode\) privateSession else null[\s\S]{0,700}?pageState = pageState\.starts\(pageHost, url, privateMode\)/.test(kt) &&
      /private val privateDocument: Boolean get\(\) = pageState\.privatePage/.test(kt));
    const sessionKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/PrivateProfiles.kt');
    const closing = /fun viewClosed\([\s\S]*?\n    \}\n/.exec(sessionKt)?.[0] ?? '';
    const emptying = /private fun empty\([\s\S]*?\n    \}\n/.exec(sessionKt)?.[0] ?? '';
    check('the last private view ends the session first, then its cookies, storage and cache are emptied and written to disk',
      /if \(open == 0\) \{\s*used = profile\s*profile = null\s*\}/.test(closing) && /if \(last && name != null\) onMain \{ empty\(name, used\) \}/.test(closing) &&
      /removeAllCookies \{ jar\.flush\(\) \}/.test(emptying) && /WebStorageCompat\.deleteBrowsingData\(/.test(emptying) && /\.deleteAllData\(\)/.test(emptying) && /geolocationPermissions\.clearAll\(\)/.test(emptying));
    check('the cookies of a closed private session are removed a second time, for a page that was still ending',
      /postDelayed\(\{\s*part\("cookies"\) \{[\s\S]*?removeAllCookies \{ jar\.flush\(\) \}[\s\S]*?\}, COOKIES_AGAIN_MS\)/.test(emptying));
    check('a private profile is opened by name only to empty one that this run used already',
      (sessionKt.match(/ProfileStore\.getInstance\(\)\.getProfile\(/g) || []).length === 1 && /ProfileStore\.getInstance\(\)\.getProfile\(name\)/.test(emptying) && !/getOrCreateProfile\(/.test(sessionKt));
    check('the page cache of the last private view goes while its WebView is still there',
      (kt.match(/^ +emptyPrivateCache\(\)$/gm) || []).length === 2 && /PrivateProfiles\.isLastView\(\)[\s\S]{0,80}webView\.clearCache\(true\)/.test(kt) && /emptyPrivateCache\(\)\n\s*tearDown\(webView\)/.test(kt));
    check('a private page that outlived its session adds nothing to its media addresses',
      /val listed = if \(session == null\) !fromPrivate\(\) else session == privateSession/.test(kt) && /@Volatile private var privateSession/.test(kt));
    const jarKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/DownloadCookies.kt');
    const readPrivate = /fun readPrivate\([\s\S]*?\n    \}\n/.exec(jarKt)?.[0] ?? '';
    check('a private read asks its own jar, checks the session again at the end, and never returns null',
      /if \(!sessionOpen\(session\)\) return closed\(\)/.test(readPrivate) && /return if \(sessionOpen\(session\)\) got else closed\(\)/.test(readPrivate) && (readPrivate.match(/unreadable\(\)/g) || []).length === 2 && !/null/.test(readPrivate) && !/WebViewSupport\.cookies\(/.test(readPrivate));
    check('every private save hands its session on',
      ['components/browser/useFoundSize.ts', 'components/browser/BatchSheet.tsx', 'components/browser/ConnectionTestPanel.tsx', 'components/browser/startBatch.ts'].every((f) => /session: item\.session/.test(read(f))) &&
      /session: item\.session/.test(read('components/browser/StreamSheet.tsx')) && /session: it\.session/.test(read('components/browser/StreamSheet.tsx')) && /session: known \? raw\.session : /.test(br) && /isPrivate: known \? raw\.isPrivate === true : tabIsPrivate\(/.test(br) && /const known = raw\.isPrivate !== undefined;/.test(br));
    {
      const { selectStream } = await import('../components/browser/foundFilter.ts');
      const open = { url: 'https://p.test/', private: true, session: 'private-1-x-2' };
      const it = { id: 's', url: 'https://cdn.site.test/1.m3u8', pageUrl: 'https://site.test/' };
      const normal = selectStream({ ...it, private: false, session: null }, 't', open);
      const mine = selectStream({ ...it, private: true, session: 'private-1-x-1' }, 't', open);
      const unknown = selectStream(it, 't', open);
      check('a stream of a normal tab stays normal and without a private session, whatever tab is on screen',
        normal.private === false && !normal.session && mine.session === 'private-1-x-1' && unknown.private === true && unknown.session === 'private-1-x-2', JSON.stringify([normal, mine, unknown]));
    }
    // "Clear this site's data" in a private tab signs that session out and no other (specs/private-download-cookies, ClearSite).
    {
      const calls = [];
      const left = [];
      const answers = (res, stays = false) => ({ clearCookies: async (...a) => { calls.push(a); return res; }, keepHosts: () => ['site.test'], cookiesLeft: async (...a) => { left.push(a); return stays; } });
      const clear = ph.clearPrivateSite ?? (async () => 'missing');
      const page = 'https://www.site.test/account?x=1';
      check('a private tab clears the site in its own session, a site Search uses too',
        (await clear(page, 'private-1-x-2', answers({ removed: 2 }))) === 'cleared' && calls.length === 1 && calls[0][1] === 'private-1-x-2' &&
        same([...(calls[0]?.[0] ?? [])].sort(), ['https://site.test/', 'https://www.site.test/', 'https://www.site.test/account']) &&
        same(left, [['https://www.site.test/account', 'private-1-x-2']]), JSON.stringify([calls, left]));
      calls.length = 0;
      check('a cookie that stayed in a private session is never called cleared', (await clear(page, 'private-1-x-2', answers({ removed: 2 }, true))) === 'kept');
      check('a private session is cleared twice at most, both times in its own jar', calls.length === 2 && same(calls[0], calls[1]) && calls[1][1] === 'private-1-x-2', JSON.stringify(calls));
      // The page writes a cookie during the first clear. `second` is what the second one answers.
      const again = (second) => {
        const said = [{ removed: 2 }, second];
        const stays = [true, false];
        return { ...answers(), clearCookies: async () => said.shift(), cookiesLeft: async () => stays.shift() };
      };
      check('a cookie the open private page wrote meanwhile goes too', (await clear(page, 'private-1-x-2', again({ removed: 1 }))) === 'cleared');
      check('a private session that closes before the second clear is said to be over', (await clear(page, 'private-1-x-2', again({ removed: 0, closed: true }))) === 'closed');
      check('a jar that can\'t be reached for the second clear leaves the site not cleared', (await clear(page, 'private-1-x-2', again({ removed: 0, unreadable: true }))) === 'kept');
      calls.length = 0;
      const heldBack = await clear(page, 'marker-4', answers({ removed: 0 }));
      check('without profiles the private tab uses the one jar, where a site Search uses is left alone and not called cleared', same(calls, [[[], 'marker-4']]) && heldBack === 'kept', JSON.stringify([calls, heldBack]));
      calls.length = 0;
      await clear('http://192.168.1.1/admin', 'private-1-x-2', answers({ removed: 1 }));
      check('an address without a name is cleared in a private session too', same(calls, [[['https://192.168.1.1/', 'https://192.168.1.1/admin'], 'private-1-x-2']]), JSON.stringify(calls));
      calls.length = 0;
      await clear('http://192.168.1.1/admin', 'marker-4', answers({ removed: 1 }));
      check('an address without a name is cleared without profiles too', same(calls, [[['https://192.168.1.1/', 'https://192.168.1.1/admin'], 'marker-4']]), JSON.stringify(calls));
      check('a private session that closed meanwhile is said to be over', (await clear(page, 'private-1-x-2', answers({ removed: 0, closed: true }))) === 'closed');
      check('a jar that can\'t be reached is never called cleared', (await clear(page, 'private-1-x-2', answers({ removed: 0, unreadable: true }))) === 'failed' &&
        (await clear(page, 'private-1-x-2', { ...answers(null), clearCookies: async () => { throw new Error('x'); } })) === 'failed');
      calls.length = 0;
      check('a private page without a session clears nothing', (await clear(page, null, answers({ removed: 1 }))) === 'failed' && calls.length === 0);

      const bridge = (native) => {
        const mod = { exports: {} };
        require('node:vm').runInNewContext(
          ts.transpileModule(read('modules/maglev-engine/src/MaglevCookies.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
          { module: mod, exports: mod.exports, require: () => ({ Platform: { OS: 'android' }, requireOptionalNativeModule: () => native }) },
        );
        return { clearPrivateCookies: async () => ({}), cookiesLeft: async () => 'missing', ...mod.exports };
      };
      const sent = [];
      const kept = bridge({ clearCookies: async (...a) => { sent.push(a); return a[1] ? { removed: 1 } : 3; } });
      check('the bridge hands the session on, and names none for a normal tab',
        (await kept.clearCookies(['https://a.test/'])) === 3 && (await kept.clearPrivateCookies(['https://a.test/'], 'private-1-x-2')).removed === 1 &&
        same(sent, [[['https://a.test/'], null], [['https://a.test/'], 'private-1-x-2']]), JSON.stringify(sent));
      const lost = [bridge(null), bridge({ clearCookies: async () => { throw new Error('x'); } }), bridge({ clearCookies: async () => null })];
      check('a call that fails says that nothing was cleared',
        (await Promise.all(lost.map((b) => b.clearPrivateCookies(['https://a.test/'], 'private-1-x-2')))).every((r) => r.unreadable === true && r.removed === 0));

      const jar = (cookie, more) => bridge({ getCookies: async (...a) => { sent.push(a); return cookie; }, getDownloadCookies: async (...a) => { sent.push(a); return { cookie, cookies: [], ...more }; } });
      sent.length = 0;
      check('what is left is read from the jar that was cleared', (await jar('a=1').cookiesLeft('https://a.test/x')) === true && (await jar('').cookiesLeft('https://a.test/x')) === false &&
        (await jar('a=1').cookiesLeft('https://a.test/x', 'private-1-x-2')) === true && (await jar('').cookiesLeft('https://a.test/x', 'private-1-x-2')) === false &&
        same(sent, [['https://a.test/x'], ['https://a.test/x'], [['https://a.test/x'], null, 'private-1-x-2'], [['https://a.test/x'], null, 'private-1-x-2']]), JSON.stringify(sent));
      check('a jar that can\'t be read counts as not empty, and a session that is over has none', (await jar('', { unreadable: true }).cookiesLeft('https://a.test/', 'private-1-x-2')) === true &&
        (await jar('', { closed: true }).cookiesLeft('https://a.test/', 'private-1-x-2')) === false && (await bridge(null).cookiesLeft('https://a.test/')) === true && (await bridge(null).cookiesLeft('https://a.test/', 'private-1-x-2')) === true);

      const clearing = /const clearSiteData = useCallback\([\s\S]*?\n  \}, \[/.exec(br)?.[0] ?? '';
      check('the screen clears a private tab through its session, and the storage only while the tab is still in it',
        /if \(tabIsPrivate\(id\)\) \{[\s\S]*?clearPrivateSite\(url, session, \{ clearCookies: clearPrivateCookies, keepHosts, cookiesLeft \}\)[\s\S]*?getBrowserPrefs\(\)\.privateBrowsing && getData\(id\)\.page\?\.session === session[\s\S]*?clearSiteEnded : [\s\S]*?clearSiteFailed[\s\S]*?return;[\s\S]*?\} else \{[\s\S]*?clearNormalSite\(url, \{ clearCookies, keepHosts, cookiesLeft \}\)[\s\S]*?clearSiteStorage\(\)/.test(clearing));
      check('Kotlin: a private profile is cleared in its own jar, without the record of your normal sign-in',
        /if \(PrivateProfiles\.isPrivateName\(session\)\) SignInCookies\.expireIn\(jar, hosts\) \+ expireByPath\(jar, urls\) else normal\(\)/.test(kt2) &&
        !/SignInStore|cookieManager\(\)/.test(/fun expireIn\([\s\S]*?\n    \}\n/.exec(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites/signin/SignInCookies.kt'))?.[0] ?? 'SignInStore'));
    }
    const { privateRefusal } = await import('../components/browser/privateRefusal.ts');
    check('a refused private file says that the sign-in is gone, or that none was used, and stays quiet otherwise',
      privateRefusal({ code: 'LINK_REFUSED', httpStatus: 403 }, 'closed') === 'closed' && privateRefusal({ code: 'AUTH_REQUIRED' }, 'none') === 'none' &&
      privateRefusal({ code: 'LINK_REFUSED' }, 'open') === null && privateRefusal({ code: 'NETWORK' }, 'closed') === null);

    // A video page read from a private tab: never with the account by itself, only when the person taps to use it.
    const { privateReadMode } = await import('../utils/signIn.ts');
    check('a private read leaves your account out unless you ask for it',
      privateReadMode(undefined, true) === 'off' && privateReadMode('auto', true) === 'off' && privateReadMode('off', true) === 'off' && privateReadMode('on', true) === 'on' &&
      privateReadMode(undefined, false) === undefined && privateReadMode('auto', false) === 'auto');
    const add = read('app/add-download.tsx');
    const options = read('app/download-options.tsx');
    const choose = read('app/choose-videos.tsx');
    check('every screen that reads a video page uses that rule', [add, options, choose].every((s) => /privateReadMode\(/.test(s)));
    check('Add a link asks for no browser session for a private link', /heldPrivate \? \{ private: true \} : await getLinkHeaders\(input\)/.test(add) && (add.match(/private: privateLink,/g) || []).length === 2);
    check('a private playlist is saved without your account unless you asked for it', /const signIn = privateReadMode\(modeRef\.current, privateQueue\);[\s\S]*privateQueue && signIn === 'off' \? \{ signIn \}/.test(choose));
    check('fresh links for a private download are read without your account', /const signIn = privateReadMode\(null, d\.stats\?\.noSite === true && d\.stats\.account !== true\);[\s\S]*videoSitesResolve\(readUrl, undefined, true, signIn\)/.test(read('components/transfers/useVideoSiteRefresh.ts')));

    const eng = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
    const isolation = /AsyncFunction\("browserPrivateIsolation"\)[\s\S]*?\n        \}/.exec(read(eng + 'MaglevEngineModule.kt'))?.[0] ?? '';
    check('regular tabs can return only after private profile views close and the shared cookie jar is clean',
      /"profiles" to PrivateProfiles\.supported\(\)/.test(isolation) &&
      /"ready" to \(!PrivateProfiles\.anyOpen\(\) && !PrivateMarker\.isDirty\(c\)\)/.test(isolation));
    check('only an explicit retry with no private profiles open asks for another shared-jar cleanup',
      /retryCleanup: Boolean\?/.test(isolation) &&
      /if \(retryCleanup == true && !PrivateProfiles\.anyOpen\(\)\) PrivateMarker\.runCleanup\(c\)/.test(isolation));
    const marker = read(eng + 'videosites/signin/PrivateMarker.kt');
    const browserData = read(eng + 'browser/BrowserData.kt');
    check('shared-jar cleanup is single-flight and a failed attempt leaves the marker dirty',
      /s\.dirty && count == 0 && !cleanupInFlight/.test(marker) &&
      /onCookieFailure = \{ finish\(false\) \}/.test(marker) &&
      /success && !clearLocked\(c, token\)/.test(marker) &&
      /finally \{\s*cleanupInFlight = false/.test(marker) &&
      /onCookieFailure \?: done/.test(browserData));
    check('a pasted or shared link gets no session while a private tab is open',
      /fun anyOpen\(\): Boolean = synchronized\(lock\) \{ open > 0 \}/.test(read(eng + 'browser/PrivateProfiles.kt')) &&
      /privateNow: Boolean = PrivateProfiles\.anyOpen\(\)/.test(read(eng + 'share/LinkSignIn.kt')) &&
      /if \(privateNow \|\| PrivateMarker\.isDirty\(c\)\) ""/.test(read(eng + 'share/LinkSignIn.kt')));
    // React Native's <Image> reads the normal session's jar for every web address and saves what the site sets back into it.
    const row = read('components/browser/FoundRow.tsx');
    check('no picture of a private page is loaded: the Files list shows its icon',
      /item\.private !== true && item\.kind === 'image' && isProbeable\(item\.url\)/.test(row) && (row.match(/<Image\b/g) || []).length === 1);
    check('no picture of a video page read from a private tab is loaded',
      /peek\.thumbnail && !privatePage && failedThumb/.test(add) && (add.match(/<Image\b/g) || []).length === 1 &&
      choose.includes('const privatePage = privateOpen || privatePageUrl === url;') &&
      /<RowThumb uri=\{privatePage \? null : item\.thumbnail\}/.test(choose) && (choose.match(/<Image\b/g) || []).length === 1 &&
      /const thumbUri = privateOpen \? null :/.test(options) && /<PostGrid[\s\S]*?privateOpen=\{privateOpen\}/.test(options) && /<PostTile[\s\S]*?privateOpen=\{privateOpen\}/.test(options) &&
      /const uri = privateOpen \|\| tile\.preview === failed \? null : tile\.preview/.test(options) &&
      /preview\?\.preview && !privateOpen \?/.test(options) && (options.match(/<Image\b/g) || []).length === 3);

    // A link pasted while a private view is open gets no session on the first check, and none on the quality sheet after it.
    check('a pasted link keeps what was true when its session was held back',
      /const \{ private: held, \.\.\.linkHeaders \} = heldPrivate \? \{ private: true \} : await getLinkHeaders\(input\);/.test(add) && /const privateLink = heldPrivate \|\| held === true;/.test(add) &&
      /fun heldBack\(c: Context\?\): Boolean = PrivateProfiles\.anyOpen\(\) \|\| \(c != null && PrivateMarker\.isDirty\(c\)\)/.test(read(eng + 'share/LinkSignIn.kt')) &&
      /if \(c == null \|\| LinkSignIn\.heldBack\(c\)\) mapOf\("private" to true\)/.test(read(eng + 'MaglevEngineModule.kt')) && /\.getOrNull\(\) \?: mapOf\("private" to true\)/.test(read(eng + 'MaglevEngineModule.kt')));

    // Both screens can use an account you chose for a private link: the saved download then says so and names no site.
    const Tag = await import('../utils/stats/tag.ts');
    check('private read account tags follow the screen that made the choice', Tag.statsTag({ via: 'video', noSite: true, account: true }, true).account === true && Tag.statsTag({ via: 'video', noSite: true }, true).account === undefined &&
      /privatePage \? \{ noSite: true, \.\.\.\(privateAccountRef\.current \? \{ account: true \} : \{\}\) \}/.test(add) && /noSite: true, \.\.\.\([^)]*? \? \{ account: true \} : \{\}\)/.test(options) && /pub account: bool/.test(read('native/maglev-core/src/types.rs')));

    // A browser asks a page for its media wherever the page says; which cookies may follow is decided per site.
    const jar = read(eng + 'browser/DownloadCookies.kt');
    check('a host a page only named gets cookies when it is the page\'s own site, or when its cookies are open to other sites and the tab allows them',
      /MediaHosts\.seenOn\(page/.test(jar) && /RegistrableHost\.sameSite\(/.test(jar) && /MediaHosts\.note\(curUrl, url, others = siteCookies\.lets\(curUrl\), /.test(kt));
    check('the one read of a player page sends its cookie to that page\'s host only', /cookieGoesTo\(owner, u\)/.test(read(eng + 'browser/StreamLinkRefresh.kt')));

    const queue = read(eng + 'videosites/PlaylistQueue.kt');
    check('a private queue tags account use only from an actual read or an active queue grant',
      /val site = q\.optString\("usedSite"\)\.takeIf \{ it\.isNotEmpty\(\) \}[\s\S]{0,140}val account = hidden && \(read\.signIn\.used \|\| \(site != null && SignInGrants\.hasGrant\(c, qid, site\)\)\)/.test(queue) && (queue.match(/noSite = hidden, account = account/g) || []).length === 4);
    check('a list of links added during private browsing is read without your account too, and so are its later fresh links',
      /if \(LinkSignIn\.heldBack\(c\)\) q\.put\("noSession", true\)\.put\("signIn", VideoSites\.SIGN_IN_OFF\)\.put\("noSite", true\)/.test(queue));
    check('Stats keeps no site for a plain file of private browsing, from a list of links or from a link pasted while it is open',
      /if \(q\.optBoolean\("noSite", false\)\) opts\["stats"\] = mapOf\("noSite" to true\)/.test(queue) &&
      /via: shareHere\(\) \? 'share' : 'link', \.\.\.\(privateOpen \|\| linkHeadersRef\.current\.privateTab \? \{ noSite: true \} : \{\}\)/.test(add));
    check('with Stats off a private download is still marked, and nothing else is kept',
      JSON.stringify(Tag.statsTag({ via: 'video', format: '1080p', site: 'a.test', noSite: true, account: true }, false)) === '{"noSite":true,"account":true}' &&
      JSON.stringify(Tag.statsTag({ via: 'browser', noSite: true }, false)) === '{"noSite":true}' && Tag.statsTag({ via: 'video', account: true }, false) === undefined);
    {
      const refusal = read('components/browser/FoundDownload.tsx');
      check('the words for a refused private file say "ended" only when that session is over', /jar\.closed \? 'closed' : jar\.unreadable \? 'none' : 'open'/.test(refusal));
    }
    check('a list of links added during private browsing keeps that for its whole run',
      /if \(LinkSignIn\.heldBack\(c\)\) q\.put\("noSession", true\)/.test(queue) && !/remove\("noSession"\)/.test(queue) && /LinkSignIn\.headersFor\(c, url, q\.optBoolean\("noSession", false\)\)/.test(queue));
  }

  if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1); }
  console.log('\nprivate browsing: all checks passed');
})();
