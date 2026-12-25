package com.maglev.engine

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.os.Process
import android.os.SystemClock
import android.util.Log

/**
 * The saved side of [JoinTries]: a small preferences file with the marks, and which process wrote them and when, so Android
 * can be asked how that process ended.
 */
internal class JoinMarksStore(private val context: () -> Context?) {
    private fun prefs() = context()?.getSharedPreferences("maglev_joins", Context.MODE_PRIVATE)

    fun load(): JoinMarks? {
        val p = prefs() ?: return null
        val crashes = HashMap<String, Int>()
        for ((k, v) in p.all) if (k.startsWith(CRASHES) && v is Int) crashes[k.removePrefix(CRASHES)] = v
        return JoinMarks(p.getStringSet(RUNNING, null)?.toSet() ?: emptySet(), crashes)
    }

    /** On disk when it answers true: the next thing the caller does may be what closes the app. */
    fun save(m: JoinMarks): Boolean {
        val e = (prefs() ?: return true).edit().clear()
        if (m.running.isNotEmpty()) e.putStringSet(RUNNING, m.running)
        for ((id, n) in m.crashes) e.putInt(CRASHES + id, n)
        e.putInt(PID, Process.myPid()).putLong(SAVED_AT, System.currentTimeMillis())
        return e.commit().also { if (!it) Log.w("JoinMarksStore", "join: couldn't save the marks") }
    }

    /** Whether the process that wrote the marks ended by its own doing (see [endedByItself]). Call it before [save]. */
    fun crashed(): Boolean {
        val c = context() ?: return true
        val p = prefs() ?: return true
        val savedAt = p.getLong(SAVED_AT, 0)
        val restarted = System.currentTimeMillis() - SystemClock.elapsedRealtime() > savedAt
        val reason = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) null else try {
            // A note from before the marks were written is about an older process with the same number.
            c.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, p.getInt(PID, 0), 1)
                .firstOrNull { it.timestamp >= savedAt }?.reason
        } catch (t: Throwable) {
            Log.w("JoinMarksStore", "join: couldn't read how Maglev ended (${t.javaClass.simpleName})")
            null
        }
        Log.i("JoinMarksStore", "join: Maglev ended while joining, reason $reason, phone restarted $restarted")
        return endedByItself(reason, restarted)
    }

    companion object {
        private const val RUNNING = "running"
        private const val CRASHES = "crashes:"
        private const val PID = "pid"
        private const val SAVED_AT = "saved_at"

        /**
         * True for a crash, a freeze or using too much. [reason] is Android's note of how the process ended (Android 11 and
         * newer), null when there is none. Low memory isn't the join's doing: a join needs little of it. Without a note only
         * a phone that restarted is known to be innocent; anything else counts, or a join that closes Maglev on an older
         * Android would never be stopped.
         */
        fun endedByItself(reason: Int?, phoneRestarted: Boolean): Boolean = when (reason) {
            null -> !phoneRestarted
            ApplicationExitInfo.REASON_CRASH,
            ApplicationExitInfo.REASON_CRASH_NATIVE,
            ApplicationExitInfo.REASON_ANR,
            ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE,
            -> true
            else -> false
        }
    }
}
