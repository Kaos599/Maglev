package com.maglev.engine.browser.filters

import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ScriptHandler
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.maglev.engine.browser.LocalHost
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * Element hiding for one WebView (phase 2 of handbook/designs/filter-engine.md; the page model is
 * specs/filter-lists/PageBlocking.tla).
 *
 * The WebView runs [CosmeticScripts.start] at document start in every frame. That script calls [forUrl] and puts the
 * answer in before the page's own scripts run, which is the model's `startScript` design: the answer is synchronous,
 * so `ScriptletsFirst` holds. The generic hider and the procedural runner go in an isolated world when the WebView has
 * one and talk through [onWorldMessage]; otherwise they run inside the start script and call [hiddenIds].
 *
 * Whether a frame gets anything is judged by the page the WebView shows, never by the frame's own address
 * (`FrameOrigin`): the top frame by its own address (it is the page), any other frame by [BridgePage.host]. A caller in the
 * page's world only says that it is the top frame, so its address counts only for a page that is being loaded
 * ([BridgePage.topHost]). Whose rules a frame gets is the other way round. They are those of the address it sends, because the
 * page the view shows can still be the one before, and is not the site a frame inside an ad belongs to (`RightRules`). Each
 * question reads [page] once, so it never mixes two pages. [BridgePage.blocking] is the same switch the network check uses, so
 * a site in Allowed sites, an exempt visit and the main switch all give an empty answer (`OffMeansOff`).
 *
 * Answers carry only public list data and are kept per tab ([ReplyCaches]), private pages apart from the others. The
 * addresses asked for are not public: a page can call [forUrl] with any address and time the answer, so it must not
 * share a cache with another tab. Caps keep one page from making this expensive: sizes, the cache's total size, and
 * engine lookups per window. Only a lookup costs: an answer from the cache is free. Lookups are counted per host across
 * four separate buckets (`URL` for [forUrl], `WORLD` for the isolated world, `FRAME` for [blockFrame], and `NETWORK` for
 * [blockSocket]/[blockBeacon]), so flooding one surface cannot starve another. The class and id questions are counted the
 * same way, the isolated world's apart from the page's ([answerIds]). When a bucket is spent, a socket or beacon is
 * blocked (`true`) and a frame is left alone (`false`). Only a page on the home network keeps its sockets to the home
 * network then ([spentFallback]).
 *
 * The start script and the isolated world ask for the same address one after the other. The styles go to the start script,
 * and to the isolated world only when the start script got none ([GivenStyles]), or in a blank frame, where it may not have run.
 */
