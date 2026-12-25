package com.maglev.engine.browser

/**
 * Whose turn it is in a tab that meets HTTP sign-ins: may this request be asked, must a refused one be asked again,
 * and has the site accepted what was sent. The view passes WebView's callbacks on, and [main] is always the address
 * its main frame is loading. Main thread only, except [requested]. No Android types.
 *
 * WebView's order, from Chromium's AwWebContentsObserver.java: a 401 page that commits gives doUpdateVisitedHistory,
 * and onPageFinished comes after it when the 401 has a body and before it when it has none. onPageCommitVisible waits
 * for the page to be drawn, so it can arrive after the next load has begun, or never. onPageStarted comes right before
 * the commit. specs/browser-http-auth models this.
 */
internal class HttpAuthTurn {
    /** A refused GET address, with what the person's navigation was, so that loading it again is still theirs. */
    class Retry(val url: String, val typed: Boolean, val userMade: Boolean) {
        internal var answered = false
        internal var finished = false
    }

    private class Submitted(val url: String, val report: (Boolean) -> Unit) {
        /** onPageStarted came after the answer was sent. */
        var started = false
        /** The page went elsewhere by itself. Only a commit that is already on the way still counts. */
        var left = false
    }

    // From the request until the page commits. After that a request on the same host belongs to the page.
    @Volatile private var loading = false
    /** The page whose scripts can still run: the last one that committed, null in a fresh WebView. */
    private var page: String? = null
    private var retry: Retry? = null
    private var submitted: Submitted? = null

    /** The main frame sent a request. Also called on WebView's background thread. */
    fun requested() {
        loading = true
    }

    /** The load of [url] became a download or failed. */
    fun ended(url: String?, main: String?) {
        if (HttpAuthRules.sameAddress(url, main)) loading = false
    }

    /**
     * May the person be asked for [url]? When another origin's page still runs, the answer is no and [again] (null for
     * a form, which is never sent twice) is kept until the site's own 401 page has replaced that page.
     */
    fun ask(url: String, again: Retry?): Boolean {
        if (!loading) return false
        if (HttpAuthRules.canAnswer(page, url)) return true
        retry = again
        return false
    }

    /** The site answered 401. True when that belongs to a refused request. */
    fun answered401(url: String?): Boolean {
        val r = retry?.takeIf { HttpAuthRules.sameAddress(it.url, url) } ?: return false
        r.answered = true
        return true
    }

    /**
     * doUpdateVisitedHistory. A page that is [loaded] behind a sent answer is the site letting the person in: a load that
     * failed has ended the answer with [settle] before this. Returns the address to load again when this was the last callback to wait for.
     */
    fun committed(url: String?, main: String?, loaded: Boolean): Retry? {
        if (url == null) return null
        page = url
        ended(url, main)
        // Not compared with [main]: a script on this page may already have sent the tab elsewhere.
        submitted?.takeIf { it.started && HttpAuthRules.sameAddress(it.url, url) }?.let {
            submitted = null
            it.report(loaded)
        }
        return takeRetry()
    }

    /** onPageFinished. The address to load again when this was the last callback to wait for. */
    fun finished(url: String?, main: String?): Retry? {
        ended(url, main)
        retry?.takeIf { it.answered && HttpAuthRules.sameAddress(it.url, url) }?.finished = true
        return takeRetry()
    }

    // Not before the finish: the 401 page's own finish would end the load that follows it. Not before the commit:
    // a load that was stopped finishes too, and the other page is then still there.
    private fun takeRetry(): Retry? {
        val r = retry?.takeIf { it.answered && it.finished && HttpAuthRules.canAnswer(page, it.url) } ?: return null
        retry = null
        return r
    }

    /** The person's answer went to the site. [report] gets true once the site has let them in, false otherwise. */
    fun submit(url: String, report: (Boolean) -> Unit) {
        submitted = Submitted(url, report)
    }

    /**
     * onPageStarted. A page on screen that changes its own history also gives doUpdateVisitedHistory, but never this, so
     * the 401 page that is still there can't pass for the page behind the sign-in.
     */
    fun started(url: String?) {
        submitted?.takeIf { HttpAuthRules.sameAddress(it.url, url) }?.started = true
    }

    /**
     * A page goes elsewhere by itself. WebView says so at once but posts the callbacks of that page, so its commit can
     * still be on the way. Post the result behind them: it gives the save up when no commit came.
     */
    fun jumped(): () -> Unit {
        val last = submitted
        last?.left = true
        return {
            if (last != null && submitted === last) {
                submitted = null
                last.report(false)
            }
        }
    }

    /** The load of [url] was [accepted] or not. A null [url] ends whatever waits. */
    fun settle(url: String?, accepted: Boolean, main: String?) {
        val target = submitted ?: return
        if (url != null && !HttpAuthRules.sameAddress(target.url, url)) return
        submitted = null
        target.report(accepted && url != null && HttpAuthRules.sameAddress(target.url, main))
    }

    /**
     * A signed-in folder often answers with a redirect to its own slash address. The save waits for that page. After a
     * jump the redirect belongs to the jump, which says nothing about the password.
     */
    fun carry(target: String): Boolean {
        val from = submitted ?: return false
        if (from.left || !HttpAuthRules.sameOrigin(from.url, target)) return false
        submitted = Submitted(target, from.report)
        return true
    }

    /** onPageCommitVisible. False when it is an earlier page of the address that is loading now. */
    fun shown(url: String?, main: String?, loaded: Boolean): Boolean {
        if (loading && HttpAuthRules.sameAddress(url, main)) return false
        settle(url, loaded, main)
        return true
    }

    /** Does a refused request or a sent answer wait for [url]? */
    fun expects(url: String?) = HttpAuthRules.sameAddress(retry?.url, url) || HttpAuthRules.sameAddress(submitted?.url, url)

    /** The person went elsewhere. */
    fun dropped() {
        retry = null
    }

    fun newView() {
        page = null
        retry = null
    }
}
