package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The callback orders are Chromium's: specs/browser-http-auth/README.md names the source. */
class HttpAuthTurnTest {
    private val other = "https://news.example/"
    private val books = "https://files.example/books"

    /** A tab that acts the way MaglevBrowserView does: it loads a retry at once and prompts when the turn says so. */
    private class Tab(var main: String) {
        val turn = HttpAuthTurn()
        var loads = 0
        val saves = mutableListOf<Boolean>()

        fun open(url: String) {
            turn.dropped()
            main = url
            loads++
            turn.requested()
        }
        fun asks(resend: Boolean = true) =
            turn.ask(main, if (resend) HttpAuthTurn.Retry(main, typed = true, userMade = true) else null)
        fun again(retry: HttpAuthTurn.Retry?) {
            if (retry != null) open(retry.url)
        }
        fun history(url: String = main, loaded: Boolean = true) = again(turn.committed(url, main, loaded))
        /** What WebView posts when a new page commits. */
        fun commits(url: String = main) {
            turn.started(url)
            history(url)
        }
        fun finished(url: String = main) = again(turn.finished(url, main))
        fun shown(url: String = main) = turn.shown(url, main, loaded = true)
        fun submit() = turn.submit(main) { saves += it }
    }

    private fun tabOn(url: String) = Tab(url).apply {
        open(url)
        history()
        finished()
        loads = 0
    }

    @Test fun anEmpty401FromAnotherSiteIsAskedAgain() {
        val tab = tabOn(other)
        tab.open(books)
        assertFalse(tab.asks())
        assertTrue(tab.turn.answered401(books))
        // No body: the finish comes before the history callback.
        tab.finished()
        assertEquals(1, tab.loads)
        tab.history()
        assertEquals(2, tab.loads)
        assertTrue(tab.asks())
    }

    @Test fun a401PageThatShowsLateDoesNotRefuseTheSecondAsk() {
        val tab = tabOn(other)
        tab.open(books)
        assertFalse(tab.asks())
        tab.turn.answered401(books)
        tab.history()
        assertEquals("the 401 page is still loading", 1, tab.loads)
        tab.finished()
        assertEquals(2, tab.loads)
        assertFalse("this is the 401 page", tab.shown())
        assertTrue(tab.asks())
    }

    @Test fun theOldSiteShowingLateDoesNotPutItBack() {
        val tab = tabOn(other)
        tab.open(books)
        assertFalse(tab.asks())
        tab.turn.answered401(books)
        tab.history()
        tab.shown(other)
        tab.finished()
        assertEquals(2, tab.loads)
        assertTrue(tab.asks())
    }

    @Test fun a401PageThatShowsLateSavesNothing() {
        val tab = tabOn(other)
        tab.open(books)
        tab.asks()
        tab.turn.answered401(books)
        tab.history()
        tab.finished()
        assertTrue(tab.asks())
        tab.submit()
        tab.shown()
        assertEquals(emptyList<Boolean>(), tab.saves)
        tab.history()
        assertTrue(tab.shown())
        assertEquals(listOf(true), tab.saves)
    }

    @Test fun theAddressIsLoadedAgainOnlyOnce() {
        val tab = tabOn(other)
        tab.open(books)
        tab.asks()
        tab.turn.answered401(books)
        tab.history()
        tab.finished()
        assertTrue(tab.asks())
        // Cancelled by the person: the site answers 401 once more and that page stays.
        assertFalse(tab.turn.answered401(books))
        tab.history()
        tab.finished()
        assertEquals(2, tab.loads)
    }

    @Test fun aLoadThatWasStoppedLeavesTheOtherSiteAndIsNotLoadedAgain() {
        val tab = tabOn(other)
        tab.open(books)
        tab.asks()
        tab.turn.answered401(books)
        // The page itself stopped it: WebView sends the finish and no history callback.
        tab.finished()
        tab.history("https://news.example/next")
        assertEquals(1, tab.loads)
    }

    @Test fun leavingDropsTheRetry() {
        val tab = tabOn(other)
        tab.open(books)
        tab.asks()
        tab.turn.answered401(books)
        tab.turn.dropped()
        tab.finished()
        tab.history()
        assertEquals(1, tab.loads)
    }

    @Test fun aRetryNeedsThe401() {
        val tab = tabOn(other)
        tab.open(books)
        tab.asks()
        tab.history()
        tab.finished()
        assertEquals(1, tab.loads)
    }

    @Test fun aFormIsNotSentTwice() {
        val tab = tabOn(other)
        tab.open(books)
        assertFalse(tab.asks(resend = false))
        assertFalse(tab.turn.answered401(books))
        tab.history()
        tab.finished()
        assertEquals(1, tab.loads)
    }

    @Test fun aSiteThatIsOpenIsAskedAtOnceButNotAfterItsPageCommitted() {
        val tab = tabOn(books)
        assertFalse("a request of the page itself", tab.asks())
        tab.open("https://files.example/photos")
        assertTrue(tab.asks())
        tab.history()
        assertFalse(tab.asks())
        assertNull(tab.turn.finished(tab.main, tab.main))
    }