class CosmeticBridge(
    private val page: () -> BridgePage,
    private val onTruncated: ((kind: String, size: Int, cap: Int) -> Unit)? = null,
) {
    /** True once [install] registered the start script; false means the caller runs it from `onPageStarted`. */
    @Volatile var startScriptActive = false
        private set

    /** Engine lookups per host in four separate buckets; the least recently used host goes first past [MAX_HOSTS]. */
    private val budget = HostBudget(MAX_HOSTS, MAX_URL_CALLS, WINDOW_MS)
    private val idCalls = Window(MAX_ID_CALLS, WINDOW_MS)
    private val worldIdCalls = Window(MAX_ID_CALLS, WINDOW_MS)
    private val topIdCalls = Window(MAX_ID_CALLS, WINDOW_MS)
    private val caches = ReplyCaches()
    @Volatile private var worldSession: WorldExceptions? = null

    /**
     * Registers the start script, the JavaScript interface and, where the WebView has isolated worlds, the world and its
     * message listener. Call once, on the UI thread, before the first load.
     */
    fun install(webView: WebView) {
        webView.addJavascriptInterface(this, CosmeticScripts.BRIDGE_NAME)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        var start: ScriptHandler? = null
        var listener = false
        try {
            val rules = setOf("*")
            val world = WebViewFeature.isFeatureSupported(WebViewFeature.JS_INJECTION_IN_FRAME_AND_WORLD)
            start = WebViewCompat.addDocumentStartJavaScript(webView, CosmeticScripts.start(withHider = !world, once = false), rules)
            if (world) {
                val w = WebViewCompat.getExecutionWorld(webView, CosmeticScripts.WORLD_NAME)
                val session = WorldExceptions()
                worldSession = session
                WebViewCompat.addWebMessageListener(webView, CosmeticScripts.WORLD_OBJECT, rules, w) { _, m, _, main, r ->
                    onWorldMessage(session, m, main, r)
                }
                listener = true
                WebViewCompat.addJavaScriptOnEvent(webView, CosmeticScripts.isolated(), WebViewCompat.INJECTION_EVENT_DOCUMENT_START, rules, w)
            }
            startScriptActive = true
        } catch (t: Throwable) {
            // A WebView that claims the feature and refuses it: the page falls back to the late script. A start script
            // that did register is taken out again first, or the page would get it at document start and the late one
            // from onPageStarted too, and run every scriptlet twice (the late script's guard can't see the early one).
            stopWorld()
            Log.w(TAG, "start script not registered: ${t.message}")
            try { start?.remove() } catch (_: Throwable) {}
            if (listener) try { WebViewCompat.removeWebMessageListener(webView, CosmeticScripts.WORLD_OBJECT) } catch (_: Throwable) {}
        }
    }

    /** Discards queued messages when the attached WebView goes away. Call on the UI thread. */
    fun stopWorld() {
        worldSession = null
    }

    /** Forgets every address private pages asked for. Call when a private page or its WebView goes. */
    fun dropPrivate() {
        worldSession?.clear()
        caches.dropPrivate()
    }

    /**
     * The CSS selectors, procedural filters and generic-hide state for [url]. `{}` when nothing applies, [CHECKS_ONLY] when
     * blocking is on but nothing could be looked up.
     */
    @JavascriptInterface
    fun forUrl(url: String?, top: Boolean): String = startReply(answerUrl(url, top, LookupBucket.URL))

    /**
     * The start script of the frame at [url] had scriptlets, and the page's policy let none of them run. The isolated world
     * then gets its copies of the storage rules too ([worldReply]). A page can say this of any address: all that follows is
     * that those copies run, and they write safe values only.
     */
    @JavascriptInterface
    fun scriptsRefused(url: String?) {
        val uri = try { Uri.parse(shortAddress(url ?: return)) } catch (_: Exception) { return }
        caches.of(page().privatePage).given.refused(FilterStore.engineSerial, keyOf(uri.scheme, uri.encodedAuthority, uri.encodedPath))
    }

    /** The generic selectors for the classes and ids a page has. `{}` when nothing applies, [ASK_AGAIN] past the allowance. */
    @JavascriptInterface
    fun hiddenIds(classes: String?, ids: String?, exceptions: String?): String = answerIds(classes, ids, exceptions, fromWorld = false)

    /**
     * Whether a `$websocket` rule blocks [url], asked by the page's wrapped `WebSocket` before it connects. Judged by the
     * view's own page, never by anything the caller says: any frame can call this, so a caller-supplied page would let it
     * probe the lists as another site. Uses the `NETWORK` bucket, separate from [forUrl] and [blockFrame]. A spent
     * budget answers true (blocked), so a page cannot get a socket past the blocker by spamming; [spentFallback] has the
     * one exception.
     */
    @JavascriptInterface
    fun blockSocket(url: String?): Boolean = askNetwork(url, setOf("ws", "wss"), "websocket", "GET", LookupBucket.NETWORK, whenSpent = true)

    /** The same yes/no for `navigator.sendBeacon`, judged as a `ping`. Nothing else about the lists leaves this call. */
    @JavascriptInterface
    fun blockBeacon(url: String?): Boolean = askNetwork(url, setOf("http", "https"), "ping", "POST", LookupBucket.NETWORK, whenSpent = true)

    /**
     * Whether the network check would refuse [url] as a frame without a `$redirect` stub, so the page's script can
     * collapse that `<iframe>`. Uses the `FRAME` bucket, separate from [forUrl] and [blockSocket]/[blockBeacon]. A spent
     * budget answers false: the frame is left alone, which is safe because a blocked frame loads as an empty page anyway.
     */
    @JavascriptInterface
    fun blockFrame(url: String?): Boolean = askNetwork(url, setOf("http", "https"), "subdocument", "GET", LookupBucket.FRAME, whenSpent = false)

    private fun askNetwork(
        url: String?,
        schemes: Set<String>,
        type: String,
        method: String,
        bucket: LookupBucket,
        whenSpent: Boolean,
    ): Boolean {
        if (url == null) return false
        val uri = try { Uri.parse(url) } catch (_: Exception) { return false }
        if (uri.scheme?.lowercase() !in schemes) return false
        val asker = page()
        val site = asker.host
        if (site == null || !asker.blocking(site)) return false
        val host = uri.host.orEmpty()
        if (url.length > MAX_ASK_CHARS || !takeLookup(bucket, host)) return spentFallback(site, host, whenSpent)
        val source = "${asker.scheme}://$site/"
        // A frame served a replacement must stay visible. No second lookup for its body is needed.
        return when (FilterStore.verdict(url, source, type, method)) {
            FilterVerdict.BLOCK -> true
            FilterVerdict.REDIRECT -> type != "subdocument"
            else -> false
        }
    }

    /** The answer for [url] to the start script or a page (`URL`), or to the isolated world (`WORLD`), as [bucket] says. */
    internal fun answerUrl(
        url: String?,
        top: Boolean,
        bucket: LookupBucket,
        asker: BridgePage = page(),
        cache: CosmeticCache = caches.of(asker.privatePage),
    ): UrlAnswer {
        val address = shortAddress(url ?: return UrlAnswer.NONE)
        val uri = try { Uri.parse(address) } catch (_: Exception) { return UrlAnswer.NONE }
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") return noAddress(asker, top)
        // WebView names the top frame for the isolated world. In the page's world any frame can say it is the one.
        val own = if (bucket == LookupBucket.WORLD) uri.host else asker.topHost(uri.host)
        val on = isOn(asker, top, own)
        val key = keyOf(uri.scheme, uri.encodedAuthority, uri.encodedPath)
        val serial = FilterStore.engineSerial
        // Only a lookup is charged, to the host the address names.
        val reply = if (on) cache.lookup(serial, key) {
            lookUp(address, uri.host.orEmpty(), bucket, asker, cache, serial, key)
        } else if (tooEarly(asker, top, own)) null else CosmeticFragments.EMPTY
        if (bucket == LookupBucket.URL) cache.given.note(serial, key, reply != null && !reply.isEmpty, newPage = top)
        return UrlAnswer(
            reply ?: CosmeticFragments.EMPTY,
            stylesGiven = cache.given.has(serial, key),
            notYet = reply == null,
            scriptsRefused = cache.given.wasRefused(serial, key),
            start = if (bucket == LookupBucket.URL && reply != null) startAnswer(reply, worldSession != null) else null,
        )
    }

    /** What an answer is kept under: the address without its query. */
    internal fun keyOf(scheme: String?, authority: String?, encodedPath: String?): String =
        "${scheme?.lowercase()}://$authority${encodedPath.orEmpty()}"

    /** A fresh answer for [url], or null when there is none for now: the allowance is spent, or no engine is ready. */
    private fun lookUp(
        url: String,
        host: String,
        bucket: LookupBucket,
        asker: BridgePage,
        cache: CosmeticCache,
        serial: Long,
        key: String,
    ): CosmeticFragments? {
        if (!takeLookup(bucket, host)) return null
        val raw = FilterStore.cosmetic(url) ?: return null
        val reply = shape(raw, asker)
        // The engine moved while this answer was built: it belongs to the old one, so it isn't kept.
        if (FilterStore.engineSerial == serial) cache.put(serial, key, reply)
        return reply
    }

    private fun takeLookup(bucket: LookupBucket, host: String): Boolean = budget.take(bucket, host)

    /**
     * [fromWorld]: the isolated world asks. It has an allowance of its own: a page that spent a shared one could hold back the
     * hiding for as long as it likes. The [top] frame there has one more to itself, so its ad frames can't hold it back
     * either; all others share theirs, with the blank frames the page's own script asks for. Past it the answer is
     * [ASK_AGAIN] and nothing is looked up; the hider then waits for a new window (specs/filter-lists/HiderQuestions.tla).
     */
    internal fun answerIds(
        classes: String?,
        ids: String?,
        exceptions: String?,
        fromWorld: Boolean,
        top: Boolean = false,
        asker: BridgePage? = null,
    ): String {
        if (classes == null || ids == null || exceptions == null) return EMPTY
        val exceptionCap = if (fromWorld) MAX_REPLY_CHARS else MAX_ARG_CHARS
        if (classes.length > MAX_ARG_CHARS || ids.length > MAX_ARG_CHARS || exceptions.length > exceptionCap) return EMPTY
        val calls = if (!fromWorld) idCalls else if (top) topIdCalls else worldIdCalls
        if (!calls.take()) return ASK_AGAIN
        // The hider only exists on a page that got a non-empty answer, but a page can call this directly.
        val source = asker ?: page()
        if (source.host == null || !source.blocking(source.host)) return EMPTY
        val r = FilterStore.hiddenIds(classes, ids, exceptions) ?: return EMPTY
        val out = JSONArray()
        var chars = 0
        val sel = r.optJSONArray("selectors") ?: return EMPTY
        for (i in 0 until minOf(sel.length(), MAX_SELECTORS)) {
            val s = sel.optString(i)
            chars += s.length
            if (chars > MAX_REPLY_CHARS) break
            out.put(s)
        }
        return JSONObject().put("selectors", out).toString()
    }

    /** Isolated ID questions carry the init reply's exception key and resend the array only if it is missing. */
    private fun onWorldMessage(
        session: WorldExceptions,
        message: WebMessageCompat,
        isMainFrame: Boolean,
        reply: JavaScriptReplyProxy,
    ) {
        if (worldSession !== session) return
        val data = message.data ?: return
        // The isolated script writes these fields first. Only inspect the small header
        // here, so a large selector list is decoded on the worker that handles it.
        val header = data.take(64)
        val ids = WORLD_IDS.find(header)
        val init = WORLD_INIT.find(header)
        if (ids == null && init == null) return
        val type = if (ids != null) "ids" else "init"
        val frame = (ids ?: init)?.groupValues?.last() == "true"
        val sequence = ids?.groupValues?.get(1)?.toLongOrNull()
        val worker = if (isMainFrame && !frame) topWorldWorker else frameWorldWorker
        fun response(retry: Boolean): String = JSONObject().apply {
            put("t", type)
            if (sequence != null) put("n", sequence)
            if (retry) put("again", true)
        }.toString()
        fun deliver(text: String) {
            if (worldSession !== session) return
            try { reply.postMessage(text) }
            catch (_: IllegalStateException) { /* The receiving document went away. */ }
        }
        if (data.length > MAX_ARG_CHARS * 2 + MAX_REPLY_CHARS + 1024) {
            deliver(response(retry = false))
            return
        }
        val generation = session.generation
        val question = WorldQuestion(page(), caches)
        try {
            worker.execute {
                if (worldSession !== session) return@execute
                val answer = if (session.generation == generation) {
                    val m = try { JSONObject(data) } catch (_: Exception) { null }
                    if (m != null) answerWorldMessage(session, generation, m, isMainFrame, question) else response(retry = false)
                } else null
                mainHandler.post {
                    deliver(if (session.generation == generation && answer != null) answer else response(retry = true))
                }
            }
        } catch (_: RejectedExecutionException) {
            deliver(response(retry = true))
        }
    }

    private fun answerWorldMessage(session: WorldExceptions, generation: Long, m: JSONObject, isMainFrame: Boolean, question: WorldQuestion): String =
        when (m.optString("t")) {
            "init" -> {
                // isMainFrame comes from the WebView, not from the page.
                val a = answerUrl(m.optString("url"), isMainFrame, LookupBucket.WORLD, question.asker, question.cache)
                val answer = worldInit(a, startScriptActive, m.optBoolean("borrowed"))
                val exceptions = answer.exceptions
                if (exceptions == null) answer.json
                else {
                    val key = JSONObject.quote(session.remember(generation, exceptions))
                    answer.json.dropLast(1) + ",\"exceptionKey\":$key}"
                }
            }
            "ids" -> {
                // frame: the page's script asks for a blank frame in it, so it counts with the frames.
                val key = m.optString("exceptionKey")
                val inline = m.optJSONArray("exceptions")?.toString()
                val exceptions = session.find(generation, key) ?: inline
                val a = if (exceptions == null) """{"missingExceptions":true}""" else
                    answerIds(m.optJSONArray("classes")?.toString(), m.optJSONArray("ids")?.toString(), exceptions, asker = question.asker, fromWorld = true, top = isMainFrame && !m.optBoolean("frame"))
                if (inline != null && key.isNotEmpty()) session.restore(generation, key, inline)
                worldIdsReply(a, m.optLong("n"))
            }
            else -> EMPTY
        }

    /** The engine's answer cut to the caps, stored once as pre-encoded JSON fragments. */
    internal fun shape(raw: JSONObject, asker: BridgePage): CosmeticFragments {
        val css = capped(raw.optJSONArray("hide"), MAX_SELECTORS).toString()
        var procedural = capped(raw.optJSONArray("procedural"), MAX_PROCEDURAL).toString()
        val rawExceptions = raw.optJSONArray("exceptions")
        val tooMany = (rawExceptions?.length() ?: 0) > MAX_SELECTORS
        var exceptions = if (tooMany || rawExceptions == null) "[]" else rawExceptions.toString()
        var generichide = tooMany || raw.optBoolean("generichide")
        // A script over its own cap is left out; the CSS and the rest still go.
        val rawScript = raw.optString("script")
        var script: String? = null
        if (rawScript.isNotEmpty()) {
            if (rawScript.length <= MAX_SCRIPT_CHARS) script = JSONObject.quote(rawScript)
            else if (!asker.privatePage) onTruncated?.invoke("script", rawScript.length, MAX_SCRIPT_CHARS)
        }
        val (calls, nonStorageCalls) = isolatedCalls(raw.optJSONArray("script_calls"))
        var baseLen = baseLength(css, procedural, exceptions, generichide, script)
        if (baseLen > MAX_REPLY_CHARS && script != null) {
            // Keep the complete selector and exception sets when only the optional page script makes them too large.
            val withoutScriptLen = baseLength(css, procedural, exceptions, generichide, null)
            if (withoutScriptLen <= MAX_REPLY_CHARS && !asker.privatePage) {
                onTruncated?.invoke("script", baseLen - withoutScriptLen, MAX_REPLY_CHARS - withoutScriptLen)
            }
            script = null
            baseLen = withoutScriptLen
        }
        // Never apply generic rules with only some exceptions. Site-specific CSS is independent.
        if (baseLen > MAX_REPLY_CHARS && exceptions != "[]") {
            if (!asker.privatePage) onTruncated?.invoke("reply", baseLen, MAX_REPLY_CHARS)
            exceptions = "[]"
            generichide = true
            baseLen = baseLength(css, procedural, exceptions, generichide, script)
        }
        if (baseLen > MAX_REPLY_CHARS && procedural != "[]") {
            if (!asker.privatePage) onTruncated?.invoke("reply", baseLen, MAX_REPLY_CHARS)
            procedural = "[]"
            baseLen = baseLength(css, procedural, exceptions, generichide, script)
        }
        var scriptCalls: String? = null
        var nonStorageScriptCalls: String? = null
        if (calls.length() > 0) {
            val encoded = calls.toString()
            if (encoded.length <= MAX_SCRIPT_CHARS && baseLen + encoded.length + 20 < MAX_REPLY_CHARS) {
                scriptCalls = encoded
                nonStorageScriptCalls = when (nonStorageCalls.length()) {
                    0 -> null
                    calls.length() -> encoded
                    else -> nonStorageCalls.toString()
                }
            } else {
                if (!asker.privatePage) onTruncated?.invoke("script_calls", encoded.length, MAX_SCRIPT_CHARS)
            }
        }
        // Keep socket, beacon and frame checks active even when a complete stylesheet cannot fit.
        if (baseLen > MAX_REPLY_CHARS) {
            if (!asker.privatePage) onTruncated?.invoke("reply", baseLen, MAX_REPLY_CHARS)
            return CosmeticFragments.CHECKS_ONLY
        }
        return CosmeticFragments(
            css = css,
            procedural = procedural,
            exceptions = exceptions,
            generichide = generichide,
            script = script,
            scriptCalls = scriptCalls,
            nonStorageScriptCalls = nonStorageScriptCalls,
        )
    }

    /** The calls the isolated world has a copy of, partitioned into all calls and non-storage calls. */
    private fun isolatedCalls(a: JSONArray?): Pair<JSONArray, JSONArray> {
        val all = JSONArray()
        val nonStorage = JSONArray()
        for (i in 0 until (a?.length() ?: 0)) {
            val call = a?.optJSONObject(i) ?: continue
            val name = call.optString("name")
            if (all.length() < MAX_SCRIPT_CALLS && name in ISOLATED_CALLS) {
                all.put(call)
                if (name !in STORAGE_CALLS) nonStorage.put(call)
            }
        }
        return all to nonStorage
    }

    private fun baseLength(
        css: String,
        procedural: String,
        exceptions: String,
        generichide: Boolean,
        script: String?,
    ): Int = 51 + css.length + procedural.length + exceptions.length +
        (if (generichide) 4 else 5) +
        (if (script != null) 10 + script.length else 0)

    private fun capped(a: JSONArray?, max: Int): JSONArray {
        val out = JSONArray()
        if (a != null) for (i in 0 until minOf(a.length(), max)) out.put(a.optString(i))
        return out
    }

    companion object {
        private const val TAG = "CosmeticBridge"
        private val mainHandler by lazy { Handler(Looper.getMainLooper()) }
        private val WORLD_IDS = Regex("""^\{"t":"ids","n":([0-9]{1,12}),"frame":(true|false),""")
        private val WORLD_INIT = Regex("""^\{"t":"init","borrowed":(true|false),""")

        // The page's own work has room even when its children fill their queue. Share both workers across tabs.
        private val topWorldWorker = worldWorker("maglev-cosmetic-page")
        private val frameWorldWorker = worldWorker("maglev-cosmetic-frames")

        private fun worldWorker(name: String) = ThreadPoolExecutor(
            1, 1, 30L, TimeUnit.SECONDS, ArrayBlockingQueue<Runnable>(32),
            { job -> Thread(job, name).apply { isDaemon = true } },
        ).apply { allowCoreThreadTimeOut(true) }
        const val EMPTY = "{}"
        /** The answer to a question about classes and ids that there is no room for now. */
        const val ASK_AGAIN = """{"again":true}"""
        /** An answer with nothing to hide. On `{}` the start script stops before it wraps sockets, beacons and frames. */
        const val CHECKS_ONLY = """{"css":[],"procedural":[],"exceptions":[],"generichide":true}"""
        const val CACHE_SIZE = 64
        /** About 4 MB of UTF-16: a few pages' worth of the largest replies, instead of 64 of them. */
        const val MAX_CACHE_CHARS = 2L * 1024 * 1024
        /** Addresses [GivenStyles] remembers: more than the cache, because a page can have many small frames. */
        const val MAX_GIVEN = 256
        const val MAX_HOSTS = 64
        const val MAX_SELECTORS = 4000
        const val MAX_PROCEDURAL = 2000
        const val MAX_REPLY_CHARS = 256 * 1024
        const val MAX_ARG_CHARS = 64 * 1024
        /** A page's or frame's own address. A longer one is cut ([shortAddress]). */
        const val MAX_URL_CHARS = 2048
        /** A socket's, beacon's or frame's address. Higher, because a real socket can carry a long token in its query. */
        const val MAX_ASK_CHARS = 8192
        const val MAX_SCRIPT_CHARS = 192 * 1024
        const val MAX_SCRIPT_CALLS = 64
        /** The scriptlets `runIsolatedCalls` in [CosmeticScripts] has a copy of, by their function's name. None needs trust. */
        private val ISOLATED_CALLS = setOf("removeAttr", "removeClass", "setLocalStorageItem", "setSessionStorageItem")
        /** Those of them that write the site's storage. Done twice, the second time undoes what the page wrote in between. */
        private val STORAGE_CALLS = setOf("setLocalStorageItem", "setSessionStorageItem")
        /** Engine lookups per host per bucket per window: a cached answer costs nothing. */
        const val MAX_URL_CALLS = 200
        const val MAX_ID_CALLS = 120
        const val WINDOW_MS = 10_000L

        /**
         * [url], or the part of it the rules go by when it is over [MAX_URL_CHARS]: without its query, or only the site when
         * the path is that long too. A page can't be left without its rules for having a long address.
         */
        internal fun shortAddress(url: String): String {
            if (url.length <= MAX_URL_CHARS) return url
            val path = url.substringBefore('#').substringBefore('?')
            if (path.length <= MAX_URL_CHARS) return path
            val scheme = path.substringBefore("://", "")
            val site = path.substringAfter("://", "").substringBefore('/').substringAfterLast('@')
            return if (site.isEmpty()) path.take(MAX_URL_CHARS) else "$scheme://$site/"
        }

        /**
         * The answer once the allowance for [host] is spent, or for an address too long to look up: [whenSpent], except that a
         * [page] on the home network keeps its sockets and beacons to the home network. A page on the web doesn't: it can
         * spend the allowance and write the address itself, WebView never shows a socket to the network check, and the lists
         * block such pages from looking for ports on the phone.
         */
        internal fun spentFallback(page: String, host: String, whenSpent: Boolean): Boolean =
            whenSpent && !(LocalHost.isLanHost(page) && LocalHost.isLanHost(host))

        /**
         * Whether blocking is on for a frame at [ownHost]. The top frame is the page. Any other frame is judged by the page the
         * WebView shows, so an ad on a site that is switched off is left alone too.
         */
        internal fun isOn(asker: BridgePage, top: Boolean, ownHost: String?): Boolean {
            val host = if (top) ownHost else asker.host
            return host != null && asker.blocking(host)
        }

        /**
         * The answer for a frame that has no web address to go by, such as a `data:` one. It belongs to no site, so it gets no
         * rules, but its sockets, beacons and frames are still asked about. A top page like that gets nothing.
         */
        internal fun noAddress(asker: BridgePage, top: Boolean): UrlAnswer =
            UrlAnswer(
                if (isOn(asker, top, ownHost = null)) CosmeticFragments.CHECKS_ONLY else CosmeticFragments.EMPTY,
                stylesGiven = false,
                notYet = !top && tooEarly(asker, top = false, ownHost = null),
            )

        /**
         * Whether a frame asks while nobody can say if blocking is on for it: the view of a new tab holds no page, and
         * WebView hasn't said which one it loads. "Off" would be for good, since nobody asks again after that. A socket wrapped too early does
         * no harm, because each one is judged by the page as it is then.
         */
        internal fun tooEarly(asker: BridgePage, top: Boolean, ownHost: String?): Boolean =
            asker.noPage && (if (top) ownHost else asker.host) == null && asker.blocking(null)

        /**
         * What the start script gets for [a]. A page can spend the allowance itself and then open an address of its own that
         * was never looked up: its sockets must still be asked about there. The page's world has the scriptlets themselves, so
         * it doesn't get the calls the isolated world runs.
         */
        internal fun startReply(a: UrlAnswer): String = if (a.notYet) CHECKS_ONLY else a.start ?: startAnswer(a.fragments, isolated = false)

        /**
         * [fragments] as the start script gets them, assembled directly from pre-encoded JSON fragments without re-parsing
         * or storing extra cache entries.
         */
        internal fun startAnswer(fragments: CosmeticFragments, isolated: Boolean = false): String {
            if (fragments.isEmpty) return EMPTY
            return if (isolated) fragments.pageJson() else fragments.startJson()
        }

        /**
         * What the isolated world is sent for [a]. Without the scriptlets, which only work in the page's own world. The styles
         * are left out when the page has them already: [startScript] runs first in every document and asks for the same
         * address. The storage calls are left out when the page's own scriptlets ran, which did the same. `again` asks the
         * world to come back, since nothing could be looked up yet (model: specs/filter-lists/FrameWorlds.tla).
         *
         * [borrowed]: the address is that of the page around a blank frame. With a sandbox no start script ran in such a frame,
         * and what is noted of the address is about its page. So it always gets the styles: twice does no harm. It never gets
         * the storage calls, because its storage is the page's.
         */
        internal fun worldReply(a: UrlAnswer, startScript: Boolean, borrowed: Boolean = false): String =
            a.fragments.worldJson(
                stylesGiven = a.stylesGiven,
                startScript = startScript,
                borrowed = borrowed,
                scriptsRefused = a.scriptsRefused,
                notYet = a.notYet,
            )

        /** Assemble the isolated-world init payload and reuse the pre-encoded exceptions directly without re-parsing. */
        internal fun worldInit(a: UrlAnswer, startScript: Boolean, borrowed: Boolean): WorldInitReply {
            val json = worldReply(a, startScript, borrowed)
            val exceptions = if (a.fragments.isEmpty || a.fragments.generichide) null else a.fragments.exceptions
            return WorldInitReply(json, exceptions)
        }

        /** The body is already a serialized JSON object, with capped and escaped selectors. */
        internal fun worldIdsReply(body: String, sequence: Long): String {
            val prefix = "{\"t\":\"ids\",\"n\":$sequence"
            return if (body == EMPTY) "$prefix}" else "$prefix,${body.substring(1)}"
        }
    }
}

