package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SavePageTest {
    private fun name(title: String?, url: String? = "https://www.example.com/a/b") = SavePage.fileName(title, url)

    @Test fun theTitleIsTheFileName() {
        assertEquals("Annual report 2026.pdf", name("Annual report 2026"))
        assertEquals("Version 1.2.pdf", name("  Version 1.2  "))
    }

    @Test fun aSlashInTheTitleKeepsBothSides() {
        assertEquals("AC DC live at 9 30.pdf", name("AC/DC live\\at 9:30"))
    }

    @Test fun hiddenCharactersAndLineBreaksGo() {
        assertEquals("Invoice fdp.exe.pdf", name("Invoice\n\u202Efdp.exe"))
    }

    @Test fun aTitleThatIsAFileNameKeepsOneEnding() {
        assertEquals("manual.pdf", name("manual.pdf"))
        assertEquals("manual.PDF", name("manual.PDF"))
    }

    @Test fun noTitleUsesTheSite() {
        assertEquals("example.com.pdf", name(null))
        assertEquals("example.com.pdf", name(" ... "))
        assertEquals("Web page.pdf", name("", "about:blank"))
        assertEquals("Web page.pdf", name("", null))
    }

    @Test fun aLongTitleFitsTheDiskAndCutsNoCharacterInHalf() {
        val long = name("\uD83D\uDE84".repeat(300))
        assertTrue(long.toByteArray(Charsets.UTF_8).size <= 204)
        assertTrue(long.endsWith("\uD83D\uDE84.pdf"))
        assertTrue(name("\u5B57".repeat(300)).toByteArray(Charsets.UTF_8).size <= 204)
    }

    @Test fun onlyALoadedPageThatIsNotBeingSavedOpensThePrintScreen() {
        assertNull(SavePage.refusal(page = true, loading = false, saving = false))
        assertEquals(SavePage.NO_PAGE, SavePage.refusal(page = false, loading = false, saving = false))
        assertEquals(SavePage.LOADING, SavePage.refusal(page = true, loading = true, saving = false))
        assertEquals(SavePage.BUSY, SavePage.refusal(page = true, loading = false, saving = true))
        // Still loading its first bytes: there is no page yet, and "loading" says what to wait for.
        assertEquals(SavePage.LOADING, SavePage.refusal(page = false, loading = true, saving = false))
    }

    @Test fun aPrivateTabKeepsItsTitleOutOfThePrintQueue() {
        assertEquals("Web page", SavePage.jobName("My bank.pdf", privateMode = true))
        assertEquals("My bank", SavePage.jobName("My bank.pdf", privateMode = false))
    }
}
