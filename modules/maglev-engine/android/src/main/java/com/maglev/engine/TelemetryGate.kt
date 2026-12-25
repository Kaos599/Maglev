package com.maglev.engine

/**
 * Lets one whole list at a time travel to JavaScript. Expo keeps an event's map alive until the JavaScript thread gets
 * to it, and that thread can be busy for seconds: with 500 rows and a poll for every start and finish, hundreds of lists
 * waited there and filled the memory Android allows an app.
 *
 * A list JavaScript has not taken yet holds the next one back. When it was taken, the caller reads a fresh list instead
 * of sending the one held back, which could be older than what JavaScript asked for itself in the meantime.
 * The states and the designs that failed: specs/telemetry-queue.
 */
internal class TelemetryGate {
    private var sent = 0L
    /** The number of the list JavaScript has not taken yet, 0 for none. */
    private var onTheWay = 0L
    private var owed = false

    /**
     * Runs [send] with the list's number when none is on its way; otherwise remembers that one is owed. A [send] that
     * answers false or throws handed nothing over, so nothing is on its way.
     */
    fun offer(send: (Long) -> Boolean) {
        val number = next() ?: return
        var out = false
        try {
            out = send(number)
        } finally {
            if (!out) taken(number)
        }
    }

    @Synchronized
    private fun next(): Long? {
        if (onTheWay != 0L) {
            owed = true
            return null
        }
        sent++
        onTheWay = sent
        return sent
    }

    /**
     * JavaScript took list [number]. True when another was held back meanwhile, so the list must be read again. A list
     * from before the present listener has another number and changes nothing.
     */
    @Synchronized
    fun taken(number: Long): Boolean {
        if (number != onTheWay) return false
        onTheWay = 0L
        return owed.also { owed = false }
    }

    /** A new listener started. True when a list may have gone unheard before it, so the list must be read again. */
    @Synchronized
    fun listening(): Boolean {
        val unheard = onTheWay != 0L
        onTheWay = 0L
        owed = false
        return unheard
    }
}
