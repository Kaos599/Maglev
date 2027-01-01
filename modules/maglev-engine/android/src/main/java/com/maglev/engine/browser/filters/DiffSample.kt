package com.maglev.engine.browser.filters

import java.io.File

/** A bounded sample of distinct rules in one list that are absent from another. */
internal object DiffSample {
    fun between(source: File, other: File, limit: Int): List<String> {
        if (limit <= 0) return emptyList()
        if (other.length() > 1024 * 1024) return largeList(source, other, limit)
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

    /** Bound retained text on large lists. Compare exact strings, since two rules may share a hash. */
    private fun largeList(source: File, other: File, limit: Int): List<String> {
        val sample = linkedSetOf<String>()
        val batch = linkedSetOf<String>()
        source.useLines { lines ->
            val input = lines.iterator()
            while (input.hasNext() && sample.size < limit) {
                var chars = 0
                while (input.hasNext() && chars < 1024 * 1024 && batch.size < 32_768) {
                    val line = input.next()
                    if (rule(line) && batch.add(line)) chars += line.length
                }
                if (batch.isEmpty()) break
                other.useLines { existing ->
                    for (line in existing) {
                        batch.remove(line)
                        if (batch.isEmpty()) break
                    }
                }
                for (line in batch) {
                    sample.add(line)
                    if (sample.size == limit) break
                }
                batch.clear()
            }
        }
        return sample.toList()
    }

    private fun rule(line: String): Boolean = line.isNotBlank() && !line.startsWith("!")
}
