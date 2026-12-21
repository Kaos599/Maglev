package com.maglev.engine

import android.Manifest
import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.uimanager.UIManagerHelper
import com.maglev.engine.appicon.AppIconManager
import com.maglev.engine.debrid.DebridPart
import com.maglev.engine.browser.filters.FilterStore
import com.maglev.engine.browser.BrowserData
import com.maglev.engine.browser.PrivateProfiles
import com.maglev.engine.browser.HistoryWipe
import com.maglev.engine.browser.MaglevBrowserView
import com.maglev.engine.browser.StreamLinkRefresh
import com.maglev.engine.browser.TabStates
import com.maglev.engine.browser.WebViewSupport
import com.maglev.engine.feeds.FeedScheduler
import com.maglev.engine.host.JsPromise
import com.maglev.engine.host.emitJsEvent
import com.maglev.engine.host.toJsValue
import com.maglev.engine.host.toKotlinList
import com.maglev.engine.host.toKotlinMap
import com.maglev.engine.host.toIntList
import com.maglev.engine.host.toMapList
import com.maglev.engine.host.toStringList
import com.maglev.engine.host.toStringMap
import com.maglev.engine.network.NetworkWatcher
import com.maglev.engine.permissions.PermissionHelper
import com.maglev.engine.platform.PlatformPart
import com.maglev.engine.platform.docpicker.DocumentPicker
import com.maglev.engine.platform.docpicker.DocumentPickerPart
import com.maglev.engine.platform.filesystem.FileSystemPart
import com.maglev.engine.platform.kv.KvStorePart
import com.maglev.engine.platform.network.StreamingFetchPart
import com.maglev.engine.platform.sqlite.SqlitePart
import com.maglev.engine.platform.webbrowser.WebBrowserPart
import com.maglev.engine.platform.work.BackgroundTasksPart
import com.maglev.engine.schedule.ScheduleManager
import com.maglev.engine.share.TrustedShare
import com.maglev.engine.service.Notifications
import com.maglev.engine.storage.SafStorageManager
import com.maglev.engine.storage.StorageManager
import com.maglev.engine.subtitles.SubtitleException
import com.maglev.engine.subtitles.SubtitleFiles
import com.maglev.engine.subtitles.SubtitleZip
import com.maglev.engine.update.AppUpdater
import com.maglev.engine.update.InstallSource
import com.maglev.engine.update.ReleaseFeed
import com.maglev.engine.update.ReleaseSigner
import com.maglev.engine.update.UpdateSchedule
import com.maglev.engine.update.UpdateNotices
import com.maglev.engine.update.UpdateAudit
import com.maglev.engine.update.UpdatePicker
import com.maglev.engine.update.UpdateStore
import com.maglev.engine.videosites.VideoSites
import com.maglev.engine.videosites.signin.SignInCodes
import com.maglev.engine.videosites.signin.SignInCookies
import com.maglev.engine.videosites.signin.SignInException
import com.maglev.engine.videosites.signin.SignInSites
import com.maglev.engine.videosites.signin.SignInSources
import com.maglev.engine.videosites.signin.SignInStore
import com.maglev.engine.videosites.signin.SignInTickets
import com.maglev.engine.videosites.VideoSitesUpdater
import com.maglev.engine.util.Json
import com.maglev.engine.util.ZipEntryText
import kotlinx.coroutines.launch
import java.io.File

/**
 * React Native module `MaglevEngine`. The methods mirror `MaglevEngineApi` in `MaglevEngine.types.ts`.
 * Heavy lifting lives in [EngineHost]; this class only adapts it to JS.
 *
 * Object arguments arrive as ReadableMap and arrays as ReadableArray; answers leave through
 * [JsPromise], which converts Kotlin maps and lists to bridge values.
 */
class MaglevEngineModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext),
    LifecycleEventListener,
    ActivityEventListener {

    companion object {
        const val NAME = "MaglevEngine"
        private const val REQ_PICK_FOLDER = 7421
        private const val REQ_PERMISSION = 7423
    }

    private val context: Context?
        get() = reactApplicationContext.applicationContext

    private val app: Application?
        get() = reactApplicationContext.applicationContext as? Application

    @Volatile
    private var networkWatcher: NetworkWatcher? = null

    private var pendingPick: JsPromise? = null
    /** False for pickFolder (Move): return the folder without making it the default download folder. */
    private var pendingPickSaves = true

    private val splashWatchdog = SplashWatchdog()

    private val platform = PlatformPart({ context }, { reactApplicationContext.currentActivity })
    private val docPicker = DocumentPickerPart({ context }, { reactApplicationContext.currentActivity })
    private val fileSystem = FileSystemPart({ context })
    private val webBrowser = WebBrowserPart({ context }, { reactApplicationContext.currentActivity })
    private val streamingFetch = StreamingFetchPart { name, payload -> reactApplicationContext.emitJsEvent(name, payload) }
    private val kvStore = KvStorePart({ context })
    private val sqlite = SqlitePart({ context })
    private val backgroundTasks = BackgroundTasksPart({ context })
    private val filter = FilterPart({ context })
    private val selfUpdating = SelfUpdatingPart({ context })
    private val debrid = DebridPart({ context })

    override fun getName(): String = NAME

    override fun initialize() {
        reactApplicationContext.addLifecycleEventListener(this)
        reactApplicationContext.addActivityEventListener(this)
        app?.registerActivityLifecycleCallbacks(splashWatchdog)
        app?.registerActivityLifecycleCallbacks(activityLifecycle)
        // Start watching the splash before the first draw: the activity is already made when the module starts.
        reactApplicationContext.currentActivity?.let { splashWatchdog.onActivityCreated(it, null) }
        context?.let {
            // Pull request builds only: WebView inspection over USB for every WebView of the app.
            com.maglev.engine.debug.PrDebugHooks.install(it)
            EngineHost.attach(it)
            // Alarms do not survive a reboot, and the work constraint can change: re-arm on app start.
            ScheduleManager.rearm(it)
            FeedScheduler.apply(it)
            // Ticket images shared from Stats are only needed for one share.
            com.maglev.engine.storage.ViewPng.clean(it)
        }
        EngineHost.emitter = { name, body -> reactApplicationContext.emitJsEvent(name, body) }
        // Learn whether this phone has a working WebView once the main thread is idle after the first frames: loading
        // the provider can block the main thread for hundreds of ms. Whatever needs the answer sooner asks for it itself.
        // The browser screens read the answer once at mount, usually before that probe ran: tell them how it ended.
        WebViewSupport.settledListener = { ok -> reactApplicationContext.emitJsEvent("onWebViewChanged", mapOf("available" to ok)) }
        WebViewSupport.warmWhenIdle()
        FilterStore.listener = { body -> reactApplicationContext.emitJsEvent("onFilterStatus", body) }
        // Not on a phone without a WebView (no browser to block for), nor with little memory: there it loads when the
        // browser first opens.
        context?.let { FilterStore.warmAtStart(it) }
    }

    override fun invalidate() {
        reactApplicationContext.removeLifecycleEventListener(this)
        reactApplicationContext.removeActivityEventListener(this)
        app?.unregisterActivityLifecycleCallbacks(splashWatchdog)
        app?.unregisterActivityLifecycleCallbacks(activityLifecycle)
        networkWatcher?.stop()
        networkWatcher = null
        context?.let { AppIconManager.applyPending(it) }
        EngineHost.emitter = null
        FilterStore.listener = null
        WebViewSupport.settledListener = null
        pendingPick?.resolve(mapOf("ok" to true, "cancelled" to true))
        pendingPick = null
    }

    // "Clear history when I close Maglev": only when the activity is really finishing, not on a rotation.
    private val activityLifecycle = object : Application.ActivityLifecycleCallbacks {
        override fun onActivityDestroyed(activity: Activity) {
            if (activity.isFinishing) {
                context?.let { HistoryWipe.wipeIfArmed(it) }
                // Maglev is closing; drop the slept tabs' page states saved so far.
                TabStates.clear()
            }
        }

        override fun onActivityCreated(activity: Activity, savedInstanceState: android.os.Bundle?) = Unit
        override fun onActivityStarted(activity: Activity) = Unit
        override fun onActivityResumed(activity: Activity) = Unit
        override fun onActivityPaused(activity: Activity) = Unit
        override fun onActivityStopped(activity: Activity) = Unit
        override fun onActivitySaveInstanceState(activity: Activity, outState: android.os.Bundle) = Unit
    }

    override fun onHostResume() {
        AppUpdater.inForeground = true
        EngineHost.onForeground()
    }

    override fun onHostPause() {
        AppUpdater.inForeground = false
        EngineHost.onBackground()
        context?.let { AppIconManager.applyPending(it) }
    }

    override fun onHostDestroy() = Unit

    override fun onNewIntent(intent: Intent) = Unit

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_PICK_FOLDER) handlePickResult(resultCode, data)
        if (requestCode == DocumentPicker.REQUEST_CODE) docPicker.deliver(resultCode, data)
    }

    // NativeEventEmitter requires both of these; observing is switched explicitly, because its
    // removeListeners call carries no event name and the network watcher must stop with the last
    // network listener, not with an unrelated one.
    @ReactMethod
    fun addListener(eventName: String) = Unit

    @ReactMethod
    fun removeListeners(count: Int) = Unit

    // Network changes are pushed only while JS listens.
    @ReactMethod
    fun setNetworkObserving(on: Boolean) {
        if (!on) {
            networkWatcher?.stop()
            return
        }
        val watcher = networkWatcher
            ?: context?.let { c -> NetworkWatcher(c) { n, b -> reactApplicationContext.emitJsEvent(n, b) } }?.also { networkWatcher = it }
        watcher?.start()
    }

    /** Runs [block] on the serialized engine thread and resolves the camelCased result. */
    private fun engine(promise: JsPromise, block: () -> Map<String, Any?>) {
        EngineHost.scope.launch {
            val result = try {
                block()
            } catch (t: Throwable) {
                Json.failure("INTERNAL", t.message ?: "Engine call failed")
            }
            promise.resolve(Json.camelize(result))
        }
    }

    /** Like [engine] but off the serialized thread, for calls that can block for a long time. */
    private fun io(promise: JsPromise, block: () -> Map<String, Any?>) {
        EngineHost.ioScope.launch {
            val result = try {
                block()
            } catch (t: Throwable) {
                Json.failure("INTERNAL", t.message ?: "Engine call failed")
            }
            promise.resolve(Json.camelize(result))
        }
    }

    private fun native(promise: JsPromise, block: () -> String) = engine(promise) { EngineHost.call(block) }

    /**
     * Runs a subtitle call off the main thread. The result resolves; a [SubtitleException]
     * rejects with its error code, anything else rejects `IO`.
     */
    private fun subtitles(promise: JsPromise, block: () -> Any?) {
        EngineHost.ioScope.launch {
            val result: Any? = try {
                block()
            } catch (e: SubtitleException) {
                promise.reject(e.code, e.message ?: e.code, null)
                return@launch
            } catch (t: Throwable) {
                promise.reject("IO", t.message ?: "The subtitle call failed", null)
                return@launch
            }
            promise.resolve(result)
        }
    }

    /** Runs a video-work call off the main thread; its disk writes are synced, so they don't belong on the UI thread. */
    private fun videoWork(promise: JsPromise, block: (android.content.Context) -> Map<String, Any?>) {
        val c = context
        if (c == null) {
            promise.resolve(Json.failure(VideoSites.UNAVAILABLE, "Video sites aren't available in this build."))
            return
        }
        EngineHost.ioScope.launch {
            val result = try {
                block(c)
            } catch (t: Throwable) {
                Json.failure("INTERNAL", t.message ?: "Video work failed")
            }
            promise.resolve(Json.camelize(result))
        }
    }

    /**
     * A read's bridge answer: `{ ok: true, json, readAt?, signIn }`, or `{ ok: false, code, message, details? }` where
     * `details` is the error's `site` and `source` (a sign-in error). Off the main thread.
     */
    private fun videoSitesLookup(promise: JsPromise, readAtOf: String? = null, lookup: (android.content.Context) -> VideoSites.Answer) {
        val c = context
        if (c == null) {
            promise.resolve(Json.failure(VideoSites.UNAVAILABLE, "Video sites aren't available in this build."))
            return
        }
        val arrived = com.maglev.engine.videosites.ReadTiming.now()
        EngineHost.ioScope.launch {
            val result: Map<String, Any?> = try {
                val answer = lookup(c)
                val body = linkedMapOf<String, Any?>("ok" to true, "json" to answer.json)
                if (readAtOf != null) body["readAt"] = VideoSites.readAt(c, readAtOf.trim()) ?: System.currentTimeMillis()
                body["signIn"] = answer.signIn.toMap()
                body
            } catch (e: VideoSites.VideoSitesException) {
                Json.failure(e.code, e.message ?: e.code, e.details())
            } catch (e: com.maglev.engine.videosites.signin.SignInException) {
                val d = linkedMapOf<String, Any?>()
                e.site?.let { d["site"] = it }
                e.source?.let { d["source"] = it.wire }
                Json.failure(e.code, e.code, d)
            } catch (t: Throwable) {
                Json.failure(VideoSites.FAILED, "Couldn't read this video. Try again.")
            }
            promise.resolve(result)
            // The last mark Kotlin can make for a screen's read: the screen shows its qualities after this, and no clock
            // on the JavaScript side reaches logcat in a release build.
            android.util.Log.i(com.maglev.engine.videosites.YouTubePeek.TIMING_TAG, "screen read stage=handed_to_js ms=${com.maglev.engine.videosites.ReadTiming.now() - arrived} bytes=${(result["json"] as? String)?.length ?: 0}")
        }
    }

    /**
     * A sign-in call, off the main thread: [block]'s map comes back with `ok: true`; a sign-in error becomes
     * `{ ok: false, code, message: code, details? }`. Never a cookie name or value, and never a message that isn't a code.
     */
    private fun signInWork(promise: JsPromise, block: (android.content.Context) -> Map<String, Any?>) {
        val c = context
        if (c == null) {
            promise.resolve(Json.failure(VideoSites.UNAVAILABLE, "Video sites aren't available in this build."))
            return
        }
        EngineHost.ioScope.launch {
            val result: Map<String, Any?> = try {
                linkedMapOf<String, Any?>("ok" to true).also { it.putAll(block(c)) }
            } catch (e: com.maglev.engine.videosites.signin.SignInException) {
                val d = linkedMapOf<String, Any?>()
                e.site?.let { d["site"] = it }
                e.source?.let { d["source"] = it.wire }
                Json.failure(e.code, e.code, d)
            } catch (t: Throwable) {
                Json.failure("INTERNAL", t.javaClass.simpleName)
            }
            promise.resolve(result)
        }
    }

    /** Re-reads a found stream's player page and finds a fresh link to the same playlist. Off the main thread; never throws. */
    private fun resolveFreshStreamLink(promise: JsPromise, frameUrl: String, foundUrl: String, userAgent: String, cookie: String?, referer: String?, timeoutMs: Long) {
        EngineHost.ioScope.launch {
            val result: Map<String, Any?> = try {
                StreamLinkRefresh.resolve(frameUrl, foundUrl, userAgent, cookie, referer, timeoutMs)
            } catch (t: Throwable) {
                Json.failure("NETWORK", "Couldn't read the page.")
            }
            promise.resolve(result)
        }
    }

    /** The site an input (a site or a link) means, or SIGN_IN_BAD_SITE. */
    private fun site(input: String?): String = SignInSites.siteOf(input)
        ?: throw SignInException(SignInCodes.BAD_SITE)

    private fun decodeBase64(b64: String): ByteArray = try {
        android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
    } catch (e: IllegalArgumentException) {
        throw SubtitleException("CANT_WRITE", "The subtitle data is not valid")
    }

    private fun requireContext(): Context = context ?: throw SubtitleException("IO", "Module is not attached")

    private fun requestRuntimePermission(
        p: JsPromise,
        permission: String,
        minSdk: Int,
        isNotification: Boolean,
        maxSdk: Int = Int.MAX_VALUE,
    ) {
        val c = context
        if (c == null) {
            p.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
            return
        }
        val applicable = Build.VERSION.SDK_INT >= minSdk && Build.VERSION.SDK_INT <= maxSdk
        val activity = reactApplicationContext.currentActivity as? PermissionAwareActivity
        if (!applicable || activity == null) {
            p.resolve(PermissionHelper.status(c))
            return
        }
        if (isNotification) PermissionHelper.markNotificationsAsked(c)
        activity.requestPermissions(arrayOf(permission), REQ_PERMISSION) { _, _, _ ->
            val status = PermissionHelper.status(c)
            p.resolve(status)
            if (!isNotification) legacyAccessMayHaveChanged(c, status)
            true
        }
    }

    /**
     * On Android 10 and older the default folder is Download/Maglev only while storage access is granted, so the folder's
     * .nomedia and the status the screens hold (read before the grant) must be redone when access changes. It runs from
     * the permission answer and from every permission read (the app reads it on each return to the foreground), so a
     * grant made in system settings is covered too. The last answer is remembered, so a change is acted on once.
     */
    private fun legacyAccessMayHaveChanged(c: Context, status: Map<String, Any?>) {
        val now = status["legacyStorage"] as? String ?: return
        val before = lastLegacyAccess.getAndSet(now)
        if (before == null || before == now) return
        EngineHost.scope.launch {
            com.maglev.engine.storage.GalleryHide.apply(c)
            EngineHost.emitStorageStatus(probeTypes = true)
        }
    }

    private val lastLegacyAccess = java.util.concurrent.atomic.AtomicReference<String?>(null)

    private fun startFolderPicker(promise: JsPromise, saveAsDefault: Boolean, initialPath: String? = null) {
        if (pendingPick != null) {
            promise.resolve(Json.failure("INTERNAL", "A folder picker is already open"))
            return
        }
        val activity: Activity? = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.resolve(Json.failure("INTERNAL", "No visible screen to show the folder picker"))
            return
        }
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
                Intent.FLAG_GRANT_PREFIX_URI_PERMISSION,
        )
        // A document URI, not a tree URI: the picker ignores a tree URI as the starting folder.
        val initial = initialPath?.let { SafStorageManager.documentUriForPath(it) }
        if (initial != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI, initial)
        }
        pendingPick = promise
        pendingPickSaves = saveAsDefault
        try {
            activity.startActivityForResult(intent, REQ_PICK_FOLDER)
        } catch (e: Exception) {
            pendingPick = null
            promise.resolve(Json.failure("INTERNAL", e.message ?: "No folder picker available"))
        }
    }

    private fun handlePickResult(resultCode: Int, data: Intent?) {
        val promise = pendingPick ?: return
        pendingPick = null
        val saves = pendingPickSaves
        val tree: Uri? = data?.data
        val c = context
        if (resultCode != Activity.RESULT_OK || tree == null || c == null) {
            promise.resolve(mapOf("ok" to true, "cancelled" to true))
            return
        }
        // Probing touches the disk, so leave the main thread.
        EngineHost.scope.launch {
            val persisted = SafStorageManager.takePersistablePermission(c, tree)
            val path = SafStorageManager.treeToPosixPath(tree)
            val direct = path != null && StorageManager.probeWritable(File(path))
            val mode = if (direct) "direct" else "staging"
            val name = SafStorageManager.displayName(c, tree)
            if (saves) StorageManager.saveCustomFolder(c, tree.toString(), if (direct) path else null, mode, name)
            if (saves) com.maglev.engine.storage.GalleryHide.apply(c) // the folder changed: re-check the .nomedia
            promise.resolve(
                linkedMapOf(
                    "ok" to true,
                    "uri" to tree.toString(),
                    "displayName" to name,
                    "mode" to mode,
                    "path" to (if (direct) path else null),
                    "permissionPersisted" to persisted,
                ),
            )
            if (saves) EngineHost.emitStorageStatus(probeTypes = true)
        }
    }

