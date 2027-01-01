package com.maglev.engine.service

import org.junit.Assert.*
import org.junit.Test
import java.io.File

class NewsCompletionsTest {
    private var disk = emptySet<String>()
    private var pending: Map<String, Any?> = batch()
    private var committed = true
    private var sent = true
    private var writable = true
    private var readable = true
    private var throwsOnRead = false
    private var acknowledged = true
    private val events = mutableListOf<String>()
    private fun batch(
        receipts: List<Map<String, Any>> = emptyList(),
        staged: List<Map<String, Any>> = emptyList(),
        busy: Boolean = false,
        settled: List<String> = emptyList(),
    ): Map<String, Any?> = mapOf("ok" to true, "ready" to true, "busy" to busy, "receipts" to receipts, "staged" to staged, "settled" to settled)
    private fun receipt(key: String, live: Boolean = true) = mapOf("key" to key, "live" to live)
    private val markers = mutableMapOf<String, String>()
    private fun consumer(rescue: (String) -> Boolean = { false }) = NewsCompletions(
        pending = { check(!throwsOnRead); pending },
        readMarker = { markers[it] },
        writeMarker = { marker, key -> if (key == null) markers.remove(marker) else markers[marker] = key },
        rescue = rescue,
        load = { check(readable); disk },
        save = { events += "save"; if (writable) disk = it; writable },
        delivered = { events += "delivered:$it"; sent },
        activity = { events += "busy:$it" },
        success = { k, live, busy -> events += "commit:$k:$live:$busy"; committed },
        ack = { events += "ack:${it.joinToString()}"; acknowledged },
    )

    @Test fun unavailableHistoryHasABoundedRecoveryAndAQueuedRetryClearsIt() {
        val owners = CopyOwners(maxActive = 2)
        val epoch = owners.snapshot()
        val c = consumer()
        throwsOnRead = true
        for (time in listOf(0L, 44_999L, 46_000L)) {
            val snapshot = c.poll { false }
            assertNull(snapshot)
            for (key in listOf("dl:a", "b")) {
                owners.missingHistory(epoch, key, time)
                assertEquals(time >= 45_000, owners.historyUnavailable(key, time))
            }
        }
        throwsOnRead = false
        pending = batch(staged = listOf(mapOf("id" to "a", "key" to "saved")))
        assertTrue(c.poll { false }!!.known("a"))
        val active = owners.start(epoch, "dl:active", null)!!
        val second = owners.start(epoch, "second", null)!!
        owners.missingHistory(epoch, active.key, 0)
        assertFalse(owners.historyUnavailable(active.key, 120_000))
        owners.turns(epoch, setOf("dl:a"))
        assertNull(owners.start(epoch, "dl:a", null))
        assertFalse(owners.historyUnavailable("dl:a", 120_000))
        owners.finish(active)
        owners.finish(second)
        owners.retire("b", false) {}
        owners.missingHistory(epoch, "b", 0)
        assertFalse(owners.historyUnavailable("b", 120_000))
    }

    @Test fun firstObservationAndRestoredCompletionsNeedNoRunningEdge() {
        pending = batch(listOf(receipt("old", false), receipt("new")))
        consumer().poll { false }
        assertEquals(listOf("busy:false", "commit:old:false:false", "commit:new:true:false", "ack:old, new"), events)
    }

    @Test fun failedCommitOrAckCannotSendAgain() {
        val c = consumer()
        pending = batch(listOf(receipt("a")))
        committed = false
        c.poll { false }
        assertFalse(events.any { it.startsWith("ack:") })
        committed = true
        acknowledged = false
        c.poll { false }
        acknowledged = true
        c.poll { false }
        assertEquals(1, events.count { it == "commit:a:true:false" })
        assertEquals(2, events.count { it == "ack:a" })
    }

