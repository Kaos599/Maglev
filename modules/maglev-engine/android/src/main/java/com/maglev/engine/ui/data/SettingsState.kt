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
    /** The mode the theme draws with: `system` already followed the phone. */
    val mode: String = DEFAULT_MODE,
    val accent: String = DEFAULT_ACCENT,
    val fontStyle: String = DEFAULT_FONT_STYLE,
    /**
     * The legacy pair: before `mode` existed the app saved `theme: 'PURE_OLED'` for a true-black
     * page. Kept only while no `mode` is saved, exactly like ThemeContext.
     */
    val pureBlack: Boolean = false,
    /** The value Settings › Mode shows: oled, dim, light or system (the saved choice, not resolved). */
    val modeChoice: String = DEFAULT_MODE,
    val telemetryDensity: String = DEFAULT_TELEMETRY_DENSITY,
    val showSpeedTotals: Boolean = DEFAULT_SHOW_SPEED_TOTALS,
    val swipeActions: Boolean = DEFAULT_SWIPE_ACTIONS,
    val showFileIcons: Boolean = DEFAULT_SHOW_FILE_ICONS,
    val vibration: Boolean = DEFAULT_VIBRATION,
)

/**
 * The power settings a Compose screen reads and writes (MaglevSettings.types.ts PowerSettings):
 * whether downloads wait for the charger, and the battery level under which they pause
 * (0 turns it off).
 */
internal data class UiPower(
    val downloadOnlyWhileCharging: Boolean = DEFAULT_DOWNLOAD_ONLY_WHILE_CHARGING,
    val batteryCutoffThreshold: Int = DEFAULT_BATTERY_CUTOFF,
)

/** The kv key the React Native settings store writes (MaglevSettingsStore.ts `storageKey`). */
internal const val SETTINGS_KEY = "maglev_settings"

/** The persisted schema this host reads; the store migrates older payloads (SETTINGS_SCHEMA_VERSION). */
internal const val SETTINGS_SCHEMA_VERSION = 5

internal const val DEFAULT_MODE = "oled"
internal const val DEFAULT_ACCENT = "lime"
internal const val DEFAULT_FONT_STYLE = "clean"
internal const val DEFAULT_LEGACY_THEME = "TACTICAL_DARK"
internal const val DEFAULT_TELEMETRY_DENSITY = "COMPACT"
internal const val DEFAULT_SHOW_SPEED_TOTALS = false
internal const val DEFAULT_SWIPE_ACTIONS = true
internal const val DEFAULT_SHOW_FILE_ICONS = true
internal const val DEFAULT_VIBRATION = true
internal const val DEFAULT_DOWNLOAD_ONLY_WHILE_CHARGING = false
internal const val DEFAULT_BATTERY_CUTOFF = 20

/** Every mode constants/theme.ts has a palette for. */
internal val APPEARANCE_MODES: Set<String> = setOf("oled", "dim", "light")

/** Every value Settings › Mode offers; `system` follows the phone and is kept as the choice. */
internal val MODE_CHOICES: Set<String> = APPEARANCE_MODES + "system"

/** Every value of the Download page look setting. */
internal val TELEMETRY_DENSITIES: Set<String> = setOf("COMPACT", "VERBOSE")

/** Every accent the app knows, in the schema's order; anything else saved falls back to lime. */
internal val ACCENT_NAMES: List<String> = listOf("lime", "cyan", "pink", "orange", "violet", "blue", "amber", "mint")

/** Every font style constants/fontStyles.ts knows. */
internal val FONT_STYLES: Set<String> = setOf("clean", "retro", "mono")

/**
 * Whether the phone is in light mode, from `Configuration.uiMode`. The values are Android's
 * `UI_MODE_NIGHT_MASK` (0x30) and `UI_MODE_NIGHT_NO` (0x10); they are written here so this file
 * stays plain Kotlin, and the test pins them.
 */
internal fun isSystemLight(uiMode: Int): Boolean = (uiMode and 0x30) == 0x10

/**
 * The appearance a saved settings body asks for:
 * - `mode`: a saved `system` follows the phone ([systemLight]); an unknown value is oled. The
 *   chosen value is kept in [UiAppearance.modeChoice] so Settings › Mode can show it selected;
 * - `accent`: an unknown accent is lime;
 * - `fontStyle`: an unknown style is clean;
 * - `telemetryDensity`: an unknown density is Compact;
 * - the four switches: the schema's defaults (MaglevSettings.types.ts);
 * - `pureBlack`: only the legacy pair (no mode, `theme: 'PURE_OLED'`).
 */
