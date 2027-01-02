package com.maglev.engine

import android.app.ActivityManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import com.maglev.engine.videosites.CoverFetch
import com.maglev.engine.videosites.LateCoverWorker
import android.media.MediaScannerConnection
import android.content.Intent
import android.os.StatFs
import android.net.Uri
import android.provider.DocumentsContract
import android.os.SystemClock
import android.service.quicksettings.TileService
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.maglev.engine.browser.passwords.DownloadSite
import com.maglev.engine.service.TileModel
import com.maglev.engine.debrid.DebridAccounts
import com.maglev.engine.debrid.DebridAlerts
import com.maglev.engine.debrid.DebridWait
import com.maglev.engine.debrid.SavedKeyCheck
import com.maglev.engine.network.BoostController
import com.maglev.engine.network.BoostPrefs
import com.maglev.engine.network.NetworkGovernanceManager
import com.maglev.engine.network.NetworkLink
import com.maglev.engine.network.NetworkRules
import com.maglev.engine.storage.Admission
import com.maglev.engine.storage.DebridDestination
import com.maglev.engine.storage.DownloadFileCheck
import com.maglev.engine.feeds.FeedScheduler
import com.maglev.engine.feeds.FeedStore
import com.maglev.engine.power.PowerGovernanceManager
import com.maglev.engine.schedule.ScheduleEvaluator
import com.maglev.engine.schedule.ScheduleManager
import com.maglev.engine.schedule.ScheduleState
import com.maglev.engine.news.News
import com.maglev.engine.service.CopyOwners
import com.maglev.engine.service.RemovalRequest
import com.maglev.engine.service.RemovalIdentity
import com.maglev.engine.service.removeWhenAvailable
import com.maglev.engine.service.NewsCompletions
import com.maglev.engine.service.NewsLoad
import com.maglev.engine.service.AutoExit
import com.maglev.engine.service.CompletionPolicy
import com.maglev.engine.service.CompletionWindow
import com.maglev.engine.service.DownloadBatch
import com.maglev.engine.service.DownloadNoticeModel
import com.maglev.engine.service.DownloadNoticeText
import com.maglev.engine.service.NoticeFollow
import com.maglev.engine.service.NoticeGate
import com.maglev.engine.service.NoticeIds
import com.maglev.engine.service.NoticePoster
import com.maglev.engine.service.NoticePrefs
import com.maglev.engine.service.NotStarted
import com.maglev.engine.service.StorageGuard
import com.maglev.engine.service.StorageHealthDriver
import com.maglev.engine.service.MaglevTileService
import com.maglev.engine.service.MaglevTorrentService
import com.maglev.engine.service.Notifications
import com.maglev.engine.service.TransferSummary
import com.maglev.engine.storage.FileActions
import com.maglev.engine.storage.ShareSelection
import com.maglev.engine.storage.GalleryHide
import com.maglev.engine.storage.CopyFailures
import com.maglev.engine.storage.SafCopyTemp
import com.maglev.engine.storage.DownloadTarget
import com.maglev.engine.storage.SafStorageManager
import com.maglev.engine.storage.SafStorageManager.TorrentPublicationKey
import com.maglev.engine.storage.SafStorageManager.TorrentPublicationReceipt
import com.maglev.engine.storage.PublicationRecovery
import com.maglev.engine.storage.TorrentPublications
import com.maglev.engine.storage.MediaScanPaths
import com.maglev.engine.storage.DownloadTree
import com.maglev.engine.storage.StorageManager
import com.maglev.engine.storage.Mp3Converter
import com.maglev.engine.storage.Mp3Route
import com.maglev.engine.storage.OpusRoute
import com.maglev.engine.storage.M4aRoute
import com.maglev.engine.storage.StreamMuxer
import com.maglev.engine.util.Json
import com.maglev.engine.util.OwnNetwork
import com.maglev.engine.util.TorrentFetcher
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.ExecutorCoroutineDispatcher
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import java.io.File
import java.nio.ByteBuffer
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

/** User-visible governance rules. */
data class Governance(
    val wifiOnly: Boolean = false,
    val chargingOnly: Boolean = false,
    val batteryCutoffPct: Int = 0,
    val autoExitOnComplete: Boolean = false,
    /** Pause while the active network is not a VPN. */
    val vpnOnly: Boolean = false,
    /** Seeding torrents keep going on mobile data. Off by default. */
    val seedOnMobileData: Boolean = false,
    /** Wi-Fi and mobile data together. Saved here so a headless restart knows it. */
    val boost: BoostPrefs = BoostPrefs(),
)

/**
 * Process-wide owner of the engine. The Expo module and the foreground service both talk to this object,
 * so downloads keep running when the JS context is gone.
 */
object EngineHost {
    private const val TAG = "MaglevEngine"
    /** Where "Move to phone storage" puts a file, as the app names it. */
    private const val MOVED_FOLDER_NAME = "Download/Maglev"
    const val PREFS = "maglev_engine"
    private const val KEY_FGS_TIMEOUT = "fgs_timeout"
    private const val KEY_WANTED = "service_wanted"
    private const val KEY_ALIVE_AT = "last_alive_at"
    private const val KEY_USER_SHUTDOWN = "user_shutdown"
    private const val KEY_USER_PAUSED_ALL = "user_paused_all"
    /** Stop Maglev found no engine and did not start one: the next engine start pauses what it restores first. */
    private const val KEY_STOP_PENDING = "stop_pending"
    /**
     * Ids of the playlist queues and video jobs Stop Maglev holds: none of them runs until you resume it on its row, or
     * Resume all. Video work you start after the stop isn't held.
     */
    private const val KEY_VIDEO_HELD = "video_held_ids"
    /** Keys (`t:<id>`, `d:<id>`) of what Pause all stopped: the only ones the notification's Resume all starts. */
    private const val KEY_PAUSED_BY_ALL = "paused_by_all"
    private const val KEY_STAGED_IMPORTS = "staged_torrent_imports"
    private const val KEY_LIMIT_DOWN = "limitDownBps"
    private const val KEY_LIMIT_UP = "limitUpBps"
    private const val SCHEDULE_STOP_DELAY_MS = 10_000L
    private const val SCHEDULE_TICK_MS = 60_000L
    private const val NO_SPACE_MARGIN = 200L * 1024 * 1024
    const val KEY_KILLS = "background_kills"
    const val GOV_PREFS = "maglev_governance"
    /** Governance tag for "no default network". Rust applies it to link downloads, not to torrents. */
    const val TAG_OFFLINE = "offline"
    const val ENGINE_PREFS = PREFS
    private const val REASON_FGS_TIMEOUT = "fgs_timeout"
    /** Rust holds every transfer with this reason from `nativeInit` until the first governance pass. */
    private const val REASON_STARTUP = "startup"
    /** The VPN rule must hold this long before the session is rebuilt network-off (or back), so a flapping link does not cycle it. */
    private const val NETWORK_OFF_DEBOUNCE_MS = 3_000L
    /** Waits between attempts to bring the session back after a failed cycle; the last value repeats while the service lives. */
    private val ENGINE_RETRY_BACKOFF_MS = longArrayOf(2_000L, 5_000L, 15_000L, 30_000L, 60_000L)
    private const val SERVICE_RETRY_MS = 10_000L
    private const val TILE_REFRESH_MS = 2_000L
    private const val MAX_STAGED_COPIES = 2
    private const val COPY_RETRY_MS = 60_000L
    /** The biggest file a FAT32 card can hold (4 GiB less one byte). */
    private const val FAT32_MAX_FILE = 0xFFFF_FFFFL
    /** Prefix of link-download ids in the copy markers and sets, so they never collide with torrent ids. */
    private const val DL_PREFIX = "dl:"
    /**
     * Every this many polls Kotlin looks at the files of finished link downloads, as Rust's tick does for torrents
     * every 30 passes. A file deleted outside Maglev is noticed within this many polls even with the app open (it
     * runs only while the app is on screen; coming to the front checks at once).
     */
    private const val DOWNLOAD_CHECK_POLLS = 30
    private const val FEED_RESOLVE_MS = 20_000L
    /** How long a wait round lets Rust's poller ask the service before the result is read. A call may take up to 30 s. */
    private const val DEBRID_ROUND_MS = 35_000L
    /** A job still mid-step after this long is left for the next round. */
    private const val DEBRID_ROUND_MAX_MS = 120_000L
    private const val DEBRID_ROUND_STEP_MS = 5_000L
    private const val INIT_GIVE_UP_MS = 10 * 60_000L
    /** Poll period while something is busy, and the floor for any poll. */
    private const val BUSY_POLL_MS = 1000L
    /**
     * Poll period while nothing downloads, resolves, checks, streams or seeds, and in the background while only idle
     * seeding or a waiting queue is left (see pollFast). pollNow() wakes the loop at once.
     */
    private const val IDLE_POLL_MS = 5000L
    /** With the app out of sight, telemetry goes to JS at most this often. Coming back emits at once. */
    private const val BACKGROUND_EMIT_MS = 5000L
    /**
     * While Maglev is on screen its torrents' files are scanned this often, so a file deleted in split screen or while
     * Maglev stays open shows up within a minute, alongside the pass Rust runs every 30 ticks.
     */
    private const val FOREGROUND_SCAN_MS = 45_000L

    @Volatile private var ctx: Context? = null

    /** Set by the Expo module while JS is alive. Delivers events to JS. */
    @Volatile var emitter: ((String, Map<String, Any?>) -> Unit)? = null

    /** Serializes JNI calls issued on behalf of JS. */
    private val controlExecutor = Executors.newSingleThreadExecutor { Thread(it, "maglev-control") }
    private val control: ExecutorCoroutineDispatcher = controlExecutor.asCoroutineDispatcher()
    private val pollExecutor = Executors.newSingleThreadExecutor { Thread(it, "maglev-poll") }
    private val pollDispatcher: ExecutorCoroutineDispatcher = pollExecutor.asCoroutineDispatcher()

    /**
     * A folder can close between a check and the call, on any of these threads. A failed file call that nobody caught is
     * written down and ends only its own work. Anything else is a bug and still shows as one.
     */
    private val fileFailures = CoroutineExceptionHandler { _, e ->
        if (com.maglev.engine.storage.AllFilesAccess.isFileFailure(e)) {
            Log.w(TAG, "a file call failed: ${e.javaClass.simpleName}")
        } else {
            val thread = Thread.currentThread()
            thread.uncaughtExceptionHandler?.uncaughtException(thread, e)
        }
    }

    val scope = CoroutineScope(SupervisorJob() + control + fileFailures)
    private val pollScope = CoroutineScope(SupervisorJob() + pollDispatcher + fileFailures)
    val ioScope = CoroutineScope(SupervisorJob() + Dispatchers.IO + fileFailures)

    @Volatile private var initialized = false
    /**
     * Rust's `config_warning` from the call that started this session. The service often starts the engine
     * before JS does (headless start at launch), so JS's own init lands on the already-running path and has to
     * get the warning from here (issue #76: busy port note).
     */
    @Volatile private var startWarning: String? = null
    private var pollJob: Job? = null
    /** Wakes the poll loop out of its idle sleep so it re-reads the summary (something was added or resumed). */
    private val pollWake = Channel<Unit>(Channel.CONFLATED)
    /**
     * False until an Activity comes to the front ([onForeground]). A process started with no screen (the service after a
     * kill, a worker, the alarm) never sees one, and must count as "in the background" so alerts are posted.
     */
    @Volatile private var appInForeground = false
    /** Set when the app comes to the front: the next poll emits telemetry whatever the background throttle says. */
    @Volatile private var forceEmit = false
    @Volatile private var lastEmitAt = 0L
    private val telemetryGate = TelemetryGate()
    @Volatile private var lastPollAt = 0L
    /** When upload last ran fast (elapsedRealtime), 0 before that; picks the poll period like the service's locks. */
    @Volatile private var lastFastUpAt = 0L
    private val prevFinished = HashMap<String, Boolean>()
    /** Rows that last poll had failed writing to the folder; see [noteFolderErrors]. Touched only under the poll lock. */
    private val folderErrorIds = HashSet<String>()
    private val prevState = HashMap<String, String?>()
    /** Info-hashes already handed to the media scanner for their current completion. */
    private val mediaScanned = ConcurrentHashMap.newKeySet<String>()
    private val pollLock = Any()

    // The poller owns this snapshot. Each copy captures its own generation before leaving the poll.
    private var stagedNews: NewsCompletions.Snapshot? = null
    private val awaitingPublication = ConcurrentHashMap.newKeySet<String>()
    private val newsCompletions by lazy {
        val c = checkNotNull(ctx).applicationContext
        val journal = newsJournal(c)
        // A failed preferences commit can leave an in-memory value without a disk record.
        // Keep the last-resort copy independent and retire it only after a successful write.
        val retry by lazy { c.getSharedPreferences("maglev_news_retry", Context.MODE_PRIVATE) }
        fun retries() = retry.getStringSet("verified", null)?.toSet().orEmpty()
        NewsCompletions(
            pending = { call { NativeCore.nativeNewsPending() } },
            readMarker = { journal.getString("copy:$it", null) },
            writeMarker = { marker, key -> writeCopyGeneration(c, "copy:$marker", key) },
            load = { journal.getStringSet("verified", null)?.toSet().orEmpty() + retries() },
            save = { keys ->
                val saved = journal.edit().putStringSet("verified", keys).commit()
                if (saved && retry.contains("verified")) retry.edit().remove("verified").commit()
                saved
            },
            rescue = { key -> retry.edit().putStringSet("verified", retries() + key).commit() },
            delivered = { key -> isOk(call { NativeCore.nativeNewsDelivered(key) }) },
            activity = { News.activity(c, it) },
            success = { key, live, busy -> News.success(c, key, live, busy) },
            ack = { keys -> isOk(call { NativeCore.nativeNewsAck(org.json.JSONArray(keys).toString()) }) },
        )
    }

    private fun newsJournal(c: Context) = c.getSharedPreferences("maglev_news_publications", Context.MODE_PRIVATE)

    private fun writeCopyGeneration(c: Context, slot: String, generation: String?): Boolean {
        val journal = newsJournal(c)
        val previous = journal.getString(slot, null)
        if (previous == generation) return true
        if (journal.edit().putString(slot, generation).commit()) return true
        // A failed commit still changes SharedPreferences in memory.
        journal.edit().putString(slot, previous).commit()
        return false
    }

    /** A poll overlapping admission cannot certify idle, even if it returns last. */
    private fun <T> admitting(block: () -> T): T {
        val c = ctx ?: return block()
        return News.admitting(c, block)
    }

    /** Invalidate reminder idle reads for native calls that can start or reopen work. */
    internal fun admit(block: () -> String) = admitting { call(block) }

    /** Recheck a conditional start after admission, or leave the monitor free while Android posts. */
    private fun (() -> Boolean).admitIfReady(
        afterNotification: (() -> Unit)? = null,
        block: () -> String,
    ): Map<String, Any?>? = News.tryAdmitting(afterNotification) {
        if (this()) call(block) else null
    }

    private fun rulesChanged() = Json.failure("BLOCKED", "Transfer rules changed. Try again.")

    private fun newsUnknown() {
        ctx?.let { News.activity(it, true) }
    }

    /** The repeating on-screen file scan ([startForegroundScans]); null while the app is in the background. */
    private var foregroundScanJob: Job? = null
    private val foregroundScanLock = Any()
    /** File scans and Needs your choice answers running now; the repeating scan skips a pass while either runs. */
    private val scansInFlight = AtomicInteger(0)
    private val resolvesInFlight = AtomicInteger(0)

    /**
     * Serializes init, ensureStarted, headlessStart and shutdownEngine. Without it an init that runs while a shutdown is in flight
     * starts a fresh Rust engine that the shutdown then takes, leaving `initialized == true` and no engine.
     * Order: lifecycleLock, then pollLock. Nothing holding pollLock may call these four. It is a JVM monitor, so it is reentrant on one thread.
     */
    private val lifecycleLock = Any()
    /** Raised by every shutdown. A headless start queued before a shutdown must not bring the engine back. */
    private val shutdownEpoch = AtomicLong(0)
    private var initOnlySince = 0L
    /** Torrents whose staged copy was freed at the seed limit in this process. */
    private val seedLimitFreed = ConcurrentHashMap.newKeySet<String>()
    // Torrents whose staged copy is being freed right now (see freeStagedAtSeedLimit): Resume answers them as freed.
    private val freeingAtStop = ConcurrentHashMap.newKeySet<String>()
    private val autoExit = AutoExit()
    /** Per torrent: seen DOWNLOADING since it was last unfinished. Guarded by [prevFinished]. */
    private val sawDownloadingById = HashMap<String, Boolean>()
    /** Per torrent: when the user removed files from it while it was finished (elapsedRealtime). Guarded by [prevFinished]. */
    private val quietCompletion = HashMap<String, Long>()
    private const val QUIET_COMPLETION_MS = 30_000L
    /** Latest summary for the Quick Settings tile. Null until the first poll after init. */
    @Volatile private var lastSummary: TransferSummary? = null
    /** What the summary notification says now: the foreground start builds from it. Null until the first poll after init. */
    @Volatile private var lastNotice: DownloadNoticeModel.Notice? = null
    /** Counts the finishes of the open batch; the one sound is made when it ends. */
    private val noticeBatch = DownloadBatch()
    /** The items the last poll saw, so a shutdown can say who was paused. */
    @Volatile private var lastNoticeItems: List<DownloadNoticeModel.Item> = emptyList()
    /** Keys whose own notification replaces the summary's count: the followed items that really have one right now. */
    @Volatile private var noticeFollowed: Set<String> = emptySet()
    /** Per finished item: its "Open" action, built when it finished, taken when the batch's one notice names it. */
    private val finishOpen = ConcurrentHashMap<String, PendingIntent>()
    /** Serialize new batches, edits and removals through the poster handoff. */
    private val batchDoneLock = CompletionWindow()
    private val hostPauseAll = HostPauseAllState(
        load = { ctx?.let(::loadStagedImports) },
        save = { state -> ctx?.let { saveStagedImports(it, state) } == true },
    )

    private fun loadStagedImports(c: Context): HostPauseAllState.Saved {
        val p = prefs(c)
        val keys = p.getStringSet(KEY_PAUSED_BY_ALL, null)?.toSet().orEmpty()
        val records = p.getString(KEY_STAGED_IMPORTS, null)?.let(Json::parseObject).orEmpty()
        val imports = records.mapNotNull { (key, value) ->
            val record = value as? Map<*, *> ?: return@mapNotNull null
            val tree = record["tree"] as? String ?: return@mapNotNull null
            val step = HostPauseAllState.Step.entries.find { it.name == record["step"] } ?: HostPauseAllState.Step.COPY
            // A tap counted in this new process supersedes any start owed by the previous one.
            val prepared = record["prepared"] == true || (record["prepared"] == null && record["start"] == true)
            val start = if (!prepared && record["start"] == true) 0L else null
            key to HostPauseAllState.Import(tree, start, step, record["manual"] == true, prepared)
        }.toMap()
        return HostPauseAllState.Saved(keys, imports)
    }

    private fun saveStagedImports(c: Context, state: HostPauseAllState.Saved): Boolean {
        val imports = state.imports.mapValues { (_, plan) ->
            mapOf(
                "tree" to plan.tree, "start" to (plan.resumeAt != null), "step" to plan.step.name,
                "manual" to plan.manualPause, "prepared" to plan.prepared,
            )
        }
        return try {
            prefs(c).edit().putStringSet(KEY_PAUSED_BY_ALL, HashSet(state.keys))
                .putString(KEY_STAGED_IMPORTS, Json.toJson(imports)).commit()
        } catch (e: Exception) {
            Log.w(TAG, "could not save folder imports and pauses", e)
            false
        }
    }
    private var lastTileModel: TileModel? = null
    private var lastTileAt = 0L

    @Volatile private var governance = Governance()
    // Guarded by the governance monitor. Null records an update that Rust may have applied without confirming it.
    private val lastAllowed = HashMap<String, Boolean?>()
    @Volatile private var governanceInputs: GovernanceInputs? = null
    // A confirmed pass, including holds and speed limits. Capacity publication reads it without the governance lock.
    @Volatile private var confirmedReleaseInputs: GovernanceInputs? = null
    private val fgsTimeoutLock = Any()
    private var fgsTimeoutVersion = Any()
    private var fgsTimeoutReleaseRequested = false
    /** Last metered flag pushed to the engine; null forces the next push. */
    private var lastMetered: Boolean? = null
    @Volatile private var net: NetworkGovernanceManager? = null
    /** True while a [restartEngine] runs. A second call fails with INVALID_STATE. */
    private val restarting = AtomicBoolean(false)
    /** A Stop Maglev is running (set at its tap): a second tap, a feed drain, a Start all or an app open must not act on half-stopped state. */
    private val stopping = AtomicBoolean(false)
    /**
     * Each feed add judges the hold and adds under this, and Stop Maglev passes it before it pauses: an add that was
     * judged before the stop began lands before the pause, and one judged after sees [stopping].
     */
    private val feedAddGate = Any()
    /**
     * The engine runs but Rust keeps its startup hold, because the pause Stop Maglev left for this start failed twice.
     * Opening Maglev tries that pause again. Touched under [lifecycleLock].
     */
    @Volatile private var startupHeldForStop = false
    // Watchers can run as soon as initialized is true. Only the forced pass after Stop arms release.
    private var startupPending = false
    private var governanceRetryJob: Job? = null
    /** Whether the running session was built network-off (no DHT, no listener) because the VPN rule blocked at the time. */
    @Volatile private var networkOffApplied = false
    private var networkOffJob: Job? = null
    /** Re-tries a session start that failed after a cycle. Touched only under [lifecycleLock] (and cancelled by shutdown). */
    private var engineRetryJob: Job? = null
    @Volatile private var power: PowerGovernanceManager? = null
    private var boost: BoostController? = null

    @Volatile private var holdForPaused = false

    // Scheduler. Global limits are the user's values, never the schedule-adjusted ones.
    private var savedGlobalLimits: Pair<Long?, Long?> = null to null
    @Volatile private var globalLimits: Pair<Long, Long>? = null
    private var lastPushedLimits: Pair<Long, Long>? = null
    private var scheduleIdleSince = 0L
    private var lastScheduleTick = 0L
    @Volatile private var serviceBlocked = false
    private var lastServiceAttempt = 0L
    /** Link downloads waiting for a new link, as last announced. Resets with the process, so a restore posts again. */
    @Volatile private var needsLinkShown = 0
    /** How many of those the browser's session may still help (`session_wait` is "open"), as last announced. */
    @Volatile private var needsYouShown = 0
    private var lastHeartbeat = 0L

    // Marker ownership precedes queue marks, selection, download receipts and the news journal.
    // Polls consult only lock-free owner reads while holding the news journal lock.
    // Refuse extra work before reserving a row. The next poll retries it against current ownership.
    private val copying = CopyOwners(maxActive = MAX_STAGED_COPIES)
    /** The claimed tree and both progress fractions travel together in every poll. */
    private data class CopyProgress(
        val tree: String,
        val attempt: Long,
        val display: Double? = null,
        val admission: Double = 0.0,
    )
    private val nextCopyAttempt = AtomicLong()
    private val copyProgress = ConcurrentHashMap<String, CopyProgress>()
    private val copyFailures = CopyFailures()
    // A worker can publish between completion detection and the service decision.
    @Volatile private var copyObserved = false

    /** Check the actual copy destination again in case permission changed during the write. */
    private fun grantRevoked(c: Context, tree: android.net.Uri): Boolean =
        copyFailures.revoked { SafStorageManager.hasPersistedPermission(c, tree) }

    /** The default folder changed. Retry copies that were waiting for a pick. */
    fun forgetCopyNoAutoRetry() {
        copyFailures.picked()
    }

    /** A one-off grant only reopens short copies to that exact tree, including torrent subfolders. */
    fun retryPickedCopies(tree: String) {
        copyFailures.picked(tree)
        ctx?.let(::retryCopyDeletes)
        setTargetFree(null)
        pollNow()
    }

    /**
     * Why a copy failed, when the folder's drive is the reason: `too_big` (FAT32 stops at 4 GB) or `card_full`. Rows
     * carry it as `copy_failed_reason`, so the app names the cause instead of asking to pick the folder again.
     */
    private val copyFailedWhy = ConcurrentHashMap<String, String>()
    /**
     * Copies the folder can never hold (too big for its card's format), with the folder they failed in. They are not
     * tried again every [COPY_RETRY_MS]: each try would write up to 4 GB to the card for nothing. Another folder tries.
     */
    private val copyGaveUp = ConcurrentHashMap<String, String>()
    private val safSweepStarted = AtomicBoolean(false)

    /**
     * Finished link downloads whose file the latest check found absent (deleted or moved outside Maglev). Memory only:
     * the first check after a restart finds them again. Rows in it carry `file_missing` (see [withFileMissing]).
     */
    private val missingDownloads = ConcurrentHashMap.newKeySet<String>()
    private val downloadCheckLock = Any()
    private var checkingDownloads = false
    // A due check can satisfy a refused scan, but must leave requests made during this read alone.
    @Volatile private var downloadCheckDeferred = false
    // Claim before the list read so a scan requested during it still gets a fresh list.
    private val downloadCheckPending = AtomicBoolean(false)
    /** Starts at the threshold so the first poll after start runs a check. */
    @Volatile private var pollsSinceDownloadCheck = DOWNLOAD_CHECK_POLLS
    @Volatile private var lastCopyError: String? = null

    private val bitfieldBuffer: ByteBuffer by lazy { ByteBuffer.allocateDirect(256) }

    fun attach(context: Context) {
        NoticePoster.attach(context.applicationContext)
        if (ctx == null) {
            ctx = context.applicationContext
            governance = loadGovernance(context.applicationContext)
            val saved = context.applicationContext.getSharedPreferences(GOV_PREFS, Context.MODE_PRIVATE).all
            val down = saved[KEY_LIMIT_DOWN] as? Long
            val up = saved[KEY_LIMIT_UP] as? Long
            savedGlobalLimits = down to up
            if (down != null && up != null) globalLimits = down to up
        }
    }

    private fun loadGovernance(c: Context): Governance {
        val p = c.getSharedPreferences(GOV_PREFS, Context.MODE_PRIVATE)
        return Governance(
            wifiOnly = p.getBoolean("wifiOnly", false),
            chargingOnly = p.getBoolean("chargingOnly", false),
            batteryCutoffPct = p.getInt("batteryCutoffPct", 0),
            autoExitOnComplete = p.getBoolean("autoExitOnComplete", false),
            vpnOnly = p.getBoolean("vpnOnly", false),
            seedOnMobileData = p.getBoolean("seedOnMobileData", false),
            boost = BoostPrefs(
                enabled = p.getBoolean("boostEnabled", false),
                limitMb = p.getInt("boostLimitMb", 1000),
                period = if (p.getString("boostPeriod", "day") == "month") "month" else "day",
                monthStartDay = p.getInt("boostMonthStartDay", 1),
                chargingOnly = p.getBoolean("boostChargingOnly", false),
                proxySet = p.getBoolean("boostProxySet", false),
            ),
        )
    }

    private fun saveGovernance(c: Context, g: Governance) {
        c.getSharedPreferences(GOV_PREFS, Context.MODE_PRIVATE).edit()
            // Saved Wi-Fi names from the removed network-name rule: clear them so no list of networks stays on disk.
            .remove("ssids")
            .putBoolean("wifiOnly", g.wifiOnly)
            .putBoolean("chargingOnly", g.chargingOnly)
            .putInt("batteryCutoffPct", g.batteryCutoffPct)
            .putBoolean("autoExitOnComplete", g.autoExitOnComplete)
            .putBoolean("vpnOnly", g.vpnOnly)
            .putBoolean("seedOnMobileData", g.seedOnMobileData)
            .putBoolean("boostEnabled", g.boost.enabled)
            .putInt("boostLimitMb", g.boost.limitMb)
            .putString("boostPeriod", g.boost.period)
            .putInt("boostMonthStartDay", g.boost.monthStartDay)
            .putBoolean("boostChargingOnly", g.boost.chargingOnly)
            .putBoolean("boostProxySet", g.boost.proxySet)
            .apply()
    }

    private fun requireCtx(): Context? = ctx

    // region raw native calls

    /** Runs a native call and decodes the envelope. Never throws. */
    fun call(block: () -> String): Map<String, Any?> {
        if (!NativeCore.loaded) {
            return Json.failure("ENGINE_UNAVAILABLE", NativeCore.loadError ?: "Engine library is not loaded")
        }
        return try {
            Json.parseObject(block())
        } catch (t: Throwable) {
            Log.w(TAG, "native call failed", t)
            Json.failure("INTERNAL", t.message ?: "Engine call failed")
        }
    }

    private fun isOk(m: Map<String, Any?>) = m["ok"] == true

    // An internal failure can be a lost reply or a timeout after Rust changed state.
    private fun nativeReplyMayHaveApplied(result: Map<String, Any?>): Boolean {
        val code = result["code"] as? String
        return result["ok"] != false || code.isNullOrBlank() || code == "INTERNAL"
    }

    // Replacement metadata belongs to an existing row. Its queue mark, staging tree
    // and pause state must survive the options supplied with this request.
    private fun freshTorrentAdd(result: Map<String, Any?>) = isOk(result) && result["repaired"] != true

    // endregion

    // region lifecycle

    /**
     * JS entry point. Idempotent: if the engine was already started headlessly after a process restart,
     * the JS config is applied to the running engine instead of starting a second one.
     */
    fun init(config: Map<String, Any?>): Map<String, Any?> = synchronized(lifecycleLock) { initLocked(config) }

    private fun initLocked(config: Map<String, Any?>): Map<String, Any?> {
        val snake = Json.snakeify(config) as Map<*, *>
        // JS opened the app: a schedule hold from an earlier pause no longer applies once the schedule allows transfers.
        ctx?.let { if (!ScheduleManager.state(it).paused) ScheduleManager.setHeld(it, false) }
        if (initialized) {
            val applied = applyRunningConfig(snake)
            startPolling()
            val storage = storageStatus(probeTypes = true, notify = true)
            val out = LinkedHashMap<String, Any?>(applied)
            out["alreadyRunning"] = true
            startWarning?.let { out["config_warning"] = it }
            out["storage"] = storage
            return out
        }
        if (!captureGlobalLimits(snake)) return limitSaveFailure()
        return startEngine(Json.toJson(snake))
    }

    /** What the engine last heard about the access to all files. */
    @Volatile private var allFilesTold: Boolean? = null

    /** True while the access to all files can be given and is off. The engine hears of every change. */
    fun allFilesOff(): Boolean {
        val c = ctx ?: return false
        val off = com.maglev.engine.permissions.PermissionHelper.allFilesOff(c)
        if (NativeCore.loaded && off != allFilesTold && isOk(call { NativeCore.nativeSetAllFilesAccessOff(off) })) allFilesTold = off
        return off
    }

    /** Starts the native session. [configJson] of "" makes Rust load its last persisted config. */
    private fun startEngine(configJson: String): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        if (!NativeCore.loaded) {
            return Json.failure("ENGINE_UNAVAILABLE", NativeCore.loadError ?: "Engine library is not loaded")
        }
        // Sign-in housekeeping first: before any bridge call or queue can use the account files, and before any WebView exists.
        signInStart(c)
        val target = StorageManager.activeTarget(c)
        val session = StorageManager.sessionDir(c).absolutePath
        // The network watcher runs before the session exists, so the VPN rule is judged on a real
        // reading. An unknown network blocks it. Blocked at start means the session is built network-off.
        startGovernanceWatchers(c)
        val networkOff = vpnBlockedNow()
        call { NativeCore.nativeSetNetworkOff(networkOff) }
        allFilesTold = null
        allFilesOff()
        call { NativeCore.nativeSetLowMemory(com.maglev.engine.browser.WebViewSupport.lowMemory(c)) }
        // Links whose only secret is their query come back whole from the phone's encrypted store, before Rust reads the
        // list, so those downloads go on instead of waiting for their link.
        com.maglev.engine.links.KeptLinkStore.handToEngine(c, session)
        val res = admit { NativeCore.nativeInit(configJson, session, target.path) }
        if (!isOk(res)) return res
        // The first poll after a start copies the whole set again, which also drops a link left from before the restart.
        keptLinksGen = -1L
        networkOffApplied = networkOff
        // Rust holds debrid keys in memory only: hand over the saved ones at every start, app or headless.
        DebridAccounts.handTokensToEngine(c)

        startWarning = (res["config_warning"] as? String)?.takeIf { it.isNotEmpty() }
        // Before anything else can read the list: Resume all and Pause all go by these marks.
        val restored = call { NativeCore.nativeListTorrents() }
        if (isOk(restored)) NotStarted.repair(c, Json.list(restored["downloads"]))
        newsUnknown()
        synchronized(this) {
            if (!restoreGlobalLimits()) return Json.failure("INTERNAL", "Couldn't read the saved speed limits")
            cancelGovernanceRetry()
            startupPending = false
            governanceInputs = null
            confirmedReleaseInputs = null
            // The saved native cap may belong to an earlier schedule window.
            lastPushedLimits = null
            lastAllowed.clear()
            initialized = true
        }
        // Rust's startup hold prevents dispatch during this initial snapshot. This lifecycle call owns its release.
        refreshTargetSpace { initialized }
        // The resume admission counts an errored download only while a retry is scheduled; the new session knows none.
        ioScope.launch { AutoRetry.pushRetrying(force = true) }
        // Boost pushes its limit and handle again: the session is new.
        boost?.engineStarted()
        // "Hide from gallery": make sure the .nomedia in the active folder matches the setting.
        GalleryHide.apply(c)
        synchronized(prevFinished) { prevFinished.clear(); sawDownloadingById.clear() }
        lastSummary = null
        lastNotice = null
        NoticePoster.onEngineStarted()
        initOnlySince = 0L
        autoExit.reset()
        scheduleIdleSince = 0L
        // Stop Maglev found no engine and saved the stop instead of starting one. Its pause runs here, while the startup
        // hold still keeps every restored transfer from running, so nothing that was stopped moves on this start. When
        // it fails the hold stays, with stop_pending, until the pause works: opening Maglev tries it again.
        startupHeldForStop = !runPendingStop(c)
        // Rust holds every restored transfer ("startup") until this pass has judged the rules; only then do they run.
        evaluateGovernance(force = true)
        if (startupHeldForStop) Log.w(TAG, "the pause Stop Maglev left failed; restored transfers stay held")
        startPolling()
        pollNow()
        val st = storageStatus(probeTypes = true, notify = true)
        // A playlist queue or a background video job left on disk carries on now that the engine runs, unless Stop
        // Maglev holds them (VideoWork.resume asks).
        dropStaleVideoHolds(c)
        com.maglev.engine.videosites.VideoWork.resume(c)
        resumeTakeOvers(c)
        return LinkedHashMap(res).apply { put("storage", st) }
    }

    /**
     * What sign-in for video sites needs at every start (specs/video-sites-cookies):
     * - `SignInFiles.sweep` deletes every cookies file of an earlier run and every file in `run/` no live record owns;
     * - `SignInGrants.sweep` keeps admitted live grants, parks completed ones, and drops orphan grants;
     * - the idle WebView check loads the provider when earlier private profiles may need deleting.
     *   A worker asking for cookies can also trigger the first load on the main thread.
     * - on a phone without profiles, a marker left set by a private session that never cleaned up runs the full cookie cleanup now.
     * Each step is its own try: one failing never keeps the engine from starting.
     */
    private fun signInStart(c: Context) {
        try {
            com.maglev.engine.videosites.signin.SignInFiles.sweep(c)
            com.maglev.engine.videosites.signin.SignInGrants.sweep(c)
            com.maglev.engine.videosites.signin.SignInStore.sweepTmp(c)
            com.maglev.engine.videosites.VideoWork.sweepTmp(c)
        } catch (t: Throwable) {
            Log.w(TAG, "sign-in sweep skipped: ${t.javaClass.simpleName}")
        }
        // On its own: a shared list of links holds what someone pasted, so an earlier sweep failing must not keep it.
        try {
            com.maglev.engine.share.LinkShare.sweep(c)
        } catch (t: Throwable) {
            Log.w(TAG, "link share sweep skipped: ${t.javaClass.simpleName}")
        }
        // Not on the startup path: the probe and the profile sweep run once when the main thread is idle.
        com.maglev.engine.browser.WebViewSupport.warmWhenIdle(c)
        try {
            com.maglev.engine.videosites.signin.PrivateMarker.runCleanup(c)
        } catch (t: Throwable) {
            Log.w(TAG, "private cleanup skipped: ${t.javaClass.simpleName}")
        }
    }

    private data class FgsTimeout(val blocked: Boolean, val version: Any)

    private fun fgsTimeout(c: Context?): FgsTimeout = synchronized(fgsTimeoutLock) {
        FgsTimeout(c != null && prefs(c).getBoolean(KEY_FGS_TIMEOUT, false) && !fgsTimeoutReleaseRequested, fgsTimeoutVersion)
    }

    private fun requestFgsTimeoutRelease(c: Context): Boolean = synchronized(fgsTimeoutLock) {
        val p = prefs(c)
        if (!p.getBoolean(KEY_FGS_TIMEOUT, false)) return false
        if (initialized) {
            if (!fgsTimeoutReleaseRequested) fgsTimeoutVersion = Any()
            fgsTimeoutReleaseRequested = true
        } else {
            // The next startup reconciles the native hold before allowing work.
            fgsTimeoutVersion = Any()
            fgsTimeoutReleaseRequested = false
            p.edit().putBoolean(KEY_FGS_TIMEOUT, false).apply()
        }
        true
    }

    private fun confirmFgsTimeoutRelease(c: Context?, timeout: FgsTimeout) = synchronized(fgsTimeoutLock) {
        if (c != null && fgsTimeoutVersion === timeout.version && fgsTimeoutReleaseRequested) {
            prefs(c).edit().putBoolean(KEY_FGS_TIMEOUT, false).apply()
            fgsTimeoutReleaseRequested = false
        }
    }

    /**
     * Sequence for a sticky restart with a null intent and no JS: the service has already called startForeground.
     * 1. Count a background kill if the previous run never stopped cleanly.
     * 2. If the user stopped transfers ("service wanted" is false), stop the service.
     * 3. Start the engine from Rust's persisted config, with governance rules restored from SharedPreferences.
     * 4. Poll once. If nothing is active or rule-paused, stop the service. Otherwise the poller keeps running.
     */
    fun headlessStart(countKill: Boolean = true) {
        // Taken at call time: a shutdown that lands before this coroutine gets the lock makes the epoch differ.
        val epochAtCall = shutdownEpoch.get()
        scope.launch {
            synchronized(lifecycleLock) { headlessStartLocked(countKill, epochAtCall) }
        }
    }

    /** Body of [headlessStart]. Runs under [lifecycleLock]; it calls [startEngine], never init or ensureStarted. */
    private fun headlessStartLocked(countKill: Boolean, epochAtCall: Long) {
        val c = ctx ?: return
        val p = prefs(c)
        if (shutdownEpoch.get() != epochAtCall) {
            // Shut down was requested after this start was queued. Only an explicit user action restarts now.
            // If one already did (the app opened after the shutdown), the engine is running and the service stays.
            if (!initialized) stopService()
            return
        }
        if (countKill && p.getLong(KEY_ALIVE_AT, 0L) > 0L) {
            p.edit().putInt(KEY_KILLS, p.getInt(KEY_KILLS, 0) + 1).apply()
        }
        // "Not wanted" used to stop the restart outright. It still does: a count of 0 vetoes the restart.
        // Video work on disk (a playlist queue, a Quick card's Download) is work too, or it would wait for the next app open.
        val videoWork = videoBusy(c)
        val wanted = p.getBoolean(KEY_WANTED, false) || videoWork
        val intent = RestartInput(
            userShutdown = p.getBoolean(KEY_USER_SHUTDOWN, false),
            userPausedAll = p.getBoolean(KEY_USER_PAUSED_ALL, false),
            scheduleHeld = ScheduleManager.isHeld(c),
            activeTorrents = if (wanted) RestartPolicy.UNKNOWN_COUNT else 0,
        )
        if (RestartPolicy.decide(intent) == RestartDecision.StayStopped) {
            stopService()
            // Followed notices of an earlier process aren't the service's and won't go with it.
            NoticePoster.cancelBand()
            return
        }
        if (!initialized) {
            val res = startEngine("")
            if (!isOk(res)) {
                Log.w(TAG, "headless init failed: ${res["code"]}")
                stopService()
                return
            }
        } else {
            evaluateGovernance(force = false)
        }
        val list = transferList()
        val torrents = Json.list(list["torrents"])
        val downloads = Json.list(list["downloads"])
        // Link downloads count like torrents, or a restart with only a download running stops the service.
        val summary = summarize(allTransfers(torrents, downloads), list["streaming"] == true)
        notifyNeedsLink(downloads)
        // A file a page built is held for its download; the copy goes once that download is finished or removed.
        com.maglev.engine.browser.HandOver.reportDownloads(downloads)
        val counted = summary.busy + summary.pausedByRules + summary.pausedBySchedule + (if (videoWork || deliveryWork(c, torrents, downloads)) 1 else 0)
        if (RestartPolicy.decide(intent.copy(activeTorrents = counted)) == RestartDecision.StayStopped) {
            setWanted(c, false)
            stopService()
        } else {
            pollNow()
        }
    }

    /**
     * Quick share: starts the engine from Rust's saved config when no
     * JS and no service did. Blocking, so call it off the main thread. Safe when already running (returns ok), because
     * `nativeInit` is idempotent.
     */
    fun ensureStarted(): Map<String, Any?> = synchronized(lifecycleLock) {
        if (initialized) mapOf("ok" to true) else startEngine("")
    }

    /** [ensureStarted] for background work queued at [epoch] (the value of [shutdownEpoch]): a Shut down since then wins. */
    private fun ensureStartedSince(epoch: Long): Map<String, Any?> = synchronized(lifecycleLock) {
        when {
            initialized -> mapOf("ok" to true)
            shutdownEpoch.get() != epoch -> Json.failure("ENGINE_UNAVAILABLE", "Maglev was shut down")
            else -> startEngine("")
        }
    }

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /**
     * The pause a Stop Maglev left for the next start (stop_pending), tried twice. True when nothing is owed: none was
     * saved, or it paused everything. A list that failed, or a single pause that failed, leaves stop_pending set.
     * Runs under [lifecycleLock], with the engine up and Rust's startup hold still on.
     */
    private fun runPendingStop(c: Context): Boolean {
        val p = prefs(c)
        if (!p.getBoolean(KEY_STOP_PENDING, false)) return true
        repeat(2) { attempt ->
            // A short wait before the second try: a pause the engine refused is often one it is still setting up.
            if (attempt > 0) Thread.sleep(PENDING_STOP_RETRY_MS)
            val res = pauseAll(byYou = false)
            if (isOk(res) && (res["failed"] as? Int ?: 0) == 0) {
                p.edit().remove(KEY_STOP_PENDING).apply()
                return true
            }
        }
        return false
    }

    /** The wait between the two tries of [runPendingStop]. */
    private const val PENDING_STOP_RETRY_MS = 300L

    /**
     * The startup hold kept for a stop's failed pause: try that pause again, and lift the hold once it worked. Opening
     * Maglev and Resume all both ask, so the hold never outlasts the next thing you do.
     */
    private fun retryHeldStart() {
        val c = ctx ?: return
        synchronized(lifecycleLock) {
            if (!initialized || !startupHeldForStop) return
            if (!runPendingStop(c)) return
            startupHeldForStop = false
            evaluateGovernance(force = false)
        }
        pollNow()
    }

    /** The queues and jobs Stop Maglev holds (see [KEY_VIDEO_HELD]). */
    fun videoHeldIds(c: Context): Set<String> = prefs(c).getStringSet(KEY_VIDEO_HELD, null)?.toSet() ?: emptySet()

    /** Stop Maglev holds queue or job [id]: nothing starts it until you resume it, or Resume all. */
    fun videoHeld(c: Context, id: String): Boolean = id in videoHeldIds(c)

    /** Video work that keeps the service up and counts as wanted: what Stop Maglev holds is left out. */
    fun videoBusy(c: Context): Boolean = com.maglev.engine.videosites.VideoWork.busy(c, videoHeldIds(c))

    /** Writes the held set. Under VideoWork.lock, like every change to it. Commit: a stop closes the app right after. */
    private fun saveVideoHeld(c: Context, ids: Set<String>) {
        val e = prefs(c).edit()
        if (ids.isEmpty()) e.remove(KEY_VIDEO_HELD) else e.putStringSet(KEY_VIDEO_HELD, HashSet(ids))
        e.commit()
    }

    /**
     * Engine start: drops held ids that name no saved queue or job. PlaylistQueue.start writes a new queue's hold before
     * its file, so a kill or a failed save between the two leaves an id with no file, and VideoWork.busy can't use its
     * cache while the held set isn't empty.
     */
    private fun dropStaleVideoHolds(c: Context) {
        try {
            synchronized(com.maglev.engine.videosites.VideoWork.lock) {
                val held = videoHeldIds(c)
                val kept = held.filterTo(HashSet()) { com.maglev.engine.videosites.VideoWork.exists(c, it) }
                if (kept.size != held.size) saveVideoHeld(c, kept)
            }
        } catch (t: Throwable) {
            Log.w(TAG, "held video ids not checked: ${t.javaClass.simpleName}")
        }
    }

    /** Stop Maglev: every queue and job with work left is held. Queues and jobs are no transfers pauseAll can pause. */
    private fun holdVideoWork(c: Context) {
        synchronized(com.maglev.engine.videosites.VideoWork.lock) {
            val live = com.maglev.engine.videosites.VideoWork.liveIds(c)
            if (live.isNotEmpty()) saveVideoHeld(c, videoHeldIds(c) + live)
        }
    }

    /**
     * Asked under VideoWork.lock right before queue or job [id] adds to the engine; true means don't add, and the item
     * stays as it is on disk. A read takes seconds, so an add can be on its way when Stop Maglev is tapped. The stop takes
     * the same lock before its pause: an add that got the lock first lands before that pause and is paused by it, and
     * one after it sees [stopping] and joins the held items (Paused, with Resume), so it is neither saved running between
     * the pause and the shutdown nor shown failed against the stopped engine.
     */
    fun videoAddHeld(c: Context, id: String): Boolean {
        val held = videoHeldIds(c)
        if (id in held) return true
        if (!stopping.get()) return false
        saveVideoHeld(c, held + id)
        return true
    }

    /**
     * PlaylistQueue.start writes new queue [id] under VideoWork.lock and asks this in the same section; true means it is
     * written held. A job whose post has photos hands them to a new queue ([parent] is that job) after its own check
     * at the add, in a later lock section, so a stop can run in between: it held the job, or still runs, and the queue
     * must not download after it. Held while a stop runs, or when the job it came from is held.
     */
    fun holdNewVideo(c: Context, id: String, parent: String?): Boolean {
        val held = videoHeldIds(c)
        if (!stopping.get() && (parent == null || parent !in held)) return false
        saveVideoHeld(c, held + id)
        return true
    }

    /** Takes [id] (null: every item) out of the held set, without starting anything. True when something was held. */
    fun unholdVideo(c: Context, id: String? = null): Boolean = synchronized(com.maglev.engine.videosites.VideoWork.lock) {
        val held = videoHeldIds(c)
        val next = if (id == null) emptySet() else held - id
        if (next.size == held.size) return@synchronized false
        saveVideoHeld(c, next)
        true
    }

    /**
     * You resumed a held queue or job ([id]), or tapped Resume all (null): it carries on. Resuming one row leaves the
     * others held.
     */
    fun releaseVideoHold(c: Context, id: String? = null) {
        if (!unholdVideo(c, id)) return
        ioScope.launch { com.maglev.engine.videosites.VideoWork.resume(c) }
    }

    private fun setWanted(c: Context, wanted: Boolean) {
        val p = prefs(c)
        if (p.getBoolean(KEY_WANTED, false) != wanted) p.edit().putBoolean(KEY_WANTED, wanted).apply()
        // Real work exists again, so an earlier user stop no longer applies.
        if (wanted && (p.getBoolean(KEY_USER_SHUTDOWN, false) || p.getBoolean(KEY_USER_PAUSED_ALL, false))) {
            p.edit().putBoolean(KEY_USER_SHUTDOWN, false).putBoolean(KEY_USER_PAUSED_ALL, false).apply()
        }
    }

    /** Called by the service when it is destroyed normally. A missing heartbeat on restart means the process was killed. */
    fun markCleanStop() {
        ctx?.let { prefs(it).edit().putLong(KEY_ALIVE_AT, 0L).apply() }
    }

    private fun heartbeat(c: Context) {
        val now = System.currentTimeMillis()
        if (now - lastHeartbeat >= 30_000L) {
            lastHeartbeat = now
            prefs(c).edit().putLong(KEY_ALIVE_AT, now).apply()
        }
    }

    /**
     * Applies the restart-required settings now. Stops the Rust session the way a shutdown does (Rust
     * saves resume data and checkpoints link downloads), then starts it again from the saved config. Transfers come
     * back as they were: Rust's meta keeps who is paused by the user, so a paused download stays paused. The service,
     * the governance watchers and the notification stay up. Fails with INVALID_STATE while another restart runs.
     */
    fun restartEngine(): Map<String, Any?> {
        if (!restarting.compareAndSet(false, true)) {
            return Json.failure("INVALID_STATE", "The downloader is already restarting")
        }
        try {
            return synchronized(lifecycleLock) { cycleSessionLocked() }
        } finally {
            restarting.set(false)
        }
    }

    /** Body of [restartEngine], and the network-off cycle. Runs under [lifecycleLock]. */
    private fun cycleSessionLocked(): Map<String, Any?> {
        if (!initialized) {
            // Nothing running (an earlier restart failed, or the engine was never up): start from the saved config.
            return startEngine("")
        }
        pollJob?.cancel()
        pollJob = null
        networkOffJob?.cancel()
        networkOffJob = null
        initialized = false
        cancelGovernanceRetry()
        newsUnknown()
        // Taking the poll lock waits for an in-flight poll. Later polls see initialized == false and return.
        val stopped = synchronized(pollLock) { call { NativeCore.nativeShutdown() } }
        if (!isOk(stopped)) Log.w(TAG, "restart: shutdown reported ${stopped["code"]}")
        // "" makes Rust load the config it saved with the last applyConfig.
        val res = startEngine("")
        if (isOk(res)) {
            forceEmit = true
            pollNow()
        } else {
            // initialized is false now, so governance and the network-off check return early until a session
            // exists. Without a retry the foreground service would stay up with no engine. The failure itself
            // reaches JS the usual way: a restart returns it, and JS's own init gets it from startEngine.
            Log.w(TAG, "cycle: session did not restart (${res["code"]}); retrying with back-off")
            scheduleEngineRetryLocked()
        }
        return res
    }

    /** Runs under [lifecycleLock]. One retry loop at a time; it ends on success, on a shutdown, or when someone else started the engine. */
    private fun scheduleEngineRetryLocked() {
        if (engineRetryJob?.isActive == true) return
        val epoch = shutdownEpoch.get()
        engineRetryJob = scope.launch {
            var attempt = 0
            while (isActive) {
                delay(ENGINE_RETRY_BACKOFF_MS[minOf(attempt, ENGINE_RETRY_BACKOFF_MS.size - 1)])
                attempt++
                val done = synchronized(lifecycleLock) {
                    when {
                        initialized || shutdownEpoch.get() != epoch -> true
                        else -> {
                            val r = startEngine("")
                            if (isOk(r)) {
                                forceEmit = true
                                pollNow()
                                true
                            } else {
                                Log.w(TAG, "engine retry $attempt failed: ${r["code"]}")
                                false
                            }
                        }
                    }
                }
                if (done) break
            }
        }
    }

    /**
     * The VPN rule blocks unless the default network is known to be a VPN. No reading yet, no
     * callback and no network at all count as blocked. Without "Only download over a VPN" it never blocks.
     */
    private fun vpnBlockedNow(): Boolean {
        return networkRules().vpnBlocked
    }

    /**
     * Whether the session should run network-off. Differs from [vpnBlockedNow] in one case: a network that is known
     * to be absent. With no network nothing can leak, so a Wi-Fi handoff (a brief no-network gap) must not rebuild
     * the session twice; the current state stays. Unknown (no reading yet) still counts as blocked.
     */
    private fun networkOffWanted(): Boolean {
        if (!governance.vpnOnly) return false
        val n = net?.snapshot
        if (n == null || !n.monitoring) return true
        if (!n.connected) return networkOffApplied
        return !n.vpn
    }

    /**
     * librqbit cannot stop DHT or the listening socket on a live session. So while the VPN rule blocks, the session is
     * rebuilt without them (network-off), and rebuilt again when the rule allows. [want] is [networkOffWanted].
     *
     * Known gap: when the VPN drops onto a bare network, DHT and the listening socket stay up for
     * [NETWORK_OFF_DEBOUNCE_MS] plus the rebuild time. There is no cheap native call to close them on a live session
     * (librqbit has none), and the debounce avoids rebuilding on every VPN flap. Transfers themselves pause at once
     * through the `vpn_required` block, which does not wait for the debounce.
     */
    private fun reconcileNetworkOff(want: Boolean) {
        if (want == networkOffApplied) {
            networkOffJob?.cancel()
            networkOffJob = null
            return
        }
        if (networkOffJob?.isActive == true) return
        networkOffJob = scope.launch {
            delay(NETWORK_OFF_DEBOUNCE_MS)
            // The rule may have changed back during the wait; then there is nothing to do.
            if (networkOffWanted() == networkOffApplied) return@launch
            synchronized(lifecycleLock) {
                if (initialized && networkOffWanted() != networkOffApplied) {
                    val res = cycleSessionLocked()
                    if (!isOk(res)) Log.w(TAG, "network-off cycle failed: ${res["code"]}")
                }
            }
        }
    }

    /** Stops the engine, the poller, the governance watchers and the service. */
    fun shutdownEngine(): Map<String, Any?> = synchronized(lifecycleLock) { shutdownEngineLocked() }

    private fun shutdownEngineLocked(): Map<String, Any?> {
        shutdownEpoch.incrementAndGet()
        hostPauseAll.retryImportsOnNextStart()
        initialized = false
        newsUnknown()
        startWarning = null
        cancelGovernanceRetry()
        clearBlocks()
        pollJob?.cancel()
        pollJob = null
        networkOffJob?.cancel()
        networkOffJob = null
        engineRetryJob?.cancel()
        engineRetryJob = null
        // Mobile data goes back before the engine stops.
        boost?.shutdown(); boost = null
        net?.stop(); net = null
        power?.stop(); power = null
        holdForPaused = false
        startupHeldForStop = false
        // Taking the poll lock waits for an in-flight poll. Later polls see initialized == false and return.
        val res = synchronized(pollLock) { call { NativeCore.nativeShutdown() } }
        // What is saved so far is told once, whatever is still on the way. Only now: a poll already running when shutdown
        // began may still have recorded a finish, and no later poll runs to end that batch.
        synchronized(batchDoneLock) {
            noticeBatch.flush(lastNoticeItems)?.let { deliverBatchDone(it) }
        }
        stopService()
        ctx?.let {
            // After the batch's post above, on the same thread, so the one sound is not lost to the cancels.
            NoticePoster.cancel(Notifications.ID_ONGOING)
            NoticePoster.cancelBand()
            setWanted(it, false) // last, once the poller is quiet
            prefs(it).edit().putBoolean(KEY_USER_SHUTDOWN, true).apply()
        }
        return res
    }

    /** Shutdown requested from the notification or by auto-exit: stop everything, tell JS, close the app task. */
    private fun shutdownAndExit(userStop: Boolean = false) {
        scope.launch {
            try {
                val c = ctx
                if (userStop) {
                    c?.let { AutoRetry.cancelAll(it) }
                    // A feed add judged before this stop began finishes first, so the pause below covers it. Later
                    // ones see `stopping` and leave their matches queued.
                    synchronized(feedAddGate) {}
                    // One lock for the decision, the pause and the shutdown: no start can slip in between them, and a
                    // Resume all that is starting the engine has finished, so the decision sees the engine it started.
                    val stopped = synchronized(lifecycleLock) {
                        val shut = c?.let { prefs(it).getBoolean(KEY_USER_SHUTDOWN, false) } ?: false
                        val action = StopPolicy.onStopTap(initialized, shut)
                        if (action == StopAction.Ignore) {
                            com.maglev.engine.debug.PrDebugHooks.stopLog(c, "stop: already stopped")
                            // This tap's own service start (never a foreground one) goes again.
                            if (!initialized) stopService()
                            false
                        } else {
                            // Queues and video jobs wait for you. Taken before the pause: an add a queue or job had
                            // already begun lands first, and the pause below covers it.
                            c?.let { holdVideoWork(it) }
                            if (action == StopAction.PauseNow) {
                                com.maglev.engine.debug.PrDebugHooks.stopLog(c, "stop: pausing every download so they stay stopped on reopen")
                                // Rust resumes what was running when the engine starts again, so the stop has to leave them paused.
                                val paused = pauseAll()
                                // A pause the engine refused leaves that transfer saved as running: the next start pauses
                                // first, as after a stop that found no engine.
                                if (!isOk(paused) || (paused["failed"] as? Int ?: 0) > 0) {
                                    c?.let { prefs(it).edit().putBoolean(KEY_STOP_PENDING, true).commit() }
                                }
                            } else {
                                com.maglev.engine.debug.PrDebugHooks.stopLog(c, "stop: no engine, the next start pauses first")
                                // Starting the engine just to pause would first resume everything saved as running. Saved
                                // with commit: the app's tasks close right after, and the next start must find it.
                                // Counted here as a Pause all, since the pause at that start is not: a Start all that
                                // restarts the engine after this stop still ends at its next row.
                                pauseAllRequested()
                                c?.let {
                                    prefs(it).edit().putBoolean(KEY_STOP_PENDING, true).putBoolean(KEY_USER_PAUSED_ALL, true).commit()
                                }
                            }
                            shutdownEngineLocked()
                            true
                        }
                    }
                    if (!stopped) return@launch
                } else {
                    shutdownEngine()
                }
                com.maglev.engine.debug.PrDebugHooks.stopLog(c, "stop: engine shut down, finishing app tasks")
                emit("onNotificationAction", mapOf("action" to "shutdown"))
                finishAppTasks()
            } finally {
                if (userStop) stopping.set(false)
            }
        }
    }

    private fun finishAppTasks() {
        val c = ctx ?: return
        try {
            val am = c.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            am.appTasks.forEach { it.finishAndRemoveTask() }
        } catch (e: Exception) {
            Log.w(TAG, "could not finish app tasks: ${e.message}")
        }
    }

    /** The activity left the screen: telemetry to JS slows to [BACKGROUND_EMIT_MS]. The service and governance are unaffected. */
    fun onBackground() {
        appInForeground = false
        stopForegroundScans()
    }

    fun onForeground() {
        val enteringForeground = !appInForeground
        appInForeground = true
        forceEmit = true
        // Cleared first: the poll is queued on another thread and must not see the hold from before the app opened.
        holdForPaused = false
        if (initialized) redrawNow()
        val c = ctx ?: return
        // Opening Maglev starts the closed-app debrid checks again after they gave up on a job that made no progress.
        DebridWait.onAppOpened(c)
        SavedKeyCheck.runDue(c, opened = true)
        onForegroundHealth()
        startForegroundScans()
        val p = prefs(c)
        if (!stopping.get()) {
            // Opening Maglev is starting it again, so an earlier Stop Maglev no longer holds back feed matches. What
            // the stop also saved (user_paused_all, service_wanted off) still keeps a headless restart from bringing
            // back what it paused.
            if (p.getBoolean(KEY_USER_SHUTDOWN, false)) p.edit().putBoolean(KEY_USER_SHUTDOWN, false).apply()
            // Matches that waited (for Stop Maglev, a refused background start, or a failed add) are added now.
            if (FeedStore.pending(c).isNotEmpty()) drainFeedAdds()
            // The pause a stop left failed at the engine's start, so the startup hold stayed: try it again.
            if (startupHeldForStop) scope.launch { retryHeldStart() }
            if (enteringForeground && initialized) scope.launch { retryUnconfirmedGovernance() }
        }
        if (!stopping.get() && requestFgsTimeoutRelease(c)) {
            scope.launch {
                evaluateGovernance(force = false)
                pollNow()
            }
        }
        if (initialized) {
            ioScope.launch { if (StorageManager.customUri(c) != null) emitStorageStatus(probeTypes = true) }
        }
    }

    // endregion

    // region polling

    private fun hasObserver() = emitter != null || MaglevTorrentService.instance != null

    /** The mark of the whole-link set last copied into `KeptLinkStore` (`nativeKeptLinks`); -1 at every start. */
    @Volatile private var keptLinksGen = -1L

    /** A kept link that opened late goes back to its waiting download, off the poll thread: the refresh reads the network. */
    private fun giveKeptLink(id: String, link: String) {
        ioScope.launch {
            val res = admitting {
                withDownloadStart(id) { call { NativeCore.nativeRefreshDownloadUrl(id, link, """{"kept_link":true}""") } }
            }
            val code = if (isOk(res)) null else (res["code"] as? String ?: "INTERNAL")
            val status = (res["http_status"] ?: res["httpStatus"]) as? Number
            if (code != null) Log.w(TAG, "a kept link did not go back to its download: $code ${status ?: ""}".trimEnd())
            // A failure that may pass (no network yet, Wi-Fi only on mobile data, a busy server) is given again after
            // this download's backoff; any other answer settles it.
            com.maglev.engine.links.KeptLinkStore.afterGiveBack(id, code, status?.toInt())
            pollNow()
        }
    }

    private fun startPolling() {
        if (pollJob?.isActive == true) return
        pollJob = pollScope.launch {
            while (isActive && initialized) {
                val started = SystemClock.elapsedRealtime()
                // A wake-up right after pollNow() finds a fresh poll and only re-times the sleep.
                if (hasObserver() && started - lastPollAt >= BUSY_POLL_MS - 100) {
                    try {
                        pollOnce()
                    } catch (t: Throwable) {
                        Log.w(TAG, "poll failed", t)
                    }
                }
                scheduleTick()
                val period = if (pollFast(lastSummary)) BUSY_POLL_MS else IDLE_POLL_MS
                val wait = (period - (SystemClock.elapsedRealtime() - started)).coerceAtLeast(100)
                withTimeoutOrNull(wait) { pollWake.receive() }
            }
        }
    }

    /**
     * The 1 s poll is for moving bytes and for a screen showing them. In the background, idle seeding (or a queue that
     * only waits) reads every 5 s, by the same test that lets the service's locks go: each poll asks Rust for every row
     * as JSON, and a torrent seeding at 0 B/s overnight would otherwise do that every second. pollNow() still wakes the
     * loop at once on an add or a resume.
     */
    private fun pollFast(s: TransferSummary?): Boolean {
        if (s == null || s.busy == 0) return false
        if (appInForeground) return true
        return MaglevTorrentService.wantsLocks(s, lastFastUpAt, SystemClock.elapsedRealtime())
    }

    /** Re-evaluates the schedule once a minute while the engine runs, because alarms can be late. */
    private fun scheduleTick() {
        val now = SystemClock.elapsedRealtime()
        if (now - lastScheduleTick < SCHEDULE_TICK_MS) return
        lastScheduleTick = now
        val c = ctx ?: return
        if (!ScheduleManager.config(c).enabled) return
        ScheduleManager.rearm(c)
        scope.launch { evaluateGovernance(false) }
    }

    /** Polls immediately, used after state-changing calls so the service and locks react fast. */
    fun pollNow() {
        if (!initialized) return
        newsUnknown()
        redrawNow()
    }

    /** Refresh visible status without invalidating an in-flight idle sample. */
    internal fun redrawNow() {
        if (!initialized) return
        pollScope.launch {
            try {
                pollOnce()
            } catch (t: Throwable) {
                Log.w(TAG, "poll failed", t)
            }
            // The loop may be in a 5 s idle sleep. Adds and resumes land here, so it drops back to 1 s at once.
            pollWake.trySend(Unit)
        }
    }

    private fun abortNewsPoll() {
        stagedNews = null
        if (ctx != null) newsCompletions.abortPoll()
    }

    private fun pollOnce() {
        synchronized(pollLock) {
            try {
                val c = ctx
                if (c == null) pollLocked() else News.polling(c) { pollLocked() }
            } catch (t: Throwable) {
                abortNewsPoll()
                throw t
            }
        }
    }

    private fun pollLocked() {
        if (!initialized) return abortNewsPoll()
        if (allFilesTold != false) allFilesOff()
        val addsBefore = NotStarted.addsSoFar()
        // Read before the list, so an answer about an account changed meanwhile is not used.
        val revisions = DebridAccounts.captureRevisions()
        val copyPoll = copying.snapshot()
        batchDoneLock.beginPoll()
        val checkFiles = downloadCheckPending.getAndSet(false) || downloadCheckDeferred
        val raw = call { NativeCore.nativeListTorrents() }
        val checkStarted = checkFiles && checkRequestedDownloads(raw)
        val newsLoad = NewsLoad.read(raw)
        val res = flagNotStarted(raw)
        if (!isOk(res)) {
            abortNewsPoll()
            if (res["code"] == "NOT_INITIALIZED") initialized = false
            return
        }
        lastPollAt = SystemClock.elapsedRealtime()
        ctx?.let { keptLinksGen = com.maglev.engine.links.KeptLinkStore.sync(it, keptLinksGen, ::giveKeptLink) }
        NoticePoster.onGoodPoll()
        ctx?.let { heartbeat(it) }
        boost?.poll()
        ctx?.let { DebridAccounts.syncBadMarks(it, res, revisions) }
        ctx?.let { SavedKeyCheck.runDue(it) }
        val torrents = Json.list(res["torrents"])
        val downloads = Json.list(res["downloads"])
        ctx?.let { c ->
            NotStarted.settle(c, addsBefore, torrents, downloads)
            for (row in torrents) {
                val id = row["id"] as? String ?: continue
                if (row["health"] != "files_foreign" && row["taking_over"] != true &&
                    (Json.long(row["total_bytes"]) > 0 || row["state"] == "ERROR")
                ) startStagedImport(c, id)
            }
        }
        copyObserved = copying.isNotEmpty()
        detectCompletions(torrents)
        detectDownloadCompletions(downloads)
        // URL downloads count as transfers: they keep the service up and show in the notification.
        val transfers = allTransfers(torrents, downloads)
        notifyNeedsLink(downloads)
        // A file a page built is held for its download: the copy goes once that download is finished or removed. Every
        // good poll reports, or copies offered while the app runs would wait for their timeouts and fill the allowance.
        // Nothing to do (and no work) when no copy is held.
        com.maglev.engine.browser.HandOver.reportDownloads(downloads)
        ctx?.let { AutoRetry.onDownloads(it, downloads) }
        // An answer without the key (an engine that failed part-way) says nothing about the jobs: it must not cancel the
        // wait work or clear alerts already told.
        var debridBusy = true
        if (res["debrid_jobs"] is List<*>) {
            val debridJobs = Json.list(res["debrid_jobs"])
            val serviceHolds = MaglevTorrentService.instance?.isForeground == true
            val debridState = DebridWait.state(debridJobs, downloads, serviceHolds)
            debridBusy = debridState.needed || (res["debrid_jobs_unread"] as? Number)?.toInt() != 0
            ctx?.let { DebridWait.sync(it, debridState, appInForeground) }
            notifyDebridStops(debridJobs)
        }
        val items = DownloadNoticeModel.items(torrents, downloads, ctx?.let { c -> val held = videoHeldIds(c); com.maglev.engine.videosites.VideoWork.readingJobs(c).filter { it.id !in held } } ?: emptyList())
        val summary = summarize(transfers, res["streaming"] == true)
            .copy(pausedByAll = DownloadNoticeModel.pausedByAllCount(items, pausedByAll()))
        lastSummary = summary
        if (summary.upBps > MaglevTorrentService.UPLOAD_LOCK_BPS) lastFastUpAt = SystemClock.elapsedRealtime()
        refreshTile(summary)
        val nowMs = SystemClock.elapsedRealtime()
        if (emitter != null && (appInForeground || forceEmit || nowMs - lastEmitAt >= BACKGROUND_EMIT_MS)) {
            // Held back while JS has not taken the last list: forceEmit and lastEmitAt then stay, so the next poll tries again.
            telemetryGate.offer { number ->
                forceEmit = false
                lastEmitAt = nowMs
                val body = Json.camelMap(withFileMissing(res))
                body["serviceBlocked"] = serviceBlocked
                body["seq"] = number.toDouble()
                emit("onTelemetry", body)
            }
        }
        lastNoticeItems = items
        // Pruning and picking only here, after a good list call, so a half-started engine can't wipe the user's follows.
        // What the summary leaves out of its count is exactly what gets its own notice (swiped away or over the limit
        // counts in the summary again).
        val moving = torrents.filter { it["state"] == "MOVING" }.mapNotNull { (it["id"] as? String)?.let(DownloadNoticeModel::keyOfTorrent) }.toSet()
        val followPicked = ctx?.let { NoticeFollow.onPoll(it, items, moving, summary.initializing == 0) } ?: emptyList()
        // One per download replaces the follows with the first five in the rows' order; the follows stay stored.
        val each = ctx?.let { NoticePrefs.eachDownload(it) } == true
        val followShown = if (each) NoticeFollow.eachNow(items, summary.initializing == 0) else followPicked
        noticeFollowed = followShown.map { it.key }.toSet()
        val grouped = each && followShown.isNotEmpty() && MaglevTorrentService.instance?.isForeground == true
        // Refused downloads the service stays up for while it reads their pages. Only this notice shows them: in the batch
        // below, a download that goes on after its read would stay counted as stopped.
        val refreshing = ctx?.let { com.maglev.engine.videosites.LinkRefresh.onPoll(it, downloads) } ?: emptyList()
        val noticeItems = items + DownloadNoticeModel.items(emptyList(), emptyList(), refreshing)
        val baseNotice = DownloadNoticeModel.build(noticeItems, noticeFollowed, summary, noticeBatch.savedSnapshot()).copy(grouped = grouped)
        // Before the service decision: the poll that ends the last batch is often the one that stops the service.
        // A row added with Add to queue was never part of what is being saved, so "N saved" must not count it as paused.
        val waiting = notStartedKeys(torrents, downloads)
        synchronized(batchDoneLock) {
            noticeBatch.observe(if (waiting.isEmpty()) items else items.filter { it.key !in waiting }, summary.initializing == 0, SystemClock.elapsedRealtime())?.let { deliverBatchDone(it) }
        }
        // One per download follows everything for as long as the service runs, so no download there holds it by being followed.
        val explicitFollowed = if (each) emptySet() else NoticeFollow.explicitFollowed()
        // Claim the last transfer's copy before deciding whether to stop the service.
        // Defer provider I/O until that decision, including on a cold restart.
        runPendingMuxes(downloads)
        stagedNews = ctx?.let { c ->
            newsCompletions.poll(transferBusy = newsLoad == NewsLoad.BUSY, refreshBusy = ::refreshNewsBusy) {
                !initialized || copying.isNotEmpty() || newsLoad == NewsLoad.UNKNOWN || videoBusy(c)
            }
        }
        val candidates = copyStagedTorrents(torrents, copyPoll) + copyStagedDownloads(downloads, copyPoll)
        val copies = ArrayList<Job>(MAX_STAGED_COPIES)
        try {
            if (candidates.isNotEmpty()) copyObserved = true
            // A missing receipt poll cannot tell us which rows have left the queue.
            if (stagedNews != null) for (key in copying.turns(copyPoll, candidates.keys)) {
                if (copying.size >= MAX_STAGED_COPIES) break
                candidates.getValue(key)()?.let(copies::add)
            }
            val notice = if (copying.isNotEmpty() && summary.active == 0 && items.isEmpty()) {
                baseNotice.copy(text = DownloadNoticeText.CHILD_FINISHING, publicText = DownloadNoticeText.CHILD_FINISHING)
            } else baseNotice
            lastNotice = notice
            driveService(summary, notice, followShown, explicitFollowed, refreshing = refreshing.isNotEmpty())
        } finally {
            copies.forEach { it.start() }
        }
        postFollowed(followShown, grouped)
        healthTick(torrents, summary)
        noteFolderErrors(downloads, torrents)
        placeVideoSubtitles(downloads, restoring = summary.initializing > 0)
        // The engine reads its saved downloads before it answers, so an empty list means that it has none or could not read
        // them. That says nothing about where songs are: the sweep waits for a list with downloads in it.
        if (!lyricsTempSwept && res.containsKey("downloads") && downloads.isNotEmpty()) ctx?.let { c -> sweepLyricsTemp(c, downloads) }
        // The engine reads its saved jobs before it answers, but leaves out the ones it can't read and only counts them.
        // With any of those, or without the keys, the answer does not say which folders are still needed.
        if (!receiptsSwept && res.containsKey("downloads") && res.containsKey("debrid_jobs") && (res["debrid_jobs_unread"] as? Number)?.toInt() == 0) {
            receiptsSwept = true
            ctx?.let { StorageManager.forgetUnusedReceipts(it, Json.list(res["debrid_jobs"]), downloads + torrents) }
        }
        ctx?.let { c -> LateCoverWorker.finished(c, downloads) }
        ctx?.let { c -> com.maglev.engine.videosites.LyricsStaging.place(c, downloads) { StorageManager.copiedUri(c, DL_PREFIX + it) ?: StorageManager.movedTo(c, DL_PREFIX + it) } }
        freeStagedAtSeedLimit(torrents, copyPoll)
        moveOnStaged(torrents, copyPoll)
        if (!governance.autoExitOnComplete) autoExit.reset()
        else if (res["torrents"] is List<*> && res["downloads"] is List<*>) {
            checkAutoExit(torrents, downloads, debridBusy || res["streaming"] != false)
        }
        // Only while the app is on screen: nobody reads the rows in the background, and coming to the front checks.
        if (appInForeground && ++pollsSinceDownloadCheck >= DOWNLOAD_CHECK_POLLS) {
            pollsSinceDownloadCheck = 0
            val rows = raw["downloads"]
            if (!checkStarted && rows is List<*> && rows.size == downloads.size) checkDownloadFiles(downloads)
        }
    }

    /**
     * A download that fails while writing straight into the folder (the folder was deleted or replaced mid-download)
     * never reaches the copy step, which is what usually re-reads the folder and tells the screens. Re-reading it when
     * such an error first shows up keeps an open Storage screen's "Folder access lost" banner true.
     */
    private fun noteFolderErrors(downloads: List<Map<String, Any?>>, torrents: List<Map<String, Any?>>) {
        val now = HashSet<String>()
        for (row in downloads + torrents) {
            val code = (row["error"] as? Map<*, *>)?.get("code") as? String ?: continue
            if (code == "PERMISSION" || code == "STORAGE_UNAVAILABLE" || code == com.maglev.engine.service.StorageHealth.ACCESS_OFF) (row["id"] as? String)?.let { now.add(it) }
        }
        val fresh = now.any { it !in folderErrorIds }
        folderErrorIds.clear()
        folderErrorIds.addAll(now)
        if (fresh) ioScope.launch { emitStorageStatus() }
    }

    /** `listTorrents` for JS: the list with `file_missing` on the rows Kotlin found without their file. */
    fun listTorrents(): Map<String, Any?> = withFileMissing(transferList())

    /** The engine's list with `not_started` on the rows added with Add to queue that nothing has started yet. */
    private fun transferList() = flagNotStarted(call { NativeCore.nativeListTorrents() })

    private fun flagNotStarted(res: Map<String, Any?>): Map<String, Any?> {
        val c = ctx
        return if (c != null && isOk(res)) NotStarted.flagged(c, res) else res
    }

    // A small download can finish between the service list and the receipt read.
    private fun refreshNewsBusy(): Boolean {
        return NewsLoad.read(call { NativeCore.nativeListTorrents() }) != NewsLoad.IDLE
    }

    /** The keys of the rows [transferList] flagged. */
    private fun notStartedKeys(torrents: List<Map<String, Any?>>, downloads: List<Map<String, Any?>>): Set<String> {
        val out = HashSet<String>()
        for (t in torrents) if (t["not_started"] == true) (t["id"] as? String)?.let { out.add(DownloadNoticeModel.keyOfTorrent(it)) }
        for (d in downloads) if (d["not_started"] == true) (d["id"] as? String)?.let { out.add(DownloadNoticeModel.keyOfDownload(it)) }
        return out
    }

    /** Pruning ends link refresh, but a staged copy still needs its original directory receipts. */
    private fun debridBatchId(row: Map<String, Any?>): String? =
        (row["debrid_job_id"] ?: row["debrid_batch_id"]) as? String

    /** [res] with `file_missing: true` on finished downloads in [missingDownloads], plus SAF sort fallbacks. */
    private fun withFileMissing(res: Map<String, Any?>): Map<String, Any?> {
        val c = ctx
        val hasFb = c != null && StorageManager.hasAnySortFallback(c)
        // Settings may have been reset since admission. The rows still point to app storage.
        val hasMoved = c != null && StorageManager.hasAnyMoved(c)
        val stagingRoot by lazy { c?.let { StorageManager.stagingRoot(it) } }
        fun staged(path: String?): Boolean {
            if (path == null || !path.contains("/Staging")) return false
            val root = stagingRoot ?: return false
            return path == root || path.startsWith("$root/")
        }
        val downloads = Json.list(res["downloads"])
        val torrents = Json.list(res["torrents"])
        // Skip per-row preference reads only after ruling out outstanding staging paths.
        if (missingDownloads.isEmpty() && !hasFb && !hasMoved && copyFailures.isEmpty() &&
            downloads.none { it["delivery_tree"] != null || staged(it["folder"] as? String) } &&
            torrents.none { staged(it["output_folder"] as? String) }) {
            return res
        }
        val published by lazy { c?.let { StorageManager.publishedPaths(it) }.orEmpty() }
        fun targetPath(tree: String?) = tree?.let { SafStorageManager.treeToPosixPath(android.net.Uri.parse(it)) }
        // Read once for all rows: a big debrid job would otherwise go through the whole list again for each of its files.
        val priorRoots by lazy { c?.let { priorBatchRoots(it, downloads) }.orEmpty() }
        val out = LinkedHashMap(res)
        if (res["downloads"] != null) {
            out["downloads"] = downloads.map { d ->
                val id = d["id"] as? String
                val progress = id?.let { copyProgress[DL_PREFIX + it] }
                val stagingTree = progress?.tree ?: if (c != null && id != null) (d["folder"] as? String)?.takeIf { staged(it) }?.let {
                    stagedDownloadTree(c, d, id, it, downloads) { batch -> priorRoots[batch] }
                } else null
                val missing = d["state"] == "finished" && id != null && missingDownloads.contains(id)
                val fallback = hasFb && id != null && c != null && StorageManager.hasSortFallback(c, DL_PREFIX + id)
                // Moved to phone storage: the row names where the file is now, not the staging folder its record keeps.
                val moved = if (hasMoved && id != null && d["state"] == "finished") {
                    StorageManager.movedTo(c!!, DL_PREFIX + id)?.let { File(it) }?.takeIf { it.isFile }
                } else {
                    null
                }
                val stagedHere = moved == null && staged(d["folder"] as? String)
                val retrying = id != null && copying.contains(DL_PREFIX + id)
                // The file finished but the move into the chosen folder failed; it waits in app storage for a retry.
                val failedBefore = moved == null && d["state"] == "finished" && id != null &&
                    (copyFailures.showFailure(DL_PREFIX + id, retrying) || (!retrying && c != null && gaveUp(c, DL_PREFIX + id, stagingTree)))
                // Finished in app storage, the move into the folder not done yet. Without this the row reads Done for the
                // seconds the copy takes, and then flips to "Couldn't save" when the copy fails.
                val awaitingCopy = stagedHere && !failedBefore && d["state"] == "finished" && id != null && c != null && stagingTree != null &&
                    (d["folder"] as? String)?.let { StorageManager.isStagingPath(c, it) && !StorageManager.isCopied(c, DL_PREFIX + id, it, stagingTree) } == true
                val stuck = awaitingCopy && ((d["name"] as? String).isNullOrBlank() ||
                    copying.historyUnavailable(DL_PREFIX + id, SystemClock.elapsedRealtime()))
                val lostDestination = stagedHere && d["state"] == "finished" && id != null && stagingTree == null &&
                    StorageManager.destinationLost(DL_PREFIX + id, d["folder"] as? String, stagingTree, published)
                val copyFailed = failedBefore || stuck || lostDestination
                val copyPending = awaitingCopy && !stuck
                if (stagedHere || missing || fallback || copyFailed || copyPending || moved != null || d.containsKey("delivery_tree")) {
                    LinkedHashMap(d).also {
                        it.remove("delivery_tree")
                        if (stagedHere) it["copy_target_path"] = targetPath(stagingTree)
                        if (moved != null) {
                            it["folder"] = moved.parent
                            it["name"] = moved.name
                        }
                        if (missing) it["file_missing"] = true
                        if (fallback) it["sort_fallback"] = true
                        if (copyFailed) it["copy_failed"] = true
                        if (copyFailed) id?.let { k -> copyFailedWhy[DL_PREFIX + k] }?.let { w -> it["copy_failed_reason"] = w }
                        if (copyPending) {
                            it["copy_pending"] = true
                            progress?.display?.let { fraction -> it["copy_progress"] = fraction }
                            if (progress != null) it["copy_attempt"] = progress.attempt
                            it["copy_admission_progress"] = progress?.admission ?: 0.0
                        }
                    }
                } else {
                    d
                }
            }
        }
        if (c != null && res["torrents"] != null) {
            out["torrents"] = torrents.map { t ->
                val id = t["id"] as? String
                val stagingTree = if (c != null && id != null) (t["output_folder"] as? String)?.takeIf { staged(it) }?.let {
                    StorageManager.deliveryTree(c, id, it)
                } else null
                val fb = hasFb && id != null && StorageManager.hasSortFallback(c, id)
                val stagedHere = staged(t["output_folder"] as? String)
                val lostDestination = stagedHere && isFinished(t) && id != null && stagingTree == null &&
                    StorageManager.destinationLost(id, t["output_folder"] as? String, stagingTree, published)
                val awaitingCopy = id != null && stagingTree != null && isFinished(t) &&
                    (t["output_folder"] as? String)?.let { StorageManager.isStagingPath(c, it) && !StorageManager.isCopied(c, id, it, stagingTree) } == true
                val copyFailed = lostDestination || (id != null && (copyFailures.showFailure(id, copying.contains(id)) ||
                    gaveUp(c, id, stagingTree) || (awaitingCopy && copying.historyUnavailable(id, SystemClock.elapsedRealtime()))))
                // Count outstanding staged bytes against the destination until delivery.
                val copyPending = !copyFailed && awaitingCopy
                if (stagedHere || fb || copyFailed || copyPending) {
                    LinkedHashMap(t).also {
                        if (stagedHere) it["copy_target_path"] = targetPath(stagingTree)
                        if (fb) it["sort_fallback"] = true
                        if (copyFailed) it["copy_failed"] = true
                        if (copyFailed) id?.let { k -> copyFailedWhy[k] }?.let { w -> it["copy_failed_reason"] = w }
                        if (copyPending) it["copy_pending"] = true
                    }
                } else {
                    t
                }
            }
        }
        return out
    }

    /** Use this poll's list for the scan even if the app has since gone to the background. */
    private fun checkRequestedDownloads(raw: Map<String, Any?>): Boolean {
        var offered = false
        try {
            val rows = raw["downloads"]
            if (!isOk(raw) || rows !is List<*>) return false
            val downloads = Json.list(rows)
            if (downloads.size != rows.size) return false
            val started = checkDownloadFiles(downloads, requested = true)
            offered = true
            return started
        } finally {
            if (!offered) downloadCheckPending.set(true)
        }
    }

    /**
     * Looks at the file of every finished link download, off the poll thread (a copy in a custom folder needs a
     * content query). Absent puts the row in [missingDownloads], present takes it out, and "can't look" changes
     * nothing. Checks never overlap. Return true only when this call started a check so a busy checker
     * that finishes during the poll still gets its scheduled retry.
     */
    private fun checkDownloadFiles(downloads: List<Map<String, Any?>>, requested: Boolean = false): Boolean {
        val c = ctx ?: return false
        synchronized(downloadCheckLock) {
            if (checkingDownloads) {
                if (requested) downloadCheckDeferred = true
                return false
            }
            checkingDownloads = true
            downloadCheckDeferred = false
        }
        ioScope.launch {
            var changed = false
            try {
                val finished = HashSet<String>()
                val treeCache = DownloadFileCheck.TreeCheckCache()
                for (d in downloads) {
                    if (d["state"] != "finished") continue
                    val id = d["id"] as? String ?: continue
                    finished.add(id)
                    when (lookAtDownload(c, id, d, treeCache)) {
                        DownloadFileCheck.Seen.PRESENT -> if (missingDownloads.remove(id)) changed = true
                        DownloadFileCheck.Seen.ABSENT -> if (missingDownloads.add(id)) {
                            changed = true
                            // Its file is gone: a "Saved" notice whose Open points at it must not stay.
                            dropFinishedNotice(DownloadNoticeModel.keyOfDownload(id), id)
                        }
                        DownloadFileCheck.Seen.UNKNOWN -> {}
                    }
                }
                // A row that left the list or is downloading again has nothing to mark.
                if (missingDownloads.retainAll(finished)) changed = true
            } catch (t: Throwable) {
                Log.w(TAG, "download file check failed", t)
            } finally {
                if (changed) forceEmit = true
                val retry = synchronized(downloadCheckLock) {
                    checkingDownloads = false
                    downloadCheckDeferred
                }
                if (changed || retry) pollNow()
            }
        }
        return true
    }

    private fun lookAtDownload(
        c: Context,
        id: String,
        d: Map<String, Any?>,
        treeCache: DownloadFileCheck.TreeCheckCache? = null,
    ): DownloadFileCheck.Seen {
        val folder = d["folder"] as? String ?: return DownloadFileCheck.Seen.UNKNOWN
        val name = d["name"] as? String ?: return DownloadFileCheck.Seen.UNKNOWN
        // Moved to phone storage: that file is the one to look for.
        StorageManager.movedTo(c, DL_PREFIX + id)?.let { File(it) }?.let { m ->
            return DownloadFileCheck.look(c, m.parent ?: folder, m.name, null, treeCache)
        }
        return DownloadFileCheck.look(c, folder, name, StorageManager.copiedUri(c, DL_PREFIX + id), treeCache)
    }

    private fun isFinished(t: Map<*, *>): Boolean {
        (t["finished"] as? Boolean)?.let { return it }
        val total = Json.long(t["total_bytes"])
        return total > 0 && Json.long(t["progress_bytes"]) >= total
    }

    private fun summarize(torrents: List<Map<String, Any?>>, streaming: Boolean = false): TransferSummary {
        var dl = 0; var seed = 0; var queued = 0; var paused = 0; var byRules = 0
        var checking = 0; var init = 0; var bySchedule = 0; var notStarted = 0
        var done = 0L; var total = 0L; var down = 0L; var up = 0L
        var dlDone = 0L; var dlTotal = 0L
        var seedId: String? = null
        var wifiPaused = false; var batteryPaused = false; var chargingPaused = false
        var unvalidatedPaused = false; var vpnPaused = false; var seedMeteredPaused = false
        // Storage-paused torrents keep the service alive so the free-space poll and media receiver keep running.
        var spacePaused = false; var volumePaused = false; var accessPaused = false
        var primary: Map<String, Any?>? = null
        var latest: Map<String, Any?>? = null
        for (t in torrents) {
            if (latest == null || Json.long(t["added_at"]) > Json.long(latest["added_at"])) latest = t
            when (t["state"]) {
                "DOWNLOADING" -> {
                    dl++; done += Json.long(t["progress_bytes"]); total += Json.long(t["total_bytes"])
                    dlDone += Json.long(t["progress_bytes"]); dlTotal += Json.long(t["total_bytes"])
                    val p = primary
                    // Highest down_bps wins. Ties go to the most recently added torrent.
                    if (p == null || Json.long(t["down_bps"]) > Json.long(p["down_bps"]) ||
                        (Json.long(t["down_bps"]) == Json.long(p["down_bps"]) &&
                            Json.long(t["added_at"]) > Json.long(p["added_at"]))
                    ) primary = t
                }
                "SEEDING" -> { seed++; seedId = t["id"] as? String }
                "QUEUED" -> { queued++; done += Json.long(t["progress_bytes"]); total += Json.long(t["total_bytes"]) }
                "CHECKING" -> { checking++; done += Json.long(t["progress_bytes"]); total += Json.long(t["total_bytes"]) }
                "INITIALIZING" -> init++
                // Every file skipped: nothing is wanted, so it is neither "paused" work nor a reason to keep the service up.
                "PAUSED" -> if (t["all_skipped"] == true) Unit else when (t["paused_by"]) {
                    // Not started rows are counted apart: Resume all leaves them, so it must not be offered for them.
                    null, "user" -> if (t["not_started"] == true) notStarted++ else paused++
                    "wifi_only" -> { byRules++; wifiPaused = true }
                    "battery" -> { byRules++; batteryPaused = true }
                    "charging_only" -> { byRules++; chargingPaused = true }
                    // Seeding waits for Wi-Fi.
                    "seed_metered" -> { byRules++; seedMeteredPaused = true }
                    "network_unvalidated" -> { byRules++; unvalidatedPaused = true }
                    // Link downloads paused for a network blip (TAG_OFFLINE) stay wanted, so the service survives it.
                    TAG_OFFLINE -> { byRules++; unvalidatedPaused = true }
                    "vpn_required" -> { byRules++; vpnPaused = true }
                    // The start-up hold lasts until the first governance pass; it still counts as a rule pause.
                    REASON_STARTUP -> byRules++
                    "storage_full" -> { byRules++; spacePaused = true }
                    "storage_unavailable" -> {
                        byRules++
                        val code = (t["error"] as? Map<*, *>)?.get("code")
                        if (code == com.maglev.engine.service.StorageHealth.ACCESS_OFF) accessPaused = true else volumePaused = true
                    }
                    "schedule" -> bySchedule++
                }
            }
            down += Json.long(t["down_bps"])
            up += Json.long(t["up_bps"])
        }
        // A torrent stuck in INITIALIZING (no metadata, no peers) must not hold the service forever.
        val initOnly = init > 0 && dl + seed + queued + checking == 0
        val now = SystemClock.elapsedRealtime()
        if (initOnly) {
            if (initOnlySince == 0L) initOnlySince = now
        } else {
            initOnlySince = 0L
        }
        val effectiveInit = if (initOnly && now - initOnlySince > INIT_GIVE_UP_MS) 0 else init
        val pct = if (dl + queued + checking > 0 && total > 0) ((done * 100) / total).toInt().coerceIn(0, 100) else -1
        val dlPct = if (dl > 0 && dlTotal > 0) ((dlDone * 100) / dlTotal).toInt().coerceIn(0, 100) else -1
        val shown = primary ?: latest
        val singleId = when {
            dl == 1 -> primary?.get("id") as? String
            dl == 0 && seed == 1 -> seedId
            else -> null
        }
        val reason = when {
            // Wi-Fi-held torrents with no network at all read "Waiting for internet": that is the true wait.
            wifiPaused -> if (governance.wifiOnly && networkRules().offline) "network_unvalidated" else "wifi_only"
            unvalidatedPaused -> "network_unvalidated"
            vpnPaused -> "vpn_required"
            batteryPaused -> "battery"
            chargingPaused -> "charging_only"
            seedMeteredPaused -> "seed_metered"
            spacePaused -> "storage_full"
            accessPaused -> com.maglev.engine.service.StorageHealth.ACCESS_OFF
            volumePaused -> "storage_unavailable"
            else -> null
        }
        return TransferSummary(
            dl, seed, queued, paused, pct, down, up, byRules, checking, effectiveInit,
            primaryName = shown?.get("name") as? String,
            primaryEtaSecs = if (primary != null) (primary["eta_secs"] as? Number)?.toLong() ?: -1L else -1L,
            downloadingPct = dlPct,
            singleTorrentId = singleId,
            ruleReason = reason,
            pausedBySchedule = bySchedule,
            scheduleResumeAt = if (bySchedule > 0) ctx?.let { ScheduleManager.nextBoundaryLabel(it) } else null,
            streaming = streaming,
            boostText = boost?.notice(),
            boostStoppable = boost?.stoppable() == true,
            notStarted = notStarted,
        )
    }

    /** On headless startup the network rows may all be complete before the first worker exists. */
    private fun deliveryWork(c: Context, torrents: List<Map<String, Any?>>, downloads: List<Map<String, Any?>>): Boolean {
        if (copying.isNotEmpty()) return true
        return torrents.any { t ->
            val id = t["id"] as? String ?: return@any false
            val folder = t["output_folder"] as? String ?: return@any false
            isFinished(t) && (awaitingPublication(c, id, folder) || StorageManager.deliveryPending(c, id, folder))
        } || downloads.any { d ->
            val id = d["id"] as? String ?: return@any false
            val folder = d["folder"] as? String ?: return@any false
            d["state"] == "finished" && (awaitingPublication(c, DL_PREFIX + id, folder) ||
                StorageManager.deliveryPending(c, DL_PREFIX + id, folder))
        }
    }

    /** A grant alone cannot establish delivery. The worker records publication before releasing the source. */
    private fun awaitingPublication(c: Context?, key: String, folder: String?): Boolean =
        c != null && folder != null && folder.contains("/Staging") && StorageManager.isStagingPath(c, folder) &&
            StorageManager.publishedTree(c, key, folder) == null && StorageManager.movedTo(c, key) == null

    /** The completion detector sees raw engine rows before the UI receives copy flags. */
    private fun reportLostDestination(
        c: Context, key: String, folder: String?, notice: String, id: String, name: String,
        treeOf: (String) -> String? = { StorageManager.copyTree(c, it) },
    ): Boolean {
        if (folder == null || !StorageManager.isStagingPath(c, folder) || treeOf(folder) != null) return false
        if (StorageManager.movedTo(c, key) != null ||
            !StorageManager.destinationLost(key, folder, null, StorageManager.publishedPaths(c))) return false
        batchDoneLock.register(notice) {
            if (copyFailures.restore(key)) announceCopyFailed(c, notice, id, name)
        }
        return true
    }

    /** Fires onTorrentCompleted and the notification on the `finished` false to true edge. */
    private fun detectCompletions(torrents: List<Map<String, Any?>>) {
        val c = ctx
        synchronized(prevFinished) {
            for (t in torrents) {
                val id = t["id"] as? String ?: continue
                val folder = t["output_folder"] as? String
                val finished = isFinished(t) && !awaitingPublication(c, id, folder)
                if (!finished && isFinished(t) && c != null) {
                    reportLostDestination(c, id, folder, DownloadNoticeModel.keyOfTorrent(id), id, t["name"] as? String ?: id)
                }
                // Only a real download can leave a notice owed across process death.
                // A restored seed, recheck or already-complete add does not create one.
                val pending = c != null && folder != null && folder.contains("/Staging") &&
                    StorageManager.deliveryPending(c, id, folder)
                val prev = prevFinished[id] ?: if (pending) false else null
                val state = t["state"] as? String
                val prevSt = prevState[id]
                if (state == "DOWNLOADING") {
                    sawDownloadingById[id] = true
                }
                // The user removed files from a finished torrent. Either it stays finished (the mark is dropped
                // after a short while) or it un-finishes and finishes again, which is not a new download.
                // Every file removed: nothing is left to finish again, so the mark must not silence a later real download.
                if (t["all_skipped"] == true) quietCompletion.remove(id)
                val quietSince = quietCompletion[id]
                if (quietSince != null && prev == true && finished &&
                    SystemClock.elapsedRealtime() - quietSince > QUIET_COMPLETION_MS
                ) quietCompletion.remove(id)
                val key = DownloadNoticeModel.keyOfTorrent(id)
                if (!pending && !finished && isFinished(t) && sawDownloadingById[id] == true &&
                    quietSince == null && c != null && folder != null
                ) batchDoneLock.register(key) {
                    if (!StorageManager.rememberDelivery(c, id, folder)) Log.w(TAG, "Could not persist the pending completion notice")
                }
                if (prev == false && finished) {
                    val name = t["name"] as? String ?: id
                    val lost = c != null && reportLostDestination(c, id, t["output_folder"] as? String,
                        DownloadNoticeModel.keyOfTorrent(id), id, name)
                    if (!lost) batchDoneLock.register(key) { emit("onTorrentCompleted", mapOf("id" to id, "name" to name)) }
                    val quiet = quietCompletion.remove(id) != null
                    if (!lost && c != null && CompletionPolicy.shouldNotify(prev, finished, pending || sawDownloadingById[id] == true, quiet)) {
                        val size = Json.long(t["progress_bytes"]).takeIf { it > 0 } ?: Json.long(t["total_bytes"])
                        batchDoneLock.register(key) {
                            noticeBatch.recordSaved(key, name, size, DownloadNoticeModel.Kind.TORRENT, SystemClock.elapsedRealtime())
                            announceCompletion(c, id, name)
                        }
                    }
                    if (pending && quiet && c != null) StorageManager.forgetDelivery(c, id)
                    scanMedia(id, force = false)
                }
                // A move changed the files' location: scan the new paths even if this completion was scanned before.
                if (prevSt == "MOVING" && state != "MOVING" && t["error"] == null && finished) {
                    scanMedia(id, force = true)
                }
                // CHECKING and MOVING can flip `finished` briefly. Only a real un-finish starts a new completion.
                if (!finished && state != "CHECKING" && state != "MOVING") mediaScanned.remove(id)
                // A finished torrent starts over: the next notification needs a fresh DOWNLOADING.
                if (finished) sawDownloadingById.remove(id)
                prevFinished[id] = finished
                prevState[id] = state
            }
            val alive = torrents.mapNotNull { it["id"] as? String }.toSet()
            prevFinished.keys.retainAll(alive)
            prevState.keys.retainAll(alive)
            sawDownloadingById.keys.retainAll(alive)
            quietCompletion.keys.retainAll(alive)
            mediaScanned.retainAll(alive)
        }
    }

    /**
     * Builds the Open action of a finished torrent for the batch's one notice. Reads the detail for the size of the
     * included files and, with exactly one included file, a content URI. Runs on IO. The batch can't end until it is
     * done, whatever happens, so the pending count drops in a `finally`.
     */
    private fun announceCompletion(c: Context, id: String, name: String) {
        val key = DownloadNoticeModel.keyOfTorrent(id)
        noticeBatch.expectOpen()
        ioScope.launch {
            var size = 0L
            var open: PendingIntent? = null
            try {
                val d = call { NativeCore.nativeGetDetail(id) }
                if (isOk(d)) {
                    val files = Json.list(d["files"]).filter { it["included"] != false }
                    size = files.sumOf { Json.long(it["length"]) }
                    @Suppress("UNCHECKED_CAST")
                    val snap = d["snapshot"] as? Map<String, Any?>
                    val folder = snap?.get("output_folder") as? String
                    val sortedInto = snap?.get("sorted_into") as? String
                    val rel = files.singleOrNull()?.get("path") as? String
                    if (folder != null && rel != null) {
                        val uri = viewUri(c, folder, rel, id, sortedInto)
                        if (uri != null) open = Notifications.openFileAction(c, id, uri, SafStorageManager.intentMimeFor(rel))
                    }
                }
            } catch (t: Throwable) {
                Log.w(TAG, "completion detail failed", t)
            } finally {
                // Removed while its action was being built: nothing may name it any more.
                synchronized(batchDoneLock) {
                    if (noticeBatch.hasSaved(key)) open?.let { finishOpen[key] = it }
                    noticeBatch.refineSize(key, size)
                    noticeBatch.settleOpen()
                }
                // The batch may be over now: don't wait for the idle poll to say so.
                redrawNow()
            }
        }
    }

    /** Returns candidate relative SAF paths (sorted prefix first, then bare [rel]). */
    private fun safRelCandidates(c: Context, key: String, rel: String, sortedInto: String? = null): List<String> {
        // A link download's copy is known by its URI. A lookup by name could land on a file of the user's with that name.
        if (StorageManager.copiedUri(c, key) != null) return emptyList()
        // Where the copy actually saved this file, which may be `Movie (1).mkv`. Nothing else is Maglev's.
        StorageManager.copiedFiles(c, key)?.let { return listOfNotNull(it[rel]) }
        val prefix = StorageManager.copiedPrefix(c, key)?.takeIf { it.isNotEmpty() }
            ?: sortedInto?.takeIf { it.isNotBlank() && !StorageManager.hasSortFallback(c, key) }
        return if (prefix != null && !rel.startsWith("$prefix/")) listOf("$prefix/$rel", rel) else listOf(rel)
    }

    /** Same resolution as FileActions.open: FileProvider for a POSIX path, else the SAF tree. */
    private fun viewUri(c: Context, folder: String, rel: String, key: String? = null, sortedInto: String? = null): Uri? {
        val f = File(folder, rel)
        if (f.exists()) {
            // A path no provider root covers falls through to the folder lookup below instead of giving up.
            try {
                return FileProvider.getUriForFile(c, FileActions.authority(c), f)
            } catch (_: IllegalArgumentException) {
            }
        }
        // A copy is looked up in the folder it was saved in, which may not be the folder picked now.
        val tree = (if (key != null) StorageManager.copiedFilesTree(c, key) else null) ?: StorageManager.copyTree(c, folder) ?: return null
        val parsed = Uri.parse(tree)
        val candidates = if (key != null) safRelCandidates(c, key, rel, sortedInto) else listOf(rel)
        for (cand in candidates) {
            SafStorageManager.findInTree(c, parsed, cand)?.uri?.let { return it }
        }
        return null
    }

    /**
     * True when something runs that a process restart would cut off: a transfer, a download waiting on a rule (Wi-Fi
     * only, say) or a video job. A download the user paused, and the service kept up for its notification, is not work.
     */
    fun hasRealWork(c: Context): Boolean {
        val s = if (initialized) lastSummary else null
        return (s != null && (s.busy > 0 || s.pausedByRules > 0)) || videoBusy(c) || copying.isNotEmpty() ||
            copyObserved || copyFailures.hasTimedRetry(lastPollAt) || pendingSaved(c) > 0
    }

    /** Summary for the Quick Settings tile, or null when the engine is not running. */
    fun tileSummary(): TransferSummary? = if (initialized) lastSummary else null

    /** Asks the system to rebind the tile when its content changed, at most every 2 s. */
    private fun refreshTile(s: TransferSummary) {
        val c = ctx ?: return
        val model = TileModel.from(s)
        if (model == lastTileModel) return
        val now = SystemClock.elapsedRealtime()
        if (now - lastTileAt < TILE_REFRESH_MS) return
        lastTileModel = model
        lastTileAt = now
        try {
            // Needs ACTIVE_TILE meta-data; a no-op when the tile is not added. May throw on API 33+ for a bad request.
            TileService.requestListeningState(c, ComponentName(c, MaglevTileService::class.java))
        } catch (e: Exception) {
            Log.w(TAG, "tile refresh failed: ${e.message}")
        }
    }

    /**
     * Makes finished files visible to Photos and music apps. Public shared storage only.
     * At most once per completion unless [force] (after a move). Runs on IO because it reads the detail.
     */
    private fun scanMedia(id: String, force: Boolean) {
        val c = ctx ?: return
        if (!mediaScanned.add(id) && !force) return
        ioScope.launch {
            try {
                val d = call { NativeCore.nativeGetDetail(id) }
                if (!isOk(d)) return@launch
                @Suppress("UNCHECKED_CAST")
                val folder = (d["snapshot"] as? Map<String, Any?>)?.get("output_folder") as? String ?: return@launch
                val rels = Json.list(d["files"]).filter { it["included"] != false }.mapNotNull { it["path"] as? String }
                scanPaths(c, folder, rels)
            } catch (t: Throwable) {
                Log.w(TAG, "media scan failed", t)
            }
        }
    }

    /** Filters to public storage and asks the system scanner. API 1+, see MediaScannerConnection.scanFile. */
    private fun scanPaths(c: Context, baseDir: String, rels: List<String>) {
        if (GalleryHide.hidden(c)) return // "Hide from gallery": a .nomedia sits in the folder, so nothing is scanned
        val privateRoots = listOfNotNull(
            StorageManager.stagingDir(c).path,
            c.getExternalFilesDir(null)?.path,
            c.filesDir.path,
            c.cacheDir.path,
        )
        val paths = MediaScanPaths.select(
            baseDir, rels, android.os.Environment.getExternalStorageDirectory().path, privateRoots,
        )
        if (paths.isEmpty()) return
        MediaScannerConnection.scanFile(c, paths.toTypedArray(), null, null)
    }

    // endregion

    // region service

    private fun driveService(
        s: TransferSummary,
        notice: DownloadNoticeModel.Notice,
        followShown: List<DownloadNoticeModel.Item>,
        explicitFollowed: Set<String>,
        refreshing: Boolean,
    ) {
        val c = ctx ?: return
        if (!initialized) return
        val timedOut = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_FGS_TIMEOUT, false)
        if (s.active == 0 && s.pausedByUser == 0) holdForPaused = false
        val svc = MaglevTorrentService.instance
        val realWork = s.busy > 0 || s.pausedByRules > 0 || videoBusy(c) || copying.isNotEmpty() ||
            copyObserved || copyFailures.hasTimedRetry(lastPollAt) || pendingSaved(c) > 0
        // A download the user chose to follow and then paused keeps the service up as long as it stays followed: its notice,
        // and so its Resume button, exists only while the service runs, and opening the app must not take it away. One
        // that only shows because of the big-download rule or One per download is not held: after opening the app, user
        // pauses alone let the service stop.
        // A schedule pause also reads as PAUSED, but it must let the service stop after its grace period.
        val holdingPaused = (holdForPaused && s.pausedByUser > 0) ||
            followShown.any { it.key in explicitFollowed && it.phase == DownloadNoticeModel.Phase.PAUSED && it.pausedBy != "schedule" }
        // Reading a refused download's page again keeps a running service for that one try. It never starts one, and it is
        // not real work: after Android closes Maglev, nothing restarts for it.
        val others = realWork || holdingPaused || (refreshing && svc != null)
        // Schedule pause: keep the service ~10 s, then stop it and persist scheduleHeld.
        var scheduleGrace = false
        if (!others && s.pausedBySchedule > 0) {
            val now = SystemClock.elapsedRealtime()
            if (scheduleIdleSince == 0L) scheduleIdleSince = now
            if (now - scheduleIdleSince >= SCHEDULE_STOP_DELAY_MS) {
                if (ScheduleManager.state(c).paused) ScheduleManager.setHeld(c, true)
            } else {
                scheduleGrace = true
            }
        } else {
            scheduleIdleSince = 0L
            if (s.busy > 0 && svc != null) ScheduleManager.setHeld(c, false)
        }
        // Wanted = real work exists. A rules- or schedule-paused torrent counts: it must resume by itself later.
        // Holding the notification for a user "Pause all" is not real work and must not clear user_paused_all.
        if (initialized) setWanted(c, realWork || s.pausedBySchedule > 0)
        val shouldRun = !timedOut && (others || scheduleGrace)
        if (shouldRun) {
            if (svc != null) {
                svc.onSummary(s, notice)
            } else if (initialized) {
                ensureServiceStarted(c)
            }
        } else if (svc != null && svc.isForeground) {
            stopService()
        }
    }

    /**
     * Hands the followed downloads' notices to the poster and drops every other one in the band. They are posted only
     * while the service runs: they aren't the service's, so one posted with no service would have nothing to remove it.
     */
    private fun postFollowed(shown: List<DownloadNoticeModel.Item>, grouped: Boolean) {
        if (ctx == null) return
        val up = MaglevTorrentService.instance?.isForeground == true
        val wanted = if (up) shown else emptyList()
        NoticeIds.retain(wanted.map { it.key }.toSet())
        val ids = HashSet<Int>()
        for (i in wanted) {
            val id = NoticeIds.idFor(i.key)
            ids.add(id)
            val child = DownloadNoticeModel.childOf(i)
            NoticePoster.postChild(id, child.contentKey, grouped) { Notifications.followed(it, child, grouped) }
        }
        NoticePoster.retainChildren(ids)
    }

    /** The menu's switch: turns a download's own notice on or off, and redraws at once. */
    fun setFollowed(key: String, on: Boolean) {
        val c = ctx ?: return
        NoticeFollow.set(c, key, on, System.currentTimeMillis())
        redrawNow()
    }

    /** Every unfinished download that is followed, the big-download rule included. Empty before the first poll. */
    fun followedKeys(): List<String> {
        val c = ctx ?: return emptyList()
        return NoticeFollow.effectiveNow(c, lastNoticeItems).toList()
    }

    /**
     * Pause and Resume can start the engine after Android closed Maglev. Cancel requires a running engine and removes
     * only an unfinished link or torrent. It keeps the torrent's files because they may already have been on the phone
     * when it was added.
     */
    fun noticeAction(verb: String, key: String, transferInstance: String) {
        val id = DownloadNoticeModel.idOf(key) ?: return
        val torrent = key.startsWith("t:")
        if (verb == "cancel") {
            queueRemoval(id, deleteFiles = !torrent, transferInstance = transferInstance, download = !torrent, fromNotice = true) { pollNow() }
            return
        }
        scope.launch {
            if (!engineReadyForAction("notice_$verb")) return@launch
            // Read the list now: after Android closed Maglev the engine has only just started and no poll has filled it,
            // and an empty list would drop the tap.
            pollOnce()
            // The notice can outlive the download by up to a poll.
            if (lastNoticeItems.none {
                    it.key == key && RemovalIdentity.matches(transferInstance, it.transferInstance) &&
                        !it.errored && it.phase != DownloadNoticeModel.Phase.SEEDING
                }) {
                pollNow()
                return@launch
            }
            when (verb) {
                "pause" -> {
                    // The service must stay up to show "Paused" with Resume, as it does after Pause all. Under the poll's
                    // lock: a poll that still has the list from before the pause would clear the hold again.
                    synchronized(pollLock) {
                        holdForPaused = true
                        if (torrent) pauseTorrent(id) else pauseDownload(id)
                    }
                    return@launch
                }
                // A resume by hand: the download is no longer Pause all's for the summary's Resume all to start.
                "resume" -> if (torrent) resumeTorrent(id) else resumeDownload(id)
            }
            pollNow()
        }
    }

    /** The summary for a foreground start: the last one the poll made, else the plain "Maglev" one. */
    fun foregroundNotice(): DownloadNoticeModel.Notice =
        lastNotice ?: DownloadNoticeModel.build(emptyList(), emptySet(), TransferSummary(), emptyList())

    /** The notice batch uses d: for both links and videos. Copy receipts use dl:. */
    private fun deliveryKey(item: DownloadNoticeModel.Saved): String =
        if (item.kind == DownloadNoticeModel.Kind.TORRENT) item.key.removePrefix(DownloadNoticeModel.keyOfTorrent(""))
        else DL_PREFIX + item.key.removePrefix(DownloadNoticeModel.keyOfDownload(""))

    /** Count staged Saved actions in the open batch and on the asynchronous poster. */
    private fun pendingSaved(c: Context): Int = NoticePoster.pendingBatchPosts + noticeBatch.savedSnapshot().count {
        StorageManager.deliveryPending(c, deliveryKey(it))
    }

    /** Keep the edge durable while the batch waits for Open or another download. */
    private fun acknowledgeDeliveries(done: DownloadBatch.Done) {
        val c = ctx ?: return
        for (item in done.saved) StorageManager.forgetDelivery(c, deliveryKey(item))
    }

    /** The caller holds batchDoneLock from taking the open batch through poster registration. */
    private fun deliverBatchDone(done: DownloadBatch.Done) {
        // While Transfers is on screen its rows turn Done in front of the person: "N saved" would say it twice. A batch
        // that also stopped or paused something is still posted, since those counts are news the rows don't sum up.
        if (done.stopped == 0 && done.paused == 0 && ctx?.let { NoticeGate.screenShows(it) } == true) {
            done.saved.forEach { finishOpen.remove(it.key) }
            acknowledgeDeliveries(done)
            return
        }
        val open = done.saved.singleOrNull()?.let { finishOpen[it.key] }
        NoticePoster.postBatchDone(done, open) { acknowledgeDeliveries(done) }
        done.saved.forEach { finishOpen.remove(it.key) }
    }

    /**
     * The item behind [key] was removed or its file deleted. The batch-done notice goes when it named only this item,
     * or when every item it named is gone: its Open would point at a file that isn't there. The quiet note about the
     * item's subtitles goes too. A notice that still names other saved files stays, with the removed item taken out of
     * its saved, stopped and paused counts.
     */
    private fun dropFinishedNotice(key: String, id: String) {
        // Out of the open batch too, so the batch's end doesn't announce it later.
        synchronized(batchDoneLock) {
            noticeBatch.forget(key)
            batchDoneLock.invalidate(key)
            finishOpen.remove(key)
            NoticePoster.forgetBatchItem(key)
        }
        ctx?.let {
            Notifications.cancel(it, Notifications.noteId(id))
            Notifications.cancel(it, Notifications.copyFailedId(id))
        }
    }

    private fun ensureServiceStarted(c: Context) {
        val now = SystemClock.elapsedRealtime()
        if (now - lastServiceAttempt < SERVICE_RETRY_MS) return
        lastServiceAttempt = now
        try {
            ContextCompat.startForegroundService(
                c, Intent(c, MaglevTorrentService::class.java).setAction(MaglevTorrentService.ACTION_START),
            )
            serviceBlocked = false
        } catch (e: Exception) {
            // ForegroundServiceStartNotAllowedException on API 31+ when the app is in the background.
            onServiceStartBlocked(e.message ?: e.javaClass.simpleName)
        }
    }

    fun onServiceStartBlocked(reason: String) {
        Log.w(TAG, "foreground service could not start: $reason")
        serviceBlocked = true
    }

    fun stopService() {
        val c = ctx ?: return
        com.maglev.engine.debug.PrDebugHooks.stopLog(c, "stopService: service up=${MaglevTorrentService.instance != null}")
        try {
            c.stopService(Intent(c, MaglevTorrentService::class.java))
        } catch (e: Exception) {
            Log.w(TAG, "stopService failed: ${e.message}")
        }
        // Also from inside: removes the notification and ends the service even if the platform call was lost to a start in flight.
        MaglevTorrentService.instance?.stopNow()
    }

    /** Called from the service on the Android 15 dataSync timeout. */
    fun onFgsTimeout() {
        val c = ctx ?: return
        synchronized(fgsTimeoutLock) {
            fgsTimeoutVersion = Any()
            fgsTimeoutReleaseRequested = false
            prefs(c).edit().putBoolean(KEY_FGS_TIMEOUT, true).apply()
        }
        scope.launch { evaluateGovernance(force = false) }
    }

    /**
     * Pause all / Resume all can be tapped from a notification or the tile after Android killed the process, before
     * anything restarted the engine. Start it first, as scheduleResume does, so the tap isn't silently lost.
     */
    private fun engineReadyForAction(action: String): Boolean {
        if (initialized) return true
        val res = ensureStarted()
        if (!isOk(res)) Log.w(TAG, "$action: engine could not start: ${res["code"]}")
        return isOk(res)
    }

    fun pauseAllFromNotification() {
        // Counted here, before the launch queues behind a Start all that is still going.
        pauseAllRequested()
        scope.launch {
            if (!engineReadyForAction("pause_all")) return@launch
            synchronized(pollLock) {
                holdForPaused = true
                pauseAll()
            }
            emit("onNotificationAction", mapOf("action" to "pause_all"))
            pollNow()
        }
    }

    fun resumeAllFromNotification() {
        val c = ctx
        // Resume all is you starting Maglev again. Cleared at the tap, before the engine starts: a Stop Maglev tapped
        // while it starts is a new stop, not a tap on a Maglev that is already stopped.
        c?.let { val p = prefs(it); if (p.getBoolean(KEY_USER_SHUTDOWN, false)) p.edit().putBoolean(KEY_USER_SHUTDOWN, false).apply() }
        val epoch = shutdownEpoch.get()
        scope.launch {
            // The start and the resume are one lifecycleLock section, like Stop Maglev's. A stop since the tap wins.
            val resumed = synchronized(lifecycleLock) {
                if (shutdownEpoch.get() != epoch) {
                    // A service started only for this tap goes again.
                    if (!initialized) stopService()
                    null
                } else if (!engineReadyForAction("resume_all")) {
                    null
                } else {
                    // Only what Pause all stopped: a download you paused by hand stays paused.
                    resumeAll(onlyPausedByAll = true)
                }
            }
            if (resumed == null) return@launch
            if (isOk(resumed)) holdForPaused = false
            else if (c != null) {
                val message = resumed["message"] as? String ?: "Some downloads couldn't resume."
                ContextCompat.getMainExecutor(c).execute {
                    android.widget.Toast.makeText(c, message, android.widget.Toast.LENGTH_LONG).show()
                }
            }
            emit("onNotificationAction", mapOf("action" to "resume_all"))
            pollNow()
        }
    }

    /**
     * Stop Maglev, from the notification or the Settings row. A second tap while a stop runs, or once Maglev is already
     * stopped, does nothing: running the stop again would only bring the service back to take it down.
     */
    fun shutdownFromNotification() {
        // A second tap while a stop runs does nothing: that stop's pause and shutdown are on the way. Whether Maglev is
        // already stopped is decided under lifecycleLock, in shutdownAndExit.
        if (!stopping.compareAndSet(false, true)) return
        shutdownAndExit(userStop = true)
    }

    /** True while the engine session runs. The service's watchdog uses it to tell a started service with nothing to do. */
    fun isRunning(): Boolean = initialized

    // endregion

    // region bulk actions

    /**
     * [byYou] false: the pause a Stop Maglev left for the next start ([runPendingStop]), which Maglev runs by itself. It is
     * not counted in [pauseAlls]: a Start all you tapped after Resume all or opening Maglev must not end at its next row
     * for it, and an add made meanwhile is new work. The stop itself is counted when you tap it.
     */
    fun pauseAll(byYou: Boolean = true): Map<String, Any?> {
        if (byYou) pauseAllRequested()
        ctx?.let {
            setWanted(it, false)
            prefs(it).edit().putBoolean(KEY_USER_PAUSED_ALL, true).apply()
        }
        val (list, marks) = listWithMarks()
        if (!isOk(list)) return list
        var n = 0
        // Pauses the engine refused: Stop Maglev's pause at the next start counts as done only with none.
        var failed = 0
        // What this tap stops, so Resume all can start exactly that. Something you had paused by hand is left out.
        val stopped = HashSet<String>()
        // A row added with Add to queue is never running, at most still being looked up: it is paused like the rest, but it
        // isn't something this tap stopped.
        for (t in Json.list(list["torrents"])) {
            val id = t["id"] as? String ?: continue
            val key = DownloadNoticeModel.keyOfTorrent(id)
            val checkingToStart = t["state"] == "CHECKING" && t["taking_over"] != true &&
                t["paused_by"] == null && t["health"] == null && t["all_skipped"] != true
            val needsNativePause = (t["state"] as? String) in setOf("DOWNLOADING", "SEEDING", "QUEUED", "INITIALIZING") ||
                checkingToStart || heldByRule(t) || parkedSeed(t)
            if (hostPauseAll.isImporting(key)) {
                when (hostPauseAll.pauseImport(key)) {
                    true -> if (!needsNativePause) n++
                    null -> failed++
                    false -> Unit
                }
                if (!needsNativePause) continue
            }
            if (needsNativePause) {
                if (!isOk(call { NativeCore.nativePause(id) })) {
                    failed++
                } else if (!NotStarted.waits(marks, key, t)) {
                    // A Not started row was paused as it should be, but this tap didn't stop it: neither counted nor failed.
                    n++
                    stopped.add(key)
                }
            }
        }
        for (d in Json.list(list["downloads"])) {
            val st = d["state"] as? String
            // A download that governance paused (Wi-Fi, battery, offline, ...) is held too, so it can't restart by itself.
            val heldByRule = st == "paused" && d["paused_by"] != null && d["paused_by"] != "user"
            // A download waiting for its link is paused too, by Pause all, Stop Maglev and the pause a stop left for the
            // next start alike. Nothing runs while it waits, so Rust's pause is a saved mark (`resume_paused`): the link
            // the app reads again from its page as soon as it opens leaves it paused instead of starting it.
            val waiting = st == "needs_link"
            if (st in setOf("downloading", "queued", "resolving") || heldByRule || waiting) {
                val id = d["id"] as? String ?: continue
                val key = DownloadNoticeModel.keyOfDownload(id)
                if (!isOk(call { NativeCore.nativePauseDownload(id) })) {
                    failed++
                } else if (waiting) {
                    // Not counted: it wasn't running. A wait this tap marked is Resume all's to clear; one already marked
                    // (you had paused it before the restart that lost its link) stays your own pause.
                    if (d["keeps_pause"] != true && !NotStarted.waits(marks, key, d)) stopped.add(key)
                } else if (!NotStarted.waits(marks, key, d)) {
                    // A Not started row was paused as it should be, but this tap didn't stop it: neither counted nor failed.
                    n++
                    stopped.add(key)
                }
            }
        }
        // A second Pause all adds to the first: both sets wait for the same Resume all.
        if (!hostPauseAll.remember(stopped)) failed += stopped.size
        pollNow()
        return linkedMapOf("ok" to true, "count" to n, "failed" to failed)
    }

    /** The keys Pause all stopped and nothing has started since. */
    private fun pausedByAll(): Set<String> = hostPauseAll.keys()

    /**
     * [key] was started by hand or removed: it is no longer Pause all's to start. Without this, a download you resumed
     * and then paused again by hand would be started by the next Resume all. For the same two reasons it is no longer
     * "Not started".
     */
    fun forgetPausedByAll(key: String) {
        ctx?.let { NotStarted.clear(it, key) }
        dropPausedByAll(key)
    }

    /** [forgetPausedByAll] for a caller that already cleared the Not started mark before it asked Rust. */
    private fun dropPausedByAll(key: String) = hostPauseAll.forget(setOf(key))

    /**
     * Runs Rust's part of starting or removing the item under [key] with its Not started mark already cleared and on
     * disk. A clear after Rust's part could be lost to Android closing Maglev between the two, and the mark would come
     * back on an item that has run. [rust] is told whether the item was marked. Both steps hold one lock, so an add or
     * Resume all can't fall between them. Restore the mark if the operation failed or did not consume it.
     */
    private fun clearedFirst(
        key: String,
        consumeOnSuccess: (Map<String, Any?>) -> Boolean = { true },
        rust: (hadMark: Boolean) -> Map<String, Any?>,
    ): Map<String, Any?> {
        val c = ctx ?: return rust(false)
        return NotStarted.held {
            val had = NotStarted.clearNow(c, key)
            val res = rust(had)
            if (had && (!isOk(res) || !consumeOnSuccess(res))) NotStarted.restore(c, key)
            res
        }
    }

    /** The torrent and link lists and the Not started marks, read under the lock used to publish queue marks. */
    private fun listWithMarks(): Pair<Map<String, Any?>, Set<String>> = NotStarted.held {
        val list = call { NativeCore.nativeListTorrents() }
        list to (ctx?.let { NotStarted.marks(it) } ?: emptySet())
    }

    /**
     * Goes up with every Pause all, from the app, the notification, the tile and a stop. A Start all checks it before
     * each row. It is counted by the caller's own thread, before the call queues behind the Start all on
     * `maglev-control`, because a count made when Pause all finally runs would come after the last row.
     */
    private val pauseAlls = AtomicLong(0)

    fun pauseAllRequested() {
        val epoch = pauseAlls.incrementAndGet()
        if (NativeCore.loaded) NativeCore.nativeNotifyTorrentPauseAll(epoch)
    }

    /**
     * Rows the person removed that are only hidden while Undo is open (keys from DownloadNoticeModel). A Start all checks
     * it before each row, like a Pause all, because it is told at once from the app's own thread and the row is not
     * deleted until the Undo window ends.
     */
    private val leaving: MutableSet<Pair<String, String>> = java.util.concurrent.ConcurrentHashMap.newKeySet()

    fun setLeaving(keys: List<String>, on: Boolean, transferInstance: String) {
        if (transferInstance.isBlank()) return
        for (key in keys) {
            val selection = key to transferInstance
            if (on) leaving.add(selection) else leaving.remove(selection)
        }
    }

    /** What [pauseAllRequested] has counted so far. Start all and Quick Share Restore sample it at the tap. */
    fun pauseAllsSoFar(): Long = pauseAlls.get()

    /**
     * Start all on the Not started group. [rows] are `{kind: "torrent" | "download", id}` in the order they start, one
     * at a time so the engine hands out its free slots in that order. It looks for a Pause all before each row and
     * stops there with `stopped: true`; the rows left stay Not started. A row removed since the tap (hidden, Undo still
     * open) is skipped and named in `skipped`, so the screen stops showing it as starting.
     *
     * An engine that is not running answers for the whole call (`NOT_INITIALIZED`), not as one failed row each: the
     * bridge then starts it and calls again. Counted as failed rows, the answer would be ok and hide the stopped engine.
     */
    fun startQueued(rows: List<Map<String, Any?>>, pauseAllsBefore: Long): Map<String, Any?> {
        // An answer that sends the caller to restart the engine carries the count this call was judged against, so the
        // call that follows the restart is judged against the same tap and not against a later Pause all.
        fun unavailable(res: Map<String, Any?>): Map<String, Any?> = LinkedHashMap(res).apply { put("pauses_before", pauseAllsBefore) }
        if (!initialized) return unavailable(Json.failure("NOT_INITIALIZED", "The engine is not running"))
        val skipped = ArrayList<String>()
        var started = 0
        var failed = 0
        var held = 0
        var heldForOthers = 0
        var stopped = false
        for (row in rows) {
            // Stop Maglev sets `stopping` at its tap, on the tapper's thread, but runs its pause and shutdown on
            // maglev-control, queued behind this call, and counts in pauseAlls only then. Looking at `stopping` ends the
            // loop at the tap instead of starting rows the stop pauses right after. A row already starting can't race
            // the stop: the stop's run waits for this call, and its pause covers that row.
            if (stopping.get() || pauseAlls.get() != pauseAllsBefore) {
                stopped = true
                break
            }
            val id = row["id"] as? String ?: continue
            val torrent = row["kind"] == "torrent"
            // Removed while the rows before it were starting: it is only hidden until Undo ends, so a start would run it.
            val key = if (torrent) DownloadNoticeModel.keyOfTorrent(id) else DownloadNoticeModel.keyOfDownload(id)
            if (leaving.any { it.first == key } && transferInstanceOf(id, download = !torrent)?.let { (key to it) in leaving } == true) {
                skipped.add(id)
                continue
            }
            val res = if (torrent) resumeTorrent(id) else resumeDownload(id)
            // The engine stopped under the call: this row kept its mark (a failed start puts it back), the rows before
            // it started, and a second call after the restart starts the rest.
            if (res["code"] == "NOT_INITIALIZED" || res["code"] == "ENGINE_UNAVAILABLE") return unavailable(res)
            when {
                !isOk(res) -> failed++
                res["held"] == true -> {
                    held++
                    if (res["for_others"] == true) heldForOthers++
                }
                else -> started++
            }
        }
        return linkedMapOf(
            "ok" to true, "started" to started, "held" to held, "held_for_others" to heldForOthers, "failed" to failed, "stopped" to stopped,
            "skipped" to skipped,
        )
    }

    /**
     * A torrent paused by a rule or the schedule (Wi-Fi only, battery, metered seeding, ...). Rust resumes it by
     * itself once the rule clears, so Pause all marks it paused by the user: nothing restarts until Resume all, and
     * the poll stops counting it as work that keeps the service wanted (which would clear user_paused_all).
     * A seed limit and the health tags that wait for the user (changed, missing or foreign files, no peers) never resume by
     * themselves, so they keep their tag. Health tags show up in `paused_by` under their own name, so the
     * `health` field is what tells them apart from a rule.
     */
    private fun heldByRule(t: Map<String, Any?>): Boolean {
        if (t["state"] != "PAUSED") return false
        val by = t["paused_by"] as? String ?: return false
        return by != "user" && by != "seed_limit" &&
            (t["health"] as? String) !in setOf("files_changed", "files_missing", "files_foreign", "files_mismatch", "no_peers")
    }

    /**
     * A finished torrent parked without a seed slot (COMPLETED, no tag). Pausing the seeders frees their slots, and
     * the planner would start this one in their place, so Pause all marks it paused by the user too. A seed-limit
     * stop is also COMPLETED, but it carries its tag and keeps it, so Resume all does not seed past the limit.
     */
    private fun parkedSeed(t: Map<String, Any?>): Boolean = t["state"] == "COMPLETED" && t["paused_by"] == null

    /**
     * Resumes user-paused torrents, including the rule-paused ones Pause all took over. A rule that still blocks
     * pauses them again on Rust's next tick. Torrents paused by a rule since stay paused until their gate opens,
     * and so do torrents held by a file health tag. Rows added with Add to queue and never started stay as they are:
     * Start all in Transfers, or their own Resume, starts those.
     */
    fun resumeAll(onlyPausedByAll: Boolean = false): Map<String, Any?> {
        val pausesAtResume = pauseAlls.get()
        refreshTargetSpace().let { if (!isOk(it)) return it }
        // A startup hold kept for a stop's failed pause would leave everything below held: try that pause again first.
        retryHeldStart()
        // The list and the marks are read together under the lock used to publish queue marks, so an item
        // that is added right now is either not in the list yet or already marked.
        val (list, marks) = listWithMarks()
        if (!isOk(list)) return list
        var n = 0
        var heldForRoom = 0
        var heldForOthers = 0 // held only for the transfers already writing
        var firstFailure: Map<String, Any?>? = null
        fun rememberFailure(result: Map<String, Any?>, fallback: Map<String, Any?> = importSaveFailure()) {
            if (firstFailure == null) firstFailure = if (!isOk(result)) result else fallback
        }
        val torrentRows = Json.list(list["torrents"])
            .filterNot { t -> (t["id"] as? String)?.let { NotStarted.waits(marks, DownloadNoticeModel.keyOfTorrent(it), t) } == true }
        val downloadRows = Json.list(list["downloads"])
            .filterNot { d -> (d["id"] as? String)?.let { NotStarted.waits(marks, DownloadNoticeModel.keyOfDownload(it), d) } == true }
        // From the notification or the tile, only what Pause all stopped starts. When none of that is still paused (the
        // tile's Resume after pauses by hand only), the tap means everything you paused, as it always did.
        val held = pausedByAll()
        val pausedByYou = torrentRows.mapNotNull { row ->
            val id = row["id"] as? String ?: return@mapNotNull null
            val key = DownloadNoticeModel.keyOfTorrent(id)
            val paused = row["state"] == "PAUSED" && (row["paused_by"] == null || row["paused_by"] == "user")
            key.takeIf { paused || hostPauseAll.isImporting(key) }
        } +
            downloadRows.filter { (it["state"] == "paused" && (it["paused_by"] == null || it["paused_by"] == "user")) || keepsPause(it) }
                .mapNotNull { (it["id"] as? String)?.let(DownloadNoticeModel::keyOfDownload) }
        val only = if (onlyPausedByAll && pausedByYou.any { it in held }) held else null
        val canResume = { pauseAlls.get() == pausesAtResume && !stopping.get() }
        for (t in torrentRows) {
            if (!canResume()) break
            val by = t["paused_by"]
            // A torrent held by a file health tag needs Recheck, not Resume: skip it.
            val health = t["health"]
            val heldByFiles = health == "files_changed" || health == "files_missing" || health == "files_foreign" || health == "files_mismatch"
            val id = t["id"] as? String ?: continue
            val key = DownloadNoticeModel.keyOfTorrent(id)
            if (only != null && key !in only) continue
            if (hostPauseAll.isImporting(key)) {
                if (!heldByFiles && (!onlyPausedByAll || (key in held && !hostPauseAll.importPausedByHand(key)))) {
                    if (!hostPauseAll.resumeImport(key, pausesAtResume)) rememberFailure(importSaveFailure())
                    else ctx?.let { startStagedImport(it, id, retry = true) }
                }
                continue
            }
            if (t["state"] == "PAUSED" && (by == null || by == "user") && !heldByFiles) {
                if (needsStagingRecovery(id, t)) {
                    val refused = checkThenResume(id, pausesAtResume)
                    if (refused == null) n++ else rememberFailure(refused)
                    continue
                }
                val folder = t["output_folder"] as? String
                val storageBack = when (health) {
                    // The card may have come back while no receiver listened: clear the tag, then resume.
                    "storage_unavailable" -> folder != null && StorageHealthDriver.folderMounted(folder) &&
                        isOk(withTorrentStart(id) { freedAtStopRefusal(id) ?: (canResume.admitIfReady { NativeCore.nativeSetHealth(id, "") } ?: rulesChanged()) })
                    // Resume checks the room itself and holds the torrent as Storage full without it; asking first keeps
                    // that hold on the tag, so it still starts by itself once the space is back.
                    "storage_full" -> StorageHealthDriver.hasRoomFor(
                        id, folder, Json.long(t["included_bytes"]), Json.long(t["progress_bytes"]),
                    )
                    else -> true
                }
                if (!storageBack) {
                    // Resume refuses while the SD card is gone and takes a full disk as freed. Hand the torrent
                    // back to its storage tag instead, so it starts by itself when the card or the space is back.
                    val res = withTorrentStart(id) { freedAtStopRefusal(id) ?: (canResume.admitIfReady { NativeCore.nativeReleaseToHealth(id) } ?: rulesChanged()) }
                    if (!hostPauseAll.completeResume(key, res, releaseToHealth = true)) {
                        val fallback = when {
                            res["value"] == true -> importSaveFailure()
                            health == "storage_full" -> Json.failure("DISK_FULL", "Free up space, then resume.")
                            else -> Json.failure("STORAGE_UNAVAILABLE", "Reconnect the download folder, then resume.")
                        }
                        rememberFailure(res, fallback)
                    }
                } else {
                    val res = withTorrentStart(id) { freedAtStopRefusal(id) ?: (canResume.admitIfReady { NativeCore.nativeResume(id) } ?: rulesChanged()) }
                    if (hostPauseAll.completeResume(key, res)) {
                        if (res["held"] != true) n++ else {
                            heldForRoom++
                            if (res["for_others"] == true) heldForOthers++
                        }
                    } else rememberFailure(res)
                }
            }
        }
        for (d in downloadRows) {
            if (!canResume()) break
            val id = d["id"] as? String ?: continue
            val key = DownloadNoticeModel.keyOfDownload(id)
            if (only != null && key !in only) continue
            val waiting = keepsPause(d)
            val paused = d["state"] == "paused" && (d["paused_by"] == null || d["paused_by"] == "user")
            if (!paused && !waiting) continue
            // A waiting link can start when it gets its URL again. Clear its mark on success, but don't count it as started.
            val res = copying.startRows(transferTargets(id, download = true)) {
                canResume.admitIfReady { NativeCore.nativeResumeDownload(id) } ?: rulesChanged()
            } ?: cleanupBusy()
            if (hostPauseAll.completeResume(key, res) && !waiting) {
                if (res["held"] != true) n++ else {
                    heldForRoom++
                    if (res["for_others"] == true) heldForOthers++
                }
            } else if (!isOk(res) || key in hostPauseAll.keys()) {
                rememberFailure(res)
            }
        }
        // Resume all is you starting Maglev again: queues and video jobs Stop Maglev held carry on too.
        if (canResume()) ctx?.let { releaseVideoHold(it) }
        pollNow()
        return firstFailure ?: linkedMapOf("ok" to true, "count" to n, "held" to heldForRoom, "held_for_others" to heldForOthers)
    }

    /** A download waiting for its link with a pause kept for it (`resume_paused`): Resume and Resume all clear it. */
    private fun keepsPause(d: Map<String, Any?>): Boolean = d["state"] == "needs_link" && d["keeps_pause"] == true

    /** Turns an https .torrent URL into a local file path. Returns (source, failure). */
    /**
     * The core reads a .torrent only from an absolute path. A `file://` address (the picker's cached copy, or a file
     * another app opened in Maglev) becomes its path, a `content://` one is copied into the cache, and an http or https
     * one is downloaded. Anything else goes to the core as it is.
     */
    private fun localizeSource(source: String): Pair<String, Map<String, Any?>?> {
        val c = ctx ?: return source to null
        if (isLocalUri(source)) {
            val path = com.maglev.engine.share.QuickShareAdd.localize(c, source)
            if (path != null) return path to null
            // A file that cannot be opened at all (the sender's grant ended, or the path is not Maglev's to read) is told
            // apart from one that opened but is not a torrent, so the screen can ask for the file again instead of Retry.
            return if (com.maglev.engine.share.QuickShareAdd.canOpen(c, source)) source to Json.failure("INVALID_SOURCE", "could not read the local .torrent")
            else source to Json.failure("FILE_UNREADABLE", "could not open the local .torrent")
        }
        if (!TorrentFetcher.isWeb(source)) return source to null
        // The core sends its own traffic through the user's proxy; this copy has to as well, or the link's server sees the phone.
        val config = savedConfig() ?: return source to Json.failure("NETWORK", "The proxy settings could not be read.")
        val (socks, badProxy) = TorrentFetcher.socksFrom(config["proxy_url"] as? String)
        if (badProxy != null) return source to badProxy
        val (path, failure) = TorrentFetcher.fetch(c, source, socks)
        return if (path != null) path to null else source to failure
    }

    /** The settings the core runs with, or null when they cannot be read: a fetch then stops rather than risk going out past a proxy. */
    private fun savedConfig(): Map<String, Any?>? {
        if (!NativeCore.loaded) return null
        val eff = call { NativeCore.nativeGetEffectiveConfig() }
        return if (isOk(eff) && eff.containsKey("sort_by_type")) eff else null
    }

    /** No config, or an enabled but incomplete proxy, cannot authorize a direct read. */
    internal fun pageProxy(): String? {
        val config = savedConfig() ?: throw java.io.IOException("Proxy settings unavailable")
        val address = config["proxy_url"] as? String
        if (address == null && governance.boost.proxySet) throw java.io.IOException("Proxy setup incomplete")
        return address
    }

    internal fun openPage(url: java.net.URL, allowOwn: Boolean = false): java.net.HttpURLConnection {
        val (socks, error) = TorrentFetcher.socksFrom(pageProxy())
        // This helper cannot safely install a process-wide Authenticator for concurrent page reads.
        if (error != null || socks?.login != null) throw java.io.IOException("Proxy unavailable")
        return OwnNetwork.connection(url, socks?.proxy, allowOwn)
    }

    private fun isLocalUri(source: String): Boolean =
        source.startsWith("file://", ignoreCase = true) || source.startsWith("content://", ignoreCase = true)

    /** Only a copy Maglev made (downloaded or read from a content address) is removed: a `file://` path is the user's file. */
    fun isTempCopy(source: String): Boolean =
        TorrentFetcher.isWeb(source) || source.startsWith("content://", ignoreCase = true)

    /**
     * A .torrent link (http, https, content:// or file://) is read once into a local path that can then be read for its hash
     * and added, so both see the same bytes. The caller deletes the path only when isTempCopy(source). A magnet comes back as it is.
     */
    fun fetchTorrentOnce(source: String): Pair<String, Map<String, Any?>?> = localizeSource(source)

    fun resolveMetadata(source: String, timeoutMs: Long): Map<String, Any?> {
        val (src, failure) = localizeSource(source)
        if (failure != null) return failure
        val res = admit { NativeCore.nativeResolveMetadata(src, timeoutMs) }
        if (src != source && isTempCopy(source)) File(src).delete()
        return res
    }

    /** Polled by the Add screen while a magnet resolves. Does not wait for the resolve. */
    fun resolveActivity(infoHash: String): Map<String, Any?> = call { NativeCore.nativeResolveActivity(infoHash) }

    fun cancelResolve(infoHash: String): Map<String, Any?> = call { NativeCore.nativeCancelResolve(infoHash) }

    /**
     * The folder name a file of type [id] ("music", "documents"...) is sorted into under the root, or null when Sort by
     * type is off or the core isn't loaded. The share card shows it so "Saves to" names where the file really lands.
     */
    fun typeFolderName(id: String): String? {
        if (!NativeCore.loaded) return null
        val sort = call { NativeCore.nativeGetEffectiveConfig() }["sort_by_type"] as? Map<*, *> ?: return null
        if (sort["enabled"] != true) return null
        val defaults = mapOf("videos" to "Videos", "music" to "Music", "documents" to "Documents", "archives" to "Archives", "apps" to "Apps", "images" to "Images", "other" to "Other")
        val fallback = defaults[id] ?: return null
        return ((sort["folders"] as? Map<*, *>)?.get(id) as? String)?.trim()?.takeIf { it.isNotEmpty() } ?: fallback
    }

    private fun currentSortEnabled(): Boolean {
        if (!NativeCore.loaded) return false
        val eff = call { NativeCore.nativeGetEffectiveConfig() }
        return (eff["sort_by_type"] as? Map<*, *>)?.get("enabled") == true
    }

    fun addTorrent(source: String, options: Map<String, Any?>): Map<String, Any?> =
        addTorrent(source, options, restorePauseEpoch = null)

    /** Quick Share supplies [restorePauseEpoch] from the Restore tap, before its worker starts. */
    internal fun addTorrent(source: String, options: Map<String, Any?>, restorePauseEpoch: Long?): Map<String, Any?> {
        val pausesBefore = restorePauseEpoch ?: pauseAllsSoFar()
        // A .torrent at a web address is fetched here, before the lock below, so a slow server holds up nothing else.
        val (src, failure) = localizeSource(source)
        if (failure != null) return failure
        return addLocalTorrent(src, options, pausesBefore)
    }

    /**
     * [addTorrent] for a source [localizeSource] has already read: a magnet, or a .torrent's local path. A feed drain
     * reads its match before the gate a stop waits at, and adds it here under that gate without reading it again.
     * [pausesBefore] is the Pause all count from before that read.
     */
    private fun addLocalTorrent(src: String, options: Map<String, Any?>, pausesBefore: Long): Map<String, Any?> {
        val c = requireCtx()
        val opts = LinkedHashMap(Json.snakeify(options) as Map<String, Any?>)
        val repair = opts.containsKey("repair_info_hash")
        val restoreFromBackup = opts["restore_from_backup"] == true
        if (restoreFromBackup && repair) {
            return Json.failure("INVALID_STATE", "Couldn't restore this torrent.")
        }
        val expected = if (repair) {
            val hash = opts["repair_info_hash"] as? String
                ?: return Json.failure("INVALID_STATE", "Open the original .torrent file again.")
            opts.clear()
            opts["repair_info_hash"] = hash
            hash
        } else null

        val queued = takeQueued(opts)
        val explicitFolder = (opts["output_folder"] as? String)?.trim()?.isNotEmpty() == true
        if (!repair && explicitFolder && c != null && !StorageManager.pickedWritable(c, opts["output_folder"] as String)) {
            return Json.failure("STORAGE_UNAVAILABLE", "Pick the folder again.")
        }
        if (!repair && !opts.containsKey("sort")) {
            opts["sort"] = if (explicitFolder) false else currentSortEnabled()
        }
        // A saved backup directory describes the installed torrent. The active target is still a parent directory.
        opts["restore_folder_exact"] = restoreFromBackup && explicitFolder
        // Capture the default path and tree together. A one-off pick imports from its own binding.
        val tree = if (!repair && !explicitFolder && c != null) {
            val target = StorageManager.activeTarget(c)
            opts["output_folder"] = target.path
            target.takeIf { it.mode == "staging" }?.treeUri
        } else if (!repair && explicitFolder && c != null) {
            val folder = opts["output_folder"] as String
            if (StorageManager.pickedKey(c, folder) != null) StorageManager.copyTree(c, folder) else null
        } else null
        val userPaused = opts["paused"] == true
        if (tree != null) {
            opts["paused"] = true
            opts["keep_missing_files"] = true
        }
        if (TorrentFetcher.isWeb(src)) return Json.failure("NOT_INITIALIZED", "The engine is not running")
        val ticket = java.util.UUID.randomUUID().toString()
        if (!repair && c != null) {
            val saved = c.getSharedPreferences("trackers", Context.MODE_PRIVATE).getString("state", null)
            opts["default_trackers"] = TrackerDefaults.forAdd(saved?.let(Json::parseObject))
        }
        opts["host_ticket"] = ticket
        opts["host_pause_epoch"] = pausesBefore
        val failure = Json.failure("INTERNAL", "Couldn't finish adding this torrent. Check your downloads.")
        fun receiptId(result: Map<String, Any?>): String? {
            if (!isOk(result) || (result["repaired"] == true) != repair) return null
            val id = (result["id"] as? String)?.takeIf { it.isNotBlank() } ?: return null
            return id.takeIf { it == result["info_hash"] && (!repair || it == expected) }
        }

        var finished = false
        var importKey: String? = null
        var importSaved = false
        var importConfirmed = false
        var handoffError = failure
        var installedId: String? = null
        var addUnresolved = false
        var queueWasMarked: Boolean? = null
        var bulkWasMarked = false
        fun install(): Map<String, Any?> = copying.changeRows {
            // Native installation can wait for file inspection and persistence.
            val added = call { NativeCore.nativeAddTorrent(src, Json.toJson(opts)) }
            val res = if (receiptId(added) != null) added else call { NativeCore.nativeRecoverTorrentAdd(ticket) }
            val newId = receiptId(res) ?: run {
                // NOT_FOUND means Rust has no receipt to return. The add may still have committed.
                addUnresolved = nativeReplyMayHaveApplied(added) &&
                    (nativeReplyMayHaveApplied(res) || res["code"] == "NOT_FOUND")
                return@changeRows if (!isOk(added) && added["code"] is String) added else failure
            }
            val key = DownloadNoticeModel.keyOfTorrent(newId)
            installedId = newId
            if (!repair && c != null && !forgetTorrentCopyProofs(c, newId)) {
                return@changeRows Json.failure("INTERNAL", "Couldn't retire the previous saved copy. Check your downloads.")
            }
            NotStarted.held {
                // A Pause all that counted before this handoff sees the hidden row here.
                // A later one reads the list after publication under the marks lock.
                bulkWasMarked = key in hostPauseAll.keys()
                val pauseCount = pauseAlls.get()
                val pausedForAll = if (repair) {
                    if (pauseCount == pausesBefore) false else {
                        val marked = c != null && key in NotStarted.marks(c)
                        val snapshot = call { NativeCore.nativeGetDetail(newId) }["snapshot"] as? Map<*, *>
                            ?: return@held
                        shouldPauseRestoredTorrent(pausesBefore, pauseCount, marked, snapshot)
                    }
                } else {
                    if (queued && c == null) return@held
                    if (c != null) {
                        queueWasMarked = key in NotStarted.marks(c)
                        NotStarted.onAdded(c, key, queued)
                    }
                    pauseCount != pausesBefore && !queued && !userPaused && res["needs_choice"] == null
                }
                if (tree != null && res["needs_choice"] == null) {
                    importKey = key
                    if (!hostPauseAll.beginImport(key, tree, pauseCount, queued || userPaused, pausedForAll)) {
                        hostPauseAll.retainUnjournaledImport(key, tree)
                        handoffError = importSaveFailure() + ("id" to newId)
                        return@held
                    }
                    importSaved = true
                } else {
                    if (pausedForAll && !hostPauseAll.remember(setOf(key))) {
                        handoffError = importSaveFailure()
                        return@held
                    }
                    if (!repair && !hostPauseAll.cancelImport(key)) {
                        handoffError = importSaveFailure()
                        return@held
                    }
                }
                var outcome = finishTorrentTicket(ticket, pauseForAll = pausedForAll)
                if (outcome == NativeCore.TICKET_FINISH_PAUSE_REQUIRED) {
                    if (!hostPauseAll.remember(setOf(key))) {
                        handoffError = importSaveFailure()
                        return@held
                    }
                    outcome = finishTorrentTicket(ticket, pauseForAll = true)
                }
                finished = outcome == NativeCore.TICKET_FINISH_PUBLISHED
                if (finished && importSaved) {
                    importConfirmed = hostPauseAll.confirmImport(key, pauseAlls.get())
                    if (pauseAlls.get() != pauseCount) hostPauseAll.pauseImport(key)
                }

            }
            if (!finished) return@changeRows handoffError
            if (importSaved && !importConfirmed) return@changeRows importSaveFailure() + ("id" to newId)
            res
        }

        var cleanupError: Map<String, Any?>? = null
        val result = try {
            admitting {
                val targets = if (repair && expected != null) transferTargets(expected)
                    else copyTargets(opts["output_folder"] as? String, tree)
                copying.startRows(targets) { install() } ?: cleanupBusy()
            }
        } catch (e: Exception) {
            Log.w(TAG, "torrent add handoff failed", e)
            failure
        } finally {
            if (!finished) {
                copying.changeRows {
                    NotStarted.held {
                        val id = installedId
                        try {
                            if (id != null) {
                                val key = DownloadNoticeModel.keyOfTorrent(id)
                                val staged = importKey != null
                                if (importSaved && !hostPauseAll.abortImport(key, bulkWasMarked)) {
                                    cleanupError = importSaveFailure()
                                } else if (!staged && !bulkWasMarked && !hostPauseAll.forget(setOf(key))) {
                                    cleanupError = importSaveFailure()
                                }
                                if (!staged && c != null) {
                                    when (queueWasMarked) {
                                        true -> NotStarted.restore(c, key)
                                        false -> NotStarted.clearNow(c, key)
                                        null -> Unit
                                    }
                                }
                                cleanupError = cleanupError?.plus("id" to id)
                            }
                        } catch (e: Exception) {
                            Log.w(TAG, "torrent ticket marks could not be rolled back", e)
                            cleanupError = importSaveFailure() + ("id" to id)
                        }
                        // Rust can publish the owned row paused without a receipt or saved Kotlin marks.
                        val abandoned = finishTorrentTicket(ticket, pauseForAll = false, abandon = true)
                        if (abandoned != NativeCore.TICKET_FINISH_PUBLISHED && (id != null || addUnresolved)) {
                            val restart = Json.failure("INTERNAL", "Couldn't recover the torrent. Restart Maglev and check your downloads.")
                            cleanupError = if (id == null) restart else restart + ("id" to id)
                        } else if (abandoned == NativeCore.TICKET_FINISH_PUBLISHED && id == null) {
                            cleanupError = failure
                        }
                    }
                }
            }
            pollNow()
        }
        return cleanupError ?: result
    }

    private fun finishTorrentTicket(ticket: String, pauseForAll: Boolean, abandon: Boolean = false): Int =
        try {
            NativeCore.nativeFinishTorrentAdd(ticket, pauseForAll, abandon)
        } catch (t: Throwable) {
            Log.w(TAG, "torrent ticket finish failed", t)
            NativeCore.TICKET_FINISH_FAILED
        }

    /**
     * Takes `queued` (Add to queue) out of an add's options: the engine doesn't know it for a torrent. Such an add is
     * always paused, also when the caller forgot to say so.
     */
    private fun takeQueued(opts: MutableMap<String, Any?>): Boolean {
        val queued = opts.remove("queued") == true
        if (queued) opts["paused"] = true
        return queued
    }

    private fun importSaveFailure() =
        Json.failure("STORAGE_UNAVAILABLE", "Maglev couldn't save the folder import or pause. Try again.")

    /** Starts at most one worker per torrent, including across a shutdown in this process. */
    private fun startStagedImport(c: Context, id: String, retry: Boolean = false, userRecheck: Boolean = false) {
        if (!initialized || stopping.get() || startupHeldForStop) return
        val key = DownloadNoticeModel.keyOfTorrent(id)
        if (!hostPauseAll.isImporting(key)) return
        val epoch = shutdownEpoch.get()
        val attempt = NotStarted.held { hostPauseAll.claimImport(key, retry) } ?: return
        ioScope.launch {
            var deferredForCleanup = false
            val result = try {
                admitting {
                    copying.startRows(transferTargets(id)) { prepareStagedImport(c, id, key, attempt, epoch, userRecheck) }
                        ?: cleanupBusy().also { deferredForCleanup = true }
                }
            } catch (e: Exception) {
                Log.w(TAG, "folder import failed", e)
                Json.failure("STORAGE_UNAVAILABLE", "Couldn't read the download folder. Try Recheck again.")
            }
            scope.launch settle@{
                try {
                    if (!initialized || shutdownEpoch.get() != epoch) return@settle
                    if (!isOk(result)) {
                        if (!deferredForCleanup) reportImportFailure(c, id, result)
                        return@settle
                    }
                    admitting {
                        if (!initialized || shutdownEpoch.get() != epoch) return@admitting
                        copying.startRows(transferTargets(id)) {
                            NotStarted.held {
                                val resumeEpoch = pauseAlls.get()
                                when (hostPauseAll.finishImport(key, attempt, resumeEpoch, stopping.get())) {
                                    true -> {
                                        if (pauseAlls.get() != resumeEpoch || stopping.get()) {
                                            if (!hostPauseAll.remember(setOf(key))) reportImportFailure(c, id, importSaveFailure())
                                            return@held
                                        }
                                        val resumed = call { NativeCore.nativeResume(id) }
                                        val accepted = pauseAlls.get() == resumeEpoch && !stopping.get() &&
                                            hostPauseAll.completeResume(key, resumed)
                                        val pauseRaced = pauseAlls.get() != resumeEpoch || stopping.get()
                                        if (pauseRaced || !accepted) {
                                            // A late tap or unreadable reply may have left the torrent running.
                                            val paused = call { NativeCore.nativePause(id) }
                                            val forAll = pauseRaced || pauseAlls.get() != resumeEpoch || stopping.get()
                                            // Membership records this tap's intent. Rust still reports whether the row is paused.
                                            val rememberPause = forAll && (isOk(paused) ||
                                                (nativeReplyMayHaveApplied(resumed) && nativeReplyMayHaveApplied(paused)))
                                            val membershipSaved = !rememberPause || hostPauseAll.rememberStagedBulkPause(key, attempt)
                                            if (!isOk(paused)) {
                                                reportImportFailure(c, id, if (membershipSaved) paused else importSaveFailure(), pauseConfirmed = false)
                                            } else if (!membershipSaved) {
                                                reportImportFailure(c, id, importSaveFailure())
                                            } else if (!forAll) {
                                                val retryAt = attempt.import.resumeAt.takeUnless { isOk(resumed) }
                                                val saved = hostPauseAll.retryCheckedImport(key, attempt, retryAt)
                                                reportImportFailure(c, id, if (!saved || isOk(resumed)) importSaveFailure() else resumed)
                                            }
                                        }
                                    }
                                    null -> reportImportFailure(c, id, importSaveFailure())
                                    false -> Unit
                                }
                            }
                        } ?: run { deferredForCleanup = true }
                    }
                } finally {
                    val stale = !initialized || shutdownEpoch.get() != epoch
                    hostPauseAll.releaseImport(key, attempt, retryNextPoll = stale || deferredForCleanup)
                    if (!deferredForCleanup) pollNow()
                }
            }
        }
    }

    private fun prepareStagedImport(
        c: Context, id: String, key: String, attempt: HostPauseAllState.Attempt, epoch: Long, userRecheck: Boolean,
    ): Map<String, Any?> {
        val ok = mapOf("ok" to true)
        val stopped = Json.failure("NOT_INITIALIZED", "Maglev stopped during the folder import.")
        fun stillCurrent() = initialized && shutdownEpoch.get() == epoch
        if (!stillCurrent()) return stopped
        var step = attempt.import.step
        if (step == HostPauseAllState.Step.COPY) {
            val copied = readTreeFilesIn(c, id, Uri.parse(attempt.import.tree), ::stillCurrent)
            if (!isOk(copied)) return copied
            if (!stillCurrent()) return stopped
            step = if (copied["check"] == true) HostPauseAllState.Step.CHECK else HostPauseAllState.Step.READY
            if (!hostPauseAll.saveImportStep(key, attempt, step)) return importSaveFailure()
        }
        if (step == HostPauseAllState.Step.CHECK || userRecheck) {
            if (!stillCurrent()) return stopped
            val checked = admit { NativeCore.nativeRecheck(id, userRecheck) }
            if (!isOk(checked)) return checked
            if (!stillCurrent()) return stopped
            if (!hostPauseAll.saveImportStep(key, attempt, HostPauseAllState.Step.READY)) return importSaveFailure()
        }
        return ok
    }

    /** Include files published by an interrupted copy in the next check. */
    private fun readTreeFilesIn(
        c: Context, id: String, tree: Uri, stillCurrent: () -> Boolean,
    ): Map<String, Any?> {
        val unavailable = Json.failure("STORAGE_UNAVAILABLE", "Couldn't read the download folder. Try Recheck again.")
        val detail = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(detail)) return detail
        val snap = detail["snapshot"] as? Map<*, *> ?: return unavailable
        if (snap["health"] == "files_foreign") {
            return Json.failure("FILES_MISSING", "Choose a folder for this torrent first.")
        }
        val folder = snap["output_folder"] as? String ?: return unavailable
        if (!StorageManager.isStagingPath(c, folder)) return unavailable
        val files = Json.list(detail["files"])
        if (files.isEmpty()) return Json.failure("METADATA_TIMEOUT", "Maglev needs the torrent's files before it can check the folder.")
        val sortedInto = (snap["sorted_into"] as? String)?.takeIf { it.isNotBlank() }
        val cache = SafStorageManager.SafDocumentCache()
        if (cache.root(c, tree)?.canRead() != true) return unavailable
        var check = false
        for (f in files) {
            if (!stillCurrent()) return Json.failure("NOT_INITIALIZED", "Maglev stopped during the folder import.")
            val rel = f["path"] as? String ?: continue
            if (f["included"] == false) continue
            val dest = File(folder, rel)
            if (dest.isFile) {
                check = true
                continue
            }
            val treeRel = if (sortedInto != null) "$sortedInto/$rel" else rel
            val size = Json.long(f["length"])
            val source = SafStorageManager.findInTree(c, tree, treeRel, cache) ?: continue
            if (!source.isFile || source.length() !in 1..size) continue
            if (!SafStorageManager.readIntoStaging(c, tree, treeRel, dest, size, cache) && !dest.isFile) return unavailable
            check = true
        }
        return mapOf("ok" to true, "check" to check)
    }

    private fun reportImportFailure(c: Context, id: String, failure: Map<String, Any?>, pauseConfirmed: Boolean = true) {
        Log.w(TAG, "folder import needs retry: ${failure["code"]}")
        val message = when {
            !pauseConfirmed -> "Maglev couldn't confirm the pause. Open the torrent to check its status."
            failure["code"] == "FILES_MISSING" -> "Open the torrent to choose where to save its files."
            else -> "Folder import paused. Open the torrent and tap Recheck to try again."
        }
        if (appInForeground) {
            ContextCompat.getMainExecutor(c).execute {
                android.widget.Toast.makeText(c, message, android.widget.Toast.LENGTH_LONG).show()
            }
        } else {
            Notifications.notifyTorrentError(c, id, message)
        }
    }

    private fun needsStagingRecovery(id: String, snapshot: Map<*, *>): Boolean {
        val c = ctx ?: return false
        val folder = snapshot["output_folder"] as? String ?: return false
        val key = DownloadNoticeModel.keyOfTorrent(id)
        return snapshot["paused_by"] == "user" && snapshot["health"] != "files_foreign" &&
            StorageManager.isStagingPath(c, folder) && !hostPauseAll.hasFinishedImport(key)
    }

    /**
     * A staged torrent added by an older version, or whose import record couldn't be saved, has nothing that says its
     * files on the phone were checked. Resume checks them first and then starts it, once: the check leaves a record.
     * Null when that is under way. A torrent whose staged files were freed has nothing to check, so it says so instead.
     */
    private fun checkThenResume(id: String, pauseCount: Long): Map<String, Any?>? {
        val c = ctx ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        freedAtStopRefusal(id)?.let { return it }
        // The check would find nothing where a file held data, and the start after it would download that file again.
        when (stagedDataGone(id)) {
            true -> return Json.failure("FILES_MISSING", "Its files aren't on the phone any more. Tap Recheck to download them again.")
            null -> return Json.failure("FILES_MISSING", "Maglev couldn't confirm the staged files. Try Recheck.")
            false -> Unit
        }
        val key = DownloadNoticeModel.keyOfTorrent(id)
        if (!hostPauseAll.recoverStagingCheck(key, pauseCount)) return importSaveFailure()
        startStagedImport(c, id, retry = true)
        return null
    }

    private fun stagedImportBusy(
        id: String, userRecheck: Boolean = false, recoverUntracked: Boolean = true,
    ): Map<String, Any?>? {
        val key = DownloadNoticeModel.keyOfTorrent(id)
        if (!hostPauseAll.isImporting(key)) {
            if (!recoverUntracked || hostPauseAll.hasFinishedImport(key)) return null
            val snapshot = call { NativeCore.nativeGetDetail(id) }["snapshot"] as? Map<*, *> ?: return null
            if (!needsStagingRecovery(id, snapshot)) return null
            if (!userRecheck) return checkThenResume(id, pauseAlls.get()) ?: mapOf("ok" to true)
            if (!hostPauseAll.recoverStagingCheck(key)) return importSaveFailure()
        }
        ctx?.let { startStagedImport(it, id, retry = true, userRecheck = userRecheck) }
        return Json.failure("UNSUPPORTED", "Maglev is preparing this torrent's files. Try again in a moment.")
    }

    /** The folder is taken by a removal, by a copy, or by a start, which can be checking a link: the words fit all three. */
    private fun cleanupBusy() =
        Json.failure("INVALID_STATE", "Maglev is busy in this folder. Try again in a moment.")

    private fun cleanupFileTarget(file: File): String {
        val c = ctx
        val roots = if (c == null) emptyList() else listOf(c.filesDir, c.cacheDir) +
            c.getExternalFilesDirs(null).filterNotNull()
        return CopyOwners.fileTarget(file, roots)
    }

    private fun copyTargets(folder: String?, tree: String? = null): Set<String> = buildSet {
        if (folder == null) add("*") else add(cleanupFileTarget(File(folder)))
        if (tree != null) {
            val uri = Uri.parse(tree)
            val path = SafStorageManager.treeToPosixPath(uri)
            if (path != null) add(cleanupFileTarget(File(path)))
            else {
                // An opaque provider can expose the same tree through more than one document URI.
                uri.authority?.let { add("opaque:$it") } ?: add("*")
            }
        }
    }

    private fun transferTargets(id: String, download: Boolean = false): Set<String> {
        val links = if (download) Json.list(call { NativeCore.nativeListTorrents() }["downloads"]) else emptyList()
        val link = links.firstOrNull { it["id"] == id }
        val folder = if (download) link?.get("folder") as? String
            else (call { NativeCore.nativeGetDetail(id) }["snapshot"] as? Map<*, *>)?.get("output_folder") as? String
        val c = ctx
        val key = if (download) DL_PREFIX + id else id
        val tree = if (c != null && folder != null && StorageManager.isStagingPath(c, folder)) {
            if (link != null) stagedDownloadTree(c, link, id, folder, links) else StorageManager.deliveryTree(c, key, folder)
        } else null
        return copyTargets(folder, tree) + "row:$key"
    }

    private fun withTorrentStart(id: String, block: () -> Map<String, Any?>): Map<String, Any?> =
        copying.startRows(transferTargets(id), block) ?: cleanupBusy()

    private fun withDownloadStart(id: String, block: () -> Map<String, Any?>): Map<String, Any?> =
        copying.startRows(transferTargets(id, download = true), block) ?: cleanupBusy()

    private fun launchCleanup(cleanup: CopyOwners.Cleanup, onComplete: () -> Unit = {}, block: suspend () -> Unit) {
        ioScope.launch { block() }.invokeOnCompletion {
            try {
                onComplete()
            } finally {
                copying.finishCleanup(cleanup)
                redrawNow()
            }
        }
    }

    private val unconfirmedTorrentProofRetirements = ConcurrentHashMap.newKeySet<String>()

    private fun torrentProofKey(id: String) = "torrent_copy_proof:$id"

    private fun forgetTorrentCopyProofs(c: Context, id: String): Boolean {
        unconfirmedTorrentProofRetirements.add(id)
        return saveTorrentCopyProofs(c, id, emptyMap())
    }

    private fun torrentCopyProofs(c: Context, id: String): Map<TorrentPublicationKey, TorrentPublicationReceipt> {
        if (id in unconfirmedTorrentProofRetirements) return emptyMap()
        return TorrentPublications.decode(prefs(c).getString(torrentProofKey(id), null)).toMap()
    }

    /** Files a removed torrent left in the user's folder because a delete failed. The torrent's own receipts are gone. */
    private const val COPY_DELETES_KEY = "torrent_copy_deletes"
    private val copyDeletesLock = Any()

    private fun owedCopyDeletes(c: Context): List<Pair<TorrentPublicationKey, TorrentPublicationReceipt>> =
        synchronized(copyDeletesLock) { TorrentPublications.decode(prefs(c).getString(COPY_DELETES_KEY, null)) }

    /** False when the change isn't on disk. The previous record is then back in memory too. */
    private fun changeOwedCopyDeletes(
        c: Context, change: (List<Pair<TorrentPublicationKey, TorrentPublicationReceipt>>) -> List<Pair<TorrentPublicationKey, TorrentPublicationReceipt>>,
    ): Boolean = synchronized(copyDeletesLock) {
        val p = prefs(c)
        val before = owedCopyDeletes(c)
        val after = change(before)
        if (after == before) return@synchronized true
        if (p.edit().putString(COPY_DELETES_KEY, after.takeIf { it.isNotEmpty() }?.let(TorrentPublications::encode)).commit()) {
            return@synchronized true
        }
        p.edit().putString(COPY_DELETES_KEY, before.takeIf { it.isNotEmpty() }?.let(TorrentPublications::encode)).commit()
        false
    }

    /** Drops the record of every file in [tried] that is gone. One that is still there keeps its proof for the next try. */
    private fun settleCopyDeletes(c: Context, tree: Uri, tried: Collection<SafStorageManager.TorrentDocumentProof>): Boolean {
        val settled = tried.filterNotTo(HashSet()) { SafStorageManager.removalStillOwed(c, tree, it) }
        if (!changeOwedCopyDeletes(c) { owed -> owed.filterNot { (_, receipt) -> receipt.proof in settled } }) {
            Log.w(TAG, "could not settle the record of removed copies")
        }
        return settled.size == tried.size
    }

    /**
     * Tries again the deletes that failed when their torrent was removed. Runs once after each start, and when a folder is
     * picked, which is how lost access comes back. A folder a copy is using is left for the next time.
     */
    private fun retryCopyDeletes(c: Context) {
        for (tree in owedCopyDeletes(c).mapTo(LinkedHashSet()) { it.first.tree }) {
            val uri = Uri.parse(tree)
            if (!SafStorageManager.hasPersistedPermission(c, uri)) continue
            // Torrents write straight into this folder now, so one that was added again may be using the file with no copy
            // to take its record back. Leaving a file behind is the safe side.
            if (SafStorageManager.treeToPosixPath(uri)?.let { StorageManager.probeWritable(File(it)) } == true) continue
            // Only the picked folder is touched, so downloads on the phone can start meanwhile.
            val staging = StorageManager.stagingDir(c)
            val targets = copyTargets(staging.path, tree) - cleanupFileTarget(staging)
            val lease = copying.reserveCleanup(null, targets) ?: continue
            launchCleanup(lease) {
                // Read under the reservation: a copy that finished just before may have taken a file back.
                val owed = owedCopyDeletes(c).filter { it.first.tree == tree }
                // A torrent that found the file by its bytes uses it now. It keeps the file and takes over the right to delete it.
                val shared = synchronized(selectionLock) { keepSharedCopies(c, "", owed) }
                if (shared.isNotEmpty() && !changeOwedCopyDeletes(c) { it - shared.toSet() }) {
                    Log.w(TAG, "could not settle the record of shared copies")
                }
                val proofs = (owed - shared.toSet()).mapNotNull { it.second.proof }
                for (proof in proofs) SafStorageManager.deleteProvenTorrentDocument(c, uri, proof)
                settleCopyDeletes(c, uri, proofs)
            }
        }
    }

    private fun saveTorrentCopyProofs(
        c: Context, id: String, proofs: Map<TorrentPublicationKey, TorrentPublicationReceipt>,
    ): Boolean {
        val p = prefs(c)
        val key = torrentProofKey(id)
        val previous = p.getString(key, null)
        val json = if (proofs.isEmpty()) null else TorrentPublications.encode(proofs.toList())
        if (previous == json || p.edit().putString(key, json).commit()) {
            unconfirmedTorrentProofRetirements.remove(id)
            return true
        }
        p.edit().putString(key, previous).commit()
        return false
    }

    private fun transferInstanceOf(id: String, download: Boolean): String? {
        val row = if (download) {
            val list = call { NativeCore.nativeListTorrents() }
            Json.list(list["downloads"]).firstOrNull { it["id"] == id }
        } else {
            call { NativeCore.nativeGetDetail(id) }["snapshot"] as? Map<*, *>
        }
        return row?.get("transferInstance") as? String
    }

    private fun staleTransfer() = Json.failure("STALE_TRANSFER", "This transfer changed. Select it again.")

    /** Register before scheduling IO, since retirement can happen before the worker even begins. */
    internal fun removeFromList(
        id: String, deleteFiles: Boolean, transferInstance: String, download: Boolean, onResult: (Map<String, Any?>) -> Unit,
    ) = queueRemoval(id, deleteFiles, transferInstance, download, fromNotice = false, onResult = onResult)

    private fun queueRemoval(
        id: String, deleteFiles: Boolean, transferInstance: String, download: Boolean, fromNotice: Boolean, onResult: (Map<String, Any?>) -> Unit,
    ) {
        if (fromNotice && !initialized) return
        if (transferInstance.isBlank()) {
            onResult(staleTransfer())
            return
        }
        val request = copying.registerRemoval(if (download) DL_PREFIX + id else id)
        val removal = ioScope.async {
            copying.removeWhenAvailable(request) {
                if (download) removeDownload(id, deleteFiles, transferInstance, onlyUnfinished = fromNotice, request = request)
                else deleteTorrent(id, deleteFiles, transferInstance, request, fromNotice)
            }
        }
        // A cancelled dispatch may never enter the queue's finally block.
        removal.invokeOnCompletion { copying.forgetRemoval(request) }
        // The waiter must be able to report even while the IO worker is blocked inside a provider.
        ioScope.launch(Dispatchers.Default) {
            val result = try {
                request.awaitResult(removal) {
                    when {
                        request.nativeRemoved -> removalCleanupUnconfirmed(deleteFiles)
                        request.nativeStarted -> Json.failure("TIMEOUT", "Couldn't confirm removal. Check Transfers before trying again.")
                        else -> cleanupBusy()
                    }
                }
            } catch (t: Throwable) {
                if (request.nativeRemoved) removalCleanupUnconfirmed(deleteFiles)
                else Json.failure("INTERNAL", t.message ?: "Engine call failed")
            }
            onResult(result)
        }
    }

    private fun removalCleanupUnconfirmed(deleteFiles: Boolean) = Json.failure(
        "STORAGE_UNAVAILABLE",
        if (deleteFiles) "Removed from Transfers. Maglev couldn't confirm the file was deleted."
        else "Removed from Transfers. Maglev couldn't confirm cleanup.",
        mapOf("row_removed" to true),
    )

    fun deleteTorrent(id: String, deleteFiles: Boolean, transferInstance: String): Map<String, Any?> =
        deleteTorrent(id, deleteFiles, transferInstance, null)

    private fun deleteTorrent(
        id: String, deleteFiles: Boolean, transferInstance: String, request: RemovalRequest?, fromNotice: Boolean = false,
    ): Map<String, Any?> {
        val key = DownloadNoticeModel.keyOfTorrent(id)
        var staged: Pair<String, List<String>>? = null
        var copies = emptyList<SafStorageManager.TorrentDocumentProof>()
        var copyTree: Uri? = null
        var owed = emptyList<Pair<TorrentPublicationKey, TorrentPublicationReceipt>>()
        var saved: Pair<String, List<String>>? = null
        var savedNames: StorageManager.CopyLocation? = null
        var cleanup: CopyOwners.Cleanup? = null
        var rowRetired = false
        // Before any lock: when a file's change time moved, Rust reads the whole file first.
        if (deleteFiles && request?.canAttempt(id) != false) {
            val prove = { call { NativeCore.nativeProveFiles(id, "null", transferInstance, savedElsewhere(id)) } }
            val proved = request?.proving(prove) ?: prove()
            if (!isOk(proved)) {
                pollNow()
                return proved
            }
        }
        val res = try {
            copying.changeRows {
                if (request != null && !request.canAttempt(id)) return@changeRows cleanupBusy()
                if (!RemovalIdentity.matches(transferInstance, transferInstanceOf(id, download = false))) return@changeRows staleTransfer()
                clearedFirst(key) {
                    if (id in freeingAtStop) {
                        return@clearedFirst Json.failure("INVALID_STATE", "Maglev is freeing the staged files. Try removing it again in a moment.")
                    }
                    if (hostPauseAll.importIsActive(key)) {
                        return@clearedFirst Json.failure("UNSUPPORTED", "Maglev is preparing this torrent's files. Try removing it again in a moment.")
                    }
                    val c = ctx
                    if (!deleteFiles) staged = stagedFilesOf(id)
                    if (c != null) {
                        if (deleteFiles) saved = savedCopies(c, id)
                        val receipts = torrentCopyProofs(c, id)
                        val recordedTree = StorageManager.copiedFilesTree(c, id)
                        if (deleteFiles && recordedTree != null) {
                            copyTree = Uri.parse(recordedTree)
                            copies = SafStorageManager.torrentProofsInTree(receipts, recordedTree, recordedTree).values.distinct()
                            owed = receipts.toList().filter { (slot, receipt) -> slot.tree == recordedTree && receipt.proof != null }
                        }
                        staged?.let {
                            val recorded = StorageManager.copyNames(c, id, it.first)
                            savedNames = StorageManager.CopyLocation(recorded.tree) { rel ->
                                val pending = recorded.tree?.let { tree -> receipts[TorrentPublicationKey(tree, rel)] }
                                if (pending?.unresolved == true) null else recorded.name(rel)
                            }
                        }
                        val providerTree = recordedTree ?: savedNames?.tree
                        val targets = transferTargets(id) + (if (providerTree == null) emptySet()
                            else copyTargets(staged?.first ?: StorageManager.stagingDir(c).path, providerTree)) +
                            copies.mapNotNull { Uri.parse(it.uri).authority?.let { authority -> "opaque:$authority" } }
                        cleanup = copying.reserveRemoval(request, targets, id)
                            ?: return@clearedFirst cleanupBusy()
                        preservePublication(c, id, id)
                    }
                    if (fromNotice && !unfinishedTorrent(id)) {
                        cleanup?.let(copying::cancelCleanup)
                        return@clearedFirst Json.failure("INVALID_STATE", "That torrent is no longer unfinished.")
                    }
                    if (request != null && !request.admit(id)) {
                        cleanup?.let(copying::cancelCleanup)
                        return@clearedFirst cleanupBusy()
                    }
                    val removed = call { NativeCore.nativeDeleteInstance(id, deleteFiles, transferInstance, fromNotice, savedElsewhere(id)) }
                    if (!isOk(removed)) cleanup?.let(copying::cancelCleanup)
                    if (isOk(removed)) copying.retire(id, deleteFiles) {
                        rowRetired = true
                        request?.nativeRemoved = true
                        hostPauseAll.cancelImport(key)
                        synchronized(selectionLock) {
                            selectionVersion.remove(id)
                            if (c != null) {
                                forgetCopyGeneration(c, id)
                                awaitingPublication.remove(id)
                                stagedFreeWitness(c, id, false)
                                StorageManager.clearFreedAtStop(c, id)
                                val shared = keepSharedCopies(c, id, owed)
                                copies = copies - shared.mapNotNull { it.second.proof }.toSet()
                                owed = owed - shared.toSet()
                                saved = saved?.let { (tree, paths) -> tree to paths - neededElsewhere(c, id, tree, paths) }
                                // The torrent's receipts go with it, so the files still to delete are recorded first. A
                                // delete that fails, or that the process doesn't live to make, can then be tried again.
                                if (!changeOwedCopyDeletes(c) { (it + owed).distinct() }) Log.w(TAG, "could not record the copies to delete")
                                forgetTorrentCopyProofs(c, id)
                                StorageManager.clearCopied(c, id)
                            }
                        }
                    }
                    removed
                }
            }
        } catch (t: Throwable) {
            cleanup?.let { if (rowRetired) copying.finishCleanup(it) else copying.cancelCleanup(it) }
            throw t
        }
        var cleanupConfirmed = res["files_unconfirmed"] != true
        if (isOk(res)) {
            val c = ctx
            val toDelete = copies
            val recordedTree = copyTree
            val stagedFiles = staged
            val copy = savedNames
            val left = saved
            fun cleanCopies(): Boolean {
                if (c == null) return true
                var settled = true
                if (recordedTree != null) {
                    for (proof in toDelete) SafStorageManager.deleteProvenTorrentDocument(c, recordedTree, proof)
                    settled = settleCopyDeletes(c, recordedTree, toDelete)
                }
                val remaining = left?.let { (tree, paths) -> reportFilesLeft(c, tree, paths) } ?: 0
                if (stagedFiles != null && copy != null) {
                    freeStagedAsync(c, stagedFiles.first, stagedFiles.second, copy)
                }
                return settled && remaining == 0
            }
            cleanup?.let { lease ->
                try {
                    val copiesSettled = cleanCopies()
                    // A copy still publishing at retirement can leave a final document we could not examine.
                    cleanupConfirmed = cleanupConfirmed && copiesSettled && (!deleteFiles || lease.work == null)
                } finally {
                    copying.finishCleanup(lease)
                    redrawNow()
                }
            }
            dropFinishedNotice(DownloadNoticeModel.keyOfTorrent(id), id)
            forgetCopyFailure(id)
            dropPausedByAll(DownloadNoticeModel.keyOfTorrent(id))
        }
        pollNow()
        return if (cleanupConfirmed) res else removalCleanupUnconfirmed(deleteFiles)
    }

    /** A notice waited for another folder operation. Read the current row before acting on its old Cancel. */
    private fun unfinishedTorrent(id: String): Boolean {
        val detail = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(detail)) return false
        val snapshot = Json.list(listOf(detail["snapshot"])).singleOrNull() ?: return false
        if (snapshot["finished"] != false) return false
        return DownloadNoticeModel.items(listOf(snapshot), emptyList(), emptyList()).any {
            !it.errored && !it.finished && it.phase != DownloadNoticeModel.Phase.SEEDING
        }
    }

    private fun unfinishedDownload(id: String): Boolean {
        val list = call { NativeCore.nativeListTorrents() }
        if (!isOk(list)) return false
        val download = Json.list(list["downloads"]).firstOrNull { it["id"] == id } ?: return false
        // Rust checks again atomically with the remove. The notice also excludes rows waiting on a new link or recovery.
        return DownloadNoticeModel.items(emptyList(), listOf(download), emptyList()).any { !it.errored }
    }

    /**
     * The picked folder and the paths in it that hold this torrent's files, saved by this version or an earlier one. Only
     * for saying what a removal left behind: most of what an older version saved can't be shown to be Maglev's, so it is
     * never deleted, and leaving it without a word would read as deleted.
     */
    private fun savedCopies(c: Context, id: String): Pair<String, List<String>>? {
        val detail = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(detail)) return null
        val folder = (detail["snapshot"] as? Map<*, *>)?.get("output_folder") as? String ?: return null
        if (!StorageManager.isStagingPath(c, folder) && detail["keeps_files"] != true) return null
        val names = StorageManager.copyNames(c, id, folder)
        val tree = StorageManager.copiedFilesTree(c, id) ?: names.tree?.takeIf { StorageManager.wasCopiedIn(c, id, it) } ?: return null
        val paths = StorageManager.copiedFiles(c, id)?.values?.toList()
            ?: Json.list(detail["files"]).filter { it["included"] != false }.mapNotNull { f -> (f["path"] as? String)?.let(names.name) }
        return tree to paths.distinct()
    }

    /**
     * Two torrents with the same file at the same path share one saved copy: the second finds the bytes there and saves
     * nothing. Removing the first must leave that copy, and the right to delete it moves to the torrent that still uses
     * it. A file that another torrent or a link download uses in place stays too; the engine deletes that one with its
     * owner. Returns the entries of [owed] that stay. Runs under the cleanup reservation, so no copy into the folder is running.
     */
    private fun keepSharedCopies(
        c: Context, id: String, owed: List<Pair<TorrentPublicationKey, TorrentPublicationReceipt>>,
    ): List<Pair<TorrentPublicationKey, TorrentPublicationReceipt>> {
        val tree = owed.firstOrNull()?.first?.tree ?: return emptyList()
        val users = copyUsers(c, id, tree, owed.map { it.second.path })
        val inPlace = usedInPlace(id, tree, owed.map { it.second.path })
        return owed.filter { (_, receipt) ->
            val use = users[receipt.path]?.first() ?: return@filter receipt.path in inPlace
            val theirs = torrentCopyProofs(c, use.id)
            val key = TorrentPublicationKey(use.tree, use.rel)
            if (theirs[key]?.proof == null && theirs[key]?.attempt == null &&
                !saveTorrentCopyProofs(c, use.id, theirs + (key to receipt.copy(path = use.path)))
            ) Log.w(TAG, "a shared copy stays without a record of who may delete it")
            true
        }
    }

    /** [StorageManager.copyUsers] without records that outlived their torrent. A row the engine can't tell about still counts. */
    private fun copyUsers(c: Context, id: String, tree: String, paths: Collection<String>): Map<String, List<StorageManager.CopyUser>> {
        val users = StorageManager.copyUsers(c, id, tree, paths)
        val gone = users.values.flatten().mapTo(HashSet()) { it.id }
            .filterTo(HashSet()) { call { NativeCore.nativeGetDetail(it) }["code"] == "NOT_FOUND" }
        return users.mapValues { (_, list) -> list.filter { it.id !in gone } }.filterValues { it.isNotEmpty() }
    }

    /** The paths in [tree] that a download of the engine other than [id] uses where they are. All of them when it can't say. */
    private fun usedInPlace(id: String, tree: String, paths: Collection<String>): Set<String> {
        val root = SafStorageManager.treeToPosixPath(Uri.parse(tree))?.trimEnd('/') ?: return emptySet()
        val used = filesInUse(id, paths.map { "$root/$it" }, "{}") ?: return paths.toSet()
        return paths.filterTo(HashSet()) { "$root/$it" in used }
    }

    /** Files another download needs, or null if ownership could not be checked. */
    private fun filesInUse(id: String, files: List<String>, saved: String): Set<String>? {
        if (files.isEmpty()) return emptySet()
        val answer = call { NativeCore.nativeFilesInUse(id, Json.toJson(files), saved) }
        if (!isOk(answer)) return null
        val used = answer["in_use"] as? List<*> ?: return null
        val requested = files.toSet()
        if (used.any { it !is String || it !in requested }) return null
        return used.filterIsInstance<String>().toSet()
    }

    private fun neededElsewhere(c: Context, id: String, tree: String, paths: Collection<String>): Set<String> =
        copyUsers(c, id, tree, paths).keys + usedInPlace(id, tree, paths)

    /** What the other downloads have saved in picked folders. The engine asks before it deletes or moves a file by its path. */
    private fun savedElsewhere(id: String): String = ctx?.let { StorageManager.savedElsewhere(it, id, DL_PREFIX) } ?: "{}"

    /** Tells the app how many files a removal left in the picked folder, and which folder that is. */
    private fun reportFilesLeft(c: Context, tree: String, paths: List<String>): Int {
        if (paths.isEmpty()) return 0
        val uri = Uri.parse(tree)
        val count = SafStorageManager.filesStillIn(c, uri, paths)
        if (count > 0) emit("onFilesLeft", mapOf("count" to count, "folder" to SafStorageManager.displayName(c, uri)))
        return count
    }

    /** (outputFolder, relPaths) when [id] writes into the staging folder and a custom folder is set, else null. */
    private fun stagedFilesOf(id: String): Pair<String, List<String>>? {
        val c = ctx ?: return null
        if (!StorageManager.hasPicks(c) && StorageManager.customUri(c) == null && !StorageManager.wasCopied(c, id)) return null
        val detail = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(detail)) return null
        val folder = (detail["snapshot"] as? Map<*, *>)?.get("output_folder") as? String ?: return null
        if (!StorageManager.isStagingPath(c, folder)) return null
        val rels = Json.list(detail["files"]).mapNotNull { it["path"] as? String }
        return if (rels.isEmpty()) null else folder to rels
    }

    /** Frees the staged files whose copy in the user's folder matches by size. Runs off the control thread. */
    private fun freeStagedAsync(c: Context, folder: String, rels: List<String>, copy: StorageManager.CopyLocation) {
        try {
            val freed = StorageManager.freeStagedFiles(c, folder, rels, copy)
            if (freed > 0) Log.i(TAG, "freed $freed bytes of staged files")
        } catch (t: Throwable) {
            Log.w(TAG, "could not free staged files", t)
        }
    }

    /** Staged torrents that hit their seed limit have their staged copy freed once. */
    private val stagedFreeWitnessLock = Any()
    private val stagedFreeWitnessKey = "seed_cleanup_may_have_freed_files"

    private fun stagedFreeWitness(c: Context, id: String, set: Boolean): Boolean = synchronized(stagedFreeWitnessLock) {
        val p = prefs(c)
        val ids = p.getStringSet(stagedFreeWitnessKey, emptySet()).orEmpty()
        if ((id in ids) == set) return true
        val next = if (set) ids + id else ids - id
        if (p.edit().putStringSet(stagedFreeWitnessKey, next).commit()) return true
        p.edit().putStringSet(stagedFreeWitnessKey, ids).commit()
        false
    }

    private fun freeStagedAtSeedLimit(torrents: List<Map<String, Any?>>, copyPoll: Any) {
        val c = ctx ?: return
        for (t in torrents) {
            if (t["paused_by"] != "seed_limit") continue
            // A seed-limit stop with a file ticked since is about to download again: its staged files are still needed.
            if (t["state"] != "COMPLETED") continue
            val id = t["id"] as? String ?: continue
            val folder = t["output_folder"] as? String ?: continue
            val treeStr = StorageManager.deliveryTree(c, id, folder) ?: continue
            if (!StorageManager.isStagingPath(c, folder)) continue
            // Reopening and freeing must not both win on the same poll snapshot.
            val targets = copyTargets(folder, treeStr) + "row:$id"
            val reserved = copying.changeRows {
                if (copyPoll !== copying.snapshot() || id in copying || id in awaitingPublication ||
                    stagedNews?.settled?.contains(id) != true) return@changeRows null
                synchronized(selectionLock) {
                    if (!StorageManager.isCopied(c, id, folder, treeStr) || id in seedLimitFreed) return@changeRows null
                    if (torrentCopyProofs(c, id).any { (slot, receipt) -> slot.tree == treeStr && receipt.unresolved }) {
                        return@changeRows null
                    }
                    val lease = copying.reserveCleanup(copyPoll, targets) ?: return@changeRows null
                    seedLimitFreed.add(id)
                    freeingAtStop.add(id)
                    lease
                }
            } ?: continue
            val previouslyFreed = StorageManager.freedAtStop(c, id) ||
                id in prefs(c).getStringSet(stagedFreeWitnessKey, emptySet()).orEmpty()
            var freed = 0L
            var uncertain = false
            var attempted = false
            launchCleanup(reserved, onComplete = {
                if (!attempted) seedLimitFreed.remove(id)
                if (canClearStagedFreeWitness(freed, uncertain, previouslyFreed)) {
                    stagedFreeWitness(c, id, false)
                    StorageManager.clearFreedAtStop(c, id)
                }
                freeingAtStop.remove(id)
            }) {
                if (!stagedFreeWitness(c, id, true)) return@launchCleanup
                attempted = true
                StorageManager.markFreedAtStop(c, id)
                try {
                    val detail = call { NativeCore.nativeGetDetail(id) }
                    if (!isOk(detail)) { seedLimitFreed.remove(id); return@launchCleanup }
                    val rels = Json.list(detail["files"]).mapNotNull { it["path"] as? String }
                    freed = StorageManager.freeStagedFiles(c, folder, rels, StorageManager.copyNames(c, id, folder))
                } catch (e: Throwable) {
                    uncertain = true
                    Log.w(TAG, "could not free staged files at the seed limit", e)
                }
            }
        }
    }

    /** [proofs] is empty for files an earlier version saved, which nothing proves to be Maglev's. */
    private data class MoveOnPlan(val saved: String, val proofs: List<SafStorageManager.TorrentDocumentProof>) {
        val unproven get() = proofs.isEmpty()
    }

    /** One saved copy is read at a time: it can be many gigabytes. */
    private val movingOn = java.util.concurrent.atomic.AtomicBoolean(false)
    /** When a torrent is looked at again, in [SystemClock.elapsedRealtime]. */
    private val moveOnWait = ConcurrentHashMap<String, Long>()
    @Volatile private var lastMoveOnAttempt: String? = null
    /** No torrent is looked at before this: the storage rests between two long reads. */
    @Volatile private var moveOnRest = 0L
    private const val MOVE_ON_AGAIN_MS = 60_000L
    private const val MOVE_ON_REFUSED_MS = 600_000L

    /**
     * A finished torrent in app storage whose files are saved in a folder Maglev can write to goes on sharing from there,
     * and its first copy is freed. The engine reads every piece of the saved files back before it changes anything.
     */
    private fun moveOnStaged(torrents: List<Map<String, Any?>>, copyPoll: Any) {
        val c = ctx ?: return
        if (movingOn.get() || moveOnRest > SystemClock.elapsedRealtime()) return
        val held = pausedByAll()
        for (t in moveOnOrder(torrents, lastMoveOnAttempt)) {
            if (!isFinished(t) || t["error"] is Map<*, *> || !(t["health"] as? String).isNullOrEmpty()) continue
            // A torrent stopped at its seed limit is freed by [freeStagedAtSeedLimit], and moving it would let it share again.
            if ((t["paused_by"] as? String ?: "user") != "user" || t["state"] == "MOVING") continue
            val id = t["id"] as? String ?: continue
            // Pause all means no work now. A torrent paused on its own still gets its space back.
            if (DownloadNoticeModel.keyOfTorrent(id) in held) continue
            val folder = t["output_folder"] as? String ?: continue
            if (!StorageManager.isStagingPath(c, folder) || (moveOnWait[id] ?: 0L) > SystemClock.elapsedRealtime()) continue
            val tree = StorageManager.deliveryTree(c, id, folder) ?: continue
            if (!copying.changeRows { copyPoll === copying.snapshot() && mayMoveOn(c, id, folder, tree) }) continue
            if (!movingOn.compareAndSet(false, true)) return
            lastMoveOnAttempt = id
            moveOnWait[id] = SystemClock.elapsedRealtime() + MOVE_ON_AGAIN_MS
            ioScope.launch {
                try {
                    moveOn(c, id, folder, tree)
                } finally {
                    moveOnRest = SystemClock.elapsedRealtime() + MOVE_ON_AGAIN_MS
                    movingOn.set(false)
                }
            }
            return
        }
    }

    private fun mayMoveOn(c: Context, id: String, folder: String, tree: String): Boolean {
        if (id in copying || id in awaitingPublication || stagedNews?.settled?.contains(id) != true) return false
        return synchronized(selectionLock) { id !in freeingAtStop && StorageManager.isCopied(c, id, folder, tree) }
    }

    /**
     * Where the saved files are, with the torrent's own names, when no other torrent uses one. Either all of them are proven
     * to be made by Maglev and unchanged since, or an earlier version saved them all and kept no proofs. The engine then
     * looks at their dates, and only ever reads them. A file this version found there already is the person's: it stays out.
     */
    private fun moveOnPlan(c: Context, id: String, tree: String): MoveOnPlan? {
        val root = SafStorageManager.treeToPosixPath(Uri.parse(tree)) ?: return null
        val detail = call { NativeCore.nativeGetDetail(id) }
        val files = if (isOk(detail)) Json.list(detail["files"]) else emptyList()
        val rels = files.mapNotNull { f -> (f["path"] as? String)?.takeIf { f["included"] != false } }
        if (rels.isEmpty() || rels.size != files.size) return null
        val written = StorageManager.copiedFilesIn(c, id, tree) ?: return null
        val below = StorageManager.savedFolder(rels, written) ?: return null
        val receipts = torrentCopyProofs(c, id)
        val unproven = receipts.isEmpty() && id !in unconfirmedTorrentProofRetirements
        val proofs = if (unproven) emptyList() else rels.map { rel ->
            receipts[TorrentPublicationKey(tree, rel)]?.takeIf { it.path == written[rel] }?.proof ?: return null
        }
        val saved = if (below.isEmpty()) File(root) else File(root, below)
        if (!saved.isDirectory || !StorageManager.probeNow(saved)) return null
        if (copyUsers(c, id, tree, rels.mapNotNull { written[it] }).isNotEmpty()) return null
        return if (proofs.all { SafStorageManager.metadataHolds(c, it) }) MoveOnPlan(saved.path, proofs) else null
    }

    private fun moveOn(c: Context, id: String, folder: String, tree: String) {
        fun again(ms: Long) { moveOnWait[id] = SystemClock.elapsedRealtime() + ms }
        val plan = moveOnPlan(c, id, tree) ?: return again(MOVE_ON_REFUSED_MS)
        // Nothing is held while it reads. What it saw is checked again before anything changes.
        val read = call { NativeCore.nativeCheckSaved(id, plan.saved, plan.unproven) }
        if (read["result"] != "whole") return again(if (read["result"] == "differs") MOVE_ON_REFUSED_MS else MOVE_ON_AGAIN_MS)
        // A full hash may take minutes. Keep the reservation short and recheck file identity inside it.
        if (!plan.proofs.all { SafStorageManager.proofHolds(c, it) }) return again(MOVE_ON_REFUSED_MS)
        val lease = copying.changeRows {
            if (mayMoveOn(c, id, folder, tree)) copying.reserveCleanup(null, copyTargets(folder, tree) + "row:$id") else null
        } ?: return again(MOVE_ON_AGAIN_MS)
        try {
            if (moveOnPlan(c, id, tree) != plan) return again(MOVE_ON_REFUSED_MS)
            val moved = call { NativeCore.nativeShareFromSaved(id, plan.saved, plan.unproven) }
            again(if (isOk(moved)) MOVE_ON_AGAIN_MS else MOVE_ON_REFUSED_MS)
            Log.i(TAG, "moving on to the saved copy: ${moved["result"] ?: moved["code"]}")
        } finally {
            copying.finishCleanup(lease)
            redrawNow()
        }
    }

    fun pieceBitfield(id: String): List<Int> {
        if (!NativeCore.loaded) return emptyList()
        return try {
            val buf = bitfieldBuffer
            buf.clear()
            val n = NativeCore.nativeGetPieceBitfield(id, buf)
            (0 until n.coerceIn(0, 256)).map { buf.get(it).toInt() and 0xFF }
        } catch (t: Throwable) {
            emptyList()
        }
    }

    // endregion

    // region file priorities and removing files

    // Serialize selection changes with the snapshot and receipt only, never provider I/O.
    private val selectionLock = Any()
    private val selectionVersion = HashMap<String, Any>()

    /** [priorities] is a list of {index, priority}. Rust validates indices and the empty include set. */
    fun setFilePriorities(id: String, priorities: List<Map<String, Any?>>): Map<String, Any?> {
        val json = Json.toJson(priorities.map { linkedMapOf("index" to it["index"], "priority" to it["priority"]) })
        return changeSelection(id, priorities) { NativeCore.nativeSetFilePriorities(id, json) }
    }

    fun setIncludedFiles(id: String, indices: List<Int>): Map<String, Any?> =
        changeSelection(id, emptyList(), indices.toSet()) { NativeCore.nativeSetIncludedFiles(id, Json.toJson(indices)) }

    /** Both bridge calls can reconnect peers. Retire the old receipt before either call. */
    private fun changeSelection(
        id: String, priorities: List<Map<String, Any?>>, included: Set<Int>? = null, update: () -> String,
    ): Map<String, Any?> {
        val res = admitting {
            withTorrentStart(id) {
                synchronized(selectionLock) {
                    val c = ctx ?: return@withTorrentStart Json.failure("ENGINE_UNAVAILABLE", "The downloader hasn't started.")
                    val detail = call { NativeCore.nativeGetDetail(id) }
                    if (!isOk(detail)) return@withTorrentStart detail
                    val folder = (detail["snapshot"] as? Map<*, *>)?.get("output_folder") as? String
                    val files = Json.list(detail["files"])
                    var original: String? = null
                    var failure: Map<String, Any?>? = null
                    if (folder != null && StorageManager.isStagingPath(c, folder) &&
                        StorageManager.expandsSelection(files, priorities, included)
                    ) {
                        original = StorageManager.publishedTree(c, id, folder)?.let { folder }
                        if (freeingAtStop.contains(id) || !StorageManager.reopenPublication(c, id, folder)) {
                            return@withTorrentStart Json.failure("INTERNAL", "Couldn't change the file selection. Try again.")
                        }
                        selectionVersion.remove(id)
                        // Retire the old receipt in admission before Rust can finish the new selection.
                        failure = refreshTargetSpace().takeUnless { isOk(it) }
                    }
                    val result = failure ?: call(update)
                    if (original != null && (failure != null || result["code"] == "DISK_FULL" || result["code"] == "INVALID_SOURCE" || result["code"] == "NOT_FOUND")) {
                        if (!StorageManager.restorePublication(c, id, original)) {
                            return@withTorrentStart Json.failure("INTERNAL", "Couldn't restore the saved selection. Try again.")
                        }
                        setTargetFree(null)
                    }
                    if (isOk(result) && StorageManager.selectionShrinks(files, priorities, included)) {
                        selectionVersion.remove(id)
                        if (copyGaveUp.containsKey(id) || StorageManager.copyTooBigTree(c, id) != null) {
                            forgetCopyFailure(id)
                            Notifications.cancel(c, Notifications.copyFailedId(id))
                            setTargetFree(null)
                        }
                    }
                    result
                }
            }
        }
        pollNow()
        return res
    }

    /**
     * Removes the data of the files selected on [transferInstance]. Rust stops downloading them, deletes
     * them from the output folder and drops the have bits. The result carries `freed_bytes` (`freedBytes` in JS).
     * For a staging torrent that was already copied into the user's SAF folder, the copy is deleted here,
     * through the same layer that wrote it.
     */
    fun removeFiles(id: String, files: List<Map<String, Any?>>, transferInstance: String): Map<String, Any?> {
        if (transferInstance.isBlank()) return staleTransfer()
        // Before the folder and the poll are held: when a file's change time moved, Rust reads the whole file first.
        val proved = call { NativeCore.nativeProveFiles(id, Json.toJson(files), transferInstance, savedElsewhere(id)) }
        if (!isOk(proved)) return proved
        val cleanup = copying.reserveCleanup(null, transferTargets(id)) ?: return cleanupBusy()
        return try {
            removeFilesOwned(id, files, transferInstance)
        } finally {
            copying.finishCleanup(cleanup)
            redrawNow()
        }
    }

    private fun removeFilesOwned(
        id: String, files: List<Map<String, Any?>>, transferInstance: String,
    ): Map<String, Any?> {
        // The same monitor covers beginPoll, collection and registration. A fresh poll
        // cannot re-acquire the old completion between native removal and notice retirement.
        val (located, res) = admitting {
            synchronized(pollLock) {
                synchronized(selectionLock) {
                    val before = call { NativeCore.nativeGetDetail(id) }
                    if (!isOk(before)) return@admitting before to before
                    val instance = (before["snapshot"] as? Map<*, *>)?.get("transferInstance") as? String
                    if (!RemovalIdentity.matches(transferInstance, instance)) return@admitting before to staleTransfer()
                    val result = call { NativeCore.nativeRemoveFiles(id, Json.toJson(files), transferInstance, savedElsewhere(id)) }
                    if (isOk(result)) {
                        val indices = files.mapNotNull { (it["index"] as? Number)?.toInt() }.toSet()
                        selectionVersion.remove(id)
                        dropFinishedNotice(DownloadNoticeModel.keyOfTorrent(id), id)
                        // Re-fetching boundary pieces after removal is not a new download.
                        synchronized(prevFinished) {
                            if (prevFinished[id] == true) quietCompletion[id] = SystemClock.elapsedRealtime()
                        }
                        if (StorageManager.removedLargest(Json.list(before["files"]), indices) &&
                            (copyGaveUp.containsKey(id) || ctx?.let { StorageManager.copyTooBigTree(it, id) } != null)
                        ) {
                            forgetCopyFailure(id)
                            setTargetFree(null)
                        }
                    }
                    before to result
                }
            }
        }
        if (!isOk(located)) return located
        val snap = located["snapshot"] as? Map<*, *>
        val folder = snap?.get("output_folder") as? String
        val rels = files.mapNotNull { it["path"] as? String }
        val c = ctx
        if (isOk(res) && c != null && folder != null && StorageManager.isStagingPath(c, folder)) {
            val tree = StorageManager.deliveryTree(c, id, folder)
            if (tree != null && StorageManager.copiedFilesTree(c, id) == tree) {
                val receipts = torrentCopyProofs(c, id)
                val shared = keepSharedCopies(c, id, receipts.toList().filter { (slot, receipt) ->
                    slot.tree == tree && slot.relativePath in rels && receipt.proof != null
                }).map { it.first }.toSet()
                val selected = SafStorageManager.torrentProofsInTree(receipts, tree, tree)
                    .filterKeys { it.relativePath in rels } - shared
                val paths = StorageManager.copiedFilesIn(c, id, tree).orEmpty().filterKeys { it in rels }.values
                    .let { it - neededElsewhere(c, id, tree, it) }
                val treeUri = Uri.parse(tree)
                for (proof in selected.values) SafStorageManager.deleteProvenTorrentDocument(c, treeUri, proof)
                // A file that is still there keeps its proof, so removing the torrent with its files can still delete it.
                val settled = selected.filterValues { !SafStorageManager.removalStillOwed(c, treeUri, it) }
                if (settled.isNotEmpty() || shared.isNotEmpty()) saveTorrentCopyProofs(c, id, receipts - settled.keys - shared)
                StorageManager.forgetCopiedFiles(c, id, rels)
                reportFilesLeft(c, tree, paths)
            }
            emitStorageStatus()
        } else if (isOk(res) && c != null && located["keeps_files"] == true) {
            savedCopies(c, id)?.let { (tree, _) ->
                val names = StorageManager.copiedFilesIn(c, id, tree).orEmpty()
                reportFilesLeft(c, tree, rels.map { names[it] ?: it })
            }
        }
        pollNow()
        return res
    }

    /** The result carries `retry_after_secs` (camelized to retryAfterSecs by the module) when rate limited. */
    fun reannounce(id: String): Map<String, Any?> = admit { NativeCore.nativeReannounce(id) }

    /**
     * Free space of the directory Rust writes into (default, direct SAF path or staging).
     * In staging mode, `targetFreeBytes` is the SAF target volume when the tree resolves to a readable path, else null.
     * With [folder], the volume of a folder picked for one download, which can be another one (an SD card).
     */
    fun freeSpace(folder: String? = null): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val picked = folder?.takeIf { StorageManager.pickedKey(c, it) != null }
        if (folder != null && picked == null) {
            val own = statOf(File(folder)) ?: return Json.failure("INTERNAL", "Could not read free space")
            val direct = linkedMapOf<String, Any?>("ok" to true, "path" to folder, "freeBytes" to own.first, "totalBytes" to own.second, "mode" to "direct", "fatCard" to fatCardAt(folder))
            // Work staged for the chosen folder still has to be copied there, which may be this very folder's drive.
            val active = StorageManager.activeTarget(c)
            if (active.mode == "staging") {
                direct["stagingRoot"] = active.path
                direct["targetPath"] = active.treeUri?.let { SafStorageManager.treeToPosixPath(android.net.Uri.parse(it)) }
            }
            return direct
        }
        val t = if (picked == null) StorageManager.activeTarget(c) else
            com.maglev.engine.storage.DownloadTarget(picked, false, StorageManager.copyTree(c, picked), "staging")
        val own = statOf(File(t.path)) ?: return Json.failure("INTERNAL", "Could not read free space")
        val m = linkedMapOf<String, Any?>(
            "ok" to true,
            "path" to t.path,
            "freeBytes" to own.first,
            "totalBytes" to own.second,
            "mode" to t.mode,
        )
        if (t.mode == "staging") {
            m["treeUri"] = t.treeUri
            val tree = t.treeUri?.let { SafStorageManager.treeToPosixPath(android.net.Uri.parse(it)) }
            m["targetFreeBytes"] = tree?.let { statOf(File(it))?.first }
            m["stagingRoot"] = StorageManager.stagingDir(c).absolutePath
            m["targetPath"] = tree
        }
        // Where the files end up: the chosen folder when staged, else the folder written to.
        m["fatCard"] = fatCardAt(if (t.mode == "staging") m["targetPath"] as? String else t.path)
        return m
    }

    /** Whether [path] is on a FAT32 card ([Admission.cardIsFat]); false when the mount table can't be read. */
    private fun fatCardAt(path: String?): Boolean = path != null && try {
        Admission.cardIsFat(path, File("/proc/self/mounts").readText())
    } catch (_: Exception) {
        false
    }

    /**
     * Whether a download can be written into [path]. A folder that is not there yet counts by the nearest folder above
     * it, because the engine makes the folder at its first write. Makes no folder itself, so looking at a saved folder
     * never brings back one the person deleted. [StorageManager.probeNow] answers for a folder that exists: never from
     * the cache, because the person may have just put the folder or its access back.
     */
    fun folderWritable(path: String): Map<String, Any?> {
        val c = requireCtx()
        if (c != null && !StorageManager.pickedWritable(c, path)) return linkedMapOf("ok" to true, "writable" to false)
        var dir: File? = File(path)
        while (dir != null && !dir.exists()) dir = dir.parentFile
        val writable = dir != null && dir.isDirectory && StorageManager.probeNow(dir)
        return linkedMapOf("ok" to true, "writable" to writable)
    }

    /** (available, total) bytes for the nearest existing directory at or above [dir], or null. */
    private fun statOf(dir: File): Pair<Long, Long>? {
        var d: File? = dir
        while (d != null && !d.exists()) d = d.parentFile
        if (d == null) return null
        return try {
            val st = StatFs(d.absolutePath)
            st.availableBytes to st.totalBytes
        } catch (e: Exception) {
            Log.w(TAG, "StatFs failed for ${d.path}: ${e.message}")
            null
        }
    }

    // endregion

    // region governance

    /** Low-storage reserve (play-and-storage 2): pauses or resumes unfinished transfers with `paused_by: storage_full`. */
    fun setStorageReserveBlocked(blocked: Boolean) {
        storageReserveBlocked = blocked
        // Serialize reserve changes with retries so an older pass cannot overwrite this verdict.
        evaluateGovernance(force = false)
    }

    /** Null means this is not a pick. An unavailable pick (-2) must never inherit the default. */
    fun pickedTargetFree(id: String, folder: String): Long? {
        val c = ctx ?: return null
        StorageManager.reopenedTree(c, id, folder)?.let { return StorageManager.pickedFree(c, it) ?: -2L }
        if (StorageManager.pickedKey(c, folder) == null) return StorageManager.stagedTargetFree(c, folder)
        return StorageManager.copyTree(c, folder)?.let { StorageManager.pickedFree(c, it) } ?: -2L
    }

    private val targetSpaceLock = Any()

    /** Publish default and picked capacity in measurement order for the guard, selection, resume and retry. */
    fun refreshTargetSpace(): Map<String, Any?> = refreshTargetSpace(capacityAdmission())

    private fun capacityAdmission(): () -> Boolean {
        val inputs = confirmedReleaseInputs
        return { releaseInputsCurrent(inputs) }
    }

    private fun refreshTargetSpace(canPublish: () -> Boolean): Map<String, Any?> = synchronized(targetSpaceLock) {
        val fs = freeSpace()
        val sent = setTargetFree(StorageGuard.targetFreeUpdate(fs), canPublish)
        // A failed stat is scoped to the default. Preserve the JNI result for the
        // bridge, including NOT_INITIALIZED if shutdown raced the measurement.
        if (isOk(sent) && isOk(fs)) fs else sent
    }

    /** Null is reserved for receipt and pick updates that did not measure the default. */
    private fun setTargetFree(bytes: Long?, canPublish: () -> Boolean = capacityAdmission()): Map<String, Any?> {
        if (!initialized) return Json.failure("NOT_INITIALIZED", "The engine is not running")
        val c = ctx ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        synchronized(targetSpaceLock) {
            val pickedJson = Json.toJson(StorageManager.pickedSpaces(c))
            // Publishing the snapshot can wake storage-held downloads. Check after both measurements.
            if (!initialized) return Json.failure("NOT_INITIALIZED", "The engine is not running")
            return canPublish.admitIfReady { NativeCore.nativeSetTargetFree(bytes ?: -3L, pickedJson) }
                ?: if (!initialized) Json.failure("NOT_INITIALIZED", "The engine is not running") else rulesChanged()
        }
    }

    /**
     * Tells the engine which link downloads have an automatic retry scheduled ([AutoRetry]), replacing the last list.
     * False when the engine isn't up, so the caller sends it again later.
     */
    fun setRetrying(ids: Collection<String>): Boolean {
        if (!initialized) return false
        return isOk(call { NativeCore.nativeSetRetrying(org.json.JSONArray(ids).toString()) })
    }

    /** Kept so an engine restart or a forced governance pass sends the current state again. */
    @Volatile private var storageReserveBlocked = false

    fun setGovernance(g: Governance): Map<String, Any?> {
        governance = g
        val c = ctx
        if (c != null) {
            saveGovernance(c, g)
            boost?.setPrefs(g.boost)
            FeedScheduler.apply(c) // the Wi-Fi-only setting changes the work constraint
        }
        if (initialized && c != null) startGovernanceWatchers(c)
        evaluateGovernance(force = false)
        return linkedMapOf("ok" to true)
    }

    /**
     * A validated network was gained, so peers and trackers are asked again. Rust refuses a
     * torrent that announced less than 60 s ago and one that is not running, so errors are ignored.
     */
    private fun reannounceLiveTorrents() {
        if (!initialized) return
        val list = call { NativeCore.nativeListTorrents() }
        if (!isOk(list)) return
        for (t in Json.list(list["torrents"])) {
            val state = t["state"] as? String
            if (state != "DOWNLOADING" && state != "SEEDING") continue
            val id = t["id"] as? String ?: continue
            admit { NativeCore.nativeReannounce(id) }
        }
    }

    /** What the Boost setting shows and does: see [BoostController.status]. */
    fun boostStatus(): Map<String, Any?> {
        val b = boost
        if (b != null) return b.status()
        val p = governance.boost
        return linkedMapOf(
            "state" to if (p.enabled) "idle" else "off",
            "downloading" to false,
            "mobileBps" to 0.0,
            "usedBytes" to 0.0,
            "limitBytes" to p.limitBytes.toDouble(),
            "period" to p.period,
            "mobileConnections" to 0.0,
            "hotTempC" to null,
        )
    }

    /** Stop boost, from the notification or the app. */
    fun boostStop(): Map<String, Any?> {
        val b = boost ?: return Json.failure("ENGINE_UNAVAILABLE", "Boost is not running")
        b.stop()
        pollNow()
        return linkedMapOf("ok" to true)
    }

    fun resetBoostCount(): Map<String, Any?> {
        val b = boost ?: return Json.failure("ENGINE_UNAVAILABLE", "Boost is not running")
        return b.resetCount()
    }

    private fun startGovernanceWatchers(c: Context) {
        if (net == null) {
            net = NetworkGovernanceManager(
                c,
                onChanged = { scope.launch { evaluateGovernance(false) } },
                onGained = { scope.launch { reannounceLiveTorrents() } },
                onSwitched = { scope.launch { admit { NativeCore.nativeNetworkChanged() } } },
            ).also { it.start() }
        }
        if (power == null) power = PowerGovernanceManager(c) { scope.launch { evaluateGovernance(false) } }.also { it.start() }
        if (boost == null) boost = BoostController(c, governance.boost) { pollNow() }.also { it.start() }
    }

    /** Set while Wi-Fi only blocks, so the pass that clears it can wake the batches that waited. */
    private var wifiWasBlocked = false

    /** Batch admission, startup and live transfers share the same network policy. */
    private fun networkRules(g: Governance = governance, n: NetworkLink = net?.snapshot ?: NetworkLink()) =
        NetworkRules(n, g.wifiOnly, g.vpnOnly, g.seedOnMobileData)

    /** Batches wait for Wi-Fi even when there is no default network. */
    fun wifiOnlyBlocked(): Boolean = networkRules().wifiHeld

    private data class GovernanceInputs(
        val network: NetworkLink?,
        val settings: Governance,
        val power: PowerHolds,
        val storageBlocked: Boolean,
        val scheduleBlocked: Boolean?,
        val startupHeldForStop: Boolean,
        val limits: Pair<Long, Long>?,
        val fgsTimeout: FgsTimeout,
    )

    private data class PowerHolds(val battery: Boolean, val charging: Boolean)

    private fun powerHolds(g: Governance, charging: Boolean, level: Int) = PowerHolds(
        battery = g.batteryCutoffPct > 0 && !charging && level < g.batteryCutoffPct,
        charging = g.chargingOnly && !charging,
    )

    /** Read live inputs because their publishers can run while a governance or capacity call is in progress. */
    private fun governanceInputsCurrent(inputs: GovernanceInputs): Boolean {
        val c = ctx
        val st = c?.let { ScheduleManager.state(it) }
        val held = c != null && ScheduleManager.isHeld(c)
        val schedule = st?.let { it.paused || held }
        val g = governance
        val p = power
        val holds = powerHolds(g, p?.charging ?: true, p?.levelPct ?: 100)
        return initialized && !stopping.get() && inputs.settings == g && inputs.storageBlocked == storageReserveBlocked &&
            inputs.power == holds && inputs.scheduleBlocked == schedule && inputs.limits == effectiveLimits(st) &&
            inputs.startupHeldForStop == startupHeldForStop && inputs.fgsTimeout == fgsTimeout(c) &&
            inputs.network === net?.snapshot
    }

    private fun releaseInputsCurrent(inputs: GovernanceInputs?): Boolean =
        inputs != null && governanceInputsCurrent(inputs) && confirmedReleaseInputs === inputs

    /** Give a failed pass three retries. A changed input can start another burst. */
    private fun scheduleGovernanceRetry() {
        if (governanceRetryJob?.isActive == true) return
        governanceRetryJob = scope.launch {
            for (wait in longArrayOf(1_000L, 2_000L, 4_000L)) {
                delay(wait)
                synchronized(lifecycleLock) {
                    if (!isActive || !initialized) return@launch
                    evaluateGovernance(force = false, retry = true)
                }
            }
        }
    }

    /** A successful pass or a change of engine session invalidates any outstanding timer. */
    @Synchronized
    private fun cancelGovernanceRetry() {
        governanceRetryJob?.cancel()
        governanceRetryJob = null
    }

    /** Unchanged inputs can be retried once the timer no longer owns the next pass. */
    private fun canRetryUnconfirmedGovernance(): Boolean =
        initialized && !stopping.get() && governanceRetryJob?.isActive != true &&
            (lastPushedLimits == null || lastAllowed.containsValue(null) || (!startupHeldForStop &&
                (startupPending || (lastAllowed[REASON_STARTUP] == true && confirmedReleaseInputs == null))))

    /** An app open or link retry can give unchanged inputs one fresh pass without a new timer. */
    @Synchronized
    private fun retryUnconfirmedGovernance() {
        if (canRetryUnconfirmedGovernance()) {
            evaluateGovernance(force = false)
        }
    }

    @Synchronized
    private fun evaluateGovernance(force: Boolean, retry: Boolean = false) {
        if (!initialized) return
        val g = governance
        val observedNetwork = net?.snapshot
        val n = observedNetwork ?: NetworkLink()
        val rules = networkRules(g, n)
        val p = power
        // Boost reads the same inputs as the rules below, so every change reaches it in the same pass.
        boost?.setInputs(
            wifiOrEthernet = n.monitoring && n.connected && n.wifiOrEthernet,
            vpn = n.connected && n.vpn,
            charging = p?.charging ?: true,
            batteryTenths = p?.temperatureTenths ?: 0,
            wifiOnly = g.wifiOnly,
            vpnOnly = g.vpnOnly,
        )

        // Why wifi_only is on: "metered" is mobile data or any other metered link.
        val wifiBlocked = rules.wifiBlocked
        val wifiCause = if (wifiBlocked) "metered" else null
        // A batch of links waiting for Wi-Fi carries on when it is back. Off this thread: the queue takes its own lock.
        if (rules.wifiHeld) {
            wifiWasBlocked = true
        } else if (wifiWasBlocked) {
            wifiWasBlocked = false
            ctx?.let { app -> ioScope.launch { com.maglev.engine.videosites.PlaylistQueue.networkBack(app) } }
        }
        val charging = p?.charging ?: true
        val level = p?.levelPct ?: 100
        val holds = powerHolds(g, charging, level)
        val batteryBlocked = holds.battery
        val chargingBlocked = holds.charging

        val metered = rules.metered
        if (force || lastMetered != metered) {
            lastMetered = metered
            call { NativeCore.nativeSetNetworkMetered(metered) }
        }
        val c = ctx
        val st = c?.let { ScheduleManager.state(it) }
        val held = c != null && ScheduleManager.isHeld(c)
        val storageBlocked = storageReserveBlocked
        val scheduleBlocked = st?.let { it.paused || held }
        val inputs = GovernanceInputs(
            observedNetwork, g, holds, storageBlocked, scheduleBlocked, startupHeldForStop, effectiveLimits(st), fgsTimeout(c),
        )
        val inputsChanged = force || inputs != governanceInputs || observedNetwork !== governanceInputs?.network
        if (force) startupPending = true
        val releaseStartup = startupPending && !startupHeldForStop
        if (inputsChanged || retry || canRetryUnconfirmedGovernance()) {
            confirmedReleaseInputs = null
            if (inputsChanged) {
                cancelGovernanceRetry()
                governanceInputs = inputs
            }
            var staleRelease = false
            val dispatchedAllows = mutableListOf<String>()
            val fgsHoldConfirmed = !inputs.fgsTimeout.blocked || send(REASON_FGS_TIMEOUT, false, force)
            val limitsApplied by lazy(LazyThreadSafetyMode.NONE) { inputs.limits?.let(::applyLimits) == true }
            fun sendRule(tag: String, allowed: Boolean): Boolean {
                if (!allowed) return send(tag, false, force)
                if (staleRelease || !governanceInputsCurrent(inputs)) {
                    staleRelease = true
                    return false
                }
                if (!fgsHoldConfirmed || !limitsApplied) return false
                val confirmed = send(tag, true, force) {
                    governanceInputsCurrent(inputs).also { current ->
                        staleRelease = !current
                        if (current) dispatchedAllows.add(tag)
                    }
                }
                if (staleRelease) return false
                if (!governanceInputsCurrent(inputs)) {
                    staleRelease = true
                    return false
                }
                return confirmed
            }
            val applied = rules.applyTo(
                batteryBlocked = batteryBlocked,
                chargingBlocked = chargingBlocked,
                storageBlocked = storageBlocked,
                scheduleBlocked = scheduleBlocked,
                startupTag = if (releaseStartup) REASON_STARTUP else null,
                send = ::sendRule,
            )
            val timeoutApplied = fgsHoldConfirmed && (inputs.fgsTimeout.blocked ||
                (applied && lastAllowed[REASON_STARTUP] == true && sendRule(REASON_FGS_TIMEOUT, true)))
            val limitsReady = !staleRelease && limitsApplied
            if (!staleRelease && !governanceInputsCurrent(inputs)) staleRelease = true
            if (releaseStartup && applied && !staleRelease) startupPending = false
            if (staleRelease) {
                // A lost allow reply may still have dispatched. Reassert every released hold before reconciling.
                if (REASON_STARTUP in dispatchedAllows) startupPending = true
                governanceInputs = null
                for (tag in dispatchedAllows.asReversed()) send(tag, false, force = true)
                if (initialized && !stopping.get()) scope.launch { evaluateGovernance(force = false) }
            } else {
                if (timeoutApplied && !inputs.fgsTimeout.blocked) confirmFgsTimeoutRelease(c, inputs.fgsTimeout)
                if (applied && timeoutApplied && limitsReady) {
                    confirmedReleaseInputs = governanceInputs?.takeIf { lastAllowed[REASON_STARTUP] == true }
                    cancelGovernanceRetry()
                } else if (inputsChanged) scheduleGovernanceRetry()
            }
        }
        reconcileNetworkOff(networkOffWanted())

        // The blocks that are ON, with detail. Compared by value; emitted only on a change.
        var blocksChanged = false
        blocksChanged = setBlock("storage_full", storageBlocked, null) or blocksChanged
        blocksChanged = setBlock("offline", rules.offline, null) or blocksChanged
        blocksChanged = setBlock("network_unvalidated", rules.portal, null) or blocksChanged
        blocksChanged = setBlock("vpn_required", rules.vpnBlocked, null) or blocksChanged
        blocksChanged = setBlock("wifi_only", wifiBlocked, mapOf("cause" to wifiCause)) or blocksChanged
        blocksChanged = setBlock("charging_only", chargingBlocked, null) or blocksChanged
        blocksChanged = setBlock(
            "battery", batteryBlocked,
            mapOf("thresholdPct" to g.batteryCutoffPct.toDouble(), "levelPct" to level.toDouble()),
        ) or blocksChanged
        blocksChanged = setBlock("seed_metered", rules.seedMeteredBlocked, null) or blocksChanged

        if (c == null || st == null) {
            if (blocksChanged) emitBlocks()
            return
        }
        // Schedule allows transfers again but the service is down: start it. The service clears the hold.
        if (held && !st.paused) {
            News.tryAdmitting(afterNotification = { scope.launch { evaluateGovernance(force = false, retry = true) } }) {
                ScheduleManager.requestResumeIfAllowed(c)
            }
        }
        // The next boundary is when the current pause rule ends. Unknown (null) when only the hold is left.
        val resumesAt = if (st.paused) ScheduleManager.nextBoundaryEpoch(c) else null
        blocksChanged = setBlock("schedule", scheduleBlocked == true, mapOf("resumesAtMs" to resumesAt?.toDouble())) or blocksChanged
        if (blocksChanged) emitBlocks()
    }

    /** Fixed order, so the list never reshuffles when a block turns off and on. */
    private val blockOrder = listOf(
        "storage_full", "offline", "network_unvalidated", "vpn_required", "wifi_only",
        "charging_only", "battery", "schedule", "seed_metered",
    )
    private val activeBlocks = HashMap<String, Map<String, Any?>>()
    private val blocksLock = Any()

    /**
     * Turns [tag] on or off with [detail]. Returns true when the set or a detail field changed. A battery
     * `levelPct` change counts too, so the banner never shows a stale percentage; the battery level changes rarely.
     */
    private fun setBlock(tag: String, on: Boolean, detail: Map<String, Any?>?): Boolean = synchronized(blocksLock) {
        val old = activeBlocks[tag]
        if (!on) return@synchronized activeBlocks.remove(tag) != null
        val fields = LinkedHashMap<String, Any?>()
        fields["tag"] = tag
        detail?.forEach { (k, v) -> if (v != null) fields[k] = v }
        if (tag == "schedule") fields["resumesAtMs"] = detail?.get("resumesAtMs")
        fields["sinceMs"] = old?.get("sinceMs") ?: System.currentTimeMillis().toDouble()
        activeBlocks[tag] = fields
        if (old == null) return@synchronized true
        val keys = old.keys + fields.keys
        keys.any { old[it] != fields[it] }
    }

    /** Current blocks, in [blockOrder]. Each map is a copy, safe to hand to JS. */
    fun activeBlocksList(): List<Map<String, Any?>> = synchronized(blocksLock) {
        if (!initialized) return@synchronized emptyList()
        blockOrder.mapNotNull { activeBlocks[it]?.let { m -> LinkedHashMap(m) } }
    }

    private fun emitBlocks() {
        emit("onBlocksChanged", mapOf("blocks" to activeBlocksList()))
    }

    private fun clearBlocks() {
        val had = synchronized(blocksLock) { val h = activeBlocks.isNotEmpty(); activeBlocks.clear(); h }
        if (had) emit("onBlocksChanged", mapOf("blocks" to emptyList<Map<String, Any?>>()))
    }

    private fun effectiveLimits(st: ScheduleState?): Pair<Long, Long>? =
        globalLimits?.let { (down, up) ->
            ScheduleEvaluator.effectiveLimit(down, st?.downBps) to ScheduleEvaluator.effectiveLimit(up, st?.upBps)
        }

    private fun pushLimits(limits: Pair<Long, Long>): Map<String, Any?> {
        val (down, up) = limits
        val reply = call { NativeCore.nativeSetGlobalLimits(down, up) }
        lastPushedLimits = limits.takeIf { isOk(reply) }
        return reply
    }

    /** The cached pair comes from a native read or an acknowledged write, including after headless init. */
    private fun applyLimits(limits: Pair<Long, Long>): Boolean =
        lastPushedLimits == limits || isOk(pushLimits(limits))

    @Synchronized
    private fun captureGlobalLimits(snakeConfig: Map<*, *>): Boolean {
        val down = (snakeConfig["download_limit_bps"] as? Number)?.toLong()
        val up = (snakeConfig["upload_limit_bps"] as? Number)?.toLong()
        if (down == null && up == null) return true
        return storeGlobalLimits(down ?: savedGlobalLimits.first ?: 0L, up ?: savedGlobalLimits.second ?: 0L)
    }

    private fun restoreGlobalLimits(): Boolean {
        val (savedDown, savedUp) = savedGlobalLimits
        val native = if (savedDown == null || savedUp == null) {
            call { NativeCore.nativeGetEffectiveConfig() }.takeIf(::isOk) ?: return false
        } else emptyMap()
        val down = savedDown ?: (native["download_limit_bps"] as? Number)?.toLong() ?: return false
        val up = savedUp ?: (native["upload_limit_bps"] as? Number)?.toLong() ?: return false
        return storeGlobalLimits(down, up)
    }

    /** Commit both user caps before a schedule can replace their native snapshot. */
    private fun storeGlobalLimits(down: Long, up: Long): Boolean {
        val limits = down.coerceAtLeast(0L) to up.coerceAtLeast(0L)
        if (savedGlobalLimits != limits) {
            val c = ctx ?: return false
            val prefs = c.getSharedPreferences(GOV_PREFS, Context.MODE_PRIVATE)
            if (!prefs.edit().putLong(KEY_LIMIT_DOWN, limits.first).putLong(KEY_LIMIT_UP, limits.second).commit()) return false
            savedGlobalLimits = limits
        }
        globalLimits = limits
        return true
    }

    fun applyConfig(config: Map<String, Any?>): Map<String, Any?> =
        applyRunningConfig(Json.snakeify(config) as Map<*, *>)

    /** Applying config can dispatch waiting downloads. Confirm rules before applying its effective caps. */
    internal fun applyRunningConfig(snake: Map<*, *>): Map<String, Any?> = admitting {
        synchronized(this) {
            if (!captureGlobalLimits(snake)) return@synchronized limitSaveFailure()
            evaluateGovernance(force = false)
            val inputs = confirmedReleaseInputs
            val limits = inputs?.limits ?: return@synchronized rulesChanged()
            val effective = LinkedHashMap<Any?, Any?>(snake)
            effective["download_limit_bps"] = limits.first
            effective["upload_limit_bps"] = limits.second
            val json = Json.toJson(effective)
            if (!releaseInputsCurrent(inputs)) return@synchronized rulesChanged()
            confirmedReleaseInputs = null
            val reply = call { NativeCore.nativeApplyConfig(json) }
            lastPushedLimits = limits.takeIf { isOk(reply) }
            evaluateGovernance(force = false, retry = true)
            reply
        }
    }

    private fun limitSaveFailure() = Json.failure("INTERNAL", "Couldn't save the speed limits")

    /** JS setGlobalLimits: remember the user's values and apply min(global, schedule). */
    @Synchronized
    fun setGlobalLimits(down: Long, up: Long): Map<String, Any?> {
        if (!storeGlobalLimits(down, up)) return limitSaveFailure()
        confirmedReleaseInputs = null
        val limits = checkNotNull(effectiveLimits(ctx?.let { ScheduleManager.state(it) }))
        val reply = pushLimits(limits)
        if (isOk(reply)) evaluateGovernance(force = false, retry = true)
        else if (initialized) scheduleGovernanceRetry()
        return reply
    }

    // region per-torrent limits, moving storage and streaming

    /** JS setTorrentLimits. Values below 0 are treated as 0 (no limit). Rust clamps above u32::MAX. */
    fun setTorrentLimits(id: String, limits: Map<String, Any?>): Map<String, Any?> {
        val down = ((limits["downBps"] as? Number)?.toLong() ?: 0L).coerceAtLeast(0L)
        val up = ((limits["upBps"] as? Number)?.toLong() ?: 0L).coerceAtLeast(0L)
        val res = call { NativeCore.nativeSetTorrentLimits(id, Json.toJson(linkedMapOf("down_bps" to down, "up_bps" to up))) }
        pollNow()
        return res
    }

    /** JS setTorrentStopWhenDone. Null follows the setting; Rust saves the choice with the torrent. */
    fun setTorrentStopWhenDone(id: String, value: Boolean?): Map<String, Any?> {
        val json = when (value) {
            null -> "null"
            true -> "true"
            false -> "false"
        }
        val res = call { NativeCore.nativeSetTorrentStopWhenDone(id, json) }
        pollNow()
        return res
    }

    private const val TREE_STAGING_ONLY =
        "Maglev can't keep active torrents in this folder. Pick a folder inside Download, or use the default."

    /**
     * Resolves [target] (`{kind:"default"}` or `{kind:"tree", uri}`) to a directory Maglev can write directly,
     * checks free space for a cross-volume move, then asks Rust to move. Never changes the default download folder.
     */
    fun moveStorage(id: String, target: Map<String, Any?>): Map<String, Any?> {
        stagedImportBusy(id, recoverUntracked = false)?.let { return it }
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val dest: String = when (target["kind"]) {
            "default" -> StorageManager.resolveDefaultDownloadDir(c).first.absolutePath
            "tree" -> {
                val raw = target["uri"] as? String ?: return Json.failure("UNSUPPORTED", "Pick a folder to move to.")
                val uri = android.net.Uri.parse(raw)
                // Keeps access to the folder across restarts. Does not touch the stored default folder.
                SafStorageManager.takePersistablePermission(c, uri)
                val path = SafStorageManager.treeToPosixPath(uri)
                if (path == null || !StorageManager.probeWritable(File(path))) {
                    return Json.failure("UNSUPPORTED", TREE_STAGING_ONLY)
                }
                path
            }
            else -> return Json.failure("UNSUPPORTED", "Pick a folder to move to.")
        }
        val detail = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(detail)) return detail
        @Suppress("UNCHECKED_CAST")
        val snap = detail["snapshot"] as? Map<String, Any?>
        val source = snap?.get("output_folder") as? String
        if (source != null && crossVolume(source, dest)) {
            val needed = Json.long(snap?.get("progress_bytes")) + NO_SPACE_MARGIN
            val free = statOf(File(dest))?.first
            if (free != null && free < needed) {
                return Json.failure("DISK_FULL", "Not enough free space in that folder to move this torrent.")
            }
        }
        val res = admitting {
            copying.startRows(transferTargets(id) + copyTargets(dest)) { call { NativeCore.nativeMoveStorage(id, dest, savedElsewhere(id)) } }
                ?: cleanupBusy()
        }
        // Out of app storage, a copy into the picked folder that failed is no longer owed: the row stops saying so.
        if (isOk(res)) {
            forgetCopyFailure(id)
            Notifications.cancel(c, Notifications.copyFailedId(id))
        }
        pollNow()
        return res
    }

    /** Different st_dev means a copy instead of a rename. Unknown counts as cross-volume, which is the safe side. */
    private fun crossVolume(a: String, b: String): Boolean = try {
        fun existing(p: String): File {
            var f: File? = File(p)
            while (f != null && !f.exists()) f = f.parentFile
            return f ?: File("/")
        }
        android.system.Os.stat(existing(a).absolutePath).st_dev != android.system.Os.stat(existing(b).absolutePath).st_dev
    } catch (e: Exception) {
        true
    }

    /** "Play with" chooser for a stream URL. */
    fun openStream(url: String, mime: String, title: String): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(android.net.Uri.parse(url), mime)
            .putExtra(Intent.EXTRA_TITLE, title)
        val noPlayer = Json.failure("UNSUPPORTED", "No video player found. Install VLC or another player.")
        return try {
            // Needs the <queries> entry in the module manifest to see other apps on API 30+.
            if (c.packageManager.queryIntentActivities(view, 0).isEmpty()) return noPlayer
            c.startActivity(Intent.createChooser(view, text(R.string.maglev_player_chooser_title)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            linkedMapOf("ok" to true)
        } catch (e: android.content.ActivityNotFoundException) {
            noPlayer
        } catch (e: Exception) {
            Json.failure("INTERNAL", e.message ?: "Could not open the player")
        }
    }

    // region trackers and .torrent export

    /** [urls] are announce URLs, one per entry. Rust validates them all and changes nothing unless every one is valid. */
    fun addTrackers(id: String, urls: List<String>): Map<String, Any?> =
        admit { NativeCore.nativeAddTrackers(id, Json.toJson(urls)) }

    fun removeTracker(id: String, url: String): Map<String, Any?> =
        call { NativeCore.nativeRemoveTracker(id, url) }

    private val fileNameJunk = Regex("[\\\\/:*?\"<>|\\p{Cntrl}]")

    /** A file name for a torrent: no path characters, at most 120 characters, always ending in `.torrent`. */
    private fun torrentFileName(name: String): String {
        val cleaned = name.replace(fileNameJunk, "_").trim().trim('.').take(120).trim()
        return (if (cleaned.isEmpty()) "torrent" else cleaned) + ".torrent"
    }

    /** `Download/Maglev` instead of `/storage/emulated/0/Download/Maglev`. */
    private fun friendlyFolder(path: String): String = path.removePrefix("/storage/emulated/0/")

    /**
     * JS exportTorrent: writes `<name>.torrent` to the download folder (`Download/Maglev` by default, a direct
     * custom folder, or the SAF folder) and returns `{path, name, folder, bytes}`. `path` is a real file that exists
     * and can be shared; `folder` is the place to tell the user about. Overwrites an earlier export of the same name.
     * In SAF staging mode Rust writes into an app folder first, and the file is then copied into the tree.
     */
    fun exportTorrent(id: String): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val detail = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(detail)) return detail
        @Suppress("UNCHECKED_CAST")
        val name = (detail["snapshot"] as? Map<String, Any?>)?.get("name") as? String ?: ""
        val fileName = torrentFileName(name)
        val target = StorageManager.activeTarget(c)
        val tree = if (target.mode == "staging") target.treeUri else null
        val dir = if (tree != null) {
            File(c.getExternalFilesDir(android.os.Environment.DIRECTORY_DOWNLOADS) ?: c.filesDir, "Exports")
                .also { it.mkdirs() }
        } else {
            File(target.path)
        }
        val dest = File(dir, fileName)
        val res = call { NativeCore.nativeExportTorrent(id, dest.absolutePath) }
        if (!isOk(res)) return res
        val folder: String
        if (tree != null) {
            val uri = Uri.parse(tree)
            startSafTempSweep(c)
            // replace = true: an old export of the same size is rewritten, right before the new one is renamed in.
            val err = SafStorageManager.copyFileIntoTree(c, uri, fileName, dest, replace = true)
            if (err != null) {
                Log.w(TAG, "export copy into the chosen folder failed: $err")
                return if (err == SafStorageManager.FOLDER_GONE) {
                    Json.failure("PERMISSION", "Maglev can't write to your download folder. Pick the folder again in Settings.")
                } else {
                    Json.failure("COPY_FAILED", err)
                }
            }
            folder = StorageManager.customName(c) ?: "your download folder"
        } else {
            folder = friendlyFolder(dir.absolutePath)
            try {
                if (!GalleryHide.hidden(c)) {
                    MediaScannerConnection.scanFile(c, arrayOf(dest.absolutePath), arrayOf("application/x-bittorrent"), null)
                }
            } catch (e: Exception) {
                Log.w(TAG, "media scan skipped: ${e.message}")
            }
        }
        return linkedMapOf(
            "ok" to true,
            "path" to dest.absolutePath,
            "name" to fileName,
            "folder" to folder,
            "bytes" to Json.long(res["bytes"]),
        )
    }

    /** JS shareExportedTorrent: the share sheet for a file [exportTorrent] returned. */
    fun shareExportedTorrent(path: String): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val file = File(path)
        if (!path.endsWith(".torrent", ignoreCase = true) || !file.isFile) {
            return Json.failure("NOT_FOUND", "The saved file isn't there any more. Save it again.")
        }
        val err = FileActions.shareLocalFile(c, file, "application/x-bittorrent")
        return if (err == null) linkedMapOf("ok" to true) else Json.failure("UNSUPPORTED", err)
    }

    /** JS exportDebugLog: the text file lives in cache/debug and is shared by [shareDebugLog]. */
    fun exportDebugLog(): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        return try {
            // The engine may not be up; the file is still useful without the settings part.
            val cfg = try { NativeCore.nativeGetEffectiveConfig() } catch (_: Throwable) { "" }
            val boostDiagnostics = runCatching { boost?.diagnostics() }.getOrNull()
            DebugLog.export(c, cfg, boostDiagnostics)
        } catch (e: Exception) {
            Log.w(TAG, "debug log failed: ${e.javaClass.simpleName}")
            Json.failure("INTERNAL", "Couldn't make the debug log.")
        }
    }

    /** JS shareDebugLog: only a uri from [exportDebugLog] (our FileProvider, cache/debug) is accepted. */
    fun shareDebugLog(uri: String): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val parsed = Uri.parse(uri)
        val ours = parsed.scheme == "content" && parsed.authority == FileActions.authority(c) &&
            parsed.pathSegments.firstOrNull() == "debug_log"
        if (!ours) return Json.failure("NOT_FOUND", "The saved file isn't there any more.")
        val err = FileActions.shareUri(c, parsed, "maglev-log.txt")
        return if (err == null) linkedMapOf("ok" to true) else Json.failure("UNSUPPORTED", err)
    }

    // endregion

    // region Health

    /** [tag] is `files_missing`, `files_changed`, `storage_full`, `storage_unavailable`, `no_peers`, or "" to clear it. */
    fun setHealth(id: String, tag: String): Map<String, Any?> {
        val res = if (tag.isBlank()) {
            val canRelease = { releaseInputsCurrent(confirmedReleaseInputs) }
            withTorrentStart(id) {
                canRelease.admitIfReady { NativeCore.nativeSetHealth(id, tag) } ?: rulesChanged()
            }
        } else if (tag.all { it.isWhitespace() || it == '\u0085' }) {
            // Rust's trim also treats NEXT LINE as whitespace.
            return setHealth(id, "")
        } else News.restricting { call { NativeCore.nativeSetHealth(id, tag) } }
        pollNow()
        return res
    }

    /** One scan of every torrent's files now. The result carries `changed`, the number of torrents whose tag changed. */
    fun scanFileHealth(): Map<String, Any?> {
        scansInFlight.incrementAndGet()
        try {
            val res = admit { NativeCore.nativeScanFileHealth() }
            downloadCheckPending.set(true)
            pollNow()
            return res
        } finally {
            scansInFlight.decrementAndGet()
        }
    }

    /** `{files: [{index, state: "ok"|"missing"|"changed"}]}` for the included files. */
    fun fileHealth(id: String): Map<String, Any?> = call { NativeCore.nativeFileHealth(id) }

    /**
     * Continue for a torrent held for another app's files. Needs a folder Maglev may read and write that holds the
     * torrent's folder: [treeUri] when the picker just gave one, or one allowed before. Without one the answer is
     * `needsFolder` with `pickAt`, where the picker should open; a picked folder that doesn't hold the torrent's
     * folder is the same answer with `wrongFolder`. The copy then runs in the background; the torrent's card
     * and page show it as a check, with Cancel.
     */
    fun takeOverFiles(id: String, treeUri: String?): Map<String, Any?> {
        val c = ctx ?: return Json.failure("NOT_READY", "Maglev isn't ready yet.")
        val detail = call { NativeCore.nativeGetDetail(id) }
        val folder = (detail["snapshot"] as? Map<*, *>)?.get("output_folder") as? String
            ?: return Json.failure("NOT_FOUND", "This torrent is gone.")
        val picked = treeUri?.let { android.net.Uri.parse(it) }
        val tree = when {
            picked != null && com.maglev.engine.storage.Takeover.covers(picked, folder) -> picked
            else -> com.maglev.engine.storage.Takeover.grantFor(c, folder)
        }
        if (tree == null) {
            return linkedMapOf(
                "ok" to true,
                "needsFolder" to true,
                // A picked folder that doesn't hold the torrent's folder: the screen says which one to pick.
                "wrongFolder" to (picked != null),
                "folder" to folder,
                "pickAt" to com.maglev.engine.storage.Takeover.pickAt(java.io.File(StorageManager.activeTarget(c).path), folder),
            )
        }
        if (!startTakeOver(c, id, tree)) return importSaveFailure()
        return mapOf("ok" to true, "needsFolder" to false)
    }

    private fun startTakeOver(c: Context, id: String, tree: android.net.Uri?): Boolean {
        val key = DownloadNoticeModel.keyOfTorrent(id)
        if (hostPauseAll.isImporting(key)) {
            val snapshot = call { NativeCore.nativeGetDetail(id) }["snapshot"] as? Map<*, *>
            if (snapshot?.get("health") != "files_foreign" && snapshot?.get("taking_over") != true) return false
            if (!NotStarted.held { hostPauseAll.releaseImportForChoice(key) }) return false
        }
        ioScope.launch {
            // Continue starts the torrent once its files are over, also one that was added with Add to queue.
            val res = admitting {
                withTorrentStart(id) { call { NativeCore.nativeTakeOver(id, com.maglev.engine.storage.Takeover.Io(c, tree)) } }
            }
            if (isOk(res)) {
                NotStarted.clear(c, DownloadNoticeModel.keyOfTorrent(id))
            }
            pollNow()
        }
        pollNow()
        return true
    }

    /**
     * Continue for another app's shorter file under a download's name ([folder] is the download's folder). Same folder
     * rule as [takeOverFiles]; the copy is one file, so it runs here and the answer says how it went.
     */
    fun takeOverDownload(id: String, folder: String, treeUri: String?): Map<String, Any?> {
        val c = ctx ?: return Json.failure("NOT_READY", "Maglev isn't ready yet.")
        val picked = treeUri?.let { android.net.Uri.parse(it) }
        val tree = when {
            picked != null && com.maglev.engine.storage.Takeover.covers(picked, folder) -> picked
            else -> com.maglev.engine.storage.Takeover.grantFor(c, folder)
        } ?: return linkedMapOf(
            "ok" to true,
            "needsFolder" to true,
            "wrongFolder" to (picked != null),
            "folder" to folder,
            "pickAt" to com.maglev.engine.storage.Takeover.pickAt(java.io.File(StorageManager.activeTarget(c).path), folder),
        )
        // Continue is a start by hand: the mark goes first and on disk, as in [clearedFirst], and comes back when it
        // fails. The copy reads the network, so nothing holds the marks' lock meanwhile.
        val key = DownloadNoticeModel.keyOfDownload(id)
        val hadMark = NotStarted.clearNow(c, key)
        val res = admitting {
            copying.startRows(transferTargets(id, download = true) + copyTargets(folder, tree.toString())) {
                call { NativeCore.nativeTakeOverDownload(id, com.maglev.engine.storage.Takeover.Io(c, tree)) }
            } ?: cleanupBusy()
        }
        if (hadMark && !isOk(res)) NotStarted.restore(c, key)
        pollNow()
        return if (res["ok"] == true) mapOf("ok" to true, "needsFolder" to false) else res
    }

    /** Cancel on the checking card or page: the copy in flight is dropped and the torrent waits again. */
    fun cancelTakeOver(id: String) = call { NativeCore.nativeCancelTakeOver(id) }.also { pollNow() }

    /** A take-over Android cut short carries on once the engine runs, through the folder allowed for it. */
    private fun resumeTakeOvers(c: Context) {
        val waiting = (call { NativeCore.nativeTakeOversWaiting() }["value"] as? List<*>)?.filterIsInstance<String>() ?: return
        for (id in waiting) {
            val folder = (call { NativeCore.nativeGetDetail(id) }["snapshot"] as? Map<*, *>)?.get("output_folder") as? String
            // No folder grant any more: the run stops at once with "No access", and the copies are dropped.
            startTakeOver(c, id, folder?.let { com.maglev.engine.storage.Takeover.grantFor(c, it) })
        }
    }

    /** [action] is `stop`, `again`, `folder`, `recheck`, `skip_mismatch` or `replace_mismatch`; [dir] is only read by `folder`. */
    fun resolveFiles(
        id: String, action: String, indices: List<Int>, dir: String, selectionJson: String,
    ): Map<String, Any?> {
        val extra = when {
            dir.startsWith("content://") -> SafStorageManager.treeToPosixPath(Uri.parse(dir))
                ?.let { copyTargets(it) } ?: setOf("*")
            dir.isNotBlank() -> copyTargets(dir)
            else -> emptySet()
        }
        return admitting {
            copying.startRows(transferTargets(id) + extra) { resolveFilesOwned(id, action, indices, dir, selectionJson) } ?: cleanupBusy()
        }
    }

    private fun resolveFilesOwned(
        id: String, action: String, indices: List<Int>, dir: String, selectionJson: String,
    ): Map<String, Any?> {
        if (action == "stop") {
            val selection = Json.parseObject(selectionJson)
            val instance = selection["transferInstance"] as? String ?: return staleTransfer()
            if (!RemovalIdentity.matches(instance, transferInstanceOf(id, download = false))) return staleTransfer()
        }
        val key = DownloadNoticeModel.keyOfTorrent(id)
        val isImporting = hostPauseAll.isImporting(key)
        val foreignChoice = if (isImporting && action == "folder") {
            val snapshot = call { NativeCore.nativeGetDetail(id) }["snapshot"] as? Map<*, *>
            snapshot?.get("health") == "files_foreign"
        } else false
        if (isImporting && !foreignChoice) stagedImportBusy(id, recoverUntracked = false)?.let { return it }
        // Replace for another app's files a take-over left: the engine can't delete them by path, so they go through
        // the folder the person allowed first.
        val saved = savedElsewhere(id)
        if (action == "replace_mismatch") {
            val c = ctx ?: return Json.failure("NOT_READY", "Maglev isn't ready yet.")
            val detail = call { NativeCore.nativeGetDetail(id) }
            val snap = detail["snapshot"] as? Map<*, *>
            if (isOk(detail) && snap?.get("health") == "files_mismatch" && detail["keeps_files"] != true) {
                val folder = snap["output_folder"] as? String
                val wanted = (snap["mismatch_files"] as? List<*>)?.mapNotNull { (it as? Number)?.toInt() }.orEmpty().toSet()
                val paths = (detail["files"] as? List<*>).orEmpty().mapNotNull { f ->
                    val m = f as? Map<*, *> ?: return@mapNotNull null
                    val index = (m["index"] as? Number)?.toInt() ?: return@mapNotNull null
                    val rel = m["path"] as? String ?: return@mapNotNull null
                    if (folder != null && index in wanted) java.io.File(folder, rel).path else null
                }
                val inUse = filesInUse(id, paths, saved)
                if (inUse == null || inUse.isNotEmpty()) {
                    return Json.failure("PERMISSION", "That folder holds the old files. Pick a different folder.")
                }
                if (!com.maglev.engine.storage.Takeover.deleteForeign(c, paths)) {
                    return Json.failure("PERMISSION", "No access to this folder")
                }
            }
        }
        // "Pick folder" hands over a SAF tree URI; Rust needs the POSIX path behind it, as Move does.
        var target = dir
        if (dir.startsWith("content://")) {
            val c = ctx ?: return Json.failure("NOT_READY", "Maglev isn't ready yet.")
            val uri = android.net.Uri.parse(dir)
            SafStorageManager.takePersistablePermission(c, uri)
            target = SafStorageManager.treeToPosixPath(uri)
                ?: return Json.failure("FILES_MISSING", "Maglev can't read that folder directly. Pick a folder on this phone.")
        }
        if (foreignChoice) {
            NotStarted.held {
                if (hostPauseAll.importIsActive(key)) return@held false
                hostPauseAll.releaseImportForChoice(key)
            }.let { allowed -> if (!allowed) return importSaveFailure() }
        }
        resolvesInFlight.incrementAndGet()
        val res = try {
            call { NativeCore.nativeResolveFiles(id, action, Json.toJson(indices), target, selectionJson, saved) }
        } finally {
            resolvesInFlight.decrementAndGet()
        }
        // Every answer but Stop lets the torrent go on, so it is no longer waiting for its first start.
        if (action != "stop" && isOk(res)) ctx?.let { NotStarted.clear(it, DownloadNoticeModel.keyOfTorrent(id)) }
        pollNow()
        return res
    }

    // endregion

    /** JS setSchedule: persist, re-arm the alarm and apply the new state now. */
    fun setSchedule(cfg: Map<String, Any?>): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        ScheduleManager.setConfig(c, cfg)
        ScheduleManager.resetResumeThrottle()
        scheduleIdleSince = 0L
        if (initialized) {
            evaluateGovernance(force = false)
            pollNow()
        }
        return ScheduleManager.status(c)
    }

    /** Alarm or clock change reached the process. */
    fun onScheduleChanged() {
        if (!initialized) return
        scope.launch {
            evaluateGovernance(false)
            pollNow()
        }
    }

    /** Service action ACTION_SCHEDULE_RESUME: the schedule allows transfers again. */
    fun scheduleResume() {
        val c = ctx ?: return
        // The work starts now, so "Scheduled downloads are ready" has nothing left to ask.
        Notifications.cancel(c, Notifications.ID_SCHEDULE_READY)
        ScheduleManager.resetResumeThrottle()
        scheduleIdleSince = 0L
        if (!ScheduleManager.state(c).paused) ScheduleManager.setHeld(c, false)
        headlessStart(countKill = false)
    }

    fun setFeedAutomation(cfg: Map<String, Any?>): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        FeedStore.setConfig(c, cfg)
        FeedScheduler.apply(c)
        return FeedStore.status(c)
    }

    fun feedStatus(): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        return FeedStore.status(c)
    }

    fun runFeedCheckNow(): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        return if (FeedScheduler.runNow(c)) linkedMapOf("ok" to true) else Json.failure("INTERNAL", "Could not start the feed check")
    }

    /**
     * The app's admission check for a new selection of [selection] bytes, for feed matches and the share card: free
     * space less the storage rule's reserve (`StorageGuard.shareCardFree`, as the app's `admissionFree`), what other
     * downloads still need, and, when staged to an SD card, the card judged on its own against what is still to be
     * copied there (`Admission.cardOwedFromList`, `Admission.spaceFor`). The outcome and the pending need it used, or
     * null when free space can't be read.
     */
    fun admitNew(selection: Long, largestFile: Long? = selection, folder: String? = null): NewAdmission? {
        return admissionSnapshot(folder)?.check(selection, largestFile)
    }

    data class AdmissionSnapshot(val free: Long, val pending: Long, val factor: Int, val fatCard: Boolean) {
        fun check(selection: Long, largestFile: Long?): NewAdmission {
            if (Admission.tooBigForCard(largestFile, fatCard)) return NewAdmission(Admission.Outcome(Admission.Result.DoesntFit, selection, 0L, 0L), 0L, true)
            return NewAdmission(Admission.admit(free, pending, factor, selection), pending)
        }
    }

    fun admissionSnapshot(folder: String? = null): AdmissionSnapshot? {
        // Only credit progress already observed when the free-space measurement starts.
        val list = listTorrents()
        val space = freeSpace(folder)
        if (!isOk(space)) return null
        val total = Json.long(space["totalBytes"])
        val phone = com.maglev.engine.service.StorageGuard.shareCardFree(Json.long(space["freeBytes"]), total)
        val card = if (space["mode"] == "staging") (space["targetFreeBytes"] as? Number)?.toLong()?.let {
            com.maglev.engine.service.StorageGuard.shareCardFree(it, total)
        } else null
        // Torrents and link downloads both still need space.
        val pending = if (isOk(list)) Admission.pendingNeedFromList(list, space["path"] as? String) else 0L
        val owed = if (isOk(list)) Admission.cardOwedFromList(list, space["stagingRoot"] as? String, space["targetPath"] as? String) else 0L
        val sp = Admission.spaceFor(Admission.stagingFactorOf(space), phone, card, pending, owed)
        return AdmissionSnapshot(sp.free, sp.pending, sp.factor, space["fatCard"] == true)
    }

    /** [admitNew]'s answer: the outcome, the pending need it used, and whether a file is too big for a FAT32 card. */
    data class NewAdmission(val outcome: Admission.Outcome, val pending: Long, val tooBigForCard: Boolean = false)

    /**
     * Admission check for a feed match. Reads the size from the torrent's metadata; a source
     * whose size cannot be read in time (a magnet with no peers yet) is let through, as it was before.
     */
    private fun feedFits(source: String): Boolean {
        val meta = resolveMetadata(source, FEED_RESOLVE_MS)
        if (!isOk(meta)) return true
        val selection = Json.long(meta["total_bytes"])
        val largest = Json.list(meta["files"]).maxOfOrNull { Json.long(it["length"]) } ?: selection
        val (out, _) = admitNew(selection, largest) ?: return true
        if (out.result == Admission.Result.DoesntFit) Log.i(TAG, "feed match does not fit: need ${out.need}, budget ${out.budget}")
        return out.result != Admission.Result.DoesntFit
    }

    /**
     * Service action ACTION_DRAIN_FEED_ADDS: starts the engine if needed, then adds every queued match through
     * the normal add path. A duplicate counts as done. Network and disk failures stay queued for the next drain.
     * [byUser] is a tap on the matches' "Tap to download" notice; opening the app drains too.
     */
    fun drainFeedAdds(byUser: Boolean = false) {
        val epoch = shutdownEpoch.get()
        scope.launch {
            val c = ctx ?: return@launch
            val saved = prefs(c)
            // The tap is the user starting Maglev again, so an earlier Stop Maglev no longer holds.
            if (byUser && saved.getBoolean(KEY_USER_SHUTDOWN, false)) saved.edit().putBoolean(KEY_USER_SHUTDOWN, false).apply()
            // A feed check after Stop Maglev must not start the engine again. The matches stay queued and say so in
            // their notice; tapping it or opening the app adds them.
            if (StopPolicy.holdsFeedMatches(initialized, stopping.get(), saved.getBoolean(KEY_USER_SHUTDOWN, false), byUser)) {
                Notifications.notifyFeedMatches(c, FeedStore.pending(c))
                if (!initialized) stopService()
                return@launch
            }
            if (!initialized) {
                val res = ensureStartedSince(epoch)
                if (!isOk(res)) {
                    Log.w(TAG, "feed drain: engine did not start: ${res["code"]}")
                    stopService()
                    return@launch
                }
            }
            ioScope.launch {
                val pending = FeedStore.pending(c)
                val done = ArrayList<com.maglev.engine.feeds.PendingAdd>()
                var added = 0
                val feedUrls = FeedStore.config(c).feeds.associate { it.id to it.url }
                val config = savedConfig()
                val direct = config != null && (config["proxy_url"] as? String).isNullOrBlank()
                var held = false
                var localMatch = false
                for (p in pending) {
                    val feedUrl = feedUrls[p.feedId]
                    // An outside feed may not name a host that turns out to be on the user's own network. Literal addresses
                    // were already left out by FeedWorker; a name is looked up only with no proxy to reach past.
                    // A match whose feed was removed since has nothing to compare with and is added as before.
                    if (feedUrl != null && direct && !OwnNetwork.isOwnLink(p.source, false) && OwnNetwork.isOwnLink(p.source, true) &&
                        !OwnNetwork.isOwnLink(feedUrl, false)
                    ) {
                        localMatch = true
                        Log.w(TAG, "feed match skipped: an outside feed pointed at the own network")
                        done.add(p)
                        continue
                    }
                    val fits = feedFits(p.source)
                    // Fetched before the gate: a stop waits at the gate and must not wait for a download. Pause all
                    // counted first, as addTorrent does, so one tapped during the fetch pauses the add.
                    val pausesBefore = pauseAlls.get()
                    val (src, failure) = localizeSource(p.source)
                    val res = failure ?: synchronized(feedAddGate) {
                        // Judged again for each add, under the gate a stop passes before its pause: an add that starts here
                        // ends before that pause, and one after it sees the stop and leaves its match queued.
                        if (StopPolicy.holdsFeedMatches(initialized, stopping.get(), prefs(c).getBoolean(KEY_USER_SHUTDOWN, false), byUser)) {
                            null
                        } else {
                            addLocalTorrent(src, mapOf("paused" to (p.startPaused || !fits)), pausesBefore).also { r ->
                                // A match that does not fit is kept, paused, and marked as out of space.
                                if (!fits && freshTorrentAdd(r)) (r["id"] as? String)?.let { setHealth(it, "storage_full") }
                            }
                        }
                    }
                    if (res == null) {
                        // The match stays queued and is read again when it is added; this copy goes.
                        if (src != p.source && isTempCopy(p.source)) File(src).delete()
                        held = true
                        break
                    }
                    val code = res["code"]
                    when {
                        isOk(res) -> { added++; done.add(p) }
                        code == "LAN_ADDRESS" -> {
                            localMatch = true
                            done.add(p)
                        }
                        code == "DUPLICATE" || code == "INVALID_SOURCE" || code == "UNSUPPORTED" -> done.add(p)
                        else -> Log.w(TAG, "feed add kept for retry: $code")
                    }
                }
                FeedStore.remove(c, done, localMatch)
                // Their "Tap to download" notices go only once nothing is left to add: a match kept for retry, or an
                // engine that didn't start, still needs that prompt. Matches a stop held keep theirs, up to date.
                if (FeedStore.pending(c).isEmpty()) Notifications.cancelFeedMatches(c)
                else if (held) Notifications.notifyFeedMatches(c, FeedStore.pending(c))
                FeedStore.addedDone(c, added)
                pollNow()
            }
        }
    }

    // endregion

    private fun send(reason: String, allowed: Boolean, force: Boolean, canSend: () -> Boolean = { true }): Boolean {
        if (!force && lastAllowed[reason] == allowed) return true
        val reply = if (allowed) {
            canSend.admitIfReady(afterNotification = {
                scope.launch { evaluateGovernance(force = false, retry = true) }
            }) { NativeCore.nativeSetTransfersAllowed(true, reason) } ?: return false
        } else News.restricting { call { NativeCore.nativeSetTransfersAllowed(false, reason) } }
        val ok = isOk(reply)
        // A failed call may have changed Rust before its tick timed out. Retry either verdict.
        lastAllowed[reason] = if (ok) allowed else null
        pollNow()
        return ok
    }

    private fun checkAutoExit(torrents: List<Map<String, Any?>>, downloads: List<Map<String, Any?>>, busy: Boolean) {
        val pending = copying.isNotEmpty() || copyObserved || copyFailures.hasTimedRetry(lastPollAt) || movingOn.get()
        val c = ctx ?: return
        val exit = autoExit.observe(torrents, downloads, ::isFinished) {
            busy || pending || pendingSaved(c) > 0 || videoBusy(c) || deliveryWork(c, torrents, downloads)
        }
        if (exit) shutdownAndExit()
    }

    // endregion

    // region URL downloads

    /** Per download: its last seen state, to find the edge to `finished`. Guarded by itself. */
    private val prevDownloadState = HashMap<String, String>()

    fun probeUrl(url: String, options: Map<String, Any?>, timeoutMs: Long): Map<String, Any?> =
        call { NativeCore.nativeProbeUrl(url, Json.toJson(Json.snakeify(options)), timeoutMs) }

    /** Reads an HLS or DASH link: qualities, audio tracks and size estimates. */
    fun probeStream(url: String, options: Map<String, Any?>, timeoutMs: Long): Map<String, Any?> {
        val result = call { NativeCore.nativeProbeStream(url, Json.toJson(Json.snakeify(options - "mediaDiagnostics")), timeoutMs) }
        if (options["mediaDiagnostics"] != true) return result - "media_stage" - "media_reason"
        if (ctx?.packageName == "com.maglev.pr" && options["mediaDiagnostics"] == true) {
            val ok = isOk(result)
            val status = (result["http_status"] as? Number)?.toInt()?.takeIf { it in 100..599 }
            Log.i("MaglevMedia", "probe ok=$ok status=$status")
        }
        return result
    }

    /** Downloads whose join was started and whose state hasn't left `verifying` yet (see [MuxTracker]). */
    private val muxTracker = MuxTracker()

    /** Which joins run, and which ones closed the app before (see [JoinTries]). */
    private val joinMarks = JoinMarksStore { ctx }
    private val joinTries = JoinTries(joinMarks::load, joinMarks::save, joinMarks::crashed)

    /** Leftover join files are cleared once per process (see [runPendingMuxes]). Read and set under the poll lock. */
    private var joinWorkSwept = false

    /** Crashes counted against downloads that no longer wait for a join are forgotten once per process. Under the poll lock. */
    private var joinTriesSwept = false

    /** The lyrics copies an earlier run left are cleared once per process (see [sweepLyricsTemp]). Under the poll lock. */
    private var lyricsTempSwept = false

    /** The folder receipts of debrid jobs that are gone are cleared once per process. Under the poll lock. */
    private var receiptsSwept = false

    /**
     * Deletes the `.<id>.lyrics.tmp` copies an app that died mid-way left beside songs: in every listed download's folder,
     * and in the default save folder and the type folders inside it, where a removed download's song may have been. Runs
     * on the first poll whose downloads list is not empty, before any lyrics of this process are placed (nothing is
     * placed without a finished download in the list), so no copy being written is touched.
     */
    private fun sweepLyricsTemp(c: Context, downloads: List<Map<String, Any?>>) {
        lyricsTempSwept = true
        try {
            val folders = downloads.mapNotNull { (it["folder"] as? String)?.let { f -> java.io.File(f) } }.toMutableList()
            val home = StorageManager.resolveDefaultDownloadDir(c).first
            folders += home
            home.listFiles()?.filter { it.isDirectory }?.let { folders += it }
            val n = com.maglev.engine.videosites.LyricsStaging.sweepTemp(folders)
            if (n > 0) Log.i(TAG, "lyrics: removed $n leftover file(s) from an earlier run")
        } catch (t: Throwable) {
            Log.w(TAG, "lyrics: couldn't clear leftovers (${t.javaClass.simpleName})")
        }
    }

    /** Lets one MP3 conversion run at a time (see [runPendingMuxes]). */
    private val mp3Slot = java.util.concurrent.Semaphore(1)

    /** The picture each MP3 download carries, from the last poll, so removing a download can delete it. */
    private val coverByDownload = ConcurrentHashMap<String, String>()

    /**
     * A stream download with separate video and audio parts waits in `verifying` with `mux_needed`.
     * Joins them once per wait on an IO thread (no re-encode), then tells Rust. Runs before the copy into a chosen
     * folder, which only looks at `finished`. A failure goes to Rust as `MUX_FAILED`; Retry makes the state
     * `verifying` again and this joins again. After a process restart the wait is still there and starts again
     * (an output finished before the restart is reported as joined), unless this join is what keeps closing the app
     * ([JoinTries]). The logic lives in [MuxRunner] (JVM-tested).
     */
    private fun runPendingMuxes(downloads: List<Map<String, Any?>>) {
        val c = ctx
        // Before the first join of this process, so no running join can lose its file. Runs under the poll lock,
        // and joins are only started below.
        if (c != null && !joinWorkSwept) {
            joinWorkSwept = true
            try {
                val folders = downloads.mapNotNull { (it["folder"] as? String)?.let { f -> java.io.File(f) } }
                val n = StreamMuxer.sweepWork(c) + StreamMuxer.sweepTemp(folders)
                if (n > 0) Log.i(TAG, "join: removed $n leftover file(s) from an earlier run")
            } catch (t: Throwable) {
                Log.w(TAG, "join: couldn't clear leftovers (${t.javaClass.simpleName})")
            }
            try {
                // Pictures of downloads that are gone (removed while the app was closed, or never added).
                val keep = downloads.mapNotNull { AudioConvert.from(it["audio_convert"])?.coverPath?.takeIf { p -> p.isNotEmpty() } }.toSet()
                Mp3Converter.sweepCovers(c, keep, 10 * 60 * 1000L)
            } catch (t: Throwable) {
                Log.w(TAG, "mp3: couldn't clear old pictures (${t.javaClass.simpleName})")
            }
        }
        if (c != null && !joinTriesSwept && downloads.isNotEmpty()) {
            joinTriesSwept = true
            joinTries.keepOnly(
                downloads.filter { it["state"] == "verifying" && it["mux_needed"] == true }.mapNotNull { it["id"] as? String }.toSet(),
            )
        }
        val withCover = HashSet<String>()
        for (d in downloads) {
            val id = d["id"] as? String ?: continue
            val cover = AudioConvert.from(d["audio_convert"])?.coverPath?.takeIf { it.isNotEmpty() } ?: continue
            coverByDownload[id] = cover
            withCover.add(id)
        }
        coverByDownload.keys.retainAll(withCover)
        for (job in muxTracker.claim(downloads)) {
            // The poll sees `verifying` at most one busy poll period after Rust enters it.
            Log.i(TAG, "join ${job.id}: claimed")
            val claimedAt = SystemClock.elapsedRealtime()
            ioScope.launch {
                val outcome = MuxRunner.run(
                    job,
                    mux = { v, a, o ->
                        if (c == null) {
                            StreamMuxer.mux(v, a, o, audioLanguage = job.audioLanguage)
                        } else {
                            val r = StreamMuxer.mux(
                                c, job.id, v, a, o, com.maglev.engine.videosites.VideoEmbed.finisher(c, job.id),
                                audioLanguage = job.audioLanguage,
                            )
                            Log.i(TAG, "join ${job.id}: ${r.bytes / 1024} KiB via ${r.route} (${r.reason}), mux ${r.muxMs} ms, copy ${r.copyMs} ms")
                        }
                    },
                    finish = { id, ok, message ->
                        val told = isOk(call { NativeCore.nativeFinishMux(id, ok, message) })
                        Log.i(TAG, "join $id: engine told ok=$ok accepted=$told, ${SystemClock.elapsedRealtime() - claimedAt} ms after the claim")
                        told
                    },
                    remux = { src, o ->
                        if (c == null) {
                            StreamMuxer.remux(src, o, audioLanguage = job.audioLanguage)
                        } else {
                            val r = StreamMuxer.remux(c, job.id, src, o, com.maglev.engine.videosites.VideoEmbed.finisher(c, job.id), audioLanguage = job.audioLanguage)
                            Log.i(TAG, "rewrap ${job.id}: ${r.bytes / 1024} KiB via ${r.route} (${r.reason}), mux ${r.muxMs} ms, copy ${r.copyMs} ms")
                        }
                    },
                    extract = { src, o ->
                        if (c == null) {
                            StreamMuxer.extractAudio(src, o, audioLanguage = job.audioLanguage)
                        } else {
                            val r = StreamMuxer.extractAudio(c, job.id, src, o, audioLanguage = job.audioLanguage)
                            Log.i(TAG, "extractAudio ${job.id}: ${r.bytes / 1024} KiB via ${r.route} (${r.reason}), mux ${r.muxMs} ms, copy ${r.copyMs} ms")
                        }
                    },
                    stillWanted = { muxTracker.isWaiting(job.id) },
                    tries = joinTries,
                    notTried = { id, message ->
                        val told = isOk(call { NativeCore.nativeStopMux(id, message) })
                        Log.i(TAG, "join $id: not tried, engine accepted=$told")
                        told
                    },
                    convert = convert@{ src, o, spec ->
                        if (spec.format == "m4a") {
                            joinTries.begin(job.id) { muxTracker.isWaiting(job.id) }
                            return@convert saveM4a(c, job.id, src, o, spec, job.audioLanguage)
                        }
                        val opus = spec.format == "opus"
                        if (c == null) throw StreamMuxer.MuxException(if (opus) OpusRoute.FAILED else Mp3Route.FAILED)
                        val stillWanted = { muxTracker.isWaiting(job.id) }
                        // Lyrics go in as plain text; a lookup still running is waited for, 10 s at most. Before the
                        // slot, so a slow lookup never holds up another download's conversion.
                        val lyrics = com.maglev.engine.videosites.LyricsStaging.forEmbed(c, job.id)
                        // One conversion at a time: each runs a decoder and the encoder flat out, and a phone has few
                        // hardware decoders. The others wait here, and drop out when their download is removed.
                        while (!mp3Slot.tryAcquire(500, java.util.concurrent.TimeUnit.MILLISECONDS)) {
                            if (!stillWanted()) throw Mp3Converter.Cancelled()
                        }
                        try {
                            joinTries.begin(job.id, stillWanted)
                            // Only a picture Maglev made for this download is read; anything else is ignored.
                            val cover = Mp3Converter.prepareCover(
                                spec.coverPath.takeIf { it.isNotEmpty() }?.let { File(it) }?.takeIf { Mp3Converter.isOwnCover(c, it) },
                            ).ifEmptyCover(c, job.id)
                            if (opus) {
                                val r = OpusRoute.convert(
                                    c, job.id, src, o,
                                    OpusRoute.Spec(spec.title, spec.artist, cover, lyrics, spec.album, spec.track, spec.trackTotal),
                                    isCancelled = { !stillWanted() },
                                    onProgress = { p -> NativeCore.nativeMuxProgress(job.id, p) },
                                )
                                Log.i(TAG, "opus ${job.id}: ${r.bytes / 1024} KiB via ${r.route}")
                                LateCoverWorker.saved(c, job.id, o, cover.isNotEmpty())
                                com.maglev.engine.videosites.LyricsStaging.saved(c, job.id, o)
                            } else {
                                val r = Mp3Route.convert(
                                    c, job.id, src, o,
                                    Mp3Converter.Spec(spec.kbps, spec.title, spec.artist, cover, lyrics, spec.album, spec.track, spec.trackTotal),
                                    isCancelled = { !stillWanted() },
                                    onProgress = { p -> NativeCore.nativeMuxProgress(job.id, p) },
                                )
                                Log.i(TAG, "mp3 ${job.id}: ${r.bytes / 1024} KiB via ${r.route}")
                                LateCoverWorker.saved(c, job.id, o, cover.isNotEmpty())
                                com.maglev.engine.videosites.LyricsStaging.saved(c, job.id, o)
                            }
                        } finally {
                            mp3Slot.release()
                        }
                        false
                    },
                )
                // A finished conversion no longer needs its picture; a failed one keeps it for Retry.
                if (outcome == MuxOutcome.JOINED && c != null) Mp3Converter.deleteCover(c, job.convert?.coverPath)
                // The download was removed, or Rust couldn't be told: let the next poll try again if it still waits.
                if (outcome == MuxOutcome.NOT_REPORTED) muxTracker.release(job.id)
                pollNow()
            }
        }
    }

    /**
     * Saves an M4A download's sound with its tags (title, artist, album, track number, cover) through [M4aRoute]. No
     * decoder runs, so it doesn't wait for the conversion slot. Without tags it saves the sound as before tags existed.
     * True when the downloaded part itself was moved into place (see [M4aRoute.Report.moved]).
     */
    private fun saveM4a(c: Context?, id: String, src: File, o: File, spec: AudioConvert, audioLanguage: String?): Boolean {
        // No context, no temp-file route: fail as MP3 and Opus do, rather than write the real name in place.
        if (c == null) throw StreamMuxer.MuxException(StreamMuxer.failedMessage(true))
        // Only a picture Maglev made for this download is read; anything else is ignored.
        val cover = Mp3Converter.prepareCover(
            spec.coverPath.takeIf { it.isNotEmpty() }?.let { File(it) }?.takeIf { Mp3Converter.isOwnCover(c, it) },
        ).ifEmptyCover(c, id)
        val r = M4aRoute.convert(
            c, id, src, o,
            M4aRoute.Spec(spec.title, spec.artist, spec.album, spec.track, cover, com.maglev.engine.videosites.LyricsStaging.forEmbed(c, id), spec.trackTotal),
            spec.asIs, audioLanguage,
            isCancelled = { !muxTracker.isWaiting(id) },
            onProgress = { p -> NativeCore.nativeMuxProgress(id, p) },
        )
        Log.i(TAG, "m4a $id: ${r.bytes / 1024} KiB via ${r.route}, tagged ${r.tagged}")
        LateCoverWorker.saved(c, id, o, cover.isNotEmpty() && r.tagged)
        com.maglev.engine.videosites.LyricsStaging.saved(c, id, o)
        return r.moved
    }

    private fun ByteArray.ifEmptyCover(c: Context, id: String): ByteArray =
        if (isNotEmpty()) this else LateCoverWorker.prepared(c, id)

    /** The preflight and the actual add must use the same destination, including the sort override. */
    private fun downloadDestination(c: Context?, opts: MutableMap<String, Any?>): String? {
        val explicit = !(opts["folder"] as? String).isNullOrBlank()
        val target = if (!explicit && c != null) StorageManager.activeTarget(c) else null
        if (target != null) opts["folder"] = target.path
        if (opts["sort"] == null) opts["sort"] = if (explicit) false else currentSortEnabled()
        // Use the selected tree for staged delivery and any interactive lookup. Ignore caller-supplied identities.
        opts.remove("duplicate_tree")
        opts.remove("duplicate_staged")
        if (c == null) return null
        val folder = opts["folder"] as? String ?: return null
        if (!StorageManager.isStagingPath(c, folder)) return null
        opts["duplicate_staged"] = true
        val tree = target?.treeUri ?: StorageManager.selectedDownloadTree(c, folder) ?: return null
        opts["duplicate_tree"] = DownloadTree.key(tree)
        return tree
    }

    /** The staging directory need not contain a file already in the user's picked folder. */
    private fun stagedConflict(c: Context, tree: String, relative: String, open: String?): Map<String, Any?>? {
        return try {
            val file = SafStorageManager.findInTree(c, Uri.parse(tree), relative)?.takeIf { it.isFile } ?: return null
            val name = relative.substringAfterLast('/')
            val identity = "${file.uri}|${file.length()}|${file.lastModified()}|$relative"
            val ticket = java.util.UUID.nameUUIDFromBytes(identity.toByteArray()).toString()
            if (open != null) {
                if (open != ticket) return Json.failure("INVALID_STATE", "The file changed. Check again.")
                return openOutcome(FileActions.openUri(c, file.uri, name))
            }
            // The provider owns the document. Copy-on-complete already chooses a free name.
            mapOf("ok" to true, "conflict" to mapOf(
                "state" to "file", "name" to name, "ticket" to ticket,
                "replaceable" to false, "resumable" to false,
            ))
        } catch (_: Exception) {
            Json.failure("INVALID_STATE", "Check access to the folder.")
        }
    }

    /** Opening an untracked file requires a second lookup. Never accept a caller-supplied file path to open. */
    fun downloadConflict(url: String, options: Map<String, Any?>): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val opts = LinkedHashMap(Json.snakeify(options) as Map<String, Any?>)
        CoverFetch.consume(opts)
        opts["duplicate_action"] = "check"
        val tree = downloadDestination(c, opts)
        return checkDownload(c, url, opts, opts["open_ticket"] as? String, tree)
    }

    private fun checkDownload(c: Context, url: String, opts: Map<String, Any?>, open: String?, tree: String?): Map<String, Any?> {
        if (opts["duplicate_staged"] == true && tree == null) return Json.failure("INVALID_STATE", "Pick the folder again.")
        val raw = call { NativeCore.nativeDownloadConflict(url, Json.toJson(opts)) }
        if (!isOk(raw)) return raw
        val res = raw - "lookup"
        val hit = res["conflict"] as? Map<*, *>
        val relative = raw["lookup"] as? String
        // A provider document outranks a URL or a reservation in another tree.
        if (relative != null && tree != null) {
            stagedConflict(c, tree, relative, open)?.let {
                return if (open == null && isOk(it)) it + ("plan" to res["plan"]) else it
            }
        }
        if (open != null) {
            if (hit == null || hit["ticket"] != open || hit["state"] != "file") {
                return Json.failure("INVALID_STATE", "The file changed. Check again.")
            }
            return openOutcome(FileActions.open(c, hit["folder"] as String, hit["name"] as String))
        }
        if (hit == null) return res
        val id = hit["id"] as? String
        val visible = hit.entries.associate { it.key.toString() to it.value } - "folder"
        if (id != null && hit["state"] != "staging" && DownloadNoticeModel.keyOfDownload(id) in NotStarted.marks(c)) {
            return res + ("conflict" to (visible + mapOf("state" to "queued", "resumable" to false, "replaceable" to false)))
        }
        return res + ("conflict" to visible)
    }

    fun addDownload(url: String, options: Map<String, Any?>): Map<String, Any?> {
        val c = requireCtx()
        val opts = LinkedHashMap(Json.snakeify(options) as Map<String, Any?>)
        val artwork = CoverFetch.consume(opts)
        val queued = takeQueued(opts)
        // Saved with the row, so a start puts back a mark that Android closed Maglev too early to save (NotStarted.repair).
        if (queued) opts["queued"] = true
        val rawFolder = opts["folder"] as? String
        if (c != null && !rawFolder.isNullOrBlank() && !StorageManager.pickedWritable(c, rawFolder)) {
            return Json.failure("STORAGE_UNAVAILABLE", "Pick the folder again.")
        }
        val tree = downloadDestination(c, opts)
        if (c != null && opts["duplicate_staged"] == true) {
            if (tree == null || !StorageManager.bindDownloadTree(c, tree)) {
                return Json.failure("STORAGE_UNAVAILABLE", "Pick the folder again.")
            }
            setTargetFree(null).let { if (!isOk(it)) return it }
        }
        if (c != null && opts["duplicate_action"] == "check" && opts["duplicate_staged"] == true) {
            val checked = checkDownload(c, url, opts, null, tree)
            if (!isOk(checked)) return checked
            if (checked["conflict"] is Map<*, *>) return Json.failure("DUPLICATE", "Check this file again.")
        }
        // A playlist's number ("01 - ") goes in front of the name the caller built, whatever route built it (a video, a
        // stream, a joined pair or a sound), so every route numbers the same way.
        (opts.remove("name_prefix") as? String)?.takeIf { it.isNotEmpty() }?.let { prefix ->
            (opts["name"] as? String)?.let { opts["name"] = prefix + it }
        }
        // A link download that names no count (the Quick card, playlists, the browser batch, feeds) uses the Parts
        // setting. Only link downloads read `segments` (torrents ignore it), so the default belongs here.
        // A stream or a joined pair is fetched in chunks by the stream code, which takes no count of connections.
        if (opts["stream"] == null && opts["parts"] == null) {
            if (opts["segments"] == null) {
                opts["segments"] = com.maglev.engine.share.QuickSharePrefs.downloadParts(c)
            } else {
                com.maglev.engine.share.QuickSharePrefs.validDownloadParts(opts["segments"])?.let { opts["segments"] = it }
            }
        } else if (c != null && opts["stream_chunks"] == null) {
            opts["stream_chunks"] = com.maglev.engine.share.QuickSharePrefs.streamChunks(c)
        }
        // A sound file's cover is copied to a file of this download's own: the caller may hand over the shared
        // thumbnail, which the list still shows after the download is gone and which another download may use too.
        // What a video carries inside its file is kept by Kotlin, not the engine: it is only read when the video is joined.
        val videoTags = opts.remove("video_tags") as? Map<*, *>
        var ownCover: String? = null
        if (c != null && (opts["audio_format"] == "mp3" || opts["audio_format"] == "opus" || opts["audio_format"] == "m4a")) {
            ownCover = Mp3Converter.adoptCover(c, opts["audio_cover_path"] as? String)
            if (ownCover != null) opts["audio_cover_path"] = ownCover else opts.remove("audio_cover_path")
        }
        // The lyrics hints (`lyrics_captions`, `lyrics_track`, `lyrics_artist`, `lyrics_private`) are Kotlin's alone; Rust has no use for them.
        val lyricsOpts = HashMap(opts)
        opts.keys.removeAll { it.startsWith("lyrics_") }
        val res = admitting {
            copying.startRows(copyTargets(opts["folder"] as? String, tree)) {
                val (added, optsJson, pausesBefore) = copying.changeRows {
                    // A link from a video-site read (`fromRead`) gets the cookies yt-dlp's read set for it (TikTok refuses its links
                    // without them). Any other add, even of the same link, gets none.
                    com.maglev.engine.videosites.ReadCookies.addTo(opts, url)
                    // Rust's add and the mark are one step, as in addTorrent. The add only saves the record and starts the check.
                    val pausesBefore = pauseAlls.get()
                    val optsJson = Json.toJson(opts)
                    val added = NotStarted.held {
                        val added = call { NativeCore.nativeAddDownload(url, optsJson) }
                        if (c != null && isOk(added) && added["refresh_link"] != true) {
                            (added["id"] as? String)?.let { NotStarted.onAdded(c, DownloadNoticeModel.keyOfDownload(it), queued) }
                        }
                        added
                    }
                    Triple(added, optsJson, pausesBefore)
                }
                val waitingId = (added["id"] as? String)?.takeIf { isOk(added) && added["refresh_link"] == true }
                if (waitingId != null) {
                    val paused = opts["paused"] == true
                    // A plain add is you starting it: `start` tells Rust so, and a download you paused before the restart that lost
                    // its link runs instead of pausing again (Rust re-pauses it for the app's own page read only).
                    val linkJson = if (paused) optsJson else Json.toJson(LinkedHashMap(opts).apply { put("start", true) })
                    giveWaitingLink(c, waitingId, url, linkJson, paused, pausesBefore)
                } else {
                    added
                }
            } ?: cleanupBusy()
        }
        if (ownCover != null && !isOk(res) && c != null) Mp3Converter.deleteCover(c, ownCover)
        if (c != null && ownCover == null && artwork != null) {
            runCatching { CoverFetch.afterAdd(c, artwork, res) }
        }
        // A song's words are looked up while it downloads; the conversion waits a short while for them (see LyricsStaging).
        // Best effort: nothing about lyrics may turn an add that worked into a failed one.
        if (c != null && isOk(res)) (res["id"] as? String)?.let {
            try {
                com.maglev.engine.videosites.LyricsStaging.start(c, it, lyricsOpts)
            } catch (t: Throwable) {
                Log.w(TAG, "lyrics lookup not started: ${t.javaClass.simpleName}")
            }
        }
        if (videoTags != null && c != null && isOk(res)) (res["id"] as? String)?.let { com.maglev.engine.videosites.VideoEmbed.stage(c, it, videoTags) }
        pollNow()
        return res
    }

    /**
     * The link an add named is the one download [id] waits for (`needs_link`): nothing was added, and the download takes
     * the link. The refresh reads the network for up to a minute, so it runs after the add has let go of the Not started
     * lock.
     *
     * Added [paused] (Add to queue, or a paused playlist), it is not a start: Rust takes the link and pauses it in one
     * lock (`paused` is in [optsJson]), so the queue never starts it, and a Not started mark stays, so Start all still
     * takes it and Resume all still leaves it. Added plainly, it is a start and goes on from its bytes: the mark goes
     * first and on disk, as in [clearedFirst], and comes back when the refresh fails. [optsJson] then carries `start`,
     * so Rust doesn't pause again a download you had paused before the restart that lost its link. A Pause all tapped since
     * [pausesBefore] pauses it again; that pause is one Resume all undoes.
     */
    private fun giveWaitingLink(c: Context?, id: String, url: String, optsJson: String, paused: Boolean, pausesBefore: Long): Map<String, Any?> {
        val key = DownloadNoticeModel.keyOfDownload(id)
        val hadMark = c != null && !paused && NotStarted.clearNow(c, key)
        val refreshed = call { NativeCore.nativeRefreshDownloadUrl(id, url, optsJson) }
        if (!isOk(refreshed)) {
            if (hadMark && c != null) NotStarted.restore(c, key)
            return refreshed
        }
        val forAll = !paused && pauseAlls.get() != pausesBefore
        if (forAll && isOk(call { NativeCore.nativePauseDownload(id) })) hostPauseAll.remember(setOf(key))
        return linkedMapOf("ok" to true, "id" to id, "refreshed" to true)
    }

    fun pauseDownload(id: String) = call { NativeCore.nativePauseDownloadByHand(id) }.also {
        if (isOk(it)) dropPausedByAll(DownloadNoticeModel.keyOfDownload(id))
        pollNow()
    }
    /** All rows in one backup receipt attempt use the Pause all count from its tap. */
    fun restoreStartAllowed(pausesBefore: Long): Boolean =
        !stopping.get() && pauseAlls.get() == pausesBefore

    fun restoreQueueAllowed(c: Context, id: String, pausesBefore: Long): Boolean =
        restoreStartAllowed(pausesBefore) && !videoHeld(c, id)

    /** Download again keeps the ID. Hold its mutation lock until native admission returns. */
    fun resumeRestoredDownload(id: String, instance: String, allowed: () -> Boolean): Map<String, Any?> {
        if (!allowed()) return Json.failure("BUSY", "The restored downloads are paused.")
        refreshTargetSpace().let { if (!isOk(it)) return it }
        return admitting {
            withDownloadStart(id) {
                copying.changeRows {
                    val list = call { NativeCore.nativeListTorrents() }
                    if (!isOk(list)) return@changeRows list
                    val row = Json.list(list["downloads"]).firstOrNull { it["id"] == id }
                    if (!RemovalIdentity.matches(instance, row?.get("transferInstance") as? String)) {
                        return@changeRows Json.failure("NOT_FOUND", "That restored download is gone.")
                    }
                    val key = DownloadNoticeModel.keyOfDownload(id)
                    val res = clearedFirst(key, consumeOnSuccess = { it["started"] == true }) {
                        // listWithMarks takes this same lock. A later pause snapshot must see the admission.
                        if (!allowed()) return@clearedFirst Json.failure("BUSY", "This list is paused.")
                        call { NativeCore.nativeResumeRestoredDownload(id, instance) }
                    }
                    if (isOk(res) && res["started"] == true) dropPausedByAll(key)
                    res
                }
            }
        }.also { pollNow() }
    }

    fun resumeDownload(id: String): Map<String, Any?> {
        refreshTargetSpace().let { if (!isOk(it)) return it }
        val key = DownloadNoticeModel.keyOfDownload(id)
        return admitting {
            withDownloadStart(id) { clearedFirst(key) { call { NativeCore.nativeResumeDownload(id) } } }
        }.also {
            // A failed resume leaves it paused, so Pause all's list must still name it.
            if (isOk(it)) dropPausedByAll(key)
            pollNow()
        }
    }

    /**
     * A finished torrent whose staged copy was freed when it stopped sharing has its files only in the user's folder,
     * so it can't share again (turning Stop when done off doesn't change that). An exact restored receipt can
     * settle once this is confirmed. Manual Resume tells the user why the torrent stays done.
     */
    private fun freedAtStopRefusal(
        id: String,
        settleConfirmed: (() -> Map<String, Any?>)? = null,
    ): Map<String, Any?>? {
        val c = ctx ?: return null
        if (!StorageManager.freedAtStop(c, id) &&
            id !in prefs(c).getStringSet(stagedFreeWitnessKey, emptySet()).orEmpty()) return null
        val stopped = if (id in freeingAtStop) null else stillFreedAtStop(c, id)
        // Pause all changes why the torrent is paused, not where its files are, so the files have the last word.
        val evidence = if (stopped == false) stagedDataGone(id) else stopped
        if (evidence == false) {
            stagedFreeWitness(c, id, false)
            StorageManager.clearFreedAtStop(c, id)
            return null
        }
        return if (evidence == null) {
            Json.failure("FILES_MISSING", "Maglev couldn't confirm the staged files. Try Recheck.")
        } else {
            settleConfirmed?.invoke()
                ?: Json.failure("FILES_MISSING", "Its files were moved to your folder when it finished, so it can't share any more.")
        }
    }

    private fun stillFreedAtStop(c: Context, id: String): Boolean? {
        val detail = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(detail)) return null
        return stagedFilesMissing(detail["snapshot"] as? Map<*, *>, detail["files"],
            isStaging = { StorageManager.isStagingPath(c, it) }, exists = ::stagedFileExists)
    }

    private fun stagedDataGone(id: String): Boolean? {
        val c = ctx ?: return null
        val detail = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(detail)) return null
        return stagedDataGone(detail["snapshot"] as? Map<*, *>, detail["files"],
            isStaging = { StorageManager.isStagingPath(c, it) }, exists = ::stagedFileExists)
    }

    /** Null when the look itself failed, which says nothing about the file. */
    private fun stagedFileExists(folder: String, rel: String): Boolean? = try {
        android.system.OsConstants.S_ISREG(android.system.Os.stat(File(folder, rel).path).st_mode)
    } catch (e: android.system.ErrnoException) {
        if (e.errno == android.system.OsConstants.ENOENT || e.errno == android.system.OsConstants.ENOTDIR) false else null
    } catch (_: SecurityException) {
        null
    }

    /** Persist a manual Pause before asking Rust, even if the native reply will fail. */
    fun pauseTorrent(id: String): Map<String, Any?> {
        val key = DownloadNoticeModel.keyOfTorrent(id)
        if (!hostPauseAll.pauseImportByHand(key)) return importSaveFailure()
        val res = call { NativeCore.nativePauseByHand(id) }
        pollNow()
        return if (isOk(res) && !hostPauseAll.forget(setOf(key))) importSaveFailure() else res
    }

    /** Resume one torrent by hand. */
    fun resumeTorrent(id: String): Map<String, Any?> {
        stagedImportBusy(id)?.let { return it }
        refreshTargetSpace().let { if (!isOk(it)) return it }
        val key = DownloadNoticeModel.keyOfTorrent(id)
        return admitting {
            withTorrentStart(id) {
                freedAtStopRefusal(id) ?: clearedFirst(key) { call { NativeCore.nativeResume(id) } }
            }
        }.also {
            if (isOk(it)) dropPausedByAll(key)
            pollNow()
        }
    }

    /** Only the import worker may check a torrent while its staging files are being prepared. */
    fun recheckTorrent(id: String): Map<String, Any?> = admitting {
        withTorrentStart(id) {
            stagedImportBusy(id, userRecheck = true) ?: call { NativeCore.nativeRecheck(id, true) }
        }
    }.also { pollNow() }

    fun resumeRestoredTorrent(id: String, instance: String, allowed: () -> Boolean): Map<String, Any?> {
        if (!allowed()) return Json.failure("BUSY", "The restored torrents are paused.")
        refreshTargetSpace().let { if (!isOk(it)) return it }
        return admitting {
            withTorrentStart(id) {
                copying.changeRows {
                    // Protect the Kotlin marks from a concurrent add or remove. Rust still checks its own row in JNI.
                    restoreTorrentRefusal(id, instance)?.let { return@changeRows it }
                    val key = DownloadNoticeModel.keyOfTorrent(id)
                    val res = clearedFirst(key, consumeOnSuccess = { it["started"] == true }) {
                        if (!allowed()) return@clearedFirst Json.failure("BUSY", "The restored torrents are paused.")
                        freedAtStopRefusal(id) {
                            call { NativeCore.nativeResumeRestoredTorrent(id, instance, true) }
                        } ?: call { NativeCore.nativeResumeRestoredTorrent(id, instance, false) }
                    }
                    if (isOk(res) && res["started"] == true) dropPausedByAll(key)
                    res
                }
            }
        }.also { pollNow() }
    }

    fun recheckRestoredTorrent(id: String, instance: String): Map<String, Any?> = admitting {
        withTorrentStart(id) {
            restoreTorrentRefusal(id, instance) ?: call { NativeCore.nativeRecheckRestoredTorrent(id, instance) }
        }
    }.also { pollNow() }

    private fun restoreTorrentRefusal(id: String, instance: String): Map<String, Any?>? {
        val key = DownloadNoticeModel.keyOfTorrent(id)
        fun importing() = hostPauseAll.isImporting(key) || hostPauseAll.importIsActive(key)
        fun preparingFiles() =
            Json.failure("UNSUPPORTED", "Maglev is preparing this torrent's files. Try again in a moment.")

        // A staged recheck can detach the handle or hide its identity while detail is being read.
        if (importing()) return preparingFiles()
        val detail = call { NativeCore.nativeGetDetail(id) }
        if (importing()) return preparingFiles()
        if (!isOk(detail)) return detail
        val snapshot = detail["snapshot"] as? Map<*, *> ?: return cleanupBusy()
        val foundInstance = snapshot["backup_instance_id"] as? String ?: return cleanupBusy()
        if (instance.isEmpty() || foundInstance != instance) {
            return Json.failure("NOT_FOUND", "This torrent is no longer here.")
        }
        return if (needsStagingRecovery(id, snapshot)) preparingFiles() else null
    }

    /** Resume one torrent and exempt it from the rule pauses. */
    fun resumeAnyway(id: String): Map<String, Any?> {
        stagedImportBusy(id)?.let { return it }
        return resumeExempt(DownloadNoticeModel.keyOfTorrent(id), id) { NativeCore.nativeResumeAnyway(id) }
    }

    /** The same for a link download. */
    fun resumeDownloadAnyway(id: String): Map<String, Any?> {
        return resumeExempt(DownloadNoticeModel.keyOfDownload(id), downloadId = id) { NativeCore.nativeResumeDownloadAnyway(id) }
    }

    /**
     * The exempt item is real work. `setWanted(true)` clears an earlier user stop, and the next poll counts the
     * running item, which starts the service (`ensureServiceStarted`) even while the schedule had it down.
     */
    private fun resumeExempt(key: String, torrentId: String? = null, downloadId: String? = null, block: () -> String): Map<String, Any?> {
        refreshTargetSpace().let { if (!isOk(it)) return it }
        val res = admitting {
            when {
                torrentId != null -> withTorrentStart(torrentId) { freedAtStopRefusal(torrentId) ?: call(block) }
                downloadId != null -> withDownloadStart(downloadId) { call(block) }
                else -> call(block)
            }
        }
        if (isOk(res)) {
            forgetPausedByAll(key)
            ctx?.let { setWanted(it, true) }
        }
        pollNow()
        return res
    }
    fun retryDownload(id: String): Map<String, Any?> {
        refreshTargetSpace().let { if (!isOk(it)) return it }
        ctx?.let { AutoRetry.reset(it, id) } // a retry by hand starts the automatic count again
        joinTries.end(id)
        val list = call { NativeCore.nativeListTorrents() }
        val d = Json.list(list["downloads"]).firstOrNull { it["id"] == id }
        if (d != null && d["state"] == "finished") return downloadAgain(id, d)
        // A download added with Add to queue whose link check failed is still an add that ends paused, so a retry alone
        // would put it back under Not started. Trying again is a start by hand: the mark goes first, and a resume on top
        // lets it run.
        val res = admitting {
            withDownloadStart(id) {
                clearedFirst(DownloadNoticeModel.keyOfDownload(id)) { hadMark ->
                val retried = call { NativeCore.nativeRetryDownload(id, false) }
                if (hadMark && isOk(retried) && retried["held"] != true) call { NativeCore.nativeResumeDownload(id) }
                retried
            }
            }
        }
        pollNow()
        return res
    }

    /**
     * Download again for a finished download whose file was deleted outside Maglev. It looks at the file once more
     * first, so a file restored since the last check is never downloaded a second time under a free name. The copy
     * markers go, so the new file is copied into the custom folder again; Rust then starts from 0 under the same name.
     */
    private fun downloadAgain(id: String, d: Map<String, Any?>): Map<String, Any?> = changeFile(id) {
        val transferInstance = (d["transferInstance"] as? String)?.takeIf { it.isNotBlank() }
            ?: return@changeFile staleTransfer()
        val c = requireCtx() ?: return@changeFile Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        when (lookAtDownload(c, id, d)) {
            DownloadFileCheck.Seen.PRESENT -> {
                if (missingDownloads.remove(id)) forceEmit = true
                pollNow()
                return@changeFile Json.failure("INVALID_STATE", "The file is still there")
            }
            DownloadFileCheck.Seen.UNKNOWN ->
                return@changeFile Json.failure("STORAGE_UNAVAILABLE", "Maglev can't reach that folder right now")
            DownloadFileCheck.Seen.ABSENT -> {}
        }
        val key = DL_PREFIX + id
        val res = admitting {
            withDownloadStart(id) {
                copying.changeRows {
                    if (!RemovalIdentity.matches(transferInstance, transferInstanceOf(id, download = true))) return@changeRows staleTransfer()
                    preservePublication(c, id, key)
                    val retried = call { NativeCore.nativeDownloadAgain(id, transferInstance) }
                    if (isOk(retried)) copying.retire(key, false) {
                        synchronized(downloadReceiptLock) {
                            forgetCopyGeneration(c, key)
                            StorageManager.clearCopied(c, key)
                            StorageManager.clearMovedTo(c, key)
                        }
                        mediaScanned.remove(key)
                        forgetCopyFailure(key)
                        missingDownloads.remove(id)
                    }
                    retried
                }
            }
        }
        pollNow()
        res
    }

    /** The capacity lock must never acquire the governance monitor. A new pass invalidates the captured reference. */
    private fun retryInputsCurrent(inputs: GovernanceInputs, epoch: Long): Boolean =
        governanceInputsCurrent(inputs) && governanceInputs === inputs && shutdownEpoch.get() == epoch

    /** Under the governance monitor, a retry requires a current pass with every hold confirmed clear. */
    private fun governanceBlocked(inputs: GovernanceInputs, epoch: Long): Boolean =
        lastAllowed[REASON_STARTUP] != true || NetworkRules.holdsLinks(lastAllowed) ||
            !retryInputsCurrent(inputs, epoch) || !releaseInputsCurrent(inputs)

    /**
     * Automatic retry of one link download (AutoRetry worker). Starts the engine in this process when needed.
     * Returns true when a retry was started, false when there was nothing to retry, and null when a rule blocks
     * transfers right now (the worker tries again later).
     */
    suspend fun autoRetryDownload(id: String): Boolean? {
        // Read before waiting for the control thread: a Shut down that runs first must keep the engine stopped.
        val epoch = shutdownEpoch.get()
        return kotlinx.coroutines.withContext(control) { retryOnControl(id, epoch) }
    }

    private fun retryOnControl(id: String, epoch: Long): Boolean? {
        val c = ctx ?: return false
        if (!AutoRetry.enabled(c)) return false
        if (RestartPolicy.decide(RestartPrefs.input(c).copy(activeTorrents = RestartPolicy.UNKNOWN_COUNT)) == RestartDecision.StayStopped) {
            return false
        }
        if (!initialized && !isOk(ensureStartedSince(epoch))) return null
        val inputs = governanceInputs ?: return null
        val list = call { NativeCore.nativeListTorrents() }
        if (!isOk(list)) return null
        val links = Json.list(list["downloads"])
        val d = links.firstOrNull { it["id"] == id }
        if (d == null) {
            AutoRetry.forget(c, id)
            return false
        }
        if (!AutoRetry.retryable(d)) return false
        synchronized(this) {
            if (!retryInputsCurrent(inputs, epoch)) return null
            retryUnconfirmedGovernance()
            if (governanceBlocked(inputs, epoch)) return null
        }
        if (!isOk(refreshTargetSpace { releaseInputsCurrent(inputs) && shutdownEpoch.get() == epoch })) return null
        val folder = d["folder"] as? String
        val tree = folder?.let { stagedDownloadTree(c, d, id, it, links) }
        val targets = copyTargets(folder, tree) + "row:$DL_PREFIX$id"
        return synchronized(this) {
            if (governanceBlocked(inputs, epoch)) return null
            val chargeIfAllowed = {
                if (governanceBlocked(inputs, epoch)) false else {
                    AutoRetry.countRound(c, id)
                    true
                }
            }
            val res = copying.startRows(targets) {
                chargeIfAllowed.admitIfReady { NativeCore.nativeRetryDownload(id, true) }
            } ?: return null
            pollNow()
            isOk(res)
        }
    }
    fun removeDownload(id: String, deleteFiles: Boolean, transferInstance: String): Map<String, Any?> =
        removeDownload(id, deleteFiles, transferInstance, onlyUnfinished = false)

    // Keep a folder snapshot from straddling a receipt write or clear. Provider work runs outside this lock.
    private val downloadReceiptLock = Any()

    /** Keep removal and phone recovery from consuming the same source or clearing each other's record. */
    private inline fun changeFile(
        id: String, request: RemovalRequest? = null, action: () -> Map<String, Any?>,
    ): Map<String, Any?> {
        val change = copying.beginFileChange(id, request)
            ?: return Json.failure("INVALID_STATE", "This file is already being moved or removed.")
        return try { action() } finally { copying.endFileChange(id, change) }
    }

    /**
     * [onlyUnfinished]: Cancel from a download's own notification, which may still show a moment after the download
     * finished. The engine then refuses, under the same lock the finish takes, and the finished file stays.
     */
    private fun removeDownload(
        id: String,
        deleteFiles: Boolean,
        transferInstance: String,
        onlyUnfinished: Boolean,
        request: RemovalRequest? = null,
    ): Map<String, Any?> = changeFile(id, request) {
        val c = ctx
        val key = DL_PREFIX + id
        val markKey = DownloadNoticeModel.keyOfDownload(id)
        var cleanupConfirmed = true
        var reservation: CopyOwners.Cleanup? = null
        var retired = false
        // False too when another download needs the saved file. Removing this one then leaves it.
        val requestedDelete = deleteFiles
        @Suppress("NAME_SHADOWING") var deleteFiles = requestedDelete
        try {
            // A poll with the old row must reserve its copy before removal checks for a worker.
            val res = synchronized(pollLock) {
                copying.changeRows {
                    if (request != null && !request.canAttempt(key)) return@changeRows cleanupBusy()
                    if (!RemovalIdentity.matches(transferInstance, transferInstanceOf(id, download = true))) return@changeRows staleTransfer()
                    val paths = transferTargets(id, download = true).toMutableSet()
                    if (c != null) {
                        StorageManager.movedTo(c, key)?.let { paths.add(cleanupFileTarget(File(it))) }
                        val uri = StorageManager.copiedUri(c, key) ?: StorageManager.pendingFinal(c, key)?.doc
                        uri?.let { Uri.parse(it).authority }?.let { authority ->
                            if (authority != "com.android.externalstorage.documents" || paths.none { it.startsWith("file:") }) {
                                paths.add("opaque:$authority")
                            }
                        }
                    }
                    reservation = copying.reserveRemoval(request, paths, key)
                        ?: return@changeRows cleanupBusy()
                    if (deleteFiles && !onlyUnfinished && c != null) {
                        val saved = listOfNotNull(StorageManager.movedTo(c, key), StorageManager.copiedUri(c, key)?.let {
                            SafStorageManager.documentToPosixPath(Uri.parse(it), android.os.Environment.getExternalStorageDirectory().absolutePath)
                        })
                        val shared = filesInUse(id, saved, savedElsewhere(id))
                            ?: return@changeRows Json.failure("STORAGE_UNAVAILABLE", "Couldn't check whether another download uses this file. Try again.")
                        deleteFiles = shared.isEmpty()
                    }
                    if (deleteFiles && !onlyUnfinished && c != null) {
                        // Asked while the download is still in the list, as the engine does for a file of its own.
                        val moved = StorageManager.movedTo(c, key)?.let { File(it) }?.takeIf { it.isFile }?.parent
                        if (moved != null && allFilesOff() && com.maglev.engine.storage.AllFilesAccess.closed(moved)) {
                            return@changeRows Json.failure("ALL_FILES_ACCESS_OFF", "Maglev needs access to your files to delete this one. Allow it, then try again.")
                        }
                    }
                    clearedFirst(markKey) {
                        if (!onlyUnfinished && c != null) preservePublication(c, id, key)
                        if (onlyUnfinished && !unfinishedDownload(id)) {
                            return@clearedFirst Json.failure("INVALID_STATE", "That download is no longer unfinished.")
                        }
                        var recordedHere = false
                        var deleteCurrentFile = false
                        if (deleteFiles && c != null) {
                            val copiedUri = StorageManager.copiedUri(c, key)
                            val needsEvidence = !RemovalIdentity.linkCleanupConfirmed(
                                true, reservation?.work != null, copiedUri, StorageManager.movedTo(c, key),
                                StorageManager.pendingFinal(c, key) != null,
                            )
                            // Rollback has no request. A copied or moved download may still point at staging.
                            deleteCurrentFile = request != null && !onlyUnfinished && !needsEvidence
                            // A pending temp survives a crash between native removal and receipt retirement.
                            if (needsEvidence && key !in StorageManager.cancelledCopyDeletes(c)) {
                                if (!StorageManager.rememberCancelledCopyDelete(c, key, copiedUri)) {
                                    return@clearedFirst Json.failure("STORAGE_UNAVAILABLE", "Couldn't record the file removal. Try again.")
                                }
                                recordedHere = true
                            }
                        }
                        if (request != null && !request.admit(key)) {
                            if (recordedHere && c != null) StorageManager.forgetCancelledCopyDelete(c, key)
                            return@clearedFirst cleanupBusy()
                        }
                        val result = call { NativeCore.nativeRemoveDownloadInstance(id, deleteFiles, transferInstance, onlyUnfinished, deleteCurrentFile, savedElsewhere(id)) }
                        if (recordedHere && c != null && !isOk(result) && !nativeReplyMayHaveApplied(result)) {
                            StorageManager.forgetCancelledCopyDelete(c, key)
                        }
                        if (isOk(result)) copying.retire(key, deleteFiles) {
                            cleanupConfirmed = deleteFiles == requestedDelete && result["files_unconfirmed"] != true
                            retired = true
                            request?.nativeRemoved = true
                            synchronized(downloadReceiptLock) {
                                if (c != null) {
                                    val copiedUri = StorageManager.copiedUri(c, key)
                                    val movedPath = StorageManager.movedTo(c, key)
                                    val pending = StorageManager.pendingFinal(c, key) != null
                                    val auxiliaryConfirmed = RemovalIdentity.linkCleanupConfirmed(
                                        deleteFiles, reservation?.work != null, copiedUri, movedPath, pending,
                                    )
                                    cleanupConfirmed = cleanupConfirmed && auxiliaryConfirmed
                                    forgetCopyGeneration(c, key)
                                    StorageManager.clearCopied(c, key, preservePending = deleteFiles && pending)
                                    StorageManager.clearMovedTo(c, key)
                                }
                            }
                        }
                        result
                    }
                }
            }
            if (isOk(res)) {
                dropFinishedNotice(markKey, id)
                // Its MP3 cover picture goes too, not only after a finished conversion.
                c?.let { Mp3Converter.deleteCover(it, coverByDownload.remove(id)) }
                forgetCopyFailure(key)
                mediaScanned.remove(key)
                missingDownloads.remove(id)
                joinTries.end(id)
                // Its site subtitles, fetched or still being fetched, go with it.
                ctx?.let { com.maglev.engine.videosites.SubtitleStaging.discard(it, id) }
                // So does what was kept to put inside the video.
                ctx?.let { com.maglev.engine.videosites.VideoEmbed.discard(it, id) }
                // Placed sidecars use location-only receipts. They can make cleanup unconfirmed.
                if (c != null && !com.maglev.engine.videosites.SubtitleStaging.removePlaced(c, id, deleteFiles)) cleanupConfirmed = false
                // Its lyrics search and private staging go with it.
                ctx?.let { LateCoverWorker.discard(it, id) }
                ctx?.let { com.maglev.engine.videosites.LyricsStaging.discard(it, id) }
                if (c != null && !com.maglev.engine.videosites.LyricsStaging.removePlaced(c, id, deleteFiles)) cleanupConfirmed = false
                dropPausedByAll(markKey)
            }
            pollNow()
            if (!isOk(res) || cleanupConfirmed) res else removalCleanupUnconfirmed(requestedDelete)
        } finally {
            reservation?.let {
                if (retired) copying.finishCleanup(it) else copying.cancelCleanup(it)
            }
        }
    }

    fun refreshDownloadUrl(id: String, url: String, options: Map<String, Any?>): Map<String, Any?> {
        @Suppress("UNCHECKED_CAST")
        val opts = LinkedHashMap(Json.snakeify(options) as Map<String, Any?>)
        CoverFetch.consume(opts)
        // `start` is a plain add's own (giveWaitingLink): a link given here keeps a pause from before a restart.
        opts.remove("start")
        val interactive = opts["duplicate_ticket"] != null
        if (interactive) {
            val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
            val tree = downloadDestination(c, opts)
            if (opts["duplicate_staged"] == true) {
                if (tree == null || !StorageManager.bindDownloadTree(c, tree)) {
                    return Json.failure("INVALID_STATE", "Pick the folder again.")
                }
                setTargetFree(null).let { if (!isOk(it)) return it }
            }
        }
        val before = pauseAlls.get()
        com.maglev.engine.videosites.ReadCookies.addTo(opts, url)
        return admitting {
            val target = (opts["folder"] as? String)?.let { copyTargets(it) }.orEmpty()
            copying.startRows(transferTargets(id, download = true) + target) {
                call { NativeCore.nativeRefreshDownloadUrl(id, url, Json.toJson(opts)) }
            } ?: cleanupBusy()
        }.let { result ->
            if (interactive && isOk(result) && before == pauseAlls.get()) resumeDownload(id)
            else result.also { pollNow() }
        }
    }

    /** What saved passwords need of the downloader (browser/passwords/DownloadSignIn.kt). */
    internal val downloadSite: DownloadSite = object : DownloadSite {
        /** The answer can change what the download offers (`sessionWait`), so the list goes out again at once. */
        override fun asking(id: String) = call { NativeCore.nativeDownloadSignInAsking(id) }.also { pollNow() }

        override fun linkAsking(url: String, options: Map<String, Any?>) =
            call { NativeCore.nativeLinkSignInAsking(url, Json.toJson(Json.snakeify(options))) }

        /** A yes starts the download again, so it is admitted as a new link is. */
        override fun answer(id: String, origin: String, realm: String, username: String, password: ByteArray) = admitting {
            withDownloadStart(id) { call { NativeCore.nativeDownloadSignIn(id, origin, realm, username, password) } }
        }.also { pollNow() }
    }

    /** The user allows the typed host of a download that failed with LAN_ADDRESS. The caller retries afterwards. */
    fun allowLanHost(id: String) = call { NativeCore.nativeAllowLanHost(id) }

    /** The answer for a download that waits on a file already in its folder: keep, again, continue or start_over. */
    fun resolveExistingDownload(id: String, action: String) = admitting {
        withDownloadStart(id) {
            clearedFirst(DownloadNoticeModel.keyOfDownload(id)) { call { NativeCore.nativeResolveExistingDownload(id, action) } }
        }
    }.also { pollNow() }

    fun setDownloadLimits(id: String, limits: Map<String, Any?>) =
        call { NativeCore.nativeSetDownloadLimits(id, Json.toJson(Json.snakeify(limits))) }

    /** Torrents plus active link downloads: the list [summarize] and every service decision must use. */
    private fun allTransfers(
        torrents: List<Map<String, Any?>>,
        downloads: List<Map<String, Any?>>,
    ): List<Map<String, Any?>> = torrents + downloadsAsTransfers(downloads)

    /**
     * Downloads restored without their link (cookies and signed URLs live in memory only) sit in `needs_link`.
     * They hold no service, so say so once with a dismissible notification that opens the app. The count is
     * updated when it changes and the notification goes away when none are left.
     */
    private fun notifyNeedsLink(downloads: List<Map<String, Any?>>) {
        val c = ctx ?: return
        // A debrid file gets its link again from its job, so it never asks the user for one.
        val waiting = downloads.filter { it["state"] == "needs_link" && it["debrid_job_id"] == null }
        val count = waiting.size
        // The site stopped these for a check or a sign-in: they go on after you do that on its page, with no new link.
        val forYou = waiting.count { it["session_wait"] == "open" }
        if (count == needsLinkShown && forYou == needsYouShown) return
        needsLinkShown = count
        needsYouShown = forYou
        if (count > 0) Notifications.notifyNeedsLink(c, count, forYou) else Notifications.cancel(c, Notifications.ID_NEEDS_LINK)
    }

    /**
     * Active downloads in the shape [summarize] reads, so the service stays up and the notification shows them.
     * They have no `id`, so a single download never links to the torrent screen. Finished and failed ones are left out.
     */
    private fun downloadsAsTransfers(downloads: List<Map<String, Any?>>): List<Map<String, Any?>> =
        downloads.mapNotNull { d ->
            val state = when (d["state"]) {
                "downloading", "resolving", "verifying" -> "DOWNLOADING"
                "queued" -> "QUEUED"
                "paused" -> "PAUSED"
                else -> return@mapNotNull null
            }
            linkedMapOf<String, Any?>(
                "id" to null,
                "name" to d["name"],
                "state" to state,
                "paused_by" to d["paused_by"],
                "progress_bytes" to Json.long(d["downloaded"]),
                "total_bytes" to Json.long(d["size"]),
                "down_bps" to Json.long(d["down_bps"]),
                "up_bps" to 0L,
                "added_at" to Json.long(d["added_at"]),
                "eta_secs" to Json.long(d["eta"]),
                "finished" to false,
                "not_started" to (d["not_started"] == true),
            )
        }

    /** Notification and media scan on the edge to `finished`. The first poll after a restart never notifies. */
    /** The "Open" action of a finished download's notice: the copy Maglev made in the user's folder, else its staged path. */
    private fun openActionFor(c: Context, id: String, name: String, folder: String?, sortedInto: String?) = try {
        val uri = StorageManager.copiedUri(c, DL_PREFIX + id)?.let { Uri.parse(it) }
            ?: if (folder != null) viewUri(c, folder, name, DL_PREFIX + id, sortedInto) else null
        if (uri != null) Notifications.openFileAction(c, id, uri, SafStorageManager.intentMimeFor(name)) else null
    } catch (t: Throwable) { Log.w(TAG, "open action failed", t); null }

    /**
     * Writes the site subtitles of finished video downloads next to the video. When they could not be fetched or
     * written, the finished notice is posted again saying so: the video itself is fine.
     */
    private fun placeVideoSubtitles(downloads: List<Map<String, Any?>>, restoring: Boolean) {
        val c = ctx ?: return
        com.maglev.engine.videosites.VideoEmbed.sweep(c, downloads, restoring)
        com.maglev.engine.videosites.SubtitleStaging.place(c, downloads, { StorageManager.copiedUri(c, DL_PREFIX + it) ?: StorageManager.movedTo(c, DL_PREFIX + it) }) { d, note ->
            val id = d["id"] as? String ?: return@place
            val name = d["name"] as? String ?: id
            Notifications.notifyNote(c, id, name, openActionFor(c, id, name, d["folder"] as? String, d["sorted_into"] as? String), note)
        }
    }

    private fun detectDownloadCompletions(downloads: List<Map<String, Any?>>) {
        val c = ctx
        val done = ArrayList<Map<String, Any?>>()
        synchronized(prevDownloadState) {
            for (d in downloads) {
                val id = d["id"] as? String ?: continue
                val st = d["state"] as? String ?: continue
                val folder = d["folder"] as? String
                if (st == "finished" && awaitingPublication(c, DL_PREFIX + id, folder)) {
                    if (c != null) reportLostDestination(c, DL_PREFIX + id, folder, DownloadNoticeModel.keyOfDownload(id), id, d["name"] as? String ?: id) {
                        stagedDownloadTree(c, d, id, it, downloads)
                    }
                    prevDownloadState[id] = "copying"
                    continue
                }
                val key = DL_PREFIX + id
                val pending = st == "finished" && c != null && folder != null && folder.contains("/Staging") &&
                    StorageManager.deliveryPending(c, key, folder)
                if (st == "finished" && StorageManager.linkCompleted(prevDownloadState[id], pending)) done.add(d)
                prevDownloadState[id] = st
            }
            prevDownloadState.keys.retainAll(downloads.mapNotNull { it["id"] as? String }.toSet())
        }
        if (c == null) return
        for (d in done) {
            val id = d["id"] as? String ?: continue
            // A download that just finished wrote a new file; an older "file missing" no longer applies.
            missingDownloads.remove(id)
            val name = d["name"] as? String ?: id
            val folder = d["folder"] as? String
            val kind = if (d["from_read"] == true || d["site"] != null) DownloadNoticeModel.Kind.VIDEO else DownloadNoticeModel.Kind.LINK
            val key = DownloadNoticeModel.keyOfDownload(id)
            val lost = reportLostDestination(c, DL_PREFIX + id, folder, key, id, name) {
                stagedDownloadTree(c, d, id, it, downloads)
            }
            if (lost) continue
            batchDoneLock.register(key) {
                noticeBatch.recordSaved(key, name, Json.long(d["size"]), kind, SystemClock.elapsedRealtime())
                openActionFor(c, id, name, folder, d["sorted_into"] as? String)?.let { finishOpen[key] = it }
                if (folder != null) ioScope.launch { try { scanPaths(c, folder, listOf(name)) } catch (t: Throwable) { Log.w(TAG, "media scan failed", t) } }
            }
        }
    }

    // endregion

    // region storage

    @Volatile private var cachedTypeFolders: Triple<Any, DownloadTarget, List<Map<String, Any?>>>? = null

    private fun configuredTypeFolders(): List<Pair<String, String>> {
        val defaults = listOf(
            "videos" to "Videos",
            "music" to "Music",
            "documents" to "Documents",
            "archives" to "Archives",
            "apps" to "Apps",
            "images" to "Images",
            "other" to "Other",
        )
        val configured = if (NativeCore.loaded) {
            val eff = call { NativeCore.nativeGetEffectiveConfig() }
            (eff["sort_by_type"] as? Map<*, *>)?.get("folders") as? Map<*, *>
        } else {
            null
        }
        return defaults.map { (id, def) ->
            id to ((configured?.get(id) as? String)?.trim()?.takeIf { it.isNotEmpty() } ?: def)
        }
    }

    /** Null without onUnknown means the access check failed. Only the caller publishes or caches a result. */
    private fun probeTypeFolders(c: Context, target: DownloadTarget, refresh: Boolean, owner: Any, onUnknown: () -> Unit): List<Map<String, Any?>>? {
        val cached = cachedTypeFolders?.takeIf { !refresh && it.first === owner && it.second == target }?.third
        val tree = target.treeUri
        if (tree == null && cached != null) return cached
        val resolved = if (cached == null) configuredTypeFolders() else emptyList()
        if (tree != null) {
            val uri = android.net.Uri.parse(tree)
            return SafStorageManager.statusProbe.folders(
                tree = tree,
                cached = cached,
                onUnknown = onUnknown,
                hasGrant = { SafStorageManager.hasPersistedPermission(c, uri) },
                rootWritable = { SafStorageManager.isRootWritable(c, uri) },
                list = {
                    val usable = SafStorageManager.probeTypeFoldersUsable(c, uri, resolved.map { it.second })
                    usable?.let { byName ->
                        resolved.map { (id, name) ->
                            linkedMapOf("id" to id, "name" to name, "usable" to (byName[name] ?: true))
                        }
                    }
                },
            )
        }
        val rootDir = File(target.path)
        if (!rootDir.exists() || !rootDir.isDirectory || !rootDir.canWrite()) return emptyList()
        val children = rootDir.listFiles()
        return resolved.map { (id, name) ->
            val sub = children?.firstOrNull { it.name.equals(name, ignoreCase = true) } ?: File(rootDir, name)
            val usable = !sub.exists() || (sub.isDirectory && sub.canWrite())
            linkedMapOf("id" to id, "name" to name, "usable" to usable)
        }
    }

    fun storageStatus(probeTypes: Boolean = true, notify: Boolean = false): Map<String, Any?> {
        val c = ctx ?: return linkedMapOf("ok" to false, "code" to "ENGINE_UNAVAILABLE")
        val status = StorageManager.destinationStatus
        val owner = status.begin()
        val t = StorageManager.activeTarget(c)
        var unverified = false
        val folders = probeTypeFolders(c, t, probeTypes, owner.generation) { unverified = true }
        val safLost = t.treeUri != null && !unverified && folders == null
        val m = linkedMapOf<String, Any?>(
            "ok" to true,
            "path" to t.path,
            "fallback" to t.fallback,
            "safLost" to safLost,
            "safUnverified" to unverified,
            "mode" to t.mode,
            "uri" to t.treeUri,
            "displayName" to StorageManager.customName(c),
            "typeFolders" to folders.orEmpty(),
        )
        lastCopyError?.let { m["copyError"] = it }
        return status.publish(owner, m) {
            if (!unverified) cachedTypeFolders = folders?.let { Triple(owner.generation, t, it) }
            if (notify) emit("onStorageStatus", m)
        } ?: linkedMapOf("ok" to false, "code" to "ENGINE_UNAVAILABLE")
    }

    fun emitStorageStatus(probeTypes: Boolean = false) {
        storageStatus(probeTypes, notify = true)
    }

    /**
     * Once per process, removes the temp documents an interrupted SAF copy left behind. It deletes only the URIs Maglev
     * recorded when it created them, so it covers every folder the user ever picked and never touches a file by name.
     * The record is read here, before the caller starts any copy, so a copy of this run is never in it. The delete runs
     * in the background and copies do not wait for it.
     */
    private fun startSafTempSweep(c: Context) {
        if (!safSweepStarted.compareAndSet(false, true)) return
        retryCopyDeletes(c)
        val cutOff = StorageManager.cutOffMoves(c)
        if (cutOff.isNotEmpty()) ioScope.launch {
            // An item being moved or removed right now is skipped: both settle it themselves.
            for (key in cutOff) changeFile(key.removePrefix(DL_PREFIX)) {
                StorageManager.settleCutOffMove(c, key)
                emptyMap()
            }
        }
        val recorded = StorageManager.recordedTemps(c)
        if (recorded.isEmpty()) return
        ioScope.launch {
            try {
                val n = SafStorageManager.sweepRecordedTemps(c, recorded)
                if (n > 0) Log.i(TAG, "saf copy: removed $n leftover temp file(s) from an earlier run")
            } catch (t: Throwable) {
                Log.w(TAG, "saf copy: couldn't clear leftovers (${t.javaClass.simpleName})")
            }
        }
    }

    /** An old Android marker can survive native removal and a later reuse of the ID. */
    private fun currentCopy(c: Context, marker: String, id: String, folder: String, tree: String): Boolean? {
        if (!StorageManager.isCopied(c, marker, folder, tree)) return false
        val generation = stagedNews?.waiting?.get(id) ?: return true
        if (newsCompletions.ownsMarker(marker, generation)) return true
        if (newsJournal(c).getString("copy-attempt:$marker", null) == generation) {
            // The attempt binding precedes provider writes and the atomic storage receipt follows verification.
            // Together they can repair a lost news marker, but only as a replay.
            if (verifyPublication(marker, id, stagedNews)) return true
            copyObserved = true
            return null
        }
        // An unbound or older copy stays in the provider. Only the bookkeeping is retired.
        if (marker == id && !forgetTorrentCopyProofs(c, id)) {
            copyObserved = true
            return null
        }
        forgetCopyGeneration(c, marker)
        StorageManager.clearCopied(c, marker)
        copyObserved = true
        // The snapshot still carries the old delivery tree. Re-read it before claiming another copy.
        redrawNow()
        return null
    }

    /** Bind partial provider records before the copy can write them. This is not publication proof. */
    private fun prepareCopyGeneration(
        c: Context, marker: String, id: String, folder: String, sample: NewsCompletions.Snapshot?,
    ): Boolean {
        if (sample?.settled?.contains(id) == true) return true
        val generation = sample?.waiting?.get(id) ?: return false
        val slot = "copy-attempt:$marker"
        val expanded = StorageManager.reopenedTree(c, marker, folder) != null
        val binding = if (expanded) "expanded:$generation" else generation
        val previous = newsJournal(c).getString(slot, null)
        if (previous == binding || (expanded && previous == generation)) return true
        // A reopened selection still owes its original tree and uses its existing per-file paths.
        // Its older receipt cannot by itself recover a lost generation marker.
        if (!expanded) {
            if (marker == id && !forgetTorrentCopyProofs(c, id)) return false
            StorageManager.clearCopied(c, marker)
        }
        // Commit storage retirement before the separate news journal can bind a new generation.
        return StorageManager.rememberDelivery(c, marker, folder) &&
            (expanded || writeCopyGeneration(c, "copy:$marker", null)) && writeCopyGeneration(c, slot, binding)
    }

    private fun forgetCopyGeneration(c: Context, marker: String) {
        newsCompletions.forgetMarker(marker)
        writeCopyGeneration(c, "copy-attempt:$marker", null)
    }

    private fun verifyPublication(marker: String, id: String, sample: NewsCompletions.Snapshot?): Boolean {
        if (sample?.settled?.contains(id) == true) return true
        val generation = sample?.waiting?.get(id) ?: return false
        newsCompletions.markVerified(marker, sample, id)
        return newsCompletions.ownsMarker(marker, generation)
    }

    private fun recordPublication(marker: String, id: String, sample: NewsCompletions.Snapshot?, replay: Boolean): Boolean {
        if (sample?.settled?.contains(id) == true) return true
        val generation = sample?.waiting?.get(id) ?: return false
        return newsCompletions.ownsMarker(marker, generation) && newsCompletions.record(sample, id, replay)
    }

    private fun recordTorrentPublication(sample: NewsCompletions.Snapshot?, id: String, replay: Boolean) {
        if (recordPublication(id, id, sample, replay)) awaitingPublication.remove(id)
        else awaitingPublication.add(id)
    }

    /** Preserve an exact verified generation before native removal makes it unavailable. */
    private fun preservePublication(c: Context, id: String, marker: String) {
        runCatching {
            if (StorageManager.wasCopied(c, marker)) newsCompletions.beforeRemoval(id, marker)
        }.onFailure { newsUnknown() }
    }

    /** Copies finished staging torrents into the user's tree. Idempotent, retried after failures. */
    private fun copyStagedTorrents(torrents: List<Map<String, Any?>>, copyPoll: Any): Map<String, () -> Job?> {
        val c = ctx ?: return emptyMap()
        val jobs = linkedMapOf<String, () -> Job?>()
        startSafTempSweep(c)
        for (t in torrents) {
            val id = t["id"] as? String ?: continue
            if (hostPauseAll.isImporting(DownloadNoticeModel.keyOfTorrent(id))) continue
            val folder = t["output_folder"] as? String ?: continue
            val sortedInto = (t["sorted_into"] as? String)?.takeIf { it.isNotBlank() }
            if (!isFinished(t)) continue
            val treeStr = StorageManager.deliveryTree(c, id, folder) ?: continue
            if (!StorageManager.isStagingPath(c, folder) || id in copying) continue
            val generations = stagedNews
            val alreadyCopied = copying.changeRows {
                if (copyPoll !== copying.snapshot() || id in copying) return@changeRows null
                synchronized(selectionLock) {
                    currentCopy(c, id, id, folder, treeStr).also { copied ->
                        if (copied == true) {
                            recordTorrentPublication(generations, id, replay = true)
                            if (id in awaitingPublication || generations?.waiting?.containsKey(id) == true) copyObserved = true
                        }
                    }
                }
            } ?: continue
            if (alreadyCopied) continue
            if (copyFailures.waiting(id, SystemClock.elapsedRealtime())) continue
            if (gaveUp(c, id, treeStr)) continue
            if (generations?.known(id) != true) {
                copying.missingHistory(copyPoll, id, SystemClock.elapsedRealtime())
                copyObserved = true
                continue
            }
            val tree = Uri.parse(treeStr)
            jobs[id] = claim@{
                val work = copying.start(copyPoll, id, generations, copyTargets(folder, treeStr) + "row:$id") ?: return@claim null
                News.activity(c, true)
                ioScope.launch(start = CoroutineStart.LAZY) {
                    try {
                        // The previous worker may have committed between lookup and reservation.
                        if (StorageManager.publishedTree(c, id, folder) != null) return@launch
                        admitting { copyOne(c, tree, id, folder, sortedInto, work) }
                    } catch (e: Throwable) {
                        copyThrew(c, id, tree, folder, work, e, DownloadNoticeModel.keyOfTorrent(id), id, t["name"] as? String ?: id)
                    }
                }.also { worker ->
                    worker.invokeOnCompletion {
                        val stale = synchronized(selectionLock) { selectionVersion.remove(id) == null }
                        copying.finish(work)
                        if (stale || StorageManager.isCopied(c, id, folder, treeStr)) pollNow()
                    }
                }
            }
        }
        return jobs
    }

    private fun copyOne(
        c: Context, tree: Uri, id: String, folder: String, sortedInto: String?, work: CopyOwners.Work,
    ) {
        val version = Any()
        val detail = copying.changeRows {
            synchronized(selectionLock) {
                // A rejected expansion can restore the old receipt while this worker waits.
                if (work.retired || StorageManager.publishedTree(c, id, folder) != null) return@changeRows null
                if (!prepareCopyGeneration(c, id, id, folder, work.snapshot)) {
                    copyFailures.note(id, SystemClock.elapsedRealtime() + COPY_RETRY_MS, null)
                    return@changeRows null
                }
                selectionVersion[id] = version
                call { NativeCore.nativeGetDetail(id) }
            }
        } ?: return
        if (!isOk(detail)) return
        val included = Json.list(detail["files"]).filter { it["included"] != false }
        if (included.isEmpty() || included.any { (it["path"] as? String).isNullOrBlank() }) return
        val cache = SafStorageManager.SafDocumentCache()
        val treeStr = tree.toString()
        var error: String? = if (!StorageManager.pickedWritable(c, folder)) SafStorageManager.FOLDER_GONE else null
        val (prefix, fellBack) = if (error == null) SafStorageManager.prepareSubfolderInTree(c, tree, sortedInto, cache)
            else "" to false
        var cutOffBig = false
        val copiedRels = ArrayList<String>()
        // Where an earlier run of this copy saved each file. Only those files may be skipped or replaced.
        // A record made for another folder is not used here: a same-named file in this folder is the user's.
        val earlier = StorageManager.copiedFilesIn(c, id, treeStr) ?: emptyMap()
        val receipts = torrentCopyProofs(c, id)
        // Checked for every file before any is copied, so a card never gets half a torrent it can't finish.
        val largest = included.maxOfOrNull { Json.long(it["length"]) } ?: 0L
        if (error == null && tooBigForCardTree(tree, largest)) error = SafCopyTemp.TOO_BIG
        for (f in if (error == null) included else emptyList()) {
            val rel = f["path"] as String
            if (Json.long(f["progress_bytes"]) < Json.long(f["length"])) { error = "Not all files are complete yet"; break }
            if (synchronized(selectionLock) { selectionVersion[id] !== version || work.retired }) return
            val slot = TorrentPublicationKey(treeStr, rel)
            // A removed torrent's file that couldn't be deleted is this one's again when it is downloaded anew.
            val previous = receipts[slot] ?: owedCopyDeletes(c).firstOrNull { (key, receipt) ->
                key == slot && receipt.proof?.let { SafStorageManager.proofHolds(c, it) } == true
            }?.second
            // The process died between saving where this file was going and hearing back from the provider.
            val recovery = previous?.attempt?.let {
                SafStorageManager.recoverTorrentPublication(c, tree, previous.path, it, File(folder, rel))
            }
            if (recovery == PublicationRecovery.Later) {
                error = SafStorageManager.UNCHECKED_TORRENT_COPY
                break
            }
            // A receipt without proof goes on: the copy compares that file's bytes and uses it, or takes a free name.
            val destRel = if (prefix.isNotEmpty()) "$prefix/$rel" else rel
            var intentSaved = false
            // A file of the user's in the way gets a free name; the path written is recorded for every later reader.
            val finished = (recovery as? PublicationRecovery.Finish)?.let {
                SafStorageManager.FileCopy(
                    null, (previous?.path.orEmpty().substringBeforeLast('/', "") + "/" + it.name).trimStart('/'), proof = it.proof,
                )
            }
            val r = finished ?: SafStorageManager.copyTorrentFileIntoTree(
                c, tree, destRel, File(folder, rel), previous?.path ?: earlier[rel],
                record = { target, attempt ->
                    copying.allowPublication(work) {
                        synchronized(selectionLock) {
                            if (selectionVersion[id] !== version) false else {
                                // Durable before the final provider call. A restart cannot treat the
                                // resulting document as borrowed or create another in the same tree.
                                val prior = torrentCopyProofs(c, id)
                                intentSaved = saveTorrentCopyProofs(c, id, prior + (slot to TorrentPublicationReceipt(target, attempt = attempt)))
                                if (intentSaved) StorageManager.recordCopiedFile(c, id, rel, target, treeStr)
                                intentSaved
                            }
                        }
                    }
                },
                cache = cache,
                earlierProof = previous?.proof,
            )
            if (r.cancelled) {
                if (work.retired) return
                error = "Couldn't record the file in your folder."
                break
            }
            val written = r.writtenRel
            var proofSaveFailed = false
            val publication = copying.finishPublication(work) {
                synchronized(selectionLock) {
                    if (selectionVersion[id] !== version) false else {
                        val prior = torrentCopyProofs(c, id)
                        val path = written ?: prior[slot]?.path
                        val receipt = when {
                            path != null && r.unproven -> TorrentPublicationReceipt(path)
                            path != null && r.proof != null && r.error == null -> TorrentPublicationReceipt(path, r.proof)
                            else -> null
                        }
                        if (receipt != null || intentSaved || written != null && slot in prior) {
                            proofSaveFailed = !saveTorrentCopyProofs(c, id,
                                if (receipt == null) prior - slot else prior + (slot to receipt))
                        }
                        if (written != null && !proofSaveFailed && !r.unproven) {
                            StorageManager.recordCopiedFile(c, id, rel, written, treeStr)
                        }
                        true
                    }
                }
            }
            if (publication != CopyOwners.Publication.RECORDED) {
                // SAF cannot conditionally delete the document that was checked. A provider may
                // reuse the URI before deleteDocument, so a late publication stays in the folder.
                if (publication == CopyOwners.Publication.DELETE_CREATED && (r.proof != null || r.unproven)) {
                    Log.w(TAG, "A file published during torrent removal was left in the selected folder")
                }
                return
            }
            if (proofSaveFailed || r.error != null) {
                error = when {
                    // The copy went in, but the provider gives files no identity. The next try compares its bytes.
                    r.unproven && r.error == SafStorageManager.UNPROVEN_TORRENT_COPY -> SafStorageManager.UNCHECKED_TORRENT_COPY
                    // A cut-off file stays in the folder, so trying again by itself would leave another each time.
                    r.unproven -> SafStorageManager.UNPROVEN_TORRENT_COPY
                    else -> r.error ?: "Couldn't record the saved file."
                }
                cutOffBig = r.notWhole && File(folder, rel).length() > FAT32_MAX_FILE
                break
            }
            // The torrent now relies on this file, so an earlier torrent's failed delete must never come back for it.
            if (written != null && !changeOwedCopyDeletes(c) { owed ->
                    owed.filterNot { (key, receipt) -> key.tree == treeStr && receipt.path.equals(written, ignoreCase = true) }
                }) {
                error = "Couldn't record the saved file."
                break
            }
            if (written != null) copiedRels.add(written)
        }
        var current = false
        val owned = copying.commit(work) {
            synchronized(selectionLock) {
                current = selectionVersion[id] === version
                if (current && error == null) {
                    if (verifyPublication(id, id, work.snapshot) &&
                        StorageManager.markCopied(c, id, folder, treeStr, prefix = prefix)) {
                        recordTorrentPublication(work.snapshot, id, replay = false)
                        if (fellBack) {
                            StorageManager.markSortFallback(c, id)
                            forceEmit = true
                        }
                    } else {
                        error = "Couldn't record the saved files."
                    }
                }
            }
        }
        if (!owned || !current) return
        if (error == null) {
            copyFailedWhy.remove(id)
            copyGaveUp.remove(id)
            StorageManager.clearCopyTooBig(c, id)
            if (copyFailures.forget(id)) Notifications.cancel(c, Notifications.copyFailedId(id))
            lastCopyError = null
            // Only when the tree resolves to a real path. Otherwise the document provider indexes it itself.
            val treePath = SafStorageManager.treeToPosixPath(tree)
            if (treePath != null && mediaScanned.add(id)) {
                try { scanPaths(c, treePath, copiedRels) } catch (t: Throwable) { Log.w(TAG, "media scan failed", t) }
            }
        } else {
            val waitForPick = error == SafStorageManager.UNPROVEN_TORRENT_COPY ||
                cutOffBig && error != SafCopyTemp.NO_SPACE || error == SafCopyTemp.TOO_BIG || grantRevoked(c, tree)
            synchronized(selectionLock) {
                // Removal may have changed the selection while the provider checked its grant.
                if (work.retired || selectionVersion[id] !== version) return
                val firstFailure = copyFailures.note(
                    id, SystemClock.elapsedRealtime() + COPY_RETRY_MS, if (waitForPick) treeStr else null,
                    oneOff = StorageManager.pickedKey(c, folder) != null,
                )
                noteCopyFailure(id, tree, error)
                lastCopyError = error
                forceEmit = true
                if (firstFailure) announceCopyFailed(c, DownloadNoticeModel.keyOfTorrent(id), id, (detail["snapshot"] as? Map<*, *>)?.get("name") as? String ?: id, copyFailedWhy[id])
            }
        }
        emitStorageStatus()
    }

    /** A copy ended by a file call that failed is said once and waits like any other: the next poll would start it again at once. */
    private fun copyThrew(
        c: Context, key: String, tree: Uri, folder: String, work: CopyOwners.Work, e: Throwable, noticeKey: String, id: String, name: String,
    ) {
        if (!com.maglev.engine.storage.AllFilesAccess.isFileFailure(e)) throw e
        Log.w(TAG, "copy into the folder failed (${e.javaClass.simpleName})")
        if (work.retired) return
        val firstFailure = copyFailures.note(
            key, SystemClock.elapsedRealtime() + COPY_RETRY_MS, if (grantRevoked(c, tree)) tree.toString() else null,
            oneOff = StorageManager.pickedKey(c, folder) != null,
        )
        noteCopyFailure(key, tree, null)
        lastCopyError = "Copy failed"
        forceEmit = true
        if (firstFailure) announceCopyFailed(c, noticeKey, id, name, copyFailedWhy[key])
        emitStorageStatus()
    }

    /** Older builds recorded only the child document and its actual relative parent. */
    private fun priorBatchRoots(c: Context, downloads: List<Map<String, Any?>>): Map<String, Pair<String, String>> {
        val roots = mutableMapOf<String, Pair<String, String>>()
        for (row in downloads) {
            val job = debridBatchId(row) ?: continue
            if (StorageManager.batchBinding(c, job) != null) continue
            val key = DL_PREFIX + (row["id"] as? String ?: continue)
            val doc = StorageManager.copiedUri(c, key)?.let { Uri.parse(it) } ?: continue
            val tree = runCatching {
                DocumentsContract.buildTreeDocumentUri(requireNotNull(doc.authority), DocumentsContract.getTreeDocumentId(doc)).toString()
            }.getOrDefault("")
            val actual = DebridDestination.copiedRoot(StorageManager.copiedPrefix(c, key)).orEmpty()
            val previous = roots[job]
            // Never choose between conflicting receipts or create a fresh root for an unreadable one.
            roots[job] = if (previous == null || previous == (tree to actual)) tree to actual else "" to ""
        }
        return roots
    }

    /**
     * A published copy stays put. An unpublished pinned link can use only the tree confirmed when it was added.
     * [downloads] is the whole list: a debrid file from an older build goes beside the files of its job already saved.
     */
    private fun stagedDownloadTree(
        c: Context, d: Map<String, Any?>, id: String, folder: String, downloads: List<Map<String, Any?>> = listOf(d),
        prior: (String) -> Pair<String, String>? = { batch -> priorBatchRoots(c, downloads.filter { debridBatchId(it) == batch })[batch] },
    ): String? {
        val key = DL_PREFIX + id
        val batch = debridBatchId(d)
        if (d["delivery_tree"] == null && batch != null) {
            StorageManager.publishedTree(c, key, folder)?.let { return it }
            val saved = StorageManager.batchBinding(c, batch)
            val previous = if (saved == null) prior(batch) else null
            val fallback = DebridDestination.tree(saved, StorageManager.customUri(c), previous?.first)
            return StorageManager.debridTree(c, folder, fallback)?.takeIf { it.isNotEmpty() }
        }
        if (d["delivery_tree"] == null) return StorageManager.deliveryTree(c, key, folder)
        return StorageManager.publishedTree(c, key, folder) ?: StorageManager.downloadTree(c, d)
    }

    /**
     * Copy-on-complete for link downloads written to the staging folder (a custom folder in staging mode).
     * Same rules as torrents: idempotent through the copied marker, retried every [COPY_RETRY_MS] after a failure,
     * errors shown through [storageStatus]. The staged file and its leftovers go once the copy is verified by size.
     */
    private fun copyStagedDownloads(downloads: List<Map<String, Any?>>, copyPoll: Any): Map<String, () -> Job?> {
        val c = ctx ?: return emptyMap()
        val jobs = linkedMapOf<String, () -> Job?>()
        startSafTempSweep(c)
        for (d in downloads) {
            if (d["state"] != "finished") continue
            val id = d["id"] as? String ?: continue
            val folder = d["folder"] as? String ?: continue
            val name = (d["name"] as? String)?.takeIf { it.isNotBlank() } ?: continue
            val sortedInto = (d["sorted_into"] as? String)?.takeIf { it.isNotBlank() }
            val key = DL_PREFIX + id
            if (!StorageManager.isStagingPath(c, folder)) continue
            // A debrid file keeps its torrent's folders, under the one root its job was given.
            val relative = DebridDestination.relative(d, StorageManager.stagingRoot(c))
            val requireTree = relative != null || d["debrid_subfolder"] != null
            val job = debridBatchId(d)?.takeIf { requireTree }
            val treeStr = stagedDownloadTree(c, d, id, folder, downloads) ?: continue
            if (key in copying || StorageManager.movedTo(c, key) != null) continue
            val generations = stagedNews
            val alreadyCopied = copying.changeRows {
                if (copyPoll !== copying.snapshot() || key in copying) return@changeRows null
                synchronized(downloadReceiptLock) {
                    currentCopy(c, key, id, folder, treeStr).also { copied ->
                        if (copied == true) recoverLinkPublication(c, id, key, folder, name, treeStr, generations, copyPoll)
                    }
                }
            } ?: continue
            if (alreadyCopied) continue
            if (copyFailures.waiting(key, SystemClock.elapsedRealtime())) continue
            if (gaveUp(c, key, treeStr)) continue
            if (generations?.known(id) != true) {
                copying.missingHistory(copyPoll, key, SystemClock.elapsedRealtime())
                copyObserved = true
                continue
            }
            val previousRoot = job?.takeIf { StorageManager.batchBinding(c, it) == null }
                ?.let { batch -> priorBatchRoots(c, downloads.filter { debridBatchId(it) == batch })[batch]?.second }
            val tree = Uri.parse(treeStr)
            jobs[key] = claim@{
                val work = copying.start(copyPoll, key, generations, copyTargets(folder, treeStr) + "row:$key") ?: return@claim null
                News.activity(c, true)
                val claimed = CopyProgress(treeStr, nextCopyAttempt.incrementAndGet())
                copyProgress[key] = claimed
                ioScope.launch(start = CoroutineStart.LAZY) {
                    try {
                        // The previous worker may have committed between lookup and reservation.
                        if (StorageManager.publishedTree(c, key, folder) != null) return@launch
                        admitting {
                            copyOneDownload(
                                c, tree, key, folder, name, if (requireTree) relative else sortedInto,
                                requireTree, job, previousRoot, claimed, work,
                            )
                        }
                    } catch (e: Throwable) {
                        copyThrew(c, key, tree, folder, work, e, DownloadNoticeModel.keyOfDownload(id), id, name)
                    }
                }.also { worker ->
                    worker.invokeOnCompletion {
                        copyProgress.remove(key)
                        try {
                            synchronized(downloadReceiptLock) {
                                if (work.retired && !work.deleteTarget) StorageManager.clearPendingFinal(c, key)
                            }
                        } finally {
                            copying.finish(work)
                        }
                        if (work.retired || StorageManager.isCopied(c, key, folder, treeStr)) pollNow()
                    }
                }
            }
        }
        return jobs
    }

    private fun recoverLinkPublication(
        c: Context, id: String, key: String, folder: String, name: String, tree: String,
        generations: NewsCompletions.Snapshot?, copyPoll: Any,
    ) {
        val pending = synchronized(downloadReceiptLock) {
            val pending = StorageManager.pendingFinal(c, key) ?: return
            if (pending.doc == null || pending.doc != StorageManager.copiedUri(c, key)) return
            if (!recordPublication(key, id, generations, replay = true)) {
                copyObserved = true
                return
            }
            pending
        }
        val doc = pending.doc ?: return
        val prefix = StorageManager.copiedPrefix(c, key)
        val rel = if (prefix.isNullOrEmpty()) pending.name else "$prefix/${pending.name}"
        ioScope.launch { freeStagedLink(c, key, folder, name, rel, Uri.parse(tree), doc, copyPoll) }
    }

    private fun freeStagedLink(
        c: Context, key: String, folder: String, name: String, rel: String, tree: Uri, doc: String, copyPoll: Any? = null,
    ) {
        val id = key.removePrefix(DL_PREFIX)
        val change = copying.beginFileChange(id) ?: return
        var reservation: CopyOwners.Cleanup? = null
        try {
            reservation = copying.reserveCleanup(copyPoll, copyTargets(folder, tree.toString()) + "row:$key", awaitWork = key)
                ?: return
            if (StorageManager.copiedUri(c, key) != doc || !StorageManager.isCopied(c, key, folder, tree.toString())) return
            StorageManager.freeStagedDownload(c, folder, name, rel, tree)
            if (File(folder, name).exists()) return
            synchronized(downloadReceiptLock) {
                if (StorageManager.pendingFinal(c, key)?.doc == doc) StorageManager.clearPendingFinal(c, key)
            }
        } catch (t: Throwable) {
            Log.w(TAG, "staged cleanup failed", t)
        } finally {
            reservation?.let(copying::finishCleanup)
            copying.endFileChange(id, change)
        }
    }

    private fun copyOneDownload(
        c: Context,
        tree: android.net.Uri,
        key: String,
        folder: String,
        name: String,
        subfolder: String?,
        requireTree: Boolean,
        batchJob: String?,
        previousRoot: String?,
        claimed: CopyProgress,
        work: CopyOwners.Work,
    ) {
        // A receipt prevents recopy after a crash. Save the notice debt before that is possible.
        var pending = false
        if (!copying.commit(work) {
            synchronized(downloadReceiptLock) {
                pending = prepareCopyGeneration(c, key, key.removePrefix(DL_PREFIX), folder, work.snapshot) &&
                    (StorageManager.deliveryPending(c, key, folder) || StorageManager.rememberDelivery(c, key, folder))
            }
        }) return
        if (!pending) {
            copyFailures.note(key, SystemClock.elapsedRealtime() + COPY_RETRY_MS, null)
            Log.w(TAG, "Could not persist the pending link completion notice")
            return
        }
        if (work.retired) return
        val source = File(folder, name)
        val total = source.length()
        // Always a new file in the user's folder (a free name when `name` is taken); never an existing one.
        val outcome = if (!SafStorageManager.hasPersistedPermission(c, tree) || !StorageManager.pickedWritable(c, folder)) {
            SafStorageManager.CopyOutcome(SafStorageManager.FOLDER_GONE, null, null)
        } else if (tooBigForCardTree(tree, source.length())) {
            SafStorageManager.CopyOutcome(SafCopyTemp.TOO_BIG, null, null)
        } else {
            try {
                SafStorageManager.copyNewFileIntoTree(
                    c, tree, name, source, pendingKey = key, subfolder = subfolder,
                    requireSubfolder = requireTree, batchJob = batchJob, previousRoot = previousRoot,
                    onProgress = { written, admissionCredit ->
                        if (total > 0) {
                            copyProgress[key] = claimed.copy(
                                display = (written.toDouble() / total).coerceIn(0.0, 1.0),
                                admission = (admissionCredit.toDouble() / total).coerceIn(0.0, 1.0),
                            )
                        }
                    },
                )
            } catch (e: Exception) {
                // A provider that throws counts as a failed copy, which is said and tried again.
                Log.w(TAG, "copy into the folder failed (${e.javaClass.simpleName})")
                SafStorageManager.CopyOutcome(SafStorageManager.FOLDER_GONE, null, null)
            } finally {
                copyProgress[key] = claimed
            }
        }
        var error = outcome.error
        val created = outcome.uri
        val prefix = if (outcome.fellBackToRoot) "" else outcome.resolvedSubfolder.orEmpty()
        var recorded = false
        val id = key.removePrefix(DL_PREFIX)
        val ownedByWorker = copying.commit(work) {
            synchronized(downloadReceiptLock) {
                if (error == null && created != null) {
                    if (!verifyPublication(key, id, work.snapshot) ||
                        !StorageManager.markCopied(c, key, folder, tree.toString(), created.toString(), prefix)) {
                        error = "Couldn't record the saved file."
                    } else {
                        recorded = recordPublication(key, id, work.snapshot, replay = false)
                        if (outcome.fellBackToRoot) {
                            StorageManager.markSortFallback(c, key)
                            forceEmit = true
                        }
                    }
                }
            }
        }
        if (!ownedByWorker) {
            if (work.deleteTarget) {
                // Publication raced a removal. A reused URI could now name someone else's document.
                val unresolved = outcome.unresolvedThisAttempt ?: outcome.createdThisAttempt
                StorageManager.rememberCancelledCopyDelete(c, key, unresolved?.toString(), outcome.unresolvedFallback?.toString())
            }
            return
        }
        if (error == null && created != null) {
            val target = outcome.name ?: name
            val copiedRel = if (prefix.isEmpty()) target else "$prefix/$target"
            val downloadId = key.removePrefix(DL_PREFIX)
            val noticeKey = DownloadNoticeModel.keyOfDownload(downloadId)
            val safOpen = try {
                Notifications.openFileAction(c, downloadId, created, SafStorageManager.intentMimeFor(target))
            } catch (t: Throwable) {
                Log.w(TAG, "open action failed", t)
                null
            }
            if (safOpen != null) {
                synchronized(batchDoneLock) {
                    if (noticeBatch.hasSaved(noticeKey) || finishOpen.containsKey(noticeKey)) {
                        finishOpen[noticeKey] = safOpen
                    } else {
                        NoticePoster.refreshBatchOpen(noticeKey, safOpen)
                    }
                }
            }
            copyFailedWhy.remove(key)
            copyGaveUp.remove(key)
            StorageManager.clearCopyTooBig(c, key)
            if (copyFailures.forget(key)) Notifications.cancel(c, Notifications.copyFailedId(downloadId))
            lastCopyError = null
            val treePath = SafStorageManager.treeToPosixPath(tree)
            if (treePath != null && mediaScanned.add(key)) {
                try { scanPaths(c, treePath, listOf(copiedRel)) } catch (t: Throwable) { Log.w(TAG, "media scan failed", t) }
            }
            if (recorded && !work.retired && StorageManager.copiedUri(c, key) == created.toString()) {
                freeStagedLink(c, key, folder, name, copiedRel, tree, created.toString())
            }
        } else {
            val waitForPick = outcome.notWhole && source.length() > FAT32_MAX_FILE && error != SafCopyTemp.NO_SPACE || error == SafCopyTemp.TOO_BIG || grantRevoked(c, tree)
            val firstFailure = copyFailures.note(
                key, SystemClock.elapsedRealtime() + COPY_RETRY_MS, if (waitForPick) tree.toString() else null,
                oneOff = StorageManager.pickedKey(c, folder) != null,
            )
            noteCopyFailure(key, tree, error)
            lastCopyError = error ?: "Copy failed"
            forceEmit = true
            if (firstFailure) announceCopyFailed(c, DownloadNoticeModel.keyOfDownload(key.removePrefix(DL_PREFIX)), key.removePrefix(DL_PREFIX), name, copyFailedWhy[key])
        }
        emitStorageStatus()
    }

    /**
     * True when a file of [bytes] can't go into [tree] because it is on a FAT32 card. Asked before the copy starts:
     * through Android's file layer a write past 4 GB on such a card is cut off without an error, and the document
     * still reports the full size, so neither EFBIG nor the size check after the copy can be relied on.
     */
    private fun tooBigForCardTree(tree: android.net.Uri, bytes: Long): Boolean =
        bytes > Admission.FAT32_MAX_FILE && fatCardAt(SafStorageManager.treeToPosixPath(tree))

    /** Notes why the copy of [key] into [tree] failed, when the drive is the reason ([copyFailedWhy], [copyGaveUp]). */
    private fun noteCopyFailure(key: String, tree: android.net.Uri, error: String?) {
        val why = when (error) {
            SafCopyTemp.TOO_BIG -> "too_big"
            // Only a card is called a card: a full folder on the phone keeps the general words.
            SafCopyTemp.NO_SPACE -> if (SafStorageManager.isCardTree(tree)) "card_full" else null
            else -> null
        }
        if (why != null) copyFailedWhy[key] = why else copyFailedWhy.remove(key)
        // Too big never fits this folder; a full card can be cleared, so that one is tried again.
        if (why == "too_big") copyGaveUp[key] = tree.toString() else copyGaveUp.remove(key)
        // Saved too, so a restart neither copies it again nor says so again.
        ctx?.let { if (why == "too_big") StorageManager.markCopyTooBig(it, key, tree.toString()) else StorageManager.clearCopyTooBig(it, key) }
    }

    /**
     * True when the copy of [key] into [treeStr] was given up as too big for the card, in this run or before a restart.
     * The saved mark ([StorageManager.markCopyTooBig]) restores the in-memory ones after a restart, so the row says why
     * at once and the sweep does not try again.
     */
    private fun gaveUp(c: Context, key: String, treeStr: String?): Boolean {
        if (treeStr == null) return false
        if (copyGaveUp[key] == treeStr) return true
        if (StorageManager.copyTooBigTree(c, key) != treeStr) return false
        copyGaveUp[key] = treeStr
        copyFailedWhy[key] = "too_big"
        copyFailures.restore(key)
        return true
    }

    /** A removed or retried item starts with no copy failure. */
    private fun forgetCopyFailure(key: String) {
        copyFailures.forget(key)
        copyFailedWhy.remove(key)
        copyGaveUp.remove(key)
        ctx?.let { StorageManager.clearCopyTooBig(it, key) }
    }

    /**
     * The file finished but could not be moved into the person's folder. A "Saved" notice with an Open for it would be
     * wrong, so it goes (or is never announced) and a notice that says what happened takes its place. Told once per
     * run of failures; the retries stay quiet.
     */
    private fun announceCopyFailed(c: Context, key: String, id: String, name: String, why: String? = null) {
        dropFinishedNotice(key, id)
        Notifications.notifyCopyFailed(c, id, name, why, key)
    }

    /** Resolves (outputFolder, relPath, sortedInto) for a torrent file, or null. Blocking. */
    private fun fileLocation(id: String, fileIndex: Int): Triple<String, String, String?>? {
        val d = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(d)) return null
        return fileLocationIn(d, fileIndex)
    }

    private fun fileLocationIn(d: Map<String, Any?>, fileIndex: Int): Triple<String, String, String?>? {
        @Suppress("UNCHECKED_CAST")
        val snap = d["snapshot"] as? Map<String, Any?> ?: return null
        val folder = snap["output_folder"] as? String ?: return null
        val sortedInto = snap["sorted_into"] as? String
        val rel = Json.list(d["files"]).firstOrNull { (it["index"] as? Number)?.toInt() == fileIndex }?.get("path") as? String
            ?: return null
        return Triple(folder, rel, sortedInto)
    }

    private fun fileAction(id: String, fileIndex: Int, act: (Context, String, String, String?, Boolean, String?) -> String?): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val loc = fileLocation(id, fileIndex) ?: return Json.failure("NOT_FOUND", "File not found")
        // With a record the tree path is exactly where the copy saved it; without one, the older name guesses apply.
        val recorded = StorageManager.copiedFiles(c, id)
        val sortedRel = if (recorded != null) recorded[loc.second]
            else safRelCandidates(c, id, loc.second, loc.third).firstOrNull { it != loc.second }
        // Open and Share only read, so a record without a folder is still used (in the current one); a record with one is read there.
        val err = act(c, loc.first, loc.second, sortedRel, recorded != null, StorageManager.copiedFilesTree(c, id))
        return if (err == null) linkedMapOf("ok" to true) else Json.failure("NOT_FOUND", err)
    }

    /**
     * Opens one torrent file with the app the phone picks (an APK goes to the system installer).
     * Errors: NOT_FOUND (the file is gone), PERMISSION (Maglev can't read the folder it is in), NO_APP (no app
     * handles its type). An APK goes to the system installer, which asks about "Install unknown apps" itself.
     */
    fun openFile(id: String, fileIndex: Int): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val d = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(d)) return d
        val loc = fileLocationIn(d, fileIndex) ?: return Json.failure("NOT_FOUND", "File not found")
        val recorded = StorageManager.copiedFiles(c, id)
        val sortedRel = if (recorded != null) recorded[loc.second]
            else safRelCandidates(c, id, loc.second, loc.third).firstOrNull { it != loc.second }
        return openOutcome(FileActions.open(c, loc.first, loc.second, sortedRel, recorded != null, StorageManager.copiedFilesTree(c, id)))
    }

    private fun openOutcome(r: FileActions.OpenResult): Map<String, Any?> = when (r) {
        FileActions.OpenResult.Opened -> linkedMapOf("ok" to true)
        FileActions.OpenResult.NoApp -> Json.failure("NO_APP", "No app on this phone can open this file")
        is FileActions.OpenResult.NoAccess -> Json.failure("PERMISSION", r.message)
        FileActions.OpenResult.Refused -> Json.failure("OPEN_FAILED", "The other app wouldn't take the file")
        is FileActions.OpenResult.Failed -> Json.failure("NOT_FOUND", r.message)
    }
    fun shareFile(id: String, fileIndex: Int) = fileAction(id, fileIndex) { c, f, r, alt, exact, tree -> FileActions.shareFile(c, f, r, alt, exact, tree) }

    /** Revalidates all selected file indices against a single native detail reply. */
    fun shareFiles(id: String, files: List<Map<String, Any?>>): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        if (id.isBlank()) return invalidShareSelection()
        val indices = ShareSelection.uniqueKeys(files) { ShareSelection.fileIndex(it["index"]) }
            ?: return invalidShareSelection()
        val epoch = copying.snapshot()
        val detail = call { NativeCore.nativeGetDetail(id) }
        if (!isOk(detail)) return detail
        val snapshot = detail["snapshot"] as? Map<*, *> ?: return missingShareFile()
        if (snapshot["state"] == "MOVING" || snapshot["health"] == "files_foreign") {
            return unavailableShareSelection()
        }
        val folder = snapshot["output_folder"] as? String ?: return missingShareFile()
        val byIndex = Json.list(detail["files"]).associateBy { ShareSelection.fileIndex(it["index"]) }
        val staged = StorageManager.isStagingPath(c, folder)
        val deliveryTree = if (staged) StorageManager.deliveryTree(c, id, folder) else null
        val publishedTree = if (staged) StorageManager.publishedTree(c, id, folder) else null
        val pending = deliveryTree != null && isFinished(snapshot) &&
            !StorageManager.isCopied(c, id, folder, deliveryTree) &&
            !copyFailures.showFailure(id, copying.contains(id)) && !gaveUp(c, id, deliveryTree)
        val recorded = publishedTree?.let { StorageManager.copiedFilesIn(c, id, it) }
        val receipts = if (deliveryTree != null) torrentCopyProofs(c, id) else emptyMap()
        val selection = indices.mapIndexed { position, index ->
            val file = byIndex[index] ?: return missingShareFile()
            if (!ShareSelection.torrentMatches(files[position], file)) return unavailableShareSelection()
            val path = file["path"] as String
            val receipt = deliveryTree?.let { receipts[TorrentPublicationKey(it, path)] }
            val treePath = if (publishedTree != null) receipt?.path ?: recorded?.get(path) else null
            if (!ShareSelection.mayResolveTorrent(pending, publishedTree != null, treePath, receipt?.unresolved == true)) {
                return unavailableShareSelection()
            }
            FileActions.ShareSource(folder, path, Json.long(file["length"]), publishedTree, treePath,
                torrentProof = if (publishedTree != null) receipt?.proof else null)
        }
        return shareOwned(c, epoch, copyTargets(folder, deliveryTree) + "row:$id", selection)
    }

    /**
     * Opens a finished link download with the app the phone picks. Same file resolution as
     * [openFile]: FileProvider for a POSIX path, else the SAF tree once the staged copy was moved there.
     * Errors: NOT_FOUND (unknown id, or the file is gone), INVALID_STATE (not finished), NO_APP,
     * PERMISSION (Maglev can't read the folder it is in).
     */
    fun openDownload(id: String): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val res = call { NativeCore.nativeListTorrents() }
        if (!isOk(res)) return res
        val d = Json.list(res["downloads"]).firstOrNull { it["id"] == id }
            ?: return Json.failure("NOT_FOUND", "That download isn't in your list")
        if (d["state"] != "finished") return Json.failure("INVALID_STATE", "This download isn't finished yet")
        val folder = d["folder"] as? String
        val name = d["name"] as? String
        if (folder == null || name.isNullOrEmpty()) return Json.failure("NOT_FOUND", "File not found")
        // Once the file was copied into the user's folder (maybe under a free name) the staged one is gone: open the
        // document Maglev created, by its URI.
        val copyUri = StorageManager.copiedUri(c, DL_PREFIX + id)
        val (at, file) = downloadFileOf(c, id, folder, name)
        val result = if (copyUri != null && !File(at, file).exists()) {
            FileActions.openUri(c, android.net.Uri.parse(copyUri), name)
        } else {
            FileActions.open(c, at, file)
        }
        return openOutcome(result)
    }


    /**
     * Opens the share sheet for a finished link download. Same lookup and file resolution as [openDownload]:
     * FileProvider for a POSIX path, else the document Maglev created in the user's folder.
     * Errors: NOT_FOUND (unknown id, or the file is gone), INVALID_STATE (not finished).
     */
    fun shareDownload(id: String): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val res = call { NativeCore.nativeListTorrents() }
        if (!isOk(res)) return res
        val d = Json.list(res["downloads"]).firstOrNull { it["id"] == id }
            ?: return Json.failure("NOT_FOUND", "That download isn't in your list")
        if (d["state"] != "finished") return Json.failure("INVALID_STATE", "This download isn't finished yet")
        val folder = d["folder"] as? String
        val name = d["name"] as? String
        if (folder == null || name.isNullOrEmpty()) return Json.failure("NOT_FOUND", "File not found")
        val copyUri = StorageManager.copiedUri(c, DL_PREFIX + id)
        val (at, file) = downloadFileOf(c, id, folder, name)
        val err = if (copyUri != null && !File(at, file).exists()) {
            FileActions.shareUri(c, android.net.Uri.parse(copyUri), name)
        } else {
            FileActions.shareFile(c, at, file)
        }
        return if (err == null) linkedMapOf("ok" to true) else Json.failure("NOT_FOUND", err)
    }

    /** Shares only finished link downloads whose fresh visible name still matches the request. */
    fun shareDownloads(files: List<Map<String, Any?>>): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val ids = ShareSelection.uniqueKeys(files) { (it["id"] as? String)?.takeIf(String::isNotBlank) }
            ?: return invalidShareSelection()
        val held = ArrayList<Pair<String, CompletableDeferred<Unit>>>(ids.size)
        return try {
            for (id in ids) {
                val change = copying.beginFileChange(id) ?: return unavailableShareSelection()
                held.add(id to change)
            }
            shareDownloadsOwned(c, ids, files)
        } finally {
            held.forEach { (id, change) -> copying.endFileChange(id, change) }
        }
    }

    private fun shareDownloadsOwned(
        c: Context, ids: List<String>, files: List<Map<String, Any?>>,
    ): Map<String, Any?> {
        val epoch = copying.snapshot()
        val result = call { NativeCore.nativeListTorrents() }
        if (!isOk(result)) return result
        val downloads = Json.list(result["downloads"])
        val byId = downloads.associateBy { it["id"] }
        val priorRoots by lazy { priorBatchRoots(c, downloads) }
        val targets = mutableSetOf<String>()
        val selection = ids.mapIndexed { position, id ->
            val download = byId[id] ?: return missingShareFile()
            if (id in missingDownloads) return missingShareFile()
            if (download["state"] != "finished") return unavailableShareSelection()
            val folder = download["folder"] as? String ?: return missingShareFile()
            val name = download["name"] as? String ?: return missingShareFile()
            val key = DL_PREFIX + id
            val moved = StorageManager.movedTo(c, key)?.let { File(it) }
            val currentName = moved?.name ?: name
            if (files[position]["name"] != currentName || !ShareSelection.isRelativePath(currentName) ||
                '/' in currentName
            ) return unavailableShareSelection()
            val currentFolder = moved?.parent ?: folder
            targets += "row:$key"
            val copyUri = if (moved == null) StorageManager.copiedUri(c, key)?.let(Uri::parse) else null
            val deliveryTree = if (moved == null && StorageManager.isStagingPath(c, folder)) {
                stagedDownloadTree(c, download, id, folder, downloads) { priorRoots[it] }
            } else null
            if (deliveryTree != null && !StorageManager.isCopied(c, key, folder, deliveryTree) &&
                !copyFailures.showFailure(key, copying.contains(key)) && !gaveUp(c, key, deliveryTree)
            ) return unavailableShareSelection()
            targets += copyTargets(currentFolder, deliveryTree)
            val size = (download["size"] as? Number)?.toLong()?.takeIf { it >= 0 }
            FileActions.ShareSource(currentFolder, currentName, size, savedUri = copyUri)
        }
        return shareOwned(c, epoch, targets, selection)
    }

    private fun shareOwned(
        c: Context, epoch: Any, targets: Set<String>, files: List<FileActions.ShareSource>,
    ): Map<String, Any?> {
        // A writer or cleanup can retire a file between the native snapshot and the provider lookup.
        val read = copying.reserveCleanup(epoch, targets) ?: return unavailableShareSelection()
        return try {
            when (FileActions.shareSelection(c, files)) {
                FileActions.ShareResult.Launched -> mapOf("ok" to true)
                FileActions.ShareResult.Missing -> missingShareFile()
                FileActions.ShareResult.NoAccess -> Json.failure("PERMISSION", "Maglev couldn't read all the selected files.")
                FileActions.ShareResult.Refused -> Json.failure("SHARE_FAILED", "Couldn't open sharing. Try again.")
            }
        } finally {
            copying.cancelCleanup(read)
        }
    }

    private fun invalidShareSelection() =
        Json.failure("INVALID_ARGUMENT", "Select one or more files to share.")

    private fun unavailableShareSelection() =
        Json.failure("INVALID_STATE", "Some selected files have changed or aren't ready to share.")

    private fun missingShareFile() =
        Json.failure("NOT_FOUND", "Some selected files are no longer available.")

    /**
     * Whether the phone is online and whether the current link counts as mobile data. `metered` is true on any
     * link that is not an unmetered Wi-Fi or Ethernet one: the same test Wi-Fi only uses (see
     * NetworkGovernanceManager). Read straight from ConnectivityManager so it works when no rule is watching.
     * https://developer.android.com/reference/android/net/NetworkCapabilities#NET_CAPABILITY_NOT_METERED
     */
    fun networkState(): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val cm = c.getSystemService(Context.CONNECTIVITY_SERVICE) as? android.net.ConnectivityManager
        val caps = try {
            cm?.activeNetwork?.let { cm.getNetworkCapabilities(it) }
        } catch (_: Exception) {
            null
        }
        val unmetered = caps != null &&
            caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_METERED) &&
            (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) ||
                caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET))
        return linkedMapOf("ok" to true, "metered" to (caps != null && !unmetered), "connected" to (caps != null))
    }

    suspend fun openFolder(id: String): Map<String, Any?> = openTorrentFolder(id, old = false)

    /** Opens the folder a "Pick a folder" answer left a torrent's old files in (`old_folder` in the snapshot). */
    suspend fun openOldFolder(id: String): Map<String, Any?> = openTorrentFolder(id, old = true)

    private suspend fun openTorrentFolder(id: String, old: Boolean): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val location = synchronized(selectionLock) {
            val d = call { NativeCore.nativeGetDetail(id) }
            if (!isOk(d)) return d
            val field = if (old) "old_folder" else "output_folder"
            val folder = (d["snapshot"] as? Map<*, *>)?.get(field) as? String
                ?: return Json.failure("NOT_FOUND", if (old) "The old folder isn't there any more" else "Folder not found")
            FileActions.captureFolder(c, folder, id, old)
        }
        return revealFolder(c, location)
    }

    /**
     * Opens the folder new downloads go to: the chosen folder, or the default Download/Maglev. Needs no download id,
     * so the Transfers menu can offer it even when the list is empty. Same result shape as [openFolder].
     */
    suspend fun openDefaultFolder(): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val selected = StorageManager.customUri(c)
        val location = withContext(Dispatchers.IO) {
            selected?.let { FileActions.FolderLocation.Tree(it, "") }
                ?: FileActions.FolderLocation.Local(StorageManager.publicDownloadDir().absolutePath)
        }
        return revealFolder(c, location)
    }

    /** Provider queries and the Android handoff may block. The engine snapshot is already captured. */
    private suspend fun revealFolder(c: Context, location: FileActions.FolderLocation?): Map<String, Any?> = withContext(Dispatchers.IO) {
        val err = FileActions.openFolder(c, location)
        if (err == null) linkedMapOf("ok" to true) else Json.failure("NOT_FOUND", err)
    }

    /**
     * "Move to phone storage" for a finished file whose copy into the picked folder can never land (too big for the
     * card's format, `copy_failed_reason: too_big`). It sits in app storage, which Android 11 and later hide from
     * file managers and which goes when Maglev is uninstalled. A link download's file is renamed into the default
     * Download/Maglev (a copy, then the original removed, when Android refuses the rename out of app storage, which
     * takes about a minute for 4 GB) and its record keeps
     * naming the staging folder: Open, Share, the file check and Delete file follow [StorageManager.movedTo]. A
     * torrent moves with [moveStorage], so it keeps seeding from there. The picked folder stays for later downloads.
     * Errors: NOT_FOUND, INVALID_STATE (not finished), UNSUPPORTED
     * (Download/Maglev can't be written), INTERNAL (the move failed; the file stays where it was).
     */
    fun moveToPhoneStorage(id: String): Map<String, Any?> = changeFile(id) {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val res = call { NativeCore.nativeListTorrents() }
        if (!isOk(res)) return res
        val (dir, fallback) = StorageManager.resolveDefaultDownloadDir(c)
        if (fallback) return Json.failure("UNSUPPORTED", "Maglev can't write to Download/Maglev on this phone.")
        val links = Json.list(res["downloads"])
        val d = links.firstOrNull { it["id"] == id }
        if (d == null) {
            if (Json.list(res["torrents"]).none { it["id"] == id }) return Json.failure("NOT_FOUND", "That download isn't in your list")
            val moved = moveStorage(id, mapOf("kind" to "default"))
            return if (isOk(moved)) linkedMapOf("ok" to true, "folder" to MOVED_FOLDER_NAME) else moved
        }
        if (d["state"] != "finished") return Json.failure("INVALID_STATE", "This download isn't finished yet")
        val folder = d["folder"] as? String
        val name = d["name"] as? String
        if (folder == null || name.isNullOrEmpty()) return Json.failure("NOT_FOUND", "File not found")
        val key = DL_PREFIX + id
        val src = File(folder, name)
        if (!src.isFile) return Json.failure("NOT_FOUND", "That file isn't there any more.")
        val tree = stagedDownloadTree(c, d, id, folder, links)
        if (StorageManager.movedTo(c, key) != null || !StorageManager.isStagingPath(c, folder) ||
            !gaveUp(c, key, tree)) {
            return Json.failure("INVALID_STATE", "This file no longer needs to move.")
        }
        // The record names one move only, so a new one would leave the files of a cut-off one with nothing to delete them.
        if (!StorageManager.settleCutOffMove(c, key)) return Json.failure("INTERNAL", "Couldn't move the file. It's still in Maglev.")
        val hidden = StorageManager.moveScratch(dir)
        val save = { path: String, size: Long, scratch: String -> StorageManager.recordPhoneMove(c, key, path, size, scratch) }
        val dest = try {
            StorageManager.reservePhoneFile(dir, name) { save(it.absolutePath, src.length(), hidden.absolutePath) }
        } catch (_: Exception) {
            StorageManager.clearMovedTo(c, key)
            return Json.failure("INTERNAL", "Couldn't create the file. It's still in Maglev.")
        }
        val moved = try {
            StorageManager.moveRecorded(
                src, dest,
                record = save,
                cleanupFailed = { Log.w(TAG, "moved file is safe but the staged copy could not be removed") },
                scratch = hidden,
            )
        } catch (e: Exception) {
            Log.w(TAG, "move to phone storage failed (${e.javaClass.simpleName})")
            false
        }
        if (!moved) {
            StorageManager.clearMovedTo(c, key)
            return Json.failure("INTERNAL", "Couldn't move the file. It's still in Maglev.")
        }
        StorageManager.phoneMoveDone(c, key)
        // Its copy into the picked folder is settled: the sweep leaves it, and the row is a plain finished one.
        synchronized(downloadReceiptLock) {
            tree?.let { StorageManager.markCopied(c, key, folder, it) }
        }
        forgetCopyFailure(key)
        Notifications.cancel(c, Notifications.copyFailedId(id))
        try { scanPaths(c, dir.absolutePath, listOf(dest.name)) } catch (t: Throwable) { Log.w(TAG, "media scan failed", t) }
        pollNow()
        return linkedMapOf("ok" to true, "folder" to MOVED_FOLDER_NAME, "name" to dest.name)
    }

    /**
     * A link download's file where it really is: where "Move to phone storage" put it, when it is there, else its record's
     * folder. (folder, name).
     */
    private fun downloadFileOf(c: Context, id: String, folder: String, name: String): Pair<String, String> {
        val moved = StorageManager.movedTo(c, DL_PREFIX + id)?.let { File(it) }
        return if (moved != null && moved.isFile) (moved.parent ?: folder) to moved.name else folder to name
    }

    /** The torrent's own folder a debrid file was saved in, from its receipt. Null until the file is saved there. */
    private fun debridFolder(c: Context, d: Map<String, Any?>, key: String): FileActions.FolderLocation.Tree? {
        val actual = DebridDestination.copiedRoot(StorageManager.copiedPrefix(c, key)) ?: return null
        val uri = StorageManager.copiedUri(c, key)?.let { Uri.parse(it) } ?: return null
        val tree = runCatching {
            DocumentsContract.buildTreeDocumentUri(requireNotNull(uri.authority), DocumentsContract.getTreeDocumentId(uri))
        }.getOrNull() ?: return null
        if (!SafStorageManager.hasPersistedPermission(c, tree)) return null
        val saved = debridBatchId(d)?.let { StorageManager.batchBinding(c, it) }
        if (saved != null && (saved.tree != tree.toString() || saved.document.isBlank())) return null
        return FileActions.FolderLocation.Tree(tree.toString(), actual, saved?.document, own = true)
    }

    /** Opens the folder of a link download in any state. Same result shape as [openFolder]. */
    suspend fun openDownloadFolder(id: String): Map<String, Any?> {
        val c = requireCtx() ?: return Json.failure("ENGINE_UNAVAILABLE", "Module is not attached")
        val location = synchronized(downloadReceiptLock) {
            val res = call { NativeCore.nativeListTorrents() }
            if (!isOk(res)) return res
            val d = Json.list(res["downloads"]).firstOrNull { it["id"] == id }
                ?: return Json.failure("NOT_FOUND", "That download isn't in your list")
            val folder = (d["folder"] as? String)?.takeIf { it.isNotEmpty() }
                ?: return Json.failure("NOT_FOUND", "Folder not found")
            val at = downloadFileOf(c, id, folder, d["name"] as? String ?: "").first
            val relative = if (at == folder) DebridDestination.relative(d, StorageManager.stagingRoot(c)) else null
            when {
                relative != null && !StorageManager.isStagingPath(c, folder) ->
                    FileActions.FolderLocation.Local(DebridDestination.root(folder, relative))
                // A later folder choice must not redirect Open to an unrelated tree.
                relative != null -> debridFolder(c, d, DL_PREFIX + id) ?: return Json.failure("NOT_FOUND", "Folder not found")
                else -> FileActions.captureFolder(c, at, DL_PREFIX + id)
            }
        }
        return revealFolder(c, location)
    }

    // endregion

    // region Restart and storage

    /** Per-poll hook: storage health, background error notice, restart bookkeeping, resolve retry work. */
    private fun healthTick(torrents: List<Map<String, Any?>>, summary: TransferSummary) {
        val c = ctx ?: return
        StorageHealthDriver.onTelemetry(c, torrents)
        RestartPrefs.recordTick(c, summary.busy + summary.pausedByRules + summary.pausedBySchedule + copying.size + pendingSaved(c) +
            if (copyObserved || copyFailures.hasTimedRetry(lastPollAt)) 1 else 0)
        ResolveRetry.sync(c, torrents.any { it["health"] == "no_peers" })
    }

    /** App-in-front hook: the one-time "stopped by Android" notice, and a file health scan. */
    private fun onForegroundHealth() {
        val c = ctx ?: return
        if (RestartEntry.onAppOpen(c)) emit("onNotificationAction", mapOf("action" to "stopped_by_android", "message" to RestartEntry.STOPPED_NOTICE))
        // On the IO pool: a scan looks at every file on disk and must not hold up user actions on the control thread.
        if (initialized) ioScope.launch { scanFileHealth() }
    }

    /**
     * Scans every [FOREGROUND_SCAN_MS] while the app is on screen. The loop runs on the IO pool, not the control thread:
     * a scan is a long run of blocking disk checks, and user actions on the control thread would wait behind it. One
     * loop runs its scans one after another, and a pass is skipped while another scan or a Needs your choice answer is
     * running (Rust also skips a scan that starts while another runs). A pass with the engine not initialized does
     * nothing and the loop waits for the next one. Stopped by [onBackground].
     */
    private fun startForegroundScans() = synchronized(foregroundScanLock) {
        if (foregroundScanJob?.isActive == true) return@synchronized
        foregroundScanJob = ioScope.launch {
            while (isActive) {
                delay(FOREGROUND_SCAN_MS)
                if (!appInForeground) break
                if (!initialized || scansInFlight.get() > 0 || resolvesInFlight.get() > 0) continue
                scanFileHealth()
            }
        }
    }

    private fun stopForegroundScans() = synchronized(foregroundScanLock) {
        foregroundScanJob?.cancel()
        foregroundScanJob = null
    }

    private val debridAlerted = HashMap<String, String>()
    private var debridAlertedLoaded = false

    /**
     * Tells the user once when a debrid job stops and needs them (see [DebridAlerts]), only while the app is in the
     * background. What was told is kept in SharedPreferences, so a restart does not tell it again.
     */
    private fun notifyDebridStops(jobs: List<Map<String, Any?>>) {
        val c = ctx ?: return
        val p = c.getSharedPreferences("maglev_debrid_alerts", Context.MODE_PRIVATE)
        synchronized(debridAlerted) {
            if (!debridAlertedLoaded) {
                for ((k, v) in p.all) if (v is String) debridAlerted[k] = v
                debridAlertedLoaded = true
            }
            val plan = DebridAlerts.plan(debridAlerted, jobs, announce = !appInForeground)
            if (plan.next == debridAlerted) return
            val next = LinkedHashMap(plan.next)
            for (a in plan.post) {
                // Not posted (notifications off, permission missing): not told, so the next look tries again.
                if (!Notifications.notifyDebridStopped(c, a.jobId, a.title, a.text)) {
                    val before = debridAlerted[a.jobId]
                    if (before != null) next[a.jobId] = before else next.remove(a.jobId)
                }
            }
            for (id in plan.clear) Notifications.cancel(c, Notifications.debridId(id))
            if (next == debridAlerted) return
            debridAlerted.clear()
            debridAlerted.putAll(next)
            p.edit().clear().apply { for ((k, v) in next) putString(k, v) }.apply()
        }
    }

    /** True while the Rust engine runs in this process. */
    fun engineRunning(): Boolean = initialized

    /**
     * One round for the torrents a debrid service is still fetching, started by the service ([MaglevTorrentService]
     * with ACTION_DEBRID_WAIT). See [awaitDebridRound]; with nothing running at its end the service stops by itself.
     */
    fun debridWaitRound() {
        scope.launch {
            if (awaitDebridRound() == null) stopService()
        }
    }

    /**
     * One round for the debrid jobs, run to its end: the wait worker awaits it, so the process is not let go halfway.
     * Rust's own poller asks the service about each job every few seconds once the engine runs, so this starts the
     * engine, gives it [DEBRID_ROUND_MS] for an answer and keeps going, up to [DEBRID_ROUND_MAX_MS], while a job has a
     * step left to take in that time (see [DebridWait.midStep]), then polls once: a job that became ready has started its
     * downloads, and the poll hands them to the service as for any download. Waiting alone never keeps it on.
     *
     * Null when the round could not run (the restart rule says stay stopped, or the engine would not start); else
     * whether transfers are running at its end.
     */
    suspend fun awaitDebridRound(): Boolean? {
        val c = ctx ?: return null
        if (RestartPolicy.decide(RestartPrefs.input(c).copy(activeTorrents = RestartPolicy.UNKNOWN_COUNT)) == RestartDecision.StayStopped) return null
        if (!isOk(ensureStarted())) return null
        // An engine that already ran may be waiting to ask about a saved key again. Its jobs can't move before that.
        SavedKeyCheck.runDue(c, now = true)
        val started = SystemClock.elapsedRealtime()
        val endsAt = System.currentTimeMillis() + DEBRID_ROUND_MAX_MS
        while (true) {
            delay(DEBRID_ROUND_STEP_MS)
            val elapsed = SystemClock.elapsedRealtime() - started
            if (elapsed >= DEBRID_ROUND_MAX_MS) break
            if (elapsed < DEBRID_ROUND_MS) continue
            val res = call { NativeCore.nativeListTorrents() }
            if (!isOk(res)) break
            if (!SavedKeyCheck.pending() && !DebridWait.midStep(Json.list(res["debrid_jobs"]), endsAt)) break
        }
        try {
            pollOnce()
        } catch (t: Throwable) {
            Log.w(TAG, "poll failed", t)
        }
        return (lastSummary?.busy ?: 0) > 0
    }

    /** Polls once and says whether transfers run now. For a worker holding downloads with no service polling. */
    fun pollTransfersBusy(): Boolean {
        if (!initialized) return false
        try {
            pollOnce()
        } catch (t: Throwable) {
            Log.w(TAG, "poll failed", t)
        }
        return (lastSummary?.busy ?: 0) > 0
    }

    /** The ongoing notification for the transfers running now, for a worker that must hold them in the foreground. */
    fun ongoingNotification(c: Context): android.app.Notification? =
        lastNotice?.let { Notifications.ongoing(c, it) }

    /** Clears every no_peers tag so the 10 minute resolve window starts again. Starts the engine if needed. */
    fun resolveRetry() {
        val epoch = shutdownEpoch.get()
        scope.launch {
            val c = ctx ?: return@launch
            // A worker started the service for this: when there is nothing to do the service must not stay up on its own.
            if (RestartPolicy.decide(RestartPrefs.input(c).copy(activeTorrents = RestartPolicy.UNKNOWN_COUNT)) == RestartDecision.StayStopped) { stopService(); return@launch }
            if (!initialized && !isOk(ensureStartedSince(epoch))) { stopService(); return@launch }
            val list = call { NativeCore.nativeListTorrents() }
            for (t in Json.list(list["torrents"])) {
                if (t["health"] == "no_peers") (t["id"] as? String)?.let { setHealth(it, "") }
            }
            pollNow()
        }
    }

    // endregion

    /** False when nothing was handed over: no module listens for events, or it refused. */
    fun emit(name: String, body: Map<String, Any?>): Boolean {
        val to = emitter ?: return false
        return try {
            to(name, body)
            true
        } catch (t: Throwable) {
            Log.w(TAG, "event $name not delivered: ${t.message}")
            false
        }
    }

    /** JS took the `onTelemetry` list with this number. What changed while it was on its way goes out as a fresh list. */
    fun telemetryTaken(number: Long) {
        if (telemetryGate.taken(number)) redrawNow()
    }

    /** JS listens for `onTelemetry` from now on. A list sent before may never have been heard. */
    fun telemetryListening() {
        if (telemetryGate.listening()) redrawNow()
    }
}

/** Saves the bulk-pause keys and the next unfinished step of each folder import together. */
internal class HostPauseAllState(
    private val load: () -> Saved?,
    private val save: (Saved) -> Boolean,
) {
    enum class Step { COPY, CHECK, READY, DONE }
    data class Import(
        val tree: String, val resumeAt: Long?, val step: Step = Step.COPY,
        val manualPause: Boolean = false, val prepared: Boolean = false,
    )
    data class Saved(val keys: Set<String> = emptySet(), val imports: Map<String, Import> = emptyMap())
    class Attempt(val import: Import)

    private var saved: Saved? = null
    private val attempts = HashMap<String, Attempt>()
    private val attempted = HashSet<String>()
    private val suppressedStarts = HashSet<String>()
    private val preparedStarts = HashMap<String, Long>()
    private val unjournaled = HashMap<String, Import>()

    private fun state(): Saved = saved ?: load()?.also { saved = it } ?: Saved()

    private fun write(next: Saved): Boolean {
        if (next == state()) return true
        if (!save(next)) return false
        saved = next
        return true
    }

    @Synchronized
    fun keys(): Set<String> = state().keys

    @Synchronized
    fun remember(added: Set<String>): Boolean = write(state().copy(keys = keys() + added))

    @Synchronized
    fun forget(removed: Set<String>): Boolean = write(state().copy(keys = keys() - removed))

    /** A failed resume keeps its mark. A storage handoff must confirm it took over the pause. */
    @Synchronized
    fun completeResume(key: String, result: Map<String, Any?>, releaseToHealth: Boolean = false): Boolean {
        if (result["ok"] != true || (releaseToHealth && result["value"] != true)) return false
        return forget(setOf(key))
    }

    @Synchronized
    fun beginImport(key: String, tree: String, pausesBefore: Long, paused: Boolean, forAll: Boolean): Boolean {
        val current = state()
        val plan = Import(tree, null, manualPause = paused, prepared = true)
        if (!write(current.copy(
                keys = if (forAll) current.keys + key else current.keys,
                imports = current.imports + (key to plan),
            ))) return false
        preparedStarts.remove(key)
        if (!paused && !forAll) preparedStarts[key] = pausesBefore
        unjournaled.remove(key)
        attempted.remove(key)
        suppressedStarts.remove(key)
        return true
    }

    /** Only the caller that received the native finish acknowledgement can arm this start. */
    @Synchronized
    fun confirmImport(key: String, pauseCount: Long): Boolean {
        val current = state()
        val plan = current.imports[key]?.takeIf { it.prepared } ?: return false
        val requestedAt = preparedStarts.remove(key)
        val keys = if (requestedAt != null && requestedAt != pauseCount) current.keys + key else current.keys
        val confirmed = plan.copy(prepared = false, resumeAt = requestedAt?.takeIf { it == pauseCount })
        return write(current.copy(keys = keys, imports = current.imports + (key to confirmed)))
    }

    /** A refused initial save still leaves a live gate until the original folder can be saved. */
    @Synchronized
    fun retainUnjournaledImport(key: String, tree: String) {
        preparedStarts.remove(key)
        unjournaled[key] = Import(tree, null, manualPause = true)
    }

    /** [resumeAt] is the pause count of the Resume that asked for the check, or null for a check that starts nothing. */
    @Synchronized
    fun recoverStagingCheck(key: String, resumeAt: Long? = null): Boolean {
        if (isImporting(key) || hasFinishedImport(key)) return true
        val current = state()
        val plan = Import("", resumeAt, Step.CHECK, manualPause = resumeAt == null)
        return write(current.copy(imports = current.imports + (key to plan)))
    }

    @Synchronized
    fun isImporting(key: String): Boolean =
        key in unjournaled || state().imports[key]?.let { it.step != Step.DONE } == true

    @Synchronized
    fun hasFinishedImport(key: String): Boolean = key !in unjournaled && state().imports[key]?.step == Step.DONE

    @Synchronized
    fun importPausedByHand(key: String): Boolean =
        key in unjournaled || state().imports[key]?.manualPause == true || key in suppressedStarts

    @Synchronized
    fun importIsActive(key: String): Boolean = key in attempts

    @Synchronized
    fun claimImport(key: String, retry: Boolean): Attempt? {
        if (key in attempts || (!retry && key in attempted)) return null
        val current = state()
        val unsaved = unjournaled[key]
        val plan = unsaved ?: current.imports[key] ?: return null
        if (plan.step == Step.DONE) return null
        if (unsaved != null) {
            if (!retry || !write(current.copy(imports = current.imports + (key to unsaved)))) return null
            unjournaled.remove(key)
        }
        attempted.add(key)
        return Attempt(plan).also { attempts[key] = it }
    }

    @Synchronized
    fun releaseImport(key: String, attempt: Attempt, retryNextPoll: Boolean = false) {
        if (attempts[key] !== attempt) return
        attempts.remove(key)
        if (retryNextPoll) attempted.remove(key)
    }

    @Synchronized
    fun saveImportStep(key: String, attempt: Attempt, step: Step): Boolean {
        val current = state()
        val plan = current.imports[key] ?: return false
        if (attempts[key] !== attempt) return false
        return write(current.copy(imports = current.imports + (key to plan.copy(step = step))))
    }

    /** A Pause tap supersedes the import's start before Kotlin asks Rust. */
    @Synchronized
    fun pauseImportByHand(key: String): Boolean {
        val current = state()
        val plan = current.imports[key] ?: return true
        if (plan.step == Step.DONE) {
            if (key !in current.keys && key !in attempts) return true
            return write(current.copy(
                keys = current.keys - key,
                imports = current.imports + (key to plan.copy(manualPause = true)),
            ))
        }
        preparedStarts.remove(key)
        suppressedStarts.add(key)
        return write(current.copy(imports = current.imports + (key to plan.copy(resumeAt = null, manualPause = true))))
    }

    /** Null means storage refused the pause. */
    @Synchronized
    fun pauseImport(key: String): Boolean? {
        val current = state()
        val plan = current.imports[key] ?: return false
        if (plan.step == Step.DONE || plan.resumeAt == null) return false
        suppressedStarts.add(key)
        if (!write(current.copy(
                keys = current.keys + key,
                imports = current.imports + (key to plan.copy(resumeAt = null)),
            ))) return null
        suppressedStarts.remove(key)
        return true
    }

    @Synchronized
    fun abortImport(key: String, keepBulkMark: Boolean): Boolean {
        val current = state()
        val plan = current.imports[key] ?: return false
        preparedStarts.remove(key)
        suppressedStarts.add(key)
        return write(current.copy(
            keys = if (keepBulkMark) current.keys else current.keys - key,
            imports = current.imports + (key to plan.copy(resumeAt = null, manualPause = true)),
        ))
    }

    @Synchronized
    fun resumeImport(key: String, pauseCount: Long): Boolean {
        val current = state()
        val plan = current.imports[key]?.takeIf { it.step != Step.DONE } ?: return false
        val resumed = plan.copy(resumeAt = pauseCount, manualPause = false, prepared = false)
        if (!write(current.copy(imports = current.imports + (key to resumed)))) return false
        preparedStarts.remove(key)
        suppressedStarts.remove(key)
        return true
    }

    /** Retire the gate before any native resume. A failed save leaves the verified row paused. */
    @Synchronized
    fun finishImport(key: String, attempt: Attempt, pauseCount: Long, stopping: Boolean): Boolean? {
        val current = state()
        val plan = current.imports[key] ?: return null
        if (attempts[key] !== attempt || plan.step != Step.READY) return null
        val resumeAt = plan.resumeAt?.takeUnless { plan.prepared || key in suppressedStarts }
        val start = resumeAt == pauseCount && !stopping
        val keys = when {
            plan.manualPause -> current.keys - key
            !start && resumeAt != null -> current.keys + key
            else -> current.keys
        }
        val done = plan.copy(step = Step.DONE, resumeAt = null, prepared = false)
        if (!write(current.copy(keys = keys, imports = current.imports + (key to done)))) return null
        suppressedStarts.remove(key)
        return start
    }

    /** Preserve a newer manual pause even if bulk reconciliation is still finishing. */
    @Synchronized
    fun rememberStagedBulkPause(key: String, attempt: Attempt): Boolean {
        val current = state()
        val plan = current.imports[key]
        if (attempts[key] !== attempt || plan?.step != Step.DONE || plan.manualPause) return true
        return write(current.copy(keys = current.keys + key))
    }

    /** Rust confirmed that the row is paused again after a failed start. */
    @Synchronized
    fun retryCheckedImport(key: String, attempt: Attempt, resumeAt: Long?): Boolean {
        val current = state()
        val plan = current.imports[key] ?: return false
        if (attempts[key] !== attempt || plan.step != Step.DONE) return false
        return write(current.copy(imports = current.imports + (key to plan.copy(step = Step.READY, resumeAt = resumeAt))))
    }

    /** The user chose a fresh folder or explicitly let Rust take over the foreign files. */
    @Synchronized
    fun releaseImportForChoice(key: String): Boolean {
        if (key in attempts) return false
        val current = state()
        val plan = unjournaled[key] ?: current.imports[key] ?: return true
        val done = plan.copy(step = Step.DONE, resumeAt = null, prepared = false)
        if (!write(current.copy(imports = current.imports + (key to done)))) return false
        unjournaled.remove(key)
        preparedStarts.remove(key)
        suppressedStarts.remove(key)
        return true
    }

    @Synchronized
    fun cancelImport(key: String): Boolean {
        val current = state()
        if (!write(current.copy(imports = current.imports - key))) return false
        unjournaled.remove(key)
        preparedStarts.remove(key)
        attempted.remove(key)
        suppressedStarts.remove(key)
        return true
    }

    /** A worker already inside a provider call keeps its claim until it returns. */
    @Synchronized
    fun retryImportsOnNextStart() = attempted.clear()
}

/** Start after the previous attempt, even if it failed. Earlier retries must not starve later saved copies. */
internal fun moveOnOrder(torrents: List<Map<String, Any?>>, after: String?): Iterable<Map<String, Any?>> {
    if (after == null) return torrents
    val start = torrents.indexOfFirst { it["id"] == after } + 1
    if (start == 0 || start == torrents.size) return torrents
    return (torrents.asSequence().drop(start) + torrents.asSequence().take(start)).asIterable()
}

internal fun shouldPauseRestoredTorrent(
    pausesBefore: Long, pauseCount: Long, queueMarked: Boolean, snapshot: Map<*, *>,
): Boolean {
    if (pausesBefore == pauseCount || queueMarked || snapshot["all_skipped"] == true) return false
    if (snapshot["paused_by"] in setOf("user", "seed_limit")) return false
    if (snapshot["health"] in setOf("files_changed", "files_missing", "files_foreign", "files_mismatch", "no_peers")) return false
    return snapshot["state"] in setOf("DOWNLOADING", "SEEDING", "QUEUED", "INITIALIZING", "CHECKING", "PAUSED", "COMPLETED")
}

/** A zero-byte result is only conclusive if cleanup completed and did not inherit an older witness. */
internal fun canClearStagedFreeWitness(freed: Long, uncertain: Boolean, previouslyFreed: Boolean): Boolean =
    freed == 0L && !uncertain && !previouslyFreed

/** True when a staged file that held data is gone, whatever paused the torrent. Null when a look failed. */
internal fun stagedDataGone(
    snapshot: Map<*, *>?, files: Any?, isStaging: (String) -> Boolean, exists: (String, String) -> Boolean?,
): Boolean? {
    val folder = (snapshot?.get("output_folder") as? String)?.takeIf { it.isNotBlank() } ?: return null
    if (!isStaging(folder)) return false
    var unknown = false
    for (record in files as? List<*> ?: emptyList<Any?>()) {
        val file = record as? Map<*, *> ?: continue
        if (file["included"] == false || Json.long(file["progress_bytes"]) <= 0L) continue
        val path = (file["path"] as? String)?.takeIf { it.isNotBlank() }
        when (path?.let { exists(folder, it) }) {
            false -> return true
            null -> unknown = true
            true -> Unit
        }
    }
    return if (unknown) null else false
}

/** True when a needed staged file is absent, false when the marker is obsolete, null for incomplete evidence. */
internal fun stagedFilesMissing(
    snapshot: Map<*, *>?, files: Any?, isStaging: (String) -> Boolean, exists: (String, String) -> Boolean?,
): Boolean? {
    val folder = (snapshot?.get("output_folder") as? String)?.takeIf { it.isNotBlank() } ?: return null
    if (!isStaging(folder)) return false
    val records = (files as? List<*>)?.takeIf { it.isNotEmpty() } ?: return null
    if (!snapshot.containsKey("paused_by")) return null
    if (snapshot["paused_by"] != "seed_limit") return false
    var unknown = false
    var included = false
    for (record in records) {
        val file = record as? Map<*, *>
        val selected = file?.get("included") as? Boolean
        if (selected == false) continue
        val path = (file?.get("path") as? String)?.takeIf { it.isNotBlank() }
        if (selected != true || path == null) {
            unknown = true
            continue
        }
        included = true
        when (exists(folder, path)) {
            false -> return true
            null -> unknown = true
            true -> Unit
        }
    }
    return if (unknown || !included) null else false
}
