package com.maglev.engine.debrid

import com.maglev.engine.debrid.DebridTokenStore.Read
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** A key saved by a version that recorded no account beside it: one check with the service decides whose it is. */
class SavedKeyCheckTest {
    private val service = DebridService.TORBOX
    private val legacy = mapOf<String, Any>(
        "key_torbox" to "sealed-old",
        "acct_torbox" to """{"account_id":"cached","plan":"paid"}""",
    )
    private val approved = mapOf<String, Any?>("ok" to true, "account_id" to "A", "plan" to "paid")

    private class Rig(val service: DebridService, saved: Map<String, Any>, var opens: Read = Read.Key("plain-old")) {
        val disk = DebridPreferenceDisk(saved)
        val prefs = disk.open()
        val session = AccountSession()
        val asked = mutableListOf<String>()
        val installed = mutableListOf<Pair<String, String>>()
        val answers = mutableListOf<String?>()

        fun check(answer: () -> Map<String, Any?>): Boolean = SavedKeyCheck.check(
            session,
            read = { DebridTokenStore.unprovenKey(prefs, service)?.let { DebridTokenStore.UnprovenRead(it, opens) } },
            ask = { key -> asked += key; answer() },
            commit = { sealed, key, account ->
                if (DebridTokenStore.proveKey(prefs, service, sealed, DebridAccounts.accountJson(account))) {
                    installed += key to account["account_id"] as String
                }
            },
            refuse = { DebridTokenStore.refuseUnproven(prefs, service, it) },
            answered = { answers += it },
        )

        fun owner() = DebridTokenStore.restorePair(prefs, service)?.accountId
        fun waits() = DebridTokenStore.unprovenKey(prefs, service) != null
        fun refused() = prefs.getBoolean("bad_torbox", false)
    }

    private fun failure(code: String) = mapOf<String, Any?>("ok" to false, "code" to code)

    @Test fun theServicesAnswerDecidesTheAccountNotTheSavedText() {
        val r = Rig(service, legacy)
        r.check { approved }
        assertEquals(listOf("plain-old"), r.asked)
        assertEquals("A", r.owner())
        assertEquals(listOf("plain-old" to "A"), r.installed)
        // Nothing is left to ask about.
        assertTrue(r.check { error("asked twice") })
    }

    @Test fun aServiceThatCannotAnswerKeepsTheKeyWaiting() {
        val codes = listOf("NETWORK", "DEBRID_UNAVAILABLE", "DEBRID_CONFIRM", "DEBRID_NETWORK_REFUSED", "DEBRID_UNKNOWN", "INTERNAL", "ENGINE_UNAVAILABLE")
        val replies = codes.map(::failure) + listOf(mapOf<String, Any?>("ok" to true, "account_id" to " "), mapOf<String, Any?>("ok" to true))
        for (reply in replies) {
            val r = Rig(service, legacy)
            assertFalse(r.check { reply })
            assertTrue("$reply", r.waits())
            assertFalse("$reply", r.refused())
            assertEquals(legacy, r.prefs.all)
            r.check { approved }
            assertEquals("A", r.owner())
        }
    }

    @Test fun anAnswerTheUserCanActOnIsToldApartFromBeingOffline() {
        for (code in listOf("DEBRID_CONFIRM", "DEBRID_NETWORK_REFUSED", "DEBRID_PLAN", "DEBRID_UNKNOWN")) {
            val r = Rig(service, legacy)
            r.check { failure(code) }
            assertEquals(listOf<String?>(code), r.answers)
            assertTrue("the key stays: $code", r.waits())
            // Offline the next time: the old answer is no longer the reason the check waits.
            r.check { failure("DEBRID_UNAVAILABLE") }
            assertEquals(listOf(code, null), r.answers)
        }
        for (code in listOf("DEBRID_UNAVAILABLE", "NETWORK", "INTERNAL", "ENGINE_UNAVAILABLE")) {
            val r = Rig(service, legacy)
            r.check { failure(code) }
            assertEquals(code, listOf<String?>(null), r.answers)
        }
        // The service said yes but named no account, so nothing can be saved.
        val r = Rig(service, legacy)
        r.check { mapOf("ok" to true, "account_id" to " ") }
        assertEquals(listOf<String?>("DEBRID_UNKNOWN"), r.answers)
    }

    @Test fun anAnswerThatCameTooLateIsNotShown() {
        val r = Rig(service, legacy)
        r.check {
            r.session.replace { DebridTokenStore.saveSealed(r.prefs, service, "sealed-new", """{"account_id":"B"}""") }
            failure("DEBRID_CONFIRM")
        }
        assertTrue(r.answers.isEmpty())
    }

