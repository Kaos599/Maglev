package com.maglev.engine.ui.screens.settings.updates

import com.maglev.engine.ui.data.AdState
import com.maglev.engine.ui.data.CheckNote
import com.maglev.engine.ui.data.ListPrefs
import com.maglev.engine.ui.data.ListsUiState
import com.maglev.engine.ui.data.ManagedCheck
import com.maglev.engine.ui.data.NewerAndroid
import com.maglev.engine.ui.data.SourcesState
import com.maglev.engine.ui.data.UpdateFailure
import com.maglev.engine.ui.data.UpdateInfo
import com.maglev.engine.ui.data.UpdateState
import java.util.TimeZone
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * The screen's pure decisions against app/settings/updates.tsx and the utils they read:
 * the check row's value, the card's status line and buttons, the failure wording, the lists
 * result lines and the four small formatters.
 */
class UpdatesLogicTest {
    private lateinit var zone: TimeZone

    @Before
    fun pinUtc() {
        zone = TimeZone.getDefault()
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"))
    }

    @After
    fun restoreZone() {
        TimeZone.setDefault(zone)
    }

    private fun info(version: String = "1.2", size: Long = 1234, mode: String? = "signed"): UpdateInfo =
        UpdateInfo(
            version = version,
            tag = "v$version",
            notes = "",
            pageUrl = "https://example/page",
            apkUrl = "https://example/apk",
            sha256 = "0".repeat(64),
            size = size,
            mode = mode,
        )

    // The App card -------------------------------------------------------------------------

    @Test
    fun `the check row says what the last check said`() {
        assertEquals(UpdatesCopy.checkChecking, checkValue(UpdateState.Checking, ManagedCheck.Idle, CheckNote(), null))
        assertEquals(UpdatesCopy.checkChecking, checkValue(UpdateState.Idle, ManagedCheck.Checking, CheckNote(), null))
        assertEquals(UpdatesCopy.checkUnverified, checkValue(UpdateState.UpToDate, ManagedCheck.Idle, CheckNote(reason = "unverified"), null))
        assertEquals(UpdatesCopy.checkNoKey, checkValue(UpdateState.UpToDate, ManagedCheck.Idle, CheckNote(reason = "noKey"), null))
        assertEquals(UpdatesCopy.checkUpToDate, checkValue(UpdateState.UpToDate, ManagedCheck.Idle, CheckNote(reason = "none"), null))
        assertEquals(UpdatesCopy.checkUpToDate, checkValue(UpdateState.Idle, ManagedCheck.UpToDate, CheckNote(), null))
        assertEquals(UpdatesCopy.checkFailed, checkValue(UpdateState.CheckFailed, ManagedCheck.Idle, CheckNote(), null))
        assertEquals(UpdatesCopy.checkFailed, checkValue(UpdateState.Idle, ManagedCheck.Failed, CheckNote(), null))
        assertNull(checkValue(UpdateState.Available(info()), ManagedCheck.Idle, CheckNote(), null))
    }

    @Test
    fun `a rate-limited check names the time to try again`() {
        val at = 1_766_323_200_000L // 13:20 UTC
        assertEquals("GitHub is busy right now. Try again after 13:20.", checkFailedText(UpdateFailure("RATE_LIMITED", at)))
        assertEquals("GitHub is busy right now. Try again later.", checkFailedText(UpdateFailure("RATE_LIMITED", null)))
        assertEquals(UpdatesCopy.checkFailed, checkFailedText(UpdateFailure("NETWORK")))
        assertEquals(UpdatesCopy.checkFailed, checkFailedText(null))
    }

    @Test
    fun `the newer-Android line names both versions`() {
        val note = CheckNote(reason = "none", newerAndroid = NewerAndroid("2.0", 36))
        assertEquals(
            "Maglev 2.0 needs Android 16. This phone stays on 1.7, the last version for Android 13.",
            androidLine(note, 33, null, "1.7"),
        )
        assertEquals(
            "Maglev 2.0 needs Android 16. This phone stays on 1.9, the last version for Android 13.",
            androidLine(note, 33, "1.9", "1.7"),
        )
        assertNull(androidLine(CheckNote(), 33, null, "1.7"))
        assertNull(androidLine(note, null, null, "1.7"))
    }

    @Test
    fun `a waiting update hides a done one and a dropped find`() {
        assertTrue(hasUpdate(UpdateState.Available(info()), ManagedCheck.Idle))
        assertFalse(hasUpdate(UpdateState.Done(info()), ManagedCheck.Idle))
        assertFalse(hasUpdate(UpdateState.DownloadFailed(info(), "UPDATE_INVALID"), ManagedCheck.Idle))
        assertTrue(hasUpdate(UpdateState.DownloadFailed(info(), "NETWORK"), ManagedCheck.Idle))
        assertTrue(hasUpdate(UpdateState.Idle, ManagedCheck.Newer(info())))
        assertEquals("1.2", updateVersion(UpdateState.Available(info()), ManagedCheck.Idle))
        assertEquals("1.2", updateVersion(UpdateState.Idle, ManagedCheck.Newer(info())))
        // The version is the find's, even in a state hasUpdate says is not waiting (useHasUpdate).
        assertEquals("1.2", updateVersion(UpdateState.Done(info()), ManagedCheck.Idle))
    }

