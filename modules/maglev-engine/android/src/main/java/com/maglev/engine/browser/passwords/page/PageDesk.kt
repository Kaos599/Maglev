package com.maglev.engine.browser.passwords.page

import com.maglev.engine.browser.passwords.Secret

/**
 * What the pages of the browser tell the password desk, and what it may ask of them. The desk decides: the never list, the
 * unlock, what to offer and when an offer ends (specs/password-capture). A page only says what happened.
 *
 * Everything runs on the main thread. A [tab] is the same object for as long as its tab lives, and means nothing else.
 */
internal interface PageDesk {
    /** May what someone types on this address leave the page? False when Maglev can't save, asks nowhere or never asks here. */
    fun wantsTyped(origin: String): Boolean

    /** A page starts to load. [origin] is null for anything but plain https. */
    fun pageStarted(tab: Any, origin: String?)

    /** A name was sent and the form had no password box. It belongs to [origin] only. */
    fun named(tab: Any, origin: String, username: String)

    /** A form with a password was sent. Never from a private tab, an http page or a frame, and always typed or filled in by Maglev. */
    fun sent(tab: Any, form: SentForm)

    /** The last sign-in of this tab seems to have worked. Comes once, and never after [refused]. */
    fun accepted(tab: Any)

    /** The last sign-in failed, or nothing will tell. */
    fun refused(tab: Any)

    /**
     * A sign-in box of the page has the focus. [names] gets the fields of onPasswordFill, or null when this site has nothing
     * to fill. It may be called later and from any thread; an answer for a box that has gone is dropped.
     */
    fun boxShown(tab: Any, box: PageBox, names: (Map<String, Any?>?) -> Unit)

    /** That box lost the focus, or its page went away. */
    fun boxLeft(tab: Any)
}

/** [username] may be empty: the form had none, and one that was [PageDesk.named] a page earlier may fit. */
internal class SentForm(val fresh: Boolean, val origin: String, val username: String, val password: Secret) {
    override fun toString() = "SentForm"
}

/** One box of one document in one tab. */
internal interface PageBox {
    /** https, host and port, as WebView names them. */
    val origin: String
    /** There is a password box to fill. When not, only the name is asked for and no password needs to be opened. */
    val takesPassword: Boolean
    /** The same document still shows the same box with the focus. The unlock prompt doesn't change that. */
    val alive: Boolean

    /** Puts a sign-in into the page. [done] gets false when the page, its address or the box is another one by now. Main thread. */
    fun fill(username: String?, password: Secret?, done: (Boolean) -> Unit)
}

/** The desk the browser talks to. Until there is one, no page is asked for typed text and nothing is offered. */
internal object PageDesks {
    @Volatile var desk: PageDesk = Closed

    private object Closed : PageDesk {
        override fun wantsTyped(origin: String) = false
        override fun pageStarted(tab: Any, origin: String?) = Unit
        override fun named(tab: Any, origin: String, username: String) = Unit
        override fun sent(tab: Any, form: SentForm) = form.password.wipe()
        override fun accepted(tab: Any) = Unit
        override fun refused(tab: Any) = Unit
        override fun boxShown(tab: Any, box: PageBox, names: (Map<String, Any?>?) -> Unit) = Unit
        override fun boxLeft(tab: Any) = Unit
    }
}
