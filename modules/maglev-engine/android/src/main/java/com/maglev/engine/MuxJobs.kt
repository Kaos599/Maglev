package com.maglev.engine

import com.maglev.engine.storage.M4aRoute
import com.maglev.engine.storage.StreamMuxer
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/**
 * How the extracted sound is converted (`audio_convert` in the download's snapshot). [format] is `mp3` (decoded and
 * encoded again), `opus` (the Opus packets rewrapped into an Ogg Opus file as they are) or `m4a` (the AAC sound kept
 * and tagged). [kbps] is for MP3 only: 0 means variable bit rate, otherwise a constant one; it is 0 for the others.
 * [coverPath] is a picture file in app storage, empty for none. [album], [track] (the song's place on its album or in its
 * playlist, 0 for none) and [trackTotal] (that list's size, 0 when unknown) go into every format's tags. [asIs] is M4A's:
 * it says the downloaded file is the sound itself, so it is kept as it came when the tags can't be written.
 */
internal data class AudioConvert(
    val format: String,
    val kbps: Int,
    val title: String,
    val artist: String,
    val coverPath: String,
    val album: String = "",
    val track: Int = 0,
    val asIs: Boolean = false,
    val trackTotal: Int = 0,
) {
    companion object {
        /** Reads the snapshot's `audio_convert` map. Null when the download keeps the site's sound as it is. */
        fun from(raw: Any?): AudioConvert? {
            val m = raw as? Map<*, *> ?: return null
            val format = m["format"] as? String
            if (format != "mp3" && format != "opus" && format != "m4a") return null
            return AudioConvert(
                format = format,
                kbps = (m["kbps"] as? Number)?.toInt() ?: 0,
                title = m["title"] as? String ?: "",
                artist = m["artist"] as? String ?: "",
                coverPath = m["cover_path"] as? String ?: "",
                album = m["album"] as? String ?: "",
                track = (m["track"] as? Number)?.toInt() ?: 0,
                asIs = m["as_is"] == true,
                trackTotal = (m["track_total"] as? Number)?.toInt() ?: 0,
            )
        }
    }
}

/**
 * One download that waits for its video+audio parts to be joined, its audio track extracted, or (with [remux]) its one
 * downloaded MPEG-TS stream rewrapped into an mp4. A failed rewrap is not an error: Rust keeps the `.ts`.
 *
 * The result goes to [output], a name only this download has. Rust gives it its own name, or the next free one: a join takes
 * minutes, and another file can come to the video's name meanwhile. [note] is an empty file that says that [output] is
 * Maglev's. It is there before the join starts, so a process that starts over knows its own result by it.
 */
internal data class MuxJob(
    val id: String,
    val folder: String,
    val name: String,
    val extractAudio: Boolean = false,
    val convert: AudioConvert? = null,
    val remux: Boolean = false,
) {
    val video: File get() = File(folder, "$name.video.part")
    val audio: File get() = File(folder, "$name.audio.part")
    val source: File get() = File(folder, "$name.part")
    val output: File get() = File(folder, ".maglev-joined-$id")
    val note: File get() = File(folder, ".maglev-joined-$id.note")
}

/**
 * Which waiting downloads still need a join started. A download is handed out once per wait: the id is remembered
 * until the download leaves `verifying` (the join finished, failed, or was removed) or [release] is called.
 * Pure: no Android, no I/O. Guarded by itself; callers may use it from several threads.
 */
internal class MuxTracker {
    private val started = HashSet<String>()