@ReactMethod
fun init(configRaw: ReadableMap, promiseRaw: Promise) {
    val config = configRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.init(config) }
}

@ReactMethod
fun shutdown(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.shutdownEngine() }
}

@ReactMethod
fun stopMaglev(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) {
        EngineHost.shutdownFromNotification()
        mapOf("ok" to true)
    }
}

@ReactMethod
fun restartEngine(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.restartEngine() }
}

@ReactMethod
fun resolveMetadata(source: String, timeoutMs: Double, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    // Can block for the full timeout, so it must not hold up the serialized engine thread.
    EngineHost.ioScope.launch {
        try {
            val r = EngineHost.resolveMetadata(source, timeoutMs.toLong())
            promise.resolve(Json.camelize(r))
        } catch (t: Throwable) {
            promise.reject("INTERNAL", t.message ?: "Engine call failed", t)
        }
    }
}

@ReactMethod
fun getResolveActivity(infoHash: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.resolveActivity(infoHash) }
}

@ReactMethod
fun cancelResolve(infoHash: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.cancelResolve(infoHash) }
}

@ReactMethod
fun addTorrent(source: String, optionsRaw: ReadableMap?, promiseRaw: Promise) {
    val options = optionsRaw?.toHashMap()
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.addTorrent(source, options ?: emptyMap()) }
}

@ReactMethod
fun probeUrl(url: String, optionsRaw: ReadableMap?, timeoutMs: Double, promiseRaw: Promise) {
    val options = optionsRaw?.toHashMap()
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.probeUrl(url, options ?: emptyMap(), timeoutMs.toLong()) }
}

@ReactMethod
fun probeStream(url: String, optionsRaw: ReadableMap?, timeoutMs: Double, promiseRaw: Promise) {
    val options = optionsRaw?.toHashMap()
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.probeStream(url, options ?: emptyMap(), timeoutMs.toLong()) }
}

@ReactMethod
fun resolveFreshStreamLink(frameUrl: String, foundUrl: String, userAgent: String, cookie: String?, referer: String?, timeoutMs: Double, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    resolveFreshStreamLink(promise, frameUrl, foundUrl, userAgent, cookie, referer, timeoutMs.toLong())
}

@ReactMethod
fun addDownload(url: String, optionsRaw: ReadableMap?, promiseRaw: Promise) {
    val options = optionsRaw?.toHashMap()
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.addDownload(url, options ?: emptyMap()) }
}

@ReactMethod
fun pauseDownload(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.pauseDownload(id) }
}

@ReactMethod
fun resumeDownload(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.resumeDownload(id) }
}

@ReactMethod
fun resolveExistingDownload(id: String, action: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.resolveExistingDownload(id, action) }
}

@ReactMethod
fun resumeDownloadAnyway(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.resumeDownloadAnyway(id) }
}

@ReactMethod
fun retryDownload(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.retryDownload(id) }
}

@ReactMethod
fun removeDownload(id: String, deleteFiles: Boolean, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.removeDownload(id, deleteFiles) }
}

@ReactMethod
fun refreshDownloadUrl(id: String, url: String, optionsRaw: ReadableMap?, promiseRaw: Promise) {
    val options = optionsRaw?.toHashMap()
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.refreshDownloadUrl(id, url, options ?: emptyMap()) }
}

@ReactMethod
fun setDownloadLimits(id: String, limitsRaw: ReadableMap, promiseRaw: Promise) {
    val limits = limitsRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.setDownloadLimits(id, limits) }
}

@ReactMethod
fun allowLanHost(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.allowLanHost(id) }
}

@ReactMethod
fun openDownload(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.openDownload(id) }
}

@ReactMethod
fun shareDownload(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.shareDownload(id) }
}

@ReactMethod
fun getNetworkState(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.networkState() }
}

@ReactMethod
fun getActiveBlocks(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val list = try {
        EngineHost.activeBlocksList()
    } catch (t: Throwable) {
        emptyList<Map<String, Any?>>()
    }
    promise.resolve(list)
}

@ReactMethod
fun setFollowed(key: String, on: Boolean, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    try {
        EngineHost.setFollowed(key, on)
    } catch (t: Throwable) {
        android.util.Log.w("MaglevEngine", "setFollowed failed", t)
    }
    promise.resolve(null)
}

@ReactMethod
fun getFollowed(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val keys = try {
        EngineHost.followedKeys()
    } catch (t: Throwable) {
        emptyList<String>()
    }
    promise.resolve(keys)
}

@ReactMethod
fun listTorrents(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.listTorrents() }
}

@ReactMethod
fun getDetail(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    native(promise) { NativeCore.nativeGetDetail(id) }
}

@ReactMethod
fun pause(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.call { NativeCore.nativePause(id) }.also { EngineHost.pollNow() } }
}

@ReactMethod
fun resume(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.resumeTorrent(id) }
}

@ReactMethod
fun resumeAnyway(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.resumeAnyway(id) }
}

@ReactMethod
fun recheck(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.call { NativeCore.nativeRecheck(id, true) } }
}

@ReactMethod
fun pauseAll(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    // Counted on this thread: queued on the engine thread it would wait behind a Start all that is still going.
    EngineHost.pauseAllRequested()
    engine(promise) { EngineHost.pauseAll() }
}

@ReactMethod
fun startQueued(rowsRaw: ReadableArray, firstTapPauses: Double?, promiseRaw: Promise) {
    val rows = rowsRaw.toMapList()
    val promise = JsPromise(promiseRaw)
    val pausesBefore = firstTapPauses?.toLong() ?: EngineHost.pauseAllsSoFar()
    engine(promise) { EngineHost.startQueued(rows, pausesBefore) }
}

@ReactMethod
fun setLeaving(keysRaw: ReadableArray, on: Boolean, promiseRaw: Promise) {
    val keys = keysRaw.toStringList()
    val promise = JsPromise(promiseRaw)
    EngineHost.setLeaving(keys, on)
    promise.resolve(null)
}

@ReactMethod
fun resumeAll(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.resumeAll() }
}

@ReactMethod
fun delete(id: String, deleteFiles: Boolean, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.deleteTorrent(id, deleteFiles) }
}

@ReactMethod
fun setIncludedFiles(id: String, indicesRaw: ReadableArray, promiseRaw: Promise) {
    val indices = indicesRaw.toIntList()
    val promise = JsPromise(promiseRaw)
    native(promise) { NativeCore.nativeSetIncludedFiles(id, Json.toJson(indices)) }
}

