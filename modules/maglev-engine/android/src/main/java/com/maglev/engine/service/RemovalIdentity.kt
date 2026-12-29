package com.maglev.engine.service

internal object RemovalIdentity {
    data class Notice(val verb: String, val key: String, val transferInstance: String)

    fun notice(spec: String?, transferInstance: String?): Notice? {
        if (spec == null || transferInstance.isNullOrBlank()) return null
        val at = spec.indexOf(':')
        if (at <= 0 || at == spec.lastIndex) return null
        return Notice(spec.substring(0, at), spec.substring(at + 1), transferInstance)
    }

    fun matches(expected: String?, current: String?): Boolean =
        !expected.isNullOrBlank() && expected == current

    /** A saved URI or path identifies a location but gives no proof of the bytes now there. */
    fun linkCleanupConfirmed(deleteFiles: Boolean, active: Boolean, copiedUri: String?, movedPath: String?, pending: Boolean): Boolean =
        !deleteFiles || (!active && copiedUri == null && movedPath == null && !pending)
}
