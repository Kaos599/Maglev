package com.maglev.engine.ui.screens.settings.notifications

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The pure decisions of Settings › Notifications: the same fallbacks as MaglevSettingsStore,
 * the same rows and preview as app/settings/notifications.tsx and NotificationPreview.tsx.
 */
class NotificationsLogicTest {
    @Test
    fun `only a saved each is one per download`() {
        assertEquals("each", noticeMode("each"))
        assertEquals("summary", noticeMode("summary"))
        // An unknown or missing value reads as the summary, as the store normalizes it.
        assertEquals("summary", noticeMode("many"))
        assertEquals("summary", noticeMode(null))
        assertEquals("each", previewKind("each"))
        assertEquals("summary", previewKind("summary"))
    }

    @Test
    fun `the caption and the big switch follow the chosen mode`() {
        assertEquals(NotificationsCopy.eachBody, downloadsCaption("each"))
        assertEquals(NotificationsCopy.summaryBody, downloadsCaption("summary"))
        assertFalse(bigOwnVisible("each"))
        assertTrue(bigOwnVisible("summary"))
        // The preview shows the extra notice only under the summary, when the switch is on.
        assertFalse(bigOwnPreview("each", bigOwn = true))
        assertFalse(bigOwnPreview("summary", bigOwn = false))
        assertTrue(bigOwnPreview("summary", bigOwn = true))
    }

    @Test
    fun `live updates exist from Android 16`() {
        assertFalse(liveUpdatesVisible(35))
        assertTrue(liveUpdatesVisible(36))
        assertTrue(liveUpdatesVisible(37))
        // Android 16 has no file lines under the summary bar.
        assertTrue(previewRowsShown(35))
        assertFalse(previewRowsShown(36))
    }

    @Test
    fun `live updates are On only when granted`() {
        assertTrue(liveUpdatesOn("granted"))
        assertFalse(liveUpdatesOn("denied"))
        assertFalse(liveUpdatesOn("n/a"))
        assertFalse(liveUpdatesOn(null))
        assertEquals(NotificationsCopy.on, liveUpdatesValue(true))
        assertEquals(NotificationsCopy.off, liveUpdatesValue(false))
    }

    @Test
    fun `the bar is the mean of its rows`() {
        // The four sample files: (72 + 41 + 18 + 9) / 4 = 35.
        assertEquals(35, averagePercent(NotificationsCopy.previewRows.map { it.pct }))
        // The big summary covers the first two: 56.5 rounds up like Math.round in JS.
        assertEquals(57, averagePercent(listOf(72, 41)))
        // Never NaN.
        assertEquals(0, averagePercent(emptyList()))
    }

    @Test
    fun `a summary lists three files then more`() {
        val rows = previewRows(NotificationsCopy.previewRows, shown = true)
        assertEquals(4, rows.size)
        assertEquals(PreviewRow("Holiday video.mp4", 72), rows[0])
        assertEquals(PreviewRow("+1 more", -1), rows[3])
        // Two files need no more row.
        assertEquals(2, previewRows(NotificationsCopy.previewRows.take(2), shown = true).size)
        // Android 16 shows no lines.
        assertTrue(previewRows(NotificationsCopy.previewRows, shown = false).isEmpty())
    }

    @Test
    fun `a row reads name and percent, or just the name`() {
        assertEquals("Album.zip · 41%", previewRowText(PreviewRow("Album.zip", 41)))
        assertEquals("+2 more", previewRowText(PreviewRow("+2 more", -1)))
    }
}
