package com.maglev.engine.videosites

import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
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

    @Test fun anUnreadableListKnowsNoSite() {
        assertTrue(ReaderSites.parse("{}").isEmpty())
    }
}
