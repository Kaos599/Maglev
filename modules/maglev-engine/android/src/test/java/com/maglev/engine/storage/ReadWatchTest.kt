package com.maglev.engine.storage

import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.ParserException
import androidx.media3.common.PlaybackException
import androidx.media3.datasource.DataSourceException
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorInput
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.EOFException
import java.io.IOException

/** A file that Media3 stopped reading early never counts as read to its end, whatever it reads after that. */
class ReadWatchTest {
    /** Each read of the file does the next of [steps]. */
    private class Steps(vararg steps: () -> Int) : Extractor {
        private val next = steps.iterator()
        override fun sniff(input: ExtractorInput): Boolean = true
        override fun init(output: ExtractorOutput) {}
        override fun read(input: ExtractorInput, seekPosition: PositionHolder): Int = next.next()()
        override fun seek(position: Long, timeUs: Long) {}
        override fun release() {}
    }

    private val goOn = { Extractor.RESULT_CONTINUE }
    private val move = { Extractor.RESULT_SEEK }
    private val end = { Extractor.RESULT_END_OF_INPUT }

    /** What the extractor reads from. Media3 makes a new one for each place in the file. */
    private fun place(): ExtractorInput = DefaultExtractorInput(DataReader { _, _, _ -> C.RESULT_END_OF_INPUT }, 0, 0)

    private fun said(watch: ReadWatch): String? =
        assertThrows(StreamMuxer.MuxException::class.java) { watch.check("cut short") }.message

    @Test fun runningOutOfMemoryIsRememberedThoughReadingGoesOnToTheEnd() {
        val watch = ReadWatch()
        val file = watch.over(Steps(goOn, { throw OutOfMemoryError() }, goOn, end))
        val here = place()
        file.read(here, PositionHolder())
        assertThrows(OutOfMemoryError::class.java) { file.read(here, PositionHolder()) }
        repeat(2) { file.read(here, PositionHolder()) }
        assertEquals(StreamMuxer.NO_MEMORY, said(watch))
    }

    /** What Media3 read half before memory ran out makes no sense to it afterwards, and it may say that the video is broken. */
    @Test fun whatGoesWrongAfterMemoryRanOutIsPutDownToMemory() {
        val watch = ReadWatch()
        val file = watch.over(Steps({ throw OutOfMemoryError() }))
        val broken = IllegalStateException("Invalid Nal units")
        assertSame(broken, watch.reasonFor(broken))
        assertThrows(OutOfMemoryError::class.java) { file.read(place(), PositionHolder()) }
        assertEquals(StreamMuxer.NO_MEMORY, watch.reasonFor(broken).message)
    }

    @Test fun aMoveInTheFileThatFailedIsNotTheEnd() {
        val watch = ReadWatch()
        val file = watch.over(Steps(move, end))
        val here = place()
        file.read(here, PositionHolder())
        assertEquals("nothing was read after the move", "cut short", said(watch))
        file.read(here, PositionHolder())
        assertEquals("still in the old place", "cut short", said(watch))
    }

    @Test fun aFileReadToItsEndIsWhole() {
        val watch = ReadWatch()
        val file = watch.over(Steps(goOn, move, goOn, end))
        val here = place()
        repeat(2) { file.read(here, PositionHolder()) }
        val there = place()
        repeat(2) { file.read(there, PositionHolder()) }
        watch.check("cut short")
    }

    /** A bad block on an SD card. Everything behind it is missing, however near the end it is. */
    @Test fun aPlaceTheStorageCannotReadIsNotTheEnd() {
        val watch = ReadWatch()
        val here = DefaultExtractorInput(
            DataReader { _, _, _ -> throw DataSourceException(IOException("read failed: EIO"), PlaybackException.ERROR_CODE_IO_UNSPECIFIED) }, 0, 100,
        )
        val file = watch.over(Steps(goOn, { here.readFully(ByteArray(8), 0, 8); Extractor.RESULT_CONTINUE }, end))
        file.read(here, PositionHolder())
        assertThrows(DataSourceException::class.java) { file.read(here, PositionHolder()) }
        file.read(here, PositionHolder())
        assertEquals("cut short", said(watch))
    }

    /** The last sample of a file can be cut off, or be no sample at all. Such a file still plays, so it is joined as far as it goes. */
    @Test fun aFileThatEndsInTheMiddleOfASampleIsJoinedAsFarAsItGoes() {
        val here = place()
        val cutOff = { here.readFully(ByteArray(8), 0, 8); Extractor.RESULT_CONTINUE }
        val garbage = { throw ParserException.createForMalformedContainer("not a sample", null) }
        val endings: List<Pair<() -> Int, Class<out IOException>>> =
            listOf(cutOff to EOFException::class.java, garbage to ParserException::class.java)
        for ((last, error) in endings) {
            val watch = ReadWatch()
            val file = watch.over(Steps(goOn, last))
            file.read(here, PositionHolder())
            assertThrows(error) { file.read(here, PositionHolder()) }
            watch.check("cut short")
        }
    }

    @Test fun media3StillSeesTheRealExtractor() {
        val real = Steps()
        assertSame(real, ReadWatch().over(real).underlyingImplementation)
    }
}
