package com.maglev.engine.storage

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.os.StatFs
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.MediaFormatUtil
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.common.util.TimestampAdjuster
import androidx.media3.container.NalUnitUtil
import androidx.media3.datasource.FileDataSource
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.ExtractorsFactory
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.metadata.id3.Id3Decoder
import androidx.media3.extractor.metadata.id3.PrivFrame
import androidx.media3.extractor.mp4.FragmentedMp4Extractor
import androidx.media3.extractor.mp4.Track
import androidx.media3.extractor.text.DefaultSubtitleParserFactory
import androidx.media3.extractor.ts.AdtsExtractor
import androidx.media3.extractor.ts.AdtsReader
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import androidx.media3.extractor.ts.ElementaryStreamReader
import androidx.media3.extractor.ts.PesReader
import androidx.media3.extractor.ts.TsExtractor
import androidx.media3.extractor.ts.TsPayloadReader
import androidx.media3.inspector.MediaExtractorCompat
import androidx.media3.muxer.BufferInfo
import androidx.media3.muxer.SeekableMuxerOutput
import com.google.common.primitives.ImmutableLongArray
import java.io.EOFException
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.nio.ByteBuffer
import kotlin.math.abs

/**
 * Joins the video part and the audio part of a saved HLS or DASH stream into one mp4, without re-encoding. The parts
 * are MPEG-TS, MP4 or WebM files that Rust wrote by concatenating segments or downloaded whole; Media3's extractors read
 * both and [Mp4FileWriter] writes the result: the file Media3's `Mp4Muxer` would write, in memory that doesn't grow with
 * the length of the video. The platform muxer wrote only H.264 and HEVC (AV1 from Android 14) into an mp4 and refused
 * VP9 and Opus outright; see [canJoin] for what is accepted now. Blocking: call it on an IO thread.
 *
 * The file under the real name only ever appears whole: the muxer writes to `<output>.mux.tmp` next to it, and a
 * rename in the same folder puts it in place once it is complete. Temp files are deleted on any failure. Nothing
 * here logs a path or a link.
 *
 * Why there are two routes: a join is written in many pieces, about one a second of video for each track. In a shared
 * folder such as Download/Maglev every one of those writes goes through Android's shared-storage layer, which made a
 * 35 MB join take over a minute. So when the save folder is shared storage and there is room, the join is written in the
 * app's own storage first and then copied over in large sequential writes, which that layer handles quickly.
 */
object StreamMuxer {
    /** A failure with a message that is safe to hand to Rust (no paths, no links). */
    open class MuxException(message: String) : Exception(message)

    /** Memory ran out, or a very long plain MP4 would take too much of it ([Mp4IndexMemory]). Another try can work. */
    class NoMemory : MuxException(NO_MEMORY)

    /**
     * A last step on a finished join before it takes the real name: writes [to] from the join [from], whole and synced to
     * disk, and returns true; or returns false and leaves no [to], and the join is kept as it is. Must never throw.
     * VideoEmbed's step puts a video's tags, chapters and subtitles in.
     */
    fun interface Finisher {
        fun write(from: File, to: File): Boolean
    }

    /** How one join went, for the timing log. Sizes and times only. */
    data class JoinReport(val route: String, val reason: String, val muxMs: Long, val copyMs: Long, val bytes: Long)

    private const val TAG = "StreamMuxer"
    private const val MIN_SAMPLE_BUFFER = 4 * 1024 * 1024
    private const val COPY_BUFFER = 1024 * 1024
    private const val WORK_DIR = "join"

    /** Room kept free on top of the joined file: the mp4 index and anything else writing at the same time. */
    internal const val SPACE_MARGIN = 32L * 1024 * 1024

    /** A join through app storage holds the file twice, so it is taken only with a fifth of the file to spare each time. */
    private const val MUX_SLACK_DIVISOR = 5L

    /** A part may end this much short of the length its own header declares before the join counts it as cut off. */
    internal const val TRUNCATION_SLACK_US = 2_000_000L

    private const val MIME_H264 = "video/avc"
    private const val MIME_H265 = "video/hevc"
    private const val MIME_VP9 = "video/x-vnd.on2.vp9"
    private const val MIME_AV1 = "video/av01"
    private const val MIME_AAC = "audio/mp4a-latm"
    private const val MIME_OPUS = "audio/opus"

    /** Shown when the parts are fine but this pair of formats can't go into one mp4. Plain words, no codec names. */
    const val CANT_JOIN = "This video and sound can't be joined into one file."
    private const val JOIN_FAILED = "Couldn't join the video and audio. Try again."
    private const val EXTRACT_FAILED = "Couldn't take the sound from this video. Try again."
    private const val STORAGE_FULL = "Not enough space. Free up some storage, then try again."

    /**
     * Says only what helps: other apps have memory of their own, so closing them frees none for Maglev, and a lower quality
     * mostly has as many pictures. What Maglev itself does at the same time is what counts.
     */
    internal const val NO_MEMORY =
        "This file needs more memory than Maglev has free. What was downloaded is kept. Trying again when no other download is finishing can help."
    private const val NO_SOUND = "This video has no sound track"
    private const val AUDIO_UNSUPPORTED = "This video's sound format isn't supported for audio only"

    /**
     * Opus inside an mp4 is off. Media3 1.11 writes the Opus setup box (`dOps`) with the wrong byte order, so the file
     * would not play; the fix is in 1.12. Flip this when the dependency moves to a 1.12 release. Opus in an mp4 also
     * plays only from Android 10, so a picker should still prefer AAC whenever a site offers it.
     */
    internal const val OPUS_IN_MP4 = false

    private val JOINABLE_VIDEO = setOf(MIME_H264, MIME_H265, MIME_VP9, MIME_AV1)

    private fun joinableAudio(): Set<String> = if (OPUS_IN_MP4) setOf(MIME_AAC, MIME_OPUS) else setOf(MIME_AAC)

    /**
     * Whether Maglev can put a video track and an audio track, given as Android MIME types, into one mp4. This is
     * what `Mp4Muxer` accepts (H.264, H.265, VP9 and AV1 video; AAC audio), narrowed to what Maglev ships: no
     * Dolby Vision, no VP8/H.263/MPEG-4 video and no Vorbis/AMR audio, which no site offers and nobody tested. A
     * pair this refuses fails fast with [CANT_JOIN], so a picker should not offer it.
     */
    fun canJoin(videoMime: String?, audioMime: String?): Boolean =
        videoMime?.lowercase() in JOINABLE_VIDEO && audioMime?.lowercase() in joinableAudio()

    /**
     * Whether a single MPEG-TS stream can be rewrapped into an mp4: H.264 or H.265 picture, and AAC sound or none. That
     * is what every gallery, chat app and TV plays from an mp4. Anything else keeps the `.ts` it downloaded as, which
     * the players that can decode it already open.
     */
    fun canRewrap(videoMime: String?, audioMime: String?): Boolean =
        videoMime?.lowercase() in REWRAP_VIDEO && (audioMime == null || audioMime.lowercase() == MIME_AAC)

    private val REWRAP_VIDEO = setOf(MIME_H264, MIME_H265)

    /** A frame reordered for decoding steps back by a fraction of a second; a clock restart at an ad break does more. */
    internal const val MAX_STEP_BACK_US = 1_000_000L

    /** No stream has this long a gap between two frames of one track; an ad break cut out of the stream can. */
    internal const val MAX_STEP_AHEAD_US = 10_000_000L

    /**
     * True when a track's next sample time [t] breaks from the latest time seen so far, [maxUs] (`Long.MIN_VALUE`
     * before the first sample): the clock went backwards or leapt ahead, as at an `#EXT-X-DISCONTINUITY` where an ad
     * is spliced in. An mp4 track has one clock, so a stream written like that would play out of order or freeze. MPEG-TS
     * goes through [StreamClock], which puts such a stream back in line; any other single stream stays as it came.
     */
    internal fun timeJumps(maxUs: Long, t: Long, rewrap: Boolean = true): Boolean {
        if (t == C.TIME_UNSET || t == Long.MIN_VALUE) return true
        if (maxUs == Long.MIN_VALUE) return false
        // A negative distance means the two extremes of the clock overflowed on subtraction.
        if (t < maxUs) return maxUs - t !in 0L..MAX_STEP_BACK_US
        val step = t - maxUs
        return step < 0 || (rewrap && step > MAX_STEP_AHEAD_US)
    }

    /** Reject clock resets on every route and large forward jumps during rewrap. */
    internal fun sampleOffset(base: Long, maxUs: Long, t: Long, failure: String = CANT_JOIN, rewrap: Boolean = false): Long {
        if (timeJumps(maxUs, t, rewrap) || base == C.TIME_UNSET || base == Long.MIN_VALUE) throw MuxException(failure)
        if (t <= base) return 0L
        val offset = t - base
        if (offset < 0) throw MuxException(failure)
        return offset
    }

    /** Mp4FileWriter skips empty samples and video before its first key frame. Neither can prove a track was saved. */
    internal fun keepSample(size: Int, source: Source, videoSamples: Long, key: Boolean): Boolean =
        size > 0 && (source == Source.AUDIO || videoSamples > 0 || key)

    /**
     * True for a piece of sound at [atUs] that overlaps what was written up to the piece at [endUs] (`Long.MIN_VALUE` before the
     * first): two stretches that run into each other where they were put together. An mp4 can't play two pieces at once, so the
     * second is left out. More than a second back isn't an overlap.
     */
    internal fun playedAlready(endUs: Long, atUs: Long): Boolean = atUs <= endUs && atUs >= endUs - MAX_STEP_BACK_US

    /** Whether a track's sound can be copied out into an `.m4a`. */
    fun canExtractAudio(audioMime: String?): Boolean = audioMime?.lowercase() in joinableAudio()

