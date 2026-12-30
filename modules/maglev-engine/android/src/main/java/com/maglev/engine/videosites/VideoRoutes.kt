package com.maglev.engine.videosites

import java.util.UUID

/** Never derive a persistent identifier from a proxy address, which may contain a password. */
internal class VideoRoute(val address: String?) {
    val id = if (address == null) "direct-v2" else UUID.randomUUID().toString()

    /** Old URL-only cache entries have unknown provenance and cannot be reused. */
    fun key(value: String) = "$id\u0000$value"
}

/** Serialize configuration reads so a slower lookup cannot restore a retired route. */
internal class VideoRoutes(private val load: () -> String?) {
    private var active: VideoRoute? = null

    @Synchronized fun current(): VideoRoute {
        val address = load()
        return active?.takeIf { it.address == address } ?: VideoRoute(address).also { active = it }
    }

    /** Unreadable settings make a saved job reread before it can add anything. */
    fun matches(id: String?): Boolean = try {
        id == current().id
    } catch (_: java.io.IOException) {
        false
    }
}
