package com.maglev.engine.videosites

import com.maglev.engine.WithEnglishTexts
import com.maglev.engine.videosites.signin.Cookie
import com.maglev.engine.videosites.signin.SignInCookies
import com.maglev.engine.videosites.signin.SignInSites
import com.maglev.engine.videosites.signin.SignInSource
import com.maglev.engine.videosites.signin.SignInStore
import java.io.File
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.rules.TemporaryFolder
import org.junit.Test

class VideoSitesTest : WithEnglishTexts() {
    @Test fun aReadAheadOrProbeRequiresItsOriginalRunAndEntryState() {
        val dir = workTmp.newFolder("reader-claim")
        val store = WorkStore(syncFd = {})
        val entry = JSONObject().put("id", "a").put("result", "waiting")
        val q = JSONObject().put("id", "q").put("kind", "queue").put("state", "running")
            .put("entries", JSONArray().put(entry)).put("cleanupRun", "run1")
        store.putMemory(dir, q)
        assertTrue(store.matchesEntry(dir, "q", "a", "run1", "waiting"))
        assertFalse(store.matchesEntry(dir, "q", "b", "run1", "waiting"))
        assertFalse(store.matchesEntry(dir, "q", "a", "run2", "waiting"))
        assertFalse(store.matchesEntry(dir, "q", "a", "run1", "adding"))
        entry.put("result", "adding")
        store.putMemory(dir, q)
        assertTrue(store.matchesEntry(dir, "q", "a", "run1", "adding"))
        store.putMemory(dir, q.put("state", "stopped"))
        assertFalse(store.matchesEntry(dir, "q", "a", "run1", "adding"))
    }

    @Test fun transfersReusesOnlyUnchangedQueueProjections() {
        val dir = workTmp.newFolder("projection")
        val store = WorkStore(syncFd = {})
        val queue = JSONObject().put("id", "queue").put("kind", "queue").put("state", "running")
            .put("entries", JSONArray()).put("createdAt", 2).put("accountGrantRun", "run1")
        val job = JSONObject().put("id", "job").put("kind", "job").put("state", "waiting").put("createdAt", 1)
        store.putMemory(dir, queue)
        store.putMemory(dir, job)
        assertTrue(store.isRunning(dir, "queue"))
        val initial = store.listRows(dir)
        assertEquals(listOf("job", "queue"), initial.map { it.id })
        assertTrue(initial[1] === store.listRows(dir)[1])
        assertEquals(mapOf("queue" to "run1"), store.liveAccountRuns(dir, setOf("job", "queue"), setOf("running")))
        store.putMemory(dir, queue.put("state", "stopped").put("accountGrantRun", "run2"))
        assertFalse(store.isRunning(dir, "queue"))
        val updated = store.listRows(dir)
        assertTrue(initial[0] === updated[0])
        assertEquals("running", initial[1].state)
        assertEquals("stopped", updated[1].state)
        assertTrue(store.liveAccountRuns(dir, setOf("queue"), setOf("running")).isEmpty())
        store.delete(dir, "queue")
        assertEquals(listOf("job"), store.listRows(dir).map { it.id })
    }

    @Test fun privatePlaylistErrorsPreserveTheSignInDetails() {
        val ordinary = VideoSites.VideoSitesException("SITE_NEEDS_LOGIN", "Sign in", "example.org", "browser")
        val hidden = VideoSites.VideoSitesException("SITE_NEEDS_LOGIN", "Sign in", "example.org", "browser", privateRead = true)
        assertFalse(ordinary.details().containsKey("private_read"))
        assertEquals(ordinary.details() + ("private_read" to true), hidden.details())
    }

    @Test fun cleanupRetryTicketsCannotOutliveTheirRun() {
        val gate = QueueCloseRetryGate()
        val first = gate.arm("q")
        val pending = java.util.concurrent.CompletableFuture<Unit>()
        first.future = pending
        gate.cancel("q")
        assertTrue(pending.isCancelled)
        val second = gate.arm("q")
        assertFalse(gate.take("q", first))
        assertTrue(gate.take("q", second))
        assertFalse(gate.take("q", second))
        val other = gate.arm("q")
        gate.cancel("q")
        assertFalse(gate.take("q", other))
    }

    @Test fun queueCleanupDoesNotCatchFatalErrors() {
        var retried = false
        try {
            PlaylistQueue.attemptClose({ throw AssertionError("fatal") }) { retried = true }
            throw AssertionError("fatal error was swallowed")
        } catch (e: AssertionError) {
            assertEquals("fatal", e.message)
        }
        assertFalse(retried)
    }

    @Test fun unknownQueueGrantKeepsStopAvailable() {
        assertTrue(VideoWork.mayUseAccount(true, false) { throw java.io.IOException("synthetic failure") })
        assertTrue(VideoWork.mayUseAccount(true, false) { true })
        assertFalse(VideoWork.mayUseAccount(true, false) { false })
        assertFalse(VideoWork.mayUseAccount(false, false) { throw AssertionError("not queried") })
        assertFalse(VideoWork.mayUseAccount(true, true) { throw AssertionError("not queried") })
    }

    @Test fun aFailedQueueCleanupDoesNotBlockOtherQueuesAndCanRetry() {
        var attempts = 0
        var scheduled: (() -> Unit)? = null
        var otherRan = false
        var cleaned = false
        val cleanup = {
            attempts++
            if (attempts == 1) throw java.io.IOException("synthetic failure")
            cleaned = true
        }
        assertFalse(PlaylistQueue.attemptClose(cleanup) { scheduled = { cleanup() } })
        otherRan = true
        assertTrue(otherRan)
        assertFalse(cleaned)
        assertTrue(scheduled != null)
        scheduled!!()
        assertTrue(cleaned)
        assertEquals(2, attempts)
        scheduled = null
        assertTrue(PlaylistQueue.attemptClose(cleanup) { scheduled = { cleanup() } })
        assertNull(scheduled)
    }

    private val privateLink = "https://example.test/one"
    private val completedAccount = VideoSites.Answer("{}", VideoSites.SignInUse(true, "example.test", "browser", false))

    @Test fun completedPrivateOptionsTakeExactlyOneAnswerAtItsOriginalAge() {
        val handoffs = VideoSites.CompletedPrivateAnswers()
        val holder = handoffs.issue(privateLink, completedAccount, 100, 200)!!
        val taken = handoffs.take(holder, privateLink, true, 250)!!
        assertEquals(100L, taken.readAt)
        assertTrue(taken.answer === completedAccount)
        assertNull(handoffs.take(holder, privateLink, true, 250))
    }

    @Test fun aCompletedAnswerRequiresAnAccountAndTheSamePrivateOptionsLink() {
        val handoffs = VideoSites.CompletedPrivateAnswers()
        val ordinary = VideoSites.Answer("{}", VideoSites.SignInUse(false, "example.test", null, false))
        assertNull(handoffs.issue(privateLink, ordinary, 100, 200))
        for ((link, privateOptions) in listOf("https://example.test/two" to true, privateLink to false)) {
            val holder = handoffs.issue(privateLink, completedAccount, 100, 200)!!
            assertNull(handoffs.take(holder, link, privateOptions, 250))
            assertNull(handoffs.take(holder, privateLink, true, 250))
        }
    }

    @Test fun aCompletedAnswerExpiresAndCanBeCancelled() {
        val handoffs = VideoSites.CompletedPrivateAnswers()
        val expiry = VideoJobs.READ_LIMIT_MS
        val timed = handoffs.issue(privateLink, completedAccount, 100, 200)!!
        assertNull(handoffs.take(timed, privateLink, true, 200 + expiry))
        val stale = handoffs.issue(privateLink, completedAccount, 100, VideoSites.FRESH_MS)!!
        assertNull(handoffs.take(stale, privateLink, true, 100 + VideoSites.FRESH_MS))
        assertNull(handoffs.issue(privateLink, completedAccount, 100, 100 + VideoSites.FRESH_MS))
        val cancelled = handoffs.issue(privateLink, completedAccount, 100, 200)!!
        assertTrue(handoffs.discard(cancelled))
        assertNull(handoffs.take(cancelled, privateLink, true, 250))
    }

    @Test fun completionBeforeTheHandoffCanBePromotedOnce() {
        val handoffs = VideoSites.CompletedPrivateAnswers()
        handoffs.stageCard("card", privateLink, completedAccount, 100)
        val holder = handoffs.promoteCard("card", privateLink, 200)!!
        assertNull(handoffs.promoteCard("card", privateLink, 201))
        assertNull(VideoSites.CompletedPrivateAnswers().take(holder, privateLink, true, 250))
        assertEquals(100L, handoffs.take(holder, privateLink, true, 250)?.readAt)
        handoffs.stageCard("cancelled", privateLink, completedAccount, 300)
        assertTrue(handoffs.discard("cancelled"))
        assertNull(handoffs.promoteCard("cancelled", privateLink, 301))
    }

    @Test fun optionsCanStartAnExplicitReadOnlyOnceForTheSamePrivateLink() {
        val handoffs = VideoSites.CompletedPrivateAnswers()
        val now = 100L
        val token = handoffs.issueStartup(privateLink, now)!!
        val taken = handoffs.take(token, privateLink, true, now + 1)!!
        assertNull(taken.answer)
        assertNull(handoffs.take(token, privateLink, true, now + 2))

        for ((link, privateOptions) in listOf("https://example.test/two" to true, privateLink to false)) {
            val wrong = handoffs.issueStartup(privateLink, now)!!
            assertNull(handoffs.take(wrong, link, privateOptions, now + 1))
            assertNull(handoffs.take(wrong, privateLink, true, now + 2))
        }
    }

    @Test fun startupTokensExpireAndAreForgottenAfterCancelOrRestart() {
        val handoffs = VideoSites.CompletedPrivateAnswers()
        val token = handoffs.issueStartup(privateLink, 100)!!
        assertNull(handoffs.take(token, privateLink, true, 100 + VideoJobs.READ_LIMIT_MS))
        val cancelled = handoffs.issueStartup(privateLink, 200)!!
        assertTrue(handoffs.discard(cancelled))
        assertNull(handoffs.take(cancelled, privateLink, true, 201))
        val restarted = handoffs.issueStartup(privateLink, 300)!!
        assertNull(VideoSites.CompletedPrivateAnswers().take(restarted, privateLink, true, 301))
    }

    @Test fun onlyAFreshCompletedCardAnswerProvesAJobChoiceForTheLink() {
        val handoffs = VideoSites.CompletedPrivateAnswers()
        handoffs.stageCard("card", privateLink, completedAccount, 100)
        assertTrue(handoffs.hasCard("card", privateLink, 200))
        assertFalse(handoffs.hasCard("card", "https://example.test/two", 200))
        assertFalse(handoffs.hasCard("card", privateLink, 100 + VideoSites.FRESH_MS))
        handoffs.discard("card")
        assertFalse(handoffs.hasCard("card", privateLink, 200))
    }

    @Test fun onePageSpelledTwoWaysIsOnePage() {
        val watch = VideoWork.PageLink("https://www.youtube.com/watch?v=abc123")
        assertTrue(watch.matches("https://youtu.be/abc123?si=XyZ"))
        assertTrue(watch.matches("https://music.youtube.com/watch?v=abc123&feature=share"))
        assertTrue(watch.matches("https://m.youtube.com/watch?v=abc123&list=PL1&index=3"))
        assertFalse(watch.matches("https://www.youtube.com/watch?v=other"))
        val track = VideoWork.PageLink("https://soundcloud.com/forss/flickermood")
        assertTrue(track.matches("https://soundcloud.com/forss/flickermood?in=forss/sets/soulhack"))
        assertTrue(track.matches("https://soundcloud.com/forss/flickermood/"))
        assertFalse(track.matches("https://soundcloud.com/forss/soulhack"))
        assertFalse(VideoWork.PageLink("https://vimeo.com/1?id=2").matches("https://vimeo.com/1?id=3"))
    }

    @Test fun aFailedOrRemovedDownloadIsNotAlreadyInMaglev() {
        val link = VideoWork.PageLink("https://soundcloud.com/forss/flickermood")
        fun row(state: String, sound: Boolean = true) = mapOf<String, Any?>("page_url" to link.url, "state" to state, "sound" to sound)
        for (state in listOf("finished", "downloading", "paused", "queued", "verifying", "needs_link")) {
            assertTrue(state, PlaylistQueue.copyInMaglev(listOf(row(state)), link, sound = true))
        }
        // Adding the playlist again is how a failed video is got back: it is added anew.
        assertFalse(PlaylistQueue.copyInMaglev(listOf(row("error")), link, sound = true))
        assertFalse(PlaylistQueue.copyInMaglev(listOf(row("gone")), link, sound = true))
        // The other kind (the video of a page whose sound is there) is a new add.
        assertFalse(PlaylistQueue.copyInMaglev(listOf(row("finished", sound = true)), link, sound = false))
    }

    @Test fun anAnonymousYoutubeReadWithTheEngineLeavesOutTheSlowTvClient() {
        val opt = "youtube:player_client=default,-tv_samsung"
        for (url in listOf(
            "https://www.youtube.com/watch?v=abc",
            "https://youtu.be/abc",
            "https://music.youtube.com/watch?v=abc",
            "https://www.youtube.com/shorts/abc",
            "https://www.youtube-nocookie.com/embed/abc",
        )) {
            assertEquals(url, opt, VideoSites.playerClientOption(url, signedIn = false, engine = true))
            // Signed in, or no working engine: yt-dlp's own default list.
            assertNull(url, VideoSites.playerClientOption(url, signedIn = true, engine = true))
            assertNull(url, VideoSites.playerClientOption(url, signedIn = false, engine = false))
        }
        assertNull(VideoSites.playerClientOption("https://vimeo.com/123", signedIn = false, engine = true))
    }

    @Test fun onlyAnUnclearFailureAsksEveryYoutubeClient() {
        assertTrue(VideoSites.retriesWithAllClients(VideoSites.FAILED, "ERROR: [youtube] abc: Requested format is not available"))
        assertTrue(VideoSites.retriesWithAllClients(VideoSites.NO_VIDEO, null))
        for (code in listOf(
            VideoSites.NEEDS_LOGIN, VideoSites.MAY_NEED_LOGIN, VideoSites.RATE_LIMITED, VideoSites.VIDEO_UNAVAILABLE,
            VideoSites.CANCELLED, VideoSites.PROTECTED, VideoSites.UPCOMING, VideoSites.NETWORK, VideoSites.NOT_SUPPORTED,
        )) {
            assertFalse(code, VideoSites.retriesWithAllClients(code, null))
        }
        for (message in listOf(
            "ERROR: Unable to download API page: HTTP Error 429: Too Many Requests",
            "ERROR: [youtube] abc: This content isn't available, the session has been rate-limited",
        )) {
            assertFalse(message, VideoSites.retriesWithAllClients(VideoSites.FAILED, message))
        }
        // A run can give a low answer and say only in a warning that the site limits it.
        assertTrue(VideoSites.saysLimited("WARNING: [youtube] abc: Unable to download API page: HTTP Error 429: Too Many Requests"))
        assertFalse(VideoSites.saysLimited("WARNING: [youtube] abc: Some formats may be missing"))
        assertFalse(VideoSites.saysLimited(null))
    }

    @Test fun aSecondYoutubeRunEndsBeforeTheReadsTimeLimit() {
        for (limit in listOf(VideoJobs.READ_LIMIT_MS, PlaylistQueue.ENTRY_LIMIT_MS)) {
            val time = VideoSites.secondRunTime(limit)
            assertTrue("$limit", time != null && time > 0 && time < limit)
        }
        assertEquals(15_000L, VideoSites.secondRunTime(20_000))
        for (left in listOf(19_999L, 5_000L, 0L, -1L)) assertNull("$left", VideoSites.secondRunTime(left))
    }

    @Test fun aYoutubeAnswerWithNothingAbove360pIsThin() {
        fun answer(vararg formats: String) = org.json.JSONObject("""{"formats":[${formats.joinToString(",")}]}""")
        val sound = """{"vcodec":"none","acodec":"opus"}"""
        val muxed = """{"vcodec":"avc1","width":640,"height":360}"""
        assertTrue(VideoSites.nothingAbove360p(org.json.JSONObject("{}")))
        assertTrue(VideoSites.nothingAbove360p(answer(sound, muxed)))
        assertTrue(VideoSites.nothingAbove360p(answer(sound, """{"vcodec":"avc1","width":360,"height":640}""")))
        assertFalse(VideoSites.nothingAbove360p(answer(muxed, """{"vcodec":"vp9","width":854,"height":480}""")))
    }

