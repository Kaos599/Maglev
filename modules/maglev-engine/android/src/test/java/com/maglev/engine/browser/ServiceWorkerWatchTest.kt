package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ServiceWorkerWatchTest {
    private fun watchProfile(
        watch: ServiceWorkerWatch,
        profileName: String?,
        attach: (String) -> Unit,
    ): Boolean {
        var name = ServiceWorkerWatch.DEFAULT_PROFILE
        var added = false
        return try {
            name = watch.profileKey(profileName)
            if (!watch.add(name)) return false
            added = true
            attach(name)
            true
        } catch (_: Throwable) {
            if (added) watch.remove(name)
            false
        }
    }

    @Test fun registersPrivateProfileAfterSwitchFromDefault() {
        val watch = ServiceWorkerWatch()
        val attached = mutableListOf<String>()

        // Initial configureWebView runs while privateMode is false (Default profile).
        assertTrue(watchProfile(watch, null) { attached.add(it) })
        assertEquals(listOf("Default"), attached)
        assertTrue(watch.isWatched("Default"))

        // setPrivateMode(true) switches the fresh WebView to a private profile and registers it.
        var activeProfile = "Default"
        val privateName = "private-123-abcd1234-1"
        val switched = ServiceWorkerWatch.switchProfile(
            name = privateName,
            setProfile = { activeProfile = it },
            onSwitched = { watchProfile(watch, activeProfile) { attached.add(it) } },
            onError = { error("unexpected setProfile error: $it") },
        )

        assertTrue(switched)
        assertEquals(privateName, activeProfile)
        assertEquals(listOf("Default", privateName), attached)
        assertTrue(watch.isWatched(privateName))
    }

    @Test fun idempotentAcrossRepeatedViewsInSamePrivateSession() {
        val watch = ServiceWorkerWatch()
        val attached = mutableListOf<String>()
        val session1 = "private-123-abcd1234-1"
        val session2 = "private-123-abcd1234-2"

        // First private view attaches the client.
        assertTrue(watchProfile(watch, session1) { attached.add(it) })
        // Second private view in the same session and configureWebView re-entry are no-ops.
        assertFalse(watchProfile(watch, session1) { attached.add(it) })
        assertFalse(watchProfile(watch, session1) { attached.add(it) })
        assertEquals(listOf(session1), attached)

        // A later private session has a new monotonic profile name and gets attached.
        assertTrue(watchProfile(watch, session2) { attached.add(it) })
        assertEquals(listOf(session1, session2), attached)
    }

    @Test fun retriesAfterThrownErrorDuringAttach() {
        val watch = ServiceWorkerWatch()
        val privateName = "private-123-abcd1234-1"
        var attempts = 0

        // First attempt throws while setting the service worker client.
        val firstOk = watchProfile(watch, privateName) {
            attempts++
            throw IllegalStateException("controller unavailable")
        }
        assertFalse(firstOk)
        assertEquals(1, attempts)
        assertFalse(watch.isWatched(privateName))

        // Subsequent private view retries and succeeds.
        val secondOk = watchProfile(watch, privateName) {
            attempts++
        }
        assertTrue(secondOk)
        assertEquals(2, attempts)
        assertTrue(watch.isWatched(privateName))

        // Third view sees it is already watched.
        val thirdOk = watchProfile(watch, privateName) {
            attempts++
        }
        assertFalse(thirdOk)
        assertEquals(2, attempts)
    }

    @Test fun skipsWatchWhenSetProfileThrowsAndKeepsDefaultWatched() {
        val watch = ServiceWorkerWatch()
        val attached = mutableListOf<String>()
        assertTrue(watchProfile(watch, null) { attached.add(it) })

        var errorHandled = false
        var onSwitchedCalled = false
        val privateName = "private-123-abcd1234-1"

        val switched = ServiceWorkerWatch.switchProfile(
            name = privateName,
            setProfile = { throw IllegalStateException("setProfile failed") },
            onSwitched = {
                onSwitchedCalled = true
                watchProfile(watch, privateName) { attached.add(it) }
            },
            onError = { errorHandled = true },
        )

        assertFalse(switched)
        assertTrue(errorHandled)
        assertFalse(onSwitchedCalled)
        assertFalse(watch.isWatched(privateName))
        assertTrue(watch.isWatched("Default"))
        assertEquals(listOf("Default"), attached)
    }
}
