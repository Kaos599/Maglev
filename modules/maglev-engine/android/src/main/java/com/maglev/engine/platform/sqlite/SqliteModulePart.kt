package com.maglev.engine.platform.sqlite

import android.content.Context

/**
 * The database entries the TypeScript facade calls (platform/sqlite.ts). A handle is an integer
 * the JS side keeps; no SQLite object crosses the bridge.
 *
 * The module declares one ReactMethod per function and resolves what these return; a null
 * context answers -1 for an open.
 */
internal class SqlitePart(private val context: () -> Context?) {
    fun sqliteOpen(name: String): Int {
        val c = context()
        return if (c == null) -1 else Sqlite.open(c, name)
    }

    fun sqliteExec(id: Int, sql: String) {
        Sqlite.exec(id, sql)
    }

    fun sqliteRun(id: Int, sql: String, params: List<Any?>): Map<String, Any?> = Sqlite.run(id, sql, params)

    fun sqliteAll(id: Int, sql: String, params: List<Any?>): List<Map<String, Any?>> = Sqlite.all(id, sql, params)

    fun sqliteClose(id: Int) {
        Sqlite.close(id)
    }
}
