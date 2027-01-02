package com.maglev.engine.videosites

import android.content.Context
import android.system.Os
import android.util.Log
import com.maglev.engine.EngineHost
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLException
import java.io.File
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import org.json.JSONObject

/**
 * A second yt-dlp file with its modules already compiled, made on the phone from the checked one, so a read starts
 * sooner. yt-dlp's zip holds only source, and Python never saves what it compiles for a module it loads from a zip, so
 * without this every read compiles the same few hundred modules again.
 *
 * The file the updater checked stays where it is and stays the one that counts. The compiled file runs only while all
 * of this holds: the file in use is the one the updater checked and saw run, the record in the status file says the
 * compiled file was made from exactly those bytes with the Python now unpacked, and the compiled file's own SHA-256 is
 * the recorded one. Anything else, a missing record or an unreadable file included, runs the checked file.
 *
 * It is made in the background, some time after a read or an update, without the file lock: no read waits for it.
 * Only the rename that puts it in place takes the lock, and only when it is free at that moment.
 *
 * Library source (0.18.1, the path it runs is its private field ytdlpPath):
 * https://github.com/yausername/youtubedl-android/blob/0.18.1/library/src/main/java/com/yausername/youtubedl_android/YoutubeDL.kt
 * Compiled modules in a zip: https://github.com/python/cpython/blob/3.12/Lib/zipimport.py
 * Their format: https://docs.python.org/3.12/reference/import.html#pyc-invalidation
 */
internal object YtDlpCompiled {
    private const val TAG = "MaglevVideoSites"
    private const val NAME = "yt-dlp.compiled"
    private const val TMP = ".tmp"
    private const val KEY = "compiled"

    /** Left alone after a read: the person is about to start the download they read the page for. */
    private const val SETTLE_MS = 15_000L

    /** While something downloads, converts or is being read, look again this often, then leave it to the next read. */
    private const val QUIET_STEP_MS = 15_000L
    private const val QUIET_TRIES = 40

    /** The result is about 6 MB. Nobody should run out of storage for a faster start. */
    private const val MIN_FREE_BYTES = 200L * 1024 * 1024

    private const val COMPILE_MS = 600_000L
    private const val TEST_RUN_MS = 60_000L

    /** Counted before each try, so a phone that always closes Maglev halfway doesn't compile after every read. */
    private const val MAX_TRIES = 3

    private const val PLACE_STEP_MS = 5_000L
    private const val PLACE_TRIES = 60

    /**
     * Arguments: the yt-dlp file, the file to write, the SHA-256 the first one must have. It is read once and the bytes
     * that were hashed are the bytes compiled, so an update that lands meanwhile can't slip in. A module this Python
     * can't compile stays as source and fails only if something loads it, as it does today. The header says "trust this
     * without looking for the source" (flags 1), because the source isn't in the new file.
     */
    internal val SCRIPT = """
import hashlib, importlib.util, io, marshal, os, sys, zipfile
source, target, expected = sys.argv[1:4]
with open(source, 'rb') as f:
    data = f.read()
if hashlib.sha256(data).hexdigest() != expected:
    sys.exit('the file changed')
with open(target, 'xb') as f:
    with zipfile.ZipFile(io.BytesIO(data)) as old, zipfile.ZipFile(f, 'w', zipfile.ZIP_DEFLATED) as new:
        for info in old.infolist():
            name, body = info.filename, old.read(info)
            if name.endswith('.py') and name != '__main__.py':
                try:
                    code = compile(body, name, 'exec', dont_inherit=True)
                except (SyntaxError, ValueError):
                    pass
                else:
                    name += 'c'
                    body = (importlib.util.MAGIC_NUMBER + (1).to_bytes(4, 'little')
                            + importlib.util.source_hash(body) + marshal.dumps(code))
            entry = zipfile.ZipInfo(name, info.date_time)
            entry.compress_type = zipfile.ZIP_DEFLATED
            new.writestr(entry, body)
    f.flush()
    os.fsync(f.fileno())
with zipfile.ZipFile(target) as made:
    if made.testzip() is not None:
        sys.exit('the new file is damaged')
"""

    /** What the status file says: [sha] is the compiled file's, empty while there is none to run. */
    internal class Record(val source: String, val python: String, val sha: String, val tries: Int) {
        fun madeFrom(source: String?, python: String?) = source != null && python != null && this.source == source && this.python == python
    }

