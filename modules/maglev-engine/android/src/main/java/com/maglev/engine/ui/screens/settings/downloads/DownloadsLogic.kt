package com.maglev.engine.ui.screens.settings.downloads

import com.maglev.engine.ui.data.AUTO_RETRY_MAX_MIN
import com.maglev.engine.ui.data.UiDownloads
import com.maglev.engine.ui.data.isAutoRetryDelay
import com.maglev.engine.ui.screens.settings.parseIntIn

/**
 * The pure decisions of Settings › Downloads: port of RetrySection.tsx's helpers and
 * SliderSetting.tsx's stop math (the slider itself is shared, in
 * ui/screens/settings/SliderLogic.kt). No Compose, so the JUnit suite runs them.
 */

/** The retry slider's value: Off is 0, otherwise the saved wait. */
internal fun retryValue(downloads: UiDownloads): Int = if (downloads.autoRetry == "off") 0 else downloads.autoRetryDelayMin

/** "Off", "5 min", "1 h", "90 min": whole hours read as hours, everything else as minutes. */
internal fun retryWaitText(minutes: Int): String =
    when {
        minutes == 0 -> "Off"
        minutes % 60 == 0 -> "${minutes / 60} h"
        else -> "$minutes min"
    }

/**
 * The change a picked value makes: 0 turns retry off; a valid wait (1 to 1440) turns it on with
 * that wait; anything else is not a value the engine accepts, so nothing changes.
 */
internal fun retryUpdate(downloads: UiDownloads, minutes: Int): UiDownloads =
    when {
        minutes == 0 -> downloads.copy(autoRetry = "off")
        isAutoRetryDelay(minutes) -> downloads.copy(autoRetry = "after", autoRetryDelayMin = minutes)
        else -> downloads
    }

/** The typing sheet's rule: a whole number of minutes 0 (Off) to 1440 (one day). */
internal fun parseRetryMinutes(raw: String): Int? = parseIntIn(raw, 0, AUTO_RETRY_MAX_MIN)
