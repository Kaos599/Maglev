package com.maglev.engine.videosites

import java.io.File

/**
 * One budget per directory. Public and signed-in reads never evict one another.
 * Reserve space before staging a write so even the temporary file fits the budget.
 */
internal class VideoReadCache(private val limitBytes: Long = 8L * 1024 * 1024) {
    private class Entry(val file: File, val modified: Long, val bytes: Long)

    // Only this instance adds files to its directory. Repeated hits need no scan until
    // the oldest entry can expire. Writes always recount, even after a cache clear.
    private var nextSweep = 0L

    /** Also trims caches left over from versions without a size limit. */
    @Synchronized
    fun sweep(dir: File, now: Long) {
        if (now >= nextSweep) makeRoom(dir, now, limitBytes)
    }

    /** Callers treat disk errors as cache misses. Only one writer or sweep may run per directory. */
    @Synchronized
    fun write(target: File, text: String) {
        val dir = target.parentFile ?: return
        // Skip an oversized result without evicting other usable reads.
        val bytes = if (text.length <= limitBytes) text.toByteArray(Charsets.UTF_8) else null
        if (bytes == null || bytes.size > limitBytes) {
            target.delete() // A fresh result supersedes any stale links for this URL.
            sweep(dir, System.currentTimeMillis())
            return
        }
        if (!makeRoom(dir, System.currentTimeMillis(), limitBytes - bytes.size, target)) return
        val tmp = File(dir, target.name + ".tmp")
        try {
            tmp.writeBytes(bytes)
            tmp.renameTo(target)
        } finally {
            tmp.delete()
        }
    }

    private fun makeRoom(dir: File, now: Long, available: Long, replacing: File? = null): Boolean {
        nextSweep = 0L
        val files = dir.listFiles() ?: return false
        val entries = ArrayList<Entry>(files.size)
        var used = 0L
        var oldest = now
        for (file in files) {
            if (!file.isFile) continue
            val modified = file.lastModified()
            // No other writer can own a temporary file while this lock is held.
            if (file.name.endsWith(".tmp") || now - modified > KEEP_MS) {
                if (file.delete()) continue
                // Never assume a failed deletion freed space.
                used += file.length()
                continue
            }
            oldest = minOf(oldest, modified)
            val bytes = file.length()
            used += bytes
            entries.add(Entry(file, modified, bytes))
        }
        nextSweep = oldest + KEEP_MS + 1
        if (used <= available) return true
        // When staging a replacement would put us over budget, discard its old copy first.
        entries.sortWith(compareBy<Entry> { it.file != replacing }.thenBy { it.modified }.thenBy { it.file.name })
        for (entry in entries) {
            if (entry.file.delete()) used -= entry.bytes
            if (used <= available) return true
        }
        nextSweep = 0L
        return false
    }

    private companion object {
        const val KEEP_MS = 30 * 60 * 1000L
    }
}
