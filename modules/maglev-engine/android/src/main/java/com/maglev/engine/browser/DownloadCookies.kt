package com.maglev.engine.browser

import android.content.Context
import android.webkit.CookieManager
import androidx.webkit.CookieManagerCompat
import com.maglev.engine.videosites.signin.Cookie
import com.maglev.engine.videosites.signin.PrivateMarker
import com.maglev.engine.videosites.signin.SignInCookies
import com.maglev.engine.videosites.signin.SignInSites

/**
 * The browser's cookies for a download, each with the scope it was set for, so the engine can send them where the browser
 * would and nowhere else: a cookie for one host stays on it, one set for a whole site reaches its other hosts, a Secure
 * one never goes over plain http.
 *
 * [read] looks at the Default profile's jar. On a phone without WebView profiles that one jar may hold private cookies while
 * the private marker is set, and then nothing is given out. [readPrivate] is for a download from a private tab: it looks at
 * the jar of the private session that tab belongs to, while that session is open (specs/private-download-cookies).
 * Cookies are handed over in memory and never logged or saved.
 */
object DownloadCookies {
    /** More than a few sites ever set. A page that sets thousands must not make a request header no server takes. */
    private const val MAX_COOKIES = 300

    /** Cookies of one scope as one `Cookie` header. [host] has no leading dot; [hostOnly] false means every host below it too. */
    data class Entry(val host: String, val cookie: String, val hostOnly: Boolean, val path: String, val secure: Boolean) {
        fun toMap(): Map<String, Any?> =
            linkedMapOf("host" to host, "cookie" to cookie, "hostOnly" to hostOnly, "path" to path, "secure" to secure)
    }

    /**
     * `{cookie, cookies}` for [urls]: the plain header of the first one, and every entry the jar has for any of them. Null when
     * this WebView can't tell a cookie's scope, so the caller keeps each cookie on the host it asked for.
     *
     * [page]: also the hosts the browser loaded media from on that page ([mediaOf]). Each gets only what the jar holds for
     * it, and only if the stream really asks there.
     */
    fun read(c: Context?, urls: List<String>, page: String? = null): Map<String, Any?>? {
        if (c == null || PrivateMarker.isDirty(c)) return answer("", emptyList())
        if (!SignInCookies.browserSupported()) return null
        return try {
            val cm = WebViewSupport.cookieManager() ?: return null
            scoped(cm, urls, mediaOf(page, MediaHosts.seenOn(page)))
        } catch (_: Throwable) {
            null
        }
    }

    /**
     * The same for a file of a private tab, from the jar of its own private [session] and no other. That session must be
     * open before the read and still be open after it. `closed: true` with no cookies says that it isn't, and
     * `unreadable: true` that it is open but its jar can't be read. The caller must not ask the normal jar instead.
     */
    fun readPrivate(urls: List<String>, page: String?, session: String): Map<String, Any?> {
        if (!sessionOpen(session)) return closed()
        val got = try {
            val media = mediaOf(page, MediaHosts.seenOn(page, session))
            jarOf(session)?.let { if (SignInCookies.browserSupported()) scoped(it, urls, media) else plain(it, urls, media) } ?: unreadable()
        } catch (_: Throwable) {
            unreadable()
        }
        return if (sessionOpen(session)) got else closed()
    }

    /**
     * "Clear this site's data" in a private tab: runs [clear] on the jar of its own private [session]. `closed: true` says that
     * the session is over and `unreadable: true` that its jar can't be reached. Nothing was cleared then, and the caller must
     * not clear the normal jar instead.
     */
    fun clearPrivate(session: String, clear: (CookieManager) -> Int): Map<String, Any?> {
        if (!sessionOpen(session)) return mapOf("removed" to 0, "closed" to true)
        val removed = try {
            jarOf(session)?.let(clear)
        } catch (_: Throwable) {
            null
        }
        if (removed != null) return mapOf("removed" to removed)
        return mapOf("removed" to 0, (if (sessionOpen(session)) "unreadable" else "closed") to true)
    }

    /** True while the private session [session] is open. */
    fun sessionOpen(session: String): Boolean =
        if (PrivateProfiles.isPrivateName(session)) PrivateProfiles.isLive(session) else PrivateMarker.isOpen(session)

    /** The jar of an open private session: its profile's, or the one jar of a phone without profiles. */
    private fun jarOf(session: String): CookieManager? = when {
        PrivateProfiles.isPrivateName(session) -> PrivateProfiles.jarFor(session)
        PrivateMarker.isOpen(session) -> WebViewSupport.cookieManager()
        else -> null
    }

    private fun closed(): Map<String, Any?> = answer("", emptyList()) + ("closed" to true)

    private fun unreadable(): Map<String, Any?> = answer("", emptyList()) + ("unreadable" to true)

