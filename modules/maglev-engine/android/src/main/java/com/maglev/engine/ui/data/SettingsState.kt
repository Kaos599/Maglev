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
    /** The mode the theme draws with: `system` already followed the phone. */
    val mode: String = DEFAULT_MODE,
    val accent: String = DEFAULT_ACCENT,
    val fontStyle: String = DEFAULT_FONT_STYLE,
    /** The Download page look: COMPACT or VERBOSE. */
    val telemetryDensity: String = DEFAULT_TELEMETRY_DENSITY,
    val showSpeedTotals: Boolean = DEFAULT_SHOW_SPEED_TOTALS,
    val swipeActions: Boolean = DEFAULT_SWIPE_ACTIONS,
    val showFileIcons: Boolean = DEFAULT_SHOW_FILE_ICONS,
    /** Short buzzes on taps, adds and finishes (constants/haptics.ts). The one preference haptics read. */
    val vibration: Boolean = DEFAULT_VIBRATION,
    /**
     * The legacy pair: before `mode` existed the app saved `theme: 'PURE_OLED'` for a true-black
     * page. This is intentionally dead: `migrateSettings` fills `mode` before anything reads the
     * payload, so [appearanceOf] never sets it true. It stays only so the theme can still be
     * handed the legacy pair; nothing chooses it any more.
     */
    val pureBlack: Boolean = false,
    /** The mode picker's choice behind [mode]: `oled`, `dim`, `light` or `system`. */
    val modeChoice: String = DEFAULT_MODE,
) {
    /** [modeChoice] under its older name: the choice on disk, never the resolved [mode]. */
    val savedMode: String get() = modeChoice
}

/**
 * Settings › Notifications: the Kotlin side of NotificationSettings in
 * MaglevSettings.types.ts. Both fields ride in the one saved payload, exactly as on the
 * React Native side.
 */
