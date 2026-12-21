package com.maglev.engine.ui.screens.assistant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The glossary scan against utils/assistant/jargonScan.ts. The expected segments are that
 * function's output for the same text (run once with node against the TS source).
 */
class JargonScanTest {
    private fun keys(text: String): List<Pair<String, String?>> = scanJargon(text).map { it.text to it.key }

    @Test
    fun `quality tokens become terms, longest first`() {
        assertEquals(
            listOf(
                "A " to null,
                "WEB-DL" to "webdl",
                " copy at " to null,
                "1080p" to "1080p",
                ", " to null,
                "x265" to "x265",
                ", " to null,
                "10-bit" to "10bit",
                "." to null,
            ),
            keys("A WEB-DL copy at 1080p, x265, 10-bit."),
        )
        assertEquals(
            listOf("HDR10+" to "hdr10plus", " beats " to null, "HDR10" to "hdr10", ", and " to null, "MULTi" to "multi", " is multi." to null),
            keys("HDR10+ beats HDR10, and MULTi is multi."),
        )
        assertEquals(
            listOf("The 3D " to null, "4K" to "2160p", " version of a " to null, "2160p" to "2160p", " " to null, "Blu-ray" to "bluray", " with " to null, "DTS-HD" to "dtshd", " and " to null, "TrueHD" to "truehd", " " to null, "Atmos" to "atmos", "." to null),
            keys("The 3D 4K version of a 2160p Blu-ray with DTS-HD and TrueHD Atmos."),
        )
    }

    @Test
    fun `longer terms match in any casing, short ones only as written`() {
        // Web-dl/webdl are longer than four letters: any casing.
        assertEquals(listOf("Web-dl" to "webdl", " and " to null, "web-dl" to "webdl", " but not " to null, "webdl" to "webdl", " inside a word: myweb-dlx" to null), keys("Web-dl and web-dl but not webdl inside a word: myweb-dlx"))
        // CAM is short: Cam does not match, CAM does.
        assertEquals(listOf("CAM" to "cam", " is short; cameo has cam inside it; " to null, "CAM" to "cam", "!" to null), keys("CAM is short; cameo has cam inside it; CAM!"))
        assertEquals(listOf("Cam" to null), keys("Cam"))
    }

    @Test
    fun `nothing matches inside a word, and no terms is one plain segment`() {
        assertEquals(listOf("mywebdlx" to null), keys("mywebdlx"))
        assertEquals(listOf("No terms here at all." to null), keys("No terms here at all."))
        assertEquals(emptyList<Pair<String, String?>>(), keys(""))
    }

    @Test
    fun `a message offers each distinct term once, in order, up to the limit`() {
        val terms = jargonTerms("WEB-DL again WEB-DL, then 1080p and x265 and 10-bit")
        assertEquals(listOf("webdl", "1080p", "x265", "10bit"), terms.map { it.key })
        assertEquals(listOf("webdl", "1080p"), jargonTerms("WEB-DL 1080p x265", max = 2).map { it.key })
        assertNull(jargonTerms("plain words").firstOrNull()?.key)
    }

    @Test
    fun `an entry is explained by its key, and unknown keys are null`() {
        val webdl = explain("webdl")
        assertEquals("WEB-DL", webdl?.label)
        assertEquals(listOf("WEBDL"), webdl?.aka)
        assertEquals(true, webdl?.chip)
        assertEquals("3D", explain("3d")?.label)
        assertNull(explain("nope"))
        assertNull(explain(null))
    }
}
