package com.maglev.engine.ui.screens.search

import java.text.Normalizer
import java.util.Locale
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * The Search screen's pure decisions, ported one function at a time from the React Native code:
 * components/search/{stableOrder,sharing,meta,sizeRange}.ts, utils/search/{aggregate,answered,
 * offSources,age,mediaType,match,magnet}.ts.
 *
 * No Compose and no store, so SearchLogicTest can run every rule on a JVM, and the screen only
 * lays out what these return.
 */

// ---------------------------------------------------------------------------------------------
// Constants the RN screen and its parts set
// ---------------------------------------------------------------------------------------------

/** Below this many characters the box is idle (search.tsx MIN_QUERY). */
internal const val MIN_QUERY = 2

/** The fix line sits after this many results (search.tsx FIX_AFTER). */
internal const val FIX_AFTER = 3

/** Skeleton rows before the first result, and under real results while sources answer. */
internal const val SKELETON_FIRST_COUNT = 5
internal const val SKELETON_MORE_COUNT = 2

/** The shortest result row: ResultRow's 72 dp plus its 8 dp gap (stableOrder.ts). */
internal const val MIN_ROW_PX = 80

/** How long a dismissed fix line stays away (answered.ts). */
internal const val FIX_HINT_QUIET_MS: Long = 24 * 60 * 60 * 1000

/** "1 source" / "2 sources": the RN `plural` helper. */
internal fun plural(n: Int, one: String, many: String): String = "$n ${if (n == 1) one else many}"

// ---------------------------------------------------------------------------------------------
// Bytes and ages (constants/format.ts, components/search/meta.ts, utils/search/age.ts)
// ---------------------------------------------------------------------------------------------

private val BYTE_UNITS = listOf("B", "KB", "MB", "GB", "TB")

/** Port of formatBytes: "0 B", "3.2 MB", "412 MB", never "undefined". */
internal fun formatBytes(bytes: Long?): String {
    if (bytes == null || bytes < 1) return "0 B"
    var i = min(max(floor(log(bytes.toDouble(), 1024.0)).toInt(), 0), BYTE_UNITS.size - 1)
    var value = bytes.toDouble() / 1024.0.pow(i)
    // A value that would print as 1024 of a unit reads as 1.0 of the next one.
    if (value >= 1023.5 && i < BYTE_UNITS.size - 1) {
        i += 1
        value /= 1024.0
    }
    val digits = if (i == 0 || value >= 99.95) 0 else 1
    return String.format(Locale.US, "%.${digits}f %s", value, BYTE_UNITS[i])
}

private const val MINUTE_MS = 60_000L
private const val DAY_MS = 86_400_000L

/** RN Math.round: half away from zero for positives (the ages are never negative). */
private fun roundHalfUp(value: Double): Long = Math.round(value)

/** Age written out for a result row: "just now", "3 months ago", "1 year ago". Empty when unknown. */
internal fun formatAgeLong(publishedAt: Long?, now: Long): String {
    if (publishedAt == null || publishedAt <= 0 || publishedAt > now + DAY_MS) return ""
    val diff = now - publishedAt
    fun unit(n: Long, word: String) = "$n $word${if (n == 1L) "" else "s"} ago"
    if (diff < 2 * MINUTE_MS) return "just now"
    if (diff < 60 * MINUTE_MS) return unit(roundHalfUp(diff.toDouble() / MINUTE_MS), "minute")
    if (diff < DAY_MS) return unit(roundHalfUp(diff.toDouble() / (60 * MINUTE_MS)), "hour")
    val days = roundHalfUp(diff.toDouble() / DAY_MS)
    if (days < 30) return unit(days, "day")
    if (days < 365) return unit(roundHalfUp(days.toDouble() / 30), "month")
    return unit(roundHalfUp(days.toDouble() / 365), "year")
}

