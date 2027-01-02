package com.maglev.engine.videosites

import android.content.Context
import android.system.Os
import android.util.Log
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLException
import com.yausername.youtubedl_android.YoutubeDLRequest
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.locks.ReentrantReadWriteLock
import org.json.JSONObject

/**
 * The yt-dlp file on disk: where it lives, the lock that keeps a swap away from a running read, the swap itself with
 * its test run and rollback, and the start-up repair after Android closed Maglev mid-swap.
 *
 * The library always runs `noBackupFilesDir/youtubedl-android/yt-dlp/yt-dlp` (YoutubeDL.init sets that path and copies
 * its built-in copy there only when the file is missing), so a new copy has to land at exactly that path. Python opens
 * the yt-dlp zip again by name for every module it loads (CPython zipimport `_get_data`), so replacing the file while
 * a read runs can break that read even with an atomic rename. Reads take [lock]'s read side; a swap and its test run
 * take the write side.
 *
 * Files next to the copy in use, all in the same folder so every rename stays on one file system:
 * - `yt-dlp.new`: a download in progress. Never run. Deleted at start-up.
 * - `yt-dlp.prev`: the copy that was in use, kept until the new one has run once. While it exists, the copy at the path
 *   hasn't proved itself, so start-up puts `yt-dlp.prev` back.
 * - `yt-dlp.compiled`: the copy in use with its modules compiled on this phone ([YtDlpCompiled]). Reads run it while it
 *   matches the checked copy; it never replaces that copy.
 *
 * Library source (0.18.1): https://github.com/yausername/youtubedl-android/blob/master/library/src/main/java/com/yausername/youtubedl_android/YoutubeDL.kt
 * zipimport: https://github.com/python/cpython/blob/3.12/Lib/zipimport.py
 * Os.rename (rename(2), replaces the target in one step): https://developer.android.com/reference/android/system/Os#rename(java.lang.String,%20java.lang.String)
 * ReentrantReadWriteLock: https://developer.android.com/reference/java/util/concurrent/locks/ReentrantReadWriteLock
 */
object YtDlpInstall {
    private const val TAG = "MaglevVideoSites"
    private const val NEW = ".new"
    private const val PREV = ".prev"
    private const val STATUS = "maglev-video-sites.json"

    /** A swap waits this long for running reads to finish, then gives up until the next check. */
    private const val SWAP_WAIT_MS = 120_000L

    /** `yt-dlp --version` takes a few seconds on a slow phone; one that hangs counts as broken. */
    private const val TEST_RUN_MS = 60_000L

    /** How much of a failed test run's stderr is kept: the last lines carry the error, the first are warnings. */
    private const val REASON_LINES = 15
    private const val REASON_CHARS = 1200

