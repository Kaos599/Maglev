package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import com.maglev.engine.platform.sqlite.Sqlite
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The SQL surface the history store needs, the same three calls the TypeScript store's
 * `HistoryDb` has. The app uses the SQLite bridge; a test can hand in its own.
 */
internal interface HistoryDb {
    fun exec(sql: String)

    /** Runs one statement and returns how many rows changed. */
    fun run(sql: String, params: List<Any?> = emptyList()): Int

    fun all(sql: String, params: List<Any?> = emptyList()): List<Map<String, Any?>>
}

/**
 * The one `maglev-history.db`, through the same SQLite bridge the React Native store uses
 * (platform/sqlite/Sqlite.kt opens the file expo-sqlite kept). Opened on first use, so a screen
 * that never shows costs nothing.
 */
private class SqliteHistoryDb(context: Context) : HistoryDb {
    private val app: Context = context.applicationContext
    private val handle: Int by lazy { Sqlite.open(app, HISTORY_DB_NAME) }

    override fun exec(sql: String) {
        Sqlite.exec(handle, sql)
    }

    override fun run(sql: String, params: List<Any?>): Int =
        (Sqlite.run(handle, sql, params)["changes"] as? Number)?.toInt() ?: 0

    override fun all(sql: String, params: List<Any?>): List<Map<String, Any?>> = Sqlite.all(handle, sql, params)
}

/**
 * Browser history over the one history database (utils/history/store.ts is the React Native
 * side of the same rules). It never keeps its own copy of the rows: every read asks the
 * database, so the two UIs cannot disagree about a page.
 *
 * [version] changes after every write this store makes, the way `useHistoryVersion` reloads
 * the React Native list. The `keepsHistory` answer is read from the one browser prefs payload
 * each time, not cached.
 */
internal class HistoryStore(
    private val db: HistoryDb,
    private val keepsHistory: () -> Boolean,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val _version = MutableStateFlow(0)

    /** Changes after every write, so a screen reloads its list. */
    val version: StateFlow<Int> = _version.asStateFlow()

    private val lock = Any()
    private var initialized = false

    /** Whether the browser keeps pages at all; the empty state says which of the two it is. */
    fun keepsHistory(): Boolean = keepsHistory.invoke()

    /** Opens, creates and prunes; safe to call again as Retry. Never throws (initHistory). */
    fun init(at: Long = now()) {
        try {
            ensure(at)
        } catch (_: Throwable) {
            // Unavailable: every call below degrades as the spec says.
        }
    }

    private fun ensure(at: Long) {
        synchronized(lock) {
            if (initialized) return
            for (sql in HISTORY_SCHEMA) db.exec(sql)
            pruneLocked(at)
            initialized = true
        }
    }

    private fun notifyChanged() {
        _version.value = _version.value + 1
    }

    private fun pruneLocked(at: Long): Int {
        var changes = 0
        for (q in historyPruneSql(at)) changes += db.run(q.sql, q.args)
        if (changes > 0) notifyChanged()
        return changes
    }

    fun prune(at: Long = now()): Int {
        synchronized(lock) {
            ensure(at)
            return pruneLocked(at)
        }
    }

    /** One page of rows, newest first; `before` is an exclusive upper edge. */
    fun list(query: String?, limit: Int, before: Long? = null): List<HistoryEntry> =
        synchronized(lock) {
            ensure(now())
            val q = historyListSql(query, limit, before)
            db.all(q.sql, q.args).map(::historyEntryOf)
        }

    /** The page after [before], ties included, so a page boundary never drops a row. */
    fun listAfter(query: String?, limit: Int, before: HistoryEntry): List<HistoryEntry> =
        synchronized(lock) {
            ensure(now())
            val q = historyListBeforeEntrySql(query, limit, before)
            db.all(q.sql, q.args).map(::historyEntryOf)
        }

    /** Removes the pages at [urls] (in chunks) and returns exactly the rows removed, for Undo. */
    fun removePages(urls: List<String>): List<HistoryEntry> =
        synchronized(lock) {
            ensure(now())
            val removed = mutableListOf<HistoryEntry>()
            for (part in urls.distinct().chunked(HISTORY_CHUNK)) {
                val marks = part.joinToString(",") { "?" }
                removed += removeWhere("url IN ($marks)", part)
            }
            if (removed.isNotEmpty()) notifyChanged()
            removed
        }

    /** Removes every page from [host] (normalised) and returns the rows removed. */
    fun removeHost(host: String): List<HistoryEntry> =
        synchronized(lock) {
            ensure(now())
            val removed = removeWhere("host = ?", listOf(hostOf(host)))
            if (removed.isNotEmpty()) notifyChanged()
            removed
        }

    private fun removeWhere(where: String, args: List<Any?>): List<HistoryEntry> {
        val rows = db.all("SELECT * FROM pages WHERE $where", args).map(::historyEntryOf)
        if (rows.isNotEmpty()) db.run("DELETE FROM pages WHERE $where", args)
        return rows
    }

    /** Undo: puts the exact rows back in one transaction. Throws when it could not. */
    fun restorePages(rows: List<HistoryEntry>) {
        if (rows.isEmpty()) return
        synchronized(lock) {
            ensure(now())
            db.exec("BEGIN")
            try {
                for (r in rows) db.run(HISTORY_RESTORE_SQL, historyRestoreArgs(r))
                db.exec("COMMIT")
            } catch (e: Throwable) {
                try {
                    db.exec("ROLLBACK")
                } catch (_: Throwable) {
                    // Nothing to roll back.
                }
                throw e
            }
            notifyChanged()
        }
    }

    /** Clears a range and returns how many rows went. */
    fun clearRange(range: HistoryRange, at: Long = now()): Int =
        synchronized(lock) {
            ensure(at)
            val q = historyClearSql(range, at)
            val changes = db.run(q.sql, q.args)
            if (changes > 0) notifyChanged()
            changes
        }

    companion object {
        /** The host's one store: the same database file and the same browser prefs the React Native side reads. */
        fun open(context: Context): HistoryStore {
            val app = context.applicationContext
            return HistoryStore(SqliteHistoryDb(app), { saveHistoryOf(KvStore.get(app, BROWSER_PREFS_KEY)) })
        }
    }
}
