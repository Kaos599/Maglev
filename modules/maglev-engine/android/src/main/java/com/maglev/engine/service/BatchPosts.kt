package com.maglev.engine.service

import java.util.concurrent.atomic.AtomicInteger

/**
 * Polls are serialized. A removal after the list read invalidates only that typed key
 * until the next list read. Use this same monitor for the open batch and poster handoff.
 */
internal class CompletionWindow {
    private val invalid = mutableSetOf<String>()

    @Synchronized fun beginPoll() = invalid.clear()
    @Synchronized fun invalidate(key: String) { invalid.add(key) }

    @Synchronized fun register(key: String, action: () -> Unit) {
        if (key !in invalid) action()
    }
}

/** Keep staged work visible after the batch closes, until the poster settles its request. */
internal class BatchPosts {
    private val count = AtomicInteger()
    val pending get() = count.get()

    // The Android id is reused. Only the newest logical batch and its edits share cancellation.
    class Batch(content: DownloadBatch.Done? = null) {
        @Volatile var content = content
            private set

        @Synchronized fun forget(key: String): Boolean {
            val current = content ?: return false
            if (!current.names(key)) return false
            val next = current.without(key)
            content = next
            if (next.saved.isEmpty()) cancelled = true
            return true
        }

        @Volatile var cancelled = false
    }
    private var latest = Batch()
    private val waiting = mutableSetOf<Batch>()

    /** Include requests handed off but not yet accepted by the poster thread. */
    @Synchronized fun forget(key: String) {
        for (batch in waiting) batch.forget(key)
    }

    @Synchronized fun cancelLatest(): Batch = latest.also { it.cancelled = true }

    fun track(acknowledge: (() -> Unit)?): Delivery = track(acknowledge, quiet = false)

    @Synchronized fun track(acknowledge: (() -> Unit)?, quiet: Boolean, done: DownloadBatch.Done? = null): Delivery {
        if (!quiet) latest = Batch(done)
        waiting.add(latest)
        return Delivery(latest).apply {
            if (acknowledge != null) {
                count.incrementAndGet()
                callbacks.add(acknowledge)
            }
        }
    }

    /** After submission only the poster thread moves or settles these callbacks. */
    inner class Delivery(val batch: Batch) {
        val content get() = batch.content
        val cancelled get() = batch.cancelled
        internal val callbacks = mutableListOf<() -> Unit>()

        /** A quiet correction replaces the pending content of the same batch. */
        fun inherit(previous: Delivery?) {
            if (previous == null) return
            callbacks.addAll(previous.callbacks)
            previous.callbacks.clear()
        }

        /** A failed build or rejected submission leaves the receipt intact for restart. */
        fun finish(settled: Boolean) {
            val size = callbacks.size
            try {
                if (settled) callbacks.forEach { it() }
            } finally {
                synchronized(this@BatchPosts) { waiting.remove(batch) }
                callbacks.clear()
                count.addAndGet(-size)
            }
        }
    }
}

/** Only the latest batch accepts quiet edits. Older requests retain their own build and receipt. */
internal class BatchQueue<T : Any>(private val delivery: (T) -> BatchPosts.Delivery?) {
    private val earlier = ArrayDeque<T>()

    fun enqueue(previous: T?, next: T, quiet: Boolean) {
        if (previous == null) return
        if (quiet) delivery(next)?.inherit(delivery(previous)) else earlier.addLast(previous)
    }

    fun prepend(edit: T) = earlier.addFirst(edit)

    fun takeFirst(latest: T): T = earlier.removeFirstOrNull() ?: latest
    fun previous(): T? = earlier.removeLastOrNull()
}
