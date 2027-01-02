package com.maglev.engine.share

import com.maglev.engine.WithEnglishTexts
import com.maglev.engine.videosites.BatchRules
import com.maglev.engine.videosites.PhotoReader
import com.maglev.engine.videosites.PlaylistQueue
import com.maglev.engine.videosites.PostMediaAdmission
import com.maglev.engine.videosites.SyncCheckpoint
import com.maglev.engine.videosites.WorkStore
import com.maglev.engine.videosites.VideoSites
import com.maglev.engine.videosites.VideoHosts
import com.maglev.engine.videosites.VideoSiteInfo
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class PostSelectionTest : WithEnglishTexts() {
    private val six = (1..6).map { PostTile(it, true, "https://example.test/small$it") }

    @Test fun twoOfSixKeepTheirPositionsEvenIfTheCardChanges() {
        val selection = PostSelection()
        selection.set(six, false)
        assertTrue(selection.picked(six).isEmpty())
        selection.set(listOf(six[4], six[1]), true)
        val picked = selection.picked(six)
        selection.set(six, true)
        assertEquals(6, selection.picked(six).size)
        assertEquals(listOf(2, 5), picked.map { it.position })
        val entries = postEntries(picked, six.size, "Garden", false) { p, count -> "post/$p/$count" }
        assertEquals(listOf("Garden 2", "Garden 5"), entries.map { it["title"] })
        assertEquals(listOf("post/2/6", "post/5/6"), entries.map { it["url"] })
        assertTrue(entries.none { it.containsKey("kind") })
    }

    @Test fun photoOnlyBulkChangesPreserveHiddenVideo() {
        val selection = PostSelection()
        val mixed = six.toMutableList()
        mixed[2] = PostTile(3, false, null, "clip")
        selection.set(mixed, false)
        selection.set(mixed.filter { it.photo }, true)
        assertEquals(listOf(1, 2, 4, 5, 6), selection.picked(mixed).map { it.position })
        selection.set(listOf(mixed[2]), true)
        val entries = postEntries(selection.picked(mixed), 6, "Trip", true) { p, _ -> "post/$p" }
        assertEquals("video", entries[2]["kind"])
        assertEquals("photo", entries[3]["kind"])
        val id = entries[2].getValue("id")
        assertEquals("video-3@67905ad3cc2dd52b1f5f6a6d2814de0396618b29b4238b9af5207aeb69936e6d", id)
        assertTrue(VideoSiteInfo.matchesPostEntry(id, 3, false, "clip"))
        assertFalse(VideoSiteInfo.matchesPostEntry(id, 3, false, "replacement"))
        assertFalse(VideoSiteInfo.matchesPostEntry(id, 3, false, null))
    }

    @Test fun missingVideoIdentityCannotBeSelectedOrQueued() {
        for (id in listOf(null, "", "  ")) {
            val video = PostTile(2, false, "https://example.test/thumb", id)
            val mixed = listOf(six.first(), video, PostTile(3, false, null, "clip"))
            val selection = PostSelection()
            assertFalse(selection.checked(video))
            assertTrue(selection.picked(listOf(video)).isEmpty())
            selection.set(mixed, false)
            selection.set(listOf(video), true)
            assertTrue(selection.picked(mixed).isEmpty())
            selection.set(mixed, true)
            assertEquals(listOf(1, 3), selection.picked(mixed).map { it.position })
            val entries = postEntries(mixed, 3, "Trip", true) { p, count -> "post/$p/$count" }
            assertEquals(listOf("post/1/3", "post/3/3"), entries.map { it["url"] })
        }
    }

    @Test fun onlyOwnMarkCanRecoverAnInterruptedSelection() {
        val id = VideoSiteInfo.postId(2, true, "original")
        val other = mapOf("origin" to BatchRules.mark("another", id))
        val legacy = mapOf("id" to "same-page")
        val ours = mapOf("origin" to BatchRules.mark("q", id))
        val list = listOf(legacy, other)
        assertNull(BatchRules.recoveredAdd(list, "q", id, false) { legacy })
        assertEquals(ours, BatchRules.recoveredAdd(list + listOf(ours), "q", id, false) { legacy })
        assertEquals(legacy, BatchRules.recoveredAdd(list, "q", "old", false) { legacy })
        assertNull(BatchRules.recoveredAdd(list, "q", "old", true) { legacy })
    }

    @Test fun renewedOriginalAndProviderIdentity() {
        val url = "https://scontent.cdninstagram.com/v/full1.jpg"
        val p = VideoSiteInfo.Photo("$url?oe=1", null, null, "jpg", 2, "")
        assertEquals(url, p.identity)
        assertEquals(p.identity, p.copy(url = "$url?oe=2&oh=new").identity)
        assertNotEquals(p.identity, p.copy(url = "https://scontent.cdninstagram.com/v/full2.jpg?oe=1").identity)
        val item = JSONObject().put("id","42").put("thumbnails", JSONArray().put(JSONObject().put("url",url)))
        val raw = JSONObject().put("extractor_key","Pinterest")
        val photos = VideoSiteInfo.photosOf(raw.put("images",VideoSites.imagesOf(raw, JSONArray().put(item))))
        assertEquals("media:Pinterest:42", photos.single().identity)
    }

    @Test fun sixImageReadResolvesOnlyTwoOriginalsAndNames() {
        val images = JSONArray()
        for (p in 1..6) {
            fun size(w: Int) = JSONObject().put("url", "https://example.test/$p-$w.jpg").put("width", w).put("height", w)
            images.put(JSONObject().put("position", p).put("candidates", JSONArray().put(size(160)).put(size(1600))))
        }
        val photos = VideoSiteInfo.photosOf(JSONObject().put("images", images))
        val tiles = photos.map { PostTile(it.position, true, photoPreview(it.url, it.preview), it.identity) }
        assertEquals(6, tiles.size)
        assertTrue(tiles.all { it.preview!!.endsWith("-160.jpg") })
        val selection = PostSelection()
        selection.set(tiles.filter { it.position !in listOf(2, 5) }, false)
        val entries = postEntries(selection.picked(tiles), tiles.size, "Garden", false) { p, _ ->
            VideoHosts.photoLink("https://www.instagram.com/p/example/", p)
        }
        val files = entries.map { e ->
            val page = e.getValue("url")
            val original = photos.single { it.position == VideoHosts.photoPosition(page) }
            val id = e.getValue("id")
            assertTrue(VideoSiteInfo.matchesPostEntry(id, original.position, true, original.url))
            assertFalse(VideoSiteInfo.matchesPostEntry(id, original.position, true, photos[original.position].url))
            assertFalse(VideoSiteInfo.matchesPostEntry(id, original.position, false, original.url))
            assertFalse(VideoSiteInfo.matchesPostEntry("photo-" + original.position, original.position, true, original.url))
            val name = VideoSiteInfo.withExt(e.getValue("title"), original.ext)
            original.url to VideoSiteInfo.photoAddOptions(original, page, name, null)["name"]
        }
        assertEquals(listOf("https://example.test/2-1600.jpg" to "Garden 2.jpg", "https://example.test/5-1600.jpg" to "Garden 5.jpg"), files)
    }

    @Test fun shortenedCarouselCannotSubstituteAnotherVideo() {
        val raw = JSONObject("""{"entries":[{"formats":[{}]}]}""")
        assertTrue(VideoSites.requestedVideoMissing(raw, 2))
    }

    @get:Rule val workTmp = TemporaryFolder()
    private val galleryPage = "https://www.reddit.com/gallery/abc123"

    private fun gallery(): JSONObject {
        val post = JSONObject().put("id", "abc123").put("title", "Garden")
        val metadata = JSONObject()
        val items = JSONArray()
        for (i in 6 downTo 1) {
            items.put(JSONObject().put("media_id", "p$i"))
            metadata.put("p$i", JSONObject("""{"e":"Image","s":{"u":"https://preview.redd.it/$i.jpg?x=a&amp;y=b","x":1600,"y":1600},"p":[{"u":"https://preview.redd.it/$i-small.jpg","x":128,"y":128}]}"""))
        }
        post.put("gallery_data", JSONObject().put("items", items)).put("media_metadata", metadata)
        return post
    }

    @Test fun twoOfSixGalleryOriginalsReachQueueAdmission() {
        val page = galleryPage
        val html = """<script type="application/json">${gallery()}</script>"""
        fun read(link: String) = VideoSiteInfo.build(PhotoReader.redditGallery(VideoHosts.postLink(link), html)!!)
        val info = read(page)
        val tiles = info.photos.map { PostTile(it.position, true, photoPreview(it.url, it.preview), it.identity) }
        assertEquals(6, tiles.size)
        val selection = PostSelection()
        selection.set(tiles, false)
        selection.set(listOf(tiles[4], tiles[1]), true)
        val entries = postEntries(selection.picked(tiles), tiles.size, info.title, false) { pos, _ ->
            VideoHosts.photoLink(page, pos)
        }
        val dir = workTmp.newFolder()
        val store = WorkStore()
        val cp = SyncCheckpoint()
        val lock = Any()
        val queue = JSONObject().put("id", "garden").put("kind", "queue").put("state", "running")
            .put("quality", "photo").put("entries", JSONArray(entries.map { JSONObject(it).put("result", "waiting") }))
        store.save(dir, queue)
        val rows = mutableListOf<Map<String, Any?>>()
        val requests = entries.map { entry ->
            val link = entry.getValue("url")
            val id = entry.getValue("id")
            val position = VideoHosts.photoPosition(link)!!
            val photo = read(link).photos.single { it.position == position }
            assertTrue(VideoSiteInfo.matchesPostEntry(id, position, true, photo.identity))
            val selected = PostMediaAdmission(link, id)
            assertTrue(PlaylistQueue.claimWithStore(store, dir, lock, cp, "garden", id,
                there = { selected.hasCopy(rows) }, snap = emptyMap()))
            val name = VideoSiteInfo.withExt(VideoSiteInfo.cleanTitle(entry.getValue("title")), photo.ext)
            val options = VideoSiteInfo.photoAddOptions(photo, link, name, null)
            assertEquals(true, options["fromRead"])
            assertEquals(true, options["photoSuffix"])
            rows.add(mapOf("page_url" to options["pageUrl"], "origin" to BatchRules.mark("garden", id), "state" to "queued"))
            assertTrue(selected.hasCopy(rows))
            photo.url to options["name"]
        }
        assertEquals(listOf(
            "https://preview.redd.it/5.jpg?x=a&y=b" to "Garden 2.jpg",
            "https://preview.redd.it/2.jpg?x=a&y=b" to "Garden 5.jpg",
        ), requests)
    }

    @Test fun publicGalleryUsesPostOrderAndOnlyExplicitOriginals() {
        val page = galleryPage
        val post = gallery()
        val metadata = post.getJSONObject("media_metadata")
        fun read() = PhotoReader.redditGallery(page, """<script type="application/json">$post</script>""")
        val result = read()!!
        assertEquals("Garden", result.getString("title"))
        val photos = VideoSiteInfo.photosOf(result)
        assertEquals(6, photos.size)
        assertEquals("media:Reddit:p5", photos[1].identity)
        assertEquals(listOf(5,2).map { "https://preview.redd.it/$it.jpg?x=a&y=b" }, listOf(photos[1].url, photos[4].url))
        assertEquals("https://preview.redd.it/5-small.jpg", photos[1].preview)
        post.put("id", "unrelated")
        assertNull(read())
        post.put("id", "abc123")
        metadata.getJSONObject("p2").getJSONObject("s").put("u", "https://example.test/cover.jpg")
        assertNull(read())
    }

    @Test fun mixedBoardKeepsTheBoardTitleAndTheChosenVideo() {
        val raw = JSONObject("""{"extractor_key":"PinterestCollection","title":"Garden","entries":[
            {"id":"clip1","title":"Pin","formats":[{"url":"https://example.test/first.mp4"}]},
            {"id":"pin2","thumbnails":[{"url":"https://i.pinimg.com/originals/2.jpg","width":900,"height":900}]},
            {"id":"clip3","formats":[{"url":"https://example.test/third.mp4"}]}]}""")
        val first = VideoSites.trim(raw)
        assertEquals("Garden", first.getString("title"))
        assertEquals(listOf(2), VideoSiteInfo.photosOf(first).map { it.position })
        val video = VideoSiteInfo.videoItemsOf(first).last()
        val id = VideoSiteInfo.postId(video.position, false, video.mediaId)
        assertTrue(VideoSiteInfo.matchesPostEntry(id, 3, false, VideoSites.trim(raw, 3).getString("id")))
        raw.getJSONArray("entries").getJSONObject(2).put("id", "other")
        assertFalse(VideoSiteInfo.matchesPostEntry(id, 3, false, VideoSites.trim(raw, 3).getString("id")))
        raw.getJSONArray("entries").remove(2)
        assertTrue(VideoSites.requestedVideoMissing(raw, 3))
    }

    @Test fun boardBeyondTwenty() {
        val pins = JSONArray()
        repeat(500) { pins.put(JSONObject("""{"thumbnails":[{"url":"https://i.pinimg.com/originals/$it.jpg"}]}""")) }
        val board = JSONObject().put("extractor_key", "PinterestCollection")
        board.put("entries", pins)
        assertFalse(VideoSites.boardTooLarge(board))
        val images = VideoSites.imagesOf(board, pins)!!
        pins.put(JSONObject())
        assertTrue(VideoSites.boardTooLarge(board))
        assertEquals(500, images.length())
        assertEquals(500, images.getJSONObject(499).getInt("position"))
        assertEquals(500, VideoHosts.photoPosition(VideoHosts.photoLink("https://www.pinterest.com/alice/garden/", 500)))
        assertNull(VideoHosts.photoPosition("https://www.pinterest.com/alice/garden/?img_index=501"))
    }

    @Test fun adjacentIndicesAreReplaced() {
        val page = "https://www.instagram.com/p/example/?img_index=1&img_index=3&x=a%2Bb&img_index=4&%69mg_index=3#old"
        val nested = "https://www.instagram.com/p/example/?next=a?img_index=3"
        assertEquals(5, VideoHosts.photoPosition(VideoHosts.photoLink(nested, 5)))
        for (n in listOf(2, 5)) assertEquals("https://www.instagram.com/p/example/?x=a%2Bb&img_index=$n", VideoHosts.photoLink(page, n))
    }

    @Test fun unreadablePostsNamePhotosAndOfferTheBrowser() {
        assertTrue(VideoHosts.isPostLink(galleryPage))
        assertEquals("Couldn't read this post", QuickShareText.errorTitle("SITE_NO_VIDEO", post = true))
        assertEquals("Maglev couldn't find any photos or videos to save. Open the post in Maglev's browser.",
            QuickShareText.errorBody("SITE_NO_VIDEO", post = true))
        assertEquals("No media here", QuickShareText.errorTitle("SITE_NO_VIDEO"))
    }

    @Test fun instagramRanksPartialDimensionsButNeverAssumesAnUnknownIsLarger() {
        val base = "https://scontent.cdninstagram.com/a.jpg"
        val measured = JSONObject().put("url", "$base?measured").put("width", 240).put("height", 300)
        fun resolve(pair: List<JSONObject>): VideoSiteInfo.Photo {
            val raw = JSONObject().put("extractor_key", "Instagram").put("thumbnails", JSONArray(pair))
            return VideoSiteInfo.photosOf(raw.put("images", VideoSites.imagesOf(raw, null))).single()
        }
        val wide = JSONObject().put("url", "$base?wide").put("width", 1600)
        val short = JSONObject().put("url", "$base?short").put("height", 300)
        assertEquals("$base?wide", resolve(listOf(wide, short)).url)
        assertEquals("$base?wide", resolve(listOf(short, wide)).url)
        for (dimension in listOf("width", "height", null)) {
            val other = JSONObject().put("url", "$base?other")
            if (dimension != null) other.put(dimension, 1600)
            for (pair in listOf(listOf(measured, other), listOf(other, measured))) {
                val photo = resolve(pair)
                assertEquals(if (dimension == null) "$base?measured" else "$base?other", photo.url)
                if (dimension == null) assertNull(photo.preview)
                else assertEquals("$base?measured", photo.preview)
            }
        }
    }

    @Test fun instagramKeepsSizedQueryVariantsSeparateFromIdentity() {
        val base = "https://scontent.cdninstagram.com/a.jpg"
        fun size(query: String, w: Int, h: Int) = JSONObject().put("url", base + query).put("width", w).put("height", h)
        val raw = JSONObject().put("extractor_key", "Instagram")
        for (width in listOf(0, 240, 1080)) {
            val sizes = JSONArray().put(size("?full#small", 160, 200)).put(size("?small", width, 300)).put(size("?full", 1080, 1350))
            raw.put("thumbnails", sizes)
            val photos = VideoSites.imagesOf(raw, null)
            val photo = VideoSiteInfo.photosOf(raw.put("images", photos)).single()
            assertEquals("$base?small", photoPreview(photo.url, photo.preview))
            assertEquals("$base?full", photo.url)
            assertEquals(base, photo.identity)
        }
    }

    @Test fun blueskySuffixlessThumbnailsReachTheSharePicker() {
        val thumbs = listOf(
            "bafkreihstpathglzc5gmamfrgd5kqhylhmx7zj476unhklp2tjhfmpjhnq",
            "bafkreigp4ctjqmrqz3h53zfsbuteqxg7sutz7gbwgaro3ssevesyvcgx6u",
            "bafkreibxsvorxvbjujxjyiqvqao4czwcai3j634ijtbozzprtgz5evhlzi",
            "bafkreihntm263oa6cggjdodxtodsvj4ynfsrnbkzjktnv4eo3egnfzpuzq",
        ).map { "https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:yqfmy2p54vqgekrcz5zzykhl/$it" }
        val originals = thumbs.map { it.replace("feed_thumbnail", "feed_fullsize") }
        val items = originals.mapIndexed { i, url ->
            PhotoReader.Item(listOf(PhotoReader.Size(url, 0, 0)), preview = thumbs[i])
        }
        val raw = PhotoReader.answer("Bluesky", "Post", "https://bsky.app/profile/esa.int/post/3n4ugt6qah22q", items)!!
        val photos = VideoSiteInfo.build(raw).photos
        assertEquals(originals, photos.map { it.url })
        assertEquals(thumbs, photos.map { photoPreview(it.url, it.preview) })
        // The site's thumbnail is the whole picture, 1000 pixels long, so the carousel needs no other size.
        assertEquals(thumbs, photos.map { photoPreview(it.url, it.whole) })
        assertEquals(thumbs.first(), raw.getString("thumbnail"))
        for (bad in listOf(thumbs.first() + "@other", thumbs.first() + "?size=full", originals.first())) {
            assertNull(VideoSiteInfo.providerPreview("Bluesky", originals.last(), bad))
        }
    }

    @Test fun blueskyThumbNeverBecomesAnOriginalOrAnIdentity() {
        val thumb = "https://cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/photo1@jpeg"
        val original = "https://pds.example/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Aabc&cid=photo1#format=png"
        fun read(hint: String) = PhotoReader.answer("Bluesky", "Post", "https://bsky.app/profile/example/post/1",
            listOf(PhotoReader.Item(listOf(PhotoReader.Size(original, 0, 0)), preview = hint)))!!
        val answer = read(thumb)
        val raw = answer.getJSONArray("images").getJSONObject(0)
        assertEquals(thumb, raw.getString("preview"))
        assertEquals(1, raw.getJSONArray("candidates").length())
        val photo = VideoSiteInfo.photosOf(answer).single()
        assertEquals(thumb, photo.preview)
        assertEquals(original, photo.url)
        assertEquals(original, photo.identity)
        for (bad in listOf(thumb.replace("photo1", "photo2"), thumb.replace("abc", "xyz"), original, thumb.replace("thumbnail", "fullsize"), thumb.replace("app/", "app@127.0.0.1/"), "")) {
            assertFalse(read(bad).has("thumbnail"))
            raw.put("preview", bad)
            assertNull(VideoSiteInfo.photosOf(answer).single().preview)
        }
    }

    @Test fun mixedXPostUsesOnlyConsistentMediaEvidence() {
        val video = JSONObject("""{"type":"video","video_info":{"variants":[
            {"url":"https://video.twimg.com/ext_tw_video/123456789/vid/file.mp4"},
            {"url":"https://video.twimg.com/ext_tw_video/123456789/pl/list.m3u8"}
        ]}}""")
        val page = "https://x.com/example/status/987654321"
        val photo = JSONObject("""{"type":"photo","media_url_https":"https://pbs.twimg.com/media/photo.jpg"}""")
        val post = JSONObject().put("mediaDetails", JSONArray().put(photo).put(video))
        fun read() = VideoSiteInfo.build(PhotoReader.xPost(page, post)!!)
        val info = read()
        assertEquals("123456789", info.videoItems.single().mediaId)
        val entry = QuickVideoFlow.itemsSpec(info, page, true, "best")["entries"] as List<*>
        val key = (entry.last() as Map<*, *>)["id"] as String
        assertTrue(VideoSiteInfo.matchesPostEntry(key, 2, false, "123456789"))
        assertFalse(VideoSiteInfo.matchesPostEntry(key, 2, false, "987654321"))
        video.put("media_key", "7_987654321")
        assertNull(read().videoItems.single().mediaId)
        video.remove("media_key")
        video.getJSONObject("video_info").getJSONArray("variants").put(JSONObject().put("url", "https://video.twimg.com/amplify_video/123456780/vid/b.mp4"))
        assertNull(read().videoItems.single().mediaId)
        video.remove("video_info")
        assertNull(read().videoItems.single().mediaId)
        video.put("id_str", "123456789")
        assertEquals("123456789", read().videoItems.single().mediaId)
    }

    @Test fun positionalQueueRecoveryRequiresItsOwnReceipt() {
        val q = JSONObject("""{"id":"q","quality":"photo"}""")
        val e = JSONObject("""{"id":"photo-3","url":"https://example.org/post?img_index=3"}""")
        val other = mapOf("id" to "wrong", "page_url" to e.getString("url"))
        val ours = other + mapOf("id" to "right", "origin" to "q:photo-3")
        assertNull(PlaylistQueue.findAdd(q, e, mapOf("downloads" to listOf(other))))
        assertEquals("right", PlaylistQueue.findAdd(q, e, mapOf("downloads" to listOf(other, ours))))
        assertFalse(VideoSiteInfo.matchesPostEntry("photo-3", 3, true, "replacement"))
    }

    @Test fun fiveHundredItemsKeepTheirTicksInBothViews() {
        val tiles = List(500) { PostTile(it + 1, true, null, "image-$it") }
        val selection = PostSelection()
        selection.set(tiles, false)
        val place = PostPlace()
        for (i in listOf(0, 499)) {
            place.at(tiles[i])
            selection.set(listOf(tiles[i]), true)
            place.switchView(tiles.size)
            assertEquals(i, place.index(tiles))
        }
        assertEquals(listOf(1, 500), selection.picked(tiles).map { it.position })
    }

    @Test fun tenOpenOnTheCarouselAndElevenOnTheAlbum() {
        assertFalse(PostPlace().album(2))
        assertFalse(PostPlace().album(10))
        assertTrue(PostPlace().album(11))
        assertTrue(PostPlace().album(500))
    }

    @Test fun aChosenViewStaysWhenTheNumberOfItemsChanges() {
        val place = PostPlace()
        place.switchView(11)
        assertFalse(place.album(11))
        assertFalse(place.album(500))
        place.switchView(11)
        assertTrue(place.album(4))
    }

    @Test fun thePlaceHoldsBetweenAllAndPhoto() {
        // The third item is the video that Photo leaves out.
        val all = List(5) { PostTile(it + 1, it != 2, null, "item-$it") }
        val photos = all.filter { it.photo }
        val place = PostPlace()
        assertEquals(0, place.index(all))
        place.at(all[3])
        assertEquals(3, place.index(all))
        assertEquals(2, place.index(photos))
        assertEquals("item-3", photos[place.index(photos)].identity)
        place.at(all[2])
        assertEquals("item-3", photos[place.index(photos)].identity)
        place.at(all[4])
        assertEquals(photos.lastIndex, place.index(photos))
        assertEquals(1, place.index(all.take(2)))
    }

    @Test fun theAlbumMovesThePlaceOnlyWhenItLeavesTheScreen() {
        assertEquals(7, placeInAlbum(7, 6, 17))
        assertEquals(9, placeInAlbum(7, 9, 20))
        assertEquals(3, placeInAlbum(30, 3, 14))
    }

    @Test fun photosAndVideosAreNumberedApart() {
        val tiles = listOf(true, false, true, true, false).mapIndexed { i, photo -> PostTile(i + 1, photo, null, "item-$i") }
        assertEquals(listOf("Photo 1 of 3", "Video 1 of 2", "Photo 2 of 3", "Photo 3 of 3", "Video 2 of 2"), tileNames(tiles))
        assertEquals("Photo 2 of 3, picked", QuickShareText.pictureState(tileNames(tiles)[2], true))
        assertEquals("3 / 5", QuickShareText.place(3, tiles.size))
    }

    @Test fun thePicturesGiveWayFirstButStayVisible() {
        assertEquals(316, pictureHeight(316, 900, 120))
        assertEquals(200, pictureHeight(316, 200, 120))
        assertEquals(120, pictureHeight(316, -40, 120))
        // Fewer rows than the least height take only what they need.
        assertEquals(90, pictureHeight(90, 900, 120))
    }

    @Test fun xPreviewLeavesTheOriginalAndItsIdentityAlone() {
        val original = "https://pbs.twimg.com/media/Photo?format=png&name=orig"
        val answer = PhotoReader.answer("X", "Post", "https://x.com/a/status/12345",
            listOf(PhotoReader.Item(listOf(PhotoReader.Size(original, 2048, 1024)))))!!
        val photo = VideoSiteInfo.photosOf(answer).single()
        assertEquals(original, photo.url)
        assertEquals(original, photo.identity)
        val small = "https://pbs.twimg.com/media/Photo?format=png&name=small"
        assertEquals(small, answer.getJSONArray("images").getJSONObject(0).getString("preview"))
        assertEquals(small, photoPreview(photo.url, photo.preview))
        assertEquals("https://pbs.twimg.com/media/Photo?format=png&name=medium", photoPreview(photo.url, photo.whole))
    }

    @Test fun originalIsNeverAThumbnail() {
        assertNull(photoPreview("full", "full"))
        assertNull(photoPreview("full#original", "full#preview"))
        assertEquals("small", photoPreview("full", "small"))
    }
}
