package com.maglev.engine.videosites

import android.content.Context
import android.net.Uri
import com.maglev.engine.EngineHost
import com.maglev.engine.browser.LocalHost
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import java.io.File
import java.net.URL
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Fetches a video's thumbnail into the app's own cache so an Opus or MP3 download can carry it as its cover. The engine
 * (`EngineHost.addDownload`) copies a cover into a file of the download's own and only reads one inside app storage, so
 * the picture goes to the cache folder, is handed over as `audioCoverPath`, and is deleted again right after the add.
 *
 * Meant for the background threads the Quick card's job and the playlist queue already run on. A missing, unreachable,
 * local or too large picture is just no cover: this never fails a download.
 */
object CoverFetch {
    private const val DIR = "covers-in"
    /** A thumbnail is never this big; anything larger is skipped rather than held. */
    const val MAX_BYTES = 2 * 1024 * 1024
    private const val TIMEOUT_MS = 5000
    /** A picture left behind by Android closing Maglev mid-add is swept after this long. */
    private const val STALE_MS = 60 * 60 * 1000L

    // One hot album cover at most, scoped to a single queue and network route. Never retain the URL.
    private class Cover(val key: List<Byte>, val expires: Long, val bytes: ByteArray)
    @Volatile private var lastCover: Cover? = null
    private val nextSweep = java.util.concurrent.atomic.AtomicLong()

    internal fun cacheSeconds(policy: String?, age: Long): Long {
        val fields = policy?.lowercase()?.split(',')?.map { it.trim() } ?: return 0
        if (age < 0 || "public" !in fields || fields.any { it.substringBefore('=').trim() in setOf("no-cache", "no-store", "private") }) return 0
        val limit = fields.singleOrNull { it.startsWith("max-age=") }?.substringAfter('=')?.toLongOrNull() ?: return 0
        return if (limit <= age) 0 else minOf(30L, limit - age)
    }

    // Do not let a batch of slow image hosts exhaust the transfer dispatcher.
    private val pictures = Dispatchers.IO.limitedParallelism(3)

    /** Strip audioCoverUrl on every path before any conflict, add or refresh options go to Rust. */
    internal fun consume(opts: MutableMap<String, Any?>): String? {
        val link = opts.remove("audio_cover_url") as? String ?: return null
        if (opts["from_read"] != true || LyricsStaging.privateDownload(opts)) return null
        return when (opts["audio_format"]) {
            "mp3", "opus", "m4a" -> link.takeIf { it.startsWith("https://", ignoreCase = true) }
            else -> null
        }
    }

    /** Foreground adds have already been accepted. Do not wait on the screen or save remote addresses. */
    internal fun afterAdd(c: Context, link: String, response: Map<String, Any?>) {
        val id = VideoJobs.newDownloadId(response) ?: return
        val route = VideoSites.currentRouteId() ?: return
        if (!LateCoverWorker.begin(c, id)) return
        EngineHost.ioScope.launch(pictures) {
            val file = if (VideoSites.routeMatches(route)) fetch(c, link) else null
            finish(c, id, file, route)
        }
    }

    private fun finish(c: Context, id: String?, file: String?, route: String?) {
        try {
            if (id != null) {
                if (file != null && VideoSites.routeMatches(route)) LateCoverWorker.stage(c, id, File(file))
                else LateCoverWorker.discard(c, id)
            }
        } finally {
            delete(c, file)
        }
    }

