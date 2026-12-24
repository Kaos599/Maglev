package com.maglev.engine.ui.data

import com.maglev.engine.ui.screens.search.SearchPrefs

/**
 * One source's Test now answer, the shape of `TestOutcome` in
 * components/search-providers/ProviderSheet.tsx: whether the source answered, how long it took,
 * and the plain-English line when it did not.
 */
internal data class ProviderTest(val ok: Boolean, val ms: Long, val message: String? = null)

/**
 * Runs one source's Test now through the one search stack (`testProvider` in
 * utils/search/aggregate.ts, still TypeScript). The host implements it through its bridge; the
 * screen never fans out to a source itself, and it reads extra Torznab providers and the saved
 * mirror overrides from the same prefs.
 *
 * Null on [ComposeData.providerTester] until the host bridge exists: then the sheet cannot test
 * and says so instead of pretending.
 */
internal fun interface ProviderTester {
    suspend fun test(id: String, prefs: SearchPrefs): ProviderTest
}
