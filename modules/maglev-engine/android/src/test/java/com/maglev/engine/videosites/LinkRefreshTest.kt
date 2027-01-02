package com.maglev.engine.videosites

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The refresh of a refused video-site link with no screen open. Model: specs/link-refresh. */
class LinkRefreshTest {
    private val minute = 60_000L
    private var clock = 1_000_000_000L
    private var disk: String? = null
    private var diskFull = false

    private val hosts = VideoHosts.parse(
        """{"hosts":[{"host":"youtube.com","name":"YouTube","path":"^/watch"},{"host":"vk.com","name":"VK","path":"^/video"},
            {"host":"instagram.com","name":"Instagram","path":"^/p/"}]}""",
    )

    private fun ladder() = RefreshLadder({ disk }, { if (diskFull) false else { disk = it; true } }, { clock })

    private fun RefreshLadder.start(id: String = "d", bytes: Long = 10, site: String = "YouTube", keep: Boolean = true) =
        begin(id, "i", bytes, site, keep)

    private fun row(vararg changes: Pair<String, Any?>): Map<String, Any?> = mapOf(
        "id" to "d", "transferInstance" to "i", "state" to "needs_link", "error" to mapOf("code" to "LINK_REFUSED"),
        "page_url" to "https://www.youtube.com/watch?v=a", "from_read" to true, "name" to "Clip 720p.mp4", "downloaded" to 10L,
    ) + changes

    @Test fun triesWaitLongerUntilNewBytesArrive() {
        val l = ladder()
        for (wait in listOf(0L, 2L, 10L, 60L, 60L)) {
            if (wait > 0) {
                clock += wait * minute - 1
                assertFalse("before $wait minutes", l.start())
                clock += 1
            }
            assertTrue("after $wait minutes", l.start())
        }
        assertFalse(l.start())
        assertTrue("new bytes", l.start(bytes = 11))
        assertFalse(l.start(bytes = 11))
    }

    @Test fun aRestartKeepsTheCount() {
        assertTrue(ladder().start())
        assertFalse(ladder().start())
        clock += 2 * minute
        assertTrue(ladder().start())
        clock += 2 * minute
        assertFalse(ladder().start())
    }

    @Test fun aTryThatCannotBeSavedDoesNotStart() {
        diskFull = true
        val l = ladder()
        assertFalse(l.start())
        diskFull = false
        assertTrue(l.start())
    }

    @Test fun oneSiteGetsAFewTriesAnHour() {
        val l = ladder()
        repeat(RefreshLadder.SITE_TRIES) { assertTrue(l.start(id = "d$it")) }
        assertFalse(l.start(id = "more"))
        assertFalse("a restart keeps the limit", ladder().start(id = "more"))
        assertTrue(l.start(id = "other", site = "VK"))
        clock += 60 * minute
        assertTrue(l.start(id = "more"))
    }

    @Test fun aSiteThatSaysTooManyRestsForAnHour() {
        ladder().rest("YouTube", keep = true)
        assertFalse(ladder().start())
        assertTrue(ladder().start(site = "VK"))
        clock += 60 * minute
        assertTrue(ladder().start())
    }

    @Test fun aPrivateDownloadWritesNothing() {
        val l = ladder()
        assertTrue(l.start(keep = false))
        assertFalse(l.start(keep = false))
        l.rest("YouTube", keep = false)
        assertNull(disk)
    }

    @Test fun aDownloadThatStartedOverIsMeasuredFromItsFewerBytes() {
        val l = ladder()
        assertTrue(l.start(bytes = 100))
        l.observe(listOf(row("downloaded" to 0L)))
        assertFalse(l.start(bytes = 0))
        assertTrue(l.start(bytes = 5))
        l.observe(emptyList())
        assertFalse("an empty list forgets nothing", l.start(bytes = 5))
        l.observe(listOf(row("id" to "another")))
        assertTrue("a removed download is forgotten", l.start(bytes = 5))
    }

    @Test fun oneOwnerAtATime() {
        var now = 0L
        val c = RefreshClaims { now }
        assertTrue(c.take("d", "service", service = true))
        assertFalse(c.take("d", "screen", service = false))
        assertEquals("service", c.serviceRead("d"))
        assertTrue("your tap takes over", c.takeOver("d", "tap"))
        assertFalse("the service's read came too late", c.offer("d", "service"))
        c.drop("d", "service")
        assertTrue(c.holds("d", "tap"))
        c.answered("d", "tap")
        now += RefreshClaims.SCREEN_PICK_MS
        assertTrue("a screen that said nothing more", c.take("d", "service 2", service = true))
        assertTrue(c.offer("d", "service 2"))
        assertFalse("the engine is already checking that link", c.takeOver("d", "tap 2"))
        assertNull(c.serviceRead("d"))
        assertEquals(emptyList<String>(), c.dropServiceReads())
        c.drop("d", "service 2")
        assertTrue(c.take("d", "service 3", service = true))
        assertEquals(listOf("service 3"), c.dropServiceReads())
        assertFalse(c.offer("d", "service 3"))
    }

