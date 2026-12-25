package com.maglev.engine.browser.filters

/**
 * How long a list waits after a compile that didn't finish, and which of the lists set aside at start
 * (`FilterStore.kept`) is compiled next. The states are `specs/filter-lists/SetAside.tla`.
 *
 * A compile holds the rules of every list, so one list too big for the phone fails all that are compiled with it, and
 * nobody can tell which one it was. So lists go together only until one of them has had a wait, then one at a time.
 */
internal object SetAside {
    /**
     * Compiles that didn't finish (out of time, a file error such as a full disk, or Maglev closed during one) before a
     * list waits. The first may have been a slow moment.
     */
    const val TRIES = 2
    private const val HOUR_MS = 60 * 60 * 1000L
    private const val DAY_MS = 24 * HOUR_MS
    private const val LONGEST_WAIT_DAYS = 30L

    /** The compiles of one list that didn't finish, and the time before which it isn't tried again (0: none). */
    data class Tries(val count: Int, val after: Long)

    /**
     * One list set aside. [rules]: how many its text holds, null when the text is lost. [asked]: Update now was tapped and
     * it wasn't tried since.
     */
    class Aside(val id: String, val tries: Tries?, val rules: Int?, val asked: Boolean)

    /**
     * The phone now. [mayStop]: Android may stop Maglev at any moment (nothing of it on screen, no download running).
     * [blocked]: Wi-Fi only or VPN only forbids a download now. [mayDownload]: one nobody asked for is fine.
     */
    class Phone(val mayStop: Boolean, val batteryLow: Boolean, val blocked: Boolean, val mayDownload: Boolean)

    /** 1, 2, 4, 8, 16, then 30 days: a list that never fits costs up to two minutes of work each time. */
    private fun waitMs(n: Int): Long = minOf(1L shl (n - TRIES).coerceIn(0, 5), LONGEST_WAIT_DAYS) * DAY_MS

    /** A compile with the list in it starts. Counted now, so one that takes Maglev down counts too. */
    fun counted(before: Tries?, now: Long): Tries {
        val n = (before?.count ?: 0) + 1
        return Tries(n, if (n < TRIES) 0L else now + waitMs(n))
    }

    /** The engine refused the list, or a canary failed with it: the same text gets the same answer, so it waits. */
    fun refused(before: Tries?, now: Long): Tries {
        val n = maxOf(before?.count ?: 0, TRIES)
        return Tries(n, now + waitMs(n))
    }

    /**
     * Maglev left the screen during the compile, so Android may stop it half way: that says nothing about the list. The
     * hour is for someone who only ever opens Maglev for a moment, or each time would start the compile again. A longer
     * wait, which Update now went past, stays.
     */
    fun cutOff(before: Tries?, now: Long): Tries {
        val waits = before?.after?.takeIf { !due(before, now) } ?: 0L
        return Tries(before?.count ?: 0, maxOf(waits, now + HOUR_MS))
    }

    /** The list's wait is over. One further away than the longest wait was saved while the phone's clock was wrong. */
    fun due(tries: Tries?, now: Long): Boolean = tries == null || tries.after <= now || tries.after > now + LONGEST_WAIT_DAYS * DAY_MS

    /**
     * The lists to compile now, in one job; empty when none may be. Update now goes past the wait, the battery and a
     * metered link. A cut-off is a wait too: someone who only opens Maglev for a moment never stays for a compile of all
     * the lists, but may for one that fits. One at a time, the list whose wait ended first goes first (each failure
     * moves its end, so every list gets its turn), then the one with the fewest rules, which is the likeliest to fit.
     */
    fun next(lists: List<Aside>, now: Long, phone: Phone): Set<String> {
        if (phone.mayStop) return emptySet()
        val ready = lists.filter { l ->
            if (l.asked) l.rules != null || !phone.blocked
            else due(l.tries, now) && !phone.batteryLow && (l.rules != null || phone.mayDownload)
        }
        if (ready.all { (it.tries?.after ?: 0L) == 0L }) return ready.map { it.id }.toSet()
        val first = ready.sortedWith(compareBy({ it.tries?.after ?: 0L }, { it.rules ?: Int.MAX_VALUE })).first()
        return setOf(first.id)
    }
}
