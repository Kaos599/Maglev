package com.maglev.engine.browser

/** What plays: files a player opened by address ([urls]), and the HLS playlists its media-source players hold ([streams]). */
data class Playing(val urls: Set<String> = emptySet(), val streams: Set<String> = emptySet())

/**
 * What each frame of the page said last. Only a frame's own message changes its entry, so a request, or a player in
 * another frame, can neither move a mark nor clear it. Main thread.
 */
internal class PlayingFrames<F : Any> {
    private val frames = LinkedHashMap<F, Playing>()
    private var handedOver = Playing()

    fun report(frame: F, now: Playing) {
        if (now == Playing()) frames.remove(frame) else frames[frame] = now
    }

    /** The frame was removed or opened another document. What it played went with it. */
    fun gone(frame: F) {
        frames.remove(frame)
    }

    /** The document was replaced. The app drops marks of another document itself. */
    fun clear() {
        frames.clear()
        handedOver = Playing()
    }

    /** Everything that plays. */
    fun all() = Playing(
        frames.values.flatMap { it.urls }.take(MAX_TOLD).toSet(),
        frames.values.flatMap { it.streams }.take(MAX_TOLD).toSet(),
    )

    /** The rows of what plays, each with a frame that plays it. [rowsOf] finds them. */
    fun rows(rowsOf: (Playing) -> Set<String>): Map<String, F> {
        val out = LinkedHashMap<String, F>()
        for ((frame, now) in frames) for (id in rowsOf(now)) if (out.size < MAX_TOLD) out.putIfAbsent(id, frame)
        return out
    }

    /** Everything that plays, or null when that is what the app was told last. */
    fun change(): Playing? {
        val all = all()
        if (all == handedOver) return null
        handedOver = all
        return all
    }

    private companion object {
        const val MAX_TOLD = 40
    }
}

/**
 * The rows that crossed an address change inside the page, each with the frame whose player had it. The next view often
 * takes that player over. So a row stays only when its frame, asked again, still plays it, and it goes when that frame
 * plays something else instead. A pause says nothing: somebody may stop a video to save it. The address can change again
 * before the frame has answered, so its rows cross once more, but not for ever: a frame may never answer. Main thread.
 */
internal class CarriedRows<F : Any> {
    private val frames = HashMap<String, F>()
    private val confirmed = HashSet<String>()
    /** Address changes in a row that came before an answer. */
    private var unanswered = 0

    fun start(rows: Map<String, F>) {
        val again = rows.keys.any { it in frames && it !in confirmed }
        val before = unanswered
        clear()
        if (again) unanswered = before + 1
        frames.putAll(rows)
    }

    /** The rows to take along when the address changes again. */
    fun crossing(): Map<String, F> = if (unanswered < MAX_UNANSWERED) frames.toMap() else frames.filterKeys { it in confirmed }

    fun rows(): Set<String> = frames.keys.toSet()

    fun isEmpty(): Boolean = frames.isEmpty()

    /** [frame] plays [rows] now. Answers the rows that have to go. */
    fun plays(frame: F, rows: Set<String>): Set<String> {
        if (rows.isEmpty()) return emptySet()
        val mine = frames.filterValues { it == frame }.keys.toSet()
        confirmed.addAll(mine.filter { it in rows })
        return forget(mine - rows)
    }

    /** The frame went, and its player with it. */
    fun gone(frame: F): Set<String> = forget(frames.filterValues { it == frame }.keys.toSet())

    /** The time to answer is over: what no frame plays any more has to go. */
    fun settle(): Set<String> = forget(frames.keys - confirmed)

    private fun forget(rows: Set<String>): Set<String> {
        frames.keys.removeAll(rows)
        confirmed.removeAll(rows)
        return rows
    }

    fun clear() {
        frames.clear()
        confirmed.clear()
        unanswered = 0
    }

    private companion object {
        const val MAX_UNANSWERED = 3
    }
}
