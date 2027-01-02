package com.maglev.engine.debrid

import android.content.SharedPreferences
import com.maglev.engine.KeystoreKey
import com.maglev.engine.debrid.DebridPreferenceDisk.Commit.ACKNOWLEDGED
import com.maglev.engine.debrid.DebridPreferenceDisk.Commit.DIED_AFTER_WRITE
import com.maglev.engine.debrid.DebridPreferenceDisk.Commit.FAILED
import com.maglev.engine.debrid.DebridPreferenceDisk.Commit.WRITTEN_WITHOUT_ACK
import java.io.InputStream
import java.io.OutputStream
import java.security.Key
import java.security.KeyStoreSpi
import java.security.Provider
import java.security.Security
import java.security.cert.Certificate
import java.util.Date
import java.util.Enumeration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit.SECONDS
import javax.crypto.SecretKey
import javax.crypto.spec.SecretKeySpec
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class DebridTokenStoreTest {
    private val service = DebridService.TORBOX
    private val previous = mapOf(
        "key_torbox" to "sealed-B",
        "acct_torbox" to """{"account_id":"B","plan":"paid"}""",
        "bad_torbox" to true,
        "key_offcloud" to "sealed-other",
        "bad_offcloud" to true,
    )
    private val candidate = """{"account_id":"A","plan":"free"}"""
    private val savedCandidate = (previous - "bad_torbox") + mapOf("key_torbox" to "sealed-A", "acct_torbox" to candidate)
    private val beforeReset = previous - setOf("bad_torbox", "bad_offcloud")
    private val afterReset = beforeReset + mapOf("bad_torbox" to true, "bad_offcloud" to true)
    private val proofEntry = "pair_v1_torbox"

    private fun assertPaired(expected: Map<String, Any>, prefs: SharedPreferences) {
        assertEquals(expected, prefs.all - proofEntry)
        val account = JSONObject(expected.getValue("acct_torbox") as String).getString("account_id")
        assertEquals(DebridTokenStore.RestorePair(expected.getValue("key_torbox") as String, account), DebridTokenStore.restorePair(prefs, service))
    }

    @Test fun eachServicePersistsAndRestoresItsOwnProvenAccount() {
        assertEquals(
            listOf("torbox", "alldebrid", "realdebrid", "offcloud", "premiumize", "debridlink"),
            DebridService.values().map { it.wire },
        )
        val disk = DebridPreferenceDisk(emptyMap())
        for (s in DebridService.values()) {
            assertEquals(s, DebridService.fromWire(s.wire))
            assertTrue(DebridTokenStore.saveSealed(disk.open(), s, "sealed-${s.wire}", """{"account_id":"${s.wire}"}"""))
        }
        val restored = disk.open()
        for (s in DebridService.values()) {
            assertEquals(DebridTokenStore.RestorePair("sealed-${s.wire}", s.wire), DebridTokenStore.restorePair(restored, s))
        }
    }

    @Test fun aLegacyKeyAndNonemptyAccountIdNeverAuthorizeRestore() {
        val legacy = beforeReset + ("key_torbox" to "sealed-A")
        val disk = DebridPreferenceDisk(legacy)
        val prefs = disk.open()

        assertNull(DebridTokenStore.restorePair(prefs, service))
        assertEquals(legacy, prefs.all)
        DebridTokenStore.saveAccount(prefs, service, candidate)
        assertTrue(prefs.edit().commit())
        assertNull(DebridTokenStore.restorePair(disk.open(), service))
        assertEquals(legacy + ("acct_torbox" to candidate), disk.open().all)
    }

    @Test fun aKeySavedWithoutAProofWaitsForTheServiceToNameItsAccount() {
        val legacy = beforeReset + ("key_torbox" to "sealed-old")
        val disk = DebridPreferenceDisk(legacy)
        val prefs = disk.open()
        assertEquals("sealed-old", DebridTokenStore.unprovenKey(prefs, service))

        // The saved text says account B. The service says A, and only that is recorded.
        assertTrue(DebridTokenStore.proveKey(prefs, service, "sealed-old", candidate))
        assertPaired(legacy + ("acct_torbox" to candidate), disk.open())
        assertNull(DebridTokenStore.unprovenKey(disk.open(), service))
    }

    @Test fun onlyAKeyWithNoProofAndNoRefusalIsChecked() {
        assertNull(DebridTokenStore.unprovenKey(DebridPreferenceDisk(emptyMap()).open(), service))
        assertNull(DebridTokenStore.unprovenKey(DebridPreferenceDisk(previous).open(), service))

        val prefs = DebridPreferenceDisk(emptyMap()).open()
        assertTrue(DebridTokenStore.saveSealed(prefs, service, "sealed-A", candidate))
        assertNull(DebridTokenStore.unprovenKey(prefs, service))
        // A proof that no longer matches: the entries were written apart, and only a new sign-in settles that.
        assertTrue(prefs.edit().putString("key_torbox", "sealed-B").commit())
        assertNull(DebridTokenStore.restorePair(prefs, service))
        assertNull(DebridTokenStore.unprovenKey(prefs, service))
        assertFalse(DebridTokenStore.proveKey(prefs, service, "sealed-B", candidate))
    }

    @Test fun aLateAnswerAboutAnOldKeyCannotTouchTheKeyThatReplacedIt() {
        val legacy = beforeReset + ("key_torbox" to "sealed-old")
        for (change in listOf("new sign-in", "refused", "disconnected")) {
            val prefs = DebridPreferenceDisk(legacy).open()
            when (change) {
                "new sign-in" -> assertTrue(DebridTokenStore.saveSealed(prefs, service, "sealed-A", candidate))
                "refused" -> DebridTokenStore.refuseUnproven(prefs, service, "sealed-old")
                else -> assertTrue(prefs.edit().remove("key_torbox").remove("acct_torbox").commit())
            }
            val after = prefs.all
            assertFalse(change, DebridTokenStore.proveKey(prefs, service, "sealed-old", """{"account_id":"B"}"""))
            DebridTokenStore.refuseUnproven(prefs, service, "sealed-old")
            assertEquals(change, after, prefs.all)
        }
    }

    @Test fun aRefusedOldKeyIsKeptAndAsksForASignIn() {
        val prefs = DebridPreferenceDisk(beforeReset).open()
        DebridTokenStore.refuseUnproven(prefs, service, "another key")
        assertEquals(beforeReset, prefs.all)
        DebridTokenStore.refuseUnproven(prefs, service, "sealed-B")
        assertTrue(prefs.edit().commit())
        assertEquals(beforeReset + ("bad_torbox" to true), prefs.all)
        assertNull(DebridTokenStore.unprovenKey(prefs, service))
    }

    @Test fun anInterruptedProofLeavesTheOldKeyToCheckAgain() {
        for (rollback in listOf(ACKNOWLEDGED, FAILED)) {
            val disk = DebridPreferenceDisk(beforeReset, listOf(FAILED, rollback))
            val prefs = disk.open()
            assertFalse(DebridTokenStore.proveKey(prefs, service, "sealed-B", candidate))
            assertEquals("sealed-B", DebridTokenStore.unprovenKey(prefs, service))
            assertEquals(beforeReset, disk.open().all)
        }
    }

    @Test fun independentRewritesCannotReuseAnEarlierProof() {
        for ((name, value) in mapOf("key_torbox" to "sealed-B", "acct_torbox" to """{"account_id":"B"}""")) {
            val disk = DebridPreferenceDisk(emptyMap())
            val prefs = disk.open()
            assertTrue(DebridTokenStore.saveSealed(prefs, service, "sealed-A", candidate))
            assertTrue(prefs.contains(proofEntry))

            assertTrue(prefs.edit().putString(name, value).commit())
            assertTrue(disk.open().contains(proofEntry))
            assertNull(DebridTokenStore.restorePair(disk.open(), service))
        }
    }

    @Test fun sameOwnerDisplayRefreshPreservesPairingAndIdentityChangeInvalidatesIt() {
        val disk = DebridPreferenceDisk(emptyMap())
        val prefs = disk.open()
        assertTrue(DebridTokenStore.saveSealed(prefs, service, "sealed-A", candidate))
        val refreshed = """{"account_id":"A","name":"Updated name","plan":"paid"}"""
        DebridTokenStore.saveAccount(prefs, service, refreshed)
        assertTrue(prefs.edit().commit())
        assertPaired(mapOf("key_torbox" to "sealed-A", "acct_torbox" to refreshed), disk.open())

        val changed = """{"account_id":"B","plan":"paid"}"""
        DebridTokenStore.saveAccount(prefs, service, changed)
        assertTrue(prefs.edit().commit())
        assertEquals(mapOf("key_torbox" to "sealed-A", "acct_torbox" to changed), disk.open().all)
        assertNull(DebridTokenStore.restorePair(disk.open(), service))
        DebridTokenStore.saveAccount(prefs, service, refreshed)
        assertTrue(prefs.edit().commit())
        assertNull(DebridTokenStore.restorePair(disk.open(), service))
    }

    @Test fun missingOrMalformedAccountIdCannotCreateProof() {
        val disk = DebridPreferenceDisk(previous)
        val prefs = disk.open()
        for (identity in listOf("""{"name":"Display only"}""", """{"account_id":12}""", """{"account_id":" "}""", "broken")) {
            assertFalse(DebridTokenStore.saveSealed(prefs, service, "sealed-A", identity))
            assertEquals(previous, prefs.all)
        }
        assertEquals(0, disk.commits)
    }

    @Test fun failedReplacementRestoresThePriorProofAlongWithThePriorPair() {
        val disk = DebridPreferenceDisk(emptyMap(), listOf(ACKNOWLEDGED, WRITTEN_WITHOUT_ACK, ACKNOWLEDGED))
        val prefs = disk.open()
        assertTrue(DebridTokenStore.saveSealed(prefs, service, "sealed-B", """{"account_id":"B"}"""))
        val accepted = prefs.all
        val pairB = DebridTokenStore.RestorePair("sealed-B", "B")

        assertFalse(DebridTokenStore.saveSealed(prefs, service, "sealed-A", candidate))
        assertEquals(accepted, prefs.all)
        assertEquals(accepted, disk.open().all)
        assertEquals(pairB, DebridTokenStore.restorePair(disk.open(), service))
    }

    @Test fun failedCommitRestoresThePreviousPairAndBadMark() {
        for (rollback in listOf(ACKNOWLEDGED, FAILED)) {
            val disk = DebridPreferenceDisk(previous, listOf(FAILED, rollback))
            val prefs = disk.open()

            assertFalse(DebridTokenStore.saveSealed(prefs, service, "sealed-A", candidate))
            assertEquals(2, disk.commits)
            assertEquals(previous, prefs.all)
            assertEquals(previous, disk.open().all)
        }
    }

    @Test fun unacknowledgedReplacementKeepsTheLiveAccountAndReopensTheLastPairWritten() {
        for (rollback in listOf(ACKNOWLEDGED, WRITTEN_WITHOUT_ACK, FAILED)) {
            val disk = DebridPreferenceDisk(previous, listOf(WRITTEN_WITHOUT_ACK, rollback))
            val prefs = disk.open()
            val session = AccountSession()
            val installedRevision = session.capture()

            assertFalse(session.replace { DebridTokenStore.saveSealed(prefs, service, "sealed-A", candidate) })
            assertEquals(installedRevision, session.capture())
            assertEquals(2, disk.commits)
            assertEquals(previous, prefs.all)
            if (rollback == FAILED) assertPaired(savedCandidate, disk.open()) else assertEquals(previous, disk.open().all)
        }
    }

    @Test fun processDeathAfterReplacementWriteReopensTheCompleteNewPair() {
        val disk = DebridPreferenceDisk(previous, listOf(DIED_AFTER_WRITE))
        val prefs = disk.open()
        val session = AccountSession()
        val installedRevision = session.capture()

        assertThrows(DebridPreferenceDisk.ProcessDeath::class.java) {
            session.replace { DebridTokenStore.saveSealed(prefs, service, "sealed-A", candidate) }
        }
        assertEquals(installedRevision, session.capture())
        assertEquals(1, disk.commits)
        assertPaired(savedCandidate, disk.open())
    }

    @Test fun failedFirstSaveRestoresMissingEntries() {
        val disk = DebridPreferenceDisk(emptyMap(), listOf(FAILED, ACKNOWLEDGED))
        val prefs = disk.open()

        assertFalse(DebridTokenStore.saveSealed(prefs, service, "sealed-A", candidate))
        assertTrue(prefs.all.isEmpty())
        assertTrue(disk.open().all.isEmpty())
    }

    @Test fun acknowledgedSavePersistsTheWholePairAndClearsTheBadMark() {
        val disk = DebridPreferenceDisk(previous)
        val account = DebridAccounts.accountJson(
            mapOf(
                "account_id" to "A",
                "name" to "New account",
                "plan" to "free",
                "premium_until" to null,
                "limit_used" to 0.25,
                "booster_points" to 0,
                "key" to "credential-A",
                "token" to "other-secret",
                "is_trial" to mapOf("key" to "nested-secret"),
            ),
        )
        val prefs = disk.open()

        assertTrue(DebridTokenStore.saveSealed(prefs, service, "sealed-A", account))
        assertEquals(1, disk.commits)
        val restored = disk.open()
        assertEquals("sealed-A", restored.getString("key_torbox", null))
        assertFalse(restored.contains("bad_torbox"))
        assertEquals("sealed-other", restored.getString("key_offcloud", null))
        assertTrue(restored.getBoolean("bad_offcloud", false))
        assertEquals(DebridTokenStore.RestorePair("sealed-A", "A"), DebridTokenStore.restorePair(restored, service))
        val details = JSONObject(restored.getString("acct_torbox", null)!!)
        assertEquals(setOf("account_id", "name", "plan", "premium_until", "limit_used", "booster_points"), details.keys().asSequence().toSet())
        assertEquals("A", details.getString("account_id"))
        assertEquals("New account", details.getString("name"))
        assertEquals("free", details.getString("plan"))
        assertTrue(details.isNull("premium_until"))
        assertEquals(0.25, details.getDouble("limit_used"), 0.0)
        assertEquals(0, details.getInt("booster_points"))
    }

    @Test fun resetMarksBothServicesEvenWhenEncryptionThenFails() {
        val disk = DebridPreferenceDisk(beforeReset)
        val prefs = disk.open()

        val sealed = DebridTokenStore.sealForSave(prefs, {}) { reset ->
            reset()
            throw java.security.InvalidKeyException("fixture")
        }

        assertNull(sealed)
        assertEquals(afterReset, prefs.all)
        assertEquals(afterReset, disk.open().all)
    }

    @Test fun suspensionPrecedesResetAndFailurePreservesTheAlias() {
        val prefs = DebridPreferenceDisk(beforeReset).open()
        var suspended = false
        assertNull(DebridTokenStore.sealForSave(prefs, {
            assertEquals(beforeReset, prefs.all)
            suspended = true
            throw IllegalStateException("native session unavailable")
        }) { reset ->
            reset()
            throw AssertionError("must not rotate an alias with active sessions")
        })
        assertTrue(suspended)
        assertEquals(beforeReset, prefs.all)
    }

    @Test fun aliasResetInvalidatesEveryProofAndPreservesTheSavedEntries() {
        val disk = DebridPreferenceDisk(emptyMap())
        val prefs = disk.open()
        val other = DebridService.OFFCLOUD
        assertTrue(DebridTokenStore.saveSealed(prefs, service, "sealed-A", candidate))
        assertTrue(DebridTokenStore.saveSealed(prefs, other, "sealed-other", """{"account_id":"Other"}"""))
        val before = prefs.all

        assertNull(DebridTokenStore.sealForSave(prefs, {}) { reset ->
            reset()
            throw java.security.InvalidKeyException("fixture")
        })

        val reopened = disk.open()
        val expected = (before - setOf(proofEntry, "pair_v1_offcloud")) + mapOf("bad_torbox" to true, "bad_offcloud" to true)
        assertEquals(expected, reopened.all)
        assertNull(DebridTokenStore.restorePair(reopened, service))
        assertNull(DebridTokenStore.restorePair(reopened, other))
    }

    @Test fun resetMarksSurviveRejectedPairUntilRetryCommits() {
        val disk = DebridPreferenceDisk(beforeReset, listOf(ACKNOWLEDGED, FAILED, ACKNOWLEDGED, ACKNOWLEDGED))
        val prefs = disk.open()
        val sealed = DebridTokenStore.sealForSave(prefs, {}) { reset ->
            reset()
            "sealed-A"
        }!!

        assertFalse(DebridTokenStore.saveSealed(prefs, service, sealed, candidate))
        assertEquals(afterReset, prefs.all)
        assertEquals(afterReset, disk.open().all)

        val retry = DebridTokenStore.sealForSave(prefs, {}) { "sealed-retry" }!!
        assertTrue(DebridTokenStore.saveSealed(prefs, service, retry, candidate))
        assertPaired(
            (afterReset - "bad_torbox") + mapOf("key_torbox" to "sealed-retry", "acct_torbox" to candidate),
            disk.open(),
        )
    }

    @Test fun failedResetMarkWriteAbortsSealingAndKeepsAllMarksInMemory() {
        val disk = DebridPreferenceDisk(beforeReset, listOf(FAILED, ACKNOWLEDGED, ACKNOWLEDGED))
        val prefs = disk.open()
        var reachedEncryption = false

        val sealed = DebridTokenStore.sealForSave(prefs, {}) { reset ->
            reset()
            reachedEncryption = true
            "sealed-A"
        }

        assertNull(sealed)
        assertFalse(reachedEncryption)
        assertEquals(1, disk.commits)
        assertEquals(afterReset, prefs.all)
        assertEquals(beforeReset, disk.open().all)

        val retry = DebridTokenStore.sealForSave(prefs, {}) { reset ->
            reset()
            "sealed-retry"
        }!!
        assertTrue(DebridTokenStore.saveSealed(prefs, service, retry, candidate))
        assertPaired(
            (afterReset - "bad_torbox") + mapOf("key_torbox" to "sealed-retry", "acct_torbox" to candidate),
            disk.open(),
        )
    }

    @Test fun missingAcknowledgementLeavesTheAliasUntouched() {
        for (result in listOf(FAILED, WRITTEN_WITHOUT_ACK, DIED_AFTER_WRITE)) {
            val disk = DebridPreferenceDisk(beforeReset, listOf(result))
            val prefs = disk.open()
            withFixtureKeystore {
                if (result == DIED_AFTER_WRITE) {
                    assertThrows(DebridPreferenceDisk.ProcessDeath::class.java) { seal(prefs) }
                } else {
                    assertNull(seal(prefs))
                }
                assertEquals(1, disk.commits)
                assertEquals(0, deletes)
                assertEquals(0, replacements)
                assertTrue(present)
                assertEquals(if (result == FAILED) beforeReset else afterReset, disk.open().all)
            }
        }
    }

    @Test fun resetAcknowledgesAllOldCredentialsBeforeDeletingTheAlias() {
        val disk = DebridPreferenceDisk(beforeReset)
        withFixtureKeystore {
            onDelete = { assertEquals(afterReset, disk.open().all) }
            assertEquals("sealed-fixture", seal(disk.open()))
            assertEquals(1, disk.commits)
            assertEquals(1, deletes)
            assertEquals(1, replacements)
        }
    }

    @Test fun secondSaveWaitsForTheAcknowledgedResetAndReusesTheReplacement() {
        val disk = DebridPreferenceDisk(beforeReset)
        val prefs = disk.open()
        withFixtureKeystore {
            val marking = CountDownLatch(1)
            val allowCommit = CountDownLatch(1)
            val secondStarted = CountDownLatch(1)
            val workers = Executors.newFixedThreadPool(2)
            try {
                val first = workers.submit<String?> {
                    seal(prefs) {
                        marking.countDown()
                        assertTrue(allowCommit.await(5, SECONDS))
                    }
                }
                assertTrue(marking.await(5, SECONDS))
                val second = workers.submit<String?> {
                    secondStarted.countDown()
                    seal(prefs)
                }
                assertTrue(secondStarted.await(5, SECONDS))
                assertFalse(second.isDone)
                assertEquals(0, deletes)
                assertEquals(beforeReset, disk.open().all)
                allowCommit.countDown()
                assertEquals("sealed-fixture", first.get(5, SECONDS))
                assertEquals("sealed-fixture", second.get(5, SECONDS))
                assertEquals(1, disk.commits)
                assertEquals(1, deletes)
                assertEquals(1, replacements)
            } finally {
                allowCommit.countDown()
                workers.shutdownNow()
                assertTrue(workers.awaitTermination(5, SECONDS))
            }
        }
    }

    @Test fun legacyResetStillCallsItsCallbackAfterDeletingTheAlias() {
        withFixtureKeystore {
            KeystoreKey.obtainForSave("legacy-fixture", true, ::makeReplacement) {
                assertFalse(present)
                assertEquals(1, deletes)
                assertEquals(0, replacements)
            }
            assertEquals(1, replacements)
        }
    }

    private fun withFixtureKeystore(run: FixtureKeystore.() -> Unit) {
        check(Security.getProviders("KeyStore.AndroidKeyStore").isNullOrEmpty()) { "This test needs a host JVM without Android Keystore" }
        val store = FixtureKeystore()
        val provider = object : Provider("MaglevKeystoreFixture", 1.0, "In-memory fixture for reset ordering") {
            init {
                putService(object : Service(this, "KeyStore", "AndroidKeyStore", FixtureKeystore::class.java.name, null, null) {
                    override fun newInstance(parameter: Any?): Any = store
                })
            }
        }
        check(Security.addProvider(provider) > 0)
        try {
            store.run()
        } finally {
            Security.removeProvider(provider.name)
        }
    }

    private class FixtureKeystore : KeyStoreSpi() {
        var present = true
            private set
        var deletes = 0
            private set
        var replacements = 0
            private set
        var onDelete: () -> Unit = {}
        private var key: SecretKey? = null

        fun seal(prefs: SharedPreferences, beforeMark: () -> Unit = {}): String? =
            DebridTokenStore.sealForSave(prefs, {}) { mark ->
                DebridTokenStore.keyForSave(prefs, ::makeReplacement) {
                    beforeMark()
                    mark()
                }
                "sealed-fixture"
            }

        fun makeReplacement(): SecretKey {
            replacements++
            present = true
            return SecretKeySpec(byteArrayOf(1), "fixture").also { key = it }
        }

        override fun engineLoad(stream: InputStream?, password: CharArray?) = Unit
        override fun engineContainsAlias(alias: String?) = present
        override fun engineGetKey(alias: String?, password: CharArray?) = key
        override fun engineDeleteEntry(alias: String?) {
            deletes++
            present = false
            key = null
            onDelete()
        }

        override fun engineGetCertificateChain(alias: String?): Array<Certificate> = unused()
        override fun engineGetCertificate(alias: String?): Certificate = unused()
        override fun engineGetCreationDate(alias: String?): Date = unused()
        override fun engineSetKeyEntry(alias: String?, key: Key?, password: CharArray?, chain: Array<out Certificate>?) = unused()
        override fun engineSetKeyEntry(alias: String?, key: ByteArray?, chain: Array<out Certificate>?) = unused()
        override fun engineSetCertificateEntry(alias: String?, cert: Certificate?) = unused()
        override fun engineAliases(): Enumeration<String> = unused()
        override fun engineSize(): Int = unused()
        override fun engineIsKeyEntry(alias: String?): Boolean = unused()
        override fun engineIsCertificateEntry(alias: String?): Boolean = unused()
        override fun engineGetCertificateAlias(cert: Certificate?): String = unused()
        override fun engineStore(stream: OutputStream?, password: CharArray?) = unused()

        private fun unused(): Nothing = error("Unexpected Keystore operation")
    }
}

