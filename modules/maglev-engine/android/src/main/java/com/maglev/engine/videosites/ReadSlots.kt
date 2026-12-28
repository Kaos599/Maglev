package com.maglev.engine.videosites

/** Shared by Quick jobs and playlist reads. A job handed an already running read still occupies a slot. */
internal class ReadSlots {
    private val active = HashSet<String>()

    @Synchronized fun acquire(holder: String, limit: Int): Boolean {
        if (holder in active) return true
        return active.size < limit && active.add(holder)
    }

    @Synchronized fun countRunning(holder: String) { active.add(holder) }
    @Synchronized fun release(holder: String) { active.remove(holder) }
}
