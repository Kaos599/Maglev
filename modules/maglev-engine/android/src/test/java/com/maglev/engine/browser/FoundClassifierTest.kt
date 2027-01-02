package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FoundClassifierTest {
    private fun net(url: String, accept: String? = null, range: Boolean = false, hls: Boolean = false) =
        FoundClassifier.classifyNetwork(url, accept, range, hls)

    private fun page(url: String, hint: String? = null) = FoundClassifier.classifyPage(url, hint)

    // ---- network: video and audio ----

    @Test fun watchEndpointStaysAPageHintUntilTheResponseArrives() {
        for (url in listOf("https://cdn.test/watch/m3u8?token=abc", "https://cdn.test/v/WATCH/M3U8/")) {
            assertNull(net(url))
            assertEquals("hls", page(url)?.stream)
            assertEquals("mp4", FoundClassifier.classifyWhole(url, "video/mp4")?.ext)
        }
        for (url in listOf("https://watch/m3u8", "https://cdn.test/watch/m3u8/no", "https://cdn.test/?next=/watch/m3u8")) {
            assertNull(net(url))
            assertNull(page(url))
        }
    }

    @Test fun networkVideoExtensions() {
        for (e in listOf("mp4", "m4v", "webm", "mkv", "mov", "avi", "ts")) {
            val c = net("https://cdn.example.com/v/clip.$e")
            assertNotNull(e, c)
            assertEquals(e, "video", c!!.kind)
            assertEquals(e, e, c.ext)
            assertNull(e, c.stream)
        }
    }

    @Test fun smoothStreamingRequiresManifestPathOrMime() {
        for (url in listOf("https://cdn.test/show.ism/Manifest?range=90&v=3", "https://cdn.test/LIVE.ISML/manifest")) {
            val c = net(url)!!
            assertEquals("smooth", c.stream)
            assertEquals(c, page(url, "video"))
            assertEquals(c, PageScan.classifyDownload(url, "application/xml"))
            assertEquals(url, FoundClassifier.item(url, c, "network", "", "")?.url)
        }
        assertNull(net("https://cdn.test/show.ism/QualityLevels(64000)/Fragments(audio=17)", "audio/mp4", true))
        val type = "application/vnd.ms-sstr+xml"
        val opaque = "https://cdn.test/resource"
        assertEquals("smooth", FoundClassifier.classifyByMime(opaque, "$type; charset=utf-8")?.stream)
        assertEquals("smooth", PageScan.classifyDownload(opaque, type)?.stream)
        assertEquals(type, StreamSniff.parse("""{"n":"A","t":"m","u":"$opaque","m":"$type"}""", "A")?.mime)
        assertNull(PageScan.classifyDownload("https://cdn.test/file.apk", type)?.stream)
        for (path in listOf("movie.ism", "Manifest", "watch?q=a.ism/Manifest", "a.ism/Manifest(format=m3u8-aapl)", "a.ism/QualityLevels(30)/Fragments(video=0)")) {
            assertNull(path, net("https://cdn.test/$path"))
        }
    }

    @Test fun networkCaptionsAreFilesAndCannotTurnAnInstallerIntoACaption() {
        for (ext in listOf("ttml", "dfxp", "srt", "vtt")) {
            val url = "https://cdn.test/en.$ext?language=en"
            assertEquals("other", net(url)?.kind)
            assertEquals(ext, PageScan.toItem(ScanEntry(url, "caption", 0, 0), "", "")?.ext)
        }
        val exact = "https://cdn.test/subtitle?range=4&lang=de"
        assertEquals(exact, PageScan.toItem(ScanEntry(exact, "caption", 0, 0, mime = "text/vtt"), "", "")?.url)
        assertNull(PageScan.toItem(ScanEntry("https://cdn.test/x.apk", "caption", 0, 0), "", ""))
    }

    @Test fun networkAudioExtensions() {
        for (e in listOf("mp3", "m4a", "aac", "flac", "ogg", "opus", "wav")) {
            val c = net("https://cdn.example.com/a/track.$e")
            assertNotNull(e, c)
            assertEquals(e, "audio", c!!.kind)
        }
    }

    @Test fun hlsPlaylistIsAVideoStream() {
        val c = net("https://cdn.example.com/live/master.m3u8")!!
        assertEquals("video", c.kind)
        assertEquals("hls", c.stream)
    }

    @Test fun dashManifestIsAVideoStream() {
        val c = net("https://cdn.example.com/live/manifest.mpd")!!
        assertEquals("video", c.kind)
        assertEquals("dash", c.stream)
    }

    @Test fun tsIsIgnoredOnceAnHlsPlaylistWasSeen() {
        assertNull(net("https://cdn.example.com/seg/0001.ts", hls = true))
        assertNotNull(net("https://cdn.example.com/seg/0001.ts", hls = false))
    }

    @Test fun networkIgnoresImagesDocumentsAndOthers() {
        for (e in listOf("jpg", "png", "gif", "webp", "svg", "pdf", "zip", "js", "css", "html", "json")) {
            assertNull(e, net("https://cdn.example.com/x/file.$e"))
        }
    }

    @Test fun networkUsesAcceptOnRangedRequestsWithoutExtension() {
        assertEquals("video", net("https://cdn.example.com/stream/12345", accept = "video/mp4", range = true)!!.kind)
        assertEquals("audio", net("https://cdn.example.com/stream/12345", accept = "audio/mpeg", range = true)!!.kind)
        assertNull(net("https://cdn.example.com/stream/12345", accept = "video/mp4", range = false))
        assertNull(net("https://cdn.example.com/stream/12345", accept = "*/*", range = true))
    }

    @Test fun aQueryThatNamesThePlaylistIsEnoughWithoutAnEnding() {
        for (u in listOf(
            "https://cdn.test/get/77?format=m3u8", "https://cdn.test/get/77?id=3&Format=M3U8&sig=a%2Fb", "https://cdn.test/x.php?type=m3u8",
            "https://cdn.test/get?mime=application%2Fx-mpegURL", "https://cdn.test/v1/manifest?type=hls", "https://cdn.test/v1/playlist/?protocol=hls",
        )) assertEquals(u, "hls", net(u, accept = "*/*")?.stream)
        for (u in listOf("https://cdn.test/get/77?format=mpd", "https://cdn.test/master?type=dash", "https://cdn.test/get?mime=application/dash+xml")) {
            val c = net(u)!!
            assertEquals(u, "dash", c.stream)
            assertEquals(u, "mpd", c.ext)
            assertTrue(u, FoundClassifier.namedByQuery(u, c))
        }
        assertEquals("hls", page("https://cdn.test/get/77?format=m3u8", "video")?.stream)
        assertNull("a link only counts by its ending", page("https://cdn.test/get/77?format=m3u8"))
        val named = "https://cdn.test/a.m3u8?format=mpd"
        assertEquals("the ending comes first", "hls", net(named)?.stream)
        assertFalse(FoundClassifier.namedByQuery(named, net(named)!!))
    }

    @Test fun aQueryThatOnlyMentionsAPlaylistIsNone() {
        for (u in listOf(
            "https://site.test/collect?type=m3u8", "https://stats.site.test/b?format=m3u8", "https://site.test/v1/events/stream?type=hls",
            "https://site.test/b?type=hls", "https://site.test/api/play?type=hls", "https://site.test/player.js?format=m3u8",
            "https://cdn.test/stream/segment/4?type=dash", "https://cdn.test/stream/key?format=hls", "https://site.test/x?format=m3u8&page=https%3A%2F%2Fsite.test%2Fa",
            "https://site.test/x?format=m3u8&type=dash", "https://site.test/x?format=notm3u8", "https://site.test/x?name=m3u8", "https://site.test/x?m3u8",
            "https://site.test/cover.jpg?format=m3u8",
        )) assertNull(u, net(u, accept = "*/*"))
        val list = "https://cdn.test/get/77?format=m3u8"
        for (a in listOf("text/html,application/xhtml+xml", "image/avif,image/webp,*/*", "text/css,*/*;q=0.1", "application/json")) assertNull(a, net(list, accept = a))
        assertEquals("hls", net(list, accept = "application/json, text/plain, */*")?.stream)
    }

    @Test fun networkSkipsBlobDataAndOtherSchemes() {
        assertNull(net("blob:https://example.com/3f2a"))
        assertNull(net("data:video/mp4;base64,AAAA"))
        assertNull(net("ftp://example.com/a.mp4"))
    }

    // ---- extension, query and fragment ----

    @Test fun extensionIgnoresQueryAndFragment() {
        assertEquals("mp4", FoundClassifier.extensionOf("https://e.com/a/b.mp4?token=1.2.3"))
        assertEquals("mp4", FoundClassifier.extensionOf("https://e.com/a/b.MP4#t=10"))
        assertEquals("mp4", FoundClassifier.extensionOf("https://e.com/a/b.mp4?x=y#frag"))
    }

    @Test fun extensionTakesTheLastSuffix() = assertEquals("gz", FoundClassifier.extensionOf("https://e.com/a.tar.gz"))

    @Test fun extensionIsNullWithoutADotInTheLastSegment() {
        assertNull(FoundClassifier.extensionOf("https://e.com/v1.2/stream"))
        assertNull(FoundClassifier.extensionOf("https://e.com/"))
        assertNull(FoundClassifier.extensionOf("https://e.com/file."))
    }

    @Test fun extensionDotInQueryDoesNotCount() = assertNull(FoundClassifier.extensionOf("https://e.com/watch?v=a.mp4"))

    // ---- page scan: every file extension the scan recognises ----

    @Test fun pageDocumentExtensions() {
        for (e in listOf("pdf", "epub", "mobi", "djvu", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "txt", "rtf", "csv", "md")) {
            val c = page("https://e.com/files/book.$e")
            assertNotNull(e, c)
            assertEquals(e, "document", c!!.kind)
            assertFalse(e, c.installer)
        }
    }

    @Test fun pageOtherExtensions() {
        for (e in listOf("zip", "rar", "7z", "tar", "gz", "bz2", "xz", "iso", "torrent", "srt", "vtt", "ttml", "dfxp", "ass")) {
            val c = page("https://e.com/files/pack.$e")
            assertNotNull(e, c)
            assertEquals(e, "other", c!!.kind)
            assertFalse(e, c.installer)
        }
    }

    @Test fun pageImageExtensions() {
        for (e in listOf("jpg", "jpeg", "png", "gif", "webp", "avif")) {
            assertEquals(e, "image", page("https://e.com/p/pic.$e")!!.kind)
        }
    }

    @Test fun pageVideoAndAudioLinks() {
        assertEquals("video", page("https://e.com/m/movie.mkv")!!.kind)
        assertEquals("audio", page("https://e.com/m/song.flac")!!.kind)
        assertEquals("hls", page("https://e.com/m/live.m3u8")!!.stream)
        assertEquals("dash", page("https://e.com/m/live.mpd")!!.stream)
    }

    @Test fun installersAreOtherWithTheFlag() {
        for (e in listOf("apk", "exe", "msi", "dmg", "bat", "cmd", "scr")) {
            val c = page("https://e.com/get/setup.$e")
            assertNotNull(e, c)
            assertEquals(e, "other", c!!.kind)
            assertTrue(e, c.installer)
        }
    }

    @Test fun installerFlagReachesTheItem() {
        val c = page("https://e.com/get/setup.exe")!!
        val item = FoundClassifier.item("https://e.com/get/setup.exe", c, "page", "https://e.com/", "Page")!!
        assertEquals("other", item.kind)
        assertTrue(item.installer)
    }

    @Test fun pageLinkWithoutKnownExtensionIsIgnored() {
        assertNull(page("https://e.com/about"))
        assertNull(page("https://e.com/page.html"))
    }

    @Test fun pageHintGivesAKindForUnknownExtensions() {
        assertEquals("video", page("https://e.com/stream/123", "video")!!.kind)
        assertEquals("audio", page("https://e.com/stream/123", "audio")!!.kind)
        assertEquals("image", page("https://e.com/img/123", "image")!!.kind)
        assertNull(page("https://e.com/stream/123", "link"))
    }

    @Test fun pageSkipsBlobAndDataUrls() {
        assertNull(page("blob:https://e.com/3f2a", "video"))
        assertNull(page("data:image/png;base64,AAAA", "image"))
    }

    // ---- normalization and dedupe ----

    @Test fun normalizeLowercasesSchemeAndHostAndDropsFragment() =
        assertEquals("https://example.com/Path/A.mp4?x=1", FoundClassifier.normalize("HTTPS://Example.COM/Path/A.mp4?x=1#t=5"))

    @Test fun normalizeDropsRangeAndBytesParameters() {
        assertEquals("https://e.com/a.mp4?id=7", FoundClassifier.normalize("https://e.com/a.mp4?id=7&range=0-1023"))
        assertEquals("https://e.com/a.mp4?id=7", FoundClassifier.normalize("https://e.com/a.mp4?bytes=0-99&id=7"))
        assertEquals("https://e.com/a.mp4", FoundClassifier.normalize("https://e.com/a.mp4?Range=0-1&BYTES=2"))
    }

    /** File normalization drops delivery directives. HLS request ids keep them. */
    @Test fun normalizeDropsHlsDeliveryDirectives() {
        assertEquals("https://e.com/lo.m3u8", FoundClassifier.normalize("https://e.com/lo.m3u8?_HLS_msn=273&_HLS_part=2"))
        assertEquals("https://e.com/lo.m3u8?t=1", FoundClassifier.normalize("https://e.com/lo.m3u8?t=1&_HLS_msn=274&_hls_skip=YES"))
        assertEquals("https://e.com/lo.m3u8?_HLS_other=1", FoundClassifier.normalize("https://e.com/lo.m3u8?_HLS_other=1"))
        assertEquals("https://e.com/live?_HLS_msn=1", FoundClassifier.navigationAddress("https://e.com/live?_HLS_msn=1"))
    }

    @Test fun navigationAddressIsWrittenTheWayWebViewReportsIt() {
        assertEquals(
            "https://xn--bcher-kva.example/gr%C3%B6%C3%9Fe?q=%C3%BC",
            FoundClassifier.navigationAddress("https://Bücher.example:443/größe?q=ü#teil"),
        )
        val reported = "https://xn--bcher-kva.example/gr%C3%B6%C3%9Fe?q=%C3%BC"
        assertEquals(reported, FoundClassifier.navigationAddress(reported))
    }

    @Test fun normalizeKeepsOtherQueryParametersInOrder() =
        assertEquals("https://e.com/a.mp4?b=2&a=1", FoundClassifier.normalize("https://e.com/a.mp4?b=2&a=1"))

    @Test fun normalizeAddsASlashForAnEmptyPath() = assertEquals("https://e.com/", FoundClassifier.normalize("https://e.com"))

    @Test fun normalizeRejectsOtherSchemes() {
        assertNull(FoundClassifier.normalize("blob:https://e.com/x"))
        assertNull(FoundClassifier.normalize("data:text/plain,hi"))
        assertNull(FoundClassifier.normalize("ftp://e.com/a"))
        assertNull(FoundClassifier.normalize("javascript:alert(1)"))
        assertNull(FoundClassifier.normalize(null))
        assertNull(FoundClassifier.normalize("https://"))
    }

    @Test fun normalizedFileUrlsHashTheSameAcrossRanges() {
        val a = FoundClassifier.idOf(FoundClassifier.normalize("https://E.com/a.mp4?range=0-10#x")!!)
        val b = FoundClassifier.idOf(FoundClassifier.normalize("https://e.com/a.mp4")!!)
        assertEquals(a, b)
        assertEquals(16, a.length)
    }

    @Test fun differentQueryGetsADifferentId() {
        val a = FoundClassifier.idOf(FoundClassifier.normalize("https://e.com/a.mp4?id=1")!!)
        val b = FoundClassifier.idOf(FoundClassifier.normalize("https://e.com/a.mp4?id=2")!!)
        assertNotEquals(a, b)
    }

    @Test fun nameIsTheDecodedLastSegment() {
        assertEquals("My Movie.mp4", FoundClassifier.nameOf("https://e.com/v/My%20Movie.mp4?x=1"))
        assertEquals("e.com", FoundClassifier.nameOf("https://e.com/"))
    }

    // ---- tracker ----

    private fun it(i: Int) = FoundClassifier.item("https://e.com/v$i.mp4", Classified("video", "mp4", null, false), "network", "https://e.com/", "P")!!

    @Test fun remainingFrameSuppliesOriginAcrossFlushes() {
        for (flush in listOf(false, true)) {
            val tracker = FoundTracker()
            val first = it(1).copy(source = "page", referer = "https://first.test/")
            val second = first.copy(referer = "https://replacement.test/")
            tracker.add(first, "a", 1)
            tracker.add(second, "b", 1)
            if (flush) assertEquals(first, tracker.drain().single())
            assertTrue(tracker.reconcile("a", emptySet()))
            assertEquals(second, tracker.drain().single())
            assertEquals(second, tracker.snapshot().single())
            assertTrue(tracker.drainRemoved().isEmpty())
            assertFalse(tracker.reconcile("a", emptySet()))
        }
    }

    @Test fun durableEvidenceDoesNotInheritFrameOrigin() {
        for (ref in listOf(null, "https://request.test/watch")) {
            val tracker = FoundTracker()
            val durable = it(1).copy(referer = ref)
            val frame = durable.copy(source = "page", referer = "https://left.test/")
            tracker.add(frame, "a", 1)
            tracker.drain()
            tracker.add(durable)
            tracker.add(frame, "b", 1)
            tracker.reconcile("a", emptySet())
            assertEquals(ref, tracker.drain().single().referer)
            assertEquals(ref, tracker.snapshot().single().referer)
        }
    }

    @Test fun frameRetractionKeepsOtherOwners() {
        val t = FoundTracker()
        t.add(it(1), "left", 1)
        t.add(it(1), "right", 1)
        t.add(it(2), "left", 2)
        t.add(it(2))
        t.add(it(3), "left", 3)
        t.add(it(4))
        t.add(it(4), "left", 4)
        assertTrue(t.reconcile("left", emptySet()))
        assertEquals(listOf(it(3).id), t.drainRemoved())
        assertEquals(listOf(it(1), it(2), it(4)), t.drain())
        assertFalse(t.reconcile("right", setOf(1)))
        assertTrue(t.reconcile("right", emptySet()))
        assertEquals(listOf(it(1).id), t.drainRemoved())
        assertEquals(listOf(it(2), it(4)), t.snapshot())
    }

    @Test fun removingAnIframeRejectsLateRepliesWithoutClearingItsReplacement() {
        val tracker = FoundTracker()
        val frames = FrameScan.Channels<String>(tracker)
        assertTrue(frames.add("old"))
        tracker.add(it(1), "old", 1)
        tracker.add(it(2), "old", 2)
        assertTrue(frames.add("replacement"))
        tracker.add(it(2), "replacement", 1)
        tracker.add(it(3), "replacement", 2)
        assertTrue(frames.detach("old"))
        assertFalse("old" in frames)
        assertFalse(frames.detach("old"))
        assertTrue("replacement" in frames)
        assertEquals(listOf(it(1).id), tracker.drainRemoved())
        assertEquals(listOf(it(2), it(3)), tracker.drain())
        assertTrue(frames.detach("replacement"))
        assertTrue(tracker.snapshot().isEmpty())
    }

    @Test fun frameRemovalRequiresCurrentNonce() {
        val empty = """{"n":"B","items":[],"live":[]}"""
        assertNull(FrameScan.parse(empty, "A"))
        assertEquals(emptySet<Int>(), FrameScan.parse(empty, "B")!!.live)
        assertNull(FrameScan.parse(empty.replace("[]}", "[101]}"), "B"))
    }

    @Test fun confirmationAloneReemitsTheRowAndSurvivesFrameWithdrawal() {
        val url = "https://cdn.test/idle.m3u8"
        val idle = FoundClassifier.item(url, net(url)!!, "page", "https://site.test/", "")!!.copy(provisional = true)
        for (source in listOf("page", "network", "stream-sniff")) {
            val tracker = FoundTracker()
            tracker.add(idle, "child", 1)
            assertEquals(true, tracker.drain().single().toMap()["provisional"])
            assertFalse(tracker.add(idle, "child", 1))
            val confirmed = FoundClassifier.item(url, net(url)!!, source, idle.pageUrl, "")!!
            assertTrue(source, tracker.add(confirmed))
            assertEquals(false, tracker.drain().single().toMap()["provisional"])
            assertFalse(tracker.add(idle, "child", 1))
            assertFalse(tracker.reconcile("child", emptySet()))
            assertTrue(tracker.drainRemoved().isEmpty())
            assertFalse(tracker.snapshot().single().provisional)
        }
    }

    @Test fun provisionalFrameCannotReplaceNetworkHeadersOrUndoConfirmation() {
        val url = "https://cdn.test/stream.mpd"
        val request = FoundClassifier.item(url, net(url)!!, "network", "https://site.test/", "",
            referer = "https://player.test/watch", userAgent = "Request UA")!!
        val idle = FoundClassifier.item(url, net(url)!!, "page", request.pageUrl, "",
            referer = "https://child.test/", playerTitle = "Episode 3")!!.copy(provisional = true)
        for (frameFirst in listOf(true, false)) {
            val tracker = FoundTracker()
            if (frameFirst) tracker.add(idle, "child", 1)
            tracker.add(request)
            tracker.add(idle, "child", 1)
            val row = tracker.drain().single()
            assertFalse(row.provisional)
            assertEquals(request.referer, row.referer)
            assertEquals(request.userAgents, row.userAgents)
            assertEquals(request.userAgent, row.userAgent)
            assertEquals(idle.playerTitle, row.playerTitle)
            tracker.rescan()
            assertEquals(row, tracker.drain().single())
        }
    }

    @Test fun changingFrameOwnersAndPageHeadersDoesNotConfirmIdleStreams() {
        val url = "https://cdn.test/idle.m3u8"
        val idle = FoundClassifier.item(url, net(url)!!, "page", "https://site.test/", "",
            referer = "https://left.test/")!!.copy(provisional = true)
        val tracker = FoundTracker()
        tracker.add(idle, "left", 1)
        tracker.add(idle.copy(referer = "https://right.test/"), "right", 1)
        tracker.setPageUserAgents("Page UA", null)
        assertTrue(tracker.reconcile("left", emptySet()))
        val remaining = tracker.drain().single()
        assertTrue(remaining.provisional)
        assertEquals("https://right.test/", remaining.referer)
        assertTrue(tracker.reconcile("right", emptySet()))
        assertEquals(listOf(idle.id), tracker.drainRemoved())
        assertTrue(tracker.snapshot().isEmpty())
    }

    @Test fun trackerDedupesById() {
        val t = FoundTracker()
        assertTrue(t.add(it(1)))
        assertFalse(t.add(it(1)))
        assertEquals(1, t.size())
    }

    @Test fun titleAndRequestJoinByExactUrlInEitherOrder() {
        val url = "https://cdn.test/file/master.m3u8"
        val page = "https://site.test/watch"
        val json = """{"n":"A","documentUrl":"$page","items":[{"u":"$url","t":"video","pt":" Orchard  reel "}]}"""
        val entry = PageScan.parse(json, "A", page)!!.entries.single()
        val player = PageScan.toItem(entry, page, "Library")!!
        val network = player.copy(source = "network", playerTitle = null, userAgent = "Agent")
        for (order in listOf(listOf(player, network), listOf(network, player))) {
            val tracker = FoundTracker()
            order.forEach { tracker.add(it) }
            val item = tracker.drain().single()
            assertEquals("Orchard reel", item.toMap()["playerTitle"])
            assertEquals("master.m3u8", item.name)
            assertEquals("Library", item.pageTitle)
            assertEquals("Agent", item.userAgent)
            assertFalse(tracker.add(player.copy(playerTitle = "Replacement")))
            tracker.clear()
            tracker.add(network)
            assertNull(tracker.drain().single().playerTitle)
        }
    }

    @Test fun trackerDrainReturnsOnlyNewItemsOnce() {
        val t = FoundTracker()
        t.add(it(1))
        t.add(it(2))
        assertEquals(2, t.drain().size)
        assertEquals(0, t.drain().size)
        t.add(it(3))
        assertEquals(listOf("v3.mp4"), t.drain().map { x -> x.name })
    }

    @Test fun trackerKeepsTheNewestFiveHundred() {
        val t = FoundTracker()
        for (i in 1..510) t.add(it(i))
        assertEquals(FoundClassifier.MAX_ITEMS, t.size())
        val names = t.drain().map { x -> x.name }
        assertEquals(500, names.size)
        assertEquals("v11.mp4", names.first())
        assertEquals("v510.mp4", names.last())
    }

    @Test fun incomingPlaylistSurvivesFilteringOnEitherSideOfItsStart() {
        val url = "https://cdn.test/live.m3u8?channel=1"
        val headers = mapOf("Referer" to "https://player.test/", "User-Agent" to "player", "Cookie" to "excluded")
        for (failed in listOf(false, true)) for (early in listOf(false, true)) {
            val requests = MainRequests()
            requests.expect(url + "#chapter")
            val owner = requests.current
            if (early) assertEquals(!failed, requests.filtered(owner, url, headers, samePage = true, failed = failed))
            val replay = requests.start(url)
            if (early) {
                assertEquals(url, replay!!.url)
                assertEquals(headers - "Cookie", replay.headers)
            } else {
                assertNull(replay)
                assertTrue(requests.filtered(owner, url, headers, samePage = false, failed = false))
            }
            assertNull(requests.start(url))
            assertFalse(requests.filtered(owner, url, headers, samePage = false, failed = false))
        }
    }

    private fun early(name: String, at: Long, page: String? = null, accept: String = "*/*") =
        EarlyRequests.Hit("https://cdn.test/$name.mp4", mapOf("accept" to accept), "GET", at, at, page)

    private fun names(hits: List<EarlyRequests.Hit>) = hits.map { it.url.substringAfterLast('/').removeSuffix(".mp4") }

    @Test fun requestsBeforeThePageStartGoToTheDocumentThatMadeThem() {
        val url = "https://site.test/watch/2"
        for (ahead in listOf(false, true)) {
            val requests = EarlyRequests()
            requests.asked(url, 100)
            // The old page goes on until the new document is there, and both are of one site.
            assertNull(requests.hold(early("old", 110, "first")))
            assertNull(requests.hold(early("new", 120, "first")))
            assertNull(requests.hold(early("failedPage", 121)))
            assertNull(requests.hold(early("poster", 122, accept = "image/avif,image/webp")))
            if (ahead) assertTrue(requests.began(120, 130, "first").isEmpty())
            else assertTrue(requests.started("$url#chapter", "second").isEmpty())
            assertEquals(ahead, requests.isAhead)
            val own = if (ahead) requests.started("$url#chapter", "second") else requests.began(120, 130, "second")
            assertEquals(listOf("new", "failedPage"), names(own))
            assertFalse(requests.pending)
            assertFalse(requests.isAhead)
            // Filtering can outlast both.
            assertNotNull(requests.hold(early("late", 125)))
            assertNull(requests.hold(early("lateOld", 119)))
            assertTrue("only the first word counts", requests.began(1, 130, "second").isEmpty())
        }
    }

    @Test fun aDownloadOrAFailedLoadLeavesNoRequestsForTheNextPage() {
        val requests = EarlyRequests()
        requests.asked("https://site.test/file.zip", 100)
        requests.hold(early("player", 110, "first"))
        requests.asked("https://site.test/next", 200)
        assertTrue(requests.started("https://site.test/next", "second").isEmpty())
        assertTrue("the first page's word is no news", requests.began(90, 210, "second").isEmpty())
        assertTrue("nor one from the future", requests.began(999, 210, "second").isEmpty())
        requests.hold(early("video", 206))
        assertEquals(listOf("video"), names(requests.began(205, 210, "second")))

        requests.asked("https://site.test/broken", 300)
        requests.hold(early("video", 310))
        requests.clear()
        assertFalse(requests.pending)
        assertTrue(requests.started("https://site.test/broken", "third").isEmpty())
        assertTrue(requests.began(305, 320, "third").isEmpty())
    }

    @Test fun aPageAlreadyListedOrLeftGetsNoEarlyRequests() {
        val requests = EarlyRequests(cap = 2)
        requests.asked("https://site.test/a", 100)
        requests.started("https://site.test/a", "a")
        // The page starts a download before its script has spoken. Its own requests are listed already.
        requests.asked("https://site.test/file.zip", 120)
        requests.hold(early("listed", 125, "a"))
        requests.hold(early("lost", 104))
        assertEquals(listOf("lost"), names(requests.began(103, 130, "a")))

        // A start at an address nobody asked for takes nothing, and leaves nothing waiting.
        requests.asked("https://site.test/b", 200)
        requests.hold(early("b", 221, "a"))
        requests.began(220, 230, "a")
        assertTrue(requests.started("https://site.test/c", "c").isEmpty())
        assertFalse(requests.pending)
        assertFalse(requests.isAhead)
        assertTrue(requests.began(225, 231, "c").isEmpty())
        assertFalse(requests.isAhead)

        requests.asked("https://site.test/d", 300)
        for (i in 1L..3L) requests.hold(early("d$i", 310 + i))
        requests.started("https://site.test/d", "d")
        assertEquals("the newest stay", listOf("d2", "d3"), names(requests.began(310, 320, "d")))
        requests.moved()
        assertNull("an address change inside the page ends it", requests.hold(early("before", 315)))
    }

    @Test fun aPageGivenUpForAnotherNeverSpeaksForIt() {
        val b = "https://site.test/b"
        val c = "https://site.test/c"
        for (wordFirst in listOf(true, false)) {
            val requests = EarlyRequests()
            requests.asked("https://site.test/a", 10)
            requests.began(12, 13, "-")
            requests.started("https://site.test/a", "a")
            // B is arriving already when the person opens C, so its document still comes, after C was asked for.
            requests.asked(b, 100)
            requests.asked(c, 140)
            requests.asked(c, 141)
            if (wordFirst) assertTrue(requests.began(150, 151, "a", "$b#top").isEmpty())
            assertFalse(requests.isAhead)
            requests.hold(early("filmOfB", 160, "a"))
            assertTrue(requests.started(c, "c").isEmpty())
            if (!wordFirst) assertTrue(requests.began(150, 290, "c", b).isEmpty())
            requests.hold(early("filmOfC", 310))
            assertEquals(listOf("filmOfC"), names(requests.began(300, 320, "c", c)))

            // Opened again it is the page that is wanted, and a redirect may end anywhere.
            requests.asked(c, 400)
            requests.asked(b, 410)
            requests.asked(c, 420)
            requests.began(430, 431, "c", "https://site.test/elsewhere")
            assertTrue(requests.isAhead)
            requests.began(440, 441, "c", c)
            requests.hold(early("again", 445, "c"))
            assertEquals(listOf("again"), names(requests.started(c, "c2")))
        }
    }

    @Test fun nothingWaitsForThePageOfAStoppedLoad() {
        val requests = EarlyRequests()
        requests.asked("https://site.test/a", 100)
        requests.began(120, 121, "-", "https://site.test/a")
        assertTrue(requests.isAhead)
        requests.asked(null, 130)
        assertFalse(requests.isAhead)
        assertFalse(requests.pending)
    }

    @Test fun aFrameSaysOnceWhenItsDocumentBegan() {
        assertEquals(StreamSniff.Ready(0), StreamSniff.ready("""{"ready":true}"""))
        assertEquals(StreamSniff.Ready(1798826427218L), StreamSniff.ready("""{"ready":true,"began":1798826427218}"""))
        assertEquals(StreamSniff.Ready(5, "https://site.test/a?b=[1]"), StreamSniff.ready("""{"ready":true,"began":5,"at":"https://site.test/a?b=[1]"}"""))
        for (other in listOf("""{"ready":true,"at":"https://site.test/"}""", """{"ready":true,"began":5,"at":"a\"b"}""", null, "", """{"gone":true}""", """{"ready":true,"began":-1}""", """{"ready":true,"began":1.5}""",
            """{"ready":true,"began":12345678901234567890}""", """{"ready":true,"began":1}x""")) assertNull(other, StreamSniff.ready(other))
    }

    @Test fun rewrittenMainAddressSurvivesEitherCallbackOrder() {
        for ((scheme, port) in listOf("https" to 443, "http" to 80)) {
            val typed = "$scheme://CDN.example:$port/a.m3u8?channel=1"
            val canonical = "$scheme://cdn.example/a.m3u8?channel=1"
            for (request in listOf(typed, canonical)) for (page in listOf(typed, canonical)) {
                for (failed in listOf(false, true)) {
                    val requests = MainRequests()
                    requests.expect(typed + "#chapter")
                    val owner = requests.current
                    assertEquals(!failed, requests.filtered(owner, request, null, samePage = true, failed = failed))
                    assertEquals(request, requests.start(page)?.url)
                    requests.expect(typed)
                    val next = requests.current
                    assertNull(requests.start(page))
                    assertFalse(requests.filtered(owner, request, null, samePage = false, failed = false))
                    assertTrue(requests.filtered(next, request, null, samePage = false, failed = false))
                }
            }
        }
    }

    @Test fun navigationKeepsRawQueryPathAndNonDefaultPort() {
        val url = "https://cdn.example/a.m3u8?channel=1"
        for (other in listOf("$url&range=1", "$url&bytes=1", "$url&", url.replace("=1", "=%31"),
            url.replace("/a.", "/A."), url.replace("example/", "example:80/"))) {
            val requests = MainRequests()
            requests.expect(url)
            val owner = requests.current
            assertFalse(requests.filtered(owner, other, null, samePage = true, failed = true))
            assertNull(requests.start(url))
            assertFalse(requests.filtered(owner, other, null, samePage = false, failed = false))
            requests.expect(url)
            requests.filtered(requests.current, url, null, samePage = true, failed = true)
            assertNull(requests.start(other))
        }
    }

    @Test fun retiredOrUnrelatedRequestsCannotCrossAStart() {
        val url = "https://cdn.test/a.mpd?channel=1"
        val other = url.replace("=1", "=2")
        val requests = MainRequests()
        requests.expect(url)
        val old = requests.current
        assertFalse(requests.filtered(old, url, emptyMap(), samePage = true, failed = true))
        requests.expect(url)
        assertFalse(requests.filtered(old, url, emptyMap(), samePage = true, failed = false))
        assertNull(requests.start(url))
        assertFalse(requests.filtered(old, url, emptyMap(), samePage = false, failed = false))
        requests.expect(url)
        val active = requests.current
        assertFalse(requests.filtered(active, other, emptyMap(), samePage = true, failed = true))
        assertNull(requests.start(url))
        assertFalse(requests.filtered(active, other, emptyMap(), samePage = false, failed = false))
        requests.expect(url)
        val leaving = requests.current
        assertTrue(requests.filtered(leaving, url, emptyMap(), samePage = true, failed = false))
        assertNull(requests.start(other))
        assertFalse(requests.filtered(leaving, url, emptyMap(), samePage = false, failed = false))
        requests.expect(url)
        val stopped = requests.current
        requests.expect(null)
        assertFalse(requests.filtered(stopped, url, emptyMap(), samePage = true, failed = false))
        assertNull(requests.start(url))
    }

    @Test fun scanAgainWithoutFrameInjectionKeepsThePlayerRequestWithoutRefetching() {
        val root = "http://127.0.0.1:8080/"
        val master = root + "master.m3u8"
        val direct = PageScan.toItem(ScanEntry(root + "media.pho", "video", 0, 0), root, "Sample players")!!
        val stream = FoundClassifier.item(master, net(master)!!, "network", root, "Sample players",
            referer = root + "player.html", userAgent = "player UA")!!
        val tracker = FoundTracker()
        tracker.setPageUserAgents("page UA", "setting UA")
        tracker.add(direct)
        tracker.add(stream)
        tracker.add(stream)
        assertEquals(2, tracker.drain().size)
        repeat(2) {
            assertTrue(tracker.rescan())
            tracker.add(direct)
            val rows = tracker.drain()
            assertEquals(setOf(direct.url, master), rows.map { it.url }.toSet())
            val replay = rows.single { it.stream == "hls" }
            assertEquals(root + "player.html", replay.referer)
            assertEquals(listOf("page UA", "player UA", "setting UA"), replay.userAgents)
            assertEquals(2, rows.size)
        }
        tracker.rescan()
        tracker.clear()
        assertFalse(tracker.rescan())
        assertTrue(tracker.drain().isEmpty())
    }

    private fun playlist(name: String, asked: Long?, source: String = "network") = FoundClassifier.item(
        "https://cdn.test/v/$name", Classified("video", "m3u8", "hls", false), source, "https://e.com/", "P", asked = asked,
    )!!

    @Test fun aPlaylistDeclarationCanChangeUntilTheResponseConfirmsItsType() {
        val initial = playlist("play", null, "page").copy(mime = "application/vnd.apple.mpegurl")
        val changed = initial.copy(stream = "dash", ext = "mpd", mime = "application/dash+xml")
        val response = initial.copy(source = "stream-sniff")
        for (prior in listOf(initial, changed)) {
            val t = FoundTracker()
            t.add(initial)
            t.drain()
            if (prior == changed) {
                assertTrue(t.add(changed))
                assertEquals("dash", t.drain().single().stream)
            }
            assertTrue(t.add(response))
            assertEquals("stream-sniff", t.drain().single().source)
            assertFalse(t.add(changed))
        }
    }

    @Test fun theRemainingFrameOwnsBothThePlaylistTypeAndTheReferer() {
        val a = playlist("play", null, "page").copy(mime = "application/vnd.apple.mpegurl", referer = "https://a.test/")
        val b = a.copy(stream = "dash", ext = "mpd", mime = "application/dash+xml", referer = "https://b.test/")
        for (removeFirst in listOf(false, true)) {
            val t = FoundTracker()
            t.add(a, "a", 1)
            t.add(b, "b", 1)
            assertEquals(a, t.drain().single())
            t.reconcile(if (removeFirst) "a" else "b", emptySet())
            assertEquals(if (removeFirst) b else a, t.snapshot().single())
        }
    }

    @Test fun aLateRecognisedPlaylistCarriesThePlaceOfItsFirstRequest() {
        val requests = RecentRequestHeaders()
        requests.put("https://cdn.test/v/list?id=5", null, "UA", asked = 7)
        requests.put("https://cdn.test/v/list?id=5", null, "UA", asked = 30)
        assertEquals(7L, requests.get("https://cdn.test/v/list?id=5")!!.asked)
        val t = FoundTracker(askedAt = { requests.get(it)?.asked })
        t.add(playlist("hi.m3u8", 8))
        t.add(playlist("list?id=5", null, "page"))
        val sent = t.drain()
        assertEquals(listOf(8L, 7L), sent.map { x -> x.asked })
        assertEquals(7.0, sent.last().toMap()["asked"])
        assertNull(it(1).toMap()["asked"])
    }

    @Test fun aNamedPlaylistIsSentAgainWhenItsRequestIsSeen() {
        val t = FoundTracker()
        t.add(playlist("film.m3u8", null, "page"))
        assertNull(t.drain().single().asked)
        assertTrue(t.add(playlist("film.m3u8", 4)))
        assertEquals(4L, t.drain().single().asked)
        assertFalse("asking again is no news", t.add(playlist("film.m3u8", 9)))
        assertFalse(t.add(playlist("film.m3u8", null, "page")))
        t.rescan()
        assertEquals("Scan again keeps the place", 4L, t.drain().single().asked)
    }

    @Test fun aFullPageLetsFilesGoBeforeItsPlaylists() {
        val t = FoundTracker(cap = 3)
        t.add(playlist("main.m3u8", 1))
        t.add(it(1))
        t.drain()
        for (i in 2..5) t.add(it(i))
        assertEquals(listOf("v4.mp4", "v5.mp4"), t.drain().map { x -> x.name })
        assertEquals("only a row the app holds is withdrawn", listOf(it(1).id), t.drainRemoved())
        assertEquals(listOf("main.m3u8", "v4.mp4", "v5.mp4"), t.snapshot().map { x -> x.name })
    }

    private fun request(url: String, asked: Long, kind: String = "video", source: String = "network") = FoundClassifier.item(
        url, Classified(kind, FoundClassifier.extensionOf(url), null, false), source, "https://e.com/", "P", asked = asked,
    )!!

    private fun listed(hits: List<FoundItem>, flushEach: Boolean): Set<String> =
        shown(hits, flushEach).map { x -> x.name }.toSet()

    private fun shown(hits: List<FoundItem>, flushEach: Boolean): List<FoundItem> {
        val t = FoundTracker()
        val rows = linkedSetOf<String>()
        val flush = {
            val added = t.drain()
            rows.removeAll(t.drainRemoved().toSet())
            rows.addAll(added.map { x -> x.id })
        }
        for (hit in hits) { t.add(hit); if (flushEach) flush() }
        flush()
        return hits.filter { x -> x.id in rows }
    }

    private fun <A> orders(all: List<A>): List<List<A>> =
        if (all.size < 2) listOf(all) else all.flatMap { x -> orders(all - x).map { rest -> listOf(x) + rest } }

    @Test fun piecesFoldIntoTheirStreamInAnyOrderOfArrival() {
        val v = "https://cdn.test/v"
        val hits = listOf(
            playlist("list", 1, "stream-sniff"), request("$v/hi-init.mp4", 2), request("$v/hi0.mp4", 3),
            request("$v/hi1.mp4", 4), request("$v/a/seg-3-a1.aac", 5, "audio"),
        )
        for (order in orders(hits)) for (each in listOf(true, false)) {
            assertEquals(order.map { x -> x.name }.toString(), setOf("list"), listed(order, each))
        }
    }

    @Test fun aRealFileBesideAStreamIsStillOffered() {
        val v = "https://cdn.test/v"
        val stream = playlist("master.m3u8", 5)
        val cases = listOf(
            "a plain name" to request("$v/making-of.mp4", 9),
            "one number" to request("$v/harbour-2024.mp4", 9),
            "asked for before the stream" to request("$v/seg1.mp4", 2),
            "another folder" to request("https://cdn.test/w/seg1.mp4", 9),
            "another server" to request("https://files.test/v/seg1.mp4", 9),
            "a segment the page links to" to request("$v/seg1.mp4", 9, source = "page"),
            "another page" to request("$v/seg1.mp4", 9).copy(pageUrl = "https://e.com/2"),
        )
        for ((what, file) in cases) for (order in orders(listOf(stream, file))) {
            assertEquals(what, setOf(stream.name, file.name), listed(order, true))
        }
        val qualities = listOf(request("$v/720.mp4", 9), request("$v/1080.mp4", 10))
        assertEquals("two qualities don't count on", setOf("master.m3u8", "720.mp4", "1080.mp4"), listed(listOf(stream) + qualities, true))
        val root = playlist("x", 1).copy(id = "root", url = "https://cdn.test/live.m3u8", name = "live.m3u8")
        assertEquals("a playlist at the top claims only the top", setOf("live.m3u8", "seg1.mp4"), listed(listOf(root, request("$v/seg1.mp4", 9)), true))
    }

    @Test fun aStandaloneTransportStreamOrFragmentIsOfferedWhenNoPlaylistClaimsIt() {
        val ts = "https://files.test/tv/match-7.ts"
        assertNotNull(net(ts))
        assertEquals(setOf("match-7.ts"), listed(listOf(request(ts, 3)), true))
        assertEquals("asked for before a playlist elsewhere", setOf("match-7.ts", "master.m3u8"), listed(listOf(request(ts, 3), playlist("master.m3u8", 5)), true))
        assertNotNull("a plain name is no segment", net("https://files.test/tv/match.ts", hls = true))
        assertEquals(setOf("clip.m4s"), listed(listOf(request("https://files.test/tv/clip.m4s", 3)), true))
        assertEquals(setOf("master.m3u8", "clip.m4s"), listed(listOf(playlist("master.m3u8", 1), request("https://cdn.test/v/clip.m4s", 3)), true))
        val folders = (1..4).map { n -> request("https://r1.test/sq/$n/file/seg.ts", 5L + n) }
        for (each in listOf(true, false)) {
            assertEquals("one name in folders that count on", setOf("master.m3u8"), listed(listOf(playlist("master.m3u8", 5)) + folders, each))
        }
        val apart = listOf(request("https://r1.test/2021/match.ts", 6), request("https://r1.test/2024/match.ts", 7))
        assertEquals("folders that don't count on", setOf("master.m3u8") + apart.map { x -> x.name }, listed(listOf(playlist("master.m3u8", 5)) + apart, true))
        val films = listOf(request("https://cdn.test/v/1/film.mp4", 6), request("https://cdn.test/v/2/film.mp4", 7))
        assertEquals("only .ts goes by its folder", 3, shown(listOf(playlist("master.m3u8", 5)) + films, true).size)
        val pieces = listOf(request("https://s1.test/x/12.ts", 6), request("https://s1.test/x/13.ts", 7))
        assertEquals("segments from another server", setOf("master.m3u8"), listed(pieces + playlist("master.m3u8", 5), true))
    }

    @Test fun anIndependentlyDeclaredTransportStreamStaysVisible() {
        val url = "https://cdn.test/v/talk-2024.ts"
        val declared = FoundClassifier.item(url, FoundClassifier.classifyPage(url)!!, "page", "https://page.test/1", "")!!
        val tracker = FoundTracker()
        tracker.add(playlist("master.m3u8", 5).copy(pageUrl = "https://page.test/1"))
        tracker.add(declared)
        assertEquals(setOf("master.m3u8", "talk-2024.ts"), tracker.drain().map { it.name }.toSet())
    }

    @Test fun aPieceReturnsWhenItsStreamGoesOrItProvesToBeAFile() {
        val t = FoundTracker()
        val piece = request("https://cdn.test/v/seg1.mp4", 9)
        t.add(playlist("film.m3u8", null, "page"), "frame", 1)
        t.add(piece)
        assertEquals(listOf("film.m3u8"), t.drain().map { x -> x.name })
        assertTrue(t.reconcile("frame", emptySet()))
        assertEquals(listOf("seg1.mp4"), t.drain().map { x -> x.name })
        t.drainRemoved()
        t.add(playlist("film.m3u8", 4))
        t.drain()
        assertEquals(listOf(piece.id), t.drainRemoved())
        assertTrue("a media element plays it by itself", t.loadedAlone(piece.url))
        assertEquals(listOf("seg1.mp4"), t.drain().map { x -> x.name })
        assertFalse(t.loadedAlone(piece.url))
        assertFalse("an address the page made up", t.loadedAlone("https://cdn.test/v/none.mp4"))
    }

    @Test fun aWholeFileObservationOnlyRestoresTheExactRangeRequest() {
        val t = FoundTracker()
        val url = "https://cdn.test/v/seg1.mp4?range=0-9"
        val piece = request(url, 9)
        t.add(playlist("film.m3u8", 4))
        t.add(piece)
        assertEquals(listOf("film.m3u8"), t.drain().map { it.name })
        assertFalse(t.loadedAlone("https://cdn.test/v/seg1.mp4?range=1-9"))
        assertTrue(t.loadedAlone(url))
        assertEquals(piece, t.drain().single())
    }

    @Test fun aPlaylistCarriesTheMainOneThatNamesIt() {
        val v = "https://cdn.test/v"
        val main = playlist("list?id=5", 1)
        val high = playlist("hi.m3u8?t=1", 2)
        val t = FoundTracker()
        t.add(high)
        t.add(main)
        assertEquals(listOf(null, null), t.drain().map { x -> x.partOf })
        assertTrue(t.names(main.url, listOf(high.url, main.url, "$v/low.m3u8", "not an address")))
        assertEquals("only the row that changed goes out again", listOf(high.id to main.id), t.drain().map { x -> x.id to x.partOf })
        assertFalse("nothing new", t.names(main.url, listOf(high.url)))
        assertFalse("the first to name it stands", t.names("$v/other.m3u8", listOf(high.url)))
        t.add(playlist("low.m3u8", 3))
        t.add(playlist("hi.m3u8?t=2", 4))
        assertEquals("one path can serve many films", listOf(main.id, null), t.drain().map { x -> x.partOf })
        t.rescan()
        t.add(high)
        assertEquals(main.id, t.drain().first { x -> x.id == high.id }.partOf)
        assertEquals(main.id, high.copy(partOf = main.id).toMap()["partOf"])
        t.clear()
        t.add(high)
        assertEquals(null, t.drain().single().partOf)
    }

    @Test fun lowLatencyRequestsKeepTheirExactAddresses() {
        val main = playlist("main.m3u8", 1)
        val t = FoundTracker()
        t.add(main)
        for (n in 1..3) t.add(playlist("low.m3u8?_HLS_msn=${270 + n}&_HLS_part=$n", 1L + n))
        val rows = t.drain()
        val first = "https://cdn.test/v/low.m3u8?_HLS_msn=271&_HLS_part=1"
        assertEquals(listOf(main.url) + (1..3).map { "https://cdn.test/v/low.m3u8?_HLS_msn=${270 + it}&_HLS_part=$it" }, rows.map { x -> x.url })
        assertTrue(t.names(main.url, listOf(first)))
        assertTrue("the next request remains distinct", t.add(playlist("low.m3u8?_HLS_msn=274", 9)))
        assertEquals(listOf(main.id, null), t.drain().map { x -> x.partOf })
    }

    @Test fun aTrackFileFoldsIntoTheDashListThatNamesIt() {
        val at = "https://cdn.test/film/"
        fun file(name: String, source: String = "network") =
            FoundClassifier.item(at + name, net(at + name)!!, source, "https://e.com/", "P")!!
        val list = file("dash.mpd")
        val track = file("v576.mp4")
        val other = file("trailer.mp4")
        fun tracker(vararg rows: FoundItem) = FoundTracker().apply { rows.forEach { add(it) } }

        val t = tracker(track, list, other)
        assertEquals(3, t.drain().size)
        assertTrue(t.names(list.url, listOf(track.url, at + "a128.mp4")))
        assertTrue("the rest of the folder stays", t.drain().none { it.id == track.id || it.id == other.id })
        assertEquals(listOf(track.id), t.drainRemoved())
        t.add(file("a128.mp4"))
        assertTrue("one asked for later is never shown", t.drain().isEmpty())

        val named = tracker(list, track, file("v576.mp4", "page"))
        named.names(list.url, listOf(track.url))
        assertEquals("the page offers it itself", setOf(list.id, track.id), named.drain().map { it.id }.toSet())

        val frame = Any()
        val gone = FoundTracker()
        gone.add(file("dash.mpd", "page"), frame, 1)
        gone.add(track)
        gone.names(list.url, listOf(track.url))
        assertEquals(listOf(list.id), gone.drain().map { it.id })
        assertTrue(gone.reconcile(frame, emptySet()))
        assertEquals("without its list it is all there is", listOf(track.id), gone.drain().map { it.id })

        val crowded = tracker(list, track)
        crowded.names(list.url, listOf(track.url))
        assertEquals(listOf(list.id), crowded.drain().map { it.id })
        assertEquals("a list that makes room for others takes no file along", setOf(list.id), crowded.drop(setOf(list.id)))
        assertEquals(listOf(track.id), crowded.drain().map { it.id })
        assertTrue(crowded.restore(list.id))
        assertEquals("the list comes back and stands for it again", listOf(list.id), crowded.drain().map { it.id })
        assertTrue(track.id in crowded.drainRemoved())
    }

    @Test fun namesReadFromAPlaylistAreChecked() {
        val url = "https://cdn.test/v/list?id=5"
        fun parsed(list: String, n: String = "one", u: String = url) = StreamSniff.parse("""{"t":"l","n":"$n","u":"$u","l":$list}""", "one")
        assertEquals(setOf("https://cdn.test/v/hi.m3u8"), parsed("""["https://cdn.test/v/hi.m3u8","blob:x"]""")?.names)
        assertEquals(url, parsed("[]")?.url)
        assertEquals(null, parsed("""["https://cdn.test/v/hi.m3u8"]""", n = "two"))
        assertEquals(null, parsed("""["https://cdn.test/v/hi.m3u8"]""", u = "file:///x"))
        assertEquals(null, parsed("[1]"))
        assertEquals(null, parsed("\"x\""))
        assertEquals(null, parsed((0..StreamSniff.MAX_NAMES).joinToString(",", "[", "]") { x -> "\"https://cdn.test/$x.m3u8\"" }))
    }

    @Test fun tracksAnElementPlaysBesideAStreamStayWhenTheyCountOn() {
        assertTrue(FoundClassifier.asksForAll("bytes=0-"))
        for (part in listOf(null, "", "bytes=0-99", "bytes=100-", "bytes=-500")) assertFalse("$part", FoundClassifier.asksForAll(part))
        val tracks = (1..3).map { n -> request("https://cdn.test/v/track-$n.mp3", 1L + n, "audio") }
        val t = FoundTracker()
        t.add(playlist("master.m3u8", 1))
        for (track in tracks) t.add(track)
        assertEquals("nothing says they are files", listOf("master.m3u8"), t.drain().map { x -> x.name })
        for (track in tracks) assertTrue(t.loadedAlone(track.url))
        assertEquals(tracks.map { x -> x.name }.toSet(), t.drain().map { x -> x.name }.toSet())
    }

    @Test fun aLongFilmNeverPushesItsOwnPlaylistOut() {
        val t = FoundTracker(cap = 10)
        val sent = linkedSetOf<String>()
        t.add(playlist("master.m3u8", 1))
        t.add(request("https://cdn.test/w/film.mp4", 2))
        for (i in 1..200) {
            t.add(request("https://cdn.test/v/hi$i.mp4", 2L + i))
            if (i % 3 == 0) { sent.addAll(t.drain().map { x -> x.name }); sent.removeAll(t.drainRemoved().toSet()) }
        }
        t.drain()
        assertEquals(setOf("master.m3u8", "film.mp4"), sent)
        t.clear()
        t.add(request("https://cdn.test/v/hi201.mp4", 300))
        assertEquals("the next page starts clean", listOf("hi201.mp4"), t.drain().map { x -> x.name })
    }

    @Test fun rescanForgetsNothingAndAFrameStillWithdrawsItsRow() {
        val tracker = FoundTracker(cap = 2)
        val url = "https://cdn.example/master.mpd"
        val frame = PageScan.toItem(ScanEntry(url, "video", 0, 0), "https://site.test/", "", "https://player.test/")!!
        tracker.add(frame, "player", 1)
        tracker.add(it(1))
        assertEquals(2, tracker.drain().size)
        assertTrue(tracker.rescan())
        assertEquals(setOf(frame.id, it(1).id), tracker.drain().map { row -> row.id }.toSet())
        assertTrue(tracker.drainRemoved().isEmpty())
        // The frame that declared it goes away after the scan.
        assertTrue(tracker.reconcile("player", emptySet()))
        assertEquals(listOf(frame.id), tracker.drainRemoved())
    }

    @Test fun aFileThatAnsweredAFormIsKnown() {
        val sent = SentRequests(cap = 2)
        val pdf = "https://site.test/statement?id=5"
        sent.note("GET", pdf)
        sent.note("HEAD", pdf)
        sent.note("OPTIONS", pdf)
        sent.note(null, pdf)
        assertFalse("a viewer that looks first, or a browser that asks another site first, sends nothing along", pdf in sent)
        sent.note("POST", "$pdf#page=2")
        assertTrue(pdf in sent)
        sent.note("POST", "https://site.test/a")
        sent.note("PUT", "https://site.test/b")
        assertTrue("the newest are kept", "https://site.test/b" in sent)
        assertFalse(pdf in sent)
        sent.clear()
        assertFalse("https://site.test/b" in sent)
    }

    private fun small(i: Int) = it(i).copy(id = "small$i", kind = "image", source = "page-more")

    @Test fun aSmallPictureNeverTakesAFilesPlace() {
        val t = FoundTracker(cap = 3)
        (1..3).forEach { n -> t.add(it(n).copy(source = "page")) }
        assertFalse("a full list takes no small picture", t.add(small(1)))
        assertEquals(listOf(it(1).id, it(2).id, it(3).id), t.drain().map { row -> row.id })
        assertTrue(t.drainRemoved().isEmpty())

        t.clear()
        t.add(it(1).copy(source = "page"))
        t.add(small(1))
        t.add(small(2))
        t.drain()
        t.add(it(2).copy(source = "page"))
        assertEquals("the older file stays", listOf("small1"), t.also { x -> x.drain() }.drainRemoved())
        assertFalse("and the picture does not come back while the list is full", t.add(small(1)))
    }

    @Test fun aPageAddsOnlySoManySmallPictures() {
        val t = FoundTracker()
        for (n in 1..250) t.add(small(n))
        assertEquals(200, t.size())
        assertTrue("files still get in", t.add(it(1)))
    }

    @Test fun aBackgroundThePageThenShowsIsAPictureLikeAnyOther() {
        val t = FoundTracker()
        t.add(small(1).copy(width = null, height = null))
        t.drain()
        assertTrue(t.add(small(1).copy(source = "page", width = 1600, height = 900)))
        val row = t.drain().single()
        assertEquals(listOf("page", 1600, 900), listOf(row.source, row.width, row.height))
        assertFalse("and stays one", t.add(small(1).copy(width = null, height = null)))
        assertEquals("page", t.snapshot().single().source)
    }

    @Test fun rescanOfAFullPageChangesNothing() {
        val tracker = FoundTracker(cap = 2)
        val page = (1..3).map { n -> it(n).copy(source = "page") }
        page.forEach { row -> tracker.add(row) }
        tracker.drain()
        tracker.drainRemoved()
        val before = tracker.snapshot().map { row -> row.id }
        tracker.rescan()
        page.forEach { row -> tracker.add(row) }
        assertEquals(before.toSet(), tracker.drain().map { row -> row.id }.toSet())
        assertTrue("no listed file makes room for one that was pushed out before", tracker.drainRemoved().isEmpty())
        // A file nobody has seen yet still gets in.
        assertTrue(tracker.add(it(4).copy(source = "page")))
    }

    @Test fun navigationForgetsThePreviousPageUserAgents() {
        val tracker = FoundTracker()
        tracker.setPageUserAgents("old DOM", "old setting")
        tracker.add(it(1))
        tracker.rescan()
        tracker.add(it(1))
        assertEquals(listOf("old DOM", "old setting"), tracker.drain().single().userAgents)
        tracker.clear()
        tracker.add(it(2))
        assertEquals(it(2), tracker.drain().single())
    }

    @Test fun trackerClearForgetsEverything() {
        val t = FoundTracker()
        t.add(it(1))
        t.clear()
        assertEquals(0, t.size())
        assertTrue(t.add(it(1)))
    }

    @Test fun itemStoresHttpRefererAndUserAgent() {
        val c = Classified("video", "m3u8", "hls", false)
        val item = FoundClassifier.item(
            "https://cdn.test/master.m3u8", c, "network", "https://site.test/watch", "Watch",
            referer = "https://player.test/embed", userAgent = "Mozilla/5.0 Test",
        )!!
        assertEquals("https://player.test/embed", item.referer)
        assertEquals("Mozilla/5.0 Test", item.userAgent)
        val map = item.toMap()
        assertEquals("https://player.test/embed", map["referer"])
        assertEquals("Mozilla/5.0 Test", map["userAgent"])

        val blankRef = FoundClassifier.item(
            "https://cdn.test/master.m3u8", c, "network", "https://site.test/watch", "Watch",
            referer = "about:blank", userAgent = "  ",
        )!!
        assertNull(blankRef.referer)
        assertNull(blankRef.userAgent)
    }

    @Test fun trackerMergesRefererFromLaterNetworkHit() {
        val t = FoundTracker()
        val c = Classified("video", "m3u8", "hls", false)
        val fromScan = FoundClassifier.item("https://cdn.test/master.m3u8", c, "page", "https://site.test/watch", "Watch")!!
        val fromNet = FoundClassifier.item(
            "https://cdn.test/master.m3u8", c, "network", "https://site.test/watch", "Watch",
            referer = "https://player.test/", userAgent = "Mozilla/5.0 Test",
        )!!

        assertTrue(t.add(fromScan))
        assertEquals(1, t.drain().size)

        // Same URL from network brings Referer and User-Agent: merged and queued for flush.
        assertTrue(t.add(fromNet))
        assertEquals(1, t.size())
        val flushed = t.drain()
        assertEquals(1, flushed.size)
        assertEquals("https://player.test/", flushed[0].referer)
        assertEquals("Mozilla/5.0 Test", flushed[0].userAgent)

        // A repeat with no new header info is still deduped.
        assertFalse(t.add(fromNet))
    }

    // ---- playlists found by response type ----

    @Test fun mimeMakesAStreamWhateverTheAddress() {
        val megavid = FoundClassifier.classifyByMime("https://s-91.megavid.test/i/a/b/s/deeznuts.txt", "application/vnd.apple.mpegurl")!!
        assertEquals("video", megavid.kind)
        assertEquals("hls", megavid.stream)
        assertEquals("m3u8", megavid.ext)
        assertEquals("hls", FoundClassifier.classifyByMime("https://cdnx.test/uwu/v1.FuVKDycOKx", "application/x-mpegURL; charset=utf-8")!!.stream)
        assertEquals("hls", FoundClassifier.classifyByMime("https://s-94.test/i/x/p/sQEw.jpg", "audio/mpegurl")!!.stream)
        val dash = FoundClassifier.classifyByMime("https://cdn.test/manifest", "application/dash+xml")!!
        assertEquals("dash", dash.stream)
        assertEquals("mpd", dash.ext)
        assertNull(FoundClassifier.classifyByMime("https://cdn.test/a.txt", "text/plain"))
        assertNull(FoundClassifier.classifyByMime("https://cdn.test/a.m3u8", null))
        assertNull(FoundClassifier.classifyByMime("blob:https://cdn.test/1", "application/vnd.apple.mpegurl"))
    }

    @Test fun sniffGateKeepsQueriesAndCapsAHost() {
        val g = StreamSniffGate(perHost = 3)
        assertTrue(g.admit("https://s-94.test/i/x/master.txt?token=a"))
        assertTrue(g.admit("https://s-94.test/i/x/master.txt?token=b"))
        assertFalse(g.admit("https://S-94.test/i/x/master.txt?token=a#f"))
        assertTrue(g.admit("https://s-94.test/i/x/p/v.jpg"))
        assertFalse(g.admit("https://s-94.test/i/x/p/a.jpg"))
        assertFalse(g.admit("https://s-94.test/i/x/p/b.jpg"))
        assertTrue(g.admit("https://other.test/i/x/master.txt"))
        assertFalse(g.admit("data:text/plain,x"))
        g.clear()
        assertTrue(g.admit("https://s-94.test/i/x/p/b.jpg"))
    }

    @Test fun recentHeadersRememberTheRequestByAddress() {
        val h = RecentRequestHeaders(cap = 2)
        h.put("https://cdnx.test/uwu/v1.abc#x", "https://megacloud.test/", "UA-1")
        assertEquals(SeenHeaders("https://megacloud.test/", "UA-1"), h.get("https://CDNX.test/uwu/v1.abc"))
        // A request seen without a Referer is remembered as such, so none is made up for it later.
        h.put("https://a.test/1", null, " ")
        assertEquals(SeenHeaders(null, null), h.get("https://a.test/1"))
        h.put("https://a.test/2", "https://p.test/", null)
        h.put("https://a.test/3", "https://p.test/", null)
        assertNull("the oldest goes past the cap", h.get("https://cdnx.test/uwu/v1.abc"))
        assertNotNull(h.get("https://a.test/3"))
    }

    @Test fun loadedMediaNeedsARangedRequestThatOutlivesOtherRequests() {
        val h = RecentRequestHeaders(cap = 2, rangedCap = 2)
        h.put("https://cdn.test/stream/77", "https://music.test/", "UA-1", hasRange = true)
        h.put("https://cdn.test/poster", "https://music.test/", "UA-1")
        assertNull("a poster asks for no range", h.getRanged("https://cdn.test/poster"))
        assertNull("never requested", h.getRanged("https://cdn.test/made-up"))
        for (i in 1..5) h.put("https://api.test/$i", null, null)
        assertNull(h.get("https://cdn.test/stream/77"))
        assertEquals(SeenHeaders("https://music.test/", "UA-1"), h.getRanged("https://cdn.test/stream/77#t=3"))
        h.put("https://cdn.test/stream/78", null, null, hasRange = true)
        h.put("https://cdn.test/stream/79", null, null, hasRange = true)
        assertNull("the oldest goes past the cap", h.getRanged("https://cdn.test/stream/77"))
        h.clear()
        assertNull(h.getRanged("https://cdn.test/stream/79"))
    }

    @Test fun loadedMediaTakesItsKindFromTheElement() {
        val song = FoundClassifier.classifyLoaded("https://cdn.test/stream/77", "audio", hlsSeen = false)!!
        assertEquals("audio", song.kind)
        assertNull(song.stream)
        assertEquals("video", FoundClassifier.classifyLoaded("https://cdn.test/get.php?id=1", "video", hlsSeen = false)!!.kind)
        assertNull("its request already listed it", FoundClassifier.classifyLoaded("https://cdn.test/a.mp3", "audio", hlsSeen = false))
        assertNull(FoundClassifier.classifyLoaded("https://cdn.test/cover.jpg", "video", hlsSeen = false))
        assertEquals("audio", FoundClassifier.classifyLoaded("https://cdn.test/listen?id=2", "audio", true, wholeGet = true)?.kind)
        assertNull(FoundClassifier.classifyLoaded("https://cdn.test/listen", "audio", true))
        for (part in listOf("seg/2", "init", "chunk-123", "piece.m4s", "get?segment=3", "get?part=5")) {
            assertNull(part, FoundClassifier.classifyLoaded("https://cdn.test/$part", "video", true, wholeGet = true))
        }
        assertEquals("ssa", FoundClassifier.classifyNetwork("https://cdn.test/video.ssa")?.ext)
        assertEquals("vtt", FoundClassifier.classifyCaption("https://cdn.test/captions", "text/vtt")?.ext)
        assertNull(FoundClassifier.classifyCaption("https://cdn.test/file.apk", "text/vtt"))
        assertNull(FoundClassifier.classifyCaption("https://cdn.test/get", "text/html"))
        assertNull("a piece of a playlist", FoundClassifier.classifyLoaded("https://cdn.test/seg/1", "video", hlsSeen = true))
        assertNull(FoundClassifier.classifyLoaded("blob:https://cdn.test/1", "video", hlsSeen = false))
    }

    @Test fun loadedMediaMessagesAreValidated() {
        val m = StreamSniff.parse("""{"n":"A","t":"a","u":"https://cdn.test/stream/77"}""", "A")!!
        assertEquals("audio", m.media)
        assertNull(m.mime)
        assertFalse(m.blob)
        assertEquals("video", StreamSniff.parse("""{"n":"A","t":"v","u":"https://cdn.test/9"}""", "A")!!.media)
        assertNull(StreamSniff.parse("""{"n":"A","t":"v","u":"https://cdn.test/9"}""", "B"))
        assertNull(StreamSniff.parse("""{"n":"A","t":"v"}""", "A"))
        assertNull(StreamSniff.parse("""{"n":"A","t":"v","u":"blob:https://cdn.test/9"}""", "A"))
        assertNull(StreamSniff.parse("""{"n":"A","t":"v","u":"https://cdn.test/${"x".repeat(2050)}"}""", "A"))
    }

    @Test fun aWholeFileAScriptLoadedIsNamedByItsBytes() {
        val film = FoundClassifier.classifyWhole("https://cdn.test/rawn/9v", "video/mp4")!!
        assertEquals(Classified("video", "mp4", null, false), film)
        assertEquals(Classified("audio", "m4a", null, false), FoundClassifier.classifyWhole("https://cdn.test/get.php?id=9", "audio/mp4"))
        assertNull("its request already listed it", FoundClassifier.classifyWhole("https://cdn.test/a.mp4", "video/mp4"))
        assertNull(FoundClassifier.classifyWhole("https://cdn.test/a", "video/mp2t"))
        assertNull(FoundClassifier.classifyWhole("blob:https://cdn.test/1", "video/mp4"))
    }

    @Test fun wholeFileMessagesAreValidated() {
        fun parse(fields: String) = StreamSniff.parse("""{"n":"A","t":"f",$fields}""", "A")
        val m = parse(""""u":"https://cdn.test/file/551","m":"video/mp4","z":900000""")!!
        assertEquals(900000L, m.whole)
        assertEquals("video/mp4", m.mime)
        assertNull(m.media)
        assertEquals(0L, parse(""""u":"https://cdn.test/file/551","m":"video/mp4","z":0""")!!.whole)
        assertNull("no size said", parse(""""u":"https://cdn.test/file/551","m":"video/mp4""""))
        assertNull(parse(""""u":"https://cdn.test/file/551","m":"text/html","z":9"""))
        assertNull(parse(""""u":"https://cdn.test/file/551.mp4","m":"video/mp4","z":9"""))
        assertNull(StreamSniff.parse("""{"n":"B","t":"f","u":"https://cdn.test/1","m":"video/mp4","z":9}""", "A"))
    }

    @Test fun aFoundPieceIsItsOwnMessage() {
        assertTrue(StreamSniff.parse("""{"n":"A","t":"d"}""", "A")!!.piece)
        assertFalse(StreamSniff.parse("""{"n":"A","t":"d"}""", "A")!!.locked)
        assertTrue(StreamSniff.parse("""{"n":"A","t":"d","x":1}""", "A")!!.locked)
        assertNull(StreamSniff.parse("""{"n":"B","t":"d"}""", "A"))
        val plays = StreamSniff.parse("""{"n":"A","t":"p","u":["https://cdn.test/1"],"s":[]}""", "A")!!
        assertFalse("what plays now is another message", plays.piece)
        assertEquals(setOf("https://cdn.test/1"), plays.playing!!.urls)
        assertFalse(StreamSniff.parse("""{"n":"A","t":"b"}""", "A")!!.piece)
    }

    @Test fun askingAboutProtectionIsNoProtectedPlayback() {
        val page = "https://site.test/w"
        fun report(fields: String) = PageScan.parse("""{"n":"A","documentUrl":"$page","items":[],$fields}""", "A", page)!!
        assertTrue(report(""""eme":true""").eme)
        assertFalse(report(""""eme":true""").locked)
        assertTrue(report(""""eme":true,"locked":true""").locked)
    }

    @Test fun aRequestThatSentSomethingIsNoGet() {
        val h = RecentRequestHeaders()
        h.put("https://cdn.test/a", null, "UA", byGet = false)
        assertFalse(h.get("https://cdn.test/a")!!.byGet)
        h.put("https://cdn.test/a", null, "UA")
        h.put("https://cdn.test/a", null, "UA", byGet = false)
        assertTrue("one of them was a GET", h.get("https://cdn.test/a")!!.byGet)
    }

    @Test fun aFileTakenBackLeavesTheListUnlessThePageNamedIt() {
        val t = FoundTracker()
        fun film(name: String, source: String = "network") =
            FoundClassifier.item("https://cdn.test/$name", Classified("video", "mp4", null, false), source, "https://e.com/", "P")!!
        t.add(film("s1"))
        t.add(film("own"))
        t.add(film("own", "page"))
        t.drain()
        assertTrue(t.takeBack(listOf(film("s1").id, film("own").id)))
        assertEquals(listOf(film("s1").id), t.drainRemoved())
        assertEquals(listOf(film("own").id), t.snapshot().map { it.id })
        assertTrue("the page's own file can still be saved", film("own").id in t)
        assertFalse(film("s1").id in t)
        assertFalse(t.takeBack(listOf(film("s1").id)))
    }

    @Test fun theRowAWikiPageMadeByItselfGoesUnlessThePageNamesIt() {
        val page = "https://wiki.test/wiki/File:A_film.webm"
        fun report(fields: String) = PageScan.parse("""{"n":"A","documentUrl":"$page","items":[]$fields}""", "A", page)!!
        assertTrue(report(""","wikiPage":true""").wikiPage)
        assertFalse(report("").wikiPage)
        fun row(source: String) = FoundClassifier.item(page, net(page)!!, source, page, "")!!
        assertEquals(row("network").id, FoundClassifier.rowId("$page#file"))
        val t = FoundTracker()
        t.add(row("network"))
        t.drain()
        assertTrue(t.takeBack(listOf(row("network").id)))
        assertEquals(listOf(row("network").id), t.drainRemoved())
        t.add(row("network"))
        t.add(row("page"))
        assertFalse(t.takeBack(listOf(row("network").id)))
    }

    @Test fun aRequestForEverythingIsRemembered() {
        val h = RecentRequestHeaders()
        h.put("https://cdn.test/9v", null, "UA", hasRange = true, whole = FoundClassifier.asksForAll("bytes=0-"))
        h.put("https://cdn.test/9v", null, "UA", hasRange = true, whole = FoundClassifier.asksForAll("bytes=500-900"))
        assertTrue(h.get("https://cdn.test/9v")!!.whole)
        h.put("https://cdn.test/9a", null, "UA", hasRange = true, whole = FoundClassifier.asksForAll("bytes=0-900"))
        assertFalse(h.get("https://cdn.test/9a")!!.whole)
    }

    @Test fun aPlaylistTypeInPageSettingsMakesAStream() {
        val page = "https://site.test/w"
        fun rows(item: String) = PageScan.parse("""{"n":"A","documentUrl":"$page","items":[$item]}""", "A", page)!!
            .entries.mapNotNull { PageScan.toItem(it, page, "W") }
        val hls = rows("""{"u":"https://cdn.test/9921","t":"video","m":"application/vnd.apple.mpegurl"}""").single()
        assertEquals("hls", hls.stream)
        assertEquals("m3u8", hls.ext)
        assertEquals("dash", rows("""{"u":"https://cdn.test/9921","t":"video","m":"application/dash+xml"}""").single().stream)
        val other = rows("""{"u":"https://cdn.test/9921","t":"video","m":"text/html"}""").single()
        assertNull("only a playlist type counts", other.stream)
        assertNull(other.mime)
        val text = rows("""{"u":"https://cdn.test/s/list.txt","t":"video","m":"application/vnd.apple.mpegurl"}""").single()
        assertEquals("a playlist is often served as text", "hls", text.stream)
        val file = rows("""{"u":"https://cdn.test/720.mp4","t":"video","m":"application/vnd.apple.mpegurl"}""").single()
        assertNull("a named file stays that file", file.stream)
        assertEquals("mp4", file.ext)
        val pdf = rows("""{"u":"https://cdn.test/view?id=5","t":"pdf"}""").single()
        assertEquals("a PDF by its type", listOf("document", "pdf", "application/pdf"), listOf(pdf.kind, pdf.ext, pdf.mime))
        val app = rows("""{"u":"https://cdn.test/setup.exe","t":"pdf"}""").single()
        assertTrue("an app called a PDF keeps its warning", app.installer && app.mime == null)
        val icon = rows("""{"u":"https://cdn.test/icon.png","t":"more-image","w":64,"h":64}""").single()
        assertEquals("a small picture is marked, so the screen can leave it out", listOf("image", "page-more"), listOf(icon.kind, icon.source))
        assertEquals("pdf", StreamSniff.parse("""{"n":"A","t":"c","u":"https://cdn.test/view?id=5"}""", "A")!!.media)
        assertNull(StreamSniff.parse("""{"n":"A","t":"c","u":"blob:https://cdn.test/9"}""", "A"))
        assertTrue("a link takes no type from the page", rows("""{"u":"https://cdn.test/9921","t":"link","m":"application/dash+xml"}""").isEmpty())
    }

    @Test fun sniffRequiresTheCurrentVisitEvenWhenTheUrlReturns() {
        val playlist = """{"n":"A","t":"m","u":"https://cdn.test/x","m":"application/dash+xml"}"""
        assertNull(StreamSniff.parse("""{"t":"b"}""", "B"))
        assertNull(StreamSniff.parse("""{"n":"A","t":"b"}""", "B"))
        assertNull(StreamSniff.parse(playlist, "B"))
        assertNull(StreamSniff.parse(playlist, "A2"))
        assertNotNull(StreamSniff.parse(playlist, "A"))
    }

    @Test fun outgoingDocumentsCannotAcquireTheNewPageTitle() {
        val root = "http://127.0.0.1:8765/"
        val links = (1..25).joinToString(",") { """{"u":"${root}old$it.txt","t":"link"}""" }
        val batch = """{"n":"next","documentUrl":"$root","ua":"old","items":[$links]}"""
        assertNull(PageScan.parse("""{"n":"next","ua":"previous","items":[]}""", "next", root))
        assertNull(PageScan.parse(batch, "next", root + "history/"))
        assertNull(PageScan.parse(batch, "reload", root))
        assertEquals(25, PageScan.parse(batch, "next", root + "#here")!!.entries.size)
    }

    @Test fun sniffMessagesAreValidated() {
        val m = StreamSniff.parse("""{"n":"A","t":"m","u":"https://s-91.test/s/deeznuts.txt","m":"application/vnd.apple.mpegurl"}""", "A")!!
        assertEquals("https://s-91.test/s/deeznuts.txt", m.url)
        assertEquals("application/vnd.apple.mpegurl", m.mime)
        assertFalse(m.blob)
        assertTrue(StreamSniff.parse("""{"n":"A","t":"b"}""", "A")!!.blob)
        assertNull(StreamSniff.parse("""{"n":"A","t":"m","u":"https://a.test/x.js","m":"text/javascript"}""", "A"))
        assertNull(StreamSniff.parse("""{"n":"A","t":"m","u":"javascript:1","m":"application/vnd.apple.mpegurl"}""", "A"))
        assertNull(StreamSniff.parse("""{"n":"A","t":"m","m":"application/vnd.apple.mpegurl"}""", "A"))
        assertNull(StreamSniff.parse("""{"n":"A","t":"x"}""", "A"))
        assertNull(StreamSniff.parse("not json", "A"))
        assertNull(StreamSniff.parse("x".repeat(StreamSniff.MAX_MESSAGE_CHARS + 1), "A"))
    }

    @Test fun sniffRefererIsWhatTheRequestSentOrTheFrameOrigin() {
        val page = "https://animex.test/watch/1"
        assertEquals("https://megacloud.test/", StreamSniff.refererFor(SeenHeaders("https://megacloud.test/", "UA"), "https://megacloud.test", page))
        // The request went out with no Referer (a no-referrer page): none is made up.
        assertNull(StreamSniff.refererFor(SeenHeaders(null, "UA"), "https://megacloud.test", page))
        // Not seen: only the frame's origin, never its full address.
        assertEquals("https://megacloud.test/", StreamSniff.refererFor(null, "https://MegaCloud.test/", page))
        assertEquals(page, StreamSniff.refererFor(null, "null", page))
        assertEquals(page, StreamSniff.refererFor(null, null, page))
    }

    private fun response(url: String, asked: Long? = null): FoundItem {
        val mime = "application/vnd.apple.mpegurl"
        return FoundClassifier.item(
            url, FoundClassifier.classifyByMime(url, mime)!!, "stream-sniff", "https://site.test/w", "W",
            mime = mime, userAgent = "player", asked = asked,
        )!!
    }

    @Test fun sentFileIsWithdrawnBeforeThePlaylistReplacesItsRewrittenUrl() {
        val url = "https://cdn.test/playlist.txt?range=0-9&sig=x"
        val link = PageScan.toItem(ScanEntry(url, "link", 0, 0), "https://site.test/w", "W")!!
        val t = FoundTracker()
        assertTrue(t.add(link))
        val file = t.drain().single()
        assertEquals("https://cdn.test/playlist.txt?sig=x", file.url)
        assertFalse(file.toMap().values.contains(url))
        assertTrue(t.add(response(url)))
        val playlist = t.drain().single()
        assertEquals(listOf(file.id), t.drainRemoved())
        assertEquals(url, playlist.toMap()["url"])
        assertEquals("hls", playlist.stream)
        assertEquals(playlist, t.snapshot().single())
        assertFalse(t.add(link))
        assertTrue(t.rescan())
        assertEquals(listOf(playlist), t.drain())
        assertTrue(t.drainRemoved().isEmpty())
    }

    @Test fun promotionBetweenDrainCallsWithdrawsWithTheReplacementBatch() {
        val url = "https://cdn.test/playlist.txt?_HLS_msn=3"
        val t = FoundTracker()
        assertTrue(t.add(PageScan.toItem(ScanEntry(url, "link", 0, 0), "https://site.test/w", "W")!!))
        val first = t.drain().single()
        assertTrue(t.add(response(url)))
        assertTrue(t.drainRemoved().isEmpty())
        assertEquals(url, t.drain().single().url)
        assertEquals(listOf(first.id), t.drainRemoved())
    }

    @Test fun unflushedFrameFileBecomesOneExactPlaylistWithoutBorrowingTheShorterRequestsOrder() {
        val url = "https://cdn.test/playlist.txt?bytes=0-9&&_HLS_msn=4&_HLS_part=3&_HLS_skip=YES&sig=a%2Fb+z&"
        val headers = RecentRequestHeaders()
        headers.put("https://cdn.test/playlist.txt?sig=a%2Fb+z", null, "other", asked = 1)
        val t = FoundTracker(askedAt = { headers.get(it)?.asked })
        val frame = Any()
        val link = PageScan.toItem(ScanEntry(url.replace("cdn", "CDN") + "#link", "link", 0, 0), "https://site.test/w", "W")!!
        assertTrue(t.add(link, frame))
        assertTrue(t.add(response(url, asked = 7)))
        val row = t.drain().single()
        assertEquals(url, row.url)
        assertEquals(7L, row.asked)
        assertEquals("player", row.userAgent)
        assertTrue(t.drainRemoved().isEmpty())
        assertFalse(t.reconcile(frame, emptySet()))
        assertEquals(row, t.snapshot().single())
    }

    @Test fun promotionOnlyReplacesTheExactRequestEvenIfTheFileUrlsCoincide() {
        val urls = listOf("sig=x", "range=0-9&sig=x", "range=1-9&sig=x", "sig=x&").map { "https://cdn.test/p.txt?$it" }
        val t = FoundTracker()
        val files = urls.mapIndexed { index, url ->
            FoundClassifier.item(url, page(url)!!, "network", "https://site.test/w", "W", userAgent = "ua$index")!!
        }
        for (file in files) t.add(file)
        t.drain()
        for (index in listOf(1, 0, 3, 2)) {
            assertTrue(t.add(response(urls[index])))
            val row = t.drain().single()
            assertEquals(urls[index], row.url)
            assertEquals(listOf("ua$index", "player"), row.userAgents)
            assertFalse(t.add(files[index]))
            assertEquals(urls.size, t.size())
        }
        assertEquals(urls, t.snapshot().map { it.url })
        assertTrue(t.snapshot().all { it.stream == "hls" })
        t.clear()
        assertTrue(t.add(files.first()))
        assertNull(t.drain().single().stream)
    }

    @Test fun aPlaylistResponsePromotesAnEarlierFileEntry() {
        val url = "https://cdn.test/s/deeznuts.txt"
        val t = FoundTracker()
        val asLink = PageScan.toItem(ScanEntry(url, "link", 0, 0), "https://site.test/w", "W")!!
        assertEquals("document", asLink.kind)
        assertTrue(t.add(asLink))
        t.drain()
        val sniffed = FoundClassifier.item(
            url, FoundClassifier.classifyByMime(url, "application/vnd.apple.mpegurl")!!, "stream-sniff", "https://site.test/w", "W",
            mime = "application/vnd.apple.mpegurl",
        )!!
        assertTrue(t.add(sniffed))
        val out = t.drain().single()
        assertEquals("video", out.kind)
        assertEquals("hls", out.stream)
        assertEquals("m3u8", out.ext)
        assertEquals("stream-sniff", out.source)
        assertFalse("a stream is never turned back into a file", t.add(asLink))
    }

    @Test fun sniffedItemKeepsItsRealHeadersAndDedupesWithTheNetworkHit() {
        val url = "https://cdn.test/live/master.m3u8?t=1"
        val fromNet = FoundClassifier.item(url, net(url)!!, "network", "https://site.test/w", "W", referer = "https://p.test/")!!
        val fromSniff = FoundClassifier.item(
            url, FoundClassifier.classifyByMime(url, "application/vnd.apple.mpegurl")!!, "stream-sniff", "https://site.test/w", "W",
            mime = "application/vnd.apple.mpegurl", referer = "https://p.test/",
        )!!
        assertEquals(fromNet.id, fromSniff.id)
        val t = FoundTracker()
        assertTrue(t.add(fromNet))
        assertFalse("the same playlist found both ways is one item", t.add(fromSniff))
        assertEquals(1, t.size())
    }

    @Test fun hlsItemsKeepTheRequestAndDistinctDeliveryQueries() {
        val a = "https://cdn.test/manifest.m3u8?channel=one&range=0-9&_HLS_msn=3&sig=a%2Fb&"
        val b = "https://cdn.test/manifest.m3u8?channel=one&range=0-9&_HLS_msn=4&sig=a%2Fb&"
        val c = FoundClassifier.classifyNetwork(a)!!
        val first = FoundClassifier.item(a, c, "network", "https://page.test/1", "")!!
        val second = FoundClassifier.item(b, c, "network", "https://page.test/1", "")!!
        assertEquals(a, first.url)
        assertEquals(b, second.url)
        assertNotEquals(first.id, second.id)
        val tracker = FoundTracker()
        assertTrue(tracker.add(first))
        assertTrue(tracker.add(second))
        assertEquals(setOf(a, b), tracker.drain().map { it.url }.toSet())
        tracker.clear()
        assertTrue(tracker.drain().isEmpty())
    }

    @Test fun mimeDiscoveredHlsPreservesOriginalSignedQuery() {
        val url = "https://cdn.test/manifest?quality=720&bytes=0-7&token=a%2Fb+z&&"
        val c = FoundClassifier.classifyByMime(url, "application/vnd.apple.mpegurl")!!
        assertEquals(url, FoundClassifier.item(url, c, "stream-sniff", "https://page.test/", "")!!.url)
    }

    @Test fun headersOfDistinctPlaylistRequestsNeverCross() {
        val headers = RecentRequestHeaders()
        val base = "https://cdn.test/manifest?channel=one&_HLS_msn="
        headers.put(base + "1", "https://frame.test/one", "one")
        headers.put(base + "2", "https://frame.test/two", "two")
        assertEquals("one", headers.get(base + "1")!!.userAgent)
        assertEquals("two", headers.get(base + "2")!!.userAgent)
        headers.clear()
        assertNull(headers.get(base + "1"))
    }

    @Test fun admissionKeysDoNotKeepPlaybackTokens() {
        val gate = StreamSniffGate()
        assertTrue(gate.admit("https://cdn.test/manifest?channel=one&token=private-token"))
        val places = gate.javaClass.getDeclaredField("places").apply { isAccessible = true }.get(gate) as Map<*, *>
        assertEquals(1, places.size)
        for ((id, place) in places) {
            val kept = place!!.javaClass.declaredFields.filter { it.type == String::class.java }
                .map { it.isAccessible = true; it.get(place)?.toString() }
            assertTrue("a place keeps an id, a host and a group", kept.size >= 3)
            for (text in kept + id.toString()) {
                assertFalse(text.orEmpty().contains("private-token"))
                assertFalse(text.orEmpty().contains("channel=one"))
            }
        }
    }

    @Test fun logsNeverCarryTheToken() {
        assertEquals("<media address>", FoundClassifier.forLog("https://user:secret@s-94.test/private-token/master.txt?token=secret#a"))
        assertEquals("", FoundClassifier.forLog(null))
    }

    private fun asked(url: String, n: Long) =
        FoundClassifier.item(url, FoundClassifier.classifyNetwork(url)!!, "network", "https://page.test/", "Old title", asked = n)!!

    @Test fun onePlainFileAskedForInPartsIsOneRow() {
        val tracker = FoundTracker()
        for (n in 0..12) tracker.add(asked("https://cdn.test/f/clip.mp4?sig=1&bytestart=${n * 1000}&byteend=${n * 1000 + 999}", n.toLong()))
        assertEquals(listOf("https://cdn.test/f/clip.mp4?sig=1"), tracker.drain().map { it.url })
        val list = "https://cdn.test/f/list.m3u8?sig=1&bytestart=0&byteend=9"
        assertEquals("a playlist can be chosen by these fields", list, asked(list, 1).url)
    }

    @Test fun threeNumberedPiecesWithNoPlaylistAreNoVideos() {
        for (name in listOf("seg-%d.ts", "frag_%d.mp4")) {
            val tracker = FoundTracker()
            for (n in 1..2) tracker.add(asked("https://cdn.test/h/" + name.format(n), n.toLong()))
            assertEquals(2, tracker.drain().size)
            for (n in 3..40) tracker.add(asked("https://cdn.test/h/" + name.format(n), n.toLong()))
            assertTrue(tracker.drain().isEmpty())
            assertEquals("the first two go again", 2, tracker.drainRemoved().size)
        }
        val episodes = FoundTracker()
        for (n in 1..5) episodes.add(asked("https://cdn.test/show/episode-$n.mp4", n.toLong()))
        assertEquals(5, episodes.drain().size)
    }

    @Test fun onlyWhatPlaysCrossesAnAddressChange() {
        val tracker = FoundTracker()
        val main = "https://cdn.test/a/master.m3u8"
        val quality = "https://cdn.test/a/hi.m3u8"
        val other = "https://cdn.test/b/master.m3u8"
        for ((n, url) in listOf(main, quality, other).withIndex()) tracker.add(asked(url, n + 1L))
        tracker.names(main, listOf(quality))
        tracker.drain()
        val playing = setOf(FoundClassifier.idOf(quality))
        val stayed = tracker.carry(playing, "https://page.test/next")
        assertEquals(setOf(FoundClassifier.idOf(main), FoundClassifier.idOf(quality)), stayed)
        val rows = tracker.drain()
        assertEquals(listOf(main, quality), rows.map { it.url })
        assertTrue(rows.all { it.pageUrl == "https://page.test/next" && it.pageTitle == "Old title" && it.referer == "https://page.test/" })
        assertEquals("its qualities go with the main playlist", stayed, tracker.drop(setOf(FoundClassifier.idOf(main))))
        assertEquals(stayed, tracker.drainRemoved().toSet())
        assertTrue(tracker.carry(playing, "https://page.test/third").isEmpty())
    }

    @Test fun aRowThePageNamesDoesNotMakeRoom() {
        val tracker = FoundTracker()
        val url = "https://cdn.test/a/master.m3u8"
        tracker.add(asked(url, 1).copy(source = "page"))
        assertTrue(tracker.drop(setOf(FoundClassifier.idOf(url))).isEmpty())
        assertEquals(1, tracker.size())
    }

    @Test fun lessCommonPlaylistTypesCount() {
        for (type in listOf("application/mpegurl", "application/octet-stream-m3u8", "audio/vnd.apple.mpegurl; charset=utf-8"))
            assertEquals("hls", FoundClassifier.classifyByMime("https://cdn.test/pl/abc", type)?.stream)
    }

    @Test fun aFileOfKnownSizeOrOfThePageIsNeverAPiece() {
        fun whole(n: Int, size: Long?) = FoundClassifier.item(
            "https://cdn.test/v/seg-$n", FoundClassifier.classifyWhole("https://cdn.test/v/seg-$n", "video/mp4")!!,
            "network", "https://page.test/", "", size = size, asked = n.toLong(),
        )!!
        val known = FoundTracker()
        for (n in 1..3) known.add(whole(n, 900_000L))
        assertEquals(3, known.drain().size)
        val guessed = FoundTracker()
        for (n in 1..3) guessed.add(whole(n, null))
        assertTrue(guessed.drain().isEmpty())
        val linked = FoundTracker()
        for (n in 1..3) linked.add(asked("https://cdn.test/v/part/seg-$n.mp4", n.toLong()))
        for (n in 1..3) linked.add(asked("https://cdn.test/v/part/seg-$n.mp4", n.toLong()).copy(source = "page", asked = null))
        assertEquals(3, linked.drain().size)
        for (name in listOf("ep-%d.mp4", "track %d.mp3", "IMG_%d.mov")) {
            val album = FoundTracker()
            for (n in 1..40) album.add(asked("https://cdn.test/a/" + name.format(n), n.toLong()))
            assertEquals(name, 40, album.drain().size)
        }
    }

    @Test fun aWholeFileWithNoSizeSaysWhetherItsBytesDescribeAllOfIt() {
        fun parsed(more: String) = StreamSniff.parse("""{"t":"f","n":"A","u":"https://cdn.test/v/1","m":"video/mp4","z":0$more}""", "A")!!
        assertTrue(parsed(""","c":1""").complete)
        assertFalse(parsed("").complete)
        assertEquals(0L, parsed("").whole)
        val player = StreamSniff.parse("""{"t":"b","n":"A","p":1}""", "A")!!
        assertTrue(player.blob && player.pieces)
        assertFalse(StreamSniff.parse("""{"t":"b","n":"A"}""", "A")!!.pieces)
    }

    @Test fun aCarriedRowTheNewViewAsksForIsItsOwn() {
        val tracker = FoundTracker()
        val film = "https://cdn.test/a/film.m3u8"
        val other = "https://cdn.test/b/other.m3u8"
        for ((n, url) in listOf(film, other).withIndex()) tracker.add(asked(url, n + 1L))
        tracker.drain()
        val ids = setOf(FoundClassifier.idOf(film), FoundClassifier.idOf(other))
        assertEquals(ids, tracker.carry(ids, "https://page.test/next"))
        tracker.add(asked(film, 9))
        assertEquals(setOf(FoundClassifier.idOf(other)), tracker.dropMoved(ids))
        assertEquals(listOf(film), tracker.drain().map { it.url })
        assertTrue(tracker.dropMoved(ids).isEmpty())
    }

    @Test fun anAddressOnlySentSomethingIsNoGet() {
        val seen = RecentRequestHeaders()
        val sent = SentRequests()
        val url = "https://page.test/api/play"
        sent.note("POST", url)
        seen.put(url, null, null, byGet = false)
        assertTrue(url in sent && seen.get(url)?.byGet == false)
        seen.put(url, null, null, byGet = true)
        seen.put(url, null, null, byGet = false)
        assertEquals("a page that also got it with a GET can download it", true, seen.get(url)?.byGet)
    }

    @Test fun aDashListIsKnownByItsEndingWhateverItsType() {
        assertEquals("dash", FoundClassifier.classifyNetwork("https://cdn.test/a/film.mpd?t=1")?.stream)
        assertNull("plain XML alone proves nothing", FoundClassifier.classifyByMime("https://cdn.test/feed", "application/xml"))
    }
}
