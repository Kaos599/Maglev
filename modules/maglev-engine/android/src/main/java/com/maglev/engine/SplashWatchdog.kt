package com.maglev.engine

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.window.SplashScreenView
import androidx.annotation.RequiresApi
import org.json.JSONArray
import org.json.JSONObject

/**
 * Holds the launch splash over a slow start, and records a startup that never draws.
 *
 * The launch splash is the starting window of MainActivity's launch theme. It normally leaves when React
 * draws its first frame, but that frame is only the waiting background: the engine may still be starting,
 * for up to the 15 s the app waits for it. So the first draw is held - a pre-draw listener on the content
 * view returns false, which cancels the frame and keeps the starting window - until [EngineHost.isRunning]
 * answers, or until the app's own engine wait has passed since that first frame (counted from it, because
 * JS starts the wait when it mounts). A failed start then still reaches its error screen.
 *
 * The hold cancels frames only: layout, effects, timers and the engine start run underneath.
 *
 * It also records a startup that never draws, whatever happens in JavaScript. A render error that a
 * boundary catches above that code, a blocked JS thread, or a JS start that never finishes would leave the
 * splash there forever, over an app that is otherwise alive.
 *
 * So once the activity has been in front for [STALL_MS] without drawing once, this records a stuck start. On
 * Android 12 and later the system also hands its splash over as a SplashScreenView in the decor view, which
 * the exit listener normally fades out and removes; if one is still in the window then (a hand-off nobody
 * removed), it removes it. Each case is written to [SplashNotes], which JS moves into the crash log
 * (utils/crashLog.ts), so the crash report shows it.
 *
 * Registered as an activity lifecycle callback by MaglevEngineModule. Every callback runs on the main thread.
 */
class SplashWatchdog : Application.ActivityLifecycleCallbacks {
    private val main = Handler(Looper.getMainLooper())
    private var drawn = false
    private var watched: View? = null
    private var listening = false
    private var pending: Runnable? = null

    /** The content view whose first draw is held, and the check that lets it through. */
    private var held: View? = null
    private var holdDeadline = 0L
    private var holdCheck: Runnable? = null

    // Cancels every draw while the splash is held. The window stays invalidated, so removing it lets the next frame draw.
    private val onPreDraw = ViewTreeObserver.OnPreDrawListener {
        if (EngineHost.isRunning()) {
            main.post { release() }
            return@OnPreDrawListener true
        }
        if (holdDeadline == 0L) {
            // The first frame means the app has mounted and is waiting: its engine wait starts now.
            holdDeadline = SystemClock.uptimeMillis() + HOLD_MS
            scheduleCheck()
        }
        false
    }

