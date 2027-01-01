package com.maglev.engine.videosites

import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask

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
internal class ReaderStartup(private val monitor: java.lang.Object) {
    private var pending: FutureTask<Unit>? = null

    fun await(stopped: () -> Boolean, initialize: () -> Unit): Boolean {
        try {
            val task = synchronized(monitor) {
                if (stopped()) return false
                val current = pending?.takeUnless { it.isDone } ?: object : FutureTask<Unit>({ initialize() }) {
                    override fun done() {
                        synchronized(monitor) { monitor.notifyAll() }
                    }
                }.also {
                    Thread(it, "maglev-reader-startup").apply { isDaemon = true }.start()
                    pending = it
                }
                // Cancellation, handover and completion all signal the same monitor.
                while (!current.isDone && !stopped()) monitor.wait()
                if (stopped()) return false
                current
            }
            task.get()
            return !stopped()
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            return false
        } catch (e: java.util.concurrent.ExecutionException) {
            throw e.cause ?: e
        }
    }
}
