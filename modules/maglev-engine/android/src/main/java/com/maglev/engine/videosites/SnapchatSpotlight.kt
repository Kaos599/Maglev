package com.maglev.engine.videosites

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.util.concurrent.ExecutionException
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** Read the requested public Spotlight clip from structured data or the page feed. */
internal object SnapchatSpotlight {
    private val script = Regex("""<script\b[^>]*?\stype\s*=\s*["']application/ld\+json["'][^>]*>(.*?)</script\s*>""",
        setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))
    private val duration = Regex("""PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?""")

    // DNS may ignore interrupts, even inside responseCode. Cap lingering calls and never queue more behind them.
    private val lookups = ThreadPoolExecutor(0, 4, 30, TimeUnit.SECONDS, SynchronousQueue()) { task ->
        Thread(task, "maglev-spotlight").apply { isDaemon = true }
    }

    /** Keep the caller responsive to Stop and the page deadline, including before a connection exists. */
    fun <T> bounded(checkStop: () -> Unit, lookup: () -> T): T {
        checkStop()
        val pending = lookups.submit<T> { lookup() }
        try {
            while (true) {
                val result = try {
                    pending.get(100, TimeUnit.MILLISECONDS)
                } catch (_: TimeoutException) {
                    checkStop()
                    continue
                }
                checkStop()
                return result
            }
        } catch (e: ExecutionException) {
            checkStop()
            throw e.cause ?: e
        } finally {
            pending.cancel(true)
        }
    }

    /** Bound the decompressed page and check cancellation even if the server keeps sending data. */
    fun readHtml(input: java.io.InputStream, checkStop: () -> Unit): String {
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            checkStop()
            val count = input.read(buffer)
            if (count < 0) return out.toString("UTF-8")
            if (out.size() + count > 2 * 1024 * 1024) throw java.io.IOException("Spotlight page too large")
            out.write(buffer, 0, count)
        }
    }

    /** Only follow a public Snapchat share or its own Spotlight clip, never a different video. */
    fun allowed(link: String, expected: String?): Boolean {
        val uri = runCatching { URI(link) }.getOrNull() ?: return false
        // Bare snapchat.com shares redirect to www.snapchat.com with an explicit HTTPS port.
        if (!uri.scheme.equals("https", ignoreCase = true) || uri.rawAuthority?.lowercase()?.removeSuffix(":443") !in setOf("www.snapchat.com", "snapchat.com")) return false
        if (VideoHosts.isSnapchatShort(link)) return expected == null
        val page = VideoHosts.snapchatSpotlight(link) ?: return false
        return expected == null || expected == page
    }

    private val clipId = Regex("[A-Za-z0-9_-]+")

    /** Never substitute a page supplied by another reader or a redirect to a different clip. */
    fun verifiedPage(original: String, result: JSONObject): String? {
        if (result.opt("extractor_key") != "SnapchatSpotlight") return null
        val id = result.opt("id") as? String ?: return null
        if (!clipId.matches(id)) return null
        val page = "https://www.snapchat.com/spotlight/$id"
        if (result.opt("webpage_url") != page) return null
        val short = VideoHosts.isSnapchatShort(original)
        if (short && !clipId.matches(VideoHosts.pathOf(original).removeSuffix("/").substringAfterLast('/'))) return null
        return page.takeIf { allowed(original, if (short) null else page) }
    }

    private val tracking = Regex("utm_.*|si|s|t|feature|ref|ref_src|ref_url|fbclid|igsh|igshid|pp|share|share_id", RegexOption.IGNORE_CASE)

    private fun shortToken(link: String): String? {
        if (!VideoHosts.isSnapchatShort(link) || !allowed(link, null)) return null
        val uri = URI(link)
        if (uri.rawFragment != null || uri.rawQuery?.split('&')?.any { !tracking.matches(it.substringBefore('=')) } == true) return null
        return uri.rawPath.removeSuffix("/").substringAfterLast('/')
    }

    /** A saved browser asset can share the same page without being a saved Spotlight clip. */
    fun matches(row: Map<String, Any?>, original: String, page: String): Boolean {
        val saved = row["page_url"] as? String ?: return false
        if (row["from_read"] != true) return false
        if (saved == original || allowed(saved, page)) return true
        val token = shortToken(saved) ?: return false
        return token == shortToken(original)
    }

    /** The published MP4 may have no file extension. Keep its full URL, including query parameters. */
    private fun media(value: String): String? {
        val uri = runCatching { URI(value) }.getOrNull() ?: return null
        if (!uri.scheme.equals("https", ignoreCase = true) || uri.rawAuthority?.removeSuffix(":443") != uri.host ||
            uri.host?.endsWith(".sc-cdn.net", ignoreCase = true) != true) return null
        return value.takeIf { uri.path.length > 1 }
    }

    private val nextData = Regex("""<script\b[^>]*?\sid\s*=\s*["']__NEXT_DATA__["'][^>]*>(.*?)</script\s*>""",
        setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))

    /** Use the same page response for both layouts. A matching public VideoObject takes priority. */
    fun parse(page: String, html: String): JSONObject? {
        val expected = VideoHosts.snapchatSpotlight(page) ?: return null
        var selected: JSONObject? = null
        for (match in script.findAll(html)) {
            val video = try { JSONObject(match.groupValues[1]) } catch (_: org.json.JSONException) { continue }
            if (video.optString("@type") != "VideoObject" || !allowed(video.optString("url"), expected)) continue
            // Keep looking for an explicit denial even after finding a playable representation.
            if (!video.publicClip()) return null
            if (selected != null || video.optString("encodingFormat") != "video/mp4") continue
            val seconds = duration.matchEntire(video.optString("duration"))?.destructured?.let { (h, m, s) ->
                (h.toDoubleOrNull() ?: 0.0) * 3600 + (m.toDoubleOrNull() ?: 0.0) * 60 + (s.toDoubleOrNull() ?: 0.0)
            }
            selected = clip(expected, video, seconds)
        }
        val id = expected.substringAfterLast('/')
        for (match in nextData.findAll(html)) {
            val data = try { JSONObject(match.groupValues[1]) } catch (_: org.json.JSONException) { continue }
            val stories = data.optJSONObject("props")?.optJSONObject("pageProps")?.optJSONObject("spotlightFeed")
                ?.optJSONArray("spotlightStories") ?: continue
            for (index in 0 until stories.length()) {
                val entry = stories.optJSONObject(index) ?: continue
                val story = entry.optJSONObject("story") ?: continue
                if (story.optJSONObject("storyId")?.opt("value") != id) continue
                if (!entry.publicClip() || !story.publicClip()) return null
                val metadata = entry.optJSONObject("metadata") ?: continue
                if (!metadata.publicClip()) return null
                val video = metadata.optJSONObject("videoMetadata") ?: continue
                if (!video.publicClip()) return null
                if (selected != null || video.optString("encodingFormat", "video/mp4") != "video/mp4") continue
                selected = clip(expected, video, video.optDouble("durationMs") / 1000.0)
            }
        }
        return selected
    }

    private fun JSONObject.publicClip() = !has("isAccessibleForFree") || optBoolean("isAccessibleForFree", false)

    /** Both layouts must supply the actual file on the approved CDN. */
    private fun clip(expected: String, video: JSONObject, seconds: Double?): JSONObject? {
        val url = media(video.optString("contentUrl")) ?: return null
        val format = JSONObject().put("format_id", "spotlight").put("url", url).put("ext", "mp4").put("protocol", "https")
        for (key in listOf("width", "height")) video.optInt(key).takeIf { it > 0 }?.let { format.put(key, it) }
        val result = JSONObject().put("id", expected.substringAfterLast('/')).put("webpage_url", expected)
            .put("extractor_key", "SnapchatSpotlight").put("formats", JSONArray().put(format))
        if (!video.isNull("name")) result.put("title", video.optString("name"))
        media(video.optString("thumbnailUrl"))?.let { result.put("thumbnail", it) }
        if (seconds != null && seconds.isFinite() && seconds > 0) result.put("duration", seconds)
        return result
    }
}
