package com.maglev.engine.ui.screens.search

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The Search screen's pure rules, against the RN sources they were ported from:
 * utils/search/{aggregate,answered,offSources,age,mediaType,match}.ts,
 * components/search/{stableOrder,sharing,meta}.ts and the decisions in app/(tabs)/search.tsx.
 */
class SearchLogicTest {
    private val now = 1_700_000_000_000L

    private fun row(
        hash: String,
        name: String = "Some.Release.1080p",
        provider: String = "knaben",
        seeders: Int? = 10,
        leechers: Int? = 2,
        size: Long? = 1_000_000_000L,
        at: Long? = now - 86_400_000L,
        category: Category? = null,
        sources: List<String> = emptyList(),
    ) = SearchResult(
        providerId = provider,
        name = name,
        infoHash = hash,
        magnet = "magnet:?xt=urn:btih:$hash",
        sizeBytes = size,
        seeders = seeders,
        leechers = leechers,
        publishedAt = at,
        category = category,
        sources = sources,
    )

    @Test
    fun `bytes read like the RN formatter`() {
        assertEquals("0 B", formatBytes(null))
        assertEquals("0 B", formatBytes(0))
        assertEquals("512 B", formatBytes(512))
        assertEquals("1.0 KB", formatBytes(1024))
        assertEquals("1.5 KB", formatBytes(1536))
        assertEquals("3.2 MB", formatBytes(3_355_443))
        assertEquals("412 MB", formatBytes(432_013_312))
        // 1023.6 MB would print as "1024 MB": it reads as 1.0 GB instead.
        assertEquals("1.0 GB", formatBytes((1023.6 * 1024 * 1024).toLong()))
    }

    @Test
    fun `ages are written out and empty when unknown`() {
        assertEquals("just now", formatAgeLong(now - 30_000, now))
        assertEquals("2 days ago", formatAgeLong(now - 2 * 86_400_000L, now))
        assertEquals("1 day ago", formatAgeLong(now - 86_400_000L, now))
        assertEquals("3 months ago", formatAgeLong(now - 95 * 86_400_000L, now))
        assertEquals("1 year ago", formatAgeLong(now - 365 * 86_400_000L, now))
        assertEquals("3 hours ago", formatAgeLong(now - 3 * 3_600_000L, now))
        assertEquals("", formatAgeLong(null, now))
        assertEquals("", formatAgeLong(now + 2 * 86_400_000L, now))
        assertEquals("2 d", formatAge(now - 2 * 86_400_000L, now))
        assertEquals("3 mo", formatAge(now - 95 * 86_400_000L, now))
        assertEquals("1 yr", formatAge(now - 365 * 86_400_000L, now))
    }

    @Test
    fun `title words fold accents, articles and apostrophes`() {
        assertEquals(listOf("schindlers", "list"), titleTokens("Schindler's List"))
        assertEquals(listOf("amelie"), titleTokens("Amélie"))
        assertEquals(emptyList<String>(), titleTokens("The a an")) // every token is an article
        assertEquals(listOf("oceans", "eleven"), titleTokens("Ocean.s.Eleven"))
        assertEquals(listOf("進撃の巨人"), titleTokens("進撃の巨人"))
    }

    @Test
    fun `missing words count joined neighbours`() {
        assertEquals(emptyList<String>(), missingTokens(listOf("prime", "time"), listOf("primetime")))
        assertEquals(emptyList<String>(), missingTokens(listOf("ubuntu"), listOf("ubuntu", "24", "04")))
        assertEquals(listOf("kali"), missingTokens(listOf("ubuntu", "kali"), listOf("ubuntu", "24", "04")))
    }

    @Test
    fun `the same hash from two sources is one row with the best counts`() {
        val rows =
            listOf(
                row("abc", provider = "nyaa", seeders = 5, leechers = 1, size = null, at = now - 1000),
                row("abc", provider = "knaben", seeders = 20, leechers = 3, size = 500, at = now - 2000),
                row("def", provider = "knaben", seeders = 7),
            )
        val merged = mergeResults(rows, listOf("knaben", "nyaa"))
        assertEquals(2, merged.size)
        val first = merged.first { it.infoHash == "abc" }
        assertEquals(20, first.seeders)
        assertEquals(3, first.leechers)
        assertEquals(now - 2000, first.publishedAt)
        assertEquals(500L, first.sizeBytes)
        assertEquals(listOf("knaben", "nyaa"), first.sources)
    }