/** Changes reach memory first. Reopening sees the last complete disk write even when its acknowledgement was lost. */
internal class DebridPreferenceDisk(initial: Map<String, Any>, results: List<Commit> = emptyList()) {
    enum class Commit { ACKNOWLEDGED, FAILED, WRITTEN_WITHOUT_ACK, DIED_AFTER_WRITE }

    class ProcessDeath : Error()

    private var stored = initial.toMap()
    private val commitResults = ArrayDeque(results)
    var commits = 0
        private set

    fun open(): SharedPreferences = object : SharedPreferences {
        private val memory = stored.toMutableMap()

        override fun getAll() = memory.toMap()
        override fun getString(key: String, fallback: String?) = memory[key] as? String ?: fallback
        override fun getBoolean(key: String, fallback: Boolean) = memory[key] as? Boolean ?: fallback
        override fun contains(key: String) = key in memory
        override fun getFloat(key: String, fallback: Float): Float = unused()
        override fun getInt(key: String, fallback: Int): Int = unused()
        override fun getLong(key: String, fallback: Long): Long = unused()
        override fun getStringSet(key: String, fallback: MutableSet<String>?): MutableSet<String>? = unused()
        override fun registerOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener) = unused()
        override fun unregisterOnSharedPreferenceChangeListener(listener: SharedPreferences.OnSharedPreferenceChangeListener) = unused()

