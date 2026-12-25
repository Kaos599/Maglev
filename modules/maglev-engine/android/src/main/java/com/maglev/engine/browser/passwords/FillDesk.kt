package com.maglev.engine.browser.passwords

/**
 * A sign-in box that can be filled: [tab], one document in it and one box in that document. [origin] is the page's own
 * https address. Never made for a frame of another address. [fill] puts the text into exactly this box and says whether it
 * was still there; it checks the document once more, since a page can change until the last moment. [privateTab]: nothing
 * about this fill is written down.
 */
internal class Spot(
    val tab: Int,
    val document: String,
    val box: String,
    val origin: String,
    val privateTab: Boolean = false,
    val fill: suspend (username: String, password: Secret) -> Boolean,
) {
    fun same(other: Spot) = tab == other.tab && document == other.document && box == other.box
    override fun toString() = "Spot"
}

/**
 * Between a tap on a name and the password in the page comes the unlock, and the page can change meanwhile (model:
 * specs/password-capture, PasswordFill). The password goes to the document and box that were tapped, or nowhere.
 */
internal class FillDesk {
    private class Open(val id: String, val spot: Spot)

    private var shown: Open? = null
    private var made = 0

    /** A box of [spot] has the focus. The same box again keeps its id. */
    @Synchronized fun show(spot: Spot): String {
        shown?.let { if (it.spot.same(spot)) return it.id }
        return "f_${++made}".also { shown = Open(it, spot) }
    }

    /**
     * Another document, another tab in front, or the page's process died. Losing the focus is not one of these: Maglev's own
     * prompt, list and question take it from the page as well.
     */
    @Synchronized fun gone(tab: Int) {
        if (shown?.spot?.tab == tab) shown = null
    }

    @Synchronized fun clear() {
        shown = null
    }

    /** The box behind [fillId], while it is still the one. Asked at the tap and again after the unlock. */
    @Synchronized fun spot(fillId: String): Spot? = shown?.takeIf { it.id == fillId }?.spot
}
