package com.maglev.engine.browser

import org.junit.Assert.*
import org.junit.Test

class HistoryModeTest {
    private val history = HistoryMode()
    private fun consumeFit(index: Int, url: String, desktop: Boolean): Boolean {
        val ticket = history.readyFit ?: return false
        return history.consumeFit(ticket, index, url, desktop)
    }

    private fun visit(index: Int, url: String, desktop: Boolean, method: String = "GET") {
        history.begin()
        history.request(url, method)
        assertNull(history.finish(index, url, desktop))
    }

    @Test fun themeRebuildPreservesEntriesButInvalidatesPendingActions() {
        visit(0, "A", false)
        visit(1, "receipt", false, "POST")
        visit(2, "C", true)
        history.begin(0)
        val stale = history.finish(0, "A", true)!!
        val saved = history.snapshot()
        history.clear()
        history.restore(saved)
        assertTrue(history.canReload(0, "A"))
        assertFalse(history.canReload(1, "receipt"))
        assertFalse(history.dispatch(stale, 0, "A", true))
        history.begin(0)
        assertNotNull(history.finish(0, "A", true))
    }

    @Test fun themeRebuildDoesNotAuthorizeAnInFlightPost() {
        visit(0, "A", false)
        history.begin()
        history.request("A", "POST")
        val saved = history.snapshot()
        history.clear()
        history.restore(saved)
        assertFalse(history.canReload(0, "A"))
    }

    @Test fun backAcrossModesRefreshesEachMobileEntryOnlyOnce() {
        visit(0, "A", false)
        visit(1, "B", false)
        visit(2, "C", true)
        for (index in listOf(1, 0)) {
            val url = listOf("A", "B")[index]
            history.begin(index)
            val action = history.finish(index, url, true)!!
            assertTrue(history.dispatch(action, index, url, true))
            assertFalse(history.dispatch(action, index, url, true))
            history.request(url, "GET")
            assertNull(history.finish(index, url, true))
            assertTrue(consumeFit(index, url, true))
            assertFalse(consumeFit(index, url, true))
        }
        history.begin(1)
        assertNull(history.finish(1, "B", true))
        assertFalse(consumeFit(1, "B", true))
    }

    @Test fun reusedAddressesAndStalePostsCannotRefreshAnotherEntry() {
        visit(0, "A", false)
        visit(1, "A", true)
        history.begin(0)
        val action = history.finish(0, "A", true)!!
        history.begin(1)
        assertFalse(history.dispatch(action, 0, "A", true))
        assertNull(history.finish(1, "A", true))
        history.begin(0)
        val changed = history.finish(0, "A", true)!!
        assertFalse(history.dispatch(changed, 0, "A", false))
    }

    @Test fun postsUnknownRequestsAndReplacementsAreNeverReplayed() {
        visit(0, "A", false, "POST")
        history.begin(0)
        assertNull(history.finish(0, "A", true))
        history.begin()
        assertNull(history.finish(1, "B", false))
        history.begin(1)
        assertNull(history.finish(1, "B", true))
        visit(2, "C", false)
        history.begin(2)
        assertNull(history.finish(2, "other", true))
        history.clear()
        history.begin(2)
        assertNull(history.finish(2, "C", true))
    }

    @Test fun cachedReceiptFitsOnceAfterBackWithoutAReplayAction() {
        visit(0, "start", false)
        visit(1, "receipt", false, "POST")
        visit(2, "end", false)
        visit(2, "end", true)
        history.begin(1)
        assertNull(history.finish(1, "receipt", true))
        assertFalse(history.canReload(1, "receipt"))
        assertTrue(consumeFit(1, "receipt", true))
        assertFalse(consumeFit(1, "receipt", true))

        history.begin(2)
        assertNull(history.finish(2, "end", true))
        history.begin(1)
        assertNull(history.finish(1, "receipt", true))
        assertNull(history.readyFit)
    }

    @Test fun settledReceiptToggleRecordsTheLayoutWithoutAllowingReplay() {
        visit(0, "receipt", false, "POST")
        history.recordSettledLayout(0, "receipt", true)
        assertFalse(history.canReload(0, "receipt"))
        visit(1, "end", true)

        history.begin(0)
        assertNull(history.finish(0, "receipt", true))
        assertFalse(history.canReload(0, "receipt"))
        assertNull(history.readyFit)
    }

    @Test fun savedReceiptPinchSurvivesBackEvenWhenTheLayoutChanges() {
        visit(0, "receipt", false, "POST")
        history.pinch(0, "receipt")
        visit(1, "end", true)

        history.begin(0)
        history.request("receipt", "GET")
        assertNull(history.finish(0, "receipt", true))
        assertFalse(history.canReload(0, "receipt"))
        assertNull(history.readyFit)
    }

    @Test fun settledReceiptToggleAndPinchSurviveLeavingAndReturning() {
        visit(0, "receipt", false, "POST")
        history.recordSettledLayout(0, "receipt", true)
        assertFalse(history.canReload(0, "receipt"))
        history.pinch(0, "receipt")
        visit(1, "end", true)

        history.begin(0)
        assertNull(history.finish(0, "receipt", true))
        assertFalse(history.canReload(0, "receipt"))
        assertNull(history.readyFit)
    }

