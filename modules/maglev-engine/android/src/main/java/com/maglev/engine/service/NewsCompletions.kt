package com.maglev.engine.service

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlin.coroutines.EmptyCoroutineContext

/** A reminder sample never changes the service's initialization timer. */
internal enum class NewsLoad {
    UNKNOWN, BUSY, IDLE;

    companion object {
        fun read(raw: Map<String, Any?>): NewsLoad {
            if (raw["ok"] != true) return UNKNOWN
            var active = raw["streaming"] as? Boolean ?: return UNKNOWN
            val torrents = raw["torrents"] as? List<*> ?: return UNKNOWN
            val downloads = raw["downloads"] as? List<*> ?: return UNKNOWN
            val jobs = raw["debrid_jobs"] as? List<*> ?: return UNKNOWN
            for (row in torrents) when ((row as? Map<*, *>)?.get("state")) {
                "PAUSED", "ERROR", "COMPLETED" -> Unit
                "INITIALIZING", "QUEUED", "DOWNLOADING", "SEEDING", "CHECKING" -> active = true
                else -> return UNKNOWN // Moving or missing state always vetoes this poll.
            }
            for (row in downloads) when ((row as? Map<*, *>)?.get("state")) {
                "paused", "finished", "needs_link", "error", "gone" -> Unit
                "resolving", "queued", "downloading", "verifying" -> active = true
                else -> return UNKNOWN
            }
            for (row in jobs) when ((row as? Map<*, *>)?.get("phase")) {
                "ask", "limit", "failed", "sign_in", "done", "cancelled" -> Unit
                "checking", "adding", "cloud", "ready", "downloading",
                "choose", "removing" -> active = true
                else -> return UNKNOWN
            }
            return if (active) BUSY else IDLE
        }
    }
}

/**
 * Bridges the engine's durable success queue to the local news transaction.
 * Only opaque generation keys survive a restart. Transfer IDs are used just
 * to bind a copy to its generation before the copy leaves the poll thread.
 */
