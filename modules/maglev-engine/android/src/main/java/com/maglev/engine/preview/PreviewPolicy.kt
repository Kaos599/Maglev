package com.maglev.engine.preview

import com.maglev.engine.browser.LocalHost
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.io.IOException
import java.net.InetAddress
import java.net.Proxy

/** Dismissing a sheet retires its pending launch, even while the async module queue is busy. */
internal class PreviewTokens {
    private var generation = 0
    private var pending = false

    @Synchronized fun next(): Int {
        pending = true
        return ++generation
    }

    @Synchronized fun consume(token: Int): Boolean {
        if (!pending || generation != token) return false
        pending = false
        return true
    }
}

/** Every playlist, key and segment follows the same network rules as the first manifest. */
internal class PreviewPolicy private constructor(val source: HttpUrl, val kind: String, private val fixture: Boolean) {
    companion object {
        fun requireStaticDash(dynamic: Boolean) {
            if (dynamic) throw IOException("Dynamic DASH preview unavailable")
        }

        /** Smooth Streaming preview is limited to clear, on-demand presentations. */
        fun requireSmoothVod(live: Boolean, hasProtection: Boolean, durationUs: Long) {
            if (live || hasProtection || durationUs <= 0L) throw IOException("Unsupported Smooth Streaming preview")
        }

        fun directRoute(routes: List<Proxy>?): Boolean =
            !routes.isNullOrEmpty() && routes.all { it.type() == Proxy.Type.DIRECT }

        fun create(url: String, kind: String, debug: Boolean): PreviewPolicy? {
            if (kind != "dash" && kind != "hls" && kind != "smooth") return null
            val source = url.toHttpUrlOrNull() ?: return null
            val fixture = debug && source.host == "127.0.0.1" && source.scheme == "http"
            return PreviewPolicy(source, kind, fixture).takeIf { it.allows(source) }
        }

        /** An incomplete proxy must fail closed just like a configured one. */
        fun direct(proxy: () -> String?): Boolean = try {
            proxy() == null
        } catch (_: Exception) {
            false
        }
    }

    fun allows(url: HttpUrl): Boolean {
        if (url.username.isNotEmpty() || url.password.isNotEmpty()) return false
        if (fixture) return url.host == source.host && url.scheme == source.scheme && url.port == source.port
        return url.isHttps && !LocalHost.isLanHost(url.host)
    }

    /** Check the actual addresses used to connect, including mixed public and private DNS answers. */
    fun publicAddresses(addresses: List<InetAddress>): Boolean = addresses.all {
        if (fixture) it.hostAddress == "127.0.0.1" else !it.isMulticastAddress && !LocalHost.isLanHost(it.hostAddress)
    }
}

/** A final ENDLIST or an alternate track cannot drop the clear-only rule for a live presentation. */
internal class HlsPreviewSession {
    private var sawLive = false
    private var sawKey = false

    /** Unknown key formats can be ignored by the parser. Check the original tags on every refresh. */
    @Synchronized
    fun check(tags: List<String>, live: Boolean, drm: Boolean, inheritedKey: Boolean = false) {
        sawLive = sawLive || live
        sawKey = sawKey || inheritedKey
        if (drm) throw IOException("Protected playlist")
        var masterTags = false
        var mediaTags = false
        for (tag in tags) {
            when {
                tag.startsWith("#EXT-X-ENDLIST") && tag != "#EXT-X-ENDLIST" ->
                    throw IOException("Invalid playlist ending")
                live && tag == "#EXT-X-PLAYLIST-TYPE:VOD" ->
                    throw IOException("Incomplete video playlist")
                tag.startsWith("#EXT-X-STREAM-INF:") || tag.startsWith("#EXT-X-MEDIA:") ||
                    tag.startsWith("#EXT-X-I-FRAME-STREAM-INF:") -> masterTags = true
                tag.startsWith("#EXTINF:") || tag.startsWith("#EXT-X-TARGETDURATION:") ||
                    tag.startsWith("#EXT-X-PART:") || tag == "#EXT-X-ENDLIST" -> mediaTags = true
            }
            if (masterTags && mediaTags) throw IOException("Mixed playlist types")
            if (!tag.startsWith("#EXT-X-KEY") && !tag.startsWith("#EXT-X-SESSION-KEY")) continue
            if (tag == "#EXT-X-KEY:METHOD=NONE") continue
            sawKey = true
            if (!isWholeSegmentKey(tag)) throw IOException("Unsupported playlist key")
        }
        if (sawLive && sawKey) throw IOException("Encrypted live playlist")
    }

    /** Quoted URIs can contain commas and text resembling another key attribute. */
    private fun isWholeSegmentKey(tag: String): Boolean {
        var start = tag.indexOf(':') + 1
        if (start == 0) return false
        var quoted = false
        var method = false
        var format = false
        for (i in start..tag.length) {
            if (i < tag.length) {
                if (tag[i] == '"') quoted = !quoted
                if (quoted || tag[i] != ',') continue
            }
            val field = tag.substring(start, i)
            when (field.substringBefore('=')) {
                "METHOD" -> {
                    if (method || field != "METHOD=AES-128") return false
                    method = true
                }
                "KEYFORMAT" -> {
                    if (format || field != "KEYFORMAT=\"identity\"") return false
                    format = true
                }
            }
            start = i + 1
        }
        return method && !quoted
    }
}