    /**
     * The Android MIME type for a codec name as yt-dlp reports it (`vcodec` / `acodec`: `avc1.640028`, `vp09.00.40.08`,
     * `av01.0.08M.08`, `hvc1.1.6.L93`, `mp4a.40.2`, `opus`), or null when it isn't one Maglev knows. Lets a picker ask
     * [canJoinCodecs] without knowing MIME types.
     */
    fun mimeForCodec(codec: String?): String? {
        val c = codec?.trim()?.lowercase() ?: return null
        return when {
            c.startsWith("avc1") || c.startsWith("avc3") || c == "h264" -> MIME_H264
            c.startsWith("hvc1") || c.startsWith("hev1") || c == "h265" || c == "hevc" -> MIME_H265
            c.startsWith("vp09") || c == "vp9" -> MIME_VP9
            c.startsWith("av01") || c == "av1" -> MIME_AV1
            c.startsWith("mp4a.40.") || c == "mp4a" || c == "aac" -> MIME_AAC
            c == "opus" -> MIME_OPUS
            else -> null
        }
    }

    /** [canJoin] for yt-dlp codec names. */
    fun canJoinCodecs(vcodec: String?, acodec: String?): Boolean =
        canJoin(mimeForCodec(vcodec), mimeForCodec(acodec)) && vp9ProfileIsPlain(vcodec)

    /**
     * False for a VP9 codec name whose profile isn't 0 (`vp09.01` 4:4:4, `vp09.02` 10-bit HDR, `vp09.03`). This is the
     * rule for the SDR list the Quick card uses; the Download options screen lists HDR VP9 (profile 2) as its own
     * rows and the join takes it ([vp9Joinable]), so a wrong box can't slip in for any other profile.
     */
    internal fun vp9ProfileIsPlain(codec: String?): Boolean {
        val c = codec?.trim()?.lowercase() ?: return true
        if (!c.startsWith("vp09.")) return true
        val profile = c.removePrefix("vp09.").substringBefore('.').toIntOrNull() ?: return false
        return profile == 0
    }

    /** The message for a join or an extraction that failed on something the platform reported. */
    internal fun failedMessage(extractAudio: Boolean): String = if (extractAudio) EXTRACT_FAILED else JOIN_FAILED

    /** What to say about [t]: the cause a person can do something about, or [otherwise]. */
    internal fun failureFor(t: Throwable, otherwise: String): MuxException = when {
        isOutOfSpace(t) -> MuxException(STORAGE_FULL)
        isOutOfMemory(t) -> NoMemory()
        else -> MuxException(otherwise)
    }

    /** The platform's own words and class name stay in the log: they can carry a path and mean nothing to a person. */
    private fun logFailure(t: Throwable, message: String) {
        Log.w(TAG, "$message (${t.javaClass.simpleName}: ${t.message?.take(200)})")
    }

    /**
     * The VP9 setup data (WebM `CodecPrivate` form: id, length 1, value, for profile, level, bit depth and chroma) for
     * a file that has none. Profile 0 is 8 bit and profile 2 is 10 bit, both 4:2:0. The level is the smallest VP9 level
     * whose picture size and sample rate hold the video, so 4K at 60 frames a second gets 5.1, not 5.0. Players take it
     * as a hint, but it should still be true. An unknown frame rate counts as 30.
     */
    internal fun vp9Setup(width: Int, height: Int, frameRate: Float = 0f, bitDepth: Int = 8): ByteArray {
        val area = width.toLong() * height.toLong()
        val fps = if (frameRate > 0f) frameRate.toDouble() else 30.0
        val rate = area * fps
        val level = VP9_LEVELS.firstOrNull { area <= it.maxArea && rate <= it.maxRate }?.level ?: 62
        val profile = if (bitDepth > 8) 2 else 0
        return byteArrayOf(1, 1, profile.toByte(), 2, 1, level.toByte(), 3, 1, bitDepth.toByte(), 4, 1, 1)
    }

    private class Vp9Level(val level: Int, val maxArea: Long, val maxRate: Long)

    /** VP9 levels in order, with the largest picture and the highest luma sample rate each allows. */
    private val VP9_LEVELS = listOf(
        Vp9Level(10, 36_864L, 829_440L),
        Vp9Level(11, 73_728L, 2_764_800L),
        Vp9Level(20, 122_880L, 4_608_000L),
        Vp9Level(21, 245_760L, 9_216_000L),
        Vp9Level(30, 552_960L, 20_736_000L),
        Vp9Level(31, 983_040L, 36_864_000L),
        Vp9Level(40, 2_228_224L, 83_558_400L),
        Vp9Level(41, 2_228_224L, 160_432_128L),
        Vp9Level(50, 8_912_896L, 311_951_360L),
        Vp9Level(51, 8_912_896L, 588_251_136L),
        Vp9Level(52, 8_912_896L, 1_176_502_272L),
        Vp9Level(60, 35_651_584L, 1_176_502_272L),
        Vp9Level(61, 35_651_584L, 2_353_004_544L),
        Vp9Level(62, 35_651_584L, 4_706_009_088L),
    )

    /**
     * Which extractor feeds the muxer next: the one whose next sample is earlier. A null time means that extractor has
     * ended. The end is the extractor having no sample at all, never a negative time: a sample before the start of the
     * edit list (AAC priming, B-frame offsets) legitimately has a time below zero.
     */
    internal fun nextSource(videoTimeUs: Long?, audioTimeUs: Long?): Source = when {
        videoTimeUs == null && audioTimeUs == null -> Source.NONE
        audioTimeUs == null -> Source.VIDEO
        videoTimeUs == null -> Source.AUDIO
        videoTimeUs <= audioTimeUs -> Source.VIDEO
        else -> Source.AUDIO
    }

    internal enum class Source { VIDEO, AUDIO, NONE }

    /** Both tracks start at the same instant in the output: the earlier first sample (negative or not) becomes time zero. */
    internal fun timeBase(firstVideoUs: Long?, firstAudioUs: Long?): Long =
        listOfNotNull(firstVideoUs, firstAudioUs).minOrNull() ?: 0L

    /** The time of the sample an extractor is on, or null when it has none left. */
    private fun nextTime(ex: MediaExtractorCompat): Long? = if (ex.sampleTrackIndex < 0) null else ex.sampleTime

    /**
     * True when a track stopped well before the length its own header declares. Media3 treats a read error as the end
     * of the file, so a part cut off by a dropped download would otherwise join into a short video and count as done.
     * [durationUs] is null when the header doesn't say, which can't be checked.
     */
    internal fun endsTooEarly(lastSampleUs: Long, durationUs: Long?, firstUs: Long = 0): Boolean {
        if (durationUs == null || durationUs <= 0) return false
        val allowed = maxOf(TRUNCATION_SLACK_US, durationUs / 20)
        // Header duration is a length. A positive starting timestamp must not mask a missing tail.
        val span = lastSampleUs - firstUs
        return lastSampleUs < firstUs || span < 0 || span < durationUs - allowed
    }

    private fun durationOf(media: MediaFormat): Long? =
        if (media.containsKey(MediaFormat.KEY_DURATION)) media.getLong(MediaFormat.KEY_DURATION) else null

    /** True when [t] or anything it was caused by says the disk is full. */
    internal fun isOutOfSpace(t: Throwable): Boolean {
        var c: Throwable? = t
        var depth = 0
        while (c != null && depth++ < 8) {
            if (c is IOException) {
                val m = c.message ?: ""
                if (m.contains("ENOSPC") || m.contains("No space left", ignoreCase = true)) return true
            }
            c = c.cause
        }
        return false
    }

    /** True when memory ran out. Media3 catches that while it opens a file and throws it on as the cause of a parser error. */
    private fun isOutOfMemory(t: Throwable): Boolean = generateSequence(t) { it.cause }.take(8).any { it is OutOfMemoryError }

    /** Rotation in degrees if the format has a valid one (0, 90, 180, 270), else null. */
    internal fun validRotation(degrees: Int?): Int? = degrees?.takeIf { it == 0 || it == 90 || it == 180 || it == 270 }

    /**
     * True when a join through app storage fits. The parts stay until the joined file is in place, so the join needs
     * one file of [need] bytes in app storage and one more in the save folder. When both are the same volume (the
     * usual case for internal storage, which reports the same total size through either path) both come out of
     * the same free space.
     */
    internal fun roomForWork(need: Long, workFree: Long, workTotal: Long, destFree: Long, destTotal: Long): Boolean {
        val sameVolume = workTotal == destTotal
        val peak = need + need / MUX_SLACK_DIVISOR
        val margin = SPACE_MARGIN + need / MUX_SLACK_DIVISOR
        return if (sameVolume) workFree >= peak + need + margin
        else workFree >= peak + margin && destFree >= need + SPACE_MARGIN
    }

    /**
     * True when a join of [need] bytes fits in the save folder, or when Android can't say how much is free there. The
     * hundredth on top is for the index, which stands on disk twice while it is copied behind the media.
     */
    internal fun roomForDirect(need: Long, free: Long?): Boolean = free == null || free >= need + need / 100 + SPACE_MARGIN

    /** True when the index of a join of [need] bytes fits where [free] bytes are free, for a save folder on another volume. */
    internal fun roomForIndex(need: Long, free: Long): Boolean = free >= need / 100 + SPACE_MARGIN

    private val space = JoinSpace(
        volumeOf = { folder ->
            try { StatFs(folder.path).let { JoinSpace.Volume(it.availableBytes, it.totalBytes) } } catch (_: IllegalArgumentException) { null }
        },
        pause = { Thread.sleep(1000) },
    )

