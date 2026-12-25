package com.maglev.engine.browser

/**
 * When one tab takes cookies from other sites: only on a site with "Allow cookies from other sites" on, or on every site
 * when nothing is blocked. WebView has one switch per tab and reports a page start only after the page's first requests
 * may have left, so the switch moves when a navigation begins and is taken back when no page comes of it.
 *
 * Main thread only. [onChange] sets the tab's switch, [later] runs a task after a number of milliseconds.
 */
internal class SiteCookies(
    private val later: (Long, () -> Unit) -> Unit,
    private val onChange: (Boolean) -> Unit,
) {
    private class Going(val address: String?, val host: String?)

    private var blockAll = true
    private var hosts: List<String> = emptyList()
    private var shown: String? = null
    private var going: Going? = null
    // Where the last approved navigation went, kept after its page started.
    private var lastAddress: String? = null

    // Leaving a blocked page for an allowed site opens the switch over the blocked page for a moment. That time is
    // limited, and counted once until another site is shown, so a site that never answers can't be used to keep it open.
    private var spent = false
    private var timer: Any? = null

    /** The tab takes cookies from other sites now. */
    var open = false
        private set

    fun setBlockAll(value: Boolean) {
        blockAll = value
        update()
    }

    fun setHosts(list: List<String>) {
        hosts = list.map { it.trim().lowercase().trim('.') }.filter { it.isNotEmpty() }
        update()
    }

    /** A navigation Maglev approved is about to start. */
    fun begin(url: String?) {
        lastAddress = url?.let(FoundClassifier::navigationAddress)
        going = Going(lastAddress, HttpsFirst.hostOf(url))
        update()
    }

    /** The page now in the tab. A navigation begun since then stays on its way. */
    fun shows(url: String?) {
        show(url)
        update()
    }

    /** The page [shows] named is the one the tab was going to, or the page went there by itself. */
    fun started() {
        going = null
        update()
    }

    /** The navigation to [url] is over. When it brought no page, [visible] is the one that stayed. */
    fun ended(url: String?, visible: String?) {
        val address = going?.address ?: return
        if (url != null && address == FoundClassifier.navigationAddress(url)) stopped(visible)
    }

    /** [url] turned out to be a file. Older WebViews report a page start for it all the same, so that is taken back too. */
    fun downloaded(url: String, visible: String?) {
        if (lastAddress == FoundClassifier.navigationAddress(url)) stopped(visible)
    }

    /** Whatever was on its way isn't any more. */
    fun stopped(visible: String?) {
        going = null
        show(visible)
        update()
    }

    private fun show(url: String?) {
        val host = HttpsFirst.hostOf(url)
        if (host == shown) return
        shown = host
        spent = false
        timer = null
    }

    /** The same hosts as an Allowed site covers: itself and everything under it. */
    private fun allowed(host: String?) = host != null && hosts.any { host == it || host.endsWith(".$it") }

    private fun update() {
        val to = going
        val value = when {
            !blockAll -> true
            to == null -> allowed(shown)
            !allowed(to.host) -> false
            shown == null || allowed(shown) -> true
            else -> {
                if (!spent) limit()
                !spent
            }
        }
        if (value == open) return
        open = value
        onChange(value)
    }

    private fun limit() {
        if (timer != null) return
        val token = Any()
        timer = token
        later(LIMIT_MS) {
            if (timer === token) {
                spent = true
                update()
            }
        }
    }

    private companion object {
        const val LIMIT_MS = 10_000L
    }
}
