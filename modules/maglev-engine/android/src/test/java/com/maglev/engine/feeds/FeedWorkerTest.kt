package com.maglev.engine.feeds

import com.maglev.engine.util.PublicUrlCheck
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.net.SocketException
import java.util.concurrent.atomic.AtomicInteger

class FeedWorkerTest {

    private fun withLocalServer(block: (port: Int, canaryHits: AtomicInteger, redirectHits: AtomicInteger) -> Unit) {
        val server = ServerSocket(0, 8, InetAddress.getByName("127.0.0.1"))
        val port = server.localPort
        val canaryHits = AtomicInteger(0)
        val redirectHits = AtomicInteger(0)
        val thread = Thread {
            while (!server.isClosed) {
                val client = try {
                    server.accept()
                } catch (_: SocketException) {
                    break
                } catch (_: Exception) {
                    break
                }
                client.use { sock ->
                    val reader = BufferedReader(InputStreamReader(sock.getInputStream()))
                    val requestLine = reader.readLine() ?: return@use
                    val path = requestLine.split(" ").getOrNull(1) ?: "/"
                    while (true) {
                        val line = reader.readLine()
                        if (line.isNullOrEmpty()) break
                    }
                    val response = when (path) {
                        "/canary" -> {
                            canaryHits.incrementAndGet()
                            "HTTP/1.1 200 OK\r\nContent-Length: 13\r\nConnection: close\r\n\r\nCANARY_SECRET"
                        }
                        "/redirect" -> {
                            redirectHits.incrementAndGet()
                            "HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:$port/canary\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        }
                        "/redirect-relative" -> {
                            redirectHits.incrementAndGet()
                            "HTTP/1.1 302 Found\r\nLocation: /canary\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        }
                        "/redirect-file" -> {
                            redirectHits.incrementAndGet()
                            "HTTP/1.1 302 Found\r\nLocation: file:///etc/hosts\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        }
                        "/loop" -> {
                            redirectHits.incrementAndGet()
                            "HTTP/1.1 302 Found\r\nLocation: /loop\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        }
                        else -> "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                    }
                    sock.getOutputStream().write(response.toByteArray(Charsets.UTF_8))
                    sock.getOutputStream().flush()
                }
            }
        }
        thread.isDaemon = true
        thread.start()
        try {
            block(port, canaryHits, redirectHits)
        } finally {
            server.close()
            thread.join(2000)
        }
    }

    @Test fun directLoopbackUrlReturnsNullWithoutRequest() {
        withLocalServer { port, canaryHits, redirectHits ->
            assertNull(FeedWorker.fetch("http://127.0.0.1:$port/canary"))
            assertNull(FeedWorker.fetch("http://127.0.0.1:$port/redirect"))
            assertNull(FeedWorker.fetch("http://localhost:$port/canary"))
            assertNull(FeedWorker.fetch("http://[::1]:$port/canary"))
            assertNull(FeedWorker.fetch("http://2130706433:$port/canary"))
            assertNull(FeedWorker.fetch("file:///etc/hosts"))
            assertEquals(0, canaryHits.get())
            assertEquals(0, redirectHits.get())
        }
    }

    @Test fun redirectToLoopbackIsBlockedOnSecondHop() {
        withLocalServer { port, canaryHits, redirectHits ->
            // Simulate hop 0 passing host validation (e.g. a public host) and redirecting 302 to 127.0.0.1.
            var hopChecks = 0
            val bytes = FeedWorker.fetch("http://127.0.0.1:$port/redirect") { host ->
                hopChecks++
                if (hopChecks == 1) true else PublicUrlCheck.isAllowedPublicHost(host)
            }
            assertNull(bytes)
            assertEquals(1, redirectHits.get())
            assertEquals(0, canaryHits.get())
        }
    }

    @Test fun relativeRedirectRevalidatesHost() {
        withLocalServer { port, canaryHits, redirectHits ->
            var hopChecks = 0
            val bytes = FeedWorker.fetch("http://127.0.0.1:$port/redirect-relative") { host ->
                hopChecks++
                if (hopChecks == 1) true else PublicUrlCheck.isAllowedPublicHost(host)
            }
            assertNull(bytes)
            assertEquals(1, redirectHits.get())
            assertEquals(0, canaryHits.get())
        }
    }

    @Test fun redirectToFileSchemeIsBlocked() {
        withLocalServer { port, _, redirectHits ->
            val bytes = FeedWorker.fetch("http://127.0.0.1:$port/redirect-file") { true }
            assertNull(bytes)
            assertEquals(1, redirectHits.get())
        }
    }

    @Test fun redirectLoopStopsAtHopLimit() {
        withLocalServer { port, _, redirectHits ->
            val bytes = FeedWorker.fetch("http://127.0.0.1:$port/loop") { true }
            assertNull(bytes)
            assertEquals(PublicUrlCheck.MAX_REDIRECTS + 1, redirectHits.get())
        }
    }

    @Test fun dnsResolutionRejectsAnyPrivateOrLoopbackRecord() {
        val publicIp = InetAddress.getByName("93.184.216.34")
        val loopbackIp = InetAddress.getByName("127.0.0.1")
        val privateIp = InetAddress.getByName("10.0.0.1")
        val linkLocalIp = InetAddress.getByName("169.254.169.254")
        val cgnatIp = InetAddress.getByName("100.64.0.1")
        val v6Loopback = InetAddress.getByName("::1")
        val v6Ula = InetAddress.getByName("fd00::1")

        assertTrue(PublicUrlCheck.isAllowedPublicHost("example.com") { arrayOf(publicIp) })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("example.com") { arrayOf(publicIp, loopbackIp) })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("example.com") { arrayOf(privateIp) })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("example.com") { arrayOf(linkLocalIp) })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("example.com") { arrayOf(cgnatIp) })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("example.com") { arrayOf(v6Loopback) })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("example.com") { arrayOf(v6Ula) })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("example.com") { emptyArray() })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("127.0.0.1") { arrayOf(publicIp) })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("[::ffff:127.0.0.1]") { arrayOf(publicIp) })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("0177.0.0.1") { arrayOf(publicIp) })
        assertFalse(PublicUrlCheck.isAllowedPublicHost("0x7f.0.0.1") { arrayOf(publicIp) })
    }
}
