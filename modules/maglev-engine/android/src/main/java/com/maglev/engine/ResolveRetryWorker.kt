package com.maglev.engine

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.SystemClock
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.maglev.engine.service.BackgroundStart
import com.maglev.engine.service.MaglevTorrentService
import java.util.concurrent.TimeUnit

/**
 * Every hour, with a network, clear `no_peers` so the 10 minute resolve window starts again.
 * Enqueued while any torrent has `health = no_peers`, cancelled when none has.
 */
class ResolveRetryWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        ResolveRetry.retryNow(applicationContext)
        return Result.success()
    }
}

object ResolveRetry {
    private const val TAG = "MaglevResolveRetry"
    const val UNIQUE = "maglev-resolve-retry"
    private const val NETWORK_DEBOUNCE_MS = 30_000L

    @Volatile private var enqueued: Boolean? = null
    private var callback: ConnectivityManager.NetworkCallback? = null
    private var lastNetworkRetryAt = 0L

    /** Called on every telemetry tick. Acts only when the "any no_peers" state changes. */
    fun sync(c: Context, anyNoPeers: Boolean) {
        if (enqueued == anyNoPeers) return
        enqueued = anyNoPeers
        try {
            val wm = WorkManager.getInstance(c)
            if (anyNoPeers) {
                // Periodic work has a 15 minute minimum interval, 1 hour is above it. Without the delay WorkManager runs it
                // as soon as it is set, so a torrent that had just given up was cleared at once, looked for ten minutes
                // more, gave up again, and never stopped.
                val req = PeriodicWorkRequest.Builder(ResolveRetryWorker::class.java, 1, TimeUnit.HOURS)
                    .setInitialDelay(1, TimeUnit.HOURS)
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .build()
                // KEEP: a new process that finds it already set leaves its time alone.
                wm.enqueueUniquePeriodicWork(UNIQUE, ExistingPeriodicWorkPolicy.KEEP, req)
            } else {
                wm.cancelUniqueWork(UNIQUE)
            }
        } catch (e: Exception) {
            Log.w(TAG, "could not update resolve retry work: ${e.message}")
            enqueued = null
        }
        watchNetwork(c, anyNoPeers)
    }

    /**
     * One retry when a validated network is gained, or replaces another, while any torrent is no_peers. Lives as long as this process
     * does: with the app closed and the process gone, the hourly worker is the fallback.
     */
    private fun watchNetwork(c: Context, on: Boolean) {
        val cm = c.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        synchronized(this) {
            if (!on) {
                callback?.let { try { cm.unregisterNetworkCallback(it) } catch (_: Exception) {} }
                callback = null
                return
            }
            if (callback != null) return
            // Android reports the network the phone already has as soon as the callback registers. The torrents gave up on
            // that network, so it is not a gained one: counted as one, it cleared no_peers at once, every time.
            val current = try {
                cm.activeNetwork?.takeIf { cm.getNetworkCapabilities(it)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true }
            } catch (_: Exception) {
                null
            }
            val cb = object : ConnectivityManager.NetworkCallback() {
                private var validated: Network? = current
                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                    val ok = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                    val gained = ok && validated != network
                    if (ok) validated = network else if (validated == network) validated = null
                    val now = SystemClock.elapsedRealtime()
                    if (gained && now - lastNetworkRetryAt > NETWORK_DEBOUNCE_MS) {
                        lastNetworkRetryAt = now
                        retryNow(c)
                    }
                }

                override fun onLost(network: Network) {
                    // The old network's loss can be reported after the new one is up.
                    if (validated == network) validated = null
                }
            }
            try {
                cm.registerDefaultNetworkCallback(cb)
                callback = cb
            } catch (e: Exception) {
                Log.w(TAG, "network callback not registered: ${e.message}")
            }
        }
    }

    /**
     * Clears every no_peers tag. With the service up the engine is running, so it is a direct call. Otherwise the
     * service is started headless; if that is refused (background-start rule) the engine is started in this process.
     */
    fun retryNow(c: Context) {
        EngineHost.attach(c)
        if (MaglevTorrentService.instance != null) {
            EngineHost.resolveRetry()
        } else if (!BackgroundStart.start(c, MaglevTorrentService.ACTION_RESOLVE_RETRY)) {
            EngineHost.resolveRetry()
        }
    }
}