/**
 * The answer for one address. [stylesGiven]: the start script got it too, from the same engine. [notYet]: [fragments] is empty
 * only because nothing could be looked up at that moment: no allowance left, no engine, or no page in the view.
 * [scriptsRefused]: the page's policy let none of its scriptlets run. [start]: [fragments] as the start script gets it.
 */
internal class UrlAnswer(
    val fragments: CosmeticFragments,
    val stylesGiven: Boolean,
    val notYet: Boolean,
    val scriptsRefused: Boolean = false,
    val start: String? = null,
) {
    companion object {
        val NONE = UrlAnswer(CosmeticFragments.EMPTY, stylesGiven = false, notYet = false)
    }
}

/**
 * The page one question is judged by, taken in one go: its [host] and [scheme], whether it is private, and the switch
 * ([blocking]) with the visit's exemption as it was then.
 */
class BridgePage(
    val host: String?,
    val scheme: String,
    val privatePage: Boolean,
    /** The hosts of the addresses a main-frame load is on its way to, or came from. Asked for only by [topHost]. */
    private val loading: () -> List<String> = { emptyList() },
    /** The view holds no page, and none is being loaded that WebView told of. A page that is `about:blank` itself has no [host] either, but is one. */
    val noPage: Boolean = false,
    val blocking: (host: String?) -> Boolean,
) {
    /**
     * The host a caller is judged by that says it is the top frame, at [claimed]. The start script can ask before the view has
     * moved to its page, so a site that is being loaded is believed. Any other is not: every frame can call the bridge, and
     * the answer would tell it which sites are in Allowed sites, and link a private tab to a normal one by them.
     */
    internal fun topHost(claimed: String?): String? {
        val own = claimed?.lowercase()
        return if (own != null && own != host && own in loading()) own else host
    }
}

