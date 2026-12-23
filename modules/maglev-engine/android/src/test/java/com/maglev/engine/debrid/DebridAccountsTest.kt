package com.maglev.engine.debrid

import org.junit.Assert.*
import org.junit.Test

class DebridAccountsTest {
    @Test fun handoverCannotUseAKeyAndAccountReadBeforeReplacement() {
        val session = AccountSession()
        var saved = "key-B" to "account-B"
        val handed = mutableListOf<Pair<String, String>>()
        session.handover({ true }, {
            val old = saved
            session.replace { saved = "key-A" to "account-A"; true }
            old
        }) { handed.add(it) }
        session.handover({ true }, { saved }) { handed.add(it) }
        assertEquals(listOf("key-A" to "account-A"), handed)
    }

    @Test fun startupCannotInstallOrMarkAnObsoleteKey() {
        for (action in listOf("replace", "forget", "refuse", "unchanged")) {
            for (result in listOf("key", "dead", "later")) {
                val session = AccountSession()
                var usable = true
                val delivered = mutableListOf<String>()
                session.handover({ usable }, {
                    when (action) {
                        "replace" -> session.replace { true }
                        "forget" -> session.forget(session.cancelAttempts()) {}
                        "refuse" -> usable = false
                    }
                    result
                }) { delivered.add(it) }
                assertEquals(if (action == "unchanged") listOf(result) else emptyList(), delivered)
            }
        }
    }

    @Test fun deferredKeyValidationCannotSaveOrReportRefusalAfterReplacement() {
        for (result in listOf("approved", "refused")) {
            val session = AccountSession()
            val first = session.beginAttempt()
            val published = mutableListOf<String>()
            val reply = session.validate(first, {
                val second = session.beginAttempt()
                session.validate(second, { "B" }) { name -> session.replace { published.add(name) } }
                result
            }) { published.add(it) }
            assertNull(reply)
            assertEquals(listOf("B"), published)
        }
    }

    @Test fun latestSubmissionWinsEvenWhenWorkersAndRepliesRunBackwards() {
        val session = AccountSession()
        val first = session.beginAttempt()
        val second = session.beginAttempt()
        val saved = mutableListOf<String>()
        assertTrue(session.finish(second) { session.replace { saved.add("B") } }!!)
        assertNull(session.validate(first, { error("stale worker ran") }) { true })
        assertEquals(listOf("B"), saved)
    }

    @Test fun refusalAndDismissalNeverReviveAnOlderValidation() {
        val session = AccountSession()
        val first = session.beginAttempt()
        val second = session.beginAttempt()
        assertEquals("refused", session.finish(second) { "refused" })
        assertNull(session.finish(first) { "late success" })
        val pending = session.beginAttempt()
        session.cancelAttempts()
        assertNull(session.finish(pending) { "late refusal" })
        assertEquals(0L, session.capture())
    }

    @Test fun disconnectInvalidatesImmediatelyButCannotClearALaterConnection() {
        val session = AccountSession()
        val first = session.beginAttempt()
        val revision = session.cancelAttempts()
        assertNull(session.finish(first) { "stale" })
        val next = session.beginAttempt()
        assertTrue(session.finish(next) { session.replace { true } }!!)
        assertFalse(session.forget(revision) { fail("forgot new connection") })
        val another = session.beginAttempt()
        assertTrue(session.forget(session.cancelAttempts()) {})
        assertNull(session.finish(another) { "late" })
    }

    @Test fun stalePollCannotMarkReplacementBadOrOverwriteItsPlan() {
        val session = AccountSession()
        val old = session.capture()
        var bad = false
        var plan = "paid"
        session.replace { true }
        assertNull(session.publish(old, "free") { bad = true; plan = it })
        assertFalse(bad)
        assertEquals("paid", plan)
        session.publish(session.capture(), "free") { bad = true; plan = it }
        assertTrue(bad)
        assertEquals("free", plan)
    }

    @Test fun queuedDevicePollCannotAdoptCancellation() {
        val session = AccountSession()
        val first = session.beginAttempt("A")
        session.deviceCommand(first, { true }) { it }
        val poll = session.capturePoll("A")!!
        val worker = { session.poll(poll, { fail("stale JNI poll"); "approved" }) { it } }
        val cancel = session.cancelSignIn("A")!!
        assertNull(worker())
        assertNull(session.capturePoll("A"))
        val second = session.beginAttempt("B")
        session.deviceCommand(second, { true }) { it }
        assertNull(session.deviceCommand(cancel, { fail("late cancel") }))
        assertNull(session.deviceCommand(first, { fail("late start") }))
        assertNull(worker())
        assertEquals("new", session.poll(session.capturePoll("B")!!, { "new" }) { it })
    }

