package com.maglev.engine.share

import org.junit.Assert.assertEquals
import org.junit.Test

class QuickShareTextTest {
    @Test fun failedReadNamesTheSharedItem() {
        assertEquals("Couldn't read this song", QuickShareText.errorTitle("SITE_FAILED", song = true))
        assertEquals("Couldn't read this post", QuickShareText.errorTitle("SITE_FAILED", post = true))
        assertEquals("Couldn't read this video", QuickShareText.errorTitle("SITE_FAILED"))
    }

    @Test fun specificProblemsKeepTheirOwnTitles() {
        assertEquals("You're offline", QuickShareText.errorTitle("NETWORK", song = true))
        assertEquals("The site took too long", QuickShareText.errorTitle("READ_TIMEOUT", song = true))
        assertEquals("The site took too long", QuickShareText.errorTitle("READ_TIMEOUT"))
    }
}
