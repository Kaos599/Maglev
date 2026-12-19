package com.maglev.engine.util

import com.maglev.engine.browser.LocalHost
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.net.UnknownHostException
import java.nio.file.Files

class TorrentFetcherTest {
    private lateinit var cacheDir: File

    private val validTorrent = "d8:announce19:http://tracker/annoe".toByteArray()
    private val publicIp: InetAddress = InetAddress.getByAddress(byteArrayOf(93, 184.toByte(), 216.toByte(), 34))

    @Before
    fun setUp() {
        cacheDir = Files.createTempDirectory("torrent-fetcher-test").toFile()
    }

    @After
    fun tearDown() {
        cacheDir.deleteRecursively()
    }

    private class StubConnection(
        url: URL,
        private val status: Int,
        private val headers: Map<String, String> = emptyMap(),
        private val body: ByteArray = ByteArray(0),
    ) : HttpURLConnection(url) {
        var disconnected = false

        override fun connect() {}
        override fun disconnect() { disconnected = true }
        override fun usingProxy(): Boolean = false
        override fun getResponseCode(): Int = status
        override fun getHeaderField(name: String?): String? =
            headers.entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value
        override fun getInputStream(): InputStream = ByteArrayInputStream(body)
    }

    @Test
    fun blocksDirectLoopbackAndLanUrlsBeforeOpeningConnection() {
        val urls = listOf(
            "http://127.0.0.1/a.torrent",
            "https://127.0.0.1:8080/a.torrent",
            "http://localhost/a.torrent",
            "http://sub.localhost/a.torrent",
            "http://[::1]/a.torrent",
            "http://10.0.0.1/a.torrent",
            "http://172.16.0.1/a.torrent",
            "http://192.168.1.1/a.torrent",
            "http://169.254.169.254/latest/meta-data/",
            "http://100.64.0.1/a.torrent",
            "http://224.0.0.1/a.torrent",
            "http://0.0.0.0/a.torrent",
            "http://[fd00::1]/a.torrent",
            "http://[fe80::1]/a.torrent",
            "http://[ff02::1]/a.torrent",
            "http://127.1/a.torrent",
            "http://2130706433/a.torrent",
            "http://nas/a.torrent",
            "http://printer.local/a.torrent",
            "http://router.lan/a.torrent",
        )
        for (u in urls) {
            var opened = 0
            val (path, failure) = TorrentFetcher.fetchToDir(
                cacheDir = cacheDir,
                url = u,
                resolveHost = { arrayOf(publicIp) },
                openConn = { target, _ -> opened++; StubConnection(target, 200, body = validTorrent) },
            )
            assertNull("Expected blocked path for $u", path)
            assertEquals("Expected INVALID_SOURCE for $u", "INVALID_SOURCE", failure?.get("code"))
            assertEquals("Must not open connection for $u", 0, opened)
        }
    }

    @Test
    fun blocksNonHttpSchemesAndUnclearAuthority() {
        val urls = listOf(
            "file:///etc/passwd",
            "ftp://example.com/a.torrent",
            "http://127.0.0.1\\@example.com/a.torrent",
        )
        for (u in urls) {
            var opened = 0
            val (path, failure) = TorrentFetcher.fetchToDir(
                cacheDir = cacheDir,
                url = u,
                resolveHost = { arrayOf(publicIp) },
                openConn = { target, _ -> opened++; StubConnection(target, 200, body = validTorrent) },
            )
            assertNull("Expected blocked path for $u", path)
            assertEquals("Expected INVALID_SOURCE for $u", "INVALID_SOURCE", failure?.get("code"))
            assertEquals("Must not open connection for $u", 0, opened)
        }
    }

