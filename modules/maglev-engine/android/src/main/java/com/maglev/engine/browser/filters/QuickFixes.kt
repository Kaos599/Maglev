package com.maglev.engine.browser.filters

/**
 * When uBlock Origin's quick fixes are checked on their own, between two daily updates (the lists marked
 * [FilterList.fastRefresh]). uBlock Origin itself checks them every 8 hours. FilterStore looks when a page finishes
 * loading: with Maglev closed no engine is loaded, so there is nothing a fresher list would help.
 */
internal object QuickFixes {
    const val EVERY_MS = 8 * 60 * 60 * 1000L
    /** Pages finish loading all the time: how long after one look the next page may look again, due or not. */
    const val LOOK_AGAIN_MS = 15 * 60 * 1000L
    /** The level at which Android itself starts to warn about the battery. */
    private const val LOW_BATTERY_PCT = 15

    /**
     * [updatedAt] is the time of the copy in use, [answeredAt] when its host last answered (0: never), which also
     * counts answers that changed nothing. A time in the future (the phone's clock was wrong) says nothing.
     */
    fun due(now: Long, updatedAt: Long?, answeredAt: Long): Boolean {
        val last = listOf(updatedAt ?: 0L, answeredAt).filter { it <= now }.maxOrNull() ?: 0L
        return now - last >= EVERY_MS
    }

    /** A check can end in building every list again, which a phone about to run out shouldn't pay for. */
    fun batteryLow(level: Int, scale: Int, plugged: Boolean): Boolean =
        !plugged && level >= 0 && scale > 0 && level * 100 / scale <= LOW_BATTERY_PCT
}
