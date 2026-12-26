package com.maglev.engine.browser.passwords.page

import com.maglev.engine.browser.passwords.Secret
import com.maglev.engine.browser.passwords.SentForm
import com.maglev.engine.browser.passwords.Spot
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.coroutines.Continuation
import kotlin.coroutines.EmptyCoroutineContext
import kotlin.coroutines.startCoroutine

/** The steps are those of specs/password-capture. Passwords here are made up. */
class PasswordPageTest {
    private val shop = "https://shop.example"

    private class Tab : PageDesk {
        val said = mutableListOf<String>()
        val posted = mutableListOf<Pair<String, String>>()
        val events = mutableListOf<Map<String, Any?>>()
        val forms = mutableListOf<SentForm>()
        val timers = mutableListOf<() -> Unit>()
        var box: Spot? = null
        var names: Map<String, Any?>? = mapOf("fillId" to "f_1")
        var loads = 0
        var clock = 0L
        var empty = 0
        val page = PasswordPage<String>(
            this, { c, m -> posted += c to m }, { ms, run -> if (ms == 0L) run() else timers.add(run) },
            { events += it }, { empty++ }, { loads }, { clock },
        )

        override fun pageChanged(tab: Int) { box = null; said += "page" }
        override fun named(tab: Int, page: String, username: String) { said += "named $page $username" }
        override fun sent(form: SentForm) { forms += form; said += if (form.isNew) "new" else "sent" }
        override fun accepted(tab: Int) { said += "in" }
        override fun refused(tab: Int) { said += "no" }
        override fun boxShown(spot: Spot, names: (Map<String, Any?>?) -> Unit) { box = spot; names(this.names) }
        override fun boxGone(tab: Int) { box = null }
        override fun closed(tab: Int) { said += "closed" }

        fun says(doc: String, message: String, origin: String = "https://shop.example", main: Boolean = true) = page.message(doc, origin, main, message)
        /** A page starts and says hello. */
        fun opens(doc: String, url: String = "https://shop.example/login", maglev: Boolean = true, private: Boolean = false) {
            page.started(maglev, private)
            says(doc, HI, url.substringBefore("/login"))
        }
        fun last(type: String) = posted.map { JSONObject(it.second) }.lastOrNull { it.getString("t") == type }
    }

    private companion object {
        const val HI = """{"t":"hi"}"""
        const val SENT = """{"t":"sent","k":"login","u":"anna","p":"made-up-1","f":false}"""
        const val NEW = """{"t":"sent","k":"new","u":"anna","p":"made-up-1","f":false}"""
        const val IN = """{"t":"in"}"""
        const val NO = """{"t":"no"}"""
        const val BLUR = """{"t":"blur"}"""
        const val BOX = """{"t":"box","n":1,"p":true,"u":true}"""
    }

    private fun Tab.outcomes() = said.filter { !it.startsWith("page") }

    @Test fun aSignInIsOfferedOnceThePageAfterItSaysYes() {
        val t = Tab()
        t.opens("a")
        assertFalse(t.last("go")!!.getBoolean("watch"))
        t.says("a", SENT)
        t.opens("b", "https://my.example/home")
        assertTrue(t.last("go")!!.getBoolean("watch"))
        t.says("b", IN, "https://my.example")
        t.says("b", IN, "https://my.example")
        assertEquals(listOf("sent", "in"), t.outcomes())
        // The address is the one it was typed on.
        assertEquals(shop, t.forms.single().page)
        assertEquals("made-up-1", t.forms.single().password.text())
    }

    @Test fun theDeskHearsWhetherTheTextMayBeASavedOne() {
        val t = Tab()
        t.opens("a")
        t.says("a", SENT)
        t.says("a", SENT.replace("false", "true"))
        t.says("a", SENT.replace(""","f":false""", ""))
        assertEquals("a message that doesn't say it counts as filled in", listOf(false, true, true), t.forms.map { it.filled })
    }

    @Test fun nothingIsOfferedAfterARefusal() {
        val t = Tab()
        t.opens("a")
        t.says("a", SENT)
        t.opens("b")
        t.says("b", NO)
        t.says("b", IN)
        assertEquals(listOf("sent", "no"), t.outcomes())
    }

    @Test fun anErrorPageIsARefusal() {
        val t = Tab()
        t.opens("a")
        t.says("a", SENT)
        t.page.failed()
        t.opens("b")
        assertFalse(t.last("go")!!.getBoolean("watch"))
        t.says("b", IN)
        assertEquals(listOf("sent", "no"), t.outcomes())
    }

