package com.maglev.engine

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Locale

class EngineTextsTest : WithEnglishTexts() {
    @Test fun usesTheSameDefaultAsAndroid() {
        assertEquals("Download with Maglev", text(R.string.maglev_process_text))
        assertEquals(Locale.US, textLocale())
    }

    @Test fun picksTheWritingSystemAPhoneReads() {
        for (tag in listOf("zh", "zh-CN", "zh-SG", "zh-Hans-TW", "zh_Hans_CN")) assertEquals(tag, "zh-Hans", AppLanguage.pick(tag))
        for (tag in listOf("zh-TW", "zh-HK", "zh-MO", "zh-Hant-CN", "zh-Hant-HK")) assertEquals(tag, "zh-Hant", AppLanguage.pick(tag))
        assertEquals("es", AppLanguage.pick("es-MX-u-ca-gregory"))
        for (tag in listOf("fr-FR", "", null)) assertEquals("en", AppLanguage.pick(tag))
    }

    @Test fun keepsAChoiceFromBeforeAndroid13UntilTheFirstAgreement() {
        assertEquals("es", AppLanguage.choice("system", null, "es"))
        assertEquals("ja", AppLanguage.choice("ja", null, "es"))
        assertEquals("system", AppLanguage.choice("system", "system", "es"))
        assertEquals("es", AppLanguage.choice(null, "es", null))
        assertEquals(null, AppLanguage.choice("system", null, null))
    }

    @Test fun followsThePhoneOnlyWithoutAChoice() {
        val approved = listOf("en", "es")
        val preview = approved + "ja"
        assertEquals("ja", AppLanguage.resolve("ja", "es-ES", approved, preview))
        assertEquals("en", AppLanguage.resolve("system", "ja-JP", approved, preview))
        assertEquals("es", AppLanguage.resolve("ja", "es-ES", approved, approved))
        for (choice in listOf("system", null, "fr")) assertEquals("es", AppLanguage.resolve(choice, "es-ES", approved, preview))
    }
}
