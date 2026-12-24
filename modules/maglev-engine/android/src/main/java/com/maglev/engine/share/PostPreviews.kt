package com.maglev.engine.share

/** Each binding belongs to one view, even if two previews share the same URL. */
class PreviewCell<T : Any>(val link: String, val display: (T?) -> Unit)

/** One UI-thread window per share flow. A redraw cannot reset the outstanding request count. */
class PostPreviews<T : Any>(private val load: (String, (T?) -> Unit) -> Unit) {
    private var visible = emptyList<PreviewCell<T>>()
    private val running = mutableSetOf<PreviewCell<T>>()
    private val settled = mutableSetOf<PreviewCell<T>>()

    /** Keep only visible bindings. Failed previews can retry after leaving and re-entering. */
    fun show(cells: List<PreviewCell<T>>) {
        val next = cells.take(8)
        if (visible == next) return
        for (cell in visible) {
            if (cell !in next && settled.remove(cell)) cell.display(null)
        }
        visible = next
        pump()
    }

    private fun pump() {
        while (running.size < 2) {
            val cell = visible.firstOrNull { it !in running && it !in settled } ?: return
            running.add(cell)
            load(cell.link) { result ->
                running.remove(cell)
                if (cell in visible) {
                    settled.add(cell)
                    cell.display(result)
                }
                pump()
            }
        }
    }
}
