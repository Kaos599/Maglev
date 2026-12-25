package com.maglev.engine.browser

/**
 * Which address a sign-in request belongs to. WebView hands over a host and a realm, never an address, so the view
 * works it out from the page it is loading and the page still on screen. No Android types.
 */
object HttpAuthRules {
    private val web = Regex("^(https?)://([^/?#]*)", RegexOption.IGNORE_CASE)

    /** `scheme://host[:port]` of a web address, without the default port. Null for anything else or with a user name in it. */
    fun originOf(url: String?): String? {
        val m = web.find(url ?: return null) ?: return null
        val scheme = m.groupValues[1].lowercase()
        val authority = m.groupValues[2].lowercase()
        if (authority.isEmpty() || '@' in authority) return null
        // The colon that starts the port comes after an IPv6 address's closing bracket.
        val colon = authority.indexOf(':', authority.lastIndexOf(']') + 1)
        val host = if (colon < 0) authority else authority.substring(0, colon)
        val port = if (colon < 0) "" else authority.substring(colon + 1)
        if (host.isEmpty()) return null
        val usual = if (scheme == "https") "443" else "80"
        return if (port.isEmpty() || port == usual) "$scheme://$host" else "$scheme://$host:$port"
    }

    fun sameOrigin(a: String?, b: String?): Boolean {
        val origin = originOf(a) ?: return false
        return origin == originOf(b)
    }

    /** The fragment never reaches the server, and WebView reports it in some callbacks and not in others. */
    fun sameAddress(a: String?, b: String?): Boolean =
        a != null && b != null && a.substringBefore('#') == b.substringBefore('#')

    /**
     * May a sign-in request that arrives while [url] loads be taken as [url]'s own? [page] is the document whose
     * scripts can still run, null in a tab that has shown nothing yet. A page of another origin can send requests to
     * another port or to plain http on the same host, and those requests look the same from here.
     */
    fun canAnswer(page: String?, url: String?): Boolean =
        originOf(url) != null && (page == null || sameOrigin(page, url))
}
