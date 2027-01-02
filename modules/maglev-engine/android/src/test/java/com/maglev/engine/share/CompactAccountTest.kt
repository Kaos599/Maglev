package com.maglev.engine.share

import com.maglev.engine.WithEnglishTexts
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CompactAccountTest : WithEnglishTexts() {
    @Test fun onlyMayNeedLoginWithAllThreeActionsUsesTheCompactCard() {
        assertTrue(QuickShareText.compactAccountActions("SITE_MAY_NEED_LOGIN", "SIGN_IN", "TRY_ACCOUNT", true))
        assertTrue(QuickShareText.compactAccountActions("SITE_MAY_NEED_LOGIN", "TRY_ACCOUNT", "SIGN_IN", true))
        assertFalse(QuickShareText.compactAccountActions("SITE_NEEDS_LOGIN", "SIGN_IN", "TRY_ACCOUNT", true))
        assertFalse(QuickShareText.compactAccountActions("SITE_MAY_NEED_LOGIN", "SIGN_IN", "TRY_ACCOUNT", false))
        assertFalse(QuickShareText.compactAccountActions("SITE_MAY_NEED_LOGIN", "OTHER_WAYS", "TRY_ACCOUNT", true))
        assertFalse(QuickShareText.compactAccountActions("SITE_MAY_NEED_LOGIN", "OPEN_OPTIONS", null, true))
    }
}
