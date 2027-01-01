package com.maglev.engine.videosites

import android.content.Context
import com.maglev.engine.EngineHost
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Foreground metadata only. A search never joins a video read or borrows an account. */
object MediaLabSearch {
    private const val LAST_PAGE = 10
    private const val TIMEOUT_MS = 40_000L
    private val controls = Regex("[\\x00-\\x1f\\x7f\\u202a-\\u202e\\u2066-\\u2069]")
    private val youtubeId = Regex("[a-zA-Z0-9_-]{11}")
    private val numericId = Regex("[0-9]{1,24}")
    private val track = Regex("https://soundcloud[.]com/[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+")
    private val art = Regex("https://i1[.]sndcdn[.]com/(?:artworks|avatars)-[a-zA-Z0-9_-]+[.](?:jpg|png|webp)")
    private val cover = Regex("https://i[012][.]hdslb[.]com/bfs/[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+[.](?:jpg|png|webp)")

    /** yt-dlp positions are one-based. A lookahead at the end becomes the next page’s first row. */
    internal fun start(page: Int): Int = if (page == 0) 1 else 11 + (page - 1) * 20
    private fun count(page: Int): Int = if (page == 0) 10 else 20

    internal fun target(provider: String, query: String, page: Int = 0): String? {
        if (page !in 0..LAST_PAGE) return null
        if (query.length > 200 || query.isBlank() || controls.containsMatchIn(query)) return null
        val prefix = when (provider) {
            "youtube" -> "ytsearch"
            "soundcloud" -> "scsearch"
            "bilibili" -> "bilisearch"
            else -> return null
        }
        return "$prefix${start(page) + count(page)}:${query.trim()}"
    }

    private fun text(entry: JSONObject, key: String) = (entry.opt(key) as? String)
        ?.take(300)?.replace(controls, " ")?.trim()?.takeIf { it.isNotEmpty() }

    private fun image(provider: String, id: String, entry: JSONObject): String? {
        if (provider == "youtube") return "https://i.ytimg.com/vi/$id/hqdefault.jpg"
        val pattern = if (provider == "soundcloud") art else cover
        fun safe(value: String?) = value?.takeIf { it.length <= 512 && pattern.matches(it) }
        var best = safe(entry.optString("thumbnail"))
        var distance = Int.MAX_VALUE
        val choices = entry.optJSONArray("thumbnails") ?: return best
        for (i in 0 until minOf(32, choices.length())) {
            val choice = choices.optJSONObject(i) ?: continue
            val url = safe(choice.optString("url")) ?: continue
            if (best == null) best = url
            // SoundCloud lists a 16px icon first. Aim for a 96dp card at 3x density.
            val width = choice.optInt("width")
            if (width !in 1..640) continue
            val delta = kotlin.math.abs(width - 300)
            if (delta < distance) {
                best = url
                distance = delta
            }
        }
        return best
    }

    /** Search rows can contain extractor API addresses. Only emit public page addresses. */
    internal fun items(provider: String, raw: JSONObject, images: Boolean, page: Int = 0): JSONArray {
        val entries = raw.getJSONArray("entries")
        val results = JSONArray()
        val seen = HashSet<String>()
        for (i in 0 until minOf(count(page), entries.length())) {
            val entry = entries.optJSONObject(i) ?: continue
            val id = entry.optString("id")
            val url = when (provider) {
                "youtube" -> if (youtubeId.matches(id)) "https://www.youtube.com/watch?v=$id" else continue
                "bilibili" -> if (numericId.matches(id)) "https://www.bilibili.com/video/av$id" else continue
                "soundcloud" -> {
                    if (!numericId.matches(id)) continue
                    entry.optString("webpage_url").substringBefore('?').removeSuffix("/").takeIf(track::matches) ?: continue
                }
                else -> continue
            }
            // The flat Bilibili extractor supplies just the article ID and URL.
            val title = text(entry, "title") ?: if (provider == "bilibili") "Bilibili video av$id" else continue
            if (!seen.add(url)) continue
            val row = JSONObject().put("id", id).put("url", url).put("title", title)
            (text(entry, "channel") ?: text(entry, "uploader"))?.let { row.put("creator", it) }
            entry.optDouble("duration").takeIf { it.isFinite() && it > 0 }?.let { row.put("duration", it) }
            if (images) image(provider, id, entry)?.let { row.put("thumbnail", it) }
            results.put(row)
        }
        return results
    }

