package com.maglev.engine.lists

import android.app.ActivityManager
import android.content.Context
import android.os.Process
import android.os.SystemClock
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.maglev.engine.browser.WebViewSupport
import com.maglev.engine.browser.filters.FilterStore
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Keeps the browser's filter lists current with Maglev closed: once a day, on an unmetered network (the same rule as
 * the app's own daily check, which never spends mobile data on the lists). It exists only while "Update lists
 * automatically" is on. Which lists are on is read from [FilterStore], which JS keeps in step, so the job needs nothing
 * from the JavaScript side.
 *
 * The update is [FilterStore.update]: conditional requests, the checks, one compile and the canaries, and a swap only
 * when everything passed. Wi-Fi only and VPN only are checked there too.
 *
 * A compile can take the process down on a phone short of memory. After two daily runs in a row that never came back,
 * the job stops until Maglev is updated or Update now is tapped, so it can't keep killing the app in the background.
 * On a low-RAM phone it also waits until the process has been up a couple of minutes, so it doesn't start in a process
 * the low-memory killer is about to take.
 *
 * WorkManager: https://developer.android.com/reference/androidx/work/PeriodicWorkRequest.Builder,
 * https://developer.android.com/reference/androidx/work/NetworkType#UNMETERED,
 * https://developer.android.com/reference/androidx/work/ExistingPeriodicWorkPolicy#KEEP
 */
object ListsUpdater {
    const val UNIQUE = "maglev-lists-update"
    const val UNIQUE_QUICK_FIX = "maglev-lists-quick-fix"
    private const val PREFS = "maglev_lists_work"
    private const val AUTO = "auto"
    private const val KILLS = "killedRuns"
    private const val QUICK_FIX_KILLS = "killedQuickFixRuns"
    private const val KILLS_STAMP = "killedRunsInstall"
    private const val MAX_KILLED = 2
    private const val QUICK_FIX_INTERVAL_HOURS = 8L
    private const val LOW_RAM_UPTIME_MS = 2 * 60 * 1000L

    /** Schedules the daily job (and the optional 8-hour quick-fix job on non-low-memory phones), or cancels them. Safe to call often. Never throws. */
    fun apply(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(AUTO, enabled).apply()
        try {
            val wm = WorkManager.getInstance(context)
            if (!enabled) {
                wm.cancelUniqueWork(UNIQUE)
                wm.cancelUniqueWork(UNIQUE_QUICK_FIX)
                return
            }
            val unmetered = Constraints.Builder().setRequiredNetworkType(NetworkType.UNMETERED).build()
            val req = PeriodicWorkRequest.Builder(ListsUpdateWorker::class.java, 1, TimeUnit.DAYS)
                .setConstraints(unmetered)
                .build()
            // KEEP leaves the running schedule alone.
            wm.enqueueUniquePeriodicWork(UNIQUE, ExistingPeriodicWorkPolicy.KEEP, req)
            if (WebViewSupport.lowMemory(context)) {
                wm.cancelUniqueWork(UNIQUE_QUICK_FIX)
            } else {
                val quickReq = PeriodicWorkRequest.Builder(QuickFixUpdateWorker::class.java, QUICK_FIX_INTERVAL_HOURS, TimeUnit.HOURS)
                    .setConstraints(unmetered)
                    .build()
                wm.enqueueUniquePeriodicWork(UNIQUE_QUICK_FIX, ExistingPeriodicWorkPolicy.KEEP, quickReq)
            }
        } catch (t: Throwable) {
            Log.w("MaglevLists", "could not schedule the list update: ${t.message}")
        }
    }

    /** "Update lists automatically": on until JS says otherwise. Lists that arrive without a tap follow it too. */
    fun autoOn(context: Context): Boolean = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(AUTO, true)

    /** Update now was tapped: the daily and quick-fix jobs may run again. */
    fun clearKilled(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putInt(KILLS, 0).putInt(QUICK_FIX_KILLS, 0).apply()
    }

    /** When this copy of Maglev was installed or updated: an app update clears the counts of killed runs. */
    private fun installStamp(context: Context): Long = try {
        context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
    } catch (_: Exception) {
        0L
    }

