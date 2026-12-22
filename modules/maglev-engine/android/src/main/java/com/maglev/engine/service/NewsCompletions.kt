package com.maglev.engine.service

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
internal class CopyOwners {
    class Work(val key: String, val snapshot: NewsCompletions.Snapshot?) {
        @Volatile var retired = false
        @Volatile var deleteTarget = false
    }

    private var epoch = Any()
    private val active = java.util.concurrent.ConcurrentHashMap<String, Work>()

    // These reads also run during a receipt poll. Never take the marker lock under the receipt lock.
    operator fun contains(key: String) = active.containsKey(key)
    fun isNotEmpty() = active.isNotEmpty()

    /** Keep local admission outside a successful delete and its marker retirement,
     * even when the caller has no queue lock. No network or provider work here. */
    @Synchronized fun <T> changeRows(block: () -> T): T = block()

    @Synchronized fun snapshot(): Any = epoch

    @Synchronized fun start(poll: Any, key: String, snapshot: NewsCompletions.Snapshot?): Work? {
        if (epoch !== poll || key in this) return null
        return Work(key, snapshot).also { active[key] = it }
    }

    @Synchronized fun commit(work: Work, install: () -> Unit): Boolean {
        if (work.retired || active[work.key] !== work) return false
        install()
        return true
    }

    @Synchronized fun retire(key: String, delete: Boolean, clear: () -> Unit) {
        epoch = Any()
        active[key]?.let {
            if (!it.retired) it.deleteTarget = delete
            it.retired = true
        }
        clear()
    }

    @Synchronized fun finish(work: Work) {
        active.remove(work.key, work)
    }
}
