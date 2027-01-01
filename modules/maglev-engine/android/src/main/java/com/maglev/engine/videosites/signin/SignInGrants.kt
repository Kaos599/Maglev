package com.maglev.engine.videosites.signin

import android.content.Context
import com.maglev.engine.videosites.VideoSites
import com.maglev.engine.videosites.VideoWork
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * A playlist's yes is prepared in `grants.json` before the queue is saved. The queue admits only grants
 * for its saved account run, alongside legacy grants (`QueueAccount.tla`). Each entry re-checks [allows] when its read needs your account, and
 * [SignInFiles.write] checks again under the same lock, so a stop that lands between the two still wins.
 *
 * The grant lock never nests with `VideoWork.lock`. Grant reads consult the queue snapshot through the store's read-only state lock.
 */
object SignInGrants {
    private const val FILE = "grants.json"

    // A pending post must not recreate a revoked grant. A new process also needs fresh consent.
    @Volatile private var generation = java.util.UUID.randomUUID().toString()

    /** Snapshot at the explicit account tap, before a card can hand its read to a job. */
    internal fun postGeneration(): String = generation
    private val READING = setOf("running")
    private val LIVE = READING + "waitingNetwork"
    private val PARKED = setOf("full", "done")
    private val RETAINED = LIVE + PARKED

    private fun file(c: Context) = File(SignInFiles.dir(c), FILE)

    private fun read(c: Context): MutableList<JSONObject> {
        val target = file(c)
        // A failed directory or file read is not evidence that no grants exist.
        val names = target.parentFile?.list() ?: throw java.io.IOException("grant directory unavailable")
        if (target.name !in names) return mutableListOf()
        val a = JSONArray(target.readText(Charsets.UTF_8))
        return (0 until a.length()).map { a.getJSONObject(it) }.toMutableList()
    }

    // Display only, guarded by SignInFiles.lock. The cookie writer always checks actual consent on disk.
    private class Presentation(val file: File, val modified: Long, val size: Long, val rows: List<Pair<String, String>>)
    private var presentation: Presentation? = null

    private fun write(c: Context, items: List<JSONObject>) {
        presentation = null
        SignInFiles.writeAtomic(file(c), JSONArray(items).toString().toByteArray(Charsets.UTF_8))
    }

    /**
     * Step 0: may a read for [site] use your account? [Need.Explicit] yes; [Need.Listed] the site is on the list;
     * [Need.Grant] the queue has a grant, or the site is listed for an ordinary queue.
     */
    fun allows(c: Context, site: String, need: Need): Boolean = synchronized(SignInFiles.lock) { allowsLocked(c, site, need) }

    /** [allows] for a caller that already holds [SignInFiles.lock]. */
    internal fun allowsLocked(c: Context, site: String, need: Need): Boolean = when (need) {
        Need.Explicit -> true
        is Need.Handoff -> need.postGeneration == generation &&
            (need.readGeneration == null || need.readGeneration == SignInFiles.readCacheGeneration())
        Need.Listed -> SignInStore.isListedLocked(c, site)
        is Need.Grant -> (!need.grantOnly && SignInStore.isListedLocked(c, site)) || hasGrantLocked(c, need.queueId, site)
    }

    private fun admitted(item: JSONObject, run: String?): Boolean {
        val prepared = item.optString("preparedRun").takeIf { it.isNotEmpty() }
        return prepared == null || prepared == run
    }

    private fun forQueue(c: Context, queueId: String, items: List<JSONObject>, states: Set<String>): List<JSONObject> {
        val queue = VideoWork.load(c, queueId) ?: return emptyList()
        if (queue.optString("kind") != "queue" || queue.optString("state") !in states) return emptyList()
        val run = queue.optString("accountGrantRun")
        return items.filter { it.optString("queue") == queueId && admitted(it, run) }
    }

    private fun hasGrantLocked(c: Context, queueId: String, site: String): Boolean =
        forQueue(c, queueId, read(c), READING)
            .any { it.optString("site") == site && it.optBoolean("active", true) }

    /** True when [queueId] has a grant for [site]. */
    fun hasGrant(c: Context, queueId: String, site: String): Boolean = synchronized(SignInFiles.lock) { hasGrantLocked(c, queueId, site) }

    /** Active consent the running or network-waiting queue can still revoke. */
    fun sitesOf(c: Context, queueId: String): List<String> = synchronized(SignInFiles.lock) {
        forQueue(c, queueId, read(c), LIVE).filter { it.optBoolean("active", true) }.map { it.optString("site") }.distinct()
    }

