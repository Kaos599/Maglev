package com.maglev.engine.storage

import androidx.media3.common.Format
import androidx.media3.container.Mp4OrientationData
import androidx.media3.muxer.BufferInfo
import androidx.media3.muxer.Mp4Muxer
import androidx.media3.muxer.SeekableMuxerOutput
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.util.Random

/** The mp4 Maglev writes is the one Media3 writes, and stays right past the sizes and lengths Media3 is used for. */
class Mp4FileWriterTest {
    private class Sample(val track: Int, val us: Long, val key: Boolean, val bytes: ByteArray)

    private val sps = byteArrayOf(0, 0, 0, 1, 0x67, 0x64, 0x00, 0x1F, 0xAC.toByte(), 0xD9.toByte(), 0x40, 0x50, 0x05, 0xBB.toByte(), 0x01, 0x10, 0, 0, 3, 0, 0x10, 0, 0, 3, 3, 0xC0.toByte(), 0xF1.toByte(), 0x83.toByte(), 0x19, 0x60)
    private val pps = byteArrayOf(0, 0, 0, 1, 0x68, 0xEB.toByte(), 0xE3.toByte(), 0xCB.toByte(), 0x22, 0xC0.toByte())
    private val h264 = Format.Builder().setSampleMimeType("video/avc").setWidth(1280).setHeight(720).setInitializationData(listOf(sps, pps)).build()
    private val vp9 = Format.Builder().setSampleMimeType("video/x-vnd.on2.vp9").setWidth(1920).setHeight(1080)
        .setInitializationData(listOf(StreamMuxer.vp9Setup(1920, 1080, 60f))).build()
    private val aac = Format.Builder().setSampleMimeType("audio/mp4a-latm").setSampleRate(44_100).setChannelCount(2).setLanguage("de")
        .setInitializationData(listOf(byteArrayOf(0x12, 0x10))).build()

    /** Keeps what is written, except media past [keep] bytes, which only counts: 5 GB files fit in a test. */
    private class Sink(private val keep: Long = Long.MAX_VALUE) : SeekableMuxerOutput {
        val head = java.util.TreeMap<Long, ByteArray>()
        private var at = 0L
        private var length = 0L
        override fun write(src: ByteBuffer): Int {
            val n = src.remaining()
            if (at < keep || n < 64 * 1024) head[at] = ByteArray(n).also { src.get(it) } else src.position(src.limit())
            at += n
            length = maxOf(length, at)
            return n
        }
        override fun getPosition() = at
        override fun setPosition(position: Long) { at = position }
        override fun getSize() = length
        override fun truncate(size: Long) { length = size }
        override fun isOpen() = true
        override fun close() {}
        /** The last [n] bytes that came as small writes: the index. */
        fun from(position: Long): ByteArray {
            val o = ByteArrayOutputStream()
            for ((_, b) in head.tailMap(position)) o.write(b)
            return o.toByteArray()
        }
    }

    private fun file(write: (java.io.FileOutputStream) -> Unit): ByteArray {
        val f = java.io.File.createTempFile("mp4", ".mp4")
        try {
            java.io.FileOutputStream(f).use(write)
            return f.readBytes()
        } finally {
            f.delete()
        }
    }

    private fun ours(formats: List<Format>, samples: List<Sample>, rotation: Int = 0, audioLanguage: String? = null) = file { o ->
        Mp4FileWriter(SeekableMuxerOutput.of(o)).use { m ->
            m.rotation = rotation
            formats.forEach { m.addTrack(it, audioLanguage) }
            for (s in samples) m.writeSampleData(s.track, ByteBuffer.wrap(s.bytes), BufferInfo(s.us, s.bytes.size, if (s.key) 1 else 0))
            m.finish()
        }
    }

    private fun media3(formats: List<Format>, samples: List<Sample>, rotation: Int = 0) = file { o ->
        val m = Mp4Muxer.Builder(SeekableMuxerOutput.of(o)).setSampleBatchingEnabled(true).setSampleCopyingEnabled(true)
            .setAttemptStreamableOutputEnabled(false).build()
        if (rotation != 0) m.addMetadataEntry(Mp4OrientationData(rotation))
        formats.forEach { m.addTrack(it) }
        for (s in samples) m.writeSampleData(s.track, ByteBuffer.wrap(s.bytes), BufferInfo(s.us, s.bytes.size, if (s.key) 1 else 0))
        m.close()
    }

    private fun at(b: ByteArray, name: String, from: Int = 0): Int {
        val n = name.toByteArray()
        outer@ for (i in from..b.size - 4) {
            for (j in 0 until 4) if (b[i + j] != n[j]) continue@outer
            return i - 4
        }
        return -1
    }

