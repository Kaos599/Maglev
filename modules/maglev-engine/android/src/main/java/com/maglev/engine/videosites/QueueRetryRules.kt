package com.maglev.engine.videosites

import com.maglev.engine.videosites.signin.SignInSites

internal object QueueRetryRules {
    /** Only an explicit choice for this site can hint that an entry needs the live queue grant. */
    fun accountHint(url: String, approved: String?): String? = approved?.takeIf { it == SignInSites.siteOf(url) }

    fun full(result: String, blocked: Boolean): Boolean = !blocked && result != "added" && result != "duplicate"
}
