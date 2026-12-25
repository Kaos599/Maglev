package com.maglev.engine.browser.passwords

/** A sign-in or sign-up form that was sent. In memory only. [filled]: its password may be a saved one, see [SaveOffers.filled]. */
internal class Sent(val tab: Int, val isNew: Boolean, val ticket: Ticket, filled: Boolean) {
    val account get() = ticket.account
    var filled = filled
        internal set

    /** When it was sent, and how often Maglev had left the front by then. [SaveOffers] keeps both. */
    internal var at = 0L
    internal var leaves = 0
    override fun toString() = "Sent"
}

internal enum class OfferKind(val wire: String) { SAVE("save"), UPDATE("update"), NEW("new") }

/** The question "Save password?". [accounts]: the site's sign-ins when the form had no name, to pick one from. */
internal class Offer(val id: String, val sent: Sent, val kind: OfferKind, val accounts: List<Entry>) {
    override fun toString() = "Offer"
}

/**
 * From a sent form to the question whether to save it (model: specs/password-capture, PasswordCapture). At most one question
 * is open, the next one waits. Knows nothing of the store or of Android: [PasswordDesk] asks the store what to offer.
 *
 * Time counts only while Maglev is on screen, since people leave to read a code. [changed] hears which question is open
 * after every change, outside the lock.
 */
internal class SaveOffers(private val clock: () -> Long, private val changed: (Offer?) -> Unit = {}) {
    private class Named(val origin: String, val username: String)
    private class Waiting(val sent: Sent, val since: Long)

    private val lock = Any()
    private val names = HashMap<Int, Named>()
    private val waiting = HashMap<Int, Waiting>()
    /** Handed out to look up in the store. A clear in between forgets them. */
    private val judging = HashSet<Sent>()
    private val queue = ArrayDeque<Offer>()
    private val filledTabs = HashSet<Int>()
    private val filledSites = HashSet<String>()
    private var seen = false
    private var pages = 0
    private var openedAt = 0L
    private var made = 0

    private var frontSince: Long? = clock()
    private var frontBefore = 0L
    private var leaves = 0

    /** The name on a page that asks for the password on the next one. */
    fun named(tab: Int, origin: String, username: String): Unit = step {
        names.remove(tab)
        if (username.isNotBlank()) names[tab] = Named(origin, username)
    }

    /** The name typed on the page before, if that was the same site. */
    fun nameFor(tab: Int, origin: String): String? = synchronized(lock) {
        names[tab]?.takeIf { PasswordSite.same(it.origin, origin) }?.username
    }

    /**
     * Maglev puts a saved password into a page of [origin]. Kept until Maglev closes, also by [clear]: the page can hold on to
     * the text, copy it to another box, page or tab of its site, and the person can add a letter. So nothing sent from there
     * later counts as only typed.
     */
    fun filled(tab: Int, origin: String): Unit = step {
        filledTabs.add(tab)
        filledSites.add(PasswordSite.key(origin))
    }

    /**
     * A form was sent. A new password (sign-up, changed password) is asked about at once: the page after it often says
     * nothing about success, and a new password that is lost locks the person out. True: look it up now, then [ask].
     */
    fun sent(sent: Sent): Boolean = step {
        names.remove(sent.tab)
        waiting.remove(sent.tab)?.sent?.password?.wipe()
        sent.at = clock()
        // Sent while Maglev was being left counts as before the leave.
        sent.leaves = if (frontSince == null) leaves - 1 else leaves
        if (sent.tab in filledTabs || PasswordSite.key(sent.account.origin) in filledSites) sent.filled = true
        if (sent.isNew) judging.add(sent) else waiting[sent.tab] = Waiting(sent, frontTime())
        sent.isNew
    }

    /** It looks as if the site let the person in. What to look up now, if a form was waiting. */
    fun accepted(tab: Int): Sent? = step { waiting.remove(tab)?.sent?.also { judging.add(it) } }