    /** The downloads in [downloads] that are waiting for a join and have not been handed out yet. */
    fun claim(downloads: List<Map<String, Any?>>): List<MuxJob> {
        val jobs = ArrayList<MuxJob>()
        synchronized(started) {
            val waiting = HashSet<String>()
            for (d in downloads) {
                val id = d["id"] as? String ?: continue
                if (d["state"] == "verifying" && d["mux_needed"] == true) {
                    waiting.add(id)
                    if (started.add(id)) {
                        val folder = d["folder"] as? String
                        val name = d["name"] as? String
                        val extractAudio = d["extract_audio"] == true
                        val convert = AudioConvert.from(d["audio_convert"])
                        val remux = !extractAudio && d["remux_to_mp4"] == true
                        if (folder != null && name != null) jobs.add(MuxJob(id, folder, name, extractAudio, convert, remux))
                    }
                }
            }
            started.retainAll(waiting)
        }
        return jobs
    }

    /**
     * True while [id] is still waiting for its join or conversion. The poll drops an id when its download is removed or
     * leaves `verifying`, so a long conversion reads this to learn that nobody wants its result any more.
     */
    fun isWaiting(id: String): Boolean = synchronized(started) { id in started }

    /** Lets the next poll hand [id] out again (Rust could not be told, so the join must be reported again). */
    fun release(id: String) {
        synchronized(started) { started.remove(id) }
    }
}

/** A join that wasn't tried. The engine keeps what was downloaded for Try again, a stream's too: no `.ts` is made of it. */
internal class JoinNotTried(message: String) : StreamMuxer.MuxException(message)

/**
 * What outlives the app about its joins. [running]: started and not ended. [crashes]: per join that was running when
 * Maglev crashed, how many crashes were its own; 0 when others ran beside it, so no one can tell whose it was.
 */
internal data class JoinMarks(val running: Set<String> = emptySet(), val crashes: Map<String, Int> = emptyMap())

/**
 * Stops a join that closes Maglev from doing it at every start (`specs/stream-join/JoinTries.tla`). Android restarts
 * Maglev by itself after it closed in the background, and the waiting joins start again: when one of them is what closed
 * it, the app closes forever.
 *
 * A join is marked on disk before it starts and unmarked when it ends, well or badly. The first call of a process looks at
 * the marks the last one left. When Maglev [crashed] with one join running, that crash was the join's; with several, they
 * are all suspects and none is counted. While there is a suspect joins run one at a time, so the next crash has one cause.
 * After [MAX] of its own a join is refused with [GAVE_UP], and Try again starts over. A phone that restarted, or Android
 * taking the memory, is nobody's fault and counts for nothing.
 *
 * [load] answers null while the app isn't up yet. [save] answers whether it is on disk.
 */
