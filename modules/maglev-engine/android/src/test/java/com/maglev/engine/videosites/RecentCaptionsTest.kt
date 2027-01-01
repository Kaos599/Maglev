package com.maglev.engine.videosites

import java.io.IOException
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RecentCaptionsTest {
    private val id = "abcdefghijk"
    private val page = "https://www.youtube.com/watch?v=$id"
    private val track = "https://www.youtube.com/api/timedtext?v=$id&fmt=vtt"
    private val vtt = "\uFEFFWEBVTT\r\n\r\ncue\r\n00:01.000 --> 00:02.000 align:start\r\nOne line\r\n"

    private fun video() = JSONObject().put("extractor_key", "Youtube").put("id", id).put("availability", "public")

    private fun options(link: String, ext: String = "vtt") = JSONArray().put(JSONObject().put("url", link).put("ext", ext))

    @Test fun exactLanguagePrefersManualAndKeepsAutoOnlyForOtherLanguages() {
        val raw = video().put("subtitles", JSONObject().put("en", options("$track&src=manual")).put("fr", options(track, "srt")))
            .put("automatic_captions", JSONObject().put("en", options("$track&src=auto")).put("fr", options(track)).put("en-US", options(track)))
        val tracks = RecentCaptions.tracksOf(raw, id)
        assertEquals(setOf("en", "en-US"), tracks.keys)
        assertEquals("manual", tracks["en"]?.queryParameter("src"))
    }

    @Test fun requiresVerifiedPublicYouTubeVideoWithoutCredentials() {
        for (video in listOf(
            video().put("availability", "unlisted"),
            video().put("availability", JSONObject.NULL),
            video().put("extractor_key", "Generic"),
            video().put("id", "zbcdefghijk"),
            video().put("entries", JSONArray()),
            video().put("http_headers", JSONObject().put("Cookie", "session=value")),
            video().put("formats", JSONArray().put(JSONObject().put("cookies", "session=value"))),
        )) {
            assertTrue(RecentCaptions.tracksOf(video.put("subtitles", JSONObject().put("en", options(track))), id).isEmpty())
        }
    }

    @Test fun timedTextUsesOnlyTheExactAnonymousHttpsEndpoint() {
        for (url in listOf(
            track.replace("https://", "http://"),
            track.replace("www.youtube.com", "youtube.com"),
            track.replace("www.youtube.com", "www.youtube.com.example.org"),
            track.replace("www.youtube.com", "www.youtube.com:8443"),
            track.replace("www.youtube.com", "account@www.youtube.com"),
            track.replace("www.youtube.com", "@www.youtube.com"),
            track.replace("/api/timedtext", "/other/../api/timedtext"),
            track.replace("/api/timedtext", "/api/timedtext/"),
            track.replace("/api/timedtext", "/api/%74imedtext"),
            track.replace(id, "zbcdefghijk"),
            "$track&fmt=srv3",
            "$track#fragment",
        )) {
            val subtitles = JSONObject().put("en", options(url))
            assertTrue(RecentCaptions.tracksOf(video().put("subtitles", subtitles), id).isEmpty())
        }
        val explicitDefaultPort = track.replace("www.youtube.com", "www.youtube.com:443")
        val raw = video().put("subtitles", JSONObject().put("en", options(explicitDefaultPort)))
        assertEquals(track, RecentCaptions.tracksOf(raw, id)["en"].toString())
    }

    @Test fun cacheIsExactBoundedAndExpiresFromReadTime() {
        var now = 2_000L
        val cache = RecentCaptions { now }
        val tracks = RecentCaptions.tracksOf(video().put("subtitles", JSONObject().put("en", options(track))), id)
        cache.keep(page, 1_000L, tracks)
        assertEquals(track, cache.find(page, "en").toString())
        assertNull(cache.find(page, "en-US"))
        assertNull(cache.find("$page&list=other", "en"))
        now = 121_000L
        assertNull(cache.find(page, "en"))
        cache.keep(page, 1_000L, tracks)
        assertNull(cache.find(page, "en"))
        repeat(9) { cache.keep("$page&t=$it", now, tracks) }
        assertNull(cache.find("$page&t=0", "en"))
        assertEquals(track, cache.find("$page&t=8", "en").toString())
        cache.clear()
        assertNull(cache.find("$page&t=8", "en"))
    }

    @Test fun languagesShareOneReadAndOneTimeBudget() {
        var now = 1000L
        val cache = RecentCaptions { now }
        val tracks = RecentCaptions.tracksOf(video().put("subtitles", JSONObject()
            .put("en", options(track)).put("fr", options(track))), id)
        cache.keep(page, now, tracks)
        val seen = mutableListOf<String>()
        assertNull(cache.readTracks(page, listOf("en", "de")) { lang, _, _ -> seen.add(lang) })
        assertTrue(seen.isEmpty())
        val got = cache.readTracks(page, listOf("fr", "en", "fr")) { lang, _, remaining ->
            now += 250
            "$lang:$remaining"
        }
        assertEquals(listOf("fr:2000", "en:1750"), got)
        assertNull(cache.readTracks(page, listOf("fr", "en")) { lang, _, _ ->
            now += 2000
            seen.add(lang)
        })
        assertEquals(listOf("fr"), seen)
        assertNull(cache.readTracks(page, listOf("fr", "en")) { lang, _, _ ->
            cache.clear()
            seen.add(lang)
        })
        assertEquals(listOf("fr", "fr"), seen)
    }

    @Test fun lastLanguageMustCompleteBeforeBothDeadlines() {
        var now = 0L
        val cache = RecentCaptions { now }
        val tracks = RecentCaptions.tracksOf(video().put("subtitles", JSONObject().put("en", options(track))), id)
        cache.keep(page, now, tracks)
        assertNull(cache.readTracks(page, listOf("en")) { _, _, _ -> now += 2000; true })
        now = 119_999L
        assertNull(cache.readTracks(page, listOf("en")) { _, _, _ -> now += 2; true })
    }

    @Test fun acceptsUtf8VttWithTimingsAndRejectsInvalidOrOversizedBodies() {
        assertArrayEquals(vtt.toByteArray(), receive(vtt.toByteArray()))
        for (body in listOf(
            "", "<html>403</html>", "WEBVTT\n\n", "WEBVTT\n\nNOTE\n00:00.000 --> 00:01.000\nHi",
            "WEBVTT\n\n00:60.000 --> 00:70.000\nHi", "WEBVTT\n\n00:02.000 --> 00:01.000\nHi",
            "WEBVTT\n\n00:01.000 --> 00:02.000\n", vtt + "x".repeat(1024 * 1024),
        )) {
            assertNull(receive(body.toByteArray()))
        }
        assertNull(receive(vtt.toByteArray() + byteArrayOf(0xFF.toByte())))
        assertNull(receive(vtt.toByteArray() + ByteArray(1024 * 1024), unknownLength = true))
        assertNull(receive(vtt.toByteArray(), status = 302))
        assertNull(receive(vtt.toByteArray(), status = 206))
        assertNull(receive(vtt.toByteArray(), failed = true))
    }

    private fun receive(bytes: ByteArray, status: Int = 200, failed: Boolean = false, unknownLength: Boolean = false): ByteArray? {
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            if (failed) throw IOException("failed")
            val body = if (unknownLength) object : ResponseBody() {
                private val buffer = Buffer().write(bytes)
                override fun contentType() = null
                override fun contentLength() = -1L
                override fun source() = buffer
            } else bytes.toResponseBody()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_2).code(status)
                .message("test").body(body).build()
        }.build()
        return RecentCaptions.fetch(client.newCall(Request.Builder().url(track).build()))
    }
}
