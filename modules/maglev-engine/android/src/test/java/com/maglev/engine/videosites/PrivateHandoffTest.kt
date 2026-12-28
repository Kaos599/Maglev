package com.maglev.engine.videosites

import com.maglev.engine.videosites.signin.SignInGrants
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PrivateHandoffTest {
    @Test fun privateHandoffBetweenEligibilityAndPublicationDropsTheWrite() {
        for (alreadyStaged in listOf(false, true)) {
            val cache = VideoSites.HandoffCache(false)
            val checked = CountDownLatch(1)
            val resume = CountDownLatch(1)
            val writer = FutureTask {
                var writes = 0
                if (!cache.memoryOnly) {
                    if (alreadyStaged) cache.stage { writes++ }
                    checked.countDown()
                    check(resume.await(5, TimeUnit.SECONDS))
                    if (!alreadyStaged) cache.stage { writes++ }
                    cache.release(last = true)?.invoke()
                }
                writes
            }
            Thread(writer).start()
            try {
                assertTrue(checked.await(5, TimeUnit.SECONDS))
                cache.makePrivate()
            } finally {
                resume.countDown()
            }
            assertEquals(0, writer.get(5, TimeUnit.SECONDS))
        }
    }

    @Test fun onlyTheLastNormalHolderPublishesOnce() {
        val cache = VideoSites.HandoffCache(false)
        var writes = 0
        cache.stage { writes++ }
        assertNull(cache.release(last = false))
        cache.release(last = true)?.invoke()
        assertNull(cache.release(last = true))
        assertEquals(1, writes)
    }

    @Test fun freshCardAnswersRespectTheTap() {
        val signed = JSONObject().put(VideoSites.READ_WITH_ACCOUNT, true).toString()
        assertTrue(VideoJobs.canUseAnswer(true, true, signed))
        assertFalse(VideoJobs.canUseAnswer(true, false, signed))
        assertFalse(VideoJobs.canUseAnswer(true, true, "{}"))
        assertFalse(VideoJobs.canUseAnswer(true, false, "{"))
        assertTrue(VideoJobs.canUseAnswer(true, false, "{}"))
        assertTrue(VideoJobs.canUseAnswer(false, true, signed))
    }

    @Test fun onlyTheMarkedHolderCanTransferExplicitConsent() {
        assertTrue(VideoSites.eligiblePrivateHandoff("off", false, true))
        assertTrue(VideoSites.eligiblePrivateHandoff("on", true, true))
        assertFalse(VideoSites.eligiblePrivateHandoff("on", false, true))
        assertFalse(VideoSites.eligiblePrivateHandoff("on", true, false))
        assertFalse(VideoSites.eligiblePrivateHandoff("auto", true, true))
        val automatic = VideoSites.SignInUse(true, "a.test", "browser", false)
        assertFalse(automatic.toMap().containsKey("explicit"))
        assertEquals(true, automatic.copy(explicit = true).toMap()["explicit"])
    }

    @Test fun onlyTheCurrentExplicitMarkerCanReuseAnAccount() {
        val signed = JSONObject().put(VideoSites.READ_WITH_ACCOUNT, true).toString()
        val j = JSONObject().put("noSession", true).put("answer", signed).put("explicitAccount", true)
        assertEquals("off", VideoJobs.readMode(j))
        j.put("postGeneration", SignInGrants.postGeneration())
        assertFalse(VideoJobs.discardAccountAnswer(j))
        assertEquals("on", VideoJobs.readMode(j))
        val stale = JSONObject(j.toString()).put("postGeneration", "expired")
        assertEquals("off", VideoJobs.readMode(stale))
        assertTrue(VideoJobs.discardAccountAnswer(stale))
        j.remove("explicitAccount")
        j.put("account", true)
        assertEquals("off", VideoJobs.readMode(j))
        assertTrue(VideoJobs.discardAccountAnswer(j))
        assertEquals("auto", VideoJobs.readMode(JSONObject()))
    }

    @Test fun restoredAccountAnswersLoseTheGrantAndNeedANewRead() {
        for (marker in listOf(true, false)) {
            val j = JSONObject().put("noSession", true).put("account", !marker).put("readAt", 10)
                .put("answer", JSONObject().put(VideoSites.READ_WITH_ACCOUNT, marker).toString())
            assertTrue(VideoJobs.discardAccountAnswer(j))
            assertFalse(j.has("answer") || j.has("readAt") || j.has("account"))
            assertFalse(VideoJobs.discardAccountAnswer(j))
        }
        for (hidden in listOf(true, false)) {
            val job = JSONObject().put("noSession", hidden).put("account", !hidden).put("answer", "{}")
            assertFalse(VideoJobs.discardAccountAnswer(job))
            assertTrue(job.has("answer"))
        }
    }

    @Test fun onlyBrowserRecoveryChanges() {
        assertEquals("open_browser", VideoJobs.actionOf("SITE_NO_VIDEO", false))
        assertEquals("open", VideoJobs.actionOf("SITE_NO_VIDEO", true))
        assertEquals("try_again", VideoJobs.actionOf("NETWORK", true))
        assertEquals("storage", VideoJobs.actionOf("FILE_TOO_LARGE", true))
    }

    @Test fun lyricsFollowTheDownloadEvenWithStatsOff() {
        assertTrue(LyricsStaging.privateDownload(mapOf("stats" to mapOf("no_site" to true))))
        assertTrue(LyricsStaging.privateDownload(mapOf("private_tab" to true)))
        assertFalse(LyricsStaging.privateDownload(mapOf("stats" to mapOf("via" to "video"))))
        assertFalse(LyricsStaging.privateDownload(mapOf("lyrics_private" to true)))
    }
}