/** A delayed lookup must write to the original cache even if private browsing ends during decoding. */
internal class WorldQuestion(val asker: BridgePage, caches: ReplyCaches) {
    val cache = caches.of(asker.privatePage)
}

internal enum class LookupBucket {
    URL,
    WORLD,
    FRAME,
    NETWORK,
}

/** At most [max] takes per [windowMs]. Pure Kotlin for JVM unit tests. */
internal class Window(
    private val max: Int,
    private val windowMs: Long,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private var start = 0L
    private var n = 0

    @Synchronized
    fun take(): Boolean {
        val now = clock()
        if (start == 0L || now - start > windowMs) {
            start = now
            n = 0
        }
        return ++n <= max
    }
}

/** Separate per-host lookup budgets, one for each bucket, so spam in one surface cannot starve or fail-close another. */
internal class HostBudget(
    private val maxHosts: Int,
    private val maxCalls: Int,
    private val windowMs: Long,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val buckets = Array(LookupBucket.values().size) { LinkedHashMap<String, Window>(16, 0.75f, true) }

    fun take(bucket: LookupBucket, host: String): Boolean {
        val map = buckets[bucket.ordinal]
        val w = synchronized(map) {
            val found = map.getOrPut(host) { Window(maxCalls, windowMs, clock) }
            // [host] was just used, so it is last; the first one is the least recently used.
            if (map.size > maxHosts) map.remove(map.keys.first())
            found
        }
        return w.take()
    }
}