/** Compact age for the preview: "3 d", "2 mo", "3 yr". Empty when unknown. */
internal fun formatAge(publishedAt: Long?, now: Long): String {
    if (publishedAt == null || publishedAt <= 0 || publishedAt > now + DAY_MS) return ""
    val diff = now - publishedAt
    if (diff < 60 * MINUTE_MS) return "${max(1L, roundHalfUp(diff.toDouble() / MINUTE_MS))} min"
    if (diff < DAY_MS) return "${roundHalfUp(diff.toDouble() / (60 * MINUTE_MS))} h"
    val days = roundHalfUp(diff.toDouble() / DAY_MS)
    if (days < 30) return "$days d"
    if (days < 365) return "${roundHalfUp(days.toDouble() / 30)} mo"
    return "${roundHalfUp(days.toDouble() / 365)} yr"
}

// ---------------------------------------------------------------------------------------------
// Title matching (utils/search/match.ts), for the Best match order
// ---------------------------------------------------------------------------------------------

private val ARTICLES = setOf("the", "a", "an")
private val UNSPACED = Regex("[\\p{IsHan}\\p{IsHiragana}\\p{IsKatakana}\\p{IsThai}\\p{IsLao}\\p{IsKhmer}\\p{IsMyanmar}]")
private val COMBINING_MARKS = Regex("[\\u0300-\\u036f]+")
private val APOSTROPHES = Regex("['’‘`´]")
private val WORD_SPLIT = Regex("[^\\p{L}\\p{N}\\p{M}]+")

/** The words of a title or query, folded and without articles. */
internal fun titleTokens(s: String): List<String> {
    val folded =
        Normalizer.normalize(
            Normalizer.normalize(s, Normalizer.Form.NFKC)
                .let { Normalizer.normalize(it, Normalizer.Form.NFD) }
                .replace(COMBINING_MARKS, ""),
            Normalizer.Form.NFKC,
        ).lowercase(Locale.ROOT).replace(APOSTROPHES, "")
    val tokens = folded.split(WORD_SPLIT).filter { it.isNotEmpty() && it !in ARTICLES }
    val out = mutableListOf<String>()
    // "Ocean.s.Eleven" has lost its apostrophe to a dot: glue a lone s or t back on.
    for (t in tokens) {
        if ((t == "s" || t == "t") && out.isNotEmpty()) out[out.size - 1] += t else out.add(t)
    }
    return out
}

private fun codePoints(s: String): List<String> {
    val out = mutableListOf<String>()
    var i = 0
    while (i < s.length) {
        val cp = s.codePointAt(i)
        out.add(String(Character.toChars(cp)))
        i += Character.charCount(cp)
    }
    return out
}

private fun bigrams(s: String): List<String> {
    val cs = codePoints(s)
    if (cs.size < 2) return listOf(s)
    return (0 until cs.size - 1).map { cs[it] + cs[it + 1] }
}

private fun hasToken(want: String, have: Set<String>, haveText: String): Boolean {
    if (want in have) return true
    if (!UNSPACED.containsMatchIn(want)) return false
    if (haveText.contains(want)) return true
    // A one-character difference in a long title still counts as the same title.
    val pairs = bigrams(want)
    if (pairs.size < 4) return false
    return pairs.count { haveText.contains(it) }.toDouble() / pairs.size >= 0.75
}

/** The wanted words the name does not show. Adjacent words count joined, as releases glue and split them. */
internal fun missingTokens(want: List<String>, have: List<String>): List<String> {
    val set = have.toSet()
    val haveText = have.joinToString("")
    if (want.joinToString("") == haveText) return emptyList()
    val joined = mutableSetOf<String>()
    for (i in 0 until have.size - 1) {
        joined.add(have[i] + have[i + 1])
        if (i + 2 < have.size) joined.add(have[i] + have[i + 1] + have[i + 2])
    }
    val covered = mutableSetOf<Int>()
    for (i in 0 until want.size - 1) {
        if (set.contains(want[i] + want[i + 1])) {
            covered.add(i)
            covered.add(i + 1)
        }
    }
    return want.filterIndexed { i, t -> i !in covered && !hasToken(t, set, haveText) && t !in joined }
}

/** 0 has every word, 1 lacks one word of a 3+ word query, 2 is the rest. */
private fun matchTier(want: List<String>, name: String): Int {
    if (want.isEmpty()) return 0
    val missing = missingTokens(want, titleTokens(name)).size
    if (missing == 0) return 0
    return if (missing == 1 && want.size >= 3) 1 else 2
}

