package com.maglev.engine.share

import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class QuietReaderTest {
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
        val missing = mapOf("ok" to false, "code" to "HTTP_STATUS", "http_status" to 404)
        assertEquals(QuickShareAdd.Answer.Unclear(file), QuickShareAdd.unclear(file, json, mayBePage = true))
        assertEquals(QuickShareAdd.Answer.Unclear(QuickShareAdd.Answer.Failed), QuickShareAdd.unclear(QuickShareAdd.Answer.Failed, missing, mayBePage = true))
        assertSame(file, QuickShareAdd.unclear(file, json, mayBePage = false))
        assertSame(file, QuickShareAdd.unclear(file, mapOf("ok" to true, "content_type" to "video/mp4"), mayBePage = true))
        for (kept in listOf(QuickShareAdd.Answer.Busy, QuickShareAdd.Answer.Expired, QuickShareAdd.Answer.Page)) {
            assertSame(kept, QuickShareAdd.unclear(kept, missing, mayBePage = true))
        }
    }

    @Test fun onlyAReadThatLearnedNothingGivesTheServersAnswerBack() {
        for (code in listOf("SITE_NO_VIDEO", "SITE_FAILED", "SITE_NOT_SUPPORTED", "NETWORK", "READ_TIMEOUT")) assertTrue(code, QuickVideoFlow.saysNothing(code))
        for (code in listOf("SITE_NEEDS_LOGIN", "SITE_PROTECTED", "SITE_BLOCKS_READER", "SITE_RATE_LIMITED", "STREAM_LIVE")) assertTrue(code, !QuickVideoFlow.saysNothing(code))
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
