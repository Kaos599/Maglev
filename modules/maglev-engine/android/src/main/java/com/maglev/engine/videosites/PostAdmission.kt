package com.maglev.engine.videosites

/** The first item's formats apply only to that item. All reads each position separately. */
internal fun queuePost(info: VideoSiteInfo.Info, quality: String): Boolean =
    if (info.mixed) quality != "audio" else info.photos.isNotEmpty() && info.options.none { !it.audioOnly }

/** A post can be reordered. The digest and post must agree, regardless of queue or position. */
internal class PostVideoAdmission(url: String, entryId: String) {
    private val post = VideoWork.PageLink(VideoHosts.postLink(url))
    private val digest = videoDigest(entryId)

    private fun matches(row: Map<String, Any?>): Boolean {
        val page = row["page_url"] as? String ?: return false
        return digest != null && digest == videoDigest(row["origin"] as? String) &&
            !VideoJobs.isSound(row) && post.matches(VideoHosts.postLink(page))
    }

    fun hasCopy(downloads: List<Map<String, Any?>>): Boolean =
        downloads.any { it["state"] != "error" && it["state"] != "gone" && matches(it) }

    /** A file URL collision must not trigger a retry of the previous occupant's failed download. */
    fun checkedAdd(result: Map<String, Any?>, downloads: List<Map<String, Any?>>): Map<String, Any?> {
        if (result["code"] != "DUPLICATE") return result
        val id = result["id"] as? String
        if (id != null && downloads.any { it["id"] == id && it["state"] != "gone" && matches(it) }) return result
        return mapOf("ok" to false, "code" to VideoSites.VIDEO_UNAVAILABLE)
    }

    private companion object {
        val videoMark = Regex("""video-\d+@([a-f0-9]{64})""")
        fun videoDigest(mark: String?): String? =
            mark?.let { videoMark.matchEntire(it.substringAfterLast(':'))?.groupValues?.get(1) }
    }
}
