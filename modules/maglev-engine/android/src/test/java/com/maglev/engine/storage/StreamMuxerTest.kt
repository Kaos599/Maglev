package com.maglev.engine.storage

import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.mp4.Track
import com.google.common.primitives.ImmutableLongArray.of
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import kotlin.math.abs
import kotlin.math.roundToLong
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** The pure decisions of the muxer. The platform classes themselves need a device. */
class StreamMuxerTest {
    @Test fun hybridFilesCannotReceiveTheDelayTwice() {
        fun box(name: String, data: ByteArray) =
            ByteBuffer.allocate(data.size + 8).putInt(data.size + 8).put(name.toByteArray()).put(data).array()
        fun init(count: Int): ByteBuffer {
            val sizes = box("stsz", ByteBuffer.allocate(12).putInt(8, count).array())
            val table = box("stbl", sizes)
            return ByteBuffer.wrap(box("moov", box("trak", box("mdia", box("minf", table)))))
        }
        assertTrue(StreamMuxer.emptyInit(init(0)))
        assertFalse(StreamMuxer.emptyInit(init(1)))
        assertFalse(StreamMuxer.emptyInit(init(0).apply { limit(limit() - 1) }))
        assertFalse(StreamMuxer.emptyInit(init(0).apply { putInt(8, 0) }))
        assertFalse(StreamMuxer.emptyInit(ByteBuffer.wrap(box("moov", byteArrayOf()))))
    }

    @Test fun fragmentedExtractorAppliesTheDelayOnceAndPreservesTheTrack() {
        val extractor = StreamMuxer.TimedFragments { true }
        val video = Track.Builder().setId(7).setType(C.TRACK_TYPE_VIDEO).setFormat(Format.Builder().build())
            .setMovieTimescale(1000).setTimescale(12288)
            .setEditListDurations(of(500L, 0L)).setEditListMediaTimes(of(-1L, 0L)).build()
        assertTrue(StreamMuxer.TimedFragments { false }.modifyTrack(video) === video)
        val edited = requireNotNull(extractor.modifyTrack(video))
        assertEquals(of(-6144L), edited.editListMediaTimes)
        assertEquals(of(0L), edited.editListDurations)
        assertEquals(7, edited.id)
        assertTrue(edited.format === video.format)
        assertTrue(extractor.modifyTrack(edited) === edited)
        val primed = video.buildUpon().setType(C.TRACK_TYPE_AUDIO)
            .setEditListDurations(of(0L)).setEditListMediaTimes(of(1024L)).build()
        assertTrue(extractor.modifyTrack(primed) === primed)
    }

    @Test fun fragmentedVideoKeepsTheInitialEmptyEditInTrackTicks() {
        fun delay(scale: Long = 12288, movie: Long = 1000, pause: Long = 500) =
            StreamMuxer.initialDelayTicks(of(pause, 0L), of(-1L, 0L), scale, movie)
        assertEquals(6144L, delay())
        assertEquals(2070L, delay(90000, pause = 23))
        assertNull(delay(scale = 1000, pause = 1))
        assertNull(delay(pause = 86400000L))
        assertNull(delay(movie = 0))
        assertNull(delay(scale = 0))
        assertNull(delay(pause = Long.MAX_VALUE))
        assertNull(delay(pause = -1))
        assertNull(StreamMuxer.initialDelayTicks(of(0L), of(1024L), 48000, 1000))
        assertNull(StreamMuxer.initialDelayTicks(of(500L, 0L), of(-1L, 42L), 12288, 1000))
        assertNull(StreamMuxer.initialDelayTicks(of(500L, 3000L), of(-1L, 0L), 12288, 1000))
        assertNull(StreamMuxer.initialDelayTicks(null, null, 12288, 1000))
    }

    private fun nal(header: Int) = byteArrayOf(0, 0, 1, header.toByte(), 0x50)

    @Test fun separateDelimitersAndSetupTravelWithThePictureEvenAtEndOfInput() {
        val avc = StreamMuxer.AvcSamples()
        val aud = byteArrayOf(0) + nal(9)
        val setup = nal(0x67) + nal(0x68) + nal(6)
        val picture = nal(0x65) + nal(0x65)
        val reused = ByteBuffer.wrap(aud.copyOf())
        assertNull(avc.take(reused))
        reused.array().fill(0)
        assertNull(avc.take(ByteBuffer.wrap(setup)))
        assertArrayEquals(aud + setup + picture, avc.take(ByteBuffer.wrap(picture))!!.bytes())
        assertNull(avc.take(ByteBuffer.wrap(aud)))
        // No next delimiter or sentinel to trigger a flush. The final picture must already be written.
        assertArrayEquals(aud + nal(0x41), avc.take(ByteBuffer.wrap(nal(0x41)))!!.bytes())
    }

    @Test fun completePicturesRemainSeparateWithOrWithoutDelimiters() {
        val avc = StreamMuxer.AvcSamples()
        for (picture in listOf(nal(9) + nal(6) + nal(5), nal(1), nal(1) + nal(1))) {
            assertArrayEquals(picture, avc.take(ByteBuffer.wrap(picture))!!.bytes())
        }
        assertNull(avc.take(ByteBuffer.wrap(nal(9))))
    }

    @Test fun escapedStartCodeAndStaleBytesBeyondTheLimitAreNotSlices() {
        val avc = StreamMuxer.AvcSamples()
        val prefix = nal(6) + byteArrayOf(0, 0, 3, 1, 5)
        val buffer = ByteBuffer.wrap(prefix + nal(1))
        buffer.limit(prefix.size)
        assertNull(avc.take(buffer))
        assertArrayEquals(prefix + nal(5), avc.take(ByteBuffer.wrap(nal(5)))!!.bytes())
    }

    @Test(expected = StreamMuxer.MuxException::class)
    fun endlessPrefixCannotGrowWithoutBound() {
        val avc = StreamMuxer.AvcSamples()
        val block = nal(6) + ByteArray(65536)
        repeat(32) { avc.take(ByteBuffer.wrap(block)) }
    }

    private fun ByteBuffer.bytes() = ByteArray(remaining()).also { get(it) }

    @Test fun aStreamIsRewrappedOnlyForTheVideoAndSoundAnMp4PlaysEverywhere() {
        assertTrue(StreamMuxer.canRewrap("video/avc", "audio/mp4a-latm"))
        assertTrue(StreamMuxer.canRewrap("video/hevc", "audio/mp4a-latm"))
        // A stream with no sound track is rewrapped as picture only.
        assertTrue(StreamMuxer.canRewrap("video/avc", null))
        // Anything else stays the `.ts` it downloaded as.
        assertFalse(StreamMuxer.canRewrap("video/avc", "audio/ac3"))
        assertFalse(StreamMuxer.canRewrap("video/avc", "audio/mpeg"))
        assertFalse(StreamMuxer.canRewrap("video/mpeg2", "audio/mp4a-latm"))
        assertFalse(StreamMuxer.canRewrap(null, "audio/mp4a-latm"))
    }