internal class NewsCompletions(
    private val pending: () -> Map<String, Any?>,
    private val readMarker: (String) -> String?,
    private val writeMarker: (String, String?) -> Unit,
    private val load: () -> Set<String>,
    private val save: (Set<String>) -> Boolean,
    private val rescue: (String) -> Boolean,
    private val delivered: (String) -> Boolean,
    private val activity: (Boolean) -> Unit,
    private val success: (String, Boolean, Boolean) -> Boolean,
    private val ack: (List<String>) -> Boolean,
) {
    data class Snapshot(val waiting: Map<String, String>, val settled: Set<String>) {
        fun known(id: String) = id in waiting || id in settled
    }

    private val unwritten = mutableSetOf<String>()
    private val freshCopies = mutableSetOf<String>()
    private val attempted = mutableSetOf<String>()

    private var missedRead = false

    // Never adopt a later poll's key. The same ID can return before marker retirement,
    // even without a process restart. Only the verified copy's own snapshot is evidence.
    @Synchronized
    fun markVerified(marker: String, snapshot: Snapshot?, id: String) {
        runCatching { writeMarker(marker, snapshot?.waiting?.get(id)) }
    }

    @Synchronized
    fun ownsMarker(marker: String, key: String): Boolean =
        runCatching { readMarker(marker) }.getOrNull() == key

    @Synchronized
    fun forgetMarker(marker: String) {
        runCatching { writeMarker(marker, null) }
    }

    /** The transfer list can fail before the receipt read even starts. */
    @Synchronized
    fun abortPoll() {
        missedRead = true
        activity(true)
    }

    /** Neither an unavailable poll nor a missing generation proves delivery. */
    fun record(staged: Snapshot?, id: String, replay: Boolean = false): Boolean {
        val key = staged?.waiting?.get(id) ?: return staged?.settled?.contains(id) == true
        return publish(key, replay)
    }

    /** Called only after verified publication, before marking the copy or freeing staging. */
    @Synchronized
    fun publish(key: String, replay: Boolean = false): Boolean {
        if (key.isBlank()) return false
        val persisted = runCatching { save(load() + key) }.getOrDefault(false)
        val confirmed = runCatching { delivered(key) }.getOrDefault(false)
        if (replay || !confirmed) attempted.add(key)
        else freshCopies.add(key)
        val durable = persisted || confirmed || runCatching { rescue(key) }.getOrDefault(false)
        if (durable) unwritten.remove(key) else unwritten.add(key)
        return durable
    }

    /** Retry only verified generations. Removal must proceed even if every store is unavailable. */
    @Synchronized
    fun beforeRemoval(id: String, marker: String = id) {
        for (key in unwritten.toList()) publish(key, replay = true)
        val snapshot = runCatching { read().copies }.onFailure { missedRead = true }.getOrNull()
        val key = snapshot?.waiting?.get(id) ?: return
        if (ownsMarker(marker, key)) publish(key, replay = true)
    }

    private data class Batch(val copies: Snapshot, val receipts: Map<String, Boolean>, val busy: Boolean)

    private fun read(): Batch {
        val result = pending()
        require(result["ok"] == true && result["ready"] == true)
        val staged = mutableMapOf<String, String>()
        val receipts = linkedMapOf<String, Boolean>()
        val keys = mutableSetOf<String>()
        for (item in result["staged"] as List<*>) {
            val row = item as Map<*, *>
            val id = row["id"] as String
            val key = row["key"] as String
            require(id.isNotBlank() && key.isNotBlank() && keys.add(key) && staged.put(id, key) == null)
        }
        val settled = mutableSetOf<String>()
        for (item in result["settled"] as List<*>) {
            val id = item as String
            require(id.isNotBlank() && id !in staged && settled.add(id))
        }
        for (item in result["receipts"] as List<*>) {
            val row = item as Map<*, *>
            val key = row["key"] as String
            require(key.isNotBlank() && keys.add(key))
            receipts[key] = row["live"] as Boolean
        }

        return Batch(Snapshot(staged, settled), receipts, result["busy"] != false || staged.isNotEmpty())
    }

    /** A partial answer cannot establish either the baseline or an idle device. */
    @Synchronized
    fun poll(
        transferBusy: Boolean = false,
        refreshBusy: () -> Boolean = { true },
        localBusy: () -> Boolean,
    ): Snapshot? = try {
        val (copies, receipts, nativeBusy) = read()
        // A live key in the first complete batch after a gap may already have
        // missed its moment. Count and acknowledge it without offering a tip.
        if (missedRead) {
            attempted.addAll(receipts.keys)
            missedRead = false
        }
        // A crash can leave only Android's verified publication record. Replay
        // that exact generation even if the same transfer ID has since been reused.
        val disk = runCatching { load() }.getOrNull()
        if (disk == null) {
            // A valid native settlement still permits cleanup. Never spend a missed moment later.
            attempted.addAll(receipts.keys)
            activity(true)
            copies
        } else consume(copies, receipts, nativeBusy, disk + unwritten, transferBusy, refreshBusy, localBusy)
    } catch (_: Exception) {
        abortPoll()
        null
    }

    private fun consume(
        copies: Snapshot,
        receipts: Map<String, Boolean>,
        nativeBusy: Boolean,
        published: Set<String>,
        transferBusy: Boolean,
        refreshBusy: () -> Boolean,
        localBusy: () -> Boolean,
    ): Snapshot {
        val recovered = published.filterTo(mutableSetOf()) { it !in receipts && delivered(it) }
        fun blocked() = runCatching { localBusy() }.getOrDefault(true)
        fun candidate(key: String, live: Boolean) =
            live && key !in attempted && (key !in published || key in freshCopies)

        // Only a first live attempt can use a newer list. A failed read spends
        // the moment silently, just like an active transfer.
        val busy = nativeBusy || blocked() || (transferBusy &&
            (receipts.none { (key, live) -> candidate(key, live) } || runCatching(refreshBusy).getOrDefault(true)))
        activity(busy)
        attempted.retainAll(receipts.keys)
        freshCopies.retainAll(receipts.keys)
        val committed = mutableListOf<String>()
        for (key in recovered) {
            if (success(key, false, busy)) committed.add(key)
        }
        for ((key, live) in receipts) {
            val now = candidate(key, live)
            attempted.add(key)
            if (success(key, now, busy || blocked())) committed.add(key)
        }
        if (committed.isNotEmpty() && ack(committed)) {
            unwritten.removeAll(committed.toSet())
            val remaining = published - committed.toSet()
            if (remaining.size != published.size) save(remaining)
        }
        // The pending snapshot predates delivery. Do not re-journal a key just acknowledged here.
        return if (recovered.isEmpty()) copies else copies.copy(waiting = copies.waiting.filterValues { it !in recovered })
    }
}

/**
 * The same transfer ID can return while a provider is still writing its old copy.
 * Serialize only marker updates and retirement. Provider I/O stays outside the monitor.
 */
