package com.maglev.engine.ui.data

import org.json.JSONObject
import java.text.ParsePosition
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/**
 * The two saved preference payloads Settings › Updates reads, with the same keys, defaults and
 * tolerant parse as the React Native stores:
 *
 * - update prefs: `maglev.update.prefs.v1` (utils/prefs/update.ts), the fields this screen shows;
 * - list prefs: `maglev.lists.prefs.v1` (utils/prefs/lists.ts).
 *
 * A write changes only the fields it was given: every other field, and every key this host does
 * not know, stays exactly as it was (like [settingsJson]). While the React Native screens still
 * run, both stores cache the payload in memory; one writer per field is the rule until the
 * JavaScript store is retired.
 */

internal const val UPDATE_PREFS_KEY = "maglev.update.prefs.v1"
internal const val LIST_PREFS_KEY = "maglev.lists.prefs.v1"

internal val UPDATE_MODES: List<String> = listOf("ask", "download", "auto")
internal const val DEFAULT_UPDATE_MODE = "download"

/** The update prefs this screen reads. */
internal data class UpdatePrefs(
    val updateMode: String = DEFAULT_UPDATE_MODE,
    /** "Check automatically", on by default. */
    val updateAutoCheck: Boolean = true,
    /** "Show new features after updates", on by default. UI only. */
    val showHighlights: Boolean = true,
)

/** The list prefs this screen reads. */
internal data class ListPrefs(
    /** "Update lists automatically", on by default. */
    val listsAutoCheck: Boolean = true,
    /** Epoch ms of the last check, or null. */
    val lastListCheckAt: Long? = null,
    /** Epoch ms of the last check that reached the sources file and found it current or applied it. */
    val lastSourcesOkAt: Long? = null,
    /** Serial of the sources file in force; 0 for the built-in defaults. */
    val appliedSerial: Int = 0,
    /** True when a verified sources file is applied. */
    val hasSourcesFile: Boolean = false,
    /** The sources file's own generatedAt as epoch ms, or null. */
    val sourcesGeneratedAt: Long? = null,
)

private fun payload(raw: String?): JSONObject =
    if (raw.isNullOrBlank()) {
        JSONObject()
    } else {
        try {
            JSONObject(raw)
        } catch (e: Exception) {
            // Unreadable: use defaults for this session.
            JSONObject()
        }
    }

private fun JSONObject.millis(key: String): Long? =
    when (val v = opt(key)) {
        is Number -> v.toLong()
        else -> null
    }

/** `updateAutoCheck !== false`, `showHighlights !== false`: only a saved false turns them off. */
private fun JSONObject.flagOn(key: String): Boolean = opt(key) != false

internal fun updatePrefsOf(raw: String?): UpdatePrefs {
    val o = payload(raw)
    return UpdatePrefs(
        updateMode = o.optString("updateMode").takeIf { it in UPDATE_MODES } ?: DEFAULT_UPDATE_MODE,
        updateAutoCheck = o.flagOn("updateAutoCheck"),
        showHighlights = o.flagOn("showHighlights"),
    )
}

internal fun listPrefsOf(raw: String?): ListPrefs {
    val o = payload(raw)
    val sourcesFile = o.optJSONObject("sourcesFile")
    // validateFile keeps a file only with schema 1 and a positive serial, and appliedSerial is that serial.
    val serial = sourcesFile?.optInt("serial", 0) ?: 0
    val fileOk = sourcesFile != null && sourcesFile.optInt("schema", 0) == 1 && serial > 0
    return ListPrefs(
        listsAutoCheck = o.flagOn("listsAutoCheck"),
        lastListCheckAt = o.millis("lastListCheckAt"),
        lastSourcesOkAt = o.millis("lastSourcesOkAt"),
        appliedSerial = if (fileOk) serial else 0,
        hasSourcesFile = fileOk,
        sourcesGeneratedAt = if (fileOk) sourcesFile?.optString("generatedAt")?.takeIf { it.isNotEmpty() }?.let { isoMillis(it) } else null,
    )
}

/** The payload with one key set, every other key kept as it was. */
internal fun prefsWith(raw: String?, key: String, value: Any?): String {
    val o = payload(raw)
    if (value == null) o.remove(key) else o.put(key, value)
    return o.toString()
}

/** Date.parse for the ISO 8601 timestamps the sources file writes, or null for anything else. */
internal fun isoMillis(text: String): Long? {
    // The sources file writes `2026-11-14T14:50:00Z`; the rest are the shapes Date.parse also takes.
    // 'Z' is a literal here (UTC), never the zone pattern letter, which older Android reads differently.
    val patterns =
        listOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd'T'HH:mm:ss.SSS",
            "yyyy-MM-dd'T'HH:mm:ss",
        )
    for (pattern in patterns) {
        try {
            // A zone in the text is UTC ('Z'); without one Date.parse reads the time as local.
            val format = SimpleDateFormat(pattern, Locale.US).apply { if (pattern.contains("'Z'")) timeZone = TimeZone.getTimeZone("UTC") }
            // The whole text must be the date: a prefix match would silently read an offset as local time.
            val position = ParsePosition(0)
            val parsed = format.parse(text, position) ?: continue
            if (position.index == text.length) return parsed.time
        } catch (e: Exception) {
            // Try the next shape.
        }
    }
    return null
}
