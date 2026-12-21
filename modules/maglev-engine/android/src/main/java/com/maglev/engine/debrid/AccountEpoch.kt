package com.maglev.engine.debrid

/** Capture before starting work, then publish only while the same sign-in is installed. */
internal class AccountEpoch {
    private var generation = 0L

    @Synchronized fun read(): Long = generation

    @Synchronized fun <T> replace(change: () -> T): T {
        generation++
        return change()
    }

    @Synchronized fun <T> accept(expected: Long, publish: () -> T): T? =
        if (expected == generation) publish() else null
}
