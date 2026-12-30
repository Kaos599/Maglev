package com.maglev.engine.videosites

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VideoJobReadTest {
    private fun waiting() = JSONObject().put("state", "waiting").put("proc", "current")

    @Test fun publicDirectShareCanReuseARead() {
        val job = waiting()
        beginVideoRead(job, "current")
        assertEquals("reading", job.getString("state"))
        assertFalse(job.optBoolean("fresh"))
    }

    @Test fun privateRetriedAndRestoredJobsBypassCache() {
        for (job in listOf(waiting().put("noSession", true), waiting().put("fresh", true), waiting().put("proc", "old"))) {
            beginVideoRead(job, "current")
            assertTrue(job.getBoolean("fresh"))
        }
    }

    @Test fun cacheHitKeepsOriginalExpiryAndRequiresTheSameUrl() {
        val at = 1000L
        val expiry = at + VideoSites.FRESH_MS
        val url = "https://example.com/video"
        val entry = JSONObject().put("url", url).put("readAt", at).put("json", "{}")
        val hit = VideoSites.CachedRead.from(entry, url, expiry - 1)
        assertEquals(at, hit?.at)
        assertEquals("{}", hit?.json)
        assertNull(VideoSites.CachedRead.from(entry, url, expiry))
        assertNull(VideoSites.CachedRead.from(entry, url, at - 1))
        assertNull(VideoSites.CachedRead.from(entry, "$url/other", at))
        assertNull(VideoSites.CachedRead.from(entry.put("json", ""), url, at))
    }
}
