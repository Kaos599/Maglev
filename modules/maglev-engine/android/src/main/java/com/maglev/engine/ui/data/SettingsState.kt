package com.maglev.engine.ui.data

import com.maglev.engine.util.Json

/**
 * The appearance the Compose theme reads, the Kotlin side of the rules in
 * context/ThemeContext.tsx (with the defaults from MaglevSettings.types.ts).
 *
 * The values are the stored names, lowercase like the TypeScript schema (`oled`, `lime`, `clean`).
 * ui/theme maps them to its own enums when it builds the theme; this layer never guesses a colour.
 */
internal data class UiAppearance(
    val mode: String = DEFAULT_MODE,
    val accent: String = DEFAULT_ACCENT,
    val fontStyle: String = DEFAULT_FONT_STYLE,
    /**
     * The legacy pair: before `mode` existed the app saved `theme: 'PURE_OLED'` for a true-black
     * page. Kept only while no `mode` is saved, exactly like ThemeContext.
     */
    val pureBlack: Boolean = false,
)

/** The kv key the React Native settings store writes (MaglevSettingsStore.ts `storageKey`). */
internal const val SETTINGS_KEY = "maglev_settings"

/** The persisted schema this host reads; the store migrates older payloads (SETTINGS_SCHEMA_VERSION). */
internal const val SETTINGS_SCHEMA_VERSION = 5

internal const val DEFAULT_MODE = "oled"
internal const val DEFAULT_ACCENT = "lime"
internal const val DEFAULT_FONT_STYLE = "clean"
internal const val DEFAULT_LEGACY_THEME = "TACTICAL_DARK"

/** Every mode constants/theme.ts has a palette for. */
internal val APPEARANCE_MODES: Set<String> = setOf("oled", "dim", "light")

/** Every accent the app knows, in the schema's order; anything else saved falls back to lime. */
internal val ACCENT_NAMES: List<String> = listOf("lime", "cyan", "pink", "orange", "violet", "blue", "amber", "mint")

/** Every font style constants/fontStyles.ts knows. */
internal val FONT_STYLES: Set<String> = setOf("clean", "retro", "mono")

/**
 * The appearance a saved settings body asks for:
 * - `mode`: a saved `system` follows the phone ([systemLight]); an unknown value is oled;
 * - `accent`: an unknown accent is lime;
 * - `fontStyle`: an unknown style is clean;
 * - `pureBlack`: only the legacy pair (no mode, `theme: 'PURE_OLED'`).
 */
internal fun appearanceOf(settings: Map<String, Any?>, systemLight: Boolean = false): UiAppearance {
    val appearance = settings["appearance"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val rawMode = appearance["mode"] as? String
    val rawAccent = appearance["accent"] as? String
    val legacyTheme = appearance["theme"] as? String
    val mode = when {
        rawMode == "system" -> if (systemLight) "light" else DEFAULT_MODE
        rawMode != null && rawMode in APPEARANCE_MODES -> rawMode
        else -> DEFAULT_MODE
    }
    return UiAppearance(
        mode = mode,
        accent = rawAccent?.takeIf { it in ACCENT_NAMES } ?: DEFAULT_ACCENT,
        fontStyle = (appearance["fontStyle"] as? String)?.takeIf { it in FONT_STYLES } ?: DEFAULT_FONT_STYLE,
        // `!rawMode` in ThemeContext: an empty string is absent too.
        pureBlack = rawMode.isNullOrEmpty() && legacyTheme == "PURE_OLED",
    )
}

/**
 * The settings body of a stored payload. The store saves `{version, settings}`; an older payload
 * is the body itself. Unreadable or empty JSON is an empty body, which reads as every default.
 */
internal fun settingsBody(raw: String?): Map<String, Any?> {
    if (raw.isNullOrBlank()) return emptyMap()
    val parsed = Json.parseObject(raw)
    if (parsed["ok"] == false) return emptyMap()
    @Suppress("UNCHECKED_CAST")
    return (parsed["settings"] as? Map<String, Any?>) ?: parsed
}

/**
 * The stored payload with [appearance] written into it.
 *
 * It is a read-modify-write of the one payload the app already keeps: every other setting and
 * the schema version stay exactly as they were, so this host never drops a field it does not
 * know. A legacy body keeps its shape (no envelope, no version), and the React Native store
 * migrates it as it always did.
 *
 * While the React Native settings screens still run, both stores cache the payload in memory;
 * a change here can be overwritten by the next change there. One writer per field is the rule
 * until the JavaScript store is retired.
 */
internal fun settingsJson(raw: String?, appearance: UiAppearance): String {
    val parsed = if (raw.isNullOrBlank()) emptyMap() else Json.parseObject(raw).takeIf { it["ok"] != false } ?: emptyMap()
    val envelope = parsed["settings"] is Map<*, *>
    @Suppress("UNCHECKED_CAST")
    val body = LinkedHashMap(((if (envelope) parsed["settings"] else parsed) as? Map<String, Any?>) ?: emptyMap())

    val appearanceMap = LinkedHashMap<String, Any?>()
    val saved = body["appearance"] as? Map<*, *>
    if (saved != null) for ((key, value) in saved) appearanceMap[key.toString()] = value
    appearanceMap["mode"] = appearance.mode
    appearanceMap["accent"] = appearance.accent
    appearanceMap["fontStyle"] = appearance.fontStyle
    // Keep the legacy field agreeing with what the screen shows, so the pureBlack pair never flips back.
    if (appearance.pureBlack) appearanceMap["theme"] = "PURE_OLED"
    else if (appearanceMap["theme"] == "PURE_OLED") appearanceMap["theme"] = DEFAULT_LEGACY_THEME
    body["appearance"] = appearanceMap

    val out = LinkedHashMap<String, Any?>()
    if (envelope) {
        out.putAll(parsed)
        out["settings"] = body
    } else {
        out.putAll(body)
    }
    return Json.toJson(out)
}
