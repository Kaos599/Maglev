package com.maglev.engine.browser.filters

/**
 * Which list has a rule for a host, for the log of blocked requests in pull request builds. The search reads the texts of
 * all lists line by line, so its answer is kept per host for as long as the same engine is in use, the newest [max] hosts.
 * Pure Kotlin, for the JVM tests.
 */
internal class ListNames(private val max: Int) {
    private val names = LinkedHashMap<String, String>(16, 0.75f, true)
    private var engine = -1L

    /** The list [find] names for [host], or [UNKNOWN]. [serial] is the engine in use, asked again after the search. */
    @Synchronized
    fun of(host: String, serial: () -> Long, find: (String) -> String?): String {
        val asked = serial()
        if (asked != engine) {
            names.clear()
            engine = asked
        }
        names[host]?.let { return it }
        val found = find(host) ?: UNKNOWN
        // The lists changed during the search: its answer may be the old ones'.
        if (serial() == asked) {
            names[host] = found
            // [host] was just added, so it is last; the first one is the least recently used.
            if (names.size > max) names.remove(names.keys.first())
        }
        return found
    }

    companion object {
        const val UNKNOWN = "unknown"
    }
}
