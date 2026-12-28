package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StreamLinkRefreshTest {
    @Test fun exactSignedRequestIsReturnedWithoutReorderingOrDroppingParameters() {
        val url = "https://cdn.test/manifest?quality=720&range=0-9&sig=a%2Fb+z&&"
        assertEquals(url, StreamLinkRefresh.findFresh(url, "<a href=\"$url\">play</a>"))
        assertNull(StreamLinkRefresh.findFresh(url, "<a href=\"${url.replace("quality=720", "quality=1080")}\">play</a>"))
        assertNull(StreamLinkRefresh.findFresh(url, "<a href=\"${url.replace("range=0-9&", "")}\">play</a>"))
    }

    @Test fun punctuationInTheQueryIsPartOfIdentity() {
        val selected = "https://cdn.test/manifest?channel=one&signature=abc"
        for (suffix in listOf(".", ",", ";")) {
            assertNull("a different token cannot refresh the selected stream", StreamLinkRefresh.findFresh(selected, "<a href=\"$selected$suffix\">play</a>"))
            val exact = selected + suffix
            assertEquals(exact, StreamLinkRefresh.findFresh(exact, "<a href=\"$exact\">play</a>"))
        }
    }

    @Test fun rotatedAndReorderedQueriesCannotRefreshWithoutIdentityEvidence() {
        val selected = "https://cdn.test/manifest?channel=one&signature=old&quality=720"
        for (other in listOf(selected.replace("old", "new"), selected.replace("channel=one", "channel=two"),
            "https://cdn.test/manifest?quality=720&channel=one&signature=old")) {
            assertNull(StreamLinkRefresh.findFresh(selected, "<a href=\"$other\">play</a>"))
        }
    }

    @Test fun matchingFragmentDoesNotChangeTheSelectedAddress() {
        val selected = "https://cdn.test/manifest?sig=a%2Fb#selected"
        assertEquals(selected, StreamLinkRefresh.findFresh(selected, "<a href=\"https://cdn.test/manifest?sig=a%2Fb#other\">play</a>"))
    }
}