    /** A file name that is safe whatever the download id holds. */
    internal fun workName(id: String): String = id.replace(Regex("[^A-Za-z0-9_-]"), "_").take(80) + ".mp4"

    private fun workDir(context: Context): File = File(context.noBackupFilesDir, WORK_DIR)

    /**
     * Deletes every leftover join file in app storage. A join that was cut short (Android closed Maglev, the phone
     * restarted) leaves one behind, and nothing else would ever remove it. Call once per process, before any join
     * starts, so it can never delete a file a running join is writing.
     */
    fun sweepWork(context: Context): Int {
        val files = workDir(context).listFiles() ?: return 0
        var n = 0
        for (f in files) if (f.delete()) n++
        return n
    }

    /**
     * Deletes `*.mux.tmp` files in [folders]. A join written straight into the save folder that was cut short leaves
     * a half-finished file there, which plays but is never the result. Call once per process before any join starts,
     * so it can't delete one that is being written.
     */
    fun sweepTemp(folders: Collection<File>): Int {
        var n = 0
        for (folder in folders.toSet()) {
            val files = try { folder.listFiles() } catch (_: Throwable) { null } ?: continue
            for (f in files) if (f.isFile && f.name.endsWith(".mux.tmp") && f.delete()) n++
        }
        return n
    }

    /** True when [folder] is inside storage only this app can see, where writes are already fast. */
    private fun isAppStorage(context: Context, folder: File): Boolean {
        val roots = ArrayList<File>()
        context.filesDir.parentFile?.let { roots.add(it) }
        for (d in context.getExternalFilesDirs(null)) d?.parentFile?.let { roots.add(it) }
        val path = try { folder.canonicalPath } catch (_: Throwable) { folder.absolutePath }
        return roots.any { root ->
            val r = try { root.canonicalPath } catch (_: Throwable) { root.absolutePath }
            path == r || path.startsWith(r + File.separator)
        }
    }

    /**
     * Joins [video] and [audio] into [output] by the fastest safe route, and says which one it took. The work file
     * for download [id] lives in app storage and is gone when this returns, whatever happened.
     */
    fun mux(context: Context, id: String, video: File, audio: File, output: File, finish: Finisher? = null, audioLanguage: String? = null): JoinReport =
        runWithRoute(context, id, video.length() + audio.length(), output, finish = finish) { dest, durable ->
            writeJoin(video, audio, dest, durable, audioLanguage = audioLanguage)
        }

    /**
     * Rewraps a downloaded single MPEG-TS stream [source] into the mp4 [output] by the fastest safe route, without
     * re-encoding: the join above with the one file as both inputs, its picture from one read and its sound from the
     * other. Throws [MuxException] when it can't be done ([canRewrap], a break in the clock that [StreamClock] can't
     * close, the muxer refusing); the caller then keeps the `.ts`.
     */
    fun remux(context: Context, id: String, source: File, output: File, finish: Finisher? = null, audioLanguage: String? = null): JoinReport =
        runWithRoute(context, id, source.length(), output, finish = finish) { dest, durable ->
            writeJoin(source, source, dest, durable, rewrap = true, audioLanguage = audioLanguage)
        }

    /** [remux] straight into the save folder, through `<output>.mux.tmp`. */
    fun remux(source: File, output: File, audioLanguage: String? = null) = writeDirect(output) { dest, durable ->
        writeJoin(source, source, dest, durable, rewrap = true, audioLanguage = audioLanguage)
    }

    /**
     * Copies the audio track of [source] into [output] (`.m4a`, no re-encoding) by the fastest safe route.
     */
    fun extractAudio(context: Context, id: String, source: File, output: File, audioLanguage: String? = null): JoinReport =
        runWithRoute(context, id, source.length(), output, extractAudio = true) { dest, durable ->
            writeExtractAudio(source, dest, durable, audioLanguage)
        }

    private fun runWithRoute(
        context: Context,
        id: String,
        bytes: Long,
        output: File,
        extractAudio: Boolean = false,
        finish: Finisher? = null,
        write: (dest: File, durable: Boolean) -> Unit,
    ): JoinReport {
        // The writer keeps a join's index in the cache folder until the end (Mp4FileWriter).
        val index = context.cacheDir
        val folder = output.parentFile ?: return direct(output, "no folder", bytes, index, extractAudio, finish, write)
        if (isAppStorage(context, folder)) return direct(output, "parts in app storage", bytes, index, extractAudio, finish, write)
        val dir = workDir(context)
        dir.mkdirs()
        val work = File(dir, workName(id))
        val tmp = File(folder, output.name + ".mux.tmp")
        // What an earlier try left behind would count against this one.
        work.delete()
        tmp.delete()
        val room = space.forTwo(work, tmp, bytes)
            ?: return direct(output, "not enough free space for a copy", bytes, index, extractAudio, finish, write)
        return room.use { viaWork(output, work, bytes, extractAudio, finish, write) }
    }

    private fun direct(
        output: File,
        reason: String,
        bytes: Long,
        index: File,
        extractAudio: Boolean,
        finish: Finisher?,
        write: (dest: File, durable: Boolean) -> Unit,
    ): JoinReport {
        // Looked at before a byte is written: a 10 GB join that runs out of room has worked for minutes for nothing and has
        // taken the last free space from everything else on the phone. Sound alone is far smaller than its source, so
        // [bytes] says nothing about it. What an earlier try left behind goes first, or it would count against this one.
        val room = if (extractAudio) null else {
            val tmp = File(output.parentFile, output.name + ".mux.tmp")
            tmp.delete()
            space.forOne(tmp, bytes, index) ?: throw MuxException(STORAGE_FULL)
        }
        val t0 = SystemClock.elapsedRealtime()
        room.use { writeDirect(output, extractAudio, finish, write) }
        return JoinReport("save folder", reason, SystemClock.elapsedRealtime() - t0, 0L, bytes)
    }

    internal fun viaWork(
        output: File,
        work: File,
        bytes: Long,
        extractAudio: Boolean = false,
        finish: Finisher? = null,
        write: (dest: File, durable: Boolean) -> Unit,
    ): JoinReport {
        if (output.exists()) throw MuxException("The output file already exists")
        val tmp = File(output.parentFile, output.name + ".mux.tmp")
        work.delete()
        tmp.delete()
        val runMsg = failedMessage(extractAudio)
        val copyMsg = if (extractAudio) "Couldn't copy the audio file into the save folder. Try again." else "Couldn't copy the joined file into the save folder. Try again."
        val moveMsg = if (extractAudio) "Couldn't move the audio file into place. Try again." else "Couldn't move the joined file into place. Try again."
        var stage = runMsg
        try {
            val t0 = SystemClock.elapsedRealtime()
            // No sync here: the work file is thrown away after the copy, and a cut-short join starts over.
            write(work, false)
            val t1 = SystemClock.elapsedRealtime()
            stage = copyMsg
            // The last step writes the save folder's copy itself, in the same large writes; without it, a plain copy.
            if (finish == null || !finishSafely(finish, work, tmp)) copyDurably(work, tmp)
            work.delete()
            if (!tmp.renameTo(output)) throw MuxException(moveMsg)
            return JoinReport("app storage", "save folder is shared storage", t1 - t0, SystemClock.elapsedRealtime() - t1, bytes)
        } catch (e: MuxException) {
            work.delete()
            tmp.delete()
            throw e
        } catch (t: Throwable) {
            work.delete()
            tmp.delete()
            throw failureFor(t, stage).also { logFailure(t, stage) }
        }
    }

    /** Copies [from] to [to] in large writes and syncs it, so a rename after this never shows an empty file. */
    private fun copyDurably(from: File, to: File) {
        FileInputStream(from).use { input ->
            FileOutputStream(to).use { out ->
                input.copyTo(out, COPY_BUFFER)
                out.flush()
                out.fd.sync()
            }
        }
    }

    /**
     * Remuxes [video] and [audio] into [output] through `<output>.mux.tmp` in the same folder. Throws [MuxException]
     * when the parts can't be read or written. [output] must not exist.
     */
    fun mux(video: File, audio: File, output: File, audioLanguage: String? = null) = writeDirect(output) { dest, durable ->
        writeJoin(video, audio, dest, durable, audioLanguage = audioLanguage)
    }

    /**
     * Copies the audio track of [source] into [output] through `<output>.mux.tmp` in the same folder without
     * re-encoding. Throws [MuxException] when [source] has no audio track or can't be read/written.
     */
    fun extractAudio(source: File, output: File, audioLanguage: String? = null) = writeDirect(output, extractAudio = true) { dest, durable ->
        writeExtractAudio(source, dest, durable, audioLanguage)
    }

    internal fun writeDirect(
        output: File,
        extractAudio: Boolean = false,
        finish: Finisher? = null,
        write: (dest: File, durable: Boolean) -> Unit,
    ) {
        if (output.exists()) throw MuxException("The output file already exists")
        val tmp = File(output.parentFile, output.name + ".mux.tmp")
        // The last step's copy, next to the join; also swept as a `.mux.tmp` when a join is cut short.
        val finished = File(output.parentFile, output.name + ".tag.mux.tmp")
        tmp.delete()
        finished.delete()
        val runMsg = failedMessage(extractAudio)
        val moveMsg = if (extractAudio) "Couldn't move the audio file into place. Try again." else "Couldn't move the joined file into place. Try again."
        try {
            write(tmp, true)
            // The finished copy takes the name only once it is whole; the plain join is kept until then, and is the
            // result whenever the step gives up.
            if (finish != null && finishSafely(finish, tmp, finished)) {
                if (finished.renameTo(output)) {
                    tmp.delete()
                    return
                }
                finished.delete()
            }
            if (!tmp.renameTo(output)) throw MuxException(moveMsg)
        } catch (e: MuxException) {
            tmp.delete()
            finished.delete()
            throw e
        } catch (t: Throwable) {
            tmp.delete()
            finished.delete()
            logFailure(t, runMsg)
            throw failureFor(t, runMsg)
        }
    }

