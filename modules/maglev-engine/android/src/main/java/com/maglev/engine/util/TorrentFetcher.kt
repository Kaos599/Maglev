package com.maglev.engine.util

import android.content.Context
import com.maglev.engine.browser.LocalHost
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.Authenticator
import java.net.HttpURLConnection
import java.net.IDN
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MalformedURLException
import java.net.PasswordAuthentication
import java.net.Proxy
import java.net.URL

/** Downloads `http://` and `https://` .torrent files in Kotlin, so a link can be read once and that one copy used for both its hash and its add. */
object TorrentFetcher {
    private const val TIMEOUT_MS = 30_000
    private const val MAX_BYTES = 10 * 1024 * 1024
    private const val KEEP_MS = 7L * 24 * 3600 * 1000
    private const val MAX_REDIRECTS = 10
    private val REDIRECT_CODES = setOf(301, 302, 303, 307, 308)

    fun isHttps(source: String): Boolean =
        source.startsWith("https://", ignoreCase = true) && !source.startsWith("magnet:", ignoreCase = true)

    /** A plain web address the core would otherwise fetch itself, once per call: https, or http as the single Add screen takes it. */
    fun isWeb(source: String): Boolean = isHttps(source) || source.startsWith("http://", ignoreCase = true)

    /** A SOCKS5 proxy with the login its address carries, if any. */
    class Socks(val proxy: Proxy, val login: PasswordAuthentication?)

    /**
     * Reads the saved `socks5://[user:pass@]host:port` address. Null when there is no proxy; a failure envelope when one is
     * saved but cannot be read, so a fetch never goes out directly past a proxy the user turned on.
     */
    fun socksFrom(proxyUrl: String?): Pair<Socks?, Map<String, Any?>?> {
        val raw = proxyUrl?.trim().orEmpty()
        if (raw.isEmpty()) return null to null
        val bad = null to Json.failure("NETWORK", "The proxy address could not be read.")
        val rest = raw.substringAfter("://", "")
        if (rest.isEmpty()) return bad
        val hostPort = rest.substringAfterLast('@')
        val host = hostPort.substringBeforeLast(':', "")
        val port = hostPort.substringAfterLast(':', "").toIntOrNull()
        if (host.isEmpty() || port == null || port !in 1..65535) return bad
        val creds = if (rest.contains('@')) rest.substringBeforeLast('@') else null
        val login = creds?.let {
            // The proxy login is stored percent-encoded or plain; either way the part before the first ':' is the user.
            PasswordAuthentication(java.net.URLDecoder.decode(it.substringBefore(':'), "UTF-8"), java.net.URLDecoder.decode(it.substringAfter(':', ""), "UTF-8").toCharArray())
        }
        // Unresolved, so the proxy looks the name up and the lookup does not leave the phone directly.
        return Socks(Proxy(Proxy.Type.SOCKS, InetSocketAddress.createUnresolved(host, port)), login) to null
    }

    /** Returns the absolute path of the saved file, or a failure envelope. Goes through [socks] when the user has a proxy on. */
    fun fetch(context: Context, url: String, socks: Socks? = null): Pair<String?, Map<String, Any?>?> {
        if (socks?.login == null) return fetchNow(context, url, socks)
        // The login is handed over through the process-wide authenticator, so one proxied fetch at a time may set it.
        synchronized(authLock) {
            Authenticator.setDefault(object : Authenticator() {
                override fun getPasswordAuthentication(): PasswordAuthentication? =
                    if (requestorType == Authenticator.RequestorType.SERVER && requestingProtocol?.startsWith("SOCKS", ignoreCase = true) == true) socks.login else null
            })
            try {
                return fetchNow(context, url, socks)
            } finally {
                Authenticator.setDefault(null)
            }
        }
    }

    private val authLock = Any()

    private fun fetchNow(context: Context, url: String, socks: Socks?): Pair<String?, Map<String, Any?>?> =
        fetchToDir(context.cacheDir, url, socks)

    /**
     * Validates [target] before any connection is opened. Rejects non-HTTP(S) schemes, unclear hosts, and any host matched
     * by [LocalHost.isLanHost]. When [socks] is null, also resolves the host and rejects any local/private/loopback/
     * link-local/multicast/ULA/CGNAT IP. Behind a SOCKS5 proxy, skips local DNS resolution so lookups do not leak past it.
     */
    private fun validateTarget(
        target: URL,
        socks: Socks?,
        resolveHost: (String) -> Array<InetAddress>,
    ): Map<String, Any?>? {
        val scheme = target.protocol.lowercase()
        if (scheme != "http" && scheme != "https") {
            return Json.failure("INVALID_SOURCE", "That link is not a valid web address.")
        }
        if (target.authority.orEmpty().any { it == '\\' || it <= ' ' }) {
            return Json.failure("INVALID_SOURCE", "That link is not valid.")
        }
        val rawHost = target.host.orEmpty()
        if (rawHost.isBlank()) {
            return Json.failure("INVALID_SOURCE", "That link is not valid.")
        }
        val host = if (rawHost.startsWith("[")) {
            rawHost
        } else {
            try {
                IDN.toASCII(rawHost, IDN.ALLOW_UNASSIGNED)
            } catch (_: IllegalArgumentException) {
                return Json.failure("INVALID_SOURCE", "That link is not valid.")
            }
        }
        if (LocalHost.isLanHost(host)) {
            return Json.failure("INVALID_SOURCE", "Links to this phone or your local network cannot be fetched.")
        }
        if (socks == null) {
            val lookupHost = host.trimStart('[').trimEnd(']')
            val addrs = resolveHost(lookupHost)
            if (addrs.any(LocalHost::isLocalAddress)) {
                return Json.failure("INVALID_SOURCE", "Links to this phone or your local network cannot be fetched.")
            }
        }
        return null
    }

