package com.maglev.engine.browser.passwords.file

import com.maglev.engine.browser.HttpAuthRules
import com.maglev.engine.browser.LocalHost
import java.net.IDN

/** What one address in a password file is good for. */
internal sealed class FileAddress {
    /** An https site as scheme, host and port: the only kind Maglev saves for. */
    class Site(val origin: String) : FileAddress()

    /** Not used. [label] is safe to show: the site of a plain http address, the package name of an app, else empty. */
    class Refused(val reason: LeftOutReason, val label: String = "") : FileAddress()
}

/** Reads the address column of a password file. No Android types, and nothing is looked up. */
internal object FileAddresses {
    private const val HTTPS = "https://"
    private const val HTTP = "http://"

    /** The longest host name DNS allows, with room for a closing dot. */
    private const val MAX_HOST = 254

    private val scheme = Regex("^[a-z][a-z0-9+.-]*://", RegexOption.IGNORE_CASE)
    private val nextAddress = Regex(",(?=\\s*[a-z][a-z0-9+.-]*://)", RegexOption.IGNORE_CASE)
    private val plainHost = Regex("[a-z0-9_-]+(\\.[a-z0-9_-]+)*\\.?")
    private val appSchemes = listOf("android://", "androidapp://", "iosapp://")

    /**
     * Sharp s (small and capital), the Greek final sigma and the two invisible joiners. Java follows the older rules for
     * international names, which turn these into other letters or drop them. Browsers keep them, so the same name would
     * lead to somebody else's site.
     */
    private val readDifferently = setOf(0xDF, 0x1E9E, 0x3C2, 0x200C, 0x200D)

    fun read(raw: String): FileAddress {
        val text = raw.trim()
        if (text.isEmpty()) return FileAddress.Refused(LeftOutReason.NO_ADDRESS)
        appSchemes.firstOrNull { text.startsWith(it, ignoreCase = true) }?.let {
            // Google writes android://<signature>@<package>/, Bitwarden androidapp://<package>.
            val name = text.substring(it.length).substringBefore('/').substringAfterLast('@')
            return FileAddress.Refused(LeftOutReason.APP, name)
        }
        val named = scheme.containsMatchIn(text)
        val site = secureOrigin(if (named) HTTPS + text.substringAfter("://") else HTTPS + text)
        if (named && text.startsWith(HTTP, ignoreCase = true)) {
            return FileAddress.Refused(LeftOutReason.HTTP, HttpAuthRules.originOf(text)?.takeIf { site != null } ?: "")
        }
        if (site == null || (named && !text.startsWith(HTTPS, ignoreCase = true))) {
            return FileAddress.Refused(LeftOutReason.NOT_A_SITE)
        }
        if (!named) {
            // Password apps allow a bare "example.com". Taken as https, since the password then never goes out in the
            // clear. A single word is a name, not an address, and a home device answers on http.
            val host = hostOf(site)
            if ('.' !in host) return FileAddress.Refused(LeftOutReason.NOT_A_SITE)
            if (LocalHost.isLanHost(host)) return FileAddress.Refused(LeftOutReason.HTTP, HTTP + site.removePrefix(HTTPS))
        }
        return FileAddress.Site(site)
    }

    /** Bitwarden writes all the addresses of one entry into one CSV cell with commas between them. A comma in a path stays. */
    fun split(cell: String): List<String> = cell.split(nextAddress).flatMap { part ->
        val authority = part.substringAfter("://").substringBefore('/').substringBefore('?').substringBefore('#')
        if (',' in authority) part.split(',') else listOf(part)
    }.filter { it.isNotBlank() }

    /** With and without www is one site; every other host, and every other port, is its own. */
    fun siteKey(origin: String): String {
        val rest = origin.removePrefix(HTTPS)
        val bare = rest.removePrefix("www.")
        return HTTPS + if (bare != rest && '.' in bare) bare else rest
    }

    /** The host of an origin, without the port. */
    fun hostOf(origin: String): String {
        val authority = origin.substringAfter("://")
        val colon = authority.indexOf(':', authority.lastIndexOf(']') + 1)
        return if (colon < 0) authority else authority.substring(0, colon)
    }

    /** The https origin as WebView writes it, or null for a host or port no browser would open. */
    private fun secureOrigin(url: String): String? {
        val origin = HttpAuthRules.originOf(url) ?: return null
        val written = hostOf(origin)
        val host = asciiHost(written) ?: return null
        val port = origin.removePrefix(HTTPS).substring(written.length)
        if (port.isEmpty()) return HTTPS + host
        val digits = port.substring(1)
        if (digits.length > 5 || !digits.all { it in '0'..'9' }) return null
        val number = digits.toInt()
        return when (number) {
            443 -> HTTPS + host
            in 1..65535 -> HTTPS + host + ":" + number
            else -> null
        }
    }

    private fun asciiHost(host: String): String? {
        if (host.length > MAX_HOST) return null
        if (host.startsWith("[")) {
            val inside = host.removePrefix("[").removeSuffix("]")
            return host.takeIf { host.endsWith("]") && '%' !in inside && LocalHost.parseV6(inside) != null }
        }
        val ascii = if (host.all { it.code < 128 }) host else {
            if (host.any { it.code in readDifferently }) return null
            try {
                IDN.toASCII(host).lowercase()
            } catch (_: IllegalArgumentException) {
                return null
            }
        }
        return ascii.takeIf { it.length <= MAX_HOST && plainHost.matches(it) }
    }
}
