package com.maglev.engine.videosites

import java.io.File
import java.util.concurrent.TimeUnit

/** Avoid polling an empty staging directory. Each producer calls [changed] after creating its folder.
 * A periodic rescan also picks up externally restored files and transient filesystem errors. */
internal class StagingFolders {
    private var empty: File? = null
    private var checkedAt = 0L

    @Synchronized fun changed() { empty = null }

    @Synchronized fun ids(root: File, now: Long = System.nanoTime()): Array<String> {
        if (empty == root && now - checkedAt < TimeUnit.SECONDS.toNanos(30)) return emptyArray()
        val ids = root.list() ?: emptyArray()
        empty = if (ids.isEmpty()) root else null
        checkedAt = now
        return ids
    }
}