    internal fun recordOf(status: JSONObject): Record? = status.optJSONObject(KEY)?.let {
        Record(it.optString("source", ""), it.optString("python", ""), it.optString("sha", ""), it.optInt("tries", 0))
    }

    /** Whether the compiled file may run. [installed] is the file the updater checked and saw run, [running] the one in place. */
    internal fun accepts(record: Record?, installed: String, running: String?, python: String?, compiled: String?): Boolean =
        record != null && installed.isNotEmpty() && installed == running && record.madeFrom(running, python) &&
            record.sha.isNotEmpty() && record.sha == compiled

    private fun file(context: Context): File = File(YtDlpInstall.dir(context), NAME)
    private fun home(context: Context): File = File(File(context.noBackupFilesDir, YoutubeDL.baseName), "packages/python/usr")
    private val hashes = YtDlpInstall.HashCache()

    /**
     * Names the unpacked Python: its version folder, and the size of the bundle it came from, which is what the library
     * itself compares to decide whether to unpack a new one. Null when either can't be read.
     */
    internal fun pythonId(home: File, bundle: File): String? {
        val version = File(home, "lib").list()?.singleOrNull { PYTHON_DIR.matches(it) } ?: return null
        val size = bundle.length()
        return if (size > 0L) "$version/$size" else null
    }

    private val PYTHON_DIR = Regex("""python3\.[0-9]+""")

    private fun pythonId(context: Context): String? =
        context.applicationInfo.nativeLibraryDir?.let { pythonId(home(context), File(it, "libpython.zip.so")) }

    /** The compiled file's SHA-256 when it may run now, else null. Hashing is cached on the file's size and time. */
    private fun usable(context: Context): String? = try {
        val status = YtDlpInstall.readStatus(context)
        val record = recordOf(status)
        // No record is the usual case before the first compile: nothing to hash then.
        if (record == null || record.sha.isEmpty()) null else {
            val sha = hashes.of(file(context))
            sha?.takeIf { accepts(record, status.optString("installedSha", ""), YtDlpInstall.runningSha256(context), pythonId(context), it) }
        }
    } catch (t: Throwable) {
        null
    }

    // region which file runs

    /**
     * The library has no way to name the file it runs, so this sets the private field it reads when it starts a
     * process. The library is pinned and kept whole by consumer-rules.pro. Without the field nothing is ever compiled.
     */
    private val pathField: java.lang.reflect.Field? by lazy {
        try {
            YoutubeDL::class.java.getDeclaredField("ytdlpPath").apply { isAccessible = true }
        } catch (t: Throwable) {
            null
        }
    }

    /** Guards the library's path and the three values below. Never held while a process runs. */
    private val pathLock = Any()
    private var originalRuns = 0
    private var rejected: String? = null
    private var using = false

    private fun point(to: File): Boolean = try {
        val field = pathField
        field?.set(YoutubeDL, to)
        field != null
    } catch (t: Throwable) {
        false
    }

    /** Points the library at the compiled file when it may run, else at the checked one. Returns the compiled file's SHA-256 or null. */
    private fun choose(context: Context): String? {
        val sha = usable(context)
        synchronized(pathLock) {
            val use = sha != null && sha != rejected && originalRuns == 0 && point(file(context))
            if (!use) point(YtDlpInstall.file(context))
            if (use != using) {
                using = use
                Log.i(YouTubePeek.TIMING_TAG, "ytdlp reads compiled=$use")
            }
            return if (use) sha else null
        }
    }

    /**
     * Runs [block] with the library on the checked file, whatever else starts meanwhile. Both files are good to run, so a
     * read that loses the compiled one to this is only slower.
     */
    fun <T> original(context: Context, block: () -> T): T {
        synchronized(pathLock) {
            originalRuns++
            point(YtDlpInstall.file(context))
        }
        try {
            return block()
        } finally {
            synchronized(pathLock) { originalRuns-- }
        }
    }

    /**
     * Runs [execute], one launch of yt-dlp, on the compiled file when it may run. Call it inside [YtDlpInstall.reading].
     * When Python can't load the compiled file, the checked file answers instead; if that one gets further, the compiled
     * file isn't used again. [execute] then runs twice, so whatever must hold at each launch is checked inside it.
     */
    fun <T> run(context: Context, execute: () -> T): T {
        val sha = choose(context) ?: return execute()
        try {
            return execute()
        } catch (t: YoutubeDLException) {
            if (!brokeOff(t.message)) throw t
            val again = original(context) { runCatching { execute() } }
            if (blamesCompiled(again.exceptionOrNull())) reject(context, sha)
            return again.getOrThrow()
        }
    }

