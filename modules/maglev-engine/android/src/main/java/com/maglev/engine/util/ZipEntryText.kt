package com.maglev.engine.util

import android.content.Context
import android.net.Uri
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipFile

/**
 * Reads one text entry out of a ZIP (Safari's bookmarks export is a ZIP that holds Bookmarks.html). Entry names are only
 * compared, never used as paths, so a hostile name can't write anywhere.
 *
 * The entry is found with [ZipFile], which reads the central directory and inflates only the chosen entry, so a big ZIP
 * (Safari's export also holds history) costs one entry's worth of work. A file:// address is opened in place. A content://
 * address is copied once to a temporary file in the app's cache and that file is deleted afterwards: a plain stream can't
 * be used because [java.util.zip.ZipInputStream] fails on STORED entries that have a data descriptor, which some ZIP
 * tools write. At most [MAX_ENTRIES] entries are looked at, and the chosen one stops at [maxBytes] inflated.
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

    /** Reads up to [limit] bytes into [out]; one more byte than that is [TooBig]. */
    private fun readBounded(zip: InputStream, limit: Long, buf: ByteArray, out: ByteArrayOutputStream) {
        var total = 0L
        while (true) {
            val n = zip.read(buf)
            if (n < 0) break
            total += n
            if (total > limit) throw TooBig()
            out.write(buf, 0, n)
        }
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
            else readContent(context, parsed, needle, limit)
        } catch (_: TooBig) {
            Json.failure("ZIP_ENTRY_TOO_BIG", "That file is too big.")
        } catch (_: Exception) {
            Json.failure("ZIP_UNREADABLE", "Couldn't read that ZIP.")
        }
    }

    /** Copies a content:// file to a temporary file, reads the entry from it and always deletes the copy. */
    private fun readContent(context: Context, uri: Uri, needle: String, limit: Long): Map<String, Any?> {
        val input = try {
            context.contentResolver.openInputStream(uri)
        } catch (_: Exception) {
            null
        } ?: return Json.failure("ZIP_UNREADABLE", "Couldn't open that file.")
        val temp = File.createTempFile("bookmarks-", ".zip", context.cacheDir)
        try {
            input.use { src -> temp.outputStream().use { dst -> src.copyTo(dst) } }
            return readFile(temp, needle, limit)
        } finally {
            temp.delete()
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
            zf.getInputStream(pick).use { readBounded(it, limit, ByteArray(16 * 1024), out) }
            found(pick.name, out)
        }
    }
}
