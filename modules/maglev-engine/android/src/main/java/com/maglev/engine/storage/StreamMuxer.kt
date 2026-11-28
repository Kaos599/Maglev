package com.maglev.engine.storage

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.File
import java.io.FileInputStream
import java.nio.ByteBuffer

/**
 * Joins the video part and the audio part of a saved HLS or DASH stream into one mp4, without re-encoding.
 * The parts are MPEG-TS or fragmented MP4 files that Rust wrote by
 * concatenating segments; `MediaExtractor` reads both. Blocking: call it on an IO thread.
 *
 * Output goes to `<output>.mux.tmp` first and is renamed when the muxer has stopped cleanly. The temp file is
 * deleted on any failure. Nothing here logs a path or a link.
 */
object StreamMuxer {
    /** A failure with a message that is safe to hand to Rust (no paths, no links). */
    class MuxException(message: String) : Exception(message)

    private const val MIN_SAMPLE_BUFFER = 4 * 1024 * 1024

    /** Which extractor feeds the muxer next: the one whose next sample is earlier. -1 means that one has ended. */
    internal fun nextSource(videoTimeUs: Long, audioTimeUs: Long): Source = when {
        videoTimeUs < 0 && audioTimeUs < 0 -> Source.NONE
        audioTimeUs < 0 -> Source.VIDEO
        videoTimeUs < 0 -> Source.AUDIO
        videoTimeUs <= audioTimeUs -> Source.VIDEO
        else -> Source.AUDIO
    }

    internal enum class Source { VIDEO, AUDIO, NONE }

    /** Both tracks start at the same instant in the output: the earlier first sample becomes time zero. */
    internal fun timeBase(firstVideoUs: Long, firstAudioUs: Long): Long {
        val known = listOf(firstVideoUs, firstAudioUs).filter { it >= 0 }
        return known.minOrNull() ?: 0L
    }

    /** Rotation in degrees if the format has a valid one (0, 90, 180, 270), else null. */
    internal fun validRotation(degrees: Int?): Int? = degrees?.takeIf { it == 0 || it == 90 || it == 180 || it == 270 }

    private fun firstTrack(ex: MediaExtractor, prefix: String): Int {
        for (i in 0 until ex.trackCount) {
            val mime = ex.getTrackFormat(i).getString(MediaFormat.KEY_MIME) ?: continue
            if (mime.startsWith(prefix)) return i
        }
        return -1
    }

