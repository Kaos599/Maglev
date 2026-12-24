package com.maglev.engine.share

import android.content.Context

/** The shared-text handoff the Compose tree calls; see HostStubs.kt for why these are stubs. */
internal object LinkShare {
    fun take(c: Context, id: String): Map<String, Any?> = emptyMap()
}
