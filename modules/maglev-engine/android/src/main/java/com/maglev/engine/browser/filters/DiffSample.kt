package com.maglev.engine.browser.filters

import java.io.File

/** A bounded sample of distinct rules in one list that are absent from another. */
internal object DiffSample {
    fun between(source: File, other: File, limit: Int): List<String> {
        if (limit <= 0) return emptyList()
        val present = HashSet<String>()
        other.useLines { lines -> lines.filter(::rule).forEach { present.add(it) } }
        val sample = ArrayList<String>()
        source.useLines { lines ->
            for (line in lines) {
                // Adding a candidate to the same set also avoids returning it twice.
                if (rule(line) && present.add(line)) {
                    sample.add(line)
                    if (sample.size == limit) break
                }
            }
        }
        return sample
    }

    private fun rule(line: String): Boolean = line.isNotBlank() && !line.startsWith("!")
}
