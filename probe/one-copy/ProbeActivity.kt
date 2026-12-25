package com.maglev.probe

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.media.ApplicationMediaCapabilities
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.os.Process
import android.os.StatFs
import android.os.SystemClock
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.view.WindowManager
import android.widget.TextView
import org.json.JSONObject
import java.io.Closeable
import java.io.File
import java.io.FileDescriptor
import java.io.FileOutputStream
import java.io.IOException
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.Locale
import java.util.Random
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

const val KB = 1024L
const val MB = 1024L * KB
const val GB = 1024L * MB
const val AUTHORITY = "com.android.externalstorage.documents"

object Native {
    init {
        System.loadLibrary("probe")
    }

    external fun fallocate(fd: Int, mode: Int, offset: Long, length: Long): Int
    external fun sync()
    external fun raiseOpenFiles(): Long
}

fun mb(bytes: Long): String = String.format(Locale.US, "%.1f MB", bytes.toDouble() / MB)

fun errno(e: Throwable): String {
    var t: Throwable? = e
    while (t != null) {
        if (t is ErrnoException) return OsConstants.errnoName(t.errno) ?: t.errno.toString()
        t = t.cause
    }
    return e.javaClass.simpleName + ": " + (e.message ?: "").replace('\n', ' ').take(110)
}

/** A refusal the phone gave, as opposed to a mistake of the probe. The host prints it as it is. */
class No(message: String) : Exception(message)

/**
 * One line of JSON per answer, written at once: when Android ends the app in the middle of a check, the answers before
 * it are kept and the last "start" says which check it was. The file stays open, so a check that uses up every
 * descriptor can still report.
 */
class Out(c: Context, id: String, private var after: String? = null) {
    private val stream: FileOutputStream

    init {
        val dir = File(c.filesDir, "out")
        dir.mkdirs()
        stream = FileOutputStream(File(dir, "$id.jsonl"), true)
    }

    @Synchronized
    private fun line(vararg pairs: Pair<String, Any>) {
        val o = JSONObject()
        for ((k, v) in pairs) o.put(k, v)
        stream.write((o.toString() + "\n").toByteArray())
        stream.flush()
    }

    fun put(check: String, value: String) = line("check" to check, "value" to value)

    fun fact(name: String, value: String) = line("fact" to name, "value" to value)

    /**
     * Runs one check. Whatever it throws is its answer, and the next check runs. When an earlier try of the step died
     * in the check [after], everything up to and including that one is passed over.
     */
    fun check(name: String, body: () -> String) {
        after?.let {
            if (it == name) after = null
            return
        }
        line("start" to name)
        val answer = try {
            body()
        } catch (e: No) {
            "no: " + e.message
        } catch (e: Throwable) {
            "no: " + errno(e)
        }
        put(name, answer)
    }

    fun done() = line("done" to true)
}

/** An open file, whichever way it was opened. */
class Handle(val fd: FileDescriptor, private val owner: Closeable) : Closeable {
    override fun close() = owner.close()

    fun write(buffer: ByteArray, offset: Long, count: Int = buffer.size) {
        var done = 0
        while (done < count) {
            val n = Os.pwrite(fd, buffer, done, count - done, offset + done)
            if (n <= 0) throw IOException("pwrite gave $n")
            done += n
        }
    }

    fun read(offset: Long, count: Int): ByteArray {
        val buffer = ByteArray(count)
        var done = 0
        while (done < count) {
            val n = Os.pread(fd, buffer, done, count - done, offset + done)
            if (n <= 0) throw No("pread gave $n at " + (offset + done))
            done += n
        }
        return buffer
    }

    val size: Long get() = Os.fstat(fd).st_size
    val used: Long get() = Os.fstat(fd).st_blocks * 512L

    fun fallocate(mode: Int, offset: Long, length: Long) {
        val error = ParcelFileDescriptor.dup(fd).use { Native.fallocate(it.fd, mode, offset, length) }
        if (error != 0) throw No(OsConstants.errnoName(error) ?: error.toString())
    }
}

