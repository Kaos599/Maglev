package com.maglev.engine.videosites

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.maglev.engine.R
import com.maglev.engine.quantity
import com.maglev.engine.service.MaglevTorrentService
import com.maglev.engine.service.NoticeGate
import com.maglev.engine.service.Notifications
import com.maglev.engine.share.ShareHandoff
import com.maglev.engine.text
import org.json.JSONObject

/**
 * Notifications for video work that runs with no screen open: the playlist queue's progress and result, and (with the
 * Quick card) a background job that couldn't add its video. A failure is never silent: Transfers keeps a row for it
 * until it's removed, so notifications being off still can't hide it, and it always posts here with the reason and
 * one action.
 *
 * Progress goes on the quiet Downloading channel, a result that needs you on Needs you, and a plain "Added …" on
 * Finished, silently, for 10 seconds. While Transfers is on screen the progress and "Added …" are not posted: the
 * message bar and the toast say them (handbook/designs/message-bar.md).
 */
object VideoNotices {
    private const val CH_TRANSFERS = Notifications.CH_TRANSFERS
    private const val CH_COMPLETED = Notifications.CH_COMPLETED
    private const val CH_NEEDS_YOU = Notifications.CH_NEEDS_YOU

    /**
     * The one id every "Added …" confirmation shares, so a new batch replaces the last one instead of leaving another
     * notice in the shade. Below every hashed band and apart from the other fixed ids.
     */
    const val ID_ADDED = 4100

    /** How long a plain confirmation stays: it asks for nothing, and the downloads already show in Transfers. */
    const val ADDED_TIMEOUT_MS = 10_000L

    /** One notification per queue or job, so its progress, then its result, replace each other in place. */
    fun idFor(workId: String): Int = Notifications.banded(Notifications.VIDEO_BAND, workId)

    /** The result notice's id: the one shared [ID_ADDED] for a plain confirmation, the queue's own otherwise. */
    fun resultId(queueId: String, allAdded: Boolean): Int = if (allAdded) ID_ADDED else idFor(queueId)

    /**
     * The ids of Maglev's notices in the shade now, read once per list so Transfers knows which ended queue still has
     * its Needs you notice up. Null when Android can't say.
     */
    fun showingIds(c: Context): Set<Int>? = try {
        (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).activeNotifications.map { it.id }.toSet()
    } catch (_: Exception) {
        null
    }

