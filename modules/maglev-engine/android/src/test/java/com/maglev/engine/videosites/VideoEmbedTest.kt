package com.maglev.engine.videosites

import com.maglev.engine.subtitles.SubtitleException
import com.maglev.engine.subtitles.SubtitleFiles
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** What VideoEmbed decides without a phone: track names, cut texts, and which staging folders a poll removes. */
class VideoEmbedTest {
    private fun <T> inEnglish(block: () -> T): T {
        val was = Locale.getDefault()
        Locale.setDefault(Locale.ENGLISH)
        try {
            return block()
        } finally {
            Locale.setDefault(was)
        }
    }

    @Test fun subtitleLanguagesGetACodeAndAName() = inEnglish {
        assertEquals("eng" to "English", VideoEmbed.language("en"))
        assertEquals("por" to "Portuguese (Brazil)", VideoEmbed.language("pt-BR"))
        // YouTube's track in the video's own language: never "English (Orig)".
        assertEquals("eng" to "English (original)", VideoEmbed.language("en-orig"))
        assertEquals("und", VideoEmbed.language("zz").first)
        // A code Locale can't name is the name itself, cut to 64 characters.
        val long = "x".repeat(200)
        assertEquals("und" to "x".repeat(64), VideoEmbed.language(long))
    }

    @Test fun theWritersAnswerCarriesTheTracksWritten() {
        assertEquals(0 to 0, VideoEmbed.embedAnswer(0))
        assertEquals(0 to 2, VideoEmbed.embedAnswer(2 shl 8))
        assertEquals(3 to 0, VideoEmbed.embedAnswer(3))
    }

    @Test fun aWaitEndsWhenTheDownloadIsRemoved() {
        val latch = CountDownLatch(1)
        val started = System.nanoTime()
        assertFalse(VideoEmbed.awaitWhile(latch, 30_000) { false })
        assertTrue(System.nanoTime() - started < TimeUnit.SECONDS.toNanos(5))
        assertFalse(VideoEmbed.awaitWhile(latch, 300) { true })
        latch.countDown()
        assertTrue(VideoEmbed.awaitWhile(latch, 30_000) { true })
    }

    @Test fun textIsCutOnWholeCharacters() {
        // An emoji is two UTF-16 units: take() would keep half of it.
        val smile = String(Character.toChars(0x1F600))
        assertEquals("abc", takeCodePoints("abc", 5))
        assertEquals("ab", takeCodePoints("abc", 2))
        assertEquals("a$smile", takeCodePoints("a${smile}b", 2))
        assertEquals(smile, takeCodePoints(smile + smile, 1))
        assertEquals(smile + smile, takeCodePoints(smile + smile, 3))
    }

    @Test fun aPollRemovesFinishedAndLongGoneFoldersOnly() {
        val root = Files.createTempDirectory("embed-staging").toFile()
        try {
            val now = System.currentTimeMillis()
            for (id in listOf("finished", "joining", "goneLongAgo", "justAdded")) File(root, id).mkdirs()
            File(root, "goneLongAgo").setLastModified(now - VideoEmbed.SWEEP_AFTER_MS - 60_000)
            File(root, "joining").setLastModified(now - VideoEmbed.SWEEP_AFTER_MS - 60_000)
            val list = listOf(
                mapOf("id" to "finished", "state" to "finished"),
                mapOf("id" to "joining", "state" to "verifying"),
            )
            VideoEmbed.sweepIn(root, list, now)
            assertFalse(File(root, "finished").exists())
            // Still in the list: its join may yet come, however old the folder.
            assertTrue(File(root, "joining").exists())
            assertFalse(File(root, "goneLongAgo").exists())
            // Not listed yet: a fresh add is given time to appear.
            assertTrue(File(root, "justAdded").exists())
            // While the engine restores its list nothing goes, not even a folder a week old.
            File(root, "restored").mkdirs()
            File(root, "restored").setLastModified(now - VideoEmbed.SWEEP_AFTER_MS - 60_000)
            VideoEmbed.sweepIn(root, emptyList(), now, restoring = true)
            assertTrue(File(root, "restored").exists())
            assertTrue(File(root, "joining").exists())
        } finally {
            root.deleteRecursively()
        }
    }

