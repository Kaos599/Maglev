package com.maglev.engine.videosites

import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** Under readsLock, make a card that has not yet claimed its hold stop before starting a new read. */
internal fun retireReservation(holder: String, reserved: MutableSet<String>, cancelledEarly: MutableSet<String>): Boolean {
    if (!reserved.remove(holder)) return false
    cancelledEarly += holder
    return true
}

/** A handover or cancellation ends only this caller's wait, including a race with completion. */
internal fun awaitRead(lock: java.lang.Object, done: CountDownLatch, held: () -> Boolean): Boolean =
    synchronized(lock) {
        while (held() && done.count > 0) lock.wait()
        held()
    }

/** Startup belongs to the process. A read can stop waiting without interrupting another caller's repair. */
internal class ReaderStartup {
    private var pending: FutureTask<Unit>? = null

    fun await(stopped: () -> Boolean, initialize: () -> Unit): Boolean {
        if (stopped()) return false
        val task = synchronized(this) {
            pending?.takeUnless { it.isDone } ?: FutureTask<Unit> { initialize() }.also {
                Thread(it, "maglev-reader-startup").apply { isDaemon = true }.start()
                pending = it
            }
        }
        while (!stopped()) {
            try {
                task.get(100, TimeUnit.MILLISECONDS)
                return !stopped()
            } catch (_: TimeoutException) {
                // The caller may leave even if the first Python launch is still waiting on Android.
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
                return false
            } catch (e: java.util.concurrent.ExecutionException) {
                throw e.cause ?: e
            }
        }
        return false
    }
}
