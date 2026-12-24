package com.maglev.engine.share

import com.maglev.engine.videosites.VideoSiteInfo

/** Bound Android view creation independently of the number of selected items. */
internal const val POST_PAGE_SIZE = 8
internal fun postPage(start: Int, total: Int): IntRange = start until minOf(start + POST_PAGE_SIZE, total)

/** The chooser only displays preview. Identity binds the original to its queue entry. */
data class PostTile(val position: Int, val photo: Boolean, val preview: String?, val identity: String? = null) {
    val selectable: Boolean get() = photo || !identity.isNullOrBlank()
}

/** URL fragments do not make a smaller image. */
fun photoPreview(original: String, preview: String?): String? = preview?.takeUnless { it.substringBefore('#') == original.substringBefore('#') }

/** One selection per read, shared between Photo and All. A single photo alone has no chooser. */
class PostSelection {
    private val off = mutableSetOf<Int>()

    fun set(tiles: List<PostTile>, checked: Boolean) {
        for (tile in tiles) {
            if (!tile.selectable) continue
            if (checked) off.remove(tile.position) else off.add(tile.position)
        }
    }

    fun checked(tile: PostTile): Boolean = tile.selectable && tile.position !in off

    fun picked(tiles: List<PostTile>): List<PostTile> =
        if (tiles.singleOrNull()?.photo == true) tiles.toList() else tiles.filter(::checked)
}

/** Only a background share lacks a chooser that explains disabled videos. */
fun backgroundPostSpec(
    spec: Map<String, Any?>, videos: List<VideoSiteInfo.PostVideo>, queued: Boolean,
): Map<String, Any?> {
    val omitted = videos.count { it.mediaId.isNullOrBlank() }
    return buildMap {
        putAll(spec)
        if (omitted > 0) put("omittedVideos", omitted)
        if (queued) put("paused", true)
    }
}

/** The original item count determines the page address and name, even when only one was picked. */
fun postEntries(
    picked: List<PostTile>, count: Int, base: String, withVideos: Boolean, page: (Int, Int) -> String,
): List<Map<String, String>> = picked.filter { it.selectable }.map { tile ->
    val (position, isPhoto) = tile
    val e = mapOf(
        "id" to VideoSiteInfo.postId(position, isPhoto, tile.identity),
        "title" to if (count > 1) "$base $position" else base,
        "url" to page(position, count),
    )
    if (withVideos) e + ("kind" to (if (isPhoto) "photo" else "video")) else e
}
