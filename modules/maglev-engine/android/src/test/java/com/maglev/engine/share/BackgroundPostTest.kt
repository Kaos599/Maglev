package com.maglev.engine.share

import com.maglev.engine.WithEnglishTexts
import com.maglev.engine.videosites.PostMediaAdmission
import com.maglev.engine.videosites.QueueText
import com.maglev.engine.videosites.VideoSiteInfo
import com.maglev.engine.videosites.VideoSites
import com.maglev.engine.videosites.queuePost
import com.maglev.engine.videosites.VideoSiteInfo.PostVideo
import com.maglev.engine.videosites.PhotoReader
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class BackgroundPostTest : WithEnglishTexts() {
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

    @Test fun photoCollisionRetriesOnlyTheMatchedFailure() {
        val page = "https://bsky.app/profile/example.test/post/abc"
        val mark = VideoSiteInfo.postId(1, true, "original")
        val selection = PostMediaAdmission(page, mark)
        val row = mapOf("page_url" to page, "origin" to "old:$mark", "state" to "error", "id" to "saved")
        val collision = mapOf("ok" to false, "code" to "DUPLICATE", "id" to "saved")
        val calls = mutableListOf<String>()
        fun settle(download: Map<String, String>, paused: Boolean = false, ok: Boolean = true): JSONObject {
            val entry = JSONObject().put("result", "adding")
            selection.settlePhotoCollision(entry, collision, listOf(download), paused) {
                calls += it
                mapOf("ok" to ok, "code" to "SITE_FAILED")
            }
            return entry
        }
        for (other in listOf(row - "origin", row + ("id" to "another"), row + ("state" to "gone"),
            row + ("page_url" to "${page}2"), row + ("origin" to VideoSiteInfo.postId(1, true, "changed")))) {
            assertEquals("failed", settle(other).getString("result"))
        }
        assertEquals("duplicate", settle(row + ("state" to "paused")).getString("result"))
        val deferred = settle(row, paused = true)
        assertTrue(deferred.getBoolean("retake"))
        assertEquals("saved", deferred.getString("downloadId"))
        assertTrue(calls.isEmpty())
        val retried = settle(row)
        assertEquals("added", retried.getString("result"))
        assertTrue(retried.getBoolean("preexisting"))
        assertEquals("saved", retried.getString("downloadId"))
        assertEquals(listOf("saved"), calls)
        assertEquals("failed", settle(row, ok = false).getString("result"))
        assertEquals(listOf("saved", "saved"), calls)
    }

    @Test fun blueskyPairsReorderedImagesByAuthorAndCid() {
        val did = "did:plc:abc"
        fun cdn(kind: String, cid: String) = "https://cdn.bsky.app/img/feed_$kind/plain/$did/$cid"
        val record = JSONObject("""{"images":[{"image":{"ref":{"${'$'}link":"A"}}},{"image":{"ref":{"${'$'}link":"B"},"mimeType":"image/png"}}]}""")
        fun read(full: String, thumb: String, up: Boolean): List<VideoSiteInfo.Photo> {
            val images = JSONArray().put(JSONObject().put("fullsize", full).put("thumb", thumb))
                .put(JSONObject().put("fullsize", cdn("fullsize", "A")).put("thumb", cdn("thumbnail", "A")))
            val items = PhotoReader.blueskyItems(did, images, record, "https://pds.example") { up }
            for (item in items) item.preview?.let { url ->
                val key = url.substringAfter("/plain/").removeSuffix("@jpeg")
                assertEquals("Bluesky:$key", item.mediaId)
            }
            return VideoSiteInfo.photosOf(PhotoReader.answer("Bluesky", "Post", "https://bsky.app", items)!!)
        }
        val full = cdn("fullsize", "B")
        val thumb = cdn("thumbnail", "B") + "@jpeg"
        for (up in listOf(true, false)) {
            val (b, a) = read(full, thumb, up)
            assertEquals("Bluesky:$did/B", b.mediaId)
            assertEquals("Bluesky:$did/A", a.mediaId)
            assertEquals(thumb, b.preview)
            assertEquals(cdn("thumbnail", "A"), a.preview)
            if (up) {
                assertTrue(b.url.endsWith("cid=B#format=png"))
                assertTrue(a.url.endsWith("cid=A#format=jpg"))
            } else assertEquals(full, b.url)
            for (bad in listOf("", cdn("thumbnail", "A"), thumb.replace(did, "did:plc:other"))) {
                assertNull(read(full, bad, up).first().preview)
            }
            val absent = read(cdn("fullsize", "C"), cdn("thumbnail", "C"), up).first()
            assertNull(absent.mediaId)
            assertNull(absent.preview)
            assertEquals(cdn("fullsize", "C"), absent.url)
            assertEquals(2, read("", thumb, up).single().position)
        }
    }

    @Test fun changedPhotoUrlCanAddAfterFailure() {
        val page = "https://bsky.app/profile/example.test/post/abc"
        val mark = VideoSiteInfo.postId(1, true, "media:Bluesky:did:plc:abc/A")
        val selected = PostMediaAdmission(page, mark)
        val failed = mapOf("page_url" to page, "origin" to "old:$mark", "state" to "error", "id" to "old")
        assertFalse(selected.hasCopy(listOf(failed)))
        val fresh = mapOf("ok" to true, "id" to "new")
        assertEquals(fresh, selected.checkedAdd(fresh, listOf(failed)))
    }

    @Test fun blueskyIdentitySurvivesServerOutageWithoutShiftingMissingBlobs() {
        val did = "did:plc:abc"
        val cdn = "https://cdn.bsky.app/img/feed_fullsize/plain/$did/"
        fun read(up: Boolean, cid: String = "blob2", missing: Boolean = false, viewCid: String = cid, suffix: String = "@jpeg"): List<VideoSiteInfo.Photo> {
            val images = JSONArray().put(JSONObject().put("fullsize", cdn + "first@jpeg"))
                .put(JSONObject().put("fullsize", "$cdn$viewCid$suffix"))
            val record = JSONObject("""{"images":[{"image":{"ref":{"${'$'}link":"first"}}},{"image":{"ref":{"${'$'}link":"$cid"},"mimeType":"image/png"}}]}""")
            if (missing) record.getJSONArray("images").put(0, JSONObject())
            val items = PhotoReader.blueskyItems(did, images, record, "https://pds.example") { up }
            return VideoSiteInfo.photosOf(PhotoReader.answer("Bluesky", "Post", "https://bsky.app", items)!!)
        }
        val (first, original) = read(true)
        val fallback = read(false)[1]
        assertTrue(first.url.contains("cid=first"))
        assertTrue(original.url.endsWith("cid=blob2#format=png"))
        assertEquals(cdn + "blob2@jpeg", fallback.url)
        assertEquals("media:Bluesky:$did/blob2", original.identity)
        assertEquals(original.identity, fallback.identity)
        assertEquals(original.identity, read(false, suffix = "")[1].identity)
        assertNull(read(false, suffix = "@other")[1].mediaId)
        assertNotEquals(original.identity, read(false, "new")[1].identity)
        assertNull(read(false, viewCid = "different")[1].mediaId)
        val partial = read(true, missing = true)
        assertNull(partial.first().mediaId)
        assertEquals(cdn + "first@jpeg", partial.first().url)
        assertEquals(original.identity, partial[1].identity)
    }

    @Test fun repeatShareSkipsOnlyRetainedPhotosFromThisPost() {
        val page = "https://bsky.app/profile/example.test/post/abc"
        fun photo(slot: Int, original: String) = VideoSiteInfo.postId(slot, true, original)
        fun pick(slot: Int, original: String) =
            PostMediaAdmission("$page?img_index=$slot", photo(slot, original))
        val one = mapOf("page_url" to "$page?img_index=1", "origin" to "old:" + photo(1, "one"), "state" to "done")
        val two = one + mapOf("page_url" to "$page?img_index=2", "origin" to photo(2, "two"))
        val saved = listOf(one, two)
        val picks = listOf(pick(1, "one"), pick(2, "two"))
        assertEquals(0, picks.count { !it.hasCopy(saved) })
        assertEquals(listOf(false, true), picks.map { it.hasCopy(listOf(two)) })
        assertTrue(pick(3, "one").hasCopy(saved))
        assertFalse(pick(1, "replacement").hasCopy(saved))
        val first = picks.first()
        for (state in listOf("downloading", "paused", "needs_link", "queued")) {
            assertTrue(first.hasCopy(listOf(one + ("state" to state))))
        }
        for (other in listOf(one - "origin", one + ("page_url" to "${page}2"),
            one + ("origin" to VideoSiteInfo.postId(1, false, "one")),
            one + ("state" to "error"), one + ("state" to "gone"))) {
            assertFalse(first.hasCopy(listOf(other)))
        }
    }

    @Test fun markedAdmissionDistinguishesReplacementsFromMoves() {
        val page = "https://www.instagram.com/p/example/?img_index=3"
        val id = VideoSiteInfo.postId(3, false, "three")
        val selected = PostMediaAdmission(page, id)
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

    @Test fun videoSavedAloneIsFoundByTheWholePost() {
        val page = "https://www.instagram.com/p/example/"
        // Download options and Quick Share save the entry id alone. The queue looks for it from the item's own link.
        val saved = mapOf("page_url" to page, "origin" to VideoSiteInfo.postId(3, false, "clip"), "state" to "finished",
            "url_display" to "https://cdn.test/old.mp4")
        assertTrue(PostMediaAdmission("$page?img_index=3", VideoSiteInfo.postId(3, false, "clip")).hasCopy(listOf(saved)))
        assertFalse(PostMediaAdmission("$page?img_index=4", VideoSiteInfo.postId(4, false, "other")).hasCopy(listOf(saved)))
    }

    @Test fun collisionWithADownloadSavedBeforeMarksIsADuplicate() {
        val page = "https://www.instagram.com/p/example/"
        val link = "https://cdn.test/v/clip.mp4?oe=1"
        val selected = PostMediaAdmission("$page?img_index=3", VideoSiteInfo.postId(3, false, "clip"))
        val old = mapOf("id" to "d", "page_url" to page, "state" to "paused", "url_display" to "https://cdn.test/v/clip.mp4")
        val duplicate = mapOf("ok" to false, "code" to "DUPLICATE", "id" to "d")
        // Without a collision an unmarked download proves nothing, so the video is still added.
        assertFalse(selected.hasCopy(listOf(old)))
        for (row in listOf(old, old + ("state" to "error"), old + ("origin" to "queue-1:video-3"))) {
            assertEquals(duplicate, selected.checkedAdd(duplicate, listOf(row), link))
        }
        for (row in listOf(old - "url_display", old + ("url_display" to "https://cdn.test/v/other.mp4"),
            old + ("page_url" to "https://www.instagram.com/p/another/"), old + ("sound" to true), old + ("state" to "gone"),
            old + ("id" to "e"), old + ("origin" to VideoSiteInfo.postId(3, false, "other")))) {
            assertEquals("SITE_UNAVAILABLE", selected.checkedAdd(duplicate, listOf(row), link)["code"])
        }
        assertEquals("SITE_UNAVAILABLE", selected.checkedAdd(duplicate, listOf(old))["code"])
        val photo = PostMediaAdmission("$page?img_index=2", VideoSiteInfo.postId(2, true, "https://cdn.test/v/p.jpg"))
        val entry = JSONObject()
        photo.settlePhotoCollision(entry, duplicate, listOf(old + ("url_display" to "https://cdn.test/v/p.jpg")), false,
            "https://cdn.test/v/p.jpg?oe=1") { error("a download that has not failed is left alone") }
        assertEquals("duplicate", entry.getString("result"))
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

    @Test fun aPrivatePostKeepsItsSiteOutOfStatsAndYourAccountOutOfItsReads() {
        val page = "https://www.instagram.com/p/example/"
        val spec = mapOf("pageUrl" to page, "signIn" to VideoSites.SIGN_IN_AUTO)
        assertEquals(mapOf("pageUrl" to page, "signIn" to VideoSites.SIGN_IN_OFF, "noSite" to true), privatePostSpec(spec, account = false))
        // Read with your account because you asked: without it the items can't be read again.
        assertEquals(spec + ("noSite" to true), privatePostSpec(spec, account = true))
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