// ---------------------------------------------------------------------------------------------
// Merge and sort (utils/search/aggregate.ts)
// ---------------------------------------------------------------------------------------------

/** A missing count ranks last, like RN's -Infinity. */
private fun rank(n: Int?): Int = n ?: Int.MIN_VALUE

private fun rank(n: Long?): Long = n ?: Long.MIN_VALUE

private fun priorityOf(priority: List<String>): (String) -> Int {
    val at = HashMap<String, Int>()
    priority.forEachIndexed { i, id -> if (!at.containsKey(id)) at[id] = i }
    return { id -> at[id] ?: Int.MAX_VALUE }
}

private val NAMED_ENTITIES = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to "\u00a0")
private val ENTITY = Regex("&(#[xX][0-9a-fA-F]+|#\\d+|[a-zA-Z]+);")

/** The numeric entities and the XML basics (utils/search/text.ts decodes the Latin-1 names too). */
internal fun decodeEntities(s: String): String =
    ENTITY.replace(s) { m ->
        val body = m.groupValues[1]
        if (body.startsWith("#")) {
            val code = if (body[1] == 'x' || body[1] == 'X') body.substring(2).toIntOrNull(16) else body.substring(1).toIntOrNull()
            if (code == null || code < 0 || code > 0x10ffff) m.value else String(Character.toChars(code))
        } else {
            NAMED_ENTITIES[body] ?: m.value
        }
    }

/**
 * Groups rows by info hash: the most shared row's fields, the best counts across the group, the
 * earliest date, and every provider that had it, in priority order.
 */
internal fun mergeResults(rows: List<SearchResult>, priority: List<String>): List<SearchResult> {
    val prio = priorityOf(priority)
    val groups = LinkedHashMap<String, MutableList<SearchResult>>()
    for (raw in rows) {
        val r = if (raw.name.contains("&")) raw.copy(name = decodeEntities(raw.name)) else raw
        groups.getOrPut(r.infoHash) { mutableListOf() }.add(r)
    }
    val out = mutableListOf<SearchResult>()
    for (g in groups.values) {
        val bySeeds =
            Comparator<SearchResult> { a, b ->
                val s = rank(b.seeders).compareTo(rank(a.seeders))
                if (s != 0) s else prio(a.providerId).compareTo(prio(b.providerId))
            }
        val ordered = g.sortedWith(bySeeds)
        val best = ordered.first()
        val sources = g.sortedBy { prio(it.providerId) }.map { it.providerId }.distinct()
        val seeds = g.mapNotNull { it.seeders }
        val leech = g.mapNotNull { it.leechers }
        val dates = g.mapNotNull { it.publishedAt }
        out.add(
            best.copy(
                seeders = seeds.maxOrNull(),
                leechers = leech.maxOrNull(),
                publishedAt = dates.minOrNull(),
                sizeBytes = best.sizeBytes ?: g.firstNotNullOfOrNull { it.sizeBytes },
                torrentUrl = best.torrentUrl ?: ordered.firstNotNullOfOrNull { it.torrentUrl },
                sources = sources,
            ),
        )
    }
    return out
}

private fun pickMax(a: Int?, b: Int?): Int? = if (a == null) b else if (b == null) a else max(a, b)

private fun pickMin(a: Long?, b: Long?): Long? = if (a == null) b else if (b == null) a else min(a, b)

/** Adds one provider's late rows to an existing merged list (after a solved check, say). */
internal fun mergeInto(existing: List<SearchResult>, rows: List<SearchResult>, priority: List<String>): List<SearchResult> {
    val prio = priorityOf(priority)
    val byHash = LinkedHashMap<String, SearchResult>()
    for (m in existing) byHash[m.infoHash] = m
    for (r in rows) {
        val m = byHash[r.infoHash]
        if (m == null) {
            byHash[r.infoHash] = r.copy(sources = listOf(r.providerId))
            continue
        }
        val sources = (m.sources + r.providerId).distinct().sortedBy { prio(it) }
        val better = rank(r.seeders) > rank(m.seeders)
        val base = if (better) r else m
        byHash[r.infoHash] =
            base.copy(
                seeders = pickMax(m.seeders, r.seeders),
                leechers = pickMax(m.leechers, r.leechers),
                publishedAt = pickMin(m.publishedAt, r.publishedAt),
                sizeBytes = m.sizeBytes ?: r.sizeBytes,
                torrentUrl = m.torrentUrl ?: r.torrentUrl,
                sources = sources,
            )
    }
    return byHash.values.toList()
}

