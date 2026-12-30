package com.maglev.engine.preview

import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy

class PreviewPolicyTest {
    private val url = "https://video.example/watch?sig=abc"

    @Test fun acceptsBothKindsAndPublicCdnSegments() {
        for (kind in listOf("hls", "dash")) {
            val policy = requireNotNull(PreviewPolicy.create(url, kind, false))
            assertTrue(policy.allows("https://cdn.example/part".toHttpUrl()))
            assertFalse(policy.allows("http://cdn.example/part".toHttpUrl()))
            assertFalse(policy.allows("https://name:pass@cdn.example/part".toHttpUrl()))
            assertFalse(policy.allows("https://127.0.0.1/part".toHttpUrl()))
            assertFalse(policy.allows("http://127.0.0.1:8888/part".toHttpUrl()))
            assertFalse(policy.publicAddresses(listOf(InetAddress.getByName("192.168.1.1"))))
        }
        assertNull(PreviewPolicy.create(url, "video", false))
    }

    @Test fun refusesPrivateAndCredentialedSources() {
        for (link in listOf("file:///tmp/file", "content://app/video", "https://u:p@video.example/",
            "https://127.1/a", "https://router.local", "https://[::1]/", "http://video.example",
            "http://127.0.0.1:8080/a")) assertNull(link, PreviewPolicy.create(link, "dash", false))
    }

    @Test fun onlyTheFixtureCanReachItsPort() {
        val fixture = "http://127.0.0.1:8181/"
        val policy = requireNotNull(PreviewPolicy.create(fixture, "hls", true))
        assertTrue(policy.allows((fixture + "chunk").toHttpUrl()))
        assertFalse(policy.allows("http://127.0.0.1:8182/".toHttpUrl()))
        assertFalse(policy.allows(url.toHttpUrl()))
        assertFalse(requireNotNull(PreviewPolicy.create(url, "dash", true)).allows(fixture.toHttpUrl()))
    }

    @Test fun proxyMustBeKnownOff() {
        assertTrue(PreviewPolicy.direct { null })
        assertFalse(PreviewPolicy.direct { "socks5://proxy.example" })
        assertFalse(PreviewPolicy.direct { throw IOException() })
    }

    @Test fun onlyTheLatestTapCanLaunchOnce() {
        val tokens = PreviewTokens()
        assertFalse(tokens.consume(0))
        val expired = tokens.next()
        val current = tokens.next()
        assertFalse(tokens.consume(expired))
        assertTrue(tokens.consume(current))
        assertFalse(tokens.consume(current))
    }

    @Test fun systemProxyCannotBeSkippedOrResolveTheOrigin() {
        val proxy = Proxy(Proxy.Type.HTTP, InetSocketAddress.createUnresolved("proxy.example", 8080))
        assertTrue(PreviewPolicy.directRoute(listOf(Proxy.NO_PROXY)))
        assertFalse(PreviewPolicy.directRoute(listOf(proxy, Proxy.NO_PROXY)))
        assertFalse(PreviewPolicy.directRoute(emptyList()))
        assertFalse(PreviewPolicy.directRoute(null))
    }

    @Test fun liveManifestsAreRejectedBeforeMedia3ProcessesThem() {
        assertThrows(IOException::class.java) { PreviewPolicy.requireVod(live = true) }
        PreviewPolicy.requireVod(live = false)
    }
}
