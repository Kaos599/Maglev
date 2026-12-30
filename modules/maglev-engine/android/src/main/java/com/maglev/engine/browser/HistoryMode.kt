package com.maglev.engine.browser

/** WebView can report a new page start while restoring a cached response and its zoom. */
internal class HistoryMode {
    // For entries we cannot reload, desktop records the last layout shown for that cached response.
    private data class Entry(val url: String, val desktop: Boolean, val confirmedGet: Boolean, val pinched: Boolean = false)
    class Action(val index: Int, val url: String, val desktop: Boolean)
    class Fit(val index: Int, val url: String)

    private val entries = mutableMapOf<Int, Entry>()
    private var target: Int? = null
    private var queued: Action? = null
    private var fit: Fit? = null
    val readyFit: Fit? get() = fit?.takeIf { finished == (it.index to it.url) }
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

    /** Keep settled entry metadata when the WebView restores its back/forward list. */
    @Synchronized
    fun snapshot(): HistoryMode = HistoryMode().also {
        if (observed == null) {
            it.entries.putAll(entries)
            it.current = current
            it.finished = finished
        }
    }

    /** Restore entries without reviving callbacks, queued reloads, or pending requests. */
    @Synchronized
    fun restore(saved: HistoryMode) {
        begin()
        entries.clear()
        entries.putAll(saved.entries)
        current = saved.current
        finished = saved.finished
    }

    fun clear() {
        begin()
        entries.clear()
        current = -1
    }

    fun touch() {
        touched = true
        cancelFit()
    }

    fun cancelFit() {
        fit = null
    }

    /** Only a confirmed GET for this exact history item can be reloaded automatically. */
    @Synchronized
    fun canReload(index: Int, url: String?): Boolean =
        observed == null && entries[index]?.let { it.url == url && it.confirmedGet } == true

    /** Record the viewport change on a settled response that cannot be reloaded. */
    @Synchronized
    fun recordSettledLayout(index: Int, url: String, desktop: Boolean) {
        if (observed != null || finished != (index to url)) return
        val entry = entries[index]?.takeIf { it.url == url && !it.confirmedGet } ?: return
        entries[index] = entry.copy(desktop = desktop)
    }

    /** Keep manual zoom protection with the response across navigation. */
    @Synchronized
    fun pinch(index: Int, url: String?) {
        touch()
        if (url == null || observed != null || finished != (index to url)) return
        val entry = entries[index]?.takeIf { it.url == url } ?: return
        entries[index] = entry.copy(pinched = true)
    }

    /** Index distinguishes repeated URLs. A new navigation may replace the forward list. */
    @Synchronized
    fun finish(index: Int, url: String, desktop: Boolean): Action? {
        if (index < 0) return null
        val request = observed
        owner = Any()
        observed = null
        val destination = index to url
        val confirmedGet = request?.let { it.get && it.url == url }
        if (finished == destination) {
            if (request != null) {
                cancelFit()
                queued = null
            }
            if (confirmedGet == false) {
                val pinched = entries[index]?.takeIf { it.url == url }?.pinched == true
                entries[index] = Entry(url, desktop, confirmedGet = false, pinched = pinched)
            }
            return null
        }
        finished = destination
        val traversing = target == index
        val requestedTraversal = target != null
        target = null
        if (!traversing && index > current) entries.keys.removeAll { it >= index }
        current = index
        val previous = entries[index]?.takeIf { it.url == url }
        queued = null
        if (traversing && previous != null && (request == null || request.url == url)) {
            // Interception can precede cache reuse. A GET reported during traversal cannot
            // turn a cached POST or an unobserved response into a replayable entry.
            if (previous.confirmedGet && confirmedGet != false) {
                if (previous.desktop != desktop) return Action(index, url, desktop).also { queued = it }
            } else {
                entries[index] = previous.copy(desktop = desktop, confirmedGet = false)
                if (desktop && !previous.desktop && !previous.pinched && !touched) fit = Fit(index, url)
            }
        } else {
            entries[index] = Entry(url, desktop, confirmedGet = !requestedTraversal && confirmedGet == true)
            if (confirmedGet == false || fit?.index != index || fit?.url != url || !desktop) cancelFit()
        }
        return null
    }

    /** Recheck the exact posted action after any intervening navigation or preference change. */
    @Synchronized
    fun dispatch(action: Action, index: Int, url: String?, desktop: Boolean): Boolean {
        if (queued !== action) return false
        queued = null
        if (index != action.index || url != action.url || desktop != action.desktop || !canReload(index, url)) return false
        finished = null
        if (desktop && !touched) fit = Fit(index, action.url)
        return true
    }

    @Synchronized
    fun canFit(ticket: Fit, index: Int, url: String?, desktop: Boolean): Boolean =
        readyFit === ticket && ticket.index == index && ticket.url == url && desktop && !touched && observed == null

    @Synchronized
    fun consumeFit(ticket: Fit, index: Int, url: String?, desktop: Boolean): Boolean {
        if (!canFit(ticket, index, url, desktop)) return false
        fit = null
        return true
    }
}
