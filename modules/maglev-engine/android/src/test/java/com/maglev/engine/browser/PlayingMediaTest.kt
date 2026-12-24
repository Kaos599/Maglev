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
    @Test fun parsesDirectPlayingUrlsAndNormalizes() {
        val json = JSONObject()
            .put("n", "A").put("t", "p")
            .put(
                "u",
                JSONArray(
                    listOf(
                        "HTTPS://CDN.Example.com/video/clip.mp4?token=abc&range=0-100#t=12",
                        "https://cdn.example.com/video/clip.mp4?token=abc&bytes=0-100",
                        "http://media.test/song.mp3",
                    ),
                ),
            )
            .put("b", false)
            .toString()

        val msg = StreamSniff.parse(json, "A")
        assertNotNull(msg)
        assertTrue(msg!!.playing)
        assertFalse(msg.blob)
        assertFalse(msg.blobPlaying)
        assertEquals(
            listOf(
                "https://cdn.example.com/video/clip.mp4?token=abc",
                "http://media.test/song.mp3",
            ),
            msg.playingUrls,
        )
    }

    @Test fun parsesBlobPlayingState() {
        val json = JSONObject()
            .put("n", "A").put("t", "p")
            .put("u", JSONArray())
            .put("b", true)
            .toString()

        val msg = StreamSniff.parse(json, "A")
        assertNotNull(msg)
        assertTrue(msg!!.playing)
        assertTrue(msg.blobPlaying)
        assertTrue(msg.playingUrls.isEmpty())
    }

    @Test fun parsesEmptyPauseState() {
        val json = JSONObject()
            .put("n", "A").put("t", "p")
            .put("u", JSONArray())
            .put("b", false)
            .toString()

        val msg = StreamSniff.parse(json, "A")
        assertNotNull(msg)
        assertTrue(msg!!.playing)
        assertFalse(msg.blobPlaying)
        assertTrue(msg.playingUrls.isEmpty())
    }

    @Test fun rejectsInvalidAndNonHttpUrls() {
        val tooLong = "https://cdn.example.com/" + "a".repeat(PageScan.MAX_URL_CHARS)
        val json = JSONObject()
            .put("n", "A").put("t", "p")
            .put(
                "u",
                JSONArray(
                    listOf(
                        "blob:https://example.com/1234",
                        "data:video/mp4;base64,AAAA",
                        "ftp://example.com/file.mp4",
                        "javascript:alert(1)",
                        "",
                        tooLong,
                        "https://valid.example.com/ok.mp4",
                    ),
                ),
            )
            .put("b", false)
            .toString()

        val msg = StreamSniff.parse(json, "A")
        assertNotNull(msg)
        assertEquals(listOf("https://valid.example.com/ok.mp4"), msg!!.playingUrls)
    }

    @Test fun capsPlayingUrlsPerFrame() {
        val urls = (1..(StreamSniff.MAX_PLAYING_URLS + 5)).map { "https://cdn.example.com/v$it.mp4" }
        val json = JSONObject()
            .put("n", "A").put("t", "p")
            .put("u", JSONArray(urls))
            .put("b", false)
            .toString()

        val msg = StreamSniff.parse(json, "A")
        assertNotNull(msg)
        assertEquals(StreamSniff.MAX_PLAYING_URLS, msg!!.playingUrls.size)
        assertEquals("https://cdn.example.com/v1.mp4", msg.playingUrls.first())
        assertEquals("https://cdn.example.com/v${StreamSniff.MAX_PLAYING_URLS}.mp4", msg.playingUrls.last())
    }

    @Test fun rejectsOversizedMessage() {
        val big = JSONObject()
            .put("n", "A").put("t", "p")
            .put("pad", "x".repeat(StreamSniff.MAX_MESSAGE_CHARS))
            .toString()
        assertNull(StreamSniff.parse(big, "A"))
    }

    @Test fun parsesFrameIdForPlayingAndStreamMessages() {
        val playing = JSONObject()
            .put("n", "A").put("t", "p")
            .put("f", "abc123def456")
            .put("u", JSONArray(listOf("https://cdn.example.com/clip.mp4")))
            .put("b", false)
            .toString()
        val pMsg = StreamSniff.parse(playing, "A")
        assertNotNull(pMsg)
        assertEquals("abc123def456", pMsg!!.frameId)

        val stream = JSONObject()
            .put("n", "A").put("t", "m")
            .put("f", "frame99")
            .put("u", "https://cdn.example.com/master.m3u8")
            .put("m", "application/vnd.apple.mpegurl")
            .toString()
        val mMsg = StreamSniff.parse(stream, "A")
        assertNotNull(mMsg)
        assertEquals("frame99", mMsg!!.frameId)
        assertEquals("https://cdn.example.com/master.m3u8", mMsg.url)

        val tooLongId = JSONObject()
            .put("n", "A").put("t", "p")
            .put("f", "x".repeat(40))
            .put("u", JSONArray())
            .put("b", true)
            .toString()
        assertNull(StreamSniff.parse(tooLongId, "A")!!.frameId)
    }
}