/** The one place a name order is decided: case-insensitive, then the raw string so it is total. */
private fun compareNames(a: String, b: String): Int {
    val folded = a.lowercase(Locale.ROOT).compareTo(b.lowercase(Locale.ROOT))
    return if (folded != 0) folded else a.compareTo(b)
}

/**
 * Sorts a copy of the list. "best" puts rows that show every query word first; it demotes rows and
 * never drops them. RN compares names with localeCompare; Kotlin folds case and then compares.
 */
internal fun sortResults(list: List<SearchResult>, sort: SortKey = SortKey.BEST, query: String = ""): List<SearchResult> {
    val bySeeders = Comparator<SearchResult> { a, b -> rank(b.seeders).compareTo(rank(a.seeders)) }
    if (sort == SortKey.BEST) {
        val want = titleTokens(query)
        val tiers = list.associateWith { matchTier(want, it.name) }
        return list.sortedWith { a, b ->
            val t = tiers.getValue(a) - tiers.getValue(b)
            if (t != 0) t else bySeeders.compare(a, b)
        }
    }
    val cmp: Comparator<SearchResult> =
        when (sort) {
            SortKey.SEEDERS -> bySeeders
            SortKey.NEWEST -> Comparator { a, b ->
                val c = rank(b.publishedAt).compareTo(rank(a.publishedAt))
                if (c != 0) c else bySeeders.compare(a, b)
            }
            SortKey.SIZE -> Comparator { a, b ->
                val c = rank(b.sizeBytes).compareTo(rank(a.sizeBytes))
                if (c != 0) c else bySeeders.compare(a, b)
            }
            SortKey.NAME -> Comparator { a, b ->
                val c = compareNames(a.name, b.name)
                if (c != 0) c else bySeeders.compare(a, b)
            }
            SortKey.BEST -> bySeeders
        }
    return list.sortedWith(cmp)
}

// ---------------------------------------------------------------------------------------------
// Sources (components/search/meta.ts, utils/search/aggregate.ts)
// ---------------------------------------------------------------------------------------------

/** The built-in catalog plus the user's Torznab sources, by id. */
internal fun providerMap(prefs: SearchPrefs, catalog: List<ProviderInfo> = SEARCH_PROVIDERS): Map<String, ProviderInfo> {
    val out = LinkedHashMap<String, ProviderInfo>()
    for (p in catalog) out[p.id] = p
    for (t in prefs.torznab) {
        val id = "torznab:${t.id}"
        out[id] = ProviderInfo(id = id, name = t.name, categories = t.categories, nsfw = Category.ADULT in t.categories, custom = true)
    }
    return out
}

private fun effectiveCategories(p: ProviderInfo, prefs: SearchPrefs): List<Category> {
    val picked = prefs.useFor[p.id]
    var cats = if (picked != null) p.categories.filter { it in picked } else p.categories.toList()
    if (!prefs.adult) cats = cats.filter { it != Category.ADULT }
    return cats
}

/** Enabled providers that should receive a query in [category], in priority order. */
internal fun eligibleProviders(
    category: Category,
    prefs: SearchPrefs,
    catalog: List<ProviderInfo> = SEARCH_PROVIDERS,
    providers: Map<String, ProviderInfo> = providerMap(prefs, catalog),
): List<ProviderInfo> {
    val out = mutableListOf<ProviderInfo>()
    val seen = mutableSetOf<String>()
    for (id in prefs.enabled) {
        if (!seen.add(id)) continue
        val p = providers[id] ?: continue
        // Turned off by the source list: skipped until a later file turns it back on.
        if (p.turnedOff) continue
        if (p.nsfw && !prefs.adult) continue
        if (p.nsfw && category == Category.ALL && !prefs.adultInAll) continue
        if (category == Category.ADULT && !prefs.adult) continue
        val effective = effectiveCategories(p, prefs)
        if (if (category == Category.ALL) effective.isNotEmpty() else effective.contains(category)) out.add(p)
    }
    return out
}

