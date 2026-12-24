package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import com.maglev.engine.util.Json
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The applied signed source list, as Settings › Search Providers reads it: a source's mirrors,
 * its switched-off state and note, and its warning (utils/lists/store.ts, utils/lists/schema.ts).
 *
 * This is a read of the one `maglev.lists.prefs.v1` payload the React Native list store keeps,
 * never a second copy: the same file, parsed tolerantly. `unsafeReasonSet` tells an absent warning
 * from an explicit null (which clears the built-in warning).
 */
internal const val SOURCE_LIST_PREFS_KEY = "maglev.lists.prefs.v1"

internal data class SourceListEntry(
    val mirrors: List<String>? = null,
    val enabled: Boolean? = null,
    val note: String? = null,
    val unsafeReasonSet: Boolean = false,
    val unsafeReason: String? = null,
)

/** The file's entries by source id; an absent or unreadable payload is no entries (built-in defaults). */
internal fun parseSourceLists(raw: String?): Map<String, SourceListEntry> {
    if (raw.isNullOrBlank()) return emptyMap()
    val root = Json.parseObject(raw).takeIf { it["ok"] != false } ?: return emptyMap()
    val file = root["sourcesFile"] as? Map<*, *> ?: return emptyMap()
    val sources = file["sources"] as? Map<*, *> ?: return emptyMap()
    val out = LinkedHashMap<String, SourceListEntry>()
    for ((key, value) in sources) {
        if (key !is String) continue
        val e = value as? Map<*, *> ?: continue
        val mirrors = (e["mirrors"] as? List<*>)?.filterIsInstance<String>()?.filter { it.isNotBlank() }
        out[key] =
            SourceListEntry(
                mirrors = mirrors,
                enabled = e["enabled"] as? Boolean,
                note = e["note"] as? String,
                unsafeReasonSet = e.containsKey("unsafeReason"),
                unsafeReason = e["unsafeReason"] as? String,
            )
    }
    return out
}

/**
 * The one applied source list, read from the shared kv store and refreshed when the app comes
 * back to the front (the React Native list store may have applied a new file meanwhile).
 */
internal class SourceListsStore(private val readValue: () -> String?) {
    private val _entries = MutableStateFlow(parseSourceLists(readValue()))
    val entries: StateFlow<Map<String, SourceListEntry>> = _entries.asStateFlow()

    fun reload() {
        _entries.value = parseSourceLists(readValue())
    }

    companion object {
        fun open(context: Context): SourceListsStore {
            val app = context.applicationContext
            return SourceListsStore { KvStore.get(app, SOURCE_LIST_PREFS_KEY) }
        }
    }
}
