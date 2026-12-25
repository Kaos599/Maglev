package com.maglev.engine

/**
 * Which finished torrent is tried next at moving on to its saved copy. One is tried at a time. They take turns, the one not
 * tried for the longest time first, so one that can never move on doesn't keep the others from it. A torrent that says
 * "later" again and again is asked less and less often, down to once an hour.
 */
internal class MoveOnTurns(private val now: () -> Long) {
    private class Tried(val turn: Long, val until: Long, val laters: Int)

    private val tried = HashMap<String, Tried>()
    private var turns = 0L

    /**
     * Those of [ids] that may be tried now, in the order of their turns. One never tried comes first. [known]: every torrent in
     * the list. One that only can't be tried at the moment keeps its place, or it would be first again each time.
     */
    @Synchronized fun next(ids: Collection<String>, known: Collection<String> = ids): List<String> {
        tried.keys.retainAll(known.toSet())
        val at = now()
        return ids.filter { (tried[it]?.until ?: 0L) <= at }.sortedBy { tried[it]?.turn ?: 0L }
    }

    /** Its turn begins. */
    @Synchronized fun begin(id: String) {
        tried[id] = Tried(++turns, now() + AGAIN_MS, tried[id]?.laters ?: 0)
    }

    /** Not now: each time in a row it waits twice as long. */
    @Synchronized fun later(id: String) {
        val before = tried[id] ?: return
        tried[id] = Tried(before.turn, now() + (AGAIN_MS shl before.laters.coerceAtMost(6)).coerceAtMost(LONGEST_MS), before.laters + 1)
    }

    /** Its saved copy can't be used as it is, which only the person changes. */
    @Synchronized fun refused(id: String) {
        val before = tried[id] ?: return
        tried[id] = Tried(before.turn, now() + REFUSED_MS, 0)
    }

    companion object {
        const val AGAIN_MS = 60_000L
        const val REFUSED_MS = 600_000L
        const val LONGEST_MS = 3_600_000L
    }
}
