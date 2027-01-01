package com.maglev.engine.util

import com.maglev.engine.browser.LocalHost
import java.io.IOException
import java.net.IDN
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.MalformedURLException
import java.net.Proxy
import java.net.URL
import java.net.UnknownHostException
import okhttp3.Dns
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient

/**
 * Keeps an outside site from sending Maglev to the user's own network or to the phone itself. Where a request starts is
 * what the user typed or subscribed to: a start on the own network (a NAS, a self-hosted feed) may redirect anywhere, as
 * before. No outside host, the start or a later hop, may redirect to an own-network address.
 */
object OwnNetwork {
    /** Only a refused lookup of the supplied name can suggest a local address. */
    class LocalAddress : UnknownHostException("local address for supplied name")

    /** An outside host redirected to an address on the own network or this phone. */
    class Refused : UnknownHostException("redirect to own network")

    // As many as Android's HttpURLConnection and most browsers follow, so a link that worked before still does.
    private const val MAX_HOPS = 20
    private val REDIRECTS = setOf(300, 301, 302, 303, 307, 308)
    private val PLAIN_HOST = Regex("[A-Za-z0-9._-]+")

    /**
     * True for a local literal or a local-looking name and, when [resolve] is set, for a name that answers with a local
     * address. Behind a proxy [resolve] stays off: a lookup here would reach past it, so only the literal host counts.
     * A failed lookup is not a policy matter: the connection itself fails with an ordinary network error, unless
     * [unresolvedIsOwn] says a name that does not answer is refused too (a host read from someone else's document, kept
     * for later). Fake answers from VPN apps (198.18.0.0/15) are not local addresses.
     */
    fun isOwn(host: String?, resolve: Boolean, unresolvedIsOwn: Boolean = false): Boolean {
        val h = host.orEmpty()
        if (h.isEmpty()) return false
        if (LocalHost.isLanHost(h)) return true
        if (!resolve) return false
        return try {
            InetAddress.getAllByName(h).any { LocalHost.isLanHost(it.hostAddress) }
        } catch (_: Exception) {
            unresolvedIsOwn
        }
    }

    /**
     * The host of [url] as the connection reads it. URL and the HTTP client behind HttpURLConnection parse an address
     * separately, and on a backslash, an escape or look-alike digits they can settle on different hosts: the one judged
     * would not be the one reached. Look-alikes are folded to ASCII here, and what is still unclear is refused.
     */
    fun hostOf(url: URL): String {
        val host = url.host.orEmpty()
        if (url.authority.orEmpty().any { it == '\\' || it <= ' ' }) throw MalformedURLException("unclear host")
        if (host.startsWith("[")) return host
        val ascii = try {
            IDN.toASCII(host, IDN.ALLOW_UNASSIGNED)
        } catch (_: IllegalArgumentException) {
            throw MalformedURLException("unclear host")
        }
        if (!PLAIN_HOST.matches(ascii)) throw MalformedURLException("unclear host")
        return ascii
    }

    /** Only the checked answers reach the socket. Keep the original hostname for TLS and Host. */
    internal fun publicAnswers(addresses: List<InetAddress>): List<InetAddress> {
        if (addresses.isEmpty()) throw UnknownHostException("No address")
        if (addresses.any { LocalHost.isLanHost(it.hostAddress) }) throw Refused()
        return addresses
    }

    private val publicClient by lazy {
        OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .dns(object : Dns {
                override fun lookup(hostname: String) = publicAnswers(Dns.SYSTEM.lookup(hostname))
            })
            .build()
    }

    /** Local access is granted by the supplied address, never by an untrusted DNS answer. */
    internal fun connection(url: URL, proxy: Proxy?, allowOwn: Boolean = false): HttpURLConnection {
        val host = hostOf(url)
        val target = url.toString().toHttpUrlOrNull() ?: throw MalformedURLException("Invalid web address")
        val own = LocalHost.isLanHost(host)
        if (own != LocalHost.isLanHost(target.host) || (own && !allowOwn)) throw Refused()
        // SOCKS resolves names remotely. Do not perform a local lookup or change the configured route.
        if (proxy != null) return url.openConnection(proxy) as HttpURLConnection
        if (own) return url.openConnection() as HttpURLConnection
        return PublicGet(url, target, publicClient)
    }

    /** A web link whose own host is on the own network: what an outside feed must not hand to the downloader. An unclear host counts. */
    fun isOwnLink(link: String, resolve: Boolean): Boolean {
        if (!TorrentFetcher.isWeb(link)) return false
        return try {
            isOwn(hostOf(URL(link)), resolve)
        } catch (_: Exception) {
            true
        }
    }

    /** Only the first lookup concerns the name the user supplied. */
    internal fun checkedStatus(conn: HttpURLConnection, hops: Int): Int = try {
        conn.responseCode
    } catch (e: Refused) {
        if (hops == 0) throw LocalAddress()
        throw e
    }

    /**
     * Opens [start] and follows redirects by hand, so every hop can be judged. Returns the connection that holds the final
     * answer, which the caller reads and disconnects. Only the User-Agent goes out, so no cookie or login of one host ever
     * reaches the next. Like HttpURLConnection itself, a hop that changes between http and https is not followed: the
     * caller sees the 3xx answer. Throws [Refused] for the outside-to-own-network case and IOException past MAX_HOPS.
     */
    fun open(start: String, proxy: Proxy?, timeoutMs: Int): HttpURLConnection {
        var url = URL(start)
        var own = LocalHost.isLanHost(hostOf(url))
        var hops = 0
        while (true) {
            val conn = connection(url, proxy, allowOwn = own)
            try {
                conn.connectTimeout = timeoutMs
                conn.readTimeout = timeoutMs
                conn.instanceFollowRedirects = false
                conn.setRequestProperty("User-Agent", "Maglev")
                if (checkedStatus(conn, hops) !in REDIRECTS) return conn
                val next = conn.getHeaderField("Location")?.let { URL(url, it) }
                if (next == null || !next.protocol.equals(url.protocol, ignoreCase = true)) return conn
                if (++hops > MAX_HOPS) throw IOException("too many redirects")
                val nextOwn = LocalHost.isLanHost(hostOf(next))
                if (!own && nextOwn) throw Refused()
                own = nextOwn
                conn.disconnect()
                url = next
            } catch (e: Throwable) {
                conn.disconnect()
                throw e
            }
        }
    }
}