    private val onDraw = ViewTreeObserver.OnDrawListener {
        if (!drawn) {
            drawn = true
            // Android refuses to remove a draw listener from inside onDraw.
            main.post { stopWatching() }
        }
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
        val decor = activity.window?.decorView ?: return
        hold(activity)
        watched = decor
        // Listen on the window's own observer, which exists from attach on, rather than on the stand-in observer a view
        // has before attach: no draw can come before attach, and nothing depends on how the stand-in is carried over.
        if (decor.isAttachedToWindow) {
            startWatching(decor)
        } else {
            decor.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
                override fun onViewAttachedToWindow(v: View) {
                    v.removeOnAttachStateChangeListener(this)
                    if (watched === v && !drawn) startWatching(v)
                }

                override fun onViewDetachedFromWindow(v: View) = Unit
            })
        }
    }

    // Counted from each return to the front: a splash behind another app is nobody's problem yet.
    override fun onActivityResumed(activity: Activity) {
        cancel()
        val check = Runnable { check(activity) }
        pending = check
        main.postDelayed(check, STALL_MS)
    }

    // A held window behind another app is nobody's problem, and the next return starts the check again.
    override fun onActivityPaused(activity: Activity) {
        cancel()
        release()
    }

    override fun onActivityDestroyed(activity: Activity) {
        cancel()
        release()
        stopWatching()
    }

    override fun onActivityStarted(activity: Activity) = Unit
    override fun onActivityStopped(activity: Activity) = Unit
    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit

    private fun check(activity: Activity) {
        pending = null
        if (activity.isFinishing || activity.isDestroyed) return
        var note: String? = null
        // A splash that never went away is a stuck app, which About counts as a crash. The other note is a slow start.
        var stuck = false
        if (!drawn) {
            stuck = true
            note = "Splash still up after ${STALL_MS / 1000} s"
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && removeLeftSplash(activity)) {
            note = note ?: "Splash left over the app after ${STALL_MS / 1000} s"
        }
        note?.let { SplashNotes.add(activity.applicationContext, it, stuck) }
    }

    @RequiresApi(Build.VERSION_CODES.S)
    private fun removeLeftSplash(activity: Activity): Boolean {
        val decor = activity.window?.decorView as? ViewGroup ?: return false
        var removed = false
        for (i in decor.childCount - 1 downTo 0) {
            val child = decor.getChildAt(i)
            if (child is SplashScreenView) {
                child.remove()
                removed = true
            }
        }
        return removed
    }

    /**
     * Holds the first draw of a window that has not been laid out yet. A module that starts after the
     * window is up (a reload) finds it laid out and leaves the running app alone.
     */
    private fun hold(activity: Activity) {
        if (drawn || held != null || EngineHost.isRunning()) return
        val content = activity.findViewById<View>(android.R.id.content) ?: return
        if (content.isLaidOut && content.width > 0) return
        held = content
        holdDeadline = 0L
        content.viewTreeObserver.addOnPreDrawListener(onPreDraw)
    }

    /** Checks the deadline while no frame is being attempted, so the hold always ends. */
    private fun scheduleCheck() {
        holdCheck?.let { main.removeCallbacks(it) }
        val check = Runnable {
            holdCheck = null
            if (held == null) return@Runnable
            if (EngineHost.isRunning() || SystemClock.uptimeMillis() >= holdDeadline) release() else scheduleCheck()
        }
        holdCheck = check
        main.postDelayed(check, CHECK_MS)
    }

    private fun release() {
        holdCheck?.let { main.removeCallbacks(it) }
        holdCheck = null
        holdDeadline = 0L
        val v = held ?: return
        held = null
        try {
            v.viewTreeObserver.removeOnPreDrawListener(onPreDraw)
        } catch (e: IllegalStateException) {
            // The window is already gone, and its listeners with it.
        }
    }

    private fun cancel() {
        pending?.let { main.removeCallbacks(it) }
        pending = null
    }

    private fun startWatching(v: View) {
        try {
            v.viewTreeObserver.addOnDrawListener(onDraw)
            listening = true
        } catch (e: IllegalStateException) {
            // No live observer: the window is going away.
        }
    }

    private fun stopWatching() {
        val v = watched ?: return
        watched = null
        if (!listening) return
        listening = false
        try {
            v.viewTreeObserver.removeOnDrawListener(onDraw)
        } catch (e: IllegalStateException) {
            // The window is already gone, and its listeners with it.
        }
    }

    companion object {
        /**
         * The app's own 15 s engine wait (app/_layout.tsx) starts only once its navigation has mounted, which on a slow
         * phone's first start after an update comes well after the activity resumes. This counts from the resume, so it
         * leaves 15 s more for that late start and never cuts the app's own wait short.
         */
        const val STALL_MS = 30_000L

        /** The app's own engine wait, counted from the first frame; after it JS shows the error screen. */
        private const val HOLD_MS = 15_000L

        private const val CHECK_MS = 100L
    }
}

/**
 * What the splash check saw, kept until JS takes it (MaglevDebug.takeStartupNotes). JS may not be running when the note
 * is made, so it waits here, across restarts, and reaches the crash log on the next start.
 */
object SplashNotes {
    private const val PREFS = "maglev_startup_notes"
    private const val KEY = "notes"
    private const val MAX = 5

    @Synchronized
    fun add(c: Context, message: String, stuck: Boolean = false) {
        try {
            val prefs = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val old = JSONArray(prefs.getString(KEY, null) ?: "[]")
            val next = JSONArray()
            for (i in maxOf(0, old.length() - (MAX - 1)) until old.length()) next.put(old.get(i))
            next.put(JSONObject().put("time", System.currentTimeMillis()).put("version", versionName(c)).put("message", message).put("stuck", stuck))
            // commit, not apply: the app may be killed soon after, when the user gives up on it.
            prefs.edit().putString(KEY, next.toString()).commit()
        } catch (e: Exception) {
            // A note that can't be kept must not break the start it reports on.
        }
    }

    /** The waiting notes as a JSON array, then none. "[]" when there are none or they can't be read. */
    @Synchronized
    fun take(c: Context): String = try {
        val prefs = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY, null)
        if (raw == null) {
            "[]"
        } else {
            prefs.edit().remove(KEY).commit()
            raw
        }
    } catch (e: Exception) {
        "[]"
    }

    private fun versionName(c: Context): String = try {
        c.packageManager.getPackageInfo(c.packageName, 0).versionName ?: ""
    } catch (e: Exception) {
        ""
    }
}
