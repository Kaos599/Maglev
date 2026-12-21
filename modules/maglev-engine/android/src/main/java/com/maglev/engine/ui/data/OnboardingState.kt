package com.maglev.engine.ui.data

import com.maglev.engine.util.Json

/**
 * The onboarding flow's slice of the one saved settings payload (`maglev_settings`). The parsing
 * and writing rules are pure (tested by OnboardingStateTest); [SettingsStore] holds the result
 * beside the appearance, and OnboardingActions.kt has the folder picker and the highlights write.
 *
 * The RN onboarding reads and writes `downloadFolder`, `onboarded` and `network.wifiOnly` through
 * the settings store (MaglevSettingsStore.ts). Nothing here has a schema of its own: a write is a
 * read-modify-write of the same body and keeps every field it does not change.
 */

/** The download folder as MaglevSettings.types.ts keeps it (uri, displayName, mode). */
internal data class DownloadFolder(val uri: String, val displayName: String, val mode: String)

/** The onboarding fields of the saved payload. */
internal data class OnboardingSettings(
    val folder: DownloadFolder? = null,
    val onboarded: Boolean = false,
    val wifiOnly: Boolean = false,
)

/** The saved download folder, read with sanitizeFolder's tolerant rules. Null when none is saved. */
internal fun downloadFolderOf(body: Map<String, Any?>): DownloadFolder? {
    @Suppress("UNCHECKED_CAST")
    val folder = body["downloadFolder"] as? Map<String, Any?> ?: return null
    val uri = folder["uri"] as? String ?: return null
    if (uri.isEmpty()) return null
    return DownloadFolder(
        uri = uri,
        displayName = folder["displayName"] as? String ?: uri,
        mode = if (folder["mode"] == "staging") "staging" else "direct",
    )
}

/** The fields onboarding reads: the folder, whether setup finished, and the saved mobile-data choice. */
internal fun onboardingOf(body: Map<String, Any?>): OnboardingSettings {
    val network = body["network"] as? Map<*, *>
    return OnboardingSettings(
        folder = downloadFolderOf(body),
        onboarded = body["onboarded"] as? Boolean ?: false,
        wifiOnly = network?.get("wifiOnly") as? Boolean ?: false,
    )
}

/**
 * The stored payload with an onboarding change written into it. A null argument keeps what was
 * saved, so each caller writes only the field it changed:
 *
 * - [onboarded] is the top-level flag the root guard reads;
 * - [wifiOnly] goes into `network`, every other network field kept;
 * - [folder] replaces `downloadFolder` with the three fields sanitizeFolder keeps.
 *
 * The envelope and the schema version stay exactly as they were, and a legacy body keeps its
 * shape (no envelope), the same rule as [settingsJson].
 */
internal fun onboardingJson(
    raw: String?,
    onboarded: Boolean? = null,
    wifiOnly: Boolean? = null,
    folder: DownloadFolder? = null,
): String {
    val parsed = if (raw.isNullOrBlank()) emptyMap() else Json.parseObject(raw).takeIf { it["ok"] != false } ?: emptyMap()
    val envelope = parsed["settings"] is Map<*, *>
    @Suppress("UNCHECKED_CAST")
    val body = LinkedHashMap(((if (envelope) parsed["settings"] else parsed) as? Map<String, Any?>) ?: emptyMap())

    if (onboarded != null) body["onboarded"] = onboarded
    if (wifiOnly != null) {
        val network = LinkedHashMap<String, Any?>()
        (body["network"] as? Map<*, *>)?.forEach { (key, value) -> network[key.toString()] = value }
        network["wifiOnly"] = wifiOnly
        body["network"] = network
    }
    if (folder != null) {
        body["downloadFolder"] =
            linkedMapOf("uri" to folder.uri, "displayName" to folder.displayName, "mode" to folder.mode)
    }

    val out = LinkedHashMap<String, Any?>()
    if (envelope) {
        out.putAll(parsed)
        out["settings"] = body
    } else {
        out.putAll(body)
    }
    return Json.toJson(out)
}