    /**
     * Whether the run ended because Python couldn't load a module or the file itself, the only way the compiled file can
     * fail where the checked one doesn't: its code is the same. Any other traceback can come after the site answered (a
     * full storage while yt-dlp saves the cookies ends in one), and reading again would ask the site, perhaps with your
     * account, a second time for the same failure. yt-dlp reports its own failures as "ERROR:" lines.
     */
    internal fun brokeOff(stderr: String?): Boolean {
        val lines = stderr.orEmpty().lines().filter { it.isNotBlank() }
        if (lines.any { it.startsWith("ERROR:") }) return false
        // A traceback ends with the error itself.
        val last = lines.lastOrNull() ?: return false
        return LOAD_FAILURES.any { last.contains(it) }
    }

    private val LOAD_FAILURES = listOf("ImportError:", "ModuleNotFoundError:", "marshal data", "can't find '__main__' module", "can't open file")

    /** [again] is how the checked file ended: null for an answer. A stop, or the same break, says nothing about the compiled one. */
    internal fun blamesCompiled(again: Throwable?): Boolean =
        again == null || (again is YoutubeDLException && !readerLaunchFailed(again) && !brokeOff(again.message))

    private fun reject(context: Context, sha: String) {
        synchronized(pathLock) { rejected = sha }
        Log.w(TAG, "the compiled yt-dlp broke off and the checked one didn't; not used again")
        YtDlpInstall.writeStatus(context) { status ->
            val record = recordOf(status)
            if (record != null && record.sha == sha) status.put(KEY, json(record.source, record.python, "", MAX_TRIES))
        }
    }

    // endregion

    // region making it

    private class Job(val source: String, val python: String, val tries: Int)

    private val waiting = AtomicBoolean(false)

    /** What to compile now, or null: unchecked file, already done, tried enough, or little storage. */
    private fun due(context: Context): Job? = try {
        val record = recordOf(YtDlpInstall.readStatus(context))
        val python = pythonId(context)
        val source = if (YtDlpInstall.runsCheckedDownload(context)) YtDlpInstall.runningSha256(context) else null
        val tries = if (record != null && record.madeFrom(source, python)) record.tries else 0
        if (source == null || python == null || tries >= MAX_TRIES || pathField == null || usable(context) != null ||
            YtDlpInstall.dir(context).usableSpace < MIN_FREE_BYTES
        ) null else Job(source, python, tries)
    } catch (t: Throwable) {
        null
    }

    /** A read or a probe ended. Cheap when there is nothing to do, and never throws. */
    fun afterRead(context: Context) {
        if (synchronized(pathLock) { using } || waiting.get()) return
        if (due(context) != null) soon(context)
    }

    /** Compiles later, on a thread of its own, if it is still due then. An update calls this before its record is written. */
    fun soon(context: Context) {
        if (!waiting.compareAndSet(false, true)) return
        val app = context.applicationContext
        try {
            Thread({
                try {
                    Thread.sleep(SETTLE_MS)
                    if (due(app) != null && quiet(app)) due(app)?.let { make(app, it) }
                } catch (t: Throwable) {
                    Log.w(TAG, "couldn't compile yt-dlp: ${t.javaClass.simpleName}")
                } finally {
                    waiting.set(false)
                }
            }, "maglev-ytdlp-compile").apply { isDaemon = true }.start()
        } catch (t: Throwable) {
            waiting.set(false)
        }
    }

    private fun quiet(context: Context): Boolean {
        repeat(QUIET_TRIES) {
            val transfers = EngineHost.tileSummary()
            val busy = YtDlpInstall.readsRunning() || EngineHost.videoBusy(context) ||
                (transfers != null && (transfers.downloading > 0 || transfers.checking > 0))
            if (!busy) return true
            Thread.sleep(QUIET_STEP_MS)
        }
        return false
    }

