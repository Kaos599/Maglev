package com.maglev.engine.videosites

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/** Let a caller stop waiting during startup without releasing the worker's reader lock. */
internal fun waitForExtractor(
    timeoutMs: Long,
    cancelled: () -> Boolean,
    cancel: () -> Unit,
    onNotStarted: () -> Unit = {},
    work: () -> ExtractorWorker.Answer,
): ExtractorWorker.Answer {
    if (cancelled()) { onNotStarted(); return ExtractorWorker.Answer.CANCELLED }
    val done = CountDownLatch(1)
    val answer = AtomicReference(ExtractorWorker.Answer.UNKNOWN)
    try {
        Thread({
            try { answer.set(work()) } catch (_: Throwable) { } finally { done.countDown() }
        }, "maglev-extractor-request").apply { isDaemon = true; start() }
    } catch (_: Throwable) {
        onNotStarted()
        return ExtractorWorker.Answer.UNKNOWN
    }
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMs)
    try {
        while (true) {
            val left = deadline - System.nanoTime()
            if (left <= 0) { cancel(); return ExtractorWorker.Answer.UNKNOWN }
            if (done.await(minOf(50L, maxOf(1L, TimeUnit.NANOSECONDS.toMillis(left))), TimeUnit.MILLISECONDS)) return answer.get()
            if (cancelled()) return ExtractorWorker.Answer.CANCELLED
        }
    } catch (_: InterruptedException) {
        cancel()
        Thread.currentThread().interrupt()
        return ExtractorWorker.Answer.CANCELLED
    }
}

/** Serializes requests to a reusable local matcher. The reader swap lock is held by its caller. */
internal class ExtractorWorker(private val timeoutMs: Long = 5000, private val start: () -> Process) {
    interface Process {
        fun match(url: String): Boolean
        /** Signals a stop without waiting for process exit. */
        fun stop()
        /** Stops the child; true only after it has exited. */
        fun close(): Boolean
    }

    enum class Answer { SPECIFIC, UNKNOWN, CANCELLED }

    private val turn = ReentrantLock()
    private val state = Any()
    private val pending = HashMap<String, Boolean>()
    private var active: Pair<String, Process>? = null
    private var process: Process? = null
    private var matchThread: Thread? = null
    private var retiring = false

    fun reserve(id: String): Boolean = synchronized(state) {
        if (id.isEmpty() || id.length > 128 || id in pending || pending.size >= 8) return@synchronized false
        pending[id] = false
        true
    }

    fun cancel(id: String): Boolean = synchronized(state) {
        if (id !in pending) return@synchronized false
        pending[id] = true
        active?.takeIf { it.first == id }?.second?.let { runCatching { it.stop() } }
        true
    }

    fun cancelled(id: String): Boolean = synchronized(state) { pending[id] != false }
    fun cancellationRequested(id: String): Boolean = synchronized(state) { pending[id] == true }

    fun unavailable(id: String): Answer = finish(id, Answer.UNKNOWN)

    private fun finish(id: String, answer: Answer): Answer = synchronized(state) {
        val cancelled = pending.remove(id) != false
        active = null
        if (cancelled) Answer.CANCELLED else answer
    }

    /** Wait for both the child and its matching thread before reusing or swapping the reader. */
    private fun retire(): Boolean {
        process = process?.takeUnless { worker ->
            try { worker.close() } catch (_: Exception) { false }
        }
        matchThread = matchThread?.takeIf { it.isAlive }
        retiring = process != null || matchThread != null
        return !retiring
    }

    fun match(id: String, url: String): Answer = turn.withLock {
        try {
            if (synchronized(state) { pending[id] != false }) return@withLock finish(id, Answer.CANCELLED)
            if (retiring && !retire()) return@withLock finish(id, Answer.UNKNOWN)
            val worker = process ?: try { start().also { process = it } } catch (_: Exception) {
                return@withLock finish(id, Answer.UNKNOWN)
            }
            synchronized(state) {
                if (pending[id] != false) return@withLock finish(id, Answer.CANCELLED)
                active = id to worker
            }
            val finished = CountDownLatch(1)
            val result = AtomicReference<Boolean?>(null)
            val task = Thread({
                try { result.set(worker.match(url)) } catch (_: Exception) { }
                finally { finished.countDown() }
            }, "maglev-extractor-match").apply { isDaemon = true }
            matchThread = task
            val finishedInTime = try {
                task.start()
                finished.await(timeoutMs, TimeUnit.MILLISECONDS)
            } catch (_: Exception) {
                false
            }
            if (!finishedInTime) retire()
            val answer = finish(id, if (finishedInTime && result.get() == true) Answer.SPECIFIC else Answer.UNKNOWN)
            if (finishedInTime && (answer == Answer.CANCELLED || result.get() == null)) retire()
            answer
        } finally {
            synchronized(state) { active = null; pending.remove(id) }
        }
    }

    /** Called under the updater's write lock, before the installed file can change. */
    fun invalidate(): Boolean = turn.withLock { retire() }
}
