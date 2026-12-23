package com.maglev.engine.videosites

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SnapchatTest {
    private val short = "https://snapchat.com/t/Abc"
    private val page = "https://www.snapchat.com/spotlight/W7_a-b"
    private val creator = "https://www.snapchat.com/@creator/spotlight/W7_a-b"

    private fun answer() = JSONObject().put("id", "W7_a-b").put("extractor_key", "SnapchatSpotlight").put("webpage_url", page)

    @Test fun onlyVerifiedSpotlightResultsCanReplaceTheSharedPage() {
        for (original in listOf(short, "https://www.snapchat.com:443/t/Abc?share=1", page, "$creator/?share=1")) {
            assertEquals(page, SnapchatSpotlight.verifiedPage(original, answer()))
        }
        for (original in listOf(
            "https://other.test/t/Abc", "https://snapchat.com@other.test/t/Abc", "https://user@snapchat.com/t/Abc",
            "http://snapchat.com/t/Abc", "https://snapchat.com:444/t/Abc", "https://story.snapchat.com/t/Abc",
            "https://snapchat.com/add/user", "https://snapchat.com/t/é", "$short/more", page.lowercase(), "${creator}x",
        )) assertNull(original, SnapchatSpotlight.verifiedPage(original, answer()))
        for (bad in listOf(creator, page.lowercase(), "$page/", "$page?x", "$page#x", page.replace("www.", ""), page.replace("https:", "http:"))) {
            assertNull(bad, SnapchatSpotlight.verifiedPage(short, answer().put("webpage_url", bad)))
        }
        for (id in listOf("", "a/b", "a%2Fb", "a.b", "a b", "é")) {
            val result = answer().put("id", id).put("webpage_url", "https://www.snapchat.com/spotlight/$id")
            assertNull(id, SnapchatSpotlight.verifiedPage(short, result))
        }
        assertNull(SnapchatSpotlight.verifiedPage(short, answer().put("extractor_key", "Generic")))
        assertNull(SnapchatSpotlight.verifiedPage(short, answer().put("id", 123).put("webpage_url", "https://www.snapchat.com/spotlight/123")))
        assertNull(SnapchatSpotlight.verifiedPage(short, JSONObject()))
    }

    private fun matches(saved: String?, original: String = short, read: Any? = true): Boolean {
        val verified = requireNotNull(SnapchatSpotlight.verifiedPage(original, answer()))
        val row = mapOf("page_url" to saved, "from_read" to read)
        return SnapchatSpotlight.matches(row, original, verified)
    }

    @Test fun verifiedPageMatchesOnlyTheSameClipAndItsOriginalShortToken() {
        for (saved in listOf(page, short, creator, "$creator/?share=1", "https://snapchat.com/spotlight/W7_a-b")) {
            assertEquals(saved, true, matches(saved))
        }
        for (saved in listOf(null, short.lowercase(), "$short?x", page.lowercase(), "${creator}x", "https://other.test/spotlight/W7_a-b")) {
            assertEquals(saved, false, matches(saved))
        }
        assertEquals(false, matches(short, page))
        assertEquals(false, matches("https://snapchat.com/t/W7_a-b", creator))
    }

    @Test fun olderShortPagesAllowOnlyTheSameTokenAndTrackingVariations() {
        val alias = "https://www.snapchat.com:443/t/Abc/?utm_source=share&si=123"
        assertEquals(true, matches(alias))
        assertEquals(true, matches("https://www.snapchat.com:443/t/Abc/?ref=1"))
        assertEquals(true, matches(short, alias))
        for (saved in listOf("$short//", "$short/extra", "$short?item=other", "$short?si=x&item=other",
            "https://snapchat.com:444/t/Abc", "https://user@snapchat.com/t/Abc", "http://snapchat.com/t/Abc")) {
            assertEquals(saved, false, matches(saved))
        }
    }

    @Test fun aBrowserAssetDoesNotBlockAClipFromTheSamePage() {
        for (saved in listOf(page, creator, short)) {
            for (read in listOf(false, null, "true")) assertEquals(false, matches(saved, read = read))
        }
    }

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
        val html = """
            <script type="application/ld+json">{"@type":"BreadcrumbList"}</script>
            <script type="application/ld+json">{"@type":"SocialMediaPosting","headline":"Another title"}</script>
            <script type="application/ld+json">{"@type":"VideoObject",
              "url":"https://www.snapchat.com/@creator/spotlight/W7_a-b","name":"A clip",
              "duration":"PT7S","width":540,"height":960,"encodingFormat":"video/mp4",
              "contentUrl":"https://bolt-gcdn.sc-cdn.net/y/example.27.IRZXSOY?one=a%2Bb\u0026two=2"}</script>
        """
        val result = SnapchatSpotlight.parse(page, html)!!
        assertEquals(page, SnapchatSpotlight.verifiedPage(short, result))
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
