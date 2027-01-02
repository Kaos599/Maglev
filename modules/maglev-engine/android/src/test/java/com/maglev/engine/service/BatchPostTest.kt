package com.maglev.engine.service

import com.maglev.engine.WithEnglishTexts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BatchPostTest : WithEnglishTexts() {
    @Test fun removalAfterCollectionBlocksBothKindsUntilTheNextPoll() {
        for (removed in listOf("d:x", "t:x")) {
            val gate = CompletionWindow()
            val batch = DownloadBatch()
            gate.beginPoll()
            val collected = listOf("t:x", "d:x")
            gate.invalidate(removed)
            batch.forget(removed)
            fun register(key: String) = gate.register(key) {
                val kind = if (key.startsWith("t:")) DownloadNoticeModel.Kind.TORRENT else DownloadNoticeModel.Kind.LINK
                batch.recordSaved(key, key, 1, kind, 0)
            }
            collected.forEach { register(it) }
            assertEquals(collected - removed, batch.savedSnapshot().map { it.key })
            gate.beginPoll()
            register(removed)
            assertTrue(batch.hasSaved(removed))
        }
    }

    private fun done(vararg keys: String) = DownloadBatch.Done(
        keys.map { DownloadNoticeModel.Saved(it, it, 1, DownloadNoticeModel.Kind.LINK, 0) }, 0, 0)

    @Test fun removeOlderWhileBothWaitForAndroid() {
        val posts = BatchPosts()
        val settled = mutableListOf<String>()
        val a = posts.track({ settled.add("a") }, false, done("a"))
        val b = posts.track({ settled.add("b") }, false, done("b"))
        posts.forget("a")
        assertTrue(a.cancelled)
        assertEquals(done("b"), b.content)
        a.finish(true)
        assertEquals(listOf("a"), settled)
        assertEquals(1, posts.pending)
        b.finish(true)
        assertEquals(0, posts.pending)
    }

    @Test fun partialRemovalBeforeDispatchSurvivesQuietEditsAndDoesNotPoisonReuse() {
        val posts = BatchPosts()
        val original = posts.track({}, false, done("a", "b"))
        posts.forget("a")
        assertEquals(done("b"), original.content)
        val edit = posts.track(null, true, done("a", "b"))
        edit.inherit(original)
        assertEquals(done("b"), edit.content)
        val next = posts.track({}, false, done("a"))
        posts.forget("b")
        assertTrue(edit.cancelled)
        assertEquals(done("a"), next.content)
    }

    @Test fun cancellationBeforeDispatchOnlySettlesTheLatestBatch() {
        val posts = BatchPosts()
        val trace = mutableListOf<String>()
        val a = posts.track { trace.add("A") }
        val b = posts.track { trace.add("B") }
        val edit = posts.track(null, quiet = true)
        val cancelled = posts.cancelLatest()
        assertTrue(!a.cancelled && b.cancelled && edit.cancelled)
        assertTrue(cancelled === b.batch && cancelled === edit.batch)
        for (item in listOf(a, b, edit)) {
            if (!item.cancelled) trace.add("post")
            item.finish(true)
        }
        assertEquals(listOf("post", "A", "B"), trace)
        assertEquals(0, posts.pending)
        assertTrue(!posts.track(null).cancelled)
    }

    @Test fun deathBeforePostingRestoresThePublishedDebt() {
        val durable = mutableSetOf("link", "torrent")
        val first = BatchPosts()
        first.track { durable.clear() }
        assertEquals(1, first.pending)
        // Drop the process queue. The published files need no second copy.
        val restored = BatchPosts()
        assertEquals(setOf("link", "torrent"), durable)
        val next = restored.track { durable.clear() }
        next.finish(false)
        assertEquals(0, restored.pending)
        assertEquals(2, durable.size)
        restored.track { durable.clear() }.finish(true)
        assertTrue(durable.isEmpty())
        assertEquals(0, restored.pending)
    }

    @Test fun separateBatchesSettleOnlyAfterTheirOwnPost() {
        val posts = BatchPosts()
        val waiting = BatchQueue<BatchPosts.Delivery> { it }
        val durable = mutableSetOf("A", "B")
        val first = posts.track { durable.remove("A") }
        val next = posts.track { durable.remove("B") }
        waiting.enqueue(first, next, quiet = false)
        val correction = posts.track(null)
        waiting.enqueue(next, correction, quiet = true)
        waiting.takeFirst(correction).finish(true)
        assertEquals(setOf("B"), durable)
        assertEquals(1, posts.pending)
        waiting.takeFirst(correction).finish(true)
        assertTrue(durable.isEmpty())
        assertEquals(0, posts.pending)
    }

    @Test fun quietCorrectionInheritsTheOriginalAcknowledgement() {
        val posts = BatchPosts()
        var count = 0
        val original = posts.track { count++ }
        val correction = posts.track(null)
        correction.inherit(original)
        assertEquals(0, count)
        correction.finish(true)
        correction.finish(true)
        assertEquals(1, count)
        assertEquals(0, posts.pending)
    }
}
