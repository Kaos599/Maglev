package com.maglev.engine.videosites

import com.maglev.engine.R
import com.maglev.engine.text
import com.maglev.engine.util.OwnNetwork
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Reads the photos of a post on a site where yt-dlp finds no video: X, Bluesky, Tumblr and Flickr. Each site has its own rule for full-size photos, from the site's own public data and never with an account,
 * a key or cookies; the page's preview picture (`og:image`) is used only where the site offers nothing better, and only
 * after yt-dlp said the post has no video, so a video's cover is never taken for a photo. Reddit uses only gallery metadata embedded in the public post page.
 * Imgur (its data needs a client id), Threads (a login wall) and Facebook and VK (sign-in) are
 * left out on purpose.
 *
 * The answer has the shape the read's `trim` gives (`title`, `extractor_key`, empty `formats`, `images` by place,
 * `video_items` for the videos among them), so the screens and the queue treat it like an Instagram post. A Pinterest
 * pin is read by yt-dlp, which gives only the cover of a pin with several pictures: [pinPictures] looks the rest up.
 */
object PhotoReader {
    private const val TIMEOUT_MS = 15_000
    private const val MAX_BYTES = 3 * 1024 * 1024
    private const val MAX_PHOTOS = 20
    /** As many redirects as HttpURLConnection followed on its own, so a post that read before still does. */
    private const val MAX_HOPS = 20
    private const val UA = "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"

    /** The sites this reads, by the name `videoHosts.json` gives them. */
    private val SITES = setOf("X", "Bluesky", "Tumblr", "Flickr", "Reddit")

    /** The site name for [url] when this reads it, else null. */
    fun siteOf(url: String): String? {
        val h = VideoHosts.hostOf(url) ?: return null
        val name = when {
            (h == "reddit.com" || h.endsWith(".reddit.com")) && redditPost(url) != null -> "Reddit"
            h == "x.com" || h.endsWith(".x.com") || h == "twitter.com" || h.endsWith(".twitter.com") -> "X"
            h == "bsky.app" || h.endsWith(".bsky.app") -> "Bluesky"
            h == "tumblr.com" || h.endsWith(".tumblr.com") -> "Tumblr"
            h == "flickr.com" || h.endsWith(".flickr.com") -> "Flickr"
            else -> null
        }
        return name?.takeIf { it in SITES }
    }

    /** True for a site whose posts can hold photos and videos together, read by place (a tweet). */
    fun mixes(url: String): Boolean = siteOf(url) == "X"

    /**
     * Lets a Stop or the time limit break a photo lookup: it disconnects the requests in flight (a blocked read then
     * fails at once) and makes the next request or body read refuse. [HttpURLConnection]'s own timeouts only bound
     * each wait for data, not the lookup as a whole.
     */
    class Stop(private val limitMs: Long = 45_000) {
        // The clock starts when the photo lookup does ([begin]), not when the read was made: yt-dlp may have run first.
        @Volatile private var deadline = Long.MAX_VALUE
        @Volatile private var stopped = false

        /**
         * The site answered, but with a refusal or a check page instead of the post. Without this a refused lookup looks
         * like a post with no photos, and the person is told something untrue.
         */
        @Volatile var refused = false
            internal set
        /** The refusal was "too many requests": the same post can be read later. */
        @Volatile var limited = false
            internal set
        private val active = java.util.concurrent.ConcurrentHashMap.newKeySet<HttpURLConnection>()

        fun stop() {
            stopped = true
            for (c in active) try { c.disconnect() } catch (_: Throwable) { }
        }

        internal fun begin(ms: Long = limitMs) {
            refused = false
            limited = false
            deadline = System.nanoTime() + ms * 1_000_000
        }

        /**
         * The longest one wait of a request may take. A request waits twice, for the connection and for the answer, so each
         * gets half of what is left, and a short limit holds for a site that stalls at both. (Looking the name up has no limit.)
         */
        internal fun wait(): Int = ((deadline - System.nanoTime()) / 2_000_000).coerceIn(1L, TIMEOUT_MS.toLong()).toInt()

        internal fun over(): Boolean = stopped || System.nanoTime() > deadline

        internal fun track(c: HttpURLConnection) {
            active += c
            // A stop that landed before this connection was tracked must not leave it open.
            if (over()) c.disconnect()
        }

        internal fun untrack(c: HttpURLConnection) {
            active -= c
        }
    }

