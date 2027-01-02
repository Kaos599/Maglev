package com.maglev.engine.browser

import com.maglev.engine.browser.filters.BridgePage
import com.maglev.engine.browser.filters.CosmeticBridge
import com.maglev.engine.browser.filters.CosmeticCache
import com.maglev.engine.browser.filters.CosmeticFragments
import com.maglev.engine.browser.filters.GivenStyles
import com.maglev.engine.browser.filters.HostBudget
import com.maglev.engine.browser.filters.LookupBucket
import com.maglev.engine.browser.filters.ReplyCaches
import com.maglev.engine.browser.filters.UrlAnswer
import com.maglev.engine.browser.filters.WorldExceptions
import com.maglev.engine.browser.filters.WorldQuestion
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class CosmeticBridgeTest {
    private fun shaped(raw: JSONObject, privatePage: Boolean = false): CosmeticFragments {
        val page = BridgePage("shop.example", "https", privatePage) { true }
        return CosmeticBridge(page = { page }).shape(raw, page)
    }

    private fun sampleFragments(
        css: String = """[".ad"]""",
        procedural: String = "[]",
        exceptions: String = "[]",
        generichide: Boolean = true,
        script: String? = null,
        scriptCalls: String? = null,
        nonStorageScriptCalls: String? = scriptCalls,
    ) = CosmeticFragments(
        css = css,
        procedural = procedural,
        exceptions = exceptions,
        generichide = generichide,
        script = script?.let { JSONObject.quote(it) },
        scriptCalls = scriptCalls,
        nonStorageScriptCalls = nonStorageScriptCalls,
    )

    @Test fun singleEntryServesPageAndAllIsolatedVariantsWithoutExtraCacheSlots() {
        val cache = CosmeticCache(CosmeticBridge.CACHE_SIZE, CosmeticBridge.MAX_CACHE_CHARS)
        val address = "https://example.com/page"
        val entry = shaped(
            JSONObject()
                .put("hide", JSONArray().put(".ad"))
                .put("procedural", JSONArray().put("""{"selector":[{"type":"css-selector","arg":".p"}]}"""))
                .put("exceptions", JSONArray().put(".keep"))
                .put("generichide", false)
                .put("script", "noop()")
                .put("script_calls", calls("removeAttr", "setLocalStorageItem")),
        )
        cache.put(1L, address, entry)
        assertEquals(1, cache.size())
        val expectedChars = entry.css.length.toLong() +
            entry.procedural.length +
            entry.exceptions.length +
            entry.script!!.length +
            entry.scriptCalls!!.length +
            entry.nonStorageScriptCalls!!.length
        assertEquals(expectedChars, entry.length)
        assertEquals(expectedChars, cache.chars())

        val pageIsolated = JSONObject(CosmeticBridge.startAnswer(entry, isolated = true))
        assertEquals(".ad", pageIsolated.getJSONArray("css").getString(0))
        assertEquals("noop()", pageIsolated.getString("script"))
        assertFalse(pageIsolated.getBoolean("generichide"))
        assertFalse(pageIsolated.has("procedural"))
        assertFalse(pageIsolated.has("exceptions"))
        assertFalse(pageIsolated.has("script_calls"))

        val pageLegacy = JSONObject(CosmeticBridge.startAnswer(entry, isolated = false))
        assertEquals(".ad", pageLegacy.getJSONArray("css").getString(0))
        assertEquals("noop()", pageLegacy.getString("script"))
        assertEquals(1, pageLegacy.getJSONArray("procedural").length())
        assertEquals(".keep", pageLegacy.getJSONArray("exceptions").getString(0))
        assertFalse(pageLegacy.has("script_calls"))

        val normal = CosmeticBridge.worldInit(UrlAnswer(entry, stylesGiven = true, notYet = false), startScript = true, borrowed = false)
        assertSame(entry.exceptions, normal.exceptions)
        assertEquals("""[".keep"]""", normal.exceptions)
        val normalJson = JSONObject(normal.json)
        assertFalse(normalJson.has("css"))
        assertFalse(normalJson.has("script"))
        assertFalse(normalJson.has("exceptionKey"))
        assertEquals(1, normalJson.getJSONArray("script_calls").length())
        assertEquals("removeAttr", normalJson.getJSONArray("script_calls").getJSONObject(0).getString("name"))

        val borrowed = CosmeticBridge.worldInit(UrlAnswer(entry, stylesGiven = true, notYet = false), startScript = true, borrowed = true)
        assertSame(entry.exceptions, borrowed.exceptions)
        val borrowedJson = JSONObject(borrowed.json)
        assertTrue(borrowedJson.has("css"))
        assertEquals(1, borrowedJson.getJSONArray("script_calls").length())

        val refused = CosmeticBridge.worldInit(UrlAnswer(entry, stylesGiven = true, notYet = false, scriptsRefused = true), startScript = true, borrowed = false)
        assertSame(entry.exceptions, refused.exceptions)
        val refusedJson = JSONObject(refused.json)
        assertFalse(refusedJson.has("css"))
        assertEquals(2, refusedJson.getJSONArray("script_calls").length())

        // Serving page, legacy, normal isolated, borrowed, and refused variants adds zero extra entries or chars.
        assertEquals(1, cache.size())
        assertEquals(expectedChars, cache.chars())
    }

    @Test fun cacheHoldsFullCapacityOfDistinctUrlsAndDoesNotDoubleCountSharedFragments() {
        val cache = CosmeticCache(CosmeticBridge.CACHE_SIZE, CosmeticBridge.MAX_CACHE_CHARS)
        val nonStorageOnly = shaped(
            JSONObject()
                .put("hide", JSONArray().put(".ad"))
                .put("exceptions", JSONArray().put(".allow"))
                .put("script_calls", calls("removeAttr", "removeClass")),
        )
        assertSame(nonStorageOnly.scriptCalls, nonStorageOnly.nonStorageScriptCalls)
        assertEquals(
            nonStorageOnly.css.length.toLong() + nonStorageOnly.procedural.length + nonStorageOnly.exceptions.length + nonStorageOnly.scriptCalls!!.length,
            nonStorageOnly.length,
        )
        for (i in 0 until CosmeticBridge.CACHE_SIZE) {
            cache.put(1L, "https://site-$i.example/page", nonStorageOnly)
        }
        assertEquals(CosmeticBridge.CACHE_SIZE, cache.size())
        assertEquals(nonStorageOnly.length * CosmeticBridge.CACHE_SIZE, cache.chars())
        for (i in 0 until CosmeticBridge.CACHE_SIZE) {
            val cached = cache.get(1L, "https://site-$i.example/page")!!
            CosmeticBridge.startAnswer(cached, isolated = true)
            CosmeticBridge.worldInit(UrlAnswer(cached, stylesGiven = true, notYet = false), startScript = true, borrowed = false)
            CosmeticBridge.worldInit(UrlAnswer(cached, stylesGiven = true, notYet = false), startScript = true, borrowed = true)
        }
        assertEquals(CosmeticBridge.CACHE_SIZE, cache.size())
    }

    @Test fun worldIdEnvelopePreservesEscapedSelectorBodiesAndEmptyReplies() {
        val body = JSONObject().put("selectors", JSONArray().put("[title=\"test\"]")).toString()
        val reply = JSONObject(CosmeticBridge.worldIdsReply(body, 17))
        assertEquals("ids", reply.getString("t"))
        assertEquals(17, reply.getInt("n"))
        assertEquals("[title=\"test\"]", reply.getJSONArray("selectors").getString(0))
        assertEquals(2, JSONObject(CosmeticBridge.worldIdsReply(CosmeticBridge.EMPTY, 0)).length())
        assertTrue(JSONObject(CosmeticBridge.worldIdsReply(CosmeticBridge.ASK_AGAIN, 0)).getBoolean("again"))
    }

    @Test
    fun worldExceptionsAreBoundedAndStayWithTheirWebView() {
        val cache = WorldExceptions()
        val selectors = """[".ad", "#slot > .ad"]"""
        val generation = cache.generation
        val key = cache.remember(generation, selectors)
        assertEquals(selectors, cache.find(generation, key))
        assertNull(WorldExceptions().find(generation, key))
        repeat(64) { assertEquals(key, cache.remember(generation, selectors)) }
        cache.restore(generation, key, "[]")
        assertEquals(selectors, cache.find(generation, key))
        repeat(16) { cache.remember(generation, """[".frame-$it"]""") }
        assertEquals(selectors, cache.find(generation, key))
        repeat(64) { cache.remember(generation, """[".other-$it"]""") }
        assertNull(cache.find(generation, key))
        cache.restore(generation, key, selectors)
        assertEquals(selectors, cache.find(generation, key))
        cache.clear()
        cache.restore(generation, key, selectors)
        assertNull(cache.find(cache.generation, key))
        cache.restore(cache.generation, key, selectors)
        assertNull(cache.find(cache.generation, key))
        val tooLarge = cache.remember(cache.generation, "x".repeat(CosmeticBridge.MAX_REPLY_CHARS + 1))
        assertNull(cache.find(cache.generation, tooLarge))
    }

    @Test fun bucketsAreIsolatedPerSurface() {
        var now = 1_000L
        val budget = HostBudget(maxHosts = 4, maxCalls = 2, windowMs = 10_000L, clock = { now })

        // Exhausting FRAME for a host must not starve URL or NETWORK for the same host.
        assertTrue(budget.take(LookupBucket.FRAME, "tracker.example"))
        assertTrue(budget.take(LookupBucket.FRAME, "tracker.example"))
        assertFalse(budget.take(LookupBucket.FRAME, "tracker.example"))

        assertTrue(budget.take(LookupBucket.URL, "tracker.example"))
        assertTrue(budget.take(LookupBucket.URL, "tracker.example"))
        assertFalse(budget.take(LookupBucket.URL, "tracker.example"))

        assertTrue(budget.take(LookupBucket.NETWORK, "tracker.example"))
        assertTrue(budget.take(LookupBucket.NETWORK, "tracker.example"))
        assertFalse(budget.take(LookupBucket.NETWORK, "tracker.example"))

        // Advancing past the window resets all buckets independently.
        now += 10_001L
        assertTrue(budget.take(LookupBucket.FRAME, "tracker.example"))
        assertTrue(budget.take(LookupBucket.URL, "tracker.example"))
        assertTrue(budget.take(LookupBucket.NETWORK, "tracker.example"))
    }

    @Test fun hostEvictionIsScopedToItsBucket() {
        val budget = HostBudget(maxHosts = 2, maxCalls = 1, windowMs = 10_000L, clock = { 1_000L })

        assertTrue(budget.take(LookupBucket.URL, "alpha.example"))
        // Exhausting distinct hosts in FRAME must not evict alpha.example from URL.
        assertTrue(budget.take(LookupBucket.FRAME, "h1.example"))
        assertTrue(budget.take(LookupBucket.FRAME, "h2.example"))
        assertTrue(budget.take(LookupBucket.FRAME, "h3.example"))

        assertFalse(budget.take(LookupBucket.URL, "alpha.example"))
    }

    // Any page can spend the allowance itself. If that opened the home network to it, a page on the web could look for
    // open ports on the phone and the router, which the lists block.
    @Test fun aSpentAllowanceNeverOpensTheHomeNetworkToAPageOnTheWeb() {
        val web = "shop.example"
        for (host in listOf("127.0.0.1", "localhost", "::1", "[::1]", "0.0.0.0", "192.168.1.5", "device.local", "nas.lan", "router")) {
            assertTrue(host, CosmeticBridge.spentFallback(web, host, whenSpent = true))
        }
        assertTrue(CosmeticBridge.spentFallback(web, "metrics.example", whenSpent = true))
        assertTrue(CosmeticBridge.spentFallback(web, "", whenSpent = true))
    }

    // A device's own page keeps its sockets to itself and its neighbours, however many it opens.
    @Test fun aSpentAllowanceLeavesAHomeNetworkPageItsOwnNetwork() {
        assertFalse(CosmeticBridge.spentFallback("192.168.1.5", "192.168.1.5", whenSpent = true))
        assertFalse(CosmeticBridge.spentFallback("localhost", "127.0.0.1", whenSpent = true))
        assertTrue(CosmeticBridge.spentFallback("192.168.1.5", "metrics.example", whenSpent = true))
    }

    @Test fun aFrameIsLeftAloneWhenTheAllowanceIsSpent() {
        assertFalse(CosmeticBridge.spentFallback("shop.example", "ads.example", whenSpent = false))
        assertFalse(CosmeticBridge.spentFallback("shop.example", "127.0.0.1", whenSpent = false))
    }

    // Long sign-in and advert links: the page still gets its rules, by the part of the address they go by.
    @Test fun aLongAddressIsLookedUpWithoutItsQuery() {
        val page = "https://shop.example/sign-in"
        assertEquals("$page?a=b#c", CosmeticBridge.shortAddress("$page?a=b#c"))
        assertEquals(page, CosmeticBridge.shortAddress("$page?next=" + "x".repeat(3000)))
        assertEquals(page, CosmeticBridge.shortAddress("$page#" + "x".repeat(3000)))
        assertEquals("https://shop.example/", CosmeticBridge.shortAddress("https://shop.example/" + "x".repeat(3000) + "?a=b"))
        assertEquals("http://shop.example:8080/", CosmeticBridge.shortAddress("http://" + "u".repeat(3000) + "@shop.example:8080/a"))
        assertTrue(CosmeticBridge.shortAddress("data:text/html," + "x".repeat(3000)).startsWith("data:"))
    }

    private fun pageLoading(host: String?, vararg loading: String) =
        BridgePage(host, "https", privatePage = false, loading = { loading.toList() }) { it != "allowed.example" }

    // An ad frame can call itself the top one and name any site. The answer must not say whether that site is switched off.
    @Test fun aFrameThatSaysItIsTheTopOneLearnsNothingAboutOtherSites() {
        val page = pageLoading("shop.example", "shop.example")
        assertEquals("shop.example", page.topHost("allowed.example"))
        assertEquals("shop.example", page.topHost("news.example"))
        assertEquals("shop.example", page.topHost(null))
        for (site in listOf("allowed.example", "news.example")) assertTrue(site, CosmeticBridge.isOn(page, top = true, ownHost = page.topHost(site)))
        // A tab with no page yet, or on about:blank.
        assertNull(pageLoading(null).topHost("allowed.example"))
    }

    // The start script of a new page can ask before the view has moved to it, and before a redirect has reached the view.
    @Test fun aPageStillLoadingIsJudgedByItsOwnSite() {
        assertEquals("allowed.example", pageLoading("shop.example", "short.example", "allowed.example").topHost("allowed.example"))
        assertEquals("news.example", pageLoading(null, "news.example").topHost("News.Example"))
        assertEquals("shop.example", pageLoading("shop.example", "news.example").topHost("shop.example"))
    }

    // The page can change while a question is answered. Read twice, it could take one page's host and the next one's switch.
    @Test fun aQuestionReadsThePageOnce() {
        var reads = 0
        val bridge = CosmeticBridge(page = {
            reads++
            BridgePage("shop.example", "https", privatePage = false) { false }
        })
        assertEquals(CosmeticBridge.EMPTY, bridge.hiddenIds("[]", "[]", "[]"))
        assertEquals(1, reads)
    }

    // A page can ask for addresses until its allowance is gone. The isolated world must still get the page's own styles.
    @Test fun aPageCannotSpendTheIsolatedWorldsAllowance() {
        val budget = HostBudget(maxHosts = 4, maxCalls = 1, windowMs = 10_000L, clock = { 1_000L })
        assertTrue(budget.take(LookupBucket.URL, "shop.example"))
        assertFalse(budget.take(LookupBucket.URL, "shop.example"))
        assertTrue(budget.take(LookupBucket.WORLD, "shop.example"))
    }

    @Test fun rejectedAndAlreadyBoundQuestionsDoNotReadTheCurrentPage() {
        val bridge = CosmeticBridge(page = { error("unexpected page lookup") })
        val original = BridgePage("shop.example", "https", privatePage = true) { false }
        assertEquals(CosmeticBridge.EMPTY, bridge.hiddenIds(null, "[]", "[]"))
        assertEquals(CosmeticBridge.EMPTY, bridge.hiddenIds("x".repeat(CosmeticBridge.MAX_ARG_CHARS + 1), "[]", "[]"))
        assertEquals(CosmeticBridge.EMPTY, bridge.answerIds("[]", "[]", "[]", fromWorld = true, asker = original))
    }

    // The page is read only for a question that is within its allowance, so the reads count those.
    @Test fun aPageCannotSpendTheIsolatedWorldsClassAndIdQuestions() {
        var reads = 0
        val bridge = CosmeticBridge(page = {
            reads++
            BridgePage("shop.example", "https", privatePage = false) { false }
        })
        repeat(CosmeticBridge.MAX_ID_CALLS + 5) { bridge.hiddenIds("[]", "[]", "[]") }
        assertEquals(CosmeticBridge.MAX_ID_CALLS, reads)
        bridge.answerIds("[]", "[]", "[]", fromWorld = true)
        assertEquals(CosmeticBridge.MAX_ID_CALLS + 1, reads)
    }

    // Dozens of ad frames ask at once. The page's own new ads must not wait for them, and its questions have an end too.
    @Test fun framesCannotSpendThePagesOwnClassAndIdQuestions() {
        var reads = 0
        val bridge = CosmeticBridge(page = {
            reads++
            BridgePage("shop.example", "https", privatePage = false) { false }
        })
        for (top in listOf(false, true)) {
            reads = 0
            repeat(CosmeticBridge.MAX_ID_CALLS + 5) { bridge.answerIds("[]", "[]", "[]", fromWorld = true, top = top) }
            assertEquals(CosmeticBridge.MAX_ID_CALLS, reads)
        }
    }

    // An empty answer means that no list hides these names. A question past the allowance must not look like one, or the hider
    // of a frame that came late would take its ads for page content.
    @Test fun aQuestionPastTheAllowanceIsToBeAskedAgain() {
        val bridge = CosmeticBridge(page = { BridgePage("shop.example", "https", privatePage = false) { false } })
        for (fromWorld in listOf(true, false)) {
            repeat(CosmeticBridge.MAX_ID_CALLS) { assertEquals(CosmeticBridge.EMPTY, bridge.answerIds("[]", "[]", "[]", fromWorld)) }
            assertTrue(JSONObject(bridge.answerIds("[]", "[]", "[]", fromWorld)).getBoolean("again"))
        }
        // One that is too long would be too long the next time too.
        val long = "x".repeat(CosmeticBridge.MAX_ARG_CHARS + 1)
        assertEquals(CosmeticBridge.EMPTY, bridge.answerIds(long, "[]", "[]", fromWorld = true))
    }

    private val address = "https://clinic.example/results"

    private fun worldGets(given: Boolean, startScript: Boolean = true, notYet: Boolean = false): JSONObject {
        val fragments = if (notYet) CosmeticFragments.EMPTY else sampleFragments(css = """[".ad"]""", procedural = """["p"]""", generichide = true, script = "run()")
        return JSONObject(CosmeticBridge.worldReply(UrlAnswer(fragments, stylesGiven = given, notYet = notYet), startScript))
    }

    @Test fun theStylesGoToTheIsolatedWorldOnlyWhenTheStartScriptGotNone() {
        assertFalse(worldGets(given = true).has("css"))
        assertEquals(".ad", worldGets(given = false).getJSONArray("css").getString(0))
        // Without a start script nothing has put them in, whatever was noted.
        assertTrue(worldGets(given = true, startScript = false).has("css"))
    }

    @Test fun theIsolatedWorldGetsTheHidersPartAndNeverTheScriptlets() {
        val a = worldGets(given = true)
        assertEquals("init", a.getString("t"))
        assertEquals("p", a.getJSONArray("procedural").getString(0))
        assertTrue(a.getBoolean("generichide"))
        assertFalse(a.has("script"))
        assertFalse(a.has("again"))
    }

    @Test fun theIsolatedWorldIsAskedToComeBackOnlyWhenNothingCouldBeLookedUp() {
        assertTrue(worldGets(given = false, notYet = true).getBoolean("again"))
        assertFalse(JSONObject(CosmeticBridge.worldReply(UrlAnswer.NONE, startScript = true)).has("again"))
    }

    // The start script wraps sockets, beacons and frames only for an answer that says whether generic hiding is off.
    @Test fun aPageThatSpentItsAllowanceStillHasItsSocketsChecked() {
        val spent = JSONObject(CosmeticBridge.startReply(UrlAnswer(CosmeticFragments.EMPTY, stylesGiven = false, notYet = true)))
        assertTrue(spent.getBoolean("generichide"))
        assertEquals(0, spent.getJSONArray("css").length())
        assertFalse(spent.has("script"))
        // Blocking off for the page: nothing of it is touched.
        assertEquals(CosmeticBridge.EMPTY, CosmeticBridge.startReply(UrlAnswer.NONE))
    }

    private fun calls(vararg names: String) =
        JSONArray(names.map { JSONObject().put("name", it).put("args", JSONArray(listOf("a", "b"))) })

    // The isolated world has a copy of four scriptlets. The others are only for the page's own world, and a site can have more
    // of those than the cap lets through.
    @Test fun onlyTheCallsTheIsolatedWorldKnowsAreForwarded() {
        val asker = BridgePage("shop.example", "https", privatePage = false) { true }
        val bridge = CosmeticBridge(page = { asker })
        val many = Array(CosmeticBridge.MAX_SCRIPT_CALLS + 6) { "setConstant" }
        val sent = JSONObject(bridge.shape(JSONObject().put("script_calls", calls(*many, "removeAttr", "trustedSetLocalStorageItem")), asker).fullJson())
        assertEquals(1, sent.getJSONArray("script_calls").length())
        assertEquals("removeAttr", sent.getJSONArray("script_calls").getJSONObject(0).getString("name"))
        assertFalse(JSONObject(bridge.shape(JSONObject().put("script_calls", calls(*many)), asker).fullJson()).has("script_calls"))
        val flood = Array(CosmeticBridge.MAX_SCRIPT_CALLS + 6) { "removeClass" }
        val cut = JSONObject(bridge.shape(JSONObject().put("script_calls", calls(*flood)), asker).fullJson())
        assertEquals(CosmeticBridge.MAX_SCRIPT_CALLS, cut.getJSONArray("script_calls").length())
    }

    @Test fun cosmeticCacheKeyPreservesEncodedPathBoundaries() {
        val bridge = CosmeticBridge(page = { error("unexpected page lookup") })
        val escaped = bridge.keyOf("https", "shop.example", "/a%2Fb")
        val nested = bridge.keyOf("https", "shop.example", "/a/b")
        assertEquals("https://shop.example/a%2Fb", escaped)
        assertEquals("https://shop.example/a/b", nested)
    }

    @Test fun combinedSizeCapKeepsCompleteCssAndExceptionsWhenOnlyTheScriptOverflows() {
        val page = BridgePage("shop.example", "https", privatePage = false) { true }
        val bridge = CosmeticBridge(page = { page })
        val selectors = JSONArray().put("x".repeat(CosmeticBridge.MAX_REPLY_CHARS - 200))
        val exceptions = JSONArray().put(".allowed")
        val raw = JSONObject().put("hide", selectors).put("exceptions", exceptions).put("script", "s".repeat(500))
        val reply = JSONObject(bridge.shape(raw, page).fullJson())
        assertEquals(selectors.toString(), reply.getJSONArray("css").toString())
        assertEquals(exceptions.toString(), reply.getJSONArray("exceptions").toString())
        assertFalse(reply.has("script"))
    }

    @Test fun preserveSpecificStylesIfGenericExceptionsOverflow() {
        val page = BridgePage("site.example", "https", privatePage = false) { true }
        val bridge = CosmeticBridge(page = { page })
        val raw = JSONObject().put("hide", JSONArray().put(".ad"))
            .put("exceptions", JSONArray().put("x".repeat(CosmeticBridge.MAX_REPLY_CHARS)))
        val reply = JSONObject(bridge.shape(raw, page).fullJson())
        assertEquals(".ad", reply.getJSONArray("css").getString(0))
        assertTrue(reply.getBoolean("generichide"))
        assertEquals(0, reply.getJSONArray("exceptions").length())
    }

    @Test fun truncationPrecedenceDropsScriptThenExceptionsThenProceduralThenCallsElseChecksOnly() {
        val truncated = ArrayList<String>()
        val page = BridgePage("site.example", "https", privatePage = false) { true }
        val bridge = CosmeticBridge(page = { page }, onTruncated = { kind, _, _ -> truncated.add(kind) })
        val half = "x".repeat(CosmeticBridge.MAX_REPLY_CHARS / 2)
        // Oversized procedural + exceptions + script: drops script first, then exceptions (setting generichide=true), then procedural.
        val raw = JSONObject()
            .put("hide", JSONArray().put(".ad"))
            .put("exceptions", JSONArray().put(half))
            .put("procedural", JSONArray().put("p".repeat(CosmeticBridge.MAX_REPLY_CHARS)))
            .put("script", "s".repeat(500))
            .put("script_calls", calls("removeAttr"))
        val shaped = bridge.shape(raw, page)
        assertNull(shaped.script)
        assertEquals("[]", shaped.exceptions)
        assertTrue(shaped.generichide)
        assertEquals("[]", shaped.procedural)
        assertEquals("""[".ad"]""", shaped.css)
        assertEquals(listOf("reply", "reply"), truncated)
        // World init returns null exceptions when generichide was forced true.
        assertNull(CosmeticBridge.worldInit(UrlAnswer(shaped, stylesGiven = false, notYet = false), startScript = true, borrowed = false).exceptions)
    }

    @Test fun isolatedPageReplyOnlyCarriesTheStylesAndScript() {
        val entry = sampleFragments(css = """[".ad"]""", procedural = """["rule"]""", exceptions = """["keep"]""", generichide = false, script = "ok")
        val reply = JSONObject(CosmeticBridge.startAnswer(entry, isolated = true))
        assertEquals(CosmeticBridge.EMPTY, CosmeticBridge.startAnswer(CosmeticFragments.EMPTY, isolated = true))
        assertFalse(reply.has("procedural"))
        assertFalse(reply.has("exceptions"))
        assertEquals("ok", reply.getString("script"))
        assertEquals(".ad", reply.getJSONArray("css").getString(0))
        val legacy = JSONObject(CosmeticBridge.startAnswer(entry, isolated = false))
        assertEquals("rule", legacy.getJSONArray("procedural").getString(0))
        assertEquals("keep", legacy.getJSONArray("exceptions").getString(0))
        assertEquals("ok", legacy.getString("script"))
        assertEquals(".ad", legacy.getJSONArray("css").getString(0))
    }

    @Test fun shapedCallsKeepEscapedDataAndRespectReplyLimit() {
        val page = BridgePage("site.example", "https", privatePage = false) { true }
        val bridge = CosmeticBridge(page = { page })
        val call = JSONObject().put("name", "removeAttr").put("args", JSONArray().put("a\"b\\c"))
        val raw = JSONObject().put("hide", JSONArray().put(".a\"b")).put("script_calls", JSONArray().put(call))
        val result = JSONObject(bridge.shape(raw, page).fullJson())
        assertEquals(".a\"b", result.getJSONArray("css").getString(0))
        assertEquals("a\"b\\c", result.getJSONArray("script_calls").getJSONObject(0).getJSONArray("args").getString(0))
        // The stylesheet fits on its own. Dropping the calls must preserve the complete stylesheet.
        val limit = CosmeticBridge.MAX_REPLY_CHARS
        val empty = JSONObject().put("hide", JSONArray().put(""))
        val selector = "x".repeat(limit - bridge.shape(empty, page).fullJson().length)
        raw.put("hide", JSONArray().put(selector))
        val atLimit = bridge.shape(raw, page).fullJson()
        assertEquals(limit, atLimit.length)
        assertFalse(JSONObject(atLimit).has("script_calls"))
        assertEquals(selector, JSONObject(atLimit).getJSONArray("css").getString(0))
        val huge = JSONObject().put("hide", JSONArray().put(selector + "x"))
        // An oversized stylesheet must not turn off socket, beacon and frame checks.
        assertEquals(CosmeticBridge.CHECKS_ONLY, bridge.shape(huge, page).fullJson())
        assertEquals(CosmeticBridge.EMPTY, CosmeticBridge.startReply(UrlAnswer.NONE))
    }

    @Test fun theCallsGoToTheIsolatedWorldOnly() {
        val entry = shaped(JSONObject().put("generichide", true).put("script", "run()").put("script_calls", calls("removeAttr")))
        val a = UrlAnswer(entry, stylesGiven = true, notYet = false)
        val page = JSONObject(CosmeticBridge.startReply(a))
        assertFalse(page.has("script_calls"))
        assertEquals("run()", page.getString("script"))
        assertTrue(JSONObject(CosmeticBridge.worldReply(a, startScript = true)).has("script_calls"))
    }

    // Legacy WebViews without isolated worlds get start replies without script_calls directly from the single cached entry.
    @Test fun legacyStartReplyStripsScriptCallsWithoutAddingExtraCacheEntries() {
        val cache = CosmeticCache(maxSize = 4, maxChars = 10_000L)
        val entry = shaped(JSONObject().put("generichide", true).put("script", "run()").put("script_calls", calls("removeAttr")))
        cache.put(1L, address, entry)
        val first = CosmeticBridge.startAnswer(entry, isolated = false)
        assertFalse(JSONObject(first).has("script_calls"))
        assertEquals("run()", JSONObject(first).getString("script"))
        assertEquals(first, CosmeticBridge.startAnswer(entry, isolated = false))
        assertEquals(1, cache.size())
        assertSame(entry, cache.get(1L, address))
    }

    private fun callsSent(given: Boolean, refused: Boolean = false, startScript: Boolean = true, script: Boolean = true): List<String> {
        val raw = JSONObject().put("generichide", true).put("script_calls", calls("removeAttr", "setLocalStorageItem", "setSessionStorageItem"))
        if (script) raw.put("script", "run()")
        val a = UrlAnswer(shaped(raw), stylesGiven = given, notYet = false, scriptsRefused = refused)
        val sent = JSONObject(CosmeticBridge.worldReply(a, startScript)).getJSONArray("script_calls")
        return List(sent.length()) { sent.getJSONObject(it).getString("name") }
    }

    // The page's own scriptlets ran before anything of the page did. A second run would take away what it has written since.
    @Test fun aStorageRuleRunsInOneOfTheTwoWorldsOnly() {
        val all = listOf("removeAttr", "setLocalStorageItem", "setSessionStorageItem")
        assertEquals(listOf("removeAttr"), callsSent(given = true))
        assertEquals("the page's policy stopped them", all, callsSent(given = true, refused = true))
        assertEquals("the start script got no answer", all, callsSent(given = false))
        assertEquals("they were over the cap", all, callsSent(given = true, script = false))
        assertEquals("there is no start script", all, callsSent(given = true, startScript = false))
        val only = shaped(JSONObject().put("generichide", true).put("script", "run()").put("script_calls", calls("setLocalStorageItem")))
        assertFalse(JSONObject(CosmeticBridge.worldReply(UrlAnswer(only, stylesGiven = true, notYet = false), startScript = true)).has("script_calls"))
    }

    // A blank frame sends its page's address. Whether it got anything itself isn't known: with a sandbox no start script ran in
    // it. It shares the page's storage, so the storage rules have nothing to do there.
    @Test fun aBlankFrameGetsTheStylesOfItsPageAndNoStorageCalls() {
        val entry = shaped(
            JSONObject().put("hide", JSONArray(listOf(".ad"))).put("generichide", true).put("script", "run()")
                .put("script_calls", calls("setLocalStorageItem", "removeAttr")),
        )
        for (refused in listOf(false, true)) {
            val a = JSONObject(CosmeticBridge.worldReply(UrlAnswer(entry, stylesGiven = true, notYet = false, scriptsRefused = refused), startScript = true, borrowed = true))
            assertEquals(".ad", a.getJSONArray("css").getString(0))
            assertEquals(1, a.getJSONArray("script_calls").length())
            assertEquals("removeAttr", a.getJSONArray("script_calls").getJSONObject(0).getString("name"))
            assertFalse(a.has("script"))
        }
    }

    // A site was switched off, or its page's policy stopped the scriptlets. After a reload with neither, the page's own
    // scriptlets run, and a note from before would have the isolated world run the storage rules a second time.
    @Test fun aPageThatLoadsAgainBeginsANewNote() {
        val given = GivenStyles(max = 4)
        given.note(1L, address, false, newPage = true)
        assertFalse(given.has(1L, address))
        given.note(1L, address, true, newPage = true)
        assertTrue(given.has(1L, address))
        given.refused(1L, address)
        given.note(1L, address, true, newPage = true)
        assertFalse(given.wasRefused(1L, address))
        assertTrue(given.has(1L, address))
        // A frame in the page only adds to its note.
        given.note(1L, address, false)
        given.note(1L, address, true)
        assertFalse(given.has(1L, address))
    }

    // Two frames with one address: the second one's question can come between the first one's refusal and its isolated world.
    @Test fun aRefusalIsNotedUntilTheEngineChanges() {
        val given = GivenStyles(max = 4)
        // Any page can call this for any address. Only one the start script asked for has a note, so there is nothing to fill.
        given.refused(1L, address)
        assertFalse(given.wasRefused(1L, address))
        given.note(1L, address, true)
        assertFalse(given.wasRefused(1L, address))
        given.refused(1L, address)
        given.note(1L, address, true)
        assertTrue(given.wasRefused(1L, address))
        assertTrue(given.has(1L, address))
        given.note(2L, address, true)
        assertFalse(given.wasRefused(2L, address))
        given.refused(1L, address)
        assertFalse(given.wasRefused(2L, address))
    }

    // The top frame is the page. Any other frame goes by the page around it, so an ad on a site that is switched off is left
    // alone too.
    @Test fun theSitesSwitchHoldsForEveryFrame() {
        val off = BridgePage("shop.example", "https", privatePage = false) { it != "shop.example" }
        assertFalse(CosmeticBridge.isOn(off, top = false, ownHost = "ads.example"))
        assertFalse(CosmeticBridge.isOn(off, top = true, ownHost = "shop.example"))
        assertTrue(CosmeticBridge.isOn(off, top = true, ownHost = "news.example"))
        val on = BridgePage("shop.example", "https", privatePage = false) { true }
        assertTrue(CosmeticBridge.isOn(on, top = false, ownHost = null))
        // No site: a page that is about:blank itself, and the frames in it.
        val blank = BridgePage(null, "https", privatePage = false) { true }
        assertFalse(CosmeticBridge.isOn(blank, top = true, ownHost = null))
        assertFalse(CosmeticBridge.isOn(blank, top = false, ownHost = "ads.example"))
    }

    // A new tab holds no page until the page's start reaches the view, and the page's first frames can ask before that. "Off"
    // would leave them without checks for good: nobody asks a second time after that answer.
    @Test fun aFrameThatAsksBeforeTheViewHoldsAPageIsToAskAgain() {
        fun tab(noPage: Boolean, mainSwitch: Boolean = true) =
            BridgePage(null, "https", privatePage = false, noPage = noPage) { mainSwitch }
        assertTrue(CosmeticBridge.tooEarly(tab(noPage = true), top = false, ownHost = "ads.example"))
        assertTrue("a page reached in a way nobody reported", CosmeticBridge.tooEarly(tab(noPage = true), top = true, ownHost = null))
        assertFalse("its own site is known", CosmeticBridge.tooEarly(tab(noPage = true), top = true, ownHost = "shop.example"))
        assertFalse("about:blank is a page", CosmeticBridge.tooEarly(tab(noPage = false), top = false, ownHost = "ads.example"))
        assertFalse("blocking is off everywhere", CosmeticBridge.tooEarly(tab(noPage = true, mainSwitch = false), top = false, ownHost = "ads.example"))
        // A data: frame then too. A top page like that never gets anything, so it need not ask again.
        assertTrue(CosmeticBridge.noAddress(tab(noPage = true), top = false).notYet)
        assertFalse(CosmeticBridge.noAddress(tab(noPage = false), top = false).notYet)
        assertFalse(CosmeticBridge.noAddress(tab(noPage = true), top = true).notYet)
    }

    // A data: frame belongs to no site. It gets no rules, but its sockets are checked, and not when blocking is off.
    @Test fun aFrameWithNoAddressGetsOnlyItsChecks() {
        fun page(blocking: Boolean) = BridgePage("shop.example", "https", privatePage = false) { blocking }
        val a = CosmeticBridge.noAddress(page(blocking = true), top = false)
        assertEquals(CosmeticBridge.CHECKS_ONLY, CosmeticBridge.startReply(a))
        assertFalse(JSONObject(CosmeticBridge.worldReply(a, startScript = true)).has("again"))
        assertEquals(CosmeticBridge.EMPTY, CosmeticBridge.startReply(CosmeticBridge.noAddress(page(blocking = false), top = false)))
        assertEquals(CosmeticBridge.EMPTY, CosmeticBridge.startReply(CosmeticBridge.noAddress(page(blocking = true), top = true)))
    }

    @Test fun stylesCountAsGivenOnlyFromTheSameEngine() {
        val given = GivenStyles(max = 4)
        assertFalse(given.has(1L, address))
        given.note(1L, address, true)
        assertTrue(given.has(1L, address))
        // The lists changed between the two questions: the new ones' styles are still to come.
        assertFalse(given.has(2L, address))
    }

    // Two frames with one address: the second one's empty answer must not hide behind the first one's styles.
    @Test fun aFrameThatGotNothingCountsForItsAddressUntilTheEngineChanges() {
        val given = GivenStyles(max = 4)
        given.note(1L, address, true)
        given.note(1L, address, false)
        assertFalse(given.has(1L, address))
        given.note(1L, address, true)
        assertFalse(given.has(1L, address))
        given.note(2L, address, true)
        assertTrue(given.has(2L, address))
    }

    @Test fun anAddressThatFellOutCountsAsNotGiven() {
        val given = GivenStyles(max = 2)
        given.note(1L, "a", true)
        given.note(1L, "b", true)
        given.note(1L, "a", true)
        given.note(1L, "c", true)
        assertTrue(given.has(1L, "a"))
        assertFalse(given.has(1L, "b"))
    }

    @Test fun whatWasGivenToAPrivatePageGoesWithIt() {
        val caches = ReplyCaches()
        caches.of(privatePage = true).given.note(1L, address, true)
        assertFalse(caches.of(privatePage = false).given.has(1L, address))
        caches.dropPrivate()
        assertFalse(caches.of(privatePage = true).given.has(1L, address))
    }

    // The line for testers must come for a normal page also when a private one asked for the address first, and never for
    // the private one.
    @Test fun aScriptOverItsCapIsReportedForNormalPagesOnly() {
        val dropped = ArrayList<String>()
        fun page(privatePage: Boolean) = BridgePage("shop.example", "https", privatePage) { true }
        val bridge = CosmeticBridge(page = { page(false) }, onTruncated = { kind, _, _ -> dropped.add(kind) })
        val raw = JSONObject().put("script", "x".repeat(CosmeticBridge.MAX_SCRIPT_CHARS + 1))
        assertFalse(JSONObject(bridge.shape(raw, page(true)).fullJson()).has("script"))
        assertEquals(emptyList<String>(), dropped)
        assertFalse(JSONObject(bridge.shape(raw, page(false)).fullJson()).has("script"))
        assertEquals(listOf("script"), dropped)
    }

    // A cached answer comes back faster than a fresh one, and any page may ask for any address: a page that shares a cache
    // with other tabs can time what was opened in them.
    @Test fun aPageNeverFindsWhatAPrivatePageAskedFor() {
        val caches = ReplyCaches()
        caches.of(privatePage = true).put(1L, address, CosmeticFragments.EMPTY)
        assertNull(caches.of(privatePage = false).get(1L, address))
        assertSame(CosmeticFragments.EMPTY, caches.of(privatePage = true).get(1L, address))
    }

    @Test fun aPrivatePageNeverFindsWhatANormalPageAskedFor() {
        val caches = ReplyCaches()
        caches.of(privatePage = false).put(1L, address, CosmeticFragments.EMPTY)
        assertNull(caches.of(privatePage = true).get(1L, address))
    }

    @Test fun aTabNeverFindsWhatAnotherTabAskedFor() {
        ReplyCaches().of(privatePage = false).put(1L, address, CosmeticFragments.EMPTY)
        assertNull(ReplyCaches().of(privatePage = false).get(1L, address))
    }

    @Test fun queuedPrivateQuestionsKeepTheOriginalPageAndRetiredCache() {
        val caches = ReplyCaches()
        val page = BridgePage("private.example", "https", true) { true }
        val queued = WorldQuestion(page, caches)
        val original = caches.of(true)
        caches.dropPrivate()
        val next = WorldQuestion(BridgePage("normal.example", "https", false) { true }, caches)
        queued.cache.put(1L, address, CosmeticFragments.EMPTY)
        assertSame(page, queued.asker)
        assertSame(original, queued.cache)
        assertNull(next.cache.get(1L, address))
        assertNull(caches.of(true).get(1L, address))
    }

    @Test fun privateAnswersGoWithTheirPageAndALateOneDoesNotComeBack() {
        val caches = ReplyCaches()
        val asked = caches.of(privatePage = true)
        asked.put(1L, address, CosmeticFragments.EMPTY)
        caches.of(privatePage = false).put(1L, "https://news.example/", CosmeticFragments.EMPTY)
        caches.dropPrivate()
        // A question that was under way when the page went still holds the old cache.
        asked.put(1L, address, CosmeticFragments.EMPTY)
        assertNull(caches.of(privatePage = true).get(1L, address))
        assertNull(caches.of(privatePage = false).get(1L, address))
        assertSame(CosmeticFragments.EMPTY, caches.of(privatePage = false).get(1L, "https://news.example/"))
    }

    @Test fun samePageAndWorldOnlyComputeOnceAndPathsStaySeparate() {
        val cache = CosmeticCache(4, 10_000)
        var calls = 0
        fun get(path: String) = cache.lookup(1, path) {
            calls++
            val entry = sampleFragments(css = """["$path"]""")
            cache.put(1, path, entry)
            entry
        }
        assertEquals("""["/first"]""", get("/first")?.css)
        assertEquals("""["/first"]""", get("/first")?.css)
        assertEquals("""["/second"]""", get("/second")?.css)
        assertEquals(2, calls)
    }

    @Test fun cacheSeparatesSerialsAndIgnoresStaleWrites() {
        val cache = CosmeticCache(maxSize = 4, maxChars = 100L)
        val first = sampleFragments(css = """[".a"]""")
        cache.put(1L, "https://site.example/", first)
        assertSame(first, cache.get(1L, "https://site.example/"))

        // Moving to serial 2 clears serial 1 entries and drops late writes for serial 1.
        assertNull(cache.get(2L, "https://site.example/"))
        assertEquals(0, cache.size())
        cache.put(1L, "https://stale.example/", sampleFragments(css = """[".old"]"""))
        assertEquals(0, cache.size())
        assertNull(cache.get(1L, "https://stale.example/"))

        val second = sampleFragments(css = """[".b"]""")
        cache.put(2L, "https://site.example/", second)
        assertSame(second, cache.get(2L, "https://site.example/"))
    }

    @Test fun cacheEnforcesSizeAndCharBoundsLru() {
        // Each entry has css (6 chars) + procedural ("[]", 2) + exceptions ("[]", 2) = 10 chars.
        val cache = CosmeticCache(maxSize = 3, maxChars = 24L)
        val a = sampleFragments(css = """[".a"]""")
        val b = sampleFragments(css = """[".b"]""")
        val c = sampleFragments(css = """[".c"]""")
        assertEquals(10L, a.length)
        cache.put(1L, "a", a)
        cache.put(1L, "b", b)
        assertSame(a, cache.get(1L, "a")) // a becomes MRU, b is LRU
        cache.put(1L, "c", c) // total 30 > 24 -> evicts b
        assertSame(a, cache.get(1L, "a"))
        assertNull(cache.get(1L, "b"))
        assertSame(c, cache.get(1L, "c"))
        assertEquals(20L, cache.chars())

        // Entries larger than maxChars are not stored and do not evict existing entries.
        val huge = sampleFragments(css = """["0123456789abcdefghijk"]""")
        cache.put(1L, "huge", huge)
        assertNull(cache.get(1L, "huge"))
        assertSame(a, cache.get(1L, "a"))
    }
}
