/**
 * Static checks for the browser: the Kotlin view, the module registration, the TS
 * binding and the bundled block list. Kotlin is never compiled locally (CI is the compiler), so this reads the source.
 *
 *   node scripts/test-browser-contract.js
 */
const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const ENGINE = 'modules/maglev-engine';
const BROWSER = `${ENGINE}/android/src/main/java/com/maglev/engine/browser`;
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const stripKotlinComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n     ${e.message}`);
  }
}

const view = stripKotlinComments(read(`${BROWSER}/MaglevBrowserView.kt`));
const turn = stripKotlinComments(read(`${BROWSER}/HttpAuthTurn.kt`));
const mod = stripKotlinComments(read(`${ENGINE}/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt`));
const ts = read(`${ENGINE}/src/MaglevBrowser.tsx`);
const scan = read(`${BROWSER}/PageScan.kt`);

// The events, commands, props and module functions the browser view exposes.
const EVENTS = ['onPage', 'onFound', 'onBlockedCount', 'onDownloadRequest', 'onMagnet', 'onRefused', 'onCrashed', 'onBlockedPage'];
const COMMANDS = ['goBack', 'goForward', 'reload', 'stop', 'loadUrl', 'scan', 'clearData', 'setVisitExempt', 'openAnyway', 'savePage'];
const PROPS = ['url', 'adBlock', 'allowAdsHosts', 'crossSiteAllowHosts', 'desktopMode'];
// The filter list functions live in FilterModulePart.kt (definition() is near the JVM method limit).
const MODULE_FUNCTIONS = ['clearBrowserData'];
const FILTER_FUNCTIONS = ['filtersConfigure', 'filtersStatus', 'filtersUpdateNow'];

check('repeat launch can leave Chromium cold only after a confirmed empty private profile sweep', () => {
  const support = stripKotlinComments(read(BROWSER + '/WebViewSupport.kt'));
  const profiles = stripKotlinComments(read(BROWSER + '/PrivateProfiles.kt'));
  const idle = support.split('fun warmWhenIdle(')[1].split('fun probe(')[0];
  assert(idle.includes('known == null && !unprobedLegacy() && PrivateProfiles.confirmedEmpty'));
  assert.match(idle, /ok = usable\(\)\s*} else \{\s*ok = probe\(\)\s*if \(ok\) PrivateProfiles\.sweep/);
  assert(idle.includes('settledListener?.invoke(ok)'));
  assert.match(profiles, /Os\.remove\(emptyFile\(c\)\.path\)\s*true\s*} catch \(e: ErrnoException\) \{\s*e\.errno == OsConstants\.ENOENT/);
  assert.match(profiles, /names\.none \{ isPrivateName\(it\) \}[\s\S]*?\.writeText\(installStamp/);
  assert.match(profiles, /readText\(\) == installStamp[\s\S]*?getOrDefault\(false\)/);
  assert.match(view, /if \(!PrivateProfiles\.invalidateEmpty\(context\)\) \{\s*privateRefused = true\s*return\s*}\s*val name = PrivateProfiles\.viewOpened\(\)\s*try \{\s*WebViewCompat\.setProfile\(w, name\)/);
});

check('a recovered WebView runs pending cleanup once on the main thread, including after a worker load', () => {
  const support = stripKotlinComments(read(BROWSER + '/WebViewSupport.kt'));
  const finish = support.split('private fun finishPendingSweep()')[1]?.split('fun loadedNow()')[0] ?? '';
  assert.match(support, /pendingSweep\.set\(Runnable \{ PrivateProfiles\.sweep\(app\) \}\)\s*finishPendingSweep\(\)/);
  assert.match(finish, /!loadedNow\(\).*return[\s\S]*?Looper\.myLooper\(\) != Looper\.getMainLooper\(\)[\s\S]*?post \{ finishPendingSweep\(\) \}\s*return[\s\S]*?pendingSweep\.getAndSet\(null\)/);
  assert.match(support, /private fun recordLoaded\(\)\s*\{\s*known = true\s*finishPendingSweep\(\)/);
  for (const method of ['probe', 'recheck', 'cookieManager']) {
    const body = support.split('fun ' + method + '()')[1]?.split('\n    }')[0] ?? '';
    assert(body.includes('recordLoaded()') && body.includes('loadedNow()'), method);
  }
});

check('desktop request identity is ready before a UA-triggered restart', () => {
  const helper = stripKotlinComments(read(BROWSER + '/BrowserDesktop.kt'));
  assert(/setUserAgentMetadata\(settings, hints\)[\s\S]*settings.userAgentString = agent/.test(helper));
  assert(/currentUserAgent = browserDesktop.agent\(desktopMode\)\s*browserDesktop.applyTo\(w, desktopMode, currentUserAgent\)/.test(view));
  assert(helper.includes('if (desktop) desktopHints(original) else original'));
});

check('shared desktop preference reconciles current and stale documents without racing navigation', () => {
  assert(read('app/browser.tsx').includes('desktopMode={desktop}'));
  assert(read('components/browser/TabWebView.tsx').includes('desktopMode={desktopMode}'));
  assert(view.includes('navigationPending = value != null'));
  const failure = view.split('override fun onReceivedError')[1].split('override fun onPageStarted')[0];
  assert.match(failure, /if \(!pageCallbacks\.owns\(failed\) && !pageCallbacks\.matchesRedirect\([^\n]+\)\) return[\s\S]*?scanAfterLoad = false\s+navigationPending = false/);
  assert(view.includes('if (matchesNavigation(url)) navigationPending = false'));
  assert(view.includes('FoundClassifier.navigationAddress(url) == FoundClassifier.navigationAddress(expected)'));
  assert(view.includes('if (loading || navigationPending || webView.url != null) applyViewport(webView)'));
  assert(view.includes('val idle = !loading && !navigationPending && webView.progress == 100'));
  assert.match(view, /applyViewport\(webView\)\s*applyDesktopMode\(webView\)\s*if \(queuedTraversal == pageCallbacks\.generation\) return\s+if \(idle && historyMode\.canReload\(webView\.copyBackForwardList\(\)\.currentIndex, webView\.url\)\) reloadMainFrame/);
  assert(/stopLoading\(\)\s*applyViewport\(webView\)/.test(view));
  assert(/fun injectScripts\(view: WebView\)\s*\{\s*applyViewport\(view\)/.test(view));
  assert(view.includes('if (desktopMode) BrowserDesktop.VIEWPORT else BrowserDesktop.RESTORE'));
});

check('theme rebuild restores desktop history only after WebView history succeeds', () => {
  const rebuild = view.split('private fun rebuildKeepingHistory()')[1].split('fun setDarkPages')[0];
  assert.match(rebuild, /val modes = historyMode.snapshot\(\)[\s\S]*swapWebView\(webView\)[\s\S]*restoreState\(bundle\)[\s\S]*if \(restored == null \|\| restored.size == 0\)[\s\S]*return[\s\S]*historyMode.restore\(modes\)/);
});

check('Back and Forward settle on matching history commits without a page finish', () => {
  for (const method of ['goBack', 'goForward']) {
    const body = view.split('fun ' + method + '() {')[1].split('\n    }')[0];
    assert.match(body, /expectMain\(backForward\.getItemAtIndex.*\?\.url\)\s+traversalMode = documentMode\s+.*webView\.go/);
  }
  assert.match(view, /private fun expectMain\(url: String\?\)\s*\{\s*navigationUrl = url\s+synchronized\(tracker\) \{\s*pageCallbacks\.begin\(url\)\s+mainRequests\.expect\(url\)\s+earlyRequests\.asked\(url, System\.currentTimeMillis\(\)\)\s*\}/);
  const history = view.split('override fun doUpdateVisitedHistory')[1].split('if (loading)')[0];
  assert.match(history, /\{\s*if \(!currentView\(view\)\) return\s+if \(!pageCallbacks\.history\(url, view\.url\)\) return\s+(?:\/\/[^\n]*\s+)*if \(!isReload && matchesNavigation\(url\)\) settleTraversal\(view\)/);
});

check('only a settled traversal with a changed identity can request one reload', () => {
  const settle = view.split('private fun settleTraversal')[1].split('\n    }')[0];
  assert.match(settle, /navigationPending = false\s+val served = traversalMode \?: return\s+traversalMode = null/);
  assert(settle.includes('served == desktopMode'));
  assert.match(settle, /mainHandler\.post[\s\S]*currentView\(view\)[\s\S]*generation == pageCallbacks\.generation[\s\S]*served != desktopMode[\s\S]*!loading && !navigationPending[\s\S]*historyMode\.canReload\(view\.copyBackForwardList\(\)\.currentIndex, view\.url\)[\s\S]*reloadMainFrame\(\)/);
  assert.match(view, /field = value\s+traversalMode = null/);
  assert.match(view, /if \(!pageCallbacks\.start\(url\)\) return\s+documentMode = desktopMode\s+traversalMode = null/);
});

check('cached desktop history uses the destination entry and waits for a visible, untouched page', () => {
  for (const step of ['- steps', '+ 1']) {
    assert(view.includes('historyMode.begin(backForward.currentIndex ' + step + ')'));
  }
  const finish = view.split('override fun onPageFinished')[1].split('override fun doUpdateVisitedHistory')[0];
  assert.match(finish, /acceptDocument[\s\S]*injectScripts\(view\)\s+if \(!loadFailed\) finishHistoryMode\(view, url\)/);
  assert.match(view, /historyOwner = historyMode.owner[\s\S]*historyMode.request\(url, request.method, historyOwner\)/);
  assert(view.includes('historyMode.touch()'));
  const correction = view.split('private fun finishHistoryMode')[1].split('private fun reloadMainFrame')[0];
  const [reload, fit] = correction.split('val fit = historyMode.readyFit ?: return');
  assert.match(reload, /if \(settled\(\) && historyMode\.dispatch\([^\n]+\)\) \{\s+reloadMainFrame\(historyCorrection = true\)/);
  assert.match(fit, /view\.postVisualStateCallback[\s\S]*if \(!settled\(\) \|\| !historyMode\.canFit\(fit,[^\n]+ return\s+view\.evaluateJavascript\("window\.visualViewport && window\.visualViewport\.width \/ window\.innerWidth"\)/);
  assert.match(fit, /if \(!settled\(\) \|\| !historyMode\.consumeFit\(fit,[^\n]+ return@evaluateJavascript[\s\S]*view\.zoomBy\(factor\)/);
  assert.doesNotMatch(fit, /\b(?:reloadMainFrame|reload|loadMain|loadUrl|postUrl)\s*\(/);
});

check('only a matching finish from the current WebView settles navigation', () => {
  assert.match(view, /override fun onPageFinished\(view: WebView, url: String\?\) \{\s*if \(!currentView\(view\)\) return\s+if \(!acceptDocument\(view, url\)\) return\s+if \(!loadFailed\) pageCallbacks\.commit\(\)\s+navigationPending = false/);
});

check('view is registered in MaglevEngineModule', () => {
  assert(/View\(MaglevBrowserView::class\)\s*\{/.test(mod), 'View(MaglevBrowserView::class) missing');
  assert(/class MaglevBrowserView\([^)]*\)\s*:\s*ExpoView\(/.test(view), 'MaglevBrowserView must extend ExpoView');
});

check('every event is declared natively, dispatched, and typed in the binding', () => {
  const eventsDecl = /View\(MaglevBrowserView::class\)\s*\{\s*Events\(([^)]*)\)/.exec(mod);
  assert(eventsDecl, 'Events(...) missing in the view definition');
  for (const e of EVENTS) {
    assert(eventsDecl[1].includes(`"${e}"`), `${e} not in Events(...)`);
    assert(new RegExp(`private val ${e} by EventDispatcher`).test(view), `${e} has no EventDispatcher in the view`);
    assert(new RegExp(`\\b${e}\\??:`).test(ts), `${e} missing in the TS binding`);
  }
});

check('every command is an AsyncFunction on the view and in the binding ref', () => {
  for (const c of COMMANDS) {
    assert(new RegExp(`AsyncFunction\\("${c}"\\)\\s*\\{\\s*view:`).test(mod), `${c} is not a view AsyncFunction`);
    assert(new RegExp(`\\b${c}\\(`).test(ts), `${c} missing in the TS binding`);
  }
});

check('every prop is declared natively and in the binding', () => {
  for (const p of PROPS) {
    assert(new RegExp(`Prop\\("${p}"\\)`).test(mod), `Prop ${p} missing`);
    assert(new RegExp(`\\b${p}\\??:`).test(ts), `${p} missing in the TS binding`);
  }
});

check('module functions exist natively and in the binding', () => {
  for (const f of MODULE_FUNCTIONS) {
    assert(new RegExp(`AsyncFunction\\("${f}"\\)\\s*\\{[^\\n]*promise`).test(mod), `${f} missing in the module`);
    assert(ts.includes(`'${f}'`), `${f} missing in the TS binding`);
  }
});

check('binding uses the native view manager and no fake data', () => {
  assert(/requireNativeViewManager<[^>]*>\('MaglevEngine', 'MaglevBrowserView'\)/.test(ts), 'requireNativeViewManager call');
  const { browserCopy } = require('../constants/browserCopy.ts');
  assert.strictEqual(browserCopy.fallback.unavailable, "The browser isn't available in this build.");
  assert.strictEqual(browserCopy.fallback.noWebView, "Maglev's browser needs Android System WebView or Chrome.");
  assert(
    /if \(!NativeBrowser \|\| noWebView\) \{\s*return \(\s*<View[^>]*>\s*<Text style=\{styles\.fallbackText\}>\{noWebView \? browserCopy\.fallback\.noWebView : browserCopy\.fallback\.unavailable\}/.test(ts),
    'the fallback view uses the copy for the reason the native view is unavailable',
  );
});

check('WebView settings', () => {
  assert(view.includes('setSupportMultipleWindows(true)'), 'setSupportMultipleWindows(true)');
  assert(view.includes('MIXED_CONTENT_NEVER_ALLOW'), 'MIXED_CONTENT_NEVER_ALLOW');
  assert(/mediaPlaybackRequiresUserGesture\s*=\s*true/.test(view), 'mediaPlaybackRequiresUserGesture = true');
  assert(/javaScriptCanOpenWindowsAutomatically\s*=\s*true/.test(view), 'javaScriptCanOpenWindowsAutomatically = true (untapped window.open reaches the pop-up policy)');
  assert(/allowFileAccess\s*=\s*false/.test(view), 'allowFileAccess = false');
  assert(/allowContentAccess\s*=\s*false/.test(view), 'allowContentAccess = false');
  assert(view.includes('setSafeBrowsingEnabled(true)'), 'safe browsing on');
  assert(/setAcceptThirdPartyCookies\(\w+, !blockThirdPartyCookies\)/.test(view), 'third-party cookies follow the Block cookies pref (default on)');
  assert(/blockThirdPartyCookies = true/.test(view), 'block third-party cookies is on by default');
});

check('cookies from other sites follow the site the tab goes to, before its page loads', () => {
  const body = (name) => view.split(name)[1].split('\n    }')[0];
  assert(body('private fun expectMain').includes('siteCookies.begin(url)'), 'every approved navigation moves the switch');
  const load = body('private fun loadMain');
  assert(load.indexOf('expectMain(url)') >= 0 && load.indexOf('expectMain(url)') < load.indexOf('webView.loadUrl'), 'before the load');
  assert(body('fun stop()').includes('siteCookies.stopped('), 'Stop takes it back');
  assert(body('private fun onDownload').includes('siteCookies.downloaded('), 'a download takes it back');
  assert(/onReceivedError[\s\S]{0,400}siteCookies\.ended\(/.test(view), 'a failed load takes it back');
  // A refused redirect ends under the refused address, so WebView's report can't take it back.
  const override = view.split('override fun shouldOverrideUrlLoading')[1].split('\n        }\n')[0];
  const refusals = override.split(/if \((?:request\.isForMainFrame && )?request\.isRedirect\) siteCookies\.refused\(\)/).slice(1);
  assert.equal(refusals.length, 3, 'each way a redirect is refused takes the navigation back');
  assert(/^\s+if \(request\.hasGesture\(\)\) onMagnet/.test(refusals[0]), 'a magnet link');
  assert(/request\.isForMainFrame && request\.isRedirect\) siteCookies\.refused/.test(override), 'a frame that gets one leaves the page alone');
  assert(/^\s+handleAppNavigation\(/.test(refusals[1]), 'another app, before the page the link offers instead can load');
  assert(/^\s+refuse\(uri\.toString\(\), reason\)/.test(refusals[2]), 'a refused address');
  assert(/siteCookies\.shows\(url\)\s+if \(!pageCallbacks\.start\(url\)\) return/.test(view), 'a late page start still counts');
  assert(/if \(siteCookies\.open\) cookies\.setAcceptThirdPartyCookies\(w, true\)/.test(view), 'a rebuilt WebView keeps it');
  assert.equal((view.match(/setAcceptThirdPartyCookies\(webView/g) || []).length, 1, 'one place moves a live tab');
});

check('Global Privacy Control', () => {
  assert(/globalPrivacyControl = true/.test(view), 'GPC is on by default');
  assert(/Sec-GPC"\s+to\s+"1"/.test(view), 'main-frame loads send Sec-GPC: 1');
  const gpc = /private const val GPC_SCRIPT = "([^"]+)"/.exec(view);
  assert(gpc, 'GPC_SCRIPT missing');
  assert(gpc[1].includes("Navigator.prototype,'globalPrivacyControl'") && gpc[1].includes("get:Object.getOwnPropertyDescriptor({get globalPrivacyControl(){return true}},'globalPrivacyControl').get"), 'navigator.globalPrivacyControl uses an ES6 object-literal getter');
  assert(!/Function\.prototype\.toString/.test(gpc[1]), 'no global Function.prototype.toString patching');
  // Execute GPC_SCRIPT against a stub Navigator to prove getter name and non-constructibility.
  class FakeNavigator {}
  vm.runInNewContext(gpc[1], { Navigator: FakeNavigator, Object });
  const desc = Object.getOwnPropertyDescriptor(FakeNavigator.prototype, 'globalPrivacyControl');
  assert.strictEqual(desc.get.call(new FakeNavigator()), true);
  assert.strictEqual(desc.get.name, 'get globalPrivacyControl');
  assert.throws(() => new desc.get(), TypeError);
  assert((stripKotlinComments(view).match(/webView\.loadUrl\(/g) || []).length === 2, 'every main-frame load goes through loadMain (its two loadUrl calls are the only ones)');
  assert(!/"DNT"|DNT:/i.test(stripKotlinComments(view)), 'the deprecated DNT header is not sent');
  assert(/globalPrivacyControl/.test(fs.readFileSync(path.join(ROOT, 'app/settings/browser-privacy.tsx'), 'utf8')), 'Settings has the switch');
});

check('onReceivedSslError cancels and reports ssl', () => {
  const m = /override fun onReceivedSslError[\s\S]*?\n        \}/.exec(view);
  assert(m, 'onReceivedSslError missing');
  assert(m[0].includes('handler.cancel()'), 'must call handler.cancel()');
  assert(!m[0].includes('handler.proceed()'), 'must never proceed');
  assert(m[0].includes('"ssl"'), 'must report reason ssl');
});

check('onRenderProcessGone returns true and recreates', () => {
  const m = /override fun onRenderProcessGone[\s\S]*?\n        \}/.exec(view);
  assert(m, 'onRenderProcessGone missing');
  assert(/return true/.test(m[0]), 'must return true');
  assert(view.includes('recreateAfterCrash') && view.includes('onCrashed('), 'recreate and emit onCrashed');
});

check('permissions, dialogs and file chooser are denied', () => {
  assert(/onPermissionRequest[\s\S]*?request\.deny\(\)/.test(view), 'request.deny()');
  assert(/onGeolocationPermissionsShowPrompt[\s\S]*?callback\.invoke\(origin, false, false\)/.test(view), 'geolocation denied');
  assert(!/request\.grant\(/.test(view), 'must never grant a permission');
  for (const d of ['onJsAlert', 'onJsConfirm', 'onJsPrompt']) {
    assert(new RegExp(`${d}[\\s\\S]*?result\\.cancel\\(\\)`).test(view), `${d} must cancel`);
  }
  assert(/onShowFileChooser[\s\S]*?onReceiveValue\(null\)/.test(view), 'no file chooser');
  for (const r of ['"permission"', '"popup"', '"scheme"', '"local"', '"ssl"']) assert(view.includes(r), `refusal reason ${r}`);
});

check('request interception fails blocked loads as a network error and counts per page', () => {
  assert(view.includes('shouldInterceptRequest'), 'shouldInterceptRequest');
  // fetch() must reject for a blocked host (blocker tests count only that), so the body is a stream whose available() throws.
  assert(/BLOCK_AS_NETWORK_ERROR\s*=\s*true/.test(view), 'network-error mode is on');
  assert(/WebResourceResponse\(null, null, FailingStream\(\)\)/.test(view), 'blocked load gets the failing stream');
  assert(/WebResourceResponse\("text\/plain", "utf-8", null\)/.test(view), 'the no-body 404 fallback stays one switch away');
  const stream = /class FailingStream : InputStream\(\) \{[\s\S]*?\n\}/.exec(view);
  assert(stream, 'FailingStream missing');
  assert(/override fun available\(\): Int = throw IOException\(/.test(stream[0]), 'available() throws');
  assert(/override fun read\(\): Int = -1/.test(stream[0]), 'read() is end of stream');
  // Frames fail too; the page's start script collapses the refused <iframe src> so no error page shows.
  const failed = /private fun failedLoad[\s\S]*?\n        \}/.exec(view);
  assert(failed, 'failedLoad missing');
  assert(/isFrameRequest\(headers\)/.test(failed[0]) && /"text\/html", "utf-8"/.test(failed[0]), 'a blocked frame gets an HTML page, not the failure');
  assert(!/noContent\(\)/.test(failed[0]), 'frames are not answered with an empty 204');
  assert(/fun isFrameRequest\(headers: Map<String, String>\?\): Boolean = RequestType\.isFrame\(headers\)/.test(view), 'a blocked frame is recognised the way its type is guessed');
  // WebView's intercepted headers usually lack Sec-Fetch-Dest, so a frame is also known by its navigation headers;
  // taken for `other`, a player's frame that a list allows only as `$subdocument` fails and its video never starts.
  const rtype = stripKotlinComments(read(`${BROWSER}/filters/RequestType.kt`));
  const isFrame = /fun isFrame\(headers: Map<String, String>\?\): Boolean \{[\s\S]*?\n    \}/.exec(rtype);
  assert(isFrame, 'RequestType.isFrame missing');
  assert(/"Sec-Fetch-Dest"[\s\S]*?"iframe"[\s\S]*?"frame"/.test(isFrame[0]), 'Sec-Fetch-Dest decides when WebView passes it');
  assert(/"Upgrade-Insecure-Requests"/.test(isFrame[0]) && /"application\/xhtml\+xml"/.test(isFrame[0]), 'navigation headers decide when it does not');
  assert(/first == "text\/html" -> return if \(isFrame\(headers\)\) listOf\("subdocument"\) else listOf\("other", "xmlhttprequest"\)/.test(rtype), 'an HTML request is a frame only when isFrame says so');
  // A player's playlist, segments and byte-range reads are tried as media and XHR, and blocked when one blocks and none has an
  // exception over it, so a list's typed player exception wins over an untyped domain rule while a typed block still holds.
  assert(/in media, in streams -> return PLAYER/.test(rtype) && /header\(headers, "Range"\) != null\) return PLAYER/.test(rtype), 'player requests are media or XHR');
  assert(/val types = RequestType\.candidates\(false, headers, url\)/.test(view) && /FilterStore\.candidates\(url, from, types, method\)/.test(view) && /if \(!verdict\.blocked\)/.test(view), 'blocked when a candidate blocks and none is excepted');
  assert(/val frame = frameSource\(request\.requestHeaders, page\)/.test(view) && /val from = if \(frame != null && type !in LOADED_BY_STYLESHEETS\) frame else source/.test(view), 'a cross-site frame\'s requests are judged against that frame');
  const main = view.slice(view.indexOf('if (blockingOn(host, snap.exemptSite))'), view.indexOf('val source = snap.docUrl'));
  assert(main.includes('FilterStore.check(url, url, "document"') && main.indexOf('CnameUncloak.prefetch(host)') > main.indexOf('FilterStore.check(url, url, "document"'), 'prefetch CNAMEs only for admitted main requests with blocking enabled');
  assert(/"media" !in types\) \{\s+for \(target in CnameUncloak\.targetsForRequest\(host, page\)/.test(view), 'a first-party video is not uncloaked into a third party');
  assert(/EMPTY_FRAME =[\s\S]*?background:transparent/.test(view), 'the frame page is transparent');
  const scripts = read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/CosmeticScripts.kt`);
  const bridge = read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/CosmeticBridge.kt`);
  assert(scripts.includes('b.blockFrame') && bridge.includes('fun blockFrame'), 'refused iframes are collapsed through a yes/no bridge call');
  assert(scripts.includes('b.blockBeacon') && bridge.includes('fun blockBeacon'), 'beacons are checked through a yes/no bridge call');
  // A $redirect stub is still served as a 200 the page can load, including redirect-only `script` lookup after blocking.
  // Which requests may be a script is RequestType.mayBeScript (RequestTypeTest): a player or an XHR gets the failure it handles.
  assert(/val stub = verdict\.replacement \{ RedirectResponse\.responseFor\(url, from, it, method\) \}\s*\?: if \(RequestType\.mayBeScript\(types, headers, method\)\) RedirectResponse\.responseFor\(url, from, "script", method\) else null\s*if \(!privateTab\) logBlocked\([^\n]*\)\s*return stub \?: failedLoad\(headers\)/.test(view), 'redirects first, then a script\'s stand-in for what may be a script, then failure');
  // What counts as the site's own XHR is RequestType.isFetch (RequestTypeTest): never the fallback guess, which is also how
  // a hidden tracker's script looks and would switch every $third-party rule off for it.
  assert(/val cnameFrom = if \(RequestType\.isFetch\(types, headers\)\) "https:\/\/\$target\/" else from/.test(view), 'only a sure XHR is judged as first-party under its CNAME');
  assert(/cnameVerdict\.replacement \{ RedirectResponse\.responseFor\(swapped, cnameFrom, it, method\)/.test(view), 'CNAME block checks redirect stubs on swapped target and cnameFrom');
  const redirect = stripKotlinComments(read(`${BROWSER}/filters/RedirectResponse.kt`));
  assert(/200,\s*"OK"/.test(redirect), 'redirect resources are a 200');
  // The page counter moves once per blocked sub-resource, in the view's own check only.
  const intercept = /override fun shouldInterceptRequest\(view: WebView[\s\S]*?\n        \}/.exec(view);
  assert(intercept, 'browser shouldInterceptRequest missing');
  assert(/val blocked = blockedAnswer\([\s\S]*?if \(blocked != null\) \{\s*blockedPage\.incrementAndGet\(\)\s*blockedTotal\.incrementAndGet\(\)/.test(intercept[0]), 'counted once per block');
  assert.strictEqual((view.match(/blockedPage\.incrementAndGet\(\)/g) || []).length, 1, 'one place counts a blocked load');
  assert(view.includes('blockedPage.set(0)'), 'blocked count resets per page');
  assert(/FLUSH_MS\s*=\s*250L/.test(view), 'batch every 250 ms');
});

check('a failed sub-resource never counts as a failed page', () => {
  const errs = view.match(/override fun onReceived(Http)?Error\([\s\S]*?\n        \}/g) || [];
  assert(errs.length >= 1, 'onReceivedError missing');
  for (const e of errs) assert(/if \(!request\.isForMainFrame\) return/.test(e), 'every error callback returns early for a sub-resource');
});

check('service workers go through the same block check, in every profile, without throwing', () => {
  assert(/ServiceWorkerController\.getInstance\(\)/.test(view) && /profile\?\.serviceWorkerController/.test(view), 'default and private profiles');
  assert(/setServiceWorkerClient\(serviceWorkerClient\(name\)\)/.test(view), 'client registered');
  assert(/if \(!watchedProfiles\.add\(name\)\) return/.test(view) && /catch \(t: Throwable\) \{\s*watchedProfiles\.remove\(name\)/.test(view), 'once per profile, and again when it failed');
  assert(/watchServiceWorkers\(w, profileName\)/.test(view), 'registered from createWebView');
  // WebView refuses setProfile once getProfile was called, and a tab learns that it is private after its WebView was built.
  const watch = /private fun watchServiceWorkers\([\s\S]*?\n        \}\n/.exec(view);
  assert(watch && /val profile = if \(ownProfile != null && [^\n]*MULTI_PROFILE\)\) WebViewCompat\.getProfile\(w\) else null/.test(watch[0]), 'getProfile only after setProfile');
  assert.strictEqual((view.match(/WebViewCompat\.getProfile\(/g) || []).length, 1, 'no other call can lock the profile');
  const client = /object : ServiceWorkerClient\(\) \{[\s\S]*?\n        \}/.exec(view);
  assert(client && /try \{\s*serviceWorkerAnswer\(request, profile\)\s*\} catch \(_: Throwable\) \{\s*null\s*\}/.test(client[0]), 'the client never throws');
  const answer = /private fun serviceWorkerAnswer[\s\S]*?\n        \}/.exec(view);
  // Which tabs a worker is judged by is WorkerJudge's, run by WorkerJudgeTest. The view hands over every open tab and does
  // what it says: an early return for want of a tab would let a miner through, which blockedAnswer checks first.
  assert(answer && /val tabs = liveViews\.filter \{ !it\.destroyed \}\s*\.map \{ WorkerTab\(WorkerJudge\.profileOf\(it\.profileName\), it\.pageState, it\.privateMode, it\.switches\) \}\s*val verdict = WorkerJudge\.judge\(tabs, profile, page\)/.test(answer[0]), 'every open tab is judged, under the profile it was given');
  assert(/return blockedAnswer\([^\n]*, verdict\.filtersOn, privateTab = verdict\.hidden\)/.test(answer[0]), 'same decision as the page');
  assert.strictEqual((answer[0].match(/\breturn\b/g) || []).length, 3, 'only a request with no web address is left unchecked');
  assert(/private fun blockingOn\(host: String\?, exempt: String\? = pageState\.exemptSite\): Boolean = switches\.blocks\(host, exempt\)/.test(view), 'a page\'s own requests follow the same switches');
  assert(view.includes('liveViews.add(this)') && view.includes('liveViews.remove(this)'), 'views join and leave the set');
});

check('a WebView gets its private profile before it is set up, never after', () => {
  // On a WebView that is set up already, setProfile numbers its start scripts anew, and a kept handle takes off another one.
  assert.strictEqual((view.match(/\bfun applyPrivate\(/g) || []).length, 1);
  assert.strictEqual((view.match(/\bapplyPrivate\(/g) || []).length, 3, 'called where a WebView is set up, and where there are no profiles');
  assert(/private fun configureWebView\(w: WebView\) \{\s*(?:\/\/[^\n]*\s*)*if \(privateMode\) applyPrivate\(w\)/.test(view), 'first thing in configureWebView');
  const set = /fun setPrivateMode\([\s\S]*?\n    \}\n/.exec(view);
  // Without profiles applyPrivate only writes the marker, which a WebView that is set up can take: no second one is built for it.
  assert(set && /when \{\s*restoreTried \|\| webView\.url != null -> rebuildForPrivacy\(\)\s*PrivateProfiles\.supportedAfterBuild\(\) -> swapWebView\(webView\)\s*(?:\/\/[^\n]*\s*)*else -> applyPrivate\(webView\)\s*\}/.test(set[0]), 'a new tab gets a new WebView where there are profiles, a loaded one its page again');
  assert(/if \(destroyed\) return\s+if \(value\) documentSession = privateSession/.test(set[0]), 'nothing touches a WebView whose rebuild failed');
  // A tab opened in the background is hidden while its WebView is swapped, and a paused WebView may not load its page.
  assert(/if \(!active\) \{\s*if \(firstLoadDone\) webView\.onPause\(\) else applyActive\(\)\s*\}/.test(view), 'a hidden tab still loads its first page');
});

check('scheme, magnet and local-network rules', () => {
  assert(/"magnet"/.test(view) && view.includes('request.hasGesture()'), 'magnet only on a gesture');
  assert(view.includes('LocalHost.isLanHost'), 'LAN rule');
  assert(view.includes('isTyped('), 'typed URLs may open LAN and blocked hosts');
});

check('fullscreen video uses the custom view callbacks', () => {
  assert(view.includes('onShowCustomView') && view.includes('onHideCustomView'), 'custom view callbacks');
});

check('popups use a capture view and need a user gesture', () => {
  assert(view.includes('onCreateWindow') && view.includes('WebViewTransport'), 'onCreateWindow with transport');
  assert(/handleNewWindow[\s\S]*?gesture[\s\S]*?onPopupBlocked|decide\(false, "window"\)/.test(view), 'untapped popup follows the policy');
});

check('the WebView is destroyed when the view is dropped', () => {
  assert(/OnViewDestroys\s*\{[^}]*destroyBrowser\(\)/.test(mod), 'OnViewDestroys calls destroyBrowser');
  assert(/\.destroy\(\)/.test(view), 'WebView.destroy()');
  assert(view.includes('removeJavascriptInterface'), 'bridge removed on destroy');
});

check('page scan bridge exposes exactly one method and validates input', () => {
  const bridge = /class PageScanBridge[\s\S]*$/.exec(scan)[0];
  assert.strictEqual((bridge.match(/@JavascriptInterface/g) || []).length, 1, 'one @JavascriptInterface');
  assert(scan.includes('MAX_REPORT_CHARS') && scan.includes('"n"'), 'size cap and nonce');
  assert(scan.includes('requestMediaKeySystemAccess'), 'EME detection');
  assert(/addJavascriptInterface\(bridge, PageScan\.BRIDGE_NAME\)/.test(view), 'only the scan bridge is added');
  // The one other interface is the file bridge (blob: and data: downloads). It takes a slice only for a job this side
  // accepted after the tap rule, and every call that starts or reports a job carries the view's key.
  assert(/addJavascriptInterface\(fileJobs\.bridge, PageFileJobs\.BRIDGE_NAME\)/.test(view), 'the file bridge is added by name');
  assert.strictEqual((view.match(/addJavascriptInterface\(/g) || []).length, 2, 'no other JS interface');
  const jobs = read(`${BROWSER}/PageFileJobs.kt`);
  assert(jobs.includes('it.state == State.ACTIVE && it.secret == secret'), 'a slice is taken only for an accepted job, with its secret');
  assert(jobs.includes('optString("k") == key'), 'a job starts only with the view key');
  assert(jobs.includes('host.userAsked(true)'), 'the download hold rule decides before anything is copied');
  assert(jobs.includes('MAX_BYTES') && jobs.includes('MAX_CHUNK_CHARS'), 'size caps');
  assert(view.includes('fileJobs.abortAll()'), 'a copy in flight is dropped on navigation and on destroy');
  assert(/if \(!take\(j\)\) return\s*finish\(part, j\.name, j\.mime, j\.size, j\.page\)/.test(jobs), 'only the job still owned by this page can complete');
  assert(/page = Any\(\)\s*jobs\.values\.toList\(\)\.also \{ jobs\.clear\(\) \}/.test(jobs), 'navigation retires pending UI completions as well as copying jobs');
  assert(/if \(host\.alive\(\) && page === opened\) host\.ready\(ReadyFile\([^\n]+\)\)\s*else HandOver\.discard\(url\)/.test(jobs), 'navigation after offer discards it without opening a sheet');
  // Blobs from script-made links: the hook is there before the page's scripts, keeps the blob (a revoked address cannot be
  // read), also sees synthetic click events, and only acts in the top frame.
  assert(/addDocumentStartJavaScript\(w, fileJobs\.script\(\)/.test(view), 'the file hook is a document-start script');
  assert(jobs.includes('URL.createObjectURL = function') && jobs.includes('S.blobs[url]'), 'the blob is kept when its address is made');
  assert(jobs.includes('EventTarget.prototype.dispatchEvent') && jobs.includes('HTMLAnchorElement.prototype.click'), 'both ways a script clicks a link are seen');
  assert(jobs.includes('window.top !== window'), 'only the top frame is hooked');
  assert(!/var B = window\.MaglevFileBridge/.test(jobs), 'the bridge is looked up at each call, not once at install');
  // A failed phone check must be readable: pull request builds log each step of a page-built file, whether the hook and
  // bridge are in the page after a load, and the page's own script errors. The released app writes none of it.
  assert(/fun trace\(line: String\)/.test(jobs) && jobs.includes('blob reported by the page') && jobs.includes('blob refused: '), 'each step of a page-built file is traced');
  assert(/override fun trace\(line: String\) \{\s*if \(prBuild && !fromPrivate\(\)\) Log\.i\(FILE_TAG, line\)/.test(view), 'tracing is for pull request builds only, and never of a private page');
  assert(/onConsoleMessage[\s\S]{0,160}if \(prBuild &&/.test(view) && view.includes('traceFileHook(view)'), 'page errors and the hook check are logged in pull request builds only');
});

check('the browser loads its filters on demand and the first page waits for them', () => {
  const store = stripKotlinComments(read(`${BROWSER}/filters/FilterStore.kt`));
  const part = stripKotlinComments(read(`${ENGINE}/android/src/main/java/com/maglev/engine/FilterModulePart.kt`));
  assert(!/FilterStore\.(warm|prepare)/.test(mod), 'module startup must leave the filter engine cold');
  assert(/fun configure\([^{]*\) \{\s*prepare\(context, load = false,/.test(store), 'startup only reads the switches');
  assert(/AsyncFunction\("filtersStatus"\)[\s\S]*?FilterStore\.warmForSettings\(c\)/.test(part), 'opening filter settings still requests the lists');
  assert(view.includes('FilterStore.warm(context)') && view.includes('FilterStore.awaitPage(context)'), 'the browser warms and waits');
  assert(/fun awaitPage\(context: Context\): Boolean \{[^}]*warm\(context\)/.test(store), 'a direct first request starts the load');
  assert(/fun update\(context: Context,[\s\S]*?prepare\(context, load = true, deferred = false\)/.test(store), 'manual and eligible background updates start the engine');
});

check('filter lists: functions, https only, atomic generations, 10 MB cap, 30 s timeouts', () => {
  const part = stripKotlinComments(read(`${ENGINE}/android/src/main/java/com/maglev/engine/FilterModulePart.kt`));
  for (const f of FILTER_FUNCTIONS) {
    assert(part.includes(`AsyncFunction("${f}")`), `${f} not in FilterModulePart.kt`);
    assert(ts.includes(`'${f}'`), `${f} missing in the TS binding`);
  }
  assert(/filterFunctions \{ context \}/.test(mod), 'definition() calls filterFunctions');
  assert(/"onFilterStatus"/.test(mod), 'onFilterStatus is a module event');
  const fetch = read(`${BROWSER}/filters/FilterFetch.kt`);
  const store = read(`${BROWSER}/filters/FilterStore.kt`);
  assert(/TIMEOUT_MS\s*=\s*30_000/.test(fetch) && fetch.includes('connectTimeout') && fetch.includes('readTimeout'), '30 s timeouts');
  assert(/MAX_BYTES\s*=\s*10 \* 1024 \* 1024/.test(fetch), '10 MB cap');
  assert(fetch.includes('startsWith("https://"'), 'https only');
  assert(store.includes('fd.sync()') && store.includes('renameTo'), 'tmp + fsync + rename');
  for (const c of ['NETWORK', 'HTTP_STATUS', 'LIST_INVALID', 'LIST_TOO_LARGE']) assert(fetch.includes(`"${c}"`), `${c} code`);
  assert(store.includes('BrowserGovernance.blockedReason'), 'governance check');
  // A download's or an update's compile runs beside the engine in use, so the page's 10 s must not throw it away: a
  // slow phone then downloaded and compiled the same list at every start. One that still fails says so on its row.
  assert(/BACKGROUND_BUDGET_MS = 120_000L/.test(store) && /kind == "download" \|\| kind == "update" -> BACKGROUND_BUDGET_MS/.test(store), 'a download or update compile has its own limit');
  assert(/associateWith \{ "load" \}/.test(store), 'a list that could not be loaded is marked on its row');
  // Only the engine refusing the texts marks a list: a timeout or a file error (a full disk) is no verdict on it, and
  // Maglev's own rule would otherwise never switch a default list on again.
  assert(/val listAtFault = !canary && code !in setOf\(/.test(store) && /notLoaded\.isNotEmpty\(\) && listAtFault/.test(store), 'only a compile the engine refused marks a list load');
  // The load marks outlive the process and a switch of another list; only switching that list on again clears one.
  assert(/putString\("loadFailed"/.test(store) && /getString\("loadFailed"/.test(store) && /if \(why == "load"\) id !in switchedOn else id in next/.test(store), 'load marks are saved and cleared only by switching that list on');
  // A list's compile that didn't finish is counted when it starts, saved at once (Android may close Maglev during it),
  // and after two of them its download waits, longer each time, so the every-start loop can't come back.
  assert(/count = staged\.keys - \(base\?\.have/.test(store) && /!countTriesLocked\(count\) -> "unsaved"\s+else -> \{\s+rustCompiles\+\+/.test(store) && /saveMarksLocked\(now = true\)/.test(store) && /if \(now\) ed\.commit\(\)/.test(store), 'a download compile is counted as it starts');
  // On a full disk the count can't be saved. A compile that then closed Maglev would run again at every start.
  assert(/return if \(now\) ed\.commit\(\)/.test(store) && /if \(!saveMarksLocked\(now = true\)\) return false/.test(store), 'a compile whose try could not be saved does not start');
  const aside = stripKotlinComments(read(`${BROWSER}/filters/SetAside.kt`));
  assert(/!SetAside\.due\(retry\[it\], now\)/.test(store) && /associateWith \{ [^\n]*SetAside\.counted\(retry\[it\], now\)/.test(store) && /if \(n < TRIES\) 0L else now \+ waitMs\(n\)/.test(aside) && /const val TRIES = 2\b/.test(aside) && /LONGEST_WAIT_DAYS = 30L/.test(aside), 'after its tries a list waits a day, then longer');
  // At most two compiles run in Rust at once, given-up ones included (each holds every list's rules): a run of switches
  // can't pile them up. A rebuild waits the page's budget for a slot, a download or update first waits (capped) for
  // every given-up one, and the count starts and ends around the native call. The model is specs/filter-lists
  // (TwoCompilesAtMost).
  assert(/MAX_RUST_COMPILES = 2\b/.test(store), 'the cap is two');
  const gate = (/val gate = synchronized\(lock\) \{[\s\S]*?\n        \}\n/.exec(store) || [''])[0];
  assert(/if \(queued\) BACKGROUND_BUDGET_MS else BUDGET_MS/.test(gate) && /val full = rustCompiles >= MAX_RUST_COMPILES/.test(gate), 'a compile waits for a slot, within its budget');
  assert(/if \(full && left <= 0 && !floorOnly\) break/.test(gate) && /rustCompiles >= MAX_RUST_COMPILES -> "full"/.test(gate) && /else -> \{[\s\S]*rustCompiles\+\+/.test(gate), 'it starts only below the cap, or fails when its wait runs out');
  assert(/if \(gate == "full" \|\| gate == "unsaved"\) \{[\s\S]{0,300}compileFailed\(e, staged\.isNotEmpty\(\), canary = false\)/.test(store), 'a compile that got no slot, or whose try was not saved, fails like one out of time');
  assert(/finally \{\s+synchronized\(lock\) \{\s+rustCompiles--\s+lock\.notifyAll\(\)/.test(store), 'each compile that ends in Rust frees its slot and wakes the waiting one');
  assert(/val r = compileRound\(e, kind, floor, b, staged, w, n\)\s+n = emptySet\(\)/.test(store), 'a second round asks for a slot again and counts no second try');
  // A file error is the phone's trouble; FILTERS_FORMAT from a compile is the read-back of what Rust just wrote from
  // these texts, so it is the list's. A try a switch cancelled is taken back; a list that no longer exists keeps no
  // marks.
  assert(/code !in setOf\("FILTERS_UNREADABLE", "FILTERS_WRITE"\)/.test(store) && /if \(job == "compile"\) uncountLocked\(\)/.test(store) && /FilterCatalog\.isCatalogId\(id\)/.test(store), 'refusals, cancelled tries and removed lists are handled');
  // Update now during a download's compile (a wait for a slot, then the compile) waits for it instead of saying blocking
  // is busy.
  assert(/budget = 2 \* BACKGROUND_BUDGET_MS \+ 3 \* BUDGET_MS/.test(store), 'Update now waits out a download compile');
  assert(/failed === 'load'/.test(read('app/settings/browser-blocklists.tsx')) && /l\.failed === 'load' && autoThisRun\.has/.test(read('utils/filters/index.ts')), 'the row shows it and Maglev does not switch it on again at every start');
});

check('the APK carries the nine filter lists, eight fetched at build time, one copied from the repo', () => {
  const script = read('scripts/build-filter-lists.js');
  for (const id of ['easylist', 'easyprivacy', 'ubo-filters', 'ubo-privacy', 'ubo-badware', 'ubo-unbreak', 'ubo-quick-fixes', 'anti-adblock', 'maglev-fixes']) {
    assert(script.includes(`id: '${id}'`), `${id} not fetched`);
  }
  assert(!script.includes("id: 'hagezi-pro'"), 'hagezi-pro is optional and not bundled in the APK');
  const catalog = read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/FilterCatalog.kt`);
  assert(/FilterList\("hagezi-pro"[^\n]*,\s*false,/.test(catalog), 'hagezi-pro has bundled = false in FilterCatalog.kt');
  assert(/reasonOrder[^=]*=\s*listOf\([^\n]*"hagezi-pro"/.test(catalog), 'hagezi-pro stays in reasonOrder for existing installs');
  assert(/FilterList\("ubo-quick-fixes"[^\n]*fastRefresh = true/.test(catalog), 'ubo-quick-fixes uses fastRefresh');
  // About 40% of what the list holds, on the phone and in the build: a copy cut short is refused, and never ships.
  const floors = [/FilterList\("ubo-quick-fixes"[^\n]*\), (\d+), fastRefresh/.exec(catalog), /id: 'ubo-quick-fixes'[^\n]*min: (\d+)/.exec(script)].map((m) => Number(m?.[1]));
  assert(floors.every((n) => n >= 200), `a quick fixes list under 200 rules is refused, got ${floors}`);
  const store = read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/FilterStore.kt`);
  assert(/filterKeys \{ id -> FilterCatalog\.builtIn\(id\)\?\.fastRefresh != true \}/.test(store), 'deferredUpdate excludes fastRefresh lists');
  // A fallback copy, or an answer that changes nothing, leaves the lists' own times old: the last run has a time of its
  // own, or a 2 GB phone asks for every list again at each start.
  assert(/if \(!outcome\.stale && outcome\.reached\)[^\n]*putLong\("checkedAt", System\.currentTimeMillis\(\)\)/.test(store) && /FilterFetch\.fetch\([^\n]*\n\s+\}\n\s+o\.reached = true/.test(store) && /listOfNotNull\(newest, checked\)\.any \{ it <= now && now - it < DAY_MS \}/.test(store), 'a run that got answers counts for a day');
  assert(/jobKind = "quickFix"/.test(store), 'the quick-fix check is a job of its own kind');
  // After the APK's texts took over at start, the other lists that are on are fetched right away, as after any start:
  // the wait after two unfinished tries is what ends a loop of compiles that kill Maglev. Left out, their rows would say on, with nothing under it.
  const live = (/private fun afterLiveLocked\(\) \{[\s\S]*?\n    \}\n/.exec(store) || [''])[0];
  assert(/val missing = enabled - a\.have/.test(live) && (live.match(/idleLocked\(\)/g) || []).length === 1, 'every engine that goes live fetches the lists it misses');
  // The 8-hour check of the quick fixes: a finished page starts it, because with Maglev closed no engine is loaded and a
  // timer would start the process for nothing.
  const bare = stripKotlinComments(store);
  const fn = (name) => (new RegExp(`fun ${name}\\([\\s\\S]*?\\n    \\}\\n`).exec(bare) || [''])[0];
  const worker = stripKotlinComments(read(`${ENGINE}/android/src/main/java/com/maglev/engine/lists/ListsUpdateWorker.kt`));
  assert((worker.match(/PeriodicWorkRequest\.Builder\(/g) || []).length === 1 && /1, TimeUnit\.DAYS/.test(worker), 'the daily job is the only timer for the lists');
  assert(/FilterStore\.pageFinished\(adBlock\)/.test(view) && /firstPage\.countDown\(\)\s+if \(blocking\) quickFixesSoon\(\)/.test(fn('pageFinished')) && /checkQuickFixes\(c\)/.test(fn('quickFixesSoon')), 'a finished page starts the check, when Block ads is on');
  const quick = fn('checkQuickFixes');
  for (const [gate, why] of [
    [/lowMemory\(c\) \|\| !ListsUpdater\.autoOn\(c\)\) return/, 'not on a 2 GB phone, nor with "Update lists automatically" off'],
    [/batteryLow\(c\) ->/, 'not on a low battery'],
    [/isActiveNetworkMetered ->/, 'not on a metered link'],
    [/BrowserGovernance\.blockedReason\(c\) \?: ListsUpdater\.quickFixHoldReason\(c\)/, 'not against Wi-Fi only or VPN only, nor after two compiles that never finished'],
    [/active == null \|\| job != "idle"\) return/, 'only beside an engine in use, with nothing else running'],
  ]) assert(gate.test(quick) && quick.search(gate) < quick.indexOf('runFetch('), `the quick-fix check runs ${why}`);
  assert(/fastRefresh == true/.test(fn('quickFixesDueLocked')) && /QuickFixes\.due\(/.test(fn('quickFixesDueLocked')) && /quickFixesDueLocked\(c\)/.test(quick), 'only the fast lists, and only when they are due');
  const fetched = fn('runFetch');
  assert(/if \(kind == "quickFix" && !checked\.changed\) \{\s+target\.delete\(\)\s+continue/.test(fetched), 'the same rules under a new date rebuild nothing');
  // The stop rule (specs/filter-lists/QuickFixStop.tla): a compile is counted as it starts in Rust and cleared only by an
  // answer within its time. Cleared when the job returned, a phone too slow for it never reached the two, and a process
  // that died while Rust still compiled was forgotten.
  const round = fn('compileRound');
  const [starts, ends] = ['true', 'false'].map((on) => `if (kind == "quickFix") ListsUpdater.markQuickFixRun(c, ${on})`);
  assert.strictEqual((bare.match(/markQuickFixRun\(/g) || []).length, 3, 'the count moves in three places only');
  assert(/pool\.submit<String> \{\s+try \{\s+if \(kind == "quickFix"\) ListsUpdater\.markQuickFixRun\(c, true\)\s+NativeCore\.nativeFiltersCompile\(/.test(round) && round.split(starts).length === 2, 'a compile is counted right before Rust begins, not while it waits for a slot');
  const late = (/catch \(_: TimeoutException\) \{[\s\S]*?\n        \} catch \(t: Throwable\) \{/.exec(round) || [''])[0];
  assert(/future\.get\(\)/.test(late) && /return "failed"/.test(late) && !late.includes('markQuickFixRun'), 'one whose time ran out stays counted, also when Rust ends later');
  const after = round.slice(round.indexOf(late) + late.length);
  assert(late && after.startsWith(`\n            ${ends}\n`) && after.split(ends).length === 3 && after.lastIndexOf(ends) < after.indexOf('JSONObject(answer)'), 'an answer in time clears the count, whatever it says');
  assert(!/markRun\(/.test(fetched + quick + round), 'and none of it counts against the daily job');
  assert(/if \(background != true\) ListsUpdater\.clearKilled\(c\)/.test(read(`${ENGINE}/android/src/main/java/com/maglev/engine/FilterModulePart.kt`)), 'only a tap on Update now begins the counts anew, not the daily update Maglev makes by itself');
  // A daily run that failed leaves "Couldn't update" on the row. It goes once the host has answered the 8-hour check, and
  // that check, which says nothing in Settings, never puts it there.
  assert(/if \(!fallback\) \{\s+noteAnswered\(c, list\)\s+o\.answered\.add\(id\)/.test(fetched) && /if \(kind == "quickFix"\) failedUpdate = failedUpdate - \(o\.answered - o\.refused - staged\.keys\)/.test(fetched), 'an answered check of the quick fixes ends "Couldn\'t update"');
  assert(/if \(jobKind != "quickFix"\) failedUpdate = failedUpdate \+ \(jobStagedIds/.test(fn('compileFailed')), 'a quick fix that fails a canary marks no row');
  // The fallback's copy is one to two days old, so it must not put back a list that went live since, nor look new.
  assert(/fallback = kind != "quickFix"/.test(fetched) && /if \(list\.pinnedFirst \|\| !fallback\) throw e/.test(read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/FilterFetch.kt`)), 'the 8-hour check never asks for the fallback copy');
  assert(/if \(fallback && !ListChange\.fallbackFits\(now, old\?\.updatedAt\)\) \{\s+o\.failed\.add\(id\)\s+FilterFetch\.hostOf\(list\.url\)\?\.let \{ o\.failedHosts\.add\(it\) \}\s+continue\s+\}/.test(fetched) && fetched.indexOf('fallbackFits(') < fetched.indexOf('FilterFetch.writeHashed(target)'), 'a fallback copy never replaces one that went live since it was made, and the update says the host didn\'t answer');
  assert(/if \(!fallback\) \{\s+noteAnswered\(c, list\)/.test(fetched) && /at = if \(fallback\) now - ListChange\.FALLBACK_AGE_MS else null/.test(fetched) && /m\.copy\(updatedAt = it\.at \?: now\)/.test(bare), 'a fallback copy is no answer of the host, and is not shown as just updated');
  // An app update with another engine format compiles the stored texts at start. When that takes over a page's wait, the
  // APK's texts take over; a list the APK doesn't carry must keep its text then and come back with no request. The
  // compile at start keeps the page's 10 s: a page would wait for a longer one.
  assert(/kind == "quickFix" -> BACKGROUND_BUDGET_MS\s+else -> BUDGET_MS/.test(bare), 'the compile at start keeps the limit of a page');
  const swapped = fn('swap');
  assert(/if \(a == null && floor && staged\.isEmpty\(\)\) keepTextsLocked\(c\)/.test(swapped) && swapped.indexOf('keepTextsLocked(') < swapped.indexOf('promote('), 'the texts only the old lists have are set aside before the APK\'s take over');
  assert(/dropKeptLocked\(promoted\.have\)/.test(swapped) && swapped.indexOf('dropKeptLocked(') > swapped.indexOf('active = promoted'), 'a text set aside goes once its list is live again');
  const start = fn('startFetchLocked');
  assert(/if \(held\) local \+ setAside else all\) - later/.test(start) && /\(all - local\)\.filter/.test(start) && /ids - local - setAside/.test(start), 'it needs no network, says no Downloading, and its unfinished compiles are counted');
  assert(/if \(old == null && kind == "download"\) synchronized\(lock\) \{ kept\[id\] \}/.test(fetched) && fetched.indexOf('kept[id]') < fetched.indexOf('FilterFetch.fetch(') && /Staged\(aside, at = aside\.updatedAt\)/.test(fetched), 'it is taken before any request, with its own time');
  assert(/kept = readKept\(c\)/.test(fn('loadKeptLocked')) && /loadKeptLocked\(c\)\s+dropKeptLocked\(kept\.keys - enabled\)/.test(fn('startUp')) && /dropKeptLocked\(before - next\)/.test(fn('applySwitches')), 'it outlives the process, and goes with its switch');
  assert(/a\?\.lists\?\.get\(id\) \?: kept\[id\]/.test(fn('statusLocked')), 'its row does not say it is missing');
  // Such a list was in use before, so nobody just switched it on: a compile that is too slow or finds no space must not
  // switch it off, whoever gives the change up. Every way to give one up goes through revertLocked, and it leaves the
  // kept lists on by name, also when the text itself was lost.
  assert(/enabled = a\.engine \+ \(enabled - \(a\.have \+ \(want - kept\.keys\)\)\)/.test(fn('revertLocked')), 'a list set aside at start is never switched off by Maglev');
  assert(/private var kept: Map<String, Meta\?>/.test(bare) && /o\.isNull\(id\) \|\| !File\(keptDir\(c\), "\$id\.txt"\)\.isFile\) null/.test(bare), 'a list whose text was lost is still known as one that was in use');
  assert(/loadKeptLocked\(c\)/.test(fn('startUp')) && /loadKeptLocked\(c\)/.test(fn('keepTextsLocked')), 'the lists set aside earlier are read before new ones are added');
  const failedCompile = fn('compileFailed');
  assert(/val aside = notLoaded intersect kept\.keys/.test(failedCompile) && /failedFirst \+ \(notLoaded - aside\)\.associateWith \{ "load" \}/.test(failedCompile) && /asideRefusedLocked\(aside\)/.test(failedCompile) && /ids\.associateWith \{ SetAside\.refused\(retry\[it\], now\) \}/.test(fn('asideRefusedLocked')), 'one the engine refuses waits a day and stays on');
  assert(/ids\.singleOrNull\(\)\?\.let \{ loseTextLocked\(it\) \}/.test(fn('asideRefusedLocked')) && /asideRefusedLocked\(aside\)/.test(fetched) && (bare.match(/loseTextLocked\(it\)/g) || []).length === 1, 'the text it refused is not tried again, and no other list set aside loses its text for it');
  // One list too big for the phone fails every compile it is part of, so which ones go together, and when, is one pure
  // function (SetAsideTest runs it); here only that nothing starts them without it.
  const tryAside = fn('startAsideLocked');
  assert(/val next = SetAside\.next\(/.test(tryAside) && /startFetchLocked\("download", next,/.test(tryAside) && (bare.match(/SetAside\.next\(/g) || []).length === 1 && /batteryLow = batteryLow\(c\)/.test(tryAside) && /mayDownload = mayDownloadAside\(asked = false\)/.test(tryAside) && /isActiveNetworkMetered/.test(fn('metered')) && /metered\(c\)/.test(fn('mayDownloadAside')), 'the lists set aside are chosen in one place, with the battery and the link');
  assert(/- failedFirst\.keys - tried/.test(tryAside) && /startAsideLocked\(tried \+ ids\)/.test(start), 'when one fails the next gets its turn, and none is tried twice in a row');
  assert(/kind == "download" && ended == "canary" && e == epoch/.test(fetched), 'a compile that ran out of time or space is no verdict on the file');
  // Its row shows rules only while it is in the engine or on its way into it. A rebuild for a switch cancels its compile, so
  // when that rebuild fails, or a page stops waiting for it, the compile starts again.
  assert(/private fun undoLocked\(\) \{\s+val rebuild = jobKind == "rebuild"\s+revertLocked\(\)\s+if \(rebuild\) afterLiveLocked\(\) else idleLocked\(\)/.test(bare) && (bare.match(/revertLocked\(\)/g) || []).length === 2 && [fn('awaitPage'), failedCompile].every((s) => /undoLocked\(\)/.test(s)) && (swapped.match(/undoLocked\(\)/g) || []).length === 2, 'what a failed rebuild cancelled starts again, whichever way it failed');
  assert(/id in waiting \|\| \(id in kept && id in enabled && a\?\.lists\?\.containsKey\(id\) != true && !comingLocked\(id\)\) -> "waiting"/.test(fn('statusLocked')) && fn('statusLocked').indexOf('-> "waiting"') < fn('statusLocked').indexOf('-> "update"'), 'a list set aside that nothing is compiling says it waits');
  const coming = (/private fun comingLocked\([\s\S]*?\n    \}\n/.exec(bare) || [''])[0];
  assert(/active == null -> true/.test(coming) && /job == "idle" -> false/.test(coming) && /job == "fetch" -> id in fetching/.test(coming) && /else -> jobKind == "rebuild" \|\| id in want/.test(coming), 'only the job that brings a list counts');
  // Its text is moved, not copied: that needs no space and no time under the lock pages wait on, and one text that can't be
  // moved loses only itself. The lists are named first, so Android can close Maglev at any step without one forgotten.
  const keep = fn('keepTextsLocked');
  assert(!/linkOrCopy|copyTo/.test(keep) && /!gen\.text\(it\)\.renameTo\(File\(keptDir\(c\), "\$it\.txt"\)\)/.test(keep) && keep.indexOf('saveKeptLocked(') < keep.indexOf('renameTo('), 'the texts are moved after their lists are named');
  // Before it is used it must be the text that passed its checks. When it only can't be put in the staging folder (a full
  // disk), it stays for the next try; a damaged one is downloaded, by the rules of a download.
  assert(/sha256\(it\) \} == aside\.sha/.test(fetched) && fetched.indexOf('== aside.sha') < fetched.indexOf('Staged(aside'), 'a text set aside is checked before it is compiled');
  assert(/target\.delete\(\)\s+synchronized\(lock\) \{ if \(id in kept\) waiting = waiting \+ id \}/.test(fetched) && /synchronized\(lock\) \{ loseTextLocked\(id\) \}\s+if \(!mayDownloadAside\(byHand\)\)/.test(fetched) && /runFetch\(e, ids, kind, user, byHand = user \|\| again\)/.test(start), 'a full disk keeps the text, a damaged one is downloaded, by one tap of Update now');
  // What nothing uses any more goes: files the manifest doesn't name, a text whose list the loaded engine has, and the
  // generation before, which at start is not the one in use.
  assert(/listFiles\(\)\?\.forEach \{ if \(it\.name !in named\) it\.delete\(\) \}/.test(fn('loadKeptLocked')) && /dropKeptLocked\(gen\.have\)\s+afterLiveLocked\(\)/.test(fn('startUp')) && /obsolete = root\(c\)\.listFiles\(\).orEmpty\(\)\.filter \{ it\.name\.startsWith\("gen-"\) && it != promoted\.dir \}[\s\S]*obsolete\.forEach \{ it\.deleteRecursively\(\) \}/.test(swapped), 'left-over texts are deleted');
  // Staying on, it would fail the daily update every day if it were compiled together with it.
  assert(/epoch to \(enabled - kept\.keys\)/.test(bare) && /failedFirst = failedFirst - kept\.keys\s+if \(byHand\) asked = kept\.keys/.test(fn('retryAsideLocked')) && (fn('update').match(/retryAsideLocked\(byHand = !background\)/g) || []).length === 1 && /startAsideLocked\(\)/.test(fn('update')) && /val others = missing - kept\.keys/.test(live), 'an update leaves it out, and it is tried on its own afterwards');
  // An update waits for the job that runs, then goes before the lists set aside. On a 2 GB phone the daily one waits the
  // same way, or a try that takes two minutes to fail would take its place at every start.
  const turn = fn('awaitTurnLocked');
  assert(/updatesWaiting\+\+/.test(turn) && /finally \{\s+updatesWaiting--/.test(turn) && /budget = 2 \* BACKGROUND_BUDGET_MS \+ 3 \* BUDGET_MS/.test(turn) && /if \(!awaitTurnLocked\(\)\)/.test(fn('update')) && /if \(!awaitTurnLocked\(\)\) return/.test(fn('deferredUpdate')) && /job != "idle" \|\| updatesWaiting > 0/.test(tryAside), 'a list set aside never takes the turn of an update');
  // Update now can't say "Up to date" beside a list that is on and blocks nothing; and it tries those lists even when
  // Wi-Fi only or VPN only forbids the update, as a text on the phone needs no request.
  assert(/unused\.isNotEmpty\(\) -> mapOf\("kind" to "waiting", "lists" to unused\.toList\(\)/.test(fn('resultOf')) && fn('resultOf').indexOf('"waiting"') < fn('resultOf').indexOf('"upToDate"') && /resultOf\(outcome, enabled - \(active\?\.have \?: emptySet\(\)\)\)/.test(fn('update')), 'lists that are on and not in use are not up to date');
  assert(/if \(!background\) synchronized\(lock\) \{\s+retryAsideLocked\(byHand = true\)\s+startAsideLocked\(\)/.test(fn('update')), 'a blocked Update now still tries the texts on the phone');
  // Leaving Maglev in the middle of a compile lets Android stop it, which is not the list's fault.
  assert(/mayStop = !keptRunning\(c\)/.test(tryAside) && /NoticeGate\.appInFront\(c\) \|\| MaglevTorrentService\.instance\?\.isForeground == true/.test(fn('keptRunning')) && /SetAside\.cutOff\(/.test(fn('cutOffLocked')) && /cutOffLocked\(\)/.test(fn('leftScreen')) && /== false\) cutOffLocked\(\)/.test(fn('countTriesLocked')) && /MaglevTorrentService\.instance\?\.isForeground == true\) return/.test(fn('leftScreen')), 'a try Android cut off is not counted');
  // A compile that ended, well or not, is no longer one that leaving Maglev can cut off.
  assert(/return "behind"/.test(fn('swap')) && /counted = null/.test(fn('swap')) && fn('swap').indexOf('return "behind"') < fn('swap').indexOf('counted = null') && fn('swap').indexOf('counted = null') < fn('swap').indexOf('promote('), 'a swap that fails ends the try too');
  // The lock is held while an engine loads, so the main thread never waits for it here.
  assert(/pool\.execute \{ synchronized\(lock\) \{ cutOffLocked\(\) \} \}/.test(fn('leftScreen')), 'leaving Maglev does not hold up the main thread');
  // Update now may come before the engine is loaded, and the lists set aside with it.
  assert(/loadKeptLocked\(it\)/.test(fn('retryAsideLocked')) && fn('retryAsideLocked').indexOf('loadKeptLocked(') < fn('retryAsideLocked').indexOf('asked = kept.keys'), 'Update now knows the lists set aside before the engine is loaded');
  assert(/OnActivityEntersForeground \{[^}]*FilterStore\.onScreen\(\)/.test(mod) && /OnActivityEntersBackground \{[^}]*FilterStore\.leftScreen\(\)/.test(mod) && /startAsideLocked\(\)/.test(fn('onScreen')), 'coming back on screen gives the lists set aside a turn');
  // Three days in a row: both ways a host says the copy in use is current end the wait of a held change, so one short
  // answer now and another next week is not three days of the same answer.
  const fetchJob = (/private fun runFetch\([\s\S]*?\n    \}\n/.exec(store) || [''])[0];
  assert((fetchJob.match(/noLongerHeld\(/g) || []).length === 2 && /if \(f\.text == null\) noLongerHeld\([^\n]*\n\s+val text = f\.text \?: continue/.test(fetchJob) && /sha == old\.sha\) \{\s+noLongerHeld\(/.test(fetchJob), 'a host that serves the copy in use again ends the wait of a held change');
  assert(/putLong\("holdSeen\.\$id", hold\.seen\)/.test(fn('saveHold')) && /getLong\("holdSeen\.\$id"/.test(fn('readHold')), 'the last such answer is saved, so two of them a week apart are not three days in a row');
  const lists = read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/ListChange.kt`);
  assert(/old\.fromApk && rules \* 4 < old\.rules \* 3/.test(lists), 'a first update of the quick fixes that drops over a quarter is held');
  assert(/before\.since <= now/.test(lists) && /now - before\.seen in 0\.\.MAX_GAP_MS/.test(lists), 'a wait goes on only from a time that has been, after no longer than a gap of two days');
  const checks = (/private fun checkList\([\s\S]*?\n    \}\n/.exec(store) || [''])[0];
  assert(/rules > old\.rules && wholeAgain\(c, list, file\)/.test(checks), 'a cut quick fixes list that is whole again is not held');
  assert(read('.gitignore').includes('modules/maglev-engine/android/src/main/assets/filters/'), 'the fetched lists are not committed');
  assert(read('.github/workflows/ci.yml').includes('node scripts/build-filter-lists.js'), 'CI fetches them');
});

check('filter prefetch is confined to adjacent installed direct updates', () => {
  const store = read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/FilterStore.kt`);
  const run = (/private fun runFetch\([\s\S]*?\n    \}\n/.exec(store) || [''])[0];
  assert(/\(response == null \|\| prefetch != null\) && kind == "update" && old != null && !list.pinnedFirst && next != null && allowed\(\)/.test(run), 'admit a single successor while consuming the matching direct response');
  assert(/nextOld != null && !nextList.pinnedFirst[\s\S]{0,200}!fromApk\(nextList, nextOld\)[\s\S]{0,100}FilterFetch.hostOf\(list.url\) != FilterFetch.hostOf\(nextList.url\)/.test(run), 'no request for local, pinned or same-host lists');
  assert(/val ready = pending\s+pending = null[\s\S]{0,180}val prefetch = response.takeIf \{ ready\?\.first == list \}/.test(run), 'consume only the matching response before opening the next slot');
  assert(/pending = nextList to FilterFetch.prefetch\(pool, staging, nextList, nextValidators, allowed\)/.test(run), 'the staged response uses the same network and epoch gate');
  assert(/finally \{\s+pending\?\.second\?\.close\(\)/.test(run), 'early exits discard prefetched responses');
});

check('the APK carries pinned scriptlet and redirect resources, and only uBO\'s own lists are trusted', () => {
  const lock = JSON.parse(read('scripts/filter-resources.lock.json'));
  assert(/^[0-9a-f]{40}$/.test(lock.ubo.commit) && /^[0-9a-f]{40}$/.test(lock.brave.commit), 'both sources are pinned to a commit');
  const script = read('scripts/build-filter-resources.js');
  assert(script.includes('filter-resources.lock.json'), 'the build reads the lock');
  assert(read('.gitignore').includes('assets/filter-resources.json'), 'the built resources are not committed');
  for (const wf of ['.github/workflows/ci.yml', '.github/workflows/release-apk.yml']) {
    assert(read(wf).includes('node scripts/build-filter-resources.js'), `${wf} builds them`);
  }
  const catalog = read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/FilterCatalog.kt`);
  const trusted = /val trustedIds: Set<String> = setOf\(([^)]*)\)/.exec(catalog);
  assert(trusted, 'FilterCatalog names its trusted ids');
  const ids = [...trusted[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort().join(',');
  assert(ids === ['ubo-badware', 'ubo-filters', 'ubo-privacy', 'ubo-quick-fixes', 'ubo-unbreak'].join(','), `only the five uBO lists are trusted, got ${ids}`);
  assert(read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/FilterStore.kt`).includes('"trusted", id in FilterCatalog.trustedIds'), 'compile marks them');
  // A list from uBlock Origin's catalog (a `ubo:` id) is downloaded on the phone and is never trusted.
  assert(!ids.includes('ubo:'), 'no catalog id is trusted');
  assert(/fun isTrusted\(id: String\): Boolean = id in trustedIds/.test(catalog), 'trust is only the fixed set');
  assert(/CATALOG_ID = Regex\("\^ubo:\[a-z0-9_-\]\{1,64\}\$"\)/.test(catalog), 'a catalog id has the ubo: prefix and a fixed shape');
  const rust = read('native/maglev-core/src/filters/mod.rs');
  assert(/filter\(\|s\| s\.trusted && !s\.id\.starts_with\("ubo:"\)\)/.test(rust), 'Rust refuses trust to a ubo: id even when marked');
  assert(read('native/maglev-core/src/filters/tests.rs').includes('a_catalog_list_is_never_trusted_even_when_marked'), 'and a Rust test holds it');
});

check("uBO's scriptlets become adblock-rust resources, pinned file by file", () => {
  const lock = JSON.parse(read('scripts/filter-resources.lock.json'));
  const files = Object.entries(lock.ubo.scriptlets || {});
  assert(files.some(([f]) => f === 'js/resources/scriptlets.js'), 'the lock pins the module graph root');
  assert(files.length >= 30 && files.every(([f, h]) => /^js\//.test(f) && /^[0-9a-f]{64}$/.test(h)), 'each scriptlet file has a SHA-256');
  // The trusted bit the build writes is the one the engine checks.
  assert(/pub const TRUSTED: PermissionMask = PermissionMask::from_bits\(1\);/.test(read('native/maglev-core/src/filters/mod.rs')), 'TRUSTED is bit 1');
  const { scriptletResources, importsOf, functionName } = require('./build-filter-resources.js');
  assert.deepStrictEqual(importsOf("import './a.js';\nimport {\n  b,\n  c,\n} from '../d.js';\nexport { e } from './e.js';\nconst f = 1;"), ['./a.js', '../d.js', './e.js']);
  assert.strictEqual(functionName('function setConstant(\n  ...args\n) {}'), 'setConstant');
  assert.strictEqual(functionName('class JSONPath {}'), null);
  const e = (name, code, more = {}) => ({ name, aliases: [], dependencies: [], world: 'MAIN', requiresTrust: false, code, ...more });
  const out = scriptletResources([
    e('safe-self.fn', 'function safeSelf() {}'),
    e('jsonpath.fn', 'class JSONPath {}'),
    e('unused.fn', 'function unused() {}'),
    e('json-prune.js', 'function jsonPrune() { new JSONPath(); }', { dependencies: ['jsonpath.fn'] }),
    e('set-constant.js', 'function setConstant(a, b) { safeSelf(); }', { aliases: ['set.js'], dependencies: ['safe-self.fn'] }),
    e('trusted-set-constant.js', 'function trustedSetConstant() {}', { requiresTrust: true }),
    e('prevent-clipboard-write.js', 'function preventClipboardWrite() {}', { requiresTrust: true }),
    e('trusted-create-html.js', 'function trustedCreateHTML() { createHtml(); }', { requiresTrust: true, dependencies: ['create-html.fn'] }),
    e('create-html.fn', 'function createHtml() {}'),
    e('trusted-replace-node-text.js', 'function trustedReplaceNodeText() {}', { requiresTrust: true, aliases: ['rpnt.js'] }),
    e('remove-class.js', 'function removeClass() {}', { world: 'ISOLATED' }),
    e('talks-to-extension.js', 'function x() { vAPI.messaging.send(); }'),
    e('needs-it.js', 'function y() {}', { dependencies: ['talks-to-extension.js'] }),
    e('needs-nothing-there.js', 'function z() {}', { dependencies: ['gone.fn'] }),
    e('arrow.js', '(a) => a'),
  ]);
  const by = Object.fromEntries(out.resources.map((r) => [r.name, r]));
  assert.deepStrictEqual(by['set-constant.js'].kind, 'template', 'a scriptlet is a template: callable, never a redirect body');
  assert.deepStrictEqual(by['set-constant.js'].aliases, ['set.js']);
  assert.deepStrictEqual(by['set-constant.js'].dependencies, ['safe-self.fn']);
  assert.strictEqual(Buffer.from(by['set-constant.js'].content, 'base64').toString(), 'function setConstant(a, b) { safeSelf(); }');
  assert.strictEqual(by['set-constant.js'].permission, undefined, 'an ordinary scriptlet needs no permission');
  assert.deepStrictEqual(by['safe-self.fn'].kind, { mime: 'fn/javascript' }, 'a helper is fn/javascript');
  assert.deepStrictEqual(by['jsonpath.fn'].kind, { mime: 'fn/javascript' }, 'a class helper is kept as it is');
  assert.strictEqual(by['trusted-set-constant.js'].permission, 1, 'an allowlisted privileged scriptlet keeps the trusted bit');
  assert.deepStrictEqual(out.trusted.sort(), ['trusted-set-constant.js']);
  // Privileged scriptlets off the allowlist are not converted at all, whatever their name, and so are their aliases.
  assert.deepStrictEqual(out.dropped, ['prevent-clipboard-write.js', 'trusted-create-html.js', 'trusted-replace-node-text.js']);
  assert(out.refused.includes('rpnt.js'), 'a dropped scriptlet refuses its aliases too');
  assert(!by['prevent-clipboard-write.js'] && !by['trusted-create-html.js'] && !by['trusted-replace-node-text.js']);
  // A helper only a dropped scriptlet needs, or that nothing needs, is left out; one a kept scriptlet needs stays.
  assert(!by['create-html.fn'] && !by['unused.fn'], 'unused helpers are left out');
  assert.deepStrictEqual(out.unused.sort(), ['create-html.fn', 'unused.fn']);
  // The real allowlist: nothing that writes markup, rewrites responses or evaluates strings.
  const { TRUSTED_ALLOWED, lockChanges } = require('./build-filter-resources.js');
  for (const n of TRUSTED_ALLOWED) {
    assert(!/create-html|replace|edit|prune|set-attr|clipboard|override|suppress|prevent-fetch/.test(n), `${n} must not be on the allowlist`);
  }
  assert.deepStrictEqual(lockChanges('x', { a: '1', b: '2' }, { b: '3', c: '4' }), ['- x a 1', '~ x b 2 -> 3', '+ x c 4']);
  assert(by['remove-class.js'] && out.isolated.includes('remove-class.js'), "uBO's isolated-world scriptlets run in the page's world");
  assert.deepStrictEqual(out.skipped.map((s) => s.name).sort(), ['arrow.js', 'needs-it.js', 'needs-nothing-there.js', 'talks-to-extension.js']);
  assert(by['jsonpath.fn'] && by['safe-self.fn'], 'helpers a kept scriptlet needs stay');
  assert(!by['arrow.js'] && !by['talks-to-extension.js'] && !by['needs-it.js'], 'skipped ones are not written');
});

check('the lock pins the redirect files, their index and Brave\'s file', () => {
  const lock = JSON.parse(read('scripts/filter-resources.lock.json'));
  assert(/^[0-9a-f]{64}$/.test(lock.ubo.redirectIndex), 'redirect-resources.js has a SHA-256');
  const files = Object.entries(lock.ubo.redirects || {});
  assert(files.length >= 30 && files.every(([, h]) => /^[0-9a-f]{64}$/.test(h)), 'each redirect file has a SHA-256');
  assert(files.some(([f]) => f === 'noop.js') && files.some(([f]) => f === '1x1.gif'), 'the common ones are there');
  assert(/^[0-9a-f]{64}$/.test(lock.brave.sha256), "Brave's resources.json has a SHA-256");
  const script = read('scripts/build-filter-resources.js');
  assert(/timeout: 60000/.test(script), 'the child Node has a time limit');
  assert(/process\.env\.CI/.test(script), '--update-lock refuses to run in CI');
});

/**
 * The resources to check: the built file when there is one (CI's MAGLEV_FILTER_RESOURCES, or the APK asset after a
 * build), else a few resources shaped the same way.
 */
function builtOrFixtureResources() {
  const asset = path.join(ROOT, `${ENGINE}/android/src/main/assets/filter-resources.json`);
  const file = process.env.MAGLEV_FILTER_RESOURCES || (fs.existsSync(asset) ? asset : null);
  if (file) return { from: file, list: JSON.parse(fs.readFileSync(file, 'utf8')) };
  const b64 = (t) => Buffer.from(t).toString('base64');
  return {
    from: 'fixture',
    list: [
      { name: 'safe-self.fn', aliases: [], kind: { mime: 'fn/javascript' }, content: b64('function safeSelf() { return { uboLog() {} }; }') },
      { name: 'set-constant.js', aliases: [], kind: 'template', content: b64("function setConstant(a = '', b = '') { safeSelf().uboLog(scriptletGlobals, a, b); }"), dependencies: ['safe-self.fn'] },
      { name: 'trusted-set-cookie.js', aliases: [], kind: 'template', content: b64('function trustedSetCookie(...args) { safeSelf(); }'), dependencies: ['safe-self.fn'], permission: 1 },
    ],
  };
}

check('the largest script a page can get parses: every scriptlet and helper in one wrapper', () => {
  const rs = read('native/maglev-core/src/filters/mod.rs');
  const notice = /pub const SCRIPTLET_NOTICE: &str = "([\s\S]*?)";/.exec(rs);
  assert(notice, 'mod.rs has the licence notice');
  assert(rs.includes(`format!("{SCRIPTLET_NOTICE}(function(){{\\n'use strict';\\nconst scriptletGlobals = {{}};\\n{script}\\n}})();\\n")`), 'the wrapper is the one this check rebuilds');
  const vm = require('vm');
  const { from, list } = builtOrFixtureResources();
  const text = (r) => Buffer.from(r.content, 'base64').toString('utf8');
  // adblock-rust's shape: each dependency's source once, then each call in its own try/catch.
  const fns = list.filter((r) => r.kind === 'template' || (r.kind && r.kind.mime === 'fn/javascript'));
  const calls = list.filter((r) => r.kind === 'template').map((r) => /^function\s+([^(){}\s]+)\s*\(/.exec(text(r)));
  assert(fns.length >= 3 && calls.every(Boolean), `${from}: every scriptlet is a named function`);
  const body = fns.map((r) => `${text(r)}\n`).join('') + calls.map((m) => `try {\n${m[1]}("a", "b", "c")\n} catch ( e ) { }\n`).join('');
  const script = `${notice[1]}(function(){\n'use strict';\nconst scriptletGlobals = {};\n${body}\n})();\n`;
  try {
    new vm.Script(script, { filename: 'worst-case-scriptlets.js' });
  } catch (e) {
    throw new Error(`${from}: ${e.message}`);
  }
  console.log(`     ${from}: ${fns.length} functions, ${calls.length} calls, ${(script.length / 1024).toFixed(0)} KB`);
  // Redirect files are not scriptlets: a `+js(...)` rule can't name one.
  for (const r of list) {
    if (r.kind && r.kind.mime === 'application/x-maglev-redirect-javascript') assert(!r.dependencies, `${r.name} is a plain redirect body`);
  }
});

check('Kotlin unit tests exist for the pure files', () => {
  for (const t of ['BlocklistTest', 'FoundClassifierTest', 'LocalHostTest']) {
    assert(fs.existsSync(path.join(ROOT, `${ENGINE}/android/src/test/java/com/maglev/engine/browser/${t}.kt`)), t);
  }
});

// The injected scripts run for real, in a fake page: the strings are cut out of the Kotlin source.
function injected(name) {
  const src = read(`${BROWSER}/filters/CosmeticScripts.kt`);
  const m = new RegExp(`private const val ${name} = """([\\s\\S]*?)"""`).exec(src);
  assert(m, `${name} missing in CosmeticScripts.kt`);
  assert(!m[1].includes('$'), `${name} has a $ that Kotlin would read as a template`);
  return m[1];
}

function fakePage({ blockSocket = () => false, blockBeacon = () => false, blockFrame = () => false, frames = [], bridgeless = false } = {}) {
  const log = { sockets: [], beacons: [], asked: [], observers: [], pending: [] };
  class FakeSocket {
    constructor(url, protocols) {
      this._url = String(url);
      this._l = {};
      this.protocol = protocols ? [].concat(protocols)[0] : '';
      this.readyState = 0;
      this.bufferedAmount = 0;
      this.binaryType = 'blob';
      log.sockets.push(this._url);
      // A refused socket ends the way a failed connection does: error, then close, on a later turn.
      if (this._url.startsWith('ws://127.0.0.1:1/')) log.pending.push(() => { this._fire('error'); this._fire('close'); });
    }
    get url() { return this._url; }
    addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f); }
    _fire(t) { (this._l[t] || []).forEach((f) => f({ type: t })); }
  }
  FakeSocket.CONNECTING = 0; FakeSocket.OPEN = 1; FakeSocket.CLOSING = 2; FakeSocket.CLOSED = 3;
  class FakeNavigator { sendBeacon(url) { log.beacons.push(String(url)); return true; } }
  const element = (tag, attrs) => {
    const style = {};
    return {
      nodeType: 1, localName: tag,
      style: {
        setProperty: (k, v, p) => { style[k] = `${v}${p ? ' !' + p : ''}`; },
        getPropertyValue: (k) => (style[k] || '').replace(/ !.*$/, ''),
        getPropertyPriority: (k) => ((style[k] || '').includes(' !') ? (style[k] || '').split(' !')[1] : ''),
        removeProperty: (k) => { delete style[k]; },
        got: style,
      },
      getAttribute: (k) => (k in attrs ? attrs[k] : null), querySelectorAll: () => [],
      setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; }, attrs,
    };
  };
  const made = frames.map((f) => element(f.tag || 'iframe', { src: f.src }));
  const root = { nodeType: 1, localName: 'html', firstElementChild: made[0] || null, querySelectorAll: () => made };
  const window = { WebSocket: FakeSocket, Navigator: FakeNavigator };
  const bridge = bridgeless ? {} : {
    blockSocket: (...a) => { log.asked.push(['socket', ...a]); return blockSocket(...a); },
    blockBeacon: (...a) => { log.asked.push(['beacon', ...a]); return blockBeacon(...a); },
    blockFrame: (...a) => { log.asked.push(['frame', ...a]); return blockFrame(...a); },
  };
  const ctx = vm.createContext({
    window, Navigator: FakeNavigator, URL, Proxy, Reflect, WeakMap, bridge,
    location: { href: 'https://page.test/dir/index.html' },
    document: { baseURI: 'https://page.test/base/', documentElement: root },
    MutationObserver: class { constructor(cb) { this.cb = cb; log.observers.push(this); } observe() {} },
  });
  const run = (...names) => vm.runInContext(`(function(){ var b = bridge;\n${names.map(injected).join('\n')}\n})()`, ctx);
  return { window, log, run, FakeNavigator, made, element, ctx };
}

check('injected WebSocket wrapper: a blocked socket looks like a failed real one', () => {
  const p = fakePage({ blockSocket: (u) => u === 'wss://ads.test/feed' });
  p.run('SOCKETS');
  const W = p.window.WebSocket;
  const s = new W('wss://ads.test/feed');
  const events = [];
  s.addEventListener('error', () => events.push('error'));
  s.addEventListener('close', () => events.push('close'));
  p.log.pending.forEach((f) => f());
  assert.deepStrictEqual(events, ['error', 'close']);
  assert.strictEqual(s.url, 'wss://ads.test/feed');
  assert.deepStrictEqual(p.log.sockets, ['ws://127.0.0.1:1/'], 'nothing is aimed at the blocked address');
  assert(s instanceof W, 'instanceof WebSocket');
  assert.strictEqual(W.OPEN, 1);
  for (const k of ['binaryType', 'protocol', 'readyState', 'bufferedAmount']) assert(k in s, `${k} exists`);
  // The bridge is asked with the address only: the page's own idea of "who is asking" is not passed.
  assert.deepStrictEqual(p.log.asked[0], ['socket', 'wss://ads.test/feed']);
});

check('injected WebSocket wrapper: an allowed socket is the real constructor\'s result; other schemes are not asked about', () => {
  const p = fakePage({ blockSocket: () => false });
  p.run('SOCKETS');
  const s = new p.window.WebSocket('wss://ok.test/live');
  assert.strictEqual(s.url, 'wss://ok.test/live');
  assert.deepStrictEqual(p.log.sockets, ['wss://ok.test/live']);
  const t = new p.window.WebSocket('ftp://ok.test/');
  assert.strictEqual(p.log.asked.length, 1, 'only web and socket addresses are asked about');
  assert.strictEqual(t.url, 'ftp://ok.test/', 'passed through untouched');
});

check('injected WebSocket wrapper: an http: or relative address is asked about as the socket it opens', () => {
  const p = fakePage({ blockSocket: (u) => u.startsWith('ws://127.0.0.1:5900/') });
  p.run('SOCKETS');
  new p.window.WebSocket('http://127.0.0.1:5900/');
  new p.window.WebSocket('/rel');
  assert.deepStrictEqual(p.log.asked, [['socket', 'ws://127.0.0.1:5900/'], ['socket', 'wss://page.test/rel']]);
  assert.deepStrictEqual(p.log.sockets, ['ws://127.0.0.1:1/', '/rel'], 'an allowed one is passed through untouched');
});

check('injected sendBeacon wrapper: blocked returns false, allowed goes through', () => {
  const p = fakePage({ blockBeacon: (u) => u.includes('track') });
  p.run('SOCKETS');
  const nav = new p.FakeNavigator();
  assert.strictEqual(nav.sendBeacon('https://track.test/b'), false);
  assert.strictEqual(nav.sendBeacon('/ok'), true);
  assert.deepStrictEqual(p.log.beacons, ['/ok']);
  assert.deepStrictEqual(p.log.asked.map((a) => a[1]), ['https://track.test/b', 'https://page.test/ok']);
  assert(p.log.asked.every((a) => a.length === 2), 'the address is the only argument');
});

check('injected frame script: blocked iframes are hidden, existing ones swept, base URL used', () => {
  const p = fakePage({
    blockFrame: (u) => u === 'https://ads.test/frame' || u === 'https://page.test/base/ad.html',
    frames: [{ src: 'https://ads.test/frame' }, { src: 'ad.html' }, { src: 'https://fine.test/' }, { src: 'javascript:void(0)' }],
  });
  p.run('FRAMES');
  const hidden = p.made.map((f) => f.style.got.display);
  assert.deepStrictEqual(hidden, ['none !important', 'none !important', undefined, undefined]);
  assert(!p.log.asked.some((a) => a[1].startsWith('javascript:')), 'only http(s) is asked about');
  assert(p.log.asked.every((a) => a.length === 2), 'the address is the only argument');
  // A frame added or re-pointed later goes through the observer.
  const late = p.element('iframe', { src: 'https://ads.test/frame' });
  p.log.observers[0].cb([{ type: 'childList', addedNodes: [late], target: null }]);
  assert.strictEqual(late.style.got.display, 'none !important');
  const moved = p.element('iframe', { src: 'https://fine.test/' });
  p.log.observers[0].cb([{ type: 'attributes', addedNodes: [], target: moved }]);
  assert.strictEqual(moved.style.got.display, undefined);
});

check('frame discovery skips leaf queries but still checks an iframe itself', () => {
  const p = fakePage();
  p.run('FRAMES');
  const frame = p.element('iframe', { src: 'https://page.test/frame' });
  const leaf = p.element('span', {});
  let queries = 0;
  leaf.querySelectorAll = frame.querySelectorAll = () => { queries++; return []; };
  p.log.observers[0].cb([{ type: 'childList', addedNodes: [leaf, frame] }]);
  assert.strictEqual(queries, 0);
  assert.deepStrictEqual(p.log.asked, [['frame', 'https://page.test/frame']]);
});

check('src mutations check only a frame whose own src changed', () => {
  const p = fakePage();
  p.run('FRAMES');
  const changed = ['img', 'script', 'video', 'iframe'].map((tag) => {
    const target = p.element(tag, { src: `https://page.test/${tag}` });
    target.querySelectorAll = () => { throw new Error('src changes must not sweep descendants'); };
    return { type: 'attributes', target };
  });
  p.log.observers[0].cb(changed);
  assert.deepStrictEqual(p.log.asked, [['frame', 'https://page.test/iframe']]);
});

check('injected frame script: a frame it hid is shown again, with the page\'s own display, once its src is allowed', () => {
  const p = fakePage({ blockFrame: (u) => u === 'https://ads.test/frame' });
  p.run('FRAMES');
  const f = p.element('iframe', { src: 'https://ads.test/frame' });
  f.style.setProperty('display', 'block');
  p.log.observers[0].cb([{ type: 'childList', addedNodes: [f], target: null }]);
  assert.strictEqual(f.style.got.display, 'none !important');
  f.attrs.src = 'https://fine.test/';
  p.log.observers[0].cb([{ type: 'attributes', addedNodes: [], target: f }]);
  assert.strictEqual(f.style.got.display, 'block', 'the page\'s own value is back');
  assert.strictEqual(f.attrs['data-maglev-hid'], undefined);
  // A frame with no inline display of its own goes back to none set at all.
  const g = p.element('iframe', { src: 'https://ads.test/frame' });
  p.log.observers[0].cb([{ type: 'childList', addedNodes: [g], target: null }]);
  delete g.attrs.src;
  p.log.observers[0].cb([{ type: 'attributes', addedNodes: [], target: g }]);
  assert.strictEqual(g.style.got.display, undefined);
});

check('injected scripts do nothing without the bridge methods', () => {
  const p = fakePage({ bridgeless: true, frames: [{ src: 'https://ads.test/frame' }] });
  p.run('SOCKETS', 'FRAMES');
  assert.strictEqual(p.log.observers.length, 0);
  assert.strictEqual(new p.window.WebSocket('wss://x.test/').url, 'wss://x.test/');
});

check('bridge methods are capped per host and ignore a caller-supplied page', () => {
  const bridge = stripKotlinComments(read(`${BROWSER}/filters/CosmeticBridge.kt`));
  for (const m of ['blockSocket', 'blockBeacon', 'blockFrame']) {
    assert(new RegExp(`fun ${m}\\(url: String\\?\\): Boolean`).test(bridge), `${m} takes only the address`);
  }
  // What a spent allowance answers for a page and a host is CosmeticBridgeTest's.
  assert(/if \(url\.length > MAX_ASK_CHARS \|\| !takeLookup\(bucket, host\)\) return spentFallback\(site, host, whenSpent\)/.test(bridge), 'a spent allowance and an address too long to look up are judged with the page the view shows');
  // Any other answer to a long address would let a page past the lists by making its addresses longer.
  assert.strictEqual((bridge.match(/url\.length/g) || []).length, 2, 'the length of an address is read in askNetwork and shortAddress only');
  assert(/val address = shortAddress\(url \?: return UrlAnswer\.NONE\)/.test(bridge) && /lookUp\(address, /.test(bridge), 'a page with a long address of its own is looked up by a shorter one');
  assert(/forUrl[\s\S]*LookupBucket\.URL/.test(bridge) && /answerUrl[\s\S]*LookupBucket\.URL/.test(bridge), 'forUrl uses URL bucket');
  assert(/blockSocket[^\n]*LookupBucket\.NETWORK[^\n]*whenSpent = true/.test(bridge) && /blockBeacon[^\n]*LookupBucket\.NETWORK[^\n]*whenSpent = true/.test(bridge), 'sockets and beacons share NETWORK bucket and fail closed');
  assert(/blockFrame[^\n]*LookupBucket\.FRAME[^\n]*whenSpent = false/.test(bridge), 'frames use FRAME bucket and stay alone when spent');
  // A page can change between two reads, so a question reads it once and is judged by that one value throughout.
  for (const q of ['askNetwork', 'answerUrl', 'answerIds']) {
    const fn = new RegExp(`fun ${q}\\([\\s\\S]*?\\n    \\}\\n`).exec(bridge);
    assert(fn && (fn[0].match(/\bpage\(\)/g) || []).length === 1, `${q} reads the page once`);
  }
  assert(/FilterVerdict\.REDIRECT -> type != "subdocument"/.test(bridge) && !bridge.includes("FilterStore.redirectFor("), 'blockFrame leaves frames with a redirect stub alone');
  // Which cache answers a page is ReplyCaches, run by CosmeticBridgeTest. One cache for every tab would let a page time what
  // was opened in the others, private ones too.
  assert(!/(?:CosmeticCache|ReplyCaches)\(/.test(bridge.slice(bridge.indexOf('companion object'), bridge.indexOf('class BridgePage('))), 'no cache outlives its tab');
  assert(/private val caches = ReplyCaches\(\)/.test(bridge) && /val cache = caches\.of\(asker\.privatePage\)/.test(bridge), 'each tab has its own cache, and its private pages another one');
  // When the isolated world gets the styles is GivenStyles and worldReply, run by CosmeticBridgeTest. What it does with an
  // answer is run below.
  assert(/fun forUrl\(url: String\?, top: Boolean\): String = startReply\(answerUrl\(url, top, LookupBucket\.URL\)\)/.test(bridge), 'a page that spent its allowance keeps its socket checks');
  const start = read(`${BROWSER}/filters/CosmeticScripts.kt`).split('fun start(')[1].split('fun isolated()')[0];
  const gate = start.indexOf("typeof r.generichide !== 'boolean') return");
  assert(gate > 0 && gate < start.indexOf('append(SOCKETS)') && gate < start.indexOf('append(FRAMES)'), 'an answer with generichide is what gets sockets and frames wrapped');
  assert(/answerUrl\(m\.optString\("url"\), isMainFrame, LookupBucket\.WORLD, question\.asker, question\.cache\)\s*val answer = worldInit\(a, startScriptActive, m\.optBoolean\("borrowed"\), question\.cache\)/.test(bridge), 'the isolated world has an allowance no page can spend');
  const worldMessage = bridge.slice(bridge.indexOf('private fun onWorldMessage('), bridge.indexOf('private fun answerWorldMessage('));
  const enqueue = worldMessage.indexOf('worker.execute');
  assert(worldMessage.slice(0, enqueue).includes('val question = WorldQuestion(page(), caches)') &&
    worldMessage.slice(enqueue).includes('answerWorldMessage(session, generation, m, isMainFrame, question)') &&
    bridge.includes('LookupBucket.WORLD, question.asker, question.cache)') &&
    bridge.includes('asker = question.asker, fromWorld = true'),
    'private work must keep the page and cache chosen before queueing, even across a mode change');
  assert(enqueue > 0 && worldMessage.indexOf('JSONObject(data)') > enqueue &&
    worldMessage.indexOf('deliver(if (session.generation') > worldMessage.indexOf('mainHandler.post'),
    'decode runs on the worker and a live document receives a retry if its generation changed');
  assert(/if \(isMainFrame && !frame\) topWorldWorker else frameWorldWorker/.test(bridge) && /ArrayBlockingQueue<Runnable>\(32\)/.test(bridge), 'frame work cannot fill the page queue, and the queues are bounded');
  // A page that spent this could hold back the hiding for as long as it likes.
  assert(/fun hiddenIds\([^)]*\): String = answerIds\(classes, ids, exceptions, fromWorld = false\)/.test(bridge) && /"ids" -> \{[\s\S]{0,650}?fromWorld = true/.test(bridge), 'the isolated world\'s class and id questions are not counted with the page\'s');
  // The page and its ad frames sharing one, a page full of ads could keep its own new ones on screen.
  assert(/"ids" -> \{[\s\S]{0,650}?fromWorld = true, top = isMainFrame && !m\.optBoolean\("frame"\)\)/.test(bridge), 'WebView says which class and id questions come from the page, and its script which of those are for a blank frame');
  // Any frame can say it is the top one and name any site: believed, the answer would tell whether that site is in Allowed sites.
  // Whom to believe is BridgePage.topHost, run by CosmeticBridgeTest.
  assert(/val own = if \(bucket == LookupBucket\.WORLD\) uri\.host else asker\.topHost\(uri\.host\)\s*val on = isOn\(asker, top, own\)/.test(bridge), 'only the isolated world, where WebView names the top frame, is taken at its word');
  assert.strictEqual((bridge.match(/isOn\(/g) || []).length, 3, 'nothing else judges a frame: answerUrl and noAddress ask isOn, and noAddress names no host');
  assert(/if \(bucket == LookupBucket\.URL\) cache\.given\.note\(/.test(bridge), 'every answer to a start script is noted, an empty one too');
  // Kept from a load with blocking off, the note would have the storage rules of every later load run twice.
  assert(/cache\.given\.note\(serial, key, [^\n]*, newPage = top\)/.test(bridge), 'the page\'s own start script begins the note of its address anew');
  const scripts = read(`${BROWSER}/filters/CosmeticScripts.kt`);
  assert(!scripts.includes("e.style.cssText += ';' + act.arg"), 'procedural :style() does not append infinitely');
});

check('page state snapshot, profile-scoped SW, and private-mode diagnostic guards', () => {
  // How the state moves is PageState's own functions, run by PageStateTest. The view may only store what they return.
  assert(/@Volatile private var pageState = PageState\(\)/.test(view), 'PageState snapshot is volatile and atomic');
  const moves = [...view.matchAll(/\bpageState = (?!PageState\(\)\n)([^\n]*)/g)].map((m) => m[1]);
  assert(moves.length >= 9 && moves.every((m) => /^(pageState|prevState)\.(shows|starts|exempted|privateChanged|newWebView|forgotten)\(/.test(m)), `the view builds no page state by hand: ${moves.join(' | ')}`);
  assert(!/pageState\.copy\(|private data class PageState/.test(view), 'the view changes no page state by hand');
  assert(/page = \{\s*val page = askingPage\(\)\s*BridgePage\(page\.host, page\.scheme, page\.privatePage, ::loadingHosts, noPage = page\.docUrl == null\) \{ host -> blockingOn\(host, page\.exemptSite\) \}\s*\}/.test(view), 'the bridge gets host, scheme, exemption and private state of one page');
  // The start script can run before the view has moved to its page. Without both addresses that page would be judged as the last one.
  assert(/private fun loadingHosts\(\): List<String> =\s*listOfNotNull\(mainRequestUrl, navigationUrl\)/.test(view) && /@Volatile private var navigationUrl/.test(view), 'and the address a load is on its way to, asked for by Maglev or by the page');
  const body = (name) => (new RegExp(`\\n( *)(?:private |override )*fun ${name}\\([\\s\\S]*?\\n\\1\\}\\n`).exec(view) || [''])[0];
  assert(/pageState = pageState\.privateChanged\(value\)/.test(body('setPrivateMode')), 'a private change ends the exemption');
  assert(/if \(exemptionEnded && !rebuilt\) reload\(\)/.test(body('setPrivateMode')), 'a page that stays is loaded again once its exemption ended');
  assert(/pageState = pageState\.newWebView\(\)/.test(body('swapWebView')), 'a crash keeps the exemption');
  // The new WebView reports an empty address at once, so the old one's is read before the swap. Which address it is, is PageStateTest's.
  assert(/crashedUrl = PageState\.toReopen\(curUrl, crashedUrl\)\s*if \(!swapWebView\(dead\)\) return/.test(body('recreateAfterCrash')), 'a crash keeps the address of the page');
  assert(/if \(webView\.url != null\)[\s\S]*else \{\s*\(crashedUrl \?: requestedUrl\)\?\.let/.test(body('reload')), 'Reload opens the page that crashed, not the address the tab was opened with');
  assert(/crashedUrl = null/.test(body('setUrl')) && /crashedUrl = null/.test(body('onPageStarted')), 'until the tab gets another page');
  assert(/pageState = pageState\.starts\(pageHost, url, privateMode\)/.test(body('onPageStarted')), 'a page start takes the tab\'s private setting');
  assert(/pageState = pageState\.shows\(/.test(body('acceptDocument')) && /prevState\.shows\(/.test(body('updateVisitedHistory')), 'a commit and a history change end the exemption on another site');
  // Anything but true makes WebView write the message and the page's address, query and all, to the log by itself, in
  // every build and for every kind of tab.
  const said = stripKotlinComments(body('onConsoleMessage'));
  assert.deepStrictEqual([...said.matchAll(/\breturn\b([^\n]*)/g)].map((m) => m[1].trim()), ['true'], 'WebView itself writes no console message to the log');
  assert(/\{\s*if \(prBuild && !fromPrivate\(\) && m\.messageLevel\(\) == ConsoleMessage\.MessageLevel\.ERROR\) \{/.test(said) && (said.match(/Log\./g) || []).length === 1, 'Maglev writes only the errors, in pull request builds, and never of a private page');
  // What is cut from a message is ConsoleTextTest's.
  assert(/page error: \$\{ConsoleText\.withoutQueries\(msg\)\}/.test(body('onConsoleMessage')) && !/m\.sourceId\(/.test(view), 'an address in a message loses its query');
  assert(/if \(prBuild && !fromPrivate\(\)\) Log\.i\(FILE_TAG, line\)/.test(view) && /if \(!prBuild \|\| fromPrivate\(\)\) return/.test(body('traceFileHook')), 'nor does what is noted about its files');
  assert(/blockingOn\(page, snap\.exemptSite\), frame, privateTab = snap\.privatePage\)/.test(view), 'a request\'s switch, exemption and private state come from one page');
  // A new tab's page can ask for its scripts and frames before its start reaches the view. Judged without a page, an ad was
  // blocked on a site that is switched off, and looked like the page's own to the rules for other sites.
  assert(/val snap = if \(visit != null\) pageState else askingPage\(\)/.test(view), 'a request of a page that is not in the view yet is judged by that page');
  assert(/return page\.whileLoading\(Uri\.parse\(url\)\.host\?\.lowercase\(\), url\)/.test(body('askingPage')) && /val url = mainRequestUrl \?: return page/.test(body('askingPage')), 'which is the one WebView asked for last');
  assert(/mainRequestUrl = null/.test(body('adoptWebView')), 'and never one of the WebView before');
  assert(/cosmetic\.dropPrivate\(\)/.test(body('tearDown')), 'what private pages asked for goes with their WebView');
  assert(/if \(privateDocument && !privateMode\) cosmetic\.dropPrivate\(\)[\s\S]*?pageState = pageState\.starts\(/.test(body('onPageStarted')), 'and with the private page itself where the WebView stays');
  assert(/if \(!privateTab\) logBlocked\(/.test(view), 'private tabs never call logBlocked');
  // How long an answer is kept is ListNames', run by ListNamesTest. Asked per address, every new path on a host read all lists again.
  assert(/blockLists\.of\(ruleHost, \{ FilterStore\.engineSerial \}, FilterStore::listFor\)/.test(view), 'the list with a rule is asked for by host');
});

// An element's style the way a browser keeps it: names in lower case, a length of 0 with its unit, one value per name, and
// a plain value never over an !important one of the same text. `writes` counts what the page's own observers would see.
function fakeStyle(text = '') {
  let props = new Map();
  let writes = 0;
  const tidy = (k, v) => (/^(margin|padding|top|left|width|height)$/.test(k) ? v.split(/\s+/).map((x) => (x === '0' ? '0px' : x)).filter((x, i, all) => i === 0 || x !== all[0]).join(' ') : v);
  const parse = (css) => {
    const out = new Map();
    for (const part of css.match(/(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:"[^"]*"|'[^']*'|[^)"'])*\)|[^;"'(])+/g) || []) {
      const m = /^\s*([\w-]+)\s*:\s*([\s\S]*?)\s*(!\s*important)?\s*$/i.exec(part);
      if (!m || !m[2]) continue;
      const k = m[1].startsWith('--') ? m[1] : m[1].toLowerCase();
      if (out.get(k)?.p && !m[3]) continue;
      out.delete(k);
      out.set(k, { v: tidy(k, m[2]), p: m[3] ? 'important' : '' });
    }
    return out;
  };
  props = parse(text);
  const style = {
    get length() { return props.size; },
    get cssText() { return [...props].map(([k, { v, p }]) => `${k}: ${v}${p ? ' !important' : ''};`).join(' '); },
    set cssText(css) { writes++; props = parse(css); },
    getPropertyValue: (k) => props.get(k)?.v ?? '',
    getPropertyPriority: (k) => props.get(k)?.p ?? '',
    setProperty: (k, v, p) => { writes++; props.set(k, { v: tidy(k, v), p: p || '' }); },
    writes: () => writes,
  };
  // The names by number, as a browser lists them.
  return new Proxy(style, { get: (t, k) => (typeof k === 'string' && /^\d+$/.test(k) ? [...props.keys()][k] : t[k]) });
}

function styled(before, filters, passes = 3) {
  const src = read(`${BROWSER}/filters/CosmeticScripts.kt`);
  const hider = /private const val HIDER_BODY = """([\s\S]*?)"""/.exec(src);
  assert(hider, 'HIDER_BODY missing');
  const fn = /    function sameStyle\(a, b\) \{[\s\S]*?    function applyStyle\(el, cssText\) \{[\s\S]*?\n    \}/.exec(hider[1]);
  assert(fn, 'applyStyle missing');
  const document = { createElementNS: () => ({ style: fakeStyle() }) };
  const applyStyle = vm.runInContext(`(function () { ${fn[0]}\nreturn applyStyle; })()`, vm.createContext({ document }));
  const el = { style: fakeStyle(before) };
  for (let i = 0; i < passes; i++) for (const filter of [].concat(filters)) applyStyle(el, filter);
  // Something in the page that has no style of its own, such as an element of an unknown XML.
  applyStyle({}, [].concat(filters)[0]);
  return { text: el.style.cssText, writes: el.style.writes() };
}

check('injected :style() reads quotes, brackets, colons, !important and custom properties as the browser does', () => {
  const s = styled('', 'Opacity: 0 !IMPORTANT; --myVar: "a;b:c"; background: url("data:text/plain;charset=utf-8,1:2") ! important;');
  assert.strictEqual(s.text, 'opacity: 0 !important; --myVar: "a;b:c"; background: url("data:text/plain;charset=utf-8,1:2") !important;');
});

check('injected :style() never undoes an !important value with a plain one', () => {
  assert.strictEqual(styled('', 'display: none !important; display: block').text, 'display: none !important;');
  assert.strictEqual(styled('display: none !important', 'display: block').text, 'display: none !important;');
  assert.strictEqual(styled('display: block', 'display: none !important').text, 'display: none !important;');
});

check('injected :style() writes a style once, also when the browser spells the value its own way', () => {
  assert.deepStrictEqual(styled('color: red', 'margin: 0 0; padding: 0', 10), { text: 'color: red; margin: 0px; padding: 0px;', writes: 1 });
  assert.strictEqual(styled('margin: 0px', 'margin: 0').writes, 0, 'nothing to change, nothing written');
  // The parser moves a name that comes twice to the end, so two filters would take turns writing their own order.
  assert.strictEqual(styled('', ['color: red', 'top: 1px'], 10).writes, 2, 'two filters on one element write once each');
  assert.strictEqual(styled('top: 1px; color: red', 'top: 1px').writes, 0, 'another order is no other style');
});

// The hider, run on a page with these elements. The timers run in turn, up to `turns` of them.
function hidden(r, elements, turns = 6) {
  const log = { asked: [], timers: [], observers: [] };
  const root = { nodeType: 1, id: '', classList: [], querySelectorAll: () => elements };
  const body = /private const val HIDER_BODY = """([\s\S]*?)"""/.exec(read(`${BROWSER}/filters/CosmeticScripts.kt`));
  assert(body, 'HIDER_BODY missing');
  vm.runInContext(`(function () { ${body[1]}\nHider(host, r); })()`, vm.createContext({
    r, host: { ask: (kind, payload) => log.asked.push(JSON.parse(JSON.stringify(payload))), hide: () => {} },
    document: { documentElement: root, readyState: 'complete', querySelectorAll: () => elements },
    setTimeout: (f) => log.timers.push(f), clearTimeout: () => {},
    MutationObserver: class { constructor(cb) { log.observers.push(cb); } observe() {} disconnect() {} },
  }));
  for (let i = 0; i < turns && log.timers.length; i++) log.timers.shift()();
  return log;
}

check('repeated feed rows need no empty batch, and new leaf and nested names still reach the hider', () => {
  let scans = 0;
  const el = (name, children = []) => ({
    nodeType: 1, classList: [name], childElementCount: children.length,
    querySelectorAll() { scans++; return children; },
  });
  const log = hidden({ generichide: false }, [el('card'), el('image')]);
  const add = (...addedNodes) => log.observers[0]([{ type: 'childList', addedNodes }]);
  for (let i = 0; i < 20; i++) add(el('card', [el('image')]), el('image'));
  assert.strictEqual(scans, 20, 'only the containers have descendants to search');
  assert.strictEqual(log.timers.length, 0);
  add(el('card', [el('sponsor')]), el('banner'));
  assert.strictEqual(log.timers.length, 1);
  log.timers.shift()();
  assert.deepStrictEqual(log.asked.map(q => q.classes), [['card', 'image'], ['sponsor', 'banner']]);
});

check('the hider leaves out a name no list has, so that it cannot push a whole question over its cap', () => {
  const el = (id, ...names) => ({ nodeType: 1, id, classList: names });
  const log = hidden({ generichide: false }, [el('x'.repeat(70000), 'ad', 'y'.repeat(70000)), el('banner', 'z'.repeat(129))]);
  assert.deepStrictEqual(log.asked, [{ classes: ['ad'], ids: ['banner'], exceptions: [] }]);
});

// Gives `p` a clock: what it sets a timer for runs when runTo gets there.
function onClock(p) {
  Object.assign(p, { timers: [], now: 0 });
  p.setTimeout = (f, ms) => { const t = { at: p.now + ms, f }; p.timers.push(t); return t; };
  p.clearTimeout = (t) => { p.timers = p.timers.filter((x) => x !== t); };
  p.runTo = (end) => {
    for (;;) {
      const next = p.timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      p.timers = p.timers.filter((t) => t !== next);
      p.now = next.at;
      next.f();
    }
    p.now = end;
  };
  return p;
}

// The hider of one frame on a clock, with a Maglev that answers `room()` questions and says "again" to the rest.
function askingHider(names, { room, late = true }) {
  const p = onClock({ asked: [], sheets: [] });
  let notice = null;
  const root = { nodeType: 1, id: '', classList: names, querySelectorAll: () => [] };
  const reply = (f) => (late ? p.timers.push({ at: p.now + 1, f }) : f());
  vm.runInNewContext(`(function () { ${/private const val HIDER_BODY = """([\s\S]*?)"""/.exec(read(`${BROWSER}/filters/CosmeticScripts.kt`))[1]}\nHider(host, r); })()`, {
    r: { generichide: false },
    host: {
      ask: (kind, payload, cb) => { p.asked.push({ at: p.now, classes: [...payload.classes] }); const yes = room(p.now); reply(() => cb(yes ? payload.classes.map((c) => '.' + c) : null)); },
      hide: (selectors) => p.sheets.push(...selectors),
    },
    document: { documentElement: root, readyState: 'complete', querySelectorAll: () => [] },
    setTimeout: p.setTimeout,
    clearTimeout: p.clearTimeout,
    MutationObserver: class { constructor(cb) { notice = cb; } observe() {} disconnect() {} },
  });
  p.shows = (...classes) => notice([{ type: 'attributes', target: { nodeType: 1, id: '', classList: classes } }]);
  return p;
}
const WINDOW = Number(/WINDOW_MS = ([\d_]+)L/.exec(read(`${BROWSER}/filters/CosmeticBridge.kt`))[1].replace(/_/g, ''));

check('the hider keeps the names Maglev had no room for, and asks for them in a new window', () => {
  for (const late of [true, false]) {
    const p = askingHider(['ad', 'pop'], { room: (now) => now > WINDOW, late });
    p.runTo(WINDOW);
    assert.deepStrictEqual([p.asked.length, p.sheets.length], [1, 0]);
    p.shows('ad', 'banner');
    p.runTo(3 * WINDOW);
    assert.deepStrictEqual(p.asked.slice(1).map((q) => q.classes), [['ad', 'pop', 'banner']], 'once more, with what came meanwhile');
    assert(p.asked[1].at - p.asked[0].at > WINDOW, 'the window it was refused in is over by then');
    assert.deepStrictEqual(p.sheets, ['.ad', '.pop', '.banner']);
    p.shows('later');
    p.runTo(p.now + 1000);
    assert.deepStrictEqual(p.asked[2].classes, ['later'], 'and then it goes on at its usual pace');
  }
});

check('a page that makes names without end hears "again" once in a window', () => {
  const p = askingHider(Array.from({ length: 5000 }, (_, i) => `n${i}`), { room: () => false });
  for (let i = 0; i < 600; i++) { p.shows(`m${i}`); p.runTo(p.now + 100); }
  assert(p.asked.length <= Math.ceil(60000 / WINDOW) + 1, `${p.asked.length} questions in a minute`);
});

check('injected :remove-class() writes nothing once the class is gone', () => {
  // A browser writes the attribute even for a class that isn't there, and the hider watches it: the filters would never rest.
  let writes = 0;
  const names = ['ads-not-loaded', 'page'];
  const classList = { contains: (c) => names.includes(c), remove: (c) => { writes++; if (names.includes(c)) names.splice(names.indexOf(c), 1); } };
  const filter = JSON.stringify({ selector: [{ type: 'css-selector', arg: 'body' }], action: { type: 'remove-class', arg: 'ads-not-loaded' } });
  const run = hidden({ generichide: true, procedural: [filter, filter] }, [{ nodeType: 1, id: '', classList }]);
  assert.deepStrictEqual([names, writes], [['page'], 1]);
  assert.strictEqual(run.asked.length, 0);
});

check('procedural hiding writes display only when the inline value or priority differs', () => {
  let value = 'none', priority = '', writes = 0;
  const style = {
    getPropertyValue: () => value,
    getPropertyPriority: () => priority,
    setProperty: (name, nextValue, nextPriority) => {
      assert.strictEqual(name, 'display');
      value = nextValue;
      priority = nextPriority;
      writes++;
    },
  };
  const rule = JSON.stringify({ selector: [{ type: 'css-selector', arg: '.ad' }] });
  hidden({ generichide: true, procedural: [rule, rule] }, [{ nodeType: 1, style }]);
  assert.deepStrictEqual([value, priority, writes], ['none', 'important', 1]);
});

// The isolated world's script, put together from its strings and run against a Maglev that gives the answers in turn.
function isolatedWorld(answers, { callsThrow = false, address = 'https://shop.test/a', href = address } = {}) {
  const src = read(`${BROWSER}/filters/CosmeticScripts.kt`);
  const body = /fun isolated\(\)[\s\S]*?append\(\s*"""([\s\S]*?)"""/.exec(src);
  assert(body && !body[1].includes('$'), 'isolated() missing, or a $ that Kotlin would read as a template');
  const log = { asked: [], sheets: [], hiders: [], waits: [], calls: [], order: [] };
  const h = {
    postMessage(text) {
      log.asked.push(JSON.parse(text));
      if (answers.length) h.onmessage({ data: JSON.stringify({ t: 'init', ...answers.shift() }) });
    },
  };
  vm.runInContext(`(function () { ${body[1]} })()`, vm.createContext({
    h, JSON, frameAddress: () => address, location: { href },
    setTimeout: (f, ms) => { log.waits.push(ms); f(); },
    addSheet: (css) => log.sheets.push(css), rulesOf: (list) => list.join(','), tendBlankFrames: () => {}, genericSheet: () => {},
    Hider: (host, r) => { log.hiders.push(r); log.order.push('hider'); },
    runIsolatedCalls: (calls) => { log.order.push('calls'); if (callsThrow) throw new Error('storage'); log.calls.push(JSON.parse(JSON.stringify(calls))); },
  }));
  return log;
}

check('the isolated world puts in the styles it is sent, and only those', () => {
  const late = isolatedWorld([{ css: ['.ad', '.pop'], generichide: true }]);
  assert.deepStrictEqual(late.sheets, ['.ad,.pop'], 'the start script got none');
  assert.deepStrictEqual(isolatedWorld([{ generichide: false }]).sheets, [], 'the page has them already');
  assert.strictEqual(isolatedWorld([{ generichide: false }]).hiders.length, 1, 'the hider starts either way');
  assert.deepStrictEqual(isolatedWorld([{}]), { asked: [{ t: 'init', url: 'https://shop.test/a', borrowed: false }], sheets: [], hiders: [], waits: [], calls: [], order: [] }, 'blocking off: asked once, nothing done');
});

check('the isolated world sends no more of its address than Maglev reads', () => {
  const limit = Number(/MAX_URL_CHARS = (\d+)/.exec(read(`${BROWSER}/filters/CosmeticBridge.kt`))[1]);
  const long = 'https://shop.test/a?next=' + 'x'.repeat(300000);
  const [sent] = isolatedWorld([{}], { address: long }).asked;
  assert(long.startsWith(sent.url) && sent.url.length > limit && sent.url.length < 10000, 'still longer than the limit, so that both worlds are looked up by the same address');
  assert.strictEqual(sent.borrowed, false, 'cut, and still its own');
});

check('the isolated world says when the address it sends is another document\'s', () => {
  // No start script runs in a frame whose sandbox forbids scripts, so the note about its page's address says nothing of it.
  const [sent] = isolatedWorld([{ css: ['.ad'], generichide: true }], { href: 'about:srcdoc' }).asked;
  assert.deepStrictEqual(sent, { t: 'init', url: 'https://shop.test/a', borrowed: true });
});

check('the isolated world asks again when Maglev has no answer yet, past the allowance\'s window, and then stops', () => {
  const late = isolatedWorld([{ again: true }, { again: true }, { css: ['.ad'], generichide: false }]);
  assert.strictEqual(late.asked.length, 3);
  assert.deepStrictEqual([late.sheets, late.hiders.length], [['.ad'], 1]);
  const never = isolatedWorld(Array.from({ length: 9 }, () => ({ again: true })));
  assert.strictEqual(never.asked.length, 4, 'it gives up');
  const windowMs = Number(/WINDOW_MS = ([\d_]+)L/.exec(read(`${BROWSER}/filters/CosmeticBridge.kt`))[1].replace(/_/g, ''));
  assert(Math.max(...never.waits) > windowMs, 'the last wait alone is longer than the window');
});

check('HTTP sign-in belongs to the active browser tab and consumes a matching challenge once', () => {
  assert(mod.includes('"onHttpAuth"') && mod.includes('AsyncFunction("answerHttpAuth")'));
  assert(ts.includes('httpAuthEnabled={!!onHttpAuth}'));
  const challenge = view.slice(view.indexOf('override fun onReceivedHttpAuthRequest'), view.indexOf('override fun shouldInterceptRequest'));
  assert(challenge.includes('!currentView(view)') && challenge.includes('!active') && challenge.includes('view !== webView'));
  assert(challenge.includes('site.equals(host, ignoreCase = true)') && challenge.includes('handler.useHttpAuthUsernamePassword()'));
  const answer = view.slice(view.indexOf('fun answerHttpAuth'), view.indexOf('private fun browserClient'));
  assert(/it.id == id[\s\S]*pendingAuth = null[\s\S]*handler.proceed/.test(answer));
  assert(/httpAuth\.submit\(request\.url\)[\s\S]*handler.proceed/.test(answer));
  // The unlock takes time, so the request is looked at again right before the answer goes out.
  assert(/pendingAuth !== request[\s\S]*pendingAuth = null[\s\S]*httpAuth\.submit/.test(answer), 'a prompt that is gone by now is not answered');
  // Maglev may be behind another app when the page commits. A tab change has already reported false by then.
  assert(/httpAuth\.submit\(request\.url\) \{ accepted\.complete\(it && !destroyed\) \}/.test(answer), 'a sign-in accepted in the background is saved');
  assert(!/accepted\.complete\(true\)|"accepted" to true/.test(answer), 'submitting is not acceptance');
  assert(/val keep = save && !privateMode/.test(answer), 'a private tab saves nothing');
  assert(/if \(accepted && !privateMode\) signInWorked\(/.test(answer), 'a saved sign-in used in a private tab leaves no date');
  assert(mod.includes('AsyncFunction("answerHttpAuthSaved")') && !/onHttpAuth\([^\n]*password/i.test(answer), 'a saved answer never passes through JavaScript');
  assert(challenge.includes('finishHttpAuth(null, false)'), 'a retry rejects the previous attempt');
  const httpErrors = view.match(/override fun onReceivedHttpError\([\s\S]*?\n        \}/g) || [];
  assert.strictEqual(httpErrors.length, 1, 'one HTTP error callback handles both paths');
  assert(/if \(!request\.isForMainFrame\) return\s+if \(!currentView\(view\)\) return\s+finishHttpAuth\(request.url.toString\(\), false\)\s+archiveHandoff.reject/.test(httpErrors[0]));
  // The commit needs no drawn frame: a page that jumps at once, or one behind another app, is accepted too.
  assert(/override fun onPageStarted\([^\n]*\n\s*if \(!currentView\(view\)\) return\s+httpAuth\.started\(url\)/.test(view));
  assert(/onPageCommitVisible\(view:[\s\S]{0,250}httpAuth\.shown\(url, mainRequestUrl, !loadFailed && sslRefusedUrl == null\)/.test(view));
  assert(/fun tearDown[^{]+\{\s*cancelHttpAuth\(\)/.test(view));
  assert(/active = value\s+if \(!value && AppUpdater\.inForeground\) cancelHttpAuth\(\)/.test(view));
});

check('while Maglev is in charge of passwords, Android is told nothing about a page', () => {
  const web = view.slice(view.indexOf('private fun newWebView'), view.indexOf('private fun configureWebView'));
  assert(/fun onProvideAutofillVirtualStructure\([^)]*\) \{\s*if \([^\n]*!pagePasswords\.silent\) super\./.test(web), 'an empty page description');
  assert(/fun autofill\([^)]*\) \{\s*if \([^\n]*!pagePasswords\.silent\) super\./.test(web), 'a late fill is dropped');
  const start = view.slice(view.indexOf('override fun onPageStarted'), view.indexOf('override fun onPageCommitVisible'));
  assert(start.indexOf('passwordPageStarted(view)') > 0 && start.indexOf('passwordPageStarted(view)') < start.indexOf('pageCallbacks.start(url)'), 'every page start decides, also one the page state ignores');
  assert(/pagePasswords\.silent\) View\.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS else View\.IMPORTANT_FOR_AUTOFILL_YES/.test(view));
  assert(/pagePasswords\.silent\) PasswordCharge\.cancelPhone\(w\.context\)/.test(view), 'nothing stays open from the page before');
  const change = view.slice(view.indexOf('private fun onPasswordChargeChanged'), view.indexOf('private fun whoIsInCharge'));
  assert(/pagePasswords\.chosen\([\s\S]*cancelHttpAuth\(\)[\s\S]*cancelPhone\(/.test(change) && !change.includes('started('), 'a pick closes what is open and leaves the page with its app');
});

check('Maglev\'s own password boxes reach the phone\'s password app only for a site that asked, while that app is in charge', () => {
  const box = stripKotlinComments(read(`${BROWSER}/passwords/PasswordBoxView.kt`));
  assert(/if \(site != null\) \{\s*super\.dispatchProvideAutofillStructure\([^\n]*\s*\} else \{(?:(?!super|setText|newChild)[\s\S])*?\}\s*\}/.test(box), 'with no site, nothing inside is described');
  const dialog = read('components/browser/HttpAuthDialog.tsx');
  assert(/<PasswordBox [^>]*site=\{phoneFills \? origin : undefined\}/.test(dialog));
  assert(dialog.indexOf('<PasswordField') > dialog.indexOf('<PasswordBox') && dialog.indexOf('<PasswordField') < dialog.indexOf('</PasswordBox>'));
  assert(dialog.includes('{!phoneFills && canSave && !request.privateMode ?'), 'no save switch while the phone\'s app is in charge');
  assert(/if \(phoneFills\) return;[\s\S]*passwordsForSite\(origin\)/.test(dialog) && dialog.includes('{phoneFills ? null : names.map('), 'nothing Maglev saved is read while the phone\'s app is in charge');
  assert(view.includes('"inCharge" to whoIsInCharge().id'));
});

check('what is inside PasswordBox stays where React Native puts it', () => {
  // Expo's base view is a horizontal LinearLayout, and React Native lays out a new view after its children. Left alone it
  // then puts them side by side, so only the first one is on the screen: no name and no password box under the address.
  const box = stripKotlinComments(read(`${BROWSER}/passwords/PasswordBoxView.kt`));
  assert(/override fun onLayout\([^)]*\)\s*(\{\s*\}|= Unit)/.test(box), 'onLayout leaves the children alone');
  assert(/override fun onMeasure\([^)]*\)/.test(box) && !box.includes('super.onMeasure'), 'onMeasure does not measure the children again');
});

check('a password box tells about the focus of its own window, since a dialog has one the app state never mentions', () => {
  const box = stripKotlinComments(read(`${BROWSER}/passwords/PasswordBoxView.kt`));
  assert(/override fun onWindowFocusChanged\(hasWindowFocus: Boolean\) \{\s*super\.onWindowFocusChanged\(hasWindowFocus\)\s*onWindowFocus\(mapOf\("focused" to hasWindowFocus\)\)/.test(box));
  assert(/View\(PasswordBoxView::class\) \{\s*Events\("onWindowFocus"\)/.test(read(`${ENGINE}/android/src/main/java/com/maglev/engine/PasswordBoxModulePart.kt`)));
  assert(/<NativeBox [^>]*onWindowFocus=\{tell\}/.test(read(`${ENGINE}/src/MaglevPasswordBox.tsx`)));
  // A dialog's window has no Window object to ask for, so its flag goes through the window manager.
  assert(/window\.decorView === root[\s\S]*root\.layoutParams as\? WindowManager\.LayoutParams[\s\S]*updateViewLayout\(root, params\)/.test(box), 'screenshots of a dialog');
});

check('screenshots stay blocked until the dots are drawn, and still are if a box asked again meanwhile', () => {
  const box = stripKotlinComments(read(`${BROWSER}/passwords/PasswordBoxView.kt`));
  assert(/removeCallbacksAndMessages\(root\)\s*later\.postAtTime\(\{ if \(secureViews\[root\] == null\) setSecure\(root, false\) \}, root, SystemClock\.uptimeMillis\(\) \+ DOTS_DRAWN_MS\)/.test(box), 'one wait for each window');
  assert.equal((box.match(/setSecure\(root, false\)/g) ?? []).length, 1, 'no other way takes the block off at once');
});

check('a password box in a dialog tells Android that the cursor came, so the phone\'s password app is asked', () => {
  const box = stripKotlinComments(read(`${BROWSER}/passwords/PasswordBoxView.kt`));
  // Android holds the message back until a box is laid out in its window, and React Native lays a dialog out only before that.
  assert(/override fun requestChildFocus\([\s\S]*?if \(site != null && !focused\.isLaidOut\) \{\s*focused\.layout\(focused\.left, focused\.top, focused\.right, focused\.bottom\)\s*\}[\s\S]*?super\.requestChildFocus\(child, focused\)/.test(box));
});

check('on Android 8 the phone\'s password app is told about the boxes in a dialog', () => {
  const box = stripKotlinComments(read(`${BROWSER}/passwords/PasswordBoxView.kt`));
  // Android 8 leaves out a window that does not say which screen it belongs to, and a dialog of React Native no longer does.
  assert(/override fun onWindowFocusChanged\([^)]*\) \{[\s\S]*?if \(hasWindowFocus && site != null && onAndroid8\) nameScreen\(\)\s*\}/.test(box), 'before Android looks at the boxes, and only for a site');
  assert(/fun nameScreen\(\) \{\s*val params = rootView\.layoutParams as\? WindowManager\.LayoutParams \?: return\s*if \(params\.token == null\) params\.token = appContext\.currentActivity\?\.window\?\.attributes\?\.token\s*\}/.test(box));
});

check('the phone\'s password app is told about the boxes in a dialog on every Android version', () => {
  const box = stripKotlinComments(read(`${BROWSER}/passwords/PasswordBoxView.kt`));
  // Android describes nothing inside a view that was not laid out in its window, and React Native lays a dialog out before that.
  const describe = /override fun dispatchProvideAutofillStructure\([^)]*\) \{([\s\S]*?)\n    \}/.exec(box)?.[1] ?? '';
  assert(/if \(site != null\) layOutInPlace\(this\)\s*if \(site != null\) \{\s*super\.dispatchProvideAutofillStructure\(/.test(describe), 'laid out before Android looks inside');
  assert(!/onAndroid8|VERSION_CODES\.(?!O\b)/.test(describe), 'not on one version only');
  assert(/fun layOutInPlace\(view: View\) \{\s*if \(!view\.isLaidOut\) view\.layout\(view\.left, view\.top, view\.right, view\.bottom\)\s*if \(view is ViewGroup\) for \(i in 0 until view\.childCount\) layOutInPlace\(view\.getChildAt\(i\)\)\s*\}/.test(box));
});

check('the keyboard is asked to learn nothing from a name or password box', () => {
  const box = stripKotlinComments(read(`${BROWSER}/passwords/PasswordBoxView.kt`));
  // Android tells the parents of a box about its focus before it tells the keyboard about the box.
  assert(/override fun requestChildFocus\(child: View\?, focused: View\?\) \{[\s\S]*?IME_FLAG_NO_PERSONALIZED_LEARNING[\s\S]*?super\.requestChildFocus\(child, focused\)/.test(box));
  // React Native's visible-password takes the text class away from a box, and with it the kind of keyboard.
  const field = read('components/passwords/PasswordField.tsx');
  assert(!/keyboardType/.test(field) && (field.match(/autoCorrect=\{false\}/g) ?? []).length === 2);
});

check('Maglev is no password app itself: the test one stays in scripts/device', () => {
  const app = [`${ENGINE}/android`, 'plugins', 'app.json'].flatMap(function files(p) {
    const at = path.join(ROOT, p);
    return fs.statSync(at).isDirectory() ? fs.readdirSync(at).flatMap((name) => files(`${p}/${name}`)) : /\.(kt|java|xml|gradle|js|json)$/.test(p) ? [p] : [];
  });
  for (const file of app) assert(!/BIND_AUTOFILL_SERVICE|com\.maglev\.testpasswords|device\/password-app/.test(read(file)), file);
});

check('an https sign-in ends the https try, so its clock cannot swap the prompt for a plain http one', () => {
  const challenge = view.slice(view.indexOf('override fun onReceivedHttpAuthRequest'), view.indexOf('override fun shouldInterceptRequest'));
  const ends = challenge.indexOf('endTryIfCommitted(url)');
  assert(ends > 0 && ends < challenge.indexOf('onHttpAuth(mapOf('), 'the try ends before the prompt shows');
  assert(/up\.owns\(url\)\) cancelUpgrade\(\)/.test(view) && /startsWith\("https:\/\/", ignoreCase = true\)/.test(view), 'only an https address ends it');
});

// The decisions are in HttpAuthTurn.kt, and HttpAuthTurnTest.kt drives them. These two check that the view feeds it.
check('a sign-in is answered only when no other site is still running in the tab', () => {
  const challenge = view.slice(view.indexOf('override fun onReceivedHttpAuthRequest'), view.indexOf('override fun shouldInterceptRequest'));
  const gate = challenge.indexOf('!httpAuth.ask(url, ');
  assert(gate > 0 && gate < challenge.indexOf('pendingAuth = request'), 'checked before the challenge is kept');
  assert(/!httpAuth\.ask\(url, [^\n]*\)\) \{\s*handler\.cancel\(\)\s*return\s*\}/.test(challenge), 'refused otherwise');
  assert(/if \(mainRequestGet\) HttpAuthTurn\.Retry\(url, typedLoad, pendingUserNav\) else null/.test(challenge), 'a form is never sent twice');
  assert(/private fun adoptWebView\(fresh: WebView\) \{\s*webView = fresh\s*httpAuth\.newView\(\)/.test(view));
  const link = view.slice(view.indexOf('override fun shouldOverrideUrlLoading'), view.indexOf('override fun onReceivedError'));
  assert(!link.includes('httpAuth.requested()'), 'a jump that is refused later must not count as a navigation');
});

check('a failed load ends the answer that went to it, so an older failure cannot', () => {
  const error = view.slice(view.indexOf('override fun onReceivedError'), view.indexOf('override fun onPageStarted'));
  const settles = error.indexOf('finishHttpAuth(failed, false)');
  assert(settles > 0 && settles < error.indexOf('!pageCallbacks.owns(failed)'), 'also when a jump already named the next address');
});

check('a refused sign-in is asked again once, whichever of finish and commit comes last', () => {
  const http = view.match(/override fun onReceivedHttpError\([\s\S]*?\n        \}/)[0];
  assert(/statusCode == 401 && httpAuth\.answered401\(request\.url\.toString\(\)\)\) endTryIfCommitted\(/.test(http));
  const again = view.slice(view.indexOf('private fun askAgain'), view.indexOf('fun answerHttpAuth'));
  assert(/generation != pageCallbacks\.generation\) return@post/.test(again), 'a newer navigation wins');
  assert(/loadMain\(retry\.url, typed = retry\.typed\)\s*httpAuth\.requested\(\)/.test(again), 'the page on screen is the old one from here on');
  const finished = view.split('override fun onPageFinished(')[1].split('override fun doUpdateVisitedHistory(')[0];
  assert(/val retry = httpAuth\.finished\(url, mainRequestUrl\)[\s\S]*askAgain\(retry\)\s*\}\s*$/.test(finished));
  const committed = view.split('override fun doUpdateVisitedHistory(')[1].split('private fun updateVisitedHistory(')[0];
  assert(/val retry = if \(currentView\(view\)\) httpAuth\.committed\(url, mainRequestUrl, !HttpAuthRules\.sameAddress\(sslRefusedUrl, url\)\) else null[\s\S]*askAgain\(retry\)/.test(committed));
  // The 401 page can show after the second load began.
  const shown = view.split('override fun onPageCommitVisible(')[1].split('override fun onPageFinished(')[0];
  assert(!/httpAuth\.(ended|committed|finished)\(/.test(shown), 'the late callback ends nothing');
});

check('a redirect on the same origin keeps the save waiting, and addresses compare without their fragment', () => {
  const link = view.slice(view.indexOf('override fun shouldOverrideUrlLoading'), view.indexOf('override fun onReceivedError'));
  assert(/if \(!request\.isRedirect \|\| !httpAuth\.carry\(uri\.toString\(\)\)\) cancelHttpAuth\(jump = !request\.isRedirect\)/.test(link));
  const cancel = view.slice(view.indexOf('private fun cancelHttpAuth('), view.indexOf('private fun askAgain'));
  assert(/val giveUp = httpAuth\.jumped\(\)\s+mainHandler\.post \{ giveUp\(\) \}/.test(cancel), 'a jump can overtake the commit of its own page');
  assert(/\} else \{\s*finishHttpAuth\(null, false\)/.test(cancel), 'everything else gives the save up at once');
  const carry = turn.slice(turn.indexOf('fun carry('), turn.indexOf('fun shown('));
  assert(carry.includes('!HttpAuthRules.sameOrigin(from.url, target)) return false'));
  assert(!/url [!=]= mainRequestUrl/.test(view), 'mainRequestUrl is compared through sameAddress');
  const settle = turn.slice(turn.indexOf('fun settle('), turn.indexOf('fun carry('));
  assert(settle.includes('!HttpAuthRules.sameAddress(target.url, url)') && settle.includes('HttpAuthRules.sameAddress(target.url, main)'));
});

check('clearing cookies also empties the sign-ins WebView holds in memory', () => {
  const data = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/BrowserData.kt');
  assert(/removeAllCookies \{[\s\S]*isFeatureSupported\(WebViewFeature\.DELETE_BROWSING_DATA\)[\s\S]*WebStorageCompat\.deleteBrowsingData\(WebStorage\.getInstance\(\)\)/.test(data));
});

// A frame as its start script sees it: its address, its origin, and the page around it, which throws when it isn't readable.
function frameWindow({ href, origin = 'null', parent = null, ancestors = [] }) {
  const win = { origin, location: { href, protocol: /^[a-z]+:/i.exec(href)[0], ancestorOrigins: ancestors } };
  win.self = win;
  win.window = win;
  win.parent = parent || win;
  win.top = parent ? parent.top : win;
  return win;
}

const unreadable = (top) => ({ top, get parent() { throw new Error('SecurityError'); }, get location() { throw new Error('SecurityError'); } });
const addressOf = (win) => vm.runInNewContext(`${injected('FRAME_ADDRESS')}\nframeAddress()`, win);

check('a frame sends its own address, and a blank one that of the page that wrote it', () => {
  const top = frameWindow({ href: 'http://shop.test/a/b?c=1', origin: 'http://shop.test' });
  assert.strictEqual(addressOf(top), 'http://shop.test/a/b?c=1');
  // Scheme, port and path stay: a rule can be about one path.
  for (const href of ['about:blank', 'about:blank?x', 'about:blank#x', 'about:srcdoc', 'blob:http://shop.test/1-2']) {
    assert.strictEqual(addressOf(frameWindow({ href, origin: 'http://shop.test', parent: top })), 'http://shop.test/a/b?c=1', href);
  }
  const blank = frameWindow({ href: 'about:blank', origin: 'http://shop.test', parent: top });
  assert.strictEqual(addressOf(frameWindow({ href: 'about:srcdoc', origin: 'http://shop.test', parent: blank })), 'http://shop.test/a/b?c=1', 'a blank frame in a blank frame');
  const ad = frameWindow({ href: 'https://ads.test/frame', origin: 'https://ads.test', parent: unreadable(top) });
  assert.strictEqual(addressOf(ad), 'https://ads.test/frame');
  assert.strictEqual(addressOf(frameWindow({ href: 'about:blank', origin: 'https://ads.test', parent: ad })), 'https://ads.test/frame', 'a blank frame in an ad goes by the ad, not by the page');
  assert.strictEqual(addressOf(frameWindow({ href: 'about:blank', origin: 'https://ads.test:8443', parent: unreadable(top) })), 'https://ads.test:8443/', 'a parent it may not read');
});

check('a sandboxed blank frame goes by its parent, and a frame that belongs to no site sends only its scheme', () => {
  const top = frameWindow({ href: 'https://shop.test/', origin: 'https://shop.test' });
  const boxed = (href, ancestors) => addressOf(frameWindow({ href, parent: unreadable(top), ancestors }));
  assert.strictEqual(boxed('about:srcdoc', ['https://ads.test', 'https://shop.test']), 'https://ads.test/');
  assert.strictEqual(boxed('about:srcdoc', ['null', 'https://shop.test']), 'about:', 'a hidden parent is not swapped for the page above it');
  assert.strictEqual(boxed('about:srcdoc', undefined), 'about:');
  assert.strictEqual(boxed('data:text/html,' + 'x'.repeat(5000), ['https://shop.test']), 'data:', 'its length doesn\'t matter');
  assert.strictEqual(addressOf(frameWindow({ href: 'about:blank', origin: 'null' })), 'about:blank', 'a top page never goes by another one');
  assert.strictEqual(addressOf(frameWindow({ href: 'blob:https://shop.test/1', origin: 'https://shop.test' })), 'blob:https://shop.test/1');
});

check('both worlds send that address, and Maglev takes the rules from it alone', () => {
  const src = read(`${BROWSER}/filters/CosmeticScripts.kt`);
  const start = src.split('fun start(')[1].split('fun isolated()')[0];
  assert(/append\(FRAME_ADDRESS\)[\s\S]*b\.forUrl\(frameAddress\(\), top\)/.test(start), 'the start script');
  assert(/append\(FRAME_ADDRESS\)[\s\S]*var page = frameAddress\(\)/.test(src.split('fun isolated()')[1]), 'the isolated world');
  // Which frames blocking is on for, and what one with no address gets, is run by CosmeticBridgeTest.
  const bridge = stripKotlinComments(read(`${BROWSER}/filters/CosmeticBridge.kt`));
  const answer = /fun answerUrl\([\s\S]*?\n    \}\n/.exec(bridge)[0];
  assert(/if \(scheme != "http" && scheme != "https"\) return noAddress\(asker, top\)/.test(answer), 'a frame with no web address is not looked up');
  assert(/val on = isOn\(asker, top, /.test(answer) && /val reply = if \(on\) cache\.lookup\(serial, key\) \{\s+lookUp\([^\n]*\n\s+\} else if \(tooEarly\(asker, top, own\)\) null else EMPTY\n/.test(answer), 'nothing is looked up while blocking is off, or while the view holds no page');
  assert(/lookUp\(address, uri\.host\.orEmpty\(\)/.test(answer) && /FilterStore\.cosmetic\(url\)/.test(bridge), 'the rules are those of the address that was sent');
  assert(!/asker\.host/.test(answer), 'the page the view shows says nothing about whose rules a frame gets');
  assert(/CHECKS_ONLY = """\{"css":\[\],"procedural":\[\],"exceptions":\[\],"generichide":true\}"""/.test(bridge), 'the safety-only reply has generichide true and no css or script');
  // CosmeticBridgeTest exercises forwarding, escaping and the reply size limit on the actual bridge.
});

check('script_calls stays optional and lossless, and names only the scriptlets the isolated world has a copy of', () => {
  const rs = read('native/maglev-core/src/filters/mod.rs');
  assert(/pub struct ScriptCall/.test(rs) && /skip_serializing_if = "Vec::is_empty"/.test(rs), 'ScriptCall is optional on Cosmetic');
  assert(/script: wrap_scriptlets\(&r\.injected_script\)/.test(rs), 'script stays intact for fallback and compat');
  assert(read('native/maglev-core/src/filters/tests.rs').includes('parse_script_calls_extracts_structured_calls_or_falls_back_empty'), 'Rust tests cover parse_script_calls');
  const forwarded = /ISOLATED_CALLS = setOf\(([^)]*)\)/.exec(read(`${BROWSER}/filters/CosmeticBridge.kt`))[1].match(/\w+/g);
  const copied = [...injected('ISOLATED_SCRIPTLETS').matchAll(/case '(\w+)':/g)].map((m) => m[1]);
  assert.deepStrictEqual(forwarded, copied);
  // GPL-3.0 asks for the notice with the code, and for the date it was changed. It names the version the copies were made from, which the hashes below hold.
  const notice = /Adapted from uBlock Origin ([\d.]+) \(https:\/\/github\.com\/gorhill\/uBlock\), Copyright \(C\) 2019-present Raymond Hill,\s+\*\s+GPL-3\.0-or-later\. Changed for Maglev on \d{4}-\d\d-\d\d\.[\s\S]*?\*\/\s+private const val ISOLATED_SCRIPTLETS/.exec(read(`${BROWSER}/filters/CosmeticScripts.kt`));
  assert.strictEqual(notice?.[1], JSON.parse(read('scripts/filter-resources.lock.json')).ubo.tag);
  // The copies were written from these files. When uBO's pin moves and one changes, read it again and change the copy with it.
  const files = JSON.parse(read('scripts/filter-resources.lock.json')).ubo.scriptlets;
  assert.deepStrictEqual(['attribute', 'cookie', 'localstorage', 'safe-self'].map((n) => files[`js/resources/${n}.js`].slice(0, 12)), ['c8cfbf5f44ba', '31cf19e9dd0f', 'ea2ebb44b818', '75739a88e26b']);
});

// The hider with procedural filters, in a page whose root, parsing and changes the test decides. `runs` counts how often
// the first filter looked at the page; timers and idle callbacks wait until the test runs them.
function hiderPage(filters, { generic = false, state = 'loading', root = true, find = () => [], globals = {} } = {}) {
  const hider = /private const val HIDER_BODY = """([\s\S]*?)"""/.exec(read(`${BROWSER}/filters/CosmeticScripts.kt`))[1];
  const p = { runs: 0, timers: [], idle: [], observers: [], parsed: null };
  p.scans = 0;
  const doc = { nodeType: 1, classList: [], getAttribute: () => 'current', querySelectorAll: () => { p.scans++; return []; } };
  const document = {
    readyState: state,
    documentElement: root ? doc : null,
    querySelectorAll: (sel) => { if (sel === filters[0].selector[0].arg) p.runs++; return find(sel); },
    evaluate: () => ({ snapshotLength: 0 }),
    addEventListener: (t, f) => { assert.strictEqual(t, 'DOMContentLoaded'); p.parsed = f; },
  };
  p.rootAppears = () => { document.documentElement = doc; p.observers[0].cb([]); };
  p.changes = (oldValue = 'previous') => p.observers[p.observers.length - 1].cb([{ type: 'attributes', target: doc, attributeName: 'class', oldValue }]);
  p.settle = () => { for (const t of p.timers.splice(0)) t.f(); for (const i of p.idle.splice(0)) i.f(); };
  vm.runInContext(`${hider}\nHider({ hide: () => {}, ask: () => {} }, { generichide: ${!generic}, procedural: ${JSON.stringify(filters.map((f) => JSON.stringify(f)))} });`, vm.createContext({
    document, location: { pathname: '/', search: '' },
    MutationObserver: class { constructor(cb) { this.cb = cb; p.observers.push(this); } observe() {} disconnect() {} },
    ...globals, setTimeout: (f, ms) => p.timers.push({ f, ms }), clearTimeout: (id) => { p.timers.splice(id - 1, 1); },
    requestIdleCallback: (f, o) => p.idle.push({ f, ms: o.timeout }), cancelIdleCallback: (id) => { p.idle.splice(id - 1, 1); },
  }));
  return p;
}
const cssFilter = (sel, action) => ({ selector: [{ type: 'css-selector', arg: sel }], action });

check('generic hider scans nested insertions once per mutation batch, including moved children', () => {
  const p = hiderPage([], { state: 'complete', generic: true });
  const scans = [];
  function element(tag, parentNode = null) {
    return { nodeType: 1, classList: [tag], parentNode, querySelectorAll() { scans.push(tag); return []; } };
  }
  const root = element('outer'), nested = element('nested', root), moved = element('moved');
  const cb = p.observers[0].cb;
  cb([{ addedNodes: [nested, root] }, { addedNodes: [root, moved] }]);
  assert.deepStrictEqual(scans, ['outer', 'moved']);
  nested.parentNode = null;
  cb([{ addedNodes: [nested] }]);
  assert.deepStrictEqual(scans, ['outer', 'moved', 'nested']);
});

check('procedural filters run at once only when the page is parsed, and wait for a quiet moment otherwise', () => {
  const p = hiderPage([cssFilter('.ad')], { root: false });
  p.rootAppears();
  assert.strictEqual(p.runs, 0, 'an almost empty page is not worth a run at its busiest moment');
  p.parsed();
  assert.strictEqual(p.runs, 1);
  p.settle();
  assert.strictEqual(p.runs, 1, 'the run that waited was for the same page');
  p.changes();
  p.changes();
  assert.strictEqual(p.runs, 1);
  const wait = p.timers[0].ms;
  p.timers.splice(0).forEach((t) => t.f());
  assert(wait + p.idle[0].ms <= 400, 'an ad that comes later is not left standing while the page is busy');
  p.settle();
  assert.strictEqual(p.runs, 2);
  assert.strictEqual(hiderPage([cssFilter('.ad')], { state: 'complete' }).runs, 1, 'a page that is parsed already');
});

check('dependent procedural rules run in order and resume listening after removal', () => {
  const calls = [];
  let watching = false;
  const page = hiderPage(['a','b'].map(s => cssFilter(s, { type: 'remove' })), {
    state: 'complete',
    find: s => {
      if (s === 'b' && !calls.includes('remove')) return [];
      calls.push('read ' + s);
      return [{ remove() { calls.push(watching ? 'observed' : 'remove'); } }];
    },
    globals: { MutationObserver: class { observe() { watching = true; } disconnect() { watching = false; } } },
  });
  assert.deepStrictEqual(calls, ['read a', 'remove', 'read b', 'remove']);
  assert(watching);
  assert.strictEqual(page.runs, 1);
});

check('a same-value attribute record does not schedule a procedural run', () => {
  const p = hiderPage([cssFilter('.ad')], { state: 'complete' });
  p.changes('current');
  p.settle();
  assert.strictEqual(p.runs, 1);
  p.changes();
  p.settle();
  assert.strictEqual(p.runs, 2);
});

check('procedural filters reuse patterns across candidates and mutations without collecting generic names', () => {
  let compiled = 0, removed = 0;
  const filter = cssFilter('.item', { type: 'remove' });
  filter.selector.push(
    { type: 'has-text', arg: '/sponsored/i' },
    { type: 'matches-attr', arg: 'data-*=promo*' },
    { type: 'matches-css-before', arg: 'color: red' },
    { type: 'matches-path', arg: '/^[/]/' },
  );
  const nodes = Array.from({ length: 100 }, (_, i) => ({
    textContent: i % 2 ? 'Sponsored' : 'Story',
    getAttributeNames: () => ['data-tag'], getAttribute: () => 'promotion',
    remove: () => removed++,
  }));
  const p = hiderPage([filter], { state: 'complete', find: () => nodes, globals: {
    RegExp: class extends RegExp { constructor(...args) { super(...args); compiled++; } },
    getComputedStyle: (_, pseudo) => ({ getPropertyValue: prop => pseudo === '::before' && prop === 'color' ? 'red' : 'blue' }),
  } });
  assert.deepStrictEqual([removed, compiled, p.scans], [50, 5, 0]);
  p.observers[0].cb([{ type: 'childList', addedNodes: [{ nodeType: 1, classList: [], querySelectorAll: () => { p.scans++; return []; } }] }]);
  p.settle();
  assert.deepStrictEqual([removed, compiled, p.scans], [100, 5, 0]);
  assert.strictEqual(hiderPage([], { state: 'complete' }).observers.length, 0);
});

check('a procedural filter works however long its argument is', () => {
  const long = Array.from({ length: 300 }, (_, i) => `.ad-${i}`).join(',');
  let removed = 0;
  hiderPage([cssFilter(long, { type: 'remove' })], { state: 'complete', find: () => [{ remove: () => removed++ }] });
  assert.strictEqual(removed, 1);
});

check('procedural :xpath starts at the document and keeps elements only, and an unknown selector stops nothing', () => {
  const src = read(`${BROWSER}/filters/CosmeticScripts.kt`);
  assert(!src.includes('matches-prop'), 'matches-prop must not be added to the isolated world');
  const hider = /private const val HIDER_BODY = """([\s\S]*?)"""/.exec(src)[1];
  assert(/gap = Math\.min\(gap \* 2, 4000\)/.test(hider), 'a slow run backs off');
  assert(/var roots = els === null \? \[document\] : els/.test(hider) && /node\.nodeType === 1/.test(hider), 'standalone :xpath evaluates on document and keeps element nodes only');
  assert(/document\.querySelectorAll\(a\)[\s\S]*?catch \(e\) \{ return \[\]; \}/.test(hider), 'old-WebView selector SyntaxError is caught safely');

  // Execute runProcs with standalone :xpath (filtering out non-element text node) and throwing :has() selector.
  const removed = [];
  const el = { nodeType: 1, style: { setProperty: () => {} }, remove: () => removed.push('el'), classList: { remove: () => {} }, removeAttribute: () => {} };
  const textNode = { nodeType: 3 };
  const fakeDoc = {
    readyState: 'complete',
    documentElement: null,
    querySelectorAll: (s) => { if (s.includes(':has(')) throw new SyntaxError('unsupported'); return []; },
    evaluate: () => ({ snapshotLength: 2, snapshotItem: (i) => (i === 0 ? textNode : el) }),
  };
  const hCtx = vm.createContext({
    document: fakeDoc,
    location: { pathname: '/', search: '' },
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: () => 1,
    clearTimeout: () => {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    Date, RegExp, JSON, Array, Math,
  });
  vm.runInContext(`${hider}\nHider({ hide: () => {}, ask: () => {} }, { generichide: true, procedural: [JSON.stringify({ selector: [{ type: 'xpath', arg: '//div' }], action: { type: 'remove' } }), JSON.stringify({ selector: [{ type: 'css-selector', arg: 'div:has(.ad)' }], action: { type: 'remove' } })] });`, hCtx);
  assert.deepStrictEqual(removed, ['el'], 'standalone :xpath removes element node and ignores non-element node; :has SyntaxError does not throw');
});

check('procedural runner handles leading matches-path, combinators, compound selectors, and deduplication', () => {
  const hider = /private const val HIDER_BODY = """([\s\S]*?)"""/.exec(read(`${BROWSER}/filters/CosmeticScripts.kt`))[1];

  function matchesCompound(el, sel) {
    const s = sel.trim();
    if (!s || /^[>+~]/.test(s) || /[^\w.#[\]="'\s>:-]/.test(s)) throw new SyntaxError(`bad selector: ${sel}`);
    let rest = s;
    const tagMatch = /^[a-zA-Z][\w-]*/.exec(rest);
    if (tagMatch) {
      if (el.tag !== tagMatch[0].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length) {
      if (rest[0] === '.') {
        const m = /^\.([\w-]+)/.exec(rest);
        if (!m) throw new SyntaxError(`bad class: ${sel}`);
        if (!el.classes.includes(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '[') {
        const m = /^\[([\w-]+)=(?:"([^"]*)"|'([^']*)')\]/.exec(rest);
        if (!m) throw new SyntaxError(`bad attr: ${sel}`);
        const expected = m[2] !== undefined ? m[2] : m[3];
        if (el.attrs[m[1]] !== expected) return false;
        rest = rest.slice(m[0].length);
      } else {
        throw new SyntaxError(`unsupported token: ${rest}`);
      }
    }
    return true;
  }

  function makeNode(tag, { classes = [], attrs = {}, text = '', children = [] } = {}) {
    const node = {
      nodeType: 1,
      tag: tag.toLowerCase(),
      classes,
      attrs,
      parentElement: null,
      children: [],
      style: fakeStyle(),
      removed: 0,
      classList: { contains: (c) => classes.includes(c), remove: (c) => { const i = classes.indexOf(c); if (i >= 0) classes.splice(i, 1); } },
      get textContent() { return text + this.children.map((c) => c.textContent).join(''); },
      get nextElementSibling() {
        if (!this.parentElement) return null;
        const idx = this.parentElement.children.indexOf(this);
        return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
      },
      matches(sel) { return matchesCompound(this, sel); },
      closest(sel) {
        for (let cur = this; cur; cur = cur.parentElement) if (cur.matches(sel)) return cur;
        return null;
      },
      remove() { this.removed++; },
      querySelectorAll(sel) {
        const trimmed = sel.trim();
        if (!trimmed || /^[>+~]/.test(trimmed)) throw new SyntaxError(`invalid querySelectorAll: ${sel}`);
        const out = [];
        const walkDescendants = (root, pred) => {
          for (const ch of root.children) {
            if (pred(ch)) out.push(ch);
            walkDescendants(ch, pred);
          }
        };
        if (trimmed.startsWith(':scope')) {
          const rest = trimmed.slice(':scope'.length).trim();
          if (!rest) return [this];
          if (rest.startsWith('>')) {
            const target = rest.slice(1).trim();
            for (const ch of this.children) if (ch.matches(target)) out.push(ch);
            return out;
          }
          walkDescendants(this, (n) => n.matches(rest));
          return out;
        }
        walkDescendants(this, (n) => n.matches(trimmed));
        return out;
      },
    };
    for (const ch of children) { ch.parentElement = node; node.children.push(ch); }
    return node;
  }

  function runHider(root, filters, location = { pathname: '/', search: '' }) {
    const document = {
      readyState: 'complete',
      documentElement: root,
      createElementNS: () => ({ style: fakeStyle() }),
      querySelectorAll(sel) {
        const trimmed = sel.trim();
        if (!trimmed || /^[>+~]/.test(trimmed)) throw new SyntaxError(`invalid document.querySelectorAll: ${sel}`);
        const out = [];
        const visit = (n) => {
          if (n.matches(trimmed)) out.push(n);
          for (const ch of n.children) visit(ch);
        };
        visit(root);
        return out;
      },
      evaluate: () => ({ snapshotLength: 0 }),
    };
    vm.runInContext(
      `${hider}\nHider({ hide: () => {}, ask: () => {} }, { generichide: true, procedural: ${JSON.stringify(filters.map((f) => JSON.stringify(f)))} });`,
      vm.createContext({
        document,
        location,
        MutationObserver: class { observe() {} disconnect() {} },
        setTimeout: () => 1,
        clearTimeout: () => {},
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
      }),
    );
  }

  const isHidden = (el) => el.style.getPropertyValue('display') === 'none' && el.style.getPropertyPriority('display') === 'important';

  // 1. Leading :matches-path (matching URL vs non-matching URL, including :style())
  {
    const mkTree = () => {
      const ad = makeNode('div', { classes: ['ad'] });
      const body = makeNode('body', { children: [ad] });
      return { root: makeNode('html', { children: [body] }), body, ad };
    };
    const pathFilters = [
      { selector: [{ type: 'matches-path', arg: '/article/' }, { type: 'css-selector', arg: ' .ad' }] },
      { selector: [{ type: 'matches-path', arg: '/article/' }, { type: 'css-selector', arg: ' body' }], action: { type: 'style', arg: 'overflow: visible !important;' } },
    ];
    const matched = mkTree();
    runHider(matched.root, pathFilters, { pathname: '/article/42', search: '' });
    assert(isHidden(matched.ad), 'leading :matches-path hides .ad when path matches');
    assert.strictEqual(matched.body.style.getPropertyValue('overflow'), 'visible');
    assert.strictEqual(matched.body.style.getPropertyPriority('overflow'), 'important');

    const skipped = mkTree();
    runHider(skipped.root, pathFilters, { pathname: '/home', search: '' });
    assert(!isHidden(skipped.ad), 'leading :matches-path skips .ad when path does not match');
    assert.strictEqual(skipped.body.style.getPropertyValue('overflow'), '');
  }

  // 2. Post-procedural >, +, ~, descendant, chained + ... > ..., and :upward(2) + .next-ad
  {
    const directAd = makeNode('div', { classes: ['ad'] });
    const nestedAd = makeNode('div', { classes: ['ad'] });
    const nestedWrap = makeNode('div', { classes: ['inner'], children: [nestedAd] });
    const sponsored = makeNode('div', { classes: ['item'], text: 'Sponsored', children: [directAd, nestedWrap] });
    const nextAd = makeNode('div', { classes: ['ad'] });
    const mid = makeNode('div', { classes: ['mid'] });
    const laterAd = makeNode('div', { classes: ['ad'] });
    const wrapChildAd = makeNode('div', { classes: ['ad'] });
    const afterLaterWrap = makeNode('div', { classes: ['wrap'], children: [wrapChildAd] });
    const siblingItem = makeNode('div', { classes: ['item'], text: 'Organic', children: [makeNode('div', { classes: ['ad'] })] });
    const level1 = makeNode('section', { children: [sponsored, nextAd, mid, laterAd, afterLaterWrap, siblingItem] });
    const upwardNextAd = makeNode('div', { classes: ['next-ad'] });
    const level2 = makeNode('main', { children: [level1] });
    const container = makeNode('div', { children: [level2, upwardNextAd] });

    // > child combinator: only direct child .ad of sponsored
    runHider(container, [{ selector: [{ type: 'css-selector', arg: '.item' }, { type: 'has-text', arg: 'Sponsored' }, { type: 'css-selector', arg: ' > .ad' }] }]);
    assert(isHidden(directAd), '> .ad hides direct child');
    assert(!isHidden(nestedAd), '> .ad does not hide deeper descendant');
    assert(!isHidden(siblingItem.children[0]), '> .ad does not hide non-matching item child');

    // + next-sibling combinator: only immediate next sibling .ad
    runHider(container, [{ selector: [{ type: 'css-selector', arg: '.item' }, { type: 'has-text', arg: 'Sponsored' }, { type: 'css-selector', arg: ' + .ad' }] }]);
    assert(isHidden(nextAd), '+ .ad hides immediate next sibling');
    assert(!isHidden(laterAd), '+ .ad does not hide later sibling');

    // ~ later-sibling combinator: hides laterAd too
    runHider(container, [{ selector: [{ type: 'css-selector', arg: '.item' }, { type: 'has-text', arg: 'Sponsored' }, { type: 'css-selector', arg: ' ~ .ad' }] }]);
    assert(isHidden(laterAd), '~ .ad hides later sibling');

    // Chained combinator after ~: ~ .wrap > .ad
    runHider(container, [{ selector: [{ type: 'css-selector', arg: '.item' }, { type: 'has-text', arg: 'Sponsored' }, { type: 'css-selector', arg: ' ~ .wrap > .ad' }] }]);
    assert(isHidden(wrapChildAd), '~ .wrap > .ad resolves trailing combinator chain');

    // Descendant combinator: ' .ad' hides nestedAd as well
    runHider(container, [{ selector: [{ type: 'css-selector', arg: '.item' }, { type: 'has-text', arg: 'Sponsored' }, { type: 'css-selector', arg: ' .ad' }] }]);
    assert(isHidden(nestedAd), 'descendant combinator hides nested descendant');

    // :upward(2) + .next-ad: sponsored -> level1 -> level2 -> next sibling upwardNextAd
    runHider(container, [{ selector: [{ type: 'css-selector', arg: '.item' }, { type: 'has-text', arg: 'Sponsored' }, { type: 'upward', arg: '2' }, { type: 'css-selector', arg: ' + .next-ad' }] }]);
    assert(isHidden(upwardNextAd), ':upward(2) + .next-ad hides sibling of ancestor');
  }

  // 3. Post-:upward compound selectors: :upward(1).card, :upward(1).card > .ad, and bracketed attr with >
  {
    const matchItem = makeNode('span', { classes: ['item'], text: 'Sponsored' });
    const cardChildAd = makeNode('div', { classes: ['ad'] });
    const cardParent = makeNode('div', { classes: ['card'], attrs: { 'data-tag': 'a > b' }, children: [matchItem, cardChildAd] });

    const nonCardItem = makeNode('span', { classes: ['item'], text: 'Sponsored' });
    const unrelatedDescCardAd = makeNode('div', { classes: ['ad'] });
    const unrelatedDescCard = makeNode('div', { classes: ['card'], children: [unrelatedDescCardAd] });
    const plainParent = makeNode('div', { classes: ['plain'], children: [nonCardItem, unrelatedDescCard] });
    const root = makeNode('div', { children: [cardParent, plainParent] });

    // :upward(1).card > .ad should hide cardChildAd only, never unrelatedDescCardAd
    runHider(root, [{ selector: [{ type: 'css-selector', arg: '.item' }, { type: 'has-text', arg: 'Sponsored' }, { type: 'upward', arg: '1' }, { type: 'css-selector', arg: '.card > .ad' }] }]);
    assert(isHidden(cardChildAd), ':upward(1).card > .ad hides child of matching .card parent');
    assert(!isHidden(unrelatedDescCardAd), ':upward(1).card > .ad never matches descendant .card under non-.card parent');

    // :upward(1)[data-tag="a > b"] > .ad splits outside [...] and "..."
    cardChildAd.style = fakeStyle();
    runHider(root, [{ selector: [{ type: 'css-selector', arg: '.item' }, { type: 'has-text', arg: 'Sponsored' }, { type: 'upward', arg: '1' }, { type: 'css-selector', arg: '[data-tag="a > b"] > .ad' }] }]);
    assert(isHidden(cardChildAd), 'compound split ignores > inside quoted attribute selector');

    // :upward(1).card hides cardParent only, never plainParent or unrelatedDescCard
    runHider(root, [{ selector: [{ type: 'css-selector', arg: '.item' }, { type: 'has-text', arg: 'Sponsored' }, { type: 'upward', arg: '1' }, { type: 'css-selector', arg: '.card' }] }]);
    assert(isHidden(cardParent), ':upward(1).card hides qualifying parent');
    assert(!isHidden(plainParent), ':upward(1).card does not hide non-qualifying parent');
    assert(!isHidden(unrelatedDescCard), ':upward(1).card never hides unrelated descendant .card');
  }

  // 4. Deduplication & invalid selector fail-closed
  {
    const item1 = makeNode('div', { classes: ['item'], text: 'Sponsored' });
    const item2 = makeNode('div', { classes: ['item'], text: 'Sponsored' });
    const sharedAd = makeNode('div', { classes: ['ad'] });
    const fallbackAd = makeNode('div', { classes: ['fallback'] });
    const root = makeNode('div', { children: [item1, item2, sharedAd, fallbackAd] });

    runHider(root, [
      { selector: [{ type: 'css-selector', arg: '.item' }, { type: 'has-text', arg: 'Sponsored' }, { type: 'css-selector', arg: ' ~ .ad' }], action: { type: 'remove' } },
      { selector: [{ type: 'css-selector', arg: '.item' }, { type: 'css-selector', arg: ' + ???' }], action: { type: 'remove' } },
      { selector: [{ type: 'css-selector', arg: '.fallback' }], action: { type: 'remove' } },
    ]);
    assert.strictEqual(sharedAd.removed, 1, 'overlapping ~ traversal removes shared sibling once');
    assert.strictEqual(fallbackAd.removed, 1, 'invalid post-procedural selector fails closed without stopping later filters');
  }
});

// What the isolated world does with `script_calls`, in a page of its own: `page.goes(state)` is the document getting on,
// `page.changes()` is a change its observers hear about, and timers run when `page.wait(ms)` has passed them.
function isolatedCalls(calls, { state = 'loading', local = {}, session = {}, denied = false, nodes = {} } = {}) {
  const store = (init) => {
    const m = new Map(Object.entries(init));
    return {
      get length() { return m.size; },
      key: (i) => [...m.keys()][i] ?? null,
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => { m.set(k, String(v)); },
      removeItem: (k) => { m.delete(k); },
      all: () => Object.fromEntries(m),
    };
  };
  const ls = store(local);
  const ss = store(session);
  let now = 0;
  const timers = [];
  const ready = new Set();
  const observers = new Set();
  const asked = [];
  const window = {};
  for (const [name, s] of [['localStorage', ls], ['sessionStorage', ss]]) {
    Object.defineProperty(window, name, { get() { if (denied) throw new Error('SecurityError'); return s; } });
  }
  const document = {
    readyState: state,
    querySelectorAll: (sel) => { asked.push(sel); if (sel.includes('!!')) throw new SyntaxError(sel); return nodes[sel] || []; },
    addEventListener: (t, f) => { assert.strictEqual(t, 'readystatechange'); ready.add(f); },
    removeEventListener: (t, f) => { ready.delete(f); },
  };
  const page = {
    asked, local: ls.all, session: ss.all, watching: () => observers.size,
    goes: (to) => { document.readyState = to; for (const f of [...ready]) f(); },
    changes: () => { for (const o of [...observers]) o.cb([]); },
    wait: (ms) => { now += ms; for (const t of timers.splice(0)) if (t.at <= now) t.f(); else timers.push(t); },
  };
  const ctx = vm.createContext({
    window, document, CSS: { escape: (x) => x },
    setTimeout: (f, ms) => timers.push({ f, at: now + (ms || 0) }),
    MutationObserver: class { constructor(cb) { this.cb = cb; } observe() { observers.add(this); } disconnect() { observers.delete(this); } },
  });
  vm.runInContext(`${injected('ISOLATED_SCRIPTLETS')}\nrunIsolatedCalls(${JSON.stringify(calls)});`, ctx);
  return page;
}
const call = (name, ...args) => ({ name, args });
const node = (attrs, classes = []) => {
  const a = new Set(attrs);
  const c = new Set(classes);
  return { a, c, removeAttribute: (k) => a.delete(k), classList: { remove: (k) => c.delete(k) } };
};

check('isolated storage calls: a list can only write the values uBO lets an untrusted one write', () => {
  const set = (value, before = {}) => isolatedCalls([call('setLocalStorageItem', 'k', value)], { local: before }).local();
  for (const v of ['true', 'False', 'yes', 'accepted', 'dismissed', 'null', 'undefined', '{}', '[]', '""', '', '"true"', '0', '-1', '32767', '-32767', '"12"']) {
    assert.deepStrictEqual(set(v), { k: v }, `${JSON.stringify(v)} is one of them`);
  }
  assert.deepStrictEqual(set('emptyArr'), { k: '[]' });
  assert.deepStrictEqual(set('emptyObj'), { k: '{}' });
  for (const v of ['{"role":"admin"}', 'admin', '32768', '-32768', '9999999999999', '1.5', '1e3', '--1', '-', ' true', 'eyJhbGciOiJIUzI1NiJ9', '$now$', '$REMOVE$', '"admin"', '"']) {
    assert.deepStrictEqual(set(v, { k: 'own' }), { k: 'own' }, `${JSON.stringify(v)} must be refused`);
  }
  assert.deepStrictEqual(isolatedCalls([call('setSessionStorageItem', 'k', '1'), call('setSessionStorageItem', 'l', 'admin')]).session(), { k: '1' });
  // The copies stand for the scriptlets that need no trust. The trusted ones may write anything, so they are not copied.
  assert.deepStrictEqual(isolatedCalls([call('trustedSetLocalStorageItem', 'k', 'true'), call('setConstant', 'k', 'true')]).local(), {});
  // A reload is the page's own scriptlet's: setting the item without it would be half the rule.
  assert.deepStrictEqual(isolatedCalls([call('setLocalStorageItem', 'k', 'true', 'reload', '1')]).local(), {});
});

check('isolated storage calls: $remove$ takes a pattern, and a broken one removes nothing', () => {
  const left = (key, local) => Object.keys(isolatedCalls([call('setLocalStorageItem', key, '$remove$')], { local }).local());
  const all = { ta_1: 'x', ta_2: 'x', beta_1: 'x', '/^ta_/': 'x', Ta_3: 'x' };
  assert.deepStrictEqual(left('/^ta_/', all), ['beta_1', '/^ta_/', 'Ta_3']);
  assert.deepStrictEqual(left('/^ta_/gi', all), ['beta_1', '/^ta_/'], 'a flag that keeps its place between tests skips no key');
  assert.deepStrictEqual(left('ta_1', all), ['ta_2', 'beta_1', '/^ta_/', 'Ta_3'], 'a plain key is the whole key');
  assert.deepStrictEqual(left('/(/', all), Object.keys(all));
});

check('isolated storage calls: a frame that may not have storage loses nothing else', () => {
  const box = node(['data-lock']);
  isolatedCalls([call('setLocalStorageItem', 'k', 'true'), call('setSessionStorageItem', 'k', '$remove$'), call('removeAttr', 'data-lock')], { denied: true, nodes: { '[data-lock]': [box] } });
  assert.strictEqual(box.a.size, 0);
});

check('isolated remove-attr and remove-class: as the rule says when, and for how long', () => {
  const nodes = { 'div.x[data-lock],div.x[data-ad]': [], 'body.blur': [], '[a]': [], '!!.c': [] };
  const late = (sel, attrs, classes) => { const n = node(attrs, classes); nodes[sel] = [n]; return n; };
  // The page is still empty when the answer comes, so what it holds once it is parsed counts too.
  let n;
  let p = isolatedCalls([call('removeAttr', 'data-lock | data-ad', 'div.x')], { nodes });
  n = late('div.x[data-lock],div.x[data-ad]', ['data-lock', 'data-ad', 'id']);
  p.goes('interactive');
  assert.deepStrictEqual([...n.a], ['id']);
  assert.strictEqual(p.watching(), 0, 'and then it is done');

  p = isolatedCalls([call('removeAttr', 'a', '', 'complete')], { nodes });
  n = late('[a]', ['a']);
  p.goes('interactive');
  p.changes();
  p.wait(1000);
  assert.strictEqual(n.a.size, 1, 'complete: not a moment before the page has loaded');
  p.goes('complete');
  assert.strictEqual(n.a.size, 0);

  p = isolatedCalls([call('removeAttr', 'a', '', 'stay')], { nodes, state: 'complete' });
  n = late('[a]', ['a']);
  p.changes();
  p.wait(1000);
  assert.strictEqual(n.a.size, 0, 'stay: also what comes later');
  assert.strictEqual(p.watching(), 1);

  p = isolatedCalls([call('removeAttr', 'a', '', 'asap', 'quitAfter', '10')], { nodes });
  n = late('[a]', ['a']);
  p.changes();
  p.wait(1000);
  assert.strictEqual(n.a.size, 0, 'quitAfter: until the seconds are over');
  p.wait(10000);
  assert.strictEqual(p.watching(), 0);

  p = isolatedCalls([call('removeClass', 'blur', 'body')], { nodes });
  n = late('body.blur', [], ['blur', 'keep']);
  p.changes();
  p.wait(1000);
  assert.deepStrictEqual([...n.c], ['keep'], 'a class is watched while the page loads');
  p.goes('complete');
  assert.strictEqual(p.watching(), 0);
  isolatedCalls([call('removeClass', 'c', '!!')], { nodes });
});

check('isolated remove-attr: one element that fails does not stop the ones after it', () => {
  const form = { removeAttribute: { name: 'removeAttribute' }, classList: {} };
  const after = node(['a']);
  isolatedCalls([call('removeAttr', 'a')], { nodes: { '[a]': [form, after] } });
  assert.strictEqual(after.a.size, 0);
});

check('the isolated world starts the hider first, and nothing in script_calls can stop it', () => {
  const answer = { css: ['.ad'], generichide: false, script_calls: [call('removeAttr', 'a')] };
  const done = isolatedWorld([answer]);
  assert.deepStrictEqual([done.sheets.length, done.order], [1, ['hider', 'calls']]);
  assert.deepStrictEqual(done.calls, [answer.script_calls]);
  const broken = isolatedWorld([answer], { callsThrow: true });
  assert.deepStrictEqual([broken.sheets.length, broken.hiders.length], [1, 1]);
  assert.deepStrictEqual(isolatedWorld([{ generichide: true, script_calls: [call('removeAttr', 'a')] }]).order, ['calls'], 'also on a page with nothing to hide');
});

// A whole script as Kotlin's buildString puts it together. `with` are the switches of `start` that are on.
function assembled(fn, ...on) {
  const src = read(`${BROWSER}/filters/CosmeticScripts.kt`);
  const part = (name) => new RegExp(`private const val ${name} = """([\\s\\S]*?)"""`).exec(src)[1];
  const names = Object.fromEntries([...src.matchAll(/const val (\w+) = "([^"\n]*)"/g)].map((m) => [m[1], m[2]]));
  let body = src.slice(src.indexOf(`fun ${fn}(`));
  body = body.slice(0, body.indexOf('\n    }\n'));
  if (!on.includes('once')) body = body.replace(/if \(once\) append\([^\n]*\n/, '');
  if (!on.includes('withHider')) body = body.replace(/if \(withHider\) \{[\s\S]*?\n        \}\n/, '');
  const text = (t) => t.replace(/\$(\w+)/g, (_, n) => names[n]);
  return [...body.matchAll(/append\((?:\s*"""([\s\S]*?)"""\s*|"((?:\\.|[^"\\])*)"|([A-Z_]+))\)/g)]
    .map(([, raw, quoted, name]) => (raw !== undefined ? text(raw) : quoted !== undefined ? text(JSON.parse(`"${quoted}"`)) : part(name))).join('');
}

function sheetRecording(record) {
  return class {
    cssRules = [];
    replaceSync(css) { record(css); }
    insertRule(rule, at) {
      if (rule.startsWith('.bad:unsupported')) throw new SyntaxError('unsupported selector');
      assert.strictEqual(at, this.cssRules.length);
      this.cssRules.push(rule);
      record(rule);
    }
  };
}

check('generic hiding appends each valid selector once to a single stylesheet', () => {
  for (const fallback of [false, true]) {
    const styles = [];
    const document = {
      adoptedStyleSheets: ['page sheet'],
      head: { appendChild: (style) => styles.push(style) },
      createElement: () => ({ textContent: '', appendChild(text) { this.textContent += text; } }),
      createTextNode: (text) => text,
    };
    vm.runInNewContext(`${injected('SHEET')}
      var hide = genericSheet();
      hide(['.ad', '.bad:unsupported', '.ad']);
      hide(['#more', '.ad']);
    `, {
      document,
      CSSStyleSheet: fallback ? undefined : sheetRecording(() => {}),
    });
    if (fallback) {
      assert.strictEqual(document.adoptedStyleSheets.length, 1);
      assert.strictEqual(styles.length, 1);
      assert.strictEqual(styles[0].textContent.match(/\.ad\{/g).length, 1);
      assert(styles[0].textContent.includes('#more{'));
    } else {
      assert.strictEqual(styles.length, 0);
      assert.strictEqual(document.adoptedStyleSheets.length, 2);
      assert.deepStrictEqual(document.adoptedStyleSheets[1].cssRules, ['.ad{display:none!important}', '#more{display:none!important}']);
    }
  }
});

// Runs a whole script in the frame `win` with one element in it, and gives back what it did there. `extra` adds the bridge.
function runWhole(win, script, extra, options) {
  const got = { sheets: [], asked: [], locked: node(['data-lock']) };
  const root = { nodeType: 1, id: 'ad-box', classList: ['ad'], querySelectorAll: () => [] };
  Object.assign(win, {
    document: {
      readyState: 'complete', documentElement: root, adoptedStyleSheets: [], baseURI: 'about:srcdoc', addEventListener() {}, removeEventListener() {},
      querySelectorAll: (sel) => (sel === '[data-lock]' ? [got.locked] : []),
    },
    CSSStyleSheet: sheetRecording((css) => got.sheets.push(css)),
    MutationObserver: class { observe() {} disconnect() {} },
    CSS: { escape: (x) => x }, setTimeout: (f) => f(), clearTimeout() {}, WeakMap, URL, Proxy, Reflect,
    WebSocket: class {}, Navigator: class { sendBeacon() {} },
  });
  extra(win, got);
  vm.runInNewContext(script, win, options);
  return got;
}

check('both scripts, put together, work in a sandboxed frame that may not have storage', () => {
  for (const s of [assembled('start'), assembled('start', 'withHider'), assembled('start', 'once', 'withHider')]) new vm.Script(s);
  const run = (script, extra) => {
    const win = frameWindow({ href: 'about:srcdoc', ancestors: ['https://shop.test'], parent: unreadable({}) });
    Object.defineProperty(win, 'localStorage', { get() { throw new Error('SecurityError'); } });
    return runWhole(win, script, extra);
  };
  const rules = { css: ['.site-ad'], procedural: [], exceptions: [], generichide: false };
  const world = run(assembled('isolated'), (win, got) => {
    const h = { postMessage(text) {
      const m = JSON.parse(text);
      got.asked.push(m);
      if (m.t === 'init') assert.match(text, /^\{"t":"init","borrowed":true,"url":/);
      else assert.match(text, /^\{"t":"ids","n":\d+,"frame":false,"classes":/);
      const calls = [call('setLocalStorageItem', 'k', 'true'), call('removeAttr', 'data-lock')];
      h.onmessage({ data: JSON.stringify(m.t === 'init' ? { t: 'init', ...rules, script_calls: calls } : { t: 'ids', n: m.n, selectors: ['.ad'] }) });
    } };
    win.maglevHider = h;
  });
  assert.strictEqual(world.asked[0].url, 'https://shop.test/');
  assert.deepStrictEqual(world.sheets, ['.site-ad{display:none!important}', '.ad{display:none!important}'], 'the site\'s styles and the generic ones');
  assert.strictEqual(world.locked.a.size, 0, 'and the calls that need no storage');
  const page = run(assembled('start'), (win, got) => {
    const Native = win.WebSocket;
    win.MaglevFilters = { forUrl: (...a) => { got.asked.push(a); return JSON.stringify(rules); }, blockSocket: () => true, blockBeacon: () => true, blockFrame: () => false };
    got.wrapped = () => win.WebSocket !== Native;
  });
  assert.deepStrictEqual(page.asked, [['https://shop.test/', false]]);
  assert.deepStrictEqual(page.sheets, ['.site-ad{display:none!important}']);
  assert(page.wrapped(), 'its sockets are checked');
});

// A page with frames in it as the isolated world of the page around sees them. Each frame is {src, sandbox, srcdoc, doc}.
// With `ids`, which answers a question about classes, it runs on a clock.
function pageWithFrames(frames, answer, ids, url = 'https://shop.test/a') {
  const p = { asked: [], sheets: [], observers: [], loads: [] };
  if (ids) onClock(p);
  const root = (inner = [], names = []) => ({ nodeType: 1, localName: 'html', id: '', classList: names, firstElementChild: inner[0] || null, querySelectorAll: (sel) => (sel === 'iframe' ? inner : []) });
  p.docOf = (name, address, inner, names) => ({
    URL: address, readyState: 'complete', documentElement: root(inner, names), adoptedStyleSheets: [], addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [], root,
    defaultView: { CSSStyleSheet: sheetRecording((css) => p.sheets.push([name, css])) },
  });
  p.frame = ({ doc = null, sandbox = null, ...attrs }) => ({
    nodeType: 1, localName: 'iframe', id: '', classList: [], querySelectorAll: () => [], contentDocument: doc, sandbox: { contains: (t) => sandbox.split(' ').includes(t) },
    hasAttribute: (k) => (k === 'sandbox' ? sandbox !== null : k in attrs), getAttribute: (k) => (k in attrs ? attrs[k] : null),
  });
  const win = frameWindow({ href: url, origin: 'https://shop.test' });
  runWhole(win, assembled('isolated'), () => {
    win.document = p.docOf('page', url, frames(p));
    win.document.addEventListener = (t, f) => { if (t === 'load') p.loads.push(f); };
    win.CSSStyleSheet = win.document.defaultView.CSSStyleSheet;
    win.MutationObserver = class { constructor(cb) { this.cb = cb; } observe(on) { p.observers.push({ on, cb: this.cb }); } disconnect() {} };
    if (ids) Object.assign(win, { setTimeout: p.setTimeout, clearTimeout: p.clearTimeout });
    const h = { postMessage(text) {
      const m = JSON.parse(text);
      if (m.t === 'init') p.asked.push(m);
      else if (ids) { p.setTimeout(() => h.onmessage({ data: JSON.stringify({ t: 'ids', n: m.n, ...ids(m) }) }), 1); return; }
      h.onmessage({ data: JSON.stringify(m.t === 'init' ? { t: 'init', ...answer(m) } : { t: 'ids', n: m.n, selectors: [] }) });
    } };
    win.maglevHider = h;
  });
  p.shows = (...classes) => p.observers.filter((o) => o.on === win.document.documentElement).forEach((o) => o.cb([{ type: 'attributes', target: { nodeType: 1, id: '', classList: classes } }]));
  p.styled = () => p.sheets.map(([name]) => name).sort();
  return p;
}
const siteRules = (m) => ({ generichide: true, ...(m.borrowed ? { css: ['.ad'] } : {}) });

check('the isolated world of the page hides ads in the blank frames no script of Maglev reaches', () => {
  // WebView sends its scripts to a new frame by a message, and the empty document a frame begins with is there before it.
  const p = pageWithFrames((q) => [
    q.frame({ doc: q.docOf('blank', 'about:blank') }),
    q.frame({ doc: q.docOf('written', 'https://shop.test/a') }),
    q.frame({ src: 'about:blank?x', doc: q.docOf('query', 'about:blank?x') }),
    q.frame({ srcdoc: '', sandbox: 'allow-same-origin', doc: q.docOf('still', 'about:srcdoc') }),
    q.frame({ doc: q.docOf('outer', 'about:blank', [q.frame({ doc: q.docOf('inner', 'about:blank') })]) }),
  ], siteRules);
  assert.deepStrictEqual(p.styled(), ['blank', 'inner', 'outer', 'query', 'still', 'written']);
  assert.deepStrictEqual(p.asked.map((m) => [m.url, m.borrowed]), [['https://shop.test/a', false], ['https://shop.test/a', true]], 'one question for all of them');
});

check('a written frame is found on a page whose address has a fragment', () => {
  // document.open() gives the frame the page's address without it.
  for (const url of ['https://shop.test/a#top', 'https://shop.test/a#/list?x=1']) {
    const p = pageWithFrames((q) => [
      q.frame({ doc: q.docOf('written', 'https://shop.test/a') }),
      q.frame({ doc: q.docOf('moved', 'https://shop.test/a#ad') }),
      q.frame({ doc: q.docOf('another page', 'https://shop.test/b#top') }),
    ], siteRules, undefined, url);
    assert.deepStrictEqual(p.styled(), ['moved', 'written'], url);
  }
});

check('a frame that has Maglev\'s scripts, or that the page may not read, is left alone', () => {
  const p = pageWithFrames((q) => [
    q.frame({ srcdoc: '', doc: q.docOf('srcdoc', 'about:srcdoc') }),
    q.frame({ srcdoc: '', sandbox: 'allow-same-origin allow-scripts', doc: q.docOf('boxed', 'about:srcdoc') }),
    q.frame({ src: '/own.html', doc: q.docOf('own', 'https://shop.test/own.html') }),
    q.frame({ src: 'https://ads.test/frame', doc: q.docOf('not loaded yet', 'about:blank') }),
    q.frame({ src: 'https://ads.test/frame' }),
  ], siteRules);
  assert.deepStrictEqual([p.styled(), p.asked.length], [[], 1], 'and nothing is asked for them');
  const off = pageWithFrames((q) => [q.frame({ doc: q.docOf('blank', 'about:blank') })], () => ({}));
  assert.deepStrictEqual([off.styled(), off.observers.length], [[], 0], 'blocking off');
});

check('a blank frame that comes later, or is written anew, gets its styles too', () => {
  const p = pageWithFrames(() => [], siteRules);
  const doc = p.docOf('late', 'about:blank');
  const late = p.frame({ doc });
  p.observers.filter((o) => o.on.URL === 'https://shop.test/a').forEach((o) => o.cb([{ type: 'childList', addedNodes: [late] }]));
  assert.deepStrictEqual(p.styled(), ['late']);
  doc.documentElement = doc.root();
  p.observers.filter((o) => o.on === doc).forEach((o) => o.cb([{ type: 'childList', addedNodes: [doc.documentElement] }]));
  assert.deepStrictEqual(p.styled(), ['late', 'late'], 'document.open() made another root');
  late.contentDocument = p.docOf('loaded', 'about:blank?x');
  p.loads.forEach((f) => f({ target: late }));
  assert.deepStrictEqual(p.styled(), ['late', 'late', 'loaded']);
});

check('a frame that is loaded again inside a written frame is still seen', () => {
  // document.open() takes every listener off the document, those of an isolated world too.
  const p = pageWithFrames(() => [], siteRules);
  const doc = p.docOf('outer', 'about:blank'), loads = new Set();
  doc.addEventListener = (type, f) => { if (type === 'load') loads.add(f); };
  const changed = (on, added) => p.observers.filter((o) => o.on === on).forEach((o) => o.cb([{ type: 'childList', addedNodes: [added] }]));
  changed(p.observers.find((o) => o.on.URL === 'https://shop.test/a').on, p.frame({ doc }));
  assert.strictEqual(loads.size, 1);
  loads.clear();
  const inner = p.frame({ src: 'about:blank?x' });
  doc.documentElement = doc.root([inner]);
  changed(doc, doc.documentElement);
  inner.contentDocument = p.docOf('inner', 'about:blank?x');
  loads.forEach((f) => f({ target: inner }));
  assert.deepStrictEqual(p.styled(), ['inner', 'outer', 'outer']);
});

check('hundreds of blank frames share the allowance of the frames, and the page keeps its own', () => {
  const bridge = read(`${BROWSER}/filters/CosmeticBridge.kt`);
  const max = Number(/MAX_ID_CALLS = (\d+)/.exec(bridge)[1]);
  // The bridge's own words for whose question it is. The script is the top frame's, so WebView says that of all it sends.
  const ofPage = /"ids" -> \{[\s\S]{0,650}?fromWorld = true, top = (.+)\)\n/.exec(bridge)[1];
  const used = {}, asked = [];
  const p = pageWithFrames(
    (q) => Array.from({ length: 300 }, (_, i) => q.frame({ doc: q.docOf(`frame${i}`, 'about:blank', [], [`ad${i}`]) })),
    () => ({ generichide: false }),
    (m) => {
      const kind = vm.runInNewContext(ofPage, { isMainFrame: true, m: { optBoolean: (k) => m[k] === true } }) ? 'page' : 'frames';
      if (!used[kind] || p.now - used[kind].start > WINDOW) used[kind] = { start: p.now, n: 0 };
      const again = ++used[kind].n > max;
      asked.push({ at: p.now, kind, again, classes: m.classes });
      return again ? { again } : { selectors: m.classes.map((c) => `.${c}`) };
    },
  );
  p.runTo(1000);
  p.shows('new-ad');
  p.runTo(2000);
  assert(p.sheets.some(([name, css]) => name === 'page' && css.startsWith('.new-ad{')), 'a new ad on the page itself goes at once');
  assert.deepStrictEqual(asked.filter((q) => q.kind === 'page').map((q) => q.classes), [['new-ad']], 'only that one is the page\'s own question');
  assert.strictEqual(asked.filter((q) => !q.again).length, max + 1, 'the frames get no more than their allowance');
  p.runTo(4 * WINDOW);
  assert.strictEqual(new Set(p.styled()).size, 301, 'every frame gets its turn');
  for (let i = 0; i < 300; i++) {
    const times = asked.filter((q) => q.classes.includes(`ad${i}`)).map((q) => q.at);
    assert(times.every((at, k) => !k || at - times[k - 1] > WINDOW), 'and is refused at most once in a window');
  }
});

check('isolated hiders resend the exact exceptions only when their cache entry is missing', () => {
  const messages = [];
  const exceptions = ['.allowed', '#banner > .ad'];
  const p = pageWithFrames(() => [], () => ({ generichide: false, exceptions, exceptionKey: 1 }), (m) => {
    messages.push(m);
    if (messages.length === 1) return { missingExceptions: true };
    return { selectors: ['.ad'] };
  });
  p.shows('ad');
  p.runTo(1000);
  p.shows('more');
  p.runTo(2000);
  assert.strictEqual(messages.length, 3);
  assert.strictEqual(messages[0].exceptionKey, 1);
  assert.strictEqual(messages[0].exceptions, undefined);
  assert.strictEqual(messages[0].n, messages[1].n);
  assert.deepStrictEqual(messages[1].exceptions, exceptions);
  assert.strictEqual(messages[2].exceptions, undefined);
});

check('both worlds tell the hider when Maglev had no room for its question', () => {
  // On one page: the first question is refused, and the names are hidden all the same.
  const turns = (script, extra) => {
    const answers = [{ again: true }, { selectors: ['.ad'] }];
    const win = frameWindow({ href: 'https://shop.test/', origin: 'https://shop.test' });
    let asked = 0;
    const got = runWhole(win, script, (w) => extra(w, () => { asked++; return answers.shift(); }));
    return [asked, got.sheets];
  };
  const hidden = ['.ad{display:none!important}'];
  assert.deepStrictEqual(turns(assembled('isolated'), (win, next) => {
    const h = { postMessage(text) {
      const m = JSON.parse(text);
      h.onmessage({ data: JSON.stringify(m.t === 'init' ? { t: 'init', generichide: false } : { t: 'ids', n: m.n, ...next() }) });
    } };
    win.maglevHider = h;
  }), [2, hidden]);
  assert.deepStrictEqual(turns(assembled('start', 'withHider'), (win, next) => {
    win.MaglevFilters = { forUrl: () => '{"generichide":false}', hiddenIds: () => JSON.stringify(next()) };
  }), [2, hidden]);
});

check('the start script says when the page\'s policy let no scriptlet run, and only then', () => {
  const run = ({ evalRuns, elementRuns }) => {
    const p = { ran: 0, refused: [] };
    runWhole(frameWindow({ href: 'https://shop.test/a', origin: 'https://shop.test' }), assembled('start'), (win) => {
      win.ran = () => { p.ran++; };
      win.document.createElement = () => ({ textContent: '', remove() {} });
      win.document.documentElement.appendChild = (el) => {
        if (!elementRuns) return;
        win.document.currentScript = el;
        vm.runInContext(el.textContent, win);
        win.document.currentScript = null;
      };
      win.MaglevFilters = { forUrl: () => '{"generichide":true,"script":"ran();\\n"}', scriptsRefused: (...a) => p.refused.push(a) };
    }, evalRuns ? {} : { contextCodeGeneration: { strings: false } });
    return [p.ran, p.refused];
  };
  assert.deepStrictEqual(run({ evalRuns: true, elementRuns: true }), [1, []]);
  assert.deepStrictEqual(run({ evalRuns: false, elementRuns: true }), [1, []], 'the element ran them');
  assert.deepStrictEqual(run({ evalRuns: false, elementRuns: false }), [0, [['https://shop.test/a']]], 'by the address it asked with');
});

check('the storage copies go only to a document whose own scriptlets did not run', () => {
  // Which answer holds them is worldReply, and what is noted of a page is GivenStyles, both run by CosmeticBridgeTest.
  const bridge = stripKotlinComments(read(`${BROWSER}/filters/CosmeticBridge.kt`));
  assert(/@JavascriptInterface\s+fun scriptsRefused\(url: String\?\) \{/.test(bridge) && /caches\.of\(page\(\)\.privatePage\)\.given\.refused\(FilterStore\.engineSerial, keyOf\(uri\.scheme, uri\.encodedAuthority, uri\.encodedPath\)\)/.test(bridge), 'noted in the tab\'s own cache, and for a private page in its private one');
  assert.strictEqual((bridge.match(/keyOf\(/g) || []).length, 3, 'under the key the answers have');
  assert(/scriptsRefused = cache\.given\.wasRefused\(serial, key\)/.test(bridge));
  const storage = /STORAGE_CALLS = setOf\(([^)]*)\)/.exec(bridge)[1].match(/\w+/g);
  const writing = [...injected('ISOLATED_SCRIPTLETS').matchAll(/case '(\w+)':[^\n]*setItem\(/g)].map((m) => m[1]);
  assert.deepStrictEqual(storage, writing);
});

check('a blank frame in a page with a long address is looked up as that page, and by the isolated world on its own allowance', () => {
  const limit = Number(/MAX_URL_CHARS = (\d+)/.exec(read(`${BROWSER}/filters/CosmeticBridge.kt`))[1]);
  const long = 'https://shop.test/a/b?next=' + 'x'.repeat(300000);
  const top = frameWindow({ href: long, origin: 'https://shop.test' });
  for (const href of ['about:blank', 'about:srcdoc']) {
    const calls = [];
    const bridge = { forUrl: (...a) => { calls.push(['forUrl', ...a]); return '{}'; }, hiddenIds: () => { calls.push(['hiddenIds']); return '{}'; } };
    const frame = () => frameWindow({ href, origin: 'https://shop.test', parent: top });
    runWhole(frame(), assembled('start'), (win) => { win.MaglevFilters = bridge; });
    assert.deepStrictEqual(calls, [['forUrl', long, false]], `${href}: all of it, for Maglev to cut`);
    const world = runWhole(frame(), assembled('isolated'), (win, got) => {
      win.MaglevFilters = bridge;
      win.maglevHider = { postMessage(text) {
        const m = JSON.parse(text);
        got.asked.push(m);
        win.maglevHider.onmessage({ data: JSON.stringify(m.t === 'init' ? { t: 'init', generichide: false } : { t: 'ids', n: m.n, selectors: ['.ad'] }) });
      } };
    });
    assert.strictEqual(calls.length, 1, `${href}: a call to the page's bridge would count in the allowance a page can spend`);
    assert.deepStrictEqual(world.asked.map((m) => m.t), ['init', 'ids'], href);
    const sent = world.asked[0].url;
    assert(long.startsWith(sent) && sent.length > limit && sent.length < 10000, `${href}: cut, and still over the limit, so that Maglev looks up the same address for both worlds`);
    assert.deepStrictEqual(world.sheets, ['.ad{display:none!important}'], `${href}: its ads are hidden`);
  }
});

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\ntest-browser-contract: all checks passed');
