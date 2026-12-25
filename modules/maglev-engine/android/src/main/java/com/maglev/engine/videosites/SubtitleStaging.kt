package com.maglev.engine.videosites

import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.util.Log
import androidx.documentfile.provider.DocumentFile
import com.maglev.engine.EngineHost
import com.maglev.engine.storage.SafStorageManager
import com.maglev.engine.storage.StorageManager
import com.maglev.engine.subtitles.SubtitleException
import com.maglev.engine.subtitles.SubtitleFiles
import kotlinx.coroutines.launch
import java.io.File
import java.security.MessageDigest

/**
 * The site's subtitles for one video download (Download options' "Save subtitles").
 *
 * They are fetched right after the download is added, because the read's subtitle links expire. The files wait in
 * `files/subs-staging/<downloadId>/` and are written next to the video, under its final name, when the video finishes,
 * so a renamed video (" (1)") gets matching subtitle names and a SAF folder gets them like the video. Removing the
 * download deletes the folder. A failure never touches the video: the finished notice says so instead.
 *
 * One lock ([lock]) guards a folder's state (`fetching`, `failed`, `partial` or ready). Each function below is one model
 * step: [start] adds the folder, marks it fetching and reserves its fetch, the fetch's end writes `failed`/`partial` or
 * clears `fetching`, [place] puts ready files next to a finished video (all under the lock, so a [discard] can't land
 * in the middle of the writes), and [discard] removes the folder (a late fetch then finds it gone and stops).
 *
 * The `.fetching` marker is on disk, but the fetch itself lives in this process only: [fetching] says which ones are
 * really running. A marker with no running fetch (the app was killed mid-fetch) counts as a failed fetch.
 */
object SubtitleStaging {
    private const val TAG = "SubtitleStaging"
    private const val FETCHING = ".fetching"
    private const val FAILED = ".failed"
    private const val PARTIAL = ".partial"
    private const val FILES = "files"

    /** Shown on the finished notice when the video was saved but its subtitles were not. */
    const val TROUBLE_NOTE = "Saved the video. Couldn't get the subtitles."

    /** Shown when only some of the asked-for languages came. */
    const val PARTIAL_NOTE = "Saved the video. Couldn't get all the subtitles."

    /** An unclaimed folder (its download is gone from the list) older than this is swept. */
    private const val SWEEP_AFTER_MS = 7L * 24 * 60 * 60 * 1000

    private val lock = Any()
    /** Download ids being written out right now. Guarded by [lock]. */
    private val placing = HashSet<String>()
    /** Download ids whose fetch is running in this process. A `.fetching` marker of any other id is a fetch that died. Guarded by [lock]. */
    private val fetching = HashSet<String>()

    private fun root(context: Context) = File(context.filesDir, "subs-staging")
    private fun dir(context: Context, id: String) = File(root(context), id)
    private fun holderOf(id: String) = "subs-$id"

    /**
     * Starts the fetch for [downloadId] and returns at once. [languages] are the site's own codes, as the read listed them.
     * [signIn] is `auto` (the default) or `off`: the fetch uses your account only when the site asks and is listed.
     */
    fun start(context: Context, url: String, languages: List<String>, downloadId: String, signIn: String? = null) {
        if (languages.isEmpty() || !downloadId.matches(Regex("[A-Za-z0-9_-]+"))) return
        val holder = holderOf(downloadId)
        // The reservation is made under the same lock as the folder, so a discard can't land between them and leave a fetch
        // that nobody can cancel (discard takes [lock] first too).
        synchronized(lock) {
            val d = dir(context, downloadId)
            d.mkdirs()
            File(d, FETCHING).writeText("")
            fetching += downloadId
            VideoSites.reserve(holder)
        }
        EngineHost.ioScope.launch {
            val got = try {
                VideoSites.fetchSubtitles(context, url, languages, File(dir(context, downloadId), FILES), holder, signIn)
            } catch (t: Throwable) {
                // The code only: yt-dlp's own text can hold the cookies of a read with your account.
                Log.w(TAG, "subtitles fetch ended: ${(t as? VideoSites.VideoSitesException)?.code ?: t.javaClass.simpleName}")
                emptyList()
            }
            synchronized(lock) {
                fetching -= downloadId
                val d = dir(context, downloadId)
                // Discarded while fetching (the download was removed): leave nothing behind.
                if (!d.isDirectory) return@synchronized
                File(d, FETCHING).delete()
                // yt-dlp wrote "sub.<language>.<ext>": a language that has no file is one the site didn't give.
                val missing = languages.any { lang -> got.none { it.name.startsWith("sub.$lang.") } }
                when {
                    got.isEmpty() -> File(d, FAILED).writeText("")
                    missing -> File(d, PARTIAL).writeText("")
                }
            }
        }
    }

    /** True when subtitles were asked for with download [id] and are still staged (fetching, fetched or failed). */
    fun isStaged(context: Context, id: String): Boolean = id.matches(SAFE_ID) && dir(context, id).isDirectory

