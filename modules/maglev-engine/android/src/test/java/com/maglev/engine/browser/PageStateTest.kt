package com.maglev.engine.browser

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The steps of specs/filter-lists/PageBlocking.tla that end or keep "Reload without blocking". */
class PageStateTest {
    private val exempt = PageState()
        .starts("www.shop.example", "https://www.shop.example/a", privateTab = false)
        .exempted("shop.example")

    @Test fun theExemptionLastsWhileTheTabStaysOnTheSite() {
        assertEquals("shop.example", exempt.starts("www.shop.example", "https://www.shop.example/b", privateTab = false).exemptSite)
        assertEquals("shop.example", exempt.shows("pay.shop.example", "https://pay.shop.example/").exemptSite)
    }

    @Test fun anotherSiteEndsTheExemptionHoweverTheTabGetsThere() {
        assertNull(exempt.starts("other.example", "https://other.example/", privateTab = false).exemptSite)
        // A redirect that commits, or a history change, comes with no page start.
        assertNull(exempt.shows("other.example", "https://other.example/").exemptSite)
        assertNull(exempt.shows(null, "about:blank").exemptSite)
        // Coming back is a new visit.
        val back = exempt.shows("other.example", "https://other.example/").shows("www.shop.example", "https://www.shop.example/")
        assertNull(back.exemptSite)
    }

    @Test fun aPrivateChangeEndsTheExemptionBothWays() {
        assertNull(exempt.privateChanged(true).exemptSite)
        val inPrivate = PageState().privateChanged(true)
            .starts("www.shop.example", "https://www.shop.example/", privateTab = true).exempted("shop.example")
        assertEquals("shop.example", inPrivate.exemptSite)
        assertNull(inPrivate.privateChanged(false).exemptSite)
    }

    @Test fun aCrashKeepsTheVisitAndNothingElseOfThePage() {
        val blank = exempt.newWebView()
        assertEquals(PageState(exemptSite = "shop.example"), blank)
        assertEquals("shop.example", blank.starts("www.shop.example", "https://www.shop.example/a", privateTab = false).exemptSite)
        assertNull(blank.starts("other.example", "https://other.example/", privateTab = false).exemptSite)
    }

    @Test fun reloadAfterACrashOpensThePageThatCrashed() {
        assertEquals("https://b.example/2", PageState.toReopen("https://b.example/2", before = null))
        assertEquals("http://b.example/", PageState.toReopen("http://b.example/", before = "https://a.example/"))
        // Crashed again before anything loaded: the view was blank, and the page is still the one to open.
        assertEquals("https://a.example/", PageState.toReopen("", before = "https://a.example/"))
        // Nothing that can be loaded again.
        assertNull(PageState.toReopen("about:blank", before = "https://a.example/"))
        assertNull(PageState.toReopen("", before = null))
    }

    // The new WebView of a private change must not bring back what the change ended.
    @Test fun aPrivateChangeWithANewWebViewKeepsNoExemption() {
        assertEquals(PageState(privatePage = true), exempt.privateChanged(true).newWebView())
    }

    // A new tab's page asks for its scripts and frames before its start reaches the view.
    @Test fun untilAPageIsInTheViewTheOneBeingLoadedCounts() {
        val early = PageState().whileLoading("shop.example", "http://shop.example/a")
        assertEquals("shop.example", early.host)
        assertEquals("http://shop.example/a", early.docUrl)
        assertEquals("http", early.scheme)
        assertTrue(PageState(privatePage = true).whileLoading("shop.example", "https://shop.example/a").privatePage)
        // The reload after a crash: the visit goes on, and only on its own site.
        val blank = exempt.newWebView()
        assertEquals("shop.example", blank.whileLoading("www.shop.example", "https://www.shop.example/a").exemptSite)
        assertNull(blank.whileLoading("other.example", "https://other.example/").exemptSite)
    }

    @Test fun aPageInTheViewCountsUntilTheNextOneStarts() {
        assertEquals(exempt, exempt.whileLoading("other.example", "https://other.example/"))
        val opaque = PageState().starts(null, "about:blank", privateTab = false)
        assertEquals(opaque, opaque.whileLoading("other.example", "https://other.example/"))
    }

    @Test fun aForgottenPageIsNoVisit() {
        assertEquals(PageState(), exempt.forgotten())
        assertEquals(PageState(privatePage = true), exempt.privateChanged(true).forgotten())
    }

    @Test fun aPageStaysPrivateUntilAnotherOneStarts() {
        val page = PageState().privateChanged(true).starts("a.example", "https://a.example/", privateTab = true)
        val left = page.privateChanged(false)
        assertTrue(left.privatePage)
        assertTrue(left.shows("a.example", "https://a.example/#x").privatePage)
        assertTrue(left.newWebView().privatePage)
        assertFalse(left.starts("a.example", "https://a.example/", privateTab = false).privatePage)
    }

    @Test fun aTabThatTurnsPrivateCountsAsPrivateAtOnce() {
        assertTrue(exempt.privateChanged(true).privatePage)
    }

    @Test fun theSchemeIsThePagesOwn() {
        assertEquals("http", PageState(docUrl = "HTTP://192.168.1.5/").scheme)
        assertEquals("https", PageState(docUrl = "https://a.example/?u=http://b.example").scheme)
        for (url in listOf(null, "about:blank", "data:text/html,http://a.example/", "content://app/x")) {
            assertEquals("https", PageState(docUrl = url).scheme)
        }
    }
}