    @Test fun aSplicedInBreakInTheTimestampsStopsTheRewrap() {
        // The first sample of a track can be anywhere.
        assertFalse(StreamMuxer.timeJumps(Long.MIN_VALUE, 90_000_000_000))
        // Reordered frames step back a little; that is normal.
        assertFalse(StreamMuxer.timeJumps(10_000_000, 9_900_000))
        assertFalse(StreamMuxer.timeJumps(10_000_000, 10_040_000))
        // An ad break restarts the clock, or jumps it far ahead.
        assertTrue(StreamMuxer.timeJumps(10_000_000, 100_000))
        assertTrue(StreamMuxer.timeJumps(10_000_000, 60_000_000))
    }

    @Test fun jumpLimitsIncludeTheirEndpointsAndDoNotWrapNearTheClockLimits() {
        assertFalse(StreamMuxer.timeJumps(1_000_000, 0))
        assertTrue(StreamMuxer.timeJumps(1_000_001, 0))
        assertFalse(StreamMuxer.timeJumps(0, 10_000_000))
        assertTrue(StreamMuxer.timeJumps(0, 10_000_001))
        assertFalse(StreamMuxer.timeJumps(Long.MAX_VALUE - 1, Long.MAX_VALUE))
        assertTrue(StreamMuxer.timeJumps(Long.MAX_VALUE, -1))
        assertTrue(StreamMuxer.timeJumps(Long.MIN_VALUE, C.TIME_UNSET))
        assertTrue(StreamMuxer.timeJumps(0, Long.MIN_VALUE))
    }

    @Test fun onlySamplesThatTheMp4WriterCanKeepCountTowardsCompletion() {
        assertFalse(StreamMuxer.keepSample(0, StreamMuxer.Source.AUDIO, 0, false))
        assertFalse(StreamMuxer.keepSample(1, StreamMuxer.Source.VIDEO, 0, false))
        assertTrue(StreamMuxer.keepSample(1, StreamMuxer.Source.AUDIO, 0, false))
        assertTrue(StreamMuxer.keepSample(1, StreamMuxer.Source.VIDEO, 0, true))
        assertTrue(StreamMuxer.keepSample(1, StreamMuxer.Source.VIDEO, 1, false))
    }

    @Test fun clockResetsAndUnrepresentableOffsetsCannotBecomeZeroDurationSamples() {
        assertEquals(1400L, StreamMuxer.sampleOffset(-1400, -1400, 0))
        assertEquals(0L, StreamMuxer.sampleOffset(0, 0, -1400))
        assertThrows(StreamMuxer.MuxException::class.java) { StreamMuxer.sampleOffset(0, 8_000_000, 0) }
        assertThrows(StreamMuxer.MuxException::class.java) {
            StreamMuxer.sampleOffset(-1400, Long.MIN_VALUE, Long.MAX_VALUE)
        }
    }

    @Test fun sparseVideoCanHoldAFrameDuringASeparateTrackJoin() {
        assertEquals(20_000_000L, StreamMuxer.sampleOffset(0, 0, 20_000_000, rewrap = false))
        assertThrows(StreamMuxer.MuxException::class.java) {
            StreamMuxer.sampleOffset(0, 0, 20_000_000, rewrap = true)
        }
    }

    @Test fun durationChecksUseTheFirstUsableSampleOnEachTracksClock() {
        assertTrue(StreamMuxer.endsTooEarly(90_000_000, 60_000_000, firstUs = 60_000_000))
        assertFalse(StreamMuxer.endsTooEarly(55_000_000, 60_000_000, firstUs = -5_000_000))
        assertTrue(StreamMuxer.endsTooEarly(Long.MAX_VALUE, 60_000_000, firstUs = -5_000_000))
    }

    @Test fun earlierSampleGoesFirst() {
        assertEquals(StreamMuxer.Source.VIDEO, StreamMuxer.nextSource(100, 200))
        assertEquals(StreamMuxer.Source.AUDIO, StreamMuxer.nextSource(300, 200))
        assertEquals(StreamMuxer.Source.VIDEO, StreamMuxer.nextSource(200, 200))
    }

    @Test fun anEndedSourceLetsTheOtherFinish() {
        assertEquals(StreamMuxer.Source.AUDIO, StreamMuxer.nextSource(null, 500))
        assertEquals(StreamMuxer.Source.VIDEO, StreamMuxer.nextSource(500, null))
        assertEquals(StreamMuxer.Source.NONE, StreamMuxer.nextSource(null, null))
    }

    @Test fun aNegativeSampleTimeIsNotTheEnd() {
        // AAC priming and B-frame offsets give a first sample just below zero.
        assertEquals(StreamMuxer.Source.AUDIO, StreamMuxer.nextSource(0, -1_400))
        assertEquals(StreamMuxer.Source.VIDEO, StreamMuxer.nextSource(-5_000, 0))
        assertEquals(-1_400L, StreamMuxer.timeBase(0, -1_400))
    }

    @Test fun theEarlierFirstSampleBecomesTimeZero() {
        assertEquals(1_400_000L, StreamMuxer.timeBase(1_500_000, 1_400_000))
        assertEquals(1_500_000L, StreamMuxer.timeBase(1_500_000, null))
        assertEquals(0L, StreamMuxer.timeBase(null, null))
    }

    @Test fun aPartThatStopsWellShortOfItsDeclaredLengthIsCutOff() {
        assertTrue(StreamMuxer.endsTooEarly(Long.MIN_VALUE, 60_000_000))
        assertTrue(StreamMuxer.endsTooEarly(30_000_000, 60_000_000))
        assertFalse(StreamMuxer.endsTooEarly(59_900_000, 60_000_000))
        assertFalse(StreamMuxer.endsTooEarly(1_000_000, null))
        assertFalse(StreamMuxer.endsTooEarly(0, 0))
    }

    @Test fun aFullDiskIsRecognisedThroughTheCauseChain() {
        assertTrue(StreamMuxer.isOutOfSpace(RuntimeException("x", java.io.IOException("write failed: ENOSPC (No space left on device)"))))
        assertFalse(StreamMuxer.isOutOfSpace(java.io.IOException("Permission denied")))
    }

    @Test fun aJoinIsNotStartedWithoutRoomForItsFile() {
        val gb = 1024L * 1024 * 1024
        assertFalse(StreamMuxer.roomForDirect(10 * gb, 10 * gb))
        assertTrue(StreamMuxer.roomForDirect(10 * gb, 10 * gb + gb / 5))
        // A folder Android can't measure is tried as before.
        assertTrue(StreamMuxer.roomForDirect(10 * gb, null))
    }

