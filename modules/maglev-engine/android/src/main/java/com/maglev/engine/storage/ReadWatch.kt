package com.maglev.engine.storage

import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SniffFailure

/**
 * Notices that Media3 stopped reading a file before its end.
 *
 * `MediaExtractorCompat` treats whatever goes wrong while it reads samples as the end of the file, running out of memory too
 * (`MediaExtractorCompatInternal.advanceToSampleOrEndOfInput`, 1.11.1). Near the end of a long video that looks like a video
 * that is whole, so it would be saved cut short and its parts deleted. This stands between Media3 and the extractors
 * it reads with, and remembers. Ask [check] before the output counts as whole.
 *
 * Other read errors stay the end of the file, as in Android's own extractor: a file whose last sample is cut off still plays.
 */
internal class ReadWatch {
    private var outOfMemory = false
    private var stopped = false

    /** What the extractor read from when it asked to go on somewhere else in the file; null once it did. */
    private var left: ExtractorInput? = null

    fun over(extractor: Extractor): Extractor = Watched(extractor)

    /** Throws when the file wasn't read to its end; [otherwise] is the message when memory was not seen to be the reason. */
    fun check(otherwise: String) {
        if (outOfMemory) throw StreamMuxer.NoMemory()
        // The move to that other place failed. Media3 opens the file again there, outside the extractor.
        if (stopped || left != null) throw StreamMuxer.MuxException(otherwise)
    }

    /** Every function is passed on by hand: `by` would leave out those the Java interface has a default for. */
    private inner class Watched(private val extractor: Extractor) : Extractor {
        override fun read(input: ExtractorInput, seekPosition: PositionHolder): Int {
            if (left === input) stopped = true
            left = null
            val result = try {
                extractor.read(input, seekPosition)
            } catch (e: OutOfMemoryError) {
                outOfMemory = true
                throw e
            }
            if (result == Extractor.RESULT_SEEK) left = input
            return result
        }

        override fun sniff(input: ExtractorInput): Boolean = extractor.sniff(input)
        override fun getSniffFailureDetails(): List<SniffFailure> = extractor.sniffFailureDetails
        override fun init(output: ExtractorOutput) = extractor.init(output)
        override fun seek(position: Long, timeUs: Long) = extractor.seek(position, timeUs)
        override fun release() = extractor.release()
        override fun getUnderlyingImplementation(): Extractor = extractor.underlyingImplementation
    }
}
