package com.maglev.engine.ui.data

import com.maglev.engine.ui.screens.search.Category
import com.maglev.engine.ui.screens.search.SearchPrefs
import com.maglev.engine.ui.screens.search.SearchUpdate
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

/**
 * Runs one search. The one search stack (utils/search/aggregate.ts, still TypeScript) implements
 * this through the host's bridge; the Compose screen never fans out to sources itself.
 */
internal fun interface SearchRunner {
    /**
     * Runs [query] on the eligible sources, handing every streamed update to [onUpdate], and
     * returns the final one. Cancellation is the caller's Stop or a new query.
     */
    suspend fun search(query: String, category: Category, prefs: SearchPrefs, onUpdate: (SearchUpdate) -> Unit): SearchUpdate
}

/**
 * The Search screen's request state, the port of the search effect in app/(tabs)/search.tsx:
 * one run at a time, every new query or Stop cancels the last, and the flags the screen shows
 * (searching, stopped, failed) move exactly as the RN state does.
 *
 * [runner] is null until the host bridge to the one search stack exists; then the screen stays
 * on the React Native side and nothing here pretends to search.
 */
internal class SearchSession(private val runner: SearchRunner?) {
    private val _update = MutableStateFlow<SearchUpdate?>(null)
    val update: StateFlow<SearchUpdate?> = _update.asStateFlow()

    private val _searching = MutableStateFlow(false)
    val searching: StateFlow<Boolean> = _searching.asStateFlow()

    private val _stopped = MutableStateFlow(false)
    val stopped: StateFlow<Boolean> = _stopped.asStateFlow()

    private val _failed = MutableStateFlow(false)
    val failed: StateFlow<Boolean> = _failed.asStateFlow()

    private var request = 0
    private var job: Job? = null

    /** Whether a search can run at all (the host has the one search stack). */
    val canSearch: Boolean get() = runner != null

    /** A new query: drop the last answer, say searching, and cancel the run in flight (RN's effect reset). */
    fun begin() {
        if (runner == null) return
        request += 1
        job?.cancel()
        _update.value = null
        _failed.value = false
        _stopped.value = false
        _searching.value = true
    }

    /** Runs after the screen's debounce; [begin] has already cleared the screen for this request. */
    fun start(scope: CoroutineScope, query: String, category: Category, prefs: SearchPrefs) {
        val runner = runner ?: return
        val mine = request
        job =
            scope.launch {
                try {
                    val final =
                        runner.search(query, category, prefs) { u ->
                            if (request == mine) {
                                _update.value = u
                                if (u.done) _searching.value = false
                            }
                        }
                    if (request == mine) {
                        _update.value = final
                        _searching.value = false
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                    if (request == mine) {
                        _failed.value = true
                        _searching.value = false
                    }
                }
            }
    }

    /** Stop: the person pressed it, so the answer stays and the line says Stopped. */
    fun stop() {
        request += 1
        job?.cancel()
        _searching.value = false
        _stopped.value = true
    }

    /** The query went away (shorter than two characters): nothing to show. */
    fun reset() {
        request += 1
        job?.cancel()
        _update.value = null
        _searching.value = false
        _stopped.value = false
        _failed.value = false
    }

    /** The screen is leaving or the query changed: cancel without touching what is shown. */
    fun cancel() {
        request += 1
        job?.cancel()
    }
}
