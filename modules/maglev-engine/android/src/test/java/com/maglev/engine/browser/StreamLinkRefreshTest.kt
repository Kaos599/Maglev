package com.maglev.engine.browser

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.net.URL
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StreamLinkRefreshTest {
    private fun startServer(handler: (com.sun.net.httpserver.HttpExchange) -> Unit): HttpServer {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { ex ->
            try {
                handler(ex)
            } finally {
                ex.close()
            }
        }
        server.start()
        return server
    }

    @Test fun crossOriginRedirectDropsCookieAndTrimsReferer() {
        val collectorCookie = AtomicReference<String?>()
        val collectorReferer = AtomicReference<String?>()
        val originCookie = AtomicReference<String?>()
        val originReferer = AtomicReference<String?>()

        val collector = startServer { ex ->
            collectorCookie.set(ex.requestHeaders.getFirst("Cookie"))
            collectorReferer.set(ex.requestHeaders.getFirst("Referer"))
            val body = "<html>https://cdn.example/live/playlist.m3u8?fresh=1</html>".toByteArray()
            ex.sendResponseHeaders(200, body.size.toLong())
            ex.responseBody.write(body)
        }
        val origin = startServer { ex ->
            originCookie.set(ex.requestHeaders.getFirst("Cookie"))
            originReferer.set(ex.requestHeaders.getFirst("Referer"))
            ex.responseHeaders.add("Location", "http://localhost:${collector.address.port}/collect")
            ex.sendResponseHeaders(302, -1)
        }
        try {
            val startUrl = "http://127.0.0.1:${origin.address.port}/player"
            val referer = "http://127.0.0.1:${origin.address.port}/tab/secret?tok=1"
            val html = StreamLinkRefresh.fetch(
                start = startUrl,
                ua = "MaglevTestUA/1.0",
                cookie = "session=canary-cookie-marker",
                referer = referer,
                readMs = 2000,
                checkLocal = false,
            )
            assertTrue(html.contains("playlist.m3u8?fresh=1"))
            assertEquals("session=canary-cookie-marker", originCookie.get())
            assertEquals(referer, originReferer.get())
            assertNull("Cross-origin redirect must not forward Cookie", collectorCookie.get())
            assertEquals("http://127.0.0.1:${origin.address.port}/", collectorReferer.get())
        } finally {
            origin.stop(0)
            collector.stop(0)
        }
    }

    @Test fun sameOriginRedirectPreservesCookieAndReferer() {
        val hop2Cookie = AtomicReference<String?>()
        val hop2Referer = AtomicReference<String?>()
        val server = startServer { ex ->
            if (ex.requestURI.path == "/player") {
                ex.responseHeaders.add("Location", "/player-v2")
                ex.sendResponseHeaders(302, -1)
            } else {
                hop2Cookie.set(ex.requestHeaders.getFirst("Cookie"))
                hop2Referer.set(ex.requestHeaders.getFirst("Referer"))
                val body = "<html>ok</html>".toByteArray()
                ex.sendResponseHeaders(200, body.size.toLong())
                ex.responseBody.write(body)
            }
        }
        try {
            val port = server.address.port
            val referer = "http://127.0.0.1:$port/tab"
            val html = StreamLinkRefresh.fetch(
                start = "http://127.0.0.1:$port/player",
                ua = "MaglevTestUA/1.0",
                cookie = "session=keep-me",
                referer = referer,
                readMs = 2000,
                checkLocal = false,
            )
            assertEquals("<html>ok</html>", html)
            assertEquals("session=keep-me", hop2Cookie.get())
            assertEquals(referer, hop2Referer.get())
        } finally {
            server.stop(0)
        }
    }

    @Test fun crossSiteBounceBackDoesNotRestoreCookie() {
        val midCookie = AtomicReference<String?>()
        val endCookie = AtomicReference<String?>()
        lateinit var origin: HttpServer
        val bounce = startServer { ex ->
            midCookie.set(ex.requestHeaders.getFirst("Cookie"))
            ex.responseHeaders.add("Location", "http://127.0.0.1:${origin.address.port}/end")
            ex.sendResponseHeaders(302, -1)
        }
        origin = startServer { ex ->
            if (ex.requestURI.path == "/start") {
                ex.responseHeaders.add("Location", "http://localhost:${bounce.address.port}/mid")
                ex.sendResponseHeaders(302, -1)
            } else {
                endCookie.set(ex.requestHeaders.getFirst("Cookie"))
                val body = "<html>done</html>".toByteArray()
                ex.sendResponseHeaders(200, body.size.toLong())
                ex.responseBody.write(body)
            }
        }
        try {
            StreamLinkRefresh.fetch(
                start = "http://127.0.0.1:${origin.address.port}/start",
                ua = "MaglevTestUA/1.0",
                cookie = "session=secret",
                referer = null,
                readMs = 2000,
                checkLocal = false,
            )
            assertNull(midCookie.get())
            assertNull(endCookie.get())
        } finally {
            origin.stop(0)
            bounce.stop(0)
        }
    }

    @Test fun httpsToHttpRedirectIsRejected() {
        val httpsOrigin = URL("https://player.example/embed/1")
        for (target in listOf("http://player.example/embed/2", "http://cdn.example/embed/2", "ftp://cdn.example/file")) {
            var threw = false
            try {
                StreamLinkRefresh.nextHopUrl(httpsOrigin, target)
            } catch (_: IllegalArgumentException) {
                threw = true
            }
            assertTrue("Expected IllegalArgumentException for $target", threw)
        }
        // HTTP -> HTTPS upgrade and HTTPS -> HTTPS remain allowed.
        assertEquals(
            "https://player.example/embed/2",
            StreamLinkRefresh.nextHopUrl(URL("http://player.example/embed/1"), "https://player.example/embed/2").toString(),
        )
        assertEquals(
            "https://player.example/embed/2",
            StreamLinkRefresh.nextHopUrl(httpsOrigin, "/embed/2").toString(),
        )
    }

    @Test fun sharedSuffixHostsDoNotShareSiteOrIframes() {
        assertFalse(StreamLinkRefresh.isSameSiteHost("alice.github.io", "bob.github.io"))
        assertTrue(StreamLinkRefresh.isSameSiteHost("www.alice.github.io", "alice.github.io"))
        assertTrue(StreamLinkRefresh.isSameSiteHost("a.example.com", "b.example.com"))
        assertFalse(StreamLinkRefresh.isSameSiteHost("example.com", "other.example"))

        val html = """
            <iframe src="https://bob.github.io/evil"></iframe>
            <iframe src="https://alice.github.io/player"></iframe>
        """.trimIndent()
        assertEquals(
            listOf("https://alice.github.io/player"),
            StreamLinkRefresh.iframeSources(html, "https://alice.github.io/watch"),
        )
    }

    @Test fun refererPolicyTrimsCrossOriginAndStripsHttpsToHttp() {
        val ref = "https://origin.example/watch/123?token=secret"
        assertEquals(ref, StreamLinkRefresh.refererForTarget(ref, URL("https://origin.example/player")))
        assertEquals("https://origin.example/", StreamLinkRefresh.refererForTarget(ref, URL("https://other.example/player")))
        assertNull(StreamLinkRefresh.refererForTarget(ref, URL("http://other.example/player")))
        assertEquals(
            "http://origin.example:8080/",
            StreamLinkRefresh.refererForTarget("http://origin.example:8080/tab/1", URL("http://other.example:9090/p")),
        )
    }

    @Test fun localAndPrivateTargetsReturnInvalidSourceWithoutConnecting() {
        val hits = AtomicInteger(0)
        val server = startServer { ex ->
            hits.incrementAndGet()
            val body = "internal".toByteArray()
            ex.sendResponseHeaders(200, body.size.toLong())
            ex.responseBody.write(body)
        }
        try {
            val port = server.address.port
            val blocked = listOf(
                "http://127.0.0.1:$port/internal",
                "http://localhost:$port/internal",
                "http://10.0.0.1/internal",
                "http://172.16.0.1/internal",
                "http://192.168.1.1/internal",
                "http://169.254.169.254/latest/meta-data/",
                "http://100.64.0.1/internal",
                "http://[fc00::1]/internal",
                "http://[::1]/internal",
                "http://nonexistent.invalid/internal",
            )
            for (url in blocked) {
                val res = StreamLinkRefresh.resolve(
                    frameUrl = url,
                    foundUrl = "https://cdn.example/live/playlist.m3u8?old=1",
                    userAgent = "MaglevTestUA/1.0",
                    cookie = "session=secret",
                    referer = null,
                    timeoutMs = 2000L,
                )
                assertEquals("ok for $url", false, res["ok"])
                assertEquals("code for $url", "INVALID_SOURCE", res["code"])
            }
            assertEquals("Loopback server must never be contacted", 0, hits.get())
        } finally {
            server.stop(0)
        }
    }
}
