package com.maglev.engine.util

import android.content.Context
import android.net.Uri
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipInputStream

/**
 * Reads one text entry out of a ZIP without writing anything to disk (Safari's bookmarks export is a ZIP that holds
 * Bookmarks.html). Entry names are only compared, never used as paths, so a hostile name can't write anywhere.
 *
 * A file:// address (the document picker's cache copy) is opened with [ZipFile], which reads the central directory and
 * inflates only the chosen entry. A content:// address can only be streamed once, so it is scanned in order, with at
 * most [MAX_ENTRIES] entries and 4 * [maxBytes] inflated in all, so a ZIP bomb stops early.
 *
 * Macintosh resource-fork leftovers (__MACOSX/ and ._ files) never count. When no entry name contains the wanted text,
 * the only .html or .htm at the top level of the ZIP is read instead (Safari may localise the file name).
 */
object ZipEntryText {
    const val MAX_ENTRIES = 1000

    private class TooBig : Exception()

    private fun isHtml(lower: String) = lower.endsWith(".html") || lower.endsWith(".htm")

    private fun isJunk(name: String): Boolean {
        val parts = name.replace('\\', '/').split('/')
        return parts.contains("__MACOSX") || parts.last().startsWith("._")
    }

    private fun isTopLevel(name: String) = !name.contains('/') && !name.contains('\\')

    /** Reads up to [limit] bytes; one more byte than that is [TooBig]. [budget] is shared across entries of a stream. */
    private fun readBounded(zip: InputStream, limit: Long, buf: ByteArray, out: ByteArrayOutputStream?, budget: LongArray?): Long {
        var total = 0L
        while (true) {
            val n = zip.read(buf)
            if (n < 0) break
            total += n
            if (budget != null) {
                budget[0] -= n
                if (budget[0] < 0) throw TooBig()
            }
            if (out != null && total > limit) throw TooBig()
            out?.write(buf, 0, n)
        }
        return total
    }

    private fun found(name: String, out: ByteArrayOutputStream): Map<String, Any?> =
        linkedMapOf("ok" to true, "name" to name, "text" to out.toString(Charsets.UTF_8.name()))

    fun read(context: Context, uri: String, nameContains: String, maxBytes: Long): Map<String, Any?> {
        val needle = nameContains.trim().lowercase()
        if (needle.isEmpty() || maxBytes <= 0) return Json.failure("INVALID_ARGUMENT", "Missing entry name.")
        val limit = maxBytes.coerceAtMost(Int.MAX_VALUE.toLong() / 4)
        val parsed = try {
            Uri.parse(uri)
        } catch (_: Exception) {
            null
        } ?: return Json.failure("ZIP_UNREADABLE", "Couldn't open that file.")
        return try {
            if (parsed.scheme == "file") readFile(File(parsed.path ?: ""), needle, limit)
            else readStream(context, parsed, needle, limit)
        } catch (_: TooBig) {
            Json.failure("ZIP_ENTRY_TOO_BIG", "That file is too big.")
        } catch (_: Exception) {
            Json.failure("ZIP_UNREADABLE", "Couldn't read that ZIP.")
        }
    }

    private fun readFile(file: File, needle: String, limit: Long): Map<String, Any?> {
        return ZipFile(file).use { zf ->
            val html = ArrayList<ZipEntry>()
            val all = zf.entries()
            var seen = 0
            while (all.hasMoreElements() && seen < MAX_ENTRIES) {
                val e = all.nextElement()
                seen++
                if (!e.isDirectory && isHtml(e.name.lowercase()) && !isJunk(e.name)) html.add(e)
            }
            val pick = html.firstOrNull { it.name.lowercase().contains(needle) }
                ?: html.filter { isTopLevel(it.name) }.singleOrNull()
                ?: return Json.failure("ZIP_ENTRY_NOT_FOUND", "No bookmarks file in that ZIP.")
            val out = ByteArrayOutputStream()
            zf.getInputStream(pick).use { readBounded(it, limit, ByteArray(16 * 1024), out, null) }
            found(pick.name, out)
        }
    }

    private fun readStream(context: Context, uri: Uri, needle: String, limit: Long): Map<String, Any?> {
        val opened = try {
            context.contentResolver.openInputStream(uri)
        } catch (_: Exception) {
            null
        }
        val input = opened ?: return Json.failure("ZIP_UNREADABLE", "Couldn't open that file.")
        val budget = longArrayOf(limit * 4)
        var entries = 0
        var sawEntry = false
        var topHtml = 0
        var fallback: Pair<String, ByteArrayOutputStream>? = null
        ZipInputStream(input.buffered()).use { zip ->
            val buf = ByteArray(16 * 1024)
            while (entries < MAX_ENTRIES) {
                val entry = zip.nextEntry ?: break
                sawEntry = true
                entries++
                val name = entry.name
                val html = !entry.isDirectory && isHtml(name.lowercase()) && !isJunk(name)
                val wanted = html && name.lowercase().contains(needle)
                // The first top-level HTML is kept in case no name matches, and used only if it is the only one.
                val keepAsFallback = html && !wanted && isTopLevel(name) && ++topHtml == 1
                val out = if (wanted || keepAsFallback) ByteArrayOutputStream() else null
                readBounded(zip, limit, buf, out, budget)
                if (wanted && out != null) return found(name, out)
                if (keepAsFallback && out != null) fallback = name to out
            }
        }
        val fb = fallback
        if (fb != null && topHtml == 1) return found(fb.first, fb.second)
        // A file that isn't a ZIP has no first entry at all.
        return if (sawEntry) Json.failure("ZIP_ENTRY_NOT_FOUND", "No bookmarks file in that ZIP.")
        else Json.failure("ZIP_UNREADABLE", "That isn't a ZIP file.")
    }
}