/**
 * One tab's replies: a cache for its normal pages and one for its private pages, which goes with them. A question takes
 * its cache once, so an answer that comes after [dropPrivate] lands in the cache that is gone.
 */
internal class ReplyCaches {
    private val normal = newCache()
    @Volatile private var hidden = newCache()

    fun of(privatePage: Boolean): CosmeticCache = if (privatePage) hidden else normal

    fun dropPrivate() {
        hidden = newCache()
    }

    private fun newCache() = CosmeticCache(CosmeticBridge.CACHE_SIZE, CosmeticBridge.MAX_CACHE_CHARS)
}

/**
 * The addresses whose styles the start script put in, and whether the page's policy stopped the scriptlets there. A frame
 * can't be told from another one with the same address, so one that got nothing counts for all of them until the page loads
 * again or the engine changes, and an address nobody noted, or one that fell out past [max], counts as not given: styles
 * that arrive twice do no harm, and styles that never arrive leave the page as it was.
 * Pure Kotlin, for the JVM tests.
 */
internal class GivenStyles(private val max: Int) {
    private class Note(val serial: Long, val given: Boolean, val refused: Boolean)

    private val notes = LinkedHashMap<String, Note>(16, 0.75f, true)

    /**
     * The start script asked for [key] when the engine was [serial], and got its answer or ([given] false) nothing.
     * [newPage]: it is the top frame's, which asks before any frame of its page. What was noted before is about an earlier
     * load, perhaps one with blocking off. A frame can say so too, which changes only what its own tab's page gets late.
     */
    @Synchronized
    fun note(serial: Long, key: String, given: Boolean, newPage: Boolean = false) {
        val last = if (newPage) null else notes[key]?.takeIf { it.serial == serial }
        notes[key] = Note(serial, given && last?.given != false, refused = last?.refused == true)
        // [key] was just used, so it is last; the first one is the least recently used.
        if (notes.size > max) notes.remove(notes.keys.first())
    }

