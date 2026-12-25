package com.maglev.engine.storage

import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.DiscardingTrackOutput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.mp4.Mp4Extractor
import androidx.media3.extractor.text.SubtitleParser
import androidx.media3.muxer.BufferInfo
import androidx.media3.muxer.SeekableMuxerOutput
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.util.concurrent.TimeUnit

/**
 * Reading very long parts. The video sites Maglev joins from send fragmented MP4 or WebM, which are read a piece at a time.
 * A plain MP4 has one index for the whole file, and Media3 keeps all of it in memory: 32 bytes for every picture and piece
 * of sound, and the index itself on top while it is read. The video part and the sound part are open together, in a small
 * heap, beside everything else Maglev has in it. Android gives an app 96 MB on the smallest phones and 192 MB on many.
 *
 * The rule: such a part opens, or [Mp4IndexMemory] refuses it before anything is allocated. Memory never runs out. That a
 * file just opens says too little: a heap filled to the brim opens it, and the next allocation of any other thread closes
 * the app. So the parts open here with 48 MB taken by others, and running out of memory fails the test at every length.
 */
class LongPartTest {
    @get:Rule val tmp = TemporaryFolder()

    private val vp9 = Format.Builder().setSampleMimeType("video/x-vnd.on2.vp9").setWidth(1920).setHeight(1080)
        .setInitializationData(listOf(StreamMuxer.vp9Setup(1920, 1080, 60f))).build()
    private val aac = Format.Builder().setSampleMimeType("audio/mp4a-latm").setSampleRate(44_100).setChannelCount(2)
        .setInitializationData(listOf(byteArrayOf(0x12, 0x10))).build()

    private fun plainMp4(name: String, format: Format, samples: Long, timeUs: (Long) -> Long, key: (Long) -> Boolean): File {
        val f = tmp.newFile(name)
        Mp4FileWriter(SeekableMuxerOutput.of(FileOutputStream(f))).use { m ->
            val track = m.addTrack(format)
            val sample = ByteBuffer.allocate(8)
            for (i in 0 until samples) {
                sample.clear()
                m.writeSampleData(track, sample, BufferInfo(timeUs(i), 8, if (key(i)) 1 else 0))
            }
            m.finish()
        }
        return f
    }

    /** Every second pair of pictures is stored swapped, as an encoder that shuffles them does, so the index is a full one. */
    private fun shuffled(i: Long) = if (i == 0L) 0L else if (i % 2 == 1L) i + 1 else i - 1

    /** A video part of [hours] at 60 frames a second and its sound. */
    private fun parts(hours: Int): Array<File> {
        val seconds = hours * 3600L
        return arrayOf(
            plainMp4("video.mp4", vp9, seconds * 60, { shuffled(it) * 1_000_000 / 60 }, { it % 300 == 0L }),
            plainMp4("sound.mp4", aac, seconds * 44_100 / 1024, { it * 1024 * 1_000_000 / 44_100 }, { true }),
        )
    }

    /** A film in one file. Its sound starts a moment after the picture, so the file has an edit list, as most films do. */
    private fun film(minutes: Int): File {
        val f = tmp.newFile("film.mp4")
        val pictures = minutes * 60L * 24
        val sounds = minutes * 60L * 44_100 / 1024
        Mp4FileWriter(SeekableMuxerOutput.of(FileOutputStream(f))).use { m ->
            val video = m.addTrack(vp9)
            val audio = m.addTrack(aac)
            val sample = ByteBuffer.allocate(8)
            var v = 0L
            var a = 0L
            while (v < pictures || a < sounds) {
                val soundUs = 23_000 + a * 1024 * 1_000_000 / 44_100
                val picture = v < pictures && (a == sounds || v * 1_000_000 / 24 <= soundUs)
                sample.clear()
                if (picture) {
                    m.writeSampleData(video, sample, BufferInfo(shuffled(v) * 1_000_000 / 24, 8, if (v % 240 == 0L) 1 else 0))
                    v++
                } else {
                    m.writeSampleData(audio, sample, BufferInfo(soundUs, 8, 1))
                    a++
                }
            }
            m.finish()
        }
        return f
    }

