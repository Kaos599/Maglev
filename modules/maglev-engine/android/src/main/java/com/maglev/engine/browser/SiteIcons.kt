package com.maglev.engine.browser

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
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
    private const val PAGE_LIMIT = 50
    private const val MAX_INLINE_BYTES = 24 * 1024
    private const val PREFS = "maglev.siteicons"
    private const val BOOKMARKS = "bookmarks"
    private const val FREQUENT = "frequent"
    private const val TONES = "maglev.siteicon-tones"

    /** PNG encoding and file writes stay off the main thread, in the order they were asked for. */
    val io = Executors.newSingleThreadExecutor()

    @Volatile var listener: ((cleared: Boolean) -> Unit)? = null
    @Volatile var generation = 0L
        private set

    // Encode only on first display, never for each neighbouring icon that arrives. No bitmap is retained.
    private class Recent(val bytes: ByteArray) {
        var saveFailed = false
        val inlineUri: String? by lazy {
            if (bytes.isEmpty() || bytes.size > MAX_INLINE_BYTES) null
            else "data:image/png;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP) + "?tone=" + toneOf(bytes)
        }
    }

    /**
     * The last icons seen, in memory only. A page is often bookmarked after its icon arrived, and an undone removal
     * needs its icon again.
     */
    private val pending = object : LinkedHashMap<String, Recent>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Recent>?) = size > PENDING_MAX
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
    fun offer(context: Context, pageUrl: String?, icon: Bitmap, pageGeneration: Long) {
        val uri = Uri.parse(pageUrl ?: return)
        if (uri.scheme != "http" && uri.scheme != "https") return
        val key = keyOf(uri.host) ?: return
        val app = context.applicationContext
        io.execute {
            try {
                keep(app, key, png(icon), pageGeneration)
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
            if (file.isFile) runCatching { pending[key] = Recent(file.readBytes()) }
        }
        prune(context, wanted)
        for ((key, icon) in pending) if (key in wanted) {
            write(context, key, icon.bytes)
            icon.saveFailed = false
        }
        val out = HashMap<String, String>()
        for (host in bookmarks + frequent.orEmpty()) {
            val file = fileFor(context, keyOf(host) ?: continue)
            if (!file.isFile) continue
            // Icons saved before tones were kept are measured the first time they are asked for.
            val tone = tones(context).getString(file.name, null) ?: measure(context, file.name, file.readBytes())
            // The time in the address makes the image cache read a replaced icon again.
            out[host] = fileUri(file, tone)
        }
        return out
    }

    /** While icons are off, a saved host can move between lists, but no new host can acquire a file. */
    @Synchronized
    fun pruneSaved(context: Context, bookmarks: List<String>, frequent: List<String>?) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val oldBookmarks = prefs.getStringSet(BOOKMARKS, null)?.toSet().orEmpty()
        val oldFrequent = prefs.getStringSet(FREQUENT, null)?.toSet().orEmpty()
        val existing = oldBookmarks + oldFrequent
        if (existing.isEmpty()) return
        val retained = bookmarks.mapNotNull { keyOf(it) }.intersect(existing)
        val sites = frequent?.mapNotNull { keyOf(it) }?.intersect(existing) ?: oldFrequent
        if (retained == oldBookmarks && sites == oldFrequent) return
        val edit = prefs.edit()
        if (retained != oldBookmarks) edit.putStringSet(BOOKMARKS, retained)
        if (sites != oldFrequent) edit.putStringSet(FREQUENT, sites)
        edit.apply()
        for (key in existing - retained - sites) {
            val file = fileFor(context, key)
            if (file.isFile) delete(context, file)
        }
    }

    private fun fileUri(file: File, tone: String) =
        Uri.fromFile(file).toString() + "?v=" + file.lastModified() + "&tone=" + tone

    /** Tabs do not own files. Reading a tab must not even move its icon up the recent list. */
    @Synchronized
    fun pageIcons(context: Context, hosts: List<String>): Map<String, String> {
        val recent = pending.toMap()
        val saved = wanted(context)
        val out = HashMap<String, String>()
        for (host in hosts.take(PAGE_LIMIT)) {
            val key = keyOf(host) ?: continue
            val icon = recent[key]
            val uri = if (key in saved && icon?.saveFailed != true) runCatching {
                val file = fileFor(context, key)
                if (!file.isFile || file.length() == 0L) return@runCatching null
                val tone = tones(context).getString(file.name, null) ?: toneOf(file.readBytes())
                fileUri(file, tone)
            }.getOrNull() else null
            out[host] = uri ?: icon?.inlineUri ?: continue
        }
        return out
    }

    @Synchronized
    fun clear(context: Context) {
        generation++
        pending.clear()
        // The bookmarked hosts stay: they are the bookmark list, not browsing data.
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(FREQUENT).apply()
        dir(context).listFiles()?.forEach { it.delete() }
        tones(context).edit().clear().apply()
        listener?.invoke(true)
    }

    /** History was wiped: only bookmarked hosts keep an icon. */
    @Synchronized
    fun forgetFrequent(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(FREQUENT).apply()
        generation++
        pending.clear()
        prune(context, wanted(context))
        listener?.invoke(true)
    }

    @Synchronized
    private fun keep(context: Context, key: String, bytes: ByteArray, pageGeneration: Long) {
        if (generation != pageGeneration) return
        val previous = pending[key]
        val icon = previous?.takeIf { it.bytes.contentEquals(bytes) } ?: Recent(bytes).also { pending[key] = it }
        // If saving failed, prefer the fresh memory copy over an older file.
        val failed = runCatching { if (key in wanted(context)) write(context, key, bytes) }.isFailure
        val changed = previous !== icon || icon.saveFailed != failed
        icon.saveFailed = failed
        if (changed) listener?.invoke(false)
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
        val tone = toneOf(bytes)
        tones(context).edit().putString(name, tone).apply()
        return tone
    }

    private fun toneOf(bytes: ByteArray): String = runCatching {
        val icon = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)!!
        val pixels = IntArray(icon.width * icon.height)
        icon.getPixels(pixels, 0, icon.width, 0, 0, icon.width, icon.height)
        SiteIconTone.measure(pixels)
    }.getOrNull() ?: ""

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