    @Test
    fun `a late source merges into the existing list`() {
        val existing = listOf(row("abc", provider = "nyaa", seeders = 5, sources = listOf("nyaa")))
        val out = mergeInto(existing, listOf(row("abc", provider = "knaben", seeders = 9), row("def", provider = "knaben")), listOf("knaben", "nyaa"))
        assertEquals(2, out.size)
        assertEquals(9, out.first { it.infoHash == "abc" }.seeders)
        assertEquals(listOf("knaben", "nyaa"), out.first { it.infoHash == "abc" }.sources)
        assertEquals(listOf("knaben"), out.first { it.infoHash == "def" }.sources)
    }

    @Test
    fun `best match puts rows with every query word first, then the most shared`() {
        val list =
            listOf(
                row("a", name = "Ubuntu Server", seeders = 100),
                row("b", name = "Debian Netinst", seeders = 50),
                row("c", name = "Ubuntu Desktop", seeders = 10),
            )
        assertEquals(listOf("c", "a", "b"), sortResults(list, SortKey.BEST, "ubuntu desktop").map { it.infoHash })
    }

    @Test
    fun `every order keeps a stable tie and missing counts last`() {
        val list =
            listOf(
                row("a", seeders = null, size = null, at = null, name = "b"),
                row("b", seeders = 5, size = 10, at = 10, name = "A"),
                row("c", seeders = 5, size = 20, at = 20, name = "a"),
            )
        assertEquals(listOf("b", "c", "a"), sortResults(list, SortKey.SEEDERS).map { it.infoHash })
        assertEquals(listOf("c", "b", "a"), sortResults(list, SortKey.SIZE).map { it.infoHash })
        assertEquals(listOf("c", "b", "a"), sortResults(list, SortKey.NEWEST).map { it.infoHash })
        assertEquals(listOf("b", "c", "a"), sortResults(list, SortKey.NAME).map { it.infoHash })
    }

    @Test
    fun `a filter never drops an unknown count or size`() {
        assertFalse(passesResultFilter(row("a", seeders = 0), hideDead = true))
        assertTrue(passesResultFilter(row("a", seeders = null), hideDead = true))
        assertTrue(passesResultFilter(row("a", seeders = 1), hideDead = true))
        assertTrue(passesResultFilter(row("a", size = 300), hideDead = false, size = SizeFilter(minBytes = 200)))
        assertTrue(passesResultFilter(row("a", size = null), hideDead = false, size = SizeFilter(minBytes = 200)))
        assertFalse(passesResultFilter(row("a", size = 100), hideDead = false, size = SizeFilter(minBytes = 200)))
        assertFalse(passesResultFilter(row("a", size = 300), hideDead = false, size = SizeFilter(maxBytes = 200)))
        assertTrue(passesResultFilter(row("a", size = 200), hideDead = false, size = SizeFilter(minBytes = 200, maxBytes = 200)))
    }

    @Test
    fun `seen rows come from the high-water mark with the shortest row`() {
        assertEquals(0, seenRowCount(0f))
        assertEquals(0, seenRowCount(Float.NaN))
        assertEquals(1, seenRowCount(1f))
        assertEquals(1, seenRowCount(80f))
        assertEquals(2, seenRowCount(81f))
        assertEquals(12, seenRowCount(960f))
    }

