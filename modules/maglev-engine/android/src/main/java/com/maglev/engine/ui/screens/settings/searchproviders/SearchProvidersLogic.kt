package com.maglev.engine.ui.screens.settings.searchproviders

import com.maglev.engine.ui.data.ProviderTest
import com.maglev.engine.ui.data.SourceListEntry
import com.maglev.engine.ui.screens.search.Category
import com.maglev.engine.ui.screens.search.ProviderInfo
import com.maglev.engine.ui.screens.search.SEARCH_PROVIDERS
import com.maglev.engine.ui.screens.search.SearchPrefs
import com.maglev.engine.ui.screens.search.TorznabConfig
import java.util.Locale

/**
 * The pure decisions of Settings · Search Providers, one for one with
 * app/settings/search-providers.tsx and its parts:
 *
 * - [allProviderInfo] is components/search/meta.ts allProviderInfo: the generated catalog with
 *   the signed source list's mirrors/warning/turned-off applied, then the user's Torznab entries.
 * - [checkList], [onList], [offList] and their shown filters are the screen's four lists.
 * - [coverage], [formatSeconds], [methodLine] and [providerNote] are the row's second line.
 * - [commitAddress], [toggledCategory] and [movedEnabled] are the sheet's edits.
 *
 * No Compose and no Android: the whole file runs in a JVM test against the same inputs the RN
 * screen computes from.
 */

/** The provider id prefix for a user Torznab entry: `torznab:<bare id>` (search/meta.ts). */
internal const val TORZNAB_PREFIX = "torznab:"

/** A row's second-line colour, the RN noteTone. */
internal enum class NoteTone { NORMAL, WARNING, DANGER, ACCENT }

/** The second line and its tone. */
internal data class ProviderNote(val text: String, val tone: NoteTone)

// --- The screen's option lists (app/settings/search-providers.tsx WAITS / LIMITS / RESULT_NAME_LINES) ---

internal val WAIT_CHOICES: List<ChipChoice<Int>> =
    listOf(ChipChoice(5, "5 s"), ChipChoice(8, "8 s"), ChipChoice(15, "15 s"))

internal val LIMIT_CHOICES: List<ChipChoice<Int>> =
    listOf(ChipChoice(25, "25"), ChipChoice(50, "50"), ChipChoice(100, "100"))

internal val RESULT_NAME_LINE_CHOICES: List<ChipChoice<Int>> =
    listOf(ChipChoice(1, "1"), ChipChoice(2, "2"), ChipChoice(3, "3"), ChipChoice(0, "Full name"))

/** Torznab entries default to every category except adult; the user narrows it per source. */
internal val TORZNAB_DEFAULT_CATEGORIES: List<Category> =
    listOf(
        Category.MOVIES,
        Category.TV,
        Category.ANIME,
        Category.MUSIC,
        Category.APPS,
        Category.GAMES,
        Category.BOOKS,
        Category.OTHER,
    )

// --- The catalog: built-ins with the source list applied, then the user's Torznab entries ---

/** The two-letter monogram a Torznab entry shows when its name has no letters: "TZ". */
internal fun torznabAbbr(name: String): String {
    val cleaned = name.filter { it.code < 128 && it.isLetterOrDigit() }
    return cleaned.take(2).uppercase().ifEmpty { "TZ" }
}

/**
 * The catalog entry with the signed source list applied (utils/lists/store.ts applyListOverrides
 * plus listDisabled): its mirrors replace the built-in ones, its warning replaces or clears the
 * built-in one, and `enabled: false` turns the source off with its note.
 */
internal fun applyListOverrides(provider: ProviderInfo, entry: SourceListEntry?): ProviderInfo {
    if (entry == null) return provider
    var out = provider
    if (entry.mirrors != null) out = out.copy(mirrors = entry.mirrors)
    if (entry.unsafeReasonSet) out = out.copy(unsafeReason = entry.unsafeReason)
    if (entry.enabled == false) out = out.copy(turnedOff = true, turnedOffNote = entry.note)
    return out
}

/**
 * Built-in providers followed by the user's Torznab indexers, in the RN order. [catalog] is the
 * generated SEARCH_PROVIDERS; [lists] is the applied source list (empty when there is none).
 */