    // The update card ----------------------------------------------------------------------

    @Test
    fun `the download line has the floored percentage`() {
        assertEquals("Downloading 12%", statusLine(UpdateState.Downloading(info(), 1, 8), null, false, false, null)!!.text)
        assertEquals(UpdatesCopy.downloading, statusLine(UpdateState.Downloading(info(), 1, 0), null, false, false, null)!!.text)
        assertNull(downloadPercent(1, 0))
        assertEquals(100, downloadPercent(250, 200))
        assertEquals(33, downloadPercent(1, 3))
    }

    @Test
    fun `waiting for Wi-Fi names the rule only while it is on`() {
        val waiting = UpdateState.WaitingForWifi(info())
        assertEquals(UpdatesCopy.waitingForWifiRule, statusLine(waiting, "wifiOnly", true, false, null)!!.text)
        assertEquals(UpdatesCopy.waitingForWifi, statusLine(waiting, "wifiOnly", false, false, null)!!.text)
        assertEquals(UpdatesCopy.waitingForWifi, statusLine(waiting, null, true, false, null)!!.text)
        assertTrue(waitingOnRule(waiting, "wifiOnly", true))
        assertFalse(waitingOnRule(waiting, "vpnOnly", true))
    }

    @Test
    fun `the card's other states`() {
        assertEquals(UpdatesCopy.installing, statusLine(UpdateState.Installing(info(), "/p", true, false), null, false, false, null)!!.text)
        assertEquals(UpdatesCopy.confirm, statusLine(UpdateState.NeedsUser(info(), "/p"), null, false, false, null)!!.text)
        assertEquals(UpdatesCopy.noticeNeedsPermission, statusLine(UpdateState.NeedsPermission(info(), "/p", false), null, false, false, null)!!.text)
        assertEquals(UpdatesCopy.noticeInstallDidntFinish, statusLine(UpdateState.ReadyAsk(info(), "/p"), null, false, true, null)!!.text)
        assertNull(statusLine(UpdateState.ReadyAsk(info(), "/p"), null, false, false, null))
        assertNull(statusLine(UpdateState.Available(info()), null, false, false, null))
    }

    @Test
    fun `a failed state is painted as a failure`() {
        val failed = statusLine(UpdateState.DownloadFailed(info(), "BLOCKED"), "wifiOnly", false, false, null)!!
        assertTrue(failed.failed)
        assertEquals(UpdatesCopy.blockedWifi, failed.text)
        assertFalse(statusLine(UpdateState.Installing(info(), "/p", true, false), null, false, false, null)!!.failed)
    }

    @Test
    fun `the failure names the setting that holds it`() {
        assertEquals(UpdatesCopy.blockedWifi, failureText("BLOCKED", "wifiOnly"))
        assertEquals(UpdatesCopy.blockedVpn, failureText("BLOCKED", "vpnOnly"))
        assertEquals(UpdatesCopy.noticeBlocked, failureText("BLOCKED", null))
        assertEquals(UpdatesCopy.noticeInvalid, failureText("UPDATE_INVALID"))
        assertEquals(UpdatesCopy.noticeStorageFull, failureText("STORAGE_FULL"))
        assertEquals(UpdatesCopy.noticeCantInstallHere, failureText("CANT_INSTALL_HERE"))
        assertEquals(UpdatesCopy.noticeNotOffered, failureText("UPDATE_PULLED"))
        assertEquals(UpdatesCopy.noticeNotOffered, failureText("UPDATE_SUPERSEDED"))
        assertEquals(UpdatesCopy.noticeAndroidBlocked, failureText("INSTALL_BLOCKED"))
        assertEquals(UpdatesCopy.noticeCheckFirst, failureText("CHECK_FIRST"))
        assertEquals("Couldn't check the update again. Try again after 09:05.", failureText("CHECK_FIRST", null, 1_766_307_900_000L))
        assertEquals(UpdatesCopy.noticeInstallFailed, failureText("INSTALL_FAILED"))
        assertEquals(UpdatesCopy.noticeInstallFailed, failureText("INSTALL_CANCELLED"))
        assertEquals(UpdatesCopy.noticeDownloadFailed, failureText("NETWORK"))
    }

