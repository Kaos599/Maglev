package com.maglev.engine.ui.screens.settings.speed

import com.maglev.engine.ui.screens.settings.SettingsOption

/**
 * Every string Settings › Speed and sharing shows, ported 1:1 from app/settings/speed.tsx and
 * the shared parts it reads: components/settings/SpeedSection.tsx, QueueSection.tsx,
 * BoostCard.tsx, BoostLimitPicker.tsx, SliderSetting.tsx, NetworkRestartBanner.tsx,
 * SettingsParts.tsx and constants/copy.ts (networkCopy, networkAdvancedCopy).
 *
 * scripts/test-compose-speed.js checks each one against the TypeScript source.
 */

internal object SpeedCopy {
    const val pageTitle = "Speed and sharing"
    const val sectionSpeed = "Speed"
    const val sectionQueue = "Queue"

    // The restart banner (NetworkRestartBanner.tsx, networkAdvancedCopy).
    const val restartTitle = "Restart the downloader to apply these changes"
    const val restartAction = "Restart"
    const val restarting = "Restarting\u2026"
    const val restarted = "The downloader restarted."
    const val restartFailed = "Couldn't restart the downloader. Try again."

    // Sliders (SliderSetting.tsx).
    const val typingHint = "Opens a field to type a value"

    // Speed (SpeedSection.tsx).
    const val downloadLimit = "Download limit"
    const val uploadLimit = "Upload limit"
    const val speedSheetSubtitle = "Enter a speed from 0.1 to 1000 MB/s. Drag the slider to the right end for No limit."
    const val speedUnit = "MB/s"
    const val speedError = "Enter a number from 0.1 to 1000."
    const val connections = "Connections per torrent"
    const val connectionsSheetSubtitle = "Enter a number from 10 to 500."
    const val connectionsError = "Enter a whole number from 10 to 500."

    // Queue (QueueSection.tsx).
    const val activeDownloads = "Active downloads"
    const val activeDownloadsCaption = "Extra torrents wait in the queue."
    const val sharingAtOnce = "Sharing at once"
    const val peerTimeout = "Stop a stuck torrent after"
    const val peerTimeoutCaption = "It frees its place in the queue and is tried again every hour. Or tap Keep trying."
    const val countSheetSubtitle = "Enter a number from 1 to $COUNT_MAX."
    const val countError = "Enter a whole number from 1 to $COUNT_MAX."
    const val stopWhenDone = "Stop when done"
    const val stopWhenDoneSubtitle = "Finished torrents stop instead of sharing."
    const val limitsWhileOn = "Only for torrents set to keep sharing in their own options."
    const val ratioLabel = "Share until I have uploaded this many times the size"
    const val ratioCaption = "×1 means one full copy, ×2 means two."
    const val durationLabel = "Share for at most"
    const val durationCaption = "Stop sharing after this long."

    // Boost (BoostCard.tsx, networkCopy.boost).
    const val boostHeader = "Boost mode"
    const val boostTitle = "Boost mode"
    const val boostSubtitle = "Use Wi-Fi and mobile data together for faster downloads."
    const val boostCaption = "Uses more battery. Stops at your limit, while roaming and on a VPN."
    const val boostLimit = "Mobile data limit"
    const val boostNoLimit = "No limit"
    const val boostLimitRange = "Pick between 50 MB and 1 TB."
    const val boostLimitAmountLabel = "Mobile data limit amount"
    const val periodLabel = "Count data used"
    const val perDay = "Per day"
    const val perMonth = "Per month"
    const val monthStart = "Month starts on"
    const val monthStartSheetBody = "The day your plan renews, from 1 to 31."
    const val monthStartInvalid = "Enter a whole number from 1 to 31."
    const val chargingOnly = "Only while charging"
    const val chargingOnlySubtitle = "Boost mode pauses when the phone is not charging."
    const val usedToday = "Used today"
    const val usedThisMonth = "Used this month"
    const val resetCount = "Reset count"
    const val boostDisabledWifiOnly = "Boost mode can't run while Wi-Fi only is on."
    const val boostDisabledVpnOnly = "Boost mode can't run while Only download over a VPN is on."
    const val boostDisabledProxy = "Boost mode can't run while a proxy is set."
    const val boostSheetTitle = "Turn on Boost mode?"
    const val boostSheetBody =
        "Boost mode uses your mobile data and more battery while it runs. It stops at your limit if you set one, while roaming, and while a VPN is on."
    const val boostSheetNote = "Some sites only work on one connection. Those stay on Wi-Fi."
    const val boostSheetConfirm = "Turn on"
    const val boostSheetCancel = "Cancel"

    /** "Unit: GB. Tap to change." */
    fun boostLimitUnit(unit: String): String = "Unit: $unit. Tap to change."

    val periodOptions: List<SettingsOption<String>> =
        listOf(
            SettingsOption("day", perDay),
            SettingsOption("month", perMonth),
        )

    val ratioOptions: List<SettingsOption<Double>> =
        listOf(
            SettingsOption(0.0, "Unlimited"),
            SettingsOption(1.0, "×1"),
            SettingsOption(1.5, "×1.5"),
            SettingsOption(2.0, "×2"),
            SettingsOption(3.0, "×3"),
        )

    val durationOptions: List<SettingsOption<Int>> =
        listOf(
            SettingsOption(0, "Unlimited"),
            SettingsOption(3600, "1 hour"),
            SettingsOption(21600, "6 hours"),
            SettingsOption(86400, "24 hours"),
        )

    val peerTimeoutOptions: List<SettingsOption<Int>> =
        listOf(
            SettingsOption(10, "10 min"),
            SettingsOption(30, "30 min"),
            SettingsOption(60, "1 hour"),
            SettingsOption(360, "6 hours"),
            SettingsOption(0, "Never"),
        )
}