    @Test fun aBrowserCookiesFileIndexesItsDottedDomains() {
        val tab = "\t"
        val text = "# Netscape HTTP Cookie File\n" +
            ".youtube.com${tab}TRUE${tab}/${tab}TRUE${tab}0${tab}SID${tab}x\n" +
            "#HttpOnly_.google.com${tab}TRUE${tab}/${tab}TRUE${tab}0${tab}HSID${tab}y\n" +
            "example.org${tab}FALSE${tab}/${tab}FALSE${tab}0${tab}a${tab}b\n"
        val sites = SignInStore.parseNetscape(text, 0).cookies.mapNotNull { SignInSites.siteOf(it.domain) }.distinct().sorted()
        assertEquals(listOf("example.org", "google.com", "youtube.com"), sites)
        assertEquals("youtube.com", SignInSites.siteOf(".youtube.com"))
    }

    private fun cookie(name: String, value: String, domain: String = ".instagram.com", expires: Long = 4_000_000_000L) =
        Cookie(domain, "/", name, value, expires, secure = true, httpOnly = true)

    @Test fun instagramIsSignedInByItsSessionCookie() {
        assertEquals("sessionid", SignInSites.loginCookieName("instagram.com"))
        assertNull(SignInSites.loginCookieName("vimeo.com"))
        assertTrue(SignInSites.extraUrls("instagram.com").contains("https://i.instagram.com/"))
        assertTrue(SignInCookies.urlsFor("instagram.com", "https://www.instagram.com/reel/abc/").contains("https://i.instagram.com/"))
        assertEquals(setOf("sessionid", "ds_user_id"), SignInSites.authCookieNames("instagram.com"))
        assertTrue(SignInCookies.hasLoginCookie(listOf(cookie("csrftoken", "a"), cookie("sessionid", "abc")), "instagram.com"))
        assertFalse(SignInCookies.hasLoginCookie(listOf(cookie("csrftoken", "a"), cookie("sessionid", "")), "instagram.com"))
        assertFalse(SignInCookies.hasLoginCookie(listOf(cookie("sessionid", "abc", domain = ".example.org")), "instagram.com"))
        assertEquals(true, SignInCookies.signedInDirect(listOf(cookie("sessionid", "abc")), "instagram.com"))
        assertEquals(false, SignInCookies.signedInDirect(listOf(cookie("csrftoken", "a")), "instagram.com"))
        assertNull(SignInCookies.signedInDirect(listOf(cookie("a", "b", domain = ".vimeo.com")), "vimeo.com"))
    }

    @Test fun aRewrittenCookieThatIsNotAnAuthCookieDoesNotCount() {
        // vimeo.com has no known auth cookie names: a bot-check or session-tracker cookie refreshing is not a sign-in.
        val old = cookie("__cf_bm", "one", domain = ".vimeo.com")
        val before = SignInCookies.noteOf(listOf(old))
        assertFalse(SignInCookies.signedInSince(before, listOf(old), "vimeo.com"))
        assertFalse(SignInCookies.signedInSince(before, listOf(old.copy(value = "two")), "vimeo.com"))
        // The note never holds the value itself.
        assertFalse(before.keys.any { it.contains("one") } || before.values.any { it.contains("one") })
        // A site with auth names ignores a rewritten cookie that isn't one of them.
        val csrf = cookie("csrftoken", "a")
        assertFalse(SignInCookies.signedInSince(SignInCookies.noteOf(listOf(csrf)), listOf(csrf.copy(value = "b")), "instagram.com"))
    }

    @Test fun aRewrittenAuthCookieCountsAsANewSignIn() {
        val old = cookie("sessionid", "one")
        val before = SignInCookies.noteOf(listOf(old))
        // Same name, same value: the old session, not a sign-in.
        assertFalse(SignInCookies.signedInSince(before, listOf(old), "instagram.com"))
        assertFalse(SignInCookies.loginCookieChanged(before, listOf(old), "instagram.com"))
        // Same name, new value: the sign-in rewrote it.
        assertTrue(SignInCookies.signedInSince(before, listOf(old.copy(value = "two")), "instagram.com"))
        assertTrue(SignInCookies.loginCookieChanged(before, listOf(old.copy(value = "two")), "instagram.com"))
        assertTrue(SignInCookies.loginCookieChanged(emptyMap(), listOf(old), "instagram.com"))
    }

    @Test fun unsupportedSite() =
        assertEquals(VideoSites.NOT_SUPPORTED, VideoSites.classify("ERROR: Unsupported URL: https://a.test/x").code)

    @Test fun loginNeeded() {
        assertEquals(VideoSites.NEEDS_LOGIN, VideoSites.classify("ERROR: Sign in to confirm you are not a bot").code)
        assertEquals(VideoSites.NEEDS_LOGIN, VideoSites.classify("rate-limit reached or login required").code)
    }

    @Test fun siteBlockingTheReader() {
        val bandcamp = "ERROR: [Bandcamp] explore-be-curious: The extractor is attempting impersonation, but no impersonate target is available. See  https://github.com/yt-dlp/yt-dlp#impersonation  for information on installing the required dependencies"
        assertEquals(VideoSites.BLOCKS_READER, VideoSites.classify(bandcamp).code)
        assertEquals(VideoSites.BLOCKS_READER, VideoSites.classify("ERROR: [Bandcamp] x: Got client challenge webpage response with chrome").code)
        // A page named after impersonators is not a blocked reader, and a removed video stays removed.
        assertEquals(VideoSites.FAILED, VideoSites.classify("ERROR: [Bandcamp] the-impersonators: Unable to download webpage: HTTP Error 500").code)
        assertEquals(VideoSites.VIDEO_UNAVAILABLE, VideoSites.classify("ERROR: [Bandcamp] x: This video is unavailable. The extractor is attempting impersonation").code)
        assertEquals(VideoSites.BLOCKS_READER, VideoSites.classify("ERROR: [generic] x: Got HTTP Error 403 caused by Cloudflare anti-bot challenge; try again with --extractor-args generic:impersonate").code)
        // A warning about impersonation says nothing about this read's error.
        assertEquals(VideoSites.FAILED, VideoSites.classify("WARNING: The extractor is attempting impersonation\nERROR: HTTP Error 500").code)
    }

    @Test fun anythingElseFails() {
        assertEquals(VideoSites.FAILED, VideoSites.classify("HTTP Error 500").code)
        assertEquals(VideoSites.FAILED, VideoSites.classify(null).code)
    }

    @Test fun trimKeepsOnlyWhatTheAppNeeds() {
        val raw = JSONObject(
            """{"title":"T","thumbnail":null,"duration":5,"uploader":"x","description":"long text",
               "formats":[{"format_id":"1","url":"https://a.test/1","ext":"mp4","fragments":[1,2],"height":720}]}""",
        )
        val out = VideoSites.trim(raw)
        assertEquals("T", out.getString("title"))
        assertFalse(out.has("thumbnail"))
        assertEquals("x", out.getString("uploader"))
        // Kept, cut short, for the saved video's description tag.
        assertEquals("long text", out.getString("description"))
        val f = out.getJSONArray("formats").getJSONObject(0)
        assertEquals(720, f.getInt("height"))
        assertFalse(f.has("fragments"))
    }

    private val oneAddress = JSONObject(File("../../../scripts/fixtures/video-sites/one-address.json").readText())

    /** JSON as maps and lists, so two objects compare by what they hold and not by the order of their keys. */
    private fun plain(v: Any?): Any? = when (v) {
        is JSONObject -> v.keys().asSequence().associateWith { plain(v.get(it)) }
        is org.json.JSONArray -> (0 until v.length()).map { plain(v.get(it)) }
        is Number -> v.toDouble()
        else -> v
    }

    @Test fun oneAddressBecomesAListOfOne() {
        for (site in oneAddress.keys()) {
            val c = oneAddress.getJSONObject(site)
            val out = VideoSites.trim(JSONObject(c.getJSONObject("raw").toString()))
            assertEquals(site, plain(c.getJSONObject("read")), plain(out))
            assertEquals(site, null, VideoSites.checkReadable(out))
        }
    }

    @Test fun oneAddressInAListIsAVideoLikeAnyOther() {
        val raw = oneAddress.getJSONObject("nekohacker").getJSONObject("raw")
        assertEquals("1713", VideoSites.trim(raw, 2).getString("id"))
        assertFalse(VideoSites.requestedVideoMissing(raw, 2))
        assertTrue(VideoSites.requestedVideoMissing(raw, 3))
        val single = oneAddress.getJSONObject("tmz").getJSONObject("raw")
        assertFalse(VideoSites.requestedVideoMissing(single, 1))
        assertTrue(VideoSites.requestedVideoMissing(single, 2))
        // An entry with nothing to save is passed over for the first one with an address.
        val gap = JSONObject("""{"_type":"playlist","entries":[{"id":"a","title":"A"},{"id":"b","title":"B","url":"https://a.test/b.mp3","ext":"mp3","protocol":"https"}]}""")
        assertEquals("b", VideoSites.trim(gap).getString("id"))
    }

    @Test fun anAddressOfAnotherPageIsNoFile() {
        for (type in listOf("url", "url_transparent")) {
            val raw = JSONObject().put("_type", type).put("id", "1").put("title", "T").put("url", "https://other.test/watch/1")
            assertEquals(type, 0, VideoSites.trim(raw).getJSONArray("formats").length())
            val list = JSONObject().put("_type", "playlist").put("entries", org.json.JSONArray().put(raw))
            assertEquals(type, 0, VideoSites.trim(list).getJSONArray("formats").length())
        }
        // With a formats list, even an empty one, the top address is not a file of its own.
        assertEquals(0, VideoSites.trim(JSONObject("""{"url":"https://a.test/x.mp4","formats":[]}""")).getJSONArray("formats").length())
        assertEquals(1, VideoSites.trim(JSONObject("""{"url":"https://a.test/x.mp4","formats":[{"format_id":"1","url":"https://a.test/1.mp4"}]}""")).getJSONArray("formats").length())
    }

    @Test fun oneAddressGetsTheSameChecksAsAList() {
        fun one(extra: String) = JSONObject("""{"id":"1","title":"T","url":"https://a.test/1.mp3","ext":"mp3","protocol":"https"$extra}""")
        assertEquals(VideoSites.LIVE, VideoSites.checkReadable(VideoSites.trim(one(""","is_live":true""")))?.code)
        assertEquals(VideoSites.PROTECTED, VideoSites.checkReadable(VideoSites.trim(one(""","has_drm":true""")))?.code)
        assertEquals(null, VideoSites.checkReadable(VideoSites.trim(one(""))))
        val cookies = HashMap<String, String>()
        val out = VideoSites.trim(one(""","cookies":"a=b; Domain=.a.test; Path=/","http_headers":{"Referer":"https://a.test/","Cookie":"secret=1"}"""), null, cookies)
        assertEquals("a=b; Domain=.a.test; Path=/", cookies["https://a.test/1.mp3"])
        val f = out.getJSONArray("formats").getJSONObject(0)
        assertFalse(f.has("cookies") || out.has("cookies") || out.has("url"))
        assertEquals("https://a.test/", f.getJSONObject("http_headers").getString("Referer"))
        assertFalse(f.getJSONObject("http_headers").has("Cookie"))
    }

    // A TikTok format as yt-dlp lists it (yt-dlp issue 9997): the link is signed for the page's `tt_chain_token`.
    private val tiktokLink = "https://v16-webapp-prime.tiktok.com/video/tos/a/o1/?mime_type=video_mp4&expire=1716376898&signature=s&tk=tt_chain_token"
    private val tiktokCookies = "ttwid=1%7Cq%7C1716355292%7C2a; Domain=.tiktok.com; Path=/; Expires=1747459292; " +
        "tt_csrf_token=EtqF-2_to; Domain=.tiktok.com; Path=/; Secure; " +
        "tt_chain_token=\"BSDBkE2h7PtOZhqDhXONEg==\"; Domain=.tiktok.com; Path=/; Secure; Expires=1731907292"

    @Test fun trimLeavesTheCookiesOutButHandsThemOverByLink() {
        val raw = JSONObject().put("title", "T").put(
            "formats",
            org.json.JSONArray().put(JSONObject().put("format_id", "h264_540p").put("url", tiktokLink).put("cookies", tiktokCookies)),
        )
        val got = HashMap<String, String>()
        val out = VideoSites.trim(raw, null, got)
        assertFalse(out.getJSONArray("formats").getJSONObject(0).has("cookies"))
        assertEquals(tiktokCookies, got[tiktokLink])
    }

    @Test fun readCookiesGiveTheLinkHostEveryCookieUnquoted() {
        val c = ReadCookies.parse(tiktokCookies, tiktokLink, 1716355300)
        assertEquals("v16-webapp-prime.tiktok.com", c[0].host)
        assertEquals("ttwid=1%7Cq%7C1716355292%7C2a; tt_csrf_token=EtqF-2_to; tt_chain_token=BSDBkE2h7PtOZhqDhXONEg==", c[0].cookie)
        // A redirect to another TikTok host still gets the site's cookies.
        assertEquals("tiktok.com", c[1].host)
        assertEquals(c[0].cookie, c[1].cookie)
    }

    @Test fun readCookiesDropExpiredSecureOnHttpAndOtherSites() {
        // Past tt_chain_token's expiry: only the other two are left.
        assertEquals("ttwid=1%7Cq%7C1716355292%7C2a; tt_csrf_token=EtqF-2_to", ReadCookies.parse(tiktokCookies, tiktokLink, 1740000000)[0].cookie)
        // Secure cookies never go over plain http.
        assertEquals("ttwid=1%7Cq%7C1716355292%7C2a", ReadCookies.parse(tiktokCookies, tiktokLink.replace("https:", "http:"), 1716355300)[0].cookie)
        // A cookie for another site never goes to this host.
        assertTrue(ReadCookies.parse("a=b; Domain=.other.test; Path=/", tiktokLink, 0).isEmpty())
        // No Domain, or a Domain without its leading dot (a cookie for one host): the link's own host only, no site entry.
        assertEquals(listOf(ReadCookies.HostCookie("v16-webapp-prime.tiktok.com", "a=b")), ReadCookies.parse("a=b; Path=/", tiktokLink, 0))
        assertEquals(
            listOf(ReadCookies.HostCookie("v16-webapp-prime.tiktok.com", "a=b")),
            ReadCookies.parse("a=b; Domain=v16-webapp-prime.tiktok.com; Path=/", tiktokLink, 0),
        )
        // A one-host cookie for a sibling host never reaches this one.
        assertTrue(ReadCookies.parse("a=b; Domain=v19.tiktok.com; Path=/", tiktokLink, 0).isEmpty())
        assertEquals("a\"b\\c", ReadCookies.unquote("\"a\\\"b\\\\c\""))
        assertEquals("x;", ReadCookies.unquote("\"x\\073\""))
    }

    @Test fun readCookiesOnlyKnowTheirOwnAttributes() {
        // The first pair is a cookie whatever its name, and so is any pair that isn't Domain, Path, Expires, Max-Age or
        // Version. HttpOnly and other flags change nothing.
        val c = ReadCookies.parse("Domain=x; Domain=.tiktok.com; HttpOnly; SameSite=Lax; Version=0", tiktokLink, 0)
        assertEquals(ReadCookies.HostCookie("v16-webapp-prime.tiktok.com", "Domain=x; SameSite=Lax"), c[0])
        assertEquals(ReadCookies.HostCookie("tiktok.com", "Domain=x"), c[1])
        // Max-Age wins over Expires; zero removes the cookie.
        assertTrue(ReadCookies.parse("a=b; Max-Age=0; Expires=4102444800", tiktokLink, 100).isEmpty())
        assertEquals("a=b", ReadCookies.parse("a=b; Max-Age=60; Expires=1", tiktokLink, 100)[0].cookie)
        // An attribute is read in yt-dlp's spelling and once per cookie: a cookie called path, or a second Path, is a cookie.
        assertEquals("a=b; path=c; Path=d", ReadCookies.parse("a=b; Path=/; path=c; Path=/x; Path=d", tiktokLink, 0)[0].cookie)
    }