    /**
     * A start script that got its answer for [key] couldn't run the scriptlets in it. That holds until the page loads again or
     * the engine changes: another frame with the same address may ask before the first one's isolated world does.
     */
    @Synchronized
    fun refused(serial: Long, key: String) {
        val last = notes[key]?.takeIf { it.serial == serial } ?: return
        notes[key] = Note(serial, last.given, refused = true)
    }

    @Synchronized
    fun wasRefused(serial: Long, key: String): Boolean = notes[key]?.let { it.serial == serial && it.refused } ?: false

    /** Every start script that asked for [key] since the page loaded and the engine became [serial] got its styles, and one did. */
    @Synchronized
    fun has(serial: Long, key: String): Boolean = notes[key]?.let { it.serial == serial && it.given } ?: false
}

/**
 * Bounded LRU cache of structured cosmetic fragments keyed by `(engineSerial, key)`.
 * Entries from an older serial are never returned or stored once a newer serial is seen.
 */
internal class CosmeticCache(
    private val maxSize: Int,
    private val maxChars: Long,
) {
    /** Kept with the answers, so what it knows of private pages goes when they do. */
    val given = GivenStyles(CosmeticBridge.MAX_GIVEN)

    private val entries = LinkedHashMap<Pair<Long, String>, CosmeticFragments>(16, 0.75f, true)
    private var totalChars = 0L
    private var currentSerial = Long.MIN_VALUE

    private val stripes = Array(16) { Any() }

    /** The start script and isolated world can ask at once. Keep unrelated lookups off the cache lock. */
    fun lookup(serial: Long, key: String, compute: () -> CosmeticFragments?): CosmeticFragments? {
        get(serial, key)?.let { return it }
        return synchronized(stripes[key.hashCode() and (stripes.size - 1)]) {
            get(serial, key) ?: compute()
        }
    }

    @Synchronized
    fun get(serial: Long, key: String): CosmeticFragments? {
        if (serial < currentSerial) return null
        if (serial > currentSerial) {
            entries.clear()
            totalChars = 0L
            currentSerial = serial
            return null
        }
        return entries[serial to key]
    }

    @Synchronized
    fun put(serial: Long, key: String, entry: CosmeticFragments) {
        if (serial < currentSerial) return
        if (serial > currentSerial) {
            entries.clear()
            totalChars = 0L
            currentSerial = serial
        }
        if (entry.length > maxChars || maxSize <= 0) return
        val cacheKey = serial to key
        entries.put(cacheKey, entry)?.let { totalChars -= it.length }
        totalChars += entry.length
        val oldest = entries.entries.iterator()
        while ((totalChars > maxChars || entries.size > maxSize) && oldest.hasNext()) {
            val e = oldest.next()
            if (e.key == cacheKey) continue
            totalChars -= e.value.length
            oldest.remove()
        }
    }

    @Synchronized
    fun size(): Int = entries.size

    @Synchronized
    fun chars(): Long = totalChars
}