    /** The lookup running on this thread, so every request below honours its [Stop] without being passed it. */
    private val current = ThreadLocal<Stop>()

    /** The post's photos as a trimmed read, or null when there are none (or the site couldn't be reached or [stop] fired). */
    fun read(url: String, stop: Stop = Stop()): JSONObject? = try {
        current.set(stop)
        stop.begin()
        when (siteOf(url)) {
            "Reddit" -> get("https://www.reddit.com" + VideoHosts.pathOf(url), redditOnly = true)?.let { redditGallery(url, it) }
            "X" -> x(url)
            "Bluesky" -> bluesky(url)
            "Tumblr" -> tumblr(url)
            "Flickr" -> flickr(url)
            else -> null
        }
    } catch (t: Throwable) {
        null
    } finally {
        current.remove()
    }

    // region answer

    /** One item of a post: a photo with its sizes, or a video with its picture and length. */
    internal class Item(val photo: List<Size>?, val videoThumb: String? = null, val videoSec: Double? = null, val mediaId: String? = null, val preview: String? = null)

    internal class Size(val url: String, val w: Int, val h: Int)

    /** The trimmed answer for [items] in their order (their place is their index + 1). Null when none is a photo. */
    internal fun answer(site: String, title: String, page: String, items: List<Item>): JSONObject? {
        val images = JSONArray()
        val videos = JSONArray()
        for ((i, item) in items.withIndex()) {
            val position = i + 1
            val sizes = item.photo
            if (sizes != null) {
                val ok = sizes.filter { it.url.startsWith("https://", ignoreCase = true) }
                if (ok.isEmpty() || images.length() >= MAX_PHOTOS) continue
                val cands = JSONArray()
                for (s in ok) {
                    val c = JSONObject().put("url", s.url)
                    if (s.w > 0) c.put("width", s.w)
                    if (s.h > 0) c.put("height", s.h)
                    cands.put(c)
                }
                val image = JSONObject().put("position", position).put("candidates", cands).put("media_id", item.mediaId)
                ok.singleOrNull()?.let { original ->
                    VideoSiteInfo.providerPreview(site, original.url, item.preview, item.mediaId)?.let { image.put("preview", it) }
                }
                images.put(image)
            } else {
                val v = JSONObject().put("position", position)
                item.mediaId?.let { v.put("media_id", it) }
                item.videoThumb?.takeIf { it.startsWith("https://", ignoreCase = true) }?.let { v.put("thumbnail", it) }
                item.videoSec?.takeIf { it > 0 }?.let { v.put("duration", it) }
                videos.put(v)
            }
        }
        if (images.length() == 0) return null
        val out = JSONObject()
            .put("title", title.trim().ifEmpty { text(R.string.maglev_photo_reader_post_site, site) })
            .put("extractor_key", site)
            .put("webpage_url", page)
            .put("formats", JSONArray())
            .put("images", images)
        images.getJSONObject(0).optString("preview", "").takeIf { it.isNotEmpty() }?.let { out.put("thumbnail", it) }
        if (videos.length() > 0) out.put("video_items", videos)
        return out
    }

    /**
     * Adds a tweet's photos to its video read (a tweet with both), so All is offered: the photos by place and where its
     * videos are. [trimmed] is left alone when the tweet has no photo.
     */
    fun mixInto(trimmed: JSONObject, photos: JSONObject?): JSONObject {
        if (photos == null || !photos.has("images") || !photos.has("video_items")) return trimmed
        trimmed.put("images", photos.getJSONArray("images"))
        trimmed.put("video_items", photos.getJSONArray("video_items"))
        return trimmed
    }

