package com.maglev.engine.ui.screens.settings.notifications

/**
 * The pure decisions of Settings › Notifications, kept out of the composable so a JVM test can
 * run them: which choice is selected, which rows and preview a saved value shows, and the
 * preview's own arithmetic. The rules are the React Native screen's
 * (app/settings/notifications.tsx and components/settings/NotificationPreview.tsx).
 */

/** Live Updates (promoted notifications) exist from Android 16 (API 36). */
internal const val LIVE_UPDATES_API: Int = 36

/** The summary lists at most this many files before "+N more" (NotificationPreview MAX_ROWS). */
internal const val PREVIEW_MAX_ROWS: Int = 3

/** Only a saved `each` is one per download; MaglevSettingsStore normalizes the rest to the summary. */
internal fun noticeMode(saved: String?): String = if (saved == "each") "each" else "summary"

/** The preview kind the screen passes: `each` or `summary`. */
internal fun previewKind(downloads: String): String = if (downloads == "each") "each" else "summary"

/** The line under the choice: what each mode does. */
internal fun downloadsCaption(downloads: String): String =
    if (downloads == "each") NotificationsCopy.eachBody else NotificationsCopy.summaryBody

/** The big-download switch exists only under the summary; one per download has no summary. */
internal fun bigOwnVisible(downloads: String): Boolean = downloads != "each"

/** The preview draws the extra big notice only under the summary, when the switch is on. */
internal fun bigOwnPreview(downloads: String, bigOwn: Boolean): Boolean = downloads != "each" && bigOwn

/** The Live Updates row exists only on Android 16 and newer. */
internal fun liveUpdatesVisible(sdkInt: Int): Boolean = sdkInt >= LIVE_UPDATES_API

/** Android 16 draws the summary as a segmented bar with no file lines under it. */
internal fun previewRowsShown(sdkInt: Int): Boolean = sdkInt < LIVE_UPDATES_API

/** On only when the permission answer says granted; denied, n/a and no answer are Off. */
internal fun liveUpdatesOn(liveUpdates: String?): Boolean = liveUpdates == "granted"

internal fun liveUpdatesValue(on: Boolean): String = if (on) NotificationsCopy.on else NotificationsCopy.off

/** The bar is the mean of the rows under it, so the two never disagree. An empty list is 0, never NaN. */
internal fun averagePercent(values: List<Int>): Int =
    if (values.isEmpty()) 0 else Math.round(values.sum().toDouble() / values.size).toInt()

/** The rows a summary lists: at most [max], then a "+N more" row (pct -1) when some are left. */
internal fun previewRows(files: List<PreviewRow>, shown: Boolean, max: Int = PREVIEW_MAX_ROWS): List<PreviewRow> =
    when {
        !shown -> emptyList()
        files.size > max -> files.take(max) + PreviewRow("+${files.size - max} more", -1)
        else -> files
    }

/** One row's line: "name · 41%", or just the name for the "+N more" row. */
internal fun previewRowText(row: PreviewRow): String = if (row.pct < 0) row.file else "${row.file} · ${row.pct}%"
