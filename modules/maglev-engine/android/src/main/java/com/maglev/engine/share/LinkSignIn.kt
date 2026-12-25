package com.maglev.engine.share

import android.content.Context
import android.net.Uri
import com.maglev.engine.browser.PrivateProfiles
import com.maglev.engine.browser.WebViewSupport
import com.maglev.engine.videosites.signin.PrivateMarker

/**
 * The sign-in a pasted or shared file link goes out with: the cookies the in-app browser holds for that exact URL
 * (`CookieManager.getCookie(url)` only returns cookies that match that URL's host, path and scheme) and the browser's own
 * user agent, which a clearance cookie is tied to. Without them a file that needs the user's login on that site comes
 * back as Forbidden.
 *
 * Only the Default profile's jar is read. Nothing is read while a private tab is open ([PrivateProfiles.anyOpen]): the link
 * may have been copied or shared from it, and the normal session must not go out with it. On a phone without profiles the
 * private marker says the same, and the one jar may then hold private cookies too. The
 * engine drops the link's cookie on a redirect to another host (`redirect::hop_headers`). Cookie values are never logged.
 */
object LinkSignIn {
    /**
     * `Cookie` and `User-Agent` for [url], or an empty map when the browser holds no cookie for it. [privateNow]: a queue
     * passes what was true when its links were added, so a private tab opened later doesn't sign its links out.
     */
    fun headersFor(c: Context?, url: String, privateNow: Boolean = PrivateProfiles.anyOpen()): Map<String, Any?> {
        if (c == null || !isHttps(url)) return emptyMap()
        val cookie = cookieFor(c, url, privateNow)
        if (cookie.isEmpty()) return emptyMap()
        val out = LinkedHashMap<String, Any?>()
        out["Cookie"] = cookie
        browserUserAgent(c)?.let { out["User-Agent"] = it }
        return out
    }

    /**
     * True while [headersFor] gives nothing because of private browsing: a private view is open, or the one jar may hold its
     * cookies. A link added now stays without the normal session for good, not only on its first check.
     */
    fun heldBack(c: Context?): Boolean = PrivateProfiles.anyOpen() || (c != null && PrivateMarker.isDirty(c))

    /** Only https links: the engine's client has no HSTS, so a cookie must never go out in clear text, and a magnet, file or data link has no site to sign in to. */
    internal fun isHttps(url: String): Boolean {
        val scheme = try { Uri.parse(url.trim()).scheme } catch (_: Exception) { null } ?: return false
        return scheme.equals("https", ignoreCase = true)
    }

    private fun cookieFor(c: Context, url: String, privateNow: Boolean): String = try {
        if (privateNow || PrivateMarker.isDirty(c)) "" else WebViewSupport.cookies(url.trim())
    } catch (_: Throwable) {
        ""
    }

    private fun browserUserAgent(c: Context): String? = try {
        WebViewSupport.userAgent(c)
    } catch (_: Throwable) {
        null
    }
}