/** Chips for the Search screen: All plus every category some enabled provider supports. */
internal fun availableCategories(
    prefs: SearchPrefs,
    catalog: List<ProviderInfo> = SEARCH_PROVIDERS,
    providers: Map<String, ProviderInfo> = providerMap(prefs, catalog),
): List<Category> {
    val out = mutableListOf(Category.ALL)
    for (c in Category.entries) {
        if (c == Category.ALL) continue
        if (c == Category.ADULT && !prefs.adult) continue
        if (eligibleProviders(c, prefs, catalog, providers).isNotEmpty()) out.add(c)
    }
    return out
}

/** The selected chip: the saved category when it is still offered, else All. */
internal fun selectedCategory(available: List<Category>, saved: Category): Category = if (saved in available) saved else Category.ALL

/** Sources that are off, can be turned on, and are not adult while adult results are off. */
internal fun countOffSources(providers: Collection<ProviderInfo>, enabled: List<String>, adult: Boolean): Int {
    val on = enabled.toSet()
    val seen = mutableSetOf<String>()
    var k = 0
    for (p in providers) {
        if (!seen.add(p.id)) continue
        if (p.id in on || p.turnedOff) continue
        val isAdult = p.nsfw || (p.categories.isNotEmpty() && p.categories.all { it == Category.ADULT })
        if (isAdult && !adult) continue
        k++
    }
    return k
}

/** Sources that returned results, most first: the choices for "show only one source". */
internal fun sourceCounts(update: SearchUpdate?): List<Pair<String, Int>> {
    val counts = LinkedHashMap<String, Int>()
    for (r in update?.results ?: emptyList()) for (id in r.sources) counts[id] = (counts[id] ?: 0) + 1
    return counts.entries.sortedByDescending { it.value }.map { it.key to it.value }
}

// ---------------------------------------------------------------------------------------------
// Result filtering and stable order (components/search/sharing.ts, stableOrder.ts)
// ---------------------------------------------------------------------------------------------

/** Unknown counts and sizes are never filtered out. */
internal fun passesResultFilter(r: SearchResult, hideDead: Boolean, size: SizeFilter = SizeFilter()): Boolean {
    if (hideDead && r.seeders == 0) return false
    val min = size.minBytes
    if (min != null && min > 0 && r.sizeBytes != null && r.sizeBytes < min) return false
    val max = size.maxBytes
    if (max != null && r.sizeBytes != null && r.sizeBytes > max) return false
    return true
}

/** How many rows from the top the user may have seen, from the furthest bottom edge reached. */
internal fun seenRowCount(highWaterPx: Float, minRowPx: Int = MIN_ROW_PX): Int {
    if (!highWaterPx.isFinite() || highWaterPx <= 0f || minRowPx <= 0) return 0
    return ceil(highWaterPx / minRowPx).toInt()
}

/**
 * Keeps the first [pinned] rows the user already saw in their slots, with their fresh objects,
 * and ranks everything else below them. With 0 pinned, or nothing ranked, this is [ranked].
 */
internal fun <T> stableOrder(previous: List<String>, ranked: List<T>, pinned: Int, keyOf: (T) -> String): List<T> {
    val count = min(max(0, pinned), previous.size)
    if (count == 0 || ranked.isEmpty()) return ranked
    val byKey = LinkedHashMap<String, T>()
    for (item in ranked) byKey[keyOf(item)] = item
    val head = mutableListOf<T>()
    val taken = mutableSetOf<String>()
    for (i in 0 until count) {
        val key = previous[i]
        val item = byKey[key]
        if (item != null && taken.add(key)) head.add(item)
    }
    if (head.isEmpty()) return ranked
    // Nothing moved: hand back the ranked list so a memoized caller sees no change.
    var same = true
    for (i in head.indices) {
        if (keyOf(ranked[i]) != keyOf(head[i])) {
            same = false
            break
        }
    }
    if (same) return ranked
    val tail = ranked.filter { keyOf(it) !in taken }
    return head + tail
}

