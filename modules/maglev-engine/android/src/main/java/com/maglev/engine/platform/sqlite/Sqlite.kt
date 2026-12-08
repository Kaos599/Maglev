package com.maglev.engine.platform.sqlite

import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteCursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteProgram
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

/**
 * expo-sqlite database replacement. It opens the same files the JS layer used: expo-sqlite keeps
 * its databases in `<filesDir>/SQLite`, not in Android's usual databases folder (see
 * expo-sqlite's SQLiteModule.defaultDatabaseDirectory), read-write and created when missing, so
 * every stored history page, tab and stat survives the port.
 *
 * The JS side opens a database once and then calls it many times, so handles live in a map and only
 * an integer crosses the bridge. History and stats can be open at the same time.
 */
internal object Sqlite {
    private val handles = ConcurrentHashMap<Int, SQLiteDatabase>()
    private val nextId = AtomicInteger(1)

    fun open(context: Context, name: String): Int {
        val dir = File(context.filesDir, "SQLite")
        dir.mkdirs()
        val file = File(dir, name)
        val db = SQLiteDatabase.openOrCreateDatabase(file, null)
        // WAL lets a reader keep its snapshot while a writer commits. The stats store also asks for
        // it in SQL; doing it here covers the history store, which does not.
        db.enableWriteAheadLogging()
        val id = nextId.getAndIncrement()
        handles[id] = db
        return id
    }

    fun close(id: Int) {
        handles.remove(id)?.close()
    }

    fun exec(id: Int, sql: String) {
        val db = database(id)
        for (statement in splitStatements(sql)) {
            if (statement.isBlank()) continue
            if (returnsRows(statement)) {
                // SELECT/PRAGMA/EXPLAIN keep their result in the cursor: it must be walked for the
                // statement to run to the end (a PRAGMA that assigns a value still returns a row).
                db.rawQuery(statement, null).use { cursor ->
                    while (cursor.moveToNext()) {
                        // exec only runs the statement, so the rows are read and dropped.
                    }
                }
            } else {
                db.execSQL(statement)
            }
        }
    }

    fun run(id: Int, sql: String, params: List<Any?>): Map<String, Any?> {
        val db = database(id)
        // changes() and last_insert_rowid() describe the last statement on this connection, so
        // reading them must not let another thread run in between.
        synchronized(db) {
            val changes = db.compileStatement(sql).use { statement ->
                bind(statement, params)
                statement.executeUpdateDelete()
            }
            val rowId = db.rawQuery("SELECT last_insert_rowid()", null).use { cursor ->
                if (cursor.moveToFirst()) cursor.getLong(0) else 0L
            }
            return mapOf("changes" to changes.toLong(), "lastInsertRowId" to rowId)
        }
    }

    fun all(id: Int, sql: String, params: List<Any?>): List<Map<String, Any?>> {
        val db = database(id)
        // The cursor factory is how a typed parameter reaches a SELECT: rawQuery's selection args
        // are strings only, while the query it hands the factory is a SQLiteProgram.
        val factory = SQLiteDatabase.CursorFactory { _, driver, table, query ->
            bind(query, params)
            SQLiteCursor(driver, table, query)
        }
        return db.rawQueryWithFactory(factory, sql, emptyArray<String>(), "").use { cursor ->
            val names = cursor.columnNames
            val rows = ArrayList<Map<String, Any?>>(cursor.count)
            while (cursor.moveToNext()) {
                val row = LinkedHashMap<String, Any?>(names.size)
                for (i in names.indices) row[names[i]] = value(cursor, i)
                rows.add(row)
            }
            rows
        }
    }

    private fun database(id: Int): SQLiteDatabase =
        handles[id] ?: throw IllegalStateException("The database was closed.")

    /** Binds JS values as SQLite stores them: text, integer, real, blob and NULL. */
    private fun bind(program: SQLiteProgram, params: List<Any?>) {
        params.forEachIndexed { index, value ->
            val i = index + 1
            when (value) {
                null -> program.bindNull(i)
                is String -> program.bindString(i, value)
                is Boolean -> program.bindLong(i, if (value) 1L else 0L)
                is Int -> program.bindLong(i, value.toLong())
                is Long -> program.bindLong(i, value)
                is Short -> program.bindLong(i, value.toLong())
                is Double -> program.bindDouble(i, value)
                is Float -> program.bindDouble(i, value.toDouble())
                is ByteArray -> program.bindBlob(i, value)
                else -> program.bindString(i, value.toString())
            }
        }
    }

