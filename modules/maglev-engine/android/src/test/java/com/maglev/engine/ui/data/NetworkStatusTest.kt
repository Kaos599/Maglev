package com.maglev.engine.ui.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** utils/networkStatus.ts and the restart flow of useNetworkStatus (NetworkRestartBanner.tsx). */
class NetworkStatusTest {
    @Test
    fun `no answer is unknown, never a made-up flag`() {
        assertEquals(UNKNOWN_NETWORK_STATUS, readNetworkStatus(null))
        assertNull(readNetworkStatus(mapOf("ok" to false, "code" to "ENGINE_UNAVAILABLE")).restartPending)
        assertNull(readNetworkStatus(emptyMap()).restartPending)
        // A value that is not a boolean is no answer, as in the TS helper.
        assertNull(readNetworkStatus(mapOf("restartPending" to "yes")).restartPending)
    }

    @Test
    fun `either casing is read`() {
        assertEquals(true, readNetworkStatus(mapOf("restartPending" to true)).restartPending)
        assertEquals(true, readNetworkStatus(mapOf("restart_pending" to true)).restartPending)
        assertEquals(false, readNetworkStatus(mapOf("restart_pending" to false)).restartPending)
    }

    @Test
    fun `a restart is ok only when the result says so`() {
        assertEquals(NetworkNotice.Restarted, restartOutcome(mapOf("ok" to true)))
        assertEquals(NetworkNotice.Failed, restartOutcome(mapOf("ok" to false, "code" to "INVALID_STATE")))
        assertEquals(NetworkNotice.Failed, restartOutcome(null))
    }

    @Test
    fun `the store refreshes, restarts once and reads again`() = runBlocking {
        var reads = 0
        var restarts = 0
        var pending = true
        val store =
            NetworkStatusStore(
                readStatus = {
                    reads++
                    mapOf("restart_pending" to pending)
                },
                restartEngine = {
                    restarts++
                    pending = false
                    mapOf("ok" to true)
                },
            )
        store.refresh()
        assertEquals(true, store.status.value.restartPending)
        assertEquals(1, reads)

        store.restart()
        assertEquals(1, restarts)
        assertEquals(NetworkNotice.Restarted, store.notice.value)
        assertEquals(false, store.status.value.restartPending)
        assertEquals(2, reads) // the restart reads the answer again
        assertFalse(store.busy.value)

        store.clearNotice()
        assertNull(store.notice.value)
    }

    @Test
    fun `a second restart while one runs does nothing`() = runBlocking {
        val gate = CompletableDeferred<Unit>()
        var restarts = 0
        val store = NetworkStatusStore(readStatus = { null }, restartEngine = { restarts++; gate.await(); mapOf("ok" to true) })
        val first = launch { store.restart() }
        yield() // the first run is now waiting on the gate, busy
        assertTrue(store.busy.value)
        store.restart()
        assertEquals(1, restarts)
        gate.complete(Unit)
        first.join()
        assertFalse(store.busy.value)
        assertEquals(NetworkNotice.Restarted, store.notice.value)
    }

    @Test
    fun `a thrown restart is a plain failure and stops being busy`() = runBlocking {
        val store = NetworkStatusStore(readStatus = { throw IllegalStateException("engine unavailable") }, restartEngine = { throw IllegalStateException("boom") })
        store.refresh()
        assertEquals(UNKNOWN_NETWORK_STATUS, store.status.value)
        store.restart()
        assertEquals(NetworkNotice.Failed, store.notice.value)
        assertFalse(store.busy.value)
    }

    @Test
    fun `leaving the screen cancels the restart instead of showing a failure`() = runBlocking {
        val store = NetworkStatusStore(readStatus = { null }, restartEngine = { throw CancellationException("left the screen") })
        val thrown = try { store.restart(); null } catch (e: CancellationException) { e }
        assertNotNull(thrown)
        assertNull(store.notice.value)
        assertFalse(store.busy.value)
    }
}
