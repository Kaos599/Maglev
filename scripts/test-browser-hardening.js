#!/usr/bin/env node
// Browser hardening: downloads without a tap, Back-button hijacking, HTTPS-first, the found-files
// hint and the mining block list. Pure TS rules run directly (Node 22.18+); the Kotlin side is checked as source, because
// Kotlin is only compiled in CI. The Kotlin mirrors have JVM tests in BrowserHardeningTest.kt with the same vectors.
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ROOT = path.join(__dirname, '..');
const KOTLIN_VIEW = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt';
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

require('node:module').registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (spec.startsWith('.') && !/\.\w+(\?.*)?$/.test(spec)) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});
const h = require('../utils/browser/hardening.ts');
const { appendBlockedRedirect, redirectRows } = require('../utils/browser/blockedRedirects.ts');
const { configuredSiteHosts, cookieSiteCovers, cookieSitesOf, hostFromAddress, popupOverride, popupOverridePatch, redirectSiteKey, setRedirectBlock } = require('../utils/browser/siteRules.ts');

{
  const rules = { popupAllowHosts: ['video.test'], popupBlockHosts: ['news.test'], redirectBlockHosts: ['news.test', 'shop.test'] };
  check('one settings list shows each configured address once', eq(configuredSiteHosts(rules), ['news.test', 'shop.test', 'video.test']));
  check('resetting a pop-up override leaves other sites and redirect settings intact',
    eq(popupOverridePatch(rules, 'news.test', 'default'), { popupAllowHosts: ['video.test'], popupBlockHosts: [] }));
  const cookies = { ...rules, crossSiteAllowHosts: ['m.player.test', 'news.test'] };
  check('a site with cookies from other sites allowed is in the same list, under the name its page opens with',
    eq(configuredSiteHosts(cookies), ['news.test', 'player.test', 'shop.test', 'video.test']) &&
    eq(cookieSitesOf(cookies.crossSiteAllowHosts, 'player.test'), ['m.player.test']) && cookieSitesOf(cookies.crossSiteAllowHosts, 'shop.test').length === 0);
  const { setCookieSite, toggleCookieSite } = require('../utils/browser/crossSiteCookies.ts');
  check('cookies from other sites: a site covers its subdomains, a host shared by many people covers only itself',
    cookieSiteCovers('player.test', 'www.player.test') && cookieSiteCovers('player.test', 'm.player.test') && !cookieSiteCovers('player.test', 'notplayer.test') &&
    cookieSiteCovers('tumblr.com', 'www.tumblr.com') && !cookieSiteCovers('tumblr.com', 'someone.tumblr.com') &&
    cookieSiteCovers('mine.github.io', 'mine.github.io') && !cookieSiteCovers('mine.github.io', 'yours.github.io'));
  check('the menu switch adds a site under a shared host by its own name and leaves the host alone',
    eq(toggleCookieSite(['tumblr.com'], 'someone.tumblr.com'), ['tumblr.com', 'someone.tumblr.com']) &&
    eq(toggleCookieSite(['tumblr.com', 'someone.tumblr.com'], 'someone.tumblr.com'), ['tumblr.com']) &&
    eq(toggleCookieSite(['player.test'], 'm.player.test'), []) && eq(toggleCookieSite([], 'www.Player.test'), ['player.test']));
  check('the settings page shows a shared host the way the browser treats it',
    eq(cookieSitesOf(['tumblr.com'], 'www.tumblr.com'), ['tumblr.com']) && eq(cookieSitesOf(['tumblr.com'], 'someone.tumblr.com'), []));
  check('the settings page of a site under an allowed one names the allowed one, as the page menu does',
    eq(cookieSitesOf(['example.com'], 'forum.example.com'), ['example.com']) && eq(cookieSitesOf(['example.com'], 'notexample.com'), []) &&
    eq(cookieSitesOf(['forum.example.com'], 'example.com'), []) && eq(cookieSitesOf(['example.com', 'forum.example.com'], 'forum.example.com'), ['example.com', 'forum.example.com']));
  check('a row in Settings turns off that entry only',
    eq(setCookieSite(['example.com', 'm.example.com'], 'm.example.com', false), ['example.com']) &&
    eq(setCookieSite(['example.com'], 'www.tumblr.com', true), ['example.com', 'tumblr.com']) && eq(setCookieSite(['example.com'], 'example.com', true), ['example.com']) &&
    /setCookieSite\(p\.crossSiteAllowHosts, site, on\)/.test(read('app/settings/browser-site-rules.tsx')));
  check('the browser uses that same rule, not the one for Allowed sites', ((src) =>
    !/isAllowedHost\(cookieSites|isAllowedHost\(\[site\]|toggleAllowedHost\(p\.crossSiteAllowHosts/.test(src) && /cookieSiteCovers\(site, pageHost\)/.test(src))(read('app/browser.tsx')));
  const shared = (src) => (/SHARED_SUFFIXES = (?:new Set\(\[|setOf\()([\s\S]*?)\)/.exec(src)?.[1].match(/['"][^'"]+['"]/g) ?? []).map((s) => s.slice(1, -1)).sort();
  const kotlinShared = shared(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/RegistrableHost.kt'));
  check('both sides know the same shared hosts', kotlinShared.length > 0 && eq(shared(read('utils/browser/siteRules.ts')), kotlinShared));
  check('a recorded block wins over an older pop-up allow entry',
    popupOverride({ ...rules, popupAllowHosts: ['news.test'] }, 'news.test') === 'block');
  const covered = { popupAllowHosts: [], popupBlockHosts: ['example.com'] };
  check('a parent pop-up block shows on its subdomain, and Allow there replaces it',
    popupOverride(covered, 'login.example.com') === 'block' &&
    eq(popupOverridePatch(covered, 'login.example.com', 'allow'), { popupAllowHosts: ['login.example.com'], popupBlockHosts: [] }) &&
    popupOverride(popupOverridePatch(covered, 'login.example.com', 'allow'), 'login.example.com') === 'allow');
  const { hostFromAddress } = require('../utils/browser/siteRules.ts');
  check('an IPv6 site survives the trip through the settings route',
    hostFromAddress('[::1]') === '::1' && hostFromAddress(hostFromAddress('[::1]')) === '::1' && hostFromAddress('host:8080') === 'host');
}

check('redirect settings group subdomains without grouping unrelated hosting tenants',
  eq(['go.example.com', 'm.alice.github.io', 'bob.github.io', 'www.github.io', 'https://[::1]/'].map(redirectSiteKey),
    ['example.com', 'alice.github.io', 'bob.github.io', 'www.github.io', '::1']));
check('one site rule covers the site and every subdomain, with or without www and m',
  eq(['example.com', 'other.example.com', 'm.example.com', 'www.m.example.com'].map(redirectSiteKey), Array(4).fill('example.com')) &&
  eq(['www.m.example.com', 'm.example.com', 'WWW.Example.com.'].map(require('../utils/browser/popups.ts').normalizeSiteHost), Array(3).fill('example.com')));
check('clearing a redirect rule only clears the selected site',
  eq(setRedirectBlock(['alice.github.io', 'bob.github.io'], 'alice.github.io', false), ['bob.github.io']));

{
  const from = 'https://watch.example.com/video';
  const first = { sourceUrl: from, url: 'https://accounts.example.net/sign-in', canOpenOnce: true };
  const second = { sourceUrl: from, url: 'https://accounts.example.net/recover', canOpenOnce: true };
  const app = { sourceUrl: from, url: 'example-app:open', canOpenOnce: false };
  const original = appendBlockedRedirect([], first);
  check('redirect chooser: repeated attempts from the same host keep the same choice object',
    appendBlockedRedirect(original, { ...first, sourceUrl: from + '?step=2' }) === original);
  const later = appendBlockedRedirect(appendBlockedRedirect(original, second), app);
  const rows = redirectRows(later, 'Another app');
  check('redirect chooser: new attempts append and distinguish two paths on one host',
    later[0] === first && rows[1].attempt === second &&
    eq(rows.map(({ title, detail }) => [title, detail]), [
      ['accounts.example.net', '/sign-in'],
      ['accounts.example.net', '/recover'],
      ['Another app', undefined],
    ]));
  const fromSubdomain = { ...first, sourceUrl: 'https://go.example.com/' };
  const twoSenders = redirectRows(appendBlockedRedirect(original, fromSubdomain), 'Another app');
  check('redirect chooser: the same URL from two hosts keeps both exact sending hosts',
    eq(twoSenders.map((row) => row.source), ['watch.example.com', 'go.example.com']) &&
    twoSenders[0].key !== twoSenders[1].key);
  let flood = [];
  for (let i = 0; i < 100; i++) flood = appendBlockedRedirect(flood, { ...first, url: first.url + '?n=' + i });
  check('redirect chooser: a page that keeps redirecting keeps only the latest attempts',
    flood.length === 20 && flood[19].url.endsWith('?n=99') && appendBlockedRedirect(flood, flood[5]) === flood);
  const alternative = { ...first, url: first.url + '?provider=mail#continue' };
  check('redirect chooser: the same host and path keeps its differing address details',
    eq(redirectRows([first, alternative], 'Another app').map((row) => row.detail),
      ['/sign-in', '/sign-in?provider=mail#continue']));
}

const { asciiAddress, normalizeRedirectPairs, sameRedirectPair } = require('../utils/browser/redirects.ts');
check('redirect exceptions keep exact sending subdomains and drop pairs for sites with the switch off',
  eq(normalizeRedirectPairs([
    ['https://go.example.com/login', 'https://idp.test/start'],
    ['GO.EXAMPLE.COM', 'idp.test'],
    ['example.com', 'idp.test'],
    ['another.test', 'idp.test'],
    ['go.example.com', 'same.example.com'],
  ], ['example.com']), [['go.example.com', 'idp.test'], ['example.com', 'idp.test']]));
check('redirect exception normalization keeps www and m as exact hosts',
  eq(normalizeRedirectPairs([['www.example.com', 'm.idp.test']], ['example.com']),
    [['www.example.com', 'm.idp.test']]));
check('redirect destination entry keeps the exact host from a pasted address',
  hostFromAddress('https://www.idp.test:443/sign-in', true) === 'www.idp.test' &&
  hostFromAddress('https://www.idp.test:443/sign-in') === 'idp.test');
check('redirect exception normalization keeps a shared hosting tenant exact',
  eq(normalizeRedirectPairs([['www.github.io', 'elsewhere.test']], ['www.github.io']),
    [['www.github.io', 'elsewhere.test']]));

// ---- 1. downloads ----
check('no tap, no user load: not asked for', h.downloadTapped(null, 0, false) === false);
check('typed or tapped navigation: asked for', h.downloadTapped(null, 0, true) === true);
check('tap inside the window: asked for', h.downloadTapped(500, 0, false) && h.downloadTapped(3000, 0, false));
check('old tap does not count', h.downloadTapped(3001, 0, false) === false);
check('a tap vouches for one download only', h.downloadTapped(100, 1, false) === false && h.downloadTapped(100, 1, true));
check('save sheet: only untapped is held back (a missing flag counts as tapped)', h.opensSaveSheet(true) && h.opensSaveSheet(undefined) && !h.opensSaveSheet(false));

// ---- 2. back ----
check('back: nearest user entry', h.backSteps([true, true, false, false], 3) === 2 && h.backSteps([true, true, true], 2) === 1 && h.backSteps([true, true, false, true], 3) === 2);
check('back: all earlier no-tap goes to the first', h.backSteps([false, false, false, false], 3) === 3 && h.backSteps([true, false, false], 2) === 2);
check('back: nothing behind is 0', h.backSteps([true], 0) === 0 && h.backSteps([], 0) === 0);
check('back: unknown flags count as made', h.backSteps([], 4) === 1 && h.backSteps([true], 3) === 1 && h.backSteps([], 1) === 1);
{
  const f = h.newHistoryFlags();
  h.historyVisited(f, 'https://a.test/', 0, true);
  h.historyVisited(f, 'https://a.test/b', 1, true);
  h.historyVisited(f, 'https://a.test/b#x', 2, false);
  h.historyVisited(f, 'https://a.test/b#y', 3, false);
  check('history: new entries take the flag', eq(f.made, [true, true, false, false]));
  h.historyVisited(f, 'https://a.test/b', 1, false);
  h.historyVisited(f, 'https://a.test/b#x', 2, true);
  check('history: Back and Forward keep stored flags', eq(f.made, [true, true, false, false]));
}
{
  const f = h.newHistoryFlags();
  h.historyVisited(f, 'https://a.test/', 0, true);
  h.historyVisited(f, 'https://a.test/1', 1, true);
  h.historyVisited(f, 'https://a.test/2', 2, false);
  h.historyVisited(f, 'https://a.test/1', 1, false);
  h.historyVisited(f, 'https://a.test/3', 2, true);
  check('history: a new entry after Back drops the forward ones', eq(f.made, [true, true, true]) && f.urls.length === 3);
}
{
  const f = h.newHistoryFlags();
  h.historyVisited(f, 'https://a.test/', 0, true);
  h.historyVisited(f, 'https://a.test/1', 1, false);
  h.historyVisited(f, 'https://a.test/1b', 1, false);
  const kept = eq(f.made, [true, false]);
  h.historyVisited(f, 'https://a.test/1c', 1, true);
  check('history: a replace keeps the flag and a tap wins', kept && eq(f.made, [true, true]));
}
{
  const f = h.newHistoryFlags();
  h.historyVisited(f, 'http://a.test/', 0, true);
  h.historyVisited(f, 'https://b.test/', 1, true);
  h.historySkipIfUrl(f, 'https://other.test/');
  const untouched = eq(f.made, [true, true]);
  h.historySkipIfUrl(f, 'https://b.test/');
  check('history: a failed https try becomes a Back skip, only when it is the current entry', untouched && eq(f.made, [true, false]));
}
{
  // The hijack: A typed, B tapped, then the page pushes C, D, E without a tap. Back from E goes to B in one press.
  const f = h.newHistoryFlags();
  [['https://s.test/', true], ['https://s.test/post', true], ['https://s.test/post#1', false], ['https://s.test/post#2', false], ['https://s.test/post#3', false]]
    .forEach(([u, m], i) => h.historyVisited(f, u, i, m));
  check('hijack: one Back press leaves the spam', h.backSteps(f.made, 4) === 3);
  // Fragment change from a tap is user-made.
  h.historyVisited(f, 'https://s.test/post#faq', 5, true);
  h.historyVisited(f, 'https://s.test/post#faq2', 6, false);
  check('tapped fragment change is a stop', h.backSteps(f.made, 6) === 1 && h.backSteps(f.made, 5) === 4);
}

// ---- 5. https first ----
const none = new Set();
check('https: plain http is upgraded, path and query kept', h.upgradeToHttps('http://example.com/a?b=1#c', none) === 'https://example.com/a?b=1#c' && h.upgradeToHttps('HTTP://example.com', none) === 'https://example.com');
check('https: port 80 is dropped, other ports stay http', h.upgradeToHttps('http://example.com:80/x', none) === 'https://example.com/x' && h.upgradeToHttps('http://example.com:8080/x', none) === null);
check('https: exemptions', [
  'https://example.com/', 'http://localhost/', 'http://192.168.1.5/', 'http://8.8.8.8/', 'http://[2001:db8::1]/', 'http://nas/', 'http://router.local/', 'http://user@example.com/', 'http://2130706433/', 'http://0x7f.1/',
].every((u) => h.upgradeToHttps(u, none) === null));
check('https: a host the user fell back on is not upgraded again', h.upgradeToHttps('http://example.com/', new Set(['example.com'])) === null);
check('https: host parsing', h.httpsHostOf('http://u:p@Example.com:8080/x') === 'example.com' && h.httpsHostOf('http://[2001:db8::1]:80/') === '2001:db8::1' && h.httpsHostOf('not a url') === null);
check('https: failure and loop', h.isUpgradeFailure('example.com', 'https://example.com/a') && h.isUpgradeFailure('example.com', 'https://www.example.com/') && !h.isUpgradeFailure('example.com', 'https://other.test/') && !h.isUpgradeFailure(null, 'https://example.com/')
  && h.isUpgradeLoop('example.com', 'http://example.com/') && h.isUpgradeLoop('example.com', 'http://www.example.com/x') && !h.isUpgradeLoop('example.com', 'https://example.com/') && !h.isUpgradeLoop('example.com', 'http://other.test/'));

// ---- 3. found-files hint ----
check('hint: due once, with files, tray closed', h.foundHintDue(2, 'idle', false) && !h.foundHintDue(0, 'idle', false) && !h.foundHintDue(2, 'shown', false) && !h.foundHintDue(2, 'done', false) && !h.foundHintDue(2, 'idle', true));
check('hint: waits until the page has loaded, so it never counts only the first file or two', !h.foundHintDue(1, 'idle', false, true) && h.foundHintDue(46, 'idle', false, false));
check('hint: copy is plain', h.foundHintText(1) === 'Maglev found 1 file on this page' && h.foundHintText(4) === 'Maglev found 4 files on this page' && h.FOUND_HINT_MS <= 8000);

// ---- the found-files note: spoken with the Found button on screen, shown with it hidden ----
const foundNote = h.foundNote ?? (() => undefined);
check('note: with the Found button on screen it is only spoken, whatever the switch says', foundNote({ showFilesButton: true, sayFilesFound: true }) === 'spoken' && foundNote({ showFilesButton: true, sayFilesFound: false }) === 'spoken');
check('note: with the button hidden it shows, and the switch turns it off', foundNote({ showFilesButton: false, sayFilesFound: true }) === 'shown' && foundNote({ showFilesButton: false, sayFilesFound: false }) === null);

// ---- Kotlin and screen wiring (source checks) ----
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const view = strip(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt'));
const store = strip(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MinerList.kt'));
const screen = read('app/browser.tsx');
check('kotlin: download event carries tapped, from the rule', /"tapped" to tapped/.test(view) && /DownloadRules\.tapped\(tapAge\(\), dlTapUses, pendingUserNav, /.test(view));
check('kotlin: Back uses BackRules over a history list and goBackOrForward', /BackRules\.steps\(history\.flags\(\), backForward\.currentIndex\)/.test(view) && /goBackOrForward\(-steps\)/.test(view));
check('kotlin: history is recorded from doUpdateVisitedHistory, not for reloads', /if \(url != null && !isReload\) recordHistory\(url\)/.test(view));
check('kotlin: canGoBack comes from the WebView, less the failed https tries',
  /"canGoBack" to \(customView != null \|\| canStepBack\(\)\)/.test(view) && /fun canStepBack\(\): Boolean = webView\.canGoBack\(\) && history\.hasStopBehind\(\)/.test(view));
check('kotlin: https-first on typed loads and link or redirect navigations', /httpsTryFor\(url\)/.test(view) && /httpsTryFor\(url, request\.method/.test(view) && /if \(httpsFirst\) HttpsFirst\.upgrade\(url, fallbackHostsInUse\(\), method\)/.test(view));
// loadUrl never reaches shouldOverrideUrlLoading, so a typed, deep-linked or held-redirect load is cleaned where the
// view starts it, before the https try; a link or a server redirect is cleaned in shouldOverrideUrlLoading.
check('kotlin: $removeparam cleans every top-level load the view starts, before the https try', (() => {
  const start = /private fun startLoad\(url: String, retry: ArchiveHandoff\.Link\? = null\): Boolean \{[\s\S]*?\n    \}/.exec(view);
  const begin = /private fun beginLoad\(url: String, retry: ArchiveHandoff\.Link\? = null\) \{[\s\S]*?\n    \}/.exec(view);
  const follow = /fun followRedirect\(raw: String, promise: Promise\) \{[\s\S]*?\n    \}/.exec(view);
  if (!start || !begin || !follow) return false;
  return /beginLoad\(withoutTracking\(url\)\)/.test(start[0]) &&
    /beginLoad\(withoutTracking\(url\), retry\)/.test(start[0]) &&
    /if \(retry != null\) return false[\s\S]*?FilterStore\.awaitPage/.test(start[0]) &&
    /val https = httpsTryFor\(url\)[\s\S]*?loadMain\(https \?: url, retry = retry\)/.test(begin[0]) &&
    // Right after a cold start the lists may still be loading: the load waits for them off the main thread.
    /if \(cleanable\(url\) && !FilterStore\.ready\(\)\) \{[\s\S]*?FilterStore\.awaitPage\(context\)[\s\S]*?token == startToken/.test(start[0]) &&
    /httpsTryFor\(url\)/.test(begin[0]) &&
    /val clean = withoutTracking\(url\)[\s\S]*?httpsTryFor\(clean\)/.test(follow[0]) &&
    /private fun withoutTracking\(url: String\): String = if \(cleanable\(url\)\) FilterStore\.rewriteUrl\(url, url\) \?: url else url/.test(view) &&
    /val clean = FilterStore\.rewriteUrl\(url, url\)/.test(view);
})());
check('kotlin: the fallback runs before the SSL refusal and only for the upgrade', (() => {
  const body = view.match(/^([ \t]*)override fun onReceivedSslError\(view: WebView, handler: SslErrorHandler, error: SslError\) \{[\s\S]*?^\1\}/m)?.[0] ?? '';
  return /if \(upgrade\?\.owns\(error\.url\) == true\) \{\s*fallBackToHttp\(error\.url\)\s*return/.test(body) &&
    body.indexOf('fallBackToHttp(') < body.indexOf('refuse(failed');
})());
// Match the closing brace at the callback's indentation so nested blocks and adjacent callbacks stay distinct.
const receivedError = view.match(/^([ \t]*)override fun onReceivedError\(view: WebView, request: WebResourceRequest, error: WebResourceError\) \{[\s\S]*?^\1\}/m)?.[0] ?? '';
const pageStarted = view.match(/^([ \t]*)override fun onPageStarted\(view: WebView, url: String\?, favicon: Bitmap\?\) \{[\s\S]*?^\1\}/m)?.[0] ?? '';
check('kotlin: only a current main-frame error can trigger fallback for a pending upgrade', (() => {
  const body = receivedError;
  return /if \(!request\.isForMainFrame\) return[\s\S]*?if \(!currentView\(view\)\) return[\s\S]*?if \(!pageCallbacks\.owns\(failed\) && !pageCallbacks\.matchesRedirect\(failed, view\.url, view\.originalUrl, request\.isRedirect\)\) return[\s\S]*?if \(pending != null && pending\.owns\(failed\)\)/.test(body);
})());
check('kotlin: a host that does not exist is reported plainly, never as a certificate problem, and a redirect hop never falls back to http', (() => {
  const body = receivedError;
  return /ERROR_HOST_LOOKUP/.test(body) && /!lookup \|\| \(!viaRedirect && HttpsFirst\.isUpgradeFailure\(pending\.host, failed\)\)/.test(body) && /onLoadError\(mapOf\("url" to failed, "kind" to kind\)\)/.test(body) && /lookup -> HttpsFirst\.notFoundReason\(viaRedirect\)/.test(body) && !/"ssl"/.test(body) && /redirectTarget = if \(request\.isRedirect\) uri\.toString\(\) else null/.test(view) &&
    /private fun beginLoad[\s\S]{0,400}redirectTarget = null/.test(view) && /redirectTarget = https\b/.test(view) && /redirectTarget = clean\b/.test(view);
})());
check('screen: a certificate refusal still shows the security banner and the dead not-found notices are gone', /e\.reason === 'ssl' \|\| e\.reason === 'local'/.test(read('app/browser.tsx')) && /sslRefused: \{ title: "Couldn't open this page securely"/.test(read('constants/copy.ts')) && !/notices\.browser\.notFound|notices\.browser\.redirectNotFound|d\.missing/.test(read('app/browser.tsx')) && !/redirectNotFound: "This site sent you/.test(read('constants/copy.ts')));
check('desktop: only the failed navigation settles and restores the viewport before notifying the screen',
  /if \(!pageCallbacks\.owns\(failed\) && !pageCallbacks\.matchesRedirect\([^\n]+\)\) return[\s\S]*?scanAfterLoad = false\s+navigationPending = false\s+applyViewport\(webView\)\s+onLoadError\(mapOf\("url" to failed, "kind" to kind\)\)\s+emitPage\(\)/.test(receivedError));
check('screen: a failed load is never recorded in History, and its error page clears when the next load starts', (() => {
  const start = pageStarted;
  const reset = /private fun resetPageState\([\s\S]*?\n    \}/.exec(view)?.[0] ?? '';
  return /skipRecord = [^;]*e\.loadFailed === true;/.test(read('app/browser.tsx')) &&
    /e\.loadFailed === false && \(!d\.loadRetrying \|\| e\.committed === true \|\| !e\.loading\)\) \{\s+d\.loadError = null;/.test(read('app/browser.tsx')) &&
    /val freshLoad = !redirectInFlight[\s\S]*redirectInFlight = false[\s\S]*resetPageState\(url, freshLoad\)/.test(start) &&
    /synchronized\(tracker\)[\s\S]*newNonce\(\)[\s\S]*if \(freshLoad\) loadFailed = false[\s\S]*mainRequests\.start/.test(reset) &&
    /mainRequests\.expect\(null\)\s+loadFailed = true\s+loading = false\s+progress = 100/.test(view);
})());
check('view: "committed" reports pageCommitted, only a load that has not failed commits, and the https fallback frees the Referer', (() => { const v = read(KOTLIN_VIEW); return /"committed" to pageCommitted/.test(v) && /if \(!loadFailed\) pageCommitted = true/.test(v) && /fun fallBackToHttp[\s\S]+?referrerSent = false\s+loadMain\(up\.httpUrl\)/.test(v); })());
check('screen: a retry that ends with no page and no error re-enables Try again', /e\.state === 'end' && getData\(id\)\.loadRetrying\) patch\(id, \(d\) => void \(d\.loadRetrying = false\)\)/.test(read('app/browser.tsx')));
check('view: offline maps to the offline kind for lookups, connects and IO, and a certificate or Safe Browsing failure keeps its own page (Safe Browsing as -16: WebViewClient.ERROR_UNSAFE_RESOURCE needs API 26)', (() => { const v = read(KOTLIN_VIEW); return /lookup && isOffline\(\) -> "offline"/.test(v) && /ERROR_CONNECT \|\| error\.errorCode == WebViewClient\.ERROR_IO ->\s+if \(isOffline\(\)\) "offline" else "refused"/.test(v) && /ERROR_FAILED_SSL_HANDSHAKE \|\| error\.errorCode == -16\) return/.test(v) && !/\bERROR_UNSAFE_RESOURCE\b/.test(v.replace(/\/\/.*$/gm, '')); })());
check('kotlin: fallback hosts live for the app session (companion set)', /private val httpsFallbackHosts[\s\S]{0,120}newSetFromMap/.test(view));
check('kotlin: the crash rebuild resets history and the upgrade', /history\.clear\(\)[\s\S]{0,80}upgrade = null/.test(view));
check('screen: an untapped download does not open the save sheet', /if \(!opensSaveSheet\(e\.tapped\)\) \{[\s\S]{0,400}DOWNLOAD_HELD_NOTICE[\s\S]{0,200}return;/.test(screen));
check('screen: what a page raises while the Found list is open is said in the list, not behind it', (() => {
  const raised = screen.slice(screen.indexOf('onDownloadRequest: (id, e) =>'), screen.indexOf('onPopupBlocked: (id, e) =>'));
  const newTab = screen.slice(screen.indexOf('const openTabChecked = useCallback('), screen.indexOf('// Loads an address in the active tab.'));
  return raised.length > 0 && !/showNotice\(/.test(raised + newTab) && (raised + newTab).match(/\bsay\(/g)?.length === 8;
})());
check('Found list: a note whose action ends goes with it', /expiresAt\?: number/.test(read('components/browser/useTrayNotes.ts')) && /setTimeout\(\(\) => end\(note\), Math\.max\(0, note\.expiresAt - Date\.now\(\)\)\)/.test(read('components/browser/useTrayNotes.ts')));
/** Runs the real hook behind the Found list's messages. `told` is every ordinary notice it raised, in order. */
function trayNotes() {
  const ts = require('typescript');
  const js = ts.transpileModule(read('components/browser/useTrayNotes.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const slots = [], told = [], timers = [], clock = { now: 1000 };
  let at = 0, effects = [], out;
  const slot = (make) => { const i = at++; return slots[i] ??= make(); };
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const showNotice = (n, ms) => told.push({ ...n, ms });
  const react = {
    useState: (first) => { const s = slot(() => ({ v: first })); return [s.v, (next) => { s.v = typeof next === 'function' ? next(s.v) : next; }]; },
    useRef: (first) => slot(() => ({ current: first })),
    useCallback: (fn, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) { s.v = fn; s.deps = deps; } return s.v; },
    useEffect: (run, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) effects.push(() => { s.off?.(); s.off = run(); s.deps = deps; }); },
  };
  const deps = { react, '../../context/EngineContext': { useEngineActions: () => ({ showNotice }) }, './FloatingSheet': { afterSheetCloses: (fn) => fn() } };
  const exports = {};
  require('vm').runInNewContext(js, { exports, require: (k) => deps[k], Date: { now: () => clock.now }, setTimeout: (fn) => timers.push(fn) });
  const draw = (open) => { for (let i = 0; i < 3; i++) { at = 0; effects = []; out = exports.useTrayNotes(open); effects.forEach((run) => run()); } return out; };
  return { draw, told, clock };
}
check('Found list: the same words waiting twice are said once, and a button is never dropped', (() => {
  const t = trayNotes();
  const { say, end } = t.draw(true);
  for (let i = 0; i < 10; i++) say({ message: 'held' }, 6000);
  say({ message: 'failed', keep: true, onAction() {} }, 8000);
  say({ message: 'failed', keep: true, onAction() {} }, 8000);
  const seen = [];
  for (let n = t.draw(true).note; n; n = t.draw(true).note) { seen.push(n.message); end(n); }
  return seen.join() === 'held,failed,failed';
})());
check('Found list: closing it tells what was never in view, and nothing twice', (() => {
  const t = trayNotes();
  const { say, noteSeen } = t.draw(true);
  const [read, busy] = [{ message: 'read' }, { message: 'adding', busy: true }];
  [busy, read, { message: 'drm' }, { message: 'in this list', closed: { message: 'open Files', actionLabel: 'Open', onAction() {} } }, { message: 'failed', keep: true, onAction() {} }].forEach((n) => say(n, 5000));
  t.draw(true);
  noteSeen(read);
  t.draw(false);
  t.draw(true);
  t.draw(false);
  // The one that failed takes the screen, so the others wait behind it; none replaces another.
  return t.told.map((n) => n.message).join() === 'failed,drm,open Files' && t.told[2].actionLabel === 'Open' && t.told.slice(1).every((n) => n.wait === true && !n.error);
})());
check('Found list: the list says which message was in view, and a held download has words for a closed list', /told\.current\.add\(inView\);\s*onNoteSeen\?\.\(inView\);/.test(read('components/browser/FoundTray.tsx')) && /onNoteSeen=\{noteSeen\}/.test(screen) && /say\(trayOpen \? \{ message: DOWNLOAD_HELD_LISTED, closed: held \} : held, 6000\)/.test(screen));
check('Found list: two messages with a button are both told, and a Retry only as long as it works', (() => {
  const t = trayNotes();
  const { say } = t.draw(true);
  const button = { keep: true, actionLabel: 'Retry', onAction() {} };
  // Each error takes the screen and the one before it waits behind, so the button that ends first has to be told last.
  say({ message: 'cut off', ...button, expiresAt: t.clock.now + 5000 }, 8000);
  say({ message: 'batch', ...button }, 8000);
  t.draw(true);
  t.clock.now += 3000;
  t.draw(false);
  const both = t.told.map((n) => [n.message, n.ms, n.error, !!n.onAction, n.expiresAt].join()).join(' ');
  const late = trayNotes();
  late.draw(true).say({ message: 'cut off', ...button, expiresAt: late.clock.now + 5000 }, 8000);
  late.draw(true);
  late.clock.now += 4900;
  late.draw(false);
  return both === 'batch,8000,true,true, cut off,2000,true,true,6000' && late.told.length === 1 && !late.told[0].onAction && !late.told[0].actionLabel && late.told[0].ms === 5000;
})());
check('notices: one that waits its turn never replaces another still in its time', /\(held \|\| noticeQueue\.current\.length > 0 \|\| \(next\.wait && left > 0\)\)/.test(read('context/EngineContext.tsx')));
check('screen: the hint shows once per page and ends with the tray or a timer', /foundHintDue\(foundCount, data\.hint, trayOpen, pageLoading\)/.test(screen) && /const pageLoading = page\?\.loading === true/.test(screen) && /FOUND_HINT_MS/.test(screen) && /d\.hint = 'idle'/.test(screen));
check('screen: the note follows live settings and stays silent while a page is covered', /const note = pageCovered \? null : foundNote\(\{ \.\.\.prefs, showFilesButton: prefs\.showFilesButton \|\| prefs\.toolbarShortcut === 'found' \}\)/.test(screen) && /const hintShown = note === 'shown' && /.test(screen) && /if \(!note \|\| !hasPage \|\| !foundHintDue\(/.test(screen) && /\}, \[note, showPages, hasPage, foundCount, data\.hint/.test(screen));
check('screen: pinned Found visibly displays the current count', /prefs\.toolbarShortcut === 'found' && foundCount > 0/.test(screen) && /styles\.shortcutCount/.test(screen));
check('screen: the spoken note says the same sentence once per page, only with the page in front', /if \(note === 'spoken'\) \{\s*if \(!showPages\) return;\s*announceFound\(foundCount\);\s*patch\(activeId, \(d\) => void \(d\.hint = 'done'\)\);\s*return;/.test(screen) && /announceFound = \(count: number\) => AccessibilityInfo\.announceForAccessibility\(foundHintText\(count\)\)/.test(read('components/browser/FilesButton.tsx')));
check('event type has tapped', /tapped: boolean;/.test(read('modules/maglev-engine/src/MaglevBrowser.tsx')));
const browserPrefs = read('utils/prefs/browser.ts');
const browserProps = read('modules/maglev-engine/src/MaglevBrowser.tsx');
const tab = read('components/browser/TabWebView.tsx');
const browserModule = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
check('redirect switch: saved preferences tolerate older data and reach the native view',
  /strings\(o.redirectBlockHosts\)\.map\(redirectSiteKey\)/.test(browserPrefs) &&
  /redirectBlockHosts=\{prefs.redirectBlockHosts\}/.test(screen) && /redirectBlockHosts=\{redirectBlockHosts\}/.test(tab) &&
  /redirectBlockHosts\?: string\[\]/.test(browserProps) && browserModule.includes('Prop("redirectBlockHosts")'));
const overrideStart = view.indexOf('override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest)');
const overrideEnd = view.indexOf('override fun onReceivedError', overrideStart);
const mainOverride = view.slice(overrideStart, overrideEnd);
check('redirect switch: the main-frame callback stops the navigation and emits the site event',
  /NavRules\.blocksRedirect[\s\S]+?stopSiteRedirect\([^\n]+"redirect"/.test(mainOverride) &&
  /fun stopSiteRedirect[\s\S]+?emitBlocked\([^\n]+canOpenSiteRedirectOnce = canOpenOnce/.test(view));
check('app links pass the redirect rule before app navigation can start',
  /isAppScheme\(scheme\)[\s\S]+?NavRules\.blocksAppRedirect[\s\S]+?stopSiteRedirect\([^\n]+"app"[\s\S]+?handleAppNavigation/.test(mainOverride));
check('both app-link entry points check a web fallback before loading it',
  /fun openApp\([\s\S]+?blockAppFallback\(fallback, source\)[\s\S]+?"fallbackBlocked"/.test(view) &&
  /fun handleAppNavigation\([\s\S]+?!blockAppFallback\(fb, source\)[\s\S]+?cancelUpgrade\(\)[\s\S]+?withoutTracking\(fb\)[\s\S]+?httpsTryFor\(clean\)[\s\S]+?loadMain\(target, typed = false\)/.test(view) &&
  /fun blockAppFallback\([\s\S]+?NavRules\.blocksRedirect[\s\S]+?stopSiteRedirect\(url, "redirect", source, canOpenOnce = true/.test(view));
check('a saved pair matches with or without a leading www on either side, but not other subdomains',
  sameRedirectPair(['example.com', 'idp.test'], ['www.example.com', 'www.idp.test']) &&
  !sameRedirectPair(['example.com', 'idp.test'], ['example.com', 'm.idp.test']) &&
  eq(normalizeRedirectPairs([['example.com', 'idp.test'], ['www.example.com', 'www.idp.test']], ['example.com']), [['example.com', 'idp.test']]));
check('a typed address in another alphabet is saved in the ASCII form the browser reports',
  asciiAddress('münchen.de') === 'xn--mnchen-3ya.de' &&
  asciiAddress('https://BÜCHER.example/path') === 'https://xn--bcher-kva.example/path' &&
  asciiAddress('例え.jp') === 'xn--r8jz45g.jp' &&
  asciiAddress('example.com') === 'example.com');
check('an allowed pair also skips the cross-site hold for an untapped script navigation',
  /val held = !allowedOnce && !siteAllowsRedirect && scheme != "about"/.test(view));
check('saved destinations use the exact pair for app fallbacks as well as in-tab hops',
  /fun blockAppFallback\([\s\S]+?NavRules\.allowsRedirect\(from, to, redirectBlockHosts, redirectAllowPairs\)[\s\S]+?NavRules\.blocksRedirect/.test(view));
check('the main-frame filter receives the navigation state and the redirect rules share one tap decision',
  /pendingUserNav = request\.hasGesture\(\)[\s\S]+?mainFrameRefusal\(uri, asked = pendingUserNav && !request\.isRedirect\)/.test(mainOverride) &&
  (mainOverride.match(/trustTap\(/g) ?? []).length === 1);
check('no mock browser engine emits download requests', !/onDownloadRequest|BrowserDownloadRequest/.test(read('modules/maglev-engine/src/MaglevMockEngine.ts')));

// ---- 4. mining list ----
const miners = read('modules/maglev-engine/android/src/main/assets/miners.txt');
const lines = miners.split('\n');
const head = lines.filter((l) => l.startsWith('#')).join('\n');
const domains = lines.filter((l) => l && !l.startsWith('#'));
check('miners asset: header names source and MIT licence', /Source: https:\/\/raw\.githubusercontent\.com\/hoshsadiq\/adblock-nocoin-list\//.test(head) && /License: MIT/.test(head));
check('miners asset: declared count matches, valid unique domains', Number(/Domains: (\d+)/.exec(head)[1]) === domains.length && new Set(domains).size === domains.length && domains.length >= 100
  && domains.every((d) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(d)));
check('miners asset: well-known CoinHive hosts are listed', domains.includes('coinhiveproxy.com') && domains.includes('authedmine.com'));
check('miners: checked on every subresource before the ad-block switch, Allowed sites or a visit exemption', /ASSET = "miners\.txt"/.test(store)
  && /MinerList\.matcher\(\)\.matches\(host\)/.test(view) && view.indexOf('MinerList.matcher()') < view.indexOf('if (!filtersOn) return null'));
check('build script exists', fs.existsSync(path.join(ROOT, 'scripts/build-miners.js')));
check('Kotlin JVM test exists', fs.existsSync(path.join(ROOT, 'modules/maglev-engine/android/src/test/java/com/maglev/engine/browser/BrowserHardeningTest.kt')));

if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\ntest-browser-hardening: all checks passed');
