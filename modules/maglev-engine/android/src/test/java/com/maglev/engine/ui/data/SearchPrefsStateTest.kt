package com.maglev.engine.ui.data

import com.maglev.engine.ui.screens.search.Category
import com.maglev.engine.ui.screens.search.ProviderInfo
import com.maglev.engine.ui.screens.search.SearchPrefs
import com.maglev.engine.ui.screens.search.SortKey
import com.maglev.engine.util.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The saved search prefs, read and written like utils/prefs/search.ts: same key, same tolerant
 * defaults, same one-time migrations, and a write that keeps every field it did not change.
 */
class SearchPrefsStateTest {
    private class MemoryKv(private val values: MutableMap<String, String> = mutableMapOf()) : SearchKv {
        override fun read(key: String): String? = values[key]

        override fun write(key: String, value: String) {
            values[key] = value
        }

        fun body(): Map<String, Any?> = Json.parseObject(values[SEARCH_PREFS_KEY])
    }

    private val catalog =
        listOf(
            ProviderInfo("a", "A", listOf(Category.MOVIES), enabledByDefault = true),
            ProviderInfo("b", "B", listOf(Category.MUSIC), enabledByDefault = true),
            ProviderInfo("gutenberg", "Gutenberg", listOf(Category.BOOKS)),
            ProviderInfo("librivox", "LibriVox", listOf(Category.BOOKS)),
            ProviderInfo("torrentscsv", "CSV", listOf(Category.OTHER)),
            ProviderInfo("nsfw", "NSFW", listOf(Category.ADULT), nsfw = true),
        )

    private fun store(saved: String? = null): Pair<SearchStore, MemoryKv> {
        val kv = MemoryKv(if (saved == null) mutableMapOf() else mutableMapOf(SEARCH_PREFS_KEY to saved))
        val store = SearchStore(kv, catalog)
        store.reload()
        return store to kv
    }

    @Test
    fun `no payload seeds the default sources`() {
        val (store, _) = store()
        assertEquals(listOf("a", "b"), store.prefs.value.enabled)
        assertEquals(SortKey.BEST, store.prefs.value.sort)
        assertTrue(store.prefs.value.hideDead)
        assertEquals(2, store.prefs.value.resultNameLines)
        assertEquals(8, store.prefs.value.waitSeconds)
        assertEquals(50, store.prefs.value.limit)
        assertEquals(emptyList<String>(), store.prefs.value.recents)
    }

    @Test
    fun `a saved source list is kept, and later defaults join it once`() {
        val (store, kv) = store("""{"enabled":["a"]}""")
        assertEquals(listOf("a", "gutenberg", "librivox"), store.prefs.value.enabled)
        // The migration is written back at once.
        assertEquals(listOf("a", "gutenberg", "librivox"), kv.body()["enabled"])
        assertEquals(listOf("gutenberg", "librivox"), kv.body()["defaultsAdded"])
        assertEquals(true, kv.body()["sortMigrated"])
        // Turning one off afterwards sticks: the migration does not run again.
        store.update { it.copy(enabled = it.enabled - "gutenberg") }
        store.reload()
        assertEquals(listOf("a", "librivox"), store.prefs.value.enabled)
    }

    @Test
    fun `a removed default is switched off once`() {
        val (store, _) = store("""{"enabled":["a","torrentscsv"]}""")
        assertEquals(listOf("a", "gutenberg", "librivox"), store.prefs.value.enabled)
        // Saved as already removed: turning it back on sticks.
        val (again, _) = store("""{"enabled":["a","torrentscsv"],"defaultsRemoved":["torrentscsv"],"defaultsAdded":["gutenberg","librivox"]}""")
        assertEquals(listOf("a", "torrentscsv"), again.prefs.value.enabled)
    }

    @Test
    fun `the old Most shared default moves to Best match once`() {
        val (migrated, _) = store("""{"sort":"seeders"}""")
        assertEquals(SortKey.BEST, migrated.prefs.value.sort)
        val (kept, _) = store("""{"sort":"seeders","sortMigrated":true}""")
        assertEquals(SortKey.SEEDERS, kept.prefs.value.sort)
    }