    /** The two files are written a moment apart: the dates in their headers go. */
    private fun undated(b: ByteArray): ByteArray {
        for (name in listOf("mvhd", "tkhd", "mdhd")) {
            var i = at(b, name)
            while (i >= 0) {
                b.fill(0, i + 12, i + 20)
                i = at(b, name, i + 8)
            }
        }
        return b
    }

    private fun same(formats: List<Format>, samples: List<Sample>, rotation: Int = 0) =
        assertArrayEquals(undated(media3(formats, samples, rotation)), undated(ours(formats, samples, rotation)))

    private val random = Random(1125)
    private fun bytes(n: Int) = ByteArray(n).also { random.nextBytes(it) }

    private fun nal(size: Int): ByteArray = byteArrayOf(0, 0, 0, 1, 0x65) + ByteArray(size) { (1 + random.nextInt(200)).toByte() }

    private fun sound(seconds: Int, track: Int, startUs: Long = 0) =
        (0 until seconds * 44_100L / 1024).map { Sample(track, startUs + it * 1024 * 1_000_000 / 44_100, true, bytes(20 + random.nextInt(30))) }

    /** Times in whole milliseconds, as WebM has them. */
    private fun pictures(seconds: Int, track: Int) =
        (0 until seconds * 60).map { Sample(track, it * 1000L / 60 * 1000, it % 300 == 0, bytes(1 + random.nextInt(900))) }

    private fun merge(vararg t: List<Sample>) = t.toList().flatten().sortedBy { it.us }

    @Test fun aVideoWithSoundIsTheFileMedia3Writes() = same(listOf(vp9, aac), merge(pictures(40, 0), sound(40, 1)))

    /** Decode the three five-bit letters from each media header, including version 1 headers. */
    private fun languages(file: ByteArray): List<String> {
        val codes = mutableListOf<String>()
        var offset = at(file, "mdhd")
        while (offset >= 0) {
            val packed = ByteBuffer.wrap(file).getShort(offset + if (file[offset + 8].toInt() == 1) 40 else 28).toInt()
            codes += listOf(10, 5, 0).map { (96 + ((packed shr it) and 31)).toChar() }.joinToString("")
            offset = at(file, "mdhd", offset + 8)
        }
        return codes
    }

    @Test fun selectedLanguageOverridesOnlyTheSoundTrack() {
        val video = vp9.buildUpon().setLanguage("fr").build()
        val samples = merge(pictures(1, 0), sound(1, 1))
        val result = ours(listOf(video, aac), samples, audioLanguage = "pt-BR")
        assertEquals(listOf("fra", "por"), languages(result))
        assertArrayEquals(undated(media3(listOf(video, aac.buildUpon().setLanguage("pt").build()), samples)), undated(result))
    }

    @Test fun missingOrInvalidSelectionFallsBackToTheSourceThenUndetermined() {
        fun check(selected: String?, source: String?, expected: String) {
            val format = aac.buildUpon().setLanguage(source).build()
            assertEquals("$selected over $source", listOf(expected), languages(ours(listOf(format), sound(1, 0), audioLanguage = selected)))
        }
        check(null, null, "und")
        check("gu", "en", "guj")
        check("te", null, "tel")
        check("ml", null, "mal")
        check("mr", null, "mar")
        check("pa", null, "pan")
        check("ur", null, "urd")
        check("es", null, "spa")
        check("en", null, "eng")
        check("ar-EG", null, "ara")
        check("ta-IN", null, "tam")
        check("ja-JP", null, "jpn")
        check("ko", null, "kor")
        check("bn-BD", null, "ben")
        check("ru", null, "rus")
        check(null, "ar", "ara")
        check("hne", null, "hne")
        check("und", null, "und")
        check("und", "hi-IN", "hin")
        check("zz", "fr", "fra")
        check("not a tag", "de", "deu")
        check("GER", null, "deu")
        check("fre-CA", null, "fra")
        check("zh_Hant_TW", null, "zho")
        check("fil-PH", null, "fil")
        check(null, "zz", "und")
        check("en--US", null, "und")
    }

    @Test fun shuffledPicturesAreTheFileMedia3Writes() {
        // Groups of I P B B B in decode order, the picture times shuffled as an encoder with B-frames does, and a leading
        // pair shown before the key frame they follow.
        val order = listOf(4, 2, 1, 3)
        val v = ArrayList<Sample>()
        v += Sample(0, 80_000, true, nal(900))
        v += Sample(0, 0, false, nal(90))
        v += Sample(0, 40_000, false, nal(80))
        for (g in 0 until 400) for (o in order) v += Sample(0, 80_000 + (g * 4L + o) * 33_367, g % 25 == 0 && o == 4, nal(50) + nal(200 + random.nextInt(99)))
        val a = sound(50, 1)
        val both = ArrayList<Sample>()
        var i = 0
        for (s in v) {
            while (i < a.size && a[i].us <= s.us) both += a[i++]
            both += s
        }
        both += a.drop(i)
        same(listOf(h264, aac), both)
    }

