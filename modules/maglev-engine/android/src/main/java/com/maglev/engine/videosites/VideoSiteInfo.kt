package com.maglev.engine.videosites

import com.maglev.engine.R
import com.maglev.engine.storage.StreamMuxer
import com.maglev.engine.text
import com.maglev.engine.textLocale
import org.json.JSONObject
import kotlin.math.ln
import kotlin.math.pow

/**
 * The quality pick for a read, in Kotlin, for the work that runs with no screen: the Quick card's line, its background
 * job and the playlist queue. It follows `buildVideoSiteInfo` in utils/videoSites.ts row for row (the default sound:
 * the original language, Normal sound, Small sound at 144p and 240p), and VideoSiteInfoTest runs it on the same saved
 * reads scripts/test-video-sites.js uses, so the two picks can't drift apart unseen.
 */
object VideoSiteInfo {
    data class Part(
        val url: String,
        val headers: Map<String, String>,
        val size: Long?,
        val streamSoundConflict: StreamSoundConflict? = null,
        val language: String? = null,
        val streamPicture: StreamPicture? = null,
    )

    /** Match the original picture dimensions, even when the picker shows a portrait video's short edge. */
    data class StreamPicture(val kind: String, val codec: String, val height: Int?, val width: Int?, val bandwidth: Long?)

    /** Two identified languages share the reader's playlist URL and height. The selected row can itself be unlabelled. */
    data class StreamSoundConflict(val selectedLanguage: String?)

    data class Option(
        val id: String,
        val height: Int?,
        val audioOnly: Boolean,
        val extractAudio: Boolean,
        val ext: String,
        val estBytes: Long?,
        val video: Part,
        val audio: Part?,
        /** True only when every part's size is the file's real length; false for an estimate, an unknown size, Audio only taken out of a video, or a page off the video list. */
        val sizeExact: Boolean = false,
        /** `hls` or `dash` when [video] is a playlist (a site that only streams): saved by [VideoStreams], not as a file. Null for a file. */
        val stream: String? = null,
        /**
         * True when this phone has no decoder for the picture at this height (none of the site's formats there plays): it
         * saves, but the phone's own player can't play it. [pick] never takes such a row while another one plays.
         */
        val wontPlay: Boolean = false,
    ) {
        /** Only an unchanged file has a known destination size before the download. */
        val outputBytes: Long? get() = if (sizeExact && !extractAudio && stream == null && audio == null) estBytes else null
    }

    data class Info(val title: String, val id: String, val site: String, val thumbnail: String?, val durationSec: Double?, val options: List<Option>,
        /** "German" when the video has more than one sound track and this one is the track the rows use; else null. As the Download options "You'll get" line names it. */
        val soundName: String? = null,
        /** The channel or uploader, written into an Opus or MP3 as its artist. Null when the site gave none. */
        val uploader: String? = null,
        /** Every sound-only file of the chosen track in a codec Maglev saves (the sound ladder's input). Empty on sites that only offer whole files. */
        val audioSources: List<AudioLadder.Source> = emptyList(),
        /** The post's photos in their order (Instagram), each the largest size the read gave. Empty for a video. */
        val photos: List<Photo> = emptyList(),
        /** Where each video of a post with photos is (Instagram carousels): with [photos], what "All" saves. Empty otherwise. */
        val videoItems: List<PostVideo> = emptyList(),
        /** The song's performers as the site names them (yt-dlp's `artists`, else `artist`), joined with ", ". Null when it gave none. */
        val artist: String? = null,
        /** The album a song is from (yt-dlp's `album`), written into an M4A. Null when the site gave none. */
        val album: String? = null,
        /** The song's place on its album (yt-dlp's `track_number`), written into an M4A. Null when unknown. */
        val trackNumber: Int? = null,
        /** The site's own subtitle track to try as the song's lyrics (see [lyricsCaptionsOf]). Null when there is none. */
        val lyricsCaptions: String? = null,
        /** The song's name as the site gives it (yt-dlp's `track`): a music signal, and LRCLIB's first question. Null when it gave none. */
        val track: String? = null,
        /** True when the lyrics lookup must not ask LRCLIB: the read used your account, the video is not public ([lyricsPrivateOf]), or its song name or artist is a placeholder or the uploader ([lyricsUnnamedOf]). */
        val lyricsPrivate: Boolean = false,
        /** The lead performer LRCLIB files the song under ([leadArtistOf]). Null when the site named no artist. */
        val leadArtist: String? = null,
        /** The day the video came out as `YYYY-MM-DD` (yt-dlp's `upload_date`), written into a saved video. Null when unknown. */
        val uploadDate: String? = null,
        /** The start of the video's description (cut by [VideoSites.trim]), written into a saved video. Null when it has none. */
        val description: String? = null,
        /** The video's chapters in order, written into a saved video. Empty when the site lists none. */
        val chapters: List<Chapter> = emptyList(),
    ) {
        /** A post with both photos and videos: the switch then also offers All, and starts on it. */
        val mixed: Boolean get() = photos.isNotEmpty() && videoItems.isNotEmpty()

        /** Who a sound file names as its artist: the song's performers when the site lists them, else the uploader. */
        val tagArtist: String? get() = artist ?: uploader
    }

    /** A chapter of a video: where it starts, in milliseconds, and its title. */
    data class Chapter(val startMs: Long, val title: String)

    /** One video of a post with photos: its place (1-based, counting the photos too), its picture and length when known. */
    data class PostVideo(val position: Int, val thumbnail: String?, val durationSec: Double?, val mediaId: String? = null)

    /** As postId in downloadOptions.ts. Keep signed image links out of durable queue ids. */
    fun postId(position: Int, photo: Boolean, identity: String?): String {
        val kind = if (photo) "photo" else "video"
        val digest = if (identity.isNullOrBlank()) "" else {
            val bytes = java.security.MessageDigest.getInstance("SHA-256").digest(identity.toByteArray())
            val hex = "0123456789abcdef"
            buildString {
                for (b in bytes) {
                    append(hex[(b.toInt() and 255) ushr 4])
                    append(hex[b.toInt() and 15])
                }
            }
        }
        return "$kind-$position@$digest"
    }

    /** A position alone, including one from an older queue, cannot identify the item that was ticked. */
    fun matchesPostEntry(id: String, position: Int, photo: Boolean, identity: String?): Boolean =
        !identity.isNullOrBlank() && id == postId(position, photo, identity)

    /** The videos of a post with photos, from the trimmed read's `video_items`, in their order. As `videoItemsOf` in utils/videoSites.ts. */
    fun videoItemsOf(r: JSONObject): List<PostVideo> {
        val arr = r.optJSONArray("video_items") ?: return emptyList()
        val out = ArrayList<PostVideo>()
        val seen = HashSet<Int>()
        for (i in 0 until arr.length()) {
            val v = arr.optJSONObject(i) ?: continue
            val position = v.optInt("position", 0)
            if (position < 1 || !seen.add(position)) continue
            val thumb = if (v.isNull("thumbnail")) null else v.optString("thumbnail", "").trim().takeIf { it.startsWith("https://", ignoreCase = true) }
            val d = v.optDouble("duration", 0.0).takeIf { it > 0 && !it.isNaN() }
            val selectableId = if (v.optBoolean("unavailable") || v.isNull("media_id")) null else v.optString("media_id").trim()
            out += PostVideo(position, thumb, d, selectableId)
        }
        return out.sortedBy { it.position }
    }

    /**
     * One photo of a post: the largest picture the read gave ([url], its size when known, the extension from the link) and
     * its place in the post ([position], 1-based, counting the videos too). [preview] is a small size for a list row, and a
     * site may have cut it to a square. [whole] shows the picture large, and uncut where the site has such a size. Only the share card uses it, so the
     * TypeScript builder has no such field.
     */
    data class Photo(
        val url: String, val width: Int?, val height: Int?, val ext: String, val position: Int, val preview: String?, val mediaId: String? = null,
        val whole: String? = preview,
    ) {
        /** Mirror photoIdentity in videoSites.ts before postId hashes it. */
        val identity: String get() {
            if (!mediaId.isNullOrBlank()) return "media:$mediaId"
            val path = url.substringBefore('?').substringBefore('#')
            return if (instagramImage.matches(path)) path else url
        }
    }

    private val xOriginal = Regex("""https://pbs\.twimg\.com/media/[\w-]+\?format=[a-zA-Z0-9]+&name=orig""")
    private val skyThumb = Regex("""https://cdn\.bsky\.app/img/feed_thumbnail/plain/(did:(?:web|plc):[\w.:%-]+)/([\w-]+)(?:@jpeg)?""")
    private val skyBlob = Regex("""https://[\w.-]+/xrpc/com\.atproto\.sync\.getBlob\?did=([^&]+)&cid=([\w-]+)(?:#format=\w+)?""")

    /** Only provider renditions of this specific original can supplement a missing small size. */
    internal fun providerPreview(site: String, original: String, hint: String?, mediaId: String? = null): String? {
        if (site != "Bluesky") return if (xOriginal.matches(original)) original.removeSuffix("orig") + "small" else null
        val (did, cid) = skyThumb.matchEntire(hint ?: return null)?.destructured ?: return null
        if (mediaId != null && mediaId != "Bluesky:$did/$cid") return null
        val full = "https://cdn.bsky.app/img/feed_fullsize/plain/$did/$cid"
        if (original == full || original == "$full@jpeg") return hint
        val (author, blob) = skyBlob.matchEntire(original)?.destructured ?: return null
        return hint.takeIf { blob == cid && author == java.net.URLEncoder.encode(did, "UTF-8") }
    }