    @Test fun deviceApprovalRequiresBothTheAttemptAndSavedRevision() {
        for (action in listOf("cancel", "replace", "disconnect", "paste")) {
            val session = AccountSession()
            val revision = session.cancelAttempts()
            session.deviceCommand(session.beginAttempt("A"), { true }) { it }
            val poll = session.capturePoll("A")!!
            assertNull(session.poll(poll, {
                when (action) {
                    "cancel" -> session.cancelAttempts()
                    "replace" -> session.replace { true }
                    "disconnect" -> session.forget(revision) {}
                    "paste" -> session.beginAttempt()
                }
                "old"
            }) { fail("stale approval after $action") })
        }
    }

    @Test fun replacementWaitsForTheNativePollButInvalidatesItsReplyImmediately() {
        val session = AccountSession()
        session.deviceCommand(session.beginAttempt("A"), { true }) { it }
        val poll = session.capturePoll("A")!!
        val entered = java.util.concurrent.CountDownLatch(1)
        val release = java.util.concurrent.CountDownLatch(1)
        val order = java.util.Collections.synchronizedList(mutableListOf<String>())
        val pool = java.util.concurrent.Executors.newFixedThreadPool(2)
        try {
            val old = pool.submit<String?> {
                session.poll(poll, {
                    entered.countDown()
                    assertTrue(release.await(3, java.util.concurrent.TimeUnit.SECONDS))
                    order.add("old")
                    "old"
                }) { it }
            }
            assertTrue(entered.await(3, java.util.concurrent.TimeUnit.SECONDS))
            val next = session.beginAttempt("B")
            val fresh = pool.submit<String?> {
                session.deviceCommand(next, { order.add("new"); "new" }) { true }
            }
            release.countDown()
            assertNull(old.get(3, java.util.concurrent.TimeUnit.SECONDS))
            assertEquals("new", fresh.get(3, java.util.concurrent.TimeUnit.SECONDS))
            assertEquals(listOf("old", "new"), order)
        } finally {
            release.countDown()
            pool.shutdownNow()
        }
    }

    @Test fun anotherServiceCannotInvalidateTheCurrentDevicePoll() {
        val first = AccountSession()
        val other = AccountSession()
        assertEquals("started", first.deviceCommand(first.beginAttempt("A"), { "started" }) { true })
        assertEquals("started", other.deviceCommand(other.beginAttempt("other"), { "started" }) { true })
        other.cancelAttempts()
        assertNull(other.capturePoll("other"))
        val saved = mutableListOf<String>()
        first.poll(first.capturePoll("A")!!, { "current" }) { key -> first.replace { saved.add(key) } }
        assertEquals(listOf("current"), saved)
    }

    @Test fun oldCallbacksCannotCaptureOrCancelAReplacementSignIn() {
        val session = AccountSession()
        session.deviceCommand(session.beginAttempt("A"), { true }) { it }
        session.deviceCommand(session.beginAttempt("B"), { true }) { it }
        assertNull(session.capturePoll("A"))
        assertNull(session.cancelSignIn("A"))
        val saved = mutableListOf<String>()
        session.poll(session.capturePoll("B")!!, { "B" }) { key -> session.replace { saved.add(key) } }
        assertEquals(listOf("B"), saved)
        assertNull(session.capturePoll("B"))
    }

    @Test fun theOriginatingCancellationAlsoRetiresAPastedKey() {
        val session = AccountSession()
        val paste = session.beginAttempt("paste")
        assertNull(session.cancelSignIn("old-device"))
        assertEquals("current", session.finish(paste) { "current" })
        assertNotNull(session.cancelSignIn("paste"))
        assertNull(session.finish(paste) { fail("canceled paste was committed") })
    }

    @Test fun lateSuccessAndRefusalCannotChangeReplacement() {
        for (reply in listOf("old account", "bad key")) {
            val session = AccountSession()
            var cached = "A"
            val accepted = session.refresh({
                session.replace { cached = "B"; true }
                reply
            }) { cached = it }
            assertNull(accepted)
            assertEquals("B", cached)
        }
    }

    @Test fun disconnectThenReconnectInvalidatesEvenTheSameKey() {
        val session = AccountSession()
        val accepted = session.refresh({
            session.replace { true }
            session.replace { true }
            "old"
        }) { fail("stale answer published") }
        assertNull(accepted)
    }

    @Test fun failedSaveLeavesCurrentRefreshValid() {
        val session = AccountSession()
        var cached = "old"
        val accepted = session.refresh({
            assertFalse(session.replace { false })
            "current"
        }) { cached = it }
        assertEquals("current", accepted)
        assertEquals("current", cached)
    }
}
