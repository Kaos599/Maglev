package com.maglev.engine.util

import android.content.Context
import android.net.Uri
import java.io.ByteArrayOutputStream
import java.util.zip.ZipInputStream

/**
 * Reads one text entry out of a ZIP without writing anything to disk (Safari's bookmarks export is a ZIP that holds
 * Bookmarks.html). The ZIP is streamed once. Entry names are only compared, never used as paths, so a hostile name
 * can't write anywhere. Work is bounded: at most [MAX_ENTRIES] entries, [maxBytes] for the entry that is returned, and
 * 4 * [maxBytes] inflated in all, so a ZIP bomb stops early.
 */
object ZipEntryText {
    const val MAX_ENTRIES = 1000

    private class TooBig : Exception()

    fun read(context: Context, uri: String, nameContains: String, maxBytes: Long): Map<String, Any?> {
        val needle = nameContains.trim().lowercase()
        if (needle.isEmpty() || maxBytes <= 0) return Json.failure("INVALID_ARGUMENT", "Missing entry name.")
        val limit = maxBytes.coerceAtMost(Int.MAX_VALUE.toLong() / 4)
        val opened = try {
            context.contentResolver.openInputStream(Uri.parse(uri))
        } catch (_: Exception) {
            null
        }
        val input = opened ?: return Json.failure("ZIP_UNREADABLE", "Couldn't open that file.")
        var budget = limit * 4
        var entries = 0
        var sawEntry = false
        try {
            ZipInputStream(input.buffered()).use { zip ->
                val buf = ByteArray(16 * 1024)
                while (entries < MAX_ENTRIES) {
                    val entry = zip.nextEntry ?: break
                    sawEntry = true
                    entries++
                    val name = entry.name
                    val lower = name.lowercase()
                    val wanted = !entry.isDirectory && (lower.endsWith(".html") || lower.endsWith(".htm")) && lower.contains(needle)
                    val out = if (wanted) ByteArrayOutputStream() else null
                    var entryBytes = 0L
                    while (true) {
                        val n = zip.read(buf)
                        if (n < 0) break
                        entryBytes += n
                        budget -= n
                        if (budget < 0 || (wanted && entryBytes > limit)) throw TooBig()
                        out?.write(buf, 0, n)
                    }
                    if (out != null) {
                        return linkedMapOf("ok" to true, "name" to name, "text" to out.toString(Charsets.UTF_8.name()))
                    }
                }
            }
        } catch (_: TooBig) {
            return Json.failure("ZIP_ENTRY_TOO_BIG", "That file is too big.")
        } catch (_: Exception) {
            return Json.failure("ZIP_UNREADABLE", "Couldn't read that ZIP.")
        }
        // A file that isn't a ZIP has no first entry at all.
        return if (sawEntry) Json.failure("ZIP_ENTRY_NOT_FOUND", "No bookmarks file in that ZIP.")
        else Json.failure("ZIP_UNREADABLE", "That isn't a ZIP file.")
    }
}