    /** A row value with the type SQLite reports for the column, not everything as a string. */
    private fun value(cursor: Cursor, index: Int): Any? = when (cursor.getType(index)) {
        Cursor.FIELD_TYPE_INTEGER -> cursor.getLong(index)
        Cursor.FIELD_TYPE_FLOAT -> cursor.getDouble(index)
        Cursor.FIELD_TYPE_STRING -> cursor.getString(index)
        Cursor.FIELD_TYPE_BLOB -> cursor.getBlob(index)
        else -> null
    }

    private val rowKeywords = setOf("SELECT", "PRAGMA", "EXPLAIN", "WITH", "VALUES")

    private fun returnsRows(statement: String): Boolean {
        val first = firstWord(statement) ?: return false
        return first in rowKeywords
    }

    private fun firstWord(statement: String): String? {
        var i = 0
        val n = statement.length
        while (i < n) {
            val c = statement[i]
            when {
                c.isWhitespace() -> i++
                c == '-' && i + 1 < n && statement[i + 1] == '-' -> {
                    while (i < n && statement[i] != '\n') i++
                }
                c == '/' && i + 1 < n && statement[i + 1] == '*' -> {
                    i += 2
                    while (i < n && !(statement[i] == '*' && i + 1 < n && statement[i + 1] == '/')) i++
                    if (i < n) i += 2
                }
                c.isLetter() -> {
                    val start = i
                    while (i < n && (statement[i].isLetterOrDigit() || statement[i] == '_')) i++
                    return statement.substring(start, i).uppercase()
                }
                else -> return null
            }
        }
        return null
    }

    /**
     * Splits a script into single statements on `;`, but only outside quotes, comments and a trigger
     * body. `CREATE TRIGGER ... BEGIN ... END` contains its own `;` and must stay one statement.
     * `CASE ... END` inside that body is counted separately, so it does not close the trigger early.
     */
    internal fun splitStatements(sql: String): List<String> {
        val out = ArrayList<String>()
        val current = StringBuilder()
        var i = 0
        val n = sql.length
        var block = 0
        var cases = 0
        var trigger = false
        var firstWord: String? = null

        fun flush() {
            val text = current.toString().trim()
            if (text.isNotEmpty()) out.add(text)
            current.setLength(0)
            block = 0
            cases = 0
            trigger = false
            firstWord = null
        }

        while (i < n) {
            val c = sql[i]
            when {
                c == '\'' || c == '"' || c == '`' -> {
                    val quote = c
                    current.append(c)
                    i++
                    while (i < n) {
                        val ch = sql[i]
                        current.append(ch)
                        i++
                        if (ch == quote) {
                            // A doubled quote is an escaped quote, not the end of the string.
                            if (i < n && sql[i] == quote) {
                                current.append(quote)
                                i++
                            } else {
                                break
                            }
                        }
                    }
                }
                c == '[' -> {
                    current.append(c)
                    i++
                    while (i < n) {
                        val ch = sql[i]
                        current.append(ch)
                        i++
                        if (ch == ']') break
                    }
                }
                c == '-' && i + 1 < n && sql[i + 1] == '-' -> {
                    while (i < n && sql[i] != '\n') {
                        current.append(sql[i])
                        i++
                    }
                }
                c == '/' && i + 1 < n && sql[i + 1] == '*' -> {
                    current.append("/*")
                    i += 2
                    while (i < n && !(sql[i] == '*' && i + 1 < n && sql[i + 1] == '/')) {
                        current.append(sql[i])
                        i++
                    }
                    if (i < n) {
                        current.append("*/")
                        i += 2
                    }
                }
                c == ';' && block == 0 -> {
                    i++
                    flush()
                }
                c.isLetterOrDigit() || c == '_' -> {
                    val start = i
                    while (i < n && (sql[i].isLetterOrDigit() || sql[i] == '_')) i++
                    val word = sql.substring(start, i)
                    current.append(word)
                    val upper = word.uppercase()
                    if (firstWord == null) firstWord = upper
                    if (firstWord == "CREATE" && upper == "TRIGGER") trigger = true
                    if (trigger) {
                        when (upper) {
                            "BEGIN" -> block++
                            "CASE" -> if (block > 0) cases++
                            "END" -> if (block > 0) {
                                if (cases > 0) cases-- else block--
                            }
                        }
                    }
                }
                else -> {
                    current.append(c)
                    i++
                }
            }
        }
        flush()
        return out
    }
}