/** A folder, reached by path or through the access the person gave in the picker. */
class Place(private val c: Context, prefs: SharedPreferences, val key: String, path: String, val doc: String, private val byPath: Boolean) {
    val path: String = when (path) {
        "@data" -> (c.getExternalFilesDir(null) ?: c.filesDir).absolutePath
        else -> path
    }
    private val tree: Uri? = prefs.getString("tree:$key", null)?.let { Uri.parse(it) }

    fun treeOrThrow(): Uri = tree ?: throw No("the folder was not granted")

    fun parent(): Uri = DocumentsContract.buildDocumentUriUsingTree(treeOrThrow(), doc)

    fun child(name: String): Uri =
        DocumentsContract.buildDocumentUriUsingTree(treeOrThrow(), if (doc.endsWith(":")) doc + name else "$doc/$name")

    fun create(name: String, mime: String = "application/octet-stream"): String {
        if (byPath) {
            RandomAccessFile(File(path, name), "rw").close()
            return File(path, name).absolutePath
        }
        return (DocumentsContract.createDocument(c.contentResolver, parent(), mime, name)
            ?: throw No("createDocument gave nothing")).toString()
    }

    fun open(at: String, mode: String = "rw"): Handle = openAt(c, at, mode)

    fun delete(at: String) {
        try {
            if (at.startsWith("content:")) DocumentsContract.deleteDocument(c.contentResolver, Uri.parse(at)) else File(at).delete()
        } catch (_: Exception) {
            // Leftovers don't change an answer: every check uses names of its own.
        }
    }

    /** Makes a file, hands it over open for reading and writing, and always deletes it. */
    fun <T> with(name: String, body: (Handle) -> T): T {
        val at = create(name)
        try {
            return open(at).use(body)
        } finally {
            delete(at)
        }
    }
}

fun openAt(c: Context, at: String, mode: String): Handle {
    if (at.startsWith("content:")) {
        val pfd = c.contentResolver.openFileDescriptor(Uri.parse(at), mode) ?: throw No("openFileDescriptor gave nothing")
        return Handle(pfd.fileDescriptor, pfd)
    }
    val file = RandomAccessFile(at, mode)
    return Handle(file.fd, file)
}

/** The lowest free space seen while something runs. */
class Space(private val path: String) {
    fun now(): Long = StatFs(path).availableBytes

    fun <T> watch(body: () -> T): Pair<T, String> {
        Native.sync()
        val before = now()
        var lowest = before
        var on = true
        val lock = Any()
        val thread = Thread {
            while (synchronized(lock) { on }) {
                val free = now()
                synchronized(lock) { if (free < lowest) lowest = free }
                SystemClock.sleep(10)
            }
        }
        thread.start()
        try {
            val result = body()
            Native.sync()
            val after = now()
            val low = synchronized(lock) { minOf(lowest, after) }
            return result to "free before " + mb(before) + ", lowest " + mb(low) + ", after " + mb(after)
        } finally {
            synchronized(lock) { on = false }
            thread.join()
        }
    }
}

/** What has to outlive one command, for as long as the process does. */
object Held {
    var handle: Handle? = null
    var at: String? = null

    @Volatile
    var writing = false

    @Volatile
    var writerError: String? = null
}

class ProbeActivity : Activity() {
    companion object {
        private val worker = Executors.newSingleThreadExecutor()
    }

    private val prefs: SharedPreferences by lazy { getSharedPreferences("probe", Context.MODE_PRIVATE) }

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(TextView(this).apply { text = "One copy probe" })
        take(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    private fun take(intent: Intent) {
        val id = intent.getStringExtra("id") ?: return
        // Android starts a killed activity again with its old command, which must not run twice.
        if (prefs.getString("last", null) == id) return
        prefs.edit().putString("last", id).commit()
        if (intent.getStringExtra("step") == "pick") {
            pick(id, intent)
            return
        }
        val app = applicationContext
        worker.execute {
            val out = Out(app, id, intent.getStringExtra("after"))
            try {
                Steps(app, prefs, out, intent).run()
            } catch (e: Throwable) {
                out.put("the step itself", "no: " + errno(e))
            }
            out.done()
        }
    }

    private fun pick(id: String, intent: Intent) {
        prefs.edit().putString("pick:id", id).putString("pick:key", intent.getStringExtra("key")).commit()
        val ask = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(AUTHORITY, intent.getStringExtra("doc")))
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(ask, 1)
        } catch (e: Exception) {
            val out = Out(this, id)
            out.put("picker", "no: " + errno(e))
            out.done()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        val out = Out(this, prefs.getString("pick:id", null) ?: return)
        val tree = data?.data
        if (resultCode != RESULT_OK || tree == null) {
            out.fact("picked", "")
        } else {
            try {
                contentResolver.takePersistableUriPermission(
                    tree,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
                )
                prefs.edit().putString("tree:" + prefs.getString("pick:key", ""), tree.toString()).commit()
                out.fact("picked", DocumentsContract.getTreeDocumentId(tree))
            } catch (e: Exception) {
                out.put("keep the access", "no: " + errno(e))
            }
        }
        out.done()
    }
}