internal data class UiNotifications(
    /** `summary`: one calm notification; `each`: one per download, up to 5. */
    val downloads: String = DEFAULT_DOWNLOAD_NOTICES,
    /** One summary only: downloads over 1 GB get their own notification. */
    val bigOwn: Boolean = DEFAULT_BIG_OWN_NOTICE,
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
internal const val DEFAULT_DOWNLOAD_NOTICES = "summary"
internal const val DEFAULT_BIG_OWN_NOTICE = false
internal const val DEFAULT_DOWNLOAD_ONLY_WHILE_CHARGING = false
internal const val DEFAULT_BATTERY_CUTOFF = 20

/** Every value the downloads-in-notifications choice offers (NotificationSettings.downloads). */
internal val DOWNLOAD_NOTICE_MODES: Set<String> = setOf("summary", "each")

/** Every mode constants/theme.ts has a palette for. `system` is a choice, not a palette. */
internal val APPEARANCE_MODES: Set<String> = setOf("oled", "dim", "light")

/** Every mode the picker offers: the three palettes and following the phone. */
internal val APPEARANCE_MODE_CHOICES: List<String> = listOf("oled", "dim", "light", "system")

/** [APPEARANCE_MODE_CHOICES] as a set, for checking a saved value. */
internal val MODE_CHOICES: Set<String> = APPEARANCE_MODES + "system"

/** Every value of the Download page look setting. */
internal val TELEMETRY_DENSITIES: Set<String> = setOf("COMPACT", "VERBOSE")

/** Every accent the app knows, in the schema's order; anything else saved falls back to lime. */
internal val ACCENT_NAMES: List<String> = listOf("lime", "cyan", "pink", "orange", "violet", "blue", "amber", "mint")

/** Every font style constants/fontStyles.ts knows. */
internal val FONT_STYLES: Set<String> = setOf("clean", "retro", "mono")

/**
 * Whether the phone is in light mode, from a Configuration uiMode. The values are Android's
 * `UI_MODE_NIGHT_MASK` (0x30) and `UI_MODE_NIGHT_NO` (0x10); they are written here so this file
 * stays plain Kotlin, and the test pins them.
 */
internal fun isSystemLight(uiMode: Int): Boolean = (uiMode and 0x30) == 0x10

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
 * - `mode`: the saved choice, resolved with [systemLight] (an unknown value is oled); the
 *   chosen value is kept in [UiAppearance.savedMode] so Settings › Mode can show it selected;
 * - `accent`: an unknown accent is lime;
 * - `fontStyle`: an unknown style is clean;
 * - `telemetryDensity`: an unknown density is Compact;
 * - the five switches: the schema's defaults (MaglevSettings.types.ts);
 * - `pureBlack`: only the legacy pair (no mode, `theme: 'PURE_OLED'`).
 *
 * The React Native store runs migrateSettings before ThemeContext, so in practice a payload
 * already has a `mode`; reading the legacy pair here keeps the same fallback rule as
 * ThemeContext for a payload migrateSettings has not seen.
 */
internal fun appearanceOf(settings: Map<String, Any?>, systemLight: Boolean = false): UiAppearance {
    val appearance = settings["appearance"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val rawMode = appearance["mode"] as? String
    val savedMode = rawMode?.takeIf { it in MODE_CHOICES } ?: DEFAULT_MODE
    return UiAppearance(
        mode = resolvedMode(savedMode, systemLight),
        accent = (appearance["accent"] as? String)?.takeIf { it in ACCENT_NAMES } ?: DEFAULT_ACCENT,
        fontStyle = (appearance["fontStyle"] as? String)?.takeIf { it in FONT_STYLES } ?: DEFAULT_FONT_STYLE,
        telemetryDensity = (appearance["telemetryDensity"] as? String)?.takeIf { it in TELEMETRY_DENSITIES } ?: DEFAULT_TELEMETRY_DENSITY,
        showSpeedTotals = appearance["showSpeedTotals"] as? Boolean ?: DEFAULT_SHOW_SPEED_TOTALS,
        swipeActions = appearance["swipeActions"] as? Boolean ?: DEFAULT_SWIPE_ACTIONS,
        showFileIcons = appearance["showFileIcons"] as? Boolean ?: DEFAULT_SHOW_FILE_ICONS,
        vibration = appearance["vibration"] != false,
        modeChoice = savedMode,
    )
}

/** The appearance after picking [choice] in the mode picker. */
internal fun UiAppearance.withMode(choice: String, systemLight: Boolean): UiAppearance =
    copy(mode = resolvedMode(choice, systemLight), modeChoice = choice, pureBlack = false)

/**
 * The notification settings a saved body asks for, with MaglevSettingsStore's normalization:
 * only a saved `each` is one per download, anything else is the calm summary, and bigOwn is on
 * only when it was saved as `true`.
 */
internal fun notificationsOf(settings: Map<String, Any?>): UiNotifications {
    val notifications = settings["notifications"] as? Map<*, *> ?: emptyMap<Any, Any>()
    return UiNotifications(
        downloads = (notifications["downloads"] as? String)?.takeIf { it in DOWNLOAD_NOTICE_MODES } ?: DEFAULT_DOWNLOAD_NOTICES,
        bigOwn = notifications["bigOwn"] as? Boolean ?: DEFAULT_BIG_OWN_NOTICE,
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


/**
 * The stored payload with the given section written into it: [appearance], [notifications], or
 * both. A null section is left exactly as saved.
 *
 * It is a read-modify-write of the one payload the app already keeps: every other setting and
 * the schema version stay exactly as they were, so this host never drops a field it does not
 * know. Writing only the section that changed means a stale copy of the other one can never
 * overwrite a newer saved value. For the appearance, [previous] is what was read from that same
 * payload: only fields that differ from it are overlaid, and with no [previous] (a first write, a
 * test) every appearance field is written. `mode` is [UiAppearance.modeChoice], so a `system`
 * choice survives a write.
 *
 * The legacy `theme` field is left as saved: migrateSettings ignores it once `mode` exists.
 *
 * Both settings stores cache the payload in memory while the React Native screens still run, so
 * every write reads the payload fresh first and merges onto it (SettingsStore.updateAppearance,
 * MaglevSettingsStore.updateSettings). One writer per field is still the rule for two processes
 * writing at the same instant.
 */
internal fun settingsJson(
    raw: String?,
    appearance: UiAppearance? = null,
    previous: UiAppearance? = null,
    notifications: UiNotifications? = null,
): String =
    editSettingsJson(raw) { body ->
        if (appearance != null) {
            val appearanceMap = LinkedHashMap<String, Any?>()
            val saved = body["appearance"] as? Map<*, *>
            if (saved != null) for ((key, value) in saved) appearanceMap[key.toString()] = value
            fun changed(read: (UiAppearance) -> Any?): Boolean = previous == null || read(appearance) != read(previous)
            if (changed { it.modeChoice }) {
                // The saved choice, not the resolved mode: picking an accent while on System must not turn it into OLED.
                appearanceMap["mode"] = appearance.modeChoice
            }
            if (changed { it.accent }) appearanceMap["accent"] = appearance.accent
            if (changed { it.fontStyle }) appearanceMap["fontStyle"] = appearance.fontStyle
            if (changed { it.telemetryDensity }) appearanceMap["telemetryDensity"] = appearance.telemetryDensity
            if (changed { it.showSpeedTotals }) appearanceMap["showSpeedTotals"] = appearance.showSpeedTotals
            if (changed { it.swipeActions }) appearanceMap["swipeActions"] = appearance.swipeActions
            if (changed { it.showFileIcons }) appearanceMap["showFileIcons"] = appearance.showFileIcons
            if (changed { it.vibration }) appearanceMap["vibration"] = appearance.vibration
            body["appearance"] = appearanceMap
        }
        if (notifications != null) {
            val notificationsMap = LinkedHashMap<String, Any?>()
            val saved = body["notifications"] as? Map<*, *>
            if (saved != null) for ((key, value) in saved) notificationsMap[key.toString()] = value
            notificationsMap["downloads"] = notifications.downloads
            notificationsMap["bigOwn"] = notifications.bigOwn
            body["notifications"] = notificationsMap
        }
    }

/** The stored payload with [appearance] and, when given, [storage] written: both sections in one call. */
internal fun settingsJson(raw: String?, appearance: UiAppearance, storage: UiStorage?): String {
    val written = settingsJson(raw, appearance)
    return if (storage == null) written else storageJson(written, storage)
}

/**
 * The one write rule every settings section shares: read the stored payload, edit its body in
 * place, and write it back with the same envelope (or as the legacy body) it had. Never drops a
 * field the edit does not name, and never invents a schema version.
 */
internal fun editSettingsJson(raw: String?, edit: (MutableMap<String, Any?>) -> Unit): String {
    val parsed = if (raw.isNullOrBlank()) emptyMap() else Json.parseObject(raw).takeIf { it["ok"] != false } ?: emptyMap()
    val envelope = parsed["settings"] is Map<*, *>
    @Suppress("UNCHECKED_CAST")
    val body = LinkedHashMap(((if (envelope) parsed["settings"] else parsed) as? Map<String, Any?>) ?: emptyMap())
    edit(body)
    val out = LinkedHashMap<String, Any?>()
    if (envelope) {
        out.putAll(parsed)
        out["settings"] = body
    } else {
        out.putAll(body)
    }
    return Json.toJson(out)
}

/** Writes the storage fields the screen owns, keeping every other storage key. */
private fun writeStorage(body: MutableMap<String, Any?>, storage: UiStorage) {
    if (storage.downloadFolder == null) {
        body.remove("downloadFolder")
    } else {
        body["downloadFolder"] =
            linkedMapOf(
                "uri" to storage.downloadFolder.uri,
                "displayName" to storage.downloadFolder.displayName,
                "mode" to storage.downloadFolder.mode,
            )
    }
    val storageMap = LinkedHashMap<String, Any?>()
    val saved = body["storage"] as? Map<*, *>
    if (saved != null) for ((key, value) in saved) storageMap[key.toString()] = value
    storageMap["sortByType"] =
        linkedMapOf(
            "enabled" to storage.sortByTypeEnabled,
            "folders" to LinkedHashMap(storage.sortFolders),
        )
    storageMap["savedFolders"] = storage.savedFolders
    storageMap["hideFromGallery"] = storage.hideFromGallery
    body["storage"] = storageMap
}

/** The stored payload with the storage choices written into it, every other field kept. */
internal fun storageJson(raw: String?, storage: UiStorage): String =
    editSettingsJson(raw) { body -> writeStorage(body, storage) }

/**
 * The stored payload with only the power object written. A power change never rewrites the
 * appearance (or any other field), so the cached appearance cannot go stale over it.
 */
internal fun powerJson(raw: String?, power: UiPower): String =
    editSettingsJson(raw) { body -> writePower(body, power) }

/** Writes [power] into a settings body, keeping the power fields this host does not know. */
private fun writePower(body: MutableMap<String, Any?>, power: UiPower) {
    val powerMap = LinkedHashMap<String, Any?>()
    val savedPower = body["power"] as? Map<*, *>
    if (savedPower != null) for ((key, value) in savedPower) powerMap[key.toString()] = value
    powerMap["downloadOnlyWhileCharging"] = power.downloadOnlyWhileCharging
    powerMap["batteryCutoffThreshold"] = power.batteryCutoffThreshold
    body["power"] = powerMap
}


/**
 * The stored payload with one section changed by [update]: the section saved map (or an empty
 * one) is handed over, changed, and written back into the same body. Every other section, every
 * unknown field and the schema version stay as they were.
 */
internal fun settingsSectionJson(raw: String?, section: String, update: (LinkedHashMap<String, Any?>) -> Unit): String =
    editSettingsJson(raw) { body ->
        val map = LinkedHashMap<String, Any?>()
        (body[section] as? Map<*, *>)?.forEach { (key, value) -> map[key.toString()] = value }
        update(map)
        body[section] = map
    }