    @Test
    fun `stable order pins the seen prefix and ranks the rest`() {
        val ranked = listOf(row("a"), row("b"), row("c"), row("d"))
        // Nothing pinned: the ranked list itself.
        assertTrue(ranked === stableOrder(emptyList(), ranked, 3) { it.infoHash })
        // b and c were on screen; a is new and ranks below them.
        val pinned = stableOrder(listOf("c", "b"), ranked, 2) { it.infoHash }
        assertEquals(listOf("c", "b", "a", "d"), pinned.map { it.infoHash })
        // A key that is gone drops out and the pinned prefix shrinks.
        assertEquals(listOf("b", "a", "c", "d"), stableOrder(listOf("zzz", "b"), ranked, 2) { it.infoHash }.map { it.infoHash })
    }

    @Test
    fun `the source tally and its lines`() {
        val sources =
            listOf(
                SourceStatus("a", SourceState.DONE, count = 4),
                SourceStatus("b", SourceState.EMPTY),
                SourceStatus("c", SourceState.CHALLENGE),
                SourceStatus("d", SourceState.TIMEOUT),
                SourceStatus("e", SourceState.ERROR, message = "HTTP 503"),
                SourceStatus("f", SourceState.SEARCHING),
            )
        val tally = tallySources(sources)
        assertEquals(SourceTally(total = 6, answered = 2, needsCheck = 1, failed = 2), tally)
        assertEquals("1 needs a quick check · 2 didn't respond", unansweredNote(tally))
        assertEquals(SourceLine("2 of 6 sources", bad = false), sourcesLine(tally))
        assertEquals("12 results · 1 needs a quick check · 2 didn't respond", resultsSummary(12, tally, stopped = false))
        assertEquals("Stopped · 1 result · 1 needs a quick check · 2 didn't respond", resultsSummary(1, tally, stopped = true))
        assertNull(sourcesLine(SourceTally(2, 2, 0, 0)))
        assertEquals(SourceLine("No source answered", bad = true), sourcesLine(SourceTally(2, 0, 1, 1)))
        assertTrue(allFailed(SourceTally(2, 0, 1, 1)))
        assertFalse(allFailed(tally))
    }

    @Test
    fun `an unanswered source gets a plain reason`() {
        assertEquals("Didn't answer in time", unansweredReason(SourceStatus("a", SourceState.TIMEOUT)))
        assertEquals("Needs a quick check", unansweredReason(SourceStatus("a", SourceState.CHALLENGE)))
        assertEquals("This source refused the search", unansweredReason(SourceStatus("a", SourceState.BLOCKED, message = "This source refused the search")))
        assertEquals("Blocked by a bot check", unansweredReason(SourceStatus("a", SourceState.BLOCKED, message = "nope")))
        assertEquals("Not answering right now", unansweredReason(SourceStatus("a", SourceState.ERROR, message = "HTTP 502")))
        assertEquals("No connection", unansweredReason(SourceStatus("a", SourceState.ERROR, message = "Failed to fetch")))
        assertEquals("Didn't respond", unansweredReason(SourceStatus("a", SourceState.ERROR, message = "Unexpected")))
    }

    @Test
    fun `unanswered rows name the source and skip the ones still searching`() {
        val rows =
            unansweredSources(
                listOf(
                    SourceStatus("a", SourceState.SEARCHING),
                    SourceStatus("b", SourceState.DONE),
                    SourceStatus("c", SourceState.TIMEOUT),
                ),
            ) { id -> "Name $id" }
        assertEquals(listOf(UnansweredSource("c", "Name c", "Didn't answer in time")), rows)
    }

    @Test
    fun `the fix line is hidden for a day after a dismiss`() {
        assertFalse(shouldShowFixHint(now, 0, 0))
        assertTrue(shouldShowFixHint(now, 0, 1))
        assertFalse(shouldShowFixHint(now, now - FIX_HINT_QUIET_MS + 1, 2))
        assertTrue(shouldShowFixHint(now, now - FIX_HINT_QUIET_MS, 2))
        assertFalse(shouldShowFixHint(now, now - 1000, 2))
        assertTrue(shouldShowFixHint(now, now + 1000, 2))
    }