    @Test fun readCookiesOfTwoLinksOnOneHostAreBothSent() {
        ReadCookies.clear()
        val video = "https://v16-webapp-prime.tiktok.com/video/1?tk=a"
        val audio = "https://v16-webapp-prime.tiktok.com/audio/1?tk=a"
        ReadCookies.noteRead(mapOf(video to "a=1; Path=/", audio to "a=2; b=3; Path=/"), 1_000L)
        val opts = linkedMapOf<String, Any?>("from_read" to true, "parts" to mapOf("video" to mapOf("url" to video), "audio" to mapOf("url" to audio)))
        ReadCookies.addTo(opts, video, 2_000L)
        val cookies = (opts["headers"] as Map<*, *>)["Cookies"] as List<*>
        assertEquals(listOf(mapOf("host" to "v16-webapp-prime.tiktok.com", "cookie" to "a=1; b=3")), cookies)
        ReadCookies.clear()
    }

    @Test fun aReadsSecureCookieMarksItsWholeHeader() {
        ReadCookies.clear()
        val video = "https://v16-webapp-prime.tiktok.com/video/1?tk=a"
        ReadCookies.noteRead(mapOf(video to "a=1; Path=/; Secure; b=2; Domain=.tiktok.com; Path=/"), 1_000L)
        val opts = linkedMapOf<String, Any?>("from_read" to true)
        ReadCookies.addTo(opts, video, 2_000L)
        assertEquals(
            listOf(
                mapOf("host" to "v16-webapp-prime.tiktok.com", "cookie" to "a=1; b=2", "secure" to true),
                mapOf("host" to "tiktok.com", "cookie" to "b=2"),
            ),
            (opts["headers"] as Map<*, *>)["Cookies"] as List<*>,
        )
        ReadCookies.clear()
    }

    @Test fun readCookiesReadExpiresAsSecondsOrAsADate() {
        assertEquals(1445412480L, ReadCookies.expiresOf("1445412480"))
        assertEquals(1445412480L, ReadCookies.expiresOf("Wed, 21 Oct 2015 07:28:00 GMT"))
        assertEquals(1445412480L, ReadCookies.expiresOf("Wed, 21-Oct-2015 07:28:00 GMT"))
        assertEquals(1445412480L, ReadCookies.expiresOf("Wed Oct 21 07:28:00 2015"))
        assertEquals(null, ReadCookies.expiresOf("soon"))
        // A cookie whose date has passed is left out; one with a date it can't read lives for the session.
        assertTrue(ReadCookies.parse("a=b; Expires=Wed, 21 Oct 2015 07:28:00 GMT", tiktokLink, 1445412481).isEmpty())
        assertEquals("a=b", ReadCookies.parse("a=b; Expires=soon", tiktokLink, 1445412481)[0].cookie)
    }

    @Test fun readCookiesKeepEveryVideoOfAPlaylistReadAheadOfItsAdds() {
        ReadCookies.clear()
        // 20 videos read one after the other, each listing 15 links (its qualities), before any of them is added.
        val links = (1..20).map { v -> (1..15).map { q -> "https://v16-webapp-prime.tiktok.com/video/$v/$q?tk=tt_chain_token" } }
        for (read in links) assertTrue(ReadCookies.noteRead(read.associateWith { "tt_chain_token=t; Domain=.tiktok.com; Path=/" }, 1_000L))
        for (read in links) for (l in read) assertEquals("tt_chain_token=t", ReadCookies.forLink(l, 2_000L).first().cookie)
        // A read whose formats carried nothing usable keeps nothing, and says so.
        assertFalse(ReadCookies.noteRead(mapOf(tiktokLink to "a=b; Domain=.other.test"), 1_000L))
        ReadCookies.clear()
    }

    @Test fun readCookiesGoFirstIntoTheDownloadOptions() {
        ReadCookies.clear()
        ReadCookies.noteRead(mapOf(tiktokLink to tiktokCookies), 1716355300_000L)
        val opts = linkedMapOf<String, Any?>(
            "from_read" to true,
            "headers" to mapOf("Referer" to "https://www.tiktok.com/@a/video/1", "Cookies" to listOf(mapOf("host" to "tiktok.com", "cookie" to "mine=1"))),
        )
        ReadCookies.addTo(opts, tiktokLink, 1716355300_000L)
        val headers = opts["headers"] as Map<*, *>
        assertEquals("https://www.tiktok.com/@a/video/1", headers["Referer"])
        val list = headers["Cookies"] as List<*>
        assertEquals("v16-webapp-prime.tiktok.com", (list[0] as Map<*, *>)["host"])
        assertEquals("mine=1", (list.last() as Map<*, *>)["cookie"])
        // A joined pair: the sound's link brings its own.
        val pair = linkedMapOf<String, Any?>("from_read" to true, "parts" to mapOf("audio" to mapOf("url" to tiktokLink)))
        ReadCookies.addTo(pair, "https://elsewhere.test/v.mp4", 1716355300_000L)
        assertEquals(2, ((pair["headers"] as Map<*, *>)["Cookies"] as List<*>).size)
        // A link no read gave, or one noted too long ago, is left alone.
        val plain = linkedMapOf<String, Any?>("from_read" to true)
        ReadCookies.addTo(plain, "https://elsewhere.test/v.mp4", 1716355300_000L)
        assertFalse(plain.containsKey("headers"))
        // The same link pasted or found in the browser (no read mark) never gets the read's cookies.
        val pasted = linkedMapOf<String, Any?>()
        ReadCookies.addTo(pasted, tiktokLink, 1716355300_000L)
        assertFalse(pasted.containsKey("headers"))
        val late = linkedMapOf<String, Any?>("from_read" to true)
        ReadCookies.addTo(late, tiktokLink, 1716355300_000L + 7L * 60 * 60 * 1000)
        assertFalse(late.containsKey("headers"))
        ReadCookies.clear()
    }

    @Test fun aPlaylistResultGivesItsFirstEntry() {
        val raw = JSONObject("""{"_type":"playlist","entries":[{"title":"A","formats":[{"format_id":"x","url":"u"}]}]}""")
        val out = VideoSites.trim(raw)
        assertEquals("A", out.getString("title"))
        assertTrue(out.getJSONArray("formats").length() == 1)
    }

    @Test fun aVkVideoOpenedOverAFeedReadsAsItsOwnPage() {
        assertEquals("https://vk.com/video-22822305_456239018", VideoHosts.vkVideoLink("https://vk.com/feed?z=video-22822305_456239018"))
        assertEquals("https://vk.com/video-1_2", VideoHosts.vkVideoLink("https://m.vk.com/feed?w=x&z=video-1_2%2Fabc"))
        assertEquals("https://vk.com/video-1_2", VideoHosts.vkVideoLink("https://vk.com/feed?z=video-1_2/pl_cat"))
        assertEquals("https://vk.com/clip-1_2", VideoHosts.vkVideoLink("https://vk.com/wall-1_5?z=clip-1_2"))
        assertEquals("https://vk.com/video-1_2", VideoHosts.vkVideoLink("https://vk.com/video-1_2_abc123"))
        assertEquals("https://vk.com/video-1_2", VideoHosts.vkVideoLink("https://vk.com/video-1_2"))
        assertEquals("https://vk.com/feed", VideoHosts.vkVideoLink("https://vk.com/feed"))
        assertEquals("https://vk.com/video_ext.php?oid=-1&id=2", VideoHosts.vkVideoLink("https://vk.com/video_ext.php?oid=-1&id=2"))
        assertEquals("https://example.com/feed?z=video-1_2", VideoHosts.vkVideoLink("https://example.com/feed?z=video-1_2"))
    }

    /** The host list is shared with TypeScript, so every pattern must also be valid Java regex. */
    @Test fun everyHostPatternReadsInJava() {
        val text = java.io.File("../../../constants/videoHosts.json").readText()
        val list = VideoHosts.parse(text)
        val rows = JSONObject(text).getJSONArray("hosts")
        assertEquals((0 until rows.length()).sumOf { 1 + (rows.getJSONObject(it).optJSONArray("also")?.length() ?: 0) }, list.size)
        fun page(u: String) = VideoHosts.videoPage(list, u)?.name
        assertEquals("YouTube", page("https://m.youtube.com/watch?v=dQw4w9WgXcQ"))
        assertEquals(null, page("https://www.youtube.com/@channel"))
        assertEquals("Twitch", page("https://clips.twitch.tv/SomeClipSlug"))
        assertEquals(null, page("https://www.twitch.tv/somechannel"))
        assertEquals("Facebook", page("https://www.facebook.com/share/v/1AbCdEf/"))
        assertEquals("VK", page("https://vk.com/feed?z=video-1_2"))
        assertEquals(null, page("https://vk.com/feed"))
        assertEquals(null, page("https://www.linkedin.com/feed/"))
        assertEquals("LinkedIn", page("https://www.linkedin.com/posts/someone_activity-123"))
        assertEquals("dQw4w9WgXcQ", VideoHosts.youTubeId("https://youtu.be/dQw4w9WgXcQ?t=3"))
        assertTrue(VideoHosts.isYouTubePlaylist("https://www.youtube.com/playlist?list=PL123"))
        assertFalse(VideoHosts.isYouTubePlaylist("https://www.youtube.com/playlist?list=RDabc"))
        assertEquals("JioSaavn", page("https://www.jiosaavn.com/song/leja-re/OQsEfQFVUXk"))
        assertEquals("JioSaavn", page("https://www.saavn.com/s/song/hindi/Saathiya/O-Humdum-Suniyo-Re/KAMiazoCblU"))
        assertEquals(null, page("https://www.jiosaavn.com/"))
        assertEquals("Snapchat", page("https://www.snapchat.com/spotlight/W7_EDlXWTBiXAEEniNoMPw"))
        assertEquals("Snapchat", page("https://www.snapchat.com/t/AbCd1234"))
        assertEquals("Snapchat", page("https://story.snapchat.com/p/some-story"))
        assertEquals(null, page("https://www.snapchat.com/"))
    }

    @Test fun jioSaavnAlbumsAndListsArePlaylists() {
        val hosts = VideoHosts.parse(java.io.File("../../../constants/videoHosts.json").readText())
        for (u in listOf(
            "https://www.jiosaavn.com/album/96/buIOjYZDrNA_",
            "https://www.jiosaavn.com/s/playlist/2279fbe391defa793ad7076929a2f5c9/mood-english/LlJ8ZWT1ibN5084vKHRj2Q__",
            "https://www.jiosaavn.com/featured/taaza-tunes/Me5RridRfDk_",
            "https://www.jiosaavn.com/artist/krsna-songs/rYLBEve2z3U_",
        )) {
            assertTrue(u, VideoHosts.isSongList(hosts, u))
            assertTrue(u, VideoHosts.isPlaylist(hosts, u))
        }
        assertFalse(VideoHosts.isPlaylist(hosts, "https://www.jiosaavn.com/song/leja-re/OQsEfQFVUXk"))
        assertFalse(VideoHosts.isPlaylist(hosts, "https://evil.test/album/a/b"))
        assertTrue(VideoHosts.isPlaylist(hosts, "https://www.youtube.com/playlist?list=PL123"))
    }

    /** The same music-link table as scripts/test-video-sites.js: [link, video page, music site, song list, playlist]. */
    @Test fun musicLinksReadAsTheTableSays() {
        val hosts = VideoHosts.parse(java.io.File("../../../constants/videoHosts.json").readText())
        val table = listOf(
            listOf("https://soundcloud.com/ethmusic/lostin-powers-she-so-heavy", true, true, false, false),
            listOf("https://soundcloud.com/ethmusic/sets/summer-mix", true, true, true, true),
            listOf("https://soundcloud.com/ethmusic/sets/summer-mix/s-AbC123", true, true, true, true),
            listOf("https://soundcloud.com/ethmusic/lostin-powers-she-so-heavy/s-AbC123", true, true, false, false),
            listOf("https://on.soundcloud.com/AbCd123", true, true, false, false),
            listOf("https://soundcloud.com/ethmusic/likes", false, true, false, false),
            listOf("https://soundcloud.com/ethmusic/likes/s-AbC123", false, true, false, false),
            listOf("https://soundcloud.com/ethmusic/tracks", false, true, false, false),
            listOf("https://soundcloud.com/ethmusic/info", false, true, false, false),
            listOf("https://soundcloud.com/ethmusic", false, true, false, false),
            listOf("https://music.youtube.com/watch?v=MgNrAu2pzNs&si=x", true, true, false, false),
            listOf("https://music.youtube.com/browse/MPREb_gTAcphH99wE", true, true, true, true),
            listOf("https://music.youtube.com/playlist?list=OLAK5uy_kAbC123", true, true, false, true),
            listOf("https://music.youtube.com/playlist?list=RDCLAK5uy_kAbC123", true, true, false, true),
            listOf("https://music.youtube.com/playlist?list=RDabc123", true, true, false, false),
            listOf("https://artist.bandcamp.com/track/some-song", true, true, false, false),
            listOf("https://artist.bandcamp.com/album/some-album", true, true, true, true),
            listOf("https://artist.bandcamp.com", false, true, false, false),
            listOf("https://artist.bandcamp.com/music", false, true, false, false),
            listOf("https://artist.bandcamp.com/merch", false, true, false, false),
            listOf("https://audiomack.com/song/roosh-williams/extraordinary", true, true, false, false),
            listOf("https://audiomack.com/roosh-williams/song/extraordinary", true, true, false, false),
            listOf("https://audiomack.com/album/flytunezcom/tha-tour-part-2-mixtape", true, true, true, true),
            listOf("https://audiomack.com/flytunezcom/album/tha-tour-part-2-mixtape", true, true, true, true),
            listOf("https://audiomack.com/song/roosh-williams", false, true, false, false),
            listOf("https://audiomack.com/flytunezcom/playlist/summer", false, true, false, false),
            listOf("https://audiomack.com/roosh-williams", false, true, false, false),
        )
        for (row in table) {
            val u = row[0] as String
            assertEquals(u, row[1], VideoHosts.videoPage(hosts, u) != null)
            assertEquals(u, row[2], VideoHosts.isMusic(hosts, u))
            assertEquals(u, row[3], VideoHosts.isSongList(hosts, u))
            assertEquals(u, row[4], VideoHosts.isPlaylist(hosts, u))
        }
        assertTrue(VideoHosts.isYouTubePlaylist("https://www.youtube.com/playlist?list=RDCLAK5uy_kAbC123"))
        assertFalse(VideoHosts.isYouTubePlaylist("https://www.youtube.com/playlist?list=RDabc123"))
    }

    @Test fun aBadListPatternDropsOnlyThatField() {
        val text = """{"hosts":[{"host":"a.test","name":"A","path":"^/v/\\d+","list":"^/(unclosed"},{"host":"b.test","name":"B","path":"^/(bad"}]}"""
        val hosts = VideoHosts.parse(text)
        assertEquals(listOf("a.test"), hosts.map { it.host })
        assertNull(hosts[0].list)
    }

    @Test fun aListEntryLosesYtDlpsOwnFragment() {
        val raw = JSONObject().put("id", "L1").put("entries", org.json.JSONArray(listOf(
            JSONObject().put("id", "OQsEfQFVUXk").put("title", "Leja Re")
                .put("url", "https://www.jiosaavn.com/song/leja-re/OQsEfQFVUXk#__youtubedl_smuggle=%7B%22id%22%3A%22x%22%7D"),
        )))
        val row = VideoSites.trimPlaylist(raw).getJSONArray("entries").getJSONObject(0)
        assertEquals("https://www.jiosaavn.com/song/leja-re/OQsEfQFVUXk", row.getString("url"))
        assertEquals("https://a.test/x#top", VideoSites.plainEntryUrl("https://a.test/x#top"))
    }

    /** What yt-dlp 2026.08.19 prints for a flat read of each kind of list, made by its own extractors from invented songs. */
    private fun listFixture(name: String) = JSONObject(File("../../../scripts/fixtures/video-sites/list-$name.json").readText())

