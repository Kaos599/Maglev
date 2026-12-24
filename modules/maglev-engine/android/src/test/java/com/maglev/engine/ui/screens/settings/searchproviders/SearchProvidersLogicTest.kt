package com.maglev.engine.ui.screens.settings.searchproviders

import com.maglev.engine.ui.data.ProviderTest
import com.maglev.engine.ui.data.SourceListEntry
import com.maglev.engine.ui.data.parseSourceLists
import com.maglev.engine.ui.data.torznabKeyName
import com.maglev.engine.ui.screens.search.Category
import com.maglev.engine.ui.screens.search.ProviderInfo
import com.maglev.engine.ui.screens.search.SearchPrefs
import com.maglev.engine.ui.screens.search.TorznabConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Settings › Search Providers' pure decisions against the RN screen: the catalog with the
 * source list and Torznab entries, the four lists, coverage and notes, the sheet edits, the
 * address field, the Torznab checks and the Cloudflare verdict.
 */
class SearchProvidersLogicTest {
    private val catalog =
        listOf(
            ProviderInfo(id = "alpha", name = "Alpha", categories = listOf(Category.MOVIES, Category.TV), enabledByDefault = true, abbr = "AL", method = "json", mirrors = listOf("https://alpha.example")),
            ProviderInfo(id = "beta", name = "Beta", categories = listOf(Category.OTHER), abbr = "BE", method = "rss", mirrors = listOf("https://beta.example")),
            ProviderInfo(id = "adult", name = "Adult", categories = listOf(Category.ADULT), nsfw = true, abbr = "AD", method = "html"),
            ProviderInfo(id = "cf", name = "Cloudy", categories = listOf(Category.BOOKS), abbr = "CF", cloudflareSolverUrl = "https://cf.example"),
        )

    private fun prefs(
        enabled: List<String> = listOf("alpha"),
        needsCheck: List<String> = emptyList(),
        torznab: List<TorznabConfig> = emptyList(),
    ) = SearchPrefs(
        enabled = enabled,
        needsCheck = needsCheck,
        torznab = torznab,
        adult = false,
        adultInAll = false,
        trustedUploadersOnly = true,
        warnUnsafe = true,
        waitSeconds = 8,
        limit = 50,
        hideDead = true,
        resultNameLines = 2,
    )

    @Test
    fun `built-ins keep the catalog order and Torznab entries follow`() {
        val p = prefs(torznab = listOf(TorznabConfig("x1", "My Jackett", "https://jackett.example", listOf(Category.MOVIES))))
        val all = allProviderInfo(p, catalog)
        assertEquals(listOf("alpha", "beta", "adult", "cf", "torznab:x1"), all.map { it.id })
        val custom = all.last()
        assertTrue(custom.custom)
        assertEquals("My Jackett", custom.name)
        assertEquals("MY", custom.abbr)
        assertEquals("torznab", custom.method)
        assertEquals(listOf("https://jackett.example"), custom.mirrors)
        assertFalse(custom.nsfw)
    }

    @Test
    fun `a Torznab entry with Adult categories is nsfw and has a fallback monogram`() {
        val all = allProviderInfo(prefs(torznab = listOf(TorznabConfig("x", "!!", "https://j.example", listOf(Category.ADULT)))), catalog)
        assertTrue(all.last().nsfw)
        assertEquals("TZ", all.last().abbr)
    }

    @Test
    fun `the source list replaces mirrors, clears or replaces the warning and turns a source off`() {
        val p = catalog[0].copy(unsafeReason = "Built-in warning")
        val replaced = applyListOverrides(p, SourceListEntry(mirrors = listOf("https://mirror.example")))
        assertEquals(listOf("https://mirror.example"), replaced.mirrors)
        assertEquals("Built-in warning", replaced.unsafeReason)
        val cleared = applyListOverrides(p, SourceListEntry(unsafeReasonSet = true, unsafeReason = null))
        assertNull(cleared.unsafeReason)
        val off = applyListOverrides(p, SourceListEntry(enabled = false, note = "The site is down"))
        assertTrue(off.turnedOff)
        assertEquals("The site is down", off.turnedOffNote)
        assertEquals(p, applyListOverrides(p, null))
    }

