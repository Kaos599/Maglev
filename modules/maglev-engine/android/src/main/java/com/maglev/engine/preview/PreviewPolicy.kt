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
        fun requireVod(live: Boolean) {
            if (live) throw IOException("Live preview unavailable")
        }

        fun directRoute(routes: List<Proxy>?): Boolean =
            !routes.isNullOrEmpty() && routes.all { it.type() == Proxy.Type.DIRECT }

        fun create(url: String, kind: String, debug: Boolean): PreviewPolicy? {
            if (kind != "dash" && kind != "hls") return null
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
