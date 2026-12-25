package com.maglev.engine.browser

import java.net.URI
import java.util.Locale
import java.util.UUID

/** One pending main-frame request. Only the request that passed filtering can produce a retry ticket. */
internal class ArchiveHandoff {
    data class Link(val url: String, val referer: String?, val userAgent: String?)
    class Recovery internal constructor(internal val link: Link)
    private data class Request(val owner: Any, val url: String, val source: String, val index: Int, val started: Long) {
        var deadline: AbortDeadline? = null
    }
    class AbortDeadline(val at: Long)

    private var request: Request? = null
    private var dismissedAt: Long? = null
    private var observed: Link? = null
    private var queued: Recovery? = null
    private data class Ticket(val token: String, val link: Link, val issued: Long)
    private var ticket: Ticket? = null

    @Synchronized
    fun clear() {
        request = null
        dismissedAt = null
        observed = null
        queued = null
        ticket = null
    }

    @Synchronized
    fun arm(owner: Any, url: String, source: String, index: Int, now: Long) {
        clear()
        request = Request(owner, url, source, index, now)
    }

    @Synchronized
    fun allowed(owner: Any, url: String, referer: String?, userAgent: String?): Boolean {
        if (!matches(owner, url) || observed != null) return false
        if (fileName(url) == null) return false
        observed = Link(url, referer?.takeIf { webAddress(it) != null },
            userAgent?.takeIf { it.isNotBlank() && it.none(Char::isISOControl) })
        return true
    }

    @Synchronized
    fun back(owner: Any?, visible: String, index: Int, now: Long): Recovery? {
        val pending = request ?: return null
        if (pending.owner !== owner || pending.source != visible || pending.index - 1 != index ||
            queued != null || ticket != null) return null
        // The actual history change has a short deadline. A filter that finishes later
        // may only confirm that same transition, never extend the time to go back.
        val dismissed = dismissedAt ?: now
        if (dismissed - pending.started !in 0..DISMISS_MS ||
            now - pending.started !in 0..CONFIRM_MS || now < dismissed) return null
        dismissedAt = dismissed
        val link = observed ?: return null
        return Recovery(link).also { queued = it }
    }

    @Synchronized
    fun offer(recovery: Recovery, now: Long): String? {
        if (queued !== recovery) return null
        queued = null
        val pending = request ?: return null
        if (now - pending.started !in 0..CONFIRM_MS) {
            // A delayed offer may run just ahead of the abort timer. Leave that notice pending.
            if (pending.deadline == null) clear()
            return null
        }
        val issued = Ticket(UUID.randomUUID().toString(), recovery.link, now)
        ticket = issued
        return issued.token
    }

    @Synchronized
    fun discard(recovery: Recovery) {
        if (queued === recovery) clear()
    }

    @Synchronized
    fun historyChanged(owner: Any?, visible: String, index: Int) {
        val pending = request ?: return
        if (dismissedAt != null &&
            (pending.owner !== owner || pending.source != visible || pending.index - 1 != index)) clear()
    }

    @Synchronized
    fun take(token: String, owner: Any?, visible: String, index: Int, now: Long): Link? {
        val pending = request ?: return null
        val issued = ticket ?: return null
        if (now - issued.issued !in 0..TICKET_MS) {
            clear()
            return null
        }
        if (issued.token != token || pending.owner !== owner || pending.source != visible ||
            pending.index - 1 != index) return null
        clear()
        return issued.link
    }

    /** A real download uses the ordinary listener, even if an offer was already visible. */
    @Synchronized
    fun listener(owner: Any?, url: String) {
        if (matches(owner, url)) clear()
    }

    /** A delayed notice carries only an identity and time, never a request or its headers. */
    @Synchronized
    fun abortDeadline(owner: Any?, url: String): AbortDeadline? {
        val pending = request ?: return null
        if (!matches(owner, url) || ticket != null || pending.deadline != null) return null
        return AbortDeadline(pending.started + CONFIRM_MS + 1).also { pending.deadline = it }
    }

    @Synchronized
    fun expireAbort(deadline: AbortDeadline, owner: Any?, now: Long): Boolean {
        val pending = request ?: return false
        if (pending.deadline !== deadline || pending.owner !== owner || now < deadline.at || ticket != null) return false
        clear()
        return true
    }

