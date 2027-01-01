package com.maglev.engine.browser.filters

/** Values returned by nativeFiltersCheck. Only REDIRECT carries a replacement resource. */
internal object FilterVerdict {
    const val ALLOW = 0
    const val BLOCK = 1
    const val EXCEPTED = 2
    const val REDIRECT = 3

    class Match(val blocked: Boolean, val redirects: List<String> = emptyList()) {
        inline fun <T : Any> replacement(lookup: (String) -> T?): T? = redirects.firstNotNullOfOrNull(lookup)
    }

    // The common cases need no allocation on the interception thread.
    private val allowed = Match(false)
    private val blocked = Match(true)

    /** One native check packs both candidates. Errors allow the request, just like a single check. */
    fun paired(types: List<String>, value: Int): Match {
        if (value < 0) return allowed
        var shift = 0
        return candidates(types) {
            val answer = (value ushr shift) and 3
            shift += 2
            answer
        }
    }

    /** A typed exception wins. Only ask for a resource for types that actually had one. */
    inline fun candidates(types: List<String>, check: (String) -> Int): Match {
        var result = allowed
        var redirects: MutableList<String>? = null
        for (type in types) {
            when (check(type)) {
                EXCEPTED -> return allowed
                REDIRECT -> {
                    if (redirects == null) redirects = ArrayList(types.size)
                    redirects.add(type)
                }
                BLOCK -> result = blocked
            }
        }
        return if (redirects == null) result else Match(true, redirects)
    }
}
