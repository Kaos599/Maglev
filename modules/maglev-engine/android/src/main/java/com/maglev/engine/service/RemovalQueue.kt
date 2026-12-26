package com.maglev.engine.service

import kotlinx.coroutines.withTimeoutOrNull

/** One confirmation, scoped to the lifetime of the selected row. Accessed under CopyOwners.changeRows. */
internal class RemovalRequest(val key: String) {
    var retired = false
    var waitFor: (suspend () -> Unit)? = null
}

/**
 * Re-enter admission only after a pre-delete collision. Never replay a native result.
 * A provider stall must not hold up another folder or release a reservation early.
 */
internal suspend fun <T> CopyOwners.removeWhenAvailable(
    key: String,
    waitMs: Long = 15_000,
    attempt: (RemovalRequest) -> T,
): T {
    val request = RemovalRequest(key)
    val start = System.nanoTime()
    changeRows { pendingRemovals.add(request) }
    try {
        while (true) {
            request.waitFor = null
            val result = attempt(request)
            val wait = request.waitFor ?: return result
            val remaining = waitMs - (System.nanoTime() - start) / 1_000_000
            if (remaining <= 0 || withTimeoutOrNull(remaining) { wait() } == null) return result
        }
    } finally {
        changeRows { pendingRemovals.remove(request) }
    }
}