/**
 * Immutable pre-encoded JSON fragments for one URL. Stored once in [CosmeticCache] and assembled directly into
 * page-world, legacy start, or isolated-world JSON payloads without re-parsing.
 */
internal class CosmeticFragments(
    val css: String,
    val procedural: String,
    val exceptions: String,
    val generichide: Boolean,
    /** Already JSON-encoded via [JSONObject.quote], or null when absent/truncated. */
    val script: String? = null,
    val scriptCalls: String? = null,
    val nonStorageScriptCalls: String? = null,
    val isEmpty: Boolean = false,
) {
    /** Sum of unique stored fragment lengths so [exceptions] and shared call arrays are never double-counted. */
    val length: Long = if (isEmpty) {
        CosmeticBridge.EMPTY.length.toLong()
    } else {
        css.length.toLong() +
            procedural.length +
            exceptions.length +
            (script?.length ?: 0) +
            (scriptCalls?.length ?: 0) +
            (if (nonStorageScriptCalls != null && nonStorageScriptCalls !== scriptCalls) nonStorageScriptCalls.length else 0)
    }

    fun pageJson(): String {
        if (isEmpty) return CosmeticBridge.EMPTY
        val cap = 26 + css.length + (if (generichide) 4 else 5) + (if (script != null) 10 + script.length else 0)
        return buildString(cap) {
            append("{\"css\":")
            append(css)
            append(",\"generichide\":")
            append(generichide)
            if (script != null) {
                append(",\"script\":")
                append(script)
            }
            append('}')
        }
    }

    fun startJson(): String {
        if (isEmpty) return CosmeticBridge.EMPTY
        if (this === CHECKS_ONLY) return CosmeticBridge.CHECKS_ONLY
        val cap = 51 + css.length + procedural.length + exceptions.length +
            (if (generichide) 4 else 5) + (if (script != null) 10 + script.length else 0)
        return buildString(cap) {
            append("{\"css\":")
            append(css)
            append(",\"procedural\":")
            append(procedural)
            append(",\"exceptions\":")
            append(exceptions)
            append(",\"generichide\":")
            append(generichide)
            if (script != null) {
                append(",\"script\":")
                append(script)
            }
            append('}')
        }
    }

    fun fullJson(): String {
        if (isEmpty) return CosmeticBridge.EMPTY
        if (this === CHECKS_ONLY) return CosmeticBridge.CHECKS_ONLY
        val cap = 51 + css.length + procedural.length + exceptions.length +
            (if (generichide) 4 else 5) +
            (if (script != null) 10 + script.length else 0) +
            (if (scriptCalls != null) 16 + scriptCalls.length else 0)
        return buildString(cap) {
            append("{\"css\":")
            append(css)
            append(",\"procedural\":")
            append(procedural)
            append(",\"exceptions\":")
            append(exceptions)
            append(",\"generichide\":")
            append(generichide)
            if (script != null) {
                append(",\"script\":")
                append(script)
            }
            if (scriptCalls != null) {
                append(",\"script_calls\":")
                append(scriptCalls)
            }
            append('}')
        }
    }

    fun worldJson(
        stylesGiven: Boolean,
        startScript: Boolean,
        borrowed: Boolean,
        scriptsRefused: Boolean,
        notYet: Boolean,
    ): String {
        if (isEmpty) return if (notYet) """{"t":"init","again":true}""" else """{"t":"init"}"""
        val given = startScript && stylesGiven
        val includeCss = !given || borrowed
        val dropStorage = borrowed || (given && script != null && !scriptsRefused)
        val calls = if (dropStorage) nonStorageScriptCalls else scriptCalls
        val cap = 64 +
            (if (includeCss) 7 + css.length else 0) +
            procedural.length + exceptions.length +
            (if (calls != null) 16 + calls.length else 0) +
            (if (notYet) 13 else 0)
        return buildString(cap) {
            append("{\"t\":\"init\"")
            if (includeCss) {
                append(",\"css\":")
                append(css)
            }
            append(",\"procedural\":")
            append(procedural)
            append(",\"exceptions\":")
            append(exceptions)
            append(",\"generichide\":")
            append(generichide)
            if (calls != null) {
                append(",\"script_calls\":")
                append(calls)
            }
            if (notYet) append(",\"again\":true")
            append('}')
        }
    }

    companion object {
        val EMPTY = CosmeticFragments(
            css = "[]",
            procedural = "[]",
            exceptions = "[]",
            generichide = true,
            isEmpty = true,
        )
        val CHECKS_ONLY = CosmeticFragments(
            css = "[]",
            procedural = "[]",
            exceptions = "[]",
            generichide = true,
        )
    }
}