    @Test
    fun `unknown fields fall back to the schema defaults`() {
        val prefs =
            normalizeSearchPrefs(
                mapOf("waitSeconds" to 9, "limit" to 30, "resultNameLines" to 9, "lastCategory" to "bogus", "hideDead" to false),
                catalog = catalog,
            )
        assertEquals(8, prefs.waitSeconds)
        assertEquals(50, prefs.limit)
        assertEquals(2, prefs.resultNameLines)
        assertEquals(Category.ALL, prefs.lastCategory)
        assertFalse(prefs.hideDead)
    }

    @Test
    fun `an unreadable payload keeps the defaults`() {
        val (store, _) = store("{")
        assertEquals(listOf("a", "b"), store.prefs.value.enabled)
    }

    @Test
    fun `turning adult off drops nsfw sources and the adult category`() {
        val (store, _) = store("""{"enabled":["a","nsfw"],"adult":true,"lastCategory":"adult"}""")
        assertEquals(listOf("a", "nsfw", "gutenberg", "librivox"), store.prefs.value.enabled)
        store.update { it.copy(adult = false) }
        assertEquals(listOf("a", "gutenberg", "librivox"), store.prefs.value.enabled)
        assertEquals(Category.ALL, store.prefs.value.lastCategory)
    }

    @Test
    fun `recents are de-duplicated, capped and removable`() {
        val (store, _) = store()
        repeat(10) { store.addRecent("query $it") }
        assertEquals(8, store.prefs.value.recents.size)
        assertEquals("query 9", store.prefs.value.recents.first())
        store.addRecent("QUERY 8")
        assertEquals("QUERY 8", store.prefs.value.recents.first())
        assertEquals(8, store.prefs.value.recents.size)
        store.removeRecent("query 8")
        assertFalse(store.prefs.value.recents.any { it.equals("query 8", ignoreCase = true) })
        assertEquals(emptyList<String>(), store.clearRecents())
    }

    @Test
    fun `a write patches only what changed and keeps the rest of the payload`() {
        val saved = """{"enabled":["a"],"clearances":[{"host":"x","userAgent":"ua"}],"custom":7,"recents":["old"]}"""
        val (store, kv) = store(saved)
        store.addRecent("new")
        val body = kv.body()
        assertEquals(listOf("new", "old"), body["recents"])
        assertEquals(7, body["custom"])
        assertEquals(listOf(mapOf("host" to "x", "userAgent" to "ua")), body["clearances"])
        assertEquals(listOf("a", "gutenberg", "librivox"), body["enabled"])
    }

    @Test
    fun `torznab sources are read and never keep a mirror override`() {
        val saved =
            """{"enabled":["a"],"torznab":[{"id":"x","name":"Mine","url":"https://x","categories":["anime","bogus"]}],
               "mirrorOverride":{"torznab:x":"https://y","a":"https://z"}}"""
        val (store, _) = store(saved)
        assertEquals(1, store.prefs.value.torznab.size)
        assertEquals(listOf(Category.ANIME), store.prefs.value.torznab.first().categories)
        assertEquals(mapOf("a" to "https://z"), store.prefs.value.mirrorOverride)
    }

    @Test
    fun `the legacy recents key is read only when nothing was saved`() {
        val kv = MemoryKv(mutableMapOf(SEARCH_LEGACY_RECENTS_KEY to """["old one","old two"]"""))
        val store = SearchStore(kv, catalog)
        store.reload()
        assertEquals(listOf("old one", "old two"), store.prefs.value.recents)
        val kv2 = MemoryKv(mutableMapOf(SEARCH_LEGACY_RECENTS_KEY to """["old one"]""", SEARCH_PREFS_KEY to "{}"))
        val store2 = SearchStore(kv2, catalog)
        store2.reload()
        assertEquals(emptyList<String>(), store2.prefs.value.recents)
    }

    @Test
    fun `a change that changes nothing writes nothing`() {
        val (store, kv) = store("""{"enabled":["a"],"sort":"best"}""")
        val before = kv.read(SEARCH_PREFS_KEY)
        store.update { it.copy(sort = SortKey.BEST) }
        assertEquals(before, kv.read(SEARCH_PREFS_KEY))
    }

    @Test
    fun `the saved payload keeps its own copy of an unsaved field`() {
        val prefs = normalizeSearchPrefs(mapOf("adult" to true), catalog = catalog)
        val json = searchPrefsJson("""{"clearances":[]}""", prefs, prefs.copy(adult = false))
        val body = Json.parseObject(json)
        assertEquals(false, body["adult"])
        assertEquals(emptyList<Any>(), body["clearances"])
        assertNull(body["sort"])
    }
}