    /** A post's text as a title: the first line, without links, at most 80 characters. */
    internal fun titleOf(text: String?, fallback: String): String {
        val line = (text ?: "").replace(Regex("https?://\\S+"), " ").lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() } ?: ""
        val clean = line.replace(Regex("\\s+"), " ").trim()
        return (if (clean.length > 80) clean.take(80).trimEnd() else clean).ifEmpty { fallback }
    }

    // endregion

    // region fetch

    /** A GET of a fixed public address (never one taken whole from the shared link). Null on any failure or a non-200. */
    /** Whether [url] answers a one-byte read now (200 or 206), without taking its body. */
    private fun reachable(url: String): Boolean {
        val stop = current.get()
        if (stop?.over() == true) return false
        val u = publicHttps(url) ?: return false
        val conn = u.openConnection() as HttpURLConnection
        stop?.track(conn)
        // A redirect could lead to a local address the host check never saw: it counts as not reachable.
        conn.instanceFollowRedirects = false
        conn.connectTimeout = TIMEOUT_MS
        conn.readTimeout = TIMEOUT_MS
        conn.setRequestProperty("User-Agent", UA)
        conn.setRequestProperty("Range", "bytes=0-0")
        return try {
            (conn.responseCode == 200 || conn.responseCode == 206) && conn.url.protocol.equals("https", ignoreCase = true)
        } catch (t: Throwable) {
            false
        } finally {
            stop?.untrack(conn)
            conn.disconnect()
        }
    }

    private fun get(url: String, ua: String = UA, redditOnly: Boolean = false, headers: Map<String, String> = emptyMap()): String? {
        var next = url
        // Redirects are followed by hand so every hop is judged like the first: a site's own redirect (a Tumblr blog
        // on its own domain) may lead anywhere public, never to the local network or this phone, and only over https.
        for (hop in 0..MAX_HOPS) {
            // Stop first: the name lookup in publicHttps can hang, and a stopped read must not wait for it.
            val stop = current.get()
            if (stop?.over() == true) return null
            val u = publicHttps(next) ?: return null
            if (redditOnly && u.host !in setOf("www.reddit.com", "reddit.com")) return null
            val conn = u.openConnection() as HttpURLConnection
            stop?.track(conn)
            try {
                conn.instanceFollowRedirects = false
                conn.connectTimeout = stop?.wait() ?: TIMEOUT_MS
                conn.readTimeout = stop?.wait() ?: TIMEOUT_MS
                conn.setRequestProperty("User-Agent", ua)
                conn.setRequestProperty("Accept-Language", "en")
                for ((name, value) in headers) conn.setRequestProperty(name, value)
                val code = conn.responseCode
                if (code in 300..399) {
                    next = URL(u, conn.getHeaderField("Location") ?: return null).toString()
                    continue
                }
                if (code in REFUSALS) stop?.refused = true
                if (code == 429) stop?.limited = true
                if (code != 200) return null
                val text = body(conn, stop)
                if (text != null && isCheckPage(text)) {
                    stop?.refused = true
                    return null
                }
                return text
            } finally {
                stop?.untrack(conn)
                conn.disconnect()
            }
        }
        return null
    }

    /** Answers that mean "not for you": sign in, forbidden, too many requests. */
    private val REFUSALS = setOf(401, 403, 429)

    /**
     * A page that wants to see a browser before it shows the post. Maglev never answers one: it only says so, and offers
     * its browser. Reddit sends its page with a plain 200, so the status alone doesn't tell.
     */
    internal fun isCheckPage(html: String): Boolean {
        val title = Regex("<title[^>]*>([^<]*)</title>", RegexOption.IGNORE_CASE).find(html)?.groupValues?.get(1)?.trim()?.lowercase() ?: ""
        if (title.startsWith("checking your browser") || title.contains("wait for verification")) return true
        return html.contains("namedItem(\"solution\")") && html.contains("requestSubmit(")
    }

    /** The answer of [conn] as UTF-8 text, or null past [MAX_BYTES] or a Stop. */
    private fun body(conn: HttpURLConnection, stop: Stop?): String? {
        val bytes = conn.inputStream.use { s ->
            val out = java.io.ByteArrayOutputStream()
            val buf = ByteArray(16 * 1024)
            while (true) {
                val n = s.read(buf)
                if (n < 0) break
                out.write(buf, 0, n)
                if (out.size() > MAX_BYTES || stop?.over() == true) return null
            }
            out.toByteArray()
        }
        return String(bytes, Charsets.UTF_8)
    }

    /**
     * [url] when it is https and its host is neither on the local network nor this phone, by its written form or by what
     * its name answers; else null. Skip this fallback behind SOCKS because its local DNS check would disclose the host.
     */
    private fun publicHttps(url: String): URL? = try {
        val u = URL(url)
        if (com.maglev.engine.EngineHost.pageProxy() != null) null
        else if (u.protocol.equals("https", ignoreCase = true) && !OwnNetwork.isOwn(OwnNetwork.hostOf(u), resolve = true)) u else null
    } catch (_: Exception) {
        null
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    // endregion

    private fun redditPost(url: String): String? =
        Regex("^/(?:gallery|r/[^/]+/comments)/([A-Za-z0-9]+)(?:/|$)").find(VideoHosts.pathOf(url))?.groupValues?.get(1)

    /** Read only explicit gallery records in the page. Never infer a gallery from covers or related posts. */
    internal fun redditGallery(page: String, html: String): JSONObject? {
        val id = redditPost(page) ?: return null
        val scripts = Regex("""<script\b[^>]*\btype=["']application/json["'][^>]*>""", RegexOption.IGNORE_CASE)
        for (script in scripts.findAll(html)) {
            val start = script.range.last + 1
            val end = html.indexOf("</script>", start, ignoreCase = true)
            if (end < 0) break
            val root = try { JSONObject(html.substring(start, end)) } catch (_: Exception) { continue }
            val post = root.optJSONObject("data")?.optJSONArray("children")?.optJSONObject(0)?.optJSONObject("data") ?: root
            if (post.optString("id") != id || post.optBoolean("over_18") || post.optBoolean("quarantine")) continue
            val order = post.optJSONObject("gallery_data")?.optJSONArray("items") ?: continue
            val media = post.optJSONObject("media_metadata") ?: continue
            if (order.length() !in 1..MAX_PHOTOS) return null
            val seen = HashSet<String>()
            val items = ArrayList<Item>()
            for (i in 0 until order.length()) {
                val key = order.optJSONObject(i)?.optString("media_id") ?: return null
                if (key.isBlank() || !seen.add(key)) return null
                val image = media.optJSONObject(key) ?: return null
                if (image.optString("e") != "Image" || image.optString("status", "valid") != "valid") return null
                val original = redditSize(image.optJSONObject("s")) ?: return null
                val sizes = ArrayList<Size>()
                val previews = image.optJSONArray("p")
                if (previews != null) for (j in 0 until previews.length()) {
                    val size = redditSize(previews.optJSONObject(j)) ?: continue
                    if (size.w < original.w && size.h < original.h) sizes += size
                }
                items += Item(sizes + original, mediaId = "Reddit:$key")
            }
            return answer("Reddit", post.optString("title", ""), page, items)
        }
        return null
    }

    private fun redditSize(data: JSONObject?): Size? {
        val link = data?.optString("u")?.replace("&amp;", "&") ?: return null
        if (!Regex("""https://(?:i|preview)\.redd\.it/[^\\\s]+""").matches(link)) return null
        return Size(link, data.optInt("x"), data.optInt("y")).takeIf { it.w > 0 && it.h > 0 }
    }

    // region Pinterest

    /**
     * The pictures of pin [id] when it holds more than one (a carousel or an idea pin), else null: yt-dlp gives only the
     * cover of such a pin. The same public answer yt-dlp reads, asked without an account. In the shape of a read's `images`.
     */
    fun pinPictures(id: String, stop: Stop): JSONArray? = try {
        current.set(stop)
        stop.begin(PIN_PICTURES_MS)
        val ask = JSONObject().put("options", JSONObject().put("field_set_key", "unauth_react_main_pin").put("id", id))
        get(
            "https://www.pinterest.com/resource/PinResource/get/?data=${enc(ask.toString())}",
            headers = mapOf("X-Pinterest-PWS-Handler" to "www/[username].js"),
        )?.let { body -> JSONObject(body).optJSONObject("resource_response")?.optJSONObject("data")?.let { pinImages(it) } }
    } catch (t: Throwable) {
        null
    } finally {
        current.remove()
    }

    /** Every picture of [pin] in its order, or null with fewer than two. A pin with a video is left to yt-dlp, which reads the video. */
    internal fun pinImages(pin: JSONObject): JSONArray? {
        val pinId = pin.optString("id")
        val items = ArrayList<Item>()
        val seen = HashSet<String>()
        fun add(images: JSONObject?) {
            val sizes = pinSizes(images)
            val largest = sizes.lastOrNull() ?: return
            // The file name is the picture's own fingerprint, so it stays the same when the pin's order changes.
            val key = largest.url.substringBefore('?').substringAfterLast('/').substringBeforeLast('.')
            if (seen.add(key)) items += Item(sizes, mediaId = "Pinterest:$pinId/$key")
        }
        val pages = pin.optJSONObject("story_pin_data")?.optJSONArray("pages")
        val slots = pin.optJSONObject("carousel_data")?.optJSONArray("carousel_slots")
        if (pages != null) {
            for (i in 0 until pages.length()) {
                val blocks = pages.optJSONObject(i)?.optJSONArray("blocks") ?: continue
                for (b in 0 until blocks.length()) {
                    val block = blocks.optJSONObject(b) ?: continue
                    if (block.optJSONObject("video") != null) return null
                    if (block.optString("type") == "story_pin_image_block") add(block.optJSONObject("image")?.optJSONObject("images"))
                }
            }
        } else if (slots != null) {
            for (i in 0 until slots.length()) {
                val slot = slots.optJSONObject(i) ?: continue
                if (slot.optJSONObject("videos") != null) return null
                add(slot.optJSONObject("images"))
            }
        }
        if (items.size < 2) return null
        return answer("Pinterest", "", "https://www.pinterest.com/pin/$pinId/", items)?.optJSONArray("images")
    }

    /** The pin is already read: its other pictures are worth a few seconds more, then the cover is what there is. */
    private const val PIN_PICTURES_MS = 6_000L

    private val PIN_IMAGE = Regex("^https://i\\.pinimg\\.com/[^\\\\\\s]+$")

    /**
     * The picture as it was uploaded, or the largest size listed (a carousel may list no original), after the sizes smaller
     * than it. A size with the same numbers as the original is left out: a pin gives those to its middle sizes too, and
     * the picker could take one for the original.
     */
    private fun pinSizes(images: JSONObject?): List<Size> {
        if (images == null) return emptyList()
        val all = images.keys().asSequence().mapNotNull { images.optJSONObject(it) }
            .map { Size(it.optString("url"), it.optInt("width"), it.optInt("height")) }
            .filter { PIN_IMAGE.matches(it.url) }.distinctBy { it.url }.toList()
        val area = { s: Size -> s.w.toLong() * s.h }
        val whole = all.firstOrNull { it.url.startsWith("https://i.pinimg.com/originals/") } ?: all.maxByOrNull(area) ?: return emptyList()
        return all.filter { it !== whole && it.w in 1 until whole.w && it.h in 1 until whole.h }.sortedBy(area) + whole
    }

    // endregion

    // region X

    /**
     * The token X's embed asks with: `((id / 1e15) * π).toString(36)` without its zeros and dot, as react-tweet and
     * yt-dlp work it out. [radix36] is JavaScript's Number.prototype.toString(36).
     */
    internal fun xToken(id: String): String = radix36((id.toDouble() / 1e15) * Math.PI).replace(Regex("[0.]"), "")

    /** JavaScript's `Number.prototype.toString(radix)` for a positive finite number (V8's DoubleToRadixCString). */
    internal fun radix36(value: Double, radix: Int = 36): String {
        val chars = "0123456789abcdefghijklmnopqrstuvwxyz"
        if (value == 0.0) return "0"
        var integer = Math.floor(value)
        var fraction = value - integer
        var delta = maxOf(Math.nextUp(0.0), 0.5 * (Math.nextUp(value) - value))
        val frac = StringBuilder()
        if (fraction >= delta) {
            while (true) {
                fraction *= radix
                delta *= radix
                val digit = fraction.toInt()
                frac.append(chars[digit])
                fraction -= digit
                if (fraction > 0.5 || (fraction == 0.5 && (digit and 1) == 1)) {
                    if (fraction + delta > 1) {
                        // Round up, carrying into the digits before, and into the whole part past the first.
                        while (true) {
                            if (frac.isEmpty()) { integer += 1; break }
                            val last = chars.indexOf(frac[frac.length - 1])
                            frac.setLength(frac.length - 1)
                            if (last + 1 < radix) { frac.append(chars[last + 1]); break }
                        }
                        break
                    }
                }
                if (fraction < delta) break
            }
        }
        val whole = StringBuilder()
        do {
            val rem = integer % radix
            whole.append(chars[rem.toInt()])
            integer = (integer - rem) / radix
        } while (integer > 0)
        whole.reverse()
        return if (frac.isEmpty()) whole.toString() else "$whole.$frac"
    }

    private fun x(url: String): JSONObject? {
        val id = Regex("/status(?:es)?/(\\d{5,25})").find(VideoHosts.pathOf(url))?.groupValues?.get(1) ?: return null
        val body = get("https://cdn.syndication.twimg.com/tweet-result?id=$id&token=${xToken(id)}&lang=en") ?: return null
        return xPost(url, JSONObject(body))
    }

    // X syndication can omit id_str. The video CDN embeds the media id in
    // the variant path. A tweet id or a thumbnail is not proof of identity.
    private val X_VARIANT = Regex("""^https://video\.twimg\.com/(?:ext_tw|amplify)_video/([1-9][0-9]*)/""")
    private val X_ID = Regex("""[1-9][0-9]*""")
    private val X_KEY = Regex("""[0-9]+_([1-9][0-9]*)""")

    private fun xMediaId(media: JSONObject): String? {
        val ids = mutableSetOf<String>()
        media.optString("id_str", "").takeIf { X_ID.matches(it) }?.let { ids.add(it) }
        X_KEY.matchEntire(media.optString("media_key", ""))?.let { ids.add(it.groupValues[1]) }
        val variants = media.optJSONObject("video_info")?.optJSONArray("variants")
        if (variants != null) for (i in 0 until variants.length()) {
            val url = variants.optJSONObject(i)?.optString("url", "") ?: continue
            X_VARIANT.find(url)?.let { ids.add(it.groupValues[1]) }
        }
        return ids.singleOrNull()
    }

    internal fun xPost(url: String, t: JSONObject): JSONObject? {
        val media = t.optJSONArray("mediaDetails") ?: return null
        val items = ArrayList<Item>()
        for (i in 0 until media.length()) {
            val m = media.optJSONObject(i) ?: continue
            val link = m.optString("media_url_https", "")
            when (m.optString("type")) {
                "photo" -> {
                    val info = m.optJSONObject("original_info")
                    // `name=orig` is the photo as it was posted; X keeps the file type in `format`.
                    val ext = link.substringAfterLast('.', "jpg").substringBefore('?').ifEmpty { "jpg" }
                    val base = link.substringBeforeLast('.')
                    items += Item(listOf(Size("$base?format=$ext&name=orig", info?.optInt("width", 0) ?: 0, info?.optInt("height", 0) ?: 0)))
                }
                else -> items += Item(null, link, m.optJSONObject("video_info")?.optDouble("duration_millis", 0.0)?.let { it / 1000.0 }, xMediaId(m))
            }
        }
        val user = t.optJSONObject("user")?.optString("screen_name", "") ?: ""
        val title = titleOf(t.optString("text", ""), if (user.isNotEmpty()) text(R.string.maglev_photo_reader_post_by_handle, user) else text(R.string.maglev_photo_reader_post_site, "X"))
        return answer("X", title, url, items)
    }

    // endregion

    // region Bluesky

    private fun bluesky(url: String): JSONObject? {
        val m = Regex("^/profile/([^/]+)/post/([\\w]+)").find(VideoHosts.pathOf(url)) ?: return null
        val actor = m.groupValues[1]
        val rkey = m.groupValues[2]
        val api = "https://public.api.bsky.app/xrpc"
        val did = if (actor.startsWith("did:")) actor else {
            JSONObject(get("$api/com.atproto.identity.resolveHandle?handle=${enc(actor)}") ?: return null).optString("did").ifEmpty { return null }
        }
        val uri = "at://$did/app.bsky.feed.post/$rkey"
        val body = get("$api/app.bsky.feed.getPostThread?uri=${enc(uri)}&depth=0&parentHeight=0") ?: return null
        val post = JSONObject(body).optJSONObject("thread")?.optJSONObject("post") ?: return null
        var embed = post.optJSONObject("embed") ?: return null
        // A quote post with photos keeps them under `media`.
        if (embed.optString("\$type").startsWith("app.bsky.embed.recordWithMedia")) embed = embed.optJSONObject("media") ?: return null
        if (!embed.optString("\$type").startsWith("app.bsky.embed.images")) return null
        val images = embed.optJSONArray("images") ?: return null
        // `fullsize` is a re-encoded copy; the file as uploaded is the blob on the author's own server (PDS).
        // The directory is optional: when it can't be reached the post still has its copies.
        val pds = try { pdsOf(did) } catch (_: Exception) { null }
        val items = blueskyItems(did, images, post.optJSONObject("record")?.optJSONObject("embed"), pds, ::reachable)
        val handle = post.optJSONObject("author")?.optString("handle", "") ?: ""
        val text = post.optJSONObject("record")?.optString("text", "")
        return answer("Bluesky", titleOf(text, if (handle.isNotEmpty()) text(R.string.maglev_photo_reader_post_by_handle, handle) else text(R.string.maglev_photo_reader_post_site, "Bluesky")), url, items)
    }

    /** Resolve each image independently, keeping its place in the post. */
    internal fun blueskyItems(
        did: String, images: JSONArray, record: JSONObject?, pds: String?, reachable: (String) -> Boolean,
    ): List<Item> {
        // Rendered images can be in a different order from the record. Only
        // the full-size URL can identify which upload belongs to this slot.
        val blobs = blobsOf(record).associateBy { (cid, _) -> "https://cdn.bsky.app/img/feed_fullsize/plain/$did/$cid" }
        val items = ArrayList<Item>()
        for (i in 0 until images.length()) {
            val img = images.optJSONObject(i) ?: JSONObject()
            val ratio = img.optJSONObject("aspectRatio")
            val w = ratio?.optInt("width", 0) ?: 0
            val h = ratio?.optInt("height", 0) ?: 0
            val blob = blobs[img.optString("fullsize").removeSuffix("@jpeg")]
            // The file type travels in the fragment (never sent to the server) so the saved name matches the bytes. The original is
            // offered only when its server answers now, so a server that is down or refuses leaves the copy, which then works.
            val original = if (pds != null && blob != null) "$pds/xrpc/com.atproto.sync.getBlob?did=${enc(did)}&cid=${enc(blob.first)}#format=${blob.second}" else null
            val usable = original?.takeIf { reachable(it.substringBefore('#')) }
            val mediaId = blob?.let { (cid, _) -> "Bluesky:$did/$cid" }
            val preview = mediaId?.let {
                VideoSiteInfo.providerPreview("Bluesky", img.optString("fullsize"), img.optString("thumb"), it)
            }
            items += Item(listOf(Size(usable ?: img.optString("fullsize"), w, h)), mediaId = mediaId, preview = preview)
        }
        return items
    }

    /** The author's server (`AtprotoPersonalDataServer` in the DID document), https only, or null. */
    private fun pdsOf(did: String): String? {
        if (com.maglev.engine.EngineHost.pageProxy() != null) return null
        if (!did.startsWith("did:plc:")) return null
        val doc = JSONObject(get("https://plc.directory/${enc(did)}") ?: return null)
        val services = doc.optJSONArray("service") ?: return null
        for (i in 0 until services.length()) {
            val sv = services.optJSONObject(i) ?: continue
            if (sv.optString("type") != "AtprotoPersonalDataServer") continue
            val end = sv.optString("serviceEndpoint").trimEnd('/')
            // The host comes from the author's own document: never one on the local network.
            val host = end.removePrefix("https://")
            // A public-looking name can still point at a phone on the local network, so the name is looked up too, and a
            // name that does not answer is refused: its server is read later, when the name may answer differently.
            if (Regex("^https://[\\w.-]+$").matches(end) && !OwnNetwork.isOwn(host, resolve = true, unresolvedIsOwn = true)) return end
        }
        return null
    }

    /** The blob ids and file types of the post's own images (`record.embed.images[].image`). */
    private fun blobsOf(embed: JSONObject?): List<Pair<String, String>> {
        var e = embed ?: return emptyList()
        if (e.optString("\$type").startsWith("app.bsky.embed.recordWithMedia")) e = e.optJSONObject("media") ?: return emptyList()
        val arr = e.optJSONArray("images") ?: return emptyList()
        return (0 until arr.length()).mapNotNull {
            val image = arr.optJSONObject(it)?.optJSONObject("image") ?: return@mapNotNull null
            val cid = image.optJSONObject("ref")?.opt("\$link") as? String ?: return@mapNotNull null
            if (!Regex("^\\w+$").matches(cid)) return@mapNotNull null
            // The blob's own type (`image/png`), so a png or webp original isn't saved under a jpg name.
            val ext = when (image.optString("mimeType").substringAfter('/').lowercase()) { "png" -> "png"; "webp" -> "webp"; else -> "jpg" }
            cid to ext
        }
    }

    // endregion

    // region page pictures (Tumblr, Flickr)

    /** Every `og:image` of a page, in order, unescaped. */
    internal fun ogImages(html: String): List<String> {
        val out = ArrayList<String>()
        for (tag in Regex("<meta\\b[^>]*>", RegexOption.IGNORE_CASE).findAll(html)) {
            val t = tag.value
            if (!Regex("(?:property|name)\\s*=\\s*[\"']og:image(?::url|:secure_url)?[\"']", RegexOption.IGNORE_CASE).containsMatchIn(t)) continue
            val c = Regex("content\\s*=\\s*\"([^\"]*)\"|content\\s*=\\s*'([^']*)'", RegexOption.IGNORE_CASE).find(t) ?: continue
            val v = (c.groupValues[1].ifEmpty { c.groupValues[2] }).replace("&amp;", "&").trim()
            if (v.startsWith("https://", ignoreCase = true) && v !in out) out += v
        }
        return out
    }

    /** The page's title (`og:title`), or "". */
    private fun ogTitle(html: String): String {
        val tag = Regex("<meta\\b[^>]*og:title[^>]*>", RegexOption.IGNORE_CASE).find(html)?.value ?: return ""
        return Regex("content\\s*=\\s*\"([^\"]*)\"", RegexOption.IGNORE_CASE).find(tag)?.groupValues?.get(1)
            ?.replace("&amp;", "&")?.replace("&#39;", "'")?.replace("&quot;", "\"")?.trim() ?: ""
    }

    private fun tumblr(url: String): JSONObject? {
        val h = VideoHosts.hostOf(url) ?: return null
        val path = VideoHosts.pathOf(url)
        val (blog, id) = if (h == "tumblr.com" || h == "www.tumblr.com") {
            val m = Regex("^/([\\w-]+)/(\\d+)").find(path) ?: return null
            m.groupValues[1] to m.groupValues[2]
        } else {
            val m = Regex("^/post/(\\d+)").find(path) ?: return null
            h.removeSuffix(".tumblr.com") to m.groupValues[1]
        }
        if (!Regex("^[\\w-]+$").matches(blog)) return null
        // The address and the "WhatsApp" agent yt-dlp uses: Tumblr then sends the plain post page.
        val html = get("https://$blog.tumblr.com/post/$id", ua = "WhatsApp/2.0") ?: return null
        // A video post's page carries its cover as `og:image` too: a post that says it is a video is never photos.
        if (isVideoPage(html)) return null
        // A post's pictures are its photos; the blog's avatar never is.
        val photos = ogImages(html).filter { !it.contains("avatar", ignoreCase = true) }.map { biggestTumblr(it) }
        return answer("Tumblr", ogTitle(html).ifEmpty { text(R.string.maglev_photo_reader_post_by_blog, blog) }, url, photos.map { Item(listOf(Size(it, 0, 0))) })
    }

    /** True when the page says the post is a video (`og:type` of video, or an `og:video` tag). */
    internal fun isVideoPage(html: String): Boolean =
        Regex("<meta\\b[^>]*(?:property|name)\\s*=\\s*[\"']og:video(?::[\\w]+)?[\"']", RegexOption.IGNORE_CASE).containsMatchIn(html) ||
            Regex("<meta\\b[^>]*(?:property|name)\\s*=\\s*[\"']og:type[\"'][^>]*content\\s*=\\s*[\"']video", RegexOption.IGNORE_CASE).containsMatchIn(html) ||
            Regex("<meta\\b[^>]*content\\s*=\\s*[\"']video[^>]*(?:property|name)\\s*=\\s*[\"']og:type[\"']", RegexOption.IGNORE_CASE).containsMatchIn(html)

    /** Tumblr's sized link (`/s640x960/`) asked at its largest size (`/s2048x3072/`, the biggest Tumblr serves). */
    internal fun biggestTumblr(link: String): String =
        if (Regex("^https://\\d*\\.?media\\.tumblr\\.com/").containsMatchIn(link)) link.replace(Regex("/s\\d+x\\d+(/|$)"), "/s2048x3072$1") else link

    private fun flickr(url: String): JSONObject? {
        val m = Regex("^/photos/([^/]+)/(\\d+)").find(VideoHosts.pathOf(url)) ?: return null
        val page = "https://www.flickr.com/photos/${m.groupValues[1]}/${m.groupValues[2]}/"
        // oEmbed gives the largest public size up to the asked width; the original needs a key, so this is the best without.
        val body = get("https://www.flickr.com/services/oembed/?format=json&maxwidth=4096&maxheight=4096&url=${enc(page)}") ?: return null
        val o = JSONObject(body)
        if (o.optString("type") != "photo") return null
        val link = o.optString("url")
        return answer("Flickr", o.optString("title").ifEmpty { text(R.string.maglev_photo_reader_photo_site, "Flickr") }, url, listOf(Item(listOf(Size(link, o.optInt("width"), o.optInt("height"))))))
    }

    // endregion
}
