package com.maglev.engine.service

import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.job
import kotlinx.coroutines.withTimeoutOrNull

private const val PROVING_LOOK_MS = 1_000L

/** One confirmation, registered before dispatch and valid for one native removal of the selected row. */
internal class RemovalRequest(
    val key: String,
    private val waitMs: Long,
    private val nanoTime: () -> Long,
) {
    private val startedAt = nanoTime()
    private var worker: Job? = null
    private var provingSince: Long? = null
    private var provedNanos = 0L

    @Volatile var retired = false
    @Volatile var nativeStarted = false
        private set
    @Volatile var nativeRemoved = false
    @Volatile private var closed = false

    // The worker arms and waits outside the host locks. The observer never touches this callback.
    var waitFor: (suspend () -> Unit)? = null

    fun bindWorker(job: Job) { worker = job }

    fun remainingMs(): Long = waitMs - TimeUnit.NANOSECONDS.toMillis(nanoTime() - startedAt - provingNanos())

    /** Reading large files before their removal can take minutes. It removes nothing, so it doesn't use up the wait. */
    fun <T> proving(block: () -> T): T {
        synchronized(this) { provingSince = nanoTime() }
        try {
            return block()
        } finally {
            synchronized(this) {
                provedNanos = provingNanos()
                provingSince = null
            }
        }
    }

    @Synchronized private fun provingNanos(): Long = provedNanos + (provingSince?.let { nanoTime() - it } ?: 0L)

    fun canAttempt(key: String): Boolean =
        this.key == key && !retired && !closed && !nativeStarted && worker?.isActive == true && remainingMs() > 0

    /** Run at the last guard before JNI while row retirement is excluded. */
    @Synchronized fun admit(key: String): Boolean {
        if (!canAttempt(key)) return false
        nativeStarted = true
        return true
    }

    @Synchronized private fun closeAdmission() { closed = true }

    /** A late provider may hold its reservation until it returns. Bound the observer, independently of that worker. */
    suspend fun <T : Any> awaitResult(result: Deferred<T>, unconfirmed: () -> T): T {
        try {
            while (true) {
                val proved = provingNanos()
                val answer = withTimeoutOrNull(remainingMs()) { result.await() }
                if (answer != null) return answer
                if (provingNanos() == proved) break
                // The time left stands still during the read, also at nothing. Without a pause this would spin for minutes.
                if (remainingMs() < PROVING_LOOK_MS) withTimeoutOrNull(PROVING_LOOK_MS) { result.await() }?.let { return it }
            }
        } finally {
            closeAdmission()
        }
        return unconfirmed()
    }
}

/** Re-enter admission only after a pre-delete collision. A native answer is final. */
internal suspend fun <T> CopyOwners.removeWhenAvailable(request: RemovalRequest, attempt: () -> T): T {
    request.bindWorker(currentCoroutineContext().job)
    try {
        while (true) {
            request.waitFor = null
            val result = attempt()
            if (request.nativeStarted) return result
            val wait = request.waitFor ?: return result
            val remaining = request.remainingMs()
            if (remaining <= 0 || withTimeoutOrNull(remaining) { wait() } == null) return result
        }
    } finally {
        forgetRemoval(request)
    }
}