        override fun edit(): SharedPreferences.Editor = object : SharedPreferences.Editor {
            private val updates = mutableMapOf<String, Any?>()

            override fun putString(key: String, value: String?) = apply { updates[key] = value }
            override fun putBoolean(key: String, value: Boolean) = apply { updates[key] = value }
            override fun remove(key: String) = apply { updates[key] = null }
            override fun putFloat(key: String, value: Float): SharedPreferences.Editor = unused()
            override fun putInt(key: String, value: Int): SharedPreferences.Editor = unused()
            override fun putLong(key: String, value: Long): SharedPreferences.Editor = unused()
            override fun putStringSet(key: String, value: MutableSet<String>?): SharedPreferences.Editor = unused()
            override fun clear(): SharedPreferences.Editor = unused()

            override fun apply() {
                for ((key, value) in updates) {
                    if (value == null) memory.remove(key) else memory[key] = value
                }
            }

            override fun commit(): Boolean {
                apply()
                commits++
                val result = commitResults.removeFirstOrNull() ?: Commit.ACKNOWLEDGED
                if (result != Commit.FAILED) stored = memory.toMap()
                if (result == Commit.DIED_AFTER_WRITE) throw ProcessDeath()
                return result == Commit.ACKNOWLEDGED
            }
        }
    }

    private fun unused(): Nothing = error("Unexpected preference operation")
}
