package com.maglev.engine.browser.passwords.file

/** One row of a CSV file. [line] is the line it starts on, counted from 1. */
internal class CsvRow(
    val line: Int,
    val fields: List<String>,
    /** The quotes don't add up, so no field can be trusted: a wrong password must never look like a right one. */
    val broken: Boolean,
) {
    val blank: Boolean get() = !broken && fields.all { it.isBlank() }
}

/**
 * Reads CSV one row at a time, in one pass over [text]. A quoted field may hold separators, line breaks and doubled
 * quotes. Nothing is trimmed and nothing is changed: a space at the end of a password belongs to it, and one that starts
 * with = or ' is that password.
 */
internal class CsvReader(private val text: String, private val separator: Char, start: Int = 0, firstLine: Int = 1) {
    private var at = start
    private var line = firstLine

    /** True once the text ended inside quotes: the file was cut short, or a quote was never closed. */
    var cut = false
        private set

    fun next(): CsvRow? {
        if (at >= text.length) return null
        val first = line
        val fields = ArrayList<String>()
        var broken = false
        while (true) {
            if (at < text.length && text[at] == '"') {
                fields.add(quoted())
                val after = at
                skipToEnd()
                if (cut || text.substring(after, at).isNotBlank()) broken = true
            } else {
                val from = at
                skipToEnd()
                val field = text.substring(from, at)
                // A space before the opening quote: the quote may be a mark or part of the value, and there is no telling.
                if (field.trimStart().startsWith("\"")) broken = true
                fields.add(field)
            }
            if (at >= text.length) return CsvRow(first, fields, broken)
            if (text[at] == separator) {
                at++
                continue
            }
            if (text[at] == '\r' && at + 1 < text.length && text[at + 1] == '\n') at++
            at++
            line++
            return CsvRow(first, fields, broken)
        }
    }

    /** From the opening quote to just after the closing one. */
    private fun quoted(): String {
        val value = StringBuilder()
        at++
        while (at < text.length) {
            val c = text[at]
            if (c == '"') {
                at++
                if (at >= text.length || text[at] != '"') return value.toString()
            } else if (c == '\n' || (c == '\r' && (at + 1 >= text.length || text[at + 1] != '\n'))) {
                line++
            }
            value.append(c)
            at++
        }
        cut = true
        return value.toString()
    }

    private fun skipToEnd() {
        while (at < text.length && text[at] != separator && text[at] != '\n' && text[at] != '\r') at++
    }
}
