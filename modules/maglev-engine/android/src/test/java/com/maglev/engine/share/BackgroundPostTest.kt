package com.maglev.engine.share

import com.maglev.engine.videosites.PostVideoAdmission
import com.maglev.engine.videosites.QueueText
import com.maglev.engine.videosites.VideoSiteInfo
import com.maglev.engine.videosites.VideoSites
import com.maglev.engine.videosites.queuePost
import com.maglev.engine.videosites.VideoSiteInfo.PostVideo
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class BackgroundPostTest {
    @Test fun rawPostKeepsMissingFormatsVisibleAndOutOfTheQueue() {
        val raw = JSONObject("""{"extractor_key":"Instagram","title":"Trip","entries":[
            {"id":"one","duration":9,"thumbnails":[{"url":"https://example.test/cover.jpg"}]},
            {"id":"two","thumbnails":[{"url":"https://example.test/two.jpg","width":900,"height":900}]},
            {"id":"three","formats":[{"url":"https://example.test/three.mp4","vcodec":"avc1","acodec":"aac","height":720,"ext":"mp4","protocol":"https"}]}]}""")
        val trimmed = VideoSites.trim(raw)
        val info = VideoSiteInfo.build(trimmed)
        assertEquals(listOf(1, 3), info.videoItems.map { it.position })
        assertEquals(listOf(2), info.photos.map { it.position })
        assertEquals(2, trimmed.getInt("playlist_count"))
        assertTrue(VideoSites.requestedVideoMissing(raw, 1))
        val tiles = (info.videoItems.map { PostTile(it.position, false, it.thumbnail, it.mediaId) } +
            info.photos.map { PostTile(it.position, true, it.preview, it.identity) }).sortedBy { it.position }
        assertFalse(tiles.first().selectable)
        val entries = postEntries(tiles, tiles.size, "Trip", true) { position, _ -> "post/$position" }
        assertEquals(listOf("post/2", "post/3"), entries.map { it["url"] })
        val background = backgroundPostSpec(mapOf("entries" to entries), info.videoItems, queued = false)
        assertEquals(1, background["omittedVideos"])
        assertEquals("three", info.videoItems.last().mediaId)
    }

    @Test fun firstSoundOnlyItemDoesNotHideLaterVideo() {
        val raw = JSONObject("""{"extractor_key":"PinterestCollection","title":"Trip","entries":[
            {"id":"one","formats":[{"url":"https://example.test/one.m4a","ext":"m4a","vcodec":"none","acodec":"aac","protocol":"https"}]},
            {"id":"photo","thumbnails":[{"url":"https://i.pinimg.com/originals/2.jpg","width":900,"height":900}]},
            {"id":"three","formats":[{"url":"https://example.test/three.mp4","vcodec":"avc1","acodec":"aac","height":720,"ext":"mp4","protocol":"https"}]}]}""")
        val info = VideoSiteInfo.build(VideoSites.trim(raw))
        assertTrue(info.options.isNotEmpty() && info.options.all { it.audioOnly })
        assertEquals(listOf(1, 3), info.videoItems.map { it.position })
        assertTrue(queuePost(info, "best"))
        assertFalse(queuePost(info, "audio"))
        assertNull(VideoSiteInfo.pick(info, "best"))
        val later = VideoSiteInfo.build(VideoSites.trim(raw, 3))
        assertEquals("https://example.test/three.mp4", VideoSiteInfo.pick(later, "best")?.video?.url)
    }

    @Test fun markedAdmissionDistinguishesReplacementsFromMoves() {
        val page = "https://www.instagram.com/p/example/?img_index=3"
        val id = VideoSiteInfo.postId(3, false, "three")
        val selected = PostVideoAdmission(page, id)
        val same = mapOf("origin" to "another:$id", "page_url" to page, "state" to "done", "id" to "d")
        val old = same + ("origin" to VideoSiteInfo.postId(3, false, "old"))
        assertFalse(selected.hasCopy(listOf(old)))
        assertFalse(selected.hasCopy(listOf(same - "origin")))
        assertFalse(selected.hasCopy(listOf(same + ("state" to "error"))))
        assertFalse(selected.hasCopy(listOf(same + ("state" to "gone"))))
        assertFalse(selected.hasCopy(listOf(same + ("sound" to true))))
        assertFalse(selected.hasCopy(listOf(same + ("page_url" to page.replace("example", "other")))))
        assertTrue(selected.hasCopy(listOf(same)))
        assertTrue(selected.hasCopy(listOf(same + mapOf("origin" to VideoSiteInfo.postId(1, false, "three"),
            "page_url" to page.replace("index=3", "index=1")))))
        val duplicate = mapOf("ok" to false, "code" to "DUPLICATE", "id" to "d")
        assertEquals(duplicate, selected.checkedAdd(duplicate, listOf(same)))
        assertEquals(duplicate, selected.checkedAdd(duplicate, listOf(same + ("state" to "error"))))
        assertEquals("SITE_UNAVAILABLE", selected.checkedAdd(duplicate, emptyList())["code"])
        assertEquals("SITE_UNAVAILABLE", selected.checkedAdd(duplicate, listOf(same - "origin"))["code"])
        assertEquals("SITE_UNAVAILABLE", selected.checkedAdd(duplicate, listOf(old + ("state" to "error")))["code"])
    }

    @Test fun backgroundHandoffRetainsOnlySafePositionsAndTheOmissionCount() {
        val videos = listOf(PostVideo(2, null, null), PostVideo(3, null, null, "clip"), PostVideo(4, null, null, " "))
        val tiles = listOf(PostTile(1, true, null, "photo")) + videos.map { PostTile(it.position, false, null, it.mediaId) }
        val entries = postEntries(tiles, 4, "Trip", true) { position, _ -> "post/$position" }
        val spec = mapOf("entries" to entries)
        val background = backgroundPostSpec(spec, videos, queued = true)
        assertEquals(listOf("post/1", "post/3"), entries.map { it["url"] })
        assertEquals(entries, background["entries"])
        assertEquals(true, background["paused"])
        assertEquals(2, background["omittedVideos"])
        assertEquals(spec, backgroundPostSpec(spec, listOf(videos[1]), queued = false))
        assertEquals(spec, backgroundPostSpec(spec, emptyList(), queued = false))
    }

    @Test fun completedSubsetStillWarnsAfterReload() {
        val queue = JSONObject("""{"omittedVideos":1,"entries":[{"result":"added"},{"result":"duplicate"}]}""")
        val counts = QueueText.counts(JSONObject(queue.toString()))
        assertFalse(QueueText.allAdded("done", counts))
        for (state in listOf("done", "full", "stopped")) {
            val message = QueueText.result(state, counts)
            assertTrue(message, message.contains("1 video"))
            assertTrue(message, message.contains("Added 1 of 3. 1 already in Maglev."))
        }
        assertTrue(QueueText.result("done", counts.copy(omittedVideos = 2)).contains("2 videos"))
        queue.remove("omittedVideos")
        assertTrue(QueueText.allAdded("done", QueueText.counts(queue)))
    }
}