    private val instagramPreview = Regex("""https://(?:[\w-]+\.)*(?:cdninstagram\.com|fbcdn\.net)/[^\\\s]+""", RegexOption.IGNORE_CASE)
    private val instagramImage = Regex("""https://(?:[\w-]+\.)*cdninstagram\.com/.+\.(?:jpe?g|webp|png|avif)""", RegexOption.IGNORE_CASE)

    /** Only Instagram CDN addresses can supply a carousel photo or video preview. */
    internal fun isInstagramPreview(url: String): Boolean = instagramPreview.matches(url)

    private val instagramResize = Regex("""(?:^|&)stp=[^&?]*_s([1-9]\d{0,4})x([1-9]\d{0,4})(?=[_&]|$)""")

    private fun instagramResizeOf(url: String): Pair<Int, Int>? {
        val query = url.substringBefore('#').substringAfter('?', "")
        val (w, h) = instagramResize.find(query)?.destructured ?: return null
        return w.toInt() to h.toInt()
    }

    /** A resize can supply missing comparison dimensions while the chosen download keeps its measured size. */
    private fun previewReference(best: PhotoSize, resize: Pair<Int, Int>?): PhotoSize {
        val (w, h) = resize ?: return best
        if ((best.w != 0 && best.w != w) || (best.h != 0 && best.h != h)) return best
        return best.copy(w = w, h = h)
    }

    /** Only a smaller explicit resize on the same file can stand in for a size the thumbnail omits. */
    private fun resizedInstagramPhoto(candidate: PhotoSize, reference: PhotoSize, full: Pair<Int, Int>?): PhotoSize {
        val link = candidate.url.substringBefore('#').substringBefore('?')
        val original = reference.url.substringBefore('#').substringBefore('?')
        if (link != original) return candidate
        val (w, h) = instagramResizeOf(candidate.url) ?: return candidate
        if (full != null && (w >= full.first || h >= full.second)) return candidate
        return if (w < reference.w && h < reference.h) candidate.copy(w = w, h = h) else candidate
    }

    private data class PhotoSize(val source: JSONObject, val url: String, val w: Int, val h: Int) {
        val side: Int get() = maxOf(w, h)
    }

    /** The long side, in pixels, that is enough to show a picture whole on a phone. Sites stop at 1024, 1080 or 1200, and any of these will do. */
    private const val WHOLE_SIDE = 1000

    /** The short side, in pixels, that is enough for a cut-out: it fills the width of a phone's screen. */
    private const val CUT_WIDTH = 900

    /**
     * The size to show [best] whole with: the smallest of [smaller] that is long enough, else the longest. A size with another
     * shape is a cut-out, such as Instagram's squares, and only counts when there is nothing else: Reddit cuts every size of a
     * picture taller than twice its width. Then the smallest of the nearest shape that is wide enough is taken, else the
     * largest: a tall picture is shown as wide as the screen, and a long side says least about that. Not simply the largest,
     * which as a PNG can be too heavy to load. A size with a side missing never counts.
     */
    private fun wholeOf(best: PhotoSize, smaller: List<PhotoSize>): PhotoSize? {
        val near = nearestShape(best, smaller) ?: return null
        if (!sameShape(near, best)) {
            val cut = smaller.filter { sameShape(it, near) }.sortedBy { it.side }
            return cut.firstOrNull { minOf(it.w, it.h) >= CUT_WIDTH } ?: cut.last()
        }
        val uncut = smaller.filter { sameShape(it, best) }.sortedBy { it.side }
        return uncut.firstOrNull { it.side >= WHOLE_SIDE } ?: uncut.lastOrNull()
    }

    private fun nearestShape(best: PhotoSize, smaller: List<PhotoSize>): PhotoSize? {
        if (best.w == 0 || best.h == 0) return null
        return smaller.filter { it.w > 0 && it.h > 0 }.minByOrNull { stretch(it, best) }
    }

    /** How far apart two shapes are: 1 for the same one. Every side is known. */
    private fun stretch(a: PhotoSize, b: PhotoSize): Double {
        val x = a.w.toDouble() * b.h
        val y = a.h.toDouble() * b.w
        return maxOf(x, y) / minOf(x, y)
    }

    /** Within 2%, as sizes are rounded to whole pixels. False when a side is unknown. */
    private fun sameShape(a: PhotoSize, b: PhotoSize): Boolean {
        val x = a.w.toLong() * b.h
        val y = a.h.toLong() * b.w
        return x > 0 && y > 0 && maxOf(x, y) - minOf(x, y) <= maxOf(x, y) / 50
    }

    private val PHOTO_EXT = Regex("\\.(jpe?g|png|webp|heic|heif|avif)$", RegexOption.IGNORE_CASE)

    /** The file type a photo link names (`jpg` for `.jpeg`), `jpg` when it names none. As `photoExtOf` in utils/videoSites.ts. */
    fun photoExtOf(url: String): String {
        val path = url.substringBefore('#').substringBefore('?')
        // X names the type in its query (`?format=png&name=orig`) and a Bluesky original in its fragment (`#format=png`), instead of the path.
        val ext = PHOTO_EXT.find(path)?.groupValues?.get(1)?.lowercase()
            ?: Regex("[?&#]format=(jpe?g|png|webp)(?:&|#|$)", RegexOption.IGNORE_CASE).find(url)?.groupValues?.get(1)?.lowercase()
            ?: return "jpg"
        return if (ext == "jpeg") "jpg" else ext
    }

    /** Preserve the download chosen from the same bounded tail as before, but search every size for previews. */
    internal fun instagramCandidates(sizes: List<JSONObject>, limit: Int): List<JSONObject> {
        val list = sizes.map { photoSize(it) }
        val best = originalOf(list.takeLast(limit))
        // An incomplete original can lose a width tie to a size outside the old window.
        val eligible = if (best.w == 0 || best.h == 0) list.filter { originalOf(listOf(it, best)) === best } else list
        val resize = instagramResizeOf(best.url)
        val reference = previewReference(best, resize)
        val smaller = smallerSizes(eligible, best, "Instagram", reference, resize)
        // The closest shape can determine which larger cut-out is picked even when it isn't shown itself.
        val kept = setOf(previewOf(smaller)?.source, nearestShape(reference, smaller)?.source, wholeOf(reference, smaller)?.source)
        return smaller.map { it.source }.filter { it in kept }.distinct() + best.source
    }

    private fun photoSize(c: JSONObject) = PhotoSize(
        c, c.optString("url", "").trim(), c.optInt("width", 0).coerceAtLeast(0), c.optInt("height", 0).coerceAtLeast(0),
    )

    private fun originalOf(list: List<PhotoSize>): PhotoSize {
        var best = list.last()
        for (c in list) {
            val area = c.w.toLong() * c.h
            val top = best.w.toLong() * best.h
            if (area > top || (area == top && area > 0 && photoExtOf(c.url) == "jpg" && photoExtOf(best.url) != "jpg")) best = c
        }
        // Renditions of one photo can omit an axis. Compare only a known dimension, never the URL order.
        val widest = list.maxBy { it.w }
        val tallest = list.maxBy { it.h }
        return when {
            // With no complete sizes, follow yt-dlp's width then height priority.
            best.w == 0 || best.h == 0 -> when {
                widest.w > 0 -> widest
                tallest.h > 0 -> tallest
                else -> best
            }
            widest.h == 0 && widest.w > best.w -> widest
            tallest.w == 0 && tallest.h > best.h -> tallest
            else -> best
        }
    }

    private fun smallerSizes(
        list: List<PhotoSize>, best: PhotoSize, site: String, reference: PhotoSize, resize: Pair<Int, Int>?,
    ): List<PhotoSize> {
        // Keep query-only size variants. Only the fragment is absent from an HTTP request.
        val instagram = site.startsWith("Instagram", ignoreCase = true)
        return list.mapNotNull { candidate ->
            if (site == "Bluesky" || candidate.url.substringBefore('#') == best.url.substringBefore('#') ||
                (instagram && !isInstagramPreview(candidate.url))) return@mapNotNull null
            val infer = instagram && candidate.w == 0 && candidate.h == 0
            val c = if (infer) resizedInstagramPhoto(candidate, reference, resize) else candidate
            val top = if (infer) reference else best
            c.takeIf {
                (c.w in 1 until top.w && (top.h == 0 || c.h <= top.h)) ||
                    (c.h in 1 until top.h && (top.w == 0 || c.w <= top.w))
            }
        }.sortedBy { it.w }
    }

    private fun previewOf(smaller: List<PhotoSize>) = smaller.firstOrNull { it.w >= 150 } ?: smaller.lastOrNull()

