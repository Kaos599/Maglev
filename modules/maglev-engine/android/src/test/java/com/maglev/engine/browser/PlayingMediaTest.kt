package com.maglev.engine.browser

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PlayingMediaTest {
    private fun message(urls: List<String> = emptyList(), streams: List<String> = emptyList()) =
        JSONObject().put("n", "A").put("t", "p").put("u", JSONArray(urls)).put("s", JSONArray(streams))

    private fun read(o: JSONObject) = StreamSniff.parse(o.toString(), "A")?.playing

    @Test fun parsesDirectPlayingUrlsWithoutRewritingTheirRequests() {
        val playing = read(
            message(
                listOf(
                    "HTTPS://CDN.Example.com/video/clip.mp4?token=abc&range=0-100#t=12",
                    "https://cdn.example.com/video/clip.mp4?token=abc&bytes=0-100",
                    "http://media.test/song.mp3",
                ),
            ),
        )
        assertEquals(setOf("HTTPS://CDN.Example.com/video/clip.mp4?token=abc&range=0-100#t=12",
            "https://cdn.example.com/video/clip.mp4?token=abc&bytes=0-100", "http://media.test/song.mp3"), playing!!.urls)
        assertEquals(emptySet<String>(), playing.streams)
    }

    @Test fun parsesPlaylistsBehindMediaSourcePlayers() {
        val playing = read(message(streams = listOf("https://cdn.example.com/v/master.m3u8#x")))
        assertEquals(Playing(streams = setOf("https://cdn.example.com/v/master.m3u8#x")), playing)
    }

    @Test fun aPlaylistAtTheRootOfItsHostIsNamed() {
        val root = "https://cdn.example.com/live.m3u8"
        assertEquals(Playing(streams = setOf(root)), read(message(streams = listOf(root))))
        // The rule that finds it runs in Maglev's own world only.
        assertTrue(StreamSniff.SCRIPT.contains("function ownsSegment("))
        assertFalse(StreamSniff.PAGE_SCRIPT.contains("function ownsSegment("))
    }

    @Test fun parsesEmptyPauseState() {
        val sniffed = StreamSniff.parse(message().toString(), "A")
        assertNotNull(sniffed)
        assertEquals(Playing(), sniffed!!.playing)
        assertEquals(false, sniffed.blob)
    }

    @Test fun aReportForAnotherDocumentIsDropped() {
        val report = message(listOf("https://cdn.example.com/clip.mp4")).toString()
        assertNotNull(StreamSniff.parse(report, "A"))
        assertNull(StreamSniff.parse(report, "B"))
    }

    @Test fun rejectsInvalidAndNonHttpUrls() {
        val urls = listOf(
            "blob:https://example.com/1234", "data:video/mp4;base64,AAAA", "ftp://example.com/file.mp4", "javascript:alert(1)", "",
            "https://cdn.example.com/" + "a".repeat(PageScan.MAX_URL_CHARS), "https://valid.example.com/ok.mp4",
        )
        assertEquals(setOf("https://valid.example.com/ok.mp4"), read(message(urls))!!.urls)
    }

    @Test fun capsPlayingUrlsPerFrame() {
        val urls = (1..StreamSniff.MAX_PLAYING_URLS).map { "https://cdn.example.com/v$it.mp4" }
        assertEquals(urls.toSet(), read(message(urls))!!.urls)
        // Maglev's own script never sends more, so a longer list is not its message.
        assertNull(read(message(urls + "https://cdn.example.com/more.mp4")))
        assertNull(read(message(urls, listOf("https://cdn.example.com/master.m3u8"))))
    }

    @Test fun rejectsAReportOfAnotherShape() {
        assertNotNull(read(message()))
        assertNull(read(message().apply { remove("u") }))
        assertNull(read(message().apply { remove("s") }))
        assertNull(read(message().put("u", "https://cdn.example.com/clip.mp4")))
        assertNull(read(message().put("s", JSONArray(listOf(1, 2)))))
        assertNull(read(message().put("t", "playing")))
    }

    @Test fun rejectsOversizedMessage() {
        assertNull(StreamSniff.parse(message().put("pad", "x".repeat(StreamSniff.MAX_MESSAGE_CHARS)).toString(), "A"))
    }

    @Test fun framesKeepTheirOwnState() {
        val frames = PlayingFrames<String>()
        val clip = Playing(urls = setOf("https://a.test/clip.mp4"))
        val show = Playing(streams = setOf("https://b.test/master.m3u8"))
        frames.report("page", clip)
        assertEquals(clip, frames.change())
        frames.report("inner", show)
        assertEquals(Playing(clip.urls, show.streams), frames.change())
        // One frame's pause leaves the other frame's file marked.
        frames.report("page", Playing())
        assertEquals(show, frames.change())
        frames.gone("page")
        assertNull(frames.change())
        frames.gone("inner")
        assertEquals(Playing(), frames.change())
    }

    @Test fun theAppHearsOnlyChanges() {
        val frames = PlayingFrames<String>()
        val clip = Playing(urls = setOf("https://a.test/clip.mp4"))
        assertNull(frames.change())
        frames.report("page", clip)
        assertEquals(clip, frames.change())
        frames.report("page", clip)
        frames.report("inner", clip)
        assertNull(frames.change())
    }

    @Test fun aNewDocumentStartsEmptyAndReportsAgain() {
        val frames = PlayingFrames<String>()
        val clip = Playing(urls = setOf("https://a.test/clip.mp4"))
        frames.report("page", clip)
        frames.change()
        frames.clear()
        assertNull(frames.change())
        // The same file on the next document is news to the app, which dropped the last document's marks.
        frames.report("page", clip)
        assertEquals(clip, frames.change())
    }

    @Test fun aCarriedRowStaysWhileItsPlayerHoldsIt() {
        val rows = CarriedRows<String>()
        rows.start(mapOf("film" to "main", "song" to "frame"))
        assertTrue("a pause says nothing", rows.plays("main", emptySet()).isEmpty())
        assertTrue(rows.plays("main", setOf("film")).isEmpty())
        assertEquals("nobody said the song plays on", setOf("song"), rows.settle())
        assertEquals("the player moved on to the next film", setOf("film"), rows.plays("main", setOf("next")))
        assertTrue(rows.isEmpty())
        rows.start(mapOf("film" to "main"))
        assertTrue(rows.gone("frame").isEmpty())
        assertEquals(setOf("film"), rows.gone("main"))
    }

    @Test fun carriedRowsCrossAgainBeforeTheirFrameAnswered() {
        val rows = CarriedRows<String>()
        rows.start(mapOf("film" to "main"))
        repeat(3) {
            assertEquals(setOf("film"), rows.crossing().keys)
            rows.start(rows.crossing())
        }
        assertTrue("a frame that never answers does not hold a row for ever", rows.crossing().isEmpty())
        assertEquals("until then it makes no room", setOf("film"), rows.rows())
        rows.start(mapOf("film" to "main"))
        rows.plays("main", setOf("film"))
        rows.plays("main", emptySet())
        assertEquals("a paused one is asked about again", setOf("film"), rows.crossing().keys)
    }
}
