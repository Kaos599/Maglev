package com.maglev.engine.share

import kotlin.math.abs
import kotlin.math.roundToInt

/** The place a preview is drawn in, in pixels. [fill] covers it (a square of the album), otherwise the whole picture fits inside. */
data class PreviewBox(val width: Int, val height: Int, val fill: Boolean)

/** Decode at `1 / sample`, then scale to [width] by [height]. */
data class PictureSize(val sample: Int, val width: Int, val height: Int)

/** The most pixels one decode may hold, about 16 MB: a very long picture in a square would otherwise need far more than the square. */
private const val MOST_PIXELS = 4_000_000L

/** The size a `width` by `height` picture is kept at for [box]: never larger than it is shown, never enlarged. */
fun pictureSize(width: Int, height: Int, box: PreviewBox): PictureSize? {
    if (width <= 0 || height <= 0 || box.width <= 0 || box.height <= 0) return null
    val across = box.width.toDouble() / width
    val down = box.height.toDouble() / height
    val scale = minOf(1.0, if (box.fill) maxOf(across, down) else minOf(across, down))
    val w = (width * scale).roundToInt().coerceAtLeast(1)
    val h = (height * scale).roundToInt().coerceAtLeast(1)
    var sample = 1
    while (width / (sample * 2) >= w && height / (sample * 2) >= h) sample *= 2
    while ((width / sample).toLong() * (height / sample) > MOST_PIXELS) sample *= 2
    return PictureSize(sample, minOf(w, box.width), minOf(h, box.height))
}

/**
 * Which previews to ask for, in order: the whole-screen picture, the one at the place, the small row, then the others in view.
 * A page can be a hundred times the size of a small one, so its neighbours would keep the row empty on a slow network.
 */
internal fun <P> previewsNear(whole: P?, inView: Map<Int, P>, small: Map<Int, P>, at: Int): List<P> {
    val pages = outwards(inView, at)
    return listOfNotNull(whole) + pages.take(1) + outwards(small, at) + pages.drop(1)
}

private fun <P> outwards(row: Map<Int, P>, at: Int): List<P> = row.entries.sortedBy { abs(it.key - at) }.map { it.value }

/** Each binding belongs to one view, even if two previews share the same URL. [spare] is shown when [link] gives no picture. */
class PreviewCell<T : Any>(val link: String, val box: PreviewBox, val spare: String? = null, val display: (T?) -> Unit) {
    /** True once its load ended without a picture. A preview only let go of for now has not failed. */
    var failed = false
        internal set
}

/** One UI-thread window per share flow. A redraw cannot reset the outstanding request count. */
class PostPreviews<T : Any>(private val load: (PreviewCell<T>, (T?) -> Unit) -> Unit) {
    companion object {
        /** The most previews held at once: the album's squares on a tall phone, or the carousel with its small row on a tablet. */
        const val MOST = 32
    }

    private var visible = emptyList<PreviewCell<T>>()
    private val running = mutableSetOf<PreviewCell<T>>()
    private val settled = mutableSetOf<PreviewCell<T>>()

    /** Keep only visible bindings. Failed previews can retry after leaving and re-entering. */
    fun show(cells: List<PreviewCell<T>>) {
        val next = cells.take(MOST)
        if (visible == next) return
        for (cell in visible) {
            if (cell !in next && settled.remove(cell)) {
                cell.failed = false
                cell.display(null)
            }
        }
        visible = next
        pump()
    }

    private fun pump() {
        while (running.size < 2) {
            // Two views can show the same address, a page and the whole screen for one: the second waits for the first and reuses what it fetched.
            val cell = visible.firstOrNull { c -> c !in running && c !in settled && running.none { it.link == c.link } } ?: return
            running.add(cell)
            load(cell) { result ->
                running.remove(cell)
                if (cell in visible) {
                    settled.add(cell)
                    cell.failed = result == null
                    cell.display(result)
                }
                pump()
            }
        }
    }
}