    /**
     * The fetched subtitle files of download [id], for putting into the video while it is joined (see VideoEmbed). A
     * fetch still running in this process is waited for, at most [waitMs] and only while [stillWanted] (false once the
     * download is removed; then none are given). The files stay staged: they are still written
     * next to the video when it finishes, since players differ in which they show. See [embeddable] for which count.
     */
    fun filesForEmbed(context: Context, id: String, waitMs: Long, stillWanted: () -> Boolean): List<Pair<File, String>> {
        if (!isStaged(context, id)) return emptyList()
        val until = System.currentTimeMillis() + waitMs
        while (stillWanted() && synchronized(lock) { id in fetching } && System.currentTimeMillis() < until) {
            Thread.sleep(250)
        }
        if (!stillWanted()) return emptyList()
        return synchronized(lock) { embeddable(dir(context, id)) }
    }

    /**
     * The subtitle files of the staged [folder] that may go inside the video, each with yt-dlp's language code from its
     * name (`sub.<code>.<ext>`). Only a fetch that ended with every language asked for counts: while `.fetching` is
     * there a file can still be half written (a fetch that outlived the wait, or died with the app), and after `.partial`
     * or `.failed` the files are not the whole set. Such a folder gives none; its files are still written next to the
     * video, where a later fetch can't leave a track cut short inside it.
     */
    internal fun embeddable(folder: File): List<Pair<File, String>> {
        if (File(folder, FETCHING).exists() || File(folder, PARTIAL).exists() || File(folder, FAILED).exists()) return emptyList()
        return File(folder, FILES).listFiles().orEmpty()
            .filter { it.isFile && it.name.startsWith("sub.") && (it.name.endsWith(".vtt") || it.name.endsWith(".srt")) }
            .sortedBy { it.name }
            .map { it to it.name.removePrefix("sub.").substringBeforeLast('.') }
    }

    private val SAFE_ID = Regex("[A-Za-z0-9_-]+")

    private fun placedPrefs(context: Context) = context.getSharedPreferences("subtitle-placed", Context.MODE_PRIVATE)

    /** Beside the places of a download: "<sum> <place>" for each, noted before the file is written where its place is known. */
    private fun sumsKey(id: String) = "sums:$id"

