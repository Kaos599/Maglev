package com.maglev.engine.videosites

/** A failed or unavailable browser privacy check is not evidence of a regular session. */
internal fun extractorPrivacyStatus(contextAvailable: Boolean, heldBack: () -> Boolean): String {
    if (!contextAvailable) return "unknown"
    return try {
        if (heldBack()) "private" else "regular"
    } catch (_: Throwable) {
        "unknown"
    }
}