@ReactMethod
fun setFilePriorities(id: String, prioritiesRaw: ReadableArray, promiseRaw: Promise) {
    val priorities = prioritiesRaw.toMapList()
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.setFilePriorities(id, priorities) }
}

@ReactMethod
fun removeFiles(id: String, indicesRaw: ReadableArray, promiseRaw: Promise) {
    val indices = indicesRaw.toIntList()
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.removeFiles(id, indices) }
}

@ReactMethod
fun reannounce(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.reannounce(id) }
}

@ReactMethod
fun addTrackers(id: String, urlsRaw: ReadableArray, promiseRaw: Promise) {
    val urls = urlsRaw.toStringList()
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.addTrackers(id, urls) }
}

@ReactMethod
fun removeTracker(id: String, url: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.removeTracker(id, url) }
}

@ReactMethod
fun exportTorrent(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.exportTorrent(id) }
}

@ReactMethod
fun shareExportedTorrent(path: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.shareExportedTorrent(path) }
}

@ReactMethod
fun shareViewPng(viewTag: Int, widthPx: Int, fileName: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val ctx = context
    if (ctx == null) {
        promise.resolve(Json.camelize(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")))
        return
    }
    UiThreadUtil.runOnUiThread {
        val result = try {
            val view = UIManagerHelper.getUIManagerForReactTag(reactApplicationContext, viewTag)?.resolveView(viewTag)
            val file = if (view == null) null else com.maglev.engine.storage.ViewPng.write(ctx, view, widthPx, fileName)
            if (file == null) {
                Json.failure("NOT_FOUND", "The ticket couldn't be drawn.")
            } else {
                val err = com.maglev.engine.storage.FileActions.shareLocalFile(ctx, file, "image/png")
                if (err == null) linkedMapOf<String, Any?>("ok" to true) else Json.failure("UNSUPPORTED", err)
            }
        } catch (t: Throwable) {
            Json.failure("INTERNAL", t.message ?: "The ticket couldn't be drawn.")
        }
        promise.resolve(Json.camelize(result))
    }
}

@ReactMethod
fun setGlobalLimits(down: Double, up: Double, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.setGlobalLimits(down.toLong(), up.toLong()) }
}

@ReactMethod
fun applyConfig(configRaw: ReadableMap, promiseRaw: Promise) {
    val config = configRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    native(promise) { NativeCore.nativeApplyConfig(Json.toJson(Json.snakeify(config))) }
}

@ReactMethod
fun getEffectiveConfig(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    native(promise) { NativeCore.nativeGetEffectiveConfig() }
}

@ReactMethod
fun exportDebugLog(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.exportDebugLog() }
}

@ReactMethod
fun readZipEntryText(uri: String, nameContains: String, maxBytes: Double, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) {
        val c = context ?: return@io Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        ZipEntryText.read(c, uri, nameContains, maxBytes.toLong())
    }
}

@ReactMethod
fun shareDebugLog(uri: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.shareDebugLog(uri) }
}

@ReactMethod
fun getPlaybackSupport(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    EngineHost.scope.launch {
        try {
            promise.resolve(CodecProbe.get(context))
        } catch (t: Throwable) {
            promise.reject("INTERNAL", t.message ?: "Engine call failed", t)
        }
    }
}

@ReactMethod
fun getPieceBitfield(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    EngineHost.scope.launch {
        try {
            promise.resolve(EngineHost.pieceBitfield(id))
        } catch (t: Throwable) {
            promise.reject("INTERNAL", t.message ?: "Engine call failed", t)
        }
    }
}

@ReactMethod
fun streamUrl(id: String, fileIndex: Int, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    native(promise) { NativeCore.nativeStreamUrl(id, fileIndex) }
}

@ReactMethod
fun setTorrentLimits(id: String, limitsRaw: ReadableMap, promiseRaw: Promise) {
    val limits = limitsRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.setTorrentLimits(id, limits) }
}

@ReactMethod
fun setTorrentStopWhenDone(id: String, value: Boolean?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.setTorrentStopWhenDone(id, value) }
}

@ReactMethod
fun moveStorage(id: String, targetRaw: ReadableMap, promiseRaw: Promise) {
    val target = targetRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    // Probes the disk and may read free space, so keep it off the serialized engine thread.
    io(promise) { EngineHost.moveStorage(id, target) }
}

@ReactMethod
fun setHealth(id: String, tag: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.setHealth(id, tag) }
}

@ReactMethod
fun scanFileHealth(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.scanFileHealth() }
}

@ReactMethod
fun fileHealth(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.fileHealth(id) }
}

@ReactMethod
fun resolveFiles(id: String, action: String, indicesRaw: ReadableArray, dir: String, promiseRaw: Promise) {
    val indices = indicesRaw.toIntList()
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.resolveFiles(id, action, indices, dir) }
}

@ReactMethod
fun takeOverFiles(id: String, treeUri: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.takeOverFiles(id, treeUri) }
}

@ReactMethod
fun takeOverDownload(id: String, folder: String, treeUri: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.takeOverDownload(id, folder, treeUri) }
}

@ReactMethod
fun cancelTakeOver(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.cancelTakeOver(id) }
}

@ReactMethod
fun openStream(url: String, mime: String, title: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.openStream(url, mime, title) }
}

@ReactMethod
fun version(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    native(promise) { NativeCore.nativeVersion() }
}

@ReactMethod
fun sortPreview(requestRaw: ReadableMap, promiseRaw: Promise) {
    val request = requestRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    native(promise) { NativeCore.nativeSortPreview(Json.toJson(Json.snakeify(request))) }
}

@ReactMethod
fun setSchedule(cfgRaw: ReadableMap, promiseRaw: Promise) {
    val cfg = cfgRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.setSchedule(cfg) }
}

@ReactMethod
fun getScheduleStatus(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) {
        val c = context
        if (c == null) Json.failure("ENGINE_UNAVAILABLE", "Module is not attached") else ScheduleManager.status(c)
    }
}

@ReactMethod
fun setFeedAutomation(cfgRaw: ReadableMap, promiseRaw: Promise) {
    val cfg = cfgRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.setFeedAutomation(cfg) }
}

@ReactMethod
fun getFeedAutomationStatus(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.feedStatus() }
}

@ReactMethod
fun runFeedCheckNow(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.runFeedCheckNow() }
}

@ReactMethod
fun pickDownloadFolder(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    startFolderPicker(promise, saveAsDefault = true)
}

@ReactMethod
fun useDefaultDownloadFolder(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) promise.resolve(mapOf("ok" to true))
    else EngineHost.scope.launch {
        StorageManager.clearCustomFolder(c)
        com.maglev.engine.storage.GalleryHide.apply(c) // the folder changed: re-check the .nomedia
        promise.resolve(mapOf("ok" to true))
        EngineHost.emitStorageStatus(probeTypes = true)
    }
    Unit
}

@ReactMethod
fun pickFolder(initialPath: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    startFolderPicker(promise, saveAsDefault = false, initialPath = initialPath)
}

@ReactMethod
fun getStorageStatus(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.storageStatus() }
}

@ReactMethod
fun folderWritable(path: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.folderWritable(path) }
}

@ReactMethod
fun getFreeSpace(folder: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    io(promise) { EngineHost.freeSpace(folder) }
}

@ReactMethod
fun openFile(id: String, fileIndex: Int, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.openFile(id, fileIndex) }
}

@ReactMethod
fun shareFile(id: String, fileIndex: Int, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.shareFile(id, fileIndex) }
}

@ReactMethod
fun openFolder(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.openFolder(id) }
}

@ReactMethod
fun openOldFolder(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.openOldFolder(id) }
}

@ReactMethod
fun openDefaultFolder(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.openDefaultFolder() }
}

@ReactMethod
fun openDownloadFolder(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.openDownloadFolder(id) }
}

@ReactMethod
fun getPermissionStatus(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    promise.resolve(
        if (c == null) Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        else PermissionHelper.status(c).also { legacyAccessMayHaveChanged(c, it) },
    )
}

@ReactMethod
fun requestNotifications(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    requestRuntimePermission(promise, Manifest.permission.POST_NOTIFICATIONS, Build.VERSION_CODES.TIRAMISU, true)
}

@ReactMethod
fun getAppIcon(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    promise.resolve(
        if (c == null) Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        else mapOf("ok" to true, "id" to AppIconManager.current(c)),
    )
}

@ReactMethod
fun setAppIcon(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val err = AppIconManager.request(id)
    promise.resolve(
        if (err == null) mapOf("ok" to true, "id" to id, "appliesWhenLeaving" to true)
        else Json.failure("INVALID_ARGUMENT", err),
    )
}

