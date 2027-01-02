package com.maglev.engine.videosites

import com.maglev.engine.WithEnglishTexts
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The queue result's words and its notification id, kept pure so a plain result never needs a hand to clear it. */
class VideoNoticesTest : WithEnglishTexts() {
    private fun counts(total: Int, added: Int) = QueueText.Counts(total, added, total - added)

    @Test fun completedQueueNamesTheSelectedMedia() {
        fun result(quality: String, vararg kinds: String, songs: Boolean = false): String {
            val entries = JSONArray(kinds.map { JSONObject().put("kind", it).put("result", "added") })
            val counts = QueueText.counts(JSONObject().put("quality", quality).put("entries", entries))
            return QueueText.result("done", counts, songs = songs)
        }
        assertEquals("Added all 2 photos.", result("photo", "", ""))
        assertEquals("Added 1 photo.", result("best", "photo"))
        assertEquals("Added all 2 items.", result("best", "photo", "video"))
        assertEquals("Added 1 video.", result("best", "video"))
        assertEquals("Added all 2 songs.", result("audio", "", "", songs = true))
    }

    @Test fun aFinishedQueueWithEverythingInIsOnlyAConfirmation() {
        assertTrue(QueueText.allAdded("done", counts(total = 2, added = 2)))
        assertTrue(QueueText.allAdded("done", counts(total = 1, added = 1)))
    }

    @Test fun aFailedEntryNeedsAttention() {
        assertFalse(QueueText.allAdded("done", counts(total = 5, added = 3)))
    }

    @Test fun storageFullAndStoppedAlwaysNeedAttention() {
        // The queue can end with every add in and still be a result the user has to read.
        assertFalse(QueueText.allAdded("full", counts(total = 2, added = 2)))
        assertFalse(QueueText.allAdded("stopped", counts(total = 2, added = 2)))
    }

    @Test fun anEmptyQueueIsNotAConfirmation() {
        assertFalse(QueueText.allAdded("done", counts(total = 0, added = 0)))
    }

    @Test fun alreadyInMaglevCountsAsAdded() {
        val q = JSONObject().put(
            "entries",
            JSONArray()
                .put(JSONObject().put("result", "added"))
                .put(JSONObject().put("result", "duplicate")),
        )
        assertEquals(QueueText.Counts(2, 1, 0, already = 1), QueueText.counts(q))
        assertTrue(QueueText.allAdded("done", QueueText.counts(q)))
    }

    @Test fun aPlaylistSaysWhatWasAlreadyInMaglevApartFromWhatItAdded() {
        // Adding the same playlist again adds nothing: the result must not read as 11 new downloads.
        assertEquals("Added 0 of 11. 11 already in Maglev.", QueueText.result("done", QueueText.Counts(11, 0, 0, already = 11)))
        assertEquals("Added 2 of 5. 2 already in Maglev. 1 couldn't be downloaded.", QueueText.result("done", QueueText.Counts(5, 2, 1, already = 2)))
        assertEquals("Stopped. Added 1 of 4. 1 already in Maglev.", QueueText.result("stopped", QueueText.Counts(4, 1, 2, already = 1)))
        // A batch keeps its own words: a link already in Transfers counts as in.
        assertEquals("Added all 3 links.", QueueText.result("done", QueueText.Counts(3, 1, 0, already = 2), batch = true))
    }

