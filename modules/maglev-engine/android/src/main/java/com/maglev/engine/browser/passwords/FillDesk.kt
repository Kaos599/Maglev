package com.maglev.engine.browser.passwords

/**
 * A sign-in box that can be filled: [tab], one document in it and one box in that document. [origin] is the page's own
 * https address. Never made for a frame of another address. [fill] puts the text into exactly this box and says whether it
 * was still there; it checks the document once more, since a page can change until the last moment.
 */
internal class Spot(
    val tab: Int,
    val document: String,
    val box: String,
    val origin: String,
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
    private class Open(val id: String, val spot: Spot, var held: Boolean = false)

    private var shown: Open? = null
    private var made = 0

    /** A box of [spot] has the focus. The same box again keeps its id. */
    @Synchronized fun show(spot: Spot): String {
        shown?.let { if (it.spot.same(spot)) return it.id }
        return "f_${++made}".also { shown = Open(it, spot) }
    }

    /**
     * The box lost the focus to nothing. Maglev's own prompt takes the focus from the page too, so this doesn't count once
     * the person has tapped a name.
     */
    @Synchronized fun hide(tab: Int) {
        if (shown?.spot?.tab == tab && shown?.held == false) shown = null
    }

    /** Another document, another tab in front, or the page's process died. Always counts. */
    @Synchronized fun gone(tab: Int) {
        if (shown?.spot?.tab == tab) shown = null
    }

    @Synchronized fun clear() {
        shown = null
    }

    /** The person tapped a name. */
    @Synchronized fun begin(fillId: String): Spot? = shown?.takeIf { it.id == fillId }?.also { it.held = true }?.spot

    /** After the unlock: the tapped box, if it is still the one. */
    @Synchronized fun finish(fillId: String): Spot? = shown?.takeIf { it.id == fillId }?.also { it.held = false }?.spot
}
