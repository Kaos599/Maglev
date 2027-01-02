package com.maglev.engine.service

import com.maglev.engine.R
import com.maglev.engine.text

/**
 * Pure low-storage reserve math. No android.* imports.
 * Port of native/maglev-core/src/storage_guard.rs; both pass scripts/fixtures/storage-reserve-vectors.json.
 */
object StorageGuard {
    const val FLOOR_BYTES = 500L * 1024 * 1024
    const val DIVISOR = 50L
    /** Largest reserve: 2% of a 256 GB phone is 5 GB, which paused every download on a phone with 4 GB free. */
    const val CAP_BYTES = 1024L * 1024 * 1024
    const val HYSTERESIS_BYTES = 200L * 1024 * 1024
    const val POLL_MS = 15_000L

    /** Rust checks the default separately from picked and reopened destinations.
     * Only providers without a filesystem path fall back to the staging volume. */
    internal fun targetFreeUpdate(fs: Map<String, Any?>): Long = when {
        fs["ok"] != true -> -2L
        fs["mode"] != "staging" -> -1L
        else -> (fs["targetFreeBytes"] as? Number)?.toLong() ?: if (fs["targetPath"] == null) -1L else -2L
    }

    /** `min(1 GiB, max(500 MiB, 2% of the volume))`. An unknown size (0) gives the floor. */
    fun reserve(total: Long): Long = minOf(CAP_BYTES, maxOf(FLOOR_BYTES, total / DIVISOR))

    /** Not blocked: block under the reserve. Blocked: stay blocked until reserve plus 200 MiB is free. */
    fun next(blocked: Boolean, free: Long, total: Long): Boolean {
        val r = reserve(total)
        return if (blocked) free < r + HYSTERESIS_BYTES else free < r
    }

    /**
     * Free space to hand to `Admission.admit` (share card, feed matches): [free] less the part of the reserve Admission
     * does not already keep (it keeps 200 MiB). Together they keep [reserve] once, so a "Download" the card offers is
     * not paused at once and nothing is kept twice (handbook/engine-boundary.md, "Free space and admission").
     */
    fun shareCardFree(free: Long, total: Long): Long =
        (free - (reserve(total) - com.maglev.engine.storage.Admission.RESERVE_BYTES).coerceAtLeast(0L)).coerceAtLeast(0L)

    /** Notification title and text while storage pauses everything. */
    val PAUSED_TITLE get() = text(R.string.maglev_storage_guard_paused_title)
    val PAUSED_TEXT get() = text(R.string.maglev_storage_guard_paused_text)
}