    internal fun fetchToDir(
        cacheDir: File,
        url: String,
        socks: Socks? = null,
        resolveHost: (String) -> Array<InetAddress> = InetAddress::getAllByName,
        openConn: ((URL, Socks?) -> HttpURLConnection)? = null,
    ): Pair<String?, Map<String, Any?>?> {
        var conn: HttpURLConnection? = null
        try {
            val deadline = System.currentTimeMillis() + TIMEOUT_MS
            var currentUrl = URL(url)
            var redirects = 0
            while (true) {
                validateTarget(currentUrl, socks, resolveHost)?.let { return null to it }
                val remaining = (deadline - System.currentTimeMillis()).toInt()
                if (remaining <= 0) return null to Json.failure("NETWORK", "The download took too long.")
                val opened = (openConn?.invoke(currentUrl, socks)
                    ?: (if (socks != null) currentUrl.openConnection(socks.proxy) else currentUrl.openConnection()) as HttpURLConnection).apply {
                    connectTimeout = remaining.coerceAtMost(TIMEOUT_MS)
                    readTimeout = remaining.coerceAtMost(TIMEOUT_MS)
                    // Follow redirects manually so every hop is checked against host, DNS, and scheme rules.
                    instanceFollowRedirects = false
                    setRequestProperty("User-Agent", "Maglev")
                }
                conn = opened
                val code = opened.responseCode
                if (code in REDIRECT_CODES) {
                    val location = opened.getHeaderField("Location")?.trim()
                    opened.disconnect()
                    conn = null
                    if (location.isNullOrEmpty()) {
                        return null to Json.failure("NETWORK", "The server answered with error $code.")
                    }
                    if (++redirects > MAX_REDIRECTS) {
                        return null to Json.failure("NETWORK", "Too many redirects.")
                    }
                    val nextUrl = URL(currentUrl, location)
                    val nextScheme = nextUrl.protocol.lowercase()
                    if (nextScheme != "http" && nextScheme != "https") {
                        return null to Json.failure("INVALID_SOURCE", "That redirect target is not a valid web address.")
                    }
                    if (currentUrl.protocol.equals("https", ignoreCase = true) && nextScheme == "http") {
                        return null to Json.failure("INVALID_SOURCE", "Refused an insecure redirect from HTTPS to HTTP.")
                    }
                    currentUrl = nextUrl
                    continue
                }
                if (code !in 200..299) return null to Json.failure("NETWORK", "The server answered with error $code.")
                val out = ByteArrayOutputStream()
                val buf = ByteArray(16 * 1024)
                opened.inputStream.use { input ->
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        if (out.size() > MAX_BYTES) return null to Json.failure("INVALID_SOURCE", "That file is too large to be a torrent.")
                        if (System.currentTimeMillis() > deadline) return null to Json.failure("NETWORK", "The download took too long.")
                    }
                }
                val bytes = out.toByteArray()
                if (bytes.isEmpty() || bytes[0] != 'd'.code.toByte()) {
                    return null to Json.failure("INVALID_SOURCE", "That link is not a torrent file.")
                }
                val dir = File(cacheDir, "torrents").also { it.mkdirs() }
                prune(dir)
                val f = File(dir, "${url.hashCode().toUInt()}-${System.currentTimeMillis()}.torrent")
                f.writeBytes(bytes)
                return f.absolutePath to null
            }
        } catch (e: java.net.SocketTimeoutException) {
            return null to Json.failure("NETWORK", "The server took too long to answer.")
        } catch (e: MalformedURLException) {
            return null to Json.failure("INVALID_SOURCE", "That link is not valid.")
        } catch (e: Exception) {
            return null to Json.failure("NETWORK", "Could not download the torrent file.")
        } finally {
            conn?.disconnect()
        }
    }

    private fun prune(dir: File) {
        val cutoff = System.currentTimeMillis() - KEEP_MS
        dir.listFiles()?.forEach { if (it.lastModified() < cutoff) it.delete() }
    }
}
