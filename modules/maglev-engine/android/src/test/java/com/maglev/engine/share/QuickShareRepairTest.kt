package com.maglev.engine.share

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class QuickShareRepairTest {
    @Test fun queueBeforeInspectionNeverTurnsIntoRestore() {
        val pending = QuickShareAdd.Info(null, null, null, null)
        val repair = pending.copy(infoHash = "saved", canRepair = true)
        // Before inspection and after its result arrives but before the card redraws.
        for (queued in listOf(false, true)) {
            assertFalse(pending.allowsTorrentAction(false, restore = false, queued = queued))
            assertFalse(repair.allowsTorrentAction(false, restore = false, queued = queued))
            assertFalse(repair.allowsTorrentAction(true, restore = false, queued = queued))
            assertTrue(pending.allowsTorrentAction(true, restore = false, queued = queued))
        }
        assertFalse(pending.allowsTorrentAction(true, restore = true, queued = false))
        assertFalse(repair.allowsTorrentAction(true, restore = true, queued = true))
        assertTrue(repair.allowsTorrentAction(true, restore = true, queued = false))
    }
}
