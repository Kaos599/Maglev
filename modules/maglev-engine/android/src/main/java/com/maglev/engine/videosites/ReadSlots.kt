package com.maglev.engine.videosites

/** Shared by Quick jobs and playlist reads. A job handed an already running read still occupies a slot. */
internal class ReadSlots {
    private val monitor = java.lang.Object()
    private val active = HashSet<String>()

    fun acquire(holder: String, limit: Int): Boolean = synchronized(monitor) {
        holder in active || (active.size < limit && active.add(holder))
    }

    fun countRunning(holder: String) = synchronized(monitor) { active.add(holder) }

    fun release(holder: String) = synchronized(monitor) {
        if (active.remove(holder)) monitor.notifyAll()
    }

    // Recheck cancellation and the current limit on each wake, including timeouts.
    fun awaitAvailable(id: String, limit: Int, waitMs: Long = 1000): Boolean = synchronized(monitor) {
        if (acquire(id, limit)) return true
        monitor.wait(waitMs)
        false
    }
}
