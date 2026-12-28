package com.maglev.engine.browser

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PageScanIdentityTest {
    private val page = "https://page.invalid/watch"
    private val main = "https://media.invalid/main.m3u8?sig=a%2Fb&range=0-9&&"
    private val a = "https://media.invalid/child.m3u8?channel=one&_HLS_msn=1&sig=a%2Fb&&"
    private val b = "https://media.invalid/child.m3u8?channel=one&_HLS_msn=2&sig=a%2Fb&&"

    @Test fun reportAndPlaylistNamesKeepTheRequestBytesAndDocumentOwner() {
        val report = JSONObject().put("n", "doc").put("documentUrl", page)
            .put("items", JSONArray().put(JSONObject().put("u", a).put("t", "video"))).toString()
        val scan = PageScan.parse(report, "doc", page)!!
        assertEquals(a, PageScan.toItem(scan.entries.single(), page, "")!!.url)
        assertNull(PageScan.parse(report, "other", page))
        val message = JSONObject().put("n", "doc").put("t", "l").put("u", main)
            .put("l", JSONArray().put(a).put(b)).toString()
        val names = StreamSniff.parse(message, "doc")!!
        assertEquals(main, names.url)
        assertEquals(setOf(a, b), names.names)
        assertNull(StreamSniff.parse(message, "other"))
        val hls = FoundClassifier.classifyByMime(main, "application/vnd.apple.mpegurl")!!
        val tracker = FoundTracker()
        val root = FoundClassifier.item(main, hls, "network", page, "")!!
        val first = FoundClassifier.item(a, hls, "network", page, "")!!
        val second = FoundClassifier.item(b, hls, "network", page, "")!!
        assertNotEquals(first.id, second.id)
        listOf(root, first, second).forEach { assertTrue(tracker.add(it)) }
        tracker.drain()
        assertTrue(tracker.names(names.url!!, names.names!!))
        assertEquals(setOf(first.id, second.id), tracker.drain().filter { it.partOf == root.id }.map { it.id }.toSet())
    }

    @Test fun playingReportsKeepDistinctSignedQueries() {
        val report = JSONObject().put("n", "doc").put("t", "p").put("u", JSONArray()).put("s", JSONArray().put(a).put(b)).toString()
        assertEquals(setOf(a, b), StreamSniff.parse(report, "doc")!!.playing!!.streams)
    }

    @Test fun downloadTypeFindsDisguisedHlsWithoutChangingKnownFiles() {
        val mime = "application/vnd.apple.mpegurl"
        for (url in listOf(main, "https://media.invalid/playlist.txt?sig=a%2Fb&range=0-9", "https://media.invalid/playlist?sig=a%2Fb&range=0-9")) {
            val type = PageScan.classifyDownload(url, mime)!!
            assertEquals("hls", type.stream)
            assertEquals(url, FoundClassifier.item(url, type, "download", page, "")!!.url)
        }
        val installer = PageScan.classifyDownload("https://media.invalid/setup.apk?sig=one", mime)!!
        assertEquals("apk", installer.ext)
        assertEquals(null, installer.stream)
        assertTrue(installer.installer)
        assertNull(PageScan.classifyDownload("https://media.invalid/unknown", "text/plain"))
    }
}
