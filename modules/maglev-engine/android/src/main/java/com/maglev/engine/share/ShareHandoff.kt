package com.maglev.engine.share

import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import com.maglev.engine.permissions.PermissionHelper
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/**
 * Carries every link or route that opens a page in the app (a share, a magnet or .torrent from another app, a
 * notification tap, the Quick Settings tile) to the app's JS without making it the start intent of the task. A start
 * intent is replayed whenever Android rebuilds the task (the process died, or the app was updated), which reopened pages
 * the user had already dealt with, and a restored task reports its original intent even after a newer start. A link kept
 * here is read once and then gone, and the app is always started with the plain launcher intent.
 *
 * It lives in SharedPreferences, not in memory, so it survives the process dying between the card and JS reading it.
 * The card and the module run in the same process, so one lock makes [take] read and clear in a single step.
 */
object ShareHandoff {
    /**
     * The app hands back the link it was given last: the access went away before its page could open. It is still first in the
     * queue, so it is not added again, and it must not count as shown.
     */
    internal fun isReturned(handedOut: String?, link: String): Boolean = handedOut == link

    /** A share that was never opened must not pop up later. */
    const val MAX_AGE_MS = 10 * 60 * 1000L

    /** While the app runs a share is taken at once, so anything older than this is not what the user just did. */
    const val WARM_MAX_AGE_MS = 60 * 1000L

    /** Extra on the card's intent: open this maglev:// route in the app through the store (see [routeIntent]). */
    const val EXTRA_OPEN_ROUTE = "com.maglev.engine.share.OPEN_ROUTE"

    /** Most files one hand-off keeps. */
    const val MAX_FILES = 50

    private const val FILE = "maglev_share_handoff"
    private const val KEY_LINK = "link"
    private const val KEY_AT = "at"
    private const val KEY_TRUSTED = "trusted"
    /** What waits for Android's access to all files, in a file of its own so that clearing the one slot never touches it. */
    private const val HELD_FILE = "maglev_held_links"
    private const val KEY_QUEUE = "queue"
    private const val REPICK_PREFIX = "maglev-internal-repick:"

    private const val COPY_DIR = "share-handoff"
    private const val MAX_COPY_BYTES = 10 * 1024 * 1024
    private const val COPY_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000L
    private val TORRENT_TYPES = setOf("application/x-bittorrent", "application/x-torrent")

    /**
     * The routes Maglev's own taps may open through the card. The card is exported, so nothing else is accepted.
     * `browser?url=` is a video job's "Open in Maglev's browser"; any app can already open that route in the app itself
     * (the maglev:// scheme), and the app sends it through the same refusals a tapped link gets.
     */
    private val ROUTES = Regex("^maglev://(from/(tile|notification)|free-space|settings/(updates|storage)|torrent/[^/?#\\s]+|debrid/[^/?#\\s]+|(add-torrent|search|choose-videos|download-options|browser)\\?\\S*)$")

    private val lock = Any()
    private val writeGuard = HandoffWriteGuard()
    private val hold = HandoffHold()

    /** True once something may be waiting, false once the store is known empty, null when this process has not looked yet. */
    @Volatile private var waiting: Boolean? = null

    /** True for a route [routeIntent] may carry. */
    fun allowedRoute(route: String): Boolean = ROUTES.matches(route)

    /**
     * An intent for the card that opens [route] in the app. The route is also the intent's data, because PendingIntents
     * that differ only in their extras would be treated as the same one.
     */
    fun routeIntent(context: Context, route: String): Intent =
        Intent(context, QuickShareActivity::class.java)
            .setData(Uri.parse(route))
            .putExtra(EXTRA_OPEN_ROUTE, route)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    /**
     * Stores [link], replacing whatever is still waiting: the newest thing is the one to show. While the access to all
     * files is off nothing is replaced: it joins the queue ([AccessHold]). [trustedUrl] is a link the card vouches for (a
     * video site the user shared); it is marked as trusted when the entry is taken. False when it could not be saved.
     */
    fun put(context: Context, link: String, trustedUrl: String? = null): Boolean {
        if (link.startsWith(REPICK_PREFIX, ignoreCase = true) ||
            link == "/add-torrent?repick=queue" || link == "/add-torrent?repick=download") return false
        return if (PermissionHelper.allFilesOff(context)) enqueue(context, link, trustedUrl) else store(context, link, trustedUrl)
    }

