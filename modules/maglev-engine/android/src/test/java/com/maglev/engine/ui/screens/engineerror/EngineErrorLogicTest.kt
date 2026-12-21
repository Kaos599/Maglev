package com.maglev.engine.ui.screens.engineerror

import com.maglev.engine.ui.data.EngineStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The engine-error shell's pure decisions: the action each error code offers (the table in
 * handbook/engine-boundary.md, "Engine start failure"), the body line, and the details text.
 *
 * Every code in the `EngineErrorCode` union is listed, so a new code cannot quietly skip the
 * question: it must be added here and the parity check compares this list with the TS union.
 */
class EngineErrorLogicTest {
    private val folderCodes = setOf("PERMISSION", "DISK_FULL", "STORAGE_UNAVAILABLE")

    @Test
    fun `the folder codes are the three the boundary documents`() {
        assertEquals(folderCodes, FOLDER_FAILURE_CODES)
    }

    @Test
    fun `every error code maps to its action`() {
        for (code in ALL_CODES) {
            val failure = engineFailureAction(code)
            if (code in folderCodes) {
                assertEquals("$code picks a folder", EngineFailureAction.PickFolder, failure.action)
                assertEquals("$code label", "Pick folder again", failure.label)
            } else {
                assertEquals("$code restarts", EngineFailureAction.StartEngine, failure.action)
                assertEquals("$code label", "Start the downloader", failure.label)
            }
        }
    }

    @Test
    fun `no code restarts too`() {
        assertEquals(EngineFailure(EngineFailureAction.StartEngine, "Start the downloader"), engineFailureAction(null))
    }

    @Test
    fun `an unknown code restarts`() {
        assertEquals(engineFailureAction("INTERNAL"), engineFailureAction("SOMETHING_NEW"))
    }

    @Test
    fun `a folder code offers start as the second button`() {
        val view = engineErrorView(EngineStatus.Unavailable("Maglev can't write to this folder.", "PERMISSION"))
        assertEquals(EngineFailureAction.PickFolder, view.failure.action)
        assertEquals("Start the downloader", view.secondaryLabel)
    }

    @Test
    fun `every other code offers copy details as the second button`() {
        for (status in listOf(
            EngineStatus.Unavailable("Something went wrong.", "INTERNAL"),
            EngineStatus.Unavailable("No reason", null),
            EngineStatus.Starting(),
            EngineStatus.Ready(),
        )) {
            val view = engineErrorView(status)
            assertEquals(EngineFailureAction.StartEngine, view.failure.action)
            assertEquals("Copy details", view.secondaryLabel)
        }
    }

    @Test
    fun `a start that never finished reads as a timeout`() {
        assertEquals("The downloader took too long to start.", engineErrorMessage(EngineStatus.Starting()))
    }

    @Test
    fun `an unavailable engine with no message says it did not say why`() {
        assertEquals("The downloader didn't say why.", engineErrorMessage(EngineStatus.Unavailable("")))
    }

    @Test
    fun `an unavailable engine keeps its own message`() {
        assertEquals("Storage full.", engineErrorMessage(EngineStatus.Unavailable("Storage full.", "DISK_FULL")))
        assertEquals("Native library not loaded", engineErrorMessage(EngineStatus.Unavailable("Native library not loaded", "ENGINE_UNAVAILABLE")))
    }

    @Test
    fun `a ready engine keeps its message`() {
        assertEquals("Native engine running.", engineErrorMessage(EngineStatus.Ready()))
    }

    @Test
    fun `the details text is the title, the reason and the platform line`() {
        val details = engineErrorDetails(EngineStatus.Unavailable("", "ENGINE_UNAVAILABLE"), 34)
        assertEquals("The downloader didn't start\nThe downloader didn't say why.\nPlatform: android 34", details)
    }

    @Test
    fun `the details text follows the starting fallback`() {
        val details = engineErrorDetails(EngineStatus.Starting(), 36)
        assertTrue(details.startsWith("The downloader didn't start\nThe downloader took too long to start.\n"))
        assertTrue(details.endsWith("Platform: android 36"))
    }