    @Test fun aNewPasswordIsAskedWhenItIsSentAndNotJudged() {
        val t = Tab()
        t.opens("a")
        t.says("a", NEW)
        t.opens("b")
        assertFalse(t.last("go")!!.getBoolean("watch"))
        t.says("b", NO)
        t.page.failed()
        assertEquals(listOf("new"), t.outcomes())
    }

    @Test fun goingElsewhereByHandSaysNothingAboutTheSignIn() {
        val t = Tab()
        t.opens("a")
        t.says("a", SENT)
        t.loads++
        t.opens("b", "https://news.example/")
        t.says("b", IN, "https://news.example/")
        assertEquals(listOf("sent", "no"), t.outcomes())
    }

    @Test fun aPageStartReportedWhileTheOldPageIsStillThereDoesNotJudgeItself() {
        val t = Tab()
        t.opens("a")
        t.says("a", SENT)
        t.page.started(true, false)
        assertEquals("a" to PasswordPage.WHO, t.posted.last())
        t.says("a", HI)
        assertFalse(t.last("go")!!.getBoolean("watch"))
        t.says("b", HI)
        assertTrue(t.last("go")!!.getBoolean("watch"))
    }

    @Test fun aHelloThatComesBeforeThePageStartIsAskedAgain() {
        val t = Tab()
        t.opens("a")
        t.says("b", HI)
        t.page.started(false, false)
        assertEquals("b" to PasswordPage.STOP, t.posted.last())
        t.says("b", BOX)
        assertNull(t.box)
        t.page.started(true, false)
        t.says("b", HI)
        t.says("b", BOX)
        assertNotNull(t.box)
    }

    @Test fun aPrivateTabFillsAndNeverSaves() {
        val t = Tab()
        t.opens("a", private = true)
        assertFalse(t.last("go")!!.getBoolean("save"))
        // Even if the text came.
        t.says("a", SENT)
        t.says("a", """{"t":"named","u":"anna"}""")
        t.says("a", BOX)
        assertEquals(emptyList<String>(), t.outcomes())
        assertNotNull(t.box)
    }

    @Test fun framesHttpAndOldDocumentsAreNotHeard() {
        val t = Tab()
        t.opens("a")
        t.says("frame", HI, "https://ads.example", main = false)
        t.says("frame", SENT, main = false)
        t.says("old", SENT)
        t.says("a", SENT, main = false)
        assertEquals(emptyList<String>(), t.outcomes())
        val plain = Tab()
        plain.page.started(true, false)
        plain.says("a", HI, "http://shop.example")
        plain.says("b", HI, "null")
        assertEquals(emptyList<Pair<String, String>>(), plain.posted)
    }

    @Test fun thePhonesAppInChargeMeansSilence() {
        val t = Tab()
        t.opens("a", maglev = false)
        t.says("a", BOX)
        t.says("a", SENT)
        assertNull(t.box)
        assertEquals(emptyList<String>(), t.outcomes())
        assertEquals(listOf("a" to PasswordPage.STOP), t.posted)
    }

    @Test fun theDeskHearsWhetherTheBoxIsInAPrivateTab() {
        val t = Tab()
        t.opens("a", private = true)
        t.says("a", BOX)
        assertTrue(t.box!!.privateTab)
        t.opens("b")
        t.says("b", BOX)
        assertFalse(t.box!!.privateTab)
    }

    @Test fun choosingThePhonesAppClosesWhatIsOpen() {
        val t = Tab()
        t.opens("a")
        t.says("a", SENT)
        t.says("a", BOX)
        t.page.stop()
        t.says("a", BOX)
        t.says("a", IN)
        assertNull(t.box)
        assertEquals(mapOf("fillId" to null), t.events.last())
        assertEquals(listOf("sent"), t.outcomes())
    }

    @Test fun theScreenHearsOfABoxOnlyWhenThereIsSomethingToFill() {
        val t = Tab()
        t.names = null
        t.opens("a")
        t.says("a", BOX)
        t.says("a", BLUR)
        assertEquals(emptyList<Any>(), t.events)
        assertEquals(1, t.empty)
        t.names = mapOf("fillId" to "f_2")
        t.says("a", BOX)
        t.says("a", BLUR)
        assertEquals(listOf(mapOf("fillId" to "f_2"), mapOf("fillId" to null)), t.events)
        assertEquals(1, t.empty)
    }

    @Test fun namesThatComeAfterTheBoxLostTheFocusAreDropped() {
        val t = Tab()
        var late: ((Map<String, Any?>?) -> Unit)? = null
        val slow = object : PageDesk by t {
            override fun boxShown(spot: Spot, names: (Map<String, Any?>?) -> Unit) { late = names }
        }
        val page = PasswordPage<String>(slow, { _, _ -> }, { ms, run -> if (ms == 0L) run() }, { t.events += it }, { t.empty++ }, { 0 }, { 0L })
        page.started(true, false)
        page.message("a", shop, true, HI)
        page.message("a", shop, true, BOX)
        page.message("a", shop, true, BLUR)
        late!!(mapOf("fillId" to "f_1"))
        assertEquals(emptyList<Any>(), t.events)
    }