@ReactMethod
fun openBatterySettings(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    val err = if (c == null) "Module is not attached" else PermissionHelper.openBatterySettings(c)
    promise.resolve(if (err == null) mapOf("ok" to true) else Json.failure("INTERNAL", err))
}

@ReactMethod
fun openLiveUpdateSettings(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    val err = if (c == null) "Module is not attached" else PermissionHelper.openLiveUpdateSettings(c)
    promise.resolve(if (err == null) mapOf("ok" to true) else Json.failure("INTERNAL", err))
}

@ReactMethod
fun setTransfersOnScreen(onScreen: Boolean, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    context?.let { com.maglev.engine.service.NoticeGate.setTransfersOnScreen(it, onScreen) }
    promise.resolve(mapOf("ok" to true))
}

@ReactMethod
fun takeNeedsYouNote(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    promise.resolve(
        c != null && runCatching {
            Notifications.ensureChannels(c)
            com.maglev.engine.service.NoticeGate.takeMovedNote(c)
        }.getOrDefault(false),
    )
}

@ReactMethod
fun animationsOff(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    val off = c != null && runCatching {
        android.provider.Settings.Global.getFloat(c.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }.getOrDefault(false)
    promise.resolve(off)
}

@ReactMethod
fun openNotificationSettings(channel: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    val err = if (c == null) "Module is not attached" else if (channel == "problems") {
        // "problems" names what the screen asks about; those notices now live on Needs you. With Maglev's
        // notifications off as a whole, a channel page can't turn them on, so the app's own page opens.
        if (!androidx.core.app.NotificationManagerCompat.from(c).areNotificationsEnabled()) Notifications.openAppSettings(c)
        else Notifications.openChannelSettings(c, Notifications.CH_NEEDS_YOU)
    } else {
        Notifications.openChannelSettings(c, channel ?: Notifications.CH_COMPLETED)
    }
    promise.resolve(if (err == null) mapOf("ok" to true) else Json.failure("INTERNAL", err))
}

@ReactMethod
fun requestLegacyStorage(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    // Only API 29 and below use the runtime permission. Newer versions answer "n/a" in the status.
    requestRuntimePermission(promise, Manifest.permission.WRITE_EXTERNAL_STORAGE, 0, false, maxSdk = Build.VERSION_CODES.Q)
}

@ReactMethod
fun consumeTrustedShare(url: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    promise.resolve(TrustedShare.consume(url))
}

@ReactMethod
fun getCookies(url: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    promise.resolve(WebViewSupport.cookies(url))
}

@ReactMethod(isBlockingSynchronousMethod = true)
fun webViewAvailable(): Boolean = WebViewSupport.available(context)

@ReactMethod
fun recheckWebView(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    android.os.Handler(android.os.Looper.getMainLooper()).post {
        val ok = try {
            val was = WebViewSupport.loadedNow()
            WebViewSupport.recheck().also { now ->
                // The start skipped the private-profile sweep while the WebView didn't load. No browser view could
                // exist until now, so the profiles of earlier sessions can go before the first one is made.
                if (now && !was) PrivateProfiles.sweep()
            }
        } catch (_: Throwable) {
            false
        }
        promise.resolve(ok)
    }
}

@ReactMethod(isBlockingSynchronousMethod = true)
fun webViewRestartState(): String = context?.let { WebViewSupport.restartState(it) } ?: "none"

@ReactMethod
fun restartMaglev(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    android.os.Handler(android.os.Looper.getMainLooper()).post {
        if (c != null && WebViewSupport.restartState(c) == "busy") {
            promise.resolve(mapOf("ok" to false, "code" to "BUSY"))
        } else {
            val started = c != null && try {
                WebViewSupport.restartApp(c, reactApplicationContext.currentActivity)
            } catch (t: Throwable) {
                android.util.Log.w("MaglevWebView", "restart failed: ${t.javaClass.simpleName}")
                false
            }
            if (!started) promise.resolve(mapOf("ok" to false, "code" to "FAILED"))
        }
    }
}

@ReactMethod
fun openWebViewSettings(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    promise.resolve(c != null && WebViewSupport.openSettings(c))
}

@ReactMethod
fun getLinkHeaders(url: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    promise.resolve(runCatching { com.maglev.engine.share.LinkSignIn.headersFor(context, url) }.getOrNull() ?: emptyMap<String, Any?>())
}

@ReactMethod
fun clearCookies(urlsRaw: ReadableArray, promiseRaw: Promise) {
    val urls = urlsRaw.toStringList()
    val promise = JsPromise(promiseRaw)
    var removed = 0
    // First through SignInCookies.expire, which also drops the "signed in here" record of each site it touches (the
    // jar those records vouched for is being cleared). It holds no lock while it touches CookieManager.
    runCatching {
        val c = context
        val hosts = urls.mapNotNull { SignInSites.hostOf(it) }.distinct()
        if (c != null && hosts.isNotEmpty()) removed += SignInCookies.expire(c, hosts)
    }
    // Then the page-path pass below, which also reaches cookies on the directories of each link's own path.
    runCatching {
        val cm = WebViewSupport.cookieManager() ?: return@runCatching
        for (url in urls) {
            val parsed = Uri.parse(url)
            val host = parsed.host ?: continue
            val names = cm.getCookie(url)?.split(";")?.map { it.substringBefore("=").trim() }?.filter { it.isNotEmpty() }?.distinct() ?: continue
            val paths = linkedSetOf("/")
            var dir = ""
            for (seg in (parsed.path ?: "").split("/").filter { it.isNotEmpty() }.dropLast(1)) {
                dir += "/$seg"
                paths.add(dir)
            }
            for (name in names) {
                for (path in paths) {
                    cm.setCookie(url, "$name=; Max-Age=0; Path=$path; Secure")
                    cm.setCookie(url, "$name=; Domain=.$host; Max-Age=0; Path=$path; Secure")
                }
                removed++
            }
        }
        cm.flush()
    }
    promise.resolve(removed)
}

@ReactMethod
fun subtitleHash(pathOrUri: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    subtitles(promise) {
        val (hash, bytes) = SubtitleFiles.hash(requireContext(), pathOrUri)
        linkedMapOf("hash" to hash, "bytes" to bytes.toDouble())
    }
}

@ReactMethod
fun saveSubtitle(videoPathOrUri: String, fileName: String, base64: String, replace: Boolean, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    subtitles(promise) {
        val data = decodeBase64(base64)
        val path = SubtitleFiles.save(requireContext(), videoPathOrUri, fileName, data, replace)
        linkedMapOf("path" to path)
    }
}

@ReactMethod
fun unzipSubtitles(base64: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    subtitles(promise) {
        val zip = try {
            android.util.Base64.decode(base64, android.util.Base64.DEFAULT)
        } catch (e: IllegalArgumentException) {
            throw SubtitleException("ARCHIVE_UNSAFE", "This is not a readable zip")
        }
        SubtitleZip.unzip(zip).map {
            linkedMapOf("name" to it.name, "base64" to android.util.Base64.encodeToString(it.bytes, android.util.Base64.NO_WRAP))
        }
    }
}

@ReactMethod
fun verifyListSignature(body: String, sigB64: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    promise.resolve(com.maglev.engine.lists.ListSignature.verify(body, sigB64))
}

@ReactMethod
fun clearBrowserData(optionsRaw: ReadableMap, promiseRaw: Promise) {
    val options = optionsRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        BrowserData.clear(c, null, options["cookies"] == true, options["cache"] == true) { promise.resolve(mapOf("ok" to true)) }
    }
}

@ReactMethod
fun setHistoryWipeOnClose(enabled: Boolean, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        HistoryWipe.setArmed(c, enabled)
        promise.resolve(mapOf("ok" to true))
    }
}

@ReactMethod
fun getHistoryWipeCount(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    promise.resolve(if (c == null) 0 else HistoryWipe.wipeCount(c))
}

@ReactMethod
fun retainTabStates(idsRaw: ReadableArray, promiseRaw: Promise) {
    val ids = idsRaw.toStringList()
    val promise = JsPromise(promiseRaw)
    TabStates.retain(ids)
    promise.resolve(null)
}

@ReactMethod
fun clearTabStates(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    TabStates.clear()
    promise.resolve(null)
}

