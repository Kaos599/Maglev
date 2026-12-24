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
