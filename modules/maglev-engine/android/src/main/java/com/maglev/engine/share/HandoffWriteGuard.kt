package com.maglev.engine.share

/** Each clear must change memory so preferences do not skip its disk write after a failed commit. */
internal fun nextHandoffClearStamp(previous: Long): Long = if (previous == 0L) -1L else 0L

/** [kept]: the app saw this link while it couldn't open it yet, so neither its age nor a clock change drops it. */
internal data class HandoffEntry(
    val link: String, val at: Long, val trusted: String?, val maxAge: Long, val kept: Boolean = false,
) {
    fun isFresh(now: Long): Boolean = link.isNotBlank() && (kept || now - at in 0..maxAge)
}

/**
 * Remembers the one waiting link the app has seen but can't open yet, because the downloader is still starting. It lives
 * in memory: after the process dies the store's start-up limit judges the link again.
 */
internal class HandoffHold {
    private var link: String? = null
    private var at = 0L

    fun keep(entry: HandoffEntry, now: Long) {
        if (covers(entry) || !entry.isFresh(now)) return
        link = entry.link
        at = entry.at
    }

    /** A newer link has its own time, so what was kept for the one before never carries over. */
    fun covers(entry: HandoffEntry): Boolean = link == entry.link && at == entry.at

    fun forget() { link = null }
}

/** A failed preferences commit can still change the process's in-memory preferences. */
internal class HandoffWriteGuard {
    private var failed = false
    private var pendingTake: HandoffEntry? = null

    fun record(committed: Boolean) { failed = !committed }
    fun canTake(): Boolean = !failed
    fun hasPendingTake(): Boolean = pendingTake != null
    fun forgetPendingTake() { pendingTake = null }

    fun take(candidate: HandoffEntry?, clear: () -> Boolean): HandoffEntry? {
        val entry = pendingTake ?: if (canTake()) candidate else null
        if (entry == null) return null
        if (!invalidate(clear)) {
            pendingTake = entry
            return null
        }
        pendingTake = null
        return entry
    }

    fun invalidate(clear: () -> Boolean): Boolean {
        val ok = try { clear() } catch (_: Exception) { false }
        record(ok)
        return ok
    }

    fun replace(clear: () -> Boolean, write: () -> Boolean): Boolean {
        forgetPendingTake()
        if (!invalidate(clear)) return false
        val ok = try { write() } catch (_: Exception) { false }
        record(ok)
        return ok
    }

    fun confirmTake(clear: () -> Boolean): Boolean = canTake() && invalidate(clear)
}