@ReactMethod
fun setGovernance(rulesRaw: ReadableMap, promiseRaw: Promise) {
    val rules = rulesRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    engine(promise) {
        // Read headless by RestartEntry after a reboot or update, so it lives in SharedPreferences.
        context?.let { RestartPrefs.setResumeAfterRestart(it, rules["resumeAfterRestart"] != false) }
        // Quick share reads these headless, in its own activity.
        context?.let { com.maglev.engine.share.QuickSharePrefs.save(it, rules) }
        // Hide from gallery and automatic retry are read in Kotlin only (never sent to Rust).
        context?.let { c ->
            com.maglev.engine.storage.GalleryHide.save(c, rules)
            AutoRetry.save(c, rules)
            // Downloads in notifications and the big-download switch: read by every poll, so redraw now.
            com.maglev.engine.service.NoticePrefs.save(c, rules)
            EngineHost.pollNow()
            EngineHost.ioScope.launch { com.maglev.engine.storage.GalleryHide.apply(c) }
        }
        EngineHost.setGovernance(
            Governance(
                wifiOnly = rules["wifiOnly"] == true,
                chargingOnly = rules["chargingOnly"] == true,
                batteryCutoffPct = (rules["batteryCutoffPct"] as? Number)?.toInt() ?: 0,
                autoExitOnComplete = rules["autoExitOnComplete"] == true,
                vpnOnly = rules["vpnOnly"] == true,
                seedOnMobileData = rules["seedOnMobileData"] == true,
                boost = com.maglev.engine.network.BoostPrefs.fromRules(rules["boost"]),
            ),
        )
    }
}

@ReactMethod
fun getBoostStatus(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    EngineHost.scope.launch {
        promise.resolve(
            try {
                EngineHost.boostStatus()
            } catch (t: Throwable) {
                linkedMapOf<String, Any?>(
                    "state" to "idle", "downloading" to false, "mobileBps" to 0.0, "usedBytes" to 0.0,
                    "limitBytes" to 0.0, "period" to "day", "mobileConnections" to 0.0,
                )
            },
        )
    }
}

@ReactMethod
fun boostStop(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.boostStop() }
}

@ReactMethod
fun resetBoostCount(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    engine(promise) { EngineHost.resetBoostCount() }
}

@ReactMethod
fun signInStatus(siteOrUrl: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { c -> SignInSources.snapshot(c, site(siteOrUrl)).toMap() }
}

@ReactMethod
fun signInSites(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { c ->
        val sites = SignInStore.listSites(c).map {
            linkedMapOf<String, Any?>("site" to it.site, "status" to SignInSources.status(c, it.site), "addedAt" to it.addedAt.toDouble())
        }
        val file = SignInStore.fileInfo(c)?.let {
            linkedMapOf<String, Any?>(
                "importedAt" to it.importedAt.toDouble(), "sites" to it.sites, "cookies" to it.cookies, "unreadable" to it.unreadable,
            )
        }
        mapOf("sites" to sites, "file" to file)
    }
}

@ReactMethod
fun signInAddSite(siteOrUrl: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { c ->
        val s = site(siteOrUrl)
        SignInStore.addSite(c, s)
        mapOf("site" to s)
    }
}

@ReactMethod
fun signInDeclineSite(siteOrUrl: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { c ->
        SignInStore.declineSite(c, site(siteOrUrl))
        emptyMap()
    }
}

@ReactMethod
fun signInBeginTab(siteOrUrl: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { _ -> mapOf("tabToken" to SignInTickets.beginTab(site(siteOrUrl))) }
}

@ReactMethod
fun signInRecordTab(siteOrUrl: String, tabToken: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { c -> mapOf("recorded" to SignInTickets.recordTab(c, site(siteOrUrl), tabToken)) }
}

@ReactMethod
fun signInTakeTicket(ticket: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { _ -> mapOf("site" to SignInTickets.take(ticket)) }
}

@ReactMethod
fun signInRemoveSite(siteOrUrl: String, signOut: Boolean?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { c ->
        val s = SignInSites.siteOf(siteOrUrl) ?: siteOrUrl.trim().lowercase()
        SignInStore.removeSite(c, s)
        val signedOut = if (signOut == true) SignInCookies.expire(c, listOf(s) + SignInSites.authDomains(s)) else 0
        mapOf("signedOut" to signedOut)
    }
}

@ReactMethod
fun signInImportCookies(contentUri: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { c ->
        val r = SignInStore.importFromUri(c, contentUri)
        mapOf("sites" to r.sites, "cookies" to r.cookies, "skipped" to r.skipped)
    }
}

@ReactMethod
fun signInRemoveCookies(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { c ->
        SignInStore.removeFile(c)
        emptyMap()
    }
}

@ReactMethod
fun browserPrivateIsolation(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    signInWork(promise) { _ -> mapOf("profiles" to PrivateProfiles.supported()) }
}

@ReactMethod
fun videoSitesResolve(url: String, readId: String?, fresh: Boolean?, signIn: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val holder = readId ?: VideoSites.newHolder()
    VideoSites.reserve(holder)
    videoSitesLookup(promise) { VideoSites.read(it, url, holder, fresh == true, null, signIn) }
}

@ReactMethod
fun videoSitesOptions(url: String, readId: String, takeOver: String?, fresh: Boolean?, since: Double?, signIn: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    VideoSites.reserve(readId)
    // The 3-minute limit counts from [since], when the Quick card began the read, so a hand-over doesn't restart it.
    VideoSites.limitRead(readId, since?.toLong())
    // The hand-over, the claim and the cache read are one step under one lock inside resolve.
    videoSitesLookup(promise, readAtOf = url) { VideoSites.read(it, url, readId, fresh == true, takeOver, signIn) }
}

@ReactMethod
fun videoSitesSubtitles(url: String, languagesRaw: ReadableArray, downloadId: String, signIn: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val languages = languagesRaw.toStringList()
    val c = context
    if (c != null) com.maglev.engine.videosites.SubtitleStaging.start(c, url, languages, downloadId, signIn)
    promise.resolve(mapOf("ok" to true))
}

@ReactMethod
fun videoSitesPeek(url: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    EngineHost.ioScope.launch {
        val p = try { com.maglev.engine.videosites.YouTubePeek.peek(url) } catch (t: Throwable) { null }
        promise.resolve(p?.let { mapOf("title" to it.title, "channel" to it.channel, "thumbnail" to it.thumbnail) })
    }
}

@ReactMethod
fun videoSitesCancel(readId: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    promise.resolve(mapOf("ok" to true, "killed" to VideoSites.cancel(readId)))
}

@ReactMethod
fun videoSitesResolvePlaylist(url: String, start: Int?, readId: String?, signIn: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val holder = readId ?: VideoSites.newHolder()
    VideoSites.reserve(holder)
    videoSitesLookup(promise) { VideoSites.readPlaylist(it, url, start ?: 1, holder, signIn) }
}

@ReactMethod
fun videoQueueStart(queueRaw: ReadableMap, promiseRaw: Promise) {
    val queue = queueRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.PlaylistQueue.start(it, queue) }
}

@ReactMethod
fun videoQueueStop(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.PlaylistQueue.stop(it, id) }
}

@ReactMethod
fun linkQueueStart(queueRaw: ReadableMap, promiseRaw: Promise) {
    val queue = queueRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.PlaylistQueue.startLinks(it, queue) }
}

@ReactMethod
fun linkQueueUndo(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.PlaylistQueue.undo(it, id) }
}

@ReactMethod
fun linkQueueGet(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.PlaylistQueue.get(it, id) }
}

@ReactMethod
fun linkShareTake(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.share.LinkShare.take(it, id) }
}

@ReactMethod
fun videoQueueStartAll(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.PlaylistQueue.startAll(it, id) }
}

@ReactMethod
fun videoWorkList(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.VideoWork.list(it) }
}

@ReactMethod
fun videoWorkResume(id: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.VideoWork.resumeHeld(it, id) }
}

@ReactMethod
fun videoWorkDismiss(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) {
        val r = com.maglev.engine.videosites.VideoWork.dismiss(it, id)
        // After the VideoWork step: a dismissed queue's grant ends with it. A kill in between leaves a grant for a
        // queue that doesn't run, which nothing can use and the next start's sweep drops.
        if (r["ok"] == true) com.maglev.engine.videosites.signin.SignInGrants.revokeQueue(it, id)
        r
    }
}

@ReactMethod
fun videoWorkCancel(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.VideoJobs.cancel(it, id) }
}

@ReactMethod
fun videoQueueRetryWithAccount(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.PlaylistQueue.retryWithAccount(it, id) }
}

@ReactMethod
fun videoQueueRetryFailed(id: String, entryId: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { com.maglev.engine.videosites.PlaylistQueue.retryFailed(it, id, entryId) }
}

@ReactMethod
fun videoQueueStopAccount(id: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    videoWork(promise) { c ->
        val running = synchronized(com.maglev.engine.videosites.VideoWork.lock) {
            val q = com.maglev.engine.videosites.VideoWork.load(c, id)
            q != null && q.optString("kind") == "queue" && q.optString("state") == "running"
        }
        // Under SignInFiles.lock, after the VideoWork lock is released: no step holds both.
        if (running && com.maglev.engine.videosites.signin.SignInGrants.revokeQueue(c, id)) {
            mapOf("ok" to true)
        } else {
            Json.failure("INVALID_STATE", "That list isn't using your account.")
        }
    }
}