    @Test fun aMusicSitesListKeepsTheSitesOwnLinks() {
        val lists = mapOf(
            // A track SoundCloud lists by number only: yt-dlp gives its address in SoundCloud's API and no title.
            "soundcloud-set" to listOf("https://soundcloud.com/example-artist/first-light", "https://api-v2.soundcloud.com/tracks/111222334"),
            "bandcamp-album" to listOf("https://exampleartist.bandcamp.com/track/opening", "https://exampleartist.bandcamp.com/track/second-song"),
            "mixcloud-playlist" to listOf("https://www.mixcloud.com/exampledj/session-one/", "https://www.mixcloud.com/exampledj/session-two/"),
            // Audiomack's album reader gives each song's file, and the album's page as every song's page.
            "audiomack-album" to listOf(
                "https://music.example.com/tracks/intro.mp3?Expires=1&Signature=x", "https://music.example.com/tracks/outro.mp3?Expires=1&Signature=x",
            ),
        )
        for ((name, links) in lists) {
            val out = VideoSites.trimPlaylist(listFixture(name))
            val rows = out.getJSONArray("entries")
            assertEquals(name, links, (0 until rows.length()).map { rows.getJSONObject(it).getString("url") })
            assertEquals(name, 0, out.optInt("no_link", -1))
        }
    }

    @Test fun anIdAloneIsNeverAYouTubeLinkOnAnotherSite() {
        for (name in listOf("soundcloud-set", "bandcamp-album", "mixcloud-playlist", "audiomack-album")) {
            val raw = listFixture(name)
            // The second song comes without its link: only its id, or an id with the list's own page.
            raw.getJSONArray("entries").getJSONObject(1).remove("url")
            val out = VideoSites.trimPlaylist(raw)
            assertEquals(name, 1, out.getJSONArray("entries").length())
            assertEquals(name, 1, out.optInt("no_link", -1))
            assertFalse(name, out.toString().contains("youtube.com") || out.toString().contains("ytimg.com"))
        }
    }

    @Test fun publicWindowPreservesRawOffsetsAcrossUnavailableVideos() {
        val rows = JSONArray()
        for (i in 0..200) {
            val row = JSONObject().put("url", "https://example.com/watch/$i").put("id", i.toString())
            if (i == 1) row.put("availability", "private")
            rows.put(row)
        }
        val pages = VideoSites.playlistPages(JSONObject().put("entries", rows), 101, 2)
        assertEquals(listOf(101, 202), pages.keys.toList())
        assertEquals("100", pages.getValue(101).getJSONArray("entries").getJSONObject(99).getString("id"))
        val last = pages.getValue(202)
        assertEquals("101", last.getJSONArray("entries").getJSONObject(0).getString("id"))
        assertEquals(302, last.getInt("next"))
        // All 201 rows asked for came back, so there may be a row 302 even with one video left out.
        assertTrue(last.getBoolean("truncated"))
    }

    @Test fun publicWindowEndsWhenTheReadCameBackShort() {
        val rows = JSONArray()
        for (i in 0..199) rows.put(JSONObject().put("url", "https://example.com/watch/$i").put("id", i.toString()))
        val pages = VideoSites.playlistPages(JSONObject().put("entries", rows), 101, 2)
        assertEquals(listOf(101, 201), pages.keys.toList())
        assertFalse(pages.getValue(201).getBoolean("truncated"))
    }

    @Test fun anEntrysOwnPageStandsInForAMissingLink() {
        val raw = listFixture("bandcamp-album")
        val page = "https://exampleartist.bandcamp.com/track/second-song"
        // Eleven characters, as long as a YouTube id: the row must not get a YouTube picture either.
        raw.getJSONArray("entries").getJSONObject(1).put("id", "38097443abc").put("webpage_url", page).remove("url")
        val out = VideoSites.trimPlaylist(raw)
        val row = out.getJSONArray("entries").getJSONObject(1)
        assertEquals(page, row.getString("url"))
        assertFalse(row.has("thumbnail"))
        assertEquals(0, out.optInt("no_link", -1))
    }

    @Test fun anIdAloneIsStillAYouTubeVideoOnYouTube() {
        val watch = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        val picture = "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg"
        fun row(list: String, entry: JSONObject): JSONObject {
            val raw = JSONObject().put("id", "L1").put("extractor_key", list).put("entries", JSONArray(listOf(entry)))
            return VideoSites.trimPlaylist(raw).getJSONArray("entries").getJSONObject(0)
        }
        val id = { JSONObject().put("id", "dQw4w9WgXcQ").put("title", "A video") }
        for (r in listOf(
            row("YoutubeTab", id()),
            row("YoutubeTab", id().put("ie_key", "Youtube").put("url", "dQw4w9WgXcQ")),
            // Another site's list can hold a YouTube video, and says so on the entry.
            row("Generic", id().put("ie_key", "Youtube")),
        )) {
            assertEquals(watch, r.getString("url"))
            assertEquals(picture, r.getString("thumbnail"))
        }
    }

    @Test fun aPrivateVideoIsNotCountedAsMissingItsLink() {
        val raw = JSONObject().put("id", "L1").put("extractor_key", "YoutubeTab").put("entries", JSONArray(listOf(
            JSONObject().put("id", "aaaaaaaaaaa").put("title", "[Private video]"),
            JSONObject().put("id", "bbbbbbbbbbb").put("title", "A video"),
        )))
        val out = VideoSites.trimPlaylist(raw)
        assertEquals(1, out.getJSONArray("entries").length())
        assertEquals(0, out.optInt("no_link", -1))
    }

    @Test fun snapchatLinksAreSortedBeforeAnyRead() {
        assertEquals("https://www.snapchat.com/spotlight/W7_abc", VideoHosts.snapchatSpotlight("https://www.snapchat.com/spotlight/W7_abc"))
        assertEquals("https://www.snapchat.com/spotlight/W7_abc", VideoHosts.snapchatSpotlight("https://www.snapchat.com/@someone/spotlight/W7_abc?share_id=1"))
        assertTrue(VideoHosts.isSnapchatShort("https://snapchat.com/t/AbCd1234"))
        assertFalse(VideoHosts.isSnapchatStory("https://snapchat.com/t/AbCd1234"))
        assertTrue(VideoHosts.isSnapchatStory("https://story.snapchat.com/p/some-story"))
        assertTrue(VideoHosts.isSnapchatStory("https://www.snapchat.com/add/someone"))
        assertTrue(VideoHosts.isSnapchatStory("https://www.snapchat.com/@someone"))
        assertFalse(VideoHosts.isSnapchatStory("https://www.snapchat.com/spotlight/W7_abc"))
        assertFalse(VideoHosts.isSnapchat("https://notsnapchat.com/spotlight/x"))
    }

    @Test fun quickSharePicksThePublishedSpotlightFileAfterTrimming() {
        val page = "https://www.snapchat.com/spotlight/W7_clip"
        val file = "https://cf-st.sc-cdn.net/d/example.27.IRZXSOY?part=one"
        val html = """<script type="application/ld+json">{"@type":"VideoObject","name":"Clip","url":"$page",
            "contentUrl":"$file","encodingFormat":"video/mp4","width":540,"height":960}</script>"""
        val trimmed = VideoSites.trim(SnapchatSpotlight.parse(page, html)!!)
        assertNull(VideoSites.checkReadable(trimmed))
        val option = VideoSiteInfo.pick(VideoSiteInfo.build(trimmed), "1080")!!
        assertEquals(file, option.video.url)
        assertEquals(540, option.height)
        assertEquals("mp4", option.ext)
        assertNull(option.audio)
        assertFalse(option.audioOnly)
    }

    @Test fun snapchatErrorsDistinguishRemovedBlockedAndTemporaryFailures() {
        assertEquals(VideoSites.FAILED, VideoSites.snapchatFailure(0).code)
        for (status in listOf(404, 410)) assertEquals(VideoSites.VIDEO_UNAVAILABLE, VideoSites.snapchatFailure(status).code)
        for (status in listOf(401, 403, 429)) assertEquals(VideoSites.BLOCKS_READER, VideoSites.snapchatFailure(status).code)
        assertEquals(VideoSites.READ_TIMEOUT, VideoSites.snapchatFailure(408).code)
        assertEquals(VideoSites.FAILED, VideoSites.snapchatFailure(503).code)
    }

    private fun thumbs(vararg w: Int) = org.json.JSONArray(w.map { JSONObject().put("url", "https://scontent.cdninstagram.com/v/p$it.jpg").put("width", it).put("height", it) })

    @Test fun instagramFullPhotoChecksThePostAndEveryEntryBeforeSelectingOneVideo() {
        val raw = JSONObject("""{"extractor_key":"Instagram","entries":[
            {"availability":"public","formats":[{"url":"https://scontent.cdninstagram.com/v/video.mp4","protocol":"https"}]},
            {"id":"photo","thumbnails":[{"url":"https://scontent.cdninstagram.com/v/one.jpg","width":1080,"height":1350}]},
            {"id":"other","thumbnails":[{"url":"https://scontent.cdninstagram.com/v/two.jpg","width":1080,"height":1350}]}
        ]}""")
        val entries = raw.getJSONArray("entries")
        assertTrue(VideoSites.trim(raw).getBoolean("maglev_public_album"))
        for (source in listOf(raw, entries.getJSONObject(1), entries.getJSONObject(2))) {
            for (restriction in listOf("private", "unlisted", "needs_auth", "subscriber_only", "premium_only", "removed")) {
                source.put("availability", restriction)
                val out = VideoSites.trim(raw, 1)
                assertFalse(out.has("maglev_public_album"))
                assertEquals("public", out.getString("availability"))
                assertEquals(2, out.getJSONArray("images").length())
            }
            source.put("availability", "public")
        }
        assertTrue(VideoSites.trim(raw).getBoolean("maglev_public_album"))
        raw.put("extractor_key", "Pinterest")
        assertFalse(VideoSites.trim(raw).has("maglev_public_album"))
    }

    @Test fun anInstagramCarouselKeepsItsPhotosByPlace() {
        val video = JSONObject().put("id", "v").put("title", "Video by someone")
            .put("formats", org.json.JSONArray(listOf(JSONObject().put("url", "https://scontent.cdninstagram.com/v/a.mp4").put("protocol", "https"))))
        val photo = { JSONObject().put("id", "p").put("title", "Video by someone").put("formats", org.json.JSONArray()).put("thumbnails", thumbs(150, 640, 1080)) }
        val raw = JSONObject().put("_type", "playlist").put("title", "Post by someone").put("extractor_key", "Instagram")
            .put("entries", org.json.JSONArray(listOf(video, photo(), photo())))
        val out = VideoSites.trim(raw)
        val images = out.getJSONArray("images")
        assertEquals(listOf(2, 3), (0 until images.length()).map { images.getJSONObject(it).getInt("position") })
        assertEquals(1, out.getInt("playlist_count"))
        assertEquals(1, out.getJSONArray("formats").length())
        val info = VideoSiteInfo.build(out)
        assertEquals(listOf(2, 3), info.photos.map { it.position })
        assertEquals(1080, info.photos[0].width)
        assertTrue(info.photos[0].url.endsWith("p1080.jpg"))
        assertTrue(info.photos[0].preview?.endsWith("p150.jpg") == true)
        assertEquals("Post by someone 2.jpg", VideoSiteInfo.photoFileName(info.copy(title = "Post by someone"), info.photos[0]))
    }

    @Test fun instagramCarouselKeepsEachItemsOwnPreviewWithoutChangingTheDownload() {
        val cdn = "https://scontent.cdninstagram.com/v"
        val first = "$cdn/one.jpg?stp=dst-jpg_s320x320_e35&oe=1"
        val full = "$cdn/one.jpg?oe=2"
        val raw = JSONObject("""{"extractor_key":"Instagram","entries":[
            {"id":"one","thumbnails":[{"url":"$first"},{"url":"$full","width":1080,"height":1350}]},
            {"id":"clip","duration":3,"thumbnail":"https://example.org/wrong.jpg","thumbnails":[{"url":"$cdn/clip.jpg"}],"formats":[{"url":"$cdn/clip.mp4","protocol":"https"}]},
            {"id":"two","thumbnails":[{"url":"$cdn/two.jpg","width":1080,"height":1350}]}
        ]}""")
        val many = thumbs(150, 640)
        repeat(12) { many.put(thumbs(1080).getJSONObject(0).put("url", "$cdn/three.jpg?oe=$it")) }
        raw.getJSONArray("entries").put(JSONObject().put("id", "three").put("thumbnails", many))
        val info = VideoSiteInfo.build(VideoSites.trim(raw))
        assertEquals(listOf(1, 3, 4), info.photos.map { it.position })
        assertEquals(listOf(first, null, "$cdn/p150.jpg"), info.photos.map { it.preview })
        assertEquals(listOf(full, "$cdn/two.jpg", "$cdn/three.jpg?oe=11"), info.photos.map { it.url })
        assertEquals(2, info.videoItems.single().position)
        assertEquals("$cdn/clip.jpg", info.videoItems.single().thumbnail)
    }

    @Test fun instagramPreviewUsesTheMeasuredDuplicateAndKeepsTheOriginalTailPick() {
        val cdn = "https://scontent.cdninstagram.com/v"
        val many = thumbs(2048)
        many.put(JSONObject().put("url", "$cdn/p150.jpg"))
        many.put(thumbs(150).getJSONObject(0))
        repeat(12) { many.put(thumbs(1080).getJSONObject(0)) }
        val raw = JSONObject().put("extractor_key", "Instagram").put("thumbnails", many)
        val photo = VideoSiteInfo.build(VideoSites.trim(raw)).photos.single()
        assertEquals("$cdn/p1080.jpg", photo.url)
        assertEquals("$cdn/p150.jpg", photo.preview)
    }

    @Test fun instagramRanksExplicitResizesForTheAlbumAndCarousel() {
        val cdn = "https://scontent.cdninstagram.com/v/item.jpg?stp=dst-jpg_s"
        val raw = JSONObject("""{"extractor_key":"Instagram","thumbnails":[
            {"url":"${cdn}320x320"},{"url":"${cdn}640x640"},
            {"url":"${cdn}1080x1080","width":1080,"height":1080}
        ]}""")
        val photo = VideoSiteInfo.build(VideoSites.trim(raw)).photos.single()
        assertEquals("${cdn}1080x1080", photo.url)
        assertEquals("${cdn}320x320", photo.preview)
        assertEquals("${cdn}640x640", photo.whole)
    }

    @Test fun instagramWholeKeepsTheSizeThatIdentifiesTheClosestCrop() {
        val cdn = "https://scontent.cdninstagram.com/v"
        val sizes = listOf(10 to 20, 150 to 142, 500 to 525, 1000 to 1070) + List(9) { 1080 to 1080 }
        val thumbnails = org.json.JSONArray(sizes.mapIndexed { i, (w, h) ->
            JSONObject().put("url", "$cdn/$i.jpg").put("width", w).put("height", h)
        })
        val raw = JSONObject().put("extractor_key", "Instagram").put("thumbnails", thumbnails)
        val photo = VideoSiteInfo.build(VideoSites.trim(raw)).photos.single()
        assertEquals("$cdn/12.jpg", photo.url)
        assertEquals("$cdn/1.jpg", photo.preview)
        assertEquals("$cdn/3.jpg", photo.whole)
    }

    @Test fun instagramUsesOnlyQueryFieldsToCompareUnmeasuredResizes() {
        val cdn = "https://scontent.cdninstagram.com/v/item.jpg"
        val small = "$cdn?stp=dst-jpg_s320x320"
        val full = "$cdn?stp=dst-jpg_s1080x1080"
        fun photo(preview: String, original: JSONObject): VideoSiteInfo.Photo {
            val thumbnails = org.json.JSONArray(listOf(JSONObject().put("url", preview), original))
            val raw = JSONObject().put("extractor_key", "Instagram").put("thumbnails", thumbnails)
            return VideoSiteInfo.build(VideoSites.trim(raw)).photos.single()
        }
        val unmeasured = photo(small, JSONObject().put("url", full))
        assertEquals(full, unmeasured.url)
        assertEquals(null, unmeasured.width)
        assertEquals(null, unmeasured.height)
        assertEquals(small, unmeasured.preview)
        assertEquals(small, unmeasured.whole)

        val original = JSONObject().put("url", full).put("width", 1080).put("height", 1080)
        assertEquals(null, photo("$cdn?ref=x?stp=dst-jpg_s320x320", original).preview)
    }

