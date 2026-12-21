package com.maglev.engine.videosites

import org.junit.Assert.assertEquals
import org.junit.Test

class SnapchatTest {
    @Test fun checksCancellationBetweenChunks() {
        val input = ByteArray(32_768).inputStream()
        var checks = 0
        try {
            SnapchatSpotlight.readHtml(input) {
                if (++checks == 2) throw java.util.concurrent.CancellationException()
            }
            org.junit.Assert.fail("Read past cancellation")
        } catch (_: java.util.concurrent.CancellationException) {
            org.junit.Assert.assertTrue(input.available() > 0)
        }
    }

    @Test(expected = java.io.IOException::class)
    fun rejectsAnOversizedPage() {
        SnapchatSpotlight.readHtml(ByteArray(2_097_153).inputStream()) {}
    }

    @Test fun readsUtf8Metadata() {
        assertEquals("A clip 🎉", SnapchatSpotlight.readHtml("A clip 🎉".byteInputStream()) {})
    }

    @Test fun acceptsTheDefaultHttpsPortOnShortLinkRedirects() {
        assertEquals(true, SnapchatSpotlight.allowed("https://www.snapchat.com:443/t/example", null))
        assertEquals(false, SnapchatSpotlight.allowed("https://www.snapchat.com:444/t/example", null))
        assertEquals(false, SnapchatSpotlight.allowed("https://other.example@www.snapchat.com:443/t/example", null))
    }

    @Test fun preservesTheCompleteBoltMediaLinkAcrossUnrelatedPageMetadata() {
        val page = "https://www.snapchat.com/spotlight/W7_a-b"
        val html = """
            <script type="application/ld+json">{"@type":"BreadcrumbList"}</script>
            <script type="application/ld+json">{"@type":"SocialMediaPosting","headline":"Another title"}</script>
            <script type="application/ld+json">{"@type":"VideoObject",
              "url":"https://www.snapchat.com/@creator/spotlight/W7_a-b","name":"A clip",
              "duration":"PT7S","width":540,"height":960,"encodingFormat":"video/mp4",
              "contentUrl":"https://bolt-gcdn.sc-cdn.net/y/example.27.IRZXSOY?one=a%2Bb\u0026two=2"}</script>
        """
        val result = SnapchatSpotlight.parse(page, html)!!
        assertEquals("A clip", result.getString("title"))
        assertEquals(7, result.getInt("duration"))
        val format = result.getJSONArray("formats").getJSONObject(0)
        assertEquals("https://bolt-gcdn.sc-cdn.net/y/example.27.IRZXSOY?one=a%2Bb&two=2", format.getString("url"))
        assertEquals("https", format.getString("protocol"))
        assertEquals("mp4", format.getString("ext"))
    }

    @Test(timeout = 3000)
    fun aStalledLookupCannotHoldTheCallerAfterStopOrTimeout() {
        for (reason in listOf(java.util.concurrent.CancellationException(), java.net.SocketTimeoutException())) {
            val started = java.util.concurrent.CountDownLatch(1)
            val release = java.util.concurrent.CountDownLatch(1)
            try {
                SnapchatSpotlight.bounded({ if (started.count == 0L) throw reason }) {
                    started.countDown()
                    release.await(5, java.util.concurrent.TimeUnit.SECONDS)
                }
                org.junit.Assert.fail("Waited for a stalled lookup")
            } catch (e: Exception) {
                org.junit.Assert.assertSame(reason, e)
            } finally {
                release.countDown()
            }
        }
    }
}
