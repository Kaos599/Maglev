package com.maglev.engine.browser.passwords

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.InvalidKeyException
import java.security.KeyStoreException
import java.security.UnrecoverableKeyException

/** What getKey throws on Android 8 to 11, as their sources have it. */
class OldKeystoreTest {
    private fun failed(why: String) = UnrecoverableKeyException("Failed to obtain information about key").apply { initCause(KeyStoreException(why)) }

    @Test fun aKeyOfAnOldScreenLockIsLost() {
        assertTrue("Android 8 and 9", OldKeystore.lost(failed("Key blob corrupted")))
        assertTrue("Android 10 and 11", OldKeystore.lost(UnrecoverableKeyException("User changed or deleted their auth credentials")))
    }

    /** A key called lost is replaced and deleted at the next save, so anything that may pass must not count. */
    @Test fun aKeystoreThatFailsForAMomentLosesNothing() {
        for (why in listOf("System error", "User authentication required", "Keystore not initialized", "Permission denied", "-1000")) {
            assertFalse(why, OldKeystore.lost(failed(why)))
        }
        assertFalse(OldKeystore.lost(KeyStoreException("no key")))
        assertFalse(OldKeystore.lost(InvalidKeyException("Failed to obtained key characteristics", KeyStoreException("Key blob corrupted"))))
    }
}