    @Test fun aCarouselOfPhotosOnlyIsOnePostNotAPlaylist() {
        val photo = { JSONObject().put("title", "Video by someone").put("formats", org.json.JSONArray()).put("thumbnails", thumbs(640, 1080)) }
        val raw = JSONObject().put("_type", "playlist").put("title", "Post by someone").put("extractor_key", "Instagram")
            .put("entries", org.json.JSONArray(listOf(photo(), photo())))
        val out = VideoSites.trim(raw)
        assertFalse(out.optString("_type") == "playlist")
        assertEquals("Post by someone", out.getString("title"))
        assertEquals(0, out.getInt("playlist_count"))
        assertEquals(2, VideoSiteInfo.build(out).photos.size)
    }

    @Test fun aPhotoIsNotNamedAsAVideo() {
        assertEquals("Photo by someone", VideoSites.photoTitle("Video by someone"))
        assertEquals("Pinterest photo #123", VideoSites.photoTitle("Pinterest video #123"))
        assertEquals("My Video by night", VideoSites.photoTitle("My Video by night"))
    }

    @Test fun onlyInstagramPostsHavePhotos() {
        val raw = JSONObject().put("extractor_key", "Twitter").put("formats", org.json.JSONArray()).put("thumbnails", thumbs(640))
        assertFalse(VideoSites.trim(raw).has("images"))
        val one = JSONObject().put("extractor_key", "Instagram").put("formats", org.json.JSONArray()).put("thumbnails", thumbs(320, 1080))
        assertEquals(1, VideoSites.trim(one).getJSONArray("images").getJSONObject(0).getInt("position"))
    }

    @Test fun aPhotoLinkCarriesItsPlace() {
        val post = "https://www.instagram.com/p/C1abc/"
        assertEquals(3, VideoHosts.photoPosition("$post?img_index=3"))
        assertEquals(null, VideoHosts.photoPosition(post))
        assertEquals(post, VideoHosts.postLink("$post?img_index=3"))
        assertEquals("$post?a=1&b=2", VideoHosts.postLink("$post?a=1&img_index=3&b=2"))
        assertEquals("$post?img_index=5", VideoHosts.photoLink("$post?img_index=2", 5))
        assertEquals(post, com.maglev.engine.share.QuickVideoFlow.photoPage(post, 1, 1))
        assertEquals("$post?img_index=1", com.maglev.engine.share.QuickVideoFlow.photoPage(post, 1, 3))
        assertTrue(VideoHosts.isInstagram("https://www.instagram.com/p/x/"))
        assertFalse(VideoHosts.isInstagram("https://instagram.com.evil.test/p/x/"))
    }

    @Test fun aReelIsNeverAPhotoEvenWithoutItsFormats() {
        // A reel: Video and Audio, and its cover is not a photo.
        val reel = JSONObject().put("extractor_key", "Instagram").put("duration", 12.5)
            .put("formats", org.json.JSONArray(listOf(JSONObject().put("url", "https://scontent.cdninstagram.com/v/a.mp4").put("protocol", "https"))))
            .put("thumbnails", thumbs(640, 1080))
        assertFalse(VideoSites.trim(reel).has("images"))
        // A reel whose formats didn't come still has its length: no photo from its cover, so the read ends on "no video".
        val bare = JSONObject().put("extractor_key", "Instagram").put("duration", 12.5).put("formats", org.json.JSONArray()).put("thumbnails", thumbs(1080))
        assertFalse(VideoSites.trim(bare).has("images"))
    }

    @Test fun aMixedCarouselSaysWhereItsVideosAreAndReadsOneByPlace() {
        fun video(id: String, d: Double) = JSONObject().put("id", id).put("duration", d).put("thumbnail", "https://scontent.cdninstagram.com/v/$id.jpg")
            .put("formats", org.json.JSONArray(listOf(JSONObject().put("url", "https://scontent.cdninstagram.com/v/$id.mp4").put("protocol", "https"))))
        val photo = { JSONObject().put("id", "p").put("formats", org.json.JSONArray()).put("thumbnails", thumbs(640, 1080)) }
        val raw = JSONObject().put("_type", "playlist").put("title", "Post by someone").put("extractor_key", "Instagram")
            .put("entries", org.json.JSONArray(listOf(photo(), video("v2", 8.0), photo(), video("v4", 20.0))))
        val out = VideoSites.trim(raw)
        val items = out.getJSONArray("video_items")
        assertEquals(listOf(2, 4), (0 until items.length()).map { items.getJSONObject(it).getInt("position") })
        assertEquals("v2", out.getString("id"))
        val info = VideoSiteInfo.build(out)
        assertTrue(info.mixed)
        assertEquals(listOf(1, 3), info.photos.map { it.position })
        assertEquals(listOf(2, 4), info.videoItems.map { it.position })
        assertEquals(20.0, info.videoItems[1].durationSec)
        assertEquals(listOf("v2", "v4"), info.videoItems.map { it.mediaId })
        // The video at a place (`img_index`): what a queue entry of All reads.
        assertEquals("v4", VideoSites.trim(raw, 4).getString("id"))
        // A place that holds a photo falls back to the first video.
        assertEquals("v2", VideoSites.trim(raw, 3).getString("id"))
        // A queue entry whose video has no formats on a later read fails instead of saving the first video.
        assertTrue(VideoSites.requestedVideoMissing(raw, 5))
        assertTrue(VideoSites.requestedVideoMissing(raw, 3))
        assertFalse(VideoSites.requestedVideoMissing(raw, 4))
        assertFalse(VideoSites.requestedVideoMissing(raw, null))
        assertFalse(VideoSites.requestedVideoMissing(JSONObject().put("entries", org.json.JSONArray(listOf(photo(), photo()))), 2))
        // A post of photos only, and a video alone, are not mixed.
        val photosOnly = JSONObject().put("_type", "playlist").put("extractor_key", "Instagram").put("entries", org.json.JSONArray(listOf(photo(), photo())))
        assertFalse(VideoSiteInfo.build(VideoSites.trim(photosOnly)).mixed)
        assertFalse(VideoSites.trim(photosOnly).has("video_items"))
        val videosOnly = JSONObject().put("_type", "playlist").put("extractor_key", "Instagram").put("entries", org.json.JSONArray(listOf(video("a", 3.0), video("b", 4.0))))
        assertFalse(VideoSites.trim(videosOnly).has("images"))
        assertFalse(VideoSiteInfo.build(VideoSites.trim(videosOnly)).mixed)
        assertEquals("best", com.maglev.engine.share.QuickVideoFlow.allQuality("2160p"))
        assertEquals("720p", com.maglev.engine.share.QuickVideoFlow.allQuality("720p"))
        assertEquals("best", com.maglev.engine.share.QuickVideoFlow.allQuality("ask"))
    }

    @Test fun photoSitesReadByTheirOwnRules() {
        // X's embed token, as JavaScript works it out: ((id / 1e15) * PI).toString(36) without zeros and dots.
        assertEquals("3uchycv2wqc", PhotoReader.xToken("1585341984679469056"))
        assertEquals("6dq1a2xwd93", PhotoReader.xToken("20"))
        assertEquals("a", PhotoReader.radix36(10.0))
        // A tweet with a photo and a video: the photo by its place, the video's place kept for All.
        val items = listOf(
            PhotoReader.Item(listOf(PhotoReader.Size("https://pbs.twimg.com/media/A?format=png&name=orig", 2000, 1000))),
            PhotoReader.Item(null, "https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/b.jpg", 12.0),
        )
        val out = PhotoReader.answer("X", "Post by @a", "https://x.com/a/status/1", items)!!
        val info = VideoSiteInfo.build(out)
        assertEquals(listOf(1), info.photos.map { it.position })
        assertEquals("png", info.photos[0].ext)
        assertEquals(listOf(2), info.videoItems.map { it.position })
        assertTrue(info.options.isEmpty())
        // Only videos: no photo answer at all (a video's picture is not a photo).
        assertEquals(null, PhotoReader.answer("X", "t", "https://x.com/a/status/1", listOf(PhotoReader.Item(null, "https://p/b.jpg", 3.0))))
        // A video read gets the tweet's photos only when there are photos and videos together.
        val video = JSONObject().put("formats", org.json.JSONArray(listOf(JSONObject().put("url", "https://v/a.mp4"))))
        assertTrue(PhotoReader.mixInto(JSONObject(video.toString()), out).has("images"))
        val photosOnly = PhotoReader.answer("X", "t", "u", items.take(1))
        assertFalse(PhotoReader.mixInto(JSONObject(video.toString()), photosOnly).has("images"))
        assertEquals("X", PhotoReader.siteOf("https://twitter.com/a/status/1"))
        // A Bluesky original names its file type in the fragment; a Tumblr video page is not a photo post; pin.it is Pinterest.
        assertEquals("png", VideoSiteInfo.photoExtOf("https://pds.example/xrpc/com.atproto.sync.getBlob?did=d&cid=c#format=png"))
        assertTrue(PhotoReader.isVideoPage("<meta property=\"og:type\" content=\"video.other\"><meta property=\"og:image\" content=\"https://a/b.jpg\">"))
        assertFalse(PhotoReader.isVideoPage("<meta property=\"og:type\" content=\"article\"><meta property=\"og:image\" content=\"https://a/b.jpg\">"))
        assertTrue(VideoHosts.isPinterest("https://pin.it/abc"))
        assertEquals(null, PhotoReader.siteOf("https://www.youtube.com/watch?v=x"))
        // The page's pictures: every og:image in order, unescaped, https only; Tumblr asked at its largest size.
        val html = """<meta property="og:image" content="https://64.media.tumblr.com/a/s640x960/b.jpg"><meta name="og:image" content='https://x.test/c.jpg?a=1&amp;b=2'><meta property="og:image" content="http://x.test/d.jpg">"""
        assertEquals(listOf("https://64.media.tumblr.com/a/s640x960/b.jpg", "https://x.test/c.jpg?a=1&b=2"), PhotoReader.ogImages(html))
        assertEquals("https://64.media.tumblr.com/a/s2048x3072/b.jpg", PhotoReader.biggestTumblr("https://64.media.tumblr.com/a/s640x960/b.jpg"))
        assertEquals("first line", PhotoReader.titleOf("first line https://t.co/x\nsecond", "f"))
    }

    @Test fun anXItemIsPlacedInItsPath() {
        val post = "https://x.com/a/status/123"
        assertEquals(3, VideoHosts.photoPosition("$post/photo/3"))
        assertEquals(2, VideoHosts.photoPosition("$post/video/2?s=20"))
        assertEquals("$post?s=20", VideoHosts.postLink("$post/video/2?s=20"))
        assertEquals("$post/photo/4?s=20", VideoHosts.photoLink("$post/photo/1?s=20", 4))
        assertEquals("$post/photo/1", com.maglev.engine.share.QuickVideoFlow.photoPage(post, 1, 2))
        assertEquals("png", VideoSiteInfo.photoExtOf("https://pbs.twimg.com/media/A?format=png&name=orig"))
    }

    /** A country site and a link with words in it are the same pin; a look-alike host is not Pinterest at all. */
    @Test fun aPinIsReadAtItsPlainAddress() {
        val list = VideoHosts.parse(java.io.File("../../../constants/videoHosts.json").readText())
        val plain = "https://www.pinterest.com/pin/12/"
        for (u in listOf("https://www.pinterest.fr/pin/12/", "https://pinterest.co.uk/pin/12", "https://de.pinterest.com/pin/ein-bild%C3%A4--12/?x=1", "https://www.pinterest.com/pin/12/sent/?invite_code=a")) {
            assertEquals(u, plain, VideoHosts.pinterestLink(u))
            assertEquals(u, "Pinterest", VideoHosts.videoPage(list, u)?.name)
            assertEquals(u, VideoHosts.Kind.POST, VideoHosts.kind(list, u))
        }
        assertEquals(plain + "?img_index=2", VideoHosts.pinterestLink("https://pinterest.de/pin/a--12/?x=1&img_index=2"))
        assertEquals("https://www.pinterest.com/alice/garden/?a=1", VideoHosts.pinterestLink("https://pinterest.at/alice/garden/?a=1"))
        for (u in listOf("https://pin.it/abc", "https://pinterest.evil.com/pin/12/", "https://pinterest.fr.evil.com/pin/12/", "https://evilpinterest.fr/pin/12/")) assertEquals(u, VideoHosts.pinterestLink(u))
        for (u in listOf("https://pinterest.evil.com/pin/12/", "https://pinterest.fr.evil.com/pin/12/", "https://evilpinterest.fr/pin/12/")) {
            assertFalse(u, VideoHosts.isPinterest(u))
            assertNull(u, VideoHosts.siteOf(list, u))
            assertEquals(u, VideoHosts.Kind.PAGE, VideoHosts.kind(list, u))
        }
        assertEquals(VideoHosts.Kind.VIDEO, VideoHosts.kind(list, "https://youtu.be/dQw4w9WgXcQ"))
        assertEquals(VideoHosts.Kind.SONG, VideoHosts.kind(list, "https://www.jiosaavn.com/song/a/b"))
        // On Facebook, TikTok and VK only a video's own page is called a video.
        for (u in listOf("https://www.facebook.com/photo/?fbid=1", "https://www.facebook.com/share/p/abc/", "https://www.tiktok.com/@a/photo/1", "https://vm.tiktok.com/ZMabc/", "https://vk.com/wall-1_2")) {
            assertEquals(u, VideoHosts.Kind.PAGE, VideoHosts.kind(list, u))
        }
        for (u in listOf("https://www.tiktok.com/@a/video/1", "https://www.facebook.com/reel/1", "https://vk.com/video-1_2")) {
            assertEquals(u, VideoHosts.Kind.VIDEO, VideoHosts.kind(list, u))
        }
    }

    /** Every picture of a carousel or an idea pin, in order, each with its original; one picture or a video is left to yt-dlp. */
    @Test fun aPinWithSeveralPicturesGivesThemAll() {
        fun sizes(name: String, original: Boolean = true) = JSONObject()
            .put("236x", JSONObject().put("url", "https://i.pinimg.com/236x/a/$name.jpg").put("width", 236).put("height", 420))
            .put("736x", JSONObject().put("url", "https://i.pinimg.com/736x/a/$name.jpg").put("width", 736).put("height", 1308))
            .also { if (original) it.put("originals", JSONObject().put("url", "https://i.pinimg.com/originals/a/$name.jpg").put("width", 1080).put("height", 1920)) }
        fun block(name: String) = JSONObject().put("type", "story_pin_image_block").put("image", JSONObject().put("images", sizes(name)))
        fun page(vararg blocks: JSONObject) = JSONObject().put("blocks", JSONArray(blocks.toList()))
        fun story(vararg pages: JSONObject) = JSONObject().put("id", "12").put("story_pin_data", JSONObject().put("pages", JSONArray(pages.toList())))
        val text = JSONObject().put("type", "story_pin_paragraph_block").put("text", "words")

        val three = PhotoReader.pinImages(story(page(block("one"), text), page(block("two")), page(block("three"))))!!
        assertEquals(listOf(1, 2, 3), (0 until 3).map { three.getJSONObject(it).getInt("position") })
        assertEquals("Pinterest:12/two", three.getJSONObject(1).getString("media_id"))
        val photos = VideoSiteInfo.photosOf(JSONObject().put("extractor_key", "Pinterest").put("images", three))
        assertEquals(listOf("one", "two", "three").map { "https://i.pinimg.com/originals/a/$it.jpg" }, photos.map { it.url })

        val slots = JSONArray().put(JSONObject().put("images", sizes("a", original = false))).put(JSONObject().put("images", sizes("b", original = false)))
        val carousel = PhotoReader.pinImages(JSONObject().put("id", "13").put("carousel_data", JSONObject().put("carousel_slots", slots)))!!
        val largest = carousel.getJSONObject(1).getJSONArray("candidates")
        assertEquals("https://i.pinimg.com/736x/a/b.jpg", largest.getJSONObject(largest.length() - 1).getString("url"))

        assertNull(PhotoReader.pinImages(story(page(block("one")))))
        assertNull(PhotoReader.pinImages(story(page(block("one")), page(block("one")))))
        assertNull(PhotoReader.pinImages(story(page(block("one")), page(JSONObject().put("type", "story_pin_video_block").put("video", JSONObject())), page(block("two")))))
        assertNull(PhotoReader.pinImages(JSONObject().put("id", "14")))
        // Only Pinterest's own pictures: an answer can't send the download elsewhere.
        val stray = JSONObject().put("images", JSONObject().put("originals", JSONObject().put("url", "https://i.pinimg.com.evil.com/originals/x.jpg").put("width", 9).put("height", 9)))
        assertNull(PhotoReader.pinImages(JSONObject().put("id", "15").put("carousel_data", JSONObject().put("carousel_slots", JSONArray().put(stray).put(stray)))))
    }

