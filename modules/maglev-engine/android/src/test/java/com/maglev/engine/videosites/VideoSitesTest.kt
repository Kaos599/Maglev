package com.maglev.engine.videosites

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VideoSitesTest {
    @Test fun unsupportedSite() =
        assertEquals(VideoSites.NOT_SUPPORTED, VideoSites.classify("ERROR: Unsupported URL: https://a.test/x").code)

    @Test fun loginNeeded() {
        assertEquals(VideoSites.NEEDS_LOGIN, VideoSites.classify("ERROR: Sign in to confirm you are not a bot").code)
        assertEquals(VideoSites.NEEDS_LOGIN, VideoSites.classify("rate-limit reached or login required").code)
    }

    @Test fun anythingElseFails() {
        assertEquals(VideoSites.FAILED, VideoSites.classify("HTTP Error 500").code)
        assertEquals(VideoSites.FAILED, VideoSites.classify(null).code)
    }

    @Test fun trimKeepsOnlyWhatTheAppNeeds() {
        val raw = JSONObject(
            """{"title":"T","thumbnail":null,"duration":5,"uploader":"x",
               "formats":[{"format_id":"1","url":"https://a.test/1","ext":"mp4","fragments":[1,2],"height":720}]}""",
        )
        val out = VideoSites.trim(raw)
        assertEquals("T", out.getString("title"))
        assertFalse(out.has("thumbnail"))
        assertFalse(out.has("uploader"))
        val f = out.getJSONArray("formats").getJSONObject(0)
        assertEquals(720, f.getInt("height"))
        assertFalse(f.has("fragments"))
    }

    @Test fun aPlaylistResultGivesItsFirstEntry() {
        val raw = JSONObject("""{"_type":"playlist","entries":[{"title":"A","formats":[{"format_id":"x","url":"u"}]}]}""")
        val out = VideoSites.trim(raw)
        assertEquals("A", out.getString("title"))
        assertTrue(out.getJSONArray("formats").length() == 1)
    }

    @Test fun trimPlaylistCapsAt100NormalizesIdsAndSkipsBrokenEntries() {
        val entries = org.json.JSONArray()
        for (i in 0 until 105) {
            entries.put(
                JSONObject()
                    .put("id", "vid_${i}_abcde")
                    .put("title", "Video $i")
                    .put("url", if (i == 0) "vid_0_abcde" else "https://www.youtube.com/watch?v=vid_${i}_abcde")
                    .put("duration", 90 + i)
                    .put("thumbnails", org.json.JSONArray()),
            )
        }
        // Entry with neither usable URL nor valid video ID is dropped cleanly.
        entries.put(JSONObject().put("id", "").put("title", "[Deleted video]").put("url", JSONObject.NULL))
        val raw = JSONObject()
            .put("id", "PL123")
            .put("title", "My Playlist")
            .put("extractor_key", "YoutubeTab")
            .put("webpage_url", "https://www.youtube.com/playlist?list=PL123")
            .put("entries", entries)
        val out = VideoSites.trimPlaylist(raw)
        assertEquals("My Playlist", out.getString("title"))
        assertTrue(out.getBoolean("truncated"))
        val kept = out.getJSONArray("entries")
        assertEquals(VideoSites.MAX_PLAYLIST_ENTRIES, kept.length())
        assertEquals("https://www.youtube.com/watch?v=vid_0_abcde", kept.getJSONObject(0).getString("url"))
        assertFalse(kept.getJSONObject(0).has("thumbnails"))
    }
}