    @Test fun aFailedLoadEndsTheNavigation() {
        val tab = tabOn(books)
        tab.open(books)
        tab.turn.ended("$books#part", books)
        assertFalse(tab.asks())
    }

    @Test fun aRedirectOnTheSameOriginCarriesTheSave() {
        val tab = tabOn(books)
        tab.open(books)
        assertTrue(tab.asks())
        tab.submit()
        assertFalse(tab.turn.carry("https://files.example:8443/books/"))
        assertTrue(tab.turn.carry("$books/"))
        tab.main = "$books/"
        tab.history()
        tab.shown()
        assertEquals(listOf(true), tab.saves)
    }

    @Test fun aRejectedSignInReportsOnceAndSavesNothing() {
        val tab = tabOn(books)
        tab.open(books)
        tab.asks()
        tab.submit()
        tab.turn.settle("https://files.example/other", true, tab.main)
        assertEquals(emptyList<Boolean>(), tab.saves)
        tab.turn.settle(books, false, tab.main)
        tab.history()
        tab.shown()
        assertEquals(listOf(false), tab.saves)
    }

    private fun tabThatSentAnAnswer() = tabOn(books).apply {
        open(books)
        assertTrue(asks())
        submit()
    }

    @Test fun aPageThatJumpsBeforeItIsDrawnKeepsTheSave() {
        val tab = tabThatSentAnAnswer()
        tab.commits()
        assertEquals(listOf(true), tab.saves)
        tab.turn.jumped()()
        assertEquals("reported once", listOf(true), tab.saves)
    }

    @Test fun aJumpThatOvertakesTheCommitKeepsTheSave() {
        val tab = tabThatSentAnAnswer()
        val giveUp = tab.turn.jumped()
        tab.main = "https://files.example/ui/"
        tab.turn.requested()
        tab.commits(books)
        giveUp()
        assertEquals(listOf(true), tab.saves)
    }

    @Test fun aJumpBeforeTheSiteAnsweredSavesNothing() {
        val tab = tabThatSentAnAnswer()
        tab.turn.jumped()()
        assertEquals(listOf(false), tab.saves)
        tab.commits()
        assertEquals(listOf(false), tab.saves)
    }

    @Test fun anOldJumpDoesNotGiveUpALaterAnswer() {
        val tab = tabThatSentAnAnswer()
        val giveUp = tab.turn.jumped()
        tab.turn.settle(null, false, tab.main)
        tab.submit()
        giveUp()
        assertEquals(listOf(false), tab.saves)
        tab.commits()
        assertEquals(listOf(false, true), tab.saves)
    }

    @Test fun aPageThatChangesItsOwnHistoryIsNotTheSitesYes() {
        val tab = tabOn(books)
        tab.open(books)
        tab.turn.started(books)
        tab.asks()
        tab.submit()
        // history.replaceState with its own address: a history callback and no page start.
        tab.history()
        assertEquals(emptyList<Boolean>(), tab.saves)
        tab.turn.started("https://files.example/other")
        tab.history()
        assertEquals(emptyList<Boolean>(), tab.saves)
        tab.turn.settle(books, false, tab.main)
        assertEquals(listOf(false), tab.saves)
    }

    @Test fun anErrorPageThatCommitsSavesNothing() {
        val tab = tabThatSentAnAnswer()
        tab.turn.started(books)
        tab.history(loaded = false)
        assertEquals(listOf(false), tab.saves)
    }

    @Test fun aRedirectWaitsForTheCommitOfItsTarget() {
        val tab = tabThatSentAnAnswer()
        assertTrue(tab.turn.carry("$books/"))
        tab.main = "$books/"
        tab.commits(books)
        assertEquals(emptyList<Boolean>(), tab.saves)
        tab.commits()
        assertEquals(listOf(true), tab.saves)
    }

    @Test fun aJumpThatRedirectsDoesNotTakeAnUncheckedAnswerAlong() {
        val tab = tabThatSentAnAnswer()
        val giveUp = tab.turn.jumped()
        tab.main = "https://files.example/public"
        // The redirect is a direct call, so it can come before the posted give-up.
        assertFalse(tab.turn.carry("https://files.example/public/"))
        tab.main = "https://files.example/public/"
        tab.commits()
        giveUp()
        assertEquals(listOf(false), tab.saves)
    }

    @Test fun aRejectedAnswerWithAJumpIsReportedOnce() {
        val tab = tabThatSentAnAnswer()
        val giveUp = tab.turn.jumped()
        tab.turn.settle(books, false, tab.main)
        tab.commits(books)
        giveUp()
        assertEquals(listOf(false), tab.saves)
    }

    @Test fun aNewWebViewHasNoPage() {
        val tab = tabOn(other)
        tab.turn.newView()
        tab.open(books)
        assertTrue(tab.asks())
    }
}