class Steps(private val c: Context, private val prefs: SharedPreferences, private val out: Out, private val intent: Intent) {
    private fun arg(name: String): String = intent.getStringExtra(name) ?: ""
    private val byPath = arg("way") == "path"
    private val way = if (byPath) "java.io.File" else "handle"
    private val big = (arg("bytes").toLongOrNull() ?: GB)
    private val place = Place(c, prefs, arg("key"), arg("path"), arg("doc"), byPath)

    fun run() {
        when (arg("step")) {
            "env" -> env()
            "files" -> files()
            "fd" -> descriptor()
            "speed" -> speed()
            "many" -> many()
            "hold" -> hold()
            "held" -> held()
            "die" -> die()
            "reopen" -> reopen()
            "release" -> release()
            "video" -> video()
            "rename" -> rename()
            "move" -> move()
            "scan" -> scan()
            "clean" -> File(place.path, "big.bin").delete()
            "writer" -> writer()
            "afterwriter" -> afterWriter()
            else -> out.put("unknown step " + arg("step"), "no")
        }
    }

    private fun env() {
        out.fact("Android", Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")")
        out.fact("build", Build.FINGERPRINT)
        out.fact("security patch", Build.VERSION.SECURITY_PATCH)
        out.fact("all files access", if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager().toString() else "does not exist")
        out.fact("free bytes", Space(Environment.getExternalStorageDirectory().absolutePath).now().toString())
        out.fact("open file limit", Native.raiseOpenFiles().toString())
        out.fact("persisted folders", c.contentResolver.persistedUriPermissions.size.toString())
    }

    /** What an ordinary path allows in this folder. */
    private fun files() {
        val dir = File(place.path)
        out.check("java.io.File: Maglev's test (a .tmp file)") {
            // The same steps as StorageManager.probeUncached.
            val probe = File.createTempFile(".maglev_probe_", null, dir)
            try {
                probe.writeText("ok")
                if (!probe.exists()) throw No("written, but not there")
            } finally {
                probe.delete()
            }
            "works"
        }
        out.check("java.io.File: types it may create") {
            val yes = ArrayList<String>()
            val no = ArrayList<String>()
            for (type in listOf("bin", "mkv", "mp4", "mp3", "jpg", "zip")) {
                val f = File(dir, "type-" + SystemClock.elapsedRealtimeNanos() + "." + type)
                try {
                    f.writeText("ok")
                    yes.add(type)
                } catch (e: Exception) {
                    no.add(type + " " + errno(e))
                } finally {
                    f.delete()
                }
            }
            when {
                no.isEmpty() -> "all: " + yes.joinToString(" ")
                yes.isEmpty() -> "no: " + no.joinToString(", ")
                else -> yes.joinToString(" ") + "; not " + no.joinToString(", ")
            }
        }
        out.check("java.io.File: a folder and a file inside it") {
            val sub = File(dir, "sub-" + SystemClock.elapsedRealtimeNanos())
            if (!sub.mkdir()) throw No("mkdir")
            try {
                val f = File(sub, "a.bin")
                f.writeText("ok")
                f.delete()
            } finally {
                sub.delete()
            }
            "works"
        }
    }

