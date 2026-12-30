package com.maglev.engine.videosites

import java.io.File

/** yt-dlp owns the files while it runs. Trim or clear only after its last user leaves. */
internal class PlayerCache(private val limitBytes: Long = 8L * 1024 * 1024) {
    private var users = 0
    private var pendingClear = false

    @Synchronized
    fun acquire(): Boolean {
        if (pendingClear) return false
        users++
        return true
    }

    @Synchronized
    fun release(dir: File) {
        users--
        if (users != 0) return
        runCatching {
            if (pendingClear) dir.deleteRecursively()
            else trim(dir)
        }
        pendingClear = false
    }

    @Synchronized
    fun clear(dir: File) {
        if (users == 0) runCatching { dir.deleteRecursively() }
        else pendingClear = true
    }

    private fun trim(dir: File) {
        val files = dir.walkTopDown().filter { it.isFile }.toList()
        var bytes = files.sumOf { it.length() }
        if (bytes <= limitBytes) return
        for (file in files.sortedBy { it.lastModified() }) {
            val size = file.length()
            if (file.delete()) bytes -= size
            if (bytes <= limitBytes) break
        }
    }
}
