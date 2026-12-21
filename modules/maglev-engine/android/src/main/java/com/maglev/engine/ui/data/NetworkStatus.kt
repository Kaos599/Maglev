package com.maglev.engine.ui.data

/**
 * What the downloader says about saved network changes, the Kotlin port of
 * utils/networkStatus.ts.
 *
 * [restartPending] is null when the downloader did not say: an unknown answer shows no banner,
 * never a made-up one. The block list state the React Native helper also reads belongs to the
 * Advanced network page, which is not ported yet; it is left out until that screen needs it.
 */
internal data class NetworkStatus(
    /** True when saved network changes wait for a downloader restart. Null when it did not say. */
    val restartPending: Boolean? = null,
)

internal val UNKNOWN_NETWORK_STATUS = NetworkStatus()

/**
 * Reads `restartPending` from a getEffectiveConfig result. The field is optional so an older
 * downloader still works, and either casing is accepted (the bridge may snake_case the keys).
 * A failed call (`ok: false`) is no answer.
 */
internal fun readNetworkStatus(raw: Map<String, Any?>?): NetworkStatus {
    if (raw == null || raw["ok"] == false) return UNKNOWN_NETWORK_STATUS
    val pending = raw["restartPending"] ?: raw["restart_pending"]
    return NetworkStatus(restartPending = pending as? Boolean)
}

/** The outcome of a restart attempt, for the screen's own words. */
internal enum class NetworkNotice { Restarted, Failed }

/**
 * What a restart attempt reports: `ok` true is a restart; a failure map, a thrown call or no
 * answer at all is a failure (the module's restartEngine resolves with a result, never throws
 * on a failed restart, so the result is the truth).
 */
internal fun restartOutcome(result: Map<String, Any?>?): NetworkNotice =
    if (result?.get("ok") == true) NetworkNotice.Restarted else NetworkNotice.Failed
