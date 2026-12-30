package com.maglev.engine.videosites

import java.io.File
import java.util.concurrent.Executors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class VideoReadCacheTest {
    @get:Rule val folder = TemporaryFolder()
    private val cache = VideoReadCache(8)
    private fun file(name: String) = File(folder.root, name)

    @Test fun countsUtf8BytesAndEvictsOnlyTheOldest() {
        cache.write(file("old"), "1234")
        assertTrue(file("old").setLastModified(System.currentTimeMillis() - 60_000))
        cache.write(file("new"), "éé")
        assertEquals(4L, file("old").length())
        cache.write(file("next"), "abcd")
        assertFalse(file("old").exists())
        assertEquals("éé", file("new").readText())
        assertEquals("abcd", file("next").readText())
    }

    @Test fun replacingOrSkippingAnOversizedReadDoesNotFlushOtherEntries() {
        cache.write(file("other"), "1234")
        cache.write(file("same"), "abcd")
        cache.write(file("same"), "efgh")
        assertEquals("efgh", file("same").readText())
        cache.write(file("same"), "é".repeat(5))
        assertFalse(file("same").exists())
        assertEquals("1234", file("other").readText())
    }

    @Test fun firstLookupTrimsOldVersionsAndInterruptedWrites() {
        val now = System.currentTimeMillis()
        file("lost.json.tmp").writeText("x")
        file("expired").writeText("x")
        assertTrue(file("expired").setLastModified(now - 31 * 60_000))
        file("older").writeText("abcd")
        assertTrue(file("older").setLastModified(now - 60_000))
        file("latest").writeText("12345678")
        cache.sweep(folder.root, now)
        assertEquals(listOf("latest"), folder.root.list()!!.toList())
    }

    @Test fun repeatedLookupsStillRemoveExpiredEntriesWithoutAnotherWrite() {
        cache.write(file("cached"), "data")
        val written = file("cached").lastModified()
        cache.sweep(folder.root, written + 29 * 60_000)
        assertTrue(file("cached").exists())
        cache.sweep(folder.root, written + 31 * 60_000)
        assertFalse(file("cached").exists())
    }

    @Test fun concurrentWritersLeaveOnlyCompleteEntriesWithinBudget() {
        val pool = Executors.newFixedThreadPool(4)
        try {
            val jobs = List(64) { i -> pool.submit { cache.write(file("item$i"), "data") } }
            jobs.forEach { it.get() }
            val entries = folder.root.listFiles()!!
            assertEquals(2, entries.size)
            assertTrue(entries.all { !it.name.endsWith(".tmp") && it.readText() == "data" })
        } finally {
            pool.shutdownNow()
        }
    }
}