    @Test fun roomForAJoinThroughAppStorageKeepsSomeToSpare() {
        val gb = 1024L * 1024 * 1024
        assertFalse(StreamMuxer.roomForWork(gb, 2 * gb + 40 * 1024 * 1024, 100 * gb, 0, 100 * gb))
        assertTrue(StreamMuxer.roomForWork(gb, 3 * gb, 100 * gb, 0, 100 * gb))
    }

    @Test fun h264FromAnyContainerIsWrittenWithLengthPrefixes() {
        // Media3's extractors give start-code (Annex B) samples for mp4, fMP4, WebM and MPEG-TS alike.
        val sps = byteArrayOf(0, 0, 0, 1, 0x67, 0x64, 0x00, 0x1F, 0xAC.toByte(), 0xD9.toByte(), 0x40, 0x50, 0x05, 0xBB.toByte(), 0x01, 0x10, 0, 0, 3, 0, 0x10, 0, 0, 3, 3, 0xC0.toByte(), 0xF1.toByte(), 0x83.toByte(), 0x19, 0x60)
        val pps = byteArrayOf(0, 0, 0, 1, 0x68, 0xEB.toByte(), 0xE3.toByte(), 0xCB.toByte(), 0x22, 0xC0.toByte())
        val format = androidx.media3.common.Format.Builder()
            .setSampleMimeType("video/avc").setWidth(1280).setHeight(720)
            .setInitializationData(listOf(sps, pps)).build()
        val file = java.io.File.createTempFile("annexb", ".mp4")
        try {
            java.io.FileOutputStream(file).use { out ->
                val muxer = StreamMuxer.newMuxer(out)
                val track = muxer.addTrack(format)
                val nal = byteArrayOf(0x65, 1, 2, 3, 4, 5)
                val sample = java.nio.ByteBuffer.wrap(byteArrayOf(0, 0, 0, 1) + nal)
                muxer.writeSampleData(track, sample, androidx.media3.muxer.BufferInfo(0, sample.remaining(), 1))
                try {
                    muxer.finish()
                    muxer.close()
                } catch (e: RuntimeException) {
                    throw AssertionError("close failed: $e at ${e.stackTrace.take(6).joinToString(" | ")} cause=${e.cause}", e)
                }
            }
            val bytes = file.readBytes()
            assertTrue("no mdat box", indexOf(bytes, "mdat".toByteArray()) > 0)
            val prefixed = byteArrayOf(0, 0, 0, 6, 0x65, 1, 2, 3, 4, 5)
            val startCode = byteArrayOf(0, 0, 0, 1, 0x65, 1, 2, 3, 4, 5)
            assertTrue("the sample must start with a 4-byte length", indexOf(bytes, prefixed) >= 0)
            assertEquals("a start code must not reach the file", -1, indexOf(bytes, startCode))
        } finally {
            file.delete()
        }
    }

    private fun indexOf(haystack: ByteArray, needle: ByteArray): Int {
        outer@ for (i in 0..haystack.size - needle.size) {
            for (j in needle.indices) if (haystack[i + j] != needle[j]) continue@outer
            return i
        }
        return -1
    }

    @Test fun onlyRealRotationsAreApplied() {
        assertEquals(90, StreamMuxer.validRotation(90))
        assertEquals(0, StreamMuxer.validRotation(0))
        assertNull(StreamMuxer.validRotation(45))
        assertNull(StreamMuxer.validRotation(null))
    }

    // ---- what Mp4Muxer takes -------------------------------------------------------------------------------

    @Test fun commonPicturesAndAacJoin() {
        assertTrue(StreamMuxer.canJoin("video/avc", "audio/mp4a-latm"))
        assertTrue(StreamMuxer.canJoin("video/hevc", "audio/mp4a-latm"))
        assertTrue(StreamMuxer.canJoin("video/x-vnd.on2.vp9", "audio/mp4a-latm"))
        assertTrue(StreamMuxer.canJoin("video/av01", "audio/mp4a-latm"))
        assertTrue(StreamMuxer.canJoin("VIDEO/AVC", "audio/mp4a-latm"))
    }

    @Test fun formatsTheMuxerCannotWriteAreRefused() {
        assertFalse(StreamMuxer.canJoin("video/x-vnd.on2.vp8", "audio/mp4a-latm"))
        assertFalse(StreamMuxer.canJoin("video/dolby-vision", "audio/mp4a-latm"))
        assertFalse(StreamMuxer.canJoin("video/avc", "audio/vorbis"))
        assertFalse(StreamMuxer.canJoin("video/avc", "audio/ac3"))
        assertFalse(StreamMuxer.canJoin(null, "audio/mp4a-latm"))
        assertFalse(StreamMuxer.canJoin("video/avc", null))
    }

    @Test fun opusFollowsTheSwitchThatTracksTheMedia3Fix() {
        assertEquals(StreamMuxer.OPUS_IN_MP4, StreamMuxer.canJoin("video/x-vnd.on2.vp9", "audio/opus"))
        assertEquals(StreamMuxer.OPUS_IN_MP4, StreamMuxer.canExtractAudio("audio/opus"))
        assertTrue(StreamMuxer.canExtractAudio("audio/mp4a-latm"))
        assertFalse(StreamMuxer.canExtractAudio("audio/vorbis"))
    }

    @Test fun everythingAcceptedIsSomethingMp4MuxerListsAsSupported() {
        val video = listOf("video/avc", "video/hevc", "video/x-vnd.on2.vp9", "video/av01")
        val audio = listOf("audio/mp4a-latm", "audio/opus")
        for (v in video) assertTrue(v, androidx.media3.muxer.Mp4Muxer.SUPPORTED_VIDEO_SAMPLE_MIME_TYPES.contains(v))
        for (a in audio) assertTrue(a, androidx.media3.muxer.Mp4Muxer.SUPPORTED_AUDIO_SAMPLE_MIME_TYPES.contains(a))
    }

    @Test fun ytDlpCodecNamesMapToTheSameRule() {
        assertTrue(StreamMuxer.canJoinCodecs("avc1.640028", "mp4a.40.2"))
        assertTrue(StreamMuxer.canJoinCodecs("vp09.00.40.08", "mp4a.40.2"))
        assertTrue(StreamMuxer.canJoinCodecs("av01.0.08M.08", "mp4a.40.2"))
        assertTrue(StreamMuxer.canJoinCodecs("hvc1.1.6.L93", "mp4a.40.2"))
        assertEquals(StreamMuxer.OPUS_IN_MP4, StreamMuxer.canJoinCodecs("vp09.00.40.08", "opus"))
        assertFalse(StreamMuxer.canJoinCodecs("vp8", "mp4a.40.2"))
        assertFalse(StreamMuxer.canJoinCodecs("vp09.02.50.10", "mp4a.40.2"))
        assertFalse(StreamMuxer.canJoinCodecs("vp09.01.40.08", "mp4a.40.2"))
        assertFalse(StreamMuxer.canJoinCodecs("avc1.640028", "mp4a.69"))
        assertFalse(StreamMuxer.canJoinCodecs("avc1.640028", "mp4a.a5"))
        assertFalse(StreamMuxer.canJoinCodecs("none", "mp4a.40.2"))
        assertFalse(StreamMuxer.canJoinCodecs(null, null))
    }