    @Test
    fun `the list payload is read tolerantly`() {
        val raw = """{"sourcesFile":{"schema":1,"serial":3,"sources":{"alpha":{"mirrors":["https://m.example"],"enabled":false,"note":"Gone"},"beta":{"unsafeReason":null},"gamma":"bad"}}}"""
        val lists = parseSourceLists(raw)
        assertEquals(setOf("alpha", "beta"), lists.keys)
        assertEquals(listOf("https://m.example"), lists["alpha"]!!.mirrors)
        assertEquals(false, lists["alpha"]!!.enabled)
        assertEquals("Gone", lists["alpha"]!!.note)
        assertTrue(lists["beta"]!!.unsafeReasonSet)
        assertNull(lists["beta"]!!.unsafeReason)
        assertTrue(parseSourceLists("not json").isEmpty())
        assertTrue(parseSourceLists(null).isEmpty())
    }

    @Test
    fun `the check list is on, not turned off and has a solver page`() {
        val all = allProviderInfo(prefs(enabled = listOf("cf", "alpha")), catalog).toMutableList()
        val check = checkList(all, prefs(enabled = listOf("cf", "alpha"), needsCheck = listOf("cf", "alpha", "beta")))
        assertEquals(listOf("cf"), check.map { it.id })
        val turnedOff = all.map { if (it.id == "cf") it.copy(turnedOff = true) else it }
        assertTrue(checkList(turnedOff, prefs(enabled = listOf("cf"), needsCheck = listOf("cf"))).isEmpty())
    }

    @Test
    fun `the On list keeps the saved order and skips the check section and turned-off sources`() {
        val all = allProviderInfo(prefs(enabled = listOf("beta", "cf", "alpha")), catalog)
        val on = onList(all, prefs(enabled = listOf("beta", "cf", "alpha")), setOf("cf"))
        assertEquals(listOf("beta", "alpha"), on.map { it.id })
        val withOff = all.map { if (it.id == "beta") it.copy(turnedOff = true) else it }
        assertEquals(listOf("alpha"), onList(withOff, prefs(enabled = listOf("beta", "alpha")), emptySet()).map { it.id })
    }

    @Test
    fun `the Off list hides adult sources unless they are shown`() {
        val all = allProviderInfo(prefs(enabled = listOf("alpha")), catalog)
        assertEquals(listOf("beta", "cf"), offList(all, prefs(enabled = listOf("alpha"))).map { it.id })
        val adult = prefs(enabled = listOf("alpha")).copy(adult = true)
        assertEquals(listOf("beta", "adult", "cf"), offList(all, adult).map { it.id })
    }

    @Test
    fun `a category filter keeps general sources and the chosen category`() {
        assertTrue(providerCovers(catalog[0], Category.ALL))
        assertTrue(providerCovers(catalog[1], Category.MOVIES).not())
        assertTrue(providerCovers(catalog[1], Category.OTHER))
        val general = catalog[1].copy(categories = listOf(Category.ALL))
        assertTrue(providerCovers(general, Category.BOOKS))
    }

    @Test
    fun `coverage reads like the RN line`() {
        assertEquals("Movies, TV", coverage(catalog[0]))
        assertEquals("Everything else", coverage(catalog[1].copy(categories = listOf(Category.ALL))))
        assertEquals("Adult", coverage(catalog[2]))
        assertEquals(
            "Everything",
            coverage(
                catalog[0].copy(
                    categories = listOf(Category.MOVIES, Category.TV, Category.ANIME, Category.MUSIC, Category.APPS, Category.GAMES, Category.BOOKS, Category.OTHER),
                ),
            ),
        )
        assertEquals(
            "Movies, TV, Anime and more",
            coverage(catalog[0].copy(categories = listOf(Category.MOVIES, Category.TV, Category.ANIME, Category.MUSIC))),
        )
    }

    @Test
    fun `seconds always use a dot`() {
        assertEquals("0.8 s", formatSeconds(812))
        assertEquals("1.0 s", formatSeconds(1000))
        assertEquals("12.3 s", formatSeconds(12345))
    }

    @Test
    fun `the method line names how a source answers`() {
        assertEquals("JSON API", methodLine("json"))
        assertEquals("RSS feed", methodLine("rss"))
        assertEquals("Web page, read directly", methodLine("html"))
        assertEquals("Torznab indexer", methodLine("torznab"))
    }

