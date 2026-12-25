package com.maglev.engine.browser

/** The two switches of the app that decide whether a site's requests are checked: blocking itself and Allowed sites. */
internal class BlockSwitches(private val on: Boolean, private val allowedHosts: List<String>) {
    /** Blocking applies to a page on [host]: it is on, the site isn't in Allowed sites, and the visit isn't exempt ([exempt]). */
    fun blocks(host: String?, exempt: String?): Boolean {
        if (!on || allows(host)) return false
        return exempt == null || !RegistrableHost.sameSite(host, exempt)
    }

    private fun allows(host: String?): Boolean {
        val h = host?.lowercase() ?: return false
        return allowedHosts.any { h == it || h.endsWith(".$it") }
    }
}

/** One open tab as it was when a service worker asked: its WebView's profile, its page and its switches. */
internal class WorkerTab(
    val profile: String,
    val page: PageState,
    /** The tab is private now, whatever its page was loaded as. */
    val privateTab: Boolean,
    val switches: BlockSwitches,
)

/**
 * Which tabs a service worker's request is judged by. A worker belongs to a profile and to no tab, so Android says neither
 * which tab started it nor which page it works for. Pure Kotlin, for the JVM tests.
 */
internal object WorkerJudge {
    /** `Profile.DEFAULT_PROFILE_NAME`, which a WebView too old to have profiles doesn't know. */
    const val DEFAULT_PROFILE = "Default"

    /** [filtersOn]: the filter lists apply (the miner list always does). [hidden]: nothing of the request may reach the log. */
    data class Verdict(val filtersOn: Boolean, val hidden: Boolean)

    /** The profile of a WebView that `setProfile` gave [given], or that never got one. */
    fun profileOf(given: String?): String = given ?: DEFAULT_PROFILE

    /**
     * Judges a request of a worker in [profile] for [site], the host it names as its page, or null when it names none.
     *
     * Only tabs of the same profile count, so what you asked for in a private tab says nothing about a normal tab's worker,
     * nor the other way round. The lists apply only when every one of them blocks on the site; for a worker that names none,
     * on the page each tab shows. With no tab of the profile open there is no visit that could be exempt, and the app's own
     * switches decide, as any other open tab has them. With no tab open at all nothing is known of them, and only the miner
     * list is left.
     */
    fun judge(tabs: List<WorkerTab>, profile: String, site: String?): Verdict {
        val own = tabs.filter { it.profile == profile }
        val filtersOn = when {
            own.isEmpty() -> tabs.any { it.switches.blocks(site, null) }
            site != null -> own.all { it.switches.blocks(site, it.page.exemptSite) }
            else -> own.all { it.switches.blocks(it.page.host, it.page.exemptSite) }
        }
        // Without its tabs nobody can say whether the worker is left over from a private one.
        val hidden = profile != DEFAULT_PROFILE || own.isEmpty() || own.any { it.privateTab || it.page.privatePage }
        return Verdict(filtersOn, hidden)
    }
}