    /** Runs [finish]; anything it throws counts as giving up, and a half-written [to] is removed. */
    private fun finishSafely(finish: Finisher, from: File, to: File): Boolean {
        val ok = try {
            finish.write(from, to)
        } catch (t: Throwable) {
            Log.w(TAG, "last step skipped (${t.javaClass.simpleName})")
            false
        }
        if (!ok) to.delete()
        return ok
    }

    private fun firstTrack(ex: MediaExtractorCompat, prefix: String): Int {
        for (i in 0 until ex.trackCount) {
            val mime = ex.getTrackFormat(i).getString(MediaFormat.KEY_MIME) ?: continue
            if (mime.startsWith(prefix)) return i
        }
        return -1
    }

    private fun mimeOf(ex: MediaExtractorCompat, track: Int): String? =
        ex.getTrackFormat(track).getString(MediaFormat.KEY_MIME)?.lowercase()

    /**
     * MPEG-TS parts: count a key frame that isn't an IDR picture (a stream that opens on a recovery point), or Media3's
     * muxer drops the video until a flagged key frame and a stream that never has one loses all of it.
     *
     * With [sound] the samples of an MPEG-TS file, and of AAC files that carry the same clock in their tags, keep the times
     * of the stream's own clock. Media3 by itself starts every file at zero, and two files that each start at zero no longer
     * say how the picture and the sound lie to each other.
     */
    private fun extractors(input: FileInputStream, watch: ReadWatch, sound: SoundSetup?): ExtractorsFactory {
        // Only inspect the header when a track actually has the two edits. Positional reads
        // leave the extractor's descriptor alone. Large or unfamiliar layouts stay untouched.
        val empty by lazy {
            try {
                val header = ByteBuffer.allocate(64 * 1024)
                val size = input.channel.read(header, 0L)
                size > 0 && emptyInit(header.apply { limit(size) })
            } catch (_: IOException) {
                false
            }
        }
        val defaults = DefaultExtractorsFactory().setTsExtractorFlags(TS_FLAGS)
        return ExtractorsFactory {
            defaults.createExtractors().flatMap { e ->
                when {
                    e is FragmentedMp4Extractor -> listOf(TimedFragments { empty })
                    sound != null && e is TsExtractor -> listOf(SteadyTimes(clockedTs(sound), sound))
                    sound != null && e is AdtsExtractor -> listOf(StampedAac(sound), e)
                    else -> listOf(e)
                }
            }.map { watch.over(it) }.toTypedArray()
        }
    }

    private const val TS_FLAGS =
        DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES or DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS

    /** What DefaultExtractorsFactory makes for MPEG-TS in Media3 1.11.1, but with the times as they stand in the file. */
    internal fun clockedTs(sound: SoundSetup): TsExtractor = TsExtractor(
        TsExtractor.MODE_SINGLE_PMT, 0, DefaultSubtitleParserFactory(), sound.clock,
        WatchedReaders(sound), TsExtractor.DEFAULT_TIMESTAMP_SEARCH_BYTES,
    )

    /** Media3's readers for what is in an MPEG-TS file, with [sound] told about every packet of the AAC. */
    private class WatchedReaders(private val sound: SoundSetup) : TsPayloadReader.Factory {
        private val usual = DefaultTsPayloadReaderFactory(TS_FLAGS)
        private var watching = false
        override fun createInitialPayloadReaders() = usual.createInitialPayloadReaders()
        override fun createPayloadReader(streamType: Int, esInfo: TsPayloadReader.EsInfo): TsPayloadReader? {
            // Only the first sound track ends up in the mp4. A second one may well have other settings.
            if (watching || streamType != TsExtractor.TS_STREAM_TYPE_AAC_ADTS) return usual.createPayloadReader(streamType, esInfo)
            watching = true
            return PesReader(WatchedSound(AdtsReader(false, esInfo.language, esInfo.roleFlags, MimeTypes.VIDEO_MP2T), sound))
        }
    }

    /** Every function is passed on by hand: `by` would leave out those the Java interface has a default for. */
    private class WatchedSound(private val reader: ElementaryStreamReader, private val sound: SoundSetup) : ElementaryStreamReader {
        private var starts = false
        override fun packetStarted(pesTimeUs: Long, flags: Int) {
            starts = true
            sound.packets++
            reader.packetStarted(pesTimeUs, flags)
        }

        override fun consume(data: ParsableByteArray) {
            if (starts && data.bytesLeft() > 0) sound.frame(data.data, data.position, data.bytesLeft())
            starts = false
            sound.reading = true
            try {
                reader.consume(data)
            } finally {
                sound.reading = false
            }
        }

        override fun seek() = reader.seek()
        override fun createTracks(output: ExtractorOutput, ids: TsPayloadReader.TrackIdGenerator) = reader.createTracks(output, ids)
        override fun packetFinished() = reader.packetFinished()
        override fun endOfInputReached() = reader.endOfInputReached()
    }

    /**
     * Require a single empty sample table. With initial samples, Media3 can include the
     * delay in both the initial duration and a later fragment without a decode timestamp.
     */
    internal fun emptyInit(header: ByteBuffer): Boolean {
        var start = 0
        var end = header.limit()
        for (name in listOf("moov", "trak", "mdia", "minf", "stbl", "stsz")) {
            val wanted = name.fold(0) { tag, c -> (tag shl 8) or c.code }
            var match = -1
            var pos = start
            while (pos < end) {
                if (end - pos < 8) return false
                val size = header.getInt(pos)
                if (size < 8 || size > end - pos) return false
                if (header.getInt(pos + 4) == wanted) {
                    if (match >= 0) return false
                    match = pos
                    if (name == "moov") break // The buffer can end mid-fragment.
                }
                pos += size
            }
            if (match < 0) return false
            start = match + 8
            end = match + header.getInt(match)
        }
        return end - start == 12 && header.getInt(start + 8) == 0
    }

    /** Only an empty edit followed by the entire untrimmed track can be reduced to a simple delay. */
    internal fun initialDelayTicks(
        durations: ImmutableLongArray?, times: ImmutableLongArray?, scale: Long, movieScale: Long,
    ): Long? {
        if (durations?.length() != 2 || times?.length() != 2) return null
        if (times[0] != -1L || times[1] != 0L || durations[1] != 0L) return null
        val pause = durations[0]
        if (scale <= 0 || movieScale <= 0 || pause <= 0 || pause > Long.MAX_VALUE / scale) return null
        // A one-tick negative media time would itself mean an empty edit. Avoid huge offsets
        // that cannot be represented in microseconds or in the output movie timeline.
        if (pause / movieScale >= 86400L) return null
        return (pause * scale / movieScale).takeIf { it > 1 }
    }

    // Match DefaultExtractorsFactory in Media3 1.11.1. FragmentedMp4Extractor.parseTrun
    // subtracts a single open edit's media time but ignores the two-entry form entirely.
    internal class TimedFragments(private val emptyInit: () -> Boolean) : FragmentedMp4Extractor(
        DefaultSubtitleParserFactory(),
        FLAG_READ_MFRA_FOR_SEEK_MAP or FLAG_READ_WITHIN_GOP_SAMPLE_DEPENDENCIES or
            FLAG_READ_WITHIN_GOP_SAMPLE_DEPENDENCIES_H265,
    ) {
        public override fun modifyTrack(track: Track?): Track? {
            val original = super.modifyTrack(track) ?: return null
            if (original.type != C.TRACK_TYPE_VIDEO && original.type != C.TRACK_TYPE_AUDIO) return original
            val delay = initialDelayTicks(
                original.editListDurations, original.editListMediaTimes, original.timescale, original.movieTimescale,
            ) ?: return original
            if (!emptyInit()) return original
            return original.buildUpon()
                .setEditListDurations(ImmutableLongArray.of(0L))
                .setEditListMediaTimes(ImmutableLongArray.of(-delay))
                .build()
        }
    }

    /**
     * One downloaded part, open for reading. The descriptor must outlive the extractor, which reads through it. With
     * [keepClock] an MPEG-TS or stamped AAC part keeps the times of the stream's own clock instead of starting at zero.
     */
    internal class Part(file: File, keepClock: Boolean = false) : AutoCloseable {
        private val input = FileInputStream(file)
        private val watch = ReadWatch()
        private val sound = if (keepClock) SoundSetup() else null
        val ex = MediaExtractorCompat(extractors(input, watch, sound), FileDataSource.Factory())

        /** True when the times of [ex] are those of the stream's own clock. */
        val onClock: Boolean get() = sound != null && (watch.chosen is SteadyTimes || watch.chosen is StampedAac)

        /** True when only the tags of this AAC part say what the time is. */
        val byTags: Boolean get() = watch.chosen is StampedAac

        /** True when the sound read so far came in more than one sampling rate or number of channels. */
        val soundChanged: Boolean get() = sound?.changed == true

        /** The first time in an MPEG-TS part, which its length counts from. */
        val startUs: Long? get() = sound?.startUs

        /** True when the tags of this AAC part were found to say nothing. */
        val tagsStuck: Boolean get() = sound?.stuck == true

        init {
            try {
                Mp4IndexMemory.whenItFits(input.channel) { ex.setDataSource(input.fd) }
            } catch (t: Throwable) {
                close()
                throw t
            }
        }

        /** Call it when [ex] has no more samples and before the output counts as whole: throws when this part has more. */
        fun checkReadToTheEnd(otherwise: String) = watch.check(otherwise)

