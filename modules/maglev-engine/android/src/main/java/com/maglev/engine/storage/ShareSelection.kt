package com.maglev.engine.storage

internal object ShareSelection {
    fun <T, K : Any> uniqueKeys(items: List<T>, key: (T) -> K?): List<K>? {
        if (items.isEmpty()) return null
        val seen = LinkedHashSet<K>()
        for (item in items) {
            if (!seen.add(key(item) ?: return null)) return null
        }
        return seen.toList()
    }

    fun fileIndex(value: Any?): Int? {
        val index = (value as? Number)?.toDouble() ?: return null
        return index.toInt().takeIf { index >= 0 && it.toDouble() == index }
    }

    fun torrentMatches(expected: Map<String, Any?>, current: Map<String, Any?>): Boolean {
        val path = current["path"] as? String ?: return false
        val length = (current["length"] as? Number)?.toLong() ?: return false
        val progress = (current["progress_bytes"] as? Number)?.toLong() ?: return false
        val expectedLength = (expected["length"] as? Number)?.toDouble()
        return expected["path"] == path && isRelativePath(path) && expectedLength == length.toDouble() &&
            length > 0 && progress >= length && current["included"] == true && current["priority"] != "skip"
    }

    fun mayResolveTorrent(pending: Boolean, published: Boolean, recordedPath: String?, unresolved: Boolean): Boolean =
        !pending && !unresolved && (!published || recordedPath?.let(::isRelativePath) == true)

    fun isRelativePath(path: String): Boolean =
        '\u0000' !in path && path.split('/').none { it.isEmpty() || it == "." || it == ".." }

    fun commonMime(types: List<String>): String {
        val first = types.first()
        val family = first.substringBefore('/')
        return when {
            types.all { it == first } -> first
            types.all { it.substringBefore('/') == family } -> "$family/*"
            else -> "*/*"
        }
    }
}