    // ---- messages --------------------------------------------------------------------------------------------

    @Test fun platformFailuresReadAsPlainEnglish() {
        assertEquals("Couldn't join the video and audio. Try again.", StreamMuxer.failedMessage(extractAudio = false))
        assertEquals("Couldn't take the sound from this video. Try again.", StreamMuxer.failedMessage(extractAudio = true))
        for (m in listOf(StreamMuxer.failedMessage(false), StreamMuxer.failedMessage(true), StreamMuxer.CANT_JOIN)) {
            assertFalse(m, m.contains("Exception") || m.contains("("))
        }
    }

    // ---- reading the parts -----------------------------------------------------------------------------------

    @Test fun vp9SetupGetsALevelForThePictureSize() {
        val hd = StreamMuxer.vp9Setup(1920, 1080)
        val uhd = StreamMuxer.vp9Setup(3840, 2160)
        assertEquals(12, hd.size)
        assertEquals(40.toByte(), hd[5])
        assertEquals(50.toByte(), uhd[5])
        assertEquals(8.toByte(), uhd[8])
        assertEquals(51.toByte(), StreamMuxer.vp9Setup(3840, 2160, 60f)[5])
        assertEquals(2.toByte(), StreamMuxer.vp9Setup(1920, 1080, 30f, 10)[2])
    }

    @Test fun onlyPlainAndTenBitHdrVp9AreJoined() {
        assertTrue(StreamMuxer.vp9Joinable(0, 8))
        assertTrue(StreamMuxer.vp9Joinable(2, 10))
        assertFalse(StreamMuxer.vp9Joinable(2, 12))
        assertFalse(StreamMuxer.vp9Joinable(2, 8))
        assertFalse(StreamMuxer.vp9Joinable(0, 10))
        assertFalse(StreamMuxer.vp9Joinable(1, 8))
        assertFalse(StreamMuxer.vp9Joinable(3, 10))
    }

    @Test fun vp9BitDepthTrustsTheStreamThenTheHdrTransfer() {
        assertEquals(10, StreamMuxer.vp9BitDepth(10, null))
        // The extractor says 8 when nothing states a depth; a PQ or HLG picture is still 10-bit.
        assertEquals(10, StreamMuxer.vp9BitDepth(8, androidx.media3.common.C.COLOR_TRANSFER_ST2084))
        assertEquals(10, StreamMuxer.vp9BitDepth(null, androidx.media3.common.C.COLOR_TRANSFER_HLG))
        assertEquals(8, StreamMuxer.vp9BitDepth(8, androidx.media3.common.C.COLOR_TRANSFER_SDR))
        assertEquals(8, StreamMuxer.vp9BitDepth(-1, null))
        assertEquals(12, StreamMuxer.vp9BitDepth(12, null))
    }

    @Test fun vp9SetupDataStatesItsProfileAndDepthInBothForms() {
        // The WebM form Maglev fills in for a file with none.
        assertEquals(0 to 8, StreamMuxer.vp9ProfileAndDepth(StreamMuxer.vp9Setup(1920, 1080)))
        assertEquals(2 to 10, StreamMuxer.vp9ProfileAndDepth(StreamMuxer.vp9Setup(3840, 2160, 60f, 10)))
        // The mp4 form (vpcC: version 1, flags, profile 2, level 51, 10 bit with 4:2:0 and limited range, then colour codes).
        val vpcC = byteArrayOf(1, 0, 0, 0, 2, 51, 0xA2.toByte(), 9, 16, 9, 0, 0)
        assertEquals(2 to 10, StreamMuxer.vp9ProfileAndDepth(vpcC))
        assertNull(StreamMuxer.vp9ProfileAndDepth(null))
        assertNull(StreamMuxer.vp9ProfileAndDepth(byteArrayOf(1, 1)))
        assertNull(StreamMuxer.vp9ProfileAndDepth(byteArrayOf(9, 9, 9, 9, 9)))
    }
}
/**
 * Picture and sound of a stream stay together, whatever its clock does where adverts are spliced in. The streams are made here,
 * sample by sample, and read by the extractors a join reads with.
 */
class StreamClockTest {
    /**
     * Left to itself, Media3 reads Build.FINGERPRINT to find out whether it runs in a test, and the stub of the platform has null
     * there, which it never is on a phone. In a test it lets no read go past the end, so that is what is set here.
     */
    @Before fun noReadPastTheEnd() = ParsableByteArray.setShouldEnforceLimitOnLegacyMethods(true)

    // ---- streams made of times alone -------------------------------------------------------------------------

    private val second = 1_000_000L
    private val frame = second / 25
    private val sound = 1024 * second / 48_000
    private val turn = (1L shl 33) * 100 / 9

    /** Pictures from [from] to [to] seconds, stored as encoders do: one ahead, then the two shown before it. */
    private fun pictures(from: Double, to: Double, step: Long = frame): List<Long> {
        val n = ((to - from) * second / step).roundToLong().toInt()
        val order = ArrayList<Int>().apply {
            add(0)
            var i = 1
            while (i < n) {
                val last = minOf(i + 2, n - 1)
                add(last)
                for (b in i until last) add(b)
                i = last + 1
            }
        }
        return order.map { (from * second).toLong() + it * step }
    }

    private fun sounds(from: Double, to: Double): List<Long> =
        List(((to - from) * second / sound).toInt()) { (from * second).toLong() + it * sound }

    private class Joined(val clock: StreamClock, val pictures: List<Long>, val sounds: List<Long>) {
        /** The longest time nothing is shown or nothing is heard. */
        val longestPicture = pictures.sorted().zipWithNext { a, b -> b - a }.max()
        val longestSound = sounds.zipWithNext { a, b -> b - a }.maxOrNull() ?: 0L
    }

    /** What writeJoin does with the times of the samples. Every picture must get a time of its own, and sound runs forward. */
    private fun join(pictures: List<Long>, sounds: List<Long>, strict: Boolean = true, key: (Int) -> Boolean = { it == 0 }): Joined {
        val clock = StreamClock(strict)
        val shown = ArrayList<Long>()
        val heard = ArrayList<Long>()
        var p = 0
        var s = 0
        while (true) {
            val source = clock.next(pictures.getOrNull(p), sounds.getOrNull(s), p < pictures.size && key(p))
            if (source == StreamMuxer.Source.NONE) break
            val video = source == StreamMuxer.Source.VIDEO
            val t = if (video) pictures[p++] else sounds[s++]
            val at = clock.place(source, t)
            if (clock.leaveOut(source, t) || (!video && StreamMuxer.playedAlready(heard.lastOrNull() ?: Long.MIN_VALUE, at))) continue
            (if (video) shown else heard).add(at)
            clock.wrote(source, t)
        }
        assertEquals("two pictures at one time", shown.size, shown.toSet().size)
        assertTrue("sound goes back", heard.zipWithNext().all { (a, b) -> b > a })
        return Joined(clock, shown, heard)
    }

