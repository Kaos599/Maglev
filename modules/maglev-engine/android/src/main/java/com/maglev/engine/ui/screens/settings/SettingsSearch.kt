package com.maglev.engine.ui.screens.settings

import java.util.Locale
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/**
 * Settings search and focus matching, ported from utils/settingsIndex.ts and
 * components/settings/settingsFocusMatch.ts.
 *
 * The index itself is generated ([SETTINGS_INDEX]); this file is the pure rule that reads it:
 * which entries a query finds, in what order, and which row or section a result scrolls to.
 * No Android type, so JUnit runs it on the JVM (SettingsSearchTest).
 */

/** The most results the search box lists (utils/settingsIndex.ts MAX_RESULTS). */
internal const val MAX_RESULTS: Int = 30

/**
 * Filler words that carry no meaning for a setting search. "stop" and "use" are dropped too,
 * because no setting is titled that way. "change", "only", "off" and "night" stay: they name things.
 */
private val STOP_WORDS: Set<String> =
    setOf(
        "a", "after", "an", "and", "any", "are", "at", "be", "by", "can", "do", "does", "for", "from", "get",
        "how", "i", "in", "is", "it", "make", "many", "me", "my", "of", "on", "over", "please", "set", "stop",
        "the", "this", "that", "to", "too", "turn", "use", "using", "want", "when", "will", "with", "you",
    )

/**
 * Words that say little on their own ("sort downloads", "best quality", "language app"). In a
 * two-word query with one of them, the other word alone is enough to qualify an entry.
 */
private val WEAK_WORDS: Set<String> =
    setOf(
        "app", "always", "best", "download", "downloads", "each", "file", "files", "option", "options", "setting", "settings", "time",
    )

/** Lowercase and drop every character that is not a letter or digit, so "Wi-Fi", "wi fi" and "wifi" match alike. */
internal fun norm(text: String): String =
    text.lowercase(Locale.ROOT).filter { it in 'a'..'z' || it in '0'..'9' || it in '\u00C0'..'\uFFFF' }

/** Consonant pair left by a suffix ("plugg" -> "plug"). l, s, f and z keep their pair ("call", "pass"). */
private fun collapseDouble(s: String): String {
    val last = s.lastOrNull() ?: return s
    if (s.length >= 2 && last == s[s.length - 2] && last !in "aeioulsfz") return s.dropLast(1)
    return s
}

/**
 * Light stemming, applied to query words and index words alike. Strips -ies (to -y), -ing, -ed,
 * -es after a sibilant, -er and -s, only when the stem keeps 4 or more letters. A final "e" is
 * then dropped from stems over 4 letters, so "share", "shared" and "sharing" all become "shar".
 */
internal fun stem(word: String): String {
    val w = word
    val s =
        when {
            w.endsWith("ies") && w.length - 3 >= 4 -> w.dropLast(3) + "y"
            w.endsWith("ing") && w.length - 3 >= 4 -> collapseDouble(w.dropLast(3))
            w.endsWith("ed") && w.length - 2 >= 4 -> collapseDouble(w.dropLast(2))
            w.endsWith("er") && w.length - 2 >= 4 -> collapseDouble(w.dropLast(2))
            SIBILANT_ES.containsMatchIn(w) && w.length - 2 >= 4 -> w.dropLast(2)
            w.endsWith("s") && !w.endsWith("ss") && w.length - 1 >= 4 -> w.dropLast(1)
            else -> w
        }
    return if (s.length > 4 && s.endsWith("e")) s.dropLast(1) else s
}

private val SIBILANT_ES = Regex("(s|x|z|ch|sh)es$")

/** A field split into stemmed words. [flat] is the words joined, so a long word can match across a hyphen. */
internal data class Part(val words: List<String>, val flat: String)

internal fun partOf(text: String): Part {
    val words =
        text
            .lowercase(Locale.ROOT)
            .split(WHITESPACE)
            .map(::norm)
            .filter { it.isNotEmpty() }
            .map(::stem)
    return Part(words, words.joinToString(""))
}

private val WHITESPACE = Regex("\\s+")

/** The searchable fields of one entry, built once per entry. */
internal class Fields(entry: SettingEntry) {
    val title: Part = partOf(entry.title)
    val keywords: List<Part> = entry.keywords.map(::partOf)
    /** Section and page name. Never fuzzy-matched. */
    val place: Part = partOf("${entry.section ?: ""} ${entry.pageTitle}")
    /** Title and keyword words of 3+ letters, the only words a typo can match. */
    val tokens: List<String> = (listOf(title) + keywords).flatMap { it.words }.filter { it.length >= 3 }
    /** Title words of 3+ letters. A typo that hits one ranks above a typo that only hits a keyword. */
    val titleTokens: List<String> = title.words.filter { it.length >= 3 }
}

