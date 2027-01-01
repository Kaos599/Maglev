package com.maglev.engine.feeds

import android.content.Context
import android.util.Log
import android.util.Xml
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.maglev.engine.service.BackgroundStart
import com.maglev.engine.service.MaglevTorrentService
import com.maglev.engine.service.Notifications
import com.maglev.engine.util.OwnNetwork
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

/**
 * Fetches feeds, matches rules and queues adds. Runs with the app closed.
 * A failed read sets lastError while the other feeds still run.
 */
class FeedWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    companion object {
        private const val TAG = "MaglevFeeds"
        private const val TIMEOUT_MS = 15_000
        private const val MAX_BYTES = 2 * 1024 * 1024

        /** Downloads at most [MAX_BYTES]. Preserves a local address refusal and returns null on other failures. */
        fun fetch(url: String): ByteArray? {
            var conn: HttpURLConnection? = null
            return try {
                // Feeds are read directly (no proxy). An outside feed may not redirect into the own network.
                conn = OwnNetwork.open(url, null, TIMEOUT_MS)
                if (conn.responseCode !in 200..299) return null
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(16 * 1024)
                conn.inputStream.use { input ->
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        if (out.size() > MAX_BYTES) return null
                    }
                }
                out.toByteArray()
            } catch (e: OwnNetwork.LocalAddress) {
                throw e
            } catch (e: Exception) {
                null
            } finally {
                conn?.disconnect()
            }
        }

        fun parse(bytes: ByteArray): List<FeedItem>? = try {
            val p = Xml.newPullParser()
            p.setInput(ByteArrayInputStream(bytes), null)
            FeedParser.parse(p)
        } catch (e: Exception) {
            null
        }
    }

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val c = applicationContext
        val poll = FeedStore.beginPoll(c)
        val cfg = poll.config
        if (!cfg.enabled) return@withContext Result.success()
        val reads = ArrayList<FeedObservation>()
        readFeedPairs(cfg.feeds, { feed ->
            readFeed { fetch(feed.url)?.let(::parse) }
        }) { feed, read ->
            val observation = try {
                // A public feed cannot grant itself local access by changing its DNS answer.
                val ownFeed = read.items != null && !poll.isFirstRead(feed) && OwnNetwork.isOwnLink(feed.url, false)
                read.observe(poll, feed) { ownFeed || !OwnNetwork.isOwnLink(it, false) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "feed ${feed.id} failed", e)
                FeedObservation(feed, null, emptyList())
            } catch (e: StackOverflowError) {
                // Regex matching can exhaust the stack on a long title.
                Log.w(TAG, "feed ${feed.id} title could not be matched", e)
                FeedObservation(feed, null, emptyList())
            }
            reads.add(observation)
        }
        if (FeedStore.commitPoll(c, poll, reads) { ensureActive() }) startDrain(c)
        Result.success()
    }

    /** Background-start rule: a refused start becomes a "Tap to download." notification per rule. */
    private fun startDrain(c: Context) {
        if (BackgroundStart.start(c, MaglevTorrentService.ACTION_DRAIN_FEED_ADDS)) return
        Notifications.notifyFeedMatches(c, FeedStore.pending(c))
    }
}

/** Only reads overlap. Matching and seen keys still follow configured feed order. */
internal suspend fun readFeedPairs(
    feeds: List<FeedSource>,
    read: suspend (FeedSource) -> FeedRead,
    consume: (FeedSource, FeedRead) -> Unit,
) = coroutineScope {
    for (pair in feeds.chunked(2)) {
        ensureActive()
        val reads = pair.map { feed -> async { read(feed) } }
        for ((index, feed) in pair.withIndex()) {
            val items = reads[index].await()
            ensureActive()
            consume(feed, items)
        }
    }
}
