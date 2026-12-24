package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import com.maglev.engine.ui.screens.search.Category
import com.maglev.engine.ui.screens.search.Clearance
import com.maglev.engine.ui.screens.search.ProviderInfo
import com.maglev.engine.ui.screens.search.SEARCH_PROVIDERS
import com.maglev.engine.ui.screens.search.SearchPrefs
import com.maglev.engine.util.Json
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The key-value surface the search prefs holder needs. The app uses the same SQLite kv-store the
 * React Native search store writes (platform/kv/KvStore.kt); a test uses memory.
 */
internal interface SearchKv {
    fun read(key: String): String?

    fun write(key: String, value: String)
}

/** The one saved payload, through expo-sqlite's database file. */
private class PersistedSearchKv(context: Context) : SearchKv {
    private val app: Context = context.applicationContext

    override fun read(key: String): String? = KvStore.get(app, key)

    override fun write(key: String, value: String) {
        KvStore.set(app, key, value)
    }
}

/**
 * The saved search preferences a Compose Search screen collects, from the same payload the
 * React Native store reads (`maglev.search.prefs.v2`). A change is a read-modify-write of that
 * payload, so fields this host does not know (the clearances) are kept.
 *
 * While the RN screen still runs, both stores cache in memory: a change written by one can be
 * overwritten by the next change in the other. One writer per field is the rule until the
 * JavaScript store is retired (the same known limit as the settings bridge).
 */
internal class SearchStore(
    private val kv: SearchKv,
    private val catalog: List<ProviderInfo> = SEARCH_PROVIDERS,
) {
    private val _prefs = MutableStateFlow(normalizeSearchPrefs(null, emptyList(), catalog))
    val prefs: StateFlow<SearchPrefs> = _prefs.asStateFlow()

    /** Re-reads the saved payload (on foreground, or when the RN screen may have changed it). */
    fun reload() {
        val raw = kv.read(SEARCH_PREFS_KEY)
        val saved = raw?.let { Json.parseObject(it) }?.takeIf { it["ok"] != false }
        val legacy = if (raw == null) readLegacyRecents() else emptyList()
        val prefs = normalizeSearchPrefs(saved, legacy, catalog)
        _prefs.value = prefs
        // The one-time migrations are written back at once, as the RN store does, so a later
        // choice (turning a migrated default off) sticks instead of being migrated again.
        if (raw != null && saved != null && saved["sortMigrated"] != true) {
            kv.write(SEARCH_PREFS_KEY, migratedSearchPrefsJson(raw, prefs))
        }
    }

    /**
     * Applies a change and saves it. Turning `adult` off also disables every nsfw source and drops
     * the adult category, exactly like updateSearchPrefs in utils/prefs/search.ts.
     */
    fun update(change: (SearchPrefs) -> SearchPrefs): SearchPrefs {
        val prev = _prefs.value
        var next = change(prev)
        if (prev.adult && !next.adult) {
            val nsfw = catalog.filter { it.nsfw }.map { it.id }.toSet()
            next =
                next.copy(
                    enabled = next.enabled.filter { it !in nsfw },
                    lastCategory = if (next.lastCategory == Category.ADULT) Category.ALL else next.lastCategory,
                )
        }
        if (next == prev) return prev
        // Read the payload again right before writing: the RN side may have written another field.
        kv.write(SEARCH_PREFS_KEY, searchPrefsJson(kv.read(SEARCH_PREFS_KEY), prev, next))
        _prefs.value = next
        return next
    }

    /** Adds a query to the front, de-duplicated case-insensitively, and saves it. */
    fun addRecent(query: String): List<String> {
        val q = query.trim()
        if (q.isEmpty()) return _prefs.value.recents
        val lower = q.lowercase()
        return update { p -> p.copy(recents = (listOf(q) + p.recents.filter { it.lowercase() != lower }).take(MAX_RECENTS)) }.recents
    }

    /** Removes one recent search (case-insensitive) and saves it. */
    fun removeRecent(query: String): List<String> {
        val q = query.trim().lowercase()
        return update { p -> p.copy(recents = p.recents.filter { it.lowercase() != q }) }.recents
    }

    /** Clears every recent search and saves it. */
    fun clearRecents(): List<String> = update { it.copy(recents = emptyList()) }.recents

    /**
     * Forgets every Cloudflare clearance and returns the hosts that had one, so the caller can
     * expire their cookies too (utils/prefs/search.ts clearSiteChecks).
     */
    fun clearSiteChecks(): List<Clearance> {
        val had = _prefs.value.clearances
        update { it.copy(clearances = emptyList()) }
        return had
    }

    /** Records a passed check: one clearance per host, the newest user agent. */
    fun setClearance(host: String, userAgent: String, at: Long) {
        val h = host.lowercase()
        if (h.isEmpty() || userAgent.isEmpty()) return
        update { p ->
            p.copy(clearances = p.clearances.filter { it.host != h } + Clearance(h, userAgent, at))
        }
    }

    private fun readLegacyRecents(): List<String> =
        Json.parseArray(kv.read(SEARCH_LEGACY_RECENTS_KEY)).filterIsInstance<String>().take(MAX_RECENTS)

    companion object {
        fun open(context: Context): SearchStore = SearchStore(PersistedSearchKv(context))
    }
}
