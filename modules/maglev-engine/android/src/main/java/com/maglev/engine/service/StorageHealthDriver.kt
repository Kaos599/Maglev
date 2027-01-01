package com.maglev.engine.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Environment
import android.os.StatFs
import android.util.Log
import androidx.core.content.ContextCompat
import com.maglev.engine.EngineHost
import com.maglev.engine.storage.GalleryHide
import com.maglev.engine.storage.StorageManager
import kotlinx.coroutines.launch
import java.io.File

/**
 * Android side of the storage health decisions and the background error notice.
 * [onTelemetry] runs on every poll. The media receiver is registered only while the service runs.
 * Decisions live in [StorageHealth] and [ErrorNotice].
 */
object StorageHealthDriver {
    private const val TAG = "MaglevStorageHealth"

    @Volatile private var latest: List<HealthTorrent> = emptyList()
    @Volatile private var receiver: BroadcastReceiver? = null
    private val lock = Any()
    private var lastFreePollAt = 0L
    private var lastMountCheckAt = 0L
    private const val MOUNT_CHECK_MS = 10_000L
    private var shownFull = -1
    private var shownGone = -1
    private val seenState = HashMap<String, String?>()

    /** Registers the volume receiver. ACTION_MEDIA_* are broadcast with a `file:` data URI, so the filter needs scheme "file". */
    fun start(context: Context) {
        // A card that came back while no receiver was registered is caught by the next poll's mount check.
        synchronized(lock) { lastMountCheckAt = 0L }
        if (receiver != null) return
        val c = context.applicationContext
        val rcv = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context, intent: Intent) {
                onMedia(ctx, intent.action, intent.data?.path)
            }
        }
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_MEDIA_UNMOUNTED)
            addAction(Intent.ACTION_MEDIA_EJECT)
            addAction(Intent.ACTION_MEDIA_MOUNTED)
            addDataScheme("file")
        }
        try {
            ContextCompat.registerReceiver(c, rcv, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
            receiver = rcv
        } catch (e: Exception) {
            Log.w(TAG, "media receiver not registered: ${e.message}")
        }
    }

    fun stop(context: Context) {
        val rcv = receiver ?: return
        receiver = null
        try {
            context.applicationContext.unregisterReceiver(rcv)
        } catch (_: Exception) {
        }
    }

    /** A removable destination may have been absent when access was granted. Run off the main thread. */
    internal fun refreshDestination(c: Context) {
        if (StorageManager.adoptAllFilesAccess(c)) {
            GalleryHide.apply(c)
            EngineHost.emitStorageStatus(probeTypes = true)
        }
    }

    private fun onMedia(c: Context, action: String?, volumeRoot: String?) {
        if (action == Intent.ACTION_MEDIA_MOUNTED) EngineHost.scope.launch { refreshDestination(c) }
        val torrents = latest
        val ids = when (action) {
            Intent.ACTION_MEDIA_UNMOUNTED, Intent.ACTION_MEDIA_EJECT -> StorageHealth.unmountTargets(torrents, volumeRoot)
            Intent.ACTION_MEDIA_MOUNTED -> StorageHealth.mountTargets(torrents, volumeRoot)
            else -> emptyList()
        }
        if (ids.isEmpty()) return
        val tag = if (action == Intent.ACTION_MEDIA_MOUNTED) "" else StorageHealth.UNAVAILABLE
        EngineHost.scope.launch { ids.forEach { EngineHost.setHealth(it, tag) } }
    }

    /** Called from the poll thread with the raw snapshot maps (snake_case). */
    fun onTelemetry(c: Context, raw: List<Map<String, Any?>>) {
        val torrents = raw.mapNotNull { HealthTorrent.from(it) }
        latest = torrents
        notifyErrors(c, torrents)
        syncNotifications(c, torrents)
        pollFreeSpace(torrents)
        recheckMounts(torrents)
        guardReserve(c)
    }

    @Volatile private var reserveBlocked = false
    private var lastGuardAt = 0L
    private var guardInFlight = false

    /** Install a new reserve hold before publishing capacity. Clear it after publishing the fresh reading. */
    private fun guardReserve(c: Context) {
        val now = android.os.SystemClock.elapsedRealtime()
        synchronized(lock) {
            if (guardInFlight || (lastGuardAt != 0L && now - lastGuardAt < StorageGuard.POLL_MS)) return
            lastGuardAt = now
            guardInFlight = true
        }
        EngineHost.ioScope.launch {
            try {
                val next = spaceOf(c.filesDir.absolutePath)?.let { (free, total) -> StorageGuard.next(reserveBlocked, free, total) }
                if (next == true && !reserveBlocked) {
                    reserveBlocked = true
                    EngineHost.setStorageReserveBlocked(true)
                }
                val fs = EngineHost.refreshTargetSpace()
                if (next == false && reserveBlocked && fs["ok"] == true) {
                    reserveBlocked = false
                    EngineHost.setStorageReserveBlocked(false)
                }
            } finally {
                synchronized(lock) { guardInFlight = false }
            }
        }
    }

    /** One notification on the edge into ERROR while the app is not in front. */
    private fun notifyErrors(c: Context, torrents: List<HealthTorrent>) {
        val inFront = NoticeGate.appInFront(c)
        val fire = ArrayList<HealthTorrent>()
        synchronized(seenState) {
            for (t in torrents) {
                if (ErrorNotice.shouldNotify(seenState[t.id], t.state, seenState.containsKey(t.id), inFront)) fire.add(t)
                seenState[t.id] = t.state
            }
            seenState.keys.retainAll(torrents.map { it.id }.toSet())
        }
        fire.forEach { Notifications.notifyTorrentError(c, it.id, ErrorNotice.title(it.name, it.errorCode)) }
    }

    /**
     * Needs you notices, posted when the count changes and cancelled at 0. Posted even while Transfers is on screen:
     * storage full and a removed SD card can stop downloads, so these notices must reach the person when the held rows
     * are filtered out or scrolled away.
     */
    private fun syncNotifications(c: Context, torrents: List<HealthTorrent>) {
        val full = StorageHealth.countPaused(torrents, StorageHealth.FULL)
        val gone = StorageHealth.countGone(torrents)
        if (full != shownFull) {
            shownFull = full
            if (full > 0) Notifications.notifyStorage(c, Notifications.ID_STORAGE_FULL, StorageHealth.fullTitle(full))
            else Notifications.cancel(c, Notifications.ID_STORAGE_FULL)
        }
        if (gone != shownGone) {
            shownGone = gone
            if (gone > 0) Notifications.notifyStorage(c, Notifications.ID_SD_REMOVED, StorageHealth.removedTitle(gone))
            else Notifications.cancel(c, Notifications.ID_SD_REMOVED)
        }
    }

    /**
     * Every 60 s while any torrent is storage_full: clear the tag where the folder has room again, by the engine's
     * resume rule (the reserve left over after the torrent, [StorageHealth.hasRoom]), so a torrent let go here is
     * not paused again by the guard, and one whose Resume was refused for room goes on once that room is back.
     */
    private fun pollFreeSpace(torrents: List<HealthTorrent>) {
        if (torrents.none { it.health == StorageHealth.FULL }) return
        val now = android.os.SystemClock.elapsedRealtime()
        synchronized(lock) {
            if (lastFreePollAt != 0L && now - lastFreePollAt < StorageHealth.POLL_MS) return
            lastFreePollAt = now
        }
        EngineHost.ioScope.launch {
            val fs = EngineHost.refreshTargetSpace()
            if (fs["ok"] != true) return@launch
            val ids = StorageHealth.recoveryTargets(torrents, reserveBlocked, targetFree = { id, folder -> targetFor(id, folder, fs) }) { spaceOf(it) }
            if (ids.isNotEmpty()) EngineHost.scope.launch { ids.forEach { EngineHost.setHealth(it, "") } }
        }
    }

    /** The access to all files was just given: held torrents are looked at on the next poll. */
    fun accessGiven() = synchronized(lock) { lastMountCheckAt = 0L }

    /**
     * True when Android takes new files in [folder] again. The folder itself may be gone: letting the torrent go then ends
     * in the engine's own answer about missing files, and holding it would never end.
     */
    private fun accessBack(folder: String): Boolean = try {
        Environment.getExternalStorageState(File(folder)) in setOf(Environment.MEDIA_MOUNTED, Environment.MEDIA_MOUNTED_READ_ONLY) &&
            // Where nobody can give the access, waiting for it would never end: the torrent runs and says what is wrong.
            !(EngineHost.allFilesOff() && com.maglev.engine.storage.AllFilesAccess.closed(folder))
    } catch (_: Exception) {
        false
    }

    /** At most every 10 s while any torrent is storage_unavailable: clear the tag where the card is back. */
    private fun recheckMounts(torrents: List<HealthTorrent>) {
        if (torrents.none { it.health == StorageHealth.UNAVAILABLE }) return
        val now = android.os.SystemClock.elapsedRealtime()
        synchronized(lock) {
            if (lastMountCheckAt != 0L && now - lastMountCheckAt < MOUNT_CHECK_MS) return
            lastMountCheckAt = now
        }
        EngineHost.ioScope.launch {
            val ids = StorageHealth.remountTargets(torrents, ::accessBack, ::folderMounted)
            if (ids.isNotEmpty()) EngineHost.scope.launch { ids.forEach { EngineHost.setHealth(it, "") } }
        }
    }

    /**
     * True when the volume that holds [folder] is mounted and the folder is there. A removed card's path belongs
     * to no volume, so Android reports it as unknown; an unknown volume counts only when the folder exists.
     */
    fun folderMounted(folder: String): Boolean = try {
        val f = File(folder)
        when (Environment.getExternalStorageState(f)) {
            Environment.MEDIA_MOUNTED, Environment.MEDIA_MOUNTED_READ_ONLY -> f.isDirectory
            Environment.MEDIA_UNKNOWN -> f.isDirectory
            else -> false
        }
    } catch (_: Exception) {
        false
    }

    /**
     * True when what is left of the torrent leaves the storage guard's reserve free on [folder]'s volume
     * ([StorageHealth.hasRoom], the engine's resume rule). False when unknown.
     */
    fun hasRoomFor(id: String, folder: String?, includedBytes: Long, progressBytes: Long): Boolean {
        val fs = EngineHost.freeSpace()
        if (folder == null) return false
        val (free, total) = spaceOf(folder) ?: return false
        return StorageHealth.hasRoom(free, total, includedBytes, progressBytes, reserveBlocked, targetFor(id, folder, fs))
    }

    /** The SAF target's free bytes when [fs] (from [EngineHost.freeSpace]) is in staging mode and could read it, else null. */
    private fun stagingTargetFree(fs: Map<String, Any?>): Long? =
        if (fs["ok"] == true && fs["mode"] == "staging") (fs["targetFreeBytes"] as? Number)?.toLong() else null

    /** Keep the copy volume separate. A picked folder never inherits the default reading. */
    private fun targetFor(id: String, folder: String, fs: Map<String, Any?>): Long? {
        EngineHost.pickedTargetFree(id, folder)?.let { return it }
        return if (StorageHealth.onVolume(folder, fs["path"] as? String)) stagingTargetFree(fs) else null
    }

    /** Free and total bytes of the nearest existing parent of [folder], or null when they cannot be read. */
    private fun spaceOf(folder: String): Pair<Long, Long>? = try {
        var f: File? = File(folder)
        while (f != null && !f.exists()) f = f.parentFile
        f?.let { StatFs(it.path).let { st -> st.availableBytes to st.totalBytes } }
    } catch (_: Exception) {
        null
    }
}
