package com.maglev.engine.videosites

import java.io.File
import java.security.MessageDigest
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The table scripts/test-video-sites.js runs against utils/readerSites.ts, so the screen and the share card agree. */
class ReaderSitesTest {
    private val sites = ReaderSites.parse(File("../../../constants/readerSites.json").readText())
    private val hosts = VideoHosts.parse(File("../../../constants/videoHosts.json").readText())

    @Test fun everyAnswerLeadsWhereTheAppSends() {
        assertTrue(sites.size > 800)
        val rows = JSONArray(File("../../../scripts/fixtures/video-sites/file-check.json").readText())
        assertTrue(rows.length() > 20)
        for (i in 0 until rows.length()) {
            val row = rows.getJSONObject(i)
            val url = row.getString("url")
            val answer = row.getJSONObject("answer")
            val probe = answer.keys().asSequence().associateWith { k -> answer.get(k).takeIf { it != JSONObject.NULL } }
            val may = ReaderSites.mayBePage(sites, hosts, url)
            assertEquals("$url may be a page", row.getBoolean("mayBePage"), may)
            assertEquals("$url $answer", row.getString("then").uppercase(), ReaderSites.afterCheck(probe, may).name)
        }
    }

    @Test fun onlyDataWaitsForAPageThatWasReallyRead() {
        for (mime in listOf("application/json", "application/ld+json; charset=utf-8", "text/javascript", "application/xml", "text/xml", "TEXT/PLAIN")) {
            assertTrue(mime, ReaderSites.isData(mime, ""))
            assertTrue(mime, ReaderSites.isData(mime, "watch.php"))
        }
        assertTrue(ReaderSites.isData(null, "player.json") && ReaderSites.isData("application/octet-stream", "app.js"))
        for ((mime, name) in listOf(
            "video/mp4" to "", "audio/mpeg" to "a.mp3", "image/svg+xml" to "", "application/pdf" to "a.pdf", "application/zip" to "",
            "application/vnd.android.package-archive" to "app.apk", "text/plain" to "film.mp4", "text/plain" to "app.apk", "application/octet-stream" to "",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document" to "", null to "",
        )) assertFalse("$mime $name", ReaderSites.isData(mime, name))
    }

    @Test fun aReadThatNeverHappenedProvesNothing() {
        for (code in listOf("READ_TIMEOUT", "NETWORK", "SITE_READER_FAILED", "VIDEO_SITES_UNAVAILABLE", "SITE_RATE_LIMITED", "SITE_NEEDS_LOGIN", "SIGN_IN_MISSING"))
            assertTrue(code, ReaderSites.notRead(code))
        for (code in listOf("SITE_NO_VIDEO", "SITE_NO_FORMAT", "SITE_NOT_SUPPORTED", "SITE_PROTECTED", "STREAM_LIVE", "SITE_FAILED"))
            assertFalse(code, ReaderSites.notRead(code))
        // The kept file is only reached by reading again.
        val kept = JSONObject().put("file", JSONObject().put("name", "a.json"))
        assertEquals("try_again", VideoJobs.stepOf(kept, "SITE_RATE_LIMITED"))
        assertEquals("open", VideoJobs.stepOf(kept, "SITE_NEEDS_LOGIN"))
        assertEquals("show", VideoJobs.stepOf(JSONObject(), "SITE_RATE_LIMITED"))
    }

    /** The file holds SHA-256 hashes: a host is left out when it, or a domain above it, is among them. */
    @Test fun noSiteThatIsLeftOutIsInTheList() {
        val arr = JSONObject(File("../../../scripts/fixtures/video-sites/left-out-sites.json").readText()).getJSONArray("sha256")
        val out = (0 until arr.length()).mapTo(HashSet()) { arr.getString(it) }
        fun sha(text: String) = MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).joinToString("") { "%02x".format(it) }
        fun isOut(host: String): Boolean {
            val labels = host.removePrefix("*.").split('.')
            return labels.indices.any { sha(labels.drop(it).joinToString(".")) in out }
        }
        assertTrue(out.size > 40)
        assertTrue(isOut("mail.google.com") && isOut("*.any.mail.google.com") && !isOut("google.com"))
        assertEquals(emptyList<String>(), (sites + hosts.map { it.host }).filter { isOut(it) })
    }

    @Test fun anUnreadableListKnowsNoSite() {
        assertTrue(ReaderSites.parse("{}").isEmpty())
    }
}
