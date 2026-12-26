package com.maglev.engine.browser

/**
 * What the blocker judges a tab by: the page it shows, the visit's exemption and whether the page is private. One immutable
 * value, so a request thread that reads it once never mixes two pages. The view only stores what the functions here
 * return, on the main thread (model: specs/filter-lists/PageBlocking.tla). Pure Kotlin, for the JVM tests.
 */
internal data class PageState(
    val host: String? = null,
    /** The document's address, without a guess: null while a new WebView is blank. */
    val docUrl: String? = null,
    /** "Reload without blocking": the site (registrable domain) this visit skips blocking for, or null. */
    val exemptSite: String? = null,
    /** The page was loaded in private browsing, or the tab is private now. */
    val privatePage: Boolean = false,
) {
    /** `http` or `https`, for the source the lists judge a question of the page by. */
    val scheme: String
        get() = docUrl?.substringBefore("://", "")?.lowercase()?.takeIf { it == "http" || it == "https" } ?: "https"

    /** The tab shows [host] now: a commit, a redirect or a history change. Another site ends the visit's exemption. */
    fun shows(host: String?, url: String?): PageState =
        copy(host = host, docUrl = url, exemptSite = exemptSite?.takeIf { RegistrableHost.sameSite(host, it) })

    /** A load starts in a tab whose private setting is [privateTab]. */
    fun starts(host: String?, url: String?, privateTab: Boolean): PageState = shows(host, url).copy(privatePage = privateTab)

    /**
     * What a question that comes now is judged by, while the page at [url] on [host] is the one WebView asked for last. A new
     * WebView holds no page until the page's start reaches the view on the main thread, and a quick page has asked for its
     * scripts and frames by then. No other page can be asking there, so that one counts already.
     */
    fun whileLoading(host: String?, url: String): PageState = if (docUrl == null) shows(host, url) else this

    /** You asked for this visit to [site] without blocking, or for blocking again (null). */
    fun exempted(site: String?): PageState = copy(exemptSite = site)

    /**
     * The tab turned private ([on]) or stopped being private. An exemption asked for in one kind of tab never holds in the
     * other. The page on screen stays private until another one starts, even when the setting is off already.
     */
    fun privateChanged(on: Boolean): PageState = copy(exemptSite = null, privatePage = on || privatePage)

    /**
     * A new, blank WebView takes the old one's place: after a crash, or for another look. The visit isn't over, so its
     * exemption stays: the reload that follows shows the site the way you asked for.
     */
    fun newWebView(): PageState = PageState(exemptSite = exemptSite, privatePage = privatePage)

    /** The tab has no page any more, and no visit. */
    fun forgotten(): PageState = PageState(privatePage = privatePage)

    companion object {
        /**
         * The address Reload opens once the page at [shown] has crashed, or null for the tab's own. An empty [shown] is a view
         * still blank from the last crash, so what was kept then ([before]) stays.
         */
        fun toReopen(shown: String, before: String?): String? = when {
            shown.isEmpty() -> before
            shown.startsWith("https://", ignoreCase = true) || shown.startsWith("http://", ignoreCase = true) -> shown
            else -> null
        }
    }
}
