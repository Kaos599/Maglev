package com.maglev.engine.browser.filters

import com.maglev.engine.browser.filters.ListChange.Copy
import com.maglev.engine.browser.filters.ListChange.Verdict
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The numbers are uBlock Origin's quick fixes: 543 rules, never under 274 and never cut by half in a year of its history. */
class ListChangeTest {
    private val apk = Copy(543, fromApk = true, ageDays = 0)
    private val downloaded = Copy(543, fromApk = false, ageDays = 0)

    private fun held(v: Verdict) = v != Verdict.FITS && v != Verdict.REFUSED

    @Test fun aQuickFixListCutToHalfOrLessIsHeld() {
        for (old in listOf(apk, downloaded)) {
            assertTrue(held(ListChange.judge(true, 50, 0, 493, old)))
            assertTrue(held(ListChange.judge(true, 271, 0, 272, old)))
        }
        // Exactly half is half or more gone.
        assertTrue(held(ListChange.judge(true, 270, 0, 270, Copy(540, fromApk = true, ageDays = 0))))
        assertTrue(held(ListChange.judge(true, 270, 0, 270, Copy(540, fromApk = false, ageDays = 200))))
    }

    @Test fun aFirstQuickFixUpdateThatDropsOverAQuarterIsHeld() {
        // On an older build the whole list may no longer be close to the APK's copy, so a cut one taken here would then
        // keep it out for three days.
        assertTrue(held(ListChange.judge(true, 300, 0, 243, apk)))
        assertTrue(held(ListChange.judge(true, 407, 0, 136, apk)))
        assertEquals(Verdict.FITS, ListChange.judge(true, 408, 0, 135, apk))
        // Another list's first update is refused only under half.
        assertEquals(Verdict.FITS, ListChange.judge(false, 30_000, 0, 22_000, Copy(52_000, fromApk = true, ageDays = 0)))
    }

    @Test fun theFirstUpdateOfTheApksCopyTakesWhatTheListBecame() {
        assertEquals(Verdict.FITS, ListChange.judge(true, 520, 200, 223, apk))
        assertEquals(Verdict.FITS, ListChange.judge(false, 60_000, 9_000, 1_000, Copy(52_000, fromApk = true, ageDays = 0)))
    }

    @Test fun ordinaryQuickFixesPassAndARewriteIsHeld() {
        assertEquals(Verdict.FITS, ListChange.judge(true, 545, 21, 19, downloaded))
        assertTrue(held(ListChange.judge(true, 543, 21, 20, downloaded)))
        assertTrue(held(ListChange.judge(true, 543, 4_000, 4_000, downloaded)))
    }

    @Test fun anotherListIsRefusedUnderHalfAndHeldOverTheCap() {
        val old = Copy(50_000, fromApk = false, ageDays = 0)
        assertEquals(Verdict.REFUSED, ListChange.judge(false, 24_999, 0, 25_001, old))
        assertEquals(Verdict.REFUSED, ListChange.judge(false, 24_999, 0, 25_001, Copy(50_000, fromApk = true, ageDays = 0)))
        assertEquals(Verdict.FITS, ListChange.judge(false, 50_000, 1_250, 1_250, old))
        assertTrue(held(ListChange.judge(false, 50_001, 1_251, 1_250, old)))
        // No allowance by count: a small list that isn't on the fast tier has only the cap.
        assertTrue(held(ListChange.judge(false, 512, 26, 14, Copy(500, fromApk = false, ageDays = 0))))
    }

    @Test fun theCapGrowsAPointADay() {
        assertTrue(held(ListChange.judge(false, 1_000, 100, 0, Copy(1_000, fromApk = false, ageDays = 4))))
        assertEquals(Verdict.FITS, ListChange.judge(false, 1_000, 100, 0, Copy(1_000, fromApk = false, ageDays = 5)))
    }

    @Test fun aFallbackCopyNeverReplacesOneThatWentLiveSinceItWasMade() {
        val hour = 60 * 60 * 1000L
        val now = 1_000 * hour
        assertFalse(ListChange.fallbackFits(now, now - 8 * hour))
        assertFalse(ListChange.fallbackFits(now, now - 48 * hour + 1))
        assertTrue(ListChange.fallbackFits(now, now - 48 * hour))
        // The next fallback copy is newer than the last one, whose time was set back by as much.
        assertTrue(ListChange.fallbackFits(now, now - ListChange.FALLBACK_AGE_MS))
        // Nothing on the phone, or a time from a clock that was wrong, says nothing.
        assertTrue(ListChange.fallbackFits(now, null))
        assertTrue(ListChange.fallbackFits(now, now + hour))
    }

