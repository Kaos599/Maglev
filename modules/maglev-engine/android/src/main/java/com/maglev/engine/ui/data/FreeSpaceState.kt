package com.maglev.engine.ui.data

/**
 * The engine's answer to `getFreeSpace()`, as the Free up space screen reads it: the fields of
 * `FreeSpace` in MaglevEngine.types.ts. A missing number is null (unknown), never 0: the screen
 * shows unknown as a dash.
 */
internal data class FreeSpaceInfo(
    val path: String? = null,
    val freeBytes: Long? = null,
    val totalBytes: Long? = null,
    val mode: String? = null,
    /** Staging mode only: free bytes on the SAF target volume, or null when unknown. */
    val targetFreeBytes: Long? = null,
)

/**
 * One `getFreeSpace` body as [FreeSpaceInfo], or null when the call failed. The React Native
 * screen keeps the answer only when `res.ok`, so a failure is no space at all, not zero bytes.
 */
internal fun freeSpaceOf(raw: Map<String, Any?>?): FreeSpaceInfo? {
    if (raw == null || raw["ok"] != true) return null
    return FreeSpaceInfo(
        path = raw["path"] as? String,
        freeBytes = (raw["freeBytes"] as? Number)?.toLong(),
        totalBytes = (raw["totalBytes"] as? Number)?.toLong(),
        mode = raw["mode"] as? String,
        targetFreeBytes = (raw["targetFreeBytes"] as? Number)?.toLong(),
    )
}
