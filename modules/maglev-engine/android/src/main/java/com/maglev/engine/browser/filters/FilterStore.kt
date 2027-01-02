package com.maglev.engine.browser.filters

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.SharedPreferences
import android.os.BatteryManager
import android.os.SystemClock
import android.util.Log
import com.maglev.engine.NativeCore
import com.maglev.engine.browser.BrowserGovernance
import com.maglev.engine.lists.ListsUpdater
import com.maglev.engine.service.MaglevTorrentService
import com.maglev.engine.service.NoticeGate
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.util.concurrent.CancellationException
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The browser's filter engine on the Kotlin side: the lists switched on, the generations on disk, the epoch, the swap
 * lock, the compile budget, the count of tries at start, and the update pipeline. Rust holds the engine pages read
 * (`native/maglev-core/src/filters`). Each step below is one action of `specs/filter-lists/FilterLists.tla`, named in
 * its comment; the model's rules are what this must keep.
 *
 * On disk, in `filesDir/browser/filters/`:
 * ```
 * gen-<n>/lists/<id>.txt   one generation: the list texts
 * gen-<n>/engine.bin       and the engine compiled from exactly the lists in manifest.json "engine"
 * gen-<n>/manifest.json    each text's "Updated" time, validators, rule counts and checksum
 * current                  names the generation in use; replaced with one atomic rename, under the lock
 * tries                    compiles started at start since an engine last went live
 * staging-<epoch>/         a job's texts and engine; deleted at every start and when the job is given up
 * kept/<id>.txt            texts set aside when the APK's took over at start ([keepTextsLocked]), and a manifest.json naming their lists
 * ```
 * A generation is whole before the rename of `current` and after it, so Android can close Maglev at any step.
 *
 * Every job reads the epoch when it starts. A switch, a page that stopped waiting, or a compile that failed or ran out
 * of time adds one, so every running job is stale: a compile in Rust can't be stopped, but its result can only go
 * live under [lock] while its epoch is still the current one, so a stale job deletes its files and ends.
 */
object FilterStore {
    /**
     * The longest a page waits for an engine, and the longest a compile pages wait for (at start, or after a switch)
     * may take before it counts as failed. The APK's texts are the exception: they compile with no limit.
     */
    const val BUDGET_MS = 10_000L
    /**
     * The longest the compile of a first download or an update may take. No page waits for one: pages keep the engine
     * in use until the new one goes live (a page that does wait, after a switch made meanwhile, still gives up after
     * [BUDGET_MS]). With the page's 10 s here, a slow phone threw away every compile of a list switched on, so the list
     * was downloaded and compiled again at every start and never went live. This only ends a compile that never would.
     */
    private const val BACKGROUND_BUDGET_MS = 120_000L
    /**
     * The most compiles that run in Rust at once, given-up ones included. Each holds every list's rules (58 to 200 MB),
     * and a run of switches gave up one compile after another, each still running, until a 2 GB phone closed Maglev.
     */
    private const val MAX_RUST_COMPILES = 2
    private const val DEBOUNCE_MS = 500L
    /** Starts whose compile never finished before the APK's texts are used instead. */
    private const val MAX_TRIES = 2
    /** The share of unreadable lines a catalog list's first download may have. */
    private const val FIRST_CATALOG_UNREADABLE = 0.25
    private const val DAY_MS = 24 * 60 * 60 * 1000L

    /** The longest [deferredUpdate] waits for a first page; with no browser page by then it goes on. */
    private const val FIRST_PAGE_WAIT_MS = 60_000L
    private const val TAG = "MaglevFilters"
    private const val PREFS = "maglev_filters"
    private const val RESOURCES_ASSET = "filter-resources.json"
    private const val ASSETS = "filters"

    /** One list's text in a generation. */
    private data class Meta(
        val updatedAt: Long?,
        val etag: String?,
        val lastModified: String?,
        val rules: Int,
        val bad: Int,
        val sha: String,
        /** The text came with the APK, so it is as old as the build. */
        val apk: Boolean = false,
    ) {
        fun toJson(): JSONObject = JSONObject().put("updatedAt", updatedAt ?: JSONObject.NULL)
            .put("etag", etag ?: JSONObject.NULL).put("lastModified", lastModified ?: JSONObject.NULL)
            .put("rules", rules).put("bad", bad).put("sha", sha).put("apk", apk)

        companion object {
            fun of(o: JSONObject) = Meta(
                if (o.isNull("updatedAt")) null else o.optLong("updatedAt"),
                if (o.isNull("etag")) null else o.optString("etag"),
                if (o.isNull("lastModified")) null else o.optString("lastModified"),
                o.optInt("rules"), o.optInt("bad"), o.optString("sha"), o.optBoolean("apk"),
            )
        }
    }

    /** A generation: its folder, its texts ([lists], the model's `have`) and the lists its engine holds. */
    private class Gen(val dir: File, val lists: Map<String, Meta>, val engine: Set<String>) {
        val have: Set<String> get() = lists.keys
        fun text(id: String) = File(File(dir, "lists"), "$id.txt")
        val engineFile get() = File(dir, "engine.bin")
    }

    /** What the checks made of one downloaded text: used, refused (and why it matters to the row), or held back. */
    private sealed class Checked {
        /** [changed] is false when its rules are the ones in use: only comments or unreadable lines differ. */
        class Ok(val rules: Int, val bad: Int, val changed: Boolean) : Checked()
        object Refused : Checked()
        /** Not wrong, only a bigger change than the copy in use's age explains: the copy stays and nothing is shown. */
        object Held : Checked()
    }

    /** A list text that passed its checks, waiting in a staging folder. [at]: its "Updated" time, when not the moment it goes live. */
    private class Staged(val meta: Meta, val at: Long? = null)

    // java.lang.Object, not Any: pages wait on it (wait/notifyAll) for the engine they need.
    private val lock = java.lang.Object()
    private var app: Context? = null
    private var started = false
    /** The first engine's load or compile has been started (see [prepare]). */
    @Volatile private var loadStarted = false
    private var epoch = 0L
    @Volatile private var active: Gen? = null

    /** Moves each time an engine goes live, so what was worked out from the old one (the cosmetic cache) is dropped. */
    @Volatile var engineSerial = 0L
        private set
    private var enabled: Set<String> = FilterCatalog.bundledIds
    private var custom: Map<String, String> = emptyMap()
    /** The switched-on lists of uBlock Origin's catalog: id to (address, format). Sent by JS and saved with the switches. */
    private var catalog: Map<String, Pair<String, String>> = emptyMap()
    /** Catalog lists Maglev switched on itself (not a tap): their first download that fails is retried, not undone. */
    private var quiet: Set<String> = emptySet()
    /** The current epoch's job: idle, fetch, compile or test. */
    private var job = "idle"
    private var jobKind = ""
    /** The running compile is of the APK's texts alone, which CI proved build (the model's FloorCompile). */
    private var jobFloor = false
    /** The APK's texts themselves failed to compile (only a broken build can do that): pages show "Blocking couldn't start". */
    private var floorFailed = false
    /**
     * Compiles running in Rust, given-up ones (zombies, which can't be stopped) included; never more than
     * [MAX_RUST_COMPILES]. A compile that would be one more waits for one to end (see [compileRound]).
     */
    private var rustCompiles = 0
    private var want: Set<String> = emptySet()
    private var downloading: Set<String> = emptySet()
    /** The lists the running fetch job still asks for or has staged (the model's `todo` and `staged`), so [comingLocked] can tell. */
    private var fetching: Set<String> = emptySet()
    /**
     * A first download that didn't work: `download` (a host didn't answer), `refused` (its text failed a check) or
     * `load` (the engine refused to compile with it: the list itself, never a timeout or a file error). `load` is
     * saved, and goes only when that list is switched on again or goes live; the others last for this process.
     */
    private var failedFirst: Map<String, String> = emptyMap()
    /**
     * Per list not in the engine: its compiles that ended for a reason other than the list itself, and how long it waits.
     * Each is counted when it starts and saved at once, so a slow phone can't download and compile the same list at every
     * start. Cleared when the list goes live or is tapped on.
     */
    private var retry: Map<String, SetAside.Tries> = emptyMap()
    /** The epoch whose compile counted a try, and each list's [retry] before it, so a switch that cancels it can take it back. */
    private var counted: Pair<Long, Map<String, SetAside.Tries?>>? = null
    private var failedUpdate: Set<String> = emptySet()
    /**
     * Switched-on lists the APK doesn't carry, which were in use until the APK's texts took over at start: each stays
     * here until it is live again or switched off. The value is its text set aside in `kept/`, or null when that was lost
     * and the list needs a download. A compile that fails never switches one off ([revertLocked]).
     */
    private var kept: Map<String, Meta?> = emptyMap()
    private var keptRead = false
    /** Updates that wait in [awaitTurnLocked]. */
    private var updatesWaiting = 0
    /** The lists in [kept] that Update now was tapped for and that weren't tried since: they don't wait. */
    private var asked: Set<String> = emptySet()
    /** Lists switched on whose first download is held back by Wi-Fi only, VPN only or "Update lists automatically". */
    private var waiting: Set<String> = emptySet()
    private var reverted: List<String>? = null
    private var revertCount = 0
    private var lastUpdate: Map<String, Any?>? = null

    /** Receives every status change (the module sends it to JS as `onFilterStatus`). */
    @Volatile var listener: ((Map<String, Any?>) -> Unit)? = null

