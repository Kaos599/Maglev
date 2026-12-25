package com.maglev.engine

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.util.Log
import com.maglev.engine.feeds.FeedScheduler
import com.maglev.engine.schedule.ScheduleManager
import com.maglev.engine.service.BackgroundStart
import com.maglev.engine.service.MaglevTorrentService
import com.maglev.engine.service.Notifications

enum class RestartEntryKind { BootCompleted, PackageReplaced, StickyRestart, AppOpen }

/** What an entry point must do besides re-arming the alarm and the feed worker, which always happens. */
data class RestartPlan(
    /** Try a headless foreground start. */
    val start: Boolean,
    /** Post the "Tap to continue" reminder when no start happened (not tried, or refused). */
    val remind: Boolean,
)

/** Pure decisions for restarting downloads after boot, an update or a swipe-away. No android.* imports. */
object RestartEntryPolicy {
    /** Android 15 stops BOOT_COMPLETED receivers from starting dataSync services. Older releases allow it. */
    fun canStartFromBoot(useSpecialUse: Boolean, sdk: Int): Boolean = useSpecialUse || sdk < 35

    fun plan(
        kind: RestartEntryKind,
        input: RestartInput,
        resumeAfterRestart: Boolean,
        useSpecialUse: Boolean,
        sdk: Int,
    ): RestartPlan {
        // A sticky restart already runs inside the service, and AppOpen has its own check.
        if (kind == RestartEntryKind.StickyRestart || kind == RestartEntryKind.AppOpen) return RestartPlan(false, false)
        if (RestartPolicy.decide(input) == RestartDecision.StayStopped || !resumeAfterRestart) return RestartPlan(false, false)
        return RestartPlan(start = canStartFromBoot(useSpecialUse, sdk), remind = true)
    }

    /** A card is back: does Maglev start for the [waits] downloads on it? A start of the phone tells of its card too. */
    fun goesOnWithCard(waits: Int, resumeAfterRestart: Boolean, input: RestartInput): Boolean =
        waits > 0 && resumeAfterRestart && RestartPolicy.decide(input.copy(activeTorrents = waits)) != RestartDecision.StayStopped

    fun reminderTitle(count: Int): String = when {
        count == 1 -> "Tap to continue 1 download"
        count > 1 -> "Tap to continue $count downloads"
        else -> "Tap to continue your downloads"
    }

    /** Heartbeat gap above which Android is assumed to have killed the process. */
    const val GAP_MS = 2 * 60_000L

    /** When the app opens: gap > 2 min, the last state was running, and the service is not running now. */
    fun shouldShowStoppedNotice(nowMs: Long, heartbeatAtMs: Long, wasRunning: Boolean, serviceRunning: Boolean): Boolean =
        heartbeatAtMs > 0L && nowMs - heartbeatAtMs > GAP_MS && wasRunning && !serviceRunning
}

/** The cards that downloads wait for, each as "how many, its folder". The folder has the card's own id in it. No android.* imports. */
object CardWaits {
    private val card = Regex("^/storage/([^/]+)")

    private fun root(path: String?): String? =
        path?.let { card.find(it) }?.takeIf { it.groupValues[1].lowercase() !in setOf("emulated", "self") }?.value?.uppercase()

    fun of(folders: List<String?>): Set<String> =
        folders.filter { root(it) != null }.groupBy { root(it) }.values
            .map { same -> "${same.size} ${card.find(same.first()!!)!!.value}" }.toSet()

    /** How many wait for the drive that Android mounted at [mounted]. */
    fun on(waits: Set<String>, mounted: String?): Int {
        val root = root(mounted) ?: return 0
        return waits.filter { root(it.substringAfter(' ')) == root }.sumOf { it.substringBefore(' ').toIntOrNull() ?: 0 }
    }
}