    /**
     * True when a job's failure would reach the user: Maglev's notifications are on (POST_NOTIFICATIONS granted on
     * Android 13 and later, and not turned off) and the Needs you channel isn't blocked. A share with Download right away
     * on checks this first; without it, a failure after the bar would only be a line in Transfers, so the card opens.
     */
    fun canPost(c: Context): Boolean = try {
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) {
            false
        } else {
            ensureChannel(c)
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                true
            } else {
                val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                (nm.getNotificationChannel(CH_NEEDS_YOU)?.importance ?: NotificationManager.IMPORTANCE_NONE) != NotificationManager.IMPORTANCE_NONE
            }
        }
    } catch (t: Throwable) {
        false
    }

    fun ensureChannel(c: Context) = Notifications.ensureChannels(c)

    /** Opens [route] in the app through the one-shot store, like every other notification tap. */
    private fun open(c: Context, route: String, code: Int): PendingIntent = PendingIntent.getActivity(
        c, code, ShareHandoff.routeIntent(c, "maglev://$route"),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun stopQueue(c: Context, queueId: String): PendingIntent {
        val i = Intent(c, MaglevTorrentService::class.java)
            .setAction(MaglevTorrentService.ACTION_STOP_QUEUE)
            // The data makes each queue's Stop its own PendingIntent.
            .setData(Uri.parse("maglev-queue:$queueId"))
            .putExtra(MaglevTorrentService.EXTRA_QUEUE_ID, queueId)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            PendingIntent.getForegroundService(c, idFor(queueId), i, flags)
        } else {
            PendingIntent.getService(c, idFor(queueId), i, flags)
        }
    }

    fun queueRoute(queueId: String) = "choose-videos?queue=" + Uri.encode(queueId) // i18n-ok: internal route

    /** "Adding 3 of 24…" with Stop adding, while the queue runs and Transfers isn't on screen (its row says it there). */
    fun queueProgress(c: Context, queueId: String, at: Int, total: Int) {
        if (NoticeGate.screenShows(c)) {
            cancel(c, queueId)
            return
        }
        post(
            c, idFor(queueId),
            NotificationCompat.Builder(c, CH_TRANSFERS)
                .setSmallIcon(R.drawable.ic_tile_maglev)
                .setContentTitle(QueueText.progress(at, total))
                .setProgress(total, (at - 1).coerceAtLeast(0), false)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS)
                .setContentIntent(open(c, queueRoute(queueId), idFor(queueId)))
                .addAction(0, text(R.string.maglev_video_notice_stop_adding), stopQueue(c, queueId))
                .build(),
        )
    }

    /**
     * The queue's result. Everything in: "Added all 8 links." on Finished, silent, gone after 10 s, under the one shared
     * [ID_ADDED]. Something to fix: "Added 22 of 24. 2 couldn't be downloaded." on Needs you with Show details, until
     * handled. A list its site stopped says so and why under it. While Transfers is on screen the confirmation is not posted (the toast says it), and the progress goes.
     */
    fun queueEnded(c: Context, q: JSONObject) {
        val id = q.optString("id")
        val state = q.optString("state")
        val counts = QueueText.counts(q)
        // An Undo ends with the app's own notice; nothing is posted for it.
        if (state == "undone") {
            cancel(c, id)
            return
        }
        val allAdded = QueueText.allAdded(state, counts)
        // Only the confirmation is skipped while Transfers shows it; a result that needs you is always posted, since
        // its row can be filtered out or scrolled away.
        if (allAdded && NoticeGate.screenShows(c)) {
            cancel(c, id)
            return
        }
        val result = QueueText.result(state, counts, q.optBoolean("batch"), VideoHosts.isMusic(c, q.optString("pageUrl")))
        val nid = resultId(id, allAdded)
        val b = NotificationCompat.Builder(c, if (allAdded) CH_COMPLETED else CH_NEEDS_YOU)
            .setSmallIcon(if (allAdded) R.drawable.ic_tile_maglev else android.R.drawable.stat_sys_warning)
            .setContentTitle(result)
            .setAutoCancel(true)
            .setCategory(if (allAdded) NotificationCompat.CATEGORY_STATUS else NotificationCompat.CATEGORY_ERROR)
            .setContentIntent(open(c, queueRoute(id), nid))
            .addAction(0, text(R.string.maglev_video_notice_show_details), open(c, queueRoute(id), nid + 1))
        val stopped = QueueText.stoppedLine(q)
        if (stopped != null) b.setContentText(stopped)
        val long = listOfNotNull(result.takeIf { counts.omittedVideos > 0 }, stopped)
        if (long.isNotEmpty()) b.setStyle(NotificationCompat.BigTextStyle().bigText(long.joinToString("\n")))
        // A confirmation is not work: it goes by itself, quietly, and a later batch's takes its place.
        if (allAdded) b.setSilent(true).setTimeoutAfter(ADDED_TIMEOUT_MS)
        post(c, nid, b.build())
        // The confirmation has an id of its own, so the queue's progress notice goes by hand. A result that needs you
        // keeps the queue's id and replaces that progress in place.
        if (allAdded) cancel(c, id)
    }

    /** A background job's Try again: the service puts the job back to read again. Not exported, so only Maglev sends it. */
    private fun retryJob(c: Context, jobId: String): PendingIntent {
        val i = Intent(c, MaglevTorrentService::class.java)
            .setAction(MaglevTorrentService.ACTION_RETRY_JOB)
            .setData(Uri.parse("maglev-job:$jobId"))
            .putExtra(MaglevTorrentService.EXTRA_JOB_ID, jobId)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            PendingIntent.getForegroundService(c, idFor(jobId) + 2, i, flags)
        } else {
            PendingIntent.getService(c, idFor(jobId) + 2, i, flags)
        }
    }

    /**
     * A background job that ended without adding its video: [title] and [body] are the error card's. Its one way out is
     * [actionLabel] opening [route], or Try again when [retry] is set. A tap on the notice opens Transfers, which keeps
     * the job's line until it's dismissed.
     */
    fun jobFailed(c: Context, jobId: String, title: String, body: String, actionLabel: String?, route: String?, retry: Boolean) {
        val b = NotificationCompat.Builder(c, CH_NEEDS_YOU)
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_ERROR)
            .setContentIntent(open(c, "from/notification", idFor(jobId)))
        if (retry && actionLabel != null) b.addAction(0, actionLabel, retryJob(c, jobId))
        else if (actionLabel != null && route != null) b.addAction(0, actionLabel, open(c, route, idFor(jobId) + 1))
        post(c, idFor(jobId), b.build())
    }

    fun cancel(c: Context, workId: String) {
        try {
            NotificationManagerCompat.from(c).cancel(idFor(workId))
        } catch (_: Exception) {
        }
    }

    private fun post(c: Context, id: Int, n: android.app.Notification) {
        try {
            ensureChannel(c)
            val nm = NotificationManagerCompat.from(c)
            if (nm.areNotificationsEnabled()) nm.notify(id, n)
        } catch (_: SecurityException) {
            // POST_NOTIFICATIONS not granted: the Transfers line still shows it.
        }
    }
}

