package com.maglev.engine.browser

import org.junit.Assert.assertNull
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class StreamSniffIdentityTest {
    @Test fun aWrittenPlaylistIsToldApartFromAFetchedOne() {
        fun parsed(more: String, n: String = "one") =
            StreamSniff.parse("""{"t":"m","n":"$n","u":"https://cdn.test/mid?a=1","m":"application/vnd.apple.mpegurl"$more}""", "one")
        assertFalse(parsed("")!!.written)
        assertNull("only a written one brings a size", parsed(""","w":1280,"h":720""")!!.height)
        val m = parsed(""","i":1,"w":1280,"h":720""")!!
        assertTrue(m.written)
        assertEquals(1280, m.width)
        assertEquals(720, m.height)
        assertNull(parsed(""","i":1,"h":99999""")!!.height)
        assertNull("the page's former document", parsed(""","i":1""", n = "two"))
    }

    @Test fun aPlaylistThePageReadIsToldApart() {
        fun parsed(more: String) = StreamSniff.parse("""{"t":"m","n":"one","u":"https://cdn.test/mid","m":"application/dash+xml",$more}""", "one")
        val m = parsed(""""i":2""")!!
        assertTrue(m.answered)
        assertFalse(m.written)
        val quality = parsed(""""i":1,"o":"https://cdn.test/form"""")!!
        assertEquals("https://cdn.test/form", quality.of)
        assertTrue(quality.written)
        assertNull("an address nobody can ask for", parsed(""""i":1,"o":"blob:x""""))
    }

    @Test fun aWrittenPlaylistChangesNoRowThatIsThere() {
        val url = "https://cdn.test/mid.m3u8"
        val c = FoundClassifier.classifyByMime(url, "application/vnd.apple.mpegurl")!!
        val tracker = FoundTracker()
        assertTrue(tracker.add(FoundClassifier.item(url, c, "stream-sniff", "https://page.test/", "Title", referer = "https://frame.test/a")!!))
        val before = tracker.drain().single()
        tracker.add(FoundClassifier.item(url, c, "page", "https://page.test/", "Title", height = 720)!!)
        val after = tracker.snapshot().single()
        assertEquals(before.id, after.id)
        assertEquals("stream-sniff", after.source)
        assertEquals("https://frame.test/a", after.referer)
    }

    @Test fun volatileVariantsUseAFairShareWithoutMergingAdmittedItems() {
        val gate = StreamSniffGate()
        for (n in 1..4) assertTrue(gate.admit("https://media.test/manifest?channel=one&token=$n"))
        assertFalse(gate.admit("https://media.test/manifest?channel=one&token=5"))
        assertFalse(gate.admit("https://media.test/manifest?channel=one&token=1"))
        assertTrue(gate.admit("https://media.test/manifest?channel=two&token=5"))
        assertTrue(gate.admit("https://media.test/manifest?channel=one&quality=720&token=5"))
    }

    @Test fun arbitraryAndAmbiguousParametersAreNotGrouped() {
        val gate = StreamSniffGate()
        for (n in 1..5) assertTrue(gate.admit("https://media.test/manifest?asset=$n&token=fixed"))
        val duplicates = StreamSniffGate()
        for (n in 1..5) assertTrue(duplicates.admit("https://media.test/manifest?token=$n&token=other"))
        val reserved = StreamSniffGate()
        for (n in 1..5) assertTrue(reserved.admit("https://media.test/manifest?channel=$n&signature=fixed"))
        val encoded = StreamSniffGate()
        for (n in 1..5) assertTrue(encoded.admit("https://media.test/manifest?token=$n&%63hannel=one"))
        val mixedCase = StreamSniffGate()
        for (n in 1..5) assertTrue(mixedCase.admit("https://media.test/manifest?token=$n&TOKEN=other"))
    }

    @Test fun admittedSignaturesRemainDistinctItemsWithTheirOriginalQuery() {
        val gate = StreamSniffGate()
        val first = "https://media.test/manifest?channel=one&signature=first"
        val second = "https://media.test/manifest?channel=one&signature=second"
        assertTrue(gate.admit(first))
        assertTrue(gate.admit(second))
        val c = FoundClassifier.classifyByMime(first, "application/vnd.apple.mpegurl")!!
        val a = FoundClassifier.item(first, c, "stream-sniff", "https://page.test/", "")!!
        val b = FoundClassifier.item(second, c, "stream-sniff", "https://page.test/", "")!!
        assertEquals(first, a.url)
        assertEquals(second, b.url)
        assertNotEquals(a.id, b.id)
    }

    @Test fun hostAndPageCapsStillCountEveryAdmission() {
        val gate = StreamSniffGate()
        for (n in 1..StreamSniffGate.MAX_PER_HOST) assertTrue(gate.admit("https://media.test/manifest?channel=$n"))
        assertFalse(gate.admit("https://media.test:443/manifest?channel=0"))
        val page = StreamSniffGate()
        for (n in 1..100) assertTrue(page.admit("https://host$n.test/manifest"))
        assertFalse(page.admit("https://host101.test/manifest"))
        page.clear()
        assertTrue(page.admit("https://host101.test/manifest"))
    }

    @Test fun existingSmallHostBudgetAndResetStillWork() {
        val gate = StreamSniffGate(perHost = 3)
        assertTrue(gate.admit("https://media.test/manifest?token=a"))
        assertTrue(gate.admit("https://media.test/manifest?token=b"))
        assertFalse(gate.admit("https://MEDIA.test/manifest?token=a#fragment"))
        assertTrue(gate.admit("https://media.test/other"))
        assertFalse(gate.admit("https://media.test/another"))
        assertTrue(gate.admit("https://other.test/manifest"))
        gate.clear()
        assertTrue(gate.admit("https://media.test/another"))
    }

    @Test fun signatureChurnDoesNotExhaustTheHostBudget() {
        val gate = StreamSniffGate()
        for (n in 1..8) gate.admit("https://media.test/manifest?channel=one&token=$n")
        assertTrue(gate.admit("https://media.test/manifest?channel=two&token=first"))
    }

    @Test fun wholeRangeDoesNotTurnANamedSegmentIntoAFile() {
        assertNull(FoundClassifier.classifyNetwork("https://media.test/v/seg-001.ts", hlsSeen = true, hasRange = true))
    }

    @Test fun differentQuerySelectedPlaylistsRemainAvailable() {
        val gate = StreamSniffGate()
        assertTrue(gate.admit("https://media.test/manifest?channel=one&quality=720"))
        assertTrue(gate.admit("https://media.test/manifest?channel=two&quality=720"))
        assertTrue(gate.admit("https://media.test/manifest?channel=one&quality=1080"))
        assertTrue(gate.admit("https://media.test/manifest?channel=one&quality=720&_HLS_msn=5"))
        assertFalse(gate.admit("https://media.test/manifest?channel=one&quality=720&_HLS_msn=5"))
    }

    @Test fun deliveryAndEncodedQueriesRemainDistinctButStillCountAgainstTheHost() {
        val gate = StreamSniffGate(perHost = 5)
        val urls = listOf(
            "https://media.test/manifest?channel=one&range=1",
            "https://media.test/manifest?channel=one&range=2",
            "https://media.test/manifest?channel=one&_HLS_msn=1",
            "https://media.test/manifest?channel=one&_HLS_msn=2",
            "https://media.test/manifest?channel=one%2Ftwo",
        )
        urls.forEach { assertTrue("each exact request is eligible", gate.admit(it)) }
        assertFalse("duplicates do not consume an extra slot", gate.admit(urls.first()))
        assertFalse("the host cap still applies", gate.admit("https://media.test/another"))
        gate.clear()
        assertTrue("a new page has its own budget", gate.admit(urls.first()))
    }

    @Test fun lowLatencyReloadsLeaveRoomForAnotherChannelWithoutMerging() {
        val gate = StreamSniffGate()
        val reloads = (1..8).map { "https://media.test/manifest?channel=one&_HLS_msn=$it" }
        assertEquals(4, reloads.count(gate::admit))
        assertTrue(gate.admit("https://media.test/manifest?channel=two&_HLS_msn=1"))
        assertTrue(gate.admit("https://media.test/manifest?channel=one&quality=1080&_HLS_msn=1"))
        val c = FoundClassifier.classifyByMime(reloads.first(), "application/vnd.apple.mpegurl")!!
        assertNotEquals(FoundClassifier.item(reloads[0], c, "stream-sniff", "https://page.test/", "")!!.id,
            FoundClassifier.item(reloads[1], c, "stream-sniff", "https://page.test/", "")!!.id)
    }

    @Test fun fairnessDoesNotClaimTheAddressesAreTheSameItem() {
        val gate = StreamSniffGate()
        val urls = (1..5).map { "https://media.test/manifest?channel=one&token=$it" }
        val c = FoundClassifier.classifyByMime(urls.first(), "application/vnd.apple.mpegurl")!!
        val admitted = urls.filter(gate::admit).map { FoundClassifier.item(it, c, "stream-sniff", "https://page.test/", "")!! }
        assertEquals(4, admitted.size)
        assertEquals(urls.take(4), admitted.map { it.url })
        assertEquals(4, admitted.map { it.id }.toSet().size)
    }

    @Test fun trackedHlsRequestsKeepTheirSelectedBytesAndHeaders() {
        val first = "https://media.test/manifest?quality=720&range=0-9&sig=a%2Fb&&"
        val second = "https://media.test/manifest?quality=720&range=1-9&sig=a%2Fb&&"
        val c = FoundClassifier.classifyByMime(first, "application/vnd.apple.mpegurl")!!
        val tracker = FoundTracker()
        val headers = RecentRequestHeaders()
        headers.put(first, "https://frame.test/one", "one")
        headers.put(second, "https://frame.test/two", "two")
        for (url in listOf(first, second)) {
            val seen = headers.get(url)!!
            assertTrue(tracker.add(FoundClassifier.item(url, c, "stream-sniff", "https://page.test/", "", referer = seen.referer, userAgent = seen.userAgent)!!))
        }
        val items = tracker.drain()
        assertEquals(listOf(first, second), items.map { it.url })
        assertEquals(listOf("one", "two"), items.map { it.userAgent })
        assertNotEquals(items[0].id, items[1].id)
        tracker.clear()
        headers.clear()
        assertTrue(tracker.drain().isEmpty())
        assertNull(headers.get(first))
    }
}
