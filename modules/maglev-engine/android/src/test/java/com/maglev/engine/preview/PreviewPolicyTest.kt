package com.maglev.engine.preview

import androidx.media3.common.ParserException
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.hls.playlist.HlsPlaylistParser
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy

class PreviewPolicyTest {
    private val url = "https://video.example/watch?sig=abc"

    @Test fun onlyDemoteTheStalledGoldfishDecoderWhenAndroidHevcIsAvailable() {
        val emulator = "c2.goldfish.hevc.decoder"
        val android = "c2.android.hevc.decoder"
        val hardware = "c2.vendor.hevc.decoder"
        val withAlternative = listOf(hardware, emulator, android)
        assertEquals(listOf(hardware, android, emulator), previewDecoderOrder(withAlternative) { it })
        assertEquals(listOf(hardware, emulator, android), withAlternative)
        for (original in listOf(
            emptyList(), listOf(emulator), listOf(emulator, hardware), listOf(android, emulator),
            listOf(hardware, android), listOf("c2.goldfish.avc.decoder", "c2.android.avc.decoder"),
        )) assertSame(original, previewDecoderOrder(original) { it })
    }

    @Test fun acceptsSupportedKindsAndPublicCdnSegments() {
        for (kind in listOf("hls", "dash", "smooth")) {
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

    @Test fun aCdnMustResolveOnlyToPublicAddresses() {
        val policy = requireNotNull(PreviewPolicy.create(url, "hls", false))
        val public = InetAddress.getByName("8.8.8.8")
        assertTrue(policy.publicAddresses(listOf(public)))
        for (address in listOf("127.0.0.1", "10.0.0.1", "169.254.1.1", "::1", "fd00::1", "224.0.0.1")) {
            assertFalse(address, policy.publicAddresses(listOf(public, InetAddress.getByName(address))))
        }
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

    @Test fun smoothPreviewRequiresClearFiniteMedia() {
        PreviewPolicy.requireSmoothVod(live = false, hasProtection = false, durationUs = 3_000_000L)
        assertThrows(IOException::class.java) { PreviewPolicy.requireSmoothVod(true, false, 3_000_000L) }
        assertThrows(IOException::class.java) { PreviewPolicy.requireSmoothVod(false, true, 3_000_000L) }
        for (duration in listOf(0L, Long.MIN_VALUE + 1)) {
            assertThrows(IOException::class.java) { PreviewPolicy.requireSmoothVod(false, false, duration) }
        }
    }

    @Test fun dynamicDashIsRejectedBeforeMedia3ProcessesIt() {
        assertThrows(IOException::class.java) { PreviewPolicy.requireStaticDash(dynamic = true) }
        PreviewPolicy.requireStaticDash(dynamic = false)
    }

    @Test fun livePolicySpansMasterAlternateTracksAndFinalRefresh() {
        val key = """#EXT-X-KEY:METHOD=AES-128,URI="key.bin""""
        val live = HlsPreviewSession()
        live.check(emptyList(), live = true, drm = false)
        live.check(listOf("#EXT-X-ENDLIST"), live = false, drm = false)
        assertThrows(IOException::class.java) { live.check(listOf(key, "#EXT-X-ENDLIST"), live = false, drm = false) }

        val master = HlsPreviewSession()
        master.check(listOf(key.replace("X-KEY", "X-SESSION-KEY")), live = false, drm = false)
        assertThrows(IOException::class.java) { master.check(emptyList(), live = true, drm = false) }
        assertThrows(IOException::class.java) {
            live.check(emptyList(), live = false, drm = false, inheritedKey = true)
        }
        val finite = HlsPreviewSession()
        finite.check(listOf(key), live = false, drm = false)
    }

    @Test fun malformedOrMixedPlaylistsCannotMasqueradeAsLive() {
        for (tags in listOf(
            listOf("#EXT-X-ENDLIST-OTHER"),
            listOf("#EXT-X-ENDLIST:INVALID"),
            listOf("#EXT-X-PLAYLIST-TYPE:VOD", "#EXTINF:1,"),
            listOf("#EXT-X-STREAM-INF:BANDWIDTH=1", "#EXTINF:2,"),
            listOf("#EXT-X-TARGETDURATION:3", "#EXT-X-MEDIA:TYPE=AUDIO"),
        )) assertThrows(IOException::class.java) {
            HlsPreviewSession().check(tags, live = true, drm = false)
        }
        HlsPreviewSession().check(listOf("#EXT-X-PLAYLIST-TYPE:EVENT", "#EXT-X-PART:DURATION=0.5"), live = true, drm = false)
        HlsPreviewSession().check(listOf("#EXT-X-PLAYLIST-TYPE:VOD", "#EXT-X-ENDLIST"), live = false, drm = false)
    }

    @UnstableApi
    @Test fun parserPreservesRecoverableRefreshSignalsAndRejectsMissingHistory() {
        val refresh = HlsPlaylistParser.DeltaUpdateException()
        assertSame(refresh, assertThrows(IOException::class.java) {
            parsePreviewPlaylist { throw refresh }
        })
        for (error in listOf(IllegalStateException(), NumberFormatException(), IndexOutOfBoundsException())) {
            assertThrows(ParserException::class.java) { parsePreviewPlaylist { throw error } }
        }
    }

    @Test fun clearHlsCanReloadAndEndWithoutChangingPlayers() {
        val session = HlsPreviewSession()
        session.check(listOf("#EXT-X-STREAM-INF:BANDWIDTH=123"), live = false, drm = false)
        session.check(listOf("#EXT-X-MEDIA-SEQUENCE:9"), live = true, drm = false)
        session.check(listOf("#EXT-X-KEY:METHOD=NONE"), live = true, drm = false)
        session.check(listOf("#EXT-X-ENDLIST"), live = false, drm = false)
    }

    @Test fun wholeSegmentKeysRemainAvailableOnlyForFiniteHls() {
        val key = """#EXT-X-KEY:METHOD=AES-128,URI="key.bin""""
        HlsPreviewSession().check(listOf(key), live = false, drm = false)
        assertThrows(IOException::class.java) { HlsPreviewSession().check(listOf(key), live = true, drm = false) }
    }

    @Test fun finiteKeysUseAttributesNotUriText() {
        val key = """#EXT-X-KEY:URI="a,KEYFORMAT=foo",METHOD=AES-128,KEYFORMAT="identity""""
        HlsPreviewSession().check(listOf(key), live = false, drm = false)
        for (tag in listOf(
            """#EXT-X-KEY:METHOD=SAMPLE-AES,URI="a,METHOD=AES-128"""",
            """#EXT-X-KEY:METHOD=AES-128,KEYFORMAT="other",KEYFORMAT="identity"""",
            """#EXT-X-KEY:METHOD=AES-128,METHOD=SAMPLE-AES""",
            """#EXT-X-KEY:URI="a,METHOD=AES-128""""
        )) assertThrows(IOException::class.java) { HlsPreviewSession().check(listOf(tag), live = false, drm = false) }
    }

    @Test fun protectionOnAMasterOrLaterRefreshStopsPlayback() {
        for (live in listOf(false, true)) {
            assertThrows(IOException::class.java) { HlsPreviewSession().check(emptyList(), live, drm = true) }
            for (tag in listOf(
                "#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES",
                "#EXT-X-KEY:METHOD=SAMPLE-AES-CTR",
                """#EXT-X-KEY:METHOD=AES-128,KEYFORMAT="com.apple.streamingkeydelivery""""
            )) assertThrows(IOException::class.java) { HlsPreviewSession().check(listOf(tag), live, drm = false) }
        }
    }
}
