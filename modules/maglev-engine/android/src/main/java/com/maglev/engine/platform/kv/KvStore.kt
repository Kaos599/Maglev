package com.maglev.engine.platform.kv

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import java.io.File

/**
 * expo-sqlite/kv-store replacement. It keeps the same database file and the same
 * `storage(key, value)` table, so values written by the old JS store survive the port.
 *
 * expo-sqlite keeps its databases in `filesDir/SQLite`, not the usual `databases/` folder
 * (expo/modules/sqlite/SQLiteModule.kt: defaultDatabaseDirectory), so that is where this opens.
 *
 * Reads and writes are synchronous, because the JS side reads saved settings during its first
 * render and has no async point to wait at. SQLite itself is thread-safe; one database is shared.
 */
internal object KvStore {
    private const val DB_NAME = "ExpoSQLiteStorage"
    private const val TABLE = "storage"

    @Volatile
    private var database: SQLiteDatabase? = null

    private fun database(context: Context): SQLiteDatabase {
        database?.let { return it }
        synchronized(this) {
            database?.let { return it }
            val dir = File(context.filesDir, "SQLite").apply { mkdirs() }
            val file = File(dir, DB_NAME)
            val opened = SQLiteDatabase.openDatabase(
                file.path,
                null,
                SQLiteDatabase.OPEN_READWRITE or SQLiteDatabase.CREATE_IF_NECESSARY,
            )
            opened.execSQL("CREATE TABLE IF NOT EXISTS $TABLE (key TEXT PRIMARY KEY NOT NULL, value TEXT)")
            database = opened
            return opened
        }
    }

    fun get(context: Context, key: String): String? {
        database(context).rawQuery("SELECT value FROM $TABLE WHERE key = ?", arrayOf(key)).use { cursor ->
            return if (cursor.moveToFirst()) cursor.getString(0) else null
        }
    }

    fun set(context: Context, key: String, value: String) {
        val values = ContentValues().apply {
            put("key", key)
            put("value", value)
        }
        database(context).insertWithOnConflict(TABLE, null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun remove(context: Context, key: String) {
        database(context).delete(TABLE, "key = ?", arrayOf(key))
    }
}
