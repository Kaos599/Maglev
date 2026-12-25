package com.maglev.engine.storage

import androidx.media3.common.DataReader
import androidx.media3.common.Format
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
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.util.concurrent.TimeUnit

/**
 * Reading very long parts. The video sites Maglev joins from send fragmented MP4 or WebM, which are read a piece at a time.
 * A plain MP4 has one index for the whole file, and Media3 keeps all of it in memory: 24 bytes for every picture and piece
 * of sound. A 12 hour video part and its sound part are open together, in the smallest heap Android gives an app.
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

    @Test fun twelveHourPlainMp4PartsOpenInASmallHeap() {
        val hours = 12 * 3600L
        // Every second pair of pictures is stored swapped, as an encoder that shuffles them does, so the index is a full one.
        val video = plainMp4("video.mp4", vp9, hours * 60, { i -> (if (i == 0L) 0L else if (i % 2 == 1L) i + 1 else i - 1) * 1_000_000 / 60 }, { it % 300 == 0L })
        val sound = plainMp4("sound.mp4", aac, hours * 44_100 / 1024, { it * 1024 * 1_000_000 / 44_100 }, { true })
        // A process of its own: the heap of the one that runs the tests is far larger than a phone's.
        val runtime = File(System.getProperty("java.home"), "bin/java").path
        val p = ProcessBuilder(runtime, "-Xmx192m", "-Xmn24m", "-XX:+UseSerialGC", OpenLongParts::class.java.name, video.path, sound.path)
            .redirectErrorStream(true)
        p.environment()["CLASSPATH"] = System.getProperty("java.class.path")
        val log = tmp.newFile("log.txt")
        val run = p.redirectOutput(log).start()
        val ended = run.waitFor(5, TimeUnit.MINUTES)
        if (!ended) run.destroyForcibly()
        println("LongPartTest: ${log.readText().take(2000)}")
        assertTrue(log.readText().take(2000), ended && run.exitValue() == 0)
    }
}

/** Opens plain MP4 parts as a join does, both at once, and says what they keep in memory. */
internal object OpenLongParts {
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

    @JvmStatic fun main(args: Array<String>) {
        val parts = args.map { extractorOf(File(it)) }
        System.gc()
        val r = Runtime.getRuntime()
        println("${parts.size} parts keep ${(r.totalMemory() - r.freeMemory()) / 1024 / 1024} of ${r.maxMemory() / 1024 / 1024} MB")
    }
}