internal class CopyOwners(private val maxActive: Int = Int.MAX_VALUE) {
    class Work(val key: String, val snapshot: NewsCompletions.Snapshot?, internal val targets: Set<String>) {
        internal val finished = CompletableDeferred<Unit>()
        @Volatile var retired = false
        @Volatile var deleteTarget = false
    }

    class Cleanup internal constructor(internal val targets: Set<String>, internal val work: Work?) {
        internal var complete = false
        private val released = CompletableDeferred<Unit>()

        /** Waits for the reservation to be removed. Call outside the host and copy locks. */
        internal suspend fun awaitRelease() = released.await()

        internal fun signalRelease() = released.releaseWaiters()
    }

    private var epoch = Any()
    private val cleanups = mutableSetOf<Cleanup>()
    // Register on the bridge thread, independently of row admission and its disk I/O.
    private val pendingRemovals = mutableSetOf<RemovalRequest>()
    private class Starting(val targets: Set<String>) {
        val finished = CompletableDeferred<Unit>()
    }

    private val starting = mutableSetOf<Starting>()
    private val changingFiles = java.util.concurrent.ConcurrentHashMap<String, CompletableDeferred<Unit>>()
    private val active = java.util.concurrent.ConcurrentHashMap<String, Work>()

    // These reads also run during a receipt poll. Never take the marker lock under the receipt lock.
    operator fun contains(key: String) = active.containsKey(key)
    fun isNotEmpty() = active.isNotEmpty()
    val size: Int get() = active.size

    /** Keep local admission outside a successful delete and its marker retirement,
     * even when the caller has no queue lock. No network or provider work here. */
    @Synchronized fun <T> changeRows(block: () -> T): T = block()

    @Synchronized fun snapshot(): Any = epoch

    @Synchronized
    fun reserveCleanup(poll: Any?, targets: Set<String>, awaitWork: String? = null): Cleanup? {
        if ((poll != null && epoch !== poll) || cleanups.any { overlaps(it.targets, targets) } ||
            starting.any { overlaps(it.targets, targets) } ||
            active.values.any { it.key != awaitWork && overlaps(it.targets, targets) }) return null
        return Cleanup(targets, awaitWork?.let(active::get)).also { cleanups.add(it) }
    }

    fun registerRemoval(
        key: String, waitMs: Long = 15_000, nanoTime: () -> Long = System::nanoTime,
    ): RemovalRequest = synchronized(pendingRemovals) {
        RemovalRequest(key, waitMs, nanoTime).also { pendingRemovals.add(it) }
    }

    fun forgetRemoval(request: RemovalRequest) {
        synchronized(pendingRemovals) { pendingRemovals.remove(request) }
    }

    /** Arm the wait under the same lock that refused this reservation. */
    @Synchronized
    fun reserveRemoval(request: RemovalRequest?, targets: Set<String>, key: String): Cleanup? {
        if (request != null && !request.canAttempt(key)) return null
        val lease = reserveCleanup(null, targets, awaitWork = key)
        if (lease == null && request != null) {
            val cleanup = cleanups.firstOrNull { overlaps(it.targets, targets) }
            val work = active.values.firstOrNull { it.key != key && overlaps(it.targets, targets) }
            if (cleanup != null) request.waitFor = { cleanup.awaitRelease() }
            else if (work != null) request.waitFor = { work.finished.await() }
            else starting.firstOrNull { overlaps(it.targets, targets) }?.let { start ->
                request.waitFor = { start.finished.await() }
            }
        }
        return lease
    }

    /** File recovery and removal share the same per-download exclusion. */
    fun beginFileChange(id: String, request: RemovalRequest? = null): CompletableDeferred<Unit>? {
        val change = CompletableDeferred<Unit>()
        val blocker = changingFiles.putIfAbsent(id, change) ?: return change
        if (request != null) request.waitFor = { blocker.await() }
        return null
    }

    fun endFileChange(id: String, change: CompletableDeferred<Unit>) {
        if (changingFiles.remove(id, change)) change.releaseWaiters()
    }

    @Synchronized
    fun cancelCleanup(cleanup: Cleanup) {
        releaseCleanup(cleanup)
    }

    @Synchronized
    fun finishCleanup(cleanup: Cleanup) {
        cleanup.complete = true
        if (cleanup.work == null || active[cleanup.work.key] !== cleanup.work) releaseCleanup(cleanup)
    }

    private fun releaseCleanup(cleanup: Cleanup) {
        if (cleanups.remove(cleanup)) cleanup.signalRelease()
    }

