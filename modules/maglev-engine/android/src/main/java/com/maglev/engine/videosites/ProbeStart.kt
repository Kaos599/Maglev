package com.maglev.engine.videosites

/**
 * The engine's answer, kept for the life of the process. The early check shares a cold start with unpacking Python and
 * can run out of time on a slow phone whose engine is fine, so its failure is not kept: the first read that needs the
 * engine asks again, and that answer counts.
 */
internal class EngineAnswer {
    @Volatile
    private var known: Boolean? = null

    fun get(early: Boolean, check: () -> Boolean): Boolean {
        known?.let { return it }
        synchronized(this) {
            known?.let { return it }
            val ok = check()
            if (ok || !early) known = ok
            return ok
        }
    }
}

/** Warm the engine without making the library depend on the probe. */
internal fun startOptionalProbe(
    launch: (Runnable) -> Unit = { Thread(it, "maglev-js-probe").apply { isDaemon = true }.start() },
    probe: () -> Unit,
) {
    runCatching { launch(Runnable { runCatching(probe) }) }
}
