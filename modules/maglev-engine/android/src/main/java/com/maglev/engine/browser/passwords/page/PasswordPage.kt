package com.maglev.engine.browser.passwords.page

import com.maglev.engine.browser.passwords.PasswordSite
import com.maglev.engine.browser.passwords.Secret
import org.json.JSONObject

/**
 * The Kotlin end of [PasswordScript] for one tab: which document is on screen, which of its boxes has the focus, and whether
 * a sent sign-in is still waited for. The states are those of specs/password-capture; [PageDesk] keeps the rest of them.
 * Free of Android so that a unit test can drive it. Main thread only.
 *
 * [C] is WebView's reply channel. There is one for each document, and what is posted on the channel of a document that has
 * gone reaches nobody (ReplyProxyImpl holds a WeakDocumentPtr and the document's own pipe,
 * https://chromium.googlesource.com/chromium/src/+/refs/heads/main/components/js_injection/browser/js_to_browser_messaging.cc).
 * So a password that is posted there can't end up in another page.
 *
 * WebView posts onPageStarted and hands over messages on two queues, so a new page's hello can come before or after its
 * start. After every start the page is asked again who it is, and only the answer counts.
 */
internal class PasswordPage<C : Any>(
    private val desk: () -> PageDesk,
    private val post: (C, String) -> Unit,
    /** Runs something on the main thread, after so many ms. */
    private val later: (Long, () -> Unit) -> Unit,
    /** Sends onPasswordFill. */
    private val tell: (Map<String, Any?>) -> Unit,
    /** Goes up with every load the person starts: a typed address, Back, Reload. */
    private val personLoads: () -> Int,
    private val now: () -> Long,
) {
    private var channel: C? = null
    private var origin = ""
    /** Maglev is in charge of the page that started last. */
    private var ours = false
    private var privateTab = true
    private var saves = false
    private var box: Box? = null
    /** The screen was told about [box]. */
    private var told = false
    private var waiting: Waiting<C>? = null
    private var filling: Filling? = null
    private var fills = 0
    private var windowAt = 0L
    private var inWindow = 0

    private class Waiting<C>(val sender: C, val loads: Int)
    private class Filling(val number: Int, val done: (Boolean) -> Unit)

    /** A page starts to load. */
    fun started(url: String?, maglev: Boolean, isPrivate: Boolean) {
        closeBox()
        ours = maglev
        privateTab = isPrivate
        // The person went somewhere else. The page there says nothing about the sign-in.
        if (waiting?.let { it.loads != personLoads() } == true) refuse()
        desk().pageStarted(this, PasswordSite.of(url))
        channel?.let { post(it, if (maglev) WHO else STOP) }
    }

    /** [from], [address] and [mainFrame] come from WebView, never from the page. */
    fun message(from: C, address: String?, mainFrame: Boolean, data: String?) {
        if (!mainFrame || !take()) return
        val m = PageSays.parse(data) ?: return
        if (m is PageSays.Hello) return hello(from, address)
        if (from != channel || !ours) return
        when (m) {
            is PageSays.Box -> showBox(m)
            PageSays.Blur -> closeBox()
            is PageSays.Named -> if (saves) desk().named(this, origin, m.username)
            is PageSays.Sent -> sent(from, m)
            PageSays.LetIn -> if (waiting != null) {
                waiting = null
                desk().accepted(this)
            }
            PageSays.Refused -> refuse()
            is PageSays.Filled -> filling?.takeIf { it.number == m.fill }?.let { finish(m.ok) }
            PageSays.Hello -> Unit
        }
    }

    private fun hello(from: C, address: String?) {
        val site = PasswordSite.of(address) ?: return
        if (from != channel) closeBox()
        channel = from
        origin = site
        if (!ours) return post(from, STOP)
        saves = !privateTab && desk().wantsTyped(site)
        // The document that sent the form watches itself. Another one is the page after it.
        val watch = waiting?.let { it.sender != from } == true
        post(from, JSONObject().put("t", "go").put("save", saves).put("watch", watch).toString())
    }

    private fun sent(from: C, m: PageSays.Sent) {
        if (!saves) return m.password.wipe()
        waiting = if (m.fresh) null else Waiting(from, personLoads())
        desk().sent(this, SentForm(m.fresh, origin, m.username, m.password))
    }

    /** The page failed to load, or the site answered with an error. */
    fun failed() = refuse()

    private fun refuse() {
        if (waiting == null) return
        waiting = null
        desk().refused(this)
    }

    /** The person put the phone's app in charge. The page stays quiet until its next load, and the desk closes its own. */
    fun stop() {
        closeBox()
        waiting = null
        ours = false
        channel?.let { post(it, STOP) }
    }

    /** Another tab is on screen, or this one is again. */
    fun hidden() = closeBox()
    fun shown() { if (ours) channel?.let { post(it, WHO) } }

    /** The page has gone for good: its tab closed, its WebView died or the start page took its place. */
    fun gone() {
        closeBox()
        refuse()
        channel = null
        ours = false
    }

    private fun showBox(m: PageSays.Box) {
        closeBox()
        val b = Box(m.number, m.password, origin)
        box = b
        desk().boxShown(this, b) { names ->
            later(0) {
                if (box === b && ours && names != null) {
                    told = true
                    tell(names)
                }
            }
        }
    }

    private fun closeBox() {
        finish(false)
        if (box == null) return
        box = null
        desk().boxLeft(this)
        if (told) tell(mapOf("fillId" to null))
        told = false
    }

    private fun finish(ok: Boolean) {
        val f = filling ?: return
        filling = null
        f.done(ok)
    }

    private inner class Box(val number: Int, override val takesPassword: Boolean, override val origin: String) : PageBox {
        override val alive get() = box === this && ours

        override fun fill(username: String?, password: Secret?, done: (Boolean) -> Unit) {
            val to = channel
            if (!alive || to == null || (password != null && !takesPassword)) return done(false)
            finish(false)
            val number = ++fills
            filling = Filling(number, done)
            val m = JSONObject().put("t", "fill").put("n", this.number).put("k", number)
            if (username != null) m.put("u", username)
            if (password != null) m.put("p", password.text())
            post(to, m.toString())
            // A page that hangs, or that went away without a word.
            later(FILL_MS) { if (filling?.number == number) finish(false) }
        }
    }

    /** The script has its own, lower limit. This one holds should that ever fail. */
    private fun take(): Boolean {
        val t = now()
        if (t - windowAt > WINDOW_MS) {
            windowAt = t
            inWindow = 0
        }
        return ++inWindow <= MAX_MESSAGES
    }

    companion object {
        const val WHO = """{"t":"who"}"""
        const val STOP = """{"t":"stop"}"""
        const val FILL_MS = 3000L
        const val WINDOW_MS = 10_000L
        const val MAX_MESSAGES = 250
    }
}