        /** What to throw when something threw [t] while this part was read: memory, when it ran out before. */
        fun reasonFor(t: Throwable): Throwable = watch.reasonFor(t)

        /** `use`, with [reasonFor] what [block] throws. */
        fun <T> reading(block: (Part) -> T): T = use {
            try {
                block(it)
            } catch (t: Throwable) {
                throw reasonFor(t)
            }
        }

        override fun close() {
            try { ex.release() } catch (_: Throwable) {}
            try { input.close() } catch (_: Throwable) {}
        }
    }

    /** The extractor's track format as the muxer wants it, with the VP9 setup data the muxer insists on filled in. */
    private fun toFormat(media: MediaFormat): Format {
        val f = MediaFormatUtil.createFormatFromMediaFormat(media)
        if (f.sampleMimeType == MIME_VP9 && (f.initializationData.isEmpty() || f.initializationData[0].size <= 3)) {
            // YouTube's WebM files carry no VP9 setup data; the mp4 box needs profile, level, bit depth and chroma.
            val depth = vp9BitDepth(f.colorInfo?.lumaBitdepth, f.colorInfo?.colorTransfer)
            return f.buildUpon().setInitializationData(listOf(vp9Setup(f.width, f.height, f.frameRate, depth))).build()
        }
        return f
    }

    /**
     * True for a VP9 track the setup data can't describe correctly: anything but plain 8-bit (profile 0) or 10-bit
     * (profile 2, the kind HDR10 and HLG video uses), both 4:2:0. A wrong box makes players pick the wrong decoder.
     */
    private fun isUnsupportedVp9(f: Format): Boolean {
        if (f.sampleMimeType != MIME_VP9) return false
        val stated = vp9ProfileAndDepth(f.initializationData.firstOrNull())
        val (profile, depth) = stated ?: (0 to vp9BitDepth(f.colorInfo?.lumaBitdepth, f.colorInfo?.colorTransfer))
        return !vp9Joinable(profile, depth)
    }

    /** The VP9 profile and bit depth the joiner writes into an mp4: 8-bit profile 0, or 10-bit profile 2 (HDR). */
    internal fun vp9Joinable(profile: Int, bitDepth: Int): Boolean =
        (profile == 0 && bitDepth == 8) || (profile == 2 && bitDepth == 10)

    /**
     * The bit depth of a VP9 picture: what the container or the stream states, else 10 when the picture is HDR (PQ or
     * HLG transfer, which no 8-bit VP9 uses), else 8. The extractor defaults an unstated depth to 8, so the transfer
     * is the second witness for a WebM that says nothing.
     */
    internal fun vp9BitDepth(stated: Int?, colorTransfer: Int?): Int = when {
        stated != null && stated > 8 -> stated
        colorTransfer == C.COLOR_TRANSFER_ST2084 || colorTransfer == C.COLOR_TRANSFER_HLG -> 10
        else -> 8
    }

    /**
     * The profile and bit depth stated by VP9 setup data, in either form: the WebM `CodecPrivate` one ([vp9Setup]:
     * id, length 1, value; id 1 profile, id 3 bit depth) or the mp4 `vpcC` one (version 1, three flag bytes, profile,
     * level, then bit depth in the top four bits of the next byte). Null when it is neither, or states no depth.
     */
    internal fun vp9ProfileAndDepth(csd: ByteArray?): Pair<Int, Int>? {
        if (csd == null || csd.size < 4) return null
        if (csd[0] == 1.toByte() && csd[1] == 0.toByte() && csd[2] == 0.toByte() && csd[3] == 0.toByte()) {
            if (csd.size < 7) return null
            return csd[4].toInt() to ((csd[6].toInt() and 0xFF) shr 4)
        }
        var profile: Int? = null
        var depth: Int? = null
        var i = 0
        while (i + 2 < csd.size) {
            val id = csd[i].toInt()
            val len = csd[i + 1].toInt()
            if (len < 1 || i + 2 + len > csd.size) break
            val value = csd[i + 2].toInt() and 0xFF
            if (id == 1) profile = value
            if (id == 3) depth = value
            i += 2 + len
        }
        return if (profile != null && depth != null) profile to depth else null
    }

    /**
     * Media3 H264Reader with slice detection can emit an AUD, SPS, PPS or SEI separately
     * before the picture. Writing each as a frame duplicates its timestamp and can give
     * the last picture zero duration. Keep detection for streams without delimiters.
     * Preserve each picture (including all its slices) and emit it immediately, even at EOF.
     */
    internal class AvcSamples {
        private var pending = 0
        private var joined = ByteBuffer.allocate(0)

        /** The muxer copies samples on write, so only the prefix must survive the next read. */
        fun take(data: ByteBuffer): ByteBuffer? {
            val picture = hasSlice(data)
            if (picture && pending == 0) return data
            val limit = if (picture) Int.MAX_VALUE else 1024 * 1024
            if (data.remaining() > limit - pending) throw MuxException(CANT_JOIN)
            val size = pending + data.remaining()
            if (size > joined.capacity()) {
                val larger = ByteBuffer.allocate(maxOf(size, 1024))
                larger.put(joined.array(), 0, pending)
                joined = larger
            }
            joined.clear()
            joined.position(pending)
            joined.put(data)
            if (!picture) {
                pending = size
                return null
            }
            pending = 0
            joined.flip()
            return joined
        }

        /** Three- and four-byte Annex B start codes both end in 00 00 01. */
        private fun hasSlice(data: ByteBuffer): Boolean {
            var zeros = 0
            var found = false
            for (i in data.position() until data.limit()) {
                val b = data.get(i).toInt()
                if (b == 1 && zeros >= 2) {
                    if (i + 1 >= data.limit()) throw MuxException(CANT_JOIN)
                    found = true
                    val type = data.get(i + 1).toInt() and 31
                    if (type in 1..5 || type in 19..21) return true
                }
                zeros = if (b == 0) zeros + 1 else 0
            }
            if (!found) throw MuxException(CANT_JOIN)
            return false
        }
    }

    /**
     * The size, pixel shape and depth of the pictures that the H.264 or H.265 setup in front of a picture announces, or null when
     * [data] (with start codes) brings no setup.
     */
    internal fun pictureSetup(mime: String?, data: ByteBuffer): List<Number>? {
        val b = data.array()
        val to = data.arrayOffset() + data.limit()
        val hevc = mime == MIME_H265
        var i = data.arrayOffset() + data.position()
        while (i + 3 < to) {
            if (b[i] != 0.toByte() || b[i + 1] != 0.toByte() || b[i + 2] != 1.toByte()) {
                i++
                continue
            }
            val at = i + 3
            val type = if (hevc) (b[at].toInt() shr 1) and 63 else b[at].toInt() and 31
            if (if (hevc) type < 32 else type in 1..5) return null
            i = at
            if (type != if (hevc) NalUnitUtil.H265_NAL_UNIT_TYPE_SPS else NalUnitUtil.H264_NAL_UNIT_TYPE_SPS) continue
            while (i + 2 < to && (b[i] != 0.toByte() || b[i + 1] != 0.toByte() || b[i + 2] != 1.toByte())) i++
            val end = if (i + 2 < to) i else to
            return if (hevc) NalUnitUtil.parseH265SpsNalUnit(b, at, end, null).run {
                listOf(width, height, pixelWidthHeightRatio, bitDepthLumaMinus8, bitDepthChromaMinus8, chromaFormatIdc)
            } else NalUnitUtil.parseSpsNalUnit(b, at, end).run {
                listOf(width, height, pixelWidthHeightRatio, bitDepthLumaMinus8, bitDepthChromaMinus8)
            }
        }
        return null
    }

    /** False when [sample] starts pictures that the track's one description, [format], is wrong for. */
    private fun samePictures(format: Format, sample: ByteBuffer): Boolean {
        val now = pictureSetup(format.sampleMimeType, sample) ?: return true
        return now == format.initializationData.firstNotNullOfOrNull { pictureSetup(format.sampleMimeType, ByteBuffer.wrap(it)) }
    }

    /** Reads the sample the extractor is on into [buf], growing the buffer when the sample is larger than it. */
    private fun readSample(ex: MediaExtractorCompat, buf: ByteBuffer): Pair<ByteBuffer, Int> {
        buf.clear()
        return try {
            buf to ex.readSampleData(buf, 0)
        } catch (_: RuntimeException) {
            val need = ex.sampleSize
            if (need <= buf.capacity() || need > Int.MAX_VALUE) throw MuxException(JOIN_FAILED)
            val bigger = ByteBuffer.allocate(need.toInt())
            bigger to ex.readSampleData(bigger, 0)
        }
    }

    private fun syncFile(dest: File) {
        FileOutputStream(dest, true).use { it.fd.sync() }
    }

    /** Closing it closes the file. After a failure the half file is the caller's to delete. */
    internal fun newMuxer(out: FileOutputStream) = Mp4FileWriter(SeekableMuxerOutput.of(out))

    /**
     * Writes the joined mp4 to [dest], which the caller deletes on failure. With [durable] the file is synced to
     * disk once at the end, so the rename that follows never exposes an empty file after a power cut.
     *
     * Media3's extractors read both parts and [Mp4FileWriter] writes them, so VP9, AV1 and H.265 pictures go into an mp4
     * on every Android version, which the platform muxer can't do. The file is opened as a plain descriptor, not a
     * path, so the platform doesn't sync it on every write.
     */
    private fun writeJoin(video: File, audio: File, dest: File, durable: Boolean, rewrap: Boolean = false, audioLanguage: String? = null) {
        val joined = try {
            writeJoin(video, audio, dest, durable, rewrap, audioLanguage, keepClock = true)
        } catch (_: WrongTags) {
            false
        }
        if (!joined) writeJoin(video, audio, dest, durable, rewrap, audioLanguage, keepClock = false)
    }

