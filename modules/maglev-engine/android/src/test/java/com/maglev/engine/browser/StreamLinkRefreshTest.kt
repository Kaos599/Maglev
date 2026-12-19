package com.maglev.engine.browser

import java.io.BufferedReader
import java.io.Closeable
import java.io.InputStreamReader
import java.net.ServerSocket
import java.net.URL
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StreamLinkRefreshTest {
    private data class Request(val path: String, val headers: Map<String, String>) {
        fun header(name: String): String? = headers[name.lowercase()]
    }

    private data class Response(
        val status: Int,
        val body: String = "",
        val headers: Map<String, String> = emptyMap(),
    )

    private class TinyHttpServer(handler: (Request) -> Response) : Closeable {
        private val server = ServerSocket(0)
        val port: Int get() = server.localPort
        @Volatile private var stopped = false
        private val thread = Thread {
            while (!stopped) {
                val socket = try {
                    server.accept()
                } catch (_: Exception) {
                    break
                }
                socket.use { s ->
                    s.soTimeout = 2000
                    val reader = BufferedReader(InputStreamReader(s.getInputStream(), Charsets.ISO_8859_1))
                    val requestLine = reader.readLine() ?: return@use
                    val path = requestLine.split(' ').getOrNull(1)?.substringBefore('?') ?: "/"
                    val headers = HashMap<String, String>()
                    while (true) {
                        val line = reader.readLine() ?: break
                        if (line.isEmpty()) break
                        val colon = line.indexOf(':')
                        if (colon > 0) {
                            headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
                        }
                    }
                    val resp = handler(Request(path, headers))
                    val bodyBytes = resp.body.toByteArray(Charsets.UTF_8)
                    val reason = when (resp.status) {
                        200 -> "OK"
                        302 -> "Found"
                        else -> "Status"
                    }
                    val sb = StringBuilder()
                    sb.append("HTTP/1.1 ").append(resp.status).append(' ').append(reason).append("\r\n")
                    sb.append("Content-Length: ").append(bodyBytes.size).append("\r\n")
                    sb.append("Connection: close\r\n")
                    for ((k, v) in resp.headers) {
                        sb.append(k).append(": ").append(v).append("\r\n")
                    }
                    sb.append("\r\n")
                    val out = s.getOutputStream()
                    out.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
                    if (bodyBytes.isNotEmpty()) out.write(bodyBytes)
                    out.flush()
                }
            }
        }.apply {
            isDaemon = true
            start()
        }

        override fun close() {
            stopped = true
            try { server.close() } catch (_: Exception) {}
            try { thread.join(1000) } catch (_: Exception) {}
        }
    }

    @Test fun crossOriginRedirectDropsCookieAndTrimsReferer() {
        val collectorCookie = AtomicReference<String?>()
        val collectorReferer = AtomicReference<String?>()
        val originCookie = AtomicReference<String?>()
        val originReferer = AtomicReference<String?>()

        TinyHttpServer { req ->
            collectorCookie.set(req.header("Cookie"))
            collectorReferer.set(req.header("Referer"))
            Response(200, "<html>https://cdn.example/live/playlist.m3u8?fresh=1</html>")
        }.use { collector ->
            TinyHttpServer { req ->
                originCookie.set(req.header("Cookie"))
                originReferer.set(req.header("Referer"))
                Response(302, headers = mapOf("Location" to "http://localhost:${collector.port}/collect"))
            }.use { origin ->
                val startUrl = "http://127.0.0.1:${origin.port}/player"
                val referer = "http://127.0.0.1:${origin.port}/tab/secret?tok=1"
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
                assertEquals("http://127.0.0.1:${origin.port}/", collectorReferer.get())
            }
        }
    }

    @Test fun sameOriginRedirectPreservesCookieAndReferer() {
        val hop2Cookie = AtomicReference<String?>()
        val hop2Referer = AtomicReference<String?>()
        TinyHttpServer { req ->
            if (req.path == "/player") {
                Response(302, headers = mapOf("Location" to "/player-v2"))
            } else {
                hop2Cookie.set(req.header("Cookie"))
                hop2Referer.set(req.header("Referer"))
                Response(200, "<html>ok</html>")
            }
        }.use { server ->
            val port = server.port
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
        }
    }

    @Test fun crossSiteBounceBackDoesNotRestoreCookie() {
        val midCookie = AtomicReference<String?>()
        val endCookie = AtomicReference<String?>()
        lateinit var origin: TinyHttpServer
        TinyHttpServer { req ->
            midCookie.set(req.header("Cookie"))
            Response(302, headers = mapOf("Location" to "http://127.0.0.1:${origin.port}/end"))
        }.use { bounce ->
            origin = TinyHttpServer { req ->
                if (req.path == "/start") {
                    Response(302, headers = mapOf("Location" to "http://localhost:${bounce.port}/mid"))
                } else {
                    endCookie.set(req.header("Cookie"))
                    Response(200, "<html>done</html>")
                }
            }
            origin.use {
                StreamLinkRefresh.fetch(
                    start = "http://127.0.0.1:${origin.port}/start",
                    ua = "MaglevTestUA/1.0",
                    cookie = "session=secret",
                    referer = null,
                    readMs = 2000,
                    checkLocal = false,
                )
                assertNull(midCookie.get())
                assertNull(endCookie.get())
            }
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
        TinyHttpServer {
            hits.incrementAndGet()
            Response(200, "internal")
        }.use { server ->
            val port = server.port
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
        }
    }
}