    @Test
    fun `needs check keeps earlier misses and adds new challenges`() {
        val sources =
            listOf(
                SourceStatus("a", SourceState.CHALLENGE),
                SourceStatus("b", SourceState.DONE),
                SourceStatus("c", SourceState.ERROR),
            )
        assertEquals(listOf("a", "c"), nextNeedsCheck(listOf("a", "c"), sources))
        assertEquals(listOf("a"), nextNeedsCheck(emptyList(), listOf(SourceStatus("a", SourceState.CHALLENGE))))
    }

    private val catalog =
        listOf(
            ProviderInfo("one", "One", listOf(Category.MOVIES, Category.TV), enabledByDefault = true),
            ProviderInfo("two", "Two", listOf(Category.MUSIC), enabledByDefault = true),
            ProviderInfo("adult", "Adult", listOf(Category.ADULT), nsfw = true),
            ProviderInfo("off", "Off", listOf(Category.GAMES), turnedOff = true),
            ProviderInfo("apps", "Apps", listOf(Category.APPS)),
        )

    @Test
    fun `categories are All plus what an enabled source covers`() {
        val prefs = SearchPrefs(enabled = listOf("one", "two", "adult", "off", "apps"))
        assertEquals(listOf(Category.ALL, Category.MOVIES, Category.TV, Category.MUSIC, Category.APPS), availableCategories(prefs, catalog))
        // Adult is offered only with adult on.
        assertEquals(Category.ADULT, availableCategories(prefs.copy(adult = true), catalog).last())
        // All is always first and alone when nothing is on.
        assertEquals(listOf(Category.ALL), availableCategories(SearchPrefs(enabled = emptyList()), catalog))
        assertEquals(Category.ALL, selectedCategory(listOf(Category.ALL, Category.MOVIES), Category.GAMES))
        assertEquals(Category.MOVIES, selectedCategory(listOf(Category.ALL, Category.MOVIES), Category.MOVIES))
    }

    @Test
    fun `eligible sources follow priority, category, nsfw and the adult gate`() {
        val prefs = SearchPrefs(enabled = listOf("two", "one", "one", "adult", "off"))
        assertEquals(listOf("two", "one"), eligibleProviders(Category.ALL, prefs, catalog).map { it.id })
        assertEquals(listOf("one"), eligibleProviders(Category.TV, prefs, catalog).map { it.id })
        assertEquals(emptyList<String>(), eligibleProviders(Category.ADULT, prefs, catalog).map { it.id })
        // Adult on, adult in All off: the adult source waits for the Adult chip.
        assertEquals(listOf("two", "one"), eligibleProviders(Category.ALL, prefs.copy(adult = true), catalog).map { it.id })
        assertEquals(listOf("adult"), eligibleProviders(Category.ADULT, prefs.copy(adult = true), catalog).map { it.id })
        // adultInAll brings it into All, last, by the saved priority.
        assertEquals(listOf("two", "one", "adult"), eligibleProviders(Category.ALL, prefs.copy(adult = true, adultInAll = true), catalog).map { it.id })
        // useFor restricts what a source is asked for.
        assertEquals(listOf("two"), eligibleProviders(Category.MUSIC, prefs.copy(useFor = mapOf("one" to listOf(Category.TV))), catalog).map { it.id })
        // A source turned off by the list never runs.
        assertEquals(emptyList<String>(), eligibleProviders(Category.GAMES, prefs, catalog))
    }

    @Test
    fun `off sources count only ones that can be turned on and are not adult-gated`() {
        val providers = providerMap(SearchPrefs(enabled = listOf("one")), catalog).values
        // two, adult (gated), off (turned off), apps = two + apps.
        assertEquals(2, countOffSources(providers, listOf("one"), adult = false))
        assertEquals(3, countOffSources(providers, listOf("one"), adult = true))
        assertEquals(0, countOffSources(providers, listOf("one", "two", "adult", "off", "apps"), adult = false))
    }

    @Test
    fun `the fix line sits after three results`() {
        val shown = (1..5).map { row("h$it") }
        assertEquals(5, listItems(shown, showFix = false).size)
        val withFix = listItems(shown, showFix = true)
        assertEquals(FIX_AFTER, withFix.indexOf(SearchListItem.FixHint))
        assertEquals(6, withFix.size)
        assertTrue(listItems(emptyList(), showFix = true).isEmpty())
    }

