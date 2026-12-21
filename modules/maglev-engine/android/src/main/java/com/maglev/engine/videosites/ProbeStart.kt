package com.maglev.engine.videosites

/** Warm the engine without making the library depend on the probe. */
internal fun startOptionalProbe(
    launch: (Runnable) -> Unit = { Thread(it, "maglev-js-probe").apply { isDaemon = true }.start() },
    probe: () -> Unit,
) {
    runCatching { launch(Runnable { runCatching(probe) }) }
}