    /** The writer invalidates old cleanup observations before dispatch and stays visible while JNI runs. */
    fun <T> startRows(targets: Set<String>, start: () -> T): T? {
        val writer = synchronized(this) {
            if (cleanups.any { overlaps(it.targets, targets) }) return null
            epoch = Any()
            Starting(targets).also { starting.add(it) }
        }
        return try {
            start()
        } finally {
            synchronized(this) {
                starting.remove(writer)
                // A poll can have captured the old state while JNI was still dispatching.
                epoch = Any()
            }
            writer.finished.releaseWaiters()
        }
    }

    private fun overlaps(first: Set<String>, second: Set<String>): Boolean =
        "*" in first || "*" in second || first.any { a ->
            second.any { b ->
                a == b ||
                    (a.startsWith("opaque:") && (b.startsWith("opaque:") || b.startsWith("file:"))) ||
                    (b.startsWith("opaque:") && a.startsWith("file:")) ||
                    ((a.startsWith("file:") && b.startsWith("file:") ||
                        a.startsWith("private:") && b.startsWith("private:")) &&
                        (a.startsWith(b.trimEnd('/') + "/") || b.startsWith(a.trimEnd('/') + "/")))
            }
        }

    companion object {
        fun fileTarget(file: java.io.File, privateRoots: List<java.io.File> = emptyList()): String = runCatching {
            val path = file.canonicalPath
            val private = privateRoots.any { root ->
                val prefix = root.canonicalPath
                path == prefix || path.startsWith(prefix.trimEnd('/') + "/")
            }
            if (private) "private:$path" else "file:$path"
        }.getOrDefault("*")
    }

    private val waiting = linkedSetOf<String>()
    private val missingSince = java.util.concurrent.ConcurrentHashMap<String, Long>()

    /** Only an otherwise eligible row missing its delivery generation starts this clock. */
    @Synchronized fun missingHistory(poll: Any, key: String, now: Long) {
        if (epoch === poll && key !in this) missingSince.putIfAbsent(key, now)
    }

    /** Telemetry reads without taking the owner lock under a receipt lock. */
    fun historyUnavailable(key: String, now: Long): Boolean =
        missingSince[key]?.let { now - it >= 45_000L && key !in this } ?: false


    /** Keep only the order between polls. Eligibility, targets and receipts come from this poll. */
    @Synchronized fun turns(poll: Any, eligible: Set<String>): List<String> {
        if (epoch !== poll) return emptyList()
        eligible.forEach { missingSince.remove(it) }
        waiting.retainAll(eligible)
        waiting.addAll(eligible)
        return waiting.toList()
    }

    @Synchronized fun start(
        poll: Any, key: String, snapshot: NewsCompletions.Snapshot?, targets: Set<String> = emptySet(),
    ): Work? {
        if (epoch !== poll || active.size >= maxActive || key in this || cleanups.any { overlaps(it.targets, targets) }) return null
        missingSince.remove(key)
        waiting.remove(key)
        return Work(key, snapshot, targets).also { active[key] = it }
    }

    @Synchronized fun commit(work: Work, install: () -> Unit): Boolean {
        if (work.retired || active[work.key] !== work) return false
        install()
        return true
    }

    enum class Publication { RECORDED, KEEP, DELETE_CREATED }

    /** The callback installs metadata only. Provider operations and any compensation run after this returns. */
    @Synchronized
    fun finishPublication(work: Work, record: () -> Boolean): Publication = when {
        active[work.key] !== work -> Publication.KEEP
        work.retired -> if (work.deleteTarget) Publication.DELETE_CREATED else Publication.KEEP
        record() -> Publication.RECORDED
        else -> Publication.KEEP
    }

    @Synchronized
    fun allowPublication(work: Work, recordHint: () -> Boolean): Boolean =
        active[work.key] === work && !work.retired && recordHint()

    @Synchronized fun retire(key: String, delete: Boolean, clear: () -> Unit) {
        epoch = Any()
        synchronized(pendingRemovals) {
            pendingRemovals.forEach { if (it.key == key) it.retired = true }
        }
        missingSince.remove(key)
        waiting.remove(key)
        active[key]?.let {
            if (!it.retired) it.deleteTarget = delete
            it.retired = true
        }
        clear()
    }

    @Synchronized fun finish(work: Work) {
        active.remove(work.key, work)
        cleanups.filter { it.complete && it.work === work }.forEach(::releaseCleanup)
        work.finished.releaseWaiters()
    }
}

private fun CompletableDeferred<Unit>.releaseWaiters() {
    // The owner can still hold host locks. Resume even unconfined waiters off that thread.
    Dispatchers.Default.dispatch(EmptyCoroutineContext) { complete(Unit) }
}
