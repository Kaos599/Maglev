package com.maglev.engine.browser

import org.junit.Assert.*
import org.junit.Test

class HistoryModeTest {
    private val history = HistoryMode()
    private fun visit(index: Int, url: String, desktop: Boolean, method: String = "GET") {
        history.begin()
        history.request(url, method)
        assertNull(history.finish(index, url, desktop))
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
            assertTrue(history.consumeFit(index, url, true))
            assertFalse(history.consumeFit(index, url, true))
        }
        history.begin(1)
        assertNull(history.finish(1, "B", true))
        assertFalse(history.consumeFit(1, "B", true))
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
        assertFalse(history.consumeFit(0, "A", true))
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
        assertFalse(history.consumeFit(0, "A", true))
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