// ---------------------------------------------------------------------------------------------
// The sources line (utils/search/answered.ts)
// ---------------------------------------------------------------------------------------------

internal data class SourceTally(val total: Int, val answered: Int, val needsCheck: Int, val failed: Int)

internal data class SourceLine(val text: String, val bad: Boolean)

internal fun tallySources(sources: List<SourceStatus>): SourceTally {
    var answered = 0
    var needsCheck = 0
    var failed = 0
    for (s in sources) {
        when {
            s.state.answered -> answered++
            s.state == SourceState.CHALLENGE -> needsCheck++
            s.state == SourceState.TIMEOUT || s.state == SourceState.ERROR || s.state == SourceState.BLOCKED -> failed++
        }
    }
    return SourceTally(sources.size, answered, needsCheck, failed)
}

/** "1 needs a quick check", "2 need a quick check · 1 didn't respond", or "" when all answered. */
internal fun unansweredNote(t: SourceTally): String {
    val parts = mutableListOf<String>()
    if (t.needsCheck > 0) parts.add(if (t.needsCheck == 1) "1 needs a quick check" else "${t.needsCheck} need a quick check")
    if (t.failed > 0) parts.add(if (t.failed == 1) "1 didn't respond" else "${t.failed} didn't respond")
    return parts.joinToString(" · ")
}

/** The line under the count: "12 of 14 sources", "No source answered", or null when all answered. */
internal fun sourcesLine(t: SourceTally): SourceLine? {
    if (t.total == 0 || t.answered >= t.total) return null
    if (t.answered == 0) return SourceLine(SearchCopy.noSourceAnswered, bad = true)
    return SourceLine(SearchCopy.answeredOf(t.answered, t.total), bad = false)
}

/** True when no source answered at all (and there was at least one). */
internal fun allFailed(t: SourceTally): Boolean = t.total > 0 && t.answered == 0 && t.needsCheck + t.failed == t.total

/** "84 results · 1 didn't respond"; "Stopped · " leads when the user stopped the search. */
internal fun resultsSummary(count: Int, t: SourceTally, stopped: Boolean): String {
    val base = "${if (stopped) "Stopped · " else ""}$count ${if (count == 1) "result" else "results"}"
    val note = unansweredNote(t)
    return if (note.isEmpty()) base else "$base · $note"
}

private const val REFUSED_MESSAGE = "This source refused the search"
private const val API_KEY_REFUSED_MESSAGE = "This source refused the search. Check its API key."
private val HTTP_5XX = Regex("^HTTP 5\\d\\d$")
private val NETWORK_WORDS = Regex("network|failed to fetch|offline|connection|dns|resolve|timed? ?out", RegexOption.IGNORE_CASE)

/** A plain reason a source did not answer, from the state and message the search already keeps. */
internal fun unansweredReason(s: SourceStatus): String {
    if (s.state == SourceState.TIMEOUT) return "Didn't answer in time"
    if (s.state == SourceState.BLOCKED) {
        return if (s.message == REFUSED_MESSAGE || s.message == API_KEY_REFUSED_MESSAGE) s.message ?: "Blocked by a bot check" else "Blocked by a bot check"
    }
    if (s.state == SourceState.CHALLENGE) return "Needs a quick check"
    val m = s.message.orEmpty()
    if (m == "Down for maintenance" || m == "Not answering right now") return m
    if (HTTP_5XX.matches(m)) return "Not answering right now"
    if (NETWORK_WORDS.containsMatchIn(m)) return "No connection"
    return "Didn't respond"
}

internal data class UnansweredSource(val providerId: String, val name: String, val reason: String)

/** The sources that did not answer, with their names and reasons, for the sheet behind the note. */
internal fun unansweredSources(sources: List<SourceStatus>, nameOf: (String) -> String): List<UnansweredSource> =
    sources
        .filter { it.state != SourceState.SEARCHING && !it.state.answered }
        .map { UnansweredSource(it.providerId, nameOf(it.providerId), unansweredReason(it)) }

