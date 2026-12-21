package com.maglev.engine.ui.screens.settings.about

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The pure rules of Settings › About, each one against its React Native source. */
class AboutLogicTest {
    // --- the version line (app/settings/about.tsx) ---------------------------------------------

    @Test fun engineLabelNamesTheEngine() = assertEquals("librqbit 9.0.0", engineLabel("librqbit", "9.0.0"))

    @Test fun engineLabelIsUnavailableWithoutAnEngineOrVersion() {
        assertEquals(AboutCopy.engineUnknown, engineLabel("unavailable", "9.0.0"))
        assertEquals(AboutCopy.engineUnknown, engineLabel("librqbit", ""))
        assertEquals(AboutCopy.engineUnknown, engineLabel(null, null))
    }

    @Test fun versionLineMatchesTheFooter() {
        assertEquals("Version 1.7.0 · librqbit 9.0.0", AboutCopy.versionLine("1.7.0", "librqbit 9.0.0"))
        assertEquals("Version 1.7.0 · Unavailable", AboutCopy.versionLine("1.7.0", AboutCopy.engineUnknown))
    }

    @Test fun versionFooterSaysWhatItOpens() = assertEquals("Version 1.7.0. Opens Updates", AboutCopy.versionA11y("1.7.0"))

    // --- the update row (useHasUpdate.ts) -------------------------------------------------------

    @Test fun updateRowNeedsAnUpdateAndAVersion() {
        assertEquals("1.3", updateVersion(hasUpdate = true, version = "1.3"))
        assertNull(updateVersion(hasUpdate = false, version = "1.3"))
        assertNull(updateVersion(hasUpdate = true, version = null))
        assertNull(updateVersion(hasUpdate = true, version = " "))
    }

    @Test fun updateRowUsesTheUpdateCopy() = assertEquals("Maglev 1.3 is available", AboutCopy.updateAvailable("1.3"))

    // --- the crash rows (app/settings/about.tsx and utils/crashLog.ts) -------------------------

    @Test fun onlyAStartupNoteIsNotACrash() {
        assertFalse(isCrash("startup"))
        assertTrue(isCrash("stuck"))
        assertTrue(isCrash("global"))
        assertTrue(isCrash("boundary"))
        assertTrue(isCrash("lazy-host-import"))
    }

    @Test fun crashCountsSplitCrashesFromSlowStarts() {
        val counts = crashCounts(listOf("global", "startup", "stuck", "boundary"))
        assertEquals(3, counts.crashes)
        assertEquals(1, counts.slowStarts)
        assertEquals(4, counts.total)
        assertEquals(CrashCounts(0, 0), crashCounts(emptyList()))
    }

    @Test fun theCrashRowsSayCrashOnlyWhenThereIsOne() {
        val crashes = CrashCounts(crashes = 1, slowStarts = 2)
        assertEquals("Copy crash report", crashCopyTitle(crashes))
        assertEquals("Clear crash log", crashClearTitle(crashes))
        val slowOnly = CrashCounts(crashes = 0, slowStarts = 2)
        assertEquals("Copy slow start report", crashCopyTitle(slowOnly))
        assertEquals("Clear slow start notes", crashClearTitle(slowOnly))
    }

    @Test fun sectionsAreHelpCommunityLegalInThatOrder() =
        assertEquals(listOf("Help", "Community", "Legal"), aboutSections())

    // --- redaction and the crash report (utils/crashLog.ts) ------------------------------------

    @Test fun redactHidesKeys() {
        assertFalse(redact("key sk-abcdefgh12345678 end").contains("abcdefgh12345678"))
        assertTrue(redact("key sk-abcdefgh12345678 end").contains("<key>"))
        // A short sk- word is not a key.
        assertEquals("task-sk-1", redact("task-sk-1"))
    }

    @Test fun redactHidesMagnetsAndLinks() {
        assertEquals("add <link> done", redact("add magnet:?xt=urn:btih:abcdef&dn=Name done"))
        assertEquals("<link>", redact("https://example.com/a?token=1"))
        assertEquals("<link> and <link>", redact("http://a.example/x and https://b.example/y"))
    }

    @Test fun redactKeepsContentAndFileUrisAsPaths() {
        assertEquals("<path>", redact("content://media/external/file/1"))
        assertEquals("<path>", redact("file:///storage/emulated/0/Download/a.mp4"))
    }

