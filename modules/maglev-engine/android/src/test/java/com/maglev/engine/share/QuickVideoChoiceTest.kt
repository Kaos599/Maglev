package com.maglev.engine.share

import com.maglev.engine.share.QuickVideoFlow.Kind
import com.maglev.engine.videosites.PlaylistQueue
import com.maglev.engine.videosites.PostMediaAdmission
import com.maglev.engine.videosites.VideoJobs
import com.maglev.engine.videosites.VideoSiteInfo
import com.maglev.engine.videosites.WorkStore
import com.maglev.engine.videosites.capturePostVideo
import com.maglev.engine.videosites.postVideoAdmission
import com.maglev.engine.videosites.preservePostVideo
import com.maglev.engine.videosites.queuePost
import com.maglev.engine.videosites.resolvePostVideo
import com.maglev.engine.videosites.savePostVideoChoice
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class QuickVideoChoiceTest {
    @get:Rule val disk = TemporaryFolder()

    private val info = VideoSiteInfo.Info(
        title = "Trip", id = "clip", site = "Instagram", thumbnail = null, durationSec = null,
        options = listOf(VideoSiteInfo.Option(
            "720p", 720, false, false, "mp4", null,
            VideoSiteInfo.Part("https://example.test/clip.mp4", emptyMap(), null), null,
        )),
        videoItems = listOf(VideoSiteInfo.PostVideo(1, null, null, "clip")),
        photos = (2..6).map { slot ->
            VideoSiteInfo.Photo("https://example.test/$slot.jpg", null, null, "jpg", slot, null)
        },
    )
    private val tiles = listOf(PostTile(1, false, null, "clip")) +
        info.photos.map { PostTile(it.position, true, it.preview, it.identity) }

    @Test fun completedReadKeepsExplicitVideoWhenTheFirstItemHasNoPicture() {
        val available = listOf(Kind.ALL, Kind.AUDIO, Kind.PHOTO)
        assertEquals(Kind.ALL, QuickVideoFlow.kindAfterRead(null, Kind.VIDEO, available))
        assertEquals(Kind.VIDEO, QuickVideoFlow.kindAfterRead(Kind.VIDEO, Kind.VIDEO, available))
        assertFalse(Kind.VIDEO in available)
    }

    @Test fun completedReadKeepsExplicitAudioWithOrWithoutAnAudioFormat() {
        for (available in listOf(
            listOf(Kind.ALL, Kind.VIDEO, Kind.AUDIO, Kind.PHOTO),
            listOf(Kind.ALL, Kind.VIDEO, Kind.PHOTO),
        )) {
            assertEquals(Kind.AUDIO, QuickVideoFlow.kindAfterRead(Kind.AUDIO, Kind.AUDIO, available))
        }
        val audio = JSONObject().put("quality", "audio").put("audioOnly", true)
        val photoOnly = info.copy(options = emptyList(), videoItems = emptyList())
        assertFalse(queuePost(photoOnly, audio.getString("quality"), audioOnly = audio.getBoolean("audioOnly")))
    }

    @Test fun mediaTappedBeforeTheReadAsksForNoFormat() {
        // Audio and back to Media on a post or unknown page: a photo must stay downloadable.
        val picked = QuickVideoFlow.pickedByTap(Kind.VIDEO, read = false, media = true)
        assertNull(picked)
        assertEquals(Kind.PHOTO, QuickVideoFlow.kindAfterRead(picked, Kind.VIDEO, listOf(Kind.PHOTO)))
        assertEquals(Kind.ALL, QuickVideoFlow.kindAfterRead(picked, Kind.VIDEO, listOf(Kind.ALL, Kind.VIDEO, Kind.PHOTO)))
        // On a video site the half says Video, and after the read it is the video that was there.
        assertEquals(Kind.VIDEO, QuickVideoFlow.pickedByTap(Kind.VIDEO, read = false, media = false))
        assertEquals(Kind.VIDEO, QuickVideoFlow.pickedByTap(Kind.VIDEO, read = true, media = true))
        assertEquals(Kind.AUDIO, QuickVideoFlow.pickedByTap(Kind.AUDIO, read = false, media = true))
        assertNull(QuickVideoFlow.pickedByTap(Kind.PHOTO, read = true, media = true))
    }

    @Test fun replacingTheJobLeavesExactlyOneOwnedReceiptAfterReload() {
        val directory = disk.newFolder()
        val id = "job-trip"
        val page = "https://www.instagram.com/p/choice/"
        val job = JSONObject().put("id", id).put("kind", "job").put("url", page).put("state", "adding")
        val unrelated = JSONObject().put("id", "queue-other").put("kind", "queue").put("pageUrl", page)
        val queue = JSONObject().put("id", id).put("kind", "queue").put("pageUrl", page).put("parentJob", id)
        WorkStore().save(directory, unrelated)
        WorkStore().save(directory, job)
        val before = checkNotNull(WorkStore().load(directory, id))
        assertFalse(PlaylistQueue.isJobReceipt(before, id))
        assertFalse(PlaylistQueue.isJobReceipt(unrelated, id))

        WorkStore().save(directory, queue)
        val restored = WorkStore()
        val receipt = checkNotNull(restored.load(directory, id))
        assertTrue(PlaylistQueue.isJobReceipt(receipt, id))
        assertFalse(PlaylistQueue.isJobReceipt(receipt, "job-other"))
        assertEquals(setOf(id, "queue-other"), restored.all(directory).map { it.getString("id") }.toSet())
        restored.delete(directory, id)
        assertNull(WorkStore().load(directory, id))
        assertEquals("queue-other", WorkStore().all(directory).single().getString("id"))
    }

    @Test fun videoChoiceQueuesNoPhotosFromMixedPost() {
        val job = JSONObject().put("quality", "720p").put("videoOnly", true)
        assertTrue(info.mixed)
        assertEquals(6, tiles.size)
        assertEquals("https://example.test/clip.mp4", VideoSiteInfo.pick(info, "720p")?.video?.url)
        assertFalse("Video must bypass the six-item post queue", queuesPost(job))
    }

    @Test fun pausedVideoJobKeepsItsChoiceAfterReloadAndReread() {
        val job = JSONObject().put("id", "job-trip").put("kind", "job").put("quality", "720p")
            .put("state", "adding").put("answer", "{}").put("queued", true).put("videoOnly", true)
        val directory = disk.newFolder()
        WorkStore().save(directory, job)
        val store = WorkStore()
        val reloaded = checkNotNull(store.load(directory, "job-trip"))
        reloaded.put("state", "waiting").remove("answer")
        store.save(directory, reloaded)
        val waiting = checkNotNull(WorkStore().load(directory, "job-trip"))
        assertTrue(waiting.getBoolean("queued"))
        assertFalse("A reread must still bypass the mixed-post queue", queuesPost(waiting))
    }

    @Test fun audioAndLegacyJobsKeepTheirExistingRouting() {
        assertFalse(queuesPost(JSONObject().put("quality", "audio")))
        assertTrue(queuesPost(JSONObject().put("quality", "720p")))
    }

    private val page = "https://www.instagram.com/p/choice/"

    private fun mixedAnswer(primary: String, vararg videos: Pair<Int, String>): JSONObject =
        JSONObject().put("id", primary).put("video_items", JSONArray(videos.map { (position, id) ->
            JSONObject().put("position", position).put("media_id", id)
        }))

    private fun videoJob() = JSONObject().put("id", "job-trip").put("kind", "job").put("url", page)
        .put("quality", "720p").put("videoOnly", true)

    @Test fun expiredVideoChoiceFollowsTheOriginalClipAfterReloadAndReordering() {
        val job = videoJob()
        capturePostVideo(job, mixedAnswer("clip", 1 to "clip", 3 to "other").toString())
        val dir = disk.newFolder()
        WorkStore().save(dir, job)
        val restored = checkNotNull(WorkStore().load(dir, "job-trip"))
        val result = resolvePostVideo(restored, mixedAnswer("other", 1 to "other", 4 to "clip")) { position ->
            assertEquals(4, position)
            JSONObject().put("id", "clip")
        }
        assertEquals("clip", result?.getString("id"))
        WorkStore().save(dir, restored)
        val recovered = checkNotNull(WorkStore().load(dir, "job-trip"))
        val indexedInfo = info.copy(photos = emptyList(), videoItems = emptyList())
        val admission = checkNotNull(postVideoAdmission(recovered, indexedInfo))
        assertEquals(4, admission.position)
        assertNull(postVideoAdmission(recovered, indexedInfo.copy(id = "other")))
    }

    @Test fun retryCannotReplaceTheChosenClipWhenThePositionChangesDuringTheRead() {
        val job = videoJob()
        capturePostVideo(job, mixedAnswer("clip", 1 to "clip").toString())
        val moved = mixedAnswer("other", 1 to "other", 4 to "clip")
        assertNull(resolvePostVideo(job, moved) { JSONObject().put("id", "other") })
        assertNull(resolvePostVideo(job, mixedAnswer("other", 1 to "other")) { error("missing clip") })
        assertNull(resolvePostVideo(job, mixedAnswer("other", 1 to "other", 4 to "clip", 5 to "clip")) { error("ambiguous clip") })
        assertEquals("clip", resolvePostVideo(job, mixedAnswer("clip", 4 to "clip")) { error("already verified") }?.getString("id"))
    }

    @Test fun onlyANewVideoRequestWithoutAShownClipMayBindOnItsFirstRead() {
        val first = mixedAnswer("clip", 1 to "clip")
        val legacy = videoJob()
        assertNull(resolvePostVideo(legacy, first) { error("legacy job has no original identity") })
        assertNull(postVideoAdmission(legacy, info))
        val pending = videoJob()
        capturePostVideo(pending, null)
        assertEquals("clip", resolvePostVideo(pending, first) { error("already verified") }?.getString("id"))
        assertNull(resolvePostVideo(pending, mixedAnswer("other", 1 to "other")) { error("never rebind") })
        val unproven = videoJob()
        capturePostVideo(unproven, mixedAnswer("clip", 1 to "other").toString())
        assertNull(resolvePostVideo(unproven, first) { error("never replace an unproven choice") })
        val single = JSONObject().put("id", "single")
        assertEquals(single, resolvePostVideo(videoJob(), single) { error("single item") })
        val implicit = videoJob().apply { remove("videoOnly") }
        assertEquals(first, resolvePostVideo(implicit, first) { error("whole-post job") })
    }

    @Test fun successfulClipDoesNotRemoveAFailedJobForAnotherClipInTheSamePost() {
        fun job(key: String, clip: String) = videoJob().put("id", key).put("state", "failed").apply {
            capturePostVideo(this, mixedAnswer(clip, 1 to clip).toString())
        }
        val completed = job("job-completed", "clip")
        val failed = listOf(job("job-same", "clip"), job("job-other", "other"))
        assertEquals(listOf("job-same"), VideoJobs.settledFailedJobs(failed, completed, audio = false))
    }

    @Test fun failedFirstReadDoesNotAllowRetryToChooseAnotherClip() {
        val saved = videoJob()
        capturePostVideo(saved, null)
        val reading = JSONObject(saved.toString())
        assertNull(resolvePostVideo(reading, mixedAnswer("clip", 1 to "other")) { error("unproven clip") })
        savePostVideoChoice(reading, saved)
        assertNull(resolvePostVideo(saved, mixedAnswer("other", 1 to "other")) { error("would replace the choice") })
    }

    @Test fun legacyMixedAnswerSurvivesExpiryBeforeAnotherClipLosesItsRoster() {
        val job = videoJob().put("answer", mixedAnswer("clip", 1 to "clip", 3 to "other").toString())
        preservePostVideo(job)
        job.remove("answer")
        val dir = disk.newFolder()
        WorkStore().save(dir, job)
        val restored = checkNotNull(WorkStore().load(dir, "job-trip"))
        assertNull(resolvePostVideo(restored, JSONObject().put("id", "other")) { error("no roster") })
        assertEquals("clip", resolvePostVideo(restored, mixedAnswer("clip", 4 to "clip")) { error("already verified") }?.getString("id"))
    }

    @Test fun freshLegacyMixedAnswerRecoversTheExactReceiptAfterReload() {
        val job = videoJob().put("answer", mixedAnswer("clip", 1 to "clip", 3 to "other").toString())
            .put("state", "adding").put("readAt", System.currentTimeMillis())
        val directory = disk.newFolder()
        WorkStore().save(directory, job)
        val saved = checkNotNull(WorkStore().load(directory, "job-trip"))
        assertTrue(preservePostVideo(saved))
        WorkStore().save(directory, saved)
        val restored = checkNotNull(WorkStore().load(directory, "job-trip"))
        assertFalse(preservePostVideo(restored))
        val admission = checkNotNull(postVideoAdmission(restored, info))
        assertEquals(1, admission.position)
        val row = mapOf("state" to "finished", "page_url" to page, "sound" to false)
        assertTrue(admission.hasCopy(listOf(row + ("origin" to VideoSiteInfo.postId(1, false, "clip")))))
        assertFalse(admission.hasCopy(listOf(row + ("origin" to VideoSiteInfo.postId(3, false, "other")))))
        assertNull(postVideoAdmission(restored, info.copy(id = "other")))
    }

    @Test fun retryWithoutLegacyEvidenceFailsClosedOnlyForMixedPostReaders() {
        val unavailable = videoJob()
        preservePostVideo(unavailable)
        val single = JSONObject().put("id", "single").put("formats", JSONArray().put(JSONObject()))
        assertNull(resolvePostVideo(unavailable, single) { error("unknown legacy clip") })
        val rosterlessMixed = JSONObject(single.toString()).put("images", JSONArray().put(JSONObject()))
        val incomplete = videoJob().put("answer", rosterlessMixed.toString())
        preservePostVideo(incomplete)
        incomplete.remove("answer")
        assertNull(resolvePostVideo(incomplete, single) { error("legacy mixed answer had no roster") })
        val savedSingle = videoJob().put("answer", single.toString())
        preservePostVideo(savedSingle)
        savedSingle.remove("answer")
        preservePostVideo(savedSingle)
        assertEquals(single, resolvePostVideo(savedSingle, single) { error("ordinary saved answer") })
        val youtube = videoJob().put("url", "https://www.youtube.com/watch?v=single")
        preservePostVideo(youtube)
        assertEquals(single, resolvePostVideo(youtube, single) { error("ordinary legacy retry") })
    }

    @Test fun completedVideoSettlesOnlyFailedVideoForItsPage() {
        val page = "https://www.instagram.com/p/choice/"
        fun job(id: String, quality: String = "720p", url: String = page, videoOnly: Boolean = false): JSONObject =
            JSONObject().put("id", id).put("kind", "job").put("state", "failed")
                .put("url", url).put("quality", quality).apply { if (videoOnly) put("videoOnly", true) }

        val completed = job("completed", videoOnly = true)
        val jobs = listOf(
            job("failed-all"), job("failed-video", videoOnly = true), job("failed-audio", quality = "audio"),
            job("another-page", url = "https://www.instagram.com/p/other/", videoOnly = true),
            job("active-video", videoOnly = true).put("state", "waiting"), completed,
        )
        assertEquals(listOf("failed-video"), VideoJobs.settledFailedJobs(jobs, completed, audio = false))
        assertEquals(listOf("failed-all"), VideoJobs.settledFailedJobs(jobs, job("legacy"), audio = false))
    }

    @Test fun directUndoOwnsOnlyTheNewDownloadInAnAddReply() {
        val created = mapOf("ok" to true, "id" to "video")
        assertEquals("video", VideoJobs.newDownloadId(created))
        assertNull(VideoJobs.newDownloadId(created + ("refreshed" to true)))
        assertNull(VideoJobs.newDownloadId(created + ("ok" to false)))
        assertNull(VideoJobs.newDownloadId(created - "id"))
    }

    @Test fun videoAndAllAgreeOnTheItemAfterItsCdnUrlChanges() {
        val page = "https://www.instagram.com/p/choice/"
        val allEntry = postEntries(listOf(tiles.first()), tiles.size, "Trip", true) { slot, _ -> "$page?img_index=$slot" }.single()
        val clip = allEntry.getValue("id")
        val moved = info.copy(videoItems = listOf(info.videoItems.single().copy(position = 4)))
        val freshRead = moved.copy(options = moved.options.map {
            it.copy(video = it.video.copy(url = "https://example.test/clip.mp4?signature=rotated"))
        })
        val video = checkNotNull(PostMediaAdmission.fromVideoRead(page, freshRead))
        val inAll = PostMediaAdmission(allEntry.getValue("url"), clip)
        fun transfer(link: String, origin: String?) =
            mapOf("page_url" to link, "origin" to origin, "state" to "finished", "sound" to false)

        val fromAll = transfer(allEntry.getValue("url"), "queue-old:$clip")
        assertTrue(video.hasCopy(listOf(fromAll)))
        assertTrue(inAll.hasCopy(listOf(transfer(page, video.entryId))))
        assertFalse(video.hasCopy(listOf(fromAll - "origin")))
        assertFalse(video.hasCopy(listOf(fromAll + ("origin" to VideoSiteInfo.postId(4, false, "other")))))
        assertFalse(video.hasCopy(listOf(fromAll + ("page_url" to "${page}other"))))
        assertFalse(video.hasCopy(listOf(fromAll + ("sound" to true))))
        assertNull(PostMediaAdmission.fromVideoRead(page, freshRead.copy(id = "missing")))
        assertNull(PostMediaAdmission.fromVideoRead("$page?img_index=1", freshRead))
        assertNull(PostMediaAdmission.fromVideoRead(page, freshRead.copy(videoItems = listOf(
            freshRead.videoItems.single(), freshRead.videoItems.single().copy(position = 5),
        ))))
    }

    @Test fun ordinaryVideoSettlesBothWaysToRequestTheSinglePicture() {
        fun failed(id: String, explicit: Boolean) = JSONObject().put("id", id)
            .put("url", "https://www.youtube.com/watch?v=abcd").put("kind", "job").put("state", "failed")
            .put("videoOnly", explicit)
        val implicit = failed("implicit", false)
        val explicit = failed("explicit", true)
        val wholePost = failed("whole-post", false).put("wholePost", true)
        val failures = listOf(implicit, explicit, wholePost)
        assertEquals(listOf("implicit", "explicit"), VideoJobs.settledFailedJobs(
            failures, failed("success", false), audio = false, ordinaryVideo = true,
        ))
        assertEquals(listOf("implicit", "explicit"), VideoJobs.settledFailedJobs(
            failures, failed("success", true), audio = false, ordinaryVideo = true,
        ))
        assertEquals(listOf("explicit"), VideoJobs.settledFailedJobs(
            failures, failed("success", true), audio = false,
        ))
    }

    @Test fun postUndoRemovesOnlyRecordedInstancesAndNeverRemovesPreexisting() {
        val qid = "job-trip"
        fun entry(id: String, result: String, download: String? = null, preexisting: Boolean = false) = JSONObject()
            .put("id", id).put("kind", "video").put("result", result).put("downloadId", download).put("preexisting", preexisting)
        val entries = JSONArray(listOf(
            entry("cut-off", "adding"), entry("stopped-add", "stopped"),
            entry("live", "added", "own-live").put("transferInstance", "own-live"),
            entry("retried", "added", "existing", preexisting = true).put("transferInstance", "existing"),
            entry("stale-id", "added", "different-queue").put("transferInstance", "different-queue"),
            entry("reused", "added", "same-id").put("transferInstance", "retired"),
            entry("legacy", "added", "legacy-id"),
        ))
        val queue = JSONObject().put("id", qid).put("kind", "queue").put("parentJob", qid)
            .put("state", "undoing").put("entries", entries)
        fun row(id: String, origin: String) = mapOf("id" to id, "origin" to origin, "transferInstance" to id)
        val snapshot = mapOf("ok" to true, "downloads" to listOf(
            row("own-cut-off", "$qid:cut-off") + ("kept_existing" to false),
            row("own-stopped", "$qid:stopped-add") + ("kept_existing" to true),
            row("own-live", "$qid:live"),
            row("existing", "$qid:retried"), row("different-queue", "queue-other:stale-id"),
            row("same-item", "cut-off"), row("same-id", "$qid:reused"), row("legacy-id", "$qid:legacy"),
        ))
        val deleted = mutableListOf<Pair<String, Boolean>>()
        var committed: Set<String> = emptySet()
        val done = PlaylistQueue.finishUndoWith(
            q = queue,
            snap = snapshot,
            remove = { id, _, withFiles, instance -> assertEquals(id, instance); deleted.add(id to withFiles); mapOf("ok" to true) },
            retryDelay = {},
            commit = { ids, unconfirmed, status ->
                assertEquals(PlaylistQueue.UndoStatus.INCOMPLETE, status)
                assertEquals(setOf("cut-off", "stopped-add", "stale-id", "reused", "legacy"), unconfirmed)
                committed = ids
            },
        )
        assertTrue(done)
        assertEquals(listOf("own-live" to false), deleted)
        assertEquals(setOf("live"), committed)
    }

    @Test fun postUndoWaitsForEngineAndKeepsFailedRemovesForRetry() {
        val qid = "job-interrupted"
        val directory = disk.newFolder()
        val q = JSONObject().put("id", qid).put("kind", "queue").put("parentJob", qid).put("state", "undoing")
            .put("entries", JSONArray(listOf(JSONObject().put("id", "clip").put("result", "added")
                .put("downloadId", "ours").put("transferInstance", "ours:first"))))
        WorkStore().save(directory, q)
        assertFalse(PlaylistQueue.finishUndoWith(
            q = q, snap = mapOf("ok" to true), remove = { _, _, _, _ -> error("snapshot is incomplete") },
            retryDelay = {}, commit = { _, _, _ -> error("receipt must remain") },
        ))
        val snapshot = mapOf("ok" to true, "downloads" to listOf(mapOf("id" to "ours", "origin" to "$qid:clip", "transferInstance" to "ours:first")))
        assertFalse(PlaylistQueue.finishUndoWith(
            q = checkNotNull(WorkStore().load(directory, qid)), snap = snapshot,
            remove = { id, _, _, instance -> assertEquals("ours", id); assertEquals("ours:first", instance); mapOf("ok" to false, "code" to "MOVING") },
            retryDelay = {}, commit = { _, _, _ -> error("failed remove must remain recoverable") },
        ))
        val restored = checkNotNull(WorkStore().load(directory, qid))
        assertEquals("undoing", restored.getString("state"))
        assertTrue(PlaylistQueue.finishUndoWith(
            q = restored, snap = snapshot,
            remove = { id, _, _, instance ->
                assertEquals("ours", id)
                assertEquals("ours:first", instance)
                mapOf("ok" to false, "details" to mapOf("row_removed" to true))
            },
            retryDelay = {}, commit = { ids, unconfirmed, status ->
                assertTrue(ids.isEmpty())
                assertEquals(setOf("clip"), unconfirmed)
                assertEquals(PlaylistQueue.UndoStatus.INCOMPLETE, status)
            },
        ))
    }

    @Test fun mixedUndoPersistsTerminalPartialWithoutRepeatingItWhileAnotherEntryWaits() {
        val q = JSONObject().put("id", "batch").put("batch", true).put("entries", JSONArray(
            listOf("partial", "busy", "removed").map { id ->
                JSONObject().put("id", id).put("result", "added").put("downloadId", id).put("transferInstance", id)
            },
        ))
        val rows = listOf("partial", "busy", "removed").map { id -> mapOf("id" to id, "transferInstance" to id) }
        val calls = mutableListOf<String>()
        val snap = mapOf("ok" to true, "downloads" to rows)
        assertFalse(PlaylistQueue.finishUndoWith(q, snap, remove = { id, _, _, _ ->
            calls += id
            when (id) {
                "partial" -> mapOf("ok" to false, "details" to mapOf("row_removed" to true))
                "removed" -> mapOf("ok" to true)
                else -> mapOf("ok" to false, "code" to "MOVING")
            }
        }, retryDelay = {}, commit = { removed, unconfirmed, status ->
            assertEquals(PlaylistQueue.UndoStatus.RETRY, status)
            assertEquals(setOf("removed"), removed)
            assertEquals(setOf("partial"), unconfirmed)
            q.getJSONArray("entries").getJSONObject(0).put("undoUnconfirmed", true)
            q.getJSONArray("entries").getJSONObject(2).put("result", "removed")
        }))
        assertEquals(listOf("partial", "busy", "busy", "busy", "removed"), calls)
        calls.clear()
        assertTrue(PlaylistQueue.finishUndoWith(q, snap, remove = { id, _, _, _ ->
            calls += id
            mapOf("ok" to true)
        }, retryDelay = {}, commit = { removed, unconfirmed, status ->
            assertEquals(PlaylistQueue.UndoStatus.INCOMPLETE, status)
            assertEquals(setOf("busy"), removed)
            assertEquals(setOf("partial"), unconfirmed)
        }))
        assertEquals(listOf("busy"), calls)
    }

    @Test fun undoOffersOneAutomaticRetryThenKeepsTheRemainingReceiptForAnExplicitAttempt() {
        val queue = JSONObject().put("id", "batch").put("state", "undoing").put("entries", JSONArray(
            listOf(JSONObject().put("id", "confirmed").put("result", "removed"),
                JSONObject().put("id", "unconfirmed").put("undoUnconfirmed", true)),
        ))
        assertTrue(PlaylistQueue.deferUndoState(queue))
        val restarted = JSONObject(queue.toString())
        assertEquals("undoing", restarted.getString("state"))
        assertFalse(PlaylistQueue.deferUndoState(restarted))
        assertEquals("undoIncomplete", restarted.getString("state"))
        assertTrue(restarted.getBoolean("undoRetryable"))
        assertEquals(queue.getJSONArray("entries").toString(), restarted.getJSONArray("entries").toString())
    }

    @Test fun undoOfAReplacedNamedFileCannotTargetTheReplacement() {
        val receipt = VideoJobs.RecentAdd("named", "original", 0)
        val reply = receipt.cancel(1) { id, instance ->
            assertEquals("named", id)
            assertEquals("original", instance)
            mapOf("ok" to false, "code" to "STALE_TRANSFER")
        }
        assertEquals("STALE_TRANSFER", reply["code"])
        assertEquals(reply, receipt.cancel(2) { _, _ -> error("must not delete the replacement") })
    }

    @Test fun recentVideoUndoKeepsTheInstanceForRetryAndDoesNotRedoPartialCleanup() {
        val add = VideoJobs.RecentAdd("link", "original", 0)
        var calls = 0
        val remove: (String, String) -> Map<String, Any?> = { id, instance ->
            assertEquals("link", id)
            assertEquals("original", instance)
            calls++
            if (calls == 1) mapOf("ok" to false, "code" to "MOVING")
            else mapOf("ok" to false, "details" to mapOf("row_removed" to true))
        }
        assertEquals("MOVING", add.cancel(0, remove)["code"])
        assertEquals(false, add.cancel(30_000, remove)["ok"])
        assertEquals(false, add.cancel(30_001, remove)["ok"])
        assertEquals(2, calls)
        assertEquals("STALE_TRANSFER", VideoJobs.RecentAdd("legacy", null, 0).cancel(0) { _, _ ->
            error("legacy job receipt cannot dispatch a removal")
        }["code"])
    }

    @Test fun allKeepsOnlyCheckedItemsAndPhotoModeExcludesVideo() {
        val selection = PostSelection()
        selection.set(tiles, false)
        selection.set(listOf(tiles[0], tiles[2], tiles[4]), true)
        val all = postEntries(selection.picked(tiles), tiles.size, "Trip", true) { slot, _ -> "post/$slot" }
        assertEquals(listOf("post/1", "post/3", "post/5"), all.map { it["url"] })
        assertEquals(listOf("video", "photo", "photo"), all.map { it["kind"] })
        val photos = postEntries(selection.picked(tiles.filter { it.photo }), tiles.size, "Trip", false) { slot, _ -> "post/$slot" }
        assertEquals(listOf("post/3", "post/5"), photos.map { it["url"] })
    }

    private fun queuesPost(job: JSONObject): Boolean =
        queuePost(info, job.optString("quality", "best"), job.optBoolean("videoOnly"))
}