    @Test fun stagedCopyBindsGenerationAndCrashReplaysSilentlyEvenAfterRemoval() {
        val c = consumer()
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "a")))
        val original = checkNotNull(c.poll { false })
        assertEquals("a", original.waiting["same"])
        assertEquals(listOf("busy:true"), events)
        sent = false
        assertTrue(c.publish(original.waiting.getValue("same")))
        assertEquals(listOf("save", "delivered:a"), events.takeLast(2))
        assertEquals(setOf("a"), disk)
        sent = true
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "b")))
        val next = checkNotNull(consumer().poll { false })
        assertEquals("b", next.waiting["same"])
        assertTrue("commit:a:false:true" in events)
        assertFalse("delivered:b" in events)
        assertTrue(disk.isEmpty())
    }

    @Test fun verifiedCopyMayBeLiveOnlyWhenDeliveredInThisProcess() {
        val c = consumer()
        assertTrue(c.publish("one"))
        pending = batch(listOf(receipt("one")))
        c.poll { false }
        assertTrue("commit:one:true:false" in events)
        assertTrue(disk.isEmpty())
        disk = setOf("two")
        pending = batch(listOf(receipt("two")))
        consumer().poll { false }
        assertTrue("commit:two:false:false" in events)
    }

    @Test fun unavailableOrMalformedHistoryCannotAcknowledge() {
        val c = consumer()
        val good = batch(listOf(receipt("a")))
        for (bad in listOf(good - "staged", good + ("ready" to false), good + ("ok" to false),
            good + ("receipts" to listOf(receipt("a"), mapOf("key" to ""))))) {
            pending = bad
            assertNull(c.poll { false })
        }
        assertTrue(events.all { it == "busy:true" })
    }

    @Test fun unknownOrBusyCountsWithoutSending() {
        pending = batch(listOf(receipt("a"))) - "busy"
        consumer().poll { false }
        pending = batch(listOf(receipt("b")))
        consumer().poll { true }
        pending = batch(listOf(receipt("c")), busy = true)
        consumer().poll { false }
        for (key in listOf("a","b","c")) assertTrue("commit:$key:true:true" in events)
    }

    @Test fun failedPublicationPersistenceAndDeliveryCannotAuthorizeCleanup() {
        writable = false
        sent = false
        assertFalse(consumer().publish("a"))
        assertTrue(disk.isEmpty())
    }

    @Test fun activityProbeFailureStillConsumesTheMomentAsBusy() {
        pending = batch(listOf(receipt("a")))
        consumer().poll { error("activity unavailable") }
        assertEquals(listOf("busy:true", "commit:a:true:true", "ack:a"), events)
    }

    @Test fun anotherTransferStartingBeforeCommitSuppressesTheReminder() {
        pending = batch(listOf(receipt("a")))
        var probes = 0
        consumer().poll { ++probes > 1 }
        assertTrue("commit:a:true:true" in events)
    }

    @Test fun unavailableDeliveryRetainsPublicationUntilCommitAndAck() {
        disk = setOf("a")
        pending = batch(staged = listOf(mapOf("id" to "1", "key" to "a")))
        sent = false
        val c = consumer()
        c.poll { false }
        assertEquals(setOf("a"), disk)
        assertFalse(events.any { it.startsWith("ack:") || it.startsWith("commit:") })
        sent = true
        acknowledged = false
        c.poll { false }
        assertEquals(setOf("a"), disk)
        acknowledged = true
        pending = batch(listOf(receipt("a")))
        c.poll { false }
        assertTrue(disk.isEmpty())
        assertFalse(events.any { it.startsWith("commit:a:true") })
    }

    @Test fun concurrentPublicationCannotLoseEitherKey() {
        val c = consumer()
        val threads = listOf("one", "two").map { key -> kotlin.concurrent.thread { c.publish(key) } }
        threads.forEach { it.join() }
        assertEquals(setOf("one", "two"), disk)
    }

    @Test fun unknownGenerationCannotFreeAndReconciliationIsSilent() {
        val c = consumer()
        pending = mapOf("ok" to false)
        assertFalse(c.record(c.poll { false }, "same"))
        assertTrue(disk.isEmpty())
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "a")))
        val afterRestart = consumer()
        assertTrue(afterRestart.record(afterRestart.poll { false }, "same", replay = true))
        pending = batch(listOf(receipt("a")))
        afterRestart.poll { false }
        assertTrue("commit:a:false:false" in events)
        assertTrue("ack:a" in events)
    }

    @Test fun failedWritesKeepVerifiedCopyForRetryWithoutFalseCredit() {
        val c = consumer()
        pending = batch(staged = listOf(mapOf("id" to "1", "key" to "a")))
        writable = false
        sent = false
        assertFalse(c.record(c.poll { false }, "1"))
        assertFalse(events.any { it.startsWith("commit:") })
        writable = true
        assertTrue(c.record(c.poll { false }, "1", replay = true))
        assertEquals(setOf("a"), disk)
        sent = true
        c.poll { false }
        assertTrue("commit:a:false:true" in events)
    }

    @Test fun missingGenerationCannotAuthorizeCleanup() {
        val c = consumer()
        assertFalse(c.record(c.poll { false }, "missing"))
        assertEquals(listOf("busy:false"), events)
    }

    @Test fun recoveredGenerationIsNotOfferedForASecondPublication() {
        disk = setOf("a")
        pending = batch(staged = listOf(mapOf("id" to "1", "key" to "a")))
        val afterRecovery = consumer().poll { false }
        assertNull(afterRecovery?.waiting?.get("1"))
        assertEquals(listOf("ack:a"), events.filter { it.startsWith("ack:") })
        assertTrue(disk.isEmpty())
    }

    @Test fun aThrowAtTheLastActivityCheckConsumesWithoutPosting() {
        pending = batch(listOf(receipt("a")))
        var first = true
        consumer().poll {
            check(first)
            first = false
            false
        }
        assertTrue("commit:a:true:true" in events)
        assertTrue("ack:a" in events)
    }

    @Test fun unreadableLocalJournalDoesNotInvalidateNativeSettlement() {
        pending = batch(listOf(receipt("a")), settled = listOf("legacy"))
        readable = false
        val c = consumer()
        val snapshot = c.poll { false }
        assertTrue(c.record(snapshot, "legacy"))
        assertFalse(c.record(snapshot, "missing"))
        assertEquals(listOf("busy:true"), events)
    }

    @Test fun baselineAndAlreadyDeliveredCanFreeWithoutPublishingAgain() {
        pending = batch(settled = listOf("old", "delivered"))
        val c = consumer()
        val snapshot = c.poll { false }
        assertTrue(c.record(snapshot, "old"))
        assertTrue(c.record(snapshot, "delivered", replay = true))
        assertFalse(c.record(snapshot, "missing"))
        assertEquals(listOf("busy:false"), events)
    }

    @Test fun nativeSaveFailureThenFlushSettlesCopyAndConsumesSilently() {
        val c = consumer()
        pending = batch(staged = listOf(mapOf("id" to "id", "key" to "a")))
        writable = false
        sent = false
        assertFalse(c.record(c.poll { false }, "id"))
        pending = batch(listOf(receipt("a")), settled = listOf("id"))
        val afterFlush = c.poll { false }
        assertTrue(c.record(afterFlush, "id", replay = true))
        assertEquals(1, events.count { it == "delivered:a" })
        assertTrue("commit:a:false:false" in events)
        assertTrue("ack:a" in events)
    }

    @Test fun contradictoryOrUnavailableSettlementCannotAuthorizeCleanupOrAck() {
        val c = consumer()
        val baseline = batch(listOf(receipt("a")), settled = listOf("id"))
        for (bad in listOf(baseline + ("ready" to false), baseline + ("settled" to listOf("id", "id")),
            baseline + ("staged" to listOf(mapOf("id" to "id", "key" to "b"))))) {
            pending = bad
            assertFalse(c.record(c.poll { false }, "id"))
        }
        assertTrue(events.all { it == "busy:true" })
    }

    @Test fun failedPublicationSurvivesRemovalAndIdReuseWhileRunning() {
        val c = consumer()
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "a")))
        writable = false
        sent = false
        assertFalse(c.record(c.poll { false }, "same"))
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "b")))
        sent = true
        c.poll { false }
        assertTrue("commit:a:false:true" in events)
        assertFalse("delivered:b" in events)
    }

    @Test fun fallbackJournalSurvivesRemovalAndRestartWithoutCreditingReplacement() {
        writable = false
        sent = false
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "a")))
        val c = consumer { key -> disk = disk + key; true }
        assertTrue(c.record(c.poll { false }, "same"))
        assertEquals(setOf("a"), disk)
        writable = true
        sent = true
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "b")))
        consumer().poll { false }
        assertTrue("commit:a:false:true" in events)
        assertFalse("delivered:b" in events)
        assertTrue(disk.isEmpty())
    }

    @Test fun removalRetriesFailedJournalEvenIfNativeIsStillUnavailable() {
        writable = false
        sent = false
        pending = batch(staged = listOf(mapOf("id" to "1", "key" to "a")))
        val c = consumer()
        assertFalse(c.record(c.poll { false }, "1"))
        pending = mapOf("ready" to false)
        writable = true
        c.beforeRemoval("1")
        assertEquals(setOf("a"), disk)
        sent = true
        pending = batch()
        consumer().poll { false }
        assertTrue("commit:a:false:false" in events)
    }

    @Test fun staleVerifiedCopyCannotInstallAMarkerOrCreditReusedId() = reAdd("same")
    @Test fun staleVerifiedLinkCannotInstallAMarkerOrCreditReusedId() = reAdd("dl:same")

    private fun reAdd(key: String) {
        val owners = CopyOwners()
        val poll = owners.snapshot()
        val c = consumer()
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "a")))
        val old = checkNotNull(owners.start(poll, key, c.poll { false }))
        var marker = false
        // Provider verified the old bytes. Suspend its callback until removal and re-add.
        owners.retire(key, true) { marker = false }
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "b")))
        val next = c.poll { false }
        assertFalse(owners.commit(old) { marker = c.record(old.snapshot, "same") })
        if (marker) c.record(next, "same", replay = true)
        assertFalse(marker)
        assertTrue(old.deleteTarget)
        assertFalse(events.any { it.startsWith("delivered:") })
        owners.finish(old)
        assertNull(owners.start(poll, key, next))
        val fresh = checkNotNull(owners.start(owners.snapshot(), key, next))
        assertFalse(owners.commit(old) { marker = true })
        assertTrue(owners.commit(fresh) { marker = c.record(fresh.snapshot, "same") })
        assertTrue(marker)
        assertEquals(listOf("delivered:b"), events.filter { it.startsWith("delivered:") })
    }

    @Test fun markerAndRemovalAreOneOrderedDecision() {
        val owners = CopyOwners()
        val copy = checkNotNull(owners.start(owners.snapshot(), "a", null))
        var marker = false
        val entered = java.util.concurrent.CountDownLatch(1)
        val removing = java.util.concurrent.CountDownLatch(1)
        val writer = kotlin.concurrent.thread {
            owners.commit(copy) {
                entered.countDown()
                removing.await()
                marker = true
            }
        }
        entered.await()
        removing.countDown()
        owners.retire("a", false) { marker = false }
        writer.join()
        assertFalse(marker)
        assertFalse(copy.deleteTarget)
        assertFalse(owners.commit(copy) { marker = true })
    }

    @Test fun totalStoreLossNeverCreditsAnUnverifiedReplacementAfterRestart() {
        writable = false
        sent = false
        val c = consumer()
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "old")))
        assertFalse(c.record(c.poll { false }, "same"))
        c.beforeRemoval("same")
        assertTrue(disk.isEmpty())
        writable = true
        sent = true
        events.clear()
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "new")))
        val snapshot = consumer().poll { false }
        assertEquals("new", snapshot?.waiting?.get("same"))
        assertEquals(listOf("busy:true"), events)
    }

    @Test fun missedBeforeEightCountsSilentlyAtEightAndNextLiveReceiptIsEligible() {
        val c = consumer()
        c.poll { false }
        // 07:59. Rust already recorded a completion but cannot return the snapshot.
        pending = batch(listOf(receipt("night"))) + ("ready" to false)
        assertNull(c.poll { false })
        assertFalse(events.any { it.startsWith("ack:") })
        // 08:00. Both keys in the recovered batch could have completed during the gap.
        pending = batch(listOf(receipt("night"), receipt("other")))
        c.poll { false }
        assertTrue("commit:night:false:false" in events)
        assertTrue("commit:other:false:false" in events)
        assertTrue("ack:night, other" in events)
        pending = batch(listOf(receipt("new")))
        c.poll { false }
        assertTrue("commit:new:true:false" in events)
    }

    @Test fun thrownAndMalformedReadsCannotDeferAnOfferEvenAcrossAckFailure() {
        val c = consumer()
        throwsOnRead = true
        assertNull(c.poll { false })
        throwsOnRead = false
        pending = batch(listOf(receipt("a")))
        acknowledged = false
        c.poll { false }
        acknowledged = true
        c.poll { false }
        pending = batch() - "settled"
        assertNull(c.poll { false })
        pending = batch(listOf(receipt("b")))
        c.poll { false }
        assertFalse(events.any { it.startsWith("commit:") && ":true:" in it })
        assertTrue("ack:b" in events)
    }

    @Test fun unboundCopyRemovedDuringOutageNeverBorrowsAReplacementKey() {
        val c = consumer()
        pending = mapOf("ready" to false)
        assertFalse(c.record(c.poll { false }, "same"))
        c.beforeRemoval("same")
        assertTrue(disk.isEmpty())
        // The API returns no detached ID-to-key association. A later owner is unrelated.
        pending = batch(staged = listOf(mapOf("id" to "same", "key" to "replacement")))
        assertEquals("replacement", c.poll { false }?.waiting?.get("same"))
        assertFalse(events.any { it.startsWith("delivered:") || it.startsWith("commit:") || it.startsWith("ack:") })
    }

    @Test fun restartBetweenNativeRemovalAndMarkerClearCannotCreditTheNewOwner() {
        for (marker in listOf("same", "dl:same")) {
            val old = consumer()
            old.markVerified(marker, NewsCompletions.Snapshot(mapOf("same" to "old"), emptySet()), "same")
            // Native removal persisted. Android never reached forgetMarker.
            val restored = consumer()
            assertTrue(restored.ownsMarker(marker, "old"))
            assertFalse(restored.ownsMarker(marker, "new"))
            pending = batch(staged = listOf(mapOf("id" to "same", "key" to "new")))
            restored.beforeRemoval("same", marker)
            assertFalse(events.any { it == "delivered:new" })
            restored.markVerified(marker, restored.poll { false }, "same")
            assertTrue(consumer().ownsMarker(marker, "new"))
            restored.forgetMarker(marker)
            assertFalse(consumer().ownsMarker(marker, "new"))
        }
    }

    @Test fun unboundMarkerNeverAdoptsTheFirstGenerationEvenBeforeRetirement() {
        for (marker in listOf("same", "dl:same")) {
            val current = consumer()
            pending = batch() + ("ready" to false)
            current.markVerified(marker, current.poll { false }, "same")
            current.beforeRemoval("same", marker)
            // Native deletion succeeded. Simulate a caller bypassing the queue and copy locks.
            pending = batch(staged = listOf(mapOf("id" to "same", "key" to "replacement")))
            val next = checkNotNull(current.poll { false })
            assertFalse(current.ownsMarker(marker, next.waiting.getValue("same")))
            current.beforeRemoval("same", marker)
            assertFalse(events.any { it == "delivered:replacement" })
            assertFalse(consumer().ownsMarker(marker, "replacement"))
            current.forgetMarker(marker)
        }
    }

    @Test fun unboundMarkerCannotClaimEvenALikelyOriginalWithoutProof() {
        val current = consumer()
        current.markVerified("same", null, "same")
        assertFalse(current.ownsMarker("same", "original"))
        assertFalse(consumer().ownsMarker("same", "original"))
    }

    @Test fun admissionWaitsForRetirementWithoutTheQueueLock() {
        val owners = CopyOwners()
        val old = owners.snapshot()
        val started = java.util.concurrent.CountDownLatch(1)
        var admitted: Any? = null
        val adder = owners.changeRows {
            assertTrue(Thread.holdsLock(owners))
            // Suspend just after successful native removal.
            val thread = kotlin.concurrent.thread {
                started.countDown()
                admitted = owners.changeRows { owners.snapshot() }
            }
            assertTrue(started.await(5, java.util.concurrent.TimeUnit.SECONDS))
            owners.retire("same", false) {}
            thread
        }
        adder.join(5000)
        assertFalse(adder.isAlive)
        assertNotSame(old, admitted)
        assertSame(owners.snapshot(), admitted)
    }

    @Test fun bothLocalAddsAndSuccessfulRemovalsShareTheCopyMonitor() {
        for ((method, native) in listOf("addLocalTorrent" to "nativeAddTorrent(", "addDownload" to "nativeAddDownload(",
                "deleteTorrent" to "nativeDeleteInstance(", "removeDownload" to "nativeRemoveDownloadInstance(")) {
            val body = hostBody(method)
            if (method == "addLocalTorrent") {
                assertTrue(body.substringAfter("val result = try {").substringAfter("admitting {", "").substringBefore("} catch").contains("copying.startRows(targets) { install() } ?: cleanupBusy()"))
                assertTrue(body.contains("fun install(): Map<String, Any?> = copying.changeRows {"))
                assertEquals(2, body.split("install()").size - 1)
            }
            val block = body.substringAfter("copying.changeRows {", "")
            var depth = 1
            val guarded = block.takeWhile { ch ->
                if (ch == '{') depth++
                if (ch == '}') depth--
                depth > 0
            }
            assertTrue(method, guarded.contains(native))
            if (method.startsWith("add")) continue
            assertTrue(method, guarded.indexOf(native) in 0 until guarded.indexOf("if (isOk("))
            assertTrue(method, guarded.indexOf("if (isOk(") in 0 until guarded.indexOf("copying.retire("))
        }
    }

    @Test fun abortedTransferListConsumesTheMomentBeforeTheFirstReceiptRead() {
        val c = consumer()
        pending = batch(listOf(receipt("night")))
        c.abortPoll()
        assertEquals(listOf("busy:true"), events)
        c.poll { false }
        assertTrue("commit:night:false:false" in events)
        assertTrue("ack:night" in events)
        pending = batch(listOf(receipt("new")))
        c.poll { false }
        assertTrue("commit:new:true:false" in events)
        val failed = hostBody("pollLocked").substringAfter("if (!isOk(res)) {").substringBefore("return")
        assertTrue(failed.contains("abortNewsPoll()"))
        assertTrue(hostBody("pollOnce").substringAfter("catch (t: Throwable)").contains("abortNewsPoll()"))
        assertFalse(hostBody("pollNow").contains("abortNewsPoll()"))
    }

    @Test fun bothCopyPathsCheckDurableOwnershipBeforeReplayingAMarker() {
        for (method in listOf("copyStagedTorrents", "copyStagedDownloads")) {
            val body = hostBody(method)
            val replay = if (method == "copyStagedDownloads") "if (copied == true) recoverLinkPublication(" else "recordTorrentPublication(generations, id, replay = true)"
            assertTrue(method, body.indexOf("currentCopy(") in 0 until body.indexOf(replay))
            assertTrue(method, body.indexOf("if (generations?.known(id) != true)") in 0 until body.indexOf("copying.start(copyPoll,"))
        }
        val proof = hostBody("verifyPublication")
        assertTrue(proof.indexOf("newsCompletions.markVerified(") in 0 until proof.indexOf("return newsCompletions.ownsMarker("))
        assertTrue(hostBody("recordPublication").contains("return newsCompletions.ownsMarker(marker, generation) && newsCompletions.record(sample, id, replay)"))
        for (method in listOf("copyOne", "copyOneDownload")) {
            assertTrue(method, hostBody(method).contains("prepareCopyGeneration("))
        }
        for (method in listOf("copyOne", "copyOneDownload")) {
            val body = hostBody(method)
            assertTrue(method, body.indexOf("verifyPublication(") in 0 until body.indexOf("StorageManager.markCopied("))
        }
        assertTrue(hostBody("currentCopy").contains("newsCompletions.ownsMarker("))
        assertTrue(hostBody("preservePublication").contains("beforeRemoval(id, marker)"))
    }

    private fun hostBody(method: String): String {
        val host = generateSequence(File(System.getProperty("user.dir")).absoluteFile) { it.parentFile }
            .map { File(it, "modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt") }
            .first { it.isFile }.readText()
        if (method == "removeDownload") {
            assertTrue(host.contains("removeDownload(id, deleteFiles, transferInstance, onlyUnfinished = false)"))
        }
        val signature = if (method in setOf("deleteTorrent", "removeDownload")) "private fun $method(" else "fun $method("
        return host.substringAfter(signature, "").substringBefore("\n    }")
    }

    @Test fun busyPollCanReadTransfersAgainWithoutRepeatingPollSideEffects() {
        val poll = hostBody("pollLocked").substringAfter("newsCompletions.poll")
        assertTrue(poll.contains("transferBusy = newsLoad == NewsLoad.BUSY"))
        assertTrue(poll.contains("refreshBusy = ::refreshNewsBusy"))
        assertTrue(poll.contains("newsLoad == NewsLoad.UNKNOWN"))
        val fresh = hostBody("refreshNewsBusy")
        assertTrue(fresh.contains("NewsLoad.read("))
        assertTrue(fresh.contains("nativeListTorrents()"))
        assertFalse(fresh.contains("summarize("))
        for (entry in listOf("onForeground", "announceCompletion", "setFollowed")) {
            assertTrue(entry, hostBody(entry).contains("redrawNow()"))
        }
        assertFalse(hostBody("announceCompletion").contains("pollNow()"))
        assertFalse(hostBody("setFollowed").contains("pollNow()"))
        assertFalse(hostBody("redrawNow").contains("newsUnknown()"))
    }

    @Test fun reminderListRequiresCompleteIdleRows() {
        val idle = mapOf("ok" to true, "streaming" to false, "debrid_jobs" to emptyList<Any>(),
            "downloads" to listOf(mapOf("state" to "finished")), "torrents" to emptyList<Any>())
        assertEquals(NewsLoad.IDLE, NewsLoad.read(idle))
        assertEquals(NewsLoad.BUSY, NewsLoad.read(idle + ("streaming" to true)))
        for ((key, field, value) in listOf(Triple("downloads", "state", "downloading"),
            Triple("torrents", "state", "INITIALIZING"), Triple("debrid_jobs", "phase", "checking"),
            Triple("debrid_jobs", "phase", "choose"), Triple("debrid_jobs", "phase", "removing"))) {
            assertEquals(NewsLoad.BUSY, NewsLoad.read(idle + (key to listOf(mapOf(field to value)))))
            for (bad in listOf(null, "bad", listOf(null), listOf(mapOf(field to "unrecognized")))) {
                assertEquals(NewsLoad.UNKNOWN, NewsLoad.read(idle + (key to bad)))
            }
        }
        assertEquals(NewsLoad.UNKNOWN, NewsLoad.read(idle - "streaming"))
        assertEquals(NewsLoad.UNKNOWN, NewsLoad.read(idle + ("ok" to false)))
    }

    @Test fun liveReceiptsShareOnePostCompletionReadWhenTheListWasBusy() {
        pending = batch(listOf(receipt("fifth"), receipt("sixth")))
        val c = consumer()
        c.poll(transferBusy = true, refreshBusy = { events += "refresh"; false }) { false }
        assertEquals(listOf("refresh", "busy:false", "commit:fifth:true:false",
            "commit:sixth:true:false", "ack:fifth, sixth"), events)
    }

    @Test fun stillBusyFailedOrInterruptedReadConsumesTheMomentOnce() {
        for (mode in listOf("active", "failed", "interrupted")) {
            val c = consumer()
            events.clear()
            pending = batch(listOf(receipt("fifth")))
            var interrupted = false
            var reads = 0
            c.poll(transferBusy = true, refreshBusy = {
                reads++
                if (mode == "failed") error("list unavailable")
                interrupted = mode == "interrupted"
                mode == "active"
            }) { interrupted }
            assertEquals(mode, 1, reads)
            assertTrue(mode, "commit:fifth:true:true" in events)
            assertEquals("ack:fifth", events.last())
            c.poll { false }
            assertTrue("commit:fifth:false:false" in events)
        }
    }

    @Test fun onlyFreshCandidatesCanTriggerASecondTransferRead() {
        val c = consumer()
        var reads = 0
        fun poll(busy: Boolean = true, veto: Boolean = false) {
            c.poll(transferBusy = busy, refreshBusy = { reads++; false }) { veto }
        }
        poll()
        pending = batch(listOf(receipt("restored", false)))
        poll()
        pending = batch(listOf(receipt("native")), busy = true)
        poll()
        pending = batch(listOf(receipt("local")))
        poll(veto = true)
        pending = batch(listOf(receipt("idle")))
        poll(busy = false)
        poll()
        c.abortPoll()
        pending = batch(listOf(receipt("missed")))
        poll()
        assertEquals(0, reads)
        assertTrue("commit:native:true:true" in events)
        assertTrue("commit:local:true:true" in events)
        assertTrue("commit:missed:false:true" in events)
    }

    @Test fun pollAndAdmissionUseTheSameActivityGuard() {
        assertTrue(hostBody("pollOnce").contains("News.polling(c) { pollLocked() }"))
        val wake = hostBody("pollNow")
        assertTrue(wake.indexOf("newsUnknown()") in 0 until wake.indexOf("redrawNow()"))
        val link = hostBody("addDownload")
        assertTrue(link.indexOf("admitting {") in 0 until link.indexOf("nativeAddDownload("))
        val install = hostBody("addLocalTorrent").substringAfter("val result = try {").substringBefore("} catch")
        assertTrue(install.indexOf("admitting {") in 0 until install.indexOf("copying.startRows(targets) { install() }"))
        val resume = hostBody("resumeTorrent").substringAfter("return admitting {", "").substringBefore("}.also")
        assertTrue(resume.indexOf("withTorrentStart(id) {") in 0 until
            resume.indexOf("freedAtStopRefusal(id) ?: clearedFirst(key) { call { NativeCore.nativeResume(id) } }"))
        val download = hostBody("resumeDownload").substringAfter("return admitting {", "").substringBefore("}.also")
        assertTrue(download.contains("withDownloadStart(id) { clearedFirst(key) { call { NativeCore.nativeResumeDownload(id) } } }"))
        val retry = hostBody("retryDownload").substringAfter("val res = admitting {", "").substringBefore("\n        }")
        assertTrue(retry.indexOf("withDownloadStart(id) {") in 0 until retry.indexOf("clearedFirst("))
        assertTrue(retry.indexOf("clearedFirst(") in 0 until retry.indexOf("call { NativeCore.nativeRetryDownload(id, false) }"))
    }

    @Test fun hostReconcilesSettledCopiesAndPreservesProofBeforeRemoval() {
        val poll = hostBody("pollLocked")
        assertTrue(poll.indexOf("copyPoll = copying.snapshot()") in 0 until poll.indexOf("nativeListTorrents()"))
        for (entry in listOf("copyStagedTorrents", "copyStagedDownloads")) {
            assertTrue(hostBody(entry).contains("copying.start(copyPoll,"))
        }
        val free = hostBody("freeStagedAtSeedLimit")
        assertTrue(free.contains("stagedNews?.settled?.contains(id) != true"))
        assertTrue(hostBody("copyStagedDownloads").contains("val generations = stagedNews"))
        assertTrue(hostBody("copyStagedTorrents").contains("id in awaitingPublication"))
        for ((method, remove) in listOf("deleteTorrent" to "nativeDeleteInstance(", "removeDownload" to "nativeRemoveDownloadInstance(")) {
            val body = hostBody(method)
            assertTrue(method, body.indexOf("copying.retire(") in 0 until body.indexOf("StorageManager.clearCopied("))
            assertTrue(method, body.indexOf("preservePublication(") in 0 until body.indexOf(remove))
        }
    }

    @Test fun bothCopyPathsKeepTheirProofUntilPublicationCanBeRecorded() {
        val link = hostBody("copyOneDownload")
        val mark = "StorageManager.markCopied(c, key, folder, tree.toString(), created.toString(), prefix)"
        assertTrue(link.indexOf("copying.commit(work)") in 0 until link.indexOf(mark))
        assertTrue(link.indexOf(mark) in 0 until link.indexOf("recorded = recordPublication(key, id, work.snapshot, replay = false)"))
        val release = link.substringAfter("if (recorded && !work.retired && StorageManager.copiedUri(c, key) == created.toString()) {", "")
        assertTrue(release.trimStart().startsWith("freeStagedLink(c, key, folder, name, copiedRel, tree, created.toString())"))
        val retry = hostBody("recoverLinkPublication")
        val replay = retry.indexOf("if (!recordPublication(key, id, generations, replay = true))")
        assertTrue(retry.indexOf("pending.doc != StorageManager.copiedUri(c, key)) return") in 0 until replay)
        assertTrue(retry.substring(replay).substringBefore("}").contains("return"))
        assertTrue(replay < retry.indexOf("freeStagedLink("))
        val cleanup = hostBody("freeStagedLink")
        assertTrue(cleanup.indexOf("StorageManager.copiedUri(c, key) != doc") in 0 until cleanup.indexOf("StorageManager.freeStagedDownload("))
        assertTrue(cleanup.indexOf("StorageManager.freeStagedDownload(") in 0 until cleanup.indexOf("if (File(folder, name).exists()) return"))
        assertTrue(cleanup.indexOf("if (File(folder, name).exists()) return") in 0 until
            cleanup.indexOf("if (StorageManager.pendingFinal(c, key)?.doc == doc) StorageManager.clearPendingFinal(c, key)"))
        val torrent = hostBody("copyOne")
        assertTrue(torrent.indexOf("copying.commit(work)") in 0 until torrent.indexOf("recordTorrentPublication"))
        assertTrue(hostBody("copyStagedTorrents").contains("recordTorrentPublication(generations, id, replay = true)"))
        val free = hostBody("freeStagedAtSeedLimit")
        assertTrue(free.indexOf("id in awaitingPublication") in 0 until free.indexOf("StorageManager.freeStagedFiles"))
    }
}
