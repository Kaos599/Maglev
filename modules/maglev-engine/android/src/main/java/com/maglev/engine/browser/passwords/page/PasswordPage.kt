package com.maglev.engine.browser.passwords.page

import com.maglev.engine.browser.passwords.PasswordSite
import com.maglev.engine.browser.passwords.Secret
import com.maglev.engine.browser.passwords.SentForm
import com.maglev.engine.browser.passwords.Spot
import kotlinx.coroutines.suspendCancellableCoroutine
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume

/**
 * The Kotlin end of [PasswordScript] for one tab: which document is on screen, which of its boxes has the focus, and whether
 * a sent sign-in is still waited for. The states are those of specs/password-capture; the desk keeps the rest of them.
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
    private val desk: PageDesk,
    private val post: (C, String) -> Unit,
    /** Runs something on the main thread, after so many ms. */
    private val later: (Long, () -> Unit) -> Unit,
    /** Sends onPasswordFill. */
    private val tell: (Map<String, Any?>) -> Unit,
    /** A box has the focus and this site has nothing saved. */
    private val nothingSaved: () -> Unit,
    /** Goes up with every load the person starts: a typed address, Back, Reload. */
    private val personLoads: () -> Int,
    private val now: () -> Long,
) {
    private val tab = TABS.incrementAndGet()
    private var channel: C? = null
    /** Counts documents, so that a box of one is never taken for the same box of the next. */
    private var document = 0
    private var origin = ""
    /** Maglev is in charge of the page that started last. */
    private var ours = false
    private var privateTab = true
    private var saves = false
    /** The box that had the focus last. Losing it doesn't end this: the unlock and Maglev's own list take it from the page. */
    private var box: Box? = null
    private var focused = false
    /** The names on screen are those of a box here. */
    private var told = false
    private var waiting: Waiting<C>? = null
    private var filling: Filling? = null
    private var fills = 0
    private var windowAt = 0L
    private var inWindow = 0

    private class Waiting<C>(val sender: C, val loads: Int)
    private class Filling(val number: Int, val done: (Boolean) -> Unit)

    /** A page starts to load. */
    fun started(maglev: Boolean, isPrivate: Boolean) {
        closeBox()
        ours = maglev
        privateTab = isPrivate
        document++
        // The person went somewhere else, or the page is another app's. It says nothing about the sign-in.
        if (!maglev || waiting?.let { it.loads != personLoads() } == true) refuse()
        if (maglev) desk.pageChanged(tab)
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
            PageSays.Blur -> leave()
            is PageSays.Named -> if (saves) desk.named(tab, origin, m.username)
            is PageSays.Sent -> sent(from, m)
            PageSays.LetIn -> if (waiting != null) {
                waiting = null
                desk.accepted(tab)
            }
            PageSays.Refused -> refuse()
            is PageSays.Filled -> filling?.takeIf { it.number == m.fill }?.let { finish(m.ok) }
            PageSays.Hello -> Unit
        }
    }

    private fun hello(from: C, address: String?) {
        val site = PasswordSite.of(address) ?: return
        if (from != channel) {
            closeBox()
            document++
        }
        channel = from
        origin = site
        if (!ours) return post(from, STOP)
        saves = !privateTab
        // The document that sent the form watches itself. Another one is the page after it.
        val watch = waiting?.let { it.sender != from } == true
        post(from, JSONObject().put("t", "go").put("save", saves).put("watch", watch).toString())
    }

    private fun sent(from: C, m: PageSays.Sent) {
        if (!saves) return m.password.wipe()
        waiting = if (m.fresh) null else Waiting(from, personLoads())
        // WebView's listener said it is https, and the view shows no page whose certificate is wrong. The script sends only
        // text that the person typed or Maglev filled in.
        desk.sent(SentForm(
            tab, origin, privateTab = false, certError = false, typed = true, filled = m.filled, isNew = m.fresh,
            username = m.username, password = m.password,
        ))
    }

    /** The page failed to load, or the site answered with an error. */
    fun failed() = refuse()

    private fun refuse() {
        if (waiting == null) return
        waiting = null
        desk.refused(tab)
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
        if (ours) desk.closed(tab)
        waiting = null
        channel = null
        ours = false
    }

    private fun showBox(m: PageSays.Box) {
        val same = box?.takeIf { it.number == m.number }
        if (same == null) finish(false)
        val b = same ?: Box(m.number)
        b.takesPassword = m.password
        box = b
        focused = true
        desk.boxShown(Spot(tab, "d$document", "b${b.number}", origin, privateTab, b::fill)) { names ->
            later(0) {
                if (box === b && focused && ours) {
                    if (names != null) tell(names) else {
                        if (told) tell(NOTHING)
                        nothingSaved()
                    }
                    told = names != null
                }
            }
        }
    }

    /** No box has the focus. The last one can still be filled. */
    private fun leave() {
        focused = false
        if (told) tell(NOTHING)
        told = false
    }

    private fun closeBox() {
        finish(false)
        leave()
        if (box == null) return
        box = null
        desk.boxGone(tab)
    }

    private fun finish(ok: Boolean) {
        val f = filling ?: return
        filling = null
        f.done(ok)
    }

    private fun put(b: Box, username: String, password: Secret, done: (Boolean) -> Unit) {
        val to = channel
        if (box !== b || !ours || to == null) return done(false)
        finish(false)
        val number = ++fills
        filling = Filling(number, done)
        val m = JSONObject().put("t", "fill").put("n", b.number).put("k", number)
        if (username.isNotEmpty()) m.put("u", username)
        // The first page of a sign-in asks for the name only. The password stays here until its own box comes.
        if (b.takesPassword) m.put("p", password.text())
        post(to, m.toString())
        // A page that hangs, or that went away without a word.
        later(FILL_MS) { if (filling?.number == number) finish(false) }
    }

    private inner class Box(val number: Int) {
        /** There is a password box to fill. */
        var takesPassword = false

        /** False when the page, its address or the box is another one by now. Any thread. */
        suspend fun fill(username: String, password: Secret): Boolean = suspendCancellableCoroutine { wait ->
            later(0) {
                if (wait.isActive) put(this, username, password) { ok -> if (wait.isActive) wait.resume(ok) }
            }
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
        private val TABS = AtomicInteger()
        private val NOTHING = mapOf<String, Any?>("fillId" to null)
        const val WHO = """{"t":"who"}"""
        const val STOP = """{"t":"stop"}"""
        const val FILL_MS = 3000L
        const val WINDOW_MS = 10_000L
        const val MAX_MESSAGES = 250
    }
}
