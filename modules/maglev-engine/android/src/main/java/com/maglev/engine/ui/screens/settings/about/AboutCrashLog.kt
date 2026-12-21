package com.maglev.engine.ui.screens.settings.about

import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * The crash log Settings › About reads: the same `maglev.crashLog.v1` entry the React Native
 * crash log writes (utils/crashLog.ts), never a second copy. Only the fields the report needs are
 * read; a saved entry keeps every field it had when start-up notes are merged into it.
 *
 * A start-up note waits in SplashNotes until a UI takes it. Taking it here and saving the merged
 * list back is the same move the React Native getCrashLog makes, so whichever UI runs first, both
 * still see the note later.
 */

internal interface CrashLogKv {
    fun read(): String?

    fun write(value: String)
}

/** The app's kv store and waiting start-up notes, as the screen uses them. */
internal class AboutCrashLog(
    private val kv: CrashLogKv,
    private val takeStartupNotes: () -> String? = { null },
    private val appVersion: () -> String = { "" },
    private val now: () -> Long = System::currentTimeMillis,
) {
    /** Every saved entry, with the waiting start-up notes folded in once. */
    fun entries(): List<CrashEntry> {
        val stored = kv.read()
        val merged = mergeStartupNotes(stored, takeStartupNotes(), now(), appVersion())
        if (merged != null) kv.write(merged)
        return parseCrashEntries(merged ?: stored)
    }

    fun clear() {
        kv.write("[]")
    }
}

/** The saved array as entries. An unreadable log is empty, like the React Native read. */
internal fun parseCrashEntries(raw: String?): List<CrashEntry> {
    if (raw.isNullOrBlank()) return emptyList()
    return try {
        val array = JSONArray(raw)
        (0 until array.length()).mapNotNull { i ->
            val o = array.optJSONObject(i) ?: return@mapNotNull null
            CrashEntry(
                time = o.optString("time"),
                appVersion = o.optString("appVersion"),
                route = o.optString("route"),
                name = o.optString("name"),
                message = o.optString("message"),
                stack = o.optString("stack"),
                isFatal = o.optBoolean("isFatal"),
                source = o.optString("source", "global"),
            )
        }
    } catch (_: Exception) {
        emptyList()
    }
}

/** Milliseconds as the JavaScript Date.toISOString: UTC, milliseconds, a Z. */
internal fun isoTime(millis: Long): String {
    val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    format.timeZone = TimeZone.getTimeZone("UTC")
    return format.format(Date(millis))
}

/**
 * The merged saved log, or null when there is no start-up note to add. A note is a slow start,
 * or a crash when the splash was stuck; its message is redacted like every recorded crash.
 * The last [MAX_CRASHES] entries are kept, the oldest dropped first.
 */
internal fun mergeStartupNotes(storedRaw: String?, startupRaw: String?, now: Long, appVersion: String): String? {
    val notes = startupEntries(startupRaw, now, appVersion)
    if (notes.isEmpty()) return null
    val old = try {
        JSONArray(storedRaw ?: "[]")
    } catch (_: Exception) {
        JSONArray()
    }
    val next = JSONArray()
    // Never grow past the cap: the oldest entries make room for the notes.
    val keptNotes = notes.takeLast(MAX_CRASHES)
    val keepOld = (MAX_CRASHES - keptNotes.size).coerceAtLeast(0)
    for (i in (old.length() - keepOld).coerceAtLeast(0) until old.length()) next.put(old.get(i))
    keptNotes.forEach { next.put(it) }
    return next.toString()
}

private fun startupEntries(startupRaw: String?, now: Long, appVersion: String): List<JSONObject> {
    if (startupRaw.isNullOrBlank()) return emptyList()
    return try {
        val array = JSONArray(startupRaw)
        (0 until array.length()).mapNotNull { i ->
            val note = array.optJSONObject(i) ?: return@mapNotNull null
            if (!note.has("message") || note.opt("message") !is String) return@mapNotNull null
            val time = note.optLong("time", now)
            JSONObject()
                .put("time", isoTime(time))
                .put("appVersion", note.optString("version").ifEmpty { appVersion })
                .put("route", "start")
                .put("name", "Start")
                .put("message", redact(note.optString("message")))
                .put("stack", "")
                .put("isFatal", false)
                .put("source", if (note.optBoolean("stuck")) "stuck" else "startup")
        }
    } catch (_: Exception) {
        emptyList()
    }
}

/** The React Native cap: the last 20 entries are kept. */
internal const val MAX_CRASHES = 20
