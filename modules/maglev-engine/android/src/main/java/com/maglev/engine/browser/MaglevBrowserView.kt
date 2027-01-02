package com.maglev.engine.browser

import com.maglev.engine.EngineHost
import com.maglev.engine.browser.filters.BridgePage
import com.maglev.engine.browser.filters.CosmeticBridge
import com.maglev.engine.browser.filters.CosmeticScripts
import com.maglev.engine.browser.filters.FilterStore
import com.maglev.engine.browser.filters.ListNames
import com.maglev.engine.browser.filters.RedirectResponse
import com.maglev.engine.browser.filters.RequestType
import com.maglev.engine.browser.passwords.PagePasswords
import com.maglev.engine.browser.passwords.InCharge
import com.maglev.engine.browser.passwords.PasswordCharge
import com.maglev.engine.browser.passwords.Passwords
import com.maglev.engine.browser.passwords.page.PasswordPage
import com.maglev.engine.browser.passwords.page.PasswordPageLink
import com.maglev.engine.browser.passwords.page.StorePageDesk
import com.maglev.engine.browser.passwords.PasswordDesk
import com.maglev.engine.browser.passwords.Secret
import com.maglev.engine.passwordReply
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.SystemClock
import android.print.PrintAttributes
import android.print.PrintManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.view.ContextThemeWrapper
import android.view.KeyEvent
import android.view.MotionEvent
import org.json.JSONObject
import org.json.JSONTokener
import android.text.InputType
import android.util.SparseArray
import android.view.View
import android.view.ViewStructure
import android.view.autofill.AutofillValue
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.HttpAuthHandler
import android.webkit.WebViewClient
import kotlin.concurrent.thread
import android.util.Log
import android.widget.FrameLayout
import com.maglev.engine.update.AppUpdater
import com.maglev.engine.videosites.signin.PrivateMarker
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ScriptHandler
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream
import java.net.URISyntaxException
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

/**
 * Which playlists get a row, by address or by type alike. A place stands for one video: what a main playlist names takes
 * none. A playlist mostly comes before anyone has read the main one, and holds a place until then. When a server has no
 * place left the oldest row makes room, because the newest is most likely the video the person just opened. It comes back
 * when a place turns out not to be needed. Rows are known by their id, and every set here is bounded.
 */
internal class ManifestAdmissions(private val gate: StreamSniffGate = StreamSniffGate()) {
    private val parts = LinkedHashSet<String>()
    // Rows that made room. Each may come back once, when the page returns to its video. Nine live channels that are all
    // asked for again and again would otherwise push each other out for as long as the page is open.
    private val dropped = LinkedHashMap<String, StreamSniffGate.Place>()
    private val returned = LinkedHashSet<String>()

    /**
     * Whether the playlist at [url] gets a row. [main] is the row of the main playlist that names it. Rows that [keep]
     * holds, such as the one that plays, never make room. [drop] hears of each row that does.
     */
    @Synchronized fun admit(url: String, main: String? = null, keep: (String) -> Boolean = { false }, drop: (String) -> Unit = {}): Boolean {
        val id = FoundClassifier.requestAddress(url)?.let(FoundClassifier::idOf) ?: return false
        if (main != null && main in dropped) return false
        if (id in gate || id in parts) return true
        if (main != null) {
            addPart(id, keep, drop)
            return true
        }
        if (id in dropped && id in returned) return false
        if (!gate.admit(url)) {
            val oldest = gate.inTheWay(url, keep) ?: return false
            gate.release(oldest)?.let { dropped[oldest] = it }
            if (dropped.size > MAX_REMEMBERED) dropped.remove(dropped.keys.first())
            drop(oldest)
            if (!gate.admit(url)) return false
        }
        if (dropped.remove(id) != null) remember(returned, id)
        return true
    }

    /** Whether the playlist at [url] could have a row without another making room. It takes no place. */
    @Synchronized fun hasRoom(url: String): Boolean {
        val id = FoundClassifier.requestAddress(url)?.let(FoundClassifier::idOf) ?: return false
        return id !in dropped && (id in gate || id in parts || gate.hasRoom(url))
    }

    /**
     * The main playlist at row [main] names [urls]: those give their places back, and rows that made room take them. The
     * main one goes first, or its qualities would stand as rows of their own. [back] hears of each row that returns.
     */
    @Synchronized fun names(
        main: String, urls: Collection<String>, keep: (String) -> Boolean = { false }, back: (String) -> Unit = {}, drop: (String) -> Unit = {},
    ) {
        for (url in urls) {
            val id = FoundClassifier.requestAddress(url)?.let(FoundClassifier::idOf) ?: continue
            if (id == main) continue
            // One that made room has nothing to wait for any more.
            dropped.remove(id)
            if (gate.release(id) != null) addPart(id, keep, drop)
        }
        for (id in listOf(main) + dropped.keys.reversed()) {
            if (!gate.admit(dropped[id] ?: continue)) continue
            dropped.remove(id)
            back(id)
        }
    }

    private fun addPart(id: String, keep: (String) -> Boolean, drop: (String) -> Unit) {
        parts.add(id)
        if (parts.size <= MAX_PARTS) return
        val oldest = parts.firstOrNull { !keep(it) } ?: return
        parts.remove(oldest)
        drop(oldest)
    }

    private fun remember(ids: LinkedHashSet<String>, id: String) {
        ids.add(id)
        if (ids.size > MAX_REMEMBERED) ids.remove(ids.first())
    }

    @Synchronized fun clear() {
        gate.clear()
        parts.clear()
        dropped.clear()
        returned.clear()
    }

    companion object {
        const val MAX_PARTS = 200
        private const val MAX_REMEMBERED = 256
    }
}

/**
 * The in-app browser view: an ExpoView that hosts one android.webkit.WebView,
 * checks every request against the filter lists in `shouldInterceptRequest` (filters/FilterStore), lists the media and files the page loads, and refuses what the browser rules refuse
 * (off-site app links, local-network hosts and the like). One page at a time; the WebView lives only while the view is mounted.
 */
@SuppressLint("ViewConstructor", "SetJavaScriptEnabled", "ClickableViewAccessibility")
class MaglevBrowserView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {

    // Event names are the property names; they must match Events(...) in MaglevEngineModule.
    private val onPage by EventDispatcher<Map<String, Any?>>()
    private val onFound by EventDispatcher<Map<String, Any?>>()
    private val onPlayingMedia by EventDispatcher<Map<String, Any?>>()
    private val onBlockedCount by EventDispatcher<Map<String, Any?>>()
    private val onHttpAuth by EventDispatcher<Map<String, Any?>>()
    private val onPasswordFill by EventDispatcher<Map<String, Any?>>()
    private val onPasswordCharge by EventDispatcher<Map<String, Any?>>()
    private val onDownloadRequest by EventDispatcher<Map<String, Any?>>()
    private val onMagnet by EventDispatcher<Map<String, Any?>>()
    private val onRefused by EventDispatcher<Map<String, Any?>>()
    private val onCrashed by EventDispatcher<Map<String, Any?>>()
    private val onPageNote by EventDispatcher<Map<String, Any?>>()
    private val onNewWindow by EventDispatcher<Map<String, Any?>>()
    private val onPopupRequest by EventDispatcher<Map<String, Any?>>()
    private val onPopupBlocked by EventDispatcher<Map<String, Any?>>()
    private val onLongPress by EventDispatcher<Map<String, Any?>>()
    private val onMediaHit by EventDispatcher<Map<String, Any?>>()
    private val onFindResult by EventDispatcher<Map<String, Any?>>()
    // A main-frame load the lists block as a page (`$document`), or the first engine that never came.
    private val onBlockedPage by EventDispatcher<Map<String, Any?>>()
    // A main-frame load that failed (no such site, no connection, refused). The TS side shows its own page over WebView's.
    private val onLoadError by EventDispatcher<Map<String, Any?>>()
    // Reload start / end.
    private val onReloadState by EventDispatcher<Map<String, Any?>>()
    // No WebView could be made for this view: the screen swaps to "The browser can't open".
    private val onNoWebView by EventDispatcher<Map<String, Any?>>()

    override val shouldUseAndroidLayout: Boolean = true

    private val mainHandler = Handler(Looper.getMainLooper())
    private val mainRequests = MainRequests()
    private val archiveHandoff = ArchiveHandoff()
    // Headers of recent page requests, for playlists found later by their response type (StreamSniff).
    private val recentHeaders = RecentRequestHeaders()
    private val posted = SentRequests()
    private val earlyRequests = EarlyRequests()
    private val tracker = FoundTracker(askedAt = { recentHeaders.get(it)?.asked })
    // Numbers the page's requests, so Found can tell a main playlist from its qualities whatever is recognised first.
    private val requestsSeen = AtomicLong()
    // The WebView field still points at the retired renderer while its replacement is built.
    @Volatile private var requestView: WebView? = null
    // Per page load: which playlists found by type become items, and whether a player frame's blob: video was noted.
    private val manifestAdmissions = ManifestAdmissions()
    @Volatile private var sniffBlobNoted = false
    // Per page load: a playlist (HLS or DASH) became an item, by address or by type.
    @Volatile private var streamFound = false
    // Per page load: the note that a player can't be saved waits, because a file or playlist was found.
    private var blobOwed = false
    // Per page load: the page played something protected, so no file a script loaded is listed.
    private var lockedSeen = false
    /** Rows of this page that only a playlist written out in it names, over all its frames. */
    private var writtenLists = 0
    /** Playlists only the page's own scripts told of. They are counted apart, so they never cost another row its place. */
    private val answered = StreamSniffGate()
    // Per page load: files a script loaded, the frame that told of each, and whether its player asked for all of it.
    private class ScriptedFile(val frame: JavaScriptReplyProxy, val whole: Boolean)
    private val scripted = HashMap<String, ScriptedFile>()
    // Per page load: the items StreamSniff added. A frame reports a playlist once, so Scan again puts these back.
    private val sniffed = ArrayList<FoundItem>()
    private val playing = PlayingFrames<JavaScriptReplyProxy>()
    private val playingRunnable = Runnable { tellPlaying() }
    private var playingTold = 0L
    // The rows of what plays or came along, for the request threads: they never make room for another playlist.
    @Volatile private var playingRows: Set<String> = emptySet()
    private val carried = CarriedRows<JavaScriptReplyProxy>()
    private val carriedRunnable = Runnable { letGo(carried.settle()) }
    // A stream came along with its player, so its numbered pieces are still no files. Apart from [hlsSeen], which says
    // that this view has a stream: a film of the new view may have an address that only looks like a piece.
    @Volatile private var carriedHls = false
    private val blockedPage = AtomicInteger(0)
    private val blockedTotal = AtomicInteger(0)
    // Per page load: blocked requests by host (hosts only, never a path or query), so the debug log can show whether
    // blocking broke a site. The cap keeps a page that loads from thousands of hosts cheap.
    private val blockedHosts = java.util.concurrent.ConcurrentHashMap<String, AtomicInteger>()
    // The host the tally above belongs to: pageHost has already moved to the next page when the tally is written.
    @Volatile private var tallyHost: String? = null
    // True when the tally above was counted in a private tab. Such a tally is dropped without a log line, even if the tab
    // leaves private mode before the next page starts.
    @Volatile private var tallyPrivate = false
    /** Made once per view. The count restarts at 0 when a tab's view is made again, and this id is how the app tells. */
    private val viewId = java.util.UUID.randomUUID().toString()
    private val flushScheduled = AtomicBoolean(false)
    private val flushRunnable = Runnable { flush() }
    // Delayed page scan after a same-document navigation. Main thread only.
    private val scanRunnable = Runnable { if (!destroyed) scan() }
    // resetFound() arrived while the page was loading: scan once the load ends.
    private var scanAfterLoad = false

    // Set in init. Never read once [destroyed] is true without it: a view whose WebView couldn't be made starts destroyed.
    private lateinit var webView: WebView
    private lateinit var browserDesktop: BrowserDesktop
    // Cached so shouldInterceptRequest (background thread) never touches webView.settings.
    @Volatile private var currentUserAgent: String = ""
    @Volatile private var destroyed = false
    // [destroyed] because no WebView could be made or rebuilt, not because React Native dropped the view: reload and
    // typing an address may try to make one again ([recoverWebView]). Main thread.
    private var noWebView = false

