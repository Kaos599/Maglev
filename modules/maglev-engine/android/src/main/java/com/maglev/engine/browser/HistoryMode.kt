package com.maglev.engine.browser

/** WebView can report a new page start while restoring a cached response and its zoom. */
internal class HistoryMode {
    private data class Entry(val url: String, val desktop: Boolean)
    class Action(val index: Int, val url: String, val desktop: Boolean)

    private val entries = mutableMapOf<Int, Entry>()
    private var target: Int? = null
    private var queued: Action? = null
    private var fit: Action? = null
    val awaitingFit: Boolean get() = fit != null
    private var touched = false
    private var current = -1

    // Only interception runs off the UI thread. Never infer GET from a missing request.
    private data class Request(val url: String, val get: Boolean)
    @Volatile var owner = Any()
        private set
    private var observed: Request? = null
    private var finished: Pair<Int, String>? = null

    /** A late GET must never authorize a replay after a form submission. */
    @Synchronized
    fun request(url: String, method: String?, captured: Any = owner) {
        if (captured !== owner || observed?.get == false) return
        observed = Request(url, method == "GET")
    }

    @Synchronized
    fun begin(index: Int? = null) {
        owner = Any()
        target = index
        queued = null
        fit = null
        touched = false
        observed = null
        finished = null
    }

    fun clear() {
        begin()
        entries.clear()
        current = -1
    }

    fun touch() {
        touched = true
        fit = null
    }

    /** Index distinguishes repeated URLs. A new navigation may replace the forward list. */
    @Synchronized
    fun finish(index: Int, url: String, desktop: Boolean): Action? {
        if (index < 0) return null
        val request = observed
        owner = Any()
        observed = null
        if (request == null && finished == (index to url)) return null
        finished = index to url
        val traversing = target == index
        target = null
        if (!traversing && index > current) entries.keys.removeAll { it >= index }
        current = index
        val previous = entries[index]
        // Interception runs before Chromium decides whether to reuse a cached GET.
        if (request != null && (!request.get || request.url != url)) {
            entries.remove(index)
            queued = null
            fit = null
        } else if (traversing && previous?.url == url) {
            if (previous.desktop != desktop) {
                return Action(index, url, desktop).also { queued = it }
            }
        } else if (request != null) {
            entries[index] = Entry(url, desktop)
        } else {
            entries.remove(index)
        }
        return null
    }

    /** Recheck the exact posted action after any intervening navigation or preference change. */
    @Synchronized
    fun dispatch(action: Action, index: Int, url: String?, desktop: Boolean): Boolean {
        if (queued !== action) return false
        queued = null
        if (observed != null || index != action.index || url != action.url || desktop != action.desktop) return false
        finished = null
        if (desktop && !touched) fit = action
        return true
    }

    fun consumeFit(index: Int, url: String?, desktop: Boolean): Boolean {
        val action = fit ?: return false
        fit = null
        return action.index == index && action.url == url && desktop && !touched
    }
}
