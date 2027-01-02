package com.maglev.engine.service

import com.maglev.engine.R
import com.maglev.engine.quantity
import com.maglev.engine.text

/** Pure rules and text for the "Download finished" notification. */
object CompletionPolicy {
    /**
     * Notify on the `finished` false to true edge, and only when this torrent was seen DOWNLOADING since it was
     * last unfinished. A recheck, a move, an app restart (prev is null) or an already-complete add never notifies.
     * [quiet] is true when the torrent was finished and the user removed files from it: the pieces those files
     * shared with their neighbours download again, and finishing that is not a new download.
     */
    fun shouldNotify(prevFinished: Boolean?, finished: Boolean, sawDownloading: Boolean, quiet: Boolean = false): Boolean =
        prevFinished == false && finished && sawDownloading && !quiet

    /** "Downloaded · 1.4 GB". Without a known size, just "Downloaded". */
    fun body(sizeBytes: Long): String =
        if (sizeBytes > 0) text(R.string.maglev_notice_downloaded_size, size(sizeBytes)) else text(R.string.maglev_notice_downloaded)

    fun summaryTitle(count: Int): String = quantity(R.plurals.maglev_notice_downloads_finished, count, count)

    /** Binary units, same style as [Notifications.speed]. */
    fun size(bytes: Long): String {
        val v = bytes.toDouble()
        return when {
            v >= 1024.0 * 1024 * 1024 * 1024 -> text(R.string.maglev_notice_size_terabytes, v / (1024.0 * 1024 * 1024 * 1024))
            v >= 1024.0 * 1024 * 1024 -> text(R.string.maglev_notice_size_gigabytes, v / (1024.0 * 1024 * 1024))
            v >= 1024.0 * 1024 -> text(R.string.maglev_notice_size_megabytes, v / (1024.0 * 1024))
            v >= 1024.0 -> text(R.string.maglev_notice_size_kilobytes, v / 1024.0)
            else -> text(R.string.maglev_notice_size_bytes, bytes)
        }
    }
}