/** True when a stemmed query word occurs in a field. Words over 3 letters match anywhere; shorter ones match a word start. */
private fun partMatch(part: Part, query: String): Boolean =
    if (query.length > 3) part.flat.contains(query) else part.words.any { it.startsWith(query) }

/** Optimal string alignment distance: insertions, deletions, substitutions and adjacent swaps. */
internal fun editDistance(a: String, b: String): Int {
    val d = Array(a.length + 1) { IntArray(b.length + 1) }
    for (i in 0..a.length) d[i][0] = i
    for (j in 0..b.length) d[0][j] = j
    for (i in 1..a.length) {
        for (j in 1..b.length) {
            val cost = if (a[i - 1] == b[j - 1]) 0 else 1
            d[i][j] = min(min(d[i - 1][j] + 1, d[i][j - 1] + 1), d[i - 1][j - 1] + cost)
            if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) {
                d[i][j] = min(d[i][j], d[i - 2][j - 2] + 1)
            }
        }
    }
    return d[a.length][b.length]
}

/**
 * Typo rule on stems. Words of 7+ letters may be 2 edits from a title or keyword word, 4-6 letters
 * 1 edit. A 3-letter word matches a 4-letter word when deleting one letter from that word gives it.
 */
private fun typoMatch(query: String, token: String): Boolean {
    val max = if (query.length >= 7) 2 else if (query.length >= 4) 1 else 0
    if (max > 0) return editDistance(query, token) <= max
    if (query.length == 3 && token.length == 4) {
        for (i in token.indices) if (token.removeRange(i, i + 1) == query) return true
    }
    return false
}

/** Where one stemmed word matches directly: 0 title starts with it, 1 title contains it, 2 keyword, 3 section or page, -1 none. */
private fun directTier(f: Fields, query: String): Int {
    if (f.title.flat.startsWith(query)) return 0
    if (partMatch(f.title, query)) return 1
    if (f.keywords.any { partMatch(it, query) }) return 2
    if (partMatch(f.place, query)) return 3
    return -1
}

/**
 * Where a synonym (a member of the query word's group) matches. Short members must equal a whole
 * word, so "ad" finds "Ad blocking" but not "Add rule". A synonym never ranks above a direct
 * keyword match (tier 2), so a word typed as itself always outranks the same word found only
 * through its group.
 */
private fun memberTier(f: Fields, member: String): Double {
    if (member.length <= 3) {
        if (f.title.words.contains(member) || f.keywords.any { member in it.words }) return 2.5
        if (f.place.words.contains(member)) return 3.5
        return -1.0
    }
    val tier = directTier(f, member)
    return if (tier < 0) -1.0 else max(tier + 0.5, 2.5)
}

/** Stem -> stems of the other members of every group that contains it. */
private val SYNONYMS: Map<String, Set<String>> by lazy {
    val out = HashMap<String, MutableSet<String>>()
    for (group in SYNONYM_GROUPS) {
        val forms = group.map { stem(norm(it)) }
        for (form in forms) {
            val set = out.getOrPut(form) { HashSet() }
            for (other in forms) if (other != form) set.add(other)
        }
    }
    out
}

/**
 * Best tier of one query word against an entry, or -1. Tiers: 0 title start, 1 title contains,
 * 2 keyword, 3 section or page, 4 typo, and +0.5 for a synonym. With [expand], the word's concept
 * group is tried too.
 */
private fun wordTier(f: Fields, raw: String, expand: Boolean): Double {
    val query = stem(raw)
    var best = directTier(f, query).toDouble()
    if (best < 0 && f.titleTokens.any { typoMatch(query, it) }) best = 4.0
    else if (best < 0 && f.tokens.any { typoMatch(query, it) }) best = 4.5
    if (expand) {
        for (member in SYNONYMS[query].orEmpty()) {
            val tier = memberTier(f, member)
            if (tier >= 0 && (best < 0 || tier < best)) best = tier
        }
    }
    return best
}

/** One entry's rank. [matched] and [titleHits] are better when higher; the rest when lower. */
internal data class Score(
    val matched: Int,
    val titleHits: Int,
    val worst: Double,
    val exact: Int,
    val lead: Int,
    val titleLength: Int,
    val order: Int,
)