    /**
     * The post's photos from the trimmed read's `images`: per photo the largest size (width × height; a jpg wins a tie,
     * since every gallery shows it; with no sizes at all, the last link as a fallback). As `photosOf` in
     * utils/videoSites.ts.
     */
    fun photosOf(r: JSONObject): List<Photo> {
        val arr = r.optJSONArray("images") ?: return emptyList()
        val out = ArrayList<Photo>()
        val seen = HashSet<Int>()
        for (i in 0 until arr.length()) {
            val img = arr.optJSONObject(i) ?: continue
            val position = img.optInt("position", 0)
            if (position < 1 || !seen.add(position)) continue
            val cands = img.optJSONArray("candidates") ?: continue
            val list = ArrayList<PhotoSize>()
            for (j in 0 until cands.length()) {
                val c = cands.optJSONObject(j) ?: continue
                val size = photoSize(c)
                if (size.url.startsWith("https://", ignoreCase = true)) list += size
            }
            if (list.isEmpty()) continue
            val site = r.optString("extractor_key")
            val best = originalOf(list)
            val resize = if (site.startsWith("Instagram", ignoreCase = true)) instagramResizeOf(best.url) else null
            val reference = previewReference(best, resize)
            val smaller = smallerSizes(list, best, site, reference, resize)
            val mediaId = (img.opt("media_id") as? String)?.trim()
            val preview = previewOf(smaller)?.url
                ?: providerPreview(site, best.url, img.opt("preview") as? String, mediaId)
            // X lists the original alone. Its small rendition is 680 pixels long at most, its medium one 1200. Both are uncut.
            val whole = wholeOf(reference, smaller)?.url ?: if (xOriginal.matches(best.url)) best.url.removeSuffix("orig") + "medium" else preview
            out += Photo(best.url, best.w.takeIf { it > 0 }, best.h.takeIf { it > 0 }, photoExtOf(best.url), position, preview, mediaId, whole)
        }
        return out.sortedBy { it.position }
    }

    /** "Title.jpg" for a post with one photo, "Title 3.jpg" (its place in the post) when it has more. As `photoFileName`. */
    fun photoFileName(info: Info, p: Photo): String {
        val title = cleanTitle(info.title)
        val fallback = cleanTitle(info.site)
            .ifEmpty { cleanTitle(text(R.string.maglev_video_fallback_photo_name)) }
            .ifEmpty { "Photo" } // i18n-ok: Safe basename when the translation has no usable characters
        val base = if (title.isNotEmpty()) title else fallback
        return (if (info.photos.size > 1) "$base ${p.position}" else base) + "." + p.ext
    }

    /** `addDownload` options for one photo: a plain file that keeps the photo's own page link ([pageUrl]) to be read again. */
    fun photoAddOptions(p: Photo, pageUrl: String, name: String, folder: String?, noSite: Boolean = false, account: Boolean = false): Map<String, Any?> {
        val opts = LinkedHashMap<String, Any?>()
        // Without a tag the app guesses the host from the page link at finish time, so a private save must say no site outright.
        if (noSite) opts["stats"] = statsTag(null, null, null, noSite = true, account = account)
        opts["pageUrl"] = pageUrl
        opts["fromRead"] = true
        // The post queue supplies the suffix. A CDN can encode a different image format at that URL.
        opts["photoSuffix"] = true
        opts["name"] = name
        if (folder != null) opts["folder"] = folder
        return opts
    }

    const val MAX_QUALITIES = 8
    /** The tallest height the list offers. The default quality stays 1080p: a taller row is only taken when picked. */
    const val MAX_VIDEO_HEIGHT = 2160
    /** What "best" has always meant (jobs saved by an older build, the playlist queue): up to 1080p, never 4K unasked. */
    const val BEST_HEIGHT = 1080
    private const val SMALL_SOUND_MAX_HEIGHT = 240

    private class Cand(val f: JSONObject, val index: Int)

    private fun num(o: JSONObject, k: String): Double? {
        if (!o.has(k) || o.isNull(k)) return null
        val v = o.opt(k) as? Number ?: return null
        val d = v.toDouble()
        return if (d.isFinite() && d > 0) d else null
    }

    private fun str(o: JSONObject, k: String): String? = if (!o.has(k) || o.isNull(k)) null else o.optString(k, "")

    private fun shortEdge(f: JSONObject): Int? {
        val h = num(f, "height")
        val w = num(f, "width")
        return (if (h != null && w != null) minOf(h, w) else h)?.toInt()
    }

    private fun isFile(f: JSONObject): Boolean {
        val url = str(f, "url") ?: return false
        return url.startsWith("https://", ignoreCase = true) && str(f, "protocol") == "https"
    }

    /** `hls` for `m3u8` and `m3u8_native`, `dash` for `http_dash_segments`, else null. As `streamKindOf` in utils/videoSites.ts. */
    internal fun streamKindOf(f: JSONObject): String? {
        val p = str(f, "protocol") ?: ""
        if (p == "m3u8" || p == "m3u8_native") return "hls"
        return if (p == "http_dash_segments") "dash" else null
    }

    /** The playlist address: `url` for HLS, `manifest_url` for DASH (its `url` is a fragment base). Null unless https. */
    internal fun streamUrlOf(f: JSONObject): String? {
        val u = if (streamKindOf(f) == "dash") str(f, "manifest_url") else str(f, "url")
        return if (u != null && u.startsWith("https://", ignoreCase = true)) u else null
    }

    /** A playlist that is not locked. As `isStream` in utils/videoSites.ts. */
    internal fun isStream(f: JSONObject): Boolean = streamKindOf(f) != null && streamUrlOf(f) != null && !f.optBoolean("has_drm", false)

    /** The sound a saved stream can be copied into an `.m4a` from: AAC (the same test `buildVideoSiteInfo` uses for its Audio only row). */
    private val PLAYABLE_SOUND = Regex("^(mp4a|aac)", RegexOption.IGNORE_CASE)

    /**
     * Whether a format is a stream the stream path can save as it is: a playlist that is not locked, carrying a picture
     * with its sound or a sound alone. A picture-only playlist is not (its sound would have to be joined). The read
     * check ([VideoSites.checkReadable]) uses this to tell a stream-only site it can save from one it can't.
     */
    internal fun streamSavable(f: JSONObject): Boolean {
        if (!isStream(f)) return false
        return when (kindOf(f)) {
            Kind.AUDIO -> PLAYABLE_SOUND.containsMatchIn(str(f, "acodec") ?: "")
            Kind.SINGLE -> true
            Kind.VIDEO -> false
        }
    }

    private val unknownLanguage = setOf("und", "mul", "zxx", "unknown")

    private fun languageTag(value: Any?): String = (value as? String)?.trim()?.lowercase()?.replace('_', '-').orEmpty()

    /** Reader and probe labels must agree exactly after case and separator normalization. */
    internal fun identifiedLanguage(value: Any?): String? {
        val tag = languageTag(value)
        return tag.takeIf { it.isNotEmpty() && it.substringBefore('-') !in unknownLanguage }
    }

    private data class StreamSoundTarget(val url: String, val audioOnly: Boolean, val height: Double?)

    private fun streamSoundTarget(f: JSONObject): StreamSoundTarget? {
        if (streamKindOf(f) == null) return null
        val url = streamUrlOf(f) ?: return null
        val kind = kindOf(f)
        if (kind == Kind.VIDEO) return null
        val audioOnly = kind == Kind.AUDIO
        return StreamSoundTarget(url, audioOnly, if (audioOnly) null else num(f, "height"))
    }

    /** Find language conflicts before the reader filters formats to the chosen sound. */
    private fun streamSoundConflicts(streams: List<Cand>): Set<StreamSoundTarget> {
        val languages = mutableMapOf<StreamSoundTarget, String>()
        val conflicts = mutableSetOf<StreamSoundTarget>()
        for (candidate in streams) {
            val target = streamSoundTarget(candidate.f) ?: continue
            val language = identifiedLanguage(candidate.f.opt("language")) ?: continue
            val first = languages.putIfAbsent(target, language)
            if (first != null && first != language) conflicts += target
        }
        return conflicts
    }

    private fun streamPart(f: JSONObject, soundConflicts: Set<StreamSoundTarget>): Part {
        val headers = LinkedHashMap<String, String>()
        f.optJSONObject("http_headers")?.let { h -> h.keys().forEach { k -> headers[k] = h.optString(k) } }
        val conflict = if (streamSoundTarget(f) in soundConflicts) StreamSoundConflict(identifiedLanguage(f.opt("language"))) else null
        val language = if (conflict == null) identifiedLanguage(f.opt("language")) else null
        val picture = if (kindOf(f) == Kind.SINGLE) StreamPicture(
            requireNotNull(streamKindOf(f)), (f.opt("vcodec") as? String)?.trim()?.lowercase().orEmpty(),
            num(f, "height")?.toInt(), num(f, "width")?.toInt(), num(f, "tbr")?.let { Math.round(it * 1000) },
        ) else null
        return Part(streamUrlOf(f) ?: "", headers, null, conflict, language, picture)
    }

    /** A stream's size is never stated: the bitrate (audio gives `abr`) times the length, or null when either is unknown. */
    private fun streamSizeOf(f: JSONObject, duration: Double?): Long? {
        val kbps = num(f, "tbr") ?: num(f, "abr") ?: return null
        return if (duration != null) Math.round(kbps * 1000 * duration / 8) else null
    }

    private enum class Kind { AUDIO, VIDEO, SINGLE }

    private fun kindOf(f: JSONObject): Kind {
        val v = str(f, "vcodec")
        if (v == "none") return Kind.AUDIO
        if (str(f, "acodec") == "none" && !v.isNullOrEmpty()) return Kind.VIDEO
        return if (isUnmarkedSound(f)) Kind.AUDIO else Kind.SINGLE
    }

    /** Extensions that only ever name a sound file. As `SOUND_EXT` in utils/videoSites.ts. */
    private val SOUND_EXT = setOf("mp3", "m4a", "aac", "ogg", "oga", "opus", "flac", "wav")