/** The queue's words, kept apart from Android so a JVM test can read them. */
object QueueText {
    /**
     * [added]: what the queue added; [already]: entries that were in Maglev before (not added, not missing either);
     * [unreached]: entries the list stopped itself before trying, which have not failed and are not in [notAdded].
     */
    data class Counts(val total: Int, val added: Int, val notAdded: Int, val already: Int = 0, val omittedVideos: Int = 0, val photos: Int = 0, val unreached: Int = 0)

    fun progress(at: Int, total: Int) = text(R.string.maglev_video_notice_adding, at, total)

    fun counts(q: JSONObject): Counts {
        val arr = q.optJSONArray("entries") ?: return Counts(0, 0, 0)
        var added = 0
        var already = 0
        var photos = 0
        var unreached = 0
        for (i in 0 until arr.length()) {
            if (q.optString("quality") == "photo" || arr.optJSONObject(i)?.optString("kind") == "photo") photos++
            when (arr.optJSONObject(i)?.optString("result")) {
                "added" -> added++
                "duplicate" -> already++
                "listStopped" -> unreached++
            }
        }
        return Counts(arr.length(), added, arr.length() - added - already - unreached, already, q.optInt("omittedVideos", 0), photos, unreached)
    }

    /**
     * Why a list stopped itself, in the words its screen and Transfers use (`listStoppedLine`), so the entries the result
     * leaves out are explained. Null for a list that didn't, for a batch, whose sites stop one by one, and for one whose
     * last run ended on Stop adding or full storage. No reason once the entry that gave it went in or failed on something else.
     */
    fun stoppedLine(q: JSONObject): String? {
        val by = q.optString("listStoppedBy")
        if (by.isEmpty() || q.optBoolean("batch") || q.optString("state") != "done") return null
        val entries = q.optJSONArray("entries")
        val holds = (0 until (entries?.length() ?: 0)).any { i ->
            entries?.optJSONObject(i)?.let { it.optString("result") == "failed" && it.optString("code") == by } == true
        }
        if (!holds) return text(R.string.maglev_video_notice_list_stopped)
        val site = q.optString("listStoppedSite").ifEmpty { null }
        val why = when (by) {
            "SIGN_IN_MISSING" -> site?.let { text(R.string.maglev_video_notice_sign_in_missing, it) }
            "SITE_RATE_LIMITED" ->
                if (site != null && site != "youtube.com") text(R.string.maglev_video_notice_rate_limited, site)
                else text(R.string.maglev_video_notice_youtube_rate_limited)
            "SIGN_IN_PRIVATE" -> text(R.string.maglev_video_notice_private_browsing)
            "SIGN_IN_FILE_UNREADABLE" -> text(R.string.maglev_video_notice_import_cookies_again)
            "SIGN_IN_BROWSER_UNSUPPORTED" -> text(R.string.maglev_video_notice_browser_sign_in_unsupported)
            else -> null
        }
        return if (why == null) text(R.string.maglev_video_notice_list_stopped) else text(R.string.maglev_video_notice_list_stopped_reason, why)
    }

