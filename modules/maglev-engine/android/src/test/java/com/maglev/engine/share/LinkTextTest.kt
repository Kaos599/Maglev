package com.maglev.engine.share

import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Runs the vectors in `modules/maglev-engine/src/linkText.fixture.json`, the same file the node test reads. */
class LinkTextTest {
    private val fixture: JSONObject by lazy {
        val candidates = listOf(
            "../src/linkText.fixture.json", // Gradle runs unit tests from the android/ folder
            "src/linkText.fixture.json",
            "modules/maglev-engine/src/linkText.fixture.json",
        )
        val f = candidates.map { File(it) }.firstOrNull { it.exists() }
            ?: error("linkText.fixture.json not found from ${File(".").absolutePath}")
        JSONObject(f.readText())
    }

    private fun rows(key: String): List<JSONObject> {
        val a: JSONArray = fixture.getJSONArray(key)
        assertTrue("$key has rows", a.length() > 5)
        return (0 until a.length()).map { a.getJSONObject(it) }
    }

    private fun str(o: JSONObject, k: String): String? = if (o.isNull(k)) null else o.getString(k)

    @Test fun joinsALinkWithRawSpaces() {
        for (o in rows("join")) {
            assertEquals(o.getString("label"), o.getString("out"), LinkText.join(o.getString("text")))
            assertEquals("${o.getString("label")}, twice", o.getString("out"), LinkText.join(o.getString("out")))
        }
    }

    @Test fun aLinkFromAnAppIsAllLink() {
        for (o in rows("app")) assertEquals(o.getString("label"), str(o, "out"), LinkText.fromApp(o.getString("text")))
    }

    @Test fun readsTheFileASignedLinkNames() {
        for (o in rows("attachment")) {
            val got = LinkText.attachment(o.getString("url"))
            assertEquals(o.getString("label"), o.getBoolean("file"), got != null)
            assertEquals("${o.getString("label")} name", str(o, "name"), got?.name)
        }
    }

    @Test fun knowsALinkPastItsOwnDate() {
        val now = fixture.getLong("now")
        for (o in rows("expired")) assertEquals(o.getString("label"), o.getBoolean("expired"), LinkText.expired(o.getString("url"), now))
    }

    @Test fun onlyARefusalIsExplainedByTheDate() {
        fun probe(code: String, status: Int? = null): Map<String, Any?> = mapOf("ok" to false, "code" to code, "http_status" to status)
        for (p in listOf(probe("LINK_REFUSED", 403), probe("AUTH_REQUIRED", 401), probe("HTTP_STATUS", 400), probe("HTTP_STATUS", 410))) {
            assertTrue(p.toString(), QuickShareAdd.refused(p))
        }
        for (p in listOf(probe("NETWORK"), probe("HTTP_STATUS", 503), probe("HTTP_STATUS", 429), probe("HTTP_STATUS"), probe("NOT_A_FILE", 200), mapOf<String, Any?>("ok" to true))) {
            assertTrue(p.toString(), !QuickShareAdd.refused(p))
        }
    }

    @Test fun decodesAsTheAppDoes() {
        assertEquals("a b+é😀", LinkText.decodeOrNull("a%20b+%C3%A9%F0%9F%98%80"))
        for (bad in listOf("caf%E9", "100%", "%zz", "%C3x", "%ED%A0%80", "%C0%80")) assertEquals(bad, null, LinkText.decodeOrNull(bad))
    }

    /** Joining may add to a link, but never decide which site it goes to: that is the one a reader that stops at the first space finds. */
    @Test fun aJoinedLinkKeepsItsSite() {
        val plain = Regex("https?://[^\\s\\x{a0}\\x{3000}\"'<>]+", RegexOption.IGNORE_CASE)
        fun site(url: String) = LinkText.trimEnding(url.substringAfter("//").split('/', '?', '#')[0]).lowercase()
        fun same(text: String) {
            val all = plain.findAll(text).map { site(it.value) }.toList()
            val joined = plain.findAll(LinkText.join(text)).map { site(it.value) }.toList()
            assertEquals(text, all.firstOrNull(), joined.firstOrNull())
            assertTrue(text, all.containsAll(joined))
            LinkText.fromApp(text)?.let { assertEquals(text, all.first(), site(it)) }
        }
        for (key in listOf("join", "typed", "app")) for (o in rows(key)) same(o.getString("text"))
        val pieces = listOf(
            "https://a.test", "https://a.test/x?d=attachment; filename=", "http://b.test/y", "https://nas.test:8443", "https://me:my", "https://u:p@c.test/", "https://[2001:db8::1]",
            "@evil.test/", "@", "me@evil.test", "evil.test/x", "//evil.test", "\\", "/", "?", "?a=1", "&", "&b=2", "=", ";", "; c=", "%", "%2", "%3B", "k=v", "\"", "=\"", "'", "<", ">", "(", ")", "#", ",", ".", ":",
            "filename=", "*=UTF-8''", "App.apk", "word", " ", " ", " ", " ", "\n", "\n", "\r\n", "\t", "　",
        )
        val random = java.util.Random(1137)
        repeat(20_000) {
            same(pieces[random.nextInt(7)] + (0..3 + random.nextInt(8)).joinToString("") { pieces[random.nextInt(pieces.size)] })
        }
    }

    /** Another app can share any text, so work that grows with the square of its length would hold the card. */
    @Test(timeout = 20_000) fun longTextIsReadQuickly() {
        val n = 200_000
        val texts = listOf(
            "https://x.test/get?filename=a " + ")".repeat(n) + "x",
            "https://x.test/a" + ")".repeat(n) + "x",
            "https://x.test/a?b=c " + ".".repeat(n) + "x &d=e",
            "https://x.test/a?b=c" + " ".repeat(n) + "x &d=e",
            "https://".repeat(n / 8) + "a",
            "https://a.torrentx".repeat(n / 16),
            "https://x.test/a?b= " + "a.".repeat(n / 2),
            "https://x.test/a?b=" + "\n&c=".repeat(n / 4),
            "https://x.test/a?b=c two words ".repeat(n / 30),
            "https://me:my " + "pass ".repeat(n / 5),
        )
        for (t in texts) {
            LinkText.join(t)
            LinkText.fromApp(t)
            LinkText.attachment(t)
            LinkFinder.countLinks(t)
            ShareClassify.classify(t, null)
        }
    }

    @Test fun nullTextHoldsNothing() {
        assertEquals("", LinkText.join(null))
        assertEquals(null, LinkText.fromApp(null))
    }
}
