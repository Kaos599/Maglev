package com.maglev.engine.ui.screens.settings.about

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The crash log read, the start-up note merge and the saved array, against utils/crashLog.ts. */
class AboutCrashLogTest {
    private class MemoryKv(var value: String? = null) : CrashLogKv {
        override fun read(): String? = value

        override fun write(value: String) {
            this.value = value
        }
    }

    @Test fun isoTimeIsJavaScriptsToISOString() {
        assertEquals("1970-01-01T00:00:00.000Z", isoTime(0))
        assertEquals("2023-11-14T22:13:20.123Z", isoTime(1_700_000_000_123))
    }

    @Test fun aSavedEntryKeepsItsFields() {
        val entries = parseCrashEntries(
            """[{"time":"t","appVersion":"1.7.0","route":"/x","name":"E","message":"m","stack":"s","isFatal":true,"source":"boundary"}]""",
        )
        assertEquals(
            listOf(CrashEntry("t", "1.7.0", "/x", "E", "m", "s", isFatal = true, source = "boundary")),
            entries,
        )
    }

    @Test fun anUnreadableLogIsEmpty() {
        assertEquals(emptyList<CrashEntry>(), parseCrashEntries("not json"))
        assertEquals(emptyList<CrashEntry>(), parseCrashEntries(null))
        assertEquals(emptyList<CrashEntry>(), parseCrashEntries(""))
    }

    @Test fun noStartupNoteMeansNoRewrite() = assertNull(mergeStartupNotes("[]", "[]", now = 0, appVersion = "1.7.0"))

    @Test fun aStartupNoteBecomesASlowStart() {
        val raw = mergeStartupNotes(
            storedRaw = "[]",
            startupRaw = """[{"time":0,"version":"1.7.0","message":"see https://x.example/a","stuck":false}]""",
            now = 1,
            appVersion = "fallback",
        )!!
        val entry = JSONArray(raw).getJSONObject(0)
        assertEquals("1970-01-01T00:00:00.000Z", entry.getString("time"))
        assertEquals("1.7.0", entry.getString("appVersion"))
        assertEquals("start", entry.getString("route"))
        assertEquals("Start", entry.getString("name"))
        assertEquals("see <link>", entry.getString("message"))
        assertEquals("", entry.getString("stack"))
        assertEquals(false, entry.getBoolean("isFatal"))
        assertEquals("startup", entry.getString("source"))
    }

    @Test fun aStuckNoteIsACrashAndKeepsTheFallbackVersion() {
        val raw = mergeStartupNotes(null, """[{"message":"stuck","stuck":true}]""", now = 0, appVersion = "1.7.0")!!
        val entry = JSONArray(raw).getJSONObject(0)
        assertEquals("stuck", entry.getString("source"))
        assertEquals("1.7.0", entry.getString("appVersion"))
        assertEquals("1970-01-01T00:00:00.000Z", entry.getString("time"))
    }

    @Test fun aNoteWithoutAMessageIsSkipped() {
        assertNull(mergeStartupNotes("[]", """[{"time":1},{"message":2}]""", now = 0, appVersion = "1"))
    }

    @Test fun theCapDropsTheOldest() {
        val stored = JSONArray()
        repeat(25) { i -> stored.put(org.json.JSONObject().put("message", "old $i").put("source", "global")) }
        val raw = mergeStartupNotes(stored.toString(), """[{"message":"new"}]""", now = 0, appVersion = "1")!!
        val merged = JSONArray(raw)
        assertEquals(MAX_CRASHES, merged.length())
        // 19 of the old ones make room for the note, and the newest old one is still there.
        assertEquals("old 6", merged.getJSONObject(0).getString("message"))
        assertEquals("old 24", merged.getJSONObject(18).getString("message"))
        assertEquals("new", merged.getJSONObject(19).getString("message"))
    }

    @Test fun moreNotesThanTheCapKeepTheNewest() {
        val notes = (1..25).joinToString(",", prefix = "[", postfix = "]") { """{"message":"note $it"}""" }
        val merged = JSONArray(mergeStartupNotes("[]", notes, now = 0, appVersion = "1")!!)
        assertEquals(MAX_CRASHES, merged.length())
        assertEquals("note 6", merged.getJSONObject(0).getString("message"))
        assertEquals("note 25", merged.getJSONObject(19).getString("message"))
    }

    @Test fun theStoreMergesOnceAndClears() {
        val kv = MemoryKv("""[{"message":"saved","source":"global"}]""")
        var notes = """[{"message":"note"}]"""
        val log = AboutCrashLog(kv, takeStartupNotes = { notes.also { notes = "[]" } }, appVersion = { "1.7.0" })
        val entries = log.entries()
        assertEquals(2, entries.size)
        assertEquals("saved", entries[0].message)
        assertEquals("note", entries[1].message)
        assertTrue(kv.value!!.contains("saved"))
        // The note was taken: a second read has only what was saved.
        assertEquals(2, log.entries().size)
        log.clear()
        assertEquals("[]", kv.value)
    }
}