    // Props. adBlock, allowHosts, pageHost, nonce and hlsSeen are read on WebView's background threads.
    @Volatile private var adBlock = true
    @Volatile private var allowHosts: List<String> = emptyList()
    private var desktopMode = false
    private var allImages = false
    // 28: text size in percent, 50..200. Applied again to every WebView this view creates.
    private var textZoom = 100
    // Third-party cookies are blocked unless the user turns "Block cookies from other sites" off.
    // Declared before init, which builds the first WebView and reads it.
    private var blockThirdPartyCookies = true
    // The sites "Allow cookies from other sites" is on for, and when this tab's WebView follows them. Before init too.
    private val siteCookies = SiteCookies(
        now = { SystemClock.uptimeMillis() },
        later = { ms, run -> mainHandler.postDelayed({ if (!destroyed) run() }, ms) },
        onChange = { allow -> if (!destroyed) WebViewSupport.cookieManager()?.setAcceptThirdPartyCookies(webView, allow) },
    )
    // Global Privacy Control: the Sec-GPC header on main-frame loads and navigator.globalPrivacyControl in pages.
    // Declared before init, like the cookie flag, because the first WebView reads it.
    private var globalPrivacyControl = true
    private var gpcScript: ScriptHandler? = null
    // The file hook's document-start registration (see installFileHook).
    private var fileHookScript: ScriptHandler? = null
    // "Try https first". Off: http:// addresses load as they are, with no https try.
    private var httpsFirst = true
    // Private browsing: the page cache is bypassed (LOAD_NO_CACHE). Cookies are wiped from JS when the browser is left.
    // Volatile: noteNetwork reads it on WebView's background threads.
    @Volatile private var privateMode = false
    // The private profile this view's WebView uses (WebViewCompat.setProfile), or null for the Default profile. Its cookies
    // never enter the Default jar a read with your account looks at. Only the main thread writes it; a service worker's
    // request, which is judged by the tabs of its own profile, reads it on another one.
    @Volatile private var profileName: String? = null
    // True while this view holds one count of the fallback private marker (phones with no profiles, or a setProfile that
    // threw). Main thread only.
    private var markedFallback = false
    // The marker couldn't be written: this view loads nothing until private mode changes, because a page loaded now would
    // set cookies the marker doesn't know about.
    private var privateRefused = false
    // Hosts whose https try failed in this view while private. Never shared with normal tabs; forgotten when private mode changes or the view is destroyed.
    private val privateFallbackHosts: MutableSet<String> =
        java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())
    private var pendingUrl: String? = null
    private var requestedUrl: String? = null
    /** The page a crash took. Reload opens it, since the new WebView has no address. Null once the tab has another page. */
    private var crashedUrl: String? = null
    private var firstReferrer: String? = null
    /** The first load has gone out with the referrer: the next load of any kind, and the end of this one, drop it. */
    private var referrerSent = false
    /**
     * The main-frame load in flight was started by Maglev itself (a typed or opened address) and no page link or script
     * has navigated since. A download that ends such a load had only [loadReferer] as its Referer, never the page the
     * tab was showing before: sending that one makes anti-hotlink hosts answer with an HTML page.
     */
    private var typedLoad = false
    private var loadReferer: String? = null
    /** The typed address and its server-redirect targets (no #fragment): only a download of one of these is the typed file. */
    private val typedUrls = mutableSetOf<String>()

    /** The tab's next page, a history step, a reload or a stop ends the typed load: later downloads are the page's own. */
    private fun clearTypedLoad() {
        typedLoad = false
        loadReferer = null
        typedUrls.clear()
    }

    /** One form for both sides: the typed text and the address WebView reports (case, port, encoding) compare equal. */
    private fun typedKey(url: String): String = (FoundClassifier.normalize(url.trim()) ?: url.trim()).substringBefore('#')

    // 24.10. Main thread only.
    private var active = true
    private var popupPolicy = "ask"
    private var popupAllowHosts: List<String> = emptyList()
    // Sites whose untapped pop-ups, redirects and app hand-offs are always refused. Main thread only.
    private var popupBlockHosts: List<String> = emptyList()
    private var redirectBlockHosts: Set<String> = emptySet()
    private var redirectAllowPairs: Set<Pair<String, String>> = emptySet()
    private val pageCallbacks = PageCallbacks()
    // A server hop can arrive before WebView's visible URL changes. Keep the last main-frame request for its source.
    @Volatile private var navigationUrl: String? = null
        set(value) {
            field = value
            traversalMode = null
            navigationPending = value != null
        }
    // Covers the gap between requesting a navigation and WebView reporting progress.
    private var navigationPending = false
    // A second traversal can supersede the first before its queued reload runs.
    private var documentMode = false
    private var traversalMode: Boolean? = null
    private var queuedTraversal: Long? = null

    /** Back and Forward within a document have no network start to apply a changed user agent. */
    private fun settleTraversal(view: WebView) {
        navigationPending = false
        val served = traversalMode ?: return
        traversalMode = null
        if (served == desktopMode || loading) return
        val generation = pageCallbacks.generation
        queuedTraversal = generation
        mainHandler.post {
            if (queuedTraversal != generation) return@post
            queuedTraversal = null
            if (currentView(view) && generation == pageCallbacks.generation && served != desktopMode &&
                !loading && !navigationPending && view.progress == 100 &&
                historyMode.canReload(view.copyBackForwardList().currentIndex, view.url)) {
                reloadMainFrame()
            }
        }
    }

    /** Downloads and history changes can also arrive outside the pending navigation. */
    private fun matchesNavigation(url: String?): Boolean {
        val expected = navigationUrl ?: return false
        return url != null && FoundClassifier.navigationAddress(url) == FoundClassifier.navigationAddress(expected)
    }

    // The current document has finished loading at least once. Redirects during its first load are part of the page.
    private var loadedOnce = false
    // A view mounted hidden finishes its first load before it is paused (a paused WebView may not load).
    private var firstLoadDone = false
    private var pausePending = false
    // Pop-up capture WebViews that exist right now. Main thread only.
    private val captures = HashSet<WebView>()
    // The last main-frame navigation was a server redirect: it continues the load, so it does not start a new document.
    private var redirectInFlight = false
    // One-shot allowance for the exact URL followRedirect loads, so the redirect rule does not hold it again.
    private var followAllowUrl: String? = null
    // When the last tap ended (uptimeMillis), 0 while a touch is still down. Main thread.
    private var tapAt = 0L
    // Windows and cross-site navigations already let through for the current tap. A second one in one tap is not the user's.
    private var tapUses = 0
    // Back-button hijacking: what made each history entry, whether the navigation in flight is the user's, and
    // how many entries and downloads the current tap has already vouched for.
    private val history = HistoryFlags()
    private val historyMode = HistoryMode()
    private var pendingUserNav = false
    private var entryTapUses = 0
    private var dlTapUses = 0
    // The https try that has not loaded yet. It ends only when its https page commits, it falls back, or a new
    // navigation replaces it. host/httpUrl are the address the user asked for (what a fallback loads and remembers);
    // hosts are every host the try has touched through redirects, so a failure or commit on any of them is its own;
    // seen are the http addresses already upgraded in this try, to spot a redirect loop.
    private class HttpsTry(val host: String, val httpsUrl: String, val httpUrl: String) {
        val hosts = mutableSetOf(HttpsFirst.bareHost(host))
        val seen = mutableSetOf(httpUrl)
        // The https address this try is loading now (the first one, or the latest redirect hop).
        var lastHttps = httpsUrl
        fun owns(url: String?): Boolean = HttpsFirst.hostOf(url)?.let { HttpsFirst.bareHost(it) in hosts } == true
    }
    private var upgrade: HttpsTry? = null
    // Bumped by every load the user starts (startLoad, a followed redirect, Back, Forward, Reload, Stop), so a load that
    // waited for the lists (startLoad) doesn't start after the user went elsewhere. Main thread.
    private var startToken = 0
    // Failed https addresses whose error page WebView has not put in its history yet. The error page commits a moment
    // after the fallback starts, so it is marked "skip on Back" when it is recorded, not when the fallback begins.
    // Cleared once the http page that replaced them is recorded.
    private val failedHttpsPending = mutableSetOf<String>()
    private var fallbackHttpPending: String? = null
    // The https address whose try failed, until the next page starts. Its error page finishes like a real page would, and
    // must be reported as failed so it never lands in History.
    private var failedTryKey: String? = null
    // One timer per try, so a server that never answers https still falls back to http.
    private val upgradeTimeout = Runnable { onUpgradeTimeout() }
    // Which main-frame document the last tap vouches for. docEpoch changes with every new document.
    private var docEpoch = 0
    private var vouchEpoch = -1
    private var vouchCarry = false
    // When the last key press happened, and user activation since the previous history entry.
    private var keyAt = 0L
    private val activation = ActivationLatch()

    // The page the blocker judges by. Request threads and the cosmetic bridge read it once per question; only the main
    // thread writes it.
    @Volatile private var pageState = PageState()
    private val pageHost: String? get() = pageState.host
    // Element hiding for this view. It reads the same switch the network check does (`blockingOn`), and the page the view shows.
    private val cosmetic = CosmeticBridge(
        page = {
            val page = askingPage()
            BridgePage(page.host, page.scheme, page.privatePage, ::loadingHosts, noPage = page.docUrl == null) { host -> blockingOn(host, page.exemptSite) }
        },
        // Never called for a private page.
        onTruncated = { kind, size, cap -> if (prBuild) Log.i(FILTERS_TAG, "cosmetic dropped $kind: $size > $cap") },
    )
    @Volatile private var curUrl: String = ""
    // URL of the current document, kept to tell a same-document navigation (pushState) from a fragment change.
    // Also the source the filter lists judge a request by, read on WebView's request threads.
    private val docUrl: String? get() = pageState.docUrl
    // "Reload without blocking": the site (registrable domain) whose visit is exempt, until the tab goes to another site or
    // its private setting changes.
    private val exemptSite: String? get() = pageState.exemptSite
    @Volatile private var curTitle: String = ""
    // From the start of a navigation until the new page's title arrives, the WebView may still report the old page's title.
    @Volatile private var titleStale = false
    /** Width of the best icon the page being shown has offered so far. */
    private var iconWidth = 0
    internal var showSiteIcons = true
    private var iconGeneration = SiteIcons.generation
    @Volatile private var nonce: String = ""
    // Sniffers can run in the page world. Never give them the scanner bridge nonce.
    private var documentId = java.util.UUID.randomUUID().toString()
    private val declarations = LegacyPlaylists<JavaScriptReplyProxy>()
    private var legacySniff = false
    // Of the WebView that is there now: the isolated script is in, and the one that hands it the page's answers.
    private var sniffInWorld = false
    private var answersIn = false
    // A WebView without profiles can retain its private document when the setting changes.
    private val privateDocument: Boolean get() = pageState.privatePage
    // The private session this view is in now (its profile's name or the marker's), and the one its page was loaded in. A
    // download asks for the cookies of the page's session, also when the setting changed after the page was loaded.
    @Volatile private var privateSession: String? = null
    @Volatile private var documentSession: String? = null
    private val sniffers = mutableMapOf<JavaScriptReplyProxy, Boolean>()
    // Retain issued slots until the document changes. Replacing iframes cannot replenish this budget.
    private val inspections = mutableSetOf<JavaScriptReplyProxy>()
    private var historyChanged = false
    internal var mediaInspection = false
        set(value) {
            if (field == value) return
            field = value
            if (!value) thumbnail.discard()
            syncInspections()
        }
    // A reply proxy addresses only the isolated script in the frame that requested it.
    // Bound the number retained for late commits and same-document history changes.
    private val frameScanners = FrameScan.Channels<JavaScriptReplyProxy>(tracker)
    @Volatile private var hlsSeen = false
    @Volatile private var lastFlush = 0L
    private var progress = 0
    private var loading = false
    /** The address of the main-frame request WebView made last (every redirect hop too). Background thread writes. */
    @Volatile private var mainRequestUrl: String? = null
    // That request was a GET, so it may be sent again.
    @Volatile private var mainRequestGet = true
    private val httpAuth = HttpAuthTurn()
    // Whether the phone's password app or Maglev is in charge of the page on screen.
    internal val pagePasswords = PagePasswords()
    // The page's sign-in forms, while Maglev is in charge.
    private val passwordPage = PasswordPage<JavaScriptReplyProxy>(
        desk = StorePageDesk(context.applicationContext),
        post = { page, message -> runCatching { page.postMessage(message) } },
        later = { ms, run -> mainHandler.postDelayed({ run() }, ms) },
        tell = { if (!destroyed) onPasswordFill(it) },
        nothingSaved = { sayInCharge(InCharge.MAGLEV) },
        personLoads = { startToken },
        now = { SystemClock.uptimeMillis() },
    )
    private val passwordLink = PasswordPageLink { sender, page, origin, main, data ->
        if (sender === webView && !destroyed && !pageForgotten) passwordPage.message(page, origin, main, data)
    }
    // The address the last main-frame server redirect pointed at; null once a navigation that is not a redirect starts.
    // A load that fails on it was reached through the site's own redirect, not typed or tapped by the user.
    private var redirectTarget: String? = null
    /** The address whose certificate was refused as a main-frame load; null when none. Main thread. */
    private var sslRefusedUrl: String? = null
    /** True from a main-frame load error until the next load starts. Main thread. */
    @Volatile private var loadFailed = false

    /** The current load has a page on screen (onPageCommitVisible), so WebView's raw error page is gone from view. */
    private var pageCommitted = false
    private var lastSentPage = -1
    private var lastSentTotal = -1

    // What the user typed in the address bar (the url prop and loadUrl). Only those may open blocked or LAN pages.
    private var typedUrl: String? = null
    private var typedHost: String? = null
    // Where the url prop came from: "link" (a maglev:// deep link or the card) loads through the link-tap refusals and is never typed.
    private var urlFromLink = false
    // The tab this view shows (prop tabId), '' when unknown. Its page state is saved in TabStates when the view
    // is destroyed and restored instead of the first load when the tab wakes. restoreTried: only before the first load.
    private var tabId = ""
    private var restoreTried = false
    @Volatile private var pageForgotten = false

    // Save as PDF: the last save of a page in this tab. Main thread.
    private var saving: PageSave? = null

    // Fullscreen video.
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var customViewHost: ViewGroup? = null
    private var previousOrientation: Int = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED

    private val bridge = PageScanBridge { json -> onScanReport(json) }

    // Files the page builds itself (blob: and data: downloads), copied out when the user tapped Download or Export.
    private val fileJobs = PageFileJobs(object : PageFileHost {
        override val context: Context get() = this@MaglevBrowserView.context
        override fun alive() = !destroyed
        override fun userAsked(consume: Boolean): Boolean {
            // The same rule a link download follows: a tap on this page, used once.
            val asked = DownloadRules.tapped(tapAge(), dlTapUses, pendingUserNav, vouchEpoch == docEpoch, loading)
            if (consume) {
                dlTapUses++
                pendingUserNav = false
            }
            return asked
        }
        override fun runJs(js: String, done: ((String?) -> Unit)?) {
            if (destroyed) return
            webView.evaluateJavascript(js, if (done == null) null else ValueCallback<String> { r -> done(r) })
        }
        override fun ready(f: ReadyFile) {
            // The finished file reaches the screen as an ordinary tapped download; its address is the hand-over on this phone.
            onDownloadRequest(
                mapOf(
                    "tapped" to true,
                    "url" to f.url,
                    "mime" to f.mime.ifBlank { null },
                    "size" to f.size.toDouble(),
                    "name" to f.name,
                    "userAgent" to webView.settings.userAgentString,
                    "referer" to (webView.url ?: curUrl).ifEmpty { null },
                    "handed" to true,
                    "installer" to f.installer,
                    "private" to fromPrivate(),
                    "session" to pageSession(),
                ),
            )
        }
        override fun note(kind: String) {
            onPageNote(mapOf("note" to kind))
        }
        override fun post(r: () -> Unit) {
            mainHandler.post { r() }
        }
        override fun trace(line: String) {
            if (prBuild && !fromPrivate()) Log.i(FILE_TAG, line)
        }
    })

    // Pull to reload. The WebView sits inside this layout (https://developer.android.com/reference/androidx/swiperefreshlayout/widget/SwipeRefreshLayout).
    // The stock progress circle is shown and follows the finger on the UI thread; colours come from the refreshColor / refreshBackground props.
    private val refresh = SwipeRefreshLayout(context)
    // The refresh layout measures and lays out only the first child it saw, and keeps it for good. The WebView is swapped
    // (crash, private mode), so it sits in this holder, which stays: a WebView added straight to the layout later would never get a size.
    private val webHolder = FrameLayout(context)
    private val density = context.resources.displayMetrics.density
    // SwipeRefreshLayout's trigger distance (72 dp), in px. Progress 1 is a drag of exactly this distance.
    private val pullTriggerPx = PULL_TRIGGER_DP * density
    // A text selection or the find bar is active, so a downward drag must not reload. Main thread.
    private var selectionHold = false
    private var findActive = false
    // One reload from start to end: `start` is sent once and `end` once per start. Main thread.
    private var reloadActive = false
    // The page has been seen loading during this reload; its end (loading false) then ends the reload.
    private var reloadSeenLoading = false
    // The injected script that finds media under a long press (prop mediaHitScript), and the dark pages switch.
    private var mediaHitJs = ""
    private var darkPages = false
    // Maglev's resolved look. The WebView reads dark or light from its own theme, so it is built with this one, not the phone's.
    private var appDark = false

    internal var previewDocument = ""
    private val thumbnail = PageThumbnail(::previewable, { document, address, picture ->
        TabPictures.put(context, tabId, document, address, picture, documentSession)
    }, { TabPictures.drop(tabId) })

    /** Private pages need their own still-open session. Sign-in pages have neither permission. */
    private fun previewable(view: WebView, document: String): Boolean =
        !destroyed && view === webView && tabId.isNotEmpty() && document.isNotEmpty() &&
            document == previewDocument && document == documentId &&
            (if (privateMode) {
                val session = documentSession
                privateDocument && !mediaInspection && session != null && session == privateSession &&
                    DownloadCookies.sessionOpen(session)
            } else {
                mediaInspection && !fromPrivate() && privateSession == null && documentSession == null
            }) && !privateRefused && !pageForgotten &&
            pageCommitted && !loadFailed && sslRefusedUrl == null && sameDocument(view.url, docUrl)

    /** The tab in front is drawn for an open tab list. The others keep the picture from when they were. */
    private fun requestThumbnail() {
        if (destroyed) return
        if (active && TabThumbnailView.wanted(previewDocument)) return thumbnail.request(webView, previewDocument)
        thumbnail.cancel()
        // A page that came after its tab was hidden, such as a link opened in the background, has none yet.
        if (!active && TabPictures.find(tabId, previewDocument, "", privateMode) == null) thumbnail.leave(webView, previewDocument)
    }

    /** The screen calls this just before something covers the page, or another tab takes its place. */
    fun picturePage() {
        val window = appContext.currentActivity?.window ?: return
        if (!destroyed && active && customView == null) thumbnail.copy(webView, window, previewDocument)
    }

    override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
        super.onWindowFocusChanged(hasWindowFocus)
        if (hasWindowFocus) requestThumbnail()
    }

    override fun onDetachedFromWindow() {
        thumbnail.cancel()
        super.onDetachedFromWindow()
    }

    // Safety: a reload that never reports loaded ends after PULL_SAFETY_MS.
    private val reloadSafety = Runnable { if (!destroyed) endReload() }

    init {
        MinerList.warm(context)
        if (WebViewSupport.usable()) FilterStore.warm(context)
        refresh.setOnRefreshListener {
            reload()
            // A pull that could not reload (no page and no address) must not leave the layout refreshing.
            if (!reloadActive) refresh.isRefreshing = false
        }
        refresh.setOnChildScrollUpCallback { _, _ -> selectionHold || findActive || (!destroyed && webView.canScrollVertically(-1)) }
        // Dark-theme defaults (surfaceRaised disc, lime arc) until the refreshBackground / refreshColor props arrive.
        refresh.setProgressBackgroundColorSchemeColor(DEFAULT_REFRESH_DISC)
        refresh.setColorSchemeColors(DEFAULT_REFRESH_ARC)
        refresh.setDistanceToTriggerSync(pullTriggerPx.toInt())
        addView(refresh, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        refresh.addView(webHolder, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        val made = buildWebView()
        if (made == null) {
            // The WebView couldn't be made: Chrome and Android System WebView are off or broken and the screen couldn't know
            // before it mounted this view (on Android 7, say, Android can't be asked without loading the WebView), or
            // this view's own setup threw. Rather than close Maglev, the view stays empty, counts as destroyed so nothing
            // touches a WebView, and tells the screen (a load failure swaps it to "The browser can't open"). Its views stay
            // in place so [recoverWebView] can fill them again. post: an event sent before the view is attached would be lost.
            destroyed = true
            noWebView = true
            post { reportNoWebView() }
        } else {
            webView = made
            webHolder.addView(webView, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            liveViews.add(this)
            CnameUncloak.init(context)
        }
    }

    // region Props and commands (called on the main thread)

    fun setUrl(url: String) {
        if (url == requestedUrl) return
        requestedUrl = url
        crashedUrl = null
        pendingUrl = url
    }

    /** "link" for a deep link or card URL (not typed), anything else for the address bar. Applied with the url. */
    fun setUrlSource(source: String) {
        urlFromLink = source == "link"
    }

    /**
     * The Referer of the first load, for a tab opened from a page. It goes out only with that address ([requestedUrl],
     * fragment aside), so a reload that starts over or the https try carries it too, and any other address never does.
     */
    fun setReferrer(value: String?) {
        firstReferrer = value?.takeIf { it.isNotEmpty() }
        referrerSent = false
    }

    /** The tab id, read before the first load to find a saved page state (TabStates). */
    fun setTabId(value: String) {
        if (tabId != value) cancelHttpAuth()
        if (tabId != value) thumbnail.cancel()
        tabId = value
    }

    fun setAdBlock(value: Boolean) {
        adBlock = value
    }

    /**
     * "Reload without blocking" (true) or "Reload with blocking" (false): this tab's visit to the current site, never
     * Allowed sites. The exemption ends by itself when the page moves to another site or the tab's private setting changes.
     */
    fun setVisitExempt(on: Boolean) {
        if (destroyed) return
        val host = currentHost()
        pageState = pageState.exempted(if (on && host != null) RegistrableHost.siteOf(host) else null)
        emitPage()
        reload()
    }

    /** The blocked page's Open anyway: [raw] loads once without the page check; the next visit is blocked again. */
    fun openAnyway(raw: String): Boolean {
        if (destroyed || pageForgotten || privateRefused) return false
        val url = raw.trim()
        if (!pageCallbacks.canReopen(url, webView.url)) return false
        // Loading the same fragment can stay on the empty response without sending a GET.
        startToken++
        beginReload()
        reloadMainFrame(approved = url)
        return true
    }

    fun setAllowAdsHosts(hosts: List<String>) {
        allowHosts = hosts.map { it.trim().lowercase().trimStart('.') }.filter { it.isNotEmpty() }
    }

    fun setDesktopMode(value: Boolean) {
        if (value == desktopMode) return
        desktopMode = value
        if (destroyed) return
        historyMode.cancelFit()
        // Changing the agent restarts a pending load. Reload only a settled document.
        val url = webView.url
        val idle = !loading && !navigationPending && webView.progress == 100 && url != null
        if (idle && !loadFailed && url != null) {
            historyMode.recordSettledLayout(webView.copyBackForwardList().currentIndex, url, value)
        }
        if (loading || navigationPending || webView.url != null) applyViewport(webView)
        applyDesktopMode(webView)
        if (queuedTraversal == pageCallbacks.generation) return
        if (idle && historyMode.canReload(webView.copyBackForwardList().currentIndex, webView.url)) reloadMainFrame()
    }

    /** "Show all images" in the Found list. A page on screen is scanned again at once. */
    fun setAllImages(value: Boolean) {
        if (value == allImages) return
        allImages = value
        scan()
    }

    /** 28: text size in percent. Clamped to 50..200. Pinch zoom is separate and stays on. */
    fun setTextZoom(value: Int) {
        val v = value.coerceIn(50, 200)
        if (v == textZoom) return
        textZoom = v
        if (!destroyed) webView.settings.textZoom = v
    }

    /**
     * "Block cookies from other sites". On (the default) means third-party cookies are refused. Applied to
     * the live WebView now and to every WebView created later (createWebView).
     */
    fun setBlockThirdPartyCookies(value: Boolean) {
        blockThirdPartyCookies = value
        siteCookies.setBlockAll(value)
    }

    /** Sites with "Allow cookies from other sites" on. Applies to the page already open too. */
    fun setCrossSiteAllowHosts(hosts: List<String>) = siteCookies.setHosts(hosts)

    /**
     * "Ask sites not to sell or share my data". Takes effect on the next load: the header is read at each load and the
     * page script is added to or taken off the live WebView, so pages already open keep what they had.
     */
    fun setGlobalPrivacyControl(value: Boolean) {
        globalPrivacyControl = value
        if (!destroyed) applyGpcScript(webView)
    }

    /** The person picked who is in charge. The page on screen keeps its app until the next load; what is open now closes. */
    private fun onPasswordChargeChanged() {
        if (destroyed) return
        val now = whoIsInCharge()
        passwordLink.sync(webView, now == InCharge.MAGLEV)
        if (!pagePasswords.chosen(now)) return
        cancelHttpAuth()
        passwordPage.stop()
        PasswordCharge.cancelPhone(webView.context)
    }

    /** A sign-in box has the focus and no names come for it. Until the screen has once said who is in charge, it can now. */
    private fun sayInCharge(who: InCharge) {
        if (!destroyed && Passwords.desk(context).lineWaits()) onPasswordCharge(mapOf("inCharge" to who.id))
    }

    private fun whoIsInCharge() = PasswordCharge.now(context, appContext.currentActivity).inCharge

    /**
     * A page of [w] starts: it belongs to whoever is in charge now. For Maglev, Android gets no description of it
     * (see [newWebView]) and the view is marked unimportant. The mark alone is not enough: Android 14 and later can
     * describe unimportant views too, and Android 16 can be told to always include a WebView.
     * https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android16-release/core/java/android/view/ViewGroup.java
     */
    private fun passwordPageStarted(w: WebView) {
        pagePasswords.started(whoIsInCharge())
        passwordLink.sync(w, pagePasswords.inCharge == InCharge.MAGLEV)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        // YES is what WebView's own constructor sets.
        w.importantForAutofill = if (pagePasswords.silent) View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS else View.IMPORTANT_FOR_AUTOFILL_YES
        if (pagePasswords.silent) PasswordCharge.cancelPhone(w.context)
    }

    /**
     * Registers (or removes) the document-start script that sets navigator.globalPrivacyControl. It runs in the page's
     * own world in every frame, apart from the ad blocker's script, so it works with blocking off for a site. A WebView
     * without document-start scripts still sends the header.
     */
    private fun applyGpcScript(w: WebView) {
        try { gpcScript?.remove() } catch (_: Throwable) {}
        gpcScript = null
        if (!globalPrivacyControl) return
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        try {
            gpcScript = WebViewCompat.addDocumentStartJavaScript(w, GPC_SCRIPT, setOf("*"))
        } catch (t: Throwable) {
            Log.w("MaglevBrowserView", "GPC script not registered: ${t.message}")
        }
    }

    /**
     * Puts the file hook in every document before its own scripts run, so a blob the page makes from the first moment is
     * seen. A WebView without document-start scripts still gets it after the load (injectScripts); the script returns at
     * once when it is already there, and only acts in the top frame.
     */
    private fun installFileHook(w: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        try {
            fileHookScript = WebViewCompat.addDocumentStartJavaScript(w, fileJobs.script(), setOf("*"))
        } catch (t: Throwable) {
            Log.w("MaglevBrowserView", "file hook not registered: ${t.message}")
        }
    }

    /** Bind discovery before WebView can dispatch a request on its background thread. */
    private fun expectMain(url: String?) {
        navigationUrl = url
        synchronized(tracker) {
            pageCallbacks.begin(url)
            mainRequests.expect(url)
            earlyRequests.asked(url, System.currentTimeMillis())
        }
        siteCookies.begin(url)
        archiveHandoff.clear()
    }

    /** Never let a queued rewrite or HTTP fallback replace a newer user navigation. */
    private fun postNavigation(url: String, load: () -> Unit) {
        archiveHandoff.clear()
        pageCallbacks.begin(url)
        val generation = pageCallbacks.generation
        val token = startToken
        mainHandler.post {
            if (!destroyed && token == startToken && generation == pageCallbacks.generation) load()
        }
    }

    /**
     * Every main-frame load goes through here so the Sec-GPC header goes out where Maglev controls the request. Links
     * the page itself follows are not Maglev's requests; the page script covers what those pages can read. The old DNT
     * header is not sent: it is deprecated and only adds a fingerprinting signal.
     */
    private fun loadMain(url: String, typed: Boolean = true, retry: ArchiveHandoff.Link? = null) {
        cancelHttpAuth()
        historyMode.begin()
        expectMain(url)
        val headers = linkedMapOf<String, String>()
        if (globalPrivacyControl) headers += "Sec-GPC" to "1"
        if (typed) {
            val sentReferer = if (retry == null) referrerFor(url) else retry.referer?.takeUnless {
                it.startsWith("https://", ignoreCase = true) && url.startsWith("http://", ignoreCase = true)
            }
            retry?.userAgent?.let { headers += "User-Agent" to it }
            typedLoad = true
            loadReferer = sentReferer
            typedUrls.clear()
            typedUrls += typedKey(url)
            sentReferer?.let { headers += "Referer" to it }
        } else if (typedLoad) {
            typedUrls += typedKey(url)
        }
        if (headers.isEmpty()) webView.loadUrl(url) else webView.loadUrl(url, headers)
    }

    /**
     * The first-load Referer when [url] is the address it was meant for. Once the tab loads any other address the
     * referrer is dropped for good. It is never sent from https to http (the https try can fall back to http).
     */
    private fun referrerFor(url: String): String? {
        val ref = firstReferrer ?: return null
        // Host and path only: the address may have lost tracking parameters on the way (withoutTracking), and the
        // scheme may be the https try of an http address.
        fun bare(u: String) = u.substringBefore('#').substringBefore('?').removePrefix("http://").removePrefix("https://")
        val wanted = requestedUrl?.let(::bare)
        if (referrerSent || wanted == null || wanted != bare(url)) {
            firstReferrer = null
            return null
        }
        if (ref.startsWith("https://", ignoreCase = true) && url.startsWith("http://", ignoreCase = true)) return null
        referrerSent = true
        return ref
    }

    /** "Try https first". Read at each load, so it takes effect on the next load. */
    fun setHttpsFirst(value: Boolean) {
        httpsFirst = value
    }

    /**
     * Private browsing: stop reading the page cache, and keep this view's cookies out of the Default profile.
     *
     * On a WebView with profiles the view's WebView gets its own `private-<n>` profile before anything touches it
     * (`WebViewCompat.setProfile` throws after a navigation or `evaluateJavascript`, and can't be undone). The first WebView
     * was set up before this view knew that it is private, so a new one takes its place, and a view that has already shown a
     * page loads its current address again. The address to load and every other prop are this view's own and stay. Without
     * profiles, or when `setProfile` threw, the view counts on the on-disk marker instead (`PrivateMarker`), set before any
     * page loads; without them a view that has shown nothing yet keeps its WebView.
     * https://developer.android.com/reference/androidx/webkit/WebViewCompat#setProfile(android.webkit.WebView,java.lang.String)
     */
    fun setPrivateMode(value: Boolean) {
        if (value == privateMode) return
        thumbnail.discard()
        cancelHttpAuth()
        // Drop what a private page counted before the flag flips, so nothing from it can reach the log afterwards.
        if (privateMode) clearBlockedTally()
        privateMode = value
        // What you asked for in one kind of tab never holds in the other.
        val exemptionEnded = exemptSite != null
        pageState = pageState.privateChanged(value)
        syncInspections()
        privateFallbackHosts.clear()
        if (destroyed) return
        var rebuilt = true
        if (value) {
            // Never setProfile on the WebView that is there: it numbers the start scripts anew, and a script this view then
            // takes off by its old handle is another one, or none.
            when {
                restoreTried || webView.url != null -> rebuildForPrivacy()
                PrivateProfiles.supportedAfterBuild() -> swapWebView(webView)
                // No profiles, so no setProfile either: this only writes the marker, and a second WebView would be built for nothing.
                else -> applyPrivate(webView)
            }
        } else {
            val hadProfile = profileName != null
            emptyPrivateCache()
            releasePrivacy()
            if (hadProfile) rebuildForPrivacy() else rebuilt = false
        }
        // The rebuild can fail, and then this view has no WebView.
        if (destroyed) return
        if (value) documentSession = privateSession
        webView.settings.cacheMode = if (value) WebSettings.LOAD_NO_CACHE else WebSettings.LOAD_DEFAULT
        // A page that stays was loaded without blocking, and the exemption it ran with is over.
        if (exemptionEnded && !rebuilt) reload()
    }

    /**
     * Gives [w] its private profile, or counts this view on the marker. Where there are profiles, nothing may have touched
     * [w] yet. The view's profile name is kept across a rebuild (a crash), so its private cookies survive it.
     */
    private fun applyPrivate(w: WebView) {
        val kept = profileName
        if (kept != null) {
            try {
                WebViewCompat.setProfile(w, kept)
                PrivateProfiles.keepJar(kept, w)
                return
            } catch (t: Throwable) {
                Log.w(PRIVACY_TAG, "setProfile failed again: ${t.javaClass.simpleName}")
                // The name goes along so the last view out empties the profile the failed call may have used.
                PrivateProfiles.viewClosed(kept)
                if (!DownloadCookies.sessionOpen(kept)) TabPictures.endSession(kept)
                profileName = null
                privateSession = null
            }
        } else if (PrivateProfiles.supportedAfterBuild()) {
            if (!PrivateProfiles.invalidateEmpty(context)) {
                privateRefused = true
                return
            }
            val name = PrivateProfiles.viewOpened()
            try {
                WebViewCompat.setProfile(w, name)
                profileName = name
                privateSession = name
                PrivateProfiles.keepJar(name, w)
                return
            } catch (t: Throwable) {
                // Not private through a profile: the marker keeps the Default jar's reads honest instead.
                Log.w(PRIVACY_TAG, "setProfile failed: ${t.javaClass.simpleName}")
                PrivateProfiles.viewClosed(name)
            }
        }
        if (!markedFallback) {
            try {
                privateSession = PrivateMarker.mark(context)
                markedFallback = true
                privateRefused = false
            } catch (t: Throwable) {
                Log.w(PRIVACY_TAG, "private marker not written: ${t.javaClass.simpleName}")
                privateRefused = true
            }
        }
    }

    /**
     * While the last private WebView is still there: its page cache goes. On a WebView without `DELETE_BROWSING_DATA` this is
     * the only call that reaches the cache of a profile (`PrivateProfiles.empty` does the rest once the page is gone).
     */
    private fun emptyPrivateCache() {
        if (profileName == null || !PrivateProfiles.isLastView()) return
        try {
            webView.clearCache(true)
        } catch (t: Throwable) {
            Log.w(PRIVACY_TAG, "private cache not cleared: ${t.javaClass.simpleName}")
        }
    }

    /** This view stops being private: gives back its profile count and its count on the marker (the last one cleans up). */
    private fun releasePrivacy() {
        val session = privateSession
        privateSession = null
        val name = profileName
        if (name != null) {
            PrivateProfiles.viewClosed(name)
            profileName = null
        }
        privateRefused = false
        if (markedFallback) {
            markedFallback = false
            try {
                if (PrivateMarker.unmark(context)) {
                    // The last private view is gone: every cookie goes, then the marker clears (`PrivateMarker.runCleanup`).
                    PrivateMarker.runCleanup(context)
                }
            } catch (t: Throwable) {
                Log.w(PRIVACY_TAG, "private cleanup not started: ${t.javaClass.simpleName}")
            }
        }
        if (session != null && !DownloadCookies.sessionOpen(session)) {
            TabPictures.endSession(session)
            MediaHosts.forget(session)
        }
    }

    /** Builds a new WebView in the profile [privateMode] now calls for and loads the current address in it. */
    private fun rebuildForPrivacy() {
        val address = webView.url ?: curUrl
        if (!swapWebView(webView)) return
        emitPage()
        if (address.isNotBlank() && !address.equals("about:blank", ignoreCase = true)) loadRequested(address)
    }

    /** Pull to reload on or off. */
    fun setPullToRefresh(value: Boolean) {
        refresh.isEnabled = value
        if (!value) refresh.isRefreshing = false
    }

    /** The arc colour of the pull circle, `#RRGGBB`. A bad value keeps the previous colour. */
    fun setRefreshColor(value: String) {
        val color = try { Color.parseColor(value) } catch (e: IllegalArgumentException) { return }
        refresh.setColorSchemeColors(color)
    }

    /** The disc colour behind the arc, `#RRGGBB`. A bad value keeps the previous colour. */
    fun setRefreshBackground(value: String) {
        val color = try { Color.parseColor(value) } catch (e: IllegalArgumentException) { return }
        refresh.setProgressBackgroundColorSchemeColor(color)
    }

    /** The script from utils/browser/mediaHitScript.ts, injected next to the page scan. */
    fun setMediaHitScript(value: String) {
        mediaHitJs = value
    }

    /** Allow algorithmic darkening of pages that have no dark look. Takes effect on the next page load. */
    /**
     * The WebView decides light or dark (darkening, prefers-color-scheme, text pages) from the theme of the context it is
     * built with, which follows the phone. A different look than the one it was built with needs a new WebView.
     */
    fun setAppDark(value: Boolean) {
        if (value == appDark) return
        appDark = value
        if (destroyed) return
        if (restoreTried || webView.url != null) rebuildKeepingHistory() else { swapWebView(webView) }
    }

    /**
     * Builds the new WebView for a look change without losing the tab's back/forward list: the old view's state goes
     * into a bundle and the blank new view takes it before anything loads (the order restoreState needs). The
     * back-button flags that go with each entry are kept too. Without a usable list it falls back to loading the address.
     */
    private fun rebuildKeepingHistory() {
        val bundle = Bundle()
        val list = try {
            if (webView.copyBackForwardList().size == 0) null else webView.saveState(bundle)
        } catch (_: Throwable) {
            null
        }
        if (list == null || list.size == 0) {
            rebuildForPrivacy()
            return
        }
        val address = webView.url ?: curUrl
        val flags = history.snapshot()
        val modes = historyMode.snapshot()
        if (!swapWebView(webView)) return
        val restored = try {
            webView.restoreState(bundle)
        } catch (_: Throwable) {
            null
        }
        if (restored == null || restored.size == 0) {
            emitPage()
            if (address.isNotBlank() && !address.equals("about:blank", ignoreCase = true)) loadRequested(address)
            return
        }
        expectMain(restored.currentItem?.url)
        history.restore(flags)
        historyMode.restore(modes)
        emitPage()
    }

    fun setDarkPages(value: Boolean) {
        darkPages = value
        if (!destroyed) applyLook(webView)
    }

    private fun supportsDarkPages(): Boolean = try {
        WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)
    } catch (_: Throwable) {
        false
    }

    /**
     * What is behind the page, and whether a light page is darkened. Black hides the white flash before a page paints, but
     * this colour shows through every page without a background of its own, and the text of such a page is black unless
     * WebView darkens the page. So it is black only where that happens: with Dark pages on, and from Android 10 on. Before
     * that WebView goes by the light or dark mode of the app's own AppCompat theme, which follows the phone, not Maglev.
     * https://chromium.googlesource.com/chromium/src/+/refs/tags/133.0.6943.137/android_webview/java/src/org/chromium/android_webview/DarkModeHelper.java
     *
     * A page on its way to paper is always light. WebView prints this colour under the page unless it is white, while
     * print gives the page its light style with dark text, so black made the PDF unreadable. Before version 108 it also
     * printed the page darkened.
     * https://chromium.googlesource.com/chromium/src/+/refs/tags/133.0.6943.137/third_party/blink/renderer/core/paint/view_painter.cc
     * https://chromium.googlesource.com/chromium/src/+/refs/tags/133.0.6943.137/third_party/blink/renderer/core/css/style_engine.cc
     * https://developer.android.com/reference/androidx/webkit/WebSettingsCompat#setAlgorithmicDarkeningAllowed(android.webkit.WebSettings,boolean)
     */
    private fun applyLook(w: WebView) {
        val paper = saving?.open == true
        val darkens = appDark && darkPages && !paper && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && supportsDarkPages()
        w.setBackgroundColor(if (darkens) Color.BLACK else Color.WHITE)
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
                WebSettingsCompat.setAlgorithmicDarkeningAllowed(w.settings, darkPages && !paper)
            }
        } catch (_: Throwable) {
            // An old WebView: pages stay as they are.
        }
    }

    /** Forget this site's localStorage and sessionStorage (main frame only). The screen reloads afterwards. */
    fun clearSiteStorage() {
        thumbnail.discard()
        if (destroyed || webView.url == null) return
        webView.evaluateJavascript("try{localStorage.clear();sessionStorage.clear()}catch(e){}", null)
    }

    /** 28: highlight matches of [query] in the page. An empty query clears them. Results come as onFindResult. */
    fun findInPage(query: String, promise: Promise) {
        if (destroyed) {
            promise.reject("VIEW_GONE", "The browser was closed.", null)
            return
        }
        findActive = query.isNotEmpty()
        if (query.isEmpty()) webView.clearMatches() else webView.findAllAsync(query)
        promise.resolve(null)
    }

    fun findNext(forward: Boolean, promise: Promise) {
        if (destroyed) {
            promise.reject("VIEW_GONE", "The browser was closed.", null)
            return
        }
        webView.findNext(forward)
        promise.resolve(null)
    }

    fun clearFind(promise: Promise) {
        if (destroyed) {
            promise.reject("VIEW_GONE", "The browser was closed.", null)
            return
        }
        findActive = false
        webView.clearMatches()
        promise.resolve(null)
    }

    /**
     * Save as PDF: gives this page to Android's print screen, where the person picks Save as PDF and a place. Answers one
     * of [SavePage]'s words and never throws. The WebView stays on screen behind the print screen; its own docs suggest
     * hiding it meanwhile, but a print screen that ends without saying so would leave the page hidden for good.
     * https://developer.android.com/reference/android/webkit/WebView#createPrintDocumentAdapter(java.lang.String)
     */
    fun savePage(): String {
        val refused = SavePage.refusal(page = !destroyed && canScan(webView), loading = !destroyed && loading, saving = saving?.open == true)
        if (refused != null) return refused
        val activity = appContext.currentActivity ?: return SavePage.FAILED
        if (!activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PRINTING)) return SavePage.NO_PRINT
        // PrintManager opens its screen only from an activity: https://developer.android.com/reference/android/print/PrintManager
        val prints = activity.getSystemService(Context.PRINT_SERVICE) as? PrintManager ?: return SavePage.NO_PRINT
        val save = PageSave { if (!destroyed) applyLook(webView) }
        val watch = SavePageWatch(activity, save)
        saving = save
        return try {
            watch.start()
            // Android asks for the PDF only once its print screen has started, and WebView hands the page both in the order
            // they were sent, so the page is light by then.
            applyLook(webView)
            val name = SavePage.fileName(if (titleStale) null else webView.title, webView.url)
            val adapter = SavePageAdapter(webView.createPrintDocumentAdapter(name), save)
            val job = prints.print(SavePage.jobName(name, fromPrivate()), adapter, PrintAttributes.Builder().build())
            if (job != null) return SavePage.OPENED
            watch.stop()
            save.ended()
            SavePage.FAILED
        } catch (e: RuntimeException) {
            Log.w("MaglevBrowserView", "The print screen didn't open: ${e.javaClass.simpleName}")
            watch.stop()
            save.ended()
            SavePage.FAILED
        }
    }

    fun setActive(value: Boolean) {
        if (value == active) return
        // Going to another app keeps a sign-in prompt: people leave to copy the password from their password manager.
        active = value
        if (!value && AppUpdater.inForeground) cancelHttpAuth()
        archiveHandoff.clear()
        if (destroyed) return
        syncInspections()
        applyActive()
        if (value) {
            // The phone's password app can have been set or removed meanwhile.
            passwordLink.sync(webView, whoIsInCharge() == InCharge.MAGLEV)
            passwordPage.shown()
        } else if (AppUpdater.inForeground) {
            // Another tab. Going to another app is not that: the unlock can be one.
            passwordPage.hidden()
        }
    }

    /** Hidden tab: stop the WebView's rendering and silence media. Timers are never paused: that would stall every WebView in the process. */
    private fun applyActive() {
        if (active) {
            pausePending = false
            webView.onResume()
        } else if (firstLoadDone) {
            pauseNow()
        } else if (!pausePending) {
            // First load not finished: pause after onPageFinished, or after FIRST_LOAD_PAUSE_MS at the latest.
            pausePending = true
            thumbnail.leave(webView, previewDocument)
            mainHandler.postDelayed({ if (pausePending && !destroyed && !active) pauseNow() }, FIRST_LOAD_PAUSE_MS)
        }
    }

    private fun pauseNow() {
        pausePending = false
        // A paused page draws nothing new, so its picture for the tab list is taken now.
        thumbnail.leave(webView, previewDocument)
        webView.onPause()
        webView.evaluateJavascript(PAUSE_MEDIA_JS, null)
    }

    fun setPopupPolicy(value: String) {
        popupPolicy = when (value) {
            "block", "allow" -> value
            else -> "ask"
        }
    }

    fun setPopupAllowHosts(hosts: List<String>) {
        popupAllowHosts = hosts.map { PopupRules.normalizeSite(it) }.filter { it.isNotEmpty() }
    }

    fun setPopupBlockHosts(hosts: List<String>) {
        popupBlockHosts = hosts.map { PopupRules.normalizeSite(it) }.filter { it.isNotEmpty() }
    }

    fun setRedirectBlockHosts(hosts: List<String>) {
        redirectBlockHosts = hosts.map(RegistrableHost::siteOf).filter { it.isNotEmpty() }.toSet()
    }

    fun setRedirectAllowPairs(pairs: List<List<String>>) {
        redirectAllowPairs = pairs.mapNotNull { pair ->
            if (pair.size == 2) pair[0] to pair[1] else null
        }.toSet()
    }

    // WebView enables icons process-wide. Wait for all privacy props and gate each callback independently.
    private fun enableSiteIconsIfAllowed() {
        if (showSiteIcons && mediaInspection && !privateMode && !privateDocument) SiteIcons.turnOn(context)
    }

    /** Called after all props of an update are set. Loads the url prop when it changed. */
    fun applyProps() {
        if (destroyed) return
        // A restored document would also start requests. Wait for the previous shared jar to finish clearing.
        if (privateRefused) {
            refuse("", "privateCleanup")
            return
        }
        enableSiteIconsIfAllowed()
        installPageAnswers(webView)
        requestThumbnail()
        val u = pendingUrl ?: return
        pendingUrl = null
        // A woken tab takes back its history and scroll position instead of loading the url again.
        if (!restoreTried) {
            restoreTried = true
            if (restoreSaved()) return
        }
        loadRequested(u)
    }

    /**
     * Restores the page state this tab saved when its view was destroyed. Must run before any load on the new
     * WebView: restoreState "should be called" before the WebView "has had a chance to build state (load pages, create a
     * back/forward list, etc.)" (https://developer.android.com/reference/android/webkit/WebView#restoreState(android.os.Bundle)).
     * True when WebView took it; false (nothing saved, or restoreState returned null) means the caller loads the url.
     */
    private fun restoreSaved(): Boolean {
        if (destroyed || tabId.isEmpty()) return false
        val saved = TabStates.take(tabId) ?: return false
        if (webView.url != null || webView.copyBackForwardList().size > 0) return false
        val list = try {
            webView.restoreState(saved.bundle)
        } catch (_: Throwable) {
            null
        }
        if (list == null || list.size == 0) return false
        val restoredUrl = list.currentItem?.url
        expectMain(restoredUrl)
        pageState = pageState.shows(restoredUrl?.let { Uri.parse(it).host?.lowercase() }, restoredUrl)
        typedUrl = saved.typedUrl
        typedHost = saved.typedHost
        history.restore(saved.history)
        pendingUserNav = false
        loadedOnce = false
        redirectInFlight = false
        upgrade = null
        mainHandler.removeCallbacks(upgradeTimeout)
        emitPage()
        return true
    }

    /**
     * Saves this tab's page state (back/forward list, with each entry's scroll position) for when it wakes.
     * A view with no page drops any older state instead. Called before the WebView is torn down. Main thread.
     * https://developer.android.com/reference/android/webkit/WebView#saveState(android.os.Bundle)
     */
    private fun saveForWake() {
        if (tabId.isEmpty() || privateMode) return
        try {
            if (pageForgotten || webView.copyBackForwardList().size == 0) {
                TabStates.drop(tabId)
                return
            }
            val bundle = Bundle()
            val list = webView.saveState(bundle)
            if (list == null || list.size == 0) {
                TabStates.drop(tabId)
            } else {
                TabStates.put(tabId, TabStates.Saved(bundle, typedUrl, typedHost, history.snapshot()))
            }
        } catch (_: Throwable) {
            TabStates.drop(tabId)
        }
    }

    /**
     * Go back on a failed or blocked first page turns the tab into the start page. This view goes away without saving
     * its page: the next address typed in the tab would otherwise bring the failed page back instead of loading.
     */
    fun forgetPage() {
        thumbnail.discard()
        cancelHttpAuth()
        passwordPage.gone()
        archiveHandoff.clear()
        pageForgotten = true
        pageState = pageState.forgotten()
        pageCallbacks.begin(null)
        synchronized(tracker) { mainRequests.expect(null) }
    }

    /** Is there a page to go back to? The error page of a failed https try is not one. */
    private fun canStepBack(): Boolean = webView.canGoBack() && history.hasStopBehind()

    /** Loads the url prop the way its source says: a link through the link-tap refusals, a typed address as typed. */
    private fun loadRequested(url: String) {
        if (urlFromLink) loadFromLink(url) else loadTyped(url)
    }

    fun goBack() {
        cancelHttpAuth()
        archiveHandoff.clear()
        if (destroyed) return
        startToken++
        // Back leaves fullscreen first (onPage.canGoBack is true while a video is fullscreen).
        if (customView != null) {
            exitFullscreen()
            return
        }
        if (!canStepBack()) return
        clearTypedLoad()
        cancelUpgrade()
        // Back steps over entries the page added without a tap, to the last one the user made.
        val backForward = webView.copyBackForwardList()
        val steps = BackRules.steps(history.flags(), backForward.currentIndex)
        historyMode.begin(backForward.currentIndex - steps)
        expectMain(backForward.getItemAtIndex(backForward.currentIndex - steps)?.url)
        traversalMode = documentMode
        if (steps > 1) webView.goBackOrForward(-steps) else webView.goBack()
    }

    fun goForward() {
        cancelHttpAuth()
        archiveHandoff.clear()
        if (destroyed || !webView.canGoForward()) return
        startToken++
        clearTypedLoad()
        cancelUpgrade()
        val backForward = webView.copyBackForwardList()
        historyMode.begin(backForward.currentIndex + 1)
        expectMain(backForward.getItemAtIndex(backForward.currentIndex + 1)?.url)
        traversalMode = documentMode
        webView.goForward()
    }

    fun reload() {
        archiveHandoff.clear()
        if (!recoverWebView()) return
        startToken++
        // A reload during an https try reloads the https address: give it a fresh clock so it can still fall back.
        armUpgradeTimeout()
        if (webView.url != null) {
            beginReload()
            reloadMainFrame()
        } else {
            (crashedUrl ?: requestedUrl)?.let {
                beginReload()
                loadRequested(it)
            }
        }
    }

    /**
     * A reload started (pull, menu or command). Sends `start` once; every call restarts the safety timer.
     * The matching `end` comes from endReload(). Main thread.
     */
    private fun beginReload() {
        mainHandler.removeCallbacks(reloadSafety)
        mainHandler.postDelayed(reloadSafety, PULL_SAFETY_MS)
        if (reloadActive) return
        reloadActive = true
        reloadSeenLoading = false
        // A reload from the menu or a command shows the circle too (a pull already has it showing).
        if (refresh.isEnabled && !refresh.isRefreshing) refresh.isRefreshing = true
        onReloadState(mapOf("state" to "start"))
    }

    /** Ends the reload started by beginReload (one `end` per `start`) and stops the spinner. Main thread. */
    private fun endReload() {
        mainHandler.removeCallbacks(reloadSafety)
        if (refresh.isRefreshing) refresh.isRefreshing = false
        if (!reloadActive) return
        reloadActive = false
        reloadSeenLoading = false
        onReloadState(mapOf("state" to "end"))
    }

    /** A cached history entry can retain both its mobile response and its old visual scale. */
    private fun finishHistoryMode(view: WebView, url: String?) {
        if (url == null || view.url != url) return
        val index = view.copyBackForwardList().currentIndex
        val action = historyMode.finish(index, url, desktopMode)
        val generation = pageCallbacks.generation
        fun settled() = currentView(view) && generation == pageCallbacks.generation &&
            !loading && !loadFailed && !navigationPending && view.url == url
        if (action != null) {
            mainHandler.post {
                if (settled() && historyMode.dispatch(action, view.copyBackForwardList().currentIndex, view.url, desktopMode)) {
                    reloadMainFrame(historyCorrection = true)
                }
            }
            return
        }
        val fit = historyMode.readyFit ?: return
        // Chromium can retain mobile zoom even after the desktop viewport script has run.
        view.postVisualStateCallback(generation, object : WebView.VisualStateCallback() {
            override fun onComplete(requestId: Long) {
                if (!settled() || !historyMode.canFit(fit, view.copyBackForwardList().currentIndex, view.url, desktopMode)) return
                view.evaluateJavascript("window.visualViewport && window.visualViewport.width / window.innerWidth") { result ->
                    if (!settled() || !historyMode.consumeFit(fit, view.copyBackForwardList().currentIndex, view.url, desktopMode)) return@evaluateJavascript
                    val factor = result?.toFloatOrNull() ?: return@evaluateJavascript
                    if (factor in 0.01f..0.99f) view.zoomBy(factor)
                }
            }
        })
    }

    private fun reloadMainFrame(historyCorrection: Boolean = false, approved: String? = null) {
        cancelHttpAuth()
        if (!historyCorrection) historyMode.begin()
        clearTypedLoad()
        expectMain(webView.url)
        if (approved != null) synchronized(tracker) { mainRequests.allowReload(approved) }
        webView.reload()
    }

    fun stop() {
        cancelHttpAuth()
        archiveHandoff.clear()
        if (destroyed) return
        startToken++
        navigationUrl = null
        historyMode.begin()
        pageCallbacks.stop()
        synchronized(tracker) {
            mainRequests.expect(null)
            // The start of a page that was already there is ignored from now on, so nothing may wait for it.
            earlyRequests.asked(null, System.currentTimeMillis())
        }
        clearTypedLoad()
        webView.stopLoading()
        applyViewport(webView)
        siteCookies.stopped(webView.url)
        // stopLoading does not always end with onPageFinished; the bar must not stay on Stop.
        loading = false
        cancelUpgrade()
        endReload()
        emitPage()
    }

    /** A URL the user typed (or the screen set). Checked for scheme only; blocked and LAN hosts are allowed. */
    fun loadTyped(raw: String) {
        if (!recoverWebView()) return
        val url = raw.trim()
        val uri = Uri.parse(url)
        val scheme = uri.scheme?.lowercase()
        if (url != "about:blank" && scheme != "http" && scheme != "https") {
            onRefused(mapOf("url" to url, "reason" to "scheme"))
            return
        }
        typedUrl = url
        typedHost = uri.host?.lowercase()
        startLoad(url)
    }

    /**
     * A deep link or card URL (maglev://browser?url=). It is not typed, so it gets the same
     * main-frame refusals as a link tap (mainFrameRefusal: scheme, ad-blocked host, LAN host) and the refusal
     * notice (onRefused). Any earlier typed allowance of this view is dropped first.
     */
    fun loadFromLink(raw: String) {
        loadFromLink(raw, retry = null)
    }

    private fun loadFromLink(raw: String, retry: ArchiveHandoff.Link?): Boolean {
        if (!recoverWebView()) return false
        val url = raw.trim()
        typedUrl = null
        typedHost = null
        val reason = mainFrameRefusal(Uri.parse(url), asked = true)
        if (reason != null) {
            refuse(url, reason)
            return false
        }
        return startLoad(url, retry)
    }

    /**
     * The load itself, shared by typed and link loads. The caller has already checked the URL. A load Maglev starts with
     * loadUrl never passes shouldOverrideUrlLoading, so the tracking parameters a `$removeparam` rule strips are taken
     * off here, before the https try: the page, the address bar and history all get the clean address. Right after a
     * cold start the lists may not be ready yet; the load then waits for them off the main thread, as the page's own
     * request would, so the first page opened from another app is cleaned too.
     */
    private fun startLoad(url: String, retry: ArchiveHandoff.Link? = null): Boolean {
        archiveHandoff.clear()
        // A private view whose marker couldn't be written loads nothing: its cookies would go unnoticed.
        if (privateRefused) return false
        if (retry != null) firstReferrer = null
        // Once the view has loaded something, a saved state may no longer be restored.
        restoreTried = true
        val token = ++startToken
        if (cleanable(url) && !FilterStore.ready()) {
            // A retry belongs to this document and cannot outlive it while lists initialize.
            if (retry != null) return false
            thread(name = "maglev-clean-url", isDaemon = true) {
                try {
                    FilterStore.awaitPage(context)
                } catch (_: Throwable) {
                }
                mainHandler.post { if (!destroyed && token == startToken) beginLoad(withoutTracking(url)) }
            }
            return true
        }
        beginLoad(withoutTracking(url), retry)
        return true
    }

    /** A GET page address the lists may clean: http(s) with blocking on for its site. Main thread. */
    private fun cleanable(url: String): Boolean {
        val uri = Uri.parse(url)
        val scheme = uri.scheme?.lowercase()
        return (scheme == "http" || scheme == "https") && blockingOn(uri.host?.lowercase())
    }

    /** [url] without the tracking parameters a `$removeparam` rule strips, or [url] itself. Main thread. */
    private fun withoutTracking(url: String): String = if (cleanable(url)) FilterStore.rewriteUrl(url, url) ?: url else url

    private fun beginLoad(url: String, retry: ArchiveHandoff.Link? = null) {
        // An attachment never finishes a page. Keep the current document's redirect guard
        // and tap eligibility until a retry actually starts a replacement document.
        if (retry == null) loadedOnce = false
        // loadUrl never calls shouldOverrideUrlLoading, so a typed or reloaded address must drop the last redirect's marker here.
        redirectTarget = null
        redirectInFlight = false
        pendingUserNav = true
        failedHttpsPending.clear()
        fallbackHttpPending = null
        // A typed http:// address is tried as https:// first; this load replaces any earlier try.
        val https = httpsTryFor(url)
        val host = HttpsFirst.hostOf(https)
        upgrade = if (https != null && host != null) HttpsTry(host, https, url) else null
        armUpgradeTimeout()
        loadMain(https ?: url, retry = retry)
    }

    /** The https try for [url], or null when "Try https first" is off. Every other HttpsFirst rule still applies. */
    private fun httpsTryFor(url: String, method: String = "GET"): String? =
        if (httpsFirst) HttpsFirst.upgrade(url, fallbackHostsInUse(), method) else null

    /** Private tabs keep their own fallback hosts so normal tabs can't observe what was visited. */
    private fun fallbackHostsInUse(): MutableSet<String> = if (privateMode) privateFallbackHosts else httpsFallbackHosts

    /**
     * Loads a held redirect the user said yes to. Not typed, so the refusals (scheme, blocked host, LAN)
     * still apply. The redirect rule does not hold this exact URL again.
     */
    fun followRedirect(raw: String, promise: Promise) {
        if (destroyed) {
            promise.reject("VIEW_GONE", "The browser was closed.", null)
            return
        }
        val url = raw.trim()
        startToken++
        val reason = mainFrameRefusal(Uri.parse(url), asked = true)
        if (reason != null) {
            refuse(url, reason)
        } else {
            cancelUpgrade()
            val clean = withoutTracking(url)
            val https = httpsTryFor(clean)
            val host = HttpsFirst.hostOf(https)
            if (https != null && host != null) {
                upgrade = HttpsTry(host, https, clean)
                armUpgradeTimeout()
                followAllowUrl = https
                loadMain(https)
            } else {
                followAllowUrl = clean
                loadMain(clean)
            }
        }
        promise.resolve(null)
    }

    /**
     * Opens an intent:, market:, tel:, mailto: or custom-scheme URL in another app. Only called after the user
     * said yes (or the policy allows). Never throws: a failure is `opened:false`.
     */
    fun openApp(raw: String, promise: Promise) {
        if (destroyed) {
            promise.reject("VIEW_GONE", "The browser was closed.", null)
            return
        }
        val source = docUrl ?: sourceUrl()
        val (opened, fallback) = startApp(raw.trim())
        val fallbackBlocked = fallback != null && blockAppFallback(fallback, source)
        promise.resolve(mapOf("opened" to opened, "fallbackUrl" to fallback.takeUnless { fallbackBlocked }, "fallbackBlocked" to fallbackBlocked))
    }

    /** Returns (opened, fallbackUrl). Never throws. */
    private fun startApp(url: String): Pair<Boolean, String?> {
        var fallback: String? = null
        try {
            val scheme = Uri.parse(url).scheme?.lowercase() ?: return Pair(false, null)
            if (scheme in NEVER_START_SCHEMES) return Pair(false, null)
            val intent: Intent
            if (scheme == "intent") {
                intent = try {
                    Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
                } catch (_: URISyntaxException) {
                    return Pair(false, null)
                }
                fallback = intent.getStringExtra("browser_fallback_url")?.takeIf { isWebUrl(it) }
                // The page chose these fields: drop the ones that could aim the intent at a specific component.
                intent.addCategory(Intent.CATEGORY_BROWSABLE)
                intent.component = null
                intent.selector = null
                intent.clipData = null
                intent.removeExtra("browser_fallback_url")
                // Never aim a page's intent at Maglev itself.
                if (intent.`package` == context.packageName) return Pair(false, fallback)
                val dataScheme = intent.data?.scheme?.lowercase()
                if (dataScheme != null && (dataScheme in DANGEROUS_SCHEMES || dataScheme == "maglev")) return Pair(false, fallback)
            } else {
                intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                intent.addCategory(Intent.CATEGORY_BROWSABLE)
            }
            // The page chose the flags. Clear them all (every FLAG_GRANT_*, CLEAR_TASK...) and keep only NEW_TASK.
            intent.flags = 0
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            return Pair(true, null)
        } catch (_: ActivityNotFoundException) {
            return Pair(false, fallback)
        } catch (_: Throwable) {
            return Pair(false, fallback)
        }
    }

    private fun isWebUrl(u: String): Boolean {
        val s = Uri.parse(u).scheme?.lowercase()
        return s == "http" || s == "https"
    }

    /** Never give a pending navigation's nonce to the previous document. */
    private fun canScan(view: WebView): Boolean =
        !destroyed && !pageForgotten && !loadFailed && view === webView && view.url != null &&
            (pageCommitted || loadedOnce) && sameDocument(view.url, docUrl)

    fun scan() {
        if (destroyed || !canScan(webView)) return
        webView.evaluateJavascript(PageScan.scanScript(nonce.ifEmpty { newNonce() }, allImages), null)
        if (mediaHitJs.isNotEmpty()) webView.evaluateJavascript(mediaHitJs, null)
        webView.evaluateJavascript(PageScan.RESCAN_JS, null)
    }

    /**
     * Scan again: look at this document once more and send every row again. Nothing found is forgotten. Idempotent. A
     * page still loading is scanned when the load ends. A destroyed view rejects with VIEW_GONE.
     */
    fun resetFound(promise: Promise) {
        if (destroyed) {
            promise.reject("VIEW_GONE", "The browser was closed.", null)
            return
        }
        if (tracker.rescan()) scheduleFlush()
        val again = synchronized(sniffed) { ArrayList(sniffed) }
        if (again.isNotEmpty()) {
            for (item in again) tracker.add(item)
            scheduleFlush()
        }
        if (pageCommitted) bindFrameScanners(rescan = true)
        if (legacySniff) for ((reply, main) in sniffers) {
            if (!main) syncDeclarations(reply, rescan = true)
        }
        if (loading) scanAfterLoad = true else scan()
        promise.resolve(null)
    }

    /** True when both URLs are the same document: scheme, host, path and query equal, fragment ignored. */
    private fun sameDocument(a: String?, b: String?): Boolean {
        if (a == null || b == null) return a == b
        val x = Uri.parse(a)
        val y = Uri.parse(b)
        return x.scheme.equals(y.scheme, ignoreCase = true) &&
            x.host.equals(y.host, ignoreCase = true) && x.port == y.port &&
            x.encodedPath.orEmpty().ifEmpty { "/" } == y.encodedPath.orEmpty().ifEmpty { "/" } &&
            x.encodedQuery.orEmpty() == y.encodedQuery.orEmpty()
    }

    fun clearData(cookies: Boolean, cache: Boolean) {
        hideThumbnails()
        if (destroyed) return
        BrowserData.clear(context, webView, cookies, cache) { }
    }

    /** Forgets this screen's back/forward list (history is cleared from the history screen's side too). Main thread. */
    fun clearHistoryList() {
        thumbnail.discard()
        archiveHandoff.clear()
        if (destroyed) return
        historyMode.clear()
        webView.clearHistory()
    }

    /** Called by React Native when the view is dropped (OnViewDestroys). */
    fun destroyBrowser() {
        thumbnail.cancel()
        if (destroyed) {
            // A view with no WebView that React drops must not be filled again by a later load.
            noWebView = false
            return
        }
        saveForWake()
        destroyed = true
        liveViews.remove(this)
        privateFallbackHosts.clear()
        mainHandler.removeCallbacksAndMessages(null)
        fileJobs.abortAll()
        for (c in captures.toList()) destroyCapture(c)
        exitFullscreen()
        emptyPrivateCache()
        tearDown(webView)
        // After the WebView is gone: the last private view has its session's profile emptied (its folder is deleted at the
        // next start) or, on a phone without profiles, starts the cleanup that signs the browser out.
        releasePrivacy()
    }

    /** Stops and destroys one pop-up capture view. Safe to call twice. Main thread. */
    private fun destroyCapture(c: WebView) {
        if (!captures.remove(c)) return
        try {
            c.stopLoading()
            c.destroy()
        } catch (_: Throwable) {
        }
    }

    // endregion

    // region WebView setup

    /** True when the last [buildWebView] failed because Android couldn't load the WebView at all (not a setup throw). */
    private var buildFailedToLoad = false

    /**
     * Makes and sets up a WebView, or returns null. Two steps, each in its own try: any throw while making the WebView
     * is a load failure only when it is of a kind that says the WebView can't load ([WebViewSupport.isConstructorLoadFailure],
     * then [WebViewSupport.markFailed]); a throw while this view sets its WebView up says nothing about
     * the phone (unless Android's loader threw), so it changes no shared answer and the half-built WebView is torn down.
     */
    private fun buildWebView(): WebView? {
        val w = try {
            newWebView()
        } catch (t: Throwable) {
            // A broken provider on Android 7 to 9 throws from the constructor with no WebViewFactory frame on the stack
            // (UnsatisfiedLinkError, Resources.NotFoundException): that is a load failure. Anything else (an
            // OutOfMemoryError, say) fails only this view and says nothing about the phone.
            buildFailedToLoad = WebViewSupport.isConstructorLoadFailure(t)
            if (buildFailedToLoad) WebViewSupport.markFailed(t) else Log.w(PRIVACY_TAG, "the WebView couldn't be made: ${t.javaClass.simpleName}")
            return null
        }
        return try {
            configureWebView(w)
            buildFailedToLoad = false
            w
        } catch (t: Throwable) {
            // A WebView class broken for the process (androidx.webkit's static setup failed earlier) is a load failure too:
            // no later try in this process can set a WebView up.
            buildFailedToLoad = WebViewSupport.isBrokenClass(t) || WebViewSupport.isLoadFailure(t)
            if (buildFailedToLoad) WebViewSupport.markFailed(t) else Log.w(PRIVACY_TAG, "the WebView couldn't be set up: ${t.javaClass.simpleName}")
            tearDown(w)
            null
        }
    }

    /**
     * Tells the screen this view has no WebView. A load failure swaps the screens to "The browser can't open"; any other
     * failure is this view's own error page and leaves the phone's answer unchanged.
     */
    private fun reportNoWebView() {
        if (buildFailedToLoad) {
            onNoWebView(emptyMap())
        } else {
            onLoadError(mapOf("url" to requestedUrl, "kind" to "other"))
        }
    }

    /**
     * A view with no WebView (see [noWebView]) that was asked to load: tries to make one. False when this view was
     * dropped, when Android can't load the WebView at all (the screens show "The browser can't open" and bring the
     * browser back themselves), or when the try failed again. True when a WebView is there.
     */
    private fun recoverWebView(): Boolean {
        if (!destroyed) return true
        if (!noWebView || buildFailedToLoad) return false
        val fresh = buildWebView()
        if (fresh == null) {
            post { reportNoWebView() }
            return false
        }
        destroyed = false
        noWebView = false
        liveViews.add(this)
        adoptWebView(fresh)
        CnameUncloak.init(context)
        return true
    }

    private fun newWebView(): WebView {
        // Hardware key presses (dispatchKeyEvent) and IME actions or keys (InputConnection) count as user input.
        // https://developer.android.com/reference/android/view/View#dispatchKeyEvent(android.view.KeyEvent)
        // https://developer.android.com/reference/android/view/inputmethod/InputConnectionWrapper
        val themed = ContextThemeWrapper(context, if (appDark) android.R.style.Theme_DeviceDefault else android.R.style.Theme_DeviceDefault_Light)
        val w = object : WebView(themed) {
            override fun dispatchKeyEvent(event: KeyEvent): Boolean {
                if (event.action == KeyEvent.ACTION_DOWN || event.action == KeyEvent.ACTION_UP) noteKey(event.keyCode)
                return super.dispatchKeyEvent(event)
            }

            // While Maglev is in charge of sign-ins, the phone's password app is told nothing about the page and what it
            // still sends is dropped. https://developer.android.com/reference/android/webkit/WebView#onProvideAutofillVirtualStructure(android.view.ViewStructure,%20int)
            override fun onProvideAutofillVirtualStructure(structure: ViewStructure, flags: Int) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !pagePasswords.silent) super.onProvideAutofillVirtualStructure(structure, flags)
            }

            override fun autofill(values: SparseArray<AutofillValue>) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !pagePasswords.silent) super.autofill(values)
            }

            override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
                val base = super.onCreateInputConnection(outAttrs) ?: return null
                // No script of Maglev's is in a page the phone's app is in charge of. WebView names a password box here itself.
                // https://chromium.googlesource.com/chromium/src/+/refs/heads/main/content/public/android/java/src/org/chromium/content/browser/input/ImeUtils.java
                val password = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
                if (pagePasswords.inCharge == InCharge.PHONE && outAttrs.inputType and (InputType.TYPE_MASK_CLASS or InputType.TYPE_MASK_VARIATION) == password) sayInCharge(InCharge.PHONE)
                return object : InputConnectionWrapper(base, true) {
                    override fun sendKeyEvent(event: KeyEvent): Boolean {
                        noteKey(event.keyCode)
                        return super.sendKeyEvent(event)
                    }

                    override fun performEditorAction(editorAction: Int): Boolean {
                        noteKey(KeyEvent.KEYCODE_ENTER)
                        return super.performEditorAction(editorAction)
                    }
                }
            }
        }
        return w
    }

    private fun configureWebView(w: WebView) {
        // Before anything else touches the WebView: setProfile throws after a navigation or evaluateJavascript.
        if (privateMode) applyPrivate(w)
        applyLook(w)
        val s = w.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        s.allowFileAccess = false
        s.allowContentAccess = false
        s.setSupportMultipleWindows(true)
        // Untapped window.open must reach onCreateWindow so the view can decide (ask, block or allow).
        s.javaScriptCanOpenWindowsAutomatically = true
        s.mediaPlaybackRequiresUserGesture = true
        s.setSupportZoom(true)
        s.builtInZoomControls = true
        s.displayZoomControls = false
        s.textZoom = textZoom
        s.cacheMode = if (privateMode) WebSettings.LOAD_NO_CACHE else WebSettings.LOAD_DEFAULT
        w.setFindListener { ordinal, total, done ->
            if (!destroyed) onFindResult(mapOf("active" to ordinal, "total" to total, "done" to done))
        }
        s.useWideViewPort = true
        s.loadWithOverviewMode = true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) s.setSafeBrowsingEnabled(true)
        // Pull request builds only (an app id of its own, never the released app): pages can be inspected over USB
        // with chrome://inspect, and every blocked request is logged, so a page broken by blocking can be traced.
        if (context.packageName == PR_PACKAGE) {
            prBuild = true
            WebView.setWebContentsDebuggingEnabled(true)
        }
        browserDesktop = BrowserDesktop(s.userAgentString)
        applyDesktopMode(w)

        WebViewSupport.cookieManager()?.let { cookies ->
            cookies.setAcceptCookie(true)
            cookies.setAcceptThirdPartyCookies(w, !blockThirdPartyCookies)
            if (siteCookies.open) cookies.setAcceptThirdPartyCookies(w, true)
        }

        w.addJavascriptInterface(bridge, PageScan.BRIDGE_NAME)
        w.addJavascriptInterface(fileJobs.bridge, PageFileJobs.BRIDGE_NAME)
        // Element hiding: the start script and its bridge, before the first load so every frame gets them.
        cosmetic.install(w)
        installStreamSniff(w)
        installFrameScan(w)
        applyGpcScript(w)
        installFileHook(w)
        passwordLink.sync(w, whoIsInCharge() == InCharge.MAGLEV)
        requestView = w
        w.webViewClient = browserClient()
        // After applyPrivate: a private tab's service workers live in its own profile and need the check there too.
        watchServiceWorkers(w, profileName)
        w.webChromeClient = chromeClient()
        w.setDownloadListener { url, userAgent, contentDisposition, mimeType, contentLength ->
            if (currentView(w)) onDownload(url, userAgent, contentDisposition, mimeType, contentLength)
        }
        // Long press on a link or image opens the screen's menu instead of the system one.
        w.setOnLongClickListener { v -> onLongPressed(v as WebView) }
        // Let the page scroll inside React Native parents.
        w.setOnTouchListener { _, ev ->
            requestDisallowInterceptTouchEvent(true)
            // A new touch ends the hold a long press put on pull to reload (the selection is gone or being edited with handles).
            if (ev.actionMasked == MotionEvent.ACTION_DOWN) {
                selectionHold = false
                historyMode.touch()
            } else if (ev.actionMasked == MotionEvent.ACTION_POINTER_DOWN && currentView(w)) {
                historyMode.pinch(w.copyBackForwardList().currentIndex, w.url)
            }
            noteTouch(ev.actionMasked)
            false
        }
    }

    /** Keep request capture in sync with this tab's WebView. */
    private fun applyDesktopMode(w: WebView) {
        currentUserAgent = browserDesktop.agent(desktopMode)
        browserDesktop.applyTo(w, desktopMode, currentUserAgent)
    }

    private fun tearDown(w: WebView) {
        cancelHttpAuth()
        cosmetic.stopWorld()
        thumbnail.cancel()
        passwordPage.gone()
        archiveHandoff.clear()
        saving?.pageGone()
        saving = null
        requestView = null
        frameScanners.clear()
        sniffers.clear()
        declarations.clear()
        playing.clear()
        legacySniff = false
        try {
            w.stopLoading()
            w.removeJavascriptInterface(PageScan.BRIDGE_NAME)
            w.removeJavascriptInterface(PageFileJobs.BRIDGE_NAME)
            w.setWebChromeClient(null)
            w.webViewClient = WebViewClient()
            (w.parent as? ViewGroup)?.removeView(w)
            w.destroy()
        } catch (_: Throwable) {
            // Already gone.
        }
        // Last: until the WebView is gone its page can still ask.
        cosmetic.dropPrivate()
    }

    /** The renderer died: build a fresh WebView. It stays blank until the screen asks for a reload. */
    private fun recreateAfterCrash(dead: WebView) {
        if (destroyed || dead !== webView) return
        crashedUrl = PageState.toReopen(curUrl, crashedUrl)
        if (!swapWebView(dead)) return
        onCrashed(emptyMap())
        emitPage()
    }

    /**
     * Tears [dead] down and builds a fresh WebView in the profile [privateMode] now calls for (the crash path and the
     * private-mode change share it). The new one stays blank until something loads it.
     */
    private fun swapWebView(dead: WebView): Boolean {
        exitFullscreen()
        tearDown(dead)
        pageState = pageState.newWebView()
        resetPageState()
        val fresh = buildWebView()
        if (fresh == null) {
            // Like a view that never got one: destroyed, so nothing touches the torn-down WebView [webView] still names,
            // and nothing here throws out of a WebView callback.
            destroyed = true
            noWebView = true
            liveViews.remove(this)
            privateFallbackHosts.clear()
            mainHandler.removeCallbacksAndMessages(null)
            fileJobs.abortAll()
            for (c in captures.toList()) destroyCapture(c)
            releasePrivacy()
            webHolder.removeAllViews()
            post { reportNoWebView() }
            return false
        }
        adoptWebView(fresh)
        return true
    }

    /** Puts [fresh] in the holder as this view's WebView with a blank page state. Main thread. */
    private fun adoptWebView(fresh: WebView) {
        webView = fresh
        httpAuth.newView()
        documentMode = desktopMode
        webHolder.addView(webView, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        endReload()
        loadedOnce = false
        redirectInFlight = false
        navigationUrl = null
        mainRequestUrl = null
        pageCallbacks.begin(null)
        history.clear()
        historyMode.clear()
        pendingUserNav = false
        upgrade = null
        mainHandler.removeCallbacks(upgradeTimeout)
        failedHttpsPending.clear()
        fallbackHttpPending = null
        failedTryKey = null
        // A hidden view that has not shown its first page yet loads it before it is paused.
        if (!active) {
            if (firstLoadDone) webView.onPause() else applyActive()
        }
        loading = false
        progress = 0
    }

    // endregion

    // region Events

    /**
     * What this view reports came from private browsing: the setting is on, or the page was loaded while it was. A download of
     * it is then asked for with the cookies of [pageSession], never with the normal session's.
     */
    private fun fromPrivate(): Boolean = privateMode || privateDocument

    /** The private session the page belongs to, open or closed by now. Null for a normal page. */
    private fun pageSession(): String? = if (fromPrivate()) documentSession else null

    private fun emitPage() {
        // A forgotten page is on its way out: a late event would put its address back on the start page.
        if (destroyed || pageForgotten) return
        val w = webView
        val url = w.url ?: ""
        if (!pageCallbacks.canReportPage(url)) return
        curUrl = url
        val liveTitle = w.title ?: ""
        curTitle = if (titleStale) "" else liveTitle
        // The reload ends once the page it started has been seen loading and has finished.
        if (reloadActive) {
            if (loading) {
                reloadSeenLoading = true
            } else if (reloadSeenLoading) {
                endReload()
            }
        }
        onPage(
            mapOf(
                "documentId" to documentId,
                "url" to url,
                "title" to liveTitle,
                "canGoBack" to (customView != null || canStepBack()),
                "canGoForward" to w.canGoForward(),
                "loading" to loading,
                "progress" to progress,
                "secure" to (url.startsWith("https://", ignoreCase = true) && sslRefusedUrl != url),
                "sslRefused" to (sslRefusedUrl != null),
                "loadFailed" to (loadFailed || (failedTryKey != null && HttpsFirst.historyKey(url) == failedTryKey)),
                "committed" to pageCommitted,
                "userAgent" to w.settings.userAgentString,
                "visitExempt" to (exemptSite != null),
                "private" to fromPrivate(),
                "session" to pageSession(),
            ),
        )
    }

    private fun scheduleFlush() {
        if (destroyed) return
        if (!flushScheduled.compareAndSet(false, true)) return
        val wait = maxOf(0L, FLUSH_MS - (SystemClock.uptimeMillis() - lastFlush))
        mainHandler.postDelayed(flushRunnable, wait)
    }

    /** Sends new items and the blocked count. Runs on the main thread, at most once every [FLUSH_MS]. */
    private fun flush() {
        flushScheduled.set(false)
        lastFlush = SystemClock.uptimeMillis()
        if (destroyed) return
        val items = tracker.drain()
        val removed = tracker.drainRemoved()
        if (items.isNotEmpty() || removed.isNotEmpty()) {
            onFound(mapOf("items" to items.map { it.toMap() + mapOf("private" to fromPrivate(), "session" to pageSession()) }, "removedIds" to removed, "documentId" to documentId))
        }
        val p = blockedPage.get()
        val t = blockedTotal.get()
        if (p != lastSentPage || t != lastSentTotal) {
            lastSentPage = p
            lastSentTotal = t
            onBlockedCount(mapOf("page" to p, "total" to t, "view" to viewId))
        }
    }

    /** No network that reaches the internet: tells "you're offline" apart from a site that is down. */
    private fun isOffline(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        val net = cm.activeNetwork ?: return true
        val caps = cm.getNetworkCapabilities(net) ?: return true
        return !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun refuse(url: String, reason: String) {
        archiveHandoff.clear()
        onRefused(mapOf("url" to url, "reason" to reason))
    }

    // endregion

    // region Page state

    private fun newNonce(): String {
        inspections.clear()
        declarations.clear()
        playing.clear()
        playingRows = emptySet()
        documentId = java.util.UUID.randomUUID().toString()
        val n = java.util.UUID.randomUUID().toString().replace("-", "")
        nonce = n
        return n
    }

    private fun noteBlockedHost(host: String?) {
        val h = host?.lowercase() ?: return
        if (blockedHosts.size >= MAX_BLOCKED_HOSTS && !blockedHosts.containsKey(h)) return
        blockedHosts.getOrPut(h) { AtomicInteger(0) }.incrementAndGet()
    }

    /** One line per page in the debug log, written as the next page starts: the page's host and the hosts blocked most, with their counts. */
    private fun logBlockedHosts() {
        // Debug aid for PR builds only, and never from a private tab, whose hosts must not reach the log.
        if (!prBuild || privateMode || blockedHosts.isEmpty()) return
        val top = blockedHosts.entries.sortedByDescending { it.value.get() }.take(TOP_BLOCKED_HOSTS)
        Log.i(
            FILTERS_TAG,
            "page ${tallyHost ?: "?"} blocked ${blockedPage.get()}: " + top.joinToString(" ") { "${it.key}=${it.value.get()}" },
        )
    }

    private fun clearBlockedTally() {
        blockedPage.set(0)
        blockedHosts.clear()
        tallyHost = null
    }

    /** [movedTo] is the new address when the same document goes on under it: what still plays keeps its row. */
    private fun resetPageState(startingUrl: String? = null, freshLoad: Boolean = false, movedTo: String? = null) {
        // A private tally is cleared, never logged.
        if (tallyPrivate) clearBlockedTally() else logBlockedHosts()
        tallyPrivate = privateMode
        // The address can change again before the frames have answered for the last change.
        val still: Map<String, JavaScriptReplyProxy> = if (movedTo == null) emptyMap() else carried.crossing() + playing.rows(::rowsOf)
        mainHandler.removeCallbacks(carriedRunnable)
        synchronized(tracker) {
            newNonce()
            manifestAdmissions.clear()
            val stayed: Set<String> = if (movedTo == null) emptySet() else tracker.carry(still.keys, movedTo)
            if (movedTo == null) tracker.clear()
            carried.start(still.filterKeys { it in stayed })
            playingRows = carried.rows()
            val streams = tracker.snapshot().filter { it.stream != null }
            for (row in streams) manifestAdmissions.admit(row.url, tracker.mainRow(row.url))
            recentHeaders.clear()
            posted.clear()
            // A page start keeps them: onPageStarted takes the new page's out.
            if (movedTo != null) earlyRequests.moved() else if (startingUrl == null) earlyRequests.clear()
            streamFound = false
            blobOwed = false
            lockedSeen = false
            writtenLists = 0
            answered.clear()
            scripted.clear()
            hlsSeen = false
            carriedHls = streams.any { it.stream == "hls" }
            if (freshLoad) loadFailed = false
            val early = mainRequests.start(startingUrl)
            if (early != null && !loadFailed) noteNetwork(early.url, early.headers, mainFrame = true)
        }
        synchronized(sniffed) { sniffed.clear() }
        if (!carried.isEmpty()) {
            mainHandler.postDelayed(carriedRunnable, CARRIED_WAIT_MS)
            scheduleFlush()
        }
        sniffBlobNoted = false
        blockedPage.set(0)
        blockedHosts.clear()
        tallyHost = pageHost
        lastSentPage = 0
        onBlockedCount(mapOf("page" to 0, "total" to blockedTotal.get(), "view" to viewId))
        lastSentTotal = blockedTotal.get()
    }

    private val switches: BlockSwitches get() = BlockSwitches(adBlock, allowHosts)

    /** Blocking applies to a page on [host]: the main switch is on, the site isn't in Allowed sites, the visit isn't exempt. */
    private fun blockingOn(host: String?, exempt: String? = pageState.exemptSite): Boolean = switches.blocks(host, exempt)

    private fun postBlockedPage(
        view: WebView, visit: PageCallbacks.FilterVisit, url: String, redirected: Boolean, reason: String, list: String?,
        form: Boolean = false
    ) {
        mainHandler.post {
            if (!currentView(view)) return@post
            fun publish() {
                if (!currentView(view) ||
                    !pageCallbacks.acceptsRefusal(visit, url, view.url, view.originalUrl, redirected,
                        form, view.copyBackForwardList().currentIndex)) return
                pageCallbacks.refused(url)
                onBlockedPage(mapOf("url" to url, "reason" to reason, "list" to list))
            }
            // onPageStarted emits the page state. A refusal delivered before that event can be cleared by it.
            if (form && pageCallbacks.deferForm(visit, url) { mainHandler.post { publish() } }) return@post
            publish()
        }
    }

    /**
     * Pull request builds only: one logcat line per finished load saying whether the file hook and its bridge are in the
     * page, so "nothing happened" on a download button can be told apart from a page the hook never reached.
     */
    private fun traceFileHook(view: WebView) {
        if (!prBuild || fromPrivate()) return
        view.evaluateJavascript("(window.__maglevBS?'hook in page':'hook missing')+', bridge '+typeof window.${PageFileJobs.BRIDGE_NAME}") { r ->
            Log.i(FILE_TAG, "page loaded: ${r ?: "no answer"}")
        }
    }

    /** A cancelled load or late commit can leave either document on screen. */
    private fun applyViewport(view: WebView) {
        view.evaluateJavascript(if (desktopMode) BrowserDesktop.VIEWPORT else BrowserDesktop.RESTORE, null)
    }

    private fun injectScripts(view: WebView) {
        applyViewport(view)
        // Main frame only: evaluateJavascript does not reach sub-frames.
        if (canScan(view)) view.evaluateJavascript(PageScan.scanScript(nonce.ifEmpty { newNonce() }, allImages), null)
        injectPageTools(view)
    }

    private fun injectPageTools(view: WebView) {
        view.evaluateJavascript(fileJobs.script(), null)
        if (mediaHitJs.isNotEmpty()) view.evaluateJavascript(mediaHitJs, null)
        // A WebView without document-start scripts gets the same script late (main frame only), once per document.
        if (!cosmetic.startScriptActive && blockingOn(pageHost)) {
            view.evaluateJavascript(CosmeticScripts.start(withHider = true, once = true), null)
        }
    }

    /**
     * Registers [StreamSniff.SCRIPT] in every frame, in the isolated world. A WebView without isolated worlds (most
     * older ones) runs [StreamSniff.PAGE_SCRIPT] in the page's world instead, so players in other-origin frames are
     * still found. Both paths end in [onSniffMessage]; each new WebView gets one of them from here.
     *
     * Why the page world is acceptable: a page there can send the listener fake messages. Every message goes through
     * the same checks as before (size, address, response type, per-page cap), and each one only adds a row to the
     * Found list of that page, for an address the page could already list through its own scan. The row belongs to
     * the current page, never to another tab, since the listener belongs to this WebView.
     */
    private fun installStreamSniff(w: WebView) {
        sniffInWorld = false
        answersIn = false
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        if (WebViewFeature.isFeatureSupported(WebViewFeature.JS_INJECTION_IN_FRAME_AND_WORLD)) {
            installSniffInWorld(w)
        } else if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            installSniffInPage(w)
        }
    }

    private fun installSniffInPage(w: WebView) {
        var listener = false
        try {
            val rules = setOf("*")
            WebViewCompat.addWebMessageListener(w, StreamSniff.PAGE_OBJECT, rules) { sender, m, origin, main, reply ->
                onSniffMessage(sender, m.data, origin, main, reply)
            }
            listener = true
            WebViewCompat.addDocumentStartJavaScript(w, StreamSniff.PAGE_SCRIPT, rules)
            legacySniff = true
        } catch (t: Throwable) {
            Log.w("MaglevBrowserView", "page-world stream sniff not registered: ${t.message}")
            if (listener) try { WebViewCompat.removeWebMessageListener(w, StreamSniff.PAGE_OBJECT) } catch (_: Throwable) {}
        }
    }

    private fun installSniffInWorld(w: WebView) {
        var listener = false
        try {
            val rules = setOf("*")
            val world = WebViewCompat.getExecutionWorld(w, CosmeticScripts.WORLD_NAME)
            WebViewCompat.addWebMessageListener(w, StreamSniff.WORLD_OBJECT, rules, world) { sender, m, origin, main, reply ->
                onSniffMessage(sender, m.data, origin, main, reply)
            }
            listener = true
            WebViewCompat.addJavaScriptOnEvent(w, StreamSniff.SCRIPT, WebViewCompat.INJECTION_EVENT_DOCUMENT_START, rules, world)
            sniffInWorld = true
            installPageAnswers(w)
        } catch (t: Throwable) {
            Log.w("MaglevBrowserView", "stream sniff not registered: ${t.message}")
            if (listener) try { WebViewCompat.removeWebMessageListener(w, StreamSniff.WORLD_OBJECT) } catch (_: Throwable) {}
        }
    }

    /**
     * Only beside the isolated script, which is the one that listens. Without it, or when this fails, nothing else changes.
     * A sign-in tab never gets it: nobody looks for videos there, and its site checks the browser most closely. What kind
     * of tab this is comes with the first props, so [applyProps] asks again before the first page loads.
     */
    private fun installPageAnswers(w: WebView) {
        if (!PageAnswers.ON || !sniffInWorld || answersIn || !(mediaInspection || privateMode)) return
        answersIn = true
        try {
            WebViewCompat.addDocumentStartJavaScript(w, PageAnswers.SCRIPT, setOf("*"))
        } catch (t: Throwable) {
            Log.w("MaglevBrowserView", "page answers not registered: ${t.message}")
        }
    }

    /** Main thread. However many frames report, the tray redraws at most once per wait. */
    private fun schedulePlaying() {
        mainHandler.removeCallbacks(playingRunnable)
        mainHandler.postAtTime(playingRunnable, playingTold + StreamSniff.PLAYING_WAIT_MS)
    }

    private fun tellPlaying() {
        if (destroyed) return
        val now = playing.change() ?: return
        playingTold = SystemClock.uptimeMillis()
        fun ids(addresses: Collection<String>) = addresses.mapNotNull { FoundClassifier.requestAddress(it)?.let(FoundClassifier::idOf) }
        onPlayingMedia(mapOf("ids" to ids(now.urls.map(FoundClassifier::fileAddress)), "streamIds" to ids(now.streams), "documentId" to documentId))
    }

    /** The rows of what a frame plays, and of the main playlists those belong to. */
    private fun rowsOf(now: Playing): Set<String> = tracker.withMains(
        (now.urls.map(FoundClassifier::fileAddress) + now.streams)
            .mapNotNullTo(linkedSetOf()) { FoundClassifier.requestAddress(it)?.let(FoundClassifier::idOf) },
    )

    /** What never makes room now: what plays, and what came along and may only be paused. */
    private fun noteKept() {
        playingRows = rowsOf(playing.all()) + carried.rows()
    }

    /** Rows that came along with a player which has moved on since. */
    private fun letGo(rows: Set<String>) {
        if (destroyed) return
        noteKept()
        if (rows.isEmpty()) return
        if (carried.isEmpty()) carriedHls = false
        if (tracker.dropMoved(rows).isNotEmpty()) scheduleFlush()
        noteBlob()
    }

    /**
     * Lists a playlist, and takes out the rows that make room for it. Call it with the tracker locked. True when the list
     * changed.
     */
    private fun addStream(item: FoundItem): Boolean {
        val keep = tracker.withMains(playingRows)
        var changed = false
        val admitted = manifestAdmissions.admit(item.url, tracker.mainRow(item.url), { it in keep }) { if (makeRoom(it)) changed = true }
        if (!admitted) return changed
        tracker.setPageUserAgents(null, currentUserAgent)
        if (tracker.add(item)) changed = true
        // Only a listed playlist says that the page's video can be saved.
        if (item.id in tracker) streamFound = true
        return changed
    }

    /** Scan again must not bring the row back either. */
    private fun makeRoom(id: String): Boolean {
        val gone = tracker.drop(setOf(id))
        synchronized(sniffed) { sniffed.removeAll { it.id in gone } }
        return gone.isNotEmpty()
    }

    /** A private frame may only declare media inside its own still-open isolated profile. */
    private fun frameSessionAllowed(): Boolean {
        if (!privateMode) return !privateDocument && privateSession == null && documentSession == null
        val session = documentSession ?: return false
        return privateDocument && !privateRefused && !mediaInspection &&
            session == profileName && session == privateSession && DownloadCookies.sessionOpen(session)
    }

    private fun bindFrameScanners(rescan: Boolean = false) {
        if (destroyed || loadFailed || !frameSessionAllowed() || pageForgotten || nonce.isEmpty()) return
        val message = if (rescan) "rescan:$nonce" else nonce
        for (frame in frameScanners) runCatching { frame.postMessage(message) }
    }

    /** Older WebViews keep the main scan. Never expose the new bridge to page scripts. */
    private fun installFrameScan(w: WebView) {
        if ((privateMode && profileName == null) || !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) ||
            !WebViewFeature.isFeatureSupported(WebViewFeature.JS_INJECTION_IN_FRAME_AND_WORLD)) return
        var listener = false
        try {
            val rules = setOf("*")
            val world = WebViewCompat.getExecutionWorld(w, CosmeticScripts.WORLD_NAME)
            WebViewCompat.addWebMessageListener(w, FrameScan.WORLD_OBJECT, rules, world) { sender, m, origin, main, reply ->
                if (sender !== webView || destroyed || main || !frameSessionAllowed() || pageForgotten || loadFailed) return@addWebMessageListener
                if (m.data == """{"ready":true}""") {
                    if (frameScanners.add(reply) && pageCommitted && nonce.isNotEmpty() && !documentAhead()) {
                        runCatching { reply.postMessage(nonce) }
                    }
                } else if (m.data == """{"gone":true}""") {
                    if (frameScanners.detach(reply)) scheduleFlush()
                } else if (reply in frameScanners && pageCommitted && sameDocument(sender.url, curUrl)) {
                    onFrameScanMessage(m.data, origin, main, reply)
                }
            }
            listener = true
            WebViewCompat.addJavaScriptOnEvent(w, FrameScan.SCRIPT, WebViewCompat.INJECTION_EVENT_DOCUMENT_START, rules, world)
        } catch (t: Throwable) {
            Log.w("MaglevBrowserView", "frame scan not registered: ${t.message}")
            if (listener) try { WebViewCompat.removeWebMessageListener(w, FrameScan.WORLD_OBJECT) } catch (_: Throwable) {}
        }
    }

    /** Check the original frame address before offering its canonical watch link. */
    private fun blockedEmbed(e: ScanEntry): Boolean {
        val url = e.embedUrl ?: return false
        return blockingOn(pageHost) && FilterStore.check(url, curUrl, "subdocument", "GET") == 1
    }

    /** Media a frame's document declared ([FrameScan]), found before it plays. Main thread. */
    private fun onFrameScanMessage(data: String?, origin: Uri?, isMainFrame: Boolean, frame: JavaScriptReplyProxy) {
        if (destroyed || pageForgotten || !frameSessionAllowed() || loadFailed || isMainFrame) return
        val report = FrameScan.parse(data, nonce) ?: return
        // The frame's origin, never its full address: the page's referrer policy is unknown here.
        val referer = origin?.toString()?.trimEnd('/')?.takeIf { FoundClassifier.normalize(it) != null }?.plus("/") ?: return
        if (blockingOn(pageHost) && FilterStore.check(referer, curUrl, "subdocument", "GET") == 1) return
        var added = false
        for (e in report.entries) {
            if (blockedEmbed(e)) continue
            val item = PageScan.toItem(e, curUrl, curTitle, referer) ?: continue
            val declaration = if (privateMode) item.copy(provisional = true) else item
            if (tracker.add(declaration, frame, e.slot)) added = true
        }
        val removed = report.live?.let { tracker.reconcile(frame, it) } ?: false
        if (added || removed) scheduleFlush()
    }

    /** A history change keeps the frame channels but expires every earlier probe. */
    private fun bindSniffers() {
        if (!canScan(webView)) return
        for ((reply, main) in sniffers) bindSniffer(reply, main)
    }

    /** Only the top frame may see its route. A delayed reply must not claim a newer route's entries. */
    private fun bindSniffer(reply: JavaScriptReplyProxy, main: Boolean) {
        val message = if (main) {
            val route = Uri.parse(docUrl ?: return)
            val path = route.encodedPath.orEmpty().ifEmpty { "/" }
            val query = route.encodedQuery.orEmpty().let { if (it.isEmpty()) "" else "?$it" }
            "bind:$documentId:$path$query"
        } else documentId
        runCatching { reply.postMessage(if (historyChanged) "history:$message" else message) }
        if (!main && legacySniff) syncDeclarations(reply)
    }

    private fun mayDeclare(reply: JavaScriptReplyProxy) =
        legacySniff && sniffers[reply] == false && active && mediaInspection && !privateMode && !privateDocument &&
            pageCommitted && canScan(webView)

    private fun withdrawDeclarations(reply: JavaScriptReplyProxy) {
        if (declarations.revoke(reply) && tracker.reconcile(reply, emptySet())) scheduleFlush()
    }

    /** Reissue a fresh grant after a pause or rescan so queued snapshots cannot restore old rows. */
    private fun syncDeclarations(reply: JavaScriptReplyProxy, rescan: Boolean = false) {
        if (!mayDeclare(reply)) {
            if (!declarations.granted(reply)) return
            withdrawDeclarations(reply)
            runCatching { reply.postMessage("withdraw:$documentId") }
        } else if (rescan || !declarations.granted(reply)) {
            val grant = declarations.grant(reply)
            runCatching { reply.postMessage("declare:$documentId:$grant") }
                .onFailure { withdrawDeclarations(reply) }
        }
    }

    private fun acceptDeclarations(reply: JavaScriptReplyProxy, origin: Uri?, data: String) {
        if (!mayDeclare(reply)) return
        val referer = origin?.toString()?.trimEnd('/')?.takeIf { FoundClassifier.normalize(it) != null }?.plus("/") ?: return
        val entries = declarations.read(reply, data) ?: return
        val live = mutableSetOf<Int>()
        var changed = false
        if (!blockingOn(pageHost) || FilterStore.check(referer, curUrl, "subdocument", "GET") != 1) {
            for (entry in entries) {
                val item = PageScan.toItem(entry, curUrl, curTitle, referer) ?: continue
                if (item.stream == null) continue
                live.add(entry.slot)
                if (tracker.add(item.copy(provisional = true), reply, entry.slot)) changed = true
            }
        }
        if (tracker.reconcile(reply, live) || changed) {
            if (prBuild) Log.i("MaglevMedia", "legacy player declarations live=${live.size}")
            scheduleFlush()
        }
    }

    /** Visibility pauses inspections immediately, even if WebView playback pauses after the first load. */
    private fun syncInspections() {
        if (destroyed) return
        if (legacySniff) for ((reply, main) in sniffers) {
            if (!main) syncDeclarations(reply)
        }
        for (reply in inspections) {
            if (reply !in sniffers) continue
            if (active && mediaInspection && !privateMode && !privateDocument) {
                runCatching { reply.postMessage("inspect:$documentId") }
            } else {
                runCatching { reply.postMessage("suspend:$documentId") }
            }
        }
    }

    private fun documentAhead(): Boolean = synchronized(tracker) { earlyRequests.isAhead }

    /**
     * The main frame's document began, by the phone's clock, or at 0 when its script didn't say. WebView can tell its
     * start before or after this. What the frames of the last document registered ends at the first of the two.
     */
    private fun documentBegan(word: StreamSniff.Ready) {
        if (word.began == 0L) return
        val ahead = synchronized(tracker) {
            val own = earlyRequests.began(word.began, System.currentTimeMillis(), nonce, word.address)
            if (prBuild && !fromPrivate()) Log.i("MaglevMedia", "document began ahead=${earlyRequests.isAhead} early=${own.size}")
            noteEarly(own)
            earlyRequests.isAhead
        }
        if (ahead) {
            frameScanners.clear()
            sniffers.clear()
        }
    }

    /** Requests of this page that were made before its start was told. Call it with the tracker locked. */
    private fun noteEarly(hits: List<EarlyRequests.Hit>) {
        if (loadFailed) return
        for (hit in hits) {
            posted.note(hit.method, hit.url)
            noteNetwork(hit.url, hit.headers, method = hit.method, asked = hit.asked)
        }
    }

    /** A playlist a frame fetched, found by its response type, a player frame's blob: video, or active playback. Main thread. */
    private fun onSniffMessage(sender: WebView, data: String?, origin: Uri?, isMainFrame: Boolean, reply: JavaScriptReplyProxy) {
        if (destroyed || sender !== webView || pageForgotten) return
        val began = StreamSniff.ready(data)
        if (began != null) {
            if (isMainFrame) documentBegan(began)
            val ahead = documentAhead()
            // After a failed load the next document can be there before its start ends the failure.
            if (loadFailed && !ahead) return
            if (sniffers.size < 128 && reply !in sniffers) {
                sniffers[reply] = isMainFrame
                // Until the start is told, [documentId] is the old page's. The commit binds the frame.
                if (!ahead && canScan(sender)) bindSniffer(reply, isMainFrame)
            }
            return
        }
        if (loadFailed) return
        if (data == """{"gone":true}""") {
            withdrawDeclarations(reply)
            sniffers.remove(reply)
            inspections.remove(reply)
            playing.gone(reply)
            letGo(carried.gone(reply))
            schedulePlaying()
            return
        }
        if (reply !in sniffers || !canScan(sender)) return
        // A previous visit to this exact route can still have a binding in flight.
        if (isMainFrame && sniffers[reply] == true && data != null && data.length <= 64 &&
            data.startsWith("confirm:$documentId:")) {
            val visit = data.substringAfterLast(':')
            if (visit.isNotEmpty() && visit.all { it in '0'..'9' } && data == "confirm:$documentId:$visit") {
                runCatching { reply.postMessage(data) }
            }
            return
        }
        if (!isMainFrame && data != null && data.startsWith("""{"declarations":""")) {
            acceptDeclarations(reply, origin, data)
            return
        }
        val sniffDocument = documentId
        val m = StreamSniff.parse(data, documentId) ?: return
        if (m.playing != null) {
            // The page's own world gets no playback part, so there such a message is the page's own.
            if (!legacySniff && reply in sniffers) {
                playing.report(reply, m.playing)
                letGo(carried.plays(reply, rowsOf(m.playing)))
                schedulePlaying()
            }
            return
        }
        if (m.blob) {
            if (mediaInspection && !privateMode && !privateDocument && inspections.size < 2 && inspections.add(reply)) {
                if (active) syncInspections()
                if (prBuild && active) Log.i("MaglevMedia", "player main=$isMainFrame pieces=${m.pieces}")
            }
            // Pieces show that a player runs, not that its video can't be saved.
            if (m.pieces) return
            // The main frame's own blob: video is the page scan's to report.
            if (!isMainFrame && !sniffBlobNoted) {
                sniffBlobNoted = true
                oweBlobNote(nonce)
            }
            return
        }
        if (m.piece) {
            dropFiles(reply, m.locked)
            return
        }
        val url = m.url ?: return
        if (m.names != null) {
            // The page's own world reads no playlists either.
            if (legacySniff) return
            synchronized(tracker) {
                var changed = tracker.names(url, m.names)
                val main = FoundClassifier.requestAddress(url)?.let(FoundClassifier::idOf) ?: return
                val keep = tracker.withMains(playingRows)
                manifestAdmissions.names(main, m.names, { it in keep }, { if (tracker.restore(it)) changed = true }) { if (makeRoom(it)) changed = true }
                if (changed) scheduleFlush()
            }
            return
        }
        if (m.media == "pdf") {
            onPdfLoaded(url)
            return
        }
        if (m.media != null) {
            onMediaLoaded(url, m.media)
            return
        }
        if (m.whole != null) {
            onWholeFile(reply, url, m.mime ?: return, m.whole, m.complete)
            return
        }
        if (m.written || m.answered) {
            onNamedPlaylist(url, m, origin, isMainFrame)
            return
        }
        val c = FoundClassifier.classifyByMime(url, m.mime) ?: return
        val seen = recentHeaders.get(url)
        // The page sent something to get it. Asking again without that gives another answer, so it is no download.
        if (url in posted && seen?.byGet != true) return
        val referer = StreamSniff.refererFor(seen, origin?.toString(), curUrl)
        val ua = seen?.userAgent ?: currentUserAgent.takeIf { it.isNotEmpty() }
        val item = FoundClassifier.item(url, c, "stream-sniff", curUrl, curTitle, mime = m.mime, referer = referer, userAgent = ua, noReferer = seen != null && referer == null, asked = seen?.asked) ?: return
        if (prBuild && active && mediaInspection && !privateMode && !privateDocument) Log.i("MaglevMedia", "stream found by type kind=${c.stream} main=$isMainFrame")
        if (loadFailed) return
        val added = synchronized(tracker) {
            if (sniffDocument != documentId || sender !== webView || destroyed || pageForgotten || loadFailed) return@synchronized false
            if (c.stream == "hls") hlsSeen = true
            val changed = addStream(item)
            // Repeated reports enrich the tracker without crowding the rescan list.
            if (item.id in tracker) synchronized(sniffed) { if (sniffed.size < MAX_SNIFFED && sniffed.none { it.id == item.id }) sniffed.add(item) }
            changed
        }
        if (added) scheduleFlush()
    }

    /**
     * A playlist that is only written out in the page names [url], or the page's own scripts read one from there. The page
     * could make both up, so the address has to pass what a request of this page would have met: ad blocking, and a page
     * on the internet names nothing in the home network. Its headers are only those of a request Maglev saw itself. It
     * adds a row and never takes the place of another, and one the page read leaves a row that is there as it is.
     */
    private fun onNamedPlaylist(url: String, m: SniffMessage, origin: Uri?, isMainFrame: Boolean) {
        // In the page's own world the page could send this itself.
        if (legacySniff || (m.written && writtenLists >= MAX_WRITTEN_LISTS)) return
        // The qualities of a playlist that has an address of its own are listed with it, unless nobody can ask for it again.
        if (m.of != null && (m.of !in posted || recentHeaders.get(m.of)?.byGet == true)) return
        val c = FoundClassifier.classifyByMime(url, m.mime) ?: return
        if (LocalHost.isLanHost(Uri.parse(url).host) && !LocalHost.isLanHost(pageHost)) return
        if (blockingOn(pageHost) && FilterStore.check(url, curUrl, "xmlhttprequest", "GET") == 1) return
        val seen = recentHeaders.get(url)
        if (url in posted && seen?.byGet != true) return
        // The main page is its own Referer, like for everything else it names. A frame only tells its origin.
        val referer = if (seen == null && isMainFrame) null else StreamSniff.refererFor(seen, origin?.toString(), curUrl)
        val ua = seen?.userAgent ?: currentUserAgent.takeIf { it.isNotEmpty() }
        val source = if (m.answered) "stream-sniff" else "page"
        val item = FoundClassifier.item(url, c, source, curUrl, curTitle, mime = m.mime, width = m.width, height = m.height, referer = referer, userAgent = ua, noReferer = seen != null && referer == null, asked = seen?.asked) ?: return
        val added = synchronized(tracker) {
            // A full list would push its oldest file out for this one.
            if (item.id !in tracker && tracker.size() >= FoundClassifier.MAX_ITEMS) return
            if (m.answered && (item.id in tracker || !manifestAdmissions.hasRoom(url) || !answered.admit(url))) return
            tracker.setPageUserAgents(null, currentUserAgent)
            if (m.written && item.id !in tracker) writtenLists++
            val changed = tracker.add(item)
            if (m.written && item.id in tracker) streamFound = true
            changed
        }
        // The page is read once, so Scan again needs its own copy.
        synchronized(sniffed) { if (sniffed.size < MAX_SNIFFED && sniffed.none { it.id == item.id }) sniffed.add(item) }
        if (added) scheduleFlush()
    }

    /**
     * A file the page lists as loaded by a video or audio element, which may never have been part of the page. The
     * request Maglev saw decides: a blocked request, a poster (no Range header) or an address the page made up has none.
     */
    private fun onMediaLoaded(url: String, media: String) {
        if (tracker.loadedAlone(url)) scheduleFlush()
        val seen = recentHeaders.getRanged(url) ?: return
        val c = FoundClassifier.classifyLoaded(url, media, streamFound, seen.whole && seen.byGet) ?: return
        val ua = seen.userAgent ?: currentUserAgent.takeIf { it.isNotEmpty() }
        val item = FoundClassifier.item(url, c, "network", curUrl, curTitle, referer = seen.referer, userAgent = ua, noReferer = seen.referer == null, asked = seen.asked) ?: return
        tracker.setPageUserAgents(null, currentUserAgent)
        // The page lists a load once, so Scan again needs its own copy.
        synchronized(sniffed) { if (sniffed.size < MAX_SNIFFED) sniffed.add(item) }
        val added = tracker.add(item)
        if (tracker.loadedAlone(url) || added) scheduleFlush()
    }

    /**
     * A whole film or song a script loaded for a player, from an address with no ending, told by its first bytes. The
     * GET request Maglev saw is what makes it a row. The first piece of a stream can look the same, so one whose [size] is
     * not certain (0) counts only when the player asked for everything, or when nobody told a size and its bytes describe
     * all of it ([complete]). That last one is a guess, so a piece found later takes it back. With a playlist on the page it is a piece, and on
     * a page that plays something protected it could not be watched.
     */
    private fun onWholeFile(reply: JavaScriptReplyProxy, url: String, mime: String, size: Long, complete: Boolean) {
        if (lockedSeen) return
        val seen = recentHeaders.get(url) ?: return
        if (!seen.byGet || (size == 0L && !seen.whole && !complete)) return
        if (streamFound && (!seen.whole || size == 0L || !StreamPieces.independent(url))) return
        val c = FoundClassifier.classifyWhole(url, mime) ?: return
        val ua = seen.userAgent ?: currentUserAgent.takeIf { it.isNotEmpty() }
        val item = FoundClassifier.item(url, c, "network", curUrl, curTitle, mime = mime, size = size.takeIf { it > 0L }, referer = seen.referer, userAgent = ua, noReferer = seen.referer == null, asked = seen.asked) ?: return
        scripted[item.id] = ScriptedFile(reply, seen.whole)
        tracker.setPageUserAgents(null, currentUserAgent)
        // The frame looks once, so Scan again needs its own copy.
        synchronized(sniffed) { if (sniffed.size < MAX_SNIFFED) sniffed.add(item) }
        if (tracker.add(item)) scheduleFlush()
    }

    /** A PDF that a viewer in the page fetched. Its address may not end in .pdf; the type is what the server answered. */
    private fun onPdfLoaded(url: String) {
        // The page sent something to get it (a form). Asking again without that gives another file, so it is no download.
        // A request Maglev never saw (a service worker's) could be one of those too.
        if (loadFailed || url in posted) return
        val seen = recentHeaders.get(url) ?: return
        val ua = seen.userAgent ?: currentUserAgent.takeIf { it.isNotEmpty() }
        val c = FoundClassifier.classifyPage(url) ?: PageScan.PDF
        val item = FoundClassifier.item(url, c, "page", curUrl, curTitle, mime = PageScan.PDF_MIME, referer = seen.referer, userAgent = ua, noReferer = seen.referer == null, asked = seen.asked) ?: return
        // The page lists a load once, so Scan again needs its own copy.
        synchronized(sniffed) { if (sniffed.size < MAX_SNIFFED) sniffed.add(item) }
        if (tracker.add(item)) scheduleFlush()
    }

    /**
     * [reply]'s frame found a piece of a stream, so the files it told of before were most likely the first pieces. Not one
     * the player asked for from start to end. When the frame plays something protected ([locked]) all of them go.
     */
    private fun dropFiles(reply: JavaScriptReplyProxy, locked: Boolean) {
        takeBack(scripted.filterValues { it.frame === reply && (locked || !it.whole) }.keys.toSet())
        noteBlob()
    }

    /**
     * The document of [page] has a player that streams from a `blob:` address. The note says it can't be saved, which is
     * wrong once its playlist or file is in the tray. That usually arrives before the video has metadata, but its message
     * may trail; wait a moment.
     */
    private fun oweBlobNote(page: String) {
        mainHandler.postDelayed({
            if (!destroyed && page == nonce) {
                blobOwed = true
                noteBlob()
            }
        }, BLOB_NOTE_WAIT_MS)
    }

    /** Says that the player can't be saved, unless something of the page can. */
    private fun noteBlob() {
        if (!answered.isEmpty()) return
        if (!blobOwed || streamFound || scripted.isNotEmpty() || !carried.isEmpty()) return
        blobOwed = false
        onPageNote(mapOf("note" to "blob"))
    }

    private fun takeBack(ids: Set<String>) {
        synchronized(sniffed) { sniffed.removeAll { it.id in ids } }
        if (tracker.takeBack(ids)) scheduleFlush()
        // A file the page names itself stays in the list. It can be saved, so it goes on holding back the note.
        scripted.keys.removeAll { it in ids && it !in tracker }
    }

    private fun onScanReport(json: String) {
        // Runs on a WebView bridge thread. The report is untrusted: parse() checks nonce, size and fields.
        val page = nonce
        val report = PageScan.parse(json, page, docUrl) ?: return
        // A failed load shows Maglev's error page: nothing the last page still reports belongs to it.
        if (loadFailed) return
        // Do the expensive classification off the tracker lock. A navigation during it invalidates the batch.
        val url = curUrl
        val title = curTitle
        val items = report.entries.mapNotNull { if (blockedEmbed(it)) null else PageScan.toItem(it, url, title) }
        synchronized(tracker) {
            if (page != nonce || loadFailed || destroyed || pageForgotten) return
            var added = false
            if (report.userAgent != null && tracker.setPageUserAgents(report.userAgent, currentUserAgent)) added = true
            for (item in items) if (tracker.add(item)) added = true
            // Its own request ends like a file's, so it made a row that would save the page as a broken video.
            if (report.wikiPage && tracker.takeBack(listOfNotNull(docUrl?.let(FoundClassifier::rowId)))) added = true
            if (added) scheduleFlush()
        }
        if (report.eme) mainHandler.post {
            if (!destroyed && page == nonce) {
                if (report.locked) {
                    lockedSeen = true
                    takeBack(scripted.keys.toSet())
                    onPageNote(mapOf("note" to "drm"))
                }
            }
        }
        if (report.blob) oweBlobNote(page)
    }

    private enum class HandoffStage { ARMED, ABORT_PENDING, ABORT_EXPIRED, FILTERED, MATCHED, OFFERED, RETRY }

    /** Only stage names enter logcat. Never record a file address, ticket or request headers. */
    private fun traceHandoff(stage: HandoffStage) {
        if (prBuild && !privateMode && !privateDocument) Log.i("MaglevHandoff", stage.name)
    }

    /** Rechecks address policy without inheriting trust from an address the user typed. */
    private fun retryAddressAllowed(url: String): Boolean {
        if (ArchiveHandoff.fileName(url) == null) return false
        val host = Uri.parse(url).host
        if (LocalHost.isLanHost(host)) return false
        return !blockingOn(host) ||
            (FilterStore.ready() && FilterStore.check(url, url, "document", "GET") != 1)
    }

    /** A menu can undo its same-URL history entry before an attachment answers. */
    private fun offerInterruptedDownload(view: WebView, url: String) {
        val index = view.copyBackForwardList().currentIndex
        pageCallbacks.archiveHistory(url, index)
        if (!active || loadFailed || !pageCommitted || view.url != url) return
        val owner = synchronized(tracker) { mainRequests.current }
        archiveHandoff.historyChanged(owner, url, index)
        val recovery = archiveHandoff.back(owner, url, index, SystemClock.uptimeMillis()) ?: return
        traceHandoff(HandoffStage.MATCHED)
        val epoch = docEpoch
        // Let an ordinary listener or a document start already queued on this turn win.
        mainHandler.post {
            if (!currentView(view) || !active || docEpoch != epoch || loadFailed || view.url != url ||
                view.copyBackForwardList().currentIndex != index || !retryAddressAllowed(recovery.link.url)) {
                archiveHandoff.discard(recovery)
                return@post
            }
            val ticket = archiveHandoff.offer(recovery, SystemClock.uptimeMillis()) ?: return@post
            onPageNote(mapOf(
                "note" to "interruptedDownload",
                "ticket" to ticket,
                "expiresAt" to (System.currentTimeMillis() + ArchiveHandoff.TICKET_MS).toDouble(),
            ))
            traceHandoff(HandoffStage.OFFERED)
        }
    }

    fun retryInterruptedDownload(ticket: String): Boolean {
        val view = requestView ?: return false
        if (!currentView(view) || !active || loadFailed || !pageCommitted || privateRefused) return false
        val url = view.url ?: return false
        val index = view.copyBackForwardList().currentIndex
        val owner = synchronized(tracker) { mainRequests.current }
        val link = archiveHandoff.take(ticket, owner, url, index, SystemClock.uptimeMillis()) ?: return false
        traceHandoff(HandoffStage.RETRY)
        if (!retryAddressAllowed(link.url)) return false
        return loadFromLink(link.url, retry = link)
    }

    private fun onDownload(url: String?, userAgent: String?, disposition: String?, mime: String?, length: Long) {
        if (destroyed || url == null) return
        val owner = synchronized(tracker) { mainRequests.current }
        archiveHandoff.listener(owner, url)
        siteCookies.downloaded(url, webView.url)
        if (matchesNavigation(url)) navigationPending = false
        // A file the page built itself has no address to fetch: it is copied out of the page (blob:) or decoded (data:).
        val isBlob = url.startsWith("blob:", ignoreCase = true)
        if (isBlob || url.startsWith("data:", ignoreCase = true)) {
            if (isBlob) fileJobs.fromBlobDownload(url, disposition, mime) else fileJobs.fromDataDownload(url, disposition)
            if (loading) {
                loading = false
                emitPage()
            }
            return
        }
        val norm = FoundClassifier.normalize(url) ?: return
        val cleanMime = mime?.takeIf { it.isNotBlank() && it != "application/octet-stream" }
        // Without the type when it says nothing: Android gives a name whose ending disagrees with the type a new one,
        // so app.apk sent as application/octet-stream would become app.bin, even when the server named it.
        val name = URLUtil.guessFileName(norm, disposition, cleanMime)
        val size = if (length > 0) length else null
        httpAuth.ended(url, mainRequestUrl)
        finishHttpAuth(url, true)
        val tapped = DownloadRules.tapped(tapAge(), dlTapUses, pendingUserNav, vouchEpoch == docEpoch, loading)
        // A navigation that became a download never reaches onPageFinished.
        if (loading) {
            loading = false
            emitPage()
        }
        // A download counts as asked for when the user typed or tapped to get it. Otherwise it only joins the Found list.
        // The tap vouches for the same document for 30 s (and while its load is in flight).
        // Only a download of the typed address (or where its server redirects led) is the typed file: older WebViews
        // report a page start before a load turns into a download, so the flag can't be cleared on page start, and a
        // download the old page starts meanwhile is that page's own.
        val typed = typedLoad && (typedKey(url) in typedUrls || typedKey(norm) in typedUrls)
        val typedReferer = if (typed) loadReferer else null
        val noReferer = typed && loadReferer == null
        if (typed) clearTypedLoad()
        dlTapUses++
        pendingUserNav = false
        onDownloadRequest(
            mapOf(
                "tapped" to tapped,
                "url" to url,
                "mime" to mime?.takeIf { it.isNotBlank() },
                "size" to size?.toDouble(),
                "name" to name,
                "userAgent" to (userAgent ?: webView.settings.userAgentString),
                // A typed address sends no Referer, and the page the tab shows is not the one that asked for the file.
                "referer" to if (typed) typedReferer else (webView.url ?: curUrl).ifEmpty { null },
                "noReferer" to noReferer,
                "private" to fromPrivate(),
                "session" to pageSession(),
            ),
        )
        // Leave referer null here (pageUrl already covers it) so a later network hit's iframe Referer wins merge.
        // A typed file keeps its no-Referer flag on the tray item, so a later tray download sends none either.
        val ua = (userAgent ?: webView.settings.userAgentString).ifEmpty { null }
        val c = PageScan.classifyDownload(url, cleanMime)
            ?: Classified(kindFromMime(cleanMime), FoundClassifier.extensionOf(url), null, false)
        val item = FoundClassifier.item(url, c, "download", curUrl, curTitle, mime = cleanMime, size = size, referer = typedReferer, userAgent = ua, noReferer = noReferer)
        if (item != null && tracker.add(item)) scheduleFlush()
    }

    private fun kindFromMime(mime: String?): String = when {
        mime == null -> "other"
        mime.startsWith("video/") -> "video"
        mime.startsWith("audio/") -> "audio"
        mime.startsWith("image/") -> "image"
        mime == "application/pdf" || mime.startsWith("text/") -> "document"
        else -> "other"
    }

    // endregion

    // region Navigation rules

    private fun isTyped(uri: Uri): Boolean {
        val t = typedUrl ?: return false
        if (FoundClassifier.normalize(t) != null && FoundClassifier.normalize(t) == FoundClassifier.normalize(uri.toString())) return true
        // Moving around inside the site the user typed (a NAS login page, a router menu) stays allowed.
        val th = typedHost ?: return false
        return uri.host?.equals(th, ignoreCase = true) == true
    }

    /**
     * The refusal reason for a main-frame navigation to [uri], or null when it may load. A page the filter lists block is
     * refused only when nobody asked for it ([asked] false: a script's jump, a new window); a tapped link or a link
     * handed to Maglev loads, and shouldInterceptRequest shows the blocked page in its place.
     */
    private fun mainFrameRefusal(uri: Uri, asked: Boolean): String? {
        val scheme = uri.scheme?.lowercase()
        if (scheme == "about") return if (uri.toString() == "about:blank") null else "scheme"
        if (scheme != "http" && scheme != "https") return "scheme"
        if (isTyped(uri)) return null
        val host = uri.host
        if (!asked && blockingOn(host) && FilterStore.check(uri.toString(), uri.toString(), "document", "GET") == 1) return "popup"
        if (LocalHost.isLanHost(host)) return "local"
        return null
    }

    /** Remembers when the user last tapped, so a pop-up or a jump to another site can be told from a tap on a real link. */
    private fun noteTouch(action: Int) {
        if (action == android.view.MotionEvent.ACTION_DOWN) {
            archiveHandoff.clear()
            tapUses = 0
            entryTapUses = 0
            dlTapUses = 0
            tapAt = 0L
        } else if (action == android.view.MotionEvent.ACTION_UP) {
            tapAt = SystemClock.uptimeMillis()
            vouchEpoch = docEpoch // the tap vouches for this document
            activation.arm() // counts as user activation for Back history
        }
    }

    /** A key press reached the page (hardware key or IME). Enter and D-pad centre are user activation and count as input for the 1 s gesture rule for main-frame jumps. */
    private fun noteKey(keyCode: Int) {
        keyAt = SystemClock.uptimeMillis()
        if (ActivationLatch.isActivationKey(keyCode)) {
            activation.arm() // counts as user activation for Back history
            vouchEpoch = docEpoch // the tap vouches for this document
            tapUses = 0 // a new key press is a new input for the 1 s gesture rule for main-frame jumps
        }
    }

    /** Milliseconds since the last touch ended or key was pressed, whichever is newer; null when neither happened. */
    private fun inputAge(): Long? {
        val t = tapAge()
        val k = if (keyAt == 0L) null else SystemClock.uptimeMillis() - keyAt
        return if (t == null) k else if (k == null) t else minOf(t, k)
    }

    /** Milliseconds since the last tap ended, or null when there was none (or a touch is still down). */
    private fun tapAge(): Long? = if (tapAt == 0L) null else SystemClock.uptimeMillis() - tapAt

    private fun recentTap(): Boolean = tapAge()?.let { it in 0..PopupRules.TAP_MS } == true

    /** Writes the history entry WebView just made, with whether the user made it. */
    private fun recordHistory(url: String) {
        val index = webView.copyBackForwardList().currentIndex
        val key = HttpsFirst.historyKey(url)
        if (key in failedHttpsPending) {
            // The failed https try's error page: never a Back stop, and it must not use up the user's navigation,
            // which belongs to the http page loading next.
            failedHttpsPending.remove(key)
            history.visited(url, index, false)
            history.skipIfUrl(url)
            return
        }
        if (fallbackHttpPending == key) {
            fallbackHttpPending = null
            failedHttpsPending.clear()
        }
        // User-made when any user activation happened since the previous entry, not only within 3 s.
        val activated = activation.take()
        val userMade = pendingUserNav || activated
        pendingUserNav = false
        history.visited(url, index, userMade)
    }

    /**
     * The try is done only when an https page on one of its hosts shows. A late callback for the previous http page
     * says nothing about the try and must leave it (and its timer) alone.
     */
    private fun endTryIfCommitted(url: String?) {
        val up = upgrade ?: return
        if (url != null && url.startsWith("https://", ignoreCase = true) && up.owns(url)) cancelUpgrade()
    }

    /** Cancels any pending https-first upgrade and its timeout. */
    private fun cancelUpgrade() {
        upgrade = null
        mainHandler.removeCallbacks(upgradeTimeout)
    }

    /**
     * The https try failed (error, certificate, timeout or a redirect loop): load the original http address and, when
     * the device is online, never upgrade that host again this session. An offline failure says nothing about the
     * site, so the host is not remembered. The posted loadUrl does not go through shouldOverrideUrlLoading or
     * startLoad, so this http load is not upgraded a second time and cannot loop.
     */
    private fun fallBackToHttp(failedUrl: String? = null) {
        val up = upgrade ?: return
        cancelUpgrade()
        if (isOnline()) fallbackHostsInUse().add(up.host)
        // The failed https page (the first try or a redirect hop) must not be a Back stop, and the http load is still
        // the user's request.
        for (u in setOfNotNull(up.httpsUrl, up.lastHttps, failedUrl)) {
            history.skipIfUrl(u)
            failedHttpsPending.add(HttpsFirst.historyKey(u))
        }
        fallbackHttpPending = HttpsFirst.historyKey(up.httpUrl)
        failedTryKey = HttpsFirst.historyKey(failedUrl ?: up.lastHttps)
        pendingUserNav = true
        postNavigation(up.httpUrl) {
            // The https try used the first-load Referer up; the http address is the same request, so it carries it too
            // (referrerFor still drops it for any other address and never sends it from https to http).
            referrerSent = false
            loadMain(up.httpUrl)
        }
    }

    /** Starts the clock for the https try in [upgrade] (none when there is no try). Redirect hops do not restart it. */
    private fun armUpgradeTimeout() {
        mainHandler.removeCallbacks(upgradeTimeout)
        if (upgrade != null) mainHandler.postDelayed(upgradeTimeout, HttpsFirst.TRY_MS)
    }

    private fun onUpgradeTimeout() {
        if (destroyed || upgrade == null) return
        fallBackToHttp()
    }

    /**
     * True when the device has a validated internet connection. ConnectivityManager.getNetworkCapabilities needs
     * ACCESS_NETWORK_STATE, which the manifest declares.
     * https://developer.android.com/reference/android/net/ConnectivityManager#getNetworkCapabilities(android.net.Network)
     */
    private fun isOnline(): Boolean = try {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val caps = cm.getNetworkCapabilities(cm.activeNetwork)
        caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    } catch (_: Exception) {
        true
    }

    /** True when the last tap ended recently on a link that leads to [host]'s site ("*": an image link, address unknown). */
    private fun tappedLinkTo(host: String?): Boolean {
        if (tapAt == 0L || SystemClock.uptimeMillis() - tapAt > PopupRules.TAP_MS) return false
        val hit = webView.hitTestResult
        val linkHost = when (hit.type) {
            WebView.HitTestResult.SRC_ANCHOR_TYPE -> hit.extra?.let { Uri.parse(it).host?.lowercase() }
            WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE -> "*"
            else -> null
        }
        return PopupRules.tapMatchesLink(linkHost, host)
    }

    /** Tap trust for a window or a jump to [host]; counts it so a second one from the same tap is not trusted. */
    private fun trustTap(gesture: Boolean, host: String?, jump: Boolean = false): Boolean {
        // A main-frame jump with a gesture within 1 s of a touch or key press is trusted off-link too.
        val ok = PopupRules.trusted(gesture, RegistrableHost.same(host, currentHost()), tappedLinkTo(host), tapUses) ||
            (jump && NavRules.trustedJump(gesture, tapUses, inputAge()))
        if (gesture) tapUses++
        return ok
    }

    private fun currentHost(): String? = webView.url?.let { Uri.parse(it).host } ?: pageHost

    private fun hostAllowsPopups(host: String?): Boolean = PopupRules.hostListed(host, popupAllowHosts)

    private fun hostBlocksPopups(host: String?): Boolean = PopupRules.hostListed(host, popupBlockHosts)

    /** T4 for the page now showing. [gesture] is the trusted-tap flag (see trustTap). */
    private fun decide(gesture: Boolean, kind: String): String {
        val page = currentHost() ?: pageHost
        return PopupRules.decide(popupPolicy, hostAllowsPopups(page), hostBlocksPopups(page), gesture, kind)
    }

    private fun sourceUrl(): String = webView.url ?: curUrl

    /** onPopupBlocked {url, kind, sourceUrl}: sourceUrl is the page that tried to open the target. */
    private fun emitBlocked(url: String, kind: String, source: String = sourceUrl(), canOpenSiteRedirectOnce: Boolean? = null) {
        val event = mutableMapOf<String, Any?>("url" to url, "kind" to kind, "sourceUrl" to source)
        if (canOpenSiteRedirectOnce != null) event["siteRedirect"] = mapOf("canOpenOnce" to canOpenSiteRedirectOnce)
        onPopupBlocked(event)
    }

    /**
     * [gesture] is the page's own flag for a window (`isUserGesture` of `onCreateWindow`), sent only for a window so the
     * screen can tell a tapped one from a script's; [openerTabId] names this view's tab for the child it may open.
     */
    private fun emitRequest(url: String, kind: String, gesture: Boolean = false, blocked: Boolean = false) {
        val m = linkedMapOf<String, Any?>("url" to url, "kind" to kind, "sourceUrl" to sourceUrl())
        if (kind == "window") {
            m["gesture"] = gesture
            m["blocked"] = blocked
            m["openerTabId"] = tabId
        }
        onPopupRequest(m)
    }

    /** True for a scheme that hands the URL to another app, as opposed to web, magnet and the always-refused ones. */
    private fun isAppScheme(scheme: String?): Boolean =
        scheme != null && scheme != "http" && scheme != "https" && scheme != "about" && scheme != "magnet" &&
            scheme !in DANGEROUS_SCHEMES

    /** A main-frame navigation to another app's scheme. */
    private fun handleAppNavigation(url: String, gesture: Boolean, source: String) {
        when (decide(gesture, "app")) {
            PopupRules.OPEN -> {
                val r = startApp(url)
                // Same as the card's Open: an app that isn't there falls back to the page the link offers.
                val fb = r.second
                if (!r.first && fb != null && mainFrameRefusal(Uri.parse(fb), asked = gesture) == null && !blockAppFallback(fb, source)) {
                    followAllowUrl = fb
                    loadMain(fb)
                }
            }
            PopupRules.ASK -> emitRequest(url, "app")
            else -> emitBlocked(url, "app")
        }
    }

    private fun blockAppFallback(url: String, source: String): Boolean {
        val from = HttpsFirst.hostOf(source)
        val to = HttpsFirst.hostOf(url)
        if (NavRules.allowsRedirect(from, to, redirectBlockHosts, redirectAllowPairs)) return false
        if (!NavRules.blocksRedirect(from, to, redirectBlockHosts, serverRedirect = true) { false }) return false
        stopSiteRedirect(url, "redirect", source, canOpenOnce = true, serverRedirect = false)
        return true
    }

    private fun stopSiteRedirect(url: String, kind: String, source: String, canOpenOnce: Boolean, serverRedirect: Boolean) {
        emitBlocked(url, kind, source, canOpenSiteRedirectOnce = canOpenOnce)
        redirectInFlight = false
        pendingUserNav = false
        vouchCarry = false
        if (serverRedirect) {
            followAllowUrl = null
            stop()
        }
    }

    /** A new window the page asked for. Main thread. */
    private fun handleNewWindow(raw: String, gesture: Boolean) {
        val url = raw.trim()
        if (url.isEmpty() || url.equals("about:blank", ignoreCase = true)) return
        // A new window to a page the lists block is almost always a pop-under ad: refused, tap or not.
        val reason = mainFrameRefusal(Uri.parse(url), asked = false)
        if (reason != null) {
            refuse(url, reason)
            return
        }
        // A tap only opens a window freely when it was on a link to that site (or the site is the page's own), and only
        // the first window of a tap. Overlay taps and a burst of windows from one tap follow the pop-up setting instead.
        if (trustTap(gesture, Uri.parse(url).host)) {
            onNewWindow(mapOf("url" to url, "gesture" to true, "openerTabId" to tabId))
            return
        }
        when (decide(false, "window")) {
            PopupRules.OPEN -> onNewWindow(mapOf("url" to url, "gesture" to false, "openerTabId" to tabId))
            PopupRules.ASK -> emitRequest(url, "window", gesture)
            // A tapped window the policy refuses still reaches the screen: a sign-in tab opens it ("Continue with
            // Google" is a window.open), any other tab counts it as blocked there. Only the screen knows which tab it is.
            else -> if (gesture) emitRequest(url, "window", true, blocked = true) else emitBlocked(url, "window")
        }
    }

    /** Long press on a link or image. Returns true only when it emits, which suppresses the system menu. */
    private fun onLongPressed(w: WebView): Boolean {
        if (destroyed || !active || w !== webView) return false
        val hit = w.hitTestResult
        val extra = hit.extra
        when (hit.type) {
            WebView.HitTestResult.SRC_ANCHOR_TYPE -> {
                if (!isLongPressUrl(extra, allowMagnet = true)) return false
                requestLinkDetails(w, "link", extra, null)
                return true
            }
            WebView.HitTestResult.IMAGE_TYPE -> {
                if (!isLongPressUrl(extra, allowMagnet = false)) return false
                emitLongPress("image", null, extra, null)
                return true
            }
            WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE -> {
                if (!isLongPressUrl(extra, allowMagnet = false)) return false
                requestLinkDetails(w, "imageLink", null, extra)
                return true
            }
            else -> {
                // Usually UNKNOWN_TYPE over a <video>. The listener must answer now, so it answers false (a text
                // selection starts as usual) and asks the page script, which looks at what the finger holds. The page
                // script also cancels its own contextmenu event on a hit, so no system menu opens over the video.
                selectionHold = true
                askMediaHit(w)
                return false
            }
        }
    }

    /**
     * The long press over something the hit test can't name. A video gets its media menu. A picture with no link under
     * the finger lies below an empty box of the page, so it gets the image menu a picture held directly would get.
     */
    private fun askMediaHit(w: WebView) {
        val bare = w.hitTestResult.type == WebView.HitTestResult.UNKNOWN_TYPE
        readMediaHit(w) { payload ->
            if (payload == null) return@readMediaHit
            selectionHold = false
            val picture = HeldPicture.address(payload)
            if (bare && picture != null) emitLongPress("image", null, picture, null)
            else onMediaHit(mapOf("json" to payload))
        }
    }

    /**
     * Calls window.__maglevMediaHit() and gives its maglev-media-hit payload, or null when the page has none. A view that
     * is gone or no longer the current one gets no call at all.
     */
    private fun readMediaHit(w: WebView, then: (String?) -> Unit) {
        w.evaluateJavascript("window.__maglevMediaHit && window.__maglevMediaHit()") { value ->
            if (destroyed || w !== webView) return@evaluateJavascript
            val payload = try {
                // The callback value is a JSON string literal: decode it once to get the payload text.
                val text = JSONTokener(value).nextValue() as? String
                if (text == null || text.length > MAX_MEDIA_HIT_CHARS || JSONObject(text).optString("type") != "maglev-media-hit") null else text
            } catch (_: Throwable) {
                null // Not a payload: nothing to show.
            }
            then(payload)
        }
    }

    private fun isLongPressUrl(u: String?, allowMagnet: Boolean): Boolean {
        if (u.isNullOrBlank()) return false
        val s = Uri.parse(u).scheme?.lowercase()
        return s == "http" || s == "https" || (allowMagnet && s == "magnet")
    }

    /**
     * Asks the WebView for the focused link's url and title (requestFocusNodeHref, "url" key). For a link with no picture
     * in the hit test, also asks the page script for a picture under it (a clear link laid over a picture). Emits once:
     * when the answers are in, or after 400 ms from what has arrived by then.
     */
    private fun requestLinkDetails(w: WebView, kind: String, fallbackUrl: String?, imageUrl: String?) {
        val emitted = AtomicBoolean(false)
        var url: String? = null
        var title: String? = null
        var src: String? = null
        var picture: String? = null
        var waiting = if (kind == "link") 2 else 1
        fun emit() {
            if (!emitted.compareAndSet(false, true) || destroyed) return
            val href = url?.takeIf { isLongPressUrl(it, allowMagnet = true) } ?: fallbackUrl?.takeIf { isLongPressUrl(it, allowMagnet = true) }
            val image = imageUrl ?: src?.takeIf { isLongPressUrl(it, allowMagnet = false) }
            val text = title?.trim()?.takeIf { it.isNotEmpty() }
            when {
                kind == "imageLink" && href == null -> if (image != null) emitLongPress("image", null, image, null)
                kind == "imageLink" -> emitLongPress("imageLink", href, image, text)
                href != null && picture != null -> emitLongPress("imageLink", href, picture, text)
                href != null -> emitLongPress("link", href, null, text)
            }
        }
        fun arrived() {
            if (--waiting == 0) emit()
        }
        val reply = Handler(Looper.getMainLooper()) { m ->
            val data = m.data
            url = data?.getString("url")
            title = data?.getString("title")
            src = data?.getString("src")
            arrived()
            true
        }
        mainHandler.postDelayed({ emit() }, 400L)
        w.requestFocusNodeHref(reply.obtainMessage())
        if (kind == "link") readMediaHit(w) { payload ->
            picture = HeldPicture.address(payload)
            arrived()
        }
    }

    private fun emitLongPress(kind: String, url: String?, imageUrl: String?, text: String?) {
        onLongPress(mapOf("kind" to kind, "url" to url, "imageUrl" to imageUrl, "text" to text))
    }

    // endregion

    // region Clients

    private class PendingAuth(val id: Int, val url: String, val realm: String?, val handler: HttpAuthHandler) {
        /** An answer is on its way, perhaps behind Maglev's own unlock. */
        @Volatile var answering = false
    }

    var httpAuthEnabled = false
    private var authId = 0
    private var pendingAuth: PendingAuth? = null

    private fun finishHttpAuth(url: String?, accepted: Boolean) = httpAuth.settle(url, accepted, mainRequestUrl)

    /** [jump]: the page goes elsewhere by itself, perhaps before WebView's callbacks said that it had committed. */
    private fun cancelHttpAuth(jump: Boolean = false) {
        httpAuth.dropped()
        if (jump) {
            val giveUp = httpAuth.jumped()
            mainHandler.post { giveUp() }
        } else {
            finishHttpAuth(null, false)
        }
        val request = pendingAuth ?: return
        pendingAuth = null
        request.handler.cancel()
        if (!destroyed) onHttpAuth(mapOf("id" to request.id, "cancelled" to true))
    }

    /** The site's own 401 page has replaced the page that was running, so the same address can ask now. */
    private fun askAgain(retry: HttpAuthTurn.Retry?) {
        if (retry == null) return
        val view = webView
        val generation = pageCallbacks.generation
        mainHandler.post {
            if (!currentView(view) || !active || generation != pageCallbacks.generation) return@post
            // Still the person's own navigation: a file behind the sign-in counts as asked for.
            pendingUserNav = retry.userMade
            loadMain(retry.url, typed = retry.typed)
            // The 401 page can still report itself visible. From here on it is not the page being loaded.
            httpAuth.requested()
        }
    }

    /** What the person typed in the box, or a null [username] to close it. [save]: keep it once the site let them in. */
    fun answerHttpAuth(id: Int, username: String?, password: String, save: Boolean, promise: Promise) {
        if (username == null) {
            pendingAuth?.takeIf { it.id == id }?.let { refuseAuth(it) }
            promise.resolve(mapOf("ok" to true, "accepted" to false, "saved" to null))
            return
        }
        val keep = save && !privateMode
        answerAuth(id, promise) { request ->
            val ticket = if (keep) expectSignIn(request.url, request.realm, username, Secret(password)) else null
            signInAnswered(ticket, sendAuth(request, username, password))
        }
    }

    /** A saved sign-in. Its password goes from the store to the site and never to JavaScript. */
    fun answerHttpAuthSaved(id: Int, entryId: String, promise: Promise) = answerAuth(id, promise) { request ->
        val signIn = openForSignIn(entryId, request.url, request.realm)
        val accepted = sendAuth(request, signIn.username, signIn.password.text())
        // The store keeps the date of it, and a private tab leaves none.
        if (accepted && !privateMode) signInWorked(signIn)
        mapOf("accepted" to accepted)
    }

    // View commands and HttpAuthHandler both run on the UI thread. A late reply must never
    // consume another challenge, even on the same host after switching tabs.
    private fun answerAuth(id: Int, promise: Promise, block: suspend PasswordDesk.(PendingAuth) -> Map<String, Any?>) {
        val request = pendingAuth?.takeIf { it.id == id && !it.answering }
        if (request == null || destroyed || !active || !HttpAuthRules.sameAddress(request.url, mainRequestUrl)) {
            request?.let { refuseAuth(it) }
            promise.resolve(mapOf("ok" to true, "accepted" to false, "saved" to null))
            return
        }
        request.answering = true
        EngineHost.ioScope.launch {
            // When the unlock was closed nothing went out: the request stays, and so does the box.
            val reply = passwordReply(context) { block(request) }
            request.answering = false
            promise.resolve(reply)
        }
    }

    private fun refuseAuth(request: PendingAuth) {
        pendingAuth = null
        request.handler.cancel()
    }

    /**
     * True once the site let the person in. The unlock took a while, so this looks again whether the request is still
     * open. Not at [active]: the unlock of Android 10 and older is a screen of its own, and Maglev was away behind it.
     * A tab change ends the request itself.
     */
    private suspend fun sendAuth(request: PendingAuth, username: String, password: String): Boolean = withContext(Dispatchers.Main) {
        if (destroyed || pendingAuth !== request) return@withContext false
        if (!HttpAuthRules.sameAddress(request.url, mainRequestUrl)) {
            refuseAuth(request)
            return@withContext false
        }
        pendingAuth = null
        // proceed() only submits the credentials. A second challenge must leave any saved entry intact, so the answer
        // waits for the matching response.
        val accepted = CompletableDeferred<Boolean>()
        httpAuth.submit(request.url) { accepted.complete(it && !destroyed) }
        request.handler.proceed(username, password)
        accepted.await()
    }

    /** Some redirects commit without another page start. Keep scanner ownership on the visible page. */
    private fun acceptDocument(view: WebView, url: String?): Boolean {
        // History may already name the redirect before the document commits.
        if (!pageCallbacks.confirmRedirect(url, view.url, view.originalUrl)) return pageCallbacks.owns(url)
        pageState = pageState.shows(url?.let { Uri.parse(it).host?.lowercase() }, url)
        siteCookies.shows(url)
        siteCookies.started()
        navigationUrl = url
        return true
    }

    /** The page a question of a frame or a request that isn't the page's own is judged by. Any thread. */
    private fun askingPage(): PageState {
        val page = pageState
        val url = mainRequestUrl ?: return page
        return page.whileLoading(Uri.parse(url).host?.lowercase(), url)
    }

    /** Where a main-frame load is going: the last address requested or redirected to, and the last one Maglev asked for. */
    private fun loadingHosts(): List<String> =
        listOfNotNull(mainRequestUrl, navigationUrl).mapNotNull { Uri.parse(FoundClassifier.navigationAddress(it)).host?.lowercase() }

    private fun currentView(view: WebView) = view === requestView && !destroyed && !pageForgotten

    private fun browserClient() = object : WebViewClient() {
        override fun onReceivedHttpAuthRequest(view: WebView, handler: HttpAuthHandler, host: String, realm: String?) {
            // Android supplies a host and realm, but no URL. Only handle the current top-level
            // navigation, never a different site's challenge inside a page or a hidden tab.
            val url = mainRequestUrl
            val uri = url?.let { Uri.parse(it) }
            val scheme = uri?.scheme?.lowercase()
            val site = uri?.host?.lowercase()
            if (!httpAuthEnabled || !currentView(view) || !active || view !== webView || pendingAuth != null ||
                url == null || site.isNullOrEmpty() || !site.equals(host, ignoreCase = true) ||
                (scheme != "https" && scheme != "http") || uri.userInfo != null) {
                handler.cancel()
                return
            }
            // A page of another origin may be the one asking, and a saved password would go to it. Chrome also lets the
            // site's 401 page replace the old page before it asks.
            if (!httpAuth.ask(url, if (mainRequestGet) HttpAuthTurn.Retry(url, typedLoad, pendingUserNav) else null)) {
                handler.cancel()
                return
            }
            // The server answered over https. The clock of the https try would load the http address while the person types.
            endTryIfCommitted(url)
            finishHttpAuth(null, false)
            val request = PendingAuth(++authId, url, realm, handler)
            pendingAuth = request
            onHttpAuth(mapOf(
                "id" to request.id, "origin" to HttpAuthRules.originOf(url), "realm" to realm.orEmpty(),
                "privateMode" to privateMode, "reuse" to handler.useHttpAuthUsernamePassword(),
                "inCharge" to whoIsInCharge().id,
            ))
        }

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val uri = request.url ?: return null
            val scheme = uri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https") return null
            val host = uri.host
            val url = uri.toString()
            // Snapshot before filtering, which can outlive the document even for a main request.
            val pageNonce: String
            val navigation: MainRequests.Navigation?
            val visit: PageCallbacks.FilterVisit?
            val approvedReload: Boolean
            val historyOwner: Any
            val at = System.currentTimeMillis()
            synchronized(tracker) {
                if (!currentView(view)) return null
                if (request.isForMainFrame) earlyRequests.asked(url, at)
                pageNonce = nonce
                navigation = mainRequests.current
                visit = if (request.isForMainFrame) pageCallbacks.captureFilter(url) else null
                approvedReload = visit != null && request.method == "GET" &&
                    mainRequests.consumeReload(navigation, url)
                historyOwner = historyMode.owner
            }
            val snap = if (visit != null) pageState else askingPage()
            val pageHost = snap.host
            if (visit != null) {
                historyMode.request(url, request.method, historyOwner)
                mainRequestUrl = url
                mainRequestGet = request.method.equals("GET", ignoreCase = true)
                httpAuth.requested()
                if (blockingOn(host, snap.exemptSite)) {
                    // A page waits (at most one budget, silently) for an engine built from the lists on now, so it never
                    // loads unblocked. If even the APK's lists can't build, it shows "Blocking couldn't start".
                    if (!FilterStore.awaitPage(context)) {
                        archiveHandoff.reject(navigation, url)
                        postBlockedPage(view, visit, url, request.isRedirect, "couldntStart", null,
                            form = request.method.equals("POST", ignoreCase = true))
                        return blankPage()
                    }
                    // A POST is let through: answering it here would drop its body.
                    if ((request.method ?: "GET").equals("GET", ignoreCase = true)) {
                        if (!approvedReload && FilterStore.check(url, url, "document", "GET") == 1) {
                            archiveHandoff.reject(navigation, url)
                            postBlockedPage(view, visit, url, request.isRedirect, "list", FilterStore.listFor(host))
                            return blankPage()
                        }
                    }
                    // Give the cache the document's network round trip before the first subresource.
                    CnameUncloak.prefetch(host)
                }
            } else {
                val page = pageHost
                val source = snap.docUrl ?: page?.let { "https://$it/" } ?: url
                val frame = frameSource(request.requestHeaders, page)
                val blocked = blockedAnswer(url, host, page, source, request.requestHeaders, request.method ?: "GET", blockingOn(page, snap.exemptSite), frame, privateTab = snap.privatePage)
                if (blocked != null) {
                    blockedPage.incrementAndGet()
                    blockedTotal.incrementAndGet()
                    noteBlockedHost(host)
                    scheduleFlush()
                    return blocked
                }
            }
            synchronized(tracker) {
                if (!currentView(view)) return null
                val accepted = if (request.isForMainFrame) {
                    mainRequests.filtered(navigation, url, request.requestHeaders, pageNonce == nonce, loadFailed)
                } else pageNonce == nonce && !loadFailed
                if (!request.isForMainFrame && (!accepted || earlyRequests.pending)) {
                    val hit = EarlyRequests.Hit(url, request.requestHeaders.orEmpty(), request.method ?: "GET",
                        requestsSeen.incrementAndGet(), at, pageNonce.takeIf { accepted })
                    earlyRequests.hold(hit)?.let { noteEarly(listOf(it)) }
                }
                // The frame script can't see how the page asked. A second request without what was sent is never made.
                if (repeatsPost(url, request.requestHeaders)) return refusedLook()
                if (accepted) posted.note(request.method, url)
                if (accepted) {
                    if (navigation != null && request.isForMainFrame && request.method == "GET") {
                        val headers = request.requestHeaders.orEmpty()
                        if (archiveHandoff.allowed(navigation, url,
                            headers.entries.firstOrNull { it.key.equals("Referer", true) }?.value,
                            headers.entries.firstOrNull { it.key.equals("User-Agent", true) }?.value)) {
                            // History can settle before this filter finishes or after the history callback.
                            mainHandler.post {
                                if (currentView(view) && synchronized(tracker) { mainRequests.current === navigation }) {
                                    view.url?.let { offerInterruptedDownload(view, it) }
                                    traceHandoff(HandoffStage.FILTERED)
                                }
                            }
                        }
                    }
                    noteNetwork(url, request.requestHeaders, mainFrame = request.isForMainFrame, method = request.method)
                }
            }
            return null
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!currentView(view)) return true
            val uri = request.url ?: return true
            val scheme = uri.scheme?.lowercase()
            if (scheme == "magnet") {
                if (request.isForMainFrame && request.isRedirect) siteCookies.refused()
                if (request.hasGesture()) onMagnet(mapOf("uri" to uri.toString())) else refuse(uri.toString(), "scheme")
                return true
            }
            if (!request.isForMainFrame) {
                // Sub-frames: only web pages load; anything else is refused, but never reported as a refusal of the page.
                return scheme != "http" && scheme != "https" && uri.toString() != "about:blank"
            }
            if (!request.isRedirect || !httpAuth.carry(uri.toString())) cancelHttpAuth(jump = !request.isRedirect)
            archiveHandoff.clear()
            redirectInFlight = request.isRedirect
            redirectTarget = if (request.isRedirect) uri.toString() else null
            // A server redirect never reaches shouldInterceptRequest, so the page's current address is taken here too:
            // a certificate error on the redirect's target must still show the refusal.
            mainRequestUrl = uri.toString()
            if (request.isRedirect && typedLoad) typedUrls += typedKey(uri.toString())
            // The http address answered with a redirect, perhaps to the https page that failed before: that one is a new load.
            if (request.isRedirect) failedTryKey = null
            // A link the user tapped (or a navigation with a gesture) is theirs; a script's jump is not.
            if (!request.isRedirect) {
                clearTypedLoad()
                pendingUserNav = request.hasGesture() || (recentTap() && entryTapUses++ == 0)
                if (pendingUserNav) vouchCarry = true // the new document inherits the tap vouch
            }
            val source by lazy(LazyThreadSafetyMode.NONE) {
                if (request.isRedirect) navigationUrl ?: sourceUrl() else docUrl ?: sourceUrl()
            }
            // One decision covers the site rule and the normal pop-up check. Server hops never spend a tap.
            val trustedTap by lazy(LazyThreadSafetyMode.NONE) { trustTap(request.hasGesture(), uri.host, jump = true) }
            if (isAppScheme(scheme)) {
                // An app link has no host to match a tapped link against, so a request Android marks as the user's own
                // gesture is the tap, the same rule the pop-up policy uses for app hand-offs.
                if (NavRules.blocksAppRedirect(HttpsFirst.hostOf(source), redirectBlockHosts, request.isRedirect) { request.hasGesture() }) {
                    stopSiteRedirect(uri.toString(), "app", source, canOpenOnce = false, serverRedirect = request.isRedirect)
                } else {
                    redirectInFlight = false
                    if (request.isRedirect) siteCookies.refused()
                    handleAppNavigation(uri.toString(), request.hasGesture(), source)
                }
                return true
            }
            val reason = mainFrameRefusal(uri, asked = pendingUserNav && !request.isRedirect)
            if (reason != null) {
                redirectInFlight = false
                if (request.isRedirect) siteCookies.refused()
                refuse(uri.toString(), reason)
                return true
            }
            val allowedOnce = followAllowUrl != null && followAllowUrl == uri.toString()
            var siteAllowsRedirect = false
            if ((!allowedOnce || request.isRedirect) && (scheme == "http" || scheme == "https") &&
                redirectBlockHosts.isNotEmpty()
            ) {
                val from = HttpsFirst.hostOf(source)
                val to = HttpsFirst.hostOf(uri.toString())
                siteAllowsRedirect = NavRules.allowsRedirect(from, to, redirectBlockHosts, redirectAllowPairs)
                if (!siteAllowsRedirect && NavRules.blocksRedirect(
                        from, to, redirectBlockHosts, request.isRedirect,
                    ) { trustedTap }
                ) {
                    stopSiteRedirect(uri.toString(), "redirect", source, request.method == "GET", request.isRedirect)
                    return true
                }
            }
            if (allowedOnce) followAllowUrl = null
            // The usual pop-up policy holds untapped cross-site jumps after the document has loaded.
            val held = !allowedOnce && !siteAllowsRedirect && scheme != "about" && !request.isRedirect && loadedOnce &&
                !RegistrableHost.same(uri.host, currentHost()) && !trustedTap
            if (held) {
                when (decide(false, "redirect")) {
                    PopupRules.OPEN -> {
                        // The page goes elsewhere, so a pending https try is replaced and its timer must not fire.
                        cancelUpgrade()
                        expectMain(uri.toString())
                        return false
                    }
                    PopupRules.ASK -> emitRequest(uri.toString(), "redirect")
                    else -> emitBlocked(uri.toString(), "redirect")
                }
                redirectInFlight = false
                return true
            }
            // Like Chrome's HTTPS-Upgrades: a redirect hop stays inside the pending try; any other new navigation replaces it.
            val pending = upgrade
            val rawUrl = uri.toString()
            // `$removeparam`: a GET navigation to a page with blocking on loads the address without the tracking parameters.
            // Only the main frame: a WebView can't send a subresource anywhere else. Nothing waits here, this is the UI thread.
            val rewritten = if ((scheme == "http" || scheme == "https") && (request.method ?: "GET").equals("GET", ignoreCase = true) && blockingOn(uri.host)) {
                val url = rawUrl
                val clean = FilterStore.rewriteUrl(url, url)
                clean
            } else {
                null
            }
            val url = rewritten ?: rawUrl
            if (scheme == "http") {
                if (request.isRedirect && pending != null) {
                    if (pending.hosts.any { HttpsFirst.isLoop(it, url) } || url in pending.seen) {
                        // https sent us back to http, or the same http address came round again: give up on https.
                        fallBackToHttp()
                        return true
                    }
                    val https = httpsTryFor(url, request.method ?: "GET")
                    val host = HttpsFirst.hostOf(https)
                    if (https != null && host != null) {
                        // The hop joins the same try; its timer keeps running and a fallback still loads the original address.
                        pending.seen.add(url)
                        pending.hosts.add(HttpsFirst.bareHost(host))
                        pending.lastHttps = https
                        redirectInFlight = false
                        // The upgraded address is what loads, so a failure there still belongs to the redirect.
                        redirectTarget = https
                        postNavigation(https) { loadMain(https, typed = false) }
                        return true
                    }
                    // A hop that can't be upgraded (excluded host) loads as http; the try ends because the page went elsewhere.
                    cancelUpgrade()
                    if (rewritten != null) {
                        redirectInFlight = false
                        redirectTarget = rewritten
                        postNavigation(rewritten) { loadMain(rewritten, typed = false) }
                        return true
                    }
                    expectMain(url)
                    return false
                }
                // Only GET is ever upgraded. A new http navigation starts its own try and replaces any pending one.
                val https = httpsTryFor(url, request.method ?: "GET")
                val host = HttpsFirst.hostOf(https)
                if (https != null && host != null) {
                    upgrade = HttpsTry(host, https, url)
                    armUpgradeTimeout()
                    redirectInFlight = false
                    if (request.isRedirect) redirectTarget = https
                    postNavigation(https) { loadMain(https, typed = false) }
                    return true
                }
            }
            if (pending != null) {
                // An https hop inside the try keeps it (its failure or commit is recognised); anything else replaces it.
                if (request.isRedirect && scheme == "https") HttpsFirst.hostOf(url)?.let { pending.hosts.add(HttpsFirst.bareHost(it)) }
                else cancelUpgrade()
            }
            if (rewritten != null) {
                val clean = rewritten
                redirectInFlight = false
                // The cleaned address is what loads, so a failure there still belongs to the redirect.
                if (request.isRedirect) redirectTarget = clean
                postNavigation(clean) { loadMain(clean, typed = false) }
                return true
            }
            if (request.hasGesture()) historyMode.begin()
            expectMain(url)
            if (active && loadedOnce && pageCommitted && !loadFailed && !request.isRedirect &&
                request.method == "GET" && request.hasGesture() && recentTap() && dlTapUses == 0 &&
                ArchiveHandoff.fileName(url) != null && !LocalHost.isLanHost(uri.host) &&
                RegistrableHost.sameSite(uri.host, currentHost()) && trustedTap) {
                val history = view.copyBackForwardList()
                val shown = view.url
                if (shown != null && history.currentIndex > 0 && history.currentItem?.url == shown &&
                    history.getItemAtIndex(history.currentIndex - 1)?.url == shown) {
                    synchronized(tracker) {
                        mainRequests.current?.let {
                            pageCallbacks.armArchive(shown, history.currentIndex)
                            archiveHandoff.arm(it, url.substringBefore('#'), shown, history.currentIndex, SystemClock.uptimeMillis())
                            traceHandoff(HandoffStage.ARMED)
                        }
                    }
                }
            }
            return false
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            // Every sub-resource the lists block fails on purpose (ERR_FAILED) and lands here: it is never a page failure.
            if (!request.isForMainFrame) return
            if (!currentView(view)) return
            val failed = request.url?.toString()
            thumbnail.discard()
            siteCookies.ended(failed, view.url)
            if (failed != null) {
                val owner = synchronized(tracker) { mainRequests.current }
                // Some WebViews report the cancelled navigation. The history callback still has to prove dismissal.
                if (!request.isRedirect && active && pageCommitted && !loadFailed &&
                    error.errorCode == WebViewClient.ERROR_UNKNOWN && error.description.toString() == "net::ERR_ABORTED" &&
                    archiveHandoff.preserveAbort(owner, failed, SystemClock.uptimeMillis())) {
                    traceHandoff(HandoffStage.ABORT_PENDING)
                    val deadline = archiveHandoff.abortDeadline(owner, failed) ?: return
                    val epoch = docEpoch
                    mainHandler.postAtTime({
                        val current = synchronized(tracker) { mainRequests.current }
                        if (currentView(view) && active && pageCommitted && !loadFailed && epoch == docEpoch &&
                            archiveHandoff.expireAbort(deadline, current, SystemClock.uptimeMillis())) {
                            traceHandoff(HandoffStage.ABORT_EXPIRED)
                            onPageNote(mapOf("note" to "archiveStopped"))
                        }
                    }, deadline.at)
                    return
                }
                archiveHandoff.reject(owner, failed)
            }
            // Before the check below: a script's jump may already have named the next address.
            if (failed != null) finishHttpAuth(failed, false)
            if (!pageCallbacks.owns(failed) && !pageCallbacks.matchesRedirect(failed, view.url, view.originalUrl, request.isRedirect)) return
            httpAuth.ended(failed, mainRequestUrl)
            if (failed == null) finishHttpAuth(null, false)
            passwordPage.failed()
            val lookup = error.errorCode == WebViewClient.ERROR_HOST_LOOKUP
            val pending = upgrade
            val viaRedirect = lookup && failed != null && (request.isRedirect || redirectTarget?.substringBefore('#') == failed.substringBefore('#'))
            if (pending != null && pending.owns(failed)) {
                // Like Chrome, any main-frame failure of the try falls back, whatever the error code (an empty reply
                // arrives as ERROR_UNKNOWN). An http error status never gets here: the server answered.
                // A name that doesn't exist on a redirect hop is the site's mistake: http can't fix it.
                // isUpgradeFailure treats a www twin as the same host, so a redirect to a missing twin is told apart here.
                if (!lookup || (!viaRedirect && HttpsFirst.isUpgradeFailure(pending.host, failed))) {
                    fallBackToHttp(failed)
                    return
                }
                cancelUpgrade()
            }
            // The page WebView draws for a failed load is raw ("net::ERR_..."), so the screen puts its own over it.
            // A missing host is not a security problem; the page just says so in plain words.
            if (failed == null || error.errorCode == WebViewClient.ERROR_UNSUPPORTED_SCHEME) return
            // A certificate failure has its own refusal (onReceivedSslError, the security banner), and Safe Browsing
            // has its own warning: this page is for network trouble only. Deliberate list blocks never get here,
            // since the blocked page is answered with a blank 200 page, not an error.
            // -16 is WebViewClient.ERROR_UNSAFE_RESOURCE (API 26, minSdk is 24). It is compared by value so lint (NewApi,
            // InlinedApi) does not flag a constant older Android lacks; the compiler copied the number in anyway, so the
            // behaviour is the same on every version.
            if (error.errorCode == WebViewClient.ERROR_FAILED_SSL_HANDSHAKE || error.errorCode == -16) return
            val kind = when {
                lookup && isOffline() -> "offline"
                lookup -> HttpsFirst.notFoundReason(viaRedirect)
                error.errorCode == WebViewClient.ERROR_TIMEOUT -> "timeout"
                error.errorCode == WebViewClient.ERROR_CONNECT || error.errorCode == WebViewClient.ERROR_IO ->
                    if (isOffline()) "offline" else "refused"
                else -> "other"
            }
            archiveHandoff.clear()
            saving?.pageGone()
            // The page that failed has no files. The last page can keep reporting until something replaces it (its
            // scan, its own requests), so what it found is forgotten and nothing more is taken until the next load.
            synchronized(tracker) {
                newNonce()
                tracker.clear()
                carried.clear()
                recentHeaders.clear()
                posted.clear()
                earlyRequests.clear()
                mainRequests.expect(null)
                loadFailed = true
                // The bar must end on an error: nothing more arrives for a load that never got a page.
                loading = false
                progress = 100
            }
            synchronized(sniffed) { sniffed.clear() }
            mainHandler.removeCallbacks(scanRunnable)
            scanAfterLoad = false
            navigationPending = false
            applyViewport(webView)
            onLoadError(mapOf("url" to failed, "kind" to kind))
            emitPage()
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            if (!currentView(view)) return
            httpAuth.started(url)
            thumbnail.discard()
            passwordPageStarted(view)
            passwordPage.started(pagePasswords.inCharge == InCharge.MAGLEV, privateMode)
            // A start that is late still says which page is in the tab.
            siteCookies.shows(url)
            if (!pageCallbacks.start(url)) return
            documentMode = desktopMode
            traversalMode = null
            siteCookies.started()
            if (!HttpAuthRules.sameAddress(pendingAuth?.url, url) && !httpAuth.expects(url)) cancelHttpAuth()
            archiveHandoff.clear()
            queuedTraversal = null
            val pageHost = url?.let { Uri.parse(it).host?.lowercase() }
            iconWidth = 0
            iconGeneration = SiteIcons.generation
            if (url != null) mainRequestUrl = url
            // The address WebView itself reports for the typed load (after its own rewriting and any redirects) is the typed
            // file's too; older WebViews report this page start even for a load that turns into a download.
            if (typedLoad && url != null) typedUrls += typedKey(url)
            // A print screen still open for the last page must not save this one under its name.
            saving?.pageGone()
            crashedUrl = null
            // A new load ends the last refusal; its own certificate error, if any, comes after this.
            sslRefusedUrl = null
            val freshLoad = !redirectInFlight
            if (url == null || HttpsFirst.historyKey(url) != failedTryKey) failedTryKey = null
            pageCommitted = false
            documentSession = if (privateMode) privateSession else null
            historyChanged = false
            // Redirect destinations can skip interception. Requests already in flight are coalesced.
            if (blockingOn(pageHost)) CnameUncloak.prefetch(pageHost)
            // Where the WebView outlives private browsing, its private pages end here.
            if (privateDocument && !privateMode) cosmetic.dropPrivate()
            // "Reload without blocking" lasts one visit: another site ends it.
            pageState = pageState.starts(pageHost, url, privateMode)
            // The new document can have made itself known already. Then only its own frames are in here.
            val ahead = documentAhead()
            if (!ahead) {
                frameScanners.clear()
                sniffers.clear()
            }
            enableSiteIconsIfAllowed()
            // A new top-level load starts a new document; a server redirect hop continues the current load.
            if (!redirectInFlight) loadedOnce = false
            if (!redirectInFlight) {
                navigationUrl = url
                // The old document's blobs are gone with it; a copy in flight can't finish.
                fileJobs.abortAll()
                docEpoch++
                // A navigation the tap started carries the vouch to the new document.
                if (vouchCarry) vouchEpoch = docEpoch
                vouchCarry = false
            }
            redirectInFlight = false
            followAllowUrl = null
            mainHandler.removeCallbacks(scanRunnable)
            scanAfterLoad = false
            titleStale = true
            resetPageState(url, freshLoad)
            loading = true
            progress = 0
            emitPage()
            // After emitPage: a row carries the address of the page it was found on.
            synchronized(tracker) {
                val own = earlyRequests.started(url, nonce)
                if (prBuild && !fromPrivate()) Log.i("MaglevMedia", "page start ahead=$ahead early=${own.size}")
                noteEarly(own)
            }
            // evaluateJavascript can still run in the outgoing DOM. Keep the fresh scan nonce until commit.
            injectPageTools(view)
        }

        override fun onPageCommitVisible(view: WebView, url: String?) {
            if (!currentView(view)) return
            if (!acceptDocument(view, url)) return
            val current = view !== webView || httpAuth.shown(url, mainRequestUrl, !loadFailed && sslRefusedUrl == null)
            archiveHandoff.clear()
            // The error page WebView draws can commit too, but loadFailed is already set by then.
            if (!loadFailed) pageCommitted = true
            if (!loadFailed) pageCallbacks.commit()
            // A load that shows a page is no longer a typed file: its later downloads carry the page as Referer.
            // A load that turns into a download never shows a page (older WebViews still report a page start for it).
            // Only the typed load's own commit counts: an earlier page or an error page committing late must not clear it.
            if (current && (url == null || typedKey(url) in typedUrls)) clearTypedLoad()
            endTryIfCommitted(url)
            injectScripts(view)
            emitPage()
            if (pageCommitted) bindFrameScanners()
            bindSniffers()
        }

        override fun onPageFinished(view: WebView, url: String?) {
            if (!currentView(view)) return
            if (!acceptDocument(view, url)) return
            if (!loadFailed) pageCallbacks.commit()
            navigationPending = false
            // A navigation that was cancelled finishes too, with no page start before it.
            siteCookies.ended(url, view.url)
            val retry = httpAuth.finished(url, mainRequestUrl)
            titleStale = false
            loading = false
            progress = 100
            loadedOnce = true
            FilterStore.pageFinished(adBlock)
            if (referrerSent) firstReferrer = null
            endTryIfCommitted(url)
            if (!firstLoadDone) {
                firstLoadDone = true
                if (!active && pausePending) pauseNow()
            }
            injectScripts(view)
            if (!loadFailed) finishHistoryMode(view, url)
            bindSniffers()
            traceFileHook(view)
            if (scanAfterLoad) {
                scanAfterLoad = false
                scan()
            }
            emitPage()
            // An open tab list may hold the page as it was halfway through loading.
            thumbnail.loaded()
            requestThumbnail()
            askAgain(retry)
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
            val retry = if (currentView(view)) httpAuth.committed(url, mainRequestUrl, !HttpAuthRules.sameAddress(sslRefusedUrl, url)) else null
            updateVisitedHistory(view, url, isReload)
            // The attachment request may own the navigation slot even though the old document stayed visible.
            if (currentView(view) && !isReload && url != null) offerInterruptedDownload(view, url)
            askAgain(retry)
        }

        private fun updateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
            if (!currentView(view)) return
            if (!pageCallbacks.history(url, view.url)) return
            // Back/Forward within a document can commit without page start or finish.
            // A different URL may still be waiting to start. Loading and progress guard active loads.
            if (!isReload && matchesNavigation(url)) settleTraversal(view)
            if (url != null && !isReload) recordHistory(url)
            val prevState = pageState
            val nextHost = url?.let { Uri.parse(it).host?.lowercase() } ?: prevState.host
            if (url != null) siteCookies.shows(url)
            // A redirect or the load committing can change the host while the tally is still empty; keep the label current.
            // A tab's last page is never logged: the tally is written only when the next page starts.
            if (loading) tallyHost = nextHost
            // PushState/replaceState to another document URL never fires onPageStarted. Treat it as a new
            // document. A fragment-only change, a reload, or a URL we have already seen does nothing here.
            val prev = prevState.docUrl
            // Before first paint both redirects and early history changes can arrive. A frame without
            // its own route boundary cannot safely attribute buffered requests to the final address.
            val changedRoute = !isReload && url != null && prev != null && !sameDocument(prev, url)
            if (changedRoute) {
                thumbnail.discard()
                archiveHandoff.clear()
                historyChanged = true
            }
            if (loading && !pageCommitted && url != null) {
                pageState = prevState.shows(nextHost, url)
                emitPage()
                return
            }
            if (changedRoute) {
                pageState = prevState.shows(nextHost, url)
                mainHandler.removeCallbacks(scanRunnable)
                resetPageState(movedTo = url)
                emitPage()
                if (pageCommitted) bindFrameScanners()
                bindSniffers()
                mainHandler.postDelayed(scanRunnable, 600L)
                return
            }
            val nextDoc = if (!isReload && url != null && prev == null) url else prevState.docUrl
            pageState = prevState.shows(nextHost, nextDoc)
            emitPage()
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
            if (!request.isForMainFrame) return
            if (!currentView(view)) return
            finishHttpAuth(request.url.toString(), false)
            archiveHandoff.reject(synchronized(tracker) { mainRequests.current }, request.url.toString())
            passwordPage.failed()
            if (errorResponse.statusCode == 401 && httpAuth.answered401(request.url.toString())) endTryIfCommitted(request.url.toString())
        }

        @android.annotation.TargetApi(27)
        override fun onSafeBrowsingHit(view: WebView, request: WebResourceRequest, threatType: Int, callback: android.webkit.SafeBrowsingResponse) {
            if (currentView(view) && request.isForMainFrame) {
                archiveHandoff.reject(synchronized(tracker) { mainRequests.current }, request.url.toString())
            }
            super.onSafeBrowsingHit(view, request, threatType, callback)
        }

        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            if (!currentView(view)) return
            archiveHandoff.reject(synchronized(tracker) { mainRequests.current }, error.url)
            thumbnail.discard()
            if (!pageCallbacks.owns(error.url)) return
            // A certificate problem on the https try is not shown as a refusal; the http address loads instead.
            if (upgrade?.owns(error.url) == true) {
                fallBackToHttp(error.url)
                return
            }
            // Only the page WebView is loading counts. A certificate problem on an image, script or frame inside a page
            // (an ad host that is let through, say) fails that one load and says nothing about the page or its lock.
            val failed = error.url ?: return
            if (failed.substringBefore('#') != mainRequestUrl?.substringBefore('#')) return
            finishHttpAuth(null, false)
            sslRefusedUrl = failed
            passwordPage.failed()
            emitPage()
            refuse(failed, "ssl")
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            mainHandler.post { recreateAfterCrash(view) }
            return true
        }
    }

    private fun chromeClient() = object : WebChromeClient() {
        // Pull request builds only: a page's own script errors go to logcat under the file tag, so a download button whose
        // script throws before it makes a link shows up as that error instead of as silence. Never from a private page.
        override fun onConsoleMessage(m: ConsoleMessage): Boolean {
            if (prBuild && !fromPrivate() && m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                val msg = m.message().orEmpty()
                val tag = if (ConsoleText.isPolicy(msg)) FILTERS_TAG else FILE_TAG
                Log.i(tag, "page error: ${ConsoleText.withoutQueries(msg)} (line ${m.lineNumber()})")
            }
            // Always handled: on false WebView writes the message to the log by itself, in every build, with the page's
            // address and its query. "Export debug log" reads that log.
            return true
        }

        override fun onProgressChanged(view: WebView, newProgress: Int) {
            if (destroyed) return
            progress = newProgress
            loading = newProgress < 100
            emitPage()
        }

        override fun onReceivedTitle(view: WebView, title: String?) {
            if (destroyed) return
            titleStale = false
            emitPage()
        }

        override fun onReceivedIcon(view: WebView, icon: Bitmap?) {
            // Nothing from a private tab is kept, not even in memory.
            if (!showSiteIcons || destroyed || privateMode || privateDocument || icon == null) return
            // The browser enables inspection only on ordinary pages. Sign-in tabs can use a normal profile.
            if (!mediaInspection || view !== webView || pageForgotten || loadFailed) return
            // A page can offer several icons, in any order: the largest one wins.
            if (icon.width < iconWidth) return
            val page = view.copyBackForwardList().currentItem?.url ?: return
            if (Uri.parse(page).host?.lowercase() != pageHost) return
            iconWidth = icon.width
            SiteIcons.offer(context, page, icon, iconGeneration)
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            showFullscreen(view, callback)
        }

        override fun onHideCustomView() {
            exitFullscreen()
        }

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            val transport = resultMsg.obj as? WebView.WebViewTransport ?: return false
            if (destroyed) return false
            // At most MAX_CAPTURES at once. Returning false without sending resultMsg is valid
            // (WebChromeClient.onCreateWindow: "Otherwise, return false"; window.open then returns null).
            if (captures.size >= MAX_CAPTURES) {
                // The address is not known yet, so this only counts the blocked pop-up.
                emitBlocked("", "window")
                return false
            }
            val capture = WebView(view.context)
            capture.settings.javaScriptEnabled = false
            captures.add(capture)
            val handled = AtomicBoolean(false)
            fun handle(url: String) {
                if (!handled.compareAndSet(false, true)) return
                mainHandler.post {
                    destroyCapture(capture)
                    if (!destroyed) handleNewWindow(url, isUserGesture)
                }
            }
            // A capture that never reports a target is destroyed after CAPTURE_TIMEOUT_MS.
            mainHandler.postDelayed({
                handled.set(true)
                destroyCapture(capture)
            }, CAPTURE_TIMEOUT_MS)
            capture.webViewClient = object : WebViewClient() {
                // The capture view never loads anything: every request is answered empty.
                override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                    if (r.isForMainFrame) handle(r.url.toString())
                    return noContent()
                }

                override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                    handle(r.url.toString())
                    return true
                }

                override fun onPageStarted(v: WebView, url: String?, favicon: Bitmap?) {
                    if (url != null) handle(url)
                }
            }
            transport.webView = capture
            resultMsg.sendToTarget()
            return true
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            request.deny()
            mainHandler.post { if (!destroyed) refuse(request.origin?.toString() ?: "", "permission") }
        }

        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
            callback.invoke(origin, false, false)
            refuse(origin, "permission")
        }

        // JS dialogs are suppressed: alert, confirm and prompt cancel; leaving a page is allowed.
        override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
            result.cancel()
            return true
        }

        override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
            result.cancel()
            return true
        }

        override fun onJsPrompt(view: WebView, url: String?, message: String?, defaultValue: String?, result: JsPromptResult): Boolean {
            result.cancel()
            return true
        }

        override fun onJsBeforeUnload(view: WebView, url: String?, message: String?, result: JsResult): Boolean {
            result.confirm()
            return true
        }

        // No file upload chooser.
        override fun onShowFileChooser(
            webView: WebView,
            filePathCallback: ValueCallback<Array<Uri>>,
            fileChooserParams: FileChooserParams,
        ): Boolean {
            filePathCallback.onReceiveValue(null)
            return true
        }
    }

    /** What a blocked main-frame load shows under the app's blocked page: nothing, and nothing cached. */
    private fun blankPage() = WebResourceResponse(
        "text/html", "utf-8", 200, "OK", mapOf("Cache-Control" to "no-store"),
        ByteArrayInputStream("<!doctype html><meta name=\"viewport\" content=\"width=device-width\"><title></title>".toByteArray()),
    )

    /** Whether this is StreamSniff's own look at an address the page only ever sent something to. */
    private fun repeatsPost(url: String, headers: Map<String, String>?): Boolean =
        headers != null && headers.any { (k, v) -> k.equals("Accept", ignoreCase = true) && v == StreamSniff.INSPECTION_ACCEPT } &&
            url in posted && recentHeaders.get(url)?.byGet != true

    private fun refusedLook() = WebResourceResponse(
        "text/plain", "utf-8", 403, "Forbidden", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(ByteArray(0)),
    )

    /** A sub-resource or main request the page made. Background thread. */
    private fun noteNetwork(
        url: String, headers: Map<String, String>?, mainFrame: Boolean = false, method: String = "GET",
        asked: Long = requestsSeen.incrementAndGet(),
    ) {
        var accept: String? = null
        var range: String? = null
        var referer: String? = null
        var ua: String? = null
        if (headers != null) {
            for ((k, v) in headers) {
                when {
                    k.equals("Accept", ignoreCase = true) -> accept = v
                    k.equals("Range", ignoreCase = true) -> range = v
                    k.equals("Referer", ignoreCase = true) -> referer = v
                    k.equals("User-Agent", ignoreCase = true) -> ua = v
                }
            }
        }
        if (accept == StreamSniff.INSPECTION_ACCEPT) return
        val hasRange = range != null
        val c = FoundClassifier.classifyNetwork(url, accept, hasRange, hlsSeen || carriedHls)
        val session = pageSession()
        // A private page can outlive its session when the setting goes off; that session's addresses are forgotten by then.
        val listed = if (session == null) !fromPrivate() else session == privateSession
        if (!mainFrame && !loadFailed && listed && MediaHosts.isMedia(url, hasRange, c?.kind)) {
            MediaHosts.note(curUrl, url, others = siteCookies.lets(curUrl), session = session)
        }
        val guessed = c != null && FoundClassifier.namedByQuery(url, c)
        if (c == null || guessed) {
            // Kept for StreamSniff: a playlist behind a fake extension looks like this until its response type is known.
            // Images, styles and documents are never playlists, so they don't push the player's requests out.
            val a = accept?.trim()?.lowercase().orEmpty()
            if (!a.startsWith("image/") && !a.startsWith("text/css") && !a.startsWith("text/html")) {
                recentHeaders.put(url, referer, ua, hasRange, asked, FoundClassifier.asksForAll(range), byGet = method == "GET")
            }
            if (c == null) return
        }
        if (c.stream == "hls" && !guessed) hlsSeen = true
        // The page sent something to get this playlist. Asking again without that gives another answer, so it is no download.
        if (c.stream != null && !method.equals("GET", ignoreCase = true)) return
        // Capture the request's own Referer (e.g. an embedded iframe player) and UA without touching webView.settings off-main-thread.
        val resolvedUa = ua?.trim()?.takeIf { it.isNotEmpty() } ?: currentUserAgent.takeIf { it.isNotEmpty() }
        // The page's own request arrives before the view has moved to it, so curUrl and curTitle still belong to the
        // page being left. A playlist opened directly is its own page and has no title.
        val pageUrl = if (mainFrame) url else curUrl
        val pageTitle = if (mainFrame) "" else curTitle
        val item = FoundClassifier.item(url, c, "network", pageUrl, pageTitle, referer = referer, userAgent = resolvedUa, asked = asked) ?: return
        // A request of the page being left, while the error page shows, is not a file of that page.
        if (loadFailed && !mainFrame) return
        // This limits only what is listed, never the WebView request itself.
        if (c.stream != null) {
            if (synchronized(tracker) { addStream(item) }) scheduleFlush()
            return
        }
        // Every distinct UA a request carried is kept (the playlist's may differ from the one the player page was served to).
        tracker.setPageUserAgents(null, currentUserAgent)
        val added = tracker.add(item)
        // The page lists a load only when it ends, which for a long song can be minutes after it started to play.
        if ((c.ext != "ts" && FoundClassifier.asksForAll(range) && tracker.loadedAlone(url)) || added) scheduleFlush()
    }

    // endregion

    // region Fullscreen video

    private fun showFullscreen(view: View, callback: WebChromeClient.CustomViewCallback) {
        thumbnail.cancel()
        if (destroyed || customView != null) {
            callback.onCustomViewHidden()
            return
        }
        customView = view
        customViewCallback = callback
        view.setBackgroundColor(Color.BLACK)
        val activity = appContext.currentActivity
        if (activity != null) {
            // Over the whole screen, system bars hidden; landscape allowed while it lasts.
            val decor = activity.window.decorView as ViewGroup
            decor.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            customViewHost = decor
            previousOrientation = activity.requestedOrientation
            activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
            val controller = WindowCompat.getInsetsController(activity.window, decor)
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            addView(view, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            customViewHost = this
        }
        emitPage()
    }

    private fun exitFullscreen() {
        val view = customView ?: return
        val host = customViewHost
        val callback = customViewCallback
        customView = null
        customViewCallback = null
        customViewHost = null
        host?.removeView(view)
        val activity = appContext.currentActivity
        if (activity != null && host != null && host !== this) {
            activity.requestedOrientation = previousOrientation
            WindowCompat.getInsetsController(activity.window, activity.window.decorView)
                .show(WindowInsetsCompat.Type.systemBars())
        }
        try {
            callback?.onCustomViewHidden()
        } catch (_: Throwable) {
        }
        emitPage()
    }

    // endregion

    companion object {
        /** Found items and the blocked count go out at most this often. */
        const val FLUSH_MS = 250L
        /** How long a player frame's blob: video waits for its playlist before the "can't save" note shows. */
        const val BLOB_NOTE_WAIT_MS = 2000L
        /** How long the frames have to say that a player goes on after the page changed its address. */
        const val CARRIED_WAIT_MS = 3000L
        /** Items StreamSniff keeps per page for Scan again. */
        const val MAX_SNIFFED = 100
        const val MAX_WRITTEN_LISTS = 24

        private const val PRIVACY_TAG = "MaglevBrowserView"

        /** The pull request build's app id (plugins/withPrBuild.js). The released app is com.maglev and never matches. */
        private const val PR_PACKAGE = "com.maglev.pr"
        /** Set once a view of a pull request build is made: only then are blocked requests logged ([logBlocked]). */
        @Volatile private var prBuild = false
        /** The logcat tag for files a page builds (blob: and data:), shared with [PageFileJobs] so one filter shows both. */
        private const val FILE_TAG = "PageFileJobs"
        private const val FILTERS_TAG = "MaglevFilters"
        private const val TOP_BLOCKED_HOSTS = 5
        private const val MAX_BLOCKED_HOSTS = 200
        // Defined on the prototype with an ES6 object-literal getter so `.name` is `get globalPrivacyControl`
        // and the getter is non-constructible without patching `Function.prototype.toString`.
        private const val GPC_SCRIPT = "try{Object.defineProperty(Navigator.prototype,'globalPrivacyControl',{get:Object.getOwnPropertyDescriptor({get globalPrivacyControl(){return true}},'globalPrivacyControl').get,configurable:true,enumerable:true})}catch(e){}"

        /** Never handed to another app by openApp; web pages and about: are not "apps" either. */
        private val DANGEROUS_SCHEMES = setOf("file", "content", "javascript", "data", "blob")
        private val NEVER_START_SCHEMES = DANGEROUS_SCHEMES + setOf("http", "https", "about")

        /** Hosts whose https try failed this app session while online. They are not upgraded again. */
        private val httpsFallbackHosts: MutableSet<String> =
            java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())

        private const val PULL_SAFETY_MS = 15_000L
        /** SwipeRefreshLayout's trigger distance. */
        private const val PULL_TRIGGER_DP = 72f
        private const val DEFAULT_REFRESH_DISC = 0xFF161B22.toInt()
        private const val DEFAULT_REFRESH_ARC = 0xFFCCFF00.toInt()
        private const val MAX_MEDIA_HIT_CHARS = 20_000

        private const val MAX_CAPTURES = 3
        private const val CAPTURE_TIMEOUT_MS = 3000L
        private const val FIRST_LOAD_PAUSE_MS = 10_000L
        private const val PAUSE_MEDIA_JS = "document.querySelectorAll('video,audio').forEach(function(m){m.pause()})"

        /**
         * How a blocked sub-resource fails. true: as a network error ([FailingStream]), so fetch() and XHR reject the way
         * they do under a desktop blocker, and pages that test for one see it. false: WebView's own 404 for a response
         * with no body, which fires onerror on scripts and images but lets fetch() resolve. Kept as the fallback in case a
         * WebView version stops treating the failing stream as a network error.
         */
        private const val BLOCK_AS_NETWORK_ERROR = true

        /** Views not yet destroyed. A service worker belongs to no view, so its requests are judged by them ([WorkerJudge]). */
        private val liveViews = CopyOnWriteArraySet<MaglevBrowserView>()

        internal fun previewChanged(document: String) {
            if (document.isNotEmpty()) liveViews.firstOrNull { it.documentId == document }?.requestThumbnail()
        }

        internal fun thumbnailFor(tab: String, document: String, address: String, privateMode: Boolean): Bitmap? =
            if (tab.isEmpty()) null else TabPictures.find(tab, document, address, privateMode)

        /** Drops every kept picture and stops the ones being drawn. Any thread. */
        internal fun hideThumbnails() {
            TabPictures.clear()
            val stop = Runnable {
                for (view in liveViews) view.thumbnail.discard()
                TabThumbnailView.refresh(null)
            }
            if (Looper.myLooper() == Looper.getMainLooper()) stop.run() else Handler(Looper.getMainLooper()).post(stop)
        }


        /** Every open tab hears that the person picked another app for passwords. Any thread. */
        internal fun passwordChargeChanged() {
            for (view in liveViews) view.mainHandler.post { view.onPasswordChargeChanged() }
        }

        /**
         * The page address and found files of the tab on screen, for the pull request build's state dump. Falls back to
         * the last live view when none is showing.
         */
        fun foundForDump(): Pair<String, List<FoundItem>>? {
            val views = liveViews.filter { !it.destroyed }
            // A tab that is shown but scrolled or paged off screen has an empty visible rect: prefer the ones on screen. A tab
            // behind the one in front keeps its size and place and is only see-through, so the active one goes first.
            val onScreen = views.filter {
                val r = android.graphics.Rect()
                it.isShown && it.getGlobalVisibleRect(r) && r.width() > 0 && r.height() > 0
            }
            val v = onScreen.firstOrNull { it.active } ?: onScreen.firstOrNull() ?: views.firstOrNull { it.isShown } ?: views.lastOrNull() ?: return null
            return v.curUrl to v.tracker.snapshot()
        }

        /** Profiles whose service workers already go through a [serviceWorkerClient]. Main thread only. */
        private val watchedProfiles = HashSet<String>()

        /**
         * WebViewClient.shouldInterceptRequest never sees what a service worker fetches, so a site's worker could load
         * what the lists block. This client answers those requests, for the workers of [profile], the way [blockedAnswer]
         * answers a page's. Never throws: an exception here would crash the app.
         */
        private fun serviceWorkerClient(profile: String) = object : ServiceWorkerClient() {
            override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? = try {
                serviceWorkerAnswer(request, profile)
            } catch (_: Throwable) {
                null
            }
        }

        /**
         * Sends the service workers of [w]'s profile through a client of its own, once per profile. Main thread.
         * [ownProfile]: the profile `setProfile` gave [w], or null. Without one the profile is not asked for: after
         * `getProfile` a WebView refuses `setProfile`, and a tab learns that it is private only after its WebView is built.
         * When `getProfile` fails the profile stays unwatched, and the next WebView in it tries again.
         */
        private fun watchServiceWorkers(w: WebView, ownProfile: String?) {
            val name = WorkerJudge.profileOf(ownProfile)
            if (!watchedProfiles.add(name)) return
            try {
                val profile = if (ownProfile != null && WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) WebViewCompat.getProfile(w) else null
                val controller = profile?.serviceWorkerController ?: ServiceWorkerController.getInstance()
                controller.setServiceWorkerClient(serviceWorkerClient(name))
            } catch (t: Throwable) {
                watchedProfiles.remove(name)
                Log.w(PRIVACY_TAG, "service worker client not set: ${t.javaClass.simpleName}")
            }
        }

        /**
         * A request of a service worker in [profile]. Its page is the Referer (or Origin) the worker sends, or unknown, and
         * [WorkerJudge] says which open tabs decide whether the lists apply. The miner list always does, also when no tab of
         * the profile is open. These blocks are not added to a tab's count: the worker is not tied to one tab, and its
         * page's own request may already have been counted.
         */
        private fun serviceWorkerAnswer(request: WebResourceRequest, profile: String): WebResourceResponse? {
            val uri = request.url ?: return null
            val scheme = uri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https") return null
            val headers = request.requestHeaders
            val from = headerValue(headers, "Referer") ?: headerValue(headers, "Origin")
            val fromUri = from?.let { Uri.parse(it) }
            val page = fromUri?.host?.lowercase()
            val url = uri.toString()
            val tabs = liveViews.filter { !it.destroyed }
                .map { WorkerTab(WorkerJudge.profileOf(it.profileName), it.pageState, it.privateMode, it.switches) }
            val verdict = WorkerJudge.judge(tabs, profile, page)
            val source = if (page != null) "${fromUri?.scheme ?: "https"}://$page/" else url
            return blockedAnswer(url, uri.host, page, source, headers, request.method ?: "GET", verdict.filtersOn, privateTab = verdict.hidden)
        }

        private fun headerValue(headers: Map<String, String>?, name: String): String? =
            headers?.entries?.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value?.takeIf { it.isNotBlank() }

        /**
         * The page of the frame a sub-resource comes from, when that frame is on another host than the tab's page: the
         * request's Referer, cut to its origin. Null when there is none, or it is the tab's own host. Lists judge
         * `domain=` and first/third party against the frame that asks, so a video player embedded from another site is
         * judged as that site: its fixes (`@@||cdn^$xmlhttprequest,domain=player.example`) apply, and its own CDN is
         * first-party to it.
         */
        private fun frameSource(headers: Map<String, String>?, page: String?): String? {
            if (page == null) return null
            val ref = headerValue(headers, "Referer") ?: return null
            return try {
                val u = Uri.parse(ref)
                val scheme = u.scheme?.lowercase()
                val host = u.host?.lowercase()
                if ((scheme != "http" && scheme != "https") || host.isNullOrEmpty() || host.equals(page, ignoreCase = true)) null
                else "$scheme://$host/"
            } catch (_: Throwable) {
                null
            }
        }

        // What a stylesheet loads names the stylesheet as its Referer, not a frame, so these keep the tab's page.
        private val LOADED_BY_STYLESHEETS = setOf("image", "font", "stylesheet")

        /**
         * The answer for a sub-resource the miner list or the filter lists block, or null to let it load. [filtersOn] is
         * the switch for the page ([page]) the request belongs to; the miner list applies whatever it says. [frame] is the
         * page of the cross-site frame that asks ([frameSource]), judged as the source instead of [source]. Any thread.
         */
        private fun blockedAnswer(
            url: String, host: String?, page: String?, source: String, headers: Map<String, String>?, method: String, filtersOn: Boolean,
            frame: String? = null, privateTab: Boolean = false,
        ): WebResourceResponse? {
            if (host == null) return null
            // The miner list is its own check, whatever the ad-block setting or the site's switch.
            if (!host.equals(page, ignoreCase = true) && MinerList.matcher().matches(host)) return failedLoad(headers)
            // Every subresource, the site's own included: first-party rules are part of the lists.
            if (!filtersOn) return null
            // A player’s typed exception wins over a block for another candidate.
            val types = RequestType.candidates(false, headers, url)
            val type = types.first()
            val from = if (frame != null && type !in LOADED_BY_STYLESHEETS) frame else source
            val verdict = FilterStore.candidates(url, from, types, method)
            if (!verdict.blocked) {
                // The lists let the name through, but it may be a site's own subdomain that is a CNAME for a tracker.
                // A video or a player's playlist on the site's own subdomain is not checked this way: it is first-party
                // to the page, and its CDN's name (a third party) is on lists for other reasons. Whatever goes wrong in
                // the uncloak step, the request loads as it would have.
                try {
                    if ("media" !in types) {
                        for (target in CnameUncloak.targetsForRequest(host, page)) {
                            val swapped = CnameUncloak.swapHost(url, target) ?: continue
                            // A site's own XHR stays first-party under its CDN's name, so only rules for that name whatever
                            // the party block it. A request that may be a script is judged from the page: that is how a
                            // tracker hidden behind the site's name looks, and most rules for one are `$third-party`.
                            val cnameFrom = if (RequestType.isFetch(types, headers)) "https://$target/" else from
                            val cnameVerdict = FilterStore.candidates(swapped, cnameFrom, types, method)
                            if (cnameVerdict.blocked) {
                                val stub = cnameVerdict.replacement { RedirectResponse.responseFor(swapped, cnameFrom, it, method) }
                                if (!privateTab) logBlocked(if (stub != null) "cname-redirect" else "cname", types, url, cnameFrom, target)
                                return stub ?: failedLoad(headers)
                            }
                        }
                    }
                } catch (_: Throwable) {
                }
                return null
            }
            // A `$redirect` rule answers with its resource (a stub the page waits for, served as a 200); any other block fails.
            // The block may come from any candidate type (an XHR-only redirect rule on a request guessed as other or XHR),
            // so keep the matching types in order. A script with no ending in its
            // address isn't guessed as one, so for a request that may be a script its stand-in is looked up too. Only the
            // replacement: whether to block was decided above, by the types themselves.
            val stub = verdict.replacement { RedirectResponse.responseFor(url, from, it, method) }
                ?: if (RequestType.mayBeScript(types, headers, method)) RedirectResponse.responseFor(url, from, "script", method) else null
            if (!privateTab) logBlocked(if (stub != null) "redirect" else "list", types, url, from, host)
            return stub ?: failedLoad(headers)
        }

        /**
         * One logcat line per blocked request, in pull request builds only: how it was blocked, the guessed types, the
         * host and path, the source host it was judged against, and the list with a rule for [ruleHost] (or "unknown"
         * when the rule is a path or type rule that the host search can't find). Never the query or fragment (they can
         * carry ids and tokens), never a header or cookie. The list search reads files, so it runs on a thread of its own.
         */
        private fun logBlocked(how: String, types: List<String>, url: String, source: String, ruleHost: String?) {
            if (!prBuild) return
            try {
                val u = Uri.parse(url)
                val line = "$how ${types.joinToString("|")} ${u.host}${u.path ?: ""} src=${Uri.parse(source).host}"
                blockLog.execute {
                    val list = try {
                        if (ruleHost == null) ListNames.UNKNOWN
                        else blockLists.of(ruleHost, { FilterStore.engineSerial }, FilterStore::listFor)
                    } catch (_: Throwable) {
                        ListNames.UNKNOWN
                    }
                    Log.i(BLOCK_TAG, "$line list=$list")
                }
            } catch (_: Throwable) {
            }
        }

        // Made on the first logged block, so the released app never starts the thread.
        private val blockLog by lazy { java.util.concurrent.Executors.newSingleThreadExecutor() }
        private val blockLists = ListNames(max = 512)

        private const val BLOCK_TAG = "MaglevBlocked"

        /**
         * A blocked load that must look blocked. A frame is the exception: it gets an empty, transparent 200 page, not the
         * network error. A failed frame shows WebView's grey "Webpage not available" box inside the site, and the page's
         * start script (CosmeticScripts.FRAMES) cannot collapse every frame the network check refuses: ones with no `src`
         * that script navigates, ones that reach a blocked address by redirect, and ones the script judges differently.
         * The trade-off is that a test site may count a few frames as loaded; a broken-looking page is worse. Frames the
         * script does recognise are still hidden.
         */
        private fun failedLoad(headers: Map<String, String>?): WebResourceResponse {
            if (isFrameRequest(headers)) {
                return WebResourceResponse("text/html", "utf-8", ByteArrayInputStream(EMPTY_FRAME.toByteArray(Charsets.UTF_8)))
            }
            return if (BLOCK_AS_NETWORK_ERROR) WebResourceResponse(null, null, FailingStream()) else WebResourceResponse("text/plain", "utf-8", null)
        }

        private fun isFrameRequest(headers: Map<String, String>?): Boolean = RequestType.isFrame(headers)

        private const val EMPTY_FRAME =
            "<!doctype html><meta name=\"color-scheme\" content=\"light dark\"><style>html,body{margin:0;background:transparent}</style>"

        /** An empty 204: the load succeeds with nothing in it. */
        private fun noContent() =
            WebResourceResponse("text/plain", "utf-8", 204, "No Content", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }
}

/**
 * The body of a blocked load. WebView asks a response's stream for available() before it sends any headers; when that
 * throws, the load ends as net::ERR_FAILED (a network error, not an HTTP status), so fetch() rejects with "Failed to
 * fetch", XHR fires onerror and so do scripts and images. WebView logs one line per such load ("Got exception when calling
 * available()"). read() says end of stream in case a WebView ever reads without asking first.
 */
private class FailingStream : InputStream() {
    override fun available(): Int = throw IOException("blocked")
    override fun read(): Int = -1
    override fun read(b: ByteArray, off: Int, len: Int): Int = -1
}