/** Show the fix line when a source needs a check and the user has not closed it in the last 24 hours. */
internal fun shouldShowFixHint(now: Long, dismissedAt: Long, needsCheck: Int): Boolean {
    if (needsCheck <= 0) return false
    if (dismissedAt <= 0 || dismissedAt > now) return true
    return now - dismissedAt >= FIX_HINT_QUIET_MS
}

/** Providers that need a check after a search: the ones now behind one, plus earlier ones that did not answer. */
internal fun nextNeedsCheck(previous: List<String>, sources: List<SourceStatus>): List<String> {
    val behind = sources.filter { it.state == SourceState.CHALLENGE }.map { it.providerId }
    val answered = sources.filter { it.state.answered }.map { it.providerId }.toSet()
    return (previous.filter { it !in answered } + behind).distinct()
}

// ---------------------------------------------------------------------------------------------
// The list: a fix line after three rows (search.tsx)
// ---------------------------------------------------------------------------------------------

/** One row of the results list: a result, or the one fix line. */
internal sealed interface SearchListItem {
    data class Result(val result: SearchResult) : SearchListItem

    data object FixHint : SearchListItem
}

internal fun listItems(shown: List<SearchResult>, showFix: Boolean): List<SearchListItem> {
    val rows: List<SearchListItem> = shown.map { SearchListItem.Result(it) }
    if (!showFix || shown.isEmpty()) return rows
    return rows.take(FIX_AFTER) + SearchListItem.FixHint + rows.drop(FIX_AFTER)
}

// ---------------------------------------------------------------------------------------------
// Sharing words (components/search/sharing.ts)
// ---------------------------------------------------------------------------------------------

/** Zero or one person sharing: how fast it goes depends on the people sharing it. */
internal fun isLowShare(seeders: Int?): Boolean = seeders != null && seeders <= 1

/** Short badge for a row, or null when the result is healthy or the source gives no counts. */
internal fun sharingBadge(seeders: Int?): String? =
    when {
        seeders == null -> null
        seeders == 0 -> SearchCopy.zeroSeeders
        seeders == 1 -> SearchCopy.oneSeeder
        else -> null
    }

/** The preview's one line on what a badge means: the limit is the torrent's, never Maglev's. */
internal fun sharingHint(seeders: Int?): String? =
    when (seeders) {
        0 -> SearchCopy.noSeederHint
        1 -> SearchCopy.oneSeederHint
        else -> null
    }

/** "1,234": RN's toLocaleString('en-US') for counts. */
internal fun grouped(n: Int): String = String.format(Locale.US, "%,d", n)

/** "12 sharing, 3 downloading" for the preview and screen readers. */
internal fun sharingWords(seeders: Int?, leechers: Int?): String {
    if (seeders == null && leechers == null) return SearchCopy.sharingUnknown
    val sharing =
        when {
            seeders == null -> SearchCopy.sharingUnknown
            seeders == 0 -> SearchCopy.zeroSharing
            else -> SearchCopy.sharing(grouped(seeders))
        }
    return if (leechers == null) sharing else SearchCopy.sharingAndDownloading(sharing, grouped(leechers))
}

// ---------------------------------------------------------------------------------------------
// The row's kind (utils/search/mediaType.ts)
// ---------------------------------------------------------------------------------------------

internal enum class MediaKind { VIDEO, AUDIO, BOOK, APP, GAME, ARCHIVE, IMAGE, UNKNOWN }

private val KIND_BY_CATEGORY: Map<Category, MediaKind> =
    mapOf(
        Category.MOVIES to MediaKind.VIDEO,
        Category.TV to MediaKind.VIDEO,
        Category.ANIME to MediaKind.VIDEO,
        Category.ADULT to MediaKind.VIDEO,
        Category.MUSIC to MediaKind.AUDIO,
        Category.BOOKS to MediaKind.BOOK,
        Category.APPS to MediaKind.APP,
        Category.GAMES to MediaKind.GAME,
    )

