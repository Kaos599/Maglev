package com.maglev.engine.videosites

import com.maglev.engine.browser.FrameScan
import java.net.HttpURLConnection
import java.net.URL
import org.junit.Assert.*
import org.junit.Test

class EarlyReadTest {
    private val share = "https://www.snapchat.com/t/1"
    private val page = "https://www.snapchat.com/spotlight/id"

    private fun lookup(
        from: String = share,
        stop: PhotoReader.Stop = PhotoReader.Stop(),
        account: ((String) -> Unit)? = null,
        local: (URL) -> Boolean = { false },
        open: (URL) -> HttpURLConnection,
    ) = VideoSites.fetchSpotlight(from, stop, account, {
        if (stop.over()) throw VideoSites.VideoSitesException(VideoSites.CANCELLED, "Stopped.")
    }, local, open)

    private open class Redirect(url: URL, private val location: String = "/spotlight/id") : HttpURLConnection(url) {
        var closed = false
        override fun connect() = Unit
        override fun usingProxy() = false
        override fun disconnect() { closed = true }
        override fun getResponseCode() = 302
        override fun getHeaderField(name: String) = location
    }

    @Test fun unavailableProxySettingsReportANetworkErrorBeforeOpeningThePage() {
        // The unit-test process has no running engine to supply settings.
        val failure = assertThrows(VideoSites.VideoSitesException::class.java) {
            VideoSites.fetchSpotlight(share, PhotoReader.Stop(), null, {}, open = { error("unexpected request") })
        }
        assertEquals(VideoSites.NETWORK, failure.code)
    }

    @Test fun stoppedDuringFirstRedirect() {
        val stop = PhotoReader.Stop()
        var opened = 0
        val error = assertThrows(VideoSites.VideoSitesException::class.java) {
            lookup(stop = stop) { url ->
                opened++
                object : Redirect(url) {
                    override fun getResponseCode(): Int {
                        stop.stop()
                        assertTrue(closed)
                        return 302
                    }
                }
            }
        }
        assertEquals(VideoSites.CANCELLED, error.code)
        assertEquals(1, opened)
        assertThrows(VideoSites.VideoSitesException::class.java) {
            lookup(stop = stop) { error("opened after stop") }
        }
    }

    @Test fun liveManualRedirectStillWorks() {
        val opened = mutableListOf<URL>()
        val result = lookup { url ->
            opened.add(url)
            if (opened.size == 1) Redirect(url) else object : Redirect(url) {
                override fun getResponseCode() = 200
                override fun getInputStream() = """
                    <script type="application/ld+json">
                    {"@type":"VideoObject","url":"$page","name":"Clip","encodingFormat":"video/mp4",
                    "duration":"PT1M4S","contentUrl":"https://cf-st.sc-cdn.net/d/example.27.IRZXSOY","width":540,"height":960}
                    </script>
                """.byteInputStream()
            }
        }
        assertEquals("id", result!!.getString("id"))
        assertEquals(listOf(share, page), opened.map { it.toString() })
    }

    @Test fun accountHandoffRequiresAPublicDestinationEvenOnRedirect() {
        for (from in listOf(page, share)) {
            val targets = mutableListOf<String>()
            val checked = mutableListOf<String>()
            val route: (URL) -> HttpURLConnection = { url ->
                assertEquals(share, url.toString())
                Redirect(url)
            }
            val error = assertThrows(VideoSites.VideoSitesException::class.java) {
                lookup(from, account = { targets.add(it) }, local = { it.toString() == page }, open = route)
            }
            assertEquals(VideoSites.LAN_ADDRESS, error.code)
            assertTrue(targets.isEmpty())
            assertNull(lookup(from, account = { targets.add(it) }, local = { checked.add(it.toString()); false }, open = route))
            assertEquals(listOf(page), targets)
            assertEquals(if (from == share) listOf(share, page) else listOf(page), checked)
        }
    }

    @Test fun accountChecksTheCanonicalHostAndHonorsStopAfterResolution() {
        for (cancel in listOf(false, true)) {
            val stop = PhotoReader.Stop()
            val error = assertThrows(VideoSites.VideoSitesException::class.java) {
                lookup(stop = stop, account = { error("unexpected account read") }, local = {
                    if (cancel && it.toString() == page) stop.stop()
                    !cancel && it.toString() == page
                }) { url ->
                    assertEquals(share, url.toString())
                    Redirect(url, "https://snapchat.com/spotlight/id")
                }
            }
            assertEquals(if (cancel) VideoSites.CANCELLED else VideoSites.LAN_ADDRESS, error.code)
        }
    }

    @Test fun unrelatedRedirectsNeverOpen() {
        for (to in listOf("/spotlight/different", "https://example.test/spotlight/id", "http://www.snapchat.com/spotlight/id")) {
            var opened = 0
            assertThrows(VideoSites.VideoSitesException::class.java) {
                lookup(page) { url -> opened++; Redirect(url, to) }
            }
            assertEquals(1, opened)
        }
    }

    @Test fun stoppedWhileReadingBodyDisconnects() {
        val stop = PhotoReader.Stop()
        val error = assertThrows(VideoSites.VideoSitesException::class.java) {
            lookup(page, stop) { url ->
                object : Redirect(url) {
                    override fun getResponseCode() = 200
                    override fun getInputStream() = object : java.io.ByteArrayInputStream(byteArrayOf(1)) {
                        override fun read(b: ByteArray, off: Int, len: Int): Int {
                            stop.stop()
                            assertTrue(closed)
                            return -1
                        }
                    }
                }
            }
        }
        assertEquals(VideoSites.CANCELLED, error.code)
    }

    @Test fun oldMessagesCannotCrossNavigationOrHistoryReset() {
        fun report(owner: String) = """{"n":"$owner","items":[{"u":"https://cdn.test/$owner.mp4","t":"video","slot":1}]}"""
        val a = report("a")
        val b = report("b")
        assertEquals("https://cdn.test/a.mp4", FrameScan.parse(a, "a")!!.entries.single().url)
        assertNull(FrameScan.parse(a, "b"))
        assertNull(FrameScan.parse(b, "spa"))
        assertNull(FrameScan.parse(report(""), ""))
        assertEquals("https://cdn.test/spa.mp4", FrameScan.parse(report("spa"), "spa")!!.entries.single().url)
    }
}