    /**
     * A sound file the site didn't mark as one: a plain file (not a playlist) with a sound extension, no picture codec and
     * no picture size. A file with any other extension is not guessed to be sound. As `isUnmarkedSound` in utils/videoSites.ts.
     */
    private fun isUnmarkedSound(f: JSONObject): Boolean =
        str(f, "vcodec").isNullOrEmpty() && num(f, "width") == null && num(f, "height") == null && streamKindOf(f) == null &&
            (str(f, "ext") ?: "").lowercase() in SOUND_EXT

    private fun quality(c: Cand): Double = num(c.f, "tbr") ?: num(c.f, "abr") ?: 0.0

    private fun best(list: List<Cand>): Cand? {
        var top: Cand? = null
        for (c in list) {
            val t = top
            if (t == null || quality(c) > quality(t) || (quality(c) == quality(t) && c.index > t.index)) top = c
        }
        return top
    }

    private fun smallest(list: List<Cand>): Cand? {
        var low: Cand? = null
        for (c in list) {
            val l = low
            if (quality(c) > 0 && (l == null || quality(c) < quality(l))) low = c
        }
        return low
    }

    private fun part(f: JSONObject): Part {
        val headers = LinkedHashMap<String, String>()
        f.optJSONObject("http_headers")?.let { h -> h.keys().forEach { k -> headers[k] = h.optString(k) } }
        return Part(str(f, "url") ?: "", headers, num(f, "filesize")?.toLong(), language = identifiedLanguage(f.opt("language")))
    }

    private fun sizeOf(f: JSONObject): Long? = (num(f, "filesize") ?: num(f, "filesize_approx"))?.toLong()

    /** True when the size is the file's real length (`filesize`), not yt-dlp's rough `filesize_approx` or a bitrate guess. */
    private fun isExactSize(f: JSONObject): Boolean = num(f, "filesize") != null

    private fun sizeOrRate(f: JSONObject, duration: Double?): Long? {
        sizeOf(f)?.let { return it }
        val kbps = num(f, "tbr") ?: return null
        return if (duration != null) Math.round(kbps * 1000 * duration / 8) else null
    }

    /** X's plain files list a peak bitrate; the playlist copy of the same height has the real average. See videoSites.ts. */
    private fun xSizeOf(f: JSONObject, formats: List<JSONObject>, duration: Double?): Long? {
        num(f, "filesize")?.let { return it.toLong() }
        val h = shortEdge(f) ?: return null
        if (duration == null) return null
        val hls = formats.firstOrNull { shortEdge(it) == h && str(it, "vcodec") != "none" && str(it, "protocol") == "m3u8_native" && num(it, "tbr") != null }
        val kbps = hls?.let { num(it, "tbr") } ?: return null
        return Math.round(kbps * 1000 * duration / 8)
    }

    private fun rankOf(c: Cand): Double? {
        if (!c.f.has("language_preference") || c.f.isNull("language_preference")) return null
        val v = (c.f.opt("language_preference") as? Number)?.toDouble() ?: return null
        return if (v.isFinite()) v else null
    }

    private fun canExtractM4a(f: JSONObject): Boolean {
        val ext = str(f, "ext")
        if (ext != "mp4" && ext != "m4v") return false
        val ac = (str(f, "acodec") ?: "").trim().lowercase()
        if (ac.isEmpty() || ac == "none") return true
        return ac.startsWith("mp4a") || ac.startsWith("aac")
    }

    /**
     * Whether a picture-only stream is one the list offers: the Media3 joiner takes it with AAC
     * ([StreamMuxer.canJoinCodecs]; the same rule as `canJoinCodecs` in utils/videoSites.ts), and it is not HDR.
     * HDR is checked here on top, because the joiner's rule only looks at VP9's profile: a 10-bit AV1 or HEVC
     * picture, or any stream the site calls HDR, would be listed as plain 8-bit. Mirrors `pictureJoins` there. HDR is
     * left out of this list on purpose: the Quick card and background jobs pick by height and never by HDR, so only the
     * Download options screen (TypeScript) lists HDR rows, as separate choices.
     */
    internal fun pictureJoins(vcodec: String?, dynamicRange: String?): Boolean {
        if (!StreamMuxer.canJoinCodecs(vcodec, JOIN_SOUND)) return false
        val range = dynamicRange?.trim()?.uppercase() ?: ""
        if (range.isNotEmpty() && range != "SDR") return false
        val parts = (vcodec ?: "").trim().lowercase().split('.')
        if (parts[0] == "av01") return parts.size < 4 || parts[3] == "08"
        if (parts[0] == "hvc1" || parts[0] == "hev1") return parts.size < 2 || parts[1] == "1"
        return true
    }

    /**
     * How this phone plays a picture named as yt-dlp names codecs, from [support] (`CodecProbe.get`): `hardware`,
     * `software`, `none` or `unknown`. Unknown without a probe, and for a codec the probe doesn't name. 10-bit HEVC,
     * VP9 profile 2 and 10-bit AV1 are looked up as their own profile. As `decodeLevelOf` in utils/videoSites.ts.
     */
    internal fun decodeLevel(vcodec: String?, support: Map<String, Any?>?): String {
        if (support == null) return "unknown"
        val c = (vcodec ?: "").trim().lowercase()
        val parts = c.split('.')
        val key = when {
            parts[0] == "avc1" || parts[0] == "avc3" || c == "h264" -> "avc"
            parts[0] == "hvc1" || parts[0] == "hev1" -> if (parts.getOrNull(1) == "2") "hevc10" else "hevc"
            c == "h265" || c == "hevc" -> "hevc"
            parts[0] == "vp09" -> if (parts.getOrNull(1)?.toIntOrNull() == 2) "vp9_10" else "vp9"
            parts[0] == "vp9" -> if (parts.getOrNull(1) == "2") "vp9_10" else "vp9"
            parts[0] == "av01" || c == "av1" -> if (parts.getOrNull(3) == "10") "av1_10" else "av1"
            else -> return "unknown"
        }
        val level = support[key] as? String
        return if (level == "hardware" || level == "software" || level == "none") level else "unknown"
    }

    /** Best first: decoded in hardware, can't tell (an older Android doesn't say), decoded in software, no decoder at all. */
    private val PLAY_ORDER = mapOf("hardware" to 0, "unknown" to 1, "software" to 2, "none" to 3)

    /** The sound a picture is offered with: only AAC tracks are listed (`savableAudio`). */
    private const val JOIN_SOUND = "mp4a.40.2"

    /**
     * Whether a read's `filesize` is the file's real length, as `sizesTrusted` in utils/videoSites.ts: not when the generic
     * reader read the page, nor when the address yt-dlp settled on (`webpage_url`) is off the video list ([isListed]).
     */
    internal fun sizesTrusted(r: JSONObject, isListed: (String) -> Boolean): Boolean {
        if (str(r, "extractor_key")?.startsWith("generic", ignoreCase = true) == true) return false
        val page = str(r, "webpage_url")
        return page.isNullOrEmpty() || isListed(page)
    }

    /** The codec of a sound-only format as the ladder names it; null for one Maglev doesn't save. As `audioCodecOf` in utils/videoSites.ts. */
    private fun audioCodecOf(f: JSONObject): String? {
        val ac = (str(f, "acodec") ?: "").trim().lowercase()
        val ext = (str(f, "ext") ?: "").lowercase()
        return when {
            ac == "opus" -> "opus"
            ac.startsWith("mp4a") || ac.startsWith("aac") -> "aac"
            ac == "mp3" -> "mp3"
            ac == "flac" -> "flac"
            ac.startsWith("pcm") || ext == "wav" -> "wav"
            // QingTing names the extension as the codec.
            (ac.isEmpty() || ac == "m4a") && ext == "m4a" -> "aac"
            ac.isEmpty() && (ext == "mp3" || ext == "opus" || ext == "flac") -> ext
            else -> null
        }
    }

    private fun kbpsOf(f: JSONObject): Int? = (num(f, "abr") ?: num(f, "tbr"))?.let { Math.round(it).toInt() }

    private val SOURCE_EXT = mapOf("opus" to "opus", "aac" to "m4a", "mp3" to "mp3", "flac" to "flac", "wav" to "wav")

    private fun audioSource(c: Cand, codec: String, duration: Double?): AudioLadder.Source {
        val kbps = kbpsOf(c.f)
        val listed = sizeOf(c.f)
        val est = listed ?: if (kbps != null && duration != null) Math.round(kbps * 1000 * duration / 8) else null
        return AudioLadder.Source(
            str(c.f, "format_id") ?: "audio-${c.index}", codec, kbps, str(c.f, "ext")?.ifEmpty { null } ?: SOURCE_EXT.getValue(codec), est,
            listed != null && isExactSize(c.f), part(c.f), null,
        )
    }

    /**
     * The ladder's already-matched sources: plain files of the selected track, or its AAC playlists, preferring stereo.
     */
    private fun audioSourcesOf(all: List<Cand>, streams: List<Cand>, duration: Double?, soundConflicts: Set<StreamSoundTarget>): List<AudioLadder.Source> {
        val plain = all.filter {
            kindOf(it.f) == Kind.AUDIO && !(str(it.f, "format_id") ?: "").endsWith("-drc") && !it.f.optBoolean("has_drm", false) && audioCodecOf(it.f) != null
        }
        if (plain.isEmpty()) {
            return streams.filter { kindOf(it.f) == Kind.AUDIO && PLAYABLE_SOUND.containsMatchIn(str(it.f, "acodec") ?: "") }.map { c ->
                AudioLadder.Source(
                    str(c.f, "format_id") ?: "audio-${c.index}", "aac", kbpsOf(c.f), "m4a", streamSizeOf(c.f, duration), false, streamPart(c.f, soundConflicts), streamKindOf(c.f),
                )
            }
        }
        val stereo = plain.filter { (num(it.f, "audio_channels") ?: 2.0) <= 2 }
        return (if (stereo.isNotEmpty()) stereo else plain).map { audioSource(it, audioCodecOf(it.f)!!, duration) }
    }

