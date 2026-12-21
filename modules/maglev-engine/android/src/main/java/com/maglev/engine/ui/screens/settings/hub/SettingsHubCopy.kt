package com.maglev.engine.ui.screens.settings.hub

import com.maglev.engine.ui.screens.settings.appearance.InterfaceCopy

/**
 * Every string the Settings hub shows, ported 1:1 from app/(tabs)/settings.tsx and the shared
 * copies it reads (constants/copy.ts, constants/tipsCopy.ts, constants/debridSettingsCopy.ts,
 * components/settings/StopMaglev.tsx, components/settings/MoreBelow.tsx).
 * scripts/test-compose-settings.js checks each one against the TypeScript source.
 */
internal object SettingsHubCopy {
    const val title = "SETTINGS"

    // The search box (components/settings/SettingsSearch.tsx).
    const val searchLabel = "Search settings"
    const val clearSearch = "Clear search"
    fun noResults(query: String): String = "No settings match \"${query.trim()}\"."

    // Section headers, in the RN order.
    const val needsAttention = "Needs attention"
    const val app = "App"
    const val general = "General"
    const val findingThings = "Finding things"
    const val transfers = "Transfers"
    const val networkAndPower = "Network and power"

    // App.
    const val about = "About"
    const val updates = "Updates"
    const val stats = "Stats"
    const val statsOn = "Your downloads, by day"
    const val statsOff = "Off"
    const val tips = "Tips"
    const val tipsValue = "How-to guides"

    // General.
    const val appearance = "Appearance"
    const val assistant = "Assistant"
    fun assistantValue(on: Boolean): String = if (on) "Experimental · On" else "Experimental · Off"
    const val browser = "Browser"
    fun browserValue(adBlock: Boolean): String = if (adBlock) "Ad blocking on" else "Ad blocking off"
    const val notifications = "Notifications"
    const val backup = "Backup and restore"
    const val backupValue = "Settings and downloads"

    // Finding things.
    const val searchSources = "Search sources"
    const val autoDownload = "Auto-download"
    const val subtitles = "Subtitles"

    // Transfers.
    const val addingAndFinishing = "Adding and finishing"
    const val videoSites = "Video sites"
    const val debrid = "Debrid services"
    const val speedAndSharing = "Speed and sharing"
    const val storage = "Storage"
    const val scheduling = "Scheduling"
    const val watches = "Watches"

    // Network and power.
    const val network = "Network"
    const val power = "Power"

    // Stop Maglev (components/settings/StopMaglev.tsx, constants/copy.ts notificationsCopy).
    const val stopTitle = "Stop Maglev"
    const val stopBody = "Stops every download and closes Maglev."
    const val stopConfirmTitle = "Stop Maglev?"
    const val stopConfirmBody = "Downloads stay stopped until you open Maglev again."
    const val stopConfirmAction = "Stop"
    const val stopFailed = "Couldn't stop Maglev. Try again."
    const val stopRetry = "Try again"
    const val cancel = "Cancel"

    // More below (components/settings/MoreBelow.tsx).
    const val moreBelow = "More below"
    const val moreBelowLabel = "Scroll down for more settings"

    // Row values.
    const val off = "Off"
    const val on = "On"
    const val unlimited = "Unlimited"
    const val wifiOnly = "Wi-Fi only"
    const val anyNetwork = "Any network"
    const val chargingOnly = "Charging only"
    const val signInAgain = "Sign in again"

    fun queueValue(maxActive: Int): String = "$maxActive at a time"

    /** "↓ 1 MB/s · ↑ 512 KB/s", or Unlimited when both are off (utils/speedLimits.ts formatLimit). */
    fun limitsValue(download: Long, upload: Long): String =
        if (download <= 0 && upload <= 0) unlimited else "↓ ${formatLimit(download)} · ↑ ${formatLimit(upload)}"

    /** utils/speedLimits.ts formatLimit. */
    fun formatLimit(bytesPerSec: Long): String {
        if (bytesPerSec <= 0) return unlimited
        val mb = bytesPerSec / BYTES_PER_MB
        return if (mb >= 1) "${trimMb(mb)} MB/s" else "${Math.round(bytesPerSec / 1024.0)} KB/s"
    }

