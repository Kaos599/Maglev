package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.securestore.SecureStore

/**
 * The Torznab API keys, in the same Keystore-backed secure store the React Native search prefs
 * read (expo-secure-store's replacement, platform/securestore/SecureStore.kt). A key is never
 * written into the search prefs payload.
 *
 * SecureStore names allow only `[A-Za-z0-9._-]`, so the RN key `torznab:<id>` is stored as
 * `torznab.<id>` with every other character replaced by `_` (torznabKeyName).
 */
internal class IndexerKeyStore(private val context: Context) {
    fun get(id: String): String = SecureStore.get(context, torznabKeyName(id)).orEmpty()

    fun set(id: String, apiKey: String) {
        SecureStore.set(context, torznabKeyName(id), apiKey)
    }

    fun delete(id: String) {
        SecureStore.delete(context, torznabKeyName(id))
    }
}

/** The secure-store name for a Torznab entry id, exactly as utils/prefs/search.ts builds it. */
internal fun torznabKeyName(id: String): String = "torznab.${id.replace(Regex("[^A-Za-z0-9._-]"), "_")}"
