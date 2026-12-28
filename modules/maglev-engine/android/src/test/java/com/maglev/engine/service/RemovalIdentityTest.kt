package com.maglev.engine.service

import org.junit.Assert.*
import org.junit.Test

class RemovalIdentityTest {
    @Test fun oldNoticeKeepsItsOwnIdentityWhenTheIdIsReused() {
        val key = "t:same-id"
        val old = RemovalIdentity.notice("cancel:$key", "old")!!
        val replacement = RemovalIdentity.notice("cancel:$key", "new")!!
        assertNotEquals(old, replacement)
        assertFalse(RemovalIdentity.matches(old.transferInstance, replacement.transferInstance))
        assertTrue(RemovalIdentity.matches(old.transferInstance, "old"))
        assertNull(RemovalIdentity.notice("cancel:$key", null))
        assertNull(RemovalIdentity.notice("cancel:$key", " "))
    }

    @Test fun missingAndChangedInstancesCannotMatch() {
        assertFalse(RemovalIdentity.matches(null, null))
        assertFalse(RemovalIdentity.matches("", ""))
        assertFalse(RemovalIdentity.matches("a", null))
        assertFalse(RemovalIdentity.matches("a", "b"))
        assertTrue(RemovalIdentity.matches("a", "a"))
    }

    @Test fun interruptedPublishingAndLegacyDestinationsAreUnconfirmed() {
        assertFalse(RemovalIdentity.linkCleanupConfirmed(true, false, null, null, true))
        assertFalse(RemovalIdentity.linkCleanupConfirmed(true, false, "content://old", null, false))
        assertFalse(RemovalIdentity.linkCleanupConfirmed(true, false, null, "/old", false))
        assertFalse(RemovalIdentity.linkCleanupConfirmed(true, true, null, null, false))
        assertTrue(RemovalIdentity.linkCleanupConfirmed(false, true, "content://kept", "/kept", true))
        assertTrue(RemovalIdentity.linkCleanupConfirmed(true, false, null, null, false))
    }
}