    private fun descriptor() {
        out.check("$way: create, open rw") {
            val t0 = SystemClock.elapsedRealtimeNanos()
            place.with("one.bin") { h ->
                val ms = (SystemClock.elapsedRealtimeNanos() - t0) / 1_000_000
                h.write("ok".toByteArray(), 0)
                "works, $ms ms"
            }
        }
        out.check("$way: fstat") {
            place.with("kind.bin") { h ->
                val mode = Os.fstat(h.fd).st_mode
                when {
                    OsConstants.S_ISREG(mode) -> "a real file"
                    OsConstants.S_ISFIFO(mode) -> "a pipe"
                    else -> "mode " + Integer.toOctalString(mode)
                }
            }
        }
        out.check("$way: pwrite at random offsets, pread back") {
            place.with("random.bin") { h ->
                val piece = 20_001
                val order = (0 until 512).shuffled(Random(7))
                for (i in order) h.write(pattern(i.toLong(), piece), i.toLong() * piece)
                var bad = 0
                for (i in order.reversed()) if (!h.read(i.toLong() * piece, piece).contentEquals(pattern(i.toLong(), piece))) bad++
                if (bad > 0 || h.size != 512L * piece) throw No("$bad of 512 pieces wrong, length " + h.size)
                "works, 512 pieces right"
            }
        }
        out.check("$way: ftruncate up to 1 GB") {
            place.with("up.bin") { h ->
                val ms = time { Os.ftruncate(h.fd, GB) }
                if (h.size != GB) throw No("length " + h.size)
                "works, $ms ms, uses " + mb(h.used)
            }
        }
        out.check("$way: ftruncate down") {
            place.with("down.bin") { h ->
                h.write(ByteArray((8 * MB).toInt()) { 1 }, 0)
                Os.ftruncate(h.fd, MB)
                if (h.size != MB) throw No("length " + h.size)
                Os.fsync(h.fd)
                "works, uses " + mb(h.used)
            }
        }
        out.check("$way: fallocate 64 MB") {
            place.with("reserve.bin") { h ->
                val ms = time { h.fallocate(0, 0, 64 * MB) }
                "works, $ms ms, length " + mb(h.size) + ", uses " + mb(h.used)
            }
        }
        out.check("$way: sparse (4 KB written at 512 MB)") {
            place.with("sparse.bin") { h ->
                val ms = time { h.write(ByteArray(4096) { 1 }, 512 * MB) }
                Os.fsync(h.fd)
                val used = h.used
                (if (used < 16 * MB) "yes" else "NOT sparse") + ", uses " + mb(used) + ", $ms ms"
            }
        }
        out.check("$way: past 4 GB") {
            place.with("huge.bin") { h ->
                val at = listOf(4 * GB + 12_345, 5 * GB)
                val ms = time { for (o in at) h.write(pattern(o, MB.toInt()), o) }
                for (o in at) if (!h.read(o, MB.toInt()).contentEquals(pattern(o, MB.toInt()))) throw No("wrong bytes at $o")
                if (h.size != 5 * GB + MB) throw No("length " + h.size)
                "works, $ms ms, uses " + mb(h.used)
            }
        }
        out.check("$way: fsync after 8 MB") {
            place.with("sync.bin") { h ->
                h.write(noise(8 * MB), 0)
                "works, " + time { Os.fsync(h.fd) } + " ms"
            }
        }
        out.check("$way: PUNCH_HOLE, 32 of 64 MB") {
            place.with("punch.bin") { h ->
                val block = noise(MB)
                for (i in 0 until 64L) h.write(block, i * MB)
                Os.fsync(h.fd)
                Native.sync()
                val space = Space(place.path)
                val usedBefore = h.used
                val freeBefore = space.now()
                h.fallocate(3, 16 * MB, 32 * MB) // FALLOC_FL_PUNCH_HOLE or FALLOC_FL_KEEP_SIZE
                Os.fsync(h.fd)
                Native.sync()
                val hole = h.read(20 * MB, MB.toInt())
                if (hole.any { it != 0.toByte() }) throw No("the hole still has bytes in it")
                if (!h.read(15 * MB, MB.toInt()).contentEquals(block) || !h.read(48 * MB, MB.toInt()).contentEquals(block)) {
                    throw No("it damaged the bytes beside the hole")
                }
                "works, file " + mb(usedBefore) + " to " + mb(h.used) + ", free space grew " + mb(space.now() - freeBefore) +
                    ", length " + mb(h.size)
            }
        }
    }