    /** The form came back or the page failed: the password was wrong, or nobody knows. */
    fun refused(tab: Int): Unit = step { waiting.remove(tab)?.sent?.password?.wipe() }

    /** Null [kind]: nothing to ask. Ignored when everything was cleared meanwhile. */
    fun ask(sent: Sent, kind: OfferKind?, accounts: List<Entry> = emptyList()): Unit = step {
        if (judging.remove(sent)) {
            if (kind == null) sent.password.wipe()
            else {
                queue.addLast(Offer("o_${++made}", sent, kind, accounts))
                if (queue.size == 1) opened()
            }
        }
    }

    fun current(): Offer? = step { queue.firstOrNull() }

    /** The bar is on screen. */
    fun seen(offerId: String): Unit = step {
        if (queue.firstOrNull()?.id == offerId) seen = true
    }

    /** Another document in [tab]. The second one after the bar was seen means the person has moved on. */
    fun pageChanged(tab: Int): Unit = step {
        if (seen && queue.firstOrNull()?.sent?.tab == tab && ++pages >= 2) end()
    }

    /** The tab is gone. An open question stays: it is about the sign-in, not the tab. */
    fun tabClosed(tab: Int): Unit = step {
        names.remove(tab)
        waiting.remove(tab)?.sent?.password?.wipe()
    }

    /** Maglev came on screen or left it. */
    fun front(on: Boolean): Unit = step {
        val since = frontSince
        if (on && since == null) frontSince = clock()
        if (!on && since != null) {
            frontBefore += clock() - since
            frontSince = null
            leaves++
        }
    }

    /** The offer, if it is still the open one. The person is busy with it, so its two minutes start again. */
    fun take(offerId: String): Offer? = step {
        queue.firstOrNull()?.takeIf { it.id == offerId }?.also { openedAt = frontTime() }
    }

    /**
     * The person typed it, and is surely still the one looking: Maglev stayed in front since the form was sent, and that was
     * less than two minutes ago. Real time, so a tap on the bar doesn't make it longer.
     */
    fun justTyped(offer: Offer): Boolean = synchronized(lock) {
        !offer.sent.filled && offer.sent.leaves == leaves && clock() - offer.sent.at < LENGTH_MS
    }

    /** Answered. */
    fun close(offerId: String): Unit = step {
        if (queue.firstOrNull()?.id == offerId) end()
    }

    /** Ends what is out of time. Every other call does this first; a timer calls it for a question nobody touches. */
    fun expire(): Unit = step {}

    /** How long the open question has, null when there is none. */
    fun msLeft(): Long? = synchronized(lock) { if (queue.isEmpty()) null else (openedAt + LENGTH_MS - frontTime()).coerceAtLeast(0) }

    /** The passwords were cleared or another app took charge. */
    fun clear(): Unit = step {
        waiting.values.forEach { it.sent.password.wipe() }
        queue.forEach { it.sent.password.wipe() }
        names.clear()
        waiting.clear()
        judging.clear()
        queue.clear()
    }

    private fun opened() {
        seen = false
        pages = 0
        openedAt = frontTime()
    }

    private fun end() {
        queue.removeFirst().sent.password.wipe()
        opened()
    }

    private fun frontTime() = frontBefore + (frontSince?.let { clock() - it } ?: 0L)

    private val Sent.password get() = ticket.password

    private fun <T> step(block: () -> T): T {
        var before: Offer? = null
        var after: Offer? = null
        val result = synchronized(lock) {
            before = queue.firstOrNull()
            val now = frontTime()
            waiting.values.removeAll { w -> (now - w.since >= LENGTH_MS).also { if (it) w.sent.password.wipe() } }
            if (queue.isNotEmpty() && now - openedAt >= LENGTH_MS) end()
            block().also { after = queue.firstOrNull() }
        }
        if (before !== after) changed(after)
        return result
    }

    companion object {
        const val LENGTH_MS = 2 * 60_000L
    }
}