    private val pool = Executors.newCachedThreadPool { r -> Thread(r, "maglev-filters").apply { isDaemon = true } }
    private val timer = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "maglev-filters-timer").apply { isDaemon = true } }
    private var pendingApply: ScheduledFuture<*>? = null
    /** The switches [pendingApply] will apply, so a page can apply them at once instead of waiting out the debounce. */
    private var pendingNext: Set<String>? = null

    private fun root(c: Context) = File(c.filesDir, "browser/filters")

    // region Start (the model's Start and Load)

    /** Loads or compiles the first engine in the background, once per process. Safe from any thread. */
    fun warm(context: Context) = prepare(context, load = true, deferred = true)

    /** Counted down by the first page that finished loading in this process; the 2 GB phone's own update waits for it. */
    private val firstPage = java.util.concurrent.CountDownLatch(1)

    /**
     * A page finished loading in the browser: from the first one on, [deferredUpdate] may start, and the quick fixes are
     * checked when they are due. [blocking]: Block ads is on in the page's view; with it off, no page would use a newer
     * fix, and building every list again would be for nothing. Safe from any thread, and cheap enough for every page.
     */
    fun pageFinished(blocking: Boolean) {
        firstPage.countDown()
        if (blocking) quickFixesSoon()
    }

    /** Settings shows live rule counts. On low-memory phones leave the engine for the browser or a manual update. */
    fun warmForSettings(context: Context) {
        val c = context.applicationContext
        val load = com.maglev.engine.browser.WebViewSupport.available(c) && !com.maglev.engine.browser.WebViewSupport.lowMemory(c)
        prepare(context, load, deferred = true)
    }

    /** [deferred] is false when [update] itself asked for the load: that run is the update, so none is added to it. */
    private fun prepare(context: Context, load: Boolean, deferred: Boolean) {
        // A low-memory warm-up can also arrive while a browser-triggered load owns the swap lock.
        if (loadStarted) return
        synchronized(lock) {
            if (!started) {
                started = true
                app = context.applicationContext
                readPrefs(context.applicationContext)
            }
            if (!load || loadStarted) return
            loadStarted = true
        }
        if (!NativeCore.loaded) return
        pool.execute {
            try {
                startUp()
            } catch (t: Throwable) {
                Log.w(TAG, "start failed: ${t.message}")
                synchronized(lock) { if (active == null && job == "idle") startCompileLocked("start", floor = true) }
            }
            if (!deferred) return@execute
            try {
                deferredUpdate()
            } catch (t: Throwable) {
                Log.w(TAG, "deferred list update skipped: ${t.message}")
            }
        }
    }

    /**
     * A phone with little memory ends a background update with `WAITS_FOR_BROWSER` until the engine is loaded, and the
     * daily job rarely finds it loaded. So the first load in a process runs one update when the lists are over a day
     * old, "Update lists automatically" is on, the link isn't metered and no earlier run was lost to a kill. It runs on
     * the load's own thread, once per process ([prepare]), after the first page finished loading (a page that waits on
     * the engine must not compete with a fetch and a compile), and never when an update asked for the load.
     */
    private fun deferredUpdate() {
        val c = app ?: return
        if (!com.maglev.engine.browser.WebViewSupport.lowMemory(c) || !ListsUpdater.autoOn(c)) return
        try {
            firstPage.await(FIRST_PAGE_WAIT_MS, java.util.concurrent.TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            return
        }
        val hold = ListsUpdater.holdReason(c)
        if (hold != null && hold != ListsUpdater.LOW_RAM_WAIT) return
        // Freshness is read once nothing else is building or updating: an update that ran meanwhile has moved it.
        synchronized(lock) {
            if (!awaitTurnLocked()) return
            val now = System.currentTimeMillis()
            // Exclude fastRefresh lists so 8-hour quick-fix updates never keep maxOrNull() < DAY_MS and starve daily lists.
            val newest = readCurrent(root(c))?.lists
                ?.filterKeys { id -> FilterCatalog.builtIn(id)?.fastRefresh != true }
                ?.values?.mapNotNull { it.updatedAt }?.maxOrNull()
            // A list's own time stays old after a fallback copy or an answer that changed nothing, so the last run counts too.
            val checked = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong("checkedAt", 0L)
            val fresh = listOfNotNull(newest, checked).any { it <= now && now - it < DAY_MS }
            if (fresh || metered(c)) {
                // No update after all: the lists set aside, which let it go first, may go on.
                startAsideLocked()
                return
            }
        }
        ListsUpdater.markRun(c, true)
        try {
            update(c, background = true)
        } finally {
            ListsUpdater.markRun(c, false)
        }
    }

    private fun startUp() {
        val c = app ?: return
        val root = root(c)
        root.mkdirs()
        // Staging left by a process Android closed: the generation in use is whole without it.
        root.listFiles()?.forEach { if (it.name.startsWith("staging-")) it.deleteRecursively() }
        loadResources(c)
        val gen = readCurrent(root)
        root.listFiles()?.forEach { if (it.isDirectory && it.name.startsWith("gen-") && it != gen?.dir) it.deleteRecursively() }
        val hasEngineFile = gen != null && gen.engineFile.isFile
        var loaded = false
        var unusableCode: String? = null
        // The model's Load is one step: checking the switches, verifying nothing else started, loading engine.bin,
        // or falling back to a compile are all under one lock, so Rust never holds an engine that Kotlin doesn't
        // know about and a concurrent switch cannot slip in between check and load.
        synchronized(lock) {
            loadKeptLocked(c)
            dropKeptLocked(kept.keys - enabled)
            // A page that waited a whole budget may already have started the APK's texts.
            if (active != null || job != "idle") return
            // engine.bin is loaded only when it was built from exactly the lists switched on now.
            if (gen != null && hasEngineFile && gen.engine == (enabled intersect gen.have)) {
                val r = JSONObject(NativeCore.nativeFiltersLoad(gen.engineFile.path, -1))
                if (r.optBoolean("ok")) {
                    active = gen
                    engineSerial++
                    writeTries(c, 0)
                    // Android closed Maglev between the swap that brought these lists back and this.
                    dropKeptLocked(gen.have)
                    afterLiveLocked()
                    lock.notifyAll()
                    loaded = true
                } else {
                    unusableCode = r.optString("code")
                }
            }
            if (!loaded) {
                val tries = readTries(c)
                if (gen == null || tries >= MAX_TRIES) {
                    // First launch has only the APK's texts; after two starts that never finished compiling, the stored
                    // texts are left alone and the APK's are used.
                    if (gen == null) writeTries(c, minOf(tries + 1, MAX_TRIES))
                    startCompileLocked("start", floor = true)
                } else {
                    writeTries(c, tries + 1)
                    startCompileLocked("start", floor = false, base = gen)
                }
            }
        }
        if (unusableCode != null) {
            Log.i(TAG, "engine.bin not usable ($unusableCode), compiling the stored texts")
        }
        if (loaded && gen != null) {
            Log.i(TAG, "engine loaded: ${gen.engine.size} lists")
        }
        emit()
    }

    private fun readCurrent(root: File): Gen? = try {
        val name = File(root, "current").readText().trim()
        val dir = File(root, name)
        if (!name.startsWith("gen-") || !dir.isDirectory) null else readGen(dir)
    } catch (_: Exception) {
        null
    }

    private fun readGen(dir: File): Gen? = try {
        val m = JSONObject(File(dir, "manifest.json").readText())
        val lists = LinkedHashMap<String, Meta>()
        val lo = m.getJSONObject("lists")
        for (k in lo.keys()) if (File(File(dir, "lists"), "$k.txt").isFile) lists[k] = Meta.of(lo.getJSONObject(k))
        val ea = m.getJSONArray("engine")
        Gen(dir, lists, (0 until ea.length()).map { ea.getString(it) }.toSet())
    } catch (_: Exception) {
        null
    }

    // endregion

    // region Pages (RequestPage, OpenPage, PageTimeOut)

    /** An engine built from the lists switched on now is in use (the model's CanOpen). */
    private fun canOpenLocked(): Boolean {
        val a = active ?: return false
        return a.engine == (enabled intersect a.have)
    }

    /**
     * Called for every main-frame request before anything else. Waits for an engine built from the lists switched on
     * now, at most one budget. Then, with an engine in use, the change being applied is given up (the switches go
     * back) and the page opens on it; with none, Maglev drops to the APK's texts and keeps waiting for them as long as
     * they compile. Returns false only when they failed (a broken build): the page shows "Blocking couldn't start",
     * never an unblocked page.
     */
    fun awaitPage(context: Context): Boolean {
        if (!NativeCore.loaded) return true
        warm(context)
        // A switch still inside its 500 ms debounce applies now: a page opened right after a list is switched off must
        // not use that list.
        val next = synchronized(lock) {
            val n = pendingNext
            if (n != null) {
                pendingApply?.cancel(false)
                pendingApply = null
                pendingNext = null
            }
            n
        }
        if (next != null) applySwitches(next)
        var gaveUp = false
        synchronized(lock) {
            // "Try again" after the APK's texts failed: one more try of them.
            if (active == null && job == "idle" && floorFailed) {
                floorFailed = false
                startCompileLocked("start", floor = true)
            }
            var deadline = System.currentTimeMillis() + BUDGET_MS
            while (!canOpenLocked()) {
                val left = deadline - System.currentTimeMillis()
                if (left > 0) {
                    lock.wait(left)
                    continue
                }
                if (active != null) {
                    // PageTimeOut with an engine in use.
                    Log.w(TAG, "a page waited one budget for $jobKind; giving the change up")
                    giveUpLocked()
                    undoLocked()
                    gaveUp = true
                    break
                }
                if (floorFailed) return false
                if (jobFloor && (job == "compile" || job == "test")) {
                    // The APK's texts are compiling and that never gives up (it is the only thing below them), so the
                    // page keeps waiting. Another page that woke at the same moment lands here too, right after the
                    // first one started that compile.
                    deadline = System.currentTimeMillis() + BUDGET_MS
                    continue
                }
                // PageTimeOut at start: the APK's texts, and one more budget.
                giveUpLocked()
                startCompileLocked("start", floor = true)
                deadline = System.currentTimeMillis() + BUDGET_MS
            }
        }
        if (gaveUp) emit()
        return true
    }

    /** True when [awaitPage] would return at once: an engine built from the lists switched on now is in use. */
    fun ready(): Boolean {
        if (!NativeCore.loaded) return true
        if (active == null) return false
        return synchronized(lock) { pendingNext == null && canOpenLocked() }
    }

    /** One request against the engine in use: 1 block, 0 allow, 2 a block overridden by an exception, -1 no engine, -2 an address it can't read. */
    fun check(url: String, sourceUrl: String, type: String, method: String): Int {
        val result = verdict(url, sourceUrl, type, method)
        return if (result == FilterVerdict.REDIRECT) FilterVerdict.BLOCK else result
    }

    /** Both ambiguous types must see the same engine, including when an update goes live. */
    internal fun candidates(url: String, sourceUrl: String, types: List<String>, method: String): FilterVerdict.Match {
        val pair = when {
            types.size != 2 -> null
            types[0] == "media" && types[1] == "xmlhttprequest" -> "media,xmlhttprequest"
            types[0] == "other" && types[1] == "xmlhttprequest" -> "other,xmlhttprequest"
            types[0] == "xmlhttprequest" && types[1] == "other" -> "xmlhttprequest,other"
            else -> null
        }
        return if (pair != null) FilterVerdict.paired(types, verdict(url, sourceUrl, pair, method))
            else FilterVerdict.candidates(types) { verdict(url, sourceUrl, it, method) }
    }

    internal fun verdict(url: String, sourceUrl: String, type: String, method: String): Int {
        if (!NativeCore.loaded) return -1
        return try {
            NativeCore.nativeFiltersCheck(url, sourceUrl, type, method)
        } catch (_: Throwable) {
            -1
        }
    }

    /**
     * Gives the engine the scriptlet and redirect resources the APK carries (`assets/filter-resources.json`, built in CI), so
     * every engine compiled or loaded afterwards has them. Missing is fine: scriptlets then inject nothing and a
     * `$redirect` is a plain block. Runs before the first engine load.
     */
    private fun loadResources(c: Context) {
        try {
            // Keep APK assets out of backups. Re-extract after an install or if the cached copy is unreadable.
            val dest = File(c.noBackupFilesDir, "filter-resources.json")
            val apk = File(c.applicationInfo.sourceDir)
            val stamp = "${apk.path}:${apk.length()}:${apk.lastModified()}"
            val prefs = c.getSharedPreferences("browser_filter_assets", Context.MODE_PRIVATE)
            fun load() = JSONObject(NativeCore.nativeFiltersResources(dest.path))
            if (dest.isFile && apk.lastModified() > 0 && prefs.getString("apk", null) == stamp &&
                runCatching { load().optBoolean("ok") }.getOrDefault(false)) return
            val temp = File(c.noBackupFilesDir, "filter-resources.tmp")
            try {
                c.assets.open(RESOURCES_ASSET).use { input -> temp.outputStream().use { input.copyTo(it) } }
                check(temp.renameTo(dest))
            } finally {
                temp.delete()
            }
            val r = load()
            if (r.optBoolean("ok")) prefs.edit().putString("apk", stamp).apply()
            if (r.optBoolean("ok")) Log.i(TAG, "filter resources: ${r.optInt("count")}") else Log.w(TAG, "filter resources not usable: ${r.optString("code")}")
        } catch (_: java.io.FileNotFoundException) {
            Log.i(TAG, "no filter resources in this build")
        } catch (t: Throwable) {
            Log.w(TAG, "filter resources not loaded: ${t.message}")
        }
    }

    /** The body to answer a blocked request with when its rule is a `$redirect` whose resource is loaded: a `data:` URL, or null. */
    fun redirectFor(url: String, sourceUrl: String, type: String, method: String): String? {
        if (!NativeCore.loaded) return null
        return try {
            val r = JSONObject(NativeCore.nativeFiltersRedirect(url, sourceUrl, type, method))
            if (r.optBoolean("ok") && !r.isNull("redirect")) r.optString("redirect").takeIf { it.startsWith("data:") } else null
        } catch (_: Throwable) {
            null
        }
    }

    /** The address a main-frame GET should go to instead, when a `$removeparam` rule strips something, or null. */
    fun rewriteUrl(url: String, sourceUrl: String): String? {
        if (!NativeCore.loaded) return null
        return try {
            val r = JSONObject(NativeCore.nativeFiltersRewrite(url, sourceUrl))
            if (r.optBoolean("ok") && !r.isNull("url")) r.optString("url").takeIf { it.isNotEmpty() && it != url } else null
        } catch (_: Throwable) {
            null
        }
    }

    /** The cosmetic resources of one address, or null when no engine is in use yet or the call failed. Any thread. */
    fun cosmetic(url: String): JSONObject? {
        if (!NativeCore.loaded) return null
        return try {
            JSONObject(NativeCore.nativeFiltersCosmetic(url)).takeIf { it.optBoolean("ok") && it.optBoolean("ready") }
        } catch (_: Throwable) {
            null
        }
    }

    /** `{selectors}` for the classes and ids a page has (JSON arrays), or null. Any thread. */
    fun hiddenIds(classesJson: String, idsJson: String, exceptionsJson: String): JSONObject? {
        if (!NativeCore.loaded) return null
        return try {
            JSONObject(NativeCore.nativeFiltersHiddenIds(classesJson, idsJson, exceptionsJson)).takeIf { it.optBoolean("ok") }
        } catch (_: Throwable) {
            null
        }
    }

    // endregion

    // region Switches (Toggle)

    /**
     * The lists switched on and the addresses added before 1.4, from JS. Saved at once (the daily job and the next cold
     * start read them without JS); applied 500 ms after the last call, so quick taps make one rebuild.
     */
    fun configure(
        context: Context,
        enabledIds: Collection<String>,
        customLists: Map<String, String>,
        catalogLists: Map<String, Pair<String, String>> = emptyMap(),
        quietIds: Collection<String> = emptyList(),
    ) {
        // JS sends the switches at every launch, including a session spent entirely in Downloads.
        prepare(context, load = false, deferred = false)
        synchronized(lock) {
            custom = customLists.filter { (_, u) -> u.startsWith("https://", ignoreCase = true) }
            // Only an entry that FilterCatalog accepts (its id of the catalog's shape, https, a known format) counts.
            catalog = catalogLists.filter { (id, v) -> FilterCatalog.catalog(id, v.first, v.second) != null }
            quiet = quietIds.toSet()
            // A list that no longer exists (an address removed, a list an app update dropped) keeps no marks. A catalog
            // list that is off isn't sent, so its id's shape is what keeps its count.
            val gone = (retry.keys + failedFirst.filterValues { it == "load" }.keys).filter { id ->
                id !in custom && FilterCatalog.builtIn(id) == null && !FilterCatalog.isCatalogId(id)
            }
            if (gone.isNotEmpty()) {
                retry = retry - gone
                failedFirst = failedFirst - gone
                saveMarksLocked()
            }
            val next = enabledIds.filter { it in custom || it in catalog || FilterCatalog.builtIn(it) != null }.toSet()
            context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString("enabled", JSONArray(next.toList()).toString())
                .putString("custom", JSONObject(custom).toString())
                .putString("catalog", JSONObject(catalog.mapValues { (_, v) -> JSONObject().put("url", v.first).put("format", v.second) }).toString())
                .apply()
            // A tap back to what is already applied cancels the change still waiting.
            pendingApply?.cancel(false)
            pendingApply = null
            pendingNext = null
            if (next == enabled) return
            pendingNext = next
            pendingApply = timer.schedule(Runnable { applyPending(next) }, DEBOUNCE_MS, TimeUnit.MILLISECONDS)
        }
    }

    private fun applyPending(next: Set<String>) {
        synchronized(lock) {
            // A page already applied it, or a newer tap replaced it.
            if (pendingNext !== next) return
            pendingNext = null
            pendingApply = null
        }
        applySwitches(next)
    }

    private fun applySwitches(next: Set<String>) {
        synchronized(lock) {
            if (next == enabled) return
            val before = enabled
            enabled = next
            reverted = null
            dropKeptLocked(before - next)
            // A list switched on again after it couldn't be loaded is a new try: its row stops saying it failed. Until
            // then the mark stays, also while other lists are switched (the list itself is off).
            val switchedOn = next - before
            val hadLoad = failedFirst.any { (id, why) -> why == "load" && id in switchedOn }
            failedFirst = failedFirst.filter { (id, why) -> if (why == "load") id !in switchedOn else id in next }
            // A tap is a new try too: a list waiting a day after compiles that didn't finish is downloaded now.
            val tapped = switchedOn.filter { it !in quiet && it in retry }
            if (tapped.isNotEmpty()) retry = retry - tapped
            if (hadLoad || tapped.isNotEmpty()) saveMarksLocked()
            waiting = waiting intersect next
            val a = active
            if (a == null) {
                // No engine yet: the compile at start goes on and goes live; Swap applies the switches right after.
                Log.i(TAG, "switches changed before the first engine; applied after it")
            } else {
                val newOff = (next - before).filter { it !in a.have }.toSet()
                val otherChange = (before - next) + ((next - before) - newOff)
                if (otherChange.isEmpty() && newOff.isNotEmpty() && job == "idle") {
                    // A list that isn't on the phone: download it first; pages keep the engine in use until it is in.
                    // A list Maglev switched on itself (a default, the phone's region) is not a tap: it obeys "Update
                    // lists automatically" and stays on, retrying, if the first download fails.
                    startFetchLocked("download", newOff, user = newOff.any { it !in quiet })
                } else {
                    // A switch cancels the running job: a try its compile counted is no try of the list.
                    if (job == "compile") uncountLocked()
                    giveUpLocked()
                    startCompileLocked("rebuild", floor = false, base = a)
                }
            }
            lock.notifyAll()
        }
        emit()
    }

    /**
     * After a failed or timed-out compile with an engine in use: the switches go back to that engine's lists. The lists in
     * [kept] stay on: they were in use before, so the change that failed is not one the person made.
     */
    private fun revertLocked() {
        val a = active ?: return
        val before = enabled
        enabled = a.engine + (enabled - (a.have + (want - kept.keys)))
        val changed = (before - enabled) + (enabled - before)
        if (changed.isNotEmpty()) {
            reverted = changed.toList()
            revertCount++
            app?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()?.putString("enabled", JSONArray(enabled.toList()).toString())?.apply()
            Log.w(TAG, "couldn't apply the change; switches back for $changed")
        }
    }

    /**
     * A compile beside the engine in use ended with nothing (the model's Undo). A rebuild for a switch had cancelled any
     * download or compile of a missing list, so that starts again now. A download or an update that failed itself doesn't:
     * it would only fail again.
     */
    private fun undoLocked() {
        val rebuild = jobKind == "rebuild"
        revertLocked()
        if (rebuild) afterLiveLocked() else idleLocked()
    }

    // endregion

    // region Jobs

    /** Makes every running job stale (the model's GiveUp). */
    private fun giveUpLocked() {
        epoch++
        job = "idle"
        // A compile waiting for the Rust compile before it ends at once: its epoch is gone.
        lock.notifyAll()
    }

    private fun idleLocked() {
        job = "idle"
        jobKind = ""
        jobFloor = false
        want = emptySet()
        fetching = emptySet()
    }

    /** When a job ends without a swap: rebuild if a switch left the engine behind (the model's EndJob). */
    private fun endJobLocked() {
        val a = active
        if (a != null && a.engine != (enabled intersect a.have)) startCompileLocked("rebuild", floor = false, base = a) else idleLocked()
    }

    /**
     * Starts a compile under the current epoch: of the APK's texts ([floor], the model's ToFloor), or of [base]'s texts
     * with [staged] ones put in their place. Runs on its own thread.
     */
    private fun startCompileLocked(kind: String, floor: Boolean, base: Gen? = null, staged: Map<String, Staged> = emptyMap()) {
        val e = epoch
        val have = if (floor) FilterCatalog.bundledIds else (base?.have ?: emptySet()) + staged.keys
        job = "compile"
        jobKind = kind
        jobFloor = floor && staged.isEmpty()
        if (jobFloor) floorFailed = false
        fetching = emptySet()
        want = enabled intersect have
        val wantNow = want
        pool.execute { runCompile(e, kind, floor, base, staged, wantNow) }
    }

    /**
     * One compile job to its end. Returns `live`, `canary` (a downloaded text failed a canary), `failed` or `stale`.
     * When a switch changed while it compiled, the engine that was ready can't go live as it is: the job goes round
     * again in this same call with the switches as they are now, so its outcome is the last round's, and whoever
     * started it (Update now, say) hears the truth. A job that fails deletes its staging folder before it says so:
     * the next job of the same epoch starts in an empty one.
     */
    private fun runCompile(
        e: Long,
        kind: String,
        floor: Boolean,
        base: Gen?,
        staged: Map<String, Staged>,
        wantIds: Set<String>,
        count: Set<String> = emptySet(),
    ): String {
        val c = app ?: return "stale"
        var b = base
        var w = wantIds
        // A round after "behind" compiles the same lists in the same job: the try was counted once, by the first.
        var n = count
        try {
            while (true) {
                val r = compileRound(e, kind, floor, b, staged, w, n)
                n = emptySet()
                if (r != "behind") return r
                synchronized(lock) {
                    w = want
                    b = active
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "the $kind compile threw: ${t.message}")
            File(root(c), "staging-$e").deleteRecursively()
            compileFailed(e, staged.isNotEmpty(), canary = false)
            return "failed"
        }
    }

    /** [count]: lists not on the phone yet whose try this compile counts as it starts ([countTriesLocked]). */
    private fun compileRound(
        e: Long,
        kind: String,
        floor: Boolean,
        base: Gen?,
        staged: Map<String, Staged>,
        wantIds: Set<String>,
        count: Set<String>,
    ): String {
        val c = app ?: return "stale"
        val staging = File(root(c), "staging-$e")
        val lists = File(staging, "lists")
        val metas = LinkedHashMap<String, Meta>()
        try {
            lists.mkdirs()
            if (floor) {
                for (id in FilterCatalog.bundledIds) copyAsset(c, id, File(lists, "$id.txt"))?.let { metas[id] = it }
            } else if (base != null) {
                for ((id, m) in base.lists) {
                    if (id in staged) continue
                    linkOrCopy(base.text(id), File(lists, "$id.txt"))
                    metas[id] = m
                }
            }
            for ((id, s) in staged) metas[id] = s.meta
            // A build without one of its lists would give an engine that blocks less than the switches say, and
            // pages would open that way. That is the floor failing, not a smaller engine.
            if (floor && staged.isEmpty()) {
                val missing = wantIds.filter { it !in metas }
                if (missing.isNotEmpty()) throw IllegalStateException("the APK has no readable text for $missing")
            }
        } catch (t: Throwable) {
            Log.w(TAG, "couldn't stage the texts: ${t.message}")
            staging.deleteRecursively()
            compileFailed(e, staged.isNotEmpty(), canary = false)
            return "failed"
        }
        val specs = JSONArray()
        for (id in wantIds) {
            if (id !in metas) continue
            specs.put(JSONObject().put("id", id).put("path", File(lists, "$id.txt").path).put("format", formatOf(id)).put("trusted", id in FilterCatalog.trustedIds))
        }
        val out = File(staging, "engine.bin")
        // At most MAX_RUST_COMPILES compiles run in Rust at once (the model's CompileStarts). One that would be a third
        // waits for one to end: a rebuild or the compile at start at most BUDGET_MS, the page's own wait, then it fails
        // like a compile out of time (the switches go back). The compile of a download or an update first waits for
        // every given-up compile to end, so it doesn't hold every list's rules beside one, at most BACKGROUND_BUDGET_MS
        // in all (no page waits for it), then starts beside one. The APK's texts wait with no limit: they compile only
        // at start, beside at most the given-up compile at start. The wait is not part of a compile's limit. A switch
        // or a page that gave this job up meanwhile ends it.
        val floorOnly = floor && staged.isEmpty()
        val queued = staged.isNotEmpty() && (kind == "download" || kind == "update" || kind == "quickFix")
        val gate = synchronized(lock) {
            val until = System.currentTimeMillis() + if (queued) BACKGROUND_BUDGET_MS else BUDGET_MS
            var logged = false
            while (e == epoch) {
                val full = rustCompiles >= MAX_RUST_COMPILES
                val left = until - System.currentTimeMillis()
                if (!full && (!queued || rustCompiles == 0 || left <= 0)) break
                if (full && left <= 0 && !floorOnly) break
                if (!logged) {
                    Log.i(TAG, "the $kind compile waits for one of $rustCompiles running in Rust to end")
                    logged = true
                }
                lock.wait(if (left > 0) left else BUDGET_MS)
            }
            when {
                e != epoch -> "gone"
                rustCompiles >= MAX_RUST_COMPILES -> "full"
                // Counted right as it starts, not before its wait: a try is a compile that ran. When the count can't be
                // saved (a full disk), it doesn't start: if it closed Maglev, every start would run it again.
                !countTriesLocked(count) -> "unsaved"
                else -> {
                    rustCompiles++
                    Log.i(TAG, "the $kind compile starts; $rustCompiles running in Rust")
                    "go"
                }
            }
        }
        if (gate == "gone") {
            Log.i(TAG, "a given-up $kind compile never started")
            staging.deleteRecursively()
            return "stale"
        }
        if (gate == "full" || gate == "unsaved") {
            Log.w(TAG, if (gate == "full") "the $kind compile waited its budget for a compile running in Rust to end" else "the $kind compile didn't start: its try couldn't be saved")
            staging.deleteRecursively()
            compileFailed(e, staged.isNotEmpty(), canary = false)
            return "failed"
        }
        val future = try {
            pool.submit<String> {
                try {
                    // Saved before the compile, so one that takes Maglev down is counted (the model is QuickFixStop.tla).
                    if (kind == "quickFix") ListsUpdater.markQuickFixRun(c, true)
                    NativeCore.nativeFiltersCompile(e, specs.toString(), out.path)
                } finally {
                    synchronized(lock) {
                        rustCompiles--
                        lock.notifyAll()
                    }
                }
            }
        } catch (t: Throwable) {
            synchronized(lock) {
                rustCompiles--
                lock.notifyAll()
            }
            throw t
        }
        // The APK's texts are the floor: nothing sits below them, so a slow phone gets as long as it needs.
        val limit = when {
            floor && staged.isEmpty() -> null
            kind == "download" || kind == "update" -> BACKGROUND_BUDGET_MS
            kind == "quickFix" -> BACKGROUND_BUDGET_MS
            else -> BUDGET_MS
        }
        val answer = try {
            if (limit == null) future.get() else future.get(limit, TimeUnit.MILLISECONDS)
        } catch (_: TimeoutException) {
            Log.w(TAG, "the $kind compile ran over its budget of $limit ms")
            // The compile keeps going in Rust; once it ends, whatever it kept is freed and its files deleted. A quick
            // fix stays counted, then too: it was too slow, and until it ends it can still take Maglev down.
            pool.execute {
                try {
                    future.get()
                } catch (_: Throwable) {
                }
                NativeCore.nativeFiltersDrop(e)
                if (synchronized(lock) { e != epoch }) staging.deleteRecursively()
            }
            compileFailed(e, staged.isNotEmpty(), canary = false, overBudget = true)
            return "failed"
        } catch (t: Throwable) {
            if (kind == "quickFix") ListsUpdater.markQuickFixRun(c, false)
            Log.w(TAG, "the $kind compile failed: ${t.message}")
            staging.deleteRecursively()
            compileFailed(e, staged.isNotEmpty(), canary = false)
            return "failed"
        }
        // Rust answered in time. A refused text or a failed canary is an answer too: this phone can do the work.
        if (kind == "quickFix") ListsUpdater.markQuickFixRun(c, false)
        val r = JSONObject(answer)
        if (!r.optBoolean("ok")) {
            val code = r.optString("code")
            Log.w(TAG, "the $kind compile was refused: $code ${r.optString("message")}")
            staging.deleteRecursively()
            val canary = code == "FILTERS_CANARY"
            // A text that couldn't be read or an engine that couldn't be written or read back (a full disk) is the
            // phone's trouble, not the list's: that compile is tried again later. Anything else is the lists themselves,
            // FILTERS_FORMAT included: here it can only come from decoding the bytes Rust just wrote from these texts,
            // which gives the same answer every time.
            val listAtFault = !canary && code !in setOf("FILTERS_UNREADABLE", "FILTERS_WRITE")
            compileFailed(e, staged.isNotEmpty(), canary = canary, listAtFault = listAtFault)
            return if (canary && staged.isNotEmpty()) "canary" else "failed"
        }
        Log.i(TAG, "compiled ${wantIds.size} lists for $kind in ${r.optLong("ms")} ms, ${r.optLong("bytes")} bytes")
        return swap(e, staging, metas, wantIds, staged, floor)
    }

    /**
     * The new engine was written, read back and passed the canaries (the model's Swap). Under the lock and only for
     * the current epoch: one rename promotes texts and engine together, then Rust swaps its pointer.
     */
    private fun swap(e: Long, staging: File, metas: Map<String, Meta>, built: Set<String>, staged: Map<String, Staged>, floor: Boolean): String {
        val c = app ?: return "stale"
        // This staging directory belongs only to this epoch. Write its manifest before taking the publication lock.
        val now = System.currentTimeMillis()
        val finalMetas = metas.mapValues { (id, m) -> staged[id]?.let { m.copy(updatedAt = it.at ?: now) } ?: m }
        val manifestReady = try {
            val lists = JSONObject()
            for ((id, meta) in finalMetas) lists.put(id, meta.toJson())
            val manifest = JSONObject().put("engine", JSONArray(built.toList())).put("lists", lists)
            writeAtomic(File(staging, "manifest.json"), manifest.toString().toByteArray())
            true
        } catch (t: Throwable) {
            Log.w(TAG, "couldn't write generation manifest: ${t.message}")
            false
        }
        var stale = false
        var discardStaging = false
        var obsolete = emptyList<File>()
        var outcome = "live"
        synchronized(lock) {
            if (e != epoch) {
                stale = true
            } else {
                val have2 = metas.keys
                val behind = built != (enabled intersect have2)
                val a = active
                if (behind && a != null) {
                    // A switch changed the lists while this compiled: compile the switches now, in the same job. The staged
                    // texts stay in the staging folder, which the next round reuses.
                    job = "compile"
                    want = enabled intersect have2
                    return "behind"
                }
                // The compile ended, whether its engine goes live or not: leaving Maglev can't cut it off any more.
                counted = null
                if (a == null && floor && staged.isEmpty()) keepTextsLocked(c)
                val promoted = if (manifestReady) promote(c, staging, finalMetas, built) else null
                if (promoted == null) {
                    outcome = "failed"
                    Log.w(TAG, "couldn't promote the new generation")
                    discardStaging = true
                    NativeCore.nativeFiltersDrop(e)
                    if (a == null) {
                        giveUpLocked()
                        floorOrHoldLocked(floor && staged.isEmpty())
                    } else {
                        undoLocked()
                    }
                    lock.notifyAll()
                    return@synchronized
                }
                val r = JSONObject(NativeCore.nativeFiltersLoad(promoted.engineFile.path, e))
                if (!r.optBoolean("ok")) {
                    outcome = "failed"
                    Log.w(TAG, "the new engine didn't load: ${r.optString("code")}")
                    if (a == null) {
                        giveUpLocked()
                        floorOrHoldLocked(floor && staged.isEmpty())
                    } else {
                        undoLocked()
                    }
                    lock.notifyAll()
                    return@synchronized
                }
                active = promoted
                dropKeptLocked(promoted.have)
                engineSerial++
                writeTries(c, 0)
                failedUpdate = failedUpdate - staged.keys
                waiting = waiting - staged.keys
                val marked = staged.keys.any { it in retry || failedFirst[it] == "load" }
                failedFirst = failedFirst - staged.keys
                retry = retry - staged.keys
                if (marked) saveMarksLocked()
                // Collect the old names under the lock. The next promotion can only allocate a higher number.
                obsolete = root(c).listFiles().orEmpty().filter { it.name.startsWith("gen-") && it != promoted.dir }
                if (behind) {
                    // Switched during the first compile: that engine is live, now build the switches.
                    startCompileLocked("rebuild", floor = false, base = promoted)
                } else {
                    afterLiveLocked()
                }
                lock.notifyAll()
            }
        }
        if (stale) {
            // ZombieEnds: a job of an older epoch is refused, and its files go.
            Log.i(TAG, "a given-up job finished; refused")
            staging.deleteRecursively()
            NativeCore.nativeFiltersDrop(e)
            return "stale"
        }
        if (discardStaging) staging.deleteRecursively()
        obsolete.forEach { it.deleteRecursively() }
        emit()
        return outcome
    }

    /**
     * With no engine in use and the last job lost: compile the APK's texts, unless that job already was them (a full
     * disk, say). Then nothing below them is left, and pages show "Blocking couldn't start" with Try again instead of
     * compiling the same texts in a loop.
     */
    private fun floorOrHoldLocked(wasFloor: Boolean) {
        if (wasFloor) {
            idleLocked()
            floorFailed = true
        } else {
            startCompileLocked("start", floor = true)
        }
    }

    /** After an engine went live: rebuild if the switches moved ahead of it, fetch any missing lists, else go idle. */
    private fun afterLiveLocked() {
        val a = active ?: return
        if (a.engine != (enabled intersect a.have)) {
            startCompileLocked("rebuild", floor = false, base = a)
            return
        }
        // A list that already failed to download waits for the daily update instead of being fetched at every start.
        // A list only the APK carries whose copy in use differs from the APK's (the app was updated) is taken again now.
        val outdated = enabled.filter { id ->
            val l = FilterCatalog.builtIn(id)
            val m = a.lists[id]
            l != null && l.bundled && !l.refresh && m != null && apkShaLocked(id)?.let { it != m.sha } == true
        }
        val missing = enabled - a.have - failedFirst.keys + outdated
        val others = missing - kept.keys
        if (others.isNotEmpty()) startFetchLocked("download", others, user = false) else idleLocked()
        startAsideLocked()
    }

    /**
     * Compiles the lists in [kept] again when nothing else runs (the model's StartAside), as far as [SetAside.next] lets
     * them. They get a job of their own: a list too big for this phone would fail an update or a new list compiled
     * together with it, every time. [tried]: the ones this run already tried; when one fails, the next gets its turn.
     */
    private fun startAsideLocked(tried: Set<String> = emptySet()) {
        val c = app ?: return
        val a = active ?: return
        val ids = (kept.keys intersect enabled) - a.have - failedFirst.keys - tried
        if (job != "idle" || updatesWaiting > 0 || ids.isEmpty()) return
        val phone = SetAside.Phone(
            mayStop = !keptRunning(c),
            batteryLow = batteryLow(c),
            blocked = downloadHeld(asked = true),
            mayDownload = mayDownloadAside(asked = false),
        )
        val next = SetAside.next(ids.map { SetAside.Aside(it, retry[it], kept[it]?.rules, it in asked) }, System.currentTimeMillis(), phone)
        if (next.isEmpty()) return
        val again = next.any { it in asked }
        asked = asked - next
        startFetchLocked("download", next, user = false, again = again, tried = tried)
    }

    /** Maglev is on screen or its download service runs. Otherwise Android may freeze or close it at any moment. */
    private fun keptRunning(c: Context): Boolean = NoticeGate.appInFront(c) || MaglevTorrentService.instance?.isForeground == true

    /**
     * Maglev came on screen: the lists set aside that waited for that get their turn. Off the main thread, as it asks the
     * system about the battery and the link.
     */
    fun onScreen() {
        pool.execute { synchronized(lock) { startAsideLocked() } }
    }

    /**
     * Maglev left the screen. With no download keeping it running, Android may now stop a compile of lists set aside half
     * way, by freezing or closing Maglev. That says nothing about them, so the try is taken back ([SetAside.cutOff]); if
     * the compile ends well all the same, they go live as usual. Off the main thread, as [lock] is held while an engine
     * loads.
     */
    fun leftScreen() {
        if (MaglevTorrentService.instance?.isForeground == true) return
        pool.execute { synchronized(lock) { cutOffLocked() } }
    }

    private fun cutOffLocked() {
        val (e, before) = counted ?: return
        if (e != epoch || !kept.keys.containsAll(before.keys)) return
        counted = null
        val now = System.currentTimeMillis()
        retry = retry + before.mapValues { SetAside.cutOff(it.value, now) }
        saveMarksLocked()
    }

    /** An update takes in the lists set aside that failed in this process; Update now ([byHand]) doesn't let any wait. */
    private fun retryAsideLocked(byHand: Boolean) {
        // Update now may come before the engine, and [kept] with it, is loaded.
        app?.let { loadKeptLocked(it) }
        // A row that says "tries again with the next update" means this one.
        failedFirst = failedFirst - kept.keys
        if (byHand) asked = kept.keys
    }

    /**
     * The engine refused the texts of [ids], lists set aside, or a canary failed with them. Alone, the list's text is no
     * use and a new one is downloaded; of several nobody knows which it was, so each keeps its text and is tried alone.
     */
    private fun asideRefusedLocked(ids: Set<String>) {
        if (ids.isEmpty()) return
        ids.singleOrNull()?.let { loseTextLocked(it) }
        val now = System.currentTimeMillis()
        retry = retry + ids.associateWith { SetAside.refused(retry[it], now) }
        saveMarksLocked()
    }

    /** The hash of the APK's copy of a list, read once per process: the APK can't change while it runs. */
    private val apkShas = HashMap<String, String?>()

    private fun apkShaLocked(id: String): String? = apkShas.getOrPut(id) {
        try {
            app?.assets?.open("$ASSETS/$id.txt")?.use { sha256(it) }
        } catch (_: Exception) {
            null
        }
    }

    /**
     * A compile failed, was refused by a canary, or ran over its budget (RebuildFails, CanaryFails). [listAtFault]: the
     * engine refused the texts themselves, so a list the job brought is marked `load`. Any other failure (out of time,
     * a file error) leaves it to be tried again: its try was counted when the compile started ([countTriesLocked]).
     */
    private fun compileFailed(e: Long, hadStaged: Boolean, canary: Boolean, overBudget: Boolean = false, listAtFault: Boolean = false) {
        synchronized(lock) {
            if (e != epoch) return
            // The try this compile counted stands: it didn't finish.
            counted = null
            if (overBudget) giveUpLocked()
            val a = active
            val wasFloor = jobFloor
            when {
                a == null && wasFloor -> {
                    // The APK's texts themselves: nothing below them. Pages show "Blocking couldn't start".
                    Log.w(TAG, "the APK's lists didn't compile")
                    idleLocked()
                    floorFailed = true
                }
                a == null -> {
                    // At start: the APK's texts, which CI compiled with this adblock-rust.
                    if (!overBudget) giveUpLocked()
                    startCompileLocked("start", floor = true)
                }
                canary && hadStaged -> {
                    // A downloaded text stopped blocking known ads: drop it, keep the switches. The 8-hour check of the
                    // quick fixes says nothing about it, as the daily update will take that text up.
                    if (jobKind != "quickFix") failedUpdate = failedUpdate + (jobStagedIds ?: emptySet())
                    idleLocked()
                    endJobLocked()
                }
                else -> {
                    // The lists a first download or an update brought that aren't on the phone go back off with the
                    // switches. When the engine refused them, their rows say they couldn't be loaded, so none is
                    // dropped without a word. Out of time or a file error is no verdict on the list: it is tried again
                    // later (SetAside). A list set aside at start stays on whatever the reason (revertLocked).
                    if (hadStaged && (jobKind == "download" || jobKind == "update" || jobKind == "quickFix")) {
                        val notLoaded = (jobStagedIds ?: emptySet()) - (a?.have ?: emptySet())
                        val aside = notLoaded intersect kept.keys
                        if (notLoaded.isNotEmpty() && listAtFault) {
                            Log.w(TAG, "couldn't load $notLoaded on this phone")
                            failedFirst = failedFirst + (notLoaded - aside).associateWith { "load" }
                            retry = retry - (notLoaded - aside)
                            saveMarksLocked()
                            asideRefusedLocked(aside)
                        } else if (notLoaded.isNotEmpty()) {
                            Log.w(TAG, "the compile with $notLoaded didn't finish; tried again later")
                        }
                    }
                    undoLocked()
                    if (hadStaged) endJobLocked()
                }
            }
            lock.notifyAll()
        }
        emit()
    }

    /** The lists the running update staged, for the "Couldn't update" rows when its canary fails. */
    private var jobStagedIds: Set<String>? = null

    // endregion

    // region Updates (StartUpdate, Fetch, AfterFetch)

    /** What one fetch job ended with, for Update now's line. */
    private class FetchOutcome {
        val failedHosts = LinkedHashSet<String>()
        val failed = LinkedHashSet<String>()
        val refused = LinkedHashSet<String>()
        /** Lists whose own host answered, whatever it said. */
        val answered = LinkedHashSet<String>()
        /** Any list was answered, by its own host or by the fallback. */
        var reached = false
        var blocked = false
        var staged = 0
        var live = false
        var stale = false
    }

    /**
     * Update now, or the daily job: every list that is on, with conditional requests, the checks, one compile and the
     * canaries. Blocking. Answers the `UpdateResult` of the boundary page, or a failure envelope.
     */
    fun update(context: Context, background: Boolean = false): Map<String, Any?> {
        val c = context.applicationContext
        // No working WebView: there is no browser to block for, so nothing is loaded or fetched.
        if (!com.maglev.engine.browser.WebViewSupport.available(c)) {
            return mapOf("ok" to false, "code" to "NO_WEBVIEW", "message" to "The browser can't open on this phone.")
        }
        // The daily job on a phone with little memory: the engine comes into memory only when the browser opens, and a
        // daily run must not load it. It runs only when the browser already did; Update now always runs.
        if (background && com.maglev.engine.browser.WebViewSupport.lowMemory(c) && !synchronized(lock) { loadStarted }) {
            return mapOf("ok" to false, "code" to "WAITS_FOR_BROWSER", "message" to "The lists load when the browser opens.")
        }
        // Below Android 8 the WebView can't be checked without loading it: a run nobody asked for waits for an answer.
        if (background && com.maglev.engine.browser.WebViewSupport.unprobedLegacy()) {
            return mapOf("ok" to false, "code" to "WAITS_FOR_BROWSER", "message" to "The lists load when the browser opens.")
        }
        prepare(context, load = true, deferred = false)
        BrowserGovernance.blockedReason(context)?.let {
            // A list set aside whose text is on the phone needs no request, so Update now tries it all the same.
            if (!background) synchronized(lock) {
                retryAsideLocked(byHand = true)
                startAsideLocked()
            }
            return mapOf("ok" to false, "code" to "BLOCKED", "message" to it)
        }
        if (!NativeCore.loaded) return mapOf("ok" to false, "code" to "ENGINE_UNAVAILABLE", "message" to "The filter engine isn't available.")
        val (e, todo) = synchronized(lock) {
            if (!awaitTurnLocked()) return mapOf("ok" to false, "code" to "INVALID_STATE", "message" to "Blocking is busy. Try again in a moment.")
            job = "fetch"
            jobKind = "update"
            retryAsideLocked(byHand = !background)
            // The lists set aside come after it, on their own.
            fetching = enabled - kept.keys
            epoch to (enabled - kept.keys)
        }
        emit()
        val outcome = try {
            runFetch(e, todo, "update", byHand = !background)
        } catch (t: Throwable) {
            abortFetch(e, t)
            emit()
            return mapOf("ok" to false, "code" to "OTHER", "message" to "The update stopped unexpectedly. Try again.")
        }
        if (outcome.blocked) {
            synchronized(lock) { startAsideLocked() }
            return mapOf("ok" to false, "code" to "BLOCKED", "message" to "List updates are paused on this connection.")
        }
        val result = synchronized(lock) {
            val r = resultOf(outcome, enabled - (active?.have ?: emptySet()))
            if (!outcome.stale) lastUpdate = r
            if (!outcome.stale && outcome.reached) c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong("checkedAt", System.currentTimeMillis()).apply()
            startAsideLocked()
            r
        }
        emit()
        return mapOf("ok" to true, "result" to result)
    }

    /**
     * StartUpdate needs an engine in use and nothing else running; waits a little for a rebuild to end. A list's first
     * download or an update can wait up to BACKGROUND_BUDGET_MS for a given-up compile and then compile for as long, so
     * an update waits that one out (the screen says the lists are updating meanwhile) instead of saying blocking is busy
     * after 30 s. Meanwhile no list set aside starts: one that fails after two minutes is followed by the next, and an
     * update would never get its turn. False when the wait ran out.
     */
    private fun awaitTurnLocked(): Boolean {
        updatesWaiting++
        try {
            val since = System.currentTimeMillis()
            var budget = 3 * BUDGET_MS
            while (active == null || job != "idle") {
                if (jobKind == "download" || jobKind == "update" || jobKind == "quickFix") budget = 2 * BACKGROUND_BUDGET_MS + 3 * BUDGET_MS
                val left = since + budget - System.currentTimeMillis()
                if (left <= 0) return false
                lock.wait(left)
            }
            return true
        } finally {
            updatesWaiting--
        }
    }

    /** When (on the clock that never goes back) the next finished page may look at the quick fixes again. */
    private val quickFixNext = java.util.concurrent.atomic.AtomicLong(0L)

    private fun quickFixesSoon() {
        val c = app ?: return
        val now = SystemClock.elapsedRealtime()
        val next = quickFixNext.get()
        if (now < next || !quickFixNext.compareAndSet(next, now + QuickFixes.LOOK_AGAIN_MS)) return
        pool.execute {
            try {
                checkQuickFixes(c)
            } catch (t: Throwable) {
                Log.w(TAG, "quick-fix check skipped: ${t.message}")
            }
        }
    }

    /**
     * An update of the quick fixes alone (the model's StartQuickFix), when their copy is over 8 hours old. It only runs
     * beside an engine in use with nothing else going on, and says nothing in Settings: the row's "Updated" time is
     * the answer when a new text went live. A new text means building every list again, so it waits while
     * the battery is low or the link is metered, and a 2 GB phone keeps to the daily update.
     */
    private fun checkQuickFixes(c: Context) {
        if (!NativeCore.loaded || com.maglev.engine.browser.WebViewSupport.lowMemory(c) || !ListsUpdater.autoOn(c)) return
        if (synchronized(lock) { quickFixesDueLocked(c) }.isEmpty()) return
        val cm = c.getSystemService(Context.CONNECTIVITY_SERVICE) as? android.net.ConnectivityManager
        val wait = when {
            batteryLow(c) -> "the battery is low"
            cm == null || cm.isActiveNetworkMetered -> "the link is metered"
            else -> BrowserGovernance.blockedReason(c) ?: ListsUpdater.quickFixHoldReason(c)
        }
        if (wait != null) {
            Log.i(TAG, "quick fixes wait: $wait")
            return
        }
        val (e, todo) = synchronized(lock) {
            if (active == null || job != "idle") return
            val due = quickFixesDueLocked(c)
            if (due.isEmpty()) return
            job = "fetch"
            jobKind = "quickFix"
            fetching = due
            epoch to due
        }
        emit()
        val outcome = try {
            runFetch(e, todo, "quickFix")
        } catch (t: Throwable) {
            abortFetch(e, t)
            emit()
            return
        }
        emit()
        Log.i(TAG, "quick fixes checked: ${resultOf(outcome)["kind"]}")
    }

    /** The fast-tier lists that are on, on the phone, and whose copy is old enough to ask for a newer one. */
    private fun quickFixesDueLocked(c: Context): Set<String> {
        val a = active ?: return emptySet()
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        return enabled.filter { id ->
            FilterCatalog.builtIn(id)?.fastRefresh == true && id in a.have &&
                QuickFixes.due(now, a.lists[id]?.updatedAt, p.getLong("answeredAt.$id", 0L))
        }.toSet()
    }

    /** A fast-tier list's host answered, in the daily update too: the next check is 8 hours from now. */
    private fun noteAnswered(c: Context, list: FilterList) {
        if (!list.fastRefresh) return
        c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong("answeredAt.${list.id}", System.currentTimeMillis()).apply()
    }

    private fun batteryLow(c: Context): Boolean {
        val i = c.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return false
        return QuickFixes.batteryLow(
            i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1),
            i.getIntExtra(BatteryManager.EXTRA_SCALE, -1),
            i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0,
        )
    }

    /** [unused]: lists that are on and not in the engine in use. With one, not everything is up to date, though nothing newer came. */
    private fun resultOf(o: FetchOutcome, unused: Set<String> = emptySet()): Map<String, Any?> = when {
        o.stale || o.blocked -> mapOf("kind" to "stopped", "lists" to emptyList<String>(), "hosts" to emptyList<String>())
        o.failed.isNotEmpty() -> mapOf("kind" to "failed", "lists" to o.failed.toList(), "hosts" to o.failedHosts.toList())
        o.refused.isNotEmpty() -> mapOf("kind" to "refused", "lists" to o.refused.toList(), "hosts" to emptyList<String>())
        o.live -> mapOf("kind" to "updated", "lists" to emptyList<String>(), "hosts" to emptyList<String>())
        unused.isNotEmpty() -> mapOf("kind" to "waiting", "lists" to unused.toList(), "hosts" to emptyList<String>())
        else -> mapOf("kind" to "upToDate", "lists" to emptyList<String>(), "hosts" to emptyList<String>())
    }

    /**
     * A first download of lists switched on that aren't on the phone, on its own thread. [again]: Update now asked for
     * these, though nobody just switched them on. [tried]: see [startAsideLocked].
     */
    private fun startFetchLocked(kind: String, all: Set<String>, user: Boolean, again: Boolean = false, tried: Set<String> = emptySet()) {
        // A download obeys the network rules like an update does. One nobody tapped (a list that came with the
        // migration, say) also waits for "Update lists automatically". The list stays switched on and is fetched by
        // the next daily update or Update now. A bundled list the phone has no copy of comes from the APK, which needs
        // no network, so it never waits.
        val local = all.filter { id -> listDef(id)?.let { fromApk(it, null) } == true }.toSet()
        // Nor does one whose text was set aside. Its compile is counted like a download's, so a slow phone doesn't try it
        // at every start.
        val setAside = if (kind == "download") (all - local).filter { kept[it] != null }.toSet() else emptySet()
        val held = kind == "download" && downloadHeld(user || again)
        // A list whose last compiles didn't finish waits (SetAside); the next update or Update now still takes it, as for
        // a list held by the rules above.
        val now = System.currentTimeMillis()
        val later = if (kind == "download" && !again) (all - local).filter { !SetAside.due(retry[it], now) }.toSet() else emptySet()
        val ids = (if (held) local + setAside else all) - later
        if (held) {
            Log.i(TAG, "download of ${all - local - setAside} waits for the network rules")
            waiting = waiting + (all - local - setAside)
        }
        if (later.isNotEmpty()) {
            Log.i(TAG, "download of $later waits: its last compiles didn't finish")
            waiting = waiting + later
        }
        if (ids.isEmpty()) {
            idleLocked()
            return
        }
        waiting = waiting - ids
        val e = epoch
        job = "fetch"
        jobKind = kind
        jobFloor = false
        want = emptySet()
        fetching = ids
        // Taking a list from the APK or from the texts set aside is no download: its row doesn't say "Downloading".
        val remote = ids - local - setAside
        downloading = downloading + remote
        pool.execute {
            try {
                runFetch(e, ids, kind, user, byHand = user || again)
            } catch (t: Throwable) {
                abortFetch(e, t)
            }
            synchronized(lock) {
                downloading = downloading - remote
                startAsideLocked(tried + ids)
                lock.notifyAll()
            }
            emit()
        }
    }

    /** Wi-Fi only or VPN only forbids a download now, or nobody asked for it and "Update lists automatically" is off. */
    private fun downloadHeld(asked: Boolean): Boolean {
        val c = app ?: return true
        return BrowserGovernance.blockedReason(c, requireKnown = true) != null || (!asked && !ListsUpdater.autoOn(c))
    }

    /**
     * Whether the lost text of a list set aside may be downloaded now. Nobody just switched the list on, so by itself
     * Maglev doesn't do it on a metered link.
     */
    private fun mayDownloadAside(asked: Boolean): Boolean {
        val c = app ?: return false
        return !downloadHeld(asked) && (asked || !metered(c))
    }

    private fun metered(c: Context): Boolean =
        (c.getSystemService(Context.CONNECTIVITY_SERVICE) as? android.net.ConnectivityManager)?.isActiveNetworkMetered != false

    /** A fetch job threw something unexpected: its files go and the store is idle again, so nothing waits on it for ever. */
    private fun abortFetch(e: Long, t: Throwable) {
        Log.w(TAG, "the fetch job threw: ${t.message}")
        app?.let { File(root(it), "staging-$e").deleteRecursively() }
        synchronized(lock) {
            if (e == epoch && job != "idle") idleLocked()
            jobStagedIds = null
            lock.notifyAll()
        }
    }

    /** One network list queued for bounded concurrent fetching in [runFetch]. */
    private class NetworkEntry(
        val id: String,
        val list: FilterList,
        val old: Meta?,
        val oldFile: File?,
        val validators: Validators?,
    )

    /** A worker's staged result: text is written and hashed to disk and the decoded String is released immediately. */
    private class FetchedItem(
        val meta: Fetched,
        val sha: String?,
        val now: Long,
    )

    /**
     * Fetches [ids] into `staging-<e>`, checks each, and compiles them with the texts in use when any passed. Every
     * step first checks that [e] is still the current epoch: a switch gives the job up. [user]: these lists were just
     * switched on. [byHand]: that, or Update now asked for them.
     */
    private fun runFetch(e: Long, ids: Set<String>, kind: String, user: Boolean = false, byHand: Boolean = user): FetchOutcome {
        val c = app ?: return FetchOutcome().also { it.stale = true }
        val o = FetchOutcome()
        val staging = File(root(c), "staging-$e")
        File(staging, "lists").mkdirs()
        val base = synchronized(lock) { active }
        val staged = LinkedHashMap<String, Staged>()
        val left = ids.toMutableSet()
        // Waiting for a previous compile, another list or a redirect can outlive the original connection.
        val allowed = {
            synchronized(lock) { e == epoch } && !downloadHeld(byHand) && (byHand || !metered(c))
        }
        val ordered = ids.toList()
        val networkEntries = ArrayList<NetworkEntry>()

        // Pass 1: handle local aside (kept) and APK entries without touching the network.
        for (id in ordered) {
            val current = synchronized(lock) {
                if (e == epoch) fetching = left + staged.keys
                e == epoch
            }
            if (!current) {
                o.stale = true
                staging.deleteRecursively()
                return o
            }
            val list = listDef(id)
            if (list == null) {
                left.remove(id)
                continue
            }
            val old = base?.lists?.get(id)
            val oldFile = base?.text(id)?.takeIf { old != null && it.isFile }
            val aside = if (old == null && kind == "download") synchronized(lock) { kept[id] } else null
            if (aside != null) {
                val text = File(keptDir(c), "$id.txt")
                val whole = try {
                    text.inputStream().use { sha256(it) } == aside.sha
                } catch (_: Exception) {
                    false
                }
                if (whole) {
                    // It passed its checks when it was downloaded, and nothing newer came: its "Updated" time stays.
                    val target = File(File(staging, "lists"), "$id.txt")
                    try {
                        linkOrCopy(text, target)
                        staged[id] = Staged(aside, at = aside.updatedAt)
                    } catch (t: Throwable) {
                        // The phone's storage is full, say. The text is fine, so it stays for the next try.
                        Log.w(TAG, "$id: the text set aside can't be staged (${t.message}); tried again later")
                        target.delete()
                        synchronized(lock) { if (id in kept) waiting = waiting + id }
                    }
                    left.remove(id)
                    continue
                }
                Log.w(TAG, "$id: the text set aside is damaged; it needs a download")
                synchronized(lock) { loseTextLocked(id) }
                if (!mayDownloadAside(byHand)) {
                    synchronized(lock) { if (id in kept) waiting = waiting + id }
                    left.remove(id)
                    continue
                }
            }
            if (fromApk(list, old)) {
                // The APK's copy, which CI compiled and ran the canaries on: no network, no download error, no checks.
                val target = File(File(staging, "lists"), "$id.txt")
                val m = copyAsset(c, id, target)
                if (m == null || (old != null && m.sha == old.sha)) {
                    target.delete()
                    if (m == null) Log.w(TAG, "$id: the APK has no readable copy")
                    left.remove(id)
                    continue
                }
                staged[id] = Staged(m)
                left.remove(id)
                continue
            }
            val hasIncludes = oldFile != null && oldFile.useLines { lines -> lines.any { it.startsWith(FilterFetch.INCLUDE_MARK) } }
            val v = if (old != null && !hasIncludes) Validators(old.etag, old.lastModified) else null
            networkEntries.add(NetworkEntry(id, list, old, oldFile, v))
        }

        // Pass 2: fetch network entries concurrently with bounded global (4) and per-host (2) limits,
        // staging each text to disk and releasing its decoded String immediately, then admit in deterministic order.
        if (networkEntries.isNotEmpty()) {
            val cancelled = AtomicBoolean(false)
            val policyBlocked = AtomicBoolean(false)
            val batch = FilterFetch.fetchAllBounded(
                items = networkEntries,
                hostOf = { FilterFetch.hostOf(it.list.url) ?: "" },
                executor = pool,
                maxGlobal = FilterFetch.MAX_CONCURRENT_LISTS,
                maxPerHost = FilterFetch.MAX_CONCURRENT_PER_HOST,
                cancelled = cancelled,
            ) { entry ->
                val list = entry.list
                try {
                    if (cancelled.get()) throw FilterFetch.PolicyBlocked()
                    val f = FilterFetch.fetch(list, entry.validators, haveCopy = entry.old != null, user = user, fallback = kind != "quickFix", allowed = allowed)
                    val now = System.currentTimeMillis()
                    val fallback = f.mirror && !list.pinnedFirst
                    val sha = if (f.text != null && !(fallback && !ListChange.fallbackFits(now, entry.old?.updatedAt))) {
                        val target = File(File(staging, "lists"), "${entry.id}.txt")
                        val text = f.text
                        FilterFetch.writeHashed(target) { output ->
                            output.bufferedWriter(Charsets.UTF_8).use { it.write(text) }
                        }
                    } else {
                        null
                    }
                    FetchedItem(Fetched(null, f.validators, f.mirror), sha, now)
                } catch (e: FilterFetch.PolicyBlocked) {
                    policyBlocked.set(true)
                    if (kind != "download") cancelled.set(true)
                    throw e
                }
            }
            batch.use {
                for ((index, entry) in networkEntries.withIndex()) {
                    val id = entry.id
                    val list = entry.list
                    val old = entry.old
                    val oldFile = entry.oldFile
                    val current = synchronized(lock) {
                        if (e == epoch) fetching = left + staged.keys
                        e == epoch
                    }
                    if (!current) {
                        o.stale = true
                        staging.deleteRecursively()
                        return o
                    }
                    left.remove(id)
                    try {
                        if ((kind != "download" && policyBlocked.get()) || !allowed()) throw FilterFetch.PolicyBlocked()
                        val item = try {
                            batch.futures[index].get()
                        } catch (ex: ExecutionException) {
                            throw ex.cause ?: ex
                        } catch (_: CancellationException) {
                            throw FilterFetch.PolicyBlocked()
                        }
                        if (synchronized(lock) { e != epoch }) {
                            o.stale = true
                            staging.deleteRecursively()
                            return o
                        }
                        if ((kind != "download" && policyBlocked.get()) || !allowed()) throw FilterFetch.PolicyBlocked()
                        o.reached = true
                        val f = item.meta
                        val now = item.now
                        // The copy from jsDelivr that stands in for the list's own host, not a list whose route it is.
                        val fallback = f.mirror && !list.pinnedFirst
                        if (!fallback) {
                            noteAnswered(c, list)
                            o.answered.add(id)
                        }
                        // It is one to two days old, so what went live since then is newer.
                        if (fallback && !ListChange.fallbackFits(now, old?.updatedAt)) {
                            // The copy in use stays, but nobody said it is current, so Update now can't say "Up to date".
                            o.failed.add(id)
                            FilterFetch.hostOf(list.url)?.let { o.failedHosts.add(it) }
                            continue
                        }
                        if (item.sha == null) noLongerHeld(c, list, f) // 304: the copy in use is what the host serves
                        val sha = item.sha ?: continue
                        val target = File(File(staging, "lists"), "$id.txt")
                        if (old != null && sha == old.sha) {
                            noLongerHeld(c, list, f)
                            target.delete()
                            continue
                        }
                        val checked = checkList(c, list, target, oldFile, old, f.mirror)
                        if (checked !is Checked.Ok) {
                            if (checked is Checked.Refused) o.refused.add(id)
                            target.delete()
                            continue
                        }
                        // Not worth building every list again for: the daily update takes the new text along.
                        if (kind == "quickFix" && !checked.changed) {
                            target.delete()
                            continue
                        }
                        staged[id] = Staged(
                            Meta(null, f.validators?.etag, f.validators?.lastModified, checked.rules, checked.bad, sha),
                            at = if (fallback) now - ListChange.FALLBACK_AGE_MS else null,
                        )
                    } catch (_: FilterFetch.PolicyBlocked) {
                        if (kind == "download") {
                            synchronized(lock) { if (e == epoch) waiting = waiting + id }
                            continue
                        }
                        o.blocked = true
                        cancelled.set(true)
                        break
                    } catch (x: FetchException) {
                        if (synchronized(lock) { e != epoch }) {
                            o.stale = true
                            staging.deleteRecursively()
                            return o
                        }
                        if ((kind != "download" && policyBlocked.get()) || !allowed()) {
                            if (kind == "download") {
                                synchronized(lock) { if (e == epoch) waiting = waiting + id }
                                continue
                            }
                            o.blocked = true
                            cancelled.set(true)
                            break
                        }
                        Log.w(TAG, "$id: ${x.code} ${x.message}")
                        if (x.code == "NETWORK" || x.code == "HTTP_STATUS") {
                            o.failed.add(id)
                            x.host?.let { o.failedHosts.add(it) }
                        } else {
                            noteAnswered(c, list)
                            o.refused.add(id)
                        }
                    } catch (t: Throwable) {
                        if (synchronized(lock) { e != epoch }) {
                            o.stale = true
                            staging.deleteRecursively()
                            return o
                        }
                        if ((kind != "download" && policyBlocked.get()) || !allowed()) {
                            if (kind == "download") {
                                synchronized(lock) { if (e == epoch) waiting = waiting + id }
                                continue
                            }
                            o.blocked = true
                            cancelled.set(true)
                            break
                        }
                        Log.w(TAG, "$id: ${t.message}")
                        o.failed.add(id)
                    }
                }
            }
        }
        o.staged = staged.size
        val runCompileHere: Boolean
        synchronized(lock) {
            if (e != epoch) {
                o.stale = true
                staging.deleteRecursively()
                return o
            }
            // Do not publish a partial update or clear prior failures after a policy change.
            if (!o.blocked) {
                if (kind == "update") failedUpdate = (failedUpdate - ids) + o.failed + o.refused
                // Its host answers again and the copy in use stands, so an earlier "Couldn't update" is over. What this check
                // couldn't do itself is no news for the row; a list still to be compiled loses the mark when it goes live.
                if (kind == "quickFix") failedUpdate = failedUpdate - (o.answered - o.refused - staged.keys)
            }
            if (kind == "download") {
                // A first download that failed says so on its row. Only a switch the user tapped goes back off; a list
                // that came with the migration stays on and is tried again with the next update. Done here, before the
                // compile, so the swap doesn't fetch the same list again straight away.
                val bad = (o.failed + o.refused) intersect enabled
                if (bad.isNotEmpty()) {
                    failedFirst = failedFirst + bad.associateWith { if (it in o.refused) "refused" else "download" }
                    if (user) switchOffLocked(bad)
                }
            }
            if (o.blocked || staged.isEmpty()) {
                // AfterFetch with nothing staged: rebuild if a switch left the engine behind, else idle.
                staging.deleteRecursively()
                endJobLocked()
                lock.notifyAll()
                runCompileHere = false
            } else {
                job = "compile"
                jobFloor = false
                fetching = emptySet()
                jobStagedIds = staged.keys.toSet()
                want = enabled intersect ((base?.have ?: emptySet()) + staged.keys)
                runCompileHere = true
            }
        }
        if (!runCompileHere) {
            emit()
            return o
        }
        emit()
        val w = synchronized(lock) { want }
        val ended = runCompile(e, kind, floor = false, base = base, staged = staged, wantIds = w, count = staged.keys - (base?.have ?: emptySet()))
        when (ended) {
            "live" -> o.live = true
            "stale" -> o.stale = true
            // A canary failed, or the compile failed or ran out of time: the copies in use stay.
            else -> o.refused.addAll(staged.keys)
        }
        synchronized(lock) {
            jobStagedIds = null
            if (kind == "download" && ended == "canary" && e == epoch) {
                // A downloaded list whose engine failed its canary is still off the phone. After any other failure a new
                // list is off again, and one set aside is tried again: neither says anything about the file.
                val bad = (staged.keys intersect enabled) - (active?.have ?: emptySet())
                val aside = bad intersect kept.keys
                if (bad.isNotEmpty()) {
                    // Of several set aside nobody knows which it was, so no row says that its file was no good.
                    failedFirst = failedFirst + (if (aside.size > 1) bad - aside else bad).associateWith { "refused" }
                    asideRefusedLocked(aside)
                    if (user) switchOffLocked(bad)
                }
            }
        }
        return o
    }

    /**
     * Whether [list]'s text comes from the APK instead of the network: always for a list only the APK carries, and for
     * any bundled list the phone has no copy of yet (one added by an app update, whose stored texts predate it). Such a
     * list is on the phone as soon as it is compiled, and its row never shows a download error.
     */
    private fun fromApk(list: FilterList, old: Meta?): Boolean = list.bundled && (!list.refresh || old == null)

    /** A tapped switch whose first download failed goes back off, and the saved switches follow. */
    private fun switchOffLocked(ids: Set<String>) {
        enabled = enabled - ids
        app?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)?.edit()?.putString("enabled", JSONArray(enabled.toList()).toString())?.apply()
    }

    /**
     * The checks on one downloaded text, after transport: shape (enough rules, few unreadable lines), then its change
     * from the copy in use ([ListChange]): too short is refused, too big a change is held.
     */
    private fun checkList(c: Context, list: FilterList, file: File, oldFile: File?, old: Meta?, mirror: Boolean): Checked {
        val r = JSONObject(NativeCore.nativeFiltersInspect(file.path, list.format, oldFile?.path ?: ""))
        if (!r.optBoolean("ok")) return Checked.Refused
        val rules = r.optInt("rules")
        val bad = r.optInt("bad_lines")
        val added = r.optInt("added")
        val removed = r.optInt("removed")
        if (rules < list.floor) {
            Log.w(TAG, "${list.id}: refused, $rules rules is under its floor of ${list.floor}")
            return Checked.Refused
        }
        // uBlock Origin's lists use options only uBlock Origin reads (`$urlskip` is 15% of uBO privacy), so the share of
        // unreadable lines is compared with the copy in use, not with a fixed 5%.
        val share = bad.toDouble() / (rules + bad).coerceAtLeast(1)
        val oldShare = old?.let { it.bad.toDouble() / (it.rules + it.bad).coerceAtLeast(1) } ?: 0.0
        // A catalog list's first download has no copy to compare with. uBlock Origin's URL tracking list alone has 6.7%
        // lines this engine can't read (`$removeparam` with no value, regex values) and its privacy list 15.7%, yet both
        // are sound, so that first copy gets a wider allowance; later copies are held to the one in use.
        val firstCatalog = old == null && list.pinnedFirst
        if (share > (if (firstCatalog) FIRST_CATALOG_UNREADABLE else maxOf(0.05, oldShare + 0.05))) {
            Log.w(TAG, "${list.id}: refused, ${"%.1f".format(share * 100)}% unreadable lines")
            return Checked.Refused
        }
        val prefs = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        // The cap grows with the copy's age, a point a day, so a phone that was off for a month isn't held up by a month
        // of ordinary edits.
        val ageDays = old?.updatedAt?.let { ((now - it) / DAY_MS).coerceAtLeast(0) } ?: 0L
        val verdict = ListChange.judge(list.fastRefresh, rules, added, removed, old?.let { ListChange.Copy(it.rules, it.apk, ageDays) })
        if (verdict == ListChange.Verdict.REFUSED) {
            Log.w(TAG, "${list.id}: refused, $rules rules is under half of the ${old?.rules} in use")
            return Checked.Refused
        }
        val back = verdict == ListChange.Verdict.OVER_CAP && old != null && rules > old.rules && wholeAgain(c, list, file)
        if (!back && (verdict == ListChange.Verdict.OVER_CAP || verdict == ListChange.Verdict.SHRUNK)) {
            val why = if (verdict == ListChange.Verdict.SHRUNK) "too many of its rules gone" else "over the change cap of ${"%.0f".format(ListChange.cap(ageDays) * 100)}%"
            Log.w(TAG, "${list.id}: ${added} rules added and ${removed} removed, $why")
            logDiffSample(list.id, file, oldFile)
            // A copy from jsDelivr's pinned commit is only a fallback for the list's own host, so it never passes the cap
            // alone; for a catalog list it IS the route (pinnedFirst), and waits out the same three days as any other.
            if (mirror && !list.pinnedFirst) return Checked.Held
            val hold = ListChange.hold(readHold(prefs, list.id), verdict, now)
            if (!ListChange.waitedOut(hold, now)) {
                saveHold(prefs, list.id, hold)
                return Checked.Held
            }
            // The same kind of change, served by the list's own host for three days: a real rewrite, accepted.
            Log.i(TAG, "${list.id}: served for three days by its own host; accepted")
        }
        saveHold(prefs, list.id, null)
        return Checked.Ok(rules, bad, changed = old == null || added + removed > 0)
    }

    /** [file] is about the text the APK carries: a fast-tier list that was cut short is whole again ([ListChange.wholeAgain]). */
    private fun wholeAgain(c: Context, list: FilterList, file: File): Boolean {
        if (!list.fastRefresh || !list.bundled) return false
        val apk = File("${file.path}.apk")
        try {
            val m = copyAsset(c, list.id, apk) ?: return false
            val r = JSONObject(NativeCore.nativeFiltersInspect(file.path, list.format, apk.path))
            return r.optBoolean("ok") && ListChange.wholeAgain(r.optInt("rules"), r.optInt("added"), r.optInt("removed"), m.rules)
        } finally {
            apk.delete()
        }
    }

    private fun readHold(p: SharedPreferences, id: String): ListChange.Hold? {
        val shrunk = p.getLong("shrinkSince.$id", 0L)
        val since = if (shrunk != 0L) shrunk else p.getLong("capSince.$id", 0L)
        if (since == 0L) return null
        // Saved by a version that didn't note the last answer: its start is the only one known.
        val seen = p.getLong("holdSeen.$id", since)
        return ListChange.Hold(if (shrunk != 0L) ListChange.Verdict.SHRUNK else ListChange.Verdict.OVER_CAP, since, seen)
    }

    /** Saves the one change being held for [id], or that there is none. */
    private fun saveHold(p: SharedPreferences, id: String, hold: ListChange.Hold?) {
        val ed = p.edit().remove("shrinkSince.$id").remove("capSince.$id").remove("holdSeen.$id")
        if (hold != null) {
            ed.putLong(if (hold.verdict == ListChange.Verdict.SHRUNK) "shrinkSince.$id" else "capSince.$id", hold.since)
            ed.putLong("holdSeen.$id", hold.seen)
        }
        ed.apply()
    }

    /**
     * The list's own route served the copy in use again, so a change it held was not served three days in a row. A
     * fallback copy says nothing about that host.
     */
    private fun noLongerHeld(c: Context, list: FilterList, f: Fetched) {
        if (f.mirror && !list.pinnedFirst) return
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (readHold(p, list.id) != null) saveHold(p, list.id, null)
    }

    /** The first 50 rules added and removed, into the debug log, so a report shows what changed. */
    private fun logDiffSample(id: String, file: File, oldFile: File?) {
        if (oldFile == null) return
        try {
            Log.i(TAG, "$id added: ${DiffSample.between(file, oldFile, 50)}")
            Log.i(TAG, "$id removed: ${DiffSample.between(oldFile, file, 50)}")
        } catch (_: Throwable) {
        }
    }

    // endregion

    // region The blocked page

    /**
     * Which list holds a rule that blocks [host] as a page, for the blocked page's "is on <list>". The engine says only
     * whether to block (it keeps no source unless every rule's text is kept, which would cost megabytes), so this looks
     * for the usual page rules (`||host^`, `||host^$doc`, a hosts line) for the host and its parents in the texts in
     * use. Null when none is found; the page then says "one of your filter lists". Off the main thread: it reads files.
     */
    fun listFor(host: String?): String? {
        if (host.isNullOrEmpty()) return null
        val a = synchronized(lock) { active } ?: return null
        val names = ArrayList<String>()
        var h = host.lowercase().trimEnd('.')
        while (h.contains('.')) {
            names.add(h)
            h = h.substringAfter('.')
        }
        // The strings a rule for one of these names starts or ends with, made once, not for every line of 7 MB of lists.
        val starts = names.flatMap { listOf("||$it^", "||$it\$") }
        val ends = names.map { " $it" }
        val order = FilterCatalog.reasonOrder + (a.engine - FilterCatalog.reasonOrder.toSet())
        for (id in order) {
            if (id !in a.engine) continue
            val f = a.text(id)
            if (!f.isFile) continue
            try {
                val found = f.useLines { lines ->
                    lines.any { line ->
                        // Most lines are not a page rule at all; "||" and a hosts line's address are cheap to test first.
                        (line.startsWith("||") && starts.any { line.startsWith(it) }) ||
                            ends.any { line.endsWith(it) } || names.any { line == it }
                    }
                }
                if (found) return id
            } catch (_: Throwable) {
            }
        }
        return null
    }

    // endregion

    // region Status

    fun status(): Map<String, Any?> = synchronized(lock) { statusLocked() }

    /**
     * An engine with [id] in it is on its way (the model's Coming): the first one, or the running job's. A rebuild for a
     * switch counts for every list, as what it cancelled starts again right after it ([afterLiveLocked], [undoLocked]).
     */
    private fun comingLocked(id: String): Boolean = when {
        active == null -> true
        job == "idle" -> false
        job == "fetch" -> id in fetching
        else -> jobKind == "rebuild" || id in want
    }

    private fun statusLocked(): Map<String, Any?> {
        val a = active
        val state = when {
            a == null -> "starting"
            job == "idle" -> "ready"
            jobKind == "update" -> "updating"
            // A first download or a check of the quick fixes keeps the engine in use: a page opens on it and doesn't
            // wait for the download or its compile, and Settings shows neither as an update of the lists.
            jobKind == "download" || jobKind == "quickFix" -> "ready"
            else -> "applying"
        }
        val ids = FilterCatalog.builtIn.map { it.id } + custom.keys + catalog.keys
        val lists = ids.map { id ->
            val m = a?.lists?.get(id) ?: kept[id]
            mapOf(
                "id" to id,
                "url" to (custom[id] ?: catalog[id]?.first ?: FilterCatalog.builtIn(id)?.url),
                "custom" to (id in custom),
                "on" to (id in enabled),
                "onPhone" to (m != null),
                "updatedAt" to m?.updatedAt?.toDouble(),
                "rules" to m?.rules?.toDouble(),
                "downloading" to (id in downloading),
                "failed" to when {
                    id in failedFirst -> failedFirst[id]
                    // Its text is on the phone, but a row with rules and a time would say that it blocks.
                    id in waiting || (id in kept && id in enabled && a?.lists?.containsKey(id) != true && !comingLocked(id)) -> "waiting"
                    id in failedUpdate -> "update"
                    else -> null
                },
            )
        }
        return mapOf(
            "ok" to true,
            "state" to state,
            "lists" to lists,
            "reverted" to reverted,
            "revertCount" to revertCount,
            "lastUpdate" to lastUpdate,
            // The switches are known but the browser, Settings and updates have yet to request the engine.
            "loadsWithBrowser" to (a == null && started && !loadStarted),
        )
    }

    private fun emit() {
        val l = listener ?: return
        try {
            l(status())
        } catch (_: Throwable) {
        }
    }

    // endregion

    // region Files and prefs

    private fun readPrefs(c: Context) {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        try {
            p.getString("enabled", null)?.let { s ->
                val a = JSONArray(s)
                enabled = (0 until a.length()).map { a.getString(it) }.toSet()
            }
            p.getString("custom", null)?.let { s ->
                val o = JSONObject(s)
                custom = o.keys().asSequence().associateWith { o.getString(it) }
            }
            p.getString("catalog", null)?.let { s ->
                val o = JSONObject(s)
                catalog = o.keys().asSequence().mapNotNull { id ->
                    val e = o.optJSONObject(id) ?: return@mapNotNull null
                    id to (e.optString("url") to e.optString("format"))
                }.filter { (id, v) -> FilterCatalog.catalog(id, v.first, v.second) != null }.toMap()
            }
        } catch (_: Exception) {
            // Unreadable: the defaults, as on a fresh install.
        }
        try {
            p.getString("loadFailed", null)?.let { s ->
                val a = JSONArray(s)
                failedFirst = failedFirst + (0 until a.length()).associate { a.getString(it) to "load" }
            }
            p.getString("retry", null)?.let { s ->
                val o = JSONObject(s)
                retry = o.keys().asSequence().mapNotNull { id ->
                    val r = o.optJSONObject(id) ?: return@mapNotNull null
                    id to SetAside.Tries(r.optInt("tries"), r.optLong("after"))
                }.toMap()
            }
        } catch (_: Exception) {
            // Unreadable: no marks, so each list gets its tries again.
        }
    }

    /**
     * Saves the `load` marks and the [retry] counts. [now] is for the count taken as a compile starts: written before
     * the compile, so a start after Android closed Maglev during it finds the try counted. False when that failed.
     */
    private fun saveMarksLocked(now: Boolean = false): Boolean {
        val c = app ?: return false
        val r = JSONObject()
        for ((id, v) in retry) r.put(id, JSONObject().put("tries", v.count).put("after", v.after))
        val ed = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("loadFailed", JSONArray(failedFirst.filterValues { it == "load" }.keys.toList()).toString())
            .putString("retry", r.toString())
        return if (now) ed.commit() else {
            ed.apply()
            true
        }
    }

    /** A compile of [ids], lists not on the phone yet, starts: one more try each ([retry]), saved at once. False when it couldn't be. */
    private fun countTriesLocked(ids: Set<String>): Boolean {
        if (ids.isEmpty()) return true
        val now = System.currentTimeMillis()
        counted = epoch to ids.associateWith { retry[it] }
        retry = retry + ids.associateWith { SetAside.counted(retry[it], now) }
        if (!saveMarksLocked(now = true)) return false
        // Maglev left the screen before the compile got this far.
        if (app?.let { keptRunning(it) } == false) cutOffLocked()
        return true
    }

    /** A switch cancelled the compile of this epoch: the tries it counted go back to what they were. */
    private fun uncountLocked() {
        val (e, before) = counted ?: return
        counted = null
        if (e != epoch) return
        val r = retry.toMutableMap()
        for ((id, v) in before) if (v == null) r.remove(id) else r[id] = v
        retry = r
        saveMarksLocked(now = true)
    }

    private fun listDef(id: String): FilterList? = FilterCatalog.builtIn(id)
        ?: custom[id]?.let { FilterCatalog.custom(id, it) }
        ?: catalog[id]?.let { FilterCatalog.catalog(id, it.first, it.second) }

    private fun formatOf(id: String) = listDef(id)?.format ?: "standard"

    private fun readTries(c: Context): Int = try {
        File(root(c), "tries").readText().trim().toInt()
    } catch (_: Exception) {
        0
    }

    private fun writeTries(c: Context, n: Int) {
        try {
            writeAtomic(File(root(c), "tries"), n.toString().toByteArray())
        } catch (_: Exception) {
        }
    }

    /** The APK's copy of a list into [dest], with its "Updated" time from its first line. Null when the APK has none. */
    private fun copyAsset(c: Context, id: String, dest: File): Meta? = try {
        val sha = c.assets.open("$ASSETS/$id.txt").use { input ->
            FilterFetch.writeHashed(dest) { input.copyTo(it) }
        }
        val first = dest.bufferedReader().use { it.readLine() } ?: ""
        val at = first.removePrefix("! maglev-updated-at:").trim().toLongOrNull()?.takeIf { first.startsWith("! maglev-updated-at:") }
        val r = JSONObject(NativeCore.nativeFiltersInspect(dest.path, formatOf(id), ""))
        Meta(at, null, null, r.optInt("rules"), r.optInt("bad_lines"), sha, apk = true)
    } catch (_: Exception) {
        null
    }

    private fun keptDir(c: Context) = File(root(c), "kept")

    private fun readKept(c: Context): Map<String, Meta?> = try {
        val o = JSONObject(File(keptDir(c), "manifest.json").readText())
        o.keys().asSequence().associateWith { id ->
            if (o.isNull(id) || !File(keptDir(c), "$id.txt").isFile) null else Meta.of(o.getJSONObject(id))
        }
    } catch (_: Exception) {
        emptyMap()
    }

    /**
     * Reads [kept], once per process: at start, or before that when a page already had the APK's texts compiled. Files
     * the manifest doesn't name are left over, and go.
     */
    private fun loadKeptLocked(c: Context) {
        if (keptRead) return
        keptRead = true
        kept = readKept(c)
        val named = kept.keys.map { "$it.txt" } + "manifest.json"
        keptDir(c).listFiles()?.forEach { if (it.name !in named) it.delete() }
    }

    /**
     * The APK's texts are about to become the generation in use, and the stored one goes: sets the texts of its
     * switched-on lists aside that the APK has no copy of. Without this, a phone too slow to compile everything within a
     * page's wait after an app update has to download them again, and has nothing while it is offline.
     *
     * The lists are named first and the texts then moved, so each text is whole in one of the two places however Android
     * closes Maglev, and [startUp] finds it. A move needs no space, and no time while pages wait for [lock].
     */
    private fun keepTextsLocked(c: Context) {
        loadKeptLocked(c)
        val gen = readCurrent(root(c)) ?: return
        val ids = (enabled intersect gen.have) - FilterCatalog.bundledIds
        if (ids.isEmpty()) return
        // With no space even for the names, the texts stay where they are: a start that finds them unnamed deletes them.
        if (!saveKeptLocked(c, kept + ids.associateWith { gen.lists.getValue(it) })) return
        val lost = ids.filter { !gen.text(it).renameTo(File(keptDir(c), "$it.txt")) }
        if (lost.isNotEmpty()) saveKeptLocked(c, kept + lost.associateWith { null })
        Log.i(TAG, "texts set aside: $ids, lost: $lost")
    }

    private fun dropKeptLocked(ids: Set<String>) {
        val c = app ?: return
        val gone = kept.keys intersect ids
        if (gone.isEmpty()) return
        saveKeptLocked(c, kept - gone)
        for (id in gone) File(keptDir(c), "$id.txt").delete()
    }

    /** The text set aside for [id] is no use any more. The list stays in [kept], so it stays on and is downloaded. */
    private fun loseTextLocked(id: String) {
        val c = app ?: return
        if (kept[id] == null) return
        saveKeptLocked(c, kept + (id to null))
        File(keptDir(c), "$id.txt").delete()
    }

    /** False when the manifest couldn't be written: then only this process knows. */
    private fun saveKeptLocked(c: Context, next: Map<String, Meta?>): Boolean {
        kept = next
        return try {
            val o = JSONObject()
            for ((id, m) in next) o.put(id, m?.toJson() ?: JSONObject.NULL)
            writeAtomic(File(keptDir(c), "manifest.json"), o.toString().toByteArray())
            true
        } catch (t: Throwable) {
            Log.w(TAG, "couldn't save which texts are set aside: ${t.message}")
            false
        }
    }

    private fun linkOrCopy(src: File, dest: File) {
        try {
            android.system.Os.link(src.path, dest.path)
        } catch (_: Throwable) {
            src.copyTo(dest, overwrite = true)
        }
    }

    /** Renames the staging folder to the next generation and points `current` at it (one atomic rename). */
    private fun promote(c: Context, staging: File, metas: Map<String, Meta>, built: Set<String>): Gen? = try {
        val root = root(c)
        val n = (root.listFiles()?.mapNotNull { it.name.removePrefix("gen-").toLongOrNull() }?.maxOrNull() ?: 0L) + 1
        val dir = File(root, "gen-$n")
        if (!staging.renameTo(dir)) throw IllegalStateException("rename failed")
        writeAtomic(File(root, "current"), "gen-$n".toByteArray())
        Gen(dir, metas, built)
    } catch (t: Throwable) {
        Log.w(TAG, "promote failed: ${t.message}")
        null
    }

    private fun writeAtomic(target: File, bytes: ByteArray) {
        target.parentFile?.mkdirs()
        val tmp = File(target.parentFile, target.name + ".tmp")
        FileOutputStream(tmp).use { out ->
            out.write(bytes)
            out.flush()
            out.fd.sync()
        }
        if (!tmp.renameTo(target)) {
            tmp.delete()
            throw IllegalStateException("rename failed")
        }
    }

    /** Read in pieces: the largest list is over 5 MB, and as one string it doesn't fit the 48 MB heap of some Android 7 phones. */
    private fun sha256(input: InputStream): String {
        val d = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(64 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            d.update(buf, 0, n)
        }
        return d.digest().joinToString("") { "%02x".format(it) }
    }

    // endregion
}
