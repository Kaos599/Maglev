package com.maglev.engine.debrid

import org.junit.Assert.*
import org.junit.Test

class DebridAccountsTest {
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