    @Test fun redactHidesStoragePaths() {
        assertEquals("saved <path> now", redact("saved /storage/emulated/0/Download/a.mp4 now"))
        assertEquals("<path>", redact("/sdcard/Music/a.mp3"))
        assertEquals("<path>", redact("/data/user/0/com.maglev/files/x"))
        // data/local is not one of the private roots.
        assertEquals("/data/local/tmp/x", redact("/data/local/tmp/x"))
    }

    @Test fun anEmptyLogIsStillACrashReport() {
        val text = formatCrashReport(emptyList(), CrashEnv("1.7.0", "android 14", "samsung SM-S918B"))
        assertEquals(
            listOf(
                "Maglev crash report",
                "App version: 1.7.0",
                "Android: android 14",
                "Device: samsung SM-S918B",
                "Crashes: 0",
            ).joinToString("\n"),
            text,
        )
    }

    @Test fun aCrashEntryIsReportedWithItsScreen() {
        val entry = CrashEntry(
            time = "2026-01-02T03:04:05.006Z",
            appVersion = "1.7.0",
            route = "/settings/about",
            name = "TypeError",
            message = "x is not a function",
            stack = "at About (about.tsx:1)",
            isFatal = true,
            source = "boundary",
        )
        assertEquals(
            listOf(
                "Maglev crash report",
                "App version: 1.7.0",
                "Android: android 14",
                "Device: samsung SM-S918B",
                "Crashes: 1",
                "",
                "#1 2026-01-02T03:04:05.006Z (fatal)",
                "Version: 1.7.0  Screen: /settings/about  Caught by: boundary",
                "TypeError: x is not a function",
                "at About (about.tsx:1)",
            ).joinToString("\n"),
            formatCrashReport(listOf(entry), CrashEnv("1.7.0", "android 14", "samsung SM-S918B")),
        )
    }

    @Test fun aSlowStartIsItsOwnReport() {
        val entry = CrashEntry(time = "t", appVersion = "1.7.0", name = "Start", message = "slow", source = "startup")
        assertEquals(
            listOf(
                "Maglev slow start report",
                "App version: 1.7.0",
                "Android: android 14",
                "Device: samsung SM-S918B",
                "Slow starts: 1",
                "",
                "#1 Slow start t",
                "Version: 1.7.0",
                "Start: slow",
                "",
            ).joinToString("\n"),
            formatCrashReport(listOf(entry), CrashEnv("1.7.0", "android 14", "samsung SM-S918B")),
        )
    }

    @Test fun aMixedLogCountsBoth() {
        val text = formatCrashReport(
            listOf(CrashEntry(source = "global"), CrashEntry(source = "startup")),
            CrashEnv("1.7.0", "android 14", "phone"),
        )
        assertTrue(text.startsWith("Maglev crash report"))
        assertTrue(text.contains("Crashes: 1"))
        assertTrue(text.contains("Slow starts: 1"))
        assertTrue(text.contains("#2 Slow start "))
    }

    @Test fun anUnknownScreenIsNamed() {
        val text = formatCrashReport(listOf(CrashEntry(source = "global")), CrashEnv("1", "a", "d"))
        assertTrue(text.contains("Screen: unknown  Caught by: global"))
    }

    // --- the bug report (utils/update/check.ts) ------------------------------------------------

    @Test fun deviceLabelDoesNotRepeatTheMaker() {
        assertEquals("motorola edge", deviceLabel("Motorola", "motorola edge"))
        assertEquals("samsung SM-S918B", deviceLabel("samsung", "SM-S918B"))
        assertEquals("SM-S918B", deviceLabel("", "SM-S918B"))
        assertEquals("samsung", deviceLabel("samsung", null))
    }

    @Test fun encodeUriComponentMatchesJavaScript() {
        assertEquals("samsung%20SM-S918B", encodeUriComponent("samsung SM-S918B"))
        assertEquals("1.2.3", encodeUriComponent("1.2.3"))
        assertEquals("a-b_c.d!e~f*g'h(i)", encodeUriComponent("a-b_c.d!e~f*g'h(i)"))
        assertEquals("%C3%A9", encodeUriComponent("é"))
        assertEquals("a%2Fb%3Fc%3Dd%26e", encodeUriComponent("a/b?c=d&e"))
    }

    @Test fun issueUrlFillsTheBugForm() {
        assertEquals(
            "https://github.com/Kaos599/Maglev/issues/new?template=bug.yml&version=1.7.0&android=14&device=samsung%20SM-S918B",
            issueUrl("1.7.0", "14", "samsung SM-S918B"),
        )
    }
}
