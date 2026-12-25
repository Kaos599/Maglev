package com.maglev.engine.service

/**
 * Tells the engine that folders closed or opened, one torrent after the other. The engine looks at a torrent's files before
 * it lets it go, which takes seconds each, so this never runs on the thread that Pause, Resume and the detail page use.
 * A folder that closed goes before all that opened: those are still looked at, and this one must stop now.
 *
 * [start] runs a round on a thread of its own, [tell] tells the engine about one torrent.
 */
internal class FolderCalls(private val start: (() -> Unit) -> Unit, private val tell: (id: String, open: Boolean) -> Unit) {
    private val closed = LinkedHashSet<String>()
    private val opened = LinkedHashSet<String>()
    private var running = false

    /** An open that is still in line for one of [ids] is old news. */
    fun closed(ids: Collection<String>) = add {
        opened.removeAll(ids.toSet())
        closed.addAll(ids)
    }

    /** One that is in line already is told once, so slow rounds don't pile up. */
    fun opened(ids: Collection<String>) = add { opened.addAll(ids) }

    private fun add(change: () -> Unit) {
        synchronized(this) {
            change()
            if (running || (closed.isEmpty() && opened.isEmpty())) return
            running = true
        }
        start(::round)
    }

    private fun round() {
        while (true) {
            val (id, open) = synchronized(this) {
                val from = if (closed.isNotEmpty()) closed else opened
                val id = from.firstOrNull()
                if (id == null) {
                    running = false
                    return
                }
                from.remove(id)
                id to (from === opened)
            }
            var told = false
            try {
                tell(id, open)
                told = true
            } finally {
                // A failure ends this round only. The next news begins another.
                if (!told) synchronized(this) { running = false }
            }
        }
    }
}
