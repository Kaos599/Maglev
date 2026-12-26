package com.maglev.engine.videosites

import org.junit.Assert.assertEquals
import org.junit.Test

class ExtractorPrivacyTest {
    @Test fun lookupRequiresAContextAndACompletedPrivacyCheck() {
        assertEquals("unknown", extractorPrivacyStatus(false) { false })
        assertEquals("unknown", extractorPrivacyStatus(true) { throw IllegalStateException("synthetic") })
        assertEquals("private", extractorPrivacyStatus(true) { true })
        assertEquals("regular", extractorPrivacyStatus(true) { false })
    }
}
