package com.maglev.engine.news

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteException
import android.util.Base64
import java.io.File
import java.security.MessageDigest

/** The News monitor serializes the transaction and its OS side effects. Never auto-reset a corrupt lockout. */
internal object NewsStore {
    private const val CREATE = "CREATE TABLE IF NOT EXISTS ledger (k TEXT PRIMARY KEY, v TEXT NOT NULL)"
    private const val READ = "SELECT v FROM ledger WHERE k = ?"
    private const val INSERT = "INSERT INTO ledger(k,v) VALUES(?,?)"
    private const val SAVE = "INSERT OR REPLACE INTO ledger(k,v) VALUES(?,?)"
    private var connection: SQLiteDatabase? = null

    private fun database(c: Context): SQLiteDatabase {
        connection?.let { return it }
        val file = File(c.noBackupFilesDir, "maglev-news.db")
        val db = SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.CREATE_IF_NECESSARY) {
            throw SQLiteException("Unreadable reminder state")
        }
        try {
            db.execSQL(CREATE)
            connection = db
            return db
        } catch (e: Exception) {
            db.close()
            throw e
        }
    }

    /** Return only after endTransaction, including for a replay after a lost acknowledgement. */
    fun <T> transact(c: Context, key: String? = null, change: (NewsPolicy, Boolean) -> T): T {
        val db = database(c)
        fun read(k: String) = db.rawQuery(READ, arrayOf(k)).use { if (it.moveToFirst()) it.getString(0) else null }
        db.beginTransaction()
        try {
            val receipt = key?.let {
                val digest = MessageDigest.getInstance("SHA-256").digest(it.toByteArray())
                "receipt:" + Base64.encodeToString(digest, Base64.NO_WRAP)
            }
            val result = consumeNewsReceipt(
                receipt, ::read,
                insert = { k, v -> db.execSQL(INSERT, arrayOf(k, v)) },
                save = { v -> db.execSQL(SAVE, arrayOf("state", v)) },
                change = change,
            )
            db.setTransactionSuccessful()
            return result
        } finally {
            db.endTransaction()
        }
    }
}
