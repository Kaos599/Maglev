package com.maglev.engine.platform.sqlite

import android.content.Context
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/**
 * The database entries the TypeScript facade calls (platform/sqlite.ts). A handle is an integer
 * the JS side keeps; no SQLite object crosses the bridge. They live apart from
 * MaglevEngineModule.definition() for the same JVM 64 KB reason as the other parts.
 */
internal fun ModuleDefinitionBuilder.sqliteFunctions(context: () -> Context?) {
    AsyncFunction("sqliteOpen") { name: String ->
        val c = context()
        if (c == null) -1 else Sqlite.open(c, name)
    }
    AsyncFunction("sqliteExec") { id: Int, sql: String ->
        Sqlite.exec(id, sql)
    }
    AsyncFunction("sqliteRun") { id: Int, sql: String, params: List<Any?> ->
        Sqlite.run(id, sql, params)
    }
    AsyncFunction("sqliteAll") { id: Int, sql: String, params: List<Any?> ->
        Sqlite.all(id, sql, params)
    }
    AsyncFunction("sqliteClose") { id: Int ->
        Sqlite.close(id)
    }
}
