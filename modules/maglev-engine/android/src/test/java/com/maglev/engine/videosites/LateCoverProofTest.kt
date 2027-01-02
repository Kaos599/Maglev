package com.maglev.engine.videosites

import com.maglev.engine.util.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class LateCoverProofTest {
    @Test fun directAddConsumesTheThumbnailBeforeSerializationEvenWhenPrivate() {
        val link = "https://example.test/pic.jpg?temporary=fixture"
        for (extra in listOf(emptyMap(), mapOf("privateTab" to true), mapOf("stats" to mapOf("noSite" to true)), mapOf("fromRead" to false))) {
            val input = mapOf("audioFormat" to "mp3", "fromRead" to true, "audioCoverUrl" to link) + extra
            @Suppress("UNCHECKED_CAST")
            val opts = LinkedHashMap(Json.snakeify(input) as Map<String, Any?>)
            assertEquals(if (extra.isEmpty()) link else null, CoverFetch.consume(opts))
            assertFalse(Json.toJson(opts).contains("temporary"))
            assertFalse(opts.containsKey("audio_cover_url"))
            assertEquals("mp3", opts["audio_format"])
        }
    }

    @Test fun sameLengthEditWithRestoredTimestampAndUnchangedStatIsRefused() {
        val dir = Files.createTempDirectory("late-cover").toFile()
        try {
            val song = File(dir, "silence.mp3")
            song.writeBytes(ByteArray(128 * 1024))
            val saved = song.lastModified()
            val proof = LateCoverProof.capture(song) { "unchanged" }!!
            assertTrue(proof.matches(song) { "unchanged" })
            assertFalse(proof.matches(song) { "replacement" })
            song.writeBytes(ByteArray(128 * 1024).apply { this[lastIndex / 2] = 1 })
            song.setLastModified(saved)
            assertFalse(proof.matches(song) { "unchanged" })
            song.delete()
            assertFalse(proof.matches(song) { "unchanged" })
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun interruptedCopyUsesOnlyItsRecordedFileAcrossRestarts() {
        val dir = Files.createTempDirectory("late-cover-recovery").toFile()
        try {
            val song = File(dir, "song.mp3").apply { writeText("original") }
            val unrelated = File(dir, ".other.cover.tmp").apply { writeText("keep") }
            val token = java.util.UUID.randomUUID().toString()
            val abandoned = LateCoverCopy(song, token).file
            abandoned.writeBytes(ByteArray(64 * 1024))
            assertTrue(LateCoverCopy(song, token).clear())
            assertFalse(abandoned.exists())
            assertTrue(song.readText() == "original")
            assertTrue(unrelated.readText() == "keep")
            assertTrue(LateCoverCopy(song, token).clear())
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun changeDuringCaptureDiscardsProof() {
        val song = File.createTempFile("silent", ".opus")
        try {
            var read = 0
            assertTrue(LateCoverProof.capture(song) { (++read).toString() } == null)
        } finally {
            song.delete()
        }
    }
}