    @Test fun aFirstCopyHasNothingToCompareWith() {
        assertEquals(Verdict.FITS, ListChange.judge(true, 300, 300, 0, null))
    }

    @Test fun aQuickFixListIsWholeAgainOnlyWhenItIsCloseToTheApksCopy() {
        // 408 of 543 rules is over three quarters, so the first update after an install takes it; the whole list then
        // looks like a big change, and must not wait three days.
        assertEquals(Verdict.FITS, ListChange.judge(true, 408, 0, 135, apk))
        assertTrue(held(ListChange.judge(true, 543, 135, 0, Copy(408, fromApk = false, ageDays = 0))))
        assertTrue(ListChange.wholeAgain(rules = 543, added = 0, removed = 0, apkRules = 543))
        assertTrue(ListChange.wholeAgain(rules = 551, added = 20, removed = 12, apkRules = 543))
        // As long as the APK's copy, but other rules.
        assertFalse(ListChange.wholeAgain(rules = 543, added = 200, removed = 200, apkRules = 543))
        assertFalse(ListChange.wholeAgain(rules = 200, added = 0, removed = 343, apkRules = 543))
    }

    @Test fun aHeldChangeIsTakenAfterThreeDaysOfTheSameKind() {
        val day = 24 * 60 * 60 * 1000L
        val first = ListChange.hold(null, Verdict.SHRUNK, 10 * day)
        assertFalse(ListChange.waitedOut(first, 10 * day))
        val later = ListChange.hold(first, Verdict.SHRUNK, 12 * day)
        assertFalse(ListChange.waitedOut(later, 13 * day - 1))
        assertTrue(ListChange.waitedOut(later, 13 * day))
    }

    @Test fun twoAnswersFarApartAreNotThreeDaysInARow() {
        val day = 24 * 60 * 60 * 1000L
        val first = ListChange.hold(null, Verdict.SHRUNK, 10 * day)
        val nextWeek = ListChange.hold(first, Verdict.SHRUNK, 17 * day)
        assertFalse(ListChange.waitedOut(nextWeek, 17 * day))
        // Asked about once a day: a day missed is no break.
        val daily = listOf(11L, 13L).fold(first) { h, d -> ListChange.hold(h, Verdict.SHRUNK, d * day) }
        assertTrue(ListChange.waitedOut(daily, 13 * day))
        val gap = ListChange.hold(first, Verdict.SHRUNK, 12 * day + 1)
        assertFalse(ListChange.waitedOut(gap, 14 * day))
    }

    @Test fun aWaitThatBeganWhileTheClockWasAheadStartsOver() {
        val day = 24 * 60 * 60 * 1000L
        val ahead = ListChange.hold(null, Verdict.OVER_CAP, 4_000 * day)
        val now = ListChange.hold(ahead, Verdict.OVER_CAP, 10 * day)
        val later = ListChange.hold(ListChange.hold(now, Verdict.OVER_CAP, 12 * day), Verdict.OVER_CAP, 13 * day)
        assertTrue(ListChange.waitedOut(later, 13 * day))
    }

    @Test fun aListCutShortDoesNotInheritTheWaitOfAnotherChange() {
        val day = 24 * 60 * 60 * 1000L
        val rewrite = ListChange.hold(null, Verdict.OVER_CAP, 10 * day)
        val cut = ListChange.hold(rewrite, Verdict.SHRUNK, 13 * day)
        assertFalse(ListChange.waitedOut(cut, 13 * day))
        assertTrue(ListChange.waitedOut(cut, 16 * day))
    }

    @Test fun theQuickFixesFloorIsCloseToWhatTheListHolds() {
        assertTrue(FilterCatalog.builtIn("ubo-quick-fixes")!!.floor >= 200)
        assertFalse(FilterCatalog.builtIn("ubo-quick-fixes")!!.floor > 274)
    }
}
