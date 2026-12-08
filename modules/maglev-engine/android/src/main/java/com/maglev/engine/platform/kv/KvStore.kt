package com.maglev.engine.platform.kv

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/**
 * expo-sqlite/kv-store replacement. It keeps the same database file (`ExpoSQLiteStorage`) and the
 * same `storage(key, value)` table, so values written by the old JS store survive the port.
 *
 * Reads and writes are synchronous, because the JS side reads saved settings during its first
 * render and has no async point to wait at. SQLite itself is thread-safe; the helper is shared.
 */
internal object KvStore {
    private const val DB_NAME = "ExpoSQLiteStorage"
    private const val TABLE = "storage"

    @Volatile
    private var helper: Helper? = null

    private fun helper(context: Context): Helper =
        helper ?: Helper(context.applicationContext).also { helper = it }

    fun get(context: Context, key: String): String? {
        helper(context).readableDatabase
            .rawQuery("SELECT value FROM $TABLE WHERE key = ?", arrayOf(key))
            .use { cursor ->
                return if (cursor.moveToFirst()) cursor.getString(0) else null
            }
    }

    fun set(context: Context, key: String, value: String) {
        val values = ContentValues().apply {
            put("key", key)
            put("value", value)
        }
        helper(context).writableDatabase
            .insertWithOnConflict(TABLE, null, values, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun remove(context: Context, key: String) {
        helper(context).writableDatabase.delete(TABLE, "key = ?", arrayOf(key))
    }

    private class Helper(context: Context) : SQLiteOpenHelper(context, DB_NAME, null, 1) {
        override fun onCreate(db: SQLiteDatabase) {
            db.execSQL("CREATE TABLE IF NOT EXISTS $TABLE (key TEXT PRIMARY KEY NOT NULL, value TEXT)")
        }

        override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
            // The old JS store created the same table; there is nothing to migrate yet.
        }
    }
}