internal class WorldInitReply(val json: String, val exceptions: String? = null)

/** Exact selector lists for isolated hiders of one WebView. The page cannot read or supply these keys. */
internal class WorldExceptions {
    private val entries = LinkedHashMap<String, String>(16, 0.75f, true)
    private var chars = 0

    @Volatile var generation = 0L
        private set

    @Synchronized
    fun clear() {
        generation++
        entries.clear()
        chars = 0
    }

    @Synchronized
    fun remember(expected: Long, exceptions: String): String {
        if (expected == generation) {
            val previous = entries.entries.firstOrNull { it.value == exceptions }?.key
            if (previous != null) {
                entries[previous] // Refresh its LRU position.
                return previous
            }
        }
        val key = "$expected:${UUID.randomUUID()}"
        restore(expected, key, exceptions)
        return key
    }

    @Synchronized
    fun find(expected: Long, key: String): String? = if (generation == expected) entries[key] else null

    fun belongs(expected: Long, key: String): Boolean = generation == expected && key.startsWith("$expected:")

    @Synchronized
    fun restore(expected: Long, key: String, exceptions: String) {
        if (!belongs(expected, key) || exceptions.length > CosmeticBridge.MAX_REPLY_CHARS) return
        if (entries[key] != null) return
        entries[key] = exceptions
        // Small sets can cover more distinct frames without increasing the old worst-case memory limit.
        chars += exceptions.length
        while (entries.size > 64 || chars > 8 * CosmeticBridge.MAX_REPLY_CHARS) {
            chars -= entries.remove(entries.keys.first())!!.length
        }
    }
}
