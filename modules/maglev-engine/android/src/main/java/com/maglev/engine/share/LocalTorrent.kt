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

/** Check the actual copy or path that the engine will open, not a grant it no longer needs. */
internal fun needsTorrentRepick(source: String?, localTorrent: String?, canOpen: () -> Boolean): Boolean {
    if (source == null) return false
    if (source.startsWith("file://", ignoreCase = true) || source.startsWith("content://", ignoreCase = true)) {
        if (localTorrent != null) return readableTorrentPath(localTorrent) == null
        return !canOpen()
    }
    return false
}