    @Test fun aServiceThatAnsweredIsNotAskedAgainEveryFewSeconds() {
        val p = CheckPacer()
        // Each new try may send the user another email, so Maglev leaves time to act on the first one.
        p.run({ 0 }, answered = { true }) { false }
        assertFalse(p.due(CheckPacer.LONGEST_WAIT_MS - 1))
        assertTrue("opening the app or a tap does not wait", p.due(1, skipWait = true))
        p.run({ 0 }) { true }
        assertTrue(p.due(0))
    }

    // The background work starts a new process every 15 minutes. Asking in each one would send the user an email each time.
    @Test fun anAnswerIsRememberedAcrossARestart() {
        val disk = DebridPreferenceDisk(legacy)
        val hour = 60 * 60_000L
        disk.open().let { DebridTokenStore.saveCheck(it, service, "DEBRID_CONFIRM", 10 * hour); it.edit().commit() }
        val p = disk.open()
        assertEquals(DebridTokenStore.LastCheck("DEBRID_CONFIRM", 10 * hour), DebridTokenStore.lastCheck(p, service, 11 * hour))
        assertEquals(5 * hour, SavedKeyCheck.waitLeft("DEBRID_CONFIRM", 10 * hour, 11 * hour))
        assertEquals(0L, SavedKeyCheck.waitLeft("DEBRID_CONFIRM", 10 * hour, 17 * hour))
        // Nothing is emailed for these, so they are asked again as often as before.
        assertEquals(CheckPacer.LONGEST_WAIT_MS, SavedKeyCheck.waitLeft("DEBRID_UNKNOWN", hour, hour))
        assertEquals(0L, SavedKeyCheck.waitLeft("DEBRID_UNKNOWN", hour, 2 * hour))

        val pacer = CheckPacer()
        pacer.resume(1_000, 5 * hour)
        assertFalse(pacer.due(1_000 + 5 * hour - 1))
        assertTrue("opening the app does not wait", pacer.due(1_001, skipWait = true))
    }

    // A check only the user can end would go on every 5 minutes for as long as Maglev is installed.
    @Test fun everyAnswerThatSettlesNothingDoublesTheWaitUpToSixHours() {
        val minute = 60_000L
        val waits = (1..10).map { SavedKeyCheck.waitLeft("DEBRID_UNKNOWN", 0, 0, it) / minute }
        assertEquals(listOf(5L, 10L, 20L, 40L, 80L, 160L, 320L, 360L, 360L, 360L), waits)
        assertEquals(360 * minute, SavedKeyCheck.waitLeft("DEBRID_CONFIRM", 0, 0, 1))
        // The background work starts a new process every 15 minutes: the wait must not start again at 5 there.
        val disk = DebridPreferenceDisk(legacy)
        disk.open().let { DebridTokenStore.saveCheck(it, service, "DEBRID_UNKNOWN", 100, 4); it.edit().commit() }
        assertEquals(DebridTokenStore.LastCheck("DEBRID_UNKNOWN", 100, 4), DebridTokenStore.lastCheck(disk.open(), service, 200))
        // Set back, the clock moves the time and not the count.
        assertEquals(DebridTokenStore.LastCheck("DEBRID_UNKNOWN", 50, 4), DebridTokenStore.lastCheck(disk.open(), service, 50))
    }

    @Test fun aRememberedAnswerBelongsToThatKeyOnly() {
        fun saved() = DebridPreferenceDisk(legacy).open().also { DebridTokenStore.saveCheck(it, service, "DEBRID_CONFIRM", 100) }
        assertEquals("DEBRID_CONFIRM", DebridTokenStore.lastCheck(saved(), service, 200)?.code)
        // The service could not be reached the next time: the old answer is no longer why it waits.
        assertEquals(null, saved().also { DebridTokenStore.saveCheck(it, service, null, 150) }.let { DebridTokenStore.lastCheck(it, service, 200) })
        // A new sign-in, a proven key, a refused key and another key all end it.
        for (end in listOf<(android.content.SharedPreferences) -> Unit>(
            { DebridTokenStore.saveSealed(it, service, "sealed-new", """{"account_id":"B"}""") },
            { DebridTokenStore.proveKey(it, service, "sealed-old", """{"account_id":"A"}""") },
            { DebridTokenStore.refuseUnproven(it, service, "sealed-old") },
            { it.edit().putString("key_torbox", "sealed-other").commit() },
        )) assertEquals(null, saved().also(end).let { DebridTokenStore.lastCheck(it, service, 200) })
        // The clock was set back since: the wait starts again from now and can't last until the old date.
        val p = saved()
        assertEquals(50L, DebridTokenStore.lastCheck(p, service, 50)?.at)
        assertEquals(50L, DebridTokenStore.lastCheck(p, service, 90)?.at)
    }

