package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class ManifestAdmissionsTest {
    @Test fun directAndSniffShareOneChargeInEitherOrder() {
        for (sources in listOf(listOf("network", "stream-sniff"), listOf("stream-sniff", "network"))) {
            val admissions = ManifestAdmissions()
            val tracker = FoundTracker()
            val first = "https://media.invalid/manifest.m3u8?channel=one&sig=a%2Fb"
            val type = FoundClassifier.classifyByMime(first, "application/vnd.apple.mpegurl")!!
            for (source in sources) {
                assertTrue(admissions.admit(first))
                tracker.add(FoundClassifier.item(first, type, source, "https://page.invalid/", "", userAgent = source)!!)
            }
            assertEquals(1, tracker.size())
            assertEquals(setOf("network", "stream-sniff"), tracker.drain().single().userAgents.toSet())
            for (n in 2..8) assertTrue(admissions.admit("https://media.invalid/manifest.m3u8?channel=$n"))
            assertFalse(admissions.admit("https://media.invalid/manifest.m3u8?channel=9"))
            assertTrue("a previously admitted request can still add metadata", admissions.admit(first))
        }
    }

    @Test fun groupAndPageLimitsSurviveDuplicatesAndResetOnNavigation() {
        val admissions = ManifestAdmissions()
        for (n in 1..4) {
            val u = "https://media.invalid/manifest?channel=one&token=$n"
            assertTrue(admissions.admit(u))
            assertTrue(admissions.admit(u))
        }
        assertFalse(admissions.admit("https://media.invalid/manifest?channel=one&token=5"))
        assertTrue(admissions.admit("https://media.invalid/manifest?channel=two&token=5"))
        admissions.clear()
        for (n in 1..100) assertTrue(admissions.admit("https://h$n.invalid/manifest"))
        assertFalse(admissions.admit("https://h101.invalid/manifest"))
        assertTrue(admissions.admit("https://h1.invalid/manifest"))
        admissions.clear()
        assertTrue(admissions.admit("https://h101.invalid/manifest"))
    }

    @Test fun requestBytesStayDistinctButFragmentsDoNotSpendAgain() {
        val admissions = ManifestAdmissions()
        val first = "https://media.invalid/master.m3u8?sig=a%2Fb&&"
        assertTrue(admissions.admit(first))
        assertTrue(admissions.admit(first + "#player"))
        assertTrue(admissions.admit("https://media.invalid/master.m3u8?sig=a%2fb&&"))
        assertTrue(admissions.admit("https://media.invalid/master.m3u8?sig=a%2Fb&"))
        for (n in 4..8) assertTrue(admissions.admit("https://media.invalid/master.m3u8?channel=$n"))
        assertFalse(admissions.admit("https://media.invalid/master.m3u8?channel=9"))
        assertTrue(admissions.admit(first))
    }

    @Test fun concurrentObservationsChargeTheSameRequestOnce() {
        val admissions = ManifestAdmissions()
        val pool = Executors.newFixedThreadPool(8)
        val start = CountDownLatch(1)
        try {
            val results = (1..40).map {
                pool.submit<Boolean> { start.await(); admissions.admit("https://media.invalid/master.m3u8?sig=one") }
            }
            start.countDown()
            assertTrue(results.all { it.get(5, TimeUnit.SECONDS) })
            for (n in 2..8) assertTrue(admissions.admit("https://media.invalid/master.m3u8?channel=$n"))
            assertFalse(admissions.admit("https://media.invalid/master.m3u8?channel=9"))
        } finally {
            pool.shutdownNow()
        }
    }
}
