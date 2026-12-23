package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PageCallbacksTest {
    private val first = "https://player.example/watch?range=1"
    private val second = "https://player.example/watch?range=2"
    private val route = "https://player.example/chapter"

    @Test fun earlierPageCannotFinishFailOrCommitTheNewOne() {
        val pages = PageCallbacks()
        pages.begin(first)
        pages.begin(second)
        assertFalse(pages.owns(first))
        assertFalse(pages.owns(null))
        assertFalse(pages.history(first, second))
        assertFalse(pages.history(first, first))
        assertFalse(pages.owns(first))
        assertTrue(pages.owns("https://PLAYER.example:443/watch?range=2#part"))
        assertFalse(pages.owns("https://player.example/watch?range=2&bytes=7"))
    }

    @Test fun historyChangesDoNotStrandTheOriginalLoad() {
        val pages = PageCallbacks()
        pages.begin(second)
        pages.commit()
        assertTrue(pages.history(route, route))
        assertTrue(pages.owns(second))
        assertTrue(pages.owns(route))
        assertFalse(pages.history(first, route))
        pages.begin(first)
        assertFalse(pages.owns(route))
        assertFalse(pages.owns(second))
    }

    @Test fun stopRetiresTheDocumentAndReloadStartsAnotherTurn() {
        val pages = PageCallbacks()
        pages.begin(first)
        val previous = pages.generation
        pages.stop()
        assertFalse(pages.owns(first))
        assertFalse(pages.history(first, first))
        pages.begin(first)
        assertTrue(pages.owns(first))
        assertTrue(previous != pages.generation)
    }

    @Test fun stoppedCommittedPageCanNavigateWithoutRevivingLoadCallbacks() {
        val pages = PageCallbacks()
        pages.begin(first)
        pages.commit()
        pages.stop()
        assertTrue(pages.history(route, route))
        assertFalse(pages.owns(first))
        assertFalse(pages.owns(route))
        pages.begin(second)
        assertFalse(pages.history(route, route))
        assertTrue(pages.history(second, second))
    }

    @Test fun historyOnlyBackAndThenPushStateRemainVisible() {
        val pages = PageCallbacks()
        pages.begin(first)
        pages.commit()
        pages.begin(second)
        assertTrue(pages.history(second, second))
        assertTrue(pages.history(route, route))
        assertTrue(pages.owns(route))
    }

    @Test fun lateStartCannotCancelRewriteOrTakeOverEarlyHistory() {
        val pages = PageCallbacks()
        pages.begin(first)
        pages.begin(second)
        val rewrite = pages.generation
        assertFalse(pages.start(first))
        assertEquals(rewrite, pages.generation)
        assertTrue(pages.start(second))
        assertFalse(pages.history(first, first))
        assertTrue(pages.history(route, route))
        assertTrue(pages.owns(route))
        assertTrue(pages.owns(second))
        assertFalse(pages.owns(first))
    }

    @Test fun dispatchingAnApprovedReplacementTwiceRetainsTheOutgoingDocument() {
        val pages = PageCallbacks()
        pages.begin(first)
        pages.begin(second)
        pages.begin(second)
        assertFalse(pages.start(first))
        assertTrue(pages.start(second))
        assertFalse(pages.history(first, first))
        assertFalse(pages.owns(first))
    }

    @Test fun confirmedRedirectBackToOutgoingPageNeedsBothAddresses() {
        val pages = PageCallbacks()
        pages.begin(first)
        pages.begin(second)
        pages.begin(second)
        assertFalse(pages.start(first))
        assertFalse(pages.confirmRedirect(first, first, first))
        assertFalse(pages.confirmRedirect(first, second, second))
        assertFalse(pages.confirmRedirect(first, first, null))
        assertFalse(pages.owns(first))
        assertFalse(pages.matchesRedirect(first, second, second))
        assertTrue(pages.matchesRedirect(first, first, second))
        assertFalse(pages.owns(first))
        assertTrue(pages.confirmRedirect(first, first, second))
        assertTrue(pages.owns(first))
        pages.commit()
        assertFalse(pages.confirmRedirect(route, route, second))
    }

    @Test fun failureBeforeRedirectCommitsNeedsExplicitRequestEvidence() {
        val pages = PageCallbacks()
        pages.begin(first)
        pages.begin(second)
        assertTrue(pages.start(second))
        assertFalse(pages.matchesRedirect(route, second, second))
        assertFalse(pages.matchesRedirect(first, second, second, true))
        assertFalse(pages.matchesRedirect(route, second, first, true))
        assertTrue(pages.matchesRedirect(route, second, second, true))
        assertFalse(pages.owns(route))
        pages.commit()
        assertFalse(pages.matchesRedirect(route, second, second, true))
    }

    @Test fun redirectedDocumentCanFinishAfterItsRouteChanges() {
        val pages = PageCallbacks()
        pages.begin(second)
        assertTrue(pages.start(second))
        assertTrue(pages.history(first, first))
        assertTrue(pages.confirmRedirect(first, first, second))
        pages.commit()
        assertTrue(pages.history(route, route))
        assertTrue(pages.owns(first))
        assertTrue(pages.owns(route))
        assertFalse(pages.owns(second))
    }
}
