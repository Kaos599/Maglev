package com.maglev.engine.videosites.signin

import android.content.Context
import android.util.Log
import com.maglev.engine.browser.BrowserData
import com.maglev.engine.videosites.VideoSites
import org.json.JSONObject
import java.io.File

/**
 * The private-browsing marker for WebViews without profiles (the fallback; `SignInFiles.tla`, `DESIGN = "marker"`).
 * There is one cookie jar for the whole app, so a flag on disk says "the jar may hold private cookies". It is set when a
 * private view opens, checked before a read takes the jar's cookies and again before it writes them, and only a full
 * cleanup (every cookie removed) clears it.
 *
 * `private.json` is `{epoch, dirty}`; the count of open private views is memory only (a closed process has none).
 * Every function runs under [SignInFiles.lock] and does disk work only. The cleanup's removal
 * (`CookieManager.removeAllCookies`) runs on the main thread with no lock held: see [runCleanup].
 *
 * A missing file is a clear marker; a file that can't be read is a set one, because a wrong "clear" would let private
 * cookies into a read.
 */
object PrivateMarker {
    private const val FILE = "private.json"

    data class State(val epoch: Long, val dirty: Boolean)

    /** How many private views are open now (fallback only). Guarded by [SignInFiles.lock]. */
    private var count = 0

    /** Guarded by [SignInFiles.lock]. Overlapping deletions could wipe restored regular tabs. */
    private var cleanupInFlight = false

    /** Starts the name of a private session on a phone without profiles; the rest is the epoch it began with. */
    private const val SESSION = "marker-"

    /**
     * The private session open now, or null. It begins with the first private view, not with each one: every private view
     * uses the same jar until the last one closes. Memory only. Guarded by [SignInFiles.lock].
     */
    private var session: String? = null

    private fun file(c: Context) = File(SignInFiles.dir(c), FILE)

    /** Reads the marker. Call under [SignInFiles.lock]. */
    internal fun stateLocked(c: Context): State {
        val f = file(c)
        if (!f.exists()) return State(0, false)
        return try {
            val j = JSONObject(f.readText(Charsets.UTF_8))
            State(j.optLong("epoch", 0), j.optBoolean("dirty", true))
        } catch (_: Throwable) {
            State(0, true)
        }
    }

    private fun save(c: Context, s: State) {
        SignInFiles.writeAtomic(file(c), JSONObject().put("epoch", s.epoch).put("dirty", s.dirty).toString().toByteArray(Charsets.UTF_8))
    }

    /** `ForRead`: `{epoch, dirty}` for a read that uses the browser. With `dirty` the read ends at once on `SIGN_IN_PRIVATE`. */
    fun forRead(c: Context): State = synchronized(SignInFiles.lock) { stateLocked(c) }

    /** True while the marker is set. */
    fun isDirty(c: Context): Boolean = forRead(c).dirty

    /**
     * `PrivateOn` (fallback): from creating a private view or `setPrivateMode(true)`, before any page loads. Count + 1,
     * epoch + 1, marker set, written and synced. Throws when it can't be written: the caller must not load the page.
     * Returns the private session the view is in.
     */
    fun mark(c: Context): String = synchronized(SignInFiles.lock) {
        val s = stateLocked(c)
        // A late callback from the previous session must never clear the next one's shared jar.
        check(!cleanupInFlight && (count > 0 || !s.dirty))
        save(c, State(s.epoch + 1, true))
        count++
        session ?: "$SESSION${s.epoch + 1}".also { session = it }
    }

    /** True while [name] is the private session open now: its own downloads may read the one jar it uses. */
    fun isOpen(name: String): Boolean = synchronized(SignInFiles.lock) { name == session }

    /** True while a private view on the shared jar is open. */
    fun anyOpen(): Boolean = synchronized(SignInFiles.lock) { session != null }

    /**
     * `PrivateOff`: from `setPrivateMode(false)` and the view's destroy. Count - 1. Returns true when no private view is
     * left and the marker is set, so the caller should run [runCleanup].
     */
    fun unmark(c: Context): Boolean = synchronized(SignInFiles.lock) {
        if (count > 0) count--
        if (count == 0) {
            session = null
            VideoSites.listAnswers.clear()
        }
        count == 0 && stateLocked(c).dirty
    }

    /**
     * `WipeBegin`, at count 0 with the marker set and at `EngineHost`'s start with it set. Returns a token (the epoch)
     * only when no private view is open, else null. The caller then removes every cookie on the main thread and calls [clear].
     */
    private fun beginCleanup(c: Context): Long? = synchronized(SignInFiles.lock) {
        val s = stateLocked(c)
        if (s.dirty && count == 0 && !cleanupInFlight) {
            cleanupInFlight = true
            s.epoch
        } else {
            null
        }
    }

    /** Clears the marker after a successful wipe if no other private session has opened. Call under [SignInFiles.lock]. */
    private fun clearLocked(c: Context, token: Long): Boolean {
        val s = stateLocked(c)
        if (count != 0 || s.epoch != token) return false
        save(c, State(s.epoch, false))
        return true
    }

    /**
     * The marker clears only after the shared cookie jar is flushed. A failure leaves it dirty so the browser can retry.
     * An accepted deletion keeps its guard until the callback arrives, so it cannot later wipe restored regular tabs.
     */
    fun runCleanup(c: Context) {
        val token = beginCleanup(c) ?: return
        fun finish(success: Boolean) {
            val sessionChanged = synchronized(SignInFiles.lock) {
                try {
                    success && !clearLocked(c, token)
                } catch (t: Throwable) {
                    Log.w("MaglevPrivateMarker", "private marker not cleared: ${t.javaClass.simpleName}")
                    false
                } finally {
                    cleanupInFlight = false
                }
            }
            // A newer session may have closed while this deletion was in flight. Its own marker still needs a wipe.
            if (sessionChanged) runCleanup(c)
        }
        try {
            BrowserData.clear(c, null, cookies = true, cache = true, onCookieFailure = { finish(false) }) { finish(true) }
        } catch (t: Throwable) {
            finish(false)
            throw t
        }
    }
}