    /**
     * Remuxes [video] and [audio] into [output]. Throws [MuxException] when the parts can't be read or written.
     * [output] must not exist.
     */
    fun mux(video: File, audio: File?, output: File) {
        if (audio == null) {
            muxCombined(video, output)
            return
        }
        if (output.exists()) throw MuxException("The output file already exists")
        val tmp = File(output.parentFile, output.name + ".mux.tmp")
        tmp.delete()
        var muxer: MediaMuxer? = null
        var started = false
        val vx = MediaExtractor()
        val ax = MediaExtractor()
        try {
            FileInputStream(video).use { vin ->
                FileInputStream(audio).use { ain ->
                    // The extractor keeps its own handle; the descriptors may be closed after the call.
                    vx.setDataSource(vin.fd)
                    ax.setDataSource(ain.fd)
                }
            }
            val vIdx = firstTrack(vx, "video/")
            val aIdx = firstTrack(ax, "audio/")
            if (vIdx < 0) throw MuxException("The video part has no video track")
            if (aIdx < 0) throw MuxException("The audio part has no audio track")
            vx.selectTrack(vIdx)
            ax.selectTrack(aIdx)
            val vFormat = vx.getTrackFormat(vIdx)
            val aFormat = ax.getTrackFormat(aIdx)

            val m = MediaMuxer(tmp.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            muxer = m
            // Only when the stream says so ("rotation-degrees" is MediaFormat.KEY_ROTATION, API 23).
            val rotation = validRotation(if (vFormat.containsKey("rotation-degrees")) vFormat.getInteger("rotation-degrees") else null)
            if (rotation != null && rotation != 0) m.setOrientationHint(rotation)
            val vTrack = m.addTrack(vFormat)
            val aTrack = m.addTrack(aFormat)
            m.start()
            started = true

            val base = timeBase(vx.sampleTime, ax.sampleTime)
            var capacity = MIN_SAMPLE_BUFFER
            for (f in listOf(vFormat, aFormat)) {
                if (f.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) capacity = maxOf(capacity, f.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE))
            }
            val buf = ByteBuffer.allocate(capacity)
            val info = MediaCodec.BufferInfo()
            while (true) {
                val source = nextSource(vx.sampleTime, ax.sampleTime)
                if (source == Source.NONE) break
                val ex = if (source == Source.VIDEO) vx else ax
                val track = if (source == Source.VIDEO) vTrack else aTrack
                buf.clear()
                val size = ex.readSampleData(buf, 0)
                if (size < 0) {
                    // This extractor has nothing more; the loop moves on to the other one.
                    ex.unselectTrack(if (source == Source.VIDEO) vIdx else aIdx)
                    continue
                }
                val flags = if (ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
                info.set(0, size, maxOf(0L, ex.sampleTime - base), flags)
                m.writeSampleData(track, buf, info)
                ex.advance()
            }
            m.stop()
            started = false
            m.release()
            muxer = null
            if (!tmp.renameTo(output)) throw MuxException("Couldn't move the joined file into place")
        } catch (e: MuxException) {
            cleanup(muxer, started, tmp)
            throw e
        } catch (t: Throwable) {
            cleanup(muxer, started, tmp)
            // The class name only: a platform message can carry a path.
            throw MuxException("The platform couldn't join the parts (${t.javaClass.simpleName})")
        } finally {
            try { vx.release() } catch (_: Throwable) {}
            try { ax.release() } catch (_: Throwable) {}
        }
    }

    /** Include every A/V track, while leaving ancillary timed metadata outside the MP4. */
    internal fun avTrackIndices(mimes: List<String?>): List<Int> = mimes.indices.filter { i ->
        mimes[i]?.let { it.startsWith("video/") || it.startsWith("audio/") } == true
    }

    internal class SampleCoverage(indices: Collection<Int>) {
        private val pending = indices.toMutableSet()

        fun requireReadable(size: Int) {
            if (size < 0) throw MuxException("A downloaded track couldn't be read")
        }

        fun written(track: Int, size: Int) {
            if (size > 0) pending.remove(track)
        }

        fun requireComplete() {
            if (pending.isNotEmpty()) throw MuxException("A downloaded track has no readable samples")
        }
    }

    private fun adtsFormat(format: MediaFormat, config: AdtsAac.Config) {
        if (format.getInteger(MediaFormat.KEY_SAMPLE_RATE) != config.sampleRate || format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) != config.channelCount) {
            throw MuxException("The downloaded AAC audio format changed")
        }
        val asc = config.audioSpecificConfig()
        val csd = format.getByteBuffer("csd-0")
        if (csd != null && (csd.limit() < 2 || csd.get(0) != asc[0] || csd.get(1) != asc[1])) {
            throw MuxException("The downloaded AAC audio has unsupported codec configuration")
        }
        if (csd == null) {
            format.setByteBuffer("csd-0", ByteBuffer.wrap(asc))
        }
        format.setInteger(MediaFormat.KEY_IS_ADTS, 0)
    }