    private val lock = ReentrantReadWriteLock()
    internal val killer = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "maglev-ytdlp-test").apply { isDaemon = true } }

    private const val PLUGIN_ASSET = "yt-dlp-plugins"
    private const val PLUGIN_DIR = "maglev-ytdlp-plugins"
    private val FIRST_WITH_PLUGIN_DIRS = listOf(2025, 1, 1)
    private val pluginLock = Any()

    /**
     * The folder to pass to yt-dlp's `--plugin-dirs`, or null when yt-dlp [version] is too old to know the option.
     * The plugin lives beside yt-dlp's file, not inside it, so an update of yt-dlp keeps it. It is copied from the
     * app's assets again whenever the copy differs, so an app update that changes it reaches the phone.
     */
    fun pluginDir(context: Context, version: String?): File? {
        val nums = version?.trim()?.split('.')?.take(3)?.map { p -> p.takeWhile { it.isDigit() }.toIntOrNull() ?: return null }
        if (nums == null || nums.size < 3) return null
        for (i in 0 until 3) if (nums[i] != FIRST_WITH_PLUGIN_DIRS[i]) { if (nums[i] < FIRST_WITH_PLUGIN_DIRS[i]) return null; break }
        return try {
            synchronized(pluginLock) {
                val root = File(context.noBackupFilesDir, PLUGIN_DIR)
                val rel = "maglev/yt_dlp_plugins/extractor/maglev_tls.py"
                val bytes = context.assets.open("$PLUGIN_ASSET/$rel").use { it.readBytes() }
                val target = File(root, rel)
                if (!target.isFile || !target.readBytes().contentEquals(bytes)) {
                    target.parentFile?.mkdirs()
                    target.writeBytes(bytes)
                }
                root
            }
        } catch (t: Throwable) {
            // Without the plugin a read still runs; only Bandcamp-style TLS checks may fail.
            Log.w("YtDlpInstall", "TLS plugin not placed: ${t.javaClass.simpleName}")
            null
        }
    }

    fun dir(context: Context): File = File(File(context.noBackupFilesDir, YoutubeDL.baseName), YoutubeDL.ytdlpDirName)
    fun file(context: Context): File = File(dir(context), YoutubeDL.ytdlpBin)
    fun downloadFile(context: Context): File = File(dir(context), YoutubeDL.ytdlpBin + NEW)
    private fun prevFile(context: Context): File = File(dir(context), YoutubeDL.ytdlpBin + PREV)

    /** Runs [block] while no swap can happen. Many reads can run together. */
    fun <T> reading(context: Context, block: () -> T): T = try {
        reading(prevFile(context), block)
    } finally {
        YtDlpCompiled.afterRead(context)
    }

    /** True while at least one read holds the lock. */
    internal fun readsRunning(): Boolean = lock.readLockCount > 0

    /**
     * Runs [block] with the write lock when nobody has it now, else returns null at once. It never waits in line: a
     * waiting writer would also hold back every read that comes after it.
     */
    internal fun <T : Any> ifIdle(block: () -> T): T? {
        val w = lock.writeLock()
        if (!w.tryLock()) return null
        try {
            return block()
        } finally {
            w.unlock()
        }
    }

    /** An installation is provisional as long as startup would restore the previous copy. */
    internal fun discardBackup(backup: File): Boolean = !backup.exists() || backup.delete()

    internal class RestorePending : Exception()

    /** A failed rename can leave the rejected copy in place after the writer releases its lock. */
    internal fun <T> reading(backup: File, block: () -> T): T {
        val r = lock.readLock()
        r.lock()
        try {
            if (backup.exists()) throw RestorePending()
            return block()
        } finally {
            r.unlock()
        }
    }

    private var recovered = false

    /**
     * Start-up repair, before the library's init. A `yt-dlp.prev` means Android closed Maglev after a swap and before
     * the new copy's test run finished: the untested copy goes and the previous one comes back. A half download goes.
     */
    fun recover(context: Context) {
        val w = lock.writeLock()
        w.lock()
        try {
            val prev = prevFile(context)
            if (prev.isFile) {
                try {
                    Os.rename(prev.path, file(context).path)
                    recovered = true
                    Log.i(TAG, "start-up: put the previous yt-dlp back (the new one never finished its test run)")
                } catch (t: Throwable) {
                    Log.w(TAG, "start-up: couldn't put the previous yt-dlp back: ${t.javaClass.simpleName}")
                    throw t
                }
            }
            downloadFile(context).delete()
            File(dir(context), YoutubeDL.ytdlpBin + PREV + ".tmp").delete()
            YtDlpCompiled.sweep(dir(context))
        } finally {
            w.unlock()
        }
    }

    /** [STOPPED]: the run ended for a reason that isn't the release's (cancelled from outside, process couldn't start); the old copy is back. */
    enum class Outcome { INSTALLED, ROLLED_BACK, UNAVAILABLE, STOPPED, BUSY, FAILED }

    /**
     * What [install] did. [reason] is a short plain account of why a test run failed (exit code, the last stderr lines,
     * time taken), already redacted. [timedOut] tells a run that took too long from one that ended in an error, so Settings
     * can say which in plain words.
     */
    class InstallResult(val outcome: Outcome, val reason: String? = null, val timedOut: Boolean = false)

    internal class TestRun(
        val ok: Boolean, val reason: String? = null, val timedOut: Boolean = false,
        val blameless: Boolean = false, val cancelled: Boolean = false,
    )

    /** The same interpreter and plugin setup as an ordinary read, including after an app move. */
    internal fun probeInstalled(context: Context): TestRun = reading(context) {
        testRun(context, VideoSites.installedVersion(context))
    }

    /** Called only from serialized initialization, once Python is ready and before reads enter. */
    internal fun verifyRecovery(context: Context): TestRun? {
        if (!recovered) return null
        val probe = probeInstalled(context)
        recovered = false
        return probe
    }

    /** Cancellation must not spawn another process. Only blame a release if the previous copy runs. */
    internal fun afterRestore(test: TestRun, probe: () -> TestRun): InstallResult {
        if (test.cancelled) return InstallResult(Outcome.STOPPED, test.reason)
        val old = probe()
        return when {
            old.cancelled -> InstallResult(Outcome.STOPPED, old.reason)
            !old.ok -> InstallResult(Outcome.UNAVAILABLE, old.reason, old.timedOut)
            test.blameless -> InstallResult(Outcome.STOPPED, test.reason)
            else -> InstallResult(Outcome.ROLLED_BACK, test.reason, test.timedOut)
        }
    }

    /** A matching prefix alone can be a different release. */
    internal fun versionMatches(first: String, expected: String?): Boolean =
        if (expected != null) first.isNotBlank() && first == expected
        else Regex("""[0-9]{4}\.[0-9]{1,2}\.[0-9]{1,2}(?:[.][0-9]+)*""").matches(first)

    /**
     * Puts the checked download ([downloadFile]) in place of the copy in use and runs it once. While this runs no read
     * can start, and it starts only when no read runs. The run passes: `yt-dlp.prev` is deleted. It fails: `yt-dlp.prev`
     * is renamed back, then the restored copy is tested before releasing the lock. [expectedVersion] is the version read from
     * inside the download; the run must print it.
     */
    fun install(context: Context, expectedVersion: String?): InstallResult {
        val w = lock.writeLock()
        if (!w.tryLock(SWAP_WAIT_MS, TimeUnit.MILLISECONDS)) return InstallResult(Outcome.BUSY)
        try {
            val current = file(context)
            val next = downloadFile(context)
            val prev = prevFile(context)
            val prevTmp = File(dir(context), YoutubeDL.ytdlpBin + PREV + ".tmp")
            if (!next.isFile || prev.isFile) return InstallResult(Outcome.FAILED)
            // Keep the copy in use. Written under a temp name and renamed, so a yt-dlp.prev that exists is whole.
            try {
                if (current.isFile) {
                    copySynced(current, prevTmp)
                    Os.rename(prevTmp.path, prev.path)
                }
                Os.rename(next.path, current.path)
            } catch (t: Throwable) {
                Log.w(TAG, "couldn't swap in the new yt-dlp: ${t.javaClass.simpleName}")
                prevTmp.delete()
                next.delete()
                // An unsuccessful rename leaves the original in place. Never discard the only backup.
                if (current.isFile) prev.delete()
                return InstallResult(Outcome.FAILED)
            }
            val test = testRun(context, expectedVersion)
            if (test.ok) {
                if (!discardBackup(prev)) return InstallResult(Outcome.FAILED)
                // Reads cached by the old copy may hold what it got wrong: the next read uses the new one.
                VideoSites.clearReadCache(context)
                YtDlpCompiled.discard(context)
                YtDlpCompiled.soon(context)
                return InstallResult(Outcome.INSTALLED)
            }
            return try {
                if (!prev.isFile) {
                    current.delete()
                    return InstallResult(Outcome.UNAVAILABLE, test.reason, test.timedOut)
                }
                Os.rename(prev.path, current.path)
                afterRestore(test) { testRun(context, VideoSites.installedVersion(context)) }
            } catch (t: Throwable) {
                Log.w(TAG, "couldn't put the previous yt-dlp back: ${t.javaClass.simpleName}")
                InstallResult(Outcome.FAILED)
            }
        } finally {
            w.unlock()
        }
    }

    /**
     * `yt-dlp --version` through the library, the same way a read runs it (same Python, same options), always on the
     * copy at the library's path and never on the compiled one made from it. A run that takes
     * longer than [TEST_RUN_MS] gets repeated stop requests through the library until `execute` returns.
     * The library throws a [YoutubeDLException] holding stderr when the exit code isn't 0, so that message is the reason.
     * A failure is logged with its reason (redacted), because "didn't run" alone can't be fixed from a bug report.
     */
    private fun testRun(context: Context, expectedVersion: String?): TestRun {
        val id = "maglev-ytdlp-test-${System.nanoTime()}"
        val timedOut = AtomicBoolean(false)
        val started = System.nanoTime()
        val stop = killer.scheduleWithFixedDelay(Runnable {
            timedOut.set(true)
            // A slow launch can register its process after the first attempt to stop it.
            runCatching { YoutubeDL.destroyProcessById(id) }
        }, TEST_RUN_MS, 250L, TimeUnit.MILLISECONDS)
        fun took() = "${(System.nanoTime() - started) / 1_000_000_000L} s"
        val result = try {
            val request = YoutubeDLRequest(emptyList<String>()).addOption("--version")
            // Same plugin option a read passes, so a release that rejects it or breaks on the plugin is rolled back here.
            pluginDir(context, expectedVersion)?.let { request.addOption("--plugin-dirs", it.absolutePath) }
            val out = YtDlpCompiled.original(context) { YoutubeDL.execute(request, id, null) }
            // How long a bare Python start plus yt-dlp import takes, to compare with a read's process time.
            Log.i(YouTubePeek.TIMING_TAG, "ytdlp --version stage=python_start ms=${(System.nanoTime() - started) / 1_000_000L}")
            val first = out.out.trim().lineSequence().firstOrNull()?.trim().orEmpty()
            when {
                first.isEmpty() -> TestRun(false, reasonOf("printed nothing after ${took()}", out.err))
                !versionMatches(first, expectedVersion) ->
                    TestRun(false, reasonOf("printed \"${first.take(40)}\", expected $expectedVersion, after ${took()}", out.err))
                else -> TestRun(true)
            }
        } catch (t: Throwable) {
            when {
                timedOut.get() -> TestRun(false, "didn't finish in ${TEST_RUN_MS / 1000} s", timedOut = true)
                // Not the release's fault, so it must not mark it bad: a cancel that wasn't ours (the library closing,
                // a shutdown), or the process failing to start or running out of memory.
                t is YoutubeDL.CanceledException || t is InterruptedException -> TestRun(false, "the run was stopped after ${took()}", cancelled = true)
                else -> probeFailure(t, took())
            }
        } finally {
            stop.cancel(false)
        }
        val verdict = if (timedOut.get()) TestRun(false, "did not finish in ${TEST_RUN_MS / 1000} s", timedOut = true) else result
        if (!verdict.ok) {
            // A diagnostic must never get in the way of restoring the previous file.
            val location = runCatching {
                val app = context.applicationInfo
                val external = app.flags and android.content.pm.ApplicationInfo.FLAG_EXTERNAL_STORAGE != 0
                val executable = app.nativeLibraryDir?.let { File(it, "libpython.so").canExecute() }
                "externalInstall=$external pythonExecutable=$executable"
            }.getOrDefault("location unknown")
            Log.w(TAG, "yt-dlp test run failed: $location ${verdict.reason}")
        }
        return verdict
    }

    /** Classify probe errors after the timeout and cancellation checks. */
    internal fun probeFailure(t: Throwable, elapsed: String): TestRun = when {
        t is YoutubeDLException -> TestRun(false, reasonOf("failed after $elapsed", t.message), blameless = readerLaunchFailed(t))
        else -> TestRun(false, reasonOf("${t.javaClass.simpleName} after $elapsed", t.message), blameless = true)
    }

    /** "[head]: last lines of [detail]", redacted like the rest of the debug log and capped so it fits a status line. */
    private fun reasonOf(head: String, detail: String?): String {
        val tail = com.maglev.engine.DebugLogRedactor.redact(detail.orEmpty()).lineSequence()
            .map { it.trim() }.filter { it.isNotEmpty() }.toList().takeLast(REASON_LINES)
        val text = if (tail.isEmpty()) head else head + "\n" + tail.joinToString("\n")
        return if (text.length <= REASON_CHARS) text else text.take(REASON_CHARS - 1) + "…"
    }

    private fun copySynced(from: File, to: File) {
        FileInputStream(from).use { input ->
            FileOutputStream(to).use { out ->
                input.copyTo(out, 64 * 1024)
                out.flush()
                out.fd.sync()
            }
        }
    }

    /** The SHA-256 of one path, as lowercase hex, kept until the file's size or time changes. */
    internal class HashCache {
        @Volatile
        private var hit: Triple<Long, Long, String>? = null

        /** Null when there is no file or it can't be read. */
        fun of(f: File): String? = try {
            // Taken before reading: a file swapped in meanwhile then misses the cache instead of getting this hash.
            val size = f.length()
            val time = f.lastModified()
            val known = hit
            when {
                !f.isFile -> null
                known != null && known.first == size && known.second == time -> known.third
                else -> FileInputStream(f).use { sha256(it) }.also { hit = Triple(size, time, it) }
            }
        } catch (t: Throwable) {
            null
        }
    }

    private val runningHash = HashCache()

    /** SHA-256 of the copy in use, as lowercase hex, or null when there is none. Cached on the file's size and time. */
    fun runningSha256(context: Context): String? = runningHash.of(file(context))

    fun sha256(input: java.io.InputStream): String {
        val md = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(64 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            md.update(buf, 0, n)
        }
        return hex(md.digest())
    }

    fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

    /**
     * What the updater last did, kept in `no_backup` next to the file it describes, so a backup restore can't pair a
     * record from one phone with a file from another. Fields: `installedSha` (the copy this updater put in place and
     * saw run), `checkedAt` (epoch ms the last check reached GitHub), `result`, `error`, `badSha` (a release that failed
     * its test run, with `badReason`, `badKind` ("error" or "timeout") and `badTries` beside it; skipped by the background
     * check until a newer one is out, except that a timeout gets one automatic retry; Check now always tries again),
     * `compiled` (see [YtDlpCompiled]: `source` and `sha`, the SHA-256 of the copy it was made from and of the compiled
     * file, `python`, the Python that made it, and `tries`).
     */
    @Synchronized
    fun readStatus(context: Context): JSONObject = try {
        JSONObject(File(context.noBackupFilesDir, STATUS).readText())
    } catch (t: Throwable) {
        JSONObject()
    }

    @Synchronized
    fun writeStatus(context: Context, change: (JSONObject) -> Unit) {
        try {
            val o = readStatus(context)
            change(o)
            val target = File(context.noBackupFilesDir, STATUS)
            val tmp = File(context.noBackupFilesDir, "$STATUS.tmp")
            FileOutputStream(tmp).use { out ->
                out.write(o.toString().toByteArray(Charsets.UTF_8))
                out.flush()
                out.fd.sync()
            }
            Os.rename(tmp.path, target.path)
        } catch (t: Throwable) {
            Log.w(TAG, "couldn't save the yt-dlp update status: ${t.javaClass.simpleName}")
        }
    }

    /**
     * True when the copy in use is one this updater checked and saw run, not the library's built-in one. A read on the
     * compiled file counts too: [YtDlpCompiled] runs it only while this is true and it was made from this copy.
     */
    fun runsCheckedDownload(context: Context): Boolean {
        val installed = readStatus(context).optString("installedSha", "")
        return installed.isNotEmpty() && installed == runningSha256(context)
    }
}

/** Concurrent manual callers share one worker. A caller deadline must never interrupt the file swap. */
internal class CheckWait<T>(private val launch: (Runnable) -> Unit = {
    Thread(it, "maglev-reader-check").apply { isDaemon = true }.start()
}) {
    private var pending: FutureTask<T>? = null

    fun await(timeoutMs: Long, work: () -> T): T? {
        val task = try {
            synchronized(this) {
                pending?.takeUnless { it.isDone } ?: FutureTask<T> { work() }.also {
                    launch(it)
                    pending = it
                }
            }
        } catch (e: Throwable) {
            // A worker that could not start has no result to await; the caller can retry.
            if (e is InterruptedException) Thread.currentThread().interrupt()
            return null
        }
        return try {
            task.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (_: TimeoutException) {
            null
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            null
        } catch (_: java.util.concurrent.ExecutionException) {
            null
        }
    }
}
