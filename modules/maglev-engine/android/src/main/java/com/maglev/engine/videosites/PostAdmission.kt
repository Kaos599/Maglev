package com.maglev.engine.videosites

import com.maglev.engine.share.QuickShareAdd
import org.json.JSONObject

private const val POST_VIDEO_ID = "postVideoId"
private const val POST_VIDEO_POSITION = "postVideoPosition"
private const val CAPTURE_POST_VIDEO = "capturePostVideo"
private const val SINGLE_VIDEO_ANSWER = "singleVideoAnswer"

private fun primaryVideoId(answer: JSONObject): String? =
    (answer.opt("id") as? String)?.takeIf { it.isNotBlank() }

private fun hasMixedVideo(answer: JSONObject): Boolean = answer.has("video_items") ||
    ((answer.optJSONArray("images")?.length() ?: 0) > 0 && (answer.optJSONArray("formats")?.length() ?: 0) > 0)

/** A missing answer means the user chose Video before seeing a clip. An unproven shown clip may never be replaced. */
internal fun capturePostVideo(job: JSONObject, answer: String?) {
    if (!job.optBoolean("videoOnly")) return
    if (answer == null) {
        job.put(CAPTURE_POST_VIDEO, true)
        return
    }
    job.remove(CAPTURE_POST_VIDEO)
    val raw = runCatching { JSONObject(answer) }.getOrNull()
    if (raw == null) {
        job.put(POST_VIDEO_ID, "")
    } else if (hasMixedVideo(raw)) {
        val id = primaryVideoId(raw)
        val item = VideoSiteInfo.videoItemsOf(raw).singleOrNull { id != null && it.mediaId == id }
        val requested = VideoHosts.photoPosition(job.optString("url"))
        job.put(POST_VIDEO_ID, id?.takeIf { item != null && (requested == null || requested == item.position) } ?: "")
    } else if ((raw.optJSONArray("formats")?.length() ?: 0) > 0) {
        job.put(SINGLE_VIDEO_ANSWER, true)
    }
}

/** Keep legacy evidence before a transition can discard it or replace it with a rosterless read. Returns true if migrated. */
internal fun preservePostVideo(job: JSONObject): Boolean {
    if (!job.optBoolean("videoOnly") || job.has(POST_VIDEO_ID) ||
        job.optBoolean(CAPTURE_POST_VIDEO) || job.optBoolean(SINGLE_VIDEO_ANSWER)
    ) return false
    job.optString("answer").ifBlank { null }?.let { capturePostVideo(job, it) }
    if (job.has(POST_VIDEO_ID) || job.optBoolean(SINGLE_VIDEO_ANSWER)) return true
    val url = job.optString("url")
    if (!VideoHosts.isInstagram(url) && !VideoHosts.isPinterest(url) && !PhotoReader.mixes(url)) return false
    job.put(POST_VIDEO_ID, "")
    return true
}

internal fun postVideoId(job: JSONObject): String? = job.opt(POST_VIDEO_ID) as? String

internal fun savePostVideoChoice(read: JSONObject, job: JSONObject) {
    for (key in listOf(POST_VIDEO_ID, POST_VIDEO_POSITION, CAPTURE_POST_VIDEO, SINGLE_VIDEO_ANSWER)) job.put(key, read.opt(key))
}

/** Find the current slot, then verify the actual answer of an indexed read before keeping its formats. */
internal fun resolvePostVideo(
    job: JSONObject, first: JSONObject, readPosition: (Int) -> JSONObject,
): JSONObject? {
    if (!job.optBoolean("videoOnly")) return first
    if (job.optBoolean(CAPTURE_POST_VIDEO)) capturePostVideo(job, first.toString())
    val id = postVideoId(job) ?: return first.takeUnless(::hasMixedVideo)
    if (id.isBlank()) return null
    val slot = VideoSiteInfo.videoItemsOf(first).singleOrNull { it.mediaId == id }?.position ?: return null
    val answer = if (primaryVideoId(first) == id) first else readPosition(slot)
    if (primaryVideoId(answer) != id) return null
    if (answer.has("video_items") && VideoSiteInfo.videoItemsOf(answer).singleOrNull { it.mediaId == id }?.position != slot) return null
    job.put(POST_VIDEO_POSITION, slot)
    return answer
}

/** The saved answer can be used after process death only if its primary clip still matches the durable choice. */
internal fun postVideoAdmission(job: JSONObject, info: VideoSiteInfo.Info): PostMediaAdmission? {
    val url = job.optString("url")
    if (!job.optBoolean("videoOnly")) return PostMediaAdmission.fromVideoRead(url, info)
    val id = postVideoId(job)?.takeIf { it.isNotBlank() && it == info.id } ?: return null
    val slot = if (info.videoItems.isNotEmpty()) info.videoItems.singleOrNull { it.mediaId == id }?.position
    else job.optInt(POST_VIDEO_POSITION).takeIf { it > 0 }
    return slot?.let { PostMediaAdmission(url, VideoSiteInfo.postId(it, photo = false, identity = id), it) }
}

/** The first item's formats apply only to that item. All reads each position separately. */
internal fun queuePost(info: VideoSiteInfo.Info, quality: String, videoOnly: Boolean = false, audioOnly: Boolean = false): Boolean {
    if (videoOnly || audioOnly) return false
    return if (info.mixed) quality != "audio" else info.photos.isNotEmpty() && info.options.none { !it.audioOnly }
}

/** A post can be reordered. The media kind, digest and post must agree, regardless of queue or position. */
internal class PostMediaAdmission(url: String, val entryId: String, val position: Int? = null) {
    private val post = VideoWork.PageLink(VideoHosts.postLink(url))
    private val media = mediaKey(entryId)

    private fun matches(row: Map<String, Any?>): Boolean =
        media != null && media == mediaKey(row["origin"] as? String) && onThisPost(row)

    private fun onThisPost(row: Map<String, Any?>): Boolean {
        val page = row["page_url"] as? String ?: return false
        return !VideoJobs.isSound(row) && post.matches(VideoHosts.postLink(page))
    }

    /**
     * Older versions saved post items without a mark. The engine refused [link] because this download already has it, so on
     * the same post it is the same file. A mark that names another item still wins over the link.
     */
    private fun isUnmarkedFile(row: Map<String, Any?>, link: String?): Boolean {
        val shown = QuickShareAdd.displayUrl(link ?: return false)
        return shown.isNotEmpty() && row["url_display"] == shown && mediaKey(row["origin"] as? String) == null && onThisPost(row)
    }

    fun hasCopy(downloads: List<Map<String, Any?>>): Boolean =
        downloads.any { it["state"] != "error" && it["state"] != "gone" && matches(it) }

    /** A file URL collision must not trigger a retry of the previous occupant's failed download. [link] is the file link just added. */
    fun checkedAdd(result: Map<String, Any?>, downloads: List<Map<String, Any?>>, link: String? = null): Map<String, Any?> {
        if (result["code"] != "DUPLICATE") return result
        val id = result["id"] as? String
        if (id != null && downloads.any { it["id"] == id && it["state"] != "gone" && (matches(it) || isUnmarkedFile(it, link)) }) return result
        return mapOf("ok" to false, "code" to VideoSites.VIDEO_UNAVAILABLE)
    }

    /** Resolve the engine collision under the queue lock before saving the entry. */
    fun settlePhotoCollision(
        entry: JSONObject, result: Map<String, Any?>, downloads: List<Map<String, Any?>>,
        paused: Boolean, link: String? = null, retry: (String) -> Map<String, Any?>,
    ) {
        val checked = checkedAdd(result, downloads, link)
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