    @Test
    fun `a refusal line only shows for the two codes that word it`() {
        assertEquals(
            UpdatesCopy.refusals["sha256 mismatch"],
            refusalLine(UpdateState.DownloadFailed(info(), "UPDATE_INVALID", "sha256 mismatch")),
        )
        assertEquals(
            UpdatesCopy.refusals["needs a newer Android"],
            refusalLine(UpdateState.InstallFailed(info(), "/p", "CANT_INSTALL_HERE", "needs a newer Android")),
        )
        assertNull(refusalLine(UpdateState.DownloadFailed(info(), "NETWORK", "sha256 mismatch")))
        assertNull(refusalLine(UpdateState.InstallFailed(info(), "/p", "INSTALL_FAILED", "different signer")))
        assertNull(refusalLine(UpdateState.DownloadFailed(info(), "UPDATE_INVALID", "a reason nobody knows")))
        assertNull(refusalLine(UpdateState.Available(info())))
    }

    @Test
    fun `the buttons follow the state`() {
        assertTrue(CardButtons.canInstall(UpdateState.Ready(info(), "/p")))
        assertTrue(CardButtons.canInstall(UpdateState.ReadyAsk(info(), "/p")))
        assertTrue(CardButtons.canInstall(UpdateState.NeedsUser(info(), "/p")))
        assertTrue(CardButtons.canInstall(UpdateState.NeedsPermission(info(), "/p", false)))
        assertTrue(CardButtons.canInstall(UpdateState.InstallFailed(info(), "/p", "INSTALL_FAILED")))
        assertFalse(CardButtons.canInstall(UpdateState.InstallFailed(info(), "/p", "UPDATE_INVALID")))
        assertFalse(CardButtons.canInstall(UpdateState.Available(info())))

        assertTrue(CardButtons.canDownload(UpdateState.Available(info()), false))
        assertTrue(CardButtons.canDownload(UpdateState.Waiting(info()), false))
        assertTrue(CardButtons.canDownload(UpdateState.WaitingForWifi(info()), false))
        assertFalse(CardButtons.canDownload(UpdateState.WaitingForWifi(info()), true))
        assertFalse(CardButtons.canDownload(UpdateState.Downloading(info(), 0, 1), false))

        assertTrue(CardButtons.canSkip(UpdateState.Available(info()), signed = true, waitingOnRule = false))
        assertFalse(CardButtons.canSkip(UpdateState.Available(info()), signed = false, waitingOnRule = false))
        assertFalse(CardButtons.canSkip(UpdateState.WaitingForWifi(info()), signed = true, waitingOnRule = true))

        assertTrue(CardButtons.canRecheck(UpdateState.Available(info())))
        assertTrue(CardButtons.canRecheck(UpdateState.ReadyAsk(info(), "/p")))
        assertFalse(CardButtons.canRecheck(UpdateState.Downloading(info(), 0, 1)))
    }

    @Test
    fun `the download button carries the size when it is known`() {
        assertEquals("Download · 1.2 KB", downloadLabel(info(size = 1234)))
        assertEquals(UpdatesCopy.download, downloadLabel(info(size = 0)))
        assertEquals(UpdatesCopy.download, downloadLabel(null))
    }

    @Test
    fun `release notes read as plain text`() {
        // The bullet rule's \s* crosses the blank line, exactly as the TS regex does.
        assertEquals("Title\n• one\n• two\n\nbold and code", plainNotes("# Title\n\n- one\n- two\n\n**bold** and `code`"))
        assertEquals("link and", plainNotes("[link](https://x) and ![img](https://y)"))
        assertEquals("code", plainNotes("```js\ncode\n```"))
        assertEquals("abc", plainNotes("abcdef", max = 3))
        assertEquals("", plainNotes("  "))
    }

    // The lists card -----------------------------------------------------------------------

    @Test
    fun `the sources result words every answer`() {
        assertEquals(UpdatesCopy.listsChecking, sourcesResult(SourcesState("checking")))
        assertEquals(UpdatesCopy.listsChecking, sourcesResult(SourcesState("verifying")))
        assertEquals(UpdatesCopy.valueUpToDate, sourcesResult(SourcesState("unchanged")))
        assertEquals("Updated. 3 sources changed", sourcesResult(SourcesState("applied", changed = 3)))
        assertEquals(UpdatesCopy.valueUpdated, sourcesResult(SourcesState("applied", changed = 0)))
        assertEquals(UpdatesCopy.listsHintRejected, sourcesResult(SourcesState("rejected", why = "signature")))
        assertEquals(UpdatesCopy.listsHintBlocked, sourcesResult(SourcesState("failed", why = "blocked")))
        assertEquals(UpdatesCopy.valueFailed, sourcesResult(SourcesState("failed", why = "network")))
        assertNull(sourcesResult(SourcesState()))
    }