    /**
     * A playlist says what it added apart from what was already in Maglev, so adding the same list again never reads as
     * new downloads ("Added 0 of 11. 11 already in Maglev."). A batch keeps its own words, where both count as added.
     */
    fun result(state: String, n: Counts, batch: Boolean = false, songs: Boolean = false): String {
        val alreadyLine = if (!batch && n.already > 0) quantity(R.plurals.maglev_video_notice_already_in_maglev, n.already, n.already) else null
        val reason = when (state) {
            "full" -> text(R.string.maglev_video_notice_storage_full)
            "stopped" -> text(R.string.maglev_video_notice_stopped)
            else -> null
        }
        if (n.omittedVideos > 0) {
            val skipped = quantity(R.plurals.maglev_video_notice_unavailable_videos, n.omittedVideos, n.omittedVideos)
            return sentences(reason, skipped, addedOf(n.added, n.total + n.omittedVideos), alreadyLine)
        }
        return when {
            reason != null -> sentences(reason, addedOf(n.added, n.total), alreadyLine)
            // A batch can't go on with the links a site stopped, so they count as not added.
            batch -> {
                val left = n.notAdded + n.unreached
                if (left == 0) quantity(R.plurals.maglev_video_notice_added_links, n.total, n.total)
                else sentences(
                    addedOf(n.added + n.already, n.total),
                    quantity(R.plurals.maglev_video_notice_could_not_add, left, left),
                )
            }
            // Nothing failed, but the list stopped before the end: only how far it got.
            n.notAdded == 0 && n.unreached > 0 -> sentences(addedOf(n.added, n.total), alreadyLine)
            n.already > 0 -> sentences(
                addedOf(n.added, n.total), alreadyLine, if (n.notAdded == 0) null else couldNotDownload(n.notAdded),
            )
            else -> plainResult(n, songs)
        }
    }

    private fun plainResult(n: Counts, songs: Boolean): String {
        if (n.notAdded != 0) return sentences(addedOf(n.added, n.total), couldNotDownload(n.notAdded))
        val id = when {
            n.photos > 0 && n.photos == n.total -> R.plurals.maglev_video_notice_added_photos
            n.photos > 0 -> R.plurals.maglev_video_notice_added_items
            songs -> R.plurals.maglev_video_notice_added_songs
            else -> R.plurals.maglev_video_notice_added_videos
        }
        return quantity(id, n.total, n.total)
    }

    private fun addedOf(added: Int, total: Int) = text(R.string.maglev_video_notice_added_of, added, total)

    private fun couldNotDownload(count: Int) =
        quantity(R.plurals.maglev_video_notice_could_not_download, count, count)

    private fun sentences(vararg parts: String?): String = parts.filterNotNull().reduce { first, next ->
        text(R.string.maglev_video_notice_join_sentences, first, next)
    }

    /**
     * True when the result only confirms the adds: at least one thing was queued and everything got in. "Storage full"
     * and "Stopped" are never a plain confirmation, even when nothing failed: the user needs to see why the queue
     * ended. A failed entry or a timeout leaves [Counts.notAdded] above zero, and a stopped site [Counts.unreached].
     */
    fun allAdded(state: String, n: Counts): Boolean =
        n.total > 0 && n.omittedVideos == 0 && n.notAdded == 0 && n.unreached == 0 && state != "full" && state != "stopped"
}