    private fun refused(pictures: List<Long>, sounds: List<Long>, strict: Boolean = true) {
        val e = assertThrows(StreamMuxer.MuxException::class.java) { join(pictures, sounds, strict) }
        assertEquals(StreamMuxer.CANT_JOIN, e.message)
    }

    private fun assertNear(what: String, expected: Double, us: Long) =
        assertTrue("$what: $us µs, not $expected s", abs(us - expected * second) < 0.1 * second)

    @Test fun aStreamWithoutABreakKeepsItsTimes() {
        val j = join(pictures(10.0, 16.0), sounds(10.5, 16.0))
        assertEquals(0, j.clock.breaks)
        assertEquals(pictures(0.0, 6.0), j.pictures)
        assertEquals("sound that starts late stays late", second / 2, j.sounds.first())
    }

    @Test fun aClockThatJumpsGoesOnWhereTheRunBeforeItEnded() {
        for ((name, second) in listOf("starts over" to 0.0, "jumps ahead" to 300.0, "jumps back" to 2.0, "goes back a day" to 90_000.0)) {
            val first = if (name == "jumps back") 100.0 else if (name == "goes back a day") 95_000.0 else 0.0
            val j = join(pictures(first, first + 6) + pictures(second, second + 6), sounds(first, first + 6) + sounds(second, second + 6))
            assertEquals(name, 1, j.clock.breaks)
            assertEquals(name, 300, j.pictures.size)
            assertNear("$name, the end", 12.0, j.pictures.max())
            assertTrue("$name: the picture stands still", j.longestPicture < 2 * frame + sound)
            assertTrue("$name: silence", j.longestSound < 3 * sound)
        }
    }

    @Test fun anAdvertShorterThanASecondIsARunOfItsOwn() {
        // In front of the show, and in the middle of it.
        val before = join(pictures(0.0, 0.8) + pictures(0.0, 6.0), sounds(0.0, 0.8) + sounds(0.0, 6.0))
        assertEquals(1, before.clock.breaks)
        assertNear("the end", 6.8, before.pictures.max())
        val between = join(
            pictures(5.0, 9.0) + pictures(0.0, 0.8) + pictures(9.0, 13.0), sounds(5.0, 9.0) + sounds(0.0, 0.8) + sounds(9.0, 13.0),
        )
        assertEquals(2, between.clock.breaks)
        assertNear("the end", 8.8, between.pictures.max())
        assertTrue(between.longestPicture < 2 * frame + sound)
    }

    @Test fun bothTracksGetTheSameMove() {
        // The tracks are cut at slightly different times, and in the second run the sound starts half a second late.
        val j = join(pictures(10.0, 14.0) + pictures(0.0, 4.0), sounds(10.0, 14.3) + sounds(0.5, 4.0))
        val secondPicture = j.pictures[100]
        val secondSound = j.sounds[sounds(10.0, 14.3).size]
        assertEquals(second / 2, secondSound - secondPicture)
        assertNear("no picture over the end of the sound", 14.3 - 10.0, secondPicture)
    }

    @Test fun severalBreaksAndATurnOfTheClock() {
        val day = turn / second.toDouble()
        val runs = listOf(100.0 to 4.0, 0.0 to 3.0, 50.0 to 0.8, day - 2 to 4.0, 1000.0 to 3.0, 0.2 to 0.8, 5.0 to 4.0)
        // Each file counts the turns by itself, so the sound can be a whole turn away from the picture.
        val j = join(runs.flatMap { (at, long) -> pictures(at, at + long) }, runs.flatMap { (at, long) -> sounds(at, at + long) }.map { it + turn })
        assertEquals(6, j.clock.breaks)
        assertNear("the end", runs.sumOf { it.second }, j.pictures.max())
        assertTrue(j.longestPicture < 2 * frame + sound)
    }

    @Test fun onlyOneTrackPastTheTurnOfTheClock() {
        val edge = turn / second.toDouble()
        val j = join(pictures(edge - 0.1, edge + 6), sounds(0.0, 6.0))
        assertNear("the sound", 0.1, j.sounds.first())
        assertEquals(0L, j.pictures.first())
        assertTrue(StreamClock.related(turn - second, second))
        assertFalse("two clocks that have nothing to do with each other", StreamClock.related(0, 500 * second))
    }

    @Test fun aBreakInOneTrackAloneIsRefused() {
        val whole = 12.0
        refused(pictures(0.0, 6.0) + pictures(0.0, 6.0), sounds(0.0, whole))
        refused(pictures(0.0, 6.0) + pictures(300.0, 306.0), sounds(0.0, whole))
        refused(pictures(0.0, whole), sounds(0.0, 6.0) + sounds(0.0, 6.0))
        refused(pictures(0.0, whole), sounds(0.0, 6.0) + sounds(300.0, 306.0))
        // An advert that brings no sound: the sound would play over it, too early from there on.
        refused(pictures(10.0, 14.0) + pictures(0.0, 3.0) + pictures(14.0, 18.0), sounds(10.0, 14.0) + sounds(14.0, 18.0))
    }

    @Test fun aPauseInOneTrackIsNoBreak() {
        val silence = join(pictures(0.0, 40.0), sounds(0.0, 5.0) + sounds(35.0, 40.0))
        assertEquals(0, silence.clock.breaks)
        assertNear("the sound is back", 35.0, silence.sounds[sounds(0.0, 5.0).size])
        val slides = join(pictures(0.0, 60.0, 15 * second), sounds(0.0, 60.0))
        assertEquals(0, slides.clock.breaks)
        assertEquals(15 * second, slides.longestPicture)
        // Slides five seconds apart while the sound is quiet: nothing happens for seconds on end, and that is how it should be.
        val quiet = join(pictures(0.0, 60.0, 5 * second), sounds(0.0, 11.0) + sounds(41.0, 60.0))
        assertEquals(0, quiet.clock.breaks)
        assertNear("the last slide", 55.0, quiet.pictures.max())
    }

    @Test fun soundThatEndsBeforeABreakLeavesTheOtherRunsAlone() {
        val j = join(pictures(0.0, 20.0) + pictures(0.0, 6.0), sounds(0.0, 12.0) + sounds(0.0, 6.0))
        assertNear("the second run", 20.0, j.pictures[500])
        assertNear("its sound", 20.0, j.sounds[sounds(0.0, 12.0).size])
        // And for good: the last run is an advert without sound.
        assertNear("the end", 26.0, join(pictures(0.0, 20.0) + pictures(0.0, 6.0), sounds(0.0, 12.0)).pictures.max())
    }

