package com.maglev.engine.storage

import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** One writer for the marker ownership journal. A queued pass reads the latest settings and folder. */
internal class GalleryMaintenance {
    private val worker = ThreadPoolExecutor(
        1, 1, 30, TimeUnit.SECONDS, ArrayBlockingQueue(1),
        { task -> Thread(task, "Maglev gallery").apply { isDaemon = true } },
        // While a pass is queued, further requests need no extra work.
        ThreadPoolExecutor.DiscardPolicy(),
    ).apply { allowCoreThreadTimeOut(true) }

    fun request(update: () -> Unit) = worker.execute(update)
}

/** Only destination changes and publication share the lock. All storage probes run outside it. */
internal class DestinationStatus<T> {
    class Request(val generation: Any, val order: Long)

    private var started = 0L
    private var published = 0L
    private var generation = Any()
    private var latest: T? = null

    @Synchronized fun begin() = Request(generation, ++started)

    /** Even reselecting the same URI can restore a previously lost grant. */
    @Synchronized fun change(save: () -> Unit) {
        save()
        generation = Any()
        latest = null
    }

    /** An obsolete caller can read a newer result but cannot cache or emit its own. */
    @Synchronized fun publish(owner: Request, value: T, commit: () -> Unit): T? {
        // A pending refresh may still stall. Supersede a result only once a newer one has landed.
        if (owner.generation !== generation || owner.order <= published) return latest
        published = owner.order
        latest = value
        commit()
        return value
    }
}