internal fun allProviderInfo(
    prefs: SearchPrefs,
    catalog: List<ProviderInfo> = SEARCH_PROVIDERS,
    lists: Map<String, SourceListEntry> = emptyMap(),
): List<ProviderInfo> {
    val custom =
        prefs.torznab.map { t ->
            ProviderInfo(
                id = TORZNAB_PREFIX + t.id,
                name = t.name,
                categories = t.categories,
                nsfw = Category.ADULT in t.categories,
                custom = true,
                abbr = torznabAbbr(t.name),
                method = "torznab",
                mirrors = listOf(t.url),
            )
        }
    return catalog.map { applyListOverrides(it, lists[it.id]) } + custom
}

/** Sources that last sat behind a Cloudflare check: on, not turned off, with a solver page. */
internal fun checkList(all: List<ProviderInfo>, prefs: SearchPrefs): List<ProviderInfo> =
    prefs.needsCheck
        .mapNotNull { id -> all.firstOrNull { it.id == id } }
        .filter { it.id in prefs.enabled && !it.turnedOff && it.cloudflareSolverUrl != null }

/** The On rows, in the saved priority order, without the ones in the check section. */
internal fun onList(all: List<ProviderInfo>, prefs: SearchPrefs, checkIds: Set<String>): List<ProviderInfo> =
    prefs.enabled
        .filter { it !in checkIds }
        .mapNotNull { id -> all.firstOrNull { it.id == id } }
        .filter { !it.turnedOff }

/** The Off rows: not on, or turned off, and hidden unless adult sources are shown. */
internal fun offList(all: List<ProviderInfo>, prefs: SearchPrefs): List<ProviderInfo> =
    all.filter { (it.id !in prefs.enabled || it.turnedOff) && (prefs.adult || !it.nsfw) }

/** True when a source with these categories should show under [filter] (utils/search/providerFilter.ts). */
internal fun providerCovers(provider: ProviderInfo, filter: Category): Boolean =
    filter == Category.ALL || Category.ALL in provider.categories || filter in provider.categories

/** The category chips, in the RN order; Adult only with adult sources shown. */
internal fun categoryOptions(prefs: SearchPrefs): List<Category> =
    Category.entries.filter { it != Category.ADULT || prefs.adult }

/** The 1-based priority of a source in the On list, or null when it is not on. */
internal fun enabledPosition(prefs: SearchPrefs, id: String): Int? = prefs.enabled.indexOf(id).takeIf { it >= 0 }?.plus(1)

/** "On · N": the On rows plus the sources needing a check. */
internal fun onSectionCount(on: List<ProviderInfo>, check: List<ProviderInfo>): Int = on.size + check.size

/** Which empty block the On card shows, if any. */
internal enum class SourcesEmpty { NONE_ON, NONE_COVER }

internal fun sourcesEmpty(on: List<ProviderInfo>, shownOn: List<ProviderInfo>): SourcesEmpty? =
    when {
        on.isEmpty() -> SourcesEmpty.NONE_ON
        shownOn.isEmpty() -> SourcesEmpty.NONE_COVER
        else -> null
    }

// --- A row's line and the sheet's copy ---

/** Short plain-English summary of what a source covers (search/meta.ts coverage). */
internal fun coverage(provider: ProviderInfo): String {
    val cats = provider.categories.filter { it != Category.ALL }
    if (cats.isEmpty()) return "Everything else"
    val nonAdult = cats.filter { it != Category.ADULT }
    if (nonAdult.size >= 8) return "Everything"
    if (nonAdult.isEmpty()) return "Adult"
    val shown = nonAdult.take(3).map(SearchProvidersCopy::categoryLabel)
    return if (nonAdult.size > 3) shown.joinToString(", ") + " and more" else shown.joinToString(", ")
}

/** "0.8 s": one decimal, a dot as the decimal separator in every language, as RN's toFixed. */
internal fun formatSeconds(ms: Long): String = String.format(Locale.US, "%.1f s", ms / 1000.0)