    @Test fun askingWhetherATryIsDueCountsNothing() {
        val l = ladder()
        repeat(2) { assertTrue(l.due("d", "i", 10, "YouTube", keep = true)) }
        assertNull(disk)
        assertTrue(l.start())
        assertFalse(l.due("d", "i", 10, "YouTube", keep = true))
        clock += 2 * minute
        assertTrue(l.due("d", "i", 10, "YouTube", keep = true))
    }

    private val running = row("state" to "downloading", "error" to null)

    /** What the service stays up for after a poll that saw [d]. */
    private fun RefreshHolds.held(d: Map<String, Any?>, active: Boolean = true, free: Boolean = true): Boolean =
        look(listOf(d), free, { RefreshRules.serviceMayRead(it, hosts) }, { active }).isNotEmpty()

    @Test fun aRefusedDownloadHoldsTheServiceForOneTryAtATime() {
        var now = 1L
        val h = RefreshHolds { now }
        assertFalse("running downloads hold it themselves", h.held(running))
        assertTrue(h.held(row()))
        assertTrue(h.any())
        h.begin("d")
        assertTrue(h.held(row()))
        h.end("d", tookLink = false)
        assertFalse("the wait for the next try", h.held(row(), active = false))
        assertFalse("a later try that is only due", h.held(row()))
        h.begin("d")
        assertTrue("a later try that runs", h.held(row()))
        now += RefreshHolds.HOLD_MS
        assertFalse("no try holds it for long", h.held(row()))
        assertFalse(h.held(row()))
        assertFalse(h.any())
    }

    @Test fun waitingForATurnHoldsTheServiceForALimitedTime() {
        var now = 1L
        val h = RefreshHolds { now }
        h.held(running)
        assertTrue(h.held(row()))
        now += RefreshHolds.HOLD_MS - 1
        assertTrue(h.held(row()))
        now += 1
        assertFalse(h.held(row()))
    }

    @Test fun aTakenLinkKeepsTheServiceUntilTheListShowsIt() {
        var now = 1L
        val h = RefreshHolds { now }
        h.held(running)
        h.held(row())
        h.begin("d")
        h.end("d", tookLink = true)
        assertTrue("a list from before the link was taken", h.held(row(), active = false))
        now += RefreshHolds.SETTLE_MS
        assertFalse(h.held(row(), active = false))
    }

    @Test fun onlyADownloadSeenRunningHoldsTheService() {
        fun after(before: Map<String, Any?>?, then: Map<String, Any?>, free: Boolean = true): Boolean {
            val h = RefreshHolds { 1L }
            if (before != null) h.held(before)
            return h.held(then, free = free)
        }
        assertTrue(after(running, row()))
        assertFalse("a restart finds it waiting", after(null, row()))
        assertFalse("queued", after(row("state" to "queued"), row()))
        assertFalse("paused", after(row("state" to "paused"), row()))
        assertFalse("a rule holds downloads", after(running, row(), free = false))
        for (change in listOf<Pair<String, Any?>>(
            "private_tab" to true, "debrid_job_id" to "j", "keeps_pause" to true, "not_started" to true,
            "name" to "Clip 720p HDR.mp4", "error" to mapOf("code" to "AUTH_REQUIRED"),
        )) assertFalse("$change", after(running + change, row(change)))
    }

    @Test fun aRuleOrAPauseEndsTheHold() {
        val h = RefreshHolds { 1L }
        h.held(running)
        assertTrue(h.held(row()))
        assertFalse(h.held(row(), free = false))
        assertFalse("the rule ended, and the try waits for other work", h.held(row()))
        h.begin("d")
        assertFalse(h.held(row("keeps_pause" to true)))
        h.begin("d")
        assertFalse("nothing is left of it after the pause", h.held(row()))
    }

