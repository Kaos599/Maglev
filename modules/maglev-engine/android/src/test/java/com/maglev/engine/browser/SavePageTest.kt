package com.maglev.engine.browser

import android.app.Activity
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import com.maglev.engine.R
import com.maglev.engine.Texts
import com.maglev.engine.WithEnglishTexts
import com.maglev.engine.engineTexts
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SavePageTest : WithEnglishTexts() {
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

    @Test fun theTranslatedFallbackIsSafeForFilesAndPrintJobs() {
        val defaults = engineTexts
        var translated = "Saved/Page\\Name"
        engineTexts = object : Texts by defaults {
            override fun string(id: Int, args: Array<out Any>): String =
                if (id == R.string.maglev_save_page_fallback) translated else defaults.string(id, args)
        }
        try {
            assertEquals("Saved Page Name.pdf", name(null, null))
            assertEquals("Saved Page Name", SavePage.jobName("My bank.pdf", privateMode = true))
            translated = "/\\..."
            assertEquals("Web page.pdf", name(null, null))
            assertEquals("Web page", SavePage.jobName("My bank.pdf", privateMode = true))
        } finally {
            engineTexts = defaults
        }
    }

    // WebView names a page without a title after its address, and the query can hold a sign-in code.
    @Test fun anAddressIsNoTitle() {
        val page = "https://www.site.test/doc?id=5&token=abc"
        assertEquals("site.test.pdf", name("site.test/doc?id=5&token=abc", page))
        assertEquals("site.test.pdf", name("https://www.site.test/doc?id=5&token=abc", page))
        // WebView puts text direction marks around an address with right-to-left letters.
        assertEquals("site.test.pdf", name(Char(0x202A) + "site.test/doc?id=5&token=abc" + Char(0x202C), page))
        assertEquals("site.test.pdf", name("site.test/a b?token=abc", "https://site.test/a%20b?token=abc"))
        assertEquals("site.test.pdf", name("site.test:8080/?token=abc", "http://site.test:8080/?token=abc"))
        assertEquals("site.test.pdf", name("site.test?token=abc", "https://site.test?token=abc"))
        assertEquals("site.test.pdf", name("site.test", page))
        assertEquals("xn--bcher-kva.test.pdf", name("bücher.test/doc?token=abc", "https://xn--bcher-kva.test/doc?token=abc"))
    }

    @Test fun aTitleThatOnlyStartsLikeTheAddressStays() {
        assertEquals("site.test Home page.pdf", name("site.test: Home page", "https://site.test/"))
        assertEquals("site.tests explained.pdf", name("site.tests explained", "https://site.test/"))
        assertEquals("other.test doc.pdf", name("other.test/doc", "https://site.test/"))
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

    /** What one question of the print screen came to. */
    private fun answer(save: PageSave, page: () -> Unit = {}): String {
        var said = ""
        save.ask({ said += "failed" }) {
            said += "asked "
            page()
        }
        return said.trim()
    }

    @Test fun thePageIsAskedWhileItIsThere() {
        val save = PageSave()
        assertTrue(save.open)
        assertEquals("asked", answer(save))
        assertEquals("WebView throws while it still writes the first PDF", "asked failed", answer(save) { throw IllegalStateException("printing is already pending") })
        assertEquals("and can be asked again", "asked", answer(save))
    }

    @Test fun aPageThatHasGoneIsNeverAsked() {
        val save = PageSave()
        save.pageGone()
        assertEquals("failed", answer(save))
        assertTrue("its print screen is still open", save.open)
    }

    @Test fun aPrintScreenThatClosesWithoutAWordEndsTheSave() {
        val screen = Activity()
        val save = PageSave()
        val watch = SavePageWatch(screen, save)
        watch.onActivityPaused(screen)
        assertTrue("the print screen covers Maglev", save.open)
        watch.onActivityResumed(Activity())
        assertTrue("another screen says nothing", save.open)
        watch.onActivityResumed(screen)
        assertFalse(save.open)
        assertEquals("a question already under way still gets its page", "asked", answer(save))
    }

    @Test fun aPageThatThrowsWhileItsPrintScreenClosesStillEndsTheSave() {
        var told = 0
        val page = object : PrintDocumentAdapter() {
            override fun onLayout(
                oldAttributes: PrintAttributes?, newAttributes: PrintAttributes?, cancellationSignal: CancellationSignal?,
                callback: PrintDocumentAdapter.LayoutResultCallback?, extras: Bundle?,
            ) = Unit

            override fun onWrite(
                pages: Array<out PageRange>?, destination: ParcelFileDescriptor?, cancellationSignal: CancellationSignal?,
                callback: PrintDocumentAdapter.WriteResultCallback?,
            ) = Unit

            override fun onFinish() {
                told++
                throw IllegalStateException("the page has been closed")
            }
        }
        val save = PageSave()
        SavePageAdapter(page, save).onFinish()
        assertEquals(1, told)
        assertFalse(save.open)
    }

    @Test fun everyEndGivesThePageItsLookBackOnce() {
        val ends = listOf<(PageSave, Activity) -> Unit>(
            { save, _ -> save.ended() },
            { save, screen -> SavePageWatch(screen, save).onActivityResumed(screen) },
            { save, screen -> SavePageWatch(screen, save).onActivityDestroyed(screen) },
        )
        for (end in ends) {
            var open: Boolean? = null
            var told = 0
            lateinit var save: PageSave
            save = PageSave { told++; open = save.open }
            save.pageGone()
            assertEquals("a page that moves on is still under its print screen", 0, told)
            end(save, Activity())
            assertEquals("the save is over by the time the page is told", false, open)
            save.ended()
            assertEquals("a late word says nothing new", 1, told)
        }
    }

    @Test fun aLateWordEndsOnlyItsOwnSave() {
        val first = PageSave()
        first.ended()
        val second = PageSave()
        first.ended()
        assertTrue(second.open)
    }

    @Test fun aClosedScreenEndsTheSaveAndThePage() {
        val screen = Activity()
        val save = PageSave()
        SavePageWatch(screen, save).onActivityDestroyed(screen)
        assertFalse(save.open)
        assertEquals("failed", answer(save))
    }
}
