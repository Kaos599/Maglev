package com.maglev.engine.videosites

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class MediaLabSearchTest {
    private fun rows(provider: String, vararg entries: JSONObject, images: Boolean = true): JSONArray {
        val raw = JSONObject().put("entries", JSONArray(entries.toList()))
        return MediaLabSearch.items(provider, raw, images)
    }

    @Test fun onlyFixedSearchCommandsAreAccepted() {
        assertEquals("ytsearch11:cats", MediaLabSearch.target("youtube", " cats "))
        assertEquals("scsearch11:cats", MediaLabSearch.target("soundcloud", "cats"))
        assertEquals("bilisearch11:cats", MediaLabSearch.target("bilibili", "cats"))
        assertNull(MediaLabSearch.target("--exec", "cats"))
        assertNull(MediaLabSearch.target("youtube", "  "))
        assertNull(MediaLabSearch.target("youtube", "cats\nother"))
        assertNull(MediaLabSearch.target("youtube", "x".repeat(501)))
    }

    @Test fun windowsUseOneHiddenRowToProveThereIsMore() {
        assertNull(MediaLabSearch.target("youtube", "query", -1))
        assertNull(MediaLabSearch.target("youtube", "query", Int.MAX_VALUE))
        assertEquals("ytsearch31:query", MediaLabSearch.target("youtube", "query", 1))
        assertEquals(11, MediaLabSearch.start(1))
        assertEquals(31, MediaLabSearch.start(2))
        val entries = JSONArray()
        fun page(index: Int) = JSONObject(MediaLabSearch.response(
            "youtube", JSONObject().put("entries", entries), false, index))
        repeat(10) { entries.put(JSONObject().put("id", it.toString().padStart(11, '0')).put("title", "Example")) }
        assertFalse(page(0).getBoolean("hasMore"))
        for (i in 10..20) entries.put(JSONObject().put("id", i.toString().padStart(11, '0')).put("title", "Example"))
        assertEquals(10, page(0).getJSONArray("items").length())
        assertTrue(page(0).getBoolean("hasMore"))
        assertEquals(20, page(1).getJSONArray("items").length())
        assertTrue(page(1).getBoolean("hasMore"))
        assertFalse(page(10).getBoolean("hasMore"))
        assertNull(MediaLabSearch.target("youtube", "query", 11))
    }

    @Test fun youtubeBuildsThePageFromTheIdAndDeduplicates() {
        val entry = JSONObject().put("id", "x--N03NO130").put("title", "  Test  ")
            .put("uploader", "Creator").put("duration", 12.5).put("url", "https://other.invalid/")
        val results = rows("youtube", entry, entry, JSONObject().put("id", "../bad"))
        assertEquals(1, results.length())
        val item = results.getJSONObject(0)
        assertEquals("https://www.youtube.com/watch?v=x--N03NO130", item.getString("url"))
        assertEquals("Test", item.getString("title"))
        assertEquals("Creator", item.getString("creator"))
        assertEquals("https://i.ytimg.com/vi/x--N03NO130/hqdefault.jpg", item.getString("thumbnail"))
        assertFalse(rows("youtube", entry, images = false).getJSONObject(0).has("thumbnail"))
    }

    @Test fun soundcloudUsesOnlyPublicTrackPermalinksAndAllowedArtwork() {
        val entry = JSONObject().put("id", "123").put("title", "Example").put("url", "https://api.soundcloud.com/tracks/123")
        for (url in listOf("https://soundcloud.com.other.invalid/a/b", "https://soundcloud.com/a/../foo", "https://name@soundcloud.com/a/b", "https://soundcloud.com/a/b/private")) {
            assertEquals(0, rows("soundcloud", entry.put("webpage_url", url)).length())
        }
        entry.put("webpage_url", "https://soundcloud.com/artist/title?ref=example")
            .put("thumbnail", "https://i1.sndcdn.com.other.invalid/artworks-test.jpg")
        assertFalse(rows("soundcloud", entry).getJSONObject(0).has("thumbnail"))
        entry.put("thumbnails", JSONArray().put(JSONObject().put("url", "https://i1.sndcdn.com/artworks-test.png")))
        val item = rows("soundcloud", entry).getJSONObject(0)
        assertEquals("https://soundcloud.com/artist/title", item.getString("url"))
        assertEquals("https://i1.sndcdn.com/artworks-test.png", item.getString("thumbnail"))
    }

    @Test fun unavailableRowsAreDifferentFromAnEmptySearch() {
        val entries = JSONArray()
        val raw = JSONObject().put("entries", entries)
        fun response() = JSONObject(MediaLabSearch.response("youtube", raw, false))
        assertFalse(response().has("error"))
        entries.put(JSONObject().put("id", "not a video"))
        assertTrue(response().getString("error").contains("unavailable"))
        entries.put(JSONObject().put("id", "x--N03NO130").put("title", "Example"))
        assertFalse(response().has("error"))
        assertEquals(1, response().getJSONArray("items").length())
    }

    @Test fun flatBilibiliIdsNeedNoExtraVideoRequests() {
        val entry = JSONObject().put("id", "123").put("url", "http://www.bilibili.com/video/av123")
        val item = rows("bilibili", entry).getJSONObject(0)
        assertEquals("https://www.bilibili.com/video/av123", item.getString("url"))
        assertTrue(item.getString("title").contains("123"))
        assertEquals(0, rows("bilibili", entry.put("id", "bad")).length())
    }

    @Test fun selectsReadableArtworkInsteadOfTheFirstTinyIcon() {
        val base = "https://i1.sndcdn.com/artworks-test-"
        val thumbs = JSONArray()
        for (width in listOf(16, 100, 300, 500)) {
            thumbs.put(JSONObject().put("width", width).put("url", "$base$width.jpg"))
        }
        val entry = JSONObject().put("webpage_url", "https://soundcloud.com/nasa/speech")
            .put("title", "Speech").put("id", "123").put("thumbnails", thumbs)
        assertEquals(base + "300.jpg", rows("soundcloud", entry).getJSONObject(0).getString("thumbnail"))
    }
}