    @Test fun theServiceLeavesWhatIsNotItsToRead() {
        assertTrue(RefreshRules.serviceMayRead(row(), hosts))
        assertTrue(RefreshRules.serviceMayRead(row("error" to mapOf("code" to "LINK_EXPIRED")), hosts))
        for (change in listOf<Pair<String, Any?>>(
            "private_tab" to true, "stats" to mapOf("no_site" to true), "stats" to mapOf("no_site" to true, "account" to true),
            "name" to "Clip 720p HDR.mp4", "keeps_pause" to true, "not_started" to true, "debrid_job_id" to "j", "secret_link" to true,
            "state" to "paused", "error" to mapOf("code" to "AUTH_REQUIRED"), "error" to mapOf("code" to "SHARE_QUOTA"), "page_url" to null,
        )) assertFalse("$change", RefreshRules.serviceMayRead(row(change), hosts))
        val found = row("from_read" to false)
        assertTrue("a listed site needs no mark", RefreshRules.waitsForLink(found, hosts))
        assertFalse(RefreshRules.waitsForLink(found + ("page_url" to "https://example.com/a"), hosts))
        assertFalse("a VK wall", RefreshRules.waitsForLink(found + ("page_url" to "https://vk.com/wall1"), hosts))
        assertTrue("the screen still reads a private one", RefreshRules.waitsForLink(row("private_tab" to true), hosts))
        assertTrue("and an HDR one", RefreshRules.waitsForLink(row("name" to "Clip 720p HDR.mp4"), hosts))
    }

    private fun offer(d: Map<String, Any?>, read: String): RefreshRules.Offer? {
        val raw = JSONObject(read)
        return RefreshRules.offer(d, raw, VideoSiteInfo.build(raw), hosts)
    }

    private val files = """{"id":"a","title":"Clip","extractor_key":"Youtube","formats":[
        {"format_id":"s","url":"https://a.test/s.mp4","protocol":"https","ext":"mp4","vcodec":"avc1.640028","acodec":"mp4a.40.2","height":720,"http_headers":{"Referer":"https://a.test/"}},
        {"format_id":"m","url":"https://a.test/m.m4a","protocol":"https","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","abr":128},
        {"format_id":"v","url":"https://a.test/v.mp4","protocol":"https","ext":"mp4","vcodec":"avc1.640028","acodec":"none","height":1080}]}"""

    @Test fun theSameQualityAndKindOrNothing() {
        val one = offer(row(), files)!!
        assertEquals("https://a.test/s.mp4", one.url)
        assertEquals(mapOf("Referer" to "https://a.test/"), one.options["headers"])
        assertEquals(true, one.options["fromRead"])
        assertEquals(mapOf("origin" to "Youtube:a", "key" to ""), one.options["video"])
        assertFalse("a refresh renames nothing", one.options.containsKey("name") || one.options.containsKey("stats"))

        val joined = row("name" to "Clip 1080p (2).mp4", "stream" to mapOf("kind" to "parts"))
        assertNotNull(offer(joined, files)!!.options["parts"])
        assertNull("a joined row can't continue one file", offer(joined + ("stream" to null), files))
        assertNull("one file can't continue a playlist", offer(row("stream" to mapOf("kind" to "hls")), files))
        assertNull("no such height any more", offer(row("name" to "Clip 480p.mp4"), files))
        assertNull("HDR waits for the screen", offer(row("name" to "Clip 720p HDR.mp4"), files))
        assertEquals("https://a.test/m.m4a", offer(row("name" to "Clip.m4a"), files)!!.url)
        assertNull("a playlist on an unknown page", offer(row("page_url" to "https://example.com/a"), files.replaceFirst("{", "{\"_type\":\"playlist\",")))
    }

    @Test fun aMarkedVideoOrPhotoMustBeTheSameOne() {
        val post = "https://www.instagram.com/p/x/"
        val clip = files.replace("Youtube", "Instagram")
        val marked = row("page_url" to post, "origin" to "q:" + VideoSiteInfo.postId(3, false, "a"))
        assertNotNull(offer(marked, clip))
        assertNull(offer(marked, clip.replace("\"id\":\"a\"", "\"id\":\"b\"")))
        assertNull("another reader's id proves nothing", offer(marked, files))

        fun photo(position: Int, id: String) = """{"position":$position,"media_id":"$id","candidates":[{"url":"https://a.test/$id.jpg","width":900,"height":900}]}"""
        val read = """{"title":"Post","extractor_key":"Instagram","formats":[],"images":[${photo(1, "two")},${photo(2, "one")}]}"""
        val picture = row("page_url" to "$post?img_index=1", "name" to "Post 1.jpg", "stream" to null)
        assertEquals("by its place without a mark", "https://a.test/two.jpg", offer(picture, read)!!.url)
        val moved = offer(picture + ("origin" to "q:" + VideoSiteInfo.postId(1, true, "media:one")), read)!!
        assertEquals("https://a.test/one.jpg", moved.url)
        assertEquals("saved bytes keep their page", "$post?img_index=1", moved.options["pageUrl"])
        assertNull(offer(picture + ("origin" to "q:photo-1"), read))
    }
}
