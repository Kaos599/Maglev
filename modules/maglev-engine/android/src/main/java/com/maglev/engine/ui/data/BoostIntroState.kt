package com.maglev.engine.ui.data

import android.content.Context
import com.maglev.engine.platform.kv.KvStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Whether the one-time "Turn on Boost mode?" sheet has been answered: the Kotlin side of
 * utils/prefs/boostIntro.ts over the same kv key. Once per install, so it is not part of a
 * backup, and a read or write that fails keeps the answer in memory for this session.
 */
internal const val BOOST_INTRO_KEY = "maglev.boost.introSeen.v1"

internal class BoostIntroStore(
    private val read: (String) -> String?,
    private val write: (String, String) -> Unit,
) {
    private val _seen = MutableStateFlow(load())
    val seen: StateFlow<Boolean> = _seen.asStateFlow()

    private fun load(): Boolean =
        try {
            read(BOOST_INTRO_KEY) == "1"
        } catch (_: Exception) {
            false
        }

    fun markSeen() {
        _seen.value = true
        try {
            write(BOOST_INTRO_KEY, "1")
        } catch (_: Exception) {
            // Kept in memory for this session.
        }
    }

    companion object {
        fun open(context: Context): BoostIntroStore {
            val app = context.applicationContext
            return BoostIntroStore({ key -> KvStore.get(app, key) }, { key, value -> KvStore.set(app, key, value) })
        }
    }
}