    /** The notice says why a list stopped, with the site that stopped it. */
    @Test fun aStoppedListSaysWhy() {
        fun line(by: String?, site: String? = null, batch: Boolean = false, state: String = "done", code: String? = by) =
            QueueText.stoppedLine(
                JSONObject().put("state", state).put("listStoppedBy", by).put("listStoppedSite", site).put("batch", batch)
                    .put("entries", JSONArray(listOf(JSONObject().put("result", if (code == null) "added" else "failed").put("code", code), JSONObject().put("result", "listStopped")))),
            )
        assertEquals("The list stopped. pinterest.com is limiting your account or connection for now.", line("SITE_RATE_LIMITED", "pinterest.com"))
        assertEquals("The list stopped. YouTube is limiting your account for up to an hour.", line("SITE_RATE_LIMITED"))
        assertEquals("The list stopped. Maglev isn't signed in to pinterest.com.", line("SIGN_IN_MISSING", "pinterest.com"))
        assertEquals("The list stopped", line("SIGN_IN_MISSING"))
        assertEquals("The list stopped. Private browsing is on.", line("SIGN_IN_PRIVATE"))
        assertNull(line(null))
        assertNull(line("SITE_RATE_LIMITED", "pinterest.com", batch = true))
        // The entry that gave the reason went in since, tried alone, or failed on something else.
        assertEquals("The list stopped", line("SIGN_IN_MISSING", "pinterest.com", code = null))
        assertEquals("The list stopped", line("SITE_RATE_LIMITED", "pinterest.com", code = "SITE_FAILED"))
        // You stopped it, or the disk filled, while one entry ran alone: the result says that already.
        assertNull(line("SITE_RATE_LIMITED", "pinterest.com", state = "stopped"))
        assertNull(line("SITE_RATE_LIMITED", "pinterest.com", state = "full"))
    }

    /** What a list never reached has not failed: 1 of 31 failed, not 27, and the list isn't "all added" either. */
    @Test fun aStoppedListCountsOnlyWhatFailed() {
        fun queue(vararg results: String) = JSONObject().put("entries", JSONArray(results.map { JSONObject().put("result", it) }))
        val stopped = QueueText.counts(queue("added", "added", "failed", "listStopped", "listStopped"))
        assertEquals(QueueText.Counts(5, 2, 1, unreached = 2), stopped)
        assertEquals("Added 2 of 5. 1 couldn't be downloaded.", QueueText.result("done", stopped))
        // A batch of links can't go on with what a site stopped, so there they are not added.
        assertEquals("Added 2 of 5. 3 couldn't be added.", QueueText.result("done", stopped, batch = true))
        assertEquals("Added 1 of 2. 1 couldn't be added.", QueueText.result("done", QueueText.counts(queue("duplicate", "listStopped")), batch = true))
        val afterRetry = QueueText.counts(queue("added", "duplicate", "listStopped"))
        assertEquals("Added 1 of 3. 1 already in Maglev.", QueueText.result("done", afterRetry))
        assertEquals("Added 1 of 2.", QueueText.result("done", QueueText.counts(queue("added", "listStopped"))))
        assertFalse(QueueText.allAdded("done", afterRetry))
    }

    @Test fun theResultWordsStayAsTheyWere() {
        assertEquals("Added 1 link.", QueueText.result("done", counts(total = 1, added = 1), batch = true))
        assertEquals("Added all 3 links.", QueueText.result("done", counts(total = 3, added = 3), batch = true))
        assertEquals("Added 3 of 5. 2 couldn't be added.", QueueText.result("done", counts(total = 5, added = 3), batch = true))
        assertEquals("Added 1 video.", QueueText.result("done", counts(total = 1, added = 1)))
        assertEquals("Added all 3 videos.", QueueText.result("done", counts(total = 3, added = 3)))
        assertEquals("Added 3 of 5. 2 couldn't be downloaded.", QueueText.result("done", counts(total = 5, added = 3)))
        assertEquals("Storage full. Added 2 of 3.", QueueText.result("full", counts(total = 3, added = 2)))
        assertEquals("Stopped. Added 2 of 3.", QueueText.result("stopped", counts(total = 3, added = 2)))
    }

    @Test fun aConfirmationSharesOneIdAndAProblemKeepsItsQueueId() {
        assertEquals(VideoNotices.ID_ADDED, VideoNotices.resultId("queue-a", allAdded = true))
        assertEquals(VideoNotices.ID_ADDED, VideoNotices.resultId("queue-b", allAdded = true))
        assertEquals(VideoNotices.idFor("queue-a"), VideoNotices.resultId("queue-a", allAdded = false))
        assertFalse(VideoNotices.idFor("queue-a") == VideoNotices.ID_ADDED)
    }
}
