package com.maglev.engine.share

import com.maglev.engine.videosites.VideoSiteInfo
import com.maglev.engine.videosites.VideoSites

/** A longer post opens on the album: swiping through every picture one at a time takes too long. */
internal const val MOST_ONE_BY_ONE = 10

/**
 * The view the chooser shows and the picture it is at. Kept beside the selection, not in the views, so the other view and a
 * redrawn card find both. The place is the item's position in the post, so it also holds between Photo and All.
 */
class PostPlace {
    private var chosen: Boolean? = null
    private var position = 0

    fun album(total: Int): Boolean = chosen ?: (total > MOST_ONE_BY_ONE)

    fun switchView(total: Int) { chosen = !album(total) }

    fun at(tile: PostTile) { position = tile.position }

    fun index(tiles: List<PostTile>): Int {
        val i = tiles.indexOfFirst { it.position >= position }
        return if (i < 0) tiles.lastIndex else i
    }
}

/** The album scrolls past its place without choosing a picture: the place holds while it is on screen, then follows the first one shown. */
internal fun placeInAlbum(at: Int, first: Int, last: Int): Int = if (at in first..last) at else first

/** "Photo 2 of 3", "Video 1 of 1": photos and videos count apart, in the order of the post. */
internal fun tileNames(tiles: List<PostTile>): List<String> {
    val photos = tiles.count { it.photo }
    var photo = 0
    var video = 0
    return tiles.map {
        if (it.photo) QuickShareText.tileName(true, ++photo, photos) else QuickShareText.tileName(false, ++video, tiles.size - photos)
    }
}

/**
 * The chooser displays [preview] in the album's squares and the small row, and [whole], a larger size and uncut where the site has one, in
 * the carousel and on the whole screen. [identity] binds the original to its queue entry.
 */
data class PostTile(val position: Int, val photo: Boolean, val preview: String?, val identity: String? = null, val whole: String? = preview) {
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

/**
 * [spec] for a post saved while private browsing is open, as a list of links is then: Stats gets no site, and each item is
 * read without your account. [account]: the post was read with it because you asked, so its items may be too.
 */
fun privatePostSpec(spec: Map<String, Any?>, account: Boolean): Map<String, Any?> =
    spec + ("noSite" to true) + (if (account) emptyMap() else mapOf("signIn" to VideoSites.SIGN_IN_OFF))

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
