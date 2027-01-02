package com.maglev.engine.share

import com.maglev.engine.WithEnglishTexts
import com.maglev.engine.videosites.VideoJobs
import com.maglev.engine.videosites.VideoSites
import com.maglev.engine.videosites.WorkStore
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class QuietReaderTest : WithEnglishTexts() {
    @get:Rule val disk = TemporaryFolder()

    private val probes = mapOf(
        "NOT_A_FILE" to QuickShareAdd.Answer.Page,
        "LINK_REFUSED" to QuickShareAdd.Answer.Forbidden,
    )

    private fun shownAfterProbe(probe: String, readError: String): String {
        val answer = QuickShareAdd.answerOf(mapOf("ok" to false, "code" to probe))
        assertSame(probe, probes.getValue(probe), answer)
        val quiet = answer == QuickShareAdd.Answer.Page || answer == QuickShareAdd.Answer.Forbidden
        return QuickVideoFlow.codeShown(readError, viaPage = quiet)
    }

    @Test fun startupFailureOffersRetryAfterEitherProbe() {
        for (probe in probes.keys) {
            val shown = shownAfterProbe(probe, "SITE_READER_FAILED")
            assertEquals(probe, "SITE_READER_FAILED", shown)
            assertTrue(probe, QuickShareText.errorBody(shown).contains("Android Settings"))
            assertEquals(probe, ErrorStep.RETRY to ErrorStep.CLOSE, VideoErrorSteps.of(shown))
        }
    }

    @Test fun pendingRestoreExplainsRestartAfterEitherProbe() {
        for (probe in probes.keys) {
            val shown = shownAfterProbe(probe, "SITE_RESTORE_PENDING")
            assertEquals(probe, "SITE_RESTORE_PENDING", shown)
            assertTrue(probe, QuickShareText.errorBody(shown).startsWith("Restart Maglev"))
            assertEquals(probe, ErrorStep.CLOSE to null, VideoErrorSteps.of(shown))
        }
    }

    @Test fun anUnclearAnswerIsKeptForAfterTheRead() {
        val file = QuickShareAdd.Answer.File(QuickShareAdd.Info("episode", 10L, null, null, expired = false))
        val json = mapOf("ok" to true, "content_type" to "application/json")
        val broken = mapOf("ok" to false, "code" to "HTTP_STATUS", "http_status" to 500)
        assertEquals(QuickShareAdd.Answer.Unclear(file), QuickShareAdd.unclear(file, json, mayBePage = true))
        assertEquals(QuickShareAdd.Answer.Unclear(QuickShareAdd.Answer.Failed), QuickShareAdd.unclear(QuickShareAdd.Answer.Failed, broken, mayBePage = true))
        for (status in listOf(401, 402, 404, 407, 410, 451, 511)) {
            val said = mapOf("ok" to false, "code" to "HTTP_STATUS", "http_status" to status)
            assertSame("$status", QuickShareAdd.Answer.Failed, QuickShareAdd.unclear(QuickShareAdd.Answer.Failed, said, mayBePage = true))
        }
        assertSame(file, QuickShareAdd.unclear(file, json, mayBePage = false))
        assertSame(file, QuickShareAdd.unclear(file, mapOf("ok" to true, "content_type" to "video/mp4"), mayBePage = true))
        for (kept in listOf(QuickShareAdd.Answer.Busy, QuickShareAdd.Answer.Expired, QuickShareAdd.Answer.Page)) {
            assertSame(kept, QuickShareAdd.unclear(kept, broken, mayBePage = true))
        }
    }

    @Test fun aClearNoIsFinalWhateverPageComesWithIt() {
        fun answer(code: String, status: Int) = QuickShareAdd.answerOf(mapOf("ok" to false, "code" to code, "http_status" to status))
        for (status in listOf(429, 503, 509, 529)) assertSame("$status", QuickShareAdd.Answer.Busy, answer("HTTP_STATUS", status))
        assertSame(QuickShareAdd.Answer.Busy, answer("SITE_CHECK", 429))
        assertSame(QuickShareAdd.Answer.Failed, answer("SITE_CHECK", 401))
        for (status in listOf(403, 503)) assertSame("$status", QuickShareAdd.Answer.Forbidden, answer("SITE_CHECK", status))
    }

    /** An engine that didn't start, or took all the time, says nothing about the link: a page that is read goes on. */
    @Test fun noAnswerIsNotTheServersNo() {
        assertEquals(QuickShareAdd.Answer.Unclear(QuickShareAdd.Answer.Failed), QuickShareAdd.noAnswer(mayBePage = true))
        assertEquals(QuickShareAdd.Answer.Failed, QuickShareAdd.noAnswer(mayBePage = false))
        assertEquals(QuickShareAdd.noAnswer(true), QuickShareAdd.askServer("https://www.lego.com/en-us/videos/x", 0, mayBePage = true))
    }

    @Test fun onlyAReadThatLearnedNothingGivesTheServersAnswerBack() {
        for (code in listOf("SITE_NO_VIDEO", "SITE_FAILED", "SITE_NOT_SUPPORTED", "NETWORK", "READ_TIMEOUT")) assertTrue(code, QuickVideoFlow.saysNothing(code))
        for (code in listOf("SITE_NEEDS_LOGIN", "SITE_PROTECTED", "SITE_BLOCKS_READER", "SITE_RATE_LIMITED", "STREAM_LIVE")) assertTrue(code, !QuickVideoFlow.saysNothing(code))
    }

    /** What the card shows for each answer of the server and each way the page read can stand, a late answer included. */
    @Test fun onlyAVideoReallyFoundReplacesAFile() {
        val info = QuickShareAdd.Info("episode", 10L, null, null)
        val file = QuickShareAdd.Answer.File(info)
        val doubtful = QuickShareAdd.Answer.Unclear(file)
        val broken = QuickShareAdd.Answer.Unclear(QuickShareAdd.Answer.Failed)
        fun shown(said: QuickShareAdd.Answer?) = QuickShareAdd.PageRead.values().map { QuickShareAdd.shownOf(said, it) }
        val (read, server, wait) = Triple(QuickShareAdd.Shown.READ, QuickShareAdd.Shown.SERVER, QuickShareAdd.Shown.WAIT)
        // In the order running, empty, refused.
        assertEquals("no answer yet", listOf(read, wait, wait), shown(null))
        assertEquals("a file", listOf(server, server, server), shown(file))
        assertEquals("JSON or a script", listOf(read, server, server), shown(doubtful))
        assertEquals("an error", listOf(read, server, read), shown(broken))
        for (page in listOf(QuickShareAdd.Answer.Page, QuickShareAdd.Answer.Forbidden)) assertEquals(listOf(read, read, read), shown(page))
        // A paywall, a missing page and a sign-in come as Failed, a 429 or 503 as Busy: the server's own no is final.
        for (no in listOf(QuickShareAdd.Answer.Failed, QuickShareAdd.Answer.Busy, QuickShareAdd.Answer.Expired)) {
            assertEquals(listOf(server, server, server), shown(no))
        }
    }

    /** What was true at the tap, read back from disk as after a restart, when private browsing has changed since. */
    @Test fun aJobKeepsWhetherPrivateBrowsingWasOpenAtTheTap() {
        val info = QuickShareAdd.Info("episode", 10L, null, null)
        val dir = disk.newFolder()
        // A video or a post has no file to end on, and its page read keeps private browsing all the same.
        for ((id, file, ask) in listOf(Triple("job-known", info, false), Triple("job-asks", null, true), Triple("job-video", null, false))) {
            for (held in listOf(true, false)) {
                val job = JSONObject().put("id", id).put("kind", "job").put("state", "reading").put("signIn", VideoSites.SIGN_IN_AUTO)
                VideoJobs.rememberTap(job, file, askFile = ask, noSession = held)
                WorkStore().save(dir, job)
                val restored = checkNotNull(WorkStore().load(dir, id))
                assertEquals(id, held, VideoJobs.noSessionOf(restored) { !held })
                assertEquals(id, if (held) VideoSites.SIGN_IN_OFF else VideoSites.SIGN_IN_AUTO, restored.getString("signIn"))
                assertEquals("Transfers opens the link again as it was: $id", held, VideoJobs.toMap(restored)["private"])
            }
        }
        // Saved by a version that didn't keep it: what is true now decides for its file, and its read goes on as it was.
        for (now in listOf(true, false)) assertEquals(now, VideoJobs.noSessionOf(JSONObject().put("askFile", true)) { now })
        assertEquals(false, VideoJobs.toMap(JSONObject().put("id", "job-old"))["private"])
    }

    /** The rule of `privateReadMode` in utils/signIn.ts: only Try again with my account brings the account into a private read. */
    @Test fun theCardReadsWithoutYourAccountWhilePrivateBrowsingIsOpen() {
        val (auto, on, off) = Triple(VideoSites.SIGN_IN_AUTO, VideoSites.SIGN_IN_ON, VideoSites.SIGN_IN_OFF)
        assertEquals(listOf(off, on, off), listOf(auto, on, off).map { QuickVideoFlow.modeFor(it, held = true) })
        assertEquals(listOf(auto, on, off), listOf(auto, on, off).map { QuickVideoFlow.modeFor(it, held = false) })
    }

    @Test fun aFileOfAPrivateJobNeverAsksForTheNormalSession() {
        val held = QuickShareAdd.namedOptions("episode.mp4", paused = true, noSession = true) { fail("the normal session was asked"); emptyMap() }
        assertEquals(true, held["privateTab"])
        assertFalse("headers" in held)
        assertEquals(listOf("episode.mp4", true, true), listOf(held["name"], held["paused"], held["queued"]))
        assertEquals("Stats is told to keep no site", mapOf("via" to "share", "noSite" to true), held["stats"])
        val cookie = mapOf("Cookie" to "a=1")
        val normal = QuickShareAdd.namedOptions("", paused = false, noSession = false) { cookie }
        assertEquals(cookie, normal["headers"])
        assertEquals(mapOf("via" to "share"), normal["stats"])
        for (key in listOf("privateTab", "name", "paused", "queued")) assertNull(key, normal[key])
        assertFalse("headers" in QuickShareAdd.namedOptions("", paused = false, noSession = false) { emptyMap() })
    }

    @Test fun aNamedQueuedFallbackUsesTheCheckedDestinationAndDoesNotReadPrivateHeaders() {
        val info = QuickShareAdd.Info("episode.mp4", null, null, null, mime = "video/mp4")
        val url = "https://example.test/episode"
        val result = QuickShareAdd.addNamedChecked(
            url, info, paused = true, noSession = true,
            lookup = { link, hints ->
                assertEquals(url, link)
                assertEquals(mapOf("name" to "episode.mp4", "duplicateMime" to "video/mp4"), hints)
                mapOf("ok" to true, "plan" to "selected-tree")
            },
            add = { link, options ->
                assertEquals(url, link)
                assertEquals("check", options["duplicateAction"])
                assertEquals("selected-tree", options["duplicatePlan"])
                assertEquals("video/mp4", options["duplicateMime"])
                assertEquals(true, options["paused"])
                assertEquals(true, options["queued"])
                assertEquals(true, options["privateTab"])
                assertFalse("headers" in options)
                mapOf("ok" to true, "id" to "new")
            },
        ) { error("private fallback must not read normal headers") }
        assertEquals("new", VideoJobs.newDownloadId(result))
    }

    @Test fun aNamedFallbackCannotAddOrOwnAnUncheckedOrConflictingFile() {
        val info = QuickShareAdd.Info("episode.mp4", null, null, null, plan = "previous-tree")
        for ((lookup, code) in listOf(
            mapOf("ok" to false) to "CHECK_LINK",
            mapOf("ok" to true) to "CHECK_LINK",
            mapOf("ok" to true, "plan" to "different-tree") to "CHECK_LINK",
            mapOf("ok" to true, "conflict" to mapOf("id" to "existing"), "plan" to "previous-tree") to "DUPLICATE",
        )) {
            val result = QuickShareAdd.addNamedChecked(
                "https://example.test/different-url", info, paused = true, noSession = true,
                lookup = { _, _ -> lookup }, add = { _, _ -> error("invalid lookup cannot add") },
            ) { error("no sign-in before local admission") }
            assertEquals(code, result["code"])
            assertNull(VideoJobs.newDownloadId(result))
        }
    }

    @Test fun unknownAndNoVideoRepliesKeepThePageFallback() {
        for (probe in probes.keys) {
            for (code in listOf("UNRECOGNIZED_READER_ERROR", "SITE_NO_VIDEO")) {
                val shown = shownAfterProbe(probe, code)
                assertEquals("$probe / $code", "SITE_NOT_SUPPORTED", shown)
                assertEquals(ErrorStep.BROWSER to ErrorStep.CLOSE, VideoErrorSteps.of(shown))
            }
        }
    }
}