    internal fun response(provider: String, raw: JSONObject, images: Boolean, page: Int = 0): String {
        val rows = items(provider, raw, images, page)
        if (rows.length() == 0 && raw.getJSONArray("entries").length() > 0) {
            return failure("Search results are unavailable. Try again later.")
        }
        val hasMore = page < LAST_PAGE && raw.getJSONArray("entries").length() > count(page)
        return JSONObject().put("items", rows).put("hasMore", hasMore).toString()
    }

    private class Job {
        val process = "maglev-media-" + UUID.randomUUID()
        val done = CountDownLatch(1)
        @Volatile var stopped = false
        @Volatile var executing = false
        @Volatile var answer: String? = null
    }

    private val active = HashMap<String, Job>()
    // An Expo cancellation can arrive before the IO dispatcher has started the request.
    private val early = LinkedHashSet<String>()

    fun cancel(requestId: String) {
        if (requestId.length !in 1..100) return
        synchronized(active) {
            val job = active[requestId]
            if (job == null) {
                early.add(requestId)
                if (early.size > 64) early.remove(early.first())
            } else job.stopped = true
        }
    }

    private fun failure(message: String) = JSONObject().put("items", JSONArray()).put("error", message).toString()

    /** Called on IO. The process registration can race Stop, so retry only while the extractor is running. */
    fun search(context: Context, provider: String, query: String, requestId: String, page: Int): String {
        val input = target(provider, query, page) ?: return failure("Choose a provider and enter up to 200 characters.")
        val job = Job()
        synchronized(active) {
            if (early.remove(requestId)) return failure("Stopped.")
            if (active.size >= 4 || requestId.length !in 1..100 || active.containsKey(requestId)) {
                return failure("Wait for the previous search and try again.")
            }
            active[requestId] = job
        }
        var started = false
        try {
            val route = VideoSites.mediaLabRoute()
            fun allowed() = EngineHost.mediaLabNetworkAllowed() && VideoSites.routeMatches(route.id)
            if (!allowed()) return failure("Check your network settings and try again.")
            val proxy = route.address
            val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(TIMEOUT_MS)
            val worker = Thread({
                try {
                    if (job.stopped) return@Thread
                    VideoSites.prepare(context, job.process)
                    if (job.stopped) return@Thread
                    val request = YoutubeDLRequest(input)
                    for (flag in listOf("--ignore-config", "--no-cache-dir", "--no-warnings", "--flat-playlist", "--skip-download", "--dump-single-json")) {
                        request.addOption(flag)
                    }
                    request.addOption("--playlist-start", start(page))
                    request.addOption("--socket-timeout", 12)
                    request.addOption("--retries", 0)
                    request.addOption("--extractor-retries", 0)
                    if (proxy != null) request.addOption("--proxy", proxy.replaceFirst("socks5://", "socks5h://"))
                    val output = YtDlpInstall.reading(context) {
                        check(!job.stopped && allowed())
                        job.executing = true
                        try {
                            check(!job.stopped)
                            YoutubeDL.execute(request, job.process, null).out
                        } finally {
                            job.executing = false
                        }
                    }
                    if (!job.stopped && output.length <= 2_000_000) {
                        job.answer = response(provider, JSONObject(output), proxy == null, page)
                    }
                } catch (_: Exception) {
                    // Extractor failures can include the query, proxy or untrusted remote text.
                } finally {
                    job.done.countDown()
                    synchronized(active) { active.remove(requestId) }
                }
            }, "maglev-media-search")
            worker.start()
            started = true
            while (!job.stopped && System.nanoTime() < deadline) {
                val finished = job.done.await(200, TimeUnit.MILLISECONDS)
                if (!allowed()) return failure("Your network changed. Try again.")
                if (finished && !job.stopped) return job.answer ?: failure("Could not read search results. Try again.")
            }
            return failure(if (job.stopped) "Stopped." else "Search took too long. Try again.")
        } catch (_: Exception) {
            return failure("Could not search. Check your connection and try again.")
        } finally {
            job.stopped = true
            if (!started) {
                synchronized(active) { active.remove(requestId) }
            } else if (job.executing) {
                Thread({
                    repeat(20) {
                        if (!job.executing) return@Thread
                        runCatching { YoutubeDL.destroyProcessById(job.process) }
                        job.done.await(150, TimeUnit.MILLISECONDS)
                    }
                }, "maglev-media-stop").start()
            }
        }
    }
}