    @Test fun aLateTrackARotationAndTinyFilesAreTheFilesMedia3Writes() {
        same(listOf(vp9, aac), merge(pictures(5, 0), sound(5, 1, startUs = 1_234_567)), rotation = 90)
        same(listOf(vp9, aac), merge(pictures(5, 0).map { Sample(0, it.us + 700_000, it.key, it.bytes) }, sound(5, 1)))
        for (n in 1..4) {
            same(listOf(aac), sound(5, 0).take(n))
            same(listOf(vp9, aac), merge(pictures(1, 0).take(n), sound(1, 1).take(n)))
        }
        // Pictures before the first key frame are left out, and a track that gets nothing isn't in the file.
        same(listOf(vp9, aac), pictures(3, 0).mapIndexed { i, s -> Sample(0, s.us, i == 50, s.bytes) })
        assertEquals(0, ours(listOf(vp9, aac), emptyList()).size)
    }

    @Test fun placesPastFourGigabytesAreRight() {
        val sink = Sink(keep = 4096)
        val m = Mp4FileWriter(sink)
        m.addTrack(vp9)
        val big = ByteBuffer.allocateDirect(5 * 1024 * 1024)
        for (i in 0 until 2100L) {
            big.clear()
            m.writeSampleData(0, big, BufferInfo(i * 1_000_000, big.remaining(), 1))
        }
        m.finish()
        val media = 2100L * 5 * 1024 * 1024
        val end = sink.size
        val ftyp = 28
        val index = sink.from(ftyp + 16 + media)
        assertEquals(end, ftyp + 16 + media + index.size)
        assertEquals("the media box's own size", media + 16, ByteBuffer.wrap(sink.head[ftyp + 8L]!!).long)
        val co64 = at(index, "co64")
        val places = ByteBuffer.wrap(index).getInt(co64 + 12)
        assertEquals(2100, places)
        assertEquals(ftyp + 16 + media - big.capacity(), ByteBuffer.wrap(index).getLong(co64 + 16 + (places - 1) * 8))
    }

    @Test fun aVideoOverThirteenHoursGetsA64BitLength() {
        val hour = 3_600_000_000L
        val times = (0..14L * 60).map { Sample(0, it * hour / 60, true, byteArrayOf(1, 2, 3)) }
        val longSound = ours(listOf(aac), times.map { Sample(0, it.us * 2, true, it.bytes) }, audioLanguage = "gu")
        assertEquals(1, longSound[at(longSound, "mdhd") + 8].toInt())
        assertEquals(listOf("guj"), languages(longSound))
        val b = ours(listOf(vp9), times)
        val mdhd = at(b, "mdhd")
        val box = ByteBuffer.wrap(b)
        assertEquals(1, b[mdhd + 8].toInt())
        assertEquals(90_000, box.getInt(mdhd + 28))
        assertEquals((14L * 3600 + 60) * 90_000, box.getLong(mdhd + 32))
        assertEquals("the box says how long it is", at(b, "hdlr"), mdhd + box.getInt(mdhd))
        // The movie and track headers count 10,000 a second and stay in 32 bits.
        assertEquals(0, b[at(b, "mvhd") + 8].toInt())
        assertEquals((14 * 3600 + 60) * 10_000, box.getInt(at(b, "mvhd") + 24))
    }

    @Test fun aClockThatStartsOverKeepsEveryPictureAtItsOwnTime() {
        // Longer than the window that sorts picture times: Maglev must not fail on it.
        val first = pictures(20, 0)
        val b = ours(listOf(vp9), first + first.map { Sample(0, it.us, it.key, it.bytes) })
        assertTrue(at(b, "ctts") > 0)
        val box = ByteBuffer.wrap(b)
        fun runs(name: String) = at(b, name).let { p -> (0 until box.getInt(p + 12)).flatMap { i -> List(box.getInt(p + 16 + i * 8)) { box.getInt(p + 20 + i * 8) } } }
        val durations = runs("stts")
        val shifts = runs("ctts")
        assertEquals(2400, durations.size)
        assertTrue(durations.all { it >= 0 })
        var decode = 0L
        val shown = shifts.mapIndexed { i, s -> (decode + s).also { decode += durations[i] } }
        assertEquals((first + first).map { it.us * 9 / 100 }, shown)
    }
}