    /** A refusal is said as one: an account where that can help, Maglev's browser where it can't, never "no photos". */
    @Test fun aPostSiteThatRefusesIsNotAFailedRead() {
        val pin = "ERROR: [Pinterest] 12: Unable to download JSON metadata: HTTP Error 404: Not Found (caused by <HTTPError 404: Not Found>)"
        val hidden = VideoSites.classify(pin, linkSite = "pinterest.com")
        assertEquals(VideoSites.MAY_NEED_LOGIN, hidden.code)
        assertEquals("pinterest.com", hidden.site)
        assertEquals(VideoSites.MAY_NEED_LOGIN, VideoSites.classify("ERROR: [Pinterest] 12: 'NoneType' object is not subscriptable").code)
        assertEquals(VideoSites.MAY_NEED_LOGIN, VideoSites.classify("ERROR: [Tumblr] 5: Unable to download webpage: HTTP Error 403: Forbidden").code)
        assertEquals(VideoSites.NEEDS_LOGIN, VideoSites.classify("ERROR: [Tumblr] 5: Cannot get data for dashboard-only post without access token").code)
        assertEquals(VideoSites.NEEDS_LOGIN, VideoSites.classify("ERROR: [Reddit] a: Account authentication is required. Use --cookies, --cookies-from-browser").code)
        assertEquals(VideoSites.BLOCKS_READER, VideoSites.classify("ERROR: [Reddit] a: Your IP address is unable to access the Reddit API").code)
        // A missing page elsewhere, or a broken answer, stays a failed read.
        assertEquals(VideoSites.FAILED, VideoSites.classify("ERROR: [Tumblr] 5: Unable to download webpage: HTTP Error 404: Not Found").code)
        assertEquals(VideoSites.FAILED, VideoSites.classify("ERROR: [generic] x: HTTP Error 403: Forbidden").code)
        // A page a post links to is not the post site: its refusal, or its being gone, says nothing about an account there.
        for ((site, tag) in listOf("reddit.com" to "generic", "pinterest.com" to "generic", "pinterest.com" to "Streamable", "tumblr.com" to "generic")) {
            assertEquals(VideoSites.FAILED, VideoSites.classify("ERROR: [$tag] x: HTTP Error 403: Forbidden", linkSite = site).code)
            assertEquals(VideoSites.FAILED, VideoSites.classify("ERROR: [$tag] x: HTTP Error 429: Too Many Requests", linkSite = site).code)
        }
        // The site's own short and share links are opened by the plain reader, whose line holds the end of the link it was given.
        fun plain(id: String, code: Int, site: String, link: String) =
            VideoSites.classify("ERROR: [generic] $id: Unable to download webpage: HTTP Error $code: Refused (caused by <HTTPError $code: Refused>)", linkSite = site, link = link, mediaSite = true)
        assertEquals(VideoSites.MAY_NEED_LOGIN, plain("x", 404, "pinterest.com", "https://pin.it/x").code)
        for (link in listOf("https://www.reddit.com/r/pics/s/aB3", "https://redd.it/aB3", "https://www.reddit.com/u/someone/s/aB3/")) {
            assertEquals(VideoSites.MAY_NEED_LOGIN, plain("aB3", 403, "reddit.com", link).code)
            assertEquals("reddit.com", plain("aB3", 403, "reddit.com", link).site)
            assertEquals(VideoSites.RATE_LIMITED, plain("aB3", 429, "reddit.com", link).code)
        }
        assertEquals(VideoSites.RATE_LIMITED, plain("aB3?share_id=a b", 429, "reddit.com", "https://www.reddit.com/r/pics/s/aB3?share_id=a%20b").code)
        // An outside page that such a link leads to has a line of its own.
        assertEquals(VideoSites.FAILED, plain("clip", 404, "pinterest.com", "https://pin.it/x").code)
        assertEquals(VideoSites.FAILED, plain("clip", 403, "reddit.com", "https://www.reddit.com/r/pics/s/aB3").code)
        // A board has a reader of its own, and one yt-dlp adds later is told by its name.
        for (tag in listOf("PinterestCollection", "PinterestSomethingNew")) {
            fun board(code: Int) = VideoSites.classify("ERROR: [$tag] no-such-board: Unable to download JSON metadata: HTTP Error $code: Not Found", linkSite = "pinterest.com")
            for (code in listOf(403, 404)) assertEquals(VideoSites.MAY_NEED_LOGIN, board(code).code)
            assertEquals(VideoSites.RATE_LIMITED, board(429).code)
            assertEquals("pinterest.com", board(429).site)
        }
        // yt-dlp puts no name before a crash on an empty answer.
        assertEquals(VideoSites.MAY_NEED_LOGIN, VideoSites.classify("ERROR: 'NoneType' object is not subscriptable", linkSite = "pinterest.com").code)
        // With an account, "not found" means the pin is gone; only a refusal is about the account.
        val pinAccount = VideoSites.AccountUse("pinterest.com", SignInSource.BROWSER, emptyList())
        for (gone in listOf(pin, "ERROR: [Pinterest] 12: 'NoneType' object is not subscriptable")) {
            assertEquals(VideoSites.VIDEO_UNAVAILABLE, VideoSites.classify(gone, pinAccount, "pinterest.com").code)
        }
        assertEquals(VideoSites.SIGN_IN_REFUSED, VideoSites.classify("ERROR: [Pinterest] 12: HTTP Error 403: Forbidden", pinAccount, "pinterest.com").code)
        // A refusal is about the account on every post site, so it never says the site blocks Maglev, which has no Try again.
        for ((tag, site) in listOf("Reddit" to "reddit.com", "Tumblr" to "tumblr.com")) for (code in listOf(401, 403)) {
            val e = VideoSites.classify("ERROR: [$tag] 5: HTTP Error $code: Refused", VideoSites.AccountUse(site, SignInSource.BROWSER, emptyList()), site)
            assertEquals(VideoSites.SIGN_IN_REFUSED, e.code)
            assertEquals(site, e.site)
        }
        assertEquals(VideoSites.FAILED, VideoSites.classify("ERROR: [Pinterest] 12: HTTP Error 500: Server Error").code)

        fun after(site: String, code: String, signedIn: Boolean = false) = VideoSites.refusedPhotos(site, VideoSites.VideoSitesException(code, "x"), signedIn).code
        assertEquals(VideoSites.PHOTOS_REFUSED, after("X", VideoSites.NO_VIDEO))
        assertEquals(VideoSites.PHOTOS_REFUSED, after("X", VideoSites.NO_VIDEO, signedIn = true))
        assertEquals(VideoSites.FAILED, after("X", VideoSites.FAILED))
        assertEquals(VideoSites.MAY_NEED_LOGIN, after("Tumblr", VideoSites.NO_VIDEO))
        assertEquals(VideoSites.BLOCKS_READER, after("Tumblr", VideoSites.NO_VIDEO, signedIn = true))
        assertEquals(VideoSites.NO_VIDEO, after("Flickr", VideoSites.NO_VIDEO))

        assertTrue(PhotoReader.isCheckPage("<html><title>Checking your browser...</title></html>"))
        assertTrue(PhotoReader.isCheckPage("<title>Reddit</title><script>e.elements.namedItem(\"solution\").value=n,e.requestSubmit()</script>"))
        assertFalse(PhotoReader.isCheckPage("<title>A post about a solution</title><p>checking your browser</p>"))
    }

    /** 429 is the site limiting this phone or account: never a sign-in matter, and it stops a list. */
    @Test fun tooManyRequestsIsNeverAnAccountMatter() {
        for ((tag, site) in listOf("Pinterest" to "pinterest.com", "Reddit" to "reddit.com", "Tumblr" to "tumblr.com")) {
            val line = "ERROR: [$tag] 1: Unable to download webpage: HTTP Error 429: Too Many Requests"
            val withAccount = VideoSites.AccountUse(site, SignInSource.BROWSER, emptyList())
            for (use in listOf(null, withAccount)) {
                val e = VideoSites.classify(line, use, site)
                assertEquals(VideoSites.RATE_LIMITED, e.code)
                assertEquals(site, e.site)
            }
        }
    }

    /** Any page can answer 429. Only a media site's stops a list; an ordinary page stays a failed read that can be tried again and proves no video. */
    @Test fun tooManyRequestsOnAnOrdinaryPageIsAFailedRead() {
        val plain = "ERROR: [generic] page: Unable to download webpage: HTTP Error 429: Too Many Requests"
        val ordinary = VideoSites.classify(plain, linkSite = "blog.example")
        assertEquals(VideoSites.FAILED, ordinary.code)
        assertFalse(BatchRules.provesVideo(ordinary.code))
        assertEquals(VideoSites.FAILED, VideoSites.classify("ERROR: HTTP Error 429: Too Many Requests", linkSite = "blog.example").code)
        // Another site's reader on that page doesn't name the page.
        assertEquals(VideoSites.FAILED, VideoSites.classify("ERROR: [Streamable] x: HTTP Error 429: Too Many Requests", linkSite = "blog.example").code)
        // A site on Maglev's list, whatever reader ran, and one whose own reader says so.
        val listed = VideoSites.classify(plain, linkSite = "streamable.com", mediaSite = true)
        assertEquals(VideoSites.RATE_LIMITED, listed.code)
        assertEquals("streamable.com", listed.site)
        assertTrue(BatchRules.provesVideo(listed.code))
        assertEquals(VideoSites.RATE_LIMITED, VideoSites.classify("ERROR: [Dailymotion] x: HTTP Error 429: Too Many Requests", linkSite = "blog.example").code)
        val named = VideoSites.classify("ERROR: [Rutube] x: HTTP Error 429: Too Many Requests", linkSite = "rutube.ru")
        assertEquals(VideoSites.RATE_LIMITED, named.code)
        assertEquals("rutube.ru", named.site)
    }

    @Test fun aPinterestPhotoPinKeepsItsSizes() {
        val pin = JSONObject().put("extractor_key", "Pinterest").put("formats", org.json.JSONArray()).put("thumbnails", thumbs(236, 736, 1200))
        assertEquals(1, VideoSites.trim(pin).getJSONArray("images").length())
        val videoPin = JSONObject(pin.toString()).put("duration", 9.0)
        assertFalse(VideoSites.trim(videoPin).has("images"))
        assertTrue(VideoHosts.isPinterest("https://in.pinterest.com/pin/1/"))
    }

    @Test fun streamOnlyLockedLiveAndUpcomingAreTheirOwnErrors() {
        fun fmts(vararg p: Pair<String, Boolean>) = JSONObject().put(
            "formats", org.json.JSONArray(p.map { JSONObject().put("protocol", it.first).put("has_drm", it.second) }),
        )
        assertEquals(VideoSites.STREAM_ONLY, VideoSites.checkReadable(fmts("m3u8_native" to false, "http_dash_segments" to false))?.code)
        // Playlists the stream path can save (SoundCloud's AAC) make a readable page; picture-only, Opus and locked ones don't.
        fun stream(vcodec: String, acodec: String, drm: Boolean = false) = JSONObject()
            .put("protocol", "m3u8_native").put("url", "https://s.test/a.m3u8").put("vcodec", vcodec).put("acodec", acodec).put("has_drm", drm)
        fun read(vararg f: JSONObject) = JSONObject().put("formats", org.json.JSONArray(f.toList()))
        assertEquals(null, VideoSites.checkReadable(read(stream("none", "mp4a.40.2"))))
        assertEquals(VideoSites.STREAM_ONLY, VideoSites.checkReadable(read(stream("avc1.4D401F", "none")))?.code)
        assertEquals(VideoSites.STREAM_ONLY, VideoSites.checkReadable(read(stream("none", "opus")))?.code)
        assertEquals(VideoSites.PROTECTED, VideoSites.checkReadable(read(stream("none", "mp4a.40.2", drm = true)))?.code)
        assertEquals(VideoSites.PROTECTED, VideoSites.checkReadable(fmts("https" to true, "m3u8_native" to true))?.code)
        assertEquals(null, VideoSites.checkReadable(fmts("https" to false, "m3u8_native" to false)))
        assertEquals(VideoSites.LIVE, VideoSites.checkReadable(JSONObject().put("is_live", true))?.code)
        assertEquals(VideoSites.UPCOMING, VideoSites.checkReadable(JSONObject().put("live_status", "is_upcoming"))?.code)
        // A private video is unavailable, not a sign-in.
        assertEquals(VideoSites.VIDEO_UNAVAILABLE, VideoSites.classify("ERROR: Private video. Sign in if you've been granted access").code)
    }

    // The classify table of specs/video-sites-cookies: what a read with or without your account says on stderr.

    private val ytAuth = listOf(
        Cookie(".youtube.com", "/", "LOGIN_INFO", "login-info-value", 0L, true, true),
        Cookie(".youtube.com", "/", "SAPISID", "sapisid-value-1234", 0L, true, false),
    )
    private val withYoutube = VideoSites.AccountUse("youtube.com", SignInSource.BROWSER, ytAuth)
    private val ageGate = "ERROR: [youtube] x: Sign in to confirm your age. This video may be inappropriate for some users. " +
        "Use --cookies-from-browser or --cookies for the authentication."
    private val rotatedWarning = "WARNING: [youtube] The provided YouTube account cookies are no longer valid. " +
        "They have likely been rotated in the browser as a security measure."

    @Test fun ageGateWithoutAccountNeedsLogin() {
        val e = VideoSites.classify(ageGate, null, "youtube.com")
        assertEquals(VideoSites.NEEDS_LOGIN, e.code)
        assertEquals("youtube.com", e.site)
    }

    @Test fun ageGateWithGoodAccountIsBlocked() {
        val e = VideoSites.classify(ageGate, withYoutube, "youtube.com")
        assertEquals(VideoSites.BLOCKED_WITH_SIGN_IN, e.code)
        assertFalse(e.stale)
    }

    @Test fun rotatedCookiesAreRefusedAndStale() {
        val e = VideoSites.classify("$rotatedWarning\n$ageGate", withYoutube, "youtube.com")
        assertEquals(VideoSites.SIGN_IN_REFUSED, e.code)
        assertTrue(e.stale)
    }

    @Test fun rotatedWarningWithUnrelatedErrorIsNotASignIn() {
        val e = VideoSites.classify("$rotatedWarning\nERROR: [youtube] x: Requested format is not available", withYoutube, "youtube.com")
        assertEquals(VideoSites.FAILED, e.code)
        assertTrue(e.stale)
    }

    @Test fun warningsNeverMakeASignIn() {
        val a = VideoSites.classify(
            "WARNING: [youtube] x: sign in may help\nERROR: unable to download video data: HTTP Error 403: Forbidden", withYoutube, "youtube.com",
        )
        assertEquals(VideoSites.FAILED, a.code)
        val b = VideoSites.classify("WARNING: some cookies were dropped\nERROR: Unable to connect to host", null, "example.com")
        assertEquals(VideoSites.FAILED, b.code)
    }

    @Test fun privateVideoWithCookiesHintOffersSignIn() {
        val e = VideoSites.classify(
            "ERROR: [youtube] x: Private video. Sign in if you've been granted access to this video. Use --cookies for the authentication.",
            null, "youtube.com",
        )
        assertEquals(VideoSites.NEEDS_LOGIN, e.code)
    }

    @Test fun removedVideoStaysUnavailable() {
        val e = VideoSites.classify("ERROR: [youtube] x: Video unavailable. This video has been removed by the uploader", null, "youtube.com")
        assertEquals(VideoSites.VIDEO_UNAVAILABLE, e.code)
    }

