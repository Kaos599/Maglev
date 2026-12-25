package com.maglev.engine.storage

import android.content.SharedPreferences
import java.lang.reflect.Proxy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CancelledCopyCleanupTest {
    @Test fun deleteUsesTheExactPendingDocumentWhenReadbackFailed() {
        assertEquals(setOf("content://owned"), StorageManager.cancelledCopyTargets(true, "content://owned"))
    }

    @Test fun keepNeverSchedulesDeletion() {
        assertEquals(emptySet<String>(), StorageManager.cancelledCopyTargets(
            false, "content://owned",
        ))
    }

    @Test fun aPriorProcessUriAloneNeverProvesOwnership() {
        assertEquals(emptySet<String>(), StorageManager.cancelledCopyTargets(true, null))
    }

    @Test fun emptyUrisCannotIdentifyAFileToDelete() {
        assertEquals(emptySet<String>(), StorageManager.cancelledCopyTargets(true, ""))
    }

    @Test fun unreadableDirectOrRenamedDocumentKeepsProofUntilTheFirstDelete() {
        assertEquals("owned", SafStorageManager.currentAttemptDocument("owned", removed = false, deletionAttempted = false))
    }

    @Test fun aFailedOrSuccessfulDeleteRevokesProofForDirectAndRenamedDocuments() {
        assertEquals(null, SafStorageManager.currentAttemptDocument("owned", removed = false, deletionAttempted = true))
        assertEquals(null, SafStorageManager.currentAttemptDocument("owned", removed = true, deletionAttempted = true))
    }

    @Test fun cancelledTempIsNotSweptAfterItsUriMayHaveBeenReassigned() {
        val temps = setOf("content://cancelled-temp", "content://other-temp")
        assertEquals(setOf("content://other-temp"), StorageManager.sweepableTemps(temps, setOf("dl:1")) {
            if (it == "content://cancelled-temp") "dl:1" else "dl:2"
        })
    }

    @Test fun legacyTempWithNoOwnerIsRetainedWhileAnyCancellationIsUnresolved() {
        assertEquals(emptySet<String>(), StorageManager.sweepableTemps(setOf("content://old"), setOf("dl:1")) { null })
        assertEquals(setOf("content://old"), StorageManager.sweepableTemps(setOf("content://old"), emptySet()) { null })
    }

    @Test fun aLinkDeleteThatNeverEndsDoesNotKeepTheLeftoversOfOtherCopies() {
        val temps = setOf("content://torrent-temp", "content://cancelled-temp")
        val owners = mapOf("content://torrent-temp" to StorageManager.NO_LINK, "content://cancelled-temp" to "dl:1")
        assertEquals(setOf("content://torrent-temp"), StorageManager.sweepableTemps(temps, setOf("dl:1"), owners::get))
    }

    @Test fun unresolvedDocumentAndIntentAreCommittedTogether() {
        val prefs = Preferences()
        assertTrue(StorageManager.rememberCancelledCopyDelete(prefs.value, "dl:1", "content://owned"))
        assertEquals(setOf("dl:1"), prefs.values["cancelled_copy_deletes"])
        assertEquals(setOf("content://owned"), prefs.values["cancelled_copy_uri:dl:1"])
    }

    @Test fun bothUnresolvedDocumentsSurviveInTheSameCommit() {
        val prefs = Preferences()
        assertTrue(StorageManager.rememberCancelledCopyDelete(prefs.value, "dl:1", "content://temp", "content://direct"))
        assertEquals(1, prefs.commits)
        assertEquals(setOf("content://temp", "content://direct"), prefs.values["cancelled_copy_uri:dl:1"])
    }

    @Test fun failedCommitRestoresThePreviousUnresolvedRecord() {
        val prefs = Preferences(mutableMapOf("cancelled_copy_deletes" to setOf("dl:old")), failFirst = true)
        assertFalse(StorageManager.rememberCancelledCopyDelete(prefs.value, "dl:1", "content://owned"))
        assertEquals(setOf("dl:old"), prefs.values["cancelled_copy_deletes"])
        assertEquals(null, prefs.values["cancelled_copy_uri:dl:1"])
    }

    @Test fun aFailedPendingCommitCannotMasqueradeAsADurableNewDocument() {
        val prefs = Preferences(mutableMapOf(
            "pending_final:dl:1" to "old", "pending_final_folder:dl:1" to "folder",
            "pending_final_doc:dl:1" to "content://old",
        ), failFirst = true)
        assertFalse(StorageManager.commitPendingFinal(prefs.value, "dl:1", "new", "folder", "content://new"))
        assertEquals("content://old", prefs.values["pending_final_doc:dl:1"])
        assertEquals("old", prefs.values["pending_final:dl:1"])
    }

    private class Preferences(val values: MutableMap<String, Any?> = mutableMapOf(), val failFirst: Boolean = false) {
        var commits = 0
        val value = proxy(SharedPreferences::class.java) { method, args ->
            when (method) {
                "getString", "getStringSet" -> values[args[0]] ?: args[1]
                "edit" -> editor()
                else -> error("Unexpected preference operation $method")
            }
        }

        private fun editor(): SharedPreferences.Editor {
            val changes = mutableMapOf<String, Any?>()
            lateinit var editor: SharedPreferences.Editor
            editor = proxy(SharedPreferences.Editor::class.java) { method, args ->
                when (method) {
                    "putString", "putStringSet" -> { changes[args[0] as String] = args[1]; editor }
                    "commit" -> {
                        for ((key, value) in changes) if (value == null) values.remove(key) else values[key] = value
                        commits++
                        !failFirst || commits > 1
                    }
                    else -> error("Unexpected editor operation $method")
                }
            }
            return editor
        }

        private fun <T : Any> proxy(type: Class<T>, invoke: (String, Array<out Any?>) -> Any?): T =
            checkNotNull(type.cast(Proxy.newProxyInstance(type.classLoader, arrayOf(type)) { _, method, args ->
                invoke(method.name, args ?: emptyArray())
            }))
    }
}
