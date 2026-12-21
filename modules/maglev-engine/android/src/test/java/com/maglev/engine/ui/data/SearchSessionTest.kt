package com.maglev.engine.ui.data

import com.maglev.engine.ui.screens.search.Category
import com.maglev.engine.ui.screens.search.SearchPrefs
import com.maglev.engine.ui.screens.search.SearchUpdate
import com.maglev.engine.ui.screens.search.SourceState
import com.maglev.engine.ui.screens.search.SourceStatus
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Search request state, against the search effect in app/(tabs)/search.tsx. */
class SearchSessionTest {
    private val final = SearchUpdate(results = emptyList(), sources = listOf(SourceStatus("a", SourceState.DONE)), done = true)
    private val prefs = SearchPrefs(enabled = listOf("a"))

    @Test
    fun `a search streams its updates and finishes`() =
        runBlocking {
            val seen = mutableListOf<SearchUpdate>()
            val runner =
                SearchRunner { _, _, _, onUpdate ->
                    val first = SearchUpdate(results = emptyList(), sources = listOf(SourceStatus("a", SourceState.SEARCHING)), done = false)
                    onUpdate(first)
                    seen.add(first)
                    onUpdate(final)
                    final
                }
            val session = SearchSession(runner)
            session.begin()
            assertTrue(session.searching.value)
            session.start(this, "ubuntu", Category.ALL, prefs)
            yield()
            assertEquals(final, session.update.value)
            assertEquals(1, seen.size)
            assertFalse(session.searching.value)
            assertFalse(session.failed.value)
        }

    @Test
    fun `a failing run shows the failure and stops searching`() =
        runBlocking {
            val session = SearchSession(SearchRunner { _, _, _, _ -> throw IllegalStateException("no network") })
            session.begin()
            session.start(this, "ubuntu", Category.ALL, prefs)
            yield()
            assertTrue(session.failed.value)
            assertFalse(session.searching.value)
        }

    @Test
    fun `stop keeps what was shown and says stopped`() =
        runBlocking {
            val session = SearchSession(SearchRunner { _, _, _, _ -> awaitCancellation() })
            session.begin()
            session.start(this, "ubuntu", Category.ALL, prefs)
            session.stop()
            assertTrue(session.stopped.value)
            assertFalse(session.searching.value)
        }

    @Test
    fun `without a runner nothing searches`() =
        runBlocking {
            val session = SearchSession(null)
            assertFalse(session.canSearch)
            session.begin()
            session.start(this, "ubuntu", Category.ALL, prefs)
            assertNull(session.update.value)
            assertFalse(session.searching.value)
            assertFalse(session.failed.value)
        }
}
