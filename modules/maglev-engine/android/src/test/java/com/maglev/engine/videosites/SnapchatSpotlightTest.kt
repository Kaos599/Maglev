package com.maglev.engine.videosites

import org.junit.Assert.*
import org.junit.Test

class SnapchatSpotlightTest {
    private val page = "https://www.snapchat.com/spotlight/W7_a-b"
    private val creator = "https://www.snapchat.com/@creator/spotlight/W7_a-b"
    private val media = "https://cf-st.sc-cdn.net/d/example.27.IRZXSOY"

    private fun clip(url: String = creator, file: String = media) = """
        <script type="application/ld+json">
        {"@type":"VideoObject","url":"$url","name":"Clip","encodingFormat":"video/mp4",
         "duration":"PT1M4S","contentUrl":"$file","width":540,"height":960}
        </script>
    """

    @Test fun matchesTheRequestedClipAmongOtherStructuredData() {
        val result = SnapchatSpotlight.parse(page, clip(creator + "x", media + "x") + clip())!!
        assertEquals("Clip", result.getString("title"))
        assertEquals(64, result.getInt("duration"))
        val formats = result.getJSONArray("formats")
        assertEquals(1, formats.length())
        assertEquals(media, formats.getJSONObject(0).getString("url"))
        assertEquals(960, formats.getJSONObject(0).getInt("height"))
    }

    @Test fun unavailableOrUnrelatedPagesOfferNothing() {
        for (html in listOf("Expired", "Sign in", clip(creator + "/more"), clip(creator + "x"),
            clip().replace("video/mp4", "image/jpeg"), clip().replace("VideoObject", "ImageObject"),
            clip().replace("{", """{"isAccessibleForFree":false,"""), clip(file = "http://cf-st.sc-cdn.net/d/x"),
            clip(file = "https://cf-st.sc-cdn.net.example.org/x"), clip(file = "https://example.org@cf-st.sc-cdn.net/x"))) {
            assertNull(SnapchatSpotlight.parse(page, html))
        }
    }

    @Test fun redirectsStayOnSnapchatAndKeepTheOriginalId() {
        assertTrue(SnapchatSpotlight.allowed(creator, page))
        assertTrue(SnapchatSpotlight.allowed("https://snapchat.com/t/example", null))
        assertFalse(SnapchatSpotlight.allowed(creator + "x", page))
        assertFalse(SnapchatSpotlight.allowed("https://example.org/spotlight/W7_a-b", null))
        assertFalse(SnapchatSpotlight.allowed("http://snapchat.com/t/example", null))
        assertFalse(SnapchatSpotlight.allowed("https://www.snapchat.com/add/creator", null))
    }

    @Test fun mixedCaseOriginsPreserveCaseSensitiveIdsAndQueries() {
        assertTrue(SnapchatSpotlight.allowed("HtTpS://SnApChat.COM:443/t/AbC", null))
        val link = "hTTps://CF-ST.Sc-CDN.NET/d/AbC?Key=X"
        val html = clip("HTTPS://WWW.Snapchat.COM/spotlight/W7_a-b", link)
        assertEquals(link, SnapchatSpotlight.parse(page, html)!!.getJSONArray("formats").getJSONObject(0).getString("url"))
        assertFalse(SnapchatSpotlight.allowed(page.lowercase(), page))
    }

    @Test fun scriptAttributesMaySurroundTheType() {
        val html = clip().replace("script type=", "script nonce='abc' type = ").replace("json\">", "json\" defer>")
        assertNotNull(SnapchatSpotlight.parse(page, html))
        assertNull(SnapchatSpotlight.parse(page, clip().replace("script type=", "script data-type=")))
    }

    @Test fun onlyTheDefaultHttpsPortIsAcceptedForMedia() {
        val url = media.replace(".net/", ".net:443/")
        assertEquals(url, SnapchatSpotlight.parse(page, clip(file = url))?.getJSONArray("formats")?.getJSONObject(0)?.getString("url"))
        assertNull(SnapchatSpotlight.parse(page, clip(file = url.replace(":443", ":444"))))
    }

