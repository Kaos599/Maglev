package com.maglev.engine.ui.data

/**
 * The engine's answers the Settings hub reads, apart from the flow holder so they stay pure:
 * permissions (PermissionHelper.status) and the download folder (EngineHost.storageStatus).
 */

/**
 * What the phone allowed, from PermissionHelper.status: the same answer the React Native
 * screens read. Every field is nullable: absent means "not known yet", never "denied".
 */
internal data class EnginePermissions(
    val notifications: String? = null,
    val batteryUnrestricted: Boolean? = null,
    val legacyStorage: String? = null,
    /** Live Updates (promoted notifications): granted, denied, or n/a below Android 16. */
    val liveUpdates: String? = null,
) {
    /** Null when the answer is not known; true only when notifications are granted. */
    val notificationsGranted: Boolean? get() = notifications?.let { it == "granted" }

    val legacyStorageDenied: Boolean get() = legacyStorage == "denied"

    /** Settings › Notifications shows On only when Live Updates are granted; denied and n/a are Off. */
    val liveUpdatesGranted: Boolean get() = liveUpdates == "granted"
}

/** The permission answer as the Settings banners read it; a failed answer changes nothing. */
internal fun enginePermissionsOf(raw: Map<String, Any?>?): EnginePermissions? {
    if (raw == null || raw["ok"] == false) return null
    return EnginePermissions(
        notifications = raw["notifications"] as? String,
        batteryUnrestricted = raw["batteryUnrestricted"] as? Boolean,
        legacyStorage = raw["legacyStorage"] as? String,
        liveUpdates = raw["liveUpdates"] as? String,
    )
}

/** Where downloads are saved, as EngineHost.storageStatus answers it. Null fields are unknown. */
internal data class EngineStorage(
    val path: String? = null,
    val displayName: String? = null,
    val fallback: Boolean = false,
    val safLost: Boolean = false,
)

/** The storage answer as the Settings row reads it; a failed answer is no answer. */
internal fun engineStorageOf(raw: Map<String, Any?>?): EngineStorage? {
    if (raw == null || raw["ok"] == false) return null
    return EngineStorage(
        path = raw["path"] as? String,
        displayName = raw["displayName"] as? String,
        fallback = raw["fallback"] == true,
        safLost = raw["safLost"] == true,
    )
}