    @Test fun aPictureFromBeforeTheCutIsLeftOut() {
        // The second run starts with a key frame at 50 and two pictures shown before it, made from what was cut away.
        val cut = listOf(50 * second, 50 * second - 2 * frame, 50 * second - frame) + pictures(50.04, 54.0)
        val j = join(pictures(0.0, 4.0) + cut, sounds(0.0, 4.0) + sounds(50.0, 54.0))
        assertEquals(100 + cut.size - 2, j.pictures.size)
    }

    @Test fun aStreamWithoutSound() {
        val j = join(pictures(0.0, 6.0) + pictures(300.0, 306.0), emptyList())
        assertNear("the end", 12.0, j.pictures.max())
        val short = join(pictures(0.0, 0.8) + pictures(0.0, 6.0), emptyList(), key = { it == 0 || it == 20 })
        assertNear("the end", 6.8, short.pictures.max())
        // One picture says nothing about how far apart they are, so it is not guessed.
        refused(pictures(0.0, 45.0, 15 * second), emptyList())
    }

    @Test fun aLongPauseOfOneTrackIsKeptWhereOnlyTheJoinMakesAVideo() {
        // The last picture stands still after the sound has ended; then the same with the tracks the other way round.
        val still = pictures(0.0, 20.0) + pictures(45.0, 50.0)
        assertNear("the end", 50.0, join(still, sounds(0.0, 30.0), strict = false).pictures.max())
        refused(still, sounds(0.0, 30.0))
        val quiet = sounds(0.0, 25.0) + sounds(40.0, 50.0)
        assertNear("the end", 50.0, join(pictures(0.0, 20.0), quiet, strict = false).sounds.last())
        refused(pictures(0.0, 20.0), quiet)
        // One slide every 12 seconds, and sound that starts after the third.
        val slides = join(pictures(0.0, 60.0, 12 * second), sounds(40.0, 60.0), strict = false)
        assertEquals(0, slides.clock.breaks)
        assertNear("the sound", 40.0, slides.sounds.first())
        // It may have been a jump after all, and then nothing behind another one fits.
        refused(pictures(40.0, 44.0) + pictures(300.0, 304.0) + pictures(0.0, 4.0), sounds(40.0, 46.0), strict = false)
    }

    @Test fun aPartSentTwiceInOneTrackIsWrittenOnce() {
        val p = pictures(0.0, 30.0)
        val s = sounds(0.0, 30.0)
        val twice = join(p, sounds(0.0, 12.0) + sounds(6.0, 30.0), strict = false)
        assertNear("the end", 30.0, twice.sounds.last())
        assertTrue(twice.longestSound < 2 * sound)
        assertEquals(p.size, twice.pictures.size)
        assertNear("the end", 30.0, join(pictures(0.0, 12.0) + pictures(6.0, 30.0), s, strict = false).pictures.max())
        // The same step back, but no copy: half of the sound would be missing, or it was never there before.
        refused(p, sounds(0.0, 15.0) + sounds(0.0, 15.0), strict = false)
        refused(pictures(10.0, 18.0), sounds(10.0, 14.0) + sounds(0.0, 3.0) + sounds(14.0, 18.0), strict = false)
        refused(p, sounds(0.0, 12.0) + sounds(6.0, 30.0))
    }

    @Test fun overlappingSoundIsPlayedOnce() {
        val j = join(pictures(0.0, 8.0), sounds(0.0, 4.5) + sounds(4.0, 8.0))
        assertEquals(0, j.clock.breaks)
        assertNear("the end", 8.0, j.sounds.last())
        assertTrue(j.longestSound < 2 * sound)
    }

    @Test fun aTrackThatWasNotReadToItsEndIsCutOffWithAndWithoutABreak() {
        val video = StreamMuxer.Source.VIDEO
        val audio = StreamMuxer.Source.AUDIO
        // Media3 gives the time from the first to the last clock in the file, a whole turn more when that is negative.
        val whole = join(pictures(300.0, 360.0) + pictures(10.0, 70.0), sounds(300.0, 360.0) + sounds(10.0, 70.0)).clock
        val length = (70 - 300) * second + turn
        for (source in listOf(video, audio)) for (oneFile in listOf(true, false)) {
            assertFalse(whole.endsTooEarly(source, length, oneFile))
            assertFalse(whole.endsTooEarly(source, null, oneFile))
            assertTrue(whole.endsTooEarly(source, length + 30 * second, oneFile))
        }
        // The sound of one file stops in the first run. In a file of its own it may simply be that long.
        val half = join(pictures(0.0, 60.0) + pictures(0.0, 60.0), sounds(0.0, 60.0)).clock
        assertTrue(half.endsTooEarly(audio, 60 * second, oneFile = true))
        assertFalse(half.endsTooEarly(audio, 60 * second, oneFile = false))
        assertFalse(half.endsTooEarly(video, 60 * second, oneFile = true))
        val plain = join(pictures(1000.0, 1030.0), sounds(1000.0, 1030.0)).clock
        assertFalse(plain.endsTooEarly(video, 30 * second, oneFile = false))
        assertTrue(plain.endsTooEarly(video, 60 * second, oneFile = false))
        assertFalse("30 s before the first key frame", plain.endsTooEarly(video, 60 * second, oneFile = false, startUs = 970 * second))
        assertTrue("a first stamp that is wrong", plain.endsTooEarly(video, 60 * second, oneFile = false, startUs = 0))
    }

    // ---- MPEG-TS and tagged AAC, read by Media3 ----------------------------------------------------------------

    private val sps = byteArrayOf(0, 0, 0, 1, 0x67, 0x64, 0x00, 0x1F, 0xAC.toByte(), 0xD9.toByte(), 0x40, 0x50, 0x05, 0xBB.toByte(), 0x01, 0x10, 0, 0, 3, 0, 0x10, 0, 0, 3, 3, 0xC0.toByte(), 0xF1.toByte(), 0x83.toByte(), 0x19, 0x60)
    private val pps = byteArrayOf(0, 0, 0, 1, 0x68, 0xEB.toByte(), 0xE3.toByte(), 0xCB.toByte(), 0x22, 0xC0.toByte())
    private val picture = byteArrayOf(0, 0, 0, 1, 9, 0x10) + sps + pps + byteArrayOf(0, 0, 0, 1, 0x65, 0x88.toByte(), 0x84.toByte(), 1, 2, 3, 4, 5)

