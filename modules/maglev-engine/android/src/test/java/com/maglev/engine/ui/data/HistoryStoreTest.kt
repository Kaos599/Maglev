package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * HistoryStore's own rules, over a fake database: what it does before and after each statement
 * (the schema once, the prune, one version bump per write, the restore transaction), not what
 * SQLite does with them. The SQL itself is pinned against utils/history/store.ts by
 * HistoryStateTest and scripts/test-compose-history.js.
 */
class HistoryStoreTest {
    private class FakeDb : HistoryDb {
        val execs = mutableListOf<String>()
        val runs = mutableListOf<HistorySql>()
        val selects = mutableListOf<HistorySql>()

        /** What every SELECT returns. */
        var rows: List<Map<String, Any?>> = emptyList()

        /** How many rows a DELETE or INSERT reports. */
        var changes = 1

        /** A statement containing this text throws, as a locked database would. */
        var failOn: String? = null

        override fun exec(sql: String) {
            if (failOn != null && sql.contains(failOn!!)) throw IllegalStateException("boom")
            execs += sql
        }

        override fun run(sql: String, params: List<Any?>): Int {
            if (failOn != null && sql.contains(failOn!!)) throw IllegalStateException("boom")
            runs += HistorySql(sql, params)
            return changes
        }

        override fun all(sql: String, params: List<Any?>): List<Map<String, Any?>> {
            selects += HistorySql(sql, params)
            return rows
        }
    }

    private fun row(url: String, last: Long) =
        mapOf("url" to url, "title" to "T", "host" to "h.example", "first_visited" to 1L, "last_visited" to last, "visits" to 2L)

    /** A store that has opened once, so a test counts only the bumps of its own action. */
    private fun open(db: FakeDb): HistoryStore = HistoryStore(db, { true }, now = { 1000L }).also { it.init() }

    @Test
    fun `init creates the pages schema once and prunes`() {
        val db = FakeDb()
        val store = HistoryStore(db, { true }, now = { 1000L })
        store.init()
        store.init()
        assertEquals(HISTORY_SCHEMA, db.execs)
        val prunes = db.runs.filter { it.sql.startsWith("DELETE") }
        assertEquals(historyPruneSql(1000L), prunes)
    }

    @Test
    fun `an init that fails is tried again`() {
        val db = FakeDb()
        db.failOn = "CREATE TABLE"
        val store = HistoryStore(db, { true }, now = { 1000L })
        store.init()
        assertEquals(0, db.runs.size)
        db.failOn = null
        store.init()
        assertTrue(db.execs.any { it.contains("CREATE TABLE IF NOT EXISTS pages") })
    }

    @Test
    fun `list maps the rows and runs the TS query`() {
        val db = FakeDb()
        db.rows = listOf(row("https://a.example", 50))
        val store = HistoryStore(db, { true }, now = { 1000L })
        val list = store.list("Cat", 100, before = 900)
        assertEquals(listOf(HistoryEntry("https://a.example", "T", "h.example", 1, 50, 2)), list)
        assertEquals(historyListSql("Cat", 100, 900), db.selects.last())
    }

    @Test
    fun `removing pages deletes them in chunks and returns what went`() {
        val db = FakeDb()
        db.rows = listOf(row("https://a.example", 50))
        val store = open(db)
        val base = store.version.value
        val urls = (0..HISTORY_CHUNK).map { "https://$it.example" }
        val removed = store.removePages(urls)
        assertEquals(2, removed.size)
        val deletes = db.runs.filter { it.sql.startsWith("DELETE FROM pages WHERE url IN") }
        assertEquals(2, deletes.size)
        assertEquals(HISTORY_CHUNK, deletes[0].args.size)
        assertEquals(1, deletes[1].args.size)
        assertEquals(base + 1, store.version.value)
        // The same address twice is removed once.
        store.removePages(listOf("https://a.example", "https://a.example"))
        val again = db.runs.filter { it.sql.startsWith("DELETE FROM pages WHERE url IN") }
        assertEquals(1, again.last().args.size)
    }

    @Test
    fun `removing a host normalises it`() {
        val db = FakeDb()
        db.rows = listOf(row("https://a.example", 50))
        val store = open(db)
        store.removeHost(" WWW.Example.COM ")
        assertEquals("DELETE FROM pages WHERE host = ?", db.runs.last().sql)
        assertEquals(listOf<Any?>("example.com"), db.runs.last().args)
    }

    @Test
    fun `a removal with nothing removed does not bump the version`() {
        val db = FakeDb()
        val store = open(db)
        val base = store.version.value
        store.removePages(emptyList())
        store.removeHost("example.com")
        assertEquals(base, store.version.value)
    }

    @Test
    fun `restore runs in one transaction`() {
        val db = FakeDb()
        val store = open(db)
        val base = store.version.value
        val rows = listOf(HistoryEntry("a", "A", "h", 1, 2, 1), HistoryEntry("b", "B", "h", 3, 4, 2))
        store.restorePages(rows)
        assertEquals(listOf("BEGIN"), db.execs.filter { it == "BEGIN" })
        assertEquals(listOf("COMMIT"), db.execs.filter { it == "COMMIT" })
        assertEquals(2, db.runs.count { it.sql == HISTORY_RESTORE_SQL })
        assertEquals(historyRestoreArgs(rows[0]), db.runs.first { it.sql == HISTORY_RESTORE_SQL }.args)
        assertEquals(base + 1, store.version.value)
    }

    @Test
    fun `a failed restore rolls back and keeps the version`() {
        val db = FakeDb()
        val store = open(db)
        val base = store.version.value
        db.failOn = "INSERT"
        try {
            store.restorePages(listOf(HistoryEntry("a", "A", "h", 1, 2, 1)))
            fail("the restore should have thrown")
        } catch (_: IllegalStateException) {
        }
        assertTrue(db.execs.contains("ROLLBACK"))
        assertFalse(db.execs.contains("COMMIT"))
        assertEquals(base, store.version.value)
    }

    @Test
    fun `clear deletes a range and bumps only when rows went`() {
        val db = FakeDb()
        val store = open(db)
        val base = store.version.value
        db.changes = 0
        assertEquals(0, store.clearRange(HistoryRange.ALL, 1000L))
        assertEquals(base, store.version.value)
        db.changes = 3
        assertEquals(3, store.clearRange(HistoryRange.WEEK, 1000L))
        assertEquals(base + 1, store.version.value)
        assertEquals(historyClearSql(HistoryRange.WEEK, 1000L), db.runs.last())
    }

    @Test
    fun `save history is read each time, not cached`() {
        var on = true
        val store = HistoryStore(FakeDb(), { on }, now = { 1000L })
        assertTrue(store.keepsHistory())
        on = false
        assertFalse(store.keepsHistory())
    }
}
