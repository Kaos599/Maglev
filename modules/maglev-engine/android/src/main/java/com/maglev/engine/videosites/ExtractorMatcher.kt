package com.maglev.engine.videosites

import android.content.Context
import com.yausername.youtubedl_android.YoutubeDL
import java.io.File
import java.util.concurrent.atomic.AtomicReference

/** Offline matching against the installed reader. Tickets keep the matched URL in bounded memory only. */
internal object ExtractorMatcher {
    @Volatile private var application: Context? = null
    private val worker = ExtractorWorker { start(application ?: error("no application")) }
    data class Match(val answer: ExtractorWorker.Answer, val ticket: String? = null)

    fun reserve(context: Context, id: String): Boolean {
        application = context.applicationContext
        return worker.reserve(id)
    }

    fun cancel(id: String): Boolean = worker.cancel(id)

    fun match(context: Context, id: String, url: String): Match {
        val captured = AtomicReference<String?>(null)
        val answer = waitForExtractor(15_000, { worker.cancellationRequested(id) }, { worker.cancel(id) }, { worker.unavailable(id) }) {
            try {
                VideoSites.prepareMatcher(context) { worker.cancelled(id) }
                YtDlpInstall.reading(context) {
                    worker.match(id, url).also {
                        if (it == ExtractorWorker.Answer.SPECIFIC) captured.set(YtDlpInstall.matchedTicket(url))
                    }
                }
            } catch (_: Throwable) {
                worker.unavailable(id)
            }
        }
        val ticket = captured.get()
        if (answer != ExtractorWorker.Answer.SPECIFIC) return Match(answer)
        if (ticket == null) return Match(ExtractorWorker.Answer.UNKNOWN)
        return Match(answer, ticket)
    }

    /** One use only; mismatched URLs and old generations are rejected under the reader lock. */
    fun take(ticket: String): ReaderGuard.Ticket? = YtDlpInstall.takeMatchedTicket(ticket)

    /** Called while the updater holds its write lock, before changing the reader. */
    fun invalidate() = worker.invalidate()

    private fun start(context: Context): ExtractorWorker.Process {
        val root = File(context.noBackupFilesDir, YoutubeDL.baseName)
        val python = File(context.applicationInfo.nativeLibraryDir, "libpython.so")
        val pythonRoot = File(root, "packages/python")
        val reader = YtDlpInstall.file(context)
        check(reader.isFile && python.canExecute())
        val script = File(context.noBackupFilesDir, "maglev-extractor-worker.py")
        val asset = context.assets.open("extractor-worker.py").use { it.readBytes() }
        if (!script.isFile || !script.readBytes().contentEquals(asset)) script.writeBytes(asset)
        val child = ProcessBuilder(python.absolutePath, "-u", script.absolutePath, reader.absolutePath)
        child.environment().apply {
            val home = File(pythonRoot, "usr").absolutePath
            this["PYTHONHOME"] = home
            this["HOME"] = home
            this["LD_LIBRARY_PATH"] = listOf("$home/lib", File(root, "packages/ffmpeg/usr/lib").absolutePath,
                File(root, "packages/aria2c/usr/lib").absolutePath).joinToString(":")
            this["SSL_CERT_FILE"] = "$home/etc/tls/cert.pem"
            this["TMPDIR"] = context.cacheDir.absolutePath
            this["PYTHONDONTWRITEBYTECODE"] = "1"
            remove("PYTHONPATH")
        }
        return ExtractorProcess(child.start())
    }
}