    @Test
    fun `the note is the list, the test, the warning then the coverage`() {
        val base = catalog[0]
        assertEquals(ProviderNote("Movies, TV", NoteTone.NORMAL), providerNote(base, null))
        assertEquals(ProviderNote("Movies, TV · 0.8 s", NoteTone.NORMAL), providerNote(base, ProviderTest(ok = true, ms = 812)))
        assertEquals(ProviderNote("Movies, TV · not responding", NoteTone.DANGER), providerNote(base, ProviderTest(ok = false, ms = 0, message = "Timeout")))
        assertEquals(
            ProviderNote("Turned off by Maglev. The site is down", NoteTone.WARNING),
            providerNote(base.copy(turnedOff = true, turnedOffNote = "The site is down"), null),
        )
        assertEquals(ProviderNote("Turned off by Maglev", NoteTone.WARNING), providerNote(base.copy(turnedOff = true), null))
        assertEquals(ProviderNote("Risky uploads", NoteTone.WARNING), providerNote(base.copy(unsafeReason = "Risky uploads"), ProviderTest(ok = true, ms = 100)))
    }

    @Test
    fun `the category chips drop Adult until adult sources are shown`() {
        assertEquals(listOf(Category.ALL, Category.MOVIES, Category.TV, Category.ANIME, Category.MUSIC, Category.APPS, Category.GAMES, Category.BOOKS, Category.OTHER), categoryOptions(prefs()))
        assertEquals(Category.entries, categoryOptions(prefs().copy(adult = true)))
    }

    @Test
    fun `a category chip tap keeps at least one and keeps the catalog order`() {
        val cats = listOf(Category.MOVIES, Category.TV, Category.BOOKS)
        assertEquals(setOf(Category.MOVIES, Category.BOOKS), toggledCategory(cats, listOf(Category.MOVIES, Category.TV), Category.TV).toSet())
        assertEquals(listOf(Category.MOVIES), toggledCategory(cats, listOf(Category.MOVIES), Category.MOVIES))
        assertEquals(listOf(Category.MOVIES, Category.TV, Category.BOOKS), toggledCategory(cats, listOf(Category.MOVIES, Category.BOOKS), Category.TV))
        assertNull(useForPatch(cats, cats))
        assertEquals(listOf(Category.MOVIES), useForPatch(cats, listOf(Category.MOVIES)))
    }

    @Test
    fun `the saved category restriction is filtered to the selectable ones`() {
        val p = catalog[0]
        assertEquals(listOf(Category.MOVIES), chosenCategories(prefs().copy(useFor = mapOf("alpha" to listOf(Category.MOVIES, Category.BOOKS))), p, adult = false))
        assertEquals(listOf(Category.MOVIES, Category.TV), chosenCategories(prefs(), p, adult = false))
    }

    @Test
    fun `the enabled edit adds once and removes`() {
        assertEquals(listOf("a", "b"), withEnabled(listOf("a"), "b", true))
        assertEquals(listOf("a"), withEnabled(listOf("a"), "a", true))
        assertEquals(listOf("b"), withEnabled(listOf("a", "b"), "a", false))
    }

    @Test
    fun `move swaps with a neighbour and stops at the ends`() {
        val list = listOf("a", "b", "c")
        assertEquals(listOf("b", "a", "c"), movedEnabled(list, "a", 1))
        assertEquals(listOf("a", "c", "b"), movedEnabled(list, "b", 1))
        assertEquals(list, movedEnabled(list, "a", -1))
        assertEquals(list, movedEnabled(list, "c", 1))
        assertEquals(list, movedEnabled(list, "missing", 1))
    }

    @Test
    fun `adding and removing a Torznab entry touches its source, On entry and categories`() {
        val added = withTorznab(prefs(enabled = listOf("alpha")), "x1", "Jackett", "https://j.example", listOf(Category.MOVIES))
        assertEquals(listOf(TorznabConfig("x1", "Jackett", "https://j.example", listOf(Category.MOVIES))), added.torznab)
        assertEquals(listOf("alpha", "torznab:x1"), added.enabled)
        val removed = withoutTorznab(added.copy(useFor = mapOf("torznab:x1" to listOf(Category.MOVIES), "alpha" to listOf(Category.TV))), "torznab:x1")
        assertTrue(removed.torznab.isEmpty())
        assertEquals(listOf("alpha"), removed.enabled)
        assertEquals(mapOf("alpha" to listOf(Category.TV)), removed.useFor)
    }

    @Test
    fun `the address field shows the saved mirror, else the built-in address`() {
        assertEquals("alpha.example", initialAddress(catalog[0], prefs()))
        assertEquals("my.mirror.example", initialAddress(catalog[0], prefs().copy(mirrorOverride = mapOf("alpha" to "https://my.mirror.example/"))))
        assertEquals("https://j.example", initialAddress(allProviderInfo(prefs(torznab = listOf(TorznabConfig("x", "J", "https://j.example", emptyList()))), catalog).last(), prefs()))
    }

