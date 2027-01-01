package com.maglev.engine.videosites

import android.content.Context
import android.media.MediaScannerConnection
import android.os.Build
import android.system.Os
import android.system.OsConstants
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.maglev.engine.NativeCore
import com.maglev.engine.storage.Mp3Converter
import com.maglev.engine.storage.StorageManager
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.util.UUID

/**
 * A requested picture can arrive before conversion (no extra copy), or after it. Only the latter
 * needs a writer. The work database contains an opaque ID. Artwork and file proofs stay in noBackup.
 * The remote URL never leaves the initial request, even if Android ends it before a picture arrives.
 */
class LateCoverWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    companion object {
        private const val KEY = "download"
        private const val ART = "cover.jpg"
        private const val PROOF = "saved"
        private const val READY = "finished"
        private const val CLEANUP = "cleanup"
        private const val WRITING = "writing"
        private const val WEEK = 7L * 24 * 60 * 60 * 1000
        private val ids = Regex("[a-zA-Z0-9_-]{1,128}")
        private val folders = StagingFolders()
        private val lock = Any()
        private val scheduled = mutableSetOf<String>()
        private fun root(c: Context) = File(c.noBackupFilesDir, "late-covers")
        private fun dir(c: Context, id: String) = File(root(c), id)

        internal fun begin(c: Context, id: String): Boolean = synchronized(lock) {
            if (!id.matches(ids)) return false
            runCatching { dir(c, id).mkdirs().also { folders.changed() } }.getOrDefault(false)
        }

        internal fun discard(c: Context, id: String): Unit = synchronized(lock) {
            if (id.matches(ids)) {
                scheduled.remove(id)
                val d = dir(c, id)
                val proof = File(d, PROOF)
                if (proof.isFile && File(d, WRITING).isFile) {
                    val cleared = runCatching {
                        val receipt = JSONObject(proof.readText())
                        LateCoverCopy(File(receipt.getString("path")), receipt.getString("tmp")).clear()
                    }.getOrDefault(false)
                    if (!cleared) {
                        // A removed card can come back. Keep only cleanup authority, never another tag attempt.
                        File(d, READY).delete()
                        File(d, ART).delete()
                        runCatching { File(d, CLEANUP).writeText("") }
                        return@synchronized
                    }
                }
                runCatching { d.deleteRecursively() }
            }
        }

        internal fun stage(c: Context, id: String, image: File) {
            val jpeg = Mp3Converter.prepareCover(image)
            synchronized(lock) {
                val d = dir(c, id)
                if (!d.isDirectory) return
                if (jpeg.isEmpty()) return discard(c, id)
                runCatching {
                    val tmp = File(d, "partial")
                    tmp.writeBytes(jpeg)
                    check(tmp.renameTo(File(d, ART)))
                    enqueue(c, id, d)
                }.onFailure { discard(c, id) }
            }
        }

        internal fun prepared(c: Context, id: String): ByteArray {
            if (!id.matches(ids)) return byteArrayOf()
            val art = File(dir(c, id), ART)
            return runCatching { if (art.length() in 1L..122880L) art.readBytes() else byteArrayOf() }.getOrDefault(byteArrayOf())
        }

        /** A changed inode, device, length or edit time invalidates the whole job. */
        private fun identity(song: File): String? = runCatching {
            val s = Os.lstat(song.path)
            if (!OsConstants.S_ISREG(s.st_mode) || s.st_nlink != 1L || s.st_size <= 0) return null
            val nanos = if (Build.VERSION.SDK_INT >= 27) "${s.st_ctim.tv_nsec} ${s.st_mtim.tv_nsec}" else song.lastModified().toString()
            "${s.st_dev} ${s.st_ino} ${s.st_size} ${s.st_mtime} ${s.st_ctime} $nanos"
        }.getOrNull()

        internal fun saved(c: Context, id: String, song: File, embedded: Boolean = false) {
            if (!id.matches(ids)) return
            val d = dir(c, id)
            if (!d.isDirectory) return
            runCatching {
                if (embedded || song.extension.lowercase() !in setOf("mp3", "opus", "m4a") ||
                    StorageManager.isStagingPath(c, song.parent ?: return discard(c, id))) return discard(c, id)
                // Only the rare save that beat its picture needs an additional read. Never hold
                // the admission lock or a lyrics writer's lock while reading a large file.
                val proof = LateCoverProof.capture(song, ::identity) ?: return discard(c, id)
                synchronized(lock) {
                    if (d.isDirectory) File(d, PROOF).writeText(
                        JSONObject().put("path", song.absolutePath).put("stamp", proof.stamp).put("sha", proof.digest)
                            .put("tmp", UUID.randomUUID().toString()).toString()
                    )
                }
            }.onFailure { discard(c, id) }
        }

