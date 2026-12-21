package com.maglev.engine.ui.screens.settings.notifications

/**
 * Every string Settings › Notifications shows, ported 1:1 from app/settings/notifications.tsx
 * and the shared copies it reads (constants/copy.ts: notificationsCopy and
 * notificationPreviewCopy). scripts/test-compose-notifications.js checks each one against the
 * TypeScript source.
 */

internal data class DownloadChoice(val value: String, val label: String)

/** One sample download the drawn preview lists (notificationPreviewCopy.files). */
internal data class PreviewFile(val file: String, val pct: Int, val text: String)

/** One line under a notice's bar: a file at a percentage, or the "+N more" line (pct -1). */
internal data class PreviewRow(val file: String, val pct: Int)

internal object NotificationsCopy {
    const val title = "Notifications"

    // constants/copy.ts notificationsCopy.
    const val downloadsTitle = "How downloads look in notifications"
    const val summaryTitle = "One summary"
    const val summaryBody = "One notification and one bar for everything."
    const val eachTitle = "One per download"
    const val eachBody = "Each with its own bar, Pause and Cancel. Up to 5."
    const val bigTitle = "Own notification for big downloads"
    const val bigBody = "Downloads over 1 GB get their own notification."

    // The page's own rows (app/settings/notifications.tsx).
    const val finishedTitle = "Finished-download alerts"
    const val finishedBody = "Choose sound and banners in Android settings."
    const val liveTitle = "Live progress in status bar"
    const val liveBody = "Shows download progress at the top of your screen."
    const val opensAndroidSettings = "Opens Android settings"
    const val on = "On"
    const val off = "Off"

    // constants/copy.ts notificationPreviewCopy.
    const val previewSummaryTitle = "4 on the way · 12.4 MB/s · about 4 min left"
    const val previewBigSummaryTitle = "2 on the way · 9.1 MB/s · about 3 min left"
    const val previewPauseAll = "Pause all"
    const val previewStopMaglev = "Stop Maglev"
    const val previewPause = "Pause"
    const val previewCancel = "Cancel"
    const val previewAppName = "Maglev"

    /** The sample files, in the RN order. */
    val previewFiles: List<PreviewFile> =
        listOf(
            PreviewFile("Holiday video.mp4", 72, "72% · 5.2 MB/s"),
            PreviewFile("Album.zip", 41, "41% · 3.9 MB/s"),
            PreviewFile("Linux.iso", 18, "18% · 3.3 MB/s"),
            PreviewFile("Podcast.mp3", 9, "9% · 1.2 MB/s"),
        )

    val downloadChoices: List<DownloadChoice> =
        listOf(
            DownloadChoice("summary", summaryTitle),
            DownloadChoice("each", eachTitle),
        )

    /** The rows of the summary preview, the same sample files. */
    val previewRows: List<PreviewRow> = previewFiles.map { PreviewRow(it.file, it.pct) }
}