    /** One MPEG-TS input may contain both video and audio. No samples are decoded or re-encoded. */
    private fun muxCombined(input: File, output: File) {
        if (output.exists()) throw MuxException("The output file already exists")
        val tmp = File(output.parentFile, output.name + ".mux.tmp")
        tmp.delete()
        val ex = MediaExtractor()
        var muxer: MediaMuxer? = null
        var started = false
        try {
            FileInputStream(input).use { ex.setDataSource(it.fd) }
            val formats = (0 until ex.trackCount).map { ex.getTrackFormat(it) }
            val mimes = formats.map { it.getString(MediaFormat.KEY_MIME) }
            val indices = avTrackIndices(mimes)
            if (indices.none { mimes[it]?.startsWith("video/") == true }) throw MuxException("The video part has no video track")
            val adts = HashMap<Int, AdtsAac.Config>()
            val inferredRaw = HashSet<Int>()
            val first by lazy { ByteBuffer.allocate(MIN_SAMPLE_BUFFER) }
            // ESQueue may expose one PES containing many ADTS frames as an extractor sample.
            // Inspect before addTrack so the output keeps ASC, never the transport-framing hint.
            for (index in indices.filter { mimes[it] == "audio/mp4a-latm" }) {
                val format = formats[index]
                val hasAdtsHint = format.containsKey(MediaFormat.KEY_IS_ADTS)
                val declaredAdts = hasAdtsHint && format.getInteger(MediaFormat.KEY_IS_ADTS) != 0
                if (hasAdtsHint && !declaredAdts) continue
                val probe = MediaExtractor()
                try {
                    FileInputStream(input).use { probe.setDataSource(it.fd) }
                    probe.selectTrack(index)
                    var size = 0
                    var empty = 0
                    while (size == 0 && empty < 64) {
                        first.clear()
                        size = probe.readSampleData(first, 0)
                        if (size < 0) throw MuxException("A downloaded track couldn't be read")
                        if (size == 0) {
                            empty++
                            if (!probe.advance()) break
                        }
                    }
                    if (size <= 0) throw MuxException("A downloaded track has no readable samples")
                    val batch = AdtsAac.parse(first, size)
                    if (declaredAdts && batch == null) throw MuxException("The downloaded AAC audio has invalid ADTS framing")
                    if (batch != null) {
                        adtsFormat(format, batch.config)
                        adts[index] = batch.config
                    } else {
                        inferredRaw.add(index)
                    }
                } finally {
                    try { probe.release() } catch (_: Throwable) {}
                }
            }
            val m = MediaMuxer(tmp.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            muxer = m
            val video = indices.first { mimes[it]?.startsWith("video/") == true }
            val vFormat = formats[video]
            val rotation = validRotation(if (vFormat.containsKey("rotation-degrees")) vFormat.getInteger("rotation-degrees") else null)
            if (rotation != null && rotation != 0) m.setOrientationHint(rotation)
            val tracks = HashMap<Int, Int>()
            var capacity = MIN_SAMPLE_BUFFER
            for (index in indices) {
                val format = formats[index]
                // Unsupported A/V fails the entire join; never silently discard it.
                tracks[index] = m.addTrack(format)
                ex.selectTrack(index)
                if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) capacity = maxOf(capacity, format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE))
            }
            m.start()
            started = true
            val base = maxOf(0L, ex.sampleTime)
            val buffer = ByteBuffer.allocate(capacity)
            val info = MediaCodec.BufferInfo()
            val coverage = SampleCoverage(indices)
            val clocks = adts.mapValues { AdtsAac.Clock(it.value.sampleRate) }.toMutableMap()
            while (ex.sampleTrackIndex >= 0) {
                val sourceTrack = ex.sampleTrackIndex
                val target = tracks[sourceTrack] ?: throw MuxException("The downloaded stream has an unexpected track")
                buffer.clear()
                val size = ex.readSampleData(buffer, 0)
                coverage.requireReadable(size)
                if (size == 0) {
                    ex.advance()
                    continue
                }
                if (ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_ENCRYPTED != 0) throw MuxException("The downloaded stream is protected")
                val flags = if (ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
                val timestamp = maxOf(0L, ex.sampleTime - base)
                val config = adts[sourceTrack]
                val batch = if (config != null && size > 0) AdtsAac.parse(buffer, size, config) else null
                if (batch != null) {
                    val times = clocks.getValue(sourceTrack).timestamps(timestamp, batch.frames.size)
                    for ((i, frame) in batch.frames.withIndex()) {
                        info.set(frame.offset, frame.size, times[i], flags)
                        m.writeSampleData(target, buffer, info)
                    }
                } else {
                    if (sourceTrack in inferredRaw && size > 0 && AdtsAac.parse(buffer, size) != null) {
                        throw MuxException("The downloaded AAC audio changed its framing")
                    }
                    info.set(0, size, timestamp, flags)
                    m.writeSampleData(target, buffer, info)
                }
                coverage.written(sourceTrack, size)
                ex.advance()
            }
            coverage.requireComplete()
            // MPEG4Writer otherwise guesses the final duration from the previous sample interval.
            for ((sourceTrack, clock) in clocks) {
                info.set(0, 0, clock.endUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                m.writeSampleData(tracks.getValue(sourceTrack), buffer, info)
            }
            m.stop()
            started = false
            m.release()
            muxer = null
            if (!tmp.renameTo(output)) throw MuxException("Couldn't move the joined file into place")
        } catch (e: MuxException) {
            cleanup(muxer, started, tmp)
            throw e
        } catch (t: Throwable) {
            cleanup(muxer, started, tmp)
            throw MuxException("The platform couldn't join the parts (${t.javaClass.simpleName})")
        } finally {
            try { ex.release() } catch (_: Throwable) {}
        }
    }

    private fun cleanup(muxer: MediaMuxer?, started: Boolean, tmp: File) {
        if (muxer != null) {
            try { if (started) muxer.stop() } catch (_: Throwable) {}
            try { muxer.release() } catch (_: Throwable) {}
        }
        tmp.delete()
    }
}