    private fun speed() {
        out.check("$way: writing " + mb(big)) {
            place.with("speed.bin") { h ->
                val block = noise(MB)
                Native.sync()
                val t0 = SystemClock.elapsedRealtimeNanos()
                var at = 0L
                while (at < big) {
                    h.write(block, at)
                    at += MB
                }
                val t1 = SystemClock.elapsedRealtimeNanos()
                Os.fsync(h.fd)
                val t2 = SystemClock.elapsedRealtimeNanos()
                fun rate(ns: Long) = String.format(Locale.US, "%.0f", big.toDouble() / MB / (ns / 1e9))
                rate(t2 - t0) + " MB/s on disk (" + rate(t1 - t0) + " before fsync)"
            }
        }
    }

    /** First 300 different files, as in a big torrent, then the same ones again until something says no. */
    private fun many() {
        val limit = Native.raiseOpenFiles()
        val made = ArrayList<String>()
        val open = ArrayList<Handle>()
        val dir = File("/proc/self/fd")
        fun descriptors() = dir.list()?.size ?: -1
        try {
            out.check("$way: create 300 files") {
                val ms = time { for (i in 0 until 300) made.add(place.create("many-$i.bin")) }
                String.format(Locale.US, "works, %.1f ms each", ms / 300.0)
            }
            out.check("$way: open 300 files") {
                val before = descriptors()
                val each = LongArray(made.size)
                for ((i, at) in made.withIndex()) {
                    val t0 = SystemClock.elapsedRealtimeNanos()
                    open.add(place.open(at))
                    each[i] = SystemClock.elapsedRealtimeNanos() - t0
                }
                each.sort()
                if (each.isEmpty()) throw No("no files to open")
                String.format(
                    Locale.US, "works, middle %.1f ms, slowest %.1f ms, %.1f descriptors each",
                    each[each.size / 2] / 1e6, each.last() / 1e6, (descriptors() - before) / each.size.toDouble(),
                )
            }
            out.check("$way: how many open at once (stops at 5000)") {
                if (made.isEmpty()) throw No("no files to open")
                var why = "stopped by the probe"
                try {
                    while (open.size < 5000) open.add(place.open(made[open.size % made.size]))
                } catch (e: Throwable) {
                    why = errno(e)
                }
                val used = descriptors()
                val count = open.size
                val write = try {
                    open.last().write("ok".toByteArray(), 0)
                    "the last one still writes"
                } catch (e: Throwable) {
                    "the last one fails: " + errno(e)
                }
                "$count open ($why), $used descriptors of $limit, $write"
            }
        } finally {
            for (h in open) try { h.close() } catch (_: Exception) { }
        }
        out.check("$way: a new file after closing them all") {
            place.with("after-many.bin") { h ->
                h.write("ok".toByteArray(), 0)
                "works"
            }
        }
        for (at in made) place.delete(at)
    }

    /** Leaves a file open in this process, for [held] to use once the access is gone. */
    private fun hold() {
        out.check("access taken away: file opened before it") {
            val at = place.create("held-" + SystemClock.elapsedRealtime() + ".bin")
            val h = place.open(at)
            h.write(pattern(1, MB.toInt()), 0)
            Held.handle = h
            Held.at = at
            prefs.edit().putString("held", at).commit()
            "open, 1 MB written"
        }
    }

    private fun held() {
        out.fact("persisted folders", c.contentResolver.persistedUriPermissions.size.toString())
        val h = Held.handle
        out.check("access taken away: the open handle") {
            if (h == null) throw No("the app had been ended, so the handle is gone")
            h.write(pattern(2, MB.toInt()), MB)
            Os.fsync(h.fd)
            if (!h.read(0, MB.toInt()).contentEquals(pattern(1, MB.toInt()))) throw No("wrong bytes")
            Os.ftruncate(h.fd, 3 * MB)
            "still writes, reads, syncs and changes length"
        }
        val at = prefs.getString("held", null) ?: ""
        out.check("access taken away: open the same file again") {
            place.open(at).close()
            "still works"
        }
        out.check("access taken away: create a new file") {
            place.with("new-after.bin") { "still works" }
        }
        try { h?.close() } catch (_: Exception) { }
        Held.handle = null
    }