    /**
     * Returns false, with nothing written, when [keepClock] can't be had: only one part has the stream's clock, or the two
     * clocks have nothing to do with each other. Then both parts have to start at zero. Throws [WrongTags] when that shows later.
     */
    private fun writeJoin(
        video: File, audio: File, dest: File, durable: Boolean, rewrap: Boolean, audioLanguage: String?, keepClock: Boolean,
    ): Boolean =
        Part(video, keepClock).reading { vp ->
            Part(audio, keepClock).reading both@{ ap ->
                val onClock = vp.onClock && ap.onClock
                if (!onClock && (vp.onClock || ap.onClock)) return@both false
                val vx = vp.ex
                val ax = ap.ex
                val vIdx = firstTrack(vx, "video/")
                val aIdx = firstTrack(ax, "audio/")
                if (vIdx < 0) throw MuxException("The video part has no video track")
                // A rewrapped stream with no sound track becomes a picture-only mp4.
                if (aIdx < 0 && !rewrap) throw MuxException("The audio part has no audio track")
                val aMime = if (aIdx >= 0) mimeOf(ax, aIdx) else null
                val fits = if (rewrap) canRewrap(mimeOf(vx, vIdx), aMime) else canJoin(mimeOf(vx, vIdx), aMime)
                if (!fits) throw MuxException(CANT_JOIN)
                vx.selectTrack(vIdx)
                if (aIdx >= 0) ax.selectTrack(aIdx)
                val vMedia = vx.getTrackFormat(vIdx)
                val aMedia = if (aIdx >= 0) ax.getTrackFormat(aIdx) else null
                val vFormat = toFormat(vMedia)
                val avc = if (vFormat.sampleMimeType == MIME_H264) AvcSamples() else null
                val aFormat = aMedia?.let { toFormat(it) }
                if (isUnsupportedVp9(vFormat)) throw MuxException(CANT_JOIN)
                val firstVideoUs = nextTime(vx)
                val firstAudioUs = if (aFormat != null) nextTime(ax) else null
                if (onClock && !StreamClock.related(firstVideoUs, firstAudioUs)) return@both false
                // Tags that are wrong are told by the tracks not going together, so nothing may be made to fit there either.
                val clock = if (onClock) StreamClock(strict = rewrap || ap.byTags) else null

                newMuxer(FileOutputStream(dest)).use { muxer ->
                    // Only when the stream says so ("rotation-degrees" is MediaFormat.KEY_ROTATION, API 23).
                    val rotation = validRotation(if (vMedia.containsKey("rotation-degrees")) vMedia.getInteger("rotation-degrees") else null)
                    if (rotation != null) muxer.rotation = rotation
                    val vTrack = muxer.addTrack(vFormat)
                    // Without a sound track the audio side never feeds the muxer (see audioTime), so its track id is
                    // never used; the video one only stands in to keep the type.
                    val aTrack = if (aFormat != null) muxer.addTrack(aFormat, audioLanguage) else vTrack
                    val audioTime = { if (aFormat != null) nextTime(ax) else null }

                    val base = timeBase(firstVideoUs, firstAudioUs)
                    var buf = ByteBuffer.allocate(sampleBufferSize(*listOfNotNull(vMedia, aMedia).toTypedArray()))
                    var videoSamples = 0L
                    var audioSamples = 0L
                    var firstWrittenVideoUs = 0L
                    var firstWrittenAudioUs = 0L
                    var maxVideoUs = Long.MIN_VALUE
                    var maxAudioUs = Long.MIN_VALUE
                    var soundEndUs = Long.MIN_VALUE
                    var picturesChecked = 0
                    while (true) {
                        if (ap.tagsStuck) throw WrongTags()
                        val videoTime = nextTime(vx)
                        val source = if (clock == null) nextSource(videoTime, audioTime())
                            else try {
                                clock.next(videoTime, audioTime(), videoTime != null && vx.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0)
                            } catch (e: StreamClock.OutOfStep) {
                                throw if (ap.byTags) WrongTags() else e
                            }
                        // Checked before the end too: Media3 leaves out sound at another rate, so there may be none left to write.
                        if (clock != null && clock.breaks > 0 && aFormat != null && ap.soundChanged) throw MuxException(CANT_JOIN)
                        if (source == Source.NONE) break
                        val ex = if (source == Source.VIDEO) vx else ax
                        val track = if (source == Source.VIDEO) vTrack else aTrack
                        val (b, size) = readSample(ex, buf)
                        buf = b
                        if (size < 0) {
                            // This extractor has nothing more; the loop moves on to the other one.
                            ex.unselectTrack(if (source == Source.VIDEO) vIdx else aIdx)
                            continue
                        }
                        val sample = if (source == Source.VIDEO && avc != null && size > 0) avc.take(buf) else buf
                        val key = ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0
                        if (sample == null || !keepSample(size, source, videoSamples, key)) {
                            ex.advance()
                            continue
                        }
                        val flags = if (key) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
                        val t = ex.sampleTime
                        if (clock != null && source == Source.VIDEO && picturesChecked < clock.breaks) {
                            picturesChecked = clock.breaks
                            if (!samePictures(vFormat, sample)) throw MuxException(CANT_JOIN)
                        }
                        val at = if (clock != null) maxOf(0L, clock.place(source, t))
                            else sampleOffset(base, if (source == Source.VIDEO) maxVideoUs else maxAudioUs, t, rewrap = rewrap)
                        if ((source == Source.AUDIO && playedAlready(soundEndUs, at)) || clock?.leaveOut(source, t) == true) {
                            ex.advance()
                            continue
                        }
                        muxer.writeSampleData(track, sample, BufferInfo(at, sample.remaining(), flags))
                        clock?.wrote(source, t)
                        if (source == Source.VIDEO) {
                            if (videoSamples == 0L) firstWrittenVideoUs = t
                            videoSamples++
                            maxVideoUs = maxOf(maxVideoUs, t)
                        } else {
                            if (audioSamples == 0L) firstWrittenAudioUs = t
                            audioSamples++
                            maxAudioUs = maxOf(maxAudioUs, t)
                            soundEndUs = at
                        }
                        ex.advance()
                    }
                    vp.checkReadToTheEnd(JOIN_FAILED)
                    // Without a sound track nothing was read from it.
                    if (aFormat != null) ap.checkReadToTheEnd(JOIN_FAILED)
                    // A track with no samples would still be written as an empty track and counted as a success.
                    if (videoSamples == 0L || (aFormat != null && audioSamples == 0L)) throw MuxException(JOIN_FAILED)
                    val short = if (clock != null) {
                        clock.endsTooEarly(Source.VIDEO, durationOf(vMedia), rewrap, vp.startUs) ||
                            (aMedia != null && clock.endsTooEarly(Source.AUDIO, durationOf(aMedia), rewrap, ap.startUs))
                    } else {
                        endsTooEarly(maxVideoUs, durationOf(vMedia), firstWrittenVideoUs) ||
                            (aMedia != null && endsTooEarly(maxAudioUs, durationOf(aMedia), firstWrittenAudioUs))
                    }
                    if (short) throw MuxException(JOIN_FAILED)
                    muxer.finish()
                }
                if (durable) syncFile(dest)
                true
            }
        }

    /**
     * The tags of plain AAC don't go with the picture, as when every one says the same time. The sound itself has no gaps, so
     * it is counted from zero as if it had no tags.
     */
    private class WrongTags : Exception()

    /** Copies only the audio track from a combined video file into [dest] (an mp4 container, no re-encoding). */
    private fun writeExtractAudio(source: File, dest: File, durable: Boolean, audioLanguage: String?) {
        Part(source).reading { part ->
            val ex = part.ex
            val aIdx = firstTrack(ex, "audio/")
            if (aIdx < 0) throw MuxException(NO_SOUND)
            ex.selectTrack(aIdx)
            if (ex.sampleTrackIndex < 0) {
                part.checkReadToTheEnd(EXTRACT_FAILED)
                throw MuxException(NO_SOUND)
            }
            val aMedia = ex.getTrackFormat(aIdx)
            if (!canExtractAudio(mimeOf(ex, aIdx))) throw MuxException(AUDIO_UNSUPPORTED)
            val aFormat = toFormat(aMedia)

            newMuxer(FileOutputStream(dest)).use { muxer ->
                var wroteSample = false
                val aTrack = muxer.addTrack(aFormat, audioLanguage)
                var base = 0L
                var buf = ByteBuffer.allocate(sampleBufferSize(aMedia))
                var lastUs = Long.MIN_VALUE
                while (ex.sampleTrackIndex >= 0) {
                    val (b, size) = readSample(ex, buf)
                    buf = b
                    if (size < 0) break
                    if (size == 0) {
                        ex.advance()
                        continue
                    }
                    val flags = if (ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
                    val t = ex.sampleTime
                    if (!wroteSample) base = t
                    muxer.writeSampleData(aTrack, buf, BufferInfo(sampleOffset(base, lastUs, t, EXTRACT_FAILED), size, flags))
                    wroteSample = true
                    lastUs = maxOf(lastUs, t)
                    ex.advance()
                }
                part.checkReadToTheEnd(EXTRACT_FAILED)
                if (!wroteSample) throw MuxException(NO_SOUND)
                if (endsTooEarly(lastUs, durationOf(aMedia), base)) throw MuxException(EXTRACT_FAILED)
                muxer.finish()
            }
            if (durable) syncFile(dest)
        }
    }

    private fun sampleBufferSize(vararg formats: MediaFormat): Int {
        var capacity = MIN_SAMPLE_BUFFER
        for (f in formats) {
            if (f.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) capacity = maxOf(capacity, f.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE))
        }
        return capacity
    }
}

