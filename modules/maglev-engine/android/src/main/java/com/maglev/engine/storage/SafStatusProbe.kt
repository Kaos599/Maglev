package com.maglev.engine.storage

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Only for read-only SAF status queries. Binder need not return on interruption.
 * Keep the slot until the actual read exits, even after the caller has gone.
 * A second slot lets the user pick another tree while the first is stuck.
 */
internal class SafStatusProbe(private val timeoutMs: Long = 1000) {
    private class Slot {
        val done = CountDownLatch(1)
        @Volatile var abandoned = false
    }

    private val active = mutableMapOf<String, Slot>()

    /** A provider label is optional. Never let a missing label hold up folder selection. */
    fun pickerName(tree: String, lastSegment: String?, query: () -> String?): String =
        read(tree, query) ?: lastSegment ?: "Selected folder"

    private class Reply<T>(val folders: T?)

    /** The full listing checks the root itself. Cached folder names never prove access. */
    fun <T> folders(
        tree: String,
        cached: T?,
        hasGrant: () -> Boolean,
        rootWritable: () -> Boolean,
        list: () -> T?,
        onUnknown: () -> Unit = {},
    ): T? {
        // Only the caller may publish a timeout. A late provider must not change its verdict.
        val reply = read(tree) {
            Reply(when {
                !hasGrant() -> null
                cached == null -> list()
                rootWritable() -> cached
                else -> null
            })
        }
        if (reply == null) onUnknown()
        return reply?.folders
    }

    /** A busy tree shares the time budget, never another caller's result. */
    fun <T> read(tree: String, probe: () -> T?): T? {
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
        val slot = Slot()
        var result: T? = null
        try {
            while (true) {
                if (deadline - System.nanoTime() <= 0 || Thread.currentThread().isInterrupted) return null
                val previous = synchronized(active) {
                    val busy = active[tree]
                    if (busy == null) {
                        if (active.size >= 2) return null
                        active[tree] = slot
                    }
                    busy
                } ?: break
                if (previous.abandoned || !previous.done.await(deadline - System.nanoTime(), TimeUnit.NANOSECONDS)) return null
            }
            thread(name = "Maglev SAF status", isDaemon = true) {
                try {
                    if (!slot.abandoned) result = probe()
                } catch (_: Exception) {
                    // A provider may disappear or revoke access between any two calls.
                } finally {
                    synchronized(active) { active.remove(tree) }
                    slot.done.countDown()
                }
            }
            if (slot.done.await(deadline - System.nanoTime(), TimeUnit.NANOSECONDS)) return result
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
        slot.abandoned = true
        return null
    }
}