    /** Quick images take the original path. The same fetch continues for slow images, without holding admission. */
    internal fun pending(c: Context, link: String?, queue: String?, route: String?): Pending? {
        if (link.isNullOrBlank() || !VideoSites.routeMatches(route)) return null
        val ready = CountDownLatch(1)
        var path: String? = null
        val task = EngineHost.ioScope.async(pictures) {
            try {
                if (VideoSites.routeMatches(route)) path = fetch(c, link, queue)
                path
            } finally {
                ready.countDown()
            }
        }
        val immediate = try { ready.await(250, TimeUnit.MILLISECONDS) } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        }
        return Pending(c, task, if (immediate) path else null, route)
    }

    internal class Pending(
        private val context: Context,
        private val result: Deferred<String?>,
        val path: String?,
        private val route: String?,
    ) {
        private var target: String? = null

        /** No attachment on a duplicate, refreshed URL, cancellation or failed add. */
        fun added(c: Context, response: Map<String, Any?>) {
            if (path != null) return
            val id = VideoJobs.newDownloadId(response) ?: return
            if (LateCoverWorker.begin(c, id)) target = id
        }

        fun close() {
            val id = target
            EngineHost.ioScope.launch(pictures) {
                val file = runCatching { result.await() }.getOrNull()
                finish(context, id, file, route)
            }
        }
    }

    private fun dir(c: Context) = File(c.cacheDir, DIR)

    /** The path of the saved picture, or null when there is none to save. Https only, never a local address. */
    fun fetch(c: Context, link: String?, publicQueue: String? = null): String? {
        if (link.isNullOrEmpty() || !link.startsWith("https://", ignoreCase = true)) return null
        val host = Uri.parse(link).host ?: return null
        if (LocalHost.isLanHost(host)) return null
        var out: File? = null
        return try {
            val folder = dir(c).also { it.mkdirs() }
            sweep(folder)
            val file = File(folder, UUID.randomUUID().toString() + ".img")
            out = file
            val coverKey = publicQueue?.let { queue ->
                VideoSites.currentRouteId()?.let { route ->
                    java.security.MessageDigest.getInstance("SHA-256").digest("$queue\u0000$route\u0000$link".toByteArray()).toList()
                }
            }
            val cached = lastCover
            if (cached != null && cached.key == coverKey && System.nanoTime() - cached.expires < 0) {
                file.writeBytes(cached.bytes)
                return file.path
            }
            val conn = com.maglev.engine.EngineHost.openPage(URL(link))
            conn.connectTimeout = TIMEOUT_MS
            conn.readTimeout = TIMEOUT_MS
            // A redirect could lead to a local address, which the host check above never saw.
            conn.instanceFollowRedirects = false
            try {
                if (conn.responseCode != 200 || conn.contentLength > MAX_BYTES) {
                    null
                } else {
                    var total = 0
                    var tooBig = false
                    conn.inputStream.use { s ->
                        file.outputStream().use { o ->
                            val buf = ByteArray(16 * 1024)
                            while (true) {
                                val n = s.read(buf)
                                if (n < 0) break
                                total += n
                                if (total > MAX_BYTES) { tooBig = true; break }
                                o.write(buf, 0, n)
                            }
                        }
                    }
                    if (tooBig || total == 0) null else {
                        if (coverKey != null && total <= 512 * 1024 && conn.getHeaderField("Set-Cookie") == null &&
                            conn.getHeaderField("Vary") == null) {
                            val age = (conn.getHeaderField("Age") ?: "0").toLongOrNull() ?: -1L
                            val seconds = cacheSeconds(conn.getHeaderField("Cache-Control"), age)
                            if (seconds > 0) lastCover = Cover(coverKey, System.nanoTime() + seconds * 1_000_000_000L, file.readBytes())
                        }
                        file.path
                    }
                }
            } finally {
                conn.disconnect()
            }
        } catch (t: Throwable) {
            null
        }.also { if (it == null) out?.let { f -> runCatching { f.delete() } } }
    }

    /** Deletes a picture [fetch] made; any other path is left alone. */
    fun delete(c: Context, path: String?) {
        if (path.isNullOrEmpty()) return
        val f = File(path)
        val inside = try { f.canonicalPath.startsWith(dir(c).canonicalPath + File.separator) } catch (_: Throwable) { false }
        if (inside) runCatching { f.delete() }
    }

    private fun sweep(folder: File) {
        val now = System.currentTimeMillis()
        val due = nextSweep.get()
        if (now < due || !nextSweep.compareAndSet(due, now + STALE_MS / 4)) return
        for (f in folder.listFiles().orEmpty()) if (now - f.lastModified() > STALE_MS) runCatching { f.delete() }
    }
}
