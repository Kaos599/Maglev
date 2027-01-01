package com.maglev.engine.share

import com.maglev.engine.WithEnglishTexts
import org.junit.Assert.assertEquals
import org.junit.Test

class QuickShareTextTest : WithEnglishTexts() {
    @Test fun separateTracksHaveOneTotal() {
        assertEquals("1080p video · 22.5 MB total", QuickShareText.youllGet("1080p video", "22.5 MB", joined = true))
        assertEquals("720p video · ~10.8 MB total", QuickShareText.youllGet("720p video", "~10.8 MB", joined = true))
        assertEquals("720p video · total size unknown", QuickShareText.youllGet("720p video", null, joined = true))
        assertEquals("You'll get 720p video · 9.5 MB", QuickShareText.youllGet("720p video", "9.5 MB"))
    }

    @Test fun failedReadNamesTheSharedItem() {
        assertEquals("Couldn't read this song", QuickShareText.errorTitle("SITE_FAILED", song = true))
        assertEquals("Couldn't read this post", QuickShareText.errorTitle("SITE_FAILED", post = true))
        assertEquals("Couldn't read this video", QuickShareText.errorTitle("SITE_FAILED"))
        assertEquals("Couldn't read this link", QuickShareText.errorTitle("SITE_FAILED", page = true))
    }

    @Test fun aListSaysHowManyEntriesCameWithoutALink() {
        assertEquals("1 song left out. The site gave no link to it.", QuickShareText.noLinkLine(1, songs = true))
        assertEquals("3 videos left out. The site gave no links to them.", QuickShareText.noLinkLine(3))
    }

    @Test fun specificProblemsKeepTheirOwnTitles() {
        assertEquals("You're offline", QuickShareText.errorTitle("NETWORK", song = true))
        assertEquals("The site took too long", QuickShareText.errorTitle("READ_TIMEOUT", song = true))
        assertEquals("The site took too long", QuickShareText.errorTitle("READ_TIMEOUT"))
    }

    @Test fun aShareLinkWithNoFileKeepsTheEnginesWordsInEnglish() {
        assertEquals("This is a Google Sheets file, not a download.",
            QuickShareText.shareBody("SHARE_NOT_A_FILE", "This is a Google Sheets file, not a download."))
        assertEquals(QuickShareText.COULD_NOT_CHECK, QuickShareText.shareBody("SHARE_GONE", ""))
        assertEquals(QuickShareText.COULD_NOT_CHECK, QuickShareText.shareBody("SHARE_GONE", null))
    }

    @Test fun theAccessCardHasItsOwnButtonWithTheSameEnglish() {
        assertEquals(QuickShareText.TRY_AGAIN, QuickShareText.ACCESS_TRY_AGAIN)
    }
}
