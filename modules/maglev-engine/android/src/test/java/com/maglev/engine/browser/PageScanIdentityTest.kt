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

    @Test fun anchorScansClassifyDecodedPathAndExplicitFilenameHints() {
        fun scan(url: String, download: String? = null): FoundItem? {
            val entry = JSONObject().put("u", url).put("t", "link").put("d", download)
            val report = JSONObject().put("n", "doc").put("documentUrl", page).put("items", JSONArray().put(entry))
            return PageScan.toItem(PageScan.parse(report.toString(), "doc", page)!!.entries.single(), page, "")
        }
        val encoded = "https://media.invalid/archive%2eZ%49P?range=full&sig=a%2Fb&&"
        assertEquals(encoded, scan(encoded)?.url)
        assertEquals("zip", scan(encoded)?.ext)
        assertNull(scan("https://media.invalid/export?name=report%2epdf"))
        for (path in listOf("folder%2fbook.pdf", "folder%5cbook.pdf", "file%252epdf", "%zz.pdf", "%ff.pdf")) {
            assertNull(scan("https://media.invalid/$path"))
        }
        val opaque = "https://media.invalid/export?range=full&sig=a%2Fb"
        val named = scan(opaque, "directory\\Manual.pdf")!!
        assertEquals(opaque, named.url)
        assertEquals("document", named.kind)
        assertEquals("pdf", named.ext)
        assertEquals("Manual.pdf", named.name)
        assertEquals(true, named.toMap()["declaredName"])
        assertEquals("other", scan(opaque, "")?.kind)
        assertEquals("apk", scan("https://media.invalid/setup.apk", "Manual.pdf")?.ext)
        assertTrue(scan("https://media.invalid/setup.apk", "Manual.pdf")!!.installer)
        assertEquals("pdf", scan("https://media.invalid/manual.pdf", "setup.apks")?.ext)
        assertTrue(scan("https://media.invalid/manual.pdf", "setup.apks")!!.installer)

        val playlist = scan("https://media.invalid/master.m3u8", "setup.apk")!!
        assertEquals("master.m3u8", playlist.name)
        assertEquals(true, playlist.toMap()["installer"])
        val tracker = FoundTracker()
        assertTrue(tracker.add(scan(opaque, "")!!))
        tracker.drain()
        assertTrue(tracker.add(named))
        val updated = tracker.drain().single()
        assertEquals(named.id, updated.id)
        assertEquals("Manual.pdf", updated.name)
        assertEquals("document", updated.kind)
    }

    @Test fun typedPdfEnrichesAnEmptyDownloadAndDashKeepsItsQuery() {
        val url = "https://media.invalid/export?range=full&sig=a&&"
        val tracker = FoundTracker()
        val empty = PageScan.toItem(ScanEntry(url, "link", 0, 0, download = ""), page, "")!!
        assertTrue(tracker.add(empty))
        tracker.drain()
        assertTrue(tracker.add(PageScan.toItem(ScanEntry(url, "pdf", 0, 0), page, "")!!))
        val pdf = tracker.drain().single()
        assertEquals("document", pdf.kind)
        assertEquals("pdf", pdf.ext)
        assertEquals("application/pdf", pdf.mime)
        assertTrue(pdf.explicitDownload)
        assertEquals(url, pdf.url)
        val dash = PageScan.toItem(ScanEntry(url, "video", 0, 0, mime = "application/dash+xml"), page, "")!!
        assertEquals(url, dash.url)
        assertTrue(tracker.add(dash))
        assertEquals(url, tracker.drain().single().url)
    }

    @Test fun responseEvidenceSupersedesWatchPathHint() {
        val url = "https://media.invalid/watch/m3u8?item=1"
        val entry = JSONObject().put("u", url).put("t", "video").put("m", "application/dash+xml")
        val report = JSONObject().put("n", "doc").put("documentUrl", page).put("items", JSONArray().put(entry)).toString()
        val typed = PageScan.parse(report, "doc", page)!!.entries.single()
        val declared = FoundTracker()
        declared.add(PageScan.toItem(typed, page, "")!!)
        declared.add(PageScan.toItem(ScanEntry(url, "link", 0, 0), page, "")!!)
        assertEquals("dash", declared.snapshot().single().stream)
        assertNull(PageScan.classifyDownload(url, "text/html"))
        assertEquals("hls", PageScan.classifyDownload(url, "application/octet-stream")?.stream)
        for (type in listOf("video/mp4", "application/dash+xml")) {
            val tracker = FoundTracker()
            val hint = PageScan.toItem(ScanEntry(url, "video", 0, 0), page, "")!!
            tracker.add(hint)
            assertEquals("hls", tracker.drain().single().stream)
            val c = PageScan.classifyDownload(url, type)!!
            val source = if (type == "video/mp4") "network" else "stream-sniff"
            assertTrue(tracker.add(FoundClassifier.item(url, c, source, page, "", mime = type)!!))
            assertEquals(if (type == "video/mp4") "mp4" else "mpd", tracker.drain().single().ext)
            tracker.add(hint)
            assertTrue(tracker.drain().isEmpty())
        }
    }

    @Test fun promotingTextToDashClearsResponseLength() {
        val url = "https://media.invalid/manifest.txt"
        val tracker = FoundTracker()
        val text = PageScan.classifyDownload(url, "text/plain")!!
        assertTrue(tracker.add(FoundClassifier.item(url, text, "download", page, "", size = 512L)!!))
        assertEquals(512L, tracker.drain().single().size)
        val dash = PageScan.classifyDownload(url, "application/dash+xml")!!
        assertTrue(tracker.add(FoundClassifier.item(url, dash, "download", page, "")!!))
        val promoted = tracker.drain().single()
        assertEquals("dash", promoted.stream)
        assertNull(promoted.size)
    }

    @Test fun playlistResponseLengthIsNotMediaSize() {
        val mime = "application/dash+xml"
        for (path in listOf("playlist", "playlist.txt", "playlist.mpd")) {
            val url = "https://media.invalid/$path?quality=hd"
            val type = PageScan.classifyDownload(url, mime)!!
            assertEquals("dash", type.stream)
            assertNull(FoundClassifier.item(url, type, "download", page, "", size = 512L)!!.size)
        }
        val file = "https://media.invalid/movie.mp4"
        val type = PageScan.classifyDownload(file, mime)!!
        assertNull(type.stream)
        assertEquals(512L, FoundClassifier.item(file, type, "download", page, "", size = 512L)!!.size)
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