    /**
     * The quality list of a trimmed read, as utils/videoSites.ts builds it. [phoneLanguage] ("en") is set when the
     * Sound language setting is "Phone's language": a usable track in that language is used when available without
     * losing the only known video option. [support] is what this phone decodes (`CodecProbe.get`): each
     * height takes the picture it plays best and a height with nothing it can play is marked [Option.wontPlay]; null
     * counts every format as playable.
     */
    fun build(r: JSONObject, phoneLanguage: String? = null, support: Map<String, Any?>? = null, isListed: (String) -> Boolean = { true }): Info {
        val arr = r.optJSONArray("formats")
        val raw = ArrayList<JSONObject>()
        if (arr != null) for (i in 0 until arr.length()) raw += arr.optJSONObject(i) ?: JSONObject()
        // Off the list, a stated size is only a guess: it moves to the approximate field, so nothing there reads as exact.
        if (!sizesTrusted(r, isListed)) {
            for (f in raw) {
                val stated = num(f, "filesize") ?: continue
                f.put("filesize_approx", num(f, "filesize_approx") ?: stated)
                f.remove("filesize")
            }
        }
        val isX = str(r, "extractor_key") == "Twitter"
        val all = raw.mapIndexed { i, f -> Cand(f, i) }.filter { isFile(it.f) && !it.f.optBoolean("has_drm", false) }
        val streams = raw.mapIndexed { i, f -> Cand(f, i) }.filter { isStream(it.f) }
        val soundConflicts = streamSoundConflicts(streams)
        val savableAudio = all.filter {
            kindOf(it.f) == Kind.AUDIO && (str(it.f, "ext") == "m4a" || (str(it.f, "acodec") ?: "").startsWith("mp4a")) &&
                !(str(it.f, "format_id") ?: "").endsWith("-drc")
        }
        fun topOf(list: List<Cand>): Double? = list.mapNotNull { rankOf(it) }.maxOrNull()
        val referenceAudio = (all + streams).filter { kindOf(it.f) == Kind.AUDIO }.sortedBy { it.index }
        val topRank = topOf(referenceAudio)
        fun isTop(c: Cand, rank: Double?) = rank == null || rankOf(c) == rank
        // The default track: the original's language (or the top rank's), never an audio description.
        val description = { c: Cand -> Regex("descri", RegexOption.IGNORE_CASE).containsMatchIn(str(c.f, "format_note") ?: "") }
        val ranked = savableAudio.any { rankOf(it) != null || !(str(it.f, "language") ?: "").isBlank() || description(it) }
        val originalLead = referenceAudio.firstOrNull { isTop(it, topRank) && !description(it) }
            ?: referenceAudio.firstOrNull { isTop(it, topRank) }
        fun sameSound(a: Cand, b: Cand): Boolean {
            if (description(a) != description(b)) return false
            val aLang = languageTag(a.f.opt("language"))
            val bLang = languageTag(b.f.opt("language"))
            if (aLang.isNotEmpty() || bLang.isNotEmpty()) return aLang.isNotEmpty() && aLang == bLang
            return rankOf(a) == rankOf(b)
        }
        val singleFiles = all.filter { kindOf(it.f) == Kind.SINGLE && (str(it.f, "ext") == "mp4" || str(it.f, "ext") == "m4v") }
        val pictureStreams = streams.filter { kindOf(it.f) == Kind.SINGLE }
        val plainSounds = all.filter {
            kindOf(it.f) == Kind.AUDIO && !(str(it.f, "format_id") ?: "").endsWith("-drc") && audioCodecOf(it.f) in setOf("mp3", "flac", "wav")
        }
        val videos = all.filter {
            kindOf(it.f) == Kind.VIDEO && pictureJoins(str(it.f, "vcodec"), str(it.f, "dynamic_range")) && shortEdge(it.f) != null
        }
        val phone = phoneLanguage?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }
        fun baseLang(c: Cand) = languageTag(c.f.opt("language")).substringBefore('-')
        val groupCount = referenceAudio.map { languageTag(it.f.opt("language")) to description(it) }.distinct().size
        val defaultLead = if (originalLead != null && originalLead in all &&
            savableAudio.none { sameSound(it, originalLead) } && streams.none { sameSound(it, originalLead) }) {
            savableAudio.filter { description(it) == description(originalLead) }
                .maxByOrNull { rankOf(it) ?: Double.NEGATIVE_INFINITY } ?: originalLead
        } else originalLead
        // Opus can supply the audio ladder but cannot make a Quick card row on its own.
        val phoneLead = if (phone != null && groupCount > 1) {
            val joinablePicture = videos.any { (shortEdge(it.f) ?: 0) <= MAX_VIDEO_HEIGHT }
            val combined = (singleFiles + pictureStreams).filter { (shortEdge(it.f) ?: 0) <= MAX_VIDEO_HEIGHT }
            fun hasVideo(lead: Cand): Boolean = combined.any { sameSound(it, lead) } ||
                (joinablePicture && savableAudio.any { sameSound(it, lead) })
            val originalHasVideo = defaultLead?.let(::hasVideo) == true
            val streamSounds = streams.filter { kindOf(it.f) == Kind.AUDIO && streamSavable(it.f) }
            val rowSounds = savableAudio + plainSounds + streamSounds + combined
            referenceAudio.filter { lead ->
                baseLang(lead) == phone && !description(lead) && rowSounds.any { sameSound(it, lead) } &&
                    (!originalHasVideo || hasVideo(lead))
            }.maxByOrNull { rankOf(it) ?: Double.NEGATIVE_INFINITY }
        } else null
        val selectedLead = phoneLead ?: defaultLead
        val stereoSource = if (selectedLead == null) emptyList() else savableAudio.filter { sameSound(it, selectedLead) }
        val stereo = stereoSource.filter { (num(it.f, "audio_channels") ?: 2.0) <= 2 }
        val audioPool = if (stereo.isNotEmpty()) stereo else stereoSource
        val audio = best(audioPool)
        val lowest = smallest(audioPool)
        val smallAudio = if (audio != null && lowest != null && quality(lowest) <= quality(audio) * 0.75) lowest else audio
        val selectedLanguage = languageTag(selectedLead?.f?.opt("language"))
        val selectedRank = selectedLead?.let(::rankOf)
        val selectedDescription = selectedLead?.let(description) ?: false
        fun matchesSound(c: Cand): Boolean {
            val language = languageTag(c.f.opt("language"))
            val rank = rankOf(c)
            if (description(c) != selectedDescription) return false
            if (selectedLanguage.isNotEmpty() && language.isNotEmpty()) return language == selectedLanguage
            if (selectedLanguage.isNotEmpty()) return phoneLead == null && rank == null
            if (selectedRank != null && rank != null) return rank == selectedRank
            if (selectedRank != null) return phoneLead == null && language.isEmpty() && rank == null
            return phoneLead == null
        }
        fun knownMatch(c: Cand): Boolean {
            val language = languageTag(c.f.opt("language"))
            return if (selectedLanguage.isNotEmpty()) language == selectedLanguage else selectedRank != null && rankOf(c) == selectedRank
        }
        val singles = singleFiles.filter(::matchesSound)

        val heights = LinkedHashSet<Int?>()
        singles.forEach { heights += shortEdge(it.f) }
        if (audio != null) videos.forEach { heights += shortEdge(it.f) }
        val ordered = heights.filter { it == null || it <= MAX_VIDEO_HEIGHT }.sortedByDescending { it ?: -1 }.take(MAX_QUALITIES)

