package com.maglev.engine.videosites

import com.maglev.engine.service.NotStarted
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EarlyPostQueueTest {
    @Test fun photoAddStaysNotStartedAcrossRestart() = checkPost("photo")
    @Test fun videoAddStaysNotStartedAcrossRestart() = checkPost("video")

    private fun checkPost(media: String) {
        val dir = kotlin.io.path.createTempDirectory().toFile()
        try {
            val id = "job-post"
            val child = JSONObject().put("id", "$media-1").put("kind", media)
                .put("result", "added").put("downloadId", "child-$media")
            val q = JSONObject().put("id", id).put("kind", "queue").put("state", "running")
                .put("parentJob", id).put("paused", true).put("entries", JSONArray().put(child))
            fun checkOptions(queue: JSONObject) {
                val options = PlaylistQueue.mediaAddOptions(queue)
                assertEquals(mapOf("paused" to true, "queued" to true, "skipWaitingLinkRefresh" to true), options)
                val row = mapOf("id" to "child-$media", "added_queued" to options["queued"], "state" to "paused")
                val marks = NotStarted.missingMarks(emptySet(), listOf(row))
                assertEquals(1, marks.size)
                assertTrue(NotStarted.waits(marks, marks.single(), row))
                assertFalse(hasRestoreChildren(queue))
            }

            checkOptions(q)
            WorkStore().save(dir, q)
            val cold = WorkStore()
            checkOptions(cold.load(dir, id)!!)
            assertFalse(cold.canResumeRestoredQueue(dir, id))

            val result = PlaylistQueue.startAllWith(
                Any(), { cold.load(dir, id) }, { error("Unexpected group save") },
                recover = { error("Unexpected backup recovery") }, canResume = { true },
            ) { error("Unexpected backup group start") }
            assertEquals("INVALID_STATE", result["code"])
            assertTrue(cold.load(dir, id)!!.optBoolean("paused"))

            WorkStore().save(dir, q)
            dir.resolve("$id.json").writeText("{")
            val recovered = WorkStore()
            checkOptions(recovered.load(dir, id)!!)
            assertFalse(recovered.requiresIndividualResume(dir, id))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun trueRestoresRetainTheHoldAndBatchStillUsesItsOwnStartPath() {
        val restored = JSONObject().put("id", "queue-r").put("kind", "queue").put("paused", true)
            .put("parentJob", "different-id")
        assertTrue(hasRestoreChildren(restored))
        assertEquals(mapOf("paused" to true, "skipWaitingLinkRefresh" to true), PlaylistQueue.mediaAddOptions(restored))
        val reply = PlaylistQueue.startAllWith(
            Any(), { restored }, { error("Unexpected save") }, canResume = { false },
        ) { error("Unexpected resume") }
        assertEquals("BUSY", reply["code"])
        val legacy = JSONObject().put("kind", "queue")
            .put("entries", JSONArray().put(JSONObject().put("id", "restore-1")))
        assertTrue(hasRestoreChildren(legacy))
        val batch = JSONObject().put("kind", "queue").put("paused", true).put("batch", true)
            .put("entries", JSONArray())
        assertFalse(hasRestoreChildren(batch))
        assertEquals(mapOf("paused" to true), PlaylistQueue.mediaAddOptions(batch))
        var saves = 0
        val batchReply = PlaylistQueue.startAllWith(
            Any(), { batch }, { saves++ }, canResume = { false },
        ) { error("No children were added") }
        assertEquals(true, batchReply["ok"])
        assertEquals(1, saves)
    }
}