    @Test
    fun `source counts order the source filter choices`() {
        val update =
            SearchUpdate(
                results =
                    listOf(
                        row("a", provider = "x", sources = listOf("x", "y")),
                        row("b", provider = "y", sources = listOf("y")),
                        row("c", provider = "z", sources = listOf("z")),
                    ),
                sources = emptyList(),
                done = true,
            )
        assertEquals(listOf("y" to 2, "x" to 1, "z" to 1), sourceCounts(update))
        assertEquals(emptyList<Pair<String, Int>>(), sourceCounts(null))
    }

    @Test
    fun `sharing words and hints`() {
        assertTrue(isLowShare(0))
        assertTrue(isLowShare(1))
        assertFalse(isLowShare(2))
        assertFalse(isLowShare(null))
        assertEquals("0 seeders", sharingBadge(0))
        assertEquals("Low seeders: 1", sharingBadge(1))
        assertNull(sharingBadge(4))
        assertNull(sharingBadge(null))
        assertEquals("12 sharing, 3 downloading", sharingWords(12, 3))
        assertEquals("Sharing count unknown", sharingWords(null, null))
        assertEquals("Sharing count unknown, 3 downloading", sharingWords(null, 3))
        assertEquals("0 sharing", sharingWords(0, null))
        assertEquals(SearchCopy.noSeederHint, sharingHint(0))
        assertEquals(SearchCopy.oneSeederHint, sharingHint(1))
        assertNull(sharingHint(2))
    }

    @Test
    fun `a result's kind comes from its category first, then its name`() {
        assertEquals(MediaKind.VIDEO, mediaKind(Category.MOVIES, "anything"))
        assertEquals(MediaKind.VIDEO, mediaKind(null, "Movie.2024.1080p.mkv"))
        assertEquals(MediaKind.AUDIO, mediaKind(null, "Album.flac"))
        assertEquals(MediaKind.BOOK, mediaKind(null, "book.epub"))
        assertEquals(MediaKind.GAME, mediaKind(null, "FitGirl repack"))
        assertEquals(MediaKind.APP, mediaKind(null, "app.apk"))
        assertEquals(MediaKind.ARCHIVE, mediaKind(null, "files.zip"))
        assertEquals(MediaKind.IMAGE, mediaKind(null, "wallpaper.png"))
        assertEquals(MediaKind.UNKNOWN, mediaKind(null, "something"))
        assertEquals("file-video", mediaIcon(MediaKind.VIDEO))
        assertEquals("Video", mediaWord(MediaKind.VIDEO))
    }

    @Test
    fun `a risk warning needs every source flagged`() {
        val providers =
            mapOf(
                "clean" to ProviderInfo("clean", "Clean", listOf(Category.MOVIES)),
                "bad" to ProviderInfo("bad", "Bad", listOf(Category.MOVIES), unsafeReason = "Fake uploads"),
            )
        assertNull(riskySources(listOf("clean"), providers))
        assertNull(riskySources(listOf("clean", "bad"), providers))
        assertNull(riskySources(listOf("unknown"), providers))
        assertNull(riskySources(emptyList(), providers))
        assertNull(riskySources(listOf("bad"), providers, warnUnsafe = false))
        assertEquals(listOf("Bad"), riskySources(listOf("bad"), providers))
    }

    @Test
    fun `the search key restarts on what a search asks for, not on sort`() {
        val prefs = SearchPrefs(enabled = listOf("a"), sort = SortKey.BEST, recents = listOf("x"))
        assertEquals(searchKeyOf(prefs), searchKeyOf(prefs.copy(sort = SortKey.SEEDERS, recents = emptyList())))
        assertFalse(searchKeyOf(prefs) == searchKeyOf(prefs.copy(enabled = listOf("a", "b"))))
        assertFalse(searchKeyOf(prefs) == searchKeyOf(prefs.copy(hideDead = false)))
        assertFalse(searchKeyOf(prefs) == searchKeyOf(prefs.copy(adult = true)))
    }
}