/** SharedPreferences keys read headless. The literals match the private constants in EngineHost. */
object RestartPrefs {
    const val ENGINE = "maglev_engine"
    const val GOV = "maglev_governance"
    const val KEY_USER_SHUTDOWN = "user_shutdown"
    const val KEY_USER_PAUSED_ALL = "user_paused_all"
    const val KEY_WANTED = "service_wanted"
    const val KEY_LAST_ACTIVE = "lastActiveCount"
    const val KEY_HEARTBEAT = "heartbeat_at"
    const val KEY_RESUME_AFTER_RESTART = "resumeAfterRestart"
    /** Timestamp of the newest user-requested exit already acted on, so one exit restarts the service once. */
    const val KEY_EXIT_HANDLED = "user_exit_handled_at"
    /** The cards that were out, and waited for, when Maglev last looked ([CardWaits]). */
    private const val KEY_CARD_WAITS = "card_waits_for"
    private const val HEARTBEAT_EVERY_MS = 10_000L

    @Volatile private var lastBeat = 0L

    fun resumeAfterRestart(c: Context): Boolean =
        c.getSharedPreferences(GOV, Context.MODE_PRIVATE).getBoolean(KEY_RESUME_AFTER_RESTART, true)

    /** For the module's setGovernance, once JS pushes the setting. */
    fun setResumeAfterRestart(c: Context, value: Boolean) {
        c.getSharedPreferences(GOV, Context.MODE_PRIVATE).edit().putBoolean(KEY_RESUME_AFTER_RESTART, value).apply()
    }

    /** Called on every telemetry tick: the heartbeat (throttled to 10 s) and [KEY_LAST_ACTIVE] when it changes. */
    fun recordTick(c: Context, activeCount: Int) {
        val p = c.getSharedPreferences(ENGINE, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val e = p.edit()
        var dirty = false
        if (now - lastBeat >= HEARTBEAT_EVERY_MS) { lastBeat = now; e.putLong(KEY_HEARTBEAT, now); dirty = true }
        if (p.getInt(KEY_LAST_ACTIVE, Int.MIN_VALUE) != activeCount) { e.putInt(KEY_LAST_ACTIVE, activeCount); dirty = true }
        if (dirty) e.apply()
    }

    fun cardWaits(c: Context): Set<String> =
        c.getSharedPreferences(ENGINE, Context.MODE_PRIVATE).getStringSet(KEY_CARD_WAITS, null).orEmpty()

    /** [folders]: of every download that waits for a card that is out. */
    fun recordCardWaits(c: Context, folders: List<String?>) {
        val waits = CardWaits.of(folders)
        if (cardWaits(c) != waits) c.getSharedPreferences(ENGINE, Context.MODE_PRIVATE).edit().putStringSet(KEY_CARD_WAITS, waits).apply()
    }

    /** Persisted intent plus the last known active count. A missing count (older install) is UNKNOWN. */
    fun input(c: Context): RestartInput {
        val p = c.getSharedPreferences(ENGINE, Context.MODE_PRIVATE)
        return RestartInput(
            userShutdown = p.getBoolean(KEY_USER_SHUTDOWN, false),
            userPausedAll = p.getBoolean(KEY_USER_PAUSED_ALL, false),
            scheduleHeld = ScheduleManager.isHeld(c),
            activeTorrents = if (p.contains(KEY_LAST_ACTIVE)) p.getInt(KEY_LAST_ACTIVE, 0) else RestartPolicy.UNKNOWN_COUNT,
        )
    }
}

/** Android side of the restart-after-boot rules. Every entry point (boot, package update, sticky restart) runs [run]. */
object RestartEntry {
    private const val TAG = "MaglevRestart"
    const val STOPPED_NOTICE = "Maglev was stopped by Android. Downloads resumed."