/** The sheet's subtitle for how a source answers (search/meta.ts methodLine). */
internal fun methodLine(method: String): String =
    when (method) {
        "json" -> SearchProvidersCopy.methodJson
        "rss" -> SearchProvidersCopy.methodRss
        "html" -> SearchProvidersCopy.methodHtml
        "torznab" -> SearchProvidersCopy.methodTorznab
        else -> method
    }

/**
 * The row's second line: the source list's note first, then a failed test, then the unsafe
 * warning, then the coverage (with the last test's speed when it answered).
 */
internal fun providerNote(provider: ProviderInfo, test: ProviderTest?): ProviderNote {
    if (provider.turnedOff) {
        val note = provider.turnedOffNote
        return ProviderNote(
            if (!note.isNullOrEmpty()) SearchProvidersCopy.turnedOffWithNote(note) else SearchProvidersCopy.turnedOff,
            NoteTone.WARNING,
        )
    }
    if (test != null && !test.ok) return ProviderNote(SearchProvidersCopy.noteNotResponding(coverage(provider)), NoteTone.DANGER)
    provider.unsafeReason?.let { return ProviderNote(it, NoteTone.WARNING) }
    return ProviderNote(
        if (test?.ok == true) SearchProvidersCopy.noteAnsweredIn(coverage(provider), formatSeconds(test.ms)) else coverage(provider),
        NoteTone.NORMAL,
    )
}

// --- Edits the screen saves through SearchStore ---

/** The saved source list with [id] switched on (appended once) or off. */
internal fun withEnabled(enabled: List<String>, id: String, on: Boolean): List<String> =
    if (on) {
        if (id in enabled) enabled else enabled + id
    } else {
        enabled.filter { it != id }
    }

/** The list with [id] swapped with its neighbour; unchanged at either end. */
internal fun movedEnabled(enabled: List<String>, id: String, delta: Int): List<String> {
    val i = enabled.indexOf(id)
    val j = i + delta
    if (i < 0 || j < 0 || j >= enabled.size) return enabled
    return enabled.toMutableList().also {
        it[i] = enabled[j]
        it[j] = enabled[i]
    }
}

/** The prefs with one Torznab entry added (and switched on), the id being its bare uuid. */
internal fun withTorznab(prefs: SearchPrefs, id: String, name: String, url: String, categories: List<Category>): SearchPrefs =
    prefs.copy(
        torznab = prefs.torznab + TorznabConfig(id, name, url, categories),
        enabled = prefs.enabled + (TORZNAB_PREFIX + id),
    )

/** The prefs with one Torznab entry gone: its source, its On entry and its per-source categories. */
internal fun withoutTorznab(prefs: SearchPrefs, providerId: String): SearchPrefs {
    val bare = providerId.removePrefix(TORZNAB_PREFIX)
    return prefs.copy(
        torznab = prefs.torznab.filter { it.id != bare },
        enabled = prefs.enabled.filter { it != providerId },
        useFor = prefs.useFor - providerId,
    )
}

/** The categories the sheet lets the user choose for a source: no "all", Adult only when shown. */
internal fun selectableCategories(provider: ProviderInfo, adult: Boolean): List<Category> =
    provider.categories.filter { it != Category.ALL && (it != Category.ADULT || adult) }

/** The categories in use for a source: the saved restriction, or all its selectable ones. */
internal fun chosenCategories(prefs: SearchPrefs, provider: ProviderInfo, adult: Boolean): List<Category> {
    val cats = selectableCategories(provider, adult)
    val selected = prefs.useFor[provider.id] ?: cats
    return cats.filter { it in selected }
}

/** A category chip tapped: at least one category always stays on. */
internal fun toggledCategory(cats: List<Category>, chosen: List<Category>, category: Category): List<Category> {
    val on = category in chosen
    if (on && chosen.size == 1) return chosen
    return if (on) chosen - category else cats.filter { it in chosen || it == category }
}

/** What to save for a choice: null (drop the restriction) when every category is chosen. */
internal fun useForPatch(cats: List<Category>, chosen: List<Category>): List<Category>? = if (chosen.size == cats.size) null else chosen

// --- The address field ---

/** An address without its scheme and trailing slash (ProviderSheet stripScheme). */
internal fun stripScheme(raw: String): String = raw.replace(Regex("^https?://", RegexOption.IGNORE_CASE), "").trimEnd('/')