    @Test
    fun `committing the default address drops the override, a real one is saved with a scheme`() {
        assertEquals(AddressCommit(clear = true, reset = true), commitAddress("alpha.example", custom = false, defaultAddr = "alpha.example"))
        assertEquals(AddressCommit(clear = true, reset = true), commitAddress("  ", custom = false, defaultAddr = "alpha.example"))
        assertEquals(AddressCommit(reset = true), commitAddress("  ", custom = true, defaultAddr = ""))
        assertEquals(AddressCommit(save = "https://typed.example"), commitAddress("typed.example/", custom = false, defaultAddr = "alpha.example"))
        assertEquals(AddressCommit(save = "http://typed.example"), commitAddress("http://typed.example///", custom = false, defaultAddr = "alpha.example"))
    }

    @Test
    fun `the Torznab form needs a name, an http address and a key`() {
        assertTrue(validIndexerUrl("http://192.168.1.20:9117/api"))
        assertTrue(validIndexerUrl("https://prowlarr.example"))
        assertFalse(validIndexerUrl("192.168.1.20:9117"))
        assertFalse(validIndexerUrl("ftp://x"))
        assertTrue(torznabReady("Jackett", "https://j.example/", "abc"))
        assertFalse(torznabReady("", "https://j.example", "abc"))
        assertFalse(torznabReady("J", "nope", "abc"))
        assertFalse(torznabReady("J", "https://j.example", " "))
    }

    @Test
    fun `the Torznab secure-store name is the RN one`() {
        assertEquals("torznab.abc-1_2.3", torznabKeyName("abc-1_2.3"))
        assertEquals("torznab.a_b", torznabKeyName("a b"))
    }

    @Test
    fun `a check closes only on a new clearance once the page is no longer checking`() {
        assertEquals("v1", clearanceValue("a=1; cf_clearance=v1; b=2"))
        assertNull(clearanceValue("a=1"))
        assertTrue(isCheckPageTitle("  Just a moment..."))
        assertTrue(isCheckPageTitle("Attention Required! | Cloudflare"))
        assertFalse(isCheckPageTitle("Example"))
        assertFalse(solveVerdict("cf_clearance=v1", "v1", false))
        assertFalse(solveVerdict("cf_clearance=v2", "v1", true))
        assertFalse(solveVerdict("cf_clearance=v2", "v1", null))
        assertTrue(solveVerdict("cf_clearance=v2", "v1", false))
        assertEquals("example.com", hostOf("https://Example.com/a?b"))
        assertEquals("", hostOf("not a url"))
    }

    @Test
    fun `the saved clearances read and write back into the one payload`() {
        val raw = """{"adult":true,"clearances":[{"host":"Example.COM","userAgent":"UA","at":7},{"host":"","userAgent":"UA"}],"enabled":["alpha"]}"""
        val parsed = com.maglev.engine.ui.data.normalizeSearchPrefs(com.maglev.engine.util.Json.parseObject(raw), catalog = catalog)
        assertEquals(listOf(com.maglev.engine.ui.screens.search.Clearance("example.com", "UA", 7)), parsed.clearances)
        val next = parsed.copy(clearances = parsed.clearances + com.maglev.engine.ui.screens.search.Clearance("other.example", "UA2", 8))
        val written = com.maglev.engine.util.Json.parseObject(com.maglev.engine.ui.data.searchPrefsJson(raw, parsed, next))
        assertEquals(true, written["adult"])
        assertEquals(listOf("alpha"), written["enabled"])
        assertEquals(
            listOf(
                mapOf("host" to "example.com", "userAgent" to "UA", "at" to 7.0),
                mapOf("host" to "other.example", "userAgent" to "UA2", "at" to 8.0),
            ),
            written["clearances"],
        )
    }

    @Test
    fun `the On count adds the check section and the empty block picks its state`() {
        val all = allProviderInfo(prefs(enabled = listOf("alpha", "cf")), catalog)
        val check = checkList(all, prefs(enabled = listOf("alpha", "cf"), needsCheck = listOf("cf")))
        val on = onList(all, prefs(enabled = listOf("alpha", "cf")), check.map { it.id }.toSet())
        assertEquals(2, onSectionCount(on, check))
        assertEquals(SourcesEmpty.NONE_ON, sourcesEmpty(emptyList(), emptyList()))
        assertEquals(SourcesEmpty.NONE_COVER, sourcesEmpty(on, emptyList()))
        assertNull(sourcesEmpty(on, on))
    }
}