    private companion object {
        /**
         * Every member of the `EngineErrorCode` union in MaglevEngine.types.ts (with `DebridCode`
         * expanded). The parity check fails when the union and this list disagree.
         */
        val ALL_CODES: List<String> = listOf(
            "DEBRID_SIGN_IN", "DEBRID_CONFIRM", "DEBRID_ACCOUNT_CLOSED", "DEBRID_PLAN",
            "DEBRID_PLAN_NO_APPS", "DEBRID_TOO_LARGE", "DEBRID_LIMIT", "DEBRID_QUOTA",
            "DEBRID_UNAVAILABLE", "DEBRID_FAILED", "DEBRID_REFUSED", "DEBRID_NETWORK_REFUSED",
            "DEBRID_GONE", "DEBRID_OTHER_ACCOUNT", "DEBRID_UNKNOWN", "INVALID_SOURCE",
            "FILE_UNREADABLE", "DUPLICATE", "METADATA_TIMEOUT", "CANCELLED",
            "NETWORK", "NOT_FOUND", "DISK_FULL", "PERMISSION",
            "FILES_MISSING", "NOT_INITIALIZED", "ENGINE_UNAVAILABLE", "UNSUPPORTED",
            "INVALID_ARGUMENT", "INVALID_STATE", "NOT_READY", "INTERNAL",
            "HTTP_STATUS", "AUTH_REQUIRED", "LINK_REFUSED", "LINK_EXPIRED",
            "FILE_CHANGED", "CHANGED_WHILE_DOWNLOADING", "NOT_A_FILE", "IS_STREAM",
            "CHECKSUM_MISMATCH", "LAN_ADDRESS", "NO_APP", "STALLED",
            "STORAGE_UNAVAILABLE", "FILE_TOO_LARGE", "COPY_FAILED", "LOCAL_REDIRECT",
            "BLOCKED", "STREAM_PROTECTED", "STREAM_LIVE", "STREAM_UNSUPPORTED",
            "MUX_FAILED", "SHARE_PRIVATE", "SHARE_QUOTA", "SHARE_NOT_A_FILE",
            "SHARE_FOLDER", "SHARE_GONE", "SHARE_CHANGED", "SITE_NOT_SUPPORTED",
            "SITE_NEEDS_LOGIN", "SITE_NO_VIDEO", "SITE_FAILED", "VIDEO_SITES_UNAVAILABLE",
            "SITE_SIGN_IN_REFUSED", "SITE_BLOCKED_WITH_SIGN_IN", "SITE_RATE_LIMITED", "SIGN_IN_PRIVATE",
            "SIGN_IN_BROWSER_UNSUPPORTED", "SIGN_IN_MISSING", "SIGN_IN_FILE_UNREADABLE", "SIGN_IN_UNAVAILABLE",
            "SIGN_IN_BAD_SITE", "COOKIES_FILE_UNREADABLE", "COOKIES_FILE_TOO_BIG", "COOKIES_FILE_JSON",
            "COOKIES_FILE_NOT_NETSCAPE", "COOKIES_FILE_EMPTY", "ZIP_UNREADABLE", "ZIP_ENTRY_NOT_FOUND",
            "ZIP_ENTRY_TOO_BIG", "SITE_NO_FORMAT", "VIDEO_SITES_OUTDATED", "SITE_JS_ENGINE_FAILED",
            "SITE_BLOCKS_READER", "SITE_STREAM_ONLY", "SITE_PROTECTED", "SITE_UNAVAILABLE",
            "SITE_UPCOMING", "PLAYLIST_EMPTY", "READ_TIMEOUT", "SITE_SNAPCHAT_DOWN",
            "SITE_SNAPCHAT_STORY", "RATE_LIMITED", "MANAGED", "FOREIGN_BUILD",
            "CANT_INSTALL_HERE", "UPDATE_PULLED", "UPDATE_SUPERSEDED", "CHECK_FIRST",
            "INSTALL_BLOCKED", "UPDATE_INVALID", "STORAGE_FULL", "INSTALL_FAILED",
            "INSTALL_CANCELLED",
        )
    }
}