    @Test
    fun blocksDnsResolvedLocalAddresses() {
        val localIps = listOf(
            InetAddress.getByAddress(byteArrayOf(127, 0, 0, 1)),
            InetAddress.getByAddress(byteArrayOf(0, 0, 0, 0)),
            InetAddress.getByAddress(byteArrayOf(10, 0, 0, 5)),
            InetAddress.getByAddress(byteArrayOf(172.toByte(), 16, 0, 1)),
            InetAddress.getByAddress(byteArrayOf(192.toByte(), 168.toByte(), 1, 1)),
            InetAddress.getByAddress(byteArrayOf(169.toByte(), 254.toByte(), 169.toByte(), 254.toByte())),
            InetAddress.getByAddress(byteArrayOf(100, 64, 0, 1)),
            InetAddress.getByAddress(byteArrayOf(224.toByte(), 0, 0, 1)),
            InetAddress.getByName("::1"),
            InetAddress.getByName("::"),
            InetAddress.getByName("fc00::1"),
            InetAddress.getByName("fd12:3456::1"),
            InetAddress.getByName("fe80::1"),
            InetAddress.getByName("ff02::1"),
            InetAddress.getByName("64:ff9b::c0a8:101"),
        )
        for (ip in localIps) {
            assertTrue("Expected LocalHost.isLocalAddress($ip) to be true", LocalHost.isLocalAddress(ip))
            var opened = 0
            // Include a public IP alongside the local IP to verify that ANY local IP rejects the host.
            val (path, failure) = TorrentFetcher.fetchToDir(
                cacheDir = cacheDir,
                url = "https://public.example.com/a.torrent",
                resolveHost = { arrayOf(publicIp, ip) },
                openConn = { target, _ -> opened++; StubConnection(target, 200, body = validTorrent) },
            )
            assertNull("Expected blocked path for resolved $ip", path)
            assertEquals("Expected INVALID_SOURCE for resolved $ip", "INVALID_SOURCE", failure?.get("code"))
            assertEquals("Must not open connection for resolved $ip", 0, opened)
        }
        assertFalse(LocalHost.isLocalAddress(publicIp))
    }

    @Test
    fun dnsResolutionFailureReturnsNetworkError() {
        var opened = 0
        val (path, failure) = TorrentFetcher.fetchToDir(
            cacheDir = cacheDir,
            url = "https://offline.example.com/a.torrent",
            resolveHost = { throw UnknownHostException("offline.example.com") },
            openConn = { target, _ -> opened++; StubConnection(target, 200, body = validTorrent) },
        )
        assertNull(path)
        assertEquals("NETWORK", failure?.get("code"))
        assertEquals(0, opened)
    }

    @Test
    fun blocksRedirectsToLoopbackAndLanTargets() {
        for (code in listOf(301, 302, 303, 307, 308)) {
            val visited = mutableListOf<String>()
            var firstConn: StubConnection? = null
            val (path, failure) = TorrentFetcher.fetchToDir(
                cacheDir = cacheDir,
                url = "https://public.example.com/start.torrent",
                resolveHost = { arrayOf(publicIp) },
                openConn = { target, _ ->
                    visited += target.toString()
                    StubConnection(target, code, mapOf("Location" to "https://127.0.0.1/secret.torrent")).also { firstConn = it }
                },
            )
            assertNull("Expected blocked redirect for $code", path)
            assertEquals("Expected INVALID_SOURCE for $code", "INVALID_SOURCE", failure?.get("code"))
            assertEquals(listOf("https://public.example.com/start.torrent"), visited)
            assertFalse("instanceFollowRedirects must be false", firstConn!!.instanceFollowRedirects)
            assertTrue("First hop connection must be disconnected", firstConn!!.disconnected)
        }
    }

    @Test
    fun blocksRedirectToDnsResolvedLocalTarget() {
        val visited = mutableListOf<String>()
        val (path, failure) = TorrentFetcher.fetchToDir(
            cacheDir = cacheDir,
            url = "https://public.example.com/start.torrent",
            resolveHost = { host ->
                if (host == "rebind.example.com") arrayOf(InetAddress.getByAddress(byteArrayOf(192.toByte(), 168.toByte(), 0, 10)))
                else arrayOf(publicIp)
            },
            openConn = { target, _ ->
                visited += target.toString()
                StubConnection(target, 302, mapOf("Location" to "https://rebind.example.com/evil.torrent"))
            },
        )
        assertNull(path)
        assertEquals("INVALID_SOURCE", failure?.get("code"))
        assertEquals(listOf("https://public.example.com/start.torrent"), visited)
    }

    @Test
    fun blocksHttpsToHttpDowngradeAndNonHttpRedirects() {
        val badTargets = listOf(
            "http://public.example.com/downgraded.torrent",
            "file:///etc/passwd",
            "ftp://public.example.com/a.torrent",
        )
        for (location in badTargets) {
            val visited = mutableListOf<String>()
            val (path, failure) = TorrentFetcher.fetchToDir(
                cacheDir = cacheDir,
                url = "https://public.example.com/start.torrent",
                resolveHost = { arrayOf(publicIp) },
                openConn = { target, _ ->
                    visited += target.toString()
                    StubConnection(target, 302, mapOf("Location" to location))
                },
            )
            assertNull("Expected blocked redirect to $location", path)
            assertEquals("Expected INVALID_SOURCE for redirect to $location", "INVALID_SOURCE", failure?.get("code"))
            assertEquals(listOf("https://public.example.com/start.torrent"), visited)
        }
    }