    /** What the app can do by itself when the Settings page can't be driven. */
    private fun release() {
        out.check("access released by the app") {
            val all = c.contentResolver.persistedUriPermissions
            for (p in all) {
                c.contentResolver.releasePersistableUriPermission(
                    p.uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
                )
            }
            "" + all.size + " folders"
        }
    }

    private fun die() {
        out.check("process killed: file before the kill") {
            val at = place.create("killed-" + SystemClock.elapsedRealtime() + ".bin")
            prefs.edit().putString("killed", at).commit()
            val h = place.open(at)
            for (i in 0 until 32L) {
                h.write(pattern(i, MB.toInt()), i * MB)
                if (i == 15L) Os.fsync(h.fd)
            }
            "32 MB written, 16 MB of it synced"
        }
        Process.killProcess(Process.myPid())
    }

    private fun reopen() {
        val at = prefs.getString("killed", null)
        out.check("process killed: open the file again and go on") {
            if (at == null) throw No("the file before the kill was never made")
            place.open(at).use { h ->
                val length = h.size
                var right = 0
                for (i in 0 until 32L) {
                    if (length >= (i + 1) * MB && h.read(i * MB, MB.toInt()).contentEquals(pattern(i, MB.toInt()))) right++
                }
                h.write(pattern(99, MB.toInt()), 32 * MB)
                Os.fsync(h.fd)
                if (!h.read(32 * MB, MB.toInt()).contentEquals(pattern(99, MB.toInt()))) throw No("new bytes read back wrong")
                "works, $right of 32 MB right, then 1 MB more written"
            }
        }
        if (at != null) place.delete(at)
    }

    /** Compares what "r" and "rw" give for a video that was written through a handle. */
    private fun video() {
        val asset = arg("asset")
        val original = try {
            c.assets.open(asset).use { it.readBytes() }
        } catch (e: IOException) {
            out.put("video $asset", "not measured: the file isn't in the app")
            return
        }
        val label = "$asset" + arg("label")
        val name = "clip-" + SystemClock.elapsedRealtime() + ".mp4"
        var at = ""
        out.check("$label: written through rw") {
            at = place.create(name, "video/mp4")
            place.open(at).use { it.write(original, 0) }
            "works, " + original.size + " bytes"
        }
        if (at.isEmpty()) return
        val path = File(place.path, File(Uri.parse(at).lastPathSegment ?: name).name).absolutePath
        // MediaProvider only knows it is HEVC after the scan, so asking earlier would prove nothing.
        out.check("$label: in the media library") { scanNow(path) ?: throw No("no row after the scan") }
        fun same(bytes: ByteArray): String =
            if (bytes.contentEquals(original)) "the same bytes"
            else "DIFFERENT: " + bytes.size + " bytes, written " + original.size + ", sha " + sha(bytes).take(8) + " against " + sha(original).take(8)
        out.check("$label: read through rw") { place.open(at, "rw").use { same(all(it.fd)) } }
        out.check("$label: read through r") { place.open(at, "r").use { same(all(it.fd)) + ", fstat length " + it.size } }
        out.check("$label: read by path") { openAt(c, path, "r").use { same(all(it.fd)) } }
        if (Build.VERSION.SDK_INT >= 31) {
            // Asks for the converted file on purpose: if this gives the same bytes too, the emulator never converts and
            // the rows above prove nothing.
            out.check("$label: control, conversion asked for") {
                val media = MediaStore.getMediaUri(c, Uri.parse(at)) ?: throw No("no media address")
                val able = ApplicationMediaCapabilities.Builder().addUnsupportedVideoMimeType("video/hevc").build()
                val options = Bundle().apply { putParcelable(MediaStore.EXTRA_MEDIA_CAPABILITIES, able) }
                val f = c.contentResolver.openTypedAssetFileDescriptor(media, "video/*", options) ?: throw No("nothing opened")
                f.use { same(all(it.fileDescriptor)) }
            }
        }
        place.delete(at)
    }

