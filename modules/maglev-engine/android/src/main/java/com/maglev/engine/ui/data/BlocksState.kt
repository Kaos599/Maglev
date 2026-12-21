package com.maglev.engine.ui.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The rules holding transfers right now, as a Compose screen collects them.
 *
 * The engine already keeps this list (`EngineHost.activeBlocksList`, emitted as `onBlocksChanged`
 * with the same body JavaScript gets), so this is a direct port of `ActiveBlock` in
 * MaglevEngine.types.ts and of the `blocks` field of the event, never a second copy of the
 * rules. scripts/test-compose-data.js checks every field against that TypeScript source.
 */

/** One active block: `ActiveBlock` (MaglevEngine.types.ts). */
internal data class ActiveBlock(
    /** `wifi_only`, `battery`, `schedule`, ...: the `ActiveBlockTag` union. */
    val tag: String,
    /** wifi_only: the connection is metered. */
    val cause: String? = null,
    /** battery: the cut-off from settings, 0-100. */
    val thresholdPct: Int? = null,
    /** battery: the current level, 0-100. */
    val levelPct: Int? = null,
    /** schedule: epoch ms when the schedule next allows transfers, or null when unknown. */
    val resumesAtMs: Long? = null,
    /** Epoch ms when this block started (the engine's clock). */
    val sinceMs: Long = 0,
)

/** One block map as the event carries it: camelCased, numbers as doubles, absent fields null. */
internal fun activeBlock(raw: Map<String, Any?>): ActiveBlock = ActiveBlock(
    tag = raw["tag"] as? String ?: "",
    cause = raw["cause"] as? String,
    thresholdPct = (raw["thresholdPct"] as? Number)?.toInt(),
    levelPct = (raw["levelPct"] as? Number)?.toInt(),
    resumesAtMs = (raw["resumesAtMs"] as? Number)?.toLong(),
    sinceMs = (raw["sinceMs"] as? Number)?.toLong() ?: 0,
)

/**
 * The blocks of one `onBlocksChanged` body. A body without the key (an older engine) keeps the
 * empty list; the engine's order is kept, as `activeBlocksList` sends it.
 */
internal fun blocksState(payload: Map<String, Any?>): List<ActiveBlock> =
    ((payload["blocks"] as? List<*>) ?: emptyList<Any?>())
        .filterIsInstance<Map<String, Any?>>()
        .map(::activeBlock)

/** Holds the active blocks: the host feeds every `onBlocksChanged`, a screen only collects [state]. */
internal class BlocksStore {
    private val _state = MutableStateFlow<List<ActiveBlock>>(emptyList())
    val state: StateFlow<List<ActiveBlock>> = _state.asStateFlow()

    fun onBlocksChanged(payload: Map<String, Any?>) {
        _state.value = blocksState(payload)
    }

    /** Drops the list, for a shutdown or a test. */
    fun clear() {
        _state.value = emptyList()
    }
}
