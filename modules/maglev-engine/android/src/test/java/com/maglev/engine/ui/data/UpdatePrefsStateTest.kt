package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The two saved payloads against utils/prefs/update.ts and utils/prefs/lists.ts: the same keys,
 * the same defaults, the same tolerant parse, and a write that changes one field only.
 */
class UpdatePrefsStateTest {
    @Test
    fun `an empty payload is every default`() {
        assertEquals(UpdatePrefs(), updatePrefsOf(null))
        assertEquals(UpdatePrefs(), updatePrefsOf(""))
        assertEquals(UpdatePrefs(), updatePrefsOf("not json"))
        assertEquals(ListPrefs(), listPrefsOf(null))
    }

    @Test
    fun `a known mode is kept and an unknown one falls back`() {
        assertEquals("ask", updatePrefsOf("""{"updateMode":"ask"}""").updateMode)
        assertEquals("auto", updatePrefsOf("""{"updateMode":"auto"}""").updateMode)
        assertEquals("download", updatePrefsOf("""{"updateMode":"hourly"}""").updateMode)
    }

    @Test
    fun `only a saved false turns a flag off`() {
        assertTrue(updatePrefsOf("""{"updateAutoCheck":"no"}""").updateAutoCheck)
        assertTrue(updatePrefsOf("""{"updateAutoCheck":true}""").updateAutoCheck)
        assertFalse(updatePrefsOf("""{"updateAutoCheck":false}""").updateAutoCheck)
        assertFalse(updatePrefsOf("""{"showHighlights":false}""").showHighlights)
        assertTrue(listPrefsOf("""{"listsAutoCheck":true}""").listsAutoCheck)
        assertFalse(listPrefsOf("""{"listsAutoCheck":false}""").listsAutoCheck)
    }

    @Test
    fun `a write changes one field and keeps every other one`() {
        val saved = """{"updateMode":"ask","pending":{"path":"/tmp/a.apk"},"skippedVersion":"12","lastCheckAt":99}"""
        val written = prefsWith(saved, "updateMode", "auto")
        assertEquals("auto", updatePrefsOf(written).updateMode)
        val again = org.json.JSONObject(written)
        assertEquals("12", again.optString("skippedVersion"))
        assertEquals(99L, again.optLong("lastCheckAt"))
        assertEquals("/tmp/a.apk", again.optJSONObject("pending")?.optString("path"))
    }

    @Test
    fun `a write into an empty payload makes one`() {
        assertEquals("""{"updateAutoCheck":false}""", prefsWith(null, "updateAutoCheck", false))
        assertNull(org.json.JSONObject(prefsWith("""{"a":1}""", "a", null)).opt("a"))
    }

    @Test
    fun `the list prefs read the saved times and the sources file's date`() {
        val raw =
            """{"listsAutoCheck":false,"lastListCheckAt":1000,"lastSourcesOkAt":2000,"appliedSerial":7,
               "sourcesFile":{"schema":1,"serial":7,"generatedAt":"2026-11-14T14:50:00Z"}}"""
        val p = listPrefsOf(raw)
        assertFalse(p.listsAutoCheck)
        assertEquals(1000L, p.lastListCheckAt)
        assertEquals(2000L, p.lastSourcesOkAt)
        assertEquals(7, p.appliedSerial)
        assertTrue((p.sourcesGeneratedAt ?: 0) > 0)
    }

    @Test
    fun `a sources file that would not validate is no file`() {
        // validateFile keeps only schema 1 with a positive serial, and appliedSerial is that serial.
        val noSchema = listPrefsOf("""{"sourcesFile":{"serial":7,"generatedAt":"2026-11-14T14:50:00Z"},"appliedSerial":7}""")
        assertFalse(noSchema.hasSourcesFile)
        assertEquals(0, noSchema.appliedSerial)
        val noSerial = listPrefsOf("""{"sourcesFile":{"schema":1,"serial":0}}""")
        assertFalse(noSerial.hasSourcesFile)
        // The stored appliedSerial is not trusted over the file.
        assertEquals(0, listPrefsOf("""{"sourcesFile":{"schema":1,"serial":0},"appliedSerial":9}""").appliedSerial)
    }

    @Test
    fun `the store writes one field and keeps the rest`() {
        val kv =
            object : UpdateKv {
                val saved = mutableMapOf(UPDATE_PREFS_KEY to """{"updateMode":"ask","pending":{"path":"/a.apk"},"updateAutoCheck":false}""")
                override fun read(key: String): String? = saved[key]
                override fun write(key: String, value: String) { saved[key] = value }
            }
        val store = UpdatesStore(kv)
        store.reload()
        assertEquals("ask", store.prefs.value.updateMode)
        assertFalse(store.prefs.value.updateAutoCheck)
        store.setUpdateMode("auto")
        assertEquals("auto", updatePrefsOf(kv.saved[UPDATE_PREFS_KEY]).updateMode)
        assertFalse(updatePrefsOf(kv.saved[UPDATE_PREFS_KEY]).updateAutoCheck)
        assertTrue(kv.saved[UPDATE_PREFS_KEY]!!.contains("\"pending\""))
        // A no-op change writes nothing.
        val before = kv.saved[UPDATE_PREFS_KEY]
        store.setUpdateMode("auto")
        assertEquals(before, kv.saved[UPDATE_PREFS_KEY])
    }

    @Test
    fun `the ISO dates the sources file writes parse`() {
        val z = isoMillis("2026-11-14T14:50:00Z")
        assertTrue((z ?: 0) > 0)
        assertEquals(z, isoMillis("2026-11-14T14:50:00.000Z"))
        // No zone: Date.parse reads the time as local, so it parses but is not the Z instant.
        assertTrue((isoMillis("2026-11-14T14:50:00") ?: 0) > 0)
        // An offset this parser does not read is refused, never half-read as local time.
        assertNull(isoMillis("2026-11-14T14:50:00+02:00"))
        assertNull(isoMillis("yesterday"))
    }
}