    /** Renames an ordinary file from one folder into another, by path. "path" is the target, "from" the source. */
    private fun rename() {
        val label = arg("label")
        val source = Place(c, prefs, "", arg("from"), "", true).path
        val target = place.path
        fun small(type: String, body: (File, File) -> Unit): String {
            val from = File(source, "mv-" + SystemClock.elapsedRealtimeNanos() + "." + type)
            val to = File(target, from.name)
            from.writeText("ok")
            try {
                body(from, to)
                if (from.exists() || !to.exists()) throw No("said yes, but the file did not move")
                RandomAccessFile(to, "rw").use { it.write(1) }
                return "works, and the app can still write to it"
            } finally {
                from.delete()
                to.delete()
            }
        }
        out.check("rename $label: small .bin, File.renameTo") {
            small("bin") { from, to -> if (!from.renameTo(to)) throw No("renameTo gave false") }
        }
        out.check("rename $label: small .bin, Os.rename") {
            small("bin") { from, to -> Os.rename(from.path, to.path) }
        }
        out.check("rename $label: small .mp4, Os.rename") {
            small("mp4") { from, to -> Os.rename(from.path, to.path) }
        }
        out.check("rename $label: " + mb(big) + ", Os.rename") {
            val from = File(source, "big.bin")
            ensureBig(from)
            val to = File(target, "big-moved.bin")
            var ms = 0L
            val (_, free) = Space(source).watch { ms = time { Os.rename(from.path, to.path) } }
            val size = to.length()
            val row = if (waitRow(to.path, 5) != null) "in" else "not in"
            // Back again, so the next folder can use the same file.
            val back = try {
                Os.rename(to.path, from.path)
                "and back"
            } catch (e: Exception) {
                to.delete()
                "back: " + errno(e)
            }
            if (size != big) throw No("length $size after the move")
            "works, $ms ms, $free, $row the media library, $back"
        }
    }

    /** moveDocument between two folders the person granted. */
    private fun move() {
        val from = Place(c, prefs, arg("fromKey"), arg("from"), arg("fromDoc"), false)
        out.check("moveDocument " + arg("label") + ", " + mb(big)) {
            val at = from.create("move-" + SystemClock.elapsedRealtime() + ".bin")
            var moved: Uri? = null
            try {
                from.open(at).use { fill(it) }
                var ms = 0L
                var there = ""
                val (_, free) = Space(from.path).watch {
                    val (uri, target) = Space(place.path).watch {
                        val t0 = SystemClock.elapsedRealtime()
                        val u = DocumentsContract.moveDocument(c.contentResolver, Uri.parse(at), from.parent(), place.parent())
                        ms = SystemClock.elapsedRealtime() - t0
                        u
                    }
                    moved = uri
                    there = target
                }
                val name = File((moved ?: throw No("moveDocument gave nothing")).lastPathSegment ?: "").name
                // The address it gives back belongs to the first folder's grant, so open it through the second one.
                val length = place.open(place.child(name).toString()).use { it.size }
                if (length != big) throw No("length $length after the move")
                "works, $ms ms, source: $free; target: $there"
            } finally {
                from.delete(at)
                moved?.let { place.delete(place.child(File(it.lastPathSegment ?: "").name).toString()) }
            }
        }
    }

    /** Whether a file written by path turns up in the media library. */
    private fun scan() {
        for (type in listOf("mp4", "mp3", "bin")) {
            val f = File(place.path, "seen-" + SystemClock.elapsedRealtime() + "." + type)
            out.check("media library: a .$type written by path") {
                val bytes = if (type == "bin") noise(MB) else c.assets.open(if (type == "mp4") "h264.mp4" else "tone.mp3").use { it.readBytes() }
                f.writeBytes(bytes)
                val t0 = SystemClock.elapsedRealtime()
                val alone = waitRow(f.path, 15)
                val waited = SystemClock.elapsedRealtime() - t0
                if (alone != null) {
                    "seen by itself after $waited ms ($alone); after a scan: " + (scanNow(f.path) ?: "gone")
                } else {
                    val row = scanNow(f.path) ?: throw No("not seen, not even after a scan")
                    "not seen by itself in 15 s; after a scan: $row"
                }
            }
            f.delete()
        }
    }

