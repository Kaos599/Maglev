package com.maglev.engine

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Locale

class EngineTextsTest : WithEnglishTexts() {
    @Test fun usesTheSameDefaultAsAndroid() {
        assertEquals("Download with Maglev", text(R.string.maglev_process_text))
        assertEquals(Locale.US, textLocale())
    }
}
