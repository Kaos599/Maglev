package com.maglev.engine.util

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.net.SocketException
import java.util.concurrent.atomic.AtomicInteger

class TorrentFetcherTest {

    @Test fun rejectsLoopbackAndRedirectsToLoopback() {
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
                        "/canary.torrent" -> {
                            canaryHits.incrementAndGet()
                            "HTTP/1.1 200 OK\r\nContent-Length: 9\r\nConnection: close\r\n\r\nd4:info0:e"
                        }
                        "/redirect.torrent" -> {
                            redirectHits.incrementAndGet()
                            "HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:$port/canary.torrent\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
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
            val (directBytes, directErr) = TorrentFetcher.fetchBytes("http://127.0.0.1:$port/canary.torrent")
            assertNull(directBytes)
            assertNotNull(directErr)
            assertEquals("INVALID_SOURCE", directErr?.get("code"))
            assertEquals(0, canaryHits.get())

            var hopChecks = 0
            val (redirBytes, redirErr) = TorrentFetcher.fetchBytes("http://127.0.0.1:$port/redirect.torrent") { host ->
                hopChecks++
                if (hopChecks == 1) true else PublicUrlCheck.isAllowedPublicHost(host)
            }
            assertNull(redirBytes)
            assertNotNull(redirErr)
            assertEquals("INVALID_SOURCE", redirErr?.get("code"))
            assertEquals(1, redirectHits.get())
            assertEquals(0, canaryHits.get())
        } finally {
            server.close()
            thread.join(2000)
        }
    }
}
