package com.maglev.engine.browser

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.webkit.WebIconDatabase
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.IDN
import java.security.MessageDigest
import java.util.concurrent.Executors

/**
 * Icons of the sites the person bookmarked or visits often, taken from pages the browser already loaded. Maglev asks no
 * icon service and makes no request of its own. They live outside backups, one small PNG per host.
 */
object SiteIcons {
    private const val SIZE_PX = 64
    private const val MAX_FILES = 300
    private const val PENDING_MAX = 32
    private const val PREFS = "maglev.siteicons"
    private const val BOOKMARKS = "bookmarks"
    private const val FREQUENT = "frequent"
    private const val TONES = "maglev.siteicon-tones"

    /** PNG encoding and file writes stay off the main thread, in the order they were asked for. */
    val io = Executors.newSingleThreadExecutor()

    /**
     * The last icons seen, in memory only. A page is often bookmarked after its icon arrived, and an undone removal
     * needs its icon again.
     */
    private val pending = object : LinkedHashMap<String, ByteArray>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, ByteArray>?) = size > PENDING_MAX
    }

    @Volatile
    private var turnedOn = false

    /**
     * WebView downloads page icons only after this call, for every WebView in the process. The API reference calls the
     * class unneeded since Android 4.4, but Chromium's WebView still sets its download flag here and nowhere else:
     * https://chromium.googlesource.com/chromium/src/+/main/android_webview/glue/java/src/com/android/webview/chromium/WebIconDatabaseAdapter.java
     * The path is not used by current WebView.
     */
    @Suppress("DEPRECATION")
    fun turnOn(context: Context) {
        if (turnedOn) return
        try {
            WebIconDatabase.getInstance().open(context.getDir("site-icon-db", Context.MODE_PRIVATE).path)
            turnedOn = true
        } catch (_: Throwable) {
            // No icons on this WebView: the letters stay.
        }
    }

    /** An icon a normal (never a private) tab received for [pageUrl]. Any thread. */
    fun offer(context: Context, pageUrl: String?, icon: Bitmap) {
        val uri = Uri.parse(pageUrl ?: return)
        if (uri.scheme != "http" && uri.scheme != "https") return
        val key = keyOf(uri.host) ?: return
        val app = context.applicationContext
        io.execute {
            try {
                keep(app, key, png(icon))
            } catch (_: Throwable) {
            }
        }
    }

    /**
     * [bookmarks] and [frequent] are the only hosts that may have a file. A null [frequent] keeps the last list. Returns
     * the file of each asked host that has one, keyed by the host as it was given.
     */
    @Synchronized
    fun sync(context: Context, bookmarks: List<String>, frequent: List<String>?): Map<String, String> {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val before = prefs.getStringSet(BOOKMARKS, null)?.toSet() ?: emptySet()
        val edit = prefs.edit().putStringSet(BOOKMARKS, bookmarks.mapNotNull { keyOf(it) }.toSet())
        if (frequent != null) edit.putStringSet(FREQUENT, frequent.mapNotNull { keyOf(it) }.toSet())
        edit.apply()
        val wanted = wanted(context)
        // Undo can bring a removed bookmark back, and after a restart its icon is only in the file about to go.
        for (key in before - wanted) {
            if (key in pending) continue
            val file = fileFor(context, key)
            if (file.isFile) runCatching { pending[key] = file.readBytes() }
        }
        prune(context, wanted)
        for ((key, bytes) in pending.entries.map { it.key to it.value }) if (key in wanted) write(context, key, bytes)
        val out = HashMap<String, String>()
        for (host in bookmarks + frequent.orEmpty()) {
            val file = fileFor(context, keyOf(host) ?: continue)
            if (!file.isFile) continue
            // Icons saved before tones were kept are measured the first time they are asked for.
            val tone = tones(context).getString(file.name, null) ?: measure(context, file.name, file.readBytes())
            // The time in the address makes the image cache read a replaced icon again.
            out[host] = Uri.fromFile(file).toString() + "?v=" + file.lastModified() + "&tone=" + tone
        }
        return out
    }

    @Synchronized
    fun clear(context: Context) {
        pending.clear()
        // The bookmarked hosts stay: they are the bookmark list, not browsing data.
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(FREQUENT).apply()
        dir(context).listFiles()?.forEach { it.delete() }
        tones(context).edit().clear().apply()
    }

    /** History was wiped: only bookmarked hosts keep an icon. */
    @Synchronized
    fun forgetFrequent(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(FREQUENT).apply()
        pending.clear()
        prune(context, wanted(context))
    }

    @Synchronized
    private fun keep(context: Context, key: String, bytes: ByteArray) {
        pending[key] = bytes
        if (key in wanted(context)) write(context, key, bytes)
    }

    /** One name per site: ASCII, lower case, without "www.". */
    private fun keyOf(host: String?): String? {
        val h = host?.trim()?.lowercase()?.removePrefix("www.")
        if (h.isNullOrEmpty()) return null
        return try {
            IDN.toASCII(h, IDN.ALLOW_UNASSIGNED)
        } catch (_: IllegalArgumentException) {
            h
        }
    }

    private fun wanted(context: Context): Set<String> {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return (prefs.getStringSet(BOOKMARKS, null) ?: emptySet<String>()) + (prefs.getStringSet(FREQUENT, null) ?: emptySet<String>())
    }

    private fun dir(context: Context) = File(context.noBackupFilesDir, "site-icons")

    /** A hash, so a host can never name a path. */
    private fun fileFor(context: Context, key: String): File {
        val hash = MessageDigest.getInstance("SHA-256").digest(key.toByteArray()).joinToString("") { "%02x".format(it) }
        return File(dir(context), "$hash.png")
    }

    private fun png(icon: Bitmap): ByteArray {
        val longest = maxOf(icon.width, icon.height)
        val small = if (longest <= SIZE_PX) {
            icon
        } else {
            Bitmap.createScaledBitmap(icon, maxOf(1, icon.width * SIZE_PX / longest), maxOf(1, icon.height * SIZE_PX / longest), true)
        }
        return ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
    }

    private fun write(context: Context, key: String, bytes: ByteArray) {
        val file = fileFor(context, key)
        dir(context).mkdirs()
        if (file.isFile && file.readBytes().contentEquals(bytes)) return
        file.writeBytes(bytes)
        measure(context, file.name, bytes)
        // Over the limit the oldest go first.
        val files = dir(context).listFiles() ?: return
        if (files.size > MAX_FILES) files.sortedBy { it.lastModified() }.take(files.size - MAX_FILES).forEach { delete(context, it) }
    }

    private fun tones(context: Context) = context.getSharedPreferences(TONES, Context.MODE_PRIVATE)

    /** Keeps and returns the tone of the icon in file [name]; "" when it has none, so it isn't decoded again. */
    private fun measure(context: Context, name: String, bytes: ByteArray): String {
        val tone = runCatching {
            val icon = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)!!
            val pixels = IntArray(icon.width * icon.height)
            icon.getPixels(pixels, 0, icon.width, 0, 0, icon.width, icon.height)
            SiteIconTone.measure(pixels)
        }.getOrNull() ?: ""
        tones(context).edit().putString(name, tone).apply()
        return tone
    }

    private fun delete(context: Context, file: File) {
        file.delete()
        tones(context).edit().remove(file.name).apply()
    }

    /** Removes the files of hosts that are no longer kept. */
    private fun prune(context: Context, wanted: Set<String>) {
        val files = dir(context).listFiles() ?: return
        val names = wanted.mapTo(HashSet()) { fileFor(context, it).name }
        for (file in files) if (file.name !in names) delete(context, file)
    }
}
