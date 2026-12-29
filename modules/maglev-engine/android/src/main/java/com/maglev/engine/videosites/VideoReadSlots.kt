package com.maglev.engine.videosites

/** A released slot wakes waiters. The owner rechecks its job and settings after each wake. */
internal class VideoReadSlots {
    private val monitor = java.lang.Object()
    private val reserved = HashSet<String>()

    fun reserve(id: String) = synchronized(monitor) { reserved.add(id) }

    fun release(id: String) = synchronized(monitor) {
        if (reserved.remove(id)) monitor.notifyAll()
    }

    fun awaitAvailable(id: String, limit: Int, waitMs: Long = 1000): Boolean = synchronized(monitor) {
        if (id in reserved || reserved.size < limit) {
            reserved.add(id)
            true
        } else {
            monitor.wait(waitMs)
            false
        }
    }
}