    @Synchronized
    fun preserveAbort(owner: Any?, url: String, now: Long): Boolean {
        val pending = request ?: return false
        // Cancellation can beat the filter thread. Waiting grants no approval and never extends either clock.
        return matches(owner, url) && (observed != null || now - pending.started in 0..CONFIRM_MS)
    }

    @Synchronized
    fun reject(owner: Any?, url: String) {
        if (matches(owner, url)) clear()
    }

    private fun matches(owner: Any?, url: String): Boolean =
        request?.let { it.owner === owner && it.url == url.substringBefore('#') } == true

    companion object {
        const val TICKET_MS = 30_000L
        private const val DISMISS_MS = 1000L
        private const val CONFIRM_MS = 1500L
        /** Pages, and scripts that usually answer with one. */
        private val pages = setOf(
            "html", "htm", "xhtml", "shtml", "php", "phtml", "asp", "aspx", "jsp", "jspx", "do", "action", "cgi", "pl", "cfm",
            // What a page loads or a feed reader opens, and the handlers behind them.
            "json", "jsonp", "xml", "rss", "atom", "js", "mjs", "css", "ashx", "asmx", "axd", "svc",
        )
        /** Common ends of a site's name, for a page about a site ("/site/example.com").
         *  A few are file types too ("model.pt", "backup.tar.br"), and such a file gets no Retry. */
        private val domains = setOf(
            "com", "net", "org", "edu", "gov", "info", "biz", "io", "co", "me", "tv", "gg", "app", "dev", "xyz", "online",
            "site", "shop", "store", "club", "blog", "cloud", "tech", "live", "news",
            "uk", "us", "ca", "au", "nz", "eu", "de", "fr", "es", "it", "nl", "be", "ch", "at", "se", "no", "dk", "fi",
            "ie", "pt", "cz", "gr", "ro", "hu", "ru", "ua", "tr", "in", "cn", "jp", "kr", "tw", "hk", "sg", "id", "br", "mx",
        )
        /** WebView leaves these in a link as the page wrote them, but java.net.URI refuses the whole address. */
        private val refusedByUri = Regex("[\\[\\]\\{\\}|^`]|%(?![0-9A-Fa-f]{2})")

        /**
         * The file name [url] ends in, or null when it names no file. A cancelled request never shows its headers, so
         * the name is all there is to tell a file from a page. Any ending counts as a file type unless it belongs to a
         * page, its data, a site's name or a number, so a page such as "/john.doe" still passes for a file. Retry only
         * opens the address again, so that page would open as a page.
         */
        fun fileName(url: String): String? {
            val address = webAddress(url) ?: return null
            val encoded = address.rawPath.substringAfterLast('/')
            val name = URI.create("/$encoded").path.removePrefix("/")
            if (name.any { it == '/' || it == '\\' || it.isISOControl() }) return null
            return name.takeIf { namesFile(it.lowercase(Locale.ROOT)) }
        }

        private fun namesFile(name: String): Boolean {
            val ext = name.substringAfterLast('.', "")
            if (ext.length !in 1..7 || !ext.all { it in 'a'..'z' || it in '0'..'9' }) return false
            // Digits alone are a version or a page number, except the three that number a split file ("disc.7z.001").
            // A part whose name before the number has no file type ("archive.001") looks like a page and gets no Retry.
            if (ext.all { it in '0'..'9' }) return ext.length == 3 && namesFile(name.substringBeforeLast('.'))
            return ext !in pages && ext !in domains
        }

        private fun webAddress(url: String): URI? {
            val path = url.indexOf('/', url.indexOf("://") + 3)
            val readable = if (path < 0) url else url.substring(0, path) +
                refusedByUri.replace(url.substring(path)) { "%%%02X".format(Locale.ROOT, it.value[0].code) }
            val uri = try { URI(readable) } catch (_: java.net.URISyntaxException) { return null }
            return uri.takeIf {
                (it.scheme.equals("http", true) || it.scheme.equals("https", true)) &&
                    it.host != null && it.rawUserInfo == null
            }
        }
    }
}