    // The service can name another account for a saved key than the one beside it. The saved proof is dropped, and the
    // same check settles whose key it is.
    @Test fun aRefreshThatNamesAnotherAccountLeavesAKeyToCheck() {
        val r = Rig(service, emptyMap())
        assertTrue(DebridTokenStore.saveSealed(r.prefs, service, "sealed-old", """{"account_id":"A"}"""))
        DebridTokenStore.saveAccount(r.prefs, service, """{"account_id":"B"}""")
        assertTrue(r.waits())
        r.check { approved + ("account_id" to "B") }
        assertEquals("B", r.owner())
        assertEquals(listOf("plain-old" to "B"), r.installed)
    }

    @Test fun onlyTheServicesRefusalAsksForASignIn() {
        for (code in listOf("DEBRID_SIGN_IN", "DEBRID_ACCOUNT_CLOSED")) {
            val r = Rig(service, legacy)
            r.check { failure(code) }
            assertTrue(code, r.refused())
            assertFalse(code, r.waits())
            assertEquals("the key is kept", "sealed-old", r.prefs.getString("key_torbox", null))
        }
    }

    @Test fun aKeystoreThatIsNotReadyIsNotARefusal() {
        val r = Rig(service, legacy, opens = Read.Later)
        r.check { error("no key to ask with") }
        assertTrue(r.waits())
        r.opens = Read.Dead
        r.check { error("no key to ask with") }
        assertTrue(r.refused())
    }

    @Test fun whateverTheUserDidDuringTheCheckWins() {
        for (reply in listOf(approved, failure("DEBRID_SIGN_IN"))) {
            for (action in listOf("sign in", "disconnect")) {
                val r = Rig(service, legacy)
                r.check {
                    if (action == "sign in") {
                        r.session.replace { DebridTokenStore.saveSealed(r.prefs, service, "sealed-new", """{"account_id":"B"}""") }
                    } else {
                        r.session.forget(r.session.cancelAttempts()) {
                            assertTrue(r.prefs.edit().remove("key_torbox").remove("acct_torbox").commit())
                        }
                    }
                    reply
                }
                assertTrue("$action, $reply", r.installed.isEmpty())
                assertFalse("$action, $reply", r.refused())
                assertEquals(if (action == "sign in") "B" else null, r.owner())
            }
        }
    }

    @Test fun aSignInOrDisconnectStartedBeforeTheAnswerStillFinishes() {
        val r = Rig(service, legacy)
        val attempt = r.session.beginAttempt()
        r.check { approved }
        assertTrue(r.session.finish(attempt) {
            r.session.replace { DebridTokenStore.saveSealed(r.prefs, service, "sealed-new", """{"account_id":"B"}""") }
        }!!)
        assertEquals("B", r.owner())

        val d = Rig(service, legacy)
        val revision = d.session.cancelAttempts()
        d.check { approved }
        assertTrue(d.session.forget(revision) { assertTrue(d.prefs.edit().remove("key_torbox").commit()) })
    }

    @Test fun failedChecksWaitLongerEachTimeAndNeverOverlap() {
        val p = CheckPacer()
        assertTrue(p.due(0))
        assertFalse("one check at a time", p.due(0, skipWait = true))
        assertFalse(p.run({ 0 }) { false })
        assertFalse(p.due(CheckPacer.FIRST_WAIT_MS - 1))
        assertTrue("opening the app does not wait", p.due(1, skipWait = true))
        p.run({ 0 }) { false }
        assertFalse(p.due(CheckPacer.FIRST_WAIT_MS))
        assertTrue(p.due(2 * CheckPacer.FIRST_WAIT_MS))
        repeat(10) { p.run({ 0 }) { false } }
        assertFalse(p.due(CheckPacer.LONGEST_WAIT_MS - 1))
        assertTrue(p.due(CheckPacer.LONGEST_WAIT_MS))
        assertTrue(p.run({ 0 }) { true })
        assertTrue(p.due(0))
    }

    @Test fun anUnexpectedFailureDoesNotStopLaterChecks() {
        val p = CheckPacer()
        assertTrue(p.due(0))
        try {
            p.run({ 0 }) { error("boom") }
        } catch (_: IllegalStateException) {
        }
        assertTrue(p.due(CheckPacer.FIRST_WAIT_MS))
    }
}
