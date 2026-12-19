package com.maglev.engine.util

import com.maglev.engine.browser.LocalHost
import java.net.InetAddress
import java.net.URL

/**
 * Validates outbound HTTP(S) fetch targets against loopback, link-local, and private-network destinations,
 * including both literal host checks and DNS resolution of all returned A/AAAA records.
 */
object PublicUrlCheck {
    const val MAX_REDIRECTS = 5
    val REDIRECT_CODES = setOf(301, 302, 303, 307, 308)

    fun isHttpScheme(url: URL): Boolean {
        val scheme = url.protocol.lowercase()
        return scheme == "http" || scheme == "https"
    }

    fun isLocalAddress(addr: InetAddress): Boolean =
        addr.isAnyLocalAddress ||
            addr.isLoopbackAddress ||
            addr.isLinkLocalAddress ||
            addr.isSiteLocalAddress ||
            addr.isMulticastAddress ||
            LocalHost.isLanHost(addr.hostAddress)

    /**
     * Returns true only when [host] is a non-empty, non-LAN host whose resolved DNS records are all public.
     * Rejects unresolvable hosts, LAN hostnames, private/loopback/link-local/multicast literals, and any
     * multi-record host where even one resolved address is private or local.
     */
    fun isAllowedPublicHost(
        host: String?,
        resolver: (String) -> Array<InetAddress> = InetAddress::getAllByName,
    ): Boolean {
        if (host.isNullOrBlank()) return false
        if (LocalHost.isLanHost(host)) return false
        val stripped = host.trim().trimStart('[').trimEnd(']')
        if (stripped.isEmpty()) return false
        val addrs = try {
            resolver(stripped)
        } catch (_: Exception) {
            return false
        }
        if (addrs.isEmpty()) return false
        return addrs.none { isLocalAddress(it) }
    }
}