    private const val BYTES_PER_MB = 1_048_576.0

    /** parseFloat(mb.toFixed(2)): two decimals, no trailing zeros. */
    private fun trimMb(mb: Double): String {
        val fixed = Math.round(mb * 100.0) / 100.0
        return if (fixed == Math.floor(fixed)) fixed.toInt().toString() else fixed.toString()
    }

    fun powerValue(cutoff: Int, chargingOnly: Boolean): String =
        when {
            cutoff > 0 -> "Pause below $cutoff%"
            chargingOnly -> this.chargingOnly
            else -> off
        }

    fun providersValue(count: Int): String = "$count on"

    fun partsValue(parts: Int): String = if (parts == 1) "1 part" else "$parts parts"

    /** Null when the permission answer is not known yet: no value is better than a guessed one. */
    fun alertsValue(granted: Boolean?): String? = granted?.let { if (it) on else off }

    fun updatesValue(autoCheck: Boolean): String = if (autoCheck) "Checks daily" else "Manual"

    fun statsValue(keep: Boolean): String = if (keep) statsOn else statsOff

    fun watchValue(count: Int): String = if (count == 0) "None" else if (count == 1) "1 title" else "$count titles"

    fun subtitlesValue(enabled: Boolean): String = if (enabled) on else off

    /** The saved mode and accent, in the label order of Settings › Appearance. */
    fun interfaceValue(mode: String, accent: String): String = "${modeLabel(mode)} · ${accentLabel(accent)}"

    fun modeLabel(mode: String): String = InterfaceCopy.modeOptions.firstOrNull { it.value == mode }?.label ?: "OLED"

    fun accentLabel(accent: String): String = InterfaceCopy.accentOptions.firstOrNull { it.name == accent }?.label ?: "Lime"

    // constants/copy.ts audioCopy: only the labels the Video sites row shows.
    val audioQualities: Map<String, String> =
        mapOf(
            "best" to "Best",
            "160" to "Up to 160 kbps",
            "128" to "Up to 128 kbps",
            "96" to "Up to 96 kbps",
            "64" to "Up to 64 kbps",
            "smallest" to "Smallest",
        )

    val audioFormats: Map<String, String> =
        mapOf("best" to "Best quality", "original" to "Original", "opus" to "Opus", "m4a" to "M4A", "mp3" to "MP3")

    /** "Audio · Up to 128 kbps · M4A", "Video · 1080p" or "Video · Ask for quality". */
    fun videoSitesValue(videoType: String, streamQuality: String, audioQuality: String, audioFormat: String): String =
        if (videoType == "audio") {
            "Audio · ${audioQualities[audioQuality] ?: audioQuality} · ${audioFormats[audioFormat] ?: audioFormat}"
        } else {
            "Video · " + if (streamQuality == "ask") "Ask for quality" else "${streamQuality}p"
        }

    /** utils/prefs/schedule.ts scheduleSummary. */
    fun scheduleSummary(enabled: Boolean, rules: List<com.maglev.engine.ui.data.ScheduleRuleValue>): String =
        when {
            !enabled -> off
            rules.isEmpty() -> "No rules"
            rules.size == 1 -> "${if (rules[0].action == "pause") "Pause" else "Limit"} ${rules[0].start}–${rules[0].end}"
            else -> "${rules.size} rules"
        }

    /** utils/prefs/feedAutomation.ts feedAutomationSummary. */
    fun feedAutomationSummary(enabled: Boolean, intervalMins: Int, rules: Int): String =
        if (!enabled) off else "Every $intervalMins min · $rules ${if (rules == 1) "rule" else "rules"}"

    /** utils/debridAccounts.ts hubValue: Off, the connected services, or Sign in again. */
    fun debridValue(enabled: Boolean, services: List<String>, signIn: Boolean): String =
        when {
            !enabled -> off
            signIn -> signInAgain
            services.isNotEmpty() -> services.joinToString(", ")
            else -> off
        }
}