    private fun resetKilledOnAppUpdate(context: Context) {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val stamp = installStamp(context)
        if (p.getLong(KILLS_STAMP, -1L) != stamp) {
            p.edit().putLong(KILLS_STAMP, stamp).putInt(KILLS, 0).putInt(QUICK_FIX_KILLS, 0).apply()
        }
    }

    /** Null when the daily run may go ahead, else why it waits. */
    internal fun holdReason(context: Context): String? {
        resetKilledOnAppUpdate(context)
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (p.getInt(KILLS, 0) >= MAX_KILLED) return "two runs in a row never finished"
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val uptime = SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime()
        if (am?.isLowRamDevice == true && uptime < LOW_RAM_UPTIME_MS) return LOW_RAM_WAIT
        return null
    }

    /** Null when the 8-hour quick-fix run may go ahead, else why it waits. Uses its own kill counter so it can never disable daily updates. */
    internal fun quickFixHoldReason(context: Context): String? {
        resetKilledOnAppUpdate(context)
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (p.getInt(QUICK_FIX_KILLS, 0) >= MAX_KILLED) return "two quick-fix runs in a row never finished"
        return null
    }

    internal const val LOW_RAM_WAIT = "low-RAM phone, process just started"

    /** Counted before the run and cleared after it, so a run the process never came back from stays counted. */
    internal fun markRun(context: Context, running: Boolean) {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        p.edit().putInt(KILLS, if (running) p.getInt(KILLS, 0) + 1 else 0).commit()
    }

    /** Separate counter for quick-fix compiles so background kills there never disable full daily list updates. */
    internal fun markQuickFixRun(context: Context, running: Boolean) {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        p.edit().putInt(QUICK_FIX_KILLS, if (running) p.getInt(QUICK_FIX_KILLS, 0) + 1 else 0).commit()
    }
}

/** One daily try. No network or a server error is retried twice; a list that fails its checks waits for tomorrow. */
class ListsUpdateWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val c = applicationContext
        // A cold process has never asked the WebView, and below Android 8 an unasked answer ends the run with
        // WAITS_FOR_BROWSER every day. The first ask belongs on the main thread, and only a run that isn't held asks:
        // a held run (Wi-Fi only, say) never touches the WebView.
        val hold = ListsUpdater.holdReason(c)
        if (hold == null && WebViewSupport.unprobedLegacy()) {
            withContext(Dispatchers.Main) { runCatching { WebViewSupport.probe() } }
        }
        if (hold != null) {
            Log.i("MaglevLists", "background filter update waits: $hold")
            return@withContext if (hold == ListsUpdater.LOW_RAM_WAIT) Result.retry() else Result.success()
        }
        try {
            ListsUpdater.markRun(c, true)
            val r = FilterStore.update(c, background = true)
            ListsUpdater.markRun(c, false)
            val kind = (r["result"] as? Map<*, *>)?.get("kind") as? String
            Log.i("MaglevLists", "background filter update: ${kind ?: r["code"]}")
            if (kind == "failed" && runAttemptCount < 2) Result.retry() else Result.success()
        } catch (t: Throwable) {
            ListsUpdater.markRun(c, false)
            Log.w("MaglevLists", "background filter update failed: ${t.message}")
            Result.success()
        }
    }
}

/** Optional 8-hour fast-tier refresh for hotfix lists (`ubo-quick-fixes`) on non-low-memory devices. */
class QuickFixUpdateWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val c = applicationContext
        if (!ListsUpdater.autoOn(c) || WebViewSupport.lowMemory(c)) return@withContext Result.success()
        val hold = ListsUpdater.quickFixHoldReason(c)
        if (hold != null) {
            Log.i("MaglevLists", "background quick-fix update waits: $hold")
            return@withContext Result.success()
        }
        try {
            ListsUpdater.markQuickFixRun(c, true)
            val r = FilterStore.updateQuickFixes(c)
            ListsUpdater.markQuickFixRun(c, false)
            val kind = (r["result"] as? Map<*, *>)?.get("kind") as? String
            Log.i("MaglevLists", "background quick-fix update: ${kind ?: r["code"]}")
            if (kind == "failed" && runAttemptCount < 2) Result.retry() else Result.success()
        } catch (t: Throwable) {
            ListsUpdater.markQuickFixRun(c, false)
            Log.w("MaglevLists", "background quick-fix update failed: ${t.message}")
            Result.success()
        }
    }
}