    /** Writes without end, so the host can take the access away in the middle. The count tells when it stopped. */
    private fun writer() {
        out.check("all files access taken away: writing before it") {
            val f = File(place.path, "writer.bin")
            val h = openAt(c, f.path, "rw")
            val count = RandomAccessFile(File(c.filesDir, "count"), "rw")
            Held.writerError = null
            Held.writing = true
            Thread {
                var i = 0L
                try {
                    while (true) {
                        h.write(pattern(i, MB.toInt()), (i % 256) * MB)
                        i++
                        count.seek(0)
                        count.write(String.format(Locale.US, "%010d", i).toByteArray())
                        SystemClock.sleep(100)
                    }
                } catch (e: Throwable) {
                    Held.writerError = errno(e)
                }
            }.start()
            SystemClock.sleep(1500)
            Held.writerError?.let { throw No(it) }
            "writes 1 MB every 0.1 s"
        }
    }

    private fun afterWriter() {
        out.fact("all files access", if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager().toString() else "does not exist")
        out.put("all files access taken away: the write itself", when {
            !Held.writing -> "ended with the app"
            else -> Held.writerError?.let { "failed: $it" } ?: "no error seen by the app"
        })
        val f = File(place.path, "writer.bin")
        out.check("all files access taken away: the file afterwards") {
            if (!f.exists()) throw No("not visible")
            "there, " + mb(f.length())
        }
        out.check("all files access taken away: read it again") {
            openAt(c, f.path, "r").use { it.read(0, 4096) }
            "still works"
        }
        out.check("all files access taken away: write to it again") {
            openAt(c, f.path, "rw").use { it.write(ByteArray(4096), 0) }
            "still works"
        }
        out.check("all files access taken away: a new file") {
            val n = File(place.path, "new-after.bin")
            n.writeText("ok")
            n.delete()
            "still works"
        }
        f.delete()
    }

    private fun waitRow(path: String, seconds: Int): String? {
        val end = SystemClock.elapsedRealtime() + seconds * 1000L
        while (true) {
            row(path)?.let { return it }
            if (SystemClock.elapsedRealtime() > end) return null
            SystemClock.sleep(250)
        }
    }

    private fun row(path: String): String? {
        val query = c.contentResolver.query(
            MediaStore.Files.getContentUri("external"), arrayOf("media_type", "_size"), "_data=?", arrayOf(path), null,
        ) ?: throw No("the media library gave no answer")
        return query.use { q ->
            if (!q.moveToFirst()) return null
            val kind = when (q.getInt(0)) {
                1 -> "as a picture"
                2 -> "as audio"
                3 -> "as a video"
                else -> "as a plain file"
            }
            kind + ", " + q.getLong(1) + " bytes"
        }
    }

    private fun scanNow(path: String): String? {
        val latch = CountDownLatch(1)
        MediaScannerConnection.scanFile(c, arrayOf(path), null) { _, _ -> latch.countDown() }
        latch.await(20, TimeUnit.SECONDS)
        return waitRow(path, 3)
    }

    private fun ensureBig(f: File) {
        if (f.length() == big) return
        openAt(c, f.path, "rw").use { fill(it) }
    }

    private fun fill(h: Handle) {
        val block = noise(MB)
        var at = 0L
        while (at < big) {
            h.write(block, at)
            at += MB
        }
        Os.fsync(h.fd)
    }

    private fun time(body: () -> Unit): Long {
        val t0 = SystemClock.elapsedRealtime()
        body()
        return SystemClock.elapsedRealtime() - t0
    }

    private fun pattern(seed: Long, size: Int): ByteArray = ByteArray(size).also { Random(seed).nextBytes(it) }

    /** Bytes that no file system can store in less room. */
    private fun noise(size: Long): ByteArray = pattern(SystemClock.elapsedRealtimeNanos(), size.toInt())

    private fun all(fd: FileDescriptor): ByteArray {
        val bytes = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(65536)
        while (true) {
            val n = Os.read(fd, buffer, 0, buffer.size)
            if (n <= 0) return bytes.toByteArray()
            bytes.write(buffer, 0, n)
        }
    }

    private fun sha(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { String.format(Locale.US, "%02x", it) }
}