internal class JoinTries(
    private val load: () -> JoinMarks?,
    private val save: (JoinMarks) -> Boolean,
    private val crashed: () -> Boolean,
) {
    private val lock = ReentrantLock()
    private val ended = lock.newCondition()
    private var marks: JoinMarks? = null

    /** Rewraps that ran out of memory since Maglev started. */
    private val withoutMemory = HashSet<String>()

    private fun marks(): JoinMarks {
        marks?.let { return it }
        val left = load() ?: return JoinMarks()
        val now = when {
            left.running.isEmpty() -> left
            !crashed() -> JoinMarks(crashes = left.crashes)
            else -> {
                val own = if (left.running.size == 1) 1 else 0
                JoinMarks(crashes = left.crashes + left.running.associateWith { (left.crashes[it] ?: 0) + own })
            }
        }
        // Not saved now is no loss: the same marks give the same answer at the next start, and begin() saves again.
        if (now != left) save(now)
        marks = now
        return now
    }

    /**
     * Marks [id] as running; call it right before the work. Waits while a suspect needs joins to run one at a time, until
     * [stillWanted] is false. Throws [JoinNotTried] when this join crashed Maglev too often, or when the mark can't be
     * saved: unmarked, a join that closes Maglev would do it at every start.
     */
    fun begin(id: String, stillWanted: () -> Boolean = { true }): Unit = lock.withLock {
        while (true) {
            val m = marks()
            if ((m.crashes[id] ?: 0) >= MAX) throw JoinNotTried(GAVE_UP)
            if (m.crashes.isEmpty() || m.running.isEmpty()) break
            if (!stillWanted()) throw JoinNotTried(NOT_WANTED)
            ended.await(500, TimeUnit.MILLISECONDS)
        }
        val before = marks()
        val after = before.copy(running = before.running + id)
        if (!save(after)) {
            // Take back what may be half saved; when that fails too, the next start may count one crash too many at worst.
            save(before)
            throw JoinNotTried(NOT_SAVED)
        }
        marks = after
    }

    /** The try ended, you tapped Try again, or the download is gone. */
    fun end(id: String): Unit = lock.withLock {
        val m = marks()
        if (id in m.running || id in m.crashes) {
            val after = JoinMarks(m.running - id, m.crashes - id)
            marks = after
            // A mark left on disk by a failed save goes with the next save that works.
            save(after)
            ended.signalAll()
        }
    }

    /** True the first time [id] runs out of memory, until Maglev starts again. Try again doesn't change it. */
    fun firstWithoutMemory(id: String): Boolean = lock.withLock { withoutMemory.add(id) }

    /** Forgets suspects that no longer wait for a join, so a download that went another way never holds up the others. */
    fun keepOnly(waiting: Set<String>): Unit = lock.withLock {
        val m = marks()
        val after = JoinMarks(m.running, m.crashes.filterKeys { it in waiting })
        if (after != m) {
            marks = after
            save(after)
            ended.signalAll()
        }
    }

    companion object {
        const val MAX = 3
        const val GAVE_UP = "Maglev closed $MAX times while finishing this file. What was downloaded is kept. Try again."
        const val NOT_SAVED = "Couldn't write to the phone's storage. What was downloaded is kept. Free up some space, then try again."

        /** Never seen: the download is gone, and the engine refuses the report. */
        private const val NOT_WANTED = "This download was removed"
    }
}

/** What [MuxRunner.run] did. */
internal enum class MuxOutcome {
    /** The join is in place (done now, or found done) and Rust was told. */
    JOINED,

    /** The join failed and Rust was told (`MUX_FAILED`, Retry joins again; a failed rewrap finishes as the `.ts`). */
    FAILED_REPORTED,

    /** Rust could not be told. Nothing is left behind except the parts; the next poll tries again. */
    NOT_REPORTED,
}

