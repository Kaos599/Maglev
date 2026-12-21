package com.maglev.engine.ui.screens.assistant

/**
 * Splits assistant text into plain and glossary-term segments: the Kotlin port of
 * utils/assistant/jargonScan.ts. The app scans, so the model cannot invent a chip.
 *
 * Matching rules:
 * - Terms are the label and the aka names of every glossary entry shown as a chip.
 * - Longest match first, so "WEB-DL" wins over "WEB" and "HDR10+" over "HDR10".
 * - A term never matches inside another word: the characters on both sides must not be letters or digits.
 * - Short letter-only terms (CAM, TS, TC, WEB, HD, DV, MULTi ...) collide with everyday words, so
 *   they only match with the exact casing the glossary uses. Longer terms match in any casing.
 */

/** One piece of text; [key] is set on glossary-term pieces only. */
internal data class JargonSegment(
    val text: String,
    /** The glossary key, for a term. */
    val key: String? = null,
)

private data class Term(
    /** Lower-cased term, for the case-insensitive comparison. */
    val lower: String,
    /** The term as written in the glossary, for the exact-case comparison. */
    val exact: String,
    val key: String,
    val exactOnly: Boolean,
)

private val ASCII_LETTER = Regex("^[A-Za-z]$")

/** JS [A-Za-z0-9], not Unicode letters: the boundary rule is the same as the RN scan's. */
private fun isAlnum(ch: Char?): Boolean =
    ch != null && (ch in 'a'..'z' || ch in 'A'..'Z' || ch in '0'..'9')

private val TERMS: List<Term> by lazy {
    val seen = mutableSetOf<String>()
    val out = mutableListOf<Term>()
    for ((key, entry) in GLOSSARY) {
        if (!entry.chip) continue
        for (name in listOf(entry.label) + entry.aka) {
            val lower = name.lowercase()
            if (!seen.add(lower)) continue // first key wins ("SD" belongs to 480p)
            val lettersOnly = name.isNotEmpty() && name.all { ASCII_LETTER.matches(it.toString()) }
            out.add(Term(lower, name, key, lettersOnly && (name.length <= 4 || lower == "multi")))
        }
    }
    out.sortByDescending { it.lower.length }
    out
}

/** Split [text] into plain and glossary-term segments. Joining the segments gives back [text]. */
internal fun scanJargon(text: String): List<JargonSegment> {
    val terms = TERMS
    val lowerText = text.lowercase()
    val out = mutableListOf<JargonSegment>()
    var plainStart = 0
    var i = 0
    while (i < text.length) {
        var hit: Term? = null
        if (!isAlnum(text.getOrNull(i - 1))) {
            for (term in terms) {
                if (!lowerText.startsWith(term.lower, i)) continue
                val end = i + term.lower.length
                val lastIsWord = isAlnum(term.exact.last())
                if (lastIsWord && isAlnum(text.getOrNull(end))) continue
                if (term.exactOnly && text.substring(i, end) != term.exact) continue
                hit = term
                break
            }
        }
        if (hit != null) {
            if (i > plainStart) out.add(JargonSegment(text.substring(plainStart, i)))
            val end = i + hit.lower.length
            out.add(JargonSegment(text.substring(i, end), hit.key))
            i = end
            plainStart = end
        } else {
            i++
        }
    }
    if (plainStart < text.length) out.add(JargonSegment(text.substring(plainStart)))
    return out
}

/** Every distinct term in [text], in order, at most [max]: what a message offers as actions. */
internal fun jargonTerms(text: String, max: Int = 6): List<JargonSegment> {
    val seen = mutableSetOf<String>()
    val out = mutableListOf<JargonSegment>()
    for (segment in scanJargon(text)) {
        val key = segment.key ?: continue
        if (seen.add(key) && out.size < max) out.add(segment)
    }
    return out
}
