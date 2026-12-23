package com.maglev.engine.share

import java.io.File

/** Check openability on the share worker. Torrent validity belongs to the parser. */
internal fun readableTorrentPath(path: String?): String? {
    if (path.isNullOrBlank()) return null
    val file = File(path)
    return try {
        if (!file.isAbsolute || !file.isFile) return null
        file.inputStream().use { path }
    } catch (_: java.io.IOException) {
        null
    } catch (_: SecurityException) {
        null
    }
}