    @Test fun onlyAWholeSubtitleFetchGoesInsideTheVideo() {
        val folder = Files.createTempDirectory("subs-staging").toFile()
        try {
            val files = File(folder, "files").apply { mkdirs() }
            File(files, "sub.en.vtt").writeText("WEBVTT")
            File(files, "sub.en-orig.srt").writeText("1")
            File(files, "notes.txt").writeText("x")
            assertEquals(listOf("en-orig", "en"), SubtitleStaging.embeddable(folder).map { it.second })
            for (marker in listOf(".fetching", ".partial", ".failed")) {
                val m = File(folder, marker).apply { writeText("") }
                assertEquals(marker, emptyList<String>(), SubtitleStaging.embeddable(folder).map { it.second })
                m.delete()
            }
        } finally {
            folder.deleteRecursively()
        }
    }

    /** One download's subtitles as [SubtitleStaging] keeps them: the notes are what is on disk after a stop. */
    private class Subtitles(val dir: File) {
        val notes = HashMap<String, String>()

        fun place(words: String, stop: String = "") = SubtitleStaging.placeBeside(
            dir, "Film", "en.srt", words.toByteArray(), notes.toMap(),
            note = { place, sum -> notes[place] = sum; if (stop == "noted") throw IllegalStateException() },
        ) { name ->
            if (stop == "claimed") { File(dir, name).createNewFile(); throw IllegalStateException() }
            val place = SubtitleFiles.savePosix(File(dir, "Film.mp4").path, name, words.toByteArray(), replace = false)
            if (stop == "written") throw IllegalStateException()
            place
        }
    }

    private fun withSubtitles(block: (Subtitles) -> Unit) {
        val dir = Files.createTempDirectory("subs-beside").toFile()
        try {
            block(Subtitles(dir))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun aSubtitleThatIsThereStaysAndTheNewOneKeepsTheLanguageAtTheEnd() = withSubtitles { s ->
        File(s.dir, "Film.en.srt").writeText("by hand")
        assertEquals(File(s.dir, "Film.2.en.srt").path, s.place("fetched"))
        // Another video of the same name that ends in .webm has subtitles of its own.
        assertEquals(File(s.dir, "Film.3.en.srt").path, Subtitles(s.dir).place("fetched"))
        assertEquals("by hand", File(s.dir, "Film.en.srt").readText())
        assertEquals("fetched", File(s.dir, "Film.2.en.srt").readText())
    }

    @Test fun afterAStopTheSameSubtitleIsNotWrittenTwice() {
        for (stop in listOf("noted", "claimed", "written")) withSubtitles { s ->
            assertTrue(stop, runCatching { s.place("fetched", stop) }.isFailure)
            assertEquals(stop, File(s.dir, "Film.en.srt").path, s.place("fetched"))
            assertEquals(stop, listOf("Film.en.srt"), s.dir.list().orEmpty().toList())
            assertEquals(stop, "fetched", File(s.dir, "Film.en.srt").readText())
        }
    }

    @Test fun aSubtitleChangedByHandIsNeitherReplacedNorRemoved() = withSubtitles { s ->
        val place = s.place("fetched")
        assertTrue(SubtitleStaging.isUnchanged(s.notes[place], File(place).readBytes()))
        File(place).writeText("by hand")
        assertFalse(SubtitleStaging.isUnchanged(s.notes[place], File(place).readBytes()))
        assertFalse("one that can't be read", SubtitleStaging.isUnchanged(s.notes[place], null))
        assertEquals(File(s.dir, "Film.2.en.srt").path, s.place("fetched"))
        assertEquals("by hand", File(place).readText())
        // Older versions noted the place alone.
        assertTrue(SubtitleStaging.isUnchanged(null, null))
    }

    @Test fun aSubtitleNeverTakesANameThatIsThere() = withSubtitles { s ->
        val theirs = File(s.dir, "Film.en.srt").also { it.writeText("theirs") }
        val e = assertThrows(SubtitleException::class.java) {
            SubtitleFiles.savePosix(File(s.dir, "Film.mp4").path, theirs.name, "new".toByteArray(), replace = false)
        }
        assertEquals("NAME_TAKEN", e.code)
        assertEquals("theirs", theirs.readText())
        assertEquals(1, s.dir.list().orEmpty().size)
    }
}