    /** One ADTS frame: AAC-LC, [rate] as its index (3 is 48 kHz, 4 is 44.1 kHz). */
    private fun adts(rate: Int = 3, channels: Int = 2): ByteArray {
        val size = 40
        return byteArrayOf(
            0xFF.toByte(), 0xF1.toByte(), (0x40 or (rate shl 2) or (channels shr 2)).toByte(), ((channels and 3) shl 6).toByte(),
            (size shr 3).toByte(), ((size and 7) shl 5 or 0x1F).toByte(), 0xFC.toByte(),
        ) + ByteArray(size - 7) { 1 }
    }

    private fun packet(pid: Int, start: Boolean, count: Int, data: ByteArray, pcr: Long? = null): ByteArray {
        val room = 184 - data.size
        val head = byteArrayOf(0x47, ((if (start) 0x40 else 0) or (pid shr 8)).toByte(), pid.toByte(), ((if (room > 0) 0x30 else 0x10) or (count and 15)).toByte())
        if (room == 0) return head + data
        val field = ByteArray(room) { 0xFF.toByte() }
        field[0] = (room - 1).toByte()
        if (room > 1) field[1] = if (pcr != null) 0x10 else 0
        if (pcr != null) ByteBuffer.wrap(field, 2, 6).putInt((pcr shr 1).toInt()).putShort((((pcr and 1) shl 15) or 0x7E00).toShort())
        return head + field + data
    }

    private fun table(pid: Int, body: ByteArray): ByteArray {
        val size = body.size - 3 + 4
        body[1] = (0xB0 or (size shr 8)).toByte()
        body[2] = size.toByte()
        val crc = androidx.media3.common.util.Util.crc32(body, 0, body.size, -1)
        val section = byteArrayOf(0) + body + ByteBuffer.allocate(4).putInt(crc).array()
        return packet(pid, true, 0, section + ByteArray(184 - section.size) { 0xFF.toByte() })
    }

    /** An MPEG-TS file with one track: [times] are the clock of each sample in ticks of 90 kHz. */
    private fun ts(type: Int, times: List<Long>, sample: (Int) -> ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(table(0, byteArrayOf(0, 0, 0, 0, 1, 0xC1.toByte(), 0, 0, 0, 1, 0xF0.toByte(), 0)))
        out.write(table(0x1000, byteArrayOf(2, 0, 0, 0, 1, 0xC1.toByte(), 0, 0, 0xE1.toByte(), 0, 0xF0.toByte(), 0, type.toByte(), 0xE1.toByte(), 0, 0xF0.toByte(), 0)))
        times.forEachIndexed { i, ticks ->
            val t = ticks and 0x1FFFFFFFFL
            val data = sample(i)
            val stamp = byteArrayOf((0x21 or ((t shr 29).toInt() and 14)).toByte(), (t shr 22).toByte(), ((t shr 14).toInt() or 1).toByte(), (t shr 7).toByte(), ((t shl 1).toInt() or 1).toByte())
            val length = if (type == 0x1B) 0 else 8 + data.size
            val pes = byteArrayOf(0, 0, 1, if (type == 0x1B) 0xE0.toByte() else 0xC0.toByte(), (length shr 8).toByte(), length.toByte(), 0x80.toByte(), 0x80.toByte(), 5) + stamp + data
            out.write(packet(0x100, true, i, pes, t))
        }
        return out.toByteArray()
    }

    private fun from(bytes: ByteArray, at: Int = 0): DefaultExtractorInput {
        var p = at
        val reader = DataReader { buffer, offset, length ->
            val n = minOf(length, bytes.size - p)
            if (n <= 0) C.RESULT_END_OF_INPUT else {
                bytes.copyInto(buffer, offset, p, p + n)
                p += n
                n
            }
        }
        return DefaultExtractorInput(reader, at.toLong(), bytes.size.toLong())
    }

