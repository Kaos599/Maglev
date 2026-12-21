package com.maglev.engine.ui.data

import com.maglev.engine.util.Json

/**
 * The appearance the Compose theme reads, the Kotlin side of the rules in
 * context/ThemeContext.tsx (with the defaults from MaglevSettings.types.ts).
 *
 * The values are the stored names, lowercase like the TypeScript schema (`oled`, `lime`, `clean`).
 * ui/theme maps them to its own enums when it builds the theme; this layer never guesses a colour.
 *
 * [mode] is what the theme draws (`system` resolved with the phone's theme) and [savedMode] is
 * the choice on disk (`system` stays `system`). A write saves [savedMode], never [mode]: saving
 * the resolved value would turn a phone-driven light theme into a fixed one.
 */
internal data class UiAppearance(
    val mode: String = DEFAULT_MODE,
    val accent: String = DEFAULT_ACCENT,
    val fontStyle: String = DEFAULT_FONT_STYLE,
    /** Short buzzes on taps, adds and finishes (constants/haptics.ts). The one preference haptics read. */
    val vibration: Boolean = true,
    /** The mode picker's choice behind [mode]: `oled`, `dim`, `light` or `system`. */
    val savedMode: String = DEFAULT_MODE,
)

/** The kv key the React Native settings store writes (MaglevSettingsStore.ts `storageKey`). */
internal const val SETTINGS_KEY = "maglev_settings"

/** The persisted schema this host reads; the store migrates older payloads (SETTINGS_SCHEMA_VERSION). */
internal const val SETTINGS_SCHEMA_VERSION = 5

internal const val DEFAULT_MODE = "oled"
internal const val DEFAULT_ACCENT = "lime"
internal const val DEFAULT_FONT_STYLE = "clean"

/** Every mode constants/theme.ts has a palette for. `system` is a choice, not a palette. */
internal val APPEARANCE_MODES: Set<String> = setOf("oled", "dim", "light")

/** Every mode the picker offers: the three palettes and following the phone. */
internal val APPEARANCE_MODE_CHOICES: List<String> = listOf("oled", "dim", "light", "system")

/** Every accent the app knows, in the schema's order; anything else saved falls back to lime. */
internal val ACCENT_NAMES: List<String> = listOf("lime", "cyan", "pink", "orange", "violet", "blue", "amber", "mint")

/** Every font style constants/fontStyles.ts knows. */
internal val FONT_STYLES: Set<String> = setOf("clean", "retro", "mono")

/**
 * The mode a saved choice draws: `system` follows the phone ([systemLight]), a palette is
 * itself, and anything else is the default. This is the body of the `mode` rule in
 * ThemeContext.tsx.
 */
internal fun resolvedMode(savedMode: String, systemLight: Boolean): String =
    when {
        savedMode == "system" -> if (systemLight) "light" else DEFAULT_MODE
        savedMode in APPEARANCE_MODES -> savedMode
        else -> DEFAULT_MODE
    }

/**
 * The appearance a saved settings body asks for:
 * - `mode`: the saved choice, resolved with [systemLight] (an unknown value is oled);
 * - `accent`: an unknown accent is lime;
 * - `fontStyle`: an unknown style is clean;
 * - `vibration`: only a saved `false` turns it off, like migrateSettings.
 *
 * There is no legacy `theme: 'PURE_OLED'` rule: the React Native store runs migrateSettings
 * before ThemeContext, and that fills a missing `mode` with the default, so ThemeContext's
 * `!rawMode && legacyTheme === 'PURE_OLED'` can never be true. Reading the raw body here would
 * make Compose honour a rule React Native no longer reaches.
 */
internal fun appearanceOf(settings: Map<String, Any?>, systemLight: Boolean = false): UiAppearance {
    val appearance = settings["appearance"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val rawMode = appearance["mode"] as? String
    val savedMode = rawMode?.takeIf { it == "system" || it in APPEARANCE_MODES } ?: DEFAULT_MODE
    return UiAppearance(
        mode = resolvedMode(savedMode, systemLight),
        accent = (appearance["accent"] as? String)?.takeIf { it in ACCENT_NAMES } ?: DEFAULT_ACCENT,
        fontStyle = (appearance["fontStyle"] as? String)?.takeIf { it in FONT_STYLES } ?: DEFAULT_FONT_STYLE,
        vibration = appearance["vibration"] != false,
        savedMode = savedMode,
    )
}

/** The appearance after picking [choice] in the mode picker. */
internal fun UiAppearance.withMode(choice: String, systemLight: Boolean): UiAppearance =
    copy(mode = resolvedMode(choice, systemLight), savedMode = choice)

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
 * The stored payload with the appearance fields that changed from [previous] written into it.
 *
 * It is a read-modify-write of the one payload the app already keeps: every other setting and
 * the schema version stay exactly as they were, so this host never drops a field it does not
 * know, and a field another setting changed on disk is kept. [previous] is the appearance read
 * from that same payload; only fields that differ from it are overlaid. With no [previous]
 * (a first write, a test) every appearance field is written. `mode` is [UiAppearance.savedMode],
 * so a `system` choice survives a write.
 *
 * The legacy `theme` field is left as saved: migrateSettings ignores it once `mode` exists.
 *
 * Both settings stores cache the payload in memory while the React Native screens still run, so
 * every write reads the payload fresh first and merges onto it (SettingsStore.updateAppearance,
 * MaglevSettingsStore.updateSettings). One writer per field is still the rule for two processes
 * writing at the same instant.
 */
internal fun settingsJson(raw: String?, appearance: UiAppearance, previous: UiAppearance? = null): String {
    val parsed = if (raw.isNullOrBlank()) emptyMap() else Json.parseObject(raw).takeIf { it["ok"] != false } ?: emptyMap()
    val envelope = parsed["settings"] is Map<*, *>
    @Suppress("UNCHECKED_CAST")
    val body = LinkedHashMap(((if (envelope) parsed["settings"] else parsed) as? Map<String, Any?>) ?: emptyMap())

    val appearanceMap = LinkedHashMap<String, Any?>()
    val saved = body["appearance"] as? Map<*, *>
    if (saved != null) for ((key, value) in saved) appearanceMap[key.toString()] = value
    fun changed(read: (UiAppearance) -> Any?): Boolean = previous == null || read(appearance) != read(previous)
    if (changed { it.savedMode }) appearanceMap["mode"] = appearance.savedMode
    if (changed { it.accent }) appearanceMap["accent"] = appearance.accent
    if (changed { it.fontStyle }) appearanceMap["fontStyle"] = appearance.fontStyle
    if (changed { it.vibration }) appearanceMap["vibration"] = appearance.vibration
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