    @Test fun onlyCompletePathsAreClipsOrShortShares() {
        assertEquals(page, VideoHosts.snapchatSpotlight("$creator/?share=1"))
        assertTrue(VideoHosts.isSnapchatShort("HTTPS://Snapchat.COM/t/AbC/?x=1"))
        for (suffix in listOf("/more", ".jpg")) {
            assertNull(VideoHosts.snapchatSpotlight(page + suffix))
            assertNull(VideoHosts.snapchatSpotlight(creator + suffix))
            assertFalse(VideoHosts.isSnapchatShort("https://snapchat.com/t/id$suffix"))
        }
    }

    private fun feed(id: String = "W7_a-b", file: String = media) = """
        <script id="__NEXT_DATA__" type="application/json">
        {"props":{"pageProps":{"spotlightFeed":{"spotlightStories":[
          {"story":{"storyId":{"value":"other"}},"metadata":{"videoMetadata":{"contentUrl":"$media-other"}}},
          {"story":{"storyId":{"value":"$id"}},"metadata":{"videoMetadata":{
            "contentUrl":"$file","name":"Exact","durationMs":1250,"width":540,"height":960}}}
        ]}}}}
        </script>
    """

    @Test fun publicFeedMatchesTheEntireStoryIdBeforeSelectingVideo() {
        val result = SnapchatSpotlight.parse(page, feed())!!
        assertEquals("Exact", result.getString("title"))
        assertEquals(1.25, result.getDouble("duration"), 0.001)
        assertEquals(media, result.getJSONArray("formats").getJSONObject(0).getString("url"))
        assertNull(SnapchatSpotlight.parse(page, feed("W7_a")))
        assertNull(SnapchatSpotlight.parse(page, feed(file = "https://example.org/wrong")))
        assertNull(SnapchatSpotlight.parse(page, feed().replace("__NEXT_DATA__", "other")))
    }

    @Test fun invalidRepresentationsDoNotHideAnExactPublicMatch() {
        val invalid = clip(file = "https://example.org/wrong")
        assertEquals("Clip", SnapchatSpotlight.parse(page, invalid + clip())?.getString("title"))
        assertEquals("Exact", SnapchatSpotlight.parse(page, invalid + feed())?.getString("title"))
        assertEquals("Exact", SnapchatSpotlight.parse(page, clip().replace("video/mp4", "video/webm") + feed())?.getString("title"))
    }

    @Test fun feedCannotOverrideExistingClipOrAnAccessRestriction() {
        assertEquals("Clip", SnapchatSpotlight.parse(page, feed() + clip())!!.getString("title"))
        val restricted = clip().replace("VideoObject\"", "VideoObject\",\"isAccessibleForFree\":false")
        assertNull(SnapchatSpotlight.parse(page, restricted + feed()))
        assertNull(SnapchatSpotlight.parse(page, restricted + clip()))
        assertNull(SnapchatSpotlight.parse(page, clip() + restricted))
        assertNull(SnapchatSpotlight.parse(page, feed().replace("\"name\"", "\"isAccessibleForFree\":false,\"name\"")))
    }

    @Test fun feedDuplicatesAndConflictingLayoutsRespectDenials() {
        val valid = feed()
        val denied = valid.replace("\"name\"", "\"isAccessibleForFree\":false,\"name\"")
        fun pair(first: String, second: String) = first.substringBeforeLast("]") + "," +
            second.substringAfter("[").substringBeforeLast("]") + "]" + first.substringAfterLast("]")
        assertNull(SnapchatSpotlight.parse(page, clip() + denied))
        assertNull(SnapchatSpotlight.parse(page, pair(valid, denied)))
        assertNull(SnapchatSpotlight.parse(page, pair(denied, valid)))
        assertNull(SnapchatSpotlight.parse(page, valid + denied))
        assertEquals("Exact", SnapchatSpotlight.parse(page, pair(feed(file = "https://example.org/wrong"), valid))?.getString("title"))
        assertEquals("Clip", SnapchatSpotlight.parse(page, clip() + denied.replace("W7_a-b", "other"))?.getString("title"))
    }
}