    @Test fun embeddedVideoAsksForTheEmbeddedSite() {
        val e = VideoSites.classify("ERROR: [generic] Unable to download webpage\n$ageGate", null, "blog.example")
        assertEquals(VideoSites.NEEDS_LOGIN, e.code)
        assertEquals("youtube.com", e.site)
    }

    @Test fun otherSiteNamesItsOwnSite() {
        val e = VideoSites.classify("ERROR: [instagram] x: This content requires login. Use --cookies for the authentication.", null, "instagram.com")
        assertEquals(VideoSites.NEEDS_LOGIN, e.code)
        assertEquals("instagram.com", e.site)
    }

    @Test fun membersOnlyWithAccountIsRefused() {
        val e = VideoSites.classify(
            "ERROR: [youtube] x: This video is only available to members. Join this channel to get access.", withYoutube, "youtube.com",
        )
        assertEquals(VideoSites.SIGN_IN_REFUSED, e.code)
    }

    private val igAuth = listOf(
        Cookie(".instagram.com", "/", "sessionid", "ig-session-value-1234", 0L, true, true),
        Cookie(".instagram.com", "/", "ds_user_id", "123456789", 0L, true, false),
    )
    private val withInstagram = VideoSites.AccountUse("instagram.com", SignInSource.BROWSER, igAuth)

    @Test fun rateLimitIsItsOwnCode() {
        val msg = "ERROR: [youtube] x: This content isn't available, try again later. The current session has been rate-limited by YouTube for up to an hour."
        assertEquals(VideoSites.RATE_LIMITED, VideoSites.classify(msg, null, "youtube.com").code)
        assertEquals(VideoSites.RATE_LIMITED, VideoSites.classify(msg, withYoutube, "youtube.com").code)
    }

    @Test fun cookieValuesNeverSurviveTheScrub() {
        val e = VideoSites.classify("ERROR: Unable to connect: sapisid-value-1234", withYoutube, "youtube.com")
        assertFalse((e.message ?: "").contains("sapisid-value-1234"))
    }

    @Test fun aBatchTakesQuickLinksBeforeVideoPages() {
        val kinds = listOf("video", "torrent", "video", "file")
        fun next(vararg results: String, batch: Boolean = true): Int {
            val entries = JSONArray()
            results.forEachIndexed { i, result -> entries.put(JSONObject().put("result", result).put("kind", kinds[i])) }
            return BatchRules.nextIndex(entries, batch)
        }
        assertEquals(1, next("waiting", "waiting", "waiting", "waiting"))
        assertEquals(0, next("waiting", "waiting", "waiting", "waiting", batch = false))
        assertEquals(3, next("waiting", "added", "waiting", "waiting"))
        assertEquals(0, next("waiting", "added", "waiting", "added"))
        assertEquals(2, next("waiting", "reading", "adding", "waiting"))
        assertEquals(2, next("waiting", "waiting", "reading", "waiting"))
        assertEquals(-1, next("added", "failed", "stopped", "removed"))
    }

    @Test fun aSiteStopOnlyStopsVideoPagesOnThatSite() {
        assertEquals("youtube.com", BatchRules.siteOf("https://youtu.be/abc"))
        assertEquals("example.org", BatchRules.siteOf("https://www.example.org/a"))
        assertTrue(BatchRules.stoppedBy("video", "youtube.com", "youtube.com"))
        assertFalse(BatchRules.stoppedBy("video", "vimeo.com", "youtube.com"))
        assertFalse(BatchRules.stoppedBy("torrent", "youtube.com", "youtube.com"))
        // A link that isn't a file on a stopped site (an embed page) fails with the stop's code instead of reading it.
        assertEquals("youtube.com", BatchRules.siteOf("https://www.youtube.com/embed/abc"))
        assertEquals(VideoSites.RATE_LIMITED, BatchRules.guessStoppedBy("youtube.com", VideoSites.RATE_LIMITED))
        assertNull(BatchRules.guessStoppedBy("youtube.com", ""))
        assertNull(BatchRules.guessStoppedBy("", VideoSites.RATE_LIMITED))
    }

    /** What a list never reached goes on whatever stopped it; only a missing account keeps it for its own button. */
    @Test fun theRestOfAStoppedListGoesOn() {
        assertTrue(BatchRules.restGoesOn("other", withAccount = false))
        assertTrue(BatchRules.restGoesOn("account", withAccount = true))
        assertFalse(BatchRules.restGoesOn("account", withAccount = false))
    }

    /** yt-dlp's other readers of a site name that site; a reader of another site never does. */
    @Test fun everyReaderOfASiteNamesIt() {
        for ((tag, site) in listOf(
            "PinterestCollection" to "pinterest.com", "vm.tiktok" to "tiktok.com", "Bilibili category extractor" to "bilibili.com", "BiliBiliBangumi" to "bilibili.com",
            "nicovideo:search" to "nicovideo.jp", "SoundcloudEmbed" to "soundcloud.com", "youtube:tab" to "youtube.com",
        )) {
            assertEquals(site, SignInSites.siteForExtractor(tag))
            assertEquals(site, VideoSites.classify("ERROR: [$tag] x: HTTP Error 429: Too Many Requests").site)
        }
        for (tag in listOf("generic", "VKPlay", "NiconicoChannelPlus", "web.archive:youtube")) assertNull(SignInSites.siteForExtractor(tag))
    }

    /** A request waits for the connection and then for the answer: both together stay inside the lookup's limit. */
    @Test fun aShortPhotoLookupKeepsItsLimit() {
        val stop = PhotoReader.Stop()
        stop.begin(6_000)
        assertTrue(stop.wait() in 1..3_000)
        stop.begin()
        assertEquals(15_000, stop.wait())
    }

    @Test fun batchCountsAndUndoTargets() {
        val c = BatchRules.counts(listOf("added", "added", "duplicate", "removed", "waiting", "adding", "no_space"))
        assertEquals(2, c["added"]); assertEquals(1, c["duplicate"]); assertEquals(2, c["waiting"]); assertEquals(1, c["noSpace"])
        assertTrue(BatchRules.undoRemoves("added", false))
        assertFalse(BatchRules.undoRemoves("added", true))
        assertFalse(BatchRules.undoRemoves("duplicate", false))
    }

    @Test fun batchLinkRules() {
        assertTrue(BatchRules.fitsKind("torrent", "magnet:?xt=urn:btih:abc"))
        assertFalse(BatchRules.fitsKind("file", "magnet:?xt=urn:btih:abc"))
        assertFalse(BatchRules.needsNetwork("torrent", "magnet:?xt=urn:btih:abc"))
        assertTrue(BatchRules.needsNetwork("torrent", "https://a.test/x.torrent"))
        assertEquals("q1:e3", BatchRules.mark("q1", "e3"))
        val hash = "89abcdef0123456789abcdef0123456789abcdef"
        val marked = "https://indexer.example/download?id=7#x.maglev.private=1&xt=urn:btih:$hash"
        assertEquals(hash, BatchRules.trackerOnlyHash(marked))
        assertNull(BatchRules.trackerOnlyHash("https://indexer.example/a.torrent"))
        assertNull(BatchRules.trackerOnlyHash(marked.dropLast(1)))
        assertNull(BatchRules.trackerOnlyHash("magnet:?xt=urn:btih:$hash&x.maglev.private=1"))
        assertTrue(BatchRules.fitsKind("torrent", marked))
        // Undo deletes a torrent's files only when the engine found none of them on disk at the add.
        assertTrue(BatchRules.torrentFilesOurs(mapOf("files_were_there" to false)))
        assertFalse(BatchRules.torrentFilesOurs(mapOf("files_were_there" to true)))
        assertFalse(BatchRules.torrentFilesOurs(mapOf("id" to "abc")))
        assertFalse(BatchRules.torrentFilesOurs(null))
        assertEquals(1080, BatchRules.heightOf("1080p"))
        assertEquals(null, BatchRules.heightOf("audio"))
        assertEquals("timeout", BatchRules.resultFor("METADATA_TIMEOUT"))
    }

    @get:Rule val workTmp = TemporaryFolder()

    private fun workDir(): File = File(workTmp.root, "video-work")

    private fun makeQueue(
        id: String = "queue-1",
        batch: Boolean = true,
        entryCount: Int = 3,
        kind: String = "file",
        state: String = "running",
    ): JSONObject {
        val entries = JSONArray()
        for (i in 0 until entryCount) {
            val url = when (kind) {
                "torrent" -> "magnet:?xt=urn:btih:${"%040x".format(i + 1)}"
                "video" -> "https://example.com/watch?v=vid$i"
                else -> "https://example.com/files/item-$i.zip"
            }
            val e = JSONObject()
                .put("id", "e$i")
                .put("title", if (kind == "video") "" else "Item $i")
                .put("url", url)
                .put("result", "waiting")
            if (batch) e.put("kind", kind)
            entries.put(e)
        }
        return JSONObject()
            .put("id", id)
            .put("kind", "queue")
            .put("batch", batch)
            .put("title", "Test queue")
            .put("pageUrl", "")
            .put("quality", "720p")
            .put("signIn", VideoSites.SIGN_IN_AUTO)
            .put("state", state)
            .put("createdAt", 1_000L)
            .put("entries", entries)
    }

    private fun existingTransfers(count: Int = 200): Map<String, Any?> {
        val downloads = (0 until count).map { i ->
            mapOf<String, Any?>(
                "id" to "existing-$i",
                "page_url" to "https://other.example/watch?v=old$i",
                "origin" to "other-queue:e$i",
            )
        }
        val torrents = (0 until count / 2).map { i ->
            mapOf<String, Any?>(
                "id" to "%040x".format(10_000 + i),
            )
        }
        return mapOf("ok" to true, "downloads" to downloads, "torrents" to torrents)
    }

    @Test fun lazyLoadPopulatesCacheOnceAndReturnsIndependentCopies() {
        val dir = workDir()
        val syncs = AtomicInteger(0)
        val diskReads = AtomicInteger(0)
        val writer = WorkStore(syncFd = { syncs.incrementAndGet() })
        writer.save(dir, makeQueue("queue-a", entryCount = 2), sync = true)
        writer.save(
            dir,
            JSONObject()
                .put("id", "job-1")
                .put("kind", "job")
                .put("url", "https://www.youtube.com/watch?v=abc")
                .put("state", "reading")
                .put("createdAt", 2_000L),
            sync = true,
        )
        assertEquals(2, syncs.get())

        val reader = WorkStore(syncFd = { syncs.incrementAndGet() })
        reader.onDiskRead = { _, _ -> diskReads.incrementAndGet() }

        val first = reader.load(dir, "queue-a")!!
        assertEquals(1, diskReads.get())
        // Mutating the returned copy must not affect the cached object.
        first.put("state", "stopped")
        first.getJSONArray("entries").getJSONObject(0).put("result", "failed")

        assertEquals("running", reader.load(dir, "queue-a")!!.getString("state"))
        assertEquals("waiting", reader.load(dir, "queue-a")!!.getJSONArray("entries").getJSONObject(0).getString("result"))
        assertEquals(2, reader.all(dir).size)
        assertTrue(reader.exists(dir, "queue-a"))
        assertTrue(reader.busy(dir))
        assertEquals(setOf("queue-a", "job-1"), reader.liveIds(dir))
        assertEquals(1, reader.readingJobs(dir).size)
        assertEquals("youtube.com", reader.readingJobs(dir)[0].host)
        assertEquals(1, diskReads.get())
    }

    @Test fun unsyncedSaveRenamesAtomicallyAndSyncedSaveCallsSync() {
        val dir = workDir()
        val syncs = AtomicInteger(0)
        val store = WorkStore(syncFd = { syncs.incrementAndGet() })

        val q = makeQueue("queue-sync", entryCount = 2)
        store.save(dir, q, sync = true)
        assertEquals(1, syncs.get())

        q.getJSONArray("entries").getJSONObject(0).put("result", "adding")
        store.save(dir, q, sync = false)
        assertEquals(1, syncs.get())
        assertTrue(File(dir, "queue-sync.json").isFile)
        assertFalse(File(dir, "queue-sync.json.tmp").exists())

        // Reloading from disk after simulated restart sees the unsynced atomic rename.
        store.reset()
        val reloaded = store.load(dir, "queue-sync")!!
        assertEquals("adding", reloaded.getJSONArray("entries").getJSONObject(0).getString("result"))

        // Lifecycle checkpoint syncs explicitly.
        reloaded.put("state", "done")
        store.save(dir, reloaded, sync = true)
        assertEquals(2, syncs.get())
    }

    @Test fun putMemoryDoesNotWriteToDiskAndRevertsOnRestart() {
        val dir = workDir()
        val syncs = AtomicInteger(0)
        val writes = AtomicInteger(0)
        val store = WorkStore(syncFd = { syncs.incrementAndGet() })
        store.onWrite = { _, _, _ -> writes.incrementAndGet() }

        val q = makeQueue("queue-mem", batch = false, entryCount = 2, kind = "video")
        store.save(dir, q, sync = true)
        assertEquals(1, syncs.get())
        assertEquals(1, writes.get())

        val transient = store.load(dir, "queue-mem")!!
        transient.getJSONArray("entries").getJSONObject(0).put("result", "reading").put("title", "Temp title")
        store.putMemory(dir, transient)

        assertEquals(1, syncs.get())
        assertEquals(1, writes.get())
        assertEquals("reading", store.load(dir, "queue-mem")!!.getJSONArray("entries").getJSONObject(0).getString("result"))
        assertEquals("Temp title", store.load(dir, "queue-mem")!!.getJSONArray("entries").getJSONObject(0).getString("title"))

        // Process death clears memory: reading/intermediate title reset to waiting.
        store.reset()
        val afterRestart = store.load(dir, "queue-mem")!!.getJSONArray("entries").getJSONObject(0)
        assertEquals("waiting", afterRestart.getString("result"))
        assertEquals("", afterRestart.getString("title"))
    }

    @Test fun syncCheckpointFiresByEntryCountAndElapsedTime() {
        val now = AtomicLong(0L)
        val cp = SyncCheckpoint(everyEntries = 25, everyMs = 5_000L, clockMs = { now.get() })
        assertFalse(cp.shouldSync())
        repeat(24) { cp.noteEntrySettled() }
        assertFalse(cp.shouldSync())
        cp.noteEntrySettled()
        assertTrue(cp.shouldSync())
        cp.markSynced()
        assertFalse(cp.shouldSync())

        now.set(4_999L)
        assertFalse(cp.shouldSync())
        now.set(5_000L)
        assertTrue(cp.shouldSync())
        cp.markSynced()
        assertFalse(cp.shouldSync())
    }

    @Test fun claimLinkPerformsZeroSnapshotsAndTorrentSkipsRefreshedOther() {
        val dir = workDir()
        val store = WorkStore(syncFd = { })
        val addLock = Any()
        val cp = SyncCheckpoint()
        val snapshots = AtomicInteger(0)
        val q = makeQueue("queue-poll", batch = true, entryCount = 2, kind = "file")
        store.save(dir, q, sync = true)

        val claimed = PlaylistQueue.claimWithStore(
            store = store,
            dir = dir,
            lock = addLock,
            cp = cp,
            qid = "queue-poll",
            eid = "e0",
            there = null, // claimLink() passes null
            snapProvider = { snapshots.incrementAndGet(); emptyMap() },
        )
        assertTrue(claimed)
        assertEquals(0, snapshots.get())

        // Torrent entries skip refreshedOther() even when the same id appears in downloads().
        val torrentEntry = JSONObject().put("id", "t0").put("kind", "torrent").put("result", "adding")
        val snapWithMatchingDownload = mapOf(
            "ok" to true,
            "downloads" to listOf(mapOf<String, Any?>("id" to "abc", "origin" to "other")),
        )
        assertFalse(
            PlaylistQueue.settle(
                torrentEntry,
                mapOf("ok" to true, "id" to "abc"),
                batch = true,
                mark = "queue-poll:t0",
                recovering = false,
                knownId = "abc",
                isTorrent = true,
                snap = snapWithMatchingDownload,
            ),
        )
        assertEquals("added", torrentEntry.getString("result"))
        assertFalse(torrentEntry.optBoolean("preexisting"))

        // File entries still catch preexisting downloads via refreshedOther() using the passed snapshot.
        val fileEntry = JSONObject().put("id", "f0").put("kind", "file").put("result", "adding")
        assertFalse(
            PlaylistQueue.settle(
                fileEntry,
                mapOf("ok" to true, "id" to "abc"),
                batch = true,
                mark = "queue-poll:f0",
                recovering = false,
                isTorrent = false,
                snap = snapWithMatchingDownload,
            ),
        )
        assertEquals("duplicate", fileEntry.getString("result"))
        assertTrue(fileEntry.getBoolean("preexisting"))
    }

