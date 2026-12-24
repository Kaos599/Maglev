package com.maglev.engine.debrid

import org.junit.Assert.*
import org.junit.Test

class AccountEpochTest {
    @Test fun staleRefreshAndPollCannotWriteAfterReplacementOrDisconnect() {
        val epoch = AccountEpoch()
        val old = epoch.read()
        var cached = "A"
        epoch.replace { cached = "B" }
        var bad = false
        epoch.accept(old) { cached = "A"; bad = true }
        assertEquals("B", cached)
        assertFalse(bad)
        val current = epoch.read()
        epoch.accept(current) { cached = "updated" }
        assertEquals("updated", cached)
        epoch.replace { cached = "" }
        epoch.accept(current) { cached = "restored" }
        assertEquals("", cached)
    }
}