    @Test fun settledToggleDoesNotRetagAConfirmedGetBeforeItReloads() {
        visit(0, "get", false)
        history.recordSettledLayout(0, "get", true)
        assertTrue(history.canReload(0, "get"))

        history.begin(0)
        assertNotNull(history.finish(0, "get", true))
    }

    @Test fun unobservedResponseCanFitButInterceptedHistoryGetCannotAuthorizeReplay() {
        history.begin()
        assertNull(history.finish(0, "receipt", false))
        visit(1, "end", true)
        history.begin(0)
        history.request("receipt", "GET")
        assertNull(history.finish(0, "receipt", true))
        assertFalse(history.canReload(0, "receipt"))
        assertTrue(consumeFit(0, "receipt", true))
        history.begin(0)
        assertNull(history.finish(0, "receipt", false))
        assertNull(history.readyFit)
    }

    @Test fun touchBeforeReceiptFinishPreservesUserZoom() {
        visit(0, "receipt", false, "POST")
        visit(1, "end", true)
        history.begin(0)
        history.touch()
        assertNull(history.finish(0, "receipt", true))
        assertNull(history.readyFit)
    }

    @Test fun staleReceiptFitCannotConsumeANewerFitAtTheSameIndexAndAddress() {
        visit(0, "receipt", false, "POST")
        history.begin(0)
        assertNull(history.finish(0, "receipt", true))
        val stale = history.readyFit!!
        visit(0, "receipt", false, "POST")
        history.begin(0)
        val staleRequest = history.owner
        assertNull(history.finish(0, "receipt", true))
        val current = history.readyFit!!
        history.request("receipt", "GET", staleRequest)
        assertFalse(history.consumeFit(stale, 0, "receipt", true))
        assertFalse(history.consumeFit(current, 1, "receipt", true))
        assertFalse(history.consumeFit(current, 0, "other", true))
        assertFalse(history.consumeFit(current, 0, "receipt", false))
        assertTrue(history.consumeFit(current, 0, "receipt", true))
    }

    @Test fun receiptFitIsRevokedByTouchModeChangeOrAnInterveningRequest() {
        for (cancel in listOf(history::touch, history::cancelFit, { history.request("receipt", "GET") })) {
            visit(0, "receipt", false, "POST")
            history.begin(0)
            assertNull(history.finish(0, "receipt", true))
            val ticket = history.readyFit!!
            assertTrue(history.canFit(ticket, 0, "receipt", true))
            cancel()
            assertFalse(history.consumeFit(ticket, 0, "receipt", true))
            assertNull(history.finish(0, "receipt", true))
            assertFalse(history.canReload(0, "receipt"))
            assertNull(history.readyFit)
        }
    }

    @Test fun userTouchCancelsFitAndNavigationCancelsReload() {
        visit(0, "A", false)
        history.begin(0)
        val first = history.finish(0, "A", true)!!
        history.begin()
        assertFalse(history.dispatch(first, 0, "A", true))
        history.begin(0)
        val next = history.finish(0, "A", true)!!
        assertTrue(history.dispatch(next, 0, "A", true))
        history.touch()
        history.request("A", "GET")
        assertNull(history.finish(0, "A", true))
        assertFalse(consumeFit(0, "A", true))
    }

    @Test fun duplicateFinishDoesNotEraseTheOriginalResponse() {
        visit(0, "A", false)
        assertNull(history.finish(0, "A", false))
        history.begin(0)
        assertNotNull(history.finish(0, "A", true))
    }

    @Test fun anotherResponseCannotInheritGetPermission() {
        visit(0, "A", false)
        history.begin(0)
        assertNull(history.finish(0, "other", true))
        history.begin(0)
        assertNull(history.finish(0, "A", true))
        visit(0, "A", false)
        history.begin(0)
        history.request("A", "POST")
        assertNull(history.finish(0, "A", true))
    }

    @Test fun manualReloadCannotInheritThePendingFit() {
        visit(0, "A", false)
        history.begin(0)
        val action = history.finish(0, "A", true)!!
        assertTrue(history.dispatch(action, 0, "A", true))
        visit(0, "A", true)
        assertFalse(consumeFit(0, "A", true))
    }

    @Test fun anInterceptedGetCanStillRestoreTheOldResponse() {
        visit(0, "A", false)
        history.begin(0)
        history.request("A", "GET")
        val action = history.finish(0, "A", true)!!
        history.request("A", "POST")
        assertFalse(history.dispatch(action, 0, "A", true))
    }

    @Test fun aDelayedGetCannotOverrideAPostForTheSameAddress() {
        visit(0, "A", false)
        val stale = history.owner
        history.begin(0)
        history.request("A", "POST")
        history.request("A", "GET", stale)
        assertNull(history.finish(0, "A", true))
        visit(0, "A", false)
        history.begin(0)
        history.request("A", "POST")
        history.request("A", "GET")
        assertNull(history.finish(0, "A", true))
    }
}
