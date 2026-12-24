package com.maglev.engine.share

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PostPreviewsTest {
    private val shown = mutableMapOf<Int, String>()
    private val running = mutableMapOf<String, (String?) -> Unit>()
    private val previews = PostPreviews<String> { link, done ->
        check(running.put(link, done) == null)
        assertTrue(running.size <= 2)
    }
    private val cells = List(500) { i ->
        PreviewCell<String>("image$i") { value ->
            if (value == null) shown.remove(i) else shown[i] = value
        }
    }

    private fun finish(link: String, result: String? = link) = running.remove(link)!!(result)

    @Test fun scrollAllFiveHundredAndRevisit() {
        for (i in cells.indices) {
            val visible = cells.drop(i).take(8)
            previews.show(visible)
            while (running.isNotEmpty()) finish(running.keys.first())
            assertEquals(visible.map { it.link }, shown.values.toList())
        }
        previews.show(cells.take(1))
        assertTrue(shown.isEmpty())
        finish("image0")
        assertEquals("image0", shown[0])
        previews.show(emptyList())
        assertTrue(shown.isEmpty())
    }

    @Test fun flingAndDetachDiscardLateCallbacksWithoutQueuingSkippedTiles() {
        previews.show(cells.take(6))
        for (i in 6..494) previews.show(cells.drop(i).take(6))
        assertEquals(setOf("image0", "image1"), running.keys)
        finish("image1")
        assertTrue(shown.isEmpty())
        assertEquals(setOf("image0", "image494"), running.keys)
        finish("image494", null)
        assertEquals(setOf("image0", "image495"), running.keys)
        previews.show(emptyList())
        finish("image0")
        finish("image495")
        assertTrue(shown.isEmpty() && running.isEmpty())
    }

    @Test fun redrawKeepsBothSlotsOccupiedUntilOldCallbacksReturn() {
        val answers = mutableListOf<(String?) -> Unit>()
        val loader = PostPreviews<String> { _, done -> answers.add(done) }
        loader.show(cells.take(2))
        loader.show(emptyList())
        val replacement = PreviewCell<String>("image0") { value -> if (value != null) shown[2] = value }
        loader.show(listOf(replacement))
        assertEquals(2, answers.size)
        answers[0]("old")
        assertTrue(shown.isEmpty())
        assertEquals(3, answers.size)
        answers[2]("fresh")
        answers[1]("late")
        assertEquals(mapOf(2 to "fresh"), shown)
    }

    @Test fun evenAnOversizedViewportIsBoundedAndImmediateFailuresReleaseSlots() {
        val calls = mutableListOf<String>()
        val loader = PostPreviews<String> { link, done ->
            calls.add(link)
            done(if (link == "image0") null else link)
        }
        loader.show(cells)
        loader.show(cells)
        assertEquals(cells.take(8).map { it.link }, calls)
        assertEquals(7, shown.size)
        loader.show(emptyList())
        assertTrue(shown.isEmpty())
    }
}
