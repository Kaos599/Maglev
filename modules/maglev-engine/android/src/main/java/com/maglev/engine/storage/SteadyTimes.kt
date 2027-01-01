package com.maglev.engine.storage

import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.SniffFailure
import androidx.media3.extractor.TrackOutput
import java.io.IOException
import kotlin.math.abs

/**
 * Reads an MPEG-TS file and mends the time of a lone picture or packet of sound that an encoder stamped wrong.
 *
 * One sample far off the line, with the next ones back on it, is no break in the clock. [StreamClock] only sees one sample at a
 * time and would wait for the other track to jump as well, which it never does. So a sample that is off the line is held back
 * here until what follows tells which of the two it was. Everything else passes through at once and untouched.
 *
 * Only what Media3 notes about a sample is held (a few numbers); its bytes are passed on as they come.
 */
internal class SteadyTimes(private val extractor: Extractor, private val sound: SoundSetup) : Extractor {
    private val tracks = ArrayList<Track>()

    override fun init(output: ExtractorOutput) = extractor.init(object : ExtractorOutput {
        override fun track(id: Int, type: Int): TrackOutput {
            val out = output.track(id, type)
            return if (type == C.TRACK_TYPE_VIDEO || type == C.TRACK_TYPE_AUDIO) Track(out, type == C.TRACK_TYPE_VIDEO).also { tracks.add(it) } else out
        }

        override fun endTracks() = output.endTracks()
        override fun seekMap(seekMap: SeekMap) = output.seekMap(seekMap)
    })

    override fun read(input: ExtractorInput, seekPosition: PositionHolder): Int {
        val result = try {
            extractor.read(input, seekPosition)
        } catch (e: IOException) {
            // Media3 takes that for the end of the file, so what was held back has to come out now.
            for (t in tracks) t.ended()
            throw e
        }
        if (sound.startUs == null) sound.startUs = sound.clock.lastAdjustedTimestampUs.takeIf { it != C.TIME_UNSET }
        if (result == Extractor.RESULT_END_OF_INPUT) for (t in tracks) t.ended()
        return result
    }

    override fun seek(position: Long, timeUs: Long) {
        for (t in tracks) t.forget()
        extractor.seek(position, timeUs)
    }

    override fun sniff(input: ExtractorInput): Boolean = extractor.sniff(input)
    override fun getSniffFailureDetails(): List<SniffFailure> = extractor.sniffFailureDetails
    override fun release() = extractor.release()
    override fun getUnderlyingImplementation(): Extractor = extractor.underlyingImplementation

    /** [end] is where its bytes end in the track; samples with the same [packet] got their time from the same stamp. */
    private class Sample(
        val timeUs: Long, val flags: Int, val size: Int, val end: Long, val crypto: TrackOutput.CryptoData?, val packet: Long,
    )

    private inner class Track(private val out: TrackOutput, private val picture: Boolean) : TrackOutput {
        private var bytes = 0L

        /** The samples off the line, all of one packet, and behind them those that came since and are on it. */
        private val odd = ArrayList<Sample>()
        private val since = ArrayList<Sample>()

        /** The latest time on the line, the latest in [since], and how many steps forward of which length led there. */
        private var latest = 0L
        private var front = 0L
        private var steps = 0
        private var stepsUs = 0L

        override fun format(format: Format) {
            asTheyCame()
            out.format(format)
        }

        override fun durationUs(durationUs: Long) = out.durationUs(durationUs)

        override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, part: Int): Int =
            out.sampleData(input, length, allowEndOfInput, part).also { if (it > 0) bytes += it }

        override fun sampleData(data: ParsableByteArray, length: Int, part: Int) {
            out.sampleData(data, length, part)
            bytes += length
        }

        override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
            // Sound of another kind doesn't say where its packets begin.
            if (!picture && !sound.reading) return out.sampleMetadata(timeUs, flags, size, offset, cryptoData)
            take(Sample(timeUs, flags, size, bytes - offset, cryptoData, if (picture) timeUs else sound.packets))
        }

        private fun take(s: Sample) {
            if (odd.isEmpty()) {
                if (steps < ENOUGH || abs(s.timeUs - latest) <= limit()) pass(s) else {
                    odd.add(s)
                    front = latest
                }
                return
            }
            if (since.isEmpty() && s.packet == odd[0].packet) {
                odd.add(s)
                return
            }
            val fromLine = abs(s.timeUs - front)
            if (fromLine > limit() || fromLine >= abs(s.timeUs - odd.last().timeUs)) {
                // It goes on from there: a break in the clock, or a pause. Pictures shown before the pause can be stored behind it.
                asTheyCame()
                return take(s)
            }
            since.add(s)
            front = maxOf(front, s.timeUs)
            if (!picture || since.distinctBy { it.packet }.size >= SHUFFLED) mend(since[0].timeUs)
        }

        private fun limit() = maxOf(MIN_ODD_US, ODD_STEPS * stepsUs / maxOf(steps, 1))

        /** On the line: counts for what a usual step is. */
        private fun pass(s: Sample, timeUs: Long = s.timeUs) {
            give(s, timeUs)
            if (timeUs <= latest && steps > 0) return
            if (steps > 0) stepsUs += timeUs - latest
            steps++
            latest = timeUs
        }

        private fun give(s: Sample, timeUs: Long) = out.sampleMetadata(timeUs, s.flags, s.size, (bytes - s.end).toInt(), s.crypto)

        private fun asTheyCame() {
            if (odd.isEmpty()) return
            for (s in odd + since) give(s, s.timeUs)
            latest = odd.last().timeUs
            forgetHeld()
        }

        /** Puts the stray samples between the line and [next], where no other picture is likely to be. */
        private fun mend(next: Long) {
            val line = latest
            odd.forEachIndexed { i, s ->
                give(s, line + if (picture) (next - line) * 3 / 10 else (next - line) * (i + 1) / (odd.size + 1))
            }
            val rest = since.toList()
            forgetHeld()
            for (s in rest) pass(s)
        }

        /** Nothing follows any more. A last picture that is far ahead is one after a pause; time doesn't run backwards. */
        fun ended() {
            if (odd.isEmpty()) return
            if (odd[0].timeUs > latest) return asTheyCame()
            if (since.isNotEmpty()) return mend(since[0].timeUs)
            val step = stepsUs / steps
            odd.forEachIndexed { i, s -> pass(s, latest + if (picture && i > 0) 0L else step) }
            forgetHeld()
        }

        fun forget() {
            forgetHeld()
            steps = 0
            stepsUs = 0L
        }

        private fun forgetHeld() {
            odd.clear()
            since.clear()
        }
    }

    private companion object {
        /** Steps it takes to know how long a usual one is. */
        const val ENOUGH = 16

        /** Off the line is this many usual steps, and never less than a quarter of a second. */
        const val ODD_STEPS = 20
        const val MIN_ODD_US = 250_000L

        /** H.264 and H.265 store a picture at most 16 places before those that are shown ahead of it. */
        const val SHUFFLED = 17
    }
}