private val KIND_RULES: List<Pair<MediaKind, Regex>> =
    listOf(
        MediaKind.GAME to Regex("\\b(repack|fitgirl|dodi|gog|codex|elamigos)\\b", RegexOption.IGNORE_CASE),
        MediaKind.APP to
            Regex(
                "\\b(ubuntu|debian|fedora|arch|mint|kali|manjaro|opensuse)\\b.*\\.iso\\b|\\.(apk|exe|msi|dmg|appimage)\\b|\\bappimage\\b",
                RegexOption.IGNORE_CASE,
            ),
        MediaKind.VIDEO to
            Regex(
                "\\b(2160p|1080p|720p|480p|4k|x264|x265|h\\.?264|h\\.?265|hevc|web-?dl|webrip|blu-?ray|bdrip|hdtv|s\\d{1,2}e\\d{1,3})\\b|\\.(mkv|mp4|avi)\\b",
                RegexOption.IGNORE_CASE,
            ),
        MediaKind.AUDIO to Regex("\\b(flac|mp3|aac|m4a|ogg|opus|discography|album)\\b", RegexOption.IGNORE_CASE),
        MediaKind.BOOK to Regex("\\b(epub|pdf|mobi|azw3|cbz|cbr|audiobook)\\b", RegexOption.IGNORE_CASE),
        MediaKind.APP to Regex("\\.iso\\b", RegexOption.IGNORE_CASE),
        MediaKind.ARCHIVE to Regex("\\b(zip|rar|7z|tar)\\b|\\.(tar\\.gz|tgz)\\b", RegexOption.IGNORE_CASE),
        MediaKind.IMAGE to Regex("\\b(jpg|jpeg|png|wallpapers?)\\b", RegexOption.IGNORE_CASE),
    )

/** The kind of file a result is, from its category first and its name second. */
internal fun mediaKind(category: Category?, name: String): MediaKind {
    KIND_BY_CATEGORY[category]?.let { return it }
    for ((kind, re) in KIND_RULES) if (re.containsMatchIn(name)) return kind
    return MediaKind.UNKNOWN
}

/** The icon tile's glyph for a kind (ResultRow KIND_ICON). */
internal fun mediaIcon(kind: MediaKind): String =
    when (kind) {
        MediaKind.VIDEO -> "file-video"
        MediaKind.AUDIO -> "file-audio"
        MediaKind.BOOK -> "file-doc"
        MediaKind.APP -> "file-app"
        MediaKind.GAME -> "file-disc"
        MediaKind.ARCHIVE -> "file-archive"
        MediaKind.IMAGE -> "file-image"
        MediaKind.UNKNOWN -> "file"
    }

/** Plain-English word for the row's accessibility label. */
internal fun mediaWord(kind: MediaKind): String =
    when (kind) {
        MediaKind.VIDEO -> "Video"
        MediaKind.AUDIO -> "Audio"
        MediaKind.BOOK -> "Book"
        MediaKind.APP -> "App"
        MediaKind.GAME -> "Game"
        MediaKind.ARCHIVE -> "Archive"
        MediaKind.IMAGE -> "Image"
        MediaKind.UNKNOWN -> "File"
    }

// ---------------------------------------------------------------------------------------------
// Small screen decisions
// ---------------------------------------------------------------------------------------------

/** Names of the sources behind a result when every one of them is flagged unsafe, else null. */
internal fun riskySources(sources: List<String>, providers: Map<String, ProviderInfo>, warnUnsafe: Boolean = true): List<String>? {
    if (!warnUnsafe || sources.isEmpty()) return null
    val names = mutableListOf<String>()
    for (id in sources) {
        val p = providers[id] ?: return null
        if (p.unsafeReason == null) return null
        names.add(p.name)
    }
    return names
}

/** Anything that changes what a search asks for restarts it; sort and recents do not (search.tsx searchKey). */
internal fun searchKeyOf(prefs: SearchPrefs): String =
    listOf(
        prefs.enabled.joinToString(","),
        prefs.useFor.entries.joinToString(";") { "${it.key}=${it.value.joinToString(",")}" },
        prefs.mirrorOverride.entries.joinToString(";") { "${it.key}=${it.value}" },
        prefs.adult.toString(),
        prefs.adultInAll.toString(),
        prefs.waitSeconds.toString(),
        prefs.limit.toString(),
        prefs.hideDead.toString(),
        prefs.torznab.joinToString(";") { "${it.id}:${it.name}:${it.url}:${it.categories.joinToString(",")}" },
    ).joinToString("|")
