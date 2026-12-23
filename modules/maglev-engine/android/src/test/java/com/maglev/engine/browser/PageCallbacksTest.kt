package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PageCallbacksTest {
    private val first = "https://player.example/watch?range=1"
    private val second = "https://player.example/watch?range=2"
    private val route = "https://player.example/chapter"

    @Test fun oneReloadBelongsOnlyToTheRefusedVisit() {
        val pages = PageCallbacks()
        pages.begin(first)
        assertFalse(pages.canReopen(first, first))
        pages.refused(first)
        assertTrue(pages.canReopen(first, "$first#part"))
        assertFalse(pages.canReopen(first, second))
        assertFalse(pages.canReopen(second, first))
        pages.begin(first)
        assertFalse(pages.canReopen(first, first))

        val requests = MainRequests()
        requests.expect(first)
        requests.allowReload("$first#part")
        val approved = requests.current
        assertTrue(requests.consumeReload(approved, first))
        assertFalse(requests.consumeReload(approved, first))
        requests.expect(first)
        requests.allowReload(first)
        assertFalse(requests.consumeReload(requests.current, second))
        assertTrue(requests.consumeReload(requests.current, first))
        requests.expect(first)
        requests.allowReload(first)
        requests.expect(first)
        assertFalse(requests.consumeReload(requests.current, first))
        requests.expect(null)
        assertFalse(requests.consumeReload(null, first))
    }

    @Test fun outgoingProgressDoesNotClearTheRefusal() {
        val pages = PageCallbacks()
        pages.begin(first)
        pages.start(first)
        pages.commit()
        pages.begin(second)
        pages.start(second)
        pages.refused(second)
        assertFalse(pages.canReportPage(first))
        assertTrue(pages.canReportPage(second))
        pages.begin(route)
        assertTrue(pages.canReportPage(route))
    }

    @Test fun unrelatedDeferredPostCannotReplaceTheMatchingForm() {
        val pages = PageCallbacks()
        pages.begin(route)
        pages.start(route)
        pages.commit()
        var published = 0
        assertTrue(pages.deferForm(pages.captureFilter(second), second) { published++ })
        assertTrue(pages.deferForm(pages.captureFilter(first), first) { published += 10 })
        pages.start(second)
        assertEquals(1, published)
    }

    @Test fun anotherAddressCannotSilenceTheCurrentRefusal() {
        val pages = PageCallbacks()
        pages.begin(second)
        val current = pages.captureFilter(second)
        pages.captureFilter(first)
        assertTrue(pages.acceptsRefusal(current, second, second, second, false))
    }

    @Test fun onlyTheLatestFormCanPublishOnItsMatchingStart() {
        val pages = PageCallbacks()
        pages.begin(first)
        pages.start(first)
        pages.commit()
        val earlier = pages.captureFilter(second)
        var published = 0
        assertTrue(pages.deferForm(earlier, second) { published += 10 })
        val later = pages.captureFilter(second)
        assertFalse(pages.deferForm(earlier, second) { published += 100 })
        assertTrue(pages.deferForm(later, second) { published++ })
        assertEquals(0, published)
        pages.start(second)
        assertEquals(1, published)
        assertFalse(pages.acceptsRefusal(earlier, second, second, second, false, form = true))
        pages.commit()
        val stale = pages.captureFilter(first)
        assertTrue(pages.deferForm(stale, first) { published += 1000 })
        pages.begin(route)
        pages.start(route)
        assertEquals(1, published)
    }

    @Test fun anImplicitFormStartMayKeepItsOwnFilterFailureOnly() {
        val pages = PageCallbacks()
        pages.begin(first)
        pages.start(first)
        pages.commit()
        val visit = pages.captureFilter(second)
        assertFalse(pages.acceptsRefusal(visit, second, first, first, false, form = true))
        assertTrue(pages.start(second))
        assertTrue(pages.acceptsRefusal(visit, second, second, second, false, form = true))
        assertFalse(pages.acceptsRefusal(visit, second, second, second, false))
        pages.begin(second)
        assertFalse(pages.acceptsRefusal(visit, second, second, second, false, form = true))
    }

    @Test fun backToArchiveSourceRetiresTheRefusalEvenAfterTheTicketIsCleared() {
        val pages = PageCallbacks()
        pages.begin(second)
        pages.armArchive(first, 3)
        val visit = pages.captureFilter(second)
        assertTrue(pages.acceptsRefusal(visit, second, first, first, false, index = 3))
        assertFalse(pages.acceptsRefusal(visit, second, first, first, false, index = 2))
        assertFalse(pages.acceptsRefusal(visit, second, first, first, false, index = 3))
        pages.begin(second)
        assertTrue(pages.acceptsRefusal(pages.captureFilter(second), second, first, first, false, index = 2))
    }

    @Test fun delayedFilterRefusalCannotCoverAnotherVisit() {
        val pages = PageCallbacks()
        pages.begin(first)
        val visit = pages.captureFilter(first)
        assertTrue(pages.acceptsRefusal(visit, first, null, null, false))
        assertFalse(pages.acceptsRefusal(visit, second, first, first, false))
        pages.begin(second)
        assertFalse(pages.acceptsRefusal(visit, first, second, second, false))
        pages.begin(first)
        assertFalse(pages.acceptsRefusal(visit, first, first, first, false))
        val reload = pages.captureFilter(first)
        assertTrue(pages.acceptsRefusal(reload, first, first, first, false))
        assertTrue(pages.acceptsRefusal(reload, route, route, first, true))
        pages.stop()
        assertFalse(pages.acceptsRefusal(reload, first, first, first, false))
    }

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
