package com.maglev.engine.permissions

import android.content.Context

/** The permission answers the Compose tree reads; see HostStubs.kt for why these are stubs. */
internal object PermissionHelper {
    fun status(context: Context): Map<String, Any?> = emptyMap()

    fun openBatterySettings(context: Context): String? = null

    fun openLiveUpdateSettings(context: Context): String? = null
}
