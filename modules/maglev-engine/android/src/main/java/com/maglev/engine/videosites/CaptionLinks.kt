package com.maglev.engine.videosites

import com.maglev.engine.browser.LocalHost
import okhttp3.Call
import okhttp3.Dns
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.net.InetAddress
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit

/** Public caption URLs live only in this process, never in an Answer or a disk cache. */
internal class CaptionLinks(private val now: () -> Long = System::nanoTime) {
    private class Track(val ext: String, val url: HttpUrl)
    private class Page(val at: Long, val tracks: Map<String, Track>)
    private val pages = LinkedHashMap<String, Page>()
    private val language = Regex("[A-Za-z0-9_-]{1,20}")
    private val timing = Regex("""(?m)^(?:\d+:)?\d{2}:\d{2}[.,]\d{3}[ \t]+-->[ \t]+(?:\d+:)?\d{2}:\d{2}[.,]\d{3}""")

    fun stage(page: String, raw: JSONObject): () -> Unit {
        val found = LinkedHashMap<String, Track>()
        // Prefer manual captions to automatic ones, and VTT to SRT within a language.
        for (field in listOf("subtitles", "automatic_captions")) {
            val groups = raw.optJSONObject(field) ?: continue
            for (lang in groups.keys()) {
                if (found.size >= 128) break
                if (lang == "live_chat" || !language.matches(lang) || lang in found) continue
                val variants = groups.optJSONArray(lang) ?: continue
                for (i in 0 until variants.length()) {
                    val item = variants.optJSONObject(i) ?: continue
                    val ext = item.optString("ext")
                    if (ext != "vtt" && ext != "srt") continue
                    val link = item.optString("url")
                    if (link.length > 8192) continue
                    val url = link.toHttpUrlOrNull() ?: continue
                    if (!url.isHttps || url.port != 443 || url.username.isNotEmpty() || url.password.isNotEmpty() ||
                        LocalHost.isLanHost(url.host)) continue
                    found[lang] = Track(ext, url)
                    if (ext == "vtt") break
                }
            }
        }
        val entry = Page(now(), found)
        return {
            synchronized(pages) {
                pages.remove(page)
                if (found.isNotEmpty()) pages[page] = entry
                if (pages.size > 4) pages.remove(pages.keys.first())
            }
        }
    }

    fun clear() = synchronized(pages) { pages.clear() }

    /** Try the complete selection or let yt-dlp handle the whole request. */
    fun save(page: String, languages: List<String>, dir: File, fetch: (HttpUrl) -> ByteArray?): List<File>? {
        val entry = synchronized(pages) { pages[page] } ?: return null
        if (now() - entry.at !in 0 until TimeUnit.MINUTES.toNanos(5)) return null
        val tracks = languages.distinct().associateWith { entry.tracks[it] ?: return null }
        val files = mutableListOf<File>()
        try {
            for ((lang, track) in tracks) {
                val bytes = fetch(track.url) ?: throw java.io.IOException()
                val text = bytes.toString(Charsets.UTF_8).removePrefix("\uFEFF")
                if ((track.ext == "vtt" && !text.startsWith("WEBVTT")) || !timing.containsMatchIn(text)) throw java.io.IOException()
                val file = File(dir, "sub.$lang.${track.ext}")
                files.add(file)
                file.writeBytes(bytes)
            }
            return files
        } catch (_: Exception) {
            files.forEach { it.delete() }
            synchronized(pages) { if (pages[page] === entry) pages.remove(page) }
            return null
        }
    }

    // The connection uses the very addresses checked here. No redirects, cookies or per-site headers.
    private val client by lazy {
        OkHttpClient.Builder().followRedirects(false).retryOnConnectionFailure(false)
            .callTimeout(4, TimeUnit.SECONDS)
            .dns(object : Dns {
                override fun lookup(hostname: String): List<InetAddress> {
                    val addresses = Dns.SYSTEM.lookup(hostname)
                    if (addresses.any { LocalHost.isLanHost(it.hostAddress) }) throw UnknownHostException()
                    return addresses
                }
            }).build()
    }

    fun request(url: HttpUrl, register: (Call) -> Boolean): ByteArray? {
        val call = client.newCall(Request.Builder().url(url).build())
        if (!register(call)) return null
        return call.execute().use {
            val body = it.body ?: return null
            if (it.code != 200 || body.source().request(2L * 1024 * 1024 + 1)) return null
            body.source().readByteArray()
        }
    }
}
