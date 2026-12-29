package com.maglev.engine.videosites

import java.io.File
import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class BackupQueueStartTest {
    @Test fun anOlderQueueCopyCannotResumeAfterARewriteAndRestart() {
        val dir = kotlin.io.path.createTempDirectory().toFile()
        try {
            val q = queue(true, "held").put("id", "q")
            val store = WorkStore(syncBakFd = {
                if (File(dir, "q.json.bak").exists()) throw IOException("Unavailable")
                it.fd.sync()
            })
            store.save(dir, q)
            store.save(dir, JSONObject(q.toString()).put("paused", false))
            assertFalse(WorkStore().requiresIndividualResume(dir, "q"))
            File(dir, "q.json").writeText("{")
            val recovered = WorkStore()
            check(recovered.load(dir, "q")!!.optBoolean("paused"))
            recovered.save(dir, q)
            val restart = WorkStore()
            val result = PlaylistQueue.startAllWith(
                Any(), { restart.load(dir, "q") }, { error("Must preserve the hold") },
                recovered = { restart.requiresIndividualResume(dir, "q") }, canResume = { false },
            ) { error("Must preserve a later pause") }
            assertEquals("INVALID_STATE", result["code"])
            assertEquals(0, result["started"])
        } finally {
            dir.deleteRecursively()
        }
    }

    private class Queue(var saved: JSONObject?) {
        fun start(resume: (String) -> Map<String, Any?>): Map<String, Any?> =
            PlaylistQueue.startAllWith(
                Any(), { saved?.let { JSONObject(it.toString()) } }, { saved = JSONObject(it.toString()) },
                canResume = { saved?.optString("state")?.let { it != "stopped" } == true },
            ) {
                target -> resume(target.id)
            }
    }

    private fun entry(id: String) = JSONObject().put("transferInstance", "a".repeat(32)).put("result", "added").put("downloadId", id)

    private fun queue(paused: Boolean, vararg ids: String) = JSONObject()
        .put("kind", "queue").put("paused", paused)
        .put("entries", JSONArray(ids.map(::entry)))

    @Test fun missingAndWrongKindRefuse() {
        assertEquals("NOT_FOUND", Queue(null).start { error("resume") }["code"])
        assertEquals("NOT_FOUND", Queue(queue(true).put("kind", "job")).start { error("resume") }["code"])
    }

    @Test fun cachedQueueStateControlsRestorePreflight() {
        val dir = kotlin.io.path.createTempDirectory().toFile()
        try {
            val store = WorkStore()
            val q = queue(true, "child").put("id", "q").put("state", "running")
            assertFalse(store.canResumeRestoredQueue(dir, "q"))
            assertFalse(store.canResumeRestoredQueue(dir, "../q"))
            store.save(dir, q)
            assertEquals(true, store.canResumeRestoredQueue(dir, "q"))
            store.save(dir, q.put("kind", "job"))
            assertFalse(store.canResumeRestoredQueue(dir, "q"))
            store.save(dir, q.put("kind", "queue").put("state", "stopped"))
            assertFalse(store.canResumeRestoredQueue(dir, "q"))
            assertFalse(WorkStore().canResumeRestoredQueue(dir, "q"))
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test fun stopCannotEnterWhileAChildIsAdmitting() {
        val gate = Any()
        var saved = queue(true, "child").put("state", "running")
        val reply = PlaylistQueue.startAllWith(
            gate, { JSONObject(saved.toString()) }, { saved = JSONObject(it.toString()) },
            canResume = { saved.optString("state") != "stopped" },
        ) {
            check(Thread.holdsLock(gate)) { "Stop can enter between preflight and native admission" }
            mapOf("ok" to true, "started" to true)
        }
        synchronized(gate) {
            saved.put("state", "stopped")
        }
        assertEquals(1, reply["started"])
    }

    @Test fun stoppedRestoredQueuePreservesOnlyTheConfirmedStart() {
        val queue = Queue(queue(true, "first", "second").put("state", "running"))
        val seen = mutableListOf<String>()
        val result = queue.start {
            seen += it
            queue.saved!!.put("state", "stopped")
            mapOf("ok" to true, "started" to true)
        }
        assertEquals(listOf("first"), seen)
        assertEquals(mapOf("ok" to true, "started" to 1, "individualResume" to true), result)
        assertEquals("stopped", queue.saved!!.optString("state"))
        assertEquals("INVALID_STATE", queue.start { error("stopped queue resumed") }["code"])
    }

    @Test fun storageHeldChildIsNeverReplayedAfterAutomaticReleaseAndManualPause() {
        val queue = Queue(queue(true, "held", "refused"))
        val first = queue.start {
            if (it == "held") mapOf("ok" to true, "held" to true) else mapOf("ok" to false, "code" to "BUSY")
        }
        var manuallyPaused = true
        val seen = mutableListOf<String>()
        val retry = queue.start {
            seen += it
            if (it == "held") manuallyPaused = false
            mapOf("ok" to true, "started" to true)
        }
        assertEquals(listOf("refused"), seen)
        assertEquals(true, manuallyPaused)
        assertEquals(1, first["downloadsHeld"])
        assertEquals(true, first["pending"])
        assertEquals(1, retry["started"])
    }

    @Test fun partialReceiptRetainsOnlyRefusedChildren() {
        val queue = Queue(queue(true, "first", "held", "refused", "threw"))
        val seen = mutableListOf<String>()
        val first = queue.start {
            assertFalse(queue.saved!!.optBoolean("paused"))
            seen += it
            when (it) {
                "held" -> mapOf("ok" to true, "held" to true)
                "refused" -> mapOf("ok" to false, "code" to "BUSY")
                "threw" -> throw IllegalStateException("unavailable")
                else -> mapOf("ok" to true, "started" to true)
            }
        }
        assertEquals(listOf("first", "held", "refused", "threw"), seen)
        assertEquals(mapOf("ok" to true, "started" to 1, "downloadsHeld" to 1, "pending" to true, "individualResume" to true), first)
        queue.saved!!.getJSONArray("entries").put(entry("added-after-release"))
        seen.clear()
        val retry = queue.start { seen += it; mapOf("ok" to true, "started" to true) }
        assertEquals(listOf("refused"), seen)
        assertEquals(1, retry["started"])
        assertNull(retry["individualResume"])
        assertNull(retry["pending"])
        assertEquals(0, queue.start { error("already started") }["started"])
    }

    @Test fun anAppliedResumeWithALostReplyCannotOverrideALaterPause() {
        for (code in listOf("INTERNAL", "THROW", "TIMEOUT", "", "MALFORMED")) {
            var disk = queue(true, "one").toString()
            var calls = 0
            var paused = true
            fun start() = PlaylistQueue.startAllWith(Any(), { JSONObject(disk) }, { disk = it.toString() }, canResume = { true }) {
                calls++
                paused = false
                when (code) {
                    "THROW" -> throw IOException("Lost reply")
                    "MALFORMED" -> emptyMap()
                    else -> mapOf("ok" to false, "code" to code)
                }
            }
            val first = start()
            assertFalse(paused)
            paused = true
            val second = start()
            assertEquals(code, 1, calls)
            assertEquals(true, paused)
            assertEquals(mapOf("ok" to true, "started" to 0, "individualResume" to true), first)
            assertNull(second["pending"])
        }
    }

    @Test fun confirmedRefusalsKeepTheChildAvailableForRetry() {
        for (code in listOf("STORAGE_UNAVAILABLE", "PERMISSION", "INVALID_STATE", "ENGINE_UNAVAILABLE", "NOT_INITIALIZED", "BUSY")) {
            val queue = Queue(queue(true, "child"))
            val result = queue.start { mapOf("ok" to false, "code" to code) }
            assertEquals(code, true, result["pending"])
            assertNull(result["individualResume"])
            assertEquals(1, queue.start { mapOf("ok" to true, "started" to true) }["started"])
        }
    }

    @Test fun recoveryRefusesOnlyRestoresIncludingLegacyEntries() {
        for (kind in listOf("plain", "batch", "held", "released", "legacy")) {
            val q = queue(kind in setOf("batch", "held"), "a").put("id", "q")
            if (kind == "batch") q.put("batch", true)
            if (kind == "released") q.put("backupReleased", true)
            if (kind == "legacy") q.getJSONArray("entries").getJSONObject(0).put("id", "restore-0")
            val dir = kotlin.io.path.createTempDirectory().toFile()
            try {
                WorkStore().save(dir, q)
                File(dir, "q.json").writeText("{")
                val store = WorkStore()
                store.save(dir, store.load(dir, "q")!!)
                val fresh = WorkStore()
                val guarded = kind !in setOf("plain", "batch")
                assertEquals(kind, guarded, fresh.requiresIndividualResume(dir, "q"))
                var calls = 0
                val result = PlaylistQueue.startAllWith(
                    Any(), { fresh.load(dir, "q") }, { fresh.save(dir, it) }, recovered = { true }, canResume = { fresh.canResumeRestoredQueue(dir, "q") },
                ) { calls++; mapOf("ok" to true) }
                assertEquals(kind, if (guarded) 0 else 1, calls)
                assertEquals(kind, !guarded, result["ok"])
            } finally {
                dir.deleteRecursively()
            }
        }
    }

    @Test fun retryReservesItsChildrenBeforeResumeAndNeverReplaysAnUnconfirmedAttempt() {
        var disk = queue(true, "held").toString()
        var fail = false
        fun start(resume: () -> Map<String, Any?>) = PlaylistQueue.startAllWith(
            Any(), { JSONObject(disk) }, { disk = it.toString() },
            saveProgress = { if (!fail) disk = it.toString(); !fail }, canResume = { true },
        ) { resume() }

        assertEquals(true, start { mapOf("ok" to false, "code" to "BUSY") }["pending"])
        fail = true
        assertEquals(1, start { mapOf("ok" to true, "started" to true) }["started"])
        // Only the pre-resume write survived. A subsequent pause must win.
        fail = false
        assertEquals(mapOf("ok" to true, "started" to 0, "individualResume" to true), start { error("stale retry") })
        assertFalse(JSONObject(disk).getJSONArray("entries").getJSONObject(0).optBoolean("backupStartPending"))
    }

    @Test fun oldRetryPermissionMayIncludeAnAcceptedStorageHold() {
        val saved = queue(false, "old").put("backupReleased", true).put("backupRetryReady", true)
        saved.getJSONArray("entries").getJSONObject(0).put("backupStartPending", true)
        assertEquals(mapOf("ok" to true, "started" to 0, "individualResume" to true), Queue(saved).start { error("legacy pending outcome") })
    }

    @Test fun oldPendingEntryWithoutAConfirmedOutcomeNeverAuthorizesResume() {
        val saved = queue(false, "old").put("backupReleased", true)
        saved.getJSONArray("entries").getJSONObject(0).put("backupStartPending", true)
        assertEquals(mapOf("ok" to true, "started" to 0, "individualResume" to true), Queue(saved).start { error("unknown outcome") })
    }

    @Test fun noOpAndMissingChildrenSettleWithoutStartCredit() {
        val queue = Queue(queue(true, "already-active", "finished", "failed-probe", "file-choice", "removed", "started"))
        val result = queue.start {
            when (it) {
                "started" -> mapOf("ok" to true, "started" to true)
                "removed" -> mapOf("ok" to false, "code" to "NOT_FOUND")
                else -> mapOf("ok" to true)
            }
        }
        assertEquals(mapOf("ok" to true, "started" to 1), result)
        assertEquals(0, queue.start { error("settled") }["started"])
    }

    @Test fun twoRestoredQueuesNeverResumeAnOrdinaryFailedRow() {
        for (site in listOf("first.example", "second.example")) {
            val stored = queue(true, "direct-mp4").put("pageUrl", "https://$site/video")
            stored.getJSONArray("entries").getJSONObject(0).put("preexisting", true).put("retake", true)
            val queue = Queue(stored)
            assertEquals(mapOf("ok" to true, "started" to 0), queue.start { error("ordinary download must stay untouched") })
        }
    }

    @Test fun provenanceProtectsWaitingRowsOnBothSidesOfRelease() {
        val paused = queue(true)
        val released = queue(false).put("backupReleased", true)
        assertEquals(mapOf("paused" to true, "skipWaitingLinkRefresh" to true), PlaylistQueue.mediaAddOptions(paused))
        assertEquals(mapOf("skipWaitingLinkRefresh" to true), PlaylistQueue.mediaAddOptions(released))
        assertEquals(emptyMap<String, Any?>(), PlaylistQueue.mediaAddOptions(queue(false)))
        assertEquals(mapOf("paused" to true), PlaylistQueue.mediaAddOptions(queue(true).put("batch", true)))
    }

    @Test fun missingQueueInstanceRequiresIndividualResume() {
        val saved = queue(true, "child")
        saved.getJSONArray("entries").getJSONObject(0).remove("transferInstance")
        val result = Queue(saved).start { error("Unknown lifetime") }
        assertEquals(true, result["individualResume"])
        assertEquals(0, result["started"])
    }

    @Test fun aRefusedChildKeepsTheOriginalInstanceForRetry() {
        var saved = queue(true, "child")
        fun release(instance: String): Map<String, Any?> =
            PlaylistQueue.startAllWith(Any(), { JSONObject(saved.toString()) }, { saved = it }, canResume = { true }) { target ->
                assertEquals("a".repeat(32), target.transferInstance)
                if (target.transferInstance == instance) mapOf("ok" to false, "code" to "BUSY")
                else mapOf("ok" to false, "code" to "NOT_FOUND")
            }
        assertEquals(true, release("a".repeat(32))["pending"])
        val retry = release("b".repeat(32))
        assertEquals(0, retry["started"])
        assertFalse(retry["pending"] == true)
    }

    @Test fun oldQueueReceiptCannotResumeAnUnmarkedOrForeignDownload() {
        val started = mapOf("ok" to true, "started" to true)
        fun resume(origin: String?) = PlaylistQueue.resumeOwnedDownload(
            "shared", "restored:restore-0",
            mapOf("ok" to true, "downloads" to listOf(mapOf("id" to "shared", "state" to "needs_link", "origin" to origin))),
        ) { started }
        assertEquals("NOT_FOUND", resume(null)["code"])
        assertEquals("NOT_FOUND", resume("other:ordinary")["code"])
        assertEquals(started, resume("restored:restore-0"))
    }

    @Test fun interruptedAddIsRecoveredBeforeReleaseAndRemainsHeldWhenReadFails() {
        var saved = queue(true, "child").apply {
            getJSONArray("entries").getJSONObject(0).put("result", "adding").remove("downloadId")
        }
        fun start(recover: (JSONObject) -> Boolean, resume: (PlaylistQueue.ResumeTarget) -> Map<String, Any?>) =
            PlaylistQueue.startAllWith(Any(), { JSONObject(saved.toString()) }, { saved = it }, recover = recover, canResume = { true }, resume = resume)
        assertEquals("BUSY", start({ false }) { error("can't verify ownership") }["code"])
        assertEquals(true, saved.optBoolean("paused"))
        val result = start(recover = {
            it.getJSONArray("entries").put(0, entry("child"))
            true
        }) { target ->
            assertEquals("child", target.id)
            mapOf("ok" to true, "started" to true)
        }
        assertEquals(1, result["started"])
    }

    @Test fun pausedBatchCanStillRetryItsPreexistingChild() {
        val saved = queue(true, "batch-retry").put("batch", true)
        saved.getJSONArray("entries").getJSONObject(0).put("preexisting", true).put("retake", true)
        val queue = Queue(saved)
        assertEquals(1, queue.start {
            assertEquals("batch-retry", it)
            mapOf("ok" to true)
        }["started"])
    }

    @Test fun pauseDuringRecoveryKeepsTheQueueHeldEvenWithoutAnAdoptedChild() {
        val saved = queue(true)
        saved.getJSONArray("entries").put(JSONObject().put("id", "restore-0").put("result", "adding"))
        var epoch = 0
        var writes = 0
        val reply = PlaylistQueue.startAllWith(
            Any(), { JSONObject(saved.toString()) }, { writes++ },
            recover = { epoch++; true }, canResume = { epoch == 0 },
        ) { error("No child should start") }
        assertEquals(1, epoch)
        assertEquals("BUSY", reply["code"])
        assertEquals(0, writes)
    }

    @Test fun pauseBetweenChildrenNeedsOnlyRetryForTheRemainingChild() {
        var saved = queue(true, "first", "second")
        var epoch = 0
        val calls = mutableListOf<String>()
        fun start(tap: Int) = PlaylistQueue.startAllWith(
            Any(), { JSONObject(saved.toString()) }, { saved = it }, canResume = { epoch == tap },
        ) {
            calls += it.id
            if (it.id == "first") epoch++
            mapOf("ok" to true, "started" to true)
        }
        assertEquals(mapOf("ok" to true, "started" to 1, "pending" to true), start(0))
        assertEquals(listOf("first"), calls)
        assertEquals(mapOf("ok" to true, "started" to 1), start(1))
        assertEquals(listOf("first", "second"), calls)
    }

    @Test fun staleWorkerCannotReleaseAQueueBeforeItsFirstChild() {
        val saved = queue(true)
        val result = PlaylistQueue.startAllWith(
            Any(), { saved }, { error("The hold must stay in place") }, canResume = { false },
        ) { error("No child should start") }
        assertEquals("BUSY", result["code"])
        assertEquals(true, saved.optBoolean("paused"))
    }

    @Test fun healthyLegacyReleasedRestoreCannotUseOrdinaryResume() {
        val saved = queue(false, "child")
        saved.getJSONArray("entries").getJSONObject(0).put("id", "restore-0").remove("transferInstance")
        val result = Queue(saved).start { error("A released restore has no new start permission") }
        assertEquals("INVALID_STATE", result["code"])
        assertEquals(0, result["started"])
    }

    @Test fun ordinaryQueueKeepsItsPreviousResumeBehavior() {
        val queue = Queue(queue(false, "ordinary"))
        repeat(2) {
            val result = queue.start { mapOf("ok" to true, "held" to true) }
            assertEquals(mapOf("ok" to true, "started" to 1), result)
        }
    }
}
