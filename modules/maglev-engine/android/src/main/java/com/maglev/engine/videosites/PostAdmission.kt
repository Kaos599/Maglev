package com.maglev.engine.videosites

import org.json.JSONObject

/** The first item's formats apply only to that item. All reads each position separately. */
internal fun queuePost(info: VideoSiteInfo.Info, quality: String, videoOnly: Boolean = false, audioOnly: Boolean = false): Boolean {
    if (videoOnly || audioOnly) return false
    return if (info.mixed) quality != "audio" else info.photos.isNotEmpty() && info.options.none { !it.audioOnly }
}

/** A post can be reordered. The media kind, digest and post must agree, regardless of queue or position. */
internal class PostMediaAdmission(url: String, val entryId: String) {
    private val post = VideoWork.PageLink(VideoHosts.postLink(url))
    private val media = mediaKey(entryId)

    private fun matches(row: Map<String, Any?>): Boolean {
        val page = row["page_url"] as? String ?: return false
        return media != null && media == mediaKey(row["origin"] as? String) &&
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

    /** Resolve the engine collision under the queue lock before saving the entry. */
    fun settlePhotoCollision(
        entry: JSONObject, result: Map<String, Any?>, downloads: List<Map<String, Any?>>,
        paused: Boolean, retry: (String) -> Map<String, Any?>,
    ) {
        val checked = checkedAdd(result, downloads)
        val id = checked["id"] as? String
        if (checked["code"] != "DUPLICATE" || id == null) {
            entry.put("result", "failed").put("code", VideoSites.VIDEO_UNAVAILABLE)
            return
        }
        entry.put("preexisting", true)
        if (downloads.none { it["id"] == id && it["state"] == "error" }) {
            entry.put("result", "duplicate")
            return
        }
        // A paused queue keeps the same Start all contract as a failed video.
        // Resolve immediate retries before persisting any duplicate receipt.
        if (paused) {
            entry.put("retake", true)
        } else {
            val answer = retry(id)
            if (answer["ok"] != true) {
                entry.put("result", "failed").put("code", answer["code"] as? String ?: "SITE_FAILED")
                return
            }
        }
        entry.put("result", "added").put("downloadId", id)
    }

    companion object {
        /** The read's primary formats must belong to a uniquely identified item in this post. */
        fun fromVideoRead(url: String, info: VideoSiteInfo.Info): PostMediaAdmission? {
            if (!info.mixed || info.id.isBlank()) return null
            val item = info.videoItems.singleOrNull { it.mediaId == info.id } ?: return null
            val requestedPosition = VideoHosts.photoPosition(url)
            if (requestedPosition != null && requestedPosition != item.position) return null
            return PostMediaAdmission(url, VideoSiteInfo.postId(item.position, photo = false, identity = info.id))
        }

        private val mark = Regex("""(photo|video)-\d+@([a-f0-9]{64})""")

        // Direct saves have just the entry id. Queued saves prefix it with the queue id.
        private fun mediaKey(origin: String?): Pair<String, String>? {
            val match = mark.matchEntire(origin?.substringAfterLast(':') ?: return null) ?: return null
            return match.groupValues[1] to match.groupValues[2]
        }
    }
}