    /** Opens [files] together in a heap of [heapMb]. Answers what the process said. */
    private fun open(heapMb: Int, vararg files: File): String {
        // A process of its own: the heap of the one that runs the tests is far larger than a phone's.
        val runtime = File(System.getProperty("java.home"), "bin/java").path
        val command = listOf(runtime, "-Xmx${heapMb}m", "-Xmn${heapMb / 8}m", "-XX:+UseSerialGC", OpenLongParts::class.java.name)
        val p = ProcessBuilder(command + files.map { it.path }).redirectErrorStream(true)
        p.environment()["CLASSPATH"] = System.getProperty("java.class.path")
        val log = tmp.newFile("log.txt")
        val run = p.redirectOutput(log).start()
        val ended = run.waitFor(5, TimeUnit.MINUTES)
        if (!ended) run.destroyForcibly().waitFor()
        val said = log.readText().take(4000)
        assertTrue("${if (ended) "Exit code ${run.exitValue()}" else "Not done after 5 minutes"}: $said", ended && run.exitValue() == 0)
        return said
    }

    /**
     * A long recording saved in one piece, such as a stream or an event. Films, matches and most streams are shorter, and it
     * has as many pictures as 12 hours at 30 a second.
     */
    @Test fun sixHourPlainMp4PartsOpenInASmallHeap() {
        val said = open(192, *parts(6))
        assertTrue(said, said.contains("Opened 2 parts"))
    }

    /**
     * The longest a site keeps of one stream, at the highest usual frame rate. The video part alone would still open, and
     * leave less than a quarter of the heap for the rest of Maglev: it is refused for that.
     */
    @Test fun twelveHourPlainMp4PartsAreRefusedInASmallHeap() {
        val said = open(192, *parts(12))
        assertTrue(said, said.contains("Refused video.mp4"))
    }

    /** An edit list costs little, so it must not get a film refused that fits. */
    @Test fun aFilmWithAnEditListOpensInTheSmallestHeap() {
        val said = open(96, film(115))
        assertTrue(said, said.contains("Opened 1 parts"))
    }
}

/** Opens plain MP4 parts as a join does, both at once. Ends well only when each one opened or was refused beforehand. */
internal object OpenLongParts {
    private const val MB = 1024 * 1024L

    /** Stands in for what the rest of Maglev has in memory during a join. */
    private val restOfTheApp = ArrayList<ByteArray>()
    private val parts = ArrayList<Extractor>()

    private class Output : ExtractorOutput {
        var ready = false
        override fun track(id: Int, type: Int): TrackOutput = DiscardingTrackOutput()
        override fun endTracks() {}
        override fun seekMap(seekMap: SeekMap) { ready = true }
    }

    private fun extractorOf(f: File): Extractor {
        val out = Output()
        val extractor = Mp4Extractor(SubtitleParser.Factory.UNSUPPORTED)
        extractor.init(out)
        RandomAccessFile(f, "r").use { file ->
            val reader = DataReader { buffer, offset, length -> file.read(buffer, offset, length) }
            var input = DefaultExtractorInput(reader, 0, f.length())
            val seek = PositionHolder()
            while (!out.ready) {
                when (extractor.read(input, seek)) {
                    Extractor.RESULT_SEEK -> {
                        file.seek(seek.position)
                        input = DefaultExtractorInput(reader, seek.position, f.length())
                    }
                    Extractor.RESULT_END_OF_INPUT -> throw IllegalStateException("No index in ${f.name}")
                    else -> {}
                }
            }
        }
        return extractor
    }

    private fun used(): Long {
        System.gc()
        return Runtime.getRuntime().let { it.totalMemory() - it.freeMemory() }
    }

    @JvmStatic fun main(args: Array<String>) {
        // Off on a phone. Left unset, Media3 asks for the phone's build name, and there is none in this process.
        ParsableByteArray.setShouldEnforceLimitOnLegacyMethods(false)
        repeat(48) { restOfTheApp.add(ByteArray(MB.toInt())) }
        for (path in args) {
            val f = File(path)
            val before = used()
            val need = FileInputStream(f).use { Mp4IndexMemory.need(it.channel) }
            checkNotNull(need) { "No index found in ${f.name}" }
            val fits = Mp4IndexMemory.fits(need)
            val sizes = "${f.name}: ${need.opening / MB} MB to open, ${need.open / MB} MB to keep, ${before / MB} of ${Runtime.getRuntime().maxMemory() / MB} MB in use"
            if (!fits) {
                println("Refused $sizes")
                return
            }
            println(sizes)
            parts.add(extractorOf(f))
            val kept = used() - before
            println("${f.name} keeps ${kept / MB} MB")
            check(kept - need.open in -8 * MB..8 * MB) { "Mp4IndexMemory expects ${need.open} bytes for ${f.name}, Media3 keeps $kept" }
        }
        println("Opened ${parts.size} parts")
    }
}