internal object MuxRunner {
    /**
     * Joins one download's parts, then reports the result through [finish] (`nativeFinishMux`: id, ok, message; it
     * returns true when Rust accepted the report). [mux] is [StreamMuxer.mux] in production. Blocking.
     *
     * - A part that is missing fails at once with a plain message, without starting the muxer.
     * - An output that already exists beside its note means an earlier run finished the join (the muxer renames its temp
     *   file only when it has stopped cleanly) and the app died before Rust was told. The output is reported as joined
     *   instead of joining again. An empty file is not a join: it is removed and the join runs again. Without the note the
     *   file isn't ours, so it is neither taken nor removed.
     * - If Rust cannot be told, a file this run created is removed so no orphan stays behind. When [convert] answered
     *   true it moved the downloaded part itself into place (an M4A kept as it came, with no room for a copy), so the
     *   output holds the only bytes: it is moved back to the part instead, so the next poll starts over from the
     *   download, and kept when even that fails. When the download was removed meanwhile ([stillWanted] false) the moved
     *   output is deleted instead, since nobody owns the part any more.
     * - Every try is marked in [tries] before it touches a file. A conversion waits in line first, so [convert] marks its
     *   own when its turn comes. A try that is refused there goes to [notTried] (`nativeStopMux`) instead of [finish], so
     *   a rewrap keeps its download for Retry and doesn't become a `.ts` over something that may pass. Neither does one that
     *   runs out of memory, the first time: when it happens again the stream is what needs that much, and the `.ts` is kept.
     */
    fun run(
        job: MuxJob,
        mux: (File, File, File) -> Unit,
        finish: (id: String, ok: Boolean, message: String) -> Boolean,
        extract: (File, File) -> Unit = { _, _ -> throw StreamMuxer.MuxException("Audio extraction isn't configured") },
        convert: (File, File, AudioConvert) -> Boolean = { _, _, _ -> throw StreamMuxer.MuxException("Audio conversion isn't configured") },
        remux: (File, File) -> Unit = { _, _ -> throw StreamMuxer.MuxException("The MP4 rewrap isn't configured") },
        stillWanted: () -> Boolean = { true },
        tries: JoinTries? = null,
        notTried: (id: String, message: String) -> Boolean = { id, message -> finish(id, false, message) },
    ): MuxOutcome {
        val out = job.output
        val noted = job.note.isFile
        // Right before the work, so that whatever comes to [out] from here on is ours.
        fun claim() {
            if (out.exists()) {
                if (!noted) throw JoinNotTried(M4aRoute.NAME_TAKEN)
                out.delete()
            }
            if (noted) return
            try {
                job.note.createNewFile()
                RandomAccessFile(job.note, "rw").use { it.fd.sync() }
            } catch (_: Exception) {
                throw JoinNotTried(JoinTries.NOT_SAVED)
            }
        }
        var ok = false
        var message: String? = null
        var createdNow = false
        var moved = false
        var refused = false
        var later = false
        try {
            if (noted && out.isFile && out.length() > 0) {
                ok = true
            } else if (job.remux) {
                if (!job.source.isFile) {
                    message = "A downloaded part is missing"
                } else {
                    tries?.begin(job.id, stillWanted)
                    claim()
                    remux(job.source, out)
                    ok = true
                    createdNow = true
                }
            } else if (job.extractAudio) {
                if (!job.source.isFile) {
                    message = "A downloaded part is missing"
                } else {
                    if (job.convert != null) {
                        claim()
                        moved = convert(job.source, out, job.convert)
                    } else {
                        tries?.begin(job.id, stillWanted)
                        claim()
                        extract(job.source, out)
                    }
                    ok = true
                    createdNow = true
                }
            } else if (!job.video.isFile || !job.audio.isFile) {
                message = "A downloaded part is missing"
            } else {
                tries?.begin(job.id, stillWanted)
                claim()
                mux(job.video, job.audio, out)
                ok = true
                createdNow = true
            }
        } catch (e: StreamMuxer.MuxException) {
            message = e.message
            refused = e is JoinNotTried
            later = job.remux && e is StreamMuxer.NoMemory && tries?.firstWithoutMemory(job.id) == true
        } catch (_: Throwable) {
            // Anything the platform threw: plain words for the person, the detail was logged where it happened.
            message = when (job.convert?.format) {
                "mp3" -> com.maglev.engine.storage.Mp3Route.FAILED
                "opus" -> com.maglev.engine.storage.OpusRoute.FAILED
                else -> StreamMuxer.failedMessage(job.extractAudio)
            }
        }
        val told = if (refused || later) notTried(job.id, message ?: "") else finish(job.id, ok, message ?: "")
        // A refusal the engine didn't take is refused again at the next poll, so its count stays.
        if (told || !refused) tries?.end(job.id)
        // The note goes with the result. After a failure there is none, and a file at its name is somebody else's.
        fun dropNote() { if (!ok || !out.exists()) job.note.delete() }
        if (told) {
            dropNote()
            return if (ok) MuxOutcome.JOINED else MuxOutcome.FAILED_REPORTED
        }
        if (ok && createdNow) {
            try {
                // A rename is one step, so after a process death mid-move the bytes are under one name or the other.
                // Only while the download still waits: once it was removed Rust deleted its part, and a part renamed back
                // would be an orphan nobody owns.
                if (moved && stillWanted()) {
                    if (!out.renameTo(job.source)) return MuxOutcome.NOT_REPORTED
                } else {
                    out.delete()
                }
            } catch (_: Throwable) {
                // nothing more to do; the next poll joins again over it
            }
        }
        dropNote()
        return MuxOutcome.NOT_REPORTED
    }
}