/** The built-in address when the user saved no mirror. */
internal fun defaultAddress(provider: ProviderInfo): String = stripScheme(provider.mirrors.firstOrNull().orEmpty())

/** The saved override (a Torznab entry's own address is its mirror), stripped for the field. */
internal fun addressValue(provider: ProviderInfo, prefs: SearchPrefs): String =
    stripScheme(if (provider.custom) provider.mirrors.firstOrNull().orEmpty() else prefs.mirrorOverride[provider.id].orEmpty())

/** What the field shows when the sheet opens: the saved value, else the default. */
internal fun initialAddress(provider: ProviderInfo, prefs: SearchPrefs): String =
    addressValue(provider, prefs).ifEmpty { defaultAddress(provider) }

/** The user typed the built-in address (or cleared it): no override is saved. */
internal fun isDefaultAddress(raw: String, defaultAddr: String): Boolean = stripScheme(raw.trim()) == defaultAddr

/** A typed address with a scheme and no trailing slash, or null when it is empty. */
internal fun normalizedAddress(raw: String): String? {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return null
    val withScheme = if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(trimmed)) trimmed else "https://$trimmed"
    return withScheme.trimEnd('/')
}

/**
 * What Done/commit does with the typed address: [save] is the override to write (null: write
 * nothing), [clear] asks to drop the saved override, and [reset] says the field goes back to the
 * saved value or the default.
 */
internal data class AddressCommit(val save: String? = null, val clear: Boolean = false, val reset: Boolean = true)

internal fun commitAddress(raw: String, custom: Boolean, defaultAddr: String): AddressCommit {
    val trimmed = raw.trim()
    if (trimmed.isEmpty() || (!custom && isDefaultAddress(trimmed, defaultAddr))) {
        return if (custom) AddressCommit(reset = true) else AddressCommit(clear = true, reset = true)
    }
    return AddressCommit(save = normalizedAddress(trimmed), reset = false)
}

// --- The Torznab sheet ---

/** The same check as TorznabSheet validUrl: a scheme, a host and no spaces. */
internal fun validIndexerUrl(raw: String): Boolean = Regex("^https?://[^\\s/]+\\.?[^\\s]*$", RegexOption.IGNORE_CASE).matches(raw)

/** The address as saved: trimmed, without trailing slashes. */
internal fun cleanIndexerUrl(raw: String): String = raw.trim().trimEnd('/')

/** The Add button works only with a name, a valid address and a key. */
internal fun torznabReady(name: String, url: String, apiKey: String): Boolean =
    name.trim().isNotEmpty() && validIndexerUrl(cleanIndexerUrl(url)) && apiKey.trim().isNotEmpty()

// --- The Cloudflare check (utils/search/challenge.ts, pure) ---

/** The cf_clearance value in a cookie header, or null. */
internal fun clearanceValue(cookies: String): String? =
    Regex("(?:^|;\\s*)cf_clearance=([^;]*)").find(cookies)?.groupValues?.get(1)?.takeIf { it.isNotEmpty() }

/** True when a loaded page is still Cloudflare's check (title "Just a moment..." / "Attention Required"). */
internal fun isCheckPageTitle(title: String): Boolean =
    Regex("^\\s*(just a moment|attention required)", RegexOption.IGNORE_CASE).containsMatchIn(title)

/**
 * Whether the check sheet may close: a cf_clearance different from the one the jar held when the
 * sheet opened, once the page is no longer the check page. True means a new clearance.
 */
internal fun solveVerdict(cookies: String, before: String?, onCheckPage: Boolean?): Boolean {
    val now = clearanceValue(cookies) ?: return false
    if (now == before) return false
    return onCheckPage == false
}

/** The host part of a URL, lowercase; empty when it does not parse. */
internal fun hostOf(url: String): String =
    Regex("^[a-z][a-z0-9+.-]*://(?:[^/?#@]*@)?([^/?#:]+)", RegexOption.IGNORE_CASE)
        .find(url.trim())
        ?.groupValues
        ?.get(1)
        ?.lowercase()
        .orEmpty()