@ReactMethod
fun videoSitesUpdate(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure(VideoSites.UNAVAILABLE, "Video sites aren't available in this build."))
    } else {
        EngineHost.ioScope.launch {
            val r = VideoSites.update(c, true)
            promise.resolve(linkedMapOf("ok" to true, "status" to r.status, "version" to r.version))
        }
    }
}

@ReactMethod
fun videoSitesVersion(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    promise.resolve(if (c == null) null else VideoSites.versionLabel(c))
}

@ReactMethod
fun videoSitesStatus(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(linkedMapOf("version" to null, "lastCheckAt" to null))
    } else {
        EngineHost.ioScope.launch {
            val last = VideoSites.lastCheck(c)
            promise.resolve(linkedMapOf("version" to VideoSites.versionLabel(c), "lastCheckAt" to (if (last > 0L) last else null)))
        }
    }
}

@ReactMethod
fun videoSitesConfigure(enabled: Boolean, mobileData: Boolean, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    context?.let { VideoSitesUpdater.apply(it, enabled, mobileData) }
    promise.resolve(true)
}

@ReactMethod
fun getInstallSource(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        EngineHost.ioScope.launch {
            val installer = InstallSource.installer(c)
            // signer: "release", "foreign" (signed with another key, so it can't update itself) or "unknown".
            promise.resolve(mapOf("ok" to true, "installer" to installer, "managedBy" to InstallSource.managedBy(installer), "versionCode" to AppUpdater.installedVersionCode(c)?.toDouble(), "signer" to ReleaseSigner.check(c)))
        }
    }
}

@ReactMethod
fun downloadUpdate(url: String, sha256: String, size: Double, requireVpn: Boolean, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        EngineHost.ioScope.launch {
            try {
                promise.resolve(Json.camelize(AppUpdater.download(c, url, sha256, size.toLong(), requireVpn)))
            } catch (t: Throwable) {
                promise.reject("INTERNAL", t.message ?: "Engine call failed", t)
            }
        }
    }
}

@ReactMethod
fun getUpdateNetwork(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    promise.resolve(if (c == null) Json.failure("ENGINE_UNAVAILABLE", "Module is not attached") else AppUpdater.network(c))
}

@ReactMethod
fun cancelUpdateDownload(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    AppUpdater.cancelDownload()
    promise.resolve(mapOf("ok" to true))
}

@ReactMethod
fun installUpdate(path: String, silent: Boolean, sha256: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        EngineHost.ioScope.launch {
            try {
                promise.resolve(Json.camelize(AppUpdater.install(c, path, silent, sha256)))
            } catch (t: Throwable) {
                promise.reject("INTERNAL", t.message ?: "Engine call failed", t)
            }
        }
    }
}

@ReactMethod
fun openInstallPermissionSettings(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    val err = if (c == null) "Module is not attached" else AppUpdater.openInstallPermissionSettings(c)
    promise.resolve(if (err == null) mapOf("ok" to true) else Json.failure("INTERNAL", err))
}

@ReactMethod
fun cleanupUpdates(keepPath: String?, keepSha: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        EngineHost.ioScope.launch {
            AppUpdater.cleanup(c, keepPath, keepSha)
            promise.resolve(mapOf("ok" to true))
        }
    }
}

@ReactMethod
fun postUpdateNotice(kind: String, version: String, path: String?, sha256: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    val known = kind == "available" || kind == "ready"
    if (c != null && known && UpdateSchedule.claimNotice(c, kind, version)) UpdateNotices.show(c, kind, version, path, sha256)
    promise.resolve(if (c != null && known) mapOf("ok" to true) else Json.failure("INVALID_ARGUMENT", "Unknown notice"))
}

@ReactMethod
fun configureUpdates(configRaw: ReadableMap, waitForWifi: Boolean, promiseRaw: Promise) {
    val config = configRaw.toKotlinMap()
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        EngineHost.ioScope.launch {
            UpdateSchedule.apply(c, UpdateSchedule.Config.from(config), waitForWifi)
            promise.resolve(mapOf("ok" to true))
        }
    }
}

@ReactMethod
fun fetchReleases(appVersion: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        EngineHost.ioScope.launch {
            when (val r = ReleaseFeed.fetch(c, appVersion)) {
                is ReleaseFeed.Result.Ok -> promise.resolve(mapOf("ok" to true, "body" to r.body))
                is ReleaseFeed.Result.Failed -> promise.resolve(
                    linkedMapOf("ok" to false, "code" to r.code, "message" to "Couldn't check for updates.", "retryAt" to r.retryAt?.toDouble()),
                )
            }
        }
    }
}

@ReactMethod
fun checkUpdate(appVersion: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        // The installed versionName, not the JS app version: a dev build adds -dev.<run>, which the unsigned list reader must see.
        EngineHost.ioScope.launch {
            try {
                promise.resolve(with(UpdatePicker) { check(c, versionName(c)).toMap() })
            } catch (t: Throwable) {
                promise.reject("INTERNAL", t.message ?: "Engine call failed", t)
            }
        }
    }
}

@ReactMethod
fun checkUpdateUnsigned(appVersion: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        EngineHost.ioScope.launch {
            val r = try { UpdatePicker.checkUnsigned(c, UpdatePicker.versionName(c), UpdatePicker.MODE_MANUAL) } catch (t: Throwable) { UpdatePicker.Result.Failed("NETWORK") }
            promise.resolve(with(UpdatePicker) { r.toMap() })
        }
    }
}

@ReactMethod
fun updateMemory(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        EngineHost.ioScope.launch {
            UpdateStore.clearIfUpdated(c)
            promise.resolve(mapOf("ok" to true, "pulled" to UpdateStore.pulled(c).map { it.toDouble() }, "cantInstall" to UpdateStore.cantInstall(c).map { it.toDouble() }))
        }
    }
}

@ReactMethod
fun takeBackgroundUpdate(promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        EngineHost.ioScope.launch {
            try {
                promise.resolve(UpdateSchedule.takeFound(c))
            } catch (t: Throwable) {
                promise.reject("INTERNAL", t.message ?: "Engine call failed", t)
            }
        }
    }
}

@ReactMethod
fun installStatus(consumeId: Double?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    val c = context
    if (c == null) {
        promise.resolve(Json.failure("ENGINE_UNAVAILABLE", "Module is not attached"))
    } else {
        EngineHost.ioScope.launch {
            try {
                promise.resolve(AppUpdater.installStatus(c, consumeId?.toLong()))
            } catch (t: Throwable) {
                promise.reject("INTERNAL", t.message ?: "Engine call failed", t)
            }
        }
    }
}

@ReactMethod
fun recordUpdateEvent(trigger: String, event: String, from: String, toState: String, code: String?, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    context?.let { UpdateAudit.record(it, trigger, event, from, toState, code) }
    promise.resolve(mapOf("ok" to true))
}

