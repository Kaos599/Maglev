package com.maglev.engine.browser.passwords.page

import com.maglev.engine.browser.passwords.Secret
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The steps are those of specs/password-capture. Passwords here are made up. */
class PasswordPageTest {
    private val shop = "https://shop.example"

    private class Tab : PageDesk {
        val said = mutableListOf<String>()
        val posted = mutableListOf<Pair<String, String>>()
        val events = mutableListOf<Map<String, Any?>>()
        val forms = mutableListOf<SentForm>()
        val timers = mutableListOf<() -> Unit>()
        var box: PageBox? = null
        var names: Map<String, Any?>? = mapOf("fillId" to "f_1")
        var wants = true
        var loads = 0
        var clock = 0L
        val page = PasswordPage<String>({ this }, { c, m -> posted += c to m }, { ms, run -> if (ms == 0L) run() else timers.add(run) }, { events += it }, { loads }, { clock })

        override fun wantsTyped(origin: String) = wants
        override fun pageStarted(tab: Any, origin: String?) { said += "page $origin" }
        override fun named(tab: Any, origin: String, username: String) { said += "named $origin $username" }
        override fun sent(tab: Any, form: SentForm) { forms += form; said += if (form.fresh) "new" else "sent" }
        override fun accepted(tab: Any) { said += "in" }
        override fun refused(tab: Any) { said += "no" }
        override fun boxShown(tab: Any, box: PageBox, names: (Map<String, Any?>?) -> Unit) { this.box = box; names(this.names) }
        override fun boxLeft(tab: Any) { box = null }

        fun says(doc: String, message: String, origin: String = "https://shop.example", main: Boolean = true) = page.message(doc, origin, main, message)
        /** A page starts and says hello. */
        fun opens(doc: String, url: String = "https://shop.example/login", maglev: Boolean = true, private: Boolean = false) {
            page.started(url, maglev, private)
            says(doc, HI, url.substringBefore("/login"))
        }
        fun last(type: String) = posted.map { JSONObject(it.second) }.lastOrNull { it.getString("t") == type }
    }

    private companion object {
        const val HI = """{"t":"hi"}"""
        const val SENT = """{"t":"sent","k":"login","u":"anna","p":"made-up-1"}"""
        const val NEW = """{"t":"sent","k":"new","u":"anna","p":"made-up-1"}"""
        const val IN = """{"t":"in"}"""
        const val NO = """{"t":"no"}"""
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
        assertEquals(shop, t.forms.single().origin)
        assertEquals("made-up-1", t.forms.single().password.text())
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
        t.page.started("$shop/home", true, false)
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
        t.page.started("$shop/next", false, false)
        assertEquals("b" to PasswordPage.STOP, t.posted.last())
        t.says("b", BOX)
        assertNull(t.box)
        t.page.started("$shop/next", true, false)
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

    @Test fun aSiteOnTheNeverListKeepsItsTextInThePage() {
        val t = Tab()
        t.wants = false
        t.opens("a")
        assertFalse(t.last("go")!!.getBoolean("save"))
        t.says("a", SENT)
        assertEquals(emptyList<String>(), t.outcomes())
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
        plain.page.started("http://shop.example/", true, false)
        plain.says("a", HI, "http://shop.example")
        plain.says("b", HI, "null")
        assertEquals(emptyList<Pair<String, String>>(), plain.posted)
        assertEquals("page null", plain.said.single())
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
        t.says("a", """{"t":"blur"}""")
        assertEquals(emptyList<Any>(), t.events)
        t.names = mapOf("fillId" to "f_2")
        t.says("a", BOX)
        t.says("a", """{"t":"blur"}""")
        assertEquals(listOf(mapOf("fillId" to "f_2"), mapOf("fillId" to null)), t.events)
    }

    private fun Tab.fill(b: PageBox = box!!, password: String? = "made-up-2"): MutableList<Boolean> {
        val done = mutableListOf<Boolean>()
        b.fill("anna", password?.let { Secret(it) }) { done += it }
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
        t.says("a", """{"t":"filled","k":${m.getInt("k") + 1},"ok":true}""")
        assertEquals(emptyList<Boolean>(), done)
        t.says("a", """{"t":"filled","k":${m.getInt("k")},"ok":true}""")
        t.timers.forEach { it() }
        assertEquals(listOf(true), done)
    }

    @Test fun nothingIsPostedWhenThePageOrTheBoxIsAnother() {
        val changes = listOf<(Tab) -> Unit>(
            { it.page.started("https://shop.example/login", true, false) },
            { it.opens("b") },
            { it.says("a", """{"t":"box","n":2,"p":true,"u":true}""") },
            { it.says("a", """{"t":"blur"}""") },
            { it.page.hidden() },
            { it.page.stop() },
            { it.page.gone() },
        )
        changes.forEachIndexed { i, change ->
            val t = Tab()
            t.opens("a")
            t.says("a", BOX)
            val tapped = t.box!!
            assertTrue(tapped.alive)
            change(t)
            assertFalse("change $i", tapped.alive)
            assertEquals(listOf(false), t.fill(tapped))
            assertNull("change $i", t.last("fill"))
        }
    }

    @Test fun aNameAloneNeverGetsAPassword() {
        val t = Tab()
        t.opens("a")
        t.says("a", """{"t":"box","n":1,"p":false,"u":true}""")
        assertFalse(t.box!!.takesPassword)
        assertEquals(listOf(false), t.fill())
        t.fill(password = null)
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