    internal fun sumOf(data: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it) }

    /** Tried before a subtitle counts as one that can't be written. */
    private const val MAX_NAMES = 50

    /**
     * Writes one subtitle beside its video and returns its place. A file that is there already stays: it can be the
     * person's, one of another video, or Maglev's own after somebody changed it. The next name is then `Film.2.en.srt`,
     * which still starts like the video and ends in the language, so players find it.
     *
     * [folder] is the video's folder, or null where only Android's file picker leads to it. [noted] has the sum of what this
     * download was about to write at a place, and [note] keeps one, on disk, before the write: Maglev can end in between, and
     * the next try then knows its own file by it, whole or still empty. [save] writes without replacing.
     */
    internal fun placeBeside(
        folder: File?, base: String, tail: String, data: ByteArray, noted: Map<String, String>,
        note: (place: String, sum: String) -> Unit, save: (name: String) -> String,
    ): String {
        val sum = sumOf(data)
        for (n in 1..MAX_NAMES) {
            val name = if (n == 1) "$base.$tail" else "$base.$n.$tail"
            val file = folder?.let { File(it, name) }
            if (file != null) {
                if (noted[file.path] == sum && file.isFile) {
                    if (sumOf(file.readBytes()) == sum) return file.path
                    if (file.length() == 0L) file.delete()
                }
                if (file.exists()) continue
                note(file.path, sum)
            }
            try {
                val place = save(name)
                if (file == null) note(place, sum)
                return place
            } catch (e: SubtitleException) {
                if (e.code != "NAME_TAKEN") throw e
            }
        }
        throw SubtitleException("NAME_TAKEN", "A file with this name already exists")
    }

    /** Whether Remove may delete what is at a place: only while it is what Maglev wrote. Older versions noted no [sum]. */
    internal fun isUnchanged(sum: String?, now: ByteArray?): Boolean = sum == null || (now != null && sumOf(now) == sum)

    private fun sumsOf(prefs: SharedPreferences, id: String): Map<String, String> =
        prefs.getStringSet(sumsKey(id), null).orEmpty().associate { it.substringAfter(' ') to it.substringBefore(' ') }

    /**
     * Delete files on a video also removes the subtitle files Maglev wrote next to it, and only those: the paths or
     * document URIs [placeOne] recorded, while they are as it wrote them. A subtitle the user added or changed by hand, or
     * another video's, is never touched. The record is dropped either way, since the download is gone.
     */
    fun removePlaced(context: Context, downloadId: String, deleteFiles: Boolean) {
        val prefs = placedPrefs(context)
        val (saved, sums) = synchronized(lock) {
            val sums = sumsOf(prefs, downloadId)
            // A place that was only noted counts too: Maglev can have ended right after the write.
            val places = prefs.getStringSet(downloadId, null).orEmpty() + sums.keys
            prefs.edit().remove(downloadId).remove(sumsKey(downloadId)).apply()
            places to sums
        }
        if (!deleteFiles) return
        for (where in saved) {
            try {
                if (!isUnchanged(sums[where], sums[where]?.let { SubtitleFiles.read(context, where) })) continue
                if (where.startsWith("content://")) SafStorageManager.deleteDocument(context, Uri.parse(where))
                else File(where).delete()
            } catch (t: Throwable) {
                Log.w(TAG, "could not delete a subtitle: ${t.javaClass.simpleName}")
            }
        }
    }

    /** The download was removed: stop its fetch and delete what it fetched. */
    fun discard(context: Context, downloadId: String) {
        synchronized(lock) {
            VideoSites.cancel(holderOf(downloadId))
            dir(context, downloadId).deleteRecursively()
        }
    }

    /**
     * Called on every poll with the download list. For each finished video whose subtitles are ready it writes them
     * next to the video on the IO scope; [trouble] is called once when they could not be fetched or written.
     * [copiedUri] gives the document a finished download's copy into the user's folder created, or null while it waits.
     */
    fun place(context: Context, downloads: List<Map<String, Any?>>, copiedUri: (String) -> String?, trouble: (Map<String, Any?>, String) -> Unit) {
        val ids = root(context).list() ?: return
        if (ids.isEmpty()) return
        val byId = HashMap<String, Map<String, Any?>>()
        for (d in downloads) (d["id"] as? String)?.let { byId[it] = d }
        for (id in ids) {
            val d = byId[id]
            val folder = dir(context, id)
            if (d == null || d["state"] != "finished") {
                // Its download is gone, or never finished: kept a week in case it is retried, then swept.
                if (System.currentTimeMillis() - folder.lastModified() > SWEEP_AFTER_MS) synchronized(lock) { if (id !in fetching) folder.deleteRecursively() }
                continue
            }
            val state = synchronized(lock) {
                if (!placing.add(id)) return@synchronized null
                val marker = File(folder, FETCHING)
                if (marker.exists()) {
                    if (id in fetching) {
                        placing.remove(id)
                        return@synchronized null
                    }
                    // The fetch died with the app: it can't finish now, so the subtitles are lost.
                    marker.delete()
                    File(folder, FAILED).writeText("")
                }
                when {
                    File(folder, FAILED).exists() -> "failed"
                    File(folder, PARTIAL).exists() -> "partial"
                    else -> "ready"
                }
            } ?: continue
            EngineHost.ioScope.launch {
                try {
                    placeOne(context, d, id, failed = state == "failed", partial = state == "partial", copiedUri, trouble)
                } finally {
                    synchronized(lock) { placing.remove(id) }
                }
            }
        }
    }

    private fun placeOne(context: Context, d: Map<String, Any?>, id: String, failed: Boolean, partial: Boolean, copiedUri: (String) -> String?, trouble: (Map<String, Any?>, String) -> Unit) {
        val folder = d["folder"] as? String
        val name = d["name"] as? String
        if (folder == null || name == null) return
        val staged = StorageManager.isStagingPath(context, folder)
        val copied = if (staged) copiedUri(id) else null
        // Even the failure note says that the video was saved.
        if (staged && copied == null) return
        var wrote = !failed
        if (!failed) {
            val video = copied ?: File(folder, name).absolutePath
            val finalName = when {
                copied == null -> name
                copied.startsWith("/") -> File(copied).name
                else -> DocumentFile.fromSingleUri(context, Uri.parse(copied))?.name ?: name
            }
            val base = finalName.substringBeforeLast('.', finalName)
            // Under the lock, so a download removed meanwhile ([discard]) can't leave a subtitle beside a video it deleted.
            synchronized(lock) {
                val files = File(dir(context, id), FILES).listFiles()?.filter { it.isFile } ?: emptyList()
                val written = HashSet<String>()
                val prefs = placedPrefs(context)
                val beside = if (video.startsWith("content://")) null else File(video).parentFile
                for (f in files) {
                    // yt-dlp wrote "sub.<language>.<ext>".
                    val tail = f.name.removePrefix("sub.")
                    try {
                        val data = f.readBytes()
                        written += placeBeside(beside, base, tail, data, sumsOf(prefs, id), note = { place, sum ->
                            val notes = sumsOf(prefs, id) + (place to sum)
                            prefs.edit().putStringSet(sumsKey(id), notes.map { "${it.value} ${it.key}" }.toSet()).commit()
                        }) { name -> SubtitleFiles.save(context, video, name, data, replace = false) }
                    } catch (t: Throwable) {
                        Log.w(TAG, "could not write a subtitle: ${t.javaClass.simpleName}")
                        wrote = false
                    }
                }
                if (files.isEmpty()) wrote = false
                // Remembered so removing the download with its files can take these away too.
                if (written.isNotEmpty()) prefs.edit().putStringSet(id, written).apply()
            }
        }
        synchronized(lock) {
            val waiting = dir(context, id)
            // Gone while this ran: the download was removed ([discard]), and nothing is said about it. The notice is posted
            // under the lock too, so a removal that comes now waits and then takes the notice away.
            if (!waiting.isDirectory) return
            waiting.deleteRecursively()
            if (!wrote) trouble(d, TROUBLE_NOTE) else if (partial) trouble(d, PARTIAL_NOTE)
        }
    }
}