        /** A successful save alone is insufficient. Wait for engine confirmation and any late lyrics. */
        internal fun finished(c: Context, downloads: List<Map<String, Any?>>) {
            val pending = folders.ids(root(c))
            if (pending.isEmpty()) return
            val byId = downloads.associateBy { it["id"] }
            for (id in pending) {
                if (!id.matches(ids)) continue
                val d = dir(c, id)
                val cleanup = File(d, CLEANUP)
                if (cleanup.isFile) {
                    if (System.currentTimeMillis() - cleanup.lastModified() >= 60_000L) discard(c, id)
                    continue
                }
                if (System.currentTimeMillis() - d.lastModified() > WEEK) {
                    discard(c, id)
                    continue
                }
                val item = byId[id] ?: continue
                if (item["state"] != "finished" || LyricsStaging.pending(c, id)) continue
                synchronized(lock) {
                    if (id in scheduled || !File(d, PROOF).isFile) return@synchronized
                    runCatching {
                        val file = File(item["folder"] as? String ?: return@synchronized, item["name"] as? String ?: return@synchronized)
                        val proof = JSONObject(File(d, PROOF).readText())
                        if (proof.getString("path") != file.absolutePath) discard(c, id)
                        else {
                            File(d, READY).createNewFile()
                            enqueue(c, id, d)
                        }
                    }.onFailure { discard(c, id) }
                }
            }
        }

        private fun enqueue(c: Context, id: String, d: File) {
            if (id in scheduled || !File(d, READY).isFile || !File(d, ART).isFile) return
            val job = OneTimeWorkRequest.Builder(LateCoverWorker::class.java)
                .setInputData(Data.Builder().putString(KEY, id).build()).build()
            WorkManager.getInstance(c).enqueueUniqueWork("late-cover-$id", ExistingWorkPolicy.KEEP, job)
            scheduled.add(id)
        }
    }

    override fun doWork(): Result {
        val id = inputData.getString(KEY)?.takeIf { it.matches(ids) } ?: return Result.success()
        val c = applicationContext
        val d = dir(c, id)
        val retry = try {
            runAttemptCount < 3 && attach(c, d, id)
        } catch (_: IOException) {
            true
        } catch (_: Exception) {
            false
        }
        if (retry && runAttemptCount < 2 && d.isDirectory) return Result.retry()
        discard(c, id)
        return Result.success()
    }

    /** True only when another attempt may succeed. The original remains readable throughout. */
    private fun attach(c: Context, d: File, id: String): Boolean {
        if (File(d, CLEANUP).exists() || !File(d, READY).isFile || isStopped) return false
        val proof = JSONObject(File(d, PROOF).readText())
        val song = File(proof.getString("path"))
        val copy = LateCoverCopy(song, proof.getString("tmp"))
        if (!copy.clear()) return true
        val original = LateCoverProof(proof.getString("stamp"), proof.getString("sha"))
        if (!original.matches(song, ::identity)) return false
        val jpeg = prepared(c, id)
        if (jpeg.isEmpty()) return false
        val parent = song.parentFile ?: return false
        if (parent.usableSpace < song.length() + 1024 * 1024) return true
        if (isStopped || !File(d, READY).isFile) return false
        File(d, WRITING).createNewFile()
        val tmp = copy.file
        when (NativeCore.nativeAddCover(song.path, tmp.path, jpeg)) {
            0 -> Unit
            1, 2 -> return true
            else -> return false
        }
        try {
            RandomAccessFile(tmp, "rw").use { it.fd.sync() }
            tmp.setLastModified(song.lastModified())
            if (!original.matches(song, ::identity)) return false
            synchronized(lock) {
                if (isStopped || !File(d, READY).isFile || identity(song) != original.stamp) return false
                if (!tmp.renameTo(song)) return true
            }
            MediaScannerConnection.scanFile(c, arrayOf(song.path), null, null)
            return false
        } finally {
            tmp.delete()
        }
    }
}