    @Test
    fun capsRedirectHops() {
        var hops = 0
        val (path, failure) = TorrentFetcher.fetchToDir(
            cacheDir = cacheDir,
            url = "https://public.example.com/hop0",
            resolveHost = { arrayOf(publicIp) },
            openConn = { target, _ ->
                hops++
                StubConnection(target, 302, mapOf("Location" to "/hop$hops"))
            },
        )
        assertNull(path)
        assertEquals("NETWORK", failure?.get("code"))
        assertEquals(11, hops)
    }

    @Test
    fun allowsValidPublicRedirectsIncludingRelativeAndHttpToHttpsUpgrade() {
        val visited = mutableListOf<String>()
        val (path, failure) = TorrentFetcher.fetchToDir(
            cacheDir = cacheDir,
            url = "http://public.example.com/a/start.torrent",
            resolveHost = { arrayOf(publicIp) },
            openConn = { target, _ ->
                visited += target.toString()
                when (target.toString()) {
                    "http://public.example.com/a/start.torrent" ->
                        StubConnection(target, 301, mapOf("Location" to "../b/mid.torrent"))
                    "http://public.example.com/b/mid.torrent" ->
                        StubConnection(target, 307, mapOf("Location" to "https://cdn.example.org/final.torrent"))
                    "https://cdn.example.org/final.torrent" ->
                        StubConnection(target, 200, body = validTorrent)
                    else -> error("Unexpected URL: $target")
                }
            },
        )
        assertNull("Expected no failure, got $failure", failure)
        assertNotNull(path)
        assertEquals(
            listOf(
                "http://public.example.com/a/start.torrent",
                "http://public.example.com/b/mid.torrent",
                "https://cdn.example.org/final.torrent",
            ),
            visited,
        )
        assertArrayEquals(validTorrent, File(path!!).readBytes())
    }

    @Test
    fun socksProxySkipsLocalDnsButStillBlocksLanLiteralsAndRedirects() {
        val (socks, badProxy) = TorrentFetcher.socksFrom("socks5://127.0.0.1:1080")
        assertNull(badProxy)
        assertNotNull(socks)

        var dnsCalls = 0
        val failOnDns: (String) -> Array<InetAddress> = { dnsCalls++; throw AssertionError("DNS must not be queried behind SOCKS5") }

        // 1. Direct LAN literal is still blocked without DNS lookup.
        var opened = 0
        val (lanPath, lanFailure) = TorrentFetcher.fetchToDir(
            cacheDir = cacheDir,
            url = "http://192.168.1.1/a.torrent",
            socks = socks,
            resolveHost = failOnDns,
            openConn = { target, _ -> opened++; StubConnection(target, 200, body = validTorrent) },
        )
        assertNull(lanPath)
        assertEquals("INVALID_SOURCE", lanFailure?.get("code"))
        assertEquals(0, opened)
        assertEquals(0, dnsCalls)

        // 2. Redirect to LAN literal is blocked without DNS lookup.
        val (redirPath, redirFailure) = TorrentFetcher.fetchToDir(
            cacheDir = cacheDir,
            url = "https://public.example.com/start.torrent",
            socks = socks,
            resolveHost = failOnDns,
            openConn = { target, _ ->
                opened++
                StubConnection(target, 302, mapOf("Location" to "https://localhost/internal.torrent"))
            },
        )
        assertNull(redirPath)
        assertEquals("INVALID_SOURCE", redirFailure?.get("code"))
        assertEquals(1, opened)
        assertEquals(0, dnsCalls)

        // 3. Public URL succeeds without triggering local DNS resolution.
        val (okPath, okFailure) = TorrentFetcher.fetchToDir(
            cacheDir = cacheDir,
            url = "https://public.example.com/ok.torrent",
            socks = socks,
            resolveHost = failOnDns,
            openConn = { target, _ -> StubConnection(target, 200, body = validTorrent) },
        )
        assertNull(okFailure)
        assertNotNull(okPath)
        assertEquals(0, dnsCalls)
    }
}
