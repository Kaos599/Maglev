package com.maglev.engine.videosites

import com.maglev.engine.browser.FrameScan
import java.net.HttpURLConnection
import java.net.URL
import org.junit.Assert.*
import org.junit.Test

class EarlyReadTest {
    @Test fun stoppedDuringFirstRedirect() {
        val stop = PhotoReader.Stop()
        var opened = 0
        var disconnected = false
        var disconnectedAtStop = false
        val result = VideoSites.followRedirects("https://example.test/t/1", stop) { url ->
            opened++
            object : HttpURLConnection(url) {
                override fun connect() = Unit
                override fun usingProxy() = false
                override fun disconnect() { disconnected = true }
                override fun getResponseCode(): Int {
                    stop.stop()
                    disconnectedAtStop = disconnected
                    return 302
                }
                override fun getHeaderField(name: String) = "https://next.test/video"
            }
        }
        assertTrue(disconnectedAtStop)
        assertNull(result)
        assertEquals(1, opened)
        assertNull(VideoSites.followRedirects("https://example.test/t/1", stop) { error("opened after stop") })
    }

    @Test fun liveManualRedirectStillWorks() {
        val opened = mutableListOf<URL>()
        val result = VideoSites.followRedirects("https://example.test/t/1", PhotoReader.Stop()) { url ->
            opened.add(url)
            object : HttpURLConnection(url) {
                override fun connect() = Unit
                override fun usingProxy() = false
                override fun disconnect() = Unit
                override fun getResponseCode() = if (opened.size == 1) 302 else 200
                override fun getHeaderField(name: String) = "/spotlight/id"
            }
        }
        assertEquals("https://example.test/spotlight/id", result)
        assertEquals(2, opened.size)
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