    /** Only the card can put this command; ordinary incoming links cannot use the reserved prefix. */
    fun putTorrentRepick(context: Context, queued: Boolean): Boolean {
        val command = REPICK_PREFIX + if (queued) "queue" else "download"
        return if (PermissionHelper.allFilesOff(context)) enqueue(context, command, null) else store(context, command, null)
    }

    private fun enqueue(context: Context, link: String, trustedUrl: String?): Boolean {
        var full = false
        val saved = synchronized(lock) {
            try {
                // What was in the slot came first.
                carryOver(context)
                val items = readQueue(context)
                val last = items.lastOrNull()?.link
                val item = AccessHold.Item(link, trustedUrl)
                val returned = items.isNotEmpty() && isReturned(handedOut, link)
                if (returned) handedOut = null
                if (returned) true else when (AccessHold.next(items.map { it.link }, link)) {
                    AccessHold.Next.KEEP -> true
                    AccessHold.Next.APPEND -> writeQueue(context, items + item)
                    AccessHold.Next.ADD_TO_LIST ->
                        LinkShare.append(context, last!!.removePrefix(AccessHold.LIST), link) || writeQueue(context, items + item)
                    AccessHold.Next.START_LIST -> {
                        val list = LinkShare.put(context, last + "\n" + link)
                        writeQueue(context, if (list == null) items + item else items.dropLast(1) + AccessHold.Item(AccessHold.LIST + list))
                    }
                    AccessHold.Next.FULL -> { full = true; true }
                }
            } catch (_: Exception) {
                false
            }
        }
        // Said here, so that every way in says it. The app still opens, on the question.
        if (full) toast(context, QuickShareText.HELD_FULL)
        if (saved) MaglevQuickShareModule.notifyWaiting()
        return saved
    }

    private fun toast(context: Context, text: String) {
        val app = context.applicationContext
        Handler(Looper.getMainLooper()).post { Toast.makeText(app, text, Toast.LENGTH_LONG).show() }
    }

