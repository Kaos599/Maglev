package com.maglev.engine.storage

import java.util.UUID

/** Only the opaque identifier travels with a staged download. The URI stays in private preferences. */
internal object DownloadTree {
    fun key(uri: String): String = UUID.nameUUIDFromBytes(uri.toByteArray()).toString()

    /** The normal staging target follows Settings until admission. */
    fun selected(root: String, folder: String, current: String?, read: (String) -> String?): String? {
        val prefix = "$root/.picked/"
        if (!folder.startsWith(prefix)) return current
        return resolve(folder.removePrefix(prefix).substringBefore('/'), null, read)
    }

    /** Legacy downloads follow Settings. A missing binding for a pinned row must leave the source in staging. */
    fun resolve(binding: String?, current: String?, read: (String) -> String?): String? {
        if (binding == null) return current
        return read(binding)?.takeIf { key(it) == binding }
    }
}
