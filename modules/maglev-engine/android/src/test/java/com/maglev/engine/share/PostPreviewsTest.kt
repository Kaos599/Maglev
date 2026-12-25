package com.maglev.engine.share

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PostPreviewsTest {
    private val shown = mutableMapOf<Int, String>()
    private val running = mutableMapOf<String, (String?) -> Unit>()
    private val box = PreviewBox(100, 100, false)
    private val previews = PostPreviews<String> { cell, done ->
        check(running.put(cell.link, done) == null)
        assertTrue(running.size <= 2)
    }
    private val cells = List(500) { i ->
        PreviewCell<String>("image$i", box) { value ->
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
        val replacement = PreviewCell<String>("image0", box) { value -> if (value != null) shown[2] = value }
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
        val loader = PostPreviews<String> { cell, done ->
            calls.add(cell.link)
            done(if (cell.link == "image0") null else cell.link)
        }
        loader.show(cells)
        loader.show(cells)
        assertEquals(cells.take(PostPreviews.MOST).map { it.link }, calls)
        assertEquals(PostPreviews.MOST - 1, shown.size)
        loader.show(emptyList())
        assertTrue(shown.isEmpty())
    }

    @Test fun aPictureAndItsSmallCopyAreFetchedOneAfterTheOther() {
        val copy = PreviewCell<String>("image0", PreviewBox(48, 48, true)) { value -> if (value == null) shown.remove(900) else shown[900] = value }
        previews.show(listOf(cells[0], copy, cells[1]))
        // The loader above fails on a second request for an address that is still being fetched.
        assertEquals(setOf("image0", "image1"), running.keys)
        finish("image0")
        assertEquals(setOf("image0", "image1"), running.keys)
        finish("image0")
        finish("image1")
        assertEquals(setOf(0, 1, 900), shown.keys)
    }

    @Test fun onlyAPreviewThatDidNotComeCountsAsMissing() {
        previews.show(cells.take(2))
        finish("image0", null)
        finish("image1")
        assertTrue(cells[0].failed)
        assertFalse(cells[1].failed)
        previews.show(emptyList())
        assertFalse(cells[0].failed || cells[1].failed)
    }

    @Test fun previewsAreAskedForFromThePlaceOutwards() {
        val inView = mapOf(6 to "p6", 7 to "p7", 8 to "p8")
        val small = mapOf(4 to "s4", 7 to "s7", 9 to "s9")
        assertEquals(listOf("p7", "p6", "p8", "s7", "s9", "s4"), previewsNear(null, inView, small, 7))
        assertEquals(listOf("whole", "p7"), previewsNear("whole", inView, small, 7).take(2))
        // The album has no small row: only what is on screen, never the other 480.
        assertEquals((20..37).toSet(), previewsNear(null, (20..37).associateWith { it }, emptyMap(), 21).toSet())
    }

    @Test fun aPreviewIsKeptAtTheSizeItIsShown() {
        val page = PreviewBox(576, 632, false)
        assertEquals(PictureSize(4, 576, 432), pictureSize(4000, 3000, page))
        // Forty times as tall as wide: the whole of it still fits.
        assertEquals(PictureSize(16, 16, 632), pictureSize(500, 20_000, page))
        // Never enlarged.
        assertEquals(PictureSize(1, 120, 90), pictureSize(120, 90, page))
        assertNull(pictureSize(0, 90, page))
        assertNull(pictureSize(120, 90, PreviewBox(0, 0, false)))
    }

    @Test fun aSquareOfTheAlbumNeverHoldsTheRestOfALongPicture() {
        assertEquals(PictureSize(2, 200, 200), pictureSize(500, 20_000, PreviewBox(200, 200, true)))
        // At full sharpness the decode alone would need 24 MB, so it is read smaller.
        assertEquals(PictureSize(4, 300, 300), pictureSize(600, 40_000, PreviewBox(300, 300, true)))
    }
}