internal fun better(a: Score, b: Score): Boolean {
    if (a.lead != b.lead) return a.lead > b.lead
    if (a.matched != b.matched) return a.matched > b.matched
    if (a.titleHits != b.titleHits) return a.titleHits > b.titleHits
    if (a.exact != b.exact) return a.exact < b.exact
    if (a.worst != b.worst) return a.worst < b.worst
    if (a.titleLength != b.titleLength) return a.titleLength < b.titleLength
    return a.order < b.order
}

/**
 * Settings whose title, keywords, section or page match the query, best first, at most
 * [MAX_RESULTS]. The same rules as `searchSettings` in utils/settingsIndex.ts: filler words are
 * dropped, each word may match directly, through its synonym group or as a typo, a soft AND asks
 * for at least half the words, a two-word query with one weak word needs only the other, and the
 * whole query with spaces removed is tried too ("wi fi").
 */
internal fun searchSettings(query: String, index: List<SettingEntry> = SETTINGS_INDEX): List<SettingEntry> {
    val spaced = query.lowercase(Locale.ROOT).trim()
    if (spaced.isEmpty()) return emptyList()
    val all = spaced.split(WHITESPACE).map(::norm).filter { it.isNotEmpty() }
    if (all.isEmpty()) return emptyList()
    val kept = all.filter { it !in STOP_WORDS }
    val content = if (kept.isNotEmpty()) kept else all
    val matchable = if (content.size == 1) content else content.filter { it.length >= 3 || it.any { c -> c in '0'..'9' } }
    val strong = matchable.filter { it !in WEAK_WORDS }
    val relaxed = matchable.size == 2 && strong.size == 1
    val need =
        when {
            matchable.size == 2 -> if (relaxed) 1 else 2
            else -> max(1, ceil(matchable.size / 2.0).toInt())
        }
    val joined = norm(spaced)
    val queryFlat = partOf(spaced).flat

    val scored = ArrayList<Pair<SettingEntry, Score>>()
    index.forEachIndexed { order, entry ->
        val f = Fields(entry)
        val titleLength = norm(entry.title).length
        val exact = if (f.title.flat == queryFlat) 0 else if (f.title.flat.startsWith(queryFlat)) 1 else 2
        val lead = if (entry.lead.any { norm(it) == joined }) 1 else 0
        var best: Score? = null

        if (matchable.isNotEmpty()) {
            var matched = 0
            var titleHits = 0
            var worst = -1.0
            var strongHit = false
            for (word in matchable) {
                val tier = wordTier(f, word, expand = true)
                if (tier < 0) continue
                matched++
                if (word !in WEAK_WORDS) strongHit = true
                if (tier <= 1) titleHits++
                worst = max(worst, tier)
            }
            if (matched >= need && (!relaxed || strongHit)) best = Score(matched, titleHits, worst, exact, lead, titleLength, order)
        }

        if (all.size > 1) {
            val tier = wordTier(f, joined, expand = false)
            if (tier >= 0) {
                val candidate = Score(all.size, if (tier <= 1) all.size else 0, tier, exact, lead, titleLength, order)
                if (best == null || better(candidate, best)) best = candidate
            }
        }

        if (best == null && lead == 1) best = Score(all.size, 0, 0.0, exact, lead, titleLength, order)
        if (best != null) scored += entry to best
    }

    scored.sortWith { a, b -> if (better(a.second, b.second)) -1 else if (better(b.second, a.second)) 1 else 0 }
    return scored.take(MAX_RESULTS).map { it.first }
}

// ---------------------------------------------------------------------------------------------
// Focus matching (components/settings/settingsFocusMatch.ts)
// ---------------------------------------------------------------------------------------------

private fun clean(text: String): String = text.trim().lowercase(Locale.ROOT).replace(WHITESPACE, " ")

/** The anchor key of a row, by its visible title. */
internal fun rowKey(title: String): String = "row:${clean(title)}"

/** The anchor key of a section header, by its title. */
internal fun sectionKey(title: String): String = "section:${clean(title)}"

/** Row title first, then its section header, otherwise null (no scroll). */
internal fun pickAnchor(target: FocusTarget?, keys: Collection<String>): String? {
    if (target == null) return null
    val row = rowKey(target.title)
    if (row in keys) return row
    val section = target.section?.let(::sectionKey)
    if (section != null && section in keys) return section
    return null
}

/** What a search result points at once the page is open: a row title and, when it has one, its section. */
internal data class FocusTarget(val title: String, val section: String? = null)

/** The index entry a focus id names, as the target a page scrolls to. */
internal fun focusTargetOf(id: String?, index: List<SettingEntry> = SETTINGS_INDEX): FocusTarget? {
    val entry = id?.let { wanted -> index.firstOrNull { it.id == wanted } } ?: return null
    return FocusTarget(entry.title, entry.section)
}