    @Test
    fun `the ad list result words every answer`() {
        assertEquals(UpdatesCopy.listsChecking, adResult(AdState("downloading")))
        assertEquals(UpdatesCopy.valueUpToDate, adResult(AdState("notModified")))
        assertEquals(UpdatesCopy.valueUpdated, adResult(AdState("updated", domains = 5)))
        assertEquals(UpdatesCopy.listsHintBlocked, adResult(AdState("failed", why = "blocked")))
        assertEquals(UpdatesCopy.listsHintRejected, adResult(AdState("failed", why = "invalid")))
        assertEquals(UpdatesCopy.valueFailed, adResult(AdState("failed", why = "http")))
        assertEquals(UpdatesCopy.listsHintNoBrowser, adResult(AdState("skipped", reason = "noBrowser")))
        assertNull(adResult(AdState("skipped")))
        assertNull(adResult(AdState()))
    }

    @Test
    fun `a repeated Updated line is dropped`() {
        assertEquals("Updated 3 h ago", lines(UpdatesCopy.adListUpdated("3 h ago"), UpdatesCopy.valueUpdated))
        assertEquals("Built in\nUpdated", lines("Built in", UpdatesCopy.valueUpdated))
        assertEquals("one", lines(null, "one"))
        assertEquals("", lines(null, null))
    }

    @Test
    fun `the sources line prefers the last good check, then the file's date`() {
        val now = 1_766_400_000_000L
        assertEquals("Checked 2 h ago", sourcesLine(ListPrefs(lastSourcesOkAt = now - 2 * 60 * 60 * 1000), now))
        assertEquals("Updated 2 h ago", sourcesLine(ListPrefs(appliedSerial = 3, hasSourcesFile = true, sourcesGeneratedAt = now - 2 * 60 * 60 * 1000), now))
        assertEquals("Updated 2 h ago", sourcesLine(ListPrefs(appliedSerial = 3, hasSourcesFile = true, lastListCheckAt = now - 2 * 60 * 60 * 1000), now))
        // No sources file: the RN ternary is null, so a check time alone says nothing.
        assertEquals("Built in", sourcesLine(ListPrefs(appliedSerial = 3, lastListCheckAt = now - 2 * 60 * 60 * 1000), now))
        assertEquals("Built in", sourcesLine(ListPrefs(), now))
    }

    @Test
    fun `the ad line is the newest list's time`() {
        val now = 1_766_400_000_000L
        assertEquals("Updated 3 h ago", adLine(now - 3 * 60 * 60 * 1000, now))
        assertNull(adLine(null, now))
    }

    @Test
    fun `a busy half shows dots instead of its label`() {
        assertTrue(listsCheckBusy(ListsUiState(ad = AdState("downloading")), "ad"))
        assertTrue(listsCheckBusy(ListsUiState(sources = SourcesState("checking")), "sources"))
        assertFalse(listsCheckBusy(ListsUiState(), "ad"))
        assertFalse(listsCheckBusy(ListsUiState(), "sources"))
    }

    // The small formatters -----------------------------------------------------------------

    @Test
    fun `relative time keeps the TS words`() {
        val now = 1_766_400_000_000L
        assertEquals("just now", relativeTime(now - 30_000, now))
        assertEquals("1 min ago", relativeTime(now - 90_000, now))
        assertEquals("2 h ago", relativeTime(now - 2 * 60 * 60_000, now))
        assertEquals("3 d ago", relativeTime(now - 3 * 24 * 60 * 60_000, now))
        assertEquals("1 mo ago", relativeTime(now - 40L * 24 * 60 * 60_000, now))
        assertEquals("1 y ago", relativeTime(now - 400L * 24 * 60 * 60_000, now))
        assertEquals("", relativeTime(null, now))
        assertEquals("just now", relativeTime(now + 5_000, now))
    }

    @Test
    fun `bytes keep the TS format`() {
        assertEquals("0 B", formatBytes(0))
        assertEquals("1 B", formatBytes(1))
        assertEquals("412 MB", formatBytes(412L * 1024 * 1024))
        assertEquals("1.2 GB", formatBytes((1.2 * 1024 * 1024 * 1024).toLong()))
        assertEquals("45.5 MB", formatBytes((45.5 * 1024 * 1024).toLong()))
        assertEquals("1.0 GB", formatBytes((1023.96 * 1024 * 1024).toLong()))
    }

    @Test
    fun `the Android name is the version people know`() {
        assertEquals("5", androidName(21))
        assertEquals("7", androidName(24))
        assertEquals("12L", androidName(32))
        assertEquals("13", androidName(33))
        assertEquals("16", androidName(36))
        assertEquals("17", androidName(37))
    }

    @Test
    fun `clock time is HH mm in the given zone`() {
        val at = 1_766_323_200_000L
        assertEquals("13:20", clockTime(at, TimeZone.getTimeZone("UTC")))
        assertEquals("14:20", clockTime(at, TimeZone.getTimeZone("Europe/Berlin")))
    }
}
