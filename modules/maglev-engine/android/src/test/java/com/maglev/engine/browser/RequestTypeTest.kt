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

    private fun mayBeScript(url: String, headers: Map<String, String>?, method: String = "GET") =
        RequestType.mayBeScript(RequestType.candidates(false, headers, url), headers, method)

    @Test fun aBlockedRequestThatMayBeAScriptCanGetAScriptsStandIn() {
        assertTrue(mayBeScript("https://ads.example/loader", mapOf("Accept" to "*/*")))
        assertTrue(mayBeScript("https://ads.example/loader", null))
        // WebView's own X-Requested-With names the app, not an XHR.
        assertTrue(mayBeScript("https://ads.example/loader", mapOf("Accept" to "*/*", "X-Requested-With" to "com.maglev")))
    }

    // A player or a JSON call that gets JavaScript with a 200 takes it for an answer; the failure is what it can handle.
    @Test fun aRequestThatIsSurelyNoScriptGetsNoStandIn() {
        val star = mapOf("Accept" to "*/*")
        assertFalse(mayBeScript("https://ads.example/v.mp4", star))
        assertFalse(mayBeScript("https://ads.example/stream", star + ("Range" to "bytes=0-")))
        assertFalse(mayBeScript("https://ads.example/api", star + ("X-Requested-With" to "XMLHttpRequest")))
        assertFalse(mayBeScript("https://ads.example/api", mapOf("Accept" to "application/json")))
        assertFalse(mayBeScript("https://ads.example/part", mapOf("Accept" to "text/html")))
        assertFalse(mayBeScript("https://ads.example/api", star + ("Sec-Fetch-Dest" to "empty")))
        assertFalse(mayBeScript("https://ads.example/api", star + ("Sec-Fetch-Mode" to "cors")))
        assertFalse(mayBeScript("https://ads.example/app.webmanifest", star + ("Sec-Fetch-Dest" to "manifest")))
        // A beacon is a POST with no telling header.
        assertFalse(mayBeScript("https://ads.example/collect", star, method = "POST"))
    }

    // Its own type already finds the stand-in, so it is not looked up twice.
    @Test fun aSureScriptNeedsNoSecondLook() {
        assertFalse(mayBeScript("https://ads.example/ads.js", mapOf("Accept" to "*/*")))
    }

    @Test fun aPlayersRequestIsNotAFetch() {
        assertFalse(isFetch("https://cdn.shop.example/v.mp4", mapOf("Accept" to "*/*")))
        assertFalse(isFetch("https://cdn.shop.example/stream", mapOf("Accept" to "*/*", "Range" to "bytes=0-")))
    }
}