    private fun make(context: Context, job: Job) {
        val tries = job.tries + 1
        YtDlpInstall.writeStatus(context) { it.put(KEY, json(job.source, job.python, "", tries)) }
        // A count that can't be saved would let every read start another try.
        val counted = recordOf(YtDlpInstall.readStatus(context))
        if (counted == null || !counted.madeFrom(job.source, job.python) || counted.tries != tries) return
        val version = VideoSites.installedVersion(context) ?: return
        // A name of its own each time: a process left over from a Maglev that was closed can't write into this one.
        val tmp = File(YtDlpInstall.dir(context), "$NAME.${System.nanoTime()}$TMP")
        try {
            val began = ReadTiming.now()
            // The new process inherits this thread's priority, so downloads and the screen go first.
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
            val compiled = try {
                python(context, compileArgs(YtDlpInstall.file(context), tmp, job.source), COMPILE_MS)
            } finally {
                android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_DEFAULT)
            }
            if (compiled.exit != 0) {
                Log.w(TAG, "couldn't compile yt-dlp: exit ${compiled.exit} after ${ReadTiming.now() - began} ms")
                return
            }
            val sha = YtDlpInstall.HashCache().of(tmp) ?: return
            // At the usual priority, so its time compares with the same line of the checked file's test run.
            val startedAt = ReadTiming.now()
            val first = python(context, listOf(tmp.path, "--version"), TEST_RUN_MS)
            val started = ReadTiming.now() - startedAt
            if (first.exit != 0 || first.out.lineSequence().none { it.trim() == version }) {
                Log.w(TAG, "the compiled yt-dlp didn't run: exit ${first.exit}")
                return
            }
            Log.i(YouTubePeek.TIMING_TAG, "ytdlp --version stage=python_start ms=$started compiled=true")
            if (place(context, job, tmp, sha, tries)) {
                Log.i(TAG, "yt-dlp $version compiled in ${ReadTiming.now() - began} ms, ${file(context).length()} bytes")
            }
        } finally {
            tmp.delete()
        }
    }

    /** One rename, then the record. Closed in between, the record doesn't match and the checked file runs. */
    private fun place(context: Context, job: Job, tmp: File, sha: String, tries: Int): Boolean {
        repeat(PLACE_TRIES) {
            val placed = YtDlpInstall.ifIdle {
                // An update may have replaced the checked file since.
                if (!YtDlpInstall.runsCheckedDownload(context) || YtDlpInstall.runningSha256(context) != job.source) {
                    false
                } else {
                    Os.rename(tmp.path, file(context).path)
                    YtDlpInstall.writeStatus(context) { it.put(KEY, json(job.source, job.python, sha, tries)) }
                    true
                }
            }
            if (placed != null) return placed
            Thread.sleep(PLACE_STEP_MS)
        }
        return false
    }

    private fun json(source: String, python: String, sha: String, tries: Int): JSONObject =
        JSONObject().put("source", source).put("python", python).put("sha", sha).put("tries", tries)

    internal fun compileArgs(from: File, to: File, sha256: String): List<String> =
        listOf("-W", "ignore", "-c", SCRIPT, from.path, to.path, sha256)

    private class Ran(val exit: Int, val out: String)

    /** The library's Python with the library's settings, but none of its yt-dlp options. */
    private fun python(context: Context, args: List<String>, limitMs: Long): Ran {
        val home = home(context)
        val builder = ProcessBuilder(listOf(File(context.applicationInfo.nativeLibraryDir, "libpython.so").path) + args)
            .redirectErrorStream(true)
        builder.environment().apply {
            put("LD_LIBRARY_PATH", File(home, "lib").path)
            put("PYTHONHOME", home.path)
            put("HOME", home.path)
            put("TMPDIR", context.cacheDir.path)
        }
        val process = builder.start()
        // waitFor with a limit needs API 26. Ending the process ends its output, which is what is waited for.
        val stop = YtDlpInstall.killer.schedule(Runnable { process.destroy() }, limitMs, TimeUnit.MILLISECONDS)
        try {
            process.outputStream.close()
            val out = process.inputStream.bufferedReader().use { it.readText() }
            return Ran(process.waitFor(), out)
        } finally {
            stop.cancel(false)
            process.destroy()
        }
    }

    // endregion

    /** Made from a file that is gone. Call under the write lock, so no read has it open. */
    fun discard(context: Context) {
        file(context).delete()
    }

    /** Half-written files from a Maglev that was closed. Call before anything compiles in this process. */
    fun sweep(dir: File) {
        dir.listFiles()?.forEach { if (it.name.startsWith("$NAME.") && it.name.endsWith(TMP)) it.delete() }
    }
}