internal fun appearanceOf(settings: Map<String, Any?>, systemLight: Boolean = false): UiAppearance {
    val appearance = settings["appearance"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val rawMode = appearance["mode"] as? String
    val rawAccent = appearance["accent"] as? String
    val legacyTheme = appearance["theme"] as? String
    val modeChoice = rawMode?.takeIf { it in MODE_CHOICES } ?: DEFAULT_MODE
    val mode = if (modeChoice == "system") (if (systemLight) "light" else DEFAULT_MODE) else modeChoice
    return UiAppearance(
        mode = mode,
        accent = rawAccent?.takeIf { it in ACCENT_NAMES } ?: DEFAULT_ACCENT,
        fontStyle = (appearance["fontStyle"] as? String)?.takeIf { it in FONT_STYLES } ?: DEFAULT_FONT_STYLE,
        // `!rawMode` in ThemeContext: an empty string is absent too.
        pureBlack = rawMode.isNullOrEmpty() && legacyTheme == "PURE_OLED",
        modeChoice = modeChoice,
        telemetryDensity = (appearance["telemetryDensity"] as? String)?.takeIf { it in TELEMETRY_DENSITIES } ?: DEFAULT_TELEMETRY_DENSITY,
        showSpeedTotals = appearance["showSpeedTotals"] as? Boolean ?: DEFAULT_SHOW_SPEED_TOTALS,
        swipeActions = appearance["swipeActions"] as? Boolean ?: DEFAULT_SWIPE_ACTIONS,
        showFileIcons = appearance["showFileIcons"] as? Boolean ?: DEFAULT_SHOW_FILE_ICONS,
        vibration = appearance["vibration"] as? Boolean ?: DEFAULT_VIBRATION,
    )
}

/**
 * The power settings a saved body asks for, read exactly as the React Native screen reads them
 * (`settings.power` in app/settings/power.tsx): a missing or mistyped field is the schema default.
 * The cutoff is not clamped here: the schema says 0 to 100, and the slider shows whatever is saved.
 */
internal fun powerOf(settings: Map<String, Any?>): UiPower {
    val power = settings["power"] as? Map<*, *> ?: emptyMap<Any, Any>()
    return UiPower(
        downloadOnlyWhileCharging = power["downloadOnlyWhileCharging"] as? Boolean ?: DEFAULT_DOWNLOAD_ONLY_WHILE_CHARGING,
        batteryCutoffThreshold = (power["batteryCutoffThreshold"] as? Number)?.toInt() ?: DEFAULT_BATTERY_CUTOFF,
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

/** The parsed payload and whether it has the `{version, settings}` envelope. */
private fun parsePayload(raw: String?): Pair<Map<String, Any?>, Boolean> {
    val parsed = if (raw.isNullOrBlank()) emptyMap() else Json.parseObject(raw).takeIf { it["ok"] != false } ?: emptyMap()
    return parsed to (parsed["settings"] is Map<*, *>)
}

/** The payload's settings body, mutable, keeping every field the caller does not change. */
private fun bodyOf(parsed: Map<String, Any?>): LinkedHashMap<String, Any?> {
    @Suppress("UNCHECKED_CAST")
    return LinkedHashMap(((if (parsed["settings"] is Map<*, *>) parsed["settings"] else parsed) as? Map<String, Any?>) ?: emptyMap())
}

/** [body] written back into the payload, keeping the envelope and its version when there was one. */
private fun payloadJson(parsed: Map<String, Any?>, envelope: Boolean, body: Map<String, Any?>): String {
    val out = LinkedHashMap<String, Any?>()
    if (envelope) {
        out.putAll(parsed)
        out["settings"] = body
    } else {
        out.putAll(body)
    }
    return Json.toJson(out)
}

/**
 * The stored payload with [appearance] written into it, and [power] when given.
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
internal fun settingsJson(raw: String?, appearance: UiAppearance, power: UiPower? = null): String {
    val (parsed, envelope) = parsePayload(raw)
    val body = bodyOf(parsed)

    val appearanceMap = LinkedHashMap<String, Any?>()
    val saved = body["appearance"] as? Map<*, *>
    if (saved != null) for ((key, value) in saved) appearanceMap[key.toString()] = value
    // The saved choice, not the resolved mode: picking an accent while on System must not turn it into OLED.
    if (appearance.pureBlack && appearance.modeChoice == DEFAULT_MODE) {
        // The legacy pair keeps its meaning: no mode, the true-black theme.
        appearanceMap.remove("mode")
        appearanceMap["theme"] = "PURE_OLED"
    } else {
        appearanceMap["mode"] = appearance.modeChoice
        if (appearanceMap["theme"] == "PURE_OLED") appearanceMap["theme"] = DEFAULT_LEGACY_THEME
    }
    appearanceMap["accent"] = appearance.accent
    appearanceMap["fontStyle"] = appearance.fontStyle
    appearanceMap["telemetryDensity"] = appearance.telemetryDensity
    appearanceMap["showSpeedTotals"] = appearance.showSpeedTotals
    appearanceMap["swipeActions"] = appearance.swipeActions
    appearanceMap["showFileIcons"] = appearance.showFileIcons
    appearanceMap["vibration"] = appearance.vibration
    body["appearance"] = appearanceMap

    if (power != null) writePower(body, power)
    return payloadJson(parsed, envelope, body)
}

/**
 * The stored payload with only the power object written. A power change never rewrites the
 * appearance (or any other field), so the cached appearance cannot go stale over it.
 */
internal fun powerJson(raw: String?, power: UiPower): String {
    val (parsed, envelope) = parsePayload(raw)
    val body = bodyOf(parsed)
    writePower(body, power)
    return payloadJson(parsed, envelope, body)
}

/** Writes [power] into a settings body, keeping the power fields this host does not know. */
private fun writePower(body: MutableMap<String, Any?>, power: UiPower) {
    val powerMap = LinkedHashMap<String, Any?>()
    val savedPower = body["power"] as? Map<*, *>
    if (savedPower != null) for ((key, value) in savedPower) powerMap[key.toString()] = value
    powerMap["downloadOnlyWhileCharging"] = power.downloadOnlyWhileCharging
    powerMap["batteryCutoffThreshold"] = power.batteryCutoffThreshold
    body["power"] = powerMap
}