    /** Runs the fill the way the desk does and collects what it returns. */
    private fun Tab.fill(spot: Spot = box!!): MutableList<Boolean> {
        val done = mutableListOf<Boolean>()
        val run: suspend () -> Boolean = { spot.fill("anna", Secret("made-up-2")) }
        run.startCoroutine(Continuation(EmptyCoroutineContext) { done += it.getOrThrow() })
        return done
    }

    @Test fun aFillGoesToTheDocumentThatShowedTheBox() {
        val t = Tab()
        t.opens("a")
        t.says("a", BOX)
        val done = t.fill()
        val (to, message) = t.posted.last()
        assertEquals("a", to)
        val m = JSONObject(message)
        assertEquals("fill", m.getString("t"))
        assertEquals(1, m.getInt("n"))
        assertEquals("made-up-2", m.getString("p"))
        val number = m.getInt("k")
        t.says("a", JSONObject().put("t", "filled").put("k", number + 1).put("ok", true).toString())
        assertEquals(emptyList<Boolean>(), done)
        t.says("a", JSONObject().put("t", "filled").put("k", number).put("ok", true).toString())
        t.timers.forEach { it() }
        assertEquals(listOf(true), done)
    }

    /** Maglev's prompt, its list and its question take the focus from the page, and the page is asked again when it is back. */
    @Test fun theUnlockIsNotLeavingThePage() {
        val t = Tab()
        t.opens("a")
        t.says("a", BOX)
        val tapped = t.box!!
        t.says("a", BLUR)
        t.page.shown()
        t.says("a", HI)
        t.says("a", BOX)
        assertTrue(tapped.same(t.box!!))
        t.says("a", BLUR)
        t.fill(tapped)
        assertEquals("made-up-2", t.last("fill")!!.getString("p"))
    }

    @Test fun nothingIsPostedWhenThePageOrTheBoxIsAnother() {
        val changes = listOf<(Tab) -> Unit>(
            { it.page.started(true, false) },
            { it.opens("b") },
            { it.opens("b"); it.says("b", BOX) },
            { it.says("a", """{"t":"box","n":2,"p":true,"u":true}""") },
            { it.page.hidden() },
            { it.page.stop() },
            { it.page.gone() },
        )
        changes.forEachIndexed { i, change ->
            val t = Tab()
            t.opens("a")
            t.says("a", BOX)
            val tapped = t.box!!
            change(t)
            assertTrue("change $i", t.box?.same(tapped) != true)
            assertEquals("change $i", listOf(false), t.fill(tapped))
            assertNull("change $i", t.last("fill"))
        }
    }

    @Test fun thePageThatAsksForTheNameFirstGetsNoPassword() {
        val t = Tab()
        t.opens("a")
        t.says("a", """{"t":"box","n":1,"p":false,"u":true}""")
        t.fill()
        assertEquals("anna", t.last("fill")!!.getString("u"))
        assertFalse(t.last("fill")!!.has("p"))
    }

    @Test fun aPageThatNeverAnswersEndsTheFill() {
        val t = Tab()
        t.opens("a")
        t.says("a", BOX)
        val done = t.fill()
        t.timers.forEach { it() }
        assertEquals(listOf(false), done)
    }

    @Test fun aFloodOfMessagesIsCutOff() {
        val t = Tab()
        t.opens("a")
        repeat(5000) { t.says("a", SENT) }
        assertTrue(t.forms.size < PasswordPage.MAX_MESSAGES)
        t.clock += PasswordPage.WINDOW_MS + 1
        val before = t.forms.size
        t.says("a", SENT)
        assertEquals(before + 1, t.forms.size)
    }

    @Test fun whatThePageSaysHasNoTextForm() {
        val sent = PageSays.parse(SENT) as PageSays.Sent
        assertFalse("$sent ${sent.password}".contains("made-up"))
        assertNull(PageSays.parse("made-up-1"))
        assertNull(PageSays.parse("""{"t":"sent","k":"login","u":"","p":""}"""))
        assertNull(PageSays.parse("""{"t":"sent","k":"other","u":"","p":"x"}"""))
        assertNull(PageSays.parse("""{"t":"sent","k":"login","u":"","p":"${"x".repeat(4001)}"}"""))
        assertNull(PageSays.parse(null))
    }
}