        val duration = num(r, "duration")
        val options = ArrayList<Option>()
        val extractable = ArrayList<Pair<Cand, Option>>()
        fun rank(c: Cand) = PLAY_ORDER.getValue(decodeLevel(str(c.f, "vcodec"), support))
        // The formats of a list this phone plays best (all of them without a probe), as `bestPlaying` in utils/videoSites.ts.
        fun bestPlaying(list: List<Cand>): List<Cand> {
            val top = list.minOfOrNull { rank(it) } ?: return list
            return list.filter { rank(it) == top }
        }
        fun plays(c: Cand?) = c != null && decodeLevel(str(c.f, "vcodec"), support) != "none"
        for (h in ordered) {
            // Only the pictures this phone plays best compete: hardware before software, and no decoder at all only when
            // nothing at this height has one. Among those, H.264 plays everywhere and joins fastest; VP9 and AV1 only win
            // at a height H.264 doesn't reach, or where the phone plays them better.
            val here = bestPlaying(videos.filter { shortEdge(it.f) == h })
            val plain = here.filter { StreamMuxer.mimeForCodec(str(it.f, "vcodec")) == "video/avc" }
            val joined = best(plain.ifEmpty { here })
            // A single file wins its height, unless the phone can't play it and the joined picture there plays.
            val playableSingles = bestPlaying(singles.filter { shortEdge(it.f) == h })
            val knownSingles = playableSingles.filter(::knownMatch)
            val oneFile = best(knownSingles.ifEmpty { playableSingles })
            val single = if (oneFile != null && !plays(oneFile) && audio != null && plays(joined)) null else oneFile
            val video = if (single != null) null else joined
            if (single != null) {
                val est = (if (isX) xSizeOf(single.f, raw, duration) else sizeOf(single.f)) ?: sizeOrRate(single.f, duration)
                val o = Option(str(single.f, "format_id") ?: "single-${single.index}", h, false, false, str(single.f, "ext") ?: "mp4", est, part(single.f), null, est != null && isExactSize(single.f), wontPlay = !plays(single))
                options += o
                if (canExtractM4a(single.f)) extractable += single to o
            } else if (video != null && audio != null) {
                val sound = if (h != null && h <= SMALL_SOUND_MAX_HEIGHT && smallAudio != null) smallAudio else audio
                val v = sizeOrRate(video.f, duration)
                val a = sizeOf(sound.f) ?: streamSizeOf(sound.f, duration)
                options += Option(
                    "${str(video.f, "format_id") ?: video.index}+${str(sound.f, "format_id") ?: sound.index}", h, false, false, "mp4",
                    if (v != null && a != null) v + a else null, part(video.f), part(sound.f),
                    v != null && a != null && isExactSize(video.f) && isExactSize(sound.f),
                    wontPlay = !plays(video),
                )
            }
        }
        if (audio != null) {
            options += Option("audio-${str(audio.f, "format_id") ?: audio.index}", null, true, false, "m4a", sizeOf(audio.f), part(audio.f), null, sizeOf(audio.f) != null && isExactSize(audio.f))
        } else if (extractable.isNotEmpty()) {
            var from: Option? = null
            val safe = if (selectedLead != null) extractable.filter { sameSound(it.first, selectedLead) } else extractable
            for ((_, o) in safe) {
                val p = from
                if (p == null) { from = o; continue }
                if (o.estBytes != null && (p.estBytes == null || o.estBytes < p.estBytes)) { from = o; continue }
                if (o.estBytes == p.estBytes && o.height != null && (p.height == null || o.height < p.height)) from = o
            }
            from?.let { options += Option("audio-extract-${it.id}", null, true, true, "m4a", it.estBytes, it.video, null, false) }
        }
        // A site that only streams (SoundCloud, some Twitch videos) has no plain file for a kind: the best stream of that
        // kind stands in, saved by the stream path. Plain files always win. As the same step in buildVideoSiteInfo.
        if (options.none { !it.audioOnly }) {
            val pictures = pictureStreams.filter(::matchesSound)
            val rows = LinkedHashSet<Int?>().also { set -> pictures.forEach { set += shortEdge(it.f) } }
                .filter { it == null || it <= MAX_VIDEO_HEIGHT }.sortedByDescending { it ?: -1 }.take(MAX_QUALITIES)
                .mapNotNull { h ->
                    val atHeight = pictures.filter { shortEdge(it.f) == h }
                    val known = atHeight.filter(::knownMatch)
                    // With no separate audio rows the bitrate winner still determines which dub this row represents.
                    val pool = known.ifEmpty { atHeight }
                    val lead = best(pool) ?: return@mapNotNull null
                    val c = best(bestPlaying(pool.filter { sameSound(it, lead) })) ?: lead
                    Option(str(c.f, "format_id") ?: "stream-${c.index}", h, false, false, "mp4", streamSizeOf(c.f, duration), streamPart(c.f, soundConflicts), null, false, streamKindOf(c.f), wontPlay = !plays(c))
                }
            options.addAll(0, rows)
        }
        if (options.none { it.audioOnly }) {
            // AAC and MP3 tracks play as saved; others (Opus in Ogg) are left out rather than saved as a file that won't play.
            val sounds = streams.filter { kindOf(it.f) == Kind.AUDIO && (selectedLead == null || sameSound(it, selectedLead)) && matchesSound(it) && PLAYABLE_SOUND.containsMatchIn(str(it.f, "acodec") ?: "") }
            best(sounds)?.let { c ->
                options += Option("audio-${str(c.f, "format_id") ?: c.index}", null, true, false, "m4a", streamSizeOf(c.f, duration), streamPart(c.f, soundConflicts), null, false, streamKindOf(c.f))
            }
        }
        // A page whose only sound is a plain MP3 file (Bandcamp), or a FLAC or WAV one, has no row yet, so no screen could
        // save it: offer that file as it is (it plays as saved; Opus stays left out). Only when nothing else is offered, so no other site's list changes. As the same step in buildVideoSiteInfo.
        if (options.isEmpty()) {
            val sounds = plainSounds.filter { (selectedLead == null || sameSound(it, selectedLead)) && matchesSound(it) }
            val mp3 = sounds.filter { audioCodecOf(it.f) == "mp3" }
            best(mp3.ifEmpty { sounds })?.let { c ->
                val est = sizeOf(c.f) ?: streamSizeOf(c.f, duration)
                options += Option("audio-${str(c.f, "format_id") ?: c.index}", null, true, false, str(c.f, "ext")?.ifEmpty { null } ?: SOURCE_EXT.getValue(audioCodecOf(c.f)!!), est, part(c.f), null, est != null && isExactSize(c.f))
            }
        }
        val id = if (r.has("id") && !r.isNull("id")) r.opt("id").toString().trim() else ""
        // The sound track the rows use, named when the video has more than one (the same rule as `showSoundLanguage` on the
        // Download options screen). A track is a language, with audio description as its own.
        fun trackKey(c: Cand): String {
            val lang = languageTag(c.f.opt("language"))
            val base = lang.ifEmpty { rankOf(c)?.let { "rank$it" } ?: "default" }
            return if (description(c)) "$base#ad" else base
        }
        val trackGroups = if (ranked) savableAudio.groupBy { trackKey(it) } else emptyMap()
        val chosenLead = selectedLead?.let { lead -> savableAudio.firstOrNull { sameSound(it, lead) } }
        val soundName = if (trackGroups.size > 1 && chosenLead != null) {
            val first = trackGroups[trackKey(chosenLead)]?.minByOrNull { it.index }
            first?.let { languageName(str(it.f, "language")?.trim()).ifEmpty { text(R.string.maglev_video_sound_track, it.index + 1) } }
        } else {
            null
        }
        return Info(
            (str(r, "title") ?: "").trim(), id, str(r, "extractor_key") ?: "", str(r, "thumbnail")?.ifEmpty { null }, duration, options, soundName,
            str(r, "uploader")?.trim()?.ifEmpty { null },
            if (selectedLead == null) emptyList() else audioSourcesOf(all.filter { sameSound(it, selectedLead) }, streams.filter { sameSound(it, selectedLead) }, duration, soundConflicts),
            photosOf(r),
            videoItemsOf(r),
            artistOf(r),
            str(r, "album")?.trim()?.ifEmpty { null },
            trackNumberOf(r),
            lyricsCaptionsOf(r),
            str(r, "track")?.trim()?.ifEmpty { null },
            lyricsPrivateOf(r) || lyricsUnnamedOf(r),
            leadArtistOf(r),
            dateOf(str(r, "upload_date")),
            str(r, "description")?.trim()?.ifEmpty { null },
            chaptersOf(r),
        )
    }

    /** yt-dlp's `availability` values that say a video is not open to everyone. */
    private val NOT_PUBLIC = setOf("private", "unlisted", "needs_auth", "subscriber_only", "premium_only")

    /**
     * True when the answer came from a read with your account ([VideoSites.READ_WITH_ACCOUNT]) or yt-dlp says the video
     * is not open to everyone (`private`, `unlisted`, `needs_auth`, `subscriber_only`, `premium_only`). Only a
     * positive sign counts: most sites, music sites included, give no `availability` for a public page, and treating
     * that as private would keep LRCLIB from every JioSaavn, SoundCloud or Bandcamp song. As `lyricsPrivateOf` in
     * utils/videoSites.ts.
     */
    internal fun lyricsPrivateOf(r: JSONObject): Boolean {
        if (r.optBoolean(VideoSites.READ_WITH_ACCOUNT, false)) return true
        if (isSoundCloudSecret(str(r, "webpage_url")) || isSoundCloudSecret(str(r, "original_url"))) return true
        val availability = str(r, "availability")?.trim()?.lowercase() ?: return false
        return availability in NOT_PUBLIC
    }

    private val LINK_PARTS = Regex("""^https?://(?:[^/?#@]*@)?([^/?#:]+)(?::\d+)?([^?#]*)(?:\?([^#]*))?""", RegexOption.IGNORE_CASE)

    /**
     * A SoundCloud secret link: a track or set shared privately, whose address carries its key as a path segment starting
     * "s-" after the track (`soundcloud.com/user/track/s-AbC`) or as `?secret_token=`. yt-dlp gives such a page no
     * `availability`, so the address is the only sign it is not public. As `isSoundCloudSecret` in utils/videoSites.ts.
     */
    internal fun isSoundCloudSecret(url: String?): Boolean {
        val m = url?.let { LINK_PARTS.find(it.trim()) } ?: return false
        val host = m.groupValues[1].lowercase().trimEnd('.')
        if (host != "soundcloud.com" && !host.endsWith(".soundcloud.com")) return false
        if (m.groupValues[2].split('/').filter { it.isNotEmpty() }.drop(2).any { it.startsWith("s-") }) return true
        return m.groupValues[3].split('&').any { it.substringBefore('=').equals("secret_token", ignoreCase = true) }
    }

    /** Sites whose clips file their sound under whoever posted it (yt-dlp's `extractor_key` starts with one of these). */
    private val POSTER_SOUND_SITES = listOf("tiktok", "instagram", "facebook")

    /**
     * True when the read's song name or artist is not a real song's: a short-video site's placeholder for a clip's own
     * sound ([Lyrics.isPlaceholder], "original sound - name"), or, on TikTok, Instagram or Facebook ([POSTER_SOUND_SITES]),
     * an artist that is just the uploader's name or handle (`uploader`, `uploader_id`, `channel`): those sites file a
     * clip's own sound under whoever posted it. Elsewhere an artist named like the uploader is usually the artist's own
     * channel or page, so those still ask LRCLIB. Logs a line when the uploader rule is what skips it (no names). As
     * `lyricsUnnamedOf` in utils/videoSites.ts.
     */
    internal fun lyricsUnnamedOf(r: JSONObject): Boolean {
        val artist = artistOf(r)
        if (Lyrics.isPlaceholder(str(r, "track")) || Lyrics.isPlaceholder(artist)) return true
        if (artist == null) return false
        val site = (str(r, "extractor_key") ?: "").lowercase()
        if (POSTER_SOUND_SITES.none { site.startsWith(it) }) return false
        fun norm(s: String?) = s?.trim()?.removePrefix("@")?.replace(Regex("""\s+"""), "")?.lowercase()?.ifEmpty { null }
        val who = norm(artist)
        val unnamed = listOf("uploader", "uploader_id", "channel").any { norm(str(r, it)) == who }
        if (unnamed) android.util.Log.i("VideoSiteInfo", "lyrics: LRCLIB skipped, the artist is the poster on $site")
        return unnamed
    }

    /**
     * The site's own subtitle track in the video's own language (yt-dlp's `language`): the words as they are sung, so
     * worth trying as lyrics. Never an automatic track, and never one in another language, which would be a
     * translation. As `lyricsCaptionsOf` in utils/videoSites.ts.
     */
    internal fun lyricsCaptionsOf(r: JSONObject): String? {
        val lang = str(r, "language")?.trim()?.lowercase()?.ifEmpty { null } ?: return null
        val subs = r.optJSONObject("subtitles") ?: return null
        val keys = subs.keys().asSequence().toList()
        return keys.firstOrNull { it.lowercase() == lang } ?: keys.firstOrNull { it.lowercase().substringBefore('-') == lang.substringBefore('-') }
    }


    /** yt-dlp's `upload_date` (`20240501`) as `2024-05-01`, or null when it isn't eight digits. */
    internal fun dateOf(raw: String?): String? {
        val d = raw?.trim() ?: return null
        if (!Regex("\\d{8}").matches(d)) return null
        return "${d.substring(0, 4)}-${d.substring(4, 6)}-${d.substring(6, 8)}"
    }

    /** yt-dlp's `chapters` (`start_time` in seconds and `title`), in order of start, without untitled ones. */
    internal fun chaptersOf(r: JSONObject): List<Chapter> {
        val list = r.optJSONArray("chapters") ?: return emptyList()
        val out = ArrayList<Chapter>()
        for (i in 0 until list.length()) {
            val c = list.optJSONObject(i) ?: continue
            val start = c.optDouble("start_time", -1.0)
            val title = if (c.isNull("title")) "" else c.optString("title", "").trim()
            if (start.isNaN() || start.isInfinite() || start < 0 || title.isEmpty()) continue
            out += Chapter((start * 1000).toLong(), title)
        }
        return out.sortedBy { it.startMs }
    }

    /**
     * What a saved video carries inside it (see `videoTags` in handbook/engine-boundary.md): the title, the uploader, the
     * date, the description, the chapters and the thumbnail's link. Empty values are left out.
     */
    fun videoTagOptions(info: Info): Map<String, Any?> = buildMap {
        if (info.title.isNotBlank()) put("title", info.title)
        info.uploader?.let { put("artist", it) }
        info.uploadDate?.let { put("date", it) }
        info.description?.let { put("description", it) }
        if (info.chapters.isNotEmpty()) put("chapters", info.chapters.map { mapOf("startMs" to it.startMs, "title" to it.title) })
        info.thumbnail?.takeIf { it.startsWith("https://", ignoreCase = true) }?.let { put("thumbnail", it) }
    }

    /** yt-dlp's `track_number` when it is a whole number in 1..65535, as `trackNumber` in utils/videoSites.ts; a string or a fraction is none. */
    internal fun trackNumberOf(r: JSONObject): Int? {
        val n = r.opt("track_number") as? Number ?: return null
        val d = n.toDouble()
        return if (d == Math.floor(d) && d >= 1 && d <= 65535) d.toInt() else null
    }

    /**
     * The lead performer: the first name in yt-dlp's `artists` list, else its `artist` text up to "feat." ([Lyrics.leadOf];
     * commas stay, as in "Tyler, The Creator"). Null when it names no artist. As `leadArtistOf` in utils/videoSites.ts.
     */
    internal fun leadArtistOf(r: JSONObject): String? {
        val list = r.optJSONArray("artists")
        if (list != null) {
            val first = (0 until list.length()).firstNotNullOfOrNull { i -> (list.opt(i) as? String)?.trim()?.takeIf { it.isNotEmpty() } }
            if (first != null) return first
        }
        return str(r, "artist")?.trim()?.ifEmpty { null }?.let { Lyrics.leadOf(it) }?.ifEmpty { null }
    }

    /** yt-dlp's `artists` (a list) joined with ", ", else its older `artist` text. As `artistOf` in utils/videoSites.ts. */
    internal fun artistOf(r: JSONObject): String? {
        val list = r.optJSONArray("artists")
        if (list != null) {
            // Only text entries, as in the TypeScript: a number in the list is not a name.
            val names = (0 until list.length()).mapNotNull { i -> (list.opt(i) as? String)?.trim()?.takeIf { it.isNotEmpty() } }
            if (names.isNotEmpty()) return names.distinct().joinToString(", ")
        }
        return str(r, "artist")?.trim()?.ifEmpty { null }
    }

    /**
     * The row for a quality setting: `2160p`, `1440p`, `1080p`, `720p`, `480p` or `360p` is the tallest at or under it
     * (else the smallest), `best` (older jobs) the same as 1080p, `audio` Audio only. Null when the read has no row Maglev can save, or for `ask`.
     */
    fun pick(info: Info, quality: String): Option? {
        if (info.options.isEmpty()) return null
        if (quality == "audio") return info.options.firstOrNull { it.audioOnly }
        // A height the phone can't play is never picked for a setting while another one plays.
        val pictures = info.options.filter { !it.audioOnly }
        val videos = pictures.filter { !it.wontPlay }.ifEmpty { pictures }
        if (videos.isEmpty()) return null
        val want = (if (quality == "best") BEST_HEIGHT else quality.removeSuffix("p").toIntOrNull()) ?: return null
        val tall = videos.filter { it.height != null }
        return tall.filter { it.height!! <= want }.maxByOrNull { it.height!! }
            ?: tall.minByOrNull { it.height!! }
            ?: videos.first()
    }

    /** A title made safe as a file name (as `cleanTitle` in utils/videoSites.ts). */
    fun cleanTitle(title: String): String = title
        .replace(Regex("https?://\\S+", RegexOption.IGNORE_CASE), " ")
        .replace(Regex("[\\u0000-\\u001f\\u007f\\\\/:*?\"<>|]"), "_")
        .replace(Regex("[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u2069\\uFEFF]"), "")
        .replace(Regex("[ _]{2,}")) { if (it.value.contains(' ')) " " else "_" }
        .replace(Regex("^[\\s._]+|[\\s._]+$"), "")

    /**
     * [name] ending in `.ext` (any case), once. A name that came back from a backup already carries its extension, so adding it
     * again would save "Post.jpg.jpg".
     */
    fun withExt(name: String, ext: String): String = if (name.endsWith(".$ext", ignoreCase = true)) name else "$name.$ext"

    /** The file name, as `suggestedBaseName` builds it, plus the extension. */
    fun fileName(info: Info, o: Option, named: String? = null): String {
        val site = cleanTitle(info.site)
        val fallback = cleanTitle(if (site.isNotEmpty() && info.id.isNotEmpty()) "$site ${info.id}" else site.ifEmpty { info.id })
            .ifEmpty { cleanTitle(text(R.string.maglev_video_fallback_video_name)) }
            .ifEmpty { "Video" } // i18n-ok: Safe basename when the translation has no usable characters
        val title = cleanTitle(named ?: info.title)
        val base = if (title.isNotEmpty() && !title.contains('/') && !title.contains('\\')) title else fallback
        return (if (o.height != null) "$base ${o.height}p" else base) + "." + o.ext
    }

    /** The headers the engine understands, from a part's own (as `engineHeaders`). */
    internal fun engineHeaders(p: Part): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        for ((k, v) in p.headers) {
            when (k.lowercase()) {
                "cookie" -> out["Cookie"] = v
                "referer" -> out["Referer"] = v
                "user-agent" -> out["User-Agent"] = v
                "origin" -> out["Origin"] = v
            }
        }
        return out
    }

    /**
     * The Stats tag of a video-site add: where it came from (`video`), the quality saved ([format]: `1080p`, `mp3`, `m4a`,
     * `opus` or `original`), the video's length and, for a playlist run, the run's id ([batch]). The engine drops anything
     * out of range, so no checks are needed here.
     */
    fun statsTag(format: String?, durationSec: Double?, batch: String?, noSite: Boolean = false, account: Boolean = false): Map<String, Any?> {
        val tag = LinkedHashMap<String, Any?>()
        tag["via"] = "video"
        // Private browsing handed this over: Stats must keep no host for it, as for a single video saved from the same screen.
        if (noSite) tag["noSite"] = true
        // Goes with it when you let your account read it, so a later fresh link may use it too.
        if (noSite && account) tag["account"] = true
        if (!format.isNullOrEmpty()) tag["format"] = format
        if (durationSec != null && durationSec >= 1.0) tag["durationSec"] = Math.round(durationSec)
        if (!batch.isNullOrEmpty()) tag["batch"] = batch
        return tag
    }

    /**
     * `addDownload` options for a row, the same ones the add screen sends. [batch] is a playlist run's id. [format] names
     * the saved quality for the Stats tag when the row alone doesn't say (an audio plan's conversion); left out, it comes
     * from the row: its height, or `m4a` for a sound taken out of a video, or `original`. [named] is the title a screen gave this one video of a post (its file name uses it).
     */
    fun addOptions(info: Info, o: Option, pageUrl: String, folder: String?, batch: String? = null, format: String? = null, named: String? = null, noSite: Boolean = false, account: Boolean = false): Map<String, Any?> {
        val opts = LinkedHashMap<String, Any?>()
        val rowFormat = when {
            o.audioOnly || o.extractAudio -> if (o.extractAudio) "m4a" else "original"
            o.height != null -> "${o.height}p"
            else -> null
        }
        opts["stats"] = statsTag(format ?: rowFormat, info.durationSec, batch, noSite, account)
        opts["headers"] = engineHeaders(o.video)
        opts["pageUrl"] = pageUrl
        // Every caller adds from a read, so the download can be read again for a fresh link on any site.
        opts["fromRead"] = true
        // Marks a sound save, so a duplicate check later tells sound from video by this and not by the file's extension.
        if (o.audioOnly || o.extractAudio) opts["sound"] = true
        opts["name"] = fileName(info, o, named)
        // Which video and quality this is, so Maglev's own earlier files of it are recognised after the list forgot them.
        // The media links are signed anew on every read and can't tell.
        if (info.id.isNotEmpty() && info.site.isNotEmpty()) {
            val video = LinkedHashMap<String, Any?>()
            video["origin"] = "${info.site}:${info.id}"
            video["key"] = listOf(o.height?.toString() ?: "", if (o.audioOnly || o.extractAudio) "sound" else "video", o.ext, if (o.audio != null) "parts" else "one").joinToString("|")
            info.durationSec?.let { video["durationSec"] = it }
            o.height?.let { video["height"] = it }
            // A playlist or batch skips what is already there; a single add asks.
            if (batch != null) video["skipExisting"] = true
            opts["video"] = video
        }
        if (folder != null) opts["folder"] = folder
        val a = o.audio
        (a ?: o.video).language?.let { opts["audioLanguage"] = it }
        if (a != null) {
            fun side(p: Part): Map<String, Any?> = if (p.size != null) mapOf("url" to p.url, "size" to p.size) else mapOf("url" to p.url)
            opts["parts"] = mapOf("video" to side(o.video), "audio" to side(a))
        } else if (o.extractAudio) {
            opts["extractAudio"] = true
        }
        // A video Maglev joins (two parts) or rewraps (a stream) carries its title, channel, date, description, chapters
        // and picture inside the file when the setting says so (Kotlin checks it when the download is added). One file
        // saved as the site sent it is never rewritten, so it gets none, as on Download options.
        if (!o.audioOnly && !o.extractAudio && (o.audio != null || o.stream != null)) videoTagOptions(info).takeIf { it.isNotEmpty() }?.let { opts["videoTags"] = it }
        return opts
    }

    /** "1080p · 240 MB" (exact), "1080p · ~240 MB" (estimate), "1080p · —" when the size is unknown, "Audio only · downloads ~4.8 MB" when taken out of a video: the Quick card's quality line. */
    fun line(o: Option): String {
        val prefix = when {
            o.audioOnly -> text(R.string.maglev_video_option_audio)
            o.height != null -> "${o.height}p"
            else -> text(R.string.maglev_video_option_video)
        }
        return when {
            o.estBytes == null -> text(R.string.maglev_video_option_size_unknown, prefix)
            // Taken out of a video: the number is what is downloaded, the m4a that comes out is smaller.
            o.extractAudio -> text(R.string.maglev_video_option_download_size, prefix, sizeLabel(o.estBytes, false))
            else -> text(R.string.maglev_video_option_size, prefix, sizeLabel(o.estBytes, o.sizeExact))
        }
    }

    /** As `sizeLabel` in constants/format.ts: "82 MB" for an exact size, "~82 MB" for an estimate. */
    fun sizeLabel(n: Long, exact: Boolean): String {
        val formatted = bytes(n)
        return if (exact) formatted else text(R.string.maglev_video_size_estimate, formatted)
    }

    private val SIZE_UNITS = intArrayOf(
        R.string.maglev_video_size_b, R.string.maglev_video_size_kb, R.string.maglev_video_size_mb,
        R.string.maglev_video_size_gb, R.string.maglev_video_size_tb,
    )

    /** As `formatBytes` in constants/format.ts. */
    fun bytes(n: Long): String {
        if (n < 1) return text(R.string.maglev_video_size_b, "0")
        var i = (ln(n.toDouble()) / ln(1024.0)).toInt().coerceIn(0, SIZE_UNITS.size - 1)
        var v = n / 1024.0.pow(i)
        if (v >= 1023.5 && i < SIZE_UNITS.size - 1) { i += 1; v /= 1024 }
        val format = if (i == 0 || v >= 99.95) "%.0f" else "%.1f"
        return text(SIZE_UNITS[i], String.format(textLocale(), format, v))
    }

    /** Names for the codes sites use, as `LANGUAGE_NAMES` in utils/videoSites.ts (the app has no Intl.DisplayNames). */
    private val LANGUAGE_NAMES = mapOf(
        "ar" to R.string.maglev_video_language_ar, "bn" to R.string.maglev_video_language_bn,
        "cs" to R.string.maglev_video_language_cs, "da" to R.string.maglev_video_language_da,
        "de" to R.string.maglev_video_language_de, "el" to R.string.maglev_video_language_el,
        "en" to R.string.maglev_video_language_en, "es" to R.string.maglev_video_language_es,
        "fa" to R.string.maglev_video_language_fa, "fi" to R.string.maglev_video_language_fi,
        "fil" to R.string.maglev_video_language_fil, "fr" to R.string.maglev_video_language_fr,
        "he" to R.string.maglev_video_language_he, "hi" to R.string.maglev_video_language_hi,
        "hu" to R.string.maglev_video_language_hu, "id" to R.string.maglev_video_language_id,
        "it" to R.string.maglev_video_language_it, "ja" to R.string.maglev_video_language_ja,
        "kn" to R.string.maglev_video_language_kn, "ko" to R.string.maglev_video_language_ko,
        "ml" to R.string.maglev_video_language_ml, "mr" to R.string.maglev_video_language_mr,
        "ms" to R.string.maglev_video_language_ms, "nl" to R.string.maglev_video_language_nl,
        "no" to R.string.maglev_video_language_no, "pa" to R.string.maglev_video_language_pa,
        "pl" to R.string.maglev_video_language_pl, "pt" to R.string.maglev_video_language_pt,
        "ro" to R.string.maglev_video_language_ro, "ru" to R.string.maglev_video_language_ru,
        "sv" to R.string.maglev_video_language_sv, "ta" to R.string.maglev_video_language_ta,
        "te" to R.string.maglev_video_language_te, "th" to R.string.maglev_video_language_th,
        "tr" to R.string.maglev_video_language_tr, "uk" to R.string.maglev_video_language_uk,
        "ur" to R.string.maglev_video_language_ur, "vi" to R.string.maglev_video_language_vi,
        "zh" to R.string.maglev_video_language_zh,
    )

    /** As `languageName` in utils/videoSites.ts: "es-419" is "Spanish (Latin America)", an unknown code stays as it is, nothing is "". */
    fun languageName(code: String?): String {
        val c = (code ?: "").trim()
        if (c.isEmpty()) return ""
        val parts = c.lowercase().replace('_', '-').split('-')
        val rest = parts.drop(1)
        val regional = when {
            parts[0] == "zh" && (rest.contains("hant") || rest.any { it == "tw" || it == "hk" || it == "mo" }) -> R.string.maglev_video_language_zh_hant
            parts[0] == "zh" && (rest.contains("hans") || rest.any { it == "cn" || it == "sg" }) -> R.string.maglev_video_language_zh_hans
            parts[0] == "pt" && rest.contains("br") -> R.string.maglev_video_language_pt_br
            parts[0] == "pt" && rest.contains("pt") -> R.string.maglev_video_language_pt_pt
            parts[0] == "es" && rest.contains("419") -> R.string.maglev_video_language_es_419
            parts[0] == "es" && rest.contains("es") -> R.string.maglev_video_language_es_es
            else -> null
        }
        return (regional ?: LANGUAGE_NAMES[c.lowercase().split('-')[0]])?.let { text(it) } ?: c
    }
}
