package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import com.maglev.engine.util.Json
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The Assistant prefs the Compose screen reads, the Kotlin side of the fields
 * utils/prefs/assistant.ts saves under `maglev.assistant.prefs.v1`: whether the usage notice
 * was accepted, whether "What the Assistant can do" was closed, whether the Assistant is on,
 * the saved key's name (never the key) and the model's display name.
 *
 * The API key itself stays in secure storage; this payload only keeps the key NAME, exactly
 * as the React Native store does.
 */
internal data class AssistantPrefs(
    /** When the user accepted the usage warning (ms since epoch), or null. */
    val warningAcceptedAt: Long? = null,
    /** When the user first closed "What the Assistant can do" (ms since epoch), or null. */
    val capabilitiesSeenAt: Long? = null,
    /** Master switch from Settings › Assistant. Off hides the tab and stops every request. */
    val enabled: Boolean = false,
    /** Secure-store key NAME for the API key, or null when no key is saved. Never the key. */
    val keyRef: String? = null,
    /** Display name of the saved model, for the chat header. Null when unknown. */
    val modelName: String? = null,
) {
    /** A key is saved (the name is known; the key is read from secure storage by the host). */
    val hasKey: Boolean get() = keyRef != null
}

internal const val ASSISTANT_PREFS_VERSION = 1
private const val MAX_MODEL_LENGTH = 120
private val KEY_REF_PATTERN = Regex("^[A-Za-z0-9._-]{1,64}$")

private fun timestamp(value: Any?): Long? =
    (value as? Number)?.toLong()?.takeIf { it > 0 }

/** Tolerant parse, as normalizeAssistantPrefs: missing or invalid fields fall back to the defaults. */
internal fun normalizeAssistantPrefs(raw: Map<String, Any?>?): AssistantPrefs {
    val o = raw ?: emptyMap()
    val modelName =
        (o["modelName"] as? String)?.trim()?.takeIf { it.isNotEmpty() && it.length <= MAX_MODEL_LENGTH }
    return AssistantPrefs(
        warningAcceptedAt = timestamp(o["warningAcceptedAt"]),
        capabilitiesSeenAt = timestamp(o["capabilitiesSeenAt"]),
        enabled = o["enabled"] == true,
        keyRef = (o["keyRef"] as? String)?.takeIf { KEY_REF_PATTERN.matches(it) },
        modelName = modelName,
    )
}

/**
 * The saved payload with one change written into it: a read-modify-write of the one object the
 * React Native store keeps, so every other field (baseUrl, model, tokensUsed, keyRef) and the
 * schema version stay exactly as they were. A payload that will not parse starts empty.
 */
internal fun assistantPrefsJson(raw: String?, change: (MutableMap<String, Any?>) -> Unit): String {
    val parsed =
        if (raw.isNullOrBlank()) {
            emptyMap()
        } else {
            Json.parseObject(raw).takeIf { it["ok"] != false } ?: emptyMap()
        }
    val body = LinkedHashMap(parsed)
    if (body["version"] == null) body["version"] = ASSISTANT_PREFS_VERSION
    change(body)
    return Json.toJson(body)
}

/**
 * The saved Assistant prefs, through the same kv key the React Native store writes. A read that
 * fails gives the defaults for this session; a write that fails keeps the new value in memory.
 */
internal class AssistantPrefsStore(
    private val read: (String) -> String?,
    private val write: (String, String) -> Unit,
) {
    private val _prefs = MutableStateFlow(load())
    val prefs: StateFlow<AssistantPrefs> = _prefs.asStateFlow()

    private fun load(): AssistantPrefs =
        try {
            val raw = read(ASSISTANT_PREFS_KEY)
            normalizeAssistantPrefs(if (raw.isNullOrBlank()) null else Json.parseObject(raw).takeIf { it["ok"] != false })
        } catch (_: Exception) {
            AssistantPrefs()
        }

    /** Re-reads the payload: the React Native settings screen may have changed it. */
    fun reload() {
        _prefs.value = load()
    }

    /** "I understand": the chat opens from now on, on both UIs. */
    fun acceptWarning(now: Long) = update { it["warningAcceptedAt"] = now }

    /** The capabilities sheet was closed once, so it never opens by itself again. */
    fun markCapabilitiesSeen(now: Long) = update { it["capabilitiesSeenAt"] = now }

    private fun update(change: (MutableMap<String, Any?>) -> Unit) {
        val raw = try { read(ASSISTANT_PREFS_KEY) } catch (_: Exception) { null }
        val next = assistantPrefsJson(raw, change)
        _prefs.value = normalizeAssistantPrefs(Json.parseObject(next).takeIf { it["ok"] != false })
        try {
            write(ASSISTANT_PREFS_KEY, next)
        } catch (_: Exception) {
            // Kept in memory only.
        }
    }

    companion object {
        fun open(context: Context): AssistantPrefsStore {
            val app = context.applicationContext
            return AssistantPrefsStore({ key -> KvStore.get(app, key) }, { key, value -> KvStore.set(app, key, value) })
        }
    }
}