/** Whether the AAC of a stream kept one format. An mp4 sound track states its sampling rate and channels once, for all of it. */
internal class SoundSetup {
    private var first = -1
    private var last = -1

    /** Reads the 33-bit clock of the file, and what it said first. Pictures before the first key frame never come out as samples. */
    val clock = TimestampAdjuster(TimestampAdjuster.MODE_NO_OFFSET)
    var startUs: Long? = null

    /** How many packets with a time of their own have begun, and whether one is being read right now. */
    var packets = 0L
    var reading = false

    /** Set when two tags in a row hold the same time although there is sound between them, so they say nothing. */
    var stuck = false

    var changed = false
        private set

    /** Looks at the ADTS header at [at] in [b], with [left] bytes from there on. Anything else there says nothing. */
    fun frame(b: ByteArray, at: Int, left: Int) {
        if (left < 4 || b[at] != 0xFF.toByte() || b[at + 1].toInt() and 0xF6 != 0xF0) return
        // Kind of AAC and sampling rate, then channels. The bit between them is the encoder's own.
        val setup = ((b[at + 2].toInt() and 0xFD) shl 8) or (b[at + 3].toInt() and 0xC0)
        // Once may be two bytes inside a frame that only look like a header, where packets and frames don't begin together.
        if (setup == last) {
            if (first < 0) first = setup else if (setup != first) changed = true
        }
        last = setup
    }
}

/**
 * Reads AAC files put one behind the other that each begin with a tag holding the stream's clock, which is how HLS sends sound
 * without a container (RFC 8216, 3.4). Media3's own AAC extractor counts from zero and skips the tags, so that sound can't be
 * laid against a picture, and a break in the clock goes unseen.
 */
internal class StampedAac(private val sound: SoundSetup) : Extractor {
    private val reader = AdtsReader(false, MimeTypes.AUDIO_AAC)
    private val head = ByteArray(TAG_HEADER)
    private val frame = ParsableByteArray()
    private var inStep = true

    /** What the last tag said, and whether any sound came behind it. */
    private var stamp = -1L
    private var sounded = false

    /** Only a file that starts with such a tag. Every other AAC file is left to Media3. */
    override fun sniff(input: ExtractorInput): Boolean {
        var stamped = false
        while (true) {
            input.peekFully(head, 0, FRAME_HEADER)
            if (!isTag()) return stamped && frameSize() > 0
            input.peekFully(head, FRAME_HEADER, TAG_HEADER - FRAME_HEADER)
            val size = tagSize()
            if (size > MAX_TAG) return false
            val tag = head.copyOf(size)
            input.peekFully(tag, TAG_HEADER, size - TAG_HEADER)
            if (stampOf(tag) != null) stamped = true
        }
    }

    override fun init(output: ExtractorOutput) {
        reader.createTracks(output, TsPayloadReader.TrackIdGenerator(0, 1))
        output.endTracks()
        output.seekMap(SeekMap.Unseekable(C.TIME_UNSET))
    }

    /** One tag or one frame at a time, so a tag always counts from the frame behind it. */
    override fun read(input: ExtractorInput, seekPosition: PositionHolder): Int = try {
        readNext(input)
    } catch (_: EOFException) {
        // The file ends inside a frame or a tag. What is there of it can't be played.
        Extractor.RESULT_END_OF_INPUT
    }

    private fun readNext(input: ExtractorInput): Int {
        if (!input.peekFully(head, 0, FRAME_HEADER, true)) return Extractor.RESULT_END_OF_INPUT
        if (isTag()) {
            input.peekFully(head, FRAME_HEADER, TAG_HEADER - FRAME_HEADER)
            val size = tagSize()
            if (size > MAX_TAG) {
                input.skipFully(size)
                return Extractor.RESULT_CONTINUE
            }
            val tag = ByteArray(size)
            input.readFully(tag, 0, size)
            stampOf(tag)?.let {
                if (it == stamp && sounded) sound.stuck = true
                stamp = it
                sounded = false
                reader.packetStarted(sound.clock.adjustTsTimestamp(it), TsPayloadReader.FLAG_DATA_ALIGNMENT_INDICATOR)
            }
            return Extractor.RESULT_CONTINUE
        }
        val size = frameSize()
        if (size == 0 || (!inStep && !goesOnBehind(input, size))) {
            inStep = false
            input.skipFully(1)
            return Extractor.RESULT_CONTINUE
        }
        inStep = true
        sounded = true
        frame.reset(size)
        input.readFully(frame.data, 0, size)
        sound.frame(frame.data, 0, size)
        reader.consume(frame)
        return Extractor.RESULT_CONTINUE
    }

    override fun seek(position: Long, timeUs: Long) = reader.seek()
    override fun release() {}

    private fun isTag() = head[0] == 'I'.code.toByte() && head[1] == 'D'.code.toByte() && head[2] == '3'.code.toByte()

    /** With its header. ID3 keeps the top bit of each of the four size bytes clear. */
    private fun tagSize(): Int = TAG_HEADER + (6..9).fold(0) { size, i -> (size shl 7) or (head[i].toInt() and 127) }

    /** The length of the ADTS frame [head] starts, or 0 when it starts none. */
    private fun frameSize(): Int {
        if (head[0] != 0xFF.toByte() || head[1].toInt() and 0xF6 != 0xF0) return 0
        val size = ((head[3].toInt() and 3) shl 11) or ((head[4].toInt() and 255) shl 3) or ((head[5].toInt() and 255) shr 5)
        return if (size > FRAME_HEADER) size else 0
    }

    /** After bytes that belong to nothing, two bytes that look like a frame are one only when another or a tag follows. */
    private fun goesOnBehind(input: ExtractorInput, size: Int): Boolean = try {
        input.advancePeekPosition(size - FRAME_HEADER)
        !input.peekFully(head, 0, FRAME_HEADER, true) || isTag() || frameSize() > 0
    } catch (_: EOFException) {
        false
    }

    companion object {
        private const val TAG_HEADER = 10
        private const val FRAME_HEADER = 7
        private const val MAX_TAG = 1024 * 1024
        private const val STAMP = "com.apple.streaming.transportStreamTimestamp"

        /** The stream's clock in an ID3 tag, in ticks of 90 kHz, or null when the tag has none. */
        internal fun stampOf(tag: ByteArray): Long? {
            val frames = Id3Decoder().decode(tag, tag.size) ?: return null
            for (i in 0 until frames.length()) {
                val f = frames.get(i)
                if (f is PrivFrame && f.owner == STAMP && f.privateData.size == 8) return ByteBuffer.wrap(f.privateData).long and 0x1FFFFFFFFL
            }
            return null
        }
    }
}

/**
 * Puts the picture and the sound of an MPEG-TS stream on one line that runs forward once.
 *
 * Both tracks count on one 33-bit clock. Where adverts or another recording are spliced in, that clock jumps, for both tracks
 * but not at the same sample. The stretch between two jumps is a run. Each run is moved as a whole so that it starts where the
 * one before it ended: both tracks get the same move, so the sound stays where it was against the picture.
 *
 * A jump counts only when both tracks make it. The track that comes to it first waits there for the other one. When the other
 * one never jumps, nothing says any more how the two lie to each other, and the join is refused instead of guessed. A pause in
 * one track while the other goes on is no jump, and neither is a pause in a stream whose pictures are always that far apart.
 *
 * Call [next], read the sample of the track it names, [place] it, and tell [wrote]. Times are in microseconds.
 * specs/stream-clock is the model.
 *
 * With [strict] whatever is unclear is refused, for a stream in one file, which can stay as it came. Picture and sound in files of
 * their own are no use without the join, so there a long pause that only one of them has left is kept as it is.
 */
internal class StreamClock(private val strict: Boolean) {
    /** One track jumped and the other didn't, or to somewhere else. */
    class OutOfStep : StreamMuxer.MuxException(StreamMuxer.CANT_JOIN)

    private class Track {
        /** Whole turns of the 33-bit clock to add, for a track that passed the turn before or after the picture did. */
        var turn = 0L

        /** In this run: where it began, the latest time, the longest step forward, and how many samples were written. */
        var from = 0L
        var latest = 0L
        var longest = 0L
        var samples = 0

        /** In the whole stream: the times of the first and last sample as they were read, and where the last one went. */
        var firstUs = 0L
        var lastUs = 0L
        var endsAt = Long.MIN_VALUE

        /** Set while this track, the only one left, plays again what was written already, and whether it ever did. */
        var again = false
        var repeated = false

        /** False once a sample came from before the start of this run, which was never written. */
        var copied = true

        /** Everything up to here was written before the copy began, also what the copy stores behind its first new picture. */
        var copiedTo = Long.MIN_VALUE

        /** True while the next sample, at [at], is still one that was written before. */
        fun repeats(at: Long?): Boolean {
            if (!again || at == null) return false
            if (at < from) copied = false
            again = at <= latest
            return again
        }

        fun begin(at: Long) {
            from = at
            latest = at
            longest = 0L
            samples = 0
            copiedTo = Long.MIN_VALUE
        }

        /** The last sample lasts as long as the others do on average: pictures aren't stored in the order they are shown. */
        fun end(): Long = latest + if (samples > 1) (latest - from) / (samples - 1) else ONE_SAMPLE_US
    }

    private val picture = Track()
    private val sound = Track()
    private var started = false

    /** Set when a long pause was kept that may have been a jump of one track. After another jump nothing would fit any more. */
    private var kept = false

    /** Where the first run began on the stream's clock, and what is added to the clock in this run. */
    private var zero = 0L
    private var shift = 0L

    /** How often the clock jumped. */
    var breaks = 0
        private set

