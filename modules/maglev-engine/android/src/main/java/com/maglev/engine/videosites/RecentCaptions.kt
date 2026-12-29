package com.maglev.engine.videosites

import java.io.IOException
import java.net.URI
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

/** Signed timedtext links from public reads live here briefly, independent of the trimmed answer. */
internal class RecentCaptions(private val now: () -> Long = { TimeUnit.NANOSECONDS.toMillis(System.nanoTime()) }) {
    private class Entry(val at: Long, val tracks: Map<String, HttpUrl>)

    private val pages = LinkedHashMap<String, Entry>(MAX_PAGES, 0.75f, true)

    @Synchronized fun keep(page: String, at: Long, tracks: Map<String, HttpUrl>) {
        removeExpired()
        if (page.length > MAX_URL_LENGTH || tracks.isEmpty() || !isFresh(at) || (pages[page]?.at ?: Long.MIN_VALUE) > at) return
        pages[page] = Entry(at, tracks)
        if (pages.size > MAX_PAGES) pages.remove(pages.keys.first())
    }

    @Synchronized fun find(page: String, language: String): HttpUrl? {
        removeExpired()
        return pages[page]?.tracks?.get(language)
    }

    /** Start only with a complete set from one public read. Never hold the cache lock during IO. */
    fun <T : Any> readTracks(page: String, languages: List<String>, read: (String, HttpUrl, Long) -> T?): List<T>? {
        val wanted = languages.distinct()
        if (wanted.isEmpty()) return null
        val start = now()
        val entry = synchronized(this) {
            removeExpired()
            pages[page]?.takeIf { it.tracks.keys.containsAll(wanted) }
        } ?: return null
        val results = ArrayList<T>()
        for (language in wanted) {
            val remaining = 2_000L - (now() - start)
            if (remaining <= 0 || synchronized(this) { pages[page] !== entry || !isFresh(entry.at) }) return null
            results.add(read(language, entry.tracks.getValue(language), remaining) ?: return null)
        }
        return synchronized(this) {
            results.takeIf { pages[page] === entry && isFresh(entry.at) && now() - start in 0 until 2_000L }
        }
    }

    @Synchronized fun clear() = pages.clear()

    private fun isFresh(at: Long) = now() - at in 0 until TTL_MS

    private fun removeExpired() {
        pages.values.removeAll { !isFresh(it.at) }
    }

