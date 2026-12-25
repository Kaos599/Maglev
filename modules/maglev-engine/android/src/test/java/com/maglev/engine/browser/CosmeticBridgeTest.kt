package com.maglev.engine.browser

import com.maglev.engine.browser.filters.BridgePage
import com.maglev.engine.browser.filters.CosmeticBridge
import com.maglev.engine.browser.filters.CosmeticCache
import com.maglev.engine.browser.filters.HostBudget
import com.maglev.engine.browser.filters.LookupBucket
import com.maglev.engine.browser.filters.ReplyCaches
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CosmeticBridgeTest {
    @Test fun bucketsAreIsolatedPerSurface() {
        var now = 1_000L
        val budget = HostBudget(maxHosts = 4, maxCalls = 2, windowMs = 10_000L, clock = { now })

        // Exhausting FRAME for a host must not starve URL or NETWORK for the same host.
        assertTrue(budget.take(LookupBucket.FRAME, "tracker.example"))
        assertTrue(budget.take(LookupBucket.FRAME, "tracker.example"))
        assertFalse(budget.take(LookupBucket.FRAME, "tracker.example"))

        assertTrue(budget.take(LookupBucket.URL, "tracker.example"))
        assertTrue(budget.take(LookupBucket.URL, "tracker.example"))
        assertFalse(budget.take(LookupBucket.URL, "tracker.example"))

        assertTrue(budget.take(LookupBucket.NETWORK, "tracker.example"))
        assertTrue(budget.take(LookupBucket.NETWORK, "tracker.example"))
        assertFalse(budget.take(LookupBucket.NETWORK, "tracker.example"))

        // Advancing past the window resets all buckets independently.
        now += 10_001L
        assertTrue(budget.take(LookupBucket.FRAME, "tracker.example"))
        assertTrue(budget.take(LookupBucket.URL, "tracker.example"))
        assertTrue(budget.take(LookupBucket.NETWORK, "tracker.example"))
    }

    @Test fun hostEvictionIsScopedToItsBucket() {
        val budget = HostBudget(maxHosts = 2, maxCalls = 1, windowMs = 10_000L, clock = { 1_000L })

        assertTrue(budget.take(LookupBucket.URL, "alpha.example"))
        // Exhausting distinct hosts in FRAME must not evict alpha.example from URL.
        assertTrue(budget.take(LookupBucket.FRAME, "h1.example"))
        assertTrue(budget.take(LookupBucket.FRAME, "h2.example"))
        assertTrue(budget.take(LookupBucket.FRAME, "h3.example"))

        assertFalse(budget.take(LookupBucket.URL, "alpha.example"))
    }

    // Any page can spend the allowance itself. If that opened the home network to it, a page on the web could look for
    // open ports on the phone and the router, which the lists block.
    @Test fun aSpentAllowanceNeverOpensTheHomeNetworkToAPageOnTheWeb() {
        val web = "shop.example"
        for (host in listOf("127.0.0.1", "localhost", "::1", "[::1]", "0.0.0.0", "192.168.1.5", "device.local", "nas.lan", "router")) {
            assertTrue(host, CosmeticBridge.spentFallback(web, host, whenSpent = true))
        }
        assertTrue(CosmeticBridge.spentFallback(web, "metrics.example", whenSpent = true))
        assertTrue(CosmeticBridge.spentFallback(web, "", whenSpent = true))
    }

    // A device's own page keeps its sockets to itself and its neighbours, however many it opens.
    @Test fun aSpentAllowanceLeavesAHomeNetworkPageItsOwnNetwork() {
        assertFalse(CosmeticBridge.spentFallback("192.168.1.5", "192.168.1.5", whenSpent = true))
        assertFalse(CosmeticBridge.spentFallback("localhost", "127.0.0.1", whenSpent = true))
        assertTrue(CosmeticBridge.spentFallback("192.168.1.5", "metrics.example", whenSpent = true))
    }

    @Test fun aFrameIsLeftAloneWhenTheAllowanceIsSpent() {
        assertFalse(CosmeticBridge.spentFallback("shop.example", "ads.example", whenSpent = false))
        assertFalse(CosmeticBridge.spentFallback("shop.example", "127.0.0.1", whenSpent = false))
    }

    // The page can change while a question is answered. Read twice, it could take one page's host and the next one's switch.
    @Test fun aQuestionReadsThePageOnce() {
        var reads = 0
        val bridge = CosmeticBridge(page = {
            reads++
            BridgePage("shop.example", "https", privatePage = false) { false }
        })
        assertEquals(CosmeticBridge.EMPTY, bridge.hiddenIds("[]", "[]", "[]"))
        assertEquals(1, reads)
    }

    private val address = "https://clinic.example/results"

    // A cached answer comes back faster than a fresh one, and any page may ask for any address: a page that shares a cache
    // with other tabs can time what was opened in them.
    @Test fun aPageNeverFindsWhatAPrivatePageAskedFor() {
        val caches = ReplyCaches()
        caches.of(privatePage = true).put(1L, address, "{}")
        assertNull(caches.of(privatePage = false).get(1L, address))
        assertEquals("{}", caches.of(privatePage = true).get(1L, address))
    }

    @Test fun aPrivatePageNeverFindsWhatANormalPageAskedFor() {
        val caches = ReplyCaches()
        caches.of(privatePage = false).put(1L, address, "{}")
        assertNull(caches.of(privatePage = true).get(1L, address))
    }

    @Test fun aTabNeverFindsWhatAnotherTabAskedFor() {
        ReplyCaches().of(privatePage = false).put(1L, address, "{}")
        assertNull(ReplyCaches().of(privatePage = false).get(1L, address))
    }

    @Test fun privateAnswersGoWithTheirPageAndALateOneDoesNotComeBack() {
        val caches = ReplyCaches()
        val asked = caches.of(privatePage = true)
        asked.put(1L, address, "{}")
        caches.of(privatePage = false).put(1L, "https://news.example/", "{}")
        caches.dropPrivate()
        // A question that was under way when the page went still holds the old cache.
        asked.put(1L, address, "{}")
        assertNull(caches.of(privatePage = true).get(1L, address))
        assertNull(caches.of(privatePage = false).get(1L, address))
        assertEquals("{}", caches.of(privatePage = false).get(1L, "https://news.example/"))
    }

    @Test fun cacheSeparatesSerialsAndIgnoresStaleWrites() {
        val cache = CosmeticCache(maxSize = 4, maxChars = 100L)
        cache.put(1L, "https://site.example/", """{"css":[".a"]}""")
        assertEquals("""{"css":[".a"]}""", cache.get(1L, "https://site.example/"))

        // Moving to serial 2 clears serial 1 entries and drops late writes for serial 1.
        assertNull(cache.get(2L, "https://site.example/"))
        assertEquals(0, cache.size())
        cache.put(1L, "https://stale.example/", """{"css":[".old"]}""")
        assertEquals(0, cache.size())
        assertNull(cache.get(1L, "https://stale.example/"))

        cache.put(2L, "https://site.example/", """{"css":[".b"]}""")
        assertEquals("""{"css":[".b"]}""", cache.get(2L, "https://site.example/"))
    }

    @Test fun cacheEnforcesSizeAndCharBoundsLru() {
        val cache = CosmeticCache(maxSize = 3, maxChars = 12L)
        cache.put(1L, "a", "12345")
        cache.put(1L, "b", "67890")
        assertEquals("12345", cache.get(1L, "a")) // a becomes MRU, b is LRU
        cache.put(1L, "c", "abcde") // total 15 > 12 -> evicts b
        assertEquals("12345", cache.get(1L, "a"))
        assertNull(cache.get(1L, "b"))
        assertEquals("abcde", cache.get(1L, "c"))
        assertEquals(10L, cache.chars())

        // Replies larger than maxChars are not stored and do not evict existing entries.
        cache.put(1L, "huge", "0123456789abcdef")
        assertNull(cache.get(1L, "huge"))
        assertEquals("12345", cache.get(1L, "a"))
    }
}