    fun run(context: Context, kind: RestartEntryKind) {
        val c = context.applicationContext
        try {
            EngineHost.attach(c)
            ScheduleManager.rearm(c)
            FeedScheduler.apply(c)
            val input = RestartPrefs.input(c)
            val plan = RestartEntryPolicy.plan(
                kind, input, RestartPrefs.resumeAfterRestart(c),
                MaglevTorrentService.USE_SPECIAL_USE_FGS, Build.VERSION.SDK_INT,
            )
            val started = plan.start && BackgroundStart.start(c, MaglevTorrentService.ACTION_RESTART)
            if (plan.remind && !started) Notifications.notifyContinue(c, input.activeTorrents)
        } catch (t: Throwable) {
            Log.w(TAG, "restart entry $kind failed", t)
        }
    }

    /**
     * A card is back, at [mounted]. Android tells of every drive, and of each one again after a start of the phone. While the service runs it hears that itself. Otherwise Maglev starts for the downloads that waited
     * for a card, or says so where Android allows no start from the background.
     */
    fun cardBack(context: Context, mounted: String?) {
        val c = context.applicationContext
        try {
            EngineHost.attach(c)
            val waits = CardWaits.on(RestartPrefs.cardWaits(c), mounted)
            if (MaglevTorrentService.instance != null || waits == 0) return
            if (!RestartEntryPolicy.goesOnWithCard(waits, RestartPrefs.resumeAfterRestart(c), RestartPrefs.input(c))) return
            if (!BackgroundStart.start(c, MaglevTorrentService.ACTION_CARD_BACK)) Notifications.notifyContinue(c, waits)
        } catch (t: Throwable) {
            Log.w(TAG, "could not go on after a card came back", t)
        }
    }

    /**
     * True once per user-requested exit: the newest process exit of this app was REASON_USER_REQUESTED and is
     * newer than the last one handled. API 30+ only (https://developer.android.com/reference/android/app/ActivityManager#getHistoricalProcessExitReasons(java.lang.String,%20int,%20int)).
     */
    private fun userStoppedSinceLastCheck(c: Context, p: android.content.SharedPreferences): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
        return try {
            val am = c.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val last = am.getHistoricalProcessExitReasons(c.packageName, 0, 1).firstOrNull() ?: return false
            if (last.reason != android.app.ApplicationExitInfo.REASON_USER_REQUESTED) return false
            if (last.timestamp <= p.getLong(RestartPrefs.KEY_EXIT_HANDLED, 0L)) return false
            p.edit().putLong(RestartPrefs.KEY_EXIT_HANDLED, last.timestamp).apply()
            true
        } catch (t: Throwable) {
            Log.w(TAG, "exit reasons unavailable", t)
            false
        }
    }

    /**
     * AppOpen row. Returns true when the one-time notice is due: the service is started again and the caller
     * tells JS. The heartbeat is reset so the notice cannot repeat.
     */
    fun onAppOpen(c: Context): Boolean {
        val p = c.getSharedPreferences(RestartPrefs.ENGINE, Context.MODE_PRIVATE)
        val running = p.getBoolean(RestartPrefs.KEY_WANTED, false) &&
            p.getInt(RestartPrefs.KEY_LAST_ACTIVE, 0) > 0 &&
            !p.getBoolean(RestartPrefs.KEY_USER_SHUTDOWN, false) &&
            !p.getBoolean(RestartPrefs.KEY_USER_PAUSED_ALL, false)
        val now = System.currentTimeMillis()
        val serviceRunning = MaglevTorrentService.instance != null
        // Task Manager "Stop" (API 33+) removes the foreground notification and kills the process with no callback.
        // The heartbeat gap may be under 2 minutes, so the exit reason decides too. Work that was running comes back.
        val userStopped = running && !serviceRunning && userStoppedSinceLastCheck(c, p)
        val due = userStopped || RestartEntryPolicy.shouldShowStoppedNotice(
            now, p.getLong(RestartPrefs.KEY_HEARTBEAT, 0L), running, serviceRunning,
        )
        if (due) {
            p.edit().putLong(RestartPrefs.KEY_HEARTBEAT, now).apply()
            BackgroundStart.start(c, MaglevTorrentService.ACTION_RESTART)
        }
        return due
    }
}