    /** The times of the samples [extractor] finds in [bytes], in microseconds. */
    private fun read(extractor: Extractor, bytes: ByteArray): List<Long> {
        val times = ArrayList<Long>()
        assertTrue("not recognised", extractor.sniff(from(bytes)))
        extractor.init(object : ExtractorOutput {
            override fun endTracks() {}
            override fun seekMap(seekMap: SeekMap) {}
            override fun track(id: Int, type: Int) = object : TrackOutput {
                override fun format(format: Format) {}
                override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, part: Int) = input.read(ByteArray(length), 0, length)
                override fun sampleData(data: ParsableByteArray, length: Int, part: Int) = data.skipBytes(length)
                override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
                    times.add(timeUs)
                }
            }
        })
        var input = from(bytes)
        val seek = PositionHolder()
        while (true) when (extractor.read(input, seek)) {
            Extractor.RESULT_SEEK -> input = from(bytes, seek.position.toInt())
            Extractor.RESULT_END_OF_INPUT -> return times
            else -> {}
        }
    }

    private fun us(ticks: Long) = ticks * 100 / 9

    @Test fun pictureAndSoundInFilesOfTheirOwnKeepTheClockTheyShare() {
        val pictures = List(30) { 900_000L + it * 3600 }
        val sounds = List(40) { 945_000L + it * 1920 }
        val p = read(StreamMuxer.clockedTs(SoundSetup()), ts(0x1B, pictures) { picture }).distinct()
        val s = read(StreamMuxer.clockedTs(SoundSetup()), ts(0x0F, sounds) { adts() })
        assertEquals(pictures.map(::us), p)
        assertEquals(sounds.map(::us), s)
        assertEquals("half a second late, as it was sent", second / 2, join(p, s).sounds.first())
    }

    @Test fun aTurnOfTheClockInsideAFileIsNoBreak() {
        val last = (1L shl 33) - 1920 * 10
        val s = read(StreamMuxer.clockedTs(SoundSetup()), ts(0x0F, List(40) { last + it * 1920 }) { adts() })
        assertEquals(40, s.size)
        assertTrue(s.zipWithNext().all { (a, b) -> abs(b - a - sound) <= 1 })
    }

    /** What a join reads of a stream with these times, in microseconds of its clock. */
    private fun steady(type: Int, times: List<Long>): List<Long> {
        val setup = SoundSetup()
        val read = read(SteadyTimes(StreamMuxer.clockedTs(setup), setup), ts(type, times) { if (type == 0x1B) picture else adts() })
        assertEquals("every sample comes out", read(StreamMuxer.clockedTs(SoundSetup()), ts(type, times) { if (type == 0x1B) picture else adts() }).size, read.size)
        return if (type == 0x1B) read.distinct() else read
    }

    @Test fun oneSampleStampedWrongIsPutBackInLine() {
        for ((type, step) in listOf(0x1B to 3600L, 0x0F to 1920L)) {
            val times = List(80) { 900_000L + it * step }
            for (wrong in listOf(900_000L + 90_000 * 60, 0L, times[40] - 90_000 * 4)) {
                val read = steady(type, times.mapIndexed { i, t -> if (i == 40) wrong else t })
                assertEquals(80, read.size)
                assertEquals(times.filterIndexed { i, _ -> i != 40 }.map(::us), read.filterIndexed { i, _ -> i != 40 })
                assertTrue("$type: ${read[40]}", read[40] > us(times[39]) && read[40] < us(times[41]))
            }
            // The last one of all.
            val last = steady(type, times.mapIndexed { i, t -> if (i == 79) 0L else t })
            assertTrue(abs(last.last() - us(times[79])) < 1000)
        }
    }

    @Test fun whatIsNoMistakeKeepsItsTime() {
        for ((type, step) in listOf(0x1B to 3600L, 0x0F to 1920L)) {
            val before = List(40) { 9_000_000L + it * step }
            // Back at a break, ahead after a pause, a pause with one sample behind it, and one sample alone between two pauses.
            for (after in listOf(List(40) { it * step }, List(40) { 10_800_000L + it * step }, listOf(10_800_000L), listOf(10_800_000L) + List(40) { 12_600_000L + it * step })) {
                assertEquals((before + after).map(::us), steady(type, before + after))
            }
        }
        // The first picture after a pause is stored ahead of two that are shown before the pause.
        val reordered = List(40) { 900_000L + it * 3600 } + listOf(1_800_000L, 900_000L + 40 * 3600, 900_000L + 41 * 3600) + List(20) { 1_800_000L + (it + 1) * 3600 }
        assertEquals(reordered.map(::us), steady(0x1B, reordered))
        // One picture a second, out of order, and one every ten seconds.
        val slow = listOf(0, 4, 2, 1, 3, 8, 6, 5, 7, 12, 10, 9, 11, 16, 14, 13, 15, 20, 18, 17, 19, 24, 22, 21, 23).map { it * 90_000L }
        assertEquals(slow.map(::us), steady(0x1B, slow))
        assertEquals(slow.map { us(it * 10) }, steady(0x1B, slow.map { it * 10 }))
    }

    @Test fun soundThatChangesItsSettingsIsNoticed() {
        val times = List(20) { it * 1920L }
        fun changed(sample: (Int) -> ByteArray) = SoundSetup().also { read(StreamMuxer.clockedTs(it), ts(0x0F, times, sample)) }.changed
        assertFalse(changed { adts() })
        assertTrue("another rate", changed { adts(rate = if (it < 10) 3 else 4) })
        assertTrue("another number of channels", changed { adts(channels = if (it < 10) 2 else 1) })
        val setup = SoundSetup()
        for (rate in listOf(5, 3, 3, 3, 4, 3, 3)) setup.frame(adts(rate), 0, 7)
        assertFalse("bytes that look like a header once", setup.changed)
    }

    private fun tag(ticks: Long, owner: String = "com.apple.streaming.transportStreamTimestamp"): ByteArray {
        val data = owner.toByteArray() + 0 + ByteBuffer.allocate(8).putLong(ticks).array()
        return "ID3".toByteArray() + byteArrayOf(4, 0, 0, 0, 0, 0, (data.size + 10).toByte()) +
            "PRIV".toByteArray() + byteArrayOf(0, 0, 0, data.size.toByte(), 0, 0) + data
    }

    private fun frames(n: Int, rate: Int = 3) = ByteArray(0).let { none -> (0 until n).fold(none) { all, _ -> all + adts(rate) } }

    @Test fun taggedSoundTakesItsTimeFromTheTags() {
        val edge = (1L shl 33) - 1920 * 5
        val setup = SoundSetup()
        val s = read(StampedAac(setup), tag(edge) + frames(10) + tag((edge + 19200) and 0x1FFFFFFFFL) + frames(10) + tag(900_000) + frames(10))
        val start = us(edge)
        assertEquals(30, s.size)
        for (i in 0 until 20) assertTrue("frame $i", abs(s[i] - start - i * sound) <= 20)
        assertTrue("the clock starts over", abs(Math.floorMod(s[20], turn) - 10 * second) <= 2)
        assertFalse(setup.changed)
    }

    @Test fun taggedSoundWithRubbishBetweenLosesNothing() {
        val rubbish = byteArrayOf(0, 0xFF.toByte(), 0xF1.toByte(), 'x'.code.toByte()) + "<html>ID".toByteArray()
        val s = read(StampedAac(SoundSetup()), tag(0) + frames(10) + rubbish + tag(19200) + frames(10))
        assertEquals(20, s.size)
        // The file was cut off inside its last frame, or inside a tag.
        assertEquals(9, read(StampedAac(SoundSetup()), (tag(0) + frames(10)).let { it.copyOf(it.size - 3) }).size)
        assertEquals(10, read(StampedAac(SoundSetup()), tag(0) + frames(10) + tag(19200).copyOf(30)).size)
        assertTrue(s.zipWithNext().all { (a, b) -> abs(b - a - sound) <= 20 })
        val setup = SoundSetup()
        read(StampedAac(setup), tag(0) + frames(10) + tag(0) + frames(10, rate = 4))
        assertTrue(setup.changed)
    }

    @Test fun tagsThatStandStillAreNoticed() {
        fun stuck(vararg tags: Long) = SoundSetup().also { read(StampedAac(it), tags.fold(ByteArray(0)) { all, t -> all + tag(t) + frames(10) }) }.stuck
        assertTrue(stuck(0, 0, 0))
        assertFalse(stuck(0, 19200, 38400))
    }

    @Test fun soundWithoutTheClockIsLeftToMedia3() {
        fun sniffs(bytes: ByteArray) = StampedAac(SoundSetup()).sniff(from(bytes))
        assertTrue(sniffs(tag(5) + frames(5)))
        assertFalse(sniffs(frames(5)))
        assertFalse(sniffs(tag(5, owner = "com.example.other") + frames(5)))
        assertNull(StampedAac.stampOf(tag(5, owner = "com.example.other")))
        assertEquals("33 bits", 5L, StampedAac.stampOf(tag((1L shl 40) + 5)))
    }

    @Test fun picturesOfAnotherSizeAreNoticed() {
        val small = StreamMuxer.pictureSetup("video/avc", ByteBuffer.wrap(picture))
        assertEquals(listOf<Number>(1280, 720), small!!.take(2))
        assertEquals("the setup alone", small, StreamMuxer.pictureSetup("video/avc", ByteBuffer.wrap(sps)))
        assertNull("a picture that brings no setup", StreamMuxer.pictureSetup("video/avc", ByteBuffer.wrap(byteArrayOf(0, 0, 1, 0x41, 1, 2) + sps)))
        val other = byteArrayOf(0, 0, 0, 1, 0x67, 0x42, 0xC0.toByte(), 0x0A, 0xDA.toByte(), 0x0A, 0x0D, 0xA1.toByte(), 0, 0, 3, 0, 1, 0, 0, 3, 0, 0x32, 0x0F, 0x12, 0x26, 0xA0.toByte())
        assertNotEquals(small, StreamMuxer.pictureSetup("video/avc", ByteBuffer.wrap(other)))
    }
}