    private fun readQueue(context: Context): List<AccessHold.Item> {
        val text = context.applicationContext.getSharedPreferences(HELD_FILE, Context.MODE_PRIVATE).getString(KEY_QUEUE, null)
            ?: return emptyList()
        return try {
            val array = JSONArray(text)
            (0 until array.length()).map { i ->
                val entry = array.getJSONObject(i)
                AccessHold.Item(entry.getString(KEY_LINK), if (entry.isNull(KEY_TRUSTED)) null else entry.getString(KEY_TRUSTED))
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun writeQueue(context: Context, items: List<AccessHold.Item>): Boolean {
        val array = JSONArray()
        items.forEach { array.put(JSONObject().put(KEY_LINK, it.link).put(KEY_TRUSTED, it.trusted)) }
        return context.applicationContext.getSharedPreferences(HELD_FILE, Context.MODE_PRIVATE).edit()
            .putString(KEY_QUEUE, array.toString()).commit()
    }

    /**
     * Moves a link still in the slot to the queue, where it has no time limit. It was stored while the access was on and
     * not opened before the access was taken away, so its ten minutes must not end it. Call with [lock] held.
     */
    private fun carryOver(context: Context) {
        if (!writeGuard.canTake()) return
        val prefs = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
        val link = prefs.getString(KEY_LINK, null) ?: return
        // One that ran out of time while the access was on, in an earlier version too, has not become newer by the access going.
        val entry = HandoffEntry(link, prefs.getLong(KEY_AT, 0L), null, MAX_AGE_MS)
        if (!entry.copy(kept = hold.covers(entry)).isFresh(System.currentTimeMillis())) {
            hold.forget()
            writeGuard.invalidate { clearPending(prefs) }
            waiting = false
            return
        }
        val items = readQueue(context)
        if (items.none { it.link == link } && !writeQueue(context, items + AccessHold.Item(link, prefs.getString(KEY_TRUSTED, null)))) return
        writeGuard.forgetPendingTake()
        hold.forget()
        writeGuard.invalidate { clearPending(prefs) }
        waiting = false
    }

    /** Every link not yet opened. Whatever they name (a kept .torrent, a list of links) must stay on disk. */
    fun heldLinks(context: Context): List<String> = synchronized(lock) {
        try {
            val slot = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(KEY_LINK, null)
            readQueue(context).map { it.link } + listOfNotNull(slot)
        } catch (_: Exception) {
            emptyList()
        }
    }

    /** What [takeHeld] handed out last in this process. It is still first in the queue on disk. */
    private var handedOut: String? = null

    /**
     * The next link that waited for the access. Called each time Transfers is in front, so the page of the one before was
     * on the screen, and only now that one leaves the disk. Null while the access is off, when none waits, and while the
     * slot holds a newer link that the app is about to open.
     */
    fun takeHeld(context: Context): String? {
        if (PermissionHelper.allFilesOff(context)) return null
        synchronized(lock) {
            return try {
                val all = readQueue(context)
                val waits = AccessHold.afterShown(all, handedOut)
                // Not taken off the disk, it would open twice in a row. The next look tries again. The queue in memory,
                // which a failed save has already changed, is put back.
                if (waits !== all && !writeQueue(context, waits)) {
                    writeQueue(context, all)
                    return null
                }
                handedOut = null
                val slot = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(KEY_LINK, null)
                if (slot != null && writeGuard.canTake()) return null
                val head = AccessHold.pop(waits).first ?: return null
                handedOut = head.link
                head.trusted?.let { TrustedShare.record(it) }
                head.link
            } catch (_: Exception) {
                null
            }
        }
    }

    /** Change an existing field on every clear, including a retry after a failed in-memory clear. */
    private fun clearPending(prefs: SharedPreferences): Boolean {
        val next = nextHandoffClearStamp(prefs.getLong(KEY_AT, 0L))
        return prefs.edit().clear().putLong(KEY_AT, next).commit()
    }

    private fun store(context: Context, link: String, trustedUrl: String?): Boolean {
        val committed = synchronized(lock) {
            writeGuard.forgetPendingTake()
            hold.forget()
            val committed = try {
                val prefs = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
                writeGuard.replace({ clearPending(prefs) }) {
                    prefs.edit().putString(KEY_LINK, link)
                        .putLong(KEY_AT, System.currentTimeMillis())
                        .putString(KEY_TRUSTED, trustedUrl).commit()
                }
            } catch (_: Exception) {
                writeGuard.record(false)
                false
            }
            waiting = committed
            committed
        }
        // A running app is told so it need not wait for an app-state change (split-screen keeps it resumed).
        if (committed) MaglevQuickShareModule.notifyWaiting()
        return committed
    }

    /**
     * The waiting link, once. It is cleared whether or not it was still fresh. Null when there is none. A start-up take
     * always reads the disk, accepts an entry up to [MAX_AGE_MS] old and is the only place old copies are swept. A warm
     * take (while the app runs) accepts only [WARM_MAX_AGE_MS], or any age for a link the app asked to [keep], and does no
     * disk work when the store is known empty. While the access to all files is off nothing is handed out.
     */
    fun take(context: Context, startUp: Boolean): String? {
        if (startUp) sweepCopies(context, heldLinks(context))
        if (PermissionHelper.allFilesOff(context)) {
            synchronized(lock) { carryOver(context) }
            return null
        }
        synchronized(lock) {
            if (!writeGuard.canTake() && !writeGuard.hasPendingTake()) return null
            if (!startUp && waiting == false) return null
            val prefs = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
            val candidate = if (writeGuard.hasPendingTake()) null else prefs.getString(KEY_LINK, null)?.let {
                // Keep the first take's expiry across a failed removal and a later warm resume.
                HandoffEntry(it, prefs.getLong(KEY_AT, 0L), prefs.getString(KEY_TRUSTED, null),
                    if (startUp) MAX_AGE_MS else WARM_MAX_AGE_MS)
            }?.let { it.copy(kept = hold.covers(it)) }
            hold.forget()
            val entry = writeGuard.take(candidate) { clearPending(prefs) }
            waiting = writeGuard.hasPendingTake()
            if (entry == null || !entry.isFresh(System.currentTimeMillis())) return null
            if (entry.trusted != null) TrustedShare.record(entry.trusted)
            return entry.link
        }
    }

    /**
     * The app sees the waiting link but can't open it until the downloader has started. The one-minute limit is for a
     * running app that takes a link at once, so from here the link waits until a [take], a [drop] or a newer [put]. A
     * link already past the start-up limit stays past it. While the access to all files is off the link moves to the queue.
     */
    fun keep(context: Context) {
        if (PermissionHelper.allFilesOff(context)) {
            synchronized(lock) { carryOver(context) }
            return
        }
        synchronized(lock) {
            if (waiting == false || !writeGuard.canTake()) return
            val prefs = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
            val link = prefs.getString(KEY_LINK, null)
            waiting = link != null || writeGuard.hasPendingTake()
            if (link != null) hold.keep(HandoffEntry(link, prefs.getLong(KEY_AT, 0L), null, MAX_AGE_MS), System.currentTimeMillis())
        }
    }

    /**
     * Clears the waiting entry without reading it, and without marking anything as trusted. For a link that reached the
     * app another way and is newer. Does no disk work when the store is known empty.
     */
    fun drop(context: Context) {
        synchronized(lock) {
            writeGuard.forgetPendingTake()
            hold.forget()
            if (waiting == false && writeGuard.canTake()) return
            writeGuard.invalidate {
                clearPending(context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE))
            }
            waiting = false
        }
    }

    /**
     * Copies a local .torrent (content:// or file://) into Maglev's own files while the caller still holds the read
     * grant, and returns a file:// URI for the copy. Only a .torrent of at most 10 MB is kept: its name ends in .torrent
     * or its type is a torrent type ([hintType] is the type the sender declared), and it starts with a bencoded
     * dictionary ('d'). It is named by a hash of its content, so the same file is kept once, and an existing copy is
     * touched so the sweep does not remove it. Null when it cannot be read or is not one. Blocking: call from a worker.
     */
    fun keepLocalTorrent(context: Context, source: String, hintType: String?): String? {
        val uri = Uri.parse(source)
        val type = (try { context.contentResolver.getType(uri) } catch (e: Exception) { null }) ?: hintType
        val named = (QuickShareAdd.fileName(context, source) ?: uri.lastPathSegment ?: "").endsWith(".torrent", ignoreCase = true)
        val torrentType = type != null && type.lowercase() in TORRENT_TYPES
        if (!named && !torrentType) return null
        // Not in the cache, which Android may empty while the file still waits for the access to all files.
        val dir = File(context.noBackupFilesDir, COPY_DIR)
        val tmp = File(dir, "tmp-${System.nanoTime()}")
        return try {
            dir.mkdirs()
            val digest = MessageDigest.getInstance("SHA-256")
            var total = 0L
            var first = -1
            val input = context.contentResolver.openInputStream(uri) ?: return null
            input.use { ins ->
                tmp.outputStream().use { out ->
                    val buf = ByteArray(16 * 1024)
                    while (true) {
                        val n = ins.read(buf)
                        if (n < 0) break
                        if (n == 0) continue
                        if (first < 0) first = buf[0].toInt()
                        total += n
                        if (total > MAX_COPY_BYTES) return null
                        digest.update(buf, 0, n)
                        out.write(buf, 0, n)
                    }
                }
            }
            if (total == 0L || first != 'd'.code) return null
            val name = digest.digest().joinToString("") { "%02x".format(it) } + ".torrent"
            val kept = File(dir, name)
            if (kept.exists()) kept.setLastModified(System.currentTimeMillis())
            else if (!tmp.renameTo(kept)) return null
            "file://" + kept.absolutePath
        } catch (e: Exception) {
            null
        } finally {
            tmp.delete() // already moved on success
        }
    }

    /** Deletes kept copies older than two days, so the cache does not fill with files that were never opened. */
    private fun sweepCopies(context: Context, held: List<String>) {
        try {
            val cutoff = System.currentTimeMillis() - COPY_MAX_AGE_MS
            // Earlier versions kept them in the cache.
            for (root in listOf(context.noBackupFilesDir, context.cacheDir)) File(root, COPY_DIR).listFiles()?.forEach {
                if (it.lastModified() < cutoff && held.none { link -> link.contains(it.name) }) it.delete()
            }
        } catch (e: Exception) {
            // The next start tries again.
        }
    }
}