    /**
     * The track to read from next, given the time of the next sample of each (null when it has none left) and whether the
     * picture's is a key frame. Throws when the two tracks can't be kept together.
     */
    fun next(pictureUs: Long?, soundUs: Long?, key: Boolean): StreamMuxer.Source {
        if (!started) start(pictureUs, soundUs)
        val p = pictureUs?.plus(picture.turn)
        val s = soundUs?.plus(sound.turn)
        if (p == null && s == null) return ended()
        if (picture.repeats(p)) return StreamMuxer.Source.VIDEO
        if (sound.repeats(s)) return StreamMuxer.Source.AUDIO
        val end = end()
        // Pictures aren't stored in the order they are shown, and with few of them a second that can be a long step back. It is
        // never longer than a step forward was, and never to a key frame.
        val reorder = if (key) 0L else picture.longest
        val pBack = p != null && p < picture.latest - maxOf(StreamMuxer.MAX_STEP_BACK_US, reorder)
        val sBack = s != null && s < sound.latest - StreamMuxer.MAX_STEP_BACK_US
        // Less than a second back can be a short run, or only parts that overlap where they meet.
        val pSmall = p != null && !pBack && p < picture.latest - maxOf(SMALL_STEP_US, reorder)
        val sSmall = s != null && !sBack && s < sound.latest - SMALL_STEP_US
        val close = p != null && s != null && abs(p - s) <= NEAR_US
        if (pBack || sBack) {
            return when {
                pBack && sBack -> jump(p, s)
                pBack -> when {
                    // The sound ended, and not with this run: it went on where the picture jumped.
                    s == null -> if (sound.latest > picture.latest + NEAR_US) again(picture, p) else jump(p, null)
                    s > end + NEAR_US || (sSmall && close) -> jump(p, s)
                    else -> StreamMuxer.Source.AUDIO
                }
                p == null -> again(sound, s)
                p > end + NEAR_US || (pSmall && close) -> jump(p, s)
                else -> StreamMuxer.Source.VIDEO
            }
        }
        if (pSmall && sSmall) return jump(p, s)
        if (pSmall) {
            if (s == null && key) return jump(p, null)
            if (s != null && s <= picture.latest + NEAR_US) return StreamMuxer.Source.AUDIO
            return StreamMuxer.Source.VIDEO
        }
        if (sSmall) return if (p != null && p <= sound.latest + NEAR_US) StreamMuxer.Source.VIDEO else StreamMuxer.Source.AUDIO

        val usual = StreamMuxer.nextSource(p, s)
        val first = listOfNotNull(p, s).minOrNull() ?: return usual
        if (first <= end + NEAR_US) return usual
        // Neither track has anything for a while. Pictures that are always this far apart need no jump to explain it.
        if (p != null && p - picture.latest <= 3 * picture.longest) return usual
        if (first > end + StreamMuxer.MAX_STEP_AHEAD_US) {
            val alone = s == null && sound.latest > picture.latest + NEAR_US
            if (p != null && !alone && picture.samples >= ENOUGH) return jump(p, s, sameClock = false)
            // A track that begins only now, with the other one ended, has nothing in common with it.
            if (strict || ((p == null || s == null) && track(usual).samples == 0)) refuse()
            kept = true
            return usual
        }
        // A short gap is a jump only when both tracks stop together and go on together.
        val together = close && abs(picture.latest - sound.latest) <= NEAR_US
        return if (together && picture.samples >= ENOUGH) jump(p, s) else usual
    }

    /** Where in the file a sample goes that was read with [timeUs]. */
    fun place(source: StreamMuxer.Source, timeUs: Long): Long = timeUs + track(source).turn + shift

    /**
     * True for a picture that is shown before the first one of its run. It is made from pictures of a stretch that was cut away,
     * and there is no room for it: the run before it ends there.
     */
    private fun leads(source: StreamMuxer.Source, timeUs: Long): Boolean =
        source == StreamMuxer.Source.VIDEO && breaks > 0 && picture.samples > 0 && timeUs + picture.turn < picture.from

    /** True for a sample that has no place in the file: [leads], or it was written before. */
    fun leaveOut(source: StreamMuxer.Source, timeUs: Long): Boolean =
        track(source).let { timeUs + it.turn <= it.copiedTo } || leads(source, timeUs)

    fun wrote(source: StreamMuxer.Source, timeUs: Long) {
        val t = track(source)
        val at = timeUs + t.turn
        if (t.endsAt == Long.MIN_VALUE) t.firstUs = timeUs
        if (t.samples++ == 0) {
            t.from = at
            t.latest = at
        }
        if (at > t.latest) {
            t.longest = maxOf(t.longest, at - t.latest)
            t.latest = at
        }
        t.lastUs = timeUs
        t.endsAt = maxOf(t.endsAt, at + shift)
    }

    /**
     * [StreamMuxer.endsTooEarly] for a stream whose clock may have jumped. Media3 takes the length from the first and the last
     * time in the file. After a jump that is no length, but it still says where on the clock the file ends, and a track read to
     * its end ends there too. With [oneFile] the length is that of both tracks, so neither may end long before the other.
     * [startUs] is the first time in the file, when that is known: a stream that opens between two key frames has pictures
     * there that can't be shown.
     */
    fun endsTooEarly(source: StreamMuxer.Source, durationUs: Long?, oneFile: Boolean, startUs: Long? = null): Boolean {
        val t = track(source)
        val first = if (oneFile) zero else t.firstUs
        // A first stamp that is far off is a wrong one, and would let a part that was cut off pass.
        val opens = startUs?.takeIf { first - it in 0..RELATED_US } ?: first
        val read = t.lastUs - opens
        if (breaks == 0) return StreamMuxer.endsTooEarly(read, durationUs)
        val length = end() + shift
        val allowed = maxOf(StreamMuxer.TRUNCATION_SLACK_US, length / 20)
        if (oneFile && length - t.endsAt > allowed) return true
        // A track that ended just before the last run has nothing to hold against where that run ends.
        if (durationUs == null || durationUs <= 0 || (oneFile && t.samples == 0)) return false
        val missing = durationUs - read
        return missing + turnsBetween(missing, 0) > allowed
    }

    /**
     * The other track has ended and never jumped, so this one went back alone. A part that a server sent twice does that, and the
     * second copy is left out. Anything else shows at the end ([ended]).
     */
    private fun again(t: Track, at: Long?): StreamMuxer.Source {
        if (strict) refuse()
        t.again = true
        t.repeated = true
        t.copiedTo = t.latest
        t.repeats(at)
        if (!t.copied) refuse()
        return if (t === picture) StreamMuxer.Source.VIDEO else StreamMuxer.Source.AUDIO
    }

    /** What was left out was a copy only if nothing is missing now: both tracks end together. */
    private fun ended(): StreamMuxer.Source {
        val apart = abs(picture.endsAt - sound.endsAt) > StreamMuxer.TRUNCATION_SLACK_US
        if ((picture.repeated || sound.repeated) && (apart || !picture.copied || !sound.copied)) refuse()
        return StreamMuxer.Source.NONE
    }

    private fun track(source: StreamMuxer.Source) = if (source == StreamMuxer.Source.VIDEO) picture else sound

    private fun start(pictureUs: Long?, soundUs: Long?) {
        started = true
        if (pictureUs != null && soundUs != null) sound.turn = turnsBetween(soundUs, pictureUs)
        zero = listOfNotNull(pictureUs, soundUs?.plus(sound.turn)).minOrNull() ?: 0L
        shift = -zero
        picture.begin(zero)
        sound.begin(zero)
    }

    /** Where this run ends on its own clock. */
    private fun end(): Long = listOf(picture, sound).filter { it.samples > 0 }.maxOfOrNull { it.end() } ?: picture.from

    /**
     * Starts a run with the samples at [p] and [s]. With [sameClock] they have to be near each other, or the other track jumped
     * somewhere else and lacks a run; after a gap the clock may simply have gone on, and then the sound can begin late.
     */
    private fun jump(p: Long?, s: Long?, sameClock: Boolean = true): StreamMuxer.Source {
        if (kept) refuse()
        val over = end() + shift
        val turn = if (p != null && s != null) turnsBetween(s, p) else 0L
        if (sameClock && p != null && s != null && abs(s + turn - p) > RELATED_US) refuse()
        sound.turn += turn
        val start = listOfNotNull(p, s?.plus(turn)).min()
        shift = over - start
        picture.begin(start)
        sound.begin(start)
        breaks++
        return StreamMuxer.nextSource(p, s?.plus(turn))
    }

    private fun refuse(): Nothing = throw OutOfStep()

    companion object {
        /** One turn of the 33-bit clock of 90 kHz, about 26.5 hours. */
        private const val TURN_US = (1L shl 33) * 100 / 9

        /** As close as both tracks of a run begin and end. They are cut at whole frames, and sound and pictures differ in length. */
        private const val NEAR_US = 1_000_000L

        /** A step back this small is a few pictures or pieces of sound that overlap where two parts meet, not another run. */
        private const val SMALL_STEP_US = 250_000L

        /** Pictures it takes to know how far apart they usually are. */
        private const val ENOUGH = 3

        private const val ONE_SAMPLE_US = 40_000L

        /** Sound can start late, but two clocks further apart than this are two different clocks. */
        private const val RELATED_US = 60_000_000L

        /** What to add to [from] to bring it within half a turn of [to]: whole turns of the clock. */
        private fun turnsBetween(from: Long, to: Long): Long = Math.floorDiv(to - from + TURN_US / 2, TURN_US) * TURN_US

        /** True when the first picture and the first sound can be on one clock. */
        fun related(pictureUs: Long?, soundUs: Long?): Boolean = pictureUs == null || soundUs == null ||
            abs(soundUs + turnsBetween(soundUs, pictureUs) - pictureUs) <= RELATED_US
    }
}