    @Test fun claimAndCommitDoNotHoldStateLockDuringSnapshotOrAdd() {
        val dir = workDir()
        val stateLock = Any()
        val store = WorkStore(stateLock = stateLock, syncFd = { })
        val addLock = Any()
        val cp = SyncCheckpoint()
        store.save(dir, makeQueue("queue-locks", batch = true, entryCount = 1, kind = "file"), sync = true)

        var stateLockHeldInSnap = true
        var stateLockHeldInAdd = true
        assertTrue(
            PlaylistQueue.claimWithStore(
                store = store,
                dir = dir,
                lock = addLock,
                cp = cp,
                qid = "queue-locks",
                eid = "e0",
                there = { false },
                snapProvider = {
                    stateLockHeldInSnap = Thread.holdsLock(stateLock)
                    emptyMap()
                },
            ),
        )
        assertFalse(stateLockHeldInSnap)

        val full = PlaylistQueue.commitWithStore(
            store = store,
            dir = dir,
            lock = addLock,
            cp = cp,
            qid = "queue-locks",
            eid = "e0",
            isHeld = { false },
            add = {
                stateLockHeldInAdd = Thread.holdsLock(stateLock)
                mapOf("ok" to true, "id" to "dl-0")
            },
        )
        assertEquals(false, full)
        assertFalse(stateLockHeldInAdd)
    }

    @Test fun changedRouteDuringCoverFetchLeavesTheEntryForAnotherRead() {
        val dir = workDir()
        val store = WorkStore(syncFd = { })
        val lock = Any()
        val cp = SyncCheckpoint(clockMs = { 0L })
        val id = "queue-route"
        store.save(dir, makeQueue(id, batch = false, entryCount = 1, kind = "video"), sync = true)
        assertTrue(PlaylistQueue.claimWithStore(store, dir, lock, cp, id, "e0", there = null))
        var proxy = "socks5h://a.test:1080"
        val routes = VideoRoutes { proxy }
        val first = routes.current().id
        proxy = "socks5h://b.test:1080"
        assertNull(PlaylistQueue.commitWithStore(store, dir, lock, cp, id, "e0", isHeld = { false }) {
            if (!routes.matches(first)) return@commitWithStore null
            error("stale answer reached add")
        })
        val entries = store.load(dir, id)!!.getJSONArray("entries")
        assertEquals("adding", entries.getJSONObject(0).getString("result"))
        assertEquals(0, BatchRules.nextIndex(entries, false))
    }

    @Test fun restartAfterUnsyncedAddingAdoptsDownloadWithoutDuplicating() {
        val dir = workDir()
        val syncs = AtomicInteger(0)
        val store = WorkStore(syncFd = { syncs.incrementAndGet() })
        val addLock = Any()
        val cp = SyncCheckpoint()
        val q = makeQueue("queue-crash", batch = true, entryCount = 2, kind = "file")
        store.save(dir, q, sync = true)
        assertEquals(1, syncs.get())

        // Unsynced `adding` write before addDownload.
        assertTrue(PlaylistQueue.claimWithStore(store, dir, addLock, cp, "queue-crash", "e0", there = null))
        assertEquals(1, syncs.get())

        // Engine received the download, then process died before commit wrote `added`.
        val snapAfterRestart = mapOf(
            "ok" to true,
            "downloads" to listOf(
                mapOf<String, Any?>("id" to "dl-created", "origin" to BatchRules.mark("queue-crash", "e0")),
            ),
            "torrents" to emptyList<Map<String, Any?>>(),
        )
        store.reset()

        val reloaded = store.load(dir, "queue-crash")!!
        val e0 = reloaded.getJSONArray("entries").getJSONObject(0)
        assertEquals("adding", e0.getString("result"))
        assertEquals("dl-created", PlaylistQueue.findAdd(reloaded, e0, snapAfterRestart))

        // Verify playlist video recovery by pageLinkMatches too.
        val pq = makeQueue("queue-pl", batch = false, entryCount = 1, kind = "video")
        val pe = pq.getJSONArray("entries").getJSONObject(0)
        val plSnap = mapOf(
            "ok" to true,
            "downloads" to listOf(
                mapOf<String, Any?>("id" to "vid-created", "page_url" to pe.getString("url")),
            ),
        )
        assertEquals("vid-created", PlaylistQueue.findAdd(pq, pe, plSnap))
        pe.put("id", VideoSiteInfo.postId(2, true, "original"))
        assertNull(PlaylistQueue.findAdd(pq, pe, plSnap))
        val ours = mapOf("origin" to BatchRules.mark(pq.getString("id"), pe.getString("id")), "id" to "chosen")
        assertEquals("chosen", PlaylistQueue.findAdd(pq, pe, mapOf("downloads" to listOf(ours))))
        assertNull(PlaylistQueue.findAdd(pq, pe, mapOf("ok" to true, "downloads" to emptyList<Map<String, Any?>>())))
    }

    @Test fun aFullQueueWritesItsEntriesWithFewSyncsAndOnePollEach() {
        runFullQueue(batch = true, kind = "file")
        runFullQueue(batch = false, kind = "video")
    }

    /** Runs a 500-entry queue through claim and commit: every entry is on disk at the end, with at most 22 fsyncs. */
    private fun runFullQueue(batch: Boolean, kind: String) {
        val dir = File(workTmp.root, "full-${if (batch) "batch" else "playlist"}-$kind")
        val syncs = AtomicInteger(0)
        val store = WorkStore(syncFd = { syncs.incrementAndGet() })
        val addLock = Any()
        val cp = SyncCheckpoint(clockMs = { 0L })
        val qid = if (batch) "queue-full-batch" else "queue-full-playlist"
        store.save(dir, makeQueue(qid, batch = batch, entryCount = PlaylistQueue.MAX_ENTRIES, kind = kind), sync = true)
        cp.markSynced()
        val snap = existingTransfers(200)
        val snapshots = AtomicInteger(0)
        for (i in 0 until PlaylistQueue.MAX_ENTRIES) {
            val eid = "e$i"
            val iterSnap = run { snapshots.incrementAndGet(); snap }
            assertFalse(PlaylistQueue.diskFull(iterSnap))
            if (!batch) {
                val reading = store.load(dir, qid)!!
                reading.getJSONArray("entries").getJSONObject(i).put("result", "reading").put("title", "Video $i")
                store.putMemory(dir, reading)
            }
            assertTrue(PlaylistQueue.claimWithStore(store = store, dir = dir, lock = addLock, cp = cp, qid = qid, eid = eid, there = null, snap = iterSnap))
            PlaylistQueue.commitWithStore(
                store = store, dir = dir, lock = addLock, cp = cp, qid = qid, eid = eid,
                snap = iterSnap, isHeld = { false }, add = { mapOf("ok" to true, "id" to "new-$i") },
            )
        }
        synchronized(addLock) {
            val done = store.load(dir, qid)!!
            done.put("state", "done")
            store.save(dir, done, sync = true)
        }
        store.reset()
        val finalQ = store.load(dir, qid)!!
        assertEquals("done", finalQ.getString("state"))
        val arr = finalQ.getJSONArray("entries")
        assertEquals(PlaylistQueue.MAX_ENTRIES, arr.length())
        for (i in 0 until arr.length()) assertEquals("added", arr.getJSONObject(i).getString("result"))
        assertTrue("Expected <= 22 syncs, got ${syncs.get()}", syncs.get() <= 22)
        assertEquals(PlaylistQueue.MAX_ENTRIES, snapshots.get())
    }

    @Test fun finishUndoReturnsFalseOnFailedSnapshotWithoutRemoving() {
        val q = makeQueue("queue-undo-err", batch = true, entryCount = 1, kind = "file", state = "undoing")
        q.getJSONArray("entries").getJSONObject(0)
            .put("result", "added")
            .put("downloadId", "dl-1")
        var removeCalled = false
        var commitCalled = false
        val done = PlaylistQueue.finishUndoWith(
            q = q,
            snap = emptyMap(),
            remove = { _, _, _, _ -> removeCalled = true; mapOf("ok" to true) },
            retryDelay = {},
            commit = { _, _, _ -> commitCalled = true },
        )
        assertFalse(done)
        assertFalse(removeCalled)
        assertFalse(commitCalled)
    }

    @Test fun finishUndoNeedsACompleteSnapshotForTheEntryKind() {
        val q = makeQueue("queue-undo-torrent", batch = true, entryCount = 1, kind = "torrent", state = "undoing")
        q.getJSONArray("entries").getJSONObject(0)
            .put("result", "added").put("downloadId", "hash").put("transferInstance", "instance")
        val incomplete = listOf(mapOf("ok" to true), mapOf("ok" to true, "torrents" to listOf(mapOf("name" to "missing ID"))))
        for (snap in incomplete) assertFalse(PlaylistQueue.finishUndoWith(
            q, snap, remove = { _, _, _, _ -> error("incomplete data cannot establish ownership") },
            retryDelay = {}, commit = { _, _, _ -> error("incomplete data cannot settle the receipt") },
        ))
        assertTrue(PlaylistQueue.finishUndoWith(
            q, mapOf("ok" to true, "torrents" to emptyList<Any>()),
            remove = { _, _, _, _ -> error("absent row cannot authorize deletion") },
            retryDelay = {}, commit = { removed, unconfirmed, status ->
                assertEquals(PlaylistQueue.UndoStatus.INCOMPLETE, status)
                assertTrue(removed.isEmpty())
                assertEquals(1, unconfirmed.size)
            },
        ))
    }

    @Test fun undoReportsKeptFilesButWaitsForRevokedAllFilesAccess() {
        for ((code, ends) in listOf("PERMISSION" to true, "ALL_FILES_ACCESS_OFF" to false)) {
            val q = makeQueue("queue-undo-$code", batch = true, entryCount = 1, kind = "file", state = "undoing")
            q.getJSONArray("entries").getJSONObject(0)
                .put("result", "added").put("downloadId", "dl-1").put("transferInstance", "original")
            val asked = ArrayList<Boolean>()
            var outcome: PlaylistQueue.UndoStatus? = null
            val done = PlaylistQueue.finishUndoWith(
                q = q,
                snap = mapOf("ok" to true, "downloads" to listOf(mapOf("id" to "dl-1", "transferInstance" to "original"))),
                remove = { id, torrent, withFiles, instance ->
                    assertEquals("dl-1", id)
                    assertFalse(torrent)
                    assertEquals("original", instance)
                    asked += withFiles
                    if (withFiles) mapOf("ok" to false, "code" to code) else mapOf("ok" to true)
                },
                retryDelay = {},
                commit = { removed, unconfirmed, status ->
                    assertTrue(removed.isEmpty())
                    assertEquals(setOf("e0"), unconfirmed)
                    outcome = status
                },
            )
            assertEquals(code, ends, done)
            if (ends) {
                assertEquals(listOf(true, false), asked)
                assertEquals(PlaylistQueue.UndoStatus.INCOMPLETE, outcome)
            } else {
                assertTrue(asked.isNotEmpty() && asked.all { it })
                assertNull(outcome)
            }
        }
    }

    @Test fun settleTreatsRefreshedFlagAsDuplicateEvenWithEmptySnap() {
        val fileEntry = JSONObject().put("id", "f0").put("kind", "file").put("result", "adding")
        assertFalse(
            PlaylistQueue.settle(
                fileEntry,
                mapOf("ok" to true, "id" to "existing-dl", "refreshed" to true),
                batch = true,
                mark = "queue-1:f0",
                recovering = false,
                isTorrent = false,
                snap = emptyMap(),
            ),
        )
        assertEquals("duplicate", fileEntry.getString("result"))
        assertTrue(fileEntry.getBoolean("preexisting"))
    }

    @Test fun ensureLoadedReportsUnreadableEmptyAndMismatchedFiles() {
        val dir = workDir()
        dir.mkdirs()
        File(dir, "corrupt.json").writeText("{not valid json")
        File(dir, "empty.json").writeBytes(ByteArray(0))
        File(dir, "wrong-stem.json").writeText(
            JSONObject()
                .put("id", "other-id")
                .put("kind", "job")
                .put("url", "https://example.com/v")
                .put("state", "reading")
                .toString(),
        )
        File(dir, "good-job.json").writeText(
            JSONObject()
                .put("id", "good-job")
                .put("kind", "job")
                .put("url", "https://example.com/v")
                .put("state", "reading")
                .put("createdAt", 1L)
                .toString(),
        )

        val reported = mutableListOf<String>()
        val store = WorkStore(
            syncFd = {},
            onUnreadable = { name, _ -> synchronized(reported) { reported.add(name) } },
        )
        val loaded = store.all(dir)
        assertEquals(listOf("good-job"), loaded.map { it.getString("id") })
        assertEquals(setOf("corrupt.json", "empty.json", "wrong-stem.json"), reported.toSet())
    }

    @Test fun aFailedAddIsOnDiskBeforeTheNextWrite() {
        val dir = workDir()
        val store = WorkStore(syncFd = { })
        val addLock = Any()
        val cp = SyncCheckpoint(clockMs = { 0L })
        store.save(dir, makeQueue("queue-fail", batch = true, entryCount = 2, kind = "file"), sync = true)
        assertTrue(PlaylistQueue.claimWithStore(store, dir, addLock, cp, "queue-fail", "e0", there = null))
        PlaylistQueue.commitWithStore(
            store = store, dir = dir, lock = addLock, cp = cp, qid = "queue-fail", eid = "e0",
            isHeld = { false }, add = { mapOf("ok" to false, "code" to "HTTP_ERROR") },
        )
        // Killed right after: the entry must not come back at `adding` and run again.
        store.reset()
        val e0 = store.load(dir, "queue-fail")!!.getJSONArray("entries").getJSONObject(0)
        assertEquals("failed", e0.getString("result"))
        assertEquals("HTTP_ERROR", e0.getString("code"))
    }

    @Test fun aPlaylistDuplicateIsOnDiskSoARestartNeverTakesItAsOurs() {
        val dir = workDir()
        val store = WorkStore(syncFd = { })
        val addLock = Any()
        val cp = SyncCheckpoint(clockMs = { 0L })
        store.save(dir, makeQueue("queue-dup", batch = false, entryCount = 2, kind = "video"), sync = true)
        assertTrue(PlaylistQueue.claimWithStore(store, dir, addLock, cp, "queue-dup", "e0", there = null))
        PlaylistQueue.commitWithStore(
            store = store, dir = dir, lock = addLock, cp = cp, qid = "queue-dup", eid = "e0",
            isHeld = { false }, add = { mapOf("ok" to false, "code" to "DUPLICATE") },
        )
        store.reset()
        val e0 = store.load(dir, "queue-dup")!!.getJSONArray("entries").getJSONObject(0)
        assertEquals("duplicate", e0.getString("result"))
    }

    @Test fun anEmptyQueueFileAfterAPowerCutLoadsTheLastSyncedCopy() {
        val dir = workDir()
        val store = WorkStore(syncFd = { })
        val q = makeQueue("queue-bak", batch = true, entryCount = 2, kind = "file")
        store.save(dir, q, sync = true)
        q.getJSONArray("entries").getJSONObject(0).put("result", "adding")
        store.save(dir, q, sync = false)
        // A power cut after the unsynced rename can leave the file empty.
        File(dir, "queue-bak.json").writeBytes(ByteArray(0))
        store.reset()
        val loaded = store.load(dir, "queue-bak")!!
        assertEquals("waiting", loaded.getJSONArray("entries").getJSONObject(0).getString("result"))
        // A forgotten item takes its copy with it, so it never comes back.
        store.delete(dir, "queue-bak")
        assertFalse(File(dir, "queue-bak.json.bak").exists())
        store.reset()
        assertNull(store.load(dir, "queue-bak"))
    }
}
