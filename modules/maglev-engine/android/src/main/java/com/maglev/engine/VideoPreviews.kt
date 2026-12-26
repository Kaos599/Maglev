package com.maglev.engine

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import com.maglev.engine.storage.Mp3Converter
import com.maglev.engine.videosites.CoverFetch
import com.maglev.engine.videosites.VideoEmbed
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit

/** Only small JPEGs survive a restart. Source addresses never go into a snapshot or file. */
internal object VideoPreviews {
    private val validId = Regex("[a-zA-Z0-9_-]{1,128}")
    private val pending = ConcurrentHashMap<String, Any>()
    private val slots = Semaphore(2)
    fun pending(id: String) = pending.containsKey(id)
    private fun file(c: Context, id: String) = File(c.cacheDir, "video-preview-$id.jpg")

    fun stage(c: Context, id: String, link: String) {
        if (!validId.matches(id)) return
        val ticket = Any()
        pending[id] = ticket
        EngineHost.ioScope.launch {
            try {
                slots.withPermit {
                    if (pending[id] !== ticket) return@withPermit
                    val staged = VideoEmbed.stagedCover(c, id)
                    val path = staged?.path ?: CoverFetch.fetch(c, link) ?: return@withPermit
                    try {
                        val jpeg = Mp3Converter.prepareCover(File(path))
                        synchronized(this@VideoPreviews) {
                            if (pending[id] === ticket && jpeg.isNotEmpty()) file(c, id).writeBytes(jpeg)
                        }
                    } finally {
                        if (staged == null) CoverFetch.delete(c, path)
                    }
                }
            } catch (_: Exception) {
                // A missing picture must never interrupt the transfer.
            } finally {
                pending.remove(id, ticket)
            }
        }
    }

    @Synchronized fun discard(c: Context, id: String) {
        pending.remove(id)
        if (validId.matches(id)) runCatching { file(c, id).delete() }
    }

    // Serialize frame extraction so a list of large videos cannot allocate many decoders at once.
    @Synchronized fun read(c: Context, id: String, source: () -> Uri?): String? {
        if (!validId.matches(id)) return null
        val target = file(c, id)
        return try {
            if (!target.isFile) {
                val uri = source() ?: return null
                val reader = MediaMetadataRetriever()
                val frame = try {
                    reader.setDataSource(c, uri)
                    if (Build.VERSION.SDK_INT >= 27) {
                        reader.getScaledFrameAtTime(-1, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 160, 160)
                    } else reader.frameAtTime
                } finally {
                    reader.release()
                } ?: return null
                try {
                    val scale = minOf(1f, 160f / maxOf(frame.width, frame.height))
                    val small = Bitmap.createScaledBitmap(frame, (frame.width * scale).toInt().coerceAtLeast(1),
                        (frame.height * scale).toInt().coerceAtLeast(1), true)
                    try {
                        val out = ByteArrayOutputStream()
                        if (!small.compress(Bitmap.CompressFormat.JPEG, 80, out)) return null
                        target.writeBytes(out.toByteArray())
                    } finally {
                        if (small !== frame) small.recycle()
                    }
                } finally {
                    frame.recycle()
                }
            }
            Uri.fromFile(target).toString()
        } catch (_: Exception) {
            null
        }
    }
}
