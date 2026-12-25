package com.maglev.engine.videosites

import java.io.File
import org.json.JSONObject
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * Not a test of the app: runs the real trim, checkReadable and classify over yt-dlp answers saved by
 * scripts/site-support/probe.mjs, so the site report says what Maglev itself would make of them. Does nothing unless
 * MAGLEV_SITE_DUMPS names the folder of answers.
 */
class SiteSupportVerdictTest {
    @Test fun verdicts() {
        val from = System.getenv("MAGLEV_SITE_DUMPS")
        assumeTrue(!from.isNullOrBlank())
        val out = File(System.getenv("MAGLEV_SITE_VERDICTS")!!).also { it.parentFile?.mkdirs() }
        val dumps = File(from!!).walk().filter { it.isFile && it.extension == "json" }.toList()
        out.bufferedWriter().use { w ->
            for (file in dumps) {
                val dump = JSONObject(file.readText())
                val line = JSONObject().put("id", dump.getString("id")).put("site", dump.getString("site"))
                try {
                    judge(dump, line)
                } catch (t: Throwable) {
                    line.put("crash", t.toString().take(300))
                }
                w.write(line.toString())
                w.newLine()
            }
        }
    }

    private fun judge(dump: JSONObject, line: JSONObject) {
        val url = dump.getString("url")
        if (!dump.getBoolean("ok")) {
            line.put("code", VideoSites.classify(dump.optString("stderr")).code)
            return
        }
        val raw = dump.getJSONObject("raw")
        // The two checks finishVideo makes around trim; they are private there.
        if (VideoHosts.isPinterest(url) && VideoSites.boardTooLarge(raw)) {
            line.put("code", VideoSites.FAILED)
            return
        }
        val position = if (VideoHosts.isInstagram(url) || VideoHosts.isPinterest(url)) VideoHosts.photoPosition(url) else null
        val trimmed = VideoSites.trim(raw, position)
        val empty = (trimmed.optJSONArray("formats")?.length() ?: 0) == 0 && !trimmed.has("images")
        if (empty && (VideoHosts.isInstagram(url) || VideoHosts.isPinterest(url))) {
            line.put("code", VideoSites.NO_VIDEO)
            return
        }
        VideoSites.checkReadable(trimmed)?.let { line.put("code", it.code) }
        line.put("trimmed", trimmed)
    }
}
