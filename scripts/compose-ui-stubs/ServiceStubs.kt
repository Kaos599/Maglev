package com.maglev.engine.service

import android.content.Context

/** The service members the Compose tree reads; see HostStubs.kt for why these are stubs. */
internal object Notifications {
    const val CH_COMPLETED = "completed"

    fun openChannelSettings(context: Context, channel: String): String? = null
}

internal object NoticeFollow {
    const val SETTINGS_PREFS = "maglev_notice"
    const val KEY_BIG_OWN = "bigDownloadOwnNotice"
}
