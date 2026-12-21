package com.maglev.engine.ui.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The update model against utils/update/machine.ts and utils/update/check.ts: the shape of one
 * find, the state a published map reads as, and the codes that drop it.
 */
class UpdateStateTest {
    private val hash = "0123456789abcdef".repeat(4)

    private fun info(over: Map<String, Any?> = emptyMap()): Map<String, Any?> =
        mapOf(
            "version" to "1.2",
            "tag" to "v1.2",
            "notes" to "What changed",
            "pageUrl" to "https://github.com/Kaos599/Maglev/releases/tag/v1.2",
            "apkUrl" to "https://github.com/Kaos599/Maglev/releases/download/v1.2/Maglev-v1.2-arm64-v8a.apk",
            "sha256" to hash,
            "size" to 1234,
        ) + over

    @Test
    fun `a full info parses`() {
        val parsed = updateInfoFrom(info() + mapOf("versionCode" to 12004, "minSdk" to 24, "mode" to "signed"))!!
        assertEquals("1.2", parsed.version)
        assertEquals("v1.2", parsed.tag)
        assertEquals("What changed", parsed.notes)
        assertEquals(1234L, parsed.size)
        assertEquals(12004L, parsed.versionCode)
        assertEquals(24, parsed.minSdk)
        assertTrue(parsed.signed)
    }

    @Test
    fun `an info without its urls or hash is null`() {
        for (key in listOf("version", "tag", "pageUrl", "apkUrl", "sha256")) {
            assertNull("missing $key", updateInfoFrom(info() - key))
        }
        assertNull(updateInfoFrom(info() + mapOf("sha256" to "not-a-hash")))
        assertNull(updateInfoFrom(null))
    }

    @Test
    fun `an upper-case hash is lowercased`() {
        assertEquals(hash, updateInfoFrom(info() + mapOf("sha256" to hash.uppercase()))!!.sha256)
    }

    @Test
    fun `only signed mode is signed`() {
        assertTrue(updateInfoFrom(info() + mapOf("mode" to "signed"))!!.signed)
        assertFalse(updateInfoFrom(info() + mapOf("mode" to "backup"))!!.signed)
        assertFalse(updateInfoFrom(info() + mapOf("mode" to "manual"))!!.signed)
        assertFalse(updateInfoFrom(info())!!.signed)
        // An unknown mode is dropped, as normalizeInfo drops it.
        assertNull(updateInfoFrom(info() + mapOf("mode" to "other"))!!.mode)
    }

    @Test
    fun `every state kind reads from its map`() {
        val i = info()
        val cases =
            mapOf(
                "checking" to UpdateState.Checking,
                "upToDate" to UpdateState.UpToDate,
                "checkFailed" to UpdateState.CheckFailed,
                "available" to UpdateState.Available(updateInfoFrom(i)!!),
                "waiting" to UpdateState.Waiting(updateInfoFrom(i)!!),
                "waitingForWifi" to UpdateState.WaitingForWifi(updateInfoFrom(i)!!),
                "downloading" to UpdateState.Downloading(updateInfoFrom(i)!!, 10, 100),
                "ready" to UpdateState.Ready(updateInfoFrom(i)!!, "/tmp/update.apk"),
                "readyAsk" to UpdateState.ReadyAsk(updateInfoFrom(i)!!, "/tmp/update.apk"),
                "installing" to UpdateState.Installing(updateInfoFrom(i)!!, "/tmp/update.apk", silent = true, retried = true),
                "needsPermission" to UpdateState.NeedsPermission(updateInfoFrom(i)!!, "/tmp/update.apk", retried = true),
                "needsUser" to UpdateState.NeedsUser(updateInfoFrom(i)!!, "/tmp/update.apk"),
                "done" to UpdateState.Done(updateInfoFrom(i)!!),
                "installFailed" to UpdateState.InstallFailed(updateInfoFrom(i)!!, "/tmp/update.apk", "INSTALL_FAILED", "different signer"),
                "skipped" to UpdateState.Skipped("1.2"),
                "managed" to UpdateState.Managed("play"),
                "foreignBuild" to UpdateState.ForeignBuild,
                "idle" to UpdateState.Idle,
            )
        for ((kind, want) in cases) {
            val raw =
                mapOf(
                    "kind" to kind, "info" to i, "path" to "/tmp/update.apk", "bytes" to 10, "total" to 100,
                    "version" to "1.2", "by" to "play", "silent" to true, "retried" to true,
                    "code" to "INSTALL_FAILED", "reason" to "different signer",
                )
            assertEquals(kind, want, updateStateOf(raw))
        }
    }

    @Test
    fun `a state without its info is idle`() {
        for (kind in listOf("available", "waiting", "waitingForWifi", "downloading", "ready", "installing", "done")) {
            assertEquals(kind, UpdateState.Idle, updateStateOf(mapOf("kind" to kind)))
        }
    }

    @Test
    fun `a failure keeps its code and reason`() {
        val failed = updateStateOf(mapOf("kind" to "downloadFailed", "info" to info(), "code" to "UPDATE_INVALID", "reason" to "sha256 mismatch"))
        assertEquals(UpdateState.DownloadFailed(updateInfoFrom(info())!!, "UPDATE_INVALID", "sha256 mismatch"), failed)
    }

    @Test
    fun `an unknown kind is idle`() {
        assertEquals(UpdateState.Idle, updateStateOf(mapOf("kind" to "somethingNew")))
        assertEquals(UpdateState.Idle, updateStateOf(emptyMap()))
    }

    @Test
    fun `the dropped codes are the updater's`() {
        assertEquals(listOf("UPDATE_INVALID", "CANT_INSTALL_HERE", "UPDATE_PULLED", "UPDATE_SUPERSEDED"), DROPS_FIND)
        for (code in DROPS_FIND) assertTrue(code, dropsFind(code))
        assertFalse(dropsFind("NETWORK"))
        assertFalse(dropsFind(""))
    }

    @Test
    fun `the card's info is the state's own find`() {
        val i = updateInfoFrom(info())!!
        assertEquals(i, updateInfoOf(UpdateState.Available(i)))
        assertEquals(i, updateInfoOf(UpdateState.Installing(i, "/p", silent = true, retried = false)))
        assertNull(updateInfoOf(UpdateState.Checking))
        assertNull(updateInfoOf(UpdateState.Skipped("1.2")))
    }

    @Test
    fun `the managed check and the note parse`() {
        assertEquals(ManagedCheck.Checking, managedCheckOf(mapOf("status" to "checking")))
        assertEquals(ManagedCheck.UpToDate, managedCheckOf(mapOf("status" to "upToDate")))
        assertEquals(ManagedCheck.Failed, managedCheckOf(mapOf("status" to "failed")))
        assertEquals(ManagedCheck.Idle, managedCheckOf(null))
        assertEquals(ManagedCheck.Newer(updateInfoFrom(info())!!), managedCheckOf(mapOf("status" to "newer", "info" to info())))
        val note = checkNoteOf(mapOf("reason" to "unverified", "newerAndroid" to mapOf("version" to "2.0", "minSdk" to 36)))
        assertEquals("unverified", note.reason)
        assertEquals(NewerAndroid("2.0", 36), note.newerAndroid)
        assertEquals(CheckNote(), checkNoteOf(null))
    }

    @Test
    fun `the failure parses with its retry time`() {
        assertEquals(UpdateFailure("RATE_LIMITED", 1234L), updateFailureOf(mapOf("code" to "RATE_LIMITED", "retryAt" to 1234)))
        assertNull(updateFailureOf(mapOf("retryAt" to 1234)))
        assertNull(updateFailureOf(null))
    }
}
