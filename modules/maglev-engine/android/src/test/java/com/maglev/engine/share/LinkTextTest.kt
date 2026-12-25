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

    @Test fun nullTextHoldsNothing() {
        assertEquals("", LinkText.join(null))
        assertEquals(null, LinkText.fromApp(null))
    }
}