    /** Only the grant display is reused. A queue's admitted run is checked on every Transfers poll. */
    internal fun activeQueues(c: Context, queueIds: Set<String>): Set<String> = synchronized(SignInFiles.lock) {
        val target = file(c)
        val modified = target.lastModified()
        val size = target.length()
        val snapshot = presentation?.takeIf { it.file == target && it.modified == modified && it.size == size }
            ?: Presentation(target, modified, size, read(c).filter { it.optBoolean("active", true) }
                .map { it.optString("queue") to it.optString("preparedRun") }).also { presentation = it }
        val runs = VideoWork.liveAccountRuns(c, queueIds)
        snapshot.rows.mapNotNullTo(HashSet()) { (id, prepared) ->
            val run = runs[id]
            id.takeIf { run != null && (prepared.isEmpty() || prepared == run) }
        }
    }

    /** Prepare the entire retry in one write. Only the queue save can admit this run's grants. */
    fun prepareQueue(
        c: Context, queueId: String, previousRun: String?, run: String, sites: Set<String>, postGeneration: String? = null,
    ) {
        try {
            synchronized(SignInFiles.lock) {
                if (postGeneration != null && postGeneration != generation) throw SignInException(SignInCodes.UNAVAILABLE)
                val items = read(c)
                val previous = items.filter { it.optString("queue") == queueId && admitted(it, previousRun) }
                val next = items.filter { it.optString("queue") != queueId || admitted(it, previousRun) }
                val requested = sites + previous.map { it.getString("site") }
                val now = System.currentTimeMillis()
                write(c, next + requested.map { site ->
                    JSONObject().put("queue", queueId).put("site", site).put("at", now).put("preparedRun", run)
                })
            }
        } catch (t: Throwable) {
            throw SignInException(SignInCodes.UNAVAILABLE, cause = t)
        }
    }

    /** Park existing consent without letting an ended queue use it. Site and queue revocations still remove it. */
    fun parkQueue(c: Context, queueId: String) = synchronized(SignInFiles.lock) {
        VideoSites.listAnswers.drop(queueId)
        val items = read(c)
        val active = items.filter { it.optString("queue") == queueId && it.optBoolean("active", true) }
        if (active.isNotEmpty()) {
            active.forEach { it.put("active", false) }
            write(c, items)
        }
    }

    /** Resume only grants that still exist; a revoked or missing grant is never recreated. */
    fun resumeQueue(c: Context, queueId: String): Boolean = try {
        synchronized(SignInFiles.lock) {
            val items = read(c)
            val grants = forQueue(c, queueId, items, RETAINED)
            val parked = grants.filter { !it.optBoolean("active", true) }
            if (parked.isNotEmpty()) {
                parked.forEach { it.put("active", true) }
                write(c, items)
            }
            grants.isNotEmpty()
        }
    } catch (t: Throwable) {
        throw SignInException(SignInCodes.UNAVAILABLE, cause = t)
    }

    /** `YouStop`: removes every grant for [site], inside the same lock section as the site's removal from the list. Call under [SignInFiles.lock]. */
    internal fun revokeLocked(c: Context, site: String) {
        generation = java.util.UUID.randomUUID().toString()
        SignInFiles.invalidateReadGeneration()
        VideoSites.listAnswers.clear()
        val items = read(c)
        val kept = items.filter { it.optString("site") != site }
        if (kept.size != items.size) write(c, kept)
    }

    /** Removes every grant for [site] and syncs. */
    fun revoke(c: Context, site: String) = synchronized(SignInFiles.lock) { revokeLocked(c, site) }

    /**
     * `RevokeQueue`: removes [queueId]'s grants and syncs. From `PlaylistQueue` after it marks the queue done, from
     * `videoQueueStop` and `videoWorkDismiss` after their `VideoWork.lock` step, and from `videoQueueStopAccount`.
     * Returns whether there was one.
     */
    fun revokeQueue(c: Context, queueId: String): Boolean = synchronized(SignInFiles.lock) {
        VideoSites.listAnswers.drop(queueId)
        val items = read(c)
        val kept = items.filter { it.optString("queue") != queueId }
        if (kept.size != items.size) {
            write(c, kept)
            true
        } else {
            false
        }
    }

    /** At startup, keep running grants, park ended grants, and discard stopped or missing queues. */
    fun sweep(c: Context) {
        try {
            val queues = synchronized(VideoWork.lock) { VideoWork.all(c) }.filter { it.optString("kind") == "queue" }
            val states = queues.associate { it.optString("id") to it.optString("state") }
            val runs = queues.associate { it.optString("id") to it.optString("accountGrantRun") }
            sweep(c, states, runs)
        } catch (_: Throwable) { }
    }

    /** Reconcile after process death, before any queue resumes. */
    internal fun sweep(c: Context, queueStates: Map<String, String>, queueRuns: Map<String, String> = emptyMap()) {
        synchronized(SignInFiles.lock) {
            val items = read(c)
            val kept = items.filter {
                val id = it.optString("queue")
                queueStates[id] in RETAINED && admitted(it, queueRuns[id])
            }
            var changed = kept.size != items.size
            kept.forEach {
                if (queueStates[it.optString("queue")] in PARKED && it.optBoolean("active", true)) {
                    it.put("active", false)
                    changed = true
                }
            }
            if (changed) write(c, kept)
        }
    }
}
