package com.maglev.engine.browser

import com.maglev.engine.browser.filters.RequestType
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RequestTypeTest {
    private val hidden = "https://metrics.shop.example/abc"

    private fun isFetch(url: String, headers: Map<String, String>) =
        RequestType.isFetch(RequestType.candidates(false, headers, url), headers)

    // A script, a beacon and a fetch() of a hidden tracker all look like this. Judged as first-party, every
    // `$third-party` rule for the tracker behind the name would stop matching.
    @Test fun aRequestThatCouldBeAnythingIsNotTakenForAFetch() {
        assertFalse(isFetch(hidden, mapOf("Accept" to "*/*")))
        assertFalse(isFetch(hidden, emptyMap()))
        assertFalse(RequestType.isFetch(RequestType.candidates(false, null, hidden), null))
        assertFalse(isFetch("https://metrics.shop.example/t.js", mapOf("Accept" to "*/*")))
        assertFalse(isFetch("https://metrics.shop.example/p.gif", mapOf("Accept" to "image/avif,image/webp,*/*")))
    }

    @Test fun anXhrThatSaysSoIsAFetch() {
        assertTrue(isFetch(hidden, mapOf("X-Requested-With" to "XMLHttpRequest")))
        assertTrue(isFetch(hidden, mapOf("Accept" to "application/json, text/plain, */*")))
        assertTrue(isFetch(hidden, mapOf("accept" to "*/*", "Sec-Fetch-Dest" to "empty")))
    }

    // A site that swaps parts of its page asks for HTML with fetch(). Frames ask for HTML too, and are no fetch.
    @Test fun aFetchThatAsksForHtmlIsAFetchAndAFrameIsNot() {
        assertTrue(isFetch("https://www.shop.example/part", mapOf("Accept" to "text/html")))
        assertFalse(isFetch("https://www.shop.example/part", mapOf("Accept" to "text/html,application/xhtml+xml,*/*;q=0.8")))
        assertFalse(isFetch("https://www.shop.example/part", mapOf("Accept" to "text/html", "Upgrade-Insecure-Requests" to "1")))
        assertFalse(isFetch("https://www.shop.example/part", mapOf("Accept" to "text/html", "Sec-Fetch-Dest" to "object")))
    }

    @Test fun aPlayersRequestIsNotAFetch() {
        assertFalse(isFetch("https://cdn.shop.example/v.mp4", mapOf("Accept" to "*/*")))
        assertFalse(isFetch("https://cdn.shop.example/stream", mapOf("Accept" to "*/*", "Range" to "bytes=0-")))
    }
}