    companion object {
        private const val TTL_MS = 2 * 60 * 1000L
        private const val MAX_PAGES = 8
        private const val MAX_TRACKS = 32
        private const val MAX_URL_LENGTH = 8 * 1024
        private const val MAX_BYTES = 1024 * 1024L
        private val languageCode = Regex("[A-Za-z0-9_-]{1,20}")
        private val ytId = Regex("[A-Za-z0-9_-]{11}")
        private val endpoint = Regex("www\\.youtube\\.com(?::443)?", RegexOption.IGNORE_CASE)
        private val separator = Regex("\n[ \t]*\n")
        private val header = Regex("WEBVTT(?:[ \t][^\n]*)?")
        private const val TIMESTAMP = "(?:[0-9]{2,}:)?[0-5][0-9]:[0-5][0-9]\\.[0-9]{3}"
        private val timing = Regex("($TIMESTAMP)[ \t]+-->[ \t]+($TIMESTAMP)(?:[ \t]+.*)?")

        private val client = OkHttpClient.Builder()
            .cookieJar(CookieJar.NO_COOKIES)
            .followRedirects(false)
            .followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .callTimeout(2, TimeUnit.SECONDS)
            .build()

        fun tracksOf(raw: JSONObject, videoId: String): Map<String, HttpUrl> {
            if (!ytId.matches(videoId) || raw.optString("id") != videoId || raw.optString("extractor_key") != "Youtube" ||
                raw.optString("availability") != "public" || raw.has("entries") || raw.optBoolean("is_live") ||
                hasCredentials(raw)
            ) return emptyMap()
            val formats = raw.optJSONArray("formats")
            if (formats != null) {
                for (i in 0 until formats.length()) {
                    if (formats.optJSONObject(i)?.let(::hasCredentials) == true) return emptyMap()
                }
            }

            val tracks = LinkedHashMap<String, HttpUrl>()
            val manual = raw.optJSONObject("subtitles")
            for (source in listOfNotNull(manual, raw.optJSONObject("automatic_captions"))) {
                for (language in source.keys()) {
                    if (tracks.size == MAX_TRACKS) return tracks
                    if (!languageCode.matches(language) || language == "live_chat" || (source !== manual && manual?.has(language) == true)) continue
                    val options = source.optJSONArray(language) ?: continue
                    for (i in 0 until options.length()) {
                        val track = options.optJSONObject(i) ?: continue
                        if (track.optString("ext") != "vtt") continue
                        // The first VTT is the reader's preferred VTT. If it cannot be used, let yt-dlp handle the track.
                        if (!hasCredentials(track)) {
                            timedText(track.optString("url"), videoId)?.let { tracks[language] = it }
                        }
                        break
                    }
                }
            }
            return tracks
        }

        private fun hasCredentials(item: JSONObject): Boolean {
            if (!item.isNull("cookies") && item.optString("cookies").isNotBlank()) return true
            return item.optJSONObject("http_headers")?.keys()?.asSequence()?.any {
                it.equals("Cookie", true) || it.equals("Authorization", true) || it.equals("Proxy-Authorization", true)
            } == true
        }

        private fun timedText(link: String, videoId: String): HttpUrl? {
            if (link.length > MAX_URL_LENGTH) return null
            val uri = runCatching { URI(link) }.getOrNull() ?: return null
            if (!"https".equals(uri.scheme, true) || uri.rawAuthority?.let(endpoint::matches) != true ||
                uri.rawPath != "/api/timedtext" || uri.rawFragment != null
            ) return null
            val url = link.toHttpUrlOrNull() ?: return null
            if (url.queryParameterValues("v") != listOf(videoId) || url.queryParameterValues("fmt") != listOf("vtt")) return null
            return url
        }

        fun request(url: HttpUrl): Call = client.newCall(Request.Builder().url(url).build())

        fun fetch(call: Call): ByteArray? = try {
            call.execute().use { response ->
                val body = response.body
                if (response.code != 200 || body == null || response.header("Content-Range") != null ||
                    body.contentLength() > MAX_BYTES
                ) return@use null
                val source = body.source()
                if (source.request(MAX_BYTES + 1)) return@use null
                source.readByteArray().takeIf(::isVtt)
            }
        } catch (_: IOException) {
            null
        }

        private fun isVtt(bytes: ByteArray): Boolean {
            val text = try {
                Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString()
                    .removePrefix("\uFEFF").replace("\r\n", "\n").replace('\r', '\n')
            } catch (_: CharacterCodingException) {
                return false
            }
            val blocks = text.splitToSequence(separator).iterator()
            if (!blocks.hasNext() || !header.matches(blocks.next().substringBefore('\n'))) return false
            while (blocks.hasNext()) {
                val lines = blocks.next().lineSequence().iterator()
                if (!lines.hasNext()) continue
                val first = lines.next()
                if (first == "NOTE" || first.startsWith("NOTE ") || first.startsWith("NOTE\t") || first == "STYLE" || first == "REGION") continue
                val cue = timing.matchEntire(first) ?: if (lines.hasNext() && "-->" !in first) {
                    timing.matchEntire(lines.next())
                } else null
                if (cue != null && seconds(cue.groupValues[2]) > seconds(cue.groupValues[1]) &&
                    lines.asSequence().any { it.isNotBlank() && "-->" !in it }
                ) return true
            }
            return false
        }

        private fun seconds(time: String): Double = time.split(':').fold(0.0) { total, part -> total * 60 + part.toDouble() }
    }
}