@ReactMethod
fun clearUpdateNotice(kind: String, promiseRaw: Promise) {
    val promise = JsPromise(promiseRaw)
    context?.let { UpdateNotices.clear(it, kind) }
    promise.resolve(mapOf("ok" to true))
}



    // region Platform parts

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun clipboardSet(text: String): Boolean = platform.clipboardSet(text)

    @ReactMethod
    fun clipboardGet(promise: Promise) = platform.clipboardGet(JsPromise(promise))

    @ReactMethod
    fun clipboardHas(promise: Promise) = platform.clipboardHas(JsPromise(promise))

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun haptics(verb: String): Boolean {
        platform.haptics(verb)
        return true
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun setSystemBarsStyle(dark: Boolean): Boolean {
        platform.setSystemBarsStyle(dark)
        return true
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun appConfig(): WritableMap = toJsValue(platform.appConfig()) as WritableMap

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun cryptoRandomBytes(length: Int): WritableArray = toJsValue(platform.cryptoRandomBytes(length)) as WritableArray

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun cryptoSha256Base64(input: String): String = platform.cryptoSha256Base64(input)

    @ReactMethod
    fun secureStoreGet(name: String, promise: Promise) = platform.secureStoreGet(name, JsPromise(promise))

    @ReactMethod
    fun secureStoreSet(name: String, value: String, promise: Promise) = platform.secureStoreSet(name, value, JsPromise(promise))

    @ReactMethod
    fun secureStoreDelete(name: String, promise: Promise) = platform.secureStoreDelete(name, JsPromise(promise))

    @ReactMethod
    fun documentPickerPick(types: ReadableArray, multiple: Boolean, copyToCacheDirectory: Boolean, promise: Promise) =
        docPicker.documentPickerPick(types.toStringList(), multiple, copyToCacheDirectory, JsPromise(promise))

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun fileSystemPaths(): WritableMap = toJsValue(fileSystem.fileSystemPaths()) as WritableMap

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun fileSystemExists(path: String): Boolean = fileSystem.fileSystemExists(path)

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun fileSystemCreate(path: String, overwrite: Boolean, intermediates: Boolean): Boolean =
        fileSystem.fileSystemCreate(path, overwrite, intermediates)

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun fileSystemDelete(path: String): Boolean = fileSystem.fileSystemDelete(path)

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun fileSystemMkdir(path: String, intermediates: Boolean): Boolean = fileSystem.fileSystemMkdir(path, intermediates)

    @ReactMethod
    fun fileSystemReadText(path: String, promise: Promise) = fileSystem.fileSystemReadText(path, JsPromise(promise))

    @ReactMethod
    fun fileSystemWriteText(path: String, text: String, promise: Promise) = fileSystem.fileSystemWriteText(path, text, JsPromise(promise))

    @ReactMethod
    fun fileSystemWriteBytes(path: String, bytes: ReadableArray, promise: Promise) =
        fileSystem.fileSystemWriteBytes(path, bytes.toIntList(), JsPromise(promise))

    @ReactMethod
    fun fileSystemDownload(url: String, targetPath: String, idempotent: Boolean, promise: Promise) =
        fileSystem.fileSystemDownload(url, targetPath, idempotent, JsPromise(promise))

    @ReactMethod
    fun webBrowserOpen(url: String, promise: Promise) = webBrowser.webBrowserOpen(url, JsPromise(promise))

    @ReactMethod
    fun streamFetchStart(id: String, url: String, method: String, headers: ReadableMap, body: String?, promise: Promise) {
        JsPromise(promise).resolve(streamingFetch.streamFetchStart(id, url, method, headers.toStringMap(), body))
    }

    @ReactMethod
    fun streamFetchAbort(id: String, promise: Promise) {
        JsPromise(promise).resolve(streamingFetch.streamFetchAbort(id))
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun kvGet(key: String): String? = kvStore.kvGet(key)

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun kvSet(key: String, value: String): Boolean {
        kvStore.kvSet(key, value)
        return true
    }

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun kvRemove(key: String): Boolean {
        kvStore.kvRemove(key)
        return true
    }

    @ReactMethod
    fun sqliteOpen(name: String, promise: Promise) {
        JsPromise(promise).resolve(sqlite.sqliteOpen(name))
    }

    @ReactMethod
    fun sqliteExec(id: Int, sql: String, promise: Promise) {
        sqlite.sqliteExec(id, sql)
        JsPromise(promise).resolve(null)
    }

    @ReactMethod
    fun sqliteRun(id: Int, sql: String, params: ReadableArray, promise: Promise) {
        JsPromise(promise).resolve(sqlite.sqliteRun(id, sql, params.toKotlinList()))
    }

    @ReactMethod
    fun sqliteAll(id: Int, sql: String, params: ReadableArray, promise: Promise) {
        JsPromise(promise).resolve(sqlite.sqliteAll(id, sql, params.toKotlinList()))
    }

    @ReactMethod
    fun sqliteClose(id: Int, promise: Promise) {
        sqlite.sqliteClose(id)
        JsPromise(promise).resolve(null)
    }

    @ReactMethod
    fun backgroundTaskRegister(task: String, intervalMinutes: Double, promise: Promise) {
        backgroundTasks.backgroundTaskRegister(task, intervalMinutes)
        JsPromise(promise).resolve(null)
    }

    @ReactMethod
    fun backgroundTaskUnregister(task: String, promise: Promise) {
        backgroundTasks.backgroundTaskUnregister(task)
        JsPromise(promise).resolve(null)
    }

    @ReactMethod
    fun backgroundTaskIsRegistered(task: String, promise: Promise) {
        JsPromise(promise).resolve(backgroundTasks.backgroundTaskIsRegistered(task))
    }

    @ReactMethod
    fun filtersConfigure(config: ReadableMap, promise: Promise) = filter.filtersConfigure(config.toKotlinMap(), JsPromise(promise))

    @ReactMethod
    fun filtersStatus(promise: Promise) = filter.filtersStatus(JsPromise(promise))

    @ReactMethod
    fun filtersUpdateNow(background: Boolean?, promise: Promise) = filter.filtersUpdateNow(background, JsPromise(promise))

    @ReactMethod(isBlockingSynchronousMethod = true)
    fun listsConfigure(enabled: Boolean): Boolean = selfUpdating.listsConfigure(enabled)

    @ReactMethod
    fun videoSitesReport(promise: Promise) = selfUpdating.videoSitesReport(JsPromise(promise))

    @ReactMethod
    fun debridAccounts(promise: Promise) = debrid.debridAccounts(JsPromise(promise))

    @ReactMethod
    fun debridConnectStart(service: String, promise: Promise) = debrid.debridConnectStart(service, JsPromise(promise))

    @ReactMethod
    fun debridConnectPoll(service: String, promise: Promise) = debrid.debridConnectPoll(service, JsPromise(promise))

    @ReactMethod
    fun debridConnectCancel(service: String, promise: Promise) = debrid.debridConnectCancel(service, JsPromise(promise))

    @ReactMethod
    fun debridSaveKey(service: String, key: String, promise: Promise) = debrid.debridSaveKey(service, key, JsPromise(promise))

    @ReactMethod
    fun debridDisconnect(service: String, promise: Promise) = debrid.debridDisconnect(service, JsPromise(promise))

    @ReactMethod
    fun debridRefreshAccount(service: String, promise: Promise) = debrid.debridRefreshAccount(service, JsPromise(promise))

    @ReactMethod
    fun debridCheck(service: String, source: String, promise: Promise) = debrid.debridCheck(service, source, JsPromise(promise))

    @ReactMethod
    fun addDebridTorrent(source: String, options: ReadableMap?, promise: Promise) =
        debrid.addDebridTorrent(source, options?.toHashMap(), JsPromise(promise))

    @ReactMethod
    fun debridJobAction(id: String, action: String, promise: Promise) = debrid.debridJobAction(id, action, JsPromise(promise))

    @ReactMethod
    fun debridChooseFiles(id: String, filesJson: String, promise: Promise) = debrid.debridChooseFiles(id, filesJson, JsPromise(promise))

    @ReactMethod
    fun debridToTorrent(id: String, promise: Promise) = debrid.debridToTorrent(id, JsPromise(promise))

    @ReactMethod
    fun debridRefreshLink(id: String, promise: Promise) = debrid.debridRefreshLink(id, JsPromise(promise))

    // endregion

    // region Browser view commands

    /**
     * Runs a command of the browser view on the view with [tag], on the UI thread where the view's
     * methods belong. A promise command (resetFound, followRedirect, openApp, findInPage, findNext,
     * clearFind) settles through [view]'s own answer; the others resolve once the call returns.
     */
    @ReactMethod
    fun browserCommand(tag: Int, command: String, args: ReadableMap?, promiseRaw: Promise) {
        val promise = JsPromise(promiseRaw)
        val values = args?.toHashMap() ?: emptyMap()
        UiThreadUtil.runOnUiThread {
            val view = UIManagerHelper.getUIManagerForReactTag(reactApplicationContext, tag)?.resolveView(tag) as? MaglevBrowserView
            if (view == null) {
                promise.reject("VIEW_GONE", "The browser was closed.", null)
                return@runOnUiThread
            }
            try {
                when (command) {
                    "goBack" -> view.goBack()
                    "goForward" -> view.goForward()
                    "reload" -> view.reload()
                    "stop" -> view.stop()
                    "loadUrl" -> view.loadTyped(values["url"] as? String ?: "")
                    "setVisitExempt" -> view.setVisitExempt(values["on"] == true)
                    "openAnyway" -> view.openAnyway(values["url"] as? String ?: "")
                    "forgetPage" -> view.forgetPage()
                    "scan" -> view.scan()
                    "resetFound" -> view.resetFound(promise)
                    "clearData" -> view.clearData(values["cookies"] == true, values["cache"] == true)
                    "followRedirect" -> view.followRedirect(values["url"] as? String ?: "", promise)
                    "openApp" -> view.openApp(values["url"] as? String ?: "", promise)
                    "clearHistoryList" -> view.clearHistoryList()
                    "clearSiteStorage" -> view.clearSiteStorage()
                    "findInPage" -> view.findInPage(values["query"] as? String ?: "", promise)
                    "findNext" -> view.findNext(values["forward"] == true, promise)
                    "clearFind" -> view.clearFind(promise)
                    else -> promise.reject("INVALID_ARGUMENT", "Unknown browser command: $command", null)
                }
                if (command !in setOf("resetFound", "followRedirect", "openApp", "findInPage", "findNext", "clearFind")) {
                    promise.resolve(null)
                }
            } catch (t: Throwable) {
                promise.reject("INTERNAL", t.message ?: "The browser command failed", t)
            }
        }
    }

    // endregion
}