    /** [cm]'s cookies with their scope. [media]: see [mediaOf]. */
    private fun scoped(cm: CookieManager, urls: List<String>, media: Map<String, Boolean>): Map<String, Any?> {
        val asked = urls.map { it.trim() }.filter(::isWeb).distinct()
        val more = media.filterKeys { it !in asked }
        val answers = (asked + more.keys).map { it to CookieManagerCompat.getCookieInfo(cm, it) }
        return answer(first(cm, urls), entries(answers, System.currentTimeMillis() / 1000, more.filterValues { it }.keys))
    }

    /** For a WebView that can't tell a cookie's scope: each stays on the host that was asked, and off plain http. */
    private fun plain(cm: CookieManager, urls: List<String>, media: Map<String, Boolean>): Map<String, Any?> {
        val asked = (urls.map { it.trim() }.filter(::isWeb) + media.filterValues { !it }.keys).distinctBy { SignInSites.hostOf(it) }
        val entries = asked.mapNotNull { url ->
            val host = SignInSites.hostOf(url)
            val cookie = cm.getCookie(url)
            if (host == null || cookie.isNullOrEmpty()) null
            else Entry(host, cookie, hostOnly = true, path = "/", secure = url.startsWith("https://", ignoreCase = true))
        }
        return answer(first(cm, urls), entries)
    }

    private fun first(cm: CookieManager, urls: List<String>): String =
        urls.firstOrNull()?.trim()?.takeIf(::isWeb)?.let { cm.getCookie(it) }.orEmpty()

    /**
     * The media addresses of [page] whose cookies may go along; true when only the cookies their site opened to other sites
     * may. A page can make the browser ask any host, and must not reach a session there that the browser held back from it:
     * so a host of another site counts only when the page could use other sites' cookies.
     */
    internal fun mediaOf(page: String?, seen: List<MediaHosts.Seen>): Map<String, Boolean> {
        val home = page?.let { SignInSites.hostOf(it) } ?: return emptyMap()
        val out = LinkedHashMap<String, Boolean>()
        for (s in seen) {
            val same = RegistrableHost.sameSite(home, SignInSites.hostOf(s.url))
            if (isWeb(s.url) && (same || s.others)) out[s.url] = !same
        }
        return out
    }

    /** `SameSite=None; Secure`: the only cookies a browser sends along when another site's page asks. */
    private fun openToOthers(line: String): Boolean {
        val attrs = line.split(';').drop(1).map { it.replace(" ", "").lowercase() }
        return "samesite=none" in attrs && "secure" in attrs
    }

    private fun answer(cookie: String, entries: List<Entry>): Map<String, Any?> =
        mapOf("cookie" to cookie, "cookies" to entries.map { it.toMap() })

    private fun isWeb(url: String): Boolean =
        url.startsWith("https://", ignoreCase = true) || url.startsWith("http://", ignoreCase = true)

    /** One entry per scope from the jar's [answers] (an address and its `getCookieInfo` lines). [nowSec] is epoch seconds. [others]: see [mediaOf]. */
    internal fun entries(answers: List<Pair<String, List<String>>>, nowSec: Long, others: Set<String> = emptySet()): List<Entry> {
        val seen = HashSet<Triple<String, String, String>>()
        val byScope = LinkedHashMap<Triple<String, String, Boolean>, MutableList<String>>()
        for ((url, lines) in answers) {
            val host = SignInSites.hostOf(url) ?: continue
            for (line in lines) {
                if (seen.size >= MAX_COOKIES) break
                if (url in others && !openToOthers(line)) continue
                val k = SignInCookies.parseCookieInfo(line, host) ?: continue
                if (!sendable(k, host, nowSec)) continue
                // Two addresses of one site both list the site's own cookies.
                if (!seen.add(Triple(k.domain, k.path, k.name))) continue
                byScope.getOrPut(Triple(k.domain, k.path, k.secure)) { ArrayList() }.add(k.name + "=" + k.value)
            }
        }
        return byScope.map { (scope, pairs) ->
            val (domain, path, secure) = scope
            Entry(domain.trimStart('.'), pairs.joinToString("; "), !domain.startsWith("."), path, secure)
        }
    }

    /** A cookie that is alive, belongs to [host] and fits in a header: one odd character would make the engine drop the whole line. */
    private fun sendable(k: Cookie, host: String, nowSec: Long): Boolean {
        val domain = k.domain.trimStart('.')
        return k.name.isNotEmpty() && (k.expires == 0L || k.expires > nowSec) &&
            (host == domain || (k.domain.startsWith(".") && host.endsWith("." + domain))) &&
            (k.name + k.value).all { it.code in 0x20..0x7e && it != ';' }
    }
}
