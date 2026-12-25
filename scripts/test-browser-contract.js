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

check('Back and Forward settle on matching history commits without a page finish', () => {
  for (const method of ['goBack', 'goForward']) {
    const body = view.split('fun ' + method + '() {')[1].split('\n    }')[0];
    assert.match(body, /expectMain\(backForward\.getItemAtIndex.*\?\.url\)\s+traversalMode = documentMode\s+.*webView\.go/);
  }
  assert.match(view, /private fun expectMain\(url: String\?\)\s*\{\s*navigationUrl = url\s+synchronized\(tracker\) \{\s*pageCallbacks\.begin\(url\)\s+mainRequests\.expect\(url\)\s*\}/);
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
  assert(/isn't available in this build/.test(ts), 'plain fallback message');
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
  assert(view.includes('Navigator.prototype,\'globalPrivacyControl\'') && /get:function\(\)\{return true\}/.test(view), 'navigator.globalPrivacyControl is true');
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
  assert(/val types = RequestType\.candidates\(false, headers, url\)/.test(view) && /1 -> blocked = true\s*2 -> return false/.test(view) && /return blocked/.test(view), 'blocked when a candidate blocks and none is excepted');
  assert(/val frame = frameSource\(request\.requestHeaders, page\)/.test(view) && /val from = if \(frame != null && type !in LOADED_BY_STYLESHEETS\) frame else source/.test(view), 'a cross-site frame\'s requests are judged against that frame');
  assert(/"media" !in types && CnameUncloak\.eligible\(host, page\)/.test(view), 'a first-party video is not uncloaked into a third party');
  assert(/EMPTY_FRAME =[\s\S]*?background:transparent/.test(view), 'the frame page is transparent');
  const scripts = read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/CosmeticScripts.kt`);
  const bridge = read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/CosmeticBridge.kt`);
  assert(scripts.includes('b.blockFrame') && bridge.includes('fun blockFrame'), 'refused iframes are collapsed through a yes/no bridge call');
  assert(scripts.includes('b.blockBeacon') && bridge.includes('fun blockBeacon'), 'beacons are checked through a yes/no bridge call');
  // A $redirect stub is still served as a 200 the page can load.
  assert(/val stub = types\.firstNotNullOfOrNull \{ RedirectResponse\.responseFor\(url, from, it, method\) \}\n[^\n]*\n\s*return stub \?: failedLoad\(headers\)/.test(view), 'redirects first, then the failure');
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
  assert(/setServiceWorkerClient\(serviceWorkerClient\)/.test(view), 'client registered');
  assert(/if \(!watchedProfiles\.add\(name\)\) return/.test(view), 'once per profile');
  assert(/watchServiceWorkers\(w, profileName\)/.test(view), 'registered from createWebView');
  // WebView refuses setProfile once getProfile was called, and a tab learns that it is private after its WebView was built.
  const watch = /private fun watchServiceWorkers\([\s\S]*?\n        \}\n/.exec(view);
  assert(watch && /val profile = if \(ownProfile != null && [^\n]*MULTI_PROFILE\)\) WebViewCompat\.getProfile\(w\) else null/.test(watch[0]), 'getProfile only after setProfile');
  assert.strictEqual((view.match(/WebViewCompat\.getProfile\(/g) || []).length, 1, 'no other call can lock the profile');
  const client = /object : ServiceWorkerClient\(\) \{[\s\S]*?\n        \}/.exec(view);
  assert(client && /try \{\s*serviceWorkerAnswer\(request\)\s*\} catch \(_: Throwable\) \{\s*null\s*\}/.test(client[0]), 'the client never throws');
  const answer = /private fun serviceWorkerAnswer[\s\S]*?\n        \}/.exec(view);
  assert(answer && answer[0].includes('it.blockingOn('), 'respects each view\'s switch for the site');
  assert(answer[0].includes('blockedAnswer('), 'same decision as the page');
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
  assert(/override fun trace\(line: String\) \{\s*if \(prBuild\) Log\.i\(FILE_TAG, line\)/.test(view), 'tracing is for pull request builds only');
  assert(/onConsoleMessage[\s\S]{0,160}if \(prBuild &&/.test(view) && view.includes('traceFileHook(view)'), 'page errors and the hook check are logged in pull request builds only');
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
  assert(/return if \(now\) ed\.commit\(\)/.test(store) && /if \(!saveMarksLocked\(now = true\)\) return false/.test(store) && /if \(gate == "full" \|\| gate == "unsaved"\) \{[\s\S]*?compileFailed\([^\n]*\n\s+return "failed"/.test(store), 'a compile whose try could not be saved does not start');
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
  assert(/if \(gate == "full"\) \{[\s\S]{0,300}compileFailed\(e, staged\.isNotEmpty\(\), canary = false\)/.test(store), 'a compile that got no slot fails like one out of time');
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
  assert(/if \(!outcome\.stale && outcome\.reached\)[^\n]*putLong\("checkedAt", System\.currentTimeMillis\(\)\)/.test(store) && /val f = FilterFetch\.fetch\([^\n]*\n\s+o\.reached = true/.test(store) && /listOfNotNull\(newest, checked\)\.any \{ it <= now && now - it < DAY_MS \}/.test(store), 'a run that got answers counts for a day');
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
  assert(/if \(kind == "quickFix"\) ListsUpdater\.markQuickFixRun\(c, true\)/.test(fetched) && /finally \{\s+if \(kind == "quickFix"\) ListsUpdater\.markQuickFixRun\(c, false\)/.test(fetched) && !/markRun\(/.test(fetched + quick), 'its killed compiles are counted, and never against the daily job');
  // A daily run that failed leaves "Couldn't update" on the row. It goes once the host has answered the 8-hour check, and
  // that check, which says nothing in Settings, never puts it there.
  assert(/if \(!fallback\) \{\s+noteAnswered\(c, list\)\s+o\.answered\.add\(id\)/.test(fetched) && /if \(kind == "quickFix"\) failedUpdate = failedUpdate - \(o\.answered - o\.refused - staged\.keys\)/.test(fetched), 'an answered check of the quick fixes ends "Couldn\'t update"');
  assert(/if \(jobKind != "quickFix"\) failedUpdate = failedUpdate \+ \(jobStagedIds/.test(fn('compileFailed')), 'a quick fix that fails a canary marks no row');
  // The fallback's copy is one to two days old, so it must not put back a list that went live since, nor look new.
  assert(/fallback = kind != "quickFix"/.test(fetched) && /if \(list\.pinnedFirst \|\| !fallback\) throw e/.test(read(`${ENGINE}/android/src/main/java/com/maglev/engine/browser/filters/FilterFetch.kt`)), 'the 8-hour check never asks for the fallback copy');
  assert(/if \(fallback && !ListChange\.fallbackFits\(now, old\?\.updatedAt\)\) \{\s+o\.failed\.add\(id\)\s+FilterFetch\.hostOf\(list\.url\)\?\.let \{ o\.failedHosts\.add\(it\) \}\s+continue\s+\}/.test(fetched) && fetched.indexOf('fallbackFits(') < fetched.indexOf('writeText('), 'a fallback copy never replaces one that went live since it was made, and the update says the host didn\'t answer');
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
  assert(/listFiles\(\)\?\.forEach \{ if \(it\.name !in named\) it\.delete\(\) \}/.test(fn('loadKeptLocked')) && /dropKeptLocked\(gen\.have\)\s+afterLiveLocked\(\)/.test(fn('startUp')) && /it\.name\.startsWith\("gen-"\) && it != promoted\.dir\) it\.deleteRecursively\(\)/.test(swapped), 'left-over texts are deleted');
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
  const root = { nodeType: 1, localName: 'html', querySelectorAll: () => made };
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
  const t = new p.window.WebSocket('/rel');
  assert.strictEqual(p.log.asked.length, 1, 'only wss: addresses are asked about');
  assert.strictEqual(t.url, '/rel', 'passed through untouched');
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
  assert(/takeLookup\(uri\.host\.orEmpty\(\)\)\) return whenSpent/.test(bridge), 'the per-host budget applies');
  assert(/blockSocket[^\n]*whenSpent = true/.test(bridge) && /blockBeacon[^\n]*whenSpent = true/.test(bridge), 'spent budget blocks sockets and beacons');
  assert(/blockFrame[^\n]*whenSpent = false/.test(bridge), 'spent budget leaves frames alone');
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
  // Maglev may be behind another app when the page commits. A tab change has already reported false by then.
  assert(/httpAuth\.submit\(request\.url\) \{ promise\.resolve\(it && !destroyed\) \}/.test(answer), 'a sign-in accepted in the background is saved');
  assert(!answer.includes('promise.resolve(true)'), 'submitting is not acceptance');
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

check('a refused sign-in is asked again once, whichever of finish and commit comes last', () => {
  const http = view.match(/override fun onReceivedHttpError\([\s\S]*?\n        \}/)[0];
  assert(/statusCode == 401 && httpAuth\.answered401\(request\.url\.toString\(\)\)\) endTryIfCommitted\(/.test(http));
  const again = view.slice(view.indexOf('private fun askAgain'), view.indexOf('fun answerHttpAuth'));
  assert(/generation != pageCallbacks\.generation\) return@post/.test(again), 'a newer navigation wins');
  assert(/loadMain\(retry\.url, typed = retry\.typed\)\s*httpAuth\.requested\(\)/.test(again), 'the page on screen is the old one from here on');
  const finished = view.split('override fun onPageFinished(')[1].split('override fun doUpdateVisitedHistory(')[0];
  assert(/val retry = httpAuth\.finished\(url, mainRequestUrl\)[\s\S]*askAgain\(retry\)\s*\}\s*$/.test(finished));
  const committed = view.split('override fun doUpdateVisitedHistory(')[1].split('private fun updateVisitedHistory(')[0];
  assert(/val retry = if \(currentView\(view\)\) httpAuth\.committed\(url, mainRequestUrl, !loadFailed && sslRefusedUrl == null\) else null[\s\S]*askAgain\(retry\)/.test(committed));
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

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\ntest-browser-contract: all checks passed');
