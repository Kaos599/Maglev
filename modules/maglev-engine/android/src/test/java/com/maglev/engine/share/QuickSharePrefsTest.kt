package com.maglev.engine.share

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class QuickSharePrefsTest {
    @Test fun autoIsTheDefaultAndAnExplicitEightStaysEight() {
        assertEquals(0, QuickSharePrefs.DEFAULT_DOWNLOAD_PARTS)
        for (parts in 0..32) {
            assertEquals(parts, QuickSharePrefs.validDownloadParts(parts))
            assertEquals(parts, QuickSharePrefs.validDownloadParts(parts.toDouble()))
        }
    }

    @Test fun legacyChoicesAreCappedForNewLinksOnly() {
        for (parts in listOf(33, 64, 128, 256)) {
            assertEquals(32, QuickSharePrefs.validDownloadParts(parts))
            assertEquals(32, QuickSharePrefs.validDownloadParts(parts.toDouble()))
        }
    }

    @Test fun malformedPartsCannotReplaceAnExistingChoice() {
        for (bad in listOf(null, "8", -1, 257, 1.5, Double.NaN, Double.POSITIVE_INFINITY, Long.MAX_VALUE)) {
            assertNull(QuickSharePrefs.validDownloadParts(bad))
        }
    }
}
